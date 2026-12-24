//! Video wallpapers (`cortx.video` of a terminal theme).
//!
//! - **A file**: its path resolved (the themes folder, then CortX's data
//!   folder, or absolute) and allowed on the asset protocol, so the webview
//!   streams it with range requests — a video is never read whole into
//!   memory.
//! - **A YouTube video**: downloaded with yt-dlp (its official standalone
//!   build, fetched once into `<data>/tools`; one on the PATH when that
//!   fails), the picture alone in H.264 up to 1080p, and its sound apart,
//!   only once the sound is on — there is no ffmpeg to merge them, so the
//!   page plays the two together. **One** video is kept at a time: preparing
//!   another deletes it and stops its download.

use crate::commands::AppState;
use crate::voice_download;
use cortx_core::terminal::themes::youtube_id;
use cortx_core::voice::VoiceFile;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, BufReader};

/// The YouTube download under way, if any.
#[derive(Default)]
pub struct ThemeVideoState {
    job: Mutex<Option<Job>>,
}

struct Job {
    id: String,
    audio: bool,
    cancel: Arc<AtomicBool>,
}

/// What the wallpaper plays.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct VideoSource {
    /// The picture to play (an absolute path, allowed on the asset protocol), once it is there.
    video: Option<String>,
    /// Its sound, apart (YouTube with the sound on), once it is there.
    audio: Option<String>,
    /// A YouTube download is under way: `theme-video` events say how far, then `done`.
    downloading: bool,
    youtube_id: Option<String>,
}

/// `theme-video`: how a YouTube download goes.
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct VideoEvent {
    id: String,
    /// `tool` (yt-dlp itself), `video` or `audio`.
    stage: &'static str,
    percent: Option<f32>,
    /// `running`, `done`, `error` or `cancelled`.
    state: &'static str,
    error: Option<String>,
}

const EVENT: &str = "theme-video";
const PROGRESS_MARK: &str = "cortx-progress ";
/// H.264 (every webview plays it) up to 1080p; anything playable otherwise.
const VIDEO_FORMAT: &str = "bv[vcodec^=avc1][height<=1080]/bv[ext=mp4][height<=1080]/bv[ext=mp4]/b[ext=mp4]/bv/b";
const AUDIO_FORMAT: &str = "ba[ext=m4a]/ba[acodec^=mp4a]/ba";

fn youtube_dir(app_dir: &Path) -> PathBuf {
    app_dir.join("terminal").join("videos").join("youtube")
}

fn tools_dir(app_dir: &Path) -> PathBuf {
    app_dir.join("tools")
}

/// A file's path, relative to the themes folder, then the data folder, or absolute.
pub fn resolve_local(themes_dir: &Path, app_dir: &Path, raw: &str) -> Option<PathBuf> {
    let raw = raw.trim();
    if raw.is_empty() {
        return None;
    }
    let p = Path::new(raw);
    if p.is_absolute() {
        return p.is_file().then(|| p.to_path_buf());
    }
    [themes_dir.join(p), app_dir.join(p)].into_iter().find(|c| c.is_file())
}

/// The downloaded `<id>.<kind>.<ext>` in `dir` (not a partial one).
fn find_download(dir: &Path, id: &str, kind: &str) -> Option<PathBuf> {
    let prefix = format!("{id}.{kind}.");
    std::fs::read_dir(dir).ok()?.flatten().map(|e| e.path()).find(|p| {
        let name = p.file_name().and_then(|n| n.to_str()).unwrap_or_default();
        name.starts_with(&prefix) && !name.ends_with(".part") && !name.ends_with(".ytdl") && !name.contains(".temp.")
    })
}

fn allow(app: &AppHandle, file: &Path) -> Result<(), String> {
    app.asset_protocol_scope().allow_file(file).map_err(|e| e.to_string())
}

fn path_string(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}

/// What a theme's wallpaper video plays, or `None` when it has none. A
/// YouTube video not downloaded yet starts downloading (`downloading`);
/// call again on its `done` event.
#[tauri::command]
pub async fn theme_video_source(
    app: AppHandle,
    state: State<'_, AppState>,
    videos: State<'_, ThemeVideoState>,
    name: String,
    audio: bool,
) -> Result<Option<VideoSource>, String> {
    let store = cortx_core::terminal::ThemeStore::new(&state.storage.terminal_dir());
    let Some(theme) = store.get(&name) else { return Ok(None) };
    let Some(video) = theme.cortx.as_ref().and_then(|c| c.video.clone()) else { return Ok(None) };
    let app_dir = state.storage.app_dir().to_path_buf();
    if let Some(raw) = video.path.as_deref().filter(|p| !p.trim().is_empty()) {
        let file = resolve_local(store.dir(), &app_dir, raw).ok_or_else(|| format!("Video not found: {raw}"))?;
        allow(&app, &file)?;
        return Ok(Some(VideoSource { video: Some(path_string(&file)), audio: None, downloading: false, youtube_id: None }));
    }
    let Some(link) = video.youtube.as_deref().filter(|y| !y.trim().is_empty()) else { return Ok(None) };
    let id = youtube_id(link).ok_or_else(|| format!("Not a YouTube video link: {link}"))?;
    let dir = youtube_dir(&app_dir);
    let found_video = find_download(&dir, &id, "video");
    let found_audio = if audio { find_download(&dir, &id, "audio") } else { None };
    let downloading = found_video.is_none() || (audio && found_audio.is_none());
    if downloading {
        start_job(&app, &videos, &id, audio, app_dir);
    }
    for f in [&found_video, &found_audio].into_iter().flatten() {
        allow(&app, f)?;
    }
    Ok(Some(VideoSource {
        video: found_video.as_deref().map(path_string),
        audio: found_audio.as_deref().map(path_string),
        downloading,
        youtube_id: Some(id),
    }))
}

/// A theme's YouTube thumbnail, saved to a temporary file (the theme
/// studio takes it as the wallpaper's picture: its poster and its preview).
#[tauri::command]
pub async fn youtube_thumbnail(link: String) -> Result<String, String> {
    let id = youtube_id(&link).ok_or_else(|| format!("Not a YouTube video link: {link}"))?;
    let client = voice_download::client()?;
    let mut last = String::new();
    for size in ["maxresdefault", "sddefault", "hqdefault"] {
        let url = format!("https://i.ytimg.com/vi/{id}/{size}.jpg");
        match client.get(&url).send().await {
            Ok(r) if r.status().is_success() => {
                let bytes = r.bytes().await.map_err(|e| e.to_string())?;
                let path = std::env::temp_dir().join(format!("cortx-youtube-{id}.jpg"));
                std::fs::write(&path, &bytes).map_err(|e| e.to_string())?;
                return Ok(path_string(&path));
            }
            Ok(r) => last = format!("{url}: {}", r.status()),
            Err(e) => last = e.to_string(),
        }
    }
    Err(last)
}

/// A video file's path as a theme writes it: relative to the themes folder
/// or to CortX's data folder when it is inside one, absolute otherwise. The
/// file (chosen by you in the theme studio) may be played from then on.
#[tauri::command]
pub fn theme_video_path(app: AppHandle, state: State<'_, AppState>, path: String) -> String {
    let file = Path::new(&path);
    if file.is_file() {
        let _ = allow(&app, file);
    }
    let themes = state.storage.terminal_dir().join("themes");
    for base in [themes.as_path(), state.storage.app_dir()] {
        if let Ok(rel) = file.strip_prefix(base) {
            return rel.to_string_lossy().replace('\\', "/");
        }
    }
    path
}

fn start_job(app: &AppHandle, videos: &ThemeVideoState, id: &str, audio: bool, app_dir: PathBuf) {
    let mut job = videos.job.lock().unwrap();
    if let Some(j) = job.as_ref() {
        if j.id == id && (j.audio || !audio) {
            return; // Already under way.
        }
        // Another video (or now with its sound): this one replaces it.
        j.cancel.store(true, Ordering::Relaxed);
    }
    let cancel = Arc::new(AtomicBool::new(false));
    *job = Some(Job { id: id.to_string(), audio, cancel: cancel.clone() });
    let app = app.clone();
    let id = id.to_string();
    tauri::async_runtime::spawn(async move {
        let result = run_job(&app, &app_dir, &id, audio, &cancel).await;
        let (state, error) = match result {
            Ok(()) => ("done", None),
            Err(e) if e == voice_download::CANCELLED => ("cancelled", None),
            Err(e) => ("error", Some(e)),
        };
        if state == "error" {
            log::warn!("YouTube wallpaper {id}: {}", error.as_deref().unwrap_or_default());
        }
        let _ = app.emit(EVENT, VideoEvent { id: id.clone(), stage: "video", percent: None, state, error });
        if let Some(videos) = app.try_state::<ThemeVideoState>() {
            let mut job = videos.job.lock().unwrap();
            if job.as_ref().is_some_and(|j| Arc::ptr_eq(&j.cancel, &cancel)) {
                *job = None;
            }
        }
    });
}

async fn run_job(app: &AppHandle, app_dir: &Path, id: &str, audio: bool, cancel: &AtomicBool) -> Result<(), String> {
    let dir = youtube_dir(app_dir);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    // One video at a time: the others go (a file still held by a download
    // being stopped goes next time).
    let own = format!("{id}.");
    if let Ok(entries) = std::fs::read_dir(&dir) {
        for e in entries.flatten() {
            if !e.file_name().to_string_lossy().starts_with(&own) {
                let _ = std::fs::remove_file(e.path());
            }
        }
    }
    let (exe, managed) = ensure_ytdlp(app, app_dir, id, cancel).await?;
    let url = format!("https://www.youtube.com/watch?v={id}");
    let mut wanted = vec![("video", VIDEO_FORMAT)];
    if audio {
        wanted.push(("audio", AUDIO_FORMAT));
    }
    for (kind, format) in wanted {
        if find_download(&dir, id, kind).is_some() {
            continue;
        }
        let out = dir.join(format!("{id}.{kind}.%(ext)s"));
        let stage = if kind == "video" { "video" } else { "audio" };
        let first = download(app, &exe, &url, format, &out, id, stage, cancel).await;
        if let Err(e) = first {
            if e == voice_download::CANCELLED || !managed {
                return Err(e);
            }
            // YouTube changes often and yt-dlp follows: update it, try once more.
            let _ = run(&exe, &["-U".to_string()], cancel, |_| {}).await;
            download(app, &exe, &url, format, &out, id, stage, cancel).await?;
        }
    }
    Ok(())
}

#[allow(clippy::too_many_arguments)]
async fn download(
    app: &AppHandle,
    exe: &Path,
    url: &str,
    format: &str,
    out: &Path,
    id: &str,
    stage: &'static str,
    cancel: &AtomicBool,
) -> Result<(), String> {
    let mut args: Vec<String> = [
        "--ignore-config",
        "--no-playlist",
        "--no-warnings",
        "--no-mtime",
        "--newline",
        "--progress-template",
        "download:cortx-progress %(progress._percent_str)s",
        "-f",
        format,
        "-o",
    ]
    .iter()
    .map(|s| s.to_string())
    .collect();
    args.push(path_string(out));
    // YouTube's challenges need a JavaScript runtime: Deno is yt-dlp's
    // default; Node and Bun, more often installed, are offered too.
    for runtime in ["node", "bun"] {
        if on_path(runtime).is_some() {
            args.push("--js-runtimes".into());
            args.push(runtime.into());
        }
    }
    args.push("--".into());
    args.push(url.into());
    let mut last = Instant::now() - Duration::from_secs(1);
    run(exe, &args, cancel, |line| {
        let Some(rest) = line.trim().strip_prefix(PROGRESS_MARK) else { return };
        let percent = rest.trim().trim_end_matches('%').trim().parse::<f32>().ok();
        if last.elapsed() >= Duration::from_millis(250) {
            last = Instant::now();
            let _ = app.emit(EVENT, VideoEvent { id: id.to_string(), stage, percent, state: "running", error: None });
        }
    })
    .await
}

/// Run a program, each line of its output to `on_line`; stopped when
/// `cancel` is set. Its error output (the end of it) when it fails.
async fn run(exe: &Path, args: &[String], cancel: &AtomicBool, mut on_line: impl FnMut(&str)) -> Result<(), String> {
    let mut cmd = tokio::process::Command::new(exe);
    cmd.args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).kill_on_drop(true);
    #[cfg(windows)]
    cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
    let mut child = cmd.spawn().map_err(|e| format!("{}: {e}", exe.display()))?;
    let stdout = child.stdout.take().ok_or("no output")?;
    let mut stderr = child.stderr.take().ok_or("no output")?;
    let errors = tokio::spawn(async move {
        let mut text = String::new();
        let _ = stderr.read_to_string(&mut text).await;
        text
    });
    let mut lines = BufReader::new(stdout).lines();
    loop {
        if cancel.load(Ordering::Relaxed) {
            let _ = child.kill().await;
            return Err(voice_download::CANCELLED.into());
        }
        tokio::select! {
            line = lines.next_line() => match line {
                Ok(Some(l)) => on_line(&l),
                _ => break,
            },
            _ = tokio::time::sleep(Duration::from_millis(300)) => {}
        }
    }
    let status = child.wait().await.map_err(|e| e.to_string())?;
    if cancel.load(Ordering::Relaxed) {
        return Err(voice_download::CANCELLED.into());
    }
    if status.success() {
        return Ok(());
    }
    let text = errors.await.unwrap_or_default();
    let tail: Vec<&str> = text.lines().filter(|l| !l.trim().is_empty()).collect();
    let tail = tail[tail.len().saturating_sub(4)..].join("\n");
    Err(if tail.is_empty() { format!("yt-dlp failed ({status})") } else { tail })
}

fn ytdlp_asset() -> &'static str {
    if cfg!(windows) {
        "yt-dlp.exe"
    } else if cfg!(target_os = "macos") {
        "yt-dlp_macos"
    } else if cfg!(target_arch = "aarch64") {
        "yt-dlp_linux_aarch64"
    } else {
        "yt-dlp_linux"
    }
}

fn exe_name(name: &str) -> String {
    if cfg!(windows) {
        format!("{name}.exe")
    } else {
        name.to_string()
    }
}

/// A program on the PATH.
pub(crate) fn on_path(name: &str) -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    let names: Vec<String> = if cfg!(windows) {
        vec![format!("{name}.exe"), format!("{name}.cmd")]
    } else {
        vec![name.to_string()]
    };
    std::env::split_paths(&path).flat_map(|d| names.iter().map(move |n| d.join(n))).find(|p| p.is_file())
}

/// yt-dlp: CortX's own copy (fetched the first time), or one on the PATH
/// when that fails. `true`: CortX's own (it may update it).
async fn ensure_ytdlp(app: &AppHandle, app_dir: &Path, id: &str, cancel: &AtomicBool) -> Result<(PathBuf, bool), String> {
    let dir = tools_dir(app_dir);
    let exe = dir.join(exe_name("yt-dlp"));
    if exe.is_file() {
        return Ok((exe, true));
    }
    let file = VoiceFile {
        path: exe_name("yt-dlp"),
        url: format!("https://github.com/yt-dlp/yt-dlp/releases/latest/download/{}", ytdlp_asset()),
        entry: None,
        size: None,
        sha256: None,
    };
    let fetched = async {
        let client = voice_download::client()?;
        let mut last = Instant::now() - Duration::from_secs(1);
        let mut on = |n: u64| {
            if last.elapsed() >= Duration::from_millis(250) {
                last = Instant::now();
                // No size known: the bytes, as a rough percent of yt-dlp's ~35 MB.
                let percent = Some((n as f32 / 35_000_000.0 * 100.0).min(99.0));
                let _ = app.emit(EVENT, VideoEvent { id: id.to_string(), stage: "tool", percent, state: "running", error: None });
            }
        };
        voice_download::fetch(&client, &file, &dir, cancel, &mut on).await
    }
    .await;
    match fetched {
        Ok(()) => {
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                std::fs::set_permissions(&exe, std::fs::Permissions::from_mode(0o755)).map_err(|e| e.to_string())?;
            }
            Ok((exe, true))
        }
        Err(e) if e == voice_download::CANCELLED => Err(e),
        Err(e) => on_path("yt-dlp").map(|p| (p, false)).ok_or_else(|| format!("yt-dlp could not be downloaded: {e}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_video_path_is_found_in_the_themes_folder_then_the_data_folder() {
        let root = std::env::temp_dir().join(format!("cortx-video-test-{}", std::process::id()));
        let themes = root.join("terminal").join("themes");
        std::fs::create_dir_all(themes.join("clips")).unwrap();
        std::fs::create_dir_all(root.join("videos")).unwrap();
        std::fs::write(themes.join("clips").join("rain.mp4"), b"x").unwrap();
        std::fs::write(root.join("videos").join("sea.mp4"), b"x").unwrap();
        assert_eq!(resolve_local(&themes, &root, "clips/rain.mp4"), Some(themes.join("clips").join("rain.mp4")));
        assert_eq!(resolve_local(&themes, &root, "videos/sea.mp4"), Some(root.join("videos").join("sea.mp4")));
        let abs = root.join("videos").join("sea.mp4");
        assert_eq!(resolve_local(&themes, &root, &abs.to_string_lossy()), Some(abs));
        assert_eq!(resolve_local(&themes, &root, "missing.mp4"), None);
        assert_eq!(resolve_local(&themes, &root, "  "), None);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn only_finished_downloads_are_played() {
        let dir = std::env::temp_dir().join(format!("cortx-video-dl-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("dQw4w9WgXcQ.video.mp4.part"), b"x").unwrap();
        assert_eq!(find_download(&dir, "dQw4w9WgXcQ", "video"), None);
        std::fs::write(dir.join("dQw4w9WgXcQ.video.mp4"), b"x").unwrap();
        assert_eq!(find_download(&dir, "dQw4w9WgXcQ", "video"), Some(dir.join("dQw4w9WgXcQ.video.mp4")));
        assert_eq!(find_download(&dir, "dQw4w9WgXcQ", "audio"), None);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
