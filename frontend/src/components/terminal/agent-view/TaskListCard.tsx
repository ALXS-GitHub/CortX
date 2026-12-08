/**
 * Claude's task list pinned over the composer while it works through it, as
 * the Claude desktop app keeps the list in view (and Claude Code's Ctrl+T in
 * the terminal): how far along it is, what it is doing now, five rows at a
 * time. Folds to one line; the side panel has it too.
 */
import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Circle, ListChecks } from 'lucide-react';
import { Shimmer } from '@/components/ai-elements/shimmer';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { taskLabel, type TaskItem } from './taskList';

const OPEN_KEY = 'cortx.agentView.taskListOpen';

function readOpen(): boolean {
  try {
    return localStorage.getItem(OPEN_KEY) !== '0';
  } catch {
    return true;
  }
}

export function TaskListCard({ items, working }: { items: TaskItem[]; working: boolean }) {
  const words = useT().agentPanels.taskList;
  const [open, setOpen] = useState(readOpen);
  const listRef = useRef<HTMLUListElement>(null);
  const done = items.filter((t) => t.status === 'completed').length;
  const current = items.find((t) => t.status === 'in_progress') ?? null;

  // The task under way stays in sight in the five rows shown.
  useEffect(() => {
    if (!open || !current) return;
    listRef.current?.querySelector('[data-current]')?.scrollIntoView({ block: 'nearest' });
  }, [open, current]);

  if (items.length === 0 || done === items.length) return null;
  const toggle = () => {
    setOpen((o) => {
      try {
        localStorage.setItem(OPEN_KEY, o ? '0' : '1');
      } catch {
        // Not remembered: fine.
      }
      return !o;
    });
  };

  return (
    <div className="av-card overflow-hidden rounded-lg border border-border bg-card/80 backdrop-blur-sm">
      <button type="button" onClick={toggle} className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-accent/50">
        <ListChecks className="size-3.5 shrink-0 text-primary" />
        <span className="shrink-0 font-medium text-foreground">{words.title}</span>
        <span className="shrink-0 font-mono text-faint tabular-nums">
          {done}/{items.length}
        </span>
        <span className="h-1 w-16 shrink-0 overflow-hidden rounded-full bg-muted">
          <span
            className="block h-full rounded-full bg-st-done transition-[width] duration-500"
            style={{ width: `${(done / items.length) * 100}%` }}
          />
        </span>
        {!open && current && (
          <span className="min-w-0 truncate text-muted-foreground">
            {working ? <Shimmer as="span">{taskLabel(current)}</Shimmer> : taskLabel(current)}
          </span>
        )}
        <ChevronDown className={cn('ml-auto size-3.5 shrink-0 text-faint transition-transform', !open && '-rotate-90')} />
      </button>
      {open && (
        <ul ref={listRef} className="max-h-[7.75rem] space-y-0.5 overflow-y-auto px-3 pb-2 [scrollbar-width:thin]">
          {items.map((t) => (
            <li
              key={t.id}
              data-current={t === current ? '' : undefined}
              className="flex items-start gap-2 text-xs leading-5"
              title={t.description ?? undefined}
            >
              {t.status === 'completed' ? (
                <Check className="mt-0.5 size-3.5 shrink-0 text-st-done" />
              ) : t.status === 'in_progress' ? (
                <span className="mt-[5px] grid size-2.5 shrink-0 place-items-center rounded-full border-2 border-primary">
                  <span className="size-1 animate-pulse rounded-full bg-primary" />
                </span>
              ) : (
                <Circle className="mt-0.5 size-3.5 shrink-0 text-faint" />
              )}
              <span
                className={cn(
                  'min-w-0 break-words',
                  t.status === 'completed' && 'text-faint line-through',
                  t.status === 'in_progress' && 'font-medium text-foreground',
                  t.status === 'pending' && 'text-muted-foreground',
                )}
              >
                {t.status === 'in_progress' && working ? <Shimmer as="span">{taskLabel(t)}</Shimmer> : taskLabel(t)}
                {t.blockedBy.length > 0 && t.status === 'pending' && (
                  <span className="ml-1.5 text-[11px] text-faint">{words.after(t.blockedBy.map((b) => `#${b}`).join(', '))}</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
