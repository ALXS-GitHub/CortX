/**
 * The side area of the agent view (ticket CORT-62), as the Claude desktop
 * app sets panes beside the chat: tabs for the session's facts, the changes
 * to review, the plan, a file, a web preview (`SidePanes.tsx`). Narrow when
 * it lists facts, wider for a diff, a file or a page. In a narrow pane, it
 * lies over the conversation.
 */
import { useMemo, type ComponentType } from 'react';
import { FileText, GitCompareArrows, Globe, Info, ListTodo, X, MessagesSquare } from 'lucide-react';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import type { AgentMessage } from '@/types';
import { AgentSidePanel } from './AgentSidePanel';
import { ChangesPane, FilePane, PlanPane, PreviewPane } from './SidePanes';
import { closeSide, setSideTab, usePaneSide, type SideTab } from './sideArea';
import { SideChatPane } from './SideChatPane';
import { latestPlan } from './sidePaneModel';
import type { GuiAgentState } from './streamJson';

/** The tabs; their labels are `agentPanels.sideArea.tabs`. */
const TABS: { id: SideTab; icon: ComponentType<{ className?: string }> }[] = [
  { id: 'session', icon: Info },
  { id: 'changes', icon: GitCompareArrows },
  { id: 'plan', icon: ListTodo },
  { id: 'file', icon: FileText },
  { id: 'preview', icon: Globe },
  { id: 'chat', icon: MessagesSquare },
];

export function AgentSideArea({
  paneKey,
  state,
  messages,
  busy,
  cwd,
  overlay,
}: {
  paneKey: string;
  state: GuiAgentState;
  messages: AgentMessage[];
  busy: boolean;
  cwd: string;
  overlay: boolean;
}) {
  const t = useT().agentPanels.sideArea;
  const side = usePaneSide(paneKey);
  const plan = useMemo(() => latestPlan(messages), [messages]);
  // The Plan and File tabs only once there is something to show in them.
  // The Plan, File and Side chat tabs only once there is something in them.
  const tabs = TABS.filter((x) =>
    x.id === 'plan' ? !!plan || side.tab === 'plan' : x.id === 'file' ? !!side.file : x.id === 'chat' ? side.chat : true
  );
  const tab = tabs.some((x) => x.id === side.tab) ? side.tab : 'session';
  const dir = state.info.cwd ?? cwd;
  const wide = tab !== 'session';

  return (
    <aside
      className={cn(
        'flex h-full shrink-0 flex-col border-l border-border/60 transition-[width] duration-200',
        wide ? 'w-[min(40rem,55%)]' : 'w-72',
        overlay ? 'absolute top-0 right-0 bottom-0 z-20 max-w-[92%] bg-popover shadow-pop' : 'av-panel bg-card/40 backdrop-blur-sm',
      )}
    >
      <div className="flex h-9 shrink-0 items-center gap-0.5 border-b border-border/60 px-1.5">
        {tabs.map((x) => {
          const Icon = x.icon;
          const active = x.id === tab;
          const label = t.tabs[x.id];
          return (
            <button
              key={x.id}
              type="button"
              onClick={() => setSideTab(paneKey, x.id)}
              className={cn(
                'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-sm px-2 text-xs transition-colors',
                active ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
              )}
              title={label}
            >
              <Icon className="size-3.5" />
              {(active || wide) && <span>{label}</span>}
            </button>
          );
        })}
        {overlay && (
          <button
            type="button"
            onClick={() => closeSide(paneKey, true)}
            className="ml-auto grid size-7 place-items-center rounded-sm text-muted-foreground hover:bg-accent"
            aria-label={t.close}
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>
      {tab === 'session' && <AgentSidePanel paneKey={paneKey} state={state} messages={messages} busy={busy} cwd={cwd} />}
      {tab === 'changes' && <ChangesPane paneKey={paneKey} cwd={dir} busy={busy} />}
      {tab === 'plan' && <PlanPane plan={plan} />}
      {tab === 'file' && <FilePane paneKey={paneKey} path={side.file} />}
      {tab === 'preview' && <PreviewPane paneKey={paneKey} messages={messages} />}
      {tab === 'chat' && <SideChatPane paneKey={paneKey} />}
    </aside>
  );
}
