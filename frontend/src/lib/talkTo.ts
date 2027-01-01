import { toast } from 'sonner';
import { msg } from '@/i18n';
import { holdVoice } from './orchestrator';

/** Your voice straight to a pane, or no longer (null); says what is missing, or what to do next. */
export async function talkTo(leaf: string | null): Promise<void> {
  const o = msg().orchestrator;
  try {
    await holdVoice(leaf);
    if (leaf) toast.success(o.direct.started, { description: o.direct.startedHint });
  } catch (e) {
    const why = String(e);
    toast.error(o.ear.errors[why] ?? why, { duration: 10_000 });
  }
}
