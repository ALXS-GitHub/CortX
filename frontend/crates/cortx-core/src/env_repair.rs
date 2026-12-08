//! The app's own environment, made whole before anything is started.
//!
//! After an update, CortX is started again by the updater — on Windows by
//! the installer, on macOS by the old process — not by the Dock or the Start
//! menu, and the environment it gets can lack what a normal start has. On
//! Windows that broke every terminal: the PTY layer rebuilds PATH from the
//! registry, whose entries say `%SystemRoot%\system32` or
//! `%USERPROFILE%\…`, and expands them with CortX's own variables — a
//! missing `SystemRoot` left `%SystemRoot%\system32` in the PATH as such, and
//! no command was found until CortX was restarted by hand.
//!
//! [`repair_process_env`] fills in what is missing (never changes what is
//! there, PATH aside when it has lost the system's folders), from where the
//! system keeps it: the registry on Windows, the user database on Unix. It
//! runs first thing, before any thread starts.

/// What a missing variable gets, and why: for the log.
#[derive(Debug, Clone, PartialEq)]
pub struct Repair {
    pub name: String,
    pub value: String,
}

/// Fill in the variables a normal start would have had. Returns what was set.
pub fn repair_process_env() -> Vec<Repair> {
    let wanted = wanted_env();
    let current = |name: &str| std::env::var(name).ok().filter(|v| !v.trim().is_empty());
    let mut repairs = Vec::new();
    for (name, value) in wanted {
        if name.eq_ignore_ascii_case("PATH") {
            let merged = merge_path(current("PATH").as_deref(), &value);
            if current("PATH").as_deref() != Some(merged.as_str()) && !merged.trim().is_empty() {
                std::env::set_var("PATH", &merged);
                repairs.push(Repair { name, value: merged });
            }
            continue;
        }
        if current(&name).is_none() && !value.trim().is_empty() {
            std::env::set_var(&name, &value);
            repairs.push(Repair { name, value });
        }
    }
    repairs
}

const PATH_SEP: char = if cfg!(windows) { ';' } else { ':' };

/// One PATH entry, compared as Windows does (case, a trailing slash).
fn path_key(entry: &str) -> String {
    let e = entry.trim().trim_end_matches(['\\', '/']);
    if cfg!(windows) {
        e.to_ascii_lowercase()
    } else {
        e.to_string()
    }
}

/// The PATH to run with: yours, then each folder of the one a normal start
/// gets (`wanted`) that it lacks — a start by the updater can keep the
/// system's folders and lose others (PowerShell 7's, the user's), so the
/// whole of it is checked, not only `system32`. A PATH that lost the system
/// (or kept it unexpanded) takes the wanted one first.
pub fn merge_path(current: Option<&str>, wanted: &str) -> String {
    let split = |p: &str| -> Vec<String> { p.split(PATH_SEP).map(str::trim).filter(|e| !e.is_empty()).map(str::to_string).collect() };
    let (first, then) = match current.filter(|c| !c.trim().is_empty()) {
        None => return split(wanted).join(&PATH_SEP.to_string()),
        Some(c) if path_lost_system(c) => (split(wanted), split(c).into_iter().filter(|e| !e.contains('%')).collect()),
        Some(c) => (split(c), split(wanted)),
    };
    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::new();
    for e in first.into_iter().chain(then) {
        if seen.insert(path_key(&e)) {
            out.push(e);
        }
    }
    out.join(&PATH_SEP.to_string())
}

/// The PATH has lost the system's own folders (or kept them unexpanded).
fn path_lost_system(path: &str) -> bool {
    if cfg!(windows) {
        let lower = path.to_ascii_lowercase();
        !lower.contains("\\system32") || lower.contains("%systemroot%")
    } else {
        !path.split(':').any(|p| p == "/usr/bin" || p == "/bin")
    }
}

/// `%NAME%` replaced by its value in `vars` (then the process's), as Windows
/// expands a REG_EXPAND_SZ value; an unknown name is left as it is.
pub fn expand_percent(value: &str, vars: &dyn Fn(&str) -> Option<String>) -> String {
    let mut out = String::new();
    let mut rest = value;
    while let Some(start) = rest.find('%') {
        out.push_str(&rest[..start]);
        let after = &rest[start + 1..];
        match after.find('%') {
            Some(end) if end > 0 && !after[..end].contains(';') => {
                let name = &after[..end];
                match vars(name) {
                    Some(v) => out.push_str(&v),
                    None => {
                        out.push('%');
                        out.push_str(name);
                        out.push('%');
                    }
                }
                rest = &after[end + 1..];
            }
            _ => {
                out.push('%');
                rest = after;
            }
        }
    }
    out.push_str(rest);
    out
}

/// Windows: what a logged-in user's processes get — the machine's
/// variables, the session's (`USERPROFILE`, `APPDATA`…), the user's, and
/// PATH as the machine's then the user's, expanded.
#[cfg(windows)]
fn wanted_env() -> Vec<(String, String)> {
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
    use winreg::RegKey;

    let read_all = |root: &RegKey, path: &str| -> Vec<(String, String)> {
        let Ok(key) = root.open_subkey(path) else {
            return Vec::new();
        };
        key.enum_values()
            .filter_map(|v| v.ok())
            .filter_map(|(name, _)| key.get_value::<String, _>(&name).ok().map(|value| (name, value)))
            .collect()
    };
    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);

    let mut raw: Vec<(String, String)> = Vec::new();
    if let Ok(nt) = hklm.open_subkey("SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion") {
        if let Ok(root) = nt.get_value::<String, _>("SystemRoot") {
            raw.push(("SystemRoot".into(), root.clone()));
            raw.push(("windir".into(), root));
        }
    }
    let machine = read_all(&hklm, "SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment");
    let session = read_all(&hkcu, "Volatile Environment");
    let user = read_all(&hkcu, "Environment");
    let is = |a: &str, b: &str| a.eq_ignore_ascii_case(b);
    // The machine's USERNAME is SYSTEM's: never yours.
    raw.extend(machine.iter().filter(|(k, _)| !is(k, "Path") && !is(k, "USERNAME")).cloned());
    raw.extend(session.iter().cloned());
    raw.extend(user.iter().filter(|(k, _)| !is(k, "Path")).cloned());
    let path = [machine.iter(), user.iter()]
        .into_iter()
        .flatten()
        .filter(|(k, _)| is(k, "Path"))
        .map(|(_, v)| v.trim_end_matches(';').to_string())
        .filter(|v| !v.is_empty())
        .collect::<Vec<_>>()
        .join(";");
    if !path.is_empty() {
        raw.push(("PATH".into(), path));
    }

    // Expanded with the process's variables, then these ones.
    let lookup = |name: &str| -> Option<String> {
        std::env::var(name).ok().filter(|v| !v.is_empty()).or_else(|| {
            raw.iter()
                .rev()
                .find(|(k, _)| k.eq_ignore_ascii_case(name))
                .map(|(_, v)| v.clone())
        })
    };
    let expanded: Vec<(String, String)> = raw
        .iter()
        .map(|(k, v)| {
            // Twice: a value may point at one that points further.
            let once = expand_percent(v, &lookup);
            (k.clone(), expand_percent(&once, &lookup))
        })
        .collect();
    // One per name, the last one winning (the user's over the machine's).
    let mut out: Vec<(String, String)> = Vec::new();
    for (k, v) in expanded {
        if let Some(slot) = out.iter_mut().find(|(n, _)| n.eq_ignore_ascii_case(&k)) {
            slot.1 = v;
        } else {
            out.push((k, v));
        }
    }
    out
}

/// Unix: the user's home, name and shell from the user database, and the
/// system's folders on PATH.
#[cfg(unix)]
fn wanted_env() -> Vec<(String, String)> {
    let mut out = Vec::new();
    unsafe {
        let uid = libc::getuid();
        let mut pwd: libc::passwd = std::mem::zeroed();
        let mut buf = vec![0 as libc::c_char; 4096];
        let mut result: *mut libc::passwd = std::ptr::null_mut();
        if libc::getpwuid_r(uid, &mut pwd, buf.as_mut_ptr(), buf.len(), &mut result) == 0 && !result.is_null() {
            let text = |p: *const libc::c_char| {
                if p.is_null() {
                    None
                } else {
                    std::ffi::CStr::from_ptr(p).to_str().ok().map(str::to_string).filter(|s| !s.is_empty())
                }
            };
            if let Some(home) = text(pwd.pw_dir) {
                out.push(("HOME".to_string(), home));
            }
            if let Some(name) = text(pwd.pw_name) {
                out.push(("USER".to_string(), name.clone()));
                out.push(("LOGNAME".to_string(), name));
            }
            if let Some(shell) = text(pwd.pw_shell) {
                out.push(("SHELL".to_string(), shell));
            }
        }
    }
    // The system's folders (added after whatever PATH there is: `merge_path`).
    out.push(("PATH".to_string(), "/usr/bin:/bin:/usr/sbin:/sbin".to_string()));
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn percent_values_expand_like_windows() {
        let vars = |name: &str| match name.to_ascii_lowercase().as_str() {
            "systemroot" => Some("C:\\Windows".to_string()),
            "userprofile" => Some("C:\\Users\\me".to_string()),
            _ => None,
        };
        assert_eq!(
            expand_percent("%SystemRoot%\\system32;%USERPROFILE%\\.bun\\bin;%NOPE%\\x;100%", &vars),
            "C:\\Windows\\system32;C:\\Users\\me\\.bun\\bin;%NOPE%\\x;100%"
        );
    }

    #[test]
    fn a_path_without_the_system_is_repaired() {
        if cfg!(windows) {
            assert!(path_lost_system("%SystemRoot%\\system32;C:\\x"));
            assert!(!path_lost_system("C:\\Windows\\system32;C:\\x"));
        } else {
            assert!(path_lost_system("/opt/homebrew/bin"));
            assert!(!path_lost_system("/opt/homebrew/bin:/usr/bin:/bin"));
        }
    }

    #[cfg(unix)]
    #[test]
    fn unix_knows_home_and_the_system_path() {
        let wanted = wanted_env();
        assert!(wanted.iter().any(|(k, v)| k == "HOME" && !v.is_empty()));
        let path = &wanted.iter().find(|(k, _)| k == "PATH").unwrap().1;
        assert_eq!(path, "/usr/bin:/bin:/usr/sbin:/sbin");
    }

    #[cfg(unix)]
    #[test]
    fn a_path_keeps_its_order_and_gains_what_it_lacks() {
        assert_eq!(merge_path(Some("/opt/homebrew/bin:/usr/bin"), "/usr/bin:/bin"), "/opt/homebrew/bin:/usr/bin:/bin");
        // Nothing lacking: unchanged (no repair noted).
        assert_eq!(merge_path(Some("/a:/usr/bin:/bin"), "/usr/bin:/bin"), "/a:/usr/bin:/bin");
        assert_eq!(merge_path(None, "/usr/bin:/bin"), "/usr/bin:/bin");
        // Lost the system: the wanted one first, then what it had.
        assert_eq!(merge_path(Some("/opt/x/bin"), "/usr/bin:/bin"), "/usr/bin:/bin:/opt/x/bin");
    }

    #[cfg(windows)]
    #[test]
    fn a_windows_path_gains_powershell_7_after_an_update() {
        // A start by the updater: system32 still there, PowerShell 7 and the user's folders gone.
        let merged = merge_path(
            Some("C:\\Windows\\system32;C:\\Windows"),
            "C:\\Windows\\System32\\;C:\\Program Files\\PowerShell\\7\\;C:\\Users\\a\\bin",
        );
        assert_eq!(merged, "C:\\Windows\\system32;C:\\Windows;C:\\Program Files\\PowerShell\\7\\;C:\\Users\\a\\bin");
    }
}
