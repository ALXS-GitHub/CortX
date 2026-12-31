//! Windows' pointers (Screen › Cursors): the set the app drew is written in
//! the user's registry, the one they had is kept to go back to it, and the
//! companion (`crates/cortx-cursor`: the rabbit and the effects) is installed,
//! started with Windows and stopped.
//!
//! Everything is in `%LOCALAPPDATA%\CortX\cursors`, for this user only, and
//! needs no administrator:
//!
//! - `set/<name>/`     the pointers in use, a new folder each time they are
//!   applied (Windows keeps the files of the current ones open);
//! - `library/<id>/`   the pointers the user imported, as they were;
//! - `backup.json`     what the registry held before the first set;
//! - `cortx-cursor.exe`, `companion.json`   the companion and its settings.
//!
//! The companion runs from a copy, never from CortX's folder: an installer
//! cannot replace a program that is running, and an update of CortX would
//! fail on it.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// Windows' own names of its pointers, which are also the files' names.
pub const ROLES: [&str; 17] = [
    "Arrow", "Help", "AppStarting", "Wait", "Crosshair", "IBeam", "NWPen", "No", "SizeNS", "SizeWE", "SizeNWSE",
    "SizeNESW", "SizeAll", "UpArrow", "Hand", "Pin", "Person",
];

pub const COMPANION_FILE: &str = "cortx-cursor.exe";
const CONFIG_FILE: &str = "companion.json";
const BACKUP_FILE: &str = "backup.json";

/// The sizes Windows' own slider gives: 32, 48, 64…
pub const MIN_BASE: u32 = 32;
pub const MAX_BASE: u32 = 128;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Backup {
    /// Role → file, as in the registry (`%SystemRoot%\cursors\…` unexpanded);
    /// an empty one is Windows' built-in pointer.
    pub files: BTreeMap<String, String>,
    /// The scheme's name, and where it came from.
    pub scheme: String,
    pub source: Option<u32>,
    pub base_size: Option<u32>,
    pub accessibility_size: Option<u32>,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub supported: bool,
    /// The pointers in use are CortX's.
    pub applied: bool,
    /// There is something to go back to.
    pub has_backup: bool,
    pub folder: String,
}

/// `%LOCALAPPDATA%\CortX\cursors`.
pub fn default_folder() -> PathBuf {
    match directories::BaseDirs::new() {
        Some(base) => base.data_local_dir().join("CortX").join("cursors"),
        None => PathBuf::from("CortX").join("cursors"),
    }
}

/// One part of a path that cannot lead anywhere else.
fn plain(name: &str) -> bool {
    !name.is_empty() && !name.starts_with('.') && name.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
}

/// The registry's value of every role: the drawn file, else what the user had.
fn values_for(folder: &Path, files: &BTreeMap<String, String>, before: &Backup) -> Result<BTreeMap<String, String>, String> {
    let mut out = BTreeMap::new();
    for role in ROLES {
        let value = match files.get(role) {
            Some(name) => {
                let path = folder.join(name);
                if !plain(name) || !path.is_file() {
                    return Err(format!("no pointer file for {role}"));
                }
                path.to_string_lossy().into_owned()
            }
            None => before.files.get(role).cloned().unwrap_or_default(),
        };
        out.insert(role.to_string(), value);
    }
    Ok(out)
}

/// Windows' slider goes by 16 from 32.
fn base_size(size: u32) -> u32 {
    size.clamp(MIN_BASE, MAX_BASE).div_ceil(16) * 16
}

fn read_backup(root: &Path) -> Option<Backup> {
    serde_json::from_str(&std::fs::read_to_string(root.join(BACKUP_FILE)).ok()?).ok()
}

/// Written beside, then renamed: never half a file for the companion to read.
fn write_whole(path: &Path, text: &str) -> Result<(), String> {
    let draft = path.with_extension("tmp");
    std::fs::write(&draft, text).and_then(|_| std::fs::rename(&draft, path)).map_err(|e| format!("{}: {e}", path.display()))
}

/// Remove the sets that are no longer in use. One Windows still holds open is
/// left for the next time.
fn sweep(root: &Path, keep: Option<&str>) {
    let Ok(entries) = std::fs::read_dir(root.join("set")) else { return };
    for entry in entries.flatten() {
        if Some(entry.file_name().to_string_lossy().as_ref()) != keep {
            let _ = std::fs::remove_dir_all(entry.path());
        }
    }
}

pub fn status(root: &Path) -> Status {
    let ours = root.join("set");
    let applied = system::read().files.values().any(|f| Path::new(f).starts_with(&ours));
    Status {
        supported: cfg!(windows),
        applied: cfg!(windows) && applied,
        has_backup: root.join(BACKUP_FILE).is_file(),
        folder: root.to_string_lossy().into_owned(),
    }
}

/// Use the set drawn in `set/<name>`: role → file name in it. A role left out
/// keeps the pointer the user had before CortX.
pub fn apply(root: &Path, name: &str, files: &BTreeMap<String, String>, size: u32) -> Result<(), String> {
    if !plain(name) {
        return Err("bad set name".into());
    }
    let folder = root.join("set").join(name);
    let now = system::read();
    let ours = root.join("set");
    let mine = now.files.values().any(|f| Path::new(f).starts_with(&ours));
    let before = match read_backup(root) {
        // Theirs again since the last time (changed in Windows' settings):
        // that is what going back means now.
        Some(kept) if mine => kept,
        _ => {
            // Never one of our own files: a lost backup means Windows' own.
            let mut fresh = now;
            fresh.files.retain(|_, f| !Path::new(f).starts_with(&ours));
            let text = serde_json::to_string_pretty(&fresh).map_err(|e| e.to_string())?;
            write_whole(&root.join(BACKUP_FILE), &text)?;
            fresh
        }
    };
    let values = values_for(&folder, files, &before)?;
    let base = base_size(size);
    system::write(&Backup {
        files: values,
        scheme: "CortX".into(),
        source: Some(1),
        base_size: Some(base),
        accessibility_size: Some((base - 32) / 16 + 1),
    })?;
    sweep(root, Some(name));
    Ok(())
}

/// Go back to the pointers the user had.
pub fn restore(root: &Path) -> Result<(), String> {
    let before = read_backup(root).ok_or("nothing to go back to")?;
    system::write(&before)?;
    let _ = std::fs::remove_file(root.join(BACKUP_FILE));
    sweep(root, None);
    Ok(())
}

pub fn remove_import(root: &Path, id: &str) -> Result<(), String> {
    if !plain(id) {
        return Err("bad name".into());
    }
    std::fs::remove_dir_all(root.join("library").join(id)).map_err(|e| e.to_string())
}

// ---------------------------------------------------------------- companion

/// The companion's settings as they were last written.
pub fn companion_config(root: &Path) -> Option<Value> {
    serde_json::from_str(&std::fs::read_to_string(root.join(CONFIG_FILE)).ok()?).ok()
}

fn enabled(config: &Value) -> bool {
    config.get("enabled").and_then(Value::as_bool).unwrap_or(false)
}

fn write_config(root: &Path, config: &Value) -> Result<(), String> {
    std::fs::create_dir_all(root).map_err(|e| e.to_string())?;
    write_whole(&root.join(CONFIG_FILE), &serde_json::to_string_pretty(config).map_err(|e| e.to_string())?)
}

/// Both files hold the same bytes.
fn same(a: &Path, b: &Path) -> bool {
    let size = |p: &Path| std::fs::metadata(p).map(|m| m.len()).ok();
    size(a).is_some() && size(a) == size(b) && std::fs::read(a).ok() == std::fs::read(b).ok()
}

/// Watches the companion's process: running, and what it takes.
#[derive(Default)]
pub struct Probe {
    system: sysinfo::System,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Usage {
    pub running: bool,
    /// Percent of the whole processor, since the last look.
    pub cpu: f32,
    pub memory_mb: f32,
}

impl Probe {
    fn pids(&mut self, root: &Path) -> Vec<sysinfo::Pid> {
        use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, UpdateKind};
        self.system.refresh_processes_specifics(
            ProcessesToUpdate::All,
            true,
            ProcessRefreshKind::new().with_exe(UpdateKind::OnlyIfNotSet).with_cpu().with_memory(),
        );
        let wanted = root.join(COMPANION_FILE).to_string_lossy().to_lowercase();
        self.system
            .processes()
            .iter()
            .filter(|(_, p)| p.exe().is_some_and(|e| e.to_string_lossy().to_lowercase() == wanted))
            .map(|(id, _)| *id)
            .collect()
    }

    pub fn usage(&mut self, root: &Path) -> Usage {
        let ids = self.pids(root);
        let threads = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(1) as f32;
        match ids.first().and_then(|id| self.system.process(*id)) {
            Some(p) => Usage { running: true, cpu: p.cpu_usage() / threads, memory_mb: p.memory() as f32 / 1_048_576.0 },
            None => Usage::default(),
        }
    }

    /// Ask it to leave (it reads its settings twice a second), then insist.
    fn stop(&mut self, root: &Path) -> Result<(), String> {
        if self.pids(root).is_empty() {
            return Ok(());
        }
        if let Some(mut config) = companion_config(root) {
            config["enabled"] = Value::Bool(false);
            write_config(root, &config)?;
        }
        let asked = Instant::now();
        loop {
            std::thread::sleep(Duration::from_millis(150));
            let left = self.pids(root);
            if left.is_empty() {
                return Ok(());
            }
            if asked.elapsed() > Duration::from_secs(3) {
                for id in left {
                    if let Some(p) = self.system.process(id) {
                        p.kill();
                    }
                }
            }
            if asked.elapsed() > Duration::from_secs(6) {
                return Err("the cursor companion did not stop".into());
            }
        }
    }

    /// Take the settings: install and start the companion, change what it
    /// does while it runs, or stop it and take it out of Windows' startup.
    /// `bundled`: the one shipped with this CortX.
    pub fn configure(&mut self, root: &Path, config: &Value, bundled: Option<&Path>) -> Result<(), String> {
        if !enabled(config) {
            system::autostart(None)?;
            self.stop(root)?;
            return write_config(root, config);
        }
        let installed = root.join(COMPANION_FILE);
        std::fs::create_dir_all(root).map_err(|e| e.to_string())?;
        match bundled {
            Some(new) if !same(new, &installed) => {
                self.stop(root)?;
                std::fs::copy(new, &installed).map_err(|e| format!("{}: {e}", installed.display()))?;
            }
            Some(_) => {}
            None if installed.is_file() => {}
            None => return Err("the cursor companion is missing from this installation".into()),
        }
        write_config(root, config)?;
        system::autostart(Some(&installed))?;
        if self.pids(root).is_empty() {
            crate::runtime_state::spawn_program(&installed).map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    /// When CortX starts: a newer companion replaces the one installed, one
    /// that is on but not running is started, and it knows where CortX is.
    pub fn refresh(&mut self, root: &Path, app: &Path, bundled: Option<&Path>) -> Result<(), String> {
        let Some(mut config) = companion_config(root).filter(enabled) else { return Ok(()) };
        config["app"] = Value::String(app.to_string_lossy().into_owned());
        self.configure(root, &config, bundled)
    }
}

/// The companion shipped beside the running program.
pub fn bundled_companion() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let found = exe.parent()?.join(COMPANION_FILE);
    (cfg!(windows) && found.is_file()).then_some(found)
}

// ------------------------------------------------------------------ Windows

#[cfg(windows)]
mod system {
    use super::{Backup, ROLES};
    use std::ffi::c_void;
    use std::path::Path;
    use winreg::enums::{RegType, HKEY_CURRENT_USER, KEY_READ, KEY_SET_VALUE};
    use winreg::{RegKey, RegValue};

    const CURSORS: &str = "Control Panel\\Cursors";
    const ACCESSIBILITY: &str = "Software\\Microsoft\\Accessibility";
    const RUN: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Run";
    /// Also in `crates/cortx-cursor`, which removes it when CortX is gone.
    const RUN_VALUE: &str = "CortX Cursor";

    const SPI_SETCURSORS: u32 = 0x0057;
    /// Not in the headers: what the size slider of Windows' settings calls.
    const SPI_SETCURSORSIZE: u32 = 0x2029;
    const SPIF_UPDATEINIFILE: u32 = 1;
    const SPIF_SENDCHANGE: u32 = 2;

    #[link(name = "user32")]
    extern "system" {
        fn SystemParametersInfoW(action: u32, param: u32, data: *mut c_void, flags: u32) -> i32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn SetLastError(code: u32);
    }

    fn open(path: &str) -> Option<RegKey> {
        RegKey::predef(HKEY_CURRENT_USER).open_subkey_with_flags(path, KEY_READ).ok()
    }

    pub fn read() -> Backup {
        let mut out = Backup::default();
        if let Some(key) = open(CURSORS) {
            for role in ROLES {
                if let Ok(v) = key.get_value::<String, _>(role) {
                    out.files.insert(role.into(), v);
                }
            }
            out.scheme = key.get_value("").unwrap_or_default();
            out.source = key.get_value("Scheme Source").ok();
            out.base_size = key.get_value("CursorBaseSize").ok();
        }
        out.accessibility_size = open(ACCESSIBILITY).and_then(|k| k.get_value("CursorSize").ok());
        out
    }

    fn expandable(text: &str) -> RegValue {
        let bytes = text.encode_utf16().chain([0]).flat_map(u16::to_le_bytes).collect();
        RegValue { bytes, vtype: RegType::REG_EXPAND_SZ }
    }

    pub fn write(to: &Backup) -> Result<(), String> {
        let fail = |e: std::io::Error| format!("registry: {e}");
        let user = RegKey::predef(HKEY_CURRENT_USER);
        let (key, _) = user.create_subkey(CURSORS).map_err(fail)?;
        for role in ROLES {
            let value = to.files.get(role).map(String::as_str).unwrap_or("");
            key.set_raw_value(role, &expandable(value)).map_err(fail)?;
        }
        key.set_value("", &to.scheme).map_err(fail)?;
        match to.source {
            Some(v) => key.set_value("Scheme Source", &v).map_err(fail)?,
            None => drop(key.delete_value("Scheme Source")),
        }
        let base = to.base_size.unwrap_or(32);
        key.set_value("CursorBaseSize", &base).map_err(fail)?;
        let (accessibility, _) = user.create_subkey(ACCESSIBILITY).map_err(fail)?;
        accessibility.set_value("CursorSize", &to.accessibility_size.unwrap_or(1)).map_err(fail)?;
        unsafe {
            // The size travels in the pointer itself.
            SystemParametersInfoW(SPI_SETCURSORSIZE, 0, base as usize as *mut c_void, SPIF_UPDATEINIFILE);
            SetLastError(0);
            let done = SystemParametersInfoW(SPI_SETCURSORS, 0, std::ptr::null_mut(), SPIF_UPDATEINIFILE | SPIF_SENDCHANGE);
            // It may answer "failed" with no error, the pointers being in place.
            let error = std::io::Error::last_os_error();
            if done == 0 && error.raw_os_error() != Some(0) {
                return Err(format!("Windows refused the pointers: {error}"));
            }
        }
        Ok(())
    }

    pub fn autostart(program: Option<&Path>) -> Result<(), String> {
        let user = RegKey::predef(HKEY_CURRENT_USER);
        match program {
            Some(p) => {
                let (key, _) = user.create_subkey(RUN).map_err(|e| e.to_string())?;
                key.set_value(RUN_VALUE, &format!("\"{}\"", p.display())).map_err(|e| e.to_string())
            }
            None => {
                if let Ok(key) = user.open_subkey_with_flags(RUN, KEY_SET_VALUE) {
                    let _ = key.delete_value(RUN_VALUE);
                }
                Ok(())
            }
        }
    }
}

#[cfg(not(windows))]
mod system {
    use super::Backup;
    use std::path::Path;

    pub fn read() -> Backup {
        Backup::default()
    }

    pub fn write(_: &Backup) -> Result<(), String> {
        Err("only on Windows".into())
    }

    pub fn autostart(_: Option<&Path>) -> Result<(), String> {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn drawn(root: &Path, name: &str, roles: &[&str]) -> BTreeMap<String, String> {
        let folder = root.join("set").join(name);
        std::fs::create_dir_all(&folder).unwrap();
        roles
            .iter()
            .map(|r| {
                std::fs::write(folder.join(format!("{r}.cur")), CUR).unwrap();
                (r.to_string(), format!("{r}.cur"))
            })
            .collect()
    }

    /// The smallest real pointer: 32 × 32, one bit, all of it see-through, its
    /// hot spot at 7, 9.
    const CUR: &[u8] = &{
        let mut b = [0u8; 326];
        let head: [u8; 62] = [
            0, 0, 2, 0, 1, 0, 32, 32, 2, 0, 7, 0, 9, 0, 48, 1, 0, 0, 22, 0, 0, 0, 40, 0, 0, 0, 32, 0, 0, 0, 64, 0, 0, 0, 1, 0, 1, 0,
            0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
        ];
        let mut i = 0;
        while i < 62 {
            b[i] = head[i];
            i += 1;
        }
        i = 198;
        while i < 326 {
            b[i] = 255;
            i += 1;
        }
        b
    };

    #[test]
    fn a_role_left_out_keeps_what_the_user_had() {
        let dir = tempfile::tempdir().unwrap();
        let files = drawn(dir.path(), "a", &["Arrow"]);
        let mut before = Backup::default();
        before.files.insert("Hand".into(), "C:\\mine.cur".into());
        let values = values_for(&dir.path().join("set").join("a"), &files, &before).unwrap();
        assert!(values["Arrow"].ends_with("Arrow.cur"));
        assert_eq!((values["Hand"].as_str(), values["No"].as_str(), values.len()), ("C:\\mine.cur", "", 17));
    }

    #[test]
    fn names_cannot_leave_the_folder() {
        let dir = tempfile::tempdir().unwrap();
        for bad in ["../x", "..", "", "a/b", "a\\b", "C:x"] {
            assert!(!plain(bad), "{bad}");
            assert!(remove_import(dir.path(), bad).is_err());
            assert!(apply(dir.path(), bad, &BTreeMap::new(), 32).is_err());
        }
        let files = BTreeMap::from([("Arrow".to_string(), "../../x.cur".to_string())]);
        assert!(values_for(dir.path(), &files, &Backup::default()).is_err());
    }

    #[test]
    fn sizes_are_windows_steps() {
        assert_eq!([0, 32, 33, 48, 60, 400].map(base_size), [32, 32, 48, 48, 64, 128]);
    }

    #[test]
    fn disabled_settings_are_kept() {
        let dir = tempfile::tempdir().unwrap();
        let config = serde_json::json!({ "enabled": false, "coat": 3 });
        write_config(dir.path(), &config).unwrap();
        assert_eq!(companion_config(dir.path()), Some(config));
        // Nothing to start for a companion that is off.
        Probe::default().refresh(dir.path(), Path::new("app"), None).unwrap();
    }

    /// The hot spot of the pointer Windows uses now for a role (`IDC_ARROW`…).
    #[cfg(windows)]
    fn hot_spot(id: usize) -> (u32, u32) {
        #[repr(C)]
        struct IconInfo {
            icon: i32,
            x: u32,
            y: u32,
            mask: *mut std::ffi::c_void,
            color: *mut std::ffi::c_void,
        }
        #[link(name = "user32")]
        extern "system" {
            fn LoadCursorW(instance: *mut std::ffi::c_void, name: *const u16) -> *mut std::ffi::c_void;
            fn GetIconInfo(icon: *mut std::ffi::c_void, info: *mut IconInfo) -> i32;
        }
        unsafe {
            let mut info: IconInfo = std::mem::zeroed();
            assert_ne!(GetIconInfo(LoadCursorW(std::ptr::null_mut(), id as *const u16), &mut info), 0);
            (info.x, info.y)
        }
    }

    /// On a real registry: run by `.github/workflows/cursor-build.yml` only,
    /// as it changes the pointers of whoever runs it.
    #[cfg(windows)]
    #[test]
    #[ignore = "changes this computer's pointers"]
    fn pointers_are_applied_then_given_back() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let before = system::read();
        let arrow = hot_spot(32512);
        apply(root, "one", &drawn(root, "one", &["Arrow", "No"]), 48).unwrap();
        let now = system::read();
        assert!(now.files["Arrow"].contains("one") && now.files["No"].contains("one"), "{now:?}");
        assert_eq!((now.base_size, now.accessibility_size, now.scheme.as_str()), (Some(48), Some(2), "CortX"));
        assert_eq!(now.files.get("Hand").cloned().unwrap_or_default(), before.files.get("Hand").cloned().unwrap_or_default());
        assert!(status(root).applied && status(root).has_backup);
        println!("arrow {arrow:?}, then {:?}, no {:?}", hot_spot(32512), hot_spot(32648));
        // The pointer itself changed, not only the registry (7, 9 of 32, at 48).
        assert_ne!(hot_spot(32512), arrow);
        // A second set does not take the first one for the user's.
        apply(root, "two", &drawn(root, "two", &["Hand"]), 32).unwrap();
        let now = system::read();
        assert!(now.files["Hand"].contains("two") && !now.files["Arrow"].contains("one"), "{now:?}");
        restore(root).unwrap();
        let after = system::read();
        for role in ROLES {
            assert_eq!(after.files.get(role).cloned().unwrap_or_default(), before.files.get(role).cloned().unwrap_or_default(), "{role}");
        }
        assert_eq!(after.scheme, before.scheme);
        assert_eq!(hot_spot(32512), arrow);
        assert!(!status(root).applied && !status(root).has_backup);
    }

    /// Install, run, change, stop — with the real companion (`CORTX_CURSOR_EXE`).
    #[cfg(windows)]
    #[test]
    #[ignore = "starts the companion"]
    fn the_companion_comes_and_goes() {
        let exe = PathBuf::from(std::env::var("CORTX_CURSOR_EXE").unwrap());
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        let root = PathBuf::from(root.to_string_lossy().trim_start_matches("\\\\?\\"));
        let mut probe = Probe::default();
        let mut config = serde_json::json!({ "enabled": true, "app": exe, "bunny": true, "sparks": true, "waves": true });
        probe.configure(&root, &config, Some(&exe)).unwrap();
        std::thread::sleep(Duration::from_secs(4));
        let usage = probe.usage(&root);
        println!("{usage:?}");
        assert!(usage.running);
        // Again: still one, the same.
        let id = probe.pids(&root);
        config["coat"] = serde_json::json!(2);
        probe.configure(&root, &config, Some(&exe)).unwrap();
        assert_eq!((id.len(), probe.pids(&root)), (1, id));
        config["enabled"] = serde_json::json!(false);
        probe.configure(&root, &config, Some(&exe)).unwrap();
        assert!(!probe.usage(&root).running);
    }
}
