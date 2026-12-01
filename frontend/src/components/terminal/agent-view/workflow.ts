/**
 * What a `Workflow` tool call is about to run — read off its script's
 * `export const meta = { name, description, phases }` (or the saved
 * workflow's name) — for the approval card the Claude desktop app shows
 * before one starts: its name, its phases, a word on what it may cost.
 *
 * Pure, tested in `workflow.test.ts`.
 */

export interface WorkflowMeta {
  name: string;
  description: string | null;
  phases: string[];
}

function field(input: unknown, key: string): string | null {
  if (!input || typeof input !== 'object') return null;
  const v = (input as Record<string, unknown>)[key];
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

/** A string literal's value after `key:` in a JS object literal. */
function literal(source: string, key: string): string | null {
  const m = new RegExp(`\\b${key}\\s*:\\s*(['"\`])((?:\\\\.|(?!\\1)[^\\\\])*)\\1`).exec(source);
  return m ? m[2].replace(/\\(['"`\\])/g, '$1') : null;
}

export function workflowMeta(input: unknown): WorkflowMeta {
  const script = field(input, 'script') ?? '';
  const at = script.search(/export\s+const\s+meta\s*=/);
  const meta = at >= 0 ? script.slice(at, at + 4000) : '';
  const phasesAt = meta.search(/\bphases\s*:\s*\[/);
  const phases: string[] = [];
  if (phasesAt >= 0) {
    // Up to the array's closing bracket at its own depth.
    let depth = 0;
    let end = meta.length;
    for (let i = meta.indexOf('[', phasesAt); i < meta.length; i++) {
      if (meta[i] === '[') depth++;
      else if (meta[i] === ']' && --depth === 0) {
        end = i;
        break;
      }
    }
    const list = meta.slice(phasesAt, end);
    const re = /\btitle\s*:\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g;
    for (let m = re.exec(list); m; m = re.exec(list)) phases.push(m[2]);
  }
  return {
    name: (meta ? literal(meta, 'name') : null) ?? field(input, 'name') ?? field(input, 'scriptPath')?.split(/[\\/]/).pop() ?? 'Workflow',
    description: (meta ? literal(meta, 'description') : null) || null,
    phases,
  };
}
