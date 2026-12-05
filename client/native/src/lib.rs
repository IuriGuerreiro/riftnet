//! Electron main-process addon. Wraps `share-play`; the JS side owns
//! monitors (Electron `screen`) and the revoke hotkey (`globalShortcut`).

use std::sync::OnceLock;

use napi::bindgen_prelude::*;
use napi::threadsafe_function::{ThreadsafeFunction, ThreadsafeFunctionCallMode};
use napi_derive::napi;
use share_play::{InputEvent, Rect, Tag, parse_id};

static HOST: OnceLock<share_play::SharePlay> = OnceLock::new();

fn host() -> Result<&'static share_play::SharePlay> {
    HOST.get()
        .ok_or_else(|| Error::from_reason("share play not started"))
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

/// Starts the input thread once. `onRevoked(reason)` fires when control ends locally.
#[napi]
pub fn share_play_start(on_revoked: ThreadsafeFunction<String>) -> Result<()> {
    if HOST.get().is_some() {
        return Ok(());
    }
    let host = share_play::SharePlay::start(move |why| {
        on_revoked.call(Ok(why.to_string()), ThreadsafeFunctionCallMode::NonBlocking);
    });
    let _ = HOST.set(host);
    Ok(())
}

#[napi]
pub fn share_play_supported() -> bool {
    share_play::supported()
}

/// Index of the monitor matching the captured size, if exactly one does.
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
    host()?.approve(
        parse_id(&controller_id).map_err(err)?,
        parse_id(&request_id).map_err(err)?,
        Rect::from(&monitor),
    );
    Ok(())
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
        host()?
            .arm(self.grant, self.controller, self.request)
            .map_err(err)
    }
    fn resolve(&mut self, _: Env, _: ()) -> Result<()> {
        Ok(())
    }
}

/// Resolves once the input thread armed the grant (off the JS thread; may block ~1s).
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

#[napi]
pub fn share_play_revoke() {
    if let Some(h) = HOST.get() {
        h.revoke();
    }
}

/// Queues one remote event. The grant is re-checked on the input thread.
#[napi]
pub fn share_play_input(
    sender: String,
    grant_id: String,
    lossy: bool,
    event: serde_json::Value,
) -> Result<()> {
    let event: InputEvent = serde_json::from_value(event).map_err(err)?;
    let from = Tag {
        sender: parse_id(&sender).map_err(err)?,
        grant_id: parse_id(&grant_id).map_err(err)?,
        lossy,
    };
    host()?.push(from, event).map_err(err)
}

#[napi]
pub fn core_ping() -> Buffer {
    client_core::encode_ping(1).into()
}
