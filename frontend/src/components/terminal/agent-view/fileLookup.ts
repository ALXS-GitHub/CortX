/**
 * A file an answer names without a path the disk can place (`service.yaml`,
 * `deploy/COMMANDS.md` from a sub-folder): found only where there is no
 * doubt, never by searching the disk.
 *
 * 1. The files this conversation read or wrote: Claude names what it worked
 *    on. One of them ends with the name → that file, wherever it is.
 * 2. Else the project's files, as git lists them (the workspace's Files tab
 *    reads the same list, kept a moment): one ends with the name → that one.
 *
 * Two candidates, a name found nowhere, or a project list cut short: no
 * link. A wrong file opened would be worse than none.
 */
import type { AgentMessage } from '@/types';

/** The tools whose `file_path` (or `notebook_path`) is a file the agent worked on. */
const FILE_TOOLS = new Set(['Read', 'Edit', 'MultiEdit', 'Write', 'NotebookEdit', 'NotebookRead']);

/** The files a conversation read or wrote, as the tools were given them. */
export function touchedFiles(messages: readonly AgentMessage[]): string[] {
  const seen = new Set<string>();
  for (const m of messages) {
    for (const p of m.parts) {
      if (p.type !== 'tool-call' || !FILE_TOOLS.has(p.name)) continue;
      const input = p.input as { file_path?: unknown; notebook_path?: unknown } | null;
      const path = typeof input?.file_path === 'string' ? input.file_path : typeof input?.notebook_path === 'string' ? input.notebook_path : null;
      if (path) seen.add(path);
    }
  }
  return [...seen];
}

/** The project's files: relative to `root`, and whether the list is whole. */
export interface ProjectIndex {
  root: string;
  files: readonly string[];
  complete: boolean;
}

const slashes = (p: string) => p.replace(/\\/g, '/');

/** The name as a relative tail (`a/b.ts`), or null when it is no such thing. */
function tailOf(raw: string): string | null {
  const t = slashes(raw.trim().replace(/(?::\d+){1,2}$/, '')).replace(/^(\.\/)+/, '');
  if (!t || /^[/~]/.test(t) || /^[a-z]:\//i.test(t) || /\/$/.test(t)) return null;
  if (t.split('/').some((s) => s === '..' || s === '.' || s === '')) return null;
  return t;
}

const endsWith = (path: string, tail: string) => {
  const p = slashes(path);
  return p === tail || p.endsWith(`/${tail}`);
};

/**
 * The one file `raw` names: among the conversation's files (absolute, or
 * relative to `cwd`), else the project's. Null when none or several do.
 */
export function findFile(raw: string, touched: readonly string[], cwd: string | undefined, project: ProjectIndex | null): string | null {
  const tail = tailOf(raw);
  if (!tail) return null;
  const join = (root: string, rel: string) => `${root.replace(/[\\/]+$/, '')}/${rel}`;
  const absolute = (p: string) => (/^([/~]|[a-z]:[\\/])/i.test(p) || !cwd ? p : join(cwd, p));
  const mine = [...new Set(touched.filter((p) => endsWith(p, tail)).map(absolute))];
  if (mine.length === 1) return mine[0];
  // Two files of the conversation share the name: which one is meant, only Claude knows.
  if (mine.length > 1 || !project || !project.complete) return null;
  const theirs = project.files.filter((p) => endsWith(p, tail));
  return theirs.length === 1 ? join(project.root, theirs[0]) : null;
}
