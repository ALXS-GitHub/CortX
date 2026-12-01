/**
 * `@` in the composer (ticket CORT-62): files and folders, as Claude Code's
 * own input completes them (its `file_suggestions`), and its sub-agents
 * (`@agent-<name>`). Pure, tested in `mentions.test.ts`.
 */

/** The `@word` the caret is in (at its end), or null. */
export function mentionAt(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const m = /(^|\s)@([^\s@]*)$/.exec(before);
  if (!m) return null;
  return { start: caret - m[2].length - 1, query: m[2] };
}

export interface MentionItem {
  /** What goes in the text after the `@`. */
  value: string;
  label: string;
  kind: 'file' | 'folder' | 'agent';
  detail: string;
}

/** The items for a query: files and folders first (as the agent ranked them), then matching agents. */
export function mentionItems(query: string, files: readonly string[], agents: readonly { name: string; description: string }[]): MentionItem[] {
  const q = query.toLowerCase().replace(/^agent-/, '');
  const items: MentionItem[] = files.map((path) => ({
    value: /\s/.test(path) ? `"${path}"` : path,
    label: path,
    kind: path.endsWith('/') ? 'folder' : 'file',
    detail: '',
  }));
  for (const a of agents) {
    if (!q || a.name.toLowerCase().includes(q)) items.push({ value: `agent-${a.name}`, label: `agent-${a.name}`, kind: 'agent', detail: a.description });
  }
  return items;
}

/** The text with the `@query` at `start` replaced by `@value` (a folder keeps completing: no space after). */
export function applyMention(text: string, caret: number, start: number, item: MentionItem): { text: string; caret: number } {
  const insert = `@${item.value}${item.kind === 'folder' ? '' : ' '}`;
  const next = text.slice(0, start) + insert + text.slice(caret);
  return { text: next, caret: start + insert.length };
}
