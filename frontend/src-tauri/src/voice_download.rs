//! Downloads for the local voice models (`voice_local.rs`).
//!
//! - A plain file: streamed to `<file>.part`, resumed from where it stopped
//!   when the server allows it (models weigh up to a few GB), checked against
//!   its size and sha256, then renamed.
//! - A file inside a zip archive (`entry`, a NuGet package for ONNX
//!   Runtime): only that file is read out of the archive, through range
//!   requests — its central directory, its local header, its compressed
//!   bytes — and inflated as it comes. A 200 MB package for a 17 MB DLL
//!   costs 17 MB. A server that ignores ranges gets the whole archive
//!   downloaded instead, and read from disk the same way.

use cortx_core::voice::VoiceFile;
use futures_util::StreamExt;
use sha2::{Digest, Sha256};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

pub const CANCELLED: &str = "Cancelled.";

fn builder() -> reqwest::ClientBuilder {
    // reqwest without a TLS provider of its own (the updater's set): ring.
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    reqwest::Client::builder()
}

/// For a program of ours on this machine: never through a proxy.
pub fn local_client() -> Result<reqwest::Client, String> {
    builder().no_proxy().build().map_err(|e| e.to_string())
}

pub fn client() -> Result<reqwest::Client, String> {
    builder()
        .user_agent(concat!("CortX/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(std::time::Duration::from_secs(20))
        .build()
        .map_err(|e| e.to_string())
}

/// What is told as bytes arrive: the file's own bytes written so far.
pub type OnBytes<'a> = dyn FnMut(u64) + Send + 'a;

/// Download one file of a model or component into `dir`.
pub async fn fetch(client: &reqwest::Client, file: &VoiceFile, dir: &Path, cancel: &AtomicBool, on_bytes: &mut OnBytes<'_>) -> Result<(), String> {
    let dest = dir.join(&file.path);
    if let Some(parent) = dest.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let part = part_path(&dest);
    let (hash, written) = match &file.entry {
        None => fetch_plain(client, &file.url, &part, cancel, on_bytes).await?,
        Some(entry) => fetch_entry(client, &file.url, entry, &part, cancel, on_bytes).await?,
    };
    if let Some(size) = file.size {
        if written != size {
            let _ = std::fs::remove_file(&part);
            return Err(format!("{}: got {written} bytes, expected {size}.", file.path));
        }
    }
    if let Some(sha) = &file.sha256 {
        if !hash.eq_ignore_ascii_case(sha) {
            let _ = std::fs::remove_file(&part);
            return Err(format!("{}: the file does not match its checksum (sha256).", file.path));
        }
    }
    std::fs::rename(&part, &dest).map_err(|e| e.to_string())
}

fn part_path(dest: &Path) -> PathBuf {
    let mut name = dest.file_name().map(|n| n.to_os_string()).unwrap_or_default();
    name.push(".part");
    dest.with_file_name(name)
}

/// A writer that hashes and counts what goes through it.
struct Sink<'a, 'b> {
    file: std::fs::File,
    hasher: Sha256,
    written: u64,
    on_bytes: &'a mut OnBytes<'b>,
}

impl Write for Sink<'_, '_> {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        let n = self.file.write(buf)?;
        self.hasher.update(&buf[..n]);
        self.written += n as u64;
        (self.on_bytes)(self.written);
        Ok(n)
    }
    fn flush(&mut self) -> std::io::Result<()> {
        self.file.flush()
    }
}

async fn fetch_plain(client: &reqwest::Client, url: &str, part: &Path, cancel: &AtomicBool, on_bytes: &mut OnBytes<'_>) -> Result<(String, u64), String> {
    // Pick up a part already there: hash it, ask for the rest.
    let mut hasher = Sha256::new();
    let mut have = 0u64;
    if let Ok(mut f) = std::fs::File::open(part) {
        let mut buf = vec![0u8; 1 << 20];
        loop {
            let n = f.read(&mut buf).map_err(|e| e.to_string())?;
            if n == 0 {
                break;
            }
            hasher.update(&buf[..n]);
            have += n as u64;
        }
    }
    let mut req = client.get(url);
    if have > 0 {
        req = req.header(reqwest::header::RANGE, format!("bytes={have}-"));
    }
    let resp = req.send().await.map_err(|e| e.to_string())?;
    let status = resp.status();
    if status == reqwest::StatusCode::RANGE_NOT_SATISFIABLE && have > 0 {
        // The part is the whole file already.
        return Ok((hex(hasher.finalize().as_slice()), have));
    }
    if !status.is_success() {
        return Err(format!("{url}: HTTP {status}"));
    }
    let resumed = have > 0 && status == reqwest::StatusCode::PARTIAL_CONTENT;
    if !resumed {
        hasher = Sha256::new();
        have = 0;
    }
    let file = std::fs::OpenOptions::new()
        .create(true)
        .write(true)
        .append(resumed)
        .truncate(!resumed)
        .open(part)
        .map_err(|e| e.to_string())?;
    let mut sink = Sink { file, hasher, written: have, on_bytes };
    (sink.on_bytes)(have);
    let mut stream = resp.bytes_stream();
    while let Some(chunk) = stream.next().await {
        if cancel.load(Ordering::Relaxed) {
            return Err(CANCELLED.into());
        }
        let chunk = chunk.map_err(|e| e.to_string())?;
        sink.write_all(&chunk).map_err(|e| e.to_string())?;
    }
    sink.flush().map_err(|e| e.to_string())?;
    Ok((hex(sink.hasher.finalize().as_slice()), sink.written))
}

// ---------------------------------------------------------------------------
// One file out of a zip archive
// ---------------------------------------------------------------------------

/// Where the archive is read from: the server (range requests) or a copy on disk.
enum Source<'a> {
    Http { client: &'a reqwest::Client, url: &'a str, len: u64 },
    File { path: PathBuf, len: u64 },
}

impl Source<'_> {
    fn len(&self) -> u64 {
        match self {
            Source::Http { len, .. } | Source::File { len, .. } => *len,
        }
    }

    async fn read(&self, start: u64, len: u64) -> Result<Vec<u8>, String> {
        match self {
            Source::Http { client, url, .. } => {
                let resp = client
                    .get(*url)
                    .header(reqwest::header::RANGE, format!("bytes={}-{}", start, start + len - 1))
                    .send()
                    .await
                    .map_err(|e| e.to_string())?;
                if resp.status() != reqwest::StatusCode::PARTIAL_CONTENT {
                    return Err(format!("{url}: HTTP {} to a range request", resp.status()));
                }
                Ok(resp.bytes().await.map_err(|e| e.to_string())?.to_vec())
            }
            Source::File { path, .. } => {
                let mut f = std::fs::File::open(path).map_err(|e| e.to_string())?;
                f.seek(SeekFrom::Start(start)).map_err(|e| e.to_string())?;
                let mut buf = vec![0u8; len as usize];
                f.read_exact(&mut buf).map_err(|e| e.to_string())?;
                Ok(buf)
            }
        }
    }

    /// Stream `len` bytes from `start` into `out`.
    async fn stream_into(&self, start: u64, len: u64, out: &mut (dyn Write + Send), cancel: &AtomicBool) -> Result<(), String> {
        match self {
            Source::Http { client, url, .. } => {
                let resp = client
                    .get(*url)
                    .header(reqwest::header::RANGE, format!("bytes={}-{}", start, start + len - 1))
                    .send()
                    .await
                    .map_err(|e| e.to_string())?;
                if resp.status() != reqwest::StatusCode::PARTIAL_CONTENT {
                    return Err(format!("{url}: HTTP {} to a range request", resp.status()));
                }
                let mut stream = resp.bytes_stream();
                while let Some(chunk) = stream.next().await {
                    if cancel.load(Ordering::Relaxed) {
                        return Err(CANCELLED.into());
                    }
                    out.write_all(&chunk.map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
                }
                Ok(())
            }
            Source::File { path, .. } => {
                let mut f = std::fs::File::open(path).map_err(|e| e.to_string())?;
                f.seek(SeekFrom::Start(start)).map_err(|e| e.to_string())?;
                let mut left = len;
                let mut buf = vec![0u8; 1 << 20];
                while left > 0 {
                    if cancel.load(Ordering::Relaxed) {
                        return Err(CANCELLED.into());
                    }
                    let take = left.min(buf.len() as u64) as usize;
                    let n = f.read(&mut buf[..take]).map_err(|e| e.to_string())?;
                    if n == 0 {
                        return Err("The archive ended early.".into());
                    }
                    out.write_all(&buf[..n]).map_err(|e| e.to_string())?;
                    left -= n as u64;
                }
                Ok(())
            }
        }
    }
}

fn u16_at(b: &[u8], i: usize) -> u16 {
    u16::from_le_bytes([b[i], b[i + 1]])
}
fn u32_at(b: &[u8], i: usize) -> u32 {
    u32::from_le_bytes([b[i], b[i + 1], b[i + 2], b[i + 3]])
}
fn u64_at(b: &[u8], i: usize) -> u64 {
    u64::from_le_bytes(b[i..i + 8].try_into().unwrap())
}

/// An entry of the central directory.
#[derive(Debug, PartialEq)]
pub(crate) struct ZipEntry {
    pub method: u16,
    pub compressed: u64,
    pub size: u64,
    pub local_offset: u64,
}

/// The central directory's offset and size, from the archive's tail — or,
/// in a zip64 archive, where its zip64 record is.
pub(crate) fn central_directory(tail: &[u8]) -> Result<(u64, u64, Option<u64>), String> {
    let eocd = tail.windows(4).rposition(|w| w == [0x50, 0x4b, 0x05, 0x06]).ok_or("Not a zip archive (no end of central directory).")?;
    if tail.len() < eocd + 22 {
        return Err("Truncated zip archive.".into());
    }
    let size = u32_at(tail, eocd + 12) as u64;
    let offset = u32_at(tail, eocd + 16) as u64;
    if size != 0xFFFF_FFFF && offset != 0xFFFF_FFFF {
        return Ok((offset, size, None));
    }
    // Zip64: its locator sits just before, and says where its record is.
    if eocd < 20 || u32_at(tail, eocd - 20) != 0x0706_4b50 {
        return Err("Zip64 archive without its locator.".into());
    }
    Ok((0, 0, Some(u64_at(tail, eocd - 20 + 8))))
}

/// Find `name` in a central directory.
pub(crate) fn find_entry(cd: &[u8], name: &str) -> Result<ZipEntry, String> {
    let mut i = 0;
    while i + 46 <= cd.len() && u32_at(cd, i) == 0x0201_4b50 {
        let method = u16_at(cd, i + 10);
        let mut compressed = u32_at(cd, i + 20) as u64;
        let mut size = u32_at(cd, i + 24) as u64;
        let name_len = u16_at(cd, i + 28) as usize;
        let extra_len = u16_at(cd, i + 30) as usize;
        let comment_len = u16_at(cd, i + 32) as usize;
        let mut local_offset = u32_at(cd, i + 42) as u64;
        let entry_name = &cd[i + 46..(i + 46 + name_len).min(cd.len())];
        if entry_name == name.as_bytes() {
            // Zip64 sizes and offset, in that order, for those at their maximum.
            let extra = &cd[i + 46 + name_len..(i + 46 + name_len + extra_len).min(cd.len())];
            let mut j = 0;
            while j + 4 <= extra.len() {
                let id = u16_at(extra, j);
                let len = u16_at(extra, j + 2) as usize;
                if id == 0x0001 {
                    let mut k = j + 4;
                    for field in [&mut size, &mut compressed, &mut local_offset] {
                        if *field == 0xFFFF_FFFF && k + 8 <= j + 4 + len {
                            *field = u64_at(extra, k);
                            k += 8;
                        }
                    }
                }
                j += 4 + len;
            }
            return Ok(ZipEntry { method, compressed, size, local_offset });
        }
        i += 46 + name_len + extra_len + comment_len;
    }
    Err(format!("'{name}' is not in the archive."))
}

async fn fetch_entry(client: &reqwest::Client, url: &str, entry: &str, part: &Path, cancel: &AtomicBool, on_bytes: &mut OnBytes<'_>) -> Result<(String, u64), String> {
    // The archive's length, and whether it can be read in pieces.
    let probe = client.get(url).header(reqwest::header::RANGE, "bytes=0-0").send().await.map_err(|e| e.to_string())?;
    let ranged_len = (probe.status() == reqwest::StatusCode::PARTIAL_CONTENT)
        .then(|| probe.headers().get(reqwest::header::CONTENT_RANGE).and_then(|v| v.to_str().ok()).and_then(|v| v.rsplit('/').next()).and_then(|n| n.parse::<u64>().ok()))
        .flatten();
    drop(probe);
    let archive_copy = part.with_extension("zip.part");
    let source = match ranged_len {
        Some(len) => Source::Http { client, url, len },
        None => {
            // No ranges: the whole archive, then read from disk.
            let mut ignore = |_: u64| {};
            fetch_plain(client, url, &archive_copy, cancel, &mut ignore).await?;
            let len = std::fs::metadata(&archive_copy).map_err(|e| e.to_string())?.len();
            Source::File { path: archive_copy.clone(), len }
        }
    };
    let result = extract(&source, entry, part, cancel, on_bytes).await;
    let _ = std::fs::remove_file(&archive_copy);
    result
}

async fn extract(source: &Source<'_>, entry: &str, part: &Path, cancel: &AtomicBool, on_bytes: &mut OnBytes<'_>) -> Result<(String, u64), String> {
    let len = source.len();
    let tail_len = len.min(66_000);
    let tail_start = len - tail_len;
    let tail = source.read(tail_start, tail_len).await?;
    let (mut cd_offset, mut cd_size, zip64) = central_directory(&tail)?;
    if let Some(record) = zip64 {
        let rec = source.read(record, 56).await?;
        if u32_at(&rec, 0) != 0x0606_4b50 {
            return Err("Bad zip64 record.".into());
        }
        cd_size = u64_at(&rec, 40);
        cd_offset = u64_at(&rec, 48);
    }
    let cd = source.read(cd_offset, cd_size).await?;
    let e = find_entry(&cd, entry)?;
    let local = source.read(e.local_offset, 30).await?;
    if u32_at(&local, 0) != 0x0403_4b50 {
        return Err("Bad local header in the archive.".into());
    }
    let data_start = e.local_offset + 30 + u16_at(&local, 26) as u64 + u16_at(&local, 28) as u64;
    let file = std::fs::File::create(part).map_err(|e| e.to_string())?;
    let mut sink = Sink { file, hasher: Sha256::new(), written: 0, on_bytes };
    match e.method {
        0 => source.stream_into(data_start, e.compressed, &mut sink, cancel).await?,
        8 => {
            let mut inflater = flate2::write::DeflateDecoder::new(&mut sink);
            source.stream_into(data_start, e.compressed, &mut inflater, cancel).await?;
            inflater.finish().map_err(|e| e.to_string())?;
        }
        m => return Err(format!("Unsupported compression in the archive ({m}).")),
    }
    sink.flush().map_err(|e| e.to_string())?;
    if sink.written != e.size {
        return Err(format!("{entry}: {} bytes out of the archive, expected {}.", sink.written, e.size));
    }
    Ok((hex(sink.hasher.finalize().as_slice()), sink.written))
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A zip built by hand: one stored entry and one deflated entry.
    fn sample_zip() -> Vec<u8> {
        let mut out = Vec::new();
        let mut cd = Vec::new();
        let mut add = |name: &str, data: &[u8], method: u16, out: &mut Vec<u8>, cd: &mut Vec<u8>| {
            let body = if method == 8 {
                let mut enc = flate2::write::DeflateEncoder::new(Vec::new(), flate2::Compression::default());
                enc.write_all(data).unwrap();
                enc.finish().unwrap()
            } else {
                data.to_vec()
            };
            let offset = out.len() as u32;
            out.extend_from_slice(&0x0403_4b50u32.to_le_bytes());
            out.extend_from_slice(&[20, 0, 0, 0]);
            out.extend_from_slice(&method.to_le_bytes());
            out.extend_from_slice(&[0; 8]); // time, date, crc
            out.extend_from_slice(&(body.len() as u32).to_le_bytes());
            out.extend_from_slice(&(data.len() as u32).to_le_bytes());
            out.extend_from_slice(&(name.len() as u16).to_le_bytes());
            out.extend_from_slice(&0u16.to_le_bytes());
            out.extend_from_slice(name.as_bytes());
            out.extend_from_slice(&body);
            cd.extend_from_slice(&0x0201_4b50u32.to_le_bytes());
            cd.extend_from_slice(&[20, 0, 20, 0, 0, 0]);
            cd.extend_from_slice(&method.to_le_bytes());
            cd.extend_from_slice(&[0; 8]);
            cd.extend_from_slice(&(body.len() as u32).to_le_bytes());
            cd.extend_from_slice(&(data.len() as u32).to_le_bytes());
            cd.extend_from_slice(&(name.len() as u16).to_le_bytes());
            cd.extend_from_slice(&[0; 12]); // extra, comment, disk, attrs (2+2+2+2+4)
            cd.extend_from_slice(&offset.to_le_bytes());
            cd.extend_from_slice(name.as_bytes());
        };
        add("a/stored.txt", b"hello", 0, &mut out, &mut cd);
        let big = "voice ".repeat(5000);
        add("runtimes/x/lib.dll", big.as_bytes(), 8, &mut out, &mut cd);
        let cd_offset = out.len() as u32;
        out.extend_from_slice(&cd);
        out.extend_from_slice(&0x0605_4b50u32.to_le_bytes());
        out.extend_from_slice(&[0; 4]);
        out.extend_from_slice(&2u16.to_le_bytes());
        out.extend_from_slice(&2u16.to_le_bytes());
        out.extend_from_slice(&(cd.len() as u32).to_le_bytes());
        out.extend_from_slice(&cd_offset.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out
    }

    #[test]
    fn one_file_out_of_a_zip() {
        let zip = sample_zip();
        let dir = std::env::temp_dir().join(format!("cortx-zip-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("a.zip");
        std::fs::write(&path, &zip).unwrap();
        let source = Source::File { path: path.clone(), len: zip.len() as u64 };
        let rt = tokio::runtime::Builder::new_current_thread().build().unwrap();
        let cancel = AtomicBool::new(false);
        let mut seen = 0u64;
        let mut on = |n: u64| seen = n;
        let out = dir.join("lib.dll.part");
        let (sha, n) = rt.block_on(extract(&source, "runtimes/x/lib.dll", &out, &cancel, &mut on)).unwrap();
        let expected = "voice ".repeat(5000);
        assert_eq!(std::fs::read(&out).unwrap(), expected.as_bytes());
        assert_eq!(n, expected.len() as u64);
        assert_eq!(seen, n);
        assert_eq!(sha, hex(Sha256::digest(expected.as_bytes()).as_slice()));
        let (_, n) = rt.block_on(extract(&source, "a/stored.txt", &out, &cancel, &mut |_| {})).unwrap();
        assert_eq!(n, 5);
        assert!(rt.block_on(extract(&source, "missing", &out, &cancel, &mut |_| {})).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
