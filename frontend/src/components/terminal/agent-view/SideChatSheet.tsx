/**
 * A side chat, as the Claude desktop app has them (`/btw` in Claude Code):
 * a question beside the work, answered by a copy of the conversation so far
 * (`--fork-session`) — what is asked here stays out of the main
 * conversation and its context. One per pane, kept while the pane lives;
 * "New" starts it again from the conversation as it is now.
 */
import { useEffect, useMemo, useRef } from 'react';
import { Loader2, MessagesSquare, RotateCcw } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { AgentViewComposer, type AgentViewComposerHandle } from './AgentViewComposer';
import { PermissionCard } from './AgentViewPrompt';
import { ConversationTurns } from './ConversationTurns';
import { openSideChat, sendPanePrompt, sideChatKey, startPaneAgent, useAgentGuiStore } from './agentGuiStore';
import { visibleMessages } from './streamJson';
import { TurnActionsContext } from './turnActions';

const NO_SUBAGENTS: Record<string, string> = {};
const NO_COMMANDS: never[] = [];
const NO_AGENTS: { name: string; description: string }[] = [];

export function SideChatSheet({
  paneKey,
  open,
  onClose,
  firstQuestion,
}: {
  paneKey: string;
  open: boolean;
  onClose: () => void;
  /** Asked as it opens (`/btw <question>`). */
  firstQuestion: string | null;
}) {
  const key = sideChatKey(paneKey);
  const pane = useAgentGuiStore((s) => s.panes[key]);
  const state = pane?.state;
  const messages = useMemo(() => (state ? visibleMessages(state) : []), [state]);
  const composerRef = useRef<AgentViewComposerHandle>(null);
  const busy = !!state?.busy;

  // Opened: its agent started (a question from `/btw` asked at once, once).
  const asked = useRef<string | null>(null);
  useEffect(() => {
    if (!open) return;
    void openSideChat(paneKey).then((k) => {
      if (firstQuestion && asked.current !== firstQuestion) {
        asked.current = firstQuestion;
        void sendPanePrompt(k, { text: firstQuestion, images: [], files: [] });
        return;
      }
      const p = useAgentGuiStore.getState().panes[k];
      if (p && p.status !== 'running' && p.status !== 'starting') void startPaneAgent(k);
    });
  }, [open, paneKey, firstQuestion]);

  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, state?.streaming]);

  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="flex w-[min(34rem,92vw)] flex-col gap-0 p-0 sm:max-w-none">
        <SheetHeader className="border-b border-border px-5 py-3">
          <SheetTitle className="flex items-center gap-2 text-sm">
            <MessagesSquare className="size-4 text-muted-foreground" />
            Side chat
            {pane?.status === 'starting' && <Loader2 className="size-3.5 animate-spin text-primary" />}
            <button
              type="button"
              onClick={() => void openSideChat(paneKey, true).then((k) => startPaneAgent(k))}
              className="ml-auto inline-flex h-6 items-center gap-1 rounded-sm px-2 text-xs font-normal text-muted-foreground hover:bg-accent hover:text-foreground"
              title="Start again from the conversation as it is now"
            >
              <RotateCcw className="size-3" />
              New
            </button>
          </SheetTitle>
          <SheetDescription className="text-xs">
            Claude knows the conversation so far; what you ask here stays out of it.
          </SheetDescription>
        </SheetHeader>
        <div ref={scrollRef} className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {messages.length === 0 ? (
            <p className="text-sm text-muted-foreground">Ask anything about the work — a question, a check, an idea — without sending Claude off course.</p>
          ) : (
            <TurnActionsContext.Provider value={null}>
              <ConversationTurns messages={messages} live={busy} subagents={NO_SUBAGENTS} />
            </TurnActionsContext.Provider>
          )}
          {pane?.error && <p className="text-xs text-st-blocked">{pane.error}</p>}
        </div>
        <div className="space-y-2 border-t border-border p-3">
          {state?.permissions.map((request) => (
            <PermissionCard key={request.requestId} paneKey={key} request={request} />
          ))}
          <AgentViewComposer
            ref={composerRef}
            terminalId={key}
            agentName="Claude"
            cwd={pane?.cwd}
            working={busy}
            locked={(state?.permissions.length ?? 0) > 0}
            commands={NO_COMMANDS}
            onPanel={() => {}}
            queued={state?.queue.length ?? 0}
            agents={NO_AGENTS}
            onTakeBackQueue={async () => null}
          />
        </div>
      </SheetContent>
    </Sheet>
  );
}
