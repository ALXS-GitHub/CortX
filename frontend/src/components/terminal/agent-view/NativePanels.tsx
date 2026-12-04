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
  Power,
  RefreshCw,
  RotateCw,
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
import { cn } from '@/lib/utils';
import {
  loadPaneMcp,
  loadPaneUsage,
  reconnectPaneMcp,
  refreshPaneStatus,
  reloadPanePlugins,
  setPaneEffort,
  setPaneModel,
  togglePaneMcp,
} from './agentGuiStore';
import type { NativePanel } from './slashCommands';
import type { GuiAgentState, McpServerInfo } from './streamJson';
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
        {panel === 'skills' && <SkillsPanel state={state} onInsert={onInsert} />}
        {panel === 'plugins' && <PluginsPanel paneKey={paneKey} state={state} />}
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

const STATUS_DOT: Record<string, string> = {
  connected: 'bg-st-done',
  pending: 'bg-st-progress animate-pulse',
  'needs-auth': 'bg-st-progress',
  failed: 'bg-st-blocked',
  disabled: 'bg-faint',
};

function McpPanel({ paneKey }: { paneKey: string }) {
  const [servers, setServers] = useState<McpServerInfo[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = () => void loadPaneMcp(paneKey).then(setServers);
  useEffect(load, [paneKey]);
  if (!servers) return <Loading />;
  const act = async (name: string, fn: () => Promise<void>) => {
    setBusy(name);
    await fn();
    setServers(await loadPaneMcp(paneKey));
    setBusy(null);
  };
  return (
    <>
      {servers.length === 0 && <Empty>No MCP server in this session.</Empty>}
      {servers.map((m) => (
        <Row key={m.name}>
          <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', STATUS_DOT[m.status] ?? 'bg-faint')} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-foreground">{m.name}</span>
            <span className="block text-xs text-muted-foreground">
              {m.status}
              {[m.transport, m.scope, m.source].filter(Boolean).length > 0 &&
                ` · ${[m.transport, m.scope, m.source].filter(Boolean).join(' · ')}`}
            </span>
            {m.error && <span className="mt-0.5 block break-words text-xs text-st-blocked">{m.error}</span>}
          </span>
          <span className="flex shrink-0 items-center gap-1">
            {busy === m.name ? (
              <Loader2 className="size-4 animate-spin text-muted-foreground" />
            ) : (
              <>
                {m.status !== 'disabled' && (
                  <button
                    type="button"
                    onClick={() => void act(m.name, () => reconnectPaneMcp(paneKey, m.name))}
                    className="grid size-7 place-items-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground"
                    title="Reconnect"
                    aria-label={`Reconnect ${m.name}`}
                  >
                    <RotateCw className="size-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void act(m.name, () => togglePaneMcp(paneKey, m.name, m.status === 'disabled'))}
                  className="grid size-7 place-items-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground"
                  title={m.status === 'disabled' ? 'Turn on' : 'Turn off'}
                  aria-label={`${m.status === 'disabled' ? 'Turn on' : 'Turn off'} ${m.name}`}
                >
                  <Power className={cn('size-3.5', m.status !== 'disabled' && 'text-st-done')} />
                </button>
              </>
            )}
          </span>
        </Row>
      ))}
      <div className="flex justify-end px-1 pt-1">
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-1 rounded-sm px-2 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <RefreshCw className="size-3" /> Refresh
        </button>
      </div>
    </>
  );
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

function SkillsPanel({ state, onInsert }: { state: GuiAgentState; onInsert: (text: string) => void }) {
  const names = new Set(state.info.skills);
  // A skill is also a command: its description comes from there.
  const skills = state.info.skills.length > 0 ? state.commands.filter((c) => names.has(c.name)) : state.commands.filter((c) => !c.builtin);
  const shownNames = new Set(skills.map((c) => c.name));
  const extra = state.info.skills.filter((n) => !shownNames.has(n));
  if (skills.length === 0 && extra.length === 0) return <Empty>No skill, or Claude has not started yet.</Empty>;
  return (
    <>
      {skills.map((c) => (
        <Row key={c.name} onClick={() => onInsert(`/${c.name} `)}>
          <Sparkles className="mt-0.5 size-4 shrink-0 text-accent-text" />
          <span className="min-w-0 flex-1">
            <span className="block font-mono text-xs text-foreground">/{c.name}</span>
            {c.description && <span className="mt-0.5 block text-xs text-muted-foreground">{c.description}</span>}
          </span>
        </Row>
      ))}
      {extra.map((n) => (
        <Row key={n} onClick={() => onInsert(`/${n} `)}>
          <Sparkles className="mt-0.5 size-4 shrink-0 text-accent-text" />
          <span className="font-mono text-xs text-foreground">/{n}</span>
        </Row>
      ))}
    </>
  );
}

function PluginsPanel({ paneKey, state }: { paneKey: string; state: GuiAgentState }) {
  const [reloading, setReloading] = useState(false);
  return (
    <>
      {state.info.plugins.length === 0 ? (
        <Empty>No plugin loaded{state.initialized ? '' : ' yet'}.</Empty>
      ) : (
        state.info.plugins.map((p) => (
          <Row key={p}>
            <Plug className="mt-0.5 size-4 shrink-0 text-accent-text" />
            <span className="text-foreground">{p}</span>
          </Row>
        ))
      )}
      <div className="flex justify-end px-1 pt-1">
        <button
          type="button"
          disabled={reloading}
          onClick={() => {
            setReloading(true);
            void reloadPanePlugins(paneKey).finally(() => setReloading(false));
          }}
          className="inline-flex items-center gap-1 rounded-sm px-2 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50"
        >
          {reloading ? <Loader2 className="size-3 animate-spin" /> : <RefreshCw className="size-3" />} Reload plugins and skills
        </button>
      </div>
    </>
  );
}

function AgentsPanel({ state, onInsert }: { state: GuiAgentState; onInsert: (text: string) => void }) {
  if (state.agents.length === 0) return <Empty>No sub-agent known yet.</Empty>;
  return (
    <>
      {state.agents.map((a) => (
        <Row key={a.name} onClick={() => onInsert(`Use the ${a.name} agent to `)}>
          <Bot className="mt-0.5 size-4 shrink-0 text-accent-text" />
          <span className="min-w-0 flex-1">
            <span className="block text-foreground">{a.name}</span>
            {a.description && <span className="mt-0.5 block text-xs text-muted-foreground">{a.description}</span>}
          </span>
        </Row>
      ))}
    </>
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
