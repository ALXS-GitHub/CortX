/**
 * Where an item of the agent view's list panels comes from, in a few words,
 * and the search over them (`CatalogList.tsx`).
 */
import { useMemo } from 'react';
import { msg, type Messages } from '@/i18n';

type HintKey = keyof Messages['agentPanels']['catalog']['scopeHints'];

const SKY = 'bg-sky-500/12 text-sky-700 dark:text-sky-300';
const EMERALD = 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300';
const AMBER = 'bg-amber-500/12 text-amber-700 dark:text-amber-300';
const VIOLET = 'bg-violet-500/12 text-violet-700 dark:text-violet-300';
const ORANGE = 'bg-orange-500/12 text-orange-700 dark:text-orange-300';
const ROSE = 'bg-rose-500/12 text-rose-700 dark:text-rose-300';
const MUTED = 'bg-muted text-muted-foreground';

/**
 * A scope's badge: its label is Claude Code's own name for it (as `--scope`
 * and its menus say it, in every language); its hint is read when shown.
 */
function scope(label: string, hint: HintKey, tone: string): { label: string; readonly hint: string; tone: string } {
  return {
    label,
    get hint() {
      return msg().agentPanels.catalog.scopeHints[hint];
    },
    tone,
  };
}

/** Where something comes from, as Claude Code names it, in a few words. */
export const SCOPE: Record<string, { label: string; readonly hint: string; tone: string }> = {
  user: scope('user', 'user', SKY),
  userSettings: scope('user', 'user', SKY),
  project: scope('project', 'project', EMERALD),
  projectSettings: scope('project', 'projectSettings', EMERALD),
  local: scope('local', 'local', AMBER),
  localSettings: scope('local', 'localSettings', AMBER),
  plugin: scope('plugin', 'plugin', VIOLET),
  synced: scope('claude.ai', 'synced', ORANGE),
  claudeai: scope('claude.ai', 'claudeai', ORANGE),
  'claude.ai': scope('claude.ai', 'claudeAccount', ORANGE),
  managed: scope('managed', 'managed', ROSE),
  enterprise: scope('managed', 'managed', ROSE),
  policySettings: scope('managed', 'managed', ROSE),
  policy: scope('managed', 'managed', ROSE),
  'built-in': scope('built-in', 'builtin', MUTED),
  builtin: scope('built-in', 'builtin', MUTED),
  bundled: scope('built-in', 'builtin', MUTED),
  dynamic: scope('session', 'session', MUTED),
  session: scope('session', 'session', MUTED),
  cliArg: scope('session', 'cliArg', MUTED),
  flagSettings: scope('flag', 'flagSettings', MUTED),
};

/** A scope's name; "other" (no scope) in the current language. */
export function scopeLabel(scope: string): string {
  if (scope === 'other') return msg().agentPanels.catalog.other;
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

