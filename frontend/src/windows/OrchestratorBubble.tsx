import { useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { AlertCircle, Check, Loader2, Mic, Send, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { resolveLocale, setLocale, useT } from '@/i18n';
import { cancelListening, sendNow } from '@/lib/orchestrator';
import { applyThemeMode, bootstrapThemeStyle, type ThemeMode } from '@/lib/theme';
import { cn } from '@/lib/utils';
import '@/styles/orchestrator-bubble.css';

type State = 'tidying' | 'listening' | 'writing' | 'writing-local' | 'more' | 'sending' | 'sent' | 'sent-to' | 'held' | 'released' | 'not-sent' | 'nothing' | 'cancelled' | 'error' | 'said';

interface Shown {
  state: State;
  text: string;
  message: string;
  passage: number;
  /** The bubble has the keyboard: quick write types into its field. */
  catch: boolean;
  /** The session what you say goes straight to, if any. */
  to?: string | null;
}

/** Text typed at once arrives in pieces: it is whole when none has come for this long. */
const SETTLED_MS = 350;
const BARS = 5;

/**
 * The `orchestrator-bubble` window: that CortX listens, what it understood,
 * what the orchestrator answers. `src-tauri/src/ear.rs` shows, places and
 * hides it. It never has the keyboard, except while quick write types into
 * its hidden field.
 */
export function OrchestratorBubble() {
  const t = useT();
  const [shown, setShown] = useState<Shown | null>(null);
  /** What the model has written of this passage so far. */
  const [partial, setPartial] = useState({ passage: -1, text: '' });
  const [levels, setLevels] = useState<number[]>(() => Array(BARS).fill(0));
  const field = useRef<HTMLTextAreaElement>(null);
  const passage = useRef(0);
  const settle = useRef<number | null>(null);

  useEffect(() => {
    document.documentElement.classList.add('orchestrator-bubble');
    bootstrapThemeStyle();
    const look = () =>
      invoke<{ language?: string | null; appearance?: { theme?: ThemeMode } }>('get_settings')
        .then((s) => {
          setLocale(resolveLocale(s.language));
          applyThemeMode(s.appearance?.theme ?? 'system');
        })
        .catch(() => {});
    void look();
    const here = getCurrentWebviewWindow();
    const offs = [
      here.listen('data-changed', () => void look()),
      here.listen<Shown>('ear-state', (e) => setShown(e.payload)),
      here.listen<{ passage: number; text: string }>('ear-partial', (e) => setPartial(e.payload)),
      here.listen<number>('ear-level', (e) => setLevels((l) => [...l.slice(1), Math.min(1, e.payload * 9)])),
      here.listen<number>('ear-catch', (e) => {
        passage.current = e.payload;
        if (!field.current) return;
        field.current.value = '';
        field.current.focus();
      }),
    ];
    return () => offs.forEach((off) => void off.then((f) => f()));
  }, []);

  const caught = () => {
    if (settle.current !== null) window.clearTimeout(settle.current);
    const at = passage.current;
    settle.current = window.setTimeout(() => {
      const text = field.current?.value ?? '';
      if (text.trim()) void invoke('ear_caught', { passage: at, text }).catch(() => {});
    }, SETTLED_MS);
  };

  const state = shown?.state;
  const open = state === 'listening' || state === 'more';
  const busy = state === 'writing' || state === 'writing-local' || state === 'tidying' || state === 'sending';
  const failed = state === 'error' || state === 'not-sent';
  const title = shown ? t.orchestrator.bubble[shown.state] : '';
  const named = state === 'sent-to' || state === 'held';
  const message = shown?.message && !named ? (t.orchestrator.ear.errors[shown.message] ?? shown.message) : '';

  // While a passage is said and written out, its words come after those before it.
  const live = shown && (open || state === 'writing') && partial.passage === shown.passage ? partial.text : '';
  const text = [shown?.text, live].filter(Boolean).join(' ');

  return (
    <div className="flex h-screen w-screen flex-col justify-end p-3">
      {/* Always there: the focus must find it at once. */}
      <textarea ref={field} onInput={caught} tabIndex={-1} aria-hidden className="pointer-events-none absolute size-px opacity-0" />
      {shown && (
        <div
          role="status"
          onMouseEnter={() => {
            if (!open && !busy) void invoke('ear_bubble', { keep: true }).catch(() => {});
          }}
          onMouseLeave={() => {
            if (!open && !busy) void invoke('ear_bubble', { keep: false }).catch(() => {});
          }}
          className="mx-auto w-full max-w-[430px] rounded-lg border border-border bg-surface px-3.5 py-2.5 text-foreground shadow-pop"
        >
          <div className="flex min-h-7 items-center gap-2.5">
            {open ? (
              <span className="flex h-5 items-center gap-[3px]" aria-hidden>
                {levels.map((l, i) => (
                  <span key={i} className="w-[3px] rounded-full bg-accent-text transition-[height] duration-75" style={{ height: `${4 + l * 16}px` }} />
                ))}
              </span>
            ) : busy ? (
              <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" />
            ) : failed ? (
              <AlertCircle className="size-4 shrink-0 text-st-blocked" />
            ) : state === 'sent' || named || state === 'released' ? (
              <Check className="size-4 shrink-0 text-st-done" />
            ) : (
              <Mic className="size-4 shrink-0 text-muted-foreground" />
            )}
            <span className="min-w-0 flex-1 truncate text-sm font-medium">{named ? `${title} ${shown.message}` : (open || state === 'writing') && shown.to ? `${title} · ${shown.to}` : title}</span>
            {open && (
              <Button variant="ghost" size="icon-xs" title={t.orchestrator.bubble.sendNow} aria-label={t.orchestrator.bubble.sendNow} onClick={() => void sendNow()}>
                <Send />
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon-xs"
              title={open || busy ? t.orchestrator.bubble.cancel : t.orchestrator.bubble.close}
              aria-label={open || busy ? t.orchestrator.bubble.cancel : t.orchestrator.bubble.close}
              onClick={() => void cancelListening()}
            >
              <X />
            </Button>
          </div>
          {(text || message) &&
            (open || busy ? (
              // Being written: its end stays in view, the beginning goes up.
              <div className="mt-1 flex max-h-20 flex-col justify-end overflow-hidden">
                <p className={cn('text-sm break-words', live ? 'text-foreground' : 'text-muted-foreground')}>{message || text}</p>
              </div>
            ) : (
              <p className={cn('mt-1 line-clamp-4 text-sm break-words', state === 'said' ? 'text-foreground' : 'text-muted-foreground')}>{message || text}</p>
            ))}
        </div>
      )}
    </div>
  );
}
