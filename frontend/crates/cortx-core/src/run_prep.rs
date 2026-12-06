//! Preparing a global script's run — one way for every front end (ticket
//! CORT-61): the app's Run dialog, the command palette's quick run, the TUI's
//! form, `cortx run` and the MCP server all go through here, so a script runs
//! the same way from anywhere.
//!
//! A run is described by its [`RunChoices`]: each parameter's value and
//! whether it is on, the preset it came from, extra arguments, and where it
//! runs ([`WorkingDirChoice`]). The last choices of each script are
//! remembered ([`load_memory`] / [`save_memory`], one file shared by the app,
//! the TUI and the CLI), so a quick run repeats the last one; a script never
//! run starts from its defaults and its default preset ([`fresh_choices`]).

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::command_builder;
use crate::models::{GlobalScript, ParameterPreset, ScriptParamType};

/// Where a run happens.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum WorkingDirChoice {
    /// The script's own folder: its configured working directory, else the
    /// folder of its file, else where it is launched from.
    #[default]
    Script,
    /// Where it is launched from: the shell's current folder for the TUI and
    /// the CLI, the active terminal's folder in the app.
    Here,
    /// A folder chosen for this run.
    Path { path: String },
}

/// Everything a run of a global script is made of, but the script itself.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunChoices {
    /// Each parameter's value, on or off (an off one keeps its value for next time).
    #[serde(default)]
    pub values: HashMap<String, String>,
    /// Which parameters are passed.
    #[serde(default)]
    pub enabled: HashMap<String, bool>,
    /// Arguments after the parameters, as typed (split like a shell would).
    #[serde(default)]
    pub extra_args: String,
    /// The preset last applied, if any (shown as the current one).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preset_id: Option<String>,
    #[serde(default)]
    pub working_dir: WorkingDirChoice,
}

/// The script's defaults: each parameter's default value, on when it is
/// required or has one.
pub fn default_choices(script: &GlobalScript) -> RunChoices {
    let mut choices = RunChoices::default();
    for p in &script.parameters {
        let value = p.default_value.clone().unwrap_or_default();
        let value = if p.param_type == ScriptParamType::Bool && value.trim().is_empty() {
            "false".to_string()
        } else {
            value
        };
        let on = p.required || !p.default_value.as_deref().unwrap_or("").trim().is_empty();
        choices.values.insert(p.name.clone(), value);
        choices.enabled.insert(p.name.clone(), on);
    }
    choices
}

/// A script's first run: its defaults, with its default preset over them.
pub fn fresh_choices(script: &GlobalScript) -> RunChoices {
    let mut choices = default_choices(script);
    if let Some(preset) = script
        .default_preset_id
        .as_deref()
        .and_then(|id| script.parameter_presets.iter().find(|p| p.id == id))
    {
        apply_preset(script, &mut choices, preset);
    }
    choices
}

/// Put a preset's values over the choices: the parameters it names take its
/// values, and are on or off as it says (on, when it says nothing).
pub fn apply_preset(script: &GlobalScript, choices: &mut RunChoices, preset: &ParameterPreset) {
    for (k, v) in &preset.values {
        choices.values.insert(k.clone(), v.clone());
    }
    let says_enabled = !preset.enabled.is_empty();
    for p in &script.parameters {
        if says_enabled {
            if let Some(on) = preset.enabled.get(&p.name) {
                choices.enabled.insert(p.name.clone(), p.required || *on);
            }
        } else if preset.values.contains_key(&p.name) {
            choices.enabled.insert(p.name.clone(), true);
        }
    }
    choices.preset_id = Some(preset.id.clone());
}

/// A preset by id, or by name (any case).
pub fn find_preset<'a>(script: &'a GlobalScript, id_or_name: &str) -> Option<&'a ParameterPreset> {
    script
        .parameter_presets
        .iter()
        .find(|p| p.id == id_or_name)
        .or_else(|| script.parameter_presets.iter().find(|p| p.name.eq_ignore_ascii_case(id_or_name)))
}

/// Remembered choices fitted to the script as it is now: a parameter added
/// since takes its default, a removed one goes, a required one is on.
pub fn fit_to_script(script: &GlobalScript, saved: RunChoices) -> RunChoices {
    let mut choices = default_choices(script);
    for p in &script.parameters {
        if let Some(v) = saved.values.get(&p.name) {
            choices.values.insert(p.name.clone(), v.clone());
        }
        if let Some(on) = saved.enabled.get(&p.name) {
            choices.enabled.insert(p.name.clone(), p.required || *on);
        }
    }
    choices.extra_args = saved.extra_args;
    choices.preset_id = saved
        .preset_id
        .filter(|id| script.parameter_presets.iter().any(|p| &p.id == id));
    choices.working_dir = saved.working_dir;
    choices
}

/// The values of the parameters that are on — what the command line gets.
pub fn active_values(script: &GlobalScript, choices: &RunChoices) -> HashMap<String, String> {
    script
        .parameters
        .iter()
        .filter(|p| p.required || choices.enabled.get(&p.name).copied().unwrap_or(false))
        .map(|p| (p.name.clone(), choices.values.get(&p.name).cloned().unwrap_or_default()))
        .collect()
}

/// What is wrong with the choices, in words (nothing: they can run).
pub fn problems(script: &GlobalScript, choices: &RunChoices) -> Vec<String> {
    let mut out = Vec::new();
    for p in &script.parameters {
        let on = p.required || choices.enabled.get(&p.name).copied().unwrap_or(false);
        if !on {
            continue;
        }
        let value = choices.values.get(&p.name).map(|v| v.trim()).unwrap_or("");
        if value.is_empty() {
            if p.required && p.param_type != ScriptParamType::Bool {
                out.push(format!("{} is required", p.name));
            }
            continue;
        }
        match p.param_type {
            ScriptParamType::Number => {
                let numbers: Vec<&str> =
                    if p.nargs.is_some() { value.split_whitespace().collect() } else { vec![value] };
                if numbers.iter().any(|n| n.parse::<f64>().is_err()) {
                    out.push(format!("{} must be a number", p.name));
                }
            }
            ScriptParamType::Enum if !p.enum_values.is_empty() => {
                let picked: Vec<&str> =
                    if p.nargs.is_some() { value.split_whitespace().collect() } else { vec![value] };
                if let Some(bad) = picked.iter().find(|v| !p.enum_values.iter().any(|e| e == *v)) {
                    out.push(format!("{}: '{}' is not one of {}", p.name, bad, p.enum_values.join(", ")));
                }
            }
            _ => {}
        }
    }
    if let WorkingDirChoice::Path { path } = &choices.working_dir {
        let p = path.trim();
        if p.is_empty() {
            out.push("Choose the folder to run in".into());
        } else if !Path::new(p).is_dir() {
            out.push(format!("No such folder: {p}"));
        }
    }
    out
}

/// The folder a run happens in. `here`: where it is launched from (the
/// shell's folder, the app's active terminal); `None` = this process's.
pub fn resolve_dir(script: &GlobalScript, choice: &WorkingDirChoice, here: Option<&str>) -> String {
    let here = here
        .map(str::trim)
        .filter(|h| !h.is_empty())
        .map(str::to_string)
        .or_else(|| std::env::current_dir().ok().map(|p| p.to_string_lossy().into_owned()))
        .unwrap_or_else(|| ".".into());
    match choice {
        WorkingDirChoice::Path { path } if !path.trim().is_empty() => path.trim().to_string(),
        WorkingDirChoice::Here => here,
        _ => {
            // The script's own place, then where it is launched from.
            let own = command_builder::resolve_working_dir(script, None);
            let configured = script.working_dir.as_deref().is_some_and(|d| !d.trim().is_empty())
                || script.script_path.as_deref().is_some_and(|p| !p.trim().is_empty());
            if configured {
                own
            } else {
                here
            }
        }
    }
}

/// A run ready to start: the program, its arguments, and its folder.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreparedRun {
    pub program: String,
    pub args: Vec<String>,
    pub working_dir: String,
}

impl PreparedRun {
    /// The command line, for display.
    pub fn display(&self) -> String {
        std::iter::once(self.program.as_str())
            .chain(self.args.iter().map(String::as_str))
            .map(|a| if a.is_empty() || a.contains(char::is_whitespace) { format!("\"{a}\"") } else { a.to_string() })
            .collect::<Vec<_>>()
            .join(" ")
    }
}

/// The run the choices describe, or what stops it.
pub fn prepare(script: &GlobalScript, choices: &RunChoices, here: Option<&str>) -> Result<PreparedRun, String> {
    let issues = problems(script, choices);
    if !issues.is_empty() {
        return Err(issues.join("; "));
    }
    let extra = command_builder::split_args(&choices.extra_args);
    let (program, args) = command_builder::build_command(script, &active_values(script, choices), &extra)
        .ok_or_else(|| format!("'{}' has no command", script.name))?;
    Ok(PreparedRun { program, args, working_dir: resolve_dir(script, &choices.working_dir, here) })
}

// ---------------------------------------------------------------------------
// The last run of each script, remembered
// ---------------------------------------------------------------------------

/// The file the last choices are kept in, beside the data. The file watchers
/// leave it out (it is not data the app shows).
pub const MEMORY_FILE: &str = "run_memory.json";
/// The TUI's own file before CORT-61, read once when the shared one has no entry.
const OLD_TUI_FILE: &str = "tui_run_state.json";

fn memory_path(app_dir: &Path) -> PathBuf {
    app_dir.join(MEMORY_FILE)
}

fn read_memory(app_dir: &Path) -> HashMap<String, RunChoices> {
    std::fs::read_to_string(memory_path(app_dir))
        .ok()
        .and_then(|c| serde_json::from_str(&c).ok())
        .unwrap_or_default()
}

/// The TUI's earlier file: `{ scripts: { id: { param_values, param_enabled, extra_args } } }`.
fn read_old_tui(app_dir: &Path, script_id: &str) -> Option<RunChoices> {
    #[derive(Deserialize)]
    struct Old {
        param_values: HashMap<String, String>,
        param_enabled: HashMap<String, bool>,
        #[serde(default)]
        extra_args: Option<String>,
    }
    #[derive(Deserialize)]
    struct Store {
        scripts: HashMap<String, Old>,
    }
    let store: Store = serde_json::from_str(&std::fs::read_to_string(app_dir.join(OLD_TUI_FILE)).ok()?).ok()?;
    let old = store.scripts.into_iter().find(|(id, _)| id == script_id)?.1;
    Some(RunChoices {
        values: old.param_values,
        enabled: old.param_enabled,
        extra_args: old.extra_args.unwrap_or_default(),
        // The TUI always ran where it was started.
        working_dir: WorkingDirChoice::Here,
        preset_id: None,
    })
}

/// The choices of the script's last run, as they were saved.
pub fn load_memory(app_dir: &Path, script_id: &str) -> Option<RunChoices> {
    read_memory(app_dir).remove(script_id).or_else(|| read_old_tui(app_dir, script_id))
}

/// Remember a run's choices for next time.
pub fn save_memory(app_dir: &Path, script_id: &str, choices: &RunChoices) -> std::io::Result<()> {
    let mut all = read_memory(app_dir);
    all.insert(script_id.to_string(), choices.clone());
    let json = serde_json::to_string_pretty(&all).map_err(std::io::Error::other)?;
    let path = memory_path(app_dir);
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, json)?;
    std::fs::rename(tmp, path)
}

/// What a run starts from: the last run's choices (fitted to the script as
/// it is now), else its defaults and default preset.
pub fn starting_choices(app_dir: &Path, script: &GlobalScript) -> RunChoices {
    match load_memory(app_dir, &script.id) {
        Some(saved) => fit_to_script(script, saved),
        None => fresh_choices(script),
    }
}

// ---------------------------------------------------------------------------
// Services and project scripts: what runs, and where
// ---------------------------------------------------------------------------

/// A folder of a project: its root, or a folder under it (`.` and empty are the root).
pub fn project_dir(project: &crate::models::Project, rel: &str) -> String {
    let rel = rel.trim();
    if rel.is_empty() || rel == "." {
        project.root_path.clone()
    } else if Path::new(rel).is_absolute() {
        rel.to_string()
    } else {
        Path::new(&project.root_path).join(rel).to_string_lossy().into_owned()
    }
}

/// A service ready to start: its shell command line, folder, and the mode
/// and argument preset it starts with.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServiceLaunch {
    pub command: String,
    pub working_dir: String,
    pub mode: Option<String>,
    pub arg_preset: Option<String>,
}

/// How a service starts, the same from the app, the TUI and the CLI: the
/// mode given, else its default one (whose command replaces the base one),
/// then its extra arguments, then the argument preset given, else its
/// default one; in its folder under the project.
pub fn service_launch(
    project: &crate::models::Project,
    service: &crate::models::Service,
    mode: Option<&str>,
    arg_preset: Option<&str>,
) -> Result<ServiceLaunch, String> {
    let mode = mode.map(str::to_string).or_else(|| service.default_mode.clone()).filter(|m| !m.trim().is_empty());
    let base = match &mode {
        Some(m) => service
            .modes
            .as_ref()
            .and_then(|modes| modes.get(m))
            .cloned()
            .ok_or_else(|| format!("{} has no mode '{}'", service.name, m))?,
        None => service.command.clone(),
    };
    let preset = arg_preset
        .map(str::to_string)
        .or_else(|| service.default_arg_preset.clone())
        .filter(|p| !p.trim().is_empty());
    let preset_args = match &preset {
        Some(p) => Some(
            service
                .arg_presets
                .as_ref()
                .and_then(|presets| presets.get(p))
                .cloned()
                .ok_or_else(|| format!("{} has no argument preset '{}'", service.name, p))?,
        ),
        None => None,
    };
    let mut command = base;
    for more in [service.extra_args.as_deref(), preset_args.as_deref()].into_iter().flatten() {
        let more = more.trim();
        if !more.is_empty() {
            command = format!("{command} {more}");
        }
    }
    Ok(ServiceLaunch { command, working_dir: project_dir(project, &service.working_dir), mode, arg_preset: preset })
}

/// A project script's shell command line (its file in place of
/// `{{SCRIPT_FILE}}`, then the extra arguments, each quoted when needed) and
/// its folder under the project.
pub fn project_script_launch(
    project: &crate::models::Project,
    script: &crate::models::Script,
    extra_args: &[String],
) -> (String, String) {
    let mut command = command_builder::shell_line_with_file(&script.command, script.script_path.as_deref());
    for a in extra_args {
        command.push(' ');
        if a.is_empty() || a.contains(|c: char| c.is_whitespace() || "\"'$`\\|&;<>()*?".contains(c)) {
            command.push('"');
            command.push_str(&a.replace('\\', "\\\\").replace('"', "\\\""));
            command.push('"');
        } else {
            command.push_str(a);
        }
    }
    (command, project_dir(project, &script.working_dir))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::ScriptParameter;

    fn param(name: &str, t: ScriptParamType, default: Option<&str>, required: bool) -> ScriptParameter {
        ScriptParameter {
            name: name.into(),
            param_type: t,
            short_flag: None,
            long_flag: Some(format!("--{name}")),
            description: None,
            default_value: default.map(str::to_string),
            required,
            enum_values: vec![],
            nargs: None,
        }
    }

    fn script() -> GlobalScript {
        let mut s = GlobalScript::new("bot".into(), "python {{SCRIPT_FILE}}".into(), None);
        s.script_path = Some("/srv/bot/main.py".into());
        let mut mode = param("mode", ScriptParamType::Enum, Some("dev"), false);
        mode.enum_values = vec!["dev".into(), "prod".into()];
        s.parameters = vec![
            param("token", ScriptParamType::String, None, true),
            mode,
            param("verbose", ScriptParamType::Bool, None, false),
            param("shards", ScriptParamType::Number, None, false),
        ];
        s.parameter_presets = vec![ParameterPreset {
            id: "p1".into(),
            name: "Prod".into(),
            description: None,
            values: HashMap::from([("mode".into(), "prod".into()), ("verbose".into(), "true".into())]),
            enabled: HashMap::new(),
        }];
        s
    }

    #[test]
    fn defaults_then_default_preset() {
        let mut s = script();
        let c = fresh_choices(&s);
        assert_eq!(c.values["mode"], "dev");
        assert!(c.enabled["mode"] && c.enabled["token"] && !c.enabled["verbose"]);
        s.default_preset_id = Some("p1".into());
        let c = fresh_choices(&s);
        assert_eq!((c.values["mode"].as_str(), c.enabled["verbose"]), ("prod", true));
        assert_eq!(c.preset_id.as_deref(), Some("p1"));
    }

    #[test]
    fn what_stops_a_run() {
        let s = script();
        let mut c = fresh_choices(&s);
        assert_eq!(problems(&s, &c), vec!["token is required".to_string()]);
        c.values.insert("token".into(), "abc".into());
        c.values.insert("mode".into(), "staging".into());
        c.enabled.insert("shards".into(), true);
        c.values.insert("shards".into(), "two".into());
        let p = problems(&s, &c);
        assert!(p.iter().any(|m| m.contains("staging")) && p.iter().any(|m| m.contains("number")), "{p:?}");
    }

    #[test]
    fn the_command_and_the_folder() {
        let s = script();
        let mut c = fresh_choices(&s);
        c.values.insert("token".into(), "abc".into());
        c.extra_args = "--log 'a b'".into();
        let run = prepare(&s, &c, Some("/home/me")).unwrap();
        assert_eq!(run.program, "python");
        assert_eq!(run.args, vec!["/srv/bot/main.py", "--token", "abc", "--mode", "dev", "--log", "a b"]);
        assert_eq!(run.working_dir, "/srv/bot");
        c.working_dir = WorkingDirChoice::Here;
        assert_eq!(prepare(&s, &c, Some("/home/me")).unwrap().working_dir, "/home/me");
        // No folder of its own: where it is launched from.
        let mut bare = GlobalScript::new("x".into(), "echo hi".into(), None);
        bare.script_path = None;
        assert_eq!(resolve_dir(&bare, &WorkingDirChoice::Script, Some("/tmp")), "/tmp");
    }

    #[test]
    fn remembered_choices_fit_the_script_as_it_is() {
        let s = script();
        let saved = RunChoices {
            values: HashMap::from([("mode".into(), "prod".into()), ("gone".into(), "x".into())]),
            enabled: HashMap::from([("token".into(), false), ("mode".into(), true)]),
            extra_args: "-x".into(),
            preset_id: Some("deleted".into()),
            working_dir: WorkingDirChoice::Here,
        };
        let c = fit_to_script(&s, saved);
        assert!(c.enabled["token"], "required stays on");
        assert!(!c.values.contains_key("gone"));
        assert_eq!((c.values["mode"].as_str(), c.preset_id.clone()), ("prod", None));
        assert_eq!(c.working_dir, WorkingDirChoice::Here);
    }

    #[test]
    fn memory_round_trip_and_the_old_tui_file() {
        let dir = std::env::temp_dir().join(format!("cortx-runmem-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(
            dir.join(OLD_TUI_FILE),
            r#"{"scripts":{"old":{"param_values":{"a":"1"},"param_enabled":{"a":true},"extra_args":"-v"}}}"#,
        )
        .unwrap();
        let old = load_memory(&dir, "old").unwrap();
        assert_eq!((old.values["a"].as_str(), old.extra_args.as_str()), ("1", "-v"));
        let c = RunChoices { extra_args: "--y".into(), ..Default::default() };
        save_memory(&dir, "s1", &c).unwrap();
        assert_eq!(load_memory(&dir, "s1"), Some(c));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
