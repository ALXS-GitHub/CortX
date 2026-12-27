//! The settings file, written by CortX (`src-tauri/src/cursors.rs`) and read
//! again here whenever it changes. Every field has a default, so an older
//! companion reads a newer file and the other way round.

use serde::Deserialize;
use std::path::PathBuf;
use std::time::SystemTime;

#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct Config {
    /// Off = the companion leaves.
    pub enabled: bool,
    /// The CortX it belongs to: gone, the companion removes itself.
    pub app: String,
    pub bunny: bool,
    /// Index in `COATS`.
    pub coat: usize,
    /// 1 = about 105 px tall at 100 %.
    pub bunny_size: f32,
    pub ribbon: bool,
    pub sparks: bool,
    pub waves: bool,
    pub elastic: bool,
    /// Step aside while the app in front fills its screen (games, videos).
    pub pause_fullscreen: bool,
    pub menu: Menu,
}

/// The tray menu's texts, in the app's language.
#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(default)]
pub struct Menu {
    pub open: String,
    pub pause: String,
    pub quit: String,
}

impl Default for Menu {
    fn default() -> Self {
        Self { open: "Open CortX".into(), pause: "Pause".into(), quit: "Quit".into() }
    }
}

impl Default for Config {
    fn default() -> Self {
        Self {
            enabled: false,
            app: String::new(),
            bunny: true,
            coat: 0,
            bunny_size: 1.0,
            ribbon: false,
            sparks: false,
            waves: false,
            elastic: false,
            pause_fullscreen: true,
            menu: Menu::default(),
        }
    }
}

impl Config {
    pub fn parse(text: &str) -> Option<Self> {
        let mut c: Config = serde_json::from_str(text.trim_start_matches('\u{feff}')).ok()?;
        c.coat = c.coat.min(COATS.len() - 1);
        c.bunny_size = if c.bunny_size.is_finite() { c.bunny_size.clamp(0.5, 2.5) } else { 1.0 };
        Some(c)
    }

    pub fn has_effect(&self) -> bool {
        self.ribbon || self.sparks || self.waves || self.elastic
    }
}

/// Fur, patches, scarf. The same list as the frontend's `COATS`.
pub const COATS: [[u32; 3]; 6] = [
    [0xf8ead6, 0xc98a55, 0xffd02e],
    [0xfbf8f4, 0xe9dcd2, 0xe8452c],
    [0x4b4a5e, 0x2c2b3b, 0xffd02e],
    [0xffe0df, 0xf08d98, 0xfff4d6],
    [0xece4ff, 0xa793e0, 0xffd02e],
    [0xe6f7ea, 0x7cc7a4, 0xff8a5c],
];

pub fn rgb(hex: u32) -> [f32; 4] {
    let c = |shift: u32| ((hex >> shift) & 255) as f32 / 255.0;
    [c(16), c(8), c(0), 1.0]
}

/// The file beside this program, with the last version of it that was read.
pub struct ConfigFile {
    path: PathBuf,
    stamp: Option<SystemTime>,
}

impl ConfigFile {
    pub fn new(path: PathBuf) -> Self {
        Self { path, stamp: None }
    }

    /// The settings, when the file changed since the last call. A file read
    /// while it is being written does not parse: it is read again next time.
    pub fn changed(&mut self) -> Option<Config> {
        let stamp = std::fs::metadata(&self.path).and_then(|m| m.modified()).ok()?;
        if self.stamp == Some(stamp) {
            return None;
        }
        let config = Config::parse(&std::fs::read_to_string(&self.path).ok()?)?;
        self.stamp = Some(stamp);
        Some(config)
    }

    pub fn exists(&self) -> bool {
        self.path.exists()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_and_unknown_fields_are_fine() {
        let c = Config::parse(r#"{"enabled":true,"sparks":true,"waves":true,"later":1}"#).unwrap();
        assert!(c.enabled && c.sparks && c.waves && !c.ribbon && c.bunny && c.pause_fullscreen);
        assert!(c.has_effect());
    }

    #[test]
    fn values_out_of_range_are_brought_back() {
        let c = Config::parse(r#"{"coat":99,"bunnySize":40}"#).unwrap();
        assert_eq!((c.coat, c.bunny_size), (COATS.len() - 1, 2.5));
    }

    #[test]
    fn half_a_file_is_not_settings() {
        assert!(Config::parse(r#"{"enabled":tr"#).is_none());
    }
}
