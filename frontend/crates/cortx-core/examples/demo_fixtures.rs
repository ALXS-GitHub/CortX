//! The backend's side of the README screenshots' demo
//! (`frontend/scripts/screenshots/`): the default settings, and every theme
//! — the bundled ones and the demo ones in `scripts/screenshots/themes` — as
//! the real theme store reads them, written as one JSON file the demo's
//! mocked Tauri serves.
//!
//!     cargo run -p cortx-core --example demo_fixtures -- <themes dir> <out.json>
use std::path::PathBuf;

use cortx_core::models::{AppSettings, TerminalConfig};
use cortx_core::terminal::ThemeStore;

fn main() {
    let mut args = std::env::args().skip(1);
    let themes_dir = PathBuf::from(args.next().expect("the demo themes folder"));
    let out = PathBuf::from(args.next().expect("the output file"));

    let store_dir = tempfile::tempdir().expect("a temporary folder");
    let store = ThemeStore::new(store_dir.path());
    let mut entries: Vec<PathBuf> = std::fs::read_dir(&themes_dir)
        .expect("the demo themes folder")
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().and_then(|x| x.to_str()) == Some("yaml"))
        .collect();
    entries.sort();
    for path in &entries {
        store.import_file(path).unwrap_or_else(|e| panic!("{}: {}", path.display(), e));
    }
    let summaries = store.list();
    let themes: serde_json::Map<String, serde_json::Value> = summaries
        .iter()
        .filter_map(|s| {
            let mut theme = serde_json::to_value(store.get(&s.key)?).ok()?;
            // The wallpaper as the demo serves it (by name, from the themes folder).
            if let Some(img) = theme.get_mut("background_image").and_then(|v| v.as_object_mut()) {
                if let Some(path) = img.get("path").and_then(|p| p.as_str()) {
                    let name = PathBuf::from(path).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
                    img.insert("path".into(), serde_json::Value::String(name));
                }
            }
            Some((s.key.clone(), theme))
        })
        .collect();

    let doc = serde_json::json!({
        "settings": AppSettings::default(),
        "terminalDefaults": TerminalConfig::default(),
        "themeList": summaries,
        "themes": themes,
    });
    std::fs::write(&out, serde_json::to_string_pretty(&doc).unwrap()).expect("the output file");
    println!("{} themes → {}", summaries.len(), out.display());
}
