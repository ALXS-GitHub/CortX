import { Check, Loader2 } from 'lucide-react';
import { StatusDot } from '@/components/ui/StatusDot';
import { PROVIDER_LABEL } from '@/components/agents/agentUtils';
import type { TerminalItem, TerminalType } from '@/components/layout/terminal-dnd/types';
import { formatDuration } from '@/lib/terminalNames';
import { cn } from '@/lib/utils';
import type { TerminalAgentInfo } from '@/types';
import type { TabLiveState } from './model';
import { useAgentPhase } from './agentsStore';
import { backgroundWorkLabel, useBackgroundWork, type BackgroundWork } from './agent-view/backgroundWork';
import { agentPhaseLabel, type AgentPhase } from './agentPhase';
import { useT } from '@/i18n';
import type { CSSProperties } from 'react';

const PHASE_COLOR: Record<AgentPhase, string> = {
  working: 'var(--agent-working)',
  'needs-you': 'var(--agent-needs-you)',
  done: 'var(--agent-done)',
  idle: 'var(--agent-idle)',
  unknown: 'var(--agent-idle)',
};

/**
 * The dot of an agent, in the agents' own colours (`agentColors.ts`) — none
 * of them is ever used by a shell, a service or a script dot.
 *
 * Pulsing = working, a calling ring = needs you (a question, a permission
 * prompt), solid = done and not looked at yet, a ring = idle. Codex, which
 * publishes no live status, gets the idle ring, faded.
 */
export function AgentPhaseDot({
  phase,
  needsInput,
  provider,
  size = 7,
  className,
  background,
}: {
  phase: AgentPhase;
  needsInput?: TerminalAgentInfo['needsInput'];
  provider?: TerminalAgentInfo['provider'];
  size?: number;
  className?: string;
  /** Work left running after the turn (`agent-view/backgroundWork.ts`): a turning ring around the dot. */
  background?: BackgroundWork | null;
}) {
  const t = useT();
  const phaseLabel = agentPhaseLabel(t.terminal.agentPhase, phase);
  const label =
    phase === 'needs-you' && needsInput
      ? `${phaseLabel} · ${needsInput === 'question' ? t.terminal.status.aQuestion : t.terminal.status.aPermission}`
      : phaseLabel;
  const base = provider ? `${PROVIDER_LABEL[provider]} · ${label}` : label;
  // While it works, its own pulse says enough.
  const ring = !!background && phase !== 'working';
  const title = ring ? `${base} · ${backgroundWorkLabel(background)}` : base;
  const dot = (
    <span
      className={cn(
        'sdot',
        phase === 'working' && 'live',
        phase === 'needs-you' && 'needs',
        phase === 'done' && 'fill',
        phase === 'unknown' && 'opacity-50',
        className
      )}
      style={{ width: size, height: size, '--sc': PHASE_COLOR[phase] } as CSSProperties}
      title={ring ? undefined : title}
      aria-label={ring ? undefined : title}
    />
  );
  if (!ring) return dot;
  return (
    <span
      className={cn('relative inline-grid shrink-0 place-items-center', className)}
      style={{ width: size + 6, height: size + 6, '--sc': PHASE_COLOR.working } as CSSProperties}
      title={title}
      aria-label={title}
    >
      {dot}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 animate-spin rounded-full border-[1.5px] border-[color:color-mix(in_srgb,var(--sc)_75%,transparent)] border-t-transparent border-r-transparent [animation-duration:1.6s]"
      />
    </span>
  );
}

/**
 * What an agent tab shows instead of the plain "a command is running"
 * spinner: `claude` keeps a command running from the moment it starts, so the
 * spinner said nothing about the agent. Its phase comes from `agentsStore`
 * (whether a finished turn has been seen is this window's to know).
 */
export function TerminalAgentGlyph({ agent, className }: { agent: TerminalAgentInfo; className?: string }) {
  const phase = useAgentPhase(agent.terminalId) ?? 'unknown';
  const background = useBackgroundWork(agent.terminalId);
  return (
    <AgentPhaseDot phase={phase} needsInput={agent.needsInput} provider={agent.provider} className={className} background={background} />
  );
}

/** Tooltip of a terminal's runtime dot, per status (`t.terminal.status.runtime`). */
function runtimeLabel(labels: Record<string, string>, status: string): string | undefined {
  return Object.prototype.hasOwnProperty.call(labels, status) ? labels[status] : undefined;
}

/**
 * The dot of a terminal nothing is happening in: no agent, no command running.
 *
 * A shell whose process is alive is `running`, and used to draw the green
 * pulse of a running service — the very dot an agent at work drew, so an idle
 * prompt and a busy agent looked the same (ticket #48). A shell at its prompt
 * is at rest: a solid grey dot, no motion. Services and scripts keep the
 * runtime dot (`running` still pulses green: a dev server *is* doing
 * something).
 */
export function TerminalRuntimeDot({
  type,
  status,
  size = 7,
  className,
}: {
  type?: TerminalType;
  status?: string | null;
  size?: number;
  className?: string;
}) {
  const t = useT();
  if (type === 'shell' && status === 'running') {
    return <StatusDot tone="ready" size={size} title={t.terminal.status.ready} className={className} />;
  }
  return (
    <StatusDot
      status={status ?? null}
      size={size}
      title={status ? runtimeLabel(t.terminal.status.runtime, status) : undefined}
      className={className}
    />
  );
}

/**
 * One terminal's dot where no spinner or result pill is drawn (the dock's
 * drag ghost, its hidden-terminals menu): the agent's own state when one runs
 * in it, else the runtime dot.
 */
export function TerminalItemDot({ item, className }: { item: TerminalItem; className?: string }) {
  if (item.agent) return <TerminalAgentGlyph agent={item.agent} className={className} />;
  return <TerminalRuntimeDot type={item.type} status={item.status} className={className} />;
}

/**
 * The dock's status language, in one place: the agent's own state when one
 * runs in the tab, else a spinner while a command runs, a green check /
 * red `✕ code` pill when one finished out of view, else the runtime dot
 * (quiet grey for a shell at its prompt).
 */
export function TerminalStatusGlyph({ live, className }: { live: TabLiveState; className?: string }) {
  const t = useT();
  if (live.agent) {
    return <TerminalAgentGlyph agent={live.agent} className={className} />;
  }
  if (live.running) {
    return (
      <Loader2 className={cn('size-3 shrink-0 animate-spin text-primary', className)} aria-label={t.terminal.status.commandRunning} />
    );
  }
  const attention = live.attention;
  if (attention) {
    const ok = attention.exitCode == null || attention.exitCode === 0;
    return (
      <span
        className={cn(
          'flex shrink-0 items-center gap-0.5 rounded-full px-1.5 font-mono text-[11px] leading-4',
          ok ? 'bg-success/15 text-success' : 'bg-destructive/15 text-destructive',
          className
        )}
        title={
          attention.command
            ? t.terminal.status.finished(attention.command, ok ? 'ok' : `exit ${attention.exitCode}`, formatDuration(attention.durationMs))
            : undefined
        }
      >
        {ok ? <Check className="size-2.5" /> : `✕ ${attention.exitCode ?? '?'}`}
      </span>
    );
  }
  return <TerminalRuntimeDot type={live.type} status={live.status} className={className} />;
}
