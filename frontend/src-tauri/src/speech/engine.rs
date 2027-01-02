//! What makes the sound: audio.cpp (Apache-2.0, on ggml), a
//! program of its own, downloaded with the first voice and started when
//! something is read. It answers on this machine only, gives the sound while
//! it makes it, and is stopped after a while without a word.

use super::stretch::Stretch;
use crate::voice_download;
use cortx_core::voice::{self, VoiceFile};
use futures_util::StreamExt;
use serde_json::{json, Value};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use tokio::sync::Notify;

const ID: &str = "audiocpp-0.9.10";
const RELEASE: &str = "https://github.com/0xShug0/audio.cpp/releases/download/v0.9.10-preview/audio-v0.9.10-preview-bin-";
/// platform, archive, bytes, sha256. The portable builds: they fit any
/// processor, and do without Vulkan where there is none.
const ARCHIVES: &[(&str, &str, u64, &str)] = &[
    ("windows-x86_64", "windows-x64-vulkan-portable.zip", 60_376_256, "3a80ed863d0e1fd348e27234ee64f9846135f12c135acd8e770a66658374e5b2"),
    ("macos-aarch64", "macos-arm64-metal.tar.gz", 47_503_546, "090b762746f191343b185a98378f4c2c69d916f28d4a0cf5c943a90a6414fc9d"),
    ("macos-x86_64", "macos-x64-cpu.tar.gz", 50_545_594, "6db4eb65a52fe9aa7cf38e826befdc16e6743e977214ca8319013cc4b323a4f4"),
    ("linux-x86_64", "ubuntu-x64-cpu-portable.tar.gz", 83_219_746, "b1ab60359ab20bfd9e0f7cbc2950405fbcdd878c81b8765e07fff6bba340dbaf"),
    ("linux-aarch64", "ubuntu-arm64-cpu-portable.tar.gz", 72_982_703, "3388a7813fa815331fa8990971f35399d0485384815afabf8d2c33f27b16ad22"),
];
const PROGRAM: &str = if cfg!(windows) { "audiocpp_server.exe" } else { "audiocpp_server" };
/// Written last: what is there is whole.
const READY: &str = "ready";
/// It leaves memory after this long without a word.
const REST: Duration = Duration::from_secs(300);
/// The sound it gives: 16-bit, mono.
pub const RATE: u32 = 24_000;
pub const STOPPED: &str = "Stopped.";

// ---------------------------------------------------------------------------
// Installing it
// ---------------------------------------------------------------------------

pub fn dir() -> PathBuf {
    voice::runtime_dir(&voice::voice_root(), ID)
}

/// Its archive for this system, when there is one.
pub fn archive() -> Option<VoiceFile> {
    let platform = voice::current_platform();
    ARCHIVES.iter().find(|a| a.0 == platform).map(|(_, name, size, sha)| VoiceFile {
        path: name.to_string(),
        url: format!("{RELEASE}{name}"),
        entry: None,
        size: Some(*size),
        sha256: Some(sha.to_string()),
    })
}

pub fn installed() -> bool {
    dir().join(READY).is_file() && dir().join(PROGRAM).is_file()
}

pub async fn install(client: &reqwest::Client, cancel: &AtomicBool, on_bytes: &mut voice_download::OnBytes<'_>) -> Result<(), String> {
    let file = archive().ok_or("The program these models run in is not available for this system.")?;
    let dir = dir();
    voice_download::fetch(client, &file, &dir, cancel, on_bytes).await?;
    tauri::async_runtime::spawn_blocking(move || {
        let archive = dir.join(&file.path);
        unpack(&archive, &dir)?;
        let _ = std::fs::remove_file(&archive);
        std::fs::write(dir.join(READY), ID).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// The server, its libraries and its licence: not its other programs.
fn wanted(path: &str) -> Option<&str> {
    let name = path.trim_start_matches("./");
    let plain = !name.is_empty() && !name.contains(['/', '\\', ':']);
    (plain && (name == PROGRAM || name == "LICENSE" || name.ends_with(".dll") || name.ends_with(".dylib") || name.contains(".so"))).then_some(name)
}

fn unpack(archive: &Path, dir: &Path) -> Result<(), String> {
    let e = |e: std::io::Error| format!("{}: {e}", archive.display());
    let put = |name: &str, from: &mut dyn Read| -> Result<(), String> {
        let to = dir.join(name);
        let mut out = std::fs::File::create(&to).map_err(e)?;
        std::io::copy(from, &mut out).map_err(e)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&to, std::fs::Permissions::from_mode(0o755)).map_err(e)?;
        }
        Ok(())
    };
    let file = std::fs::File::open(archive).map_err(e)?;
    if archive.extension().is_some_and(|x| x == "zip") {
        let mut zip = zip::ZipArchive::new(file).map_err(|e| e.to_string())?;
        for i in 0..zip.len() {
            let mut entry = zip.by_index(i).map_err(|e| e.to_string())?;
            let path = entry.name().map_err(|e| e.to_string())?.into_owned();
            if let Some(name) = wanted(&path).filter(|_| entry.is_file()) {
                put(name, &mut entry)?;
            }
        }
    } else {
        for entry in tar::Archive::new(flate2::read::GzDecoder::new(file)).entries().map_err(e)? {
            let mut entry = entry.map_err(e)?;
            let path = entry.path().map_err(e)?.to_string_lossy().into_owned();
            if let Some(name) = wanted(&path).filter(|_| entry.header().entry_type().is_file()) {
                put(name, &mut entry)?;
            }
        }
    }
    if dir.join(PROGRAM).is_file() {
        Ok(())
    } else {
        Err(format!("'{PROGRAM}' is not in the archive."))
    }
}

// ---------------------------------------------------------------------------
// Running it
// ---------------------------------------------------------------------------

/// A voice model, as it is given to the engine.
#[derive(Clone)]
pub struct Model {
    pub id: &'static str,
    pub family: &'static str,
    pub file: PathBuf,
}

struct Running {
    child: Child,
    port: u16,
    gpu: bool,
    models: Vec<&'static str>,
    used: Instant,
}

static RUNNING: Mutex<Option<Running>> = Mutex::new(None);
/// One start at a time.
static STARTING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
/// Sentences being made.
static BUSY: AtomicUsize = AtomicUsize::new(0);
/// The graphics card failed: the processor, until CortX starts again.
static NO_GPU: AtomicBool = AtomicBool::new(false);

fn running() -> std::sync::MutexGuard<'static, Option<Running>> {
    RUNNING.lock().unwrap_or_else(|e| e.into_inner())
}

/// It leaves, and its memory with it. It starts again by itself when needed.
pub fn stop() {
    if let Some(mut r) = running().take() {
        let _ = r.child.kill();
        let _ = r.child.wait();
    }
}

pub fn command() -> Command {
    let dir = dir();
    let mut cmd = Command::new(dir.join(PROGRAM));
    cmd.current_dir(&dir).stdin(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    #[cfg(target_os = "linux")]
    cmd.env("LD_LIBRARY_PATH", &dir);
    cmd
}

/// Where it runs: a graphics card of its own, and which; else the processor.
/// A graphics chip within the processor is slower than the processor here.
pub fn device() -> Option<(&'static str, u64)> {
    static FOUND: OnceLock<Option<(&'static str, u64)>> = OnceLock::new();
    if NO_GPU.load(Ordering::SeqCst) {
        return None;
    }
    *FOUND.get_or_init(|| {
        if cfg!(all(target_os = "macos", target_arch = "aarch64")) {
            return Some(("metal", 0));
        }
        if !cfg!(windows) {
            return None;
        }
        let out = command().args(["--list-devices", "--json"]).output().ok()?;
        graphics_card(&String::from_utf8_lossy(&out.stdout)).map(|i| ("vulkan", i))
    })
}

fn graphics_card(listed: &str) -> Option<u64> {
    let list: Value = listed.lines().find_map(|l| serde_json::from_str(l).ok())?;
    let cards = list["devices"].as_array()?.iter().filter(|d| d["type"] == "gpu" && d["backend"] == "vulkan");
    cards.max_by_key(|d| d["memory"]["total_bytes"].as_u64()).and_then(|d| d["index"].as_u64())
}

/// It ends with CortX, even when CortX crashes.
#[cfg(windows)]
pub fn tie(child: &Child) {
    use std::os::windows::io::AsRawHandle;
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation, SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };
    /// Kept open until CortX ends: closing it is what ends the others.
    static JOB: OnceLock<Option<usize>> = OnceLock::new();
    let job = JOB.get_or_init(|| unsafe {
        let job = CreateJobObjectW(None, None).ok()?;
        let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        let size = std::mem::size_of_val(&limits) as u32;
        SetInformationJobObject(job, JobObjectExtendedLimitInformation, &limits as *const _ as *const _, size).ok()?;
        Some(job.0 as usize)
    });
    if let Some(job) = job {
        if let Err(e) = unsafe { AssignProcessToJobObject(HANDLE(*job as *mut _), HANDLE(child.as_raw_handle())) } {
            log::warn!("speech: the engine is not tied to CortX: {e}");
        }
    }
}
#[cfg(not(windows))]
pub fn tie(_: &Child) {}

/// Its port, once it answers. It knows every model there is, and loads one
/// when it is first asked for it.
async fn ready(models: &[Model]) -> Result<(u16, bool), String> {
    let _one = STARTING.lock().await;
    let ids: Vec<&'static str> = models.iter().map(|m| m.id).collect();
    if let Some(r) = running().as_mut() {
        if matches!(r.child.try_wait(), Ok(None)) && r.models == ids {
            r.used = Instant::now();
            return Ok((r.port, r.gpu));
        }
    }
    stop();
    let device = tauri::async_runtime::spawn_blocking(device).await.map_err(|e| e.to_string())?;
    let port = std::net::TcpListener::bind(("127.0.0.1", 0)).and_then(|l| l.local_addr()).map_err(|e| e.to_string())?.port();
    let (backend, index) = device.unwrap_or(("cpu", 0));
    // Half the processor at most: it speaks while your agents work.
    let threads = std::thread::available_parallelism().map_or(2, |n| (n.get() / 2).clamp(1, 8));
    let config = json!({
        "host": "127.0.0.1", "port": port, "backend": backend, "device": index, "threads": threads,
        "lazy_load": true, "cancel_on_disconnect": true, "ui": false,
        "models": models.iter().map(|m| json!({
            "id": m.id, "family": m.family, "path": m.file.to_string_lossy().replace('\\', "/"), "task": "tts", "mode": "streaming",
        })).collect::<Vec<_>>(),
    });
    let path = dir().join(format!("server-{port}.json"));
    std::fs::write(&path, config.to_string()).map_err(|e| e.to_string())?;
    let started = start(&path, port, device.is_some(), ids).await;
    let _ = std::fs::remove_file(&path);
    started?;
    rest_later();
    Ok((port, device.is_some()))
}

fn log_path() -> PathBuf {
    dir().join("engine.log")
}

async fn start(config: &Path, port: u16, gpu: bool, models: Vec<&'static str>) -> Result<(), String> {
    let log = std::fs::File::create(log_path()).map_err(|e| e.to_string())?;
    let mut cmd = command();
    // It frees its memory by itself too, should CortX not be there to stop it.
    cmd.arg("--config").arg(config).args(["--no-ui", "--idle-unload-ms", &REST.as_millis().to_string()]);
    cmd.stdout(log.try_clone().map_err(|e| e.to_string())?).stderr(log);
    let child = cmd.spawn().map_err(|e| format!("The voice engine does not start: {e}"))?;
    tie(&child);
    *running() = Some(Running { child, port, gpu, models, used: Instant::now() });
    let begun = Instant::now();
    loop {
        if client()?.get(format!("http://127.0.0.1:{port}/health")).send().await.is_ok_and(|r| r.status().is_success()) {
            return Ok(());
        }
        let ended = running().as_mut().is_none_or(|r| !matches!(r.child.try_wait(), Ok(None)));
        if ended || begun.elapsed() > Duration::from_secs(30) {
            stop();
            let said = std::fs::read_to_string(log_path()).unwrap_or_default();
            return Err(format!("The voice engine does not start: {}", said.lines().last().unwrap_or("no answer")));
        }
        tokio::time::sleep(Duration::from_millis(40)).await;
    }
}

/// Until it has left.
fn rest_later() {
    static WATCHED: AtomicBool = AtomicBool::new(false);
    if WATCHED.swap(true, Ordering::SeqCst) {
        return;
    }
    std::thread::spawn(|| loop {
        std::thread::sleep(Duration::from_secs(30));
        let idle = BUSY.load(Ordering::SeqCst) == 0 && running().as_ref().is_some_and(|r| r.used.elapsed() >= REST);
        if idle {
            stop();
        }
    });
}

/// Straight to this machine: never through a proxy.
fn client() -> Result<&'static reqwest::Client, String> {
    static CLIENT: OnceLock<Result<reqwest::Client, String>> = OnceLock::new();
    CLIENT.get_or_init(voice_download::local_client).as_ref().map_err(Clone::clone)
}

struct Busy;
impl Busy {
    fn new() -> Self {
        BUSY.fetch_add(1, Ordering::SeqCst);
        Self
    }
}
impl Drop for Busy {
    fn drop(&mut self) {
        BUSY.fetch_sub(1, Ordering::SeqCst);
        if let Some(r) = running().as_mut() {
            r.used = Instant::now();
        }
    }
}

/// Make `request` (the engine's own, a model of `models`) heard: `sound` gets
/// it as it is made, 16-bit mono at `RATE`, and says whether to go on.
pub async fn say(models: &[Model], request: Value, speed: f32, stop_it: &Notify, sound: &mut (dyn FnMut(Vec<u8>) -> bool + Send)) -> Result<(), String> {
    let _busy = Busy::new();
    let mut heard = false;
    let (gpu, failed) = match ready(models).await {
        Ok((port, gpu)) => match ask(port, &request, speed, stop_it, &mut heard, sound).await {
            Ok(()) => return Ok(()),
            Err(e) => (gpu, e),
        },
        Err(e) => (!NO_GPU.load(Ordering::SeqCst) && device().is_some(), e),
    };
    if !gpu || heard || failed == STOPPED {
        return Err(failed);
    }
    // Not enough memory on the card, a driver it does not like…
    log::warn!("speech: the graphics card failed ({failed}), using the processor");
    NO_GPU.store(true, Ordering::SeqCst);
    stop();
    let (port, _) = ready(models).await?;
    ask(port, &request, speed, stop_it, &mut heard, sound).await
}

async fn ask(port: u16, request: &Value, speed: f32, stop_it: &Notify, heard: &mut bool, sound: &mut (dyn FnMut(Vec<u8>) -> bool + Send)) -> Result<(), String> {
    let sent = client()?.post(format!("http://127.0.0.1:{port}/v1/audio/speech")).header("content-type", "application/json").body(request.to_string()).send();
    let answer = tokio::select! {
        r = sent => r.map_err(|e| e.to_string())?,
        _ = stop_it.notified() => return Err(STOPPED.into()),
    };
    if !answer.status().is_success() {
        let status = answer.status();
        return Err(format!("The voice engine answers {status}: {}", answer.text().await.unwrap_or_default()));
    }
    let mut stretch = Stretch::new(speed, RATE);
    let mut bytes = answer.bytes_stream();
    // A sample can be cut in two.
    let mut left: Option<u8> = None;
    loop {
        let next = tokio::select! {
            n = bytes.next() => n,
            _ = stop_it.notified() => return Err(STOPPED.into()),
        };
        let (out, over) = match next {
            Some(chunk) => (stretch.push(&samples(&mut left, &chunk.map_err(|e| e.to_string())?)), false),
            None => (stretch.finish(), true),
        };
        if !out.is_empty() {
            *heard = true;
            if !sound(out.iter().flat_map(|s| ((s.clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes()).collect()) {
                return Err(STOPPED.into());
            }
        }
        if over {
            return if *heard { Ok(()) } else { Err("The voice engine gave no sound.".into()) };
        }
    }
}

fn samples(left: &mut Option<u8>, chunk: &[u8]) -> Vec<f32> {
    let all: Vec<u8> = left.take().into_iter().chain(chunk.iter().copied()).collect();
    if all.len() % 2 == 1 {
        *left = all.last().copied();
    }
    all.chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]]) as f32 / 32768.0).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn only_what_it_needs_is_unpacked() {
        assert_eq!(wanted(&format!("./{PROGRAM}")), Some(PROGRAM));
        assert_eq!(wanted("libggml.so.0"), Some("libggml.so.0"));
        for other in ["./", "audiocpp_cli", "audiocpp_cli.exe", "tools/x.dll", "..\\x.dll", "../x.dll", "C:x.dll"] {
            assert_eq!(wanted(other), None, "{other}");
        }
        let dir = tempfile::tempdir().unwrap();
        let zip_path = dir.path().join("a.zip");
        let mut zip = zip::ZipWriter::new(std::fs::File::create(&zip_path).unwrap());
        for name in [PROGRAM, "ggml.dll", "tools/ggml-no.dll"] {
            zip.start_file(name, zip::write::SimpleFileOptions::default()).unwrap();
            zip.write_all(name.as_bytes()).unwrap();
        }
        zip.finish().unwrap();
        let tar_path = dir.path().join("a.tar.gz");
        let mut tar = tar::Builder::new(flate2::write::GzEncoder::new(std::fs::File::create(&tar_path).unwrap(), flate2::Compression::fast()));
        for name in [PROGRAM, "libggml.so.0", "audiocpp_cli"] {
            let mut h = tar::Header::new_gnu();
            h.set_size(name.len() as u64);
            h.set_mode(0o644);
            tar.append_data(&mut h, format!("./{name}"), name.as_bytes()).unwrap();
        }
        tar.into_inner().unwrap().finish().unwrap();
        for (path, library) in [(zip_path, "ggml.dll"), (tar_path, "libggml.so.0")] {
            let to = tempfile::tempdir().unwrap();
            unpack(&path, to.path()).unwrap();
            let mut there: Vec<String> = std::fs::read_dir(to.path()).unwrap().map(|f| f.unwrap().file_name().into_string().unwrap()).collect();
            there.sort();
            let mut want = vec![PROGRAM.to_string(), library.to_string()];
            want.sort();
            assert_eq!(there, want);
            assert_eq!(std::fs::read_to_string(to.path().join(PROGRAM)).unwrap(), PROGRAM);
        }
    }

    #[test]
    fn a_real_graphics_card_or_none() {
        let list = |types: &[(&str, u64)]| {
            let d: Vec<Value> = types.iter().enumerate().map(|(i, (t, m))| json!({"backend": "vulkan", "index": i, "type": t, "memory": {"total_bytes": m}})).collect();
            format!("ggml_vulkan: Found devices\n{}", json!({ "devices": d }))
        };
        assert_eq!(graphics_card(&list(&[("igpu", 32), ("gpu", 4), ("gpu", 16)])), Some(2));
        assert_eq!(graphics_card(&list(&[("igpu", 32)])), None);
        assert_eq!(graphics_card("nothing"), None);
    }

    #[test]
    fn samples_cut_in_two() {
        let mut left = None;
        let mut all = samples(&mut left, &[0, 64, 0]);
        all.extend(samples(&mut left, &[192]));
        assert_eq!((all, left), (vec![0.5, -0.5], None));
    }
}
