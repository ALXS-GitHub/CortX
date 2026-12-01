/**
 * What the side area's Plan and Preview panes read off the conversation.
 * Pure.
 */
import type { AgentMessage } from '@/types';

/** The plan Claude proposed last (ExitPlanMode), null when none. */
export function latestPlan(messages: readonly AgentMessage[]): string | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const parts = messages[i].parts;
    for (let j = parts.length - 1; j >= 0; j--) {
      const p = parts[j];
      if (p.type === 'tool-call' && p.name === 'ExitPlanMode') {
        const plan = (p.input as { plan?: unknown } | null)?.plan;
        if (typeof plan === 'string' && plan.trim()) return plan;
      }
    }
  }
  return null;
}

const LOCAL_URL_RE = /\bhttps?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d{2,5})?(?:\/[^\s"'`)<>\]]*)?/g;

/** Local addresses the conversation mentions (a dev server Claude started), latest first. */
export function localUrls(messages: readonly AgentMessage[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (let i = messages.length - 1; i >= 0 && out.length < 6; i--) {
    for (const p of messages[i].parts) {
      const text = p.type === 'text' ? p.text : p.type === 'tool-result' ? p.output : '';
      for (const m of text.match(LOCAL_URL_RE) ?? []) {
        const url = m.replace('://0.0.0.0', '://localhost').replace(/[.,;:]+$/, '');
        if (!seen.has(url)) {
          seen.add(url);
          out.push(url);
        }
      }
    }
  }
  return out;
}
