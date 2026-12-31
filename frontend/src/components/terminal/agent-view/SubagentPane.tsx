/**
 * A sub-agent's own conversation, as the Claude desktop app opens it from
 * its row: its prompt, what it read and ran, what it answered — read from
 * its transcript (`<session>/subagents/agent-<id>.jsonl`), again every two
 * seconds while it works. A tab of the workspace (`AgentWorkspace.tsx`), so
 * several can stay open beside the conversation.
 *
 * You can write to it: it reads the message at its next step, and one that
 * is over starts again on it. When Claude Code refuses the message (an older
 * version, an agent it no longer has), Claude can be asked to pass it on.
 * No edit or rewind in there.
 */
import { useEffect, useMemo, useState } from 'react';
import { Bot, Loader2 } from 'lucide-react';
import { useT } from '@/i18n';
import { getSubagentTranscript } from '@/lib/tauri';
import type { AgentMessage } from '@/types';
import { AgentViewComposer } from './AgentViewComposer';
import { messageSubagent, sendPanePrompt, stopPaneTask } from './agentGuiStore';
import { unreadBySubagent, type SentToSubagent } from './conversationModel';
import { ConversationTurns } from './ConversationTurns';
import { useStickToBottom } from './stickToBottom';
import { taskActive, type BackgroundTask } from './streamJson';
import { noteSentToSubagent, useSubagentMessages } from './subagentMessages';
import { setComposerText, TurnActionsContext, type SubagentRef } from './turnActions';
import { subagentTask } from './sideArea';

const NO_SUBAGENTS: Record<string, string> = {};
const NO_COMMANDS: never[] = [];
const NONE_SENT: SentToSubagent[] = [];
/** A finished agent woken by a message: its transcript is read again this long, until its task says it works. */
const WAKE_MS = 30_000;

export function SubagentPane({
  paneKey,
  sessionId,
  subagent,
  tasks,
  agents,
}: {
  paneKey: string;
  sessionId: string | null;
  subagent: SubagentRef;
  tasks: Record<string, BackgroundTask>;
  agents: { name: string; description: string }[];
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
  // Its composer's draft, apart from the pane's.
  const composerKey = `${paneKey}::agent:${agentId}`;
  const sent = useSubagentMessages((s) => s[key] ?? NONE_SENT);
  const [woken, setWoken] = useState(false);
  const [refused, setRefused] = useState<{ text: string; error: string } | null>(null);

  const reading = active || woken;
  useEffect(() => {
    if (!sessionId || !agentId) return;
    let alive = true;
    const read = () =>
      getSubagentTranscript(sessionId, agentId)
        .then((messages) => alive && setState({ key, messages, error: null }))
        .catch((e) => alive && setState({ key, messages: null, error: String(e) }));
    void read();
    if (!reading) return () => void (alive = false);
    const timer = window.setInterval(() => void read(), 2000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [sessionId, agentId, reading, key]);
  useEffect(() => {
    if (!woken) return;
    const timer = window.setTimeout(() => setWoken(false), WAKE_MS);
    return () => window.clearTimeout(timer);
  }, [woken]);

  const messages = state.key === key ? state.messages : null;
  const error = state.key === key ? state.error : null;
  const unread = useMemo(() => unreadBySubagent(sent, messages ?? []), [sent, messages]);
  const shown = useMemo(
    () => [
      ...(messages ?? []),
      ...unread.map(
        (s): AgentMessage => ({
          id: s.id,
          role: 'user',
          timestamp: new Date(s.at).toISOString(),
          parts: [{ type: 'text', text: s.text }],
          isSidechain: false,
          origin: 'human',
        }),
      ),
    ],
    [messages, unread],
  );
  const yours = useMemo(() => sent.map((s) => s.text), [sent]);
  const { scrollRef, onScroll } = useStickToBottom(shown);

  const send = async (text: string): Promise<boolean> => {
    if (!agentId) return false;
    setRefused(null);
    const refusal = await messageSubagent(paneKey, agentId, text);
    if (refusal) {
      setRefused({ text, error: refusal });
      return false;
    }
    noteSentToSubagent(key, text);
    if (!active) setWoken(true);
    return true;
  };
  const passOn = async () => {
    if (!refused || !agentId) return;
    const ok = await sendPanePrompt(paneKey, { text: t.passOnPrompt(subagent.title || t.title, agentId, refused.text), images: [], files: [] });
    if (!ok) return;
    setRefused(null);
    setComposerText(composerKey, '');
  };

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
      <div ref={scrollRef} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto">
        <div className="space-y-5 px-5 py-4">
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
          ) : shown.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t.empty}</p>
          ) : (
            // Its prompts are not the conversation's: no copy-edit-rewind on them.
            <TurnActionsContext.Provider value={null}>
              <ConversationTurns messages={shown} live={active} subagents={NO_SUBAGENTS} asSubagent subagentDone={!active} yours={yours} />
            </TurnActionsContext.Provider>
          )}
          {unread.length > 0 && <p className="-mt-3 text-right text-[11px] text-faint">{active ? t.sentNextStep : t.sent}</p>}
        </div>
      </div>
      {agentId && sessionId && messages !== null && (
        <div className="shrink-0 space-y-2 px-3 pt-1 pb-3">
          {refused && (
            <div className="av-card flex items-start gap-3 rounded-md border border-st-blocked/40 bg-card/70 px-3 py-2 text-xs">
              <div className="min-w-0 flex-1">
                <p className="text-foreground">{t.refused}</p>
                <p className="mt-0.5 break-words text-muted-foreground">{refused.error}</p>
              </div>
              <button
                type="button"
                onClick={() => void passOn()}
                title={t.passOnHint}
                className="inline-flex h-6 shrink-0 items-center rounded-sm border border-border px-2 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                {t.passOn}
              </button>
            </div>
          )}
          <AgentViewComposer
            terminalId={composerKey}
            agentName={t.title}
            working={active}
            locked={false}
            commands={NO_COMMANDS}
            onPanel={() => {}}
            route={() => null}
            onCommand={() => {}}
            queued={0}
            agents={agents}
            onTakeBackQueue={async () => null}
            onSend={send}
            onStop={() => void stopPaneTask(paneKey, agentId)}
            filesFrom={paneKey}
            placeholder={active ? t.write : t.writeDone}
          />
        </div>
      )}
    </div>
  );
}
