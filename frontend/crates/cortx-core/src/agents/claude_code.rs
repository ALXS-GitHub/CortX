//! Claude Code provider.
//!
//! - Transcripts: `<config>/projects/<cwd-encoded>/<sessionId>.jsonl` (one JSON
//!   object per line; the format is undocumented so everything is optional).
//! - Subagents: `<config>/projects/<cwd-encoded>/<sessionId>/**/*.jsonl` (counted only).
//! - Live registry: `<config>/sessions/<pid>.json`, kept only when the pid is alive.

use super::index_cache::{CacheEntry, TranscriptSummary};
use super::{
    assemble_session, jsonl, ms_to_datetime, AgentAnnotations, AgentMessage, AgentPart,
    AgentProvider, AgentRole, AgentSession, AgentState,
};
use chrono::{DateTime, Utc};
use serde::de::{self, Deserializer, SeqAccess, Visitor};
use serde::Deserialize;
use std::collections::HashMap;
use std::fmt;
use std::path::{Path, PathBuf};

const PROMPT_KEEP_CHARS: usize = 500;
const MAX_PENDING_TOOLS: usize = 32;

// ============================================================================
// Discovery
// ============================================================================

/// Every main transcript: `<projects_dir>/*/*.jsonl` (subdirectories hold
/// subagent transcripts and are deliberately not descended into).
pub fn discover_transcripts(projects_dir: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    let Ok(dirs) = std::fs::read_dir(projects_dir) else {
        return out;
    };
    for dir in dirs.flatten() {
        let path = dir.path();
        if !path.is_dir() {
            continue;
        }
        let Ok(files) = std::fs::read_dir(&path) else {
            continue;
        };
        for f in files.flatten() {
            let p = f.path();
            if p.is_file() && p.extension().and_then(|e| e.to_str()) == Some("jsonl") {
                out.push(p);
            }
        }
    }
    out
}

/// Claude encodes the cwd by replacing every non-alphanumeric char with `-`.
pub fn encode_cwd(cwd: &str) -> String {
    cwd.chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect()
}

/// The id of the session a transcript holds: its file name, as Claude Code
/// itself names and resumes it (`claude --resume <id>` opens `<id>.jsonl`).
/// The `sessionId` inside can be another one's: an older Claude Code, on
/// resuming, started a new file with the copied history, ids included.
pub fn transcript_session_id(path: &Path, summary_id: Option<&str>) -> Option<String> {
    path.file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .filter(|s| !s.is_empty())
        .or_else(|| summary_id.map(str::to_string))
}

/// Remember a folder an entry names (`TranscriptSummary::cwds`).
fn note_cwd(summary: &mut TranscriptSummary, cwd: &str) {
    const MAX: usize = 16;
    if summary.cwds.len() < MAX && !summary.cwds.iter().any(|c| c == cwd) {
        summary.cwds.push(cwd.to_string());
    }
}

/// The folder of a transcript: the one it is filed under
/// (`projects/<encoded folder>/`), as Claude Code's `/resume` sees it, when
/// the entries name it; else the first they name.
pub fn filed_cwd(transcript_path: &Path, summary: &TranscriptSummary) -> Option<String> {
    let dir = transcript_path.parent().and_then(|d| d.file_name()).map(|d| d.to_string_lossy().to_string());
    if let Some(dir) = dir {
        if let Some(c) = summary.cwds.iter().find(|c| encode_cwd(c) == dir) {
            return Some(c.clone());
        }
    }
    summary.cwd.clone()
}

pub fn transcript_path_for(projects_dir: &Path, cwd: &str, session_id: &str) -> PathBuf {
    projects_dir
        .join(encode_cwd(cwd))
        .join(format!("{}.jsonl", session_id))
}

/// A session's transcript, under whichever project folder it is.
pub fn find_transcript(projects_dir: &Path, session_id: &str) -> Option<PathBuf> {
    let file_name = format!("{}.jsonl", session_id);
    std::fs::read_dir(projects_dir).ok()?.flatten().map(|d| d.path().join(&file_name)).find(|p| p.is_file())
}

/// Make a session started by CortX's agent view show in Claude Code's own
/// `/resume`, which hides the sessions an SDK started (`"entrypoint"` is
/// `sdk-ts`, `sdk-py` or `sdk-cli`). `/resume` reads the first one near the
/// top of the file (and the last one near its end when the top has none):
/// those are overwritten **in place**, with `"cli"` and as many spaces after
/// it (still valid JSON), so the file keeps its length and its lines their
/// places — safe while Claude Code goes on appending to it. Returns whether
/// anything changed.
pub fn mark_session_interactive(transcript: &Path) -> std::io::Result<bool> {
    use std::io::{Read, Seek, SeekFrom, Write};
    const WINDOW: u64 = 256 * 1024;
    const KEY: &[u8] = b"\"entrypoint\":\"";
    let mut file = std::fs::OpenOptions::new().read(true).write(true).open(transcript)?;
    let len = file.metadata()?.len();
    let mut changed = false;
    let mut regions = vec![0u64];
    if len > WINDOW {
        regions.push(len - WINDOW);
    }
    for start in regions {
        let mut buf = Vec::new();
        file.seek(SeekFrom::Start(start))?;
        (&mut file).take(WINDOW.min(len - start)).read_to_end(&mut buf)?;
        let mut at = 0;
        while let Some(i) = find_bytes(&buf[at..], KEY) {
            let value_at = at + i + KEY.len();
            let Some(end) = buf[value_at..].iter().position(|b| *b == b'"') else { break };
            let value = &buf[value_at..value_at + end];
            if matches!(value, b"sdk-ts" | b"sdk-py" | b"sdk-cli") {
                // `sdk-ts"` → `cli"   `: the same number of bytes.
                let mut patch = b"cli\"".to_vec();
                patch.resize(end + 1, b' ');
                file.seek(SeekFrom::Start(start + value_at as u64))?;
                file.write_all(&patch)?;
                changed = true;
            }
            at = value_at + end + 1;
        }
    }
    Ok(changed)
}

fn find_bytes(hay: &[u8], needle: &[u8]) -> Option<usize> {
    hay.windows(needle.len()).position(|w| w == needle)
}

/// Does this session hold a conversation Claude Code can `--resume`? A
/// session gets its id when Claude Code starts, but its transcript is only
/// written with the first message: resuming a session nobody wrote in yet
/// fails with "No conversation found with session ID" (CORT-66). The
/// transcript is looked for under every project folder, since the cwd it was
/// started in is not always the one we know.
pub fn session_has_conversation(projects_dir: &Path, session_id: &str) -> bool {
    use std::io::BufRead;
    let file_name = format!("{}.jsonl", session_id);
    let Ok(dirs) = std::fs::read_dir(projects_dir) else {
        return false;
    };
    for dir in dirs.flatten() {
        let path = dir.path().join(&file_name);
        let Ok(file) = std::fs::File::open(&path) else {
            continue;
        };
        for line in std::io::BufReader::new(file).lines() {
            let Ok(line) = line else { break };
            // Cheap test first: most lines are long and not worth parsing.
            if !(line.contains("\"user\"") || line.contains("\"assistant\"")) {
                continue;
            }
            let kind = serde_json::from_str::<serde_json::Value>(&line)
                .ok()
                .and_then(|v| v.get("type").and_then(|t| t.as_str()).map(str::to_owned));
            if matches!(kind.as_deref(), Some("user") | Some("assistant")) {
                return true;
            }
        }
    }
    false
}

/// Number of subagent transcripts next to a main transcript
/// (`<sessionId>/**/*.jsonl`, depth-limited).
pub fn count_subagents(main_transcript: &Path) -> u32 {
    let dir = main_transcript.with_extension("");
    if !dir.is_dir() {
        return 0;
    }
    walkdir::WalkDir::new(&dir)
        .max_depth(3)
        .into_iter()
        .filter_map(|e| e.ok())
        .filter(|e| {
            e.file_type().is_file()
                && e.path().extension().and_then(|x| x.to_str()) == Some("jsonl")
        })
        .count() as u32
}

// ============================================================================
// Line model (only the fields we need; everything else is skipped by serde)
// ============================================================================

/// `message.content` is either a plain string or an array of blocks.
/// Deserialized with a visitor (not `untagged`) so huge tool results are not
/// buffered twice.
pub(crate) enum Content<B> {
    Text(String),
    Blocks(Vec<B>),
}

impl<'de, B: Deserialize<'de>> Deserialize<'de> for Content<B> {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        struct V<B>(std::marker::PhantomData<B>);
        impl<'de, B: Deserialize<'de>> Visitor<'de> for V<B> {
            type Value = Content<B>;
            fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
                f.write_str("a string or an array of content blocks")
            }
            fn visit_str<E: de::Error>(self, v: &str) -> Result<Self::Value, E> {
                Ok(Content::Text(v.to_string()))
            }
            fn visit_string<E: de::Error>(self, v: String) -> Result<Self::Value, E> {
                Ok(Content::Text(v))
            }
            fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
                let mut out = Vec::new();
                while let Some(b) = seq.next_element::<B>()? {
                    out.push(b);
                }
                Ok(Content::Blocks(out))
            }
            fn visit_unit<E: de::Error>(self) -> Result<Self::Value, E> {
                Ok(Content::Text(String::new()))
            }
            fn visit_none<E: de::Error>(self) -> Result<Self::Value, E> {
                Ok(Content::Text(String::new()))
            }
        }
        d.deserialize_any(V(std::marker::PhantomData))
    }
}

#[derive(Deserialize)]
struct SummaryBlock {
    #[serde(rename = "type", default)]
    ty: String,
    #[serde(default)]
    text: Option<String>,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    id: Option<String>,
    #[serde(default)]
    tool_use_id: Option<String>,
}

#[derive(Deserialize)]
struct Message<B> {
    #[serde(default)]
    id: Option<String>,
    #[serde(default)]
    model: Option<String>,
    #[serde(default)]
    stop_reason: Option<String>,
    content: Option<Content<B>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Line<B> {
    #[serde(rename = "type", default)]
    ty: String,
    #[serde(default)]
    uuid: Option<String>,
    #[serde(default)]
    timestamp: Option<String>,
    #[serde(default)]
    cwd: Option<String>,
    #[serde(default)]
    git_branch: Option<String>,
    #[serde(default)]
    version: Option<String>,
    #[serde(default)]
    session_id: Option<String>,
    #[serde(default)]
    is_sidechain: bool,
    #[serde(default)]
    is_meta: bool,
    #[serde(default)]
    is_compact_summary: bool,
    /// Kept for the transcript, never sent to the model nor shown as yours.
    #[serde(default)]
    is_visible_in_transcript_only: bool,
    message: Option<Message<B>>,
    #[serde(default)]
    ai_title: Option<String>,
    #[serde(default)]
    custom_title: Option<String>,
    #[serde(default)]
    last_prompt: Option<String>,
    #[serde(default)]
    agent_name: Option<String>,
}

/// Entry kinds that are never interesting. `assistant` entries put `message`
/// before `type`, so the filter is expressed negatively: anything not
/// recognisably noise gets parsed.
const UNWANTED_MARKERS: &[&str] = &[
    "\"attachment\":{",
    "\"type\":\"mode\"",
    "\"type\":\"permission-mode\"",
    "\"type\":\"bridge-session\"",
    "\"type\":\"file-history-snapshot\"",
    "\"type\":\"file-history-delta\"",
    "\"type\":\"queue-operation\"",
    "\"type\":\"atis-latch\"",
    "\"type\":\"cost-state\"",
    "\"type\":\"summary\"",
];

/// Cheap pre-filter: attachments / snapshots / mode records are skipped
/// without parsing (they are the bulk of the lines).
fn is_wanted(line: &str) -> bool {
    let head = jsonl::head(line, 256);
    !UNWANTED_MARKERS.iter().any(|t| head.contains(t))
}

fn parse_ts(s: &Option<String>) -> Option<DateTime<Utc>> {
    s.as_deref()
        .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
        .map(|d| d.with_timezone(&Utc))
}

/// A prompt as the history shows it: CortX's `<dictated>` tags (around
/// passages dictated in the agent view) taken off.
fn keep_prompt(s: &str) -> String {
    let plain = s.replace("<dictated>", "").replace("</dictated>", "");
    super::truncate_chars(plain.trim(), PROMPT_KEEP_CHARS)
}

/// Slash-command echoes and local command output are not user prompts.
fn is_synthetic_user_text(text: &str) -> bool {
    let t = text.trim_start();
    t.starts_with("<command-")
        || t.starts_with("<local-command")
        || t.starts_with("<system-reminder>")
        || t.starts_with("<task-notification>")
        || t.starts_with("<cross-session-message")
        || t.starts_with("Another Claude session sent a message")
        || t.starts_with("[Request interrupted")
}

// ============================================================================
// Summary scan (list view)
// ============================================================================

/// Fold one JSONL line into the running summary.
pub fn update_summary(summary: &mut TranscriptSummary, line: &str) {
    if !is_wanted(line) {
        return;
    }
    let Ok(entry) = serde_json::from_str::<Line<SummaryBlock>>(line) else {
        return;
    };
    if summary.session_id.is_none() {
        summary.session_id = entry.session_id.clone();
    }
    match entry.ty.as_str() {
        "ai-title" => {
            if let Some(t) = entry.ai_title.filter(|t| !t.trim().is_empty()) {
                summary.auto_title = Some(t);
            }
        }
        "custom-title" => {
            summary.custom_title = entry.custom_title.filter(|t| !t.trim().is_empty());
        }
        "agent-name" => {
            summary.agent_name = entry.agent_name.filter(|t| !t.trim().is_empty());
        }
        "last-prompt" => {
            if summary.last_prompt.is_none() {
                summary.last_prompt = entry.last_prompt.map(|p| keep_prompt(&p));
            }
        }
        "system" => {
            // Sessions that only ran a slash command have no user/assistant
            // entries; `system` records still carry cwd / branch / version.
            if entry.cwd.is_some() && summary.cwd.is_none() {
                summary.cwd = entry.cwd.clone();
            }
            if let Some(c) = entry.cwd.as_deref() {
                note_cwd(summary, c);
            }
            if entry.git_branch.is_some() && summary.git_branch.is_none() {
                summary.git_branch = entry.git_branch.clone();
            }
            if entry.version.is_some() && summary.version.is_none() {
                summary.version = entry.version.clone();
            }
            if let Some(ts) = parse_ts(&entry.timestamp) {
                if summary.first_timestamp.is_none() {
                    summary.first_timestamp = Some(ts);
                }
                summary.last_timestamp = Some(ts);
            }
        }
        "user" | "assistant" => {
            if entry.cwd.is_some() && summary.cwd.is_none() {
                summary.cwd = entry.cwd.clone();
            }
            if let Some(c) = entry.cwd.as_deref() {
                note_cwd(summary, c);
            }
            if entry.git_branch.is_some() {
                summary.git_branch = entry.git_branch.clone();
            }
            if entry.version.is_some() {
                summary.version = entry.version.clone();
            }
            if entry.is_sidechain {
                return;
            }
            let ts = parse_ts(&entry.timestamp);
            if let Some(ts) = ts {
                if summary.first_timestamp.is_none() {
                    summary.first_timestamp = Some(ts);
                }
                summary.last_timestamp = Some(ts);
            }
            let Some(message) = entry.message else {
                return;
            };
            if entry.ty == "user" {
                let mut text = String::new();
                // Blocks other than text: tool results, images.
                let mut other_blocks = false;
                match message.content {
                    Some(Content::Text(s)) => text = s,
                    Some(Content::Blocks(blocks)) => {
                        for b in blocks {
                            match b.ty.as_str() {
                                "text" => {
                                    if let Some(t) = b.text {
                                        if !text.is_empty() {
                                            text.push('\n');
                                        }
                                        text.push_str(&t);
                                    }
                                }
                                "tool_result" => {
                                    other_blocks = true;
                                    if let Some(id) = b.tool_use_id {
                                        summary.pending_tools.retain(|(pid, _)| *pid != id);
                                    }
                                }
                                // An image or a document: a prompt, even without words.
                                _ => other_blocks = true,
                            }
                        }
                    }
                    None => {}
                }
                summary.current_tool = current_tool_of(&summary.pending_tools);
                if let Some(open) = user_entry_opens_turn(&text, other_blocks, entry.is_compact_summary) {
                    summary.turn_ended = Some(!open);
                }
                if entry.is_meta || text.trim().is_empty() || is_synthetic_user_text(&text) {
                    return;
                }
                let kept = keep_prompt(&text);
                if summary.first_prompt.is_none() {
                    summary.first_prompt = Some(kept.clone());
                }
                summary.last_prompt = Some(kept);
                summary.message_count += 1;
            } else {
                if message.model.is_some() {
                    summary.model = message.model.clone();
                }
                if message.id.is_some() && message.id != summary.last_assistant_msg_id {
                    summary.message_count += 1;
                    summary.last_assistant_msg_id = message.id.clone();
                } else if message.id.is_none() {
                    summary.message_count += 1;
                }
                // The response ended without calling a tool: the turn is over,
                // whatever else (a background agent, a shell) keeps running.
                let ends_turn = matches!(message.stop_reason.as_deref(), Some("end_turn" | "stop_sequence" | "refusal"));
                let mut calls_tool = false;
                if let Some(Content::Blocks(blocks)) = message.content {
                    for b in blocks {
                        match b.ty.as_str() {
                            "text" => {
                                if let Some(t) = b.text.filter(|t| !t.trim().is_empty()) {
                                    summary.last_assistant_text = Some(keep_prompt(&t));
                                }
                            }
                            "tool_use" => {
                                calls_tool = true;
                                let id = b.id.unwrap_or_default();
                                let name = b.name.unwrap_or_else(|| "tool".to_string());
                                summary.pending_tools.push((id, name));
                                if summary.pending_tools.len() > MAX_PENDING_TOOLS {
                                    summary.pending_tools.remove(0);
                                }
                            }
                            _ => {}
                        }
                    }
                }
                summary.current_tool = current_tool_of(&summary.pending_tools);
                summary.turn_ended = Some(ends_turn && !calls_tool);
            }
        }
        _ => {}
    }
}

/// The pending tool call to show: a question to the user (`AskUserQuestion`,
/// `ExitPlanMode`) when there is one, else the latest — a question asked in
/// the same message as a sub-agent call must not hide behind it.
fn current_tool_of(pending: &[(String, String)]) -> Option<String> {
    pending
        .iter()
        .rev()
        .find(|(_, name)| super::terminal_link::QUESTION_TOOLS.contains(&name.as_str()))
        .or_else(|| pending.last())
        .map(|(_, name)| name.clone())
}

/// What a main-thread `user` entry does to the turn: `Some(true)` it starts
/// or continues one (a prompt, a tool result, a background task's
/// `<task-notification>`, a hook's feedback), `Some(false)` it ends it (an
/// interruption), `None` it says nothing (a slash command's echo or output,
/// a compaction summary, an empty entry).
fn user_entry_opens_turn(text: &str, other_blocks: bool, compact_summary: bool) -> Option<bool> {
    let t = text.trim_start();
    if t.starts_with("[Request interrupted") {
        return Some(false);
    }
    if other_blocks {
        return Some(true);
    }
    if compact_summary
        || t.is_empty()
        || t.starts_with("<command-")
        || t.starts_with("<local-command")
        || t.starts_with("<system-reminder>")
    {
        return None;
    }
    Some(true)
}

// ============================================================================
// Live registry
// ============================================================================

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveEntry {
    pub pid: u32,
    pub session_id: String,
    #[serde(default)]
    pub cwd: String,
    #[serde(default)]
    pub started_at: Option<i64>,
    #[serde(default)]
    pub version: Option<String>,
    #[serde(default)]
    pub kind: Option<String>,
    /// Creation time of the process, as the registry writes it (a Windows
    /// FILETIME string here). It is what tells a live session apart from a
    /// leftover file whose pid the OS has since handed to somebody else.
    #[serde(default)]
    pub proc_start: Option<serde_json::Value>,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub name_source: Option<String>,
    #[serde(default)]
    pub status: String,
    /// With `status: "waiting"` (recent Claude Code): what it waits on —
    /// `permission prompt`, `input needed`, `dialog open`…
    #[serde(default)]
    pub waiting_for: Option<String>,
    #[serde(default)]
    pub updated_at: Option<i64>,
}

/// The registry's `waitingFor` when the user opened a dialog themselves (a
/// slash command's panel) — not something the agent asks.
pub const WAITING_FOR_DIALOG: &str = "dialog open";

impl LiveEntry {
    /// The state from the registry alone. Prefer [`Self::state_with`].
    pub fn state(&self) -> AgentState {
        self.state_with(None)
    }

    /// The turn is over but the registry is still `busy`: a background
    /// sub-agent, shell or monitor runs on (see [`Self::state_with`]).
    pub fn background_work(&self, turn_ended: Option<bool>) -> bool {
        self.status == "busy" && turn_ended == Some(true)
    }

    /// The state, the registry's `status` corrected by what the transcript
    /// says of the main turn (`turn_ended`, see `TranscriptSummary`).
    ///
    /// Claude Code writes `busy` while the turn runs *or* while a sub-agent,
    /// workflow or teammate runs — a background one included, which keeps
    /// going after the turn ended and Claude is waiting for you. Only the
    /// transcript tells the two apart: its last main-thread response ended
    /// without a tool call. `waiting` (a permission prompt, a question, a
    /// dialog) is a turn stopped on you: still running.
    pub fn state_with(&self, turn_ended: Option<bool>) -> AgentState {
        match self.status.as_str() {
            "idle" => AgentState::Waiting,
            "busy" if turn_ended == Some(true) => AgentState::Waiting,
            // A panel the user opened between two turns.
            "waiting" if self.waiting_for.as_deref() == Some(WAITING_FOR_DIALOG) && turn_ended != Some(false) => {
                AgentState::Waiting
            }
            _ => AgentState::Running,
        }
    }

    /// What the agent says it waits on you for, when it does
    /// (`status: "waiting"`), a dialog the user opened aside.
    pub fn waiting_on_user(&self) -> Option<&str> {
        if self.status != "waiting" {
            return None;
        }
        let what = self.waiting_for.as_deref().map(str::trim).filter(|w| !w.is_empty()).unwrap_or("permission prompt");
        (what != WAITING_FOR_DIALOG).then_some(what)
    }

    /// `procStart` in epoch seconds, when the entry carries one we can read.
    pub fn proc_start_secs(&self) -> Option<u64> {
        proc_start_epoch_secs(self.proc_start.as_ref()?)
    }

    /// A user-chosen name (`--name`, `/rename`); derived names such as
    /// `cortx-80` are not titles.
    pub fn custom_name(&self) -> Option<&str> {
        let name = self.name.as_deref().map(str::trim).filter(|n| !n.is_empty())?;
        match self.name_source.as_deref() {
            Some("derived") | Some("auto") => None,
            _ => Some(name),
        }
    }
}

/// How far the process table's start time may sit from the registry's
/// `procStart` and still be the same process: both are truncated to whole
/// seconds, from two different clocks.
const PROC_START_TOLERANCE_SECS: u64 = 2;

/// Turn a `procStart` into epoch seconds.
///
/// The registry writes a Windows FILETIME (100 ns ticks since 1601) as a
/// string; a millisecond or second epoch is accepted too, in case another
/// platform writes one. Anything else gives `None`, which means "no
/// opinion" — the entry is then judged on its pid alone, as before.
fn proc_start_epoch_secs(raw: &serde_json::Value) -> Option<u64> {
    let value: u128 = match raw {
        serde_json::Value::String(s) => s.trim().parse().ok()?,
        serde_json::Value::Number(n) => n.as_u64()? as u128,
        _ => return None,
    };
    /// Seconds between the FILETIME epoch (1601-01-01) and the Unix one.
    const FILETIME_EPOCH_DIFF: u128 = 11_644_473_600;
    let secs = if value >= 100_000_000_000_000_000 {
        (value / 10_000_000).checked_sub(FILETIME_EPOCH_DIFF)?
    } else if value >= 100_000_000_000_000 {
        value / 1_000_000
    } else if value >= 100_000_000_000 {
        value / 1_000
    } else if value >= 1_000_000_000 {
        value
    } else {
        return None;
    };
    u64::try_from(secs).ok()
}

/// Parse `<sessions_dir>/*.json`, keeping only the entries a live process
/// still backs.
///
/// "The pid exists" is not enough (ticket #32). A registry file outlives a
/// crashed session, and Windows hands recently-freed pids out first, so the
/// number in a leftover file is regularly the `pwsh` of a tab opened
/// seconds ago. When the entry says *when* its process started, that has to
/// match too — same pid, different birthday, different process.
pub fn read_live_registry(sessions_dir: &Path) -> Vec<LiveEntry> {
    let mut entries: Vec<LiveEntry> = Vec::new();
    let Ok(rd) = std::fs::read_dir(sessions_dir) else {
        return entries;
    };
    for f in rd.flatten() {
        let p = f.path();
        if p.extension().and_then(|e| e.to_str()) != Some("json") {
            continue;
        }
        let Ok(s) = std::fs::read_to_string(&p) else {
            continue;
        };
        match serde_json::from_str::<LiveEntry>(&s) {
            Ok(e) if !e.session_id.is_empty() => entries.push(e),
            Ok(_) => {}
            Err(e) => log::debug!("Skipping live entry {}: {}", p.display(), e),
        }
    }
    if entries.is_empty() {
        return entries;
    }
    let alive = alive_pid_starts(entries.iter().map(|e| e.pid));
    entries.retain(|e| match alive.get(&e.pid) {
        None => false,
        Some(started) => match (e.proc_start_secs(), started) {
            (Some(want), Some(got)) => want.abs_diff(*got) <= PROC_START_TOLERANCE_SECS,
            // No `procStart`, or a process table without a start time: the
            // pid being alive is all we have.
            _ => true,
        },
    });
    entries
}

/// The pids of `pids` that still exist, with the start time (epoch seconds)
/// the process table reports for each.
fn alive_pid_starts(pids: impl Iterator<Item = u32>) -> HashMap<u32, Option<u64>> {
    use sysinfo::{Pid, ProcessesToUpdate, System};
    let wanted: Vec<Pid> = pids.map(|p| Pid::from(p as usize)).collect();
    let mut sys = System::new();
    sys.refresh_processes(ProcessesToUpdate::Some(&wanted), false);
    wanted
        .into_iter()
        .filter_map(|p| {
            let process = sys.process(p)?;
            Some((p.as_u32(), Some(process.start_time()).filter(|s| *s > 0)))
        })
        .collect()
}

// ============================================================================
// Session assembly
// ============================================================================

pub fn build_session(
    id: &str,
    transcript_path: &str,
    entry: &CacheEntry,
    live: Option<&LiveEntry>,
    projects: &[(String, String)],
    annotations: Option<&AgentAnnotations>,
) -> AgentSession {
    let summary = &entry.summary;
    let cwd = filed_cwd(Path::new(transcript_path), summary)
        .or_else(|| live.map(|l| l.cwd.clone()))
        .unwrap_or_default();
    let state = live.map(|l| l.state_with(summary.turn_ended)).unwrap_or(AgentState::Stopped);
    let file_mtime = if entry.mtime_ms > 0 {
        Some(entry.mtime())
    } else {
        None
    };
    let started_at = summary
        .first_timestamp
        .or_else(|| live.and_then(|l| l.started_at).map(ms_to_datetime))
        .or(file_mtime)
        .unwrap_or_else(Utc::now);
    let last_activity_at = [
        summary.last_timestamp,
        file_mtime,
        live.and_then(|l| l.updated_at).map(ms_to_datetime),
    ]
    .into_iter()
    .flatten()
    .max()
    .unwrap_or(started_at);

    let custom_title = summary
        .custom_title
        .as_deref()
        .or_else(|| live.and_then(|l| l.custom_name()))
        .or(summary.agent_name.as_deref());

    let mut summary_for_version = summary.clone();
    if let Some(v) = live.and_then(|l| l.version.clone()) {
        summary_for_version.version = Some(v);
    }

    assemble_session(
        id,
        AgentProvider::ClaudeCode,
        &summary_for_version,
        transcript_path,
        &cwd,
        state,
        live.map(|l| l.pid),
        live.and_then(|l| l.kind.clone()),
        started_at,
        last_activity_at,
        entry.subagent_count,
        custom_title,
        summary.auto_title.as_deref(),
        projects,
        annotations,
    )
}

// ============================================================================
// Transcript (detail view)
// ============================================================================

#[derive(Deserialize)]
struct FullBlock {
    #[serde(rename = "type", default)]
    ty: String,
    #[serde(default)]
    text: Option<String>,
    #[serde(default)]
    thinking: Option<String>,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    id: Option<String>,
    #[serde(default)]
    input: Option<serde_json::Value>,
    #[serde(default)]
    tool_use_id: Option<String>,
    #[serde(default)]
    content: Option<serde_json::Value>,
    #[serde(default)]
    is_error: Option<bool>,
    /// An image block's source (`{type: base64, media_type, data}`).
    #[serde(default)]
    source: Option<serde_json::Value>,
}

/// Flatten a `tool_result.content` (string | [{type:text,text}] | other).
pub(crate) fn value_to_text(v: &serde_json::Value) -> String {
    match v {
        serde_json::Value::String(s) => s.clone(),
        serde_json::Value::Array(items) => {
            let mut out = String::new();
            for item in items {
                match item {
                    serde_json::Value::String(s) => out.push_str(s),
                    serde_json::Value::Object(o) => {
                        if let Some(t) = o.get("text").and_then(|t| t.as_str()) {
                            out.push_str(t);
                        } else if o.get("type").and_then(|t| t.as_str()) == Some("image") {
                            out.push_str("[image]");
                        }
                    }
                    other => out.push_str(&other.to_string()),
                }
                out.push('\n');
            }
            out.trim_end().to_string()
        }
        serde_json::Value::Null => String::new(),
        other => other.to_string(),
    }
}

/// Chronological main-chain messages (meta / sidechain entries skipped).
/// Consecutive assistant entries sharing `message.id` are merged into one
/// message; user entries carrying tool results become `user` messages with
/// `tool-result` parts.
/// The session's model and how full its context was at its last answer: the
/// last main-thread assistant line with a usage (its input, cache writes and
/// cache reads are the context the next turn starts from). Shown before the
/// agent of a resumed session has started, as Claude Code's status line does.
pub fn last_context(path: &Path) -> std::io::Result<Option<(Option<String>, u64)>> {
    #[derive(Deserialize)]
    struct Usage {
        #[serde(default)]
        input_tokens: u64,
        #[serde(default)]
        cache_creation_input_tokens: u64,
        #[serde(default)]
        cache_read_input_tokens: u64,
    }
    #[derive(Deserialize)]
    struct UsageMessage {
        #[serde(default)]
        model: Option<String>,
        #[serde(default)]
        usage: Option<Usage>,
    }
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct UsageLine {
        #[serde(rename = "type", default)]
        ty: String,
        #[serde(default)]
        is_sidechain: bool,
        #[serde(default)]
        message: Option<UsageMessage>,
    }
    let mut last: Option<(Option<String>, u64)> = None;
    jsonl::read_all_lines(path, |line| {
        if !line.contains("\"usage\"") || !is_wanted(line) {
            return;
        }
        let Ok(entry) = serde_json::from_str::<UsageLine>(line) else {
            return;
        };
        if entry.ty != "assistant" || entry.is_sidechain {
            return;
        }
        let Some(message) = entry.message else {
            return;
        };
        // Claude Code's own stand-in answers (an error, an interruption).
        if message.model.as_deref() == Some("<synthetic>") {
            return;
        }
        let Some(u) = message.usage else {
            return;
        };
        let tokens = u.input_tokens + u.cache_creation_input_tokens + u.cache_read_input_tokens;
        if tokens > 0 {
            last = Some((message.model, tokens));
        }
    })?;
    Ok(last)
}

pub fn parse_transcript(path: &Path) -> std::io::Result<Vec<AgentMessage>> {
    parse_transcript_lines(path, false)
}

/// A sub-agent's own transcript (`<session>/subagents/agent-<id>.jsonl`):
/// every line of it is a sidechain one, which [`parse_transcript`] skips.
pub fn parse_subagent_transcript(path: &Path) -> std::io::Result<Vec<AgentMessage>> {
    parse_transcript_lines(path, true)
}

/// Where a sub-agent's transcript lies, next to its session's
/// (`<session>.jsonl` → `<session>/subagents/agent-<id>.jsonl`).
pub fn subagent_transcript_path(main_transcript: &Path, agent_id: &str) -> PathBuf {
    main_transcript.with_extension("").join("subagents").join(format!("agent-{}.jsonl", agent_id))
}

/// A message given to the agent while it worked: yours (typed during its
/// turn), the main agent's to one of its sub-agents (`SendMessage`), or
/// another agent's (a sub-agent's report, `<agent-message from="…">`).
/// Claude Code keeps them as `queued_command` attachments, not prompts.
fn is_queued_command(line: &str) -> bool {
    let head = jsonl::head(line, 256);
    head.contains("\"attachment\":{\"type\":\"queued_command\"")
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct QueuedLine {
    #[serde(default)]
    uuid: Option<String>,
    #[serde(default)]
    timestamp: Option<String>,
    #[serde(default)]
    is_sidechain: bool,
    attachment: QueuedCommand,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct QueuedCommand {
    #[serde(default)]
    prompt: serde_json::Value,
    #[serde(default)]
    command_mode: Option<String>,
    #[serde(default)]
    origin: Option<QueuedOrigin>,
}

#[derive(Deserialize)]
struct QueuedOrigin {
    #[serde(default)]
    kind: String,
}

fn queued_message(line: &str, n: usize, sidechain: bool) -> Option<AgentMessage> {
    let entry = serde_json::from_str::<QueuedLine>(line).ok()?;
    if entry.is_sidechain && !sidechain {
        return None;
    }
    let q = entry.attachment;
    let kind = q.origin.map(|o| o.kind).unwrap_or_default();
    // A background task's notice is Claude Code's, not a message.
    if q.command_mode.as_deref() == Some("task-notification") || kind == "task-notification" {
        return None;
    }
    let mut parts = Vec::new();
    match &q.prompt {
        serde_json::Value::String(s) => {
            if !s.trim().is_empty() {
                parts.push(AgentPart::Text { text: s.clone() });
            }
        }
        serde_json::Value::Array(blocks) => {
            for b in blocks {
                match b.get("type").and_then(|t| t.as_str()) {
                    Some("text") => {
                        if let Some(t) = b.get("text").and_then(|t| t.as_str()).filter(|t| !t.trim().is_empty()) {
                            parts.push(AgentPart::Text { text: t.to_string() });
                        }
                    }
                    Some("image") => parts.push(match super::image_of_block(b) {
                        Some(img) => AgentPart::Image { media_type: img.media_type, data: img.data },
                        None => AgentPart::Attachment { description: "image".to_string() },
                    }),
                    _ => {}
                }
            }
        }
        _ => {}
    }
    if parts.is_empty() {
        return None;
    }
    let origin = match kind.as_str() {
        "coordinator" => Some("coordinator".to_string()),
        "peer" => Some("peer".to_string()),
        // To a sub-agent, from you: the others in there are the main agent's.
        "human" if sidechain => Some("human".to_string()),
        _ => None,
    };
    Some(AgentMessage {
        id: entry.uuid.clone().unwrap_or_else(|| format!("line-{}", n)),
        role: AgentRole::User,
        timestamp: parse_ts(&entry.timestamp).unwrap_or_else(Utc::now),
        parts,
        is_sidechain: false,
        uuid: entry.uuid,
        origin,
    })
}

fn texts_of(message: &AgentMessage) -> Vec<&str> {
    message
        .parts
        .iter()
        .filter_map(|p| match p {
            AgentPart::Text { text } => Some(text.trim()),
            _ => None,
        })
        .collect()
}

/// The same words as the user message just before: one message written twice.
fn repeats_last_user_message(messages: &[AgentMessage], message: &AgentMessage) -> bool {
    let Some(last) = messages.last() else {
        return false;
    };
    let texts = texts_of(message);
    matches!(last.role, AgentRole::User) && !texts.is_empty() && texts_of(last) == texts
}

fn parse_transcript_lines(path: &Path, sidechain: bool) -> std::io::Result<Vec<AgentMessage>> {
    let mut messages: Vec<AgentMessage> = Vec::new();
    let mut tool_names: std::collections::HashMap<String, String> = Default::default();
    let mut last_assistant: Option<(String, usize)> = None; // (message.id, index)
    let mut n = 0usize;

    jsonl::read_all_lines(path, |line| {
        n += 1;
        if is_queued_command(line) {
            if let Some(message) = queued_message(line, n, sidechain) {
                // Written twice (a queued line, then the prompt line), shown once.
                if !repeats_last_user_message(&messages, &message) {
                    last_assistant = None;
                    messages.push(message);
                }
            }
            return;
        }
        if !is_wanted(line) {
            return;
        }
        let Ok(entry) = serde_json::from_str::<Line<FullBlock>>(line) else {
            return;
        };
        if entry.ty != "user" && entry.ty != "assistant" {
            return;
        }
        // Claude Code's own lines in the user's place (a skill's text, a
        // compaction summary, a note after an image is read) are no prompt.
        // Another agent's message is one of them, but part of the conversation.
        let from_peer = entry.is_meta && entry.ty == "user" && line.contains("\"origin\":{\"kind\":\"peer\"");
        // In a sub-agent's conversation, what you wrote to it yourself.
        let from_you = sidechain && entry.ty == "user" && line.contains("\"origin\":{\"kind\":\"human\"");
        if (entry.is_sidechain && !sidechain) || (entry.is_meta && !from_peer && !from_you) || entry.is_compact_summary || entry.is_visible_in_transcript_only {
            return;
        }
        let Some(message) = entry.message else {
            return;
        };
        let timestamp = parse_ts(&entry.timestamp).unwrap_or_else(Utc::now);
        let line_uuid = entry.uuid.clone();
        let id = entry.uuid.unwrap_or_else(|| format!("line-{}", n));

        if entry.ty == "user" {
            let mut parts = Vec::new();
            match message.content {
                Some(Content::Text(s)) => {
                    if !s.trim().is_empty() {
                        parts.push(AgentPart::Text { text: s });
                    }
                }
                Some(Content::Blocks(blocks)) => {
                    for b in blocks {
                        match b.ty.as_str() {
                            "text" => {
                                if let Some(t) = b.text.filter(|t| !t.trim().is_empty()) {
                                    parts.push(AgentPart::Text { text: t });
                                }
                            }
                            "tool_result" => {
                                let tool_id = b.tool_use_id.unwrap_or_default();
                                let name = tool_names.get(&tool_id).cloned();
                                let output =
                                    b.content.as_ref().map(value_to_text).unwrap_or_default();
                                let images = super::images_of_content(b.content.as_ref());
                                parts.push(AgentPart::ToolResult {
                                    tool_id,
                                    name,
                                    output,
                                    is_error: b.is_error.unwrap_or(false),
                                    images,
                                });
                            }
                            "image" => {
                                let image = b
                                    .source
                                    .map(|source| serde_json::json!({ "source": source }))
                                    .as_ref()
                                    .and_then(super::image_of_block);
                                parts.push(match image {
                                    Some(img) => AgentPart::Image { media_type: img.media_type, data: img.data },
                                    None => AgentPart::Attachment { description: "image".to_string() },
                                });
                            }
                            _ => {}
                        }
                    }
                }
                None => {}
            }
            if parts.is_empty() {
                return;
            }
            let message = AgentMessage {
                id,
                role: AgentRole::User,
                timestamp,
                parts,
                is_sidechain: false,
                uuid: line_uuid,
                origin: if from_peer { Some("peer".to_string()) } else { from_you.then(|| "human".to_string()) },
            };
            if repeats_last_user_message(&messages, &message) {
                return;
            }
            last_assistant = None;
            messages.push(message);
        } else {
            let mut parts = Vec::new();
            if let Some(Content::Blocks(blocks)) = message.content {
                for b in blocks {
                    match b.ty.as_str() {
                        "text" => {
                            if let Some(t) = b.text.filter(|t| !t.is_empty()) {
                                parts.push(AgentPart::Text { text: t });
                            }
                        }
                        "thinking" => {
                            if let Some(t) = b.thinking.filter(|t| !t.trim().is_empty()) {
                                parts.push(AgentPart::Reasoning { text: t });
                            }
                        }
                        "tool_use" => {
                            let tool_id = b.id.unwrap_or_default();
                            let name = b.name.unwrap_or_else(|| "tool".to_string());
                            tool_names.insert(tool_id.clone(), name.clone());
                            parts.push(AgentPart::ToolCall {
                                tool_id,
                                name,
                                input: b.input.unwrap_or(serde_json::Value::Null),
                            });
                        }
                        _ => {}
                    }
                }
            }
            let merge_into = match (&message.id, &last_assistant) {
                (Some(mid), Some((last_id, idx))) if mid == last_id => Some(*idx),
                _ => None,
            };
            if let Some(idx) = merge_into {
                messages[idx].parts.extend(parts);
                messages[idx].timestamp = timestamp;
                if line_uuid.is_some() {
                    messages[idx].uuid = line_uuid;
                }
            } else {
                messages.push(AgentMessage {
                    id,
                    role: AgentRole::Assistant,
                    timestamp,
                    parts,
                    is_sidechain: false,
                    uuid: line_uuid,
                    origin: None,
                });
                if let Some(mid) = message.id {
                    last_assistant = Some((mid, messages.len() - 1));
                } else {
                    last_assistant = None;
                }
            }
        }
    })?;

    Ok(messages)
}

// ============================================================================
// Tests
// ============================================================================

#[cfg(test)]
mod tests {
    #[test]
    fn another_sessions_message_is_kept_though_meta() {
        let path = std::env::temp_dir().join(format!("cortx-peer-{}.jsonl", std::process::id()));
        let lines = [
            r#"{"isSidechain":false,"type":"user","message":{"role":"user","content":"Another Claude session sent a message:\n<cross-session-message from=\"uds:/tmp/a.sock\" from-name=\"seed-catalog\">\nThe seeds arrived.\n</cross-session-message>"},"isMeta":true,"uuid":"u1","timestamp":"2026-12-26T15:30:17.302Z","origin":{"kind":"peer","from":"uds:/tmp/a.sock","name":"seed-catalog"}}"#,
            r#"{"isSidechain":false,"type":"user","message":{"role":"user","content":"Base directory for this skill: /x"},"isMeta":true,"uuid":"u2","timestamp":"2026-12-26T15:30:18.302Z"}"#,
        ];
        std::fs::write(&path, lines.join("\n") + "\n").unwrap();
        let messages = super::parse_transcript(&path).unwrap();
        let _ = std::fs::remove_file(&path);
        let shown: Vec<_> = messages.iter().map(|m| (m.id.as_str(), m.origin.as_deref())).collect();
        assert_eq!(shown, vec![("u1", Some("peer"))]);
        // It names no session and is no prompt of the history.
        let mut summary = super::TranscriptSummary::default();
        for line in lines {
            super::update_summary(&mut summary, line);
        }
        assert!(summary.first_prompt.is_none());
    }

    #[test]
    fn messages_given_while_the_agent_works_are_kept() {
        let dir = std::env::temp_dir().join(format!("cortx-queued-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("agent-a1.jsonl");
        let lines = [
            r#"{"parentUuid":null,"isSidechain":true,"agentId":"a1","type":"user","message":{"role":"user","content":"Write the guide"},"uuid":"u1","timestamp":"2026-12-01T16:00:00Z"}"#,
            r#"{"parentUuid":"u1","isSidechain":true,"agentId":"a1","type":"assistant","message":{"id":"m1","role":"assistant","content":[{"type":"text","text":"On it."}]},"uuid":"u2","timestamp":"2026-12-01T16:00:01Z"}"#,
            r#"{"parentUuid":"u2","isSidechain":true,"agentId":"a1","attachment":{"type":"queued_command","prompt":"A placeholder exists now.","origin":{"kind":"coordinator"},"isMeta":true},"type":"attachment","uuid":"u3","timestamp":"2026-12-01T16:00:02Z"}"#,
            r#"{"parentUuid":"u3","isSidechain":true,"attachment":{"type":"queued_command","prompt":"<task-notification>done</task-notification>","commandMode":"task-notification","origin":{"kind":"task-notification"}},"type":"attachment","uuid":"u4","timestamp":"2026-12-01T16:00:03Z"}"#,
            r#"{"parentUuid":"u4","isSidechain":true,"attachment":{"type":"queued_command","prompt":"<agent-message from=\"a2\">\nreport</agent-message>","commandMode":"prompt","origin":{"kind":"peer","from":"a2"}},"type":"attachment","uuid":"u5","timestamp":"2026-12-01T16:00:04Z"}"#,
            r#"{"parentUuid":"u5","isSidechain":true,"attachment":{"type":"queued_command","prompt":"also this","commandMode":"prompt","origin":{"kind":"human"}},"type":"attachment","uuid":"u6","timestamp":"2026-12-01T16:00:05Z"}"#,
            r#"{"parentUuid":"u6","isSidechain":true,"type":"user","message":{"role":"user","content":"also this"},"uuid":"u7","timestamp":"2026-12-01T16:00:06Z"}"#,
            r#"{"parentUuid":"u7","isSidechain":true,"type":"user","message":{"role":"user","content":"and that"},"origin":{"kind":"human"},"uuid":"u8","timestamp":"2026-12-01T16:00:07Z"}"#,
        ];
        std::fs::write(&path, lines.join("\n") + "\n").unwrap();
        let messages = super::parse_transcript_lines(&path, true).unwrap();
        let shown: Vec<(Option<&str>, String)> = messages
            .iter()
            .filter(|m| matches!(m.role, super::AgentRole::User))
            .map(|m| (m.origin.as_deref(), super::texts_of(m).join("")))
            .collect();
        assert_eq!(
            shown,
            vec![
                (None, "Write the guide".to_string()),
                (Some("coordinator"), "A placeholder exists now.".to_string()),
                (Some("peer"), "<agent-message from=\"a2\">\nreport</agent-message>".to_string()),
                (Some("human"), "also this".to_string()),
                (Some("human"), "and that".to_string()),
            ]
        );
        // The main session's file does not take a sub-agent's lines.
        assert!(super::parse_transcript_lines(&path, false).unwrap().iter().all(|m| m.origin.is_none()));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn dictation_tags_left_out_of_the_history() {
        assert_eq!(super::keep_prompt(" Fix <dictated>the parser</dictated> now "), "Fix the parser now");
    }

    #[test]
    fn an_agent_view_session_shows_in_resume_once_marked() {
        let dir = std::env::temp_dir().join(format!("cortx-mark-{}", std::process::id()));
        let projects = dir.join("projects");
        std::fs::create_dir_all(projects.join("-p")).unwrap();
        let path = projects.join("-p").join("abc.jsonl");
        // What the agent view's sessions hold (CortX starts them as the TypeScript SDK does).
        let before = "{\"type\":\"user\",\"entrypoint\":\"sdk-ts\",\"text\":\"sdk-ts\"}\n{\"type\":\"assistant\",\"entrypoint\":\"sdk-cli\"}\n";
        std::fs::write(&path, before).unwrap();
        assert_eq!(find_transcript(&projects, "abc").as_deref(), Some(path.as_path()));
        assert!(mark_session_interactive(&path).unwrap());
        let text = std::fs::read_to_string(&path).unwrap();
        // Same length (in place, while Claude Code may be appending), still JSON.
        assert_eq!(text.len(), before.len());
        assert_eq!(text.matches("\"entrypoint\":\"cli\"").count(), 2);
        for line in text.lines() {
            let v: serde_json::Value = serde_json::from_str(line).unwrap();
            assert_eq!(v["entrypoint"], "cli");
        }
        // Only the entrypoint: the same words elsewhere stay.
        assert!(text.contains("\"text\":\"sdk-ts\""));
        assert!(!mark_session_interactive(&path).unwrap());
        let _ = std::fs::remove_dir_all(&dir);
    }

    use super::*;

    #[test]
    fn subagent_transcript_keeps_its_sidechain_lines() {
        let dir = std::env::temp_dir().join(format!("cortx-sub-{}", std::process::id()));
        let main = dir.join("sess.jsonl");
        let path = subagent_transcript_path(&main, "a1b2");
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(
            &path,
            concat!(
                r#"{"isSidechain":true,"type":"user","message":{"role":"user","content":"Find the bug"},"uuid":"u1","timestamp":"2026-12-01T10:00:00Z"}"#,
                "\n",
                r#"{"isSidechain":true,"type":"assistant","message":{"id":"m1","role":"assistant","content":[{"type":"text","text":"Found it"}]},"uuid":"a1","timestamp":"2026-12-01T10:00:01Z"}"#,
                "\n"
            ),
        )
        .unwrap();
        assert!(path.ends_with("sess/subagents/agent-a1b2.jsonl"));
        let messages = parse_subagent_transcript(&path).unwrap();
        assert_eq!(messages.len(), 2);
        assert!(messages.iter().all(|m| !m.is_sidechain));
        assert!(parse_transcript(&path).unwrap().is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Anonymized excerpt of a real Claude Code 2.1.x transcript.
    const FIXTURE: &str = r##"{"type":"mode","mode":"normal","sessionId":"aaaa1111-0000-4000-8000-000000000001"}
{"parentUuid":null,"isSidechain":false,"type":"user","message":{"role":"user","content":"<local-command-caveat>Caveat: local commands.</local-command-caveat>"},"isMeta":true,"uuid":"u0","timestamp":"2026-09-02T20:24:04.312Z","cwd":"C:\\Users\\Me\\Proj\\CortX","sessionId":"aaaa1111-0000-4000-8000-000000000001","version":"2.1.258","gitBranch":"main"}
{"parentUuid":"u0","isSidechain":false,"type":"user","message":{"role":"user","content":"Dans le contexte du ticket DEV-11, fais un dashboard"},"uuid":"u1","timestamp":"2026-09-02T20:24:10.000Z","cwd":"C:\\Users\\Me\\Proj\\CortX","sessionId":"aaaa1111-0000-4000-8000-000000000001","version":"2.1.258","gitBranch":"main"}
{"type":"ai-title","aiTitle":"Dashboard agents #DEV-11","sessionId":"aaaa1111-0000-4000-8000-000000000001"}
{"type":"last-prompt","lastPrompt":"Dans le contexte du ticket DEV-11, fais un dashboard","leafUuid":"u1","sessionId":"aaaa1111-0000-4000-8000-000000000001"}
{"parentUuid":"u1","isSidechain":false,"type":"assistant","message":{"model":"claude-x","id":"msg_1","type":"message","role":"assistant","content":[{"type":"thinking","thinking":"plan","signature":"x"}]},"uuid":"a1","timestamp":"2026-09-02T20:24:20.000Z","cwd":"C:\\Users\\Me\\Proj\\CortX","sessionId":"aaaa1111-0000-4000-8000-000000000001","version":"2.1.258","gitBranch":"main"}
{"parentUuid":"a1","isSidechain":false,"type":"assistant","message":{"model":"claude-x","id":"msg_1","type":"message","role":"assistant","content":[{"type":"text","text":"Je lis le plan."}]},"uuid":"a2","timestamp":"2026-09-02T20:24:21.000Z","cwd":"C:\\Users\\Me\\Proj\\CortX","sessionId":"aaaa1111-0000-4000-8000-000000000001","version":"2.1.258","gitBranch":"main"}
{"parentUuid":"a2","isSidechain":false,"type":"assistant","message":{"model":"claude-x","id":"msg_1","type":"message","role":"assistant","content":[{"type":"tool_use","id":"toolu_1","name":"Read","input":{"file_path":"plans/x.md"}}]},"uuid":"a3","timestamp":"2026-09-02T20:24:22.000Z","cwd":"C:\\Users\\Me\\Proj\\CortX","sessionId":"aaaa1111-0000-4000-8000-000000000001","version":"2.1.258","gitBranch":"main"}
{"parentUuid":"a3","isSidechain":false,"type":"attachment","attachment":{"type":"total_tokens_reminder","text":"x"},"uuid":"att1","timestamp":"2026-09-02T20:24:22.500Z","cwd":"C:\\Users\\Me\\Proj\\CortX","sessionId":"aaaa1111-0000-4000-8000-000000000001","version":"2.1.258","gitBranch":"main"}
{"parentUuid":"a3","isSidechain":false,"type":"user","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"toolu_1","content":"# plan"}]},"uuid":"u2","timestamp":"2026-09-02T20:24:23.000Z","toolUseResult":{"type":"text","file":{"filePath":"plans/x.md"}},"cwd":"C:\\Users\\Me\\Proj\\CortX","sessionId":"aaaa1111-0000-4000-8000-000000000001","version":"2.1.258","gitBranch":"feat/dev-11"}
{"parentUuid":"u2","isSidechain":false,"type":"assistant","message":{"model":"claude-x","id":"msg_2","type":"message","role":"assistant","content":[{"type":"tool_use","id":"toolu_2","name":"Bash","input":{"command":"cargo check"}}]},"uuid":"a4","timestamp":"2026-09-02T20:24:30.000Z","cwd":"C:\\Users\\Me\\Proj\\CortX","sessionId":"aaaa1111-0000-4000-8000-000000000001","version":"2.1.258","gitBranch":"feat/dev-11"}
{"parentUuid":"x","isSidechain":true,"type":"assistant","message":{"model":"claude-x","id":"msg_side","role":"assistant","content":[{"type":"text","text":"side"}]},"uuid":"s1","timestamp":"2026-09-02T20:24:31.000Z","cwd":"C:\\Users\\Me\\Proj\\CortX","sessionId":"aaaa1111-0000-4000-8000-000000000001","version":"2.1.258","gitBranch":"feat/dev-11"}
"##;

    #[test]
    fn a_session_without_a_message_has_no_conversation() {
        let root = std::env::temp_dir().join(format!("cortx-has-conv-{}", std::process::id()));
        let project = root.join("C--Proj");
        std::fs::create_dir_all(&project).unwrap();
        let id = "aaaa1111-0000-4000-8000-000000000001";
        // No transcript at all.
        assert!(!session_has_conversation(&root, id));
        // Only metadata lines.
        std::fs::write(project.join(format!("{}.jsonl", id)), "{\"type\":\"mode\",\"mode\":\"normal\"}\n").unwrap();
        assert!(!session_has_conversation(&root, id));
        // A real exchange.
        std::fs::write(project.join(format!("{}.jsonl", id)), FIXTURE).unwrap();
        assert!(session_has_conversation(&root, id));
        let _ = std::fs::remove_dir_all(&root);
    }

    fn scan(fixture: &str) -> TranscriptSummary {
        let mut s = TranscriptSummary::default();
        for line in fixture.lines().filter(|l| !l.is_empty()) {
            update_summary(&mut s, line);
        }
        s
    }

    #[test]
    fn summary_from_fixture() {
        let s = scan(FIXTURE);
        assert_eq!(s.session_id.as_deref(), Some("aaaa1111-0000-4000-8000-000000000001"));
        assert_eq!(s.cwd.as_deref(), Some(r"C:\Users\Me\Proj\CortX"));
        assert_eq!(s.git_branch.as_deref(), Some("feat/dev-11"));
        assert_eq!(s.version.as_deref(), Some("2.1.258"));
        assert_eq!(s.model.as_deref(), Some("claude-x"));
        assert_eq!(s.auto_title.as_deref(), Some("Dashboard agents #DEV-11"));
        assert_eq!(
            s.first_prompt.as_deref(),
            Some("Dans le contexte du ticket DEV-11, fais un dashboard")
        );
        assert_eq!(s.last_prompt, s.first_prompt);
        assert_eq!(s.last_assistant_text.as_deref(), Some("Je lis le plan."));
        // toolu_1 got its result, toolu_2 is still pending.
        assert_eq!(s.current_tool.as_deref(), Some("Bash"));
        // 1 user prompt + 2 assistant messages (msg_1 merged, sidechain skipped).
        assert_eq!(s.message_count, 3);
        assert_eq!(
            s.first_timestamp.unwrap().to_rfc3339(),
            "2026-09-02T20:24:04.312+00:00"
        );
        assert_eq!(
            s.last_timestamp.unwrap().to_rfc3339(),
            "2026-09-02T20:24:30+00:00"
        );
    }

    #[test]
    fn summary_is_incremental_head_then_tail() {
        // Scanning the head then the tail must equal scanning everything.
        let lines: Vec<&str> = FIXTURE.lines().filter(|l| !l.is_empty()).collect();
        let mut s = TranscriptSummary::default();
        for l in &lines[..5] {
            update_summary(&mut s, l);
        }
        assert_eq!(s.current_tool, None);
        assert_eq!(s.message_count, 1);
        for l in &lines[5..] {
            update_summary(&mut s, l);
        }
        let full = scan(FIXTURE);
        assert_eq!(s.message_count, full.message_count);
        assert_eq!(s.current_tool, full.current_tool);
        assert_eq!(s.last_assistant_text, full.last_assistant_text);
    }

    #[test]
    fn transcript_from_fixture() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("aaaa1111-0000-4000-8000-000000000001.jsonl");
        std::fs::write(&p, FIXTURE).unwrap();
        let msgs = parse_transcript(&p).unwrap();
        // user, assistant(msg_1 merged), user(tool result), assistant(msg_2)
        assert_eq!(msgs.len(), 4);
        assert_eq!(msgs[0].role, AgentRole::User);
        assert_eq!(msgs[1].role, AgentRole::Assistant);
        assert_eq!(msgs[1].parts.len(), 3);
        // The merged message points at its last line, where a resume stops.
        assert_eq!(msgs[1].uuid.as_deref(), Some("a3"));
        assert_eq!(msgs[0].uuid.as_deref(), Some(msgs[0].id.as_str()));
        assert!(matches!(msgs[1].parts[0], AgentPart::Reasoning { .. }));
        assert!(matches!(msgs[1].parts[2], AgentPart::ToolCall { ref name, .. } if name == "Read"));
        match &msgs[2].parts[0] {
            AgentPart::ToolResult {
                tool_id,
                name,
                output,
                is_error,
                ..
            } => {
                assert_eq!(tool_id, "toolu_1");
                assert_eq!(name.as_deref(), Some("Read"));
                assert_eq!(output, "# plan");
                assert!(!is_error);
            }
            other => panic!("unexpected part {:?}", other),
        }
        assert_eq!(msgs[3].id, "a4");
        assert_eq!(count_subagents(&p), 0);
        std::fs::create_dir_all(p.with_extension("").join("subagents")).unwrap();
        std::fs::write(p.with_extension("").join("subagents").join("agent-1.jsonl"), "{}\n").unwrap();
        assert_eq!(count_subagents(&p), 1);
    }

    #[test]
    fn encode_cwd_matches_claude_layout() {
        assert_eq!(
            encode_cwd(r"C:\Users\Alexis Munch\Desktop\CortX"),
            "C--Users-Alexis-Munch-Desktop-CortX"
        );
        let p = transcript_path_for(Path::new("/p"), "/home/me/x", "abc");
        assert!(p.ends_with("-home-me-x/abc.jsonl"));
    }

    #[test]
    fn live_entry_states_and_names() {
        let e: LiveEntry = serde_json::from_str(
            r#"{"pid":1,"sessionId":"s","cwd":"C:\\x","startedAt":1788380587508,"version":"2.1.258","kind":"interactive","name":"cortx-80","nameSource":"derived","status":"busy","updatedAt":1788382087889}"#,
        )
        .unwrap();
        assert_eq!(e.state(), AgentState::Running);
        assert_eq!(e.custom_name(), None);
        let e2 = LiveEntry {
            status: "idle".into(),
            name: Some("my agent".into()),
            name_source: Some("user".into()),
            ..e
        };
        assert_eq!(e2.state(), AgentState::Waiting);
        assert_eq!(e2.custom_name(), Some("my agent"));
    }

    #[test]
    fn the_transcript_tells_when_the_main_turn_is_over() {
        let user = |content: &str| {
            format!(r#"{{"type":"user","isSidechain":false,"message":{{"role":"user","content":{}}}}}"#, content)
        };
        let assistant = |stop: &str, content: &str| {
            format!(
                r#"{{"type":"assistant","isSidechain":false,"message":{{"id":"m","role":"assistant","stop_reason":{},"content":{}}}}}"#,
                stop, content
            )
        };
        let mut s = TranscriptSummary::default();
        assert_eq!(s.turn_ended, None);
        update_summary(&mut s, &user(r#""go""#));
        assert_eq!(s.turn_ended, Some(false));
        // A background shell launched: its result comes back at once, the
        // turn goes on.
        update_summary(&mut s, &assistant(r#""tool_use""#, r#"[{"type":"tool_use","id":"t1","name":"Bash","input":{"run_in_background":true}}]"#));
        update_summary(&mut s, &user(r#"[{"type":"tool_result","tool_use_id":"t1","content":"Command running in background"}]"#));
        assert_eq!(s.turn_ended, Some(false));
        // Streamed before its stop reason is known: still under way.
        update_summary(&mut s, &assistant("null", r#"[{"type":"thinking","thinking":"x"}]"#));
        assert_eq!(s.turn_ended, Some(false));
        update_summary(&mut s, &assistant(r#""end_turn""#, r#"[{"type":"text","text":"Shall I go on?"}]"#));
        assert_eq!(s.turn_ended, Some(true));
        // A sub-agent's lines and a slash command's output change nothing.
        update_summary(&mut s, r#"{"type":"assistant","isSidechain":true,"message":{"role":"assistant","stop_reason":"tool_use","content":[{"type":"tool_use","id":"s1","name":"Read","input":{}}]}}"#);
        update_summary(&mut s, &user(r#""<local-command-stdout>Total cost: $1</local-command-stdout>""#));
        assert_eq!(s.turn_ended, Some(true));
        // The background task reports: a new turn.
        update_summary(&mut s, &user(r#""<task-notification>\n<task-id>b1</task-id>\n</task-notification>""#));
        assert_eq!(s.turn_ended, Some(false));
        // Interrupted: over, even with a call left without its result.
        update_summary(&mut s, &assistant(r#""tool_use""#, r#"[{"type":"tool_use","id":"t2","name":"Edit","input":{}}]"#));
        update_summary(&mut s, &user(r#"[{"type":"text","text":"[Request interrupted by user for tool use]"}]"#));
        assert_eq!(s.turn_ended, Some(true));
        // A prompt of a screenshot alone is a prompt.
        update_summary(&mut s, &user(r#"[{"type":"image","source":{"type":"base64","media_type":"image/png","data":"AA"}}]"#));
        assert_eq!(s.turn_ended, Some(false));
    }

    #[test]
    fn a_busy_registry_is_corrected_by_the_transcript() {
        let entry = |status: &str, waiting_for: Option<&str>| LiveEntry {
            pid: 1,
            session_id: "s".into(),
            cwd: String::new(),
            started_at: None,
            version: None,
            kind: None,
            proc_start: None,
            name: None,
            name_source: None,
            status: status.into(),
            waiting_for: waiting_for.map(Into::into),
            updated_at: None,
        };
        // `busy` because a background sub-agent runs, the turn over.
        assert_eq!(entry("busy", None).state_with(Some(true)), AgentState::Waiting);
        assert_eq!(entry("busy", None).state_with(Some(false)), AgentState::Running);
        assert_eq!(entry("busy", None).state_with(None), AgentState::Running);
        assert_eq!(entry("idle", None).state_with(Some(false)), AgentState::Waiting);
        // Stopped on a prompt: in the turn, waiting on you.
        let prompt = entry("waiting", Some("permission prompt"));
        assert_eq!(prompt.state_with(Some(false)), AgentState::Running);
        assert_eq!(prompt.waiting_on_user(), Some("permission prompt"));
        assert_eq!(entry("waiting", None).waiting_on_user(), Some("permission prompt"));
        // A panel the user opened is not the agent asking.
        let panel = entry("waiting", Some("dialog open"));
        assert_eq!(panel.waiting_on_user(), None);
        assert_eq!(panel.state_with(Some(true)), AgentState::Waiting);
        assert_eq!(panel.state_with(Some(false)), AgentState::Running);
        assert_eq!(entry("busy", None).waiting_on_user(), None);
    }

    #[test]
    fn live_registry_drops_dead_pids() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(
            dir.path().join("4000000.json"),
            r#"{"pid":4000000,"sessionId":"dead","status":"busy"}"#,
        )
        .unwrap();
        let me = std::process::id();
        std::fs::write(
            dir.path().join(format!("{}.json", me)),
            format!(r#"{{"pid":{},"sessionId":"alive","status":"idle"}}"#, me),
        )
        .unwrap();
        std::fs::write(dir.path().join("x.key"), "k").unwrap();
        let live = read_live_registry(dir.path());
        assert_eq!(live.len(), 1);
        assert_eq!(live[0].session_id, "alive");
    }

    #[test]
    fn proc_start_reads_a_filetime_and_shrugs_at_nonsense() {
        // The value Claude Code writes on Windows, and the epoch second it
        // means (checked against the `startedAt` of the same entry).
        let secs = proc_start_epoch_secs(&serde_json::json!("134332724004717918"));
        assert_eq!(secs, Some(1788798800));
        assert_eq!(
            proc_start_epoch_secs(&serde_json::json!(1788798800u64)),
            Some(1788798800)
        );
        assert_eq!(
            proc_start_epoch_secs(&serde_json::json!(1788798800123u64)),
            Some(1788798800)
        );
        // Not a time we can read: no opinion, rather than a wrong one.
        assert_eq!(proc_start_epoch_secs(&serde_json::json!("42")), None);
        assert_eq!(proc_start_epoch_secs(&serde_json::json!(null)), None);
        assert_eq!(proc_start_epoch_secs(&serde_json::json!("nope")), None);
    }

    #[test]
    fn live_registry_drops_a_recycled_pid() {
        // The file is a leftover: the pid is alive, but it belongs to another
        // process now (here: this test), started at another time.
        let dir = tempfile::tempdir().unwrap();
        let me = std::process::id();
        // 2010-01-01, comfortably before anything running today.
        std::fs::write(
            dir.path().join(format!("{}.json", me)),
            format!(
                r#"{{"pid":{},"sessionId":"ghost","status":"busy","procStart":"{}"}}"#,
                me,
                (1262304000u128 + 11_644_473_600) * 10_000_000
            ),
        )
        .unwrap();
        assert!(read_live_registry(dir.path()).is_empty());
    }

    #[test]
    fn last_context_is_the_last_main_answer() {
        let dir = std::env::temp_dir().join(format!("cortx-lastctx-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("s.jsonl");
        std::fs::write(
            &path,
            [
                r#"{"type":"user","message":{"role":"user","content":"hi"}}"#,
                r#"{"type":"assistant","message":{"id":"m1","model":"claude-opus-5-5","usage":{"input_tokens":10,"cache_creation_input_tokens":100,"cache_read_input_tokens":1000,"output_tokens":5}}}"#,
                r#"{"type":"assistant","isSidechain":true,"message":{"id":"m2","model":"claude-haiku-5-5","usage":{"input_tokens":99999}}}"#,
                r#"{"type":"assistant","message":{"id":"m3","model":"<synthetic>","usage":{"input_tokens":0}}}"#,
            ]
            .join("\n"),
        )
        .unwrap();
        assert_eq!(last_context(&path).unwrap(), Some((Some("claude-opus-5-5".to_string()), 1110)));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
