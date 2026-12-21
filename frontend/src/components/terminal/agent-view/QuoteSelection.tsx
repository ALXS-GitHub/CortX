/**
 * "Reply" over a passage selected in the conversation — Claude's answers and
 * your own messages alike — as the Claude apps have it: a click puts the
 * passage, in full, as a block quote where the composer's caret is
 * (`quotes.ts`), written as Markdown (`selectionMarkdown.ts`).
 */
import { useEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { TextQuote } from 'lucide-react';
import { useT } from '@/i18n';
import { selectionMarkdown } from './selectionMarkdown';

interface Place {
  text: string;
  top: number;
  left: number;
  /** No room above the selection: the button goes under it. */
  below: boolean;
}

/** The selection, when it lies in `scroller` (not in a field), and where to put the button. */
function placeOf(scroller: HTMLElement): Place | null {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
  const text = sel.toString();
  if (!text.trim()) return null;
  const range = sel.getRangeAt(0);
  const holder = range.commonAncestorContainer;
  const el = holder instanceof HTMLElement ? holder : holder.parentElement;
  if (!el || !scroller.contains(el) || el.closest('textarea, input, [contenteditable="true"]')) return null;
  const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
  const first = rects[0] ?? range.getBoundingClientRect();
  const last = rects[rects.length - 1] ?? first;
  const view = scroller.getBoundingClientRect();
  // Out of the conversation's sight (scrolled away): no button.
  if (last.bottom < view.top || first.top > view.bottom) return null;
  const below = first.top - 40 < view.top;
  return {
    text,
    top: below ? last.bottom + 6 : first.top - 6,
    left: Math.min(Math.max(first.left, view.left + 8), view.right - 120),
    below,
  };
}

export function QuoteSelection({ scrollerRef, onQuote }: { scrollerRef: RefObject<HTMLElement | null>; onQuote: (text: string) => void }) {
  const t = useT().agent.view.quote;
  const [place, setPlace] = useState<Place | null>(null);
  const pressing = useRef(false);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const update = () => setPlace(placeOf(scroller));
    // Shown once the mouse is up (not while the selection is being dragged),
    // or after a keyboard selection; it follows the text as it scrolls.
    const onDown = (e: MouseEvent) => {
      if ((e.target as HTMLElement | null)?.closest('[data-quote-button]')) return;
      pressing.current = true;
      setPlace(null);
    };
    const onUp = () => {
      pressing.current = false;
      window.setTimeout(update, 0);
    };
    const onChange = () => {
      if (pressing.current) return;
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) setPlace(null);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPlace(null);
      else if (e.shiftKey) update();
    };
    const onScroll = () => setPlace((p) => (p ? placeOf(scroller) : p));
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('mouseup', onUp, true);
    document.addEventListener('selectionchange', onChange);
    document.addEventListener('keyup', onKeyUp, true);
    scroller.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('mouseup', onUp, true);
      document.removeEventListener('selectionchange', onChange);
      document.removeEventListener('keyup', onKeyUp, true);
      scroller.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [scrollerRef]);

  if (!place) return null;
  return createPortal(
    <button
      type="button"
      data-quote-button=""
      title={t.title}
      // The selection stays while the button is pressed.
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        // Tables, code blocks and inline code are quoted as Markdown, not as
        // their bare text (cells joined by tabs, code without its fences).
        const sel = window.getSelection();
        const scroller = scrollerRef.current;
        const range = sel && sel.rangeCount > 0 ? sel.getRangeAt(0) : null;
        onQuote((range && scroller && selectionMarkdown(range, scroller)) || place.text);
        window.getSelection()?.removeAllRanges();
        setPlace(null);
      }}
      className="fixed z-50 flex items-center gap-1.5 rounded-lg border border-border bg-popover px-2.5 py-1 text-xs font-medium text-popover-foreground shadow-md transition-colors hover:bg-accent"
      style={{ top: place.top, left: place.left, transform: place.below ? undefined : 'translateY(-100%)' }}
    >
      <TextQuote className="size-3.5 text-muted-foreground" />
      {t.label}
    </button>,
    document.body,
  );
}
