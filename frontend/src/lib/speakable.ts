import { msg } from '../i18n/index.ts';

/**
 * An answer's markdown as text worth hearing (experimental voice, reading
 * answers aloud): the prose only. Code blocks and tables are named, not read
 * ("Code block." / "Table."); inline code, links, emphasis and headings keep
 * their words, without their marks; URLs and images are dropped.
 *
 * Pure, tested in `speakable.test.ts`.
 */
export function speakableText(markdown: string): string {
  const spoken = msg().lib.voice.spoken;
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let fence: string | null = null;
  let inTable = false;
  for (const raw of lines) {
    const line = raw.trimEnd();
    const fenceMark = /^\s*(```+|~~~+)/.exec(line);
    if (fence) {
      if (fenceMark && fenceMark[1][0] === fence[0] && fenceMark[1].length >= fence.length) fence = null;
      continue;
    }
    if (fenceMark) {
      fence = fenceMark[1];
      out.push(spoken.codeBlock);
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      if (!inTable) out.push(spoken.table);
      inTable = true;
      continue;
    }
    inTable = false;
    out.push(line);
  }
  return out
    .join('\n')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '') // images
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1') // links: their words
    .replace(/https?:\/\/\S+/g, '') // bare URLs
    .replace(/`([^`]+)`/g, '$1') // inline code
    .replace(/^\s{0,3}#{1,6}\s+/gm, '') // headings
    .replace(/^\s*>\s?/gm, '') // quotes
    .replace(/^\s*[-*+]\s+\[[ xX]\]\s+/gm, '') // task boxes
    .replace(/^\s*[-*+]\s+/gm, '') // bullets
    .replace(/(\*\*|__)(.+?)\1/g, '$2') // bold
    .replace(/(\*|_)([^*_\n]+)\1/g, '$2') // italics
    .replace(/~~(.+?)~~/g, '$1')
    .replace(/^\s*[-*_]{3,}\s*$/gm, '') // rules
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
