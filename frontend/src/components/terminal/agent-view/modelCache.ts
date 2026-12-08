/**
 * The models Claude Code offered last time, kept so the model picker works
 * before an agent has started: its list only comes with the `initialize`
 * handshake, at the first prompt. Picking one then starts the agent and
 * sets it. Never seen any: Claude Code's own aliases.
 */
import type { ModelOption } from './streamJson';
import { msg } from '@/i18n';

const KEY = 'cortx.agentGui.models';

/** Claude Code's aliases, in the current language (read when asked, not at load). */
function aliases(): ModelOption[] {
  const m = msg().agent.statusBar.aliases;
  return [
    { value: 'default', displayName: m.defaultName, description: m.defaultDescription, efforts: [] },
    { value: 'opus', displayName: 'Opus', description: m.opus, efforts: [] },
    { value: 'sonnet', displayName: 'Sonnet', description: m.sonnet, efforts: [] },
    { value: 'haiku', displayName: 'Haiku', description: m.haiku, efforts: [] },
  ];
}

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
  return aliases();
}

export function rememberModels(models: ModelOption[]): void {
  if (models.length === 0) return;
  try {
    localStorage.setItem(KEY, JSON.stringify(models));
  } catch {
    // Nothing kept: the aliases next time.
  }
}
