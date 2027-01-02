/**
 * The "?" beside a voice model, to dictate or to be read to: why it is
 * recommended, what its authors publish and what we measured
 * (`tools/voice-bench`). Hovered, or reached with the keyboard.
 */
import { CircleHelp } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { BenchLanguage, BenchScores } from '@/lib/voiceModels';
import { useT } from '@/i18n';

export interface ModelStatsProps {
  name: string;
  /** What it is good at. */
  why?: string;
  recommended?: boolean;
  bench: BenchScores | null;
  kind: 'realtime' | 'offline' | 'voice';
  /** It is given your words: what that changes. */
  vocabulary?: boolean;
  license?: string | null;
  personal?: boolean;
  /** The bench had it in another file format. */
  close?: boolean;
}

export function ModelStats({ name, why, recommended, bench, kind, vocabulary, license, personal, close }: ModelStatsProps) {
  const t = useT();
  const s = t.settings.terminal.localVoice.stats;
  const row = (label: string, of: (l: BenchLanguage) => number | null | undefined, show: (n: number) => string) => {
    const cells = (['fr', 'en'] as const).map((l) => (bench?.[l] ? of(bench[l]) : null));
    return cells.some((c) => c != null) ? { label, cells: cells.map((c) => (c == null ? '–' : show(c))) } : null;
  };
  const said = [bench?.said?.fr, bench?.said?.en];
  const voice = kind === 'voice';
  const rows = [
    voice ? row(s.rating, (l) => l.rating, s.outOf5) : null,
    said.some((x) => x != null) ? { label: voice ? s.misheardPublished : s.published, cells: said.map((x) => (x == null ? '–' : s.percent(x))) } : null,
    row(voice ? s.misheard : s.tested, (l) => l.wrong, s.percent),
    vocabulary ? row(s.withWords, (l) => l.wrong_list, s.percent) : null,
    voice ? null : row(s.technical, (l) => l.by_kind?.technical, s.percent),
    kind === 'realtime' ? row(s.late, (l) => l.word_late_s, s.seconds) : row(s.speed, (l) => l.speed, s.times),
  ].filter((r) => r !== null);
  const tested = bench?.fr || bench?.en;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" className="rounded-full text-faint hover:text-foreground" aria-label={s.about(name)}>
          <CircleHelp className="size-3.5" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="right" collisionPadding={12} className="w-88 max-w-[calc(100vw-2rem)] border border-[var(--panel-border)] bg-popover p-3 font-normal text-popover-foreground">
        <div className="flex flex-col gap-2">
          {why && (
            <p>
              {recommended && <span className="font-medium text-st-done">{s.why} </span>}
              {why}
            </p>
          )}
          {rows.length > 0 && (
            <table className="w-full tabular-nums">
              <thead>
                <tr className="text-faint">
                  <th className="text-left font-normal">{voice ? '' : s.wrongWords}</th>
                  <th className="pl-3 text-right font-normal">{s.french}</th>
                  <th className="pl-3 text-right font-normal">{s.english}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.label} className="border-t border-border">
                    <th className="py-1 text-left font-normal text-muted-foreground">{r.label}</th>
                    {r.cells.map((c, i) => (
                      <td key={i} className="py-1 pl-3 text-right">
                        {c}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="flex flex-col gap-1 text-[11px] leading-snug text-faint">
            {tested ? <p>{[voice ? s.noteVoice : s.note, voice ? s.noteVoiceSpeed : kind === 'offline' && s.noteSpeed].filter(Boolean).join(' ')}</p> : <p>{s.untested}</p>}
            {bench?.said_on && said.some((x) => x != null) && <p>{s.publishedOn(bench.said_on, bench.said_by ?? '')}</p>}
            {close && <p>{s.close}</p>}
            {license && <p>{s.license(license, personal === true)}</p>}
          </div>
        </div>
      </TooltipContent>
    </Tooltip>
  );
}
