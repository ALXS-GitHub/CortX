/**
 * Quoting a passage of the conversation in your next message (as the Claude
 * apps' "Reply" on a selection). Claude Code has no quote of its own: a quote
 * is text in the prompt, here a Markdown block quote (`> …`) put in full where
 * the caret is, so you see what you answer and Claude reads it as a quote.
 */

/** The selected passage as a block quote: each line after `> `, blank lines kept as `>`. */
export function quoteBlock(selected: string): string {
  const text = selected
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!text) return '';
  return text
    .split('\n')
    .map((line) => (line ? `> ${line}` : '>'))
    .join('\n');
}

/**
 * What to type at the caret to quote `selected`: the quote on lines of its
 * own (a line break before it unless the caret starts a line), then a line
 * break, so what you type next answers it.
 */
export function quoteInsertion(before: string, selected: string): string {
  const quote = quoteBlock(selected);
  if (!quote) return '';
  const lead = before === '' || before.endsWith('\n') ? '' : '\n';
  return `${lead}${quote}\n`;
}

const QUOTE_LINE = /^>(?: |$)/;

/** The quote lines of a prompt (`> …`), as ranges of the text: tinted in the composer. */
export function quoteRanges(text: string): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  let at = 0;
  for (const line of text.split('\n')) {
    if (QUOTE_LINE.test(line)) out.push({ start: at, end: at + line.length });
    at += line.length + 1;
  }
  return out;
}

/**
 * A sent prompt cut into its quotes and the rest, in order: a quote's text
 * without its `> `, the line breaks around a quote dropped (the quote is a
 * block of its own).
 */
export function splitQuotes(text: string): { quote: boolean; text: string }[] {
  if (!/^>(?: |$)/m.test(text)) return [{ quote: false, text }];
  const out: { quote: boolean; text: string }[] = [];
  for (const line of text.split('\n')) {
    const quote = QUOTE_LINE.test(line);
    const body = quote ? line.replace(/^> ?/, '') : line;
    const last = out[out.length - 1];
    if (last && last.quote === quote) last.text += `\n${body}`;
    else out.push({ quote, text: body });
  }
  // A blank line between a quote and what follows is only spacing.
  return out
    .map((p) => (p.quote ? p : { ...p, text: p.text.replace(/^\n+|\n+$/g, '') }))
    .filter((p) => p.quote || p.text !== '');
}
