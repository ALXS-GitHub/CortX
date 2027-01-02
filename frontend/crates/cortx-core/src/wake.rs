//! The wake word, made from your own recordings, and the end of what you say
//! after it. No sound and no model here: the app feeds it (`src-tauri/src/ear.rs`).
//!
//! **The word.** openWakeWord's speech embedding turns the last 775 ms of
//! sound into 96 numbers, every 80 ms. A word is the sequence of these over a
//! recording of it; hearing it again is a sequence close to those (dynamic
//! time warping, so a faster or slower word still matches). A few sentences
//! of ordinary speech say what is usual for your voice and microphone: the
//! numbers are measured against that, and the threshold sits between your
//! recordings and the closest thing in those sentences.
//!
//! **The end.** [`Endpoint`] follows speech / silence and says when a passage
//! is over.

use serde::{Deserialize, Serialize};

pub const DIM: usize = 96;
/// One embedding every 80 ms of sound.
pub const HOP: usize = 1280;
/// What one embedding looks at: 76 mel frames of 10 ms, and the frames' own overlap.
pub const WINDOW: usize = 12_640;

pub type Frame = Vec<f32>;

/// A word, as recorded and calibrated.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WakeWord {
    templates: Vec<Vec<Frame>>,
    mean: Frame,
    deviation: Frame,
    /// How far your recordings are from each other (the worst one).
    pub own: f32,
    /// How close your ordinary speech comes to them.
    pub other: f32,
}

/// Fewer recordings than this cannot be compared with each other.
pub const MIN_RECORDINGS: usize = 3;
const MIN_FRAMES: usize = 4;
const MAX_FRAMES: usize = 25;

fn distance(a: &[f32], b: &[f32]) -> f32 {
    // Both are of length one: 1 - cosine.
    1.0 - a.iter().zip(b).map(|(x, y)| x * y).sum::<f32>()
}

/// The cheapest alignment of the two sequences, per step.
fn warp(a: &[Frame], b: &[Frame]) -> f32 {
    let m = b.len();
    let mut previous = vec![f32::INFINITY; m + 1];
    previous[0] = 0.0;
    for x in a {
        let mut row = vec![f32::INFINITY; m + 1];
        for (j, y) in b.iter().enumerate() {
            row[j + 1] = distance(x, y) + previous[j].min(previous[j + 1]).min(row[j]);
        }
        previous = row;
    }
    previous[m] * 2.0 / (a.len() + m) as f32
}

fn against(templates: &[&[Frame]], heard: &[Frame]) -> f32 {
    let mut scores: Vec<f32> = templates
        .iter()
        .map(|t| {
            [t.len() * 4 / 5, t.len(), t.len() * 5 / 4]
                .into_iter()
                .filter(|&n| n >= 2 && n <= heard.len())
                .map(|n| warp(t, &heard[heard.len() - n..]))
                .fold(f32::INFINITY, f32::min)
        })
        .collect();
    scores.sort_by(f32::total_cmp);
    // Two recordings have to agree: one alone may hold a cough.
    let best = &scores[..scores.len().min(2)];
    best.iter().sum::<f32>() / best.len().max(1) as f32
}

impl WakeWord {
    /// `words`: each recording, cut to the word. `ordinary`: a few sentences of usual speech.
    pub fn calibrate(words: &[Vec<Frame>], ordinary: &[Vec<Frame>]) -> Result<Self, String> {
        if words.len() < MIN_RECORDINGS {
            return Err(format!("Record the word {MIN_RECORDINGS} times at least."));
        }
        if words.iter().any(|w| w.len() < MIN_FRAMES) {
            return Err("One recording is too short. Choose a word of two syllables or more.".into());
        }
        if words.iter().any(|w| w.len() > MAX_FRAMES) {
            return Err("One recording is too long. Say the word alone.".into());
        }
        let all: Vec<&Frame> = ordinary.iter().flatten().collect();
        if all.len() < 60 {
            return Err("There is too little ordinary speech. Talk for the whole time.".into());
        }
        let n = all.len() as f32;
        let mean: Frame = (0..DIM).map(|d| all.iter().map(|f| f[d]).sum::<f32>() / n).collect();
        let deviation: Frame = (0..DIM).map(|d| (all.iter().map(|f| (f[d] - mean[d]).powi(2)).sum::<f32>() / n).sqrt() + 1e-3).collect();
        let mut word = WakeWord { templates: Vec::new(), mean, deviation, own: 0.0, other: 0.0 };
        word.templates = words.iter().map(|w| w.iter().map(|f| word.measure(f)).collect()).collect();
        word.own = (0..word.templates.len())
            .map(|i| {
                let others: Vec<&[Frame]> = word.templates.iter().enumerate().filter(|(j, _)| *j != i).map(|(_, t)| t.as_slice()).collect();
                // Something before it, as there is when listening.
                let mut heard = vec![word.templates[i][0].clone(); 8];
                heard.extend(word.templates[i].iter().cloned());
                against(&others, &heard)
            })
            .fold(0.0, f32::max);
        word.other = ordinary
            .iter()
            .map(|s| {
                let s: Vec<Frame> = s.iter().map(|f| word.measure(f)).collect();
                (MIN_FRAMES..=s.len()).map(|end| word.score(&s[..end])).fold(f32::INFINITY, f32::min)
            })
            .fold(f32::INFINITY, f32::min);
        Ok(word)
    }

    /// An embedding against what is usual for this voice, of length one.
    pub fn measure(&self, raw: &[f32]) -> Frame {
        let mut f: Frame = raw.iter().zip(&self.mean).zip(&self.deviation).map(|((x, m), d)| (x - m) / d).collect();
        let len = f.iter().map(|x| x * x).sum::<f32>().sqrt().max(1e-6);
        f.iter_mut().for_each(|x| *x /= len);
        f
    }

    /// How far what was just heard (measured, the newest last) is from the word.
    pub fn score(&self, heard: &[Frame]) -> f32 {
        let from = heard.len().saturating_sub(self.longest());
        let templates: Vec<&[Frame]> = self.templates.iter().map(Vec::as_slice).collect();
        against(&templates, &heard[from..])
    }

    /// The most frames worth keeping.
    pub fn longest(&self) -> usize {
        self.templates.iter().map(|t| t.len() * 5 / 4).max().unwrap_or(0) + 1
    }

    /// About how long it takes you to say it.
    pub fn typical_ms(&self) -> u32 {
        (self.templates.iter().map(Vec::len).sum::<usize>() * (HOP / 16) / self.templates.len().max(1)) as u32
    }

    /// At or under this, it is the word. `sensitivity` 0 to 100; 50 is halfway
    /// between your recordings and your ordinary speech.
    pub fn threshold(&self, sensitivity: u8) -> f32 {
        let at = 0.25 + 0.5 * f32::from(sensitivity.min(100)) / 100.0;
        self.own + (self.other - self.own).max(0.0) * at
    }

    /// Does this word stand out enough from ordinary speech to be used?
    pub fn usable(&self) -> bool {
        self.other.is_finite() && self.other >= self.own * 1.35
    }
}

// ---------------------------------------------------------------------------
// The end of what you say
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum End {
    /// You spoke, then paused long enough.
    Pause,
    /// Nothing was said.
    Silence,
    /// Quick write stops by itself after two minutes: cut before it does.
    Long,
}

/// Speech and silence since the passage began.
#[derive(Debug, Clone)]
pub struct Endpoint {
    pause_ms: u32,
    start_ms: u32,
    elapsed: u32,
    spoken: u32,
    quiet: u32,
}

/// Less than this is a click, not a word.
const SPEECH_MIN_MS: u32 = 160;
/// From here the first short breath ends the passage; then any moment does.
const LONG_MS: u32 = 95_000;
const TOO_LONG_MS: u32 = 112_000;
const BREATH_MS: u32 = 250;

impl Endpoint {
    /// `start_ms`: how long to wait for the first word.
    pub fn new(pause_ms: u32, start_ms: u32) -> Self {
        Self { pause_ms: pause_ms.max(300), start_ms, elapsed: 0, spoken: 0, quiet: 0 }
    }

    pub fn has_spoken(&self) -> bool {
        self.spoken >= SPEECH_MIN_MS
    }

    /// Was the last run of voice, `run_ms` long, all that was said?
    pub fn only(&self, run_ms: u32) -> bool {
        self.spoken < run_ms + SPEECH_MIN_MS
    }

    pub fn push(&mut self, speech: bool, ms: u32) -> Option<End> {
        self.elapsed += ms;
        if speech {
            self.spoken += ms;
            self.quiet = 0;
        } else {
            self.quiet += ms;
            if !self.has_spoken() && self.quiet > 600 {
                self.spoken = 0;
            }
        }
        if !self.has_spoken() {
            return (self.elapsed >= self.start_ms && !speech).then_some(End::Silence);
        }
        if self.quiet >= self.pause_ms {
            return Some(End::Pause);
        }
        if self.elapsed >= TOO_LONG_MS || (self.elapsed >= LONG_MS && self.quiet >= BREATH_MS) {
            return Some(End::Long);
        }
        None
    }
}

/// Was a word said on its own, between two silences? Your wake word inside a
/// sentence is only a word; alone, it is for CortX.
#[derive(Debug, Clone, Default)]
pub struct Aloneness {
    clock: u32,
    /// Where the present run of voice began, and how long it has been quiet since.
    began: u32,
    quiet: u32,
}

/// How your word was said, while you were already talking.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Said {
    /// Between two silences: you want to go on.
    Alone,
    /// In one breath with a word or two: "Claude, annule".
    WithAWord,
    /// A word like any other.
    InASentence,
}

/// How much longer than the word a breath that also holds a closing word is.
const WITH_A_WORD_MS: u32 = 1_100;

/// Silence before the word, and after it.
pub const APART_MS: u32 = 700;
pub const AFTER_MS: u32 = 800;

impl Aloneness {
    pub fn push(&mut self, speech: bool, ms: u32) {
        self.clock += ms;
        if speech {
            if self.quiet >= APART_MS || self.clock == ms {
                self.began = self.clock - ms;
            }
            self.quiet = 0;
        } else {
            self.quiet += ms;
        }
    }

    pub fn quiet_ms(&self) -> u32 {
        self.quiet
    }

    /// The last run of voice.
    pub fn run_ms(&self) -> u32 {
        self.clock - self.quiet - self.began
    }

    /// A word of about `word_ms` was just heard: None while it is too early
    /// to tell, then how it was said.
    pub fn said(&self, word_ms: u32) -> Option<Said> {
        let so_far = self.so_far(word_ms);
        (so_far == Said::InASentence || self.quiet >= AFTER_MS).then_some(so_far)
    }

    /// The same, were nothing more to come.
    pub fn so_far(&self, word_ms: u32) -> Said {
        match self.run_ms() {
            run if run <= word_ms + 120 => Said::Alone,
            run if run <= word_ms + WITH_A_WORD_MS => Said::WithAWord,
            _ => Said::InASentence,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A frame pointing mostly one way.
    fn f(kind: usize, noise: usize) -> Frame {
        let mut v = vec![0.0; DIM];
        v[kind % DIM] = 1.0;
        v[(kind * 7 + noise * 13 + 1) % DIM] += 0.2;
        v
    }
    fn word(noise: usize) -> Vec<Frame> {
        [1, 1, 2, 3, 3, 4].iter().map(|&k| f(k, noise)).collect()
    }
    fn speech() -> Vec<Vec<Frame>> {
        (0..3).map(|s| (0..40).map(|i| f(10 + (i * 3 + s * 11) % 60, i)).collect()).collect()
    }

    #[test]
    fn the_word_is_heard_and_speech_is_not() {
        let w = WakeWord::calibrate(&[word(1), word(2), word(3)], &speech()).unwrap();
        assert!(w.usable(), "own {} other {}", w.own, w.other);
        let mut heard: Vec<Frame> = speech()[0][..10].iter().map(|x| w.measure(x)).collect();
        assert!(w.score(&heard) > w.threshold(100));
        // Slower than it was recorded.
        heard.extend([1, 1, 1, 2, 2, 3, 3, 4].iter().map(|&k| w.measure(&f(k, 5))));
        assert!(w.score(&heard) < w.threshold(50), "{} {}", w.score(&heard), w.threshold(50));
        assert!(w.threshold(0) < w.threshold(50) && w.threshold(50) < w.threshold(100) && w.threshold(100) < w.other);
    }

    #[test]
    fn recordings_it_cannot_use() {
        assert!(WakeWord::calibrate(&[word(1), word(2)], &speech()).is_err());
        assert!(WakeWord::calibrate(&[word(1), word(2), vec![f(1, 1)]], &speech()).unwrap_err().contains("short"));
        assert!(WakeWord::calibrate(&[word(1), word(2), word(3)], &[]).unwrap_err().contains("ordinary"));
        // The word is ordinary speech: it says so.
        let same: Vec<Vec<Frame>> = (0..3).map(|n| (0..12).flat_map(|_| word(n)).collect()).collect();
        assert!(!WakeWord::calibrate(&[word(1), word(2), word(3)], &same).unwrap().usable());
    }

    #[test]
    fn a_word_alone_and_a_word_in_a_sentence() {
        let after = |parts: &[(bool, u32)]| {
            let mut a = Aloneness::default();
            for &(speech, ms) in parts {
                for _ in 0..ms / 32 {
                    a.push(speech, 32);
                }
            }
            a.said(500)
        };
        // "Corrige la carte. Claude."
        assert_eq!(after(&[(true, 2000), (false, 900), (true, 500), (false, 900)]), Some(Said::Alone));
        assert_eq!(after(&[(true, 2000), (false, 900), (true, 500), (false, 300)]), None);
        // "Claude, annule.": known once you stop there.
        assert_eq!(after(&[(true, 2000), (false, 900), (true, 500), (false, 100), (true, 600)]), None);
        assert_eq!(after(&[(true, 2000), (false, 900), (true, 500), (false, 100), (true, 600), (false, 900)]), Some(Said::WithAWord));
        // "Claude a fini de corriger la carte".
        assert_eq!(after(&[(false, 900), (true, 2000)]), Some(Said::InASentence));
        // No silence before it.
        assert_eq!(after(&[(true, 2000), (false, 200), (true, 500), (false, 900)]), Some(Said::InASentence));
    }

    fn run(e: &mut Endpoint, parts: &[(bool, u32)]) -> Option<(End, u32)> {
        let mut at = 0;
        for &(speech, ms) in parts {
            for _ in 0..ms / 32 {
                at += 32;
                if let Some(end) = e.push(speech, 32) {
                    return Some((end, at));
                }
            }
        }
        None
    }

    #[test]
    fn a_pause_ends_it_a_breath_does_not() {
        let mut e = Endpoint::new(2000, 6000);
        assert_eq!(run(&mut e, &[(false, 1000), (true, 1500), (false, 1500), (true, 800)]), None);
        let (end, _) = run(&mut e, &[(false, 2100)]).unwrap();
        assert_eq!(end, End::Pause);
    }

    #[test]
    fn a_passage_that_holds_only_the_word() {
        let mut e = Endpoint::new(2000, 6000);
        run(&mut e, &[(false, 500), (true, 512), (false, 900)]);
        assert!(e.only(512));
        let mut e = Endpoint::new(2000, 6000);
        run(&mut e, &[(true, 1500), (false, 900), (true, 512), (false, 900)]);
        assert!(!e.only(512));
    }

    #[test]
    fn nothing_said() {
        assert_eq!(run(&mut Endpoint::new(2000, 6000), &[(false, 7000)]).unwrap().0, End::Silence);
        // A click is not speech.
        assert_eq!(run(&mut Endpoint::new(2000, 6000), &[(true, 64), (false, 7000)]).unwrap().0, End::Silence);
    }

    #[test]
    fn cut_before_quick_write_stops() {
        let (end, at) = run(&mut Endpoint::new(2000, 6000), &[(true, 200_000)]).unwrap();
        assert!(end == End::Long && at < 120_000);
        let (end, at) = run(&mut Endpoint::new(2000, 6000), &[(true, 96_000), (false, 400)]).unwrap();
        assert!(end == End::Long && at < 97_000, "at a breath");
    }
}
