import { useAppStore } from '@/stores/appStore';
import { useTerminalLayoutStore } from '@/stores/terminalLayoutStore';
import { voiceHeldNow } from './orchestrator';
import { allWindowLeaves } from './terminalLayout';

/**
 * Whether what is read of a pane's answers is settled elsewhere
 * (`orchestratorHost.ts`): the orchestrator, and the session you talk to,
 * silent unless you asked for its answers (Settings > Orchestrator).
 */
export function readByEar(terminalId: string): boolean {
  const o = useAppStore.getState().settings?.orchestrator;
  const leaf = allWindowLeaves(useTerminalLayoutStore.getState().doc.window).find((l) => l.leaf.terminalId === terminalId)?.leaf;
  if (!leaf) return false;
  if (leaf.role === 'orchestrator') return o?.enabled === true && o.speak !== false;
  return voiceHeldNow()?.leaf === leaf.id;
}
