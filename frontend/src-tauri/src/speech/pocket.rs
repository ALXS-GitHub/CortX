//! Pocket TTS 3.3 in French (Kyutai, CC BY 4.0), as exported to ONNX: a small
//! language model of sound writes it 80 ms at a time, a decoder turns that
//! into a wave. Each voice is the state the model is in after hearing it.

use super::{read, session, Noise, Voice};
use ort::memory::Allocator;
use ort::session::{Session, SessionInputValue};
use ort::value::{DynValue, Tensor};
use serde::Deserialize;
use std::borrow::Cow;
use std::collections::HashMap;
use std::path::Path;

pub const VOICES: &[&str] = &["cosette", "eponine", "fantine", "azelma", "alba", "jean", "marius", "javert"];

#[derive(Deserialize)]
struct Bundle {
    temperature: f32,
    eos_threshold: f32,
    min_frames_before_eos: usize,
    sample_rate: u32,
    samples_per_frame: usize,
    latent_dim: usize,
    conditioning_dim: usize,
    max_token_per_chunk: usize,
    replace_characters: HashMap<char, String>,
    flow_lm_state_manifest: Vec<State>,
    mimi_state_manifest: Vec<State>,
}

/// A piece of what a network remembers from one step to the next.
#[derive(Deserialize)]
struct State {
    module: String,
    key: String,
    input_name: String,
    output_name: String,
    shape: Vec<usize>,
    dtype: String,
    fill: String,
}

/// `module/key` to its shape and its bytes.
type Snapshot = HashMap<String, (Vec<usize>, Vec<u8>)>;

pub struct Pocket {
    b: Bundle,
    words: Words,
    voices: HashMap<String, Snapshot>,
    text: Session,
    main: Session,
    flow: Session,
    decoder: Session,
}

impl Pocket {
    pub fn load(dir: &Path) -> Result<Self, String> {
        let voices = std::fs::read(dir.join("voices.bin")).map_err(|e| format!("voices.bin: {e}"))?;
        Ok(Self {
            b: read(&dir.join("bundle.json"))?,
            words: Words::load(&dir.join("tokenizer.json"))?,
            voices: snapshots(&voices).ok_or("voices.bin is damaged.")?,
            text: session(&dir.join("text_conditioner_int8.onnx"))?,
            main: session(&dir.join("flow_lm_main_int8.onnx"))?,
            flow: session(&dir.join("flow_lm_flow_int8.onnx"))?,
            decoder: session(&dir.join("mimi_decoder_int8.onnx"))?,
        })
    }

    /// One passage, short enough for the model.
    fn passage(&mut self, text: &str, voice: &str, noise: &mut Noise) -> Result<Vec<f32>, String> {
        let e = |e: ort::Error| e.to_string();
        let dim = self.b.latent_dim;
        let ids = self.words.numbers(text);
        let n = ids.len();
        let snapshot = self.voices.get(voice).ok_or_else(|| format!("no voice '{voice}'"))?;
        let mut state = self.b.flow_lm_state_manifest.iter().map(|s| start(s, Some(snapshot))).collect::<Result<Vec<_>, _>>()?;

        let mut out = self.text.run(ort::inputs!["token_ids" => Tensor::from_array(([1, n], ids)).map_err(e)?]).map_err(e)?;
        let meaning = out.remove("text_embeddings").ok_or("no text_embeddings")?;
        drop(out);
        let none = Allocator::default();
        let no_sound = Tensor::<f32>::new(&none, [1usize, 0, dim]).map_err(e)?;
        let no_text = Tensor::<f32>::new(&none, [1usize, 0, self.b.conditioning_dim]).map_err(e)?;
        step(&mut self.main, &self.b.flow_lm_state_manifest, &mut state, vec![("sequence", (&no_sound).into()), ("text_embeddings", (&meaning).into())])?;

        // What is left unsaid after the model says it has finished.
        // (Kyutai's own count, 3 or 5, cuts some last syllables.)
        let after = if text.split_whitespace().count() <= 4 { 7 } else { 6 };
        let most = ((n as f32 / 3.0 + 2.0) * self.b.sample_rate as f32 / self.b.samples_per_frame as f32).ceil() as usize;
        let (mut last, mut sound) = (vec![f32::NAN; dim], Vec::new());
        let mut ended = None;
        for frame in 0..most {
            let heard = Tensor::from_array(([1, 1, dim], last)).map_err(e)?;
            let mut out = step(&mut self.main, &self.b.flow_lm_state_manifest, &mut state, vec![("sequence", (&heard).into()), ("text_embeddings", (&no_text).into())])?;
            let over = out.remove("eos_logit").ok_or("no eos_logit")?.try_extract_tensor::<f32>().map_err(e)?.1[0];
            if ended.is_none() && frame >= self.b.min_frames_before_eos && over > self.b.eos_threshold {
                ended = Some(frame);
            }
            if ended.is_some_and(|f| frame >= f + after) {
                break;
            }
            let conditioning = out.remove("conditioning").ok_or("no conditioning")?;
            let from: Vec<f32> = noise.take(dim).into_iter().map(|x| x * self.b.temperature.sqrt()).collect();
            let run = self
                .flow
                .run(ort::inputs![
                    "c" => &conditioning,
                    "s" => Tensor::from_array(([1usize, 1], vec![0.0f32])).map_err(e)?,
                    "t" => Tensor::from_array(([1usize, 1], vec![1.0f32])).map_err(e)?,
                    "x" => Tensor::from_array(([1, dim], from.clone())).map_err(e)?,
                ])
                .map_err(e)?;
            let way = run["flow_dir"].try_extract_tensor::<f32>().map_err(e)?.1;
            last = from.iter().zip(way).map(|(x, d)| x + d).collect();
            sound.extend_from_slice(&last);
        }
        let frames = sound.len() / dim;
        if frames == 0 {
            return Ok(Vec::new());
        }
        let mut state = self.b.mimi_state_manifest.iter().map(|s| start(s, None)).collect::<Result<Vec<_>, _>>()?;
        let latent = Tensor::from_array(([1, frames, dim], sound)).map_err(e)?;
        let mut out = step(&mut self.decoder, &self.b.mimi_state_manifest, &mut state, vec![("latent", (&latent).into())])?;
        let audio = out.remove("audio").ok_or("no audio")?;
        Ok(audio.try_extract_tensor::<f32>().map_err(e)?.1.to_vec())
    }
}

impl Voice for Pocket {
    fn say(&mut self, text: &str, voice: &str, _language: &str, speed: f32) -> Result<(Vec<f32>, u32), String> {
        let text = prepare(text, &self.b.replace_characters);
        let mut noise = Noise::default();
        let mut sound = Vec::new();
        for passage in passages(&text, self.b.max_token_per_chunk, |t| self.words.numbers(t).len()) {
            sound.extend(self.passage(&passage, voice, &mut noise)?);
        }
        // It has no speed of its own: the passage is drawn closer, its pitch kept.
        Ok((stretch(&sound, speed, self.b.sample_rate), self.b.sample_rate))
    }
}

/// Run a network, its memory given and taken back.
fn step<'a>(session: &mut Session, manifest: &[State], state: &mut Vec<DynValue>, inputs: Vec<(&'static str, SessionInputValue<'a>)>) -> Result<HashMap<String, DynValue>, String> {
    let mut all: Vec<(Cow<'_, str>, SessionInputValue<'_>)> = inputs.into_iter().map(|(k, v)| (Cow::from(k), v)).collect();
    all.extend(manifest.iter().zip(state.iter()).map(|(s, v)| (Cow::from(s.input_name.as_str()), SessionInputValue::from(v))));
    let out = session.run(all).map_err(|e| e.to_string())?;
    let mut out: HashMap<String, DynValue> = out.into_iter().map(|(k, v)| (k.to_string(), v)).collect();
    *state = manifest.iter().map(|s| out.remove(&s.output_name).ok_or_else(|| format!("no {}", s.output_name))).collect::<Result<_, _>>()?;
    Ok(out)
}

/// What a network remembers at first: nothing, or the voice.
fn start(s: &State, voice: Option<&Snapshot>) -> Result<DynValue, String> {
    let e = |e: ort::Error| e.to_string();
    let from = voice.and_then(|v| v.get(&format!("{}/{}", s.module, s.key)));
    let n: usize = s.shape.iter().product();
    let none = Allocator::default();
    Ok(match s.dtype.as_str() {
        "int64" => {
            let v = from.and_then(|(_, b)| b.get(..8)).map_or(0, |b| i64::from_le_bytes(b.try_into().unwrap_or_default()));
            Tensor::from_array((s.shape.clone(), vec![v; n])).map_err(e)?.into_dyn()
        }
        "bool" => Tensor::from_array((s.shape.clone(), vec![s.fill == "ones"; n])).map_err(e)?.into_dyn(),
        _ if n == 0 => Tensor::<f32>::new(&none, s.shape.iter().map(|d| *d as i64).collect::<Vec<i64>>()).map_err(e)?.into_dyn(),
        _ => {
            let mut all = vec![0.0f32; n];
            if let Some((shape, bytes)) = from {
                // The voice fills the beginning of the third dimension (time).
                if shape.len() != 5 || s.shape.len() != 5 || shape[2] > s.shape[2] || shape[3..] != s.shape[3..] || shape[..2] != s.shape[..2] {
                    return Err(format!("{}: {shape:?} does not fit {:?}", s.key, s.shape));
                }
                let each = shape[3] * shape[4];
                for part in 0..shape[0] * shape[1] {
                    let (to, at) = (part * s.shape[2] * each, part * shape[2] * each);
                    for (x, b) in all[to..to + shape[2] * each].iter_mut().zip(bytes[at * 4..].chunks_exact(4)) {
                        *x = f32::from_le_bytes([b[0], b[1], b[2], b[3]]);
                    }
                }
            }
            Tensor::from_array((s.shape.clone(), all)).map_err(e)?.into_dyn()
        }
    })
}

/// `voices.bin`: for each voice, its tensors with their names and shapes.
fn snapshots(all: &[u8]) -> Option<HashMap<String, Snapshot>> {
    struct Bytes<'a>(&'a [u8]);
    impl<'a> Bytes<'a> {
        fn take(&mut self, n: usize) -> Option<&'a [u8]> {
            let (a, b) = self.0.split_at_checked(n)?;
            self.0 = b;
            Some(a)
        }
        fn short(&mut self) -> Option<usize> {
            self.take(2).map(|b| u16::from_le_bytes([b[0], b[1]]) as usize)
        }
        fn long(&mut self) -> Option<usize> {
            self.take(4).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]) as usize)
        }
        fn name(&mut self) -> Option<String> {
            let n = self.short()?;
            String::from_utf8(self.take(n)?.to_vec()).ok()
        }
    }
    let mut b = Bytes(all);
    if b.take(5)? != b"PTVB1" {
        return None;
    }
    let mut out = HashMap::new();
    for _ in 0..b.long()? {
        let (name, count) = (b.name()?, b.short()?);
        let mut voice = Snapshot::new();
        for _ in 0..count {
            let key = b.name()?;
            let kind = b.take(2)?;
            let shape = (0..kind[1]).map(|_| b.long()).collect::<Option<Vec<_>>>()?;
            let n = b.long()?;
            let data = b.take(n)?.to_vec();
            if kind[0] == 0 && data.len() != shape.iter().product::<usize>() * 4 {
                return None;
            }
            voice.insert(key, (shape, data));
        }
        out.insert(name, voice);
    }
    Some(out)
}

// --- the text ---

fn prepare(text: &str, replace: &HashMap<char, String>) -> String {
    let mut out = String::new();
    for c in text.chars() {
        match c {
            ';' => out.push(','),
            '\u{2600}'..='\u{27BF}' | '\u{1F000}'..='\u{1FAFF}' | '\u{FE00}'..='\u{FE0F}' | '\u{200B}'..='\u{200D}' => {}
            '*' | '_' | '#' | '|' | '~' | '`' => out.push(' '),
            c if c.is_whitespace() || c.is_control() => out.push(' '),
            c => match replace.get(&c) {
                Some(r) => out.push_str(r),
                None => out.push(c),
            },
        }
    }
    let text = out.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut rest = text.chars();
    let mut text: String = rest.next().map(|c| c.to_uppercase().collect::<String>() + rest.as_str()).unwrap_or_default();
    if text.ends_with(char::is_alphanumeric) {
        text.push('.');
    }
    text
}

/// The text in passages of `most` tokens, cut after sentences, else after commas.
fn passages(text: &str, most: usize, count: impl Fn(&str) -> usize) -> Vec<String> {
    let cut = |text: &str, marks: &[char]| -> Vec<String> {
        let mut out = vec![String::new()];
        for word in text.split_whitespace() {
            let last = out.len() - 1;
            if !out[last].is_empty() {
                out[last].push(' ');
            }
            out[last].push_str(word);
            if word.ends_with(marks) {
                out.push(String::new());
            }
        }
        out.retain(|s| !s.is_empty());
        out
    };
    let mut out: Vec<String> = Vec::new();
    for sentence in cut(text, &['.', '!', '?', '…']) {
        let parts = if count(&sentence) > most { cut(&sentence, &[',', ':']) } else { vec![sentence] };
        for part in parts {
            match out.last_mut() {
                Some(last) if count(&format!("{last} {part}")) <= most => {
                    last.push(' ');
                    last.push_str(&part);
                }
                _ => out.push(part),
            }
        }
    }
    out
}

/// The model's words (a SentencePiece unigram vocabulary): the likeliest way
/// to cut each of yours up; bytes for what it has no piece for.
struct Words {
    pieces: HashMap<String, (i64, f64)>,
    longest: usize,
    unknown: f64,
}

impl Words {
    fn load(path: &Path) -> Result<Self, String> {
        #[derive(Deserialize)]
        struct File {
            model: Model,
        }
        #[derive(Deserialize)]
        struct Model {
            vocab: Vec<(String, f64)>,
        }
        let vocab = read::<File>(path)?.model.vocab;
        let least = vocab.iter().map(|(_, s)| *s).fold(0.0, f64::min);
        Ok(Self {
            longest: vocab.iter().map(|(p, _)| p.chars().count()).max().unwrap_or(1),
            unknown: least - 10.0,
            pieces: vocab.into_iter().enumerate().map(|(i, (p, s))| (p, (i as i64, s))).collect(),
        })
    }

    fn numbers(&self, text: &str) -> Vec<i64> {
        text.split(' ').flat_map(|w| self.word(&format!("▁{w}"))).collect()
    }

    fn word(&self, word: &str) -> Vec<i64> {
        let chars: Vec<char> = word.chars().collect();
        // The best score up to each character, and where its last piece starts.
        let mut best = vec![(f64::NEG_INFINITY, 0usize, None); chars.len() + 1];
        best[0].0 = 0.0;
        for end in 1..=chars.len() {
            for start in end.saturating_sub(self.longest)..end {
                let piece: String = chars[start..end].iter().collect();
                let (score, id) = match self.pieces.get(&piece) {
                    Some((id, s)) => (*s, Some(*id)),
                    None if end - start == 1 => (self.unknown, None),
                    None => continue,
                };
                if best[start].0 + score > best[end].0 {
                    best[end] = (best[start].0 + score, start, id);
                }
            }
        }
        let (mut out, mut at) = (Vec::new(), chars.len());
        while at > 0 {
            let (_, start, id) = best[at];
            match id {
                Some(id) => out.push(id),
                None => out.extend(chars[start].to_string().bytes().rev().map(|b| self.pieces.get(&format!("<0x{b:02X}>")).map_or(0, |p| p.0))),
            }
            at = start;
        }
        out.reverse();
        out
    }
}

/// Faster or slower at the same pitch: pieces of 40 ms laid over one another
/// where they match best (WSOLA).
fn stretch(sound: &[f32], speed: f32, rate: u32) -> Vec<f32> {
    let size = rate as usize / 25;
    let (half, search) = (size / 2, size / 4);
    if (speed - 1.0).abs() < 0.02 || sound.len() < size * 3 {
        return sound.to_vec();
    }
    let window: Vec<f32> = (0..size).map(|i| 0.5 - 0.5 * (std::f32::consts::TAU * i as f32 / size as f32).cos()).collect();
    let mut out = vec![0.0f32; (sound.len() as f32 / speed) as usize + size];
    out[..half].copy_from_slice(&sound[..half]);
    let (mut at, mut from) = (0usize, 0usize);
    while at + size <= out.len() && from + size <= sound.len() {
        // The first half-window is already whole.
        for i in 0..size {
            let w = if at == 0 && i < half { 0.0 } else { window[i] };
            out[at + i] += sound[from + i] * w;
        }
        // What would follow on naturally, and what resembles it most near where the next piece is due.
        let natural = from + half;
        at += half;
        let due = (at as f32 * speed) as usize;
        if natural + half > sound.len() || due + search + size > sound.len() {
            break;
        }
        let like = |start: usize| -> f32 { (0..half).step_by(4).map(|i| sound[start + i] * sound[natural + i]).sum() };
        from = (due.saturating_sub(search)..=due + search).step_by(4).max_by(|a, b| like(*a).total_cmp(&like(*b))).unwrap_or(due);
    }
    out.truncate(at + half);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn passages_hold_together() {
        let words = |t: &str| t.split_whitespace().count();
        assert_eq!(passages("Un deux. Trois quatre! Cinq six sept.", 4, words), ["Un deux. Trois quatre!", "Cinq six sept."]);
        assert_eq!(passages("Un deux trois, quatre cinq, six.", 4, words), ["Un deux trois,", "quatre cinq, six."]);
        assert!(passages("", 4, words).is_empty());
    }

    #[test]
    fn faster_keeps_the_pitch() {
        let rate = 24_000;
        let tone: Vec<f32> = (0..rate * 2).map(|i| (i as f32 * 220.0 * std::f32::consts::TAU / rate as f32).sin() * 0.5).collect();
        for speed in [0.7, 1.5] {
            let out = stretch(&tone, speed, rate as u32);
            let want = tone.len() as f32 / speed;
            assert!((out.len() as f32 - want).abs() < want * 0.06, "{} for {want}", out.len());
            let mid = &out[4_000..out.len() - 4_000];
            let turns = mid.windows(2).filter(|w| w[0] <= 0.0 && w[1] > 0.0).count() as f32 / (mid.len() as f32 / rate as f32);
            assert!((turns - 220.0).abs() < 8.0, "{turns} Hz at {speed}");
            assert!(mid.iter().all(|x| x.abs() < 0.7));
        }
        assert_eq!(stretch(&tone, 1.0, rate as u32).len(), tone.len());
    }

    /// The model's own examples, its tokens one by one (`SPEECH_DIR`).
    #[test]
    #[ignore]
    fn the_models_own_examples() {
        let dir = std::path::PathBuf::from(std::env::var("SPEECH_DIR").unwrap()).join("pocket-fr");
        let b: Bundle = read(&dir.join("bundle.json")).unwrap();
        let words = Words::load(&dir.join("tokenizer.json")).unwrap();
        let all: serde_json::Value = read(&dir.join("frontend-fixtures.json")).unwrap();
        for f in all["fixtures"].as_array().unwrap() {
            for c in f["chunks"].as_array().unwrap() {
                let want: Vec<i64> = serde_json::from_value(c["tokenIds"].clone()).unwrap();
                assert_eq!(words.numbers(c["text"].as_str().unwrap()), want, "{}", c["text"]);
            }
        }
        assert_eq!(prepare("« Attends » ; c’est prêt", &b.replace_characters), "Attends , c'est prêt.");
    }
}
