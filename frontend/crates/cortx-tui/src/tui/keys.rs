//! Keys and the mouse. The same key does the same thing on every tab:
//!
//! - `↑↓` / `j k` move, `PgUp PgDn` / `Home End` (`g G`) jump; `←→`/`Tab` change tab (`1`–`6` too)
//! - `Enter` the item's action (run form, start, launch, open, fold a project)
//! - `r` run again as last time / restart, `s` stop, `o` open its folder,
//!   `v` VS Code, `h` homepage, `y` copy its command, `*` favorite
//! - `/` filter (as you type, the arrows still move), `t` tag, `f` favorites only
//! - `Shift+↑↓` or the wheel scroll the output, `End` follows it again,
//!   `a` every run's output, `c` clears it from view
//! - `?` help, `q` quit

use crossterm::event::{KeyCode as K, KeyEvent, KeyModifiers as M, MouseButton, MouseEvent, MouseEventKind};

use super::app::{App, ConfirmThen, Focus, Overlay, Tab};
use super::form::FormOutcome;

pub fn paste(app: &mut App, text: &str) {
    match app.overlay.as_mut() {
        Some(Overlay::Form(form)) => form.paste(text),
        None if app.filtering => {
            app.filters.entry(app.tab).or_default().insert_str(text);
            app.sync_log();
        }
        _ => {}
    }
}

pub fn key(app: &mut App, k: KeyEvent) {
    let ctrl = k.modifiers.contains(M::CONTROL);
    if ctrl && k.code == K::Char('c') && app.overlay.is_none() && !app.filtering {
        return app.ask_quit();
    }
    match app.overlay.take() {
        Some(Overlay::Form(mut form)) => {
            match form.key(k) {
                FormOutcome::Stay => app.overlay = Some(Overlay::Form(form)),
                FormOutcome::Close => {}
                FormOutcome::Run => {
                    let issues = cortx_core::run_prep::problems(&form.script, &form.choices);
                    if issues.is_empty() {
                        let (script, choices) = (form.script.clone(), form.choices.clone());
                        app.run_script(&script, &choices);
                    } else {
                        app.toast(issues.join("; "), super::app::Level::Error);
                        app.overlay = Some(Overlay::Form(form));
                    }
                }
            }
            return;
        }
        Some(Overlay::Pick(mut pick)) => {
            match k.code {
                K::Esc | K::Char('q') => {}
                K::Up | K::Char('k') => {
                    pick.selected = pick.selected.saturating_sub(1);
                    app.overlay = Some(Overlay::Pick(pick));
                }
                K::Down | K::Char('j') => {
                    pick.selected = (pick.selected + 1).min(pick.options.len().saturating_sub(1));
                    app.overlay = Some(Overlay::Pick(pick));
                }
                K::Enter => {
                    if let Some((_, value)) = pick.options.get(pick.selected).cloned() {
                        app.picked(pick.then, value);
                    }
                }
                _ => app.overlay = Some(Overlay::Pick(pick)),
            }
            return;
        }
        Some(Overlay::Confirm(c)) => {
            match k.code {
                K::Enter | K::Char('y') => match c.then {
                    ConfirmThen::Quit => app.quit = true,
                },
                K::Esc | K::Char('n') | K::Char('q') => {}
                _ => app.overlay = Some(Overlay::Confirm(c)),
            }
            return;
        }
        Some(Overlay::Help { scroll }) => {
            match k.code {
                K::Esc | K::Char('q') | K::Char('?') => {}
                K::Down | K::Char('j') => app.overlay = Some(Overlay::Help { scroll: scroll.saturating_add(1) }),
                K::Up | K::Char('k') => app.overlay = Some(Overlay::Help { scroll: scroll.saturating_sub(1) }),
                K::PageDown | K::Char(' ') => app.overlay = Some(Overlay::Help { scroll: scroll.saturating_add(10) }),
                K::PageUp => app.overlay = Some(Overlay::Help { scroll: scroll.saturating_sub(10) }),
                _ => app.overlay = Some(Overlay::Help { scroll }),
            }
            return;
        }
        None => {}
    }

    // Typing a filter: letters go to it, the arrows still move the selection.
    if app.filtering {
        let input = app.filters.entry(app.tab).or_default();
        match k.code {
            K::Esc => {
                input.clear();
                app.filtering = false;
            }
            K::Enter => {
                app.filtering = false;
                // Enter on the only match: its action.
                if app.rows().len() == 1 {
                    app.activate();
                }
            }
            K::Backspace => input.backspace(),
            K::Delete => input.delete(),
            K::Left => input.left(),
            K::Right => input.right(),
            K::Char('w') if ctrl => input.delete_word(),
            K::Char('u') if ctrl => input.clear(),
            K::Up => app.move_selection(-1),
            K::Down => app.move_selection(1),
            K::PageUp => app.move_selection(-10),
            K::PageDown => app.move_selection(10),
            K::Char(c) if !ctrl => input.insert(c),
            _ => {}
        }
        app.sync_log();
        return;
    }

    let shift = k.modifiers.contains(M::SHIFT);
    match k.code {
        K::Char('q') => app.ask_quit(),
        K::Char('?') | K::F(1) => app.overlay = Some(Overlay::Help { scroll: 0 }),
        K::Char(c @ '1'..='6') => app.set_tab(Tab::ALL[(c as u8 - b'1') as usize]),
        K::Tab | K::Right if !shift => {
            let i = Tab::ALL.iter().position(|t| *t == app.tab).unwrap_or(0);
            app.set_tab(Tab::ALL[(i + 1) % Tab::ALL.len()]);
        }
        K::BackTab | K::Left => {
            let i = Tab::ALL.iter().position(|t| *t == app.tab).unwrap_or(0);
            app.set_tab(Tab::ALL[(i + Tab::ALL.len() - 1) % Tab::ALL.len()]);
        }
        // The output.
        K::Up if shift => scroll_output(app, 3),
        K::Down if shift => scroll_output(app, -3),
        K::Char('K') => scroll_output(app, 3),
        K::Char('J') => scroll_output(app, -3),
        K::End => app.log.scroll = 0,
        K::Char('a') => {
            app.log.all_runs = !app.log.all_runs;
            app.log.scroll = 0;
        }
        K::Char('c') => app.log.clear(),
        // The list.
        K::Up | K::Char('k') => app.move_selection(-1),
        K::Down | K::Char('j') => app.move_selection(1),
        K::PageUp => app.move_selection(-10),
        K::PageDown => app.move_selection(10),
        K::Home | K::Char('g') => app.select_index(0),
        K::Char('G') => app.select_index(usize::MAX),
        K::Enter => app.activate(),
        K::Char('e') => {
            if let Some(super::app::Item::Script(id)) = app.selected() {
                app.open_form(&id);
            }
        }
        K::Char('r') | K::Char('R') => app.quick_run(),
        K::Char('s') => app.stop_selected(),
        K::Char('A') => app.start_all(),
        K::Char('S') => app.stop_all_of_project(),
        K::Char('o') => app.open_selected(),
        K::Char('v') => app.open_in_editor(),
        K::Char('h') => app.open_homepage(),
        K::Char('y') => app.copy_command(),
        K::Char('*') => app.toggle_favorite(),
        K::Char('/') => app.filtering = true,
        K::Char('t') => app.open_tag_picker(),
        K::Char('f') => {
            app.favorites_only = !app.favorites_only;
            app.sync_log();
        }
        K::Esc => {
            // Back out: the filter, then the tag, then favorites only.
            if !app.filter_text(app.tab).is_empty() {
                app.filters.remove(&app.tab);
            } else if app.tag.is_some() {
                app.tag = None;
            } else {
                app.favorites_only = false;
            }
            app.sync_log();
        }
        _ => {}
    }
}

fn scroll_output(app: &mut App, lines: isize) {
    app.focus = Focus::Output;
    app.log.scroll = (app.log.scroll as isize + lines).max(0) as usize;
}

/// Returns whether to draw again.
pub fn mouse(app: &mut App, m: MouseEvent) -> bool {
    let inside = |r: ratatui::layout::Rect| m.column >= r.x && m.column < r.x + r.width && m.row >= r.y && m.row < r.y + r.height;
    match m.kind {
        MouseEventKind::ScrollUp | MouseEventKind::ScrollDown => {
            let up = matches!(m.kind, MouseEventKind::ScrollUp);
            if app.overlay.is_some() {
                return false;
            }
            if inside(app.hits.output) {
                scroll_output(app, if up { 3 } else { -3 });
            } else if inside(app.hits.list) {
                app.move_selection(if up { -1 } else { 1 });
            } else {
                return false;
            }
            true
        }
        MouseEventKind::Down(MouseButton::Left) => {
            if app.overlay.is_some() {
                return false;
            }
            if let Some((_, tab)) = app.hits.tabs.iter().find(|(r, _)| inside(*r)).cloned() {
                app.set_tab(tab);
                return true;
            }
            let l = app.hits.list;
            if inside(l) && m.row > l.y && m.row < l.y + l.height - 1 {
                let i = app.hits.list_offset + (m.row - l.y - 1) as usize;
                if i >= app.rows().len() {
                    return false;
                }
                app.select_index(i);
                app.focus = Focus::List;
                // A double click: its action.
                let now = std::time::Instant::now();
                let double = app.hits.last_click.is_some_and(|(row, at)| row == i && now.duration_since(at).as_millis() < 400);
                app.hits.last_click = if double { None } else { Some((i, now)) };
                if double {
                    app.activate();
                }
                return true;
            }
            if inside(app.hits.output) {
                app.focus = Focus::Output;
                return true;
            }
            false
        }
        _ => false,
    }
}
