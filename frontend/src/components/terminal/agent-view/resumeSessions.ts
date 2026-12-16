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

/** Claude Code's folder for a working directory's transcripts: every character but a letter or a digit as `-`. */
export function encodeCwd(cwd: string): string {
  const trimmed = cwd.trim().replace(/[\\/]+$/, '') || cwd.trim();
  return trimmed.replace(/[^a-zA-Z0-9]/g, '-');
}

/**
 * Whether a transcript is filed under a folder's (`projects/<encoded
 * folder>/`): what Claude Code's own `/resume` goes by. A conversation an
 * older Claude Code resumed here may name another folder inside.
 */
export function filedUnder(transcriptPath: string, cwd: string): boolean {
  if (!transcriptPath || !cwd.trim()) return false;
  const parts = transcriptPath.split(/[\\/]/).filter(Boolean);
  const dir = parts[parts.length - 2];
  if (!dir) return false;
  const want = encodeCwd(cwd);
  // A drive letter's case does not make another folder.
  return /^[a-z]:/i.test(cwd.trim()) ? dir.toLowerCase() === want.toLowerCase() : dir === want;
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
 * Claude Code conversations to resume: of this folder unless `all` (named
 * so, or filed under it), not the
 * pane's own, nor an empty one, matching every word of the query (title,
 * last prompt, branch, folder, or the id itself), the latest first.
 */
export function resumeCandidates(sessions: readonly AgentSession[], f: ResumeFilter): AgentSession[] {
  const words = f.query.toLowerCase().split(/\s+/).filter(Boolean);
  return sessions
    .filter((s) => s.provider === 'claude-code')
    .filter((s) => s.id !== f.currentId)
    .filter((s) => s.messageCount > 0)
    .filter((s) => f.all || samePath(s.cwd, f.cwd) || filedUnder(s.transcriptPath, f.cwd))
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
