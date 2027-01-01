import { useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { AlertCircle, Check, Loader2, Mic, Send, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { resolveLocale, setLocale, useT } from '@/i18n';
import { cancelListening, sendNow } from '@/lib/orchestrator';
import { applyThemeMode, bootstrapThemeStyle, type ThemeMode } from '@/lib/theme';
import { speakableText } from '@/lib/speakable';
import { WebPassage } from '@/lib/webPassage';
import { cn } from '@/lib/utils';
import '@/styles/orchestrator-bubble.css';

type State = 'tidying' | 'reading' | 'listening' | 'writing' | 'writing-local' | 'more' | 'sending' | 'sent' | 'sent-to' | 'held' | 'released' | 'not-sent' | 'nothing' | 'cancelled' | 'error' | 'said';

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
 * hides it. It never has the keyboard, except while quick write or the system's
 * dictation types into its hidden field. It also runs the web dictation.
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
  /** The system's dictation types into the field, one passage after the other: where this one starts. */
  const typing = useRef<{ passage: number; from: number; on: boolean } | null>(null);
  const web = useRef<WebPassage | null>(null);

  /** What was typed of this passage, once nothing more has come for a moment. */
  const settleTyping = (ms: number) => {
    if (settle.current !== null) window.clearTimeout(settle.current);
    settle.current = window.setTimeout(() => {
      const at = typing.current;
      if (!at || at.on) return;
      const text = (field.current?.value ?? '').slice(at.from).trim();
      void (text ? invoke('ear_caught', { passage: at.passage, text }) : invoke('ear_failed', { passage: at.passage, error: 'no-typing' })).catch(() => {});
    }, ms);
  };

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
        typing.current = null;
        if (!field.current) return;
        field.current.value = '';
        field.current.focus();
      }),
      here.listen<{ passage: number; on: boolean }>('ear-typing', ({ payload: p }) => {
        if (p.on) typing.current = { passage: p.passage, from: field.current?.value.length ?? 0, on: true };
        else if (typing.current) {
          typing.current.on = false;
          settleTyping(1200);
        }
      }),
      here.listen<{ passage: number; on: boolean; preview: boolean; language: string }>('ear-web', ({ payload: p }) => {
        if (!p.on) {
          if (p.preview) web.current?.cancel();
          else web.current?.stop();
          return;
        }
        web.current?.cancel();
        web.current = new WebPassage(p.language, {
          onText: (text) => setPartial({ passage: p.passage, text }),
          onDone: (text) => {
            if (!p.preview) void (text ? invoke('ear_caught', { passage: p.passage, text }) : invoke('ear_failed', { passage: p.passage, error: 'no-web' })).catch(() => {});
          },
          onError: (error) => {
            // A preview that fails is only missing.
            if (!p.preview) void invoke('ear_failed', { passage: p.passage, error }).catch(() => {});
          },
        });
      }),
    ];
    return () => {
      web.current?.cancel();
      offs.forEach((off) => void off.then((f) => f()));
    };
  }, []);

  const caught = () => {
    if (typing.current) {
      const at = typing.current;
      setPartial({ passage: at.passage, text: (field.current?.value ?? '').slice(at.from).trim() });
      if (!at.on) settleTyping(700);
      return;
    }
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
  const title = !shown ? '' : shown.state === 'reading' && !shown.message ? t.orchestrator.bubble.answer : t.orchestrator.bubble[shown.state];
  const told = state === 'said' || state === 'reading';
  // Whose answer it is goes without saying for the session you stay on.
  const named = state === 'sent-to' || state === 'held' || (state === 'reading' && !!shown?.message);
  const message = shown?.message && !named ? (t.orchestrator.ear.errors[shown.message] ?? shown.message) : '';

  // While a passage is said and written out, its words come after those before it.
  const live = shown && (open || state === 'writing') && partial.passage === shown.passage ? partial.text : '';
  // An answer as it is read, without its marks.
  const text = told ? speakableText(shown?.text ?? '') : [shown?.text, live].filter(Boolean).join(' ');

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
            ) : state === 'sent' || (named && !told) || state === 'released' ? (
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
              <p className={cn('mt-1 text-sm break-words', told ? 'max-h-24 overflow-y-auto whitespace-pre-line' : 'line-clamp-4', told ? 'text-foreground' : 'text-muted-foreground')}>{message || text}</p>
            ))}
        </div>
      )}
    </div>
  );
}
