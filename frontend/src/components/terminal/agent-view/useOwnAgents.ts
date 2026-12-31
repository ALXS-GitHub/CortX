import { useAgentGuiStore } from './agentGuiStore';
import { ownAgentKey, ownAgentTitle } from './ownAgents';
import type { WorkTab } from './sideArea';

export interface OwnAgentStatus {
  id: string;
  title: string | null;
  busy: boolean;
  /** It waits on a permission or a question. */
  asks: boolean;
}

/** How a pane's own agents are doing. */
export function useOwnAgents(paneKey: string, tabs: readonly WorkTab[]): OwnAgentStatus[] {
  // As text: the view renders again when one of these changes, not at each word they write.
  const found = useAgentGuiStore((s) =>
    JSON.stringify(
      tabs.flatMap((tab) => {
        const pane = tab.kind === 'own' ? s.panes[ownAgentKey(paneKey, tab.id)] : undefined;
        if (!pane) return [];
        const asks = pane.state.permissions.length > 0;
        const busy = !asks && (pane.status === 'starting' || pane.state.busy);
        return [{ id: tab.id, title: ownAgentTitle(pane.state.messages), busy, asks }];
      })
    )
  );
  return JSON.parse(found) as OwnAgentStatus[];
}
