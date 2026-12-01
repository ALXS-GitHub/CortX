/**
 * Claude's task list — its to-do checklist for the work at hand — as the
 * conversation built it: `TaskCreate` adds an item, `TaskUpdate` moves it
 * (pending → in progress → completed) or deletes it, and the older
 * `TodoWrite` replaces the whole list at once. Shown pinned over the
 * composer and in the side panel, as the Claude desktop app keeps it in view.
 *
 * Pure, tested in `taskList.test.ts`.
 */
import type { AgentMessage, AgentPart } from '@/types';

type ToolCall = Extract<AgentPart, { type: 'tool-call' }>;
type ToolResult = Extract<AgentPart, { type: 'tool-result' }>;

export type TaskItemStatus = 'pending' | 'in_progress' | 'completed';

export interface TaskItem {
  id: string;
  subject: string;
  description: string | null;
  status: TaskItemStatus;
  /** What it says while in progress ("Running tests"). */
  activeForm: string | null;
  /** Ids of the tasks it waits for. */
  blockedBy: string[];
}

function field(input: unknown, ...keys: string[]): string | null {
  if (!input || typeof input !== 'object') return null;
  for (const key of keys) {
    const v = (input as Record<string, unknown>)[key];
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (typeof v === 'number') return String(v);
  }
  return null;
}

function ids(input: unknown, key: string): string[] {
  if (!input || typeof input !== 'object') return [];
  const v = (input as Record<string, unknown>)[key];
  return Array.isArray(v)
    ? v.map((x) => (typeof x === 'number' ? String(x) : typeof x === 'string' ? x.replace(/^#/, '') : '')).filter(Boolean)
    : [];
}

function statusOf(value: string | null): TaskItemStatus | 'deleted' | null {
  if (value === 'pending' || value === 'in_progress' || value === 'completed' || value === 'deleted') return value;
  return null;
}

/** The id Claude Code gave a created task, out of its result ("Task #3 created successfully: …"). */
export function createdTaskId(result: ToolResult | undefined): string | null {
  if (!result || result.isError) return null;
  return /Task #?([\w-]+) created/i.exec(result.output)?.[1] ?? null;
}

/** The task list where the conversation left it (latest last). */
export function taskListOf(messages: readonly AgentMessage[]): TaskItem[] {
  const results = new Map<string, ToolResult>();
  for (const m of messages) for (const p of m.parts) if (p.type === 'tool-result') results.set(p.toolId, p);

  let items: TaskItem[] = [];
  for (const m of messages) {
    if (m.isSidechain || m.role !== 'assistant') continue;
    for (const p of m.parts) {
      if (p.type !== 'tool-call') continue;
      const call: ToolCall = p;
      const result = results.get(call.toolId);
      if (result?.isError) continue;
      if (call.name === 'TodoWrite') {
        const list = (call.input as { todos?: unknown } | null)?.todos;
        if (!Array.isArray(list)) continue;
        items = list
          .filter(
            (t): t is Record<string, unknown> => !!t && typeof t === 'object' && typeof (t as { content?: unknown }).content === 'string',
          )
          .map((t, i) => ({
            id: String(i + 1),
            subject: String(t.content),
            description: null,
            status: t.status === 'completed' ? 'completed' : t.status === 'in_progress' ? 'in_progress' : 'pending',
            activeForm: typeof t.activeForm === 'string' ? t.activeForm : null,
            blockedBy: [],
          }));
      } else if (call.name === 'TaskCreate') {
        const subject = field(call.input, 'subject', 'title');
        if (!subject) continue;
        // Until its result gives the real id, the call's own stands in.
        const id = createdTaskId(result) ?? call.toolId;
        items = [
          ...items.filter((t) => t.id !== id),
          {
            id,
            subject,
            description: field(call.input, 'description'),
            status: 'pending',
            activeForm: field(call.input, 'activeForm', 'active_form'),
            blockedBy: [],
          },
        ];
      } else if (call.name === 'TaskUpdate') {
        // Claude Code repairs `id` / `task_id` into `taskId` before running the tool, not in the stream.
        const id = field(call.input, 'taskId', 'task_id', 'id')?.replace(/^#/, '');
        if (!id) continue;
        if (result && /not found/i.test(result.output) && !/Updated task/i.test(result.output)) continue;
        const status = statusOf(field(call.input, 'status'));
        if (status === 'deleted') {
          items = items.filter((t) => t.id !== id);
          continue;
        }
        items = items.map((t) =>
          t.id !== id
            ? t
            : {
                ...t,
                subject: field(call.input, 'subject') ?? t.subject,
                description: field(call.input, 'description') ?? t.description,
                activeForm: field(call.input, 'activeForm', 'active_form') ?? t.activeForm,
                status: status ?? t.status,
                blockedBy: [...new Set([...t.blockedBy, ...ids(call.input, 'addBlockedBy')])],
              },
        );
      }
    }
  }
  return items;
}

/** The label of a task row: what it is doing while in progress, its subject otherwise. */
export function taskLabel(task: TaskItem): string {
  return task.status === 'in_progress' ? (task.activeForm ?? task.subject) : task.subject;
}

/** The subject of a task by its id, as the list stood (for "Completed task: …" in the conversation). */
export function taskSubjects(messages: readonly AgentMessage[]): Map<string, string> {
  const results = new Map<string, ToolResult>();
  for (const m of messages) for (const p of m.parts) if (p.type === 'tool-result') results.set(p.toolId, p);
  const subjects = new Map<string, string>();
  for (const m of messages) {
    for (const p of m.parts) {
      if (p.type !== 'tool-call' || p.name !== 'TaskCreate') continue;
      const id = createdTaskId(results.get(p.toolId));
      const subject = field(p.input, 'subject', 'title');
      if (id && subject) subjects.set(id, subject);
    }
  }
  return subjects;
}
