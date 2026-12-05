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
 * - `local`: a model downloaded to this machine (Parakeet, Whisper…) —
 *   `src-tauri/src/voice_local.rs`. The microphone is read while the button
 *   is on; what you say shows as you speak, as a preview
 *   (`voice-local-partial` / `voice-local-final`); turned off, all of it is
 *   written out in one pass and replaces the preview (`onComplete`). With
 *   **Live text** off, no preview.
 *
 * **Reading answers aloud**: the webview's `speechSynthesis`, i.e. the
 * system's voices (on macOS and Windows alike) — free, offline, no model.
 * The prose only (`speakable.ts`).
 */
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useEffect, useState } from 'react';
import { speakableText } from './speakable';

export type VoiceInputMode = 'off' | 'web' | 'native' | 'local';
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

export interface DictationHandlers {
  /** The phrase being heard (replaced as it changes). */
  onPartial: (text: string) => void;
  /** A finished phrase, to add to the text. */
  onFinal: (text: string) => void;
  /** Listening ended; `error` says why when it was not you. */
  onEnd: (error?: string) => void;
  /** Local mode: listening stopped, the text is being worked out. */
  onTranscribing?: () => void;
  /**
   * Local mode: the whole of what was said (since the start, or since
   * `mark()`), written out in one pass when the microphone stops — it
   * replaces the live text, which was only a preview.
   */
  onComplete?: (text: string) => void;
}

/** A running dictation: `stop()` ends it. `typesItself`: the system types into the field (macOS). */
export interface Dictation {
  stop: () => void;
  typesItself: boolean;
  /** Drop what was heard (the composer goes away). */
  cancel?: () => void;
  /** Local mode: the caret moved — what was said so far stays as written; the final pass starts here. */
  mark?: () => void;
  /** Local mode: the live text is a preview, replaced when it stops (`onComplete`). */
  preview?: boolean;
}

const WEB_ERRORS: Record<string, string> = {
  'not-allowed': 'The microphone or speech recognition was refused (system settings).',
  'service-not-allowed': 'Speech recognition is not allowed here.',
  network: 'The speech service could not be reached (on Windows the web mode often fails: try Built-in).',
  'audio-capture': 'No microphone found.',
  'language-not-supported': 'This language is not supported by the web dictation.',
};

/** Start dictating; the promise rejects with a readable reason when it cannot. */
export async function startDictation(mode: VoiceInputMode, lang: string | undefined, h: DictationHandlers): Promise<Dictation> {
  if (mode === 'web') {
    const Ctor = recognitionCtor();
    if (!Ctor) throw new Error('This window has no web speech recognition (Linux, or an older system).');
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
      if (e.error !== 'aborted' && e.error !== 'no-speech') error = WEB_ERRORS[e.error] ?? `Dictation failed (${e.error}).`;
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
    throw new Error('No built-in dictation on this system: try the web mode.');
  }
  if (mode === 'local') {
    // Live text: partial while you speak, final at each pause.
    const offs = await Promise.all([
      listen<{ text: string }>('voice-local-partial', (e) => h.onPartial(e.payload.text)),
      listen<{ text: string }>('voice-local-final', (e) => h.onFinal(e.payload.text)),
    ]);
    const unlisten = () => offs.forEach((off) => off());
    try {
      await invoke('voice_local_start');
    } catch (error) {
      unlisten();
      throw error;
    }
    let done = false;
    return {
      typesItself: false,
      preview: true,
      mark: () => {
        if (!done) void invoke('voice_local_mark').catch(() => {});
      },
      stop: () => {
        if (done) return;
        done = true;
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
        unlisten();
        void invoke('voice_local_cancel').catch(() => {});
      },
    };
  }
  throw new Error('Dictation is off (Settings > Agents > Voice).');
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

export function speechAvailable(): boolean {
  return typeof speechSynthesis !== 'undefined';
}

let speakingKey: string | null = null;
const speakListeners = new Set<(key: string | null) => void>();
function setSpeaking(key: string | null) {
  speakingKey = key;
  speakListeners.forEach((l) => l(key));
}

/** What is being read now (its key), to show a Stop instead of a Read. */
export function useSpeakingKey(): string | null {
  const [key, setKey] = useState(speakingKey);
  useEffect(() => {
    speakListeners.add(setKey);
    return () => void speakListeners.delete(setKey);
  }, []);
  return key;
}

export function stopSpeaking() {
  if (speechAvailable()) speechSynthesis.cancel();
  setSpeaking(null);
}

/**
 * Read an answer (markdown) aloud with the chosen voice and speed; `key`
 * names it (one answer at a time: a new one stops the last).
 */
export function speakAnswer(key: string, markdown: string, opts: { voice?: string; rate?: number; lang?: string } = {}) {
  if (!speechAvailable()) return;
  const text = speakableText(markdown);
  stopSpeaking();
  if (!text) return;
  const u = new SpeechSynthesisUtterance(text);
  const voice = opts.voice ? speechSynthesis.getVoices().find((v) => v.name === opts.voice) : undefined;
  if (voice) u.voice = voice;
  else if (opts.lang) u.lang = opts.lang;
  u.rate = Math.min(2, Math.max(0.5, (opts.rate ?? 100) / 100));
  u.onend = () => {
    if (speakingKey === key) setSpeaking(null);
  };
  u.onerror = u.onend;
  setSpeaking(key);
  speechSynthesis.speak(u);
}
