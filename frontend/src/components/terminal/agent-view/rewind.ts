/**
 * Rewinding a conversation to before one of your prompts, or editing it
 * (ticket CORT-62) — what Claude Code's own `/rewind` does, through the
 * Agent SDK's means:
 *
 * - the **conversation**: the session is resumed up to the agent's last
 *   message before the prompt (`--resume-session-at`), in a new session that
 *   branches off there (`--fork-session`) — the original stays as it was;
 * - the **code**: the files go back to their state before the prompt, from
 *   Claude Code's file checkpoint of that prompt (`rewind_files`, keyed by
 *   the prompt's uuid).
 *
 * Pure: which message, where to resume, which checkpoint. Tested in
 * `rewind.test.ts`; the store runs it (`agentGuiStore.rewindPrompt`).
 */
import type { AgentMessage } from '@/types';

export type RewindMode = 'conversation' | 'code' | 'both';

export interface RewindPlan {
  /** Where the prompt is in the messages: everything before stays. */
  index: number;
  /** The prompt's text, to give back to the composer. */
  text: string;
  /** The uuid of the agent's last message before it: where the session resumes. Null: nothing before, a new session. */
  resumeAt: string | null;
  /** The prompt's own uuid: its file checkpoint. Null: not known (yet). */
  checkpoint: string | null;
}

/** The text of a prompt (its text parts). */
export function promptText(m: AgentMessage): string {
  return m.parts
    .map((p) => (p.type === 'text' ? p.text : ''))
    .filter(Boolean)
    .join('\n')
    .trim();
}

/** How to rewind to before the prompt `messageId`, or null when it is not a prompt of these messages. */
export function rewindPlan(messages: readonly AgentMessage[], messageId: string): RewindPlan | null {
  const index = messages.findIndex((m) => m.id === messageId);
  if (index < 0 || messages[index].role !== 'user') return null;
  let resumeAt: string | null = null;
  for (let i = index - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === 'assistant' && !m.isSidechain && m.uuid) {
      resumeAt = m.uuid;
      break;
    }
  }
  return { index, text: promptText(messages[index]), resumeAt, checkpoint: messages[index].uuid ?? null };
}
