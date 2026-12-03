/**
 * `/resume` in the agent view: which earlier conversations it offers, as
 * Claude Code's own `/resume` does — the ones of this folder, the latest
 * first, searchable; every project's on demand.
 *
 * Pure, tested in `resumeSessions.test.ts`.
 */
import type { AgentSession } from '@/types';

/** One folder, however it is written: slashes, a trailing one, a drive letter's case. */
export function normalizePath(path: string): string {
  let p = path.trim().replace(/\\/g, '/');
  if (p.length > 1) p = p.replace(/\/+$/, '');
  // Windows paths compare without case (C:/Dev and c:/dev are one folder).
  return /^[a-z]:\//i.test(p) ? p.toLowerCase() : p;
}

export function samePath(a: string, b: string): boolean {
  return !!a && !!b && normalizePath(a) === normalizePath(b);
}

export interface ResumeFilter {
  /** The pane's folder. */
  cwd: string;
  /** The conversation of the pane, left out. */
  currentId: string | null;
  /** Every project's, not only this folder's. */
  all: boolean;
  query: string;
}

/**
 * Claude Code conversations to resume: of this folder unless `all`, not the
 * pane's own, nor an empty one, matching every word of the query (title,
 * last prompt, branch, folder, or the id itself), the latest first.
 */
export function resumeCandidates(sessions: readonly AgentSession[], f: ResumeFilter): AgentSession[] {
  const words = f.query.toLowerCase().split(/\s+/).filter(Boolean);
  return sessions
    .filter((s) => s.provider === 'claude-code')
    .filter((s) => s.id !== f.currentId)
    .filter((s) => s.messageCount > 0)
    .filter((s) => f.all || samePath(s.cwd, f.cwd))
    .filter((s) => {
      if (words.length === 0) return true;
      const hay = [s.title, s.annotations?.customName, s.lastUserPrompt, s.gitBranch, s.cwd, s.id].filter(Boolean).join(' ').toLowerCase();
      return words.every((w) => hay.includes(w));
    })
    .sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt));
}

/** The last part of a folder, for a row of the list. */
export function folderName(path: string): string {
  const parts = normalizePath(path).split('/').filter(Boolean);
  return parts[parts.length - 1] ?? path;
}
