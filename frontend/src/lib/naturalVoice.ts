/**
 * Which natural voice reads a language, and how, from the settings and the
 * models there are (`speech.ts`). Pure, tested in `naturalVoice.test.ts`.
 */
import type { SpokenVoice, TerminalConfig } from '../types/index.ts';
import type { SpokenLanguage } from './spokenLanguage.ts';
import type { BenchScores } from './voiceModels.ts';

export interface SpeechVoice {
  id: string;
  name: string;
  /** The language it speaks, when it is only one. */
  language: string | null;
  woman: boolean;
}

export interface SpeechModel {
  id: string;
  name: string;
  maker: string;
  voices: SpeechVoice[];
  /** The ways of speaking it knows, the usual one first. */
  tones: string[];
  /** Free, but not for business. */
  personal: boolean;
  recommended: boolean;
  /** What `tools/voice-bench` measured of it. */
  bench: BenchScores | null;
  installed: boolean;
  installing: boolean;
  downloadBytes: number;
}

/** What the settings say of reading aloud: Agents > Voice's, or the orchestrator's own. */
export type SpokenSettings = Pick<TerminalConfig, 'voiceOutputFrench' | 'voiceOutputEnglish' | 'voiceOutputRate' | 'voiceLanguage'>;

export const VOICE_KEY = { fr: 'voiceOutputFrench', en: 'voiceOutputEnglish' } as const;
export const chosenVoice = (settings: SpokenSettings, language: SpokenLanguage): SpokenVoice | undefined => settings[VOICE_KEY[language]];

export const speechVoice = (model: string, voice: string) => `cortx:${model}:${voice}`;
/** No tone at all. */
export const NO_TONE = 'none';

export interface NaturalVoice {
  model: SpeechModel;
  voice: SpeechVoice;
  tone: string;
  pace: 'slow' | 'normal' | 'fast';
  language: SpokenLanguage;
}

/**
 * The natural voice to read `language` with: the one chosen, if its model is
 * there; else the first voice of the first installed model that speaks it.
 * Null: a system voice. Quick and clear unless told otherwise.
 */
export function naturalVoice(models: SpeechModel[], chosen: SpokenVoice | undefined, language: SpokenLanguage): NaturalVoice | null {
  const own = /^cortx:([^:]+):(.+)$/.exec(chosen?.voice ?? '');
  // A system voice, by its name.
  if (chosen?.voice && !own) return null;
  const speaking = (m: SpeechModel) => m.voices.filter((v) => !v.language || v.language === language);
  const there = models.filter((m) => m.installed && speaking(m).length > 0);
  const model = there.find((m) => m.id === own?.[1]) ?? there[0];
  if (!model) return null;
  const voices = speaking(model);
  const asked = chosen?.tone;
  return {
    model,
    voice: voices.find((v) => model.id === own?.[1] && v.id === own[2]) ?? voices[0],
    tone: asked === NO_TONE || (asked && model.tones.includes(asked)) ? asked : (model.tones[0] ?? NO_TONE),
    pace: chosen?.pace ?? 'fast',
    language,
  };
}
