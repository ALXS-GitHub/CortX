/**
 * The orchestrator's own place in the Terminal: above the sessions in the
 * rail, first in the tab strip, whatever project you are on. Only while its
 * pane is open: closed, a small button of the title bar opens it.
 */
import { useState } from 'react';
import { AudioLines, Loader2, Mic, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { openOrchestrator } from '@/lib/orchestratorHost';
import { useVoiceHeld } from '@/lib/orchestrator';
import { collectLeaves, isOrchestratorTab, type TerminalTab } from '@/lib/terminalLayout';
import { talkTo } from '@/lib/talkTo';
import { cn } from '@/lib/utils';
import { useAppStore } from '@/stores/appStore';
import { useTerminalLayoutStore } from '@/stores/terminalLayoutStore';
import { useT } from '@/i18n';
import { closeOrchestrator } from './actions';
import { tabLiveState, useItemMap } from './model';
import { TerminalStatusGlyph } from './TerminalStatusGlyph';

/** On the tab your voice goes straight to. A click ends it. */
export function VoiceHeldMark({ tab }: { tab: TerminalTab }) {
  const t = useT();
  const held = useVoiceHeld();
  if (!held || !collectLeaves(tab.layout).some((l) => l.id === held.leaf)) return null;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        void talkTo(null);
      }}
      onPointerDown={(e) => e.stopPropagation()}
      title={t.orchestrator.pane.held}
      aria-label={t.orchestrator.pane.held}
      className="grid size-5 shrink-0 place-items-center rounded-sm bg-accent-text/12 text-accent-text hover:bg-accent-text/20"
    >
      <Mic className="size-3" />
    </button>
  );
}

function useOpen() {
  const [opening, setOpening] = useState(false);
  const open = () => {
    if (opening) return;
    setOpening(true);
    void openOrchestrator()
      .catch((e) => toast.error(String(e)))
      .finally(() => setOpening(false));
  };
  return { opening, open };
}

/** In the title bar, while it is on and its pane closed. */
export function OpenOrchestratorButton() {
  const o = useT().orchestrator.pane;
  const enabled = useAppStore((s) => s.settings?.orchestrator?.enabled === true);
  const there = useTerminalLayoutStore((s) => s.doc.window.tabs.some(isOrchestratorTab));
  const { opening, open } = useOpen();
  if (!enabled || there) return null;
  return (
    <Button variant="ghost" size="xs" onClick={open} title={o.open} aria-label={o.open}>
      {opening ? <Loader2 className="animate-spin" /> : <AudioLines />}
    </Button>
  );
}

export function OrchestratorTab({ shape }: { shape: 'row' | 'icon' | 'tab' }) {
  const t = useT();
  const o = t.orchestrator.pane;
  const tab = useTerminalLayoutStore((s) => s.doc.window.tabs.find(isOrchestratorTab));
  const active = useTerminalLayoutStore((s) => !!tab && s.doc.window.activeTabId === tab.id);
  const items = useItemMap();
  const { opening, open } = useOpen();
  if (!tab) return null;
  const close = () => closeOrchestrator(tab, tabLiveState(tab, items).agent?.state === 'running');
  const glyph = opening ? <Loader2 className="size-4 shrink-0 animate-spin" /> : <AudioLines className="size-4 shrink-0 text-accent-text" />;
  const label = t.orchestrator.tab;
  const surface = active ? 'bg-accent-text/15 text-foreground' : 'bg-accent-text/8 text-foreground hover:bg-accent-text/15';

  if (shape === 'icon') {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" onClick={open} aria-label={label} aria-current={active || undefined} className={cn('relative grid size-8 place-items-center rounded-md transition-colors', surface)}>
            {glyph}
            <TerminalStatusGlyph live={tabLiveState(tab, items)} className="absolute -top-0.5 -right-0.5 scale-90" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="right">{label}</TooltipContent>
      </Tooltip>
    );
  }
  return (
    <div
      className={cn(
        'group/orc relative flex shrink-0 items-center transition-colors',
        shape === 'row' ? 'h-10 w-full rounded-md' : 'h-10 border-r border-border',
        surface
      )}
      onAuxClick={(e) => {
        if (e.button === 1) close();
      }}
    >
      <button
        type="button"
        onClick={open}
        aria-current={active || undefined}
        className={cn('flex h-full min-w-0 flex-1 items-center gap-2 text-left text-[13px] font-medium', shape === 'row' ? 'pl-2' : 'pl-3', 'pr-1')}
      >
        {glyph}
        <span className="min-w-0 flex-1 truncate">{t.orchestrator.tab}</span>
        <TerminalStatusGlyph live={tabLiveState(tab, items)} />
      </button>
      <button
        type="button"
        onClick={close}
        title={o.close}
        aria-label={o.close}
        className="mr-2 grid size-6 shrink-0 place-items-center rounded-sm text-muted-foreground hover:bg-surface-muted hover:text-foreground"
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}
