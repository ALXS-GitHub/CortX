/**
 * The conversation of the agent view, as a person reads it — the way the
 * Claude desktop app lays one out — built from the normalised transcript.
 *
 * - A **user turn** is what you wrote (a slash command shows as a command,
 *   Claude Code's own bookkeeping — system reminders, caveats, task
 *   notifications — does not show at all).
 * - An **assistant turn** is everything the agent did until you spoke again,
 *   whatever the number of API messages it took: its text, its thinking, and
 *   its tool calls folded into **steps** ("Read 3 files, ran a command"),
 *   each with its result attached.
 * - A few tools are not steps but content: the to-do list (`TodoWrite`), the
 *   plan (`ExitPlanMode`), a question asked (`AskUserQuestion`), a
 *   sub-agent's report (`SubagentHandback`).
 * - What another agent sent (a sub-agent's report, `<agent-message>`) is a
 *   **peer** turn, never a prompt of yours. In a sub-agent's own
 *   conversation, what the main agent gave it (its task, its later
 *   messages) is a **brief** turn.
 *
 * Pure functions, tested in `conversationModel.test.ts`. The steps' words come
 * from the `agent` messages (`m`, the current language by default).
 */
import type { AgentImage, AgentMessage, AgentPart } from '@/types';
import { browserLabel, isBrowserTool } from './browserSteps.ts';
import { msg, type Messages } from '../../../i18n/index.ts';

type AgentMessages = Messages['agent'];

export type ToolCallPart = Extract<AgentPart, { type: 'tool-call' }>;
export type ToolResultPart = Extract<AgentPart, { type: 'tool-result' }>;

export interface Step {
  call: ToolCallPart;
  result: ToolResultPart | null;
}

export interface Todo {
  content: string;
  status: 'pending' | 'in_progress' | 'completed';
  activeForm?: string;
}

export type Block =
  | { kind: 'text'; key: string; text: string }
  | { kind: 'thinking'; key: string; text: string }
  | { kind: 'steps'; key: string; steps: Step[] }
  | { kind: 'todos'; key: string; todos: Todo[] }
  | { kind: 'plan'; key: string; plan: string; result: ToolResultPart | null }
  | { kind: 'question'; key: string; questions: string[]; answer: string | null; pending: boolean }
  /** A sub-agent's report to the agent that started it. */
  | { kind: 'report'; key: string; text: string }
  /** A message sent to another Claude session (not to a sub-agent: that is a step). */
  | { kind: 'sent'; key: string; to: string; text: string }
  /**
   * Claude in Chrome: the browser's calls of the answer, with the words the
   * agent wrote between them (the Claude desktop app's "Used Claude in
   * Chrome" group). `startedAt` / `endedAt`: when its first call went, its
   * last result came.
   */
  | { kind: 'browser'; key: string; items: BrowserItem[]; startedAt: string; endedAt: string };

export type BrowserItem =
  | { kind: 'step'; key: string; step: Step }
  | { kind: 'text'; key: string; text: string }
  | { kind: 'thinking'; key: string; text: string };

export type Turn =
  | {
      kind: 'user';
      id: string;
      timestamp: string;
      text: string;
      /** Images with their data, drawn as thumbnails. */
      pictures: AgentImage[];
      /**
       * Pasted images' places: marker number (`[Image #3]`, kept in `text`)
       * to its index in `pictures`. A marker with no image is not kept.
       */
      placed?: Record<number, number>;
      /** Images known only as "an image" (too big, another provider). */
      images: number;
      command: { name: string; args: string } | null;
      /** Its transcript uuid: its file checkpoint, for a rewind of the code. */
      uuid?: string;
    }
  | { kind: 'notice'; id: string; timestamp: string; text: string }
  | {
      /** A `!` command you ran (Claude Code's bash mode), with what it printed. */
      kind: 'shell';
      id: string;
      timestamp: string;
      command: string;
      /** Null while it runs (or when the transcript lost it). */
      output: { stdout: string; stderr: string } | null;
      running: boolean;
      uuid?: string;
    }
  | { kind: 'assistant'; id: string; timestamp: string; blocks: Block[] }
  | {
      /** A message from another agent: a sub-agent's report, or a word it sent. */
      kind: 'peer';
      id: string;
      timestamp: string;
      /** The sending agent's id. */
      from: string;
      text: string;
      /** Its final report (hand-back), not a message on the way. */
      report: boolean;
    }
  | {
      /** A message from another Claude session, which the agent reads and answers. */
      kind: 'session';
      id: string;
      timestamp: string;
      /** Its address, as `SendMessage` takes it. */
      from: string;
      name: string | null;
      text: string;
    }
  | {
      /** In a sub-agent's conversation: what the main agent gave it. */
      kind: 'brief';
      id: string;
      timestamp: string;
      /** Its task (the first prompt), or a message sent later (`SendMessage`). */
      role: 'task' | 'message';
      text: string;
    };

/** Tools drawn as content of the answer, not as steps. */
const CONTENT_TOOLS = new Set(['TodoWrite', 'ExitPlanMode', 'AskUserQuestion', 'SubagentHandback']);

/** Another agent's message (`<agent-message from="…">…`), even inside a system reminder. */
const AGENT_MESSAGE_RE = /<agent-message from="([^"]*)">\n?([\s\S]*?)(?:<\/agent-message>|$)/;
const REPORT_FRAME = 'The report follows:';

/**
 * What another agent sent, without Claude Code's frame: a hand-back comes
 * as a warning ("the text below is the final report…"), then the report,
 * every line indented, maybe with a harness note.
 */
export function peerMessageOf(text: string): { from: string; text: string; report: boolean } | null {
  const m = AGENT_MESSAGE_RE.exec(text);
  if (!m) return null;
  let body = m[2];
  const at = body.indexOf(REPORT_FRAME);
  const report = at >= 0 || /^\s*\[Subagent hand-back\]/.test(body);
  if (at >= 0) {
    body = body
      .slice(at + REPORT_FRAME.length)
      .replace(/^[^\n]*\n/, '')
      .split('\n')
      .map((line) => line.replace(/^ {2}/, ''))
      .filter((line) => !/^\[harness: /.test(line))
      .join('\n');
  }
  return { from: m[1], text: body.trim(), report };
}

/**
 * Another Claude session's message (`<cross-session-message from="…"
 * from-name="…">`), with the line Claude Code puts before it and the advice
 * it puts after. From the start of the text only: a prompt of yours that
 * quotes one is still yours.
 */
const SESSION_MESSAGE_RE =
  /^\s*(?:<system-reminder[^>]*>\s*)?(?:[^\n<]* session sent a message[^\n<]*\n\s*)?<cross-session-message\b([^>]*)>\n?([\s\S]*)<\/cross-session-message>/;

export function sessionMessageOf(text: string): { from: string; name: string | null; text: string } | null {
  const m = SESSION_MESSAGE_RE.exec(text);
  if (!m) return null;
  const attr = (name: string) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(m[1])?.[1] ?? null;
  return { from: attr('from') ?? '', name: attr('from-name') || null, text: m[2].trim() };
}

/** Another agent's words, a sub-agent's or another session's: never a prompt of yours. */
export const isFromAnotherAgent = (text: string) => text.includes('<agent-message from=') || sessionMessageOf(text) !== null;

const HIDDEN_USER_TEXT = /^\s*<(system-reminder|local-command-caveat|task-notification|user-prompt-submit-hook|bash-notification)>/;
/**
 * What Claude Code writes in the user's place for the model, when it comes
 * without its meta mark: a skill's instructions (Claude Code's own test for
 * them), the note after an image is read, a deferred tool loaded, a hook's
 * result.
 */
const META_USER_TEXT =
  /^[\s\u0085\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]*(Base directory for this skill: |ARGUMENTS: |Skill arguments: |\[Image: original \d+x\d+|Tool loaded\.\s*$|Result of calling the \S+ tool)/;
const COMMAND_RE = /<command-name>\s*([^<]*?)\s*<\/command-name>/;
const COMMAND_ARGS_RE = /<command-args>([\s\S]*?)<\/command-args>/;
const STDOUT_RE = /^\s*<local-command-(stdout|stderr)>([\s\S]*?)<\/local-command-(stdout|stderr)>\s*$/;
const BASH_INPUT_RE = /^\s*<bash-input>([\s\S]*?)<\/bash-input>([\s\S]*)$/;
const BASH_STDOUT_RE = /<bash-stdout>([\s\S]*?)<\/bash-stdout>/;
const BASH_STDERR_RE = /<bash-stderr>([\s\S]*?)<\/bash-stderr>/;
const BASH_OUT_RE = /^\s*<bash-(stdout|stderr)>/;
const INTERRUPTED_RE = /^\s*\[Request interrupted by user(?: for tool use)?\]\s*$/;
/** The notice of a turn you stopped (shown in words of the current language, see `ConversationTurns`). */
export const INTERRUPTED_NOTICE = 'Interrupted';
const IMAGE_MARKER_RE = /\[Image #\d+\]/g;

function isToolResultOnly(m: AgentMessage): boolean {
  return m.parts.length > 0 && m.parts.every((p) => p.type === 'tool-result');
}

function todosOf(input: unknown): Todo[] {
  const list = input && typeof input === 'object' ? (input as { todos?: unknown }).todos : null;
  if (!Array.isArray(list)) return [];
  return list
    .filter((t): t is Record<string, unknown> => !!t && typeof t === 'object' && typeof (t as { content?: unknown }).content === 'string')
    .map((t) => ({
      content: String(t.content),
      status: t.status === 'completed' || t.status === 'in_progress' ? t.status : 'pending',
      activeForm: typeof t.activeForm === 'string' ? t.activeForm : undefined,
    }));
}

function questionsOf(input: unknown): string[] {
  const list = input && typeof input === 'object' ? (input as { questions?: unknown }).questions : null;
  if (!Array.isArray(list)) return [];
  return list.map((q) => (q && typeof q === 'object' ? (q as { question?: unknown }).question : null)).filter((q): q is string => typeof q === 'string');
}

/** The user's answer out of AskUserQuestion's result (`… "Question"="Answer" …`). */
export function answerOf(output: string): string {
  const pairs = [...output.matchAll(/"([^"]*)"\s*=\s*"([^"]*)"/g)].map((m) => m[2]);
  if (pairs.length > 0) return pairs.join(' · ');
  return output.replace(/^User has answered your questions?:\s*/i, '').split(/\.\s+You can now/i)[0].trim();
}

/** The agent view's own prompts, before Claude Code has them (see `streamJson.ts`). */
const LOCAL_PREFIX = 'local:';

function shellOutputOf(text: string): { stdout: string; stderr: string } | null {
  const stdout = BASH_STDOUT_RE.exec(text);
  const stderr = BASH_STDERR_RE.exec(text);
  if (!stdout && !stderr) return null;
  return { stdout: (stdout?.[1] ?? '').replace(/\s+$/, ''), stderr: (stderr?.[1] ?? '').replace(/\s+$/, '') };
}

/** What a user message shows, or null when it is bookkeeping. */
function userTurn(m: AgentMessage): Turn | null {
  // Another agent's message: never a prompt of yours.
  for (const p of m.parts) {
    if (p.type !== 'text') continue;
    const peer = peerMessageOf(p.text);
    if (peer) return { kind: 'peer', id: m.id, timestamp: m.timestamp, ...peer };
    const session = sessionMessageOf(p.text);
    if (session) return { kind: 'session', id: m.id, timestamp: m.timestamp, ...session };
  }
  const images = m.parts.filter((p) => p.type === 'attachment').length;
  const pictures: AgentImage[] = [];
  // An image right after a text ending with its marker (`[Image #2]`) was
  // pasted there: the marker stays in the text, tied to it, and the text
  // after the image goes on from it (one piece, cut only to hold the image).
  const placed: Record<number, number> = {};
  const kept: string[] = [];
  let joinNext = false;
  for (const p of m.parts) {
    if (p.type === 'image') {
      const marker = /\[Image #(\d+)\]\s*$/.exec(kept[kept.length - 1] ?? '');
      if (marker && !(Number(marker[1]) in placed)) {
        placed[Number(marker[1])] = pictures.length;
        joinNext = true;
      }
      pictures.push({ mediaType: p.mediaType, data: p.data });
      continue;
    }
    if (p.type !== 'text') continue;
    const t = p.text;
    if (HIDDEN_USER_TEXT.test(t) || META_USER_TEXT.test(t) || BASH_OUT_RE.test(t)) continue;
    if (INTERRUPTED_RE.test(t)) return { kind: 'notice', id: m.id, timestamp: m.timestamp, text: INTERRUPTED_NOTICE };
    const cmd = COMMAND_RE.exec(t);
    if (cmd) {
      const name = cmd[1].startsWith('/') ? cmd[1] : `/${cmd[1]}`;
      const args = (COMMAND_ARGS_RE.exec(t)?.[1] ?? '').trim();
      return { kind: 'user', id: m.id, timestamp: m.timestamp, text: '', pictures: [], images: 0, command: { name, args } };
    }
    const out = STDOUT_RE.exec(t);
    if (out) {
      const body = out[2].trim();
      if (!body) return null;
      return { kind: 'notice', id: m.id, timestamp: m.timestamp, text: body };
    }
    const bash = BASH_INPUT_RE.exec(t);
    if (bash) {
      return {
        kind: 'shell',
        id: m.id,
        timestamp: m.timestamp,
        command: bash[1].trim(),
        output: shellOutputOf(bash[2]),
        running: m.id.startsWith(LOCAL_PREFIX) && !BASH_OUT_RE.test(bash[2]),
        uuid: m.uuid,
      };
    }
    if (joinNext && kept.length > 0) kept[kept.length - 1] += t;
    else kept.push(t);
    joinNext = false;
  }
  // Markers with no image (typed by hand, or an image that could not be read) go.
  const text = kept
    .join('\n')
    .replace(IMAGE_MARKER_RE, (mark) => (Number(/\d+/.exec(mark)![0]) in placed ? mark : ''))
    .trim();
  if (!text && images === 0 && pictures.length === 0) return null;
  const turn: Turn = { kind: 'user', id: m.id, timestamp: m.timestamp, text, pictures, images, command: null, uuid: m.uuid };
  if (Object.keys(placed).length > 0) turn.placed = placed;
  return turn;
}

/** The sub-agents a conversation started, and the sessions that wrote to it: their titles, by id and by name. */
export interface AgentDirectory {
  /** An agent's title ("Audit the CLI"), from its id or its name. */
  titleOf: (agent: string) => string | null;
  /** An agent's id, from its id or its name (`SendMessage` takes either). */
  idOf: (agent: string) => string | null;
}

export function agentDirectoryOf(messages: readonly AgentMessage[]): AgentDirectory {
  const results = new Map<string, string>();
  for (const m of messages) for (const p of m.parts) if (p.type === 'tool-result') results.set(p.toolId, p.output);
  const titles = new Map<string, string>();
  const ids = new Map<string, string>();
  for (const m of messages) {
    for (const p of m.parts) {
      // An answer to another session goes to its address, not to its name.
      const session = p.type === 'text' && m.role === 'user' ? sessionMessageOf(p.text) : null;
      if (session?.name) titles.set(session.from, session.name);
      if (p.type !== 'tool-call' || (p.name !== 'Agent' && p.name !== 'Task')) continue;
      const id = /agentId:\s*([\w-]+)/.exec(results.get(p.toolId) ?? '')?.[1];
      const title = str(p.input, 'description') ?? str(p.input, 'name');
      const name = str(p.input, 'name');
      if (!id) continue;
      ids.set(id, id);
      if (name) ids.set(name, id);
      if (title) titles.set(id, title);
    }
  }
  const idOf = (agent: string) => ids.get(agent) ?? null;
  return { idOf, titleOf: (agent) => titles.get(idOf(agent) ?? agent) ?? null };
}

export interface BuildOptions {
  /**
   * A sub-agent's own conversation: its prompts are the main agent's (its
   * task, then its messages), and once it is over, its last words are its
   * report when it gave none by hand-back. `yours`: what you wrote to it
   * from its conversation, shown as yours (as is what its transcript says
   * a person wrote).
   */
  subagent?: { done: boolean; yours?: readonly string[] };
}

const squeezed = (text: string) => text.replace(/\s+/g, ' ').trim();

/** A message you wrote to a sub-agent from its conversation. */
export interface SentToSubagent {
  id: string;
  text: string;
  /** Epoch ms. */
  at: number;
}

/** Those its transcript does not have yet: it reads them at its next step. */
export function unreadBySubagent(sent: readonly SentToSubagent[], messages: readonly AgentMessage[]): SentToSubagent[] {
  if (sent.length === 0) return [];
  const read = messages.flatMap((m) =>
    m.role === 'user' ? [{ at: Date.parse(m.timestamp), text: squeezed(m.parts.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join(' ')) }] : []
  );
  return sent.filter((s) => {
    // Written since (its task may hold the same words), and each for one sent:
    // the same words twice are two messages.
    const i = read.findIndex((r) => r.at >= s.at - 5_000 && r.text.includes(squeezed(s.text)));
    if (i < 0) return true;
    read.splice(i, 1);
    return false;
  });
}

/** Build the turns of a conversation from its messages (chronological). */
export function buildTurns(messages: readonly AgentMessage[], options: BuildOptions = {}): Turn[] {
  const turns = buildAll(messages);
  if (!options.subagent) return turns;
  const human = new Set(messages.flatMap((m) => (m.origin === 'human' ? [m.id] : [])));
  const yours = new Set((options.subagent.yours ?? []).map(squeezed));
  let tasked = false;
  const out = turns.map((t): Turn => {
    if (t.kind !== 'user' || t.command || !t.text) return t;
    if (tasked && (human.has(t.id) || yours.has(squeezed(t.text)))) return t;
    const role = tasked ? 'message' : 'task';
    tasked = true;
    return { kind: 'brief', id: t.id, timestamp: t.timestamp, role, text: t.text };
  });
  const reported = out.some((t) => t.kind === 'assistant' && t.blocks.some((b) => b.kind === 'report'));
  const last = out[out.length - 1];
  if (options.subagent.done && !reported && last?.kind === 'assistant') {
    const i = last.blocks.map((b) => b.kind).lastIndexOf('text');
    if (i >= 0) {
      const b = last.blocks[i] as Extract<Block, { kind: 'text' }>;
      const blocks = [...last.blocks];
      blocks[i] = { kind: 'report', key: b.key, text: b.text };
      out[out.length - 1] = { ...last, blocks };
    }
  }
  return out;
}

function buildAll(messages: readonly AgentMessage[]): Turn[] {
  const results = new Map<string, ToolResultPart>();
  const resultAt = new Map<string, string>();
  for (const m of messages) {
    for (const p of m.parts) {
      if (p.type !== 'tool-result') continue;
      results.set(p.toolId, p);
      resultAt.set(p.toolId, m.timestamp);
    }
  }

  const turns: Turn[] = [];
  let current: Extract<Turn, { kind: 'assistant' }> | null = null;

  for (const m of messages) {
    if (m.isSidechain) continue;
    if (m.role === 'system') continue;
    if (m.role === 'user') {
      if (isToolResultOnly(m)) continue;
      // The output of a `!` command, written by the TUI as a message of its own.
      const prev = turns[turns.length - 1];
      if (prev?.kind === 'shell' && !prev.output) {
        const text = m.parts.map((p) => (p.type === 'text' ? p.text : '')).join('');
        if (BASH_OUT_RE.test(text)) {
          prev.output = shellOutputOf(text);
          continue;
        }
      }
      const turn = userTurn(m);
      if (!turn) continue;
      turns.push(turn);
      current = null;
      continue;
    }
    // Assistant: everything until the next user turn is one answer.
    if (!current) {
      current = { kind: 'assistant', id: m.id, timestamp: m.timestamp, blocks: [] };
      turns.push(current);
    }
    current.timestamp = m.timestamp;
    const blocks = current.blocks;
    for (let i = 0; i < m.parts.length; i++) {
      const p = m.parts[i];
      const key = `${m.id}:${i}`;
      const last = blocks[blocks.length - 1];
      if (p.type === 'text') {
        if (!p.text.trim()) continue;
        blocks.push({ kind: 'text', key, text: p.text });
      } else if (p.type === 'reasoning') {
        if (!p.text.trim()) continue;
        blocks.push({ kind: 'thinking', key, text: p.text });
      } else if (p.type === 'tool-call') {
        const result = results.get(p.toolId) ?? null;
        if (CONTENT_TOOLS.has(p.name)) {
          if (p.name === 'TodoWrite') {
            const todos = todosOf(p.input);
            if (todos.length > 0) blocks.push({ kind: 'todos', key, todos });
          } else if (p.name === 'SubagentHandback') {
            const text = str(p.input, 'message') ?? str(p.input, 'report') ?? '';
            if (text) blocks.push({ kind: 'report', key, text });
          } else if (p.name === 'ExitPlanMode') {
            const plan = (p.input as { plan?: unknown } | null)?.plan;
            blocks.push({ kind: 'plan', key, plan: typeof plan === 'string' ? plan : '', result });
          } else {
            blocks.push({
              kind: 'question',
              key,
              questions: questionsOf(p.input),
              answer: result && !result.isError ? answerOf(result.output) : null,
              pending: !result,
            });
          }
          continue;
        }
        const step = { call: p, result };
        if (p.name === 'SendMessage' && wentToSession(step)) {
          blocks.push({ kind: 'sent', key, to: messageTarget(p) ?? '', text: messageText(p) });
          continue;
        }
        if (isBrowserTool(p.name)) {
          // Claude in Chrome: with the browser calls before it in this
          // answer, and the words written between them.
          let at = blocks.length - 1;
          while (at >= 0 && (blocks[at].kind === 'text' || blocks[at].kind === 'thinking')) at--;
          const group = blocks[at];
          const ended = resultAt.get(p.toolId) ?? m.timestamp;
          if (group?.kind === 'browser') {
            for (const b of blocks.splice(at + 1)) {
              if (b.kind === 'text' || b.kind === 'thinking') group.items.push({ kind: b.kind, key: b.key, text: b.text });
            }
            group.items.push({ kind: 'step', key, step });
            group.endedAt = ended;
          } else {
            blocks.push({ kind: 'browser', key, items: [{ kind: 'step', key, step }], startedAt: m.timestamp, endedAt: ended });
          }
          continue;
        }
        if (last?.kind === 'steps') last.steps.push(step);
        else blocks.push({ kind: 'steps', key, steps: [step] });
      }
    }
  }
  // An answer with nothing to show (all its parts empty) is no answer.
  return turns.filter((t) => t.kind !== 'assistant' || t.blocks.length > 0);
}

// ---------------------------------------------------------------------------
// Steps, in words
// ---------------------------------------------------------------------------

function str(input: unknown, key: string): string | null {
  if (!input || typeof input !== 'object') return null;
  const v = (input as Record<string, unknown>)[key];
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

export function basename(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

function oneLine(s: string, max = 80): string {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export type StepCategory = 'read' | 'edit' | 'command' | 'search' | 'web' | 'agent' | 'message' | 'task' | 'other';

export interface StepLabel {
  category: StepCategory;
  /** "Read", "Edited", "Ran"… (done) / "Reading", "Editing", "Running"… (in progress). */
  verb: string;
  /** What it was done to, shown in mono when it is a path or a command. */
  target: string;
  mono: boolean;
}

/** One step in words: verb + target. */
/** Who a `SendMessage` call writes to (an agent's id or name). */
export function messageTarget(call: ToolCallPart): string | null {
  return str(call.input, 'to') ?? str(call.input, 'recipient');
}

/** An address a session's message came from (`uds:/tmp/….sock`), not a name. */
const ADDRESS_RE = /^[a-z][a-z0-9+.-]*:/i;

/**
 * Whom a message goes to, in words: the title of the sub-agent or session
 * when known, else its name without the reference that tells two apart
 * (`worker [3fa9c1]`). Null for a bare address.
 */
export function recipientName(to: string, nameOf?: (agent: string) => string | null): string | null {
  const known = nameOf?.(to);
  if (known) return known;
  return ADDRESS_RE.test(to) ? null : to.replace(/ \[[0-9a-f]+\]$/, '');
}

/** Did this `SendMessage` reach another Claude session? (Failed or under way, it stays a step.) */
function wentToSession({ call, result }: Step): boolean {
  if (!result || result.isError || /"success":\s*false/.test(result.output)) return false;
  return ADDRESS_RE.test(messageTarget(call) ?? '') || /\banother Claude session\b|\bCross-session\b/.test(result.output);
}

/** What a `SendMessage` call says. */
export function messageText(call: ToolCallPart): string {
  return str(call.input, 'message') ?? str(call.input, 'content') ?? '';
}

/** `nameOf`: an agent's title from its id or name, when known (`SendMessage`). */
export function stepLabel(call: ToolCallPart, done: boolean, nameOf?: (agent: string) => string | null, m: AgentMessages = msg().agent): StepLabel {
  const input = call.input;
  const w = m.steps;
  const v = ([past, present]: readonly [string, string]) => (done ? past : present);
  switch (call.name) {
    case 'Read':
      return { category: 'read', verb: v(w.read), target: basename(str(input, 'file_path') ?? ''), mono: true };
    case 'NotebookRead':
      return { category: 'read', verb: v(w.read), target: basename(str(input, 'notebook_path') ?? ''), mono: true };
    case 'Edit':
    case 'MultiEdit':
    case 'NotebookEdit':
      return { category: 'edit', verb: v(w.edited), target: basename(str(input, 'file_path') ?? str(input, 'notebook_path') ?? ''), mono: true };
    case 'Write':
      return { category: 'edit', verb: v(w.wrote), target: basename(str(input, 'file_path') ?? ''), mono: true };
    case 'Bash':
    case 'PowerShell':
      return {
        category: 'command',
        verb: v(w.ran),
        target: oneLine(str(input, 'description') ?? str(input, 'command') ?? ''),
        mono: !str(input, 'description'),
      };
    case 'BashOutput':
      return { category: 'command', verb: v(w.checked), target: w.backgroundCommand, mono: false };
    case 'KillShell':
    case 'KillBash':
      return { category: 'command', verb: v(w.stopped), target: w.backgroundCommand, mono: false };
    case 'Grep':
      return { category: 'search', verb: v(w.searchedFor), target: oneLine(str(input, 'pattern') ?? ''), mono: true };
    case 'Glob':
      return { category: 'search', verb: v(w.listed), target: oneLine(str(input, 'pattern') ?? ''), mono: true };
    case 'LS':
      return { category: 'search', verb: v(w.listed), target: basename(str(input, 'path') ?? ''), mono: true };
    case 'WebFetch':
      return { category: 'web', verb: v(w.fetched), target: hostOf(str(input, 'url') ?? ''), mono: false };
    case 'WebSearch':
      return { category: 'web', verb: v(w.searchedWeb), target: oneLine(str(input, 'query') ?? ''), mono: false };
    case 'Task':
    case 'Agent':
      return { category: 'agent', verb: v(w.ranAgent), target: oneLine(str(input, 'description') ?? str(input, 'prompt') ?? ''), mono: false };
    case 'SendMessage': {
      const to = messageTarget(call);
      const who = to ? (recipientName(to, nameOf) ?? m.turns.otherSession) : w.anAgent;
      const what = str(input, 'summary') ?? str(input, 'message') ?? str(input, 'content') ?? '';
      return { category: 'message', verb: v(w.messaged(who)), target: oneLine(what), mono: false };
    }
    case 'TaskCreate':
      return { category: 'task', verb: v(w.taskAdded), target: oneLine(str(input, 'subject') ?? ''), mono: false };
    case 'TaskUpdate': {
      const id = str(input, 'taskId') ?? str(input, 'task_id') ?? str(input, 'id') ?? '';
      const status = str(input, 'status');
      const target = oneLine(str(input, 'subject') ?? (id ? `#${id.replace(/^#/, '')}` : ''));
      if (status === 'completed') return { category: 'task', verb: v(w.taskCompleted), target, mono: false };
      if (status === 'in_progress') return { category: 'task', verb: v(w.taskStarted), target, mono: false };
      if (status === 'deleted') return { category: 'task', verb: v(w.taskRemoved), target, mono: false };
      return { category: 'task', verb: v(w.taskUpdated), target, mono: false };
    }
    case 'TaskList':
      return { category: 'task', verb: v(w.taskListChecked), target: '', mono: false };
    case 'TaskGet':
      return { category: 'task', verb: v(w.taskRead), target: `#${(str(input, 'taskId') ?? '').replace(/^#/, '')}`, mono: false };
    case 'TodoWrite':
      return { category: 'task', verb: v(w.todosUpdated), target: '', mono: false };
    case 'Skill':
      return { category: 'other', verb: v(w.skillUsed), target: str(input, 'skill') ?? str(input, 'command') ?? '', mono: true };
    default: {
      if (isBrowserTool(call.name)) {
        const l = browserLabel(call.name, input, done, m);
        return { category: 'web', verb: l.verb, target: l.target, mono: false };
      }
      if (call.name.startsWith('mcp__')) {
        const [, server = '', ...tool] = call.name.split('__');
        return { category: 'other', verb: v(w.used), target: `${tool.join('__') || call.name} · ${server}`, mono: false };
      }
      const summary = str(input, 'description') ?? str(input, 'file_path') ?? str(input, 'path') ?? str(input, 'query') ?? '';
      return { category: 'other', verb: call.name, target: oneLine(summary), mono: false };
    }
  }
}

/** Lines added / removed by an edit step, or null for other tools. */
export function editStats(call: ToolCallPart): { added: number; removed: number } | null {
  const lines = (s: string | null) => (s ? s.split('\n').length : 0);
  const input = call.input;
  switch (call.name) {
    case 'Edit':
      return { added: lines(str(input, 'new_string')), removed: lines(str(input, 'old_string')) };
    case 'MultiEdit': {
      const edits = input && typeof input === 'object' ? (input as { edits?: unknown }).edits : null;
      if (!Array.isArray(edits)) return null;
      let added = 0;
      let removed = 0;
      for (const e of edits) {
        added += lines(str(e, 'new_string'));
        removed += lines(str(e, 'old_string'));
      }
      return { added, removed };
    }
    case 'Write':
      return { added: lines(str(input, 'content')), removed: 0 };
    default:
      return null;
  }
}

/** "Read 3 files, edited 2 files, ran a command" — the folded header of a run of steps. */
export function stepsSummary(steps: readonly Step[], m: AgentMessages = msg().agent): string {
  const counts = new Map<StepCategory, number>();
  const distinct = new Map<StepCategory, Set<string>>();
  for (const s of steps) {
    const label = stepLabel(s.call, true, undefined, m);
    counts.set(label.category, (counts.get(label.category) ?? 0) + 1);
    if (!distinct.has(label.category)) distinct.set(label.category, new Set());
    distinct.get(label.category)!.add(label.target || s.call.toolId);
  }
  const phrases: string[] = [];
  for (const [category, count] of counts) {
    // Files count once however many times they were read / edited.
    const n = category === 'read' || category === 'edit' ? distinct.get(category)!.size : count;
    phrases.push(m.steps.summary[category](n));
  }
  const text = phrases.join(', ');
  return text.charAt(0).toUpperCase() + text.slice(1).replace(/, (\p{Lu})/gu, (_, c: string) => `, ${c.toLowerCase()}`);
}
