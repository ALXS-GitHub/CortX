/**
 * The side area of the agent view (ticket CORT-62), as the Claude desktop
 * app arranges panes beside the chat: the session's facts, the changes to
 * review, the plan, a file, a web preview. Which tab each pane shows, the
 * file and the address it shows; open or not (remembered in this browser,
 * as before), and, in a narrow pane, over the conversation.
 */
import { create } from 'zustand';

export type SideTab = 'session' | 'changes' | 'plan' | 'file' | 'preview' | 'chat';

export interface PaneSide {
  tab: SideTab;
  /** The file the File tab shows. */
  file: string | null;
  /** The Changes tab's selected file (repository-relative). */
  changed: string | null;
  /** The Preview tab's address. */
  url: string | null;
  /** In a narrow pane: shown over the conversation. */
  overlay: boolean;
  /** A question for the side chat (`/btw <question>`), asked when it shows; taken once. */
  chatQuestion: string | null;
  /** The side chat was opened in this pane: its tab stays. */
  chat: boolean;
}

const OPEN_KEY = 'cortx.agentPanel.open';

function readOpen(): boolean {
  try {
    return localStorage.getItem(OPEN_KEY) !== 'false';
  } catch {
    return true;
  }
}

function writeOpen(open: boolean) {
  try {
    localStorage.setItem(OPEN_KEY, String(open));
  } catch {
    // Not remembered: fine.
  }
}

const EMPTY: PaneSide = { tab: 'session', file: null, changed: null, url: null, overlay: false, chatQuestion: null, chat: false };

interface SideAreaStore {
  /** Open beside the conversation (wide panes), for every pane. */
  open: boolean;
  panes: Record<string, PaneSide>;
}

export const useSideAreaStore = create<SideAreaStore>(() => ({ open: readOpen(), panes: {} }));

export function paneSide(key: string): PaneSide {
  return useSideAreaStore.getState().panes[key] ?? EMPTY;
}

export function usePaneSide(key: string): PaneSide {
  return useSideAreaStore((s) => s.panes[key] ?? EMPTY);
}

function patch(key: string, fn: (p: PaneSide) => PaneSide, open?: boolean) {
  useSideAreaStore.setState((s) => {
    if (open !== undefined) writeOpen(open);
    return { open: open ?? s.open, panes: { ...s.panes, [key]: fn(s.panes[key] ?? EMPTY) } };
  });
}

/** Show the side area on a tab (opening it), with what it should show. */
export function openSide(key: string, tab: SideTab, what: Partial<Pick<PaneSide, 'file' | 'changed' | 'url'>> = {}) {
  patch(key, (p) => ({ ...p, ...what, tab, overlay: true }), true);
}

/** Show the side chat beside the conversation, a question to ask in it if any (`/btw …`). */
export function openSideChatTab(key: string, question: string | null = null) {
  patch(key, (p) => ({ ...p, tab: 'chat', overlay: true, chat: true, chatQuestion: question ?? p.chatQuestion }), true);
}

/** The side chat's pending question, taken (asked once). */
export function takeSideChatQuestion(key: string): string | null {
  const question = paneSide(key).chatQuestion;
  if (question) patch(key, (p) => ({ ...p, chatQuestion: null }));
  return question;
}

export function setSideTab(key: string, tab: SideTab) {
  patch(key, (p) => ({ ...p, tab }));
}

export function setSideUrl(key: string, url: string | null) {
  patch(key, (p) => ({ ...p, url }));
}

export function setSideChanged(key: string, changed: string | null) {
  patch(key, (p) => ({ ...p, changed }));
}

/** The header's button: open or close (over the conversation in a narrow pane). */
export function toggleSide(key: string, narrow: boolean) {
  if (narrow) patch(key, (p) => ({ ...p, overlay: !p.overlay }));
  else patch(key, (p) => p, !useSideAreaStore.getState().open);
}

export function closeSide(key: string, narrow: boolean) {
  if (narrow) patch(key, (p) => ({ ...p, overlay: false }));
  else patch(key, (p) => p, false);
}
