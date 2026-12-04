import { useEffect, useState, type ReactNode } from 'react';
import { Check, ChevronDown, GitBranch, Settings2, Smartphone, Sparkles, Zap } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { agentGuiGitBranch } from '@/lib/tauri';
import { cn } from '@/lib/utils';
import { setPaneEffort, setPaneModel, setPanePermissionMode, useAgentGuiStore } from './agentGuiStore';
import type { NativePanel } from './slashCommands';
import type { GuiAgentState } from './streamJson';
import { currentModel, DEFAULT_EFFORTS, formatTokens, isDefaultModel, modelName, MODES, prettyModelId, resetsIn, STATUS_ITEMS, type StatusItemId } from './statusItems';

/** Said on the status bar's items while they are the last known ones (`statusMemory.ts`). */
const PREVIEW_NOTE = ' — as last time: Claude starts at your first message';

/** A ring that fills with the context used: accent, then amber, then coral. */
export function ContextRing({ percentage, size = 16, stroke = 2.5 }: { percentage: number; size?: number; stroke?: number }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, percentage));
  const color = pct > 85 ? 'var(--st-blocked)' : pct > 60 ? 'var(--st-progress)' : 'var(--accent-text, var(--primary))';
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="shrink-0 -rotate-90" aria-hidden>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeOpacity={0.18} strokeWidth={stroke} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={color}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - pct / 100)}
        className="transition-[stroke-dashoffset] duration-500"
      />
    </svg>
  );
}


const chip =
  'inline-flex h-6 max-w-[14rem] items-center gap-1.5 rounded-sm px-1.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground data-[state=open]:bg-accent data-[state=open]:text-foreground';

function Chip({ children, title, onClick }: { children: ReactNode; title?: string; onClick?: () => void }) {
  return (
    <button type="button" className={chip} title={title} onClick={onClick}>
      {children}
    </button>
  );
}

/**
 * The line under the composer (ticket CORT-62): how full the context is,
 * the model, the effort, the permission mode… — each one a control, as in
 * the Claude desktop app. Which ones show is a setting (Settings > Agents >
 * Agent view), also set from the gear at its end.
 */
export function StatusBar({
  paneKey,
  state,
  cwd,
  items,
  onItems,
  onPanel,
}: {
  paneKey: string;
  state: GuiAgentState;
  cwd: string;
  items: StatusItemId[];
  onItems: (items: StatusItemId[]) => void;
  onPanel: (panel: NativePanel) => void;
}) {
  const has = (id: StatusItemId) => items.includes(id);
  // Remote Control on (`/rc`): always said, whatever the items — the session can be driven from elsewhere.
  const remote = useAgentGuiStore((s) => !!s.panes[paneKey]?.remoteControl);
  const model = currentModel(state);
  const efforts = model && model.efforts.length > 0 ? model.efforts : DEFAULT_EFFORTS;
  const mode = MODES.find((m) => m.value === (state.permissionMode ?? 'default')) ?? MODES[0];

  const [branch, setBranch] = useState<string | null>(null);
  const wantBranch = has('branch');
  useEffect(() => {
    if (!wantBranch || !cwd || state.busy) return;
    let alive = true;
    agentGuiGitBranch(cwd)
      .then((b) => alive && setBranch(b))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [wantBranch, cwd, state.busy, state.turns]);

  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-0.5">
      {remote && (
        <Chip title="Remote Control is on: this session can be continued from claude.ai/code or the Claude app" onClick={() => onPanel('remote')}>
          <Smartphone className="size-3.5 shrink-0 text-st-done" />
          <span>Remote</span>
        </Chip>
      )}
      {has('context') && (
        <Chip
          title={
            state.context
              ? `${formatTokens(state.context.total)} of ${formatTokens(state.context.max)} tokens${state.statusPreview ? PREVIEW_NOTE : ' — details'}`
              : 'Context — details'
          }
          onClick={() => onPanel('context')}
        >
          <ContextRing percentage={state.context?.percentage ?? 0} />
          <span className="font-mono tabular-nums">{state.context ? `${state.context.percentage}%` : '—'}</span>
        </Chip>
      )}

      {has('model') && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className={chip} title={state.statusPreview ? `Model${PREVIEW_NOTE}` : 'Model'}>
              <Sparkles className="size-3.5 shrink-0" />
              <span className="truncate">{model ? modelName(model, state.models) : state.model ? prettyModelId(state.model) : 'Model'}</span>
              <ChevronDown className="size-3 shrink-0" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="top" className="max-h-80 w-64 overflow-y-auto">
            <DropdownMenuLabel>Model</DropdownMenuLabel>
            {state.models.length === 0 && <DropdownMenuItem disabled>Known once Claude has started</DropdownMenuItem>}
            {state.models.map((m) => (
              <DropdownMenuItem key={m.value} onSelect={() => void setPaneModel(paneKey, m.value)}>
                <span className="w-4 shrink-0">{model?.value === m.value && <Check className="size-3.5 text-accent-text" />}</span>
                <div className="flex min-w-0 flex-col">
                  <span>
                    {modelName(m, state.models)}
                    {isDefaultModel(m) && <span className="ml-1.5 text-[11px] text-faint">default</span>}
                  </span>
                  {m.description && <span className="truncate text-[11px] text-muted-foreground">{m.description}</span>}
                </div>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {has('effort') && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className={chip} title={state.statusPreview ? `Effort${PREVIEW_NOTE}` : 'Effort'}>
              <Zap className="size-3.5 shrink-0" />
              <span className="capitalize">{state.effort ?? 'Effort'}</span>
              <ChevronDown className="size-3 shrink-0" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="top">
            <DropdownMenuLabel>Effort</DropdownMenuLabel>
            {efforts.map((level) => (
              <DropdownMenuItem key={level} onSelect={() => void setPaneEffort(paneKey, level)}>
                <span className="w-4 shrink-0">{state.effort === level && <Check className="size-3.5 text-accent-text" />}</span>
                <span className="capitalize">{level}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {has('mode') && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className={cn(chip, mode.value === 'bypassPermissions' && 'text-st-progress')} title="Permissions">
              <span className="truncate">{mode.label}</span>
              <ChevronDown className="size-3 shrink-0" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="top">
            <DropdownMenuLabel>Permissions</DropdownMenuLabel>
            {MODES.map((m) => (
              <DropdownMenuItem key={m.value} onSelect={() => void setPanePermissionMode(paneKey, m.value)}>
                <span className="w-4 shrink-0">{m.value === mode.value && <Check className="size-3.5 text-accent-text" />}</span>
                <div className="flex flex-col">
                  <span>{m.label}</span>
                  <span className="text-[11px] text-muted-foreground">{m.hint}</span>
                </div>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {(['weekly', 'session'] as const).map((id) => {
        const w = id === 'weekly' ? state.limits?.sevenDay : state.limits?.fiveHour;
        if (!has(id) || !w || w.utilization === null) return null;
        const when = resetsIn(w.resetsAt);
        return (
          <Chip
            key={id}
            title={`${id === 'weekly' ? 'Plan usage this week' : 'Plan usage, last 5 hours'}: ${Math.round(w.utilization)}%${when ? ` — resets ${when}` : ''} — details`}
            onClick={() => onPanel('usage')}
          >
            <ContextRing percentage={w.utilization} />
            <span className="font-mono tabular-nums">
              {Math.round(w.utilization)}%<span className="ml-1 font-sans text-faint">{id === 'weekly' ? 'week' : '5h'}</span>
            </span>
          </Chip>
        );
      })}

      {has('cost') && state.costUsd !== null && (
        <Chip title="What this usage would cost on the API (not billed on a Claude plan) — details" onClick={() => onPanel('usage')}>
          <span className="font-mono tabular-nums">${state.costUsd.toFixed(2)}</span>
        </Chip>
      )}

      {has('branch') && branch && (
        <span className="inline-flex h-6 max-w-[12rem] items-center gap-1 px-1.5 text-xs text-muted-foreground" title="Git branch">
          <GitBranch className="size-3.5 shrink-0" />
          <span className="truncate font-mono">{branch}</span>
        </span>
      )}

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className={cn(chip, 'px-1')} title="Choose what shows here" aria-label="Customize the status bar">
            <Settings2 className="size-3.5" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" side="top">
          <DropdownMenuLabel>Show</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {STATUS_ITEMS.map((it) => (
            <DropdownMenuCheckboxItem
              key={it.id}
              checked={has(it.id)}
              onSelect={(e) => e.preventDefault()}
              onCheckedChange={(on) => onItems(STATUS_ITEMS.map((x) => x.id).filter((id) => (id === it.id ? on : items.includes(id))))}
            >
              {it.label}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
