use std::mem::ManuallyDrop;
use std::sync::Mutex;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use napi::bindgen_prelude::*;
use napi::threadsafe_function::{ThreadsafeFunction, ThreadsafeFunctionCallMode};
use napi_derive::napi;
use windows::Foundation::{TimeSpan, TypedEventHandler};
use windows::Graphics::Capture::{
    Direct3D11CaptureFrame, Direct3D11CaptureFramePool, GraphicsCaptureItem, GraphicsCaptureSession,
};
use windows::Graphics::DirectX::Direct3D11::IDirect3DDevice;
use windows::Graphics::DirectX::DirectXPixelFormat;
use windows::Graphics::SizeInt32;
use windows::Win32::Foundation::{CloseHandle, HANDLE, HMODULE, HWND, RECT};
use windows::Win32::Graphics::Direct3D::{
    D3D_DRIVER_TYPE, D3D_DRIVER_TYPE_HARDWARE, D3D_DRIVER_TYPE_UNKNOWN,
};
use windows::Win32::Graphics::Direct3D11::*;
use windows::Win32::Graphics::Dxgi::Common::{
    DXGI_COLOR_SPACE_RGB_FULL_G22_NONE_P709, DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_RATIONAL,
    DXGI_SAMPLE_DESC,
};
use windows::Win32::Graphics::Dxgi::{
    CreateDXGIFactory1, DXGI_ADAPTER_FLAG_SOFTWARE, DXGI_GPU_PREFERENCE_HIGH_PERFORMANCE,
    DXGI_SHARED_RESOURCE_READ, DXGI_SHARED_RESOURCE_WRITE, IDXGIAdapter, IDXGIAdapter1,
    IDXGIDevice, IDXGIFactory1, IDXGIFactory6, IDXGIResource1,
};
use windows::Win32::Graphics::Gdi::{MONITOR_DEFAULTTONEAREST, MonitorFromRect};
use windows::Win32::System::Threading::{CreateEventW, WaitForSingleObject};
use windows::Win32::System::WinRT::Direct3D11::{
    CreateDirect3D11DeviceFromDXGIDevice, IDirect3DDxgiInterfaceAccess,
};
use windows::Win32::System::WinRT::Graphics::Capture::IGraphicsCaptureItemInterop;
use windows::Win32::UI::WindowsAndMessaging::IsWindow;
use windows::core::{Interface, PCWSTR, factory};

use crate::size::{even, fit};

const MAX_SLOTS: usize = 8;
const GPU_WAIT_MS: u32 = 100;
// INVARIANT: WGC sends nothing for a still screen, but the encoder needs frames to serve new viewers.
const IDLE_RESEND: Duration = Duration::from_millis(500);

type OnFrame = ThreadsafeFunction<CaptureFrame, Unknown<'static>, CaptureFrame, Status, true, true>;

static SESSION: Mutex<Option<(Sender<Msg>, JoinHandle<()>)>> = Mutex::new(None);
static NEXT_SLOT: AtomicU32 = AtomicU32::new(1);

#[napi(object)]
pub struct CaptureTarget {
    pub window: Option<String>,
    pub monitor: Option<crate::NativeRect>,
    pub vendor_id: u32,
    pub device_id: u32,
    pub fps: u32,
    pub max_pixels: u32,
}

#[napi(object)]
pub struct CaptureSize {
    pub width: u32,
    pub height: u32,
}

#[napi(object)]
pub struct CaptureFrame {
    pub ended: bool,
    pub slot: u32,
    pub handle: Buffer,
    pub width: u32,
    pub height: u32,
    pub timestamp: f64,
}

enum Msg {
    Frame,
    Release(u32),
    Rate(u32, Option<u32>),
    Closed,
    Stop,
}

#[napi]
pub fn graphics_cards() -> Vec<String> {
    let Ok(factory) = (unsafe { CreateDXGIFactory1::<IDXGIFactory6>() }) else {
        return Vec::new();
    };
    let mut names: Vec<String> = Vec::new();
    let cards = (0..)
        .map_while(|i| unsafe {
            factory
                .EnumAdapterByGpuPreference::<IDXGIAdapter>(i, DXGI_GPU_PREFERENCE_HIGH_PERFORMANCE)
                .ok()
        })
        .filter_map(|a| {
            let desc = unsafe { a.cast::<IDXGIAdapter1>().ok()?.GetDesc1().ok()? };
            if desc.Flags & DXGI_ADAPTER_FLAG_SOFTWARE.0 as u32 != 0 {
                return None;
            }
            let name = String::from_utf16_lossy(&desc.Description);
            Some(name.trim_end_matches('\0').to_string())
        });
    for name in cards {
        if !names.contains(&name) {
            names.push(name);
        }
    }
    names
}

#[napi]
pub fn capture_start(target: CaptureTarget, on_frame: OnFrame) -> Result<CaptureSize> {
    capture_stop();
    let (tx, rx) = channel();
    let (ready_tx, ready_rx) = channel();
    let events = tx.clone();
    let thread = std::thread::spawn(move || match Capture::new(&target, events) {
        Ok(capture) => {
            let (width, height) = even(capture.size.Width, capture.size.Height);
            let _ = ready_tx.send(Ok(CaptureSize { width, height }));
            if let Err(e) = capture.run(&rx, &on_frame) {
                eprintln!("screen capture failed: {e}");
                let ended = CaptureFrame {
                    ended: true,
                    slot: 0,
                    handle: Vec::new().into(),
                    width: 0,
                    height: 0,
                    timestamp: 0.0,
                };
                on_frame.call(Ok(ended), ThreadsafeFunctionCallMode::NonBlocking);
            }
        }
        Err(e) => {
            let _ = ready_tx.send(Err(e.to_string()));
        }
    });
    let size = ready_rx
        .recv()
        .map_err(|e| Error::from_reason(e.to_string()))?
        .map_err(Error::from_reason)?;
    *SESSION.lock().unwrap_or_else(|e| e.into_inner()) = Some((tx, thread));
    Ok(size)
}

#[napi]
pub fn capture_rate(fps: u32, max_pixels: Option<u32>) {
    if let Some((tx, _)) = SESSION.lock().unwrap_or_else(|e| e.into_inner()).as_ref() {
        let _ = tx.send(Msg::Rate(fps, max_pixels));
    }
}

#[napi]
pub fn capture_release(slot: u32) {
    if let Some((tx, _)) = SESSION.lock().unwrap_or_else(|e| e.into_inner()).as_ref() {
        let _ = tx.send(Msg::Release(slot));
    }
}

#[napi]
pub fn capture_stop() {
    let session = SESSION.lock().unwrap_or_else(|e| e.into_inner()).take();
    if let Some((tx, thread)) = session {
        let _ = tx.send(Msg::Stop);
        let _ = thread.join();
    }
}

struct Slot {
    id: u32,
    texture: ID3D11Texture2D,
    view: Option<ID3D11VideoProcessorOutputView>,
    handle: HANDLE,
    busy: bool,
}

impl Drop for Slot {
    fn drop(&mut self) {
        let _ = unsafe { CloseHandle(self.handle) };
    }
}

struct Scaler {
    device: ID3D11VideoDevice,
    context: ID3D11VideoContext1,
    formats: ID3D11VideoProcessorEnumerator,
    processor: ID3D11VideoProcessor,
}

impl Scaler {
    fn new(
        device: &ID3D11Device5,
        context: &ID3D11DeviceContext4,
        from: SizeInt32,
        (width, height): (u32, u32),
    ) -> windows::core::Result<Self> {
        let device: ID3D11VideoDevice = device.cast()?;
        let context: ID3D11VideoContext1 = context.cast()?;
        let rate = DXGI_RATIONAL {
            Numerator: 60,
            Denominator: 1,
        };
        let desc = D3D11_VIDEO_PROCESSOR_CONTENT_DESC {
            InputFrameFormat: D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE,
            InputFrameRate: rate,
            InputWidth: from.Width as u32,
            InputHeight: from.Height as u32,
            OutputFrameRate: rate,
            OutputWidth: width,
            OutputHeight: height,
            Usage: D3D11_VIDEO_USAGE_OPTIMAL_SPEED,
        };
        let need = (D3D11_VIDEO_PROCESSOR_FORMAT_SUPPORT_INPUT.0
            | D3D11_VIDEO_PROCESSOR_FORMAT_SUPPORT_OUTPUT.0) as u32;
        unsafe {
            let formats = device.CreateVideoProcessorEnumerator(&desc)?;
            if formats.CheckVideoProcessorFormat(DXGI_FORMAT_B8G8R8A8_UNORM)? & need != need {
                return Err(windows::core::Error::new(
                    windows::core::HRESULT(-1),
                    "the graphics card can't resize BGRA pictures",
                ));
            }
            let processor = device.CreateVideoProcessor(&formats, 0)?;
            let rgb = DXGI_COLOR_SPACE_RGB_FULL_G22_NONE_P709;
            context.VideoProcessorSetStreamColorSpace1(&processor, 0, rgb);
            context.VideoProcessorSetOutputColorSpace1(&processor, rgb);
            context.VideoProcessorSetStreamAutoProcessingMode(&processor, 0, false);
            Ok(Self {
                device,
                context,
                formats,
                processor,
            })
        }
    }

    fn view(
        &self,
        texture: &ID3D11Texture2D,
    ) -> windows::core::Result<ID3D11VideoProcessorOutputView> {
        let desc = D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC {
            ViewDimension: D3D11_VPOV_DIMENSION_TEXTURE2D,
            Anonymous: D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC_0 {
                Texture2D: D3D11_TEX2D_VPOV { MipSlice: 0 },
            },
        };
        let mut view = None;
        unsafe {
            self.device.CreateVideoProcessorOutputView(
                texture,
                &self.formats,
                &desc,
                Some(&mut view),
            )?;
        }
        view.ok_or_else(windows::core::Error::from_win32)
    }

    fn draw(
        &self,
        source: &ID3D11Texture2D,
        target: &ID3D11VideoProcessorOutputView,
    ) -> windows::core::Result<()> {
        let desc = D3D11_VIDEO_PROCESSOR_INPUT_VIEW_DESC {
            FourCC: 0,
            ViewDimension: D3D11_VPIV_DIMENSION_TEXTURE2D,
            Anonymous: D3D11_VIDEO_PROCESSOR_INPUT_VIEW_DESC_0 {
                Texture2D: D3D11_TEX2D_VPIV {
                    MipSlice: 0,
                    ArraySlice: 0,
                },
            },
        };
        let mut input = None;
        unsafe {
            self.device.CreateVideoProcessorInputView(
                source,
                &self.formats,
                &desc,
                Some(&mut input),
            )?;
            let mut stream = D3D11_VIDEO_PROCESSOR_STREAM {
                Enable: true.into(),
                pInputSurface: ManuallyDrop::new(input),
                ..Default::default()
            };
            let drawn = self.context.VideoProcessorBlt(
                &self.processor,
                target,
                0,
                std::slice::from_ref(&stream),
            );
            ManuallyDrop::drop(&mut stream.pInputSurface);
            drawn
        }
    }
}

struct Capture {
    device: ID3D11Device5,
    context: ID3D11DeviceContext4,
    fence: ID3D11Fence,
    fence_value: u64,
    fence_event: HANDLE,
    winrt_device: IDirect3DDevice,
    pool: Direct3D11CaptureFramePool,
    session: GraphicsCaptureSession,
    size: SizeInt32,
    max_pixels: u32,
    output: (u32, u32),
    scaler: Option<Scaler>,
    latest: Option<Direct3D11CaptureFrame>,
    _item: GraphicsCaptureItem,
    window: Option<HWND>,
    slots: Vec<Slot>,
    period: Duration,
}

impl Drop for Capture {
    fn drop(&mut self) {
        let _ = self.session.Close();
        self.latest = None;
        let _ = self.pool.Close();
        let _ = unsafe { CloseHandle(self.fence_event) };
    }
}

fn create_device(vendor_id: u32, device_id: u32) -> windows::core::Result<ID3D11Device> {
    let adapter = unsafe {
        let factory: IDXGIFactory1 = CreateDXGIFactory1()?;
        (0..)
            .map_while(|i| factory.EnumAdapters1(i).ok())
            .find(|a| {
                a.GetDesc1()
                    .is_ok_and(|d| d.VendorId == vendor_id && d.DeviceId == device_id)
            })
            .and_then(|a| a.cast::<IDXGIAdapter>().ok())
    };
    let driver = if adapter.is_some() {
        D3D_DRIVER_TYPE_UNKNOWN
    } else {
        D3D_DRIVER_TYPE_HARDWARE
    };
    let video = D3D11_CREATE_DEVICE_BGRA_SUPPORT | D3D11_CREATE_DEVICE_VIDEO_SUPPORT;
    open_device(adapter.as_ref(), driver, video)
        .or_else(|_| open_device(adapter.as_ref(), driver, D3D11_CREATE_DEVICE_BGRA_SUPPORT))
}

fn open_device(
    adapter: Option<&IDXGIAdapter>,
    driver: D3D_DRIVER_TYPE,
    flags: D3D11_CREATE_DEVICE_FLAG,
) -> windows::core::Result<ID3D11Device> {
    let mut device = None;
    unsafe {
        D3D11CreateDevice(
            adapter,
            driver,
            HMODULE::default(),
            flags,
            None,
            D3D11_SDK_VERSION,
            Some(&mut device),
            None,
            None,
        )?;
    }
    device.ok_or_else(windows::core::Error::from_win32)
}

fn window_handle(id: &str) -> HWND {
    HWND(id.parse::<isize>().unwrap_or(0) as *mut _)
}

fn capture_item(target: &CaptureTarget) -> windows::core::Result<GraphicsCaptureItem> {
    let interop = factory::<GraphicsCaptureItem, IGraphicsCaptureItemInterop>()?;
    if let Some(window) = &target.window {
        return unsafe { interop.CreateForWindow(window_handle(window)) };
    }
    let rect = target.monitor.as_ref().map_or(RECT::default(), |r| RECT {
        left: r.x,
        top: r.y,
        right: r.x.saturating_add_unsigned(r.width),
        bottom: r.y.saturating_add_unsigned(r.height),
    });
    unsafe { interop.CreateForMonitor(MonitorFromRect(&rect, MONITOR_DEFAULTTONEAREST)) }
}

impl Capture {
    fn new(target: &CaptureTarget, events: Sender<Msg>) -> windows::core::Result<Self> {
        let base = create_device(target.vendor_id, target.device_id)?;
        let context: ID3D11DeviceContext4 = unsafe { base.GetImmediateContext()? }.cast()?;
        let device: ID3D11Device5 = base.cast()?;
        let mut fence: Option<ID3D11Fence> = None;
        unsafe { device.CreateFence(0, D3D11_FENCE_FLAG_NONE, &mut fence)? };
        let fence = fence.ok_or_else(windows::core::Error::from_win32)?;
        let dxgi: IDXGIDevice = base.cast()?;
        let winrt_device: IDirect3DDevice =
            unsafe { CreateDirect3D11DeviceFromDXGIDevice(&dxgi)? }.cast()?;

        let item = capture_item(target)?;
        let size = item.Size()?;
        let pool = Direct3D11CaptureFramePool::CreateFreeThreaded(
            &winrt_device,
            DirectXPixelFormat::B8G8R8A8UIntNormalized,
            3,
            size,
        )?;
        let arrived = events.clone();
        pool.FrameArrived(&TypedEventHandler::new(move |_, _| {
            let _ = arrived.send(Msg::Frame);
            Ok(())
        }))?;
        item.Closed(&TypedEventHandler::new(move |_, _| {
            let _ = events.send(Msg::Closed);
            Ok(())
        }))?;
        let session = pool.CreateCaptureSession(&item)?;
        let _ = session.SetIsBorderRequired(false);
        let fence_event = unsafe { CreateEventW(None, false, false, PCWSTR::null())? };
        let mut capture = Self {
            device,
            context,
            fence,
            fence_value: 0,
            fence_event,
            winrt_device,
            pool,
            session,
            size,
            max_pixels: target.max_pixels,
            output: even(size.Width, size.Height),
            scaler: None,
            latest: None,
            window: target.window.as_ref().map(|w| window_handle(w)),
            _item: item,
            slots: Vec::new(),
            period: Duration::ZERO,
        };
        capture.set_rate(target.fps);
        capture.set_output();
        capture.session.StartCapture()?;
        Ok(capture)
    }

    // WARN: Windows 11's default interval of about 16 ms gives 48 FPS on a 144 Hz screen. A third of ours never skips a needed frame, and spares fast screens most unneeded copies.
    fn set_rate(&mut self, fps: u32) {
        self.period = Duration::from_secs(1) / fps.clamp(1, 240);
        let interval = TimeSpan {
            Duration: (self.period.as_nanos() / 300) as i64,
        };
        if let Err(e) = self.session.SetMinUpdateInterval(interval) {
            eprintln!("screen capture stays at the Windows default rate: {e}");
        }
    }

    fn set_output(&mut self) {
        self.scaler = None;
        self.slots.clear();
        let full = even(self.size.Width, self.size.Height);
        self.output = fit(full, self.max_pixels);
        if self.output == full {
            return;
        }
        match Scaler::new(&self.device, &self.context, self.size, self.output) {
            Ok(scaler) => self.scaler = Some(scaler),
            Err(e) => self.keep_full_size(&e),
        }
    }

    fn keep_full_size(&mut self, why: &windows::core::Error) {
        eprintln!("screen capture stays at full size: {why}");
        self.scaler = None;
        self.slots.clear();
        self.output = even(self.size.Width, self.size.Height);
    }

    fn run(mut self, rx: &Receiver<Msg>, on_frame: &OnFrame) -> windows::core::Result<()> {
        let started = Instant::now();
        let mut due = started;
        let mut sent = started;
        let mut dirty = false;
        loop {
            let wake = if dirty { due } else { sent + IDLE_RESEND };
            let wait = if self.latest.is_some() {
                wake.saturating_duration_since(Instant::now())
            } else {
                IDLE_RESEND
            };
            match rx.recv_timeout(wait) {
                Ok(Msg::Frame) => dirty |= self.take_frame()?,
                Ok(Msg::Release(id)) => {
                    if let Some(slot) = self.slots.iter_mut().find(|s| s.id == id) {
                        slot.busy = false;
                    }
                }
                Ok(Msg::Rate(fps, max_pixels)) => {
                    self.set_rate(fps);
                    if let Some(max) = max_pixels.filter(|max| *max != self.max_pixels) {
                        self.max_pixels = max;
                        self.set_output();
                        dirty = self.latest.is_some();
                    }
                    due = due.min(Instant::now() + self.period);
                }
                Ok(Msg::Closed) => {
                    return Err(windows::core::Error::new(
                        windows::core::HRESULT(-1),
                        "the captured window closed",
                    ));
                }
                Ok(Msg::Stop) | Err(RecvTimeoutError::Disconnected) => return Ok(()),
                Err(RecvTimeoutError::Timeout) => {}
            }
            if self
                .window
                .is_some_and(|w| !unsafe { IsWindow(Some(w)) }.as_bool())
            {
                return Err(windows::core::Error::new(
                    windows::core::HRESULT(-1),
                    "the captured window closed",
                ));
            }
            let now = Instant::now();
            let ready = dirty && now + self.period / 8 >= due;
            if self.latest.is_none() || !(ready || now - sent >= IDLE_RESEND) {
                continue;
            }
            due = (due + self.period).max(now);
            sent = now;
            if let Some(mut frame) = self.publish()? {
                frame.timestamp = started.elapsed().as_micros() as f64;
                on_frame.call(Ok(frame), ThreadsafeFunctionCallMode::NonBlocking);
                dirty = false;
            }
        }
    }

    fn texture(&self) -> windows::core::Result<ID3D11Texture2D> {
        let (width, height) = self.output;
        let desc = D3D11_TEXTURE2D_DESC {
            Width: width,
            Height: height,
            MipLevels: 1,
            ArraySize: 1,
            Format: DXGI_FORMAT_B8G8R8A8_UNORM,
            SampleDesc: DXGI_SAMPLE_DESC {
                Count: 1,
                Quality: 0,
            },
            Usage: D3D11_USAGE_DEFAULT,
            BindFlags: (D3D11_BIND_SHADER_RESOURCE.0 | D3D11_BIND_RENDER_TARGET.0) as u32,
            CPUAccessFlags: 0,
            MiscFlags: (D3D11_RESOURCE_MISC_SHARED_NTHANDLE.0 | D3D11_RESOURCE_MISC_SHARED.0)
                as u32,
        };
        let mut texture = None;
        unsafe {
            self.device
                .CreateTexture2D(&desc, None, Some(&mut texture))?;
        }
        texture.ok_or_else(windows::core::Error::from_win32)
    }

    fn take_frame(&mut self) -> windows::core::Result<bool> {
        let mut newest = None;
        while let Ok(frame) = self.pool.TryGetNextFrame() {
            newest = Some(frame);
        }
        let Some(frame) = newest else {
            return Ok(false);
        };
        let size = frame.ContentSize()?;
        if size != self.size {
            if size.Width <= 0 || size.Height <= 0 {
                return Ok(false);
            }
            drop(frame);
            self.latest = None;
            self.pool.Recreate(
                &self.winrt_device,
                DirectXPixelFormat::B8G8R8A8UIntNormalized,
                3,
                size,
            )?;
            self.size = size;
            self.set_output();
            return Ok(false);
        }
        self.latest = Some(frame);
        Ok(true)
    }

    fn publish(&mut self) -> windows::core::Result<Option<CaptureFrame>> {
        let index = match self.slots.iter().position(|s| !s.busy) {
            Some(i) => i,
            None if self.slots.len() < MAX_SLOTS => {
                let texture = self.texture()?;
                let view = match self.scaler.as_ref().map(|s| s.view(&texture)).transpose() {
                    Ok(view) => view,
                    Err(e) => {
                        self.keep_full_size(&e);
                        return Ok(None);
                    }
                };
                let resource: IDXGIResource1 = texture.cast()?;
                let handle = unsafe {
                    resource.CreateSharedHandle(
                        None,
                        DXGI_SHARED_RESOURCE_READ.0 | DXGI_SHARED_RESOURCE_WRITE.0,
                        PCWSTR::null(),
                    )?
                };
                self.slots.push(Slot {
                    id: NEXT_SLOT.fetch_add(1, Ordering::Relaxed),
                    texture,
                    view,
                    handle,
                    busy: false,
                });
                self.slots.len() - 1
            }
            None => return Ok(None),
        };
        let Some(latest) = &self.latest else {
            return Ok(None);
        };
        let access: IDirect3DDxgiInterfaceAccess = latest.Surface()?.cast()?;
        let source: ID3D11Texture2D = unsafe { access.GetInterface()? };
        let (width, height) = self.output;
        if let (Some(scaler), Some(view)) = (&self.scaler, &self.slots[index].view)
            && let Err(e) = scaler.draw(&source, view)
        {
            self.keep_full_size(&e);
            return Ok(None);
        }
        let area = D3D11_BOX {
            left: 0,
            top: 0,
            front: 0,
            right: width,
            bottom: height,
            back: 1,
        };
        self.fence_value += 1;
        let slot = &mut self.slots[index];
        unsafe {
            if slot.view.is_none() {
                self.context.CopySubresourceRegion(
                    &slot.texture,
                    0,
                    0,
                    0,
                    0,
                    &source,
                    0,
                    Some(&area),
                );
            }
            self.context.Signal(&self.fence, self.fence_value)?;
            self.fence
                .SetEventOnCompletion(self.fence_value, self.fence_event)?;
            self.context.Flush();
            WaitForSingleObject(self.fence_event, GPU_WAIT_MS);
        }
        slot.busy = true;
        Ok(Some(CaptureFrame {
            ended: false,
            slot: slot.id,
            handle: (slot.handle.0 as usize).to_le_bytes().to_vec().into(),
            width,
            height,
            timestamp: 0.0,
        }))
    }
}
