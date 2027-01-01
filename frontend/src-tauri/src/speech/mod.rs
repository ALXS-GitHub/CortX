//! Reading aloud with a natural voice: small neural models run here, on the
//! processor, through the ONNX Runtime the local dictation already uses. The
//! system's voices, as the webview gives them, sound like robots on Windows:
//! its good ones are not among them.
//!
//! The webview asks for one sentence or two at a time (`speech_make`) and
//! plays them: the first is heard while the next is made.

mod pocket;
mod supertonic;

use crate::commands::AppState;
use crate::{voice_download, voice_local};
use cortx_core::voice::{self, VoiceFile};
use ort::session::Session;
use serde::Serialize;
use serde_json::json;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

/// It leaves memory after this long without a word.
const REST: Duration = Duration::from_secs(300);

trait Voice: Send {
    /// The sound of `text`, and its rate.
    fn say(&mut self, text: &str, voice: &str, language: &str, speed: f32) -> Result<(Vec<f32>, u32), String>;
}

pub struct SpeechModel {
    id: &'static str,
    name: &'static str,
    maker: &'static str,
    /// The language it speaks, when it is only one.
    language: Option<&'static str>,
    voices: &'static [&'static str],
    /// At a fixed revision: the checksums are its files'.
    source: &'static str,
    /// path, bytes, sha256
    files: &'static [(&'static str, u64, &'static str)],
    load: fn(&Path) -> Result<Box<dyn Voice>, String>,
}

const SUPERTONIC_VOICES: &[&str] = &["F1", "F2", "F3", "F4", "F5", "M1", "M2", "M3", "M4", "M5"];

fn supertonic(dir: &Path) -> Result<Box<dyn Voice>, String> {
    Ok(Box::new(supertonic::Supertonic::load(dir)?))
}
fn pocket(dir: &Path) -> Result<Box<dyn Voice>, String> {
    Ok(Box::new(pocket::Pocket::load(dir)?))
}

/// The best first: what reads aloud when you chose none is the first one here.
pub const MODELS: &[SpeechModel] = &[
    SpeechModel {
        id: "supertonic-3",
        name: "Supertonic 3",
        maker: "Supertone",
        language: None,
        voices: SUPERTONIC_VOICES,
        source: "https://huggingface.co/supertone-oss-archive/supertonic-3/resolve/aafc6e32416a594460b32413efc49d7fe4ce6d46",
        files: &[
            ("onnx/duration_predictor.onnx", 3_700_147, "c3eb91414d5ff8a7a239b7fe9e34e7e2bf8a8140d8375ffb14718b1c639325db"),
            ("onnx/text_encoder.onnx", 36_416_150, "c7befd5ea8c3119769e8a6c1486c4edc6a3bc8365c67621c881bbb774b9902ff"),
            ("onnx/vector_estimator.onnx", 256_534_781, "883ac868ea0275ef0e991524dc64f16b3c0376efd7c320af6b53f5b780d7c61c"),
            ("onnx/vocoder.onnx", 101_424_195, "085de76dd8e8d5836d6ca66826601f615939218f90e519f70ee8a36ed2a4c4ba"),
            ("onnx/tts.json", 8_253, "42078d3aef1cd43ab43021f3c54f47d2d75ceb4e75f627f118890128b06a0d09"),
            ("onnx/unicode_indexer.json", 277_676, "9bf7346e43883a81f8645c81224f786d43c5b57f3641f6e7671a7d6c493cb24f"),
            ("voice_styles/F1.json", 292_046, "bbdec6ee00231c2c742ad05483df5334cab3b52fda3ba38e6a07059c4563dbc2"),
            ("voice_styles/F2.json", 292_423, "7c722c6a72707b1a77f035d67f0d1351ba187738e06f7683e8c72b1df3477fc6"),
            ("voice_styles/F3.json", 290_794, "12f6ef2573baa2defa1128069cb59f203e3ab67c92af77b42df8a0e3a2f7c6ab"),
            ("voice_styles/F4.json", 291_808, "c2fa764c1225a76dfc3e2c73e8aa4f70d9ee48793860eb34c295fff01c2e032b"),
            ("voice_styles/F5.json", 291_479, "45966e73316415626cf41a7d1c6f3b4c70dbc1ba2bee5c1978ef0ce33244fc8d"),
            ("voice_styles/M1.json", 291_748, "e35604687f5d23694b8e91593a93eec0e4eca6c0b02bb8ed69139ab2ea6b0a5b"),
            ("voice_styles/M2.json", 292_055, "b76cbf62bac707c710cf0ae5aba5e31eea1a6339a9734bfae33ab98499534a50"),
            ("voice_styles/M3.json", 290_198, "ea1ac35ccb91b0d7ecad533a2fbd0eec10c91513d8951e3b25fbba99954e159b"),
            ("voice_styles/M4.json", 291_522, "ca8eefad4fcd989c9379032ff3e50738adc547eeb5e221b82593a6d7b3bac303"),
            ("voice_styles/M5.json", 291_469, "dd22b92740314321f8ae11c5e87f8dd60d060f15dd3a632b5adf77f471f77af2"),
        ],
        load: supertonic,
    },
    SpeechModel {
        id: "pocket-fr",
        name: "Pocket TTS",
        maker: "Kyutai",
        language: Some("fr"),
        voices: pocket::VOICES,
        source: "https://huggingface.co/Alias-Alias/pocket-3-3-0-tts-onnx/resolve/71a4d6d11a76e26b98709fa163477c77d16bdbdb/fr",
        files: &[
            ("text_conditioner_int8.onnx", 16_388_338, "6127b51df140da0123123aa929a9453fc9a63a7cfebdc33f8a1f3fb46c5f2139"),
            ("flow_lm_main_int8.onnx", 76_397_201, "1c6611cc3d524843e990e3abfdc15ce84f16f7a9250b5970b0255df4759fe70b"),
            ("flow_lm_flow_int8.onnx", 10_040_048, "8c72996bdcae9ea4a981b6afc0a40986523525aaa5491c09ef9546c14becd272"),
            ("mimi_decoder_int8.onnx", 22_638_621, "d7b00abae02b2916f0be6d42bfbe14e87e0b4f1aaa25b1d5778a1f128edb6bb6"),
            ("bundle.json", 13_638, "0894c2fc533b0a94d1f120fa9f959f4125ccff2443ac5362925989a5fcdd7fae"),
            ("tokenizer.json", 246_403, "6211acffe9cb95172f71f0051f18e26ea305b2b32ea00b331ee976551c70887f"),
            ("voices.bin", 52_404_520, "a43532290caa733c6670bc52427f0ed9f709c43867049f3e511f85568fcf9c5c"),
        ],
        load: pocket,
    },
    SpeechModel {
        id: "supertonic-2",
        name: "Supertonic 2",
        maker: "Supertone",
        language: None,
        voices: SUPERTONIC_VOICES,
        source: "https://huggingface.co/supertone-oss-archive/supertonic-2/resolve/7edbcd0bba8cd579100a353a9e0b2b49cad7c875",
        files: &[
            ("onnx/duration_predictor.onnx", 1_521_526, "6d556b3691165c364be91dc0bd894656b5949f5acd2750d8ec2f954010845011"),
            ("onnx/text_encoder.onnx", 27_431_318, "dd5f535ed629f7df86071043e15f541ce1b2ab7f1bdbce4c7892b307bca79fa3"),
            ("onnx/vector_estimator.onnx", 132_471_364, "105e9d66fd8756876b210a6b4aa03fc393b1eaca3a8dadcc8d9a3bc785c86a35"),
            ("onnx/vocoder.onnx", 101_405_066, "19bd51f47a186069c752403518a40f7ea4c647455056d2511f7249691ecddf7c"),
            ("onnx/tts.json", 8_699, "ee531d9af9b80438a2ed703e22155ee6c83b12595ab22fd3bb6de94c7502fe96"),
            ("onnx/unicode_indexer.json", 262_196, "b7662a73a0703f43b97c0f2e089f8e8325e26f5d841aca393b5a54c509c92df1"),
            ("voice_styles/F1.json", 420_050, "6106950ebeb8a5da29ea22075f605db659cd07dbc288a68292543d9129aa250f"),
            ("voice_styles/F2.json", 420_293, "8b97feb16d79ac0447136796708feac5f83dbabe92a5be1168212653c38729ae"),
            ("voice_styles/F3.json", 419_887, "7eda5bccb4e6eb7f228fa182462d5fcf982d77628234603599027f0734d70c29"),
            ("voice_styles/F4.json", 419_642, "e056fc2bee393edc8bff761eb28f33fb461e8dad828c3b05348a010ac1b7bb79"),
            ("voice_styles/F5.json", 419_709, "ce7645ad7e3c13cca04e0d62bf890ef9ac401988005ba8f5e9c9b59257bc6931"),
            ("voice_styles/M1.json", 420_510, "a04c823cbda6dd1c7de131ec68fea83bbb70d7f29d61623304eb871e3b83b5a1"),
            ("voice_styles/M2.json", 420_285, "7ddd07bf873a3fd67d09ef4e8293b486beb658158b47e371166198e4c6926072"),
            ("voice_styles/M3.json", 420_005, "e8e77a56459e4dc8cdfeb88e6f778dc9a0adf22e1184414f4b0e82a5d1edbe72"),
            ("voice_styles/M4.json", 419_957, "95322725e4d25d9ed4e7dcccbf0f3726b0e9a2471d876b7942373218dbd30174"),
            ("voice_styles/M5.json", 419_619, "be52f82327da63ff18481ce2dd8060c7df432e0168d748745ef3e21b92d706a5"),
        ],
        load: supertonic,
    },
];

impl SpeechModel {
    fn dir(&self) -> PathBuf {
        voice::voice_root().join("speech").join(self.id)
    }
    fn files(&self) -> Vec<VoiceFile> {
        self.files
            .iter()
            .map(|(path, size, sha)| VoiceFile { path: path.to_string(), url: format!("{}/{path}", self.source), entry: None, size: Some(*size), sha256: Some(sha.to_string()) })
            .collect()
    }
}

fn model(id: &str) -> Result<&'static SpeechModel, String> {
    MODELS.iter().find(|m| m.id == id).ok_or_else(|| format!("No voice model '{id}'."))
}

fn runtime(app: &AppHandle) -> Result<(PathBuf, Vec<VoiceFile>), String> {
    let (_, components, _) = voice::load_catalog(app.state::<AppState>().storage.app_dir());
    let (c, files) = voice::component_for(&components, "parakeet", &voice::current_platform()).ok_or("ONNX Runtime is not available for this system.")?;
    Ok((voice::runtime_dir(&voice::voice_root(), &c.id), files.to_vec()))
}

// ---------------------------------------------------------------------------
// What the models share
// ---------------------------------------------------------------------------

fn read<T: serde::de::DeserializeOwned>(path: &Path) -> Result<T, String> {
    let text = std::fs::read(path).map_err(|e| format!("{}: {e}", path.display()))?;
    serde_json::from_slice(&text).map_err(|e| format!("{}: {e}", path.display()))
}

fn session(path: &Path) -> Result<Session, String> {
    // Half the processor at most: it speaks while your agents work.
    let threads = std::thread::available_parallelism().map_or(2, |n| (n.get() / 2).clamp(1, 6));
    Session::builder()
        .and_then(|b| Ok(b.with_intra_threads(threads)?.with_inter_threads(1)?))
        .map_err(|e| e.to_string())?
        .commit_from_file(path)
        .map_err(|e| format!("{}: {e}", path.display()))
}

/// What the sound starts from: normal noise, the same each time, so that a
/// sentence is always said the same way.
struct Noise(u64);

impl Default for Noise {
    fn default() -> Self {
        Self(0x9E37_79B9_7F4A_7C15)
    }
}

impl Noise {
    fn uniform(&mut self) -> f64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        ((self.0 >> 11) as f64 / (1u64 << 53) as f64).max(1e-12)
    }
    fn take(&mut self, n: usize) -> Vec<f32> {
        (0..n).map(|_| ((-2.0 * self.uniform().ln()).sqrt() * (std::f64::consts::TAU * self.uniform()).cos()) as f32).collect()
    }
}

/// 16-bit mono.
fn wav(sound: &[f32], rate: u32) -> Vec<u8> {
    let bytes = (sound.len() * 2) as u32;
    let mut out = Vec::with_capacity(44 + bytes as usize);
    out.extend(b"RIFF");
    out.extend((36 + bytes).to_le_bytes());
    out.extend(b"WAVEfmt ");
    out.extend(16u32.to_le_bytes());
    out.extend([1u16.to_le_bytes(), 1u16.to_le_bytes()].concat());
    out.extend(rate.to_le_bytes());
    out.extend((rate * 2).to_le_bytes());
    out.extend([2u16.to_le_bytes(), 16u16.to_le_bytes()].concat());
    out.extend(b"data");
    out.extend(bytes.to_le_bytes());
    out.extend(sound.iter().flat_map(|s| ((s.clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes()));
    out
}

// ---------------------------------------------------------------------------
// For the windows
// ---------------------------------------------------------------------------

struct Held {
    id: &'static str,
    speaker: Box<dyn Voice>,
    used: Instant,
}

fn held() -> &'static Mutex<Option<Held>> {
    static H: OnceLock<Mutex<Option<Held>>> = OnceLock::new();
    H.get_or_init(|| Mutex::new(None))
}

/// The model being downloaded: one at a time.
static INSTALLING: Mutex<Option<&'static str>> = Mutex::new(None);
static CANCEL: AtomicBool = AtomicBool::new(false);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpeechModelView {
    id: &'static str,
    name: &'static str,
    maker: &'static str,
    language: Option<&'static str>,
    voices: &'static [&'static str],
    installed: bool,
    installing: bool,
    /// What is left to download.
    download_bytes: u64,
    disk_bytes: u64,
}

fn missing(app: &AppHandle, m: &SpeechModel) -> Result<Vec<(PathBuf, VoiceFile)>, String> {
    let (runtime_dir, runtime_files) = runtime(app)?;
    let all = runtime_files.into_iter().map(|f| (runtime_dir.clone(), f)).chain(m.files().into_iter().map(|f| (m.dir(), f)));
    Ok(all.filter(|(d, f)| !voice::files_present(d, std::slice::from_ref(f))).collect())
}

#[tauri::command]
pub fn speech_models(app: AppHandle) -> Vec<SpeechModelView> {
    let installing = *INSTALLING.lock().unwrap();
    MODELS
        .iter()
        .map(|m| {
            let left = missing(&app, m);
            SpeechModelView {
                id: m.id,
                name: m.name,
                maker: m.maker,
                language: m.language,
                voices: m.voices,
                installed: left.as_ref().is_ok_and(Vec::is_empty),
                installing: installing == Some(m.id),
                download_bytes: left.map(|l| l.iter().filter_map(|(_, f)| f.size).sum()).unwrap_or(0),
                disk_bytes: m.files.iter().filter_map(|(p, ..)| std::fs::metadata(m.dir().join(p)).ok()).map(|f| f.len()).sum(),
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
    let done = install(&app, m).await;
    *INSTALLING.lock().unwrap() = None;
    let _ = app.emit("speech-changed", ());
    match done {
        Err(e) if e == voice_download::CANCELLED => Ok(()),
        other => other,
    }
}

async fn install(app: &AppHandle, m: &'static SpeechModel) -> Result<(), String> {
    let client = voice_download::client()?;
    let left = missing(app, m)?;
    let total: u64 = left.iter().filter_map(|(_, f)| f.size).sum();
    let mut before = 0;
    let mut told = Instant::now();
    for (dir, f) in left {
        voice_download::fetch(&client, &f, &dir, &CANCEL, &mut |n| {
            if told.elapsed() > Duration::from_millis(200) {
                told = Instant::now();
                let _ = app.emit("speech-download", json!({ "id": m.id, "done": before + n, "total": total }));
            }
        })
        .await?;
        before += f.size.unwrap_or(0);
    }
    Ok(())
}

#[tauri::command]
pub fn speech_cancel_install() {
    CANCEL.store(true, Ordering::SeqCst);
}

/// The model only: ONNX Runtime also serves the dictation.
#[tauri::command]
pub fn speech_remove(app: AppHandle, id: String) -> Result<(), String> {
    let m = model(&id)?;
    {
        let mut slot = held().lock().unwrap();
        if slot.as_ref().is_some_and(|h| h.id == m.id) {
            *slot = None;
        }
    }
    let removed = match std::fs::remove_dir_all(m.dir()) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(()),
    };
    let _ = app.emit("speech-changed", ());
    removed
}

/// A sentence or two, as a WAV file.
#[tauri::command]
pub async fn speech_make(app: AppHandle, model_id: String, voice: String, text: String, language: String, rate: f32) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let m = model(&model_id)?;
        if !missing(&app, m)?.is_empty() {
            return Err(format!("{} is not downloaded (Settings > Agents > Voice).", m.name));
        }
        // Never a path: one of its own, or its first.
        let voice = m.voices.iter().find(|v| **v == voice).unwrap_or(&m.voices[0]);
        let mut slot = held().lock().unwrap();
        if slot.as_ref().is_none_or(|h| h.id != m.id) {
            let watched = slot.take().is_some();
            voice_local::ensure_ort(&runtime(&app)?.0)?;
            *slot = Some(Held { id: m.id, speaker: (m.load)(&m.dir())?, used: Instant::now() });
            if !watched {
                rest_later();
            }
        }
        let h = slot.as_mut().ok_or("no voice")?;
        h.used = Instant::now();
        let (sound, hz) = h.speaker.say(&text, voice, &language.to_lowercase(), rate.clamp(0.5, 2.0))?;
        h.used = Instant::now();
        Ok(tauri::ipc::Response::new(wav(&sound, hz)))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Until the model has left.
fn rest_later() {
    std::thread::spawn(|| loop {
        std::thread::sleep(Duration::from_secs(30));
        let mut slot = held().lock().unwrap();
        if slot.as_ref().is_none_or(|h| h.used.elapsed() >= REST) {
            *slot = None;
            return;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_wav_file_says_its_length() {
        let w = wav(&[0.0, 1.0, -1.0], 44_100);
        assert_eq!((w.len(), &w[..4], u32::from_le_bytes(w[40..44].try_into().unwrap())), (50, &b"RIFF"[..], 6));
        let n = Noise::default().take(20_000);
        let mean = n.iter().sum::<f32>() / 20_000.0;
        let spread = n.iter().map(|x| x * x).sum::<f32>() / 20_000.0;
        assert!(mean.abs() < 0.05 && (spread - 1.0).abs() < 0.05, "{mean} {spread}");
    }

    /// `SPEECH_DIR`: a folder with a model in each subfolder, by its id;
    /// `SPEECH_ORT`: ONNX Runtime's library; `SPEECH_OUT`: where the sounds
    /// go. `cargo test --lib speech:: -- --ignored`.
    #[test]
    #[ignore]
    fn speaks_for_real() {
        let root = PathBuf::from(std::env::var("SPEECH_DIR").unwrap());
        ort::init_from(std::env::var("SPEECH_ORT").unwrap()).unwrap().commit();
        for m in MODELS {
            let t = Instant::now();
            let mut s = (m.load)(&root.join(m.id)).unwrap();
            eprintln!("{} loaded in {:?}", m.id, t.elapsed());
            for voice in m.voices {
                let t = Instant::now();
                let text = "C'est envoyé à la session Zorg. Elle lance les tests, et je te dis quand c'est fini.";
                let (sound, rate) = s.say(text, voice, "fr", 1.0).unwrap();
                let seconds = sound.len() as f32 / rate as f32;
                let loud = sound.iter().fold(0.0f32, |m, x| m.max(x.abs()));
                eprintln!("  {voice}: {seconds:.1} s of sound in {:?}, peak {loud:.2}", t.elapsed());
                if let Ok(out) = std::env::var("SPEECH_OUT") {
                    std::fs::write(Path::new(&out).join(format!("{}-{voice}.wav", m.id)), wav(&sound, rate)).unwrap();
                }
                assert!((2.0..12.0).contains(&seconds) && loud > 0.05);
            }
        }
    }
}
