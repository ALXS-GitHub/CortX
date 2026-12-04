/**
 * Work an agent left running after its turn — a background sub-agent, shell
 * or monitor. Its phase stays "waiting for you" (the turn is over, it is your
 * move), and its dot gets a turning ring: something still goes on.
 *
 * - Claude Code in a terminal: the backend reads it off its live registry
 *   (`backgroundWork`: still `busy`, the turn over).
 * - A pane in GUI mode: its own background tasks (`agentGuiStore`).
 */
import { useTerminalAgentsStore } from '../agentsStore';
import { useAgentGuiStore } from './agentGuiStore';
import { taskActive } from './streamJson';

export interface BackgroundWork {
  /** How many tasks run (0 when only "something" is known, from a terminal agent). */
  count: number;
  /** What the first one does, when known. */
  first: string | null;
}

export function useBackgroundWork(terminalId: string | undefined): BackgroundWork | null {
  const fromTerminal = useTerminalAgentsStore((s) => (terminalId ? s.agents.get(terminalId)?.backgroundWork === true : false));
  const gui = useAgentGuiStore((s) => {
    const pane = terminalId ? s.panes[terminalId] : undefined;
    if (!pane) return null;
    const running = Object.values(pane.state.tasks).filter((t) => taskActive(t) && !t.ambient);
    return running.length ? `${running.length}\u0000${running[0].description || running[0].summary || ''}` : null;
  });
  if (gui) {
    const [count, first] = gui.split('\u0000');
    return { count: Number(count), first: first || null };
  }
  return fromTerminal ? { count: 0, first: null } : null;
}

/** The tooltip line for it. */
export function backgroundWorkLabel(w: BackgroundWork): string {
  const n = w.count > 1 ? `${w.count} tasks running` : w.count === 1 ? '1 task running' : 'Work running';
  return `${n} in the background${w.first ? ` (${w.first})` : ''}`;
}
