/**
 * The natural voices (`src-tauri/src/speech`): small models on this machine,
 * which make each sentence heard as they write it (`pcmPlayer.ts`). Answers in
 * French and in English each have their voice, its tone and its pace. A voice
 * is named `cortx:<model>:<voice>` in the settings, beside the system's.
 */
import { Channel, invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { create } from 'zustand';
import { chosenVoice, naturalVoice, type NaturalVoice, type SpeechModel, type SpokenSettings } from './naturalVoice';
import { Arrival } from './arrival';
import { PCM_RATE, PcmPlayer } from './pcmPlayer';
import { readingHeld, whileHeld } from './readingHold';
import type { SpokenLanguage } from './spokenLanguage';
import { numbersInWords } from './spokenNumbers';
import { spokenPieces } from './spokenText';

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

const line = (v: NaturalVoice, text: string) => ({ model: v.model.id, voice: v.voice.id, tone: v.tone, pace: v.pace, language: v.language, text });

/** Something will be read soon: its model loads meanwhile. */
export async function warmSpeech(settings: SpokenSettings, language: SpokenLanguage): Promise<void> {
  await watchSpeech();
  const v = naturalVoice(useSpeechStore.getState().models, chosenVoice(settings, language), language);
  if (v) await invoke('speech_warm', { line: line(v, '') }).catch(() => {});
}

/** The voice failed: `rest` was not said. */
export class Unsaid extends Error {
  rest: string;
  constructor(cause: unknown, rest: string) {
    super(String(cause), { cause });
    this.rest = rest;
  }
}

/** Letters said in a second, about. */
const LETTERS = 15;
let lines = 0;

/** Make one piece, `sound` getting it as it comes. */
async function make(v: NaturalVoice, text: string, rate: number, signal: AbortSignal, sound: (pcm: ArrayBuffer) => void): Promise<void> {
  const id = `${Date.now()}-${(lines += 1)}`;
  const channel = new Channel<ArrayBuffer>();
  const arrival = new Arrival();
  channel.onmessage = (pcm) => {
    sound(pcm);
    arrival.add(pcm.byteLength);
  };
  const stop = () => void invoke('speech_stop', { id }).catch(() => {});
  signal.addEventListener('abort', stop);
  try {
    const sent = await invoke<number>('speech_make', { id, line: line(v, numbersInWords(text, v.language)), rate, sound: channel });
    // Its last words travel apart from this answer, and can come after it.
    await arrival.of(sent, signal);
  } finally {
    signal.removeEventListener('abort', stop);
  }
}

/** Play it all; resolves when it has been heard, or when `signal` stops it. `heard`: sound starts. */
export async function playNatural(text: string, v: NaturalVoice, rate: number, signal: AbortSignal, heard?: () => void): Promise<void> {
  const pieces = spokenPieces(text);
  const player = new PcmPlayer(heard);
  const stop = () => player.stop();
  signal.addEventListener('abort', stop);
  let follow = () => {};
  try {
    const live = await player.allowed();
    follow = whileHeld((held) => player.hold(held));
    for (let i = 0; i < pieces.length && !signal.aborted; i++) {
      const whole: ArrayBuffer[] = [];
      try {
        if (live) player.begin(pieces[i].length / LETTERS / rate);
        await make(v, pieces[i], rate, signal, (pcm) => void (live ? player.push(pcm) : whole.push(pcm)));
      } catch (e) {
        // What is there is heard first.
        if (live) player.end();
        await player.finished();
        throw new Unsaid(e, pieces.slice(i).join('\n'));
      }
      if (signal.aborted) return;
      if (live) {
        player.end();
        await player.room();
      } else {
        heard?.();
        await play(wav(whole), signal);
      }
    }
    if (live) await player.finished();
  } finally {
    follow();
    signal.removeEventListener('abort', stop);
    player.stop();
  }
}

/** For a webview that plays nothing but files without a click. */
function wav(parts: ArrayBuffer[]): Blob {
  // A little silence at the end: a sound card may cut what ends a file.
  const quiet = Math.round(PCM_RATE * 0.3) * 2;
  const bytes = parts.reduce((n, p) => n + p.byteLength, quiet);
  const head = new DataView(new ArrayBuffer(44));
  const word = (at: number, text: string) => [...text].forEach((c, i) => head.setUint8(at + i, c.charCodeAt(0)));
  word(0, 'RIFF');
  head.setUint32(4, 36 + bytes, true);
  word(8, 'WAVEfmt ');
  head.setUint32(16, 16, true);
  head.setUint16(20, 1, true);
  head.setUint16(22, 1, true);
  head.setUint32(24, PCM_RATE, true);
  head.setUint32(28, PCM_RATE * 2, true);
  head.setUint16(32, 2, true);
  head.setUint16(34, 16, true);
  word(36, 'data');
  head.setUint32(40, bytes, true);
  return new Blob([head.buffer, ...parts, new ArrayBuffer(quiet)], { type: 'audio/wav' });
}

function play(file: Blob, signal: AbortSignal): Promise<void> {
  const url = URL.createObjectURL(file);
  const audio = new Audio(url);
  // Its length says when it should be over, sound card stuck or not.
  const seconds = (file.size - 44) / (PCM_RATE * 2);
  let late = 0;
  let follow = () => {};
  return new Promise<void>((resolve, reject) => {
    follow = whileHeld((held) => {
      window.clearTimeout(late);
      if (held) return audio.pause();
      late = window.setTimeout(resolve, (seconds - audio.currentTime) * 1000 + 4000);
      void audio.play().catch(() => {});
    });
    if (!readingHeld()) late = window.setTimeout(resolve, seconds * 1000 + 4000);
    signal.addEventListener('abort', () => resolve());
    audio.onended = () => resolve();
    audio.onerror = () => reject(new Error('The sound did not play.'));
    if (!readingHeld()) audio.play().catch((e) => (signal.aborted ? resolve() : reject(e)));
  }).finally(() => {
    follow();
    window.clearTimeout(late);
    audio.pause();
    URL.revokeObjectURL(url);
  });
}
