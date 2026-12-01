/**
 * A unified diff (as `git diff` prints it) read into hunks of numbered lines,
 * for the Changes pane: each line knows its number on each side, so a
 * comment can name where it applies.
 *
 * Pure, tested in `diffModel.test.ts`.
 */

export interface DiffLine {
  kind: 'add' | 'del' | 'ctx';
  /** Its number in the old file (none for an added line). */
  oldNo: number | null;
  /** Its number in the new file (none for a removed line). */
  newNo: number | null;
  text: string;
}

export interface DiffHunk {
  header: string;
  lines: DiffLine[];
}

export interface FileDiff {
  hunks: DiffHunk[];
  binary: boolean;
}

const HUNK_RE = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/;

export function parseUnifiedDiff(text: string): FileDiff {
  const hunks: DiffHunk[] = [];
  let binary = false;
  let current: DiffHunk | null = null;
  let oldNo = 0;
  let newNo = 0;
  for (const raw of text.split('\n')) {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    const hunk = HUNK_RE.exec(line);
    if (hunk) {
      oldNo = Number(hunk[1]);
      newNo = Number(hunk[2]);
      current = { header: hunk[3].trim(), lines: [] };
      hunks.push(current);
      continue;
    }
    if (!current) {
      if (/^Binary files .* differ$/.test(line) || line.startsWith('GIT binary patch')) binary = true;
      continue;
    }
    if (line.startsWith('\\')) continue; // "\ No newline at end of file"
    if (line.startsWith('+')) current.lines.push({ kind: 'add', oldNo: null, newNo: newNo++, text: line.slice(1) });
    else if (line.startsWith('-')) current.lines.push({ kind: 'del', oldNo: oldNo++, newNo: null, text: line.slice(1) });
    else if (line.startsWith(' ')) current.lines.push({ kind: 'ctx', oldNo: oldNo++, newNo: newNo++, text: line.slice(1) });
    else if (line === '' && current.lines.length > 0) continue;
    else current = null; // the next file's header
  }
  return { hunks, binary };
}

export interface ReviewComment {
  path: string;
  /** "L12" in the new file, or "removed L8" in the old one. */
  where: string;
  code: string;
  text: string;
}

/** Review comments as a prompt for Claude: file, line, the code, the comment. */
export function reviewPrompt(comments: readonly ReviewComment[]): string {
  const byFile = new Map<string, ReviewComment[]>();
  for (const c of comments) byFile.set(c.path, [...(byFile.get(c.path) ?? []), c]);
  const parts = ['Here are my review comments on the current changes. Please address each one:'];
  for (const [path, list] of byFile) {
    parts.push('', `${path}:`);
    for (const c of list) parts.push(`- ${c.where} \`${c.code.trim().slice(0, 160)}\` — ${c.text.trim()}`);
  }
  return parts.join('\n');
}
