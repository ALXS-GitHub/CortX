/**
 * The workspace of the agent view (ticket CORT-62), as the Claude desktop
 * app has a second, wide panel beside the chat: tabs opened from its "+"
 * menu — the changes to review, the project's files, the side chat (`/btw`),
 * agents you start yourself, the background tasks, the plan, a web preview —
 * and a sub-agent's own conversation, opened from its row. Apart from the activity panel (the
 * session's facts, `AgentSideArea.tsx`): what you work on here, what you
 * glance at there.
 *
 * Resizable from its left edge (the width is remembered), it can fill the
 * view; in a narrow pane it lies over the conversation.
 */
import { useMemo, useRef, useState, type ComponentType } from 'react';
import {
  Bot,
  BotMessageSquare,
  FolderTree,
  GitCompareArrows,
  Globe,
  ListTodo,
  Loader2,
  Maximize2,
  MessagesSquare,
  Minimize2,
  PanelRightClose,
  Plus,
  Workflow,
  X,
} from 'lucide-react';
import { ask } from '@tauri-apps/plugin-dialog';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import type { AgentMessage } from '@/types';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { BackgroundTaskList } from './BackgroundTasks';
import { closeOwnAgent } from './agentGuiStore';
import { FilesPane } from './FilesPane';
import { OwnAgentPane } from './OwnAgentPane';
import { ownAgentKey } from './ownAgents';
import { useOwnAgents } from './useOwnAgents';
import { SideChatPane } from './SideChatPane';
import { ChangesPane, PlanPane, PreviewPane } from './SidePanes';
import { SubagentPane } from './SubagentPane';
import {
  clearWorkMenuRequest,
  closeWorkTab,
  openOwnAgentTab,
  openSideChatTab,
  openWork,
  setWorkFull,
  setWorkTab,
  setWorkWidth,
  subagentTask,
  toggleWork,
  usePaneSide,
  useSideAreaStore,
  WORK_KEYS,
  WORK_MENU,
  type WorkKind,
  type WorkTab,
} from './sideArea';
import { latestPlan } from './sidePaneModel';
import { taskActive, type GuiAgentState } from './streamJson';

const NO_AGENTS: { name: string; description: string }[] = [];

type MenuKind = (typeof WORK_MENU)[number];

const ICONS: Record<WorkKind, ComponentType<{ className?: string }>> = {
  changes: GitCompareArrows,
  files: FolderTree,
  plan: ListTodo,
  preview: Globe,
  chat: MessagesSquare,
  own: BotMessageSquare,
  tasks: Workflow,
  agent: Bot,
};

/** The conversation keeps at least this much room beside the workspace (CSS px). */
const CONVERSATION_MIN = 360;
const WORKSPACE_MIN = 320;

function open(paneKey: string, kind: MenuKind) {
  if (kind === 'chat') openSideChatTab(paneKey);
  else if (kind === 'own') openOwnAgentTab(paneKey);
  else openWork(paneKey, kind);
}

/** The "+" menu: what the workspace can show, each with its key. */
function AddMenu({ paneKey, request, compact }: { paneKey: string; request: number; compact?: boolean }) {
  const t = useT().agentPanels.workspace;
  const [menuOpen, setMenuOpen] = useState(false);
  // Its shortcut bumps `request` (0: none waiting): the menu opens, also when
  // the workspace itself opens with it.
  const [seen, setSeen] = useState(0);
  if (seen !== request) {
    setSeen(request);
    if (request > 0) setMenuOpen(true);
  }
  const onOpenChange = (next: boolean) => {
    setMenuOpen(next);
    if (!next) clearWorkMenuRequest(paneKey);
  };
  return (
    <DropdownMenu open={menuOpen} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={cn(
            'grid size-7 shrink-0 place-items-center rounded-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground',
            compact && 'size-6',
          )}
          title={t.add}
          aria-label={t.add}
        >
          <Plus className="size-3.5" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="w-60"
        // What it opened keeps the focus (a chat's field), not the "+".
        onCloseAutoFocus={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          if (e.ctrlKey || e.metaKey || e.altKey) return;
          const kind = WORK_MENU.find((k) => WORK_KEYS[k].toLowerCase() === e.key.toLowerCase());
          if (!kind) return;
          e.preventDefault();
          onOpenChange(false);
          open(paneKey, kind);
        }}
      >
        {WORK_MENU.map((kind, i) => {
          const Icon = ICONS[kind];
          return (
            <div key={kind} className="contents">
              {i === 2 && <DropdownMenuSeparator />}
              <DropdownMenuItem onSelect={() => open(paneKey, kind)} className="gap-2 text-xs">
                <Icon className="size-3.5" />
                {t.tabs[kind]}
                <DropdownMenuShortcut>{WORK_KEYS[kind]}</DropdownMenuShortcut>
              </DropdownMenuItem>
            </div>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Drag the workspace's left edge; a double-click goes back to its default width. */
function ResizeEdge({ width, max, zoom }: { width: number; max: number; zoom: number }) {
  const t = useT().agentPanels.workspace;
  const start = useRef<{ x: number; width: number } | null>(null);
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      title={t.resize}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { x: e.clientX, width };
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        // The row is zoomed: pointer moves are in its unzoomed pixels.
        const next = start.current.width + (start.current.x - e.clientX) / zoom;
        setWorkWidth(Math.max(WORKSPACE_MIN, Math.min(max, next)));
      }}
      onPointerUp={() => (start.current = null)}
      onPointerCancel={() => (start.current = null)}
      onDoubleClick={() => setWorkWidth(null)}
      className="absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize after:absolute after:inset-y-0 after:left-1 after:w-px after:bg-transparent after:transition-colors hover:after:bg-accent-text/60"
    />
  );
}

export function AgentWorkspace({
  paneKey,
  state,
  messages,
  busy,
  cwd,
  sessionId,
  overlay,
  rowWidth,
  zoom,
}: {
  paneKey: string;
  state: GuiAgentState | null;
  messages: AgentMessage[];
  busy: boolean;
  cwd: string;
  sessionId: string | null;
  /** A narrow pane: over the conversation. */
  overlay: boolean;
  /** The room the conversation and the workspace share (CSS px, in the view's zoom). */
  rowWidth: number;
  /** The view's zoom (the row it sits in is zoomed). */
  zoom: number;
}) {
  const t = useT().agentPanels.workspace;
  const side = usePaneSide(paneKey);
  const stored = useSideAreaStore((s) => s.width);
  const plan = useMemo(() => latestPlan(messages), [messages]);
  const tasks = useMemo(() => state?.tasks ?? {}, [state?.tasks]);
  const dir = state?.info.cwd ?? cwd;
  const max = Math.max(WORKSPACE_MIN, rowWidth - CONVERSATION_MIN);
  const width = Math.round(Math.max(WORKSPACE_MIN, Math.min(max, stored ?? Math.min(640, rowWidth * 0.5))));
  const active = side.tabs.find((x) => x.id === side.active) ?? null;
  const full = side.full && !overlay;

  const own = useOwnAgents(paneKey, side.tabs);
  const close = async (tab: WorkTab) => {
    if (tab.kind === 'own') {
      const agent = own.find((a) => a.id === tab.id);
      // Closing it stops it: asked first while it works or waits for you.
      if (agent && (agent.busy || agent.asks) && !(await ask(t.closeOwn, { title: t.closeOwnTitle, kind: 'warning' }))) return;
      void closeOwnAgent(ownAgentKey(paneKey, tab.id));
    }
    closeWorkTab(paneKey, tab.id);
  };

  const label = (tab: WorkTab) =>
    tab.kind === 'agent' ? tab.agent?.title || t.agent : ((tab.kind === 'own' && own.find((a) => a.id === tab.id)?.title) || t.tabs[tab.kind]);
  const asks = (tab: WorkTab) => tab.kind === 'own' && !!own.find((a) => a.id === tab.id)?.asks;
  const working = (tab: WorkTab) => {
    if (tab.kind === 'own') return !!own.find((a) => a.id === tab.id)?.busy;
    if (tab.kind === 'agent' && tab.agent) {
      const task = subagentTask(tab.agent, tasks);
      return !!task && taskActive(task);
    }
    if (tab.kind === 'tasks') return Object.values(tasks).some((x) => !x.ambient && taskActive(x));
    return false;
  };

  return (
    <section
      className={cn(
        'flex h-full min-w-0 flex-col',
        overlay
          ? 'av-panel-float absolute inset-0 z-20 bg-popover backdrop-blur-xl shadow-pop'
          : full
            ? 'flex-1'
            : 'av-panel relative shrink-0 border-l border-border/60 bg-card/40 backdrop-blur-sm',
      )}
      style={overlay || full ? undefined : { width }}
      aria-label={t.title}
    >
      {!overlay && !full && <ResizeEdge width={width} max={max} zoom={zoom} />}
      <div className="flex h-9 shrink-0 items-center gap-0.5 border-b border-border/60 px-1.5">
        <div className="flex min-w-0 items-center gap-0.5 overflow-x-auto [scrollbar-width:none]">
          {side.tabs.map((tab) => {
            const Icon = ICONS[tab.kind];
            const on = tab.id === side.active;
            return (
              <div
                key={tab.id}
                className={cn(
                  'group flex h-7 shrink-0 items-center rounded-sm text-xs transition-colors',
                  on ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                )}
              >
                <button
                  type="button"
                  onClick={() => setWorkTab(paneKey, tab.id)}
                  onAuxClick={(e) => e.button === 1 && void close(tab)}
                  className="flex h-full max-w-44 items-center gap-1.5 pl-2"
                  title={label(tab)}
                >
                  {working(tab) ? <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" /> : <Icon className="size-3.5 shrink-0" />}
                  <span className="truncate">{label(tab)}</span>
                  {asks(tab) && <span className="size-1.5 shrink-0 rounded-full bg-st-blocked" title={t.asks} />}
                </button>
                <button
                  type="button"
                  onClick={() => void close(tab)}
                  className={cn(
                    'mr-0.5 ml-0.5 grid size-5 place-items-center rounded-sm text-faint hover:bg-background/60 hover:text-foreground',
                    on ? 'visible' : 'invisible group-hover:visible',
                  )}
                  aria-label={t.closeTab(label(tab))}
                  title={t.closeTab(label(tab))}
                >
                  <X className="size-3" />
                </button>
              </div>
            );
          })}
        </div>
        <AddMenu paneKey={paneKey} request={side.menu} />
        <span className="ml-auto" />
        {!overlay && (
          <button
            type="button"
            onClick={() => setWorkFull(paneKey, !full)}
            className="grid size-7 shrink-0 place-items-center rounded-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            title={full ? t.unfull : t.full}
            aria-label={full ? t.unfull : t.full}
          >
            {full ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
          </button>
        )}
        <button
          type="button"
          onClick={() => toggleWork(paneKey)}
          className="grid size-7 shrink-0 place-items-center rounded-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          title={t.hide}
          aria-label={t.hide}
        >
          <PanelRightClose className="size-3.5" />
        </button>
      </div>

      {!active ? (
        // Nothing open yet: what can open here, as large choices.
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 overflow-y-auto p-6">
          <div className="max-w-sm text-center">
            <p className="text-sm font-medium text-foreground">{t.emptyTitle}</p>
            <p className="mt-1 text-xs text-muted-foreground">{t.emptyHint}</p>
          </div>
          <div className="grid w-full max-w-sm grid-cols-2 gap-2">
            {WORK_MENU.map((kind) => {
              const Icon = ICONS[kind];
              return (
                <button
                  key={kind}
                  type="button"
                  onClick={() => open(paneKey, kind)}
                  className="flex items-center gap-2 rounded-md border border-border/70 bg-background/40 px-3 py-2 text-left text-xs text-muted-foreground transition-colors hover:border-accent-text/50 hover:bg-accent/60 hover:text-foreground"
                >
                  <Icon className="size-4 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{t.tabs[kind]}</span>
                  <kbd className="kbd">{WORK_KEYS[kind]}</kbd>
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-faint">{t.agentHint}</p>
        </div>
      ) : active.kind === 'changes' ? (
        <ChangesPane paneKey={paneKey} cwd={dir} busy={busy} />
      ) : active.kind === 'files' ? (
        <FilesPane paneKey={paneKey} cwd={dir} busy={busy} />
      ) : active.kind === 'plan' ? (
        <PlanPane plan={plan} />
      ) : active.kind === 'preview' ? (
        <PreviewPane paneKey={paneKey} messages={messages} />
      ) : active.kind === 'chat' ? (
        <SideChatPane paneKey={paneKey} />
      ) : active.kind === 'own' ? (
        <OwnAgentPane key={active.id} paneKey={paneKey} tabId={active.id} sessionId={sessionId} agents={state?.agents ?? NO_AGENTS} />
      ) : active.kind === 'tasks' ? (
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
          {Object.keys(tasks).length === 0 ? (
            <p className="p-2 text-sm text-muted-foreground">{t.tasksEmpty}</p>
          ) : (
            <BackgroundTaskList paneKey={paneKey} tasks={tasks} />
          )}
        </div>
      ) : active.agent ? (
        <SubagentPane key={active.id} paneKey={paneKey} agents={state?.agents ?? NO_AGENTS} sessionId={sessionId} subagent={active.agent} tasks={tasks} />
      ) : null}
    </section>
  );
}
