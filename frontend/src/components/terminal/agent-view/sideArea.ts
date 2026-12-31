/**
 * What sits beside the conversation of the agent view (ticket CORT-62), as
 * the Claude desktop app sets two things on the right of the chat:
 *
 * - the **activity panel**, narrow: the session's facts (`AgentSidePanel`).
 *   A column beside the conversation in a wide pane (open or not, for every
 *   pane, remembered in this browser); a card over it in a narrow pane or
 *   while the workspace is open.
 * - the **workspace**, wide, with tabs opened from its "+" menu: the changes
 *   to review, the project's files, the plan, a web preview, the side chat
 *   (`/btw`), agents you start yourself, the background tasks, a
 *   sub-agent's own conversation. Per pane; its width is remembered, for every pane.
 */
import { create } from 'zustand';
import type { SubagentRef } from './turnActions';
import type { BackgroundTask } from './streamJson';
import { nextOwnTab } from './ownAgents.ts';

export type WorkKind = 'changes' | 'files' | 'plan' | 'preview' | 'chat' | 'own' | 'tasks' | 'agent';

/** The kinds the "+" menu opens, in its order (a sub-agent opens from its row). */
export const WORK_MENU: readonly Exclude<WorkKind, 'agent'>[] = ['changes', 'files', 'chat', 'own', 'tasks', 'plan', 'preview'];

/** The key that opens each one while the "+" menu shows. */
export const WORK_KEYS: Record<Exclude<WorkKind, 'agent'>, string> = {
  changes: 'D',
  files: 'F',
  chat: 'B',
  own: 'A',
  tasks: 'T',
  plan: 'P',
  preview: 'W',
};

export interface WorkTab {
  /** The kind for one-of-a-kind tabs; `agent:<id>` for a sub-agent's, `own:<n>` for an agent of yours. */
  id: string;
  kind: WorkKind;
  agent?: SubagentRef;
}

export interface PaneSide {
  tabs: WorkTab[];
  active: string | null;
  /** The workspace shows (with no tab, its launcher). */
  work: boolean;
  /** The workspace takes the whole view (the conversation hidden). */
  full: boolean;
  /** The activity panel as a card over the view (narrow pane, workspace open). */
  info: boolean;
  /** The file the Files tab shows (absolute). */
  file: string | null;
  /** The Changes tab's selected file (repository-relative). */
  changed: string | null;
  /** The Preview tab's address. */
  url: string | null;
  /** A question for the side chat (`/btw <question>`), asked when it shows; taken once. */
  chatQuestion: string | null;
  /** Bumped to open the "+" menu (its shortcut). */
  menu: number;
}

const OPEN_KEY = 'cortx.agentPanel.open';
const WIDTH_KEY = 'cortx.agentWorkspace.width';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Not remembered: fine.
  }
}

const EMPTY: PaneSide = {
  tabs: [],
  active: null,
  work: false,
  full: false,
  info: false,
  file: null,
  changed: null,
  url: null,
  chatQuestion: null,
  menu: 0,
};

interface SideAreaStore {
  /** The activity panel open beside the conversation (wide panes), for every pane. */
  open: boolean;
  /** The workspace's width in CSS pixels (unzoomed); null: its default. */
  width: number | null;
  panes: Record<string, PaneSide>;
}

function readWidth(): number | null {
  const n = Number(read(WIDTH_KEY));
  return Number.isFinite(n) && n >= 280 ? n : null;
}

export const useSideAreaStore = create<SideAreaStore>(() => ({ open: read(OPEN_KEY) !== 'false', width: readWidth(), panes: {} }));

export function paneSide(key: string): PaneSide {
  return useSideAreaStore.getState().panes[key] ?? EMPTY;
}

export function usePaneSide(key: string): PaneSide {
  return useSideAreaStore((s) => s.panes[key] ?? EMPTY);
}

function patch(key: string, fn: (p: PaneSide) => PaneSide) {
  useSideAreaStore.setState((s) => ({ panes: { ...s.panes, [key]: fn(s.panes[key] ?? EMPTY) } }));
}

/** A sub-agent's task: by its id, or by the call that started it. */
export function subagentTask(subagent: SubagentRef, tasks: Record<string, BackgroundTask>): BackgroundTask | null {
  return (
    (subagent.agentId && tasks[subagent.agentId]) ||
    Object.values(tasks).find((t) => t.toolUseId && t.toolUseId === subagent.toolUseId) ||
    null
  );
}

/** A sub-agent's tab id: by its id, else by the call that started it. */
export function agentTabId(ref: SubagentRef): string {
  return `agent:${ref.agentId ?? ref.toolUseId ?? ref.title}`;
}

/** The tabs with `tab` in them (added after the active one) and shown. */
export function withTab(p: PaneSide, tab: WorkTab): PaneSide {
  const at = p.tabs.findIndex((x) => x.id === tab.id);
  let tabs: WorkTab[];
  if (at >= 0) tabs = p.tabs.map((x, i) => (i === at ? { ...x, ...tab } : x));
  else {
    const after = p.tabs.findIndex((x) => x.id === p.active);
    tabs = after < 0 ? [...p.tabs, tab] : [...p.tabs.slice(0, after + 1), tab, ...p.tabs.slice(after + 1)];
  }
  return { ...p, tabs, active: tab.id, work: true, info: false };
}

/** The tabs without `id`; the neighbour becomes active, and with none left the workspace closes. */
export function withoutTab(p: PaneSide, id: string): PaneSide {
  const at = p.tabs.findIndex((x) => x.id === id);
  if (at < 0) return p;
  const tabs = p.tabs.filter((x) => x.id !== id);
  const active = p.active !== id ? p.active : (tabs[Math.min(at, tabs.length - 1)]?.id ?? null);
  return { ...p, tabs, active, work: tabs.length > 0 && p.work, full: tabs.length > 0 && p.full };
}

/** Open a workspace tab (or show it), with what it should show. */
export function openWork(key: string, kind: Exclude<WorkKind, 'agent' | 'own'>, what: Partial<Pick<PaneSide, 'file' | 'changed' | 'url'>> = {}) {
  patch(key, (p) => withTab({ ...p, ...what }, { id: kind, kind }));
}

/** A sub-agent's conversation, in its own workspace tab. */
export function openAgentTab(key: string, agent: SubagentRef) {
  patch(key, (p) => withTab(p, { id: agentTabId(agent), kind: 'agent', agent }));
}

/** A new agent of yours, in a tab of its own. */
export function openOwnAgentTab(key: string) {
  patch(key, (p) => withTab(p, { id: nextOwnTab(p.tabs.map((x) => x.id)), kind: 'own' }));
}

/** A tab already open, shown (the workspace too). */
export function showWorkTab(key: string, id: string) {
  patch(key, (p) => ({ ...p, active: id, work: true, info: false }));
}

/** Show the side chat in the workspace, a question to ask in it if any (`/btw …`). */
export function openSideChatTab(key: string, question: string | null = null) {
  patch(key, (p) => withTab({ ...p, chatQuestion: question ?? p.chatQuestion }, { id: 'chat', kind: 'chat' }));
}

/** The side chat's pending question, taken (asked once). */
export function takeSideChatQuestion(key: string): string | null {
  const question = paneSide(key).chatQuestion;
  if (question) patch(key, (p) => ({ ...p, chatQuestion: null }));
  return question;
}

export function setWorkTab(key: string, id: string) {
  patch(key, (p) => ({ ...p, active: id }));
}

export function closeWorkTab(key: string, id: string) {
  patch(key, (p) => withoutTab(p, id));
}

/** The header's workspace button: shown or hidden (its tabs kept). */
export function toggleWork(key: string) {
  patch(key, (p) => ({ ...p, work: !p.work, full: false, info: false }));
}

export function setWorkFull(key: string, full: boolean) {
  patch(key, (p) => ({ ...p, full }));
}

/** The workspace's "+" menu, opened (its shortcut): the workspace shows. */
export function requestWorkMenu(key: string) {
  patch(key, (p) => ({ ...p, work: true, info: false, menu: p.menu + 1 }));
}

/** The menu closed: nothing waits to open it any more. */
export function clearWorkMenuRequest(key: string) {
  patch(key, (p) => (p.menu === 0 ? p : { ...p, menu: 0 }));
}

export function setWorkWidth(width: number | null) {
  write(WIDTH_KEY, width === null ? '' : String(Math.round(width)));
  useSideAreaStore.setState({ width });
}

export function setSideUrl(key: string, url: string | null) {
  patch(key, (p) => ({ ...p, url }));
}

export function setSideChanged(key: string, changed: string | null) {
  patch(key, (p) => ({ ...p, changed }));
}

export function setSideFile(key: string, file: string | null) {
  patch(key, (p) => ({ ...p, file }));
}

/**
 * The header's activity button: the column beside the conversation (wide
 * pane, no workspace), else the card over the view.
 */
export function toggleInfo(key: string, asCard: boolean) {
  if (asCard) patch(key, (p) => ({ ...p, info: !p.info }));
  else
    useSideAreaStore.setState((s) => {
      write(OPEN_KEY, String(!s.open));
      return { open: !s.open };
    });
}

export function closeInfoCard(key: string) {
  patch(key, (p) => ({ ...p, info: false }));
}

// ---------------------------------------------------------------------------
// How the Preview tab shows a page, and how the Files tab shows code: for
// every pane, remembered in this browser (a convenience).
// ---------------------------------------------------------------------------

/**
 * **pane**: the page is laid out at the pane's width, as a browser window
 * that size. **desktop**, **tablet**, **mobile**: at that device's width,
 * scaled down when the pane is narrower.
 */
export type PreviewFit = 'pane' | 'desktop' | 'tablet' | 'mobile';
export const PREVIEW_FITS: readonly PreviewFit[] = ['pane', 'desktop', 'tablet', 'mobile'];
export const PREVIEW_WIDTHS: Record<Exclude<PreviewFit, 'pane'>, number> = { desktop: 1280, tablet: 768, mobile: 390 };
/** The zoom's steps, as a browser has them. */
export const PREVIEW_ZOOMS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];

const VIEW_KEY = 'cortx.agentWorkspace.view';

interface WorkspaceView {
  fit: PreviewFit;
  zoom: number;
  /** The Files tab wraps long lines. */
  wrap: boolean;
}

function readView(): WorkspaceView {
  const fallback: WorkspaceView = { fit: 'pane', zoom: 1, wrap: false };
  try {
    const v = JSON.parse(read(VIEW_KEY) ?? '{}') as Partial<WorkspaceView>;
    return {
      fit: PREVIEW_FITS.includes(v.fit as PreviewFit) ? (v.fit as PreviewFit) : fallback.fit,
      zoom: PREVIEW_ZOOMS.includes(v.zoom as number) ? (v.zoom as number) : fallback.zoom,
      wrap: v.wrap === true,
    };
  } catch {
    return fallback;
  }
}

export const useWorkspaceView = create<WorkspaceView>(() => readView());

function setView(patchView: Partial<WorkspaceView>) {
  useWorkspaceView.setState(patchView);
  write(VIEW_KEY, JSON.stringify(useWorkspaceView.getState()));
}

export function setPreviewFit(fit: PreviewFit) {
  setView({ fit });
}

/** One step in (1), out (-1), or back to 100 % (0). */
export function zoomPreview(direction: 1 | -1 | 0) {
  const current = useWorkspaceView.getState().zoom;
  const i = PREVIEW_ZOOMS.indexOf(current);
  const at = i < 0 ? PREVIEW_ZOOMS.indexOf(1) : i;
  const next = direction === 0 ? 1 : PREVIEW_ZOOMS[Math.max(0, Math.min(PREVIEW_ZOOMS.length - 1, at + direction))];
  setView({ zoom: next });
}

export function setFileWrap(wrap: boolean) {
  setView({ wrap });
}
