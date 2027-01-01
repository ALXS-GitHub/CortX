/**
 * The natural voices (`src-tauri/src/speech`): small models on this machine,
 * which make a WAV of each sentence; played here, one after the other, the
 * next being made meanwhile. A voice is named `cortx:<model>:<voice>` in the
 * settings, beside the system's voices.
 */
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { create } from 'zustand';
import { numbersInWords } from './spokenNumbers';
import { spokenPieces } from './spokenText';

export interface SpeechModel {
  id: string;
  name: string;
  maker: string;
  /** The language it speaks, when it is only one. */
  language: string | null;
  voices: string[];
  installed: boolean;
  installing: boolean;
  downloadBytes: number;
  diskBytes: number;
}

interface SpeechState {
  models: SpeechModel[];
  /** How far the download is, per model (0 to 1). */
  progress: Record<string, number>;
}

export const useSpeechStore = create<SpeechState>()(() => ({ models: [], progress: {} }));

const refresh = () =>
  invoke<SpeechModel[]>('speech_models')
    .then((models) => useSpeechStore.setState({ models: models ?? [] }))
    .catch(() => {});

let started: Promise<unknown> | null = null;
/** Know what is installed, and keep knowing. Once per window. */
export function watchSpeech(): Promise<unknown> {
  started ??= (async () => {
    await refresh();
    void listen('speech-changed', () => {
      useSpeechStore.setState({ progress: {} });
      void refresh();
    }).catch(() => {});
    void listen<{ id: string; done: number; total: number }>('speech-download', ({ payload: p }) =>
      useSpeechStore.setState((s) => ({ progress: { ...s.progress, [p.id]: p.total ? p.done / p.total : 0 } }))
    ).catch(() => {});
  })();
  return started;
}

export async function installSpeech(id: string): Promise<void> {
  useSpeechStore.setState((s) => ({ progress: { ...s.progress, [id]: 0 } }));
  try {
    await invoke('speech_install', { id });
  } finally {
    useSpeechStore.setState({ progress: {} });
    await refresh();
  }
}
export const cancelSpeechInstall = () => invoke<void>('speech_cancel_install');
export const removeSpeech = (id: string) => invoke<void>('speech_remove', { id });

export const speechVoice = (model: string, voice: string) => `cortx:${model}:${voice}`;

/**
 * The natural voice to read with: the one chosen, if its model is there; with
 * none chosen, the first installed model that speaks the language. Null: a
 * system voice.
 */
export function naturalVoice(models: SpeechModel[], chosen: string | undefined, lang: string): { model: string; voice: string } | null {
  const there = models.filter((m) => m.installed);
  const [, id, voice] = /^cortx:([^:]+):(.+)$/.exec(chosen ?? '') ?? [];
  const own = there.find((m) => m.id === id);
  if (own) return { model: own.id, voice };
  // A system voice, by its name.
  if (chosen && !id) return null;
  const base = lang.split('-')[0].toLowerCase();
  const first = there.find((m) => !m.language || m.language === base);
  return first ? { model: first.id, voice: first.voices[0] } : null;
}

/** Play it all; resolves when it has been heard, or when `signal` stops it. */
export async function playNatural(text: string, v: { model: string; voice: string }, rate: number, lang: string, signal: AbortSignal): Promise<void> {
  const make = (piece: string) =>
    invoke<ArrayBuffer>('speech_make', { modelId: v.model, voice: v.voice, text: piece, language: lang.split('-')[0], rate });
  const pieces = spokenPieces(text).map((p) => numbersInWords(p, lang));
  let next = pieces.length ? make(pieces[0]) : null;
  for (let i = 0; next && !signal.aborted; i++) {
    const wav = await next;
    next = i + 1 < pieces.length ? make(pieces[i + 1]) : null;
    // Its failure is for its own turn.
    next?.catch(() => {});
    if (signal.aborted) return;
    await play(wav, signal);
  }
}

function play(wav: ArrayBuffer, signal: AbortSignal): Promise<void> {
  const url = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }));
  const audio = new Audio(url);
  // 16-bit mono: its length says when it should be over, sound card stuck or
  // not. Nothing is listened to while an answer is read.
  const seconds = (wav.byteLength - 44) / (new DataView(wav).getUint32(24, true) * 2);
  let late = 0;
  return new Promise<void>((resolve, reject) => {
    late = window.setTimeout(resolve, seconds * 1000 + 4000);
    signal.addEventListener('abort', () => resolve());
    audio.onended = () => resolve();
    audio.onerror = () => reject(new Error('The sound did not play.'));
    audio.play().catch((e) => (signal.aborted ? resolve() : reject(e)));
  }).finally(() => {
    window.clearTimeout(late);
    audio.pause();
    URL.revokeObjectURL(url);
  });
}
