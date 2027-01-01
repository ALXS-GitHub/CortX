/**
 * The agents of the panes in GUI mode (ticket CORT-62): one Claude Code
 * process per pane, started by CortX in stream-json mode
 * (`src-tauri/src/agent_gui.rs`), and what it said so far (`streamJson.ts`).
 *
 * The process is started on demand — when the pane is switched to GUI mode,
 * or at the first prompt of a pane restored in GUI mode — and resumes the
 * pane's session (`LeafNode.agentSession`) when it has one. A resumed
 * session's past is read once from its transcript, to be shown above what
 * the process says live; nothing follows the file.
 */
import { create } from 'zustand';
import { readFile } from '@tauri-apps/plugin-fs';
import { toast } from 'sonner';
import {
  agentGuiRunning,
  agentGuiSend,
  agentGuiShell,
  agentGuiStart,
  agentClaudeCli,
  agentGuiStop,
  getAgentTranscript,
  onAgentGuiEvent,
  type AgentGuiEventPayload,
} from '@/lib/tauri';
import { useAppStore } from '@/stores/appStore';
import { msg } from '@/i18n';
import { useTerminalLayoutStore } from '@/stores/terminalLayoutStore';
import { collectLeaves } from '@/lib/terminalLayout';
import type { AgentImage, AgentMessage, AgentPart } from '@/types';
import { rewindPlan, type RewindMode } from './rewind';
import { setComposerText } from './turnActions';
import {
  parseCommands,
  parseContextUsage,
  parseMcpStatus,
  parsePlanLimits,
  type McpServerInfo,
  allowResponse,
  controlRequest,
  denyResponse,
  initialState,
  visibleMessages,
  newRequestId,
  reduce,
  reduceText,
  userMessage,
  shellMessageText,
  unansweredPrompt,
  withInterrupt,
  withPendingControl,
  withShellCommand,
  withShellOutput,
  withUserPrompt,
  type GuiAgentState,
  withQueuedPrompt,
  type OutgoingContent,
  type PermissionRequest,
} from './streamJson';
import { knownModels, rememberModels } from './modelCache';
import { previewStatus, rememberStatus } from './statusMemory';
import { mcpAppsOf } from './mcpApps';
import { useImageRefresh } from './agentImageStore';

export type PaneAgentStatus = 'idle' | 'starting' | 'running' | 'exited';

export interface PaneAgent {
  key: string;
  status: PaneAgentStatus;
  generation: number | null;
  cwd: string;
  /** The session to resume at the next start (known from the leaf, then from `init`). */
  resumeId: string | null;
  /** A resumed session's past, read once from its transcript. */
  history: AgentMessage[];
  historyState: 'none' | 'loading' | 'loaded' | 'failed';
  state: GuiAgentState;
  exitCode: number | null;
  /** Why it could not start / stopped, for the view. */
  error: string | null;
  /** When the current turn started (epoch ms), for the live timer. */
  turnStartedAt: number | null;
  /** When this window started the process (epoch ms), for the close prompt; null when unknown. */
  startedAt: number | null;
  /**
   * At the next start only: resume the session up to this message, in a new
   * session branching off there (a rewind, an edited prompt — `rewind.ts`).
   */
  resumeAt: string | null;
  /** Start as a copy of the session (a side chat): its own conversation from there. */
  fork?: boolean;
  /** Run as one of Claude Code's agents (`--agent`): an agent you start beside the conversation. */
  agent?: string | null;
  /**
   * Claude in Chrome for this conversation (`/chrome`): on, off, or null —
   * Claude Code's own choice (`/chrome` › Enabled by default in its terminal).
   */
  chrome?: boolean | null;
  /** Its agent runs with Claude in Chrome (as started). */
  chromeActive?: boolean;
  /** More folders Claude may work in (`/add-dir`), for this pane's agent. */
  addDirs?: string[];
  /** Remote Control (`/rc`) while it is on: where to reach the session. Ends with the process. */
  remoteControl?: RemoteControlInfo | null;
}

/** What Claude Code answers when Remote Control is turned on. */
export interface RemoteControlInfo {
  /** The session on claude.ai/code (and the Claude app). */
  sessionUrl: string;
  /** The link that attaches another device to this environment, when given. */
  connectUrl: string | null;
}

interface AgentGuiStore {
  panes: Record<string, PaneAgent>;
  patch: (key: string, fn: (p: PaneAgent) => PaneAgent) => void;
}

export const useAgentGuiStore = create<AgentGuiStore>()((set) => ({
  panes: {},
  patch: (key, fn) =>
    set((s) => {
      const p = s.panes[key];
      return p ? { panes: { ...s.panes, [key]: fn(p) } } : s;
    }),
}));

function guiCommand(): string {
  return (useAppStore.getState().settings?.terminal?.agentGuiCommand ?? 'claude').trim() || 'claude';
}

/** The permission mode a new agent starts in; null = the command's own. */
function guiPermissionMode(): string | null {
  return useAppStore.getState().settings?.terminal?.agentGuiPermissionMode ?? null;
}

// ---------------------------------------------------------------------------
// Events from the processes
// ---------------------------------------------------------------------------

let listening = false;

function ensureListening() {
  if (listening) return;
  listening = true;
  void onAgentGuiEvent(onEvent).catch(() => {
    listening = false;
  });
  // A pane closed, or no longer in GUI mode: its agent goes with it.
  useTerminalLayoutStore.subscribe((s) => {
    const panes = useAgentGuiStore.getState().panes;
    const keys = Object.keys(panes);
    if (keys.length === 0) return;
    const gui = new Set<string>();
    for (const tab of s.doc.window.tabs) for (const leaf of collectLeaves(tab.layout)) if (leaf.view === 'agent') gui.add(leaf.terminalId);
    for (const key of keys) {
      // A side chat, an agent of yours beside it: as long as its pane.
      if (gui.has(key.split(SIDE_SUFFIX)[0])) continue;
      if (panes[key].status === 'running' || panes[key].status === 'starting') void agentGuiStop(key).catch(() => {});
      forgetPaneAgent(key);
    }
  });
}

/**
 * Why the process stopped, for the view. One that never spoke stream-json
 * was not Claude Code at all: the GUI command ran something else (`cc` is
 * the system's C compiler outside a shell that has the alias, and Claude's
 * flags made clang complain about missing files).
 */
function exitError(p: PaneAgent, exitCode: number | null): string | null {
  const tail = p.state.logs.slice(-3).join('\n');
  const spoke = p.state.initialized || p.state.sessionId !== null || p.state.messages.length > 0;
  if (!spoke && exitCode !== 0) {
    const command = guiCommand();
    return msg().agent.store.notClaude(command, exitCode) + (tail ? `\n\n${tail}` : '');
  }
  if (exitCode && exitCode !== 0) return tail || msg().agent.store.exited(exitCode);
  return p.error;
}

/** Our control requests waiting for their answer, by request id (`sendControl`). */
const controlWaiters = new Map<string, (response: Record<string, unknown>) => void>();

function onEvent(payload: AgentGuiEventPayload) {
  const store = useAgentGuiStore.getState();
  const pane = store.panes[payload.key];
  if (!pane || pane.generation !== payload.generation) return;
  const incoming = payload.message as { type?: unknown; response?: { request_id?: unknown } } | undefined;
  if (incoming?.type === 'control_response' && typeof incoming.response?.request_id === 'string') {
    const waiter = controlWaiters.get(incoming.response.request_id);
    if (waiter) {
      controlWaiters.delete(incoming.response.request_id);
      waiter(incoming.response as Record<string, unknown>);
    }
  }
  if (payload.exited) {
    store.patch(payload.key, (p) => ({
      ...p,
      status: 'exited',
      generation: null,
      exitCode: payload.exitCode ?? null,
      turnStartedAt: null,
      remoteControl: null,
      state: { ...p.state, busy: false, streaming: null, permissions: [] },
      error: exitError(p, payload.exitCode ?? null),
    }));
    return;
  }
  if (payload.text !== undefined) {
    store.patch(payload.key, (p) => ({ ...p, state: reduceText(p.state, payload.text!) }));
    return;
  }
  if (!payload.message) return;
  const before = pane.state;
  const next = reduce(before, payload.message);
  // A turn ended: the context grew, the model may have changed (/model).
  if ((payload.message as { type?: unknown }).type === 'result') {
    window.setTimeout(() => void refreshPaneStatus(payload.key), 0);
    // It may have written over an image the conversation shows.
    useImageRefresh.getState().bump();
  }
  // A control request the agent refused (a permission mode it cannot take…).
  // (A message to a sub-agent: its own composer says so, with a way round.)
  if (next.controlError && next.controlError !== before.controlError && next.controlError.subtype !== 'send_task_message') {
    toast.error(msg().agent.store.refusedChange, { description: next.controlError.message });
  }
  store.patch(payload.key, (p) => ({
    ...p,
    status: 'running',
    state: next,
    resumeId: next.sessionId ?? p.resumeId,
    turnStartedAt: next.busy ? p.turnStartedAt ?? Date.now() : null,
  }));
  // The session is known: the pane remembers it (restore, switch to TUI).
  if (next.sessionId && next.sessionId !== before.sessionId) {
    if (!payload.key.includes(SIDE_SUFFIX)) useTerminalLayoutStore.getState().setLeafView(payload.key, 'agent', next.sessionId);
  }
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

/** The key of a pane's side chat. */
export const SIDE_SUFFIX = '::side';

export function sideChatKey(paneKey: string): string {
  return `${paneKey}${SIDE_SUFFIX}`;
}

/**
 * A side chat of a pane, as the Claude desktop app has them: a copy of the
 * conversation so far (`--fork-session`), where a question asked stays out
 * of the main one. `fresh` starts it again from the conversation as it is.
 */
export async function openSideChat(paneKey: string, fresh = false): Promise<string> {
  const key = sideChatKey(paneKey);
  const main = useAgentGuiStore.getState().panes[paneKey];
  const session = main?.state.sessionId ?? main?.resumeId ?? null;
  const existing = useAgentGuiStore.getState().panes[key];
  if (existing && fresh) {
    await stopPaneAgent(key);
    forgetPaneAgent(key);
  }
  if (!useAgentGuiStore.getState().panes[key]) {
    ensurePaneAgent(key, main?.cwd ?? '', null);
    // Its past is the main conversation's, shown there: here, only what is asked here.
    useAgentGuiStore.getState().patch(key, (p) => ({ ...p, resumeId: session, fork: !!session, historyState: 'loaded' }));
  }
  return key;
}

/** An agent of yours beside a pane (`ownAgents.ts`), in the pane's folder; started by its first message. */
export function openOwnAgent(paneKey: string, key: string) {
  const store = useAgentGuiStore.getState();
  if (store.panes[key]) return;
  const main = store.panes[paneKey];
  ensurePaneAgent(key, main?.state.info.cwd || main?.cwd || '', null);
  store.patch(key, (p) => ({ ...p, historyState: 'loaded', addDirs: main?.addDirs }));
}

/** What an agent of yours starts from (a session to copy, or a blank page) and as which agent; before it starts. */
export function setOwnAgentStart(key: string, start: { from?: string | null; agent?: string | null }) {
  useAgentGuiStore.getState().patch(key, (p) => ({
    ...p,
    ...(start.from !== undefined ? { resumeId: start.from, fork: !!start.from } : {}),
    ...(start.agent !== undefined ? { agent: start.agent } : {}),
  }));
}

/** Its tab closed: the agent stops (its session stays on disk, for `/resume`). */
export async function closeOwnAgent(key: string) {
  await stopPaneAgent(key);
  forgetPaneAgent(key);
}

/**
 * The folder of the pane's own shell, as last known (`shell:<id>` panes):
 * for a GUI pane opened before its shell said where it was.
 */
function shellFolder(key: string): string {
  const app = useAppStore.getState();
  const live = app.terminalStates.get(key)?.cwd;
  if (live) return live;
  return key.startsWith('shell:') ? (app.shellRuntimes.get(key.slice('shell:'.length))?.cwd ?? '') : '';
}

/** Where a pane's agent works: its own folder, else its shell's, else the home folder. */
async function paneFolder(key: string): Promise<string> {
  const pane = useAgentGuiStore.getState().panes[key];
  const known = pane?.cwd || shellFolder(key);
  if (known) return known;
  try {
    const { homeDir } = await import('@tauri-apps/api/path');
    return await homeDir();
  } catch {
    return '';
  }
}

/** The pane's entry, created when first seen. Loads a resumed session's past once. */
export function ensurePaneAgent(key: string, cwd: string, sessionId: string | null) {
  ensureListening();
  const store = useAgentGuiStore.getState();
  // Created before its folder was known (a new tab's shell had not said it
  // yet): it takes the folder now, while its agent is not running — or it
  // would start in CortX's own folder, and /resume would find nothing "here".
  const existing = store.panes[key];
  if (existing && !existing.cwd && cwd && existing.status !== 'running' && existing.status !== 'starting') {
    store.patch(key, (p) => ({ ...p, cwd }));
  }
  if (!store.panes[key]) {
    useAgentGuiStore.setState((s) => ({
      panes: {
        ...s.panes,
        [key]: {
          key,
          status: 'idle',
          generation: null,
          cwd,
          resumeId: sessionId,
          history: [],
          historyState: 'none',
          // The models of the last session, until this one says its own:
          // the picker works before the agent has started.
          state: { ...initialState(), models: knownModels() },
          exitCode: null,
          error: null,
          turnStartedAt: null,
          startedAt: null,
          resumeAt: null,
        },
      },
    }));
    // Back after a reload of the window: the process may still be up.
    void agentGuiRunning(key)
      .then((generation) => {
        if (generation !== null) useAgentGuiStore.getState().patch(key, (p) => ({ ...p, generation, status: 'running' }));
      })
      .catch(() => {});
  }
  const pane = useAgentGuiStore.getState().panes[key];
  if (sessionId && pane.historyState === 'none' && pane.state.messages.length === 0) {
    useAgentGuiStore.getState().patch(key, (p) => ({ ...p, historyState: 'loading' }));
    getAgentTranscript(sessionId, { end: null, limit: 400 })
      .then((page) =>
        useAgentGuiStore.getState().patch(key, (p) => {
          const loaded = { ...p, history: page.messages, historyState: 'loaded' as const };
          // Until its agent starts (at the first prompt), the status bar
          // shows the session's last known model, effort and context.
          if (p.status === 'running' || p.state.model || p.state.context) return loaded;
          const preview = previewStatus(sessionId, page);
          if (!preview.model && !preview.context && !preview.effort) return loaded;
          return { ...loaded, state: { ...p.state, ...preview, statusPreview: true } };
        })
      )
      .catch(() => useAgentGuiStore.getState().patch(key, (p) => ({ ...p, historyState: 'failed' })));
  }
}

/** The orchestrator's pane: its agent gets its tools and instructions (`src-tauri/src/orchestrator.rs`). */
function isOrchestratorPane(key: string): boolean {
  return useTerminalLayoutStore
    .getState()
    .doc.window.tabs.some((t) => collectLeaves(t.layout).some((l) => l.terminalId === key && l.role === 'orchestrator'));
}

/** Start (or restart) the pane's agent, resuming its session if it has one. */
export async function startPaneAgent(key: string): Promise<boolean> {
  const pane = useAgentGuiStore.getState().panes[key];
  if (!pane) return false;
  if (pane.status === 'running' || pane.status === 'starting') return true;
  const store = useAgentGuiStore.getState();
  store.patch(key, (p) => ({ ...p, status: 'starting', error: null, exitCode: null }));
  // Never in CortX's own folder: the shell's, else home.
  const cwd = await paneFolder(key);
  if (cwd && cwd !== pane.cwd) store.patch(key, (p) => ({ ...p, cwd }));
  try {
    const started = await agentGuiStart(
      key,
      cwd,
      guiCommand(),
      pane.resumeId,
      guiPermissionMode(),
      pane.resumeAt,
      useAppStore.getState().settings?.terminal?.agentGuiTaskList ?? true,
      !!pane.fork,
      pane.chrome ?? null,
      pane.addDirs ?? [],
      pane.agent ?? null,
      isOrchestratorPane(key)
    );
    const generation = started.generation;
    // Forked once: a restart resumes the copy itself (its id comes with `init`).
    store.patch(key, (p) => ({ ...p, resumeAt: null, fork: false }));
    // The mode it starts in: the agent itself only says at the first prompt.
    store.patch(key, (p) => ({
      ...p,
      generation,
      status: 'running',
      startedAt: Date.now(),
      chromeActive: !!started.chrome,
      // A new process: its background tasks start from none (the level
      // signal is per process).
      state: { ...p.state, permissionMode: started.permissionMode ?? 'default', tasks: {} },
    }));
    // The SDK's handshake: the agent answers with its commands, models…
    const id = newRequestId();
    store.patch(key, (p) => ({ ...p, state: withPendingControl(p.state, id, 'initialize') }));
    await agentGuiSend(key, controlRequest(id, {
        subtype: 'initialize',
        hooks: null,
        // The view has a Stop per background task (as the Claude desktop
        // app): Esc stops the turn, not the sub-agents working beside it.
        perTaskStopAffordance: true,
        // A guess at your next prompt after each turn, shown in the composer
        // (Settings > Agents: "Suggest the next prompt").
        promptSuggestions: useAppStore.getState().settings?.terminal?.agentGuiPromptSuggestions ?? true,
      }));
    // As the SDK does: the first prompt waits for the handshake's answer.
    await waitFor(key, (p) => p.state.initialized || p.status === 'exited', INIT_TIMEOUT_MS);
    const after = useAgentGuiStore.getState().panes[key];
    const running = after?.status === 'running';
    if (after?.state.initialized) rememberModels(after.state.models);
    if (running) void refreshPaneStatus(key);
    // Which MCP tools bring their own interface (MCP Apps).
    if (running) void loadPaneMcp(key).catch(() => {});
    // Claude in Chrome: what `/chrome` › Reconnect did by hand at each start —
    // driven by a program, Claude Code does not reach the extension by itself.
    if (running && started.chrome) void reconnectPaneMcp(key, 'claude-in-chrome').catch(() => {});
    return running;
  } catch (error) {
    store.patch(key, (p) => ({ ...p, status: 'exited', generation: null, error: String(error) }));
    return false;
  }
}

const INIT_TIMEOUT_MS = 30_000;

/** Resolves once the pane's entry satisfies `ok`, or after `timeoutMs`. */
function waitFor(key: string, ok: (p: PaneAgent) => boolean, timeoutMs: number): Promise<void> {
  const check = () => {
    const p = useAgentGuiStore.getState().panes[key];
    return !p || ok(p);
  };
  if (check()) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      unsubscribe();
      window.clearTimeout(timer);
      resolve();
    };
    const unsubscribe = useAgentGuiStore.subscribe(() => {
      if (check()) done();
    });
    const timer = window.setTimeout(done, timeoutMs);
  });
}

const IMAGE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
};

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(binary);
}

export interface PromptInput {
  text: string;
  /** Images sent after the text (dropped or picked files). */
  images: string[];
  files: string[];
  /**
   * Images pasted into the text, by the number of their marker
   * (`[Image #1]` → its path): sent where the marker stands, as Claude
   * Code's terminal places them.
   */
  placed?: Record<number, string>;
}

const MARKER_RE = /\[Image #(\d+)\]/g;

/** An image file as a content block (and its data, to show it), or null when it cannot be read. */
async function imageBlock(path: string): Promise<{ block: OutgoingContent; shown: AgentImage } | null> {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  const mediaType = IMAGE_TYPES[ext];
  if (!mediaType) return null;
  try {
    const data = toBase64(await readFile(path));
    return { block: { type: 'image', source: { type: 'base64', media_type: mediaType, data } }, shown: { mediaType, data } };
  } catch {
    return null;
  }
}

/** Send a prompt (starting the agent first when it is not running). */
/** The folder `/resume` lists for a pane: where its agent says it runs, else the pane's or its shell's. */
export function paneResumeFolder(key: string): string {
  const pane = useAgentGuiStore.getState().panes[key];
  return pane?.state.info.cwd || pane?.cwd || shellFolder(key);
}

export async function sendPanePrompt(key: string, input: PromptInput, options: { now?: boolean } = {}): Promise<boolean> {
  const pane = useAgentGuiStore.getState().panes[key];
  if (!pane) return false;
  if (pane.status !== 'running' && !(await startPaneAgent(key))) return false;

  const after: OutgoingContent[] = [];
  const unreadable: string[] = [];
  const shown: AgentImage[] = [];
  const afterShown: AgentImage[] = [];
  for (const path of input.images) {
    const image = await imageBlock(path);
    if (image) {
      after.push(image.block);
      shown.push(image.shown);
      afterShown.push(image.shown);
    } else unreadable.push(path);
  }
  // Files (and images that could not be read here) as paths: the agent reads them.
  const paths = [...input.files, ...unreadable].map((p) => (/\s/.test(p) ? `"${p}"` : p));
  const body = [input.text.trim(), paths.join(' ')].filter(Boolean).join('\n\n');

  // The text, cut at each pasted image's marker: text up to it (marker
  // included, for Claude to refer to), the image, and on.
  const content: OutgoingContent[] = [];
  // The same, as the conversation shows it at once: each image after its
  // marker, so the bubble can show it in its place.
  const echo: AgentPart[] = [];
  let last = 0;
  for (const m of body.matchAll(MARKER_RE)) {
    const path = input.placed?.[Number(m[1])];
    if (!path) continue; // typed by hand: plain text
    const end = m.index + m[0].length;
    const image = await imageBlock(path);
    const text = body.slice(last, end) + (image ? '' : ` (${/\s/.test(path) ? `"${path}"` : path})`);
    if (text.trim()) {
      content.push({ type: 'text', text });
      echo.push({ type: 'text', text });
    }
    if (image) {
      content.push(image.block);
      shown.push(image.shown);
      echo.push({ type: 'image', ...image.shown });
    }
    last = end;
  }
  const rest = body.slice(last);
  if (rest.trim()) {
    content.push({ type: 'text', text: rest });
    echo.push({ type: 'text', text: rest });
  }
  content.push(...after);
  for (const p of afterShown) echo.push({ type: 'image', ...p });
  if (content.length === 0) return false;

  const store = useAgentGuiStore.getState();
  const uuid = crypto.randomUUID();
  const shownText = input.text.trim() || paths.join(' ');
  // While the agent works, the prompt waits in its queue (Claude Code reads
  // it as soon as the running tools finish) — shown as queued until then.
  // "Send now" makes room for it at once instead.
  const queued = !!useAgentGuiStore.getState().panes[key]?.state.busy && !options.now;
  store.patch(key, (p) => ({
    ...p,
    state: queued
      ? withQueuedPrompt(p.state, { uuid, text: shownText, images: shown, content })
      : withUserPrompt(p.state, shownText, shown, Date.now(), uuid, echo),
    turnStartedAt: p.turnStartedAt ?? Date.now(),
  }));
  try {
    const sessionId = useAgentGuiStore.getState().panes[key]?.state.sessionId ?? null;
    await agentGuiSend(key, userMessage(content, sessionId, { uuid, priority: options.now ? 'now' : undefined }));
    return true;
  } catch (error) {
    toast.error(msg().agent.store.promptNotSent, { description: String(error) });
    return false;
  }
}

/**
 * Run a `!` command (Claude Code's bash mode, as the Claude desktop app has
 * it): in the session's folder, then into the conversation — the command and
 * its output, as Claude Code's own `!` writes them, without a turn
 * (`shouldQuery: false`). Claude reads them with your next prompt.
 */
export async function runPaneShell(key: string, command: string): Promise<boolean> {
  const line = command.trim();
  const pane = useAgentGuiStore.getState().panes[key];
  if (!pane || !line) return false;
  if (pane.status !== 'running' && !(await startPaneAgent(key))) return false;
  const uuid = crypto.randomUUID();
  const store = useAgentGuiStore.getState();
  store.patch(key, (p) => ({ ...p, state: withShellCommand(p.state, uuid, line) }));
  let text: string;
  try {
    const out = await agentGuiShell(pane.cwd, line);
    const stderr = out.code !== null && out.code !== 0 && !out.stderr ? `Exit code ${out.code}` : out.stderr;
    text = shellMessageText(line, { stdout: out.stdout, stderr });
  } catch (error) {
    text = shellMessageText(line, { stdout: '', stderr: String(error) });
  }
  useAgentGuiStore.getState().patch(key, (p) => ({ ...p, state: withShellOutput(p.state, uuid, text) }));
  try {
    const sessionId = useAgentGuiStore.getState().panes[key]?.state.sessionId ?? null;
    await agentGuiSend(key, userMessage([{ type: 'text', text }], sessionId, { uuid, shouldQuery: false }));
    return true;
  } catch (error) {
    toast.error(msg().agent.store.outputNotAdded, { description: String(error) });
    return false;
  }
}

/**
 * Take a queued prompt back, before the agent reads it: out of its queue,
 * back to you (the composer). Null when it was too late — the agent already
 * read it, and it stays in the conversation.
 */
export async function takeBackQueued(key: string, uuid: string): Promise<string | null> {
  const pane = useAgentGuiStore.getState().panes[key];
  const queued = pane?.state.queue.find((q) => q.uuid === uuid);
  if (!pane || !queued) return null;
  const answer = await sendControl(key, 'cancel_async_message', { message_uuid: uuid });
  const cancelled = (answer.response as { cancelled?: unknown } | undefined)?.cancelled === true;
  if (!cancelled) {
    toast(msg().agent.store.alreadyRead, { description: msg().agent.store.alreadyReadHint });
    return null;
  }
  patchState(key, (s) => ({ ...s, queue: s.queue.filter((q) => q.uuid !== uuid) }));
  return queued.text;
}

/**
 * Send a queued prompt now: taken out of Claude Code's queue, sent again with
 * priority `now`, which ends the running turn and starts one for it.
 *
 * The entry takes its new uuid *before* the cancel: Claude Code reports the
 * cancel (`command_lifecycle: cancelled`) ahead of its answer to it, and that
 * report removes a queued prompt — under its old uuid, it took the prompt
 * with it, and the resent one then matched nothing: the message vanished.
 * Under the new uuid it stays shown as queued until the agent starts it.
 */
export async function sendQueuedNow(key: string, uuid: string) {
  const pane = useAgentGuiStore.getState().panes[key];
  const queued = pane?.state.queue.find((q) => q.uuid === uuid);
  if (!pane || !queued) return;
  const fresh = crypto.randomUUID();
  const rename = (from: string, to: string) =>
    patchState(key, (s) => ({ ...s, queue: s.queue.map((q) => (q.uuid === from ? { ...q, uuid: to } : q)) }));
  rename(uuid, fresh);
  const answer = await sendControl(key, 'cancel_async_message', { message_uuid: uuid });
  if ((answer.response as { cancelled?: unknown } | undefined)?.cancelled !== true) {
    // Too late: the agent read it already, under its first uuid.
    rename(fresh, uuid);
    return;
  }
  const sessionId = useAgentGuiStore.getState().panes[key]?.state.sessionId ?? pane.state.sessionId;
  await agentGuiSend(key, userMessage(queued.content, sessionId, { uuid: fresh, priority: 'now' })).catch((error) => {
    patchState(key, (s) => ({ ...s, queue: s.queue.filter((q) => q.uuid !== fresh) }));
    toast.error(msg().agent.store.promptNotSent, { description: String(error) });
  });
}

/** Files matching what follows an `@` (Claude Code's own fuzzy search, as its TUI shows). */
export async function fileSuggestions(key: string, query: string): Promise<string[]> {
  if (!(await ensureRunning(key))) return [];
  const answer = await sendControl(key, 'file_suggestions', { query });
  const list = (answer.response as { suggestions?: unknown } | undefined)?.suggestions;
  if (!Array.isArray(list)) return [];
  return list
    .map((x) => (x && typeof x === 'object' ? (x as { path?: unknown }).path : null))
    .filter((p): p is string => typeof p === 'string');
}

/** Stop the current turn (the SDK's interrupt). */
export async function interruptPaneAgent(key: string) {
  const pane = useAgentGuiStore.getState().panes[key];
  if (!pane || pane.status !== 'running') return;
  // Stopped before Claude answered anything: as in Claude Code's terminal,
  // the prompt comes back to the composer and leaves the conversation —
  // there is nothing of the turn to keep. Once it answered, the answer
  // stays, marked "Interrupted" (as the Claude desktop app does).
  const unanswered = unansweredPrompt(pane.state);
  const id = newRequestId();
  useAgentGuiStore.getState().patch(key, (p) => ({ ...p, state: withPendingControl(withInterrupt(p.state), id, 'interrupt') }));
  await agentGuiSend(key, controlRequest(id, { subtype: 'interrupt' })).catch(() => {});
  if (!unanswered) return;
  await waitFor(key, (p) => !p.state.busy || p.status !== 'running', 10_000);
  const text = await rewindPrompt(key, unanswered.id, 'conversation');
  if (text !== null) setComposerText(key, text);
}

/** Change the permission mode (default, acceptEdits, plan, bypassPermissions). */
export async function setPanePermissionMode(key: string, mode: string) {
  const id = newRequestId();
  // The menu shows the mode once the agent took it (its answer, or a status).
  useAgentGuiStore.getState().patch(key, (p) => ({ ...p, state: withPendingControl(p.state, id, 'set_permission_mode') }));
  await agentGuiSend(key, controlRequest(id, { subtype: 'set_permission_mode', mode })).catch(() => {});
}

export type PermissionDecision =
  | { kind: 'allow'; always?: boolean; updatedInput?: unknown; updatedPermissions?: unknown[] }
  | { kind: 'deny'; message?: string; interrupt?: boolean };

/** Answer a permission request (Allow / Always allow / Deny, an AskUserQuestion's answers). */
export async function answerPermission(key: string, request: PermissionRequest, decision: PermissionDecision) {
  const message =
    decision.kind === 'allow'
      ? allowResponse(request, {
          always: decision.always,
          updatedInput: decision.updatedInput,
          updatedPermissions: decision.updatedPermissions,
        })
      : denyResponse(request, decision.message ?? 'The user refused this.', decision.interrupt ?? false);
  useAgentGuiStore.getState().patch(key, (p) => ({
    ...p,
    state: { ...p.state, permissions: p.state.permissions.filter((r) => r.requestId !== request.requestId) },
  }));
  try {
    await agentGuiSend(key, message);
  } catch (error) {
    toast.error(msg().agent.store.answerFailed, { description: String(error) });
  }
}

/** Stop the pane's agent (switch to the TUI, close the pane). Its entry stays until `forgetPaneAgent`. */
export async function stopPaneAgent(key: string) {
  useAgentGuiStore.getState().patch(key, (p) => ({
    ...p,
    status: 'idle',
    generation: null,
    turnStartedAt: null,
    remoteControl: null,
    state: { ...p.state, busy: false, streaming: null, permissions: [] },
  }));
  await agentGuiStop(key).catch(() => {});
}

// ---------------------------------------------------------------------------
// Rewind and edit (`rewind.ts`)
// ---------------------------------------------------------------------------

const CONTROL_TIMEOUT_MS = 20_000;

/** Send a control request and wait for its answer (`{subtype, response | error}`). */
async function sendControl(key: string, subtype: string, request: Record<string, unknown>): Promise<Record<string, unknown>> {
  const id = newRequestId();
  useAgentGuiStore.getState().patch(key, (p) => ({ ...p, state: withPendingControl(p.state, id, subtype) }));
  const answer = new Promise<Record<string, unknown>>((resolve) => {
    controlWaiters.set(id, resolve);
    window.setTimeout(() => {
      if (controlWaiters.delete(id)) resolve({ subtype: 'error', error: msg().agent.store.noAnswer });
    }, CONTROL_TIMEOUT_MS);
  });
  await agentGuiSend(key, controlRequest(id, { subtype, ...request }));
  return answer;
}

/** Every message of the pane, as the view shows them. */
function paneMessages(p: PaneAgent): AgentMessage[] {
  return [...p.history, ...visibleMessages(p.state)];
}

/**
 * Rewind to before a prompt of yours: the code (its file checkpoint), the
 * conversation (resumed up to the agent's message before it, in a new
 * branch of the session), or both. Resolves to the prompt's text when the
 * conversation was rewound — for the composer — and null when nothing was.
 */
export async function rewindPrompt(key: string, messageId: string, mode: RewindMode): Promise<string | null> {
  const pane = useAgentGuiStore.getState().panes[key];
  if (!pane) return null;
  const plan = rewindPlan(paneMessages(pane), messageId);
  if (!plan) return null;

  if (mode !== 'conversation') {
    if (!plan.checkpoint) {
      toast.error(msg().agent.store.noCheckpoint, { description: msg().agent.store.noCheckpointHint });
      return null;
    }
    if (pane.status !== 'running' && !(await startPaneAgent(key))) return null;
    const answer = await sendControl(key, 'rewind_files', { user_message_id: plan.checkpoint });
    const body = (answer.response ?? {}) as { canRewind?: unknown; error?: unknown; filesChanged?: unknown };
    const error = answer.subtype === 'error' ? String(answer.error ?? '') : body.canRewind === false ? String(body.error ?? '') : '';
    if (error) {
      toast.error(msg().agent.store.restoreFailed, { description: error });
      return null;
    }
    const files = Array.isArray(body.filesChanged) ? body.filesChanged.length : null;
    toast.success(msg().agent.store.restored(files));
    if (mode === 'code') return null;
  }

  // The conversation: a new branch of the session, up to the agent's message
  // before the prompt (none: a new session).
  const session = useAgentGuiStore.getState().panes[key]?.state.sessionId ?? pane.resumeId;
  await stopPaneAgent(key);
  useAgentGuiStore.getState().patch(key, (p) => ({
    ...p,
    history: paneMessages(p).slice(0, plan.index),
    historyState: 'loaded',
    state: { ...initialState(), permissionMode: p.state.permissionMode },
    resumeId: plan.resumeAt ? session : null,
    resumeAt: plan.resumeAt,
    error: null,
    exitCode: null,
  }));
  if (!plan.resumeAt) useTerminalLayoutStore.getState().setLeafView(key, 'agent', null);
  return plan.text;
}

/** Edit a prompt of yours: the conversation is rewound to before it, and the new text is sent. */
export async function editPrompt(key: string, messageId: string, text: string): Promise<boolean> {
  if (!text.trim()) return false;
  const pane = useAgentGuiStore.getState().panes[key];
  if (!pane) return false;
  if (!rewindPlan(paneMessages(pane), messageId)) return false;
  await rewindPrompt(key, messageId, 'conversation');
  return sendPanePrompt(key, { text, images: [], files: [] });
}

// ---------------------------------------------------------------------------
// Session settings and native panels (/model, /effort, /context, /mcp…)
// ---------------------------------------------------------------------------

/** The agent of the pane, started if it is not running. */
async function ensureRunning(key: string): Promise<boolean> {
  const pane = useAgentGuiStore.getState().panes[key];
  if (!pane) return false;
  return pane.status === 'running' || (await startPaneAgent(key));
}

function patchState(key: string, fn: (s: GuiAgentState) => GuiAgentState) {
  useAgentGuiStore.getState().patch(key, (p) => ({ ...p, state: fn(p.state) }));
}

function answerError(answer: Record<string, unknown>): string | null {
  return answer.subtype === 'error' ? String(answer.error ?? msg().agent.store.refusedIt) : null;
}

/** Ask the agent its model, effort and context (after a start, after each turn). */
export async function refreshPaneStatus(key: string) {
  const pane = useAgentGuiStore.getState().panes[key];
  if (!pane || pane.status !== 'running') return;
  const [settings, context] = await Promise.all([sendControl(key, 'get_settings', {}), sendControl(key, 'get_context_usage', {})]);
  const applied = (settings.response as { applied?: { model?: unknown; effort?: unknown } } | undefined)?.applied;
  const usage = parseContextUsage(context.response);
  patchState(key, (s) => ({
    ...s,
    model: typeof applied?.model === 'string' ? applied.model : s.model,
    effort: typeof applied?.effort === 'string' ? applied.effort : s.effort,
    context: usage ?? s.context,
    statusPreview: false,
  }));
  // Kept for when the session is opened again (`statusMemory.ts`).
  const after = useAgentGuiStore.getState().panes[key];
  const session = after?.state.sessionId ?? after?.resumeId;
  if (after && session) rememberStatus(session, { model: after.state.model, effort: after.state.effort, context: after.state.context });
  void refreshPaneLimits(key);
}

const LIMITS_EVERY_MS = 60_000;
const limitsAskedAt = new Map<string, number>();

/** Your plan's usage limits (5 hours, the week), asked again at most once a minute. */
export async function refreshPaneLimits(key: string, force = false) {
  const now = Date.now();
  if (!force && now - (limitsAskedAt.get(key) ?? 0) < LIMITS_EVERY_MS) return;
  limitsAskedAt.set(key, now);
  const pane = useAgentGuiStore.getState().panes[key];
  if (!pane || pane.status !== 'running') return;
  const answer = await sendControl(key, 'get_usage', {});
  if (answer.subtype === 'error') return;
  const limits = parsePlanLimits(answer.response);
  patchState(key, (s) => ({ ...s, limits }));
}

/** Change the model of the session (`/model`). */
export async function setPaneModel(key: string, model: string) {
  if (!(await ensureRunning(key))) return;
  const answer = await sendControl(key, 'set_model', { model });
  const error = answerError(answer);
  if (error) return void toast.error(msg().agent.store.modelFailed, { description: error });
  const resolved = (answer.response as { model?: unknown } | undefined)?.model;
  patchState(key, (s) => ({ ...s, model: typeof resolved === 'string' ? resolved : s.model }));
  void refreshPaneStatus(key);
}

/** Change the effort level of the session (`/effort`). */
export async function setPaneEffort(key: string, effort: string) {
  if (!(await ensureRunning(key))) return;
  const answer = await sendControl(key, 'apply_flag_settings', { settings: { effortLevel: effort } });
  const error = answerError(answer);
  if (error) return void toast.error(msg().agent.store.effortFailed, { description: error });
  patchState(key, (s) => ({ ...s, effort }));
  void refreshPaneStatus(key);
}

/** The MCP servers and their state (`/mcp`). */
export async function loadPaneMcp(key: string): Promise<McpServerInfo[]> {
  if (!(await ensureRunning(key))) return [];
  const answer = await sendControl(key, 'mcp_status', {});
  const servers = parseMcpStatus(answer.response);
  // The tools with their own interface (MCP Apps), from the same answer.
  const mcpApps = mcpAppsOf(answer.response);
  patchState(key, (s) => ({
    ...s,
    mcpApps,
    info: { ...s.info, mcpServers: servers.map((m) => ({ name: m.name, status: m.status })) },
  }));
  return servers;
}

export async function reconnectPaneMcp(key: string, serverName: string) {
  const error = answerError(await sendControl(key, 'mcp_reconnect', { serverName }));
  if (error) toast.error(msg().agent.store.mcpReconnectFailed(serverName), { description: error });
}

export async function togglePaneMcp(key: string, serverName: string, enabled: boolean) {
  const error = answerError(await sendControl(key, 'mcp_toggle', { serverName, enabled }));
  if (error) toast.error(msg().agent.store.mcpToggleFailed(serverName, enabled), { description: error });
}

/** Reload the plugins and skills; the commands follow (`/reload-plugins`). `quiet`: no toast when it worked. */
export async function reloadPanePlugins(key: string, quiet = false) {
  if (!(await ensureRunning(key))) return;
  const answer = await sendControl(key, 'reload_plugins', {});
  const error = answerError(answer);
  if (error) return void toast.error(msg().agent.store.pluginsReloadFailed, { description: error });
  const response = answer.response as { commands?: unknown; plugins?: unknown } | undefined;
  const commands = parseCommands(response?.commands);
  const plugins = Array.isArray(response?.plugins)
    ? response.plugins.map((p) => (p && typeof p === 'object' ? (p as { name?: unknown }).name : null)).filter((n): n is string => typeof n === 'string')
    : null;
  patchState(key, (s) => ({
    ...s,
    ...(commands.length > 0 ? { commands, slashCommands: commands.map((c) => c.name) } : {}),
    info: plugins ? { ...s.info, plugins } : s.info,
  }));
  if (!quiet) toast.success(msg().agent.store.pluginsReloaded);
}

/** A row of Claude Code's own /skills menu (`get_skills_dialog`). */
export interface SkillRow {
  name: string;
  displayName: string;
  description: string;
  /** 'user', 'project', 'plugin', 'built-in'… */
  source: string;
  tokens: number;
  state: SkillState;
  lockedBy: string | null;
  advertised: boolean;
  handles: Record<string, unknown> | null;
}

export type SkillState = 'on' | 'name-only' | 'user-invocable-only' | 'off';

/**
 * The skills as Claude Code's /skills menu lists them, with where each
 * comes from and its state; null when this Claude Code does not answer
 * (older versions), the view then lists the skills it knows.
 */
export async function loadPaneSkills(key: string): Promise<SkillRow[] | null> {
  if (!(await ensureRunning(key))) return null;
  const answer = await sendControl(key, 'get_skills_dialog', {});
  if (answerError(answer)) return null;
  const list = (answer.response as { skills?: unknown } | undefined)?.skills;
  if (!Array.isArray(list)) return null;
  const states = new Set(['on', 'name-only', 'user-invocable-only', 'off']);
  return list
    .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object' && typeof (r as { name?: unknown }).name === 'string')
    .map((r) => ({
      name: r.name as string,
      displayName: typeof r.display_name === 'string' ? r.display_name : (r.name as string),
      description: typeof r.description === 'string' ? r.description : '',
      source: typeof r.source === 'string' ? r.source : '',
      tokens: typeof r.tokens === 'number' ? r.tokens : 0,
      state: (typeof r.state === 'string' && states.has(r.state) ? r.state : 'on') as SkillState,
      lockedBy: typeof r.locked_by === 'string' ? r.locked_by : null,
      advertised: r.advertised !== false,
      handles: r.handles && typeof r.handles === 'object' ? (r.handles as Record<string, unknown>) : null,
    }));
}

/**
 * Set a skill's state as the terminal's /skills menu does (in this
 * project's `.claude/settings.local.json`), then have the session read its
 * skills again. Returns an error to show, or null.
 */
export async function setPaneSkillState(key: string, cwd: string, row: SkillRow, state: SkillState): Promise<string | null> {
  const edit = JSON.stringify({ name: row.name, state, ...(row.handles ? { handles: row.handles } : {}) });
  try {
    const out = await agentClaudeCli(cwd, ['edit-skill-overrides', '--json'], edit);
    if (out.code !== 0) return (out.stderr || out.stdout || msg().agent.store.refusedChangeDot).trim();
  } catch (e) {
    return String(e);
  }
  await sendControl(key, 'reload_skills', {});
  await reloadPanePlugins(key, true);
  return null;
}

/** What the session cost, and the plan's usage (`/usage`, `/cost`). */
export async function loadPaneUsage(key: string): Promise<{ cost: string | null; usage: Record<string, unknown> | null }> {
  if (!(await ensureRunning(key))) return { cost: null, usage: null };
  const [cost, usage] = await Promise.all([sendControl(key, 'get_session_cost', {}), sendControl(key, 'get_usage', {})]);
  patchState(key, (s) => ({ ...s, limits: parsePlanLimits(usage.response) ?? s.limits }));
  const text = (cost.response as { text?: unknown } | undefined)?.text;
  return { cost: typeof text === 'string' ? text : null, usage: (usage.response as Record<string, unknown> | undefined) ?? null };
}

/** Stop one background task (a sub-agent, a command…): its notification follows. */
export async function stopPaneTask(key: string, taskId: string): Promise<void> {
  const pane = useAgentGuiStore.getState().panes[key];
  if (pane?.status !== 'running') return;
  const answer = await sendControl(key, 'stop_task', { task_id: taskId });
  if (answer.subtype === 'error') toast.error(msg().agent.store.taskStopFailed, { description: String(answer.error ?? '') });
}

/**
 * Say something to a sub-agent, as the Claude desktop app does from its pane:
 * it reads it at its next step, and one that is over starts again on it.
 * Null once sent, else why Claude Code refused (an older version does not
 * know the request; an agent it no longer has).
 */
export async function messageSubagent(key: string, taskId: string, text: string): Promise<string | null> {
  try {
    return (await askPane(key, 'send_task_message', { task_id: taskId, message: text })).error;
  } catch (error) {
    return String(error);
  }
}

/**
 * Move what the turn is waiting on (a command, a sub-agent) to the
 * background — Ctrl+B in the terminal: the turn goes on, the work too.
 */
export async function backgroundPaneTasks(key: string, toolUseId?: string): Promise<void> {
  const pane = useAgentGuiStore.getState().panes[key];
  if (pane?.status !== 'running') return;
  await sendControl(key, 'background_tasks', toolUseId ? { tool_use_id: toolUseId } : {});
}

/** The end of a background command's output (its last 8 KiB), null when it has none to give. */
export async function paneTaskOutput(key: string, taskId: string): Promise<{ output: string; truncated: boolean } | null> {
  const pane = useAgentGuiStore.getState().panes[key];
  if (pane?.status !== 'running') return null;
  const answer = await sendControl(key, 'get_task_output', { task_id: taskId });
  const response = answer.response as { output?: unknown; truncated?: unknown } | undefined;
  if (answer.subtype === 'error' || typeof response?.output !== 'string') return null;
  return { output: response.output, truncated: response.truncated === true };
}

/**
 * Ask the pane's Claude Code something over the control channel (starting it
 * if needed): its answer, or the error it gave.
 */
export async function askPane(key: string, subtype: string, request: Record<string, unknown> = {}): Promise<{ response: Record<string, unknown> | null; error: string | null }> {
  if (!(await ensureRunning(key))) return { response: null, error: msg().agent.store.notRunning };
  const answer = await sendControl(key, subtype, request);
  if (answer.subtype === 'error') return { response: null, error: String(answer.error ?? msg().agent.store.refused) };
  return { response: (answer.response as Record<string, unknown> | undefined) ?? {}, error: null };
}

/**
 * Fast mode on or off for this session. For a program driving Claude Code
 * (the Agent SDK), turning it on in the session's flag settings is also the
 * opt-in it asks for; whether it actually serves shows in the next answers.
 */
export async function setPaneFastMode(key: string, on: boolean): Promise<void> {
  const { error } = await askPane(key, 'apply_flag_settings', { settings: { fastMode: on } });
  if (error) {
    toast.error(msg().agent.store.fastFailed, { description: error });
    return;
  }
  patchState(key, (s) => ({ ...s, fast: { ...s.fast, requested: on, state: on ? (s.fast.state === 'off' ? null : s.fast.state) : 'off' } }));
}

export function forgetPaneAgent(key: string) {
  useAgentGuiStore.setState((s) => {
    if (!s.panes[key]) return s;
    const panes = { ...s.panes };
    delete panes[key];
    return { panes };
  });
}

/**
 * `/resume`: the pane leaves its conversation (which stays in the history)
 * for an earlier one of the same folder, as Claude Code's `/resume` does —
 * its past is read from the transcript and its agent started on it. The
 * side chat, a copy of the conversation left, goes with it.
 */
export async function resumeInPane(key: string, sessionId: string): Promise<void> {
  const pane = useAgentGuiStore.getState().panes[key];
  if (!pane) return;
  const side = sideChatKey(key);
  if (useAgentGuiStore.getState().panes[side]) {
    await stopPaneAgent(side);
    forgetPaneAgent(side);
  }
  await stopPaneAgent(key);
  forgetPaneAgent(key);
  useTerminalLayoutStore.getState().setLeafView(key, 'agent', sessionId);
  ensurePaneAgent(key, pane.cwd, sessionId);
  void startPaneAgent(key);
}

/**
 * Claude in Chrome for this conversation (`/chrome`). Claude Code takes it
 * only at its start in this mode (`--chrome`): a running agent is restarted,
 * on the same session — the conversation goes on where it was.
 */
export async function setPaneChrome(key: string, on: boolean): Promise<void> {
  const pane = useAgentGuiStore.getState().panes[key];
  if (!pane) return;
  useAgentGuiStore.getState().patch(key, (p) => ({ ...p, chrome: on }));
  if (pane.status !== 'running' && pane.status !== 'starting') return;
  if (pane.chromeActive === on) return;
  await stopPaneAgent(key);
  await startPaneAgent(key);
}

/**
 * `/add-dir <folder>`: Claude may work there too. Claude Code takes it at
 * its start (`--add-dir`): a running agent restarts on the same conversation.
 */
export async function addPaneDir(key: string, dir: string): Promise<void> {
  const pane = useAgentGuiStore.getState().panes[key];
  if (!pane) return;
  if (pane.addDirs?.includes(dir)) return;
  useAgentGuiStore.getState().patch(key, (p) => ({ ...p, addDirs: [...(p.addDirs ?? []), dir] }));
  if (pane.status !== 'running' && pane.status !== 'starting') return;
  await stopPaneAgent(key);
  await startPaneAgent(key);
}

/** Start the pane's agent again on the same conversation (after a sign-in, say). */
export async function restartPaneAgent(key: string): Promise<void> {
  const pane = useAgentGuiStore.getState().panes[key];
  if (!pane) return;
  if (pane.status === 'running' || pane.status === 'starting') await stopPaneAgent(key);
  await startPaneAgent(key);
}

/**
 * Remote Control (`/rc`, `/remote-control`), as Claude Code's command: the
 * session can be followed and driven from claude.ai/code or the Claude app
 * while it runs here. Asked over the control channel, as the Agent SDK does;
 * on, the answer says where the session is. It ends with the process.
 */
export async function setPaneRemoteControl(key: string, enabled: boolean, name?: string): Promise<string | null> {
  const { response, error } = await askPane(key, 'remote_control', { enabled, ...(name ? { name } : {}) });
  if (error) return error;
  if (!enabled) {
    useAgentGuiStore.getState().patch(key, (p) => ({ ...p, remoteControl: null }));
    return null;
  }
  const sessionUrl = typeof response?.session_url === 'string' ? response.session_url : null;
  if (!sessionUrl) return msg().agent.store.remoteNoUrl;
  const connectUrl = typeof response?.connect_url === 'string' ? response.connect_url : null;
  useAgentGuiStore.getState().patch(key, (p) => ({ ...p, remoteControl: { sessionUrl, connectUrl } }));
  return null;
}
