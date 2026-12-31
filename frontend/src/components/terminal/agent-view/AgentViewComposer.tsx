import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Bot, FileText, Folder, Image as ImageIcon, Mic, Paperclip, Square, X } from 'lucide-react';
import { toast } from 'sonner';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { growField } from '@/lib/growField';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { DEFAULT_VOICE_LANGUAGE, startDictation, type Dictation } from '@/lib/voice';
import { revealCaret } from './caretReveal';
import { distinctVersions, freshWords, joinSpoken, placeOf, placeSpoken, tagDictated, untagDictated, type DictatedVersion, type DictationRegion } from './dictationText';
import { DictationVersions } from './DictationVersions';
import { textEdit } from './fieldEdit';
import { useAppStore } from '@/stores/appStore';
import { msg, useT } from '@/i18n';
import { cn } from '@/lib/utils';
import {
  AGENT_PROMPT_EVENTS,
  attachmentOf,
  draftOf,
  saveClipboardImage,
  saveDraft,
  type AgentAttachment,
  type AgentDraft,
} from '../agentPrompt';
import {
  eraseMarker,
  imageMarker,
  markerSpans,
  nextImageNumber,
  placedImages,
  snapCaret,
  visibleAttachments,
  type MarkerSpan,
} from '../agentPromptParts';
import { AGENT_VIEW_DRAFT_EVENT } from './turnActions';
import { quoteInsertion, quoteRanges } from './quotes';
import { ImageChip, MarkerPreview } from './AgentImages';
import { imageFileUrl, useLightbox } from './agentImageStore';
import { matchCommands, type NativePanel, type SlashItem, type ViewCommand } from './slashCommands';
import { applyMention, mentionAt, mentionItems, type MentionItem } from './mentions';
import { fileSuggestions, interruptPaneAgent, runPaneShell, sendPanePrompt } from './agentGuiStore';

export interface AgentViewComposerHandle {
  /** Focus the field, the caret back where it was in this pane (else at the end). */
  focus: () => void;
  /** A key typed in the view outside the field: focus it and type it there. */
  typeText: (text: string) => void;
  /** A paste in the view outside the field: text or images, at its caret. */
  paste: (data: DataTransfer) => void;
  /** Nothing typed and nothing attached (the keys may go to the agent's menu). */
  isEmpty: () => boolean;
}

interface AgentViewComposerProps {
  terminalId: string;
  agentName: string;
  cwd?: string;
  /** The agent is working: Stop instead of Send while nothing is typed. */
  working: boolean;
  /** The agent waits on a card above (a permission, a question): it gets the answer first. */
  locked: boolean;
  /** Every slash command (the view's panels, then the agent's): the `/` list. */
  commands: SlashItem[];
  /** Open one of the view's panels (`/mcp`, `/model`…). */
  onPanel: (panel: NativePanel, arg?: string) => void;
  /**
   * What a typed `/command` is for the view (`viewCommand`): a panel, an
   * action, a screen of Claude Code's terminal — null when it is sent.
   */
  route: (text: string) => ViewCommand | null;
  /** Do it (the panels go through `onPanel`). */
  onCommand: (command: ViewCommand) => void;
  /** Prompts waiting in the agent's queue (↑ on an empty field takes them back). */
  queued: number;
  /** The agent's sub-agents, for `@agent-…`. */
  agents: { name: string; description: string }[];
  /** Take the queued prompts back: their text, one per line (null: none could be). */
  onTakeBackQueue: () => Promise<string | null>;
  /** Under the field: the model, the permission mode… */
  status?: React.ReactNode;
  /** `/btw <question>`: asked in a side chat instead. */
  onSideChat?: (question: string) => void;
  /** Claude Code's guess at the next prompt: the placeholder, taken with Tab. */
  suggestion?: string | null;
  /**
   * Where a message goes when it is not a prompt of this pane's agent (a
   * sub-agent's conversation): its text, images and files as paths in it.
   * False keeps it in the field. No `!` commands then.
   */
  onSend?: (text: string) => Promise<boolean>;
  /** Stop, then: the sub-agent, not the pane's turn. */
  onStop?: () => void;
  /** The pane whose agent finds the files of `@` (`terminalId` when unset). */
  filesFrom?: string;
  /** The empty field's hint, instead of "Reply to…" or "Queue a message for…". */
  placeholder?: string;
}

/** Prompts sent from this composer, per pane, most recent last (↑ walks them), with their images and files. */
const sentHistory = new Map<string, AgentDraft[]>();

/** Keep `entry` as the last one sent from this pane (once, the last 50). */
function remember(terminalId: string, entry: AgentDraft) {
  const list = sentHistory.get(terminalId) ?? [];
  const last = list[list.length - 1];
  const same =
    last &&
    last.text === entry.text &&
    last.attachments.length === entry.attachments.length &&
    last.attachments.every((a, i) => a.path === entry.attachments[i].path && a.n === entry.attachments[i].n);
  if (!same) list.push(entry);
  sentHistory.set(terminalId, list.slice(-50));
}

/**
 * The composer at the bottom of the agent view, the way the Claude desktop
 * app has one. What it sends goes to the GUI agent as a stream-json user
 * message (`agentGuiStore.sendPanePrompt`): the text, the images as image
 * blocks, the files as paths. While the agent works, Send queues the prompt
 * (Claude Code takes it after the current step) and Stop / Esc interrupt it.
 * `/` opens the agent's own slash commands.
 */

/** Dictated passages, for the backdrop: where each is, and the hovered one. */
interface DictatedMarks {
  ranges: readonly { id: number; start: number; end: number }[];
  hot: number | null;
}

/**
 * The draft's text as the field shows it, each image marker a pill: same
 * characters, same width (the brackets drawn transparent), so every glyph
 * sits under its own in the field above. `preview`: the dictation's text
 * still to be written out for good (offline dictation, a tidy-up on its
 * way), drawn dimmed and dotted-underlined. `dictated`: passages you
 * dictated, found there by the pointer (`data-dictated`), the hovered one
 * tinted — colour only, the same width.
 */
function textWithPills(
  text: string,
  spans: readonly MarkerSpan[],
  preview?: { start: number; end: number } | null,
  dictated?: DictatedMarks,
  quotes: readonly { start: number; end: number }[] = [],
): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const ranges = dictated?.ranges ?? [];
  const plain = (from: number, to: number) => {
    if (to <= from) return;
    const cuts = new Set([from, to]);
    const cut = (n: number) => n > from && n < to && cuts.add(n);
    if (preview) {
      cut(preview.start);
      cut(preview.end);
    }
    for (const r of [...ranges, ...quotes]) {
      cut(r.start);
      cut(r.end);
    }
    const points = [...cuts].sort((a, b) => a - b);
    for (let i = 0; i + 1 < points.length; i++) {
      const [a, b] = [points[i], points[i + 1]];
      const dim = !!preview && a >= preview.start && b <= preview.end;
      const said = ranges.find((r) => a >= r.start && b <= r.end);
      // A quoted passage (`> …`): set apart, so you see what you answer.
      const quoted = quotes.some((r) => a >= r.start && b <= r.end);
      if (!dim && !said && !quoted) {
        out.push(text.slice(a, b));
        continue;
      }
      out.push(
        <span
          key={`t-${a}`}
          data-dictated={said?.id}
          data-dictation-preview={dim || undefined}
          className={cn(
            quoted && 'bg-accent-text/10 box-decoration-clone text-muted-foreground shadow-[inset_2px_0_0_color-mix(in_srgb,var(--accent-text)_60%,transparent)]',
            dim && 'text-muted-foreground underline decoration-dotted decoration-muted-foreground/70 underline-offset-4',
            said && said.id === dictated?.hot && 'rounded-[2px] bg-accent-text/12',
          )}
        >
          {text.slice(a, b)}
        </span>,
      );
    }
  };
  let last = 0;
  for (const sp of spans) {
    plain(last, sp.start);
    out.push(
      <span
        key={sp.start}
        data-marker={sp.n}
        className="rounded-xs bg-accent-text/15 text-primary shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--accent-text)_45%,transparent)]"
      >
        <span className="text-transparent">[</span>
        {text.slice(sp.start + 1, sp.end - 1)}
        <span className="text-transparent">]</span>
      </span>,
    );
    last = sp.end;
  }
  plain(last, text.length);
  // A last empty line still takes its height in the field.
  if (text.endsWith('\n')) out.push('\u200b');
  return out;
}

/** A message in words alone: each pasted image's path after its marker, the other files at the end. */
function withPaths(text: string, placed: Record<number, string>, others: readonly string[]): string {
  const quoted = (p: string) => (/\s/.test(p) ? `"${p}"` : p);
  const body = text.replace(/\[Image #(\d+)\]/g, (mark, n) => (placed[Number(n)] ? `${mark} (${quoted(placed[Number(n)])})` : mark));
  return [body, others.map(quoted).join(' ')].filter(Boolean).join('\n\n');
}

/** A line for the shell (`!ls`), not for Claude: `!` first, then a command. */
function isShellLine(text: string): boolean {
  return /^\s*!\S/.test(text);
}

/**
 * Each pane's last caret in its composer: coming back to a pane (or typing in
 * its view outside the field) goes on where you were, not at the start.
 */
const lastCaret = new Map<string, number>();

/** Keys that move the caret: one of them while dictating moves where it writes. */
const CARET_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);

export const AgentViewComposer = forwardRef<AgentViewComposerHandle, AgentViewComposerProps>(function AgentViewComposer(
  { terminalId, agentName, cwd, working, locked, commands, onPanel, route, onCommand, queued, onTakeBackQueue, agents, status, onSideChat, suggestion, onSend, onStop, filesFrom = terminalId, placeholder },
  ref,
) {
  const t = useT();
  const c = t.agent.composer;
  const [draft, setDraftState] = useState<AgentDraft>(() => draftOf(terminalId));
  const [sending, setSending] = useState(false);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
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
    [terminalId],
  );

  const draftRef = useRef(draft);
  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);
  // The caret after a pasted image's marker, set once the text is in.
  const pendingCaret = useRef<number | null>(null);
  // `pasteImages`, defined further down (a paste made outside the field).
  const pasteImagesRef = useRef<(data: DataTransfer, field: HTMLTextAreaElement) => boolean>(() => false);
  // Focus the field, the caret back where it was in this pane (else at the end).
  const focusAtCaret = useCallback(() => {
    const field = fieldRef.current;
    if (!field) return null;
    if (document.activeElement !== field) {
      field.focus({ preventScroll: true });
      const saved = lastCaret.get(terminalId);
      const at = saved === undefined ? field.value.length : Math.min(saved, field.value.length);
      field.setSelectionRange(at, at);
    }
    return field;
  }, [terminalId]);
  // Text typed at the caret, as if typed in the field: React's onChange
  // runs, and Undo knows it (`insertText` is the editing command browsers
  // keep for this).
  const typeAtCaret = useCallback(
    (text: string) => {
      const field = focusAtCaret();
      if (!field) return;
      if (!document.execCommand('insertText', false, text)) {
        const at = field.selectionStart;
        const end = field.selectionEnd;
        pendingCaret.current = at + text.length;
        setDraft((d) => ({ ...d, text: d.text.slice(0, at) + text + d.text.slice(end) }));
      }
    },
    [focusAtCaret, setDraft],
  );
  useImperativeHandle(
    ref,
    () => ({
      focus: () => void focusAtCaret(),
      typeText: typeAtCaret,
      paste: (data: DataTransfer) => {
        const field = focusAtCaret();
        if (!field || pasteImagesRef.current(data, field)) return;
        const text = data.getData('text/plain');
        if (text) typeAtCaret(text);
      },
      isEmpty: () => !draftRef.current.text.trim() && draftRef.current.attachments.length === 0,
    }),
    [focusAtCaret, typeAtCaret],
  );

  const addPaths = useCallback(
    (paths: string[]) => {
      if (paths.length === 0) return;
      setDraft((d) => ({
        ...d,
        attachments: [...d.attachments, ...paths.map(attachmentOf).filter((f) => !d.attachments.some((a) => a.path === f.path))],
      }));
      fieldRef.current?.focus();
    },
    [setDraft],
  );

  // A rewound prompt comes back here, to be edited and sent again (its
  // dictated passages kept: `takeTagged`, defined further down).
  const takeTaggedRef = useRef<(tagged: string) => string>((t) => t);
  useEffect(() => {
    const quoteImage = async (src: string) => {
      try {
        const saved = await saveClipboardImage(await fetch(src).then((r) => r.blob()));
        const n = nextImageNumber(draftRef.current.attachments);
        setDraft((d) => ({ ...d, attachments: [...d.attachments, { ...saved, image: true, n }] }));
        const field = focusAtCaret();
        const insert = field ? quoteInsertion(field.value.slice(0, field.selectionStart), imageMarker(n)) : '';
        if (insert) typeAtCaret(insert);
      } catch (error) {
        toast.error(msg().agent.composer.imageNotAttached, { description: String(error) });
      }
    };
    const onDraft = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail?.terminalId !== terminalId) return;
      // An image of the conversation quoted: attached as a pasted one is,
      // its `[Image #N]` in a quote line at the caret.
      if (typeof detail.quoteImage === 'string') {
        void quoteImage(detail.quoteImage);
        return;
      }
      if (typeof detail.text !== 'string') return;
      // A mention from the workspace's file tree: typed at the caret.
      if (detail.insert) return typeAtCaret(detail.text);
      // A passage of the conversation quoted ("Reply"): in full, at the caret.
      if (detail.quote) {
        const field = focusAtCaret();
        const insert = field ? quoteInsertion(field.value.slice(0, field.selectionStart), detail.text) : '';
        if (insert) typeAtCaret(insert);
        return;
      }
      setDraft({ text: takeTaggedRef.current(detail.text), attachments: [] });
      fieldRef.current?.focus();
    };
    window.addEventListener(AGENT_VIEW_DRAFT_EVENT, onDraft);
    return () => window.removeEventListener(AGENT_VIEW_DRAFT_EVENT, onDraft);
  }, [terminalId, setDraft, typeAtCaret, focusAtCaret]);

  // Files dropped on the view (`pasteDroppedPaths` sends them to the prompt
  // of the terminal; in the agent view, that is this field).
  useEffect(() => {
    const onAttach = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail?.terminalId === terminalId) addPaths(detail.paths ?? []);
    };
    window.addEventListener(AGENT_PROMPT_EVENTS.attach, onAttach);
    return () => window.removeEventListener(AGENT_PROMPT_EVENTS.attach, onAttach);
  }, [terminalId, addPaths]);

  // Dictation writing: show where it writes (`revealCaret`) after the field has grown.
  const followCaret = useRef(false);
  // Off once you scroll the field yourself while dictating; back on when you
  // scroll back down to its end, or with the next dictation.
  const dictationFollow = useRef(true);
  // The field grows with its text, up to a third of the window.
  useLayoutEffect(() => {
    const field = fieldRef.current;
    if (!field) return;
    const view = field.closest('.agent-view');
    // The conversation keeps its place while the field is measured (`growField`).
    growField(field, view, 12, 0.4, view?.querySelector('[data-av-scroller]') ?? null);
    // Dictating into a field at its full height: the words being written stay in sight.
    if (followCaret.current) {
      followCaret.current = false;
      if (dictationFollow.current) revealCaret(field);
    }
  }, [draft.text]);

  const stop = useCallback(() => (onStop ? onStop() : void interruptPaneAgent(terminalId)), [terminalId, onStop]);

  const send = async (override?: string, now = false) => {
    if (sending || locked) return;
    // Sent while dictating (or while the dictation is still being written
    // out or tidied up): the microphone stops, and the prompt goes once the
    // text is final — tidied by Claude when that is on, its passages
    // dictated as ever.
    if (override === undefined && (dictation.current || transcribingNow.current || tidyingNow.current !== null)) {
      setSendAfter({ now });
      dictation.current?.stop();
      return;
    }
    const value = override !== undefined ? { ...draft, text: override } : draft;
    if (!value.text.trim() && value.attachments.length === 0) return;
    // `/btw <question>`: a side chat, apart from this conversation.
    const btw = value.attachments.length === 0 ? /^\/btw\s+([\s\S]+)$/.exec(value.text.trim()) : null;
    if (btw && onSideChat) {
      setDraft({ text: '', attachments: [] });
      onSideChat(btw[1].trim());
      return;
    }
    // `/mcp`, `/model`, `/login`, `/export`, `/vim`…: the view's own panel
    // or action, or Claude Code's terminal — not sent.
    const routed = value.attachments.length === 0 ? route(value.text) : null;
    if (routed) {
      setDraft({ text: '', attachments: [] });
      if (routed.kind === 'panel') onPanel(routed.panel, routed.arg);
      else onCommand(routed);
      return;
    }
    // `!ls`: a shell command (Claude Code's bash mode), run here, its
    // output put in the conversation — not a prompt.
    if (!onSend && value.attachments.length === 0 && isShellLine(value.text)) {
      const line = value.text.trim();
      setSending(true);
      try {
        const run = runPaneShell(terminalId, line.slice(1));
        remember(terminalId, { text: line, attachments: [] });
        recall.current = -1;
        setDraft({ text: '', attachments: [] });
        await run;
      } finally {
        setSending(false);
        fieldRef.current?.focus();
      }
      return;
    }
    setSending(true);
    try {
      // Pasted images stay where their marker is (`[Image #1]`), as in
      // Claude Code's terminal; dropped or picked ones go after the text.
      // Dictated passages between tags, for the agent (Settings > Agents > Voice).
      const passages =
        override === undefined && tagDictatedOn && !onSend ? dictatedRef.current.flatMap((r) => placeOf(r, value.text) ?? []) : [];
      const text = tagDictated(value.text, passages).trim();
      const placed: Record<number, string> = {};
      for (const a of placedImages(value.text, value.attachments)) if (a.n !== undefined) placed[a.n] = a.path;
      const ok = onSend
        ? await onSend(withPaths(text, placed, value.attachments.filter((a) => a.n === undefined).map((a) => a.path)))
        : await sendPanePrompt(
            terminalId,
            {
              text,
              images: value.attachments.filter((a) => a.image && a.n === undefined).map((a) => a.path),
              files: value.attachments.filter((a) => !a.image).map((a) => a.path),
              placed,
            },
            { now },
          );
      if (!ok) return;
      // Recalled with ↑ later, with its images and files: a pasted image's
      // marker comes back with its image.
      remember(terminalId, { text, attachments: value.attachments });
      recall.current = -1;
      setDraft({ text: '', attachments: [] });
    } finally {
      setSending(false);
      fieldRef.current?.focus();
    }
  };

  // Slash commands: `/` at the start, no space yet.
  const slash = /^\/[^\s]*$/.test(draft.text) ? draft.text.slice(1).toLowerCase() : null;
  const matches = useMemo(() => (slash === null ? [] : matchCommands(slash, commands)), [slash, commands]);
  // The picked line belongs to the list it was picked in: a new list (a
  // letter typed, the commands reloaded) starts again at its first line, in
  // the same render — a reset in an effect came one render late, and an
  // Enter typed quickly took the old line.
  const [picked, setPicked] = useState<{ list: readonly SlashItem[]; index: number }>({ list: [], index: 0 });
  const pick = picked.list === matches && picked.index < matches.length ? picked.index : 0;
  const setPick = (next: number | ((i: number) => number)) =>
    setPicked({ list: matches, index: typeof next === 'function' ? next(pick) : next });
  // The picked command stays in sight as ↑ / ↓ walk the list.
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${pick}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [pick]);
  /** A command taken from the list: a panel of the view opens, any other goes in the field. */
  const choose = (item: SlashItem, viaTab = false) => {
    if (item.panel) {
      setDraft((d) => ({ ...d, text: '' }));
      onPanel(item.panel);
      return;
    }
    // The view's actions and the terminal's screens: done at once — Tab on
    // one that takes words after it (`/plan`, `/add-dir`) puts it in the field.
    const routed = item.run && !(viaTab && item.argumentHint) ? route(`/${item.name}`) : null;
    if (routed && routed.kind !== 'panel') {
      setDraft((d) => ({ ...d, text: '' }));
      onCommand(routed);
      return;
    }
    const text = `/${item.name} `;
    editField(text, text.length);
  };

  const pending = draft.text.trim() !== '' || draft.attachments.length > 0;

  // `@`: files and folders (Claude Code's own search), and sub-agents.
  const [mention, setMention] = useState<{ start: number; query: string } | null>(null);
  const [mentionList, setMentionList] = useState<MentionItem[]>([]);
  const [mpick, setMpick] = useState(0);
  const mentionListRef = useRef<HTMLDivElement>(null);
  const trackMention = (field: HTMLTextAreaElement) => {
    const next = field.selectionStart === field.selectionEnd ? mentionAt(field.value, field.selectionStart) : null;
    setMention((prev) => (prev?.start === next?.start && prev?.query === next?.query ? prev : next));
  };
  useEffect(() => {
    if (!mention) {
      setMentionList([]);
      return;
    }
    let alive = true;
    const query = mention.query;
    const timer = window.setTimeout(() => {
      void fileSuggestions(filesFrom, query).then((files) => {
        if (!alive) return;
        setMentionList(mentionItems(query, files.slice(0, 60), agents));
        setMpick(0);
      });
    }, 120);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [mention, filesFrom, agents]);
  useEffect(() => {
    mentionListRef.current?.querySelector<HTMLElement>(`[data-index="${mpick}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [mpick]);
  const chooseMention = (item: MentionItem) => {
    const field = fieldRef.current;
    if (!field || !mention) return;
    const { text, caret } = applyMention(field.value, field.selectionStart, mention.start, item);
    editField(text, caret);
    requestAnimationFrame(() => {
      field.focus();
      field.setSelectionRange(caret, caret);
      trackMention(field);
    });
  };
  const mentionOpen = mention !== null && mentionList.length > 0;

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // The way the arrow keys go, for the caret's snap out of a marker: a word
    // jump (Ctrl / ⌥ + arrow) that lands inside one goes on to its far edge,
    // instead of being put back where it started.
    snapToward.current = e.key === 'ArrowLeft' ? 'start' : e.key === 'ArrowRight' ? 'end' : undefined;
    // Tab on an empty field takes Claude Code's suggested prompt.
    if (e.key === 'Tab' && !e.shiftKey && suggestion && !draft.text && draft.attachments.length === 0 && !working) {
      e.preventDefault();
      editField(suggestion, suggestion.length);
      return;
    }
    // A pasted image's marker is one piece, as in the Ctrl+G prompt: erased
    // whole, stepped over by the arrows.
    if (spans.length > 0 && !e.ctrlKey && !e.altKey && !e.metaKey) {
      const field = e.currentTarget;
      const from = field.selectionStart;
      const to = field.selectionEnd;
      if (e.key === 'Backspace' || e.key === 'Delete') {
        const erased = eraseMarker(draft.text, spans, from, to, e.key);
        if (erased) {
          e.preventDefault();
          recall.current = -1;
          editField(erased.text, erased.caret);
          return;
        }
      }
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.shiftKey && from === to) {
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
    if (mentionOpen) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setMpick((i) => (i + (e.key === 'ArrowDown' ? 1 : mentionList.length - 1)) % mentionList.length);
        return;
      }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey)) {
        e.preventDefault();
        chooseMention(mentionList[mpick]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setMention(null);
        return;
      }
    }
    if (e.nativeEvent.isComposing) return;
    if (matches.length > 0) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setPick((i) => (i + (e.key === 'ArrowDown' ? 1 : matches.length - 1)) % matches.length);
        return;
      }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey && (`/${matches[pick].name}` !== draft.text || matches[pick].panel || matches[pick].run))) {
        e.preventDefault();
        choose(matches[pick], e.key === 'Tab');
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setDraft((d) => ({ ...d, text: '' }));
        return;
      }
    }
    // Ctrl / ⌘ + Enter: send now — while the agent works, it makes room for
    // the prompt at once instead of queueing it (Claude Code's send-now key).
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      void send(undefined, working);
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      void send();
      return;
    }
    // ↑ on an empty field with prompts waiting: take them back to edit
    // (Claude Code's own ↑ on its queue).
    if (e.key === 'ArrowUp' && queued > 0 && draft.text === '' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      void onTakeBackQueue().then((text) => {
        if (text) setDraft((d) => ({ ...d, text: takeTagged(text) }));
      });
      return;
    }
    if (e.key === 'Escape' && working) {
      // As in Claude Code's own input: Esc stops the agent.
      e.preventDefault();
      stop();
      return;
    }
    // ↑ / ↓ on an empty field (or one recalled from the history) walk the
    // prompts already sent to this agent.
    const list = sentHistory.get(terminalId) ?? [];
    const field = e.currentTarget;
    const atStart = field.selectionStart === 0 && field.selectionEnd === 0;
    const recalled = recall.current >= 0 && draft.text === untagDictated(list[list.length - 1 - recall.current].text).text;
    // A prompt from the history, its images and files back with its text.
    const recallEntry = (entry: AgentDraft | undefined, caret: 'start' | 'end') => {
      const next = entry ? takeTagged(entry.text) : '';
      editField(next, caret === 'start' ? 0 : next.length);
      setDraft((d) => ({ ...d, attachments: entry ? entry.attachments : [] }));
    };
    const empty = draft.text === '' && draft.attachments.length === 0;
    if (e.key === 'ArrowUp' && list.length > 0 && (empty || (recalled && atStart))) {
      e.preventDefault();
      recall.current = Math.min(list.length - 1, recall.current + 1);
      recallEntry(list[list.length - 1 - recall.current], 'start');
      return;
    }
    if (e.key === 'ArrowDown' && recalled && field.selectionStart === draft.text.length) {
      e.preventDefault();
      recall.current -= 1;
      recallEntry(recall.current >= 0 ? list[list.length - 1 - recall.current] : undefined, 'end');
    }
  };

  // Pasted images' markers in the text, drawn as pills under the field.
  const spans = useMemo(() => markerSpans(draft.text, draft.attachments), [draft.text, draft.attachments]);
  const backdropRef = useRef<HTMLDivElement>(null);
  const openViewer = useLightbox((st) => st.open);
  const [hovered, setHovered] = useState<{ n: number; rect: DOMRect } | null>(null);
  /** The pill under the pointer (the field lies over it, so it is found by its place). */
  const markerAt = (x: number, y: number): { n: number; rect: DOMRect } | null => {
    for (const el of backdropRef.current?.querySelectorAll<HTMLElement>('[data-marker]') ?? []) {
      for (const r of el.getClientRects()) {
        if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return { n: Number(el.dataset.marker), rect: r };
      }
    }
    return null;
  };
  /** True while CortX itself edits the field: its onChange is then not yours. */
  const ownEdit = useRef(false);
  /**
   * Write `next` in the field as an edit the browser records (`fieldEdit.ts`),
   * so Ctrl+Z / Ctrl+Y take it back and redo it like typing; the caret at
   * `caret` after. Falls back to setting the text when the command is refused.
   */
  const editField = (next: string, caret?: number) => {
    const field = fieldRef.current;
    if (!field) return;
    const { start, end, insert } = textEdit(field.value, next);
    if (start === end && !insert) {
      if (caret !== undefined) field.setSelectionRange(caret, caret);
      return;
    }
    if (document.activeElement !== field) field.focus();
    field.setSelectionRange(start, end);
    // Set before the edit: React may render it while the command runs (the
    // input event is flushed at once), and a caret left waiting after it
    // would pull your next keystroke's caret back here.
    pendingCaret.current = caret ?? null;
    ownEdit.current = true;
    const done = insert ? document.execCommand('insertText', false, insert) : document.execCommand('delete', false);
    ownEdit.current = false;
    if (!done) {
      pendingCaret.current = caret ?? start + insert.length;
      setDraft((d) => ({ ...d, text: next }));
      return;
    }
    // At once: the browser leaves the caret after what it replaced — in the
    // middle, when live dictation revises a word — and waiting for React's
    // next render to move it showed as the caret lagging behind.
    if (caret !== undefined) field.setSelectionRange(caret, caret);
  };
  useLayoutEffect(() => {
    const caret = pendingCaret.current;
    const field = fieldRef.current;
    if (caret === null || !field) return;
    pendingCaret.current = null;
    field.setSelectionRange(caret, caret);
  }, [draft.text]);

  // Images pasted: saved, then `[Image #N]` where the caret is, as Claude
  // Code's terminal does (the image goes there in the message). False when
  // the clipboard holds none (the text pastes as usual then).
  const pasteImages = (data: DataTransfer, field: HTMLTextAreaElement) => {
    const images = [...data.items].filter((i) => i.kind === 'file' && i.type.startsWith('image/'));
    if (images.length === 0) return false;
    const blobs = images.map((i) => i.getAsFile()).filter((b): b is File => !!b);
    const from = field.selectionStart;
    const to = field.selectionEnd;
    void (async () => {
      try {
        const saved: AgentAttachment[] = [];
        for (const blob of blobs) saved.push(await saveClipboardImage(blob));
        if (saved.length === 0) return;
        setDraft((d) => {
          let n = nextImageNumber(d.attachments);
          const added = saved.map((a) => ({ ...a, image: true, n: n++ }));
          const markers = added.map((a) => imageMarker(a.n)).join(' ');
          const before = d.text.slice(0, Math.min(from, d.text.length));
          const after = d.text.slice(Math.min(to, d.text.length));
          const head = `${before}${before && !/\s$/.test(before) ? ' ' : ''}${markers}${!/^\s/.test(after) ? ' ' : ''}`;
          pendingCaret.current = head.length;
          return { text: head + after, attachments: [...d.attachments, ...added] };
        });
      } catch (error) {
        toast.error(msg().agent.composer.imageNotAttached, { description: String(error) });
      }
    })();
    return true;
  };
  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (pasteImages(e.clipboardData, e.currentTarget)) e.preventDefault();
  };
  useEffect(() => {
    pasteImagesRef.current = pasteImages;
  });

  const pickFiles = async () => {
    try {
      const picked = await openDialog({ multiple: true, directory: false, defaultPath: cwd });
      if (!picked) return;
      addPaths(Array.isArray(picked) ? picked : [picked]);
    } catch (error) {
      toast.error(msg().agent.composer.pickerFailed, { description: String(error) });
    }
  };

  const removeAttachment = (target: AgentAttachment) =>
    setDraft((d) => ({
      text:
        target.n !== undefined
          ? d.text
              .split(` ${imageMarker(target.n)}`)
              .join('')
              .split(imageMarker(target.n))
              .join('')
          : d.text,
      attachments: d.attachments.filter((a) => a !== target && a.path !== target.path),
    }));
  // Placed images are pills in the text; the chips are for files and dropped images.
  const chips = visibleAttachments(draft.text, draft.attachments).filter((a) => !(a.image && a.n !== undefined));

  const autocorrect = useAppStore((s) => s.settings?.terminal?.agentAutocorrect === true);
  // Experimental dictation (Settings > Agents > Voice, `lib/voice.ts`): a
  // microphone beside the paperclip. What is heard is written in the text
  // itself (`dictationText.ts`): at the caret where it started, or after the
  // text when the field had no caret; the phrase being heard shows there and
  // keeps changing, each finished phrase stays. Type, erase or move the caret
  // while it listens, and it goes on from there: what was written is yours,
  // only what you say next is added, at the caret.
  const voiceMode = useAppStore((s) => s.settings?.terminal?.voiceInput ?? 'off');
  const voiceLang = useAppStore((s) => s.settings?.terminal?.voiceLanguage) || DEFAULT_VOICE_LANGUAGE;
  const voicePreview = useAppStore((s) => s.settings?.terminal?.voicePreview ?? 'web');
  const localVoice = voiceMode === 'realtime' || voiceMode === 'offline';
  const dictation = useRef<Dictation | null>(null);
  interface Spoken {
    /** The part of the text the dictation writes. */
    region: DictationRegion;
    /** Finished phrases since it (re)started there. */
    done: string;
    /** Where it left the caret: a caret elsewhere is yours. */
    caret: number;
    /** The phrase being heard, as last received. */
    heard: string;
    /** Its words written before you took over: not written again. */
    stale: string;
  }
  const spoken = useRef<Spoken>({ region: { start: 0, length: 0 }, done: '', caret: 0, heard: '', stale: '' });
  /** You edited or moved the caret while it listens: go on from your caret, with nothing of before. */
  const rebaseDictation = (caret: number) => {
    const cur = spoken.current;
    // What was said there stays a dictated passage (tagged when sent).
    const field = fieldRef.current;
    const said = joinSpoken(cur.done, cur.heard);
    if (field && said) {
      const end = cur.caret;
      const start = end - said.length;
      if (start >= 0 && field.value.slice(start, end) === said) keepDictated(field.value, [{ start, end }]);
    }
    // The local modes keep track of the words themselves (`mark`).
    const marks = !!dictation.current?.mark;
    spoken.current = { region: { start: caret, length: 0 }, done: '', caret, heard: marks ? '' : cur.heard, stale: marks ? '' : cur.heard };
    // What was said so far stays where it is, as it was shown; what comes
    // next starts here.
    dictation.current?.mark?.();
    setPreviewRange(null);
  };
  // Offline dictation: the preview it shows while you speak (dimmed), until
  // the model's text is in its place.
  const [previewRange, setPreviewRange] = useState<{ start: number; end: number } | null>(null);
  const [listening, setListening] = useState(false);
  // Local modes: listening is over, the model is writing it out.
  const [transcribing, setTranscribing] = useState(false);
  // Claude tidying the dictation up (Settings > Agents > Voice), the text dimmed meanwhile.
  const [tidying, setTidying] = useState<number | null>(null);
  // The same two, read at once by `send` (a click can come between the
  // dictation's end and the render that shows it is being finished).
  const transcribingNow = useRef(false);
  const tidyingNow = useRef<number | null>(null);
  // "Send as is": the passage being tidied (or about to be) goes untouched.
  const skipTidy = useRef(false);
  const skippedTidies = useRef(new Set<number>());
  const cleanupOn = useAppStore((s) => s.settings?.terminal?.voiceCleanup === true);
  // Local modes: how loud the microphone is, for the button's ring.
  const [micLevel, setMicLevel] = useState(0);
  useEffect(() => {
    if (!listening || transcribing || !localVoice) return;
    let off: (() => void) | undefined;
    let alive = true;
    void listen<number>('voice-local-level', (e) => setMicLevel(Math.min(1, e.payload * 6))).then((u) => {
      if (alive) off = u;
      else u();
    });
    return () => {
      alive = false;
      off?.();
      setMicLevel(0);
    };
  }, [listening, transcribing, localVoice]);
  useEffect(
    () => () => {
      const d = dictation.current;
      if (d?.cancel) d.cancel();
      else d?.stop();
    },
    []
  );
  const movedWhileDictating = (field: HTMLTextAreaElement) => {
    if (dictation.current && field.selectionStart === field.selectionEnd && field.selectionStart !== spoken.current.caret) {
      rebaseDictation(field.selectionStart);
    }
  };
  /** Write what was said (`done`, final) and what is being heard (`heard`) in the dictation's region. */
  const writeSpoken = (done: string, heard = '') => {
    const field = fieldRef.current;
    if (!field) return;
    const body = joinSpoken(done, heard);
    const placed = placeSpoken(field.value, spoken.current.region, body);
    spoken.current.region = placed.region;
    spoken.current.caret = placed.caret;
    // Offline: the preview (what is being heard) dimmed, after what the model wrote.
    if (dictation.current?.preview && heard.trim()) {
      const from = placed.caret - body.length + (done.trim() ? done.trim().length + 1 : 0);
      setPreviewRange({ start: from, end: placed.caret });
    } else setPreviewRange(null);
    // An edit the browser records: Ctrl+Z takes dictated words back too.
    followCaret.current = true;
    editField(placed.text, placed.caret);
    // No new render when the text did not change: the caret shown all the same.
    if (fieldRef.current?.value === placed.text && dictationFollow.current) revealCaret(field, placed.caret);
    // And once more after the frame's layout: a webview may reset the
    // field's scroll while it grows (WebKit does), after the reveal above.
    const caretNow = placed.caret;
    requestAnimationFrame(() => {
      const f = fieldRef.current;
      if (f && dictationFollow.current) revealCaret(f, Math.min(caretNow, f.value.length));
    });
  };

  // Dictated passages and their versions (the live preview, the model's
  // text, Claude's), offered when the pointer is over one
  // (`DictationVersions`). Each keeps its place through the edits around it
  // (`shiftRange`): `base` is the text its place is counted in.
  interface Dictated {
    id: number;
    start: number;
    end: number;
    base: string;
    versions: DictatedVersion[];
  }
  const [dictated, setDictated] = useState<Dictated[]>([]);
  const dictatedSeq = useRef(0);
  const tagDictatedOn = useAppStore((s) => s.settings?.terminal?.voiceTagDictated !== false);
  const versionsOn = useAppStore((s) => s.settings?.terminal?.voiceVersions !== false);
  // For the tidy-up's answer, which comes back later.
  const dictatedRef = useRef(dictated);
  useEffect(() => {
    dictatedRef.current = dictated;
  }, [dictated]);
  useEffect(() => {
    setDictated((list) => {
      if (list.every((r) => r.base === draft.text)) return list;
      return list.flatMap((r) => {
        const at = placeOf(r, draft.text);
        return at ? [{ ...r, start: at.start, end: at.end, base: draft.text }] : [];
      });
    });
  }, [draft.text]);
  const offered = useMemo(
    () => (versionsOn ? dictated.filter((r) => r.base === draft.text && distinctVersions(r.versions).length > 1) : []),
    [dictated, draft.text, versionsOn],
  );
  /** Passages dictated in `text` as plain words: kept, to be tagged when it is sent. */
  const keepDictated = (text: string, ranges: readonly { start: number; end: number }[]) => {
    if (ranges.length === 0) return;
    const added = ranges.map((r) => ({
      id: ++dictatedSeq.current,
      ...r,
      base: text,
      versions: [{ kind: 'model' as const, label: msg().agent.composer.versions.dictated, text: text.slice(r.start, r.end) }],
    }));
    dictatedRef.current = [...dictatedRef.current, ...added];
    setDictated((list) => [...list, ...added]);
  };
  /** A prompt back in the composer (rewound, taken back from the queue, recalled): its tags off, its passages kept. */
  const takeTagged = (tagged: string) => {
    const { text, ranges } = untagDictated(tagged);
    keepDictated(text, ranges);
    return text;
  };
  useEffect(() => {
    takeTaggedRef.current = takeTagged;
  });
  /** Put `text` in place of the passage (an edit Ctrl+Z takes back). */
  const replaceDictated = (id: number, text: string) => {
    const field = fieldRef.current;
    const r = dictatedRef.current.find((x) => x.id === id);
    const at = field && r ? placeOf(r, field.value) : null;
    if (!field || !at) return false;
    const next = field.value.slice(0, at.start) + text + field.value.slice(at.end);
    editField(next, at.start + text.length);
    const moved = (list: Dictated[]) => list.map((x) => (x.id === id ? { ...x, start: at.start, end: at.start + text.length, base: next } : x));
    dictatedRef.current = moved(dictatedRef.current);
    setDictated(moved);
    return true;
  };

  // The pointer over a passage: its button, which stays while the pointer
  // goes over empty parts of the field or to the button; over other words,
  // or out of the composer, it goes after a moment.
  const [versionsAt, setVersionsAt] = useState<{ id: number; rect: DOMRect; field: DOMRect } | null>(null);
  const [versionsOpen, setVersionsOpenState] = useState(false);
  const versionsOpenRef = useRef(false);
  const setVersionsOpen = useCallback((open: boolean) => {
    versionsOpenRef.current = open;
    setVersionsOpenState(open);
  }, []);
  const versionsHide = useRef<number | undefined>(undefined);
  const keepVersions = () => window.clearTimeout(versionsHide.current);
  const hideVersions = (after: number) => {
    window.clearTimeout(versionsHide.current);
    versionsHide.current = window.setTimeout(() => {
      if (!versionsOpenRef.current) setVersionsAt(null);
    }, after);
  };
  useEffect(() => () => window.clearTimeout(versionsHide.current), []);
  /** What is under the pointer: a dictated passage (its last line), other words, or nothing. */
  const textAt = (x: number, y: number): { id: number; rect: DOMRect } | 'text' | null => {
    const backdrop = backdropRef.current;
    if (!backdrop) return null;
    const inside = (r: DOMRect) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    const els = [...backdrop.querySelectorAll<HTMLElement>('[data-dictated]')];
    for (const el of els) {
      if (![...el.getClientRects()].some(inside)) continue;
      const id = Number(el.dataset.dictated);
      const last = els.filter((e) => Number(e.dataset.dictated) === id).pop() ?? el;
      const rects = last.getClientRects();
      return { id, rect: rects[rects.length - 1] ?? el.getBoundingClientRect() };
    }
    const range = document.createRange();
    for (const node of backdrop.childNodes) {
      range.selectNodeContents(node);
      if ([...range.getClientRects()].some(inside)) return 'text';
    }
    return null;
  };
  const pointerOverText = (x: number, y: number) => {
    if (offered.length === 0 || dictation.current) return;
    const hit = textAt(x, y);
    const field = fieldRef.current;
    if (hit && hit !== 'text' && field && offered.some((r) => r.id === hit.id)) {
      keepVersions();
      if (versionsAt?.id !== hit.id) setVersionsOpen(false);
      setVersionsAt({ ...hit, field: field.getBoundingClientRect() });
    } else if (hit === 'text' && versionsAt && !versionsOpen) hideVersions(250);
  };
  const shownVersions = versionsAt && offered.find((r) => r.id === versionsAt.id);

  const toggleDictation = async () => {
    if (dictation.current) {
      dictation.current.stop();
      return;
    }
    const field = fieldRef.current;
    const hadCaret = !!field && document.activeElement === field;
    const start = hadCaret && field ? field.selectionStart : draft.text.length;
    const end = hadCaret && field ? field.selectionEnd : start;
    // A selection is replaced by what is said; no caret: after the text.
    spoken.current = { region: { start, length: Math.max(0, end - start) }, done: '', caret: start, heard: '', stale: '' };
    field?.focus();
    if (!hadCaret && field) field.setSelectionRange(start, start);
    // Said inside a dictated passage: it is not that passage any more.
    if (field) setDictated((list) => list.filter((r) => !((placeOf(r, field.value)?.start ?? start) < start && start < (placeOf(r, field.value)?.end ?? 0))));
    setVersionsAt(null);
    setVersionsOpen(false);
    dictationFollow.current = true;
    skipTidy.current = false;
    const mode = voiceMode;
    let session: Dictation | null = null;
    try {
      const d = await startDictation(
        mode,
        voiceLang,
        {
          onPartial: (heard) => {
            spoken.current.heard = heard;
            writeSpoken(spoken.current.done, freshWords(heard, spoken.current.stale));
          },
          onFinal: (phrase) => {
            const words = freshWords(phrase, spoken.current.stale);
            spoken.current.heard = '';
            spoken.current.stale = '';
            spoken.current.done = joinSpoken(spoken.current.done, words);
            writeSpoken(spoken.current.done);
          },
          onTranscribing: () => {
            transcribingNow.current = true;
            setTranscribing(true);
          },
          onComplete: (text) => {
            // The whole of it, final: in place of what showed while you spoke.
            // Nothing out of it (it heard only silence): what showed stays.
            const whole = text ? freshWords(text, spoken.current.stale) : joinSpoken(spoken.current.done, freshWords(spoken.current.heard, spoken.current.stale));
            spoken.current.heard = '';
            spoken.current.done = whole;
            spoken.current.stale = '';
            writeSpoken(spoken.current.done);
          },
          onEnd: (error) => {
            dictation.current = null;
            setListening(false);
            transcribingNow.current = false;
            setTranscribing(false);
            // A phrase still being heard when it stopped: keep only what was finished.
            writeSpoken(spoken.current.done);
            setPreviewRange(null);
            if (error) toast.error(msg().agent.composer.dictationStopped, { description: error });
            const said = spoken.current.done.trim();
            const field = fieldRef.current;
            if (error || !said || !field) return;
            // The passage, with its versions so far.
            const at = { start: spoken.current.caret - said.length, end: spoken.current.caret };
            if (field.value.slice(at.start, at.end) !== said) return;
            const preview = session?.previewText?.().trim() ?? '';
            const versions: DictatedVersion[] = [];
            if (preview) versions.push({ kind: 'preview', label: voicePreview === 'local' ? msg().agent.composer.versions.previewLocal : msg().agent.composer.versions.previewWeb, text: preview });
            versions.push({
              kind: 'model',
              label: mode === 'offline' ? msg().agent.composer.versions.offline : mode === 'realtime' ? msg().agent.composer.versions.realtime : msg().agent.composer.versions.web,
              text: said,
            });
            const id = ++dictatedSeq.current;
            const passage = { id, ...at, base: field.value, versions };
            // At once too: a prompt sent as the dictation ends has it tagged.
            dictatedRef.current = [...dictatedRef.current, passage];
            setDictated((list) => [...list, passage]);
            if (!cleanupOn) return;
            // Sent "as is": no tidy-up for this one.
            if (skipTidy.current) {
              skipTidy.current = false;
              return;
            }
            // Claude tidies it up; the passage stays dimmed until it is back.
            tidyingNow.current = id;
            setTidying(id);
            invoke<string>('voice_cleanup', { text: said, cwd: cwd ?? null, project: null, preview: preview || null })
              .then((answer) => {
                const clean = answer.trim();
                // Sent as it was meanwhile: Claude's version comes too late.
                if (!clean || skippedTidies.current.has(id)) return;
                setDictated((list) => list.map((r) => (r.id === id ? { ...r, versions: [...r.versions, { kind: 'tidied', label: msg().agent.composer.versions.tidied, text: clean }] } : r)));
                // Only over the dictated text as it was: edited meanwhile, it
                // stays yours (Claude's version is in the list).
                const now = fieldRef.current;
                const r = dictatedRef.current.find((x) => x.id === id);
                if (r) dictatedRef.current = dictatedRef.current.map((x) => (x.id === id ? { ...x, versions: [...x.versions, { kind: 'tidied', label: msg().agent.composer.versions.tidied, text: clean }] } : x));
                const place = now && r ? placeOf(r, now.value) : null;
                if (now && place && now.value.slice(place.start, place.end) === said) replaceDictated(id, clean);
              })
              .catch((e) => toast.error(msg().agent.composer.tidyFailed, { description: String(e) }))
              .finally(() => {
                if (tidyingNow.current === id) tidyingNow.current = null;
                setTidying((t) => (t === id ? null : t));
              });
          },
        },
        { preview: voicePreview },
      );
      session = d;
      // macOS dictation shows its own panel and types into the field.
      if (d.typesItself) return;
      dictation.current = d;
      setListening(true);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      toast.error(msg().agent.composer.dictationFailed, {
        description: message,
        duration: 12_000,
      });
    }
  };
  // A prompt sent while dictating: it goes once the dictation is final.
  const [sendAfter, setSendAfter] = useState<{ now: boolean } | null>(null);
  /** "Send as is": not waiting for Claude's tidy-up (the one under way, or the one to come). */
  const sendAsIs = () => {
    const id = tidyingNow.current;
    if (id !== null) {
      skippedTidies.current.add(id);
      tidyingNow.current = null;
      setTidying(null);
    } else skipTidy.current = true;
  };
  const sendRef = useRef(send);
  useEffect(() => {
    sendRef.current = send;
  });
  useEffect(() => {
    if (!sendAfter || listening || transcribing || tidying !== null) return;
    setSendAfter(null);
    void sendRef.current(undefined, sendAfter.now);
  }, [sendAfter, listening, transcribing, tidying]);
  const tidyingRange = tidying !== null ? dictated.find((r) => r.id === tidying && r.base === draft.text) : undefined;
  const dimmed = tidyingRange ? { start: tidyingRange.start, end: tidyingRange.end } : previewRange && previewRange.end > previewRange.start ? previewRange : null;
  const dictatedMarks: DictatedMarks | undefined = offered.length > 0 ? { ranges: offered, hot: shownVersions ? shownVersions.id : null } : undefined;
  const quoted = useMemo(() => quoteRanges(draft.text), [draft.text]);
  const backdropOn = spans.length > 0 || !!dimmed || !!dictatedMarks || quoted.length > 0;
  // The text drawn under the field (the field is then transparent) is
  // scrolled with it — and not only when the field scrolls: drawn anew (a
  // dictated passage tagged, a preview dimmed, a passage being tidied), it
  // started at the top, the field's place left below, and showed the first
  // lines until the field moved again — when dictating at its end, never.
  useLayoutEffect(() => {
    const field = fieldRef.current;
    const backdrop = backdropRef.current;
    if (field && backdrop && backdrop.scrollTop !== field.scrollTop) backdrop.scrollTop = field.scrollTop;
  });
  const shellMode = !onSend && draft.attachments.length === 0 && isShellLine(draft.text);
  const canSend = !sending && !locked && pending;
  const showStop = working && !pending;

  return (
    <div
      className={cn(
        'av-composer rounded-lg border bg-card shadow-sm transition-colors',
        locked
          ? 'border-border/60 opacity-70'
          : shellMode
            ? 'border-primary/70 focus-within:border-primary'
            : 'border-border-strong focus-within:border-accent-text/50',
      )}
      // Out of the composer: a dictation's versions button goes, after a moment
      // (time to reach it, or to come back).
      onMouseLeave={() => versionsAt && hideVersions(700)}
      onMouseEnter={() => versionsAt && keepVersions()}
      onMouseDown={(e) => {
        // A click on the frame (not the field or a button) puts the caret in the field.
        const target = e.target as HTMLElement;
        if (target !== fieldRef.current && !target.closest('button')) {
          e.preventDefault();
          fieldRef.current?.focus();
        }
      }}
    >
      {chips.length > 0 && (
        <div className="flex flex-wrap gap-1.5 px-3 pt-2.5">
          {chips.map((a) =>
            a.image ? (
              <ImageChip
                key={a.path}
                path={a.path}
                label={a.n !== undefined ? imageMarker(a.n).slice(1, -1) : a.name}
                onRemove={() => removeAttachment(a)}
              />
            ) : (
              <span
                key={a.path}
                title={a.path}
                className="inline-flex max-w-[16rem] items-center gap-1 rounded-md border border-border bg-muted/60 py-0.5 pr-0.5 pl-1.5 text-xs text-muted-foreground"
              >
                {a.image ? <ImageIcon className="size-3 shrink-0" /> : <FileText className="size-3 shrink-0" />}
                <span className="truncate">{a.name}</span>
                <button
                  type="button"
                  aria-label={c.remove(a.name)}
                  onClick={() => removeAttachment(a)}
                  className="grid size-4 place-items-center rounded-[3px] hover:bg-accent hover:text-foreground"
                >
                  <X className="size-3" />
                </button>
              </span>
            ),
          )}
        </div>
      )}
      {mentionOpen && (
        <div
          ref={mentionListRef}
          role="listbox"
          aria-label={c.mentions}
          className="mx-2 mt-2 max-h-72 overflow-y-auto rounded-md border border-border bg-popover p-1 shadow-pop [scrollbar-width:thin]"
        >
          {mentionList.map((it, i) => (
            <button
              key={`${it.kind}:${it.value}`}
              type="button"
              role="option"
              aria-selected={i === mpick}
              data-index={i}
              onMouseDown={(e) => e.preventDefault()}
              // Only a pointer that moves picks: a list drawn under a resting one did not mean it.
              onMouseMove={() => i !== mpick && setMpick(i)}
              onClick={() => chooseMention(it)}
              className={cn(
                'flex w-full items-center gap-2 rounded-sm px-3 py-1.5 text-left text-xs',
                i === mpick ? 'bg-accent text-foreground' : 'text-muted-foreground',
              )}
            >
              {it.kind === 'folder' ? (
                <Folder className="size-3.5 shrink-0 text-accent-text" />
              ) : it.kind === 'agent' ? (
                <Bot className="size-3.5 shrink-0 text-accent-text" />
              ) : (
                <FileText className="size-3.5 shrink-0" />
              )}
              <span className="min-w-0 truncate font-mono text-foreground" title={it.label}>
                {it.label}
              </span>
              {it.detail && <span className="min-w-0 flex-1 truncate">{it.detail}</span>}
            </button>
          ))}
        </div>
      )}
      {matches.length > 0 && (
        <div
          ref={listRef}
          role="listbox"
          aria-label={c.slashCommands}
          className="mx-2 mt-2 max-h-72 overflow-y-auto rounded-md border border-border bg-popover p-1 shadow-pop [scrollbar-width:thin]"
        >
          {matches.map((c, i) => (
            <button
              key={c.name}
              type="button"
              role="option"
              aria-selected={i === pick}
              data-index={i}
              onMouseDown={(e) => e.preventDefault()}
              // Only a pointer that moves picks: a list drawn under a resting one did not mean it.
              onMouseMove={() => i !== pick && setPick(i)}
              onClick={() => choose(c)}
              className={cn(
                'flex w-full items-baseline gap-3 rounded-sm px-3 py-1.5 text-left text-xs',
                i === pick ? 'bg-accent text-foreground' : 'text-muted-foreground',
              )}
            >
              <span className="shrink-0 font-mono text-foreground">/{c.name}</span>
              {c.argumentHint && <span className="shrink-0 font-mono text-faint">{c.argumentHint}</span>}
              <span className="min-w-0 flex-1 truncate" title={c.description}>
                {c.description}
              </span>
              {(c.panel || c.run) && (
                <span className="shrink-0 rounded-sm bg-accent-text/10 px-1.5 text-[10px] text-accent-text">
                  {c.panel ? c.panel : c.run === 'terminal' ? t.agentPanels.panels.help.terminal : t.agentPanels.panels.help.action}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
      {shellMode && (
        <div className="flex items-center gap-1.5 px-4 pt-2 text-[11px] text-muted-foreground">
          <span className="rounded-sm bg-primary/15 px-1.5 font-mono font-semibold text-primary">!</span>
          <span className="truncate">
            {c.shell.before}
            <span className="font-mono">{(cwd ?? '').split(/[\\/]/).filter(Boolean).pop() ?? c.shell.theProject}</span>
            {c.shell.after}
          </span>
        </div>
      )}
      <div className="relative">
        {backdropOn && (
          <div
            ref={backdropRef}
            aria-hidden="true"
            className={cn(
              'pointer-events-none absolute inset-0 overflow-hidden px-4 pb-1 text-sm leading-6 break-words whitespace-pre-wrap text-foreground [scrollbar-gutter:stable] [scrollbar-width:thin]',
              shellMode ? 'pt-1 font-mono' : 'pt-3',
            )}
          >
            {textWithPills(draft.text, spans, dimmed, dictatedMarks, quoted)}
          </div>
        )}
        <textarea
          ref={fieldRef}
          // Scrolled by hand while dictating: the field stops following the words.
          onWheel={() => {
            if (dictation.current) dictationFollow.current = false;
          }}
          value={draft.text}
          rows={1}
          disabled={locked}
          placeholder={
            locked
              ? c.placeholder.locked(agentName)
              : working
                ? (placeholder ?? c.placeholder.working(agentName))
                : suggestion
                  ? `${suggestion}   ⇥ Tab`
                  : (placeholder ?? c.placeholder.reply(agentName))
          }
          title={!working && !locked && suggestion && !draft.text ? c.suggested(suggestion) : undefined}
          onChange={(e) => {
            // CortX's own edits (`editField`) are not yours: the recalled
            // prompt and the dictation keep going.
            if (!ownEdit.current) {
              recall.current = -1;
              // Edited while dictating: it goes on from here.
              if (dictation.current) rebaseDictation(e.target.selectionStart);
            }
            setDraft((d) => ({ ...d, text: e.target.value }));
            trackMention(e.target);
          }}
          onSelect={(e) => {
            const field = e.currentTarget;
            // A click inside a marker puts the caret at its edge.
            if (spans.length > 0 && field.selectionStart === field.selectionEnd) {
              const snapped = snapCaret(spans, field.selectionStart, snapToward.current);
              if (snapped !== field.selectionStart) field.setSelectionRange(snapped, snapped);
            }
            snapToward.current = undefined;
            trackMention(field);
          }}
          // The caret moved by you while dictating (a click, an arrow key —
          // not the dictation's own writes): the next words go there.
          onMouseUp={(e) => movedWhileDictating(e.currentTarget)}
          onKeyUp={(e) => {
            if (CARET_KEYS.has(e.key)) movedWhileDictating(e.currentTarget);
          }}
          onScroll={(e) => {
            const field = e.currentTarget;
            if (backdropRef.current) backdropRef.current.scrollTop = field.scrollTop;
            // Scrolled back down to the end while dictating: it follows the words again.
            if (dictation.current && !dictationFollow.current && field.scrollTop + field.clientHeight >= field.scrollHeight - 4) {
              dictationFollow.current = true;
            }
            // The button would stay where the passage was.
            if (versionsAt) {
              setVersionsAt(null);
              setVersionsOpen(false);
            }
          }}
          onMouseMove={(e) => {
            setHovered(spans.length > 0 ? markerAt(e.clientX, e.clientY) : null);
            pointerOverText(e.clientX, e.clientY);
          }}
          onMouseLeave={() => setHovered(null)}
          onMouseDown={(e) => {
            snapToward.current = undefined;
            const hit = spans.length > 0 ? markerAt(e.clientX, e.clientY) : null;
            const image = hit && draft.attachments.find((a) => a.image && a.n === hit.n);
            if (!image) return;
            // A click on the image opens it, as in the conversation.
            e.preventDefault();
            void imageFileUrl(image.path).then((src) => openViewer([{ src, alt: imageMarker(hit.n).slice(1, -1) }], 0));
          }}
          onBlur={(e) => {
            setMention(null);
            lastCaret.set(terminalId, e.currentTarget.selectionStart);
          }}
          onKeyDown={(e) => {
            // Typing: the versions button goes (it would sit over the words).
            if (versionsAt && !versionsOpen) setVersionsAt(null);
            onKeyDown(e);
          }}
          onPaste={onPaste}
          spellCheck={!shellMode}
          // Off unless asked: macOS's autocorrect replaced words on a space.
          autoCorrect={autocorrect ? 'on' : 'off'}
          className={cn(
            // Never a horizontal scrollbar: the text wraps, and a placeholder too
            // long for the field (a suggestion, a zoomed interface) is cut with
            // an ellipsis rather than pushing the field sideways.
            'relative block w-full resize-none overflow-x-hidden bg-transparent px-4 pb-1 text-sm leading-6 break-words whitespace-pre-wrap outline-none [scrollbar-width:thin] [scrollbar-gutter:stable] placeholder:overflow-hidden placeholder:text-ellipsis placeholder:whitespace-nowrap placeholder:text-faint disabled:cursor-not-allowed',
            shellMode ? 'pt-1 font-mono' : 'pt-3',
            // With an image in the text, the field keeps the caret and the
            // editing, transparent; the text is drawn under it, the markers
            // as pills (as the Ctrl+G prompt does).
            backdropOn ? 'text-transparent caret-foreground' : 'text-foreground',
            hovered && 'cursor-pointer',
          )}
        />
        {hovered && <MarkerPreview attachment={draft.attachments.find((a) => a.image && a.n === hovered.n)} rect={hovered.rect} />}
        {versionsAt && shownVersions && (
          <DictationVersions
            rect={versionsAt.rect}
            field={versionsAt.field}
            versions={distinctVersions(shownVersions.versions)}
            current={draft.text.slice(shownVersions.start, shownVersions.end)}
            open={versionsOpen}
            onOpen={(open) => {
              setVersionsOpen(open);
              if (!open) hideVersions(700);
            }}
            onChoose={(v) => {
              replaceDictated(shownVersions.id, v.text);
              setVersionsOpen(false);
              setVersionsAt(null);
            }}
            onPointer={(inside) => (inside ? keepVersions() : !versionsOpenRef.current && hideVersions(700))}
          />
        )}
      </div>
      <div className="flex items-center gap-2 px-2.5 pb-2.5">
        <button
          type="button"
          onClick={() => void pickFiles()}
          disabled={locked}
          className="grid size-7 place-items-center rounded-sm text-muted-foreground transition-colors hover:bg-surface-muted hover:text-foreground disabled:opacity-50"
          title={c.attachTitle}
          aria-label={c.attach}
        >
          <Paperclip className="size-4" />
        </button>
        {voiceMode !== 'off' && (
          <button
            type="button"
            // The field keeps its caret: what is said goes there.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => void toggleDictation()}
            disabled={locked || transcribing || tidying !== null}
            className={cn(
              'grid size-7 place-items-center rounded-sm transition-colors disabled:opacity-50',
              listening ? 'bg-st-blocked/15 text-st-blocked' : 'text-muted-foreground hover:bg-surface-muted hover:text-foreground'
            )}
            style={micLevel > 0 ? { boxShadow: `0 0 0 ${Math.round(1 + micLevel * 4)}px color-mix(in srgb, var(--st-blocked, #e5484d) 35%, transparent)` } : undefined}
            title={transcribing ? c.mic.writing : listening ? c.mic.stop : c.mic.startTitle}
            aria-label={listening ? c.mic.stop : c.mic.start}
            aria-pressed={listening}
          >
            <Mic className={cn('size-4', listening && 'animate-pulse')} />
          </button>
        )}
        <div className="flex min-w-0 flex-1 items-center gap-2 truncate text-xs text-faint">
          {sendAfter && cleanupOn && (transcribing || tidying !== null || listening) && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={sendAsIs}
              className="shrink-0 rounded-sm border border-border px-1.5 py-0.5 text-[11px] text-muted-foreground not-italic hover:bg-surface-muted hover:text-foreground"
              title={c.mic.sendAsIsTitle}
            >
              {c.mic.sendAsIs}
            </button>
          )}
          {transcribing ? (
            <span className="italic">{c.mic.transcribing(!!sendAfter)}</span>
          ) : tidying !== null ? (
            <span className="italic">{c.mic.tidying(!!sendAfter)}</span>
          ) : listening && sendAfter ? (
            <span className="italic">{c.mic.stoppingThenSend}</span>
          ) : listening ? (
            <span className="italic">{c.mic.listening}</span>
          ) : (
            status
          )}
        </div>
        {showStop ? (
          <button
            type="button"
            onClick={stop}
            // The Send button's colours, which stay opaque: `text-background`
            // was transparent over a wallpaper (a see-through window makes the
            // theme's background transparent), and the square vanished.
            className="grid size-7 place-items-center rounded-sm bg-primary text-primary-foreground transition-colors hover:bg-accent-hover"
            title={c.stopTitle}
            aria-label={c.stop}
          >
            <Square className="size-3 fill-current" />
          </button>
        ) : (
          <button
            type="button"
            disabled={!canSend}
            onClick={() => void send()}
            className={cn(
              'grid size-7 place-items-center rounded-sm transition-colors',
              canSend ? 'bg-primary text-primary-foreground hover:bg-accent-hover' : 'bg-muted text-faint',
            )}
            title={shellMode ? c.sendTitle.shell : working ? c.sendTitle.queued : c.sendTitle.send}
            aria-label={c.send}
          >
            <ArrowUp className="size-4" />
          </button>
        )}
      </div>
    </div>
  );
});
