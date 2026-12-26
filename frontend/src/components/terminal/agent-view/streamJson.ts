/**
 * Claude Code's stream-json protocol, as the agent view speaks it (ticket
 * CORT-62) — the protocol the Agent SDK and the Claude desktop app use.
 *
 * CortX starts `claude -p --input-format stream-json --output-format
 * stream-json --verbose --include-partial-messages --permission-prompt-tool
 * stdio` for a pane in GUI mode (`src-tauri/src/agent_gui.rs`). Everything
 * the agent does arrives on its stdout, live, one JSON message per line:
 *
 * - `system` / `init`: the session (id, model, permission mode, tools…);
 * - `stream_event`: the answer as it is being written (text and thinking
 *   deltas, a tool call's input as it is typed);
 * - `assistant`: a finished content block (text, thinking, tool_use) —
 *   several of them for one API message, which are one message here;
 * - `user`: tool results (and the sub-agents' messages, with a
 *   `parent_tool_use_id`);
 * - `result`: the turn is over (duration, cost, error);
 * - `control_request` / `can_use_tool`: a tool wants your permission. The
 *   answer is a `control_response` on stdin.
 *
 * What goes to the agent are `user` messages and `control_request`s
 * (interrupt, set the permission mode…), built by the helpers at the end.
 *
 * This file is pure: `reduce` folds one message into the view's state, and
 * is tested in `streamJson.test.ts`. The state uses the transcript's own
 * shape (`AgentMessage`), so the conversation renderer draws a live session
 * and a resumed one's history the same way.
 */
import type { AgentImage, AgentMessage, AgentPart } from '@/types';
import type { McpApp } from './mcpApps.ts';
import { isFromAnotherAgent } from './conversationModel.ts';
import { msg } from '../../../i18n/index.ts';

type Json = Record<string, unknown>;

export interface PermissionRequest {
  requestId: string;
  toolName: string;
  input: unknown;
  toolUseId: string | null;
  /** Rules Claude Code proposes for "always allow" (sent back as `updatedPermissions`). */
  suggestions: unknown[];
  /** Why it asks, when it says (a path outside the workspace…). */
  reason: string | null;
  /** The agent's own wording of the request, when it gives one. */
  title: string | null;
  description: string | null;
  /** No "always allow" for this one. */
  suppressAlways: boolean;
  /** Asked by a sub-agent (its id), not the main conversation. */
  agentId?: string | null;
}

export interface TurnResult {
  isError: boolean;
  subtype: string;
  durationMs: number | null;
  costUsd: number | null;
  text: string | null;
}

/** A message being written (stream_event deltas), not finished yet. */
export interface StreamingMessage {
  messageId: string;
  /** Parts by content-block index. */
  blocks: Record<number, AgentPart>;
}

export interface GuiAgentState {
  /** MCP tools with their own interface (MCP Apps), by full tool name (`mcpApps.ts`). */
  mcpApps: Record<string, McpApp>;
  sessionId: string | null;
  model: string | null;
  permissionMode: string | null;
  slashCommands: string[];
  /** Those Claude Code runs only in its own terminal (its `init`: `terminal_slash_commands`). */
  terminalSlashCommands?: string[];
  /** This process's messages (a resumed session's history is kept apart). */
  messages: AgentMessage[];
  streaming: StreamingMessage | null;
  /** How many content blocks of each message id are already final. */
  finalBlocks: Record<string, number>;
  /** A turn is under way: sent, no `result` yet. */
  busy: boolean;
  permissions: PermissionRequest[];
  lastResult: TurnResult | null;
  /** What each running sub-agent (by its Task tool call) is doing now. */
  subagents: Record<string, string>;
  /** Output that is not protocol (stderr, a stray line), latest last. */
  logs: string[];
  /** Ids of our own control requests waiting for their response. */
  pendingControl: Record<string, string>;
  /** The last control request of ours the agent refused (a new object each time). */
  controlError: { subtype: string; message: string } | null;
  /** The `initialize` handshake was answered: prompts can go. */
  initialized: boolean;
  /** What the agent is busy with besides answering (`compacting`, `retrying`…). */
  activity: string | null;
  /** The models the agent offers (from `initialize`). */
  models: ModelOption[];
  /** Its slash commands with what they do (from `initialize`, `reload_plugins`). */
  commands: SlashCommandInfo[];
  /** Its sub-agents (from `initialize`). */
  agents: { name: string; description: string }[];
  /** The effort level (`get_settings`), null until asked. */
  effort: string | null;
  /** How full the context is (`get_context_usage`), null until asked. */
  context: ContextUsage | null;
  /**
   * Model, effort and context are last known ones (`statusMemory.ts`), not
   * the agent's: it has not started yet.
   */
  statusPreview: boolean;
  /**
   * Prompts sent while the agent works, that it has not read yet — shown in
   * gray under the conversation, as Claude Code shows them, until it reads
   * them: then they join the conversation where they were read.
   */
  queue: QueuedPrompt[];
  /** From `init`: where it runs, its version, its connectors (MCP servers)… */
  info: SessionInfo;
  /** Token usage of the last answer (main thread), for the context meter. */
  usage: Usage | null;
  /** The model's context window, from the last `result`'s `modelUsage`. */
  contextWindow: number | null;
  /** Cost Claude Code reports (`total_cost_usd` of the last result). */
  costUsd: number | null;
  /** Turns of this process (`num_turns` of the last result). */
  turns: number;
  /**
   * The work running beside the conversation (sub-agents, background
   * commands, workflows), from Claude Code's `task_*` events, by task id —
   * finished ones kept, with how they ended.
   */
  tasks: Record<string, BackgroundTask>;
  /** You asked to stop the turn: its end is no error. */
  interrupting: boolean;
  /** Claude Code's guess at your next prompt (`prompt_suggestion`, after a turn): the composer's placeholder. */
  suggestion: string | null;
  /** Your plan's usage limits (`get_usage`): the 5-hour and weekly windows. Null until asked, or without a plan. */
  limits: PlanLimits | null;
  /** Fast mode: what Claude Code reports (`on`, `off`, `cooldown`) and why it cannot serve, if it cannot. */
  fast: { state: string | null; reason: string | null; requested: boolean | null };
}

export type BackgroundTaskStatus = 'pending' | 'running' | 'completed' | 'failed' | 'stopped' | 'paused';

export interface BackgroundTask {
  id: string;
  /** `local_agent` (a sub-agent), `local_bash` (a command, a monitor), `local_workflow`, `mcp_task`, `remote_agent`… */
  type: string;
  description: string;
  /** A sub-agent's type (`Explore`, `general-purpose`, a custom agent). */
  subagentType: string | null;
  workflowName: string | null;
  /** What a sub-agent was asked. */
  prompt: string | null;
  /** The tool call that started it (an `Agent` or `Bash` call of the conversation). */
  toolUseId: string | null;
  /** The sub-agent that launched it (null: the main conversation). */
  parentTaskId: string | null;
  status: BackgroundTaskStatus;
  /** In the background (false: its tool call waits for it). */
  backgrounded: boolean;
  startedAt: number;
  endedAt: number | null;
  tokens: number | null;
  toolUses: number | null;
  /** The tool it used last. */
  lastTool: string | null;
  /** A one-line status (a sub-agent's progress summary, an MCP task's message) or, once ended, its summary. */
  summary: string | null;
  error: string | null;
  /** Housekeeping: not shown as activity. */
  ambient: boolean;
}

/** A task still working. */
export function taskActive(task: BackgroundTask): boolean {
  return task.status === 'running' || task.status === 'pending' || task.status === 'paused';
}

/** Ids of the tool calls whose task still runs (a background sub-agent whose call already returned). */
export function runningTaskTools(tasks: Record<string, BackgroundTask>): Set<string> {
  const ids = new Set<string>();
  for (const t of Object.values(tasks)) if (t.toolUseId && taskActive(t)) ids.add(t.toolUseId);
  return ids;
}

function newTask(id: string, now: number): BackgroundTask {
  return {
    id,
    type: 'local_agent',
    description: '',
    subagentType: null,
    workflowName: null,
    prompt: null,
    toolUseId: null,
    parentTaskId: null,
    status: 'running',
    backgrounded: false,
    startedAt: now,
    endedAt: null,
    tokens: null,
    toolUses: null,
    lastTool: null,
    summary: null,
    error: null,
    ambient: false,
  };
}

function usageOf(value: unknown): { tokens: number | null; toolUses: number | null } | null {
  const u = obj(value);
  if (!u) return null;
  return {
    tokens: typeof u.total_tokens === 'number' ? u.total_tokens : null,
    toolUses: typeof u.tool_uses === 'number' ? u.tool_uses : null,
  };
}

/** Claude Code's `task_started` / `task_progress` / `task_updated` / `task_notification` / `background_tasks_changed`. */
function reduceTaskEvent(state: GuiAgentState, subtype: string, message: Json, now: number): GuiAgentState | null {
  const put = (task: BackgroundTask) => ({ ...state, tasks: { ...state.tasks, [task.id]: task } });
  if (subtype === 'background_tasks_changed') {
    // The full set of live background tasks: the level signal. Anything it
    // names is running; what it no longer names has ended (its own
    // task_notification says how — this only clears a missed one).
    const live = Array.isArray(message.tasks) ? message.tasks.map((t) => obj(t)).filter((t): t is Json => !!t && !!str(t.task_id)) : [];
    const liveIds = new Set(live.map((t) => str(t.task_id)!));
    const tasks = { ...state.tasks };
    for (const t of live) {
      const id = str(t.task_id)!;
      const known = tasks[id] ?? newTask(id, now);
      tasks[id] = {
        ...known,
        type: str(t.task_type) ?? known.type,
        description: str(t.description) ?? known.description,
        subagentType: str(t.subagent_type) ?? known.subagentType,
        parentTaskId: str(t.parent_task_id) ?? known.parentTaskId,
        ambient: t.ambient === true,
        backgrounded: true,
        status: taskActive(known) ? known.status : 'running',
        endedAt: taskActive(known) ? known.endedAt : null,
      };
    }
    for (const [id, task] of Object.entries(tasks)) {
      if (task.backgrounded && taskActive(task) && !liveIds.has(id)) tasks[id] = { ...task, status: 'completed', endedAt: task.endedAt ?? now };
    }
    return { ...state, tasks };
  }
  const id = str(message.task_id);
  if (!id) return null;
  const known = state.tasks[id];
  if (subtype === 'task_started') {
    const task = known ?? newTask(id, now);
    return put({
      ...task,
      type: str(message.task_type) ?? task.type,
      description: str(message.description) ?? task.description,
      subagentType: str(message.subagent_type) ?? task.subagentType,
      workflowName: str(message.workflow_name) ?? task.workflowName,
      // A resumed sub-agent keeps the prompt an earlier run gave.
      prompt: str(message.prompt) ?? task.prompt,
      toolUseId: str(message.tool_use_id) ?? task.toolUseId,
      parentTaskId: str(message.parent_task_id) ?? task.parentTaskId,
      backgrounded: message.is_backgrounded === true,
      ambient: message.ambient === true || message.skip_transcript === true,
      status: 'running',
      startedAt: known && taskActive(known) ? known.startedAt : now,
      endedAt: null,
      error: null,
    });
  }
  if (subtype === 'task_progress') {
    const task = known ?? newTask(id, now);
    const usage = usageOf(message.usage);
    return put({
      ...task,
      description: str(message.description) ?? task.description,
      subagentType: str(message.subagent_type) ?? task.subagentType,
      toolUseId: str(message.tool_use_id) ?? task.toolUseId,
      tokens: usage?.tokens ?? task.tokens,
      toolUses: usage?.toolUses ?? task.toolUses,
      lastTool: str(message.last_tool_name) ?? task.lastTool,
      summary: str(message.summary) ?? task.summary,
    });
  }
  if (subtype === 'task_updated') {
    const patch = obj(message.patch);
    if (!patch) return state;
    const task = known ?? newTask(id, now);
    const status = str(patch.status);
    const next: BackgroundTask = {
      ...task,
      description: str(patch.description) ?? task.description,
      error: str(patch.error) ?? task.error,
      backgrounded: typeof patch.is_backgrounded === 'boolean' ? patch.is_backgrounded : task.backgrounded,
    };
    if (status) {
      next.status = status === 'killed' ? 'stopped' : (status as BackgroundTaskStatus);
      if (!taskActive(next)) next.endedAt = typeof patch.end_time === 'number' ? patch.end_time : (task.endedAt ?? now);
    }
    return put(next);
  }
  if (subtype === 'task_notification') {
    const task = known ?? newTask(id, now);
    const status = str(message.status);
    const usage = usageOf(message.usage);
    return put({
      ...task,
      toolUseId: str(message.tool_use_id) ?? task.toolUseId,
      status: status === 'failed' ? 'failed' : status === 'stopped' ? 'stopped' : 'completed',
      endedAt: task.endedAt ?? now,
      summary: str(message.summary) ?? task.summary,
      tokens: usage?.tokens ?? task.tokens,
      toolUses: usage?.toolUses ?? task.toolUses,
      ambient: task.ambient || message.ambient === true || message.skip_transcript === true,
    });
  }
  return null;
}

/** One window of a plan's usage limit: how much of it is used, when it starts again. */
export interface LimitWindow {
  /** Percentage used, 0–100. */
  utilization: number | null;
  /** ISO date when the window resets. */
  resetsAt: string | null;
}

export interface PlanLimits {
  /** `pro`, `max`, `team`… */
  plan: string | null;
  fiveHour: LimitWindow | null;
  sevenDay: LimitWindow | null;
  /** Weekly windows of their own (Opus, Sonnet, a model family). */
  models: (LimitWindow & { name: string })[];
}

function limitWindow(value: unknown): LimitWindow | null {
  const w = obj(value);
  if (!w) return null;
  const utilization = typeof w.utilization === 'number' ? Math.max(0, Math.min(100, w.utilization)) : null;
  const resetsAt = str(w.resets_at);
  return utilization === null && !resetsAt ? null : { utilization, resetsAt };
}

/** The plan limits out of a `get_usage` answer; null when none apply (an API key, a cloud provider). */
export function parsePlanLimits(response: unknown): PlanLimits | null {
  const r = obj(response);
  if (!r || r.rate_limits_available === false) return null;
  const limits = obj(r.rate_limits);
  if (!limits) return null;
  const models: (LimitWindow & { name: string })[] = [];
  for (const [key, name] of [
    ['seven_day_opus', 'Opus'],
    ['seven_day_sonnet', 'Sonnet'],
  ] as const) {
    const w = limitWindow(limits[key]);
    if (w) models.push({ ...w, name });
  }
  if (Array.isArray(limits.model_scoped)) {
    for (const m of limits.model_scoped) {
      const o = obj(m);
      const w = limitWindow(o);
      const name = str(o?.display_name);
      if (w && name && !models.some((x) => x.name === name)) models.push({ ...w, name });
    }
  }
  return { plan: str(r.subscription_type), fiveHour: limitWindow(limits.five_hour), sevenDay: limitWindow(limits.seven_day), models };
}

export interface ModelOption {
  value: string;
  displayName: string;
  description: string;
  /** Effort levels it supports (empty: none). */
  efforts: string[];
  /** The model id behind an alias (`opus` → `claude-opus-5-5`). */
  resolved?: string;
}

export interface SlashCommandInfo {
  name: string;
  description: string;
  argumentHint: string;
  builtin: boolean;
}

export interface ContextUsage {
  total: number;
  max: number;
  percentage: number;
  categories: { name: string; tokens: number; kind: string }[];
}

/** `initialize` / `reload_plugins`'s `commands`. */
export function parseCommands(v: unknown): SlashCommandInfo[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((c) => obj(c))
    .filter((c): c is Json => !!c && typeof c.name === 'string')
    .map((c) => ({
      name: c.name as string,
      description: str(c.description) ?? '',
      argumentHint: str(c.argumentHint) ?? '',
      builtin: c.builtin === true,
    }));
}

/** `initialize` / `list_models`'s `models`. */
export function parseModels(v: unknown): ModelOption[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((m) => obj(m))
    .filter((m): m is Json => !!m && typeof m.value === 'string')
    .map((m) => ({
      value: m.value as string,
      displayName: str(m.displayName) ?? (m.value as string),
      description: str(m.description) ?? '',
      efforts: Array.isArray(m.supportedEffortLevels) ? m.supportedEffortLevels.filter((e): e is string => typeof e === 'string') : [],
      resolved: str(m.resolvedModel) ?? undefined,
    }));
}

/** `get_context_usage`'s answer. */
export function parseContextUsage(v: unknown): ContextUsage | null {
  const b = obj(v);
  if (!b || typeof b.totalTokens !== 'number' || typeof b.maxTokens !== 'number') return null;
  const categories = Array.isArray(b.categories)
    ? b.categories
        .map((c) => obj(c))
        .filter((c): c is Json => !!c && typeof c.name === 'string' && typeof c.tokens === 'number')
        .map((c) => ({ name: c.name as string, tokens: c.tokens as number, kind: str(c.kind) ?? 'used' }))
    : [];
  const percentage = typeof b.percentage === 'number' ? b.percentage : Math.round((b.totalTokens / Math.max(1, b.maxTokens)) * 100);
  return { total: b.totalTokens, max: b.maxTokens, percentage, categories };
}

export interface McpServerInfo {
  name: string;
  status: string;
  error: string | null;
  transport: string | null;
  scope: string | null;
  source: string | null;
}

/** `mcp_status`'s answer. */
export function parseMcpStatus(v: unknown): McpServerInfo[] {
  const list = obj(v)?.mcpServers;
  if (!Array.isArray(list)) return [];
  return list
    .map((m) => obj(m))
    .filter((m): m is Json => !!m && typeof m.name === 'string')
    .map((m) => ({
      name: m.name as string,
      status: str(m.status) ?? 'unknown',
      error: str(m.error),
      transport: str(m.transport),
      scope: str(m.scope),
      source: str(m.source),
    }));
}

export interface QueuedPrompt {
  uuid: string;
  text: string;
  images: AgentImage[];
  /** What was sent, to send it again (Send now). */
  content: OutgoingContent[];
  /** What the conversation shows for it once read, when not just its text and images (a Remote Control message's files). */
  parts?: AgentPart[];
}

export interface Usage {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
}

export interface SessionInfo {
  cwd: string | null;
  version: string | null;
  outputStyle: string | null;
  mcpServers: { name: string; status: string }[];
  tools: number;
  skills: string[];
  plugins: string[];
  account: string | null;
}

export function initialState(): GuiAgentState {
  return {
    mcpApps: {},
    sessionId: null,
    model: null,
    permissionMode: null,
    slashCommands: [],
    messages: [],
    streaming: null,
    finalBlocks: {},
    busy: false,
    permissions: [],
    lastResult: null,
    subagents: {},
    tasks: {},
    suggestion: null,
    limits: null,
    interrupting: false,
    fast: { state: null, reason: null, requested: null },
    logs: [],
    pendingControl: {},
    controlError: null,
    initialized: false,
    activity: null,
    models: [],
    commands: [],
    agents: [],
    effort: null,
    context: null,
    statusPreview: false,
    queue: [],
    info: { cwd: null, version: null, outputStyle: null, mcpServers: [], tools: 0, skills: [], plugins: [], account: null },
    usage: null,
    contextWindow: null,
    costUsd: null,
    turns: 0,
  };
}

function strings(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

function obj(v: unknown): Json | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : null;
}
function str(v: unknown): string | null {
  return typeof v === 'string' ? v : null;
}

/** The text of a tool_result's content (a string, or text blocks). */
function resultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((b) => {
        const o = obj(b);
        if (!o) return '';
        if (o.type === 'text') return str(o.text) ?? '';
        if (o.type === 'image') return '[image]';
        return '';
      })
      .filter(Boolean)
      .join('\n');
  }
  return content == null ? '' : JSON.stringify(content);
}

/** A base64 image block (`{type: image, source: {type: base64, media_type, data}}`). */
function imageOf(block: Json): AgentImage | null {
  const source = obj(block.source);
  if (!source || source.type !== 'base64') return null;
  const data = str(source.data);
  if (!data) return null;
  return { mediaType: str(source.media_type) ?? 'image/png', data };
}

function imagesOf(content: unknown): AgentImage[] {
  if (!Array.isArray(content)) return [];
  return content
    .map((b) => obj(b))
    .filter((b): b is Json => !!b && b.type === 'image')
    .map(imageOf)
    .filter((i): i is AgentImage => !!i);
}

/** Content blocks of an API message, as parts. */
function partsOf(content: unknown, role: 'user' | 'assistant'): AgentPart[] {
  if (typeof content === 'string') return content.trim() ? [{ type: 'text', text: content }] : [];
  if (!Array.isArray(content)) return [];
  const parts: AgentPart[] = [];
  for (const b of content) {
    const o = obj(b);
    if (!o) continue;
    switch (o.type) {
      case 'text': {
        const t = str(o.text) ?? '';
        if (t.trim()) parts.push({ type: 'text', text: t });
        break;
      }
      case 'thinking': {
        const t = str(o.thinking) ?? '';
        if (t.trim()) parts.push({ type: 'reasoning', text: t });
        break;
      }
      case 'tool_use':
        parts.push({ type: 'tool-call', toolId: str(o.id) ?? '', name: str(o.name) ?? 'tool', input: o.input ?? null });
        break;
      case 'tool_result':
        parts.push({
          type: 'tool-result',
          toolId: str(o.tool_use_id) ?? '',
          output: resultText(o.content),
          isError: o.is_error === true,
          ...(imagesOf(o.content).length > 0 ? { images: imagesOf(o.content) } : {}),
        });
        break;
      case 'image': {
        if (role !== 'user') break;
        const image = imageOf(o);
        parts.push(image ? { type: 'image', ...image } : { type: 'attachment', description: 'image' });
        break;
      }
    }
  }
  return parts;
}

const LOG_LIMIT = 200;

function withLog(state: GuiAgentState, line: string): GuiAgentState {
  const logs = [...state.logs, line];
  return { ...state, logs: logs.length > LOG_LIMIT ? logs.slice(-LOG_LIMIT) : logs };
}

/** A line the agent wrote that is not JSON (or on stderr). */
export function reduceText(state: GuiAgentState, text: string): GuiAgentState {
  return withLog(state, text);
}

/** A short description of what a sub-agent's message is doing, for its Task row. */
function subagentActivity(parts: AgentPart[]): string | null {
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    if (p.type === 'tool-call') {
      const input = obj(p.input);
      const target = str(input?.description) ?? str(input?.file_path) ?? str(input?.pattern) ?? str(input?.command) ?? '';
      return target ? `${p.name} · ${target.split(/[\\/]/).pop()}` : p.name;
    }
    if (p.type === 'text' && p.text.trim()) return p.text.trim().split('\n')[0].slice(0, 80);
  }
  return null;
}

/** The queued prompts the agent has read: they join the conversation, in the order they were sent. */
export function consumeQueued(state: GuiAgentState, uuids: readonly string[], now: number = Date.now()): GuiAgentState {
  if (state.queue.length === 0 || uuids.length === 0) return state;
  const read = state.queue.filter((q) => uuids.includes(q.uuid));
  if (read.length === 0) return state;
  const messages = [...state.messages];
  for (const q of read) {
    const parts: AgentPart[] = q.parts ? [...q.parts] : [];
    if (!q.parts) {
      if (q.text.trim()) parts.push({ type: 'text', text: q.text });
      for (const image of q.images) parts.push({ type: 'image', ...image });
    }
    messages.push({ id: `${LOCAL_PROMPT}${q.uuid}`, role: 'user', timestamp: new Date(now).toISOString(), parts, isSidechain: false, uuid: q.uuid });
  }
  return { ...state, messages, queue: state.queue.filter((q) => !uuids.includes(q.uuid)) };
}

/** Fold one stdout message into the state. */
/** Fast mode as a frame reports it (`fast_mode_state`, `fast_mode_disabled_reason`). */
function fastOf(message: Json, known: GuiAgentState['fast']): GuiAgentState['fast'] {
  const state = str(message.fast_mode_state);
  if (!state) return known;
  return { ...known, state, reason: str(message.fast_mode_disabled_reason) };
}

/** History Claude Code replays when it resumes a session: a local command and its output, shown from the transcript already. */
const REPLAYED_COMMAND = /^\s*<(command-name|command-message|command-args|local-command-stdout|local-command-stderr|local-command-caveat)>/;

/**
 * A notice Claude Code itself puts in the user's place, the whole message one
 * tag (`<task-notification>…</task-notification>` when a background agent or
 * command ends, `<system-reminder>`, a scheduled task's or a webhook's
 * message): echoed back like a prompt, but nobody's message to show.
 */
const REPLAYED_NOTICE = /^\s*<([a-z][a-z0-9]*(?:[-_][a-z0-9]+)*)(?:\s[^>]*)?>[\s\S]*<\/\1>\s*$/;

/**
 * The files a Remote Control client attached to its message
 * (`file_attachments`), as parts: an image the message does not carry itself
 * (as an image block, or named in its text) shows as an attached image.
 */
function remoteAttachments(message: Json, parts: AgentPart[]): AgentPart[] {
  const files = Array.isArray(message.file_attachments) ? message.file_attachments : [];
  if (files.length === 0 || parts.some((p) => p.type === 'image')) return [];
  const text = parts.map((p) => (p.type === 'text' ? p.text : '')).join('\n');
  const out: AgentPart[] = [];
  for (const f of files) {
    const file = obj(f);
    const name = str(file?.file_name);
    if (!file || !name || text.includes(name)) continue;
    const image = file.is_image === true || /\.(png|jpe?g|gif|webp|bmp|heic|svg)$/i.test(name);
    out.push(image ? { type: 'attachment', description: name } : { type: 'text', text: `📎 ${name}` });
  }
  return out;
}

/** An API message's content, to be sent again (Send now on a queued message the agent view did not send). */
function outgoingOf(content: unknown): OutgoingContent[] {
  if (typeof content === 'string') return content.trim() ? [{ type: 'text', text: content }] : [];
  if (!Array.isArray(content)) return [];
  return content.filter((b): b is OutgoingContent => {
    const o = obj(b);
    return !!o && (o.type === 'text' || o.type === 'image');
  });
}

export function reduce(state: GuiAgentState, message: Json, now: number = Date.now()): GuiAgentState {
  // A frame of the turn that answers a queued prompt: the agent read it.
  const answering = str(message.user_message_uuid);
  if (answering && state.queue.some((q) => q.uuid === answering)) state = consumeQueued(state, [answering], now);
  const type = str(message.type);
  const parent = str(message.parent_tool_use_id);

  switch (type) {
    case 'system': {
      const subtype = str(message.subtype);
      if (subtype === 'init') {
        return {
          ...state,
          fast: fastOf(message, state.fast),
          sessionId: str(message.session_id) ?? state.sessionId,
          model: str(message.model) ?? state.model,
          permissionMode: str(message.permissionMode) ?? state.permissionMode,
          slashCommands: Array.isArray(message.slash_commands)
            ? message.slash_commands.filter((c): c is string => typeof c === 'string')
            : state.slashCommands,
          terminalSlashCommands: Array.isArray(message.terminal_slash_commands)
            ? strings(message.terminal_slash_commands)
            : state.terminalSlashCommands,
          info: {
            ...state.info,
            cwd: str(message.cwd) ?? state.info.cwd,
            version: str(message.claude_code_version) ?? state.info.version,
            outputStyle: str(message.output_style) ?? state.info.outputStyle,
            mcpServers: Array.isArray(message.mcp_servers)
              ? message.mcp_servers
                  .map((m) => obj(m))
                  .filter((m): m is Json => !!m && typeof m.name === 'string')
                  .map((m) => ({ name: m.name as string, status: str(m.status) ?? 'unknown' }))
              : state.info.mcpServers,
            tools: Array.isArray(message.tools) ? message.tools.length : state.info.tools,
            skills: Array.isArray(message.skills) ? strings(message.skills) : state.info.skills,
            plugins: Array.isArray(message.plugins)
              ? message.plugins.map((p) => str(obj(p)?.name)).filter((n): n is string => !!n)
              : state.info.plugins,
          },
        };
      }
      if (subtype === 'compact_boundary') {
        return { ...state, activity: null, messages: [...state.messages, systemNote(`compact:${now}`, msg().agent.stream.compacted, now)] };
      }
      if (subtype === 'status') {
        const status = str(message.status);
        return {
          ...state,
          activity: status === 'compacting' ? msg().agent.stream.compacting : null,
          permissionMode: str(message.permissionMode) ?? state.permissionMode,
        };
      }
      if (subtype === 'session_state_changed') {
        // `idle` ends everything. `running` / `requires_action` start no
        // turn: Claude Code stays `running` while background work goes on
        // after the `result`, and says it again once a background
        // sub-agent's prompt is answered — the turn itself is long over.
        if (str(message.state) === 'idle') return { ...state, busy: false, streaming: null, permissions: [] };
        return state;
      }
      if (subtype === 'api_retry') {
        const attempt = typeof message.attempt === 'number' ? message.attempt : null;
        const max = typeof message.max_retries === 'number' ? message.max_retries : null;
        return { ...state, activity: msg().agent.stream.retrying(attempt, max) };
      }
      if (subtype && (subtype.startsWith('task_') || subtype === 'background_tasks_changed')) {
        return reduceTaskEvent(state, subtype, message, now) ?? state;
      }
      if (subtype === 'local_command_output') {
        const content = str(message.content);
        return content ? { ...state, messages: [...state.messages, systemNote(str(message.uuid) ?? `out:${now}`, content, now)] } : state;
      }
      return state;
    }

    case 'prompt_suggestion': {
      // After a turn's result: what you might ask next. Only while nothing
      // new started (a prompt sent since makes it stale).
      const text = str(message.suggestion)?.trim();
      return text && !state.busy ? { ...state, suggestion: text } : state;
    }

    case 'command_lifecycle': {
      // The fate of a queued prompt: read (started / completed), or dropped.
      const id = str(message.command_uuid);
      const fate = str(message.state);
      if (!id || !state.queue.some((q) => q.uuid === id)) return state;
      if (fate === 'started' || fate === 'completed') return consumeQueued(state, [id], now);
      if (fate === 'cancelled' || fate === 'discarded' || fate === 'refused') return { ...state, queue: state.queue.filter((q) => q.uuid !== id) };
      return state;
    }

    case 'stream_event': {
      if (parent) return state; // a sub-agent's deltas: its Task row says enough
      const event = obj(message.event);
      if (!event) return state;
      return reduceStreamEvent(state, event);
    }

    case 'assistant': {
      const msg = obj(message.message);
      if (!msg) return state;
      const parts = partsOf(msg.content, 'assistant');
      if (parent) {
        const activity = subagentActivity(parts);
        return activity ? { ...state, subagents: { ...state.subagents, [parent]: activity } } : state;
      }
      const id = str(msg.id) ?? str(message.uuid) ?? `assistant-${now}`;
      const finalCount = (state.finalBlocks[id] ?? 0) + (Array.isArray(msg.content) ? msg.content.length : 1);
      const messages = [...state.messages];
      const last = messages[messages.length - 1];
      // The uuid of the latest line of the message: where a rewind stops.
      const lineUuid = str(message.uuid) ?? undefined;
      if (last && last.role === 'assistant' && last.id === id) {
        messages[messages.length - 1] = {
          ...last,
          parts: [...last.parts, ...parts],
          timestamp: new Date(now).toISOString(),
          uuid: lineUuid ?? last.uuid,
        };
      } else {
        messages.push({ id, role: 'assistant', timestamp: new Date(now).toISOString(), parts, isSidechain: false, uuid: lineUuid });
      }
      const usage = obj(msg.usage) as Usage | null;
      return {
        ...state,
        sessionId: str(message.session_id) ?? state.sessionId,
        messages,
        finalBlocks: { ...state.finalBlocks, [id]: finalCount },
        busy: true,
        usage: usage ?? state.usage,
        model: str(msg.model) ?? state.model,
      };
    }

    case 'user': {
      const msg = obj(message.message);
      if (!msg) return state;
      // Claude Code's own messages in the user's place (`isSynthetic`): a
      // skill's instructions, a task's notice, a compaction summary — for
      // the model, not you; the transcript keeps them as meta. Only their
      // tool results and images matter here. (Shown as a prompt, a skill's whole text
      // filled a bubble, and took the uuid of the prompt under way.)
      const synthetic = message.isSynthetic === true;
      // Their images stay (one Claude Code attached, an `@image.png` you named).
      // Another agent's message (a sub-agent's report, another session's
      // word) stays too: the conversation shows it as such, never as a
      // prompt of yours.
      let parts = partsOf(msg.content, 'user').filter(
        (p) => !synthetic || p.type === 'tool-result' || p.type === 'image' || (p.type === 'text' && isFromAnotherAgent(p.text))
      );
      // An MCP tool's structured result rides beside its text
      // (`tool_use_result.structuredContent`): kept for its MCP App.
      const structured = obj(message.tool_use_result)?.structuredContent;
      if (structured !== undefined && parts.filter((p) => p.type === 'tool-result').length === 1) {
        parts = parts.map((p) => (p.type === 'tool-result' ? { ...p, structured } : p));
      }
      if (parent) return state;
      if (parts.length === 0) return state;
      // A tool result ends the sub-agent it belonged to.
      let subagents = state.subagents;
      for (const p of parts) {
        if (p.type === 'tool-result' && subagents[p.toolId]) {
          subagents = { ...subagents };
          delete subagents[p.toolId];
        }
      }
      const uuid = str(message.uuid) ?? undefined;
      // One of our prompts, echoed back (`--replay-user-messages`) with the
      // uuid Claude Code gave it: the prompt is already shown — it only gets
      // its uuid (its checkpoint id, for a rewind).
      // (Claude Code's own messages are never an echo of a prompt of yours.)
      const isPrompt =
        !synthetic && !parts.some((p) => p.type === 'tool-result' || (p.type === 'text' && isFromAnotherAgent(p.text)));
      // A queued prompt echoed back: it stays in the queue until read.
      if (isPrompt && uuid && state.queue.some((q) => q.uuid === uuid)) return state;
      // A prompt of ours echoed back with the uuid we gave it.
      if (isPrompt && uuid && state.messages.some((m) => m.uuid === uuid)) return state;
      if (isPrompt) {
        const pending = [...state.messages].reverse().find((m) => m.role === 'user' && m.id.startsWith(LOCAL_PROMPT) && !m.uuid);
        if (pending) {
          return { ...state, messages: state.messages.map((m) => (m === pending ? { ...m, uuid } : m)) };
        }
        // A replayed prompt that is none of ours: a message someone sent from
        // elsewhere — a Remote Control client (the phone, claude.ai) — which
        // Claude Code reports as it reports ours. It is shown as yours, with
        // the files it came with; a resumed session's replayed local commands
        // (already shown from its transcript) and Claude Code's own notices
        // are left out.
        if (message.isReplay === true) {
          if (parts.every((p) => p.type === 'text' && (REPLAYED_COMMAND.test(p.text) || REPLAYED_NOTICE.test(p.text)))) return state;
          parts = [...parts, ...remoteAttachments(message, parts)];
          // Read while a turn runs: it waits in the queue, as one of ours would.
          if (state.busy && uuid) {
            const text = parts.map((p) => (p.type === 'text' ? p.text : '')).filter(Boolean).join('\n');
            const images = parts.flatMap((p) => (p.type === 'image' ? [{ mediaType: p.mediaType, data: p.data }] : []));
            return withQueuedPrompt(state, { uuid, text, images, content: outgoingOf(msg.content), parts });
          }
        }
      }
      const id = uuid ?? `user-${now}-${state.messages.length}`;
      return {
        ...state,
        subagents,
        messages: [...state.messages, { id, role: 'user', timestamp: new Date(now).toISOString(), parts, isSidechain: false, uuid }],
      };
    }

    case 'result': {
      // The prompts this turn read, queued ones included.
      if (Array.isArray(message.user_message_uuids)) {
        state = consumeQueued(state, message.user_message_uuids.filter((u): u is string => typeof u === 'string'), now);
      }
      // The answer to a `!` command added to the conversation (no model
      // turn): nothing about the agent's own turns changes.
      const read = Array.isArray(message.user_message_uuids) ? message.user_message_uuids : [];
      if (read.length > 0 && read.every((u) => typeof u === 'string' && isShellMessage(state.messages.find((m) => m.uuid === u)))) {
        return state;
      }
      // Stopped by you: Claude Code ends the turn with `error_during_execution`,
      // which is no error to show — the conversation says "Interrupted".
      const interrupted = state.interrupting && message.subtype === 'error_during_execution';
      const result: TurnResult = {
        isError: message.is_error === true && !interrupted,
        subtype: interrupted ? 'interrupted' : (str(message.subtype) ?? 'success'),
        durationMs: typeof message.duration_ms === 'number' ? message.duration_ms : null,
        costUsd: typeof message.total_cost_usd === 'number' ? message.total_cost_usd : null,
        text: str(message.result),
      };
      return {
        ...state,
        sessionId: str(message.session_id) ?? state.sessionId,
        busy: false,
        streaming: null,
        // A background sub-agent outlives the turn, and still waits for its answer.
        permissions: state.permissions.filter((p) => p.agentId),
        subagents: {},
        activity: null,
        lastResult: result,
        interrupting: false,
        fast: fastOf(message, state.fast),
        costUsd: typeof message.total_cost_usd === 'number' ? message.total_cost_usd : state.costUsd,
        turns: typeof message.num_turns === 'number' ? message.num_turns : state.turns,
        contextWindow: contextWindowOf(message.modelUsage) ?? state.contextWindow,
      };
    }

    case 'control_request': {
      const requestId = str(message.request_id);
      const request = obj(message.request);
      if (!requestId || !request) return state;
      if (request.subtype === 'can_use_tool') {
        const perm: PermissionRequest = {
          requestId,
          toolName: str(request.tool_name) ?? 'tool',
          input: request.input ?? null,
          toolUseId: str(request.tool_use_id),
          suggestions: Array.isArray(request.permission_suggestions) ? request.permission_suggestions : [],
          reason: str(request.decision_reason) ?? str(request.blocked_path),
          title: str(request.title),
          description: str(request.description),
          suppressAlways: request.suppress_always_allow_rule === true,
          agentId: str(request.agent_id),
        };
        return { ...state, permissions: [...state.permissions.filter((p) => p.requestId !== requestId), perm] };
      }
      return state;
    }

    case 'control_cancel_request': {
      const requestId = str(message.request_id);
      return requestId ? { ...state, permissions: state.permissions.filter((p) => p.requestId !== requestId) } : state;
    }

    case 'control_response': {
      const response = obj(message.response);
      const requestId = str(response?.request_id);
      if (!requestId || !(requestId in state.pendingControl)) return state;
      const pendingControl = { ...state.pendingControl };
      const subtype = pendingControl[requestId];
      delete pendingControl[requestId];
      let next: GuiAgentState = { ...state, pendingControl };
      const body = obj(response?.response);
      if (response?.subtype === 'error') {
        const message = str(response.error) ?? msg().agent.stream.unknownError;
        next = { ...withLog(next, `Control request ${subtype} failed: ${message}`), controlError: { subtype, message } };
        return next;
      }
      if (subtype === 'set_permission_mode') {
        const mode = str(body?.mode);
        if (mode) next = { ...next, permissionMode: mode };
      }
      if (subtype === 'initialize') {
        next = { ...next, initialized: true };
        const commands = parseCommands(body?.commands);
        if (commands.length > 0) next = { ...next, commands, slashCommands: commands.map((c) => c.name) };
        if (body && Array.isArray(body.agents)) {
          const agents = body.agents
            .map((a) => obj(a))
            .filter((a): a is Json => !!a && typeof a.name === 'string')
            .map((a) => ({ name: a.name as string, description: str(a.description) ?? '' }));
          next = { ...next, agents };
        }
        const mode = str(body?.current_permission_mode);
        if (mode) next = { ...next, permissionMode: mode };
        const account = obj(body?.account);
        if (account) next = { ...next, info: { ...next.info, account: str(account.email) ?? str(account.subscriptionType) } };
        const models = parseModels(body?.models);
        if (models.length > 0) next = { ...next, models };
      }
      return next;
    }

    default:
      return state;
  }
}

/** The largest context window of the models a result reports. */
function contextWindowOf(modelUsage: unknown): number | null {
  const all = obj(modelUsage);
  if (!all) return null;
  let best: number | null = null;
  for (const v of Object.values(all)) {
    const w = obj(v)?.contextWindow;
    if (typeof w === 'number' && (best === null || w > best)) best = w;
  }
  return best;
}

function systemNote(id: string, text: string, now: number): AgentMessage {
  return { id, role: 'system', timestamp: new Date(now).toISOString(), parts: [{ type: 'text', text }], isSidechain: false };
}

function reduceStreamEvent(state: GuiAgentState, event: Json): GuiAgentState {
  switch (event.type) {
    case 'message_start': {
      const id = str(obj(event.message)?.id) ?? `stream-${Object.keys(state.finalBlocks).length}`;
      return { ...state, busy: true, streaming: { messageId: id, blocks: {} } };
    }
    case 'content_block_start': {
      if (!state.streaming || typeof event.index !== 'number') return state;
      const block = obj(event.content_block);
      let part: AgentPart | null = null;
      if (block?.type === 'text') part = { type: 'text', text: str(block.text) ?? '' };
      else if (block?.type === 'thinking') part = { type: 'reasoning', text: str(block.thinking) ?? '' };
      else if (block?.type === 'tool_use') part = { type: 'tool-call', toolId: str(block.id) ?? '', name: str(block.name) ?? 'tool', input: null };
      if (!part) return state;
      return { ...state, streaming: { ...state.streaming, blocks: { ...state.streaming.blocks, [event.index]: part } } };
    }
    case 'content_block_delta': {
      if (!state.streaming || typeof event.index !== 'number') return state;
      const delta = obj(event.delta);
      const current = state.streaming.blocks[event.index];
      if (!delta || !current) return state;
      let next: AgentPart = current;
      if (delta.type === 'text_delta' && current.type === 'text') next = { ...current, text: current.text + (str(delta.text) ?? '') };
      else if (delta.type === 'thinking_delta' && current.type === 'reasoning')
        next = { ...current, text: current.text + (str(delta.thinking) ?? '') };
      else return state;
      return { ...state, streaming: { ...state.streaming, blocks: { ...state.streaming.blocks, [event.index]: next } } };
    }
    case 'message_stop':
      return { ...state, streaming: null };
    default:
      return state;
  }
}

/**
 * The messages to draw: the finished ones, then what is being written —
 * minus the blocks of it that already arrived finished (Claude Code sends
 * each block whole as soon as it is done, before the message ends).
 */
export function visibleMessages(state: GuiAgentState): AgentMessage[] {
  const s = state.streaming;
  if (!s) return state.messages;
  const done = state.finalBlocks[s.messageId] ?? 0;
  const live = Object.entries(s.blocks)
    .map(([i, p]) => [Number(i), p] as const)
    .filter(([i]) => i >= done)
    .sort((a, b) => a[0] - b[0])
    .map(([, p]) => p)
    .filter((p) => p.type !== 'text' || p.text.length > 0);
  if (live.length === 0) return state.messages;
  const messages = [...state.messages];
  const last = messages[messages.length - 1];
  if (last && last.role === 'assistant' && last.id === s.messageId) {
    messages[messages.length - 1] = { ...last, parts: [...last.parts, ...live] };
  } else {
    messages.push({ id: s.messageId, role: 'assistant', timestamp: new Date().toISOString(), parts: live, isSidechain: false });
  }
  return messages;
}

// ---------------------------------------------------------------------------
// What goes to the agent
// ---------------------------------------------------------------------------

let requestSeq = 0;
export function newRequestId(): string {
  requestSeq += 1;
  return `cortx-${Date.now().toString(36)}-${requestSeq}`;
}

export type OutgoingContent = { type: 'text'; text: string } | { type: 'image'; source: { type: 'base64'; media_type: string; data: string } };

/** A prompt of yours. */
/**
 * A prompt of yours. `uuid` matches it with what the agent says about it
 * (its echo, the queue, its checkpoint); `priority`: `next` (the default)
 * is read as soon as the running tools finish, `now` makes room for it at
 * once (Send now), `later` waits for the turn to end. Typed by a person:
 * `origin: human`, which `now` needs to move work to the background rather
 * than interrupt.
 */
export function userMessage(
  content: OutgoingContent[],
  sessionId: string | null,
  options: { uuid?: string; priority?: 'now' | 'next' | 'later'; shouldQuery?: boolean } = {}
): Json {
  return {
    type: 'user',
    message: { role: 'user', content },
    parent_tool_use_id: null,
    session_id: sessionId ?? '',
    origin: { kind: 'human' },
    ...(options.uuid ? { uuid: options.uuid } : {}),
    ...(options.priority ? { priority: options.priority } : {}),
    ...(options.shouldQuery === false ? { shouldQuery: false } : {}),
  };
}

/** A prompt sent while the agent works: shown as queued until read. */
export function withQueuedPrompt(state: GuiAgentState, prompt: QueuedPrompt): GuiAgentState {
  return { ...state, suggestion: null, queue: [...state.queue, prompt] };
}

/** One of our control requests (`interrupt`, `initialize`, `set_permission_mode`…). */
export function controlRequest(requestId: string, request: Json): Json {
  return { type: 'control_request', request_id: requestId, request };
}

/** Allow a tool call (with what it was asked with, or an edited input — AskUserQuestion's answers). */
export function allowResponse(
  req: PermissionRequest,
  options: { updatedInput?: unknown; always?: boolean; updatedPermissions?: unknown[] } = {}
): Json {
  const response: Json = { behavior: 'allow', updatedInput: options.updatedInput ?? req.input ?? {} };
  const updates = [
    ...(options.always && !req.suppressAlways ? req.suggestions : []),
    ...(options.updatedPermissions ?? []),
  ];
  if (updates.length > 0) response.updatedPermissions = updates;
  if (req.toolUseId) response.toolUseID = req.toolUseId;
  return { type: 'control_response', response: { subtype: 'success', request_id: req.requestId, response } };
}

/** Refuse a tool call; `interrupt` also stops the turn. */
export function denyResponse(req: PermissionRequest, message: string, interrupt = false): Json {
  const response: Json = { behavior: 'deny', message };
  if (interrupt) response.interrupt = true;
  if (req.toolUseId) response.toolUseID = req.toolUseId;
  return { type: 'control_response', response: { subtype: 'success', request_id: req.requestId, response } };
}

/**
 * AskUserQuestion's answer: the questions as asked, and for each question
 * its answer (an option's label, labels for a multi-select, or free text).
 */
export function questionAnswers(req: PermissionRequest, answers: Record<string, string | string[]>): unknown {
  const input = obj(req.input) ?? {};
  return { ...input, answers };
}

/** "Approve the plan, and accept the edits that follow" — the setMode update of ExitPlanMode. */
export function setModeUpdate(mode: string): Json {
  return { type: 'setMode', mode, destination: 'session' };
}

/** Our own prompt, shown at once (the agent does not echo it back). */
/** Id prefix of a prompt of ours, shown before the agent echoes it back. */
export const LOCAL_PROMPT = 'local:';

export function withUserPrompt(
  state: GuiAgentState,
  text: string,
  images: AgentImage[],
  now: number = Date.now(),
  uuid?: string,
  /** The message's parts in their order (each pasted image after its marker), when known. */
  ordered?: AgentPart[]
): GuiAgentState {
  const parts: AgentPart[] = ordered?.length ? [...ordered] : [];
  if (!ordered?.length) {
    if (text.trim()) parts.push({ type: 'text', text });
    for (const image of images) parts.push({ type: 'image', ...image });
  }
  const message: AgentMessage = {
    id: `${LOCAL_PROMPT}${uuid ?? `${now}-${state.messages.length}`}`,
    role: 'user',
    timestamp: new Date(now).toISOString(),
    parts,
    isSidechain: false,
    uuid,
  };
  return { ...state, busy: true, lastResult: null, suggestion: null, messages: [...state.messages, message] };
}

/** The text of a `!` command in the conversation, as Claude Code's own bash mode writes it. */
export function shellMessageText(command: string, output?: { stdout: string; stderr: string }): string {
  const input = `<bash-input>${command}</bash-input>`;
  if (!output) return input;
  return `${input}\n<bash-stdout>${output.stdout}</bash-stdout><bash-stderr>${output.stderr}</bash-stderr>`;
}

function isShellMessage(m: AgentMessage | undefined): boolean {
  return !!m && m.role === 'user' && m.parts.some((p) => p.type === 'text' && /^\s*<bash-input>/.test(p.text));
}

/**
 * A `!` command run from the composer, shown at once (running) — it is not
 * a prompt: the agent does not start working on it.
 */
export function withShellCommand(state: GuiAgentState, uuid: string, command: string, now: number = Date.now()): GuiAgentState {
  const message: AgentMessage = {
    id: `${LOCAL_PROMPT}${uuid}`,
    role: 'user',
    timestamp: new Date(now).toISOString(),
    parts: [{ type: 'text', text: shellMessageText(command) }],
    isSidechain: false,
    uuid,
  };
  return { ...state, messages: [...state.messages, message] };
}

/** A `!` command's message, its output added (or what made it fail). */
export function withShellOutput(state: GuiAgentState, uuid: string, text: string): GuiAgentState {
  return {
    ...state,
    messages: state.messages.map((m) => (m.uuid === uuid ? { ...m, parts: [{ type: 'text', text }] } : m)),
  };
}

/** You stopped the turn (Esc, the Stop button). */
export function withInterrupt(state: GuiAgentState): GuiAgentState {
  return state.busy ? { ...state, interrupting: true } : state;
}

/**
 * The prompt a stop came right after: sent, nothing answered yet (no text,
 * no tool call, nothing streaming) — a prompt to take back, as Claude Code's
 * terminal puts it back in its input. Null otherwise, or when it carries
 * images (the composer could not get them back) or prompts wait in the queue.
 */
export function unansweredPrompt(state: GuiAgentState): AgentMessage | null {
  if (!state.busy || state.queue.length > 0) return null;
  if (state.streaming && Object.values(state.streaming.blocks).some((b) => b.type !== 'text' || b.text.trim())) return null;
  for (let i = state.messages.length - 1; i >= 0; i--) {
    const m = state.messages[i];
    if (m.role === 'assistant' && m.parts.length > 0) return null;
    if (m.role !== 'user') continue;
    if (!m.id.startsWith(LOCAL_PROMPT)) return null;
    if (m.parts.some((p) => p.type !== 'text') || isShellMessage(m)) return null;
    return m;
  }
  return null;
}

/** Remember a control request of ours, to read its response. */
export function withPendingControl(state: GuiAgentState, requestId: string, subtype: string): GuiAgentState {
  return { ...state, pendingControl: { ...state.pendingControl, [requestId]: subtype } };
}
