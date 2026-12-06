//! Drawing the TUI: the tabs, the list, the selected item's details and its
//! output, the hints (or a message) at the bottom, and what opens over them.

use cortx_core::models::ScriptParamType;
use cortx_core::run_prep::{self, WorkingDirChoice};
use ratatui::layout::{Constraint, Layout, Rect};
use ratatui::style::{Color, Modifier, Style};
use ratatui::text::{Line, Span};
use ratatui::widgets::{Block, BorderType, Borders, Clear, Paragraph};
use ratatui::Frame;
use unicode_width::UnicodeWidthChar;

use super::app::{App, Focus, Item, Level, Overlay, Tab};
use super::form::{Field, RunForm};
use super::text::{fit, fit_left, tilde, width};

const ACCENT: Color = Color::Cyan;
const DIM: Color = Color::DarkGray;
const OK: Color = Color::Green;
const ERR: Color = Color::Red;
const WARN: Color = Color::Yellow;

fn dim(s: impl Into<String>) -> Span<'static> {
    Span::styled(s.into(), Style::default().fg(DIM))
}

fn bold(s: impl Into<String>) -> Span<'static> {
    Span::styled(s.into(), Style::default().add_modifier(Modifier::BOLD))
}

fn block(title: impl Into<String>, focused: bool) -> Block<'static> {
    Block::default()
        .borders(Borders::ALL)
        .border_type(BorderType::Rounded)
        .border_style(Style::default().fg(if focused { ACCENT } else { DIM }))
        .title(Span::styled(format!(" {} ", title.into()), Style::default().add_modifier(Modifier::BOLD)))
}

pub fn draw(f: &mut Frame, app: &mut App) {
    let area = f.area();
    let [top, body, bottom] = Layout::vertical([Constraint::Length(1), Constraint::Min(3), Constraint::Length(1)]).areas(area);
    draw_tabs(f, app, top);

    let list_w = (body.width * 2 / 5).clamp(26.min(body.width), 64);
    let [left, right] = Layout::horizontal([Constraint::Length(list_w), Constraint::Min(10)]).areas(body);
    draw_list(f, app, left);
    // The details, wrapped under their values (a long path stays whole).
    let inner_w = right.width.saturating_sub(2) as usize;
    let details: Vec<Line> = details(app).iter().flat_map(|l| wrap_hanging(l, inner_w, 11)).collect();
    let max_detail = (right.height * 3 / 5).max(5);
    let detail_h = (details.len() as u16 + 2).clamp(3, max_detail);
    let [d_area, o_area] = Layout::vertical([Constraint::Length(detail_h), Constraint::Min(3)]).areas(right);
    let title = app.selected().map(|i| item_name(app, &i)).unwrap_or_default();
    f.render_widget(Paragraph::new(details).block(block(if title.is_empty() { "Details".into() } else { title }, false)), d_area);
    draw_output(f, app, o_area);
    draw_footer(f, app, bottom);

    match &app.overlay {
        Some(Overlay::Form(form)) => draw_form(f, form, area),
        Some(Overlay::Pick(pick)) => {
            let w = pick.options.iter().map(|(l, _)| width(l)).max().unwrap_or(10).max(width(&pick.title) + 4) as u16 + 6;
            let h = (pick.options.len() as u16 + 2).min(area.height.saturating_sub(4)).max(3);
            let r = centered(area, w.min(area.width.saturating_sub(4)), h);
            let visible = h.saturating_sub(2) as usize;
            let offset = pick.selected.saturating_sub(visible.saturating_sub(1));
            let lines: Vec<Line> = pick
                .options
                .iter()
                .enumerate()
                .skip(offset)
                .take(visible)
                .map(|(i, (label, _))| {
                    let style = if i == pick.selected { Style::default().fg(Color::Black).bg(ACCENT) } else { Style::default() };
                    Line::styled(format!(" {} ", fit(label, r.width.saturating_sub(4) as usize)), style)
                })
                .collect();
            f.render_widget(Clear, r);
            f.render_widget(Paragraph::new(lines).block(block(&pick.title, true)), r);
        }
        Some(Overlay::Confirm(c)) => {
            let w = 60.min(area.width.saturating_sub(4));
            let body_lines = wrap_text(&c.body, w.saturating_sub(4) as usize);
            let h = body_lines.len() as u16 + 5;
            let r = centered(area, w, h);
            let mut lines: Vec<Line> = body_lines.into_iter().map(Line::raw).collect();
            lines.push(Line::raw(""));
            lines.push(Line::from(vec![
                Span::styled(format!(" Enter  {} ", c.yes), Style::default().fg(Color::Black).bg(WARN)),
                Span::raw("   "),
                dim("Esc  cancel"),
            ]));
            f.render_widget(Clear, r);
            f.render_widget(Paragraph::new(lines).block(block(&c.title, true)), r);
        }
        Some(Overlay::Help { scroll }) => draw_help(f, area, *scroll),
        None => {}
    }
}

fn centered(area: Rect, w: u16, h: u16) -> Rect {
    let w = w.min(area.width);
    let h = h.min(area.height);
    Rect { x: area.x + (area.width - w) / 2, y: area.y + (area.height - h) / 2, width: w, height: h }
}

fn draw_tabs(f: &mut Frame, app: &mut App, area: Rect) {
    let mut spans = vec![Span::styled(" CortX ", Style::default().fg(Color::Black).bg(ACCENT).add_modifier(Modifier::BOLD)), Span::raw(" ")];
    let mut x = area.x + 8;
    app.hits.tabs.clear();
    for (i, tab) in Tab::ALL.iter().enumerate() {
        let mut label = format!(" {} {} ", i + 1, tab.title());
        if *tab == Tab::Running && !app.running.is_empty() {
            label = format!(" {} {} {} ", i + 1, tab.title(), app.running.len());
        }
        let w = width(&label) as u16;
        app.hits.tabs.push((Rect { x, y: area.y, width: w, height: 1 }, *tab));
        x += w + 1;
        let style = if *tab == app.tab {
            Style::default().fg(ACCENT).add_modifier(Modifier::BOLD | Modifier::UNDERLINED)
        } else if *tab == Tab::Running && !app.running.is_empty() {
            Style::default().fg(OK)
        } else {
            Style::default().fg(Color::Gray)
        };
        spans.push(Span::styled(label, style));
        spans.push(Span::raw(" "));
    }
    let used: usize = spans.iter().map(|s| width(&s.content)).sum();
    let here = tilde(&app.here);
    let room = (area.width as usize).saturating_sub(used + 2);
    if room > 8 {
        let h = fit_left(&here, room);
        spans.push(Span::raw(" ".repeat(room.saturating_sub(width(&h)))));
        spans.push(dim(h));
    }
    f.render_widget(Paragraph::new(Line::from(spans)), area);
}

fn status_dot(app: &App, id: &str) -> Span<'static> {
    if app.is_running(id) {
        Span::styled("●", Style::default().fg(OK))
    } else {
        match app.exits.get(id) {
            Some(Some(0)) => Span::styled("✓", Style::default().fg(OK)),
            Some(_) => Span::styled("✗", Style::default().fg(ERR)),
            None => dim("○"),
        }
    }
}

pub fn item_name(app: &App, item: &Item) -> String {
    match item {
        Item::Script(id) => app.script(id).map(|s| s.name.clone()).unwrap_or_default(),
        Item::Project(id) => app.project(id).map(|p| p.name.clone()).unwrap_or_default(),
        Item::Service { project, id } => app.project(project).and_then(|p| p.services.iter().find(|s| &s.id == id)).map(|s| s.name.clone()).unwrap_or_default(),
        Item::ProjectScript { project, id } => app.project(project).and_then(|p| p.scripts.iter().find(|s| &s.id == id)).map(|s| s.name.clone()).unwrap_or_default(),
        Item::Running(id) => app.running.get(id).map(|e| e.display_name.clone()).unwrap_or_default(),
        Item::App(id) => app.apps.iter().find(|a| &a.id == id).map(|a| a.name.clone()).unwrap_or_default(),
        Item::Tool(id) => app.tools.iter().find(|t| &t.id == id).map(|t| t.name.clone()).unwrap_or_default(),
        Item::Alias(id) => app.aliases.iter().find(|a| &a.id == id).map(|a| a.name.clone()).unwrap_or_default(),
    }
}

fn row_line(app: &App, item: &Item, nested: bool, w: usize) -> Line<'static> {
    let star = |fav: bool| if fav { Span::styled("★ ", Style::default().fg(WARN)) } else { Span::raw("  ") };
    let (lead, name, extra): (Vec<Span<'static>>, String, String) = match item {
        Item::Script(id) => {
            let s = app.script(id);
            (
                vec![star(s.is_some_and(|s| s.favorite)), status_dot(app, id), Span::raw(" ")],
                s.map(|s| s.name.clone()).unwrap_or_default(),
                s.map(|s| s.tags.join(" ")).unwrap_or_default(),
            )
        }
        Item::Project(id) => {
            let p = app.project(id);
            let open = app.expanded.contains(id);
            let n = p.map(|p| p.services.iter().filter(|s| app.is_running(&s.id)).count() + p.scripts.iter().filter(|s| app.is_running(&s.id)).count()).unwrap_or(0);
            (
                vec![star(p.is_some_and(|p| p.favorite)), Span::styled(if open { "▾ " } else { "▸ " }, Style::default().fg(ACCENT))],
                p.map(|p| p.name.clone()).unwrap_or_default(),
                if n > 0 { format!("{n} running") } else { p.map(|p| format!("{} svc", p.services.len())).unwrap_or_default() },
            )
        }
        Item::Service { id, .. } => (vec![Span::raw("    "), status_dot(app, id), Span::raw(" ")], item_name(app, item), "service".into()),
        Item::ProjectScript { id, .. } => (vec![Span::raw("    "), status_dot(app, id), Span::raw(" ")], item_name(app, item), "script".into()),
        Item::Running(id) => {
            let e = app.running.get(id);
            let since = e.map(|e| ago(e.started_at)).unwrap_or_default();
            (
                vec![Span::raw("  "), Span::styled("●", Style::default().fg(OK)), Span::raw(" ")],
                item_name(app, item),
                [e.and_then(|e| e.project_name.clone()).unwrap_or_default(), since].iter().filter(|s| !s.is_empty()).cloned().collect::<Vec<_>>().join(" · "),
            )
        }
        Item::App(id) => {
            let a = app.apps.iter().find(|a| &a.id == id);
            (vec![star(a.is_some_and(|a| a.favorite))], item_name(app, item), a.and_then(|a| a.version.clone()).unwrap_or_default())
        }
        Item::Tool(id) => {
            let t = app.tools.iter().find(|t| &t.id == id);
            (vec![star(t.is_some_and(|t| t.favorite))], item_name(app, item), t.and_then(|t| t.version.clone()).unwrap_or_default())
        }
        Item::Alias(id) => {
            let a = app.aliases.iter().find(|a| &a.id == id);
            (vec![star(a.is_some_and(|a| a.favorite))], item_name(app, item), a.map(|a| a.command.clone()).unwrap_or_default())
        }
    };
    let _ = nested;
    let lead_w: usize = lead.iter().map(|s| width(&s.content)).sum();
    let room = w.saturating_sub(lead_w + 1);
    let name = fit(&name, room);
    let extra_room = room.saturating_sub(width(&name) + 2);
    let mut spans = lead;
    let name_style = if matches!(item, Item::Project(_)) { Style::default().add_modifier(Modifier::BOLD) } else { Style::default() };
    spans.push(Span::styled(name, name_style));
    if extra_room > 3 && !extra.is_empty() {
        spans.push(Span::raw("  "));
        spans.push(dim(fit(&extra, extra_room)));
    }
    Line::from(spans)
}

fn ago(t: chrono::DateTime<chrono::Utc>) -> String {
    let s = (chrono::Utc::now() - t).num_seconds().max(0);
    match s {
        0..=59 => format!("{s}s"),
        60..=3599 => format!("{}m", s / 60),
        3600..=86_399 => format!("{}h{:02}", s / 3600, (s % 3600) / 60),
        _ => format!("{}d", s / 86_400),
    }
}

fn draw_list(f: &mut Frame, app: &mut App, area: Rect) {
    let rows = app.rows();
    let sel = app.selected_index(&rows);
    let visible = area.height.saturating_sub(2) as usize;
    let offset = if sel < visible { 0 } else { sel + 1 - visible };
    app.hits.list = area;
    app.hits.list_offset = offset;
    let w = area.width.saturating_sub(2) as usize;
    let mut lines: Vec<Line> = rows
        .iter()
        .enumerate()
        .skip(offset)
        .take(visible)
        .map(|(i, r)| {
            let line = row_line(app, &r.item, r.nested, w);
            if i == sel {
                let bg = if app.focus == Focus::List && app.overlay.is_none() { Color::Rgb(45, 55, 72) } else { Color::Rgb(38, 42, 50) };
                let mut l = line.style(Style::default().bg(bg));
                // The whole row, not only its text.
                let used: usize = l.spans.iter().map(|s| width(&s.content)).sum();
                l.spans.push(Span::raw(" ".repeat(w.saturating_sub(used))));
                l
            } else {
                line
            }
        })
        .collect();
    if rows.is_empty() {
        lines.push(Line::raw(""));
        lines.push(Line::from(dim(match app.tab {
            Tab::Running => "  Nothing runs now.",
            _ if !app.filter_text(app.tab).is_empty() || app.tag.is_some() || app.favorites_only => "  Nothing matches. Esc clears the filter.",
            Tab::Scripts => "  No global script yet: add one in the app, or `cortx script create`.",
            _ => "  Nothing here yet.",
        })));
    }
    // The title says what filters the list.
    let count = if app.tab == Tab::Projects { rows.iter().filter(|r| !r.nested).count() } else { rows.len() };
    let mut title = format!("{} {}", app.tab.title(), count);
    let q = app.filter_text(app.tab);
    if !q.is_empty() || app.filtering {
        title = format!("{title} · /{q}{}", if app.filtering { "▏" } else { "" });
    }
    if let Some(t) = &app.tag {
        title = format!("{title} · #{t}");
    }
    if app.favorites_only {
        title = format!("{title} · ★");
    }
    f.render_widget(Paragraph::new(lines).block(block(title, app.focus == Focus::List || app.filtering)), area);
}

/// Key: value, the value wrapped by the paragraph.
fn kv(k: &str, v: impl Into<String>) -> Line<'static> {
    Line::from(vec![dim(format!("{k:<10} ")), Span::raw(v.into())])
}

fn details(app: &App) -> Vec<Line<'static>> {
    let Some(item) = app.selected() else { return vec![Line::from(dim("Nothing selected."))] };
    let mut out = Vec::new();
    let state = |id: &str, out: &mut Vec<Line<'static>>| {
        if let Some(e) = app.running.get(id) {
            out.push(Line::from(vec![
                dim(format!("{:<10} ", "Status")),
                Span::styled("running", Style::default().fg(OK)),
                dim(format!(" · PID {} · {} · in {}", e.pid, ago(e.started_at), tilde(&e.working_dir))),
            ]));
        } else if let Some(code) = app.exits.get(id) {
            let (t, c) = match code {
                Some(0) => ("finished".to_string(), OK),
                Some(c) => (format!("failed, exit code {c}"), ERR),
                None => ("ended".into(), ERR),
            };
            out.push(Line::from(vec![dim(format!("{:<10} ", "Status")), Span::styled(t, Style::default().fg(c))]));
        }
    };
    match &item {
        Item::Script(id) => {
            let Some(s) = app.script(id) else { return out };
            let choices = run_prep::starting_choices(app.storage.app_dir(), s);
            match run_prep::prepare(s, &choices, Some(&app.here)) {
                Ok(run) => {
                    out.push(kv("Command", run.display()));
                    out.push(kv("Runs in", tilde(&run.working_dir)));
                }
                Err(e) => {
                    out.push(kv("Command", s.command.clone()));
                    out.push(Line::from(vec![dim(format!("{:<10} ", "To run")), Span::styled(e, Style::default().fg(WARN))]));
                }
            }
            if let Some(d) = s.description.as_deref().filter(|d| !d.is_empty()) {
                out.push(kv("About", d.to_string()));
            }
            if !s.parameters.is_empty() {
                let on: Vec<String> = s
                    .parameters
                    .iter()
                    .filter(|p| p.required || choices.enabled.get(&p.name).copied().unwrap_or(false))
                    .map(|p| {
                        let v = choices.values.get(&p.name).cloned().unwrap_or_default();
                        if p.param_type == ScriptParamType::Bool {
                            format!("{}={}", p.name, if v == "true" { "on" } else { "off" })
                        } else {
                            format!("{}={}", p.name, if v.is_empty() { "…".into() } else { v })
                        }
                    })
                    .collect();
                out.push(kv("Last run", if on.is_empty() { "defaults".into() } else { on.join("  ") }));
            }
            if !s.tags.is_empty() {
                out.push(kv("Tags", s.tags.join(" ")));
            }
            state(id, &mut out);
        }
        Item::Project(id) => {
            let Some(p) = app.project(id) else { return out };
            out.push(kv("Path", tilde(&p.root_path)));
            if let Some(d) = p.description.as_deref().filter(|d| !d.is_empty()) {
                out.push(kv("About", d.to_string()));
            }
            out.push(kv("Has", format!("{} services · {} scripts · {} env files", p.services.len(), p.scripts.len(), p.env_files.len())));
            if !p.tags.is_empty() {
                out.push(kv("Tags", p.tags.join(" ")));
            }
            if let Some(u) = p.toolbox_url.as_deref().filter(|u| !u.is_empty()) {
                out.push(kv("Toolbox", u.to_string()));
            }
        }
        Item::Service { project, id } => {
            let Some(p) = app.project(project) else { return out };
            let Some(s) = p.services.iter().find(|s| &s.id == id) else { return out };
            match run_prep::service_launch(p, s, None, None) {
                Ok(l) => {
                    out.push(kv("Command", l.command));
                    out.push(kv("Runs in", tilde(&l.working_dir)));
                }
                Err(e) => out.push(Line::from(vec![dim(format!("{:<10} ", "Command")), Span::styled(e, Style::default().fg(ERR))])),
            }
            if let Some(m) = s.modes.as_ref().filter(|m| !m.is_empty()) {
                let mut k: Vec<&String> = m.keys().collect();
                k.sort();
                out.push(kv("Modes", k.iter().map(|x| if Some(x.as_str()) == s.default_mode.as_deref() { format!("{x}*") } else { x.to_string() }).collect::<Vec<_>>().join(" ")));
            }
            if let Some(m) = s.arg_presets.as_ref().filter(|m| !m.is_empty()) {
                let mut k: Vec<&String> = m.keys().collect();
                k.sort();
                out.push(kv("Arg presets", k.iter().map(|x| x.to_string()).collect::<Vec<_>>().join(" ")));
            }
            if let Some(port) = s.port {
                out.push(kv("Port", port.to_string()));
            }
            state(id, &mut out);
        }
        Item::ProjectScript { project, id } => {
            let Some(p) = app.project(project) else { return out };
            let Some(s) = p.scripts.iter().find(|s| &s.id == id) else { return out };
            let (cmd, dir) = run_prep::project_script_launch(p, s, &[]);
            out.push(kv("Command", cmd));
            out.push(kv("Runs in", tilde(&dir)));
            if let Some(d) = s.description.as_deref().filter(|d| !d.is_empty()) {
                out.push(kv("About", d.to_string()));
            }
            state(id, &mut out);
        }
        Item::Running(id) => {
            if let Some(e) = app.running.get(id) {
                out.push(kv("Command", e.command.clone()));
                out.push(kv("Runs in", tilde(&e.working_dir)));
                out.push(kv("PID", format!("{} · since {}", e.pid, e.started_at.with_timezone(&chrono::Local).format("%H:%M:%S"))));
                if let Some(p) = &e.project_name {
                    out.push(kv("Project", p.clone()));
                }
                if let Some(m) = &e.mode {
                    out.push(kv("Mode", m.clone()));
                }
            }
        }
        Item::App(id) => {
            let Some(a) = app.apps.iter().find(|a| &a.id == id) else { return out };
            out.push(kv("Launches", a.executable_path.clone().map(|e| tilde(&e)).unwrap_or_else(|| "— no executable set".into())));
            if let Some(x) = a.launch_args.as_deref().filter(|x| !x.is_empty()) {
                out.push(kv("Args", x.to_string()));
            }
            for (k, v) in [("About", &a.description), ("Version", &a.version), ("Homepage", &a.homepage), ("Notes", &a.notes)] {
                if let Some(v) = v.as_deref().filter(|v| !v.is_empty()) {
                    out.push(kv(k, v.to_string()));
                }
            }
            for c in &a.config_paths {
                out.push(kv("Config", format!("{} — {}", c.label, tilde(&c.path))));
            }
        }
        Item::Tool(id) => {
            let Some(t) = app.tools.iter().find(|t| &t.id == id) else { return out };
            for (k, v) in [("About", &t.description), ("Version", &t.version), ("Installed", &t.install_method), ("Location", &t.install_location), ("Homepage", &t.homepage), ("Notes", &t.notes)] {
                if let Some(v) = v.as_deref().filter(|v| !v.is_empty()) {
                    out.push(kv(k, v.to_string()));
                }
            }
            out.push(kv("Status", t.status.clone()));
            for c in &t.config_paths {
                out.push(kv("Config", format!("{} — {}", c.label, tilde(&c.path))));
            }
        }
        Item::Alias(id) => {
            let Some(a) = app.aliases.iter().find(|a| &a.id == id) else { return out };
            out.push(kv("Command", a.command.clone()));
            if let Some(d) = a.description.as_deref().filter(|d| !d.is_empty()) {
                out.push(kv("About", d.to_string()));
            }
            out.push(kv("Kind", a.alias_type.clone()));
            if !a.tags.is_empty() {
                out.push(kv("Tags", a.tags.join(" ")));
            }
        }
    }
    out
}

/// A line cut into rows of `w` columns (by characters, as a terminal wraps).
fn wrap_line(line: &Line<'static>, w: usize) -> Vec<Line<'static>> {
    let w = w.max(1);
    let mut rows: Vec<Line<'static>> = vec![Line::default()];
    let mut used = 0;
    for span in &line.spans {
        let mut cur = String::new();
        for c in span.content.chars() {
            let cw = c.width().unwrap_or(0);
            if used + cw > w {
                if !cur.is_empty() {
                    rows.last_mut().unwrap().spans.push(Span::styled(std::mem::take(&mut cur), span.style));
                }
                rows.push(Line::default());
                used = 0;
            }
            cur.push(c);
            used += cw;
        }
        if !cur.is_empty() {
            rows.last_mut().unwrap().spans.push(Span::styled(cur, span.style));
        }
    }
    rows
}

/// Words to lines of `w` columns; a word longer than a line is cut.
fn wrap_text(s: &str, w: usize) -> Vec<String> {
    let w = w.max(1);
    let mut out = Vec::new();
    for para in s.split('\n') {
        let mut line = String::new();
        for word in para.split(' ') {
            if !line.is_empty() && width(&line) + 1 + width(word) > w {
                out.push(std::mem::take(&mut line));
            }
            if !line.is_empty() {
                line.push(' ');
            }
            for c in word.chars() {
                if width(&line) + c.width().unwrap_or(0) > w {
                    out.push(std::mem::take(&mut line));
                }
                line.push(c);
            }
        }
        out.push(line);
    }
    out
}

/// A line cut into rows of `w` columns, the rows after the first indented by `indent`.
fn wrap_hanging(line: &Line<'static>, w: usize, indent: usize) -> Vec<Line<'static>> {
    let w = w.max(indent + 8);
    let first = wrap_line(line, w);
    if first.len() <= 1 {
        return first;
    }
    // The first row as it is; the rest re-cut narrower, behind the indent.
    let mut rest = Line::default();
    for row in &first[1..] {
        rest.spans.extend(row.spans.iter().cloned());
    }
    let mut out = vec![first[0].clone()];
    for row in wrap_line(&rest, w - indent) {
        let mut spans = vec![Span::raw(" ".repeat(indent))];
        spans.extend(row.spans);
        out.push(Line::from(spans));
    }
    out
}

fn draw_output(f: &mut Frame, app: &mut App, area: Rect) {
    app.hits.output = area;
    let inner_w = area.width.saturating_sub(2) as usize;
    let inner_h = area.height.saturating_sub(2) as usize;
    let (lines, run_of) = app.log.lines();
    let run_of = run_of.map(str::to_string);
    let rows: Vec<Line> = lines.iter().flat_map(|l| wrap_line(l, inner_w)).collect();
    let max_scroll = rows.len().saturating_sub(inner_h);
    if app.log.scroll > max_scroll {
        app.log.scroll = max_scroll;
    }
    let end = rows.len() - app.log.scroll;
    let start = end.saturating_sub(inner_h);
    let mut shown: Vec<Line> = rows[start..end].to_vec();
    if rows.is_empty() {
        let msg = if app.log.id.is_none() {
            "Select a script, a service or a project script to see its output."
        } else if !app.log.has_log() {
            "No output yet: it shows here as it runs, whoever started it (here, the app, cortx run)."
        } else {
            "No output in this run."
        };
        shown = vec![Line::raw(""), Line::from(dim(format!("  {msg}")))];
    }
    let mut title = "Output".to_string();
    if app.log.all_runs {
        title.push_str(&format!(" · all {} runs", app.log.runs()));
    } else if let Some(w) = &run_of {
        title.push_str(&format!(" · run of {w}"));
        if app.log.runs() > 1 {
            title.push_str(&format!(" · a: all {}", app.log.runs()));
        }
    }
    if app.log.scroll > 0 {
        title.push_str(&format!(" · ↑{} — End follows", app.log.scroll));
    }
    f.render_widget(Paragraph::new(shown).block(block(title, app.focus == Focus::Output)), area);
}

fn draw_footer(f: &mut Frame, app: &App, area: Rect) {
    if let Some((msg, level, _)) = &app.toast {
        let style = match level {
            Level::Error => Style::default().fg(Color::White).bg(ERR),
            Level::Info => Style::default().fg(Color::Black).bg(ACCENT),
        };
        f.render_widget(Paragraph::new(Line::styled(format!(" {} ", fit(msg, area.width.saturating_sub(2) as usize)), style)), area);
        return;
    }
    let hints: &[(&str, &str)] = if app.filtering {
        &[("type", "filter"), ("↑↓", "move"), ("Enter", "done"), ("Esc", "clear")]
    } else {
        match app.selected() {
            Some(Item::Script(_)) => &[("Enter", "run…"), ("r", "run again"), ("s", "stop"), ("o", "folder"), ("y", "copy"), ("*", "fav"), ("/", "filter"), ("t", "tag"), ("?", "help"), ("q", "quit")],
            Some(Item::Project(_)) => &[("Enter", "open/close"), ("A", "start all"), ("S", "stop all"), ("o", "folder"), ("v", "VS Code"), ("/", "filter"), ("?", "help"), ("q", "quit")],
            Some(Item::Service { .. }) => &[("Enter", "start…"), ("r", "restart"), ("s", "stop"), ("A", "start all"), ("o", "folder"), ("y", "copy"), ("?", "help"), ("q", "quit")],
            Some(Item::ProjectScript { .. }) => &[("Enter", "run"), ("s", "stop"), ("o", "folder"), ("y", "copy"), ("?", "help"), ("q", "quit")],
            Some(Item::Running(_)) => &[("Enter", "go to it"), ("s", "stop"), ("o", "folder"), ("y", "copy"), ("?", "help"), ("q", "quit")],
            Some(Item::App(_)) => &[("Enter", "launch"), ("o", "config"), ("h", "homepage"), ("y", "copy"), ("*", "fav"), ("?", "help"), ("q", "quit")],
            Some(Item::Tool(_)) => &[("Enter", "location"), ("o", "config"), ("h", "homepage"), ("y", "copy"), ("*", "fav"), ("?", "help"), ("q", "quit")],
            Some(Item::Alias(_)) => &[("Enter", "copy"), ("*", "fav"), ("/", "filter"), ("?", "help"), ("q", "quit")],
            None => &[("←→", "tabs"), ("/", "filter"), ("?", "help"), ("q", "quit")],
        }
    };
    let mut spans = vec![Span::raw(" ")];
    let mut used = 1;
    for (k, what) in hints {
        let w = width(k) + width(what) + 3;
        if used + w > area.width as usize {
            break;
        }
        spans.push(Span::styled(k.to_string(), Style::default().fg(ACCENT)));
        spans.push(Span::raw(format!(" {what}  ")));
        used += w;
    }
    f.render_widget(Paragraph::new(Line::from(spans)), area);
}

fn draw_form(f: &mut Frame, form: &RunForm, area: Rect) {
    let w = 96.min(area.width.saturating_sub(4)).max(30);
    let inner = w.saturating_sub(4) as usize;
    let label_w = 16usize.min(inner / 3);
    let value_w = inner.saturating_sub(label_w + 4);
    let focused = form.focused();
    let mut lines: Vec<Line> = Vec::new();
    let mut focus_row = 0usize;

    let preview = form.preview();
    // What it runs, at the top.
    match &preview {
        Ok(run) => {
            for (i, l) in wrap_text(&run.display(), inner).into_iter().enumerate() {
                lines.push(Line::from(vec![if i == 0 { dim("$ ") } else { dim("  ") }, Span::styled(l, Style::default().fg(Color::White))]));
            }
            lines.push(Line::from(vec![dim("  in "), dim(tilde(&run.working_dir))]));
        }
        Err(e) => {
            for l in wrap_text(e, inner.saturating_sub(2)) {
                lines.push(Line::from(vec![Span::styled("! ", Style::default().fg(WARN)), Span::styled(l, Style::default().fg(WARN))]));
            }
        }
    }
    lines.push(Line::raw(""));

    for field in form.fields() {
        let is_focus = field == focused;
        if is_focus {
            focus_row = lines.len();
        }
        let editing = form.editing.as_ref().filter(|(f, _, _)| *f == field && is_focus).map(|(_, input, _)| input);
        let marker = if is_focus { Span::styled("▶ ", Style::default().fg(ACCENT)) } else { Span::raw("  ") };
        let label_style = if is_focus { Style::default().fg(ACCENT).add_modifier(Modifier::BOLD) } else { Style::default() };
        let value_span = |text: String, placeholder: bool| -> Span<'static> {
            if placeholder {
                dim(fit(&text, value_w))
            } else {
                Span::raw(fit(&text, value_w))
            }
        };
        let edit_spans = |input: &super::text::TextInput| -> Vec<Span<'static>> {
            let (shown, col) = input.view(value_w.saturating_sub(1));
            let chars: Vec<char> = shown.chars().collect();
            // The cursor: the character under it reversed.
            let mut before = String::new();
            let mut at = String::new();
            let mut after = String::new();
            let mut c = 0;
            for ch in chars {
                if c < col {
                    before.push(ch);
                } else if at.is_empty() {
                    at.push(ch);
                } else {
                    after.push(ch);
                }
                c += ch.width().unwrap_or(0);
            }
            if at.is_empty() {
                at.push(' ');
            }
            vec![
                Span::styled(before, Style::default().bg(Color::Rgb(40, 44, 52))),
                Span::styled(at, Style::default().add_modifier(Modifier::REVERSED)),
                Span::styled(after, Style::default().bg(Color::Rgb(40, 44, 52))),
            ]
        };
        match field {
            Field::Preset => {
                let name = form.preset_name().unwrap_or("none").to_string();
                lines.push(Line::from(vec![marker, Span::styled(format!("{:<label_w$}", "Preset"), label_style), Span::raw("  "), dim("◀ "), Span::styled(name, Style::default().fg(ACCENT)), dim(" ▶")]));
            }
            Field::Param(i) => {
                let p = &form.script.parameters[i];
                let on = form.is_on(i);
                let check = if p.required { Span::styled("● ", Style::default().fg(ACCENT)) } else if on { Span::styled("☑ ", Style::default().fg(OK)) } else { dim("☐ ") };
                let mut name = p.name.clone();
                if p.required {
                    name.push('*');
                }
                let mut spans = vec![marker, check, Span::styled(format!("{:<w$}", fit(&name, label_w.saturating_sub(2)), w = label_w.saturating_sub(2)), if on { label_style } else { label_style.fg(DIM) }), Span::raw("  ")];
                if let Some(input) = editing {
                    spans.extend(edit_spans(input));
                } else if p.param_type == ScriptParamType::Bool {
                    let v = form.value(i) == "true";
                    spans.push(if v { Span::styled("● on", Style::default().fg(OK)) } else { dim("○ off") });
                } else if p.param_type == ScriptParamType::Enum && !p.enum_values.is_empty() && p.nargs.is_none() {
                    let v = form.value(i);
                    spans.push(dim("◀ "));
                    spans.push(Span::styled(if v.is_empty() { "choose".into() } else { v }, Style::default().fg(ACCENT)));
                    spans.push(dim(format!(" ▶  {}", p.enum_values.join(" | "))));
                } else {
                    let v = form.value(i);
                    if v.is_empty() {
                        let hint = p.default_value.clone().map(|d| format!("({d})")).unwrap_or_else(|| match p.param_type {
                            ScriptParamType::Number => "a number".into(),
                            ScriptParamType::Path => "a path".into(),
                            ScriptParamType::Enum => p.enum_values.join(" "),
                            _ => "…".into(),
                        });
                        spans.push(value_span(hint, true));
                    } else {
                        spans.push(value_span(v, false));
                    }
                }
                if !on && !p.required {
                    spans.push(dim("  off"));
                }
                lines.push(Line::from(spans));
                // Its flag and description, under the focused one.
                if is_focus {
                    let flag = p.long_flag.clone().or(p.short_flag.clone()).unwrap_or_else(|| "positional".into());
                    let mut about = flag;
                    if let Some(d) = p.description.as_deref().filter(|d| !d.is_empty()) {
                        about = format!("{about} — {d}");
                    }
                    if p.nargs.is_some() {
                        about.push_str(" — several values, separated by spaces");
                    }
                    for l in wrap_text(&about, inner.saturating_sub(label_w + 4)) {
                        lines.push(Line::from(vec![Span::raw(" ".repeat(label_w + 4)), dim(l)]));
                    }
                }
            }
            Field::Extra => {
                let mut spans = vec![marker, Span::styled(format!("{:<label_w$}", "Extra args"), label_style), Span::raw("  ")];
                match editing {
                    Some(input) => spans.extend(edit_spans(input)),
                    None if form.choices.extra_args.is_empty() => spans.push(dim("none")),
                    None => spans.push(value_span(form.choices.extra_args.clone(), false)),
                }
                lines.push(Line::from(spans));
            }
            Field::Dir => {
                let (what, path) = match &form.choices.working_dir {
                    WorkingDirChoice::Script => ("the script's folder", form.own_dir()),
                    WorkingDirChoice::Here => ("here", form.here.clone()),
                    WorkingDirChoice::Path { path } => ("another folder", path.clone()),
                };
                lines.push(Line::from(vec![
                    marker,
                    Span::styled(format!("{:<label_w$}", "Runs in"), label_style),
                    Span::raw("  "),
                    dim("◀ "),
                    Span::styled(what, Style::default().fg(ACCENT)),
                    dim(" ▶  "),
                    dim(fit_left(&tilde(&path), value_w.saturating_sub(width(what) + 6))),
                ]));
            }
            Field::DirPath => {
                let mut spans = vec![marker, Span::styled(format!("{:<label_w$}", "  Folder"), label_style), Span::raw("  ")];
                match editing {
                    Some(input) => spans.extend(edit_spans(input)),
                    None => spans.push(value_span(match &form.choices.working_dir {
                        WorkingDirChoice::Path { path } => path.clone(),
                        _ => String::new(),
                    }, false)),
                }
                lines.push(Line::from(spans));
            }
            Field::Run => {
                lines.push(Line::raw(""));
                let style = if is_focus { Style::default().fg(Color::Black).bg(OK).add_modifier(Modifier::BOLD) } else { Style::default().fg(OK) };
                lines.push(Line::from(vec![marker, Span::styled("  ▶ Run  ", style), dim("   Ctrl+R runs from anywhere · Ctrl+D defaults · Esc closes")]));
                if is_focus {
                    focus_row = lines.len() - 1;
                }
            }
        }
    }
    let hint = if form.editing.is_some() {
        "typing — Enter/Tab next · Esc undo · Ctrl+U clear"
    } else {
        match focused {
            Field::Param(i) if form.script.parameters[i].param_type == ScriptParamType::Bool => "Space/Enter on/off",
            Field::Param(i) if !form.script.parameters[i].enum_values.is_empty() && form.script.parameters[i].nargs.is_none() => "←→ choose · Space on/off",
            Field::Param(_) => "type or Enter to edit · Space on/off",
            Field::Preset | Field::Dir => "←→ or Enter to change",
            _ => "↑↓ move · Enter",
        }
    };
    let max_h = area.height.saturating_sub(2);
    let h = (lines.len() as u16 + 3).min(max_h).max(6);
    let r = centered(area, w, h);
    // Scroll so the focused row shows.
    let visible = h.saturating_sub(3) as usize;
    let scroll = focus_row.saturating_sub(visible.saturating_sub(2)).min(lines.len().saturating_sub(visible));
    let shown: Vec<Line> = lines.into_iter().skip(scroll).take(visible).collect();
    let mut all = shown;
    all.push(Line::from(dim(format!("  {hint}"))));
    f.render_widget(Clear, r);
    f.render_widget(Paragraph::new(all).block(block(format!("Run {}", form.script.name), true)), r);
}

const HELP: &[(&str, &str)] = &[
    ("", "Moving"),
    ("↑ ↓  j k", "the list"),
    ("PgUp PgDn  g G", "a page, the top, the end"),
    ("← →  Tab  1–6", "the tabs"),
    ("/", "filter as you type (↑↓ still move, Enter keeps it, Esc clears)"),
    ("t", "only one tag"),
    ("f", "favorites only"),
    ("Esc", "clear the filter, then the tag, then favorites only"),
    ("", "Acting on the selected item"),
    ("Enter", "its action: the run form (scripts), start (services: their mode), run, launch (apps), open (tools), open/close (projects), copy (aliases)"),
    ("r", "run again as last time (scripts), restart (services)"),
    ("e", "the run form (scripts)"),
    ("s", "stop it — whoever started it (here, the app, cortx run)"),
    ("A  S", "start every service of the project, stop everything of it"),
    ("o", "open its folder (apps and tools: a config file)"),
    ("v", "open the project in VS Code"),
    ("h", "its homepage"),
    ("y", "copy its command (to the clipboard, through the terminal)"),
    ("*", "favorite or not"),
    ("double click", "its action too"),
    ("", "The output"),
    ("Shift+↑↓  J K  wheel", "scroll it"),
    ("End", "follow it again"),
    ("a", "every run kept in the log, not only the last"),
    ("c", "clear it from view (the log stays)"),
    ("", "The run form"),
    ("↑ ↓  Tab", "the fields"),
    ("type / Enter", "edit a value (Enter or Tab: next field, Esc: undo)"),
    ("Space", "a parameter on or off; a switch's value"),
    ("← →", "a choice, the preset, where it runs"),
    ("Enter on ▶ Run  Ctrl+R  F5", "run it"),
    ("Ctrl+D", "back to the defaults"),
    ("", "Where a script runs"),
    ("the script's folder", "its configured folder, else its file's, else here"),
    ("here", "the folder you started cortx in"),
    ("another folder", "one you type"),
    ("", "Quitting"),
    ("q  Ctrl+C", "quit — asked first when something started here still runs (it stops with the TUI)"),
    ("", "Text"),
    ("Shift+drag", "select text in most terminals (the TUI takes the mouse)"),
];

fn draw_help(f: &mut Frame, area: Rect, scroll: u16) {
    let w = 90.min(area.width.saturating_sub(4));
    let h = area.height.saturating_sub(2);
    let r = centered(area, w, h);
    let key_w = 26usize.min((w as usize) / 3);
    let text_w = (w as usize).saturating_sub(key_w + 6);
    let mut lines: Vec<Line> = Vec::new();
    for (k, v) in HELP {
        if k.is_empty() {
            if !lines.is_empty() {
                lines.push(Line::raw(""));
            }
            lines.push(Line::from(bold(v.to_string())));
            continue;
        }
        for (i, part) in wrap_text(v, text_w).into_iter().enumerate() {
            let key = if i == 0 { format!("  {:<key_w$}", k) } else { " ".repeat(key_w + 2) };
            lines.push(Line::from(vec![Span::styled(key, Style::default().fg(ACCENT)), Span::raw(part)]));
        }
    }
    let visible = h.saturating_sub(2) as usize;
    let max = lines.len().saturating_sub(visible) as u16;
    let scroll = scroll.min(max);
    f.render_widget(Clear, r);
    f.render_widget(
        Paragraph::new(lines).scroll((scroll, 0)).block(block(if max > 0 { "Help · ↑↓ scroll · Esc closes" } else { "Help · Esc closes" }, true)),
        r,
    );
}
