/**
 * A text in pieces to read aloud one after the other (`speech.ts`): a
 * sentence or a few short ones each, the first one short so that the voice
 * starts at once. Pure, tested in `spokenText.test.ts`.
 */
const MOST = 240;
const FIRST = 90;

/** `text` cut after `marks`, else between words, into parts of at most `most`. */
function cut(text: string, most: number): string[] {
  if (text.length <= most) return [text];
  const before = text.slice(0, most + 1);
  const at = Math.max(before.lastIndexOf(', '), before.lastIndexOf('; '), before.lastIndexOf(' : ')) + 1;
  const end = at > most / 4 ? at : Math.max(before.lastIndexOf(' '), 0) || most;
  return [text.slice(0, end).trim(), ...cut(text.slice(end).trim(), most)];
}

export function spokenPieces(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split(/\n+/)) {
    let last = '';
    // After a mark and a space: 1.0.42 and main.rs hold together.
    for (const sentence of line.trim().split(/(?<=[.!?…]["»)]?)\s+(?=\S)/)) {
      for (const part of cut(sentence, MOST)) {
        const room = out.length === 0 ? FIRST : MOST;
        if (last && last.length + part.length + 1 > room) {
          out.push(last);
          last = part;
        } else last = last ? `${last} ${part}` : part;
      }
    }
    if (last) out.push(last);
  }
  return out.filter((p) => /[\p{L}\p{N}]/u.test(p));
}
