import { useContext, useEffect, useMemo, useState, type ComponentType, type ReactNode } from 'react';
import {
  Bot,
  Check,
  ChevronRight,
  Circle,
  CircleDot,
  Copy,
  Gauge,
  FileDiff,
  FilePlus2,
  FolderOpen,
  GitBranch,
  GitCompareArrows,
  Globe,
  Image as ImageIcon,
  ListChecks,
  Loader2,
  Plug,
  Search,
  SquareTerminal,
  X,
} from 'lucide-react';
import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import { agentGuiGitBranch, openAppUrl, openInEditor, openInExplorer, openTerminalPath, revealInFileManager } from '@/lib/tauri';
import { useLocale, useT } from '@/i18n';
import { cn } from '@/lib/utils';
import type { AgentMessage } from '@/types';
import { dataUrl, useLightbox } from './agentImageStore';
import { contextUsed, sessionPanel, type DocumentKind, type ItemStatus } from './sessionPanel';
import {
  BookOpen,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileType,
  Files,
  Globe as GlobeIcon,
  type LucideIcon,
} from 'lucide-react';

const DOCUMENT_ICON: Record<DocumentKind, LucideIcon> = {
  text: FileText,
  pdf: FileType,
  office: FileText,
  data: FileSpreadsheet,
  web: GlobeIcon,
  image: FileImage,
  notebook: BookOpen,
};
import type { GuiAgentState } from './streamJson';
import { openWork } from './sideArea';
import { SubagentOpenerContext } from './turnActions';
import { BackgroundTaskList } from './BackgroundTasks';
import { PlanLimitsBars } from './PlanLimits';

interface AgentSidePanelProps {
  paneKey: string;
  state: GuiAgentState;
  messages: AgentMessage[];
  busy: boolean;
  cwd: string;
}

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 100_000 ? 0 : 1)}k`;
  return String(n);
}

const STORE_KEY = 'cortx.agentPanel.closed';

/** Which sections are folded, remembered in this browser (a convenience). */
function useFolded(): [Set<string>, (id: string) => void] {
  const [folded, setFolded] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(STORE_KEY) ?? '[]') as string[]);
    } catch {
      return new Set();
    }
  });
  const toggle = (id: string) =>
    setFolded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        localStorage.setItem(STORE_KEY, JSON.stringify([...next]));
      } catch {
        /* private mode: not remembered */
      }
      return next;
    });
  return [folded, toggle];
}

function Section({
  id,
  title,
  icon: Icon,
  count,
  folded,
  onToggle,
  children,
}: {
  id: string;
  title: string;
  icon: ComponentType<{ className?: string }>;
  count?: ReactNode;
  folded: boolean;
  onToggle: (id: string) => void;
  children: ReactNode;
}) {
  return (
    <section className="border-b border-border/50 py-2 last:border-b-0">
      <button
        type="button"
        onClick={() => onToggle(id)}
        className="flex w-full items-center gap-2 px-3 py-1 text-left text-xs font-medium text-muted-foreground hover:text-foreground"
      >
        <Icon className="size-3.5 shrink-0" />
        <span className="flex-1">{title}</span>
        {count !== undefined && <span className="text-xs font-normal text-faint tabular-nums">{count}</span>}
        <ChevronRight className={cn('size-3.5 shrink-0 transition-transform', !folded && 'rotate-90')} />
      </button>
      {!folded && <div className="px-3 pt-1.5 pb-1">{children}</div>}
    </section>
  );
}

function Fact({ label, children, title }: { label: string; children: ReactNode; title?: string }) {
  return (
    <div className="flex min-w-0 items-center gap-2 py-0.5 text-xs" title={title}>
      <span className="w-16 shrink-0 text-faint">{label}</span>
      <span className="min-w-0 flex-1 truncate text-foreground">{children}</span>
    </div>
  );
}

function StatusIcon({ status }: { status: ItemStatus | 'stopped' }) {
  if (status === 'running') return <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" />;
  if (status === 'done') return <Check className="size-3.5 shrink-0 text-st-done" />;
  if (status === 'stopped') return <Circle className="size-3.5 shrink-0 text-faint" />;
  return <X className="size-3.5 shrink-0 text-st-blocked" />;
}

/**
 * The side panel of the agent view (ticket CORT-62), the way the Claude
 * desktop app has one: the session (model, folder, branch, version), how
 * full its context is, its connectors, and what the agent is working
 * through — the to-do list, the sub-agents, the background commands, the
 * files it changed, the images, the web pages it read.
 */
export function AgentSidePanel({ paneKey, state, messages, busy, cwd }: AgentSidePanelProps) {
  const all = useT();
  const t = all.agentPanels.sidePanel;
  const locale = useLocale();
  const [folded, toggle] = useFolded();
  // Again on a change of language: it names the images and sub-agents it lists.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const panel = useMemo(() => sessionPanel(messages, busy), [messages, busy, locale]);
  const openImages = useLightbox((s) => s.open);
  const openSubagent = useContext(SubagentOpenerContext);
  const dir = state.info.cwd ?? cwd;

  // The branch, again after each turn (the agent may have switched it).
  const [branch, setBranch] = useState<string | null>(null);
  useEffect(() => {
    if (!dir || busy) return;
    let alive = true;
    agentGuiGitBranch(dir)
      .then((b) => alive && setBranch(b))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [dir, busy, state.turns]);

  const used = contextUsed(state.usage);
  const ctxWindow = state.contextWindow;
  const pct = ctxWindow ? Math.min(100, Math.round((used / ctxWindow) * 100)) : null;
  const todosDone = panel.todos.filter((t) => t.status === 'completed').length;
  const runningAgents = panel.subagents.filter((a) => a.status === 'running').length;
  const runningBg = panel.background.filter((b) => b.status === 'running').length;
  // Claude Code's own account of the work beside the conversation (its
  // task events), when it gave one; the conversation's tool calls otherwise
  // (a resumed session's past, an older Claude Code).
  const liveTasks = Object.values(state.tasks).filter((t) => !t.ambient);
  const runningTasks = liveTasks.filter((t) => t.status === 'running' || t.status === 'pending' || t.status === 'paused').length;
  const connected = state.info.mcpServers.filter((m) => m.status === 'connected').length;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
        <Section id="session" title={t.sections.environment} icon={SquareTerminal} folded={folded.has('session')} onToggle={toggle}>
          {state.model && <Fact label={t.facts.model}>{<span className="font-mono text-xs">{state.model}</span>}</Fact>}
          <Fact label={t.facts.mode}>{t.modes[state.permissionMode ?? 'default'] ?? state.permissionMode}</Fact>
          {dir && (
            <Fact label={t.facts.folder} title={dir}>
              <button
                type="button"
                onClick={() => void openInExplorer(dir)}
                className="inline-flex max-w-full items-center gap-1 hover:text-primary"
              >
                <FolderOpen className="size-3 shrink-0" />
                <span className="truncate font-mono text-xs">{dir.split(/[\\/]/).filter(Boolean).pop()}</span>
              </button>
            </Fact>
          )}
          {branch && (
            <Fact label={t.facts.branch}>
              <span className="inline-flex items-center gap-1 font-mono text-xs">
                <GitBranch className="size-3 shrink-0" />
                {branch}
              </span>
            </Fact>
          )}
          {state.info.version && <Fact label={t.facts.version}>Claude Code {state.info.version}</Fact>}
          {state.info.account && <Fact label={t.facts.account}>{state.info.account}</Fact>}
          {state.sessionId && (
            <Fact label={t.facts.session} title={state.sessionId}>
              <button
                type="button"
                onClick={() => void writeText(state.sessionId!)}
                className="inline-flex max-w-full items-center gap-1 font-mono text-xs hover:text-primary"
              >
                <Copy className="size-3 shrink-0" />
                <span className="truncate">{state.sessionId.slice(0, 8)}</span>
              </button>
            </Fact>
          )}
        </Section>

        <Section
          id="context"
          title={t.sections.context}
          icon={CircleDot}
          count={pct !== null ? `${pct}%` : used ? formatTokens(used) : undefined}
          folded={folded.has('context')}
          onToggle={toggle}
        >
          {used > 0 ? (
            <>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                <div
                  className={cn(
                    'h-full rounded-full transition-all',
                    pct !== null && pct > 85 ? 'bg-st-blocked' : pct !== null && pct > 60 ? 'bg-st-progress' : 'bg-accent-text',
                  )}
                  style={{ width: `${pct ?? 0}%` }}
                />
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground">
                {t.tokens(formatTokens(used), ctxWindow ? formatTokens(ctxWindow) : null)}
              </p>
            </>
          ) : (
            <p className="text-xs text-faint">{t.nothingUsed}</p>
          )}
          {(state.costUsd !== null || state.turns > 0) && (
            <p className="mt-1 text-xs text-faint">
              {state.turns > 0 && t.turns(state.turns)}
              {state.turns > 0 && state.costUsd !== null && ' · '}
              {state.costUsd !== null && `$${state.costUsd.toFixed(2)}`}
            </p>
          )}
        </Section>

        {state.limits && (state.limits.sevenDay || state.limits.fiveHour) && (
          <Section
            id="limits"
            title={t.sections.limits}
            icon={Gauge}
            count={state.limits.sevenDay?.utilization != null ? t.weekPct(Math.round(state.limits.sevenDay.utilization)) : undefined}
            folded={folded.has('limits')}
            onToggle={toggle}
          >
            <PlanLimitsBars limits={state.limits} />
          </Section>
        )}

        {panel.todos.length > 0 && (
          <Section
            id="todos"
            title={t.sections.todos}
            icon={ListChecks}
            count={`${todosDone}/${panel.todos.length}`}
            folded={folded.has('todos')}
            onToggle={toggle}
          >
            <ul className="space-y-1">
              {panel.todos.map((t, i) => (
                <li key={i} className="flex items-start gap-2 text-xs">
                  {t.status === 'completed' ? (
                    <Check className="mt-0.5 size-3.5 shrink-0 text-st-done" />
                  ) : t.status === 'in_progress' ? (
                    <CircleDot className="mt-0.5 size-3.5 shrink-0 animate-pulse text-primary" />
                  ) : (
                    <Circle className="mt-0.5 size-3.5 shrink-0 text-faint" />
                  )}
                  <span
                    className={cn(
                      'min-w-0 break-words',
                      t.status === 'completed' && 'text-muted-foreground line-through',
                      t.status === 'in_progress' && 'font-medium text-foreground',
                    )}
                  >
                    {t.status === 'in_progress' && t.activeForm ? t.activeForm : t.content}
                  </span>
                </li>
              ))}
            </ul>
          </Section>
        )}

        {liveTasks.length > 0 && (
          <Section
            id="tasks-bg"
            title={t.sections.backgroundTasks}
            icon={Bot}
            count={runningTasks > 0 ? t.running(runningTasks) : liveTasks.length}
            folded={folded.has('tasks-bg')}
            onToggle={toggle}
          >
            <BackgroundTaskList paneKey={paneKey} tasks={state.tasks} />
          </Section>
        )}

        {liveTasks.length === 0 && panel.subagents.length > 0 && (
          <Section
            id="agents"
            title={t.sections.subagents}
            icon={Bot}
            count={runningAgents > 0 ? t.running(runningAgents) : panel.subagents.length}
            folded={folded.has('agents')}
            onToggle={toggle}
          >
            <ul className="space-y-1.5">
              {panel.subagents.map((a) => (
                <li key={a.id}>
                  <button
                    type="button"
                    onClick={() => openSubagent?.({ agentId: null, toolUseId: a.id, title: a.description })}
                    className="flex w-full items-start gap-2 rounded-md px-1 py-0.5 text-left text-xs hover:bg-accent"
                  >
                  <span className="mt-0.5">
                    <StatusIcon status={a.status} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-foreground" title={a.description}>
                      {a.description}
                    </span>
                    {a.kind && <span className="block text-xs text-faint">{a.kind}</span>}
                    {a.status === 'running' && state.subagents[a.id] && (
                      <span className="block truncate text-xs text-muted-foreground">↳ {state.subagents[a.id]}</span>
                    )}
                  </span>
                  </button>
                </li>
              ))}
            </ul>
          </Section>
        )}

        {liveTasks.length === 0 && panel.background.length > 0 && (
          <Section
            id="background"
            title={t.sections.background}
            icon={SquareTerminal}
            count={runningBg > 0 ? t.running(runningBg) : panel.background.length}
            folded={folded.has('background')}
            onToggle={toggle}
          >
            <ul className="space-y-1.5">
              {panel.background.map((b) => (
                <li key={b.id} className="flex items-start gap-2 text-xs" title={b.command}>
                  <span className="mt-0.5">
                    <StatusIcon status={b.status === 'running' ? 'running' : b.status === 'stopped' ? 'stopped' : 'failed'} />
                  </span>
                  <span className="min-w-0 flex-1">
                    {b.description && <span className="block truncate text-foreground">{b.description}</span>}
                    <span className="block truncate font-mono text-xs text-muted-foreground">{b.command}</span>
                  </span>
                </li>
              ))}
            </ul>
          </Section>
        )}

        {panel.documents.length > 0 && (
          <Section id="documents" title={t.sections.documents} icon={Files} count={panel.documents.length} folded={folded.has('documents')} onToggle={toggle}>
            <ul className="space-y-0.5">
              {panel.documents.map((d) => {
                const Icon = DOCUMENT_ICON[d.kind];
                return (
                  <li key={d.path} className="group/doc flex items-center gap-1">
                    <button
                      type="button"
                      // Read in the workspace's Files tab; PDF and Office files in their own app.
                      onClick={() =>
                        d.kind === 'pdf' || d.kind === 'office' ? void openTerminalPath(d.path) : openWork(paneKey, 'files', { file: d.path })
                      }
                      className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1 py-1 text-left text-xs hover:bg-accent"
                      title={t.openDocument(d.path)}
                    >
                      <Icon className="size-4 shrink-0 text-accent-text" />
                      <span className="min-w-0 flex-1 truncate text-foreground">{d.name}</span>
                      <span className="shrink-0 text-[10px] text-faint">{d.created ? t.documentNew : t.documentEdited}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void revealInFileManager(d.path)}
                      className="grid size-6 shrink-0 place-items-center rounded-md text-faint opacity-0 hover:bg-accent hover:text-foreground group-hover/doc:opacity-100"
                      title={t.showInFolder}
                      aria-label={t.showNamedInFolder(d.name)}
                    >
                      <FolderOpen className="size-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </Section>
        )}

        {panel.changes.length > 0 && (
          <Section
            id="changes"
            title={t.sections.changes}
            icon={FileDiff}
            count={panel.changes.length}
            folded={folded.has('changes')}
            onToggle={toggle}
          >
            <ul className="space-y-0.5">
              {panel.changes.map((c) => (
                <li key={c.path}>
                  <button
                    type="button"
                    onClick={() => void openInEditor(c.path)}
                    className="flex w-full items-center gap-2 rounded-md px-1 py-0.5 text-left text-xs hover:bg-accent"
                    title={t.openInEditor(c.path)}
                  >
                    {c.created ? (
                      <FilePlus2 className="size-3.5 shrink-0 text-st-done" />
                    ) : (
                      <FileDiff className="size-3.5 shrink-0 text-muted-foreground" />
                    )}
                    <span className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">{c.name}</span>
                    <span className="shrink-0 font-mono text-[11px]">
                      {c.added > 0 && <span className="text-st-done">+{c.added}</span>}
                      {c.removed > 0 && <span className="ml-1 text-st-blocked">−{c.removed}</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => openWork(paneKey, 'changes')}
              className="mt-1.5 inline-flex items-center gap-1 rounded-md px-1 py-0.5 text-xs text-accent-text hover:bg-accent"
            >
              <GitCompareArrows className="size-3.5" />
              {t.reviewChanges}
            </button>
          </Section>
        )}

        {panel.images.length > 0 && (
          <Section id="images" title={t.sections.images} icon={ImageIcon} count={panel.images.length} folded={folded.has('images')} onToggle={toggle}>
            <div className="grid grid-cols-3 gap-1.5">
              {panel.images.map((img, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() =>
                    openImages(
                      panel.images.map((x) => ({
                        src: dataUrl(x.image),
                        alt: x.label,
                      })),
                      i,
                    )
                  }
                  className="aspect-square overflow-hidden rounded-md border border-border bg-surface-muted hover:ring-2 hover:ring-accent-text/50"
                  title={img.label}
                >
                  <img src={dataUrl(img.image)} alt={img.label} className="size-full object-cover" loading="lazy" />
                </button>
              ))}
            </div>
          </Section>
        )}

        {panel.sources.length > 0 && (
          <Section id="sources" title={t.sections.sources} icon={Globe} count={panel.sources.length} folded={folded.has('sources')} onToggle={toggle}>
            <ul className="space-y-0.5">
              {panel.sources.map((src, i) => (
                <li key={i}>
                  {src.url ? (
                    <button
                      type="button"
                      onClick={() => void openAppUrl(src.url!)}
                      className="flex w-full items-center gap-2 rounded-md px-1 py-0.5 text-left text-xs hover:bg-accent"
                      title={src.url}
                    >
                      <Globe className="size-3.5 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate text-foreground">{src.label}</span>
                    </button>
                  ) : (
                    <span className="flex items-center gap-2 px-1 py-0.5 text-xs text-muted-foreground">
                      <Search className="size-3.5 shrink-0" />
                      <span className="min-w-0 flex-1 truncate">{src.label}</span>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </Section>
        )}

        <Section
          id="connectors"
          title={t.sections.connectors}
          icon={Plug}
          count={state.info.mcpServers.length > 0 ? `${connected}/${state.info.mcpServers.length}` : undefined}
          folded={folded.has('connectors')}
          onToggle={toggle}
        >
          {state.info.mcpServers.length === 0 ? (
            <p className="text-xs text-faint">{state.initialized ? t.noMcp : t.mcpUnknown}</p>
          ) : (
            <ul className="space-y-0.5">
              {state.info.mcpServers.map((m) => (
                <li key={m.name} className="flex items-center gap-2 py-0.5 text-xs">
                  <span
                    className={cn(
                      'size-1.5 shrink-0 rounded-full',
                      m.status === 'connected' ? 'bg-st-done' : m.status === 'pending' ? 'animate-pulse bg-st-progress' : 'bg-st-blocked',
                    )}
                  />
                  <span className="min-w-0 flex-1 truncate text-foreground">{m.name}</span>
                  <span className="text-xs text-faint">{all.agentPanels.catalog.mcp.status[m.status] ?? m.status}</span>
                </li>
              ))}
            </ul>
          )}
          {(state.info.skills.length > 0 || state.info.plugins.length > 0 || state.info.tools > 0) && (
            <p className="mt-1.5 text-xs text-faint">
              {[
                state.info.tools > 0 && t.tools(state.info.tools),
                state.info.skills.length > 0 && t.skills(state.info.skills.length),
                state.info.plugins.length > 0 && t.plugins(state.info.plugins.length),
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
        </Section>
    </div>
  );
}
