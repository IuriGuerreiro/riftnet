//! Tauri glue for the shared `share-play` crate. Goes away with src-tauri.

use share_play::{InputEvent, REVOKE_EVENT, REVOKE_HOTKEY, Rect, Tag, parse_id};
use tauri::{AppHandle, Emitter, Manager, Runtime, State};

pub struct SharePlay(share_play::SharePlay);

impl SharePlay {
    pub fn start<R: Runtime>(app: AppHandle<R>) -> Self {
        Self(share_play::SharePlay::start(move |why| {
            let _ = app.emit(REVOKE_EVENT, why);
        }))
    }
}

#[derive(serde::Serialize)]
pub struct MonitorInfo {
    name: String,
    rect: Rect,
}

#[derive(serde::Serialize)]
pub struct Monitors {
    monitors: Vec<MonitorInfo>,
    suggested: Option<usize>,
}

fn monitors<R: Runtime>(app: &AppHandle<R>) -> Vec<MonitorInfo> {
    let Some(win) = app.webview_windows().into_values().next() else {
        return Vec::new();
    };
    win.available_monitors()
        .unwrap_or_default()
        .iter()
        .enumerate()
        .map(|(i, m)| MonitorInfo {
            name: m
                .name()
                .cloned()
                .unwrap_or_else(|| format!("Screen {}", i + 1)),
            rect: Rect {
                x: m.position().x,
                y: m.position().y,
                width: m.size().width,
                height: m.size().height,
            },
        })
        .collect()
}

fn hotkey<R: Runtime>(app: &AppHandle<R>, on: bool) -> Result<(), String> {
    use tauri_plugin_global_shortcut::GlobalShortcutExt;
    let gs = app.global_shortcut();
    if on {
        if gs.is_registered(REVOKE_HOTKEY) {
            return Ok(());
        }
        gs.on_shortcut(REVOKE_HOTKEY, |app, _, event| {
            if event.state == tauri_plugin_global_shortcut::ShortcutState::Pressed {
                app.state::<SharePlay>().0.revoke();
                let _ = app.emit(REVOKE_EVENT, "hotkey");
            }
        })
        .map_err(|e| format!("couldn't register {REVOKE_HOTKEY}: {e}"))
    } else {
        if gs.is_registered(REVOKE_HOTKEY) {
            let _ = gs.unregister(REVOKE_HOTKEY);
        }
        Ok(())
    }
}

#[tauri::command]
pub fn share_play_supported() -> bool {
    share_play::supported()
}

#[tauri::command]
pub fn share_play_monitors<R: Runtime>(app: AppHandle<R>, width: u32, height: u32) -> Monitors {
    let monitors = monitors(&app);
    let rects: Vec<Rect> = monitors.iter().map(|m| m.rect).collect();
    Monitors {
        suggested: share_play::unique_match(&rects, width, height),
        monitors,
    }
}

#[tauri::command]
pub fn share_play_approve<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, SharePlay>,
    controller_id: String,
    request_id: String,
    monitor: Rect,
    warning_acknowledged: bool,
) -> Result<(), String> {
    if !warning_acknowledged {
        return Err("Read and acknowledge the Share Play warning first".into());
    }
    if !share_play::supported() {
        return Err("remote control isn't supported on this system".into());
    }
    if !monitors(&app).iter().any(|m| m.rect == monitor) {
        return Err("that monitor is gone".into());
    }
    hotkey(&app, true)?;
    state
        .0
        .approve(parse_id(&controller_id)?, parse_id(&request_id)?, monitor);
    Ok(())
}

#[tauri::command]
pub async fn share_play_arm<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, SharePlay>,
    grant_id: String,
    controller_id: String,
    request_id: String,
) -> Result<(), String> {
    if let Err(e) = hotkey(&app, true) {
        state.0.revoke();
        return Err(e);
    }
    let (grant, controller, request) = (
        parse_id(&grant_id)?,
        parse_id(&controller_id)?,
        parse_id(&request_id)?,
    );
    let app2 = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        app2.state::<SharePlay>().0.arm(grant, controller, request)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn share_play_revoke<R: Runtime>(app: AppHandle<R>, state: State<'_, SharePlay>) {
    state.0.revoke();
    let _ = hotkey(&app, false);
}

#[tauri::command]
pub async fn share_play_input<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, SharePlay>,
    sender: String,
    grant_id: String,
    lossy: bool,
    event: InputEvent,
) -> Result<(), String> {
    let from = Tag {
        sender: parse_id(&sender)?,
        grant_id: parse_id(&grant_id)?,
        lossy,
    };
    state.0.push(from, event).map_err(|why| {
        let _ = app.emit(REVOKE_EVENT, why);
        why.to_string()
    })
}
