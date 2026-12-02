//! Experimental voice dictation, "built-in" mode (Settings > Agents > Voice).
//!
//! - **macOS**: AppKit's own dictation — `startDictation:` sent down the
//!   responder chain, as Edit > Start Dictation does. macOS shows its
//!   dictation panel and types into the focused field (the composer); nothing
//!   to transcribe here, and nothing loaded in CortX.
//! - **Windows**: WinRT's `SpeechRecognizer` with its default dictation
//!   grammar, which runs on Microsoft's online service (Settings > Privacy >
//!   Speech > Online speech recognition must be on). Continuous: partial
//!   text as `voice:partial`, each finished phrase as `voice:final`, the end
//!   as `voice:end` (`null`, or the reason it stopped).
//! - Elsewhere: not available (the web mode is the one to use, where it works).

use serde::Serialize;
use tauri::AppHandle;
#[cfg(windows)]
use tauri::Emitter;

/// Which built-in dictation this platform has.
#[derive(Serialize, Clone, Copy)]
#[serde(rename_all = "kebab-case")]
pub enum NativeVoice {
    SystemDictation,
    WindowsSpeech,
    None,
}

#[tauri::command]
pub fn voice_native_kind() -> NativeVoice {
    if cfg!(target_os = "macos") {
        NativeVoice::SystemDictation
    } else if cfg!(windows) {
        NativeVoice::WindowsSpeech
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

/// Windows: start continuous dictation (`lang`: a BCP-47 tag, or the system's).
#[tauri::command]
pub async fn voice_start(app: AppHandle, lang: Option<String>) -> Result<(), String> {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(move || {
            let (a, b, c) = (app.clone(), app.clone(), app);
            win::start(
                lang,
                move |text| {
                    let _ = a.emit("voice:partial", text);
                },
                move |text| {
                    let _ = b.emit("voice:final", text);
                },
                move |reason| {
                    let _ = c.emit("voice:end", reason);
                },
            )
        })
        .await
        .map_err(|e| e.to_string())?
    }
    #[cfg(not(windows))]
    {
        let _ = (app, lang);
        Err("Windows speech recognition is only on Windows.".into())
    }
}

/// Windows: open Settings at the speech privacy page (`ms-settings:` is not
/// an URL the shell plugin opens).
#[tauri::command]
pub fn voice_open_speech_settings() -> Result<(), String> {
    #[cfg(windows)]
    {
        std::process::Command::new("explorer.exe")
            .arg("ms-settings:privacy-speech")
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
    #[cfg(not(windows))]
    {
        Err("Windows only.".into())
    }
}

#[tauri::command]
pub async fn voice_stop() -> Result<(), String> {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(win::stop).await.map_err(|e| e.to_string())?;
    }
    Ok(())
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
    use std::sync::Mutex;
    use windows::core::{Ref, HSTRING};
    use windows::Foundation::TypedEventHandler;
    use windows::Globalization::Language;
    use windows::Media::SpeechRecognition::{
        SpeechContinuousRecognitionCompletedEventArgs, SpeechContinuousRecognitionResultGeneratedEventArgs,
        SpeechContinuousRecognitionSession, SpeechRecognitionHypothesisGeneratedEventArgs, SpeechRecognitionResultStatus,
        SpeechRecognizer,
    };
    use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};

    /// The recognizer listening now (one at a time).
    static ACTIVE: Mutex<Option<SpeechRecognizer>> = Mutex::new(None);

    /// The speech privacy policy was not accepted: online speech recognition,
    /// "Getting to know you" (inking & typing personalization) or the
    /// microphone for desktop apps is off.
    const PRIVACY_DECLINED: i32 = 0x8004_5509_u32 as i32;

    fn message(e: &windows::core::Error) -> String {
        if e.code().0 == PRIVACY_DECLINED {
            // SPERR_SPEECH_PRIVACY_POLICY_NOT_ACCEPTED: Windows' speech
            // consent, which takes more than the online toggle.
            "Windows declined speech recognition for CortX. In Settings > Privacy & security, check: Speech > Online speech recognition (on); Inking & typing personalization > Custom inking and typing dictionary (on, the old \"Getting to know you\"); Microphone > Let desktop apps access your microphone (on). Then try again — or use the Web mode.".into()
        } else {
            format!("{} ({:#010x})", e.message(), e.code().0)
        }
    }

    pub fn start(
        lang: Option<String>,
        on_partial: impl Fn(String) + Send + Sync + 'static,
        on_final: impl Fn(String) + Send + Sync + 'static,
        on_end: impl Fn(Option<String>) + Send + Sync + 'static,
    ) -> Result<(), String> {
        // WinRT on this (pool) thread; harmless when already initialised.
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        }
        stop();
        let run = || -> windows::core::Result<SpeechRecognizer> {
            let recognizer = match lang.as_deref().map(str::trim).filter(|l| !l.is_empty()) {
                Some(tag) => SpeechRecognizer::Create(&Language::CreateLanguage(&HSTRING::from(tag))?)?,
                None => SpeechRecognizer::new()?,
            };
            // No constraint: the dictation grammar (Microsoft's online service).
            let compiled = recognizer.CompileConstraintsAsync()?.get()?;
            let status = compiled.Status()?;
            if status != SpeechRecognitionResultStatus::Success {
                return Err(windows::core::Error::new(
                    windows::core::HRESULT(0x8000_4005_u32 as i32),
                    format!("The dictation grammar could not be prepared (status {}).", status.0),
                ));
            }
            recognizer.HypothesisGenerated(&TypedEventHandler::new(
                move |_: Ref<SpeechRecognizer>, args: Ref<SpeechRecognitionHypothesisGeneratedEventArgs>| {
                    if let Some(a) = args.as_ref() {
                        on_partial(a.Hypothesis()?.Text()?.to_string());
                    }
                    Ok(())
                },
            ))?;
            let session: SpeechContinuousRecognitionSession = recognizer.ContinuousRecognitionSession()?;
            session.ResultGenerated(&TypedEventHandler::new(
                move |_: Ref<SpeechContinuousRecognitionSession>, args: Ref<SpeechContinuousRecognitionResultGeneratedEventArgs>| {
                    if let Some(a) = args.as_ref() {
                        let text = a.Result()?.Text()?.to_string();
                        if !text.trim().is_empty() {
                            on_final(text);
                        }
                    }
                    Ok(())
                },
            ))?;
            session.Completed(&TypedEventHandler::new(
                move |_: Ref<SpeechContinuousRecognitionSession>, args: Ref<SpeechContinuousRecognitionCompletedEventArgs>| {
                    let status = args.as_ref().and_then(|a| a.Status().ok());
                    on_end(match status {
                        Some(s) if s == SpeechRecognitionResultStatus::Success || s == SpeechRecognitionResultStatus::UserCanceled => None,
                        Some(s) if s == SpeechRecognitionResultStatus::TimeoutExceeded => Some("No speech heard for a while.".into()),
                        Some(s) if s == SpeechRecognitionResultStatus::NetworkFailure => Some("The online speech service could not be reached.".into()),
                        Some(s) if s == SpeechRecognitionResultStatus::MicrophoneUnavailable => Some("The microphone is not available.".into()),
                        Some(s) => Some(format!("Dictation stopped (status {}).", s.0)),
                        None => None,
                    });
                    Ok(())
                },
            ))?;
            session.StartAsync()?.get()?;
            Ok(recognizer)
        };
        let recognizer = run().map_err(|e| message(&e))?;
        *ACTIVE.lock().unwrap_or_else(|p| p.into_inner()) = Some(recognizer);
        Ok(())
    }

    pub fn stop() {
        let active = ACTIVE.lock().unwrap_or_else(|p| p.into_inner()).take();
        if let Some(r) = active {
            if let Ok(session) = r.ContinuousRecognitionSession() {
                let _ = session.StopAsync().and_then(|op| op.get());
            }
        }
    }
}
