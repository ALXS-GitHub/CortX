import { create } from 'zustand';
import type { SentToSubagent } from './conversationModel';

/**
 * What you wrote to each sub-agent from its conversation, by session and
 * agent: shown as yours, and at once — its transcript has it only once the
 * agent read it. Kept while CortX runs.
 */
export const useSubagentMessages = create<Record<string, SentToSubagent[]>>(() => ({}));

export function noteSentToSubagent(key: string, text: string) {
  useSubagentMessages.setState((s) => ({ [key]: [...(s[key] ?? []), { id: `sent:${crypto.randomUUID()}`, text, at: Date.now() }] }));
}
