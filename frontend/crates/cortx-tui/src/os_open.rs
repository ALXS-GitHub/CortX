//! Opening things with the system: a folder or a file with its default app,
//! a URL in the browser, an app's executable.
//!
//! What is started is cut from the terminal (no input, its output dropped)
//! — it printed over the TUI's screen — and waited for on a thread of its
//! own, so it does not linger as a zombie until the TUI quits.

use std::process::{Command, Stdio};

fn detach(mut cmd: Command, what: &str) -> Result<(), String> {
    cmd.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    let mut child = cmd.spawn().map_err(|e| format!("Could not open '{what}': {e}"))?;
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

/// Open a path (file or directory) with the OS default handler: the file
/// manager for a folder, the associated app for a file.
pub fn open_path(path: &str) -> Result<(), String> {
    #[cfg(windows)]
    let cmd = {
        use std::os::windows::process::CommandExt;
        let mut c = Command::new("explorer");
        // explorer reads its command line raw: see `explorer_arg`.
        c.raw_arg(cortx_core::terminal::open_path::explorer_arg(path));
        c
    };
    #[cfg(target_os = "macos")]
    let cmd = {
        let mut c = Command::new("open");
        c.arg(path);
        c
    };
    #[cfg(not(any(windows, target_os = "macos")))]
    let cmd = {
        let mut c = Command::new("xdg-open");
        c.arg(path);
        c
    };
    detach(cmd, path)
}

/// Open a URL in the default browser.
pub fn open_url(url: &str) -> Result<(), String> {
    #[cfg(windows)]
    let cmd = {
        // `start` through cmd would read `&` in a query string as a command
        // separator; rundll32 takes the URL as it is.
        let mut c = Command::new("rundll32");
        c.args(["url.dll,FileProtocolHandler", url]);
        c
    };
    #[cfg(not(windows))]
    return open_path(url);
    #[cfg(windows)]
    detach(cmd, url)
}

/// Open a folder in VS Code (`code`), else in the file manager.
pub fn open_in_editor(path: &str) -> Result<(), String> {
    let mut cmd = Command::new(if cfg!(windows) { "code.cmd" } else { "code" });
    cmd.arg(path);
    detach(cmd, path).or_else(|_| open_path(path))
}

/// Launch an executable, detached. macOS `.app` bundles go through
/// `open -n -a`; extra arguments are forwarded.
pub fn launch_executable(exe: &str, args: &[String]) -> Result<(), String> {
    #[cfg(windows)]
    let cmd = {
        let mut c = Command::new(exe);
        c.args(args);
        c
    };
    #[cfg(target_os = "macos")]
    let cmd = if exe.ends_with(".app") || exe.contains(".app/") {
        let mut c = Command::new("open");
        c.args(["-n", "-a", exe]);
        if !args.is_empty() {
            c.arg("--args").args(args);
        }
        c
    } else {
        let mut c = Command::new(exe);
        c.args(args);
        c
    };
    #[cfg(not(any(windows, target_os = "macos")))]
    let cmd = {
        let mut c = Command::new(exe);
        c.args(args);
        c
    };
    detach(cmd, exe)
}
