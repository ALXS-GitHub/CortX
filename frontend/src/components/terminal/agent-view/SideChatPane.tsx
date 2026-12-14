/**
 * A side chat, as the Claude desktop app has them (`/btw` in Claude Code):
 * a question beside the work, answered by a copy of the conversation so far
 * (`--fork-session`) — what is asked here stays out of the main
 * conversation and its context. One per pane, kept while the pane lives;
 * "New" starts it again from the conversation as it is now.
 *
 * A tab of the side area (`AgentSideArea`), beside the conversation: the
 * same conversation and composer as the agent view, not a sheet over it.
 */
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Loader2, MessagesSquare, RotateCcw } from 'lucide-react';
import { useT } from '@/i18n';
import { AgentViewComposer, type AgentViewComposerHandle } from './AgentViewComposer';
import { PermissionCard } from './AgentViewPrompt';
import { ConversationTurns } from './ConversationTurns';
import { openSideChat, sendPanePrompt, sideChatKey, startPaneAgent, useAgentGuiStore } from './agentGuiStore';
import { takeSideChatQuestion, usePaneSide } from './sideArea';
import { visibleMessages } from './streamJson';
import { TurnActionsContext } from './turnActions';

const NO_SUBAGENTS: Record<string, string> = {};
const NO_COMMANDS: never[] = [];
const NO_AGENTS: { name: string; description: string }[] = [];

/** Within this (CSS px), the conversation is at its bottom and follows what comes. */
const BOTTOM_EPSILON = 3;

export function SideChatPane({ paneKey }: { paneKey: string }) {
  const t = useT().agentPanels.sideChat;
  const key = sideChatKey(paneKey);
  const pane = useAgentGuiStore((s) => s.panes[key]);
  const state = pane?.state;
  const messages = useMemo(() => (state ? visibleMessages(state) : []), [state]);
  const composerRef = useRef<AgentViewComposerHandle>(null);
  const busy = !!state?.busy;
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
  useEffect(() => {
    composerRef.current?.focus();
  }, []);

  // At the bottom, it follows the answer as it comes; scrolled up, it stays.
  const scrollRef = useRef<HTMLDivElement>(null);
  const stuck = useRef(true);
  const follow = () => {
    const el = scrollRef.current;
    if (el && stuck.current) el.scrollTop = el.scrollHeight;
  };
  useLayoutEffect(follow, [messages, busy, state?.permissions.length]);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(follow);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, []);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-border/60 px-4 py-2">
        <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={t.description}>
          {t.description}
        </p>
        {pane?.status === 'starting' && <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" />}
        <button
          type="button"
          onClick={() => void openSideChat(paneKey, true).then((k) => startPaneAgent(k))}
          className="inline-flex h-6 shrink-0 items-center gap-1 rounded-sm border border-border px-2 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          title={t.newHint}
        >
          <RotateCcw className="size-3" />
          {t.new}
        </button>
      </div>
      <div
        ref={scrollRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          stuck.current = el.scrollHeight - el.scrollTop - el.clientHeight <= BOTTOM_EPSILON;
        }}
        className="min-h-0 flex-1 overflow-y-auto"
      >
        <div className="flex flex-col gap-6 px-4 pt-5 pb-4">
          {messages.length === 0 ? (
            <div className="flex flex-col items-center gap-3 px-4 py-12 text-center">
              <span className="grid size-10 place-items-center rounded-lg bg-accent-text/12 text-primary">
                <MessagesSquare className="size-5" />
              </span>
              <p className="font-display text-base font-semibold tracking-tight text-foreground">{t.title}</p>
              <p className="max-w-xs text-sm text-muted-foreground">{t.empty}</p>
            </div>
          ) : (
            // Its prompts are not the conversation's: no copy-edit-rewind on them.
            <TurnActionsContext.Provider value={null}>
              <ConversationTurns messages={messages} live={busy} subagents={NO_SUBAGENTS} />
            </TurnActionsContext.Provider>
          )}
          {pane?.error && <p className="text-xs text-st-blocked">{pane.error}</p>}
        </div>
      </div>
      <div className="shrink-0 space-y-2 px-3 pt-1 pb-3">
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
          // A side chat sends every line as typed: its commands are the conversation's.
          route={() => null}
          onCommand={() => {}}
          queued={state?.queue.length ?? 0}
          agents={NO_AGENTS}
          onTakeBackQueue={async () => null}
        />
      </div>
    </div>
  );
}
