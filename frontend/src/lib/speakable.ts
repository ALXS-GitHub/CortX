/**
 * An answer's markdown as text worth hearing (experimental voice, reading
 * answers aloud): the prose you see, and no word of ours. Code blocks and
 * tables are skipped; inline code, links, emphasis and headings keep their
 * words, without their marks; URLs and images are dropped, and so is what the
 * conversation does not show: comments, tags, link definitions.
 *
 * Pure, tested in `speakable.test.ts`.
 */
export function speakableText(markdown: string): string {
  // A comment may hold a fence, and a code block a comment: whichever opens first.
  const lines = markdown
    .replace(/\r\n?/g, '\n')
    .replace(/(^|\n)([ \t]*(```+|~~~+)[^\n]*\n[\s\S]*?(?:\n[ \t]*\3[ \t]*(?=\n|$)|$))|(`+[^`\n]+`+)|<!--[\s\S]*?(?:-->|$)/g, (_, start, block, _mark, inline) => (block ? start + block : (inline ?? '')))
    .split('\n');
  const out: string[] = [];
  let fence: string | null = null;
  for (const raw of lines) {
    const line = raw.trimEnd();
    const fenceMark = /^\s*(```+|~~~+)/.exec(line);
    if (fence) {
      if (fenceMark && fenceMark[1][0] === fence[0] && fenceMark[1].length >= fence.length) fence = null;
      continue;
    }
    if (fenceMark) {
      fence = fenceMark[1];
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line)) continue;
    out.push(line);
  }
  // Inline code is shown as it is, `Vec<String>` too: kept away from what follows.
  const code: string[] = [];
  return out
    .join('\n')
    .replace(/(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g, (_, _marks, inner: string) => `\uE000${code.push(inner.trim()) - 1}\uE000`)
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<\/?[A-Za-z][^<>]*>/g, '') // tags, not what they hold
    .replace(/^\s{0,3}\[[^\]]+\]:\s.*$/gm, '') // link and footnote definitions
    .replace(/\[\^[^\]]+\]/g, '') // footnote marks
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '') // images
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1') // links: their words
    .replace(/https?:\/\/\S+/g, '') // bare URLs
    .replace(/^\s{0,3}#{1,6}\s+/gm, '') // headings
    .replace(/^\s*>\s?/gm, '') // quotes
    .replace(/^\s*[-*+]\s+\[[ xX]\]\s+/gm, '') // task boxes
    .replace(/^\s*[-*+]\s+/gm, '') // bullets
    .replace(/(\*\*|__)(.+?)\1/g, '$2') // bold
    .replace(/(\*|_)([^*_\n]+)\1/g, '$2') // italics
    .replace(/~~(.+?)~~/g, '$1')
    .replace(/^\s*[-*_]{3,}\s*$/gm, '') // rules
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/\uE000(\d+)\uE000/g, (_, n: string) => code[Number(n)])
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
