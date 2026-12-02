/**
 * Links in page text (the agent view's answers, steps, tool output): what is
 * under the pointer — a URL, or a file path in every length it could have.
 *
 * The terminal finds its links in xterm's buffer (`terminalLinks.ts`); the
 * agent view is HTML, so its text comes from the DOM, and this pure half
 * answers "which link is at offset N of this text?". As in the terminal,
 * nothing is a path until the disk says so: the caller checks the variants,
 * longest first, and the first that exists wins — which is how a path with a
 * space in it (`C:\Users\Jane Doe\x.txt`) is found from either half.
 *
 * Pure, tested in `pageLinks.test.ts`.
 */
import { parseCandidate, type ParsedPath } from './terminalPathScan.ts';

/** URLs, the shape the terminal's `WebLinksAddon` takes. */
const URL_RE = /(?:https?|HTTPS?):[/]{2}[^\s"'!*(){}|\\^<>`]*[^\s"':,.!?{}|\\^~[\]`()<>]/g;
/** What a path's runs are made of — spaces and quotes cut them. */
const RUN_CHAR = /[^\s"'`<>|]/;
/** Runs a path may span on each side of the hovered one (one space between each). */
const MAX_SIDE_RUNS = 3;

export type PageToken =
  | { kind: 'url'; url: string; start: number; end: number }
  | { kind: 'path'; variants: ParsedPath[] };

/** The run of path characters around `offset`, or null on a space. */
function runAt(text: string, offset: number): { start: number; end: number } | null {
  if (offset < 0 || offset >= text.length || !RUN_CHAR.test(text[offset])) return null;
  let start = offset;
  while (start > 0 && RUN_CHAR.test(text[start - 1])) start--;
  let end = offset + 1;
  while (end < text.length && RUN_CHAR.test(text[end])) end++;
  return { start, end };
}

/** The link under `offset` in `text`, if anything there could be one. */
export function pageTokenAt(text: string, offset: number): PageToken | null {
  const run = runAt(text, offset);
  if (!run) return null;

  URL_RE.lastIndex = 0;
  for (let m = URL_RE.exec(text); m; m = URL_RE.exec(text)) {
    if (m.index > offset) break;
    if (offset < m.index + m[0].length) return { kind: 'url', url: m[0], start: m.index, end: m.index + m[0].length };
  }

  // The runs on each side, joined only over exactly one space.
  const left: { start: number; end: number }[] = [];
  for (let at = run.start; left.length < MAX_SIDE_RUNS; ) {
    if (at < 2 || text[at - 1] !== ' ') break;
    const r = runAt(text, at - 2);
    if (!r) break;
    left.push(r);
    at = r.start;
  }
  const right: { start: number; end: number }[] = [];
  for (let at = run.end; right.length < MAX_SIDE_RUNS; ) {
    if (text[at] !== ' ') break;
    const r = runAt(text, at + 1);
    if (!r) break;
    right.push(r);
    at = r.end;
  }

  const variants: ParsedPath[] = [];
  const seen = new Set<string>();
  for (let l = left.length; l >= 0; l--) {
    for (let r = right.length; r >= 0; r--) {
      const start = l === 0 ? run.start : left[l - 1].start;
      const end = r === 0 ? run.end : right[r - 1].end;
      // As in the terminal, a path starts on a run holding a separator:
      // `see src/a.ts` is not one path.
      const first = l === 0 ? run : left[l - 1];
      if (!/[\\/]/.test(text.slice(first.start, first.end))) continue;
      const parsed = parseCandidate(text.slice(start, end), start);
      if (!parsed || offset < parsed.index || offset >= parsed.index + parsed.length) continue;
      const key = `${parsed.index}:${parsed.raw}`;
      if (seen.has(key)) continue;
      seen.add(key);
      variants.push(parsed);
    }
  }
  variants.sort((a, b) => b.raw.length - a.raw.length);
  return variants.length > 0 ? { kind: 'path', variants } : null;
}

/**
 * Every link candidate in `text`, for marking them all (not only the hovered
 * one): URLs, and each path with the lengths it could have, longest first —
 * the caller keeps the first that exists. A path never starts inside a URL.
 */
export function pageLinkCandidates(text: string): PageToken[] {
  const out: PageToken[] = [];
  const urls: { start: number; end: number }[] = [];
  URL_RE.lastIndex = 0;
  for (let m = URL_RE.exec(text); m; m = URL_RE.exec(text)) {
    urls.push({ start: m.index, end: m.index + m[0].length });
    out.push({ kind: 'url', url: m[0], start: m.index, end: m.index + m[0].length });
  }
  const inUrl = (i: number) => urls.some((u) => i >= u.start && i < u.end);
  const seen = new Set<string>();
  for (let i = 0; i < text.length; ) {
    const run = runAt(text, i);
    if (!run) {
      i++;
      continue;
    }
    if (!inUrl(run.start) && /[\\/]/.test(text.slice(run.start, run.end))) {
      const token = pageTokenAt(text, run.start);
      if (token?.kind === 'path') {
        // From the run's own start only: a path reaching back over a space
        // to an earlier run was offered by that run already.
        const variants = token.variants.filter((v) => v.index >= run.start - 1 && !seen.has(`${v.index}:${v.raw}`));
        variants.forEach((v) => seen.add(`${v.index}:${v.raw}`));
        if (variants.length > 0) out.push({ kind: 'path', variants });
      }
    }
    i = run.end;
  }
  return out;
}
