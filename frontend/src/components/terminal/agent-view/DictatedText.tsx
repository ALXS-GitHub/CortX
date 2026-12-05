/**
 * A prompt's text as the conversation shows it, its dictated passages
 * (`<dictated>` tags, `dictationText.ts`) the way Settings > Agents > Voice
 * says: tinted (default), after a small microphone, as plain text, or with
 * the tags as written. The agent gets the tags whatever is shown.
 */
import { Mic } from 'lucide-react';
import { useAppStore } from '@/stores/appStore';
import { dictatedParts, DICTATED_OPEN } from './dictationText';

export function DictatedText({ text }: { text: string }) {
  const display = useAppStore((s) => s.settings?.terminal?.voiceTagDisplay ?? 'highlight');
  if (display === 'raw' || !text.includes(DICTATED_OPEN)) return <>{text}</>;
  return (
    <>
      {dictatedParts(text).map((p, i) =>
        !p.dictated || display === 'plain' ? (
          p.text
        ) : display === 'mic' ? (
          <span key={i}>
            <Mic className="mr-0.5 inline size-3 -translate-y-px text-muted-foreground" aria-label="Dictated" />
            {p.text}
          </span>
        ) : (
          <span key={i} className="rounded-[3px] bg-accent-text/12 box-decoration-clone px-0.5" title="Dictated">
            {p.text}
          </span>
        ),
      )}
    </>
  );
}
