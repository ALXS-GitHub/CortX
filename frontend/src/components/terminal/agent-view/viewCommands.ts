/**
 * What the agent view does for Claude Code's commands that, driven by a
 * program, it does not run (`slashCommands.ts` › `VIEW_ACTIONS`). Pure parts,
 * tested in `viewCommands.test.ts`.
 */
import type { Turn } from './conversationModel';

/**
 * Claude's answer `n` answers back (1: the last), as `/copy [n]` copies it:
 * the text it wrote, without its steps. Null when there is none.
 */
export function lastAnswer(turns: readonly Turn[], n = 1): string | null {
  const answers: string[] = [];
  for (const turn of turns) {
    if (turn.kind !== 'assistant') continue;
    const text = turn.blocks
      .map((b) => (b.kind === 'text' ? b.text.trim() : ''))
      .filter(Boolean)
      .join('\n\n');
    if (text) answers.push(text);
  }
  const at = answers.length - Math.max(1, Math.floor(n));
  return at >= 0 ? answers[at] : null;
}

/** `/copy 2` → 2; anything else → 1. */
export function copyIndex(arg: string): number {
  const n = Number.parseInt(arg.trim(), 10);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

/** An absolute folder (`/add-dir`): `/…`, `~/…` is not one, `C:\…` is. */
export function isAbsoluteDir(dir: string): boolean {
  return /^\//.test(dir) || /^[a-zA-Z]:[\\/]/.test(dir) || /^\\\\/.test(dir);
}

/** Where Claude Code says what is new, and takes bugs and feedback. */
export const CLAUDE_CODE_CHANGELOG = 'https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md';
export const CLAUDE_CODE_ISSUES = 'https://github.com/anthropics/claude-code/issues';

/** "Key: value" lines of `claude auth status --text`. */
export function statusLines(text: string): [string, string][] {
  const out: [string, string][] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    const at = line.indexOf(': ');
    if (at <= 0) continue;
    out.push([line.slice(0, at), line.slice(at + 2).trim()]);
  }
  return out;
}
