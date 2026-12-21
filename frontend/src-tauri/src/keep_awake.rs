//! Keeping the computer from sleeping while an agent works (Settings ›
//! Agents › Keep the computer awake), the way a video player keeps it awake
//! while a video plays. Off by default.
//!
//! "Works" is a turn in progress that is not stopped on you (a question, a
//! permission), or sub-agents still running after the turn — the agents of
//! terminals and of panes in GUI mode alike. A background shell or monitor
//! (a dev server left running) does not count: it would keep the computer
//! up for good.
//!
//! The request is held by one thread of its own, for the life of the app:
//! on Windows it belongs to the thread that made it.

use std::sync::mpsc::{channel, Sender};
use std::sync::{Mutex, OnceLock};

use cortx_core::agents::KeepAwakeMode;

#[derive(Default)]
struct Wanted {
    mode: KeepAwakeMode,
    working: bool,
    /// What the holder was last told: `None` = nothing held, `Some(display)`.
    sent: Option<Option<bool>>,
    holder: Option<Sender<Option<bool>>>,
}

fn wanted() -> &'static Mutex<Wanted> {
    static WANTED: OnceLock<Mutex<Wanted>> = OnceLock::new();
    WANTED.get_or_init(Default::default)
}

/// The holder thread: holds a request while told `Some(display)`.
fn spawn_holder() -> Option<Sender<Option<bool>>> {
    let (tx, rx) = channel::<Option<bool>>();
    std::thread::Builder::new()
        .name("keep-awake".into())
        .spawn(move || {
            let mut held: Option<keepawake::KeepAwake> = None;
            for request in rx {
                // Released first: a change of mode replaces the request.
                held = None;
                let Some(display) = request else { continue };
                match keepawake::Builder::default()
                    .display(display)
                    .idle(true)
                    .reason("An agent is working")
                    .app_name("CortX")
                    .app_reverse_domain("com.cortx.app")
                    .create()
                {
                    Ok(guard) => held = Some(guard),
                    Err(e) => log::warn!("keep awake: {e}"),
                }
            }
            drop(held);
        })
        .ok()?;
    Some(tx)
}

fn apply(state: &mut Wanted) {
    let request = match state.mode {
        _ if !state.working => None,
        KeepAwakeMode::Off => None,
        KeepAwakeMode::System => Some(false),
        KeepAwakeMode::Display => Some(true),
    };
    if state.sent == Some(request) {
        return;
    }
    // Nothing to hold and nothing held yet: no thread needed.
    if request.is_none() && state.holder.is_none() {
        state.sent = Some(None);
        return;
    }
    if state.holder.is_none() {
        state.holder = spawn_holder();
    }
    if let Some(holder) = &state.holder {
        if holder.send(request).is_ok() {
            state.sent = Some(request);
        }
    }
}

/// The setting, at startup and on each save.
pub fn set_mode(mode: KeepAwakeMode) {
    if let Ok(mut state) = wanted().lock() {
        state.mode = mode;
        apply(&mut state);
    }
}

/// Whether an agent works, each time the agents' states are read.
pub fn set_working(working: bool) {
    if let Ok(mut state) = wanted().lock() {
        state.working = working;
        apply(&mut state);
    }
}
