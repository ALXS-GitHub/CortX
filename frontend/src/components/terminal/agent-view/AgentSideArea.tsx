/**
 * The activity panel of the agent view (ticket CORT-62), as the Claude
 * desktop app keeps a narrow panel of the session's facts: its environment,
 * context, limits, tasks, sub-agents, documents, changes (`AgentSidePanel`).
 * Only facts to glance at: what you work on opens in the workspace
 * (`AgentWorkspace.tsx`).
 *
 * A column beside the conversation in a wide pane; a card over the view in
 * a narrow pane or while the workspace is open (Esc or a click outside
 * closes it).
 */
import { useEffect, useRef } from 'react';
import { Activity, X } from 'lucide-react';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import type { AgentMessage } from '@/types';
import { AgentSidePanel } from './AgentSidePanel';
import { closeInfoCard } from './sideArea';
import type { GuiAgentState } from './streamJson';

export function AgentSideArea({
  paneKey,
  state,
  messages,
  busy,
  cwd,
  card,
}: {
  paneKey: string;
  state: GuiAgentState;
  messages: AgentMessage[];
  busy: boolean;
  cwd: string;
  /** Over the view, not beside the conversation. */
  card: boolean;
}) {
  const t = useT().agentPanels.activity;
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!card) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) closeInfoCard(paneKey);
    };
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      // Its own button toggles it: not an outside click.
      if (!target || ref.current?.contains(target) || target.closest('[data-activity-toggle]')) return;
      // Menus and dialogs opened from it live in portals.
      if (target.closest('[data-radix-popper-content-wrapper], [role="dialog"], [role="menu"]')) return;
      closeInfoCard(paneKey);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown, true);
    };
  }, [card, paneKey]);

  return (
    <aside
      ref={ref}
      aria-label={t.title}
      className={cn(
        'flex shrink-0 flex-col',
        card
          ? 'absolute top-2 right-2 z-30 max-h-[calc(100%-1rem)] w-80 max-w-[calc(100%-1rem)] overflow-hidden rounded-lg border border-border bg-popover shadow-pop av-panel-float'
          : 'av-panel h-full w-72 border-l border-border/60 bg-card/40 backdrop-blur-sm',
      )}
    >
      <div className="flex h-9 shrink-0 items-center gap-1.5 border-b border-border/60 px-3 text-xs text-foreground">
        <Activity className="size-3.5 text-muted-foreground" />
        <span className="font-medium">{t.title}</span>
        {card && (
          <button
            type="button"
            onClick={() => closeInfoCard(paneKey)}
            className="ml-auto grid size-6 place-items-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground"
            aria-label={t.close}
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>
      <AgentSidePanel paneKey={paneKey} state={state} messages={messages} busy={busy} cwd={cwd} />
    </aside>
  );
}
