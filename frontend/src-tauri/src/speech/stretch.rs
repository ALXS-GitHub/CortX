//! Faster or slower at the same pitch, as the sound comes: pieces of 40 ms
//! laid over one another where they match best (WSOLA).

pub struct Stretch {
    speed: f32,
    size: usize,
    window: Vec<f32>,
    /// What was given and may still be read, and where it starts in the whole.
    sound: Vec<f32>,
    start: usize,
    given: usize,
    /// Where the next piece is read, and how far the result goes.
    from: usize,
    at: usize,
    /// The second half of the last piece, under the next one.
    under: Vec<f32>,
}

impl Stretch {
    pub fn new(speed: f32, rate: u32) -> Self {
        let size = rate as usize / 25;
        let window = (0..size).map(|i| 0.5 - 0.5 * (std::f32::consts::TAU * i as f32 / size as f32).cos()).collect();
        Self { speed, size, window, sound: Vec::new(), start: 0, given: 0, from: 0, at: 0, under: Vec::new() }
    }

    pub fn push(&mut self, more: &[f32]) -> Vec<f32> {
        if (self.speed - 1.0).abs() < 0.02 {
            return more.to_vec();
        }
        self.given += more.len();
        self.sound.extend_from_slice(more);
        self.lay(usize::MAX)
    }

    /// The end of it, once all is given.
    pub fn finish(&mut self) -> Vec<f32> {
        if self.sound.is_empty() {
            return Vec::new();
        }
        self.sound.resize(self.sound.len() + self.size * 3, 0.0);
        let mut out = self.lay(self.given);
        out.append(&mut self.under);
        self.sound.clear();
        out
    }

    /// The pieces that can be laid with what is there, up to `end` in the sound given.
    fn lay(&mut self, end: usize) -> Vec<f32> {
        let (size, half, search) = (self.size, self.size / 2, self.size / 4);
        let mut out = Vec::new();
        loop {
            let due = ((self.at + half) as f32 * self.speed) as usize;
            let needed = (self.from + size).max(due + search + half);
            if self.from >= end || needed > self.start + self.sound.len() {
                break;
            }
            let here = &self.sound[self.from - self.start..];
            if self.under.is_empty() {
                out.extend_from_slice(&here[..half]);
            } else {
                out.extend((0..half).map(|i| self.under[i] + here[i] * self.window[i]));
            }
            self.under = (half..size).map(|i| here[i] * self.window[i]).collect();
            self.at += half;
            // What would follow on naturally, and what resembles it most near where the next piece is due.
            let like = |start: usize| -> f32 { (0..half).step_by(4).map(|i| self.sound[start - self.start + i] * here[half + i]).sum() };
            let first = due.saturating_sub(search).max(self.start);
            self.from = (first..=due + search).step_by(4).max_by(|a, b| like(*a).total_cmp(&like(*b))).unwrap_or(due);
            let done = self.from.min(((self.at + half) as f32 * self.speed) as usize - search.min(due));
            if done > self.start + size * 8 {
                self.sound.drain(..done - self.start);
                self.start = done;
            }
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn faster_keeps_the_pitch() {
        let rate = 24_000u32;
        let tone: Vec<f32> = (0..rate * 2).map(|i| (i as f32 * 220.0 * std::f32::consts::TAU / rate as f32).sin() * 0.5).collect();
        for speed in [0.5, 0.7, 1.0, 1.5, 2.0] {
            let mut whole = Stretch::new(speed, rate);
            let mut out = whole.push(&tone);
            out.extend(whole.finish());
            let want = tone.len() as f32 / speed;
            assert!((out.len() as f32 - want).abs() < want * 0.06, "{} for {want}", out.len());
            let mid = &out[4_000..out.len() - 4_000];
            let turns = mid.windows(2).filter(|w| w[0] <= 0.0 && w[1] > 0.0).count() as f32 / (mid.len() as f32 / rate as f32);
            assert!((turns - 220.0).abs() < 8.0, "{turns} Hz at {speed}");
            assert!(mid.iter().all(|x| x.abs() < 0.7));
            // In pieces, as it comes: the same sound.
            let mut by = Stretch::new(speed, rate);
            let mut pieces: Vec<f32> = tone.chunks(1_013).flat_map(|c| by.push(c)).collect();
            pieces.extend(by.finish());
            assert_eq!(pieces, out, "at {speed}");
        }
    }

    #[test]
    fn a_short_or_empty_sound() {
        let mut s = Stretch::new(1.5, 24_000);
        assert!(s.push(&[]).is_empty() && s.finish().is_empty());
        let mut s = Stretch::new(1.5, 24_000);
        assert!(s.push(&[0.1; 300]).is_empty());
        assert!((200..2_000).contains(&s.finish().len()));
    }
}
