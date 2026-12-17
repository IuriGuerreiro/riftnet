// Riftnet native capture + encode test. Captures one window or the primary monitor, encodes it on the graphics card through Media Foundation and prints timings. Sends nothing.
// natenc.exe [window=<title>] [w=1920] [h=1080] [fps=120] [mbps=20] [secs=10] [prio=0] [out=<file.h264>]
#[cfg(not(windows))] fn main() {}
#[cfg(windows)] fn main() { if let Err(e) = unsafe { win::run() } { println!("RESULT {{\"err\":{:?}}}", e.to_string()); std::process::exit(1) } }
#[cfg(windows)]
mod win {
use std::{collections::{HashMap, VecDeque}, io::Write, mem::ManuallyDrop, sync::{Arc, Mutex}, time::{Duration, Instant}};
use windows::{
    Foundation::{TimeSpan, TypedEventHandler}, Graphics::{Capture::*, DirectX::{Direct3D11::IDirect3DDevice, DirectXPixelFormat}, SizeInt32},
    Win32::{Foundation::*, Graphics::{Direct3D::*, Direct3D11::*, Dwm::*, Dxgi::{Common::*, *}, Gdi::*}, Media::MediaFoundation::*,
        System::{Com::*, Performance::*, Threading::*, Variant::VARIANT, WinRT::{Direct3D11::*, Graphics::Capture::IGraphicsCaptureItemInterop}},
        UI::{HiDpi::*, WindowsAndMessaging::{FindWindowW, GetClientRect}}},
    core::{HSTRING, IInspectable, Interface, PCWSTR, PWSTR, Result},
};
#[link(name = "gdi32")] unsafe extern "system" { fn D3DKMTSetProcessSchedulingPriorityClass(p: HANDLE, c: i32) -> i32; }
struct Slot { tex: ID3D11Texture2D, view: ID3D11VideoProcessorOutputView, busy: bool }
#[derive(Default, Clone)] struct Stats { arrived: u32, wanted: u32, no_slot: u32, replaced: u32, fed: u32, out: u32, keys: u32, bytes: u64, resized: u32, errors: u32, err: String, crop: String }
struct Enc { mft: IMFTransform, needs: u32, pending: Option<usize>, at: HashMap<i64, (usize, f64)>, ts: Vec<i64>, lat: Vec<f64>, enc: Vec<f64>, gaps: Vec<f64>, last: f64, file: Option<std::fs::File> }
struct Cap { ctx: ID3D11DeviceContext, vdev: ID3D11VideoDevice, vctx: ID3D11VideoContext1, rt: IDirect3DDevice, en: ID3D11VideoProcessorEnumerator, vp: ID3D11VideoProcessor, size: SizeInt32, slots: Vec<Slot>, due: i64, w: u32, h: u32, fps: u32, hwnd: Option<HWND>, enc: Enc, s: Stats, live: bool, stop: bool }
// SAFETY: test program; the D3D device is multithread protected, the MFT is free threaded and everything goes through one mutex.
unsafe impl Send for Cap {}
struct Gen(IMFMediaEventGenerator); unsafe impl Send for Gen {}
fn now_ms() -> f64 { let (mut q, mut f) = (0, 0); unsafe { let _ = QueryPerformanceCounter(&mut q); let _ = QueryPerformanceFrequency(&mut f); } q as f64 * 1e3 / f as f64 }
unsafe fn processor(v: &ID3D11VideoDevice, c: &ID3D11VideoContext1, s: SizeInt32, w: u32, h: u32, fps: u32) -> Result<(ID3D11VideoProcessorEnumerator, ID3D11VideoProcessor)> { unsafe {
    let r = DXGI_RATIONAL { Numerator: fps, Denominator: 1 };
    let d = D3D11_VIDEO_PROCESSOR_CONTENT_DESC { InputFrameFormat: D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE, InputFrameRate: r, InputWidth: s.Width as u32, InputHeight: s.Height as u32, OutputFrameRate: r, OutputWidth: w, OutputHeight: h, Usage: D3D11_VIDEO_USAGE_OPTIMAL_SPEED };
    let en = v.CreateVideoProcessorEnumerator(&d)?; let vp = v.CreateVideoProcessor(&en, 0)?;
    c.VideoProcessorSetStreamColorSpace1(&vp, 0, DXGI_COLOR_SPACE_RGB_FULL_G22_NONE_P709); c.VideoProcessorSetOutputColorSpace1(&vp, DXGI_COLOR_SPACE_YCBCR_STUDIO_G22_LEFT_P709); c.VideoProcessorSetStreamAutoProcessingMode(&vp, 0, false);
    Ok((en, vp)) } }
unsafe fn inside(hwnd: HWND, s: SizeInt32) -> Option<RECT> { unsafe {
    let (mut f, mut c, mut p) = (RECT::default(), RECT::default(), POINT::default()); DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, (&raw mut f).cast(), size_of::<RECT>() as u32).ok()?; GetClientRect(hwnd, &mut c).ok()?; if !ClientToScreen(hwnd, &mut p).as_bool() { return None }
    let (x, y) = ((p.x - f.left).max(0), (p.y - f.top).max(0)); let r = RECT { left: x, top: y, right: (x + c.right).min(s.Width), bottom: (y + c.bottom).min(s.Height) }; (r.right - r.left > 16 && r.bottom - r.top > 16).then_some(r) } }
unsafe fn out_view(v: &ID3D11VideoDevice, tex: &ID3D11Texture2D, en: &ID3D11VideoProcessorEnumerator) -> Result<ID3D11VideoProcessorOutputView> { unsafe {
    let d = D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC { ViewDimension: D3D11_VPOV_DIMENSION_TEXTURE2D, Anonymous: D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC_0 { Texture2D: D3D11_TEX2D_VPOV { MipSlice: 0 } } };
    let mut o = None; v.CreateVideoProcessorOutputView(tex, en, &d, Some(&mut o))?; Ok(o.unwrap()) } }
impl Cap {
    unsafe fn frame(&mut self, pool: &Direct3D11CaptureFramePool) -> Result<()> { unsafe {
        let Ok(f) = pool.TryGetNextFrame() else { return Ok(()) }; if self.stop { return Ok(()) }
        self.s.arrived += 1; let now = f.SystemRelativeTime()?.Duration; let step = 10_000_000 / self.fps as i64;
        if now < self.due - step / 4 { return Ok(()) }
        self.due = if now - self.due > step { now + step } else { self.due + step }; self.s.wanted += 1;
        let cs = f.ContentSize()?;
        if cs != self.size && cs.Width > 0 && cs.Height > 0 { self.size = cs; self.s.resized += 1; let (en, vp) = processor(&self.vdev, &self.vctx, cs, self.w, self.h, self.fps)?; for sl in &mut self.slots { sl.view = out_view(&self.vdev, &sl.tex, &en)?; } self.en = en; self.vp = vp; return pool.Recreate(&self.rt, DirectXPixelFormat::B8G8R8A8UIntNormalized, 3, cs); }
        let Some(i) = self.slots.iter().position(|s| !s.busy) else { self.s.no_slot += 1; return Ok(()) };
        let tex: ID3D11Texture2D = f.Surface()?.cast::<IDirect3DDxgiInterfaceAccess>()?.GetInterface()?;
        let d = D3D11_VIDEO_PROCESSOR_INPUT_VIEW_DESC { FourCC: 0, ViewDimension: D3D11_VPIV_DIMENSION_TEXTURE2D, Anonymous: D3D11_VIDEO_PROCESSOR_INPUT_VIEW_DESC_0 { Texture2D: D3D11_TEX2D_VPIV { MipSlice: 0, ArraySlice: 0 } } };
        let mut iv = None; self.vdev.CreateVideoProcessorInputView(&tex, &self.en, &d, Some(&mut iv))?;
        if let Some(r) = self.hwnd.and_then(|h| inside(h, self.size)) { self.vctx.VideoProcessorSetStreamSourceRect(&self.vp, 0, true, Some(&r)); self.s.crop = format!("{},{} {}x{}", r.left, r.top, r.right - r.left, r.bottom - r.top); }
        let mut st = D3D11_VIDEO_PROCESSOR_STREAM { Enable: true.into(), pInputSurface: ManuallyDrop::new(iv), ..Default::default() };
        let r = self.vctx.VideoProcessorBlt(&self.vp, &self.slots[i].view, 0, std::slice::from_ref(&st)); ManuallyDrop::drop(&mut st.pInputSurface); r?; self.ctx.Flush();
        self.slots[i].busy = true; self.enc.ts[i] = now;
        if let Some(old) = self.enc.pending.replace(i) { self.slots[old].busy = false; self.s.replaced += 1; }
        self.feed() } }
    unsafe fn feed(&mut self) -> Result<()> { unsafe {
        if self.enc.needs == 0 { return Ok(()) } let Some(i) = self.enc.pending.take() else { return Ok(()) };
        let b = MFCreateDXGISurfaceBuffer(&ID3D11Texture2D::IID, &self.slots[i].tex, 0, false)?; let len = b.cast::<IMF2DBuffer>()?.GetContiguousLength()?; b.SetCurrentLength(len)?;
        let s = MFCreateSample()?; s.AddBuffer(&b)?; let t = self.enc.ts[i]; s.SetSampleTime(t)?; s.SetSampleDuration(10_000_000 / self.fps as i64)?;
        self.enc.needs -= 1; self.enc.at.insert(t, (i, now_ms())); self.enc.mft.ProcessInput(0, &s, 0)?; self.s.fed += 1; Ok(()) } }
    unsafe fn output(&mut self) -> Result<()> { unsafe {
        let mut b = [MFT_OUTPUT_DATA_BUFFER::default()]; let mut st = 0; let r = self.enc.mft.ProcessOutput(0, &mut b, &mut st);
        let s = ManuallyDrop::take(&mut b[0].pSample); drop(ManuallyDrop::take(&mut b[0].pEvents));
        if let Err(e) = r { if e.code() == MF_E_TRANSFORM_STREAM_CHANGE { let t = self.enc.mft.GetOutputAvailableType(0, 0)?; return self.enc.mft.SetOutputType(0, &t, 0); } return Err(e) }
        let Some(s) = s else { return Ok(()) }; let done = now_ms(); let t = s.GetSampleTime()?; let key = s.GetUINT32(&MFSampleExtension_CleanPoint).unwrap_or(0) == 1;
        let buf = s.ConvertToContiguousBuffer()?; let (mut p, mut n) = (std::ptr::null_mut(), 0); buf.Lock(&mut p, None, Some(&mut n))?;
        if let Some(f) = &mut self.enc.file { let _ = f.write_all(std::slice::from_raw_parts(p, n as usize)); } buf.Unlock()?;
        if let Some((i, fed)) = self.enc.at.remove(&t) { self.slots[i].busy = false; if self.live { self.enc.lat.push(done - t as f64 / 1e4); self.enc.enc.push(done - fed); } }
        if self.live { if self.enc.last > 0. { self.enc.gaps.push(done - self.enc.last) } self.enc.last = done; } self.s.out += 1; self.s.keys += key as u32; self.s.bytes += n as u64; Ok(()) } }
    fn note(&mut self, r: Result<()>) { if let Err(e) = r { self.s.errors += 1; self.s.err = e.to_string(); } }
}
unsafe fn name(a: &IMFActivate) -> String { unsafe { let (mut p, mut n) = (PWSTR::null(), 0); if a.GetAllocatedString(&MFT_FRIENDLY_NAME_Attribute, &mut p, &mut n).is_err() { return "?".into() } let s = p.to_string().unwrap_or_default(); CoTaskMemFree(Some(p.0 as _)); s } }
unsafe fn encoder(dev: &ID3D11Device, w: u32, h: u32, fps: u32, bps: u32) -> Result<(IMFTransform, String, Vec<String>)> { unsafe {
    let (i, o) = (MFT_REGISTER_TYPE_INFO { guidMajorType: MFMediaType_Video, guidSubtype: MFVideoFormat_NV12 }, MFT_REGISTER_TYPE_INFO { guidMajorType: MFMediaType_Video, guidSubtype: MFVideoFormat_H264 });
    let (mut list, mut n) = (std::ptr::null_mut(), 0); let luid = dev.cast::<IDXGIDevice>()?.GetAdapter()?.GetDesc()?.AdapterLuid; let mut at = None; MFCreateAttributes(&mut at, 1)?; let at = at.unwrap();
    at.SetBlob(&MFT_ENUM_ADAPTER_LUID, std::slice::from_raw_parts((&raw const luid).cast(), size_of_val(&luid)))?;
    MFTEnum2(MFT_CATEGORY_VIDEO_ENCODER, MFT_ENUM_FLAG_HARDWARE | MFT_ENUM_FLAG_SORTANDFILTER, Some(&i), Some(&o), &at, &mut list, &mut n)?;
    let acts: Vec<IMFActivate> = (0..n as usize).filter_map(|k| std::ptr::read(list.add(k))).collect(); CoTaskMemFree(Some(list as _));
    let (mut tok, mut mgr) = (0, None); MFCreateDXGIDeviceManager(&mut tok, &mut mgr)?; let mgr = mgr.unwrap(); mgr.ResetDevice(dev, tok)?;
    let (mut notes, mut last) = (vec![], None);
    for a in &acts { let nm = name(a); let r = (|| -> Result<IMFTransform> {
        let m: IMFTransform = a.ActivateObject()?; let at = m.GetAttributes()?; at.SetUINT32(&MF_TRANSFORM_ASYNC_UNLOCK, 1)?; let _ = at.SetUINT32(&MF_LOW_LATENCY, 1);
        m.ProcessMessage(MFT_MESSAGE_SET_D3D_MANAGER, mgr.as_raw() as usize)?;
        let c: ICodecAPI = m.cast()?; let set = |g: &windows::core::GUID, v: VARIANT, l: &str, notes: &mut Vec<String>| if let Err(e) = c.SetValue(g, &v) { notes.push(format!("{l}: {}", e.code())) };
        set(&CODECAPI_AVEncCommonRateControlMode, VARIANT::from(eAVEncCommonRateControlMode_CBR.0 as u32), "cbr", &mut notes); set(&CODECAPI_AVEncCommonMeanBitRate, VARIANT::from(bps), "bitrate", &mut notes);
        set(&CODECAPI_AVLowLatencyMode, VARIANT::from(true), "lowlatency", &mut notes); set(&CODECAPI_AVEncMPVDefaultBPictureCount, VARIANT::from(0u32), "noB", &mut notes);
        set(&CODECAPI_AVEncMPVGOPSize, VARIANT::from(fps * 10), "gop first", &mut notes);
        let mk = |sub| -> Result<IMFMediaType> { let t = MFCreateMediaType()?; t.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video)?; t.SetGUID(&MF_MT_SUBTYPE, &sub)?; t.SetUINT64(&MF_MT_FRAME_SIZE, (w as u64) << 32 | h as u64)?; t.SetUINT64(&MF_MT_FRAME_RATE, (fps as u64) << 32 | 1)?; t.SetUINT64(&MF_MT_PIXEL_ASPECT_RATIO, 1 << 32 | 1)?; t.SetUINT32(&MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive.0 as u32)?;
            t.SetUINT32(&MF_MT_VIDEO_PRIMARIES, MFVideoPrimaries_BT709.0 as u32)?; t.SetUINT32(&MF_MT_TRANSFER_FUNCTION, MFVideoTransFunc_709.0 as u32)?; t.SetUINT32(&MF_MT_YUV_MATRIX, MFVideoTransferMatrix_BT709.0 as u32)?; t.SetUINT32(&MF_MT_VIDEO_NOMINAL_RANGE, MFNominalRange_16_235.0 as u32)?; Ok(t) };
        let o = mk(MFVideoFormat_H264)?; o.SetUINT32(&MF_MT_AVG_BITRATE, bps)?; o.SetUINT32(&MF_MT_MAX_KEYFRAME_SPACING, fps * 10)?; o.SetUINT32(&MF_MT_MPEG2_PROFILE, eAVEncH264VProfile_High.0 as u32)?; m.SetOutputType(0, &o, 0)?; m.SetInputType(0, &mk(MFVideoFormat_NV12)?, 0)?;
        set(&CODECAPI_AVEncMPVGOPSize, VARIANT::from(fps * 10), "gop", &mut notes); if let Ok(v) = c.GetValue(&CODECAPI_AVEncMPVGOPSize) { notes.push(format!("gop is {:?}", u32::try_from(&v))) }
        m.ProcessMessage(MFT_MESSAGE_NOTIFY_BEGIN_STREAMING, 0)?; m.ProcessMessage(MFT_MESSAGE_NOTIFY_START_OF_STREAM, 0)?; Ok(m) })();
        match r { Ok(m) => return Ok((m, nm, notes)), Err(e) => { notes.push(format!("{nm}: {e}")); last = Some(e) } } }
    for n in &notes { println!("NOTE {n}") } Err(last.unwrap_or_else(|| windows::core::Error::new(E_FAIL, "no graphics card H.264 encoder"))) } }
fn pct(v: &mut [f64]) -> String { if v.is_empty() { return "null".into() } v.sort_by(f64::total_cmp); let g = |p: f64| v[((v.len() - 1) as f64 * p) as usize]; format!("{{\"med\":{:.1},\"p95\":{:.1},\"p99\":{:.1},\"max\":{:.1}}}", g(0.5), g(0.95), g(0.99), g(1.0)) }
pub unsafe fn run() -> Result<()> { unsafe {
    let a: HashMap<String, String> = std::env::args().skip(1).filter_map(|x| x.split_once('=').map(|(k, v)| (k.into(), v.into()))).collect(); let num = |k: &str, d: u32| a.get(k).and_then(|v| v.parse().ok()).unwrap_or(d);
    let (w, h, fps, mbps, secs, prio) = (num("w", 1920), num("h", 1080), num("fps", 120), num("mbps", 20), num("secs", 10), num("prio", 0));
    let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2); CoInitializeEx(None, COINIT_MULTITHREADED).ok()?; MFStartup(MF_VERSION, MFSTARTUP_FULL)?;
    let ps = PROCESS_POWER_THROTTLING_STATE { Version: PROCESS_POWER_THROTTLING_CURRENT_VERSION, ControlMask: PROCESS_POWER_THROTTLING_IGNORE_TIMER_RESOLUTION, StateMask: 0 }; let _ = SetProcessInformation(GetCurrentProcess(), ProcessPowerThrottling, (&raw const ps).cast(), size_of_val(&ps) as u32);
    let pr = if prio > 0 { D3DKMTSetProcessSchedulingPriorityClass(GetCurrentProcess(), prio as i32) } else { 0 };
    let (mut dev, mut ctx) = (None, None); D3D11CreateDevice(None, D3D_DRIVER_TYPE_HARDWARE, HMODULE::default(), D3D11_CREATE_DEVICE_BGRA_SUPPORT | D3D11_CREATE_DEVICE_VIDEO_SUPPORT, None, D3D11_SDK_VERSION, Some(&mut dev), None, Some(&mut ctx))?; let (dev, ctx) = (dev.unwrap(), ctx.unwrap());
    let _ = dev.cast::<ID3D11Multithread>()?.SetMultithreadProtected(true); let dx: IDXGIDevice = dev.cast()?; let tp = dx.SetGPUThreadPriority(7).is_ok(); let rt: IDirect3DDevice = CreateDirect3D11DeviceFromDXGIDevice(&dx)?.cast()?;
    let (mft, nm, notes) = encoder(&dev, w, h, fps, mbps * 1_000_000)?;
    let interop = windows::core::factory::<GraphicsCaptureItem, IGraphicsCaptureItemInterop>()?;
    let hwnd = match a.get("window") { Some(t) => Some(FindWindowW(PCWSTR::null(), &HSTRING::from(t.as_str()))?), None => None };
    let item: GraphicsCaptureItem = match hwnd { Some(h) => interop.CreateForWindow(h)?, None => interop.CreateForMonitor(MonitorFromPoint(POINT { x: 0, y: 0 }, MONITOR_DEFAULTTOPRIMARY))? };
    let size = item.Size()?; let pool = Direct3D11CaptureFramePool::CreateFreeThreaded(&rt, DirectXPixelFormat::B8G8R8A8UIntNormalized, 3, size)?; let session = pool.CreateCaptureSession(&item)?; let _ = session.SetMinUpdateInterval(TimeSpan { Duration: 10_000 }); let _ = session.SetIsBorderRequired(false);
    let vdev: ID3D11VideoDevice = dev.cast()?; let vctx: ID3D11VideoContext1 = ctx.cast()?; let (en, vp) = processor(&vdev, &vctx, size, w, h, fps)?; let mut slots = vec![];
    for _ in 0..8 { let d = D3D11_TEXTURE2D_DESC { Width: w, Height: h, MipLevels: 1, ArraySize: 1, Format: DXGI_FORMAT_NV12, SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 }, Usage: D3D11_USAGE_DEFAULT, BindFlags: (D3D11_BIND_RENDER_TARGET.0 | D3D11_BIND_SHADER_RESOURCE.0) as u32, CPUAccessFlags: 0, MiscFlags: 0 };
        let mut t = None; dev.CreateTexture2D(&d, None, Some(&mut t))?; let tex = t.unwrap(); let view = out_view(&vdev, &tex, &en)?; slots.push(Slot { tex, view, busy: false }); }
    let evs = Gen(mft.cast()?); let file = a.get("out").and_then(|p| std::fs::File::create(p).ok());
    let cap = Arc::new(Mutex::new(Cap { ctx, vdev, vctx, rt, en, vp, size, slots, due: 0, w, h, fps, hwnd, enc: Enc { mft: mft.clone(), needs: 0, pending: None, at: HashMap::new(), ts: vec![0; 8], lat: vec![], enc: vec![], gaps: vec![], last: 0., file }, s: Stats::default(), live: false, stop: false }));
    let c = cap.clone(); std::thread::spawn(move || { let evs = evs; let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        while let Ok(e) = evs.0.GetEvent(MEDIA_EVENT_GENERATOR_GET_EVENT_FLAGS(0)) { let Ok(t) = e.GetType() else { break }; let mut g = c.lock().unwrap(); if g.stop { break }
            let r = if t == METransformNeedInput.0 as u32 { g.enc.needs += 1; g.feed() } else if t == METransformHaveOutput.0 as u32 { g.output() } else { Ok(()) }; g.note(r); } });
    let c = cap.clone(); pool.FrameArrived(&TypedEventHandler::<Direct3D11CaptureFramePool, IInspectable>::new(move |p, _| { if let (Some(p), Ok(mut g)) = (p.as_ref(), c.lock()) { let r = g.frame(p); g.note(r); } Ok(()) }))?; session.StartCapture()?;
    std::thread::sleep(Duration::from_secs(2)); let (s0, t0) = { let mut g = cap.lock().unwrap(); g.live = true; (g.s.clone(), Instant::now()) };
    let mut per = VecDeque::new(); let mut prev = s0.out; for _ in 0..secs { std::thread::sleep(Duration::from_secs(1)); let n = cap.lock().unwrap().s.out; per.push_back((n - prev).to_string()); prev = n; }
    let mut g = cap.lock().unwrap(); let d = t0.elapsed().as_secs_f64(); g.stop = true; let s1 = g.s.clone(); let r = |a: u32, b: u32| (a - b) as f64 / d;
    let (lat, enc, gaps) = (pct(&mut g.enc.lat.clone()), pct(&mut g.enc.enc.clone()), pct(&mut g.enc.gaps.clone())); let src = g.size; drop(g);
    println!("RESULT {{\"encoder\":{nm:?},\"src\":\"{}x{}\",\"crop\":{:?},\"sent\":\"{w}x{h}\",\"target\":{fps},\"arrived\":{:.1},\"wanted\":{:.1},\"encFps\":{:.1},\"perSecond\":[{}],\"noSlot\":{},\"replaced\":{},\"mbps\":{:.1},\"keys\":{},\"captureToEncodedMs\":{lat},\"encodeMs\":{enc},\"gapMs\":{gaps},\"errors\":{},\"err\":{:?},\"prioStatus\":{pr},\"threadPrio\":{tp},\"notes\":{notes:?}}}",
        src.Width, src.Height, s1.crop, r(s1.arrived, s0.arrived), r(s1.wanted, s0.wanted), r(s1.out, s0.out), Vec::from(per).join(","), s1.no_slot - s0.no_slot, s1.replaced - s0.replaced, (s1.bytes - s0.bytes) as f64 * 8. / d / 1e6, s1.keys - s0.keys, s1.errors, s1.err);
    let _ = std::io::stdout().flush(); let _ = session.Close(); let _ = pool.Close(); std::process::exit(0) } }
}
