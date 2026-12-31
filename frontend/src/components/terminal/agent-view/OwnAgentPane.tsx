/**
 * An agent you start yourself beside the conversation (`ownAgents.ts`), in a
 * tab of the workspace: before its first message, what it starts from (a
 * blank page, or a copy of the conversation) and as which agent; then its
 * conversation, that you go on with. Its answer goes to the main
 * conversation when you say so, through the composer.
 */
import { useEffect } from 'react';
import { BotMessageSquare, CornerUpLeft, Loader2 } from 'lucide-react';
import { useT } from '@/i18n';
import { Segmented } from '@/components/ui/Segmented';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SideConversation } from './SideConversation';
import { openOwnAgent, setOwnAgentStart, useAgentGuiStore } from './agentGuiStore';
import { firstAsked, lastAnswer, ownAgentKey, ownAgentTitle } from './ownAgents';
import { insertComposerText } from './turnActions';

/** The select's value for "no agent in particular" (Radix refuses an empty one). */
const PLAIN = '-';

export function OwnAgentPane({
  paneKey,
  tabId,
  sessionId,
  agents,
}: {
  paneKey: string;
  tabId: string;
  /** The main conversation's session, to start from a copy of it. */
  sessionId: string | null;
  agents: { name: string; description: string }[];
}) {
  const t = useT().agentPanels.ownAgent;
  const key = ownAgentKey(paneKey, tabId);
  useEffect(() => openOwnAgent(paneKey, key), [paneKey, key]);
  const pane = useAgentGuiStore((s) => s.panes[key]);
  const messages = pane?.state.messages ?? [];
  const working = pane?.status === 'starting' || !!pane?.state.busy;
  const answer = working ? null : lastAnswer(messages);
  const agent = pane?.agent ?? null;

  return (
    <SideConversation
      agentKey={key}
      icon={BotMessageSquare}
      title={t.title}
      empty={t.empty}
      agents={agents}
      placeholder={t.placeholder}
      header={
        <>
          <BotMessageSquare className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate text-xs text-foreground">{ownAgentTitle(messages) ?? t.title}</span>
          {agent && <span className="shrink-0 text-xs text-muted-foreground">{agent}</span>}
          {working && <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" />}
          {answer && (
            <button
              type="button"
              onClick={() => insertComposerText(paneKey, t.report(firstAsked(messages) ?? '', answer))}
              title={t.bringHint}
              className="inline-flex h-6 shrink-0 items-center gap-1 rounded-sm border border-border px-2 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <CornerUpLeft className="size-3" />
              {t.bring}
            </button>
          )}
        </>
      }
      setup={
        !working && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-1 text-xs text-muted-foreground">
            {sessionId && (
              <div className="flex items-center gap-1.5">
                {t.startsFrom}
                <Segmented
                  size="sm"
                  value={pane?.fork ? 'copy' : 'blank'}
                  onChange={(v) => setOwnAgentStart(key, { from: v === 'copy' ? sessionId : null })}
                  options={[
                    { value: 'blank', label: t.blank, title: t.blankHint },
                    { value: 'copy', label: t.copy, title: t.copyHint },
                  ]}
                />
              </div>
            )}
            {agents.length > 0 && (
              <div className="flex min-w-0 items-center gap-1.5">
                {t.as}
                <Select value={agent ?? PLAIN} onValueChange={(v) => setOwnAgentStart(key, { agent: v === PLAIN ? null : v })}>
                  <SelectTrigger className="h-7 max-w-48 text-xs" aria-label={t.as}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={PLAIN}>Claude</SelectItem>
                    {agents.map((a) => (
                      <SelectItem key={a.name} value={a.name} title={a.description}>
                        {a.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
        )
      }
    />
  );
}
