//! The orchestrator's ear: waiting for the wake word, then taking down what
//! you say.
//!
//! **Waiting.** One thread reads the microphone. Silero VAD says when there
//! is a voice at all; only then does openWakeWord's speech embedding run, and
//! its output is compared with your recordings (`cortx_core::wake`). Nothing
//! is kept and nothing leaves the computer: no speech is written down before
//! the wake word.
//!
//! **Taking down**, one of:
//! - *CortX's dictation*: the orchestrator's own model (Settings >
//!   Orchestrator), its words shown as you say them when it is a live one.
//! - *Quick write* (Claude Desktop, Windows), not the default: its key is held for you as long
//!   as you speak. Its text goes where the cursor is, or to the clipboard
//!   when there is nowhere to type. So: when a text field has the focus, the
//!   bubble takes the keyboard for the time of the dictation and gives it
//!   back; when none has, nothing takes the focus and the text is read off the
//!   clipboard, which then gets back what it held.
//! - *Web*: the webview's recognition, run by the bubble. *Built-in*: the
//!   system's dictation, typing into the bubble's field.
//!
//! CortX's dictation takes over when one of the last three gives nothing back.
//!
//! **Pauses.** A silence of `pause_ms` ends a passage. What was understood is
//! shown, and listening goes on for `continue_ms`: speak again and it is added;
//! stay silent and the whole is sent (or, when you ask for it, it waits for
//! the send word).
//!
//! **Taking it back.** The wake word is the one thing to remember. Over an
//! answer read aloud, the reading waits while you speak: it stops if you said
//! something and goes on if you did not. While you dictate, said alone between
//! two silences, it means "I go on": all is kept and you have more time. It
//! never throws anything away: only a cancel word does, said last, after a
//! pause or right after the wake word. While a message is being tidied up
//! or sent, it comes back before you, to add to it (`LEAVING`). What is read
//! can hold your word too: on Windows, the speakers are listened to as well,
//! and a word that comes from them is not you (`Echo`).

use crate::commands::AppState;
use crate::voice_download;
use crate::voice_local::{self, to_16k};
use cortx_core::orchestrator::{called_off, closing_passages, Heard, OrchestratorSettings, RIGHT_CTRL};
use cortx_core::voice::{self, VoiceFile};
use cortx_core::wake::{Aloneness, End, Endpoint, Frame, Said, WakeWord, HOP, WINDOW};
use ort::session::Session;
use ort::value::Tensor;
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::{BTreeMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};

pub const BUBBLE: &str = "orchestrator-bubble";

// ---------------------------------------------------------------------------
// The models
// ---------------------------------------------------------------------------

fn file(path: &str, url: &str, size: u64, sha256: &str) -> VoiceFile {
    VoiceFile { path: path.into(), url: url.into(), entry: None, size: Some(size), sha256: Some(sha256.into()) }
}

/// Three small networks, about 5 MB. The first two are Google's speech
/// embedding as openWakeWord packages it (Apache 2.0), the third Silero VAD (MIT).
fn model_files() -> Vec<VoiceFile> {
    const OWW: &str = "https://github.com/dscripka/openWakeWord/releases/download/v0.5.1";
    vec![
        file("melspectrogram.onnx", &format!("{OWW}/melspectrogram.onnx"), 1_087_958, "ba2b0e0f8b7b875369a2c89cb13360ff53bac436f2895cced9f479fa65eb176f"),
        file("embedding_model.onnx", &format!("{OWW}/embedding_model.onnx"), 1_326_578, "70d164290c1d095d1d4ee149bc5e00543250a7316b59f31d056cff7bd3075c1f"),
        file(
            "silero_vad.onnx",
            "https://raw.githubusercontent.com/snakers4/silero-vad/v5.1.2/src/silero_vad/data/silero_vad.onnx",
            2_327_524,
            "2623a2953f6ff3d2c1e61740c6cdb7168133479b267dfef114a4a3cc5bdd788f",
        ),
    ]
}

/// On this machine only, never in the data folder that is backed up: your voice is in it.
fn ear_dir() -> PathBuf {
    voice::voice_root().join("ear")
}

fn runtime(app: &AppHandle) -> Result<(PathBuf, Vec<VoiceFile>), String> {
    let (_, components, _) = voice::load_catalog(app.state::<AppState>().storage.app_dir());
    let (c, files) = voice::component_for(&components, "parakeet", &voice::current_platform()).ok_or("ONNX Runtime is not available for this system.")?;
    Ok((voice::runtime_dir(&voice::voice_root(), &c.id), files.to_vec()))
}

fn installed(app: &AppHandle) -> bool {
    voice::files_present(&ear_dir(), &model_files()) && runtime(app).is_ok_and(|(d, f)| voice::files_present(&d, &f))
}

struct Networks {
    mel: Session,
    embedding: Session,
    vad: Session,
    vad_state: Vec<f32>,
    vad_context: Vec<f32>,
}

/// Silero's own step: 32 ms.
const VAD_STEP: usize = 512;
const VAD_CONTEXT: usize = 64;

impl Networks {
    fn load(dir: &Path) -> Result<Self, String> {
        let open = |name: &str| -> Result<Session, String> {
            // One thread each: they run all day, in the background.
            Session::builder()
                .and_then(|b| Ok(b.with_intra_threads(1)?.with_inter_threads(1)?))
                .map_err(|e| e.to_string())?
                .commit_from_file(dir.join(name))
                .map_err(|e| format!("{name}: {e}"))
        };
        Ok(Self {
            mel: open("melspectrogram.onnx")?,
            embedding: open("embedding_model.onnx")?,
            vad: open("silero_vad.onnx")?,
            vad_state: vec![0.0; 256],
            vad_context: vec![0.0; VAD_CONTEXT],
        })
    }

    /// The embedding of the last [`WINDOW`] samples given.
    fn embed(&mut self, audio: &[f32]) -> Result<Frame, String> {
        let e = |e: ort::Error| e.to_string();
        // openWakeWord's scale: 16-bit samples, as numbers.
        let x: Vec<f32> = audio[audio.len() - WINDOW..].iter().map(|s| s * 32767.0).collect();
        let out = self.mel.run(ort::inputs![Tensor::from_array(([1usize, WINDOW], x)).map_err(e)?]).map_err(e)?;
        let (_, mel) = out[0].try_extract_tensor::<f32>().map_err(e)?;
        const NEED: usize = 76 * 32;
        if mel.len() < NEED {
            return Err(format!("{} mel values, {NEED} expected", mel.len()));
        }
        let m: Vec<f32> = mel[mel.len() - NEED..].iter().map(|v| v / 10.0 + 2.0).collect();
        drop(out);
        let out = self.embedding.run(ort::inputs![Tensor::from_array(([1usize, 76, 32, 1], m)).map_err(e)?]).map_err(e)?;
        let (_, v) = out[0].try_extract_tensor::<f32>().map_err(e)?;
        Ok(v.to_vec())
    }

    /// How likely a voice is in these 32 ms.
    fn voice(&mut self, step: &[f32]) -> Result<f32, String> {
        let e = |e: ort::Error| e.to_string();
        let mut x = self.vad_context.clone();
        x.extend_from_slice(step);
        self.vad_context = step[step.len() - VAD_CONTEXT..].to_vec();
        let out = self
            .vad
            .run(ort::inputs![
                "input" => Tensor::from_array(([1usize, VAD_CONTEXT + VAD_STEP], x)).map_err(e)?,
                "state" => Tensor::from_array(([2usize, 1, 128], self.vad_state.clone())).map_err(e)?,
                "sr" => Tensor::from_array(((), vec![16_000i64])).map_err(e)?,
            ])
            .map_err(e)?;
        let p = out["output"].try_extract_tensor::<f32>().map_err(e)?.1[0];
        self.vad_state = out["stateN"].try_extract_tensor::<f32>().map_err(e)?.1.to_vec();
        Ok(p)
    }
}

fn networks(app: &AppHandle) -> Result<Networks, String> {
    if !installed(app) {
        return Err("The wake word's models are not downloaded (Settings > Orchestrator).".into());
    }
    voice_local::ensure_ort(&runtime(app)?.0)?;
    Networks::load(&ear_dir())
}

/// Voice or not, with some hold so that a word's soft middle stays in it.
fn is_voice(p: f32, was: bool) -> bool {
    p >= if was { 0.35 } else { 0.5 }
}

// ---------------------------------------------------------------------------
// Your words
// ---------------------------------------------------------------------------

/// `wake`, or `send`: said to send at once.
fn word_path(dir: &Path, kind: &str) -> Result<PathBuf, String> {
    match kind {
        "wake" | "send" => Ok(dir.join(format!("word-{kind}.json"))),
        _ => Err(format!("No word '{kind}'.")),
    }
}

fn load_word(kind: &str) -> Option<WakeWord> {
    let text = std::fs::read_to_string(word_path(&ear_dir(), kind).ok()?).ok()?;
    serde_json::from_str(&text).ok()
}

/// What was recorded and not yet made into a word.
#[derive(Default)]
struct Draft {
    wake: Vec<Vec<Frame>>,
    send: Vec<Vec<Frame>>,
    ordinary: Vec<Vec<Frame>>,
}

impl Draft {
    fn of(&mut self, kind: &str) -> &mut Vec<Vec<Frame>> {
        if kind == "send" { &mut self.send } else { &mut self.wake }
    }
}

fn draft() -> &'static Mutex<Draft> {
    static D: OnceLock<Mutex<Draft>> = OnceLock::new();
    D.get_or_init(Default::default)
}

/// Where the voice is in a recording (samples), from Silero.
fn voiced(n: &mut Networks, audio: &[f32]) -> Result<Option<(usize, usize)>, String> {
    let (mut first, mut last, mut was) = (None, 0, false);
    for (i, step) in audio.chunks_exact(VAD_STEP).enumerate() {
        was = is_voice(n.voice(step)?, was);
        if was {
            first.get_or_insert(i * VAD_STEP);
            last = (i + 1) * VAD_STEP;
        }
    }
    Ok(first.map(|f| (f, last)))
}

/// Embeddings every 80 ms, the last one at the end of `audio`, as many as fit in `from..`.
fn embeddings(n: &mut Networks, audio: &[f32], from: usize) -> Result<Vec<Frame>, String> {
    let mut padded = vec![0.0f32; WINDOW];
    padded.extend_from_slice(audio);
    let end = padded.len();
    let count = (audio.len().saturating_sub(from)) / HOP + 1;
    (0..count).rev().map(|i| n.embed(&padded[..end - i * HOP])).collect()
}

/// The word alone: from its first sound to just after its last.
fn word_frames(n: &mut Networks, audio: &[f32]) -> Result<Vec<Frame>, String> {
    let (start, end) = voiced(n, audio)?.ok_or("Nothing was heard. Check the microphone, and say the word.")?;
    let end = (end + 1_600).min(audio.len());
    embeddings(n, &audio[..end], start + HOP)
}

fn record(ms: u64, mut on: impl FnMut(&[f32]) -> bool) -> Result<Vec<f32>, String> {
    let (tx, rx) = mpsc::channel::<Vec<f32>>();
    let (stream, rate) = voice_local::open_microphone(move |mono| drop(tx.send(mono.collect())), |e| log::warn!("ear: microphone: {e}"))?;
    let (mut raw, until) = (Vec::new(), Instant::now() + Duration::from_millis(ms));
    while Instant::now() < until {
        if let Ok(chunk) = rx.recv_timeout(Duration::from_millis(100)) {
            raw.extend_from_slice(&chunk);
            if on(&chunk) {
                break;
            }
        }
    }
    drop(stream);
    if raw.is_empty() {
        return Err("The microphone gave no sound.".into());
    }
    Ok(to_16k(&raw, rate))
}

fn level(chunk: &[f32]) -> f32 {
    (chunk.iter().map(|s| s * s).sum::<f32>() / chunk.len().max(1) as f32).sqrt()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WordView {
    recorded: bool,
    usable: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EarStatus {
    installed: bool,
    download_bytes: u64,
    quick_write: bool,
    wake: WordView,
    send: WordView,
    /// Waiting for the wake word now.
    listening: bool,
    error: Option<String>,
}

fn last_error() -> &'static Mutex<Option<String>> {
    static E: OnceLock<Mutex<Option<String>>> = OnceLock::new();
    E.get_or_init(|| Mutex::new(None))
}

static WAITING: AtomicBool = AtomicBool::new(false);

#[tauri::command]
pub fn ear_status(app: AppHandle) -> EarStatus {
    let missing = |dir: &Path, files: &[VoiceFile]| if voice::files_present(dir, files) { 0 } else { files.iter().filter_map(|f| f.size).sum::<u64>() };
    let view = |kind| load_word(kind).map_or(WordView { recorded: false, usable: false }, |w| WordView { recorded: true, usable: w.usable() });
    EarStatus {
        installed: installed(&app),
        download_bytes: missing(&ear_dir(), &model_files()) + runtime(&app).map(|(d, f)| missing(&d, &f)).unwrap_or(0),
        quick_write: cfg!(windows),
        wake: view("wake"),
        send: view("send"),
        listening: WAITING.load(Ordering::Relaxed),
        error: last_error().lock().unwrap().clone(),
    }
}

#[tauri::command]
pub async fn ear_install(app: AppHandle) -> Result<(), String> {
    let client = voice_download::client()?;
    let (runtime_dir, runtime_files) = runtime(&app)?;
    let cancel = AtomicBool::new(false);
    for (dir, files) in [(runtime_dir, runtime_files), (ear_dir(), model_files())] {
        for f in &files {
            if !voice::files_present(&dir, std::slice::from_ref(f)) {
                voice_download::fetch(&client, f, &dir, &cancel, &mut |_| {}).await?;
            }
        }
    }
    let _ = tauri::async_runtime::spawn_blocking(move || apply(&app)).await;
    Ok(())
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())?
}

/// Record the word once (three seconds at most). How many there are now.
#[tauri::command]
pub async fn ear_record_word(app: AppHandle, kind: String, first: bool) -> Result<usize, String> {
    word_path(&ear_dir(), &kind)?;
    blocking(move || {
        let mut n = networks(&app)?;
        let audio = record(2600, |c| {
            let _ = app.emit("ear-level", level(c));
            false
        })?;
        let frames = word_frames(&mut n, &audio)?;
        let mut d = draft().lock().unwrap();
        let words = d.of(&kind);
        if first {
            words.clear();
        }
        words.push(frames);
        Ok(words.len())
    })
    .await
}

/// A few sentences of ordinary speech, for the word to be told from.
#[tauri::command]
pub async fn ear_record_speech(app: AppHandle) -> Result<(), String> {
    blocking(move || {
        let mut n = networks(&app)?;
        let audio = record(15_000, |c| {
            let _ = app.emit("ear-level", level(c));
            false
        })?;
        let mut voice_ms = 0;
        let mut was = false;
        for step in audio.chunks_exact(VAD_STEP) {
            was = is_voice(n.voice(step)?, was);
            voice_ms += if was { 32 } else { 0 };
        }
        if voice_ms < 6_000 {
            return Err("There was too little speech. Talk or read aloud for the whole time.".into());
        }
        draft().lock().unwrap().ordinary = vec![embeddings(&mut n, &audio, 0)?];
        Ok(())
    })
    .await
}

/// Make the word out of the recordings. False: it is too close to ordinary speech.
#[tauri::command]
pub async fn ear_save_word(app: AppHandle, kind: String) -> Result<bool, String> {
    let path = word_path(&ear_dir(), &kind)?;
    blocking(move || {
        let word = {
            let mut d = draft().lock().unwrap();
            let words = d.of(&kind).clone();
            WakeWord::calibrate(&words, &d.ordinary)?
        };
        std::fs::create_dir_all(ear_dir()).map_err(|e| e.to_string())?;
        std::fs::write(&path, serde_json::to_string(&word).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
        d_clear(&kind);
        restart(&app);
        Ok(word.usable())
    })
    .await
}

fn d_clear(kind: &str) {
    draft().lock().unwrap().of(kind).clear();
}

#[tauri::command]
pub async fn ear_forget_word(app: AppHandle, kind: String) -> Result<(), String> {
    let path = word_path(&ear_dir(), &kind)?;
    blocking(move || {
        if path.exists() {
            std::fs::remove_file(path).map_err(|e| e.to_string())?;
        }
        restart(&app);
        Ok(())
    })
    .await
}

// ---------------------------------------------------------------------------
// The thread
// ---------------------------------------------------------------------------

enum Order {
    Stop,
    Listen,
    /// Your shortcut goes down, then up.
    Key(bool),
    Cancel,
    SendNow,
    /// Text for a passage: from the bubble's field, or the local model.
    Text { passage: u64, text: Result<String, String> },
}

struct Running {
    orders: mpsc::Sender<Order>,
    settings: OrchestratorSettings,
    thread: std::thread::JoinHandle<()>,
}

fn running() -> &'static Mutex<Option<Running>> {
    static R: OnceLock<Mutex<Option<Running>>> = OnceLock::new();
    R.get_or_init(|| Mutex::new(None))
}

static SPEAKING: AtomicBool = AtomicBool::new(false);
/// The bubble shows an answer, not what you say.
static TOLD: AtomicBool = AtomicBool::new(false);
/// You are dictating: the bubble is yours, and nothing is read.
static CAPTURING: AtomicBool = AtomicBool::new(false);
static WATCHED: AtomicBool = AtomicBool::new(false);
/// The passage being taken down (the bubble answers with it).
static PASSAGE: AtomicU64 = AtomicU64::new(0);

/// A message on its way, as long as it can be taken back.
struct Leaving {
    ticket: u64,
    text: String,
}

fn leaving() -> &'static Mutex<Option<Leaving>> {
    static L: Mutex<Option<Leaving>> = Mutex::new(None);
    &L
}
static TICKET: AtomicU64 = AtomicU64::new(0);

/// The windows reading aloud, and what.
#[derive(Clone, Default)]
struct Reading {
    title: String,
    text: String,
    bubble: bool,
}

fn readers() -> &'static Mutex<BTreeMap<String, Reading>> {
    static R: Mutex<BTreeMap<String, Reading>> = Mutex::new(BTreeMap::new());
    &R
}

fn order(o: Order) {
    if let Some(r) = running().lock().unwrap().as_ref() {
        let _ = r.orders.send(o);
    }
}

/// The orchestrator is on, or your voice goes straight to a session.
pub fn wanted(app: &AppHandle) -> bool {
    crate::orchestrator::settings(app).enabled || crate::orchestrator::held_session().is_some()
}

fn word_ready(kind: &str) -> bool {
    load_word(kind).is_some_and(|w| w.usable())
}

/// Before a session is given your voice: why it would not hear you.
pub fn ready(app: &AppHandle) -> Result<(), String> {
    let s = crate::orchestrator::settings(app);
    if !installed(app) {
        return Err("no-ear".into());
    }
    if !word_ready("wake") && s.hotkey.as_deref().is_none_or(|k| k.trim().is_empty()) {
        return Err("no-word".into());
    }
    if way(app) == Way::Local && !voice_local::can_transcribe(app) {
        return Err("no-model".into());
    }
    Ok(())
}

/// Start, stop or restart the ear, as the settings say.
pub fn apply(app: &AppHandle) {
    let mut s = crate::orchestrator::settings(app);
    let on = wanted(app);
    register_hotkey(app, &s, on);
    // A session given your voice while the orchestrator is off: that is
    // asking for the wake word, unless a shortcut is what you use.
    s.wake = s.wake || (!s.enabled && word_ready("wake") && s.hotkey.as_deref().is_none_or(|k| k.trim().is_empty()));
    // What the ear reads when it needs it does not start it again (the
    // microphone would close at each letter typed in the settings).
    let s = OrchestratorSettings { voice: None, prompt: None, projects: Default::default(), codes: Vec::new(), model: None, effort: None, folder: None, direct_speech: String::new(), reading_bubble: String::new(), ..s };
    let mut current = running().lock().unwrap();
    if current.as_ref().is_some_and(|r| on && r.settings == s && !r.thread.is_finished()) {
        return;
    }
    halt(&mut current);
    if !on {
        drop(current);
        hide_bubble(app);
        return;
    }
    let (tx, rx) = mpsc::channel();
    let (app2, s2) = (app.clone(), s.clone());
    let thread = std::thread::Builder::new().name("cortx-ear".into()).spawn(move || Ear::new(app2, s2, rx).run());
    match thread {
        Ok(thread) => *current = Some(Running { orders: tx, settings: s, thread }),
        Err(e) => log::error!("ear: {e}"),
    }
}

fn halt(current: &mut Option<Running>) {
    if let Some(r) = current.take() {
        let _ = r.orders.send(Order::Stop);
        let _ = r.thread.join();
    }
}

fn restart(app: &AppHandle) {
    halt(&mut running().lock().unwrap());
    apply(app);
}

/// CortX quits: the key must not stay held.
pub fn stop() {
    halt(&mut running().lock().unwrap());
}

pub fn key(down: bool) {
    order(Order::Key(down));
}

pub fn cancel() {
    order(Order::Cancel);
}

#[tauri::command]
pub fn ear_listen() {
    order(Order::Listen);
}
#[tauri::command]
pub fn ear_cancel(app: AppHandle) {
    // At once, whatever the ear is doing; the answer being read stops too,
    // and a message not gone yet does not go.
    leaving().lock().unwrap().take();
    hide_bubble(&app);
    let _ = app.emit("ear-hush", ());
    order(Order::Cancel);
}
#[tauri::command]
pub fn ear_send_now() {
    order(Order::SendNow);
}
/// The bubble's field received text (quick write typed in it).
#[tauri::command]
pub fn ear_caught(passage: u64, text: String) {
    order(Order::Text { passage, text: Ok(text) });
}
/// The bubble's recognition did not work, and why.
#[tauri::command]
pub fn ear_failed(passage: u64, error: String) {
    order(Order::Text { passage, text: Err(error) });
}
/// This window reads something aloud, or has finished. Every window is told,
/// for the button that stops it. Not on the main thread: it may open the bubble.
#[tauri::command]
pub async fn ear_speaking(app: AppHandle, window: tauri::WebviewWindow, on: bool, text: Option<String>, title: Option<String>, bubble: Option<bool>) {
    let reading = on.then(|| Reading { title: title.unwrap_or_default(), text: text.unwrap_or_default(), bubble: bubble.unwrap_or(true) });
    heard_reading(&app, window.label(), reading);
}

fn heard_reading(app: &AppHandle, window: &str, reading: Option<Reading>) {
    let speaking = {
        let mut r = readers().lock().unwrap();
        match reading {
            Some(x) => drop(r.insert(window.to_string(), x)),
            None => drop(r.remove(window)),
        }
        let speaking = !r.is_empty();
        SPEAKING.store(speaking, Ordering::Relaxed);
        speaking
    };
    let _ = app.emit("voice-speaking", speaking);
    if speaking {
        show_reading(app);
    } else if TOLD.load(Ordering::Relaxed) {
        hide_later(app, 1_200);
    }
}

/// A window closed: it reads nothing any more.
pub fn window_gone(app: &AppHandle, window: &str) {
    if readers().lock().unwrap().contains_key(window) {
        heard_reading(app, window, None);
    }
}

/// Something is being read aloud (a window that opens asks).
#[tauri::command]
pub fn ear_is_speaking() -> bool {
    SPEAKING.load(Ordering::Relaxed)
}

/// Stop reading, in whatever window it is; what you dictate goes on.
#[tauri::command]
pub fn ear_stop_reading(app: AppHandle) {
    let _ = app.emit("ear-hush", ());
    if TOLD.load(Ordering::Relaxed) {
        hide_bubble(&app);
    }
}
/// The settings page shows how close what is heard comes to the word.
#[tauri::command]
pub fn ear_watch(on: bool) {
    WATCHED.store(on, Ordering::Relaxed);
}

// --- the shortcut ---

static HOTKEY: AtomicU32 = AtomicU32::new(0);

pub fn is_hotkey(id: u32) -> bool {
    id != 0 && HOTKEY.load(Ordering::Relaxed) == id
}

pub fn register_hotkey(app: &AppHandle, s: &OrchestratorSettings, on: bool) {
    static LAST: Mutex<Option<Shortcut>> = Mutex::new(None);
    let mut last = LAST.lock().unwrap();
    if let Some(old) = last.take() {
        let _ = app.global_shortcut().unregister(old);
    }
    HOTKEY.store(0, Ordering::Relaxed);
    let watch = LONE_KEY.fetch_add(1, Ordering::Relaxed) + 1;
    let Some(combo) = s.hotkey.as_deref().map(str::trim).filter(|c| on && !c.is_empty()) else { return };
    if combo == RIGHT_CTRL {
        // Quick write is held with that very key.
        if !(s.quick_write() && s.quick_write_key == "rightCtrl") {
            watch_right_ctrl(watch);
        }
        return;
    }
    match combo.parse::<Shortcut>().map_err(|e| e.to_string()).and_then(|k| app.global_shortcut().register(k).map_err(|e| e.to_string()).map(|_| k)) {
        Ok(k) => {
            HOTKEY.store(k.id(), Ordering::Relaxed);
            *last = Some(k);
        }
        Err(e) => log::warn!("ear: shortcut '{combo}' not registered: {e}"),
    }
}

static LONE_KEY: AtomicU64 = AtomicU64::new(0);

/// The right Ctrl key on its own: no system shortcut can be a key like this
/// one, so it is looked at. With another key or a click it is the usual Ctrl.
fn watch_right_ctrl(watch: u64) {
    if !cfg!(windows) {
        return log::warn!("ear: a key on its own is only watched on Windows");
    }
    std::thread::spawn(move || {
        let mut key = LoneKey::default();
        while LONE_KEY.load(Ordering::Relaxed) == watch {
            let down = desktop::right_ctrl_down();
            for down in key.look(down, down && desktop::another_key_down(), Instant::now()) {
                order(Order::Key(*down));
            }
            std::thread::sleep(Duration::from_millis(15));
        }
    });
}

#[derive(Default)]
struct LoneKey {
    since: Option<Instant>,
    /// Another key came with it: it is a shortcut of some application.
    shared: bool,
    told: bool,
}

impl LoneKey {
    /// Held this long alone, it is not the beginning of Ctrl+C.
    const SURE: Duration = Duration::from_millis(180);

    /// What to say: the key went down (true), up (false).
    fn look(&mut self, down: bool, another: bool, now: Instant) -> &'static [bool] {
        match (down, self.since) {
            (true, None) => {
                *self = Self { since: Some(now), shared: another, told: false };
                &[]
            }
            (true, Some(since)) => {
                self.shared |= another && !self.told;
                if self.told || self.shared || now - since < Self::SURE {
                    return &[];
                }
                self.told = true;
                &[true]
            }
            (false, Some(_)) => {
                let last = std::mem::take(self);
                if last.told {
                    &[false]
                } else if last.shared {
                    &[]
                } else {
                    &[true, false]
                }
            }
            (false, None) => &[],
        }
    }
}

// ---------------------------------------------------------------------------
// Listening
// ---------------------------------------------------------------------------

struct Mic {
    _stream: cpal::Stream,
    sound: mpsc::Receiver<Vec<f32>>,
    rate: u32,
    raw: Vec<f32>,
    broken: Arc<AtomicBool>,
}

impl Mic {
    fn open() -> Result<Self, String> {
        Self::of(false)
    }

    /// `speakers`: what they play, instead of the microphone (Windows).
    fn of(speakers: bool) -> Result<Self, String> {
        let (tx, sound) = mpsc::channel();
        let broken = Arc::new(AtomicBool::new(false));
        let b = broken.clone();
        let push = move |mono: &mut dyn Iterator<Item = f32>| drop(tx.send(mono.collect()));
        let failed = move |e| {
            log::warn!("ear: {}: {e}", if speakers { "speakers" } else { "microphone" });
            b.store(true, Ordering::Relaxed);
        };
        let (stream, rate) = if speakers { voice_local::open_speakers(push, failed) } else { voice_local::open_microphone(push, failed) }?;
        Ok(Self { _stream: stream, sound, rate, raw: Vec::new(), broken })
    }

    /// What came since, at 16 kHz; whole pieces of 40 ms, so that no sample is cut in two.
    fn take(&mut self, wait: Duration) -> Vec<f32> {
        if let Ok(first) = self.sound.recv_timeout(wait) {
            self.raw.extend(first);
            self.raw.extend(self.sound.try_iter().flatten());
        }
        let piece = (self.rate / 25).max(1) as usize;
        let whole = self.raw.len() / piece * piece;
        to_16k(&self.raw.drain(..whole).collect::<Vec<_>>(), self.rate)
    }
}

/// What the speakers play while an answer is read: your word in it is not you.
struct Echo {
    mic: Mic,
    ring: VecDeque<f32>,
    since_hop: usize,
    near: VecDeque<Frame>,
    /// When the word was last heard in it.
    word: Option<Instant>,
}

impl Echo {
    fn open() -> Result<Self, String> {
        Ok(Self { mic: Mic::of(true)?, ring: VecDeque::from(vec![0.0; WINDOW + HOP]), since_hop: 0, near: VecDeque::new(), word: None })
    }

    fn follow(&mut self, n: &mut Networks, word: &WakeWord, sensitivity: u8) -> Result<(), String> {
        let sound = self.mic.take(Duration::ZERO);
        for part in sound.chunks(160) {
            self.ring.extend(part);
            self.ring.drain(..self.ring.len().saturating_sub(WINDOW + HOP));
            self.since_hop += part.len();
            if self.since_hop < HOP {
                continue;
            }
            self.since_hop = 0;
            let audio: Vec<f32> = self.ring.iter().copied().collect();
            if level(&audio[audio.len() - HOP * 3..]) < 1e-4 {
                self.near.clear();
                continue;
            }
            self.near.push_back(n.embed(&audio)?);
            // Easier than for you: better to miss you once than to cut itself off.
            if score(word, &mut self.near) <= word.threshold(sensitivity.saturating_add(ECHO_EASIER).min(100)) {
                self.word = Some(Instant::now());
            }
        }
        Ok(())
    }
}

/// How far what was just heard is from `word`; no more is kept than it needs.
fn score(word: &WakeWord, near: &mut VecDeque<Frame>) -> f32 {
    while near.len() > word.longest() {
        near.pop_front();
    }
    word.score(&near.iter().map(|f| word.measure(f)).collect::<Vec<_>>())
}

/// From here a press is held, not short.
const HELD: Duration = Duration::from_millis(350);
const ECHO_EASIER: u8 = 30;
/// How long the speakers have to own up to a word.
const ECHO_WAIT: Duration = Duration::from_millis(280);
/// The word that opened this is still in the air.
const SAME_WORD: Duration = Duration::from_millis(1_300);
/// How long a message that waits for the send word does wait.
const CONFIRM_MS: u32 = 90_000;

/// One of your words was heard while you dictate: whether it was for CortX
/// is known once you go on, or stay silent.
struct Called {
    send: bool,
    word_ms: u32,
    at: Instant,
    /// The passage it is in.
    passage: u64,
}

/// What writes down what you say (`Capture::local` takes over when the others
/// give nothing).
#[derive(Clone, Copy, PartialEq, Eq)]
enum Way {
    Local,
    QuickWrite,
    /// The webview's own recognition, run by the bubble (`ear-web`).
    Web,
    /// The system's dictation, which types into the bubble's field.
    Typing,
}

/// As the settings say: quick write, or the way of dictating of its voice settings.
fn way(app: &AppHandle) -> Way {
    let Some(state) = app.try_state::<AppState>() else { return Way::Local };
    let all = state.storage.get_settings();
    if all.orchestrator.quick_write() {
        return Way::QuickWrite;
    }
    match cortx_core::orchestrator::with_own_voice(&all).terminal.voice_input.as_deref() {
        Some("web") => Way::Web,
        Some("native") if cfg!(any(windows, target_os = "macos")) => Way::Typing,
        _ => Way::Local,
    }
}

/// Where quick write's text will land, or the system's dictation types.
enum Catch {
    Clipboard,
    /// The bubble has the keyboard; this is the window to give it back to.
    Bubble(desktop::Window),
}

/// Something you are saying, from the wake word to its sending.
struct Capture {
    local: bool,
    pieces: Vec<String>,
    endpoint: Endpoint,
    /// Quick write: the sound of this passage, for the local model if it fails.
    /// CortX's dictation: what is said while the passage before is written out.
    sound: Vec<f32>,
    /// How much voice there was in that (ms).
    sound_voice: u32,
    /// CortX's dictation, at work on this passage.
    live: Option<voice_local::Live>,
    hold: Option<desktop::Hold>,
    way: Way,
    catch: Catch,
    clipboard: Option<String>,
    sequence: u32,
    /// The key is up, the text on its way: until when, and why it ended.
    waiting: Option<(Instant, End)>,
    /// Send as soon as the text is there.
    now: bool,
    /// This passage holds your wake word and nothing else: not a part of the message.
    only_word: bool,
    /// You said your wake word to go on: more time for it, once the text is there.
    longer: bool,
    /// The passage that ends with your wake word and a word or two.
    with_a_word: Option<u64>,
    /// "Claude, annule."
    off: bool,
}

struct Ear {
    app: AppHandle,
    s: OrchestratorSettings,
    orders: mpsc::Receiver<Order>,
    networks: Option<Networks>,
    wake: Option<WakeWord>,
    send: Option<WakeWord>,
    mic: Option<Mic>,
    mic_retry: Instant,
    /// The last seconds of sound.
    ring: VecDeque<f32>,
    /// Not yet through the networks: less than 32 ms, less than 80 ms.
    vad_rest: Vec<f32>,
    since_hop: usize,
    /// The embeddings of the last moments.
    near: VecDeque<Frame>,
    alone: Aloneness,
    called: Option<Called>,
    /// Your word, over an answer being read: unless it came from the speakers.
    over: Option<Instant>,
    echo: Option<Echo>,
    echo_retry: Instant,
    begun: Instant,
    /// Your shortcut is down since then: no pause ends what you say.
    held: Option<Instant>,
    /// How the bubble first shows a passage: new, going on, taken back.
    opening: &'static str,
    voice: bool,
    last_voice: Option<Instant>,
    capture: Option<Capture>,
    last_level: Instant,
    spoke: Instant,
}

const RING: usize = 16_000 * 3;
/// How long quick write may take to give its text, tidied up by Claude or not.
const QUICK_WRITE_WAIT: Duration = Duration::from_secs(12);
/// How long a local model may, the first time loaded from the disk.
const MODEL_WAIT: Duration = Duration::from_secs(60);
/// How long you have to start speaking after the wake word.
const START_MS: u32 = 7_000;

impl Ear {
    fn new(app: AppHandle, s: OrchestratorSettings, orders: mpsc::Receiver<Order>) -> Self {
        let now = Instant::now();
        Self {
            app,
            s,
            orders,
            networks: None,
            wake: None,
            send: None,
            mic: None,
            mic_retry: now,
            ring: VecDeque::with_capacity(RING),
            vad_rest: Vec::new(),
            since_hop: 0,
            near: VecDeque::new(),
            alone: Aloneness::default(),
            called: None,
            over: None,
            echo: None,
            echo_retry: now,
            begun: now,
            held: None,
            opening: "listening",
            voice: false,
            last_voice: None,
            capture: None,
            last_level: now,
            spoke: now,
        }
    }

    fn run(mut self) {
        *last_error().lock().unwrap() = None;
        match networks(&self.app) {
            Ok(n) => self.networks = Some(n),
            Err(e) => self.fail(e),
        }
        if self.networks.is_some() {
            bubble(&self.app);
        }
        if self.s.wake {
            self.wake = load_word("wake").filter(WakeWord::usable);
            if self.wake.is_none() {
                self.fail("Record the wake word first (Settings > Orchestrator).".into());
            }
        }
        self.send = load_word("send").filter(WakeWord::usable);
        loop {
            while let Ok(o) = self.orders.try_recv() {
                if matches!(o, Order::Stop) {
                    if self.capture.is_some() {
                        self.drop_capture();
                        reading(&self.app, "voice-resume");
                    }
                    WAITING.store(false, Ordering::Relaxed);
                    return;
                }
                self.obey(o);
            }
            if self.networks.is_none() || (self.wake.is_none() && self.capture.is_none()) {
                // Nothing to listen for: the microphone is closed, not only ignored.
                self.mic = None;
                WAITING.store(false, Ordering::Relaxed);
                match self.orders.recv_timeout(Duration::from_secs(1)) {
                    Ok(Order::Stop) | Err(mpsc::RecvTimeoutError::Disconnected) => return,
                    Ok(o) => self.obey(o),
                    Err(mpsc::RecvTimeoutError::Timeout) => {}
                }
                continue;
            }
            if let Err(e) = self.turn() {
                log::warn!("ear: {e}");
                self.fail(e.clone());
                if self.capture.is_some() {
                    self.end_with_error(&e);
                }
                self.mic = None;
                self.mic_retry = Instant::now() + Duration::from_secs(5);
            }
        }
    }

    fn fail(&self, e: String) {
        *last_error().lock().unwrap() = Some(e);
        let _ = self.app.emit("ear-changed", ());
    }

    fn obey(&mut self, o: Order) {
        match o {
            Order::Stop => {}
            Order::Listen => {
                // Again while listening: send.
                if self.capture.is_some() {
                    self.obey(Order::SendNow);
                } else if self.networks.is_some() {
                    self.begin(Vec::new());
                } else {
                    let e = last_error().lock().unwrap().clone().unwrap_or_default();
                    self.state("error", "", &e);
                }
            }
            Order::Key(true) => {
                let open = self.capture.is_some();
                match self.s.hotkey_mode.as_str() {
                    "toggle" => {}
                    "hold" if open => return,
                    _ => self.held = (!open).then(Instant::now),
                }
                self.obey(Order::Listen);
            }
            Order::Key(false) => {
                let Some(at) = self.held.take() else { return };
                // A short press only started it, unless it has to be held.
                if self.s.hotkey_mode == "hold" || at.elapsed() >= HELD {
                    self.obey(Order::SendNow);
                }
            }
            Order::Cancel => {
                leaving().lock().unwrap().take();
                self.drop_capture();
                reading(&self.app, "ear-hush");
                reading(&self.app, "voice-over");
                hide_bubble(&self.app);
            }
            Order::SendNow => {
                let Some(c) = &mut self.capture else { return };
                c.now = true;
                if c.waiting.is_none() {
                    if c.endpoint.has_spoken() {
                        self.close_passage(End::Pause);
                    } else {
                        self.finish();
                    }
                }
            }
            Order::Text { passage, text } => {
                // A model that does not load says so while you still speak.
                if passage == PASSAGE.load(Ordering::Relaxed) && self.capture.as_ref().is_some_and(|c| c.waiting.is_some() || text.is_err()) {
                    match text {
                        Ok(t) => self.got(t),
                        Err(e) => self.failed(&e),
                    }
                }
            }
        }
    }

    /// One round: the sound that came, through the networks.
    fn turn(&mut self) -> Result<(), String> {
        if self.mic.as_ref().is_some_and(|m| m.broken.load(Ordering::Relaxed)) {
            self.mic = None;
            self.mic_retry = Instant::now() + Duration::from_secs(2);
        }
        if self.mic.is_none() {
            if Instant::now() < self.mic_retry {
                std::thread::sleep(Duration::from_millis(100));
                return Ok(());
            }
            self.mic = Some(Mic::open()?);
            self.near.clear();
            *last_error().lock().unwrap() = None;
            WAITING.store(true, Ordering::Relaxed);
            let _ = self.app.emit("ear-changed", ());
        }
        let sound = self.mic.as_mut().map(|m| m.take(Duration::from_millis(60))).unwrap_or_default();
        if SPEAKING.load(Ordering::Relaxed) {
            self.spoke = Instant::now();
        }
        self.follow_speakers();
        self.hear(&sound)?;
        self.answer_over();
        self.look_for_text();
        Ok(())
    }

    /// While an answer is read, what the speakers play, beside the microphone.
    fn follow_speakers(&mut self) {
        let wanted = cfg!(windows) && self.s.interrupt && self.capture.is_none() && self.spoke.elapsed() < Duration::from_millis(600);
        let (true, Some(word)) = (wanted, self.wake.clone()) else {
            self.echo = None;
            return;
        };
        if self.echo.as_ref().is_some_and(|e| e.mic.broken.load(Ordering::Relaxed)) {
            self.echo = None;
            self.echo_retry = Instant::now() + Duration::from_secs(3);
        }
        if self.echo.is_none() && Instant::now() >= self.echo_retry {
            match Echo::open() {
                Ok(e) => self.echo = Some(e),
                Err(e) => {
                    log::warn!("ear: {e}");
                    self.echo_retry = Instant::now() + Duration::from_secs(30);
                }
            }
        }
        if let (Some(echo), Some(n)) = (&mut self.echo, &mut self.networks) {
            if let Err(e) = echo.follow(n, &word, self.s.wake_sensitivity) {
                log::warn!("ear: speakers: {e}");
            }
        }
    }

    /// Your word over an answer: once it is sure that the answer did not say it.
    fn answer_over(&mut self) {
        let Some(at) = self.over else { return };
        let read_out = self.echo.as_ref().and_then(|e| e.word).is_some_and(|t| t + Duration::from_millis(1_500) > at);
        if read_out || self.capture.is_some() {
            log::info!("ear: the word came from the answer being read");
            self.over = None;
        } else if at.elapsed() >= ECHO_WAIT {
            self.over = None;
            // What you said since is the start of your message.
            let since = (at.elapsed().as_millis() as usize * 16).min(self.ring.len());
            let sound = self.ring.iter().skip(self.ring.len() - since).copied().collect();
            self.begin(sound);
        }
    }

    fn hear(&mut self, sound: &[f32]) -> Result<(), String> {
        for part in sound.chunks(160) {
            self.ring.extend(part);
            if self.ring.len() > RING {
                self.ring.drain(..self.ring.len() - RING);
            }
            self.vad_rest.extend_from_slice(part);
            self.since_hop += part.len();
            if let Some(c) = &mut self.capture {
                match &c.live {
                    Some(live) if c.waiting.is_none() => live.feed(part),
                    // Said too early is not lost: it opens the next passage.
                    _ if c.local || c.waiting.is_none() => c.sound.extend_from_slice(part),
                    _ => {}
                }
            }
            if self.vad_rest.len() >= VAD_STEP {
                let step: Vec<f32> = self.vad_rest.drain(..VAD_STEP).collect();
                let p = self.networks.as_mut().ok_or("no networks")?.voice(&step)?;
                self.voice = is_voice(p, self.voice);
                if self.voice {
                    self.last_voice = Some(Instant::now());
                }
                self.alone.push(self.voice, (VAD_STEP / 16) as u32);
                self.answer_call();
                self.follow(level(&step));
            }
            if self.since_hop >= HOP {
                self.since_hop = 0;
                self.compare()?;
            }
        }
        Ok(())
    }

    /// The voice, for the passage being taken down.
    fn follow(&mut self, level: f32) {
        let Some(c) = &mut self.capture else { return };
        if c.waiting.is_some() {
            if c.local && self.voice {
                c.sound_voice += (VAD_STEP / 16) as u32;
            }
            return;
        }
        let end = c.endpoint.push(self.voice, (VAD_STEP / 16) as u32);
        if self.last_level.elapsed() >= Duration::from_millis(70) {
            self.last_level = Instant::now();
            let _ = self.app.emit_to(BUBBLE, "ear-level", level);
        }
        match end {
            None => {}
            Some(End::Pause | End::Silence) if self.held.is_some() => {}
            // It waited for your word, which did not come: nothing goes without it.
            Some(End::Silence) if self.s.confirm && !c.pieces.is_empty() => self.keep(),
            Some(End::Silence) => self.finish(),
            Some(end) => self.close_passage(end),
        }
    }

    /// The word heard while you dictate, now that what came after it is known.
    fn answer_call(&mut self) {
        let Some(c) = &self.called else { return };
        if c.send {
            if self.alone.quiet_ms() >= 350 {
                self.called = None;
                self.obey(Order::SendNow);
            } else if c.at.elapsed() > Duration::from_millis(1_200) {
                // Said in the middle of a sentence.
                self.called = None;
            }
            return;
        }
        match self.alone.said(c.word_ms) {
            None if c.at.elapsed() < Duration::from_secs(4) => {}
            Some(said) => self.called_as(said),
            None => self.called = None,
        }
    }

    /// Your wake word while you dictate. Nothing is lost by it.
    fn called_as(&mut self, said: Said) {
        let Some(called) = self.called.take() else { return };
        let run = self.alone.run_ms();
        let confirm = self.s.confirm;
        let Some(c) = &mut self.capture else {
            // It has just gone: taken back if it still can be.
            if said == Said::Alone {
                self.begin(Vec::new());
            }
            return;
        };
        match said {
            Said::InASentence => {}
            Said::WithAWord => c.with_a_word = Some(called.passage),
            Said::Alone if c.waiting.is_some() => {
                // Said while the passage before is written down.
                c.longer = true;
                if c.local && c.sound_voice < run + 160 {
                    c.sound.clear();
                    c.sound_voice = 0;
                }
            }
            Said::Alone if !c.endpoint.only(run) => c.longer = true,
            // Listening starts again, without the word.
            Said::Alone if c.local || c.way == Way::Web => {
                if let Some(live) = c.live.take() {
                    live.drop_text();
                }
                c.sound.clear();
                c.sound_voice = 0;
                let wait = if confirm && !c.pieces.is_empty() { CONFIRM_MS } else { START_MS };
                web(&self.app, false, true);
                self.opening = "go-on";
                self.open_passage(wait);
            }
            // The others write where they write: their text is left out.
            Said::Alone => {
                c.only_word = true;
                c.longer = true;
            }
        }
    }

    /// Does it sound like one of your words?
    fn compare(&mut self) -> Result<(), String> {
        // No voice lately: nothing to compare, and the processor rests.
        if self.last_voice.is_none_or(|t| t.elapsed() > Duration::from_millis(700)) {
            self.near.clear();
            return Ok(());
        }
        let capturing = self.capture.is_some();
        let over_answer = !capturing && self.spoke.elapsed() < Duration::from_millis(500);
        // An answer read aloud is not you, unless you may cut it short.
        if (over_answer && !self.s.interrupt) || (capturing && self.begun.elapsed() < SAME_WORD) {
            self.near.clear();
            return Ok(());
        }
        let wake = self.wake.clone().filter(|_| !capturing || self.s.interrupt);
        let send = self.send.clone().filter(|_| capturing);
        if (wake.is_none() && send.is_none()) || self.ring.len() < WINDOW + HOP * 8 {
            return Ok(());
        }
        let audio: Vec<f32> = self.ring.iter().copied().collect();
        let n = self.networks.as_mut().ok_or("no networks")?;
        // The voice has just begun: the moments before it too.
        let behind = if self.near.is_empty() { 7 } else { 0 };
        for i in (0..=behind).rev() {
            self.near.push_back(n.embed(&audio[..audio.len() - i * HOP])?);
        }
        let longest = wake.iter().chain(&send).map(WakeWord::longest).max().unwrap_or(0);
        while self.near.len() > longest {
            self.near.pop_front();
        }
        for (word, is_send) in [(wake, false), (send, true)] {
            let Some(word) = word else { continue };
            let near = score(&word, &mut self.near.clone());
            // Without the speakers to tell its voice from yours, it has to be surer.
            let sensitivity = if over_answer && self.echo.is_none() { self.s.wake_sensitivity.saturating_sub(25) } else { self.s.wake_sensitivity };
            let threshold = word.threshold(sensitivity);
            if !capturing && WATCHED.load(Ordering::Relaxed) {
                let _ = self.app.emit("ear-near", json!({ "score": near, "threshold": threshold, "other": word.other }));
            }
            if near > threshold {
                continue;
            }
            self.near.clear();
            if capturing {
                let later = self.capture.as_ref().is_some_and(|c| c.waiting.is_some()) as u64;
                self.called = Some(Called { send: is_send, word_ms: word.typical_ms(), at: Instant::now(), passage: PASSAGE.load(Ordering::Relaxed) + later });
            } else if over_answer {
                self.over.get_or_insert_with(Instant::now);
            } else {
                self.begin(Vec::new());
            }
            break;
        }
        Ok(())
    }

    // --- taking down ---

    fn state(&self, state: &str, text: &str, message: &str) {
        TOLD.store(false, Ordering::Relaxed);
        if state != "error" || self.networks.is_some() {
            show_bubble(&self.app);
        }
        let passage = PASSAGE.load(Ordering::Relaxed);
        let catch = self.capture.as_ref().is_some_and(|c| matches!(c.catch, Catch::Bubble(_)));
        // What throws it away, where there is time to read it.
        let undo = self.s.cancel_word.split(',').next().unwrap_or_default().trim();
        show(&self.app, json!({ "state": state, "text": text, "message": message, "passage": passage, "catch": catch, "undo": undo, "to": crate::orchestrator::held_session().map(|h| h.title) }));
        if matches!(state, "error" | "cancelled" | "nothing" | "sent" | "kept") {
            hide_later(&self.app, match state { "error" => 9_000, "kept" => 6_000, _ => 1_800 });
        }
    }

    /// Your word, or the shortcut. A message that has not gone yet comes back.
    fn begin(&mut self, sound: Vec<f32>) {
        let back = leaving().lock().unwrap().take();
        let opening = if back.is_some() { "back" } else { "listening" };
        self.open(back.map(|l| l.text).into_iter().collect(), sound, opening);
    }

    /// `pieces`: what the message holds already. `sound`: what you said of it.
    fn open(&mut self, pieces: Vec<String>, sound: Vec<f32>, opening: &'static str) {
        CAPTURING.store(true, Ordering::Relaxed);
        // What is read waits: it goes on if you say nothing.
        reading(&self.app, "voice-pause");
        self.begun = Instant::now();
        self.opening = opening;
        self.called = None;
        self.over = None;
        let way = way(&self.app);
        let local = way == Way::Local;
        if local && !voice_local::can_transcribe(&self.app) {
            return self.end_with_error("no-model");
        }
        let mut c = Capture {
            local,
            pieces,
            endpoint: Endpoint::new(self.s.pause_ms, START_MS),
            sound,
            sound_voice: 0,
            live: None,
            hold: None,
            way,
            catch: Catch::Clipboard,
            clipboard: None,
            sequence: 0,
            waiting: None,
            now: false,
            only_word: false,
            longer: false,
            with_a_word: None,
            off: false,
        };
        if way == Way::Typing {
            show_bubble(&self.app);
            c.catch = Catch::Bubble(desktop::front());
            take_keyboard(&self.app, true);
        }
        if way == Way::QuickWrite {
            c.clipboard = self.app.clipboard().read_text().ok();
            let bubble = match self.s.quick_write_capture.as_str() {
                "bubble" => true,
                "clipboard" => false,
                // Quick write would type into a field that has the focus.
                _ => desktop::typing_somewhere(),
            };
            if bubble {
                show_bubble(&self.app);
                c.catch = Catch::Bubble(desktop::front());
                take_keyboard(&self.app, true);
            }
        }
        self.capture = Some(c);
        if way == Way::Typing {
            let _ = self.app.emit_to(BUBBLE, "ear-catch", PASSAGE.load(Ordering::Relaxed) + 1);
            // The field has the focus before the system looks for one.
            std::thread::sleep(Duration::from_millis(120));
            if let Err(e) = system_dictation(&self.app) {
                return self.end_with_error(&e);
            }
        }
        self.open_passage(START_MS);
    }

    /// Listen to one passage: what you say until a pause.
    fn open_passage(&mut self, start_ms: u32) {
        PASSAGE.fetch_add(1, Ordering::Relaxed);
        self.near.clear();
        let Some(c) = &mut self.capture else { return };
        c.endpoint = Endpoint::new(self.s.pause_ms, start_ms);
        c.waiting = None;
        let early = std::mem::take(&mut c.sound);
        let early_voice = std::mem::take(&mut c.sound_voice);
        if c.local {
            if early_voice >= 160 {
                c.endpoint.push(true, early_voice);
            }
            c.live = Some(write_out(&self.app, early));
        }
        let text = c.pieces.join(" ");
        let more = !c.pieces.is_empty();
        match c.way {
            Way::Web if !c.local => web(&self.app, true, false),
            // Your words by the web while an offline model waits for the end.
            Way::Local if web_preview(&self.app) => web(&self.app, true, true),
            // The same field goes on: from where this passage starts.
            Way::Typing if !c.local => {
                let _ = self.app.emit_to(BUBBLE, "ear-typing", json!({ "passage": PASSAGE.load(Ordering::Relaxed), "on": true }));
            }
            _ => {}
        }
        if !c.local && c.way == Way::QuickWrite {
            if matches!(c.catch, Catch::Bubble(_)) {
                let _ = self.app.emit_to(BUBBLE, "ear-catch", PASSAGE.load(Ordering::Relaxed));
                std::thread::sleep(Duration::from_millis(90));
            }
            c.sequence = desktop::clipboard_sequence();
            match desktop::Hold::press(&self.s.quick_write_key) {
                Ok(h) => c.hold = Some(h),
                Err(e) => return self.end_with_error(&e),
            }
        }
        // The first time, how it opened; then, that it goes on.
        let opening = std::mem::replace(&mut self.opening, "listening");
        let first = self.begun.elapsed() < Duration::from_millis(1_000);
        let word = self.s.closing_send().split(',').next().unwrap_or_default().trim().to_string();
        match more {
            false => self.state("listening", &text, ""),
            true if opening == "back" && first => self.state("back", &text, ""),
            true if self.s.confirm => self.state("confirm", &text, &word),
            true if opening == "go-on" => self.state("go-on", &text, ""),
            true => self.state("more", &text, ""),
        }
    }

    /// You paused: the key goes up, the text comes.
    fn close_passage(&mut self, end: End) {
        // A short pause, and it is over before the word is judged.
        let called = self.called.as_ref().filter(|c| !c.send && c.passage == PASSAGE.load(Ordering::Relaxed)).map(|c| c.word_ms);
        if let (Some(word_ms), Some(c)) = (called, &mut self.capture) {
            match self.alone.so_far(word_ms) {
                Said::Alone => {
                    c.only_word = c.endpoint.only(self.alone.run_ms());
                    c.longer = true;
                }
                Said::WithAWord => c.with_a_word = Some(PASSAGE.load(Ordering::Relaxed)),
                Said::InASentence => {}
            }
            self.called = None;
        }
        let Some(c) = &mut self.capture else { return };
        c.hold = None;
        c.waiting = Some((Instant::now() + if c.local { MODEL_WAIT } else { QUICK_WRITE_WAIT }, end));
        if c.local {
            // Without one, quick write gave nothing: its sound, all at once.
            let live = c.live.take().unwrap_or_else(|| write_out(&self.app, std::mem::take(&mut c.sound)));
            live.finish();
            c.live = Some(live);
            c.sound_voice = 0;
        }
        match c.way {
            Way::Web => web(&self.app, false, false),
            Way::Local => web(&self.app, false, true),
            Way::Typing if !c.local => {
                let _ = self.app.emit_to(BUBBLE, "ear-typing", json!({ "passage": PASSAGE.load(Ordering::Relaxed), "on": false }));
            }
            _ => {}
        }
        let text = c.pieces.join(" ");
        // Said as such: you would not know that quick write failed otherwise.
        let rescued = self.capture.as_ref().is_some_and(|c| c.local && c.way != Way::Local);
        self.state(if rescued { "writing-local" } else { "writing" }, &text, "");
    }

    /// Quick write's text on the clipboard; or none in time.
    fn look_for_text(&mut self) {
        let Some(c) = &mut self.capture else { return };
        let Some((until, end)) = c.waiting else { return };
        if !c.local && c.way == Way::QuickWrite {
            let sequence = desktop::clipboard_sequence();
            if sequence != c.sequence {
                c.sequence = sequence;
                // Typing into the bubble may go through the clipboard too:
                // there, the field says what came.
                if matches!(c.catch, Catch::Clipboard) {
                    if let Some(text) = self.app.clipboard().read_text().ok().filter(|t| !t.trim().is_empty()) {
                        return self.got(text);
                    }
                }
            }
        }
        if Instant::now() > until {
            // Quick write gave nothing: the local model, when there is one and
            // you let it, for the rest of this request.
            if !c.local && self.s.local_fallback && voice_local::can_transcribe(&self.app) {
                log::warn!("ear: quick write gave no text, on to the local model");
                c.local = true;
                return self.close_passage(end);
            }
            if c.pieces.is_empty() {
                self.end_with_error("no-text");
            } else {
                self.finish();
            }
        }
    }

    /// The web recognition or a model did not do it. What you said is not
    /// lost when a local model can write it down.
    fn failed(&mut self, e: &str) {
        let rescue = self.s.local_fallback && voice_local::can_transcribe(&self.app);
        match &mut self.capture {
            Some(c) if matches!(c.way, Way::Web | Way::Typing) && !c.local && rescue => {
                log::warn!("ear: the dictation failed ({e}), on to the local model");
                c.local = true;
                match c.waiting {
                    Some((_, end)) => self.close_passage(end),
                    // Still speaking: it takes it from the start.
                    None => c.live = Some(write_out(&self.app, std::mem::take(&mut c.sound))),
                }
            }
            // What was understood before it is worth sending.
            Some(c) if !c.pieces.is_empty() => self.finish(),
            _ => self.end_with_error(e),
        }
    }

    fn got(&mut self, text: String) {
        let Some(c) = &mut self.capture else { return };
        let long = matches!(c.waiting, Some((_, End::Long)));
        if c.with_a_word == Some(PASSAGE.load(Ordering::Relaxed)) && called_off(&text, &self.s.cancel_word) {
            c.off = true;
            return self.finish();
        }
        if !std::mem::take(&mut c.only_word) && !text.trim().is_empty() {
            c.pieces.push(text.trim().to_string());
        }
        let longer = std::mem::take(&mut c.longer);
        let whole = c.pieces.join(" ");
        let closed = !matches!(closing_passages(&c.pieces, self.s.closing_send(), &self.s.cancel_word), Heard::Say { now: false, .. });
        if c.now || (closed && !whole.is_empty()) || (self.s.continue_ms == 0 && !long && !longer && !self.s.confirm) {
            return self.finish();
        }
        if longer {
            self.opening = "go-on";
        }
        self.open_passage(if self.s.confirm && !whole.is_empty() { CONFIRM_MS } else if long || longer { START_MS } else { self.s.continue_ms });
    }

    /// Nobody said to send it: it is not lost for all that.
    fn keep(&mut self) {
        let Some(c) = &mut self.capture else { return };
        let whole = c.pieces.join(" ");
        c.clipboard = None;
        self.drop_capture();
        let _ = self.app.clipboard().write_text(whole.clone());
        self.state("kept", &whole, "");
        reading(&self.app, "voice-resume");
    }

    fn finish(&mut self) {
        let Some(c) = &self.capture else { return };
        let heard = if c.off { Heard::Cancelled } else { closing_passages(&c.pieces, self.s.closing_send(), &self.s.cancel_word) };
        // Quick write tidies up by itself.
        let tidy = c.local || c.way != Way::QuickWrite;
        self.drop_capture();
        match heard {
            Heard::Nothing => {
                self.state("nothing", "", "");
                reading(&self.app, "voice-resume");
            }
            Heard::Cancelled => {
                self.state("cancelled", "", "");
                reading(&self.app, "voice-over");
            }
            Heard::Say { text, .. } => {
                self.state("sending", &text, "");
                reading(&self.app, "voice-over");
                let app = self.app.clone();
                let ticket = TICKET.fetch_add(1, Ordering::Relaxed) + 1;
                *leaving().lock().unwrap() = Some(Leaving { ticket, text: text.clone() });
                // Its session may take a while to wake.
                std::thread::spawn(move || {
                    use crate::orchestrator::Spoken;
                    // From here it cannot be taken back; false: it was.
                    let go = || leaving().lock().unwrap().take_if(|l| l.ticket == ticket).is_some();
                    let (state, message) = match crate::orchestrator::spoken(&app, &text, true, tidy, &go) {
                        Ok(Spoken::TakenBack) => return,
                        Ok(Spoken::Sent(None)) => ("sent", String::new()),
                        Ok(Spoken::Sent(Some(title))) => ("sent-to", title),
                        Ok(Spoken::Held(title)) => ("held", title),
                        Ok(Spoken::Released) => ("released", String::new()),
                        Err(e) => {
                            // What you said is not lost with it.
                            let _ = app.clipboard().write_text(text.clone());
                            ("not-sent", e)
                        }
                    };
                    // You are saying something else already: the bubble shows that,
                    // and what became of this one beside it.
                    let elsewhere = || CAPTURING.load(Ordering::Relaxed) || TICKET.load(Ordering::Relaxed) != ticket;
                    if elsewhere() {
                        let _ = app.emit_to(BUBBLE, "ear-aside", json!({ "state": state, "message": message }));
                        return;
                    }
                    show(&app, json!({ "state": state, "text": text, "message": message, "passage": 0, "catch": false }));
                    hide_later(&app, if state == "not-sent" { 12_000 } else { 4_000 });
                });
            }
        }
    }

    fn end_with_error(&mut self, e: &str) {
        self.drop_capture();
        self.state("error", "", e);
        reading(&self.app, "voice-resume");
    }

    /// The key up, the keyboard and the clipboard given back.
    fn drop_capture(&mut self) {
        CAPTURING.store(false, Ordering::Relaxed);
        self.called = None;
        let Some(mut c) = self.capture.take() else { return };
        c.hold = None;
        if let Some(live) = c.live.take() {
            live.drop_text();
        }
        web(&self.app, false, true);
        PASSAGE.fetch_add(1, Ordering::Relaxed);
        if let Catch::Bubble(before) = &c.catch {
            take_keyboard(&self.app, false);
            before.focus();
        }
        if let Some(text) = c.clipboard.filter(|_| !c.pieces.is_empty()) {
            let _ = self.app.clipboard().write_text(text);
        }
        self.near.clear();
    }
}

// ---------------------------------------------------------------------------
// The bubble
// ---------------------------------------------------------------------------

/// CortX's dictation on the passage that opens: its words in the bubble as
/// they come, its text to the ear in the end.
fn write_out(app: &AppHandle, sound: Vec<f32>) -> voice_local::Live {
    let passage = PASSAGE.load(Ordering::Relaxed);
    let bubble = app.clone();
    voice_local::Live::start(
        app,
        sound,
        move |text| {
            let _ = bubble.emit_to(BUBBLE, "ear-partial", json!({ "passage": passage, "text": text }));
        },
        move |text| order(Order::Text { passage, text }),
    )
}

/// The bubble's recognition on this passage, or its end. `preview`: its words
/// are only shown.
fn web(app: &AppHandle, on: bool, preview: bool) {
    let language = app
        .try_state::<AppState>()
        .and_then(|s| cortx_core::orchestrator::with_own_voice(&s.storage.get_settings()).terminal.voice_language)
        .filter(|l| !l.trim().is_empty())
        .unwrap_or_else(|| "fr-FR".into());
    let _ = app.emit_to(BUBBLE, "ear-web", json!({ "passage": PASSAGE.load(Ordering::Relaxed), "on": on, "preview": preview, "language": language }));
}

fn web_preview(app: &AppHandle) -> bool {
    app.try_state::<AppState>().is_some_and(|state| cortx_core::orchestrator::web_preview(&state.storage.get_settings()))
}

/// The system's own dictation, for the field that has the focus.
fn system_dictation(app: &AppHandle) -> Result<(), String> {
    if cfg!(windows) {
        crate::voice::voice_windows_typing()
    } else {
        crate::voice::voice_system_dictation(app.clone())
    }
}

/// What you said is being tidied up by Claude, before it goes.
pub fn tidying(app: &AppHandle, text: &str) {
    if !CAPTURING.load(Ordering::Relaxed) {
        show(app, json!({ "state": "tidying", "text": text, "message": "", "passage": 0, "catch": false }));
    }
}

/// What is read aloud in the windows: `voice-pause` while you speak,
/// `voice-resume` when you said nothing, `voice-over` when you did (what came
/// since is still read), `ear-hush` to stop it all.
fn reading(app: &AppHandle, what: &str) {
    let _ = app.emit(what, ());
}

fn shown() -> &'static Mutex<Option<Value>> {
    static S: Mutex<Option<Value>> = Mutex::new(None);
    &S
}

/// What the bubble shows; kept for one that is still opening.
fn show(app: &AppHandle, state: Value) {
    *shown().lock().unwrap() = Some(state.clone());
    let _ = app.emit_to(BUBBLE, "ear-state", state);
}

#[tauri::command]
pub fn ear_shown() -> Option<Value> {
    shown().lock().unwrap().clone()
}

const BUBBLE_SIZE: (f64, f64) = (460.0, 190.0);

/// Built hidden when the ear starts, so that it shows at once.
fn bubble(app: &AppHandle) -> Option<tauri::WebviewWindow> {
    if let Some(w) = app.get_webview_window(BUBBLE) {
        return Some(w);
    }
    tauri::WebviewWindowBuilder::new(app, BUBBLE, tauri::WebviewUrl::App("index.html".into()))
        .title("CortX")
        .inner_size(BUBBLE_SIZE.0, BUBBLE_SIZE.1)
        .transparent(true)
        .decorations(false)
        .shadow(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible_on_all_workspaces(true)
        .focused(false)
        .focusable(false)
        .visible(false)
        .build()
        .map_err(|e| log::warn!("ear: the bubble did not open: {e}"))
        .ok()
}

/// Above the taskbar, at the bottom of the screen the pointer is on; the
/// window you are in keeps the focus.
fn show_bubble(app: &AppHandle) {
    HIDE.fetch_add(1, Ordering::Relaxed);
    let Some(w) = bubble(app) else { return };
    if w.is_visible().unwrap_or(false) {
        return;
    }
    let monitor = app.cursor_position().ok().and_then(|p| app.monitor_from_point(p.x, p.y).ok().flatten()).or_else(|| w.primary_monitor().ok().flatten());
    if let Some(m) = monitor {
        let (area, k) = (m.work_area(), m.scale_factor());
        let (width, height) = (BUBBLE_SIZE.0 * k, BUBBLE_SIZE.1 * k);
        let x = area.position.x as f64 + (area.size.width as f64 - width) / 2.0;
        let y = area.position.y as f64 + area.size.height as f64 - height - 12.0 * k;
        let _ = w.set_position(tauri::PhysicalPosition::new(x as i32, y as i32));
    }
    desktop::show_quietly(&w);
}

static HIDE: AtomicU64 = AtomicU64::new(0);

fn hide_bubble(app: &AppHandle) {
    HIDE.fetch_add(1, Ordering::Relaxed);
    if let Some(w) = app.get_webview_window(BUBBLE) {
        desktop::hide(&w);
    }
}

/// Unless something else has been shown meanwhile.
fn hide_later(app: &AppHandle, ms: u64) {
    let (app, at) = (app.clone(), HIDE.fetch_add(1, Ordering::Relaxed) + 1);
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(ms));
        if HIDE.load(Ordering::Relaxed) == at {
            hide_bubble(&app);
        }
    });
}

fn take_keyboard(app: &AppHandle, on: bool) {
    if let Some(w) = app.get_webview_window(BUBBLE) {
        let _ = w.set_focusable(on);
        if on {
            let _ = w.set_focus();
            std::thread::sleep(Duration::from_millis(60));
        }
    }
}

/// The pointer is over the bubble: it stays.
#[tauri::command]
pub fn ear_bubble(app: AppHandle, keep: bool) {
    // What is read stays until it has been.
    if TOLD.load(Ordering::Relaxed) && SPEAKING.load(Ordering::Relaxed) {
        return;
    }
    if keep {
        // Not for good: the pointer may just have been there already.
        hide_later(&app, 12_000);
    } else {
        hide_later(&app, 1_500);
    }
}

/// The orchestrator answered, and is not read aloud: shown for the time it takes to read.
pub fn said(app: &AppHandle, text: &str) {
    if running().lock().unwrap().is_none() || CAPTURING.load(Ordering::Relaxed) {
        return;
    }
    tell(app, "said", "", text);
    hide_later(app, (3_500 + text.chars().count() as u64 * 55).min(12_000));
}

/// What is being read aloud, in the bubble as long as it is, as you chose.
fn show_reading(app: &AppHandle) {
    let now = || readers().lock().unwrap().values().next_back().filter(|r| r.bubble && !r.text.is_empty()).cloned();
    let Some(r) = now() else { return };
    if CAPTURING.load(Ordering::Relaxed) {
        return;
    }
    match crate::orchestrator::settings(app).reading_bubble.as_str() {
        "never" => {}
        // You may leave CortX, or come back, while it reads.
        "away" => {
            static WATCHING: AtomicBool = AtomicBool::new(false);
            if WATCHING.swap(true, Ordering::SeqCst) {
                return;
            }
            let app = app.clone();
            std::thread::spawn(move || {
                let mut told: Option<String> = None;
                while let Some(r) = now() {
                    if !CAPTURING.load(Ordering::Relaxed) {
                        let here = app.webview_windows().iter().any(|(label, w)| label != BUBBLE && w.is_focused().unwrap_or(false));
                        let telling = TOLD.load(Ordering::Relaxed);
                        if here && telling {
                            TOLD.store(false, Ordering::Relaxed);
                            hide_bubble(&app);
                        } else if !here && (!telling || told.as_ref() != Some(&r.text)) {
                            tell(&app, "reading", &r.title, &r.text);
                            told = Some(r.text);
                        }
                    }
                    std::thread::sleep(Duration::from_millis(300));
                }
                WATCHING.store(false, Ordering::SeqCst);
            });
        }
        _ => tell(app, "reading", &r.title, &r.text),
    }
}

fn tell(app: &AppHandle, state: &str, title: &str, text: &str) {
    show_bubble(app);
    TOLD.store(true, Ordering::Relaxed);
    show(app, json!({ "state": state, "text": text, "message": title, "passage": 0, "catch": false }));
}

// ---------------------------------------------------------------------------
// The desktop around: keys, focus, clipboard
// ---------------------------------------------------------------------------

#[cfg(windows)]
mod desktop {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED};
    use windows::Win32::System::DataExchange::GetClipboardSequenceNumber;
    use windows::Win32::UI::Accessibility::{CUIAutomation, IUIAutomation, UIA_ComboBoxControlTypeId, UIA_DocumentControlTypeId, UIA_EditControlTypeId};
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        GetAsyncKeyState, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS, KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP, VIRTUAL_KEY, VK_RCONTROL,
        VK_RMENU, VK_RSHIFT,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, SetForegroundWindow, SetWindowPos, HWND_TOPMOST, SET_WINDOW_POS_FLAGS, SWP_HIDEWINDOW, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_SHOWWINDOW,
    };

    pub struct Window(isize);

    pub fn front() -> Window {
        Window(unsafe { GetForegroundWindow() }.0 as isize)
    }

    impl Window {
        pub fn focus(&self) {
            if self.0 != 0 {
                let _ = unsafe { SetForegroundWindow(HWND(self.0 as *mut _)) };
            }
        }
    }

    fn down(key: i32) -> bool {
        unsafe { GetAsyncKeyState(key) < 0 }
    }
    pub fn right_ctrl_down() -> bool {
        down(i32::from(VK_RCONTROL.0))
    }
    /// Any other key, or a button of the mouse. 0x11: Ctrl, whichever it is.
    pub fn another_key_down() -> bool {
        (1..0xFF).any(|k| k != 0x11 && k != i32::from(VK_RCONTROL.0) && down(k))
    }

    pub fn clipboard_sequence() -> u32 {
        unsafe { GetClipboardSequenceNumber() }
    }

    /// Does a place to type have the focus? Asked of Windows' accessibility
    /// interface, as quick write does not say where it would type.
    pub fn typing_somewhere() -> bool {
        let look = || unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let uia: IUIAutomation = CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER)?;
            let kind = uia.GetFocusedElement()?.CurrentControlType()?;
            windows::core::Result::Ok([UIA_EditControlTypeId, UIA_DocumentControlTypeId, UIA_ComboBoxControlTypeId].contains(&kind))
        };
        // An app that does not answer must not hold the dictation.
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || tx.send(look().unwrap_or(false)));
        rx.recv_timeout(std::time::Duration::from_millis(400)).unwrap_or(false)
    }

    /// The bubble is shown and hidden here, not by Tauri: its `show` takes the
    /// focus. But Tauri keeps its own idea of what is visible, and does
    /// nothing when asked for what it thinks is so already; it also puts that
    /// idea back with each change of style (`set_focusable`). So it is told
    /// once that the bubble is visible (the first time, it shows a window built
    /// without focus without giving it any), and not again.
    pub fn show_quietly(w: &tauri::WebviewWindow) {
        static TOLD: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
        if !TOLD.swap(true, std::sync::atomic::Ordering::SeqCst) {
            let _ = w.show();
        }
        place(w, SWP_SHOWWINDOW);
    }

    pub fn hide(w: &tauri::WebviewWindow) {
        place(w, SWP_HIDEWINDOW);
    }

    fn place(w: &tauri::WebviewWindow, how: SET_WINDOW_POS_FLAGS) {
        let window = w.clone();
        let _ = w.run_on_main_thread(move || {
            if let Ok(hwnd) = window.hwnd() {
                let _ = unsafe { SetWindowPos(hwnd, Some(HWND_TOPMOST), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | how) };
            }
        });
    }

    /// A key held down, up again when this is dropped, whatever happens.
    pub struct Hold(VIRTUAL_KEY);

    fn press(key: VIRTUAL_KEY, up: bool) -> bool {
        // The right-hand keys are told from the left ones by their scan code
        // and the extended flag: both are given, as a keyboard does.
        let (scan, extended) = match key {
            VK_RSHIFT => (0x36, KEYBD_EVENT_FLAGS(0)),
            VK_RMENU => (0x38, KEYEVENTF_EXTENDEDKEY),
            _ => (0x1D, KEYEVENTF_EXTENDEDKEY),
        };
        let input = INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT { wVk: key, wScan: scan, dwFlags: if up { extended | KEYEVENTF_KEYUP } else { extended }, time: 0, dwExtraInfo: 0 },
            },
        };
        unsafe { SendInput(&[input], std::mem::size_of::<INPUT>() as i32) == 1 }
    }

    impl Hold {
        pub fn press(name: &str) -> Result<Self, String> {
            let key = match name {
                "rightAlt" => VK_RMENU,
                "rightShift" => VK_RSHIFT,
                _ => VK_RCONTROL,
            };
            press(key, false).then_some(Hold(key)).ok_or_else(|| "blocked-key".into())
        }
    }

    impl Drop for Hold {
        fn drop(&mut self) {
            press(self.0, true);
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LCONTROL};

        fn down(k: VIRTUAL_KEY) -> bool {
            (unsafe { GetAsyncKeyState(k.0 as i32) } as u16 & 0x8000) != 0
        }

        /// On a real desktop (the Windows job of CI).
        #[test]
        #[ignore]
        fn the_right_key_is_held_then_released() {
            for (name, key) in [("rightCtrl", VK_RCONTROL), ("rightAlt", VK_RMENU), ("rightShift", VK_RSHIFT)] {
                let hold = Hold::press(name).unwrap();
                std::thread::sleep(std::time::Duration::from_millis(80));
                assert!(down(key), "{name} is held");
                assert!(!down(VK_LCONTROL), "{name}: not the left one");
                drop(hold);
                std::thread::sleep(std::time::Duration::from_millis(80));
                assert!(!down(key), "{name} is up again");
            }
        }

        /// A real bubble: shown without the focus, hidden, shown again, given
        /// the keyboard and hidden again. A program that opens windows needs a
        /// manifest, which `cargo test` does not give: only built by
        /// `orchestrator-build.yml`, which does.
        #[cfg(window_test)]
        #[test]
        #[ignore]
        fn the_bubble_shows_and_closes() {
            use tauri::Manager;
            let app = tauri::Builder::default()
                .any_thread()
                .build(tauri::test::mock_context(tauri::test::noop_assets()))
                .unwrap();
            let handle = app.handle().clone();
            let checks = std::thread::spawn(move || {
                let wait = || std::thread::sleep(std::time::Duration::from_millis(700));
                wait();
                let visible = || handle.get_webview_window(super::super::BUBBLE).is_some_and(|w| w.is_visible().unwrap());
                let ours = || handle.get_webview_window(super::super::BUBBLE).unwrap().hwnd().unwrap().0 as isize == front().0;
                let mut seen = Vec::new();
                for _ in 0..2 {
                    super::super::show_bubble(&handle);
                    wait();
                    seen.push(("shown", visible()));
                    seen.push(("no focus", !ours()));
                    super::super::hide_bubble(&handle);
                    wait();
                    seen.push(("hidden", !visible()));
                }
                super::super::show_bubble(&handle);
                wait();
                super::super::take_keyboard(&handle, true);
                wait();
                seen.push(("shown with the keyboard", visible()));
                super::super::take_keyboard(&handle, false);
                wait();
                super::super::hide_bubble(&handle);
                wait();
                seen.push(("hidden after the keyboard", !visible()));
                handle.exit(0);
                seen
            });
            app.run_return(|_, _| {});
            let seen = checks.join().unwrap();
            eprintln!("{seen:?}");
            assert!(seen.iter().all(|(_, ok)| *ok), "{seen:?}");
        }

        #[test]
        #[ignore]
        fn the_clipboard_says_it_changed() {
            let before = clipboard_sequence();
            let set = std::process::Command::new("powershell").args(["-NoProfile", "-Command", "Set-Clipboard 'heard'"]).status().unwrap();
            assert!(set.success());
            assert_ne!(clipboard_sequence(), before);
        }

        #[test]
        #[ignore]
        fn a_text_field_is_seen() {
            let field = r#"Add-Type -AssemblyName System.Windows.Forms; $f = New-Object Windows.Forms.Form; $f.TopMost = $true; $t = New-Object Windows.Forms.TextBox; $f.Controls.Add($t); $f.Add_Shown({ $f.Activate(); $t.Focus() }); $k = New-Object Windows.Forms.Timer; $k.Interval = 9000; $k.Add_Tick({ $f.Close() }); $k.Start(); [Windows.Forms.Application]::Run($f)"#;
            let mut child = std::process::Command::new("powershell").args(["-NoProfile", "-STA", "-Command", field]).spawn().unwrap();
            let seen = (0..30).any(|_| {
                std::thread::sleep(std::time::Duration::from_millis(250));
                typing_somewhere()
            });
            let _ = child.kill();
            let _ = child.wait();
            assert!(seen);
        }
    }
}

/// Elsewhere quick write is not driven: CortX's own dictation is used.
#[cfg(not(windows))]
mod desktop {
    pub struct Window;
    pub fn front() -> Window {
        Window
    }
    impl Window {
        pub fn focus(&self) {}
    }
    pub fn clipboard_sequence() -> u32 {
        0
    }
    pub fn right_ctrl_down() -> bool {
        false
    }
    pub fn another_key_down() -> bool {
        false
    }
    pub fn typing_somewhere() -> bool {
        false
    }
    pub fn show_quietly(w: &tauri::WebviewWindow) {
        let _ = w.show();
    }
    pub fn hide(w: &tauri::WebviewWindow) {
        let _ = w.hide();
    }
    pub struct Hold;
    impl Hold {
        pub fn press(_: &str) -> Result<Self, String> {
            Err("windows-only".into())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_key_on_its_own_is_told_from_a_shortcut() {
        let at = Instant::now();
        // Each: when (ms), the key, another one.
        let run = |steps: &[(u64, bool, bool)]| {
            let mut key = LoneKey::default();
            steps.iter().flat_map(|&(ms, down, another)| key.look(down, another, at + Duration::from_millis(ms))).copied().collect::<Vec<bool>>()
        };
        assert_eq!(run(&[(0, true, false), (100, true, false), (200, true, false), (900, true, false), (1000, false, false)]), [true, false], "held");
        assert_eq!(run(&[(0, true, false), (80, false, false)]), [true, false], "pressed");
        assert_eq!(run(&[(0, true, false), (60, true, true), (300, true, false), (400, false, false)]), [false; 0], "Ctrl+C");
        // Typing while you speak does not cut you off.
        assert_eq!(run(&[(0, true, false), (200, true, false), (400, true, true), (900, false, false)]), [true, false]);
        assert_eq!(run(&[(0, false, false)]), [false; 0]);
    }

    /// Your word against answers read aloud: how often a voice would cut itself
    /// off without the speakers being listened to. `CORTX_READ_WAVS`: a folder of
    /// 16 kHz wavs. Needs the word recorded on this machine.
    #[test]
    #[ignore]
    fn the_word_against_answers_read_aloud() {
        let word = load_word("wake").expect("no word recorded");
        let (_, components, _) = voice::load_catalog(&std::env::temp_dir());
        let (c, _) = voice::component_for(&components, "parakeet", &voice::current_platform()).unwrap();
        voice_local::ensure_ort(&voice::runtime_dir(&voice::voice_root(), &c.id)).unwrap();
        let mut n = Networks::load(&ear_dir()).unwrap();
        println!("own {:.3} other {:.3} threshold 25: {:.3} 50: {:.3} 80: {:.3}, {} ms", word.own, word.other, word.threshold(25), word.threshold(50), word.threshold(80), word.typical_ms());
        let mut files: Vec<_> = std::fs::read_dir(std::env::var("CORTX_READ_WAVS").unwrap()).unwrap().flatten().map(|f| f.path()).filter(|p| p.extension().is_some_and(|e| e == "wav")).collect();
        files.sort();
        for path in files {
            let audio = read_wav(&path);
            let mut near = VecDeque::new();
            let (mut best, mut at) = (f32::INFINITY, 0);
            for (i, f) in embeddings(&mut n, &audio, 0).unwrap().into_iter().enumerate() {
                near.push_back(f);
                let s = score(&word, &mut near);
                if s < best {
                    (best, at) = (s, i * 80);
                }
            }
            println!("{:<40} {:>5.1} s  best {best:.3} at {at} ms", path.file_stem().unwrap().to_string_lossy(), audio.len() as f32 / 16_000.0);
        }
    }

    /// The speakers can be listened to, and say what they play.
    #[cfg(windows)]
    #[test]
    #[ignore]
    fn the_speakers_are_heard() {
        let mut mic = Mic::of(true).unwrap();
        let mut heard = Vec::new();
        for _ in 0..40 {
            heard.extend(mic.take(Duration::from_millis(50)));
        }
        println!("{} ms, level {}", heard.len() / 16, level(&heard));
    }

    fn read_wav(path: &Path) -> Vec<f32> {
        let wav = std::fs::read(path).unwrap();
        assert_eq!(u32::from_le_bytes(wav[24..28].try_into().unwrap()), 16_000);
        wav[44..].chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]]) as f32 / 32768.0).collect()
    }

    /// Over the network: the models and ONNX Runtime as the app downloads
    /// them, checked and run.
    #[test]
    #[ignore]
    fn models_download_and_run() {
        let dir = std::env::temp_dir().join("cortx-ear-models");
        let catalog = voice::parse_catalog(voice::BUILTIN_CATALOG).unwrap();
        let (_, runtime) = voice::component_for(&catalog.components, "parakeet", &voice::current_platform()).unwrap();
        let client = voice_download::client().unwrap();
        let rt = tokio::runtime::Runtime::new().unwrap();
        for f in model_files().iter().chain(runtime) {
            rt.block_on(voice_download::fetch(&client, f, &dir, &AtomicBool::new(false), &mut |_| {})).unwrap();
        }
        voice_local::ensure_ort(&dir).unwrap();
        let mut n = Networks::load(&dir).unwrap();
        assert!(n.voice(&[0.0; VAD_STEP]).unwrap() < 0.3, "silence is no voice");
        assert_eq!(n.embed(&vec![0.01; WINDOW]).unwrap().len(), cortx_core::wake::DIM);
    }

    /// The real networks over recordings. `CORTX_EAR`: a folder with the three
    /// models, ONNX Runtime, and for each voice a folder of `voices/` with
    /// `word-*.wav`, `speech.wav`, `yes-*.wav` (the word is in them) and `no-*.wav`.
    #[test]
    #[ignore]
    fn words_on_real_speech() {
        let base = PathBuf::from(std::env::var("CORTX_EAR").expect("CORTX_EAR"));
        voice_local::ensure_ort(&base).unwrap();
        let mut n = Networks::load(&base).unwrap();
        let wavs = |dir: &Path, prefix: &str| {
            let mut v: Vec<_> = std::fs::read_dir(dir).unwrap().flatten().map(|e| e.path()).collect();
            v.retain(|p| p.file_name().unwrap().to_string_lossy().starts_with(prefix));
            v.sort();
            v.iter().map(|p| read_wav(p)).collect::<Vec<_>>()
        };
        let (mut missed, mut wrong, mut used) = (0, 0, 0);
        for dir in std::fs::read_dir(base.join("voices")).unwrap().flatten().map(|e| e.path()) {
            let name = dir.file_name().unwrap().to_string_lossy().to_string();
            let words: Result<Vec<_>, _> = wavs(&dir, "word-").iter().map(|a| word_frames(&mut n, a)).collect();
            let words = match words {
                Ok(w) => w,
                Err(e) => {
                    eprintln!("{name}: {e}");
                    continue;
                }
            };
            let speech: Vec<_> = wavs(&dir, "speech").iter().map(|a| embeddings(&mut n, a, 0).unwrap()).collect();
            let word = match WakeWord::calibrate(&words, &speech) {
                Ok(w) => w,
                Err(e) => {
                    eprintln!("{name}: {e}");
                    continue;
                }
            };
            let t = word.threshold(50);
            let mut heard = |audio: &[f32]| {
                let f: Vec<Frame> = embeddings(&mut n, audio, 0).unwrap().iter().map(|f| word.measure(f)).collect();
                (4..=f.len()).map(|e| word.score(&f[..e])).fold(f32::INFINITY, f32::min)
            };
            let yes: Vec<f32> = wavs(&dir, "yes-").iter().map(|a| heard(a)).collect();
            let no: Vec<f32> = wavs(&dir, "no-").iter().map(|a| heard(a)).collect();
            let (m, w) = (yes.iter().filter(|s| **s > t).count(), no.iter().filter(|s| **s <= t).count());
            eprintln!("{}: own {:.3} other {:.3} threshold {t:.3} usable {} | missed {m}/{} wrong {w}/{}", name, word.own, word.other, word.usable(), yes.len(), no.len());
            if word.usable() {
                used += 1;
                missed += m;
                wrong += w;
            }
        }
        let audio = vec![0.01f32; WINDOW];
        let t = Instant::now();
        (0..50).for_each(|_| drop(n.embed(&audio).unwrap()));
        let embed = t.elapsed() / 50;
        let t = Instant::now();
        (0..200).for_each(|_| assert!(n.voice(&audio[..VAD_STEP]).unwrap() < 0.9));
        eprintln!("an embedding (every 80 ms of voice): {embed:?}; voice or not (every 32 ms): {:?}", t.elapsed() / 200);
        assert!(used >= 2 && wrong == 0, "{used} voices usable, {wrong} false alarms, {missed} missed");
    }
}
