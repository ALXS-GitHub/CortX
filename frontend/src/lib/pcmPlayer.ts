/**
 * Plays sound while it is being made (`speech.ts`): 16-bit mono passages, one
 * after the other. A passage starts once enough of it is there to go to its
 * end without a hole: at once where the voice is made faster than it is
 * heard, later on a slow machine. The rule is pure, tested in
 * `pcmPlayer.test.ts`.
 */
export const PCM_RATE = 24_000;
/** Between two passages: a breath. */
const PAUSE = 0.12;
/** What the sound card says it is late by is not all of it, over Bluetooth above all. */
const LATE = 0.3;
/** Ahead of what is heard, in seconds: no need to make more. */
const ENOUGH = 30;

/**
 * Whether a passage can start and go to its end without a hole: `ahead`
 * seconds can be heard already, `left` are still to be made, `pace` seconds
 * of sound at a time (1: as fast as it is heard).
 */
export function canStart(ahead: number, left: number, pace: number): boolean {
  // A little less than what was seen: what comes may be slower.
  const sure = pace * 0.85;
  return ahead >= 0.25 && sure > 0 && ahead >= Math.max(0, left) * Math.max(0, 1 / sure - 1);
}

interface Passage {
  /** Not given to the sound card yet. */
  waiting: Float32Array<ArrayBuffer>[];
  /** Seconds received in all, and waiting. */
  received: number;
  ready: number;
  since: number;
  expected: number;
  whole: boolean;
  open: boolean;
}

const seconds = (samples: number) => samples / PCM_RATE;

export class PcmPlayer {
  private context = new AudioContext({ sampleRate: PCM_RATE });
  private volume = this.context.createGain();
  private passages: Passage[] = [];
  /** When what was given to the sound card ends, on its clock. */
  private until = 0;
  private playing = 0;
  private closed = false;
  private held = false;
  private waiters = new Set<() => void>();
  private heard?: () => void;

  constructor(heard?: () => void) {
    this.heard = heard;
    this.volume.connect(this.context.destination);
  }

  /** Whether the webview lets it play: some want a click first. */
  async allowed(): Promise<boolean> {
    if (this.context.state !== 'running') await Promise.race([this.context.resume().catch(() => {}), new Promise((r) => window.setTimeout(r, 800))]);
    return this.context.state === 'running';
  }

  /** A passage of about `expected` seconds begins. */
  begin(expected: number) {
    this.passages.push({ waiting: [], received: 0, ready: 0, since: 0, expected, whole: false, open: false });
  }

  push(bytes: ArrayBuffer) {
    const p = this.passages.at(-1);
    if (!p || this.closed || bytes.byteLength < 2) return;
    const from = new Int16Array(bytes, 0, bytes.byteLength >> 1);
    const to = new Float32Array(from.length);
    for (let i = 0; i < from.length; i++) to[i] = from[i] / 32768;
    p.since ||= performance.now();
    p.waiting.push(to);
    p.ready += seconds(to.length);
    p.received += seconds(to.length);
    this.pump();
  }

  /** The passage is whole. */
  end() {
    const p = this.passages.at(-1);
    if (p) p.whole = true;
    this.pump();
  }

  private pump() {
    for (let p = this.passages[0]; p && !this.closed; p = this.passages[0]) {
      const now = this.context.currentTime;
      // It came too late: a hole. Wait for enough again.
      if (p.open && this.until < now) p.open = false;
      if (!p.open) {
        // What is left to hear of the passage before is time to make this one.
        const ahead = p.ready + Math.max(0, this.until - now);
        const elapsed = p.since ? (performance.now() - p.since) / 1000 : 0;
        // Too soon to know its pace.
        if (!p.whole && (elapsed < 0.2 || !canStart(ahead, p.expected - p.received, p.received / elapsed))) return;
        p.open = true;
        this.until = Math.max(now + 0.03, this.until + PAUSE);
      }
      for (const samples of p.waiting.splice(0)) this.play(samples);
      p.ready = 0;
      if (!p.whole) return;
      this.passages.shift();
    }
  }

  private play(samples: Float32Array<ArrayBuffer>) {
    const sound = this.context.createBuffer(1, samples.length, PCM_RATE);
    sound.copyToChannel(samples, 0);
    const source = this.context.createBufferSource();
    source.buffer = sound;
    source.connect(this.volume);
    source.start(this.until);
    this.until += sound.duration;
    this.playing += 1;
    source.onended = () => {
      this.playing -= 1;
      this.tell();
    };
    this.heard?.();
    this.heard = undefined;
  }

  private tell() {
    this.waiters.forEach((w) => w());
  }
  private when(ok: () => boolean): Promise<void> {
    return new Promise((resolve) => {
      const check = () => {
        if (!ok()) return;
        this.waiters.delete(check);
        resolve();
      };
      this.waiters.add(check);
      check();
    });
  }

  /** Resolves when more should be made. */
  room(): Promise<void> {
    return this.when(() => this.closed || this.until - this.context.currentTime < ENOUGH);
  }

  /** Wait where it is, or go on from there. */
  hold(on: boolean) {
    if (this.closed || this.held === on) return;
    this.held = on;
    void (on ? this.context.suspend() : this.context.resume()).catch(() => {});
  }

  /** Resolves when all of it has been heard, sound card stuck or not. */
  async finished(): Promise<void> {
    // Its clock stands still while it is held; otherwise, that is a stuck card.
    let left = (Math.max(0, this.until - this.context.currentTime) + 4) * 2;
    const late = window.setInterval(() => {
      if (!this.held && (left -= 1) <= 0) this.stop();
    }, 500);
    await this.when(() => this.closed || this.playing === 0);
    window.clearInterval(late);
    // Given to the sound card is not heard yet: closing now would cut the last word.
    const end = performance.now() + ((this.context.outputLatency || 0) + (this.context.baseLatency || 0) + LATE) * 1000;
    while (!this.closed && performance.now() < end) await new Promise((r) => window.setTimeout(r, 30));
  }

  /** At once, without a click; and it lets the sound card go. */
  stop() {
    if (this.closed) return;
    this.closed = true;
    this.volume.gain.setTargetAtTime(0, this.context.currentTime, 0.01);
    window.setTimeout(() => void this.context.close().catch(() => {}), 60);
    this.tell();
  }
}
