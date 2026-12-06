//! The interactive TUI (`cortx` with no command) — CORT-61.
//!
//! Tabs of what CortX knows (scripts, projects with their services and
//! scripts, what runs now, apps, tools, aliases); the selected item's
//! details and its output beside the list; a run form for global scripts.
//! Everything runs through `cortx-core`, as the app does it — the same run
//! choices (`run_prep`), remembered across the app, the TUI and the CLI.
//!
//! The screen is drawn when something happened (a key, a process event, a
//! change on disk), and every half second while something runs, to follow
//! its output — not 20 times a second for nothing.

pub mod app;
mod form;
mod keys;
mod logs;
mod text;
mod view;

use std::io;
use std::sync::{mpsc, Arc};
use std::time::Duration;

use cortx_core::file_watcher;
use cortx_core::models::{LogStream, ScriptStatus, ServiceStatus};
use cortx_core::process_manager::{ProcessEventEmitter, ProcessManager};
use cortx_core::storage::Storage;
use crossterm::event::{self, DisableBracketedPaste, DisableMouseCapture, EnableBracketedPaste, EnableMouseCapture, Event};
use crossterm::execute;
use crossterm::terminal::{disable_raw_mode, enable_raw_mode, EnterAlternateScreen, LeaveAlternateScreen};
use ratatui::backend::CrosstermBackend;
use ratatui::Terminal;

/// What wakes the loop up.
pub enum Msg {
    Input(Event),
    /// A process of ours wrote, started or ended: `id`, and its exit code when it ended.
    Process { id: String, exit: Option<Option<i32>> },
    DataChanged,
    Tick,
}

/// Process events, turned into wake-ups (the output itself is read from
/// the log file, the same for runs started anywhere).
struct Emitter(mpsc::Sender<Msg>);

impl Emitter {
    fn send(&self, id: &str, exit: Option<Option<i32>>) {
        let _ = self.0.send(Msg::Process { id: id.to_string(), exit });
    }
}

impl ProcessEventEmitter for Emitter {
    fn emit_service_log(&self, id: &str, _: LogStream, _: String) {
        self.send(id, None);
    }
    fn emit_service_status(&self, id: &str, _: ServiceStatus, _: Option<u32>, _: Option<String>, _: Option<String>) {
        self.send(id, None);
    }
    fn emit_service_exit(&self, id: &str, code: Option<i32>) {
        self.send(id, Some(code));
    }
    fn emit_script_log(&self, id: &str, _: LogStream, _: String) {
        self.send(id, None);
    }
    fn emit_script_status(&self, id: &str, _: ScriptStatus, _: Option<u32>) {
        self.send(id, None);
    }
    fn emit_script_exit(&self, id: &str, code: Option<i32>, _: bool) {
        self.send(id, Some(code));
    }
    fn emit_global_script_log(&self, id: &str, _: LogStream, _: String) {
        self.send(id, None);
    }
    fn emit_global_script_status(&self, id: &str, _: ScriptStatus, _: Option<u32>) {
        self.send(id, None);
    }
    fn emit_global_script_exit(&self, id: &str, code: Option<i32>, _: bool) {
        self.send(id, Some(code));
    }
}

fn restore_terminal() {
    let _ = disable_raw_mode();
    let _ = execute!(io::stdout(), DisableMouseCapture, DisableBracketedPaste, LeaveAlternateScreen, crossterm::cursor::Show);
}

/// Run the TUI until it quits; what it started stops with it.
pub fn run(storage: Arc<Storage>, pm: Arc<ProcessManager>) -> anyhow::Result<()> {
    let (tx, rx) = mpsc::channel::<Msg>();
    let emitter: Arc<dyn ProcessEventEmitter> = Arc::new(Emitter(tx.clone()));
    let mut app = app::App::new(storage.clone(), pm.clone(), emitter);

    // Changes on disk (the app, the CLI): read again.
    let storage_w = storage.clone();
    let tx_w = tx.clone();
    let _watcher = file_watcher::start_watching(storage.app_dir().to_path_buf(), move |_| {
        if !storage_w.is_watcher_suppressed() {
            let _ = tx_w.send(Msg::DataChanged);
        }
    })
    .map_err(|e| anyhow::anyhow!("Failed to start the file watcher: {e}"))?;

    // Keys, mouse, paste, resize.
    let tx_in = tx.clone();
    std::thread::spawn(move || loop {
        match event::read() {
            Ok(ev) => {
                if tx_in.send(Msg::Input(ev)).is_err() {
                    return;
                }
            }
            Err(_) => return,
        }
    });
    // A beat, for what runs elsewhere and for toasts.
    let tx_t = tx.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_millis(500));
        if tx_t.send(Msg::Tick).is_err() {
            return;
        }
    });

    // A panic must not leave the terminal raw and on the other screen.
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        restore_terminal();
        previous(info);
    }));

    enable_raw_mode()?;
    execute!(io::stdout(), EnterAlternateScreen, EnableMouseCapture, EnableBracketedPaste)?;
    let mut terminal = Terminal::new(CrosstermBackend::new(io::stdout()))?;

    let result = main_loop(&mut terminal, &mut app, &rx);

    restore_terminal();
    pm.stop_all();
    result
}

fn main_loop(terminal: &mut Terminal<CrosstermBackend<io::Stdout>>, app: &mut app::App, rx: &mpsc::Receiver<Msg>) -> anyhow::Result<()> {
    let mut dirty = true;
    loop {
        if dirty {
            terminal.draw(|f| view::draw(f, app))?;
            dirty = false;
        }
        let Ok(first) = rx.recv() else { break };
        dirty |= handle(app, first);
        // Everything queued (a flood of output), then one draw.
        while let Ok(msg) = rx.try_recv() {
            dirty |= handle(app, msg);
        }
        if app.quit {
            break;
        }
    }
    Ok(())
}

/// Returns whether the screen must be drawn again.
fn handle(app: &mut app::App, msg: Msg) -> bool {
    match msg {
        Msg::Input(Event::Key(k)) if k.kind == event::KeyEventKind::Press => {
            keys::key(app, k);
            true
        }
        Msg::Input(Event::Mouse(m)) => keys::mouse(app, m),
        Msg::Input(Event::Paste(text)) => {
            keys::paste(app, &text);
            true
        }
        Msg::Input(Event::Resize(..)) => true,
        Msg::Input(_) => false,
        Msg::Process { id, exit } => {
            if let Some(code) = exit {
                app.exits.insert(id.clone(), code);
                app.refresh_running();
                return true;
            }
            if app.log.id.as_deref() == Some(id.as_str()) {
                app.log.refresh()
            } else {
                app.refresh_running()
            }
        }
        Msg::DataChanged => {
            if let Err(e) = app.storage.reload_all() {
                log::warn!("reload: {e}");
            }
            app.reload();
            app.sync_log();
            true
        }
        Msg::Tick => {
            let a = app.refresh_running();
            let b = app.log.refresh();
            let c = app.expire_toast();
            a || b || c
        }
    }
}
