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
        let set = if name.eq_ignore_ascii_case("PATH") {
            match current("PATH") {
                None => true,
                Some(path) => path_lost_system(&path),
            }
        } else {
            current(&name).is_none()
        };
        if set && !value.trim().is_empty() {
            std::env::set_var(&name, &value);
            repairs.push(Repair { name, value });
        }
    }
    repairs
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
    // The system's folders, after whatever PATH there is.
    let system = "/usr/bin:/bin:/usr/sbin:/sbin";
    let path = match std::env::var("PATH").ok().filter(|p| !p.trim().is_empty()) {
        Some(p) => format!("{}:{}", p.trim_end_matches(':'), system),
        None => system.to_string(),
    };
    out.push(("PATH".to_string(), path));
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
        assert!(path.ends_with("/usr/bin:/bin:/usr/sbin:/sbin"));
    }
}
