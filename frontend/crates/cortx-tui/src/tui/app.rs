//! The TUI's state and what it does: the lists of each tab, the selected
//! item, its output, and the actions — run, stop, start, open, launch — all
//! through `cortx-core`, as the app does them.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::{Duration, Instant};

use cortx_core::models::{App as AppEntry, GlobalScript, Project, ShellAlias, StatusDefinition, TagDefinition, Tool};
use cortx_core::process_manager::{ProcessEventEmitter, ProcessManager, RuntimeMeta};
use cortx_core::run_prep;
use cortx_core::runtime_state::RuntimeEntry;
use cortx_core::storage::Storage;

use super::form::RunForm;
use super::logs::LogView;
use super::text::TextInput;
use crate::os_open;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Tab {
    Scripts,
    Projects,
    Running,
    Apps,
    Tools,
    Aliases,
}

impl Tab {
    pub const ALL: [Tab; 6] = [Tab::Scripts, Tab::Projects, Tab::Running, Tab::Apps, Tab::Tools, Tab::Aliases];

    pub fn title(self) -> &'static str {
        match self {
            Tab::Scripts => "Scripts",
            Tab::Projects => "Projects",
            Tab::Running => "Running",
            Tab::Apps => "Apps",
            Tab::Tools => "Tools",
            Tab::Aliases => "Aliases",
        }
    }
}

/// A row of a list.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Item {
    Script(String),
    Project(String),
    Service { project: String, id: String },
    ProjectScript { project: String, id: String },
    Running(String),
    App(String),
    Tool(String),
    Alias(String),
}

impl Item {
    /// The id its process and log go by, when it runs.
    pub fn run_id(&self) -> Option<&str> {
        match self {
            Item::Script(id) | Item::Running(id) => Some(id),
            Item::Service { id, .. } | Item::ProjectScript { id, .. } => Some(id),
            _ => None,
        }
    }
}

#[derive(Debug, Clone)]
pub struct Row {
    pub item: Item,
    /// Indented under its project.
    pub nested: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Focus {
    List,
    Output,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Level {
    Info,
    Error,
}

/// A small list to pick from (a service's mode, a config file…).
pub struct Picker {
    pub title: String,
    pub options: Vec<(String, String)>, // (label, detail)
    pub selected: usize,
    pub then: PickThen,
}

pub enum PickThen {
    StartService { project: String, service: String },
    OpenPath,
    Tag,
}

pub struct Confirm {
    pub title: String,
    pub body: String,
    pub yes: &'static str,
    pub then: ConfirmThen,
}

pub enum ConfirmThen {
    Quit,
}

pub enum Overlay {
    Form(Box<RunForm>),
    Pick(Picker),
    Confirm(Confirm),
    Help { scroll: u16 },
}

/// Screen areas the mouse can hit, set by the last draw.
#[derive(Default, Clone)]
pub struct HitAreas {
    pub tabs: Vec<(ratatui::layout::Rect, Tab)>,
    pub list: ratatui::layout::Rect,
    pub list_offset: usize,
    pub output: ratatui::layout::Rect,
    /// The last click on the list (row, when): a double click is two.
    pub last_click: Option<(usize, Instant)>,
}

pub struct App {
    pub storage: Arc<Storage>,
    pub pm: Arc<ProcessManager>,
    pub emitter: Arc<dyn ProcessEventEmitter>,

    pub scripts: Vec<GlobalScript>,
    pub projects: Vec<Project>,
    pub apps: Vec<AppEntry>,
    pub tools: Vec<Tool>,
    pub aliases: Vec<ShellAlias>,
    pub tags: Vec<TagDefinition>,
    pub statuses: Vec<StatusDefinition>,

    pub tab: Tab,
    selected: HashMap<Tab, Item>,
    pub filters: HashMap<Tab, TextInput>,
    pub filtering: bool,
    pub tag: Option<String>,
    pub favorites_only: bool,
    pub expanded: HashSet<String>,

    /// What runs now, anywhere (the runtime store), by id.
    pub running: HashMap<String, RuntimeEntry>,
    /// How the runs this TUI saw end ended: exit code.
    pub exits: HashMap<String, Option<i32>>,
    /// Started by this TUI (they stop when it quits).
    pub started_here: HashSet<String>,

    pub log: LogView,
    pub focus: Focus,
    pub overlay: Option<Overlay>,
    pub toast: Option<(String, Level, Instant)>,
    pub hits: HitAreas,
    /// Where `cortx` was started.
    pub here: String,
    pub quit: bool,
}

impl App {
    pub fn new(storage: Arc<Storage>, pm: Arc<ProcessManager>, emitter: Arc<dyn ProcessEventEmitter>) -> Self {
        let here = std::env::current_dir().map(|p| p.to_string_lossy().into_owned()).unwrap_or_else(|_| ".".into());
        let mut app = Self {
            storage,
            pm,
            emitter,
            scripts: Vec::new(),
            projects: Vec::new(),
            apps: Vec::new(),
            tools: Vec::new(),
            aliases: Vec::new(),
            tags: Vec::new(),
            statuses: Vec::new(),
            tab: Tab::Scripts,
            selected: HashMap::new(),
            filters: HashMap::new(),
            filtering: false,
            tag: None,
            favorites_only: false,
            expanded: HashSet::new(),
            running: HashMap::new(),
            exits: HashMap::new(),
            started_here: HashSet::new(),
            log: LogView::default(),
            focus: Focus::List,
            overlay: None,
            toast: None,
            hits: HitAreas::default(),
            here,
            quit: false,
        };
        app.reload();
        // The project of the folder `cortx` was started in, open.
        if let Some(p) = app.projects.iter().find(|p| app.here.starts_with(&p.root_path)) {
            app.expanded.insert(p.id.clone());
        }
        app.refresh_running();
        app.sync_log();
        app
    }

    // ------------------------------------------------------------------
    // Data
    // ------------------------------------------------------------------

    /// Read everything again from storage (after it changed on disk).
    pub fn reload(&mut self) {
        let mut scripts = self.storage.get_all_global_scripts();
        scripts.sort_by(|a, b| b.favorite.cmp(&a.favorite).then(a.order.cmp(&b.order)).then(a.name.to_lowercase().cmp(&b.name.to_lowercase())));
        self.scripts = scripts;
        let mut projects = self.storage.get_all_projects();
        projects.sort_by(|a, b| b.favorite.cmp(&a.favorite).then(a.name.to_lowercase().cmp(&b.name.to_lowercase())));
        for p in &mut projects {
            p.services.sort_by(|a, b| a.order.cmp(&b.order).then(a.name.cmp(&b.name)));
            p.scripts.sort_by(|a, b| a.order.cmp(&b.order).then(a.name.cmp(&b.name)));
        }
        self.projects = projects;
        let mut apps = self.storage.get_all_apps();
        apps.sort_by(|a, b| b.favorite.cmp(&a.favorite).then(a.order.cmp(&b.order)).then(a.name.cmp(&b.name)));
        self.apps = apps;
        let mut tools = self.storage.get_all_tools();
        tools.sort_by(|a, b| b.favorite.cmp(&a.favorite).then(a.order.cmp(&b.order)).then(a.name.cmp(&b.name)));
        self.tools = tools;
        let mut aliases = self.storage.get_all_aliases();
        aliases.sort_by(|a, b| b.favorite.cmp(&a.favorite).then(a.order.cmp(&b.order)).then(a.name.cmp(&b.name)));
        self.aliases = aliases;
        let mut tags = self.storage.get_all_tag_definitions();
        tags.sort_by(|a, b| a.order.unwrap_or(u32::MAX).cmp(&b.order.unwrap_or(u32::MAX)).then(a.name.cmp(&b.name)));
        self.tags = tags;
        self.statuses = self.storage.get_all_status_definitions();
    }

    /// What runs now, from the runtime store (whoever started it).
    pub fn refresh_running(&mut self) -> bool {
        let now: HashMap<String, RuntimeEntry> =
            self.pm.runtime_store().list().into_iter().filter(|(_, alive)| *alive).map(|(e, _)| (e.id.clone(), e)).collect();
        let changed = now.len() != self.running.len() || now.keys().any(|k| !self.running.contains_key(k));
        self.running = now;
        self.started_here.retain(|id| self.running.contains_key(id) || self.pm.is_running(id));
        changed
    }

    pub fn is_running(&self, id: &str) -> bool {
        self.running.contains_key(id)
    }

    pub fn script(&self, id: &str) -> Option<&GlobalScript> {
        self.scripts.iter().find(|s| s.id == id)
    }

    pub fn project(&self, id: &str) -> Option<&Project> {
        self.projects.iter().find(|p| p.id == id)
    }

    // ------------------------------------------------------------------
    // Lists
    // ------------------------------------------------------------------

    pub fn filter_text(&self, tab: Tab) -> String {
        self.filters.get(&tab).map(TextInput::text).unwrap_or_default()
    }

    /// Does `query` match these words (every word of it, in any of them)?
    fn matches(query: &str, fields: &[&str]) -> bool {
        let hay = fields.join(" ").to_lowercase();
        query.to_lowercase().split_whitespace().all(|w| hay.contains(w))
    }

    fn tag_ok(&self, tags: &[String]) -> bool {
        self.tag.as_ref().map_or(true, |t| tags.iter().any(|x| x.eq_ignore_ascii_case(t)))
    }

    pub fn rows(&self) -> Vec<Row> {
        let q = self.filter_text(self.tab);
        let row = |item| Row { item, nested: false };
        match self.tab {
            Tab::Scripts => self
                .scripts
                .iter()
                .filter(|s| self.tag_ok(&s.tags) && (!self.favorites_only || s.favorite))
                .filter(|s| Self::matches(&q, &[&s.name, s.description.as_deref().unwrap_or(""), &s.command, &s.tags.join(" ")]))
                .map(|s| row(Item::Script(s.id.clone())))
                .collect(),
            Tab::Projects => {
                let mut out = Vec::new();
                for p in &self.projects {
                    if !self.tag_ok(&p.tags) || (self.favorites_only && !p.favorite) {
                        continue;
                    }
                    let own = Self::matches(&q, &[&p.name, &p.root_path, p.description.as_deref().unwrap_or("")]);
                    let svc: Vec<_> = p.services.iter().filter(|s| own || Self::matches(&q, &[&s.name, &s.command])).collect();
                    let scr: Vec<_> = p.scripts.iter().filter(|s| own || Self::matches(&q, &[&s.name, &s.command])).collect();
                    if !own && svc.is_empty() && scr.is_empty() {
                        continue;
                    }
                    out.push(row(Item::Project(p.id.clone())));
                    // Open, or a search that found something inside.
                    if self.expanded.contains(&p.id) || (!q.trim().is_empty() && !own) {
                        for s in svc {
                            out.push(Row { item: Item::Service { project: p.id.clone(), id: s.id.clone() }, nested: true });
                        }
                        for s in scr {
                            out.push(Row { item: Item::ProjectScript { project: p.id.clone(), id: s.id.clone() }, nested: true });
                        }
                    }
                }
                out
            }
            Tab::Running => {
                let mut list: Vec<&RuntimeEntry> = self.running.values().collect();
                list.sort_by(|a, b| b.started_at.cmp(&a.started_at));
                list.into_iter()
                    .filter(|e| Self::matches(&q, &[&e.display_name, &e.command, e.project_name.as_deref().unwrap_or("")]))
                    .map(|e| row(Item::Running(e.id.clone())))
                    .collect()
            }
            Tab::Apps => self
                .apps
                .iter()
                .filter(|a| self.tag_ok(&a.tags) && (!self.favorites_only || a.favorite))
                .filter(|a| Self::matches(&q, &[&a.name, a.description.as_deref().unwrap_or("")]))
                .map(|a| row(Item::App(a.id.clone())))
                .collect(),
            Tab::Tools => self
                .tools
                .iter()
                .filter(|t| self.tag_ok(&t.tags) && (!self.favorites_only || t.favorite))
                .filter(|t| Self::matches(&q, &[&t.name, t.description.as_deref().unwrap_or("")]))
                .map(|t| row(Item::Tool(t.id.clone())))
                .collect(),
            Tab::Aliases => self
                .aliases
                .iter()
                .filter(|a| self.tag_ok(&a.tags) && (!self.favorites_only || a.favorite))
                .filter(|a| Self::matches(&q, &[&a.name, &a.command, a.description.as_deref().unwrap_or("")]))
                .map(|a| row(Item::Alias(a.id.clone())))
                .collect(),
        }
    }

    /// The selected row's index in `rows` (kept by item, not by place).
    pub fn selected_index(&self, rows: &[Row]) -> usize {
        self.selected
            .get(&self.tab)
            .and_then(|item| rows.iter().position(|r| &r.item == item))
            .unwrap_or(0)
            .min(rows.len().saturating_sub(1))
    }

    pub fn selected(&self) -> Option<Item> {
        let rows = self.rows();
        rows.get(self.selected_index(&rows)).map(|r| r.item.clone())
    }

    pub fn select_index(&mut self, i: usize) {
        let rows = self.rows();
        if let Some(r) = rows.get(i.min(rows.len().saturating_sub(1))) {
            self.selected.insert(self.tab, r.item.clone());
        }
        self.sync_log();
    }

    pub fn move_selection(&mut self, step: isize) {
        let rows = self.rows();
        if rows.is_empty() {
            return;
        }
        let i = self.selected_index(&rows) as isize;
        self.select_index((i + step).clamp(0, rows.len() as isize - 1) as usize);
    }

    pub fn set_tab(&mut self, tab: Tab) {
        self.tab = tab;
        self.filtering = false;
        self.focus = Focus::List;
        self.sync_log();
    }

    /// The output pane follows the selection.
    pub fn sync_log(&mut self) {
        let id = self.selected().and_then(|i| i.run_id().map(str::to_string));
        let path = id.as_deref().map(|id| self.pm.runtime_store().log_path(id));
        self.log.show(id.as_deref(), path);
    }

    pub fn toast(&mut self, msg: impl Into<String>, level: Level) {
        self.toast = Some((msg.into(), level, Instant::now()));
    }

    pub fn expire_toast(&mut self) -> bool {
        let old = self.toast.as_ref().is_some_and(|(_, level, at)| {
            at.elapsed() > if *level == Level::Error { Duration::from_secs(8) } else { Duration::from_secs(4) }
        });
        if old {
            self.toast = None;
        }
        old
    }

    // ------------------------------------------------------------------
    // Actions
    // ------------------------------------------------------------------

    /// Enter: the selected item's main action.
    pub fn activate(&mut self) {
        let Some(item) = self.selected() else { return };
        match item {
            Item::Script(id) => self.open_form(&id),
            Item::Project(id) => {
                if !self.expanded.remove(&id) {
                    self.expanded.insert(id);
                }
            }
            Item::Service { project, id } => {
                if self.is_running(&id) {
                    self.toast("Already running — s stops it, R restarts it", Level::Info);
                } else {
                    self.start_service_pick(&project, &id);
                }
            }
            Item::ProjectScript { project, id } => self.run_project_script(&project, &id),
            Item::Running(id) => self.jump_to(&id),
            Item::App(id) => self.launch_app(&id),
            Item::Tool(id) => {
                let loc = self.tools.iter().find(|t| t.id == id).and_then(|t| t.install_location.clone());
                match loc.filter(|l| !l.trim().is_empty()) {
                    Some(l) => self.open(&l),
                    None => self.toast("No install location set for this tool", Level::Info),
                }
            }
            Item::Alias(_) => self.copy_command(),
        }
    }

    /// The run form, with the script's last run (or its defaults).
    pub fn open_form(&mut self, id: &str) {
        let Some(script) = self.script(id).cloned() else { return };
        let choices = run_prep::starting_choices(self.storage.app_dir(), &script);
        self.overlay = Some(Overlay::Form(Box::new(RunForm::new(script, choices, self.here.clone()))));
    }

    /// `r`: run again as last time (the form when something is missing).
    pub fn quick_run(&mut self) {
        match self.selected() {
            Some(Item::Script(id)) => {
                let Some(script) = self.script(&id).cloned() else { return };
                let choices = run_prep::starting_choices(self.storage.app_dir(), &script);
                if run_prep::problems(&script, &choices).is_empty() {
                    self.run_script(&script, &choices);
                } else {
                    self.open_form(&id);
                }
            }
            Some(Item::Service { project, id }) => {
                if self.is_running(&id) {
                    self.stop_id(&id);
                }
                self.start_service(&project, &id, None, None);
            }
            Some(Item::ProjectScript { project, id }) => self.run_project_script(&project, &id),
            _ => self.activate(),
        }
    }

    pub fn run_script(&mut self, script: &GlobalScript, choices: &run_prep::RunChoices) {
        let run = match run_prep::prepare(script, choices, Some(&self.here)) {
            Ok(r) => r,
            Err(e) => return self.toast(e, Level::Error),
        };
        if let Err(e) = run_prep::save_memory(self.storage.app_dir(), &script.id, choices) {
            log::warn!("run memory: {e}");
        }
        let _ = self.storage.add_execution_record(cortx_core::models::ExecutionRecord::new(script.id.clone()));
        match self.pm.run_global_script(
            self.emitter.clone(),
            script.id.clone(),
            run.working_dir.clone(),
            run.program,
            run.args,
            script.env_vars.clone(),
            RuntimeMeta::new(script.name.clone()),
        ) {
            Ok(_) => {
                self.started_here.insert(script.id.clone());
                self.exits.remove(&script.id);
                self.toast(format!("{} started in {}", script.name, super::text::tilde(&run.working_dir)), Level::Info);
            }
            Err(e) => self.toast(e, Level::Error),
        }
        self.refresh_running();
        self.log.scroll = 0;
        self.log.all_runs = false;
        self.sync_log();
    }

    fn start_service_pick(&mut self, project: &str, id: &str) {
        let Some(svc) = self.project(project).and_then(|p| p.services.iter().find(|s| s.id == id)).cloned() else { return };
        let modes: Vec<String> = svc.modes.as_ref().map(|m| {
            let mut k: Vec<String> = m.keys().cloned().collect();
            k.sort();
            k
        }).unwrap_or_default();
        let presets: Vec<String> = svc.arg_presets.as_ref().map(|m| {
            let mut k: Vec<String> = m.keys().cloned().collect();
            k.sort();
            k
        }).unwrap_or_default();
        if modes.len() + presets.len() == 0 {
            return self.start_service(project, id, None, None);
        }
        // Every mode × argument preset, the service's defaults first. With no
        // default mode its base command is a choice too; with no default
        // preset, no extra arguments are.
        let mut mode_list: Vec<Option<String>> = modes.iter().cloned().map(Some).collect();
        if svc.default_mode.is_none() {
            mode_list.insert(0, None);
        }
        let mut preset_list: Vec<Option<String>> = presets.iter().cloned().map(Some).collect();
        if svc.default_arg_preset.is_none() {
            preset_list.insert(0, None);
        }
        let mut options: Vec<(String, String)> = Vec::new();
        for m in &mode_list {
            for p in &preset_list {
                let mut label = m.clone().unwrap_or_else(|| "base command".into());
                if let Some(p) = p {
                    label = format!("{label} · {p}");
                }
                if m.as_deref() == svc.default_mode.as_deref() && p.as_deref() == svc.default_arg_preset.as_deref() {
                    label.push_str("  (default)");
                }
                options.push((label, format!("{}\u{1f}{}", m.clone().unwrap_or_default(), p.clone().unwrap_or_default())));
            }
        }
        options.sort_by_key(|(l, _)| !l.ends_with("(default)"));
        self.overlay = Some(Overlay::Pick(Picker {
            title: format!("Start {}", svc.name),
            options,
            selected: 0,
            then: PickThen::StartService { project: project.to_string(), service: id.to_string() },
        }));
    }

    pub fn start_service(&mut self, project: &str, id: &str, mode: Option<&str>, preset: Option<&str>) {
        let Some(p) = self.project(project).cloned() else { return };
        let Some(svc) = p.services.iter().find(|s| s.id == id).cloned() else { return };
        let launch = match run_prep::service_launch(&p, &svc, mode, preset) {
            Ok(l) => l,
            Err(e) => return self.toast(e, Level::Error),
        };
        match self.pm.start_service(
            self.emitter.clone(),
            svc.id.clone(),
            launch.working_dir,
            launch.command,
            svc.env_vars.clone(),
            launch.mode,
            launch.arg_preset,
            RuntimeMeta::new(svc.name.clone()).with_project(p.id.clone(), p.name.clone()),
        ) {
            Ok(_) => {
                self.started_here.insert(svc.id.clone());
                self.exits.remove(&svc.id);
                self.toast(format!("{} started", svc.name), Level::Info);
            }
            Err(e) => self.toast(e, Level::Error),
        }
        self.refresh_running();
        self.sync_log();
    }

    pub fn run_project_script(&mut self, project: &str, id: &str) {
        let Some(p) = self.project(project).cloned() else { return };
        let Some(s) = p.scripts.iter().find(|s| s.id == id).cloned() else { return };
        if self.is_running(&s.id) {
            return self.toast("Already running — s stops it", Level::Info);
        }
        let (command, dir) = run_prep::project_script_launch(&p, &s, &[]);
        match self.pm.run_script(
            self.emitter.clone(),
            s.id.clone(),
            dir,
            command,
            RuntimeMeta::new(s.name.clone()).with_project(p.id.clone(), p.name.clone()),
        ) {
            Ok(_) => {
                self.started_here.insert(s.id.clone());
                self.exits.remove(&s.id);
                self.toast(format!("{} started", s.name), Level::Info);
            }
            Err(e) => self.toast(e, Level::Error),
        }
        self.refresh_running();
        self.sync_log();
    }

    /// `A`: every service of the project (the selected one, or the one the selection is in).
    pub fn start_all(&mut self) {
        let Some(project) = self.selected_project() else { return };
        let ids: Vec<String> = self.project(&project).map(|p| p.services.iter().map(|s| s.id.clone()).collect()).unwrap_or_default();
        for id in ids {
            if !self.is_running(&id) {
                self.start_service(&project, &id, None, None);
            }
        }
    }

    pub fn stop_all_of_project(&mut self) {
        let Some(project) = self.selected_project() else { return };
        let ids: Vec<String> = self.project(&project).map(|p| p.services.iter().map(|s| s.id.clone()).chain(p.scripts.iter().map(|s| s.id.clone())).collect()).unwrap_or_default();
        for id in ids {
            if self.is_running(&id) {
                self.stop_id(&id);
            }
        }
    }

    fn selected_project(&self) -> Option<String> {
        match self.selected()? {
            Item::Project(p) | Item::Service { project: p, .. } | Item::ProjectScript { project: p, .. } => Some(p),
            _ => None,
        }
    }

    /// `s`: stop the selected item (whoever started it).
    pub fn stop_selected(&mut self) {
        match self.selected().and_then(|i| i.run_id().map(str::to_string)) {
            Some(id) if self.is_running(&id) => self.stop_id(&id),
            Some(_) => self.toast("Not running", Level::Info),
            None => {}
        }
    }

    pub fn stop_id(&mut self, id: &str) {
        let kind = self.running.get(id).map(|e| e.kind);
        use cortx_core::runtime_state::EntityKind as K;
        let res = match kind {
            Some(K::Service) => self.pm.stop_service(self.emitter.as_ref(), id),
            Some(K::ProjectScript) => self.pm.stop_script(self.emitter.as_ref(), id),
            _ => self.pm.stop_global_script(self.emitter.as_ref(), id),
        };
        match res {
            Ok(()) => self.toast("Stopped", Level::Info),
            Err(e) => self.toast(e, Level::Error),
        }
        self.refresh_running();
    }

    /// The Running tab's Enter: the item itself, in its own tab.
    fn jump_to(&mut self, id: &str) {
        if self.scripts.iter().any(|s| s.id == id) {
            self.tab = Tab::Scripts;
            self.filters.remove(&Tab::Scripts);
            self.selected.insert(Tab::Scripts, Item::Script(id.to_string()));
        } else if let Some(p) = self.projects.iter().find(|p| p.services.iter().any(|s| s.id == id) || p.scripts.iter().any(|s| s.id == id)) {
            let item = if p.services.iter().any(|s| s.id == id) {
                Item::Service { project: p.id.clone(), id: id.to_string() }
            } else {
                Item::ProjectScript { project: p.id.clone(), id: id.to_string() }
            };
            self.expanded.insert(p.id.clone());
            self.tab = Tab::Projects;
            self.filters.remove(&Tab::Projects);
            self.selected.insert(Tab::Projects, item);
        }
        self.sync_log();
    }

    fn launch_app(&mut self, id: &str) {
        let Some(a) = self.apps.iter().find(|a| a.id == id).cloned() else { return };
        let Some(exe) = a.executable_path.filter(|e| !e.trim().is_empty()) else {
            return self.toast(format!("{} has no executable set (edit it in the app or with `cortx app update`)", a.name), Level::Info);
        };
        let args = a.launch_args.as_deref().map(cortx_core::command_builder::split_args).unwrap_or_default();
        match os_open::launch_executable(&exe, &args) {
            Ok(()) => self.toast(format!("{} launched", a.name), Level::Info),
            Err(e) => self.toast(e, Level::Error),
        }
    }

    pub fn open(&mut self, path: &str) {
        if let Err(e) = os_open::open_path(path) {
            self.toast(e, Level::Error);
        }
    }

    /// `o`: the selected item's folder (or its config, homepage…).
    pub fn open_selected(&mut self) {
        let Some(item) = self.selected() else { return };
        let target: Option<String> = match &item {
            Item::Script(id) => self.script(id).map(|s| run_prep::resolve_dir(s, &run_prep::WorkingDirChoice::Script, Some(&self.here))),
            Item::Project(id) => self.project(id).map(|p| p.root_path.clone()),
            Item::Service { project, id } => self.project(project).and_then(|p| p.services.iter().find(|s| &s.id == id).map(|s| run_prep::project_dir(p, &s.working_dir))),
            Item::ProjectScript { project, id } => self.project(project).and_then(|p| p.scripts.iter().find(|s| &s.id == id).map(|s| run_prep::project_dir(p, &s.working_dir))),
            Item::Running(id) => self.running.get(id).map(|e| e.working_dir.clone()),
            Item::App(id) => return self.pick_config(self.apps.iter().find(|a| &a.id == id).map(|a| a.config_paths.clone()).unwrap_or_default()),
            Item::Tool(id) => return self.pick_config(self.tools.iter().find(|t| &t.id == id).map(|t| t.config_paths.clone()).unwrap_or_default()),
            Item::Alias(_) => None,
        };
        match target {
            Some(t) => self.open(&t),
            None => self.toast("Nothing to open", Level::Info),
        }
    }

    fn pick_config(&mut self, paths: Vec<cortx_core::models::ToolConfigPath>) {
        match paths.len() {
            0 => self.toast("No config paths set", Level::Info),
            1 => self.open(&paths[0].path.clone()),
            _ => {
                self.overlay = Some(Overlay::Pick(Picker {
                    title: "Open".into(),
                    options: paths.into_iter().map(|p| (p.label, p.path)).collect(),
                    selected: 0,
                    then: PickThen::OpenPath,
                }))
            }
        }
    }

    /// `v`: the project in VS Code.
    pub fn open_in_editor(&mut self) {
        let path = match self.selected() {
            Some(Item::Project(id)) | Some(Item::Service { project: id, .. }) | Some(Item::ProjectScript { project: id, .. }) => self.project(&id).map(|p| p.root_path.clone()),
            Some(Item::Script(id)) => self.script(&id).and_then(|s| s.script_path.clone().or(s.working_dir.clone())),
            _ => None,
        };
        if let Some(p) = path {
            if let Err(e) = os_open::open_in_editor(&p) {
                self.toast(e, Level::Error);
            }
        }
    }

    /// `h`: the homepage (tools, apps) or toolbox URL (projects).
    pub fn open_homepage(&mut self) {
        let url = match self.selected() {
            Some(Item::Tool(id)) => self.tools.iter().find(|t| t.id == id).and_then(|t| t.homepage.clone().or(t.toolbox_url.clone())),
            Some(Item::App(id)) => self.apps.iter().find(|a| a.id == id).and_then(|a| a.homepage.clone().or(a.toolbox_url.clone())),
            Some(Item::Project(id)) => self.project(&id).and_then(|p| p.toolbox_url.clone()),
            _ => None,
        };
        match url.filter(|u| !u.trim().is_empty()) {
            Some(u) => {
                if let Err(e) = os_open::open_url(&u) {
                    self.toast(e, Level::Error);
                }
            }
            None => self.toast("No homepage set", Level::Info),
        }
    }

    /// `*`: favorite or not (as in the app).
    pub fn toggle_favorite(&mut self) {
        let Some(item) = self.selected() else { return };
        let res = match &item {
            Item::Script(id) => self.storage.update_global_script(id, |s| s.favorite = !s.favorite).map(|_| ()),
            Item::Project(id) => self.storage.update_project(id, |p| p.favorite = !p.favorite).map(|_| ()),
            Item::App(id) => self.storage.update_app(id, |a| a.favorite = !a.favorite).map(|_| ()),
            Item::Tool(id) => self.storage.update_tool(id, |t| t.favorite = !t.favorite).map(|_| ()),
            Item::Alias(id) => self.storage.update_alias(id, |a| a.favorite = !a.favorite).map(|_| ()),
            _ => return,
        };
        if let Err(e) = res {
            self.toast(e.to_string(), Level::Error);
        }
        self.reload();
    }

    /// `y`: the selected item's command line, to the clipboard (OSC 52:
    /// through the terminal, also over SSH).
    pub fn copy_command(&mut self) {
        let text = match self.selected() {
            Some(Item::Script(id)) => self.script(&id).cloned().map(|s| {
                let c = run_prep::starting_choices(self.storage.app_dir(), &s);
                run_prep::prepare(&s, &c, Some(&self.here)).map(|r| r.display()).unwrap_or(s.command)
            }),
            Some(Item::Alias(id)) => self.aliases.iter().find(|a| a.id == id).map(|a| a.command.clone()),
            Some(Item::Service { project, id }) => self.project(&project).and_then(|p| p.services.iter().find(|s| s.id == id).and_then(|s| run_prep::service_launch(p, s, None, None).ok()).map(|l| l.command)),
            Some(Item::ProjectScript { project, id }) => self.project(&project).and_then(|p| p.scripts.iter().find(|s| s.id == id).map(|s| run_prep::project_script_launch(p, s, &[]).0)),
            Some(Item::Running(id)) => self.running.get(&id).map(|e| e.command.clone()),
            Some(Item::Project(id)) => self.project(&id).map(|p| p.root_path.clone()),
            Some(Item::App(id)) => self.apps.iter().find(|a| a.id == id).and_then(|a| a.executable_path.clone()),
            Some(Item::Tool(id)) => self.tools.iter().find(|t| t.id == id).and_then(|t| t.install_location.clone()),
            None => None,
        };
        if let Some(t) = text {
            copy_osc52(&t);
            self.toast(format!("Copied: {}", super::text::fit(&t, 60)), Level::Info);
        }
    }

    /// The tag picker: `(All)` then the tags used here.
    pub fn open_tag_picker(&mut self) {
        let mut used: Vec<String> = Vec::new();
        let mut add = |tags: &[String]| {
            for t in tags {
                if !used.iter().any(|u| u.eq_ignore_ascii_case(t)) {
                    used.push(t.clone());
                }
            }
        };
        for s in &self.scripts {
            add(&s.tags);
        }
        for p in &self.projects {
            add(&p.tags);
        }
        for a in &self.apps {
            add(&a.tags);
        }
        for t in &self.tools {
            add(&t.tags);
        }
        for a in &self.aliases {
            add(&a.tags);
        }
        let order = |t: &String| self.tags.iter().position(|d| d.name.eq_ignore_ascii_case(t)).unwrap_or(usize::MAX);
        used.sort_by(|a, b| order(a).cmp(&order(b)).then(a.to_lowercase().cmp(&b.to_lowercase())));
        let mut options = vec![("All".to_string(), String::new())];
        options.extend(used.into_iter().map(|t| (t.clone(), t)));
        let selected = self.tag.as_ref().and_then(|t| options.iter().position(|(_, v)| v.eq_ignore_ascii_case(t))).unwrap_or(0);
        self.overlay = Some(Overlay::Pick(Picker { title: "Tag".into(), options, selected, then: PickThen::Tag }));
    }

    pub fn picked(&mut self, then: PickThen, value: String) {
        match then {
            PickThen::StartService { project, service } => {
                let (m, p) = value.split_once('\u{1f}').unwrap_or((&value, ""));
                let (m, p) = (Some(m).filter(|s| !s.is_empty()), Some(p).filter(|s| !s.is_empty()));
                self.start_service(&project, &service, m, p);
            }
            PickThen::OpenPath => self.open(&value),
            PickThen::Tag => {
                self.tag = Some(value).filter(|v| !v.is_empty());
                self.sync_log();
            }
        }
    }

    /// `q`: quit — asked first when what this TUI started still runs (it stops with it).
    pub fn ask_quit(&mut self) {
        let mine: Vec<String> = self
            .started_here
            .iter()
            .filter(|id| self.is_running(id))
            .map(|id| self.running.get(id).map(|e| e.display_name.clone()).unwrap_or_else(|| id.clone()))
            .collect();
        if mine.is_empty() {
            self.quit = true;
            return;
        }
        self.overlay = Some(Overlay::Confirm(Confirm {
            title: "Quit?".into(),
            body: format!(
                "{} started here {} when the TUI quits: {}.",
                if mine.len() == 1 { "One process" } else { "These processes" },
                if mine.len() == 1 { "stops" } else { "stop" },
                mine.join(", ")
            ),
            yes: "Stop and quit",
            then: ConfirmThen::Quit,
        }));
    }
}

/// Text to the clipboard through the terminal (OSC 52).
fn copy_osc52(text: &str) {
    use std::io::Write;
    let encoded = base64(text.as_bytes());
    let mut out = std::io::stdout();
    let _ = write!(out, "\x1b]52;c;{encoded}\x07");
    let _ = out.flush();
}

fn base64(data: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(data.len().div_ceil(3) * 4);
    for chunk in data.chunks(3) {
        let b = [chunk[0], *chunk.get(1).unwrap_or(&0), *chunk.get(2).unwrap_or(&0)];
        let n = ((b[0] as u32) << 16) | ((b[1] as u32) << 8) | b[2] as u32;
        out.push(T[(n >> 18) as usize & 63] as char);
        out.push(T[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 { T[(n >> 6) as usize & 63] as char } else { '=' });
        out.push(if chunk.len() > 2 { T[n as usize & 63] as char } else { '=' });
    }
    out
}

#[cfg(test)]
mod tests {
    #[test]
    fn base64_as_the_terminal_reads_it() {
        assert_eq!(super::base64(b"hi"), "aGk=");
        assert_eq!(super::base64("été".as_bytes()), "w6l0w6k=");
    }
}
