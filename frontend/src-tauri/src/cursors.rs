//! Screen › Cursors: the commands. The work is in `cortx_core::cursors`,
//! which says how it is laid out.

use std::collections::BTreeMap;
use std::sync::{Mutex, OnceLock};

use cortx_core::cursors::{self, Probe, Status, Usage};
use serde_json::Value;

/// Kept: the processor's share is measured from one look to the next.
fn probe() -> &'static Mutex<Probe> {
    static PROBE: OnceLock<Mutex<Probe>> = OnceLock::new();
    PROBE.get_or_init(Default::default)
}

async fn blocking<T: Send + 'static>(work: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tokio::task::spawn_blocking(work).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn cursor_status() -> Result<Status, String> {
    blocking(|| Ok(cursors::status(&cursors::default_folder()))).await
}

/// `set`: the folder the page wrote in `set/`; `files`: role → file in it.
#[tauri::command]
pub async fn cursor_apply(set: String, files: BTreeMap<String, String>, size: u32) -> Result<(), String> {
    blocking(move || cursors::apply(&cursors::default_folder(), &set, &files, size)).await
}

#[tauri::command]
pub async fn cursor_restore() -> Result<(), String> {
    blocking(|| cursors::restore(&cursors::default_folder())).await
}

#[tauri::command]
pub async fn cursor_remove_import(id: String) -> Result<(), String> {
    blocking(move || cursors::remove_import(&cursors::default_folder(), &id)).await
}

#[tauri::command]
pub async fn cursor_companion_config() -> Result<Option<Value>, String> {
    blocking(|| Ok(cursors::companion_config(&cursors::default_folder()))).await
}

#[tauri::command]
pub async fn cursor_companion_configure(mut config: Value) -> Result<(), String> {
    if !cfg!(windows) {
        return Err("only on Windows".into());
    }
    if let Ok(exe) = std::env::current_exe() {
        config["app"] = Value::String(exe.to_string_lossy().into_owned());
    }
    blocking(move || {
        let mut probe = probe().lock().unwrap_or_else(|e| e.into_inner());
        probe.configure(&cursors::default_folder(), &config, cursors::bundled_companion().as_deref())
    })
    .await
}

#[tauri::command]
pub async fn cursor_companion_usage() -> Result<Usage, String> {
    blocking(|| Ok(probe().lock().unwrap_or_else(|e| e.into_inner()).usage(&cursors::default_folder()))).await
}

/// When CortX starts, off the main thread: after an update, the companion
/// that came with it takes the place of the one that runs.
pub fn refresh_companion() {
    if cfg!(debug_assertions) || !cfg!(windows) {
        return;
    }
    std::thread::spawn(|| {
        let Ok(exe) = std::env::current_exe() else { return };
        let mut probe = probe().lock().unwrap_or_else(|e| e.into_inner());
        if let Err(e) = probe.refresh(&cursors::default_folder(), &exe, cursors::bundled_companion().as_deref()) {
            log::warn!("Cursor companion: {e}");
        }
    });
}
