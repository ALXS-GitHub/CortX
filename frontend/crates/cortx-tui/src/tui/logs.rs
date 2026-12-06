//! The output of what CortX runs, read from its log file
//! (`<data>/runtime/<id>.log`) — so the TUI shows a script's output whoever
//! started it: this TUI, the app, `cortx run -d`, the MCP server. Each run
//! starts with a dated line (`process_manager::RUN_MARK`); the current run
//! shows by default, every run kept in the file on demand.

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use ansi_to_tui::IntoText;
use cortx_core::process_manager::RUN_MARK;
use ratatui::text::Line;

/// How much of the end of a log is read: enough for thousands of lines.
const TAIL_BYTES: u64 = 768 * 1024;
/// Lines kept for the view.
const MAX_LINES: usize = 5000;

pub struct LogView {
    /// The entity whose log this is (a script's, a service's id).
    pub id: Option<String>,
    path: Option<PathBuf>,
    stamp: Option<(u64, SystemTime)>,
    /// Every run in the tail, oldest first: (when it started, its lines).
    runs: Vec<(String, Vec<Line<'static>>)>,
    /// Show every run, not only the last one.
    pub all_runs: bool,
    /// Lines up from the bottom (0: the end, following what comes).
    pub scroll: usize,
    /// The tail began in the middle of the file (older output not read).
    pub truncated: bool,
}

impl Default for LogView {
    fn default() -> Self {
        Self { id: None, path: None, stamp: None, runs: Vec::new(), all_runs: false, scroll: 0, truncated: false }
    }
}

impl LogView {
    /// Show this entity's log (nothing when `None`). A different one starts
    /// at its end.
    pub fn show(&mut self, id: Option<&str>, path: Option<PathBuf>) {
        if self.id.as_deref() != id {
            self.id = id.map(str::to_string);
            self.path = path;
            self.stamp = None;
            self.runs.clear();
            self.scroll = 0;
            self.truncated = false;
        }
        self.refresh();
    }

    /// Read the file again if it changed. Returns whether it did.
    pub fn refresh(&mut self) -> bool {
        let Some(path) = self.path.clone() else { return false };
        let stamp = std::fs::metadata(&path).ok().map(|m| (m.len(), m.modified().unwrap_or(SystemTime::UNIX_EPOCH)));
        if stamp == self.stamp {
            return false;
        }
        let grew = match (self.stamp, stamp) {
            (Some((old, _)), Some((new, _))) => new.saturating_sub(old) as usize,
            _ => 0,
        };
        self.stamp = stamp;
        let (text, truncated) = read_tail(&path);
        self.truncated = truncated;
        self.runs = split_runs(&text);
        // Scrolled up: stay on the same lines as more come in at the end.
        if self.scroll > 0 && grew > 0 {
            self.scroll += text[text.len().saturating_sub(grew)..].lines().count();
        }
        true
    }

    /// The lines to show, and the start of the run shown.
    pub fn lines(&self) -> (Vec<Line<'static>>, Option<&str>) {
        if self.all_runs {
            let mut out = Vec::new();
            for (when, lines) in &self.runs {
                if !when.is_empty() {
                    out.push(Line::styled(format!("── run of {when} ──"), ratatui::style::Style::default().fg(ratatui::style::Color::DarkGray)));
                }
                out.extend(lines.iter().cloned());
            }
            let n = out.len();
            return (out.split_off(n.saturating_sub(MAX_LINES)), None);
        }
        match self.runs.last() {
            Some((when, lines)) => (lines.clone(), Some(when.as_str()).filter(|w| !w.is_empty())),
            None => (Vec::new(), None),
        }
    }

    pub fn runs(&self) -> usize {
        self.runs.iter().filter(|(w, _)| !w.is_empty()).count()
    }

    pub fn has_log(&self) -> bool {
        self.path.as_deref().is_some_and(Path::exists)
    }

    /// Forget the shown output (the file stays): the view starts after it.
    pub fn clear(&mut self) {
        if let Some((_, lines)) = self.runs.last_mut() {
            lines.clear();
        }
        self.scroll = 0;
    }
}

fn read_tail(path: &Path) -> (String, bool) {
    let Ok(mut f) = File::open(path) else { return (String::new(), false) };
    let len = f.metadata().map(|m| m.len()).unwrap_or(0);
    let start = len.saturating_sub(TAIL_BYTES);
    if f.seek(SeekFrom::Start(start)).is_err() {
        return (String::new(), false);
    }
    let mut buf = Vec::new();
    let _ = f.take(TAIL_BYTES).read_to_end(&mut buf);
    let mut text = String::from_utf8_lossy(&buf).into_owned();
    if start > 0 {
        // From the first whole line.
        if let Some(i) = text.find('\n') {
            text.drain(..=i);
        }
    }
    (text, start > 0)
}

/// The runs in a log: split at each run's first line, each line's colours parsed.
fn split_runs(text: &str) -> Vec<(String, Vec<Line<'static>>)> {
    let mut runs: Vec<(String, Vec<Line<'static>>)> = vec![(String::new(), Vec::new())];
    for raw in text.lines() {
        if let Some(when) = raw.strip_prefix(RUN_MARK) {
            runs.push((when.trim().to_string(), Vec::new()));
            continue;
        }
        let line = parse_line(raw);
        runs.last_mut().unwrap().1.push(line);
    }
    if runs.len() > 1 && runs[0].1.is_empty() {
        runs.remove(0);
    }
    for (_, lines) in &mut runs {
        let n = lines.len();
        if n > MAX_LINES {
            lines.drain(..n - MAX_LINES);
        }
    }
    runs
}

/// A log line with its colours; a carriage return keeps what came last
/// (a progress bar's final state), tabs become spaces.
fn parse_line(raw: &str) -> Line<'static> {
    let raw = raw.rsplit('\r').find(|s| !s.is_empty()).unwrap_or("");
    let raw = raw.replace('\t', "    ");
    match raw.as_bytes().into_text() {
        Ok(text) => text.lines.into_iter().next().unwrap_or_default(),
        Err(_) => Line::raw(raw),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn runs_split_at_their_marks() {
        let text = format!("old\n{RUN_MARK}2026-12-06 10:00:00\nfirst\n{RUN_MARK}2026-12-06 11:00:00\nsecond\r\x1b[32mdone\x1b[0m\n");
        let runs = split_runs(&text);
        assert_eq!(runs.len(), 3);
        assert_eq!(runs[2].0, "2026-12-06 11:00:00");
        let last: String = runs[2].1[0].spans.iter().map(|s| s.content.as_ref()).collect();
        assert_eq!(last, "done");
    }
}
