/**
 * A prompt's text as the conversation shows it, its dictated passages
 * (`<dictated>` tags, `dictationText.ts`) the way Settings > Agents > Voice
 * says: tinted (default), after a small microphone, as plain text, or with
 * the tags as written. The agent gets the tags whatever is shown.
 */
import type { ReactNode } from 'react';
import { Mic } from 'lucide-react';
import { useAppStore } from '@/stores/appStore';
import { useT } from '@/i18n';
import { dictatedParts, DICTATED_OPEN } from './dictationText';

/** `piece`: how a piece of plain text is drawn (the image markers as pills). */
export function DictatedText({ text, piece = (t) => t }: { text: string; piece?: (text: string) => ReactNode }) {
  const display = useAppStore((s) => s.settings?.terminal?.voiceTagDisplay ?? 'highlight');
  const dictated = useT().agent.composer.versions.dictated;
  if (display === 'raw' || !text.includes(DICTATED_OPEN)) return <>{piece(text)}</>;
  return (
    <>
      {dictatedParts(text).map((p, i) =>
        !p.dictated || display === 'plain' ? (
          <span key={i}>{piece(p.text)}</span>
        ) : display === 'mic' ? (
          <span key={i}>
            <Mic className="mr-0.5 inline size-3 -translate-y-px text-muted-foreground" aria-label={dictated} />
            {piece(p.text)}
          </span>
        ) : (
          <span key={i} className="rounded-[3px] bg-accent-text/12 box-decoration-clone px-0.5" title={dictated}>
            {piece(p.text)}
          </span>
        ),
      )}
    </>
  );
}
