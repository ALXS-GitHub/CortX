//! CortX's cursor companion: a rabbit that follows the pointer, and effects
//! around it (ribbon, sparks, waves, a rubber tail), drawn over the desktop.
//!
//! The pointer itself stays Windows': nothing here moves it, so it is as quick
//! as ever. The elastic effect alone takes its place, only while it is bent:
//! Windows' pointer is hidden for that time and drawn here instead.
//!
//! CortX owns it — installs it, writes its settings, starts and stops it
//! (`src-tauri/src/cursors.rs`) — but it is a program of its own, started
//! with Windows, so that it does not need CortX open.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
#![cfg_attr(not(windows), allow(dead_code))]

mod config;
mod sim;

#[cfg(windows)]
mod gpu;
#[cfg(windows)]
mod tray;
#[cfg(windows)]
mod win;

#[cfg(windows)]
fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let code = match args.first().map(String::as_str) {
        Some("--selftest") => win::selftest(args.get(1).map(String::as_str).unwrap_or(".")),
        Some("--hidetest") => win::hidetest(true),
        Some("--pointer") => win::hidetest(false),
        _ => win::run(),
    };
    std::process::exit(code);
}

#[cfg(not(windows))]
fn main() {
    eprintln!("cortx-cursor draws over the Windows desktop: there is nothing for it to do here.");
}
