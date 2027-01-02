//! Local dictation (Settings > Agents > Voice, the **Local** mode): speech to
//! text on this machine, with a model you downloaded — no service, no limit.
//!
//! - **Models**: the catalog and the disk are `cortx_core::voice`'s; here
//!   they are downloaded (`voice_download.rs`), loaded and run. Parakeet runs
//!   on ONNX Runtime, which is not in the app: it is downloaded like a model
//!   (a component, ~20 MB) and loaded at run time (`ort`'s `load-dynamic`).
//!   Whisper and the GGUF models run on transcribe.cpp, built into the app;
//!   the others on audio.cpp, the program of the natural voices, downloaded
//!   too (`voice_audiocpp.rs`).
//! - **Where it runs**: `voice_local_processor` — `auto` (the GPU when there
//!   is one: DirectML on Windows, Core ML / Metal on macOS, Vulkan for
//!   Whisper on Windows; else the CPU, and the CPU again if the GPU fails to
//!   load the model), `gpu` (an error rather than the CPU) or `cpu`.
//! - **Dictating**: the microphone is read here (cpal) while the composer's
//!   button is on; on stop the audio is brought to 16 kHz mono, its silent
//!   ends trimmed, and the text comes back with your replacements applied.
//!   The model stays in memory between dictations, and leaves it after
//!   `voice_local_unload_minutes` without one (10 by default).

use crate::commands::AppState;
use crate::speech::engine as audiocpp;
use crate::voice_audiocpp::{Hints, Server};
use crate::voice_download;
use cortx_core::voice::{self, CatalogSource, VoiceComponent, VoiceModel};
use serde::Serialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};
use transcribe_rs::SpeechModel;

/// The app's side of local dictation (managed state).
#[derive(Default)]
pub struct VoiceLocal {
    downloads: Mutex<HashMap<String, Arc<AtomicBool>>>,
    /// The offline model in memory (Parakeet, Whisper, Voxtral Mini).
    engine: Arc<Mutex<Option<Loaded>>>,
    /// The realtime model in memory (Nemotron, Voxtral Realtime): realtime
    /// dictation's, or offline dictation's preview — both can be loaded.
    realtime: Arc<Mutex<Option<Loaded>>>,
    /// The orchestrator's, when its settings choose another model than the
    /// above: both stay in memory, neither makes the other load again.
    ear: Arc<Mutex<Option<Loaded>>>,
    /// Its preview's (offline dictation).
    ear_preview: Arc<Mutex<Option<Loaded>>>,
    ear_last_used: Arc<Mutex<Option<Instant>>>,
    /// One load at a time.
    loading: Arc<tokio::sync::Mutex<()>>,
    recorder: Mutex<Option<Recorder>>,
    last_used: Arc<Mutex<Option<Instant>>>,
}

struct Loaded {
    id: String,
    processor: String,
    device: String,
    ram_mb: Option<u64>,
    /// How it cuts the sound, when its catalog entry says (realtime).
    stream: Option<voice::VoiceStream>,
    /// It is given your words.
    words: bool,
    model: Model,
}

enum Model {
    Parakeet(Box<transcribe_rs::onnx::parakeet::ParakeetModel>),
    /// A GGML model on transcribe.cpp: Whisper (`.bin`), Voxtral, Nemotron Unified (`.gguf`).
    Ggml(Box<transcribe_cpp::Session>),
    /// A realtime (streaming) model: fed the audio as it comes (`realtime_transcription`).
    Nemotron(Box<parakeet_rs::Nemotron>),
    /// A model audio.cpp runs, in a program of its own (`voice_audiocpp.rs`).
    AudioCpp(Box<Server>),
}

// ---------------------------------------------------------------------------
// The catalog, as the Settings show it
// ---------------------------------------------------------------------------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelView {
    id: String,
    name: String,
    engine: String,
    /// Realtime (streaming): writes out speech as it comes; live text is always on.
    realtime: bool,
    /// It can be chosen for both ways of dictating.
    both: bool,
    description: String,
    languages: Vec<String>,
    quantization: Option<String>,
    ram_mb: Option<u64>,
    wer: Option<f32>,
    speed: Option<f32>,
    recommended: bool,
    recommended_for: Option<String>,
    license: Option<String>,
    personal: bool,
    /// It is given your words.
    vocabulary: bool,
    /// What `tools/voice-bench` measured: `offline`, `realtime`, `close`.
    bench: Option<serde_json::Value>,
    source: CatalogSource,
    /// It can run here (its engine is one CortX runs, its runtime exists for this platform).
    supported: bool,
    unsupported_reason: Option<String>,
    installed: bool,
    /// What its files take now (a download under way included).
    disk_bytes: u64,
    /// What its files weigh, from the catalog.
    download_bytes: Option<u64>,
    /// The component it needs (ONNX Runtime), by id.
    component: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ComponentView {
    id: String,
    name: String,
    description: String,
    installed: bool,
    disk_bytes: u64,
    download_bytes: Option<u64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogView {
    platform: String,
    models: Vec<ModelView>,
    components: Vec<ComponentView>,
    /// Everything downloaded (models and components).
    total_bytes: u64,
    catalog_path: String,
    models_dir: String,
    warnings: Vec<String>,
    /// The GPU paths this build has: for the ONNX models, for Whisper.
    gpu_onnx: Option<&'static str>,
    gpu_whisper: Option<&'static str>,
}

fn gpu_onnx_backend() -> Option<&'static str> {
    if cfg!(windows) {
        Some("DirectML")
    } else if cfg!(target_os = "macos") {
        Some("Core ML")
    } else {
        None
    }
}

fn gpu_whisper_backend() -> Option<&'static str> {
    if cfg!(all(target_os = "macos", target_arch = "aarch64")) {
        Some("Metal")
    } else if cfg!(feature = "voice-vulkan") {
        Some("Vulkan")
    } else {
        None
    }
}

fn catalog(app_dir: &Path) -> (Vec<(VoiceModel, CatalogSource)>, Vec<VoiceComponent>, Vec<String>) {
    voice::load_catalog(app_dir)
}

#[tauri::command]
pub fn voice_local_catalog(state: State<'_, AppState>) -> CatalogView {
    let app_dir = state.storage.app_dir().to_path_buf();
    let root = voice::voice_root();
    let platform = voice::current_platform();
    let (models, components, warnings) = catalog(&app_dir);
    let mut used_components: Vec<&VoiceComponent> = Vec::new();
    let models = models
        .iter()
        .map(|(m, source)| {
            let dir = voice::files_dir(&root, m);
            let component = voice::component_for(&components, &m.engine, &platform);
            if let Some((c, _)) = component {
                if !used_components.iter().any(|u| u.id == c.id) {
                    used_components.push(c);
                }
            }
            let unsupported_reason = if !voice::engine_supported(&m.engine) {
                Some(format!("CortX does not run '{}' models.", m.engine))
            } else if voice::engine_component(&m.engine).is_some() && component.is_none() {
                Some(format!("Its runtime is not available for {platform}."))
            } else if m.engine == "audiocpp" && audiocpp::archive().is_none() {
                Some(format!("The program it runs in is not available for {platform}."))
            } else {
                None
            };
            ModelView {
                id: m.id.clone(),
                name: m.name.clone(),
                engine: m.engine.clone(),
                realtime: voice::model_realtime(m),
                both: m.both,
                description: m.description.clone(),
                languages: m.languages.clone(),
                quantization: m.quantization.clone(),
                ram_mb: m.ram_mb,
                wer: m.wer,
                speed: m.speed,
                recommended: m.recommended,
                recommended_for: m.recommended_for.clone(),
                license: m.license.clone(),
                personal: m.personal,
                vocabulary: voice::takes_words(m),
                bench: m.bench.as_ref().map(|b| {
                    let scores = |id: &Option<String>| id.as_deref().and_then(voice::bench_scores);
                    serde_json::json!({ "offline": scores(&b.offline), "realtime": scores(&b.realtime), "close": b.close })
                }),
                source: *source,
                supported: unsupported_reason.is_none(),
                unsupported_reason,
                installed: voice::files_present(&dir, &m.files) && (m.engine != "audiocpp" || audiocpp::installed()),
                disk_bytes: if dir.exists() { voice::dir_size(&dir) } else { 0 },
                download_bytes: voice::download_size(&m.files),
                component: component.map(|(c, _)| c.id.clone()),
            }
        })
        .collect::<Vec<_>>();
    let components = used_components
        .into_iter()
        .map(|c| {
            let files = c.platforms.get(&platform).map(Vec::as_slice).unwrap_or(&[]);
            let dir = voice::runtime_dir(&root, &c.id);
            ComponentView {
                id: c.id.clone(),
                name: c.name.clone(),
                description: c.description.clone(),
                installed: voice::files_present(&dir, files),
                disk_bytes: if dir.exists() { voice::dir_size(&dir) } else { 0 },
                download_bytes: voice::download_size(files),
            }
        })
        .collect();
    CatalogView {
        platform,
        models,
        components,
        total_bytes: if root.exists() { voice::dir_size(&root) } else { 0 },
        catalog_path: voice::user_catalog_path(&app_dir).display().to_string(),
        models_dir: voice::models_dir(&root).display().to_string(),
        warnings,
        gpu_onnx: gpu_onnx_backend(),
        gpu_whisper: gpu_whisper_backend(),
    }
}

// ---------------------------------------------------------------------------
// Downloads
// ---------------------------------------------------------------------------

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct DownloadEvent {
    id: String,
    /// `runtime` (ONNX Runtime first, when missing) or `model`.
    stage: &'static str,
    done: u64,
    total: Option<u64>,
    /// `running`, `done`, `error`, `cancelled`.
    state: &'static str,
    error: Option<String>,
}

/// Download a model (and the runtime it needs, if missing). Progress comes
/// as `voice-local-download` events; the call returns once it is started.
#[tauri::command]
pub fn voice_local_install(app: AppHandle, state: State<'_, AppState>, voice_state: State<'_, VoiceLocal>, id: String) -> Result<(), String> {
    let app_dir = state.storage.app_dir().to_path_buf();
    let (models, components, _) = catalog(&app_dir);
    let model = models.into_iter().map(|(m, _)| m).find(|m| m.id == id).ok_or_else(|| format!("No model '{id}' in the catalog."))?;
    if !voice::engine_supported(&model.engine) {
        return Err(format!("CortX does not run '{}' models.", model.engine));
    }
    let platform = voice::current_platform();
    let program = if model.engine == "audiocpp" && !audiocpp::installed() {
        Some(audiocpp::archive().ok_or_else(|| format!("{} needs a program CortX has none of for {platform}.", model.name))?)
    } else {
        None
    };
    let component = voice::component_for(&components, &model.engine, &platform).map(|(c, f)| (c.id.clone(), f.to_vec()));
    if voice::engine_component(&model.engine).is_some() && component.is_none() {
        return Err(format!("{} needs a runtime CortX has none of for {platform}.", model.name));
    }
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut downloads = voice_state.downloads.lock().unwrap();
        if downloads.contains_key(&id) {
            return Ok(());
        }
        downloads.insert(id.clone(), cancel.clone());
    }
    tauri::async_runtime::spawn(async move {
        let root = voice::voice_root();
        let result = async {
            let client = voice_download::client()?;
            if let Some((cid, files)) = &component {
                let dir = voice::runtime_dir(&root, cid);
                if !voice::files_present(&dir, files) {
                    download_files(&app, &client, &id, "runtime", files, &dir, &cancel).await?;
                }
            }
            if let Some(file) = program {
                let mut told = throttled(&app, &id, "runtime", 0, file.size);
                audiocpp::install(&client, &cancel, &mut told).await?;
            }
            let dir = voice::files_dir(&root, &model);
            download_files(&app, &client, &id, "model", &model.files, &dir, &cancel).await
        }
        .await;
        let (state, error) = match result {
            Ok(()) => ("done", None),
            Err(e) if e == voice_download::CANCELLED => ("cancelled", None),
            Err(e) => ("error", Some(e)),
        };
        let _ = app.emit("voice-local-download", DownloadEvent { id: id.clone(), stage: "model", done: 0, total: None, state, error });
        if let Some(vs) = app.try_state::<VoiceLocal>() {
            vs.downloads.lock().unwrap().remove(&id);
        }
    });
    Ok(())
}

/// Tells the window how far a download is, not at each byte.
fn throttled(app: &AppHandle, id: &str, stage: &'static str, before: u64, total: Option<u64>) -> impl FnMut(u64) + Send {
    let (app, id) = (app.clone(), id.to_string());
    let mut last: Option<Instant> = None;
    move |n| {
        if last.is_none_or(|t| t.elapsed() >= Duration::from_millis(150)) {
            last = Some(Instant::now());
            let _ = app.emit("voice-local-download", DownloadEvent { id: id.clone(), stage, done: before + n, total, state: "running", error: None });
        }
    }
}

async fn download_files(app: &AppHandle, client: &reqwest::Client, id: &str, stage: &'static str, files: &[voice::VoiceFile], dir: &Path, cancel: &AtomicBool) -> Result<(), String> {
    let total = voice::download_size(files);
    let mut before = 0u64;
    for f in files {
        let dest = dir.join(&f.path);
        if dest.is_file() && f.size.is_none_or(|s| std::fs::metadata(&dest).map(|m| m.len() == s).unwrap_or(false)) {
            before += f.size.unwrap_or(0);
            continue;
        }
        let mut on = throttled(app, id, stage, before, total);
        voice_download::fetch(client, f, dir, cancel, &mut on).await?;
        before += f.size.unwrap_or_else(|| std::fs::metadata(&dest).map(|m| m.len()).unwrap_or(0));
    }
    Ok(())
}

#[tauri::command]
pub fn voice_local_cancel_install(voice_state: State<'_, VoiceLocal>, id: String) {
    if let Some(flag) = voice_state.downloads.lock().unwrap().get(&id) {
        flag.store(true, Ordering::Relaxed);
    }
}

/// The downloads under way (their model ids).
#[tauri::command]
pub fn voice_local_downloads(voice_state: State<'_, VoiceLocal>) -> Vec<String> {
    voice_state.downloads.lock().unwrap().keys().cloned().collect()
}

/// Delete a model's files (unloading it first).
#[tauri::command]
pub fn voice_local_remove(app: AppHandle, state: State<'_, AppState>, voice_state: State<'_, VoiceLocal>, id: String) -> Result<(), String> {
    // Its files, and the models that share them.
    let (models, _, _) = catalog(state.storage.app_dir());
    let owner = models.iter().find(|(m, _)| m.id == id).and_then(|(m, _)| m.files_of.clone()).unwrap_or_else(|| id.clone());
    let sharing = |loaded: &str| loaded == owner || models.iter().any(|(m, _)| m.id == loaded && m.files_of.as_deref() == Some(&owner));
    for slot in [&voice_state.engine, &voice_state.realtime, &voice_state.ear, &voice_state.ear_preview] {
        let mut engine = slot.lock().unwrap();
        if engine.as_ref().is_some_and(|l| sharing(&l.id)) {
            *engine = None;
            let _ = app.emit("voice-local-model", ());
        }
    }
    voice::remove_model_files(&voice::voice_root(), &owner).map(|_| ()).map_err(|e| e.to_string())
}

/// Delete a downloaded runtime. ONNX Runtime stays loaded once a model used
/// it: then only after CortX restarts (the file is in use on Windows).
#[tauri::command]
pub fn voice_local_remove_component(id: String) -> Result<(), String> {
    if ORT_LOADED.lock().unwrap().is_some() {
        return Err("This runtime is in use until CortX restarts.".into());
    }
    let dir = voice::runtime_dir(&voice::voice_root(), &id);
    if dir.exists() {
        std::fs::remove_dir_all(dir).map_err(|e| e.to_string())?;
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Loading a model
// ---------------------------------------------------------------------------

/// ONNX Runtime, once loaded into the process: the library's path.
static ORT_LOADED: Mutex<Option<PathBuf>> = Mutex::new(None);

fn ort_library_name() -> &'static str {
    if cfg!(windows) {
        "onnxruntime.dll"
    } else if cfg!(target_os = "macos") {
        "libonnxruntime.dylib"
    } else {
        "libonnxruntime.so"
    }
}

/// Load ONNX Runtime from the downloaded component (once per run).
pub(crate) fn ensure_ort(runtime_dir: &Path) -> Result<(), String> {
    let mut loaded = ORT_LOADED.lock().unwrap();
    if loaded.is_some() {
        return Ok(());
    }
    let lib = runtime_dir.join(ort_library_name());
    if !lib.is_file() {
        return Err("ONNX Runtime is not downloaded.".into());
    }
    // DirectML.dll next to it, ahead of the (older) one in System32.
    #[cfg(windows)]
    {
        let dml = runtime_dir.join("DirectML.dll");
        if dml.is_file() {
            ort::util::preload_dylib(&dml).map_err(|e| format!("DirectML: {e}"))?;
        }
    }
    ort::init_from(&lib).map_err(|e| format!("ONNX Runtime: {e}"))?.commit();
    *loaded = Some(lib);
    Ok(())
}

/// What ONNX Runtime can use here besides the CPU.
fn ort_gpu_available() -> bool {
    use ort::ep::ExecutionProvider;
    #[cfg(windows)]
    {
        return ort::ep::DirectML::default().is_available().unwrap_or(false);
    }
    #[cfg(target_os = "macos")]
    {
        return ort::ep::CoreML::default().is_available().unwrap_or(false);
    }
    #[allow(unreachable_code)]
    {
        let _ = ort::ep::CPU::default().is_available();
        false
    }
}

fn process_memory_mb(pid: Option<u32>) -> Option<u64> {
    let pid = pid.map(sysinfo::Pid::from_u32).or_else(|| sysinfo::get_current_pid().ok())?;
    let mut sys = sysinfo::System::new();
    sys.refresh_processes(sysinfo::ProcessesToUpdate::Some(&[pid]), true);
    sys.process(pid).map(|p| p.memory() / 1_048_576)
}

struct LoadRequest {
    model: VoiceModel,
    model_dir: PathBuf,
    runtime_dir: Option<PathBuf>,
    processor: String,
    /// For realtime dictation (or a preview): some models do both.
    realtime: bool,
}

/// Load a model where the processor setting says; `auto` falls back to the
/// CPU when the GPU path fails.
fn load_model(req: &LoadRequest) -> Result<(Model, String), String> {
    match req.model.engine.as_str() {
        "parakeet" => {
            ensure_ort(req.runtime_dir.as_deref().ok_or("ONNX Runtime is not downloaded.")?)?;
            let gpu = req.processor != "cpu" && ort_gpu_available();
            if req.processor == "gpu" && !gpu {
                return Err("No GPU path for this model here (DirectML on Windows, Core ML on macOS).".into());
            }
            // DirectML is never part of transcribe-rs's `Auto`: asked for by name.
            transcribe_rs::accel::set_ort_accelerator(if gpu && cfg!(windows) {
                transcribe_rs::accel::OrtAccelerator::DirectMl
            } else if gpu {
                transcribe_rs::accel::OrtAccelerator::Auto
            } else {
                transcribe_rs::accel::OrtAccelerator::CpuOnly
            });
            let quant = match req.model.quantization.as_deref() {
                Some("fp32") | None => transcribe_rs::onnx::Quantization::FP32,
                Some("fp16") => transcribe_rs::onnx::Quantization::FP16,
                Some("int4") => transcribe_rs::onnx::Quantization::Int4,
                Some(_) => transcribe_rs::onnx::Quantization::Int8,
            };
            let load = || transcribe_rs::onnx::parakeet::ParakeetModel::load(&req.model_dir, &quant).map_err(|e| e.to_string());
            match load() {
                Ok(m) => Ok((Model::Parakeet(Box::new(m)), if gpu { format!("GPU ({})", gpu_onnx_backend().unwrap_or("GPU")) } else { "CPU".into() })),
                Err(e) if gpu && req.processor == "auto" => {
                    log::warn!("voice: GPU load failed ({e}), on the CPU");
                    transcribe_rs::accel::set_ort_accelerator(transcribe_rs::accel::OrtAccelerator::CpuOnly);
                    load().map(|m| (Model::Parakeet(Box::new(m)), "CPU".into()))
                }
                Err(e) => Err(e),
            }
        }
        "whisper" | "gguf" => {
            // Built with Vulkan (Windows): its loader must be there before
            // ggml's first call, which wakes every backend it has.
            #[cfg(all(windows, feature = "voice-vulkan"))]
            {
                let system = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into());
                if !Path::new(&system).join("System32").join("vulkan-1.dll").is_file() {
                    return Err("This model needs Vulkan's runtime (vulkan-1.dll, installed with the graphics driver). Update the graphics driver, or use Parakeet.".into());
                }
            }
            let file = req
                .model
                .files
                .iter()
                .find(|f| f.path.ends_with(".gguf") || f.path.ends_with(".bin"))
                .or(req.model.files.first())
                .ok_or("No model file.")?;
            let path = req.model_dir.join(&file.path);
            let gpu_backend = ggml_gpu_backend();
            if req.processor == "gpu" && gpu_backend.is_none() {
                return Err("No GPU path for this model here (Vulkan on Windows, Metal on Apple Silicon).".into());
            }
            let backend = match (req.processor.as_str(), gpu_backend) {
                ("cpu", _) | (_, None) => transcribe_cpp::Backend::Cpu,
                ("gpu", Some(b)) => b,
                _ => transcribe_cpp::Backend::Auto,
            };
            let load = |backend| {
                let options = transcribe_cpp::ModelOptions { backend, ..Default::default() };
                let model = transcribe_cpp::Model::load_with(&path, &options).map_err(|e| e.to_string())?;
                let device = match model.device() {
                    Ok(d) if d.kind != "cpu" && d.kind != "accel" => format!("GPU ({}, {})", d.description, model.backend()),
                    _ => "CPU".to_string(),
                };
                let session = model.session().map_err(|e| e.to_string())?;
                Ok::<_, String>((Model::Ggml(Box::new(session)), device))
            };
            match load(backend) {
                Ok(m) => Ok(m),
                Err(e) if backend != transcribe_cpp::Backend::Cpu && req.processor == "auto" => {
                    log::warn!("voice: GPU load failed ({e}), on the CPU");
                    load(transcribe_cpp::Backend::Cpu)
                }
                Err(e) => Err(e),
            }
        }
        "nemotron" => {
            ensure_ort(req.runtime_dir.as_deref().ok_or("ONNX Runtime is not downloaded.")?)?;
            // DirectML on Windows; on macOS Core ML runs these graphs (their
            // shapes change with each piece of audio) slower than the CPU.
            let gpu = req.processor != "cpu" && cfg!(windows) && ort_gpu_available();
            if req.processor == "gpu" && !gpu {
                return Err("No GPU path for this model here (DirectML on Windows).".into());
            }
            let load = |gpu: bool| {
                let mut config = parakeet_rs::ExecutionConfig::new();
                #[cfg(windows)]
                if gpu {
                    config = config.with_execution_provider(parakeet_rs::ExecutionProvider::DirectML);
                }
                #[cfg(not(windows))]
                let _ = gpu;
                parakeet_rs::Nemotron::from_pretrained(&req.model_dir, Some(config)).map_err(|e| e.to_string())
            };
            match load(gpu) {
                Ok(m) => Ok((Model::Nemotron(Box::new(m)), if gpu { "GPU (DirectML)".into() } else { "CPU".into() })),
                Err(e) if gpu && req.processor == "auto" => {
                    log::warn!("voice: GPU load failed ({e}), on the CPU");
                    load(false).map(|m| (Model::Nemotron(Box::new(m)), "CPU".into()))
                }
                Err(e) => Err(e),
            }
        }
        "audiocpp" => {
            let file = req.model.files.first().ok_or("No model file.")?;
            let mut path = req.model_dir.join(&file.path);
            let mut processor = req.processor.as_str();
            if req.model.family.as_deref() == Some("kroko_asr") {
                // So small that the processor is the quickest.
                processor = "cpu";
                if file.path.ends_with(".data") {
                    path = crate::voice_kroko::native(&path)?;
                }
            }
            let gpu = processor == "gpu" || processor != "cpu" && audiocpp::device().is_some();
            let load = |gpu: bool| Server::start(&req.model, &path, req.realtime, gpu);
            let server = match load(gpu) {
                Err(e) if gpu && processor == "auto" => {
                    log::warn!("voice: GPU load failed ({e}), on the CPU");
                    load(false)?
                }
                other => other?,
            };
            let device = server.device.clone();
            Ok((Model::AudioCpp(Box::new(server)), device))
        }
        other => Err(format!("CortX does not run '{other}' models.")),
    }
}

/// The model the settings choose for realtime or offline dictation: theirs,
/// else the older single choice when it is of that kind.
fn chosen_model(settings: &cortx_core::models::AppSettings, models: &[VoiceModel], realtime: bool) -> Option<String> {
    let t = &settings.terminal;
    let own = if realtime { t.voice_realtime_model.clone() } else { t.voice_offline_model.clone() };
    own.filter(|s| !s.is_empty())
        .or_else(|| t.voice_local_model.clone().filter(|id| models.iter().any(|m| &m.id == id && voice::model_serves(m, realtime))))
}

/// The realtime or offline model the settings choose, ready to load (or why not).
fn load_request_for(app_dir: &Path, settings: &cortx_core::models::AppSettings, realtime: bool) -> Result<LoadRequest, String> {
    let (models, components, _) = catalog(app_dir);
    let models: Vec<VoiceModel> = models.into_iter().map(|(m, _)| m).collect();
    let id = chosen_model(settings, &models, realtime).ok_or(if realtime {
        "Choose a realtime model in Settings > Agents > Voice."
    } else {
        "Choose an offline model in Settings > Agents > Voice."
    })?;
    let model = models.into_iter().find(|m| m.id == id).ok_or_else(|| format!("The model '{id}' is not in the catalog any more."))?;
    let root = voice::voice_root();
    let model_dir = voice::files_dir(&root, &model);
    if !voice::files_present(&model_dir, &model.files) {
        return Err(format!("{} is not downloaded (Settings > Agents > Voice).", model.name));
    }
    let runtime_dir = voice::component_for(&components, &model.engine, &voice::current_platform()).map(|(c, _)| voice::runtime_dir(&root, &c.id));
    Ok(LoadRequest {
        model,
        model_dir,
        runtime_dir,
        processor: settings.terminal.voice_local_processor.clone().unwrap_or_else(|| "auto".into()),
        realtime,
    })
}

/// Have the chosen model in memory (loading it if it is not, or if the
/// processor setting changed).
async fn ensure_loaded(app: &AppHandle, vs: &VoiceLocal, req: LoadRequest) -> Result<(), String> {
    // A realtime model in its own slot: offline dictation can have both.
    let slot = if req.realtime { vs.realtime.clone() } else { vs.engine.clone() };
    ensure_loaded_in(app, vs, &slot, req).await
}

async fn ensure_loaded_in(app: &AppHandle, vs: &VoiceLocal, slot: &Arc<Mutex<Option<Loaded>>>, req: LoadRequest) -> Result<(), String> {
    let _one = vs.loading.lock().await;
    {
        let engine = slot.lock().unwrap();
        if engine.as_ref().is_some_and(|l| l.id == req.model.id && l.processor == req.processor) {
            return Ok(());
        }
    }
    *slot.lock().unwrap() = None;
    let engine = slot.clone();
    let id = req.model.id.clone();
    let processor = req.processor.clone();
    let (stream, words) = (req.model.stream, voice::takes_words(&req.model));
    let (model, device, ram_mb) = tauri::async_runtime::spawn_blocking(move || {
        let before = process_memory_mb(None);
        let (model, device) = load_model(&req)?;
        let took = match &model {
            Model::AudioCpp(server) => process_memory_mb(Some(server.pid())),
            _ => before.zip(process_memory_mb(None)).map(|(b, a)| a.saturating_sub(b)),
        };
        Ok::<_, String>((model, device, took))
    })
    .await
    .map_err(|e| e.to_string())??;
    *engine.lock().unwrap() = Some(Loaded { id, processor, device, ram_mb, stream, words, model });
    *vs.last_used.lock().unwrap() = Some(Instant::now());
    let _ = app.emit("voice-local-model", ());
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadedView {
    id: String,
    device: String,
    /// Memory the model took when it loaded (MB), measured.
    ram_mb: Option<u64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatusView {
    /// The models in memory (an offline one and a realtime one can be).
    loaded: Vec<LoadedView>,
    recording: bool,
}

#[tauri::command]
pub fn voice_local_status(voice_state: State<'_, VoiceLocal>) -> StatusView {
    let view = |slot: &Mutex<Option<Loaded>>| slot.lock().unwrap().as_ref().map(|l| LoadedView { id: l.id.clone(), device: l.device.clone(), ram_mb: l.ram_mb });
    StatusView {
        loaded: [&voice_state.engine, &voice_state.realtime, &voice_state.ear, &voice_state.ear_preview].into_iter().filter_map(|s| view(s)).collect(),
        recording: voice_state.recorder.lock().unwrap().is_some(),
    }
}

/// Load the chosen model now (Settings: "Load"), rather than at the first dictation.
#[tauri::command]
pub async fn voice_local_load(app: AppHandle, state: State<'_, AppState>, voice_state: State<'_, VoiceLocal>, orchestrator: Option<bool>) -> Result<(), String> {
    if orchestrator.unwrap_or(false) {
        let plan = ear_plan(&app, &voice_state)?;
        ensure_loaded_in(&app, &voice_state, &plan.slot, plan.request).await?;
        *voice_state.ear_last_used.lock().unwrap() = Some(Instant::now());
        return Ok(());
    }
    let settings = state.storage.get_settings();
    let app_dir = state.storage.app_dir();
    if dictation_mode(app_dir, &settings) == "realtime" {
        return ensure_loaded(&app, &voice_state, load_request_for(app_dir, &settings, true)?).await;
    }
    ensure_loaded(&app, &voice_state, load_request_for(app_dir, &settings, false)?).await?;
    if settings.terminal.voice_preview.as_deref() == Some("local") {
        if let Ok(req) = load_request_for(app_dir, &settings, true) {
            ensure_loaded(&app, &voice_state, req).await?;
        }
    }
    Ok(())
}

#[tauri::command]
pub fn voice_local_unload(app: AppHandle, voice_state: State<'_, VoiceLocal>) {
    *voice_state.engine.lock().unwrap() = None;
    *voice_state.realtime.lock().unwrap() = None;
    *voice_state.ear.lock().unwrap() = None;
    *voice_state.ear_preview.lock().unwrap() = None;
    let _ = app.emit("voice-local-model", ());
}

/// Every half minute: the model leaves memory after the idle time the settings allow.
pub fn spawn_idle_unloader(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(30)).await;
            let (Some(vs), Some(state)) = (app.try_state::<VoiceLocal>(), app.try_state::<AppState>()) else { continue };
            let settings = state.storage.get_settings();
            let own = cortx_core::orchestrator::with_own_voice(&settings).terminal.voice_local_unload_minutes.unwrap_or(10);
            let rested = own != 0 && vs.ear_last_used.lock().unwrap().is_some_and(|t| t.elapsed() >= Duration::from_secs(own as u64 * 60));
            if rested && vs.loading.try_lock().is_ok() {
                let had = vs.ear.lock().unwrap().take().is_some() | vs.ear_preview.lock().unwrap().take().is_some();
                *vs.ear_last_used.lock().unwrap() = None;
                if had {
                    let _ = app.emit("voice-local-model", ());
                }
            }
            let minutes = settings.terminal.voice_local_unload_minutes.unwrap_or(10);
            if minutes == 0 || vs.recorder.lock().unwrap().is_some() {
                continue;
            }
            let idle = vs.last_used.lock().unwrap().is_some_and(|t| t.elapsed() >= Duration::from_secs(minutes as u64 * 60));
            if idle && vs.loading.try_lock().is_ok() {
                let (mut engine, mut realtime) = (vs.engine.lock().unwrap(), vs.realtime.lock().unwrap());
                if engine.is_some() || realtime.is_some() {
                    *engine = None;
                    *realtime = None;
                    *vs.last_used.lock().unwrap() = None;
                    let _ = app.emit("voice-local-model", ());
                }
            }
        }
    });
}

// ---------------------------------------------------------------------------
// The microphone
// ---------------------------------------------------------------------------

struct Recorder {
    stop: mpsc::Sender<()>,
    samples: Arc<Mutex<Vec<f32>>>,
    rate: u32,
    thread: std::thread::JoinHandle<()>,
    shared: Arc<Shared>,
    /// The dictation's tasks: the realtime model's (its text), the background passes, the preview.
    tasks: Vec<tauri::async_runtime::JoinHandle<Option<String>>>,
}

/// At most this much audio is kept (10 min at 48 kHz): past it, the rest is dropped.
const MAX_SAMPLES: usize = 48_000 * 600;

/// The default microphone, its sound given as one channel; and its rate. The
/// stream must stay on the thread that opened it.
pub(crate) fn open_microphone(
    push: impl FnMut(&mut dyn Iterator<Item = f32>) + Send + 'static,
    err: impl FnMut(cpal::StreamError) + Send + 'static,
) -> Result<(cpal::Stream, u32), String> {
    use cpal::traits::{DeviceTrait, HostTrait};
    let device = cpal::default_host().default_input_device().ok_or("No microphone found.")?;
    let config = device.default_input_config().map_err(|e| format!("Microphone: {e}"))?;
    open_sound(device, config, push, err)
}

/// What the speakers play, as Windows gives it to whoever reads an output
/// device. The other systems have no such thing.
pub(crate) fn open_speakers(
    push: impl FnMut(&mut dyn Iterator<Item = f32>) + Send + 'static,
    err: impl FnMut(cpal::StreamError) + Send + 'static,
) -> Result<(cpal::Stream, u32), String> {
    use cpal::traits::{DeviceTrait, HostTrait};
    if !cfg!(windows) {
        return Err("The speakers cannot be listened to on this system.".into());
    }
    let device = cpal::default_host().default_output_device().ok_or("No speakers found.")?;
    let config = device.default_output_config().map_err(|e| format!("Speakers: {e}"))?;
    open_sound(device, config, push, err)
}

fn open_sound(
    device: cpal::Device,
    config: cpal::SupportedStreamConfig,
    mut push: impl FnMut(&mut dyn Iterator<Item = f32>) + Send + 'static,
    err: impl FnMut(cpal::StreamError) + Send + 'static,
) -> Result<(cpal::Stream, u32), String> {
    use cpal::traits::{DeviceTrait, StreamTrait};
    let rate = config.sample_rate().0;
    let channels = config.channels() as usize;
    let stream_config: cpal::StreamConfig = config.clone().into();
    let stream = match config.sample_format() {
        cpal::SampleFormat::F32 => device.build_input_stream(
            &stream_config,
            move |data: &[f32], _: &_| push(&mut data.chunks(channels).map(|c| c.iter().sum::<f32>() / channels as f32)),
            err,
            None,
        ),
        cpal::SampleFormat::I16 => device.build_input_stream(
            &stream_config,
            move |data: &[i16], _: &_| push(&mut data.chunks(channels).map(|c| c.iter().map(|&s| s as f32 / 32768.0).sum::<f32>() / channels as f32)),
            err,
            None,
        ),
        cpal::SampleFormat::U16 => device.build_input_stream(
            &stream_config,
            move |data: &[u16], _: &_| push(&mut data.chunks(channels).map(|c| c.iter().map(|&s| (s as f32 - 32768.0) / 32768.0).sum::<f32>() / channels as f32)),
            err,
            None,
        ),
        cpal::SampleFormat::I32 => device.build_input_stream(
            &stream_config,
            move |data: &[i32], _: &_| push(&mut data.chunks(channels).map(|c| c.iter().map(|&s| s as f32 / 2_147_483_648.0).sum::<f32>() / channels as f32)),
            err,
            None,
        ),
        other => return Err(format!("Unsupported microphone format ({other:?}).")),
    }
    .map_err(|e| format!("Microphone: {e}"))?;
    stream.play().map_err(|e| format!("Microphone: {e}"))?;
    Ok((stream, rate))
}

fn start_recorder(app: AppHandle) -> Result<Recorder, String> {
    let (stop_tx, stop_rx) = mpsc::channel::<()>();
    let (ready_tx, ready_rx) = mpsc::channel::<Result<u32, String>>();
    let samples = Arc::new(Mutex::new(Vec::with_capacity(48_000 * 30)));
    let sink = samples.clone();
    // cpal's stream must stay on the thread that made it.
    let thread = std::thread::spawn(move || {
        let build = || -> Result<(cpal::Stream, u32), String> {
            let mut last_level = Instant::now();
            let app = app.clone();
            open_microphone(
                move |mono: &mut dyn Iterator<Item = f32>| {
                    let mut buf = sink.lock().unwrap();
                    let start = buf.len();
                    buf.extend(mono.take(MAX_SAMPLES.saturating_sub(start)));
                    if last_level.elapsed() >= Duration::from_millis(60) && buf.len() > start {
                        last_level = Instant::now();
                        let chunk = &buf[start..];
                        let rms = (chunk.iter().map(|s| s * s).sum::<f32>() / chunk.len() as f32).sqrt();
                        let _ = app.emit("voice-local-level", rms);
                    }
                },
                |e| log::warn!("voice: microphone stream error: {e}"),
            )
        };
        match build() {
            Ok((stream, rate)) => {
                let _ = ready_tx.send(Ok(rate));
                let _ = stop_rx.recv();
                drop(stream);
            }
            Err(e) => {
                let _ = ready_tx.send(Err(e));
            }
        }
    });
    let rate = ready_rx.recv_timeout(Duration::from_secs(10)).map_err(|_| "The microphone did not start.".to_string())??;
    Ok(Recorder {
        stop: stop_tx,
        samples,
        rate,
        thread,
        shared: Arc::new(Shared::default()),
        tasks: Vec::new(),
    })
}

/// Mono samples at `rate` brought to 16 kHz: averaged over each output
/// sample's span going down (a box filter, enough for speech), interpolated going up.
pub(crate) fn to_16k(samples: &[f32], rate: u32) -> Vec<f32> {
    const OUT: f64 = 16_000.0;
    if rate == 16_000 || samples.is_empty() {
        return samples.to_vec();
    }
    let step = rate as f64 / OUT;
    let n = ((samples.len() as f64) / step).floor() as usize;
    let mut out = Vec::with_capacity(n);
    if step >= 1.0 {
        for i in 0..n {
            let a = (i as f64 * step).floor() as usize;
            let b = (((i + 1) as f64 * step).floor() as usize).clamp(a + 1, samples.len());
            out.push(samples[a..b].iter().sum::<f32>() / (b - a) as f32);
        }
    } else {
        for i in 0..n {
            let t = i as f64 * step;
            let a = t.floor() as usize;
            let b = (a + 1).min(samples.len() - 1);
            let f = (t - a as f64) as f32;
            out.push(samples[a] * (1.0 - f) + samples[b] * f);
        }
    }
    out
}

/// The audio with its silent ends cut (a little margin kept); empty when
/// nothing in it stands out from its own background.
pub(crate) fn trim_silence(samples: &[f32]) -> &[f32] {
    const FRAME: usize = 320; // 20 ms at 16 kHz
    if samples.len() < FRAME {
        return &[];
    }
    let energies: Vec<f32> = samples.chunks(FRAME).map(|c| (c.iter().map(|s| s * s).sum::<f32>() / c.len() as f32).sqrt()).collect();
    let mut sorted = energies.clone();
    sorted.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let floor = sorted[sorted.len() / 5];
    let peak = *sorted.last().unwrap();
    let threshold = (floor * 3.0).max(peak * 0.08).max(0.004);
    let Some(first) = energies.iter().position(|&e| e > threshold) else { return &[] };
    let last = energies.iter().rposition(|&e| e > threshold).unwrap_or(first);
    let start = first.saturating_sub(10) * FRAME; // 200 ms before
    let end = ((last + 1 + 15) * FRAME).min(samples.len()); // 300 ms after
    &samples[start..end]
}

/// A model on the edge of what it heard can trail off into made-up
/// syllables (Parakeet: "higgun higgellig higg hig…"): three words or more
/// in a row starting with the same three letters, at the end, are dropped.
pub(crate) fn drop_babble_tail(text: &str) -> String {
    let words: Vec<&str> = text.split_whitespace().collect();
    let key = |w: &str| w.trim_matches(|c: char| !c.is_alphanumeric()).to_lowercase().chars().take(3).collect::<String>();
    let mut start = words.len();
    while start > 0 {
        let k = key(words[start - 1]);
        if k.chars().count() < 3 || words.len() - start > 0 && k != key(words[words.len() - 1]) {
            break;
        }
        start -= 1;
    }
    if words.len() - start < 3 {
        return text.to_string();
    }
    let kept = words[..start].join(" ");
    kept.trim_end_matches([',', ';', ':', ' ']).to_string()
}

/// Whole-word, any-case replacements (`cortex` → `CortX`).
pub(crate) fn apply_replacements(text: &str, replacements: &[cortx_core::models::VoiceReplacement]) -> String {
    let mut out = text.to_string();
    for r in replacements {
        let from = r.from.trim();
        if from.is_empty() {
            continue;
        }
        if let Ok(re) = regex::RegexBuilder::new(&format!(r"(?u)(^|[^\w]){}($|[^\w])", regex::escape(from))).case_insensitive(true).build() {
            // Twice: two matches side by side share the character between them.
            for _ in 0..2 {
                out = re.replace_all(&out, |c: &regex::Captures| format!("{}{}{}", &c[1], r.to, &c[2])).into_owned();
            }
        }
    }
    out
}

/// What a dictation is written with: the language Whisper listens for, the
/// words given to it as vocabulary, the replacements put right after.
#[derive(Clone)]
struct DictationSettings {
    language: String,
    /// The language with its region (`fr-FR`), as Nemotron takes it.
    locale: String,
    vocabulary: Vec<String>,
    replacements: Vec<cortx_core::models::VoiceReplacement>,
}

fn dictation_settings(settings: &cortx_core::models::AppSettings) -> DictationSettings {
    let language = settings.terminal.voice_language.clone().unwrap_or_else(|| "fr-FR".into());
    let replacements = settings.terminal.voice_local_replacements.clone().unwrap_or_default();
    // Your words, and those the corrections write.
    let mut vocabulary: Vec<String> = Vec::new();
    for w in settings.terminal.voice_vocabulary.iter().flatten().chain(replacements.iter().map(|r| &r.to)) {
        let w = w.trim();
        if !w.is_empty() && !vocabulary.iter().any(|v| v == w) {
            vocabulary.push(w.to_string());
        }
    }
    DictationSettings {
        locale: language.replace('_', "-"),
        language: language.split(['-', '_']).next().unwrap_or("fr").to_lowercase(),
        vocabulary,
        replacements,
    }
}

impl DictationSettings {
    /// Without the words, for a model that does worse with them.
    fn for_model(&self, words: bool) -> Self {
        Self { vocabulary: if words { self.vocabulary.clone() } else { Vec::new() }, ..self.clone() }
    }
}

fn hints(d: &DictationSettings) -> Hints<'_> {
    Hints { language: &d.language, words: &d.vocabulary }
}

/// 16 kHz audio to text with the loaded model (blocking): its silent ends cut,
/// nothing under a quarter of a second of speech, replacements applied.
fn transcribe_blocking(engine: &Mutex<Option<Loaded>>, audio16: &[f32], d: &DictationSettings) -> Result<String, String> {
    let speech = trim_silence(audio16);
    if speech.len() < 4_000 {
        return Ok(String::new());
    }
    let mut engine = engine.lock().unwrap();
    let loaded = engine.as_mut().ok_or("The model is not loaded.")?;
    let d = &d.for_model(loaded.words);
    let result = match &mut loaded.model {
        Model::Nemotron(m) => {
            let text = nemotron_whole(m, speech, &d.locale)?;
            return Ok(apply_replacements(&text, &d.replacements));
        }
        Model::Ggml(session) => {
            let text = ggml_run(session, speech, d)?.text;
            return Ok(apply_replacements(text.trim(), &d.replacements));
        }
        Model::AudioCpp(server) => {
            let text = server.whole(speech, hints(d))?;
            return Ok(apply_replacements(&tidy(&text), &d.replacements));
        }
        Model::Parakeet(m) => m.transcribe(speech, &transcribe_rs::TranscribeOptions::default()),
    };
    let text = result.map(|r| r.text.trim().to_string()).map_err(|e| e.to_string())?;
    Ok(apply_replacements(&drop_babble_tail(&text), &d.replacements))
}

// ---------------------------------------------------------------------------
// Two ways of dictating
//
// - Local realtime: a realtime model (built for streaming) is fed the audio a
//   tenth of a second at a time and writes out the words as it hears them,
//   about half a second behind; its text is the text.
// - Local offline: an offline model writes out the recording once it is
//   whole — what it is made for, and where it does best. While you speak, a
//   preview shows (the window's speech recognition, in the frontend, or the
//   realtime model here), replaced by the model's text in the end. At each
//   long pause, the phrase before it can be written out already (background
//   passes), so that little is left when the microphone stops.
// ---------------------------------------------------------------------------

/// The GPU path this build has for the GGML models: Vulkan (Windows, with
/// `voice-vulkan`), Metal (Apple Silicon); none elsewhere.
fn ggml_gpu_backend() -> Option<transcribe_cpp::Backend> {
    if cfg!(all(target_os = "macos", target_arch = "aarch64")) {
        Some(transcribe_cpp::Backend::Metal)
    } else if cfg!(feature = "voice-vulkan") {
        Some(transcribe_cpp::Backend::Vulkan)
    } else {
        None
    }
}

/// How a GGML model is run: the dictation language when the model knows it
/// (Whisper, Voxtral, Nemotron Unified take it; Voxtral Realtime finds it),
/// the vocabulary where the model takes one, word times when it gives them.
fn ggml_options(session: &transcribe_cpp::Session, d: &DictationSettings, words: bool) -> transcribe_cpp::RunOptions {
    let model = session.model();
    let caps = model.capabilities().ok();
    let knows = caps.as_ref().is_some_and(|c| c.languages.iter().any(|l| l == &d.language));
    // Word times where the model gives them (Whisper gives segments only).
    let timed = caps.as_ref().is_some_and(|c| matches!(c.max_timestamp_kind, transcribe_cpp::TimestampKind::Word | transcribe_cpp::TimestampKind::Token));
    let vocabulary = if model.supports(transcribe_cpp::Feature::Vocabulary) { d.vocabulary.clone() } else { Vec::new() };
    // A bare list of words makes Whisper write like one, without full stops
    // (Turbo: 3 sentences out of 17 ended by one, 17 with this line).
    let prompt = match d.language.as_str() {
        _ if vocabulary.is_empty() || !model.supports(transcribe_cpp::Feature::ContextPrompt) => None,
        "fr" => Some("Bonjour. Voici une dictée, bien ponctuée.".to_string()),
        "en" => Some("Hello. Here is a dictation, with its punctuation.".to_string()),
        _ => None,
    };
    transcribe_cpp::RunOptions {
        language: knows.then(|| d.language.clone()),
        vocabulary,
        prompt,
        timestamps: if words && timed { transcribe_cpp::TimestampKind::Word } else { transcribe_cpp::TimestampKind::Auto },
        ..Default::default()
    }
}

/// One pass of a GGML model; without the language hint if the model refuses it.
fn ggml_run(session: &mut transcribe_cpp::Session, audio16: &[f32], d: &DictationSettings) -> Result<transcribe_cpp::Transcript, String> {
    let options = ggml_options(session, d, false);
    match session.run(audio16, &options) {
        Ok(r) => Ok(r),
        Err(e) if options.language.is_some() => {
            log::warn!("voice: run with language {} failed ({e}), without it", d.language);
            session.run(audio16, &transcribe_cpp::RunOptions { language: None, ..options }).map_err(|e| e.to_string())
        }
        Err(e) => Err(e.to_string()),
    }
}

/// Speech or not, per 20 ms frame of 16 kHz audio, against the microphone's
/// own quiet (`floor`): what a word heard elsewhere is checked against.
const FRAME: usize = 320;

fn frame_levels(audio16: &[f32]) -> Vec<f32> {
    audio16.chunks(FRAME).map(|c| (c.iter().map(|s| s * s).sum::<f32>() / c.len() as f32).sqrt()).collect()
}

/// The quiet of the microphone: the level under which a tenth of the frames fall.
fn quiet_level(levels: &[f32]) -> Option<f32> {
    if levels.len() < 25 {
        return None;
    }
    let mut sorted = levels.to_vec();
    sorted.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    Some(sorted[sorted.len() / 10])
}

fn speech_threshold(floor: f32) -> f32 {
    (floor * 4.0).max(0.002)
}

/// The quietest 60 ms between `from` and `to` (seconds), in 20 ms `levels`:
/// where to cut between two words. `from` when there is nothing to choose from.
fn quietest(levels: &[f32], from: f32, to: f32) -> f32 {
    let a = ((from.max(0.0)) * 50.0) as usize;
    let b = ((to * 50.0) as usize).min(levels.len().saturating_sub(1));
    if levels.len() < 3 || a + 1 >= b {
        return from;
    }
    let mut best = (f32::MAX, a);
    for i in a.max(1)..b {
        let e = levels[i - 1] + levels[i] + levels[i + 1];
        if e < best.0 {
            best = (e, i);
        }
    }
    best.1 as f32 / 50.0
}

/// What audio.cpp's models are given at once: most were trained on half a minute.
const AUDIOCPP_PASS_S: f32 = 30.0;

/// The longest stretch a model writes out well in one pass (seconds; 0: as
/// long as you like). Parakeet, as transcribe-rs runs it, drifts into
/// another language and drops the end past about twenty seconds; Whisper and
/// Voxtral take long recordings whole (Whisper in windows of its own).
fn pass_limit(model: &Model) -> f32 {
    match model {
        Model::Parakeet(_) => 20.0,
        Model::Nemotron(_) => 0.0,
        Model::AudioCpp(_) => AUDIOCPP_PASS_S,
        Model::Ggml(s) => s.model().capabilities().map(|c| c.max_audio_ms as f32 / 1000.0).unwrap_or(0.0),
    }
}

/// A recording written out by a model: whole when it can take it, else in
/// passes as long as it takes, cut where it is quietest.
fn transcribe_long(engine: &Mutex<Option<Loaded>>, audio16: &[f32], d: &DictationSettings) -> Result<String, String> {
    let limit = engine.lock().unwrap().as_ref().map(|l| pass_limit(&l.model)).unwrap_or(0.0);
    let total = audio16.len() as f32 / 16_000.0;
    if limit <= 0.0 || total <= limit {
        return transcribe_blocking(engine, audio16, d);
    }
    let levels = frame_levels(audio16);
    let (mut start, mut parts) = (0.0f32, Vec::new());
    while total - start > limit {
        let cut = quietest(&levels, start + limit * 0.6, start + limit).max(start + 1.0);
        parts.push(transcribe_blocking(engine, &audio16[(start * 16_000.0) as usize..(cut * 16_000.0) as usize], d)?);
        start = cut;
    }
    parts.push(transcribe_blocking(engine, &audio16[((start * 16_000.0) as usize).min(audio16.len())..], d)?);
    Ok(tidy(&parts.join(" ")))
}

// --- the orchestrator's dictation (`ear.rs`) ---

/// What its settings choose: the model, where it is kept, how it writes.
struct EarPlan {
    request: LoadRequest,
    slot: Arc<Mutex<Option<Loaded>>>,
    realtime: bool,
    /// Offline: the realtime model that shows the words meanwhile.
    preview: Option<(LoadRequest, Arc<Mutex<Option<Loaded>>>)>,
    d: DictationSettings,
}

fn ear_plan(app: &AppHandle, vs: &VoiceLocal) -> Result<EarPlan, String> {
    let state = app.state::<AppState>();
    let app_dir = state.storage.app_dir();
    let all = state.storage.get_settings();
    let settings = cortx_core::orchestrator::with_own_voice(&all);
    // The way chosen, else the other one: a model that is there is better
    // than none. Live first when neither is chosen (the web dictation is).
    let realtime_first = settings.terminal.voice_input.as_deref() != Some("offline");
    let (request, realtime) = match load_request_for(app_dir, &settings, realtime_first) {
        Ok(r) => (r, realtime_first),
        Err(e) => (load_request_for(app_dir, &settings, !realtime_first).map_err(|_| e.replace("Agents > Voice", "Orchestrator"))?, !realtime_first),
    };
    // The same model as Agents > Voice's: one copy in memory for both.
    let slot_for = |req: &LoadRequest, realtime: bool, own: &Arc<Mutex<Option<Loaded>>>| {
        let same = load_request_for(app_dir, &all, realtime).is_ok_and(|o| o.model.id == req.model.id && o.processor == req.processor);
        match (same, realtime) {
            (true, true) => vs.realtime.clone(),
            (true, false) => vs.engine.clone(),
            _ => own.clone(),
        }
    };
    let preview = (!realtime && settings.terminal.voice_preview.as_deref() == Some("local"))
        .then(|| load_request_for(app_dir, &settings, true).ok())
        .flatten()
        .map(|r| {
            let slot = slot_for(&r, true, &vs.ear_preview);
            (r, slot)
        });
    Ok(EarPlan { slot: slot_for(&request, realtime, &vs.ear), request, realtime, preview, d: dictation_settings(&settings) })
}

/// Is there a model for the orchestrator's dictation?
pub(crate) fn can_transcribe(app: &AppHandle) -> bool {
    ear_plan(app, &app.state::<VoiceLocal>()).is_ok()
}

/// One passage being written out while it is said. The ear gives the sound
/// (16 kHz); dropped without `finish`, its text is not given.
pub(crate) struct Live {
    samples: Arc<Mutex<Vec<f32>>>,
    shared: Arc<Shared>,
    wanted: Arc<AtomicBool>,
}

impl Live {
    /// `partial`: the words so far, as they come. `done`: the text, once finished.
    pub(crate) fn start(app: &AppHandle, sound: Vec<f32>, partial: impl Fn(String) + Clone + Send + 'static, done: impl FnOnce(Result<String, String>) + Send + 'static) -> Self {
        let live = Live { samples: Arc::new(Mutex::new(sound)), shared: Arc::new(Shared::default()), wanted: Arc::new(AtomicBool::new(true)) };
        let (app, samples, shared, wanted) = (app.clone(), live.samples.clone(), live.shared.clone(), live.wanted.clone());
        std::thread::spawn(move || {
            let text = live_blocking(&app, samples, shared, partial);
            if wanted.load(Ordering::Relaxed) {
                done(text);
            }
        });
        live
    }

    pub(crate) fn feed(&self, sound: &[f32]) {
        self.samples.lock().unwrap().extend_from_slice(sound);
    }

    /// The passage is over: its text is on its way to `done`.
    pub(crate) fn finish(&self) {
        self.shared.stop.store(true, Ordering::Relaxed);
    }

    pub(crate) fn drop_text(&self) {
        self.wanted.store(false, Ordering::Relaxed);
        self.finish();
    }
}

fn live_blocking(app: &AppHandle, samples: Arc<Mutex<Vec<f32>>>, shared: Arc<Shared>, partial: impl Fn(String) + Clone + Send + 'static) -> Result<String, String> {
    let vs = app.state::<VoiceLocal>();
    let used = vs.ear_last_used.clone();
    let show = move |event: &'static str, t: LiveText| {
        if event == "voice-local-partial" {
            partial(t.text);
        }
    };
    let plan = ear_plan(app, &vs)?;
    if let Some((request, slot)) = plan.preview {
        let (app, samples, shared, used, show, d) = (app.clone(), samples.clone(), shared.clone(), used.clone(), show.clone(), plan.d.clone());
        std::thread::spawn(move || {
            if tauri::async_runtime::block_on(ensure_loaded_in(&app, &app.state::<VoiceLocal>(), &slot, request)).is_ok() {
                realtime_blocking(show, &slot, &samples, 16_000, &shared, true, &used, &d);
            }
        });
    }
    tauri::async_runtime::block_on(ensure_loaded_in(app, &vs, &plan.slot, plan.request))?;
    *used.lock().unwrap() = Some(Instant::now());
    if plan.realtime {
        if let Some(text) = realtime_blocking(show, &plan.slot, &samples, 16_000, &shared, false, &used, &plan.d) {
            return Ok(text);
        }
    }
    // Offline, or a realtime model whose stream did not run: all of it, at the end.
    while !shared.stop.load(Ordering::Relaxed) {
        std::thread::sleep(Duration::from_millis(40));
    }
    let sound = samples.lock().unwrap().clone();
    let text = transcribe_long(&plan.slot, &sound, &plan.d);
    *used.lock().unwrap() = Some(Instant::now());
    text
}

/// How often a realtime model is given what the microphone heard since.
const REALTIME_EVERY: Duration = Duration::from_millis(100);
/// Silence given after the last words (16 kHz samples): the model writes out what it still held.
const REALTIME_FLUSH: usize = 16_000;

/// Ready for a new dictation: its state cleared, the language set (`fr-FR`,
/// else `fr`, else found by the model itself).
fn nemotron_start(m: &mut parakeet_rs::Nemotron, locale: &str) {
    m.reset();
    if m.mode() == parakeet_rs::NemotronMode::Multilingual {
        let short = locale.split('-').next().unwrap_or_default().to_string();
        for lang in [locale.to_string(), short, "auto".to_string()] {
            if m.set_target_lang(&lang).is_ok() {
                break;
            }
        }
    }
}

/// Spaces as the model's pieces leave them, put right (two in a row, at the ends).
fn tidy(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// What Nemotron takes at a time (560 ms at 16 kHz): given more at once, it
/// reads that much only and lets the rest go, and the last words are lost.
const NEMOTRON_STEP: usize = 8_960;

/// All of `audio`, however late the model is; `after` each step, its text so far.
fn nemotron_feed(m: &mut parakeet_rs::Nemotron, audio: &[f32], text: &mut String, mut after: impl FnMut(&str)) -> Result<(), String> {
    for piece in audio.chunks(NEMOTRON_STEP) {
        text.push_str(&m.transcribe_chunk(piece).map_err(|e| e.to_string())?);
        after(text);
    }
    Ok(())
}

/// A realtime model over a whole recording (when its live loop could not run).
fn nemotron_whole(m: &mut parakeet_rs::Nemotron, audio16: &[f32], locale: &str) -> Result<String, String> {
    nemotron_start(m, locale);
    let mut text = String::new();
    nemotron_feed(m, audio16, &mut text, |_| {})?;
    nemotron_feed(m, &[0.0f32; REALTIME_FLUSH], &mut text, |_| {})?;
    Ok(tidy(&text))
}

/// A quiet stretch this long after speech ends a phrase, for a background pass.
const PASS_PAUSE_S: f32 = 1.0;
/// Past this much not yet written without such a pause, a pass anyway, at the quietest moment.
const PASS_MAX_S: f32 = 45.0;
/// How often the background passes look for a pause.
const PASS_EVERY: Duration = Duration::from_millis(300);

/// Where the audio since the last pass can be cut (seconds into it): in the
/// middle of the first quiet stretch of `PASS_PAUSE_S` after speech; else,
/// past `PASS_MAX_S`, where it is quietest in its last fifteen seconds.
pub(crate) fn pass_cut(levels: &[f32], threshold: f32) -> Option<f32> {
    let first = levels.iter().position(|&l| l > threshold)?;
    let need = (PASS_PAUSE_S * 50.0) as usize;
    let mut quiet = 0usize;
    for (i, &l) in levels.iter().enumerate().skip(first) {
        if l > threshold {
            quiet = 0;
            continue;
        }
        quiet += 1;
        if quiet >= need {
            return Some((i + 1 - quiet / 2) as f32 / 50.0);
        }
    }
    let len = levels.len() as f32 / 50.0;
    (len > PASS_MAX_S).then(|| quietest(levels, len - 15.0, len - 1.0))
}

/// Text for the frontend: what live text shows, and which preview it belongs
/// to (`gen` grows at each background pass and caret move: a preview of an
/// older generation is left out).
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct LiveText {
    text: String,
    gen: usize,
    /// A written-out phrase: where it ends, in ms since the microphone opened
    /// (the web preview drops what it heard before).
    #[serde(skip_serializing_if = "Option::is_none")]
    until_ms: Option<u64>,
}

/// Offline dictation, while the microphone is on: at each long pause, the
/// phrase before it written out by the offline model (`voice-offline-segment`)
/// and the preview started over after it.
#[allow(clippy::too_many_arguments)]
async fn background_passes(
    emit: impl Fn(&'static str, LiveText) + Send,
    engine: Arc<Mutex<Option<Loaded>>>,
    samples: Arc<Mutex<Vec<f32>>>,
    rate: u32,
    shared: Arc<Shared>,
    last_used: Arc<Mutex<Option<Instant>>>,
    d: DictationSettings,
) {
    let mut floor: Option<f32> = None;
    loop {
        tokio::time::sleep(PASS_EVERY).await;
        if shared.stop.load(Ordering::Relaxed) {
            break;
        }
        let start = shared.committed.load(Ordering::Relaxed);
        let raw: Vec<f32> = samples.lock().unwrap().get(start..).map(<[f32]>::to_vec).unwrap_or_default();
        let audio = to_16k(&raw, rate);
        let levels = frame_levels(&audio);
        if let Some(q) = quiet_level(&levels) {
            floor = Some(floor.map_or(q, |f: f32| f.min(q)).max(0.0002));
        }
        let Some(cut) = pass_cut(&levels, speech_threshold(floor.unwrap_or(0.001))) else { continue };
        let phrase = audio[..((cut * 16_000.0) as usize).min(audio.len())].to_vec();
        let cut_at = start + (cut * rate as f32) as usize;
        let until_ms = Some((cut_at as u64 * 1000) / rate.max(1) as u64);
        // What comes after the cut is the next phrase, whatever the pass writes.
        let before = {
            let _guard = shared.lock.lock().unwrap();
            if shared.committed.load(Ordering::Relaxed) != start {
                continue; // the caret moved meanwhile
            }
            shared.committed.store(cut_at, Ordering::Relaxed);
            shared.gen.load(Ordering::Relaxed)
        };
        let (eng, d2) = (engine.clone(), d.clone());
        let text = tauri::async_runtime::spawn_blocking(move || transcribe_long(&eng, &phrase, &d2)).await;
        *last_used.lock().unwrap() = Some(Instant::now());
        let text = match text {
            Ok(Ok(t)) => t,
            _ => String::new(),
        };
        // The phrase written out, then the preview starts over after it —
        // unless the caret moved meanwhile: what was said before it stays as
        // it was shown.
        let _guard = shared.lock.lock().unwrap();
        if shared.gen.load(Ordering::Relaxed) != before {
            continue;
        }
        let gen = before + 1;
        shared.gen.store(gen, Ordering::Relaxed);
        shared.preview_from.store(cut_at, Ordering::Relaxed);
        if !text.trim().is_empty() {
            shared.segments.lock().unwrap().push(text.clone());
        }
        emit("voice-offline-segment", LiveText { text, gen, until_ms });
    }
}

/// Whole steps of the microphone's rate down to 16 kHz (3 at 48 kHz): no sample cut in two.
fn take_new(samples: &Mutex<Vec<f32>>, fed: &mut usize, rate: u32) -> Vec<f32> {
    let step = if rate % 16_000 == 0 { (rate / 16_000) as usize } else { 1 };
    let s = samples.lock().unwrap();
    let start = (*fed).min(s.len());
    let end = start + ((s.len() - start) / step) * step;
    *fed = end;
    to_16k(&s[start..end], rate)
}

/// Some of audio.cpp's models hear all of a passage again at each step, or
/// know only so much of it: past half a minute, the first pause of a third of
/// a second ends it, and another begins.
fn passage_over(levels: &[f32]) -> bool {
    const LONG: usize = 30 * 50;
    const PAUSE: usize = 17;
    if levels.len() < LONG {
        return false;
    }
    let quiet = speech_threshold(quiet_level(levels).unwrap_or(0.001).max(0.0002));
    levels[levels.len() - PAUSE..].iter().all(|l| *l <= quiet)
}

/// A realtime model while the microphone is on: fed what it heard a tenth of
/// a second at a time, what it writes shown as it comes (`voice-local-partial`,
/// the whole text since it started over). It starts over where `preview_from`
/// says when `gen` grows (a background pass, a caret move). `preview`: it is
/// offline dictation's preview, and its text is not kept. Else its text is
/// the text: the microphone off, given a second of silence (or finalized) to
/// write out what it still held, and returned. Blocking: run on a thread of
/// its own; the model is taken out of its slot meanwhile, and put back.
#[allow(clippy::too_many_arguments)]
fn realtime_blocking(
    emit: impl Fn(&'static str, LiveText),
    slot: &Mutex<Option<Loaded>>,
    samples: &Mutex<Vec<f32>>,
    rate: u32,
    shared: &Shared,
    preview: bool,
    last_used: &Mutex<Option<Instant>>,
    d: &DictationSettings,
) -> Option<String> {
    let mut loaded = slot.lock().unwrap().take()?;
    let d = &d.for_model(loaded.words);
    let show = |text: &str, shown: &mut String, gen: usize| {
        let now = apply_replacements(&tidy(text), &d.replacements);
        if now != *shown {
            *shown = now.clone();
            emit("voice-local-partial", LiveText { text: now, gen, until_ms: None });
        }
    };
    let result = match &mut loaded.model {
        Model::Nemotron(m) => (|| {
            let (mut gen, mut fed) = (shared.gen.load(Ordering::Relaxed), shared.preview_from.load(Ordering::Relaxed));
            let (mut text, mut shown) = (String::new(), String::new());
            nemotron_start(m, &d.locale);
            loop {
                let done = shared.stop.load(Ordering::Relaxed);
                if !done {
                    std::thread::sleep(REALTIME_EVERY);
                }
                if shared.gen.load(Ordering::Relaxed) != gen {
                    // Started over: a background pass wrote the phrase out, or
                    // the caret moved (what was shown stays where it was).
                    gen = shared.gen.load(Ordering::Relaxed);
                    fed = shared.preview_from.load(Ordering::Relaxed);
                    text.clear();
                    shown.clear();
                    nemotron_start(m, &d.locale);
                }
                let mut audio = take_new(samples, &mut fed, rate);
                if done && !preview {
                    audio.extend(std::iter::repeat_n(0.0f32, REALTIME_FLUSH));
                }
                if !audio.is_empty() {
                    nemotron_feed(m, &audio, &mut text, |t| show(t, &mut shown, gen)).ok()?;
                    *last_used.lock().unwrap() = Some(Instant::now());
                }
                if done {
                    return (!preview).then(|| apply_replacements(&tidy(&text), &d.replacements));
                }
                show(&text, &mut shown, gen);
            }
        })(),
        Model::Ggml(session) => (|| {
            let options = ggml_options(session, d, false);
            let cutting = transcribe_cpp::StreamOptions {
                family: loaded.stream.map(|s| {
                    transcribe_cpp::StreamExtension::ParakeetBuffered(transcribe_cpp::ParakeetBufferedStreamOptions { left_ms: Some(s.left_ms), chunk_ms: Some(s.chunk_ms), right_ms: Some(s.right_ms) })
                }),
                ..Default::default()
            };
            let (mut gen, mut fed) = (shared.gen.load(Ordering::Relaxed), shared.preview_from.load(Ordering::Relaxed));
            let mut shown = String::new();
            'over: loop {
                let mut stream = match session.stream(&options, &cutting) {
                    Ok(s) => s,
                    Err(e) => {
                        log::warn!("voice: the model's stream did not start ({e})");
                        return None;
                    }
                };
                loop {
                    let done = shared.stop.load(Ordering::Relaxed);
                    if !done {
                        std::thread::sleep(REALTIME_EVERY);
                    }
                    if shared.gen.load(Ordering::Relaxed) != gen {
                        gen = shared.gen.load(Ordering::Relaxed);
                        fed = shared.preview_from.load(Ordering::Relaxed);
                        shown.clear();
                        continue 'over;
                    }
                    let audio = take_new(samples, &mut fed, rate);
                    if !audio.is_empty() {
                        if let Err(e) = stream.feed(&audio) {
                            log::warn!("voice: the model's stream failed ({e})");
                            return None;
                        }
                        *last_used.lock().unwrap() = Some(Instant::now());
                    }
                    if done {
                        if preview {
                            return None;
                        }
                        stream.finalize().ok()?;
                        let t = stream.text();
                        let text = if t.full.trim().is_empty() { t.display() } else { t.full };
                        return Some(apply_replacements(&tidy(&text), &d.replacements));
                    }
                    show(&stream.text().display(), &mut shown, gen);
                }
            }
        })(),
        Model::AudioCpp(server) => (|| {
            let (mut gen, mut fed) = (shared.gen.load(Ordering::Relaxed), shared.preview_from.load(Ordering::Relaxed));
            let mut shown = String::new();
            let failed = |e: String| log::warn!("voice: the model's stream failed ({e})");
            'over: loop {
                // What earlier passages of this dictation said, and how long the present one is.
                let (mut before, mut passage) = (String::new(), Vec::<f32>::new());
                let mut live = server.live(hints(d)).map_err(failed).ok()?;
                loop {
                    let done = shared.stop.load(Ordering::Relaxed);
                    if !done {
                        std::thread::sleep(REALTIME_EVERY);
                    }
                    if shared.gen.load(Ordering::Relaxed) != gen {
                        gen = shared.gen.load(Ordering::Relaxed);
                        fed = shared.preview_from.load(Ordering::Relaxed);
                        shown.clear();
                        live.leave();
                        continue 'over;
                    }
                    let audio = take_new(samples, &mut fed, rate);
                    if !audio.is_empty() {
                        live.feed(&audio).map_err(failed).ok()?;
                        passage.extend(frame_levels(&audio));
                        *last_used.lock().unwrap() = Some(Instant::now());
                    }
                    if done {
                        if preview {
                            live.leave();
                            return None;
                        }
                        let text = live.finish().map_err(failed).ok()?;
                        return Some(apply_replacements(&tidy(&format!("{before} {text}")), &d.replacements));
                    }
                    if passage_over(&passage) {
                        let text = live.finish().map_err(failed).ok()?;
                        before = tidy(&format!("{before} {text}"));
                        passage.clear();
                        live = server.live(hints(d)).map_err(failed).ok()?;
                    }
                    let text = format!("{before} {}", live.text().map_err(failed).ok()?);
                    show(&text, &mut shown, gen);
                }
            }
        })(),
        Model::Parakeet(_) => None,
    };
    *slot.lock().unwrap() = Some(loaded);
    if preview {
        emit("voice-local-partial", LiveText { text: String::new(), gen: shared.gen.load(Ordering::Relaxed), until_ms: None });
    }
    result
}

/// What a dictation's tasks share with the commands.
#[derive(Default)]
struct Shared {
    /// The microphone is off.
    stop: AtomicBool,
    /// Offline: where the audio not written out yet starts (a sample index).
    committed: std::sync::atomic::AtomicUsize,
    /// Where the preview starts over from (a sample index).
    preview_from: std::sync::atomic::AtomicUsize,
    /// The preview's generation: grows at each background pass and caret move.
    gen: std::sync::atomic::AtomicUsize,
    /// Offline: the phrases the background passes wrote out since the start
    /// (or the caret's last move), for the stop to give the whole text.
    segments: Mutex<Vec<String>>,
    /// Held while a pass or a caret move changes the above.
    lock: Mutex<()>,
}

/// The way of dictating the settings choose: `realtime` or `offline` (the
/// older `local`: as its model is).
fn dictation_mode(app_dir: &Path, settings: &cortx_core::models::AppSettings) -> &'static str {
    match settings.terminal.voice_input.as_deref() {
        Some("realtime") => "realtime",
        Some("offline") => "offline",
        _ => {
            let (models, _, _) = catalog(app_dir);
            let id = settings.terminal.voice_local_model.clone().unwrap_or_default();
            if models.iter().any(|(m, _)| m.id == id && voice::model_realtime(m)) {
                "realtime"
            } else {
                "offline"
            }
        }
    }
}

/// At start: settings from before Local realtime / Local offline (`local`,
/// one model) moved to the mode the chosen model is of, and that model kept
/// as that mode's.
pub fn migrate_settings(app: &AppHandle) {
    let Some(state) = app.try_state::<AppState>() else { return };
    let mut settings = state.storage.get_settings();
    if settings.terminal.voice_input.as_deref() != Some("local") {
        return;
    }
    let mode = dictation_mode(state.storage.app_dir(), &settings);
    let t = &mut settings.terminal;
    t.voice_input = Some(mode.to_string());
    if let Some(id) = t.voice_local_model.clone() {
        if mode == "realtime" {
            t.voice_realtime_model.get_or_insert(id);
        } else {
            t.voice_offline_model.get_or_insert(id);
        }
    }
    if let Err(e) = state.storage.update_settings(settings) {
        log::warn!("voice: could not move the dictation settings ({e})");
    }
}

/// Start listening (the composer's microphone), the way the settings say;
/// the models are loaded meanwhile.
#[tauri::command]
pub fn voice_local_start(app: AppHandle, state: State<'_, AppState>, voice_state: State<'_, VoiceLocal>) -> Result<(), String> {
    let settings = state.storage.get_settings();
    let app_dir = state.storage.app_dir();
    let d = dictation_settings(&settings);
    let mode = dictation_mode(app_dir, &settings);
    let mut recorder = voice_state.recorder.lock().unwrap();
    if recorder.is_some() {
        return Ok(());
    }
    let (realtime_req, offline_req, preview_req) = if mode == "realtime" {
        (Some(load_request_for(app_dir, &settings, true)?), None, None)
    } else {
        let preview_local = settings.terminal.voice_preview.as_deref() == Some("local");
        (None, Some(load_request_for(app_dir, &settings, false)?), if preview_local { load_request_for(app_dir, &settings, true).ok() } else { None })
    };
    let background = settings.terminal.voice_background_passes.unwrap_or(true);
    let mut rec = start_recorder(app.clone())?;
    let emitter = |app: &AppHandle| {
        let app = app.clone();
        move |event: &'static str, text: LiveText| {
            let _ = app.emit(event, text);
        }
    };
    // Realtime: the realtime model, whose text is the text.
    if let Some(req) = realtime_req {
        let (app2, samples, shared, last_used, d) = (app.clone(), rec.samples.clone(), rec.shared.clone(), voice_state.last_used.clone(), d.clone());
        let slot = voice_state.realtime.clone();
        let rate = rec.rate;
        rec.tasks.push(tauri::async_runtime::spawn(async move {
            let vs = app2.try_state::<VoiceLocal>()?;
            if let Err(e) = ensure_loaded(&app2, &vs, req).await {
                let _ = app2.emit("voice-local-error", e);
                return None;
            }
            let emit = emitter(&app2);
            tauri::async_runtime::spawn_blocking(move || realtime_blocking(emit, &slot, &samples, rate, &shared, false, &last_used, &d)).await.ok().flatten()
        }));
    }
    // Offline: the model loaded (and the background passes), the preview beside it.
    if let Some(req) = offline_req {
        let (app2, samples, shared, last_used, d) = (app.clone(), rec.samples.clone(), rec.shared.clone(), voice_state.last_used.clone(), d.clone());
        let slot = voice_state.engine.clone();
        let rate = rec.rate;
        rec.tasks.push(tauri::async_runtime::spawn(async move {
            let vs = app2.try_state::<VoiceLocal>()?;
            if let Err(e) = ensure_loaded(&app2, &vs, req).await {
                let _ = app2.emit("voice-local-error", e);
                return None;
            }
            if background {
                background_passes(emitter(&app2), slot, samples, rate, shared, last_used, d).await;
            }
            None
        }));
    }
    if let Some(req) = preview_req {
        let (app2, samples, shared, last_used, d) = (app.clone(), rec.samples.clone(), rec.shared.clone(), voice_state.last_used.clone(), d.clone());
        let slot = voice_state.realtime.clone();
        let rate = rec.rate;
        rec.tasks.push(tauri::async_runtime::spawn(async move {
            let vs = app2.try_state::<VoiceLocal>()?;
            if let Err(e) = ensure_loaded(&app2, &vs, req).await {
                log::warn!("voice: the preview model did not load ({e})");
                return None;
            }
            let emit = emitter(&app2);
            tauri::async_runtime::spawn_blocking(move || realtime_blocking(emit, &slot, &samples, rate, &shared, true, &last_used, &d)).await.ok().flatten()
        }));
    }
    *recorder = Some(rec);
    Ok(())
}

/// Stop listening and give back the text: the realtime model's; or, offline,
/// what the offline model writes of what is left (all of it without
/// background passes; the phrases before were sent as they were written).
#[tauri::command]
pub async fn voice_local_stop(app: AppHandle, state: State<'_, AppState>, voice_state: State<'_, VoiceLocal>) -> Result<String, String> {
    let mut recorder = voice_state.recorder.lock().unwrap().take().ok_or("Not listening.")?;
    let _ = recorder.stop.send(());
    let _ = recorder.thread.join();
    recorder.shared.stop.store(true, Ordering::Relaxed);
    let mut realtime_text = None;
    for task in recorder.tasks.drain(..) {
        if let Ok(Some(text)) = task.await {
            realtime_text = Some(text);
        }
    }
    let settings = state.storage.get_settings();
    if dictation_mode(state.storage.app_dir(), &settings) == "realtime" {
        if let Some(text) = realtime_text {
            return Ok(text);
        }
    }
    // Offline (or a realtime model that could not run): the rest, written
    // out, after the phrases the background passes wrote.
    let start = recorder.shared.committed.load(Ordering::Relaxed);
    let segments = std::mem::take(&mut *recorder.shared.segments.lock().unwrap());
    let rest: Vec<f32> = recorder.samples.lock().unwrap().get(start..).map(<[f32]>::to_vec).unwrap_or_default();
    let rate = recorder.rate;
    let realtime = dictation_mode(state.storage.app_dir(), &settings) == "realtime";
    let req = load_request_for(state.storage.app_dir(), &settings, realtime)?;
    ensure_loaded(&app, &voice_state, req).await?;
    let d = dictation_settings(&settings);
    let slot = if realtime { voice_state.realtime.clone() } else { voice_state.engine.clone() };
    let text = tauri::async_runtime::spawn_blocking(move || transcribe_long(&slot, &to_16k(&rest, rate), &d))
        .await
        .map_err(|e| e.to_string())??;
    *voice_state.last_used.lock().unwrap() = Some(Instant::now());
    Ok(segments.iter().chain(std::iter::once(&text)).map(|t| t.trim()).filter(|t| !t.is_empty()).collect::<Vec<_>>().join(" "))
}

/// The caret moved while dictating: what was said so far stays as it was
/// written; the text from now on (the offline model's, the preview, the
/// realtime model's) starts here.
#[tauri::command]
pub fn voice_local_mark(voice_state: State<'_, VoiceLocal>) -> usize {
    let Some(recorder) = voice_state.recorder.lock().unwrap().as_ref().map(|r| (r.samples.clone(), r.shared.clone())) else { return 0 };
    let (samples, shared) = recorder;
    let now = samples.lock().unwrap().len();
    let _guard = shared.lock.lock().unwrap();
    shared.committed.store(now, Ordering::Relaxed);
    shared.preview_from.store(now, Ordering::Relaxed);
    shared.segments.lock().unwrap().clear();
    shared.gen.fetch_add(1, Ordering::Relaxed) + 1
}

/// Stop listening and drop what was heard.
#[tauri::command]
pub fn voice_local_cancel(voice_state: State<'_, VoiceLocal>) {
    if let Some(recorder) = voice_state.recorder.lock().unwrap().take() {
        recorder.shared.stop.store(true, Ordering::Relaxed);
        let _ = recorder.stop.send(());
        let _ = recorder.thread.join();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use cortx_core::models::VoiceReplacement;
    use sha2::Digest;

    #[test]
    fn down_to_16k() {
        let s: Vec<f32> = (0..48_000).map(|i| (i % 3) as f32).collect();
        let out = to_16k(&s, 48_000);
        assert_eq!(out.len(), 16_000);
        assert!((out[0] - 1.0).abs() < 1e-6); // (0 + 1 + 2) / 3
        assert_eq!(to_16k(&s[..100], 16_000).len(), 100);
        assert_eq!(to_16k(&vec![0.5; 8_000], 8_000).len(), 16_000);
        assert_eq!(to_16k(&vec![0.0; 44_100], 44_100).len(), 16_000);
    }

    #[test]
    fn silence_trimmed() {
        let mut s = vec![0.0005f32; 16_000];
        s.extend((0..8_000).map(|i| ((i as f32) * 0.3).sin() * 0.3));
        s.extend(vec![0.0005f32; 16_000]);
        let t = trim_silence(&s);
        // The speech, 200 ms before and 300 ms after (25 frames of 20 ms).
        assert!(t.len() >= 8_000 + 25 * 320 - 320 && t.len() <= 8_000 + 25 * 320 + 320, "{}", t.len());
        assert!(trim_silence(&vec![0.001f32; 32_000]).is_empty());
        assert!(trim_silence(&[]).is_empty());
    }


    #[test]
    fn made_up_syllables_at_the_end_dropped() {
        assert_eq!(drop_babble_tail("et lancer les tests avance higgun higgellig higg higg hig highs,"), "et lancer les tests avance");
        assert_eq!(drop_babble_tail("Bonjour, je voudrais ajouter un album."), "Bonjour, je voudrais ajouter un album.");
        // Two alike is speech, not babble.
        assert_eq!(drop_babble_tail("les tests testés"), "les tests testés");
        assert_eq!(drop_babble_tail(""), "");
    }

    #[test]
    fn replacements_whole_words_any_case() {
        let r = vec![
            VoiceReplacement { from: "cortex".into(), to: "CortX".into() },
            VoiceReplacement { from: "cloud code".into(), to: "Claude Code".into() },
        ];
        assert_eq!(apply_replacements("Ouvre Cortex, puis cortex.", &r), "Ouvre CortX, puis CortX.");
        assert_eq!(apply_replacements("le cortexe reste", &r), "le cortexe reste");
        assert_eq!(apply_replacements("lance Cloud Code ici", &r), "lance Claude Code ici");
        assert_eq!(apply_replacements("cortex cortex", &r), "CortX CortX");
    }

    /// One pass of a GGML model (`CORTX_VOICE_GGUF`) over a 16 kHz clip
    /// (`CORTX_VOICE_CLIP`), on the CPU: does it load, and what it writes.
    #[test]
    #[ignore]
    fn ggml_one_pass() {
        let path = std::env::var("CORTX_VOICE_GGUF").expect("CORTX_VOICE_GGUF");
        let clip = transcribe_rs::audio::read_wav_samples(std::path::Path::new(&std::env::var("CORTX_VOICE_CLIP").expect("CORTX_VOICE_CLIP"))).unwrap();
        let t = Instant::now();
        let model = transcribe_cpp::Model::load_with(&path, &transcribe_cpp::ModelOptions { backend: transcribe_cpp::Backend::Cpu, ..Default::default() }).unwrap();
        let caps = model.capabilities().unwrap();
        eprintln!("loaded {} in {:?}: streaming {}, timestamps {:?}, fr {}", model.variant(), t.elapsed(), caps.supports_streaming, caps.max_timestamp_kind, caps.languages.iter().any(|l| l == "fr"));
        let mut session = model.session().unwrap();
        let d = DictationSettings { language: "fr".into(), locale: "fr-FR".into(), vocabulary: vec![], replacements: vec![] };
        let t = Instant::now();
        let r = ggml_run(&mut session, &clip, &d).unwrap();
        eprintln!("{:?} for {:.1}s: {}", t.elapsed(), clip.len() as f32 / 16_000.0, r.text);
    }

    #[test]
    fn a_long_pause_ends_a_phrase() {
        // 20 ms levels: speech, then quiet.
        let mut levels = vec![0.05f32; 100];
        levels.extend(vec![0.001f32; 40]);
        assert_eq!(pass_cut(&levels, 0.004), None, "0.8 s of quiet: not a pause yet");
        levels.extend(vec![0.001f32; 20]);
        let cut = pass_cut(&levels, 0.004).unwrap();
        assert!((2.4..2.6).contains(&cut), "{cut}: in the middle of the pause");
        assert_eq!(pass_cut(&vec![0.001f32; 500], 0.004), None, "only quiet: nothing to write");
        // No pause in 50 s: cut anyway, where it is quietest near the end.
        let mut long = vec![0.05f32; 2500];
        long[2300] = 0.002;
        assert!((pass_cut(&long, 0.004).unwrap() - 46.0).abs() < 0.05);
    }

    fn read_wav(path: &str) -> (Vec<f32>, u32) {
        let wav = std::fs::read(path).unwrap();
        let rate = u32::from_le_bytes(wav[24..28].try_into().unwrap());
        (wav[44..].chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]]) as f32 / 32768.0).collect(), rate)
    }

    /// Plays a recording into `samples` in real time, as the microphone would.
    fn play(samples: &Mutex<Vec<f32>>, audio: &[f32], rate: u32) {
        for chunk in audio.chunks(rate as usize / 100) {
            samples.lock().unwrap().extend_from_slice(chunk);
            std::thread::sleep(Duration::from_millis(10));
        }
    }

    /// A realtime model (`CORTX_VOICE_REALTIME`: a Nemotron 3.5 ONNX folder
    /// or a `.gguf`) over a recording (`CORTX_VOICE_LIVE_WAV`) replayed as the
    /// microphone, through the realtime loop.
    #[test]
    #[ignore]
    fn realtime_stream() {
        let path = std::path::PathBuf::from(std::env::var("CORTX_VOICE_REALTIME").expect("CORTX_VOICE_REALTIME"));
        let (audio, rate) = read_wav(&std::env::var("CORTX_VOICE_LIVE_WAV").expect("CORTX_VOICE_LIVE_WAV"));
        let model = if path.is_dir() {
            ensure_ort(&std::env::temp_dir().join("cortx-voice-runtime")).unwrap();
            Model::Nemotron(Box::new(parakeet_rs::Nemotron::from_pretrained(&path, None).unwrap()))
        } else {
            let m = transcribe_cpp::Model::load_with(&path, &transcribe_cpp::ModelOptions { backend: transcribe_cpp::Backend::Cpu, ..Default::default() }).unwrap();
            Model::Ggml(Box::new(m.session().unwrap()))
        };
        let slot = Arc::new(Mutex::new(Some(Loaded { id: "rt".into(), processor: "cpu".into(), device: "CPU".into(), ram_mb: None, stream: None, words: true, model })));
        let (samples, shared) = (Arc::new(Mutex::new(Vec::new())), Arc::new(Shared::default()));
        let d = DictationSettings { language: "fr".into(), locale: "fr-FR".into(), vocabulary: vec![], replacements: vec![] };
        let t0 = Instant::now();
        let (sl, sa, sh) = (slot.clone(), samples.clone(), shared.clone());
        let handle = std::thread::spawn(move || {
            let shown = Mutex::new(0usize);
            realtime_blocking(
                |_e, t: LiveText| {
                    let mut l = shown.lock().unwrap();
                    if t.text.len() > *l + 60 {
                        eprintln!("{:5.1}s …{}", t0.elapsed().as_secs_f32(), t.text.chars().rev().take(70).collect::<Vec<_>>().into_iter().rev().collect::<String>());
                        *l = t.text.len();
                    }
                },
                &sl, &sa, rate, &sh, false, &Mutex::new(None), &d,
            )
        });
        play(&samples, &audio, rate);
        let spoken = t0.elapsed().as_secs_f32();
        shared.stop.store(true, Ordering::Relaxed);
        let text = handle.join().unwrap().expect("the realtime loop ran");
        eprintln!("{spoken:5.1}s microphone off; {:5.1}s TEXT: {text}", t0.elapsed().as_secs_f32());
        assert!(slot.lock().unwrap().is_some(), "the model is back in its slot");
    }

    /// Offline dictation with background passes: Parakeet
    /// (`CORTX_VOICE_TEST_MODELS`/parakeet) over a recording replayed as the
    /// microphone; each phrase written at its pause, the rest at the stop.
    #[test]
    #[ignore]
    fn offline_with_background_passes() {
        let base = std::path::PathBuf::from(std::env::var("CORTX_VOICE_TEST_MODELS").expect("CORTX_VOICE_TEST_MODELS"));
        let (audio, rate) = read_wav(&std::env::var("CORTX_VOICE_LIVE_WAV").expect("CORTX_VOICE_LIVE_WAV"));
        let catalog = cortx_core::voice::parse_catalog(cortx_core::voice::BUILTIN_CATALOG).unwrap();
        let model = catalog.models.iter().find(|m| m.id == "parakeet-v3").unwrap().clone();
        let req = LoadRequest { model, model_dir: base.join("parakeet"), runtime_dir: Some(std::env::temp_dir().join("cortx-voice-runtime")), processor: "cpu".into(), realtime: false };
        let (model, device) = load_model(&req).unwrap();
        let engine = Arc::new(Mutex::new(Some(Loaded { id: "parakeet-v3".into(), processor: "cpu".into(), device, ram_mb: None, stream: None, words: true, model })));
        let (samples, shared) = (Arc::new(Mutex::new(Vec::new())), Arc::new(Shared::default()));
        let d = DictationSettings { language: "fr".into(), locale: "fr-FR".into(), vocabulary: vec![], replacements: vec![] };
        let t0 = Instant::now();
        let segments = Arc::new(Mutex::new(Vec::<String>::new()));
        let sg = segments.clone();
        let emit = move |_e: &'static str, t: LiveText| {
            eprintln!("{:5.1}s PHRASE {}: {}", t0.elapsed().as_secs_f32(), t.gen, t.text);
            sg.lock().unwrap().push(t.text);
        };
        let rt = tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap();
        let passes = rt.spawn(background_passes(emit, engine.clone(), samples.clone(), rate, shared.clone(), Arc::new(Mutex::new(None)), d.clone()));
        play(&samples, &audio, rate);
        shared.stop.store(true, Ordering::Relaxed);
        rt.block_on(passes).unwrap();
        let start = shared.committed.load(Ordering::Relaxed);
        let rest = to_16k(&samples.lock().unwrap()[start..], rate);
        let last = transcribe_long(&engine, &rest, &d).unwrap();
        eprintln!("{:5.1}s END: {last}", t0.elapsed().as_secs_f32());
        assert!(!segments.lock().unwrap().is_empty(), "phrases written at their pauses");
    }

    /// The catalog's models, as CortX runs them, over the recordings of
    /// `tools/voice-bench` (`CORTX_VOICE_BENCH`: its data folder, with the
    /// models it downloaded): what each writes goes to `cortx/<model>-<mode>.json`
    /// there, for `tools/voice-bench/as_cortx.py` to compare with the bench.
    /// `CORTX_VOICE_ONLY`: some models only; `CORTX_VOICE_PACE`: how many times
    /// faster than speech the realtime ones are fed (1);
    /// `CORTX_VOICE_PROCESSOR`: `cpu`.
    #[test]
    #[ignore]
    fn as_the_bench() {
        let base = PathBuf::from(std::env::var("CORTX_VOICE_BENCH").expect("CORTX_VOICE_BENCH"));
        let only = std::env::var("CORTX_VOICE_ONLY").unwrap_or_default();
        let pace: usize = std::env::var("CORTX_VOICE_PACE").ok().and_then(|p| p.parse().ok()).unwrap_or(1);
        let processor = std::env::var("CORTX_VOICE_PROCESSOR").unwrap_or_else(|_| "auto".into());
        let results: serde_json::Value = serde_json::from_slice(&std::fs::read(base.join("results.json")).unwrap()).unwrap();
        let words: Vec<String> = serde_json::from_value(results["vocabulary"].clone()).unwrap();
        let phrases: Vec<serde_json::Value> = serde_json::from_str(include_str!("../../../tools/voice-bench/phrases.json")).unwrap();
        let out = base.join("cortx");
        std::fs::create_dir_all(&out).unwrap();
        for model in voice::parse_catalog(voice::BUILTIN_CATALOG).unwrap().models {
            if !only.is_empty() && !only.split(' ').any(|id| id == model.id) {
                continue;
            }
            let file = Path::new(&model.files[0].path).file_name().unwrap();
            let there = std::fs::read_dir(base.join("models")).unwrap().flatten().flat_map(|d| [d.path(), d.path().join("gguf")]).find(|d| d.join(file).is_file());
            let Some(model_dir) = there.or_else(|| Some(voice::files_dir(&voice::voice_root(), &model)).filter(|d| d.join(file).is_file())) else {
                eprintln!("{}: not downloaded", model.id);
                continue;
            };
            let runtime_dir = voice::engine_component(&model.engine).map(|c| voice::runtime_dir(&voice::voice_root(), c));
            for realtime in [false, true] {
                if !voice::model_serves(&model, realtime) {
                    continue;
                }
                let begun = Instant::now();
                let req = LoadRequest { model: model.clone(), model_dir: model_dir.clone(), runtime_dir: runtime_dir.clone(), processor: processor.clone(), realtime };
                let loaded = match load_model(&req) {
                    Ok((m, device)) => Loaded { id: model.id.clone(), processor: processor.clone(), device, ram_mb: None, stream: model.stream, words: voice::takes_words(&model), model: m },
                    Err(e) => {
                        eprintln!("{} {realtime}: DOES NOT LOAD: {e}", model.id);
                        continue;
                    }
                };
                let (device, load_s) = (loaded.device.clone(), begun.elapsed().as_secs_f32());
                let ram = match &loaded.model {
                    Model::AudioCpp(s) => process_memory_mb(Some(s.pid())),
                    _ => process_memory_mb(None),
                };
                let slot = Mutex::new(Some(loaded));
                let (mut said, mut heard_s, mut took_s) = (serde_json::Map::new(), 0.0, 0.0);
                for p in &phrases {
                    let (id, lang) = (p["id"].as_str().unwrap(), p["lang"].as_str().unwrap());
                    let wav = base.join("recordings").join(format!("{id}.wav"));
                    if !wav.is_file() || !model.languages.iter().any(|l| l == lang || l == "multilingual") {
                        continue;
                    }
                    let (audio, rate) = read_wav(wav.to_str().unwrap());
                    let d = DictationSettings { language: lang.into(), locale: format!("{lang}-{}", if lang == "fr" { "FR" } else { "US" }), vocabulary: words.clone(), replacements: vec![] };
                    let t = Instant::now();
                    let text = if realtime {
                        let (samples, shared) = (Mutex::new(Vec::new()), Shared::default());
                        std::thread::scope(|s| {
                            let hears = s.spawn(|| realtime_blocking(|_, _: LiveText| {}, &slot, &samples, rate, &shared, false, &Mutex::new(None), &d));
                            for tenth in audio.chunks(rate as usize / 10) {
                                samples.lock().unwrap().extend_from_slice(tenth);
                                std::thread::sleep(Duration::from_millis(100 / pace as u64));
                            }
                            shared.stop.store(true, Ordering::Relaxed);
                            hears.join().unwrap().ok_or_else(|| "the stream failed".to_string())
                        })
                    } else {
                        transcribe_long(&slot, &audio, &d)
                    };
                    heard_s += audio.len() as f32 / rate as f32;
                    took_s += t.elapsed().as_secs_f32();
                    said.insert(id.into(), match text {
                        Ok(t) => t.into(),
                        Err(e) => {
                            eprintln!("{} {id}: {e}", model.id);
                            serde_json::Value::Null
                        }
                    });
                }
                let mode = if realtime { "realtime" } else { "offline" };
                eprintln!("{} {mode} on {device}: loaded in {load_s:.1}s, {:.1}x real time, {ram:?} MB", model.id, heard_s / took_s);
                std::fs::write(out.join(format!("{}-{mode}.json", model.id)), serde_json::json!({ "bench": model.bench, "text": said }).to_string()).unwrap();
            }
        }
    }

    /// End to end, over the network (`cargo test --lib voice_local -- --ignored`):
    /// ONNX Runtime out of its NuGet package by range requests, then Parakeet
    /// from `CORTX_VOICE_TEST_MODELS` (a folder holding parakeet/ and fr16.wav).
    #[test]
    #[ignore]
    fn end_to_end_parakeet() {
        let base = std::path::PathBuf::from(std::env::var("CORTX_VOICE_TEST_MODELS").expect("CORTX_VOICE_TEST_MODELS"));
        let catalog = cortx_core::voice::parse_catalog(cortx_core::voice::BUILTIN_CATALOG).unwrap();
        let rt = tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap();
        let client = crate::voice_download::client().unwrap();
        let runtime = std::env::temp_dir().join("cortx-voice-runtime");
        let (_, files) = cortx_core::voice::component_for(&catalog.components, "parakeet", "linux-x86_64").unwrap();
        let cancel = AtomicBool::new(false);
        for f in files {
            let t = Instant::now();
            rt.block_on(crate::voice_download::fetch(&client, f, &runtime, &cancel, &mut |_| {})).unwrap();
            eprintln!("{} in {:?}", f.path, t.elapsed());
        }
        // DirectML.dll's checksum, for the catalog.
        let (_, win) = cortx_core::voice::component_for(&catalog.components, "parakeet", "windows-x86_64").unwrap();
        let dml = win.iter().find(|f| f.path == "DirectML.dll").unwrap();
        let out = std::env::temp_dir().join("cortx-voice-dml");
        rt.block_on(crate::voice_download::fetch(&client, dml, &out, &cancel, &mut |_| {})).unwrap();
        let bytes = std::fs::read(out.join("DirectML.dll")).unwrap();
        eprintln!("DirectML.dll size {} sha256 {}", bytes.len(), sha2::Sha256::digest(&bytes).iter().map(|b| format!("{b:02x}")).collect::<String>());

        let model = catalog.models.iter().find(|m| m.id == "parakeet-v3").unwrap().clone();
        let req = LoadRequest { model, model_dir: base.join("parakeet"), runtime_dir: Some(runtime), processor: "auto".into(), realtime: false };
        let (mut model, device) = load_model(&req).unwrap();
        eprintln!("loaded on {device}");
        let samples = transcribe_rs::audio::read_wav_samples(&base.join("fr16.wav")).unwrap();
        let speech = trim_silence(&samples);
        let Model::Parakeet(m) = &mut model else { panic!() };
        let text = m.transcribe(speech, &transcribe_rs::TranscribeOptions::default()).unwrap().text;
        eprintln!("text: {text}");
        assert!(text.to_lowercase().contains("bonjour"));

        // Whisper, through the same loader.
        let model = catalog.models.iter().find(|m| m.id == "whisper-base").unwrap().clone();
        let req = LoadRequest { model, model_dir: base.join("whisper"), runtime_dir: None, processor: "auto".into(), realtime: false };
        let (mut model, device) = load_model(&req).unwrap();
        let Model::Ggml(w) = &mut model else { panic!() };
        let d = DictationSettings { language: "fr".into(), locale: "fr-FR".into(), vocabulary: vec!["CortX".into(), "Claude".into()], replacements: vec![] };
        let text = ggml_run(w, speech, &d).unwrap().text;
        eprintln!("whisper on {device}: {text}");
        assert!(text.to_lowercase().contains("bonjour"));
    }
}
