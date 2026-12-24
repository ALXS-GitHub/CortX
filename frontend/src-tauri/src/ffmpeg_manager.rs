//! ffmpeg for the Video utility, without asking anyone to install it.
//!
//! - **Which one runs**: an ffmpeg on the PATH first (the user's own, kept
//!   up to date by them), else CortX's own copy in `<data>/tools/ffmpeg`.
//! - **CortX's copy**: the static builds that `eugeneware/ffmpeg-static`
//!   publishes on GitHub (ffmpeg and ffprobe, gzipped, one per platform),
//!   pinned to one release. Downloaded in one click, inflated as it comes
//!   into `<name>.part`, then renamed; nothing is installed system-wide, and
//!   removing it is deleting that folder. The release publishes no
//!   checksums, so the SHA-256 of each file is computed while it is written
//!   and recorded beside it (`checksums.json`); the gzip CRC checks the
//!   transfer itself.
//! - **Running it**: the webview never spawns ffmpeg itself (`ffmpeg_run`):
//!   its error output streams back line by line (`ffmpeg-log`), `time=`
//!   becomes `ffmpeg-progress`, and a job can be stopped (`ffmpeg_cancel`).

use crate::commands::AppState;
use crate::theme_video::on_path;
use crate::voice_download::CANCELLED;
use futures_util::StreamExt;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::io::AsyncReadExt;

/// The `eugeneware/ffmpeg-static` release CortX downloads. Tagged for ffmpeg
/// 6.1.1; its Linux builds are John Van Sickle's release of the day (7.0.2),
/// so the version shown is always read from the binary.
pub const RELEASE_TAG: &str = "b6.1.1";
const RELEASE_BASE: &str = "https://github.com/eugeneware/ffmpeg-static/releases/download";
/// GitHub answers a release download with a redirect to its asset storage:
/// those hosts and no other.
const ALLOWED_HOSTS: &[&str] = &["github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com"];
const TOOLS: [&str; 2] = ["ffmpeg", "ffprobe"];

const INSTALL_EVENT: &str = "ffmpeg-install-progress";
const LOG_EVENT: &str = "ffmpeg-log";
const PROGRESS_EVENT: &str = "ffmpeg-progress";
/// How many of the last meaningful error lines `ffmpeg_run` gives back.
const TAIL_LINES: usize = 8;

/// The download (one at a time) and the jobs under way, by id.
#[derive(Default)]
pub struct FfmpegState {
    install: Mutex<Option<Arc<AtomicBool>>>,
    jobs: Mutex<HashMap<String, Arc<tokio::sync::Notify>>>,
}

#[derive(Serialize, Clone, Debug)]
pub struct FfmpegStatus {
    available: bool,
    /// `system` (on the PATH) or `managed` (CortX's copy), `None` when there is none.
    source: Option<&'static str>,
    path: Option<String>,
    /// e.g. `6.1.1`, or the raw build name when it has no number (`N-113000-g…`).
    version: Option<String>,
    /// CortX's copy is there (it may be there and unused, a system one winning).
    managed: bool,
    release: &'static str,
}

#[derive(Serialize, Clone)]
struct InstallProgress {
    downloaded: u64,
    total: Option<u64>,
    file: &'static str,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct LogEvent<'a> {
    job_id: &'a str,
    line: &'a str,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ProgressEvent<'a> {
    job_id: &'a str,
    seconds: f64,
}

#[derive(Serialize, Clone, Debug)]
pub struct RunOutcome {
    /// The exit code; `None` when it was killed (cancelled, or by a signal).
    code: Option<i32>,
    /// The last error lines, without the progress lines.
    stderr_tail: String,
    cancelled: bool,
}

// ---------------------------------------------------------------------------
// Pure parts
// ---------------------------------------------------------------------------

/// The `<platform>-<arch>` part of the asset names, for Rust's `OS` and
/// `ARCH`. Windows on ARM takes the x64 build, which runs under emulation.
pub(crate) fn platform_key(os: &str, arch: &str) -> Option<&'static str> {
    Some(match (os, arch) {
        ("windows", "x86_64" | "aarch64") => "win32-x64",
        ("macos", "aarch64") => "darwin-arm64",
        ("macos", "x86_64") => "darwin-x64",
        ("linux", "x86_64") => "linux-x64",
        ("linux", "aarch64") => "linux-arm64",
        ("linux", "x86") => "linux-ia32",
        ("linux", "arm") => "linux-arm",
        _ => return None,
    })
}

/// e.g. `ffprobe-linux-x64.gz`.
pub(crate) fn asset_name(tool: &str, os: &str, arch: &str) -> Option<String> {
    platform_key(os, arch).map(|key| format!("{tool}-{key}.gz"))
}

fn asset_url(tool: &str) -> Result<String, String> {
    let name = asset_name(tool, std::env::consts::OS, std::env::consts::ARCH)
        .ok_or_else(|| format!("No ready-made ffmpeg for this system ({} {}).", std::env::consts::OS, std::env::consts::ARCH))?;
    Ok(format!("{RELEASE_BASE}/{RELEASE_TAG}/{name}"))
}

fn host_allowed(url: &reqwest::Url) -> bool {
    url.scheme() == "https" && url.host_str().is_some_and(|h| ALLOWED_HOSTS.contains(&h))
}

/// The seconds of a progress line's `time=` (`time=00:01:02.50` → 62.5);
/// `None` without one, or with `time=N/A`.
pub(crate) fn parse_time(line: &str) -> Option<f64> {
    let at = line.rfind("time=")?;
    let value = line[at + 5..].split_whitespace().next()?;
    parse_clock(value)
}

/// `hh:mm:ss.xx` (or `mm:ss`, or plain seconds) in seconds.
pub(crate) fn parse_clock(value: &str) -> Option<f64> {
    let value = value.trim();
    if value.is_empty() || value.starts_with('-') {
        return None;
    }
    let mut seconds = 0.0;
    for part in value.split(':') {
        let n: f64 = part.parse().ok()?;
        if !n.is_finite() || n < 0.0 {
            return None;
        }
        seconds = seconds * 60.0 + n;
    }
    Some(seconds)
}

/// A stats line (`frame=  120 fps= 60 … time=… speed=2x`): the progress, not
/// something worth keeping in an error message.
fn is_stats_line(line: &str) -> bool {
    let l = line.trim_start();
    (l.starts_with("frame=") || l.starts_with("size=")) && l.contains("time=")
}

/// The version from `ffmpeg -version`'s first line: `ffmpeg version
/// 6.1.1-static https://…` → `6.1.1`, `n6.1.1` → `6.1.1`; a build with no
/// number (`N-113000-g…`, `git-2024-…`) keeps its name.
pub(crate) fn parse_version(output: &str) -> Option<String> {
    let first = output.lines().find(|l| !l.trim().is_empty())?;
    let at = first.find(" version ")?;
    let raw = first[at + 9..].split_whitespace().next()?;
    let trimmed = raw.strip_prefix('n').filter(|r| r.starts_with(|c: char| c.is_ascii_digit())).unwrap_or(raw);
    let number: String = trimmed.chars().take_while(|c| c.is_ascii_digit() || *c == '.').collect();
    let number = number.trim_end_matches('.');
    Some(if number.is_empty() { raw.to_string() } else { number.to_string() })
}

/// `Duration: 00:00:10.52, start: …` out of `ffmpeg -i`'s banner, when there
/// is no ffprobe to ask.
pub(crate) fn parse_banner_duration(banner: &str) -> Option<f64> {
    let at = banner.find("Duration: ")?;
    let value = banner[at + 10..].split(',').next()?;
    parse_clock(value)
}

/// Splits what a program writes into lines, on `\n` and on `\r` (ffmpeg
/// rewrites its progress line in place with a carriage return).
#[derive(Default)]
pub(crate) struct LineSplitter {
    pending: Vec<u8>,
}

impl LineSplitter {
    pub(crate) fn push(&mut self, bytes: &[u8], mut on_line: impl FnMut(&str)) {
        for &b in bytes {
            if b == b'\n' || b == b'\r' {
                self.flush(&mut on_line);
            } else {
                self.pending.push(b);
            }
        }
    }

    pub(crate) fn flush(&mut self, on_line: &mut impl FnMut(&str)) {
        if self.pending.is_empty() {
            return;
        }
        let line = String::from_utf8_lossy(&self.pending).into_owned();
        self.pending.clear();
        if !line.trim().is_empty() {
            on_line(&line);
        }
    }
}

// ---------------------------------------------------------------------------
// Where things are
// ---------------------------------------------------------------------------

fn managed_dir(app_dir: &Path) -> PathBuf {
    app_dir.join("tools").join("ffmpeg")
}

fn exe_name(tool: &str) -> String {
    if cfg!(windows) {
        format!("{tool}.exe")
    } else {
        tool.to_string()
    }
}

fn managed_exe(app_dir: &Path, tool: &str) -> Option<PathBuf> {
    let p = managed_dir(app_dir).join(exe_name(tool));
    p.is_file().then_some(p)
}

/// The program to run for `tool`: the PATH's, else CortX's.
fn resolve(app_dir: &Path, tool: &str) -> Option<(PathBuf, &'static str)> {
    on_path(tool).map(|p| (p, "system")).or_else(|| managed_exe(app_dir, tool).map(|p| (p, "managed")))
}

fn command(exe: &Path) -> tokio::process::Command {
    let mut cmd = tokio::process::Command::new(exe);
    cmd.stdin(Stdio::null()).kill_on_drop(true);
    #[cfg(windows)]
    cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
    cmd
}

/// `<exe> -version`'s version, or `None` when it does not run.
async fn version_of(exe: &Path) -> Option<String> {
    let mut cmd = command(exe);
    cmd.arg("-version").stdout(Stdio::piped()).stderr(Stdio::null());
    let out = tokio::time::timeout(Duration::from_secs(15), cmd.output()).await.ok()?.ok()?;
    if !out.status.success() {
        return None;
    }
    parse_version(&String::from_utf8_lossy(&out.stdout))
}

fn app_dir(state: &AppState) -> PathBuf {
    state.storage.app_dir().to_path_buf()
}

// ---------------------------------------------------------------------------
// Status, install, removal
// ---------------------------------------------------------------------------

/// Which ffmpeg the Video utility would run, and its version.
#[tauri::command]
pub async fn ffmpeg_status(state: State<'_, AppState>) -> Result<FfmpegStatus, String> {
    let dir = app_dir(&state);
    let managed = managed_exe(&dir, "ffmpeg");
    let mut candidates: Vec<(PathBuf, &'static str)> = Vec::new();
    if let Some(p) = on_path("ffmpeg") {
        candidates.push((p, "system"));
    }
    if let Some(p) = managed.clone() {
        candidates.push((p, "managed"));
    }
    // One on the PATH that does not run (a broken shim) gives way to CortX's.
    for (path, source) in candidates {
        if let Some(version) = version_of(&path).await {
            return Ok(FfmpegStatus {
                available: true,
                source: Some(source),
                path: Some(path.to_string_lossy().into_owned()),
                version: Some(version),
                managed: managed.is_some(),
                release: RELEASE_TAG,
            });
        }
    }
    Ok(FfmpegStatus { available: false, source: None, path: None, version: None, managed: managed.is_some(), release: RELEASE_TAG })
}

fn client() -> Result<reqwest::Client, String> {
    // reqwest without a TLS provider of its own (the updater's set): ring.
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    reqwest::Client::builder()
        .user_agent(concat!("CortX/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(20))
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() > 5 {
                attempt.error("too many redirects")
            } else if host_allowed(attempt.url()) {
                attempt.follow()
            } else {
                let host = attempt.url().host_str().unwrap_or_default().to_string();
                attempt.error(format!("redirected to an unexpected host ({host})"))
            }
        }))
        .build()
        .map_err(|e| e.to_string())
}

/// What CortX's copy weighs to download (both files, compressed), when
/// GitHub says; `None` otherwise.
#[tauri::command]
pub async fn ffmpeg_download_size() -> Result<Option<u64>, String> {
    let client = client()?;
    let mut total = 0;
    for tool in TOOLS {
        let resp = client.head(asset_url(tool)?).send().await.map_err(|e| e.to_string())?;
        if !resp.status().is_success() {
            return Ok(None);
        }
        let Some(len) = resp.headers().get(reqwest::header::CONTENT_LENGTH).and_then(|v| v.to_str().ok()).and_then(|v| v.parse::<u64>().ok()) else {
            return Ok(None);
        };
        total += len;
    }
    Ok(Some(total))
}

/// A writer that hashes and counts what goes through it.
struct HashingFile {
    file: std::fs::File,
    hasher: Sha256,
    written: u64,
}

impl Write for HashingFile {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        let n = self.file.write(buf)?;
        self.hasher.update(&buf[..n]);
        self.written += n as u64;
        Ok(n)
    }
    fn flush(&mut self) -> std::io::Result<()> {
        self.file.flush()
    }
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Download one gzipped tool into `part`, inflated as it comes; `on_progress`
/// gets the compressed bytes so far and the total. Its sha256 and size.
async fn fetch_tool(
    client: &reqwest::Client,
    tool: &'static str,
    part: &Path,
    cancel: &AtomicBool,
    on_progress: &mut (dyn FnMut(u64, Option<u64>) + Send),
) -> Result<(String, u64), String> {
    let url = asset_url(tool)?;
    let resp = client.get(&url).send().await.map_err(|e| format!("{tool}: {e}"))?;
    if !host_allowed(resp.url()) {
        return Err(format!("{tool}: unexpected download host."));
    }
    if !resp.status().is_success() {
        return Err(format!("{tool}: HTTP {}", resp.status()));
    }
    let total = resp.content_length();
    let file = std::fs::File::create(part).map_err(|e| e.to_string())?;
    let mut inflater = flate2::write::GzDecoder::new(HashingFile { file, hasher: Sha256::new(), written: 0 });
    let mut downloaded = 0u64;
    on_progress(0, total);
    let mut stream = resp.bytes_stream();
    while let Some(chunk) = stream.next().await {
        if cancel.load(Ordering::Relaxed) {
            return Err(CANCELLED.into());
        }
        let chunk = chunk.map_err(|e| format!("{tool}: {e}"))?;
        inflater.write_all(&chunk).map_err(|e| format!("{tool}: {e}"))?;
        downloaded += chunk.len() as u64;
        on_progress(downloaded, total);
    }
    // Checks the gzip trailer: its CRC and length.
    let mut sink = inflater.finish().map_err(|e| format!("{tool}: the download is damaged ({e})."))?;
    sink.flush().map_err(|e| e.to_string())?;
    if sink.written == 0 {
        return Err(format!("{tool}: the download is empty."));
    }
    Ok((hex(sink.hasher.finalize().as_slice()), sink.written))
}

#[derive(Serialize)]
struct ChecksumEntry {
    file: String,
    sha256: String,
    size: u64,
}

#[derive(Serialize)]
struct Checksums {
    release: &'static str,
    source: String,
    files: Vec<ChecksumEntry>,
}

async fn install(app: &AppHandle, dir: &Path, cancel: &AtomicBool) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let client = client()?;
    let mut parts = Vec::new();
    let mut entries = Vec::new();
    for tool in TOOLS {
        let dest = dir.join(exe_name(tool));
        let part = dir.join(format!("{}.part", exe_name(tool)));
        let mut last = Instant::now() - Duration::from_secs(1);
        let mut on_progress = |downloaded: u64, total: Option<u64>| {
            let finished = total == Some(downloaded);
            if finished || last.elapsed() >= Duration::from_millis(150) {
                last = Instant::now();
                let _ = app.emit(INSTALL_EVENT, InstallProgress { downloaded, total, file: tool });
            }
        };
        match fetch_tool(&client, tool, &part, cancel, &mut on_progress).await {
            Ok((sha256, size)) => {
                entries.push(ChecksumEntry { file: exe_name(tool), sha256, size });
                parts.push((part, dest));
            }
            Err(e) => {
                let _ = std::fs::remove_file(&part);
                for (p, _) in &parts {
                    let _ = std::fs::remove_file(p);
                }
                return Err(e);
            }
        }
    }
    // Both there: only now do they take their names.
    for (part, dest) in &parts {
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(part, std::fs::Permissions::from_mode(0o755)).map_err(|e| e.to_string())?;
        }
        let _ = std::fs::remove_file(dest);
        std::fs::rename(part, dest).map_err(|e| e.to_string())?;
    }
    let record = Checksums { release: RELEASE_TAG, source: format!("{RELEASE_BASE}/{RELEASE_TAG}"), files: entries };
    let json = serde_json::to_string_pretty(&record).map_err(|e| e.to_string())?;
    std::fs::write(dir.join("checksums.json"), json).map_err(|e| e.to_string())?;
    // A binary that does not start here (wrong build, blocked) is no install.
    let exe = dir.join(exe_name("ffmpeg"));
    if version_of(&exe).await.is_none() {
        let _ = std::fs::remove_dir_all(dir);
        return Err("The downloaded ffmpeg does not start on this system.".into());
    }
    Ok(())
}

/// Download CortX's own ffmpeg and ffprobe (`ffmpeg-install-progress` events
/// as it goes), then the status. Already there: the status straight away.
#[tauri::command]
pub async fn ffmpeg_install(app: AppHandle, state: State<'_, AppState>, ffmpeg: State<'_, FfmpegState>) -> Result<FfmpegStatus, String> {
    let dir = managed_dir(&app_dir(&state));
    let complete = TOOLS.iter().all(|t| dir.join(exe_name(t)).is_file());
    if !complete {
        let cancel = {
            let mut slot = ffmpeg.install.lock().unwrap();
            if slot.is_some() {
                return Err("ffmpeg is already being downloaded.".into());
            }
            let cancel = Arc::new(AtomicBool::new(false));
            *slot = Some(cancel.clone());
            cancel
        };
        let result = install(&app, &dir, &cancel).await;
        *ffmpeg.install.lock().unwrap() = None;
        if let Err(e) = result {
            if e != CANCELLED {
                log::warn!("ffmpeg download: {e}");
            }
            return Err(e);
        }
    }
    ffmpeg_status(state).await
}

/// Stop the download under way (`ffmpeg_install` then fails with `Cancelled.`).
#[tauri::command]
pub fn ffmpeg_install_cancel(ffmpeg: State<'_, FfmpegState>) {
    if let Some(cancel) = ffmpeg.install.lock().unwrap().as_ref() {
        cancel.store(true, Ordering::Relaxed);
    }
}

/// Delete CortX's copy (a system ffmpeg is never touched), then the status.
#[tauri::command]
pub async fn ffmpeg_remove(state: State<'_, AppState>, ffmpeg: State<'_, FfmpegState>) -> Result<FfmpegStatus, String> {
    if ffmpeg.install.lock().unwrap().is_some() {
        return Err("ffmpeg is being downloaded.".into());
    }
    let dir = managed_dir(&app_dir(&state));
    if dir.exists() {
        std::fs::remove_dir_all(&dir).map_err(|e| format!("Could not remove {}: {e}", dir.display()))?;
    }
    ffmpeg_status(state).await
}

// ---------------------------------------------------------------------------
// Running
// ---------------------------------------------------------------------------

/// Run ffmpeg (the PATH's, else CortX's) with `args`, never through a shell.
/// Each line of its error output is an `ffmpeg-log` event, its `time=` an
/// `ffmpeg-progress` one; `ffmpeg_cancel` with the same `job_id` kills it.
/// `output`, when given and not there yet, is deleted if the run fails or
/// is cancelled.
#[tauri::command]
pub async fn ffmpeg_run(
    app: AppHandle,
    state: State<'_, AppState>,
    ffmpeg: State<'_, FfmpegState>,
    args: Vec<String>,
    job_id: String,
    output: Option<String>,
) -> Result<RunOutcome, String> {
    let (exe, _) = resolve(&app_dir(&state), "ffmpeg").ok_or("ffmpeg is not installed.")?;
    // A file this run creates and does not finish goes: no half-written GIF left behind.
    let fresh_output = output.map(PathBuf::from).filter(|p| !p.exists());
    let stop = Arc::new(tokio::sync::Notify::new());
    {
        let mut jobs = ffmpeg.jobs.lock().unwrap();
        if jobs.contains_key(&job_id) {
            return Err(format!("A job {job_id} is already running."));
        }
        jobs.insert(job_id.clone(), stop.clone());
    }
    let result = run_job(&app, &exe, &args, &job_id, &stop).await;
    ffmpeg.jobs.lock().unwrap().remove(&job_id);
    let finished = matches!(&result, Ok(o) if o.code == Some(0));
    if let (false, Some(file)) = (finished, &fresh_output) {
        let _ = std::fs::remove_file(file);
    }
    result
}

async fn run_job(app: &AppHandle, exe: &Path, args: &[String], job_id: &str, stop: &tokio::sync::Notify) -> Result<RunOutcome, String> {
    let mut cmd = command(exe);
    cmd.args(args).stdout(Stdio::null()).stderr(Stdio::piped());
    let mut child = cmd.spawn().map_err(|e| format!("{}: {e}", exe.display()))?;
    let mut stderr = child.stderr.take().ok_or("no error output")?;
    let mut splitter = LineSplitter::default();
    let mut tail: Vec<String> = Vec::new();
    let mut last_progress = Instant::now() - Duration::from_secs(1);
    let mut on_line = |line: &str| {
        let _ = app.emit(LOG_EVENT, LogEvent { job_id, line });
        if let Some(seconds) = parse_time(line) {
            if last_progress.elapsed() >= Duration::from_millis(200) {
                last_progress = Instant::now();
                let _ = app.emit(PROGRESS_EVENT, ProgressEvent { job_id, seconds });
            }
        }
        if !is_stats_line(line) {
            tail.push(line.to_string());
            if tail.len() > TAIL_LINES {
                tail.remove(0);
            }
        }
    };
    let mut buf = vec![0u8; 8192];
    let mut cancelled = false;
    loop {
        let read = tokio::select! {
            read = stderr.read(&mut buf) => Some(read),
            _ = stop.notified() => None,
        };
        match read {
            Some(Ok(0) | Err(_)) => break,
            Some(Ok(n)) => splitter.push(&buf[..n], &mut on_line),
            None => {
                cancelled = true;
                let _ = child.kill().await;
                break;
            }
        }
    }
    splitter.flush(&mut on_line);
    let status = child.wait().await.map_err(|e| e.to_string())?;
    let code = if cancelled { None } else { status.code() };
    Ok(RunOutcome { code, stderr_tail: tail.join("\n"), cancelled })
}

/// Kill the ffmpeg of `job_id`; nothing when it is not running.
#[tauri::command]
pub fn ffmpeg_cancel(ffmpeg: State<'_, FfmpegState>, job_id: String) {
    if let Some(stop) = ffmpeg.jobs.lock().unwrap().get(&job_id) {
        // `notify_one` keeps the permit if the job is not waiting yet.
        stop.notify_one();
    }
}

/// ffprobe's JSON (`-show_format -show_streams`) for a media file: its
/// duration, size, streams. Without any ffprobe (a system ffmpeg alone), the
/// duration out of ffmpeg's banner, as `{ "format": { "duration": "…" } }`.
#[tauri::command]
pub async fn ffprobe_json(state: State<'_, AppState>, path: String) -> Result<serde_json::Value, String> {
    let dir = app_dir(&state);
    if let Some((probe, _)) = resolve(&dir, "ffprobe") {
        let mut cmd = command(&probe);
        cmd.args(["-v", "error", "-print_format", "json", "-show_format", "-show_streams", "--"]).arg(&path);
        cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
        let out = tokio::time::timeout(Duration::from_secs(30), cmd.output()).await.map_err(|_| "ffprobe took too long.")?.map_err(|e| e.to_string())?;
        if !out.status.success() {
            let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
            return Err(if err.is_empty() { format!("ffprobe failed ({})", out.status) } else { err });
        }
        return serde_json::from_slice(&out.stdout).map_err(|e| e.to_string());
    }
    let (exe, _) = resolve(&dir, "ffmpeg").ok_or("ffmpeg is not installed.")?;
    let mut cmd = command(&exe);
    // No output: ffmpeg prints the input's description, then exits with an error.
    cmd.args(["-hide_banner", "-i"]).arg(&path).stdout(Stdio::null()).stderr(Stdio::piped());
    let out = tokio::time::timeout(Duration::from_secs(30), cmd.output()).await.map_err(|_| "ffmpeg took too long.")?.map_err(|e| e.to_string())?;
    let banner = String::from_utf8_lossy(&out.stderr);
    let size = std::fs::metadata(&path).map(|m| m.len()).ok();
    Ok(serde_json::json!({
        "format": {
            "duration": parse_banner_duration(&banner).map(|d| d.to_string()),
            "size": size.map(|s| s.to_string()),
        },
        "streams": [],
    }))
}

/// Let the webview play a video picked in the utility (the asset protocol's
/// scope is empty until a file is allowed on it).
#[tauri::command]
pub fn ffmpeg_allow_preview(app: AppHandle, path: String) -> Result<(), String> {
    let file = Path::new(&path);
    if !file.is_file() {
        return Err(format!("Not a file: {path}"));
    }
    app.asset_protocol_scope().allow_file(file).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_platform_gets_its_asset() {
        assert_eq!(asset_name("ffmpeg", "windows", "x86_64").as_deref(), Some("ffmpeg-win32-x64.gz"));
        assert_eq!(asset_name("ffprobe", "windows", "aarch64").as_deref(), Some("ffprobe-win32-x64.gz"));
        assert_eq!(asset_name("ffmpeg", "macos", "aarch64").as_deref(), Some("ffmpeg-darwin-arm64.gz"));
        assert_eq!(asset_name("ffmpeg", "macos", "x86_64").as_deref(), Some("ffmpeg-darwin-x64.gz"));
        assert_eq!(asset_name("ffmpeg", "linux", "x86_64").as_deref(), Some("ffmpeg-linux-x64.gz"));
        assert_eq!(asset_name("ffprobe", "linux", "aarch64").as_deref(), Some("ffprobe-linux-arm64.gz"));
        assert_eq!(asset_name("ffmpeg", "linux", "arm").as_deref(), Some("ffmpeg-linux-arm.gz"));
        assert_eq!(asset_name("ffmpeg", "windows", "x86"), None);
        assert_eq!(asset_name("ffmpeg", "freebsd", "x86_64"), None);
        // The one this build runs on, wherever CI runs it.
        assert!(asset_url("ffmpeg").unwrap().starts_with("https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-"));
    }

    #[test]
    fn only_github_hosts_are_followed() {
        let ok = |u: &str| host_allowed(&reqwest::Url::parse(u).unwrap());
        assert!(ok("https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-linux-x64.gz"));
        assert!(ok("https://objects.githubusercontent.com/github-production-release-asset/1"));
        assert!(ok("https://release-assets.githubusercontent.com/github-production-release-asset/1"));
        assert!(!ok("http://github.com/x"));
        assert!(!ok("https://evil.example.com/github.com"));
        assert!(!ok("https://github.com.evil.example/x"));
    }

    #[test]
    fn time_is_read_from_progress_lines() {
        let line = "frame=  240 fps=120 q=-0.0 size=    1024kB time=00:01:02.50 bitrate= 134.2kbits/s speed=4.01x";
        assert_eq!(parse_time(line), Some(62.5));
        assert_eq!(parse_time("size=     256kB time=01:00:00.00 bitrate=N/A"), Some(3600.0));
        assert_eq!(parse_time("frame=    0 fps=0.0 q=0.0 size=       0kB time=N/A bitrate=N/A"), None);
        assert_eq!(parse_time("frame=    1 time=-00:00:00.04 bitrate=N/A"), None);
        assert_eq!(parse_time("Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'a.mp4':"), None);
        assert!(is_stats_line(line));
        assert!(!is_stats_line("Conversion failed!"));
    }

    #[test]
    fn clocks_and_banner_durations() {
        assert_eq!(parse_clock("1:30"), Some(90.0));
        assert_eq!(parse_clock("12.5"), Some(12.5));
        assert_eq!(parse_clock("00:00:10.52"), Some(10.52));
        assert_eq!(parse_clock("N/A"), None);
        assert_eq!(parse_clock(""), None);
        let banner = "Input #0, matroska,webm, from 'a.webm':\n  Duration: 00:02:03.40, start: 0.000000, bitrate: 1200 kb/s\n";
        assert_eq!(parse_banner_duration(banner), Some(123.4));
        assert_eq!(parse_banner_duration("  Duration: N/A, bitrate: N/A"), None);
    }

    #[test]
    fn versions_are_shortened() {
        assert_eq!(parse_version("ffmpeg version 6.1.1-static https://johnvansickle.com/ffmpeg/  Copyright (c) 2000-2023").as_deref(), Some("6.1.1"));
        assert_eq!(parse_version("ffmpeg version 6.1.1-essentials_build-www.gyan.dev Copyright (c) 2000-2023").as_deref(), Some("6.1.1"));
        assert_eq!(parse_version("ffmpeg version n7.0 Copyright (c) 2000-2024 the FFmpeg developers").as_deref(), Some("7.0"));
        assert_eq!(parse_version("\nffmpeg version 4.4.2-0ubuntu0.22.04.1 Copyright").as_deref(), Some("4.4.2"));
        assert_eq!(parse_version("ffmpeg version N-113000-g1234abcd Copyright").as_deref(), Some("N-113000-g1234abcd"));
        assert_eq!(parse_version("ffprobe version 6.1 Copyright").as_deref(), Some("6.1"));
        assert_eq!(parse_version("not ffmpeg"), None);
    }

    /// The real download of this platform's build (network): `cargo test
    /// -p cortx-app --lib ffmpeg_manager -- --ignored`, into
    /// `CORTX_FFMPEG_TEST_DIR` (a temporary folder otherwise, deleted after).
    #[test]
    #[ignore]
    fn the_release_downloads_and_runs() {
        let dir = std::env::var_os("CORTX_FFMPEG_TEST_DIR").map(PathBuf::from).unwrap_or_else(|| std::env::temp_dir().join(format!("cortx-ffmpeg-{}", std::process::id())));
        std::fs::create_dir_all(&dir).unwrap();
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        let client = client().unwrap();
        let cancel = AtomicBool::new(false);
        let exe = dir.join(exe_name("ffmpeg"));
        let mut seen = (0, None);
        let (sha, size) = rt.block_on(fetch_tool(&client, "ffmpeg", &exe, &cancel, &mut |d, t| seen = (d, t))).unwrap();
        println!("ffmpeg: {size} bytes, sha256 {sha}, {} compressed", seen.0);
        assert_eq!(Some(seen.0), seen.1);
        assert!(size > seen.0);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&exe, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        let version = rt.block_on(version_of(&exe));
        println!("version: {version:?}");
        assert!(version.is_some());
        if std::env::var_os("CORTX_FFMPEG_TEST_DIR").is_none() {
            let _ = std::fs::remove_dir_all(&dir);
        }
    }

    #[test]
    fn lines_split_on_carriage_returns_too() {
        let mut s = LineSplitter::default();
        let mut lines = Vec::new();
        s.push(b"Input #0\nframe=1 time=00:00:01.00\rframe=2 ti", |l| lines.push(l.to_string()));
        s.push(b"me=00:00:02.00\r\n\nConversion failed!", |l| lines.push(l.to_string()));
        s.flush(&mut |l: &str| lines.push(l.to_string()));
        assert_eq!(lines, ["Input #0", "frame=1 time=00:00:01.00", "frame=2 time=00:00:02.00", "Conversion failed!"]);
    }
}
