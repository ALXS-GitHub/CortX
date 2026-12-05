/**
 * Where dictation writes in the composer (experimental voice): in the text
 * itself, at the caret where it started. The dictation owns one region of the
 * text — empty at first, then what was heard so far (finished phrases, then
 * the phrase being heard, which keeps changing) — and each update replaces
 * that region, spaced from its neighbours.
 *
 * Pure, tested in `dictationText.test.ts`.
 */
export interface DictationRegion {
  start: number;
  length: number;
}

/** The text with `spoken` in the region, the new region, and the caret after it. */
export function placeSpoken(
  text: string,
  region: DictationRegion,
  spoken: string
): { text: string; region: DictationRegion; caret: number } {
  const start = Math.min(region.start, text.length);
  const before = text.slice(0, start);
  const after = text.slice(start + region.length);
  const body = spoken.trim();
  const lead = body && before && !/\s$/.test(before) ? ' ' : '';
  const trail = body && after && !/^\s/.test(after) ? ' ' : '';
  const piece = body ? lead + body + trail : '';
  return { text: before + piece + after, region: { start, length: piece.length }, caret: start + lead.length + body.length };
}

/** Phrases heard one after the other, one space between. */
export function joinSpoken(...parts: string[]): string {
  return parts
    .map((p) => p.trim())
    .filter(Boolean)
    .join(' ');
}

/**
 * What is new in a phrase still being heard, once its start was already
 * written and then edited away: recognisers send the whole phrase each time,
 * so the words before the edit (`stale`) are taken off — the longest common
 * start, as a recogniser may revise the end of what it heard.
 */
export function freshWords(heard: string, stale: string): string {
  if (!stale) return heard;
  let i = 0;
  while (i < heard.length && i < stale.length && heard[i] === stale[i]) i++;
  // The whole stale text matched and ends a word: what follows is new.
  // Otherwise back to a word boundary, so a revised word is written whole.
  const endsWord = i === stale.length && (i === heard.length || /\s/.test(heard[i]));
  if (!endsWord) while (i > 0 && i < heard.length && !/\s/.test(heard[i - 1])) i--;
  return heard.slice(i).trim();
}

/**
 * A dictated range of the text after an edit (`before` → `after`): moved
 * along by edits before it, grown or shrunk by edits inside it, kept by
 * edits after it — gone when an edit runs across its edge, or empties it.
 * Typing right at its start or end is not part of it.
 */
export function shiftRange(range: { start: number; end: number }, before: string, after: string): { start: number; end: number } | null {
  if (before === after) return range;
  const max = Math.min(before.length, after.length);
  let p = 0;
  while (p < max && before[p] === after[p]) p++;
  let s = 0;
  while (s < max - p && before[before.length - 1 - s] === after[after.length - 1 - s]) s++;
  const oldEnd = before.length - s;
  const delta = after.length - before.length;
  // Common ends can be found either side of a repeated letter: an insertion
  // at an edge counts as outside.
  if (oldEnd <= range.start) return { start: range.start + delta, end: range.end + delta };
  if (p >= range.end) return range;
  if (p >= range.start && oldEnd <= range.end) {
    const end = range.end + delta;
    return end > range.start ? { start: range.start, end } : null;
  }
  return null;
}

/** A version of a dictated passage: the live preview, the model's text, Claude's. */
export interface DictatedVersion {
  kind: 'preview' | 'model' | 'tidied';
  /** What it is, as the list says it ("Live preview (web)"…). */
  label: string;
  text: string;
}

/** The versions worth offering: one per text, in their order. */
export function distinctVersions(versions: readonly DictatedVersion[]): DictatedVersion[] {
  const seen = new Set<string>();
  return versions.filter((v) => {
    const key = v.text.trim();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Where a dictated passage is in `text` now (`base`: the text its place is counted in); null when gone. */
export function placeOf<R extends { start: number; end: number; base: string }>(r: R, text: string): { start: number; end: number } | null {
  return r.base === text ? r : shiftRange(r, r.base, text);
}
