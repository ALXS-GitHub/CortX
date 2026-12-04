//! Local dictation (Settings > Agents > Voice, the **Local** mode): speech to
//! text on this machine, with a model you downloaded — no service, no limit.
//!
//! - **Models**: the catalog and the disk are `cortx_core::voice`'s; here
//!   they are downloaded (`voice_download.rs`), loaded and run. Parakeet runs
//!   on ONNX Runtime, which is not in the app: it is downloaded like a model
//!   (a component, ~20 MB) and loaded at run time (`ort`'s `load-dynamic`).
//!   Whisper runs on whisper.cpp, built into the app.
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
    engine: Arc<Mutex<Option<Loaded>>>,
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
    model: Model,
}

enum Model {
    Parakeet(Box<transcribe_rs::onnx::parakeet::ParakeetModel>),
    Whisper(Box<transcribe_rs::whisper_cpp::WhisperEngine>),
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
    description: String,
    languages: Vec<String>,
    quantization: Option<String>,
    ram_mb: Option<u64>,
    wer: Option<f32>,
    speed: Option<f32>,
    recommended: bool,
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
    if cfg!(target_os = "macos") {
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
            let dir = voice::model_dir(&root, &m.id);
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
            } else {
                None
            };
            ModelView {
                id: m.id.clone(),
                name: m.name.clone(),
                engine: m.engine.clone(),
                description: m.description.clone(),
                languages: m.languages.clone(),
                quantization: m.quantization.clone(),
                ram_mb: m.ram_mb,
                wer: m.wer,
                speed: m.speed,
                recommended: m.recommended,
                source: *source,
                supported: unsupported_reason.is_none(),
                unsupported_reason,
                installed: voice::files_present(&dir, &m.files),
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
            let dir = voice::model_dir(&root, &model.id);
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

async fn download_files(app: &AppHandle, client: &reqwest::Client, id: &str, stage: &'static str, files: &[voice::VoiceFile], dir: &Path, cancel: &AtomicBool) -> Result<(), String> {
    let total = voice::download_size(files);
    let mut before = 0u64;
    for f in files {
        let dest = dir.join(&f.path);
        if dest.is_file() && f.size.is_none_or(|s| std::fs::metadata(&dest).map(|m| m.len() == s).unwrap_or(false)) {
            before += f.size.unwrap_or(0);
            continue;
        }
        let mut last = Instant::now() - Duration::from_secs(1);
        let base = before;
        let mut on = |n: u64| {
            if last.elapsed() >= Duration::from_millis(150) {
                last = Instant::now();
                let _ = app.emit("voice-local-download", DownloadEvent { id: id.to_string(), stage, done: base + n, total, state: "running", error: None });
            }
        };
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
pub fn voice_local_remove(app: AppHandle, voice_state: State<'_, VoiceLocal>, id: String) -> Result<(), String> {
    {
        let mut engine = voice_state.engine.lock().unwrap();
        if engine.as_ref().is_some_and(|l| l.id == id) {
            *engine = None;
            let _ = app.emit("voice-local-model", ());
        }
    }
    voice::remove_model_files(&voice::voice_root(), &id).map(|_| ()).map_err(|e| e.to_string())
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
fn ensure_ort(runtime_dir: &Path) -> Result<(), String> {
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

fn process_memory_mb() -> Option<u64> {
    let pid = sysinfo::get_current_pid().ok()?;
    let mut sys = sysinfo::System::new();
    sys.refresh_processes(sysinfo::ProcessesToUpdate::Some(&[pid]), true);
    sys.process(pid).map(|p| p.memory() / 1_048_576)
}

struct LoadRequest {
    model: VoiceModel,
    model_dir: PathBuf,
    runtime_dir: Option<PathBuf>,
    processor: String,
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
        "whisper" => {
            // Built with Vulkan (Windows): its loader must be there before
            // whisper.cpp's first call, which wakes every backend it has.
            #[cfg(all(windows, feature = "voice-vulkan"))]
            {
                let system = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into());
                if !Path::new(&system).join("System32").join("vulkan-1.dll").is_file() {
                    return Err("Whisper needs Vulkan's runtime (vulkan-1.dll, installed with the graphics driver). Update the graphics driver, or use Parakeet.".into());
                }
            }
            let file = req.model.files.iter().find(|f| f.path.ends_with(".bin")).or(req.model.files.first()).ok_or("No model file.")?;
            let path = req.model_dir.join(&file.path);
            let devices = if req.processor == "cpu" { Vec::new() } else { transcribe_rs::whisper_cpp::gpu::list_gpu_devices() };
            if req.processor == "gpu" && devices.is_empty() {
                return Err("No GPU for Whisper here.".into());
            }
            let gpu = !devices.is_empty();
            let params = |use_gpu| transcribe_rs::whisper_cpp::WhisperLoadParams { use_gpu, ..Default::default() };
            match transcribe_rs::whisper_cpp::WhisperEngine::load_with_params(&path, params(gpu)) {
                Ok(m) => {
                    let device = if gpu {
                        format!("GPU ({}{})", devices[0].name, gpu_whisper_backend().map(|b| format!(", {b}")).unwrap_or_default())
                    } else {
                        "CPU".into()
                    };
                    Ok((Model::Whisper(Box::new(m)), device))
                }
                Err(e) if gpu && req.processor == "auto" => {
                    log::warn!("voice: GPU load failed ({e}), on the CPU");
                    transcribe_rs::whisper_cpp::WhisperEngine::load_with_params(&path, params(false))
                        .map(|m| (Model::Whisper(Box::new(m)), "CPU".into()))
                        .map_err(|e| e.to_string())
                }
                Err(e) => Err(e.to_string()),
            }
        }
        other => Err(format!("CortX does not run '{other}' models.")),
    }
}

/// The model the settings choose, ready to load (or why not).
fn load_request(app_dir: &Path, settings: &cortx_core::models::AppSettings) -> Result<LoadRequest, String> {
    let id = settings.terminal.voice_local_model.clone().filter(|s| !s.is_empty()).ok_or("Choose a model in Settings > Agents > Voice.")?;
    let (models, components, _) = catalog(app_dir);
    let model = models.into_iter().map(|(m, _)| m).find(|m| m.id == id).ok_or_else(|| format!("The model '{id}' is not in the catalog any more."))?;
    let root = voice::voice_root();
    let model_dir = voice::model_dir(&root, &model.id);
    if !voice::files_present(&model_dir, &model.files) {
        return Err(format!("{} is not downloaded (Settings > Agents > Voice).", model.name));
    }
    let runtime_dir = voice::component_for(&components, &model.engine, &voice::current_platform()).map(|(c, _)| voice::runtime_dir(&root, &c.id));
    Ok(LoadRequest {
        model,
        model_dir,
        runtime_dir,
        processor: settings.terminal.voice_local_processor.clone().unwrap_or_else(|| "auto".into()),
    })
}

/// Have the chosen model in memory (loading it if it is not, or if the
/// processor setting changed).
async fn ensure_loaded(app: &AppHandle, vs: &VoiceLocal, req: LoadRequest) -> Result<(), String> {
    let _one = vs.loading.lock().await;
    {
        let engine = vs.engine.lock().unwrap();
        if engine.as_ref().is_some_and(|l| l.id == req.model.id && l.processor == req.processor) {
            return Ok(());
        }
    }
    *vs.engine.lock().unwrap() = None;
    let engine = vs.engine.clone();
    let id = req.model.id.clone();
    let processor = req.processor.clone();
    let (model, device, ram_mb) = tauri::async_runtime::spawn_blocking(move || {
        let before = process_memory_mb();
        let (model, device) = load_model(&req)?;
        let after = process_memory_mb();
        Ok::<_, String>((model, device, before.zip(after).map(|(b, a)| a.saturating_sub(b))))
    })
    .await
    .map_err(|e| e.to_string())??;
    *engine.lock().unwrap() = Some(Loaded { id, processor, device, ram_mb, model });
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
    loaded: Option<LoadedView>,
    recording: bool,
}

#[tauri::command]
pub fn voice_local_status(voice_state: State<'_, VoiceLocal>) -> StatusView {
    let engine = voice_state.engine.lock().unwrap();
    StatusView {
        loaded: engine.as_ref().map(|l| LoadedView { id: l.id.clone(), device: l.device.clone(), ram_mb: l.ram_mb }),
        recording: voice_state.recorder.lock().unwrap().is_some(),
    }
}

/// Load the chosen model now (Settings: "Load"), rather than at the first dictation.
#[tauri::command]
pub async fn voice_local_load(app: AppHandle, state: State<'_, AppState>, voice_state: State<'_, VoiceLocal>) -> Result<(), String> {
    let req = load_request(state.storage.app_dir(), &state.storage.get_settings())?;
    ensure_loaded(&app, &voice_state, req).await
}

#[tauri::command]
pub fn voice_local_unload(app: AppHandle, voice_state: State<'_, VoiceLocal>) {
    *voice_state.engine.lock().unwrap() = None;
    let _ = app.emit("voice-local-model", ());
}

/// Every half minute: the model leaves memory after the idle time the settings allow.
pub fn spawn_idle_unloader(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(30)).await;
            let (Some(vs), Some(state)) = (app.try_state::<VoiceLocal>(), app.try_state::<AppState>()) else { continue };
            let minutes = state.storage.get_settings().terminal.voice_local_unload_minutes.unwrap_or(10);
            if minutes == 0 || vs.recorder.lock().unwrap().is_some() {
                continue;
            }
            let idle = vs.last_used.lock().unwrap().is_some_and(|t| t.elapsed() >= Duration::from_secs(minutes as u64 * 60));
            if idle && vs.loading.try_lock().is_ok() {
                let mut engine = vs.engine.lock().unwrap();
                if engine.is_some() {
                    *engine = None;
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
    /// Live transcription: where the phrase being heard starts (an index in
    /// `samples`; what is before it is written already), its stop flag, its task.
    committed: Arc<Mutex<usize>>,
    live_stop: Arc<AtomicBool>,
    live: Option<tauri::async_runtime::JoinHandle<()>>,
}

/// At most this much audio is kept (10 min at 48 kHz): past it, the rest is dropped.
const MAX_SAMPLES: usize = 48_000 * 600;

fn start_recorder(app: AppHandle) -> Result<Recorder, String> {
    let (stop_tx, stop_rx) = mpsc::channel::<()>();
    let (ready_tx, ready_rx) = mpsc::channel::<Result<u32, String>>();
    let samples = Arc::new(Mutex::new(Vec::with_capacity(48_000 * 30)));
    let sink = samples.clone();
    // cpal's stream must stay on the thread that made it.
    let thread = std::thread::spawn(move || {
        use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
        let build = || -> Result<(cpal::Stream, u32), String> {
            let host = cpal::default_host();
            let device = host.default_input_device().ok_or("No microphone found.")?;
            let config = device.default_input_config().map_err(|e| format!("Microphone: {e}"))?;
            let rate = config.sample_rate().0;
            let channels = config.channels() as usize;
            let mut last_level = Instant::now();
            let app = app.clone();
            let mut push = move |mono: &mut dyn Iterator<Item = f32>| {
                let mut buf = sink.lock().unwrap();
                let start = buf.len();
                buf.extend(mono.take(MAX_SAMPLES.saturating_sub(start)));
                if last_level.elapsed() >= Duration::from_millis(60) && buf.len() > start {
                    last_level = Instant::now();
                    let chunk = &buf[start..];
                    let rms = (chunk.iter().map(|s| s * s).sum::<f32>() / chunk.len() as f32).sqrt();
                    let _ = app.emit("voice-local-level", rms);
                }
            };
            let err = |e| log::warn!("voice: microphone stream error: {e}");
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
        committed: Arc::new(Mutex::new(0)),
        live_stop: Arc::new(AtomicBool::new(false)),
        live: None,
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
    vocabulary: Vec<String>,
    replacements: Vec<cortx_core::models::VoiceReplacement>,
}

fn dictation_settings(settings: &cortx_core::models::AppSettings) -> DictationSettings {
    let language = settings.terminal.voice_language.clone().unwrap_or_else(|| "fr-FR".into());
    let replacements = settings.terminal.voice_local_replacements.clone().unwrap_or_default();
    DictationSettings {
        language: language.split(['-', '_']).next().unwrap_or("fr").to_lowercase(),
        vocabulary: replacements.iter().map(|r| r.to.trim().to_string()).filter(|s| !s.is_empty()).collect(),
        replacements,
    }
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
    let result = match &mut loaded.model {
        Model::Parakeet(m) => m.transcribe(speech, &transcribe_rs::TranscribeOptions::default()),
        Model::Whisper(m) => m.transcribe_with(
            speech,
            &transcribe_rs::whisper_cpp::WhisperInferenceParams {
                language: Some(d.language.clone()),
                initial_prompt: (!d.vocabulary.is_empty()).then(|| d.vocabulary.join(", ")),
                ..Default::default()
            },
        ),
    };
    let text = result.map(|r| r.text.trim().to_string()).map_err(|e| e.to_string())?;
    Ok(apply_replacements(&drop_babble_tail(&text), &d.replacements))
}

/// How long a quiet stretch after speech ends a phrase.
const PAUSE_MS: usize = 700;
/// A phrase is written out at the latest after this long, pause or not.
const MAX_PHRASE_SAMPLES: usize = 16_000 * 25;
/// How often the phrase being heard is written out again.
const LIVE_EVERY: Duration = Duration::from_millis(600);

/// Where the first phrase in `audio16` ends, when a pause followed it: the
/// 16 kHz index just after its last spoken frame (with a little margin). The
/// pause may be anywhere: the next phrase can have started meanwhile.
pub(crate) fn pause_point(audio16: &[f32]) -> Option<usize> {
    const FRAME: usize = 320; // 20 ms
    if audio16.len() < FRAME * 10 {
        return None;
    }
    let energies: Vec<f32> = audio16.chunks(FRAME).map(|c| (c.iter().map(|s| s * s).sum::<f32>() / c.len() as f32).sqrt()).collect();
    let mut sorted = energies.clone();
    sorted.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let floor = sorted[sorted.len() / 5];
    let peak = *sorted.last().unwrap();
    let threshold = (floor * 3.0).max(peak * 0.08).max(0.004);
    let first = energies.iter().position(|&e| e > threshold)?;
    let mut quiet = 0;
    for (i, &e) in energies.iter().enumerate().skip(first) {
        if e > threshold {
            quiet = 0;
            continue;
        }
        quiet += 1;
        if quiet * 20 >= PAUSE_MS {
            let last_spoken = i + 1 - quiet;
            return Some(((last_spoken + 10) * FRAME).min(audio16.len()));
        }
    }
    None
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct LiveText {
    text: String,
}

/// While the microphone is on: the phrase being heard is written out again
/// every `LIVE_EVERY` (`voice-local-partial`, replaced as it changes), and
/// once you pause it is final (`voice-local-final`) and the next one starts.
/// Parakeet and Whisper are not streaming models: this is how they write as
/// you speak — the phrase stays short, so each pass is quick.
#[allow(clippy::too_many_arguments)]
async fn live_transcription(
    emit: impl Fn(&'static str, String) + Send,
    engine: Arc<Mutex<Option<Loaded>>>,
    samples: Arc<Mutex<Vec<f32>>>,
    rate: u32,
    committed: Arc<Mutex<usize>>,
    stop: Arc<AtomicBool>,
    last_used: Arc<Mutex<Option<Instant>>>,
    d: DictationSettings,
) {
    let mut shown = String::new();
    loop {
        tokio::time::sleep(LIVE_EVERY).await;
        if stop.load(Ordering::Relaxed) {
            break;
        }
        let start = *committed.lock().unwrap();
        let phrase: Vec<f32> = samples.lock().unwrap().get(start..).map(<[f32]>::to_vec).unwrap_or_default();
        let audio = to_16k(&phrase, rate);
        if audio.len() < 8_000 {
            continue;
        }
        if trim_silence(&audio).is_empty() {
            // Only quiet so far: let it go, keeping half a second.
            if audio.len() > 16_000 * 5 {
                *committed.lock().unwrap() = start + phrase.len().saturating_sub(rate as usize / 2);
            }
            continue;
        }
        let cut = pause_point(&audio).or_else(|| (audio.len() > MAX_PHRASE_SAMPLES).then_some(audio.len()));
        // The phrase still being said: without its last quarter of a second,
        // the word being spoken — cut in the middle, a model makes up words
        // for it; it shows at the next pass.
        let part = cut.map_or_else(|| audio[..audio.len().saturating_sub(4_000)].to_vec(), |c| audio[..c].to_vec());
        let (eng, d2) = (engine.clone(), d.clone());
        let Ok(Ok(text)) = tauri::async_runtime::spawn_blocking(move || transcribe_blocking(&eng, &part, &d2)).await else { continue };
        *last_used.lock().unwrap() = Some(Instant::now());
        match cut {
            Some(c) => {
                // The phrase is over: written for good, the next starts after it.
                *committed.lock().unwrap() = start + (c as u64 * rate as u64 / 16_000) as usize;
                if !text.is_empty() {
                    emit("voice-local-final", text);
                }
                if !shown.is_empty() {
                    shown.clear();
                    emit("voice-local-partial", String::new());
                }
            }
            None if stop.load(Ordering::Relaxed) => break,
            None => {
                if text != shown {
                    shown = text.clone();
                    emit("voice-local-partial", text);
                }
            }
        }
    }
}

/// Start listening (the composer's microphone). The chosen model is loaded
/// meanwhile, then what you say is written out as you speak.
#[tauri::command]
pub fn voice_local_start(app: AppHandle, state: State<'_, AppState>, voice_state: State<'_, VoiceLocal>) -> Result<(), String> {
    let settings = state.storage.get_settings();
    let req = load_request(state.storage.app_dir(), &settings)?;
    let d = dictation_settings(&settings);
    // Off: the text comes once, when you stop (to compare).
    let live = settings.terminal.voice_local_live.unwrap_or(true);
    let mut recorder = voice_state.recorder.lock().unwrap();
    if recorder.is_some() {
        return Ok(());
    }
    let mut rec = start_recorder(app.clone())?;
    let (samples, rate, committed, stop) = (rec.samples.clone(), rec.rate, rec.committed.clone(), rec.live_stop.clone());
    let (engine, last_used) = (voice_state.engine.clone(), voice_state.last_used.clone());
    let app2 = app.clone();
    rec.live = Some(tauri::async_runtime::spawn(async move {
        let Some(vs) = app2.try_state::<VoiceLocal>() else { return };
        if let Err(e) = ensure_loaded(&app2, &vs, req).await {
            let _ = app2.emit("voice-local-error", e);
            return;
        }
        if live {
            let app3 = app2.clone();
            let emit = move |event: &'static str, text: String| {
                let _ = app3.emit(event, LiveText { text });
            };
            live_transcription(emit, engine, samples, rate, committed, stop, last_used, d).await;
        }
    }));
    *recorder = Some(rec);
    Ok(())
}

/// Stop listening; give back what was not written yet (the last phrase).
#[tauri::command]
pub async fn voice_local_stop(app: AppHandle, state: State<'_, AppState>, voice_state: State<'_, VoiceLocal>) -> Result<String, String> {
    let mut recorder = voice_state.recorder.lock().unwrap().take().ok_or("Not listening.")?;
    let _ = recorder.stop.send(());
    let _ = recorder.thread.join();
    recorder.live_stop.store(true, Ordering::Relaxed);
    // A phrase being written out finishes first: what it wrote is not written twice.
    if let Some(live) = recorder.live.take() {
        let _ = live.await;
    }
    let start = *recorder.committed.lock().unwrap();
    let rest: Vec<f32> = recorder.samples.lock().unwrap().get(start..).map(<[f32]>::to_vec).unwrap_or_default();
    let rate = recorder.rate;
    let settings = state.storage.get_settings();
    let req = load_request(state.storage.app_dir(), &settings)?;
    ensure_loaded(&app, &voice_state, req).await?;
    let d = dictation_settings(&settings);
    let engine = voice_state.engine.clone();
    let text = tauri::async_runtime::spawn_blocking(move || transcribe_blocking(&engine, &to_16k(&rest, rate), &d))
        .await
        .map_err(|e| e.to_string())??;
    *voice_state.last_used.lock().unwrap() = Some(Instant::now());
    let _ = app.emit("voice-local-partial", LiveText { text: String::new() });
    Ok(text)
}

/// Stop listening and drop what was heard.
#[tauri::command]
pub fn voice_local_cancel(voice_state: State<'_, VoiceLocal>) {
    if let Some(recorder) = voice_state.recorder.lock().unwrap().take() {
        recorder.live_stop.store(true, Ordering::Relaxed);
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
    fn a_pause_ends_the_phrase() {
        let speech: Vec<f32> = (0..16_000).map(|i| ((i as f32) * 0.3).sin() * 0.3).collect();
        // Speech, then 0.4 s of quiet: not a pause yet.
        let mut a = speech.clone();
        a.extend(vec![0.0005f32; 6_400]);
        assert_eq!(pause_point(&a), None);
        // Then 1 s of quiet: the phrase ends 200 ms after the speech.
        let mut b = speech.clone();
        b.extend(vec![0.0005f32; 16_000]);
        let p = pause_point(&b).unwrap();
        assert!((16_000..=16_000 + 11 * 320).contains(&p), "{p}");
        assert_eq!(pause_point(&vec![0.0005f32; 32_000]), None);
        // The pause found even once the next phrase has begun.
        let mut c = speech.clone();
        c.extend(vec![0.0005f32; 16_000]);
        c.extend(speech.iter().copied());
        let q = pause_point(&c).unwrap();
        assert!((16_000..=16_000 + 11 * 320).contains(&q), "{q}");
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

    /// Live transcription with the real model, the audio fed at real speed:
    /// a phrase, a pause, the phrase again (`CORTX_VOICE_TEST_MODELS` as below,
    /// ONNX Runtime from the end-to-end test).
    #[test]
    #[ignore]
    fn live_parakeet() {
        let base = std::path::PathBuf::from(std::env::var("CORTX_VOICE_TEST_MODELS").expect("CORTX_VOICE_TEST_MODELS"));
        let catalog = cortx_core::voice::parse_catalog(cortx_core::voice::BUILTIN_CATALOG).unwrap();
        let model = catalog.models.iter().find(|m| m.id == "parakeet-v3").unwrap().clone();
        let req = LoadRequest { model, model_dir: base.join("parakeet"), runtime_dir: Some(std::env::temp_dir().join("cortx-voice-runtime")), processor: "cpu".into() };
        let (model, device) = load_model(&req).unwrap();
        let engine = Arc::new(Mutex::new(Some(Loaded { id: "parakeet-v3".into(), processor: "cpu".into(), device, ram_mb: None, model })));
        let phrase = transcribe_rs::audio::read_wav_samples(&base.join("fr16.wav")).unwrap();
        let mut audio = phrase.clone();
        audio.extend(vec![0.0f32; 16_000 * 6 / 5]);
        audio.extend(phrase.iter().copied());
        let samples = Arc::new(Mutex::new(Vec::new()));
        let committed = Arc::new(Mutex::new(0usize));
        let stop = Arc::new(AtomicBool::new(false));
        let events: Arc<Mutex<Vec<(f32, &'static str, String)>>> = Arc::new(Mutex::new(Vec::new()));
        let t0 = Instant::now();
        let ev = events.clone();
        let emit = move |e: &'static str, text: String| ev.lock().unwrap().push((t0.elapsed().as_secs_f32(), e, text));
        let d = DictationSettings { language: "fr".into(), vocabulary: vec![], replacements: vec![] };
        let rt = tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap();
        let live = rt.spawn(live_transcription(emit, engine.clone(), samples.clone(), 16_000, committed.clone(), stop.clone(), Arc::new(Mutex::new(None)), d.clone()));
        // The microphone: 100 ms at a time, in real time.
        for chunk in audio.chunks(1_600) {
            samples.lock().unwrap().extend_from_slice(chunk);
            std::thread::sleep(Duration::from_millis(100));
        }
        let spoken = t0.elapsed().as_secs_f32();
        stop.store(true, Ordering::Relaxed);
        rt.block_on(live).unwrap();
        let rest: Vec<f32> = samples.lock().unwrap()[*committed.lock().unwrap()..].to_vec();
        let last = transcribe_blocking(&engine, &rest, &d).unwrap();
        let done = t0.elapsed().as_secs_f32();
        for (t, e, text) in events.lock().unwrap().iter() {
            eprintln!("{t:5.1}s {e:<20} {text}");
        }
        eprintln!("{spoken:5.1}s microphone off; {done:5.1}s last phrase: {last}");
        let ev = events.lock().unwrap();
        assert!(ev.iter().any(|(_, e, t)| *e == "voice-local-final" && t.to_lowercase().contains("bonjour")), "the first phrase is final at the pause");
        assert!(ev.iter().any(|(_, e, t)| *e == "voice-local-partial" && !t.is_empty()), "partial text while speaking");
        assert!(last.to_lowercase().contains("bonjour"));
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
        let req = LoadRequest { model, model_dir: base.join("parakeet"), runtime_dir: Some(runtime), processor: "auto".into() };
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
        let req = LoadRequest { model, model_dir: base.join("whisper"), runtime_dir: None, processor: "auto".into() };
        let (mut model, device) = load_model(&req).unwrap();
        let Model::Whisper(w) = &mut model else { panic!() };
        let params = transcribe_rs::whisper_cpp::WhisperInferenceParams { language: Some("fr".into()), initial_prompt: Some("CortX, Claude".into()), ..Default::default() };
        let text = w.transcribe_with(speech, &params).unwrap().text;
        eprintln!("whisper on {device}: {text}");
        assert!(text.to_lowercase().contains("bonjour"));
    }
}
