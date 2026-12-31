/**
 * The agents you started beside the conversation, as chips over the composer
 * while their tab is out of sight: working, waiting for you, or answered. A
 * click shows the tab.
 */
import { BotMessageSquare, Check, Loader2 } from 'lucide-react';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { showWorkTab, usePaneSide } from './sideArea';
import { useOwnAgents } from './useOwnAgents';

export function OwnAgentsStrip({ paneKey }: { paneKey: string }) {
  const t = useT().agentPanels.ownAgent;
  const side = usePaneSide(paneKey);
  const agents = useOwnAgents(paneKey, side.tabs).filter((a) => a.title && !(side.work && side.active === a.id));
  if (agents.length === 0) return null;
  return (
    <div className="-mb-1 flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none]">
      <span className="shrink-0 pl-1 text-[11px] text-faint">{t.yours}</span>
      {agents.map((a) => (
        <button
          key={a.id}
          type="button"
          onClick={() => showWorkTab(paneKey, a.id)}
          title={a.asks ? t.asks : a.busy ? t.working : t.answered}
          className={cn(
            'av-card inline-flex h-7 max-w-[16rem] shrink-0 items-center gap-1.5 rounded-full border bg-card/80 px-2 text-xs backdrop-blur-sm transition-colors hover:bg-accent',
            a.asks ? 'border-st-blocked/60 text-foreground' : a.busy ? 'border-primary/40 text-foreground' : 'border-border text-muted-foreground',
          )}
        >
          {a.asks ? (
            <BotMessageSquare className="size-3.5 shrink-0 text-st-blocked" />
          ) : a.busy ? (
            <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" />
          ) : (
            <Check className="size-3.5 shrink-0 text-st-done" />
          )}
          <span className="truncate">{a.title}</span>
          {a.asks && <span className="shrink-0 text-[11px] text-st-blocked">{t.asks}</span>}
        </button>
      ))}
    </div>
  );
}
