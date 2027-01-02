mod agent_files;
mod agent_gui;
mod agent_git;
mod archives;
mod commands;
mod cursors;
mod ear;
mod ffmpeg_manager;
mod keep_awake;
mod screen_tools;
mod speech;
mod models;
mod orchestrator;
mod pdf_compress;
mod process_manager;
mod storage;
mod tauri_emitter;
mod theme_video;
mod voice;
mod voice_download;
mod voice_audiocpp;
mod voice_kroko;
mod voice_local;
mod voice_cleanup;

use commands::AppState;
use cortx_core::agents::{terminal_link::TerminalAgent, watcher as agent_watcher, AgentIndex};
use cortx_core::file_watcher;
use cortx_core::runtime_state::RuntimeStore;
use process_manager::ProcessManager;
use storage::Storage;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Listener, Manager};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};
use tauri_plugin_window_state::{AppHandleExt, StateFlags, WindowExt};

pub const DEFAULT_GLOBAL_HOTKEY: &str = "CmdOrCtrl+Shift+Space";

/// What is remembered of every window between launches: its size, where it
/// was, and whether it was maximized. Visibility is left out on purpose —
/// which windows come up is decided by the tray, `cortx terminal` and
/// `windowOpen`, not by how the last session ended.
pub fn window_state_flags() -> StateFlags {
    StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED
}

/// Write every window's size and position to disk now. The plugin only does
/// it on `RunEvent::Exit`, which a relaunch after an update, a killed dev
/// build or a crash never reach.
pub fn save_window_state(app: &AppHandle) {
    if let Err(e) = app.save_window_state(window_state_flags()) {
        log::warn!("Window size and position not saved: {}", e);
    }
}

/// Show / unminimize / focus the main window. No-op if it's missing.
fn show_main_window(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

/// The last `terminal-agents` payload sent, so the event only fires when
/// something actually changed.
fn last_terminal_agents() -> &'static std::sync::Mutex<Vec<TerminalAgent>> {
    static LAST: std::sync::OnceLock<std::sync::Mutex<Vec<TerminalAgent>>> = std::sync::OnceLock::new();
    LAST.get_or_init(|| std::sync::Mutex::new(Vec::new()))
}

/// Recompute which terminal runs which agent and broadcast it, but only when
/// the answer changed — the payload lands in both windows and feeds the tab
/// titles, so a needless event is a needless re-render everywhere. Called by
/// the poll, the agent watcher, and the GUI-mode agents as their turn moves.
pub fn refresh_terminal_agents(app: &AppHandle) {
    let Some(state) = app.try_state::<AppState>() else {
        return;
    };
    let current = commands::compute_terminal_agents(&state);
    // Settings › Agents › Keep the computer awake: a turn in progress that is
    // not stopped on you, or sub-agents still at work after it.
    let working = current.iter().any(|a| {
        (a.state == cortx_core::agents::AgentState::Running && a.needs_input.is_none()) || a.details.background_work
    }) || agent_gui::agents_work_in_background();
    keep_awake::set_working(working);
    let Ok(mut previous) = last_terminal_agents().lock() else {
        return;
    };
    if *previous == current {
        return;
    }
    *previous = current.clone();
    drop(previous);
    orchestrator::on_agents(app, &current);
    let _ = app.emit("terminal-agents", current);
}

/// Label of the dedicated Terminal window (DEV-13 P1).
pub const TERMINAL_WINDOW_LABEL: &str = "terminal";

/// Open the Terminal window, or focus it if it already exists. The window
/// loads the same bundle as the main one with `?window=terminal` so the
/// frontend picks the terminal root. A project scope travels in the URL on
/// creation, or as the `terminal-scope` event when the window is already up.
pub fn open_terminal_window(app: &AppHandle, project_id: Option<&str>, launch: Option<&str>) -> Result<(), String> {
    open_terminal_window_labelled(app, TERMINAL_WINDOW_LABEL, project_id, launch, None)?;
    // "Open the Terminal" brings every Terminal window holding a tab back up,
    // not only the first one. The first window does the opening (see
    // `REVEAL_SIBLINGS_EVENT` in `terminalWindows.ts`); a window created just
    // now is not listening yet and does it on boot.
    let _ = app.emit_to(TERMINAL_WINDOW_LABEL, "terminal-reveal-siblings", ());
    Ok(())
}

/// Is this a Terminal window? The first one keeps the bare label; a window a
/// tab was detached into is `terminal-2`, `terminal-3`… (ticket #20).
pub fn is_terminal_window_label(label: &str) -> bool {
    label == TERMINAL_WINDOW_LABEL || label.starts_with("terminal-")
}

/// A Terminal window a tab was detached into (`terminal-2`…), not the first.
pub fn is_detached_terminal_window_label(label: &str) -> bool {
    label != TERMINAL_WINDOW_LABEL && is_terminal_window_label(label)
}

/// What the X does when the app is not quitting: hide the window, which keeps
/// its webview and its shells. The tray icon keeps the app alive and the
/// hotkey active; services stay running.
pub fn hide_window(app: &AppHandle, window: &tauri::Window) {
    // Before hiding: a hidden window is where the next launch starts from if
    // this process never exits cleanly.
    save_window_state(app);
    let _ = window.hide();
    // `windowOpen` says "reopen a Terminal window next time", so it may only
    // be cleared once the *last* one is gone — a tab detached into
    // `terminal-2` still counts.
    if is_terminal_window_label(window.label()) {
        let still_open = app.webview_windows().iter().any(|(l, w)| {
            l != window.label() && is_terminal_window_label(l) && w.is_visible().unwrap_or(false)
        });
        if !still_open {
            set_terminal_window_open(app, false);
        }
    }
}

/// Open, or focus, one Terminal window. `position` (logical screen pixels)
/// places a brand-new window where a dragged tab was dropped.
pub fn open_terminal_window_labelled(
    app: &AppHandle,
    label: &str,
    project_id: Option<&str>,
    launch: Option<&str>,
    position: Option<(f64, f64)>,
) -> Result<(), String> {
    if !is_terminal_window_label(label) {
        return Err(format!("Not a Terminal window label: {}", label));
    }
    // Remembered in the layout document so the next start reopens the window.
    set_terminal_window_open(app, true);
    if let Some(w) = app.get_webview_window(label) {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
        if let Some(pid) = project_id {
            let _ = app.emit("terminal-scope", pid.to_string());
        }
        if let Some(name) = launch {
            let _ = app.emit("terminal-launch", name.to_string());
        }
        return Ok(());
    }
    // The frontend picks its root from the window label; the requested scope
    // and launch configuration are parked in AppState and fetched by
    // `take_terminal_window_scope` / `take_terminal_window_launch` on boot (a
    // query string on the App URL does not survive the dev server).
    if let Some(state) = app.try_state::<AppState>() {
        *state.terminal_window_scope.lock().unwrap() = project_id.map(|s| s.to_string());
        *state.terminal_window_launch.lock().unwrap() = launch.map(|s| s.to_string());
    }
    // "CortX Terminal" for the first, "CortX Terminal 2" for a detached one.
    let title = if label == TERMINAL_WINDOW_LABEL {
        "CortX Terminal".to_string()
    } else {
        format!("CortX Terminal {}", label.trim_start_matches("terminal-"))
    };
    let builder = tauri::WebviewWindowBuilder::new(app, label, tauri::WebviewUrl::App("index.html".into()))
        .title(title)
        .inner_size(1180.0, 760.0)
        .min_inner_size(720.0, 460.0)
        .resizable(true)
        // Transparent at the OS level so the window opacity and the acrylic /
        // mica effects work without recreating the window. The frontend paints
        // an opaque background whenever the opacity is 100 (and falls back to
        // an opaque surface colour if the theme is still loading), so this can
        // never leave the window see-through by accident.
        .transparent(true)
        .visible(false);
    #[cfg(target_os = "macos")]
    let builder = builder
        .title_bar_style(tauri::TitleBarStyle::Overlay)
        .hidden_title(true);
    #[cfg(not(target_os = "macos"))]
    let builder = builder.decorations(false);
    let builder = match position {
        Some((x, y)) => builder.position(x, y),
        None => builder,
    };
    let window = builder.build().map_err(|e| e.to_string())?;
    // The window-state plugin put back the size and position this label had
    // last time. A tab dropped somewhere asked for *that* spot, so it wins.
    if let Some((x, y)) = position {
        let _ = window.set_position(tauri::LogicalPosition::new(x, y));
    }
    // Backdrop effect + opacity from the settings, before the first paint.
    if let Some(state) = app.try_state::<AppState>() {
        let terminal = state.storage.get_settings().terminal;
        let dark = !matches!(state.storage.get_settings().appearance.theme, cortx_core::models::Theme::Light);
        if let Err(e) = commands::apply_terminal_window_effect(
            &window,
            terminal.window_effect,
            terminal.window_opacity,
            None,
            dark,
        ) {
            log::warn!("Terminal window effect not applied: {}", e);
        }
    }
    let _ = window.show();
    let _ = window.set_focus();
    Ok(())
}

/// Record whether the Terminal window is up in the shared layout document
/// (`windowOpen`), and tell the webviews. Session restore reopens the window
/// when it was open at the last quit.
pub fn set_terminal_window_open(app: &AppHandle, open: bool) {
    if let Some(state) = app.try_state::<AppState>() {
        let current = state
            .terminal_layout
            .get()
            .layout
            .get("windowOpen")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        if current == open {
            return;
        }
        let doc = state.terminal_layout.patch("windowOpen", serde_json::Value::Bool(open));
        let _ = app.emit(
            "terminal-layout",
            serde_json::json!({ "revision": doc.revision, "layout": doc.layout, "source": "backend" }),
        );
    }
}

fn arg_value(args: &[String], flag: &str) -> Option<String> {
    args.iter().position(|a| a == flag).and_then(|i| args.get(i + 1)).cloned()
}

/// `cortx service start` / `stop` while the app runs: the service runs here,
/// in its terminal, as from its Start button — not apart, in a console of
/// its own. The CLI reads the outcome from the runtime store.
fn handle_service_args(app: &AppHandle, args: &[String]) -> bool {
    let state = app.state::<AppState>();
    if let Some(id) = arg_value(args, "--service-start") {
        let result = commands::start_integrated_service(
            app.clone(),
            state,
            id.clone(),
            arg_value(args, "--mode"),
            arg_value(args, "--arg-preset"),
        );
        if let Err(e) = result {
            log::error!("Could not start service {} for the CLI: {}", id, e);
            cortx_core::runtime_state::record_cli_failure(app_runtime_dir(app).as_path(), &id, &e);
        }
        return true;
    }
    if let Some(id) = arg_value(args, "--service-stop") {
        if let Err(e) = commands::stop_integrated_service(app.clone(), state, id.clone()) {
            log::error!("Could not stop service {} for the CLI: {}", id, e);
        }
        return true;
    }
    false
}

fn app_runtime_dir(app: &AppHandle) -> std::path::PathBuf {
    app.state::<AppState>().process_manager.runtime_store().dir().to_path_buf()
}

/// `cortx-app --terminal [--project <id>] [--layout <name>]` — from a second
/// launch (forwarded by the single-instance plugin) or the first one.
fn handle_cli_args(app: &AppHandle, args: &[String]) {
    if handle_service_args(app, args) {
        return;
    }
    let wants_terminal = args.iter().any(|a| a == "--terminal");
    let project = arg_value(args, "--project");
    let launch = arg_value(args, "--layout");
    if wants_terminal {
        if let Err(e) = open_terminal_window(app, project.as_deref(), launch.as_deref()) {
            log::error!("Could not open the terminal window: {}", e);
        }
    } else {
        show_main_window(app);
    }
}

/// How long the quit path waits for the main window to answer the "these
/// commands are still running" prompt. On timeout the quit goes through: a
/// broken or missing webview must never be able to lock the app open.
const CONFIRM_QUIT_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(120);

/// Ask the main window to confirm a quit that is about to kill running
/// terminals (DEV-13, ticket "services actifs terminal"). Returns whether the
/// quit should go ahead.
///
/// The prompt itself lives in the frontend (design system, and it is the side
/// that knows the `confirmCloseRunning` setting — when it is off the webview
/// answers `true` straight away). Nothing running = nothing to ask.
fn confirm_quit_with_running_terminals(app: &AppHandle, state: &AppState) -> bool {
    let mut running = state.process_manager.running_terminals();
    // A pane in GUI mode runs its agent outside the shell (CORT-62): its
    // shell is idle, but the quit kills a Claude Code session all the same.
    for gui in agent_gui::running_terminals() {
        running.retain(|r| r.terminal_id != gui.terminal_id);
        running.push(gui);
    }
    if running.is_empty() {
        return true;
    }
    let Some(main) = app.get_webview_window("main") else {
        // No main window to ask (e.g. `cortx terminal` cold start): don't
        // block the quit on a prompt nobody can see.
        return true;
    };
    let _ = main.show();
    let _ = main.unminimize();
    let _ = main.set_focus();

    let (tx, rx) = std::sync::mpsc::channel::<bool>();
    // Registered before the request so an instant answer can't be missed.
    let handler = app.listen_any("app-quit-decision", move |event| {
        let _ = tx.send(event.payload().trim() != "false");
    });
    let _ = app.emit_to("main", "app-quit-confirm", &running);
    let decision = rx.recv_timeout(CONFIRM_QUIT_TIMEOUT).unwrap_or(true);
    app.unlisten(handler);
    decision
}

/// Toggle the main window's visibility. Used by left-clicks on the tray icon.
fn toggle_main_window(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        match w.is_visible() {
            Ok(true) => {
                let _ = w.hide();
            }
            _ => {
                let _ = w.show();
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }
    }
}

/// Trigger the real quit flow: set the `quitting` flag and close the window.
/// The on_window_event handler observes the flag and runs the cleanup path.
fn trigger_quit(app: &AppHandle) {
    if let Some(state) = app.try_state::<AppState>() {
        state.quitting.store(true, Ordering::SeqCst);
    }
    if let Some(w) = app.get_webview_window("main") {
        // Surface the window so the ClosingModal is visible during cleanup.
        let _ = w.show();
        let _ = w.set_focus();
        let _ = w.close();
    } else {
        // No window left — there's nothing for CloseRequested to fire on,
        // so just exit the app directly.
        app.exit(0);
    }
}

/// (Re-)register the global shortcuts: the palette's `combo` (empty / blank
/// turns it off) and the screen tools' from the settings. A screen tool's
/// shortcut that cannot be registered (taken by another app) is logged and
/// reported by `screen_tool_hotkeys`; only the palette's failure is an error
/// here, as before.
pub fn register_hotkey(app: &AppHandle, combo: &str) -> Result<(), String> {
    // Always clear before registering — keeps state consistent across calls.
    let _ = app.global_shortcut().unregister_all();
    screen_tools::hotkey_map().lock().unwrap().clear();
    let mut result = Ok(());
    let trimmed = combo.trim();
    if !trimmed.is_empty() {
        result = trimmed
            .parse::<Shortcut>()
            .map_err(|e| format!("Invalid hotkey '{}': {}", trimmed, e))
            .and_then(|shortcut| app.global_shortcut().register(shortcut).map_err(|e| e.to_string()));
    }
    let mut status = Vec::new();
    if let Some(state) = app.try_state::<AppState>() {
        for (tool, combo) in screen_tools::hotkeys(&state.storage.get_settings().screen_tools) {
            let combo = combo.trim().to_string();
            if combo.is_empty() {
                status.push(screen_tools::HotkeyStatus { tool, combo, error: None });
                continue;
            }
            let outcome = combo
                .parse::<Shortcut>()
                .map_err(|e| e.to_string())
                .and_then(|shortcut| {
                    app.global_shortcut().register(shortcut).map_err(|e| e.to_string())?;
                    screen_tools::hotkey_map().lock().unwrap().insert(shortcut.id(), tool);
                    Ok(())
                });
            if let Err(e) = &outcome {
                log::warn!("Screen tool shortcut '{}' not registered: {}", combo, e);
            }
            status.push(screen_tools::HotkeyStatus { tool, combo, error: outcome.err() });
        }
        ear::register_hotkey(app, &state.storage.get_settings().orchestrator, ear::wanted(app));
    }
    *screen_tools::hotkey_status().lock().unwrap() = status;
    result
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
/// What `env_repair` had to fill in at start (logged once the log is up).
static ENV_REPAIRS: std::sync::OnceLock<Vec<cortx_core::env_repair::Repair>> = std::sync::OnceLock::new();

/// The tray menu in the app's language (the frontend sends its texts when
/// the language is known or changes): Show CortX, Open Command Palette, Quit.
#[tauri::command]
fn set_tray_labels(app: tauri::AppHandle, show: String, palette: String, quit: String) -> Result<(), String> {
    let Some(tray) = app.tray_by_id("main-tray") else {
        return Ok(());
    };
    let build = || -> tauri::Result<Menu<tauri::Wry>> {
        let show_item = MenuItem::with_id(&app, "tray-show", &show, true, None::<&str>)?;
        let palette_item = MenuItem::with_id(&app, "tray-palette", &palette, true, None::<&str>)?;
        let sep = PredefinedMenuItem::separator(&app)?;
        let quit_item = MenuItem::with_id(&app, "tray-quit", &quit, true, None::<&str>)?;
        Menu::with_items(&app, &[&show_item, &palette_item, &sep, &quit_item])
    };
    let menu = build().map_err(|e| e.to_string())?;
    tray.set_menu(Some(menu)).map_err(|e| e.to_string())
}

pub fn run() {
    // First, before any thread: an app started by its updater (after an
    // update) can lack variables a normal start has, and its terminals then
    // found no command (`env_repair`).
    let _ = ENV_REPAIRS.set(cortx_core::env_repair::repair_process_env());
    // Initialize storage
    let storage = Storage::new().expect("Failed to initialize storage");
    // What the start had to repair, kept for a look later
    // (`runtime/start-environment.txt`): empty after a normal start.
    {
        let repairs = ENV_REPAIRS.get().map(Vec::as_slice).unwrap_or(&[]);
        let mut text = format!(
            "CortX {} started {}\n",
            env!("CARGO_PKG_VERSION"),
            chrono::Local::now().format("%Y-%m-%d %H:%M:%S")
        );
        if repairs.is_empty() {
            text.push_str("Nothing was missing from the environment.\n");
        } else {
            text.push_str("Missing from the environment, filled in:\n");
            for r in repairs {
                text.push_str(&format!("  {}={}\n", r.name, r.value));
            }
        }
        let dir = storage.app_dir().join("runtime");
        let _ = std::fs::create_dir_all(&dir);
        let _ = std::fs::write(dir.join("start-environment.txt"), text);
    }
    let runtime_store = Arc::new(
        RuntimeStore::new(storage.app_dir()).expect("Failed to initialize runtime store"),
    );
    let process_manager = ProcessManager::new(runtime_store);
    // Agents section (DEV-11): index of Claude Code / Codex sessions. The
    // first scan runs in a background thread from `setup` so the UI never waits.
    keep_awake::set_mode(storage.get_settings().agents.keep_awake);
    let agent_index = Arc::new(AgentIndex::new(
        storage.get_settings().agents,
        &storage.app_dir().join("runtime"),
    ));

    // Icon pictures no project, script, tool or app uses any more (a form
    // closed without saving, an icon replaced).
    commands::prune_icons(&storage);
    let terminal_dir = storage.terminal_dir();
    let app_state = AppState {
        storage: Arc::new(storage),
        process_manager: Arc::new(process_manager),
        agents: agent_index,
        quitting: Arc::new(AtomicBool::new(false)),
        // Persisted under data/terminal/sessions.json (synced by the git backup).
        terminal_layout: Arc::new(cortx_core::terminal::LayoutStore::new(Some(
            terminal_dir.join("sessions.json"),
        ))),
        terminal_window_scope: std::sync::Mutex::new(None),
        terminal_window_launch: std::sync::Mutex::new(None),
        launch_configs: Arc::new(cortx_core::terminal::LaunchStore::new(&terminal_dir)),
    };

    #[allow(unused_mut)]
    let mut builder = tauri::Builder::default();

    // Must be registered first: a second `cortx-app` launch (e.g. `cortx
    // terminal`) hands its args to the running instance and exits. Release
    // only — the lock is keyed on the app identifier, so a dev build would
    // otherwise forward to (or be swallowed by) the installed CortX.
    #[cfg(not(debug_assertions))]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            handle_cli_args(app, &args);
        }));
    }

    #[allow(unused_mut)]
    let mut builder = builder
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(window_state_flags())
                // Restored by hand in `setup`, once its decorations are gone:
                // restoring the inner size of the still-decorated window and
                // then dropping the title bar would grow it by that bar on
                // every launch.
                .skip_initial_state("main")
                // Placed on the monitor under the cursor each time.
                .with_denylist(&[screen_tools::OVERLAY_LABEL, ear::BUBBLE])
                .build(),
        )
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    use tauri_plugin_global_shortcut::ShortcutState;
                    if ear::is_hotkey(shortcut.id()) {
                        ear::key(event.state == ShortcutState::Pressed);
                        return;
                    }
                    if event.state != ShortcutState::Pressed {
                        return;
                    }
                    let tool = screen_tools::hotkey_map().lock().unwrap().get(&shortcut.id()).copied();
                    if let Some(tool) = tool {
                        // Off the main loop: the overlay hides, waits and
                        // captures before it shows again.
                        let app = app.clone();
                        std::thread::spawn(move || {
                            if let Err(e) = screen_tools::open(&app, tool) {
                                log::warn!("Screen tool not opened: {}", e);
                            }
                        });
                        return;
                    }
                    {
                        if let Some(win) = app.get_webview_window("main") {
                            screen_tools::note_palette_summoned(&win);
                            let _ = win.show();
                            let _ = win.unminimize();
                            let _ = win.set_focus();
                        }
                        let _ = app.emit("open-command-palette", ());
                    }
                })
                .build(),
        );

    // Only initialize updater in release builds
    #[cfg(not(debug_assertions))]
    {
        builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    }

    builder
        .setup(|app| {
            // Local dictation: the model leaves memory once idle long enough.
            voice_local::spawn_idle_unloader(app.handle().clone());
            // What the app runs takes your shell's environment (CORT-61).
            cortx_core::process_manager::use_shell_env_for_runs(true);
            voice_local::migrate_settings(app.handle());
            cursors::refresh_companion();
            // The agent views' sessions left from last time, for `/resume` in the terminal.
            agent_gui::release_gui_sessions(app.handle());
            // Read the user's shell environment (their `~/.zshrc` included)
            // now, off the main thread, so the first agent view started
            // does not wait for it.
            std::thread::spawn(|| {
                let _ = cortx_core::command_builder::user_shell_env();
            });
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }

            // Window chrome is platform-specific and can't be expressed in
            // tauri.conf.json directly. The config sets:
            //   - decorations: true        (required for macOS Overlay style)
            //   - titleBarStyle: Overlay   (hides macOS title bar but keeps traffic lights)
            //   - visible: false           (we show after fixing Win/Linux below)
            // On Windows/Linux we don't want native chrome at all because we
            // ship a custom TitleBar component, so we drop decorations here
            // before showing the window.
            // `cortx service start` hands its service to this app from now
            // on (release only: a dev build gets no forwarded launch).
            #[cfg(not(debug_assertions))]
            {
                if let Err(e) = cortx_core::runtime_state::record_app_instance(&app_runtime_dir(app.handle())) {
                    log::warn!("Could not note the app instance for the CLI: {}", e);
                }
            }
            let launch_args: Vec<String> = std::env::args().skip(1).collect();
            let terminal_launch = launch_args.iter().any(|a| a == "--terminal");
            if let Some(main) = app.get_webview_window("main") {
                #[cfg(any(target_os = "windows", target_os = "linux"))]
                {
                    let _ = main.set_decorations(false);
                }
                // Maximizing shows the window on Windows, and on a `cortx
                // terminal` cold start the main window has to stay in the tray.
                let flags = if terminal_launch {
                    window_state_flags() - StateFlags::MAXIMIZED
                } else {
                    window_state_flags()
                };
                if let Err(e) = main.restore_state(flags) {
                    log::warn!("Main window size and position not restored: {}", e);
                }
                // `cortx terminal` on a cold start: only the Terminal window
                // comes up; the main window waits in the tray.
                if !terminal_launch {
                    let _ = main.show();
                }
            }
            if terminal_launch {
                handle_cli_args(app.handle(), &launch_args);
            }

            // Start file watcher for cross-process data sync
            let app_handle = app.handle().clone();
            let state: tauri::State<AppState> = app.state();
            let storage_ref = state.storage.clone();
            let watch_dir = storage_ref.app_dir().to_path_buf();

            let watcher_handle = file_watcher::start_watching(watch_dir, move |_changed| {
                if storage_ref.is_watcher_suppressed() {
                    return;
                }
                if let Err(e) = storage_ref.reload_all() {
                    log::error!("File watcher reload failed: {}", e);
                    return;
                }
                let _ = app_handle.emit("data-changed", ());
            })?;

            // Keep watcher alive for the lifetime of the app
            app.manage(watcher_handle);

            // Alias shims are only rewritten when an alias changes, so the ones
            // an older CortX wrote would stay as they were — `.cmd` scripts that
            // cut multi-line arguments — until someone edited each alias. One
            // sync per launch brings them to what this build writes; it skips
            // a launcher that is already up to date.
            let shim_storage = state.storage.clone();
            std::thread::spawn(move || {
                if let Err(e) = shim_storage.sync_all_shims() {
                    log::warn!("Alias shims not re-synced at startup: {}", e);
                }
            });

            // Terminal themes: a `.yaml` (or a wallpaper) dropped into
            // `data/terminal/themes/` shows up in the picker of every window
            // without a restart. `ThemeStore::list()` first, so the folder the
            // watcher needs exists and the bundled themes are materialised.
            let theme_store = cortx_core::terminal::ThemeStore::new(&state.storage.terminal_dir());
            theme_store.list();
            let themes_app = app.handle().clone();
            match cortx_core::terminal::themes::watch(theme_store.dir().to_path_buf(), move |keys| {
                let _ = themes_app.emit("terminal-themes-changed", commands::terminal_themes_changed(keys));
            }) {
                Ok(handle) => {
                    app.manage(handle);
                }
                Err(e) => log::warn!("Terminal theme watcher could not start: {}", e),
            }

            // Agents section: watch the provider roots (transcripts, live
            // registry, Codex sqlite) and refresh incrementally.
            let agents = state.agents.clone();
            let agents_app = app.handle().clone();
            match agent_watcher::start_agent_watching(agents.watch_roots(), move |changed| {
                if agents.refresh_paths(&changed) {
                    let _ = agents_app.emit("agent-sessions-changed", ());
                    // The Claude live registry is rewritten on every
                    // busy/idle flip: react to it right away instead of
                    // waiting for the next poll.
                    refresh_terminal_agents(&agents_app);
                }
            }) {
                Ok(handle) => {
                    app.manage(handle);
                }
                Err(e) => log::warn!("Agent watcher could not start: {}", e),
            }

            // First full scan in the background (cheap when the index cache
            // is warm; a few seconds on a cold cache with GBs of transcripts).
            let agents = state.agents.clone();
            let agents_app = app.handle().clone();
            std::thread::Builder::new()
                .name("cortx-agents-scan".into())
                .spawn(move || {
                    agents.refresh_all();
                    let _ = agents_app.emit("agent-sessions-changed", ());
                })
                .ok();

            // Agent detection needs the OS process table, which no watcher
            // reports: poll it, cheaply, and only while terminals exist.
            let ta_app = app.handle().clone();
            std::thread::Builder::new()
                .name("cortx-terminal-agents".into())
                .spawn(move || loop {
                    // 3 s: a permission prompt is only recognised by the
                    // agent going quiet, so this poll is what notices it.
                    std::thread::sleep(std::time::Duration::from_secs(3));
                    refresh_terminal_agents(&ta_app);
                })
                .ok();

            // Session restore: refresh the scrollback snapshots every minute
            // so a crash loses at most that much (quit saves them too).
            let snap_state_app = app.handle().clone();
            std::thread::Builder::new()
                .name("cortx-terminal-snapshots".into())
                .spawn(move || loop {
                    std::thread::sleep(std::time::Duration::from_secs(60));
                    let Some(state) = snap_state_app.try_state::<AppState>() else {
                        continue;
                    };
                    let tcfg = state.storage.get_settings().terminal;
                    if !tcfg.restore_scrollback {
                        continue;
                    }
                    cortx_core::terminal::snapshot::save_all(
                        state.process_manager.terminal_hub(),
                        &state.storage.app_dir().join("runtime"),
                        None,
                        tcfg.restore_scrollback_lines as usize,
                    );
                })
                .ok();

            // Register the global hotkey from persisted settings (or default).
            let combo = state
                .storage
                .get_settings()
                .global_hotkey
                .unwrap_or_else(|| DEFAULT_GLOBAL_HOTKEY.to_string());
            if let Err(e) = register_hotkey(app.handle(), &combo) {
                log::warn!("Could not register global hotkey '{}': {}", combo, e);
            }

            // The orchestrator, when it is on.
            let orch = app.handle().clone();
            std::thread::spawn(move || orchestrator::apply(&orch));

            // System tray icon — keeps the app alive after the window is
            // hidden via X, and provides Show / Open Palette / Quit actions.
            let show_item = MenuItem::with_id(app, "tray-show", "Show CortX", true, None::<&str>)?;
            let palette_item =
                MenuItem::with_id(app, "tray-palette", "Open Command Palette", true, None::<&str>)?;
            let sep = PredefinedMenuItem::separator(app)?;
            let quit_item = MenuItem::with_id(app, "tray-quit", "Quit CortX", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &palette_item, &sep, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::with_id("main-tray")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .tooltip("CortX")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "tray-show" => show_main_window(app),
                    "tray-palette" => {
                        if let Some(win) = app.get_webview_window("main") {
                            screen_tools::note_palette_summoned(&win);
                        }
                        show_main_window(app);
                        let _ = app.emit("open-command-palette", ());
                    }
                    "tray-quit" => trigger_quit(app),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button,
                        button_state,
                        ..
                    } = event
                    {
                        if button == MouseButton::Left && button_state == MouseButtonState::Up {
                            toggle_main_window(tray.app_handle());
                        }
                    }
                });

            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }
            let _tray = tray_builder.build(app)?;

            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::Destroyed = event {
                ear::window_gone(window.app_handle(), window.label());
            }
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let app_handle = window.app_handle().clone();
                // Alt+F4 over a screen tool: it only hides, as Esc does.
                if window.label() == screen_tools::OVERLAY_LABEL {
                    api.prevent_close();
                    screen_tools::close(&app_handle);
                    return;
                }
                if window.label() == ear::BUBBLE {
                    api.prevent_close();
                    ear::cancel();
                    return;
                }
                let is_quitting = app_handle
                    .try_state::<AppState>()
                    .map(|s| s.quitting.load(Ordering::SeqCst))
                    .unwrap_or(false);

                // Default behaviour: clicking the X (or any close request that
                // didn't go through trigger_quit / quit_app) just hides the
                // window. The tray icon keeps the app alive and the hotkey
                // active. Services stay running.
                if !is_quitting {
                    api.prevent_close();
                    // A detached Terminal window (`terminal-2`…) that is
                    // closed really closes: its own tabs go with it, behind
                    // the usual confirmation when something runs (ticket
                    // #53). That is the webview's call — it knows the tabs
                    // and shows the dialog — so the window stays up here and
                    // the webview, which receives `tauri://close-requested`
                    // too, hides it through `hide_terminal_window` once the
                    // tabs are gone. Only the first one keeps its shells
                    // running behind a plain hide.
                    if is_detached_terminal_window_label(window.label()) {
                        return;
                    }
                    hide_window(&app_handle, window);
                    return;
                }

                // Real quit path — same flow as before: stop_all -> destroy.
                // We additionally call app.exit(0) at the end because the
                // tray icon would otherwise keep the process alive.
                api.prevent_close();
                let window_clone = window.clone();
                std::thread::spawn(move || {
                    if let Some(state) = app_handle.try_state::<AppState>() {
                        // Warp-style guard: never kill a terminal that is in
                        // the middle of something without asking first.
                        if !confirm_quit_with_running_terminals(&app_handle, &state) {
                            log::info!("Quit cancelled - terminals are still running");
                            state.quitting.store(false, Ordering::SeqCst);
                            return;
                        }
                        // Every webview gets `app-closing`: the ClosingModal
                        // shows when processes are running, and each window
                        // stores its restore snapshots — give them a moment.
                        log::info!("Quit requested - notifying frontend of cleanup...");
                        let _ = app_handle.emit("app-closing", state.process_manager.has_running_processes());
                        std::thread::sleep(std::time::Duration::from_millis(600));
                        // Session restore: keep the tail of every scrollback
                        // before the processes go away.
                        let tcfg = state.storage.get_settings().terminal;
                        if tcfg.restore_scrollback {
                            cortx_core::terminal::snapshot::save_all(
                                state.process_manager.terminal_hub(),
                                &state.storage.app_dir().join("runtime"),
                                None,
                                tcfg.restore_scrollback_lines as usize,
                            );
                        }
                        log::info!("Stopping all services...");
                        state.process_manager.stop_all();
                        ear::stop();
                        agent_gui::stop_all();
                        agent_gui::release_gui_sessions(&app_handle);
                        log::info!("All services stopped, closing window...");
                    }
                    // While every window still exists: once they are destroyed
                    // the plugin can no longer ask whether one was maximized.
                    save_window_state(&app_handle);
                    let _ = window_clone.destroy();
                    app_handle.exit(0);
                });
            }
        })
        .manage(app_state)
        .manage(voice_local::VoiceLocal::default())
        .manage(theme_video::ThemeVideoState::default())
        .manage(ffmpeg_manager::FfmpegState::default())
        .invoke_handler(tauri::generate_handler![
            // Utilities › PDF compression (native)
            pdf_compress::pdf_compress,
            // Project commands
            commands::get_all_projects,
            commands::get_project,
            commands::create_project,
            commands::update_project,
            commands::delete_project,
            commands::update_project_last_opened,
            // Service commands
            commands::add_service,
            commands::update_service,
            commands::delete_service,
            commands::reorder_services,
            // Script commands
            commands::add_script,
            commands::update_script,
            commands::delete_script,
            commands::reorder_scripts,
            commands::run_script,
            commands::stop_script,
            commands::is_script_running,
            // Launch commands
            commands::get_launch_command,
            commands::launch_external_terminal,
            commands::start_integrated_service,
            commands::stop_integrated_service,
            commands::is_service_running,
            commands::get_running_services,
            // Integrated terminal (PTY) commands
            commands::get_terminal_capabilities,
            commands::attach_terminal,
            commands::detach_terminal,
            commands::write_terminal,
            commands::resize_terminal,
            commands::clear_terminal_scrollback,
            commands::get_terminal_blocks,
            commands::get_terminal_screen,
            commands::remove_terminal,
            commands::get_terminal_states,
            commands::get_command_history,
            commands::redact_command_history,
            commands::terminal_default_settings,
            commands::suggest_history,
            commands::get_command_spec,
            commands::complete_git_refs,
            commands::complete_npm_scripts,
            commands::complete_paths,
            commands::send_os_notification,
            commands::get_terminal_layout,
            commands::set_terminal_layout,
            commands::open_terminal_window,
            commands::open_terminal_window_labelled,
            commands::terminal_subshell_snippet,
            commands::terminal_shell_note,
            commands::show_main_window,
            commands::take_terminal_window_scope,
            commands::take_terminal_window_launch,
            commands::save_terminal_snapshots,
            commands::store_terminal_snapshot,
            commands::prune_terminal_snapshots,
            commands::list_launch_configs,
            commands::get_launch_config,
            commands::read_launch_config_yaml,
            commands::save_launch_config,
            commands::save_launch_config_yaml,
            commands::delete_launch_config,
            commands::launch_config_to_yaml,
            commands::list_terminal_themes,
            commands::terminal_themes_dir,
            commands::get_terminal_theme,
            commands::import_terminal_theme_file,
            commands::import_terminal_theme_folder,
            commands::delete_terminal_theme,
            commands::save_terminal_theme,
            commands::read_terminal_theme_image,
            theme_video::theme_video_source,
            theme_video::youtube_thumbnail,
            theme_video::theme_video_path,
            // ffmpeg for the Video utility: the system's, or CortX's own copy
            ffmpeg_manager::ffmpeg_status,
            ffmpeg_manager::ffmpeg_download_size,
            ffmpeg_manager::ffmpeg_install,
            ffmpeg_manager::ffmpeg_install_cancel,
            ffmpeg_manager::ffmpeg_remove,
            ffmpeg_manager::ffmpeg_run,
            ffmpeg_manager::ffmpeg_cancel,
            ffmpeg_manager::ffprobe_json,
            ffmpeg_manager::ffmpeg_allow_preview,
            commands::set_terminal_window_effect,
            commands::spawn_shell,
            commands::kill_shell,
            commands::list_shells,
            // Settings commands
            commands::get_settings,
            commands::update_settings,
            commands::set_global_hotkey,
            orchestrator::orchestrator_answer,
            orchestrator::orchestrator_overview,
            orchestrator::orchestrator_apply,
            orchestrator::orchestrator_say,
            orchestrator::voice_held,
            orchestrator::voice_hold,
            speech::speech_models,
            speech::speech_install,
            speech::speech_cancel_install,
            speech::speech_remove,
            speech::speech_make,
            speech::speech_stop,
            speech::speech_warm,
            ear::ear_status,
            ear::ear_install,
            ear::ear_record_word,
            ear::ear_record_speech,
            ear::ear_save_word,
            ear::ear_forget_word,
            ear::ear_watch,
            ear::ear_speaking,
            ear::ear_is_speaking,
            ear::ear_stop_reading,
            ear::ear_shown,
            ear::ear_listen,
            ear::ear_cancel,
            ear::ear_send_now,
            ear::ear_caught,
            ear::ear_failed,
            ear::ear_bubble,
            cursors::cursor_status,
            cursors::cursor_apply,
            cursors::cursor_restore,
            cursors::cursor_remove_import,
            cursors::cursor_companion_config,
            cursors::cursor_companion_configure,
            cursors::cursor_companion_usage,
            screen_tools::open_screen_tool,
            screen_tools::open_screen_tool_from_palette,
            screen_tools::close_screen_tool,
            screen_tools::screen_tool_session,
            screen_tools::screen_tool_frame,
            screen_tools::screen_tool_passthrough,
            screen_tools::screen_tool_copy_png,
            screen_tools::screen_tool_default_folder,
            screen_tools::screen_tool_capture_below,
            screen_tools::screen_tool_notify,
            screen_tools::screen_tool_hotkeys,
            screen_tools::screen_tool_ocr,
            screen_tools::screen_tool_sample,
            screen_tools::screen_tool_set_frozen,
            commands::quit_app,
            // Utility commands
            commands::open_in_explorer,
            commands::open_in_vscode,
            commands::open_in_editor,
            commands::open_terminal_path,
            commands::save_window_state,
            commands::hide_terminal_window,
            commands::reveal_in_file_manager,
            commands::validate_path,
            // Environment file commands
            commands::discover_env_files,
            commands::add_env_file,
            commands::remove_env_file,
            commands::refresh_env_file,
            commands::refresh_all_env_files,
            commands::get_env_files,
            commands::get_env_file_content,
            commands::compare_env_files,
            commands::link_env_to_service,
            // Global script commands
            commands::get_all_global_scripts,
            commands::get_global_script,
            commands::create_global_script,
            commands::update_global_script,
            commands::delete_global_script,
            commands::reorder_global_scripts,
            commands::run_global_script,
            commands::run_global_script_with,
            commands::global_script_run_choices,
            commands::global_script_default_choices,
            commands::preview_global_script_run,
            commands::stop_global_script,
            commands::is_global_script_running,
            // Tag definition commands
            commands::get_all_tag_definitions,
            commands::create_tag_definition,
            commands::update_tag_definition,
            commands::delete_tag_definition,
            // Execution history commands
            commands::get_execution_history,
            commands::clear_execution_history,
            // Scripts config commands
            commands::get_scripts_config,
            commands::update_scripts_config,
            commands::scan_scripts_folder,
            // Help parser commands
            commands::auto_detect_script_params,
            // Import / Export / Backup
            commands::export_scripts_config,
            commands::preview_import,
            commands::import_scripts_config,
            commands::backup_to_git,
            // Tool commands
            commands::get_all_tools,
            commands::get_tool,
            commands::create_tool,
            commands::update_tool,
            commands::delete_tool,
            commands::reorder_tools,
            commands::open_tool_config,
            commands::open_tool_location,
            commands::open_tool_location_vscode,
            commands::open_tool_url,
            // Tool discovery
            commands::scan_installed_tools,
            // Execution history update
            commands::update_execution_record,
            // Alias commands
            commands::get_all_aliases,
            commands::get_alias,
            commands::create_alias,
            commands::update_alias,
            commands::delete_alias,
            commands::reorder_aliases,
            commands::generate_shell_init,
            // Shim commands
            commands::get_shim_status,
            commands::sync_shims,
            commands::install_shim_path,
            // Status definition commands
            commands::get_all_status_definitions,
            commands::create_status_definition,
            commands::update_status_definition,
            commands::delete_status_definition,
            // App commands
            commands::get_all_apps,
            commands::get_app,
            commands::create_app,
            commands::update_app,
            commands::import_icon,
            commands::import_icon_data,
            commands::read_icon,
            commands::icon_candidates,
            commands::delete_app,
            commands::reorder_apps,
            commands::launch_app,
            commands::open_app_config,
            commands::open_app_url,
            // Agents section (DEV-11)
            commands::list_agent_sessions,
            commands::refresh_agent_sessions,
            commands::get_agent_transcript,
            commands::get_subagent_transcript,
            agent_gui::agent_gui_start,
            agent_gui::agent_gui_send,
            agent_gui::agent_gui_running,
            agent_gui::agent_gui_stop,
            agent_gui::agent_gui_git_branch,
            agent_gui::agent_gui_shell,
            agent_gui::agent_claude_cli,
            agent_gui::agent_gui_chrome_default,
            set_tray_labels,
            agent_files::agent_project_files,
            archives::archive_create,
            archives::archive_extract,
            archives::archive_list,
            archives::archive_cancel,
            agent_git::agent_git_changes,
            agent_git::agent_git_diff,
            agent_git::agent_git_commit,
            agent_git::agent_git_push,
            // Experimental voice dictation (built-in mode)
            voice::voice_native_kind,
            voice::voice_system_dictation,
            voice::voice_windows_typing,
            // Local dictation (models on this machine)
            voice_local::voice_local_catalog,
            voice_local::voice_local_install,
            voice_local::voice_local_cancel_install,
            voice_local::voice_local_downloads,
            voice_local::voice_local_remove,
            voice_local::voice_local_remove_component,
            voice_local::voice_local_status,
            voice_local::voice_local_load,
            voice_local::voice_local_unload,
            voice_local::voice_local_start,
            voice_local::voice_local_stop,
            voice_local::voice_local_mark,
            voice_cleanup::voice_cleanup,
            voice_cleanup::voice_cleanup_defaults,
            voice_local::voice_local_cancel,
            agent_gui::agent_session_has_conversation,
            commands::update_agent_annotations,
            commands::resume_agent_session,
            commands::get_agent_resume_command,
            commands::create_project_from_session,
            commands::get_agents_health,
            commands::get_terminal_agents,
            commands::reveal_agent_session,
        ])
        .build(tauri::generate_context!())
        .expect("error while running tauri application")
        .run(|_, event| {
            if let tauri::RunEvent::Exit = event {
                speech::quit();
            }
        });
}
