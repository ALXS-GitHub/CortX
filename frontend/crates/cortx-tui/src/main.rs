mod cli_error;
mod os_open;
mod tui;
mod util;

use std::io;
use std::process::ExitCode;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc};

use cli_error::{report_error, CortxError};

use clap::{Parser, Subcommand};
use cortx_core::models::{
    opt_text, opt_text_patch, App as CoreApp, AppSettings, GlobalScript, ImportOptions,
    ParameterPreset, Project, Script, ScriptParameter, Service, ShellAlias, StatusDefinition,
    TagDefinition, Tool,
};
use cortx_core::process_manager::{ProcessManager, RuntimeMeta};
use cortx_core::runtime_state::{
    self, EntityKind, RuntimeEntry, RuntimeStore,
};
use cortx_core::storage::Storage;


// ============================================================================
// Color control (#17)
// ============================================================================

/// Whether the current run should emit ANSI color escapes. Set once at
/// startup by `init_color()` from the CLI flag + env vars + isatty check,
/// then read by every truecolor formatter.
static SHOULD_COLORIZE: AtomicBool = AtomicBool::new(false);

/// Dimmed text (CortX's own lines around a script's output), when colours are on.
mod style {
    pub fn dim(s: &str) -> String {
        if super::SHOULD_COLORIZE.load(std::sync::atomic::Ordering::SeqCst) {
            format!("\x1b[2m{s}\x1b[0m")
        } else {
            s.to_string()
        }
    }
}

/// Resolve color preference using the standard precedence:
/// 1. `--no-color` flag → off
/// 2. `CLICOLOR_FORCE` env var (any non-empty value) → on (escape hatch)
/// 3. `NO_COLOR` env var (any non-empty value, https://no-color.org) → off
/// 4. stdout isatty → on; otherwise off
fn init_color(no_color_flag: bool) {
    use std::io::IsTerminal;
    let enabled = if no_color_flag {
        false
    } else if std::env::var_os("CLICOLOR_FORCE").is_some_and(|v| !v.is_empty()) {
        true
    } else if std::env::var_os("NO_COLOR").is_some_and(|v| !v.is_empty()) {
        false
    } else {
        std::io::stdout().is_terminal()
    };
    SHOULD_COLORIZE.store(enabled, Ordering::SeqCst);
}

fn should_colorize() -> bool {
    SHOULD_COLORIZE.load(Ordering::SeqCst)
}

// ============================================================================
// CLI definition
// ============================================================================

#[derive(Parser)]
#[command(
    name = "cortx",
    version,
    about = "CortX - Manage and run scripts, tools, projects & more",
    after_help = "For AI agents: run `cortx docs` to print the full LLM-oriented reference.\n\n\
                  Tip: `cortx <script_name>` is a shortcut for `cortx run <script_name>`."
)]
struct Cli {
    /// Output JSON instead of formatted tables
    #[arg(long, global = true)]
    json: bool,

    /// Disable ANSI color output regardless of terminal type.
    /// Color is also auto-disabled when stdout is not a TTY or when the
    /// NO_COLOR environment variable is set. Use CLICOLOR_FORCE=1 to
    /// force color even in non-TTY contexts.
    #[arg(long, global = true)]
    no_color: bool,

    #[command(subcommand)]
    command: Option<Command>,
}

#[derive(Subcommand)]
enum Command {
    /// Run a global script, the way the app and the TUI do: its parameters'
    /// defaults and its default preset (or the preset / values given, or its
    /// last run), in its own folder (or here, or a folder given). Its output
    /// goes to stdout, CortX's own lines to stderr, and cortx exits with the
    /// script's exit code.
    Run {
        /// Script name (any case) or id
        script: String,
        /// Arguments after the parameters (put them after `--`)
        #[arg(trailing_var_arg = true, allow_hyphen_values = true)]
        args: Vec<String>,
        /// A preset, by name or id (else the script's default preset)
        #[arg(short, long)]
        preset: Option<String>,
        /// A parameter's value: `name=value` (a switch: `name`, `name=false`); repeatable
        #[arg(short = 'P', long = "param", value_name = "NAME=VALUE")]
        params: Vec<String>,
        /// Leave an optional parameter out; repeatable
        #[arg(long = "off", value_name = "NAME")]
        off: Vec<String>,
        /// Start from the script's last run (from here, the TUI or the app)
        #[arg(long)]
        last: bool,
        /// Run in the current folder, not the script's own
        #[arg(long, conflicts_with = "dir")]
        here: bool,
        /// Run in this folder
        #[arg(long = "in", value_name = "DIR")]
        dir: Option<String>,
        /// Show what would run (command and folder), without running it
        #[arg(long)]
        dry_run: bool,
        /// Run detached in the background and return immediately with the PID.
        /// Logs go to <data>/runtime/<script_id>.log: `cortx logs <name>`,
        /// `cortx stop <name>`.
        #[arg(short = 'd', long)]
        detach: bool,
    },

    /// Stop a global script that was started with `cortx run --detach`.
    Stop {
        /// Script name
        script: String,
    },

    /// Tail the log of a global script that was started with `cortx run --detach`.
    /// Use `cortx ps` to see all running detached scripts.
    Logs {
        /// Script name
        script: String,
        #[arg(long, default_value_t = 100)]
        tail: usize,
        #[arg(short, long)]
        follow: bool,
    },

    /// List all scripts (shortcut for `script list`)
    Scripts,

    /// List or scan tools (shortcut for `tool list`)
    Tools {
        /// Scan system for installed tools (Scoop/Chocolatey)
        #[arg(long)]
        scan: bool,
    },

    /// Generate shell init script
    Init {
        /// Shell name: powershell, bash, zsh, fish
        shell: String,
    },

    /// Open the CortX Terminal window (starts the app if it is not running)
    Terminal {
        /// Scope the window to a project (name or id)
        #[arg(short, long)]
        project: Option<String>,
        /// Run a launch configuration (name or id) in the window
        #[arg(short, long)]
        layout: Option<String>,
    },

    /// Manage global scripts
    Script {
        #[command(subcommand)]
        action: ScriptAction,
    },

    /// Manage projects
    Project {
        #[command(subcommand)]
        action: ProjectAction,
    },

    /// Manage project services
    Service {
        #[command(subcommand)]
        action: ServiceAction,
    },

    /// Manage tools & config registry
    Tool {
        #[command(subcommand)]
        action: ToolAction,
    },

    /// Manage shell aliases / config
    Alias {
        #[command(subcommand)]
        command: AliasCommand,
    },

    /// Manage alias shims (real launcher files callable from any process)
    Shim {
        #[command(subcommand)]
        action: ShimAction,
    },

    /// Manage GUI applications
    App {
        #[command(subcommand)]
        action: AppAction,
    },

    /// Manage tag definitions
    Tag {
        #[command(subcommand)]
        action: TagAction,
    },

    /// Manage status definitions
    Status {
        #[command(subcommand)]
        action: StatusAction,
    },

    /// Manage settings
    Settings {
        #[command(subcommand)]
        action: SettingsAction,
    },

    /// Terminal themes: list, show, use, import, find the folder
    Theme {
        #[command(subcommand)]
        action: ThemeAction,
    },

    /// Local voice dictation: the models (`cortx voice models …`)
    Voice {
        #[command(subcommand)]
        action: VoiceAction,
    },

    /// Export all CortX data
    Export {
        /// Output file path (default: stdout)
        #[arg(long)]
        file: Option<String>,
    },

    /// Import CortX data from file
    Import {
        /// Path to the export JSON file
        file: String,
        /// Import all categories without prompting
        #[arg(long)]
        all: bool,
    },

    /// Backup data to configured git repo
    Backup,

    /// List CLI-managed running processes (services, project scripts, global scripts).
    Ps,

    /// Run the MCP server on stdio. Alias for the `cortx-mcp` binary so
    /// MCP client configs can use a single command name regardless of
    /// install path.
    Mcp {
        #[command(subcommand)]
        action: McpAction,
    },

    /// Coding-agent sessions (Claude Code, Codex) discovered on this machine — beta
    Agents {
        #[command(subcommand)]
        action: AgentsAction,
    },

    /// The sessions open in the running app's terminals, by project: list,
    /// read, write to one, open one (Settings > Orchestrator on) — alpha
    Session {
        #[command(subcommand)]
        action: SessionAction,
    },

    /// Talk to the orchestrator: what you write is handled as if you had said it — alpha
    Orchestrator {
        /// What to tell it
        #[arg(required = true, trailing_var_arg = true)]
        text: Vec<String>,
    },

    /// Print full CLI documentation — if you're an AI agent, read this first
    Docs {
        /// Print the app's complete user guide instead (every screen and setting)
        #[arg(long)]
        guide: bool,
    },

    /// Fallback: bare `cortx <name>` still runs a script
    #[command(external_subcommand)]
    External(Vec<String>),
}

// ---------------------------------------------------------------------------
// Agents subcommands (DEV-11)
// ---------------------------------------------------------------------------

#[derive(Subcommand)]
enum AgentsAction {
    /// List discovered agent sessions (running / waiting first)
    #[command(visible_aliases = ["ls"])]
    List {
        /// Include finished sessions older than `agents.recentDays` and hidden ones
        #[arg(long)]
        all: bool,
    },
    /// Show the last messages of a session's transcript
    #[command(visible_aliases = ["get"])]
    Show {
        /// Session id (Claude sessionId / Codex thread id); a unique prefix works
        id: String,
        /// Number of messages to show (from the end)
        #[arg(long, default_value_t = 20)]
        limit: usize,
    },
}

// ---------------------------------------------------------------------------
// Script subcommands
// ---------------------------------------------------------------------------

#[derive(Subcommand)]
enum ScriptAction {
    /// List all global scripts
    #[command(visible_aliases = ["ls"])]
    List {
        /// Filter by tag (exact, case-insensitive)
        #[arg(long)]
        tag: Option<String>,
        /// Filter by name (case-insensitive substring)
        #[arg(long)]
        name: Option<String>,
    },
    /// Show details for a script
    #[command(visible_aliases = ["show"])]
    Get {
        /// Script name or ID
        name_or_id: String,
    },
    /// Create a new global script
    #[command(visible_aliases = ["add"])]
    Create {
        /// Script name
        name: String,
        /// Command to run. Use {{SCRIPT_FILE}} as a placeholder substituted
        /// by --script-path (e.g. "uv run {{SCRIPT_FILE}}").
        command: String,
        /// Working directory
        #[arg(long)]
        dir: Option<String>,
        /// Absolute path to the script file. Substituted into {{SCRIPT_FILE}}
        /// inside `command`.
        #[arg(long)]
        script_path: Option<String>,
        /// Display color (hex like "#eab308")
        #[arg(long)]
        color: Option<String>,
        /// Tags
        #[arg(long)]
        tag: Option<Vec<String>>,
        /// Description
        #[arg(long)]
        description: Option<String>,
        /// Status
        #[arg(long)]
        status: Option<String>,
        /// Environment variables as KEY=VALUE pairs (repeatable)
        #[arg(long)]
        env: Option<Vec<String>>,
        /// Parameters as a JSON array of parameter objects, e.g.
        /// '[{"name":"input","paramType":"path","longFlag":"--input","required":true}]'.
        /// paramType: string, bool, number, enum, path.
        #[arg(long, conflicts_with = "detect_params")]
        parameters: Option<String>,
        /// Auto-detect parameters by running `<command> --help` and parsing its output
        #[arg(long)]
        detect_params: bool,
        /// Parameter presets as a JSON array, e.g.
        /// '[{"name":"fast","values":{"n":"5"}}]'. `id` is generated when omitted.
        #[arg(long)]
        presets: Option<String>,
    },
    /// Update an existing global script. An empty value clears an optional
    /// field, e.g. `--dir ""` or `--tag ""`.
    Update {
        /// Script name or ID
        name_or_id: String,
        /// New name
        #[arg(long)]
        name: Option<String>,
        /// New command
        #[arg(long)]
        command: Option<String>,
        /// Working directory ("" clears)
        #[arg(long)]
        dir: Option<String>,
        /// Absolute path to the script file ("" clears)
        #[arg(long)]
        script_path: Option<String>,
        /// Display color (hex like "#eab308"; "" clears)
        #[arg(long)]
        color: Option<String>,
        /// Tags (replaces all; --tag "" clears)
        #[arg(long)]
        tag: Option<Vec<String>>,
        /// Description ("" clears)
        #[arg(long)]
        description: Option<String>,
        /// Status ("" clears)
        #[arg(long)]
        status: Option<String>,
        /// Environment variables as KEY=VALUE pairs (replaces all; --env "" clears)
        #[arg(long)]
        env: Option<Vec<String>>,
        /// Parameters as a JSON array (replaces all; "" or "[]" clears). See `script create --help`.
        #[arg(long, conflicts_with = "detect_params")]
        parameters: Option<String>,
        /// Re-detect parameters by running `<command> --help` (replaces all)
        #[arg(long)]
        detect_params: bool,
        /// Parameter presets as a JSON array (replaces all; "" or "[]" clears)
        #[arg(long)]
        presets: Option<String>,
        /// Default preset, by name or ID ("" clears)
        #[arg(long)]
        default_preset: Option<String>,
        /// Mark/unmark as favorite (e.g. --favorite true)
        #[arg(long)]
        favorite: Option<bool>,
    },
    /// Detect a command's CLI parameters by running it with `--help`.
    /// Prints what it finds; saves nothing (use `--detect-params` on create/update to save).
    DetectParams {
        /// Command to inspect. Use {{SCRIPT_FILE}} as a placeholder for --script-path.
        command: String,
        /// Absolute path to the script file, substituted into {{SCRIPT_FILE}}
        #[arg(long)]
        script_path: Option<String>,
    },
    /// Delete a global script
    #[command(visible_aliases = ["remove", "rm"])]
    Delete {
        /// Script name or ID
        name_or_id: String,
        /// Skip confirmation prompt
        #[arg(long)]
        yes: bool,
    },
}

// ---------------------------------------------------------------------------
// Project subcommands
// ---------------------------------------------------------------------------

#[derive(Subcommand)]
enum ProjectAction {
    /// List all projects
    #[command(visible_aliases = ["ls"])]
    List {
        /// Filter by tag (exact, case-insensitive)
        #[arg(long)]
        tag: Option<String>,
        /// Filter by name (case-insensitive substring)
        #[arg(long)]
        name: Option<String>,
        /// Filter by root path (case-insensitive substring)
        #[arg(long)]
        path: Option<String>,
        /// Include subcollections in --json output. Comma-separated subset of
        /// {services, scripts, envFiles}, or "all". Default is shallow:
        /// scalar fields plus serviceCount / scriptCount / envFileCount.
        #[arg(long, value_delimiter = ',')]
        include: Vec<String>,
    },
    /// Show project details
    #[command(visible_aliases = ["show"])]
    Get {
        /// Project name or ID
        name_or_id: String,
    },
    /// Create a new project
    #[command(visible_aliases = ["add"])]
    Create {
        /// Project name
        name: String,
        /// Root path
        path: String,
        /// Description
        #[arg(long)]
        description: Option<String>,
        /// Tags
        #[arg(long)]
        tag: Option<Vec<String>>,
        /// Status
        #[arg(long)]
        status: Option<String>,
        /// Toolbox documentation URL (a path starting with "/" is joined to
        /// the `toolboxBaseUrl` setting)
        #[arg(long)]
        toolbox_url: Option<String>,
        /// Path to the project's image/logo
        #[arg(long)]
        image_path: Option<String>,
    },
    /// Update an existing project. An empty value clears an optional field,
    /// e.g. `--toolbox-url ""`.
    Update {
        /// Project name or ID
        name_or_id: String,
        /// New name
        #[arg(long)]
        name: Option<String>,
        /// New root path
        #[arg(long)]
        path: Option<String>,
        /// Description ("" clears)
        #[arg(long)]
        description: Option<String>,
        /// Tags (replaces all; --tag "" clears)
        #[arg(long)]
        tag: Option<Vec<String>>,
        /// Status ("" clears)
        #[arg(long)]
        status: Option<String>,
        /// Toolbox documentation URL ("" clears)
        #[arg(long)]
        toolbox_url: Option<String>,
        /// Path to the project's image/logo ("" clears)
        #[arg(long)]
        image_path: Option<String>,
        /// Mark/unmark as favorite (e.g. --favorite true)
        #[arg(long)]
        favorite: Option<bool>,
    },
    /// Manage the scripts of a project (list, add, update, delete).
    /// Run them with `cortx project run`.
    Script {
        #[command(subcommand)]
        action: ProjectScriptAction,
    },
    /// Delete a project
    #[command(visible_aliases = ["remove", "rm"])]
    Delete {
        /// Project name or ID
        name_or_id: String,
        /// Skip confirmation prompt
        #[arg(long)]
        yes: bool,
    },
    /// Run a project-scoped script detached. Returns the PID immediately;
    /// logs stream to `<app_dir>/runtime/<script_id>.log`.
    Run {
        /// Project name or ID
        project: String,
        /// Script name or ID (within the project)
        script: String,
        /// Extra arguments to pass to the script
        #[arg(trailing_var_arg = true, allow_hyphen_values = true)]
        args: Vec<String>,
    },
    /// Stop a running project script (kills the process tree).
    Stop {
        project: String,
        script: String,
    },
    /// Show the runtime state of a project script: PID, uptime, command.
    Status {
        project: String,
        script: String,
    },
    /// Print buffered logs for a project script.
    Logs {
        project: String,
        script: String,
        #[arg(long, default_value_t = 100)]
        tail: usize,
        #[arg(short, long)]
        follow: bool,
    },
}

// ---------------------------------------------------------------------------
// Project script subcommands
// ---------------------------------------------------------------------------

#[derive(Subcommand)]
enum ProjectScriptAction {
    /// List the scripts of a project
    #[command(visible_aliases = ["ls"])]
    List {
        /// Project name or ID
        project: String,
    },
    /// Add a script to a project
    #[command(visible_aliases = ["create"])]
    Add {
        /// Project name or ID
        project: String,
        /// Script name
        name: String,
        /// Command to run. Use {{SCRIPT_FILE}} as a placeholder substituted
        /// by --script-path.
        command: String,
        /// Working directory, relative to the project root (default: ".")
        #[arg(long)]
        dir: Option<String>,
        /// Description
        #[arg(long)]
        description: Option<String>,
        /// Absolute path to the script file (substituted into {{SCRIPT_FILE}})
        #[arg(long)]
        script_path: Option<String>,
        /// Color hex (e.g. "#eab308")
        #[arg(long)]
        color: Option<String>,
        /// Service of the same project to link, by name or ID (repeatable)
        #[arg(long)]
        link_service: Option<Vec<String>>,
    },
    /// Update a project script. An empty value clears an optional field.
    Update {
        /// Project name or ID
        project: String,
        /// Script name or ID (within the project)
        script: String,
        /// New name
        #[arg(long)]
        name: Option<String>,
        /// New command
        #[arg(long)]
        command: Option<String>,
        /// Working directory, relative to the project root ("" = project root)
        #[arg(long)]
        dir: Option<String>,
        /// Description ("" clears)
        #[arg(long)]
        description: Option<String>,
        /// Absolute path to the script file ("" clears)
        #[arg(long)]
        script_path: Option<String>,
        /// Color hex ("" clears)
        #[arg(long)]
        color: Option<String>,
        /// Linked services, by name or ID (replaces all; --link-service "" clears)
        #[arg(long)]
        link_service: Option<Vec<String>>,
    },
    /// Delete a project script
    #[command(visible_aliases = ["remove", "rm"])]
    Delete {
        /// Project name or ID
        project: String,
        /// Script name or ID (within the project)
        script: String,
        /// Skip confirmation prompt
        #[arg(long)]
        yes: bool,
    },
}

// ---------------------------------------------------------------------------
// Service subcommands
// ---------------------------------------------------------------------------

#[derive(Subcommand)]
enum ServiceAction {
    /// List services for a project
    #[command(visible_aliases = ["ls"])]
    List {
        /// Project name or ID
        project: String,
    },
    /// Add a service to a project
    #[command(visible_aliases = ["create"])]
    Add {
        /// Project name or ID
        project: String,
        /// Service name
        name: String,
        /// Working directory (relative to project root)
        dir: String,
        /// Command to run
        command: String,
        /// Mode definitions as name=cmd pairs
        #[arg(long)]
        mode: Option<Vec<String>>,
        /// Default mode name
        #[arg(long)]
        default_mode: Option<String>,
        /// Extra arguments appended to the command
        #[arg(long, allow_hyphen_values = true)]
        extra_args: Option<String>,
        /// Arg preset definitions as name=args pairs (repeatable)
        #[arg(long)]
        arg_preset: Option<Vec<String>>,
        /// Default arg preset name
        #[arg(long)]
        default_arg_preset: Option<String>,
        /// Port number
        #[arg(long)]
        port: Option<u16>,
        /// Color hex
        #[arg(long)]
        color: Option<String>,
        /// Environment variables as KEY=VALUE pairs (repeatable)
        #[arg(long)]
        env: Option<Vec<String>>,
    },
    /// Update a service. An empty value clears an optional field, e.g.
    /// `--port ""` or `--mode ""`.
    Update {
        /// Service ID
        id: String,
        /// New name
        #[arg(long)]
        name: Option<String>,
        /// New command
        #[arg(long)]
        command: Option<String>,
        /// Working directory
        #[arg(long)]
        dir: Option<String>,
        /// Mode definitions as name=cmd pairs (replaces all modes; --mode "" clears)
        #[arg(long)]
        mode: Option<Vec<String>>,
        /// Default mode name ("" clears)
        #[arg(long)]
        default_mode: Option<String>,
        /// Extra arguments appended to the command ("" clears)
        #[arg(long, allow_hyphen_values = true)]
        extra_args: Option<String>,
        /// Arg preset definitions as name=args pairs (replaces all presets; --arg-preset "" clears)
        #[arg(long)]
        arg_preset: Option<Vec<String>>,
        /// Default arg preset name ("" clears)
        #[arg(long)]
        default_arg_preset: Option<String>,
        /// Port number ("" clears)
        #[arg(long, value_parser = parse_clearable::<u16>)]
        port: Option<Clearable<u16>>,
        /// Color hex (e.g. "#eab308"; "" clears)
        #[arg(long)]
        color: Option<String>,
        /// Environment variables as KEY=VALUE pairs (replaces all; --env "" clears)
        #[arg(long)]
        env: Option<Vec<String>>,
    },
    /// Delete a service
    #[command(visible_aliases = ["remove", "rm"])]
    Delete {
        /// Service ID
        id: String,
        /// Skip confirmation prompt
        #[arg(long)]
        yes: bool,
    },
    /// Start a service. With CortX open, the app runs it in its terminal (as
    /// its Start button); otherwise detached. Returns the PID; logs stream to
    /// `<app_dir>/runtime/<service_id>.log`.
    Start {
        /// Project name or ID
        project: String,
        /// Service name or ID (within the project)
        service: String,
        /// Mode name (overrides the service's default_mode)
        #[arg(long)]
        mode: Option<String>,
        /// Arg preset name (overrides the service's default_arg_preset)
        #[arg(long)]
        arg_preset: Option<String>,
    },
    /// Stop a running service (kills the process tree).
    Stop {
        project: String,
        service: String,
    },
    /// Show the runtime state of a service: PID, uptime, last log lines.
    Status {
        project: String,
        service: String,
    },
    /// Print buffered logs for a service.
    Logs {
        project: String,
        service: String,
        /// Tail the last N lines (default 100)
        #[arg(long, default_value_t = 100)]
        tail: usize,
        /// Follow the log file and print new lines as they arrive
        #[arg(short, long)]
        follow: bool,
    },
}

// ---------------------------------------------------------------------------
// Tool subcommands
// ---------------------------------------------------------------------------

#[derive(Subcommand)]
enum ToolAction {
    /// List all tools
    #[command(visible_aliases = ["ls"])]
    List {
        /// Filter by tag (exact, case-insensitive)
        #[arg(long)]
        tag: Option<String>,
        /// Filter by name (case-insensitive substring)
        #[arg(long)]
        name: Option<String>,
        /// Scan system for installed tools (Scoop/Chocolatey)
        #[arg(long)]
        scan: bool,
    },
    /// Show details for a tool
    #[command(visible_aliases = ["show"])]
    Get {
        /// Tool name or ID
        name_or_id: String,
    },
    /// Register a new tool
    #[command(visible_aliases = ["add"])]
    Create {
        /// Tool name
        name: String,
        /// Description
        #[arg(long)]
        description: Option<String>,
        /// Tags
        #[arg(long)]
        tag: Option<Vec<String>>,
        /// Status (default: Active)
        #[arg(long)]
        status: Option<String>,
        /// Install method (e.g. scoop, choco, winget, manual)
        #[arg(long)]
        install_method: Option<String>,
        /// Install location path
        #[arg(long)]
        install_location: Option<String>,
        /// Version string
        #[arg(long)]
        version: Option<String>,
        /// Homepage URL
        #[arg(long)]
        homepage: Option<String>,
        /// Color hex
        #[arg(long)]
        color: Option<String>,
        /// Config paths as "label=path" or "label=path:dir" for directories
        #[arg(long)]
        config_path: Option<Vec<String>>,
        /// Toolbox documentation link: a full URL, or a path starting with "/"
        /// that is joined to the `toolboxBaseUrl` setting (e.g. /tools/dev/cli/fd)
        #[arg(long)]
        toolbox_url: Option<String>,
        /// Free-form notes
        #[arg(long)]
        notes: Option<String>,
        /// Tool that replaces this one, by name or ID (e.g. for a Deprecated tool)
        #[arg(long)]
        replaced_by: Option<String>,
    },
    /// Update an existing tool. An empty value clears an optional field,
    /// e.g. `--toolbox-url ""`.
    Update {
        /// Tool name or ID
        name_or_id: String,
        /// New name
        #[arg(long)]
        name: Option<String>,
        /// Description ("" clears)
        #[arg(long)]
        description: Option<String>,
        /// Tags (replaces all; --tag "" clears)
        #[arg(long)]
        tag: Option<Vec<String>>,
        /// Status ("" clears)
        #[arg(long)]
        status: Option<String>,
        /// Install method, e.g. scoop, choco, winget, manual ("" clears)
        #[arg(long)]
        install_method: Option<String>,
        /// Install location path ("" clears)
        #[arg(long)]
        install_location: Option<String>,
        /// Version string ("" clears)
        #[arg(long)]
        version: Option<String>,
        /// Homepage URL ("" clears)
        #[arg(long)]
        homepage: Option<String>,
        /// Color hex ("" clears)
        #[arg(long)]
        color: Option<String>,
        /// Config paths as "label=path" or "label=path:dir" for directories
        /// (replaces all; --config-path "" clears)
        #[arg(long)]
        config_path: Option<Vec<String>>,
        /// Toolbox documentation link: a full URL, or a path starting with "/"
        /// joined to the `toolboxBaseUrl` setting ("" clears)
        #[arg(long)]
        toolbox_url: Option<String>,
        /// Free-form notes ("" clears)
        #[arg(long)]
        notes: Option<String>,
        /// Tool that replaces this one, by name or ID ("" clears)
        #[arg(long)]
        replaced_by: Option<String>,
        /// Mark/unmark as favorite (e.g. --favorite true)
        #[arg(long)]
        favorite: Option<bool>,
    },
    /// Delete a tool
    #[command(visible_aliases = ["remove", "rm"])]
    Delete {
        /// Tool name or ID
        name_or_id: String,
        /// Skip confirmation prompt
        #[arg(long)]
        yes: bool,
    },
}

// ---------------------------------------------------------------------------
// Alias subcommands
// ---------------------------------------------------------------------------

#[derive(Subcommand)]
enum AliasCommand {
    /// List all aliases
    #[command(visible_aliases = ["ls"])]
    List {
        /// Filter by name (case-insensitive substring)
        #[arg(long)]
        name: Option<String>,
    },
    /// Show details for an alias
    #[command(visible_aliases = ["show"])]
    Get {
        /// Alias name
        name: String,
    },
    /// Add a new alias
    #[command(visible_aliases = ["create"])]
    Add {
        /// Alias name (e.g. "cc")
        name: String,
        /// Command to alias (e.g. "claude --dangerously-skip-permissions")
        command: String,
        /// Optional description
        #[arg(short, long)]
        description: Option<String>,
        /// Alias type: function (default), script, init
        #[arg(short = 't', long = "type")]
        alias_type: Option<String>,
        /// Per-shell setup code as shell=code (e.g. "powershell=Remove-Alias ls -Force")
        #[arg(long)]
        setup: Option<Vec<String>>,
        /// Per-shell script content as shell=code (for script/init types)
        #[arg(long)]
        script: Option<Vec<String>>,
        /// Tool to link, by name or ID
        #[arg(long)]
        tool_id: Option<String>,
        /// Also generate a shim so the alias is callable from any process
        /// (agents, scheduled tasks) — not just shells that source `cortx init`.
        /// Only applies to function-type aliases. See `cortx shim`.
        #[arg(long)]
        shim: bool,
        /// Tags
        #[arg(long)]
        tag: Option<Vec<String>>,
        /// Status
        #[arg(long)]
        status: Option<String>,
        /// Execution order for init script (lower runs first)
        #[arg(long)]
        execution_order: Option<u32>,
    },
    /// Update an existing alias. An empty value clears an optional field,
    /// e.g. `--tool-id ""` or `--execution-order ""`.
    Update {
        /// Alias name or ID
        name_or_id: String,
        /// New name
        #[arg(long)]
        name: Option<String>,
        /// New command
        #[arg(long)]
        command: Option<String>,
        /// Description ("" clears)
        #[arg(short, long)]
        description: Option<String>,
        /// Alias type: function, script, init
        #[arg(short = 't', long = "type")]
        alias_type: Option<String>,
        /// Execution order for init script ("" clears)
        #[arg(long, value_parser = parse_clearable::<u32>)]
        execution_order: Option<Clearable<u32>>,
        /// Tags (replaces all; --tag "" clears)
        #[arg(long)]
        tag: Option<Vec<String>>,
        /// Enable/disable shim generation for this alias (e.g. --shim true).
        #[arg(long)]
        shim: Option<bool>,
        /// Status ("" clears)
        #[arg(long)]
        status: Option<String>,
        /// Per-shell setup code as shell=code (replaces all; --setup "" clears)
        #[arg(long)]
        setup: Option<Vec<String>>,
        /// Per-shell script content as shell=code (replaces all; --script "" clears)
        #[arg(long)]
        script: Option<Vec<String>>,
        /// Tool to link, by name or ID ("" unlinks)
        #[arg(long)]
        tool_id: Option<String>,
        /// Mark/unmark as favorite (e.g. --favorite true)
        #[arg(long)]
        favorite: Option<bool>,
    },
    /// Remove an alias by name
    #[command(visible_aliases = ["delete", "rm"])]
    Remove {
        /// Alias name to remove
        name: String,
    },
}

// ---------------------------------------------------------------------------
// Shim subcommands
// ---------------------------------------------------------------------------

#[derive(Subcommand)]
enum ShimAction {
    /// List shimmed aliases and show the shim directory + PATH status
    #[command(visible_aliases = ["ls"])]
    List,
    /// Reconcile the shim directory with current aliases (write/remove shims)
    Sync,
    /// Print the shim directory and whether it is on PATH
    Path,
    /// Add the shim directory to your user PATH (one-time; restart shells after)
    Install,
}

// ---------------------------------------------------------------------------
// App subcommands
// ---------------------------------------------------------------------------

#[derive(Subcommand)]
enum AppAction {
    /// List all apps
    #[command(visible_aliases = ["ls"])]
    List {
        /// Filter by name (case-insensitive substring)
        #[arg(long)]
        name: Option<String>,
    },
    /// Show details for an app
    #[command(visible_aliases = ["show"])]
    Get {
        /// App name or ID
        name_or_id: String,
    },
    /// Register a new app
    #[command(visible_aliases = ["add"])]
    Create {
        /// App name
        name: String,
        /// Description
        #[arg(long)]
        description: Option<String>,
        /// Path to executable
        #[arg(long)]
        executable: Option<String>,
        /// Tags
        #[arg(long)]
        tag: Option<Vec<String>>,
        /// Status
        #[arg(long)]
        status: Option<String>,
        /// Homepage URL
        #[arg(long)]
        homepage: Option<String>,
        /// Launch arguments
        #[arg(long, allow_hyphen_values = true)]
        launch_args: Option<String>,
        /// Color hex
        #[arg(long)]
        color: Option<String>,
        /// Config paths as "label=path" or "label=path:dir" for directories
        #[arg(long)]
        config_path: Option<Vec<String>>,
        /// Version string
        #[arg(long)]
        version: Option<String>,
        /// Toolbox documentation link: a full URL, or a path starting with "/"
        /// that is joined to the `toolboxBaseUrl` setting
        #[arg(long)]
        toolbox_url: Option<String>,
        /// Free-form notes
        #[arg(long)]
        notes: Option<String>,
    },
    /// Update an existing app. An empty value clears an optional field,
    /// e.g. `--toolbox-url ""`.
    Update {
        /// App name or ID
        name_or_id: String,
        /// New name
        #[arg(long)]
        name: Option<String>,
        /// Description ("" clears)
        #[arg(long)]
        description: Option<String>,
        /// Path to executable ("" clears)
        #[arg(long)]
        executable: Option<String>,
        /// Tags (replaces all; --tag "" clears)
        #[arg(long)]
        tag: Option<Vec<String>>,
        /// Status ("" clears)
        #[arg(long)]
        status: Option<String>,
        /// Homepage URL ("" clears)
        #[arg(long)]
        homepage: Option<String>,
        /// Config paths as "label=path" or "label=path:dir" for directories
        /// (replaces all; --config-path "" clears)
        #[arg(long)]
        config_path: Option<Vec<String>>,
        /// Launch arguments ("" clears)
        #[arg(long, allow_hyphen_values = true)]
        launch_args: Option<String>,
        /// Color hex ("" clears)
        #[arg(long)]
        color: Option<String>,
        /// Version string ("" clears)
        #[arg(long)]
        version: Option<String>,
        /// Toolbox documentation link ("" clears)
        #[arg(long)]
        toolbox_url: Option<String>,
        /// Free-form notes ("" clears)
        #[arg(long)]
        notes: Option<String>,
        /// Mark/unmark as favorite (e.g. --favorite true)
        #[arg(long)]
        favorite: Option<bool>,
    },
    /// Delete an app
    #[command(visible_aliases = ["remove", "rm"])]
    Delete {
        /// App name or ID
        name_or_id: String,
        /// Skip confirmation prompt
        #[arg(long)]
        yes: bool,
    },
    /// Launch an app by name
    Launch {
        /// App name (case-insensitive partial match)
        name: String,
    },
}

// ---------------------------------------------------------------------------
// Tag subcommands
// ---------------------------------------------------------------------------

#[derive(Subcommand)]
enum TagAction {
    /// List all tag definitions
    #[command(visible_aliases = ["ls"])]
    List,
    /// Create a new tag definition
    #[command(visible_aliases = ["add"])]
    Create {
        /// Tag name
        name: String,
        /// Color hex (e.g. "#ff5500")
        #[arg(long)]
        color: Option<String>,
        /// Sort order
        #[arg(long)]
        order: Option<u32>,
    },
    /// Update a tag definition. An empty value clears an optional field,
    /// e.g. `--color ""`.
    Update {
        /// Current tag name
        name: String,
        /// New name
        #[arg(long = "name")]
        new_name: Option<String>,
        /// Color hex ("" clears)
        #[arg(long)]
        color: Option<String>,
        /// Sort order ("" clears)
        #[arg(long, value_parser = parse_clearable::<u32>)]
        order: Option<Clearable<u32>>,
    },
    /// Delete a tag definition
    #[command(visible_aliases = ["remove", "rm"])]
    Delete {
        /// Tag name
        name: String,
        /// Skip confirmation prompt
        #[arg(long)]
        yes: bool,
    },
}

// ---------------------------------------------------------------------------
// MCP subcommands
// ---------------------------------------------------------------------------

#[derive(Subcommand)]
enum SessionAction {
    /// List the open sessions with their project, state and last prompt
    #[command(visible_aliases = ["ls"])]
    List {
        /// Only this project (name or id)
        #[arg(short, long)]
        project: Option<String>,
    },
    /// Show a session's last messages (or its screen)
    Read {
        /// Session id (`cortx session list`)
        session: String,
        /// How many messages
        #[arg(short = 'n', long, default_value_t = 6)]
        messages: u32,
    },
    /// Hand a prompt to a session; `-` reads it from stdin
    Send {
        /// Session id
        session: String,
        #[arg(required = true, trailing_var_arg = true)]
        text: Vec<String>,
    },
    /// Open a session in the background, with its first prompt if one is given
    Open {
        /// Project (name or id)
        #[arg(short, long, required_unless_present = "dir")]
        project: Option<String>,
        /// A folder instead of a project
        #[arg(long = "in", value_name = "DIR")]
        dir: Option<String>,
        /// claude or codex
        #[arg(short, long, default_value = "claude")]
        agent: String,
        /// gui or cli (default: as "New agent" opens them)
        #[arg(short, long)]
        mode: Option<String>,
        /// The tab's title
        #[arg(short, long)]
        title: Option<String>,
        /// The first prompt
        text: Vec<String>,
    },
    /// Stop what a session is doing, as Esc does
    Interrupt { session: String },
    /// Give a session's tab a title
    Rename { session: String, title: String },
    /// Bring a session to the front
    Show { session: String },
    /// Send what you say straight to this session; without one, to the
    /// orchestrator again
    Voice { session: Option<String> },
}

#[derive(Subcommand)]
enum McpAction {
    /// Spawn the cortx-mcp binary on stdio for MCP clients.
    Serve,
}

// ---------------------------------------------------------------------------
// Status subcommands
// ---------------------------------------------------------------------------

#[derive(Subcommand)]
enum StatusAction {
    /// List all status definitions
    #[command(visible_aliases = ["ls"])]
    List,
    /// Create a new status definition
    #[command(visible_aliases = ["add"])]
    Create {
        /// Status name
        name: String,
        /// Color hex (e.g. "#22c55e")
        #[arg(long)]
        color: Option<String>,
        /// Sort order
        #[arg(long)]
        order: Option<u32>,
    },
    /// Update a status definition. An empty value clears an optional field,
    /// e.g. `--color ""`.
    Update {
        /// Current status name
        name: String,
        /// New name
        #[arg(long = "name")]
        new_name: Option<String>,
        /// Color hex ("" clears)
        #[arg(long)]
        color: Option<String>,
        /// Sort order ("" clears)
        #[arg(long, value_parser = parse_clearable::<u32>)]
        order: Option<Clearable<u32>>,
    },
    /// Delete a status definition
    #[command(visible_aliases = ["remove", "rm"])]
    Delete {
        /// Status name
        name: String,
        /// Skip confirmation prompt
        #[arg(long)]
        yes: bool,
    },
}

// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Settings subcommands
// ---------------------------------------------------------------------------

#[derive(Subcommand)]
enum VoiceAction {
    /// The local voice models: list, add to your catalog, remove, find the files
    Models {
        #[command(subcommand)]
        action: VoiceModelsAction,
    },
}

#[derive(Subcommand)]
enum VoiceModelsAction {
    /// List the models (installed or not, size, memory, engine, where from)
    #[command(visible_aliases = ["ls"])]
    List,
    /// Add models to your catalog from a YAML file (one model, a list, or a
    /// catalog with `models:` / `components:`); same id = replaced
    #[command(visible_aliases = ["create"])]
    Add {
        /// The YAML file (`-` reads stdin)
        file: String,
    },
    /// Delete a model's downloaded files; `--catalog` also takes it out of
    /// your catalog (a built-in one comes back as it was)
    #[command(visible_aliases = ["delete", "rm"])]
    Remove {
        id: String,
        #[arg(long)]
        catalog: bool,
    },
    /// Print your catalog file and the folder the models are downloaded to
    Path,
}

#[derive(Subcommand)]
enum ThemeAction {
    /// List the themes (key, name, light or dark, bundled or yours, the mode using it)
    #[command(visible_aliases = ["ls"])]
    List,
    /// Print a theme's YAML (its whole file)
    #[command(visible_aliases = ["show"])]
    Get {
        /// Theme key (the file name without .yaml)
        key: String,
    },
    /// Use a theme: for dark mode, light mode, or both (default: both)
    Set {
        /// Theme key (the file name without .yaml)
        key: String,
        /// Which mode uses it: dark, light or both
        #[arg(long, default_value = "both")]
        mode: String,
    },
    /// Import a theme file (Warp's YAML format) or a whole folder of them
    Import {
        /// A .yaml file or a folder
        path: std::path::PathBuf,
    },
    /// Print the themes folder (write a <key>.yaml there to add a theme)
    Path,
}

#[derive(Subcommand)]
enum SettingsAction {
    /// Display all settings
    #[command(visible_aliases = ["show"])]
    Get,
    /// Set a settings value. Any key from `cortx settings get --json` works,
    /// as a dotted camelCase path (e.g. terminal.fontSize, agents.recentDays).
    /// The value is read as JSON when it parses (true, 14, null, ["a"]),
    /// otherwise as a string; "" or null clears an optional setting.
    Set {
        /// Setting key path (e.g. terminal.preset, toolboxBaseUrl, terminal.fontFamily)
        key: String,
        /// Value to set
        #[arg(allow_hyphen_values = true)]
        value: String,
    },
}

// ============================================================================
// Name/ID resolver
// ============================================================================

fn resolve_by_name_or_id<'a, T>(
    items: &'a [T],
    name_or_id: &str,
    resource: &str,
    get_id: impl Fn(&T) -> &str,
    get_name: impl Fn(&T) -> &str,
) -> Result<&'a T, CortxError> {
    // Try exact ID first
    if let Some(item) = items.iter().find(|i| get_id(i) == name_or_id) {
        return Ok(item);
    }
    // Then case-insensitive name
    let lower = name_or_id.to_lowercase();
    if let Some(item) = items.iter().find(|i| get_name(i).to_lowercase() == lower) {
        return Ok(item);
    }
    // Last: NOT_FOUND with Did-you-mean candidates (#23).
    let names: Vec<&str> = items.iter().map(|i| get_name(i)).collect();
    let suggestions = cli_error::suggest_names(name_or_id, &names, 3);
    Err(CortxError::not_found(resource, name_or_id).with_suggestions(suggestions))
}

/// Case-insensitive substring match. Returns true when `needle` is `None`
/// (no filter active) or when `haystack` contains `needle`. Used by every
/// `list` subcommand's `--name` / `--path` filter (#19).
fn matches_substr(haystack: &str, needle: Option<&str>) -> bool {
    match needle {
        None => true,
        Some(n) => haystack.to_lowercase().contains(&n.to_lowercase()),
    }
}

// ============================================================================
// Delete confirmation
// ============================================================================

/// Parse config path entries from CLI: "label=path" or "label=path:dir"
fn parse_config_paths(entries: &[String]) -> Vec<cortx_core::models::ToolConfigPath> {
    entries.iter().filter_map(|entry| {
        let (main_part, is_dir) = if entry.ends_with(":dir") {
            (&entry[..entry.len() - 4], true)
        } else {
            (entry.as_str(), false)
        };
        if let Some(pos) = main_part.find('=') {
            Some(cortx_core::models::ToolConfigPath {
                label: main_part[..pos].to_string(),
                path: main_part[pos + 1..].to_string(),
                is_directory: is_dir,
            })
        } else {
            None
        }
    }).collect()
}

// ============================================================================
// Optional fields: create values and clearing on update
// ============================================================================
//
// Same rule as the app and the MCP server (`cortx_core::models::opt_text_patch`):
// on `update`, an absent flag leaves the field alone and an empty value clears
// it (`--toolbox-url ""` → no link). On `create`, a blank value is no value.

/// Create-side optional text: trimmed, blank → `None`.
fn create_text(value: Option<&str>) -> Option<String> {
    opt_text(value.map(str::to_string))
}

/// Update-side optional text: absent → no change, `""` → `None`, text → trimmed.
fn patch_text(target: &mut Option<String>, value: &Option<String>) {
    if let Some(v) = opt_text_patch(value.clone()) {
        *target = v;
    }
}

/// A repeatable list flag (`--tag`, `--link-service`): entries are trimmed and
/// blank ones dropped, so `--tag ""` clears the list.
fn clean_list(entries: &[String]) -> Vec<String> {
    entries
        .iter()
        .map(|e| e.trim())
        .filter(|e| !e.is_empty())
        .map(str::to_string)
        .collect()
}

/// A `KEY=VALUE` map flag (`--env`, `--mode`, `--setup`…): an empty map
/// (e.g. `--env ""`) means "no map".
fn map_or_none(entries: &[String]) -> Option<std::collections::HashMap<String, String>> {
    let map = parse_shell_map(entries);
    if map.is_empty() { None } else { Some(map) }
}

/// A number flag on `update` that can be cleared with `""`. Parsed by
/// [`parse_clearable`]; the alias keeps clap from treating the flag's
/// `Option<Option<T>>` as "value optional".
type Clearable<T> = Option<T>;

fn parse_clearable<T>(s: &str) -> Result<Clearable<T>, String>
where
    T: std::str::FromStr,
    T::Err: std::fmt::Display,
{
    let s = s.trim();
    if s.is_empty() {
        Ok(None)
    } else {
        s.parse::<T>().map(Some).map_err(|e| e.to_string())
    }
}

/// Resolve a tool reference (name or ID) given to `--replaced-by` / `--tool-id`
/// to the tool's ID. `""` → `Some(None)` (clear), absent → `None` (no change).
fn resolve_tool_ref(storage: &Storage, value: Option<&str>) -> anyhow::Result<Option<Option<String>>> {
    match opt_text_patch(value.map(str::to_string)) {
        None => Ok(None),
        Some(None) => Ok(Some(None)),
        Some(Some(r)) => {
            let tools = storage.get_all_tools();
            let tool = resolve_by_name_or_id(&tools, &r, "tool", |t| &t.id, |t| &t.name)?;
            Ok(Some(Some(tool.id.clone())))
        }
    }
}

/// `--parameters <JSON>`: a JSON array of `ScriptParameter`. `""` → empty list.
fn parse_parameters_json(value: &str) -> anyhow::Result<Vec<ScriptParameter>> {
    if value.trim().is_empty() {
        return Ok(Vec::new());
    }
    serde_json::from_str(value).map_err(|e| {
        CortxError::invalid_argument(format!(
            "--parameters must be a JSON array of parameters ({}). Example: \
             '[{{\"name\":\"input\",\"paramType\":\"path\",\"longFlag\":\"--input\",\"required\":true}}]'",
            e
        ))
        .into()
    })
}

/// `--presets <JSON>`: a JSON array of `ParameterPreset`; a missing `id` is
/// generated. `""` → empty list.
fn parse_presets_json(value: &str) -> anyhow::Result<Vec<ParameterPreset>> {
    if value.trim().is_empty() {
        return Ok(Vec::new());
    }
    let invalid = |e: String| -> anyhow::Error {
        CortxError::invalid_argument(format!(
            "--presets must be a JSON array of presets ({}). Example: \
             '[{{\"name\":\"fast\",\"values\":{{\"n\":\"5\"}}}}]'",
            e
        ))
        .into()
    };
    let mut items: Vec<serde_json::Value> =
        serde_json::from_str(value).map_err(|e| invalid(e.to_string()))?;
    for item in items.iter_mut() {
        if let Some(obj) = item.as_object_mut() {
            let has_id = obj.get("id").and_then(|v| v.as_str()).is_some_and(|s| !s.is_empty());
            if !has_id {
                obj.insert("id".into(), serde_json::Value::String(uuid::Uuid::new_v4().to_string()));
            }
        }
    }
    serde_json::from_value(serde_json::Value::Array(items)).map_err(|e| invalid(e.to_string()))
}

fn confirm_delete(entity: &str, name: &str, skip: bool) -> bool {
    if skip {
        return true;
    }
    eprint!("Delete {} '{}'? [y/N] ", entity, name);
    let mut input = String::new();
    if io::stdin().read_line(&mut input).is_err() {
        return false;
    }
    matches!(input.trim().to_lowercase().as_str(), "y" | "yes")
}

// ============================================================================
// main
// ============================================================================

fn main() -> ExitCode {
    env_logger::init();

    let cli = Cli::parse();
    let json = cli.json;
    init_color(cli.no_color);

    match run(cli, json) {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => ExitCode::from(report_error(&e, json) as u8),
    }
}

fn run(cli: Cli, json: bool) -> anyhow::Result<()> {
    let storage = Arc::new(Storage::new()?);
    let runtime_store = Arc::new(RuntimeStore::new(storage.app_dir())?);
    let process_manager = Arc::new(ProcessManager::new(runtime_store.clone()));

    match cli.command {
        // Legacy shortcuts
        Some(Command::Scripts) => cmd_script_list(&storage, None, None, json),
        Some(Command::Tools { scan }) => cmd_tool_list(&storage, None, None, scan, json),

        Some(Command::Init { shell }) => cmd_init(&storage, &shell),
        Some(Command::Terminal { project, layout }) => cmd_terminal(&storage, project.as_deref(), layout.as_deref()),

        // Script group
        Some(Command::Script { action }) => match action {
            ScriptAction::List { tag, name } => {
                cmd_script_list(&storage, tag.as_deref(), name.as_deref(), json)
            }
            ScriptAction::Get { name_or_id } => cmd_script_get(&storage, &name_or_id, json),
            ScriptAction::Create { name, command, dir, script_path, color, tag, description, status, env, parameters, detect_params, presets } => {
                cmd_script_create(&storage, &name, &command, dir.as_deref(), script_path.as_deref(), color.as_deref(), tag, description.as_deref(), status.as_deref(), env, parameters.as_deref(), detect_params, presets.as_deref(), json)
            }
            ScriptAction::Update { name_or_id, name, command, dir, script_path, color, tag, description, status, env, parameters, detect_params, presets, default_preset, favorite } => {
                cmd_script_update(&storage, &name_or_id, name, command, dir, script_path, color, tag, description, status, env, parameters, detect_params, presets, default_preset, favorite, json)
            }
            ScriptAction::DetectParams { command, script_path } => {
                cmd_script_detect_params(&command, script_path.as_deref(), json)
            }
            ScriptAction::Delete { name_or_id, yes } => cmd_script_delete(&storage, &name_or_id, yes),
        },

        // Project group
        Some(Command::Project { action }) => match action {
            ProjectAction::List { tag, name, path, include } => cmd_project_list(
                &storage,
                tag.as_deref(),
                name.as_deref(),
                path.as_deref(),
                &include,
                json,
            ),
            ProjectAction::Get { name_or_id } => cmd_project_get(&storage, &name_or_id, json),
            ProjectAction::Create { name, path, description, tag, status, toolbox_url, image_path } => {
                cmd_project_create(&storage, &name, &path, description.as_deref(), tag, status.as_deref(), toolbox_url.as_deref(), image_path.as_deref(), json)
            }
            ProjectAction::Update { name_or_id, name, path, description, tag, status, toolbox_url, image_path, favorite } => {
                cmd_project_update(&storage, &name_or_id, name, path, description, tag, status, toolbox_url, image_path, favorite, json)
            }
            ProjectAction::Script { action } => match action {
                ProjectScriptAction::List { project } => cmd_project_script_list(&storage, &project, json),
                ProjectScriptAction::Add { project, name, command, dir, description, script_path, color, link_service } => {
                    cmd_project_script_add(&storage, &project, &name, &command, dir.as_deref(), description.as_deref(), script_path.as_deref(), color.as_deref(), link_service, json)
                }
                ProjectScriptAction::Update { project, script, name, command, dir, description, script_path, color, link_service } => {
                    cmd_project_script_update(&storage, &project, &script, name, command, dir, description, script_path, color, link_service, json)
                }
                ProjectScriptAction::Delete { project, script, yes } => {
                    cmd_project_script_delete(&storage, &project, &script, yes)
                }
            },
            ProjectAction::Delete { name_or_id, yes } => cmd_project_delete(&storage, &name_or_id, yes),
            ProjectAction::Run { project, script, args } => {
                cmd_project_run(&storage, &project, &script, &args, json)
            }
            ProjectAction::Stop { project, script } => {
                cmd_project_script_stop(&storage, &project, &script, json)
            }
            ProjectAction::Status { project, script } => {
                cmd_project_script_status(&storage, &project, &script, json)
            }
            ProjectAction::Logs { project, script, tail, follow } => {
                cmd_project_script_logs(&storage, &project, &script, tail, follow)
            }
        },

        // Service group
        Some(Command::Service { action }) => match action {
            ServiceAction::List { project } => cmd_service_list(&storage, &project, json),
            ServiceAction::Add { project, name, dir, command, mode, default_mode, extra_args, arg_preset, default_arg_preset, port, color, env } => {
                cmd_service_add(&storage, &project, &name, &dir, &command, mode, default_mode, extra_args, arg_preset, default_arg_preset, port, color, env, json)
            }
            ServiceAction::Update { id, name, command, dir, mode, default_mode, extra_args, arg_preset, default_arg_preset, port, color, env } => {
                cmd_service_update(&storage, &id, name, command, dir, mode, default_mode, extra_args, arg_preset, default_arg_preset, port, color, env, json)
            }
            ServiceAction::Delete { id, yes } => cmd_service_delete(&storage, &id, yes),
            ServiceAction::Start { project, service, mode, arg_preset } => {
                cmd_service_start(&storage, &project, &service, mode.as_deref(), arg_preset.as_deref(), json)
            }
            ServiceAction::Stop { project, service } => {
                cmd_service_stop(&storage, &project, &service, json)
            }
            ServiceAction::Status { project, service } => {
                cmd_service_status(&storage, &project, &service, json)
            }
            ServiceAction::Logs { project, service, tail, follow } => {
                cmd_service_logs(&storage, &project, &service, tail, follow)
            }
        },

        // Tool group
        Some(Command::Tool { action }) => match action {
            ToolAction::List { tag, name, scan } => {
                cmd_tool_list(&storage, tag.as_deref(), name.as_deref(), scan, json)
            }
            ToolAction::Get { name_or_id } => cmd_tool_get(&storage, &name_or_id, json),
            ToolAction::Create { name, description, tag, status, install_method, install_location, version, homepage, color, config_path, toolbox_url, notes, replaced_by } => {
                cmd_tool_create(&storage, &name, description.as_deref(), tag, status.as_deref(), install_method.as_deref(), install_location.as_deref(), version.as_deref(), homepage.as_deref(), color.as_deref(), config_path, toolbox_url.as_deref(), notes.as_deref(), replaced_by.as_deref(), json)
            }
            ToolAction::Update { name_or_id, name, description, tag, status, install_method, install_location, version, homepage, color, config_path, toolbox_url, notes, replaced_by, favorite } => {
                cmd_tool_update(&storage, &name_or_id, name, description, tag, status, install_method, install_location, version, homepage, color, config_path, toolbox_url, notes, replaced_by, favorite, json)
            }
            ToolAction::Delete { name_or_id, yes } => cmd_tool_delete(&storage, &name_or_id, yes),
        },

        // Alias group
        Some(Command::Alias { command: alias_cmd }) => match alias_cmd {
            AliasCommand::List { name } => cmd_alias_list(&storage, name.as_deref(), json),
            AliasCommand::Get { name } => cmd_alias_get(&storage, &name, json),
            AliasCommand::Add { name, command, description, alias_type, setup, script, tool_id, shim, tag, status, execution_order } => {
                cmd_alias_add(&storage, &name, &command, description.as_deref(), alias_type.as_deref(), setup, script, tool_id, shim, tag, status.as_deref(), execution_order)
            }
            AliasCommand::Update { name_or_id, name, command, description, alias_type, execution_order, tag, shim, status, setup, script, tool_id, favorite } => {
                cmd_alias_update(&storage, &name_or_id, name, command, description, alias_type, execution_order, tag, shim, status, setup, script, tool_id, favorite, json)
            }
            AliasCommand::Remove { name } => cmd_alias_remove(&storage, &name),
        },

        // Shim group
        Some(Command::Shim { action }) => match action {
            ShimAction::List => cmd_shim_list(&storage, json),
            ShimAction::Sync => cmd_shim_sync(&storage, json),
            ShimAction::Path => cmd_shim_path(&storage, json),
            ShimAction::Install => cmd_shim_install(&storage),
        },

        // App group
        Some(Command::App { action }) => match action {
            AppAction::List { name } => cmd_app_list(&storage, name.as_deref(), json),
            AppAction::Get { name_or_id } => cmd_app_get(&storage, &name_or_id, json),
            AppAction::Create { name, description, executable, tag, status, homepage, launch_args, color, config_path, version, toolbox_url, notes } => {
                cmd_app_create(&storage, &name, description.as_deref(), executable.as_deref(), tag, status.as_deref(), homepage.as_deref(), launch_args.as_deref(), color.as_deref(), config_path, version.as_deref(), toolbox_url.as_deref(), notes.as_deref(), json)
            }
            AppAction::Update { name_or_id, name, description, executable, tag, status, homepage, config_path, launch_args, color, version, toolbox_url, notes, favorite } => {
                cmd_app_update(&storage, &name_or_id, name, description, executable, tag, status, homepage, config_path, launch_args, color, version, toolbox_url, notes, favorite, json)
            }
            AppAction::Delete { name_or_id, yes } => cmd_app_delete(&storage, &name_or_id, yes),
            AppAction::Launch { name } => cmd_app_launch(&storage, &name),
        },

        // Tag group
        Some(Command::Tag { action }) => match action {
            TagAction::List => cmd_tag_list(&storage, json),
            TagAction::Create { name, color, order } => cmd_tag_create(&storage, &name, color.as_deref(), order, json),
            TagAction::Update { name, new_name, color, order } => cmd_tag_update(&storage, &name, new_name, color, order, json),
            TagAction::Delete { name, yes } => cmd_tag_delete(&storage, &name, yes),
        },

        // Status group
        Some(Command::Status { action }) => match action {
            StatusAction::List => cmd_status_list(&storage, json),
            StatusAction::Create { name, color, order } => cmd_status_create(&storage, &name, color.as_deref(), order, json),
            StatusAction::Update { name, new_name, color, order } => cmd_status_update(&storage, &name, new_name, color, order, json),
            StatusAction::Delete { name, yes } => cmd_status_delete(&storage, &name, yes),
        },

        // Settings
        Some(Command::Theme { action }) => cmd_theme(&storage, action, json),
        Some(Command::Voice { action }) => cmd_voice(&storage, action, json),
        Some(Command::Settings { action }) => match action {
            SettingsAction::Get => cmd_settings_get(&storage, json),
            SettingsAction::Set { key, value } => cmd_settings_set(&storage, &key, &value),
        },

        // Data commands
        Some(Command::Export { file }) => cmd_export(&storage, file.as_deref()),
        Some(Command::Import { file, all }) => cmd_import(&storage, &file, all),
        Some(Command::Backup) => cmd_backup(&storage),
        Some(Command::Docs { guide }) => cmd_docs(guide),
        Some(Command::Agents { action }) => match action {
            AgentsAction::List { all } => cmd_agents_list(&storage, all, json),
            AgentsAction::Show { id, limit } => cmd_agents_show(&storage, &id, limit, json),
        },
        Some(Command::Ps) => cmd_ps(&storage, json),
        Some(Command::Session { action }) => cmd_session(&storage, action, json),
        Some(Command::Orchestrator { text }) => {
            let answer = session_request(&storage, "orchestrator.say", serde_json::json!({ "text": text.join(" ") }))?;
            if !json {
                match (answer["to"].as_str(), answer["voice"].as_str()) {
                    (Some(to), _) => println!("Sent to {to}."),
                    (_, voice) => println!("What you say now goes to {}.", voice.unwrap_or("the orchestrator")),
                }
            } else {
                println!("{}", serde_json::to_string_pretty(&answer)?);
            }
            Ok(())
        }
        Some(Command::Mcp { action }) => match action {
            McpAction::Serve => cmd_mcp_serve(),
        },

        // Run shortcuts
        Some(Command::Run { script, args, preset, params, off, last, here, dir, dry_run, detach }) => {
            let req = RunRequest { name: script, args, preset, params, off, last, here, dir };
            if dry_run {
                cmd_run_dry(&storage, &req, json)
            } else if detach {
                cmd_run_detached(&storage, &req, json)
            } else {
                cmd_run(&storage, &process_manager, &req)
            }
        }
        Some(Command::Stop { script }) => cmd_global_script_stop(&storage, &script, json),
        Some(Command::Logs { script, tail, follow }) => {
            cmd_global_script_logs(&storage, &script, tail, follow)
        }
        Some(Command::External(args)) => {
            let req = RunRequest { name: args[0].clone(), args: args[1..].to_vec(), ..Default::default() };
            cmd_run(&storage, &process_manager, &req)
        }

        // No subcommand: launch the TUI when stdout is a terminal,
        // otherwise (piped / captured / agent tool call) print the docs
        // hint instead of hanging on an interactive screen.
        None => {
            use std::io::IsTerminal;
            if std::io::stdout().is_terminal() {
                tui::run(storage, process_manager)
            } else {
                println!(
                    "CortX CLI — interactive TUI requires a terminal."
                );
                println!(
                    "For AI agents: run `cortx docs` for the full LLM-oriented reference."
                );
                println!("Run `cortx --help` for command-line usage.");
                Ok(())
            }
        }
    }
}

// ============================================================================
// Script commands
// ============================================================================

fn cmd_script_list(
    storage: &Storage,
    tag_filter: Option<&str>,
    name_filter: Option<&str>,
    json: bool,
) -> anyhow::Result<()> {
    let scripts = storage.get_all_global_scripts();

    let tag_lower = tag_filter.map(|t| t.to_lowercase());
    let filtered: Vec<&GlobalScript> = scripts
        .iter()
        .filter(|s| match tag_lower.as_deref() {
            Some(t) => s.tags.iter().any(|tg| tg.to_lowercase() == t),
            None => true,
        })
        .filter(|s| matches_substr(&s.name, name_filter))
        .collect();

    if json {
        let items: Vec<&GlobalScript> = filtered;
        println!("{}", serde_json::to_string_pretty(&items)?);
        return Ok(());
    }

    if filtered.is_empty() {
        println!("No global scripts configured.");
        return Ok(());
    }

    let tag_defs = storage.get_all_tag_definitions();

    // Sort scripts by primary tag order, then alphabetically by name
    let mut sorted = filtered;
    sorted.sort_by(|a, b| {
        let ta = a.tags.first().and_then(|t| {
            let tl = t.to_lowercase();
            tag_defs.iter().find(|d| d.name.to_lowercase() == tl)
        });
        let tb = b.tags.first().and_then(|t| {
            let tl = t.to_lowercase();
            tag_defs.iter().find(|d| d.name.to_lowercase() == tl)
        });
        let tag_ord = match (a.tags.first(), b.tags.first()) {
            (None, None) => std::cmp::Ordering::Equal,
            (None, Some(_)) => std::cmp::Ordering::Less,
            (Some(_), None) => std::cmp::Ordering::Greater,
            (Some(at), Some(bt)) => {
                let ao = ta.and_then(|d| d.order);
                let bo = tb.and_then(|d| d.order);
                match (ao, bo) {
                    (Some(ao), Some(bo)) => ao.cmp(&bo),
                    (Some(_), None) => std::cmp::Ordering::Less,
                    (None, Some(_)) => std::cmp::Ordering::Greater,
                    (None, None) => std::cmp::Ordering::Equal,
                }
                .then_with(|| at.to_lowercase().cmp(&bt.to_lowercase()))
            }
        };
        tag_ord.then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });

    println!("{:<40} {:<15} {}", "NAME", "TAGS", "COMMAND");
    println!("{}", "-".repeat(75));

    for s in &sorted {
        let tags_display = if s.tags.is_empty() {
            String::from("-")
        } else {
            colorize_tags(&s.tags, &tag_defs)
        };
        let tags_visible = if s.tags.is_empty() {
            1 // "-"
        } else {
            s.tags.join(", ").len()
        };
        let display_cmd = util::format_command_display(&s.command, s.script_path.as_deref());
        let tags_pad = if tags_visible < 15 { 15 - tags_visible } else { 1 };
        println!("{:<40} {}{:tags_pad$} {}", s.name, tags_display, "", display_cmd, tags_pad = tags_pad);
    }
    println!("\n{} script(s)", sorted.len());
    Ok(())
}

fn cmd_script_get(storage: &Storage, name_or_id: &str, json: bool) -> anyhow::Result<()> {
    let scripts = storage.get_all_global_scripts();
    let script = resolve_by_name_or_id(&scripts, name_or_id, "global_script", |s| &s.id, |s| &s.name)?;

    if json {
        println!("{}", serde_json::to_string_pretty(script)?);
        return Ok(());
    }

    println!("Name:        {}", script.name);
    println!("ID:          {}", script.id);
    println!("Command:     {}", util::format_command_display(&script.command, script.script_path.as_deref()));
    if let Some(ref dir) = script.working_dir {
        println!("Directory:   {}", dir);
    }
    if let Some(ref desc) = script.description {
        println!("Description: {}", desc);
    }
    if !script.tags.is_empty() {
        println!("Tags:        {}", script.tags.join(", "));
    }
    if let Some(ref status) = script.status {
        println!("Status:      {}", status);
    }
    if !script.parameters.is_empty() {
        println!("Parameters:  {} defined", script.parameters.len());
    }
    if !script.parameter_presets.is_empty() {
        println!("Presets:     {}", script.parameter_presets.iter().map(|p| p.name.as_str()).collect::<Vec<_>>().join(", "));
    }
    println!("Created:     {}", script.created_at.format("%Y-%m-%d %H:%M:%S"));
    println!("Updated:     {}", script.updated_at.format("%Y-%m-%d %H:%M:%S"));
    Ok(())
}

fn cmd_script_create(
    storage: &Storage,
    name: &str,
    command: &str,
    dir: Option<&str>,
    script_path: Option<&str>,
    color: Option<&str>,
    tags: Option<Vec<String>>,
    description: Option<&str>,
    status: Option<&str>,
    env: Option<Vec<String>>,
    parameters: Option<&str>,
    detect_params: bool,
    presets: Option<&str>,
    json: bool,
) -> anyhow::Result<()> {
    let mut script = GlobalScript::new(name.to_string(), command.to_string(), create_text(dir));
    script.description = create_text(description);
    script.script_path = create_text(script_path);
    script.color = create_text(color);
    if let Some(tags) = tags {
        script.tags = clean_list(&tags);
    }
    script.status = create_text(status);
    if let Some(entries) = env {
        script.env_vars = map_or_none(&entries);
    }
    if let Some(p) = parameters {
        script.parameters = parse_parameters_json(p)?;
    } else if detect_params {
        script.parameters = cortx_core::help_parser::detect_parameters(command, script.script_path.as_deref())
            .map_err(|e| anyhow::anyhow!("Parameter detection failed: {}", e))?;
    }
    if let Some(p) = presets {
        script.parameter_presets = parse_presets_json(p)?;
    }
    let created = storage.create_global_script(script).map_err(CortxError::from)?;

    if json {
        println!("{}", serde_json::to_string_pretty(&created)?);
    } else {
        println!("Script '{}' created (ID: {}).", created.name, created.id);
    }
    Ok(())
}

fn cmd_script_update(
    storage: &Storage,
    name_or_id: &str,
    name: Option<String>,
    command: Option<String>,
    dir: Option<String>,
    script_path: Option<String>,
    color: Option<String>,
    tags: Option<Vec<String>>,
    description: Option<String>,
    status: Option<String>,
    env: Option<Vec<String>>,
    parameters: Option<String>,
    detect_params: bool,
    presets: Option<String>,
    default_preset: Option<String>,
    favorite: Option<bool>,
    json: bool,
) -> anyhow::Result<()> {
    let scripts = storage.get_all_global_scripts();
    let existing = resolve_by_name_or_id(&scripts, name_or_id, "global_script", |s| &s.id, |s| &s.name)?;
    let id = existing.id.clone();

    // Everything that can fail is worked out before the write.
    let new_parameters = match parameters {
        Some(ref p) => Some(parse_parameters_json(p)?),
        None if detect_params => {
            let cmd = command.clone().unwrap_or_else(|| existing.command.clone());
            let mut sp = existing.script_path.clone();
            patch_text(&mut sp, &script_path);
            Some(
                cortx_core::help_parser::detect_parameters(&cmd, sp.as_deref())
                    .map_err(|e| anyhow::anyhow!("Parameter detection failed: {}", e))?,
            )
        }
        None => None,
    };
    let new_presets = presets.as_deref().map(parse_presets_json).transpose()?;
    let new_default_preset = match opt_text_patch(default_preset) {
        None => None,
        Some(None) => Some(None),
        Some(Some(r)) => {
            let pool = new_presets.as_ref().unwrap_or(&existing.parameter_presets);
            let preset = resolve_by_name_or_id(pool, &r, "preset", |p| &p.id, |p| &p.name)?;
            Some(Some(preset.id.clone()))
        }
    };

    let updated = storage.update_global_script(&id, |s| {
        if let Some(ref n) = name { s.name = n.clone(); }
        if let Some(ref c) = command { s.command = c.clone(); }
        patch_text(&mut s.working_dir, &dir);
        patch_text(&mut s.script_path, &script_path);
        patch_text(&mut s.color, &color);
        if let Some(ref t) = tags { s.tags = clean_list(t); }
        patch_text(&mut s.description, &description);
        patch_text(&mut s.status, &status);
        if let Some(ref e) = env { s.env_vars = map_or_none(e); }
        if let Some(p) = new_parameters { s.parameters = p; }
        if let Some(p) = new_presets {
            // A default that no longer exists would point nowhere.
            if let Some(ref d) = s.default_preset_id {
                if !p.iter().any(|x| &x.id == d) { s.default_preset_id = None; }
            }
            s.parameter_presets = p;
        }
        if let Some(d) = new_default_preset { s.default_preset_id = d; }
        if let Some(f) = favorite { s.favorite = f; }
    }).map_err(CortxError::from)?;

    if json {
        println!("{}", serde_json::to_string_pretty(&updated)?);
    } else {
        println!("Script '{}' updated.", updated.name);
    }
    Ok(())
}

fn cmd_script_detect_params(command: &str, script_path: Option<&str>, json: bool) -> anyhow::Result<()> {
    let params = cortx_core::help_parser::detect_parameters(command, script_path)
        .map_err(|e| anyhow::anyhow!("Parameter detection failed: {}", e))?;

    if json {
        println!("{}", serde_json::to_string_pretty(&params)?);
        return Ok(());
    }
    if params.is_empty() {
        println!("No parameters detected.");
        return Ok(());
    }
    println!("{:<24} {:<8} {:<24} {}", "NAME", "TYPE", "FLAGS", "DESCRIPTION");
    println!("{}", "-".repeat(80));
    for p in &params {
        let flags = [p.short_flag.as_deref(), p.long_flag.as_deref()]
            .into_iter()
            .flatten()
            .collect::<Vec<_>>()
            .join(", ");
        let ty = serde_json::to_value(&p.param_type)
            .ok()
            .and_then(|v| v.as_str().map(str::to_string))
            .unwrap_or_default();
        println!("{:<24} {:<8} {:<24} {}", p.name, ty, flags, p.description.as_deref().unwrap_or(""));
    }
    println!("\n{} parameter(s). Save them with `cortx script update <name> --detect-params`.", params.len());
    Ok(())
}

fn cmd_script_delete(storage: &Storage, name_or_id: &str, yes: bool) -> anyhow::Result<()> {
    let scripts = storage.get_all_global_scripts();
    let script = resolve_by_name_or_id(&scripts, name_or_id, "global_script", |s| &s.id, |s| &s.name)?;

    if !confirm_delete("script", &script.name, yes) {
        println!("Cancelled.");
        return Ok(());
    }

    storage.delete_global_script(&script.id).map_err(CortxError::from)?;
    println!("Script '{}' deleted.", script.name);
    Ok(())
}

// ============================================================================
// Project commands
// ============================================================================

/// Which subcollections to embed in `cortx project list --json`.
/// Defaults to all-false → shallow output with counts only.
#[derive(Debug, Default, Clone, Copy)]
struct ProjectListIncludes {
    services: bool,
    scripts: bool,
    env_files: bool,
}

fn parse_project_list_includes(items: &[String]) -> anyhow::Result<ProjectListIncludes> {
    let mut inc = ProjectListIncludes::default();
    for raw in items {
        for part in raw.split(',') {
            match part.trim() {
                "" => continue,
                "all" => {
                    return Ok(ProjectListIncludes {
                        services: true,
                        scripts: true,
                        env_files: true,
                    })
                }
                "services" => inc.services = true,
                "scripts" => inc.scripts = true,
                "envFiles" | "env_files" | "env-files" => inc.env_files = true,
                other => {
                    return Err(anyhow::anyhow!(
                        "Unknown --include value '{}'. Valid: services, scripts, envFiles, all",
                        other
                    ))
                }
            }
        }
    }
    Ok(inc)
}

/// Build the JSON shape for one project, honoring the include set.
/// Always uses sanitized env-file values (no secrets in output, see #15).
/// Optional fields are omitted when None to match the rest of the JSON
/// output's `skip_serializing_if` conventions.
fn project_to_list_json(p: &Project, inc: ProjectListIncludes) -> serde_json::Value {
    let mut map = serde_json::Map::new();
    map.insert("id".into(), serde_json::Value::String(p.id.clone()));
    map.insert("name".into(), serde_json::Value::String(p.name.clone()));
    map.insert(
        "rootPath".into(),
        serde_json::Value::String(p.root_path.clone()),
    );
    if let Some(ref v) = p.description {
        map.insert("description".into(), serde_json::Value::String(v.clone()));
    }
    if let Some(ref v) = p.image_path {
        map.insert("imagePath".into(), serde_json::Value::String(v.clone()));
    }
    map.insert("tags".into(), serde_json::to_value(&p.tags).unwrap());
    if let Some(ref v) = p.status {
        map.insert("status".into(), serde_json::Value::String(v.clone()));
    }
    if let Some(ref v) = p.toolbox_url {
        map.insert("toolboxUrl".into(), serde_json::Value::String(v.clone()));
    }
    map.insert("createdAt".into(), serde_json::to_value(p.created_at).unwrap());
    map.insert("updatedAt".into(), serde_json::to_value(p.updated_at).unwrap());
    if let Some(ts) = p.last_opened_at {
        map.insert("lastOpenedAt".into(), serde_json::to_value(ts).unwrap());
    }
    map.insert(
        "serviceCount".into(),
        serde_json::Value::from(p.services.len()),
    );
    map.insert(
        "scriptCount".into(),
        serde_json::Value::from(p.scripts.len()),
    );
    map.insert(
        "envFileCount".into(),
        serde_json::Value::from(p.env_files.len()),
    );

    if inc.services {
        map.insert("services".into(), serde_json::to_value(&p.services).unwrap());
    }
    if inc.scripts {
        map.insert("scripts".into(), serde_json::to_value(&p.scripts).unwrap());
    }
    if inc.env_files {
        let sanitized = p.sanitized_for_output();
        map.insert(
            "envFiles".into(),
            serde_json::to_value(&sanitized.env_files).unwrap(),
        );
        map.insert(
            "envFilesDiscovered".into(),
            serde_json::Value::Bool(p.env_files_discovered),
        );
    }
    serde_json::Value::Object(map)
}

fn cmd_project_list(
    storage: &Storage,
    tag_filter: Option<&str>,
    name_filter: Option<&str>,
    path_filter: Option<&str>,
    include: &[String],
    json: bool,
) -> anyhow::Result<()> {
    let projects = storage.get_all_projects();

    let tag_lower = tag_filter.map(|t| t.to_lowercase());
    let filtered: Vec<&Project> = projects
        .iter()
        .filter(|p| match tag_lower.as_deref() {
            Some(t) => p.tags.iter().any(|tg| tg.to_lowercase() == t),
            None => true,
        })
        .filter(|p| matches_substr(&p.name, name_filter))
        .filter(|p| matches_substr(&p.root_path, path_filter))
        .collect();

    if json {
        let includes = parse_project_list_includes(include)?;
        let payload: Vec<serde_json::Value> = filtered
            .iter()
            .map(|p| project_to_list_json(p, includes))
            .collect();
        println!("{}", serde_json::to_string_pretty(&payload)?);
        return Ok(());
    }

    if filtered.is_empty() {
        println!("No projects configured.");
        return Ok(());
    }

    let tag_defs = storage.get_all_tag_definitions();

    let mut sorted = filtered;
    sorted.sort_by(|a, b| {
        let ta = a.tags.first().map(|s| s.to_lowercase()).unwrap_or_default();
        let tb = b.tags.first().map(|s| s.to_lowercase()).unwrap_or_default();
        ta.cmp(&tb).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });

    println!("{:<30} {:<12} {:<15} {}", "NAME", "STATUS", "TAGS", "PATH");
    println!("{}", "-".repeat(80));

    for p in &sorted {
        let status = p.status.as_deref().unwrap_or("-");
        let tags_display = if p.tags.is_empty() {
            String::from("-")
        } else {
            colorize_tags(&p.tags, &tag_defs)
        };
        let tags_visible = if p.tags.is_empty() { 1 } else { p.tags.join(", ").len() };
        let tags_pad = if tags_visible < 15 { 15 - tags_visible } else { 1 };
        println!("{:<30} {:<12} {}{:tags_pad$} {}", p.name, status, tags_display, "", p.root_path, tags_pad = tags_pad);
    }
    println!("\n{} project(s)", sorted.len());
    Ok(())
}

fn cmd_project_get(storage: &Storage, name_or_id: &str, json: bool) -> anyhow::Result<()> {
    let projects = storage.get_all_projects();
    let project = resolve_by_name_or_id(&projects, name_or_id, "project", |p| &p.id, |p| &p.name)?;

    if json {
        println!("{}", serde_json::to_string_pretty(&project.sanitized_for_output())?);
        return Ok(());
    }

    println!("Name:        {}", project.name);
    println!("ID:          {}", project.id);
    println!("Path:        {}", project.root_path);
    if let Some(ref desc) = project.description {
        println!("Description: {}", desc);
    }
    if !project.tags.is_empty() {
        println!("Tags:        {}", project.tags.join(", "));
    }
    if let Some(ref status) = project.status {
        println!("Status:      {}", status);
    }
    if let Some(ref url) = project.toolbox_url {
        println!("Toolbox URL: {}", url);
    }
    println!("Services:    {}", project.services.len());
    println!("Scripts:     {}", project.scripts.len());
    println!("Created:     {}", project.created_at.format("%Y-%m-%d %H:%M:%S"));
    println!("Updated:     {}", project.updated_at.format("%Y-%m-%d %H:%M:%S"));
    Ok(())
}

fn cmd_project_create(
    storage: &Storage,
    name: &str,
    path: &str,
    description: Option<&str>,
    tags: Option<Vec<String>>,
    status: Option<&str>,
    toolbox_url: Option<&str>,
    image_path: Option<&str>,
    json: bool,
) -> anyhow::Result<()> {
    let mut project = Project::new(name.to_string(), path.to_string());
    project.description = create_text(description);
    if let Some(tags) = tags {
        project.tags = clean_list(&tags);
    }
    project.status = create_text(status);
    project.toolbox_url = create_text(toolbox_url);
    project.image_path = create_text(image_path);

    let created = storage.create_project(project).map_err(CortxError::from)?;

    if json {
        println!("{}", serde_json::to_string_pretty(&created)?);
    } else {
        println!("Project '{}' created (ID: {}).", created.name, created.id);
    }
    Ok(())
}

fn cmd_project_update(
    storage: &Storage,
    name_or_id: &str,
    name: Option<String>,
    path: Option<String>,
    description: Option<String>,
    tags: Option<Vec<String>>,
    status: Option<String>,
    toolbox_url: Option<String>,
    image_path: Option<String>,
    favorite: Option<bool>,
    json: bool,
) -> anyhow::Result<()> {
    let projects = storage.get_all_projects();
    let existing = resolve_by_name_or_id(&projects, name_or_id, "project", |p| &p.id, |p| &p.name)?;
    let id = existing.id.clone();

    let updated = storage.update_project(&id, |p| {
        if let Some(ref n) = name { p.name = n.clone(); }
        if let Some(ref pa) = path { p.root_path = pa.clone(); }
        patch_text(&mut p.description, &description);
        if let Some(ref t) = tags { p.tags = clean_list(t); }
        patch_text(&mut p.status, &status);
        patch_text(&mut p.toolbox_url, &toolbox_url);
        patch_text(&mut p.image_path, &image_path);
        if let Some(f) = favorite { p.favorite = f; }
    }).map_err(CortxError::from)?;

    if json {
        println!("{}", serde_json::to_string_pretty(&updated)?);
    } else {
        println!("Project '{}' updated.", updated.name);
    }
    Ok(())
}

// ----- Project scripts -----------------------------------------------------

/// Resolve `--link-service` entries (names or IDs) to service IDs of `project`.
/// Blank entries are dropped, so `--link-service ""` clears the links.
fn resolve_linked_services(project: &Project, entries: &[String]) -> anyhow::Result<Vec<String>> {
    clean_list(entries)
        .iter()
        .map(|r| {
            resolve_by_name_or_id(&project.services, r, "service", |s| &s.id, |s| &s.name)
                .map(|s| s.id.clone())
                .map_err(Into::into)
        })
        .collect()
}

fn cmd_project_script_list(storage: &Storage, project_ref: &str, json: bool) -> anyhow::Result<()> {
    let projects = storage.get_all_projects();
    let project = resolve_by_name_or_id(&projects, project_ref, "project", |p| &p.id, |p| &p.name)?;

    if json {
        println!("{}", serde_json::to_string_pretty(&project.scripts)?);
        return Ok(());
    }

    if project.scripts.is_empty() {
        println!("No scripts in project '{}'.", project.name);
        return Ok(());
    }

    println!("Scripts in '{}' ({}):\n", project.name, project.id);
    println!("{:<30} {:<50} {}", "NAME", "COMMAND", "DIR");
    println!("{}", "-".repeat(90));
    for s in &project.scripts {
        let display_cmd = util::format_command_display(&s.command, s.script_path.as_deref());
        let dir = if s.working_dir.trim().is_empty() { "." } else { s.working_dir.as_str() };
        println!("{:<30} {:<50} {}", s.name, display_cmd, dir);
    }
    println!("\n{} script(s)", project.scripts.len());
    Ok(())
}

fn cmd_project_script_add(
    storage: &Storage,
    project_ref: &str,
    name: &str,
    command: &str,
    dir: Option<&str>,
    description: Option<&str>,
    script_path: Option<&str>,
    color: Option<&str>,
    link_service: Option<Vec<String>>,
    json: bool,
) -> anyhow::Result<()> {
    let projects = storage.get_all_projects();
    let project = resolve_by_name_or_id(&projects, project_ref, "project", |p| &p.id, |p| &p.name)?;

    let mut script = Script::new(
        name.to_string(),
        create_text(dir).unwrap_or_else(|| ".".to_string()),
        command.to_string(),
    );
    script.description = create_text(description);
    script.script_path = create_text(script_path);
    script.color = create_text(color);
    if let Some(entries) = link_service {
        script.linked_service_ids = resolve_linked_services(project, &entries)?;
    }
    script.order = project.scripts.len() as u32;

    let created = storage.add_script(&project.id, script).map_err(CortxError::from)?;

    if json {
        println!("{}", serde_json::to_string_pretty(&created)?);
    } else {
        println!("Script '{}' added to project '{}' (ID: {}).", created.name, project.name, created.id);
    }
    Ok(())
}

fn cmd_project_script_update(
    storage: &Storage,
    project_ref: &str,
    script_ref: &str,
    name: Option<String>,
    command: Option<String>,
    dir: Option<String>,
    description: Option<String>,
    script_path: Option<String>,
    color: Option<String>,
    link_service: Option<Vec<String>>,
    json: bool,
) -> anyhow::Result<()> {
    let (project, script) = resolve_project_script(storage, project_ref, script_ref)?;
    let linked = link_service
        .map(|entries| resolve_linked_services(&project, &entries))
        .transpose()?;

    let updated = storage.update_script(&script.id, |s| {
        if let Some(ref n) = name { s.name = n.clone(); }
        if let Some(ref c) = command { s.command = c.clone(); }
        // working_dir is required on a project script: "" means the project root.
        if let Some(ref d) = dir {
            let d = d.trim();
            s.working_dir = if d.is_empty() { ".".to_string() } else { d.to_string() };
        }
        patch_text(&mut s.description, &description);
        patch_text(&mut s.script_path, &script_path);
        patch_text(&mut s.color, &color);
        if let Some(l) = linked { s.linked_service_ids = l; }
    }).map_err(CortxError::from)?;

    if json {
        println!("{}", serde_json::to_string_pretty(&updated)?);
    } else {
        println!("Script '{}' updated.", updated.name);
    }
    Ok(())
}

fn cmd_project_script_delete(storage: &Storage, project_ref: &str, script_ref: &str, yes: bool) -> anyhow::Result<()> {
    let (project, script) = resolve_project_script(storage, project_ref, script_ref)?;

    if !confirm_delete("script", &script.name, yes) {
        println!("Cancelled.");
        return Ok(());
    }

    storage.delete_script(&script.id).map_err(CortxError::from)?;
    println!("Script '{}' deleted from project '{}'.", script.name, project.name);
    Ok(())
}

fn cmd_project_delete(storage: &Storage, name_or_id: &str, yes: bool) -> anyhow::Result<()> {
    let projects = storage.get_all_projects();
    let project = resolve_by_name_or_id(&projects, name_or_id, "project", |p| &p.id, |p| &p.name)?;

    if !confirm_delete("project", &project.name, yes) {
        println!("Cancelled.");
        return Ok(());
    }

    storage.delete_project(&project.id).map_err(CortxError::from)?;
    println!("Project '{}' deleted.", project.name);
    Ok(())
}

// ============================================================================
// Service commands
// ============================================================================

fn cmd_service_list(storage: &Storage, project_ref: &str, json: bool) -> anyhow::Result<()> {
    let projects = storage.get_all_projects();
    let project = resolve_by_name_or_id(&projects, project_ref, "project", |p| &p.id, |p| &p.name)?;

    if json {
        println!("{}", serde_json::to_string_pretty(&project.services)?);
        return Ok(());
    }

    if project.services.is_empty() {
        println!("No services in project '{}'.", project.name);
        return Ok(());
    }

    println!("Services in '{}' ({}):\n", project.name, project.id);
    println!("{:<30} {:<40} {:<8} {}", "NAME", "COMMAND", "PORT", "DIR");
    println!("{}", "-".repeat(90));

    for s in &project.services {
        let port = s.port.map(|p| p.to_string()).unwrap_or_else(|| "-".to_string());
        println!("{:<30} {:<40} {:<8} {}", s.name, s.command, port, s.working_dir);
    }
    println!("\n{} service(s)", project.services.len());
    Ok(())
}

fn cmd_service_add(
    storage: &Storage,
    project_ref: &str,
    name: &str,
    dir: &str,
    command: &str,
    modes: Option<Vec<String>>,
    default_mode: Option<String>,
    extra_args: Option<String>,
    arg_presets: Option<Vec<String>>,
    default_arg_preset: Option<String>,
    port: Option<u16>,
    color: Option<String>,
    env: Option<Vec<String>>,
    json: bool,
) -> anyhow::Result<()> {
    let projects = storage.get_all_projects();
    let project = resolve_by_name_or_id(&projects, project_ref, "project", |p| &p.id, |p| &p.name)?;
    let project_id = project.id.clone();

    let mut service = Service::new(name.to_string(), dir.to_string(), command.to_string());
    if let Some(mode_entries) = modes {
        service.modes = map_or_none(&mode_entries);
    }
    service.default_mode = opt_text(default_mode);
    service.extra_args = opt_text(extra_args);
    if let Some(entries) = arg_presets {
        service.arg_presets = map_or_none(&entries);
    }
    service.default_arg_preset = opt_text(default_arg_preset);
    service.port = port;
    service.color = opt_text(color);
    if let Some(entries) = env {
        service.env_vars = map_or_none(&entries);
    }

    let created = storage.add_service(&project_id, service).map_err(CortxError::from)?;

    if json {
        println!("{}", serde_json::to_string_pretty(&created)?);
    } else {
        println!("Service '{}' added to project (ID: {}).", created.name, created.id);
    }
    Ok(())
}

fn cmd_service_update(
    storage: &Storage,
    id: &str,
    name: Option<String>,
    command: Option<String>,
    dir: Option<String>,
    mode: Option<Vec<String>>,
    default_mode: Option<String>,
    extra_args: Option<String>,
    arg_preset: Option<Vec<String>>,
    default_arg_preset: Option<String>,
    port: Option<Clearable<u16>>,
    color: Option<String>,
    env: Option<Vec<String>>,
    json: bool,
) -> anyhow::Result<()> {
    let updated = storage.update_service(id, |s| {
        if let Some(ref n) = name { s.name = n.clone(); }
        if let Some(ref c) = command { s.command = c.clone(); }
        if let Some(ref d) = dir { s.working_dir = d.clone(); }
        if let Some(ref m) = mode { s.modes = map_or_none(m); }
        patch_text(&mut s.default_mode, &default_mode);
        patch_text(&mut s.extra_args, &extra_args);
        if let Some(ref ap) = arg_preset { s.arg_presets = map_or_none(ap); }
        patch_text(&mut s.default_arg_preset, &default_arg_preset);
        if let Some(p) = port { s.port = p; }
        patch_text(&mut s.color, &color);
        if let Some(ref e) = env { s.env_vars = map_or_none(e); }
    }).map_err(CortxError::from)?;

    if json {
        println!("{}", serde_json::to_string_pretty(&updated)?);
    } else {
        println!("Service '{}' updated.", updated.name);
    }
    Ok(())
}

fn cmd_service_delete(storage: &Storage, id: &str, yes: bool) -> anyhow::Result<()> {
    // Look up service name for confirmation prompt
    let svc = storage.get_service(id);
    let name = svc.as_ref().map(|(_, s)| s.name.as_str()).unwrap_or(id);

    if !confirm_delete("service", name, yes) {
        println!("Cancelled.");
        return Ok(());
    }

    storage.delete_service(id).map_err(CortxError::from)?;
    println!("Service deleted.");
    Ok(())
}

// ----- Process control -----------------------------------------------------

/// Look up `(project, service)` by accepting either UUIDs or names for both.
fn resolve_project_service(
    storage: &Storage,
    project_ref: &str,
    service_ref: &str,
) -> anyhow::Result<(Project, Service)> {
    let projects = storage.get_all_projects();
    let project = resolve_by_name_or_id(&projects, project_ref, "project", |p| &p.id, |p| &p.name)?
        .clone();
    let service = resolve_by_name_or_id(
        &project.services,
        service_ref,
        "service",
        |s| &s.id,
        |s| &s.name,
    )?
    .clone();
    Ok((project, service))
}



fn cmd_service_start(
    storage: &Storage,
    project_ref: &str,
    service_ref: &str,
    mode: Option<&str>,
    arg_preset: Option<&str>,
    json: bool,
) -> anyhow::Result<()> {
    let (project, service) = resolve_project_service(storage, project_ref, service_ref)?;
    let store = RuntimeStore::new(storage.app_dir())?;

    // Prune any stale entry under this service id so a fresh start can register.
    if let Some(existing) = store.get(&service.id) {
        if runtime_state::is_pid_alive(existing.pid) {
            return Err(CortxError::already_running("service", &service.name, existing.pid).into());
        }
        store.unregister(&service.id)?;
    }

    // As from the app and the TUI: a mode's command in place of the base
    // one, then the extra arguments, then the argument preset; an unknown
    // mode or preset is an error, not ignored.
    let launch = cortx_core::run_prep::service_launch(&project, &service, mode, arg_preset)
        .map_err(|e| CortxError::invalid_argument(e))?;
    let (command, active_mode, active_preset, working_dir) = (launch.command, launch.mode, launch.arg_preset, launch.working_dir);
    let log_path = store.log_path(&service.id);

    // CortX open: the app runs it, in its terminal, as from its Start
    // button — shown in CortX, stopped with it, not off in a console.
    if let Some(entry) = start_in_app(&store, &service.id, mode, arg_preset)? {
        if json {
            println!("{}", serde_json::to_string_pretty(&entry)?);
        } else {
            println!(
                "Started service '{}' in CortX (PID {}). Logs: {}",
                service.name,
                entry.pid,
                log_path.display()
            );
        }
        return Ok(());
    }

    let (program, args) = runtime_state::shell_wrap(&command);

    let pid = runtime_state::spawn_detached(
        &program,
        &args,
        &working_dir,
        service.env_vars.as_ref(),
        &log_path,
    )
    .map_err(|e| anyhow::anyhow!("Failed to spawn service: {}", e))?;

    let entry = RuntimeEntry {
        id: service.id.clone(),
        kind: EntityKind::Service,
        pid,
        display_name: service.name.clone(),
        command: command.clone(),
        working_dir,
        started_at: chrono::Utc::now(),
        project_id: Some(project.id.clone()),
        project_name: Some(project.name.clone()),
        mode: active_mode,
        arg_preset: active_preset,
    };
    store.register(&entry)?;

    if json {
        println!("{}", serde_json::to_string_pretty(&entry)?);
    } else {
        println!(
            "Started service '{}' (PID {}). Logs: {}",
            service.name,
            pid,
            log_path.display()
        );
    }
    Ok(())
}

fn cmd_service_stop(
    storage: &Storage,
    project_ref: &str,
    service_ref: &str,
    json: bool,
) -> anyhow::Result<()> {
    let (_project, service) = resolve_project_service(storage, project_ref, service_ref)?;
    let store = RuntimeStore::new(storage.app_dir())?;

    let entry = store
        .get(&service.id)
        .ok_or_else(|| CortxError::not_running("service", &service.name))?;

    // Started by the app: the app stops it, as from its Stop button.
    let stopped_by_app = stop_in_app(&store, &service.id);
    if !stopped_by_app && runtime_state::is_pid_alive(entry.pid) {
        runtime_state::kill_pid_tree(entry.pid)
            .map_err(|e| anyhow::anyhow!("Failed to stop: {}", e))?;
    }
    store.unregister(&service.id)?;

    if json {
        println!(
            "{}",
            serde_json::json!({
                "stopped": true,
                "service_id": service.id,
                "pid": entry.pid,
            })
        );
    } else {
        println!("Stopped service '{}' (PID {}).", service.name, entry.pid);
    }
    Ok(())
}

/// How long the CLI waits for the app to start or stop a service it handed it.
const APP_HANDOFF_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(20);

/// Hand `cortx-app --service-start <id>` to the running app (the
/// single-instance plugin passes a second launch's arguments to it) and wait
/// for the service to show in the runtime store. `None`: no app to hand it
/// to, the CLI runs it itself.
fn start_in_app(
    store: &RuntimeStore,
    service_id: &str,
    mode: Option<&str>,
    arg_preset: Option<&str>,
) -> anyhow::Result<Option<RuntimeEntry>> {
    let Some(exe) = app_to_hand_to(store) else { return Ok(None) };
    let _ = runtime_state::take_cli_failure(store.dir(), service_id);
    let mut cmd = std::process::Command::new(&exe);
    cmd.arg("--service-start").arg(service_id);
    if let Some(m) = mode {
        cmd.arg("--mode").arg(m);
    }
    if let Some(p) = arg_preset {
        cmd.arg("--arg-preset").arg(p);
    }
    if spawn_app(cmd).is_err() {
        return Ok(None);
    }
    let deadline = std::time::Instant::now() + APP_HANDOFF_TIMEOUT;
    while std::time::Instant::now() < deadline {
        if let Some(entry) = store.get(service_id) {
            if runtime_state::is_pid_alive(entry.pid) {
                return Ok(Some(entry));
            }
        }
        if let Some(why) = runtime_state::take_cli_failure(store.dir(), service_id) {
            anyhow::bail!("CortX could not start the service: {}", why);
        }
        std::thread::sleep(std::time::Duration::from_millis(150));
    }
    anyhow::bail!(
        "CortX did not start the service within {} s. See it in the app, or try again.",
        APP_HANDOFF_TIMEOUT.as_secs()
    )
}

/// Ask the running app to stop a service; true once it is gone from the
/// runtime store. False: no app, or it did not, and the CLI kills it itself.
fn stop_in_app(store: &RuntimeStore, service_id: &str) -> bool {
    let Some(exe) = app_to_hand_to(store) else { return false };
    let mut cmd = std::process::Command::new(&exe);
    cmd.arg("--service-stop").arg(service_id);
    if spawn_app(cmd).is_err() {
        return false;
    }
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(10);
    while std::time::Instant::now() < deadline {
        match store.get(service_id) {
            None => return true,
            Some(entry) if !runtime_state::is_pid_alive(entry.pid) => return true,
            _ => std::thread::sleep(std::time::Duration::from_millis(150)),
        }
    }
    false
}

/// The app's executable, when the app runs now.
fn app_to_hand_to(store: &RuntimeStore) -> Option<std::path::PathBuf> {
    runtime_state::running_app_instance(store.dir())?;
    find_gui_executable()
}

/// Launch the app's executable with no console and no tie to ours; it hands
/// its arguments to the running app and exits.
fn spawn_app(mut cmd: std::process::Command) -> std::io::Result<()> {
    cmd.stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null());
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        // DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP, as for `cortx terminal`.
        cmd.creation_flags(0x0000_0008 | 0x0000_0200);
    }
    cmd.spawn().map(|_| ())
}

fn cmd_service_status(
    storage: &Storage,
    project_ref: &str,
    service_ref: &str,
    json: bool,
) -> anyhow::Result<()> {
    let (_project, service) = resolve_project_service(storage, project_ref, service_ref)?;
    let store = RuntimeStore::new(storage.app_dir())?;

    match store.get(&service.id) {
        Some(entry) => {
            let alive = runtime_state::is_pid_alive(entry.pid);
            if json {
                println!(
                    "{}",
                    serde_json::json!({
                        "service_id": entry.id,
                        "service_name": entry.display_name,
                        "project_name": entry.project_name,
                        "status": if alive { "running" } else { "stopped" },
                        "pid": entry.pid,
                        "started_at": entry.started_at,
                        "mode": entry.mode,
                        "arg_preset": entry.arg_preset,
                        "command": entry.command,
                        "working_dir": entry.working_dir,
                        "log_path": store.log_path(&entry.id),
                    })
                );
            } else {
                println!("Service:    {}", entry.display_name);
                println!("Status:     {}", if alive { "running" } else { "stopped (stale)" });
                println!("PID:        {}", entry.pid);
                println!("Started:    {}", entry.started_at.format("%Y-%m-%d %H:%M:%S"));
                if let Some(ref m) = entry.mode {
                    println!("Mode:       {}", m);
                }
                if let Some(ref p) = entry.arg_preset {
                    println!("Arg preset: {}", p);
                }
                println!("Command:    {}", entry.command);
                println!("Log:        {}", store.log_path(&entry.id).display());
            }
            Ok(())
        }
        None => {
            if json {
                println!(
                    "{}",
                    serde_json::json!({
                        "service_id": service.id,
                        "service_name": service.name,
                        "status": "stopped",
                    })
                );
            } else {
                println!("Service '{}' is not running.", service.name);
            }
            Ok(())
        }
    }
}

fn cmd_service_logs(
    storage: &Storage,
    project_ref: &str,
    service_ref: &str,
    tail: usize,
    follow: bool,
) -> anyhow::Result<()> {
    let (_project, service) = resolve_project_service(storage, project_ref, service_ref)?;
    let store = RuntimeStore::new(storage.app_dir())?;
    let log_path = store.log_path(&service.id);
    if !log_path.exists() {
        return Err(anyhow::anyhow!(
            "No log file for service '{}'. Has it ever been started via the CLI?",
            service.name
        ));
    }

    print_log_tail(&log_path, tail)?;
    if follow {
        follow_log(&log_path)?;
    }
    Ok(())
}

/// Print the last `n` lines of `path`.
fn print_log_tail(path: &std::path::Path, n: usize) -> anyhow::Result<()> {
    let content = std::fs::read_to_string(path)?;
    let lines: Vec<&str> = content.lines().collect();
    let start = lines.len().saturating_sub(n);
    for line in &lines[start..] {
        println!("{}", line);
    }
    Ok(())
}

/// Tail the file forever, polling for new bytes. Exits on Ctrl-C.
fn follow_log(path: &std::path::Path) -> anyhow::Result<()> {
    use std::io::{BufRead, BufReader, Seek, SeekFrom};
    let file = std::fs::File::open(path)?;
    let mut pos = file.metadata()?.len();
    loop {
        let mut file = std::fs::File::open(path)?;
        let cur_len = file.metadata()?.len();
        if cur_len < pos {
            // File was truncated — restart from the beginning.
            pos = 0;
        }
        if cur_len > pos {
            file.seek(SeekFrom::Start(pos))?;
            let reader = BufReader::new(&file);
            for line in reader.lines().flatten() {
                println!("{}", line);
            }
            pos = cur_len;
        }
        std::thread::sleep(std::time::Duration::from_millis(250));
    }
}

// ----- Project script process control --------------------------------------

fn resolve_project_script(
    storage: &Storage,
    project_ref: &str,
    script_ref: &str,
) -> anyhow::Result<(Project, Script)> {
    let projects = storage.get_all_projects();
    let project = resolve_by_name_or_id(&projects, project_ref, "project", |p| &p.id, |p| &p.name)?
        .clone();
    let script = resolve_by_name_or_id(
        &project.scripts,
        script_ref,
        "project_script",
        |s| &s.id,
        |s| &s.name,
    )?
    .clone();
    Ok((project, script))
}


fn cmd_project_run(
    storage: &Storage,
    project_ref: &str,
    script_ref: &str,
    extra_args: &[String],
    json: bool,
) -> anyhow::Result<()> {
    let (project, script) = resolve_project_script(storage, project_ref, script_ref)?;
    let store = RuntimeStore::new(storage.app_dir())?;

    if let Some(existing) = store.get(&script.id) {
        if runtime_state::is_pid_alive(existing.pid) {
            return Err(
                CortxError::already_running("project_script", &script.name, existing.pid).into(),
            );
        }
        store.unregister(&script.id)?;
    }

    // Its file in place of {{SCRIPT_FILE}}, the extra arguments quoted.
    let (command, working_dir) = cortx_core::run_prep::project_script_launch(&project, &script, extra_args);
    let (program, args) = runtime_state::shell_wrap(&command);
    let log_path = store.log_path(&script.id);

    let pid = runtime_state::spawn_detached(
        &program,
        &args,
        &working_dir,
        None,
        &log_path,
    )
    .map_err(|e| anyhow::anyhow!("Failed to spawn project script: {}", e))?;

    let entry = RuntimeEntry {
        id: script.id.clone(),
        kind: EntityKind::ProjectScript,
        pid,
        display_name: script.name.clone(),
        command: command.clone(),
        working_dir,
        started_at: chrono::Utc::now(),
        project_id: Some(project.id.clone()),
        project_name: Some(project.name.clone()),
        mode: None,
        arg_preset: None,
    };
    store.register(&entry)?;

    if json {
        println!("{}", serde_json::to_string_pretty(&entry)?);
    } else {
        println!(
            "Running project script '{}' (PID {}). Logs: {}",
            script.name,
            pid,
            log_path.display()
        );
    }
    Ok(())
}

fn cmd_project_script_stop(
    storage: &Storage,
    project_ref: &str,
    script_ref: &str,
    json: bool,
) -> anyhow::Result<()> {
    let (_project, script) = resolve_project_script(storage, project_ref, script_ref)?;
    let store = RuntimeStore::new(storage.app_dir())?;

    let entry = store
        .get(&script.id)
        .ok_or_else(|| CortxError::not_running("project_script", &script.name))?;

    if runtime_state::is_pid_alive(entry.pid) {
        runtime_state::kill_pid_tree(entry.pid)
            .map_err(|e| anyhow::anyhow!("Failed to stop: {}", e))?;
    }
    store.unregister(&script.id)?;

    if json {
        println!(
            "{}",
            serde_json::json!({
                "stopped": true,
                "script_id": script.id,
                "pid": entry.pid,
            })
        );
    } else {
        println!(
            "Stopped project script '{}' (PID {}).",
            script.name, entry.pid
        );
    }
    Ok(())
}

fn cmd_project_script_status(
    storage: &Storage,
    project_ref: &str,
    script_ref: &str,
    json: bool,
) -> anyhow::Result<()> {
    let (_project, script) = resolve_project_script(storage, project_ref, script_ref)?;
    let store = RuntimeStore::new(storage.app_dir())?;

    match store.get(&script.id) {
        Some(entry) => {
            let alive = runtime_state::is_pid_alive(entry.pid);
            if json {
                println!(
                    "{}",
                    serde_json::json!({
                        "script_id": entry.id,
                        "script_name": entry.display_name,
                        "project_name": entry.project_name,
                        "status": if alive { "running" } else { "stopped" },
                        "pid": entry.pid,
                        "started_at": entry.started_at,
                        "command": entry.command,
                        "working_dir": entry.working_dir,
                        "log_path": store.log_path(&entry.id),
                    })
                );
            } else {
                println!("Script:    {}", entry.display_name);
                println!("Status:    {}", if alive { "running" } else { "stopped (stale)" });
                println!("PID:       {}", entry.pid);
                println!("Started:   {}", entry.started_at.format("%Y-%m-%d %H:%M:%S"));
                println!("Command:   {}", entry.command);
                println!("Log:       {}", store.log_path(&entry.id).display());
            }
            Ok(())
        }
        None => {
            if json {
                println!(
                    "{}",
                    serde_json::json!({
                        "script_id": script.id,
                        "script_name": script.name,
                        "status": "stopped",
                    })
                );
            } else {
                println!("Project script '{}' is not running.", script.name);
            }
            Ok(())
        }
    }
}

fn cmd_project_script_logs(
    storage: &Storage,
    project_ref: &str,
    script_ref: &str,
    tail: usize,
    follow: bool,
) -> anyhow::Result<()> {
    let (_project, script) = resolve_project_script(storage, project_ref, script_ref)?;
    let store = RuntimeStore::new(storage.app_dir())?;
    let log_path = store.log_path(&script.id);
    if !log_path.exists() {
        return Err(anyhow::anyhow!(
            "No log file for project script '{}'. Has it ever been run via the CLI?",
            script.name
        ));
    }
    print_log_tail(&log_path, tail)?;
    if follow {
        follow_log(&log_path)?;
    }
    Ok(())
}

// ============================================================================
// Agents (DEV-11)
// ============================================================================

fn cmd_agents_list(storage: &Storage, all: bool, json: bool) -> anyhow::Result<()> {
    use cortx_core::agents::{AgentIndex, AgentState, ListAgentSessionsOptions};

    let settings = storage.get_settings().agents;
    let index = AgentIndex::new(settings.clone(), &storage.app_dir().join("runtime"));
    let started = std::time::Instant::now();
    index.refresh_all();
    let scan_ms = started.elapsed().as_millis();

    let projects = storage.get_all_projects();
    let project_pairs: Vec<(String, String)> = projects
        .iter()
        .map(|p| (p.id.clone(), p.root_path.clone()))
        .collect();
    let annotations = storage.get_agent_annotations();
    let options = ListAgentSessionsOptions {
        since_days: if all { None } else { Some(settings.recent_days) },
        include_hidden: all,
    };
    let mut sessions = index.list(&options, &project_pairs, &annotations);
    let rank = |s: &AgentState| match s {
        AgentState::Running => 0,
        AgentState::Waiting => 1,
        AgentState::Unknown => 2,
        AgentState::Stopped => 3,
    };
    sessions.sort_by(|a, b| {
        rank(&a.state)
            .cmp(&rank(&b.state))
            .then_with(|| b.last_activity_at.cmp(&a.last_activity_at))
    });

    if json {
        println!("{}", serde_json::to_string_pretty(&sessions)?);
        eprintln!("(scanned in {} ms, {} sessions)", scan_ms, sessions.len());
        return Ok(());
    }

    if sessions.is_empty() {
        println!("No agent sessions found (scanned in {} ms).", scan_ms);
        return Ok(());
    }

    println!(
        "{:<9} {:<12} {:<40} {:<28} {:<10} {}",
        "STATE", "PROVIDER", "TITLE", "PROJECT / CWD", "LAST", "ID"
    );
    println!("{}", "-".repeat(120));
    for s in &sessions {
        let project = s
            .project_id
            .as_ref()
            .and_then(|id| projects.iter().find(|p| &p.id == id))
            .map(|p| p.name.clone())
            .unwrap_or_else(|| {
                std::path::Path::new(&s.cwd)
                    .file_name()
                    .map(|f| f.to_string_lossy().to_string())
                    .unwrap_or_else(|| s.cwd.clone())
            });
        let age = chrono::Utc::now().signed_duration_since(s.last_activity_at);
        let age = if age.num_minutes() < 1 {
            "now".to_string()
        } else if age.num_hours() < 1 {
            format!("{}m ago", age.num_minutes())
        } else if age.num_days() < 1 {
            format!("{}h ago", age.num_hours())
        } else {
            format!("{}d ago", age.num_days())
        };
        println!(
            "{:<9} {:<12} {:<40} {:<28} {:<10} {}",
            s.state.as_str(),
            s.provider.as_str(),
            cortx_core::agents::truncate_chars(&s.title, 38),
            cortx_core::agents::truncate_chars(&project, 26),
            age,
            &s.id[..s.id.len().min(8)]
        );
    }
    eprintln!("(scanned in {} ms)", scan_ms);
    Ok(())
}

fn cmd_agents_show(storage: &Storage, id: &str, limit: usize, json: bool) -> anyhow::Result<()> {
    use cortx_core::agents::{AgentIndex, AgentPart, AgentTranscriptQuery, ListAgentSessionsOptions};

    let settings = storage.get_settings().agents;
    let index = AgentIndex::new(settings, &storage.app_dir().join("runtime"));
    index.refresh_all();

    // Accept a unique id prefix.
    let all = index.list(&ListAgentSessionsOptions { since_days: None, include_hidden: true }, &[], &Default::default());
    let matches: Vec<_> = all.iter().filter(|s| s.id.starts_with(id)).collect();
    let session = match matches.as_slice() {
        [one] => (*one).clone(),
        [] => anyhow::bail!("No agent session matches '{}'", id),
        _ => anyhow::bail!("Ambiguous id prefix '{}' ({} matches)", id, matches.len()),
    };

    let page = index
        .transcript(&session.id, &AgentTranscriptQuery { end: None, limit })
        .map_err(|e| anyhow::anyhow!(e))?;

    if json {
        println!("{}", serde_json::to_string_pretty(&page)?);
        return Ok(());
    }

    println!(
        "{} [{}] {} — {} messages total, showing {}..{}",
        session.provider.as_str(),
        session.state.as_str(),
        session.title,
        page.total_messages,
        page.offset,
        page.offset + page.messages.len()
    );
    println!("{}", "-".repeat(100));
    for m in &page.messages {
        let role = match m.role {
            cortx_core::agents::AgentRole::User => "user",
            cortx_core::agents::AgentRole::Assistant => "assistant",
            cortx_core::agents::AgentRole::System => "system",
        };
        println!("[{}] {}", m.timestamp.format("%H:%M:%S"), role);
        for p in &m.parts {
            let line = match p {
                AgentPart::Text { text } => format!("  text: {}", cortx_core::agents::single_line(text, 110)),
                AgentPart::Reasoning { text } => format!("  reasoning: {}", cortx_core::agents::single_line(text, 100)),
                AgentPart::ToolCall { name, input, .. } => {
                    format!("  tool-call {}: {}", name, cortx_core::agents::single_line(&input.to_string(), 90))
                }
                AgentPart::ToolResult { name, output, is_error, .. } => format!(
                    "  tool-result {}{}: {}",
                    name.as_deref().unwrap_or("?"),
                    if *is_error { " (error)" } else { "" },
                    cortx_core::agents::single_line(output, 90)
                ),
                AgentPart::Attachment { description } => format!("  attachment: {}", description),
                AgentPart::Image { media_type, data } => format!("  image: {} ({} KB)", media_type, data.len() * 3 / 4 / 1024),
            };
            println!("{}", line);
        }
    }
    Ok(())
}

fn cmd_ps(storage: &Storage, json: bool) -> anyhow::Result<()> {
    let store = RuntimeStore::new(storage.app_dir())?;
    store.prune_stale();
    let entries = store.list();

    if json {
        let payload: Vec<_> = entries
            .iter()
            .map(|(e, alive)| {
                serde_json::json!({
                    "id": e.id,
                    "kind": e.kind.as_str(),
                    "pid": e.pid,
                    "status": if *alive { "running" } else { "stopped" },
                    "display_name": e.display_name,
                    "project_name": e.project_name,
                    "started_at": e.started_at,
                    "mode": e.mode,
                    "arg_preset": e.arg_preset,
                })
            })
            .collect();
        println!("{}", serde_json::to_string_pretty(&payload)?);
        return Ok(());
    }

    if entries.is_empty() {
        println!("No CLI-managed processes running.");
        return Ok(());
    }

    println!(
        "{:<12} {:<25} {:<25} {:<8} {}",
        "KIND", "NAME", "PROJECT", "PID", "STARTED"
    );
    println!("{}", "-".repeat(90));
    for (entry, _alive) in &entries {
        println!(
            "{:<12} {:<25} {:<25} {:<8} {}",
            entry.kind.as_str(),
            entry.display_name,
            entry.project_name.as_deref().unwrap_or("-"),
            entry.pid,
            entry.started_at.format("%Y-%m-%d %H:%M:%S"),
        );
    }
    Ok(())
}

// ============================================================================
// Tool commands
// ============================================================================

fn cmd_tool_list(
    storage: &Storage,
    tag_filter: Option<&str>,
    name_filter: Option<&str>,
    scan: bool,
    json: bool,
) -> anyhow::Result<()> {
    if scan {
        let mut tools = cortx_core::tool_discovery::scan_installed_tools();
        tools.retain(|t| matches_substr(&t.name, name_filter));

        if json {
            println!("{}", serde_json::to_string_pretty(&tools)?);
            return Ok(());
        }

        if tools.is_empty() {
            println!("No tools discovered from Scoop/Chocolatey.");
            return Ok(());
        }

        println!("{:<30} {:<15} {:<12} {}", "NAME", "VERSION", "SOURCE", "LOCATION");
        println!("{}", "-".repeat(80));

        for t in &tools {
            println!(
                "{:<30} {:<15} {:<12} {}",
                t.name,
                t.version.as_deref().unwrap_or("-"),
                t.source,
                t.install_location.as_deref().unwrap_or("-"),
            );
        }
        println!("\n{} tool(s) discovered", tools.len());
    } else {
        let tools = storage.get_all_tools();

        let tag_lower = tag_filter.map(|t| t.to_lowercase());
        let filtered: Vec<&Tool> = tools
            .iter()
            .filter(|t| match tag_lower.as_deref() {
                Some(t_l) => t.tags.iter().any(|tg| tg.to_lowercase() == t_l),
                None => true,
            })
            .filter(|t| matches_substr(&t.name, name_filter))
            .collect();

        if json {
            println!("{}", serde_json::to_string_pretty(&filtered)?);
            return Ok(());
        }

        if filtered.is_empty() {
            println!("No tools registered.");
            return Ok(());
        }

        let tag_defs = storage.get_all_tag_definitions();

        // Sort by primary tag then name
        let mut sorted = filtered;
        sorted.sort_by(|a, b| {
            let ta = a.tags.first().map(|s| s.to_lowercase()).unwrap_or_default();
            let tb = b.tags.first().map(|s| s.to_lowercase()).unwrap_or_default();
            ta.cmp(&tb)
                .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
        });

        println!("{:<30} {:<12} {:<15} {}", "NAME", "STATUS", "TAGS", "VERSION");
        println!("{}", "-".repeat(75));

        for t in &sorted {
            let tags_display = if t.tags.is_empty() {
                String::from("-")
            } else {
                colorize_tags(&t.tags, &tag_defs)
            };
            let tags_visible = if t.tags.is_empty() {
                1
            } else {
                t.tags.join(", ").len()
            };
            let tags_pad = if tags_visible < 15 { 15 - tags_visible } else { 1 };
            println!(
                "{:<30} {:<12} {}{:tags_pad$} {}",
                t.name,
                t.status,
                tags_display,
                "",
                t.version.as_deref().unwrap_or("-"),
                tags_pad = tags_pad,
            );
        }
        println!("\n{} tool(s)", sorted.len());
    }
    Ok(())
}

fn cmd_tool_get(storage: &Storage, name_or_id: &str, json: bool) -> anyhow::Result<()> {
    let tools = storage.get_all_tools();
    let tool = resolve_by_name_or_id(&tools, name_or_id, "tool", |t| &t.id, |t| &t.name)?;

    if json {
        println!("{}", serde_json::to_string_pretty(tool)?);
        return Ok(());
    }

    println!("Name:            {}", tool.name);
    println!("ID:              {}", tool.id);
    println!("Status:          {}", tool.status);
    if let Some(ref desc) = tool.description {
        println!("Description:     {}", desc);
    }
    if !tool.tags.is_empty() {
        println!("Tags:            {}", tool.tags.join(", "));
    }
    if let Some(ref v) = tool.version {
        println!("Version:         {}", v);
    }
    if let Some(ref m) = tool.install_method {
        println!("Install method:  {}", m);
    }
    if let Some(ref l) = tool.install_location {
        println!("Install location:{}", l);
    }
    if let Some(ref h) = tool.homepage {
        println!("Homepage:        {}", h);
    }
    if let Some(ref u) = tool.toolbox_url {
        println!("Toolbox URL:     {}", u);
    }
    if let Some(ref r) = tool.replaced_by {
        let label = tools.iter().find(|t| &t.id == r).map(|t| t.name.as_str()).unwrap_or(r.as_str());
        println!("Replaced by:     {}", label);
    }
    if let Some(ref c) = tool.color {
        println!("Color:           {}", c);
    }
    if let Some(ref n) = tool.notes {
        println!("Notes:           {}", n);
    }
    if !tool.config_paths.is_empty() {
        println!("Config paths:");
        for cp in &tool.config_paths {
            println!("  {} -> {}", cp.label, cp.path);
        }
    }
    println!("Created:         {}", tool.created_at.format("%Y-%m-%d %H:%M:%S"));
    println!("Updated:         {}", tool.updated_at.format("%Y-%m-%d %H:%M:%S"));
    Ok(())
}

fn cmd_tool_create(
    storage: &Storage,
    name: &str,
    description: Option<&str>,
    tags: Option<Vec<String>>,
    status: Option<&str>,
    install_method: Option<&str>,
    install_location: Option<&str>,
    version: Option<&str>,
    homepage: Option<&str>,
    color: Option<&str>,
    config_path: Option<Vec<String>>,
    toolbox_url: Option<&str>,
    notes: Option<&str>,
    replaced_by: Option<&str>,
    json: bool,
) -> anyhow::Result<()> {
    let replaced_by = resolve_tool_ref(storage, replaced_by)?.flatten();

    let mut tool = Tool::new(name.to_string(), create_text(status).unwrap_or_else(|| "Active".to_string()));
    tool.description = create_text(description);
    if let Some(tags) = tags {
        tool.tags = clean_list(&tags);
    }
    tool.install_method = create_text(install_method);
    tool.install_location = create_text(install_location);
    tool.version = create_text(version);
    tool.homepage = create_text(homepage);
    tool.color = create_text(color);
    if let Some(entries) = config_path {
        tool.config_paths = parse_config_paths(&entries);
    }
    tool.toolbox_url = create_text(toolbox_url);
    tool.notes = create_text(notes);
    tool.replaced_by = replaced_by;

    let created = storage.create_tool(tool).map_err(CortxError::from)?;

    if json {
        println!("{}", serde_json::to_string_pretty(&created)?);
    } else {
        println!("Tool '{}' created (ID: {}).", created.name, created.id);
    }
    Ok(())
}

fn cmd_tool_update(
    storage: &Storage,
    name_or_id: &str,
    name: Option<String>,
    description: Option<String>,
    tags: Option<Vec<String>>,
    status: Option<String>,
    install_method: Option<String>,
    install_location: Option<String>,
    version: Option<String>,
    homepage: Option<String>,
    color: Option<String>,
    config_path: Option<Vec<String>>,
    toolbox_url: Option<String>,
    notes: Option<String>,
    replaced_by: Option<String>,
    favorite: Option<bool>,
    json: bool,
) -> anyhow::Result<()> {
    let tools = storage.get_all_tools();
    let existing = resolve_by_name_or_id(&tools, name_or_id, "tool", |t| &t.id, |t| &t.name)?;
    let id = existing.id.clone();

    let replaced_by = resolve_tool_ref(storage, replaced_by.as_deref())?;
    if replaced_by.as_ref().is_some_and(|r| r.as_deref() == Some(id.as_str())) {
        return Err(CortxError::invalid_argument("A tool cannot be replaced by itself.").into());
    }
    let parsed_configs = config_path.map(|entries| parse_config_paths(&entries));
    let updated = storage.update_tool(&id, |t| {
        if let Some(ref n) = name { t.name = n.clone(); }
        patch_text(&mut t.description, &description);
        if let Some(ref tg) = tags { t.tags = clean_list(tg); }
        // Tool.status is a plain String: clearing it means "no status" (as in the app and MCP).
        if let Some(s) = opt_text_patch(status.clone()) { t.status = s.unwrap_or_default(); }
        patch_text(&mut t.install_method, &install_method);
        patch_text(&mut t.install_location, &install_location);
        patch_text(&mut t.version, &version);
        patch_text(&mut t.homepage, &homepage);
        patch_text(&mut t.color, &color);
        if let Some(ref cp) = parsed_configs { t.config_paths = cp.clone(); }
        patch_text(&mut t.toolbox_url, &toolbox_url);
        patch_text(&mut t.notes, &notes);
        if let Some(r) = replaced_by { t.replaced_by = r; }
        if let Some(f) = favorite { t.favorite = f; }
    }).map_err(CortxError::from)?;

    if json {
        println!("{}", serde_json::to_string_pretty(&updated)?);
    } else {
        println!("Tool '{}' updated.", updated.name);
    }
    Ok(())
}

fn cmd_tool_delete(storage: &Storage, name_or_id: &str, yes: bool) -> anyhow::Result<()> {
    let tools = storage.get_all_tools();
    let tool = resolve_by_name_or_id(&tools, name_or_id, "tool", |t| &t.id, |t| &t.name)?;

    if !confirm_delete("tool", &tool.name, yes) {
        println!("Cancelled.");
        return Ok(());
    }

    storage.delete_tool(&tool.id).map_err(CortxError::from)?;
    println!("Tool '{}' deleted.", tool.name);
    Ok(())
}

// ============================================================================
// Alias commands
// ============================================================================

fn cmd_alias_list(
    storage: &Storage,
    name_filter: Option<&str>,
    json: bool,
) -> anyhow::Result<()> {
    let mut aliases = storage.get_all_aliases();
    aliases.retain(|a| matches_substr(&a.name, name_filter));

    if json {
        println!("{}", serde_json::to_string_pretty(&aliases)?);
        return Ok(());
    }

    if aliases.is_empty() {
        println!("No aliases configured.");
        return Ok(());
    }

    let tag_defs = storage.get_all_tag_definitions();

    // Sort by primary tag then name
    let mut sorted: Vec<&ShellAlias> = aliases.iter().collect();
    sorted.sort_by(|a, b| {
        let ta = a.tags.first().map(|s| s.to_lowercase()).unwrap_or_default();
        let tb = b.tags.first().map(|s| s.to_lowercase()).unwrap_or_default();
        ta.cmp(&tb)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });

    println!("{:<20} {:<10} {:<40} {}", "NAME", "TYPE", "COMMAND", "TAGS");
    println!("{}", "-".repeat(85));

    for a in &sorted {
        let tags_display = if a.tags.is_empty() {
            String::from("-")
        } else {
            colorize_tags(&a.tags, &tag_defs)
        };
        let alias_type = a.alias_type.as_str();
        let cmd_display = if alias_type == "function" {
            a.command.clone()
        } else {
            // For script/init, show first non-empty shell entry or "-"
            a.script.as_ref()
                .and_then(|m| m.values().find(|v| !v.trim().is_empty()))
                .map(|v| {
                    let trimmed = v.trim();
                    if trimmed.chars().count() > 37 { format!("{}...", trimmed.chars().take(37).collect::<String>()) } else { trimmed.to_string() }
                })
                .unwrap_or_else(|| "-".to_string())
        };
        // Mark shimmed aliases so it's visible which are callable from anywhere.
        let name_display = if a.shim { format!("{}*", a.name) } else { a.name.clone() };
        println!("{:<20} {:<10} {:<40} {}", name_display, alias_type, cmd_display, tags_display);
    }
    println!("\n{} alias(es)", aliases.len());
    if sorted.iter().any(|a| a.shim) {
        println!("* = shim enabled (callable from any process; see `cortx shim`)");
    }
    Ok(())
}

fn cmd_alias_get(storage: &Storage, name: &str, json: bool) -> anyhow::Result<()> {
    let aliases = storage.get_all_aliases();
    let alias = resolve_by_name_or_id(&aliases, name, "alias", |a| &a.id, |a| &a.name)?;

    if json {
        println!("{}", serde_json::to_string_pretty(alias)?);
        return Ok(());
    }

    println!("Name:            {}", alias.name);
    println!("ID:              {}", alias.id);
    println!("Type:            {}", alias.alias_type);
    println!("Command:         {}", alias.command);
    if alias.alias_type == "function" {
        println!(
            "Shim:            {}",
            if alias.shim {
                "enabled (callable from any process — agents, tasks, non-interactive shells)"
            } else {
                "disabled (only callable in shells that source `cortx init`; enable with --shim true)"
            }
        );
    }
    if let Some(ref desc) = alias.description {
        println!("Description:     {}", desc);
    }
    if !alias.tags.is_empty() {
        println!("Tags:            {}", alias.tags.join(", "));
    }
    if let Some(ref status) = alias.status {
        println!("Status:          {}", status);
    }
    if let Some(ref tool_id) = alias.tool_id {
        println!("Linked Tool ID:  {}", tool_id);
    }
    if let Some(order) = alias.execution_order {
        println!("Execution Order: {}", order);
    }
    if let Some(ref setup) = alias.setup {
        println!("Setup:");
        for (shell, code) in setup {
            println!("  {}: {}", shell, code);
        }
    }
    if let Some(ref script) = alias.script {
        println!("Script:");
        for (shell, code) in script {
            let display = if code.chars().count() > 60 { format!("{}...", code.chars().take(60).collect::<String>()) } else { code.clone() };
            println!("  {}: {}", shell, display);
        }
    }
    println!("Created:         {}", alias.created_at.format("%Y-%m-%d %H:%M:%S"));
    println!("Updated:         {}", alias.updated_at.format("%Y-%m-%d %H:%M:%S"));
    Ok(())
}

/// Parse "shell=code" pairs into a HashMap
fn parse_shell_map(entries: &[String]) -> std::collections::HashMap<String, String> {
    let mut map = std::collections::HashMap::new();
    for entry in entries {
        if let Some(pos) = entry.find('=') {
            let key = entry[..pos].to_string();
            let val = entry[pos + 1..].to_string();
            map.insert(key, val);
        }
    }
    map
}

fn cmd_alias_add(
    storage: &Storage,
    name: &str,
    command: &str,
    description: Option<&str>,
    alias_type: Option<&str>,
    setup: Option<Vec<String>>,
    script: Option<Vec<String>>,
    tool_id: Option<String>,
    shim: bool,
    tags: Option<Vec<String>>,
    status: Option<&str>,
    execution_order: Option<u32>,
) -> anyhow::Result<()> {
    // Validate name
    cortx_core::shell_init::validate_alias_name(name)
        .map_err(|e| anyhow::anyhow!(e))?;

    // Validate alias type
    if let Some(at) = alias_type {
        cortx_core::shell_init::validate_alias_type(at)
            .map_err(|e| anyhow::anyhow!(e))?;
    }

    // Check for builtin
    if cortx_core::shell_init::is_shell_builtin(name) {
        eprintln!("Warning: '{}' shadows a common shell builtin", name);
    }

    // Check for duplicate name
    if storage.get_alias_by_name(name).is_some() {
        return Err(CortxError::already_exists("alias", name).into());
    }

    let tool_id = resolve_tool_ref(storage, tool_id.as_deref())?.flatten();

    let mut alias = ShellAlias::new(name.to_string(), command.to_string());
    alias.description = create_text(description);
    if let Some(at) = alias_type {
        alias.alias_type = at.to_string();
    }
    if let Some(entries) = setup {
        alias.setup = map_or_none(&entries);
    }
    if let Some(entries) = script {
        alias.script = map_or_none(&entries);
    }
    alias.tool_id = tool_id;
    alias.shim = shim;
    if let Some(tags) = tags {
        alias.tags = clean_list(&tags);
    }
    alias.status = create_text(status);
    alias.execution_order = execution_order;

    let is_function = alias.alias_type == "function";
    storage.create_alias(alias).map_err(CortxError::from)?;
    println!("Alias '{}' added.", name);
    if shim && !is_function {
        eprintln!("Note: --shim only applies to function-type aliases; ignored here.");
    } else if shim {
        print_shim_hint(storage);
    }
    Ok(())
}

fn cmd_alias_update(
    storage: &Storage,
    name_or_id: &str,
    name: Option<String>,
    command: Option<String>,
    description: Option<String>,
    alias_type: Option<String>,
    execution_order: Option<Clearable<u32>>,
    tags: Option<Vec<String>>,
    shim: Option<bool>,
    status: Option<String>,
    setup: Option<Vec<String>>,
    script: Option<Vec<String>>,
    tool_id: Option<String>,
    favorite: Option<bool>,
    json: bool,
) -> anyhow::Result<()> {
    let aliases = storage.get_all_aliases();
    let existing = resolve_by_name_or_id(&aliases, name_or_id, "alias", |a| &a.id, |a| &a.name)?;
    let id = existing.id.clone();

    // Same checks as the app and the MCP server.
    if let Some(ref n) = name {
        cortx_core::shell_init::validate_alias_name(n).map_err(|e| anyhow::anyhow!(e))?;
    }
    if let Some(ref at) = alias_type {
        cortx_core::shell_init::validate_alias_type(at).map_err(|e| anyhow::anyhow!(e))?;
    }
    let tool_id = resolve_tool_ref(storage, tool_id.as_deref())?;

    let updated = storage.update_alias(&id, |a| {
        if let Some(ref n) = name { a.name = n.clone(); }
        if let Some(ref c) = command { a.command = c.clone(); }
        patch_text(&mut a.description, &description);
        if let Some(ref at) = alias_type { a.alias_type = at.clone(); }
        if let Some(eo) = execution_order { a.execution_order = eo; }
        if let Some(ref t) = tags { a.tags = clean_list(t); }
        if let Some(s) = shim { a.shim = s; }
        patch_text(&mut a.status, &status);
        if let Some(ref e) = setup { a.setup = map_or_none(e); }
        if let Some(ref e) = script { a.script = map_or_none(e); }
        if let Some(t) = tool_id { a.tool_id = t; }
        if let Some(f) = favorite { a.favorite = f; }
    }).map_err(CortxError::from)?;

    if json {
        println!("{}", serde_json::to_string_pretty(&updated)?);
    } else {
        println!("Alias '{}' updated.", updated.name);
        if shim == Some(true) {
            if updated.alias_type != "function" {
                eprintln!("Note: shim only applies to function-type aliases; ignored here.");
            } else {
                print_shim_hint(storage);
            }
        }
    }
    Ok(())
}

/// Remove an alias by name
fn cmd_alias_remove(storage: &Storage, name: &str) -> anyhow::Result<()> {
    let alias = storage.get_alias_by_name(name)
        .ok_or_else(|| CortxError::not_found("alias", name))?;
    storage.delete_alias(&alias.id).map_err(CortxError::from)?;
    println!("Alias '{}' removed.", name);
    Ok(())
}

/// Print a hint after enabling a shim, warning if the shim dir isn't on PATH.
fn print_shim_hint(storage: &Storage) {
    let st = storage.shim_status();
    if !st.on_path {
        eprintln!(
            "Shim written to {} but that directory is not on PATH yet.\n\
             Run `cortx shim install` once to add it (then restart your shells).",
            st.dir
        );
    }
}

fn cmd_shim_list(storage: &Storage, json: bool) -> anyhow::Result<()> {
    let st = storage.shim_status();
    if json {
        println!("{}", serde_json::to_string_pretty(&st)?);
        return Ok(());
    }
    println!("Shim directory: {}", st.dir);
    println!("On PATH:        {}", if st.on_path { "yes" } else { "no" });
    println!("Shimmed aliases ({}):", st.count);
    if st.names.is_empty() {
        println!("  (none — enable with `cortx alias update <name> --shim true`)");
    } else {
        for n in &st.names {
            println!("  - {}", n);
        }
    }
    if !st.on_path {
        println!();
        println!("Tip: run `cortx shim install` to add the directory to your PATH.");
    }
    Ok(())
}

fn cmd_shim_sync(storage: &Storage, json: bool) -> anyhow::Result<()> {
    let report = storage.sync_all_shims().map_err(CortxError::from)?;
    if json {
        println!("{}", serde_json::to_string_pretty(&report)?);
        return Ok(());
    }
    println!(
        "Shims synced: {} written, {} removed.",
        report.written.len(),
        report.removed.len()
    );
    for n in &report.written {
        println!("  + {}", n);
    }
    for n in &report.removed {
        println!("  - {}", n);
    }
    Ok(())
}

fn cmd_shim_path(storage: &Storage, json: bool) -> anyhow::Result<()> {
    let st = storage.shim_status();
    if json {
        println!(
            "{}",
            serde_json::to_string_pretty(&serde_json::json!({
                "dir": st.dir,
                "onPath": st.on_path,
            }))?
        );
        return Ok(());
    }
    println!("{}", st.dir);
    if st.on_path {
        println!("(on PATH)");
    } else {
        println!("(not on PATH — run `cortx shim install`)");
    }
    Ok(())
}

fn cmd_shim_install(storage: &Storage) -> anyhow::Result<()> {
    use cortx_core::shim::InstallOutcome;
    let dir = storage.shim_dir();
    match storage.install_shim_path().map_err(|e| anyhow::anyhow!(e))? {
        InstallOutcome::Added => {
            println!("Added to your user PATH:\n  {}", dir.display());
            println!("Restart your terminals/agents once for the change to take effect.");
            println!("After that, enabling/disabling a shim is instant (no restart needed).");
        }
        InstallOutcome::AlreadyPresent => {
            println!("Already on PATH:\n  {}", dir.display());
        }
        InstallOutcome::Manual { instruction } => {
            println!("Add this line to your shell profile to put shims on PATH:");
            println!("  {}", instruction);
        }
    }
    Ok(())
}

// ============================================================================
// App commands
// ============================================================================

fn cmd_app_list(
    storage: &Storage,
    name_filter: Option<&str>,
    json: bool,
) -> anyhow::Result<()> {
    let mut apps = storage.get_all_apps();
    apps.retain(|a| matches_substr(&a.name, name_filter));

    if json {
        println!("{}", serde_json::to_string_pretty(&apps)?);
        return Ok(());
    }

    if apps.is_empty() {
        println!("No apps configured.");
        return Ok(());
    }

    let tag_defs = storage.get_all_tag_definitions();

    let mut sorted: Vec<&CoreApp> = apps.iter().collect();
    sorted.sort_by(|a, b| {
        let ta = a.tags.first().map(|s| s.to_lowercase()).unwrap_or_default();
        let tb = b.tags.first().map(|s| s.to_lowercase()).unwrap_or_default();
        ta.cmp(&tb)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });

    println!("{:<30} {:<15} {:<15} {}", "NAME", "STATUS", "TAGS", "PATH");
    println!("{}", "-".repeat(80));

    for a in &sorted {
        let status_display = a.status.as_deref().unwrap_or("-");
        let tags_display = if a.tags.is_empty() {
            String::from("-")
        } else {
            colorize_tags(&a.tags, &tag_defs)
        };
        let tags_visible = if a.tags.is_empty() {
            1
        } else {
            a.tags.join(", ").len()
        };
        let tags_pad = if tags_visible < 15 { 15 - tags_visible } else { 1 };
        let path_display = a.executable_path.as_deref().unwrap_or("-");
        println!(
            "{:<30} {:<15} {}{:tags_pad$} {}",
            a.name,
            status_display,
            tags_display,
            "",
            path_display,
            tags_pad = tags_pad,
        );
    }
    println!("\n{} app(s)", apps.len());
    Ok(())
}

fn cmd_app_get(storage: &Storage, name_or_id: &str, json: bool) -> anyhow::Result<()> {
    let apps = storage.get_all_apps();
    let app = resolve_by_name_or_id(&apps, name_or_id, "app", |a| &a.id, |a| &a.name)?;

    if json {
        println!("{}", serde_json::to_string_pretty(app)?);
        return Ok(());
    }

    println!("Name:        {}", app.name);
    println!("ID:          {}", app.id);
    if let Some(ref desc) = app.description {
        println!("Description: {}", desc);
    }
    if let Some(ref status) = app.status {
        println!("Status:      {}", status);
    }
    if !app.tags.is_empty() {
        println!("Tags:        {}", app.tags.join(", "));
    }
    if let Some(ref exe) = app.executable_path {
        println!("Executable:  {}", exe);
    }
    if let Some(ref args) = app.launch_args {
        println!("Launch Args: {}", args);
    }
    if let Some(ref hp) = app.homepage {
        println!("Homepage:    {}", hp);
    }
    if let Some(ref v) = app.version {
        println!("Version:     {}", v);
    }
    if let Some(ref u) = app.toolbox_url {
        println!("Toolbox URL: {}", u);
    }
    if let Some(ref c) = app.color {
        println!("Color:       {}", c);
    }
    if let Some(ref n) = app.notes {
        println!("Notes:       {}", n);
    }
    if !app.config_paths.is_empty() {
        println!("Config paths:");
        for cp in &app.config_paths {
            println!("  {} -> {}", cp.label, cp.path);
        }
    }
    println!("Created:     {}", app.created_at.format("%Y-%m-%d %H:%M:%S"));
    println!("Updated:     {}", app.updated_at.format("%Y-%m-%d %H:%M:%S"));
    Ok(())
}

fn cmd_app_create(
    storage: &Storage,
    name: &str,
    description: Option<&str>,
    executable: Option<&str>,
    tags: Option<Vec<String>>,
    status: Option<&str>,
    homepage: Option<&str>,
    launch_args: Option<&str>,
    color: Option<&str>,
    config_path: Option<Vec<String>>,
    version: Option<&str>,
    toolbox_url: Option<&str>,
    notes: Option<&str>,
    json: bool,
) -> anyhow::Result<()> {
    let mut app = CoreApp::new(name.to_string());
    app.description = create_text(description);
    app.executable_path = create_text(executable);
    if let Some(tags) = tags {
        app.tags = clean_list(&tags);
    }
    app.status = create_text(status);
    app.homepage = create_text(homepage);
    app.launch_args = create_text(launch_args);
    app.color = create_text(color);
    if let Some(entries) = config_path {
        app.config_paths = parse_config_paths(&entries);
    }
    app.version = create_text(version);
    app.toolbox_url = create_text(toolbox_url);
    app.notes = create_text(notes);

    let created = storage.create_app(app).map_err(CortxError::from)?;

    if json {
        println!("{}", serde_json::to_string_pretty(&created)?);
    } else {
        println!("App '{}' created (ID: {}).", created.name, created.id);
    }
    Ok(())
}

fn cmd_app_update(
    storage: &Storage,
    name_or_id: &str,
    name: Option<String>,
    description: Option<String>,
    executable: Option<String>,
    tags: Option<Vec<String>>,
    status: Option<String>,
    homepage: Option<String>,
    config_path: Option<Vec<String>>,
    launch_args: Option<String>,
    color: Option<String>,
    version: Option<String>,
    toolbox_url: Option<String>,
    notes: Option<String>,
    favorite: Option<bool>,
    json: bool,
) -> anyhow::Result<()> {
    let apps = storage.get_all_apps();
    let existing = resolve_by_name_or_id(&apps, name_or_id, "app", |a| &a.id, |a| &a.name)?;
    let id = existing.id.clone();

    let parsed_configs = config_path.map(|entries| parse_config_paths(&entries));
    let updated = storage.update_app(&id, |a| {
        if let Some(ref n) = name { a.name = n.clone(); }
        patch_text(&mut a.description, &description);
        patch_text(&mut a.executable_path, &executable);
        if let Some(ref t) = tags { a.tags = clean_list(t); }
        patch_text(&mut a.status, &status);
        patch_text(&mut a.homepage, &homepage);
        if let Some(ref cp) = parsed_configs { a.config_paths = cp.clone(); }
        patch_text(&mut a.launch_args, &launch_args);
        patch_text(&mut a.color, &color);
        patch_text(&mut a.version, &version);
        patch_text(&mut a.toolbox_url, &toolbox_url);
        patch_text(&mut a.notes, &notes);
        if let Some(f) = favorite { a.favorite = f; }
    }).map_err(CortxError::from)?;

    if json {
        println!("{}", serde_json::to_string_pretty(&updated)?);
    } else {
        println!("App '{}' updated.", updated.name);
    }
    Ok(())
}

fn cmd_app_delete(storage: &Storage, name_or_id: &str, yes: bool) -> anyhow::Result<()> {
    let apps = storage.get_all_apps();
    let app = resolve_by_name_or_id(&apps, name_or_id, "app", |a| &a.id, |a| &a.name)?;

    if !confirm_delete("app", &app.name, yes) {
        println!("Cancelled.");
        return Ok(());
    }

    storage.delete_app(&app.id).map_err(CortxError::from)?;
    println!("App '{}' deleted.", app.name);
    Ok(())
}

/// Launch an app by name (case-insensitive partial match)
fn cmd_app_launch(storage: &Storage, name: &str) -> anyhow::Result<()> {
    let apps = storage.get_all_apps();
    let name_lower = name.to_lowercase();

    // Try exact match first, then partial
    let app = apps
        .iter()
        .find(|a| a.name.to_lowercase() == name_lower)
        .or_else(|| apps.iter().find(|a| a.name.to_lowercase().contains(&name_lower)))
        .ok_or_else(|| CortxError::not_found("app", name))?;

    let exe = app.executable_path.as_deref()
        .ok_or_else(|| CortxError::invalid_argument(format!(
            "App '{}' has no executable path set", app.name
        )))?;

    println!("Launching: {} ({})", app.name, exe);

    let extra_args: Vec<String> = app
        .launch_args
        .as_deref()
        .map(cortx_core::command_builder::split_args)
        .unwrap_or_default();

    #[cfg(target_os = "windows")]
    {
        let mut cmd = std::process::Command::new("cmd");
        cmd.args(["/C", "start", "", exe]);
        for arg in &extra_args {
            cmd.arg(arg);
        }
        cmd.spawn()
            .map_err(|e| anyhow::anyhow!("Failed to launch '{}': {}", app.name, e))?;
    }

    #[cfg(target_os = "macos")]
    {
        if exe.ends_with(".app") || exe.contains(".app/") {
            let mut cmd = std::process::Command::new("open");
            cmd.args(["-n", "-a", exe]);
            if !extra_args.is_empty() {
                cmd.arg("--args");
                for arg in &extra_args {
                    cmd.arg(arg);
                }
            }
            cmd.spawn()
                .map_err(|e| anyhow::anyhow!("Failed to launch '{}': {}", app.name, e))?;
        } else {
            let mut cmd = std::process::Command::new(exe);
            for arg in &extra_args {
                cmd.arg(arg);
            }
            cmd.spawn()
                .map_err(|e| anyhow::anyhow!("Failed to launch '{}': {}", app.name, e))?;
        }
    }

    #[cfg(target_os = "linux")]
    {
        let mut cmd = std::process::Command::new(exe);
        for arg in &extra_args {
            cmd.arg(arg);
        }
        cmd.spawn()
            .map_err(|e| anyhow::anyhow!("Failed to launch '{}': {}", app.name, e))?;
    }

    Ok(())
}

// ============================================================================
// Tag commands
// ============================================================================

fn cmd_tag_list(storage: &Storage, json: bool) -> anyhow::Result<()> {
    let defs = storage.get_all_tag_definitions();

    if json {
        println!("{}", serde_json::to_string_pretty(&defs)?);
        return Ok(());
    }

    if defs.is_empty() {
        println!("No tag definitions.");
        return Ok(());
    }

    let mut sorted = defs.clone();
    sorted.sort_by(|a, b| {
        let ao = a.order.unwrap_or(u32::MAX);
        let bo = b.order.unwrap_or(u32::MAX);
        ao.cmp(&bo).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });

    println!("{:<25} {:<12} {}", "NAME", "COLOR", "ORDER");
    println!("{}", "-".repeat(45));

    for d in &sorted {
        let color = d.color.as_deref().unwrap_or("-");
        let order = d.order.map(|o| o.to_string()).unwrap_or_else(|| "-".to_string());
        let name_display = colorize_tags(&[d.name.clone()], &sorted);
        let name_visible = d.name.len();
        let name_pad = if name_visible < 25 { 25 - name_visible } else { 1 };
        println!("{}{:name_pad$} {:<12} {}", name_display, "", color, order, name_pad = name_pad);
    }
    println!("\n{} tag(s)", sorted.len());
    Ok(())
}

fn cmd_tag_create(storage: &Storage, name: &str, color: Option<&str>, order: Option<u32>, json: bool) -> anyhow::Result<()> {
    let def = TagDefinition {
        name: name.to_string(),
        color: color.map(|s| s.to_string()),
        order,
    };

    let created = storage.create_tag_definition(def).map_err(CortxError::from)?;

    if json {
        println!("{}", serde_json::to_string_pretty(&created)?);
    } else {
        println!("Tag '{}' created.", created.name);
    }
    Ok(())
}

fn cmd_tag_update(storage: &Storage, name: &str, new_name: Option<String>, color: Option<String>, order: Option<Clearable<u32>>, json: bool) -> anyhow::Result<()> {
    let updated = storage.update_tag_definition(name, |d| {
        if let Some(ref n) = new_name { d.name = n.clone(); }
        patch_text(&mut d.color, &color);
        if let Some(o) = order { d.order = o; }
    }).map_err(CortxError::from)?;

    if json {
        println!("{}", serde_json::to_string_pretty(&updated)?);
    } else {
        println!("Tag '{}' updated.", updated.name);
    }
    Ok(())
}

fn cmd_tag_delete(storage: &Storage, name: &str, yes: bool) -> anyhow::Result<()> {
    if !confirm_delete("tag", name, yes) {
        println!("Cancelled.");
        return Ok(());
    }

    storage.delete_tag_definition(name).map_err(CortxError::from)?;
    println!("Tag '{}' deleted.", name);
    Ok(())
}

// ============================================================================
// Status commands
// ============================================================================

fn cmd_status_list(storage: &Storage, json: bool) -> anyhow::Result<()> {
    let defs = storage.get_all_status_definitions();

    if json {
        println!("{}", serde_json::to_string_pretty(&defs)?);
        return Ok(());
    }

    if defs.is_empty() {
        println!("No status definitions.");
        return Ok(());
    }

    let mut sorted = defs.clone();
    sorted.sort_by(|a, b| {
        let ao = a.order.unwrap_or(u32::MAX);
        let bo = b.order.unwrap_or(u32::MAX);
        ao.cmp(&bo).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });

    println!("{:<25} {:<12} {}", "NAME", "COLOR", "ORDER");
    println!("{}", "-".repeat(45));

    for d in &sorted {
        let color = d.color.as_deref().unwrap_or("-");
        let order = d.order.map(|o| o.to_string()).unwrap_or_else(|| "-".to_string());
        // Colorize status name with its own color (only when color is enabled)
        let name_display = if let (true, Some(hex)) = (should_colorize(), d.color.as_deref()) {
            let hex = hex.trim_start_matches('#');
            if hex.len() == 6 {
                if let (Ok(r), Ok(g), Ok(b)) = (
                    u8::from_str_radix(&hex[0..2], 16),
                    u8::from_str_radix(&hex[2..4], 16),
                    u8::from_str_radix(&hex[4..6], 16),
                ) {
                    format!("\x1b[38;2;{};{};{}m{}\x1b[0m", r, g, b, d.name)
                } else {
                    d.name.clone()
                }
            } else {
                d.name.clone()
            }
        } else {
            d.name.clone()
        };
        let name_visible = d.name.len();
        let name_pad = if name_visible < 25 { 25 - name_visible } else { 1 };
        println!("{}{:name_pad$} {:<12} {}", name_display, "", color, order, name_pad = name_pad);
    }
    println!("\n{} status(es)", sorted.len());
    Ok(())
}

fn cmd_status_create(storage: &Storage, name: &str, color: Option<&str>, order: Option<u32>, json: bool) -> anyhow::Result<()> {
    let def = StatusDefinition {
        name: name.to_string(),
        color: color.map(|s| s.to_string()),
        order,
    };

    let created = storage.create_status_definition(def).map_err(CortxError::from)?;

    if json {
        println!("{}", serde_json::to_string_pretty(&created)?);
    } else {
        println!("Status '{}' created.", created.name);
    }
    Ok(())
}

fn cmd_status_update(storage: &Storage, name: &str, new_name: Option<String>, color: Option<String>, order: Option<Clearable<u32>>, json: bool) -> anyhow::Result<()> {
    let updated = storage.update_status_definition(name, |d| {
        if let Some(ref n) = new_name { d.name = n.clone(); }
        patch_text(&mut d.color, &color);
        if let Some(o) = order { d.order = o; }
    }).map_err(CortxError::from)?;

    if json {
        println!("{}", serde_json::to_string_pretty(&updated)?);
    } else {
        println!("Status '{}' updated.", updated.name);
    }
    Ok(())
}

fn cmd_status_delete(storage: &Storage, name: &str, yes: bool) -> anyhow::Result<()> {
    if !confirm_delete("status", name, yes) {
        println!("Cancelled.");
        return Ok(());
    }

    storage.delete_status_definition(name).map_err(CortxError::from)?;
    println!("Status '{}' deleted.", name);
    Ok(())
}

// ============================================================================
// Settings commands
// ============================================================================

fn cmd_settings_get(storage: &Storage, json: bool) -> anyhow::Result<()> {
    let settings = storage.get_settings();

    if json {
        println!("{}", serde_json::to_string_pretty(&settings)?);
        return Ok(());
    }

    println!("terminal.preset:       {:?}", settings.terminal.preset);
    println!("terminal.customPath:   {}", if settings.terminal.custom_path.is_empty() { "-" } else { &settings.terminal.custom_path });
    println!("appearance.theme:      {:?}", settings.appearance.theme);
    println!("toolboxBaseUrl:        {}",if settings.toolbox_base_url.is_empty() { "-" } else { &settings.toolbox_base_url });
    println!("backupRepoPath:        {}", settings.backup_repo_path.as_deref().unwrap_or("-"));
    Ok(())
}

fn cmd_settings_set(storage: &Storage, key: &str, value: &str) -> anyhow::Result<()> {
    let mut settings = storage.get_settings();

    match key {
        "terminal.preset" => {
            let preset = match value.to_lowercase().as_str() {
                "windowsterminal" | "windows-terminal" | "wt" => cortx_core::models::TerminalPreset::WindowsTerminal,
                "powershell" | "pwsh" => cortx_core::models::TerminalPreset::PowerShell,
                "cmd" => cortx_core::models::TerminalPreset::Cmd,
                "warp" => cortx_core::models::TerminalPreset::Warp,
                "macterminal" | "mac-terminal" => cortx_core::models::TerminalPreset::MacTerminal,
                "iterm2" | "iterm" => cortx_core::models::TerminalPreset::ITerm2,
                "custom" => cortx_core::models::TerminalPreset::Custom,
                _ => return Err(anyhow::anyhow!("Unknown terminal preset '{}'. Options: windowsterminal, powershell, cmd, warp, macterminal, iterm2, custom", value)),
            };
            settings.terminal.preset = preset;
        }
        "toolboxBaseUrl" | "toolbox_base_url" => {
            settings.toolbox_base_url = value.to_string();
        }
        "backupRepoPath" | "backup_repo_path" => {
            settings.backup_repo_path = create_text(Some(value));
        }
        "appearance.theme" => {
            let theme = match value.to_lowercase().as_str() {
                "light" => cortx_core::models::Theme::Light,
                "dark" => cortx_core::models::Theme::Dark,
                "system" => cortx_core::models::Theme::System,
                _ => return Err(anyhow::anyhow!("Unknown theme '{}'. Options: light, dark, system", value)),
            };
            settings.appearance.theme = theme;
        }
        // Every other key: a dotted path into the settings JSON, so the CLI can
        // change anything the app's Settings screen and the MCP server can.
        _ => {
            settings = set_settings_path(&settings, key, value)?;
        }
    }

    storage.update_settings(settings).map_err(CortxError::from)?;
    println!("Setting '{}' updated to '{}'.", key, value);
    Ok(())
}

/// `snake_case` → `camelCase`, so `terminal.font_size` works like `terminal.fontSize`.
fn snake_to_camel(segment: &str) -> String {
    let mut out = String::with_capacity(segment.len());
    let mut upper = false;
    for c in segment.chars() {
        if c == '_' {
            upper = true;
        } else if upper {
            out.extend(c.to_uppercase());
            upper = false;
        } else {
            out.push(c);
        }
    }
    out
}

/// Set `key` (a dotted camelCase path, e.g. `terminal.fontSize`) to `value` in
/// a copy of `settings`. The value is read as JSON when that gives a valid
/// setting (`true`, `14`, `["-l"]`, `null`), else as a plain string; `""`
/// clears an optional setting. Fails on an unknown key or an invalid value,
/// instead of letting serde drop it silently.
fn set_settings_path(settings: &AppSettings, key: &str, value: &str) -> anyhow::Result<AppSettings> {
    use serde_json::Value;

    let segments: Vec<String> = key.split('.').map(snake_to_camel).collect();
    if segments.iter().any(|s| s.is_empty()) {
        return Err(CortxError::invalid_argument(format!("Invalid setting key '{}'.", key)).into());
    }
    let base = serde_json::to_value(settings)?;

    let mut candidates: Vec<Value> = Vec::new();
    if value.trim().is_empty() {
        candidates.push(Value::Null);
    } else if let Ok(v) = serde_json::from_str::<Value>(value) {
        candidates.push(v);
    }
    candidates.push(Value::String(value.to_string()));

    let lookup = |root: &Value| -> Option<Value> {
        let mut cur = root;
        for seg in &segments {
            cur = cur.as_object()?.get(seg)?;
        }
        Some(cur.clone())
    };
    // The value read back after a round trip must be the one we wrote,
    // otherwise the key does not exist (serde ignored it) or was coerced.
    let same = |wanted: &Value, got: Option<&Value>| -> bool {
        match (wanted, got) {
            (Value::Null, None) | (Value::Null, Some(Value::Null)) => true,
            (Value::Number(a), Some(Value::Number(b))) => {
                let (a, b) = (a.as_f64().unwrap_or(f64::NAN), b.as_f64().unwrap_or(f64::NAN));
                (a - b).abs() <= 1e-4 * a.abs().max(1.0)
            }
            (Value::String(a), Some(Value::String(b))) => a.eq_ignore_ascii_case(b),
            (Value::Object(_) | Value::Array(_), Some(got)) => !got.is_null(),
            (a, Some(b)) => a == b,
            _ => false,
        }
    };

    for candidate in candidates {
        let mut doc = base.clone();
        let Some((leaf, parents)) = segments.split_last() else { break };
        let parent_ptr: String = parents
            .iter()
            .map(|s| format!("/{}", s.replace('~', "~0").replace('/', "~1")))
            .collect();
        // The parent must be an existing section; only the leaf may be new
        // (optional settings are omitted from the JSON while unset).
        let Some(obj) = doc.pointer_mut(&parent_ptr).and_then(|v| v.as_object_mut()) else { break };
        obj.insert(leaf.clone(), candidate.clone());

        let Ok(parsed) = serde_json::from_value::<AppSettings>(doc) else { continue };
        let round = serde_json::to_value(&parsed)?;
        if same(&candidate, lookup(&round).as_ref()) {
            return Ok(parsed);
        }
    }

    Err(CortxError::invalid_argument(format!(
        "Cannot set '{}' to '{}': unknown setting key or invalid value. \
         Run `cortx settings get --json` to see every key and its current value.",
        key, value
    ))
    .into())
}

// ============================================================================
// Data commands: export, import, backup
// ============================================================================

fn cmd_export(storage: &Storage, file: Option<&str>) -> anyhow::Result<()> {
    let json = storage.export_scripts_config().map_err(CortxError::from)?;

    match file {
        Some(path) => {
            std::fs::write(path, &json)?;
            println!("Exported to '{}'.", path);
        }
        None => {
            print!("{}", json);
        }
    }
    Ok(())
}

fn cmd_import(storage: &Storage, file: &str, all: bool) -> anyhow::Result<()> {
    let content = std::fs::read_to_string(file)
        .map_err(|e| anyhow::anyhow!("Failed to read '{}': {}", file, e))?;

    // Preview
    let summary = Storage::preview_import(&content).map_err(CortxError::from)?;
    println!("Import preview (v{}, exported {}):", summary.version, summary.exported_at.format("%Y-%m-%d %H:%M:%S"));
    println!("  Projects:           {}", summary.projects_count);
    println!("  Scripts:            {}", summary.scripts_count);
    println!("  Tools:              {}", summary.tools_count);
    println!("  Apps:               {}", summary.apps_count);
    println!("  Aliases:            {}", summary.aliases_count);
    println!("  Tag definitions:    {}", summary.tag_definitions_count);
    println!("  Status definitions: {}", summary.status_definitions_count);
    println!("  Settings:           {}", if summary.has_settings { "yes" } else { "no" });

    let options = if all {
        ImportOptions::default()
    } else {
        // Ask for confirmation
        eprint!("\nImport all categories? [y/N] ");
        let mut input = String::new();
        io::stdin().read_line(&mut input)?;
        if !matches!(input.trim().to_lowercase().as_str(), "y" | "yes") {
            println!("Cancelled.");
            return Ok(());
        }
        ImportOptions::default()
    };

    let result = storage.import_scripts_config(&content, &options).map_err(CortxError::from)?;
    println!("\nImport results:");
    println!("  Projects added:           {}", result.projects_added);
    println!("  Scripts added:            {}", result.scripts_added);
    println!("  Tools added:              {}", result.tools_added);
    println!("  Apps added:               {}", result.apps_added);
    println!("  Aliases added:            {}", result.aliases_added);
    println!("  Tag definitions added:    {}", result.tag_definitions_added);
    println!("  Status definitions added: {}", result.status_definitions_added);
    println!("  Settings imported:        {}", result.settings_imported);
    println!("  Skipped (duplicates):     {}", result.skipped);
    Ok(())
}

fn cmd_backup(storage: &Storage) -> anyhow::Result<()> {
    let result = storage.backup_to_git().map_err(CortxError::from)?;
    println!("{}", result);
    Ok(())
}

/// `cortx voice models …`: the local voice catalog (`cortx_core::voice`).
fn cmd_voice(storage: &Storage, action: VoiceAction, json: bool) -> anyhow::Result<()> {
    use cortx_core::voice;
    let VoiceAction::Models { action } = action;
    let app_dir = storage.app_dir();
    let root = voice::voice_root();
    let mb = |b: u64| format!("{:.0} MB", b as f64 / 1_048_576.0);
    match action {
        VoiceModelsAction::Path => {
            if json {
                println!(
                    "{}",
                    serde_json::json!({ "catalog": voice::user_catalog_path(app_dir), "models": voice::models_dir(&root), "runtime": root.join("runtime") })
                );
            } else {
                println!("catalog: {}", voice::user_catalog_path(app_dir).display());
                println!("models:  {}", voice::models_dir(&root).display());
                println!("runtime: {}", root.join("runtime").display());
            }
        }
        VoiceModelsAction::List => {
            let (models, _components, warnings) = voice::load_catalog(app_dir);
            let settings = storage.get_settings();
            // The realtime and the offline model in use (the older single setting too).
            let t = &settings.terminal;
            let in_use: Vec<String> = [&t.voice_realtime_model, &t.voice_offline_model, &t.voice_local_model]
                .into_iter()
                .flatten()
                .cloned()
                .collect();
            let rows: Vec<serde_json::Value> = models
                .iter()
                .map(|(m, source)| {
                    let dir = voice::files_dir(&root, m);
                    let installed = voice::files_present(&dir, &m.files);
                    serde_json::json!({
                        "id": m.id, "name": m.name, "engine": m.engine, "source": source,
                        "installed": installed, "inUse": in_use.contains(&m.id), "realtime": voice::model_serves(m, true), "offline": voice::model_serves(m, false),
                        "downloadSize": voice::download_size(&m.files), "ramMb": m.ram_mb,
                        "supported": voice::engine_supported(&m.engine),
                    })
                })
                .collect();
            if json {
                println!("{}", serde_json::json!({ "models": rows, "warnings": warnings }));
                return Ok(());
            }
            for (m, source) in &models {
                let dir = voice::files_dir(&root, m);
                let state = if voice::files_present(&dir, &m.files) { "installed" } else { "-" };
                let size = voice::download_size(&m.files).map(mb).unwrap_or_else(|| "?".into());
                let ram = m.ram_mb.map(|r| format!("{r} MB RAM")).unwrap_or_default();
                let mark = if in_use.contains(&m.id) { "*" } else { " " };
                let from = match source {
                    voice::CatalogSource::Builtin => "",
                    voice::CatalogSource::User => " (yours)",
                    voice::CatalogSource::Override => " (yours, over the built-in one)",
                };
                println!("{mark} {:<28} {:<9} {:<10} {:>9}  {:<14} {}{from}", m.id, m.engine, state, size, ram, m.name);
            }
            for w in warnings {
                eprintln!("warning: {w}");
            }
        }
        VoiceModelsAction::Add { file } => {
            let text = if file == "-" {
                let mut s = String::new();
                std::io::Read::read_to_string(&mut std::io::stdin(), &mut s)?;
                s
            } else {
                std::fs::read_to_string(&file)?
            };
            let ids = voice::add_to_user_catalog(app_dir, &text).map_err(|e| anyhow::anyhow!(e))?;
            if json {
                println!("{}", serde_json::json!({ "added": ids }));
            } else {
                println!("Added to your catalog: {}", ids.join(", "));
            }
        }
        VoiceModelsAction::Remove { id, catalog } => {
            let files = voice::remove_model_files(&root, &id)?;
            let entry = catalog && voice::remove_from_user_catalog(app_dir, &id).map_err(|e| anyhow::anyhow!(e))?;
            if json {
                println!("{}", serde_json::json!({ "filesRemoved": files, "catalogEntryRemoved": entry }));
            } else {
                println!(
                    "{}{}",
                    if files { "Files deleted." } else { "No files were downloaded." },
                    if catalog { if entry { " Taken out of your catalog." } else { " Not in your catalog." } } else { "" }
                );
            }
        }
    }
    Ok(())
}

/// `cortx theme …`: the terminal themes, through the same store as the app.
fn cmd_theme(storage: &Storage, action: ThemeAction, json: bool) -> anyhow::Result<()> {
    let store = cortx_core::terminal::ThemeStore::new(&storage.terminal_dir());
    match action {
        ThemeAction::Path => {
            println!("{}", store.dir().display());
        }
        ThemeAction::List => {
            let settings = storage.get_settings();
            let dark = settings.terminal.theme_dark.clone().unwrap_or_default();
            let light = settings.terminal.theme_light.clone().unwrap_or_default();
            let themes = store.list();
            if json {
                println!("{}", serde_json::to_string_pretty(&themes)?);
                return Ok(());
            }
            for t in &themes {
                let mut used = Vec::new();
                if t.key == dark {
                    used.push("dark mode");
                }
                if t.key == light {
                    used.push("light mode");
                }
                let side = if matches!(t.details, cortx_core::terminal::themes::ThemeDetails::Lighter) { "light" } else { "dark" };
                let source = format!("{:?}", t.source).to_lowercase();
                println!(
                    "{:<28} {:<28} {:<5} {:<8}{}",
                    t.key,
                    t.name,
                    side,
                    source,
                    if used.is_empty() { String::new() } else { format!(" ← {}", used.join(", ")) }
                );
            }
        }
        ThemeAction::Get { key } => {
            let theme = store.get(&key).ok_or_else(|| anyhow::anyhow!("No theme '{}'. `cortx theme list` shows them.", key))?;
            if json {
                println!("{}", serde_json::to_string_pretty(&theme)?);
            } else {
                print!("{}", theme.to_yaml().map_err(|e| anyhow::anyhow!(e))?);
            }
        }
        ThemeAction::Set { key, mode } => {
            if store.get(&key).is_none() {
                anyhow::bail!("No theme '{}'. `cortx theme list` shows them.", key);
            }
            let mut settings = storage.get_settings();
            match mode.to_lowercase().as_str() {
                "dark" => settings.terminal.theme_dark = Some(key.clone()),
                "light" => settings.terminal.theme_light = Some(key.clone()),
                "both" => {
                    settings.terminal.theme_dark = Some(key.clone());
                    settings.terminal.theme_light = Some(key.clone());
                }
                other => anyhow::bail!("--mode must be dark, light or both, not '{}'", other),
            }
            storage.update_settings(settings)?;
            println!("Theme '{}' set for {} mode{}.", key, mode, if mode == "both" { "s" } else { "" });
        }
        ThemeAction::Import { path } => {
            if path.is_dir() {
                let report = store.import_folder(&path).map_err(|e| anyhow::anyhow!(e))?;
                if json {
                    println!("{}", serde_json::to_string_pretty(&report)?);
                } else {
                    println!("Imported {} theme(s), skipped {}: {}", report.imported, report.skipped, report.keys.join(", "));
                }
            } else {
                let theme = store.import_file(&path).map_err(|e| anyhow::anyhow!(e))?;
                println!("Imported '{}' as {}.", theme.name, theme.key);
            }
        }
    }
    Ok(())
}

/// Print full CLI documentation — intended to be read by AI agents first
fn cmd_docs(guide: bool) -> anyhow::Result<()> {
    if guide {
        // The app's Info > Guide, the one source of truth for the app itself.
        print!("{}", include_str!("../../../src/content/guide.md"));
        return Ok(());
    }
    print!("{}", include_str!("docs.md"));
    Ok(())
}

/// Locate the sibling `cortx-mcp` binary and exec it on stdio.
///
/// The MCP server is shipped as a separate binary; we look for it in the
/// same directory as the running `cortx` binary so this works across all
/// install methods (cargo install, package manager, downloaded release)
/// without the user knowing the install path.
fn cmd_mcp_serve() -> anyhow::Result<()> {
    let current = std::env::current_exe().map_err(|e| {
        CortxError::internal(format!("Failed to locate the cortx binary: {}", e))
    })?;
    let dir = current.parent().ok_or_else(|| {
        CortxError::internal("Failed to resolve the cortx binary's directory")
    })?;

    let candidates: Vec<std::path::PathBuf> = if cfg!(windows) {
        vec![dir.join("cortx-mcp.exe"), dir.join("cortx-mcp")]
    } else {
        vec![dir.join("cortx-mcp")]
    };
    let mcp_path = candidates
        .iter()
        .find(|p| p.exists())
        .ok_or_else(|| {
            CortxError::internal(format!(
                "cortx-mcp binary not found next to cortx (looked in {}). \
                 Install both binaries together — they ship in the same release.",
                dir.display()
            ))
        })?;

    // stdio is inherited so the MCP client on the other side of stdin/stdout
    // talks straight to cortx-mcp.
    let status = std::process::Command::new(mcp_path)
        .status()
        .map_err(|e| CortxError::internal(format!("Failed to launch cortx-mcp: {}", e)))?;

    std::process::exit(status.code().unwrap_or(1));
}

// ============================================================================
// Colorize tags (unchanged)
// ============================================================================

/// Colorize a list of tags using ANSI truecolor from tag definitions.
/// Falls back to plain text when color is disabled (see [`should_colorize`]).
fn colorize_tags(tags: &[String], tag_defs: &[TagDefinition]) -> String {
    if !should_colorize() {
        return tags.join(", ");
    }
    tags.iter()
        .map(|tag| {
            let def = tag_defs.iter().find(|d| d.name.eq_ignore_ascii_case(tag));
            if let Some(hex) = def.and_then(|d| d.color.as_deref()) {
                let hex = hex.trim_start_matches('#');
                if hex.len() == 6 {
                    if let (Ok(r), Ok(g), Ok(b)) = (
                        u8::from_str_radix(&hex[0..2], 16),
                        u8::from_str_radix(&hex[2..4], 16),
                        u8::from_str_radix(&hex[4..6], 16),
                    ) {
                        return format!("\x1b[38;2;{};{};{}m{}\x1b[0m", r, g, b, tag);
                    }
                }
            }
            tag.clone()
        })
        .collect::<Vec<_>>()
        .join(", ")
}

// ============================================================================
// Run script (unchanged)
// ============================================================================

// ----- Global script process control --------------------------------------

/// Look up a global script by case-insensitive name.
fn resolve_global_script(storage: &Storage, name: &str) -> anyhow::Result<GlobalScript> {
    let scripts = storage.get_all_global_scripts();
    if let Some(s) = scripts.iter().find(|s| s.name.eq_ignore_ascii_case(name) || s.id == name) {
        return Ok(s.clone());
    }

    // Build suggestions: nearest script names + cross-domain alias hit
    // (the classic "I typed `cortx run gs` but `gs` is an alias" trap).
    let names: Vec<&str> = scripts.iter().map(|s| s.name.as_str()).collect();
    let mut suggestions = cli_error::suggest_names(name, &names, 3);
    if storage.get_alias_by_name(name).is_some() {
        suggestions.insert(0, format!("alias '{}' (run `cortx alias get {}`)", name, name));
    }

    Err(anyhow::Error::from(
        CortxError::not_found("global_script", name).with_suggestions(suggestions),
    ))
}

/// What `cortx run` was asked (see `Command::Run`).
#[derive(Default)]
struct RunRequest {
    name: String,
    args: Vec<String>,
    preset: Option<String>,
    params: Vec<String>,
    off: Vec<String>,
    last: bool,
    here: bool,
    dir: Option<String>,
}

/// The run `cortx run` makes: the choices (`run_prep`), from the request.
fn cli_run_choices(storage: &Storage, script: &GlobalScript, req: &RunRequest) -> anyhow::Result<cortx_core::run_prep::RunChoices> {
    use cortx_core::run_prep::{self, WorkingDirChoice};
    let mut c = if req.last { run_prep::starting_choices(storage.app_dir(), script) } else { run_prep::fresh_choices(script) };
    if let Some(p) = req.preset.as_deref() {
        let preset = run_prep::find_preset(script, p).ok_or_else(|| {
            let names: Vec<&str> = script.parameter_presets.iter().map(|x| x.name.as_str()).collect();
            CortxError::not_found("preset", p).with_suggestions(cli_error::suggest_names(p, &names, 3))
        })?;
        let mut d = run_prep::default_choices(script);
        run_prep::apply_preset(script, &mut d, preset);
        d.working_dir = c.working_dir.clone();
        c = d;
    }
    for kv in &req.params {
        let (k, v) = kv.split_once('=').map(|(k, v)| (k.trim(), v.to_string())).unwrap_or((kv.trim(), String::new()));
        let p = script.parameters.iter().find(|p| p.name.eq_ignore_ascii_case(k)).ok_or_else(|| {
            let names: Vec<&str> = script.parameters.iter().map(|x| x.name.as_str()).collect();
            CortxError::not_found("parameter", k).with_suggestions(cli_error::suggest_names(k, &names, 3))
        })?;
        let v = if p.param_type == cortx_core::models::ScriptParamType::Bool && !kv.contains('=') { "true".to_string() } else { v };
        c.values.insert(p.name.clone(), v);
        c.enabled.insert(p.name.clone(), true);
    }
    for k in &req.off {
        if let Some(p) = script.parameters.iter().find(|p| p.name.eq_ignore_ascii_case(k)) {
            c.enabled.insert(p.name.clone(), false);
        }
    }
    if !req.args.is_empty() {
        c.extra_args = req
            .args
            .iter()
            .map(|a| if a.is_empty() || a.contains(|ch: char| ch.is_whitespace() || ch == '"' || ch == '\'') { format!("\"{}\"", a.replace('\\', "\\\\").replace('"', "\\\"")) } else { a.clone() })
            .collect::<Vec<_>>()
            .join(" ");
    }
    if let Some(d) = &req.dir {
        let abs = std::fs::canonicalize(d).map(|p| p.to_string_lossy().into_owned()).unwrap_or_else(|_| d.clone());
        c.working_dir = WorkingDirChoice::Path { path: abs };
    } else if req.here {
        c.working_dir = WorkingDirChoice::Here;
    } else if !req.last {
        c.working_dir = WorkingDirChoice::Script;
    }
    Ok(c)
}

/// `cortx run --dry-run`: what it would run, and where.
fn cmd_run_dry(storage: &Storage, req: &RunRequest, json: bool) -> anyhow::Result<()> {
    let script = resolve_global_script(storage, &req.name)?;
    let choices = cli_run_choices(storage, &script, req)?;
    let run = cortx_core::run_prep::prepare(&script, &choices, None).map_err(|e| CortxError::invalid_argument(e))?;
    if json {
        println!("{}", serde_json::to_string_pretty(&run)?);
    } else {
        println!("{}", run.display());
        println!("in {}", run.working_dir);
    }
    Ok(())
}

fn cmd_run_detached(storage: &Storage, req: &RunRequest, json: bool) -> anyhow::Result<()> {
    let script = resolve_global_script(storage, &req.name)?;
    let store = RuntimeStore::new(storage.app_dir())?;

    if let Some(existing) = store.get(&script.id) {
        if runtime_state::is_pid_alive(existing.pid) {
            return Err(
                CortxError::already_running("global_script", &script.name, existing.pid).into(),
            );
        }
        store.unregister(&script.id)?;
    }

    let choices = cli_run_choices(storage, &script, req)?;
    let run = cortx_core::run_prep::prepare(&script, &choices, None).map_err(|e| CortxError::invalid_argument(e))?;
    let log_path = store.log_path(&script.id);
    // Where this run's output starts in the log (the TUI and `cortx logs` show it).
    {
        use std::io::Write;
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(&log_path) {
            let _ = writeln!(f, "{}{}", cortx_core::process_manager::RUN_MARK, chrono::Local::now().format("%Y-%m-%d %H:%M:%S"));
        }
    }
    let pid = runtime_state::spawn_detached(&run.program, &run.args, &run.working_dir, script.env_vars.as_ref(), &log_path)
        .map_err(|e| anyhow::anyhow!("Failed to spawn global script: {}", e))?;
    let _ = cortx_core::run_prep::save_memory(storage.app_dir(), &script.id, &choices);

    let entry = RuntimeEntry {
        id: script.id.clone(),
        kind: EntityKind::GlobalScript,
        pid,
        display_name: script.name.clone(),
        command: run.display(),
        working_dir: run.working_dir.clone(),
        started_at: chrono::Utc::now(),
        project_id: None,
        project_name: None,
        mode: None,
        arg_preset: choices.preset_id.clone(),
    };
    store.register(&entry)?;

    if json {
        println!("{}", serde_json::to_string_pretty(&entry)?);
    } else {
        println!(
            "Started '{}' detached (PID {}) in {}. Logs: {}",
            script.name,
            pid,
            run.working_dir,
            log_path.display()
        );
    }
    Ok(())
}

fn cmd_global_script_stop(storage: &Storage, name: &str, json: bool) -> anyhow::Result<()> {
    let script = resolve_global_script(storage, name)?;
    let store = RuntimeStore::new(storage.app_dir())?;

    let entry = store
        .get(&script.id)
        .ok_or_else(|| CortxError::not_running("global_script", &script.name))?;

    if runtime_state::is_pid_alive(entry.pid) {
        runtime_state::kill_pid_tree(entry.pid)
            .map_err(|e| anyhow::anyhow!("Failed to stop: {}", e))?;
    }
    store.unregister(&script.id)?;

    if json {
        println!(
            "{}",
            serde_json::json!({
                "stopped": true,
                "script_id": script.id,
                "pid": entry.pid,
            })
        );
    } else {
        println!("Stopped '{}' (PID {}).", script.name, entry.pid);
    }
    Ok(())
}

fn cmd_global_script_logs(
    storage: &Storage,
    name: &str,
    tail: usize,
    follow: bool,
) -> anyhow::Result<()> {
    let script = resolve_global_script(storage, name)?;
    let store = RuntimeStore::new(storage.app_dir())?;
    let log_path = store.log_path(&script.id);
    if !log_path.exists() {
        return Err(anyhow::anyhow!(
            "No log file for '{}'. Run with `cortx run --detach {}` first.",
            script.name,
            script.name
        ));
    }
    print_log_tail(&log_path, tail)?;
    if follow {
        follow_log(&log_path)?;
    }
    Ok(())
}

/// Run a script directly by name
/// `cortx run` in the foreground: the script's output on stdout as it
/// comes, what you type passed to it (a line at a time), CortX's own lines
/// on stderr; cortx exits with the script's exit code.
fn cmd_run(storage: &Storage, process_manager: &ProcessManager, req: &RunRequest) -> anyhow::Result<()> {
    use cortx_core::models::{LogStream, ScriptStatus, ServiceStatus};
    use cortx_core::process_manager::ProcessEventEmitter;
    let script = resolve_global_script(storage, &req.name)?;
    let choices = cli_run_choices(storage, &script, req)?;
    let run = cortx_core::run_prep::prepare(&script, &choices, None).map_err(|e| CortxError::invalid_argument(e))?;

    enum Out {
        Line(String),
        Exit(Option<i32>),
    }
    struct Printer(mpsc::Sender<Out>);
    impl ProcessEventEmitter for Printer {
        fn emit_service_log(&self, _: &str, _: LogStream, _: String) {}
        fn emit_service_status(&self, _: &str, _: ServiceStatus, _: Option<u32>, _: Option<String>, _: Option<String>) {}
        fn emit_service_exit(&self, _: &str, _: Option<i32>) {}
        fn emit_script_log(&self, _: &str, _: LogStream, _: String) {}
        fn emit_script_status(&self, _: &str, _: ScriptStatus, _: Option<u32>) {}
        fn emit_script_exit(&self, _: &str, _: Option<i32>, _: bool) {}
        fn emit_global_script_log(&self, _: &str, _: LogStream, line: String) {
            let _ = self.0.send(Out::Line(line));
        }
        fn emit_global_script_status(&self, _: &str, _: ScriptStatus, _: Option<u32>) {}
        fn emit_global_script_exit(&self, _: &str, code: Option<i32>, _: bool) {
            let _ = self.0.send(Out::Exit(code));
        }
    }
    let (tx, rx) = mpsc::channel::<Out>();
    let emitter: Arc<dyn ProcessEventEmitter> = Arc::new(Printer(tx));

    eprintln!("{} {}", style::dim("$"), run.display());
    eprintln!("{} {}", style::dim("in"), style::dim(&run.working_dir));
    let _ = cortx_core::run_prep::save_memory(storage.app_dir(), &script.id, &choices);
    process_manager
        .run_global_script(emitter, script.id.clone(), run.working_dir.clone(), run.program, run.args, script.env_vars.clone(), RuntimeMeta::new(script.name.clone()))
        .map_err(|e| anyhow::anyhow!(e))?;

    // What you type goes to the script (it answers prompts).
    let tid2 = cortx_core::terminal::terminal_id(cortx_core::terminal::TerminalKind::GlobalScript, &script.id);
    let (in_tx, in_rx) = mpsc::channel::<Vec<u8>>();
    std::thread::spawn(move || {
        use std::io::BufRead;
        let stdin = std::io::stdin();
        for line in stdin.lock().lines() {
            let Ok(mut l) = line else { break };
            l.push('\r');
            if in_tx.send(l.into_bytes()).is_err() {
                break;
            }
        }
    });

    let code = loop {
        while let Ok(bytes) = in_rx.try_recv() {
            let _ = process_manager.write_terminal(&tid2, &bytes);
        }
        match rx.recv_timeout(std::time::Duration::from_millis(100)) {
            Ok(Out::Line(l)) => println!("{l}"),
            Ok(Out::Exit(code)) => {
                // What it printed last, before it ended.
                while let Ok(Out::Line(l)) = rx.try_recv() {
                    println!("{l}");
                }
                break code;
            }
            Err(mpsc::RecvTimeoutError::Timeout) => continue,
            Err(mpsc::RecvTimeoutError::Disconnected) => break None,
        }
    };
    process_manager.stop_all();
    match code {
        Some(0) => Ok(()),
        Some(c) => {
            eprintln!("{}", style::dim(&format!("exit code {c}")));
            std::process::exit(c)
        }
        None => {
            eprintln!("{}", style::dim("ended without an exit code"));
            std::process::exit(1)
        }
    }
}

// ============================================================================
// Shell init (unchanged)
// ============================================================================

fn cmd_init(storage: &Storage, shell_name: &str) -> anyhow::Result<()> {
    let shell = cortx_core::shell_init::Shell::from_str(shell_name)
        .ok_or_else(|| anyhow::anyhow!(
            "Unknown shell '{}'. Supported: powershell, pwsh, ps, bash, zsh, fish",
            shell_name,
        ))?;
    let aliases = storage.get_all_aliases();
    let tcfg = storage.get_settings().terminal;
    let script = cortx_core::shell_init::generate_init_script_ext(
        &shell,
        &aliases,
        cortx_core::shell_init::InitOptions {
            shell_integration: tcfg.shell_integration,
            disable_shell_predictions: tcfg.shell_integration && tcfg.inline_suggestions,
        },
    );
    print!("{}", script);
    Ok(())
}

// ============================================================================
// `cortx session` — the sessions open in the running app (the orchestrator's channel)
// ============================================================================

fn session_request(storage: &Storage, method: &str, params: serde_json::Value) -> anyhow::Result<serde_json::Value> {
    cortx_core::orchestrator::request(storage.app_dir(), method, params).map_err(|e| anyhow::anyhow!(e))
}

fn cmd_session(storage: &Storage, action: SessionAction, json: bool) -> anyhow::Result<()> {
    use serde_json::json as j;
    let prompt = |words: Vec<String>| -> anyhow::Result<String> {
        if words.len() == 1 && words[0] == "-" {
            return Ok(std::io::read_to_string(std::io::stdin())?);
        }
        Ok(words.join(" "))
    };
    let (method, params) = match action {
        SessionAction::List { project } => ("sessions.list", j!({ "project": project })),
        SessionAction::Read { session, messages } => ("sessions.read", j!({ "session": session, "messages": messages })),
        SessionAction::Send { session, text } => ("sessions.send", j!({ "session": session, "text": prompt(text)? })),
        SessionAction::Open { project, dir, agent, mode, title, text } => {
            // The app is somewhere else: it needs the whole path.
            let dir = dir.map(std::path::absolute).transpose()?;
            ("sessions.open", j!({ "project": project, "folder": dir, "agent": agent, "mode": mode, "title": title, "text": prompt(text)? }))
        }
        SessionAction::Interrupt { session } => ("sessions.interrupt", j!({ "session": session })),
        SessionAction::Rename { session, title } => ("sessions.rename", j!({ "session": session, "title": title })),
        SessionAction::Voice { session } => ("voice.hold", j!({ "session": session })),
        SessionAction::Show { session } => ("sessions.show", j!({ "session": session })),
    };
    let answer = session_request(storage, method, params)?;
    if json {
        println!("{}", serde_json::to_string_pretty(&answer)?);
        return Ok(());
    }
    match method {
        "sessions.list" => {
            let groups: Vec<cortx_core::orchestrator::ProjectSessions> = serde_json::from_value(answer)?;
            let mut any = false;
            for g in groups.iter().filter(|g| !g.sessions.is_empty()) {
                any = true;
                println!("{}", g.project);
                for s in &g.sessions {
                    let marks = [(s.main, " (main)"), (s.orchestrator, " (orchestrator)")].iter().filter(|m| m.0).map(|m| m.1).collect::<String>();
                    println!("  {:<8} {:<17} {}{}", s.id, s.state, s.title, marks);
                    if let Some(p) = &s.last_prompt {
                        println!("           > {}", cortx_core::agents::single_line(p, 100));
                    }
                }
            }
            if !any {
                println!("No session is open.");
            }
        }
        "sessions.read" => {
            for m in answer["messages"].as_array().into_iter().flatten() {
                println!("{}: {}\n", m["from"].as_str().unwrap_or(""), m["text"].as_str().unwrap_or(""));
            }
            if let Some(screen) = answer["screen"].as_str() {
                println!("{screen}");
            }
        }
        "sessions.send" => println!("Sent to {} ({}).", answer["title"].as_str().unwrap_or(""), answer["session"].as_str().unwrap_or("")),
        "sessions.open" => println!("{}", answer["opened"].as_str().unwrap_or("")),
        _ => println!("Done."),
    }
    Ok(())
}

// ============================================================================
// `cortx terminal` — open the Terminal window of the GUI (DEV-13 P1)
// ============================================================================

/// Where the GUI executable lives: next to this CLI (it is bundled as a
/// sidecar), then the default install locations, then PATH.
fn find_gui_executable() -> Option<std::path::PathBuf> {
    let exe_name = if cfg!(target_os = "windows") { "cortx-app.exe" } else { "cortx-app" };
    if let Ok(me) = std::env::current_exe() {
        if let Some(dir) = me.parent() {
            let sibling = dir.join(exe_name);
            if sibling.is_file() {
                return Some(sibling);
            }
        }
    }
    #[cfg(target_os = "windows")]
    {
        let candidates = [
            std::env::var("ProgramFiles").ok().map(|p| std::path::PathBuf::from(p).join("Cortx").join(exe_name)),
            std::env::var("LOCALAPPDATA").ok().map(|p| std::path::PathBuf::from(p).join("Cortx").join(exe_name)),
        ];
        for c in candidates.into_iter().flatten() {
            if c.is_file() {
                return Some(c);
            }
        }
    }
    #[cfg(target_os = "macos")]
    {
        let bundled = std::path::PathBuf::from("/Applications/Cortx.app/Contents/MacOS/cortx-app");
        if bundled.is_file() {
            return Some(bundled);
        }
    }
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path)
        .map(|dir| dir.join(exe_name))
        .find(|p| p.is_file())
}

fn cmd_terminal(storage: &Storage, project: Option<&str>, layout: Option<&str>) -> anyhow::Result<()> {
    // Resolve a launch configuration name to its id (ids pass through).
    let launch_id = match layout {
        Some(needle) => {
            let store = cortx_core::terminal::LaunchStore::new(&storage.terminal_dir());
            let configs = store.list();
            let found = configs
                .iter()
                .find(|c| c.id == needle)
                .or_else(|| configs.iter().find(|c| c.name.eq_ignore_ascii_case(needle)));
            match found {
                Some(c) => Some(c.id.clone()),
                None => anyhow::bail!(
                    "No launch configuration named '{}'. Available: {}",
                    needle,
                    if configs.is_empty() {
                        "(none)".to_string()
                    } else {
                        configs.iter().map(|c| c.name.as_str()).collect::<Vec<_>>().join(", ")
                    }
                ),
            }
        }
        None => None,
    };
    let project_id = match project {
        Some(needle) => {
            let projects = storage.get_all_projects();
            let found = projects.iter().find(|p| p.id == needle).or_else(|| {
                projects
                    .iter()
                    .find(|p| p.name.eq_ignore_ascii_case(needle))
            });
            match found {
                Some(p) => Some(p.id.clone()),
                None => anyhow::bail!("No project named '{}'", needle),
            }
        }
        None => None,
    };
    let exe = find_gui_executable()
        .ok_or_else(|| anyhow::anyhow!("CortX app executable not found (cortx-app). Is CortX installed?"))?;
    let mut cmd = std::process::Command::new(&exe);
    cmd.arg("--terminal");
    if let Some(id) = &project_id {
        cmd.arg("--project").arg(id);
    }
    if let Some(id) = &launch_id {
        cmd.arg("--layout").arg(id);
    }
    cmd.stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null());
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        // DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP: no console, no tie to ours.
        cmd.creation_flags(0x0000_0008 | 0x0000_0200);
    }
    cmd.spawn()
        .map_err(|e| anyhow::anyhow!("Failed to start {}: {}", exe.display(), e))?;
    Ok(())
}

// ============================================================================
// TUI (unchanged)
// ============================================================================

#[cfg(test)]
mod tests {
    use super::*;
    use clap::CommandFactory;

    fn parse(args: &[&str]) -> Cli {
        Cli::try_parse_from(std::iter::once("cortx").chain(args.iter().copied()))
            .unwrap_or_else(|e| panic!("{:?} should parse: {}", args, e))
    }

    #[test]
    fn session_commands() {
        let Some(Command::Session { action: SessionAction::Send { session, text } }) = parse(&["session", "send", "ab12", "fix", "--it"]).command else {
            panic!("session send")
        };
        assert_eq!((session.as_str(), text.join(" ").as_str()), ("ab12", "fix --it"));
        assert!(matches!(parse(&["session", "open", "-p", "Zorg", "hello"]).command, Some(Command::Session { action: SessionAction::Open { .. } })));
        assert!(Cli::try_parse_from(["cortx", "session", "open", "hello"]).is_err(), "a project or a folder is needed");
        assert!(matches!(parse(&["orchestrator", "what", "runs"]).command, Some(Command::Orchestrator { .. })));
    }

    #[test]
    fn cli_definition_is_valid() {
        // Catches bad `conflicts_with` names, duplicate flags, short-flag clashes.
        Cli::command().debug_assert();
    }

    #[test]
    fn tool_update_takes_toolbox_url_and_the_other_tool_fields() {
        let cli = parse(&[
            "tool", "update", "fd",
            "--toolbox-url", "/tools/dev/cli/fd",
            "--replaced-by", "find", "--notes", "n", "--install-method", "scoop",
            "--install-location", "/opt/fd", "--color", "#fff", "--favorite", "true",
        ]);
        match cli.command {
            Some(Command::Tool { action: ToolAction::Update {
                toolbox_url, replaced_by, notes, install_method, install_location, color, favorite, ..
            } }) => {
                assert_eq!(toolbox_url.as_deref(), Some("/tools/dev/cli/fd"));
                assert_eq!(replaced_by.as_deref(), Some("find"));
                assert_eq!(notes.as_deref(), Some("n"));
                assert_eq!(install_method.as_deref(), Some("scoop"));
                assert_eq!(install_location.as_deref(), Some("/opt/fd"));
                assert_eq!(color.as_deref(), Some("#fff"));
                assert_eq!(favorite, Some(true));
            }
            _ => panic!("expected tool update"),
        }
    }

    #[test]
    fn tool_create_takes_toolbox_url() {
        match parse(&["tool", "create", "fd", "--toolbox-url", "/tools/dev/cli/fd"]).command {
            Some(Command::Tool { action: ToolAction::Create { toolbox_url, .. } }) => {
                assert_eq!(toolbox_url.as_deref(), Some("/tools/dev/cli/fd"));
            }
            _ => panic!("expected tool create"),
        }
    }

    #[test]
    fn empty_string_reaches_the_command_so_it_can_clear() {
        match parse(&["tool", "update", "fd", "--toolbox-url", ""]).command {
            Some(Command::Tool { action: ToolAction::Update { toolbox_url, .. } }) => {
                assert_eq!(toolbox_url.as_deref(), Some(""));
            }
            _ => panic!("expected tool update"),
        }
    }

    #[test]
    fn clearable_number_flags() {
        let port = |args: &[&str]| match parse(args).command {
            Some(Command::Service { action: ServiceAction::Update { port, .. } }) => port,
            _ => panic!("expected service update"),
        };
        assert_eq!(port(&["service", "update", "id"]), None);
        assert_eq!(port(&["service", "update", "id", "--port", ""]), Some(None));
        assert_eq!(port(&["service", "update", "id", "--port", "8080"]), Some(Some(8080)));
        assert!(Cli::try_parse_from(["cortx", "service", "update", "id", "--port", "x"]).is_err());
    }

    #[test]
    fn project_script_subcommands_parse() {
        match parse(&["project", "script", "add", "web", "build", "npm run build", "--link-service", "api"]).command {
            Some(Command::Project { action: ProjectAction::Script { action: ProjectScriptAction::Add {
                project, name, command, link_service, dir, ..
            } } }) => {
                assert_eq!((project.as_str(), name.as_str(), command.as_str()), ("web", "build", "npm run build"));
                assert_eq!(link_service, Some(vec!["api".to_string()]));
                assert_eq!(dir, None);
            }
            _ => panic!("expected project script add"),
        }
    }

    #[test]
    fn patch_text_follows_the_core_rule() {
        let mut v = Some("old".to_string());
        patch_text(&mut v, &None);
        assert_eq!(v.as_deref(), Some("old"), "absent flag: no change");
        patch_text(&mut v, &Some("  new ".to_string()));
        assert_eq!(v.as_deref(), Some("new"), "text: set, trimmed");
        patch_text(&mut v, &Some(String::new()));
        assert_eq!(v, None, "empty: cleared");
        assert_eq!(create_text(Some("  ")), None);
    }

    #[test]
    fn blank_list_entries_are_dropped() {
        assert!(clean_list(&["".to_string()]).is_empty());
        assert_eq!(clean_list(&[" a ".to_string(), " ".to_string()]), vec!["a".to_string()]);
        assert_eq!(map_or_none(&["".to_string()]), None);
    }

    #[test]
    fn presets_json_gets_ids() {
        let presets = parse_presets_json(r#"[{"name":"fast","values":{"n":"5"}},{"id":"keep","name":"b","values":{}}]"#).unwrap();
        assert_eq!(presets.len(), 2);
        assert!(!presets[0].id.is_empty());
        assert_eq!(presets[1].id, "keep");
        assert!(parse_presets_json("").unwrap().is_empty());
        assert!(parse_presets_json("nope").is_err());
    }

    #[test]
    fn settings_path_setter() {
        let base = AppSettings::default();
        let s = set_settings_path(&base, "terminal.fontSize", "15").unwrap();
        assert_eq!(s.terminal.font_size, Some(15));
        let s = set_settings_path(&s, "terminal.font_size", "").unwrap();
        assert_eq!(s.terminal.font_size, None, "snake_case works and \"\" clears");
        let s = set_settings_path(&s, "shimDir", "/tmp/shims").unwrap();
        assert_eq!(s.shim_dir.as_deref(), Some("/tmp/shims"));
        let s = set_settings_path(&s, "terminal.cursorBlink", "false").unwrap();
        assert!(!s.terminal.cursor_blink);
        assert!(set_settings_path(&s, "terminal.nope", "1").is_err(), "unknown key");
        assert!(set_settings_path(&s, "terminal.fontSize", "big").is_err(), "invalid value");
        assert!(set_settings_path(&s, "nope.deeper", "1").is_err(), "unknown section");
    }
}
