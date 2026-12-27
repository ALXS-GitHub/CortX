//! The icon near the clock: open CortX, pause, quit — so the companion can
//! be stopped without looking for its setting.

use windows::core::{w, Result, PCWSTR};
use windows::Win32::Foundation::{HWND, POINT, TRUE};
use windows::Win32::Graphics::Gdi::{CreateBitmap, DeleteObject};
use windows::Win32::UI::Shell::{Shell_NotifyIconW, NIF_ICON, NIF_MESSAGE, NIF_TIP, NIM_ADD, NIM_DELETE, NOTIFYICONDATAW};
use windows::Win32::UI::WindowsAndMessaging::*;

use crate::config::Menu;

pub const TRAY_MESSAGE: u32 = WM_APP + 1;

#[derive(Clone, Copy, PartialEq)]
pub enum Choice {
    Open,
    Pause,
    Quit,
}

pub struct Tray {
    data: NOTIFYICONDATAW,
}

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain([0]).collect()
}

impl Tray {
    /// `bgra`: a square picture (straight alpha).
    pub fn new(hwnd: HWND, side: i32, bgra: &[u8]) -> Result<Self> {
        unsafe {
            let color = CreateBitmap(side, side, 1, 32, Some(bgra.as_ptr() as *const _));
            let none = vec![0u8; (side * side) as usize];
            let mask = CreateBitmap(side, side, 1, 1, Some(none.as_ptr() as *const _));
            let icon = CreateIconIndirect(&ICONINFO { fIcon: TRUE, xHotspot: 0, yHotspot: 0, hbmMask: mask, hbmColor: color });
            let _ = DeleteObject(color.into());
            let _ = DeleteObject(mask.into());
            let mut data = NOTIFYICONDATAW {
                cbSize: std::mem::size_of::<NOTIFYICONDATAW>() as u32,
                hWnd: hwnd,
                uID: 1,
                uFlags: NIF_ICON | NIF_MESSAGE | NIF_TIP,
                uCallbackMessage: TRAY_MESSAGE,
                hIcon: icon?,
                ..Default::default()
            };
            for (to, from) in data.szTip.iter_mut().zip(wide("CortX")) {
                *to = from;
            }
            let _ = Shell_NotifyIconW(NIM_ADD, &data);
            Ok(Self { data })
        }
    }

    /// Explorer restarted, or was not there yet when Windows started.
    pub fn show_again(&self) {
        let _ = unsafe { Shell_NotifyIconW(NIM_ADD, &self.data) };
    }

    pub fn menu(&self, texts: &Menu, paused: bool) -> Option<Choice> {
        unsafe {
            let menu = CreatePopupMenu().ok()?;
            let (open, pause, quit) = (wide(&texts.open), wide(&texts.pause), wide(&texts.quit));
            let checked = if paused { MF_CHECKED } else { MF_UNCHECKED };
            let _ = AppendMenuW(menu, MF_STRING, 1, PCWSTR(open.as_ptr()));
            let _ = AppendMenuW(menu, MF_STRING | checked, 2, PCWSTR(pause.as_ptr()));
            let _ = AppendMenuW(menu, MF_SEPARATOR, 0, w!(""));
            let _ = AppendMenuW(menu, MF_STRING, 3, PCWSTR(quit.as_ptr()));
            let mut at = POINT::default();
            let _ = GetCursorPos(&mut at);
            // Without the focus the menu would not close on a click elsewhere.
            let _ = SetForegroundWindow(self.data.hWnd);
            let chosen = TrackPopupMenu(menu, TPM_RETURNCMD | TPM_RIGHTBUTTON, at.x, at.y, None, self.data.hWnd, None);
            let _ = DestroyMenu(menu);
            match chosen.0 {
                1 => Some(Choice::Open),
                2 => Some(Choice::Pause),
                3 => Some(Choice::Quit),
                _ => None,
            }
        }
    }
}

impl Drop for Tray {
    fn drop(&mut self) {
        unsafe {
            let _ = Shell_NotifyIconW(NIM_DELETE, &self.data);
            let _ = DestroyIcon(self.data.hIcon);
        }
    }
}
