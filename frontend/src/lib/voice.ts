/**
 * Experimental voice (Settings > Agents > Voice): dictating to an agent, and
 * hearing its answers.
 *
 * **Dictation**, three modes:
 * - `off` (default): no microphone button.
 * - `web`: the webview's own speech recognition (`SpeechRecognition`) —
 *   Apple's on macOS (WKWebView, asks for the microphone and speech
 *   recognition), Microsoft's online service on Windows (WebView2) where it
 *   works at all; not on Linux. Text comes back here, partial then final.
 * - `native`: the system's own dictation, typing into the focused field —
 *   macOS dictation, or Windows voice typing (Win+H) — `src-tauri/src/voice.rs`.
 * - `realtime`: a realtime (streaming) model on this machine (Nemotron,
 *   Voxtral Realtime) — `src-tauri/src/voice_local.rs`. What it writes as
 *   you speak is the text (`voice-local-partial`); the microphone off, it
 *   writes out the end, and that is final (`onComplete`).
 * - `offline`: an offline model on this machine (Parakeet, Whisper,
 *   Voxtral Mini), which writes out a recording once it is whole — whole when
 *   it can take it, at pauses when it cannot. While you speak, a **preview**
 *   shows what you say: the web dictation (default), the realtime model, or
 *   nothing. At each long pause the phrase before it can be written out at
 *   once (`voice-offline-segment`, **background passes**); the microphone
 *   off, the rest is, and the whole replaces the preview (`onComplete`).
 *
 * Previews come with a generation (`gen`): it grows at each phrase written
 * out and at each caret move, and an older preview is left out.
 *
 * **Reading answers aloud**: a natural voice made on this machine
 * (`speech.ts`) when its model is downloaded, else the webview's
 * `speechSynthesis`, i.e. the system's voices — free and offline both.
 * The prose only (`speakable.ts`).
 */
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { speakableText } from './speakable';
import { chosenVoice, naturalVoice, type SpokenSettings } from './naturalVoice';
import { playNatural, Unsaid, useSpeechStore, warmSpeech, watchSpeech } from './speech';
import { holdReading, released, whileHeld } from './readingHold';
import { ReadingQueue } from './readingQueue';
import { spokenLanguage, type SpokenLanguage } from './spokenLanguage';
import { msg } from '../i18n/index.ts';

export type VoiceInputMode = 'off' | 'web' | 'native' | 'realtime' | 'offline';
export type VoicePreview = 'web' | 'local' | 'off';
export type NativeVoiceKind = 'system-dictation' | 'voice-typing' | 'none';

/** The dictation languages offered (one at a time: a recogniser listens for one). */
export const VOICE_LANGUAGES = [
  { tag: 'fr-FR', label: 'Français', short: 'FR' },
  { tag: 'en-US', label: 'English', short: 'EN' },
] as const;
export const DEFAULT_VOICE_LANGUAGE = 'fr-FR';

const IS_MAC = /Mac/i.test(navigator.userAgent);
const IS_WINDOWS = /Windows/i.test(navigator.userAgent);

/** The native dictation this platform has (no IPC needed: it follows the OS). */
export function nativeVoiceKind(): NativeVoiceKind {
  return IS_MAC ? 'system-dictation' : IS_WINDOWS ? 'voice-typing' : 'none';
}

type RecognitionCtor = new () => SpeechRecognitionLike;
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string; message?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

function recognitionCtor(): RecognitionCtor | null {
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** Whether the webview exposes speech recognition at all (it may still fail at start). */
export function webDictationAvailable(): boolean {
  return recognitionCtor() !== null;
}

/** The orchestrator's web dictation runs in its bubble, too small for the system's question: asked from the settings. */
export function askForMicrophone() {
  void navigator.mediaDevices
    ?.getUserMedia({ audio: true })
    .then((s) => s.getTracks().forEach((track) => track.stop()))
    .catch(() => {});
}

export interface DictationHandlers {
  /** The phrase being heard (replaced as it changes). Offline: the preview. */
  onPartial: (text: string) => void;
  /** A finished phrase, to add to the text. Offline: a phrase the model wrote out at a pause. */
  onFinal: (text: string) => void;
  /** Listening ended; `error` says why when it was not you. */
  onEnd: (error?: string) => void;
  /** Local modes: listening stopped, the text is being worked out. */
  onTranscribing?: () => void;
  /**
   * Local modes: the whole of what was said (since the start, or since
   * `mark()`), final — in place of what was shown while you spoke.
   */
  onComplete?: (text: string) => void;
}

/** A running dictation: `stop()` ends it. `typesItself`: the system types into the field (macOS). */
export interface Dictation {
  stop: () => void;
  typesItself: boolean;
  /** Drop what was heard (the composer goes away). */
  cancel?: () => void;
  /**
   * Local modes: the caret moved — what was said so far stays as it was
   * shown; what comes next starts here (it keeps track of the words itself:
   * none of before comes again).
   */
  mark?: () => void;
  /** Offline: what is shown while you speak is a preview, replaced when it stops (`onComplete`). */
  preview?: boolean;
  /** Offline: the whole preview since the start (or the caret's last move), for the versions and Claude. */
  previewText?: () => string;
}

/** Phrases one after the other, one space between. */
function joinWords(...parts: string[]): string {
  return parts
    .map((p) => p.trim())
    .filter(Boolean)
    .join(' ');
}

/** What a phrase still being heard says past `stale` (its start, already used). */
function pastStale(text: string, stale: string): string {
  if (!stale) return text;
  let i = 0;
  while (i < text.length && i < stale.length && text[i] === stale[i]) i++;
  if (!(i === stale.length && (i === text.length || /\s/.test(text[i])))) while (i > 0 && i < text.length && !/\s/.test(text[i - 1])) i--;
  return text.slice(i).trim();
}

/**
 * The web dictation as offline dictation's preview: each phrase it hears,
 * with when it started. A phrase the model wrote out (it started before the
 * cut) or said before the caret moved is dropped from the preview, into
 * `before`; one still being heard then keeps only its new words.
 */
class WebPreview {
  private phrases: { text: string; final: boolean; at: number; stale: string; dropped: boolean }[] = [];
  private rec: SpeechRecognitionLike | null = null;
  private stopped = false;
  private lang: string;
  private onChange: () => void;
  /** The preview of what was written out since the start (or the caret's last move). */
  before: string[] = [];

  constructor(lang: string, onChange: () => void) {
    this.lang = lang;
    this.onChange = onChange;
  }

  start() {
    const Ctor = recognitionCtor();
    if (!Ctor || this.stopped) return;
    const rec = new Ctor();
    rec.lang = this.lang;
    rec.continuous = true;
    rec.interimResults = true;
    const base = this.phrases.length;
    let failed = false;
    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const p = this.phrases[base + i];
        if (p) {
          p.text = r[0].transcript;
          p.final = r.isFinal;
        } else this.phrases[base + i] = { text: r[0].transcript, final: r.isFinal, at: performance.now(), stale: '', dropped: false };
      }
      this.onChange();
    };
    rec.onerror = (e) => {
      if (e.error !== 'aborted' && e.error !== 'no-speech') {
        failed = true;
        console.warn('voice: the web preview stopped', e.error);
      }
    };
    // It stops by itself after a while: started again, unless it failed.
    rec.onend = () => {
      if (!this.stopped && !failed && this.rec === rec) this.start();
    };
    this.rec = rec;
    try {
      rec.start();
    } catch (e) {
      console.warn('voice: the web preview did not start', e);
    }
  }

  stop() {
    this.stopped = true;
    try {
      this.rec?.abort();
    } catch {
      /* gone already */
    }
  }

  /** The preview now: what was heard and not dropped. */
  text(): string {
    return joinWords(...this.phrases.filter((p) => p && !p.dropped).map((p) => pastStale(p.text, p.stale)));
  }

  /** Drop what started before `until` (a `performance.now()` time). */
  drop(until: number) {
    const gone: string[] = [];
    for (const p of this.phrases) {
      if (!p || p.dropped || p.at >= until) continue;
      gone.push(pastStale(p.text, p.stale));
      if (p.final) p.dropped = true;
      else p.stale = p.text;
    }
    this.before.push(joinWords(...gone));
  }

  /** The caret moved: all of it so far is dropped, and forgotten. */
  restart() {
    this.drop(Infinity);
    this.before = [];
  }

  whole(): string {
    return joinWords(...this.before, this.text());
  }
}

/** The readable reason of a web recognition error (read when it happens: it follows the language). */
function webError(code: string): string {
  const t = msg().lib.voice.errors;
  const known: Record<string, string> = {
    'not-allowed': t.notAllowed,
    'service-not-allowed': t.serviceNotAllowed,
    network: t.network,
    'audio-capture': t.audioCapture,
    'language-not-supported': t.languageNotSupported,
  };
  return known[code] ?? t.failed(code);
}

/** Start dictating; the promise rejects with a readable reason when it cannot. */
export async function startDictation(
  mode: VoiceInputMode,
  lang: string | undefined,
  h: DictationHandlers,
  opts?: { preview?: VoicePreview },
): Promise<Dictation> {
  if (mode === 'web') {
    const Ctor = recognitionCtor();
    if (!Ctor) throw new Error(msg().lib.voice.errors.noWebRecognition);
    const rec = new Ctor();
    rec.lang = lang || DEFAULT_VOICE_LANGUAGE;
    rec.continuous = true;
    rec.interimResults = true;
    let error: string | undefined;
    rec.onresult = (e) => {
      let partial = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) h.onFinal(r[0].transcript);
        else partial += r[0].transcript;
      }
      h.onPartial(partial);
    };
    rec.onerror = (e) => {
      if (e.error !== 'aborted' && e.error !== 'no-speech') error = webError(e.error);
    };
    rec.onend = () => h.onEnd(error);
    rec.start();
    return { stop: () => rec.stop(), typesItself: false };
  }
  if (mode === 'native') {
    const kind = nativeVoiceKind();
    if (kind === 'system-dictation') {
      await invoke('voice_system_dictation');
      // macOS shows its own panel and types into the focused field; it ends
      // itself (Done, Escape, or a pause).
      return { stop: () => {}, typesItself: true };
    }
    if (kind === 'voice-typing') {
      // Windows voice typing (Win+H): its panel types into the field.
      await invoke('voice_windows_typing');
      return { stop: () => {}, typesItself: true };
    }
    throw new Error(msg().lib.voice.errors.noNative);
  }
  if (mode === 'realtime' || mode === 'offline') {
    const offline = mode === 'offline';
    const previewKind: VoicePreview = offline ? (opts?.preview ?? 'web') : 'off';
    // Events older than this generation are left out; none while a caret
    // move is on its way (`mark`).
    let minGen = 0;
    let marking = false;
    let done = false;
    // Offline, local preview: its text now, and of the phrases written out.
    let localPreview = '';
    let localBefore: string[] = [];
    // When the microphone opened: the web preview's times are measured from it.
    let t0 = performance.now();
    const web = previewKind === 'web' && webDictationAvailable() ? new WebPreview(lang || DEFAULT_VOICE_LANGUAGE, () => !done && h.onPartial(web!.text())) : null;
    const offs = await Promise.all([
      listen<{ text: string; gen: number }>('voice-local-partial', (e) => {
        if (done || marking || e.payload.gen < minGen) return;
        if (offline && previewKind !== 'local') return;
        localPreview = e.payload.text;
        h.onPartial(e.payload.text);
      }),
      listen<{ text: string; gen: number; untilMs?: number }>('voice-offline-segment', (e) => {
        if (done || marking || e.payload.gen <= minGen) return;
        minGen = e.payload.gen;
        if (web) web.drop(t0 + (e.payload.untilMs ?? Infinity) + 350);
        else {
          localBefore.push(localPreview);
          localPreview = '';
        }
        h.onFinal(e.payload.text);
        h.onPartial(web ? web.text() : '');
      }),
      listen<string>('voice-local-error', (e) => {
        if (done) return;
        done = true;
        web?.stop();
        unlisten();
        void invoke('voice_local_cancel').catch(() => {});
        h.onEnd(String(e.payload));
      }),
    ]);
    const unlisten = () => offs.forEach((off) => off());
    try {
      await invoke('voice_local_start');
    } catch (error) {
      unlisten();
      throw error;
    }
    t0 = performance.now();
    web?.start();
    return {
      typesItself: false,
      preview: offline,
      previewText: () => (web ? web.whole() : joinWords(...localBefore, localPreview)),
      mark: () => {
        if (done) return;
        marking = true;
        web?.restart();
        localBefore = [];
        localPreview = '';
        void invoke<number>('voice_local_mark')
          .then((gen) => {
            minGen = Math.max(minGen, gen);
          })
          .catch(() => {})
          .finally(() => {
            marking = false;
          });
      },
      stop: () => {
        if (done) return;
        done = true;
        web?.stop();
        h.onTranscribing?.();
        invoke<string>('voice_local_stop')
          .then((text) => {
            unlisten();
            if (h.onComplete) h.onComplete(text.trim());
            else if (text.trim()) h.onFinal(text.trim());
            h.onEnd();
          })
          .catch((e) => {
            unlisten();
            h.onEnd(String(e));
          });
      },
      cancel: () => {
        if (done) return;
        done = true;
        web?.stop();
        unlisten();
        void invoke('voice_local_cancel').catch(() => {});
      },
    };
  }
  throw new Error(msg().lib.voice.errors.off);
}

// ---------------------------------------------------------------------------
// Reading aloud
// ---------------------------------------------------------------------------

/** The system's voices, as the webview lists them (they load late on some systems). */
export function useSystemVoices(): SpeechSynthesisVoice[] {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() =>
    typeof speechSynthesis === 'undefined' ? [] : speechSynthesis.getVoices()
  );
  useEffect(() => {
    if (typeof speechSynthesis === 'undefined') return;
    const update = () => setVoices(speechSynthesis.getVoices());
    speechSynthesis.addEventListener('voiceschanged', update);
    return () => speechSynthesis.removeEventListener('voiceschanged', update);
  }, []);
  return voices;
}

function systemSpeech(): boolean {
  return typeof speechSynthesis !== 'undefined';
}

let reading: AbortController | null = null;

/** What is being read (its key), and whether it is still to be heard: the model loads. */
const useSpeakingStore = create<{ key: string | null; waiting: boolean }>()(() => ({ key: null, waiting: false }));
const setSpeaking = (key: string | null, waiting = false) => useSpeakingStore.setState({ key, waiting });

/** Whether `key` is being read now, to show a Stop instead of a Read. */
export function useSpeaking(key: string): 'no' | 'waiting' | 'yes' {
  return useSpeakingStore((s) => (s.key !== key ? 'no' : s.waiting ? 'waiting' : 'yes'));
}

export function stopSpeaking() {
  reading?.abort();
  reading = null;
  setSpeaking(null);
  tellReading('answer', null);
}

/** The language you speak, for a text that does not tell its own. */
export const ownLanguage = (settings: SpokenSettings): SpokenLanguage =>
  (settings.voiceLanguage?.trim() || DEFAULT_VOICE_LANGUAGE).toLowerCase().startsWith('en') ? 'en' : 'fr';

/**
 * Read aloud to the end, or until `signal`, with the voice of the text's
 * language: a natural one when there is one (`speech.ts`), else the system's.
 * `heard` is told when sound starts.
 */
async function readAloud(text: string, settings: SpokenSettings, signal: AbortSignal, heard?: () => void, language?: SpokenLanguage): Promise<void> {
  const rate = Math.min(2, Math.max(0.5, (settings.voiceOutputRate ?? 100) / 100));
  const speaks = language ?? spokenLanguage(text, ownLanguage(settings));
  const chosen = chosenVoice(settings, speaks);
  await watchSpeech();
  const natural = naturalVoice(useSpeechStore.getState().models, chosen, speaks);
  if (natural) {
    try {
      return await playNatural(text, natural, rate, signal, heard);
    } catch (e) {
      // The system's voice rather than silence, from where it stopped.
      console.warn('voice: the natural voice failed', e);
      if (e instanceof Unsaid) text = e.rest;
    }
  }
  if (signal.aborted || !systemSpeech()) return;
  heard?.();
  const u = new SpeechSynthesisUtterance(text);
  const voice = chosen?.voice ? speechSynthesis.getVoices().find((v) => v.name === chosen.voice) : undefined;
  if (voice) u.voice = voice;
  else u.lang = speaks === 'fr' ? 'fr-FR' : 'en-US';
  u.rate = rate;
  let watch = 0;
  const follow = whileHeld((held) => (held ? speechSynthesis.pause() : speechSynthesis.resume()));
  await new Promise<void>((resolve) => {
    u.onend = () => resolve();
    u.onerror = () => resolve();
    signal.addEventListener('abort', () => {
      speechSynthesis.cancel();
      // Cancelled while it waited, it would hold the next one.
      speechSynthesis.resume();
      resolve();
    });
    speechSynthesis.speak(u);
    // A voice that fails silently must not hold what comes after. (`u` is kept
    // by this closure until then: a collected one never says it ended.)
    watch = window.setInterval(() => {
      if (!speechSynthesis.speaking && !speechSynthesis.pending) resolve();
    }, 1500);
  }).finally(() => {
    window.clearInterval(watch);
    follow();
  });
}

/**
 * Read an answer (markdown) aloud with the chosen voices and speed; `key`
 * names it (one answer at a time: a new one stops the last). `language`: when
 * it is known, rather than found in the text.
 */
export function speakAnswer(key: string, markdown: string, settings: SpokenSettings, language?: SpokenLanguage) {
  const text = speakableText(markdown);
  stopSpeaking();
  if (!text) return;
  const mine = new AbortController();
  reading = mine;
  setSpeaking(key, true);
  tellReading('answer', { text: markdown, title: '', bubble: !key.startsWith('settings-test') });
  const heard = () => {
    if (reading === mine) setSpeaking(key);
  };
  void released(mine.signal)
    .then(() => (mine.signal.aborted ? undefined : readAloud(text, settings, mine.signal, heard, language)))
    .finally(() => {
    if (reading === mine) stopSpeaking();
  });
}

// What the orchestrator says: one answer after the other, none cut short by the next.
const queue = new ReadingQueue(() => tellReading('queue', null));

/** Read `markdown` after what is being read. `title`: whose answer it is, when it has to be said. */
export function speakQueued(markdown: string, settings: SpokenSettings, title = '') {
  const text = speakableText(markdown);
  if (!text) return;
  queue.add(async (signal) => {
    await released(signal);
    if (signal.aborted) return;
    tellReading('queue', { text: markdown, title, bubble: true });
    await readAloud(text, settings, signal);
  });
}

/** An answer to read is on its way: the voice gets ready. */
export const expectAnswer = (settings: SpokenSettings) => void warmSpeech(settings, ownLanguage(settings));

// ---------------------------------------------------------------------------
// What the ear asks (`src-tauri/src/ear.rs`), in every window
// ---------------------------------------------------------------------------

interface Told {
  text: string;
  title: string;
  /** Worth a bubble: not a voice being tried in the settings. */
  bubble: boolean;
}
const told = new Map<'queue' | 'answer', Told>();
let telling: Promise<unknown> = Promise.resolve();

/** The ear, the bubble and the other windows know what this one reads. */
function tellReading(by: 'queue' | 'answer', what: Told | null) {
  if (what) {
    told.delete(by);
    told.set(by, what);
  } else if (!told.delete(by)) return;
  tellAgain();
}
function tellAgain() {
  const last = [...told.values()].at(-1);
  // In order: they are heard by several threads.
  telling = telling.then(() => invoke('ear_speaking', last ? { on: true, ...last } : { on: false })).catch(() => {});
}

/** You begin to speak: what is read waits. */
export function pauseReading() {
  queue.mark();
  holdReading(true);
}
/** You said nothing: it goes on, and the bubble shows it again. */
export function resumeReading() {
  holdReading(false);
  if (told.size) tellAgain();
}
/** You said something: what was being read is over; what came since is read. */
export function endPausedReading() {
  queue.hush(false);
  stopSpeaking();
  holdReading(false);
}
/** Stop: nothing more is read. */
export function hushReading() {
  queue.hush(true);
  stopSpeaking();
}
