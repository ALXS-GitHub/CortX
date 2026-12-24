//! Utilities › Archives: create and extract zip, 7z and tar (plain, .gz, .xz,
//! .zst) natively, so the module needs nothing installed. Every codec is a
//! Rust crate; zstd's C sources are vendored and built by `cc`, no system
//! library.
//!
//! The work runs on a blocking thread and reports through the
//! `archive-progress` event (`{ jobId, done, total, current }`, at most ~10
//! a second). `archive_cancel` flips the job's flag: the next read fails, the
//! partial archive is removed, and the command answers `cancelled`.
//!
//! Errors are plain strings. Those the panel acts on start with a fixed
//! prefix: `cancelled`, `password-required:`, `wrong-password:`,
//! `password-unsupported:`, `unsafe-entry:`, `unsupported-format:`,
//! `nothing-to-archive:`.
//!
//! Extraction never writes outside the destination: an entry with an
//! absolute path or a `..` is refused before anything is written (zip, 7z) or
//! when it comes up (tar, which is a stream), links in the archive are not
//! recreated, and a link already in the destination is never written through.

use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{self, BufReader, BufWriter, Read, Write};
use std::num::NonZeroU64;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter};

const PROGRESS_EVENT: &str = "archive-progress";
const PROGRESS_INTERVAL: Duration = Duration::from_millis(100);
/// A listing for the preview: enough to see what is inside, the counts stay exact.
const MAX_LISTED: usize = 10_000;
/// Largest solid block in a 7z archive, as 7-Zip's own default caps it.
const MAX_SOLID_BLOCK: u64 = 4 * 1024 * 1024 * 1024;

// ---------------------------------------------------------------------------
// Jobs, progress and cancellation
// ---------------------------------------------------------------------------

fn jobs() -> &'static Mutex<HashMap<String, Arc<AtomicBool>>> {
    static JOBS: OnceLock<Mutex<HashMap<String, Arc<AtomicBool>>>> = OnceLock::new();
    JOBS.get_or_init(Default::default)
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProgressEvent {
    pub job_id: String,
    /// Bytes processed so far.
    pub done: u64,
    /// Bytes to process (for a tar stream, the size of the archive file).
    pub total: u64,
    /// The entry being processed.
    pub current: String,
}

type EmitFn = Box<dyn Fn(ProgressEvent) + Send + Sync>;

struct Progress {
    job_id: String,
    cancel: Arc<AtomicBool>,
    total: AtomicU64,
    done: AtomicU64,
    /// Last emission, and the entry being processed.
    state: Mutex<(Option<Instant>, String)>,
    emit: EmitFn,
}

impl Progress {
    fn new(job_id: String, cancel: Arc<AtomicBool>, emit: EmitFn) -> Arc<Self> {
        Arc::new(Self {
            job_id,
            cancel,
            total: AtomicU64::new(0),
            done: AtomicU64::new(0),
            state: Mutex::new((None, String::new())),
            emit,
        })
    }

    /// A job with no listener, for the tests.
    #[cfg(test)]
    fn silent() -> Arc<Self> {
        Self::new(String::new(), Arc::new(AtomicBool::new(false)), Box::new(|_| {}))
    }

    fn cancelled(&self) -> bool {
        self.cancel.load(Ordering::Relaxed)
    }

    fn check(&self) -> io::Result<()> {
        if self.cancelled() {
            Err(io::Error::new(io::ErrorKind::Interrupted, "cancelled"))
        } else {
            Ok(())
        }
    }

    fn set_total(&self, total: u64) {
        self.total.store(total, Ordering::Relaxed);
        self.emit(true);
    }

    fn advance(&self, bytes: u64) -> io::Result<()> {
        self.check()?;
        self.done.fetch_add(bytes, Ordering::Relaxed);
        self.emit(false);
        Ok(())
    }

    fn current(&self, name: &str) {
        if let Ok(mut state) = self.state.lock() {
            state.1.clear();
            state.1.push_str(name);
        }
        self.emit(false);
    }

    fn emit(&self, force: bool) {
        let Ok(mut state) = self.state.lock() else { return };
        let now = Instant::now();
        if !force && state.0.is_some_and(|last| now.duration_since(last) < PROGRESS_INTERVAL) {
            return;
        }
        state.0 = Some(now);
        let total = self.total.load(Ordering::Relaxed);
        (self.emit)(ProgressEvent {
            job_id: self.job_id.clone(),
            done: self.done.load(Ordering::Relaxed).min(total.max(1)),
            total,
            current: state.1.clone(),
        });
    }

    /// The end: done equals total, whatever the estimate was.
    fn finish(&self) {
        let total = self.total.load(Ordering::Relaxed);
        self.done.store(total, Ordering::Relaxed);
        self.emit(true);
    }
}

/// Registers a job (its cancel flag) and builds its progress reporter.
fn start_job(app: &AppHandle, job_id: &str) -> Arc<Progress> {
    let cancel = Arc::new(AtomicBool::new(false));
    if let Ok(mut map) = jobs().lock() {
        map.insert(job_id.to_string(), cancel.clone());
    }
    let app = app.clone();
    Progress::new(
        job_id.to_string(),
        cancel,
        Box::new(move |event| {
            let _ = app.emit(PROGRESS_EVENT, event);
        }),
    )
}

fn end_job(job_id: &str) {
    if let Ok(mut map) = jobs().lock() {
        map.remove(job_id);
    }
}

/// A reader that counts what goes through it, and fails once the job is cancelled.
struct Counted<R> {
    inner: R,
    progress: Arc<Progress>,
}

impl<R: Read> Counted<R> {
    fn new(inner: R, progress: &Arc<Progress>) -> Self {
        Self {
            inner,
            progress: progress.clone(),
        }
    }
}

impl<R: Read> Read for Counted<R> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        self.progress.check()?;
        let n = self.inner.read(buf)?;
        self.progress.advance(n as u64)?;
        Ok(n)
    }
}

/// A file opened on its first read and closed at its end: a solid 7z block
/// takes all its readers up front, and a block can hold thousands of files.
struct LazyFile {
    path: PathBuf,
    name: String,
    file: Option<File>,
    ended: bool,
    progress: Arc<Progress>,
}

impl Read for LazyFile {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if self.ended {
            return Ok(0);
        }
        if self.file.is_none() {
            self.progress.current(&self.name);
            self.file = Some(File::open(&self.path)?);
        }
        self.progress.check()?;
        let n = self.file.as_mut().map_or(Ok(0), |file| file.read(buf))?;
        if n == 0 {
            self.ended = true;
            self.file = None;
        }
        self.progress.advance(n as u64)?;
        Ok(n)
    }
}

// ---------------------------------------------------------------------------
// Formats
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Format {
    Zip,
    SevenZ,
    Tar,
    TarGz,
    TarXz,
    TarZst,
}

impl Format {
    fn parse(value: &str) -> Result<Self, String> {
        Ok(match value {
            "zip" => Self::Zip,
            "7z" => Self::SevenZ,
            "tar" => Self::Tar,
            "tar.gz" | "tgz" => Self::TarGz,
            "tar.xz" | "txz" => Self::TarXz,
            "tar.zst" | "tzst" => Self::TarZst,
            other => return Err(format!("unsupported-format: {other}")),
        })
    }

    fn supports_password(self) -> bool {
        matches!(self, Self::Zip | Self::SevenZ)
    }
}

/// The stream compression around a tar, or around a single file.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Codec {
    None,
    Gz,
    Xz,
    Zst,
}

/// What an existing archive turned out to be.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Kind {
    Zip,
    SevenZ,
    Tar(Codec),
    /// A lone compressed file (`notes.txt.gz`).
    Single(Codec),
}

impl Kind {
    fn label(self) -> &'static str {
        match self {
            Self::Zip => "zip",
            Self::SevenZ => "7z",
            Self::Tar(Codec::None) => "tar",
            Self::Tar(Codec::Gz) => "tar.gz",
            Self::Tar(Codec::Xz) => "tar.xz",
            Self::Tar(Codec::Zst) => "tar.zst",
            Self::Single(Codec::Gz) => "gz",
            Self::Single(Codec::Xz) => "xz",
            Self::Single(Codec::Zst) => "zst",
            Self::Single(Codec::None) => "file",
        }
    }
}

const SEVEN_Z_MAGIC: &[u8] = &[b'7', b'z', 0xBC, 0xAF, 0x27, 0x1C];
const XZ_MAGIC: &[u8] = &[0xFD, b'7', b'z', b'X', b'Z', 0x00];
const ZSTD_MAGIC: &[u8] = &[0x28, 0xB5, 0x2F, 0xFD];

fn lower_name(path: &Path) -> String {
    path.file_name()
        .map(|n| n.to_string_lossy().to_lowercase())
        .unwrap_or_default()
}

fn is_ustar(header: &[u8]) -> bool {
    header.len() >= 262 && &header[257..262] == b"ustar"
}

fn decoder<'a, R: Read + 'a>(codec: Codec, reader: R) -> io::Result<Box<dyn Read + 'a>> {
    Ok(match codec {
        Codec::None => Box::new(BufReader::new(reader)),
        Codec::Gz => Box::new(flate2::read::MultiGzDecoder::new(BufReader::new(reader))),
        Codec::Xz => Box::new(lzma_rust2::XzReader::new(BufReader::new(reader), true)),
        Codec::Zst => Box::new(zstd::Decoder::new(reader)?),
    })
}

/// By content first (a renamed archive still opens), by name for the rest.
fn detect(path: &Path) -> Result<Kind, String> {
    let mut head = Vec::with_capacity(512);
    File::open(path)
        .map_err(|e| format!("{}: {e}", path.display()))?
        .take(512)
        .read_to_end(&mut head)
        .map_err(|e| e.to_string())?;

    let name = lower_name(path);
    let codec = if head.starts_with(b"PK\x03\x04") || head.starts_with(b"PK\x05\x06") {
        return Ok(Kind::Zip);
    } else if head.starts_with(SEVEN_Z_MAGIC) {
        return Ok(Kind::SevenZ);
    } else if head.starts_with(&[0x1F, 0x8B]) {
        Codec::Gz
    } else if head.starts_with(XZ_MAGIC) {
        Codec::Xz
    } else if head.starts_with(ZSTD_MAGIC) {
        Codec::Zst
    } else if is_ustar(&head) || name.ends_with(".tar") {
        return Ok(Kind::Tar(Codec::None));
    } else {
        let ext = name.rsplit('.').next().unwrap_or_default();
        return Err(format!("unsupported-format: {ext}"));
    };

    // A compressed stream: a tar inside, or a single file?
    let named_tar = [".tar.gz", ".tgz", ".tar.xz", ".txz", ".tar.zst", ".tar.zstd", ".tzst"]
        .iter()
        .any(|suffix| name.ends_with(suffix));
    if named_tar {
        return Ok(Kind::Tar(codec));
    }
    let mut inner = Vec::with_capacity(512);
    let file = File::open(path).map_err(|e| e.to_string())?;
    let peeked = decoder(codec, file).and_then(|d| d.take(512).read_to_end(&mut inner));
    Ok(if peeked.is_ok() && is_ustar(&inner) {
        Kind::Tar(codec)
    } else {
        Kind::Single(codec)
    })
}

/// `photos.tar.gz` → `photos`: the name of the folder an archive extracts into.
fn archive_stem(path: &Path) -> String {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let lower = name.to_lowercase();
    for suffix in [
        ".tar.gz",
        ".tar.xz",
        ".tar.zst",
        ".tar.zstd",
        ".tgz",
        ".txz",
        ".tzst",
        ".tar",
        ".zip",
        ".7z",
        ".gz",
        ".xz",
        ".zst",
    ] {
        if lower.ends_with(suffix) && lower.len() > suffix.len() {
            return name[..name.len() - suffix.len()].to_string();
        }
    }
    match name.rfind('.') {
        Some(dot) if dot > 0 => name[..dot].to_string(),
        _ => name,
    }
}

/// `notes.txt.gz` → `notes.txt`: the file a lone compressed stream holds.
fn single_name(path: &Path) -> String {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let lower = name.to_lowercase();
    for suffix in [".gz", ".xz", ".zst", ".zstd"] {
        if lower.ends_with(suffix) && lower.len() > suffix.len() {
            return name[..name.len() - suffix.len()].to_string();
        }
    }
    format!("{name}.out")
}

// ---------------------------------------------------------------------------
// Collecting the sources
// ---------------------------------------------------------------------------

#[derive(Debug, Clone)]
struct Item {
    path: PathBuf,
    /// Path inside the archive, with `/`.
    name: String,
    is_dir: bool,
    size: u64,
}

/// `*` and `?` wildcards, case-insensitive.
fn wildcard(pattern: &[char], text: &[char]) -> bool {
    let (mut p, mut t) = (0, 0);
    let mut star: Option<(usize, usize)> = None;
    while t < text.len() {
        if p < pattern.len() && (pattern[p] == '?' || pattern[p] == text[t]) {
            p += 1;
            t += 1;
        } else if p < pattern.len() && pattern[p] == '*' {
            star = Some((p, t));
            p += 1;
        } else if let Some((sp, st)) = star {
            p = sp + 1;
            t = st + 1;
            star = Some((sp, st + 1));
        } else {
            return false;
        }
    }
    pattern[p..].iter().all(|&c| c == '*')
}

struct Excludes(Vec<(bool, Vec<char>)>);

impl Excludes {
    fn new(patterns: &[String]) -> Self {
        Self(
            patterns
                .iter()
                .map(|p| p.trim().trim_end_matches(['/', '\\']).replace('\\', "/").to_lowercase())
                .filter(|p| !p.is_empty())
                .map(|p| (p.contains('/'), p.chars().collect()))
                .collect(),
        )
    }

    /// A pattern without `/` matches a name at any depth; one with `/`
    /// matches the path inside the archive.
    fn matches(&self, name: &str, archive_path: &str) -> bool {
        if self.0.is_empty() {
            return false;
        }
        let name: Vec<char> = name.to_lowercase().chars().collect();
        let path: Vec<char> = archive_path.to_lowercase().chars().collect();
        self.0
            .iter()
            .any(|(with_slash, pattern)| wildcard(pattern, if *with_slash { &path } else { &name }))
    }
}

/// `a.txt` taken → `a (2).txt`.
fn dedupe(name: String, taken: &mut HashSet<String>) -> String {
    if taken.insert(name.to_lowercase()) {
        return name;
    }
    let (stem, ext) = match name.rfind('.') {
        Some(dot) if dot > 0 => (&name[..dot], &name[dot..]),
        _ => (name.as_str(), ""),
    };
    for i in 2.. {
        let candidate = format!("{stem} ({i}){ext}");
        if taken.insert(candidate.to_lowercase()) {
            return candidate;
        }
    }
    unreachable!()
}

fn same_file(a: &Path, b: &Path) -> bool {
    a.file_name() == b.file_name()
        && match (a.canonicalize(), b.canonicalize()) {
            (Ok(a), Ok(b)) => a == b,
            _ => false,
        }
}

/// Every source, folders walked recursively (empty ones kept, links to
/// folders not followed), minus the excluded names and the archive being
/// written.
fn collect(sources: &[PathBuf], excludes: &Excludes, skip: &[PathBuf]) -> Result<Vec<Item>, String> {
    let mut items = Vec::new();
    let mut taken = HashSet::new();
    let skipped = |path: &Path| skip.iter().any(|s| same_file(path, s));

    for source in sources {
        let meta = fs::metadata(source).map_err(|e| format!("{}: {e}", source.display()))?;
        let base = source
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| "root".to_string());
        if excludes.matches(&base, &base) {
            continue;
        }
        let top = dedupe(base, &mut taken);

        if !meta.is_dir() {
            if !skipped(source) {
                items.push(Item {
                    path: source.clone(),
                    name: top,
                    is_dir: false,
                    size: meta.len(),
                });
            }
            continue;
        }

        items.push(Item {
            path: source.clone(),
            name: top.clone(),
            is_dir: true,
            size: 0,
        });
        let relative = |path: &Path| -> String {
            let rel = path.strip_prefix(source).unwrap_or(path);
            let mut name = top.clone();
            for part in rel.components() {
                name.push('/');
                name.push_str(&part.as_os_str().to_string_lossy());
            }
            name
        };
        let walker = walkdir::WalkDir::new(source)
            .min_depth(1)
            .follow_links(false)
            .sort_by_file_name()
            .into_iter()
            .filter_entry(|entry| !excludes.matches(&entry.file_name().to_string_lossy(), &relative(entry.path())));
        for entry in walker {
            let entry = entry.map_err(|e| e.to_string())?;
            let path = entry.path();
            let name = relative(path);
            let kind = entry.file_type();
            if kind.is_dir() {
                items.push(Item {
                    path: path.to_path_buf(),
                    name,
                    is_dir: true,
                    size: 0,
                });
            } else if kind.is_symlink() {
                // A link to a file goes in as the file; a link to a folder is
                // left out (it could loop, or pull in half the disk).
                if let Ok(meta) = fs::metadata(path) {
                    if meta.is_file() && !skipped(path) {
                        items.push(Item {
                            path: path.to_path_buf(),
                            name,
                            is_dir: false,
                            size: meta.len(),
                        });
                    }
                }
            } else if !skipped(path) {
                let size = entry.metadata().map(|m| m.len()).map_err(|e| e.to_string())?;
                items.push(Item {
                    path: path.to_path_buf(),
                    name,
                    is_dir: false,
                    size,
                });
            }
        }
    }
    Ok(items)
}

// ---------------------------------------------------------------------------
// Creating
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CreateResult {
    pub path: String,
    pub files: u64,
    pub dirs: u64,
    /// Bytes read from the sources.
    pub bytes_in: u64,
    /// Size of the archive.
    pub bytes_out: u64,
}

fn lzma_threads(level: u32) -> u32 {
    let cores = std::thread::available_parallelism()
        .map(|n| n.get() as u32)
        .unwrap_or(1);
    // Past level 7 each thread needs several hundred MB.
    let cap = if level >= 8 { 2 } else { 4 };
    cores.clamp(1, cap)
}

fn zstd_level(level: u32) -> i32 {
    match level {
        0..=2 => 1,
        3..=6 => 3,
        7 => 12,
        8 => 16,
        _ => 19,
    }
}

fn zip_time(path: &Path) -> zip::DateTime {
    use chrono::{Datelike, Timelike};
    fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .map(chrono::DateTime::<chrono::Local>::from)
        .and_then(|t| {
            zip::DateTime::from_date_and_time(
                t.year().clamp(1980, 2107) as u16,
                t.month() as u8,
                t.day() as u8,
                t.hour() as u8,
                t.minute() as u8,
                t.second() as u8,
            )
            .ok()
        })
        .unwrap_or_default()
}

#[cfg(unix)]
fn unix_mode(path: &Path) -> Option<u32> {
    use std::os::unix::fs::PermissionsExt;
    fs::metadata(path).ok().map(|m| m.permissions().mode() & 0o777)
}

fn write_zip(
    tmp: &Path,
    items: &[Item],
    level: u32,
    password: Option<&str>,
    progress: &Arc<Progress>,
) -> Result<(), String> {
    use zip::write::SimpleFileOptions;
    use zip::CompressionMethod;

    let file = File::create(tmp).map_err(|e| e.to_string())?;
    let mut zip = zip::ZipWriter::new(BufWriter::new(file)).set_auto_large_file();

    for item in items {
        progress.check().map_err(|e| e.to_string())?;
        progress.current(&item.name);
        let mut options = SimpleFileOptions::default()
            .compression_method(if level == 0 {
                CompressionMethod::Stored
            } else {
                CompressionMethod::Deflated
            })
            .compression_level(if level == 0 {
                None
            } else {
                Some(level.clamp(1, 9) as i64)
            })
            .last_modified_time(zip_time(&item.path));
        #[cfg(unix)]
        if let Some(mode) = unix_mode(&item.path) {
            options = options.unix_permissions(mode);
        }

        if item.is_dir {
            zip.add_directory(item.name.as_str(), options)
                .map_err(|e| e.to_string())?;
            continue;
        }

        // Zip64 for a member of 4 GB or more; `set_auto_large_file` covers the archive.
        options = options.large_file(item.size >= u32::MAX as u64);
        if let Some(password) = password {
            options = options.with_aes_encryption(zip::AesMode::Aes256, password);
        }
        zip.start_file(item.name.as_str(), options).map_err(|e| e.to_string())?;
        let source = File::open(&item.path).map_err(|e| format!("{}: {e}", item.path.display()))?;
        io::copy(&mut Counted::new(source, progress), &mut zip).map_err(|e| e.to_string())?;
    }

    let mut out = zip.finish().map_err(|e| e.to_string())?;
    out.flush().map_err(|e| e.to_string())
}

fn write_7z(
    tmp: &Path,
    items: &[Item],
    level: u32,
    password: Option<&str>,
    progress: &Arc<Progress>,
) -> Result<(), String> {
    use sevenz_rust2::encoder_options::{AesEncoderOptions, Lzma2Options};
    use sevenz_rust2::{ArchiveEntry, ArchiveWriter, EncoderConfiguration, EncoderMethod, SourceReader};

    let file = File::create(tmp).map_err(|e| e.to_string())?;
    let mut writer = ArchiveWriter::new(BufWriter::new(file)).map_err(|e| e.to_string())?;

    let mut methods: Vec<EncoderConfiguration> = Vec::new();
    if let Some(password) = password {
        // The header is encrypted too (the writer's default): names stay hidden.
        methods.push(AesEncoderOptions::new(password.into()).into());
    }
    methods.push(if level == 0 {
        EncoderMethod::COPY.into()
    } else {
        Lzma2Options::from_level_mt(level, lzma_threads(level), 32 * 1024 * 1024).into()
    });
    writer.set_content_methods(methods);

    let mut entries = Vec::new();
    let mut readers: Vec<SourceReader<LazyFile>> = Vec::new();
    let mut block_size = 0u64;

    let flush =
        |writer: &mut ArchiveWriter<_>, entries: &mut Vec<ArchiveEntry>, readers: &mut Vec<SourceReader<LazyFile>>| {
            if entries.is_empty() {
                return Ok(());
            }
            writer
                .push_archive_entries(std::mem::take(entries), std::mem::take(readers))
                .map(|_| ())
                .map_err(|e| e.to_string())
        };

    for item in items {
        progress.check().map_err(|e| e.to_string())?;
        let entry = ArchiveEntry::from_path(&item.path, item.name.clone());
        if item.is_dir {
            writer
                .push_archive_entry::<&[u8]>(entry, None)
                .map_err(|e| e.to_string())?;
            continue;
        }
        if block_size > 0 && block_size + item.size >= MAX_SOLID_BLOCK {
            flush(&mut writer, &mut entries, &mut readers)?;
            block_size = 0;
        }
        block_size += item.size;
        entries.push(entry);
        readers.push(
            LazyFile {
                path: item.path.clone(),
                name: item.name.clone(),
                file: None,
                ended: false,
                progress: progress.clone(),
            }
            .into(),
        );
    }
    flush(&mut writer, &mut entries, &mut readers)?;

    let mut out = writer.finish().map_err(|e| e.to_string())?;
    out.flush().map_err(|e| e.to_string())
}

fn write_tar<W: Write>(out: W, items: &[Item], progress: &Arc<Progress>) -> io::Result<W> {
    let mut builder = tar::Builder::new(out);
    for item in items {
        progress.check()?;
        progress.current(&item.name);
        let meta = fs::metadata(&item.path)?;
        let mut header = tar::Header::new_gnu();
        header.set_metadata_in_mode(&meta, tar::HeaderMode::Complete);
        if item.is_dir {
            header.set_entry_type(tar::EntryType::Directory);
            header.set_size(0);
            builder.append_data(&mut header, format!("{}/", item.name), io::empty())?;
        } else {
            let size = meta.len();
            header.set_entry_type(tar::EntryType::Regular);
            header.set_size(size);
            // `take`: a file that grows while it is read must not overrun its header.
            let source = Counted::new(File::open(&item.path)?, progress).take(size);
            builder.append_data(&mut header, &item.name, source)?;
        }
    }
    builder.into_inner()
}

fn write_tar_family(
    tmp: &Path,
    items: &[Item],
    format: Format,
    level: u32,
    progress: &Arc<Progress>,
) -> io::Result<()> {
    let out = BufWriter::new(File::create(tmp)?);
    let mut out = match format {
        Format::TarGz => {
            let encoder = flate2::write::GzEncoder::new(out, flate2::Compression::new(level.min(9)));
            write_tar(encoder, items, progress)?.finish()?
        }
        Format::TarXz => {
            let mut options = lzma_rust2::XzOptions::with_preset(level.min(9));
            let threads = lzma_threads(level);
            if threads > 1 {
                options.set_block_size(NonZeroU64::new(3 * options.lzma_options.dict_size as u64));
                let encoder = lzma_rust2::XzWriterMt::new(out, options, threads)?;
                write_tar(encoder, items, progress)?.finish()?
            } else {
                let encoder = lzma_rust2::XzWriter::new(out, options)?;
                write_tar(encoder, items, progress)?.finish()?
            }
        }
        Format::TarZst => {
            let encoder = zstd::Encoder::new(out, zstd_level(level))?;
            write_tar(encoder, items, progress)?.finish()?
        }
        _ => write_tar(out, items, progress)?,
    };
    out.flush()
}

fn create(
    sources: &[PathBuf],
    output: &Path,
    format: Format,
    level: u32,
    password: Option<&str>,
    exclude: &[String],
    progress: &Arc<Progress>,
) -> Result<CreateResult, String> {
    if sources.is_empty() {
        return Err("nothing-to-archive: no source".to_string());
    }
    if password.is_some() && !format.supports_password() {
        return Err("password-unsupported: only zip and 7z archives can have a password".to_string());
    }
    let file_name = output
        .file_name()
        .ok_or_else(|| format!("{}: not a file path", output.display()))?
        .to_string_lossy()
        .into_owned();
    let tmp = output.with_file_name(format!("{file_name}.partial"));

    let items = collect(sources, &Excludes::new(exclude), &[output.to_path_buf(), tmp.clone()])?;
    if items.is_empty() {
        return Err("nothing-to-archive: everything was excluded".to_string());
    }
    let files = items.iter().filter(|i| !i.is_dir).count() as u64;
    let dirs = items.len() as u64 - files;
    let total: u64 = items.iter().map(|i| i.size).sum();
    progress.set_total(total);

    if let Some(parent) = output.parent().filter(|p| !p.as_os_str().is_empty()) {
        fs::create_dir_all(parent).map_err(|e| format!("{}: {e}", parent.display()))?;
    }

    let level = level.min(9);
    let written = match format {
        Format::Zip => write_zip(&tmp, &items, level, password, progress),
        Format::SevenZ => write_7z(&tmp, &items, level, password, progress),
        _ => write_tar_family(&tmp, &items, format, level, progress).map_err(|e| e.to_string()),
    };
    if let Err(error) = written {
        let _ = fs::remove_file(&tmp);
        return Err(if progress.cancelled() {
            "cancelled".to_string()
        } else {
            error
        });
    }
    fs::rename(&tmp, output).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("{}: {e}", output.display())
    })?;
    progress.finish();

    Ok(CreateResult {
        path: output.to_string_lossy().into_owned(),
        files,
        dirs,
        bytes_in: total,
        bytes_out: fs::metadata(output).map(|m| m.len()).unwrap_or(0),
    })
}

// ---------------------------------------------------------------------------
// Extracting
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ExtractResult {
    /// The folder the entries went into (the subfolder, when asked for one).
    pub dest: String,
    pub files: u64,
    pub dirs: u64,
    pub bytes: u64,
    /// Links and special files, which are not recreated.
    pub skipped: u64,
}

fn unsafe_entry(name: &str) -> String {
    format!("unsafe-entry: {name}")
}

/// The entry's path relative to the destination, or a refusal when it could
/// land outside it: absolute, a drive, or a `..` anywhere.
fn safe_relative(name: &str) -> Result<PathBuf, String> {
    let normalized = name.replace('\\', "/");
    if normalized.starts_with('/') || normalized.contains('\0') {
        return Err(unsafe_entry(name));
    }
    let mut out = PathBuf::new();
    for part in normalized.split('/') {
        match part {
            "" | "." => continue,
            ".." => return Err(unsafe_entry(name)),
            // A drive (`C:`) or an NTFS stream (`file:stream`).
            part if cfg!(windows) && part.contains(':') => return Err(unsafe_entry(name)),
            part => out.push(part),
        }
    }
    if out.components().any(|c| !matches!(c, Component::Normal(_))) {
        return Err(unsafe_entry(name));
    }
    Ok(out)
}

struct Extractor {
    root: PathBuf,
    /// Folders already checked or created under `root`.
    known: HashSet<PathBuf>,
    files: u64,
    dirs: u64,
    bytes: u64,
    skipped: u64,
}

impl Extractor {
    fn new(root: PathBuf) -> Self {
        Self {
            root,
            known: HashSet::new(),
            files: 0,
            dirs: 0,
            bytes: 0,
            skipped: 0,
        }
    }

    /// Creates `rel` under the root one folder at a time, refusing to go
    /// through a link (which could point anywhere).
    fn ensure_dir(&mut self, rel: &Path, name: &str) -> Result<(), String> {
        let mut path = self.root.clone();
        let mut sub = PathBuf::new();
        for part in rel.components() {
            path.push(part);
            sub.push(part);
            if self.known.contains(&sub) {
                continue;
            }
            match fs::symlink_metadata(&path) {
                Ok(meta) if meta.file_type().is_symlink() => return Err(unsafe_entry(name)),
                Ok(meta) if meta.is_dir() => {}
                Ok(_) => return Err(format!("{}: a file is in the way", path.display())),
                Err(e) if e.kind() == io::ErrorKind::NotFound => {
                    fs::create_dir(&path).map_err(|e| format!("{}: {e}", path.display()))?;
                    self.dirs += 1;
                }
                Err(e) => return Err(format!("{}: {e}", path.display())),
            }
            self.known.insert(sub.clone());
        }
        Ok(())
    }

    fn dir(&mut self, name: &str) -> Result<(), String> {
        let rel = safe_relative(name)?;
        self.ensure_dir(&rel, name)
    }

    fn file(&mut self, name: &str, reader: &mut dyn Read, mode: Option<u32>) -> Result<(), String> {
        let rel = safe_relative(name)?;
        let Some(parent) = rel.parent() else {
            return Err(unsafe_entry(name));
        };
        if rel.as_os_str().is_empty() {
            return Err(unsafe_entry(name));
        }
        self.ensure_dir(parent, name)?;
        let target = self.root.join(&rel);
        match fs::symlink_metadata(&target) {
            // Never write through a link: replace it.
            Ok(meta) if meta.file_type().is_symlink() => {
                fs::remove_file(&target).map_err(|e| format!("{}: {e}", target.display()))?
            }
            Ok(meta) if meta.is_dir() => return Err(format!("{}: a folder is in the way", target.display())),
            _ => {}
        }
        let mut out = BufWriter::new(File::create(&target).map_err(|e| format!("{}: {e}", target.display()))?);
        self.bytes += io::copy(reader, &mut out).map_err(|e| e.to_string())?;
        out.flush().map_err(|e| e.to_string())?;
        self.files += 1;

        #[cfg(unix)]
        if let Some(mode) = mode.map(|m| m & 0o777).filter(|m| *m != 0) {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&target, fs::Permissions::from_mode(mode | 0o600));
        }
        #[cfg(not(unix))]
        let _ = mode;
        Ok(())
    }

    fn result(&self) -> ExtractResult {
        ExtractResult {
            dest: self.root.to_string_lossy().into_owned(),
            files: self.files,
            dirs: self.dirs,
            bytes: self.bytes,
            skipped: self.skipped,
        }
    }
}

fn zip_error(e: zip::result::ZipError) -> String {
    use zip::result::ZipError;
    match e {
        ZipError::InvalidPassword => "wrong-password: the password is incorrect".to_string(),
        ZipError::UnsupportedArchive(ZipError::PASSWORD_REQUIRED) => {
            "password-required: this archive is encrypted".to_string()
        }
        other => other.to_string(),
    }
}

fn sevenz_error(e: sevenz_rust2::Error, with_password: bool) -> String {
    use sevenz_rust2::Error;
    match e {
        Error::PasswordRequired => "password-required: this archive is encrypted".to_string(),
        Error::MaybeBadPassword(_) => "wrong-password: the password is incorrect".to_string(),
        // An encrypted header read with the wrong key decodes to garbage.
        Error::ChecksumVerificationFailed
        | Error::NextHeaderCrcMismatch
        | Error::BadTerminatedHeader(_)
        | Error::BadTerminatedStreamsInfo(_)
            if with_password =>
        {
            "wrong-password: the password is incorrect".to_string()
        }
        other => other.to_string(),
    }
}

fn open_zip(path: &Path) -> Result<zip::ZipArchive<BufReader<File>>, String> {
    let file = File::open(path).map_err(|e| format!("{}: {e}", path.display()))?;
    zip::ZipArchive::new(BufReader::new(file)).map_err(zip_error)
}

fn extract_zip(
    archive: &Path,
    ex: &mut Extractor,
    password: Option<&str>,
    progress: &Arc<Progress>,
) -> Result<(), String> {
    let mut zip = open_zip(archive)?;

    let mut encrypted = Vec::with_capacity(zip.len());
    let mut total = 0;
    for i in 0..zip.len() {
        let entry = zip.by_index_data(i).map_err(zip_error)?;
        let name = entry.name().map_err(zip_error)?;
        safe_relative(&name)?;
        total += entry.size();
        encrypted.push(entry.encrypted());
    }
    if password.is_none() && encrypted.iter().any(|e| *e) {
        return Err("password-required: this archive is encrypted".to_string());
    }
    progress.set_total(total);

    for (i, is_encrypted) in encrypted.into_iter().enumerate() {
        progress.check().map_err(|e| e.to_string())?;
        let mut file = match password {
            Some(password) if is_encrypted => zip.by_index_decrypt(i, password.as_bytes()),
            _ => zip.by_index(i),
        }
        .map_err(zip_error)?;
        let name = file.name().map_err(zip_error)?.into_owned();
        progress.current(&name);
        if file.is_dir() {
            ex.dir(&name)?;
        } else if file.is_symlink() {
            ex.skipped += 1;
        } else {
            let mode = file.unix_mode();
            ex.file(&name, &mut Counted::new(&mut file, progress), mode)?;
        }
    }
    Ok(())
}

fn sevenz_password(password: Option<&str>) -> sevenz_rust2::Password {
    password
        .map(sevenz_rust2::Password::from)
        .unwrap_or_else(sevenz_rust2::Password::empty)
}

/// 7-Zip keeps a Unix mode in the high 16 bits of the attributes, flagged by 0x8000.
fn sevenz_mode(entry: &sevenz_rust2::ArchiveEntry) -> Option<u32> {
    let attributes = entry.windows_attributes();
    (entry.has_windows_attributes && attributes & 0x8000 != 0).then_some(attributes >> 16)
}

fn extract_7z(
    archive: &Path,
    ex: &mut Extractor,
    password: Option<&str>,
    progress: &Arc<Progress>,
) -> Result<(), String> {
    let mut reader = sevenz_rust2::ArchiveReader::open(archive, sevenz_password(password))
        .map_err(|e| sevenz_error(e, password.is_some()))?;

    let files = &reader.archive().files;
    let mut total = 0;
    for (i, entry) in files.iter().enumerate() {
        safe_relative(entry.name())?;
        total += entry.size();
        if password.is_none() && reader.archive().is_file_encrypted(i) {
            return Err("password-required: this archive is encrypted".to_string());
        }
    }
    progress.set_total(total);

    let mut failure: Option<String> = None;
    let walked = reader.for_each_entries(|entry, data| {
        let name = entry.name().to_string();
        progress.current(&name);
        let done = if entry.is_anti_item() {
            Ok(())
        } else if entry.is_directory() {
            ex.dir(&name)
        } else {
            ex.file(&name, &mut Counted::new(data, progress), sevenz_mode(entry))
        };
        match done {
            Ok(()) => Ok(true),
            Err(error) => {
                failure = Some(error);
                Err(sevenz_rust2::Error::Other("stopped".into()))
            }
        }
    });
    if let Some(error) = failure {
        return Err(error);
    }
    walked.map_err(|e| sevenz_error(e, password.is_some()))
}

fn extract_tar(archive: &Path, codec: Codec, ex: &mut Extractor, progress: &Arc<Progress>) -> Result<(), String> {
    let file = File::open(archive).map_err(|e| format!("{}: {e}", archive.display()))?;
    progress.set_total(file.metadata().map(|m| m.len()).unwrap_or(0));
    let stream = decoder(codec, Counted::new(file, progress)).map_err(|e| e.to_string())?;
    let mut tar = tar::Archive::new(stream);

    for entry in tar.entries().map_err(|e| e.to_string())? {
        let mut entry = entry.map_err(|e| e.to_string())?;
        let name = String::from_utf8_lossy(&entry.path_bytes()).into_owned();
        progress.current(&name);
        match entry.header().entry_type() {
            tar::EntryType::Directory => ex.dir(&name)?,
            tar::EntryType::Regular | tar::EntryType::Continuous | tar::EntryType::GNUSparse => {
                let mode = entry.header().mode().ok();
                ex.file(&name, &mut entry, mode)?;
            }
            _ => {
                // Still refuse a link whose own name escapes, rather than skip it silently.
                safe_relative(&name)?;
                ex.skipped += 1;
            }
        }
    }
    Ok(())
}

fn extract_single(archive: &Path, codec: Codec, ex: &mut Extractor, progress: &Arc<Progress>) -> Result<(), String> {
    let file = File::open(archive).map_err(|e| format!("{}: {e}", archive.display()))?;
    progress.set_total(file.metadata().map(|m| m.len()).unwrap_or(0));
    let mut stream = decoder(codec, Counted::new(file, progress)).map_err(|e| e.to_string())?;
    let name = single_name(archive);
    progress.current(&name);
    ex.file(&name, &mut stream, None)
}

/// `dest/name`, or `dest/name-2`… when it is taken.
fn unique_dir(dest: &Path, name: &str) -> PathBuf {
    let first = dest.join(name);
    if !first.exists() {
        return first;
    }
    (2..10_000)
        .map(|i| dest.join(format!("{name}-{i}")))
        .find(|candidate| !candidate.exists())
        .unwrap_or(first)
}

fn extract(
    archive: &Path,
    dest: &Path,
    password: Option<&str>,
    into_subfolder: bool,
    progress: &Arc<Progress>,
) -> Result<ExtractResult, String> {
    let kind = detect(archive)?;
    let target = if into_subfolder {
        unique_dir(dest, &archive_stem(archive))
    } else {
        dest.to_path_buf()
    };
    fs::create_dir_all(&target).map_err(|e| format!("{}: {e}", target.display()))?;
    let root = target
        .canonicalize()
        .map_err(|e| format!("{}: {e}", target.display()))?;
    let mut ex = Extractor::new(root);

    let done = match kind {
        Kind::Zip => extract_zip(archive, &mut ex, password, progress),
        Kind::SevenZ => extract_7z(archive, &mut ex, password, progress),
        Kind::Tar(codec) => extract_tar(archive, codec, &mut ex, progress),
        Kind::Single(codec) => extract_single(archive, codec, &mut ex, progress),
    };
    if let Err(error) = done {
        // A subfolder made for this extraction and left empty goes away.
        if into_subfolder && ex.files == 0 {
            let _ = fs::remove_dir_all(&target);
        }
        return Err(if progress.cancelled() {
            "cancelled".to_string()
        } else {
            error
        });
    }
    progress.finish();
    let mut result = ex.result();
    result.dest = target.to_string_lossy().into_owned();
    Ok(result)
}

// ---------------------------------------------------------------------------
// Listing
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ListEntry {
    pub name: String,
    pub size: u64,
    pub is_dir: bool,
    pub encrypted: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveListing {
    /// `zip`, `7z`, `tar`, `tar.gz`, `tar.xz`, `tar.zst`, `gz`, `xz`, `zst`.
    pub format: String,
    /// The first entries (up to 10,000).
    pub entries: Vec<ListEntry>,
    pub file_count: u64,
    pub dir_count: u64,
    /// Uncompressed size of all the files.
    pub total_size: u64,
    /// At least one entry needs a password.
    pub encrypted: bool,
    /// More entries than `entries` holds.
    pub truncated: bool,
}

impl ArchiveListing {
    fn push(&mut self, entry: ListEntry) {
        if entry.is_dir {
            self.dir_count += 1;
        } else {
            self.file_count += 1;
            self.total_size += entry.size;
        }
        self.encrypted |= entry.encrypted;
        if self.entries.len() < MAX_LISTED {
            self.entries.push(entry);
        } else {
            self.truncated = true;
        }
    }
}

fn list(archive: &Path, password: Option<&str>) -> Result<ArchiveListing, String> {
    let kind = detect(archive)?;
    let mut listing = ArchiveListing {
        format: kind.label().to_string(),
        ..Default::default()
    };

    match kind {
        Kind::Zip => {
            let zip = open_zip(archive)?;
            for i in 0..zip.len() {
                let entry = zip.by_index_data(i).map_err(zip_error)?;
                listing.push(ListEntry {
                    name: entry.name().map_err(zip_error)?.into_owned(),
                    size: entry.size(),
                    is_dir: entry.is_dir(),
                    encrypted: entry.encrypted(),
                });
            }
        }
        Kind::SevenZ => {
            let reader = sevenz_rust2::ArchiveReader::open(archive, sevenz_password(password))
                .map_err(|e| sevenz_error(e, password.is_some()))?;
            let parsed = reader.archive();
            for (i, entry) in parsed.files.iter().enumerate() {
                listing.push(ListEntry {
                    name: entry.name().to_string(),
                    size: entry.size(),
                    is_dir: entry.is_directory(),
                    encrypted: parsed.is_file_encrypted(i),
                });
            }
        }
        Kind::Tar(codec) => {
            let file = File::open(archive).map_err(|e| e.to_string())?;
            let mut tar = tar::Archive::new(decoder(codec, file).map_err(|e| e.to_string())?);
            for entry in tar.entries().map_err(|e| e.to_string())? {
                let entry = entry.map_err(|e| e.to_string())?;
                let header = entry.header();
                let kind = header.entry_type();
                if !(kind.is_dir() || kind.is_file() || kind == tar::EntryType::Continuous) {
                    continue;
                }
                listing.push(ListEntry {
                    name: String::from_utf8_lossy(&entry.path_bytes())
                        .trim_end_matches('/')
                        .to_string(),
                    size: header.size().unwrap_or(0),
                    is_dir: kind.is_dir(),
                    encrypted: false,
                });
            }
        }
        Kind::Single(codec) => {
            let file = File::open(archive).map_err(|e| e.to_string())?;
            let size = io::copy(&mut decoder(codec, file).map_err(|e| e.to_string())?, &mut io::sink())
                .map_err(|e| e.to_string())?;
            listing.push(ListEntry {
                name: single_name(archive),
                size,
                is_dir: false,
                encrypted: false,
            });
        }
    }
    Ok(listing)
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

fn non_empty(password: Option<String>) -> Option<String> {
    password.filter(|p| !p.is_empty())
}

/// Creates `output` from `sources` (files and folders). `format`: `zip`,
/// `7z`, `tar`, `tar.gz`, `tar.xz` or `tar.zst`; `level`: 0 (store) to 9;
/// `password`: zip (AES-256) and 7z (AES-256, names hidden) only;
/// `exclude`: names or wildcards skipped at any depth (`node_modules`, `*.log`).
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn archive_create(
    app: AppHandle,
    sources: Vec<String>,
    output: String,
    format: String,
    level: u32,
    password: Option<String>,
    exclude: Vec<String>,
    job_id: String,
) -> Result<CreateResult, String> {
    let format = Format::parse(&format)?;
    let progress = start_job(&app, &job_id);
    let result = tauri::async_runtime::spawn_blocking(move || {
        let sources: Vec<PathBuf> = sources.iter().map(PathBuf::from).collect();
        create(
            &sources,
            Path::new(&output),
            format,
            level,
            non_empty(password).as_deref(),
            &exclude,
            &progress,
        )
    })
    .await
    .map_err(|e| e.to_string());
    end_job(&job_id);
    result?
}

/// Extracts `archive` (zip, 7z, tar, tar.gz/.xz/.zst, or a lone .gz/.xz/.zst)
/// into `dest`, or into a new subfolder of it named after the archive.
#[tauri::command]
pub async fn archive_extract(
    app: AppHandle,
    archive: String,
    dest: String,
    password: Option<String>,
    into_subfolder: bool,
    job_id: String,
) -> Result<ExtractResult, String> {
    let progress = start_job(&app, &job_id);
    let result = tauri::async_runtime::spawn_blocking(move || {
        extract(
            Path::new(&archive),
            Path::new(&dest),
            non_empty(password).as_deref(),
            into_subfolder,
            &progress,
        )
    })
    .await
    .map_err(|e| e.to_string());
    end_job(&job_id);
    result?
}

/// What an archive holds, for the preview before extracting.
#[tauri::command]
pub async fn archive_list(archive: String, password: Option<String>) -> Result<ArchiveListing, String> {
    tauri::async_runtime::spawn_blocking(move || list(Path::new(&archive), non_empty(password).as_deref()))
        .await
        .map_err(|e| e.to_string())?
}

/// Stops a running `archive_create` or `archive_extract`. A job that already
/// ended is ignored.
#[tauri::command]
pub fn archive_cancel(job_id: String) {
    if let Ok(map) = jobs().lock() {
        if let Some(flag) = map.get(&job_id) {
            flag.store(true, Ordering::Relaxed);
        }
    }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    /// A source tree: `project/` with a nested file, an empty folder and
    /// things the default exclusions drop, plus a lone file next to it.
    fn fixture(root: &Path) -> (PathBuf, PathBuf) {
        let project = root.join("project");
        fs::create_dir_all(project.join("src/deep")).unwrap();
        fs::create_dir_all(project.join("empty")).unwrap();
        fs::create_dir_all(project.join("node_modules/pkg")).unwrap();
        fs::write(project.join("src/main.rs"), "fn main() {}\n".repeat(200)).unwrap();
        fs::write(
            project.join("src/deep/data.bin"),
            (0..50_000u32).map(|i| (i % 251) as u8).collect::<Vec<_>>(),
        )
        .unwrap();
        fs::write(project.join("node_modules/pkg/index.js"), "x").unwrap();
        fs::write(project.join("debug.log"), "noise").unwrap();
        fs::write(project.join("src/deep/trace.LOG"), "noise").unwrap();
        let lone = root.join("readme.txt");
        fs::write(&lone, "hello archives").unwrap();
        (project, lone)
    }

    fn excludes() -> Vec<String> {
        vec!["node_modules".into(), "*.log".into(), ".git".into()]
    }

    fn check_tree(dest: &Path) {
        assert_eq!(
            fs::read_to_string(dest.join("project/src/main.rs")).unwrap(),
            "fn main() {}\n".repeat(200)
        );
        assert_eq!(fs::read(dest.join("project/src/deep/data.bin")).unwrap().len(), 50_000);
        assert!(dest.join("project/empty").is_dir(), "empty folders are kept");
        assert!(!dest.join("project/node_modules").exists(), "excluded folder");
        assert!(!dest.join("project/debug.log").exists(), "excluded by wildcard");
        assert!(
            !dest.join("project/src/deep/trace.LOG").exists(),
            "excluded at depth, any case"
        );
        assert_eq!(fs::read_to_string(dest.join("readme.txt")).unwrap(), "hello archives");
    }

    fn round_trip(format: &str, password: Option<&str>) {
        let tmp = tempfile::tempdir().unwrap();
        let (project, lone) = fixture(tmp.path());
        let output = tmp.path().join(format!("out/archive.{format}"));
        let created = create(
            &[project, lone],
            &output,
            Format::parse(format).unwrap(),
            5,
            password,
            &excludes(),
            &Progress::silent(),
        )
        .unwrap();
        assert_eq!(created.files, 3);
        assert!(created.bytes_out > 0);
        assert!(!output.with_file_name(format!("archive.{format}.partial")).exists());

        let listing = list(&output, password).unwrap();
        assert_eq!(listing.file_count, 3, "{listing:?}");
        assert_eq!(listing.encrypted, password.is_some());

        let dest = tmp.path().join("dest");
        let result = extract(&output, &dest, password, true, &Progress::silent()).unwrap();
        assert_eq!(result.files, 3);
        assert_eq!(Path::new(&result.dest), dest.join("archive").canonicalize().unwrap());
        check_tree(Path::new(&result.dest));
    }

    #[test]
    fn zip_round_trip() {
        round_trip("zip", None);
    }

    #[test]
    fn zip_with_password() {
        round_trip("zip", Some("s3cret"));

        let tmp = tempfile::tempdir().unwrap();
        let (_, lone) = fixture(tmp.path());
        let output = tmp.path().join("locked.zip");
        create(
            &[lone],
            &output,
            Format::Zip,
            5,
            Some("right"),
            &[],
            &Progress::silent(),
        )
        .unwrap();
        let dest = tmp.path().join("dest");
        let none = extract(&output, &dest, None, false, &Progress::silent()).unwrap_err();
        assert!(none.starts_with("password-required:"), "{none}");
        let wrong = extract(&output, &dest, Some("wrong"), false, &Progress::silent()).unwrap_err();
        assert!(wrong.starts_with("wrong-password:"), "{wrong}");
    }

    #[test]
    fn sevenz_round_trip() {
        round_trip("7z", None);
    }

    #[test]
    fn sevenz_with_password() {
        round_trip("7z", Some("s3cret"));

        let tmp = tempfile::tempdir().unwrap();
        let (_, lone) = fixture(tmp.path());
        let output = tmp.path().join("locked.7z");
        create(
            &[lone],
            &output,
            Format::SevenZ,
            5,
            Some("right"),
            &[],
            &Progress::silent(),
        )
        .unwrap();
        // The header is encrypted: even the listing needs the password.
        let none = list(&output, None).unwrap_err();
        assert!(none.starts_with("password-required:"), "{none}");
        let wrong = list(&output, Some("wrong")).unwrap_err();
        assert!(wrong.starts_with("wrong-password:"), "{wrong}");
        let dest = tmp.path().join("dest");
        let wrong = extract(&output, &dest, Some("wrong"), false, &Progress::silent()).unwrap_err();
        assert!(wrong.starts_with("wrong-password:"), "{wrong}");
    }

    #[test]
    fn tar_family_round_trip() {
        for format in ["tar", "tar.gz", "tar.xz", "tar.zst"] {
            round_trip(format, None);
        }
    }

    #[test]
    fn password_only_for_zip_and_7z() {
        let tmp = tempfile::tempdir().unwrap();
        let (_, lone) = fixture(tmp.path());
        let error = create(
            &[lone],
            &tmp.path().join("a.tar.gz"),
            Format::TarGz,
            5,
            Some("x"),
            &[],
            &Progress::silent(),
        )
        .unwrap_err();
        assert!(error.starts_with("password-unsupported:"), "{error}");
    }

    #[test]
    fn everything_excluded() {
        let tmp = tempfile::tempdir().unwrap();
        let (project, _) = fixture(tmp.path());
        let error = create(
            &[project],
            &tmp.path().join("a.zip"),
            Format::Zip,
            5,
            None,
            &["proj*".into()],
            &Progress::silent(),
        )
        .unwrap_err();
        assert!(error.starts_with("nothing-to-archive:"), "{error}");
    }

    #[test]
    fn cancel_removes_the_partial_archive() {
        let tmp = tempfile::tempdir().unwrap();
        let (project, _) = fixture(tmp.path());
        let progress = Progress::silent();
        progress.cancel.store(true, Ordering::Relaxed);
        let output = tmp.path().join("a.zip");
        let error = create(&[project], &output, Format::Zip, 5, None, &[], &progress).unwrap_err();
        assert_eq!(error, "cancelled");
        assert!(!output.exists());
        assert!(!tmp.path().join("a.zip.partial").exists());
    }

    #[test]
    fn safe_relative_refuses_escapes() {
        assert_eq!(
            safe_relative("a/b/c.txt").unwrap(),
            PathBuf::from("a").join("b").join("c.txt")
        );
        assert_eq!(safe_relative("./a//b").unwrap(), PathBuf::from("a").join("b"));
        for bad in ["../evil", "a/../../evil", "/etc/passwd", "a/..", "..\\evil", "\\abs"] {
            assert!(safe_relative(bad).unwrap_err().starts_with("unsafe-entry:"), "{bad}");
        }
    }

    #[test]
    fn zip_slip_is_refused() {
        use zip::write::SimpleFileOptions;
        let tmp = tempfile::tempdir().unwrap();
        let archive = tmp.path().join("evil.zip");
        let mut zip = zip::ZipWriter::new(File::create(&archive).unwrap());
        zip.start_file("fine.txt", SimpleFileOptions::default()).unwrap();
        zip.write_all(b"ok").unwrap();
        zip.start_file("../escaped.txt", SimpleFileOptions::default()).unwrap();
        zip.write_all(b"pwned").unwrap();
        zip.finish().unwrap();

        let dest = tmp.path().join("dest");
        let error = extract(&archive, &dest, None, false, &Progress::silent()).unwrap_err();
        assert!(error.starts_with("unsafe-entry:"), "{error}");
        assert!(!tmp.path().join("escaped.txt").exists());
        assert!(!dest.join("fine.txt").exists(), "nothing written before the check");
    }

    #[test]
    fn tar_slip_is_refused() {
        let tmp = tempfile::tempdir().unwrap();
        let archive = tmp.path().join("evil.tar");
        let mut builder = tar::Builder::new(File::create(&archive).unwrap());
        let mut header = tar::Header::new_gnu();
        header.set_size(5);
        header.set_entry_type(tar::EntryType::Regular);
        // `set_path` refuses `..`, so the name is written raw, as an attacker would.
        let name = b"../escaped.txt";
        header.as_old_mut().name[..name.len()].copy_from_slice(name);
        header.set_cksum();
        builder.append(&header, &b"pwned"[..]).unwrap();
        builder.into_inner().unwrap();

        let dest = tmp.path().join("dest");
        let error = extract(&archive, &dest, None, false, &Progress::silent()).unwrap_err();
        assert!(error.starts_with("unsafe-entry:"), "{error}");
        assert!(!tmp.path().join("escaped.txt").exists());
    }

    #[cfg(unix)]
    #[test]
    fn links_are_not_followed() {
        let tmp = tempfile::tempdir().unwrap();
        let outside = tmp.path().join("outside");
        fs::create_dir_all(&outside).unwrap();

        // A tar with a link pointing out, then a file written "through" it.
        let archive = tmp.path().join("links.tar");
        let mut builder = tar::Builder::new(File::create(&archive).unwrap());
        let mut link = tar::Header::new_gnu();
        link.set_entry_type(tar::EntryType::Symlink);
        link.set_size(0);
        builder.append_link(&mut link, "out", &outside).unwrap();
        let mut file = tar::Header::new_gnu();
        file.set_size(5);
        file.set_entry_type(tar::EntryType::Regular);
        builder.append_data(&mut file, "out/pwned.txt", &b"pwned"[..]).unwrap();
        builder.into_inner().unwrap();

        let dest = tmp.path().join("dest");
        let result = extract(&archive, &dest, None, false, &Progress::silent()).unwrap();
        assert_eq!(result.skipped, 1);
        assert!(!outside.join("pwned.txt").exists());
        assert!(dest.join("out/pwned.txt").is_file());

        // A link already in the destination is not gone through either.
        let dest2 = tmp.path().join("dest2");
        fs::create_dir_all(&dest2).unwrap();
        std::os::unix::fs::symlink(&outside, dest2.join("out")).unwrap();
        let error = extract(&archive, &dest2, None, false, &Progress::silent()).unwrap_err();
        assert!(error.starts_with("unsafe-entry:"), "{error}");
        assert!(!outside.join("pwned.txt").exists());
    }

    #[test]
    fn duplicate_top_level_names() {
        let tmp = tempfile::tempdir().unwrap();
        fs::create_dir_all(tmp.path().join("a")).unwrap();
        fs::create_dir_all(tmp.path().join("b")).unwrap();
        fs::write(tmp.path().join("a/notes.txt"), "a").unwrap();
        fs::write(tmp.path().join("b/notes.txt"), "b").unwrap();
        let output = tmp.path().join("both.zip");
        create(
            &[tmp.path().join("a/notes.txt"), tmp.path().join("b/notes.txt")],
            &output,
            Format::Zip,
            1,
            None,
            &[],
            &Progress::silent(),
        )
        .unwrap();
        let names: Vec<String> = list(&output, None)
            .unwrap()
            .entries
            .into_iter()
            .map(|e| e.name)
            .collect();
        assert_eq!(names, vec!["notes.txt", "notes (2).txt"]);
    }

    #[test]
    fn single_gz_file() {
        let tmp = tempfile::tempdir().unwrap();
        let archive = tmp.path().join("notes.txt.gz");
        let mut encoder =
            flate2::write::GzEncoder::new(File::create(&archive).unwrap(), flate2::Compression::default());
        encoder.write_all(b"just one file").unwrap();
        encoder.finish().unwrap();

        assert_eq!(list(&archive, None).unwrap().format, "gz");
        let dest = tmp.path().join("dest");
        extract(&archive, &dest, None, false, &Progress::silent()).unwrap();
        assert_eq!(fs::read_to_string(dest.join("notes.txt")).unwrap(), "just one file");
    }

    #[test]
    fn unknown_format() {
        let tmp = tempfile::tempdir().unwrap();
        let archive = tmp.path().join("thing.rar");
        fs::write(&archive, b"Rar!\x1a\x07\x00 not supported").unwrap();
        let error = list(&archive, None).unwrap_err();
        assert_eq!(error, "unsupported-format: rar");
    }

    #[test]
    fn wildcards() {
        let m = |p: &str, t: &str| wildcard(&p.chars().collect::<Vec<_>>(), &t.chars().collect::<Vec<_>>());
        assert!(m("*.log", "debug.log"));
        assert!(m("node_modules", "node_modules"));
        assert!(m("a?c", "abc"));
        assert!(m("*", ""));
        assert!(!m("*.log", "debug.txt"));
        assert!(!m("dist", "distro"));
        assert!(m("*a*b", "xxaxxb"));
    }

    #[test]
    fn stems() {
        assert_eq!(archive_stem(Path::new("/x/photos.tar.gz")), "photos");
        assert_eq!(archive_stem(Path::new("Backup.ZIP")), "Backup");
        assert_eq!(archive_stem(Path::new("data.v2.7z")), "data.v2");
        assert_eq!(single_name(Path::new("notes.txt.gz")), "notes.txt");
    }
}
