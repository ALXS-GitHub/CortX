/**
 * An agent of its own beside the main conversation, in a tab of the
 * workspace: the side chat (`SideChatPane.tsx`), an agent you started
 * yourself (`OwnAgentPane.tsx`). The same conversation and composer as the
 * agent view, its permission requests over the composer.
 */
import { useEffect, useMemo, useRef, type ComponentType, type ReactNode } from 'react';
import { AgentViewComposer, type AgentViewComposerHandle } from './AgentViewComposer';
import { PermissionCard } from './AgentViewPrompt';
import { ConversationTurns } from './ConversationTurns';
import { useAgentGuiStore } from './agentGuiStore';
import { useStickToBottom } from './stickToBottom';
import { visibleMessages } from './streamJson';
import { SubagentOpenerContext, TurnActionsContext } from './turnActions';

const NO_SUBAGENTS: Record<string, string> = {};
const NO_COMMANDS: never[] = [];
const NO_AGENTS: { name: string; description: string }[] = [];

export function SideConversation({
  agentKey,
  header,
  icon: Icon,
  title,
  empty,
  setup,
  agents = NO_AGENTS,
  placeholder,
}: {
  agentKey: string;
  header: ReactNode;
  icon: ComponentType<{ className?: string }>;
  title: string;
  empty: string;
  /** What to choose before its first message, over the composer. */
  setup?: ReactNode;
  agents?: { name: string; description: string }[];
  /** The composer's hint before the first message. */
  placeholder?: string;
}) {
  const pane = useAgentGuiStore((s) => s.panes[agentKey]);
  const state = pane?.state;
  const messages = useMemo(() => (state ? visibleMessages(state) : []), [state]);
  const composerRef = useRef<AgentViewComposerHandle>(null);
  const busy = !!state?.busy;
  useEffect(() => {
    composerRef.current?.focus();
  }, []);
  const { scrollRef, onScroll } = useStickToBottom(state);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-border/60 px-4 py-2">{header}</div>
      <div ref={scrollRef} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex flex-col gap-6 px-4 pt-5 pb-4">
          {messages.length === 0 ? (
            <div className="flex flex-col items-center gap-3 px-4 py-12 text-center">
              <span className="grid size-10 place-items-center rounded-lg bg-accent-text/12 text-primary">
                <Icon className="size-5" />
              </span>
              <p className="font-display text-base font-semibold tracking-tight text-foreground">{title}</p>
              <p className="max-w-xs text-sm text-muted-foreground">{empty}</p>
            </div>
          ) : (
            // Its prompts and sub-agents are not the main conversation's: no
            // copy-edit-rewind on the first, no tab for the others.
            <TurnActionsContext.Provider value={null}>
              <SubagentOpenerContext.Provider value={null}>
                <ConversationTurns messages={messages} live={busy} subagents={state?.subagents ?? NO_SUBAGENTS} />
              </SubagentOpenerContext.Provider>
            </TurnActionsContext.Provider>
          )}
          {pane?.error && <p className="text-xs whitespace-pre-wrap text-st-blocked">{pane.error}</p>}
        </div>
      </div>
      <div className="shrink-0 space-y-2 px-3 pt-1 pb-3">
        {messages.length === 0 && setup}
        {state?.permissions.map((request) => (
          <PermissionCard key={request.requestId} paneKey={agentKey} request={request} />
        ))}
        <AgentViewComposer
          ref={composerRef}
          terminalId={agentKey}
          agentName="Claude"
          cwd={pane?.cwd}
          working={busy}
          locked={(state?.permissions.length ?? 0) > 0}
          commands={NO_COMMANDS}
          onPanel={() => {}}
          // It sends every line as typed: the commands are the main conversation's.
          route={() => null}
          onCommand={() => {}}
          queued={state?.queue.length ?? 0}
          agents={agents}
          onTakeBackQueue={async () => null}
          placeholder={messages.length === 0 && !busy ? placeholder : undefined}
        />
      </div>
    </div>
  );
}
