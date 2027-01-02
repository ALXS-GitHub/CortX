//! Local voice models (Settings > Agents > Voice, the **Local** dictation
//! mode): which models there are, where their files go, which are installed.
//!
//! - The **catalog** is CortX's own (`resources/voice-models.yaml`, built in)
//!   merged with yours (`<data>/voice/models.yaml`, synced with the rest of
//!   the data): an entry of yours with the id of a built-in one replaces it,
//!   `hidden: true` takes it out of the list, a new id adds a model. An agent
//!   can add a model by editing that file (`cortx voice models add`), with no
//!   new version of CortX — as long as its `engine` is one CortX runs.
//! - The **files** live in the local data folder, outside the synced data
//!   (models weigh hundreds of MB): `<local data>/CortX/voice/models/<id>/`,
//!   and what an engine needs besides (ONNX Runtime) in
//!   `<local data>/CortX/voice/runtime/<component id>/`.
//!
//! Downloading and running are the app's (`src-tauri/src/voice_local.rs`);
//! this module only knows the catalog and the disk.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

/// The built-in catalog.
pub const BUILTIN_CATALOG: &str = include_str!("../resources/voice-models.yaml");

/// The engines CortX can run, and the component each one needs. A model of
/// another engine is listed, but cannot be installed.
pub const ENGINES: &[(&str, Option<&str>)] = &[("parakeet", Some("onnxruntime")), ("whisper", None), ("nemotron", Some("onnxruntime")), ("gguf", None), ("audiocpp", None)];

/// The engines whose models are realtime: built to write out speech as it
/// comes (streaming), rather than a recording once it is whole.
pub const REALTIME_ENGINES: &[&str] = &["nemotron"];

/// Whether an engine's models are realtime (streaming).
pub fn engine_realtime(engine: &str) -> bool {
    REALTIME_ENGINES.contains(&engine)
}

/// Whether a model is realtime: its own `realtime`, else its engine's.
pub fn model_realtime(model: &VoiceModel) -> bool {
    model.realtime.unwrap_or_else(|| engine_realtime(&model.engine))
}

/// Whether a model can be chosen for realtime (or offline) dictation: some do both.
pub fn model_serves(model: &VoiceModel, realtime: bool) -> bool {
    model.both || model_realtime(model) == realtime
}

/// How CortX's own models did, in `tools/voice-bench`: what the settings show beside them.
pub const BENCH_SCORES: &str = include_str!("../../../../tools/voice-bench/scores.json");

/// The scores of one model of the bench, as they are in its file.
pub fn bench_scores(id: &str) -> Option<serde_json::Value> {
    static SCORES: std::sync::OnceLock<serde_json::Value> = std::sync::OnceLock::new();
    let all = SCORES.get_or_init(|| serde_json::from_str(BENCH_SCORES).unwrap_or_default());
    all["models"].get(id).filter(|m| m.get("untested").is_none()).cloned()
}

/// Which lines of the bench a model is.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct VoiceBench {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub offline: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub realtime: Option<String>,
    /// The bench heard the same model in another file format.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub close: bool,
}

/// How a realtime Parakeet or Nemotron cuts the sound (milliseconds): the
/// less it waits for what comes next, the sooner the words, the more mistakes.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
pub struct VoiceStream {
    pub left_ms: i32,
    pub chunk_ms: i32,
    pub right_ms: i32,
}

/// One file of a model or a component.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct VoiceFile {
    /// Where it goes, relative to the model's folder.
    pub path: String,
    /// Where it comes from (https).
    pub url: String,
    /// The file inside a zip archive at `url` (a NuGet package), read from it alone.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub entry: Option<String>,
    /// Its size in bytes (of the file itself, not the archive).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
    /// Checked once downloaded, when given.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sha256: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct VoiceModel {
    pub id: String,
    #[serde(default)]
    pub name: String,
    /// `parakeet`, `whisper`, `nemotron`, `gguf`, `audiocpp` (see `ENGINES`).
    #[serde(default)]
    pub engine: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub description: String,
    /// ISO codes, or `multilingual`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub languages: Vec<String>,
    /// `int8`, `fp32`… (Parakeet: which of its files to load).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub quantization: Option<String>,
    /// Memory once loaded, MB (an estimate).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ram_mb: Option<u64>,
    /// Words wrong, % (indicative).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub wer: Option<f32>,
    /// × real time (indicative).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub speed: Option<f32>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub recommended: bool,
    /// `realtime` or `offline`: recommended for that one only, when it serves `both`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recommended_for: Option<String>,
    /// Built for streaming (it writes out speech as it comes). None: as its
    /// engine is (`nemotron` is; a `gguf` model says it itself).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub realtime: Option<bool>,
    /// It does both: realtime, and a recording once it is whole.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub both: bool,
    /// `audiocpp`: what audio.cpp calls its family (`fluid_speech`…).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub family: Option<String>,
    /// `audiocpp`: how it is told the language: `code` (fr), `name` (French),
    /// none: it finds it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub language_as: Option<String>,
    /// It is given the user's words as a hint. Some models do worse with them:
    /// only those that say so, and a `whisper` unless it says not (`takes_words`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub vocabulary: Option<bool>,
    /// `gguf`, realtime: how it cuts the sound.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stream: Option<VoiceStream>,
    /// The model whose files it uses (the same model, set another way).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub files_of: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub license: Option<String>,
    /// Free, but not for business.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub personal: bool,
    /// Its lines in `tools/voice-bench`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bench: Option<VoiceBench>,
    /// In your catalog: take a built-in model with this id out of the list.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub hidden: bool,
    #[serde(default)]
    pub files: Vec<VoiceFile>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct VoiceComponent {
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub description: String,
    /// The engines that need it.
    #[serde(default)]
    pub engines: Vec<String>,
    /// Its files, per platform (`windows-x86_64`, `macos-aarch64`…).
    #[serde(default)]
    pub platforms: BTreeMap<String, Vec<VoiceFile>>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct VoiceCatalog {
    #[serde(default)]
    pub models: Vec<VoiceModel>,
    #[serde(default)]
    pub components: Vec<VoiceComponent>,
}

/// Where a model of the merged catalog comes from.
#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum CatalogSource {
    Builtin,
    /// Yours, a new model.
    User,
    /// Yours, replacing a built-in one.
    Override,
}

/// This platform, as the catalog names it.
pub fn current_platform() -> String {
    format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH)
}

/// The component an engine needs (`onnxruntime` for Parakeet), if any.
pub fn engine_component(engine: &str) -> Option<&'static str> {
    ENGINES.iter().find(|(e, _)| *e == engine).and_then(|(_, c)| *c)
}

pub fn engine_supported(engine: &str) -> bool {
    ENGINES.iter().any(|(e, _)| *e == engine)
}

/// Your catalog file: `<data>/voice/models.yaml`.
pub fn user_catalog_path(app_dir: &Path) -> PathBuf {
    app_dir.join("voice").join("models.yaml")
}

/// The local folder for the files: `<local data>/CortX/voice`.
pub fn voice_root() -> PathBuf {
    match directories::BaseDirs::new() {
        Some(base) => base.data_local_dir().join("CortX").join("voice"),
        None => PathBuf::from("CortX").join("voice"),
    }
}

pub fn models_dir(root: &Path) -> PathBuf {
    root.join("models")
}

pub fn model_dir(root: &Path, id: &str) -> PathBuf {
    models_dir(root).join(id)
}

/// Whether a model is given the user's words as a hint.
pub fn takes_words(model: &VoiceModel) -> bool {
    model.vocabulary.unwrap_or(model.engine == "whisper")
}

/// Where a model's files are: its own folder, or that of the model it shares them with.
pub fn files_dir(root: &Path, model: &VoiceModel) -> PathBuf {
    model_dir(root, model.files_of.as_deref().filter(|id| valid_id(id)).unwrap_or(&model.id))
}

pub fn runtime_dir(root: &Path, component_id: &str) -> PathBuf {
    root.join("runtime").join(component_id)
}

/// Parse a catalog document: a whole catalog (`models:` / `components:`), a
/// list of models, or one model.
pub fn parse_catalog(text: &str) -> Result<VoiceCatalog, String> {
    if text.trim().is_empty() {
        return Ok(VoiceCatalog::default());
    }
    let value: serde_yaml::Value = serde_yaml::from_str(text).map_err(|e| e.to_string())?;
    let catalog = match &value {
        serde_yaml::Value::Sequence(_) => VoiceCatalog {
            models: serde_yaml::from_value(value).map_err(|e| e.to_string())?,
            components: Vec::new(),
        },
        serde_yaml::Value::Mapping(m) if m.contains_key("models") || m.contains_key("components") => {
            serde_yaml::from_value(value).map_err(|e| e.to_string())?
        }
        serde_yaml::Value::Mapping(_) => VoiceCatalog {
            models: vec![serde_yaml::from_value(value).map_err(|e| e.to_string())?],
            components: Vec::new(),
        },
        _ => return Err("Expected a catalog (models: / components:), a list of models, or one model.".into()),
    };
    Ok(catalog)
}

fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 80 && id.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.')) && !id.starts_with('.')
}

fn valid_rel_path(path: &str) -> bool {
    let p = Path::new(path);
    !path.is_empty()
        && !p.is_absolute()
        && !path.contains('\\')
        && p.components().all(|c| matches!(c, std::path::Component::Normal(_)))
}

fn check_files(owner: &str, files: &[VoiceFile]) -> Result<(), String> {
    for f in files {
        if !valid_rel_path(&f.path) {
            return Err(format!("{owner}: '{}' is not a plain relative path", f.path));
        }
        if !f.url.starts_with("https://") {
            return Err(format!("{owner}: '{}' must be downloaded over https", f.url));
        }
        if let Some(sha) = &f.sha256 {
            if sha.len() != 64 || !sha.chars().all(|c| c.is_ascii_hexdigit()) {
                return Err(format!("{owner}: the sha256 of '{}' is not 64 hex digits", f.path));
            }
        }
    }
    Ok(())
}

/// What is wrong with a model entry, if anything (a hidden one only needs its id).
pub fn validate_model(m: &VoiceModel) -> Result<(), String> {
    if !valid_id(&m.id) {
        return Err(format!("'{}' is not a valid id (letters, digits, - _ .)", m.id));
    }
    if m.hidden {
        return Ok(());
    }
    if m.name.trim().is_empty() {
        return Err(format!("{}: a name is needed", m.id));
    }
    if m.engine.trim().is_empty() {
        return Err(format!("{}: an engine is needed ({})", m.id, ENGINES.iter().map(|(e, _)| *e).collect::<Vec<_>>().join(", ")));
    }
    if m.files.is_empty() {
        return Err(format!("{}: no files", m.id));
    }
    check_files(&m.id, &m.files)
}

pub fn validate_component(c: &VoiceComponent) -> Result<(), String> {
    if !valid_id(&c.id) {
        return Err(format!("'{}' is not a valid id", c.id));
    }
    for (platform, files) in &c.platforms {
        check_files(&format!("{} ({platform})", c.id), files)?;
    }
    Ok(())
}

/// The built-in catalog with yours over it. Entries of yours that do not
/// hold are left out and said in the warnings.
pub fn merge_catalogs(builtin: VoiceCatalog, user: VoiceCatalog) -> (Vec<(VoiceModel, CatalogSource)>, Vec<VoiceComponent>, Vec<String>) {
    let mut warnings = Vec::new();
    let mut models: Vec<(VoiceModel, CatalogSource)> = builtin.models.into_iter().map(|m| (m, CatalogSource::Builtin)).collect();
    for m in user.models {
        if let Err(e) = validate_model(&m) {
            warnings.push(e);
            continue;
        }
        match models.iter().position(|(b, _)| b.id == m.id) {
            Some(i) if m.hidden => {
                models.remove(i);
            }
            Some(i) => models[i] = (m, CatalogSource::Override),
            None if m.hidden => {}
            None => models.push((m, CatalogSource::User)),
        }
    }
    let mut components = builtin.components;
    for c in user.components {
        if let Err(e) = validate_component(&c) {
            warnings.push(e);
            continue;
        }
        match components.iter().position(|b| b.id == c.id) {
            Some(i) => components[i] = c,
            None => components.push(c),
        }
    }
    (models, components, warnings)
}

/// The merged catalog: built-in, then yours from `<data>/voice/models.yaml`.
pub fn load_catalog(app_dir: &Path) -> (Vec<(VoiceModel, CatalogSource)>, Vec<VoiceComponent>, Vec<String>) {
    let builtin = parse_catalog(BUILTIN_CATALOG).unwrap_or_default();
    let path = user_catalog_path(app_dir);
    let (user, mut early) = match std::fs::read_to_string(&path) {
        Ok(text) => match parse_catalog(&text) {
            Ok(c) => (c, Vec::new()),
            Err(e) => (VoiceCatalog::default(), vec![format!("{}: {e}", path.display())]),
        },
        Err(_) => (VoiceCatalog::default(), Vec::new()),
    };
    let (models, components, mut warnings) = merge_catalogs(builtin, user);
    early.append(&mut warnings);
    (models, components, early)
}

/// The component of an engine that fits this platform: its id and its files
/// here (None: there is none for this platform).
pub fn component_for<'a>(components: &'a [VoiceComponent], engine: &str, platform: &str) -> Option<(&'a VoiceComponent, &'a [VoiceFile])> {
    let wanted = engine_component(engine)?;
    components
        .iter()
        .filter(|c| c.id == wanted || c.id.starts_with(&format!("{wanted}-")) || c.engines.iter().any(|e| e == engine))
        .find_map(|c| c.platforms.get(platform).map(|files| (c, files.as_slice())))
}

/// Whether the files are all there (at their size, when it is known).
pub fn files_present(dir: &Path, files: &[VoiceFile]) -> bool {
    !files.is_empty()
        && files.iter().all(|f| match std::fs::metadata(dir.join(&f.path)) {
            Ok(meta) => meta.is_file() && f.size.map_or(true, |s| meta.len() == s),
            Err(_) => false,
        })
}

/// Bytes a folder takes on disk (recursively).
pub fn dir_size(dir: &Path) -> u64 {
    walkdir::WalkDir::new(dir)
        .into_iter()
        .filter_map(Result::ok)
        .filter(|e| e.file_type().is_file())
        .filter_map(|e| e.metadata().ok())
        .map(|m| m.len())
        .sum()
}

/// What the model's files weigh, from the catalog (None when a size is missing).
pub fn download_size(files: &[VoiceFile]) -> Option<u64> {
    files.iter().map(|f| f.size).sum()
}

/// Add models (and components) to your catalog, replacing those with the
/// same id. Returns the ids written.
pub fn add_to_user_catalog(app_dir: &Path, text: &str) -> Result<Vec<String>, String> {
    let incoming = parse_catalog(text)?;
    for m in &incoming.models {
        validate_model(m)?;
    }
    for c in &incoming.components {
        validate_component(c)?;
    }
    let path = user_catalog_path(app_dir);
    let mut current = match std::fs::read_to_string(&path) {
        Ok(t) => parse_catalog(&t)?,
        Err(_) => VoiceCatalog::default(),
    };
    let mut ids = Vec::new();
    for m in incoming.models {
        ids.push(m.id.clone());
        match current.models.iter().position(|x| x.id == m.id) {
            Some(i) => current.models[i] = m,
            None => current.models.push(m),
        }
    }
    for c in incoming.components {
        ids.push(c.id.clone());
        match current.components.iter().position(|x| x.id == c.id) {
            Some(i) => current.components[i] = c,
            None => current.components.push(c),
        }
    }
    write_user_catalog(&path, &current)?;
    Ok(ids)
}

/// Take an entry out of your catalog (a built-in model comes back as it was).
pub fn remove_from_user_catalog(app_dir: &Path, id: &str) -> Result<bool, String> {
    let path = user_catalog_path(app_dir);
    let Ok(text) = std::fs::read_to_string(&path) else { return Ok(false) };
    let mut current = parse_catalog(&text)?;
    let before = current.models.len() + current.components.len();
    current.models.retain(|m| m.id != id);
    current.components.retain(|c| c.id != id);
    if current.models.len() + current.components.len() == before {
        return Ok(false);
    }
    write_user_catalog(&path, &current)?;
    Ok(true)
}

fn write_user_catalog(path: &Path, catalog: &VoiceCatalog) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let body = serde_yaml::to_string(catalog).map_err(|e| e.to_string())?;
    let text = format!(
        "# Your local voice models, over CortX's own (`cortx docs`, Local voice models).\n# An entry with the id of a built-in model replaces it; `hidden: true` takes it out.\n{body}"
    );
    std::fs::write(path, text).map_err(|e| e.to_string())
}

/// Delete a model's files.
pub fn remove_model_files(root: &Path, id: &str) -> std::io::Result<bool> {
    if !valid_id(id) {
        return Ok(false);
    }
    let dir = model_dir(root, id);
    if !dir.exists() {
        return Ok(false);
    }
    std::fs::remove_dir_all(dir)?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_builtin_catalog_holds() {
        let c = parse_catalog(BUILTIN_CATALOG).unwrap();
        for realtime in [true, false] {
            assert!(c.models.iter().any(|m| m.recommended && model_serves(m, realtime)));
        }
        for m in &c.models {
            validate_model(m).unwrap();
            assert!(engine_supported(&m.engine), "{}", m.engine);
            assert!(download_size(&m.files).is_some() || m.files.iter().any(|f| f.size.is_none()));
            assert_eq!(m.family.is_some(), m.engine == "audiocpp", "{}", m.id);
            // What it shares is the same files.
            if let Some(of) = &m.files_of {
                assert_eq!(&c.models.iter().find(|o| &o.id == of).unwrap().files, &m.files, "{}", m.id);
            }
            for id in m.bench.iter().flat_map(|b| b.offline.iter().chain(&b.realtime)) {
                assert!(bench_scores(id).is_some(), "{}: '{id}' has no scores in tools/voice-bench", m.id);
            }
        }
        for comp in &c.components {
            validate_component(comp).unwrap();
        }
        // Parakeet's runtime exists for the platforms CortX ships on.
        for p in ["windows-x86_64", "macos-aarch64", "linux-x86_64"] {
            assert!(component_for(&c.components, "parakeet", p).is_some(), "{p}");
        }
        assert!(component_for(&c.components, "whisper", "windows-x86_64").is_none());
    }

    #[test]
    fn your_words_only_where_they_help() {
        let c = parse_catalog(
            r#"
models:
  - { id: w, name: W, engine: whisper, files: [{ path: a.bin, url: "https://example.com/a" }] }
  - { id: w-no, name: W, engine: whisper, vocabulary: false, files: [{ path: a.bin, url: "https://example.com/a" }] }
  - { id: g, name: G, engine: gguf, files: [{ path: a.gguf, url: "https://example.com/a" }] }
  - { id: g-yes, name: G, engine: gguf, vocabulary: true, files: [{ path: a.gguf, url: "https://example.com/a" }] }
"#,
        )
        .unwrap();
        assert_eq!(c.models.iter().map(takes_words).collect::<Vec<_>>(), [true, false, false, true]);
    }

    #[test]
    fn yours_over_the_builtin_one() {
        let builtin = parse_catalog(BUILTIN_CATALOG).unwrap();
        let user = parse_catalog(
            r#"
models:
  - id: whisper-base
    hidden: true
  - id: parakeet-v3
    name: My Parakeet
    engine: parakeet
    files: [{ path: a.onnx, url: "https://example.com/a.onnx" }]
  - id: mine
    name: Mine
    engine: whisper
    files: [{ path: m.bin, url: "https://example.com/m.bin", size: 10 }]
  - id: bad
    name: Bad
    engine: whisper
    files: [{ path: ../escape.bin, url: "https://example.com/x" }]
"#,
        )
        .unwrap();
        let (models, _, warnings) = merge_catalogs(builtin, user);
        assert!(!models.iter().any(|(m, _)| m.id == "whisper-base"));
        assert_eq!(models.iter().find(|(m, _)| m.id == "parakeet-v3").unwrap().1, CatalogSource::Override);
        assert_eq!(models.iter().find(|(m, _)| m.id == "mine").unwrap().1, CatalogSource::User);
        assert!(!models.iter().any(|(m, _)| m.id == "bad"));
        assert_eq!(warnings.len(), 1);
    }

    #[test]
    fn one_model_or_a_list() {
        let one = parse_catalog("id: x\nname: X\nengine: whisper\nfiles: [{path: x.bin, url: 'https://e.com/x'}]\n").unwrap();
        assert_eq!(one.models.len(), 1);
        let list = parse_catalog("- id: x\n  name: X\n  engine: whisper\n  files: []\n").unwrap();
        assert_eq!(list.models.len(), 1);
        assert!(validate_model(&list.models[0]).is_err());
        assert!(parse_catalog("").unwrap().models.is_empty());
    }

    #[test]
    fn add_and_remove_in_your_catalog() {
        let dir = std::env::temp_dir().join(format!("cortx-voice-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let ids = add_to_user_catalog(&dir, "id: x\nname: X\nengine: whisper\nfiles: [{path: x.bin, url: 'https://e.com/x', size: 3}]\n").unwrap();
        assert_eq!(ids, vec!["x"]);
        add_to_user_catalog(&dir, "id: x\nname: X2\nengine: whisper\nfiles: [{path: x.bin, url: 'https://e.com/x'}]\n").unwrap();
        let (models, _, _) = load_catalog(&dir);
        assert_eq!(models.iter().find(|(m, _)| m.id == "x").unwrap().0.name, "X2");
        assert!(add_to_user_catalog(&dir, "id: y\nname: Y\nengine: whisper\nfiles: [{path: /abs, url: 'https://e.com/x'}]\n").is_err());
        assert!(remove_from_user_catalog(&dir, "x").unwrap());
        assert!(!remove_from_user_catalog(&dir, "x").unwrap());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn files_on_disk() {
        let dir = std::env::temp_dir().join(format!("cortx-voice-files-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("a.bin"), b"abc").unwrap();
        let f = |size| VoiceFile { path: "a.bin".into(), url: "https://e.com".into(), entry: None, size, sha256: None };
        assert!(files_present(&dir, &[f(Some(3))]));
        assert!(!files_present(&dir, &[f(Some(4))]));
        assert!(files_present(&dir, &[f(None)]));
        assert_eq!(dir_size(&dir), 3);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
