/**
 * The text extractor's text (`windows/screen-overlay/TextTool.tsx`): what the
 * system's OCR reads comes one line per line of the screen.
 */

/** The lines as one paragraph: a word cut by a hyphen at the end of a line
 *  is joined back, blank lines dropped. */
export function joinLines(text: string): string {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .reduce((acc, line) => (acc === '' ? line : /\p{L}-$/u.test(acc) ? acc.slice(0, -1) + line : `${acc} ${line}`), '');
}
