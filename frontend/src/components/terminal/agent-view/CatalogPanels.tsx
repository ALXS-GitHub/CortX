/**
 * The agent view's /skills, /plugins, /mcp and /agents panels, as Claude
 * Code's terminal menus work (`CatalogList.tsx` for the pieces): search,
 * filters by state and scope, one line per item with its switch.
 *
 * - Skills: Claude Code's own /skills menu (`get_skills_dialog`): where each
 *   comes from, its cost in tokens, its state (on, name only, only when you
 *   type it, off) — set as the menu does (`claude edit-skill-overrides`, in
 *   this project's `.claude/settings.local.json`).
 * - Plugins: `claude plugin list --json --available`: installed ones by
 *   scope, on or off, and what the marketplaces offer, to install.
 * - Connectors (MCP): the session's servers (`mcp_status`), by scope.
 * - Sub-agents: the agents Claude can start.
 */
import { useEffect, useMemo, useState } from 'react';
import { CornerDownLeft, Download, Loader2, RefreshCw, RotateCw, Trash2, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { msg, useT } from '@/i18n';
import { cn } from '@/lib/utils';
import {
  Detail,
  GroupHeading,
  ItemRow,
  NoMatch,
  ScopeBadge,
  SearchBar,
  SmallButton,
  Switch,
  type Filter,
} from './CatalogList';
import { scopeLabel, useSearch } from './catalogSearch';
import {
  loadPaneMcp,
  loadPaneSkills,
  reconnectPaneMcp,
  reloadPanePlugins,
  setPaneSkillState,
  togglePaneMcp,
  type SkillRow,
  type SkillState,
} from './agentGuiStore';
import {
  loadMarketplaces,
  loadPlugins,
  marketplaceAction,
  pluginAction,
  PLUGIN_SCOPES,
  type InstalledPlugin,
  type Marketplace,
  type PluginCatalog,
} from './pluginsCli';
import type { GuiAgentState, McpServerInfo } from './streamJson';

function Loading({ what }: { what?: string }) {
  const t = useT();
  return (
    <div className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
      <Loader2 className="size-4 animate-spin" /> {what ?? t.agentPanels.panels.asking}
    </div>
  );
}

/** Items grouped by a key, the groups in the order they first appear. */
function groupBy<T>(items: readonly T[], key: (item: T) => string): [string, T[]][] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(item);
  }
  return [...groups];
}

/** "All", then a filter per value, with its count. */
function filtersOf<T>(items: readonly T[], value: (item: T) => string, label: (v: string) => string, extra: Filter[] = []): Filter[] {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(value(item), (counts.get(value(item)) ?? 0) + 1);
  return [{ id: 'all', label: msg().common.all, count: items.length }, ...extra, ...[...counts].map(([v, count]) => ({ id: `scope:${v}`, label: label(v), count }))];
}

function formatTokens(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k` : String(n);
}

// ---------------------------------------------------------------------------
// /skills
// ---------------------------------------------------------------------------

/** The states of a skill, in the order the menu offers them (labels in `agentPanels.catalog.skills.states`). */
const SKILL_STATES: SkillState[] = ['on', 'name-only', 'user-invocable-only', 'off'];

export function SkillsPanel({
  paneKey,
  state,
  cwd,
  onInsert,
}: {
  paneKey: string;
  state: GuiAgentState;
  cwd: string;
  onInsert: (text: string) => void;
}) {
  const t = useT();
  const ts = t.agentPanels.catalog.skills;
  const [rows, setRows] = useState<SkillRow[] | null | undefined>(undefined);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void loadPaneSkills(paneKey).then((r) => alive && setRows(r));
    return () => void (alive = false);
  }, [paneKey]);

  // An older Claude Code: the skills it lists as commands, without states.
  const fallback = useMemo<SkillRow[]>(() => {
    const names = new Set(state.info.skills);
    const commands = names.size > 0 ? state.commands.filter((c) => names.has(c.name)) : state.commands.filter((c) => !c.builtin);
    return commands.map((c) => ({
      name: c.name,
      displayName: c.name,
      description: c.description ?? '',
      source: c.name.includes(':') ? 'plugin' : '',
      tokens: 0,
      state: 'on' as SkillState,
      lockedBy: null,
      advertised: true,
      handles: null,
    }));
  }, [state.info.skills, state.commands]);
  const all = rows ?? fallback;
  const editable = !!rows;
  const searched = useSearch(all, (r) => `${r.displayName} ${r.description} ${r.source}`, query);
  const shown = searched.filter((r) =>
    filter === 'all' ? true : filter === 'on' ? r.state !== 'off' : filter === 'off' ? r.state === 'off' : `scope:${r.source}` === filter
  );
  if (rows === undefined) return <Loading />;

  const set = async (row: SkillRow, next: SkillState) => {
    setBusy(row.name);
    const error = await setPaneSkillState(paneKey, cwd, row, next);
    if (error) toast.error(msg().agentPanels.catalog.skills.changeFailed(row.displayName), { description: error });
    setRows(await loadPaneSkills(paneKey));
    setBusy(null);
  };
  const off = all.filter((r) => r.state === 'off').length;

  return (
    <>
      <SearchBar
        query={query}
        onQuery={setQuery}
        placeholder={ts.search(all.length)}
        filter={filter}
        onFilter={setFilter}
        filters={filtersOf(all, (r) => r.source || 'other', scopeLabel, editable ? [{ id: 'on', label: t.common.on, count: all.length - off }, { id: 'off', label: t.common.off, count: off }] : [])}
      />
      {shown.length === 0 && <NoMatch query={query} />}
      {groupBy(shown, (r) => r.source || 'other').map(([source, list]) => (
        <div key={source}>
          <GroupHeading count={list.length}>{scopeLabel(source)}</GroupHeading>
          {list.map((r) => {
            const lock = r.lockedBy ? (ts.locks[r.lockedBy] ?? ts.cannotChange) : null;
            const partial = r.state !== 'on' && r.state !== 'off' ? ts.states[r.state] : undefined;
            return (
              <ItemRow
                key={`${r.source}:${r.name}`}
                name={`/${r.displayName}`}
                dim={r.state === 'off'}
                lead={
                  busy === r.name ? (
                    <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" />
                  ) : (
                    <Switch on={r.state !== 'off'} locked={editable ? lock : null} disabled={!editable} onChange={(on) => void set(r, on ? 'on' : 'off')} />
                  )
                }
                badges={
                  <>
                    <ScopeBadge scope={r.source || null} />
                    {partial && <span className="shrink-0 text-[10.5px] text-st-progress">{partial.label.toLowerCase()}</span>}
                  </>
                }
                description={r.description}
                onActivate={r.state !== 'off' ? () => onInsert(`/${r.displayName} `) : undefined}
                trail={
                  <>
                    {r.tokens > 0 && (
                      <span className="shrink-0 font-mono text-[10.5px] text-faint" title={ts.tokensHint}>
                        {formatTokens(r.tokens)}
                      </span>
                    )}
                    {r.state !== 'off' && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onInsert(`/${r.displayName} `);
                        }}
                        className="grid size-6 shrink-0 place-items-center rounded-sm text-faint opacity-0 group-hover/item:opacity-100 hover:bg-accent hover:text-foreground"
                        title={ts.typeIt(r.displayName)}
                      >
                        <CornerDownLeft className="size-3.5" />
                      </button>
                    )}
                  </>
                }
                details={
                  <>
                    {r.description && <p className="whitespace-pre-wrap text-foreground/90">{r.description}</p>}
                    {editable && !lock && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {SKILL_STATES.map((id) => (
                          <button
                            key={id}
                            type="button"
                            disabled={busy === r.name}
                            onClick={() => void set(r, id)}
                            title={ts.states[id].hint}
                            className={cn(
                              'h-6 rounded-sm border px-2 text-[11px] transition-colors',
                              r.state === id
                                ? 'border-accent-text/50 bg-accent-text/10 text-foreground'
                                : 'border-border text-muted-foreground hover:bg-accent hover:text-foreground'
                            )}
                          >
                            {ts.states[id].label}
                          </button>
                        ))}
                      </div>
                    )}
                    {lock && <Detail label={ts.locked}>{lock}</Detail>}
                    {r.name !== r.displayName && <Detail label={ts.settingsKey}>{r.name}</Detail>}
                    {editable && !lock && <p className="text-[11px] text-faint">{ts.savedNote}</p>}
                  </>
                }
              />
            );
          })}
        </div>
      ))}
    </>
  );
}

// ---------------------------------------------------------------------------
// /plugins
// ---------------------------------------------------------------------------

/** Rows of the catalog drawn at once (it holds thousands). */
const DISCOVER_MAX = 100;

export function PluginsPanel({ paneKey, cwd }: { paneKey: string; cwd: string }) {
  const t = useT();
  const tp = t.agentPanels.catalog.plugins;
  const [catalog, setCatalog] = useState<PluginCatalog | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'installed' | 'discover' | 'marketplaces'>('installed');
  const [markets, setMarkets] = useState<Marketplace[]>([]);
  const [newMarket, setNewMarket] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [busy, setBusy] = useState<string | null>(null);
  const [installScope, setInstallScope] = useState<string>('user');
  const [reloading, setReloading] = useState(false);
  const load = () =>
    Promise.all([
      loadPlugins(cwd)
        .then((c) => {
          setCatalog(c);
          setError(null);
        })
        .catch((e) => setError(e instanceof Error ? e.message : String(e))),
      loadMarketplaces(cwd)
        .then(setMarkets)
        .catch(() => setMarkets([])),
    ]);
  useEffect(() => {
    void load();
    // `load` reads `cwd` only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cwd]);

  const installed = catalog?.installed ?? [];
  const available = catalog?.available ?? [];
  const searchedInstalled = useSearch(installed, (p) => `${p.name} ${p.marketplace} ${p.scope}`, query);
  const searchedAvailable = useSearch(available, (p) => `${p.name} ${p.marketplace} ${p.description}`, query);
  const searchedMarkets = useSearch(markets, (m) => `${m.name} ${m.source} ${m.location}`, query);
  // The catalog holds thousands: the first ones, the search finds the rest.
  const shownAvailable = searchedAvailable.slice(0, DISCOVER_MAX);

  const actMarket = async (key: string, verb: 'add' | 'remove' | 'update', target?: string) => {
    setBusy(key);
    const failed = await marketplaceAction(cwd, verb, target);
    if (failed) toast.error(target ?? tp.marketplaces.updateAll, { description: failed });
    else {
      if (verb === 'add') {
        toast.success(tp.marketplaces.added(target ?? ''));
        setNewMarket('');
      } else if (verb === 'update') toast.success(tp.marketplaces.updated);
      await reloadPanePlugins(paneKey, true);
    }
    await load();
    setBusy(null);
  };

  const act = async (p: { id: string; name: string }, verb: 'enable' | 'disable' | 'install' | 'uninstall' | 'update', scope?: string | null) => {
    setBusy(p.id);
    const failed = await pluginAction(cwd, verb, p.id, scope);
    if (failed) toast.error(msg().agentPanels.catalog.plugins.actionFailed(p.name, verb), { description: failed });
    else {
      // The session takes it at once.
      await reloadPanePlugins(paneKey, true);
      if (verb === 'install') toast.success(msg().agentPanels.catalog.plugins.installed(p.name));
    }
    await load();
    setBusy(null);
  };

  if (error) return <p className="px-3 py-4 text-center text-xs break-words text-st-blocked">{error}</p>;
  if (!catalog) return <Loading what={tp.reading} />;

  const enabledCount = installed.filter((p) => p.enabled).length;
  const shownInstalled = searchedInstalled.filter((p) =>
    filter === 'all' ? true : filter === 'on' ? p.enabled : filter === 'off' ? !p.enabled : `scope:${p.scope}` === filter
  );

  return (
    <>
      <SearchBar
        query={query}
        onQuery={setQuery}
        placeholder={
          tab === 'installed'
            ? tp.searchInstalled(installed.length)
            : tab === 'discover'
              ? tp.searchAvailable(available.length)
              : tp.marketplaces.search(markets.length)
        }
        filter={tab === 'installed' ? filter : undefined}
        onFilter={setFilter}
        filters={
          tab === 'installed'
            ? filtersOf(installed, (p) => p.scope, scopeLabel, [
                { id: 'on', label: t.common.on, count: enabledCount },
                { id: 'off', label: t.common.off, count: installed.length - enabledCount },
              ])
            : undefined
        }
        right={
          <div className="flex shrink-0 items-center rounded-md border border-border p-0.5 text-[11px]">
            {(['installed', 'discover', 'marketplaces'] as const).map((x) => (
              <button
                key={x}
                type="button"
                onClick={() => setTab(x)}
                className={cn('h-6 rounded-sm px-2', tab === x ? 'bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground')}
              >
                {x === 'installed'
                  ? tp.tabInstalled(installed.length)
                  : x === 'discover'
                    ? tp.tabDiscover(available.length)
                    : tp.tabMarketplaces(markets.length)}
              </button>
            ))}
          </div>
        }
      />
      {tab === 'installed' ? (
        <>
          {shownInstalled.length === 0 && <NoMatch query={query} />}
          {groupBy(shownInstalled, (p) => p.scope).map(([scope, list]) => (
            <div key={scope}>
              <GroupHeading count={list.length}>{scopeLabel(scope)}</GroupHeading>
              {list.map((p) => (
                <PluginRow key={p.id} p={p} busy={busy === p.id} onAct={(verb) => void act(p, verb, p.scope)} />
              ))}
            </div>
          ))}
        </>
      ) : tab === 'marketplaces' ? (
        <>
          <form
            className="flex items-center gap-1.5 px-2 pb-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              const source = newMarket.trim();
              if (source) void actMarket('add', 'add', source);
            }}
          >
            <input
              value={newMarket}
              onChange={(e) => setNewMarket(e.target.value)}
              placeholder={tp.marketplaces.addPlaceholder}
              title={tp.marketplaces.addHint}
              className="h-7 min-w-0 flex-1 rounded-md border border-border bg-background/60 px-2 font-mono text-xs text-foreground outline-none placeholder:font-sans placeholder:text-faint focus:border-accent-text/50"
            />
            <SmallButton onClick={() => newMarket.trim() && void actMarket('add', 'add', newMarket.trim())} disabled={!newMarket.trim() || busy === 'add'} title={tp.marketplaces.addHint}>
              {busy === 'add' ? <Loader2 className="size-3 animate-spin" /> : <Plus className="size-3" />} {tp.marketplaces.add}
            </SmallButton>
            {markets.length > 0 && (
              <SmallButton onClick={() => void actMarket('all', 'update')} disabled={busy === 'all'} title={tp.marketplaces.updateAllHint}>
                {busy === 'all' ? <Loader2 className="size-3 animate-spin" /> : <RotateCw className="size-3" />} {tp.marketplaces.updateAll}
              </SmallButton>
            )}
          </form>
          {markets.length === 0 && <p className="px-3 py-4 text-center text-xs text-muted-foreground">{tp.marketplaces.none}</p>}
          {markets.length > 0 && searchedMarkets.length === 0 && <NoMatch query={query} />}
          {searchedMarkets.map((m) => (
            <ItemRow
              key={m.name}
              name={m.name}
              badges={m.source ? <span className="shrink-0 rounded-xs bg-muted px-1.5 text-[10px] text-muted-foreground">{m.source}</span> : undefined}
              description={m.location}
              trail={
                busy === m.name ? (
                  <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" />
                ) : (
                  <span className="flex shrink-0 items-center gap-1">
                    <SmallButton onClick={() => void actMarket(m.name, 'update', m.name)} title={tp.marketplaces.updateHint}>
                      <RotateCw className="size-3" /> {tp.marketplaces.update}
                    </SmallButton>
                    <SmallButton onClick={() => void actMarket(m.name, 'remove', m.name)} danger title={tp.marketplaces.removeHint}>
                      <Trash2 className="size-3" /> {tp.marketplaces.remove}
                    </SmallButton>
                  </span>
                )
              }
              details={
                <>
                  <Detail label={tp.marketplaces.source}>{[m.source, m.location].filter(Boolean).join(' · ')}</Detail>
                </>
              }
            />
          ))}
        </>
      ) : (
        <>
          <div className="flex items-center justify-end gap-1.5 px-2 pb-1 text-[11px] text-muted-foreground">
            {tp.installFor}
            <select
              value={installScope}
              onChange={(e) => setInstallScope(e.target.value)}
              className="h-6 rounded-sm border border-border bg-background px-1 text-[11px] text-foreground"
            >
              <option value="user">{tp.installScopes.user}</option>
              <option value="project">{tp.installScopes.project}</option>
              <option value="local">{tp.installScopes.local}</option>
            </select>
          </div>
          {searchedAvailable.length === 0 && <NoMatch query={query} />}
          {searchedAvailable.length > shownAvailable.length && (
            <p className="px-2 pb-1 text-[11px] text-faint">{tp.shownOf(shownAvailable.length, searchedAvailable.length)}</p>
          )}
          {groupBy(shownAvailable, (p) => p.marketplace).map(([marketplace, list]) => (
            <div key={marketplace}>
              <GroupHeading count={list.length}>{marketplace}</GroupHeading>
              {list.map((p) => (
                <ItemRow
                  key={p.id}
                  name={p.name}
                  description={p.description}
                  badges={p.version ? <span className="shrink-0 font-mono text-[10.5px] text-faint">v{p.version}</span> : undefined}
                  trail={
                    busy === p.id ? (
                      <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" />
                    ) : (
                      <SmallButton onClick={() => void act(p, 'install', installScope)} title={tp.installHint(installScope)}>
                        <Download className="size-3" /> {tp.install}
                      </SmallButton>
                    )
                  }
                  details={
                    <>
                      {p.description && <p className="whitespace-pre-wrap text-foreground/90">{p.description}</p>}
                      <Detail label={tp.id}>{p.id}</Detail>
                    </>
                  }
                />
              ))}
            </div>
          ))}
        </>
      )}
      <div className="flex items-center justify-between gap-2 border-t border-border/60 px-2 pt-1.5 text-[11px] text-faint">
        <span>{tp.cliNote}</span>
        <button
          type="button"
          disabled={reloading}
          onClick={() => {
            setReloading(true);
            void reloadPanePlugins(paneKey)
              .then(load)
              .finally(() => setReloading(false));
          }}
          className="inline-flex items-center gap-1 rounded-sm px-2 py-1 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50"
        >
          {reloading ? <Loader2 className="size-3 animate-spin" /> : <RefreshCw className="size-3" />} {tp.reload}
        </button>
      </div>
    </>
  );
}

function PluginRow({
  p,
  busy,
  onAct,
}: {
  p: InstalledPlugin;
  busy: boolean;
  onAct: (verb: 'enable' | 'disable' | 'uninstall' | 'update') => void;
}) {
  const tp = useT().agentPanels.catalog.plugins;
  return (
    <ItemRow
      name={p.name}
      dim={!p.enabled}
      lead={busy ? <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" /> : <Switch on={p.enabled} onChange={(on) => onAct(on ? 'enable' : 'disable')} />}
      badges={
        <>
          <ScopeBadge scope={p.scope} />
          {p.marketplace && <span className="shrink-0 text-[10.5px] text-faint">@{p.marketplace}</span>}
        </>
      }
      trail={p.version ? <span className="shrink-0 font-mono text-[10.5px] text-faint">v{p.version}</span> : undefined}
      details={
        <>
          <Detail label={tp.id}>{p.id}</Detail>
          <Detail label={tp.scope}>{scopeLabel(p.scope)}</Detail>
          {p.installPath && (
            <Detail label={tp.folder}>
              <span className="font-mono text-[11px]">{p.installPath}</span>
            </Detail>
          )}
          {p.hasUserConfig && <Detail label={tp.options}>{tp.optionsNote}</Detail>}
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {(PLUGIN_SCOPES as readonly string[]).includes(p.scope) && (
              <SmallButton onClick={() => onAct('update')} disabled={busy} title={tp.updateHint}>
                <RotateCw className="size-3" /> {tp.update}
              </SmallButton>
            )}
            {(PLUGIN_SCOPES as readonly string[]).includes(p.scope) && (
              <SmallButton onClick={() => onAct('uninstall')} disabled={busy} danger title={tp.uninstallHint(p.scope)}>
                <Trash2 className="size-3" /> {tp.uninstall}
              </SmallButton>
            )}
          </div>
        </>
      }
    />
  );
}

// ---------------------------------------------------------------------------
// /mcp
// ---------------------------------------------------------------------------

const STATUS_DOT: Record<string, string> = {
  connected: 'bg-st-done',
  pending: 'bg-st-progress animate-pulse',
  'needs-auth': 'bg-st-progress',
  failed: 'bg-st-blocked',
  disabled: 'bg-faint',
};

export function McpPanel({ paneKey }: { paneKey: string }) {
  const t = useT();
  const tm = t.agentPanels.catalog.mcp;
  const [servers, setServers] = useState<McpServerInfo[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const load = () => void loadPaneMcp(paneKey).then(setServers);
  useEffect(load, [paneKey]);
  const list = servers ?? [];
  const searched = useSearch(list, (m) => `${m.name} ${m.scope ?? ''} ${m.status} ${m.transport ?? ''}`, query);
  if (!servers) return <Loading />;
  const act = async (name: string, fn: () => Promise<void>) => {
    setBusy(name);
    await fn();
    setServers(await loadPaneMcp(paneKey));
    setBusy(null);
  };
  const failed = list.filter((m) => m.status === 'failed' || m.status === 'needs-auth').length;
  const off = list.filter((m) => m.status === 'disabled').length;
  const shown = searched.filter((m) =>
    filter === 'all'
      ? true
      : filter === 'problem'
        ? m.status === 'failed' || m.status === 'needs-auth'
        : filter === 'off'
          ? m.status === 'disabled'
          : `scope:${m.scope ?? 'other'}` === filter
  );
  return (
    <>
      <SearchBar
        query={query}
        onQuery={setQuery}
        placeholder={tm.search(list.length)}
        filter={filter}
        onFilter={setFilter}
        filters={filtersOf(list, (m) => m.scope ?? 'other', scopeLabel, [
          ...(failed > 0 ? [{ id: 'problem', label: tm.needAttention, count: failed }] : []),
          ...(off > 0 ? [{ id: 'off', label: t.common.off, count: off }] : []),
        ])}
        right={
          <button
            type="button"
            onClick={load}
            className="grid size-7 shrink-0 place-items-center rounded-md border border-border text-muted-foreground hover:bg-accent hover:text-foreground"
            title={t.common.refresh}
          >
            <RefreshCw className="size-3.5" />
          </button>
        }
      />
      {list.length === 0 && <p className="px-3 py-4 text-center text-xs text-muted-foreground">{tm.none}</p>}
      {list.length > 0 && shown.length === 0 && <NoMatch query={query} />}
      {groupBy(shown, (m) => m.scope ?? 'other').map(([scope, group]) => (
        <div key={scope}>
          <GroupHeading count={group.length}>{scopeLabel(scope)}</GroupHeading>
          {group.map((m) => (
            <ItemRow
              key={m.name}
              name={m.name}
              dim={m.status === 'disabled'}
              lead={
                busy === m.name ? (
                  <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" />
                ) : (
                  <Switch on={m.status !== 'disabled'} onChange={(on) => void act(m.name, () => togglePaneMcp(paneKey, m.name, on))} />
                )
              }
              badges={
                <>
                  <span className={cn('size-1.5 shrink-0 rounded-full', STATUS_DOT[m.status] ?? 'bg-faint')} title={tm.status[m.status] ?? m.status} />
                  <ScopeBadge scope={m.scope} />
                </>
              }
              description={m.error ? m.error.split('\n')[0] : [tm.status[m.status] ?? m.status, m.transport].filter(Boolean).join(' · ')}
              trail={
                m.status !== 'disabled' && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void act(m.name, () => reconnectPaneMcp(paneKey, m.name));
                    }}
                    className="grid size-6 shrink-0 place-items-center rounded-sm text-faint opacity-0 group-hover/item:opacity-100 hover:bg-accent hover:text-foreground"
                    title={m.status === 'needs-auth' ? tm.signIn : tm.reconnect}
                  >
                    <RotateCw className="size-3.5" />
                  </button>
                )
              }
              details={
                <>
                  <Detail label={tm.statusLabel}>{tm.status[m.status] ?? m.status}</Detail>
                  {m.transport && <Detail label={tm.transport}>{m.transport}</Detail>}
                  {m.scope && <Detail label={tm.scope}>{scopeLabel(m.scope)}</Detail>}
                  {m.source && <Detail label={tm.from}>{m.source}</Detail>}
                  {m.error && (
                    <pre className="max-h-40 overflow-auto rounded-md bg-destructive/10 px-2 py-1.5 font-mono text-[11px] whitespace-pre-wrap text-destructive">{m.error}</pre>
                  )}
                </>
              }
            />
          ))}
        </div>
      ))}
    </>
  );
}

// ---------------------------------------------------------------------------
// /agents
// ---------------------------------------------------------------------------

const BUILT_IN_AGENTS = new Set(['general-purpose', 'Explore', 'Plan', 'statusline-setup', 'claude-code-guide', 'output-style-setup']);

export function AgentsPanel({ state, onInsert }: { state: GuiAgentState; onInsert: (text: string) => void }) {
  const ta = useT().agentPanels.catalog.agents;
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const sourceOf = (name: string) => (name.includes(':') ? 'plugin' : BUILT_IN_AGENTS.has(name) ? 'built-in' : 'yours');
  const searched = useSearch(state.agents, (a) => `${a.name} ${a.description}`, query);
  if (state.agents.length === 0) return <p className="px-3 py-4 text-center text-xs text-muted-foreground">{ta.none}</p>;
  const shown = searched.filter((a) => filter === 'all' || `scope:${sourceOf(a.name)}` === filter);
  const label = (s: string) => (s === 'yours' ? ta.yours : scopeLabel(s));
  return (
    <>
      <SearchBar
        query={query}
        onQuery={setQuery}
        placeholder={ta.search(state.agents.length)}
        filter={filter}
        onFilter={setFilter}
        filters={filtersOf(state.agents, (a) => sourceOf(a.name), label)}
      />
      {shown.length === 0 && <NoMatch query={query} />}
      {groupBy(shown, (a) => sourceOf(a.name)).map(([source, list]) => (
        <div key={source}>
          <GroupHeading count={list.length}>{label(source)}</GroupHeading>
          {list.map((a) => (
            <ItemRow
              key={a.name}
              name={a.name}
              description={a.description}
              onActivate={() => onInsert(`Use the ${a.name} agent to `)}
              trail={
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onInsert(`Use the ${a.name} agent to `);
                  }}
                  className="grid size-6 shrink-0 place-items-center rounded-sm text-faint opacity-0 group-hover/item:opacity-100 hover:bg-accent hover:text-foreground"
                  title={ta.useIt}
                >
                  <CornerDownLeft className="size-3.5" />
                </button>
              }
              details={a.description ? <p className="whitespace-pre-wrap text-foreground/90">{a.description}</p> : undefined}
            />
          ))}
        </div>
      ))}
    </>
  );
}
