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
    /// A GGML model on transcribe.cpp: Whisper (`.bin`), Voxtral, Nemotron Unified (`.gguf`).
    Ggml(Box<transcribe_cpp::Session>),
    /// A realtime (streaming) model: fed the audio as it comes (`realtime_transcription`).
    Nemotron(Box<parakeet_rs::Nemotron>),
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
                realtime: voice::model_realtime(m),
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
    /// Where the text being dictated at the caret starts (an index in
    /// `samples`): turning the microphone off writes it all out again, from
    /// there, in one pass; moving the caret starts a new one (`voice_local_mark`).
    segment: usize,
    /// Set by `voice_local_mark`: live text starts its text over from there.
    marked: Arc<AtomicBool>,
    live_stop: Arc<AtomicBool>,
    /// Live text's task: the text once the microphone is off — a realtime
    /// model's, or what live text wrote word by word (`None`: live text off,
    /// written out by the stop).
    live: Option<tauri::async_runtime::JoinHandle<Option<String>>>,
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
        segment: 0,
        marked: Arc::new(AtomicBool::new(false)),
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
    /// The language with its region (`fr-FR`), as Nemotron takes it.
    locale: String,
    vocabulary: Vec<String>,
    replacements: Vec<cortx_core::models::VoiceReplacement>,
}

fn dictation_settings(settings: &cortx_core::models::AppSettings) -> DictationSettings {
    let language = settings.terminal.voice_language.clone().unwrap_or_else(|| "fr-FR".into());
    let replacements = settings.terminal.voice_local_replacements.clone().unwrap_or_default();
    DictationSettings {
        locale: language.replace('_', "-"),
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
        Model::Nemotron(m) => {
            let text = nemotron_whole(m, speech, &d.locale)?;
            return Ok(apply_replacements(&text, &d.replacements));
        }
        Model::Ggml(session) => {
            let text = ggml_run(session, speech, d)?.text;
            return Ok(apply_replacements(text.trim(), &d.replacements));
        }
        Model::Parakeet(m) => m.transcribe(speech, &transcribe_rs::TranscribeOptions::default()),
    };
    let text = result.map(|r| r.text.trim().to_string()).map_err(|e| e.to_string())?;
    Ok(apply_replacements(&drop_babble_tail(&text), &d.replacements))
}

// ---------------------------------------------------------------------------
// Live text
//
// Parakeet and Whisper are not streaming models: they write out a recording
// once it is whole. Live text runs them again and again on what is being
// said, and keeps of each pass only what can be trusted:
//
// - a word is written for good once two passes in a row agree on it (and it
//   is not at the very end of what was heard, where a word may still be
//   being said) — a model writing out a word cut in the middle makes up
//   syllables, which the next pass, hearing more, does not repeat;
// - what is written is cut off the audio between two words (their times come
//   with them), so a pass stays short; the next pass still hears a second of
//   it before, so the first new word is not cut either, and keeps its case;
// - a word heard where the microphone only had silence or room noise is
//   dropped (a model asked to write something out of noise says "No." or
//   "Yeah.").
// ---------------------------------------------------------------------------

/// A word and where it was heard, in seconds from the start of the audio.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Word {
    pub text: String,
    pub start: f32,
    pub end: f32,
}

fn norm(w: &str) -> String {
    w.trim_matches(|c: char| !c.is_alphanumeric()).to_lowercase()
}

fn join_words(words: &[Word]) -> String {
    words.iter().map(|w| w.text.as_str()).collect::<Vec<_>>().join(" ")
}

/// Whisper times its segments, not its words: each word gets its share of
/// the segment, by its length.
fn segment_words(text: &str, start: f32, end: f32) -> Vec<Word> {
    let parts: Vec<&str> = text.split_whitespace().collect();
    let total: usize = parts.iter().map(|p| p.chars().count() + 1).sum();
    let span = (end - start).max(0.0);
    let mut at = 0usize;
    parts
        .iter()
        .map(|p| {
            let n = p.chars().count() + 1;
            let w = Word { text: (*p).to_string(), start: start + span * at as f32 / total as f32, end: start + span * (at + n) as f32 / total as f32 };
            at += n;
            w
        })
        .collect()
}

/// One pass of the loaded model over 16 kHz audio, as timed words; and
/// whether each word has its own time (Parakeet), or a share of its segment's (Whisper).
fn transcribe_words(engine: &Mutex<Option<Loaded>>, audio16: &[f32], d: &DictationSettings) -> Result<(Vec<Word>, bool), String> {
    let mut engine = engine.lock().unwrap();
    let loaded = engine.as_mut().ok_or("The model is not loaded.")?;
    match &mut loaded.model {
        Model::Parakeet(m) => {
            let params = transcribe_rs::onnx::parakeet::ParakeetParams {
                timestamp_granularity: Some(transcribe_rs::onnx::parakeet::TimestampGranularity::Word),
                ..Default::default()
            };
            let r = m.transcribe_with(audio16, &params).map_err(|e| e.to_string())?;
            let words = r
                .segments
                .unwrap_or_default()
                .into_iter()
                .filter(|s| !s.text.trim().is_empty())
                .map(|s| Word { text: s.text.trim().to_string(), start: s.start.max(0.0), end: s.end.max(s.start) })
                .collect();
            Ok((words, true))
        }
        Model::Nemotron(m) => {
            // Realtime models have their own loop; a whole pass, as one segment.
            let text = nemotron_whole(m, audio16, &d.locale)?;
            Ok((segment_words(&text, 0.0, audio16.len() as f32 / 16_000.0), false))
        }
        Model::Ggml(session) => {
            let r = ggml_run(session, audio16, d)?;
            if !r.words.is_empty() {
                let words = r.words.iter().filter(|w| !w.text.trim().is_empty()).map(|w| Word { text: w.text.trim().to_string(), start: w.t0_ms as f32 / 1000.0, end: w.t1_ms as f32 / 1000.0 }).collect();
                return Ok((words, true));
            }
            if r.segments.iter().any(|s| s.t1_ms > 0) {
                return Ok((r.segments.iter().flat_map(|s| segment_words(&s.text, s.t0_ms as f32 / 1000.0, s.t1_ms as f32 / 1000.0)).collect(), false));
            }
            // No times at all (Voxtral Mini): the text shared out over the audio.
            Ok((segment_words(&r.text, 0.0, audio16.len() as f32 / 16_000.0), false))
        }
    }
}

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
    transcribe_cpp::RunOptions {
        language: knows.then(|| d.language.clone()),
        vocabulary: if model.supports(transcribe_cpp::Feature::Vocabulary) { d.vocabulary.clone() } else { Vec::new() },
        timestamps: if words && timed { transcribe_cpp::TimestampKind::Word } else { transcribe_cpp::TimestampKind::Auto },
        ..Default::default()
    }
}

/// One pass of a GGML model; without the language hint if the model refuses it.
fn ggml_run(session: &mut transcribe_cpp::Session, audio16: &[f32], d: &DictationSettings) -> Result<transcribe_cpp::Transcript, String> {
    let options = ggml_options(session, d, true);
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

/// Whether something louder than the microphone's quiet was heard around a
/// word from `start` to `end` (seconds): a little after too, as models time words early.
fn heard(levels: &[f32], threshold: f32, start: f32, end: f32) -> bool {
    let a = (((start - 0.1).max(0.0)) * 50.0) as usize;
    let b = (((end + 0.45) * 50.0).ceil() as usize).min(levels.len());
    a < b && levels[a..b].iter().any(|&l| l > threshold)
}

/// Made-up syllables ("higg higgig higbill hig…": three words in a row
/// sharing their first three letters, not all the same), or a script the
/// rest is not in: what is from there on is not taken. A word said over and
/// over ("ok ok ok ok ok") is kept twice.
pub(crate) fn sane_words(words: Vec<Word>) -> Vec<Word> {
    let latin = |w: &str| w.chars().filter(|c| c.is_alphabetic()).all(|c| (c as u32) < 0x250);
    let keys: Vec<String> = words.iter().map(|w| norm(&w.text)).collect();
    let mut end = words.len();
    for i in 0..words.len() {
        if !latin(&words[i].text) {
            end = i;
            break;
        }
        if i + 2 < words.len() {
            let k: Vec<String> = keys[i..i + 3].iter().map(|k| k.chars().take(3).collect()).collect();
            let same_start = k[0].chars().count() == 3 && k[0] == k[1] && k[1] == k[2];
            let all_same = keys[i] == keys[i + 1] && keys[i + 1] == keys[i + 2];
            if same_start && !all_same {
                end = i;
                break;
            }
        }
    }
    let mut out: Vec<Word> = Vec::with_capacity(end);
    for (i, w) in words.into_iter().take(end).enumerate() {
        let n = out.len();
        if n >= 2 && keys[i] == norm(&out[n - 1].text) && keys[i] == norm(&out[n - 2].text) {
            continue;
        }
        out.push(w);
    }
    out
}

/// Parakeet v3 finds the language itself, and over a few seconds may take
/// French for English ("l'utilisation of the system"): a pass with words only
/// the other language has, more than one, is not used.
pub(crate) fn wrong_language(words: &[Word], language: &str) -> bool {
    const EN: &[&str] = &["the", "of", "and", "is", "to", "you", "that", "with", "this", "it's", "are", "was", "what"];
    const FR: &[&str] = &["le", "la", "les", "des", "est", "et", "une", "pour", "dans", "que", "qui", "pas", "je", "c'est"];
    let other: &[&str] = match language {
        "fr" => EN,
        "en" => FR,
        _ => return false,
    };
    words.iter().filter(|w| other.contains(&norm(&w.text).as_str())).count() >= 2
}

/// The longest stretch written out in one pass: past it, a model does worse
/// (Parakeet drifts into another language and drops the end).
const MAX_PASS_S: f32 = 20.0;

/// A whole recording written out in passes of `MAX_PASS_S` at most, cut
/// where it is quietest between 12 s and 20 s into each.
fn transcribe_long(engine: &Mutex<Option<Loaded>>, audio16: &[f32], d: &DictationSettings) -> Result<String, String> {
    let levels = frame_levels(audio16);
    let total = audio16.len() as f32 / 16_000.0;
    let (mut start, mut parts) = (0.0f32, Vec::new());
    while total - start > MAX_PASS_S {
        let cut = quietest(&levels, start + 12.0, start + MAX_PASS_S).max(start + 1.0);
        parts.push(transcribe_blocking(engine, &audio16[(start * 16_000.0) as usize..(cut * 16_000.0) as usize], d)?);
        start = cut;
    }
    parts.push(transcribe_blocking(engine, &audio16[((start * 16_000.0) as usize).min(audio16.len())..], d)?);
    Ok(tidy(&parts.join(" ")))
}

/// How long the end of what was heard is left alone: a word there may still be being said.
const EDGE_S: f32 = 0.5;
/// A pause this long after the last word: everything heard is written.
const PAUSE_S: f32 = 0.6;
/// How much of what is written the next pass hears again, before the new part.
const CONTEXT_S: f32 = 1.5;
/// Past this much not yet written (passes not agreeing word for word), what
/// is well behind the end is written anyway: a pass stays short.
const MAX_PENDING_S: f32 = 10.0;
/// How often the phrase being heard is written out again (after each pass).
const LIVE_EVERY: Duration = Duration::from_millis(450);

/// What a pass gives: words written for good, where the audio is cut after
/// them (seconds from the start of the pass), and the words still being heard.
#[derive(Debug, Default, PartialEq)]
pub(crate) struct Step {
    pub written: Option<String>,
    pub cut: Option<f32>,
    pub heard: String,
    /// The pass left out words at its start (a model hearing a word cut in
    /// the middle may skip what follows): nothing taken from it.
    pub skipped: bool,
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

/// The state of live text between passes.
#[derive(Default)]
pub(crate) struct Live {
    /// The words of the last two passes not written yet, to agree with.
    prev: Vec<String>,
    prev2: Vec<String>,
    /// The last words written, to find them again at the start of the next
    /// pass (a model's times are not exact enough to cut by them alone).
    tail: Vec<String>,
    /// The word after the last one written, as the model wrote it then (its case).
    next: Option<String>,
}

impl Live {
    /// Where the new words start in a pass that heard some of the written
    /// ones again: just after the last words written, found again (the
    /// longest run of them first), in the first part of the pass.
    fn first_new(&self, words: &[Word], offset: f32) -> (usize, bool) {
        let keys: Vec<String> = words.iter().map(|w| norm(&w.text)).collect();
        for m in (1..=self.tail.len().min(3)).rev() {
            // One word alone ("de", "les") is found again only close to the cut.
            let reach = if m == 1 { offset + 0.4 } else { offset + 1.0 };
            let window = words.iter().take_while(|w| w.start < reach).count();
            let want = &self.tail[self.tail.len() - m..];
            for p in (m - 1..window).rev() {
                if keys[p + 1 - m..=p] == *want {
                    return (p + 1, true);
                }
            }
        }
        // Not found again: by time — words are timed a little early.
        (words.iter().position(|w| (w.start + w.end) / 2.0 > offset - 0.2).unwrap_or(words.len()), false)
    }

    /// A pass over the audio from a little before what is not written yet:
    /// `offset` is where that starts, `len` the audio's length (seconds),
    /// `levels` its loudness per 20 ms (where to cut), `threshold` the level
    /// of speech in them (`f32::MAX` when words are not timed one by one: no
    /// check of left-out words). `all`: the microphone is off, write everything.
    pub(crate) fn step(&mut self, words: Vec<Word>, levels: &[f32], threshold: f32, offset: f32, len: f32, all: bool) -> Step {
        let (start, found) = if self.tail.is_empty() && offset == 0.0 { (0, true) } else { self.first_new(&words, offset) };
        // Speech (a fifth of a second of it) between the cut and the first new
        // word: the model left words out.
        if !found && !all {
            let until = words.get(start).map_or(len - EDGE_S, |w| w.start - 0.2);
            let (a, b) = (((offset + 0.1) * 50.0) as usize, ((until * 50.0).max(0.0) as usize).min(levels.len()));
            if a < b && levels[a..b].iter().filter(|&&l| l > threshold).count() >= 10 {
                return Step { skipped: true, ..Step::default() };
            }
        }
        let mut new: Vec<Word> = words.into_iter().skip(start).collect();
        // The first word as the model wrote it with what came before (its case).
        if let (Some(first), Some(next)) = (new.first_mut(), &self.next) {
            if norm(&first.text) == norm(next) {
                first.text = next.clone();
            }
        }
        let new = sane_words(new);
        let keys: Vec<String> = new.iter().map(|w| norm(&w.text)).collect();
        // Agreeing with either of the last two passes (one may have misheard).
        let common = |p: &[String]| keys.iter().zip(p).take_while(|(a, b)| a == b).count();
        let agreed = common(&self.prev).max(common(&self.prev2));
        let mut k = if all {
            new.len()
        } else if agreed > 0 && agreed == new.len() && new[agreed - 1].end < len - PAUSE_S {
            // Quiet since the last word, and two passes agree: all of it.
            agreed
        } else {
            new[..agreed].iter().take_while(|w| w.end <= len - EDGE_S).count()
        };
        if k == 0 && len - offset > MAX_PENDING_S {
            k = new.iter().take_while(|w| w.end < len - 2.5).count();
        }
        let mut step = Step::default();
        if all {
            step.cut = Some(len);
        }
        if k > 0 {
            let last = &new[k - 1];
            // Words are timed early: the true gap after `last` is a little
            // later than its end; cut where it is quietest there.
            let to = if new.get(k).is_some() { len - 0.3 } else { len - 0.1 };
            let cut = if all { len } else { quietest(levels, last.end, (last.end + 0.6).min(to)) };
            step.written = Some(join_words(&new[..k]));
            step.cut = Some(cut.clamp(offset, len));
            self.tail.extend(keys[..k].iter().cloned());
            let excess = self.tail.len().saturating_sub(5);
            self.tail.drain(..excess);
            self.next = new.get(k).map(|w| w.text.clone());
        }
        // What the passes before had past the words written now.
        let shift = |p: &[String]| if p.len() >= k && p[..k] == keys[..k] { p[k..].to_vec() } else { Vec::new() };
        self.prev2 = if k > 0 { shift(&self.prev) } else { std::mem::take(&mut self.prev) };
        self.prev = keys[k..].to_vec();
        if all {
            return step;
        }
        // Being heard: the rest, but a last word not agreed on and right at the end.
        let mut rest = &new[k..];
        if let Some(w) = rest.last() {
            if new.len() > agreed && w.end > len - 0.25 {
                rest = &rest[..rest.len() - 1];
            }
        }
        step.heard = join_words(rest);
        step
    }
}

/// Where a pass starts: about `CONTEXT_S` before what is not written yet
/// (`committed`), at the quietest moment there — a model hearing a word cut
/// in the middle at its start may skip the words after it.
fn quiet_start(samples: &[f32], committed: usize, rate: u32) -> usize {
    let back = (rate as f32 * (CONTEXT_S + 0.8)) as usize;
    let from = committed.saturating_sub(back);
    let audio = to_16k(&samples[from..committed.min(samples.len())], rate);
    let levels = frame_levels(&audio);
    let span = audio.len() as f32 / 16_000.0;
    // Between CONTEXT_S + 0.8 and CONTEXT_S - 0.6 before the cut.
    let at = quietest(&levels, 0.0, (span - (CONTEXT_S - 0.6)).max(0.0));
    from + (at * rate as f32) as usize
}

/// While the microphone is on: what is being said is written out as you
/// speak (`voice-local-partial`, replaced as it changes; `voice-local-final`
/// for words written for good — see the section's note): a preview, until
/// the microphone is turned off and `voice_local_stop` writes it all out in
/// one pass.
#[allow(clippy::too_many_arguments)]
async fn live_transcription(
    emit: impl Fn(&'static str, String) + Send,
    engine: Arc<Mutex<Option<Loaded>>>,
    samples: Arc<Mutex<Vec<f32>>>,
    rate: u32,
    committed: Arc<Mutex<usize>>,
    stop: Arc<AtomicBool>,
    marked: Arc<AtomicBool>,
    last_used: Arc<Mutex<Option<Instant>>>,
    d: DictationSettings,
) -> Option<String> {
    let mut live = Live::default();
    let mut shown = String::new();
    // What was written for good since the dictation started (or the caret moved).
    let mut written_all: Vec<String> = Vec::new();
    let mut floor: Option<f32> = None;
    // A pass that left words out is run again at once, from the cut itself.
    let mut retry = false;
    loop {
        if !retry && !stop.load(Ordering::Relaxed) {
            tokio::time::sleep(LIVE_EVERY).await;
        }
        if marked.swap(false, Ordering::Relaxed) {
            written_all.clear();
        }
        // The microphone off: one last pass writes out the rest.
        let done = stop.load(Ordering::Relaxed);
        let start = *committed.lock().unwrap();
        let from = if retry { start } else { quiet_start(&samples.lock().unwrap(), start, rate) };
        retry = false;
        let raw: Vec<f32> = samples.lock().unwrap().get(from..).map(<[f32]>::to_vec).unwrap_or_default();
        let audio = to_16k(&raw, rate);
        let len = audio.len() as f32 / 16_000.0;
        let offset = (start - from) as f32 / rate as f32;
        let levels = frame_levels(&audio);
        // The microphone's quiet: the lowest heard so far (it is there between words).
        if let Some(q) = quiet_level(&levels) {
            floor = Some(floor.map_or(q, |f: f32| f.min(q)).max(0.0002));
        }
        let threshold = speech_threshold(floor.unwrap_or(0.001));
        let new_from = (offset * 50.0) as usize;
        let speech = levels.get(new_from..).is_some_and(|l| l.iter().any(|&x| x > threshold));
        if !speech || len - offset < 0.3 {
            if done {
                // Nothing more said: what was shown as being heard, if anything, is the end.
                break;
            }
            // Nothing said since: let the quiet go, keeping half a second.
            if len - offset > 3.0 {
                *committed.lock().unwrap() = from + ((len - 0.5) * rate as f32) as usize;
            }
            continue;
        }
        let (eng, d2) = (engine.clone(), d.clone());
        let (words, timed) = match tauri::async_runtime::spawn_blocking(move || transcribe_words(&eng, &audio, &d2)).await {
            Ok(Ok(words)) => words,
            _ if done => break,
            _ => continue,
        };
        *last_used.lock().unwrap() = Some(Instant::now());
        if std::env::var_os("CORTX_VOICE_DEBUG").is_some() {
            eprintln!("-- offset {offset:.2} len {len:.2}: {}", words.iter().map(|w| format!("{}[{:.2}-{:.2}{}]", w.text, w.start, w.end, if heard(&levels, threshold, w.start, w.end) { "" } else { " X" })).collect::<Vec<_>>().join(" "));
        }
        // A word with no sound near it was made up (times are a little early).
        // Whisper's words are not timed one by one, and it finds silence itself.
        let words: Vec<Word> = words.into_iter().filter(|w| !timed || heard(&levels, threshold, w.start, w.end)).collect();
        if wrong_language(&words, &d.language) {
            if done {
                break;
            }
            continue;
        }
        let step = live.step(words, &levels, if timed { threshold } else { f32::MAX }, offset, len, done);
        if done {
            shown.clear();
            if let Some(text) = step.written.map(|t| apply_replacements(&t, &d.replacements)) {
                written_all.push(text);
            }
            break;
        }
        if step.skipped {
            if std::env::var_os("CORTX_VOICE_DEBUG").is_some() {
                eprintln!("   skipped (retry: {})", offset > 0.0);
            }
            retry = offset > 0.0;
            continue;
        }
        if let Some(cut) = step.cut {
            *committed.lock().unwrap() = from + (cut * rate as f32) as usize;
        }
        if let Some(text) = step.written.map(|t| apply_replacements(&t, &d.replacements)) {
            written_all.push(text.clone());
            emit("voice-local-final", text);
        }
        let heard_now = apply_replacements(&step.heard, &d.replacements);
        if heard_now != shown {
            shown = heard_now.clone();
            emit("voice-local-partial", heard_now);
        }
    }
    // A last pass that could not be used (another language, an error): the
    // words being heard are the end, as they showed.
    if !shown.is_empty() {
        written_all.push(std::mem::take(&mut shown));
    }
    emit("voice-local-partial", String::new());
    Some(tidy(&written_all.join(" ")))
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct LiveText {
    text: String,
}

// ---------------------------------------------------------------------------
// Realtime models
//
// A realtime (streaming) model is fed the audio as it comes, a tenth of a
// second at a time, and writes out the words as it hears them, about half a
// second behind — no pass over and over, no cut to place. What it wrote is
// the text: the microphone off, it is given a second of silence to write out
// what it still held, and that is all.
// ---------------------------------------------------------------------------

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

/// A realtime model over a whole recording (when its live loop could not run).
fn nemotron_whole(m: &mut parakeet_rs::Nemotron, audio16: &[f32], locale: &str) -> Result<String, String> {
    nemotron_start(m, locale);
    let mut text = String::new();
    for piece in audio16.chunks(8_960) {
        text.push_str(&m.transcribe_chunk(piece).map_err(|e| e.to_string())?);
    }
    text.push_str(&m.transcribe_chunk(&vec![0.0f32; REALTIME_FLUSH]).map_err(|e| e.to_string())?);
    Ok(tidy(&text))
}

/// While the microphone is on, with a realtime model: what it writes shows
/// as it comes (`voice-local-partial`, the whole text so far). Turned off,
/// the text, which `voice_local_stop` gives back; `None` when the model
/// could not run (the stop writes it all out then).
#[allow(clippy::too_many_arguments)]
async fn realtime_transcription(
    emit: impl Fn(&'static str, String) + Send,
    engine: Arc<Mutex<Option<Loaded>>>,
    samples: Arc<Mutex<Vec<f32>>>,
    rate: u32,
    stop: Arc<AtomicBool>,
    last_used: Arc<Mutex<Option<Instant>>>,
    d: DictationSettings,
) -> Option<String> {
    match engine.lock().unwrap().as_mut().map(|l| &mut l.model) {
        Some(Model::Nemotron(m)) => nemotron_start(m, &d.locale),
        _ => return None,
    }
    // Whole steps of the microphone's rate down to 16 kHz (3 at 48 kHz): no sample cut in two.
    let step = if rate % 16_000 == 0 { (rate / 16_000) as usize } else { 1 };
    let (mut fed, mut text, mut shown) = (0usize, String::new(), String::new());
    loop {
        let done = stop.load(Ordering::Relaxed);
        if !done {
            tokio::time::sleep(REALTIME_EVERY).await;
        }
        let done = done || stop.load(Ordering::Relaxed);
        let raw: Vec<f32> = {
            let s = samples.lock().unwrap();
            let end = fed + (s.len().saturating_sub(fed) / step) * step;
            let raw = s.get(fed..end).map(<[f32]>::to_vec).unwrap_or_default();
            fed = end;
            raw
        };
        let mut audio = to_16k(&raw, rate);
        if done {
            audio.extend(std::iter::repeat_n(0.0f32, REALTIME_FLUSH));
        }
        if !audio.is_empty() {
            let eng = engine.clone();
            let out = tauri::async_runtime::spawn_blocking(move || match eng.lock().unwrap().as_mut().map(|l| &mut l.model) {
                Some(Model::Nemotron(m)) => m.transcribe_chunk(&audio).map_err(|e| e.to_string()),
                _ => Err("The model is not loaded.".to_string()),
            })
            .await;
            match out {
                Ok(Ok(piece)) => text.push_str(&piece),
                _ if done => return None,
                _ => continue,
            }
            *last_used.lock().unwrap() = Some(Instant::now());
        }
        let whole = apply_replacements(&tidy(&text), &d.replacements);
        if done {
            if !shown.is_empty() {
                emit("voice-local-partial", String::new());
            }
            return Some(whole);
        }
        if whole != shown {
            shown = whole.clone();
            emit("voice-local-partial", whole);
        }
    }
}

// ---------------------------------------------------------------------------
// GGML models, live
//
// transcribe.cpp streams the models that can: natively the realtime ones
// (Voxtral Realtime, Nemotron Unified), and others (Voxtral Mini) by running
// them again over what is being said, committing what stays the same (its
// stable-prefix policy). Whisper it does not stream: CortX's live text runs it. It gives the text in two parts —
// committed (never changes again) and tentative — shown together as the
// preview; when the microphone stops, the stream is finalized and its text is
// the text.
// ---------------------------------------------------------------------------

/// While the microphone is on, with a GGML model: its stream fed the audio a
/// tenth of a second at a time. Blocking: run it on a thread of its own. The
/// model is taken out of `engine` meanwhile (and put back): the dictation has
/// it to itself. `None` when the stream could not run (the stop writes it all
/// out then).
fn ggml_stream_blocking(
    emit: impl Fn(&'static str, String),
    engine: &Mutex<Option<Loaded>>,
    samples: &Mutex<Vec<f32>>,
    rate: u32,
    stop: &AtomicBool,
    last_used: &Mutex<Option<Instant>>,
    d: &DictationSettings,
) -> Option<String> {
    let mut loaded = engine.lock().unwrap().take()?;
    let result = (|| {
        let Model::Ggml(session) = &mut loaded.model else { return None };
        let options = ggml_options(session, d, false);
        let mut stream = match session.stream(&options, &transcribe_cpp::StreamOptions::default()) {
            Ok(s) => s,
            Err(e) => {
                log::warn!("voice: the model's stream did not start ({e})");
                if std::env::var_os("CORTX_VOICE_DEBUG").is_some() { eprintln!("{e:?}"); }
                return None;
            }
        };
        let step = if rate % 16_000 == 0 { (rate / 16_000) as usize } else { 1 };
        let (mut fed, mut shown) = (0usize, String::new());
        loop {
            let done = stop.load(Ordering::Relaxed);
            if !done {
                std::thread::sleep(REALTIME_EVERY);
            }
            let done = done || stop.load(Ordering::Relaxed);
            let raw: Vec<f32> = {
                let s = samples.lock().unwrap();
                let end = fed + (s.len().saturating_sub(fed) / step) * step;
                let raw = s.get(fed..end).map(<[f32]>::to_vec).unwrap_or_default();
                fed = end;
                raw
            };
            let audio = to_16k(&raw, rate);
            if !audio.is_empty() {
                if let Err(e) = stream.feed(&audio) {
                    log::warn!("voice: the model's stream failed ({e})");
                if std::env::var_os("CORTX_VOICE_DEBUG").is_some() { eprintln!("{e:?}"); }
                    return None;
                }
                *last_used.lock().unwrap() = Some(Instant::now());
            }
            if done {
                if let Err(e) = stream.finalize() {
                    log::warn!("voice: the model's stream did not finish ({e})");
                if std::env::var_os("CORTX_VOICE_DEBUG").is_some() { eprintln!("{e:?}"); }
                    return None;
                }
                let t = stream.text();
                let text = if t.full.trim().is_empty() { t.display() } else { t.full };
                if !shown.is_empty() {
                    emit("voice-local-partial", String::new());
                }
                return Some(apply_replacements(&tidy(&text), &d.replacements));
            }
            let now = apply_replacements(&tidy(&stream.text().display()), &d.replacements);
            if now != shown {
                shown = now.clone();
                emit("voice-local-partial", now);
            }
        }
    })();
    *engine.lock().unwrap() = Some(loaded);
    result
}

/// Start listening (the composer's microphone). The chosen model is loaded
/// meanwhile, then what you say is written out as you speak.
#[tauri::command]
pub fn voice_local_start(app: AppHandle, state: State<'_, AppState>, voice_state: State<'_, VoiceLocal>) -> Result<(), String> {
    let settings = state.storage.get_settings();
    let req = load_request(state.storage.app_dir(), &settings)?;
    let d = dictation_settings(&settings);
    // Off: the text comes once, when you stop (to compare). A realtime
    // model is live whatever the setting: that is what it is for.
    let realtime = voice::model_realtime(&req.model);
    // GGML models stream through transcribe.cpp, realtime or not.
    let ggml = matches!(req.model.engine.as_str(), "whisper" | "gguf");
    let live = realtime || settings.terminal.voice_local_live.unwrap_or(true);
    let mut recorder = voice_state.recorder.lock().unwrap();
    if recorder.is_some() {
        return Ok(());
    }
    let mut rec = start_recorder(app.clone())?;
    let (samples, rate, committed, stop, marked) = (rec.samples.clone(), rec.rate, rec.committed.clone(), rec.live_stop.clone(), rec.marked.clone());
    let (engine, last_used) = (voice_state.engine.clone(), voice_state.last_used.clone());
    let app2 = app.clone();
    rec.live = Some(tauri::async_runtime::spawn(async move {
        let vs = app2.try_state::<VoiceLocal>()?;
        if let Err(e) = ensure_loaded(&app2, &vs, req).await {
            let _ = app2.emit("voice-local-error", e);
            return None;
        }
        if !live {
            return None;
        }
        let app3 = app2.clone();
        let emit = move |event: &'static str, text: String| {
            let _ = app3.emit(event, LiveText { text });
        };
        // A GGML model transcribe.cpp streams (Voxtral, Nemotron Unified):
        // its own stream. Whisper it does not: CortX's live text below.
        let streams = ggml
            && match engine.lock().unwrap().as_ref().map(|l| &l.model) {
                Some(Model::Ggml(s)) => s.model().capabilities().is_ok_and(|c| c.supports_streaming),
                _ => false,
            };
        if streams {
            return tauri::async_runtime::spawn_blocking(move || ggml_stream_blocking(emit, &engine, &samples, rate, &stop, &last_used, &d)).await.ok().flatten();
        }
        if realtime {
            return realtime_transcription(emit, engine, samples, rate, stop, last_used, d).await;
        }
        live_transcription(emit, engine, samples, rate, committed, stop, marked, last_used, d).await
    }));
    *recorder = Some(rec);
    Ok(())
}

/// Stop listening; give back the whole of what was said since the dictation
/// started (or since the caret moved): live text is only a preview, the text
/// that stays is written out in one pass over all of it — a model hearing a
/// whole utterance writes it best.
#[tauri::command]
pub async fn voice_local_stop(app: AppHandle, state: State<'_, AppState>, voice_state: State<'_, VoiceLocal>) -> Result<String, String> {
    let mut recorder = voice_state.recorder.lock().unwrap().take().ok_or("Not listening.")?;
    let _ = recorder.stop.send(());
    let _ = recorder.thread.join();
    recorder.live_stop.store(true, Ordering::Relaxed);
    // Live text's is the text: a realtime model wrote it as it heard it; an
    // offline one, word by word once two passes agreed, the end by a last pass.
    // (One pass over a long dictation does worse: Parakeet drifts into
    // English, and drops the end.)
    if let Some(live) = recorder.live.take() {
        if let Ok(Some(text)) = live.await {
            *voice_state.last_used.lock().unwrap() = Some(Instant::now());
            return Ok(text);
        }
    }
    let all: Vec<f32> = recorder.samples.lock().unwrap().get(recorder.segment..).map(<[f32]>::to_vec).unwrap_or_default();
    let rate = recorder.rate;
    let settings = state.storage.get_settings();
    let req = load_request(state.storage.app_dir(), &settings)?;
    ensure_loaded(&app, &voice_state, req).await?;
    let d = dictation_settings(&settings);
    let engine = voice_state.engine.clone();
    let text = tauri::async_runtime::spawn_blocking(move || transcribe_long(&engine, &to_16k(&all, rate), &d))
        .await
        .map_err(|e| e.to_string())??;
    *voice_state.last_used.lock().unwrap() = Some(Instant::now());
    Ok(text)
}

/// The caret moved while dictating: what was said so far stays where it was
/// written; the text written out when the microphone stops starts here.
#[tauri::command]
pub fn voice_local_mark(voice_state: State<'_, VoiceLocal>) {
    if let Some(recorder) = voice_state.recorder.lock().unwrap().as_mut() {
        recorder.segment = recorder.samples.lock().unwrap().len();
        recorder.marked.store(true, Ordering::Relaxed);
    }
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

    fn w(text: &str, start: f32, end: f32) -> Word {
        Word { text: text.into(), start, end }
    }

    #[test]
    fn words_written_once_two_passes_agree() {
        let mut live = Live::default();
        // First pass: nothing to agree with yet; shown as being heard, but the
        // word cut at the very end.
        let s = live.step(vec![w("Il", 0.1, 0.2), w("y", 0.25, 0.3), w("a", 0.35, 0.4), w("higg", 1.9, 2.0)], &[], 0.01, 0.0, 2.0, false);
        assert_eq!(s, Step { heard: "Il y a".into(), ..Step::default() });
        // Second pass agrees on the first three, away from the end: written,
        // cut where it is quietest after "a".
        let mut levels = vec![0.05f32; 125];
        levels[27] = 0.001;
        levels[28] = 0.001;
        levels[29] = 0.001;
        let s = live.step(vec![w("Il", 0.1, 0.2), w("y", 0.25, 0.3), w("a", 0.35, 0.4), w("de", 0.6, 0.7), w("nombreuses", 0.8, 2.4)], &levels, 0.01, 0.0, 2.5, false);
        assert_eq!(s.written.as_deref(), Some("Il y a"));
        assert!((s.cut.unwrap() - 0.56).abs() < 1e-4, "{:?}", s.cut);
        assert_eq!(s.heard, "de");
    }

    #[test]
    fn a_pause_writes_everything() {
        let mut live = Live::default();
        let words = vec![w("bon", 0.1, 0.3), w("alors", 0.4, 0.7), w("attends.", 0.8, 1.2)];
        live.step(words.clone(), &[], 0.01, 0.0, 1.6, false);
        let s = live.step(words, &[], 0.01, 0.0, 2.0, false);
        assert_eq!(s.written.as_deref(), Some("bon alors attends."));
        assert_eq!(s.heard, "");
    }

    #[test]
    fn the_written_words_found_again_not_written_twice() {
        let mut live = Live::default();
        let first = vec![w("le", 0.1, 0.2), w("droit", 0.3, 0.5), w("de", 0.6, 0.7), w("Douane", 2.6, 2.7)];
        live.step(first.clone(), &[], 0.01, 0.0, 3.0, false);
        let s = live.step(first, &[], 0.01, 0.0, 3.0, false);
        assert_eq!(s.written.as_deref(), Some("le droit de"));
        // The next pass hears "droit de" again in its first second and a half,
        // timed later than the cut: found by the words, not the times. And
        // "douane" keeps the case it had with what came before.
        let s = live.step(vec![w("droit", 1.2, 1.4), w("de", 1.45, 1.6), w("douane", 1.7, 2.0), w("entre", 2.1, 2.3), w("x", 2.9, 3.0)], &[], 0.01, 1.5, 3.0, false);
        assert_eq!(s.written.as_deref(), Some("Douane"));
        assert_eq!(s.heard, "entre");
        // Not found again (the model wrote it otherwise): by time. "entre"
        // agrees with the pass before: written.
        let s = live.step(vec![w("Doing", 0.2, 0.6), w("entre", 1.4, 1.6), w("les", 1.7, 1.8)], &[], 0.01, 1.5, 3.0, false);
        assert_eq!(s.written.as_deref(), Some("entre"));
        assert_eq!(s.heard, "les");
    }

    #[test]
    fn a_pass_that_left_words_out_is_not_used() {
        let mut live = Live::default();
        let first = vec![w("sur", 0.1, 0.2), w("les", 0.3, 0.4), w("trois", 0.5, 0.7), w("x", 2.8, 3.0)];
        live.step(first.clone(), &[], 0.01, 0.0, 3.0, false);
        live.step(first, &[], 0.01, 0.0, 3.0, false);
        // After the cut: a second of speech, but the pass starts at "Maintenant".
        let mut levels = vec![0.001f32; 200];
        for l in &mut levels[80..130] {
            *l = 0.05;
        }
        let s = live.step(vec![w("Maintenant", 2.9, 3.3)], &levels, 0.01, 1.5, 4.0, false);
        assert!(s.skipped && s.written.is_none());
        // Quiet there instead: nothing was left out.
        let s = live.step(vec![w("Maintenant", 2.9, 3.3)], &vec![0.001f32; 200], 0.01, 1.5, 4.0, false);
        assert!(!s.skipped);
    }

    #[test]
    fn the_end_written_when_the_microphone_stops() {
        let mut live = Live::default();
        let s = live.step(vec![w("et", 0.1, 0.2), w("voilà", 0.3, 0.9)], &[], 0.01, 0.0, 1.0, true);
        assert_eq!(s.written.as_deref(), Some("et voilà"));
        assert_eq!(s.cut, Some(1.0));
    }

    #[test]
    fn babble_and_other_scripts_cut() {
        let words = |t: &str| t.split(' ').enumerate().map(|(i, x)| w(x, i as f32, i as f32 + 0.5)).collect::<Vec<_>>();
        let texts = |v: Vec<Word>| v.into_iter().map(|w| w.text).collect::<Vec<_>>().join(" ");
        assert_eq!(texts(sane_words(words("telles que la higg higgig higbill hig"))), "telles que la");
        assert_eq!(texts(sane_words(words("de la dictée ээ alfig"))), "de la dictée");
        assert_eq!(texts(sane_words(words("ok ok ok ok ok là"))), "ok ok là");
        assert_eq!(texts(sane_words(words("les tests testés"))), "les tests testés");
    }

    #[test]
    fn english_in_french_dictation_found() {
        let words = |t: &str| t.split(' ').map(|x| w(x, 0.0, 0.1)).collect::<Vec<_>>();
        assert!(wrong_language(&words("l'utilisation of the system métrique"), "fr"));
        assert!(!wrong_language(&words("ça devrait être du real time"), "fr"));
        assert!(!wrong_language(&words("l'utilisation of the system"), "de"));
        assert!(wrong_language(&words("the cat est dans le jardin"), "en"));
    }

    #[test]
    fn whisper_segments_shared_out_by_length() {
        let v = segment_words(" Bonjour à tous", 1.0, 3.0);
        assert_eq!(v.len(), 3);
        assert!((v[0].start - 1.0).abs() < 1e-4 && (v[2].end - 3.0).abs() < 1e-4);
        assert!(v[0].end <= v[1].start + 1e-4);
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
        let d = DictationSettings { language: "fr".into(), locale: "fr-FR".into(), vocabulary: vec![], replacements: vec![] };
        let rt = tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap();
        let live = rt.spawn(live_transcription(emit, engine.clone(), samples.clone(), 16_000, committed.clone(), stop.clone(), Arc::new(AtomicBool::new(false)), Arc::new(Mutex::new(None)), d.clone()));
        // The microphone: 100 ms at a time, in real time.
        for chunk in audio.chunks(1_600) {
            samples.lock().unwrap().extend_from_slice(chunk);
            std::thread::sleep(Duration::from_millis(100));
        }
        let spoken = t0.elapsed().as_secs_f32();
        stop.store(true, Ordering::Relaxed);
        let last = rt.block_on(live).unwrap().unwrap_or_default();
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

    /// A recording replayed as the microphone, in real time, at its own rate
    /// (`CORTX_VOICE_LIVE_WAV`: 16-bit mono PCM): what live text shows, step
    /// by step, as the composer would write it.
    #[test]
    #[ignore]
    fn live_replay() {
        let base = std::path::PathBuf::from(std::env::var("CORTX_VOICE_TEST_MODELS").expect("CORTX_VOICE_TEST_MODELS"));
        let wav = std::fs::read(std::env::var("CORTX_VOICE_LIVE_WAV").expect("CORTX_VOICE_LIVE_WAV")).unwrap();
        let rate = u32::from_le_bytes(wav[24..28].try_into().unwrap());
        let audio: Vec<f32> = wav[44..].chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]]) as f32 / 32768.0).collect();
        let catalog = cortx_core::voice::parse_catalog(cortx_core::voice::BUILTIN_CATALOG).unwrap();
        // CORTX_VOICE_TEST_MODEL=whisper-base: Whisper instead.
        let id = std::env::var("CORTX_VOICE_TEST_MODEL").unwrap_or_else(|_| "parakeet-v3".into());
        let model = catalog.models.iter().find(|m| m.id == id).unwrap().clone();
        let dir = if id.starts_with("whisper") { "whisper" } else { "parakeet" };
        let req = LoadRequest { model, model_dir: base.join(dir), runtime_dir: Some(std::env::temp_dir().join("cortx-voice-runtime")), processor: "cpu".into() };
        let (model, device) = load_model(&req).unwrap();
        let engine = Arc::new(Mutex::new(Some(Loaded { id, processor: "cpu".into(), device, ram_mb: None, model })));
        let samples = Arc::new(Mutex::new(Vec::new()));
        let committed = Arc::new(Mutex::new(0usize));
        let stop = Arc::new(AtomicBool::new(false));
        let t0 = Instant::now();
        let shown = Arc::new(Mutex::new((String::new(), String::new())));
        let sh = shown.clone();
        let emit = move |e: &'static str, text: String| {
            let mut s = sh.lock().unwrap();
            if e == "voice-local-final" {
                s.0 = format!("{} {}", s.0, text).trim().to_string();
            } else {
                s.1 = text;
            }
            eprintln!("{:5.1}s {:<8} {}  ‹{}›", t0.elapsed().as_secs_f32(), if e == "voice-local-final" { "FINAL" } else { "partial" }, s.0, s.1);
        };
        let d = DictationSettings { language: "fr".into(), locale: "fr-FR".into(), vocabulary: vec![], replacements: vec![] };
        let rt = tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap();
        let live = rt.spawn(live_transcription(emit, engine.clone(), samples.clone(), rate, committed.clone(), stop.clone(), Arc::new(AtomicBool::new(false)), Arc::new(Mutex::new(None)), d.clone()));
        for chunk in audio.chunks(rate as usize / 100) {
            samples.lock().unwrap().extend_from_slice(chunk);
            std::thread::sleep(Duration::from_millis(10));
        }
        stop.store(true, Ordering::Relaxed);
        let end = rt.block_on(live).unwrap().unwrap_or_default();
        eprintln!("{:5.1}s END: {end}", t0.elapsed().as_secs_f32());
        let whole = transcribe_blocking(&engine, &to_16k(&audio, rate), &d).unwrap();
        eprintln!("ONE PASS: {whole}");
    }

    /// A realtime model (Nemotron 3.5 streaming, `CORTX_VOICE_NEMOTRON`: its
    /// folder) over a recording (`CORTX_VOICE_LIVE_WAV`) replayed as the
    /// microphone, in real time, through the realtime loop.
    #[test]
    #[ignore]
    fn nemotron_stream() {
        let dir = std::path::PathBuf::from(std::env::var("CORTX_VOICE_NEMOTRON").expect("CORTX_VOICE_NEMOTRON"));
        let wav = std::fs::read(std::env::var("CORTX_VOICE_LIVE_WAV").expect("CORTX_VOICE_LIVE_WAV")).unwrap();
        let rate = u32::from_le_bytes(wav[24..28].try_into().unwrap());
        let audio: Vec<f32> = wav[44..].chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]]) as f32 / 32768.0).collect();
        ensure_ort(&std::env::temp_dir().join("cortx-voice-runtime")).unwrap();
        let t = Instant::now();
        let m = parakeet_rs::Nemotron::from_pretrained(&dir, None).unwrap();
        eprintln!("loaded in {:?}, mem {:?} MB", t.elapsed(), process_memory_mb());
        let engine = Arc::new(Mutex::new(Some(Loaded { id: "nemotron".into(), processor: "cpu".into(), device: "CPU".into(), ram_mb: None, model: Model::Nemotron(Box::new(m)) })));
        let samples = Arc::new(Mutex::new(Vec::new()));
        let stop = Arc::new(AtomicBool::new(false));
        let t0 = Instant::now();
        let last = Arc::new(Mutex::new(String::new()));
        let l2 = last.clone();
        let emit = move |_e: &'static str, text: String| {
            let mut l = l2.lock().unwrap();
            // Every second or so: what shows.
            if text.len() > l.len() + 40 || text.is_empty() {
                eprintln!("{:5.1}s {}", t0.elapsed().as_secs_f32(), text.chars().rev().take(90).collect::<Vec<_>>().into_iter().rev().collect::<String>());
                *l = text;
            }
        };
        let d = DictationSettings { language: "fr".into(), locale: "fr-FR".into(), vocabulary: vec![], replacements: vec![] };
        let rt = tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap();
        let live = rt.spawn(realtime_transcription(emit, engine.clone(), samples.clone(), rate, stop.clone(), Arc::new(Mutex::new(None)), d));
        for chunk in audio.chunks(rate as usize / 100) {
            samples.lock().unwrap().extend_from_slice(chunk);
            std::thread::sleep(Duration::from_millis(10));
        }
        let spoken = t0.elapsed().as_secs_f32();
        stop.store(true, Ordering::Relaxed);
        let text = rt.block_on(live).unwrap().expect("the realtime loop ran");
        eprintln!("{spoken:5.1}s microphone off; {:5.1}s TEXT: {text}", t0.elapsed().as_secs_f32());
        assert!(text.to_lowercase().contains("répercussions"));
    }

    /// A GGML model (`CORTX_VOICE_GGUF`: its `.gguf` or `.bin`) over a
    /// recording (`CORTX_VOICE_LIVE_WAV`) replayed as the microphone in real
    /// time, through its stream; then one whole pass.
    #[test]
    #[ignore]
    fn ggml_stream() {
        let path = std::path::PathBuf::from(std::env::var("CORTX_VOICE_GGUF").expect("CORTX_VOICE_GGUF"));
        let wav = std::fs::read(std::env::var("CORTX_VOICE_LIVE_WAV").expect("CORTX_VOICE_LIVE_WAV")).unwrap();
        let rate = u32::from_le_bytes(wav[24..28].try_into().unwrap());
        let audio: Vec<f32> = wav[44..].chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]]) as f32 / 32768.0).collect();
        let t = Instant::now();
        let model = transcribe_cpp::Model::load_with(&path, &transcribe_cpp::ModelOptions { backend: transcribe_cpp::Backend::Cpu, ..Default::default() }).unwrap();
        eprintln!("loaded {} ({}) in {:?}, languages {:?}", model.arch(), model.variant(), t.elapsed(), model.capabilities().map(|c| c.languages.len()));
        let session = model.session().unwrap();
        let engine = Arc::new(Mutex::new(Some(Loaded { id: "ggml".into(), processor: "cpu".into(), device: "CPU".into(), ram_mb: None, model: Model::Ggml(Box::new(session)) })));
        let samples = Arc::new(Mutex::new(Vec::new()));
        let stop = Arc::new(AtomicBool::new(false));
        let d = DictationSettings { language: "fr".into(), locale: "fr-FR".into(), vocabulary: vec![], replacements: vec![] };
        let t0 = Instant::now();
        let last = Arc::new(Mutex::new(0usize));
        let (e2, s2, st2, d2) = (engine.clone(), samples.clone(), stop.clone(), d.clone());
        let handle = std::thread::spawn(move || {
            ggml_stream_blocking(
                move |_e, text| {
                    let mut l = last.lock().unwrap();
                    if text.len() > *l + 40 {
                        eprintln!("{:5.1}s …{}", t0.elapsed().as_secs_f32(), text.chars().rev().take(80).collect::<Vec<_>>().into_iter().rev().collect::<String>());
                        *l = text.len();
                    }
                },
                &e2, &s2, rate, &st2, &Mutex::new(None), &d2,
            )
        });
        for chunk in audio.chunks(rate as usize / 100) {
            s2_push(&samples, chunk);
            std::thread::sleep(Duration::from_millis(10));
        }
        let spoken = t0.elapsed().as_secs_f32();
        stop.store(true, Ordering::Relaxed);
        let text = handle.join().unwrap();
        eprintln!("{spoken:5.1}s microphone off; {:5.1}s STREAM: {text:?}", t0.elapsed().as_secs_f32());
        let t = Instant::now();
        let whole = transcribe_blocking(&engine, &to_16k(&audio, rate), &d).unwrap();
        eprintln!("ONE PASS ({:?}): {whole}", t.elapsed());
        fn s2_push(s: &Mutex<Vec<f32>>, c: &[f32]) {
            s.lock().unwrap().extend_from_slice(c);
        }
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
        let Model::Ggml(w) = &mut model else { panic!() };
        let d = DictationSettings { language: "fr".into(), locale: "fr-FR".into(), vocabulary: vec!["CortX".into(), "Claude".into()], replacements: vec![] };
        let text = ggml_run(w, speech, &d).unwrap().text;
        eprintln!("whisper on {device}: {text}");
        assert!(text.to_lowercase().contains("bonjour"));
    }
}
