/**
 * The models Claude Code offered last time, kept so the model picker works
 * before an agent has started: its list only comes with the `initialize`
 * handshake, at the first prompt. Picking one then starts the agent and
 * sets it. Never seen any: Claude Code's own aliases.
 */
import type { ModelOption } from './streamJson';

const KEY = 'cortx.agentGui.models';

const ALIASES: ModelOption[] = [
  { value: 'default', displayName: 'Default (recommended)', description: "Claude Code's default for your plan", efforts: [] },
  { value: 'opus', displayName: 'Opus', description: 'The most capable model', efforts: [] },
  { value: 'sonnet', displayName: 'Sonnet', description: 'Fast and capable, for everyday work', efforts: [] },
  { value: 'haiku', displayName: 'Haiku', description: 'The fastest', efforts: [] },
];

export function knownModels(): ModelOption[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : null;
    if (Array.isArray(list) && list.length > 0 && list.every((m) => m && typeof m.value === 'string' && typeof m.displayName === 'string')) {
      return (list as ModelOption[]).map((m) => ({ ...m, description: m.description ?? '', efforts: Array.isArray(m.efforts) ? m.efforts : [] }));
    }
  } catch {
    // Storage blocked or bad JSON: the aliases.
  }
  return ALIASES;
}

export function rememberModels(models: ModelOption[]): void {
  if (models.length === 0) return;
  try {
    localStorage.setItem(KEY, JSON.stringify(models));
  } catch {
    // Nothing kept: the aliases next time.
  }
}
