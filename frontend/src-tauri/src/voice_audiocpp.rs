//! Dictation models audio.cpp runs (Fluid Speech Pro, Confucius4-R2T2, Kroko,
//! CrisperWhisper…): the program the natural voices use (`speech/engine.rs`),
//! started once more for the model in memory, and gone with it.
//!
//! A realtime model is given the sound while it is said, over one request
//! whose answer comes back at the same time: plain HTTP/1.1 on a socket,
//! which few clients do.

use crate::speech::engine;
use cortx_core::voice::VoiceModel;
use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::process::Child;
use std::sync::mpsc;
use std::time::{Duration, Instant};

/// What it is asked to listen for.
#[derive(Clone, Copy)]
pub struct Hints<'a> {
    /// `fr`
    pub language: &'a str,
    pub words: &'a [String],
}

pub struct Server {
    child: Child,
    port: u16,
    realtime: bool,
    language_as: Option<String>,
    vocabulary: bool,
    log: PathBuf,
    pub device: String,
}

impl Drop for Server {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
        let _ = std::fs::remove_file(&self.log);
    }
}

/// How long a model may take to load, from a slow disk.
const LOAD: Duration = Duration::from_secs(180);
/// What a request waits for the one before to be over (milliseconds).
const TURN_MS: u32 = 15_000;
/// Silence after the last word, for the models that wait for what follows (16 kHz samples).
const TAIL: usize = 4_800;

impl Server {
    /// `gpu`: on the graphics card.
    pub fn start(model: &VoiceModel, file: &Path, realtime: bool, gpu: bool) -> Result<Self, String> {
        if !engine::installed() {
            return Err("The program this model runs in is not downloaded: download the model again (Settings > Agents > Voice).".into());
        }
        let family = model.family.as_deref().ok_or("The catalog does not say which family this model is of.")?;
        let card = if gpu { Some(engine::device().ok_or("No graphics card for this model here.")?) } else { None };
        let (backend, index) = card.unwrap_or(("cpu", 0));
        let port = std::net::TcpListener::bind(("127.0.0.1", 0)).and_then(|l| l.local_addr()).map_err(|e| e.to_string())?.port();
        let threads = std::thread::available_parallelism().map_or(2, |n| (n.get() / 2).clamp(1, 8));
        let config = json!({
            "host": "127.0.0.1", "port": port, "backend": backend, "device": index, "threads": threads,
            "lazy_load": false, "cancel_on_disconnect": true, "ui": false,
            // As long as you speak: CortX ends it.
            "live_ingest": { "idle_timeout_ms": 0, "total_timeout_ms": 0 },
            "models": [{
                "id": "ear", "family": family, "path": file.to_string_lossy().replace('\\', "/"), "task": "asr",
                "mode": if realtime { "streaming" } else { "offline" },
            }],
        });
        let (path, log) = (engine::dir().join(format!("ear-{port}.json")), engine::dir().join(format!("ear-{port}.log")));
        std::fs::write(&path, config.to_string()).map_err(|e| e.to_string())?;
        let out = std::fs::File::create(&log).map_err(|e| e.to_string())?;
        let mut cmd = engine::command();
        cmd.arg("--config").arg(&path).arg("--no-ui").stdout(out.try_clone().map_err(|e| e.to_string())?).stderr(out);
        let child = cmd.spawn().map_err(|e| format!("The model's program does not start: {e}"))?;
        engine::tie(&child);
        let mut server = Self {
            child,
            port,
            realtime,
            language_as: model.language_as.clone(),
            vocabulary: cortx_core::voice::takes_words(model),
            log,
            device: card.map_or("CPU".into(), |(b, _)| format!("GPU ({})", if b == "metal" { "Metal" } else { "Vulkan" })),
        };
        let up = server.wait();
        let _ = std::fs::remove_file(&path);
        up?;
        // The first pass compiles what the card runs: better now than at the first word.
        // In a language it has: one made for French alone refuses any other.
        let any = model.languages.is_empty() || model.languages.iter().any(|l| l == "en" || l == "multilingual");
        let language = if any { "en" } else { &model.languages[0] };
        server.whole(&vec![0.0; 16_000], Hints { language, words: &[] }).map_err(|e| format!("The model did not load: {e}"))?;
        Ok(server)
    }

    pub fn pid(&self) -> u32 {
        self.child.id()
    }

    fn wait(&mut self) -> Result<(), String> {
        let begun = Instant::now();
        loop {
            if matches!(self.get("/health"), Ok(200)) {
                return Ok(());
            }
            if !matches!(self.child.try_wait(), Ok(None)) || begun.elapsed() > LOAD {
                return Err(self.why("no answer"));
            }
            std::thread::sleep(Duration::from_millis(50));
        }
    }

    /// Its own last words, when it says more than we know.
    fn why(&self, known: &str) -> String {
        let said = std::fs::read_to_string(&self.log).unwrap_or_default();
        // Not where the graphics cards are listed, with their "shared memory".
        let last = said.lines().rev().filter(|l| !l.starts_with("ggml_vulkan: ") || l.contains("rror")).find(|l| ["error", "fail", "memory", "invalid"].iter().any(|w| l.to_lowercase().contains(w)));
        format!("The model did not load: {}", last.unwrap_or(known).trim())
    }

    fn connect(&self) -> std::io::Result<TcpStream> {
        let s = TcpStream::connect_timeout(&([127, 0, 0, 1], self.port).into(), Duration::from_secs(5))?;
        s.set_nodelay(true)?;
        Ok(s)
    }

    fn get(&self, path: &str) -> std::io::Result<u16> {
        let mut s = self.connect()?;
        s.set_read_timeout(Some(Duration::from_secs(2)))?;
        write!(s, "GET {path} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n")?;
        Ok(Answer::read(s)?.status)
    }

    fn language(&self, code: &str) -> Option<String> {
        match self.language_as.as_deref() {
            Some("code") => Some(code.to_string()),
            Some("name") => language_name(code).map(str::to_string),
            _ => None,
        }
    }

    fn words(&self, words: &[String]) -> Option<String> {
        (self.vocabulary && !words.is_empty()).then(|| words.join(", "))
    }

    /// A whole recording (16 kHz), written out.
    pub fn whole(&self, audio16: &[f32], hints: Hints) -> Result<String, String> {
        if self.realtime {
            let mut live = self.live(hints)?;
            for second in audio16.chunks(16_000) {
                live.feed(second)?;
            }
            return live.finish();
        }
        let edge = "cortx-7c1f4e0a9b";
        let mut body = Vec::with_capacity(audio16.len() * 2 + 1024);
        let mut field = |name: &str, value: &str| body.extend_from_slice(format!("--{edge}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n{value}\r\n").as_bytes());
        field("model", "ear");
        field("busy_timeout_ms", &TURN_MS.to_string());
        if let Some(l) = self.language(hints.language) {
            field("language", &l);
        }
        if let Some(w) = self.words(hints.words) {
            field("prompt", &w);
        }
        body.extend_from_slice(format!("--{edge}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"said.wav\"\r\nContent-Type: audio/wav\r\n\r\n").as_bytes());
        body.extend_from_slice(&wav16(audio16));
        body.extend_from_slice(format!("\r\n--{edge}--\r\n").as_bytes());
        let ask = || -> std::io::Result<Answer> {
            let mut s = self.connect()?;
            write!(s, "POST /v1/audio/transcriptions HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\nContent-Type: multipart/form-data; boundary={edge}\r\nContent-Length: {}\r\n\r\n", body.len())?;
            s.write_all(&body)?;
            Answer::read(s)
        };
        let mut answer = ask().map_err(|e| format!("The model stopped answering: {e}"))?;
        let mut text = String::new();
        answer.body.read_to_string(&mut text).map_err(|e| e.to_string())?;
        let said: Value = serde_json::from_str(&text).unwrap_or_default();
        match said["text"].as_str() {
            Some(t) if answer.status == 200 => Ok(t.trim().to_string()),
            _ => Err(complaint(&said).unwrap_or(text)),
        }
    }

    /// Listen while it is said.
    pub fn live(&self, hints: Hints) -> Result<Live, String> {
        let mut query = format!("model=ear&sample_rate=16000&channels=1&sample_format=s16le&busy_timeout_ms={TURN_MS}");
        if let Some(l) = self.language(hints.language) {
            query += &format!("&language={}", encoded(&l));
        }
        if let Some(w) = self.words(hints.words) {
            query += &format!("&prompt={}", encoded(&w));
        }
        let open = || -> std::io::Result<(TcpStream, TcpStream)> {
            let mut s = self.connect()?;
            write!(s, "POST /v1/audio/transcriptions/live?{query} HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/octet-stream\r\nTransfer-Encoding: chunked\r\n\r\n")?;
            let back = s.try_clone()?;
            Ok((s, back))
        };
        let (out, back) = open().map_err(|e| format!("The model does not answer: {e}"))?;
        let (tell, heard) = mpsc::channel();
        std::thread::spawn(move || {
            if let Err(e) = listen(back, &tell) {
                let _ = tell.send(Heard::Failed(e));
            }
        });
        Ok(Live { out, heard, text: String::new() })
    }
}

enum Heard {
    /// All of it so far.
    Text(String),
    Over(String),
    Failed(String),
}

/// One passage being written out while it is said.
pub struct Live {
    out: TcpStream,
    heard: mpsc::Receiver<Heard>,
    text: String,
}

impl Live {
    pub fn feed(&mut self, audio16: &[f32]) -> Result<(), String> {
        if audio16.is_empty() {
            return Ok(());
        }
        let pcm = pcm16(audio16);
        let mut piece = format!("{:x}\r\n", pcm.len()).into_bytes();
        piece.extend_from_slice(&pcm);
        piece.extend_from_slice(b"\r\n");
        self.out.write_all(&piece).map_err(|e| match self.heard.try_iter().find_map(|h| if let Heard::Failed(e) = h { Some(e) } else { None }) {
            Some(said) => said,
            None => e.to_string(),
        })
    }

    /// What it has written so far.
    pub fn text(&mut self) -> Result<&str, String> {
        while let Ok(h) = self.heard.try_recv() {
            match h {
                Heard::Text(t) | Heard::Over(t) => self.text = t,
                Heard::Failed(e) => return Err(e),
            }
        }
        Ok(&self.text)
    }

    /// Nothing more to hear: the whole text.
    pub fn finish(mut self) -> Result<String, String> {
        self.feed(&[0.0; TAIL])?;
        self.out.write_all(b"0\r\n\r\n").map_err(|e| e.to_string())?;
        let end = Instant::now() + Duration::from_secs(60);
        loop {
            match self.heard.recv_timeout(end.saturating_duration_since(Instant::now())) {
                Ok(Heard::Text(_)) => {}
                Ok(Heard::Over(t)) => return Ok(t.trim().to_string()),
                Ok(Heard::Failed(e)) => return Err(e),
                Err(_) => return Err("The model stopped answering.".into()),
            }
        }
    }

    /// What it was writing is not wanted any more.
    pub fn leave(mut self) {
        let _ = self.out.write_all(b"0\r\n\r\n");
    }
}

fn listen(back: TcpStream, tell: &mpsc::Sender<Heard>) -> Result<(), String> {
    let lost = |e: std::io::Error| format!("The model stopped answering: {e}");
    let mut answer = Answer::read(back).map_err(lost)?;
    if answer.status != 200 {
        let mut text = String::new();
        let _ = answer.body.read_to_string(&mut text);
        return Err(complaint(&serde_json::from_str(&text).unwrap_or_default()).unwrap_or(text));
    }
    let mut kept = String::new();
    let mut line = Vec::new();
    loop {
        line.clear();
        if answer.body.read_until(b'\n', &mut line).map_err(lost)? == 0 {
            return Err("The model stopped before the end.".into());
        }
        let Some(said) = line.strip_prefix(b"data: ").and_then(|l| serde_json::from_slice::<Value>(l).ok()) else { continue };
        let heard = match said["type"].as_str().unwrap_or_default() {
            "transcript.text.delta" => {
                kept += said["delta"].as_str().unwrap_or_default();
                Heard::Text(kept.clone())
            }
            "transcript.text.partial" => Heard::Text(format!("{kept}{}", said["text"].as_str().unwrap_or_default())),
            "transcript.text.done" => Heard::Over(said["text"].as_str().unwrap_or(&kept).to_string()),
            _ => match complaint(&said) {
                Some(e) => return Err(e),
                None => continue,
            },
        };
        let over = matches!(heard, Heard::Over(_));
        if tell.send(heard).is_err() || over {
            return Ok(());
        }
    }
}

fn complaint(said: &Value) -> Option<String> {
    let e = said.get("error")?;
    Some(e["message"].as_str().or(e.as_str()).map_or_else(|| e.to_string(), str::to_string))
}

/// An HTTP answer: its status, then its body as it comes.
struct Answer {
    status: u16,
    body: Box<dyn BufRead + Send>,
}

impl Answer {
    fn read(s: TcpStream) -> std::io::Result<Self> {
        let mut from = BufReader::new(s);
        loop {
            let status = {
                let mut line = String::new();
                from.read_line(&mut line)?;
                line.split_whitespace().nth(1).and_then(|c| c.parse().ok()).ok_or_else(|| std::io::Error::other("not an HTTP answer"))?
            };
            let (mut chunked, mut length) = (false, None);
            loop {
                let mut line = String::new();
                if from.read_line(&mut line)? == 0 || line.trim().is_empty() {
                    break;
                }
                let (name, value) = line.split_once(':').unwrap_or_default();
                match name.to_ascii_lowercase().as_str() {
                    "transfer-encoding" => chunked = value.to_ascii_lowercase().contains("chunked"),
                    "content-length" => length = value.trim().parse::<u64>().ok(),
                    _ => {}
                }
            }
            if status == 100 {
                continue;
            }
            let body: Box<dyn BufRead + Send> = match (chunked, length) {
                (true, _) => Box::new(BufReader::new(Chunks { from, left: 0, over: false })),
                (_, Some(n)) => Box::new(from.take(n)),
                _ => Box::new(from),
            };
            return Ok(Self { status, body });
        }
    }
}

/// A body sent in pieces, put back together.
struct Chunks<R> {
    from: R,
    left: usize,
    over: bool,
}

impl<R: BufRead> Read for Chunks<R> {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        while self.left == 0 && !self.over {
            let mut line = String::new();
            if self.from.read_line(&mut line)? == 0 {
                self.over = true;
                break;
            }
            let size = line.split(';').next().unwrap_or_default().trim();
            if size.is_empty() {
                continue; // the end of the piece before
            }
            self.left = usize::from_str_radix(size, 16).map_err(std::io::Error::other)?;
            self.over = self.left == 0;
        }
        if self.over {
            return Ok(0);
        }
        let want = buf.len().min(self.left);
        let n = self.from.read(&mut buf[..want])?;
        self.left -= n;
        self.over = n == 0 && want > 0;
        Ok(n)
    }
}

fn encoded(text: &str) -> String {
    text.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

fn pcm16(audio: &[f32]) -> Vec<u8> {
    audio.iter().flat_map(|s| ((s.clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes()).collect()
}

/// 16 kHz, mono, 16 bits.
fn wav16(audio: &[f32]) -> Vec<u8> {
    let pcm = pcm16(audio);
    let n = pcm.len() as u32;
    let mut out = Vec::with_capacity(pcm.len() + 44);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&(36 + n).to_le_bytes());
    out.extend_from_slice(b"WAVEfmt ");
    out.extend_from_slice(&16u32.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&16_000u32.to_le_bytes());
    out.extend_from_slice(&32_000u32.to_le_bytes());
    out.extend_from_slice(&2u16.to_le_bytes());
    out.extend_from_slice(&16u16.to_le_bytes());
    out.extend_from_slice(b"data");
    out.extend_from_slice(&n.to_le_bytes());
    out.extend_from_slice(&pcm);
    out
}

/// As Qwen's family is told it. None: it finds the language.
fn language_name(code: &str) -> Option<&'static str> {
    Some(match code {
        "fr" => "French",
        "en" => "English",
        "de" => "German",
        "es" => "Spanish",
        "it" => "Italian",
        "pt" => "Portuguese",
        "nl" => "Dutch",
        "ru" => "Russian",
        "ja" => "Japanese",
        "ko" => "Korean",
        "zh" => "Chinese",
        "ar" => "Arabic",
        "tr" => "Turkish",
        "pl" => "Polish",
        "sv" => "Swedish",
        "hi" => "Hindi",
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn answered(raw: &'static [u8]) -> Answer {
        let l = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let to = l.local_addr().unwrap();
        std::thread::spawn(move || l.accept().unwrap().0.write_all(raw).unwrap());
        Answer::read(TcpStream::connect(to).unwrap()).unwrap()
    }

    #[test]
    fn an_answer_in_pieces_is_put_back_together() {
        // A line cut between two pieces, as the server may send it.
        let mut a = answered(b"HTTP/1.1 100 Continue\r\n\r\nHTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n6\r\ndata: \r\n8;x=1\r\n{\"a\":1}\n\r\n0\r\n\r\n");
        let mut all = String::new();
        a.body.read_to_string(&mut all).unwrap();
        assert_eq!((a.status, all.as_str()), (200, "data: {\"a\":1}\n"));
        let mut a = answered(b"HTTP/1.1 400 Bad\r\nContent-Length: 3\r\n\r\nno!");
        let mut all = String::new();
        a.body.read_to_string(&mut all).unwrap();
        assert_eq!((a.status, all.as_str()), (400, "no!"));
    }

    #[test]
    fn what_is_written_grows_then_is_over() {
        let l = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let to = l.local_addr().unwrap();
        std::thread::spawn(move || {
            let said = "data: {\"type\":\"transcript.text.delta\",\"delta\":\"Bonjour\"}\n\ndata: {\"type\":\"transcript.text.partial\",\"text\":\" tou\"}\n\ndata: {\"type\":\"transcript.text.done\",\"text\":\"Bonjour tous.\"}\n\n";
            write!(l.accept().unwrap().0, "HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n{said}", said.len()).unwrap();
        });
        let (tell, heard) = mpsc::channel();
        listen(TcpStream::connect(to).unwrap(), &tell).unwrap();
        let all: Vec<String> = heard.try_iter().map(|h| match h { Heard::Text(t) => t, Heard::Over(t) => format!("[{t}]"), Heard::Failed(e) => e }).collect();
        assert_eq!(all, ["Bonjour", "Bonjour tou", "[Bonjour tous.]"]);
    }

    #[test]
    fn a_wav_says_its_size() {
        let w = wav16(&[0.0, 1.0]);
        assert_eq!(w.len(), 48);
        assert_eq!(&w[40..44], &4u32.to_le_bytes());
        assert_eq!(&w[46..], &32767i16.to_le_bytes());
    }
}
