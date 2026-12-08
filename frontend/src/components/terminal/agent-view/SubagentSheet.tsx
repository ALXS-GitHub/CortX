/**
 * A sub-agent's own conversation, as the Claude desktop app opens it from
 * its row: its prompt, what it read and ran, what it answered — read from
 * its transcript (`<session>/subagents/agent-<id>.jsonl`), again every two
 * seconds while it works. Read-only: no edit or rewind in there.
 */
import { useEffect, useState } from 'react';
import { Bot, Loader2 } from 'lucide-react';
import { useT } from '@/i18n';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { getSubagentTranscript } from '@/lib/tauri';
import type { AgentMessage } from '@/types';
import { ConversationTurns } from './ConversationTurns';
import { taskActive, type BackgroundTask } from './streamJson';
import { TurnActionsContext, type SubagentRef } from './turnActions';

const NO_SUBAGENTS: Record<string, string> = {};

export function SubagentSheet({
  sessionId,
  subagent,
  tasks,
  onClose,
}: {
  sessionId: string | null;
  subagent: SubagentRef | null;
  tasks: Record<string, BackgroundTask>;
  onClose: () => void;
}) {
  const t = useT().agentPanels.subagent;
  // The sub-agent's task: by its id, or by the call that started it.
  const task =
    subagent &&
    ((subagent.agentId && tasks[subagent.agentId]) ||
      Object.values(tasks).find((t) => t.toolUseId && t.toolUseId === subagent.toolUseId) ||
      null);
  const agentId = subagent?.agentId ?? task?.id ?? null;
  const active = !!task && taskActive(task);
  const [state, setState] = useState<{ key: string; messages: AgentMessage[] | null; error: string | null }>({
    key: '',
    messages: null,
    error: null,
  });
  const key = `${sessionId}:${agentId}`;

  useEffect(() => {
    if (!sessionId || !agentId) return;
    let alive = true;
    const read = () =>
      getSubagentTranscript(sessionId, agentId)
        .then((messages) => alive && setState({ key, messages, error: null }))
        .catch((e) => alive && setState({ key, messages: null, error: String(e) }));
    void read();
    if (!active) return () => void (alive = false);
    const timer = window.setInterval(() => void read(), 2000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [sessionId, agentId, active, key]);

  const messages = state.key === key ? state.messages : null;
  const error = state.key === key ? state.error : null;

  return (
    // Not modal: the conversation behind it still scrolls, and a click
    // there does not close it (its X or Esc does).
    <Sheet open={!!subagent} onOpenChange={(open) => !open && onClose()} modal={false}>
      <SheetContent
        side="right"
        className="flex w-[min(42rem,92vw)] flex-col gap-0 p-0 sm:max-w-none"
        onInteractOutside={(e) => e.preventDefault()}
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <SheetHeader className="border-b border-border px-5 py-3">
          <SheetTitle className="flex items-center gap-2 text-sm">
            <Bot className="size-4 text-muted-foreground" />
            <span className="truncate">{subagent?.title || t.title}</span>
            {active && <Loader2 className="size-3.5 animate-spin text-primary" />}
          </SheetTitle>
          <SheetDescription className="text-xs">
            {task?.subagentType ? `${task.subagentType} · ` : ''}
            {active ? t.working : t.done}
          </SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {!agentId ? (
            <p className="text-sm text-muted-foreground">{t.unknown}</p>
          ) : !sessionId ? (
            <p className="text-sm text-muted-foreground">{t.noSession}</p>
          ) : error ? (
            <p className="text-sm text-st-blocked">{error}</p>
          ) : messages === null ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> {t.reading}
            </p>
          ) : messages.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t.empty}</p>
          ) : (
            // Its prompts are not yours: no copy-edit-rewind on them.
            <TurnActionsContext.Provider value={null}>
              <ConversationTurns messages={messages} live={active} subagents={NO_SUBAGENTS} asSubagent subagentDone={!active} />
            </TurnActionsContext.Provider>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
