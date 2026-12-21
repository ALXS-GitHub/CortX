/**
 * What you can do with a prompt of yours in the conversation (ticket
 * CORT-62): copy it, edit it, rewind to before it (`rewind.ts`). Provided by
 * the agent view, used by the user turns.
 */
import { createContext } from 'react';
import type { BackgroundTask } from './streamJson';
import type { RewindMode } from './rewind';
import type { McpApp } from './mcpApps';
import type { AgentDirectory } from './conversationModel';
import type { ViewCommand } from './slashCommands';

export interface TurnActions {
  copy: (text: string) => void;
  /** Rewind the conversation to before the prompt and send the new text instead. */
  edit: (messageId: string, text: string) => Promise<boolean>;
  rewind: (messageId: string, mode: RewindMode) => void;
}

export const TurnActionsContext = createContext<TurnActions | null>(null);

/**
 * Does a `/command` the view's way (a panel, an action, Claude Code's
 * terminal): the button under Claude Code's "/x isn't available in this
 * environment".
 */
export const ViewCommandContext = createContext<{ run: (command: ViewCommand) => void; route: (text: string) => ViewCommand | null } | null>(null);

/** Event the composer of one pane answers (`detail.terminalId`, `detail.text`): put this text in it. */
export const AGENT_VIEW_DRAFT_EVENT = 'cortx:agent-view-draft';

export function setComposerText(terminalId: string, text: string) {
  window.dispatchEvent(new CustomEvent(AGENT_VIEW_DRAFT_EVENT, { detail: { terminalId, text } }));
}

/** Quote this passage at the composer's caret, on lines of its own (`quotes.ts`). */
export function quoteInComposer(terminalId: string, text: string) {
  window.dispatchEvent(new CustomEvent(AGENT_VIEW_DRAFT_EVENT, { detail: { terminalId, text, quote: true } }));
}

/** "Reply" on an image (`src`: a data or blob URL): attached to the message, quoted at the caret. */
export function quoteImageInComposer(terminalId: string, src: string) {
  window.dispatchEvent(new CustomEvent(AGENT_VIEW_DRAFT_EVENT, { detail: { terminalId, quoteImage: src } }));
}

/** Type this text at the composer's caret (a file mention from the workspace's tree). */
export function insertComposerText(terminalId: string, text: string) {
  window.dispatchEvent(new CustomEvent(AGENT_VIEW_DRAFT_EVENT, { detail: { terminalId, text, insert: true } }));
}

/**
 * The tasks still running, by the tool call that started them: a sub-agent
 * sent to the background has its call answered at once, yet works on — its
 * step keeps showing it.
 */
export const RunningTasksContext = createContext<ReadonlyMap<string, BackgroundTask>>(new Map());

/** Which sub-agent to open: its id (its task's), or the tool call that started it. */
export interface SubagentRef {
  agentId: string | null;
  toolUseId: string | null;
  title: string;
}

/** Opens a sub-agent's conversation (a tab of the agent view's workspace). */
export const SubagentOpenerContext = createContext<((ref: SubagentRef) => void) | null>(null);

/** The sub-agents of the conversation shown: titles for their ids and names. */
export const AgentDirectoryContext = createContext<AgentDirectory | null>(null);

/** The sub-agent id an Agent call's result names ("agentId: a1b2…"). */
export function agentIdOf(output: string | undefined): string | null {
  return output ? (/agentId:\s*([\w-]+)/.exec(output)?.[1] ?? null) : null;
}

/**
 * The MCP tools of this pane that bring their own interface (MCP Apps,
 * `mcpApps.ts`), by full tool name, and the pane they run in.
 */
export const McpAppsContext = createContext<{ paneKey: string; apps: Record<string, McpApp> } | null>(null);
