//! Experimental voice dictation, "built-in" mode (Settings > Agents > Voice).
//!
//! - **macOS**: AppKit's own dictation — `startDictation:` sent down the
//!   responder chain, as Edit > Start Dictation does. macOS shows its
//!   dictation panel and types into the focused field (the composer); nothing
//!   to transcribe here, and nothing loaded in CortX.
//! - **Windows**: Windows' own voice typing (Win+H), opened for the focused
//!   field: its panel types into the composer. (WinRT's `SpeechRecognizer`
//!   was tried first: it refuses to run in an unpackaged desktop app such as
//!   CortX — 0x80131509, invalid operation.)
//! - Elsewhere: not available (the web mode is the one to use, where it works).

use serde::Serialize;
use tauri::AppHandle;

/// Which built-in dictation this platform has.
#[derive(Serialize, Clone, Copy)]
#[serde(rename_all = "kebab-case")]
pub enum NativeVoice {
    SystemDictation,
    VoiceTyping,
    None,
}

#[tauri::command]
pub fn voice_native_kind() -> NativeVoice {
    if cfg!(target_os = "macos") {
        NativeVoice::SystemDictation
    } else if cfg!(windows) {
        NativeVoice::VoiceTyping
    } else {
        NativeVoice::None
    }
}

/// macOS: start the system's dictation in the focused field.
#[tauri::command]
pub fn voice_system_dictation(app: AppHandle) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        // AppKit wants the main thread.
        app.run_on_main_thread(|| {
            if !mac::start_system_dictation() {
                log::warn!("voice: no responder took startDictation:");
            }
        })
        .map_err(|e| e.to_string())
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        Err("The system dictation is a macOS feature.".into())
    }
}

/// Windows: open the system's voice typing (Win+H) for the focused field.
#[tauri::command]
pub fn voice_windows_typing() -> Result<(), String> {
    #[cfg(windows)]
    {
        win::voice_typing()
    }
    #[cfg(not(windows))]
    {
        Err("Windows voice typing is only on Windows.".into())
    }
}

#[cfg(target_os = "macos")]
mod mac {
    /// `[NSApp sendAction:@selector(startDictation:) to:nil from:nil]`.
    pub fn start_system_dictation() -> bool {
        use objc2::runtime::{AnyObject, Bool};
        use objc2::{class, msg_send, sel};
        unsafe {
            let app: *mut AnyObject = msg_send![class!(NSApplication), sharedApplication];
            if app.is_null() {
                return false;
            }
            let nil: *mut AnyObject = std::ptr::null_mut();
            let sent: Bool = msg_send![app, sendAction: sel!(startDictation:), to: nil, from: nil];
            sent.as_bool()
        }
    }
}

#[cfg(windows)]
mod win {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS, KEYEVENTF_KEYUP, VIRTUAL_KEY, VK_LWIN,
    };

    fn key(vk: VIRTUAL_KEY, up: bool) -> INPUT {
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: vk,
                    wScan: 0,
                    dwFlags: if up { KEYEVENTF_KEYUP } else { KEYBD_EVENT_FLAGS(0) },
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        }
    }

    /// Win+H, as if typed: Windows opens its voice typing for the field
    /// that has the focus (the frontend focuses the composer first).
    pub fn voice_typing() -> Result<(), String> {
        let h = VIRTUAL_KEY(0x48);
        let inputs = [key(VK_LWIN, false), key(h, false), key(h, true), key(VK_LWIN, true)];
        let sent = unsafe { SendInput(&inputs, std::mem::size_of::<INPUT>() as i32) };
        if sent as usize == inputs.len() {
            Ok(())
        } else {
            Err("Windows did not take the Win+H keys (another app may be blocking input).".into())
        }
    }
}
