/**
 * A Markdown document cut at its `## ` headings — the Info view's guide (one
 * entry of its table of contents per section) and changelog (one card per
 * version). What comes before the first `## ` is the intro. Headings inside
 * fenced code blocks are not cuts.
 *
 * Pure, tested in `markdownSections.test.ts`.
 */

export interface MarkdownSection {
  /** A stable id for links (`getting-started`). */
  id: string;
  title: string;
  /** The section's Markdown, heading excluded. */
  body: string;
}

export interface MarkdownDoc {
  title: string | null;
  intro: string;
  sections: MarkdownSection[];
}

export function slug(text: string): string {
  return (
    text
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'section'
  );
}

export function splitSections(markdown: string): MarkdownDoc {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  let title: string | null = null;
  const intro: string[] = [];
  const sections: { title: string; lines: string[] }[] = [];
  let fence: string | null = null;
  for (const line of lines) {
    const f = /^\s*(```+|~~~+)/.exec(line);
    if (f) fence = fence === null ? f[1][0] : f[1][0] === fence ? null : fence;
    if (fence === null && !f) {
      const h1 = /^#\s+(.+?)\s*#*\s*$/.exec(line);
      if (h1 && title === null && sections.length === 0) {
        title = h1[1];
        continue;
      }
      const h2 = /^##\s+(.+?)\s*#*\s*$/.exec(line);
      if (h2) {
        sections.push({ title: h2[1], lines: [] });
        continue;
      }
    }
    (sections.length > 0 ? sections[sections.length - 1].lines : intro).push(line);
  }
  const seen = new Map<string, number>();
  return {
    title,
    intro: intro.join('\n').trim(),
    sections: sections.map((s) => {
      const base = slug(s.title);
      const n = seen.get(base) ?? 0;
      seen.set(base, n + 1);
      return { id: n === 0 ? base : `${base}-${n + 1}`, title: s.title, body: s.lines.join('\n').trim() };
    }),
  };
}

/** The sections whose title or text has every word of the query (case and accents ignored). */
export function searchSections(sections: readonly MarkdownSection[], query: string): MarkdownSection[] {
  const fold = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...sections];
  return sections.filter((s) => {
    const text = fold(`${s.title}\n${s.body}`);
    return words.every((w) => text.includes(w));
  });
}
