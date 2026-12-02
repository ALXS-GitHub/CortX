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
