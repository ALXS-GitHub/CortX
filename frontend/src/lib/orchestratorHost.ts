/**
 * What the orchestrator asks of CortX's windows (`src-tauri/src/orchestrator.rs`):
 * writing to an agent in GUI mode, opening a session, waking its own. A pane's
 * window is asked when it is there, the main window otherwise — it lives as
 * long as CortX, shown or not. Nothing here shows a window or takes the
 * focus, except `show`, which is asked for by name.
 *
 * The main window also reads its answers aloud.
 */
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { msg } from '@/i18n';
import { agentGuiRunning, writeTerminal } from '@/lib/tauri';
import { allWindowLeaves, mapLeaves, type LeafNode, type TerminalTab } from '@/lib/terminalLayout';
import { focusInTerminalWindow } from '@/lib/terminalWindowBridge';
import { orchestratorVoice, voiceHeld } from '@/lib/orchestrator';
import { restoreTerminalSessions } from '@/lib/terminalRestore';
import { endPausedReading, expectAnswer, hushReading, pauseReading, resumeReading, speakQueued } from '@/lib/voice';
import { useAppStore } from '@/stores/appStore';
import { useTerminalLayoutStore, WINDOW_LABEL } from '@/stores/terminalLayoutStore';
import { ensurePaneAgent, interruptPaneAgent, sendPanePrompt, startPaneAgent, useAgentGuiStore } from '@/components/terminal/agent-view/agentGuiStore';
import { DICTATED_CLOSE, DICTATED_OPEN } from '@/components/terminal/agent-view/dictationText';
import { shellPrompt } from '@/components/terminal/actions';

interface Ask {
  id: number;
  op: string;
  params: Record<string, unknown>;
}

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);

function findLeaf(match: (leaf: LeafNode) => boolean): { tab: TerminalTab; leaf: LeafNode } | undefined {
  return allWindowLeaves(useTerminalLayoutStore.getState().doc.window).find(({ leaf }) => match(leaf));
}

/** The layout and the settings are read at boot: a request can come first. */
async function ready(): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (useTerminalLayoutStore.getState().loaded && useAppStore.getState().settings) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  // Last time's terminals come back before one of them is written to: they
  // get new ids as they do (once per run, shared with the Terminal windows).
  await restoreTerminalSessions();
}

/** The pane's agent, as this window knows it — also when another one started it. */
async function adopt(leaf: LeafNode, folder?: string | null): Promise<string> {
  const key = leaf.terminalId;
  ensurePaneAgent(key, leaf.cwd ?? folder ?? '', leaf.agentSession ?? null);
  if (useAgentGuiStore.getState().panes[key]?.status !== 'running') {
    const generation = await agentGuiRunning(key);
    if (generation !== null) useAgentGuiStore.getState().patch(key, (p) => ({ ...p, generation, status: 'running' }));
  }
  return key;
}

async function prompt(leaf: LeafNode, body: string, folder?: string | null): Promise<void> {
  const key = await adopt(leaf, folder);
  if (!(await sendPanePrompt(key, { text: body, images: [], files: [] }))) {
    throw new Error(useAgentGuiStore.getState().panes[key]?.error ?? 'The session did not take the prompt.');
  }
}

/** A new terminal in the Terminal window's tabs, behind the one you are on. */
async function openTab(projectId: string | null, folder: string | null): Promise<string> {
  const shell = await useAppStore.getState().openShell({ projectId: projectId ?? undefined, cwd: folder ?? undefined, surface: 'window' });
  const terminalId = `shell:${shell}`;
  useTerminalLayoutStore.getState().addTerminalToWindow(terminalId, { projectId, activate: false });
  return terminalId;
}

function titleTab(terminalId: string, title: string | null) {
  const at = findLeaf((l) => l.terminalId === terminalId);
  if (at && title) useTerminalLayoutStore.getState().renameTab(at.tab.id, title);
}

async function open(p: Ask['params']): Promise<unknown> {
  const folder = text(p.folder);
  const terminalId = await openTab(text(p.projectId), folder);
  titleTab(terminalId, text(p.title));
  if (p.mode === 'gui') {
    useTerminalLayoutStore.getState().setLeafView(terminalId, 'agent', null);
    const leaf = findLeaf((l) => l.terminalId === terminalId)!.leaf;
    const body = text(p.text);
    if (body) await prompt(leaf, body, folder);
    else await startPaneAgent(await adopt(leaf, folder));
  } else {
    await shellPrompt(terminalId);
    await writeTerminal(terminalId, `${text(p.command) ?? 'claude'}\r`);
  }
  return { terminalId, leafId: findLeaf((l) => l.terminalId === terminalId)?.leaf.id };
}

/** The orchestrator's pane, opened the first time. */
async function ownLeaf(folder: string | null): Promise<LeafNode> {
  const there = findLeaf((l) => l.role === 'orchestrator');
  if (there) return there.leaf;
  const terminalId = await openTab(null, folder);
  const store = useTerminalLayoutStore.getState();
  // The conversation it had when its pane was closed goes on.
  store.setLeafView(terminalId, 'agent', lastConversation());
  store.commit((doc) => ({
    ...doc,
    window: {
      ...doc.window,
      tabs: doc.window.tabs.map((t) => {
        const layout = mapLeaves(t.layout, (l) => (l.terminalId === terminalId ? { ...l, role: 'orchestrator' as const } : l));
        // Its tab stays out of every project, wherever its shell goes.
        return layout === t.layout ? t : { ...t, layout, title: msg().orchestrator.tab, workspacePinned: true };
      }),
    },
  }));
  return findLeaf((l) => l.role === 'orchestrator')!.leaf;
}

// Its conversation, kept for when its pane is closed then opened again.
const CONVERSATION = 'cortx-orchestrator-conversation';
function lastConversation(): string | null {
  try {
    return localStorage.getItem(CONVERSATION);
  } catch {
    return null;
  }
}
function keepConversation() {
  let last = lastConversation();
  useTerminalLayoutStore.subscribe((s) => {
    const id = allWindowLeaves(s.doc.window).find(({ leaf }) => leaf.role === 'orchestrator')?.leaf.agentSession;
    if (!id || id === last) return;
    last = id;
    try {
      localStorage.setItem(CONVERSATION, id);
    } catch {
      // It starts a new one then.
    }
  });
}

/** Its pane in front of you, opened if it was closed. */
export async function openOrchestrator(): Promise<void> {
  const leaf = await ownLeaf(text(useAppStore.getState().settings?.orchestrator?.folder));
  focusInTerminalWindow(leaf.terminalId);
}

/** What you said aloud, marked as such for the agent, as the composer does. */
function dictated(body: string, p: Ask['params']): string {
  const tagged = p.dictated === true && body && orchestratorVoice(useAppStore.getState().settings)?.voiceTagDictated !== false;
  return tagged ? `${DICTATED_OPEN}${body}${DICTATED_CLOSE}` : body;
}

async function run(op: string, p: Ask['params']): Promise<unknown> {
  await ready();
  if (op === 'open') return open(p);
  if (op === 'orchestrator') {
    const body = text(p.text) ?? '';
    await prompt(await ownLeaf(text(p.folder)), dictated(body, p), text(p.folder));
    return null;
  }
  const at = findLeaf((l) => l.id === p.leafId);
  if (!at) throw new Error('This session has been closed.');
  switch (op) {
    case 'prompt':
      await prompt(at.leaf, dictated(text(p.text) ?? '', p));
      return null;
    case 'interrupt':
      await interruptPaneAgent(await adopt(at.leaf));
      return null;
    case 'rename':
      useTerminalLayoutStore.getState().renameTab(at.tab.id, text(p.title));
      return null;
    case 'show':
      focusInTerminalWindow(at.leaf.terminalId);
      return null;
    default:
      throw new Error(`This window does not know how to '${op}'.`);
  }
}

// One at a time: two first requests must not open two orchestrators.
let queue: Promise<unknown> = Promise.resolve();
let started = false;

/** Answer the orchestrator's requests, in every window but its bubble. Once. */
export function startOrchestratorHost(): void {
  if (started) return;
  started = true;
  let here: ReturnType<typeof getCurrentWebviewWindow>;
  try {
    here = getCurrentWebviewWindow();
  } catch {
    return; // not in Tauri
  }
  // On this window, not `listen`: that one hears what is meant for the others too.
  void here
    .listen<Ask>('orchestrator-ask', ({ payload }) => {
      queue = queue.then(async () => {
        const answer = await run(payload.op, payload.params).then(
          (result) => ({ result: result ?? null, error: null }),
          (e: unknown) => ({ result: null, error: e instanceof Error ? e.message : String(e) })
        );
        await invoke('orchestrator_answer', { id: payload.id, ...answer }).catch(() => {});
      });
    })
    .catch(() => {});
  // Any window can be reading: each waits while you speak, goes on or stops.
  const on = (event: string, then: () => void) => void here.listen(event, then).catch(() => {});
  on('voice-pause', pauseReading);
  on('voice-resume', resumeReading);
  on('voice-over', endPausedReading);
  on('ear-hush', hushReading);
  if (WINDOW_LABEL !== 'main') return;
  keepConversation();
  const say = (words: string, title?: string) => {
    const voice = orchestratorVoice(useAppStore.getState().settings);
    if (voice) speakQueued(words, voice, title);
  };
  void here.listen<{ text: string }>('orchestrator-said', ({ payload }) => {
    const o = useAppStore.getState().settings?.orchestrator;
    if (o?.enabled && o.speak !== false) say(payload.text, msg().orchestrator.bubble.theOrchestrator);
  }).catch(() => {});
  // A session you spoke to straight: the orchestrator does not know of it.
  void here
    .listen<{ title: string; finished: boolean; text?: string | null; known?: boolean }>('voice-news', ({ payload }) => {
      const news = msg().orchestrator.news;
      // The answer alone: the bubble shows whose it is.
      if (payload.text) say(payload.text, payload.known ? '' : payload.title);
      else if (payload.known) say(payload.finished ? news.done : news.waiting);
      else say(payload.finished ? news.finished(payload.title) : news.needsYou(payload.title));
    })
    .catch(() => {});
  on('voice-pause', async () => {
    // You are speaking: what answers gets ready meanwhile, if it will be heard.
    const settings = useAppStore.getState().settings;
    const o = settings?.orchestrator;
    const voice = orchestratorVoice(settings);
    const held = await voiceHeld().catch(() => null);
    if (voice && (held ? o?.directSpeech === 'reply' : o?.speak !== false)) expectAnswer(voice);
  });
}
