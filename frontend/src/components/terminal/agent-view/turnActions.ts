/**
 * What you can do with a prompt of yours in the conversation (ticket
 * CORT-62): copy it, edit it, rewind to before it (`rewind.ts`). Provided by
 * the agent view, used by the user turns.
 */
import { createContext } from 'react';
import type { BackgroundTask } from './streamJson';
import type { RewindMode } from './rewind';

export interface TurnActions {
  copy: (text: string) => void;
  /** Rewind the conversation to before the prompt and send the new text instead. */
  edit: (messageId: string, text: string) => Promise<boolean>;
  rewind: (messageId: string, mode: RewindMode) => void;
}

export const TurnActionsContext = createContext<TurnActions | null>(null);

/** Event the composer of one pane answers (`detail.terminalId`, `detail.text`): put this text in it. */
export const AGENT_VIEW_DRAFT_EVENT = 'cortx:agent-view-draft';

export function setComposerText(terminalId: string, text: string) {
  window.dispatchEvent(new CustomEvent(AGENT_VIEW_DRAFT_EVENT, { detail: { terminalId, text } }));
}

/**
 * The tasks still running, by the tool call that started them: a sub-agent
 * sent to the background has its call answered at once, yet works on — its
 * step keeps showing it.
 */
export const RunningTasksContext = createContext<ReadonlyMap<string, BackgroundTask>>(new Map());
