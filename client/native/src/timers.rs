#[cfg(windows)]
use napi_derive::napi;

#[cfg(windows)]
#[napi]
pub fn windows_capture_supported() -> bool {
    windows::Graphics::Capture::GraphicsCaptureSession::IsSupported().unwrap_or(false)
}

// WARN: Windows can round hidden apps' timers to 15.6 ms, longer than the 8.3 ms frame interval at 120 FPS.
#[cfg(windows)]
#[napi]
pub fn set_capture_timing(active: bool) -> bool {
    use std::sync::Mutex;
    use windows::Win32::Media::{timeBeginPeriod, timeEndPeriod};
    use windows::Win32::System::Threading::{
        GetCurrentProcess, PROCESS_POWER_THROTTLING_CURRENT_VERSION,
        PROCESS_POWER_THROTTLING_IGNORE_TIMER_RESOLUTION, PROCESS_POWER_THROTTLING_STATE,
        ProcessPowerThrottling, SetProcessInformation,
    };

    static REQUESTED: Mutex<bool> = Mutex::new(false);
    let mut requested = REQUESTED.lock().unwrap_or_else(|e| e.into_inner());
    if *requested == active {
        return true;
    }
    // SAFETY: the lock pairs each successful request with one matching release.
    let result = unsafe {
        if active {
            timeBeginPeriod(1)
        } else {
            timeEndPeriod(1)
        }
    };
    if result != 0 {
        return false;
    }
    *requested = active;
    let state = PROCESS_POWER_THROTTLING_STATE {
        Version: PROCESS_POWER_THROTTLING_CURRENT_VERSION,
        ControlMask: if active {
            PROCESS_POWER_THROTTLING_IGNORE_TIMER_RESOLUTION
        } else {
            0
        },
        StateMask: 0,
    };
    // SAFETY: the state outlives the call and has the expected size.
    unsafe {
        SetProcessInformation(
            GetCurrentProcess(),
            ProcessPowerThrottling,
            (&raw const state).cast(),
            size_of_val(&state) as u32,
        )
    }
    .is_ok()
}
