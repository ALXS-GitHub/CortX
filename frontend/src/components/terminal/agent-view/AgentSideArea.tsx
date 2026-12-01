/**
 * The side area of the agent view (ticket CORT-62), as the Claude desktop
 * app sets panes beside the chat: tabs for the session's facts, the changes
 * to review, the plan, a file, a web preview (`SidePanes.tsx`). Narrow when
 * it lists facts, wider for a diff, a file or a page. In a narrow pane, it
 * lies over the conversation.
 */
import { useMemo, type ComponentType } from 'react';
import { FileText, GitCompareArrows, Globe, Info, ListTodo, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { AgentMessage } from '@/types';
import { AgentSidePanel } from './AgentSidePanel';
import { ChangesPane, FilePane, PlanPane, PreviewPane } from './SidePanes';
import { closeSide, setSideTab, usePaneSide, type SideTab } from './sideArea';
import { latestPlan } from './sidePaneModel';
import type { GuiAgentState } from './streamJson';

const TABS: { id: SideTab; label: string; icon: ComponentType<{ className?: string }> }[] = [
  { id: 'session', label: 'Session', icon: Info },
  { id: 'changes', label: 'Changes', icon: GitCompareArrows },
  { id: 'plan', label: 'Plan', icon: ListTodo },
  { id: 'file', label: 'File', icon: FileText },
  { id: 'preview', label: 'Preview', icon: Globe },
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
  const side = usePaneSide(paneKey);
  const plan = useMemo(() => latestPlan(messages), [messages]);
  // The Plan and File tabs only once there is something to show in them.
  const tabs = TABS.filter((t) => (t.id === 'plan' ? !!plan || side.tab === 'plan' : t.id === 'file' ? !!side.file : true));
  const tab = tabs.some((t) => t.id === side.tab) ? side.tab : 'session';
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
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = t.id === tab;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSideTab(paneKey, t.id)}
              className={cn(
                'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-sm px-2 text-xs transition-colors',
                active ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
              )}
              title={t.label}
            >
              <Icon className="size-3.5" />
              {(active || wide) && <span>{t.label}</span>}
            </button>
          );
        })}
        {overlay && (
          <button
            type="button"
            onClick={() => closeSide(paneKey, true)}
            className="ml-auto grid size-7 place-items-center rounded-sm text-muted-foreground hover:bg-accent"
            aria-label="Close the side area"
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
    </aside>
  );
}
