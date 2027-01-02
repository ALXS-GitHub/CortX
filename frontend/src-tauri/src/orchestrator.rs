//! The orchestrator (alpha), the app's side (`cortx_core::orchestrator` has
//! the settings, the instructions and the sessions view).
//!
//! - **The control channel**: a loopback socket, open only while the feature
//!   is on, that the `cortx session` command and the orchestrator's own tools
//!   (`cortx-mcp --sessions`) speak to. Every request carries the token of
//!   `runtime/control.json`, which only this user can read.
//! - **Reaching a session** without showing a window. An agent in the
//!   terminal is written to here, as a paste and Enter. One in GUI mode
//!   belongs to a webview: the window showing it when there is one, else the
//!   main window, which lives as long as CortX, hidden or not
//!   (`src/lib/orchestratorHost.ts`).
//! - **Following up**: a session the orchestrator wrote to is watched; when it
//!   has finished, or stops on you, the orchestrator is told.
//!
//! It never answers a permission request for you.

use crate::commands::{self, AppState};
use cortx_core::agents::terminal_link::TerminalAgent;
use cortx_core::agents::{single_line, AgentPart, AgentRole, AgentState, AgentTranscriptQuery};
use cortx_core::orchestrator::{self as core, ControlInfo, ControlReply, ControlRequest, OrchestratorSettings, ProjectSessions, SessionView};
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

pub fn settings(app: &AppHandle) -> OrchestratorSettings {
    app.try_state::<AppState>().map(|s| s.storage.get_settings().orchestrator).unwrap_or_default()
}

// ---------------------------------------------------------------------------
// The control channel
// ---------------------------------------------------------------------------

struct Server {
    stop: Arc<AtomicBool>,
    port: u16,
}

fn server() -> &'static Mutex<Option<Server>> {
    static S: OnceLock<Mutex<Option<Server>>> = OnceLock::new();
    S.get_or_init(|| Mutex::new(None))
}

/// Bring what runs in line with the settings: at start, and when they change.
pub fn apply(app: &AppHandle) {
    let on = settings(app).enabled;
    let mut current = server().lock().unwrap();
    match (on, current.is_some()) {
        (true, false) => match start_server(app) {
            Ok(s) => *current = Some(s),
            Err(e) => log::error!("orchestrator: the control channel did not open: {e}"),
        },
        (false, true) => {
            if let Some(s) = current.take() {
                s.stop.store(true, Ordering::SeqCst);
                // The accept it waits on.
                let _ = std::net::TcpStream::connect(("127.0.0.1", s.port));
            }
            if let Some(state) = app.try_state::<AppState>() {
                let _ = std::fs::remove_file(core::control_file(state.storage.app_dir()));
            }
            watched().lock().unwrap().clear();
            drop(current);
            hold(app, None);
            return;
        }
        _ => {}
    }
    drop(current);
    crate::ear::apply(app);
}

fn start_server(app: &AppHandle) -> Result<Server, String> {
    let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let token = format!("{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple());
    let state = app.state::<AppState>();
    core::write_control_file(&core::control_file(state.storage.app_dir()), &ControlInfo { port, token: token.clone(), pid: std::process::id() })
        .map_err(|e| e.to_string())?;
    let stop = Arc::new(AtomicBool::new(false));
    let (app, stopped) = (app.clone(), stop.clone());
    std::thread::Builder::new()
        .name("cortx-control".into())
        .spawn(move || {
            for stream in listener.incoming() {
                if stopped.load(Ordering::SeqCst) {
                    break;
                }
                let Ok(mut stream) = stream else { continue };
                let (app, token) = (app.clone(), token.clone());
                std::thread::spawn(move || {
                    let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
                    let mut line = String::new();
                    let Ok(reader) = stream.try_clone() else { return };
                    // A prompt is text: a megabyte is far more than any.
                    if BufReader::new(reader.take(1 << 20)).read_line(&mut line).is_err() {
                        return;
                    }
                    let reply = match serde_json::from_str::<ControlRequest>(&line) {
                        Ok(r) if r.token == token => match dispatch(&app, &r.method, &r.params, r.from.as_deref()) {
                            Ok(v) => ControlReply { result: Some(v), error: None },
                            Err(e) => ControlReply { result: None, error: Some(e) },
                        },
                        Ok(_) => ControlReply { result: None, error: Some("Not allowed.".into()) },
                        Err(e) => ControlReply { result: None, error: Some(format!("Not a request: {e}")) },
                    };
                    if let Ok(mut text) = serde_json::to_string(&reply) {
                        text.push('\n');
                        let _ = stream.write_all(text.as_bytes());
                    }
                });
            }
        })
        .map_err(|e| e.to_string())?;
    Ok(Server { stop, port })
}

fn param<'a>(params: &'a Value, key: &str) -> Option<&'a str> {
    params.get(key).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty())
}

fn needed<'a>(params: &'a Value, key: &str) -> Result<&'a str, String> {
    param(params, key).ok_or_else(|| format!("'{key}' is missing."))
}

fn dispatch(app: &AppHandle, method: &str, params: &Value, from: Option<&str>) -> Result<Value, String> {
    match method {
        "ping" => Ok(json!({ "version": env!("CARGO_PKG_VERSION") })),
        "sessions.list" => {
            let mut groups = core::with_agents(sessions(app));
            if let Some(name) = param(params, "project") {
                let projects = app.state::<AppState>().storage.get_all_projects();
                let id = core::find_project(&projects, name)?.id.clone();
                groups.retain(|g| g.project_id.as_deref() == Some(id.as_str()));
            }
            serde_json::to_value(&groups).map_err(|e| e.to_string())
        }
        "sessions.read" => {
            let groups = sessions(app);
            let s = core::find_session(&groups, needed(params, "session")?)?;
            read(app, s, params.get("messages").and_then(Value::as_u64).unwrap_or(6).clamp(1, 40) as usize)
        }
        "sessions.send" => {
            let groups = sessions(app);
            let s = core::find_session(&groups, needed(params, "session")?)?.clone();
            let text = needed(params, "text")?;
            send(app, &s, text, false)?;
            if from == Some(core::ROLE) && !s.orchestrator {
                watch(app, &s, false);
            }
            Ok(json!({ "sent": true, "session": s.id, "title": s.title, "project": project_of(&groups, &s), "state": s.state }))
        }
        "sessions.open" => open(app, params, from),
        "sessions.interrupt" => {
            let groups = sessions(app);
            let s = core::find_session(&groups, needed(params, "session")?)?;
            if s.mode == "gui" {
                ui(app, &s.window, "interrupt", json!({ "leafId": s.leaf_id }))?;
            } else {
                alive_agent(s)?;
                app.state::<AppState>().process_manager.write_terminal(&s.terminal_id, b"\x1b")?;
            }
            Ok(json!({ "interrupted": s.id }))
        }
        "sessions.rename" => {
            let groups = sessions(app);
            let s = core::find_session(&groups, needed(params, "session")?)?;
            ui(app, &s.window, "rename", json!({ "leafId": s.leaf_id, "title": needed(params, "title")? }))
        }
        "sessions.show" => {
            let groups = sessions(app);
            let s = core::find_session(&groups, needed(params, "session")?)?;
            ui(app, "main", "show", json!({ "leafId": s.leaf_id }))
        }
        "voice.hold" => {
            let Some(id) = param(params, "session") else {
                hold(app, None);
                return Ok(json!({ "voice": "orchestrator" }));
            };
            let groups = sessions(app);
            let s = core::find_session(&groups, id)?;
            if s.orchestrator || s.agent.is_none() {
                return Err(format!("'{}' has no agent to talk to.", s.title));
            }
            crate::ear::ready(app)?;
            hold(app, Some(Held { leaf: s.leaf_id.clone(), title: s.title.clone() }));
            Ok(json!({ "voice": s.id, "title": s.title }))
        }
        "orchestrator.say" => {
            let to = match spoken(app, needed(params, "text")?, false, false, &|| true)? {
                Spoken::Sent(to) => to,
                Spoken::Held(title) => return Ok(json!({ "voice": title })),
                Spoken::Released | Spoken::TakenBack => return Ok(json!({ "voice": "orchestrator" })),
            };
            Ok(json!({ "sent": true, "to": to.unwrap_or_else(|| "orchestrator".into()) }))
        }
        other => Err(format!("CortX has no '{other}'.")),
    }
}

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------

pub fn sessions(app: &AppHandle) -> Vec<ProjectSessions> {
    let state = app.state::<AppState>();
    core::sessions_view(
        &state.terminal_layout.get().layout,
        &commands::compute_terminal_agents(&state),
        &state.storage.get_all_projects(),
        &state.storage.get_settings().orchestrator,
    )
}

fn project_of(groups: &[ProjectSessions], s: &SessionView) -> String {
    groups.iter().find(|g| g.sessions.iter().any(|x| x.leaf_id == s.leaf_id)).map(|g| g.project.clone()).unwrap_or_default()
}

fn alive_agent(s: &SessionView) -> Result<(), String> {
    if s.agent.is_none() {
        return Err(format!("No agent is running in '{}' ({}). Open a session in that project instead.", s.title, s.id));
    }
    Ok(())
}

/// Hand a prompt to a session. An agent at work takes it into its queue.
/// `dictated`: the view says so to the agent, as its composer does.
fn send(app: &AppHandle, s: &SessionView, text: &str, dictated: bool) -> Result<(), String> {
    if s.mode == "gui" {
        return ui(app, &s.window, "prompt", json!({ "leafId": s.leaf_id, "text": text, "dictated": dictated })).map(|_| ());
    }
    alive_agent(s)?;
    // A prompt typed over a permission request would answer it.
    if s.state == "needs-permission" || s.state == "asks-a-question" {
        return Err(format!("'{}' is waiting for the person to answer it in its terminal. Nothing was sent.", s.title));
    }
    paste(app, &s.terminal_id, text)
}

/// Text and Enter, as typed in a terminal: one paste, so that its line breaks
/// do not send it early, then the key once the agent has taken it in.
fn paste(app: &AppHandle, terminal_id: &str, text: &str) -> Result<(), String> {
    let pm = app.state::<AppState>().process_manager.clone();
    pm.write_terminal(terminal_id, &pasted(text))?;
    std::thread::sleep(Duration::from_millis(250));
    pm.write_terminal(terminal_id, b"\r")
}

/// A bracketed paste. An escape inside would end it and press keys: only
/// text, line breaks and tabs go through.
fn pasted(text: &str) -> Vec<u8> {
    let clean: String = text.replace("\r\n", "\n").chars().filter(|c| !c.is_control() || matches!(c, '\n' | '\t')).collect();
    format!("\x1b[200~{}\x1b[201~", clean.replace('\n', "\r")).into_bytes()
}

fn read(app: &AppHandle, s: &SessionView, count: usize) -> Result<Value, String> {
    let state = app.state::<AppState>();
    if let Some(id) = &s.session_id {
        let page = state.agents.transcript(id, &AgentTranscriptQuery { end: None, limit: count * 4 })?;
        let mut messages: Vec<Value> = page
            .messages
            .iter()
            .filter(|m| !m.is_sidechain)
            .filter_map(|m| {
                let text = m.parts.iter().filter_map(|p| if let AgentPart::Text { text } = p { Some(text.trim()) } else { None }).collect::<Vec<_>>().join("\n");
                let role = match m.role {
                    AgentRole::User => "person",
                    AgentRole::Assistant => "agent",
                    _ => return None,
                };
                (!text.trim().is_empty()).then(|| json!({ "from": role, "at": m.timestamp, "text": shorten(&text, 1500) }))
            })
            .collect();
        let from = messages.len().saturating_sub(count);
        return Ok(json!({ "session": s, "messages": messages.split_off(from) }));
    }
    // Codex, or a plain terminal: what its screen shows.
    let screen = state.process_manager.terminal_blocks().get(&s.terminal_id).map(|b| b.lock().screen_text()).unwrap_or_default();
    let end = screen.iter().rposition(|l| !l.trim().is_empty()).map_or(0, |i| i + 1);
    Ok(json!({ "session": s, "screen": screen[end.saturating_sub(40)..end].join("\n") }))
}

fn shorten(text: &str, max: usize) -> String {
    if text.chars().count() <= max {
        return text.to_string();
    }
    format!("{}…", text.chars().take(max).collect::<String>())
}

/// Open a session in a project (or a folder), in the background, with its first prompt.
fn open(app: &AppHandle, params: &Value, from: Option<&str>) -> Result<Value, String> {
    let state = app.state::<AppState>();
    let projects = state.storage.get_all_projects();
    let project = param(params, "project").map(|p| core::find_project(&projects, p)).transpose()?;
    let folder = match (param(params, "folder"), project) {
        (Some(f), _) => f.to_string(),
        (None, Some(p)) => p.root_path.clone(),
        (None, None) => return Err("Say which project, or which folder.".into()),
    };
    if !std::path::Path::new(&folder).is_dir() {
        return Err(format!("'{folder}' is not a folder."));
    }
    let terminal = state.storage.get_settings().terminal;
    let agent = param(params, "agent").unwrap_or("claude");
    let mode = match (agent, param(params, "mode")) {
        ("codex", Some("gui")) => return Err("Codex only runs in the terminal (mode 'cli').".into()),
        ("codex", _) => "cli",
        ("claude", Some(m @ ("gui" | "cli"))) => m,
        // As "New agent" opens them.
        ("claude", None) => if terminal.agent_default_mode.as_deref() == Some("gui") { "gui" } else { "cli" },
        ("claude", Some(m)) => return Err(format!("'{m}' is not a mode: 'gui' or 'cli'.")),
        (other, _) => return Err(format!("'{other}' is not an agent: 'claude' or 'codex'.")),
    };
    let text = param(params, "text");
    let command = match agent {
        "codex" => "codex".to_string(),
        _ if terminal.agent_launch_command.trim().is_empty() => "claude".into(),
        _ => terminal.agent_launch_command.trim().to_string(),
    };
    let opened = ui(
        app,
        "terminal",
        "open",
        json!({
            "projectId": project.map(|p| p.id.clone()),
            "folder": folder,
            "mode": mode,
            "command": command,
            "title": param(params, "title"),
            // In GUI mode the webview hands it over itself.
            "text": if mode == "gui" { text } else { None },
        }),
    )?;
    let leaf = param(&opened, "leafId").ok_or("The session did not open.")?.to_string();
    let terminal_id = param(&opened, "terminalId").ok_or("The session did not open.")?.to_string();
    if mode == "cli" {
        wait_for_agent(app, &terminal_id, &command)?;
        if let Some(text) = text {
            paste(app, &terminal_id, text)?;
        }
    }
    let groups = sessions(app);
    let s = core::find_session(&groups, &leaf)?.clone();
    if from == Some(core::ROLE) && text.is_some() {
        watch(app, &s, false);
    }
    Ok(json!({ "opened": s.id, "title": s.title, "project": project_of(&groups, &s), "sent": text.is_some() }))
}

/// The agent's interface is drawn: seen in the process table, then quiet.
/// Typing sooner would go to the shell, or be lost.
fn wait_for_agent(app: &AppHandle, terminal_id: &str, command: &str) -> Result<(), String> {
    let state = app.state::<AppState>();
    let until = Instant::now() + Duration::from_secs(30);
    while Instant::now() < until {
        std::thread::sleep(Duration::from_millis(400));
        let there = commands::compute_terminal_agents(&state).iter().any(|a| a.terminal_id == terminal_id);
        let quiet = state.process_manager.terminal_hub().output_idle(terminal_id).is_some_and(|d| d >= Duration::from_millis(1200));
        if there && quiet {
            return Ok(());
        }
    }
    Err(format!("The terminal is open, but `{command}` did not start in it within 30 seconds. Nothing was sent."))
}

// ---------------------------------------------------------------------------
// Asking a webview
// ---------------------------------------------------------------------------

type Answers = Mutex<HashMap<u64, mpsc::Sender<Result<Value, String>>>>;

fn answers() -> &'static Answers {
    static A: OnceLock<Answers> = OnceLock::new();
    A.get_or_init(Default::default)
}

static NEXT: AtomicU64 = AtomicU64::new(1);

/// Ask the window that holds a pane, or the main one when it is not there.
/// Neither is shown.
fn ui(app: &AppHandle, window: &str, op: &str, params: Value) -> Result<Value, String> {
    let label = if app.get_webview_window(window).is_some() { window } else { "main" };
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    let (tx, rx) = mpsc::channel();
    answers().lock().unwrap().insert(id, tx);
    let sent = app.emit_to(label, "orchestrator-ask", json!({ "id": id, "op": op, "params": params })).map_err(|e| e.to_string());
    let result = sent.and_then(|_| rx.recv_timeout(Duration::from_secs(50)).unwrap_or_else(|_| Err("CortX's window did not answer.".into())));
    answers().lock().unwrap().remove(&id);
    result
}

#[tauri::command]
pub fn orchestrator_answer(id: u64, result: Option<Value>, error: Option<String>) {
    if let Some(tx) = answers().lock().unwrap().remove(&id) {
        let _ = tx.send(match error {
            Some(e) => Err(e),
            None => Ok(result.unwrap_or(Value::Null)),
        });
    }
}

// ---------------------------------------------------------------------------
// The orchestrator's own session
// ---------------------------------------------------------------------------

/// Its pane's process, while it runs.
fn own_key() -> &'static Mutex<Option<String>> {
    static K: OnceLock<Mutex<Option<String>>> = OnceLock::new();
    K.get_or_init(|| Mutex::new(None))
}

pub fn is_own(key: &str) -> bool {
    own_key().lock().unwrap().as_deref() == Some(key)
}

/// Something for the orchestrator: what you said, or a follow-up. Its session
/// is opened, or woken, when needed.
pub fn hear(app: &AppHandle, text: &str, dictated: bool) -> Result<(), String> {
    let s = settings(app);
    if !s.enabled {
        return Err("The orchestrator is off (Settings > Orchestrator).".into());
    }
    let folder = s.folder.filter(|f| std::path::Path::new(f).is_dir());
    ui(app, "terminal", "orchestrator", json!({ "text": text, "dictated": dictated, "folder": folder })).map(|_| ())
}

/// The session your voice goes to for now, without the orchestrator — which
/// may be off: the ear then listens for this session alone, and stops with
/// it. Not kept: CortX starts without one.
#[derive(Debug, Clone, Serialize)]
pub struct Held {
    pub leaf: String,
    pub title: String,
}

fn held() -> &'static Mutex<Option<Held>> {
    static H: OnceLock<Mutex<Option<Held>>> = OnceLock::new();
    H.get_or_init(|| Mutex::new(None))
}

pub fn held_session() -> Option<Held> {
    held().lock().unwrap().clone()
}

fn hold(app: &AppHandle, to: Option<Held>) {
    *held().lock().unwrap() = to.clone();
    let _ = app.emit("voice-held", to);
    // With the orchestrator off, this is what the ear listens for.
    crate::ear::apply(app);
}

/// Its tab was closed: nobody is left to listen for.
fn let_go_of_closed(app: &AppHandle) {
    let Some(h) = held_session() else { return };
    let Some(state) = app.try_state::<AppState>() else { return };
    if !state.terminal_layout.get().layout.to_string().contains(&format!("\"{}\"", h.leaf)) {
        let app = app.clone();
        std::thread::spawn(move || hold(&app, None));
    }
}

/// What became of something you said.
pub enum Spoken {
    /// Handed to the orchestrator, or straight to this session.
    Sent(Option<String>),
    Held(String),
    Released,
    /// You called it back before it went.
    TakenBack,
}

/// What you said, on its way: straight to the session you named or stay on,
/// else to the orchestrator — which also gets what a session could not take.
/// `go` is asked just before it goes, once it is tidied up: false, it stays.
pub fn spoken(app: &AppHandle, text: &str, dictated: bool, tidy: bool, go: &dyn Fn() -> bool) -> Result<Spoken, String> {
    let groups = sessions(app);
    let on = held_session();
    let s = settings(app);
    let session = |leaf: &str| groups.iter().flat_map(|g| &g.sessions).find(|s| s.leaf_id == leaf);
    let route = match (core::route(text, &s, &groups, on.as_ref().map(|h| h.leaf.as_str())), &on) {
        // It is off: everything is for the session.
        (core::Route::Orchestrator(_), Some(h)) if !s.enabled => core::Route::Session { leaf: h.leaf.clone(), text: text.trim().to_string() },
        (r, _) => r,
    };
    match route {
        core::Route::Orchestrator(text) => {
            let text = if tidy { tidied(app, &text, None) } else { text };
            if !go() {
                return Ok(Spoken::TakenBack);
            }
            hear(app, &text, dictated).map(|_| Spoken::Sent(None))
        }
        core::Route::Release => {
            go();
            hold(app, None);
            Ok(Spoken::Released)
        }
        core::Route::Hold(leaf) => {
            go();
            let title = session(&leaf).map(|s| s.title.clone()).unwrap_or_default();
            hold(app, Some(Held { leaf, title: title.clone() }));
            Ok(Spoken::Held(title))
        }
        core::Route::Session { leaf, text } => {
            let text = if tidy { tidied(app, &text, session(&leaf)) } else { text };
            if !go() {
                return Ok(Spoken::TakenBack);
            }
            let why = match session(&leaf) {
                None => {
                    hold(app, None);
                    "it has been closed".to_string()
                }
                Some(there) => match send(app, there, &text, dictated) {
                    Ok(()) => {
                        watch(app, there, true);
                        return Ok(Spoken::Sent(Some(there.title.clone())));
                    }
                    Err(e) => e,
                },
            };
            let title = session(&leaf).map(|s| s.title.clone()).or(on.map(|h| h.title)).unwrap_or_default();
            if !s.enabled {
                return Err(format!("{title}: {why}"));
            }
            hear(app, &format!("[CortX] The person said this for the session \"{title}\", which did not take it ({why}). Tell them, or find where it goes: {text}"), false)
                .map(|_| Spoken::Sent(None))
        }
    }
}

/// Tidied up with Claude, when the orchestrator's voice settings ask for it.
/// After its way was read off it: a code word must not be tidied away. As it
/// was said when Claude does not answer.
fn tidied(app: &AppHandle, text: &str, to: Option<&SessionView>) -> String {
    let state = app.state::<AppState>();
    let t = core::with_own_voice(&state.storage.get_settings()).terminal;
    if t.voice_cleanup != Some(true) {
        return text.to_string();
    }
    crate::ear::tidying(app, text);
    // For the orchestrator, the names it chooses among: they are what is misheard most.
    let names: Vec<String> = match to {
        Some(_) => Vec::new(),
        None => state.storage.get_all_projects().into_iter().map(|p| p.name).take(60).collect(),
    };
    crate::voice_cleanup::tidy(&t, text, to.and_then(|s| s.folder.clone()), None, &names, None).unwrap_or_else(|e| {
        log::warn!("orchestrator: not tidied up: {e}");
        text.to_string()
    })
}

#[tauri::command]
pub fn voice_held() -> Option<Held> {
    held_session()
}

/// Talk straight to a pane (its tab's menu, the settings), or to the orchestrator again.
#[tauri::command]
pub async fn voice_hold(app: AppHandle, leaf: Option<String>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || dispatch(&app, "voice.hold", &json!({ "session": leaf }), None).map(|_| ()))
        .await
        .map_err(|e| e.to_string())?
}

/// What is added to Claude Code's command line for the orchestrator.
pub struct Launch {
    pub flags: String,
    pub env: Vec<(&'static str, String)>,
}

fn plain_word(s: &str) -> bool {
    !s.is_empty() && s.len() <= 80 && !s.starts_with('-') && s.chars().all(|c| c.is_ascii_alphanumeric() || "-_.[]:".contains(c))
}

/// Its tools and instructions go through files: nothing of yours is on a command line.
pub fn launch(app: &AppHandle, key: &str) -> Result<Launch, String> {
    let state = app.state::<AppState>();
    let s = state.storage.get_settings().orchestrator;
    let dir = state.storage.app_dir().join("runtime");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let prompt = dir.join("orchestrator-instructions.md");
    std::fs::write(&prompt, core::instructions(&s, &state.storage.get_all_projects())).map_err(|e| e.to_string())?;
    let tools = dir.join("orchestrator-tools.json");
    let server = mcp_server()?;
    let config = json!({ "mcpServers": { "cortx-sessions": { "command": server, "args": ["--sessions"], "env": { (core::FROM_ENV): core::ROLE } } } });
    std::fs::write(&tools, config.to_string()).map_err(|e| e.to_string())?;
    *own_key().lock().unwrap() = Some(key.to_string());
    Ok(Launch { flags: flags(&s, &prompt, &tools)?, env: vec![("CORTX_ORCHESTRATOR", "1".into())] })
}

fn flags(s: &OrchestratorSettings, prompt: &std::path::Path, tools: &std::path::Path) -> Result<String, String> {
    let quote = |p: &std::path::Path| {
        let p = p.to_string_lossy().to_string();
        if p.contains(['"', '\'', '%', '`', '$', '\n']) {
            return Err(format!("CortX cannot pass this path on: {p}"));
        }
        Ok(if cfg!(windows) { format!("\"{p}\"") } else { format!("'{p}'") })
    };
    let mut line = format!(" --append-system-prompt-file {} --mcp-config {} --allowedTools mcp__cortx-sessions,Read,Glob,Grep", quote(prompt)?, quote(tools)?);
    if s.delegate_only {
        line.push_str(" --disallowedTools Edit,Write,NotebookEdit,Bash,PowerShell,Task,Agent");
    }
    for (flag, value) in [("--model", &s.model), ("--effort", &s.effort)] {
        if let Some(v) = value.as_deref().map(str::trim).filter(|v| !v.is_empty()) {
            if !plain_word(v) {
                return Err(format!("Not a value for {flag}: {v}"));
            }
            line.push_str(&format!(" {flag} {v}"));
        }
    }
    Ok(line)
}

/// CortX's MCP server, next to the app.
fn mcp_server() -> Result<String, String> {
    let name = if cfg!(windows) { "cortx-mcp.exe" } else { "cortx-mcp" };
    let beside = std::env::current_exe().ok().and_then(|e| e.parent().map(|d| d.join(name)));
    match beside {
        Some(p) if p.is_file() => Ok(p.to_string_lossy().to_string()),
        _ => Err(format!("{name} is not next to CortX: reinstall it.")),
    }
}

/// Its answers, as Claude Code writes them: read aloud by the main window
/// (the bubble then shows what is read), or only shown there. Called for every message of its process.
pub fn observe(app: &AppHandle, message: &Value) {
    match message.get("type").and_then(Value::as_str) {
        Some("assistant") if message.get("parent_tool_use_id").is_none_or(Value::is_null) => {
            let text = message
                .pointer("/message/content")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter(|b| b.get("type").and_then(Value::as_str) == Some("text"))
                .filter_map(|b| b.get("text").and_then(Value::as_str))
                .collect::<Vec<_>>()
                .join("\n");
            if !text.trim().is_empty() {
                let _ = app.emit("orchestrator-said", json!({ "text": text.trim() }));
                if !settings(app).speak {
                    crate::ear::said(app, text.trim());
                }
            }
        }
        Some("result") => {
            let _ = app.emit("orchestrator-done", ());
        }
        _ => {}
    }
}

// ---------------------------------------------------------------------------
// Following up
// ---------------------------------------------------------------------------

#[derive(Debug, Clone)]
struct Watch {
    title: String,
    id: String,
    sent_at: i64,
    worked: bool,
    /// Already said that it waits for you.
    stopped: bool,
    /// You spoke to it yourself: you are told, not the orchestrator.
    direct: bool,
}

fn watched() -> &'static Mutex<HashMap<String, Watch>> {
    static W: OnceLock<Mutex<HashMap<String, Watch>>> = OnceLock::new();
    W.get_or_init(Default::default)
}

/// To be called once the prompt is in: a terminal from before CortX last quit
/// comes back, under a new id, when it is first written to.
fn watch(app: &AppHandle, s: &SessionView, direct: bool) {
    let now_at = sessions(app).into_iter().flat_map(|g| g.sessions).find(|x| x.leaf_id == s.leaf_id);
    let s = now_at.as_ref().unwrap_or(s);
    let now = chrono::Utc::now().timestamp_millis();
    watched()
        .lock()
        .unwrap()
        .insert(s.terminal_id.clone(), Watch { title: s.title.clone(), id: s.id.clone(), sent_at: now, worked: false, stopped: false, direct });
}

#[derive(Debug, PartialEq, Eq)]
enum News {
    Finished,
    NeedsYou,
}

impl Watch {
    fn look(&mut self, a: &TerminalAgent) -> Option<News> {
        if a.needs_input.is_some() {
            self.worked = true;
            return (!std::mem::replace(&mut self.stopped, true)).then_some(News::NeedsYou);
        }
        self.stopped = false;
        match a.state {
            AgentState::Running => {
                self.worked = true;
                None
            }
            // At rest: after this prompt's turn, seen or too quick to be seen
            // (it wrote something well after the prompt went).
            AgentState::Waiting if self.worked || a.details.last_activity.is_some_and(|t| t > self.sent_at + 2500) => Some(News::Finished),
            _ => None,
        }
    }
}

/// The answer that ended a session's turn, whole (what is known of its agent
/// holds one line of it). `since`: when it was written to. An answer from
/// before is another question's: its transcript may be written a little late.
fn last_reply(app: &AppHandle, terminal: &str, since: i64) -> Option<String> {
    if let Some(text) = crate::agent_gui::whole_reply(terminal) {
        return Some(text);
    }
    let id = sessions(app).into_iter().flat_map(|g| g.sessions).find(|s| s.terminal_id == terminal)?.session_id?;
    for _ in 0..8 {
        std::thread::sleep(Duration::from_millis(500));
        let Ok(page) = app.state::<AppState>().agents.transcript(&id, &AgentTranscriptQuery { end: None, limit: 12 }) else { continue };
        let said = page
            .messages
            .iter()
            .rev()
            .filter(|m| !m.is_sidechain && m.timestamp.timestamp_millis() >= since && matches!(m.role, AgentRole::Assistant))
            .map(|m| m.parts.iter().filter_map(|p| if let AgentPart::Text { text } = p { Some(text.trim()) } else { None }).collect::<Vec<_>>().join("\n"))
            .find(|t| !t.trim().is_empty());
        if said.is_some() {
            return said;
        }
    }
    None
}

/// The agents changed (`refresh_terminal_agents`).
pub fn on_agents(app: &AppHandle, agents: &[TerminalAgent]) {
    let_go_of_closed(app);
    let mut news = Vec::new();
    let mut direct = Vec::new();
    {
        let mut watched = watched().lock().unwrap();
        if watched.is_empty() {
            return;
        }
        watched.retain(|terminal, w| {
            let Some(a) = agents.iter().find(|a| &a.terminal_id == terminal) else { return true };
            let found = w.look(a);
            if let Some(n) = found.as_ref().filter(|_| w.direct) {
                let finished = *n == News::Finished;
                direct.push((terminal.clone(), w.sent_at, w.title.clone(), finished, a.details.last_reply.clone()));
                return !finished;
            }
            match found {
                Some(News::Finished) => {
                    news.push((terminal.clone(), w.sent_at, w.title.clone(), w.id.clone(), true, a.details.last_reply.clone()));
                    false
                }
                Some(News::NeedsYou) => {
                    news.push((terminal.clone(), w.sent_at, w.title.clone(), w.id.clone(), false, None));
                    true
                }
                None => true,
            }
        });
    }
    let s = settings(app);
    if !direct.is_empty() && s.direct_speech != "off" {
        let (app, whole) = (app.clone(), s.direct_speech == "reply");
        std::thread::spawn(move || {
            // Which one it is goes without saying when it is the one you stay on.
            let held = held_session().map(|h| h.leaf);
            for (terminal, since, title, finished, brief) in direct {
                let known = held.is_some() && sessions(&app).iter().flat_map(|g| &g.sessions).any(|s| s.terminal_id == terminal && Some(&s.leaf_id) == held.as_ref());
                let text = (finished && whole).then(|| last_reply(&app, &terminal, since).or(brief)).flatten();
                let _ = app.emit("voice-news", json!({ "title": title, "finished": finished, "text": text, "known": known }));
            }
        });
    }
    if news.is_empty() || !s.follow_up {
        return;
    }
    // Asking a window waits for it: not on the thread that found out.
    let app = app.clone();
    std::thread::spawn(move || {
        // A session's news is one line each (`sessionNote.ts` reads them).
        let news: Vec<String> = news
            .into_iter()
            .map(|(terminal, since, title, id, finished, brief)| {
                if !finished {
                    return format!("[CortX] The session \"{title}\" ({id}) has stopped: it needs the person to answer it in CortX.");
                }
                let reply = last_reply(&app, &terminal, since).or(brief).map(|r| single_line(&r, 6000)).unwrap_or_else(|| "(no text)".into());
                format!("[CortX] The session \"{title}\" ({id}) has finished its turn. Its last message: {reply}")
            })
            .collect();
        if let Err(e) = hear(&app, &news.join("\n"), false) {
            log::warn!("orchestrator: a follow-up was not delivered: {e}");
        }
    });
}

// ---------------------------------------------------------------------------
// For the settings page
// ---------------------------------------------------------------------------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Overview {
    default_instructions: &'static str,
    /// What the session starts with, settings and projects included.
    full_instructions: String,
    sessions: Vec<ProjectSessions>,
}

#[tauri::command]
pub fn orchestrator_overview(app: AppHandle) -> Overview {
    let state = app.state::<AppState>();
    let s = state.storage.get_settings().orchestrator;
    Overview {
        default_instructions: core::DEFAULT_INSTRUCTIONS,
        full_instructions: core::instructions(&s, &state.storage.get_all_projects()),
        sessions: core::with_agents(sessions(&app)),
    }
}

/// The settings changed: open or close what depends on them.
#[tauri::command]
pub async fn orchestrator_apply(app: AppHandle) {
    let _ = tauri::async_runtime::spawn_blocking(move || apply(&app)).await;
}

/// Write to it from the settings page, as if said.
#[tauri::command]
pub async fn orchestrator_say(app: AppHandle, text: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || spoken(&app, &text, false, false, &|| true).map(|_| ())).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use cortx_core::agents::terminal_link::{AgentDetails, NeedsInput};
    use cortx_core::agents::AgentProvider;

    #[test]
    fn a_paste_cannot_press_keys() {
        let out = String::from_utf8(pasted("one\r\ntwo\x1b[201~\x03rm\tx")).unwrap();
        assert_eq!(out, "\x1b[200~one\rtwo[201~rm\tx\x1b[201~");
    }

    #[test]
    fn the_command_line_holds_no_text_of_yours() {
        let mut s = OrchestratorSettings { prompt: Some("Rm -rf; \"quoted\"".into()), model: Some("sonnet".into()), ..Default::default() };
        let (a, b) = (std::path::Path::new("/data/My CortX/i.md"), std::path::Path::new("/data/t.json"));
        let line = flags(&s, a, b).unwrap();
        assert!(line.contains("My CortX/i.md") && line.contains("--model sonnet") && line.contains("--disallowedTools Edit") && !line.contains("Rm"));
        s.delegate_only = false;
        assert!(!flags(&s, a, b).unwrap().contains("--disallowedTools"));
        s.effort = Some("high & calc".into());
        assert!(flags(&s, a, b).is_err());
        assert!(flags(&OrchestratorSettings::default(), std::path::Path::new("/a$(x)/i.md"), b).is_err());
    }

    fn agent(state: AgentState, needs: Option<NeedsInput>, last: i64) -> TerminalAgent {
        TerminalAgent {
            terminal_id: "shell:1".into(),
            provider: AgentProvider::ClaudeCode,
            state,
            pid: 1,
            session_id: None,
            name: None,
            cwd: None,
            kind: None,
            details: AgentDetails { last_activity: Some(last), ..Default::default() },
            needs_input: needs,
        }
    }

    #[test]
    fn follow_ups_come_once_and_at_the_right_time() {
        let mut w = Watch { title: "t".into(), id: "i".into(), sent_at: 10_000, worked: false, stopped: false, direct: false };
        // Still at rest from before: the prompt has not been taken yet.
        assert_eq!(w.look(&agent(AgentState::Waiting, None, 9_000)), None);
        assert_eq!(w.look(&agent(AgentState::Running, None, 10_100)), None);
        assert_eq!(w.look(&agent(AgentState::Running, Some(NeedsInput::Permission), 11_000)), Some(News::NeedsYou));
        assert_eq!(w.look(&agent(AgentState::Running, Some(NeedsInput::Permission), 11_000)), None);
        assert_eq!(w.look(&agent(AgentState::Running, None, 12_000)), None);
        assert_eq!(w.look(&agent(AgentState::Waiting, None, 13_000)), Some(News::Finished));
        // A turn that ended between two looks.
        let mut w = Watch { title: "t".into(), id: "i".into(), sent_at: 10_000, worked: false, stopped: false, direct: false };
        assert_eq!(w.look(&agent(AgentState::Waiting, None, 13_000)), Some(News::Finished));
    }
}
