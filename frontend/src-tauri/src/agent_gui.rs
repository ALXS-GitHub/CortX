//! Agents in GUI mode (ticket CORT-62).
//!
//! A pane in GUI mode does not run Claude Code's TUI: CortX starts Claude
//! Code itself the way the Claude Agent SDK (and so the Claude desktop app)
//! does — `claude --output-format stream-json --verbose --input-format
//! stream-json …`, pipes on stdin / stdout, no terminal. With stream-json
//! input the process stays up and reads one message per line, turn after
//! turn. (No `-p`: the SDK does not pass it either.)
//!
//! This module is only the pipe. Each line Claude Code writes on stdout (a
//! JSON message: system/init, stream_event deltas, assistant / user
//! messages, result, control_request for a permission…) is forwarded as is
//! to the frontend on the `agent-gui` event, and each line the frontend
//! hands to [`agent_gui_send`] is written to stdin. The protocol itself is
//! spoken by the frontend (`agent-view/streamJson.ts`), where it is tested.
//!
//! One process per pane, keyed by the pane's terminal id. Every start gets a
//! new `generation`, carried by its events, so a late line of a stopped
//! process never lands in the one that replaced it.

use cortx_core::agents::terminal_link::{AgentDetails, NeedsInput, TerminalAgent};
use cortx_core::agents::{AgentProvider, AgentState};
use cortx_core::process_manager::RunningTerminal;
use serde::Serialize;
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Emitter};

/// The flags that make Claude Code speak stream-json on its pipes. The
/// command the user chose (`claude`, an alias shim like `cc`, a path) goes in
/// front; `--resume <id>` after.
/// The flags of the Agent SDK's own transport: stream-json both ways, the
/// answer as it is written (`--include-partial-messages`), permission
/// prompts sent to us as control requests (`--permission-prompt-tool stdio`).
///
/// `--allow-dangerously-skip-permissions` only makes Bypass *available*: the
/// session starts in the mode asked for, and the view's permission menu can
/// switch it to Bypass later — which Claude Code refuses otherwise
/// ("the session was not launched with --dangerously-skip-permissions").
///
/// `--replay-user-messages`: each prompt comes back with the uuid Claude Code
/// gave it — the id of its file checkpoint, and where a rewind stops.
const STREAM_JSON_FLAGS: &str =
    "--output-format stream-json --verbose --input-format stream-json --include-partial-messages --permission-prompt-tool stdio --allow-dangerously-skip-permissions --replay-user-messages";

struct GuiProcess {
    generation: u64,
    pid: u32,
    /// Epoch ms the process was started at (the close prompts' "for 3m").
    started_at: i64,
    child: Child,
    stdin: ChildStdin,
    live: GuiLive,
}

/// What the agent of a pane is doing, read off the messages that go through
/// the pipes — so that a pane in GUI mode is an agent like any other for the
/// rest of CortX: its tab's dot and colour, the grid, the inbox, the
/// notifications (CORT-66). See [`terminal_agents`].
#[derive(Debug, Clone, Default)]
struct GuiLive {
    cwd: String,
    session_id: Option<String>,
    model: Option<String>,
    /// On a turn of the main conversation: from the prompt sent (or the
    /// first answer of a turn the agent starts by itself, on a background
    /// task's notification) to its `result`. Background work — a sub-agent,
    /// a shell, a monitor launched in the background — outlives the turn and
    /// does not keep it busy: Claude waits for you all the same, as in the
    /// TUI.
    busy: bool,
    /// Permission requests (`can_use_tool`) not answered yet, oldest first.
    /// Several can wait at once (sub-agents in parallel), and a background
    /// sub-agent's can come after the turn's `result`.
    pending: Vec<PendingRequest>,
    last_prompt: Option<String>,
    last_reply: Option<String>,
    /// The last text of this turn, whole (`last_reply` is one line of it): read aloud.
    whole_reply: Option<String>,
    last_activity: Option<i64>,
    /// Sub-agents and workflows still at work, by task id — those sent to
    /// the background go on after the turn's `result`. They keep the
    /// computer awake (`keep_awake`); a background shell or monitor does not.
    agent_tasks: std::collections::HashSet<String>,
}

/// Task types that are an agent at work (a sub-agent, a workflow).
const AGENT_TASKS: &[&str] = &["local_agent", "remote_agent", "local_workflow"];

#[derive(Debug, Clone)]
struct PendingRequest {
    request_id: String,
    tool: String,
    /// Asked by a sub-agent (`agent_id`), not the main conversation.
    from_subagent: bool,
}

/// Tools whose permission request is by nature a question to you.
const QUESTION_TOOLS: &[&str] = &["AskUserQuestion", "ExitPlanMode"];

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// The text blocks of a message's `content` (a string, or an array of blocks).
fn whole_text(content: Option<&serde_json::Value>) -> Option<String> {
    let text = match content? {
        serde_json::Value::String(s) => s.clone(),
        serde_json::Value::Array(blocks) => blocks.iter().filter_map(|b| b.get("text").and_then(|t| t.as_str())).collect::<Vec<_>>().join("\n"),
        _ => return None,
    };
    (!text.trim().is_empty()).then(|| text.trim().to_string())
}

fn text_of(content: Option<&serde_json::Value>) -> Option<String> {
    let text = match content? {
        serde_json::Value::String(s) => s.clone(),
        serde_json::Value::Array(blocks) => blocks
            .iter()
            .filter(|b| b.get("type").and_then(|t| t.as_str()) == Some("text"))
            .filter_map(|b| b.get("text").and_then(|t| t.as_str()))
            .collect::<Vec<_>>()
            .join(" "),
        _ => return None,
    };
    let line = cortx_core::agents::single_line(&text, 200);
    (!line.is_empty()).then_some(line)
}

fn str_field(value: &serde_json::Value, key: &str) -> Option<String> {
    value.get(key).and_then(|t| t.as_str()).map(str::to_owned)
}

impl GuiLive {
    /// Claude Code's `task_*` and `background_tasks_changed` messages: which
    /// sub-agents still work. Returns whether that changed.
    fn observe_task(&mut self, message: &serde_json::Value) -> bool {
        let is_agent = |t: &serde_json::Value| {
            t.get("task_type").and_then(|v| v.as_str()).is_some_and(|k| AGENT_TASKS.contains(&k))
                && t.get("ambient").and_then(|v| v.as_bool()) != Some(true)
                && t.get("skip_transcript").and_then(|v| v.as_bool()) != Some(true)
        };
        let before = self.agent_tasks.clone();
        match message.get("subtype").and_then(|t| t.as_str()).unwrap_or("") {
            // The full set of live background tasks: what it no longer names
            // has ended (a task in the foreground ends with the turn anyway).
            "background_tasks_changed" => {
                let live = message.get("tasks").and_then(|t| t.as_array()).cloned().unwrap_or_default();
                let known = std::mem::take(&mut self.agent_tasks);
                for task in &live {
                    if let Some(id) = str_field(task, "task_id") {
                        if known.contains(&id) || is_agent(task) {
                            self.agent_tasks.insert(id);
                        }
                    }
                }
            }
            "task_started" => {
                if let Some(id) = str_field(message, "task_id").filter(|_| is_agent(message)) {
                    self.agent_tasks.insert(id);
                }
            }
            "task_updated" => {
                let status = message.get("patch").and_then(|p| p.get("status")).and_then(|s| s.as_str());
                if status.is_some_and(|s| !matches!(s, "running" | "pending" | "paused")) {
                    if let Some(id) = str_field(message, "task_id") {
                        self.agent_tasks.remove(&id);
                    }
                }
            }
            "task_notification" => {
                if let Some(id) = str_field(message, "task_id") {
                    self.agent_tasks.remove(&id);
                }
            }
            _ => {}
        }
        before != self.agent_tasks
    }

    /// A message the agent wrote. Returns whether anything the rest of the
    /// app shows changed (stream deltas, many a second, change nothing).
    fn observe_out(&mut self, message: &serde_json::Value) -> bool {
        match message.get("type").and_then(|t| t.as_str()).unwrap_or("") {
            "system" if message.get("subtype").and_then(|t| t.as_str()) == Some("init") => {
                let session = str_field(message, "session_id");
                let model = str_field(message, "model");
                if let Some(cwd) = str_field(message, "cwd") {
                    self.cwd = cwd;
                }
                let changed = (session.is_some() && session != self.session_id) || (model.is_some() && model != self.model);
                if session.is_some() {
                    self.session_id = session;
                }
                if model.is_some() {
                    self.model = model;
                }
                changed
            }
            // Only with CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS. `idle` is the
            // authoritative end of everything (no turn, no background agent,
            // nothing pending). `running` is no turn start: Claude Code stays
            // — and says again, after a prompt is answered — `running` while
            // background work goes on after the `result`.
            "system" if message.get("subtype").and_then(|t| t.as_str()) == Some("session_state_changed") => {
                if message.get("state").and_then(|t| t.as_str()) != Some("idle") {
                    return false;
                }
                let changed = self.busy || !self.pending.is_empty() || !self.agent_tasks.is_empty();
                self.busy = false;
                self.pending.clear();
                self.agent_tasks.clear();
                changed
            }
            "system"
                if message
                    .get("subtype")
                    .and_then(|t| t.as_str())
                    .is_some_and(|s| s.starts_with("task_") || s == "background_tasks_changed") =>
            {
                self.observe_task(message)
            }
            // A sub-agent's message (`parent_tool_use_id`) is not the
            // conversation's: a background one goes on long after the turn's
            // `result`, and must not make it look busy again.
            "assistant" if message.get("parent_tool_use_id").is_some_and(|p| !p.is_null()) => false,
            "assistant" => {
                let reply = text_of(message.get("message").and_then(|m| m.get("content")));
                let changed = !self.busy || (reply.is_some() && reply != self.last_reply);
                self.busy = true;
                if reply.is_some() {
                    self.last_reply = reply;
                    self.whole_reply = whole_text(message.pointer("/message/content"));
                    self.last_activity = Some(now_ms());
                }
                changed
            }
            "result" => {
                // The turn is over, background work or not. A background
                // sub-agent's request outlives it: the sub-agent still waits.
                let before = self.pending.len();
                self.pending.retain(|p| p.from_subagent);
                let changed = self.busy || self.pending.len() != before;
                self.busy = false;
                self.last_activity = Some(now_ms());
                changed
            }
            "control_request" => {
                let Some(request) = message.get("request") else {
                    return false;
                };
                if request.get("subtype").and_then(|t| t.as_str()) != Some("can_use_tool") {
                    return false;
                }
                let request_id = str_field(message, "request_id").unwrap_or_default();
                self.pending.retain(|p| p.request_id != request_id);
                self.pending.push(PendingRequest {
                    request_id,
                    tool: str_field(request, "tool_name").unwrap_or_default(),
                    from_subagent: request.get("agent_id").is_some_and(|a| !a.is_null()),
                });
                true
            }
            "control_cancel_request" => self.settle(str_field(message, "request_id").as_deref()),
            _ => false,
        }
    }

    /// A permission request answered or withdrawn (all of them when the
    /// message names none).
    fn settle(&mut self, request_id: Option<&str>) -> bool {
        let before = self.pending.len();
        match request_id {
            Some(id) => self.pending.retain(|p| p.request_id != id),
            None => self.pending.clear(),
        }
        self.pending.len() != before
    }

    /// Stopped on you, whether the turn runs or not (a background
    /// sub-agent's request comes after it): a question when any request is
    /// one, a permission otherwise.
    fn needs_input(&self) -> Option<NeedsInput> {
        if self.pending.iter().any(|p| QUESTION_TOOLS.contains(&p.tool.as_str())) {
            Some(NeedsInput::Question)
        } else if self.pending.is_empty() {
            None
        } else {
            Some(NeedsInput::Permission)
        }
    }

    /// The tool waiting on you: the question when there is one, else the
    /// latest request.
    fn pending_tool(&self) -> Option<String> {
        self.pending
            .iter()
            .rev()
            .find(|p| QUESTION_TOOLS.contains(&p.tool.as_str()))
            .or_else(|| self.pending.last())
            .map(|p| p.tool.clone())
    }

    /// A message CortX sent: a prompt starts a turn, an answer to a
    /// permission request lets it go on.
    fn observe_in(&mut self, message: &serde_json::Value) -> bool {
        match message.get("type").and_then(|t| t.as_str()).unwrap_or("") {
            "user" => {
                self.busy = true;
                if let Some(prompt) = text_of(message.get("message").and_then(|m| m.get("content"))) {
                    // Dictated passages' tags are for the agent, not for the grid.
                    self.last_prompt = Some(prompt.replace("<dictated>", "").replace("</dictated>", ""));
                    self.whole_reply = None;
                }
                self.last_activity = Some(now_ms());
                true
            }
            "control_response" => {
                let id = message.get("response").and_then(|r| str_field(r, "request_id"));
                self.settle(id.as_deref())
            }
            _ => false,
        }
    }

    fn agent(&self, key: &str, pid: u32) -> TerminalAgent {
        TerminalAgent {
            terminal_id: key.to_owned(),
            provider: AgentProvider::ClaudeCode,
            state: if self.busy { AgentState::Running } else { AgentState::Waiting },
            pid,
            session_id: self.session_id.clone(),
            name: None,
            cwd: (!self.cwd.is_empty()).then(|| self.cwd.clone()),
            kind: Some("gui".to_owned()),
            details: AgentDetails {
                pending_tool: self.pending_tool(),
                last_prompt: self.last_prompt.clone(),
                last_reply: self.last_reply.clone(),
                git_branch: None,
                model: self.model.clone(),
                last_activity: self.last_activity,
                waiting_on_user: None,
                // The view knows its background tasks itself (agent-view/backgroundWork.ts).
                background_work: false,
            },
            needs_input: self.needs_input(),
        }
    }
}

/// What a pane's agent last wrote in this turn, whole.
pub fn whole_reply(key: &str) -> Option<String> {
    processes().lock().ok()?.get(key)?.live.whole_reply.clone()
}

/// The agents of the panes in GUI mode, reported with the terminals' own
/// agents (`terminal-agents`).
pub fn terminal_agents() -> Vec<TerminalAgent> {
    let Ok(procs) = processes().lock() else {
        return Vec::new();
    };
    // A pane's side chat, or an agent of yours beside it (`<pane>::side…`), is no agent of a terminal: no dot,
    // no notification of its own.
    let mut out: Vec<TerminalAgent> =
        procs.iter().filter(|(key, _)| !key.contains("::")).map(|(key, p)| p.live.agent(key, p.pid)).collect();
    out.sort_by(|a, b| a.terminal_id.cmp(&b.terminal_id));
    out
}

/// Agents of panes in GUI mode at work where `terminal_agents` does not
/// say: sub-agents still running after the turn, a side chat's turn.
pub fn agents_work_in_background() -> bool {
    let Ok(procs) = processes().lock() else {
        return false;
    };
    procs
        .iter()
        .any(|(key, p)| !p.live.agent_tasks.is_empty() || (key.contains("::") && p.live.busy && p.live.pending.is_empty()))
}

/// The panes whose agent is running, for the quit prompt: closing them
/// kills a Claude Code session exactly as closing a terminal running its TUI
/// would, so they are listed the same way (`running_terminals`).
pub fn running_terminals() -> Vec<RunningTerminal> {
    let Ok(procs) = processes().lock() else {
        return Vec::new();
    };
    let mut out: Vec<RunningTerminal> = procs
        .iter()
        // A side chat goes with its pane: the pane's own entry says enough.
        .filter(|(key, _)| !key.contains("::"))
        .map(|(key, p)| RunningTerminal {
            terminal_id: key.clone(),
            command: Some(RUNNING_LABEL.to_owned()),
            started_at: Some(p.started_at),
        })
        .collect();
    out.sort_by(|a, b| a.terminal_id.cmp(&b.terminal_id));
    out
}

/// How a running GUI agent is named in the close / quit prompts.
pub const RUNNING_LABEL: &str = "Claude Code (GUI mode)";

fn processes() -> &'static Mutex<HashMap<String, GuiProcess>> {
    static PROCS: OnceLock<Mutex<HashMap<String, GuiProcess>>> = OnceLock::new();
    PROCS.get_or_init(|| Mutex::new(HashMap::new()))
}

static GENERATION: AtomicU64 = AtomicU64::new(1);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct AgentGuiEvent {
    key: String,
    generation: u64,
    /// One stdout line, parsed.
    #[serde(skip_serializing_if = "Option::is_none")]
    message: Option<serde_json::Value>,
    /// A stdout line that is not JSON, or a stderr line.
    #[serde(skip_serializing_if = "Option::is_none")]
    text: Option<String>,
    /// The process is gone (its exit code when known).
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    exited: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    exit_code: Option<i32>,
}

/// Is this a session id (a UUID, as Claude Code makes them)? It goes on a
/// command line, so nothing else is accepted.
fn valid_session_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_hexdigit() || c == '-')
}

/// The command line for a pane: the user's command, the stream-json flags,
/// and the session to resume.
pub fn command_line(command: &str, resume: Option<&str>, permission_mode: Option<&str>) -> Result<String, String> {
    command_line_at(command, resume, None, permission_mode, false)
}

/// [`command_line`], resumed up to a message of the session (`resume_at`,
/// an assistant message's uuid) in a new session that branches off there
/// (`--fork-session`): what rewinding the conversation, or editing a prompt,
/// starts (CORT-62). The session it branches from stays as it was.
pub fn command_line_at(
    command: &str,
    resume: Option<&str>,
    resume_at: Option<&str>,
    permission_mode: Option<&str>,
    fork: bool,
) -> Result<String, String> {
    let base = command.trim();
    if base.is_empty() {
        return Err("No command to start the agent with".into());
    }
    let mut line = format!("{} {}", base, STREAM_JSON_FLAGS);
    // The mode the agent starts in (Settings > Agents). None: whatever the
    // command itself says (an alias shim may carry its own flags).
    match permission_mode.map(str::trim).filter(|m| !m.is_empty()) {
        None => {}
        Some("bypassPermissions") => line.push_str(" --dangerously-skip-permissions"),
        Some(mode @ ("default" | "acceptEdits" | "plan")) => {
            line.push_str(" --permission-mode ");
            line.push_str(mode);
        }
        Some(other) => return Err(format!("Not a permission mode: {}", other)),
    }
    if let Some(id) = resume.map(str::trim).filter(|s| !s.is_empty()) {
        if !valid_session_id(id) {
            return Err(format!("Not a session id: {}", id));
        }
        line.push_str(" --resume ");
        line.push_str(id);
        if let Some(at) = resume_at.map(str::trim).filter(|s| !s.is_empty()) {
            if !valid_session_id(at) {
                return Err(format!("Not a message id: {}", at));
            }
            line.push_str(" --resume-session-at ");
            line.push_str(at);
            line.push_str(" --fork-session");
        } else if fork {
            // A side chat: the conversation so far, in a copy of its own.
            line.push_str(" --fork-session");
        }
    }
    Ok(line)
}

/// The command without the flags that skip every permission.
fn without_bypass(command: &str) -> String {
    let mut out: Vec<&str> = Vec::new();
    let mut words = command.split_whitespace();
    while let Some(w) = words.next() {
        match w {
            "--dangerously-skip-permissions" => {}
            "--permission-mode" => {
                words.next();
            }
            _ if w.starts_with("--permission-mode=") => {}
            _ => out.push(w),
        }
    }
    out.join(" ")
}

/// The permission mode a command line starts Claude Code in, when it says
/// one (`--dangerously-skip-permissions`, `--permission-mode X`) — what the
/// view shows before the agent reports its own mode at the first prompt.
pub fn launch_mode(line: &str) -> Option<String> {
    let words: Vec<&str> = line.split_whitespace().collect();
    let mut mode = None;
    for (i, w) in words.iter().enumerate() {
        if *w == "--dangerously-skip-permissions" {
            mode = Some("bypassPermissions".to_string());
        } else if *w == "--permission-mode" {
            if let Some(next) = words.get(i + 1) {
                mode = Some(next.to_string());
            }
        } else if let Some(m) = w.strip_prefix("--permission-mode=") {
            mode = Some(m.to_string());
        }
    }
    mode
}

/// The command with the CortX alias at its head replaced by what it runs
/// (`cc --foo` → `claude --dangerously-skip-permissions --foo`), as the
/// `cortx init` function `cc() { claude --dangerously-skip-permissions "$@"; }`
/// would. Aliases of aliases are followed, a loop is not (`claude` aliased to
/// `claude --verbose` expands once).
pub fn expand_alias(command: &str, lookup: impl Fn(&str) -> Option<String>) -> String {
    let mut line = command.trim().to_string();
    let mut seen: Vec<String> = Vec::new();
    for _ in 0..8 {
        let (head, rest) = match line.split_once(char::is_whitespace) {
            Some((h, r)) => (h.to_string(), r.trim_start().to_string()),
            None => (line.clone(), String::new()),
        };
        if seen.contains(&head) {
            break;
        }
        match lookup(&head).map(|c| c.trim().to_string()).filter(|c| !c.is_empty()) {
            Some(expansion) => {
                seen.push(head);
                line = if rest.is_empty() { expansion } else { format!("{} {}", expansion, rest) };
            }
            None => break,
        }
    }
    line
}

pub(crate) fn shell_command(line: &str) -> Command {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let mut cmd = Command::new("cmd");
        // As is: `args` would escape the quotes around a path with a space,
        // and the program would read them as part of it. `/S` takes the outer
        // pair off and leaves the rest alone.
        cmd.raw_arg(format!("/D /S /C \"{line}\""));
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
        cmd
    }
    #[cfg(not(target_os = "windows"))]
    {
        // `exec`: the pid is the agent's own, not a shell's around it.
        let mut cmd = Command::new("sh");
        cmd.args(["-c", &format!("exec {}", line)]);
        cmd
    }
}

/// The environment of a terminal the user would open (their `~/.zshrc`
/// read), not only the one CortX was launched with: launched from the Dock,
/// that one lacks what the rc files add, and the agent's tools would not find
/// `bun`, Homebrew's `python3`… Its PATH comes first, in its own order, then
/// CortX's; the project's local bins before both.
pub(crate) fn apply_user_env(cmd: &mut Command, cwd: &str) {
    let shell_env = cortx_core::command_builder::user_shell_env();
    if let Some(env) = shell_env {
        for (name, value) in env {
            if name != "PATH" {
                cmd.env(name, value);
            }
        }
    }
    let own_path = std::env::var("PATH").unwrap_or_default();
    let path = match shell_env.and_then(|env| env.get("PATH")) {
        Some(shell_path) => cortx_core::command_builder::run_path_from(cwd, shell_path, Some(&own_path)),
        None => cortx_core::command_builder::run_path(cwd, &own_path),
    };
    cmd.env("PATH", path);
}

/// What a `!` command of the agent view printed.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellOutput {
    pub stdout: String,
    pub stderr: String,
    pub code: Option<i32>,
    pub timed_out: bool,
}

/// As Claude Code keeps a command's output: its end matters most.
const SHELL_OUTPUT_MAX: usize = 30_000;
const SHELL_TIMEOUT_SECS: u64 = 120;

fn capped(bytes: &[u8]) -> String {
    let text = String::from_utf8_lossy(bytes);
    let text = text.trim_end_matches(['\n', '\r']);
    let count = text.chars().count();
    if count <= SHELL_OUTPUT_MAX {
        return text.to_string();
    }
    let tail: String = text.chars().skip(count - SHELL_OUTPUT_MAX).collect();
    format!("[… {} characters cut]\n{}", count - SHELL_OUTPUT_MAX, tail)
}

/// Run a `!` command of the agent view (Claude Code's bash mode) in the
/// session's folder, with the user's shell and environment. Its output goes
/// into the conversation as Claude Code's own `!` puts it there.
#[tauri::command]
pub async fn agent_gui_shell(cwd: String, command: String) -> Result<ShellOutput, String> {
    tauri::async_runtime::spawn_blocking(move || run_shell(&cwd, &command))
        .await
        .map_err(|e| e.to_string())?
}

fn run_shell(cwd: &str, command: &str) -> Result<ShellOutput, String> {
    #[cfg(target_os = "windows")]
    let mut cmd = {
        use std::os::windows::process::CommandExt;
        let mut cmd = Command::new("powershell.exe");
        cmd.args(["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", command]);
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
        cmd
    };
    #[cfg(not(target_os = "windows"))]
    let mut cmd = {
        use std::os::unix::process::CommandExt;
        let shell = std::env::var("SHELL")
            .ok()
            .filter(|s| std::path::Path::new(s.trim()).is_absolute())
            .unwrap_or_else(|| "/bin/sh".to_string());
        let mut cmd = Command::new(shell.trim());
        cmd.args(["-c", command]);
        // A group of its own: a timeout stops what it started too.
        cmd.process_group(0);
        cmd
    };
    if !cwd.trim().is_empty() {
        cmd.current_dir(cwd);
    }
    apply_user_env(&mut cmd, cwd);
    for var in ["CLAUDECODE", "CLAUDE_CODE_CHILD_SESSION", "CLAUDE_CODE_ENTRYPOINT", "CLAUDE_CODE_SSE_PORT"] {
        cmd.env_remove(var);
    }
    cmd.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = cmd.spawn().map_err(|e| format!("Could not run the command: {}", e))?;
    let read = |pipe: Option<Box<dyn std::io::Read + Send>>| {
        std::thread::spawn(move || {
            let mut buf = Vec::new();
            if let Some(mut pipe) = pipe {
                let _ = std::io::Read::read_to_end(&mut pipe, &mut buf);
            }
            buf
        })
    };
    let out = read(child.stdout.take().map(|p| Box::new(p) as Box<dyn std::io::Read + Send>));
    let err = read(child.stderr.take().map(|p| Box::new(p) as Box<dyn std::io::Read + Send>));
    let started = std::time::Instant::now();
    let mut timed_out = false;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Some(status),
            Ok(None) if started.elapsed().as_secs() >= SHELL_TIMEOUT_SECS => {
                timed_out = true;
                #[cfg(not(target_os = "windows"))]
                {
                    let _ = Command::new("kill").args(["-KILL", "--", &format!("-{}", child.id())]).status();
                }
                let _ = child.kill();
                break child.wait().ok();
            }
            Ok(None) => std::thread::sleep(std::time::Duration::from_millis(50)),
            Err(e) => return Err(e.to_string()),
        }
    };
    let stdout = capped(&out.join().unwrap_or_default());
    let mut stderr = capped(&err.join().unwrap_or_default());
    if timed_out {
        if !stderr.is_empty() {
            stderr.push('\n');
        }
        stderr.push_str(&format!("Stopped after {} s", SHELL_TIMEOUT_SECS));
    }
    Ok(ShellOutput { stdout, stderr, code: status.and_then(|s| s.code()), timed_out })
}

/// The Claude Code subcommands the agent view's panels run (`/plugins`,
/// `/skills`): listing, turning on and off, installing. Nothing else.
const CLAUDE_CLI_ALLOWED: &[&[&str]] = &[
    &["plugin", "list"],
    &["plugin", "enable"],
    &["plugin", "disable"],
    &["plugin", "install"],
    &["plugin", "uninstall"],
    &["plugin", "update"],
    &["plugin", "marketplace", "list"],
    &["plugin", "marketplace", "update"],
    &["plugin", "marketplace", "add"],
    &["plugin", "marketplace", "remove"],
    &["edit-skill-overrides"],
    // `/login`, `/logout`, `/status`: the account panel. Signing in itself
    // is a browser flow, run in the pane's terminal.
    &["auth", "status"],
    &["auth", "logout"],
];

/// An argument the panels may pass: a word, a plugin id, a flag, or a
/// marketplace's source (`owner/repo`, a URL, a folder — spaces and `\`
/// allowed, quoted on the line by [`quote_cli_arg`]). Nothing a shell would
/// read as more than text: no quote, no `%` `^` `&` `|` `<` `>` `$` `` ` ``,
/// no control character.
fn safe_cli_arg(arg: &str) -> bool {
    if arg.is_empty() || arg.len() > 400 {
        return false;
    }
    // Flags: only those the panels use.
    if arg.starts_with('-') {
        return matches!(arg, "--json" | "--text" | "--available" | "--scope");
    }
    arg.chars().all(|c| !c.is_control() && !"\"'%^&|<>$`!;(){}*?~#".contains(c))
}

/// One argument on the line `shell_command` runs: quoted when it holds a
/// space or a `\` (single quotes for `sh`, double quotes for `cmd`).
fn quote_cli_arg(arg: &str) -> String {
    if !arg.contains(' ') && !arg.contains('\\') {
        return arg.to_string();
    }
    if cfg!(windows) {
        format!("\"{}\"", arg)
    } else {
        format!("'{}'", arg)
    }
}

/// A folder given to `--add-dir` (`/add-dir`): an absolute path, nothing a
/// shell would read as more than text.
fn safe_dir_arg(dir: &str) -> bool {
    let b = dir.as_bytes();
    let drive = b.len() >= 3 && b[0].is_ascii_alphabetic() && b[1] == b':' && (b[2] == b'\\' || b[2] == b'/');
    let absolute = std::path::Path::new(dir).is_absolute() || dir.starts_with('/') || drive;
    absolute && dir.len() <= 1000 && dir.chars().all(|c| !c.is_control() && !"\"'%^&|<>$`!;*?#".contains(c))
}

/// An agent's name as `--agent` takes it (`Explore`, `code-reviewer`,
/// `plugin:agent`): nothing a shell would read as more than a word.
fn safe_agent_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 200
        && !name.starts_with('-')
        && name.chars().all(|c| c.is_ascii_alphanumeric() || "-_:.".contains(c))
}

/// A path on the line `shell_command` runs, always quoted.
fn quote_path_arg(dir: &str) -> String {
    if cfg!(windows) {
        format!("\"{}\"", dir)
    } else {
        format!("'{}'", dir)
    }
}

fn allowed_claude_cli(args: &[String]) -> bool {
    args.iter().all(|a| safe_cli_arg(a))
        && CLAUDE_CLI_ALLOWED
            .iter()
            .any(|prefix| args.len() >= prefix.len() && prefix.iter().zip(args).all(|(p, a)| p == a))
}

/// Run `claude <args>` in the session's folder (the user's environment, as
/// the agent has it), `stdin` given to it: what the panels of the agent view
/// read and change — the plugins (`claude plugin list --json`, `enable`…),
/// a skill's state (`claude edit-skill-overrides --json`).
#[tauri::command]
pub async fn agent_claude_cli(cwd: String, args: Vec<String>, stdin: Option<String>) -> Result<ShellOutput, String> {
    if !allowed_claude_cli(&args) {
        return Err(format!("Not a command the agent view runs: claude {}", args.join(" ")));
    }
    tauri::async_runtime::spawn_blocking(move || run_claude_cli(&cwd, &args, stdin.as_deref()))
        .await
        .map_err(|e| e.to_string())?
}

fn run_claude_cli(cwd: &str, args: &[String], input: Option<&str>) -> Result<ShellOutput, String> {
    let line = format!("claude {}", args.iter().map(|a| quote_cli_arg(a)).collect::<Vec<_>>().join(" "));
    let mut cmd = shell_command(&line);
    if !cwd.trim().is_empty() {
        cmd.current_dir(cwd);
    }
    apply_user_env(&mut cmd, cwd);
    for var in ["CLAUDECODE", "CLAUDE_CODE_CHILD_SESSION", "CLAUDE_CODE_ENTRYPOINT", "CLAUDE_CODE_SSE_PORT", "NODE_OPTIONS"] {
        cmd.env_remove(var);
    }
    cmd.stdin(if input.is_some() { Stdio::piped() } else { Stdio::null() })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = cmd.spawn().map_err(|e| format!("Could not run `{}`: {}", line, e))?;
    if let (Some(text), Some(mut pipe)) = (input, child.stdin.take()) {
        let _ = std::io::Write::write_all(&mut pipe, text.as_bytes());
    }
    let output = child.wait_with_output().map_err(|e| e.to_string())?;
    Ok(ShellOutput {
        stdout: String::from_utf8_lossy(&output.stdout).trim_end().to_string(),
        stderr: capped(&output.stderr),
        code: output.status.code(),
        timed_out: false,
    })
}

fn emit(app: &AppHandle, event: AgentGuiEvent) {
    let _ = app.emit("agent-gui", event);
}

/// What `agent_gui_start` gives back: the generation the process's events
/// carry, and the permission mode its command line starts it in.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentGuiStarted {
    pub generation: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub permission_mode: Option<String>,
    /// Started with Claude in Chrome.
    pub chrome: bool,
}

/// Claude Code's own choice for Claude in Chrome (`/chrome` › Enabled by
/// default): `claudeInChromeDefaultEnabled` in its global config,
/// `~/.claude.json` (or `$CLAUDE_CONFIG_DIR/.claude.json`).
pub fn chrome_enabled_by_default() -> bool {
    let file = match std::env::var_os("CLAUDE_CONFIG_DIR").filter(|d| !d.is_empty()) {
        Some(dir) => std::path::PathBuf::from(dir).join(".claude.json"),
        None => match std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).filter(|h| !h.is_empty()) {
            Some(home) => std::path::PathBuf::from(home).join(".claude.json"),
            None => return false,
        },
    };
    std::fs::read_to_string(file)
        .ok()
        .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok())
        .and_then(|v| v.get("claudeInChromeDefaultEnabled").and_then(|b| b.as_bool()))
        .unwrap_or(false)
}

/// Is Claude in Chrome on by default for this user (the GUI's `/chrome` panel)?
#[tauri::command]
pub fn agent_gui_chrome_default() -> bool {
    chrome_enabled_by_default()
}

/// Start the agent of a pane (stopping the one it had). Returns the
/// generation its events will carry.
#[tauri::command]
pub fn agent_gui_start(
    app: AppHandle,
    state: tauri::State<crate::AppState>,
    key: String,
    cwd: String,
    command: String,
    resume: Option<String>,
    permission_mode: Option<String>,
    resume_at: Option<String>,
    task_list: Option<bool>,
    fork: Option<bool>,
    chrome: Option<bool>,
    add_dirs: Option<Vec<String>>,
    agent: Option<String>,
    orchestrator: Option<bool>,
) -> Result<AgentGuiStarted, String> {
    stop(&key);
    let launch = orchestrator.unwrap_or(false).then(|| crate::orchestrator::launch(&app, &key)).transpose()?;
    // A session nobody wrote in yet cannot be resumed (CORT-66): Claude Code
    // stops on "No conversation found". A new one is started instead.
    let resume = resume.filter(|id| {
        let projects = state.agents.settings().claude_dir().join("projects");
        let ok = cortx_core::agents::claude_code::session_has_conversation(&projects, id);
        if !ok {
            log::info!("Agent GUI {}: session {} has no conversation yet, starting a new one", key, id);
        }
        ok
    });
    // `cc`, `ccd`…: CortX's own aliases are shell functions, which the
    // non-interactive shell below does not have — `cc` would be the system's
    // C compiler there (clang on macOS), handed Claude Code's flags.
    let aliases = state.storage.get_all_aliases();
    let command = expand_alias(&command, |name| {
        aliases
            .iter()
            .find(|a| a.name == name && a.alias_type == "function" && !a.command.contains('\n'))
            .map(|a| a.command.clone())
    });
    // The orchestrator asks before anything but its own tools, whatever the
    // command and the settings start the other agents with.
    let (command, permission_mode, chrome) = match &launch {
        Some(_) => (without_bypass(&command), Some("default".to_string()), Some(false)),
        None => (command, permission_mode, chrome),
    };
    // Resuming up to a message only makes sense with the session it is in.
    let resume_at = resume_at.filter(|_| resume.is_some());
    let mut line = command_line_at(&command, resume.as_deref(), resume_at.as_deref(), permission_mode.as_deref(), fork.unwrap_or(false))?;
    // Claude in Chrome: its interactive mode turns it on from the user's own
    // choice (`/chrome` › Enabled by default), stream-json mode never does —
    // it takes `--chrome`. Unset here: that same choice.
    // Unset and off: no flag (an alias of yours may carry its own).
    let chrome_on = chrome.unwrap_or_else(chrome_enabled_by_default);
    if chrome_on {
        line.push_str(" --chrome");
    } else if chrome == Some(false) {
        line.push_str(" --no-chrome");
    }
    // `/add-dir`: more folders Claude may work in, for this process.
    for dir in add_dirs.unwrap_or_default() {
        if !safe_dir_arg(&dir) {
            return Err(format!("Not a folder CortX can pass on: {}", dir));
        }
        line.push_str(" --add-dir ");
        line.push_str(&quote_path_arg(&dir));
    }
    // An agent you start beside the conversation, as one of Claude Code's.
    if let Some(name) = agent.filter(|a| !a.is_empty()) {
        if !safe_agent_name(&name) {
            return Err(format!("Not an agent CortX can start: {}", name));
        }
        line.push_str(" --agent ");
        line.push_str(&name);
    }
    if let Some(l) = &launch {
        line.push_str(&l.flags);
    }
    let mut cmd = shell_command(&line);
    if !cwd.trim().is_empty() {
        cmd.current_dir(&cwd);
    }
    apply_user_env(&mut cmd, &cwd);
    // As in the terminals: whoever launched CortX must not make the agent
    // believe it is somebody's child session.
    for var in ["CLAUDECODE", "CLAUDE_CODE_CHILD_SESSION", "CLAUDE_CODE_ENTRYPOINT", "CLAUDE_CODE_SSE_PORT", "NODE_OPTIONS"] {
        cmd.env_remove(var);
    }
    // What the TypeScript Agent SDK sets: the CLI knows it is driven by a
    // program, not a person at a terminal.
    cmd.env("CLAUDE_CODE_ENTRYPOINT", "sdk-ts");
    cmd.env("CORTX_AGENT_GUI", "1");
    // File checkpoints, as Claude Code's TUI keeps them: what lets the view
    // restore the code to before a prompt (`rewind_files`).
    cmd.env("CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING", "true");
    // The task-list tools (TaskCreate, TaskUpdate…) that recent models are
    // no longer offered by default: the Claude desktop app keeps them, and
    // the view pins the list over the composer.
    if task_list.unwrap_or(true) {
        cmd.env("CLAUDE_CODE_ENABLE_TODO_TOOLS", "1");
    }
    // Claude in Chrome: driven by a program, Claude Code connects to the
    // extension at its start only with this (its own words: "connects Chrome
    // at start-up only with --chrome or with CLAUDE_CODE_ENABLE_CFC=1").
    if chrome_on {
        cmd.env("CLAUDE_CODE_ENABLE_CFC", "1");
    }
    for (name, value) in launch.iter().flat_map(|l| &l.env) {
        cmd.env(name, value);
    }
    cmd.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Could not start `{}`: {}", command.trim(), e))?;
    let pid = child.id();
    let stdin = child.stdin.take().ok_or("No stdin")?;
    let stdout = child.stdout.take().ok_or("No stdout")?;
    let stderr = child.stderr.take();
    let generation = GENERATION.fetch_add(1, Ordering::Relaxed);

    processes()
        .lock()
        .map_err(|e| e.to_string())?
        .insert(
            key.clone(),
            GuiProcess { generation, pid, started_at: now_ms(), child, stdin, live: GuiLive { cwd: cwd.clone(), ..Default::default() } },
        );
    crate::refresh_terminal_agents(&app);

    // stdout: one JSON message per line.
    {
        let app = app.clone();
        let key = key.clone();
        std::thread::Builder::new()
            .name("cortx-agent-gui-out".into())
            .spawn(move || {
                let reader = BufReader::new(stdout);
                for line in reader.lines() {
                    let Ok(line) = line else { break };
                    let trimmed = line.trim();
                    if trimmed.is_empty() {
                        continue;
                    }
                    let (message, text) = match serde_json::from_str::<serde_json::Value>(trimmed) {
                        Ok(v) => (Some(v), None),
                        Err(_) => (None, Some(line)),
                    };
                    if let Some(message) = &message {
                        let (changed, session) = processes()
                            .lock()
                            .ok()
                            .map(|mut p| match p.get_mut(&key) {
                                Some(proc) if proc.generation == generation => (proc.live.observe_out(message), proc.live.session_id.clone()),
                                _ => (false, None),
                            })
                            .unwrap_or((false, None));
                        if crate::orchestrator::is_own(&key) {
                            crate::orchestrator::observe(&app, message);
                        }
                        if changed {
                            if let Some(id) = &session {
                                remember_gui_session(&app, id);
                            }
                            crate::refresh_terminal_agents(&app);
                        }
                        // After each turn: the session shows in Claude Code's
                        // own `/resume` at once, while it is still open here
                        // (marked in place, beside Claude Code's appends).
                        if message.get("type").and_then(|t| t.as_str()) == Some("result") {
                            if let Some(id) = session.clone() {
                                let app = app.clone();
                                std::thread::spawn(move || mark_for_resume(&app, &id));
                            }
                        }
                    }
                    emit(&app, AgentGuiEvent { key: key.clone(), generation, message, text, exited: false, exit_code: None });
                }
                // The pipe closed: the process is ending. Reap it — unless a
                // newer one took its place meanwhile.
                let taken = processes().lock().ok().and_then(|mut p| {
                    if p.get(&key).map(|x| x.generation) == Some(generation) {
                        p.remove(&key)
                    } else {
                        None
                    }
                });
                let exit_code = taken.and_then(|mut proc| proc.child.wait().ok().and_then(|s| s.code()));
                emit(&app, AgentGuiEvent { key, generation, message: None, text: None, exited: true, exit_code });
                crate::refresh_terminal_agents(&app);
                release_gui_sessions(&app);
            })
            .map_err(|e| e.to_string())?;
    }

    // stderr: shown in the view when something goes wrong.
    if let Some(stderr) = stderr {
        let app = app.clone();
        let key = key.clone();
        let _ = std::thread::Builder::new().name("cortx-agent-gui-err".into()).spawn(move || {
            for line in BufReader::new(stderr).lines() {
                let Ok(line) = line else { break };
                if line.trim().is_empty() {
                    continue;
                }
                emit(&app, AgentGuiEvent { key: key.clone(), generation, message: None, text: Some(line), exited: false, exit_code: None });
            }
        });
    }

    log::info!("Agent GUI {} started (pid {}, generation {})", key, pid, generation);
    Ok(AgentGuiStarted { generation, permission_mode: launch_mode(&line), chrome: chrome_on })
}

/// Write one message (a JSON line) to the agent of a pane.
#[tauri::command]
pub fn agent_gui_send(app: AppHandle, key: String, line: String) -> Result<(), String> {
    let changed = {
        let mut procs = processes().lock().map_err(|e| e.to_string())?;
        let proc = procs.get_mut(&key).ok_or("The agent is not running")?;
        let one_line = line.replace('\n', " ");
        proc.stdin
            .write_all(one_line.as_bytes())
            .and_then(|_| proc.stdin.write_all(b"\n"))
            .and_then(|_| proc.stdin.flush())
            .map_err(|e| format!("Could not write to the agent: {}", e))?;
        serde_json::from_str::<serde_json::Value>(&line)
            .map(|message| proc.live.observe_in(&message))
            .unwrap_or(false)
    };
    if changed {
        crate::refresh_terminal_agents(&app);
    }
    Ok(())
}

/// Can this session be resumed — has anyone written in it yet? A session
/// switched between the GUI and the TUI before its first message has nothing
/// to resume (CORT-66).
#[tauri::command]
pub fn agent_session_has_conversation(state: tauri::State<crate::AppState>, session_id: String) -> bool {
    if !valid_session_id(&session_id) {
        return false;
    }
    let projects = state.agents.settings().claude_dir().join("projects");
    cortx_core::agents::claude_code::session_has_conversation(&projects, &session_id)
}

/// Is the agent of a pane running? Its generation when it is.
#[tauri::command]
pub fn agent_gui_running(key: String) -> Option<u64> {
    processes().lock().ok()?.get(&key).map(|p| p.generation)
}

fn stop(key: &str) {
    let proc = processes().lock().ok().and_then(|mut p| p.remove(key));
    if let Some(mut proc) = proc {
        log::info!("Agent GUI {} stopped (pid {})", key, proc.pid);
        let _ = cortx_core::runtime_state::kill_pid_tree(proc.pid);
        let _ = proc.child.kill();
        let _ = proc.child.wait();
    }
}

/// Stop the agent of a pane (closing the pane, switching it to the TUI).
#[tauri::command]
pub fn agent_gui_stop(app: AppHandle, key: String) {
    stop(&key);
    crate::refresh_terminal_agents(&app);
    release_gui_sessions(&app);
}

// ---------------------------------------------------------------------------
// The agent view's sessions in Claude Code's own `/resume`
//
// Claude Code started in stream-json (what an agent view runs) writes its
// transcript as started by the SDK (`"entrypoint":"sdk-cli"`), and the
// terminal's `/resume` leaves those out. So the sessions of agent views are
// remembered (`<app data>/agents/gui-sessions.txt`) and, once no agent view
// has them open any more — the pane closed, CortX quit, or at the next
// start — marked as started from the terminal: they show in `/resume`.
// ---------------------------------------------------------------------------

fn gui_sessions_file(app: &AppHandle) -> Option<std::path::PathBuf> {
    use tauri::Manager;
    let state = app.try_state::<crate::AppState>()?;
    Some(state.storage.app_dir().join("agents").join("gui-sessions.txt"))
}

fn read_gui_sessions(file: &std::path::Path) -> Vec<String> {
    std::fs::read_to_string(file).map(|t| t.lines().map(str::trim).filter(|l| valid_session_id(l)).map(String::from).collect()).unwrap_or_default()
}

/// A session an agent view runs, to mark once it is closed.
fn remember_gui_session(app: &AppHandle, id: &str) {
    static SEEN: OnceLock<Mutex<std::collections::HashSet<String>>> = OnceLock::new();
    let seen = SEEN.get_or_init(Default::default);
    if !valid_session_id(id) || !seen.lock().map(|mut s| s.insert(id.to_string())).unwrap_or(false) {
        return;
    }
    let Some(file) = gui_sessions_file(app) else { return };
    let mut ids = read_gui_sessions(&file);
    if !ids.iter().any(|x| x == id) {
        ids.push(id.to_string());
        if let Some(dir) = file.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        let _ = std::fs::write(&file, ids.join("\n") + "\n");
    }
}

/// Mark one session for Claude Code's `/resume` (see `mark_session_interactive`).
fn mark_for_resume(app: &AppHandle, id: &str) {
    use tauri::Manager;
    let Some(state) = app.try_state::<crate::AppState>() else { return };
    let projects = state.agents.settings().claude_dir().join("projects");
    if let Some(path) = cortx_core::agents::claude_code::find_transcript(&projects, id) {
        if let Err(e) = cortx_core::agents::claude_code::mark_session_interactive(&path) {
            log::warn!("Could not mark session {} for /resume: {}", id, e);
        }
    }
}

/// Mark the remembered sessions no agent view has open any more, and forget them.
pub fn release_gui_sessions(app: &AppHandle) {
    use tauri::Manager;
    let Some(file) = gui_sessions_file(app) else { return };
    let ids = read_gui_sessions(&file);
    if ids.is_empty() {
        return;
    }
    let Some(state) = app.try_state::<crate::AppState>() else { return };
    let projects = state.agents.settings().claude_dir().join("projects");
    let open: Vec<String> = processes().lock().map(|p| p.values().filter_map(|x| x.live.session_id.clone()).collect()).unwrap_or_default();
    let mut kept = Vec::new();
    for id in ids {
        if open.contains(&id) {
            kept.push(id);
            continue;
        }
        if let Some(path) = cortx_core::agents::claude_code::find_transcript(&projects, &id) {
            if let Err(e) = cortx_core::agents::claude_code::mark_session_interactive(&path) {
                log::warn!("Could not mark session {} for /resume: {}", id, e);
                kept.push(id);
            }
        }
    }
    let _ = if kept.is_empty() { std::fs::remove_file(&file) } else { std::fs::write(&file, kept.join("\n") + "\n") };
}

/// Every agent, at quit.
pub fn stop_all() {
    let keys: Vec<String> = processes().lock().map(|p| p.keys().cloned().collect()).unwrap_or_default();
    for key in keys {
        stop(&key);
    }
}

/// The git branch of a directory, read from `.git/HEAD` (walking up, a
/// worktree's `.git` file followed) — for the agent view's side panel. A
/// detached HEAD gives its short hash; no repository, nothing.
pub fn git_branch_of(dir: &std::path::Path) -> Option<String> {
    let mut cur = Some(dir);
    while let Some(d) = cur {
        let dot_git = d.join(".git");
        let git_dir = if dot_git.is_dir() {
            Some(dot_git)
        } else if dot_git.is_file() {
            std::fs::read_to_string(&dot_git)
                .ok()
                .and_then(|s| s.trim().strip_prefix("gitdir:").map(|p| d.join(p.trim())))
        } else {
            None
        };
        if let Some(git_dir) = git_dir {
            let head = std::fs::read_to_string(git_dir.join("HEAD")).ok()?;
            let head = head.trim();
            return Some(match head.strip_prefix("ref: refs/heads/") {
                Some(branch) => branch.to_string(),
                None => head.chars().take(7).collect(),
            });
        }
        cur = d.parent();
    }
    None
}

#[tauri::command]
pub fn agent_gui_git_branch(cwd: String) -> Option<String> {
    if cwd.trim().is_empty() {
        return None;
    }
    git_branch_of(std::path::Path::new(&cwd))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn add_dir_takes_plain_absolute_folders() {
        assert!(safe_dir_arg("/Users/me/dev/other project"));
        assert!(safe_dir_arg("C:\\Users\\me\\dev\\other"));
        assert!(!safe_dir_arg("relative/folder"));
        assert!(!safe_dir_arg("/tmp/x'; rm -rf ~"));
        assert!(!safe_dir_arg("/tmp/$(whoami)"));
        assert!(!safe_dir_arg("C:\\%PATH%"));
    }

    #[cfg(not(target_os = "windows"))]
    #[test]
    fn only_the_panels_claude_commands_run() {
        let args = |s: &str| s.split(' ').map(String::from).collect::<Vec<_>>();
        assert!(allowed_claude_cli(&args("plugin list --json --available")));
        assert!(allowed_claude_cli(&args("plugin enable zinc@synced --scope user --json")));
        assert!(allowed_claude_cli(&args("edit-skill-overrides --json")));
        assert!(!allowed_claude_cli(&args("mcp add evil")));
        assert!(!allowed_claude_cli(&args("plugin install x;rm")));
        assert!(!allowed_claude_cli(&args("-p hello")));
        assert!(allowed_claude_cli(&args("plugin marketplace add anthropics/claude-plugins-official")));
        assert!(allowed_claude_cli(&["plugin".into(), "marketplace".into(), "add".into(), "C:\\Users\\me\\My plugins".into()]));
        assert!(!allowed_claude_cli(&args("plugin marketplace add $(rm)")));
        assert!(!allowed_claude_cli(&["plugin".into(), "marketplace".into(), "add".into(), "a'b".into()]));
        assert!(!allowed_claude_cli(&args("plugin install x --dangerous")));
        assert!(allowed_claude_cli(&args("auth status --json")));
        assert!(allowed_claude_cli(&args("auth status --text")));
        assert!(allowed_claude_cli(&args("auth logout")));
        assert!(!allowed_claude_cli(&args("auth login")));
        assert!(!allowed_claude_cli(&args("setup-token")));
        assert_eq!(quote_cli_arg("a b"), if cfg!(windows) { "\"a b\"" } else { "'a b'" });
    }

    #[test]
    fn shell_runs_in_the_folder_and_splits_its_output() {
        let dir = std::env::temp_dir();
        let out = run_shell(dir.to_str().unwrap(), "pwd; echo oops >&2; exit 3").unwrap();
        assert_eq!(std::fs::canonicalize(&out.stdout).unwrap(), std::fs::canonicalize(&dir).unwrap());
        assert_eq!(out.stderr, "oops");
        assert_eq!(out.code, Some(3));
        assert!(!out.timed_out);
    }

    #[test]
    fn long_output_keeps_its_end() {
        let text = format!("{}END", "x".repeat(SHELL_OUTPUT_MAX + 10));
        let out = capped(text.as_bytes());
        assert!(out.starts_with("[… 13 characters cut]"));
        assert!(out.ends_with("END"));
    }

    #[test]
    fn command_line_resumes_up_to_a_message_in_a_branch() {
        let id = "aaaa1111-0000-4000-8000-000000000001";
        let at = "bbbb2222-0000-4000-8000-000000000002";
        assert_eq!(
            command_line_at("claude", Some(id), Some(at), None, false).unwrap(),
            format!("claude {} --resume {} --resume-session-at {} --fork-session", STREAM_JSON_FLAGS, id, at)
        );
        // Without a session to resume, there is nothing to stop in.
        assert_eq!(command_line_at("claude", None, Some(at), None, false).unwrap(), format!("claude {}", STREAM_JSON_FLAGS));
        assert!(command_line_at("claude", Some(id), None, None, true).unwrap().ends_with(&format!("--resume {} --fork-session", id)));
        assert!(command_line_at("claude", Some(id), Some("x; y"), None, false).is_err());
    }

    #[test]
    fn an_agent_name_is_one_plain_word() {
        for ok in ["Explore", "code-reviewer", "my-plugin:reviewer", "v1.2_x"] {
            assert!(safe_agent_name(ok), "{ok}");
        }
        for bad in ["", "--help", "a b", "a;b", "$(x)", "a\"b", "a%b"] {
            assert!(!safe_agent_name(bad), "{bad}");
        }
    }

    #[test]
    fn launch_mode_reads_the_command_line() {
        assert_eq!(launch_mode("claude --dangerously-skip-permissions --output-format stream-json").as_deref(), Some("bypassPermissions"));
        assert_eq!(launch_mode("claude --permission-mode plan").as_deref(), Some("plan"));
        assert_eq!(launch_mode("claude --permission-mode=acceptEdits").as_deref(), Some("acceptEdits"));
        assert_eq!(launch_mode(&command_line("claude", None, None).unwrap()), None);
    }

    /// A path with a space reaches the program whole, its quotes not part of it.
    #[cfg(windows)]
    #[test]
    fn a_quoted_path_goes_through_cmd_as_written() {
        let dir = tempfile::tempdir().unwrap();
        let script = dir.path().join("say.cmd");
        std::fs::write(&script, "@echo [%~1] [%~2]\r\n").unwrap();
        let mut cmd = shell_command("say.cmd --add-dir \"C:\\My Folder\\x\"");
        let out = cmd.current_dir(dir.path()).output().unwrap();
        assert_eq!(String::from_utf8_lossy(&out.stdout).trim(), "[--add-dir] [C:\\My Folder\\x]");
    }

    #[test]
    fn the_orchestrator_never_starts_in_bypass() {
        assert_eq!(without_bypass("claude --dangerously-skip-permissions --debug"), "claude --debug");
        assert_eq!(without_bypass("claude --permission-mode bypassPermissions -v"), "claude -v");
        assert_eq!(without_bypass("claude"), "claude");
    }

    #[test]
    fn expand_alias_follows_cortx_aliases() {
        let lookup = |name: &str| match name {
            "cc" => Some("claude --dangerously-skip-permissions".to_string()),
            "ccd" => Some("cc --debug".to_string()),
            "claude" => Some("claude --verbose".to_string()),
            _ => None,
        };
        assert_eq!(expand_alias("cc", lookup), "claude --verbose --dangerously-skip-permissions");
        assert_eq!(expand_alias("ccd --x", lookup), "claude --verbose --dangerously-skip-permissions --debug --x");
        assert_eq!(expand_alias("  /usr/local/bin/claude ", lookup), "/usr/local/bin/claude");
        assert_eq!(expand_alias("codex", lookup), "codex");
    }

    #[test]
    fn git_branch_from_head() {
        let dir = std::env::temp_dir().join(format!("cortx-git-branch-{}", std::process::id()));
        let sub = dir.join("src").join("deep");
        std::fs::create_dir_all(&sub).unwrap();
        std::fs::create_dir_all(dir.join(".git")).unwrap();
        std::fs::write(dir.join(".git").join("HEAD"), "ref: refs/heads/feature/x\n").unwrap();
        assert_eq!(git_branch_of(&sub).as_deref(), Some("feature/x"));
        std::fs::write(dir.join(".git").join("HEAD"), "0123456789abcdef\n").unwrap();
        assert_eq!(git_branch_of(&dir).as_deref(), Some("0123456"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn command_line_appends_the_flags_and_the_session() {
        assert_eq!(command_line("cc", None, None).unwrap(), format!("cc {}", STREAM_JSON_FLAGS));
        assert_eq!(
            command_line("claude", Some("aaaa1111-0000-4000-8000-000000000001"), None).unwrap(),
            format!("claude {} --resume aaaa1111-0000-4000-8000-000000000001", STREAM_JSON_FLAGS)
        );
        assert!(command_line("claude", Some("x; rm -rf /"), None).is_err());
        assert!(command_line("  ", None, None).is_err());
    }

    #[test]
    fn command_line_carries_the_permission_mode() {
        assert_eq!(
            command_line("claude", None, Some("bypassPermissions")).unwrap(),
            format!("claude {} --dangerously-skip-permissions", STREAM_JSON_FLAGS)
        );
        assert_eq!(
            command_line("claude", None, Some("plan")).unwrap(),
            format!("claude {} --permission-mode plan", STREAM_JSON_FLAGS)
        );
        assert_eq!(command_line("claude", None, Some("")).unwrap(), format!("claude {}", STREAM_JSON_FLAGS));
        assert!(command_line("claude", None, Some("x && y")).is_err());
    }

    #[test]
    fn the_live_state_follows_the_turn() {
        let mut live = GuiLive::default();
        let init = serde_json::json!({"type": "system", "subtype": "init", "session_id": "s1", "model": "opus", "cwd": "/p"});
        assert!(live.observe_out(&init));
        let prompt = serde_json::json!({"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": "hello"}]}});
        assert!(live.observe_in(&prompt));
        assert_eq!(live.agent("k", 1).state, AgentState::Running);
        assert_eq!(live.last_prompt.as_deref(), Some("hello"));
        // Stream deltas change nothing anyone sees.
        assert!(!live.observe_out(&serde_json::json!({"type": "stream_event", "event": {}})));
        let ask = serde_json::json!({"type": "control_request", "request_id": "r", "request": {"subtype": "can_use_tool", "tool_name": "Bash", "input": {}}});
        assert!(live.observe_out(&ask));
        assert_eq!(live.agent("k", 1).needs_input, Some(NeedsInput::Permission));
        assert!(live.observe_in(&serde_json::json!({"type": "control_response", "response": {}})));
        assert_eq!(live.agent("k", 1).needs_input, None);
        let reply = serde_json::json!({"type": "assistant", "message": {"content": [{"type": "text", "text": "Done."}]}});
        assert!(live.observe_out(&reply));
        assert!(live.observe_out(&serde_json::json!({"type": "result", "subtype": "success"})));
        let agent = live.agent("k", 1);
        assert_eq!(agent.state, AgentState::Waiting);
        assert_eq!(agent.session_id.as_deref(), Some("s1"));
        assert_eq!(agent.details.last_reply.as_deref(), Some("Done."));
        assert_eq!(agent.kind.as_deref(), Some("gui"));
    }

    fn prompt() -> serde_json::Value {
        serde_json::json!({"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": "go"}]}})
    }

    fn can_use_tool(id: &str, tool: &str, agent_id: Option<&str>) -> serde_json::Value {
        let mut request = serde_json::json!({"subtype": "can_use_tool", "tool_name": tool, "input": {}, "tool_use_id": format!("tu-{id}")});
        if let Some(a) = agent_id {
            request["agent_id"] = serde_json::json!(a);
        }
        serde_json::json!({"type": "control_request", "request_id": id, "request": request})
    }

    fn answer(id: &str) -> serde_json::Value {
        serde_json::json!({"type": "control_response", "response": {"subtype": "success", "request_id": id, "response": {"behavior": "allow"}}})
    }

    #[test]
    fn a_turn_ended_with_background_work_running_waits_for_you() {
        let mut live = GuiLive::default();
        live.observe_in(&prompt());
        // The turn launches a background sub-agent and a background shell…
        let launch = serde_json::json!({"type": "assistant", "parent_tool_use_id": null, "message": {"content": [
            {"type": "tool_use", "id": "t1", "name": "Agent", "input": {"run_in_background": true}},
            {"type": "tool_use", "id": "t2", "name": "Bash", "input": {"run_in_background": true}}
        ]}});
        live.observe_out(&launch);
        live.observe_out(&serde_json::json!({"type": "system", "subtype": "task_started", "task_id": "a1", "tool_use_id": "t1"}));
        live.observe_out(&serde_json::json!({"type": "assistant", "parent_tool_use_id": null, "message": {"content": [{"type": "text", "text": "Which module first?"}]}}));
        // …and ends on a question to you: no more working.
        assert!(live.observe_out(&serde_json::json!({"type": "result", "subtype": "success"})));
        assert_eq!(live.agent("k", 1).state, AgentState::Waiting);
        // The background sub-agent goes on (its tool calls are forwarded):
        // the conversation is still waiting for you.
        let sub = serde_json::json!({"type": "assistant", "parent_tool_use_id": "t1", "message": {"content": [{"type": "tool_use", "id": "s1", "name": "Read", "input": {}}]}});
        assert!(!live.observe_out(&sub));
        assert!(!live.observe_out(&serde_json::json!({"type": "system", "subtype": "background_tasks_changed", "tasks": [{"task_id": "a1"}]})));
        assert!(!live.observe_out(&serde_json::json!({"type": "system", "subtype": "session_state_changed", "state": "running"})));
        let agent = live.agent("k", 1);
        assert_eq!(agent.state, AgentState::Waiting);
        assert_eq!(agent.details.last_reply.as_deref(), Some("Which module first?"));
        // Its notification starts a turn of the agent's own, ended by a result.
        live.observe_out(&serde_json::json!({"type": "system", "subtype": "task_notification", "task_id": "a1", "status": "completed"}));
        assert!(live.observe_out(&serde_json::json!({"type": "assistant", "parent_tool_use_id": null, "message": {"content": [{"type": "text", "text": "The review is in."}]}})));
        assert_eq!(live.agent("k", 1).state, AgentState::Running);
        live.observe_out(&serde_json::json!({"type": "result", "subtype": "success"}));
        assert_eq!(live.agent("k", 1).state, AgentState::Waiting);
    }

    #[test]
    fn every_pending_request_needs_you_until_answered() {
        let mut live = GuiLive::default();
        live.observe_in(&prompt());
        // Two sub-agents in parallel ask, then the main thread asks a question.
        live.observe_out(&can_use_tool("r1", "Bash", Some("a1")));
        live.observe_out(&can_use_tool("r2", "Edit", Some("a2")));
        assert_eq!(live.agent("k", 1).needs_input, Some(NeedsInput::Permission));
        live.observe_out(&can_use_tool("r3", "AskUserQuestion", None));
        assert_eq!(live.agent("k", 1).needs_input, Some(NeedsInput::Question));
        assert_eq!(live.agent("k", 1).details.pending_tool.as_deref(), Some("AskUserQuestion"));
        // Answering one leaves the others waiting.
        assert!(live.observe_in(&answer("r3")));
        assert_eq!(live.agent("k", 1).needs_input, Some(NeedsInput::Permission));
        assert_eq!(live.agent("k", 1).details.pending_tool.as_deref(), Some("Edit"));
        assert!(live.observe_out(&serde_json::json!({"type": "control_cancel_request", "request_id": "r2"})));
        assert!(live.observe_in(&answer("r1")));
        assert_eq!(live.agent("k", 1).needs_input, None);
        assert!(!live.observe_in(&answer("unknown")));
    }

    #[test]
    fn background_subagents_count_as_work_until_they_end_but_shells_do_not() {
        let mut live = GuiLive::default();
        let sys = |subtype: &str, extra: serde_json::Value| {
            let mut m = serde_json::json!({"type": "system", "subtype": subtype});
            m.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
            m
        };
        assert!(live.observe_out(&sys("task_started", serde_json::json!({"task_id": "a1", "task_type": "local_agent", "is_backgrounded": true}))));
        assert!(!live.observe_out(&sys("task_started", serde_json::json!({"task_id": "b1", "task_type": "local_bash"}))));
        assert!(!live.observe_out(&sys("task_started", serde_json::json!({"task_id": "m1", "task_type": "local_agent", "ambient": true}))));
        assert_eq!(live.agent_tasks.len(), 1);
        // Still listed: still at work.
        assert!(!live.observe_out(&sys("background_tasks_changed", serde_json::json!({"tasks": [{"task_id": "a1"}, {"task_id": "b1"}]}))));
        assert!(live.observe_out(&sys("task_notification", serde_json::json!({"task_id": "a1", "status": "completed"}))));
        assert!(live.agent_tasks.is_empty());
        // One whose end was missed: no longer listed, it has ended.
        live.observe_out(&sys("task_started", serde_json::json!({"task_id": "a2", "task_type": "local_workflow"})));
        assert!(live.observe_out(&sys("background_tasks_changed", serde_json::json!({"tasks": []}))));
        assert!(live.agent_tasks.is_empty());
    }

    #[test]
    fn a_background_subagent_asking_after_the_turn_needs_you() {
        let mut live = GuiLive::default();
        live.observe_in(&prompt());
        live.observe_out(&serde_json::json!({"type": "result", "subtype": "success"}));
        // After the result, a background sub-agent wants a permission.
        assert!(live.observe_out(&can_use_tool("r1", "Bash", Some("a1"))));
        let agent = live.agent("k", 1);
        assert_eq!(agent.state, AgentState::Waiting);
        assert_eq!(agent.needs_input, Some(NeedsInput::Permission));
        // A result keeps a sub-agent's request (it still waits), not the
        // main thread's.
        live.observe_in(&prompt());
        live.observe_out(&can_use_tool("r2", "Write", None));
        live.observe_out(&serde_json::json!({"type": "result", "subtype": "error_during_execution"}));
        assert_eq!(live.agent("k", 1).details.pending_tool.as_deref(), Some("Bash"));
        // `idle`: nothing runs, nothing waits.
        assert!(live.observe_out(&serde_json::json!({"type": "system", "subtype": "session_state_changed", "state": "idle"})));
        assert_eq!(live.agent("k", 1).needs_input, None);
    }
}
