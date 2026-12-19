use napi_derive::napi;

// WARN: Windows 11 rounds a hidden app's timers up to 15.6 ms. Capture runs on them, so sharing a game that covers Riftnet dropped to 32 FPS.
#[cfg(windows)]
#[napi]
pub fn keep_timers_precise() -> bool {
    use windows::Win32::System::Threading::{
        GetCurrentProcess, PROCESS_POWER_THROTTLING_CURRENT_VERSION,
        PROCESS_POWER_THROTTLING_IGNORE_TIMER_RESOLUTION, PROCESS_POWER_THROTTLING_STATE,
        ProcessPowerThrottling, SetProcessInformation,
    };

    let state = PROCESS_POWER_THROTTLING_STATE {
        Version: PROCESS_POWER_THROTTLING_CURRENT_VERSION,
        ControlMask: PROCESS_POWER_THROTTLING_IGNORE_TIMER_RESOLUTION,
        StateMask: 0,
    };
    // SAFETY: `state` outlives the call and the size matches the struct this information class expects.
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

#[cfg(not(windows))]
#[napi]
pub fn keep_timers_precise() -> bool {
    true
}
