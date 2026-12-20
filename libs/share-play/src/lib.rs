mod input;
mod keymap;
mod mapping;
#[cfg(any(windows, target_os = "linux"))]
mod os;
#[cfg(any(windows, test))]
mod pad;
#[cfg(windows)]
pub mod pad_setup;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{
    self, Receiver, RecvTimeoutError, Sender, SyncSender, TryRecvError, TrySendError,
};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

pub use input::{ArmError, InputEvent, Tag};
use input::{Backend, Controller};
pub use mapping::{Rect, unique_match};

const INPUT_QUEUE: usize = 256;
const ACTIVE_TICK: Duration = Duration::from_millis(8);
const IDLE_TICK: Duration = Duration::from_millis(50);
const STOP_WAIT: Duration = Duration::from_millis(250);
type QueuedInput = (Tag, InputEvent, Instant);

enum Ctrl {
    Approve {
        controller_id: u64,
        request_id: u64,
        target: Rect,
    },
    Arm {
        grant_id: u64,
        controller_id: u64,
        request_id: u64,
        reply: Sender<Result<(), ArmError>>,
    },
    Revoke,
    Stop,
}

pub struct SharePlay {
    ctrl: Sender<Ctrl>,
    input: SyncSender<QueuedInput>,
    revoking: Arc<AtomicBool>,
    thread: Mutex<Option<JoinHandle<()>>>,
}

pub fn linux_supported(session_type: Option<&str>, wayland: bool, x11: bool) -> bool {
    match session_type {
        Some("x11") => x11,
        Some("wayland") => false,
        _ => x11 && !wayland,
    }
}

pub fn supported() -> bool {
    if cfg!(windows) {
        return true;
    }
    if cfg!(target_os = "linux") {
        let session = std::env::var("XDG_SESSION_TYPE").ok();
        return linux_supported(
            session.as_deref(),
            std::env::var_os("WAYLAND_DISPLAY").is_some(),
            std::env::var_os("DISPLAY").is_some(),
        );
    }
    false
}

struct Nothing;
impl Backend for Nothing {
    fn key(&mut self, _: keymap::Key, _: bool) -> bool {
        false
    }
    fn button(&mut self, _: u8, _: bool) -> bool {
        true
    }
    fn move_to(&mut self, _: i32, _: i32) {}
    fn scroll(&mut self, _: i32, _: i32) {}
    fn host_mouse_activity(&mut self) -> Result<bool, String> {
        Err("host mouse monitoring is unavailable".into())
    }
    fn location(&self) -> Option<(i32, i32)> {
        None
    }
}

struct Worker<B: Backend, F: Fn(&'static str)> {
    ctl: Controller,
    os: B,
    revoking: Arc<AtomicBool>,
    on_revoked: F,
}

impl<B: Backend, F: Fn(&'static str)> Worker<B, F> {
    fn handle(&mut self, msg: Ctrl) -> bool {
        match msg {
            Ctrl::Stop => return false,
            Ctrl::Approve {
                controller_id,
                request_id,
                target,
            } => self
                .ctl
                .approve(controller_id, request_id, target, Instant::now()),
            Ctrl::Arm {
                grant_id,
                controller_id,
                request_id,
                reply,
            } => {
                let r = if self.check_host_mouse().is_ok() {
                    self.ctl.arm(
                        grant_id,
                        controller_id,
                        request_id,
                        Instant::now(),
                        &mut self.os,
                    )
                } else {
                    self.ctl.revoke(&mut self.os);
                    Err(ArmError::MouseMonitoringUnavailable)
                };
                let _ = reply.send(r);
            }
            Ctrl::Revoke => {
                self.revoking.store(false, Ordering::SeqCst);
                self.ctl.revoke(&mut self.os);
            }
        }
        true
    }

    fn drain(&mut self, ctrl: &Receiver<Ctrl>) -> bool {
        loop {
            match ctrl.try_recv() {
                Ok(m) => {
                    if !self.handle(m) {
                        return false;
                    }
                }
                Err(TryRecvError::Empty) => break,
                Err(TryRecvError::Disconnected) => return false,
            }
        }
        if self.revoking.swap(false, Ordering::SeqCst) {
            self.ctl.revoke(&mut self.os);
        }
        true
    }

    fn poll_host_mouse(&mut self) -> Result<(), &'static str> {
        let active = self.os.host_mouse_activity().map_err(|err| {
            if self.ctl.is_armed() {
                log::warn!("share play mouse monitor: {err}");
            }
            "host mouse monitoring failed"
        })?;
        if active && !self.ctl.host_mouse_activity(Instant::now(), &mut self.os) {
            return Err("native input failed");
        }
        Ok(())
    }

    fn check_host_mouse(&mut self) -> Result<(), &'static str> {
        let result = self.poll_host_mouse();
        if let Err(why) = result
            && self.ctl.is_armed()
        {
            self.ctl.revoke(&mut self.os);
            (self.on_revoked)(why);
        }
        result
    }

    fn run(mut self, ctrl: Receiver<Ctrl>, input: Receiver<QueuedInput>) {
        loop {
            if !self.drain(&ctrl) {
                break;
            }
            let _ = self.check_host_mouse();
            if self.ctl.tick(Instant::now(), &mut self.os) {
                (self.on_revoked)("lease");
            }
            let tick = if self.ctl.is_armed() {
                ACTIVE_TICK
            } else {
                IDLE_TICK
            };
            match input.recv_timeout(tick) {
                Ok((from, event, received_at)) => {
                    if !self.drain(&ctrl) {
                        break;
                    }
                    let _ = self.check_host_mouse();
                    if let Err(why) = self.ctl.apply(from, event, received_at, &mut self.os) {
                        if why != input::Rejected::HostMousePriority {
                            log::debug!("share play input dropped: {why:?}");
                        }
                        if why == input::Rejected::NativeFailure {
                            self.ctl.revoke(&mut self.os);
                            (self.on_revoked)("native input failed");
                        }
                    }
                }
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => break,
            }
        }
        self.ctl.revoke(&mut self.os);
        // INVARIANT: the OS can refuse a release (UAC, lock screen); retry, or the key stays down.
        while self.ctl.cleanup_pending() {
            std::thread::sleep(IDLE_TICK);
            self.ctl.release_all(&mut self.os);
        }
    }
}

impl SharePlay {
    pub fn start(on_revoked: impl Fn(&'static str) + Send + 'static) -> Self {
        let (ctrl, ctrl_rx) = mpsc::channel();
        let (input, input_rx) = mpsc::sync_channel(INPUT_QUEUE);
        let revoking = Arc::new(AtomicBool::new(false));
        let flag = revoking.clone();
        let on_revoked = move |why: &'static str| {
            log::info!("share play revoked locally: {why}");
            on_revoked(why);
        };
        let spawned = std::thread::Builder::new()
            .name("share-play-input".into())
            .spawn(move || {
                #[cfg(any(windows, target_os = "linux"))]
                if supported() {
                    match os::Enigo::new() {
                        Ok(os) => {
                            let w = Worker {
                                ctl: Controller::default(),
                                os,
                                revoking: flag,
                                on_revoked,
                            };
                            return w.run(ctrl_rx, input_rx);
                        }
                        Err(e) => log::warn!("share play: no input backend: {e}"),
                    }
                }
                let w = Worker {
                    ctl: Controller::default(),
                    os: Nothing,
                    revoking: flag,
                    on_revoked,
                };
                w.run(ctrl_rx, input_rx)
            });
        let thread = spawned
            .inspect_err(|e| log::warn!("share play: input thread failed: {e}"))
            .ok();
        Self {
            ctrl,
            input,
            revoking,
            thread: Mutex::new(thread),
        }
    }

    // WARN: callers stop from the UI thread, so the wait is short; a returned thread still holds input.
    pub fn stop(&self) -> Option<JoinHandle<()>> {
        self.revoke();
        let _ = self.ctrl.send(Ctrl::Stop);
        let thread = self.thread.lock().ok()?.take()?;
        let deadline = Instant::now() + STOP_WAIT;
        while !thread.is_finished() {
            if Instant::now() >= deadline {
                return Some(thread);
            }
            std::thread::sleep(Duration::from_millis(1));
        }
        let _ = thread.join();
        None
    }

    pub fn revoke(&self) {
        self.revoking.store(true, Ordering::SeqCst);
        let _ = self.ctrl.send(Ctrl::Revoke);
    }

    pub fn push(&self, from: Tag, event: InputEvent) -> Result<(), &'static str> {
        match self.input.try_send((from, event, Instant::now())) {
            Ok(()) => Ok(()),
            Err(TrySendError::Full(_)) => {
                self.revoke();
                Err("overload")
            }
            Err(TrySendError::Disconnected(_)) => Err("input thread stopped"),
        }
    }

    pub fn approve(&self, controller_id: u64, request_id: u64, target: Rect) {
        let _ = self.ctrl.send(Ctrl::Approve {
            controller_id,
            request_id,
            target,
        });
    }

    pub fn arm(&self, grant_id: u64, controller_id: u64, request_id: u64) -> Result<(), String> {
        let (reply, rx) = mpsc::channel();
        let _ = self.ctrl.send(Ctrl::Arm {
            grant_id,
            controller_id,
            request_id,
            reply,
        });
        match rx.recv_timeout(Duration::from_secs(1)) {
            Ok(Ok(())) => Ok(()),
            Ok(Err(e)) => Err(format!("not armed: {e:?}")),
            Err(_) => {
                self.revoke();
                Err("input thread didn't answer".into())
            }
        }
    }
}

pub fn parse_id(id: &str) -> Result<u64, String> {
    id.parse().map_err(|_| format!("bad id: {id}"))
}

#[cfg(test)]
mod tests {
    use std::cell::RefCell;
    use std::rc::Rc;

    use super::*;

    #[test]
    fn linux_gate() {
        assert!(linux_supported(Some("x11"), false, true));
        assert!(
            !linux_supported(Some("wayland"), true, true),
            "XWayland isn't enough"
        );
        assert!(!linux_supported(Some("wayland"), false, false));
        assert!(linux_supported(None, false, true));
        assert!(!linux_supported(None, true, true));
        assert!(!linux_supported(Some("tty"), false, false));
    }

    #[derive(Clone, Default)]
    struct Rec(Rc<RefCell<Vec<String>>>);
    impl Backend for Rec {
        fn key(&mut self, k: keymap::Key, down: bool) -> bool {
            self.0.borrow_mut().push(format!("key {k:?} {down}"));
            true
        }
        fn button(&mut self, _: u8, _: bool) -> bool {
            true
        }
        fn move_to(&mut self, _: i32, _: i32) {}
        fn scroll(&mut self, _: i32, _: i32) {}
        fn location(&self) -> Option<(i32, i32)> {
            None
        }
    }

    const SCREEN: Rect = Rect {
        x: 0,
        y: 0,
        width: 100,
        height: 100,
    };

    type TestWorker = Worker<Rec, fn(&'static str)>;

    fn armed_worker() -> (TestWorker, Rec, Receiver<Ctrl>, Sender<Ctrl>) {
        let rec = Rec::default();
        let (tx, rx) = mpsc::channel();
        let mut w = Worker {
            ctl: Controller::default(),
            os: rec.clone(),
            revoking: Arc::new(AtomicBool::new(false)),
            on_revoked: (|_| {}) as fn(&'static str),
        };
        w.handle(Ctrl::Approve {
            controller_id: 7,
            request_id: 3,
            target: SCREEN,
        });
        let (reply, ok) = mpsc::channel();
        w.handle(Ctrl::Arm {
            grant_id: 1,
            controller_id: 7,
            request_id: 3,
            reply,
        });
        ok.recv().unwrap().unwrap();
        (w, rec, rx, tx)
    }

    const FROM: Tag = Tag {
        sender: 7,
        grant_id: 1,
        lossy: false,
    };

    #[test]
    fn revoke_beats_queued_input() {
        let (mut w, rec, ctrl_rx, ctrl_tx) = armed_worker();
        let key = |down| InputEvent::Key {
            code: "KeyW".into(),
            down,
        };
        w.ctl
            .apply(FROM, key(true), Instant::now(), &mut w.os)
            .unwrap();
        w.revoking.store(true, Ordering::SeqCst);
        ctrl_tx.send(Ctrl::Revoke).unwrap();
        assert!(w.drain(&ctrl_rx));
        assert!(w.ctl.armed().is_none());
        assert_eq!(
            w.ctl.apply(FROM, key(true), Instant::now(), &mut w.os),
            Err(input::Rejected::NotGranted)
        );
        assert_eq!(
            rec.0.borrow().as_slice(),
            ["key Char('w') true", "key Char('w') false"]
        );
    }

    #[test]
    fn revoke_flag_alone_revokes_before_message_arrives() {
        let (mut w, _, ctrl_rx, _tx) = armed_worker();
        w.revoking.store(true, Ordering::SeqCst);
        assert!(w.drain(&ctrl_rx));
        assert!(w.ctl.armed().is_none());
    }

    #[test]
    fn revoke_then_new_arm_keeps_the_new_grant() {
        let (mut w, _, ctrl_rx, ctrl_tx) = armed_worker();
        w.revoking.store(true, Ordering::SeqCst);
        ctrl_tx.send(Ctrl::Revoke).unwrap();
        ctrl_tx
            .send(Ctrl::Approve {
                controller_id: 7,
                request_id: 3,
                target: SCREEN,
            })
            .unwrap();
        let (reply, ok) = mpsc::channel();
        ctrl_tx
            .send(Ctrl::Arm {
                grant_id: 2,
                controller_id: 7,
                request_id: 3,
                reply,
            })
            .unwrap();
        assert!(w.drain(&ctrl_rx));
        ok.recv().unwrap().unwrap();
        assert_eq!(w.ctl.armed().map(|g| g.grant_id), Some(2));
    }

    struct Flaky {
        refusals: u32,
        released: Rc<RefCell<bool>>,
    }
    impl Backend for Flaky {
        fn key(&mut self, _: keymap::Key, down: bool) -> bool {
            if down {
                return true;
            }
            if self.refusals > 0 {
                self.refusals -= 1;
                return false;
            }
            *self.released.borrow_mut() = true;
            true
        }
        fn button(&mut self, _: u8, _: bool) -> bool {
            true
        }
        fn move_to(&mut self, _: i32, _: i32) {}
        fn scroll(&mut self, _: i32, _: i32) {}
        fn location(&self) -> Option<(i32, i32)> {
            None
        }
    }

    #[test]
    fn stopping_retries_a_refused_release_before_exit() {
        let released = Rc::new(RefCell::new(false));
        let mut w = Worker {
            ctl: Controller::default(),
            os: Flaky {
                refusals: 3,
                released: released.clone(),
            },
            revoking: Arc::new(AtomicBool::new(false)),
            on_revoked: |_| {},
        };
        let now = Instant::now();
        w.ctl.approve(7, 3, SCREEN, now);
        w.ctl.arm(1, 7, 3, now, &mut w.os).unwrap();
        let press = InputEvent::Key {
            code: "KeyW".into(),
            down: true,
        };
        w.ctl.apply(FROM, press, now, &mut w.os).unwrap();
        let (ctrl, ctrl_rx) = mpsc::channel();
        let (input, input_rx) = mpsc::sync_channel(1);
        drop((ctrl, input));
        w.run(ctrl_rx, input_rx);
        assert!(*released.borrow());
    }

    #[test]
    fn stop_joins_input_thread() {
        let (tx, rx) = mpsc::channel();
        let sp = SharePlay::start(move |why| {
            let _ = tx.send(why);
        });
        let _ = sp.stop();
        assert!(rx.try_recv().is_err(), "idle stop isn't a revocation");
    }

    #[test]
    fn stop_ends_the_worker_while_an_arm_still_holds_the_host() {
        let sp = Arc::new(SharePlay::start(|_| {}));
        let arming = sp.clone();
        if let Some(thread) = sp.stop() {
            thread.join().unwrap();
        }
        assert!(sp.thread.lock().unwrap().is_none());
        assert!(arming.arm(1, 7, 3).is_err());
    }

    #[test]
    fn full_queue_revokes() {
        let (ctrl, ctrl_rx) = mpsc::channel();
        let (input, _input_rx) = mpsc::sync_channel(1);
        let sp = SharePlay {
            ctrl,
            input,
            revoking: Arc::new(AtomicBool::new(false)),
            thread: Mutex::new(None),
        };
        assert!(sp.push(FROM, InputEvent::Ping).is_ok());
        assert_eq!(sp.push(FROM, InputEvent::Ping), Err("overload"));
        assert!(sp.revoking.load(Ordering::SeqCst));
        assert!(matches!(ctrl_rx.try_recv(), Ok(Ctrl::Revoke)));
    }
}
