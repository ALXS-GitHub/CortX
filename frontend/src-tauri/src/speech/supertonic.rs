//! Supertonic 2 and 3 (Supertone, OpenRAIL-M): the sound is drawn out of
//! noise in a few passes, whole sentence at once. Reads the text letter by
//! letter, its language given around it.

use super::{read, session, Noise, Voice};
use ort::session::Session;
use ort::value::Tensor;
use serde::Deserialize;
use std::path::{Path, PathBuf};
use unicode_normalization::UnicodeNormalization;

const LANGUAGES: &[&str] = &[
    "en", "ko", "ja", "ar", "bg", "cs", "da", "de", "el", "es", "et", "fi", "fr", "hi", "hr", "hu", "id", "it", "lt", "lv", "nl", "pl", "pt", "ro", "ru", "sk", "sl", "sv", "tr", "uk", "vi",
];
/// Passes over the sound: more is finer and slower.
const STEPS: usize = 8;

#[derive(Deserialize)]
struct Config {
    ae: Ae,
    ttl: Ttl,
}
#[derive(Deserialize)]
struct Ae {
    sample_rate: usize,
    base_chunk_size: usize,
}
#[derive(Deserialize)]
struct Ttl {
    chunk_compress_factor: usize,
    latent_dim: usize,
}
#[derive(Deserialize)]
struct StyleFile {
    style_ttl: StylePart,
    style_dp: StylePart,
}
#[derive(Deserialize)]
struct StylePart {
    data: Vec<Vec<Vec<f32>>>,
    dims: Vec<usize>,
}

struct Style {
    id: String,
    ttl: (Vec<usize>, Vec<f32>),
    dp: (Vec<usize>, Vec<f32>),
}

pub struct Supertonic {
    dir: PathBuf,
    config: Config,
    /// Each character's number in the model, by its code point.
    characters: Vec<i64>,
    duration: Session,
    text: Session,
    sound: Session,
    vocoder: Session,
    style: Option<Style>,
}

impl Supertonic {
    pub fn load(dir: &Path) -> Result<Self, String> {
        let open = |name: &str| session(&dir.join("onnx").join(name));
        Ok(Self {
            dir: dir.to_path_buf(),
            config: read(&dir.join("onnx/tts.json"))?,
            characters: read(&dir.join("onnx/unicode_indexer.json"))?,
            duration: open("duration_predictor.onnx")?,
            text: open("text_encoder.onnx")?,
            sound: open("vector_estimator.onnx")?,
            vocoder: open("vocoder.onnx")?,
            style: None,
        })
    }

}

impl Voice for Supertonic {
    fn say(&mut self, text: &str, voice: &str, language: &str, speed: f32) -> Result<(Vec<f32>, u32), String> {
        let e = |e: ort::Error| e.to_string();
        if self.style.as_ref().is_none_or(|s| s.id != voice) {
            let f: StyleFile = read(&self.dir.join("voice_styles").join(format!("{voice}.json")))?;
            let flat = |p: StylePart| (p.dims, p.data.into_iter().flatten().flatten().collect::<Vec<f32>>());
            self.style = Some(Style { id: voice.into(), ttl: flat(f.style_ttl), dp: flat(f.style_dp) });
        }
        let style = self.style.as_ref().ok_or("no voice")?;
        let ids: Vec<i64> = prepare(text, language).chars().map(|c| self.characters.get(c as usize).copied().unwrap_or(-1)).collect();
        let n = ids.len();
        let ids = Tensor::from_array(([1, n], ids)).map_err(e)?;
        let mask = Tensor::from_array(([1, 1, n], vec![1.0f32; n])).map_err(e)?;
        let ttl = Tensor::from_array(style.ttl.clone()).map_err(e)?;
        let dp = Tensor::from_array(style.dp.clone()).map_err(e)?;

        let out = self.duration.run(ort::inputs!["text_ids" => &ids, "style_dp" => &dp, "text_mask" => &mask]).map_err(e)?;
        let seconds = out["duration"].try_extract_tensor::<f32>().map_err(e)?.1.first().copied().unwrap_or(0.0) / speed;
        drop(out);
        let out = self.text.run(ort::inputs!["text_ids" => &ids, "style_ttl" => &ttl, "text_mask" => &mask]).map_err(e)?;
        let (shape, v) = out["text_emb"].try_extract_tensor::<f32>().map_err(e)?;
        let meaning = Tensor::from_array((shape.iter().map(|d| *d as usize).collect::<Vec<_>>(), v.to_vec())).map_err(e)?;
        drop(out);

        let rate = self.config.ae.sample_rate;
        let samples = (seconds.clamp(0.0, 90.0) * rate as f32) as usize;
        let length = samples.div_ceil(self.config.ae.base_chunk_size * self.config.ttl.chunk_compress_factor).max(1);
        let depth = self.config.ttl.latent_dim * self.config.ttl.chunk_compress_factor;
        let mut x = Noise::default().take(depth * length);
        let over = Tensor::from_array(([1, 1, length], vec![1.0f32; length])).map_err(e)?;
        let total = Tensor::from_array(([1], vec![STEPS as f32])).map_err(e)?;
        for step in 0..STEPS {
            let now = Tensor::from_array(([1], vec![step as f32])).map_err(e)?;
            let from = Tensor::from_array(([1, depth, length], x)).map_err(e)?;
            let out = self
                .sound
                .run(ort::inputs![
                    "noisy_latent" => &from,
                    "text_emb" => &meaning,
                    "style_ttl" => &ttl,
                    "latent_mask" => &over,
                    "text_mask" => &mask,
                    "current_step" => &now,
                    "total_step" => &total,
                ])
                .map_err(e)?;
            x = out["denoised_latent"].try_extract_tensor::<f32>().map_err(e)?.1.to_vec();
        }
        let last = Tensor::from_array(([1, depth, length], x)).map_err(e)?;
        let out = self.vocoder.run(ort::inputs!["latent" => &last]).map_err(e)?;
        let wave = out["wav_tts"].try_extract_tensor::<f32>().map_err(e)?.1;
        Ok((wave[..samples.min(wave.len())].to_vec(), rate as u32))
    }
}

/// The text as the model reads it: characters taken apart (é is e and its
/// accent), marks it does not know replaced, its language around it.
fn prepare(text: &str, language: &str) -> String {
    let mut out = String::new();
    for c in text.nfkd() {
        match c {
            '–' | '‑' | '—' | '‐' => out.push('-'),
            '“' | '”' | '«' | '»' => out.push('"'),
            '‘' | '’' | '´' | '`' => out.push('\''),
            '_' | '[' | ']' | '|' | '/' | '#' | '→' | '←' | '*' | '<' | '>' | '~' => out.push(' '),
            '\\' | '©' => {}
            // Emoji and pictographs.
            '\u{2600}'..='\u{27BF}' | '\u{1F000}'..='\u{1FAFF}' | '\u{FE00}'..='\u{FE0F}' | '\u{200B}'..='\u{200D}' => {}
            c if c.is_control() => out.push(' '),
            c => out.push(c),
        }
    }
    let mut text = out.split_whitespace().collect::<Vec<_>>().join(" ");
    for mark in [",", ".", "!", "?", ";", ":"] {
        text = text.replace(&format!(" {mark}"), mark);
    }
    if !text.ends_with(['.', '!', '?', ';', ':', ',', '\'', '"', ')', '…']) {
        text.push('.');
    }
    let language = if LANGUAGES.contains(&language) { language } else { "en" };
    format!("<{language}>{text}</{language}>")
}


#[cfg(test)]
mod tests {
    use super::prepare;

    #[test]
    fn the_text_as_the_model_reads_it() {
        assert_eq!(prepare("C’est prêt 🎉 !", "fr"), "<fr>C'est pre\u{302}t!</fr>");
        assert_eq!(prepare("« Zorg » a_terminé", "fr"), "<fr>\" Zorg \" a termine\u{301}.</fr>");
        assert_eq!(prepare("hi", "xx"), "<en>hi.</en>");
    }
}
