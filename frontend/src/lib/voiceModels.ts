/**
 * The dictation models as the settings list them (`voice_local_catalog`):
 * which serve a way of dictating, how heavy they are, which come first. What
 * `tools/voice-bench` measured of each comes with them. Pure, tested in
 * `voiceModels.test.ts`.
 */
export type DictationMode = 'realtime' | 'offline';

/** What the bench found in one language (`tools/voice-bench/scores.json`). */
export interface BenchLanguage {
  phrases?: number;
  /** Words wrong, %; `wrong_list`: with a list of the user's own words. */
  wrong?: number;
  wrong_list?: number;
  by_kind?: { technical?: number | null };
  /** From the end of a word to the moment it is shown for good (s). */
  word_late_s?: number;
  /** × real time, on the bench's graphics card. */
  speed?: number;
  /** Out of 5, by ear (voices). */
  rating?: number;
}
export interface BenchScores {
  license?: string;
  fr?: BenchLanguage;
  en?: BenchLanguage;
  /** Words wrong, %, as published; on which recordings, and by whom. */
  said?: { fr?: number | null; en?: number | null };
  said_on?: string;
  said_by?: string;
}

export interface ModelView {
  id: string;
  name: string;
  engine: string;
  /** Realtime (streaming): writes out speech as it comes; live text always on. */
  realtime: boolean;
  /** Serves both ways of dictating. */
  both: boolean;
  description: string;
  languages: string[];
  quantization: string | null;
  ramMb: number | null;
  wer: number | null;
  speed: number | null;
  recommended: boolean;
  /** The only way of dictating it is recommended for, when it serves both. */
  recommendedFor: DictationMode | null;
  license: string | null;
  personal: boolean;
  /** It is given your words. */
  vocabulary: boolean;
  bench: { offline: BenchScores | null; realtime: BenchScores | null; close: boolean } | null;
  source: 'builtin' | 'user' | 'override';
  supported: boolean;
  unsupportedReason: string | null;
  installed: boolean;
  diskBytes: number;
  downloadBytes: number | null;
  component: string | null;
}

export type Weight = 'light' | 'medium' | 'heavy';
export const WEIGHTS: readonly Weight[] = ['light', 'medium', 'heavy'];

/** As the bench sorts them: under 600 MB, under 2 GB, above. */
export function weightOf(m: Pick<ModelView, 'downloadBytes' | 'ramMb'>): Weight {
  const mb = m.downloadBytes != null ? m.downloadBytes / 1e6 : (m.ramMb ?? 1000);
  return mb < 600 ? 'light' : mb < 2000 ? 'medium' : 'heavy';
}

export const serves = (m: ModelView, mode: DictationMode) => m.both || m.realtime === (mode === 'realtime');

/** `language`: `fr`. A model that does not say is taken to. */
export const speaks = (m: ModelView, language: string) => m.languages.length === 0 || m.languages.includes('multilingual') || m.languages.includes(language);

/** What the bench measured of it in this way of dictating. */
export const benchOf = (m: ModelView, mode: DictationMode): BenchScores | null => m.bench?.[mode] ?? null;

/** Words wrong (%) in a language, as CortX uses it: with your words when it takes them. */
export function mistakes(m: ModelView, mode: DictationMode, language: string): number | null {
  const got = language === 'fr' || language === 'en' ? benchOf(m, mode)?.[language] : undefined;
  return (m.vocabulary ? got?.wrong_list : undefined) ?? got?.wrong ?? null;
}

/** Recommended to dictate this way, in this language. */
export const recommendedFor = (m: ModelView, mode: DictationMode, language: string) => m.recommended && (m.recommendedFor ?? mode) === mode && speaks(m, language);

/** By weight, lightest first; in each, the recommended ones, then those that make the fewest mistakes. */
export function byWeight(models: ModelView[], mode: DictationMode, language: string): { weight: Weight; models: ModelView[] }[] {
  const rank = (m: ModelView) => [speaks(m, language) ? 0 : 1, recommendedFor(m, mode, language) ? 0 : 1, mistakes(m, mode, language) ?? 1000];
  const sorted = models
    .filter((m) => serves(m, mode))
    .map((m) => ({ m, r: rank(m) }))
    .sort((a, b) => a.r[0] - b.r[0] || a.r[1] - b.r[1] || a.r[2] - b.r[2])
    .map((x) => x.m);
  return WEIGHTS.map((weight) => ({ weight, models: sorted.filter((m) => weightOf(m) === weight) })).filter((g) => g.models.length > 0);
}

/** Shown before "all the models": recommended, downloaded, chosen, or your own. */
export const shortlisted = (m: ModelView, mode: DictationMode, chosen: string | undefined, language: string) =>
  recommendedFor(m, mode, language) || m.installed || m.diskBytes > 0 || m.id === chosen || m.source !== 'builtin';
