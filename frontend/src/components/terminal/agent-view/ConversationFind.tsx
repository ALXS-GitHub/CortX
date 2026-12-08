/**
 * Find in the conversation (Ctrl+F in a pane in GUI mode, as in a terminal):
 * every match highlighted, the current one more, its count, Enter / Shift+
 * Enter to go through them, Escape to close. Matches are found in the
 * conversation's text (not the composer) and drawn with the CSS Custom
 * Highlight API — nothing in the DOM changes; the search runs again as the
 * conversation does.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useT } from '@/i18n';

type Registry = { set(name: string, value: unknown): void; delete(name: string): void };
type HighlightCtor = new (...ranges: Range[]) => unknown;

function registry(): { reg: Registry; H: HighlightCtor } | null {
  const reg = (globalThis.CSS as unknown as { highlights?: Registry } | undefined)?.highlights;
  const H = (globalThis as unknown as { Highlight?: HighlightCtor }).Highlight;
  return reg && H ? { reg, H } : null;
}

const MAX_MATCHES = 2000;

function findRanges(root: HTMLElement, query: string): Range[] {
  const q = query.toLowerCase();
  if (!q) return [];
  const out: Range[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) =>
      n.nodeValue && n.parentElement && !n.parentElement.closest('textarea, input, [aria-hidden="true"], .av-composer')
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_REJECT,
  });
  for (let n = walker.nextNode() as Text | null; n && out.length < MAX_MATCHES; n = walker.nextNode() as Text | null) {
    const text = n.data.toLowerCase();
    for (let i = text.indexOf(q); i >= 0 && out.length < MAX_MATCHES; i = text.indexOf(q, i + q.length)) {
      const r = document.createRange();
      r.setStart(n, i);
      r.setEnd(n, i + q.length);
      out.push(r);
    }
  }
  return out;
}

export function ConversationFind({
  scrollerRef,
  onClose,
}: {
  scrollerRef: React.RefObject<HTMLElement | null>;
  onClose: () => void;
}) {
  const t = useT();
  const [query, setQuery] = useState('');
  const [ranges, setRanges] = useState<Range[]>([]);
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const supported = useMemo(() => registry() !== null, []);

  useEffect(() => inputRef.current?.focus(), []);

  // Search, and again (a moment later) whenever the conversation changes.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    let timer = 0;
    const run = () => {
      const found = findRanges(scroller, query);
      setRanges(found);
      setIndex((i) => (found.length === 0 ? 0 : Math.min(i, found.length - 1)));
    };
    run();
    const observer = new MutationObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(run, 250);
    });
    observer.observe(scroller, { childList: true, subtree: true, characterData: true });
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [scrollerRef, query]);

  // Draw them; bring the current one into view.
  useEffect(() => {
    const r = registry();
    if (!r) return;
    const current = ranges[index];
    if (ranges.length) r.reg.set('cortx-find', new r.H(...ranges.filter((x) => x !== current)));
    else r.reg.delete('cortx-find');
    if (current) {
      r.reg.set('cortx-find-current', new r.H(current));
      const el = current.startContainer.parentElement;
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    } else r.reg.delete('cortx-find-current');
  }, [ranges, index]);
  useEffect(
    () => () => {
      const r = registry();
      r?.reg.delete('cortx-find');
      r?.reg.delete('cortx-find-current');
    },
    []
  );

  const f = t.agent.find;
  const step = (by: number) => {
    if (ranges.length === 0) return;
    setIndex((i) => (i + by + ranges.length) % ranges.length);
  };

  return (
    <div
      className="absolute top-2 right-4 z-30 flex items-center gap-1 rounded-md border border-border-strong bg-popover p-1 shadow-pop"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <input
        ref={inputRef}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setIndex(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            step(e.shiftKey ? -1 : 1);
          }
        }}
        placeholder={supported ? f.placeholder : f.placeholderNoHighlight}
        className="h-7 w-56 rounded-sm bg-transparent px-2 text-sm outline-none placeholder:text-faint"
        aria-label={f.placeholder}
      />
      <span className={cn('min-w-12 text-center font-mono text-[11px] tabular-nums', query && !ranges.length ? 'text-st-blocked' : 'text-faint')}>
        {query ? (ranges.length ? `${index + 1}/${ranges.length}${ranges.length >= MAX_MATCHES ? '+' : ''}` : '0') : ''}
      </span>
      <button type="button" onClick={() => step(-1)} className="grid size-6 place-items-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground" title={f.previousTitle} aria-label={f.previous}>
        <ChevronUp className="size-3.5" />
      </button>
      <button type="button" onClick={() => step(1)} className="grid size-6 place-items-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground" title={f.nextTitle} aria-label={f.next}>
        <ChevronDown className="size-3.5" />
      </button>
      <button type="button" onClick={onClose} className="grid size-6 place-items-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground" title={f.closeTitle} aria-label={f.close}>
        <X className="size-3.5" />
      </button>
    </div>
  );
}
