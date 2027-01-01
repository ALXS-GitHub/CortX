import { useAppStore } from '@/stores/appStore';
import { useTerminalLayoutStore } from '@/stores/terminalLayoutStore';
import { voiceHeldNow } from './orchestrator';
import { allWindowLeaves } from './terminalLayout';

/** Whether a pane's answers are already read aloud by `orchestratorHost.ts`: the session you talk to, the orchestrator. */
export function readByEar(terminalId: string): boolean {
  const o = useAppStore.getState().settings?.orchestrator;
  const leaf = allWindowLeaves(useTerminalLayoutStore.getState().doc.window).find((l) => l.leaf.terminalId === terminalId)?.leaf;
  if (!leaf) return false;
  if (leaf.role === 'orchestrator') return o?.enabled === true && o.speak !== false;
  return voiceHeldNow()?.leaf === leaf.id && (o?.directSpeech ?? 'reply') !== 'off';
}
