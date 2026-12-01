/**
 * The work running beside the conversation — sub-agents, background
 * commands, workflows — as the Claude desktop app shows it (ticket CORT-62):
 * a chip per task over the composer while it runs (with its time, its tokens
 * and a Stop), a moment longer once it ended, and the full list, finished
 * ones included, in the side panel. A click opens what the task is doing: a
 * sub-agent's prompt and progress, a command's latest output.
 *
 * Fed by Claude Code's `task_*` events (`streamJson.ts`).
 */
import { useContext, useEffect, useMemo, useState, type ComponentType } from 'react';
import { Bot, Check, ChevronRight, Circle, Cloud, Cog, Loader2, Plug, Square, SquareTerminal, Workflow, X } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { backgroundPaneTasks, paneTaskOutput, stopPaneTask } from './agentGuiStore';
import { taskActive, type BackgroundTask } from './streamJson';
import { SubagentOpenerContext } from './turnActions';

/** How long an ended task stays over the composer, as Claude Code keeps its row. */
const LINGER_MS = 30_000;

const TYPE_ICON: Record<string, ComponentType<{ className?: string }>> = {
  local_agent: Bot,
  local_bash: SquareTerminal,
  local_workflow: Workflow,
  mcp_task: Plug,
  monitor_mcp: Plug,
  remote_agent: Cloud,
};

const TYPE_LABEL: Record<string, string> = {
  local_agent: 'Sub-agent',
  local_bash: 'Command',
  local_workflow: 'Workflow',
  mcp_task: 'Connector task',
  monitor_mcp: 'Connector monitor',
  remote_agent: 'Cloud agent',
};

function taskTitle(task: BackgroundTask): string {
  return task.description || task.workflowName || task.subagentType || TYPE_LABEL[task.type] || 'Task';
}

function formatElapsed(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, '0')}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k`;
  return String(n);
}

/** The time, every second while something runs (or lingers). */
function useNow(ticking: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!ticking) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [ticking]);
  return now;
}

function TaskStatusIcon({ task, className }: { task: BackgroundTask; className?: string }) {
  if (taskActive(task)) return <Loader2 className={cn('size-3.5 shrink-0 animate-spin text-primary', className)} />;
  if (task.status === 'completed') return <Check className={cn('size-3.5 shrink-0 text-st-done', className)} />;
  if (task.status === 'stopped') return <Circle className={cn('size-3.5 shrink-0 text-faint', className)} />;
  return <X className={cn('size-3.5 shrink-0 text-st-blocked', className)} />;
}

/** "1m 04s · 12k tokens · 8 tools" */
function taskFacts(task: BackgroundTask, now: number): string {
  const facts = [formatElapsed((task.endedAt ?? now) - task.startedAt)];
  if (task.tokens) facts.push(`${formatTokens(task.tokens)} tokens`);
  if (task.toolUses) facts.push(`${task.toolUses} tool${task.toolUses === 1 ? '' : 's'}`);
  return facts.join(' · ');
}

/** What a task is doing (or how it ended), its prompt, and a command's latest output. */
function TaskDetail({ paneKey, task, now }: { paneKey: string; task: BackgroundTask; now: number }) {
  const active = taskActive(task);
  const openSubagent = useContext(SubagentOpenerContext);
  const isCommand = task.type === 'local_bash';
  const [output, setOutput] = useState<{ output: string; truncated: boolean } | null>(null);
  useEffect(() => {
    if (!isCommand) return;
    let alive = true;
    const read = () =>
      void paneTaskOutput(paneKey, task.id).then((out) => {
        if (alive && out) setOutput(out);
      });
    read();
    if (!active) return () => void (alive = false);
    const timer = window.setInterval(read, 1500);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [paneKey, task.id, isCommand, active]);

  return (
    <div className="space-y-2 text-xs">
      <div className="flex items-center gap-1.5 text-muted-foreground">
        <TaskStatusIcon task={task} />
        <span>
          {active ? 'Running' : task.status === 'completed' ? 'Done' : task.status === 'stopped' ? 'Stopped' : 'Failed'}
          {task.subagentType && ` · ${task.subagentType}`}
          {!task.backgrounded && active && ' · the turn waits for it'}
        </span>
        <span className="ml-auto font-mono tabular-nums">{taskFacts(task, now)}</span>
      </div>
      {active && (task.summary || task.lastTool) && <p className="text-foreground">{task.summary ?? `Using ${task.lastTool}`}</p>}
      {!active && task.summary && <p className="whitespace-pre-wrap break-words text-foreground">{task.summary}</p>}
      {task.error && <p className="whitespace-pre-wrap break-words text-st-blocked">{task.error}</p>}
      {task.prompt && (
        <details className="group">
          <summary className="flex cursor-pointer list-none items-center gap-1 text-muted-foreground hover:text-foreground">
            <ChevronRight className="size-3 transition-transform group-open:rotate-90" />
            Prompt
          </summary>
          <p className="av-code mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted/40 px-2 py-1.5">
            {task.prompt}
          </p>
        </details>
      )}
      {task.type === 'local_agent' && openSubagent && (
        <button
          type="button"
          onClick={() => openSubagent({ agentId: task.id, toolUseId: task.toolUseId, title: taskTitle(task) })}
          className="inline-flex h-6 items-center gap-1.5 rounded-sm border border-border px-2 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <Bot className="size-3.5" />
          Open its conversation
        </button>
      )}
      {isCommand && (
        <pre className="av-code max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted/40 px-2 py-1.5 font-mono text-[11px]">
          {output
            ? (output.truncated ? `…\n${output.output}` : output.output) || '(no output yet)'
            : active
              ? 'Reading its output…'
              : '(output no longer available)'}
        </pre>
      )}
      {active && (
        <div className="flex items-center gap-1.5">
          {!task.backgrounded && task.toolUseId && (
            <button
              type="button"
              onClick={() => void backgroundPaneTasks(paneKey, task.toolUseId ?? undefined)}
              title="The turn goes on without waiting for it; it keeps running (Ctrl+B in the terminal)"
              className="inline-flex h-6 items-center gap-1.5 rounded-sm border border-border px-2 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              Move to background
            </button>
          )}
          <button
            type="button"
            onClick={() => void stopPaneTask(paneKey, task.id)}
            className="inline-flex h-6 items-center gap-1.5 rounded-sm border border-border px-2 text-xs text-muted-foreground transition-colors hover:border-st-blocked/60 hover:text-st-blocked"
          >
            <Square className="size-2.5 fill-current" />
            Stop
          </button>
        </div>
      )}
    </div>
  );
}

/** The tasks to show (housekeeping left out), parents before their children. */
function ordered(tasks: Record<string, BackgroundTask>): { task: BackgroundTask; depth: number }[] {
  const list = Object.values(tasks).filter((t) => !t.ambient);
  const byParent = new Map<string | null, BackgroundTask[]>();
  for (const t of list) {
    const parent = t.parentTaskId && tasks[t.parentTaskId] ? t.parentTaskId : null;
    byParent.set(parent, [...(byParent.get(parent) ?? []), t]);
  }
  const out: { task: BackgroundTask; depth: number }[] = [];
  const walk = (parent: string | null, depth: number) => {
    const children = (byParent.get(parent) ?? []).sort(
      (a, b) => Number(taskActive(b)) - Number(taskActive(a)) || a.startedAt - b.startedAt,
    );
    for (const t of children) {
      out.push({ task: t, depth });
      walk(t.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

/**
 * The chips over the composer: what runs now, and what just ended (for a
 * moment). Nothing when nothing runs.
 */
export function TasksStrip({ paneKey, tasks }: { paneKey: string; tasks: Record<string, BackgroundTask> }) {
  const anyActive = Object.values(tasks).some((t) => !t.ambient && taskActive(t));
  const recent = Object.values(tasks).some((t) => !t.ambient && t.endedAt !== null);
  const now = useNow(anyActive || recent);
  const shown = useMemo(
    () => ordered(tasks).filter(({ task }) => taskActive(task) || (task.endedAt !== null && now - task.endedAt < LINGER_MS)),
    [tasks, now],
  );
  if (shown.length === 0) return null;
  const running = shown.filter(({ task }) => taskActive(task)).length;
  return (
    <div className="-mb-1 flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none]">
      <span className="shrink-0 pl-1 text-[11px] text-faint">{running > 0 ? `${running} running` : 'Done'}</span>
      {shown.map(({ task }) => {
        const Icon = TYPE_ICON[task.type] ?? Cog;
        const active = taskActive(task);
        return (
          <Popover key={task.id}>
            <PopoverTrigger asChild>
              <button
                type="button"
                className={cn(
                  'av-card group/chip inline-flex h-7 max-w-[16rem] shrink-0 items-center gap-1.5 rounded-full border bg-card/80 pr-1 pl-2 text-xs backdrop-blur-sm transition-colors hover:bg-accent data-[state=open]:bg-accent',
                  active ? 'border-primary/40 text-foreground' : 'border-border text-muted-foreground',
                )}
                title={`${TYPE_LABEL[task.type] ?? 'Task'}: ${taskTitle(task)}`}
              >
                {active ? <Icon className="size-3.5 shrink-0 text-primary" /> : <TaskStatusIcon task={task} />}
                <span className="truncate">{taskTitle(task)}</span>
                <span className="shrink-0 font-mono text-[10px] text-faint tabular-nums">
                  {formatElapsed((task.endedAt ?? now) - task.startedAt)}
                </span>
                {active ? (
                  <span
                    aria-hidden
                    title="Stop"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      void stopPaneTask(paneKey, task.id);
                    }}
                    className="grid size-5 shrink-0 place-items-center rounded-full text-faint hover:bg-st-blocked/15 hover:text-st-blocked"
                  >
                    <Square className="size-2.5 fill-current" />
                  </span>
                ) : (
                  <span className="w-1" />
                )}
              </button>
            </PopoverTrigger>
            <PopoverContent side="top" align="start" className="w-96 max-w-[90vw]">
              <div className="mb-2 flex items-center gap-1.5 text-sm font-medium">
                <Icon className="size-4 shrink-0 text-muted-foreground" />
                <span className="truncate">{taskTitle(task)}</span>
              </div>
              <TaskDetail paneKey={paneKey} task={task} now={now} />
            </PopoverContent>
          </Popover>
        );
      })}
    </div>
  );
}

/** Every task of the session, for the side panel: a tree, each row opening on its detail. */
export function BackgroundTaskList({ paneKey, tasks }: { paneKey: string; tasks: Record<string, BackgroundTask> }) {
  const anyActive = Object.values(tasks).some((t) => !t.ambient && taskActive(t));
  const now = useNow(anyActive);
  const [open, setOpen] = useState<string | null>(null);
  const rows = useMemo(() => ordered(tasks), [tasks]);
  return (
    <ul className="space-y-1">
      {rows.map(({ task, depth }) => {
        const Icon = TYPE_ICON[task.type] ?? Cog;
        const isOpen = open === task.id;
        return (
          <li key={task.id} style={{ paddingLeft: depth * 12 }}>
            <button
              type="button"
              onClick={() => setOpen(isOpen ? null : task.id)}
              className="flex w-full items-start gap-2 rounded-sm py-0.5 text-left text-xs hover:bg-accent/60"
            >
              <span className="mt-0.5">
                <TaskStatusIcon task={task} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1">
                  <Icon className="size-3 shrink-0 text-faint" />
                  <span className="truncate text-foreground" title={taskTitle(task)}>
                    {taskTitle(task)}
                  </span>
                </span>
                <span className="block truncate text-[11px] text-faint">
                  {taskActive(task) && (task.summary || task.lastTool) ? `${task.summary ?? `Using ${task.lastTool}`} · ` : ''}
                  {taskFacts(task, now)}
                </span>
              </span>
              <ChevronRight className={cn('mt-0.5 size-3 shrink-0 text-faint transition-transform', isOpen && 'rotate-90')} />
            </button>
            {isOpen && (
              <div className="mt-1 mb-2 ml-5.5 rounded-md border border-border/70 bg-card/60 p-2">
                <TaskDetail paneKey={paneKey} task={task} now={now} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
