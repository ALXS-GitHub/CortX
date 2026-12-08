/**
 * How much of your Claude plan you used — the 5-hour window, the week, the
 * weekly windows of a model of their own — as Claude Code's `/usage` shows
 * it, with when each starts again. From `get_usage` (`agentGuiStore`).
 */
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import type { LimitWindow, PlanLimits } from './streamJson';
import { resetsIn } from './statusItems';

function Bar({ label, window: w }: { label: string; window: LimitWindow }) {
  const t = useT().agentPanels.planLimits;
  const pct = w.utilization ?? 0;
  const when = resetsIn(w.resetsAt);
  return (
    <div className="space-y-1">
      <div className="flex items-baseline gap-2 text-xs">
        <span className="text-foreground">{label}</span>
        <span className="ml-auto font-mono text-muted-foreground tabular-nums">{w.utilization === null ? '—' : `${Math.round(pct)}%`}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div
          className={cn('h-full rounded-full transition-all', pct > 85 ? 'bg-st-blocked' : pct > 60 ? 'bg-st-progress' : 'bg-accent-text')}
          style={{ width: `${pct}%` }}
        />
      </div>
      {when && <p className="text-[11px] text-faint">{t.resets(when)}</p>}
    </div>
  );
}

export function PlanLimitsBars({ limits }: { limits: PlanLimits }) {
  const t = useT().agentPanels.planLimits;
  return (
    <div className="space-y-3">
      {limits.sevenDay && <Bar label={t.week} window={limits.sevenDay} />}
      {limits.fiveHour && <Bar label={t.fiveHours} window={limits.fiveHour} />}
      {limits.models.map((m) => (
        <Bar key={m.name} label={t.modelWeek(m.name)} window={m} />
      ))}
    </div>
  );
}
