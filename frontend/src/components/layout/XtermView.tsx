import { useEffect, useRef, useState } from 'react';
import { ArrowDown } from 'lucide-react';
import {
  fitTerminal,
  focusTerminal,
  isTerminalScrolledUp,
  mountTerminal,
  scrollTerminalToBottom,
  unmountTerminal,
} from '@/lib/terminalSessions';
import { attachSuggestions } from '@/lib/terminalSuggest';
import { CompletionMenu } from '@/components/terminal/complete/CompletionMenu';
import { useT } from '@/i18n';

interface XtermViewProps {
  /** Canonical terminal id (`service:<id>`, `script:<id>`, `shell:<id>`, ...). */
  terminalId: string;
  /** Give the terminal keyboard focus when it becomes the active tab of the focused pane. */
  autoFocus?: boolean;
}

/**
 * Renders the persistent xterm.js session for `terminalId` into this pane.
 * The session outlives the component: unmounting only detaches the DOM.
 */
export function XtermView({ terminalId, autoFocus = false }: XtermViewProps) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    mountTerminal(terminalId, el);
    // Inline history suggestions (ghost text); no-op when disabled in settings.
    attachSuggestions(terminalId);
    const observer = new ResizeObserver(() => fitTerminal(terminalId));
    observer.observe(el);
    return () => {
      observer.disconnect();
      unmountTerminal(terminalId);
    };
  }, [terminalId]);

  useEffect(() => {
    if (!autoFocus) return;
    // Wait for the mount effect above to have attached the DOM.
    const frame = requestAnimationFrame(() => focusTerminal(terminalId));
    return () => cancelAnimationFrame(frame);
  }, [autoFocus, terminalId]);

  // Scrolled up (an agent's conversation in its terminal, a long output):
  // an arrow back to the bottom, as in the agent view. Checked on a scroll
  // and a few times a second (new output moves the bottom too).
  const [scrolledUp, setScrolledUp] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => setScrolledUp(isTerminalScrolledUp(terminalId));
    const timer = window.setInterval(check, 400);
    const soon = () => requestAnimationFrame(check);
    el.addEventListener('wheel', soon, { passive: true });
    el.addEventListener('scroll', soon, { capture: true, passive: true });
    el.addEventListener('keyup', soon);
    return () => {
      window.clearInterval(timer);
      el.removeEventListener('wheel', soon);
      el.removeEventListener('scroll', soon, { capture: true });
      el.removeEventListener('keyup', soon);
    };
  }, [terminalId]);

  return (
    <>
      <div ref={ref} className="cortx-xterm-host absolute inset-0 overflow-hidden bg-terminal" />
      {scrolledUp && (
        <button
          type="button"
          // The terminal keeps its focus.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            scrollTerminalToBottom(terminalId);
            setScrolledUp(false);
            focusTerminal(terminalId);
          }}
          className="absolute bottom-3 left-1/2 z-10 grid size-8 -translate-x-1/2 place-items-center rounded-full border border-border bg-card text-muted-foreground shadow-pop hover:text-foreground"
          title={t.main.layout.backToBottom}
          aria-label={t.main.layout.backToBottom}
        >
          <ArrowDown className="size-4" />
        </button>
      )}
      {/* Floating completion list (#17). Positioned `fixed` at the cursor, so
          it lives outside the grid and never affects its size or the PTY. */}
      <CompletionMenu terminalId={terminalId} />
    </>
  );
}
