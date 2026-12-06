//! A one-line text field, and text measured by its width on screen.
//!
//! The cursor counts characters, never bytes: the old form indexed bytes
//! with a character count and panicked on the first accented letter.

use unicode_width::{UnicodeWidthChar, UnicodeWidthStr};

#[derive(Debug, Clone, Default)]
pub struct TextInput {
    chars: Vec<char>,
    /// In characters, `0..=len`.
    cursor: usize,
}

impl TextInput {
    pub fn new(text: &str) -> Self {
        let chars: Vec<char> = text.chars().collect();
        let cursor = chars.len();
        Self { chars, cursor }
    }

    pub fn text(&self) -> String {
        self.chars.iter().collect()
    }

    pub fn clear(&mut self) {
        self.chars.clear();
        self.cursor = 0;
    }

    pub fn insert(&mut self, c: char) {
        if c == '\n' || c == '\r' {
            return;
        }
        self.chars.insert(self.cursor, c);
        self.cursor += 1;
    }

    /// Pasted text: on one line (a newline would have ended the field).
    pub fn insert_str(&mut self, s: &str) {
        for c in s.chars() {
            self.insert(if c == '\n' || c == '\t' { ' ' } else { c });
        }
    }

    pub fn backspace(&mut self) {
        if self.cursor > 0 {
            self.cursor -= 1;
            self.chars.remove(self.cursor);
        }
    }

    pub fn delete(&mut self) {
        if self.cursor < self.chars.len() {
            self.chars.remove(self.cursor);
        }
    }

    /// Ctrl+W: the word before the cursor.
    pub fn delete_word(&mut self) {
        while self.cursor > 0 && self.chars[self.cursor - 1].is_whitespace() {
            self.backspace();
        }
        while self.cursor > 0 && !self.chars[self.cursor - 1].is_whitespace() {
            self.backspace();
        }
    }

    pub fn left(&mut self) {
        self.cursor = self.cursor.saturating_sub(1);
    }

    pub fn right(&mut self) {
        self.cursor = (self.cursor + 1).min(self.chars.len());
    }

    pub fn home(&mut self) {
        self.cursor = 0;
    }

    pub fn end(&mut self) {
        self.cursor = self.chars.len();
    }

    /// What shows in `width` columns, scrolled so the cursor is in it, and
    /// the cursor's column there.
    pub fn view(&self, width: usize) -> (String, usize) {
        let width = width.max(1);
        let before: String = self.chars[..self.cursor].iter().collect();
        let mut start = 0;
        let mut w = UnicodeWidthStr::width(before.as_str());
        // Keep the cursor visible: drop characters on the left until it fits.
        while w >= width && start < self.cursor {
            w -= self.chars[start].width().unwrap_or(0);
            start += 1;
        }
        let mut out = String::new();
        let mut used = 0;
        for c in &self.chars[start..] {
            let cw = c.width().unwrap_or(0);
            if used + cw > width {
                break;
            }
            out.push(*c);
            used += cw;
        }
        (out, w)
    }
}

/// Columns a text takes.
pub fn width(s: &str) -> usize {
    UnicodeWidthStr::width(s)
}

/// At most `max` columns, an ellipsis at the end when cut.
pub fn fit(s: &str, max: usize) -> String {
    if width(s) <= max {
        return s.to_string();
    }
    if max == 0 {
        return String::new();
    }
    let mut out = String::new();
    let mut used = 0;
    for c in s.chars() {
        let cw = c.width().unwrap_or(0);
        if used + cw + 1 > max {
            break;
        }
        out.push(c);
        used += cw;
    }
    out.push('…');
    out
}

/// At most `max` columns, cut on the left (paths: their end matters).
pub fn fit_left(s: &str, max: usize) -> String {
    if width(s) <= max {
        return s.to_string();
    }
    if max == 0 {
        return String::new();
    }
    let chars: Vec<char> = s.chars().collect();
    let mut out: Vec<char> = Vec::new();
    let mut used = 0;
    for c in chars.iter().rev() {
        let cw = c.width().unwrap_or(0);
        if used + cw + 1 > max {
            break;
        }
        out.push(*c);
        used += cw;
    }
    out.push('…');
    out.iter().rev().collect()
}

/// `~` for the home folder at the start of a path.
pub fn tilde(path: &str) -> String {
    let home = std::env::var(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).unwrap_or_default();
    if !home.is_empty() && path.starts_with(&home) {
        format!("~{}", &path[home.len()..])
    } else {
        path.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accents_and_wide_characters_do_not_break_the_field() {
        let mut t = TextInput::new("é");
        t.insert('à');
        t.left();
        t.left();
        t.insert('日');
        assert_eq!(t.text(), "日éà");
        t.backspace();
        t.delete();
        assert_eq!(t.text(), "à");
        t.insert_str("a\nb");
        assert_eq!(t.text(), "a bà");
    }

    #[test]
    fn the_view_keeps_the_cursor_in_sight() {
        let t = TextInput::new("abcdefghij");
        let (shown, col) = t.view(5);
        assert_eq!((shown.as_str(), col), ("ghij", 4));
        assert_eq!(fit("été en mer", 6), "été e…");
        assert_eq!(fit_left("/a/b/c/file.py", 8), "…file.py");
    }
}
