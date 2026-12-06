use std::cell::RefCell;
use std::sync::{Mutex, Once};

use global_hotkey::hotkey::HotKey;
use global_hotkey::{GlobalHotKeyEvent, GlobalHotKeyManager, HotKeyState};
use napi::bindgen_prelude::*;
use napi::threadsafe_function::{ThreadsafeFunction, ThreadsafeFunctionCallMode};
use napi_derive::napi;

use crate::err;

type OnKey =
    ThreadsafeFunction<(String, bool), Unknown<'static>, (String, bool), Status, true, true>;

const KEYS: [&str; 5] = ["F6", "F7", "F8", "F9", "F10"];

struct Active {
    hotkey: HotKey,
    key: String,
}

static LISTENER: Mutex<Option<(u32, String, OnKey)>> = Mutex::new(None);
static HANDLER: Once = Once::new();

thread_local! {
    // WARN: the manager must live on the JS main thread; on Windows it needs that thread's message loop.
    static MANAGER: RefCell<Option<GlobalHotKeyManager>> = const { RefCell::new(None) };
    static ACTIVE: RefCell<Option<Active>> = const { RefCell::new(None) };
}

fn on_event(e: GlobalHotKeyEvent) {
    let Ok(guard) = LISTENER.lock() else { return };
    if let Some((id, key, cb)) = guard.as_ref()
        && *id == e.id
    {
        let pressed = e.state == HotKeyState::Pressed;
        cb.call(
            Ok((key.clone(), pressed)),
            ThreadsafeFunctionCallMode::NonBlocking,
        );
    }
}

fn manager<T>(f: impl FnOnce(&GlobalHotKeyManager) -> Result<T>) -> Result<T> {
    MANAGER.with_borrow_mut(|m| {
        if m.is_none() {
            *m = Some(GlobalHotKeyManager::new().map_err(err)?);
        }
        f(m.as_ref().expect("just set"))
    })
}

#[napi]
pub fn voice_shortcut_set(key: Option<String>, on_key: OnKey) -> Result<()> {
    if let Some(k) = &key
        && !KEYS.contains(&k.as_str())
    {
        return Err(Error::from_reason("Unsupported push-to-talk key"));
    }
    if key.is_some() && cfg!(target_os = "linux") && !share_play::supported() {
        return Err(Error::from_reason("Global shortcuts need an X11 session"));
    }
    let same = ACTIVE.with_borrow(|a| a.as_ref().map(|a| &a.key) == key.as_ref());
    if same {
        return Ok(());
    }
    HANDLER.call_once(|| GlobalHotKeyEvent::set_event_handler(Some(on_event)));
    manager(|m| {
        if let Some(hotkey) = ACTIVE.with_borrow(|a| a.as_ref().map(|a| a.hotkey)) {
            m.unregister(hotkey).map_err(err)?;
            ACTIVE.set(None);
            *LISTENER.lock().map_err(err)? = None;
        }
        let Some(key) = key else { return Ok(()) };
        let hotkey: HotKey = key.parse().map_err(err)?;
        m.register(hotkey).map_err(err)?;
        *LISTENER.lock().map_err(err)? = Some((hotkey.id(), key.clone(), on_key));
        ACTIVE.set(Some(Active { hotkey, key }));
        Ok(())
    })
}
