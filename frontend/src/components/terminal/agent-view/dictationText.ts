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
