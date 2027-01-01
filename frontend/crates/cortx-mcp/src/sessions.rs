//! `cortx-mcp --sessions`: the orchestrator's tools, and nothing else.
//!
//! They reach the sessions open in CortX through the running app
//! (`cortx_core::orchestrator::request`). Apart from the main server, whose
//! forty tools on scripts and projects would only be in the way here.

use cortx_core::orchestrator::request;
use cortx_core::storage::Storage;
use rmcp::handler::server::router::tool::ToolRouter;
use rmcp::handler::server::wrapper::Parameters;
use rmcp::model::{CallToolResult, Content, Implementation, ProtocolVersion, ServerCapabilities, ServerInfo};
use rmcp::{schemars, tool, tool_handler, tool_router, ErrorData as McpError, ServerHandler};
use serde::Deserialize;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::Arc;

#[derive(Clone)]
pub struct SessionsMcp {
    app_dir: Arc<PathBuf>,
    tool_router: ToolRouter<SessionsMcp>,
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
pub struct ListParams {
    #[schemars(description = "Only this project: its name, or a part of it that names it alone.")]
    pub project: Option<String>,
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
pub struct ReadParams {
    #[schemars(description = "The session's id, from list_sessions.")]
    pub session: String,
    #[schemars(description = "How many of its last messages (6 by default, 40 at most).")]
    pub messages: Option<u32>,
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
pub struct SendParams {
    #[schemars(description = "The session's id, from list_sessions.")]
    pub session: String,
    #[schemars(description = "The prompt, complete: the session has not heard the person.")]
    pub text: String,
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
pub struct OpenParams {
    #[schemars(description = "The project to open it in: its name.")]
    pub project: Option<String>,
    #[schemars(description = "A folder instead of a project, as an absolute path.")]
    pub folder: Option<String>,
    #[schemars(description = "'claude' (default) or 'codex'.")]
    pub agent: Option<String>,
    #[schemars(description = "'gui' or 'cli'. Leave it out: the person's own choice applies.")]
    pub mode: Option<String>,
    #[schemars(description = "A short title for its tab: what it is about.")]
    pub title: Option<String>,
    #[schemars(description = "Its first prompt, complete.")]
    pub text: Option<String>,
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
pub struct SessionParams {
    #[schemars(description = "The session's id, from list_sessions.")]
    pub session: String,
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
pub struct RenameParams {
    #[schemars(description = "The session's id, from list_sessions.")]
    pub session: String,
    #[schemars(description = "Its new title.")]
    pub title: String,
}

fn given(pairs: &[(&str, Value)]) -> Value {
    Value::Object(pairs.iter().filter(|(_, v)| !v.is_null()).map(|(k, v)| (k.to_string(), v.clone())).collect())
}

#[tool_router]
impl SessionsMcp {
    pub fn new() -> anyhow::Result<Self> {
        Ok(Self { app_dir: Arc::new(Storage::new()?.app_dir().to_path_buf()), tool_router: Self::tool_router() })
    }

    /// What the app refuses is an answer for the agent, not a broken tool.
    async fn ask(&self, method: &'static str, params: Value) -> Result<CallToolResult, McpError> {
        let dir = self.app_dir.clone();
        let answer = tokio::task::spawn_blocking(move || request(&dir, method, params)).await.unwrap_or_else(|e| Err(e.to_string()));
        Ok(match answer {
            Ok(v) => CallToolResult::success(vec![Content::text(serde_json::to_string_pretty(&v).unwrap_or_default())]),
            Err(e) => CallToolResult::error(vec![Content::text(e)]),
        })
    }

    #[tool(
        description = "The sessions open in CortX, grouped by project, with what each one is at: title, agent, state, folder, last prompt, last reply. \
                       A project with no session is listed too. 'main' is the project's main session; 'guidance' is what the person wrote about working with it. \
                       States: working, waiting (free), needs-permission and asks-a-question (only the person can answer, in CortX), asleep (wakes when written to), \
                       running (not known, Codex), terminal (no agent in it).",
        annotations(read_only_hint = true)
    )]
    async fn list_sessions(&self, Parameters(p): Parameters<ListParams>) -> Result<CallToolResult, McpError> {
        self.ask("sessions.list", given(&[("project", json!(p.project))])).await
    }

    #[tool(description = "The last messages of a session, or what its screen shows.", annotations(read_only_hint = true))]
    async fn read_session(&self, Parameters(p): Parameters<ReadParams>) -> Result<CallToolResult, McpError> {
        self.ask("sessions.read", given(&[("session", json!(p.session)), ("messages", json!(p.messages))])).await
    }

    #[tool(description = "Hand a prompt to a session. Returns at once: CortX tells you when the session has finished. A session at work reads it when it can.")]
    async fn send_to_session(&self, Parameters(p): Parameters<SendParams>) -> Result<CallToolResult, McpError> {
        self.ask("sessions.send", json!({ "session": p.session, "text": p.text })).await
    }

    #[tool(description = "Open a new session in a project, in the background, with its first prompt.")]
    async fn open_session(&self, Parameters(p): Parameters<OpenParams>) -> Result<CallToolResult, McpError> {
        let params = given(&[
            ("project", json!(p.project)),
            ("folder", json!(p.folder)),
            ("agent", json!(p.agent)),
            ("mode", json!(p.mode)),
            ("title", json!(p.title)),
            ("text", json!(p.text)),
        ]);
        self.ask("sessions.open", params).await
    }

    #[tool(description = "Stop what a session is doing, as Esc does. Only when the person asks for it.")]
    async fn interrupt_session(&self, Parameters(p): Parameters<SessionParams>) -> Result<CallToolResult, McpError> {
        self.ask("sessions.interrupt", json!({ "session": p.session })).await
    }

    #[tool(
        description = "Let the person talk straight to one session: from now on what they say goes to it without passing by you. \
                       Only when they ask for it. They end it by saying 'fin du direct' or 'stop direct'."
    )]
    async fn connect_voice(&self, Parameters(p): Parameters<SessionParams>) -> Result<CallToolResult, McpError> {
        self.ask("voice.hold", json!({ "session": p.session })).await
    }

    #[tool(description = "Give a session's tab a title that says what it is about.")]
    async fn rename_session(&self, Parameters(p): Parameters<RenameParams>) -> Result<CallToolResult, McpError> {
        self.ask("sessions.rename", json!({ "session": p.session, "title": p.title })).await
    }

    #[tool(description = "Bring a session in front of the person, over what they are doing. Only when they ask to see it.")]
    async fn show_session(&self, Parameters(p): Parameters<SessionParams>) -> Result<CallToolResult, McpError> {
        self.ask("sessions.show", json!({ "session": p.session })).await
    }
}

#[tool_handler]
impl ServerHandler for SessionsMcp {
    fn get_info(&self) -> ServerInfo {
        ServerInfo::new(ServerCapabilities::builder().enable_tools().build())
            .with_server_info(Implementation::from_build_env())
            .with_protocol_version(ProtocolVersion::V_2024_11_05)
            .with_instructions("The coding sessions open in CortX, by project: find one, read it, hand it a prompt, open another.".to_string())
    }
}
