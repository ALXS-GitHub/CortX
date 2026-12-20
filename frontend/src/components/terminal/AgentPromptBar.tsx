import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { CornerDownLeft, FileText, Image as ImageIcon, MessageSquare, Paperclip, X } from 'lucide-react';
import { toast } from 'sonner';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { useAppStore } from '@/stores/appStore';
import { AgentProviderIcon } from '@/components/agents/AgentProviderIcon';
import { comboFromEvent, comboLabelFor, effectiveCombos } from '@/lib/keybindings';
import { focusTerminal, onTerminalInput } from '@/lib/terminalSessions';
import { growField } from '@/lib/growField';
import { cn } from '@/lib/utils';
import { msg, useT } from '@/i18n';
import type { TerminalAgentInfo } from '@/types';
import { useTerminalAgent, useTerminalAgentsStore } from './agentsStore';
import { agentPhase, agentPhaseLabel } from './agentPhase';
import { AgentPhaseDot } from './TerminalStatusGlyph';
import {
  AGENT_PROMPT_EVENTS,
  attachmentOf,
  draftOf,
  escapeGoesToAgent,
  isEditorOpen,
  promptHistory,
  saveClipboardImage,
  saveDraft,
  sendAgentPrompt,
  sendEscapeToAgent,
  setEditorOpen,
  takeBackPrompt,
  type AgentAttachment,
  type AgentDraft,
} from './agentPrompt';
import {
  eraseMarker,
  imageMarker,
  markerSpans,
  nextImageNumber,
  snapCaret,
  visibleAttachments,
  type MarkerSpan,
} from './agentPromptParts';
import { materialCss, readMaterial } from '@/lib/materials';

const PROVIDER_NAME: Record<TerminalAgentInfo['provider'], string> = {
  'claude-code': 'Claude Code',
  codex: 'Codex',
};

function providerName(agent: TerminalAgentInfo): string {
  return PROVIDER_NAME[agent.provider] ?? msg().terminal.promptBar.theAgent;
}

/**
 * The prompt's text with each image marker drawn as a bubble. The bubble
 * holds the marker's own characters, so it is exactly as wide as the text it
 * stands for: the brackets are kept, invisible, as its padding. (No icon:
 * in a monospace line it would only get one character's width.)
 */
function renderWithBubbles(text: string, spans: MarkerSpan[]) {
  const out: ReactNode[] = [];
  let last = 0;
  for (const sp of spans) {
    if (sp.start > last) out.push(text.slice(last, sp.start));
    out.push(
      <span
        key={sp.start}
        className="rounded-xs bg-accent-text/15 text-primary shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--accent-text)_45%,transparent)]"
      >
        <span className="text-transparent">[</span>
        {text.slice(sp.start + 1, sp.end - 1)}
        <span className="text-transparent">]</span>
      </span>
    );
    last = sp.end;
  }
  // A last empty line still takes its height in the field.
  out.push(text.slice(last) + (text.endsWith(NEWLINE) ? ZWSP : ''));
  return out;
}

const NEWLINE = String.fromCharCode(10);
const ZWSP = String.fromCharCode(0x200b);

/**
 * The agent prompt of a terminal running an agent (see `agentPrompt.ts`): a
 * bubble over the terminal's last rows, opened with Ctrl+G, whose prompt goes
 * to the agent. Closed, a one-line status bar under the terminal says which
 * agent it is and what it is at — no field in it, so it never repeats the
 * agent's own input — and a click on it opens the bubble
 * (`terminal.agentStatusBar`; off, nothing shows and nothing takes room).
 * Nothing at all while no agent runs, or when the setting is off.
 */
export function AgentPromptBar({ terminalId }: { terminalId: string }) {
  const agent = useTerminalAgent(terminalId);
  const enabled = useAppStore((s) => s.settings?.terminal?.agentPromptBar !== false);
  if (!enabled || !agent) return null;
  return <AgentPromptBarInner terminalId={terminalId} agent={agent} />;
}

function AgentPromptBarInner({ terminalId, agent }: { terminalId: string; agent: TerminalAgentInfo }) {
  const t = useT();
  const tb = t.terminal.promptBar;
  const keybindings = useAppStore((s) => s.settings?.terminal?.keybindings);
  const bubbleColor = useAppStore((s) => s.settings?.terminal?.agentPromptColor);
  const autocorrect = useAppStore((s) => s.settings?.terminal?.agentAutocorrect === true);
  const bubbleOpacity = useAppStore((s) => s.settings?.terminal?.agentPromptOpacity ?? 95);
  const bubbleKind = useAppStore((s) => s.settings?.terminal?.agentPromptMaterial ?? 'blur');
  const bubbleBlur = useAppStore((s) => s.settings?.terminal?.agentPromptBlur ?? 8);
  // Settings > Agents > Agent prompt: what the bubble is made of (`lib/materials.ts`).
  const bubble = materialCss(
    readMaterial({ kind: bubbleKind, color: bubbleColor || null, opacity: Math.max(20, bubbleOpacity), blur: bubbleBlur }),
    'var(--color-popover)'
  );
  const statusBar = useAppStore((s) => s.settings?.terminal?.agentStatusBar !== false);
  const unseen = useTerminalAgentsStore((s) => s.unseen.has(terminalId));
  const phase = agentPhase(agent, unseen);
  // A permission prompt is answered in the agent's own UI (its keys pick an
  // option): the editor steps aside until it is answered.
  const blocked = agent.needsInput === 'permission';
  const name = providerName(agent);

  const [open, setOpen] = useState(() => isEditorOpen(terminalId));
  const [draft, setDraftState] = useState<AgentDraft>(() => draftOf(terminalId));
  const [sending, setSending] = useState(false);
  const pending = draft.text.trim() !== '' || draft.attachments.length > 0;
  const barRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const recall = useRef(-1);
  const snapToward = useRef<'start' | 'end' | undefined>(undefined);

  const setDraft = useCallback(
    (next: AgentDraft | ((d: AgentDraft) => AgentDraft)) => {
      setDraftState((prev) => {
        const value = typeof next === 'function' ? next(prev) : next;
        saveDraft(terminalId, value);
        return value;
      });
    },
    [terminalId]
  );

  // The field to focus once it is there. Focusing it from `show()` (even a
  // frame later) raced React's render: on the first Ctrl+G the bubble was not
  // mounted yet, nothing took the keys, and it took a second Ctrl+G.
  const wantFocus = useRef(false);
  const show = useCallback(
    (focus = true) => {
      setOpen(true);
      setEditorOpen(terminalId, true);
      if (focus) {
        wantFocus.current = true;
        fieldRef.current?.focus();
      }
    },
    [terminalId]
  );
  useLayoutEffect(() => {
    const field = fieldRef.current;
    if (!open || blocked || !wantFocus.current || !field) return;
    wantFocus.current = false;
    field.focus();
    // …and once more a frame later if the pane took it back meanwhile (the
    // terminal re-focusing itself after the key that opened the bubble).
    const pane = barRef.current?.parentElement;
    const frame = requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active !== field && (!active || active === document.body || pane?.contains(active))) field.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [open, blocked]);

  const hide = useCallback(() => {
    setOpen(false);
    setEditorOpen(terminalId, false);
    focusTerminal(terminalId);
  }, [terminalId]);

  // Images go *into* the text, at the caret, as `[Image #N]` — where Claude
  // Code's own input puts a pasted image — and are sent there
  // (`agentPromptParts.ts`). The caret is put back after the marker once the
  // text is rendered.
  const pendingCaret = useRef<number | null>(null);
  const placeImages = useCallback(
    (images: AgentAttachment[]) => {
      if (images.length === 0) return;
      const field = fieldRef.current;
      const focused = !!field && document.activeElement === field;
      const from = focused ? field.selectionStart : null;
      const to = focused ? field.selectionEnd : null;
      setDraft((d) => {
        let n = nextImageNumber(d.attachments);
        const added = images.map((a) => ({ ...a, image: true, n: n++ }));
        const markers = added.map((a) => imageMarker(a.n)).join(' ');
        const before = d.text.slice(0, from ?? d.text.length);
        const after = d.text.slice(to ?? d.text.length);
        const head = `${before}${before && !/\s$/.test(before) ? ' ' : ''}${markers}${!/^\s/.test(after) ? ' ' : ''}`;
        pendingCaret.current = head.length;
        return { text: head + after, attachments: [...d.attachments, ...added] };
      });
    },
    [setDraft]
  );
  useLayoutEffect(() => {
    const caret = pendingCaret.current;
    const field = fieldRef.current;
    if (caret === null || !field) return;
    pendingCaret.current = null;
    field.setSelectionRange(caret, caret);
  }, [draft.text]);

  const addPaths = useCallback(
    (paths: string[]) => {
      if (paths.length === 0) return;
      const fresh = paths.map(attachmentOf);
      placeImages(fresh.filter((a) => a.image));
      const files = fresh.filter((a) => !a.image);
      if (files.length > 0) {
        setDraft((d) => ({
          ...d,
          attachments: [...d.attachments, ...files.filter((f) => !d.attachments.some((a) => a.path === f.path))],
        }));
      }
      show();
    },
    [setDraft, show, placeImages]
  );

  // Ctrl+G (the window's shortcut table) and drops on the bar.
  useEffect(() => {
    const onToggle = (e: Event) => {
      if ((e as CustomEvent).detail?.terminalId !== terminalId) return;
      if (open && document.activeElement === fieldRef.current) hide();
      else show();
    };
    const onAttach = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail?.terminalId === terminalId) addPaths(detail.paths ?? []);
    };
    window.addEventListener(AGENT_PROMPT_EVENTS.toggle, onToggle);
    window.addEventListener(AGENT_PROMPT_EVENTS.attach, onAttach);
    return () => {
      window.removeEventListener(AGENT_PROMPT_EVENTS.toggle, onToggle);
      window.removeEventListener(AGENT_PROMPT_EVENTS.attach, onAttach);
    };
  }, [terminalId, open, show, hide, addPaths]);

  // The shortcut where no window-level table answers it (the dock of the
  // main window): on the pane itself, before xterm sees the key.
  useEffect(() => {
    const pane = barRef.current?.parentElement;
    if (!pane) return;
    const onKey = (e: KeyboardEvent) => {
      const combo = comboFromEvent(e);
      if (!combo || !effectiveCombos('agent.prompt', keybindings).includes(combo)) return;
      e.preventDefault();
      e.stopPropagation();
      if (open && document.activeElement === fieldRef.current) hide();
      else show();
    };
    pane.addEventListener('keydown', onKey, true);
    return () => pane.removeEventListener('keydown', onKey, true);
  }, [keybindings, open, show, hide]);

  // Claude Code's Esc on a prompt still waiting in its queue: the agent stops
  // and gives the prompt back to its input box. Sent from here, it comes back
  // here instead (`agentPrompt.takeBackPrompt`) — only when the agent did
  // give it back; a late Esc that only stops it leaves everything alone.
  const restoreDraft = useCallback(
    (back: AgentDraft) => {
      setDraft((d) => {
        if (!d.text && d.attachments.length === 0) return back;
        const known = new Set(back.attachments.map((a) => a.path));
        return {
          text: d.text ? `${back.text}${NEWLINE}${d.text}` : back.text,
          attachments: [...back.attachments, ...d.attachments.filter((a) => !known.has(a.path))],
        };
      });
      pendingCaret.current = back.text.length;
      show();
    },
    [setDraft, show]
  );
  const takeBack = useCallback(() => {
    void takeBackPrompt(terminalId).then((back) => {
      if (back) restoreDraft(back);
    });
  }, [terminalId, restoreDraft]);
  // …the Esc typed in the terminal itself (the agent's own input).
  useEffect(
    () =>
      onTerminalInput(terminalId, (data) => {
        if (data === '\x1b' || data === '\x1b[27u') takeBack();
      }),
    [terminalId, takeBack]
  );

  // A permission prompt took the keyboard back to the agent.
  const wasBlocked = useRef(blocked);
  useEffect(() => {
    if (blocked && !wasBlocked.current && open && document.activeElement === fieldRef.current) focusTerminal(terminalId);
    else if (!blocked && wasBlocked.current && open && barRef.current?.parentElement?.contains(document.activeElement)) {
      fieldRef.current?.focus();
    }
    wasBlocked.current = blocked;
  }, [blocked, open, terminalId]);

  // The field grows with its text, then scrolls: twelve lines at most, and
  // no more than a share of the pane (the bubble sits over the terminal).
  useLayoutEffect(() => {
    const field = fieldRef.current;
    if (!field) return;
    growField(field, barRef.current?.parentElement ?? null);
    if (backdropRef.current) backdropRef.current.scrollTop = field.scrollTop;
  }, [draft.text, open, blocked]);

  const send = async () => {
    if (sending) return;
    const value = draft;
    if (!value.text.trim() && value.attachments.length === 0) return;
    setSending(true);
    try {
      const ok = await sendAgentPrompt(terminalId, value);
      if (!ok) {
        toast.error(tb.sendFailed, { description: tb.terminalUnavailable });
        return;
      }
      recall.current = -1;
      setDraft({ text: '', attachments: [] });
    } catch (error) {
      toast.error(tb.sendFailed, { description: String(error) });
    } finally {
      setSending(false);
      fieldRef.current?.focus();
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const native = e.nativeEvent;
    if (native.isComposing) return;
    const combo = comboFromEvent(native);
    if (combo && effectiveCombos('agent.prompt', keybindings).includes(combo)) {
      e.preventDefault();
      e.stopPropagation();
      hide();
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      void send();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      // Right after a send, with nothing typed since: the Esc is the agent's
      // (stop; a prompt still queued comes back into this field). The bubble
      // stays open for it. Any other Esc closes the bubble.
      if (!pending && escapeGoesToAgent(terminalId)) {
        void sendEscapeToAgent(terminalId).then(takeBack);
        return;
      }
      hide();
      return;
    }
    // The way the arrow keys go, for the caret's snap out of a marker: a word
    // jump (Ctrl / ⌥ + arrow) that lands inside one goes on to its far edge,
    // instead of being put back where it started.
    snapToward.current = e.key === 'ArrowLeft' ? 'start' : e.key === 'ArrowRight' ? 'end' : undefined;
    // An image marker is one character to the keyboard: erased whole, and
    // stepped over by ← / →.
    {
      const field = e.currentTarget;
      const from = field.selectionStart;
      const to = field.selectionEnd;
      if ((e.key === 'Backspace' || e.key === 'Delete') && !e.ctrlKey && !e.altKey && !e.metaKey) {
        const erased = eraseMarker(draft.text, spans, from, to, e.key);
        if (erased) {
          e.preventDefault();
          recall.current = -1;
          pendingCaret.current = erased.caret;
          setDraft((d) => ({ ...d, text: erased.text }));
          return;
        }
      }
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && from === to) {
        const left = e.key === 'ArrowLeft';
        const hit = spans.find((sp) => (left ? sp.end === from : sp.start === from));
        if (hit) {
          e.preventDefault();
          const caret = left ? hit.start : hit.end;
          field.setSelectionRange(caret, caret);
          return;
        }
      }
    }
    // ↑ / ↓ on an empty field (or one recalled from the history) walk the
    // prompts already sent to this agent.
    const list = promptHistory(terminalId);
    const field = e.currentTarget;
    const atStart = field.selectionStart === 0 && field.selectionEnd === 0;
    const recalled = recall.current >= 0 && draft.text === list[list.length - 1 - recall.current].text;
    const empty = draft.text === '' && draft.attachments.length === 0;
    // A prompt from the history comes back with its images and files.
    if (e.key === 'ArrowUp' && list.length > 0 && (empty || (recalled && atStart))) {
      e.preventDefault();
      recall.current = Math.min(list.length - 1, recall.current + 1);
      const entry = list[list.length - 1 - recall.current];
      setDraft({ text: entry.text, attachments: entry.attachments });
      return;
    }
    if (e.key === 'ArrowDown' && recalled && field.selectionStart === draft.text.length) {
      e.preventDefault();
      recall.current -= 1;
      const entry = recall.current >= 0 ? list[list.length - 1 - recall.current] : null;
      setDraft(entry ? { text: entry.text, attachments: entry.attachments } : { text: '', attachments: [] });
    }
  };

  const onPaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const images = [...e.clipboardData.items].filter((i) => i.kind === 'file' && i.type.startsWith('image/'));
    if (images.length === 0) return;
    e.preventDefault();
    try {
      const saved: AgentAttachment[] = [];
      for (const item of images) {
        const blob = item.getAsFile();
        if (blob) saved.push(await saveClipboardImage(blob));
      }
      placeImages(saved);
    } catch (error) {
      toast.error(tb.attachImageFailed, { description: String(error) });
    }
  };

  const pickFiles = async () => {
    try {
      const picked = await openDialog({ multiple: true, directory: false, defaultPath: agent.cwd });
      if (!picked) return;
      addPaths(Array.isArray(picked) ? picked : [picked]);
    } catch (error) {
      toast.error(tb.filePickerFailed, { description: String(error) });
    }
  };

  // An image's chip takes its marker out of the text with it.
  const removeAttachment = (target: AgentAttachment) =>
    setDraft((d) => ({
      text:
        target.n !== undefined
          ? d.text.split(` ${imageMarker(target.n)}`).join('').split(imageMarker(target.n)).join('')
          : d.text,
      attachments: d.attachments.filter((a) => a !== target && a.path !== target.path),
    }));
  // Images are shown in the text itself (the bubbles below); the chips are
  // for the files, and for images from an older draft that has no marker.
  const chips = visibleAttachments(draft.text, draft.attachments).filter((a) => !a.image || a.n === undefined);

  // Where the image markers are, for the keys and for the bubbles drawn
  // under the field.
  const spans = markerSpans(draft.text, draft.attachments);

  const canSend = !sending && (draft.text.trim() !== '' || draft.attachments.length > 0);
  const shortcut = comboLabelFor('agent.prompt', keybindings);
  const expanded = open && !blocked;

  // The status bar (when on) is the only thing under the terminal: which
  // agent, what it is at, a draft waiting — and, clicked, the bubble. It
  // keeps its room while the bubble is open (invisible under it), so opening
  // the bubble never resizes the terminal; a resize makes the agent redraw
  // its whole screen. Off, the anchor takes no room at all and Ctrl+G is the
  // only way in. Either way it marks where the bubble stands and where a drop
  // attaches files.
  return (
    <div ref={barRef} data-agent-bar={terminalId} className={cn('relative shrink-0 select-none font-sans', !statusBar && 'h-0')}>
      {statusBar && (
        <div
          aria-hidden={expanded || undefined}
          className={cn(
            'flex h-7 items-center gap-2 border-t border-border/60 bg-terminal px-2.5 text-xs',
            expanded && 'invisible'
          )}
        >
          <button
            type="button"
            tabIndex={expanded ? -1 : undefined}
            disabled={blocked}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => show()}
            title={blocked ? undefined : `${tb.writeTo(name)}${shortcut ? ` (${shortcut})` : ''}`}
            className="group/agentbar flex h-full min-w-0 flex-1 items-center gap-2 text-left disabled:cursor-default"
          >
            <AgentPhaseDot phase={phase} needsInput={agent.needsInput} provider={agent.provider} size={7} />
            <AgentProviderIcon provider={agent.provider} plain />
            <span className="max-w-[12rem] shrink-0 truncate text-muted-foreground" title={agent.name || name}>
              {agent.name || name}
            </span>
            <span className="shrink-0 text-xs text-faint">{agentPhaseLabel(t.terminal.agentPhase, phase)}</span>
            {blocked ? (
              <span className="min-w-0 flex-1 truncate text-xs text-st-blocked">
                {tb.answerInTerminal(name)}
              </span>
            ) : pending ? (
              <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={tb.draftWaiting}>
                · {draft.text.split(NEWLINE)[0] || tb.attachments(draft.attachments.length)}
              </span>
            ) : (
              <span className="min-w-0 flex-1" />
            )}
            {!blocked && (
              <span className="inline-flex h-5 shrink-0 items-center gap-1.5 rounded-sm px-1.5 text-xs text-faint transition-colors group-hover/agentbar:bg-surface-muted group-hover/agentbar:text-foreground">
                <MessageSquare className="size-3.5" />
                {tb.prompt}
                {shortcut && <kbd className="kbd">{shortcut}</kbd>}
              </span>
            )}
          </button>
          <button
            type="button"
            aria-label={tb.attachFiles}
            title={tb.attachFilesOrImages}
            tabIndex={expanded ? -1 : undefined}
            disabled={blocked}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => void pickFiles()}
            className="grid size-6 shrink-0 place-items-center rounded-sm text-faint transition-colors hover:bg-surface-muted hover:text-foreground disabled:opacity-50"
          >
            <Paperclip className="size-3.5" />
          </button>
        </div>
      )}
      {expanded && (
        <div className="absolute inset-x-0 bottom-0 z-20 px-2 pb-1.5">
          <div
            className="rounded-md border border-border-strong shadow-pop"
            style={{
              background: bubble?.background,
              backdropFilter: bubble?.filter,
              WebkitBackdropFilter: bubble?.filter,
            }}
            onMouseDown={(e) => {
              // A click on the frame (not the field) keeps the caret in it.
              if (e.target !== fieldRef.current && !(e.target as HTMLElement).closest('button')) e.preventDefault();
            }}
          >
            {chips.length > 0 && (
              <div className="flex flex-wrap gap-1.5 px-2.5 pt-2">
                {chips.map((a) => (
                  <span
                    key={a.path}
                    title={a.path}
                    className="inline-flex h-6 max-w-[16rem] items-center gap-1 rounded-xs bg-surface-muted pr-0.5 pl-1.5 text-xs text-muted-foreground"
                  >
                    {a.image ? <ImageIcon className="size-3 shrink-0" /> : <FileText className="size-3 shrink-0" />}
                    <span className="truncate">{a.image && a.n !== undefined ? imageMarker(a.n).slice(1, -1) : a.name}</span>
                    <button
                      type="button"
                      aria-label={tb.remove(a.name)}
                      onClick={() => removeAttachment(a)}
                      className="grid size-5 place-items-center rounded-xs hover:bg-border hover:text-foreground"
                    >
                      <X className="size-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            {/* The text is drawn twice: by the field, transparent, which keeps
                the caret, the selection and all the editing; and under it, the
                same characters in the same monospace font, where an image
                marker is a bubble. Same box, same wrapping, so every glyph
                sits exactly under its own. */}
            <div className="relative">
              <div
                ref={backdropRef}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 overflow-hidden [scrollbar-gutter:stable] [scrollbar-width:thin] px-3 pt-2 pb-1 font-mono text-[13px] leading-5 break-words whitespace-pre-wrap text-foreground"
              >
                {renderWithBubbles(draft.text, spans)}
              </div>
              <textarea
                ref={fieldRef}
                value={draft.text}
                rows={1}
                spellCheck={false}
                // Off unless asked: macOS's autocorrect replaced words on a space.
                autoCorrect={autocorrect ? 'on' : 'off'}
                placeholder={tb.message(name)}
                onChange={(e) => {
                  recall.current = -1;
                  setDraft((d) => ({ ...d, text: e.target.value }));
                }}
                onKeyDown={onKeyDown}
                onMouseDown={() => (snapToward.current = undefined)}
                onPaste={(e) => void onPaste(e)}
                onSelect={(e) => {
                  // A click inside a marker puts the caret at its edge.
                  const field = e.currentTarget;
                  const toward = snapToward.current;
                  snapToward.current = undefined;
                  if (field.selectionStart !== field.selectionEnd) return;
                  const snapped = snapCaret(spans, field.selectionStart, toward);
                  if (snapped !== field.selectionStart) field.setSelectionRange(snapped, snapped);
                }}
                onScroll={(e) => {
                  if (backdropRef.current) backdropRef.current.scrollTop = e.currentTarget.scrollTop;
                }}
                // The same gutter as the text under it (so both wrap alike), and a
                // thin scrollbar in it: a long prompt shows that it scrolls.
                className="relative block w-full resize-none bg-transparent [scrollbar-gutter:stable] px-3 pt-2 pb-1 font-mono text-[13px] leading-5 break-words whitespace-pre-wrap text-transparent caret-foreground outline-none [scrollbar-width:thin] placeholder:text-faint select-text"
              />
            </div>
            <div className="flex items-center gap-2 px-2 pb-1.5 text-xs text-faint">
              <button
                type="button"
                onClick={() => void pickFiles()}
                className="inline-flex h-6 items-center gap-1.5 rounded-sm px-2 transition-colors hover:bg-surface-muted hover:text-foreground"
                title={tb.attachTitle}
              >
                <Paperclip className="size-3.5" />
                {tb.attach}
              </button>
              <span className="ml-auto">{tb.keysHint}</span>
              <button
                type="button"
                disabled={!canSend}
                onClick={() => void send()}
                // Zinc's primary button, small; disabled is opacity, not a colour.
                className="inline-flex h-6 items-center gap-1.5 rounded-sm bg-primary px-2.5 font-medium text-primary-foreground transition-colors hover:bg-accent-hover disabled:opacity-50 disabled:hover:bg-primary"
              >
                {tb.send}
                <CornerDownLeft className="size-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
