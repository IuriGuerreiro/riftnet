pub mod voice;

use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;

use napi::bindgen_prelude::*;
use napi::threadsafe_function::{ThreadsafeFunction, ThreadsafeFunctionCallMode};
use napi_derive::napi;
use share_play::{InputEvent, Rect, Tag, parse_id};

type OnRevoked = ThreadsafeFunction<String, Unknown<'static>, String, Status, true, true>;

static HOST: Mutex<Option<Arc<share_play::SharePlay>>> = Mutex::new(None);
static RELEASING: Mutex<Option<JoinHandle<()>>> = Mutex::new(None);

fn with_host<T>(f: impl FnOnce(&share_play::SharePlay) -> Result<T>) -> Result<T> {
    let host = HOST.lock().map_err(err)?.clone();
    match host.as_deref() {
        Some(h) => f(h),
        None => Err(Error::from_reason("share play not started")),
    }
}

fn err(e: impl ToString) -> Error {
    Error::from_reason(e.to_string())
}

#[napi(object)]
pub struct NativeRect {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

impl From<&NativeRect> for Rect {
    fn from(r: &NativeRect) -> Self {
        Rect {
            x: r.x,
            y: r.y,
            width: r.width,
            height: r.height,
        }
    }
}

#[napi]
pub fn share_play_start(on_revoked: OnRevoked) -> Result<()> {
    let mut guard = HOST.lock().map_err(err)?;
    // INVARIANT: a stopped worker may still be releasing held input; a new one must not overlap it.
    if RELEASING
        .lock()
        .map_err(err)?
        .as_ref()
        .is_some_and(|t| !t.is_finished())
    {
        return Err(Error::from_reason(
            "the last Share Play session is still releasing keys",
        ));
    }
    if guard.is_none() {
        *guard = Some(Arc::new(share_play::SharePlay::start(move |why| {
            on_revoked.call(Ok(why.to_string()), ThreadsafeFunctionCallMode::NonBlocking);
        })));
    }
    Ok(())
}

#[napi]
pub fn share_play_stop() -> Result<()> {
    let host = HOST.lock().map_err(err)?.take();
    if let Some(h) = host {
        match Arc::try_unwrap(h) {
            Ok(h) => *RELEASING.lock().map_err(err)? = h.stop(),
            Err(h) => h.revoke(),
        }
    }
    Ok(())
}

#[napi]
pub fn share_play_supported() -> bool {
    share_play::supported()
}

#[napi]
pub fn share_play_suggest(monitors: Vec<NativeRect>, width: u32, height: u32) -> Option<u32> {
    let rects: Vec<Rect> = monitors.iter().map(Rect::from).collect();
    share_play::unique_match(&rects, width, height).map(|i| i as u32)
}

#[napi]
pub fn share_play_approve(
    controller_id: String,
    request_id: String,
    monitor: NativeRect,
) -> Result<()> {
    let controller = parse_id(&controller_id).map_err(err)?;
    let request = parse_id(&request_id).map_err(err)?;
    with_host(|h| {
        h.approve(controller, request, Rect::from(&monitor));
        Ok(())
    })
}

pub struct Arm {
    grant: u64,
    controller: u64,
    request: u64,
}

impl Task for Arm {
    type Output = ();
    type JsValue = ();
    fn compute(&mut self) -> Result<()> {
        with_host(|h| {
            h.arm(self.grant, self.controller, self.request)
                .map_err(err)
        })
    }
    fn resolve(&mut self, _: Env, _: ()) -> Result<()> {
        Ok(())
    }
}

#[napi]
pub fn share_play_arm(
    grant_id: String,
    controller_id: String,
    request_id: String,
) -> Result<AsyncTask<Arm>> {
    Ok(AsyncTask::new(Arm {
        grant: parse_id(&grant_id).map_err(err)?,
        controller: parse_id(&controller_id).map_err(err)?,
        request: parse_id(&request_id).map_err(err)?,
    }))
}

// WARN: malformed events are dropped (returns false); only a failed push throws and means revoked.
#[napi]
pub fn share_play_input(
    sender: String,
    grant_id: String,
    lossy: bool,
    event: serde_json::Value,
) -> Result<bool> {
    let Ok(event) = serde_json::from_value::<InputEvent>(event) else {
        return Ok(false);
    };
    let (Ok(sender), Ok(grant_id)) = (parse_id(&sender), parse_id(&grant_id)) else {
        return Ok(false);
    };
    let from = Tag {
        sender,
        grant_id,
        lossy,
    };
    with_host(|h| h.push(from, event).map_err(err))?;
    Ok(true)
}

#[napi]
pub fn core_ping() -> Buffer {
    client_core::encode_ping(1).into()
}
