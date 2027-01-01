import { AlertCircle, CheckCircle2, Info } from 'lucide-react';
import { useT } from '@/i18n';
import type { SessionNote } from './sessionNote';

/** What CortX told the orchestrator: on the left, apart, never in your bubble. */
export function SessionNotes({ notes, time, timestamp }: { notes: SessionNote[]; time: string; timestamp: string }) {
  const n = useT().orchestrator.notes;
  return (
    <div className="group/note flex flex-col gap-1.5">
      {notes.map((note, i) => {
        const Icon = note.kind === 'finished' ? CheckCircle2 : note.kind === 'needs-you' ? AlertCircle : Info;
        const tone = note.kind === 'finished' ? 'text-st-done' : note.kind === 'needs-you' ? 'text-st-blocked' : 'text-muted-foreground';
        const title = note.kind === 'finished' ? n.finished(note.title) : note.kind === 'needs-you' ? n.needsYou(note.title) : n.other;
        const body = note.kind === 'finished' ? note.reply : note.kind === 'other' ? note.text : '';
        return (
          <div key={i} className="flex max-w-[85%] items-start gap-2.5 self-start rounded-md border border-border bg-card/70 px-3 py-2">
            <Icon className={`mt-0.5 size-4 shrink-0 ${tone}`} aria-hidden />
            <div className="min-w-0">
              <div className="flex items-baseline gap-2 text-[13px] font-medium text-foreground">
                <span className="min-w-0 break-words">{title}</span>
                <time className="shrink-0 text-[11px] font-normal text-faint" dateTime={timestamp}>
                  {time}
                </time>
              </div>
              {body && <p className="mt-0.5 line-clamp-4 text-[13px] break-words text-muted-foreground">{body}</p>}
            </div>
          </div>
        );
      })}
    </div>
  );
}
