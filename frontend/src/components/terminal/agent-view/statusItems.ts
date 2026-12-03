import type { GuiAgentState, ModelOption } from './streamJson';

/**
 * What the line under the agent view's composer can show (ticket CORT-62),
 * in its order. Which ones show is `terminal.agentViewStatusItems`.
 */
export type StatusItemId = 'context' | 'model' | 'effort' | 'mode' | 'weekly' | 'session' | 'cost' | 'branch';

export const STATUS_ITEMS: readonly { id: StatusItemId; label: string }[] = [
  { id: 'context', label: 'Context used' },
  { id: 'model', label: 'Model' },
  { id: 'effort', label: 'Effort' },
  { id: 'mode', label: 'Permission mode' },
  { id: 'weekly', label: 'Plan usage this week' },
  { id: 'session', label: 'Plan usage, 5 hours' },
  { id: 'cost', label: 'Cost (API equivalent)' },
  { id: 'branch', label: 'Git branch' },
];

export const DEFAULT_STATUS_ITEMS: readonly StatusItemId[] = ['context', 'model', 'effort', 'mode'];

/** The items to show, from the setting (unknown ids dropped, the order kept). */
export function statusItemsOf(setting: unknown): StatusItemId[] {
  if (!Array.isArray(setting)) return [...DEFAULT_STATUS_ITEMS];
  const on = new Set(setting.filter((x): x is string => typeof x === 'string'));
  return STATUS_ITEMS.map((i) => i.id).filter((id) => on.has(id));
}

export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 100_000 ? 0 : 1)}k`;
  return String(n);
}


export const MODES: { value: string; label: string; hint: string }[] = [
  { value: 'default', label: 'Ask permissions', hint: 'Ask before edits and commands' },
  { value: 'acceptEdits', label: 'Accept edits', hint: 'Edit files without asking' },
  { value: 'plan', label: 'Plan mode', hint: 'Explore and propose a plan, no changes' },
  { value: 'bypassPermissions', label: 'Bypass permissions', hint: 'Never ask (careful)' },
];

export const DEFAULT_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];

/** The current model's entry, by alias or by the id it resolves to. */
export function currentModel(state: GuiAgentState) {
  const { models, model } = state;
  // The option chosen by its own name first, then a named model it resolves
  // to, the "default" entry last (it resolves to the same model).
  return (
    models.find((m) => m.value === model) ??
    models.find((m) => m.value !== 'default' && m.resolved === model) ??
    models.find((m) => m.resolved === model) ??
    null
  );
}

/** Is this the "Default (recommended)" entry, which names no model? */
export function isDefaultModel(option: ModelOption): boolean {
  return option.value === 'default' || /^default\b/i.test(option.displayName);
}

/**
 * A model option's real name: "Default (recommended)" says nothing of the
 * model, so it shows the one it stands for ("Opus 5.5") — the named option
 * it resolves to, else the start of its description.
 */
export function modelName(option: ModelOption, models: readonly ModelOption[]): string {
  if (!isDefaultModel(option)) return option.displayName;
  const same = option.resolved
    ? models.find((m) => m !== option && !isDefaultModel(m) && (m.resolved === option.resolved || m.value === option.resolved))
    : undefined;
  if (same) return same.displayName;
  return option.description.split(' · ')[0]?.trim() || option.resolved || option.displayName;
}

/**
 * A model id as a name, when no option of the agent names it (before it
 * started): `claude-opus-5-5[1m]` → "Opus 5.5 (1M)". Anything else as it is.
 */
export function prettyModelId(id: string): string {
  const m = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?(\[1m\])?$/i.exec(id.trim());
  if (!m) return id;
  const family = m[1][0].toUpperCase() + m[1].slice(1).toLowerCase();
  return `${family} ${m[2]}${m[3] ? `.${m[3]}` : ''}${m[4] ? ' (1M)' : ''}`;
}

/** "in 3 h", "in 2 d", "Mon 14:00" — when a usage window starts again. */
export function resetsIn(iso: string | null, now: number = Date.now()): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  const ms = t - now;
  if (ms <= 0) return 'now';
  const h = ms / 3_600_000;
  if (h < 1) return `in ${Math.max(1, Math.round(ms / 60_000))} min`;
  if (h < 24) return `in ${Math.round(h)} h`;
  return new Date(t).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' });
}
