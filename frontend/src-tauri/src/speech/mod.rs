//! Reading aloud with a natural voice: small neural models run here, by
//! a program CortX downloads with them (`engine.rs`). The system's voices, as
//! the webview gives them, sound like robots on Windows: its good ones are
//! not among them.
//!
//! The webview asks for a sentence or two at a time (`speech_make`) and plays
//! the sound as it is made. How the models were chosen: `tools/voice-bench`.

pub(crate) mod engine;
mod stretch;

use crate::voice_download;
use cortx_core::voice::{self, VoiceFile};
use engine::Model;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, Instant};
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::{AppHandle, Emitter};
use tokio::sync::Notify;

#[derive(Serialize)]
pub struct SpeechVoice {
    id: &'static str,
    name: &'static str,
    /// The language it speaks, when it is only one.
    language: Option<&'static str>,
    woman: bool,
}

pub struct SpeechModel {
    id: &'static str,
    name: &'static str,
    maker: &'static str,
    /// The engine's name for it.
    family: &'static str,
    /// The first of a language is its default.
    voices: &'static [SpeechVoice],
    /// What a tone is called in the request. None: it has one way of speaking.
    tones: &'static [(&'static str, &'static str)],
    /// Free for anything but business.
    personal: bool,
    /// What the engine loads for each language.
    weights: &'static [(&'static str, &'static str)],
    /// path, source, path there, bytes, sha256
    files: &'static [(&'static str, &'static str, &'static str, u64, &'static str)],
}

/// At fixed revisions: the checksums are their files'.
const WEIGHTS_AT: &str = "https://huggingface.co/audio-cpp/audio.cpp-gguf/resolve/0dc9c9307387635eb7731ae879671026c6994824";
const PHONON_VOICES_AT: &str = "https://huggingface.co/gradium/phonon-voices/resolve/6eb682034a8b7ddf8b0cc14664975b93f1bcb403";

const LIBRA_VOICES: &[SpeechVoice] = &[
    SpeechVoice { id: "nina", name: "Nina", language: None, woman: true },
    SpeechVoice { id: "aliya", name: "Aliya", language: None, woman: true },
    SpeechVoice { id: "sofia", name: "Sofia", language: None, woman: true },
    SpeechVoice { id: "maya", name: "Maya", language: None, woman: true },
    SpeechVoice { id: "omar", name: "Omar", language: None, woman: false },
    SpeechVoice { id: "jon", name: "Jon", language: None, woman: false },
    SpeechVoice { id: "bob", name: "Bob", language: None, woman: false },
    SpeechVoice { id: "sam", name: "Sam", language: None, woman: false },
];

/// The phrases it was trained on. Without one it has no pace either, and
/// sounds like a children's story.
const LIBRA_TONES: &[(&str, &str)] = &[
    ("clear", "clear and informative"),
    ("warm", "warm"),
    ("cheerful", "cheerful"),
    ("calm", "calm"),
    ("serious", "serious"),
    ("documentary", "documentary"),
    ("wry", "wry"),
    ("tender", "tender"),
    ("excited", "excited"),
    ("dramatic", "dramatic"),
    ("whispering", "whispering"),
    ("sad", "sad"),
    ("frightened", "frightened"),
];

const PHONON_VOICES: &[SpeechVoice] = &[
    SpeechVoice { id: "helene", name: "Hélène", language: Some("fr"), woman: true },
    SpeechVoice { id: "noemie", name: "Noémie", language: Some("fr"), woman: true },
    SpeechVoice { id: "coralie", name: "Coralie", language: Some("fr"), woman: true },
    SpeechVoice { id: "tiphaine", name: "Tiphaine", language: Some("fr"), woman: true },
    SpeechVoice { id: "maelys", name: "Maëlys", language: Some("fr"), woman: true },
    SpeechVoice { id: "orianne", name: "Orianne", language: Some("fr"), woman: true },
    SpeechVoice { id: "solene", name: "Solène", language: Some("fr"), woman: true },
    SpeechVoice { id: "ninon", name: "Ninon", language: Some("fr"), woman: true },
    SpeechVoice { id: "lilou", name: "Lilou", language: Some("fr"), woman: true },
    SpeechVoice { id: "augustin", name: "Augustin", language: Some("fr"), woman: false },
    SpeechVoice { id: "arnaud", name: "Arnaud", language: Some("fr"), woman: false },
    SpeechVoice { id: "jules", name: "Jules", language: Some("fr"), woman: false },
    SpeechVoice { id: "baptiste", name: "Baptiste", language: Some("fr"), woman: false },
    SpeechVoice { id: "lucien", name: "Lucien", language: Some("fr"), woman: false },
    SpeechVoice { id: "marius", name: "Marius", language: Some("fr"), woman: false },
    SpeechVoice { id: "harper", name: "Harper", language: Some("en"), woman: true },
    SpeechVoice { id: "hadley", name: "Hadley", language: Some("en"), woman: true },
    SpeechVoice { id: "delia", name: "Delia", language: Some("en"), woman: true },
    SpeechVoice { id: "juniper", name: "Juniper", language: Some("en"), woman: true },
    SpeechVoice { id: "bryony", name: "Bryony", language: Some("en"), woman: true },
    SpeechVoice { id: "miles", name: "Miles", language: Some("en"), woman: false },
    SpeechVoice { id: "trevor", name: "Trevor", language: Some("en"), woman: false },
    SpeechVoice { id: "hugh", name: "Hugh", language: Some("en"), woman: false },
    SpeechVoice { id: "edwin", name: "Edwin", language: Some("en"), woman: false },
];

const PHONON_FILES: &[(&str, &str, &str, u64, &str)] = &[
    ("fr/phonon.gguf", WEIGHTS_AT, "Gradium-Phonon-GGUF/40m-fr/phonon-40m-fr-q8_0.gguf", 95_278_976, "659b36edb82884879cd2dea1386692158b76ff38045eb2064188512a2224aae8"),
    ("en/phonon.gguf", WEIGHTS_AT, "Gradium-Phonon-GGUF/40m-en/phonon-40m-en-q8_0.gguf", 95_281_792, "6e13f07a475e43184973ce214db523d60ac5c5d3abce2ffe8896630f2a0e5892"),
    ("fr/embeddings/helene.safetensors", PHONON_VOICES_AT, "voices/Vvakv7iWZCUrBooR.safetensors", 256136, "a8c97074fdb4044fc8da2873bdccd8b2a64beeedab859d241d5fc11c0c400aad"),
    ("fr/embeddings/noemie.safetensors", PHONON_VOICES_AT, "voices/FXxJ9mANRq6BCTX5.safetensors", 256136, "9f575447f6908727214c2a855e0e33a7c316e9360a0d8b66c6ccaa8f6e15dade"),
    ("fr/embeddings/coralie.safetensors", PHONON_VOICES_AT, "voices/ZeSg853xFACESHHI.safetensors", 256136, "21dd67c10f307aa48e1187f48159bb3d41b07d0cd17a3e6366efd508e6fe83a6"),
    ("fr/embeddings/tiphaine.safetensors", PHONON_VOICES_AT, "voices/0fvH6XAKvA748v2v.safetensors", 256136, "5646677e9cf4a517e8cc316f94a34e18fa987e224925d916d6fe13396579b95b"),
    ("fr/embeddings/maelys.safetensors", PHONON_VOICES_AT, "voices/s048cR1l2Jmu4k3B.safetensors", 256136, "f7b80c03210e3fd736de6596586305e9b7eb0e615047dd1cbb1b58fc3f92985f"),
    ("fr/embeddings/orianne.safetensors", PHONON_VOICES_AT, "voices/TUk4X11S6UytB3G6.safetensors", 256136, "cae40431c178258727313c8c4f7c037645ece7fc2f4287644cc7a7138ca4e90c"),
    ("fr/embeddings/solene.safetensors", PHONON_VOICES_AT, "voices/YhIHaAfQ0cQPDV9R.safetensors", 256136, "fbed904e1c25c3410db4adc28b8e27686c9fd9d61353a02a23bcd1a6da054280"),
    ("fr/embeddings/ninon.safetensors", PHONON_VOICES_AT, "voices/qtPlUYAZ4EJDuWMm.safetensors", 256136, "250af13c97fdc3519ccde9c8d5e1ae1953f8ad365fc7d736aa5eae2ad2e14473"),
    ("fr/embeddings/lilou.safetensors", PHONON_VOICES_AT, "voices/4iKxBtHBRzr1YOph.safetensors", 256136, "c93483af64a9dd990e42264d2b6bb68909fcdff66873945acf7701e501d6e849"),
    ("fr/embeddings/augustin.safetensors", PHONON_VOICES_AT, "voices/Tek4tJXiX6_yvXq7.safetensors", 256136, "0106f9a0d53685471695a76827f7912e6c890f21fea10b5e5160379da38ffe5b"),
    ("fr/embeddings/arnaud.safetensors", PHONON_VOICES_AT, "voices/aXMVwiUhITMrwPzd.safetensors", 256136, "22421f1fbb25d325eabc351500fed2e92c53b54facc4bc97ba3bc6cc6e75e42c"),
    ("fr/embeddings/jules.safetensors", PHONON_VOICES_AT, "voices/YKeBw3OV1RgpdhLh.safetensors", 256136, "16c1df0d46be869159d4a40c81b888eaa8dbc494045e57b24d293384149f008e"),
    ("fr/embeddings/baptiste.safetensors", PHONON_VOICES_AT, "voices/rqqeErpASHVQXHDd.safetensors", 256136, "cce882370d25a3c4d29cb226af218a44274674805e7091447d27d3ad61bb25b3"),
    ("fr/embeddings/lucien.safetensors", PHONON_VOICES_AT, "voices/LIv4NaG8ay4Mhqtd.safetensors", 256136, "4f7f904c976c0b493e9d42654dc81d4f9e686b986fbb3a7d511a7dcc41c7dea6"),
    ("fr/embeddings/marius.safetensors", PHONON_VOICES_AT, "voices/biuhvu17TxVKOcyy.safetensors", 256136, "a859356200a33faf75c591d24fc0fbb998aa66b53c2120f392ef6305d824ec9d"),
    ("en/embeddings/harper.safetensors", PHONON_VOICES_AT, "voices/4SZHfMpw-p46Ywgs.safetensors", 256136, "6b3da6e2d796a20c51af892c482bd6509fb88267a221aff83c870843dee2a123"),
    ("en/embeddings/hadley.safetensors", PHONON_VOICES_AT, "voices/bXwrkHhURL1VFJdG.safetensors", 256136, "a879938aa9a2df0a8220bdadef88137929f71e887bd91e7db205bd5fa11661d2"),
    ("en/embeddings/delia.safetensors", PHONON_VOICES_AT, "voices/nGzMHMPAWGaJFHOo.safetensors", 256136, "a0c3dcb91b2247eca56536be9ae8e8becc1c807b1136c5fe101552d6a155b24a"),
    ("en/embeddings/juniper.safetensors", PHONON_VOICES_AT, "voices/NIWIOv5vTi5eRMj8.safetensors", 256136, "444378eb06b7c492b86e8fc7d13e4db1a3c0cf3e68891a960bf6f0a41a13ef35"),
    ("en/embeddings/bryony.safetensors", PHONON_VOICES_AT, "voices/gfP44RlHwr2kEwk7.safetensors", 256136, "bcc207a73b7885e45b49ab633d3377a10158292e3a7cef9cd6764ad107f1cb9b"),
    ("en/embeddings/miles.safetensors", PHONON_VOICES_AT, "voices/d9XCyhjo4JhkHF1d.safetensors", 256136, "eab20e4f159b48cfbc01b1885804e24f681f80e7a64f909182763a4e3361bee8"),
    ("en/embeddings/trevor.safetensors", PHONON_VOICES_AT, "voices/0zLApsZfVLLNaEGl.safetensors", 256136, "dc1341c8937af5534e6bbcc5c0fc5e7c10312229b59061228074f93683fe2261"),
    ("en/embeddings/hugh.safetensors", PHONON_VOICES_AT, "voices/YyKcxPG7iIgS3jsK.safetensors", 256136, "3169d74b47a54d1eb15e4c243f56393abe9fe90c7e1c308ecf96ee67618b152a"),
    ("en/embeddings/edwin.safetensors", PHONON_VOICES_AT, "voices/zUCxzrOrugTSis03.safetensors", 256136, "ff1d0735b8b45710462b1d1f846da040f970c6eb62c7c2f36dbfb8e5bde74f1e"),
];

/// The best first: what reads aloud when you chose none is the first one here.
pub const MODELS: &[SpeechModel] = &[
    SpeechModel {
        id: "libra",
        name: "Libra",
        maker: "Libra-TTS",
        family: "libra_tts",
        voices: LIBRA_VOICES,
        tones: LIBRA_TONES,
        personal: false,
        weights: &[("", "libra.gguf")],
        files: &[("libra.gguf", WEIGHTS_AT, "Libra-TTS-GGUF/libra-tts-q8_0.gguf", 761_771_616, "3e6cf66008bae1bd03ac70131300d024cb300051dbed81649e028efa9d1fc740")],
    },
    SpeechModel {
        id: "phonon",
        name: "Phonon",
        maker: "Gradium",
        family: "gradium_phonon",
        voices: PHONON_VOICES,
        tones: &[],
        personal: true,
        weights: &[("fr", "fr/phonon.gguf"), ("en", "en/phonon.gguf")],
        files: PHONON_FILES,
    },
];

/// Those of before 1.0.45, taken away once one of these is there.
const RETIRED: &[&str] = &["supertonic-3", "supertonic-2", "pocket-fr"];

fn speech_dir() -> PathBuf {
    voice::voice_root().join("speech")
}

impl SpeechModel {
    fn dir(&self) -> PathBuf {
        speech_dir().join(self.id)
    }
    fn files(&self) -> Vec<VoiceFile> {
        self.files
            .iter()
            .map(|(path, at, there, size, sha)| VoiceFile { path: path.to_string(), url: format!("{at}/{there}"), entry: None, size: Some(*size), sha256: Some(sha.to_string()) })
            .collect()
    }
    fn missing(&self) -> Vec<VoiceFile> {
        let dir = self.dir();
        self.files().into_iter().filter(|f| !voice::files_present(&dir, std::slice::from_ref(f))).collect()
    }
    fn installed(&self) -> bool {
        engine::installed() && self.missing().is_empty()
    }
}

fn model(id: &str) -> Result<&'static SpeechModel, String> {
    MODELS.iter().find(|m| m.id == id).ok_or_else(|| format!("No voice model '{id}'."))
}

/// The weights' name in the engine: one per language, when they are apart.
fn weights_of(m: &'static SpeechModel, language: &str) -> Result<&'static str, String> {
    let of = m.weights.iter().find(|(l, _)| l.is_empty() || *l == language);
    of.map(|(_, file)| *file).ok_or_else(|| format!("{} does not speak '{language}'.", m.name))
}

/// Everything there is, for the engine.
fn loadable() -> Vec<Model> {
    let there = MODELS.iter().filter(|m| m.missing().is_empty());
    there.flat_map(|m| m.weights.iter().map(|(_, file)| Model { id: file, family: m.family, file: m.dir().join(file) })).collect()
}

// ---------------------------------------------------------------------------
// Downloading them
// ---------------------------------------------------------------------------

/// The model being downloaded: one at a time.
static INSTALLING: Mutex<Option<&'static str>> = Mutex::new(None);
static CANCEL: AtomicBool = AtomicBool::new(false);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpeechModelView {
    id: &'static str,
    name: &'static str,
    maker: &'static str,
    voices: &'static [SpeechVoice],
    tones: Vec<&'static str>,
    personal: bool,
    recommended: bool,
    /// What `tools/voice-bench` measured of it.
    bench: Option<serde_json::Value>,
    installed: bool,
    installing: bool,
    /// What is left to download, the engine with it; 0 where there is none for this system.
    download_bytes: u64,
}

/// Its line in the bench; Phonon is one model a language there.
fn bench(id: &str) -> Option<serde_json::Value> {
    let mut all = voice::bench_scores(id)?;
    if let Some(en) = voice::bench_scores(&format!("{id}-en")) {
        all["en"] = en["en"].clone();
    }
    Some(all)
}

#[tauri::command]
pub fn speech_models() -> Vec<SpeechModelView> {
    let installing = *INSTALLING.lock().unwrap();
    let engine = engine::archive();
    MODELS
        .iter()
        .map(|m| {
            let left: u64 = m.missing().iter().filter_map(|f| f.size).sum();
            let with = if engine::installed() { 0 } else { engine.as_ref().and_then(|a| a.size).unwrap_or(0) };
            SpeechModelView {
                id: m.id,
                name: m.name,
                maker: m.maker,
                voices: m.voices,
                tones: m.tones.iter().map(|(id, _)| *id).collect(),
                personal: m.personal,
                recommended: m.id == "libra",
                bench: bench(m.id),
                installed: m.installed(),
                installing: installing == Some(m.id),
                download_bytes: if engine.is_some() { left + with } else { 0 },
            }
        })
        .collect()
}

/// Downloads what is missing; `speech-download` says how far it is.
#[tauri::command]
pub async fn speech_install(app: AppHandle, id: String) -> Result<(), String> {
    let m = model(&id)?;
    {
        let mut now = INSTALLING.lock().unwrap();
        if let Some(other) = *now {
            return if other == m.id { Ok(()) } else { Err("Another voice is being downloaded.".into()) };
        }
        *now = Some(m.id);
    }
    CANCEL.store(false, Ordering::SeqCst);
    let mut told = Instant::now();
    let done = install(m, &mut |done, total| {
        if told.elapsed() > Duration::from_millis(200) {
            told = Instant::now();
            let _ = app.emit("speech-download", json!({ "id": m.id, "done": done, "total": total }));
        }
    })
    .await;
    *INSTALLING.lock().unwrap() = None;
    let _ = app.emit("speech-changed", ());
    match done {
        Err(e) if e == voice_download::CANCELLED => Ok(()),
        other => other,
    }
}

async fn install(m: &'static SpeechModel, tell: &mut (dyn FnMut(u64, u64) + Send)) -> Result<(), String> {
    let client = voice_download::client()?;
    let left = m.missing();
    let program = engine::archive().filter(|_| !engine::installed());
    let total: u64 = left.iter().chain(&program).filter_map(|f| f.size).sum();
    let mut before = 0;
    if let Some(p) = program {
        engine::install(&client, &CANCEL, &mut |n| tell(n, total)).await?;
        before += p.size.unwrap_or(0);
    }
    for f in left {
        voice_download::fetch(&client, &f, &m.dir(), &CANCEL, &mut |n| tell(before + n, total)).await?;
        before += f.size.unwrap_or(0);
    }
    for old in RETIRED {
        let _ = std::fs::remove_dir_all(speech_dir().join(old));
    }
    Ok(())
}

#[tauri::command]
pub fn speech_cancel_install() {
    CANCEL.store(true, Ordering::SeqCst);
}

/// The model only: the engine serves the others.
#[tauri::command]
pub fn speech_remove(app: AppHandle, id: String) -> Result<(), String> {
    let m = model(&id)?;
    // It holds its files open.
    engine::stop();
    let removed = match std::fs::remove_dir_all(m.dir()) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(()),
    };
    let _ = app.emit("speech-changed", ());
    removed
}

// ---------------------------------------------------------------------------
// Speaking
// ---------------------------------------------------------------------------

/// A sentence or two to say, and how.
#[derive(Deserialize)]
pub struct Line {
    model: String,
    voice: String,
    #[serde(default)]
    tone: String,
    #[serde(default)]
    pace: String,
    text: String,
    /// `fr`, `en`.
    language: String,
}

/// What the engine is asked. Never a name it was not given here: a voice is
/// also a file's name to it.
fn request(line: &Line) -> Result<Value, String> {
    let m = model(&line.model)?;
    let mut voices = m.voices.iter().filter(|v| v.language.is_none_or(|l| l == line.language));
    let first = voices.clone().next().ok_or_else(|| format!("{} does not speak '{}'.", m.name, line.language))?;
    let voice = voices.find(|v| v.id == line.voice).unwrap_or(first);
    // The same sentence is always said the same way.
    let mut options = json!({ "seed": 1 });
    if let Some((_, tone)) = m.tones.iter().find(|(id, _)| *id == line.tone) {
        options["style"] = json!(tone);
        if let "slow" | "fast" = line.pace.as_str() {
            options["pace"] = json!(line.pace);
        }
    }
    let mut ask = json!({
        "model": weights_of(m, &line.language)?,
        "input": line.text,
        "voice": voice.id,
        "response_format": "pcm",
        "stream_format": "audio",
        "options": options,
    });
    // Those of one language refuse to be told which.
    if m.weights.iter().any(|(l, _)| l.is_empty()) {
        ask["language"] = json!(line.language);
    }
    Ok(ask)
}

/// What is being said, by the window's number for it, and how to stop it.
static SAYING: LazyLock<Mutex<HashMap<String, Arc<Notify>>>> = LazyLock::new(Default::default);

/// Say a line: `sound` gets it as it is made, 16-bit mono at 24 kHz. Ends with
/// the sound, or at `speech_stop(id)`, with how many bytes it sent: the last
/// ones can reach the window after this answer does.
#[tauri::command]
pub async fn speech_make(id: String, line: Line, rate: f32, sound: Channel<InvokeResponseBody>) -> Result<u64, String> {
    let m = model(&line.model)?;
    if !m.installed() {
        return Err(format!("{} is not downloaded (Settings > Agents > Voice).", m.name));
    }
    let ask = request(&line)?;
    let stop = Arc::new(Notify::new());
    SAYING.lock().unwrap().insert(id.clone(), stop.clone());
    let mut sent = 0;
    let done = engine::say(&loadable(), ask, rate.clamp(0.5, 2.0), &stop, &mut |pcm| {
        sent += pcm.len() as u64;
        sound.send(InvokeResponseBody::Raw(pcm)).is_ok()
    })
    .await;
    SAYING.lock().unwrap().remove(&id);
    match done {
        Err(e) if e != engine::STOPPED => Err(e),
        _ => Ok(sent),
    }
}

#[tauri::command]
pub fn speech_stop(id: String) {
    if let Some(stop) = SAYING.lock().unwrap().get(&id) {
        stop.notify_one();
    }
}

/// An answer to read is on its way: the model is loaded meanwhile, so that it
/// speaks at once (the first time, Libra takes some seconds).
#[tauri::command]
pub async fn speech_warm(mut line: Line) -> Result<(), String> {
    if !model(&line.model)?.installed() {
        return Ok(());
    }
    line.text = "Ok.".into();
    engine::say(&loadable(), request(&line)?, 1.0, &Notify::new(), &mut |_| true).await
}

/// CortX is leaving.
pub fn quit() {
    engine::stop();
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(model: &str, voice: &str, tone: &str, pace: &str, language: &str) -> Line {
        Line { model: model.into(), voice: voice.into(), tone: tone.into(), pace: pace.into(), language: language.into(), text: "Oui.".into() }
    }

    #[test]
    fn what_the_engine_is_asked() {
        let r = request(&line("libra", "omar", "clear", "fast", "fr")).unwrap();
        assert_eq!((&r["model"], &r["voice"], &r["language"]), (&json!("libra.gguf"), &json!("omar"), &json!("fr")));
        assert_eq!(r["options"], json!({ "seed": 1, "style": "clear and informative", "pace": "fast" }));
        // No tone, no pace: it refuses one alone.
        assert_eq!(request(&line("libra", "nina", "", "fast", "en")).unwrap()["options"], json!({ "seed": 1 }));
        assert_eq!(request(&line("libra", "nina", "calm", "normal", "en")).unwrap()["options"], json!({ "seed": 1, "style": "calm" }));
        // A voice of the language, whatever was asked.
        let r = request(&line("phonon", "../../x", "calm", "fast", "fr")).unwrap();
        assert_eq!((&r["model"], &r["voice"], r.get("language")), (&json!("fr/phonon.gguf"), &json!("helene"), None));
        assert_eq!(r["options"], json!({ "seed": 1 }));
        assert_eq!(request(&line("phonon", "helene", "", "", "en")).unwrap()["voice"], "harper");
        assert!(request(&line("phonon", "helene", "", "", "de")).is_err() && request(&line("x", "", "", "", "fr")).is_err());
    }

    #[test]
    fn the_catalog_holds_together() {
        for m in MODELS {
            for f in m.files() {
                assert!(f.url.starts_with("https://") && f.sha256.unwrap().len() == 64, "{}", f.path);
            }
            for (_, file) in m.weights {
                assert!(m.files.iter().any(|f| f.0 == *file));
            }
            for v in m.voices {
                assert!(v.language.is_none_or(|l| m.files.iter().any(|f| f.0 == format!("{l}/embeddings/{}.safetensors", v.id))), "{}", v.id);
            }
        }
    }

    /// Downloads them all where CortX looks for them (1 GB, network).
    #[tokio::test]
    #[ignore]
    async fn downloads_for_real() {
        for m in MODELS {
            let (mut last, mut all) = (0, 0);
            install(m, &mut |done, total| {
                assert!(done >= last && done <= total, "{done} after {last}, of {total}");
                (last, all) = (done, total);
            })
            .await
            .unwrap();
            assert!(m.installed() && last == all, "{last} of {all}");
        }
    }

    /// With the engine and the models CortX downloaded (`SPEECH_OUT`: where the
    /// sounds go). `cargo test --lib speech:: -- --ignored --nocapture`.
    #[tokio::test]
    #[ignore]
    async fn speaks_for_real() {
        for m in MODELS.iter().filter(|m| m.installed()) {
            for v in m.voices {
                let language = v.language.unwrap_or("fr");
                let mut l = line(m.id, v.id, "clear", "fast", language);
                l.text = if language == "fr" { "C'est envoyé à la session Zorg. Elle lance les tests, et je te dis quand c'est fini." } else { "It is sent to the Zorg session. It runs the tests, and I will tell you when it is done." }.into();
                let (begun, mut first, mut pcm) = (Instant::now(), None, Vec::new());
                engine::say(&loadable(), request(&l).unwrap(), 1.0, &Notify::new(), &mut |b| {
                    first.get_or_insert(begun.elapsed());
                    pcm.extend(b);
                    true
                })
                .await
                .unwrap();
                let seconds = pcm.len() as f32 / 2.0 / engine::RATE as f32;
                let loud = pcm.chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]]).unsigned_abs()).max().unwrap();
                eprintln!("{} {}: {seconds:.1} s of sound, first in {:?}, all in {:?}, peak {loud}", m.id, v.id, first.unwrap(), begun.elapsed());
                if let Ok(out) = std::env::var("SPEECH_OUT") {
                    std::fs::write(PathBuf::from(out).join(format!("{}-{}.pcm", m.id, v.id)), &pcm).unwrap();
                }
                assert!((2.0..12.0).contains(&seconds) && loud > 1_500);
            }
        }
        // Stopped midway: it ends at once, and speaks again after.
        if let Some(m) = MODELS.iter().find(|m| m.installed()) {
            let ask = request(&line(m.id, "", "clear", "fast", "fr")).unwrap();
            assert_eq!(engine::say(&loadable(), ask.clone(), 1.0, &Notify::new(), &mut |_| false).await, Err(engine::STOPPED.to_string()));
            engine::say(&loadable(), ask, 1.5, &Notify::new(), &mut |_| true).await.unwrap();
        }
        quit();
    }
}
