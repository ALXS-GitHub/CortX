/**
 * Where an item of the agent view's list panels comes from, in a few words,
 * and the search over them (`CatalogList.tsx`).
 */
import { useMemo } from 'react';

/** Where something comes from, as Claude Code names it, in a few words. */
export const SCOPE: Record<string, { label: string; hint: string; tone: string }> = {
  user: { label: 'user', hint: 'Yours, in every project (~/.claude)', tone: 'bg-sky-500/12 text-sky-700 dark:text-sky-300' },
  userSettings: { label: 'user', hint: 'Yours, in every project (~/.claude)', tone: 'bg-sky-500/12 text-sky-700 dark:text-sky-300' },
  project: { label: 'project', hint: "This project's, shared with git (.claude/, .mcp.json)", tone: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300' },
  projectSettings: { label: 'project', hint: "This project's, shared with git (.claude/)", tone: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300' },
  local: { label: 'local', hint: 'Yours, this project only (not shared)', tone: 'bg-amber-500/12 text-amber-700 dark:text-amber-300' },
  localSettings: { label: 'local', hint: 'Yours, this project only (.claude/settings.local.json)', tone: 'bg-amber-500/12 text-amber-700 dark:text-amber-300' },
  plugin: { label: 'plugin', hint: 'Comes with a plugin', tone: 'bg-violet-500/12 text-violet-700 dark:text-violet-300' },
  synced: { label: 'claude.ai', hint: 'Synced from your claude.ai account', tone: 'bg-orange-500/12 text-orange-700 dark:text-orange-300' },
  claudeai: { label: 'claude.ai', hint: 'A connector of your claude.ai account', tone: 'bg-orange-500/12 text-orange-700 dark:text-orange-300' },
  'claude.ai': { label: 'claude.ai', hint: 'From your claude.ai account', tone: 'bg-orange-500/12 text-orange-700 dark:text-orange-300' },
  managed: { label: 'managed', hint: "Your organization's policy", tone: 'bg-rose-500/12 text-rose-700 dark:text-rose-300' },
  enterprise: { label: 'managed', hint: "Your organization's policy", tone: 'bg-rose-500/12 text-rose-700 dark:text-rose-300' },
  policySettings: { label: 'managed', hint: "Your organization's policy", tone: 'bg-rose-500/12 text-rose-700 dark:text-rose-300' },
  policy: { label: 'managed', hint: "Your organization's policy", tone: 'bg-rose-500/12 text-rose-700 dark:text-rose-300' },
  'built-in': { label: 'built-in', hint: 'Comes with Claude Code', tone: 'bg-muted text-muted-foreground' },
  builtin: { label: 'built-in', hint: 'Comes with Claude Code', tone: 'bg-muted text-muted-foreground' },
  bundled: { label: 'built-in', hint: 'Comes with Claude Code', tone: 'bg-muted text-muted-foreground' },
  dynamic: { label: 'session', hint: 'Added for this session only', tone: 'bg-muted text-muted-foreground' },
  session: { label: 'session', hint: 'Added for this session only', tone: 'bg-muted text-muted-foreground' },
  cliArg: { label: 'session', hint: 'Given on the command line', tone: 'bg-muted text-muted-foreground' },
  flagSettings: { label: 'flag', hint: 'Given on the command line (--settings)', tone: 'bg-muted text-muted-foreground' },
};

export function scopeLabel(scope: string): string {
  return SCOPE[scope]?.label ?? scope;
}

/** Items whose words hold every word of the query. */
export function useSearch<T>(items: readonly T[], words: (item: T) => string, query: string): T[] {
  return useMemo(() => {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (terms.length === 0) return [...items];
    return items.filter((item) => {
      const text = words(item).toLowerCase();
      return terms.every((t) => text.includes(t));
    });
    // `words` is a lookup of the item's fields, the same on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, query]);
}

