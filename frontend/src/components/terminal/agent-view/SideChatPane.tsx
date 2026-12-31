/**
 * A side chat, as the Claude desktop app has them (`/btw` in Claude Code):
 * a question beside the work, answered by a copy of the conversation so far
 * (`--fork-session`) — what is asked here stays out of the main
 * conversation and its context. One per pane, kept while the pane lives;
 * "New" starts it again from the conversation as it is now.
 *
 * A tab of the workspace, beside the conversation (`SideConversation.tsx`),
 * not a sheet over it.
 */
import { useEffect } from 'react';
import { Loader2, MessagesSquare, RotateCcw } from 'lucide-react';
import { useT } from '@/i18n';
import { SideConversation } from './SideConversation';
import { openSideChat, sendPanePrompt, sideChatKey, startPaneAgent, useAgentGuiStore } from './agentGuiStore';
import { takeSideChatQuestion, usePaneSide } from './sideArea';

export function SideChatPane({ paneKey }: { paneKey: string }) {
  const t = useT().agentPanels.sideChat;
  const key = sideChatKey(paneKey);
  const starting = useAgentGuiStore((s) => s.panes[key]?.status === 'starting');
  const question = usePaneSide(paneKey).chatQuestion;

  // Shown: its agent started; a question from `/btw` asked at once, once.
  useEffect(() => {
    const asked = takeSideChatQuestion(paneKey);
    void openSideChat(paneKey).then((k) => {
      if (asked) {
        void sendPanePrompt(k, { text: asked, images: [], files: [] });
        return;
      }
      const p = useAgentGuiStore.getState().panes[k];
      if (p && p.status !== 'running' && p.status !== 'starting') void startPaneAgent(k);
    });
  }, [paneKey, question]);

  return (
    <SideConversation
      agentKey={key}
      icon={MessagesSquare}
      title={t.title}
      empty={t.empty}
      header={
        <>
          <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={t.description}>
            {t.description}
          </p>
          {starting && <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" />}
          <button
            type="button"
            onClick={() => void openSideChat(paneKey, true).then((k) => startPaneAgent(k))}
            className="inline-flex h-6 shrink-0 items-center gap-1 rounded-sm border border-border px-2 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            title={t.newHint}
          >
            <RotateCcw className="size-3" />
            {t.new}
          </button>
        </>
      }
    />
  );
}
