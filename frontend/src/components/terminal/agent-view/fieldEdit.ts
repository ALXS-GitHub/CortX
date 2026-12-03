/**
 * The smallest edit that turns one text into another: what to select and
 * what to type over it. CortX's own writes in the composer (a suggestion
 * taken, a recalled prompt, a command, a mention, a pill erased, dictation)
 * go through the browser's editing command with it, so Undo / Redo take them
 * back like typing — a value set from code is invisible to Undo.
 *
 * Pure, tested in `fieldEdit.test.ts`.
 */
export function textEdit(prev: string, next: string): { start: number; end: number; insert: string } {
  let start = 0;
  const max = Math.min(prev.length, next.length);
  while (start < max && prev[start] === next[start]) start++;
  let tail = 0;
  while (tail < max - start && prev[prev.length - 1 - tail] === next[next.length - 1 - tail]) tail++;
  return { start, end: prev.length - tail, insert: next.slice(start, next.length - tail) };
}
