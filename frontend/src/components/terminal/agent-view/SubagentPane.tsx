/**
 * A sub-agent's own conversation, as the Claude desktop app opens it from
 * its row: its prompt, what it read and ran, what it answered — read from
 * its transcript (`<session>/subagents/agent-<id>.jsonl`), again every two
 * seconds while it works. A tab of the workspace (`AgentWorkspace.tsx`), so
 * several can stay open beside the conversation. Read-only: no edit or
 * rewind in there.
 */
import { useEffect, useState } from 'react';
import { Bot, Loader2 } from 'lucide-react';
import { useT } from '@/i18n';
import { getSubagentTranscript } from '@/lib/tauri';
import type { AgentMessage } from '@/types';
import { ConversationTurns } from './ConversationTurns';
import { taskActive, type BackgroundTask } from './streamJson';
import { TurnActionsContext, type SubagentRef } from './turnActions';
import { subagentTask } from './sideArea';

const NO_SUBAGENTS: Record<string, string> = {};

export function SubagentPane({
  sessionId,
  subagent,
  tasks,
}: {
  sessionId: string | null;
  subagent: SubagentRef;
  tasks: Record<string, BackgroundTask>;
}) {
  const t = useT().agentPanels.subagent;
  const task = subagentTask(subagent, tasks);
  const agentId = subagent.agentId ?? task?.id ?? null;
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
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-border/60 px-4 py-2 text-xs">
        <Bot className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate text-foreground">{subagent.title || t.title}</span>
        <span className="shrink-0 text-muted-foreground">
          {task?.subagentType ? `${task.subagentType} · ` : ''}
          {active ? t.working : t.done}
        </span>
        {active && <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" />}
      </div>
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
    </div>
  );
}
