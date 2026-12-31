/**
 * The agents you start yourself beside a conversation (the workspace's "+" ›
 * New agent): each a Claude Code of its own, in a tab of its own, that works
 * while the main conversation goes on. Pure, tested in `ownAgents.test.ts`.
 */
import type { AgentMessage } from '@/types';
import { untagDictated } from './dictationText.ts';

/** After the pane's key: `agentGuiStore` treats these as the pane's side agents. */
const SUFFIX = '::side:';

/** The key of a pane's own agent, from its tab's id (`own:3`). */
export function ownAgentKey(paneKey: string, tabId: string): string {
  return `${paneKey}${SUFFIX}${tabId.replace(/^own:/, '')}`;
}

/** A tab id no other tab has. */
export function nextOwnTab(ids: readonly string[]): string {
  const used = ids.map((id) => Number(/^own:(\d+)$/.exec(id)?.[1] ?? 0));
  return `own:${Math.max(0, ...used) + 1}`;
}

const textsOf = (m: AgentMessage) => m.parts.flatMap((p) => (p.type === 'text' && p.text.trim() ? [p.text.trim()] : []));

/** What it was first asked, in full. */
export function firstAsked(messages: readonly AgentMessage[]): string | null {
  for (const m of messages) {
    if (m.role !== 'user') continue;
    const text = untagDictated(textsOf(m).join('\n\n')).text.trim();
    if (text) return text;
  }
  return null;
}

/** Its tab's title: the start of what it was asked. */
export function ownAgentTitle(messages: readonly AgentMessage[]): string | null {
  const asked = firstAsked(messages)?.replace(/\s+/g, ' ');
  if (!asked) return null;
  return asked.length > 60 ? `${asked.slice(0, 59).trimEnd()}…` : asked;
}

/** Its last words since your last message: the answer to bring to the main conversation. */
export function lastAnswer(messages: readonly AgentMessage[]): string | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === 'user' && textsOf(m).length > 0) return null;
    if (m.role !== 'assistant') continue;
    const said = textsOf(m);
    if (said.length > 0) return said[said.length - 1];
  }
  return null;
}
