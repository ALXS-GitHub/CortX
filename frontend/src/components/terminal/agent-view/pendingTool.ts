/**
 * How to tell a person what a tool call is about — the way the Claude
 * desktop app words its permission cards — for the agent view's permission
 * requests and its step details.
 *
 * Pure functions, tested in `pendingTool.test.ts`.
 */
import { msg } from '../../../i18n/index.ts';

/** What these helpers read of a tool call. */
export interface ToolCall {
  name: string;
  input: unknown;
}

function str(input: unknown, key: string): string | null {
  if (!input || typeof input !== 'object') return null;
  const v = (input as Record<string, unknown>)[key];
  return typeof v === 'string' && v.trim() ? v : null;
}

export type ToolPreview =
  | { kind: 'command'; command: string; description: string | null }
  | { kind: 'edit'; path: string; hunks: { removed: string; added: string }[] }
  | { kind: 'write'; path: string; content: string }
  | { kind: 'plan'; plan: string }
  | { kind: 'question'; header: string | null }
  | { kind: 'url'; url: string; prompt: string | null }
  | { kind: 'generic'; summary: string | null; input: unknown };

/** What a tool call is about, for its card. */
export function toolPreview(call: ToolCall): ToolPreview {
  const input = call.input;
  switch (call.name) {
    case 'Bash':
    case 'PowerShell':
      return { kind: 'command', command: str(input, 'command') ?? '', description: str(input, 'description') };
    case 'Edit':
      return {
        kind: 'edit',
        path: str(input, 'file_path') ?? '',
        hunks: [{ removed: str(input, 'old_string') ?? '', added: str(input, 'new_string') ?? '' }],
      };
    case 'MultiEdit': {
      const edits = input && typeof input === 'object' ? (input as { edits?: unknown }).edits : null;
      const hunks = Array.isArray(edits)
        ? edits.map((e) => ({ removed: str(e, 'old_string') ?? '', added: str(e, 'new_string') ?? '' }))
        : [];
      return { kind: 'edit', path: str(input, 'file_path') ?? '', hunks };
    }
    case 'Write':
      return { kind: 'write', path: str(input, 'file_path') ?? '', content: str(input, 'content') ?? '' };
    case 'ExitPlanMode':
      return { kind: 'plan', plan: str(input, 'plan') ?? '' };
    case 'AskUserQuestion':
      return { kind: 'question', header: null };
    case 'WebFetch':
      return { kind: 'url', url: str(input, 'url') ?? '', prompt: str(input, 'prompt') };
    default: {
      let summary: string | null = null;
      for (const key of ['file_path', 'path', 'pattern', 'query', 'url', 'description', 'prompt', 'skill']) {
        summary = str(input, key);
        if (summary) break;
      }
      return { kind: 'generic', summary, input };
    }
  }
}

/** The card's title for a tool waiting on you, in the desktop app's words. */
export function toolCardTitle(call: ToolCall | null, agentName: string): string {
  const m = msg().agent.prompt.title;
  if (!call) return m.input(agentName);
  switch (call.name) {
    case 'Bash':
    case 'PowerShell':
      return m.command(agentName);
    case 'Edit':
    case 'MultiEdit':
      return m.edit(agentName);
    case 'Write':
      return m.write(agentName);
    case 'ExitPlanMode':
      return m.plan(agentName);
    case 'AskUserQuestion':
      return m.question(agentName);
    case 'WebFetch':
      return m.fetch(agentName);
    default:
      return m.use(agentName, call.name.startsWith('mcp__') ? call.name.split('__').slice(2).join('__') || call.name : call.name);
  }
}

/** The lines of a diff hunk, for the edit card (`-` / `+`). */
export function diffLines(hunk: { removed: string; added: string }): { sign: '-' | '+'; text: string }[] {
  const out: { sign: '-' | '+'; text: string }[] = [];
  if (hunk.removed) for (const line of hunk.removed.split('\n')) out.push({ sign: '-', text: line });
  if (hunk.added) for (const line of hunk.added.split('\n')) out.push({ sign: '+', text: line });
  return out;
}
