/**
 * The view's screens for Claude Code's settings commands (ticket CORT-62):
 * `/memory` (the CLAUDE.md files it reads), `/permissions` (its rules, with
 * where each comes from), `/hooks` (what runs on which event), `/config`
 * (what the session runs with) and `/fast`. Read from Claude Code itself
 * over the control channel — `read_file`, `list_permission_rules`,
 * `get_hooks_listing`, `get_settings` — so they show what the session
 * really applies. Editing happens in the settings files (opened in your
 * editor), as `/permissions` and `/hooks` are read-only menus in the TUI too.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { homeDir, join } from '@tauri-apps/api/path';
import { Ban, Check, CircleHelp, ExternalLink, FileText, Loader2, Zap } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { openInEditor } from '@/lib/tauri';
import { cn } from '@/lib/utils';
import { askPane, setPaneFastMode } from './agentGuiStore';
import type { GuiAgentState } from './streamJson';
import { ScopeBadge, SearchBar } from './CatalogList';

function Loading() {
  return (
    <div className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
      <Loader2 className="size-4 animate-spin" /> Asking Claude Code…
    </div>
  );
}

function Note({ children, error }: { children: ReactNode; error?: boolean }) {
  return <p className={cn('px-3 py-4 text-center text-sm', error ? 'text-st-blocked' : 'text-muted-foreground')}>{children}</p>;
}

function Heading({ children }: { children: ReactNode }) {
  return <h4 className="px-3 pt-2 pb-1 text-[11px] font-medium tracking-wide text-faint uppercase">{children}</h4>;
}

/** Ask once, when the panel opens. */
function useAsk(paneKey: string, subtype: string, request?: Record<string, unknown>) {
  const [answer, setAnswer] = useState<{ response: Record<string, unknown> | null; error: string | null } | null>(null);
  const body = JSON.stringify(request ?? {});
  useEffect(() => {
    let alive = true;
    void askPane(paneKey, subtype, JSON.parse(body) as Record<string, unknown>).then((a) => alive && setAnswer(a));
    return () => {
      alive = false;
    };
  }, [paneKey, subtype, body]);
  return answer;
}

/** The settings files of a session: yours, the project's (shared), the project's local one (yours only). */
function useSettingsFiles(cwd: string): { label: string; path: string }[] {
  const [home, setHome] = useState<string | null>(null);
  useEffect(() => void homeDir().then(setHome), []);
  const sep = cwd.includes('\\') ? '\\' : '/';
  const files: { label: string; path: string }[] = [];
  if (home) files.push({ label: 'Yours (every project)', path: [home.replace(/[\\/]$/, ''), '.claude', 'settings.json'].join(sep) });
  if (cwd) {
    files.push({ label: 'This project (shared)', path: [cwd, '.claude', 'settings.json'].join(sep) });
    files.push({ label: 'This project (yours only)', path: [cwd, '.claude', 'settings.local.json'].join(sep) });
  }
  return files;
}

function OpenFiles({ cwd, title }: { cwd: string; title: string }) {
  const files = useSettingsFiles(cwd);
  return (
    <div className="mt-2 border-t border-border/60 px-3 pt-2 pb-1">
      <p className="mb-1.5 text-[11px] text-faint">{title}</p>
      <div className="flex flex-wrap gap-1.5">
        {files.map((f) => (
          <button
            key={f.path}
            type="button"
            title={f.path}
            onClick={() => void openInEditor(f.path)}
            className="inline-flex h-6 items-center gap-1.5 rounded-sm border border-border px-2 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <ExternalLink className="size-3" />
            {f.label}
          </button>
        ))}
      </div>
    </div>
  );
}

const SOURCE_LABEL: Record<string, string> = {
  userSettings: 'Your settings',
  projectSettings: 'Project settings',
  localSettings: 'Project local settings',
  flagSettings: 'This session (flags)',
  policySettings: 'Managed policy',
  cliArg: 'Command line',
  command: 'Slash command',
  session: 'This session',
  mcpMount: 'Connector',
  toolsNarrowing: 'Tool list',
  mcpServerPolicy: 'Connector policy',
  hostCredential: 'Host',
};

// ---------------------------------------------------------------------------
// /memory
// ---------------------------------------------------------------------------

interface MemoryFile {
  label: string;
  hint: string;
  path: string;
  /** Its first lines, null when it does not exist (or cannot be read). */
  preview: string | null;
}

export function MemoryPanel({ paneKey, cwd, onInsert }: { paneKey: string; cwd: string; onInsert: (text: string) => void }) {
  const [files, setFiles] = useState<MemoryFile[] | null>(null);
  useEffect(() => {
    let alive = true;
    void (async () => {
      const home = await homeDir();
      const wanted = [
        { label: 'Yours', hint: 'every project', path: await join(home, '.claude', 'CLAUDE.md') },
        ...(cwd
          ? [
              { label: 'Project', hint: 'shared with the repository', path: await join(cwd, 'CLAUDE.md') },
              { label: 'Project', hint: 'in .claude/', path: await join(cwd, '.claude', 'CLAUDE.md') },
              { label: 'Project, local', hint: 'yours only, not committed', path: await join(cwd, 'CLAUDE.local.md') },
            ]
          : []),
      ];
      const out: MemoryFile[] = [];
      for (const f of wanted) {
        const { response } = await askPane(paneKey, 'read_file', { path: f.path, max_bytes: 600 });
        const contents = typeof response?.contents === 'string' ? response.contents : null;
        out.push({ ...f, preview: contents });
      }
      if (alive) setFiles(out);
    })();
    return () => {
      alive = false;
    };
  }, [paneKey, cwd]);
  if (!files) return <Loading />;
  return (
    <div>
      {files.map((f) => (
        <div key={f.path} className="flex items-start gap-3 rounded-md px-3 py-2">
          <FileText className={cn('mt-0.5 size-4 shrink-0', f.preview !== null ? 'text-accent-text' : 'text-faint')} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-sm">
              <span className="text-foreground">{f.label}</span>
              <span className="text-xs text-faint">{f.hint}</span>
            </div>
            <p className="truncate font-mono text-[11px] text-muted-foreground" title={f.path}>
              {f.path}
            </p>
            {f.preview !== null ? (
              <p className="mt-1 line-clamp-2 text-xs whitespace-pre-wrap text-muted-foreground">{f.preview.trim() || '(empty)'}</p>
            ) : (
              <p className="mt-1 text-xs text-faint">Not there yet.</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => void openInEditor(f.path)}
            className="inline-flex h-6 shrink-0 items-center gap-1.5 rounded-sm border border-border px-2 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <ExternalLink className="size-3" />
            {f.preview !== null ? 'Open' : 'Create'}
          </button>
        </div>
      ))}
      <div className="mt-1 border-t border-border/60 px-3 pt-2 pb-1">
        <button type="button" onClick={() => onInsert('Remember in CLAUDE.md: ')} className="text-xs text-primary hover:underline">
          Ask Claude to remember something…
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// /permissions
// ---------------------------------------------------------------------------

interface RuleEntry {
  behavior: 'allow' | 'deny' | 'ask';
  source: string;
  rule: string;
  description?: { prefix: string; emphasis?: string; suffix?: string };
  editability: string;
  notInEffect?: boolean;
}

/** Every word of the query in the text. */
function matches(text: string, query: string): boolean {
  const t = text.toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((w) => t.includes(w));
}

const BEHAVIOR: Record<RuleEntry['behavior'], { title: string; icon: typeof Check; tone: string }> = {
  allow: { title: 'Allowed', icon: Check, tone: 'text-st-done' },
  ask: { title: 'Asks first', icon: CircleHelp, tone: 'text-st-progress' },
  deny: { title: 'Denied', icon: Ban, tone: 'text-st-blocked' },
};

export function PermissionsPanel({ paneKey, cwd }: { paneKey: string; cwd: string }) {
  const answer = useAsk(paneKey, 'list_permission_rules');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  if (!answer) return <Loading />;
  if (answer.error) return <Note error>{answer.error}</Note>;
  const state = (answer.response?.state ?? {}) as {
    rules?: RuleEntry[];
    workspaceDirectories?: { path: string; source: string }[];
    managedOnly?: boolean;
  };
  const allRules = state.rules ?? [];
  const rules = allRules.filter(
    (r) =>
      (filter === 'all' || r.behavior === filter || `scope:${r.source}` === filter) &&
      matches(`${r.rule} ${r.source} ${r.description?.prefix ?? ''}${r.description?.emphasis ?? ''}${r.description?.suffix ?? ''}`, query)
  );
  const dirs = state.workspaceDirectories ?? [];
  const sources = [...new Set(allRules.map((r) => r.source))];
  return (
    <div>
      {allRules.length > 0 && (
        <SearchBar
          query={query}
          onQuery={setQuery}
          placeholder={`Search ${allRules.length} rules`}
          filter={filter}
          onFilter={setFilter}
          filters={[
            { id: 'all', label: 'All', count: allRules.length },
            ...(['allow', 'ask', 'deny'] as const)
              .map((b) => ({ id: b, label: BEHAVIOR[b].title, count: allRules.filter((r) => r.behavior === b).length }))
              .filter((f) => f.count > 0),
            ...sources.map((src) => ({ id: `scope:${src}`, label: SOURCE_LABEL[src] ?? src, count: allRules.filter((r) => r.source === src).length })),
          ]}
        />
      )}
      {allRules.length > 0 && rules.length === 0 && <Note>Nothing matches.</Note>}
      {state.managedOnly && <p className="px-3 py-1 text-xs text-st-progress">Your organization's policy applies its own rules only.</p>}
      {allRules.length === 0 && <Note>No rules: Claude asks before anything that needs a permission.</Note>}
      {(['allow', 'ask', 'deny'] as const).map((behavior) => {
        const list = rules.filter((r) => r.behavior === behavior);
        if (list.length === 0) return null;
        const { title, icon: Icon, tone } = BEHAVIOR[behavior];
        return (
          <div key={behavior}>
            <Heading>
              {title} · {list.length}
            </Heading>
            {list.map((r, i) => (
              <div
                key={`${r.source}:${r.rule}:${i}`}
                className={cn('flex items-start gap-2.5 rounded-md px-3 py-1.5', r.notInEffect && 'opacity-50')}
              >
                <Icon className={cn('mt-0.5 size-3.5 shrink-0', tone)} />
                <div className="min-w-0 flex-1">
                  <p className="font-mono text-xs break-all text-foreground">{r.rule}</p>
                  {r.description && (
                    <p className="text-xs text-muted-foreground">
                      {r.description.prefix}
                      {r.description.emphasis && <span className="font-medium text-foreground">{r.description.emphasis}</span>}
                      {r.description.suffix}
                    </p>
                  )}
                </div>
                <span className="shrink-0" title={r.notInEffect ? 'Ignored: the managed policy decides' : r.editability}>
                  <ScopeBadge scope={r.source} />
                </span>
              </div>
            ))}
          </div>
        );
      })}
      {dirs.length > 0 && (
        <div>
          <Heading>Other folders Claude may work in</Heading>
          {dirs.map((d) => (
            <div key={d.path} className="flex items-center gap-2 px-3 py-1 text-xs">
              <span className="min-w-0 flex-1 truncate font-mono text-foreground" title={d.path}>
                {d.path}
              </span>
              <span className="shrink-0 text-[11px] text-faint">{SOURCE_LABEL[d.source] ?? d.source}</span>
            </div>
          ))}
        </div>
      )}
      <OpenFiles cwd={cwd} title="Rules are kept in the settings files (permissions.allow / ask / deny):" />
    </div>
  );
}

// ---------------------------------------------------------------------------
// /hooks
// ---------------------------------------------------------------------------

interface HookEntry {
  event: string;
  matcher: string;
  sourceLabel: string;
  type: string;
  displayText: string;
  commandText: string;
  disabled?: true;
  runsInBackground?: boolean;
}

export function HooksPanel({ paneKey, cwd }: { paneKey: string; cwd: string }) {
  const answer = useAsk(paneKey, 'get_hooks_listing');
  const [query, setQuery] = useState('');
  if (!answer) return <Loading />;
  if (answer.error) return <Note error>{answer.error}</Note>;
  const allHooks = (answer.response?.hooks ?? []) as HookEntry[];
  const hooks = allHooks.filter((h) => matches(`${h.event} ${h.matcher} ${h.displayText} ${h.commandText} ${h.sourceLabel}`, query));
  const events = (answer.response?.events ?? []) as { name: string; summary: string }[];
  const policy = (answer.response?.policy ?? {}) as Record<string, unknown>;
  const blocked = Object.entries(policy).some(([, v]) => v === true);
  return (
    <div>
      {blocked && <p className="px-3 py-1 text-xs text-st-progress">A policy keeps some hooks from running.</p>}
      {allHooks.length > 0 && <SearchBar query={query} onQuery={setQuery} placeholder={`Search ${allHooks.length} hooks`} />}
      {allHooks.length === 0 && <Note>No hooks: nothing runs on Claude's events.</Note>}
      {allHooks.length > 0 && hooks.length === 0 && <Note>Nothing matches.</Note>}
      {events.map((e) => {
        const list = hooks.filter((h) => h.event === e.name);
        if (list.length === 0) return null;
        return (
          <div key={e.name}>
            <Heading>
              {e.name} — {e.summary}
            </Heading>
            {list.map((h, i) => (
              <div key={`${h.event}:${i}`} className={cn('rounded-md px-3 py-1.5', h.disabled && 'opacity-50')} title={h.commandText}>
                <div className="flex items-center gap-2 text-xs">
                  {h.matcher && <span className="rounded-sm bg-muted px-1.5 font-mono text-[11px] text-muted-foreground">{h.matcher}</span>}
                  <span className="min-w-0 flex-1 truncate font-mono text-foreground">{h.displayText}</span>
                  <span className="shrink-0 text-[11px] text-faint">
                    {h.type} · {h.sourceLabel}
                    {h.runsInBackground ? ' · background' : ''}
                    {h.disabled ? ' · not run' : ''}
                  </span>
                </div>
              </div>
            ))}
          </div>
        );
      })}
      <OpenFiles cwd={cwd} title="Hooks are kept in the settings files (hooks):" />
    </div>
  );
}

// ---------------------------------------------------------------------------
// /config and /fast
// ---------------------------------------------------------------------------

const FAST_REASON: Record<string, string> = {
  free: 'Not on a free plan',
  preference: 'Turned off by your organization',
  extra_usage_disabled: 'Needs extra usage, which is off for your account',
  network_error: 'Could not check its availability (network)',
  not_first_party: 'Not available with this API provider',
  disabled_by_env: 'Turned off by an environment variable',
  model_not_allowed: 'Not available for this model',
  sdk_opt_in_required: 'Off until you turn it on here',
  pending: 'Checking whether it is available…',
  unknown: 'Not available right now',
};

export function FastModeRow({ paneKey, state }: { paneKey: string; state: GuiAgentState }) {
  const on = state.fast.requested ?? state.fast.state === 'on';
  const status =
    state.fast.state === 'cooldown'
      ? 'Paused after a rate limit; back soon'
      : state.fast.reason && state.fast.reason !== 'sdk_opt_in_required'
        ? (FAST_REASON[state.fast.reason] ?? state.fast.reason)
        : on
          ? state.fast.state === 'on'
            ? 'On: answers come faster'
            : 'On from the next answer'
          : 'Faster answers from the same model, at a higher usage rate';
  return (
    <div className="flex items-start gap-3 rounded-md px-3 py-2">
      <Zap className={cn('mt-0.5 size-4 shrink-0', on ? 'text-st-progress' : 'text-faint')} />
      <div className="min-w-0 flex-1">
        <p className="text-sm text-foreground">Fast mode</p>
        <p className="text-xs text-muted-foreground">{status}</p>
      </div>
      <Switch checked={on} onCheckedChange={(v) => void setPaneFastMode(paneKey, v)} aria-label="Fast mode" />
    </div>
  );
}

export function ConfigPanel({ paneKey, state, cwd }: { paneKey: string; state: GuiAgentState; cwd: string }) {
  const answer = useAsk(paneKey, 'get_settings');
  if (!answer) return <Loading />;
  if (answer.error) return <Note error>{answer.error}</Note>;
  const applied = (answer.response?.applied ?? {}) as Record<string, unknown>;
  const sources = (answer.response?.sources ?? []) as { source: string }[];
  const facts: [string, ReactNode][] = [
    ['Model', applied.model ? <span className="font-mono">{String(applied.model)}</span> : '—'],
    ['Effort', applied.effort ? String(applied.effort) : '—'],
    ['Permission mode', state.permissionMode ?? 'default'],
    ['Output style', state.info.outputStyle ?? 'default'],
    ['API', applied.apiProvider === 'firstParty' ? 'Anthropic' : String(applied.apiProvider ?? '—')],
    ['Claude Code', state.info.version ?? '—'],
    ['Settings read', sources.length > 0 ? sources.map((s) => SOURCE_LABEL[s.source] ?? s.source).join(', ') : 'none'],
  ];
  return (
    <div>
      <FastModeRow paneKey={paneKey} state={state} />
      <Heading>This session</Heading>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 px-3 pb-1 text-xs">
        {facts.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-faint">{k}</dt>
            <dd className="min-w-0 truncate text-foreground">{v}</dd>
          </div>
        ))}
      </dl>
      <OpenFiles cwd={cwd} title="Change the rest in the settings files:" />
    </div>
  );
}
