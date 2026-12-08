/**
 * The versions of a dictated passage in the composer (experimental voice):
 * hover text you dictated and a small button shows beside it; it opens the
 * versions there are — the live preview, what the model wrote out, what
 * Claude tidied up — and one click puts that one in place of the passage
 * (an edit Ctrl+Z takes back). Nothing shows in the composer otherwise, and
 * the field stays yours: the button sits after the passage, outside its words.
 */
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Check, Layers } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useT } from '@/i18n';
import type { DictatedVersion } from './dictationText';

interface Props {
  /** The passage's last line (where it ends), in the window. */
  rect: DOMRect;
  /** The field's box: the button stays inside it. */
  field: DOMRect;
  versions: readonly DictatedVersion[];
  /** The passage as it is now (to tick the version it is). */
  current: string;
  open: boolean;
  onOpen: (open: boolean) => void;
  onChoose: (v: DictatedVersion) => void;
  /** The pointer came onto the button or the list (keep them), or left them. */
  onPointer: (inside: boolean) => void;
}

const BUTTON = 20;

export function DictationVersions({ rect, field, versions, current, open, onOpen, onChoose, onPointer }: Props) {
  const title = useT().agent.composer.versions.title;
  const listRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  // Right after the passage's last word, on its line; above its end when the
  // line has no room left.
  const roomAfter = rect.right + 4 + BUTTON <= field.right - 6;
  const left = roomAfter ? rect.right + 4 : Math.max(field.left + 4, rect.right - BUTTON);
  const top = roomAfter ? rect.top + (rect.height - BUTTON) / 2 : rect.top - BUTTON - 2;

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!listRef.current?.contains(t) && !buttonRef.current?.contains(t)) onOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onOpen(false);
      }
    };
    document.addEventListener('mousedown', away, true);
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('mousedown', away, true);
      document.removeEventListener('keydown', key, true);
    };
  }, [open, onOpen]);

  const width = Math.min(360, window.innerWidth - 16);
  // On the page itself: inside the composer, `fixed` would be counted from a
  // transformed ancestor (materials), and the list would land elsewhere.
  return createPortal(
    <>
      <button
        ref={buttonRef}
        type="button"
        // The field keeps its caret and focus.
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => onOpen(!open)}
        onMouseEnter={() => onPointer(true)}
        onMouseLeave={() => onPointer(false)}
        className={cn(
          'fixed z-50 grid place-items-center rounded-[5px] border bg-popover text-muted-foreground shadow-pop transition-colors hover:text-foreground',
          open ? 'border-accent-text/60 text-accent-text' : 'border-border',
        )}
        style={{ left, top, width: BUTTON, height: BUTTON }}
        title={title}
        aria-label={title}
        aria-expanded={open}
      >
        <Layers className="size-3" />
      </button>
      {open && (
        <div
          ref={listRef}
          role="listbox"
          aria-label={title}
          onMouseEnter={() => onPointer(true)}
          onMouseLeave={() => onPointer(false)}
          className="fixed z-50 flex max-h-80 flex-col gap-0.5 overflow-y-auto rounded-md border border-border bg-popover p-1 shadow-pop [scrollbar-width:thin]"
          style={{
            width,
            left: Math.max(8, Math.min(left + BUTTON - width, window.innerWidth - width - 8)),
            // The composer is at the bottom: the list opens above.
            bottom: window.innerHeight - top + 4,
          }}
        >
          {versions.map((v) => {
            const chosen = v.text.trim() === current.trim();
            return (
              <button
                key={v.kind}
                type="button"
                role="option"
                aria-selected={chosen}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onChoose(v)}
                className={cn('flex w-full items-start gap-2 rounded-sm px-2.5 py-1.5 text-left hover:bg-accent', chosen && 'bg-accent/60')}
              >
                <Check className={cn('mt-0.5 size-3.5 shrink-0 text-accent-text', !chosen && 'invisible')} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[11px] font-medium text-muted-foreground">{v.label}</span>
                  <span className="line-clamp-4 text-xs whitespace-pre-wrap text-foreground">{v.text}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </>,
    document.body,
  );
}
