/**
 * What the status bar showed for a session, kept so a resumed session shows
 * its model, effort and context before its agent has started (it starts at
 * the first prompt) — as Claude Code's own status line does at once.
 *
 * - Each session's last status (model, effort, context), saved whenever the
 *   agent reports it (`refreshPaneStatus`).
 * - Each model's context window, so a session run elsewhere (the terminal)
 *   gets the right percentage from its transcript's token count.
 *
 * `previewStatus` merges both with what the transcript says now (its last
 * answer's model and tokens, newer when the session went on in a terminal).
 * Pure but for `localStorage`; the merge is tested in `statusMemory.test.ts`.
 */
import type { ContextUsage } from './streamJson.ts';

const SESSIONS_KEY = 'cortx.agentGui.sessionStatus';
const WINDOWS_KEY = 'cortx.agentGui.contextWindows';
const MAX_SESSIONS = 150;
/** Claude's usual context window, when the model's is unknown. */
export const DEFAULT_CONTEXT_WINDOW = 200_000;

export interface SessionStatus {
  model: string | null;
  effort: string | null;
  context: { total: number; max: number } | null;
  at: number;
}

function read<T>(key: string): Record<string, T> {
  try {
    const raw = localStorage.getItem(key);
    const v = raw ? (JSON.parse(raw) as unknown) : null;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, T>) : {};
  } catch {
    return {};
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage blocked: nothing kept.
  }
}

/** Keep what the agent of a session just reported. */
export function rememberStatus(
  sessionId: string,
  status: { model: string | null; effort: string | null; context: ContextUsage | null }
) {
  const all = read<SessionStatus>(SESSIONS_KEY);
  all[sessionId] = {
    model: status.model,
    effort: status.effort,
    context: status.context ? { total: status.context.total, max: status.context.max } : null,
    at: Date.now(),
  };
  const ids = Object.keys(all);
  if (ids.length > MAX_SESSIONS) {
    ids.sort((a, b) => all[a].at - all[b].at);
    for (const id of ids.slice(0, ids.length - MAX_SESSIONS)) delete all[id];
  }
  write(SESSIONS_KEY, all);
  if (status.model && status.context && status.context.max > 0) {
    const windows = read<number>(WINDOWS_KEY);
    windows[baseModel(status.model)] = status.context.max;
    write(WINDOWS_KEY, windows);
  }
}

/** A model id without its context suffix (`claude-opus-5-5[1m]` → `claude-opus-5-5`). */
export function baseModel(model: string): string {
  return model.replace(/\[[^\]]*\]$/, '');
}

/** The context window a model had last time, or a guess from its name. */
export function contextWindowOf(model: string | null, windows: Record<string, number>): number {
  if (model && /\[1m\]$/i.test(model)) return 1_000_000;
  const known = model ? windows[baseModel(model)] : undefined;
  return typeof known === 'number' && known > 0 ? known : DEFAULT_CONTEXT_WINDOW;
}

export interface StatusPreview {
  model: string | null;
  effort: string | null;
  context: ContextUsage | null;
}

/**
 * The status to show before the agent starts: the transcript's last answer
 * (model, tokens) when it has one, else what was kept; the effort is only
 * ever kept (a transcript does not say it).
 */
export function mergePreview(
  kept: SessionStatus | undefined,
  transcript: { model?: string | null; contextTokens?: number | null } | null,
  windows: Record<string, number>
): StatusPreview {
  const tModel = transcript?.model ?? null;
  // The kept name wins when it is the same model (it may carry `[1m]`, or be
  // the alias you picked).
  const model = kept?.model && (!tModel || baseModel(kept.model) === baseModel(tModel) || kept.model === tModel) ? kept.model : (tModel ?? kept?.model ?? null);
  let context: ContextUsage | null = null;
  const tokens = transcript?.contextTokens ?? null;
  if (typeof tokens === 'number' && tokens > 0) {
    const sameModel = kept?.model && model && baseModel(kept.model) === baseModel(model);
    const max = sameModel && kept?.context?.max ? kept.context.max : contextWindowOf(model, windows);
    context = { total: tokens, max, percentage: Math.min(100, Math.round((tokens / max) * 100)), categories: [] };
  } else if (kept?.context) {
    const { total, max } = kept.context;
    context = { total, max, percentage: Math.min(100, Math.round((total / Math.max(1, max)) * 100)), categories: [] };
  }
  return { model, effort: kept?.effort ?? null, context };
}

/** The preview for a session, from what was kept and its transcript. */
export function previewStatus(
  sessionId: string,
  transcript: { model?: string | null; contextTokens?: number | null } | null
): StatusPreview {
  return mergePreview(read<SessionStatus>(SESSIONS_KEY)[sessionId], transcript, read<number>(WINDOWS_KEY));
}
