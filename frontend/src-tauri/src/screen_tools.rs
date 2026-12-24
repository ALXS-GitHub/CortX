//! Screen tools: the screen pen, the colour picker, the screen ruler, the
//! region capture, the text extractor (OCR) and the presentation zoom,
//! usable over any app from a global shortcut.
//!
//! They all live in one window, `screen-overlay`: borderless, transparent,
//! above everything, covering the monitor under the cursor. It is built the
//! first time a tool opens and only hidden afterwards, so the next one opens
//! at once.
//!
//! Each tool works on the live screen or on a frozen image of it: the
//! user's choice per tool (`ScreenToolsSettings::frozen`), changed on the
//! spot from the tool (`screen_tool_set_frozen`).
//!
//! - Frozen: one image, taken before the window shows (so it is not in it),
//!   fetched as raw RGBA (`screen_tool_frame`).
//! - Live: the window is transparent and the apps go on below. The picker,
//!   the ruler and the zoom read the pixels under it as they need them
//!   (`screen_tool_sample`), which takes a capture without the overlay in
//!   it: below its window on macOS, with the window excluded from captures
//!   on Windows. X11 has neither, so those three are always frozen there.
//!
//! In the mouse mode the clicks go through to the apps below, except over
//! the tool's bar: a thread watches the pointer and lets the window take it
//! there again (`screen_tool_passthrough`).

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize};

pub const OVERLAY_LABEL: &str = "screen-overlay";

/// The four tools; their ids are also the frontend's.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ScreenTool {
    Draw,
    Picker,
    Ruler,
    Capture,
    /// Text extractor: the text of a region, recognised by the system's OCR.
    Text,
    /// Presentation zoom (ZoomIt-like), on a still of the screen.
    Zoom,
}

impl ScreenTool {
    pub const ALL: [ScreenTool; 6] = [
        ScreenTool::Draw,
        ScreenTool::Picker,
        ScreenTool::Ruler,
        ScreenTool::Capture,
        ScreenTool::Text,
        ScreenTool::Zoom,
    ];

    /// The id the settings and the frontend use.
    fn id(self) -> &'static str {
        match self {
            ScreenTool::Draw => "draw",
            ScreenTool::Picker => "picker",
            ScreenTool::Ruler => "ruler",
            ScreenTool::Capture => "capture",
            ScreenTool::Text => "text",
            ScreenTool::Zoom => "zoom",
        }
    }

    /// Frozen unless told otherwise: what one selects, reads or presents
    /// holds still; the pen, the picker and the ruler leave the apps alive.
    fn frozen_by_default(self) -> bool {
        matches!(self, ScreenTool::Capture | ScreenTool::Text | ScreenTool::Zoom)
    }

    /// Live, it reads the pixels under the overlay all along.
    fn samples(self) -> bool {
        matches!(self, ScreenTool::Picker | ScreenTool::Ruler | ScreenTool::Zoom)
    }

    /// Whether it can work on the live screen on this system.
    fn can_live(self) -> bool {
        !self.samples() || cfg!(any(target_os = "windows", target_os = "macos"))
    }

    pub fn default_hotkey(self) -> &'static str {
        match self {
            ScreenTool::Draw => "CmdOrCtrl+Alt+Shift+D",
            ScreenTool::Picker => "CmdOrCtrl+Alt+Shift+C",
            ScreenTool::Ruler => "CmdOrCtrl+Alt+Shift+M",
            ScreenTool::Capture => "CmdOrCtrl+Alt+Shift+S",
            ScreenTool::Text => "CmdOrCtrl+Alt+Shift+T",
            ScreenTool::Zoom => "CmdOrCtrl+Alt+Shift+Z",
        }
    }
}

/// What the overlay shows: sent on each opening, and fetched by a webview
/// that boots after it (`screen_tool_session`).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    pub tool: ScreenTool,
    /// Changes on every opening, so the webview starts afresh.
    pub nonce: u64,
    /// The monitor, in physical pixels.
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub scale: f64,
    /// On a frozen image, or over the live screen.
    pub frozen: bool,
    /// Whether the tool can go live on this system.
    pub can_live: bool,
    /// The frozen image, when the tool has one.
    pub frame_width: u32,
    pub frame_height: u32,
    /// Why the screen could not be captured (the tool then says so).
    pub error: Option<String>,
}

struct Frame {
    width: u32,
    height: u32,
    rgba: Vec<u8>,
}

fn frame() -> &'static Mutex<Option<Frame>> {
    static F: OnceLock<Mutex<Option<Frame>>> = OnceLock::new();
    F.get_or_init(|| Mutex::new(None))
}

fn session() -> &'static Mutex<Option<Session>> {
    static S: OnceLock<Mutex<Option<Session>>> = OnceLock::new();
    S.get_or_init(|| Mutex::new(None))
}

static NONCE: AtomicU64 = AtomicU64::new(0);

// ---------------------------------------------------------------- capture

/// The monitor's pixels, as RGBA. `x`/`y`/`width`/`height` are the monitor's
/// physical geometry as Tauri reports it.
fn capture(x: i32, y: i32, width: u32, height: u32, scale: f64) -> Result<Frame, String> {
    capture_impl(x, y, width, height, scale)
}

#[cfg(any(target_os = "windows", target_os = "macos"))]
fn capture_impl(x: i32, y: i32, width: u32, height: u32, scale: f64) -> Result<Frame, String> {
    #[cfg(target_os = "macos")]
    if !mac_permission::granted() {
        mac_permission::request();
        return Err("permission".into());
    }
    // xcap finds monitors by a point in its own units: physical pixels on
    // Windows, points on macOS.
    let (cx, cy) = (x + width as i32 / 2, y + height as i32 / 2);
    #[cfg(target_os = "macos")]
    let (cx, cy) = ((cx as f64 / scale) as i32, (cy as f64 / scale) as i32);
    #[cfg(not(target_os = "macos"))]
    let _ = scale;
    let monitor = xcap::Monitor::from_point(cx, cy).map_err(|e| e.to_string())?;
    let image = monitor.capture_image().map_err(|e| e.to_string())?;
    let (w, h) = (image.width(), image.height());
    Ok(Frame { width: w, height: h, rgba: image.into_raw() })
}

/// Part of the monitor without the overlay in it, in the monitor's physical
/// pixels; the result says where it starts (macOS works in points, so it
/// can begin a pixel before). The overlay must be excluded on Windows
/// (`win_window::exclude`).
#[cfg(target_os = "windows")]
fn capture_region(s: &Session, x: u32, y: u32, width: u32, height: u32) -> Result<(u32, u32, Frame), String> {
    let monitor = xcap::Monitor::from_point(s.x + s.width as i32 / 2, s.y + s.height as i32 / 2).map_err(|e| e.to_string())?;
    let image = monitor.capture_region(x, y, width, height).map_err(|e| e.to_string())?;
    let (w, h) = (image.width(), image.height());
    Ok((x, y, Frame { width: w, height: h, rgba: image.into_raw() }))
}

#[cfg(target_os = "macos")]
fn capture_region(s: &Session, x: u32, y: u32, width: u32, height: u32) -> Result<(u32, u32, Frame), String> {
    use objc2_core_foundation::{CGPoint, CGRect, CGSize};
    use objc2_core_graphics::{CGDataProvider, CGImage, CGWindowImageOption, CGWindowListCreateImage, CGWindowListOption};

    let id = mac_window::number();
    if id == 0 {
        return Err("the overlay is not ready".into());
    }
    // Whole points, so no pixel is a blend of two.
    let (px, py) = ((x as f64 / s.scale).floor(), (y as f64 / s.scale).floor());
    let pw = ((x + width) as f64 / s.scale).ceil() - px;
    let ph = ((y + height) as f64 / s.scale).ceil() - py;
    let rect = CGRect {
        origin: CGPoint { x: s.x as f64 / s.scale + px, y: s.y as f64 / s.scale + py },
        size: CGSize { width: pw, height: ph },
    };
    #[allow(deprecated)]
    let image = CGWindowListCreateImage(rect, CGWindowListOption::OptionOnScreenBelowWindow, id, CGWindowImageOption::Default);
    let (w, h) = (CGImage::width(image.as_deref()), CGImage::height(image.as_deref()));
    let stride = CGImage::bytes_per_row(image.as_deref());
    let provider = CGImage::data_provider(image.as_deref());
    let data = CGDataProvider::data(provider.as_deref()).ok_or("the screen could not be read")?.to_vec();
    if w == 0 || h == 0 || stride < w * 4 || data.len() < stride * (h - 1) + w * 4 {
        return Err("the screen could not be read".into());
    }
    let mut rgba = Vec::with_capacity(w * h * 4);
    for row in data.chunks(stride).take(h) {
        rgba.extend_from_slice(&row[..w * 4]);
    }
    for px in rgba.chunks_exact_mut(4) {
        px.swap(0, 2);
        px[3] = 255;
    }
    Ok(((px * s.scale).round() as u32, (py * s.scale).round() as u32, Frame { width: w as u32, height: h as u32, rgba }))
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
fn capture_region(_: &Session, _: u32, _: u32, _: u32, _: u32) -> Result<(u32, u32, Frame), String> {
    Err("unsupported".into())
}

/// The whole monitor under the open overlay, without it: excluded from the
/// capture where the system can, else hidden for a moment.
fn capture_under(app: &AppHandle, s: &Session) -> Result<Frame, String> {
    let window = app.get_webview_window(OVERLAY_LABEL).ok_or("no overlay")?;
    #[cfg(target_os = "macos")]
    {
        let _ = &window;
        if !mac_permission::granted() {
            mac_permission::request();
            return Err("permission".into());
        }
        capture_region(s, 0, 0, s.width, s.height).map(|(_, _, f)| f)
    }
    #[cfg(not(target_os = "macos"))]
    {
        #[cfg(target_os = "windows")]
        {
            let already = win_window::excluded();
            if already || win_window::exclude(&window, true) {
                if !already {
                    // The next composed frame is without it.
                    std::thread::sleep(Duration::from_millis(60));
                }
                let result = capture(s.x, s.y, s.width, s.height, s.scale);
                if !already {
                    win_window::exclude(&window, false);
                }
                return result;
            }
        }
        let _ = window.hide();
        std::thread::sleep(Duration::from_millis(160));
        let result = capture(s.x, s.y, s.width, s.height, s.scale);
        let _ = window.show();
        set_click_through(&window, false);
        let _ = window.set_focus();
        result
    }
}

/// X11 through the core protocol (`GetImage` on the root window). A pure
/// Wayland session has no X screen to read: the tool then says it cannot
/// capture the screen.
#[cfg(target_os = "linux")]
fn capture_impl(x: i32, y: i32, width: u32, height: u32, _scale: f64) -> Result<Frame, String> {
    use x11rb::connection::Connection;
    use x11rb::protocol::xproto::{ConnectionExt, ImageFormat};

    let (conn, screen_num) = x11rb::connect(None).map_err(|e| e.to_string())?;
    let root = conn.setup().roots[screen_num].root;
    let reply = conn
        .get_image(ImageFormat::Z_PIXMAP, root, x as i16, y as i16, width as u16, height as u16, !0)
        .map_err(|e| e.to_string())?
        .reply()
        .map_err(|e| e.to_string())?;
    let data = reply.data;
    let pixels = (width * height) as usize;
    if data.len() < pixels * 4 {
        return Err(format!("unexpected image depth {}", reply.depth));
    }
    // 24/32-bit TrueColor: BGRX in memory.
    let mut rgba = vec![0u8; pixels * 4];
    for i in 0..pixels {
        rgba[i * 4] = data[i * 4 + 2];
        rgba[i * 4 + 1] = data[i * 4 + 1];
        rgba[i * 4 + 2] = data[i * 4];
        rgba[i * 4 + 3] = 255;
    }
    Ok(Frame { width, height, rgba })
}

#[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
fn capture_impl(_: i32, _: i32, _: u32, _: u32, _: f64) -> Result<Frame, String> {
    Err("unsupported".into())
}

/// macOS asks for Screen Recording once; without it a capture only holds
/// the wallpaper, so the tool says so instead.
#[cfg(target_os = "macos")]
mod mac_permission {
    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGPreflightScreenCaptureAccess() -> bool;
        fn CGRequestScreenCaptureAccess() -> bool;
    }
    pub fn granted() -> bool {
        unsafe { CGPreflightScreenCaptureAccess() }
    }
    pub fn request() {
        unsafe {
            CGRequestScreenCaptureAccess();
        }
    }
}

// ---------------------------------------------------------------- window

fn overlay(app: &AppHandle) -> Result<tauri::WebviewWindow, String> {
    if let Some(w) = app.get_webview_window(OVERLAY_LABEL) {
        return Ok(w);
    }
    let builder = tauri::WebviewWindowBuilder::new(app, OVERLAY_LABEL, tauri::WebviewUrl::App("index.html".into()))
        .title("CortX")
        .transparent(true)
        .decorations(false)
        .shadow(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible_on_all_workspaces(true)
        .visible(false);
    builder.build().map_err(|e| e.to_string())
}

/// Whether the clicks go through the window. On Windows this also says the
/// window is see-through, and has to come after anything that touches its
/// styles (showing it does).
fn set_click_through(window: &tauri::WebviewWindow, on: bool) {
    #[cfg(target_os = "windows")]
    win_window::prepare(window, on);
    #[cfg(not(target_os = "windows"))]
    let _ = window.set_ignore_cursor_events(on);
}

#[cfg(target_os = "windows")]
mod win_window {
    use std::sync::atomic::{AtomicBool, Ordering};
    use windows::Win32::Foundation::COLORREF;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, SetLayeredWindowAttributes, SetWindowDisplayAffinity, SetWindowLongPtrW, GWL_EXSTYLE, LWA_ALPHA,
        WDA_EXCLUDEFROMCAPTURE, WDA_NONE, WS_EX_LAYERED, WS_EX_TRANSPARENT,
    };

    /// Tell Windows the overlay is see-through. A Tauri transparent window
    /// says nothing of it, so Chrome, Edge and every Chromium app below took
    /// it for an opaque window over them, thought they were hidden and
    /// stopped painting: their videos froze behind the pen. They look for a
    /// layered window whose alpha is under 255; 254 cannot be told apart.
    ///
    /// The click-through is set here too rather than by Tauri, which writes
    /// the styles anew and would drop this one.
    pub fn prepare(window: &tauri::WebviewWindow, click_through: bool) {
        let w = window.clone();
        let _ = window.run_on_main_thread(move || {
            let Ok(hwnd) = w.hwnd() else { return };
            unsafe {
                let mut style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) | WS_EX_LAYERED.0 as isize;
                if click_through {
                    style |= WS_EX_TRANSPARENT.0 as isize;
                } else {
                    style &= !(WS_EX_TRANSPARENT.0 as isize);
                }
                SetWindowLongPtrW(hwnd, GWL_EXSTYLE, style);
                let _ = SetLayeredWindowAttributes(hwnd, COLORREF(0), 254, LWA_ALPHA);
            }
        });
    }

    static EXCLUDED: AtomicBool = AtomicBool::new(false);

    pub fn excluded() -> bool {
        EXCLUDED.load(Ordering::SeqCst)
    }

    /// Leave the overlay out of screen captures, ours and screen shares.
    /// False when Windows cannot (before Windows 10 2004).
    pub fn exclude(window: &tauri::WebviewWindow, on: bool) -> bool {
        let Ok(hwnd) = window.hwnd() else { return false };
        let ok = unsafe { SetWindowDisplayAffinity(hwnd, if on { WDA_EXCLUDEFROMCAPTURE } else { WDA_NONE }) }.is_ok();
        if ok {
            EXCLUDED.store(on, Ordering::SeqCst);
        }
        ok
    }
}

/// Keep the overlay out of the captures while a live tool reads the screen.
/// False when the system cannot.
fn exclude_overlay(window: &tauri::WebviewWindow, on: bool) -> bool {
    #[cfg(target_os = "windows")]
    return win_window::exclude(window, on);
    #[cfg(not(target_os = "windows"))]
    {
        // macOS captures below the window; X11 cannot.
        let _ = (window, on);
        cfg!(target_os = "macos")
    }
}

/// macOS: the overlay's place among the windows, and the app to give the
/// focus back to. AppKit wants all of this on the main thread.
#[cfg(target_os = "macos")]
mod mac_window {
    use objc2::runtime::{AnyObject, Bool};
    use objc2::{class, msg_send};
    use std::sync::atomic::{AtomicI32, AtomicU32, Ordering};

    /// The app that was in front when a tool opened (0: CortX itself).
    static PREVIOUS: AtomicI32 = AtomicI32::new(0);
    /// The overlay's window number, to capture what is below it.
    static NUMBER: AtomicU32 = AtomicU32::new(0);

    pub fn number() -> u32 {
        NUMBER.load(Ordering::SeqCst)
    }

    /// Over the menu bar and the Dock (a floating window stays under them),
    /// on every Space, and over an app in full screen too.
    pub fn prepare(window: &tauri::WebviewWindow) {
        let w = window.clone();
        let _ = window.run_on_main_thread(move || {
            let Ok(ns) = w.ns_window() else { return };
            // kCGScreenSaverWindowLevel
            let level: isize = 1000;
            // CanJoinAllSpaces | Stationary | IgnoresCycle | FullScreenAuxiliary
            let behavior: usize = 1 | (1 << 4) | (1 << 6) | (1 << 8);
            unsafe {
                let ns = ns as *mut AnyObject;
                let _: () = msg_send![&*ns, setLevel: level];
                let _: () = msg_send![&*ns, setCollectionBehavior: behavior];
            }
        });
    }

    /// Once the window is on screen: before, it may have no number yet.
    pub fn note_number(window: &tauri::WebviewWindow) {
        let w = window.clone();
        let _ = window.run_on_main_thread(move || {
            let Ok(ns) = w.ns_window() else { return };
            let number: isize = unsafe { msg_send![&*(ns as *mut AnyObject), windowNumber] };
            NUMBER.store(number.max(0) as u32, Ordering::SeqCst);
        });
    }

    /// Before a tool takes the focus: who had it.
    pub fn remember_frontmost() {
        unsafe {
            let ws: *mut AnyObject = msg_send![class!(NSWorkspace), sharedWorkspace];
            let app: *mut AnyObject = msg_send![ws, frontmostApplication];
            let pid: i32 = if app.is_null() { 0 } else { msg_send![app, processIdentifier] };
            let own = std::process::id() as i32;
            PREVIOUS.store(if pid == own { 0 } else { pid }, Ordering::SeqCst);
        }
    }

    /// Once the tool is gone: back to that app, not to CortX's own windows.
    pub fn give_back(app: &tauri::AppHandle) {
        let pid = PREVIOUS.swap(0, Ordering::SeqCst);
        if pid == 0 {
            return;
        }
        let _ = app.run_on_main_thread(move || unsafe {
            let other: *mut AnyObject =
                msg_send![class!(NSRunningApplication), runningApplicationWithProcessIdentifier: pid];
            if !other.is_null() {
                // NSApplicationActivateIgnoringOtherApps: we are in front, so
                // we may hand it over.
                let options: usize = 1 << 1;
                let _: Bool = msg_send![other, activateWithOptions: options];
            }
        });
    }
}

fn monitor_under_cursor(app: &AppHandle) -> Option<tauri::Monitor> {
    if let Ok(pos) = app.cursor_position() {
        if let Ok(Some(m)) = app.monitor_from_point(pos.x, pos.y) {
            return Some(m);
        }
    }
    app.primary_monitor().ok().flatten()
}

/// Open a tool on the monitor under the cursor. The pen's shortcut, again
/// while the pen is up, switches between drawing and the mouse instead; the
/// other tools' brings them back from their mouse mode.
pub fn open(app: &AppHandle, tool: ScreenTool) -> Result<(), String> {
    let existing = app.get_webview_window(OVERLAY_LABEL);
    let visible = existing.as_ref().map(|w| w.is_visible().unwrap_or(false)).unwrap_or(false);
    let current = session().lock().unwrap().as_ref().map(|s| s.tool);
    let through = passthrough().lock().unwrap().is_some();
    if visible && current == Some(tool) && (tool == ScreenTool::Draw || through) {
        if let (true, Some(w)) = (through, &existing) {
            // The keys come back with it.
            let _ = w.set_focus();
        }
        return app.emit_to(OVERLAY_LABEL, "screen-tool-toggle", ()).map_err(|e| e.to_string());
    }
    if visible {
        // Not in the next capture.
        if let Some(w) = &existing {
            set_passthrough(app, false, Vec::new(), false);
            let _ = w.hide();
            std::thread::sleep(Duration::from_millis(120));
        }
    }

    let monitor = monitor_under_cursor(app).ok_or("no monitor")?;
    let (pos, size, scale) = (*monitor.position(), *monitor.size(), monitor.scale_factor());

    let window = overlay(app)?;
    let stored = app
        .try_state::<crate::commands::AppState>()
        .and_then(|s| s.storage.get_settings().screen_tools.frozen.get(tool.id()).copied());
    let can_live = tool.can_live();
    let mut frozen = stored.unwrap_or_else(|| tool.frozen_by_default()) || !can_live;
    if !exclude_overlay(&window, !frozen && tool.samples()) && tool.samples() {
        frozen = true;
    }

    let mut error = None;
    let (mut fw, mut fh) = (0, 0);
    *frame().lock().unwrap() = None;
    if frozen {
        match capture(pos.x, pos.y, size.width, size.height, scale) {
            Ok(f) => {
                fw = f.width;
                fh = f.height;
                *frame().lock().unwrap() = Some(f);
            }
            Err(e) => {
                log::warn!("Screen capture failed: {}", e);
                error = Some(e);
            }
        }
    }
    // The same permission to read the live screen.
    #[cfg(target_os = "macos")]
    if !frozen && tool.samples() && !mac_permission::granted() {
        mac_permission::request();
        error = Some("permission".into());
    }

    let s = Session {
        tool,
        nonce: NONCE.fetch_add(1, Ordering::SeqCst) + 1,
        x: pos.x,
        y: pos.y,
        width: size.width,
        height: size.height,
        scale,
        frozen,
        can_live,
        frame_width: fw,
        frame_height: fh,
        error,
    };
    *session().lock().unwrap() = Some(s.clone());

    let _ = window.set_position(PhysicalPosition::new(pos.x, pos.y));
    let _ = window.set_size(PhysicalSize::new(size.width, size.height));
    #[cfg(target_os = "macos")]
    {
        // Not again when a tool replaces another: CortX is in front by then.
        if !visible {
            mac_window::remember_frontmost();
        }
        mac_window::prepare(&window);
    }
    let _ = window.emit_to(OVERLAY_LABEL, "screen-tool-session", s);
    let _ = window.show();
    #[cfg(target_os = "macos")]
    mac_window::note_number(&window);
    set_click_through(&window, false);
    let _ = window.set_focus();
    Ok(())
}

pub fn close(app: &AppHandle) {
    set_passthrough(app, false, Vec::new(), false);
    if let Some(w) = app.get_webview_window(OVERLAY_LABEL) {
        let _ = w.hide();
        exclude_overlay(&w, false);
    }
    #[cfg(target_os = "macos")]
    mac_window::give_back(app);
    *frame().lock().unwrap() = None;
    *session().lock().unwrap() = None;
}

// ---------------------------------------------------------------- pass-through

/// A rectangle of the overlay that keeps the mouse in pass-through mode (the
/// pen's toolbar), in the window's CSS pixels.
#[derive(Debug, Clone, Copy, Deserialize)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

struct Passthrough {
    stop: Arc<AtomicBool>,
    rects: Arc<Mutex<Vec<Rect>>>,
}

/// Where the pointer is while the clicks go through (the webview gets no
/// pointer event then), in the window's CSS pixels.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
struct Cursor {
    x: f64,
    y: f64,
}

fn passthrough() -> &'static Mutex<Option<Passthrough>> {
    static P: OnceLock<Mutex<Option<Passthrough>>> = OnceLock::new();
    P.get_or_init(|| Mutex::new(None))
}

fn set_passthrough(app: &AppHandle, on: bool, rects: Vec<Rect>, follow: bool) {
    let mut slot = passthrough().lock().unwrap();
    if !on {
        if let Some(p) = slot.take() {
            p.stop.store(true, Ordering::SeqCst);
            if let Some(w) = app.get_webview_window(OVERLAY_LABEL) {
                set_click_through(&w, false);
            }
        }
        return;
    }
    if let Some(p) = slot.as_ref() {
        *p.rects.lock().unwrap() = rects;
        return;
    }
    let stop = Arc::new(AtomicBool::new(false));
    let shared = Arc::new(Mutex::new(rects));
    *slot = Some(Passthrough { stop: stop.clone(), rects: shared.clone() });
    let app = app.clone();
    std::thread::Builder::new()
        .name("screen-passthrough".into())
        .spawn(move || {
            let mut ignoring: Option<bool> = None;
            let mut last: Option<Cursor> = None;
            while !stop.load(Ordering::SeqCst) {
                let Some(w) = app.get_webview_window(OVERLAY_LABEL) else { break };
                if let (Ok(cursor), Ok(origin), Ok(scale)) =
                    (app.cursor_position(), w.outer_position(), w.scale_factor())
                {
                    let (lx, ly) = ((cursor.x - origin.x as f64) / scale, (cursor.y - origin.y as f64) / scale);
                    let over = shared
                        .lock()
                        .unwrap()
                        .iter()
                        .any(|r| lx >= r.x && lx <= r.x + r.width && ly >= r.y && ly <= r.y + r.height);
                    let ignore = !over;
                    if ignoring != Some(ignore) {
                        // Held so that leaving the mouse mode comes wholly
                        // before or after: its own setting must be the last.
                        let _slot = passthrough().lock().unwrap();
                        if stop.load(Ordering::SeqCst) {
                            break;
                        }
                        set_click_through(&w, ignore);
                        ignoring = Some(ignore);
                    }
                    let at = Cursor { x: lx, y: ly };
                    if follow && last != Some(at) {
                        last = Some(at);
                        let _ = app.emit_to(OVERLAY_LABEL, "screen-tool-cursor", at);
                    }
                }
                std::thread::sleep(Duration::from_millis(if follow { 16 } else { 30 }));
            }
        })
        .ok();
}

// ---------------------------------------------------------------- hotkeys

/// The shortcuts of the screen tools as stored: `None` is the default
/// combination, an empty string turns the shortcut off.
pub fn hotkeys(settings: &cortx_core::models::ScreenToolsSettings) -> Vec<(ScreenTool, String)> {
    ScreenTool::ALL
        .iter()
        .map(|&t| {
            let stored = match t {
                ScreenTool::Draw => &settings.draw_hotkey,
                ScreenTool::Picker => &settings.picker_hotkey,
                ScreenTool::Ruler => &settings.ruler_hotkey,
                ScreenTool::Capture => &settings.capture_hotkey,
                ScreenTool::Text => &settings.text_hotkey,
                ScreenTool::Zoom => &settings.zoom_hotkey,
            };
            (t, stored.clone().unwrap_or_else(|| t.default_hotkey().to_string()))
        })
        .collect()
}

/// Which tool a registered shortcut opens (by the shortcut's id).
pub fn hotkey_map() -> &'static Mutex<HashMap<u32, ScreenTool>> {
    static M: OnceLock<Mutex<HashMap<u32, ScreenTool>>> = OnceLock::new();
    M.get_or_init(|| Mutex::new(HashMap::new()))
}

/// How each screen tool's shortcut went at the last registration.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HotkeyStatus {
    pub tool: ScreenTool,
    /// The combination in force ("" = off).
    pub combo: String,
    /// Why it could not be registered (taken by another app, invalid).
    pub error: Option<String>,
}

pub fn hotkey_status() -> &'static Mutex<Vec<HotkeyStatus>> {
    static S: OnceLock<Mutex<Vec<HotkeyStatus>>> = OnceLock::new();
    S.get_or_init(|| Mutex::new(Vec::new()))
}

// ---------------------------------------------------------------- commands

/// Async: a window is built off the main thread (a sync command runs on it,
/// and building a webview there can hang on Windows).
#[tauri::command]
pub async fn open_screen_tool(app: AppHandle, tool: ScreenTool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || open(&app, tool))
        .await
        .map_err(|e| e.to_string())?
}

/// When the main window came up only for the command palette (its global
/// shortcut or the tray, over another app): a screen tool launched from it
/// soon after then puts CortX away first, as if the palette had been all.
fn palette_summoned() -> &'static Mutex<Option<std::time::Instant>> {
    static S: OnceLock<Mutex<Option<std::time::Instant>>> = OnceLock::new();
    S.get_or_init(|| Mutex::new(None))
}

pub fn note_palette_summoned(main: &tauri::WebviewWindow) {
    let in_front = main.is_visible().unwrap_or(false) && main.is_focused().unwrap_or(false);
    *palette_summoned().lock().unwrap() = if in_front { None } else { Some(std::time::Instant::now()) };
}

/// A screen tool picked in the command palette. When CortX was only brought
/// up for the palette, it goes away first (on macOS the app hides, which
/// gives the focus back to the app below), so the tool opens over that app
/// and the frozen image does not hold CortX.
#[tauri::command]
pub async fn open_screen_tool_from_palette(app: AppHandle, tool: ScreenTool) -> Result<(), String> {
    // A minute on: CortX is being used, the palette was not the point.
    let summoned = palette_summoned()
        .lock()
        .unwrap()
        .take()
        .is_some_and(|at| at.elapsed() < Duration::from_secs(60));
    if summoned {
        #[cfg(target_os = "macos")]
        let _ = app.hide();
        #[cfg(not(target_os = "macos"))]
        if let Some(main) = app.get_webview_window("main") {
            let _ = main.hide();
        }
        tokio::time::sleep(Duration::from_millis(220)).await;
    } else {
        // The palette's own fade.
        tokio::time::sleep(Duration::from_millis(150)).await;
    }
    tauri::async_runtime::spawn_blocking(move || open(&app, tool))
        .await
        .map_err(|e| e.to_string())?
}

/// The screen tools' shortcuts in force; `reload` registers them again from
/// the settings first (after they were changed).
#[tauri::command]
pub fn screen_tool_hotkeys(app: AppHandle, reload: bool) -> Vec<HotkeyStatus> {
    if reload {
        let palette = app
            .try_state::<crate::commands::AppState>()
            .and_then(|s| s.storage.get_settings().global_hotkey)
            .unwrap_or_else(|| crate::DEFAULT_GLOBAL_HOTKEY.to_string());
        let _ = crate::register_hotkey(&app, &palette);
    }
    hotkey_status().lock().unwrap().clone()
}

#[tauri::command]
pub fn close_screen_tool(app: AppHandle) {
    close(&app);
}

#[tauri::command]
pub fn screen_tool_session() -> Option<Session> {
    session().lock().unwrap().clone()
}

/// The frozen image: 8 bytes (width, height as little-endian u32), then RGBA.
#[tauri::command]
pub fn screen_tool_frame() -> tauri::ipc::Response {
    let guard = frame().lock().unwrap();
    let Some(f) = guard.as_ref() else {
        return tauri::ipc::Response::new(Vec::new());
    };
    tauri::ipc::Response::new(frame_bytes(f))
}

#[tauri::command]
pub fn screen_tool_passthrough(app: AppHandle, enabled: bool, rects: Vec<Rect>, follow: Option<bool>) {
    set_passthrough(&app, enabled, rects, follow.unwrap_or(false));
}

/// Width and height as little-endian u32, then the pixels as RGBA.
fn frame_bytes(f: &Frame) -> Vec<u8> {
    let mut out = Vec::with_capacity(8 + f.rgba.len());
    out.extend_from_slice(&f.width.to_le_bytes());
    out.extend_from_slice(&f.height.to_le_bytes());
    out.extend_from_slice(&f.rgba);
    out
}

/// Freeze the screen as it is now (the answer is its image, laid out as
/// `screen_tool_frame`'s) or let it live again (an empty answer).
#[tauri::command]
pub async fn screen_tool_set_frozen(app: AppHandle, frozen: bool) -> Result<tauri::ipc::Response, String> {
    let s = session().lock().unwrap().clone().ok_or("no session")?;
    tauri::async_runtime::spawn_blocking(move || {
        let window = app.get_webview_window(OVERLAY_LABEL).ok_or("no overlay")?;
        let bytes = if frozen {
            let f = capture_under(&app, &s)?;
            let bytes = frame_bytes(&f);
            *frame().lock().unwrap() = Some(f);
            exclude_overlay(&window, false);
            bytes
        } else {
            if !s.can_live || !exclude_overlay(&window, s.tool.samples()) && s.tool.samples() {
                return Err("unsupported".to_string());
            }
            *frame().lock().unwrap() = None;
            Vec::new()
        };
        if let Some(current) = session().lock().unwrap().as_mut() {
            if current.nonce == s.nonce {
                current.frozen = frozen;
            }
        }
        Ok(tauri::ipc::Response::new(bytes))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Pixels of the live screen under the overlay (a live tool reads what it
/// needs, over and over): x, y, width, height as little-endian u32, in the
/// monitor's physical pixels, then RGBA.
#[tauri::command]
pub async fn screen_tool_sample(x: u32, y: u32, width: u32, height: u32) -> Result<tauri::ipc::Response, String> {
    let s = session().lock().unwrap().clone().ok_or("no session")?;
    let x = x.min(s.width.saturating_sub(1));
    let y = y.min(s.height.saturating_sub(1));
    let w = width.clamp(1, s.width - x);
    let h = height.clamp(1, s.height - y);
    tauri::async_runtime::spawn_blocking(move || {
        let (x, y, f) = capture_region(&s, x, y, w, h)?;
        let mut out = Vec::with_capacity(16 + f.rgba.len());
        for n in [x, y, f.width, f.height] {
            out.extend_from_slice(&n.to_le_bytes());
        }
        out.extend_from_slice(&f.rgba);
        Ok(tauri::ipc::Response::new(out))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// PNG bytes (made by the webview: a region, or the pen's drawing over the
/// screen) to the clipboard as an image.
#[tauri::command]
pub fn screen_tool_copy_png(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    use tauri_plugin_clipboard_manager::ClipboardExt;
    // Sent as the raw body: a few megabytes as a JSON array would crawl.
    let tauri::ipc::InvokeBody::Raw(png) = request.body() else {
        return Err("expected the PNG as the request body".into());
    };
    let img = image::load_from_memory_with_format(png, image::ImageFormat::Png)
        .map_err(|e| e.to_string())?
        .to_rgba8();
    let (w, h) = (img.width(), img.height());
    let image = tauri::image::Image::new_owned(img.into_raw(), w, h);
    app.clipboard().write_image(&image).map_err(|e| e.to_string())
}

/// Where a capture is saved when no folder is chosen: Pictures/CortX.
#[tauri::command]
pub fn screen_tool_default_folder(app: AppHandle) -> Result<String, String> {
    let base = app
        .path()
        .picture_dir()
        .or_else(|_| app.path().home_dir())
        .map_err(|e| e.to_string())?;
    Ok(base.join("CortX").to_string_lossy().into_owned())
}

/// The live screen under the overlay, for the pen's "copy the screen with
/// the drawing": the same layout as `screen_tool_frame`.
#[tauri::command]
pub async fn screen_tool_capture_below(app: AppHandle) -> Result<tauri::ipc::Response, String> {
    let s = session().lock().unwrap().clone().ok_or("no session")?;
    tauri::async_runtime::spawn_blocking(move || capture_under(&app, &s).map(|f| tauri::ipc::Response::new(frame_bytes(&f))))
        .await
        .map_err(|e| e.to_string())?
}

/// Tell the main window (colour history, last capture…).
#[tauri::command]
pub fn screen_tool_notify(app: AppHandle, kind: String, value: String) {
    let _ = app.emit("screen-tool-result", serde_json::json!({ "kind": kind, "value": value }));
}

// ---------------------------------------------------------------- OCR

/// The text in a region of the frozen image (frame pixels), as lines.
/// The system's own engine: Windows.Media.Ocr, Apple's Vision; on Linux,
/// Tesseract when it is installed.
#[tauri::command]
pub async fn screen_tool_ocr(x: u32, y: u32, width: u32, height: u32) -> Result<String, String> {
    let (w, h, rgba) = {
        let guard = frame().lock().unwrap();
        let f = guard.as_ref().ok_or("no frame")?;
        crop(f, x, y, width, height).ok_or("empty region")?
    };
    tauri::async_runtime::spawn_blocking(move || {
        let (w, h, rgba) = upscale_small(w, h, rgba);
        ocr_impl(w, h, &rgba)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn crop(f: &Frame, x: u32, y: u32, width: u32, height: u32) -> Option<(u32, u32, Vec<u8>)> {
    let x = x.min(f.width);
    let y = y.min(f.height);
    let w = width.min(f.width - x);
    let h = height.min(f.height - y);
    if w < 2 || h < 2 {
        return None;
    }
    let mut out = Vec::with_capacity((w * h * 4) as usize);
    for row in y..y + h {
        let start = ((row * f.width + x) * 4) as usize;
        out.extend_from_slice(&f.rgba[start..start + (w * 4) as usize]);
    }
    Some((w, h, out))
}

/// Small text reads far better at twice its size; a big region is kept
/// under the engines' limits (Windows refuses more than ~10 000 px a side).
fn upscale_small(w: u32, h: u32, rgba: Vec<u8>) -> (u32, u32, Vec<u8>) {
    let longest = w.max(h);
    let factor = if longest < 1000 { 2.0 } else if longest > 4000 { 4000.0 / longest as f64 } else { 1.0 };
    if factor == 1.0 {
        return (w, h, rgba);
    }
    let Some(img) = image::RgbaImage::from_raw(w, h, rgba.clone()) else {
        return (w, h, rgba);
    };
    let (nw, nh) = (((w as f64) * factor).round().max(1.0) as u32, ((h as f64) * factor).round().max(1.0) as u32);
    let out = image::imageops::resize(&img, nw, nh, image::imageops::FilterType::CatmullRom);
    (nw, nh, out.into_raw())
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
fn encode_png(w: u32, h: u32, rgba: &[u8]) -> Result<Vec<u8>, String> {
    use image::ImageEncoder;
    let mut out = Vec::new();
    image::codecs::png::PngEncoder::new(&mut out)
        .write_image(rgba, w, h, image::ExtendedColorType::Rgba8)
        .map_err(|e| e.to_string())?;
    Ok(out)
}

#[cfg(target_os = "windows")]
fn ocr_impl(w: u32, h: u32, rgba: &[u8]) -> Result<String, String> {
    use windows::Graphics::Imaging::{BitmapAlphaMode, BitmapPixelFormat, SoftwareBitmap};
    use windows::Media::Ocr::OcrEngine;
    use windows::Storage::Streams::DataWriter;
    let err = |e: windows::core::Error| e.message().to_string();
    // The languages of the user's profile (Settings › Time & language).
    let engine = OcrEngine::TryCreateFromUserProfileLanguages().map_err(|_| "no-language".to_string())?;
    let mut bgra = rgba.to_vec();
    for px in bgra.chunks_exact_mut(4) {
        px.swap(0, 2);
    }
    let writer = DataWriter::new().map_err(err)?;
    writer.WriteBytes(&bgra).map_err(err)?;
    let buffer = writer.DetachBuffer().map_err(err)?;
    let bitmap = SoftwareBitmap::CreateCopyWithAlphaFromBuffer(
        &buffer,
        BitmapPixelFormat::Bgra8,
        w as i32,
        h as i32,
        BitmapAlphaMode::Premultiplied,
    )
    .map_err(err)?;
    let result = engine.RecognizeAsync(&bitmap).map_err(err)?.get().map_err(err)?;
    let mut lines = Vec::new();
    for line in result.Lines().map_err(err)? {
        lines.push(line.Text().map_err(err)?.to_string());
    }
    Ok(lines.join("\n"))
}

#[cfg(target_os = "macos")]
fn ocr_impl(w: u32, h: u32, rgba: &[u8]) -> Result<String, String> {
    use objc2::runtime::{AnyObject, Bool};
    use objc2::{class, msg_send, sel};
    use std::ffi::{c_char, c_void, CStr};
    #[link(name = "Vision", kind = "framework")]
    extern "C" {}
    let png = encode_png(w, h, rgba)?;
    objc2::rc::autoreleasepool(|_| unsafe {
        let data: *mut AnyObject =
            msg_send![class!(NSData), dataWithBytes: png.as_ptr() as *const c_void, length: png.len()];
        let options: *mut AnyObject = msg_send![class!(NSDictionary), dictionary];
        let handler: *mut AnyObject = msg_send![class!(VNImageRequestHandler), alloc];
        let handler: *mut AnyObject = msg_send![handler, initWithData: data, options: options];
        let request: *mut AnyObject = msg_send![class!(VNRecognizeTextRequest), new];
        // VNRequestTextRecognitionLevelAccurate
        let _: () = msg_send![request, setRecognitionLevel: 0isize];
        let _: () = msg_send![request, setUsesLanguageCorrection: Bool::YES];
        // macOS 13+: any language it knows, not English alone.
        let auto: Bool = msg_send![request, respondsToSelector: sel!(setAutomaticallyDetectsLanguage:)];
        if auto.as_bool() {
            let _: () = msg_send![request, setAutomaticallyDetectsLanguage: Bool::YES];
        }
        let requests: *mut AnyObject = msg_send![class!(NSArray), arrayWithObject: request];
        let mut error: *mut AnyObject = std::ptr::null_mut();
        let ok: Bool = msg_send![handler, performRequests: requests, error: &mut error];
        let mut lines = Vec::new();
        if ok.as_bool() {
            let results: *mut AnyObject = msg_send![request, results];
            let count: usize = if results.is_null() { 0 } else { msg_send![results, count] };
            for i in 0..count {
                let observation: *mut AnyObject = msg_send![results, objectAtIndex: i];
                let candidates: *mut AnyObject = msg_send![observation, topCandidates: 1usize];
                let first: *mut AnyObject = msg_send![candidates, firstObject];
                if first.is_null() {
                    continue;
                }
                let text: *mut AnyObject = msg_send![first, string];
                let utf8: *const c_char = msg_send![text, UTF8String];
                if !utf8.is_null() {
                    lines.push(CStr::from_ptr(utf8).to_string_lossy().into_owned());
                }
            }
        }
        let _: () = msg_send![request, release];
        let _: () = msg_send![handler, release];
        if ok.as_bool() {
            Ok(lines.join("\n"))
        } else {
            Err("Vision could not read the image".into())
        }
    })
}

/// Linux has no OCR of its own: Tesseract, when installed.
#[cfg(target_os = "linux")]
fn ocr_impl(w: u32, h: u32, rgba: &[u8]) -> Result<String, String> {
    let png = encode_png(w, h, rgba)?;
    let path = std::env::temp_dir().join(format!("cortx-ocr-{}.png", std::process::id()));
    std::fs::write(&path, png).map_err(|e| e.to_string())?;
    let output = std::process::Command::new("tesseract").arg(&path).arg("stdout").output();
    let _ = std::fs::remove_file(&path);
    match output {
        Ok(o) if o.status.success() => Ok(String::from_utf8_lossy(&o.stdout).trim_end().to_string()),
        Ok(o) => Err(String::from_utf8_lossy(&o.stderr).trim().to_string()),
        Err(_) => Err("no-engine".into()),
    }
}

#[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
fn ocr_impl(_w: u32, _h: u32, _rgba: &[u8]) -> Result<String, String> {
    Err("no-engine".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn crop_takes_the_rows_of_the_region() {
        // 3×2, each pixel's red channel is its index.
        let rgba: Vec<u8> = (0..6u8).flat_map(|i| [i, 0, 0, 255]).collect();
        let f = Frame { width: 3, height: 2, rgba };
        let (w, h, out) = crop(&f, 1, 0, 2, 2).unwrap();
        assert_eq!((w, h), (2, 2));
        assert_eq!(out.chunks(4).map(|p| p[0]).collect::<Vec<_>>(), vec![1, 2, 4, 5]);
        assert!(crop(&f, 2, 1, 5, 5).is_none());
    }

    #[test]
    fn a_tool_id_is_the_one_the_frontend_sends() {
        for t in ScreenTool::ALL {
            assert_eq!(serde_json::to_value(t).unwrap(), t.id());
        }
        assert!(!ScreenTool::Draw.frozen_by_default());
        assert!(ScreenTool::Capture.frozen_by_default());
    }

    #[test]
    fn every_tool_has_a_distinct_default_shortcut() {
        let mut seen = std::collections::HashSet::new();
        for t in ScreenTool::ALL {
            assert!(seen.insert(t.default_hotkey()));
        }
    }

    #[test]
    fn stored_shortcuts_override_the_defaults_and_empty_turns_off() {
        let s = cortx_core::models::ScreenToolsSettings {
            draw_hotkey: Some("Alt+P".into()),
            picker_hotkey: Some(String::new()),
            ruler_hotkey: None,
            capture_hotkey: None,
            ..Default::default()
        };
        let h = hotkeys(&s);
        assert_eq!(h[0].1, "Alt+P");
        assert_eq!(h[1].1, "");
        assert_eq!(h[2].1, ScreenTool::Ruler.default_hotkey());
    }
}
