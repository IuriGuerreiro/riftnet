#![allow(clippy::missing_safety_doc)]

use std::sync::atomic::{AtomicU64, Ordering};

use df::tract::{DfParams, DfTract, RuntimeParams};
use ndarray::Array2;

pub struct Denoiser {
    model: DfTract,
    input: Array2<f32>,
    output: Array2<f32>,
}

fn fill_seed(buf: &mut [u8]) -> Result<(), getrandom::Error> {
    static STATE: AtomicU64 = AtomicU64::new(0x9e37_79b9_7f4a_7c15);
    for byte in buf {
        let x = STATE.fetch_add(0x9e37_79b9_7f4a_7c15, Ordering::Relaxed);
        *byte = (x ^ (x >> 29)).to_le_bytes()[0];
    }
    Ok(())
}
getrandom::register_custom_getrandom!(fill_seed);

unsafe fn denoiser<'a>(state: *mut Denoiser) -> &'a mut Denoiser {
    // SAFETY: every caller passes a live pointer from denoise_new that is not yet freed.
    unsafe { &mut *state }
}

#[unsafe(no_mangle)]
pub extern "C" fn denoise_new(atten_lim_db: f32) -> *mut Denoiser {
    let params = RuntimeParams::default_with_ch(1).with_atten_lim(atten_lim_db);
    let Ok(model) = DfTract::new(DfParams::default(), &params) else {
        return std::ptr::null_mut();
    };
    let hop = model.hop_size;
    Box::into_raw(Box::new(Denoiser {
        model,
        input: Array2::zeros((1, hop)),
        output: Array2::zeros((1, hop)),
    }))
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn denoise_frame_length(state: *mut Denoiser) -> usize {
    unsafe { denoiser(state) }.model.hop_size
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn denoise_buffer(state: *mut Denoiser) -> *mut f32 {
    unsafe { denoiser(state) }.input.as_mut_ptr()
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn denoise_process(state: *mut Denoiser) -> f32 {
    let state = unsafe { denoiser(state) };
    match state
        .model
        .process(state.input.view(), state.output.view_mut())
    {
        Ok(snr) => {
            state.input.assign(&state.output);
            snr
        }
        Err(_) => f32::NAN,
    }
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn denoise_set_atten_lim(state: *mut Denoiser, atten_lim_db: f32) {
    unsafe { denoiser(state) }.model.set_atten_lim(atten_lim_db);
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn denoise_free(state: *mut Denoiser) {
    if !state.is_null() {
        // SAFETY: the pointer came from Box::into_raw in denoise_new and is freed once.
        drop(unsafe { Box::from_raw(state) });
    }
}
