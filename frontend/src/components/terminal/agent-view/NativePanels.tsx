import { useEffect, useState, type ReactNode } from 'react';
import {
  Bot,
  Brain,
  Check,
  CircleDot,
  Gauge,
  History,
  Loader2,
  Plug,
  Smartphone,
  Settings2,
  ShieldCheck,
  Sparkles,
  Wallet,
  Webhook,
  X,
  Zap,
} from 'lucide-react';
import { PlanLimitsBars } from './PlanLimits';
import { ResumePanel } from './ResumePanel';
import { RemoteControlPanel } from './RemoteControlPanel';
import { ConfigPanel, FastModeRow, HooksPanel, MemoryPanel, PermissionsPanel } from './SettingsPanels';
import { AgentsPanel, McpPanel, PluginsPanel, SkillsPanel } from './CatalogPanels';
import { cn } from '@/lib/utils';
import {
  loadPaneUsage,
  refreshPaneStatus,
  setPaneEffort,
  setPaneModel,
} from './agentGuiStore';
import type { NativePanel } from './slashCommands';
import type { GuiAgentState } from './streamJson';
import { ContextRing } from './StatusBar';
import { currentModel, DEFAULT_EFFORTS, formatTokens, isDefaultModel, modelName } from './statusItems';

const TITLES: Record<NativePanel, { title: string; icon: typeof Plug }> = {
  mcp: { title: 'Connectors', icon: Plug },
  model: { title: 'Model', icon: Sparkles },
  effort: { title: 'Effort', icon: Zap },
  context: { title: 'Context', icon: Gauge },
  skills: { title: 'Skills', icon: Sparkles },
  plugins: { title: 'Plugins', icon: Plug },
  agents: { title: 'Sub-agents', icon: Bot },
  usage: { title: 'Usage', icon: Wallet },
  memory: { title: 'Memory (CLAUDE.md)', icon: Brain },
  permissions: { title: 'Permissions', icon: ShieldCheck },
  hooks: { title: 'Hooks', icon: Webhook },
  config: { title: 'Settings', icon: Settings2 },
  fast: { title: 'Fast mode', icon: Zap },
  resume: { title: 'Resume a conversation', icon: History },
  remote: { title: 'Remote Control', icon: Smartphone },
  btw: { title: 'Side chat', icon: Bot },
};

/**
 * The view's own screens for Claude Code's interactive commands (ticket
 * CORT-62): what `/mcp`, `/model`, `/effort`, `/context`… show in the TUI,
 * here as a panel over the composer, driven by the Agent SDK's control
 * requests (`agentGuiStore`).
 */
export function NativePanelView({
  paneKey,
  panel,
  state,
  arg = '',
  onClose,
  onInsert,
}: {
  paneKey: string;
  panel: NativePanel;
  /** What followed the command (`/resume favorites`). */
  arg?: string;
  state: GuiAgentState;
  onClose: () => void;
  /** Put a command in the composer (a skill, an agent). */
  onInsert: (text: string) => void;
}) {
  const cwd = state.info.cwd ?? '';
  const { title, icon: Icon } = TITLES[panel];
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  return (
    <div className="av-card overflow-hidden rounded-lg border border-border-strong bg-card shadow-pop">
      <div className="flex items-center gap-2 border-b border-border/60 px-4 py-2.5">
        <Icon className="size-4 text-accent-text" />
        <h3 className="flex-1 text-sm font-medium text-foreground">{title}</h3>
        <button
          type="button"
          onClick={onClose}
          className="grid size-6 place-items-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground"
          aria-label="Close"
          title="Close (Esc)"
        >
          <X className="size-3.5" />
        </button>
      </div>
      <div className="max-h-[50vh] overflow-y-auto p-2 [scrollbar-width:thin]">
        {panel === 'mcp' && <McpPanel paneKey={paneKey} />}
        {panel === 'model' && <ModelPanel paneKey={paneKey} state={state} onDone={onClose} />}
        {panel === 'effort' && <EffortPanel paneKey={paneKey} state={state} onDone={onClose} />}
        {panel === 'context' && <ContextPanel paneKey={paneKey} state={state} />}
        {panel === 'skills' && <SkillsPanel paneKey={paneKey} state={state} cwd={cwd} onInsert={onInsert} />}
        {panel === 'plugins' && <PluginsPanel paneKey={paneKey} cwd={cwd} />}
        {panel === 'agents' && <AgentsPanel state={state} onInsert={onInsert} />}
        {panel === 'usage' && <UsagePanel paneKey={paneKey} state={state} />}
        {panel === 'memory' && <MemoryPanel paneKey={paneKey} cwd={cwd} onInsert={onInsert} />}
        {panel === 'permissions' && <PermissionsPanel paneKey={paneKey} cwd={cwd} />}
        {panel === 'hooks' && <HooksPanel paneKey={paneKey} cwd={cwd} />}
        {panel === 'config' && <ConfigPanel paneKey={paneKey} state={state} cwd={cwd} />}
        {panel === 'fast' && <FastModeRow paneKey={paneKey} state={state} />}
        {panel === 'resume' && <ResumePanel paneKey={paneKey} initialQuery={arg} onDone={onClose} />}
        {panel === 'remote' && <RemoteControlPanel paneKey={paneKey} name={arg} onDone={onClose} />}
      </div>
    </div>
  );
}

function Row({ children, active, onClick, disabled }: { children: ReactNode; active?: boolean; onClick?: () => void; disabled?: boolean }) {
  const cls = cn(
    'flex w-full items-start gap-3 rounded-md px-3 py-2 text-left text-sm',
    onClick && !disabled && 'hover:bg-accent',
    active && 'bg-accent-text/10',
    disabled && 'opacity-50',
  );
  return onClick ? (
    <button type="button" className={cls} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  ) : (
    <div className={cls}>{children}</div>
  );
}

function Loading() {
  return (
    <div className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
      <Loader2 className="size-4 animate-spin" /> Asking Claude Code…
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="px-3 py-4 text-center text-sm text-muted-foreground">{children}</p>;
}

function ModelPanel({ paneKey, state, onDone }: { paneKey: string; state: GuiAgentState; onDone: () => void }) {
  const current = currentModel(state);
  if (state.models.length === 0) return <Empty>The models are known once Claude has started.</Empty>;
  return (
    <>
      {state.models.map((m) => {
        const on = current ? current.value === m.value : false;
        return (
          <Row
            key={m.value}
            active={on}
            onClick={() => {
              void setPaneModel(paneKey, m.value);
              onDone();
            }}
          >
            <span className="mt-0.5 w-4 shrink-0">{on && <Check className="size-4 text-accent-text" />}</span>
            <span className="min-w-0 flex-1">
              <span className="block text-foreground">
                {modelName(m, state.models)}
                {isDefaultModel(m) && <span className="ml-1.5 text-[11px] text-faint">default</span>}
              </span>
              {m.description && <span className="block text-xs text-muted-foreground">{m.description}</span>}
            </span>
          </Row>
        );
      })}
    </>
  );
}

const EFFORT_HINT: Record<string, string> = {
  low: 'Quick answers, little thinking',
  medium: 'Balanced',
  high: 'Thinks it through',
  xhigh: 'Thinks a lot',
  max: 'As much as it takes (this session only)',
};

function EffortPanel({ paneKey, state, onDone }: { paneKey: string; state: GuiAgentState; onDone: () => void }) {
  const model = currentModel(state);
  const levels = model && model.efforts.length > 0 ? model.efforts : DEFAULT_EFFORTS;
  return (
    <>
      {levels.map((level) => (
        <Row
          key={level}
          active={state.effort === level}
          onClick={() => {
            void setPaneEffort(paneKey, level);
            onDone();
          }}
        >
          <span className="mt-0.5 w-4 shrink-0">{state.effort === level && <Check className="size-4 text-accent-text" />}</span>
          <span className="min-w-0 flex-1">
            <span className="block text-foreground capitalize">{level}</span>
            <span className="block text-xs text-muted-foreground">{EFFORT_HINT[level] ?? ''}</span>
          </span>
        </Row>
      ))}
    </>
  );
}

function ContextPanel({ paneKey, state }: { paneKey: string; state: GuiAgentState }) {
  useEffect(() => void refreshPaneStatus(paneKey), [paneKey]);
  const ctx = state.context;
  if (!ctx) return <Loading />;
  const shown = ctx.categories.filter((c) => c.kind !== 'free' && c.tokens > 0);
  return (
    <div className="space-y-3 p-2">
      <div className="flex items-center gap-3">
        <ContextRing percentage={ctx.percentage} size={44} stroke={5} />
        <div>
          <p className="text-sm text-foreground">
            {formatTokens(ctx.total)} of {formatTokens(ctx.max)} tokens
          </p>
          <p className="text-xs text-muted-foreground">
            {ctx.percentage}% used{state.model ? ` · ${state.model}` : ''}
          </p>
        </div>
      </div>
      <ul className="space-y-1.5">
        {shown.map((c) => (
          <li key={c.name} className="text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className={cn('text-foreground', c.kind !== 'used' && 'text-muted-foreground')}>{c.name}</span>
              <span className="font-mono text-faint">{formatTokens(c.tokens)}</span>
            </div>
            <div className="mt-0.5 h-1 overflow-hidden rounded-full bg-muted">
              <div
                className={cn('h-full rounded-full', c.kind === 'used' ? 'bg-accent-text' : 'bg-faint')}
                style={{ width: `${Math.max(1, Math.min(100, (c.tokens / Math.max(1, ctx.max)) * 100))}%` }}
              />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function UsagePanel({ paneKey, state }: { paneKey: string; state: GuiAgentState }) {
  const [data, setData] = useState<{ cost: string | null; usage: Record<string, unknown> | null } | null>(null);
  useEffect(() => void loadPaneUsage(paneKey).then(setData), [paneKey]);
  if (!data) return <Loading />;
  const plan = typeof data.usage?.subscription_type === 'string' ? data.usage.subscription_type : null;
  return (
    <div className="space-y-2 p-2">
      {plan && (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <CircleDot className="size-3.5 text-accent-text" /> Plan: <span className="text-foreground">{plan}</span>
        </p>
      )}
      {state.limits && (state.limits.sevenDay || state.limits.fiveHour) && (
        <div className="rounded-md bg-surface-muted px-3 py-2.5">
          <PlanLimitsBars limits={state.limits} />
        </div>
      )}
      {data.cost ? (
        <pre className="av-code overflow-auto rounded-md bg-surface-muted px-3 py-2 font-mono text-xs whitespace-pre-wrap text-foreground">
          {data.cost}
        </pre>
      ) : (
        <Empty>Nothing to show yet.</Empty>
      )}
      <p className="text-[11px] text-faint">On a Claude plan, the cost is what the same usage would cost on the API: it is not billed.</p>
    </div>
  );
}
