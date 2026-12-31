//! The window over the desktop and the loop that draws in it.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use windows::core::{w, Result, PCWSTR};
use windows::Win32::Foundation::*;
use windows::Win32::Graphics::Dwm::DwmFlush;
use windows::Win32::Graphics::Gdi::*;
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Registry::{RegDeleteKeyValueW, RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_DWORD, RRF_RT_REG_SZ};
use windows::Win32::System::StationsAndDesktops::{CloseDesktop, OpenInputDesktop, DESKTOP_ACCESS_FLAGS, DESKTOP_CONTROL_FLAGS};
use windows::Win32::System::Threading::{CreateMutexW, GetCurrentProcess, SetPriorityClass, BELOW_NORMAL_PRIORITY_CLASS};
use windows::Win32::UI::HiDpi::{
    GetDpiForMonitor, SetProcessDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, MDT_EFFECTIVE_DPI,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON};
use windows::Win32::UI::Magnification::{MagInitialize, MagShowSystemCursor, MagUninitialize};
use windows::Win32::UI::WindowsAndMessaging::*;

use crate::config::{Config, ConfigFile};
use crate::gpu::{self, Gpu, Surface, BUNNY_FEET, BUNNY_SIZE, FX_SIDE};
use crate::sim::{Input, Pose, Sim};
use crate::tray::{Choice, Tray, TRAY_MESSAGE};

/// The value CortX puts under `Run` to start the companion with Windows.
const RUN_VALUE: PCWSTR = w!("CortX Cursor");

static TRAY_CLICKED: AtomicBool = AtomicBool::new(false);
static TASKBAR_BACK: AtomicBool = AtomicBool::new(false);
static SCREENS_CHANGED: AtomicBool = AtomicBool::new(false);

extern "system" fn procedure(hwnd: HWND, message: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
    match message {
        TRAY_MESSAGE => {
            if matches!(lp.0 as u32, WM_RBUTTONUP | WM_LBUTTONUP) {
                TRAY_CLICKED.store(true, Ordering::Relaxed);
            }
            return LRESULT(0);
        }
        WM_DISPLAYCHANGE => SCREENS_CHANGED.store(true, Ordering::Relaxed),
        WM_CLOSE | WM_ENDSESSION => {
            unsafe { PostQuitMessage(0) };
            return LRESULT(0);
        }
        // Sent to every window once the taskbar exists (again).
        m if m >= 0xC000 => TASKBAR_BACK.store(true, Ordering::Relaxed),
        _ => {}
    }
    unsafe { DefWindowProcW(hwnd, message, wp, lp) }
}

fn screens() -> RECT {
    unsafe {
        let (x, y) = (GetSystemMetrics(SM_XVIRTUALSCREEN), GetSystemMetrics(SM_YVIRTUALSCREEN));
        RECT { left: x, top: y, right: x + GetSystemMetrics(SM_CXVIRTUALSCREEN), bottom: y + GetSystemMetrics(SM_CYVIRTUALSCREEN) }
    }
}

fn create_window() -> Result<HWND> {
    unsafe {
        let instance = GetModuleHandleW(None)?;
        let class = w!("CortXCursorCompanion");
        RegisterClassW(&WNDCLASSW { lpfnWndProc: Some(procedure), hInstance: instance.into(), lpszClassName: class, ..Default::default() });
        RegisterWindowMessageW(w!("TaskbarCreated"));
        let r = screens();
        let hwnd = CreateWindowExW(
            // Clicks go through, no taskbar button, never the focus.
            WS_EX_NOREDIRECTIONBITMAP | WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
            class,
            w!("CortX cursor companion"),
            WS_POPUP,
            r.left,
            r.top,
            r.right - r.left,
            r.bottom - r.top,
            None,
            None,
            Some(instance.into()),
            None,
        )?;
        // 254, not 255: Chromium apps stop painting under a window they take
        // for an opaque one (see `screen_tools::prepare` in the app).
        SetLayeredWindowAttributes(hwnd, COLORREF(0), 254, LWA_ALPHA)?;
        Ok(hwnd)
    }
}

fn scale_at(p: POINT) -> f32 {
    unsafe {
        let monitor = MonitorFromPoint(p, MONITOR_DEFAULTTONEAREST);
        let (mut x, mut y) = (96, 96);
        let _ = GetDpiForMonitor(monitor, MDT_EFFECTIVE_DPI, &mut x, &mut y);
        x as f32 / 96.0
    }
}

/// The app in front covers a whole screen (a game, a video, a presentation).
fn fullscreen_in_front(own: HWND) -> bool {
    unsafe {
        let front = GetForegroundWindow();
        if front.is_invalid() || front == own || front == GetShellWindow() || front == GetDesktopWindow() {
            return false;
        }
        let mut name = [0u16; 64];
        let n = GetClassNameW(front, &mut name) as usize;
        if ["WorkerW", "Progman", "XamlExplorerHostIslandWindow", "ForegroundStaging"].contains(&String::from_utf16_lossy(&name[..n]).as_str()) {
            return false;
        }
        let mut r = RECT::default();
        let mut info = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
        if GetWindowRect(front, &mut r).is_err() || !GetMonitorInfoW(MonitorFromWindow(front, MONITOR_DEFAULTTONEAREST), &mut info).as_bool() {
            return false;
        }
        let m = info.rcMonitor;
        // CortX's own screen tools fill the screen too, and are no reason to leave.
        let style = GetWindowLongPtrW(front, GWL_EXSTYLE) as u32;
        // A window that is only maximized also covers a screen that has no
        // taskbar, or one that hides: it still has its title bar or borders.
        let frame = GetWindowLongPtrW(front, GWL_STYLE) as u32;
        if frame & WS_CAPTION.0 == WS_CAPTION.0 || (IsZoomed(front).as_bool() && frame & WS_THICKFRAME.0 != 0) {
            return false;
        }
        r.left <= m.left && r.top <= m.top && r.right >= m.right && r.bottom >= m.bottom && style & WS_EX_LAYERED.0 == 0
    }
}

/// The lock screen and the password prompts are another desktop: nothing to draw there.
fn desktop_is_ours() -> bool {
    unsafe {
        match OpenInputDesktop(DESKTOP_CONTROL_FLAGS(0), false, DESKTOP_ACCESS_FLAGS(1)) {
            Ok(d) => {
                let _ = CloseDesktop(d);
                true
            }
            Err(_) => false,
        }
    }
}

struct Picture {
    /// Hot spot, then size.
    shape: [f32; 4],
    size: [u32; 2],
    bgra: Vec<u8>,
}

/// Only what is drawn of a picture, with a pixel of margin for the smoothing.
fn cut(bgra: &[u8], w: usize, h: usize, hot: (f32, f32)) -> Option<Picture> {
    let on = |x: usize, y: usize| bgra[(y * w + x) * 4 + 3] > 8;
    let columns: Vec<usize> = (0..w).filter(|&x| (0..h).any(|y| on(x, y))).collect();
    let rows: Vec<usize> = (0..h).filter(|&y| (0..w).any(|x| on(x, y))).collect();
    let (x0, y0) = (columns.first()?.saturating_sub(1), rows.first()?.saturating_sub(1));
    let (x1, y1) = ((columns.last()? + 2).min(w), (rows.last()? + 2).min(h));
    let mut out = Vec::with_capacity((x1 - x0) * (y1 - y0) * 4);
    for y in y0..y1 {
        out.extend_from_slice(&bgra[(y * w + x0) * 4..(y * w + x1) * 4]);
    }
    Some(Picture {
        shape: [hot.0 - x0 as f32, hot.1 - y0 as f32, (x1 - x0) as f32, (y1 - y0) as f32],
        size: [(x1 - x0) as u32, (y1 - y0) as u32],
        bgra: out,
    })
}

/// Windows' own pointers, by the names its registry gives them.
const NAMED: [(PCWSTR, PCWSTR); 14] = [
    (IDC_ARROW, w!("Arrow")),
    (IDC_HAND, w!("Hand")),
    (IDC_IBEAM, w!("IBeam")),
    (IDC_WAIT, w!("Wait")),
    (IDC_APPSTARTING, w!("AppStarting")),
    (IDC_NO, w!("No")),
    (IDC_SIZEALL, w!("SizeAll")),
    (IDC_SIZENS, w!("SizeNS")),
    (IDC_SIZEWE, w!("SizeWE")),
    (IDC_SIZENWSE, w!("SizeNWSE")),
    (IDC_SIZENESW, w!("SizeNESW")),
    (IDC_CROSS, w!("Crosshair")),
    (IDC_HELP, w!("Help")),
    (IDC_UPARROW, w!("UpArrow")),
];
const CURSORS: PCWSTR = w!("Control Panel\\Cursors");

/// The size Windows shows its pointers at, on a screen at scale 1.
fn base_size() -> f32 {
    let (mut size, mut bytes) = (32u32, 4u32);
    let read = unsafe {
        RegGetValueW(HKEY_CURRENT_USER, CURSORS, w!("CursorBaseSize"), RRF_RT_REG_DWORD, None, Some(&mut size as *mut u32 as *mut _), Some(&mut bytes))
    };
    if read.is_ok() { size.clamp(16, 256) as f32 } else { 32.0 }
}

/// The pointer in use, at the size it has on a screen at scale `k`. One of
/// Windows' own is read again from its file, which has a picture for each
/// size; an app's own pointer is shown as it is.
fn picture_at(cursor: HCURSOR, k: f32) -> Option<Picture> {
    let named = NAMED.iter().find(|(id, _)| unsafe { LoadCursorW(None, *id) }.is_ok_and(|c| c == cursor));
    let Some((_, name)) = named else { return picture(cursor, None) };
    let side = (base_size() * k).round() as i32;
    unsafe {
        let mut path = [0u16; 1024];
        let mut bytes = std::mem::size_of_val(&path) as u32;
        let read = RegGetValueW(HKEY_CURRENT_USER, CURSORS, *name, RRF_RT_REG_SZ, None, Some(path.as_mut_ptr() as *mut _), Some(&mut bytes));
        if read.is_ok() && path[0] != 0 {
            if let Ok(file) = LoadImageW(None, PCWSTR(path.as_ptr()), IMAGE_CURSOR, side, side, LR_LOADFROMFILE) {
                let own = HCURSOR(file.0);
                let found = picture(own, Some(side));
                let _ = DestroyCursor(own);
                if found.is_some() {
                    return found;
                }
            }
        }
    }
    picture(cursor, Some(side))
}

/// Hides Windows' pointer, for the elastic one to take its place. This is the
/// magnifier's way of doing it: unlike blank pointers put in place of the
/// real ones, it ends with the program, however the program ends.
#[derive(Default)]
struct Hidden {
    ready: Option<bool>,
    on: bool,
}

impl Hidden {
    fn set(&mut self, on: bool) {
        if self.on == on {
            return;
        }
        let ready = *self.ready.get_or_insert_with(|| unsafe { MagInitialize() }.as_bool());
        if ready && unsafe { MagShowSystemCursor(!on) }.as_bool() {
            self.on = on;
        }
    }
}

impl Drop for Hidden {
    fn drop(&mut self) {
        self.set(false);
        if self.ready == Some(true) {
            let _ = unsafe { MagUninitialize() };
        }
    }
}

/// A pointer's first picture (premultiplied BGRA), `side` pixels large when given.
fn picture(cursor: HCURSOR, side: Option<i32>) -> Option<Picture> {
    unsafe {
        let icon = CopyIcon(HICON(cursor.0)).ok()?;
        let mut info = ICONINFO::default();
        let read = GetIconInfo(icon, &mut info);
        let mut bitmap = BITMAP::default();
        let source: HGDIOBJ = if info.hbmColor.is_invalid() { info.hbmMask.into() } else { info.hbmColor.into() };
        let known = read.is_ok() && GetObjectW(source, std::mem::size_of::<BITMAP>() as i32, Some(&mut bitmap as *mut _ as *mut _)) != 0;
        let (w, mut h) = (bitmap.bmWidth, bitmap.bmHeight);
        if info.hbmColor.is_invalid() {
            h /= 2;
        }
        let _ = DeleteObject(info.hbmColor.into());
        let _ = DeleteObject(info.hbmMask.into());
        if !known || !(1..=512).contains(&w) || !(1..=512).contains(&h) {
            let _ = DestroyIcon(icon);
            return None;
        }
        let share = side.map_or(1.0, |s| s as f32 / w as f32);
        let (w, h) = ((w as f32 * share).round() as i32, (h as f32 * share).round() as i32);
        let hot = (info.xHotspot as f32 * share, info.yHotspot as f32 * share);
        let header = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: w,
                biHeight: -h,
                biPlanes: 1,
                biBitCount: 32,
                ..Default::default()
            },
            ..Default::default()
        };
        let dc = CreateCompatibleDC(None);
        let mut bits = std::ptr::null_mut();
        let dib = CreateDIBSection(Some(dc), &header, DIB_RGB_COLORS, &mut bits, None, 0).ok();
        let mut out = None;
        if let Some(dib) = dib {
            let old = SelectObject(dc, dib.into());
            if DrawIconEx(dc, 0, 0, icon, w, h, 0, None, DI_NORMAL).is_ok() {
                let _ = GdiFlush();
                let mut bgra = std::slice::from_raw_parts(bits as *const u8, (w * h * 4) as usize).to_vec();
                if bgra.chunks_exact(4).all(|p| p[3] == 0) {
                    // An old cursor with no alpha: what is drawn is opaque.
                    for p in bgra.chunks_exact_mut(4).filter(|p| p[0] | p[1] | p[2] != 0) {
                        p[3] = 255;
                    }
                }
                out = cut(&bgra, w as usize, h as usize, hot);
            }
            SelectObject(dc, old);
            let _ = DeleteObject(dib.into());
        }
        let _ = DeleteDC(dc);
        let _ = DestroyIcon(icon);
        out
    }
}

/// The rabbit's face, for the icon near the clock.
fn tray_picture(gpu: Option<&Gpu>, coat: usize) -> Option<(i32, Vec<u8>)> {
    let own;
    let g = match gpu {
        Some(g) => g,
        None => {
            own = Gpu::new(None).ok()?;
            &own
        }
    };
    // Drawn on a texture of its own: a device without a window makes some.
    let scale = 0.42;
    let size = [(BUNNY_SIZE[0] * scale) as u32, (BUNNY_SIZE[1] * scale) as u32];
    let surface = g.surface(size).ok()?;
    let pose = Pose { yaw: -0.25, squash: [1.25, 1.0], ..Default::default() };
    g.draw_bunny(&surface, &pose, coat, scale).ok()?;
    let all = g.read(&surface).ok()?;
    let side = 32usize;
    let (x0, y0, step) = (size[0] as f32 / 2.0 - 25.0, BUNNY_FEET[1] * scale - 46.0, 50.0 / side as f32);
    let mut out = Vec::with_capacity(side * side * 4);
    for y in 0..side {
        for x in 0..side {
            let (sx, sy) = ((x0 + x as f32 * step) as i32, (y0 + y as f32 * step) as i32);
            if sx < 0 || sy < 0 || sx >= size[0] as i32 || sy >= size[1] as i32 {
                out.extend([0; 4]);
                continue;
            }
            let at = (sy as usize * size[0] as usize + sx as usize) * 4;
            let a = all[at + 3].max(1) as u32;
            out.extend([0, 1, 2].map(|c| (all[at + c] as u32 * 255 / a).min(255) as u8));
            out.push(all[at + 3]);
        }
    }
    Some((side as i32, out))
}

fn leave_windows_startup() {
    unsafe {
        let _ = RegDeleteKeyValueW(HKEY_CURRENT_USER, w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run"), RUN_VALUE);
    }
}

struct Scene {
    gpu: Gpu,
    bunny: Surface,
    fx: Surface,
    pictures: HashMap<(isize, u32), Option<Picture>>,
    drawn: (isize, u32),
    hidden: Hidden,
    /// The elastic pointer was on the last frame.
    taken: bool,
    pretend: bool,
}

impl Scene {
    fn new(hwnd: HWND, k: f32, size: f32) -> Result<Self> {
        let gpu = Gpu::new(Some(hwnd))?;
        Ok(Self { bunny: gpu.surface(bunny_side(k * size))?, fx: gpu.surface(fx_side(k))?, gpu, pictures: HashMap::new(), drawn: (0, 0), hidden: Hidden::default(), taken: false, pretend: std::env::var_os("CORTX_CURSOR_PRETEND").is_some() })
    }

    fn hide(&mut self) -> Result<()> {
        self.hidden.set(false);
        self.taken = false;
        self.gpu.place(&mut self.bunny, None, None)?;
        self.gpu.place(&mut self.fx, None, None)?;
        self.gpu.commit()
    }

    /// The picture of the pointer, drawn once for each shape it takes.
    fn pointer(&mut self, k: f32) -> Option<[f32; 4]> {
        let mut info = CURSORINFO { cbSize: std::mem::size_of::<CURSORINFO>() as u32, ..Default::default() };
        unsafe { GetCursorInfo(&mut info).ok()? };
        // The tests' computers have no mouse, so no pointer either.
        if info.flags == CURSOR_SUPPRESSED && self.pretend {
            info.flags = CURSOR_SHOWING;
            info.hCursor = unsafe { LoadCursorW(None, IDC_ARROW).ok()? };
        }
        // While it is this program that hides it, only its shape tells.
        if info.hCursor.is_invalid() || (info.flags != CURSOR_SHOWING && !self.hidden.on) {
            return None;
        }
        let id = (info.hCursor.0 as isize, k.to_bits());
        if self.pictures.len() > 40 {
            self.pictures.clear();
        }
        let found = self.pictures.entry(id).or_insert_with(|| picture_at(info.hCursor, k)).as_ref()?;
        if self.drawn != id {
            self.gpu.set_pointer(found.size, &found.bgra).ok()?;
            self.drawn = id;
        }
        Some(found.shape)
    }

    fn draw(&mut self, sim: &Sim, c: &Config, i: &Input, corner: (f32, f32)) -> Result<()> {
        if c.bunny {
            let scale = i.k * c.bunny_size;
            self.gpu.resize(&mut self.bunny, bunny_side(scale))?;
            self.gpu.draw_bunny(&self.bunny, &sim.pose, c.coat, scale)?;
            let at = (sim.x - BUNNY_FEET[0] * scale - corner.0, sim.y - BUNNY_FEET[1] * scale - corner.1);
            self.gpu.place(&mut self.bunny, Some(at), None)?;
        } else {
            self.gpu.place(&mut self.bunny, None, None)?;
        }
        let pointer = if sim.stretch.amount > 0.0 { self.pointer(i.k) } else { None };
        // One frame together at each end, so that neither is ever missing.
        self.hidden.set(pointer.is_some() && self.taken);
        self.taken = pointer.is_some();
        if sim.effects_visible() {
            self.gpu.resize(&mut self.fx, fx_side(i.k))?;
            let half = self.fx.size[0] as f32 / 2.0;
            let origin = ((i.x - half).round(), (i.y - half).round());
            let (shapes, ribbon) = gpu::shapes(sim, i.now, i.k, origin, (i.x, i.y), pointer);
            self.gpu.draw_fx(&self.fx, &shapes, ribbon, i.k)?;
            let at = (origin.0 - corner.0, origin.1 - corner.1);
            self.gpu.place(&mut self.fx, Some(at), Some(&self.bunny))?;
        } else {
            self.gpu.place(&mut self.fx, None, None)?;
        }
        self.gpu.commit()
    }
}

fn bunny_side(scale: f32) -> [u32; 2] {
    BUNNY_SIZE.map(|v| (v * scale).ceil() as u32)
}

fn fx_side(k: f32) -> [u32; 2] {
    [(FX_SIDE * k).ceil() as u32; 2]
}

/// The settings are beside the program: CortX puts both there.
fn config_path() -> PathBuf {
    let exe = std::env::current_exe().unwrap_or_default();
    exe.parent().unwrap_or(Path::new(".")).join("companion.json")
}

pub fn run() -> i32 {
    unsafe {
        let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        // Windows and CortX may both start it: the second one leaves.
        let lock = CreateMutexW(None, true, w!("Local\\CortXCursorCompanion"));
        if lock.is_err() || GetLastError() == ERROR_ALREADY_EXISTS {
            return 0;
        }
        let _ = SetPriorityClass(GetCurrentProcess(), BELOW_NORMAL_PRIORITY_CLASS);
        // Held until the program ends.
        std::mem::forget(lock);
    }
    let mut file = ConfigFile::new(config_path());
    let Some(config) = file.changed() else { return 1 };
    if !config.enabled {
        return 0;
    }
    match companion(file, config) {
        Ok(()) => 0,
        Err(e) => {
            eprintln!("cortx-cursor: {e}");
            2
        }
    }
}

fn companion(mut file: ConfigFile, mut c: Config) -> Result<()> {
    let hwnd = create_window()?;
    let mut at = POINT::default();
    let _ = unsafe { GetCursorPos(&mut at) };
    let mut sim = Sim::new(at.x as f32, at.y as f32);
    let mut scene: Option<Scene> = None;
    let mut retry = Instant::now();
    let mut tray: Option<Tray> = None;
    let mut tray_wanted = true;
    let start = Instant::now();
    let (mut last, mut checked, mut app_checked) = (start, start - Duration::from_secs(1), start);
    let (mut paused, mut away, mut visible, mut missing) = (false, false, false, false);
    let mut moved = Instant::now();
    let mut before = at;

    loop {
        unsafe {
            let mut m = MSG::default();
            while PeekMessageW(&mut m, None, 0, 0, PM_REMOVE).as_bool() {
                if m.message == WM_QUIT {
                    return Ok(());
                }
                let _ = TranslateMessage(&m);
                DispatchMessageW(&m);
            }
        }
        if TRAY_CLICKED.swap(false, Ordering::Relaxed) {
            match tray.as_ref().and_then(|t| t.menu(&c.menu, paused)) {
                Some(Choice::Open) => {
                    let _ = std::process::Command::new(&c.app).spawn();
                }
                Some(Choice::Pause) => paused = !paused,
                Some(Choice::Quit) => return Ok(()),
                None => {}
            }
        }
        if TASKBAR_BACK.swap(false, Ordering::Relaxed) {
            if let Some(t) = &tray {
                t.show_again();
            }
        }
        if SCREENS_CHANGED.swap(false, Ordering::Relaxed) {
            let r = screens();
            unsafe {
                let _ = SetWindowPos(hwnd, None, r.left, r.top, r.right - r.left, r.bottom - r.top, SWP_NOACTIVATE | SWP_NOZORDER);
            }
        }

        let tick = Instant::now();
        if tick.duration_since(checked) > Duration::from_millis(400) {
            checked = tick;
            if let Some(next) = file.changed() {
                if !next.enabled {
                    return Ok(());
                }
                c = next;
                if let Some(s) = &mut scene {
                    // The pointers may have changed along with the settings.
                    s.pictures.clear();
                    s.drawn = (0, 0);
                }
            }
            // CortX was uninstalled: nothing of it stays behind. Looked at
            // twice, as an update takes the file away for a moment.
            if tick.duration_since(app_checked) > Duration::from_secs(30) {
                app_checked = tick;
                let here = file.exists() && (c.app.is_empty() || Path::new(&c.app).exists());
                if !here && missing {
                    leave_windows_startup();
                    return Ok(());
                }
                missing = !here;
            }
            away = !desktop_is_ours() || (c.pause_fullscreen && fullscreen_in_front(hwnd));
            if visible {
                // Over the windows that went on top since.
                unsafe {
                    let _ = SetWindowPos(hwnd, Some(HWND_TOPMOST), 0, 0, 0, 0, SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE);
                }
            }
        }

        let wanted = !paused && !away && (c.bunny || c.has_effect());
        if !wanted {
            if visible {
                if let Some(s) = &mut scene {
                    let _ = s.hide();
                }
                let _ = unsafe { ShowWindow(hwnd, SW_HIDE) };
                visible = false;
            }
            std::thread::sleep(Duration::from_millis(200));
            last = Instant::now();
            continue;
        }

        let _ = unsafe { GetCursorPos(&mut at) };
        if at.x != before.x || at.y != before.y {
            moved = tick;
            before = at;
        }
        let k = scale_at(at);
        let state = unsafe { GetAsyncKeyState(VK_LBUTTON.0 as i32) };
        let input = Input {
            x: at.x as f32,
            y: at.y as f32,
            down: state < 0,
            clicked: state & 1 != 0,
            now: start.elapsed().as_secs_f32(),
            dt: tick.duration_since(last).as_secs_f32(),
            k,
        };
        last = tick;
        sim.step(&input, &c);

        if scene.is_none() && tick >= retry {
            match Scene::new(hwnd, k, c.bunny_size) {
                Ok(s) => scene = Some(s),
                // The graphics driver is away (an update, a sleep): later.
                Err(e) => {
                    eprintln!("cortx-cursor: {e}");
                    retry = tick + Duration::from_secs(5);
                }
            }
        }
        let r = screens();
        if let Some(s) = &mut scene {
            if s.draw(&sim, &c, &input, (r.left as f32, r.top as f32)).is_err() {
                scene = None;
                retry = tick + Duration::from_secs(1);
            } else if !visible {
                let _ = unsafe { ShowWindow(hwnd, SW_SHOWNOACTIVATE) };
                visible = true;
            }
        }
        // After the first frame: the rabbit comes first.
        if std::mem::take(&mut tray_wanted) {
            tray = tray_picture(None, c.coat).and_then(|(side, bgra)| Tray::new(hwnd, side, &bgra).ok());
        }

        // Something moves: every frame of the screen. The rabbit only
        // breathes, or nothing is there: a look now and then.
        let still = tick.duration_since(moved) > Duration::from_millis(400);
        let lively = if c.bunny { sim.lively() } else { sim.effects_visible() };
        let software = scene.as_ref().is_some_and(|s| s.gpu.software);
        if software && c.bunny {
            std::thread::sleep(Duration::from_millis(if lively || !still { 40 } else { 400 }));
        } else if lively || !still {
            if unsafe { DwmFlush() }.is_err() {
                std::thread::sleep(Duration::from_millis(16));
            }
        } else {
            std::thread::sleep(Duration::from_millis(if c.bunny { 66 } else { 33 }));
        }
    }
}

/// Draw a few frames without a window, as pictures in `folder`: what the
/// build checks (`.github/workflows/cursor-build.yml`).
pub fn selftest(folder: &str) -> i32 {
    let test = || -> Result<()> {
        let started = Instant::now();
        let mut gpu = Gpu::new(None)?;
        println!("device and shaders: {} ms", started.elapsed().as_millis());
        let poses = [
            Pose::default(),
            Pose { yaw: 0.8, lift: 12.0, step: 0.8, ..Default::default() },
            Pose { yaw: 3.1, step: -0.8, ..Default::default() },
            Pose { yaw: 0.5, sleep: 1.0, blink: 1.0, ..Default::default() },
            Pose { yaw: -0.4, blink: 1.0, happy: 1.0, lift: 34.0, ear_l: [-0.1, 0.2, 0.0], ear_r: [0.1, 0.2, 0.0], ..Default::default() },
        ];
        for (n, pose) in poses.iter().enumerate() {
            let s = gpu.surface(bunny_side(1.5))?;
            gpu.draw_bunny(&s, pose, n, 1.5)?;
            save(folder, &format!("bunny-{n}"), s.size, &gpu.read(&s)?);
        }
        let c = Config { bunny: false, ribbon: true, sparks: true, waves: true, elastic: true, ..Default::default() };
        let mut sim = Sim::new(600.0, 600.0);
        let shape = picture_at(unsafe { LoadCursorW(None, IDC_ARROW)? }, 1.0).map(|p| {
            let _ = gpu.set_pointer(p.size, &p.bgra);
            p.shape
        });
        println!("pointer: {shape:?}");
        let mut i = Input { dt: 1.0 / 60.0, k: 1.0, ..Default::default() };
        for n in 0..70 {
            i.now = n as f32 / 60.0;
            let a = i.now * 4.0;
            (i.x, i.y) = (600.0 + a.cos() * 220.0, 600.0 + a.sin() * 220.0);
            i.clicked = n == 58;
            sim.step(&i, &c);
        }
        let s = gpu.surface(fx_side(1.0))?;
        let origin = (i.x - 512.0, i.y - 512.0);
        let (shapes, ribbon) = gpu::shapes(&sim, i.now, 1.0, origin, (i.x, i.y), shape);
        println!("{} shapes, {ribbon} of the ribbon", shapes.len());
        gpu.draw_fx(&s, &shapes, ribbon, 1.0)?;
        save(folder, "effects", s.size, &gpu.read(&s)?);
        // The elastic pointer alone, going eight ways.
        let (mut tails, c) = (Vec::new(), Config { bunny: false, elastic: true, ..Default::default() });
        for n in 0..8 {
            let a = n as f32 / 8.0 * std::f32::consts::TAU;
            let mut s = Sim::new(0.0, 0.0);
            for f in 0..20 {
                let d = f as f32 * 24.0;
                s.step(&Input { x: a.cos() * d, y: a.sin() * d, now: f as f32 / 60.0, dt: 1.0 / 60.0, k: 1.0, ..Default::default() }, &c);
            }
            let at = (512.0 + a.cos() * 150.0, 512.0 + a.sin() * 150.0);
            tails.extend(gpu::shapes(&s, 0.0, 1.0, (0.0, 0.0), at, shape).0);
        }
        let s = gpu.surface(fx_side(1.0))?;
        gpu.draw_fx(&s, &tails, 0, 1.0)?;
        save(folder, "tails", s.size, &gpu.read(&s)?);
        if let Some((side, bgra)) = tray_picture(Some(&gpu), 0) {
            save(folder, "tray", [side as u32; 2], &bgra);
        }
        let s = gpu.surface(bunny_side(1.0))?;
        let frames = Instant::now();
        for n in 0..60 {
            gpu.draw_bunny(&s, &Pose { yaw: n as f32 * 0.1, ..Default::default() }, 0, 1.0)?;
        }
        gpu.read(&s)?;
        println!("60 frames of the rabbit: {} ms", frames.elapsed().as_millis());
        Ok(())
    };
    match test() {
        Ok(()) => 0,
        Err(e) => {
            println!("failed: {e}");
            1
        }
    }
}

/// A BMP, over a mid grey so that both light and dark edges show.
fn save(folder: &str, name: &str, size: [u32; 2], bgra: &[u8]) {
    let mut out = Vec::with_capacity(bgra.len() + 54);
    out.extend(b"BM");
    out.extend((bgra.len() as u32 + 54).to_le_bytes());
    out.extend(0u32.to_le_bytes());
    out.extend(54u32.to_le_bytes());
    out.extend(40u32.to_le_bytes());
    out.extend(size[0].to_le_bytes());
    out.extend((-(size[1] as i32)).to_le_bytes());
    out.extend(1u16.to_le_bytes());
    out.extend(32u16.to_le_bytes());
    out.extend([0u8; 24]);
    for p in bgra.chunks_exact(4) {
        let rest = 255 - p[3] as u32;
        out.extend([0, 1, 2].map(|c| (p[c] as u32 + 128 * rest / 255).min(255) as u8));
        out.push(255);
    }
    let _ = std::fs::create_dir_all(folder);
    let _ = std::fs::write(Path::new(folder).join(format!("{name}.bmp")), out);
}

/// Hide the pointer and end without giving it back, as a crash would: what
/// Windows says of it before, during, and (run again) after.
pub fn hidetest(hide: bool) -> i32 {
    let told = || {
        let mut info = CURSORINFO { cbSize: std::mem::size_of::<CURSORINFO>() as u32, ..Default::default() };
        let read = unsafe { GetCursorInfo(&mut info) };
        format!("{read:?} flags {} pointer {:?}, seen {:?}", info.flags.0, info.hCursor.0, gpu::pointer_seen())
    };
    println!("at first: {}", told());
    if hide {
        let mut h = Hidden::default();
        h.set(true);
        println!("hidden {}: {}", h.on, told());
        if !h.on {
            return 1;
        }
        std::thread::sleep(Duration::from_millis(300));
        std::process::abort();
    }
    0
}
