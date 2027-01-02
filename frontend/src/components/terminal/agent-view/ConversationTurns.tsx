import { memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ComponentType, type ReactNode } from 'react';
import { motion } from 'motion/react';
import {
  Bot,
  Brain,
  Check,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Circle,
  CircleDot,
  ClipboardList,
  Copy,
  FileCheck,
  FileText,
  Globe,
  History,
  ImageIcon,
  ListChecks,
  Loader2,
  MessageCircleQuestion,
  MessageSquare,
  MessagesSquare,
  Pencil,
  Search,
  Send,
  Square,
  SquareTerminal,
  Volume2,
  Wrench,
  X,
} from 'lucide-react';
import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import { open as openExternal } from '@tauri-apps/plugin-shell';
import { MessageResponse } from '@/components/ai-elements/message';
import { Shimmer } from '@/components/ai-elements/shimmer';
import { cn } from '@/lib/utils';
import type { AgentMessage } from '@/types';
import {
  agentDirectoryOf,
  buildTurns,
  editStats,
  INTERRUPTED_NOTICE,
  messageTarget,
  messageText,
  recipientName,
  stepLabel,
  stepsSummary,
  type Block,
  type Step,
  type StepCategory,
  type Todo,
  type Turn,
} from './conversationModel';
import { diffLines, toolPreview } from './pendingTool';
import { ImageMarkerPill, MarkdownImage, PathImages, ThumbnailStrip, Thumbnails } from './AgentImages';
import { DictatedText } from './DictatedText';
import { untagDictated } from './dictationText';
import { sessionNotes } from './sessionNote';
import { SessionNotes } from './SessionNotes';
import { codeHighlighter } from './codeHighlighter';
import { AgentCwdContext, dataUrl, useLightbox, AgentPaneContext } from './agentImageStore';
import { readByEar } from '@/lib/readByEar';
import { speakAnswer, stopSpeaking, useSpeaking } from '@/lib/voice';
import { useAppStore } from '@/stores/appStore';
import { msg, useT } from '@/i18n';
import { resolveLinkPath } from './agentLinkHover';
import { FileLogo } from './FileLogo';
import { AGENT_REHYPE_PLUGINS, keepLocalUrl, localLinkTarget } from './localLinks';
import { fileIconFor } from './fileIcons';
import { openPageLink } from '@/lib/terminalLinks';
import { toast } from 'sonner';
import {
  AgentDirectoryContext,
  agentIdOf,
  McpAppsContext,
  RunningTasksContext,
  SubagentOpenerContext,
  TurnActionsContext,
  ViewCommandContext,
} from './turnActions';
import { unavailableCommand } from './slashCommands';
import { McpAppFrame } from './McpAppFrame';
import { BrowserGroup } from './BrowserGroup';
import type { McpApp } from './mcpApps';
import { useAgentGuiStore } from './agentGuiStore';
import { splitQuotes } from './quotes';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

const CATEGORY_ICON: Record<StepCategory, ComponentType<{ className?: string }>> = {
  read: FileText,
  edit: Pencil,
  command: SquareTerminal,
  search: Search,
  web: Globe,
  agent: Bot,
  message: Send,
  task: ListChecks,
  other: Wrench,
};

const OUTPUT_LIMIT = 6000;

/**
 * A link in the agent's markdown opens in the browser. Streamdown's own asks
 * first in a modal, then calls `window.open` — which, in a webview, opens
 * the page inside CortX. A link to a file (relative to the agent's folder,
 * or `file://`) opens the file, as the terminal does; Alt+click shows it in
 * its folder. Hovering either shows the link panel (`agentLinkHover.ts`).
 */
function MarkdownLink({ href: rawHref, children, className }: ComponentProps<'a'>) {
  const cwd = useContext(AgentCwdContext);
  const href = localLinkTarget(rawHref);
  const external = !!href && /^(https?:|mailto:)/i.test(href);
  const icons = useFileIcons();
  // A link to a file is a file chip with its logo; one around inline code leaves it to the code.
  const logoPath = icons && href && !external && plainText(children) !== null ? fileLinkPath(href) : null;
  const logo = useMemo(() => (logoPath && fileIconFor(logoPath, true) ? logoPath : null), [logoPath]);
  // Its text a name or a path (`AgentView.tsx:42`): written as the code chips are.
  const named = !!logo && /^\S+$/.test(plainText(children) ?? '');
  return (
    <a
      href={href}
      className={cn(
        'wrap-anywhere font-medium text-accent-text underline underline-offset-2',
        logo && 'av-file-chip',
        named && 'font-mono font-normal',
        className,
      )}
      onClick={(e) => {
        e.preventDefault();
        if (!href) return;
        if (external) openExternal(href).catch(() => {});
        else {
          const reveal = e.altKey;
          void resolveLinkPath(href, cwd || undefined).then((path) => {
            if (path) openPageLink({ kind: 'path', target: path }, reveal);
            else toast.error(msg().agent.turns.noSuchFile, { description: href });
          });
        }
      }}
    >
      {logo && <FileLogo text={logo} isPath className="size-[1.1em]" />}
      {children}
    </a>
  );
}

/** The path of a link to a file (`src/a.ts#L3`, `file:///…`), else null. */
function fileLinkPath(href: string): string | null {
  let path = href.replace(/[?#].*$/, '');
  if (/^file:/i.test(path)) path = path.replace(/^file:\/\/(localhost)?/i, '');
  else if (/^[a-z][\w+.-]*:/i.test(path) && !/^[a-z]:[\\/]/i.test(path)) return null;
  try {
    path = decodeURIComponent(path);
  } catch {
    // Keep it as written.
  }
  return path || null;
}

/** File logos beside names and paths (Settings > Agents > Agent view, on by default). */
function useFileIcons(): boolean {
  return useAppStore((s) => s.settings?.terminal?.agentViewFileIcons ?? true);
}

/** The text of a node that is only text, else null. */
function plainText(children: ReactNode): string | null {
  if (typeof children === 'string') return children;
  if (Array.isArray(children) && children.every((c) => typeof c === 'string')) return children.join('');
  return null;
}

/**
 * Inline code, as Streamdown draws it; one that names a file is a file chip,
 * its logo before the name (`.av-file-chip`). The name stays the code's own
 * text, so the link panel and clicks find it as before.
 */
function InlineCode({ children, className, style, ...props }: ComponentProps<'code'> & { node?: unknown }) {
  const icons = useFileIcons();
  // Streamdown's hast node is no attribute of the element.
  const rest = { ...props };
  delete rest.node;
  const text = plainText(children);
  // A file name, logo or not: the link panel looks it up (`fileLookup.ts`).
  const icon = useMemo(() => (text === null ? null : fileIconFor(text)), [text]);
  const chip = icons && icon;
  return (
    <code
      className={cn('rounded bg-muted px-1.5 py-0.5 font-mono text-sm', chip && 'av-file-chip', className)}
      style={style}
      data-streamdown="inline-code"
      data-av-file={icon ? '' : undefined}
      {...rest}
    >
      {chip && <FileLogo text={text!} className="size-[1.1em]" />}
      {children}
    </code>
  );
}

/** Images in the agent's markdown: thumbnails, local files read from disk. */
const MARKDOWN_COMPONENTS = { img: MarkdownImage, a: MarkdownLink, inlineCode: InlineCode } as const;
const MARKDOWN_PLUGINS = { code: codeHighlighter } as const;
const NO_LINK_SAFETY = { enabled: false } as const;

/** Something in this element scrolls inside a height cap (a long table, a long code block). */
function hasCappedOverflow(root: HTMLElement): boolean {
  return [...root.querySelectorAll<HTMLElement>('[style*="max-height"]')].some((el) => el.scrollHeight > el.clientHeight + 2);
}

/**
 * The agent's markdown, as the Claude desktop app renders it: code
 * highlighted, links to the browser. A long table or code block scrolls in a
 * capped box; "Show in full" lifts the cap for this answer.
 */
function Markdown({ text }: { text: string }) {
  const tr = useT().agent.turns;
  const ref = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [capped, setCapped] = useState(false);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const check = () => setCapped(hasCappedOverflow(root));
    const frame = requestAnimationFrame(check);
    const resize = new ResizeObserver(check);
    resize.observe(root);
    const mutations = new MutationObserver(check);
    mutations.observe(root, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      mutations.disconnect();
    };
  }, []);
  return (
    <div ref={ref}>
      <MessageResponse
        components={MARKDOWN_COMPONENTS}
        plugins={MARKDOWN_PLUGINS}
        rehypePlugins={AGENT_REHYPE_PLUGINS}
        urlTransform={keepLocalUrl}
        linkSafety={NO_LINK_SAFETY}
        tableMaxHeight={expanded ? 'none' : undefined}
        codeBlockMaxHeight={expanded ? 'none' : undefined}
      >
        {text}
      </MessageResponse>
      {expanded ? (
        // Shown in full, an answer can be screens long: its Collapse stays
        // at the bottom of the view while any of it is on screen, and
        // collapsing brings you back to where it starts if that is above.
        <div className="pointer-events-none sticky bottom-2 z-10 mt-1.5 flex">
          <button
            type="button"
            onClick={() => {
              setExpanded(false);
              requestAnimationFrame(() => {
                const el = ref.current;
                if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: 'start' });
              });
            }}
            className="pointer-events-auto inline-flex h-7 items-center gap-1 rounded-md border border-border bg-popover px-2 text-xs text-muted-foreground shadow-md transition-colors hover:bg-accent hover:text-foreground"
            title={tr.collapseTitle}
          >
            <ChevronsDownUp className="size-3.5" />
            {tr.collapse}
          </button>
        </div>
      ) : (
        capped && (
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="mt-1.5 inline-flex h-6 items-center gap-1 rounded-sm px-1.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            title={tr.showInFullTitle}
          >
            <ChevronsUpDown className="size-3.5" />
            {tr.showInFull}
          </button>
        )
      )}
    </div>
  );
}

interface ConversationTurnsProps {
  messages: AgentMessage[];
  /** The agent is on a turn: the last answer is the live one. */
  live: boolean;
  /** What each running sub-agent is doing, by its Task tool call id. */
  subagents?: Record<string, string>;
  /**
   * A sub-agent's own conversation: its prompts are the main agent's (its
   * task, its messages); `subagentDone`: it is over, its last words are its report.
   */
  asSubagent?: boolean;
  subagentDone?: boolean;
  /** What you wrote to the sub-agent yourself. */
  yours?: readonly string[];
}

const NO_SUBAGENTS: Record<string, string> = {};

/**
 * The conversation of the agent view (ticket CORT-62), laid out the way the
 * Claude desktop app lays one out: your messages in bubbles on the right,
 * the agent's answers as plain text across the column, its tool calls folded
 * into quiet step rows ("Read 3 files, ran a command") that open on a click,
 * its to-do list as a checklist. New turns slide in; the live answer shows
 * what the agent is doing right now.
 */
export const ConversationTurns = memo(function ConversationTurns({
  messages,
  live,
  subagents = NO_SUBAGENTS,
  asSubagent = false,
  subagentDone = false,
  yours,
}: ConversationTurnsProps) {
  const turns = useMemo(
    () => buildTurns(messages, asSubagent ? { subagent: { done: subagentDone, yours } } : {}),
    [messages, asSubagent, subagentDone, yours]
  );
  // The sub-agents this conversation started, for their names in it. (A
  // sub-agent's own conversation keeps the main one's: it names them too.)
  const directory = useMemo(() => (asSubagent ? null : agentDirectoryOf(messages)), [messages, asSubagent]);
  // Turns there on the first render appear at once; the ones that arrive
  // afterwards slide in.
  const [initial] = useState(() => new Set(turns.map((t) => t.id)));

  const lastAssistant = turns.length > 0 && turns[turns.length - 1].kind === 'assistant' ? turns[turns.length - 1].id : null;

  const list = turns.map((turn) => (
    <motion.div
      key={turn.id}
      initial={initial.has(turn.id) ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: 'easeOut' }}
    >
      <TurnView turn={turn} live={live && turn.id === lastAssistant} last={turn.id === lastAssistant} subagents={subagents} />
    </motion.div>
  ));
  return directory ? <AgentDirectoryContext.Provider value={directory}>{list}</AgentDirectoryContext.Provider> : <>{list}</>;
});

function TurnView({ turn, live, last, subagents }: { turn: Turn; live: boolean; last: boolean; subagents: Record<string, string> }) {
  const tr = useT().agent.turns;
  switch (turn.kind) {
    case 'user':
      {
        const notes = turn.command ? null : sessionNotes(turn.text);
        if (notes) return <SessionNotes notes={notes} time={formatTime(turn.timestamp)} timestamp={turn.timestamp} />;
      }
      return <UserTurn turn={turn} />;
    case 'shell':
      return <ShellTurn turn={turn} />;
    case 'notice': {
      const text = turn.text === INTERRUPTED_NOTICE ? tr.interrupted : turn.text;
      return (
        <div className="flex items-center gap-3 py-0.5 text-xs text-faint">
          <span className="h-px flex-1 bg-border/70" />
          <span className="max-w-[80%] truncate whitespace-pre-wrap" title={text}>
            {text}
          </span>
          <span className="h-px flex-1 bg-border/70" />
        </div>
      );
    }
    case 'assistant':
      return <AssistantTurn turn={turn} live={live} last={last} subagents={subagents} />;
    case 'peer':
      return <PeerTurn turn={turn} />;
    case 'session':
      return <SessionLine who={turn.name} text={turn.text} timestamp={turn.timestamp} />;
    case 'brief':
      return <BriefTurn turn={turn} />;
  }
}

/**
 * Long text folded to a few lines, opened on a click: a report or a
 * message between agents can be pages long, and is not the conversation.
 */
function FoldedText({ text, lines = 'max-h-56' }: { text: string; lines?: string }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => setLong(el.scrollHeight > el.clientHeight + 4);
    check();
    const resize = new ResizeObserver(check);
    resize.observe(el);
    return () => resize.disconnect();
  }, [text, open]);
  return (
    <div>
      <div ref={ref} className={cn('agent-prose relative text-sm text-foreground', !open && cn(lines, 'overflow-hidden'))}>
        <Markdown text={text} />
        {!open && long && <div className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-card to-transparent" />}
      </div>
      {(long || open) && (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="mt-1 inline-flex h-6 items-center gap-1 rounded-sm px-1.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          {open ? <ChevronsDownUp className="size-3.5" /> : <ChevronsUpDown className="size-3.5" />}
          {open ? t.common.showLess : t.common.showAll}
        </button>
      )}
    </div>
  );
}

/** A card of words between agents: who, what kind, then the text. */
function AgentCard({
  icon: Icon,
  title,
  who,
  timestamp,
  tone,
  action,
  children,
}: {
  icon: ComponentType<{ className?: string }>;
  title: string;
  who?: string | null;
  timestamp?: string;
  tone: 'peer' | 'brief' | 'report';
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    // No coloured bar on the side: the header (icon, title) says what it is.
    <div className="av-card overflow-hidden rounded-lg border border-border bg-card/80">
      <div className="flex min-w-0 items-center gap-2 border-b border-border/60 px-3.5 py-2 text-xs">
        <Icon className={cn('size-3.5 shrink-0', tone === 'report' ? 'text-st-done' : 'text-primary')} />
        <span className="shrink-0 font-medium text-foreground">{title}</span>
        {who && (
          <span className="min-w-0 truncate text-muted-foreground" title={who}>
            {who}
          </span>
        )}
        <span className="ml-auto flex shrink-0 items-center gap-2">
          {action}
          {timestamp && (
            <time className="text-[11px] text-faint" dateTime={timestamp}>
              {formatTime(timestamp)}
            </time>
          )}
        </span>
      </div>
      <div className="px-3.5 py-2.5">{children}</div>
    </div>
  );
}

function OpenAgentButton({ agentId, title }: { agentId: string | null; title: string }) {
  const tr = useT().agent.turns;
  const openSubagent = useContext(SubagentOpenerContext);
  if (!openSubagent || !agentId) return null;
  return (
    <button
      type="button"
      onClick={() => openSubagent({ agentId, toolUseId: null, title })}
      className="inline-flex h-5 items-center gap-1 rounded-sm px-1.5 text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
      title={tr.openConversation}
    >
      <Bot className="size-3" />
      {tr.conversation}
    </button>
  );
}

/** What another agent sent: a sub-agent's report, or a word on its way — not a prompt of yours. */
function PeerTurn({ turn }: { turn: Extract<Turn, { kind: 'peer' }> }) {
  const tr = useT().agent.turns;
  const directory = useContext(AgentDirectoryContext);
  const title = directory?.titleOf(turn.from) ?? null;
  const agentId = directory?.idOf(turn.from) ?? turn.from;
  return (
    <AgentCard
      icon={turn.report ? FileCheck : MessageSquare}
      title={turn.report ? tr.peerReport : tr.peerMessage}
      who={title ?? turn.from}
      timestamp={turn.timestamp}
      tone={turn.report ? 'report' : 'peer'}
      action={<OpenAgentButton agentId={agentId} title={title ?? tr.subagent} />}
    >
      <FoldedText text={turn.text} />
    </AgentCard>
  );
}

/**
 * A word between Claude sessions, as a quiet line: who, the start of the
 * text, the whole of it on a click. Received, it hooks onto the answer below
 * it, as a reply quotes what it replies to.
 */
function SessionLine({ who, text, timestamp, sent = false }: { who: string | null; text: string; timestamp?: string; sent?: boolean }) {
  const t = useT();
  const tr = t.agent.turns;
  const [open, setOpen] = useState(false);
  const name = who ?? tr.otherSession;
  const Icon = sent ? Send : MessagesSquare;
  // The start of it, on one line and without its Markdown marks.
  const preview = text.slice(0, 400).replace(/^\s*(?:#{1,6}|[-*>])\s+/gm, '').replace(/[*`]+/g, '').replace(/\s+/g, ' ').trim();
  return (
    // Received: close to the answer below (the turns are spaced wide).
    <div className={cn('text-xs', !sent && '-mb-5')}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        title={sent ? tr.sentToSession(name) : tr.fromSession(name)}
        className="group/session flex h-6 w-full min-w-0 items-center gap-1.5 rounded-sm text-left text-muted-foreground transition-colors hover:text-foreground"
      >
        {!sent && <span aria-hidden className="mr-0.5 ml-1.5 h-2.5 w-3.5 shrink-0 translate-y-1/2 rounded-tl-md border-t border-l border-foreground/40" />}
        <Icon className="size-3.5 shrink-0 text-primary" />
        <span className="max-w-[40%] shrink-0 truncate font-medium text-foreground">{sent ? tr.toSession(name) : name}</span>
        {!open && <span className="min-w-0 truncate">{preview}</span>}
        <ChevronRight className={cn('size-3 shrink-0 text-faint transition-transform', open && 'rotate-90')} />
        {timestamp && (
          <time className="ml-auto shrink-0 pl-2 text-[11px] text-faint" dateTime={timestamp}>
            {formatTime(timestamp)}
          </time>
        )}
      </button>
      {open && (
        <div className={cn('av-card mt-1 mb-1.5 rounded-md border border-border bg-card/70 px-3 py-2', sent ? 'ml-5' : 'ml-6')}>
          <FoldedText text={text} />
        </div>
      )}
    </div>
  );
}

/** A message this session sent to another one. */
function SentLine({ to, text }: { to: string; text: string }) {
  const directory = useContext(AgentDirectoryContext);
  return <SessionLine sent who={recipientName(to, directory?.titleOf)} text={text} />;
}

/** In a sub-agent's conversation: its task, or a message the main agent sent it later. */
function BriefTurn({ turn }: { turn: Extract<Turn, { kind: 'brief' }> }) {
  const tr = useT().agent.turns;
  return (
    <AgentCard
      icon={turn.role === 'task' ? ClipboardList : Send}
      title={turn.role === 'task' ? tr.briefTask : tr.briefMessage}
      timestamp={turn.timestamp}
      tone="brief"
    >
      <FoldedText text={turn.text} lines={turn.role === 'task' ? 'max-h-72' : 'max-h-56'} />
    </AgentCard>
  );
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

/** A prompt's text without its pasted images' markers (`[Image #2]`). */
function withoutMarkers(text: string): string {
  return text.replace(/ ?\[Image #\d+\]/g, '').trim();
}

function UserTurn({ turn }: { turn: Extract<Turn, { kind: 'user' }> }) {
  const tr = useT().agent.turns;
  const actions = useContext(TurnActionsContext);
  const openViewer = useLightbox((st) => st.open);
  const [editing, setEditing] = useState(false);
  if (turn.command) {
    return (
      <div className="group/user flex flex-col items-end gap-1">
        <span className="inline-flex max-w-[85%] items-center gap-1.5 rounded-full border border-border bg-card/70 px-3 py-1 font-mono text-xs text-muted-foreground">
          <span className="text-primary">{turn.command.name}</span>
          {turn.command.args && <span className="truncate text-foreground">{turn.command.args}</span>}
        </span>
        {actions && (
          <PromptActions
            turn={turn}
            text={`${turn.command.name}${turn.command.args ? ` ${turn.command.args}` : ''}`}
            onEdit={null}
          />
        )}
      </div>
    );
  }
  if (editing && actions) {
    // Without the image markers: an edited prompt goes again as text only.
    return <PromptEditor initial={withoutMarkers(turn.text)} onCancel={() => setEditing(false)} onSend={(text) => actions.edit(turn.id, text)} />;
  }
  // Pasted images: a pill where each was pasted, and its number on its thumbnail.
  const viewer = turn.pictures.map((p, i) => ({ src: dataUrl(p), alt: tr.imageAlt(i + 1) }));
  const placed = turn.placed ?? {};
  const markerOf = new Map(Object.entries(placed).map(([n, i]) => [i, Number(n)]));
  const withPills = (text: string) =>
    Object.keys(placed).length === 0
      ? text
      : text.split(/(\[Image #\d+\])/).map((bit, k) => {
          const n = /^\[Image #(\d+)\]$/.exec(bit);
          const at = n ? placed[Number(n[1])] : undefined;
          return at === undefined ? bit : <ImageMarkerPill key={k} label={`Image #${n![1]}`} src={viewer[at].src} onOpen={() => openViewer(viewer, at)} />;
        });
  return (
    <div className="group/user flex flex-col items-end gap-1.5">
      <Thumbnails
        images={viewer}
        badges={viewer.map((_, i) => (markerOf.has(i) ? `#${markerOf.get(i)}` : undefined))}
        className="max-w-[85%] justify-end"
      />
      {(turn.text || turn.images > 0) && (
        <div className="av-bubble agent-leading max-w-[85%] rounded-2xl rounded-br-md bg-secondary px-4 py-2.5 text-sm whitespace-pre-wrap break-words text-foreground">
          {turn.images > 0 && (
            <span className="mb-1.5 flex items-center gap-1 text-xs text-muted-foreground">
              <ImageIcon className="size-3.5" />
              {tr.images(turn.images)}
            </span>
          )}
          <QuotedText text={turn.text} piece={withPills} />
        </div>
      )}
      {turn.text && <PathImages text={turn.text} className="max-w-[85%] justify-end" />}
      {actions ? (
        <PromptActions turn={turn} text={withoutMarkers(turn.text)} onEdit={turn.text ? () => setEditing(true) : null} />
      ) : (
        <time className="pr-1 text-[11px] text-faint opacity-0 transition-opacity group-hover/user:opacity-100" dateTime={turn.timestamp}>
          {formatTime(turn.timestamp)}
        </time>
      )}
    </div>
  );
}

/**
 * A prompt's text with its quotes (`> …`, a passage quoted with "Reply") set
 * apart as a block, above the words that answer them.
 */
/** A quote with Markdown blocks in it (a table, code, a list, a heading). */
const RICH_QUOTE = /^\s*(?:\|.*\||```|~~~|[-*+] |\d+[.)] |#{1,6} |>|\$\$)/m;

function QuotedText({ text, piece }: { text: string; piece: (text: string) => ReactNode }) {
  const parts = splitQuotes(text);
  if (parts.length === 1 && !parts[0].quote) return <DictatedText text={text} piece={piece} />;
  return (
    <>
      {parts.map((p, i) =>
        p.quote ? (
          <blockquote
            key={i}
            className="my-1 border-l-2 border-accent-text/50 pl-2.5 text-[13px] text-muted-foreground first:mt-0 last:mb-0"
          >
            {RICH_QUOTE.test(p.text) ? (
              // A quoted table, code block or list is shown as it was in the answer.
              <div className="whitespace-normal">
                <MessageResponse
                  components={MARKDOWN_COMPONENTS}
                  plugins={MARKDOWN_PLUGINS}
                  rehypePlugins={AGENT_REHYPE_PLUGINS}
                  urlTransform={keepLocalUrl}
                  linkSafety={NO_LINK_SAFETY}
                >
                  {p.text}
                </MessageResponse>
              </div>
            ) : (
              piece(p.text)
            )}
          </blockquote>
        ) : (
          <div key={i}>
            <DictatedText text={p.text} piece={piece} />
          </div>
        ),
      )}
    </>
  );
}

/** Under a prompt, on hover: when, copy, edit, rewind — as in the Claude apps. */
/**
 * A `!` command you ran: the command, then what it printed — part of the
 * conversation (Claude reads it with your next message), not a prompt.
 */
function ShellTurn({ turn }: { turn: Extract<Turn, { kind: 'shell' }> }) {
  const tr = useT().agent.turns;
  const actions = useContext(TurnActionsContext);
  const [open, setOpen] = useState(true);
  const [copied, setCopied] = useState(false);
  const out = turn.output;
  const hasOutput = !!out && (!!out.stdout || !!out.stderr);
  const button = 'grid size-6 place-items-center rounded-sm text-faint transition-colors hover:bg-accent hover:text-foreground';
  return (
    <div className="group/user flex flex-col items-end gap-1">
      <div className="av-bubble w-full max-w-[85%] overflow-hidden rounded-xl border border-border bg-card/70">
        <button
          type="button"
          className="flex w-full items-center gap-2 px-3 py-1.5 text-left font-mono text-xs"
          title={tr.shell.title}
          onClick={() => setOpen((o) => !o)}
        >
          <span className="font-semibold text-primary">!</span>
          <span className="min-w-0 flex-1 truncate text-foreground">{turn.command}</span>
          {turn.running ? (
            <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" />
          ) : hasOutput ? (
            <ChevronRight className={cn('size-3.5 shrink-0 text-faint transition-transform', open && 'rotate-90')} />
          ) : (
            <span className="shrink-0 font-sans text-[11px] text-faint">{out ? tr.shell.noOutput : ''}</span>
          )}
        </button>
        {open && hasOutput && (
          <pre className="av-code max-h-72 overflow-auto whitespace-pre-wrap break-words border-t border-border/70 bg-muted/40 px-3 py-2 font-mono text-xs text-foreground">
            {out.stdout}
            {out.stdout && out.stderr ? '\n' : ''}
            {out.stderr && <span className="text-st-blocked">{out.stderr}</span>}
          </pre>
        )}
      </div>
      {actions && (
        <div className="flex h-6 items-center gap-0.5 opacity-0 transition-opacity group-hover/user:opacity-100">
          <time className="mr-1 text-[11px] text-faint" dateTime={turn.timestamp}>
            {formatTime(turn.timestamp)}
          </time>
          <button
            type="button"
            className={button}
            title={tr.shell.copy}
            aria-label={tr.shell.copy}
            onClick={() => {
              actions.copy(`!${turn.command}`);
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1200);
            }}
          >
            {copied ? <Check className="size-3.5 text-st-done" /> : <Copy className="size-3.5" />}
          </button>
        </div>
      )}
    </div>
  );
}

function PromptActions({ turn, text, onEdit }: { turn: Extract<Turn, { kind: 'user' }>; text: string; onEdit: (() => void) | null }) {
  const tr = useT().agent.turns;
  const actions = useContext(TurnActionsContext)!;
  const [copied, setCopied] = useState(false);
  // Copied as shown: the dictation tags only when they show.
  const raw = useAppStore((s) => s.settings?.terminal?.voiceTagDisplay === 'raw');
  const button =
    'grid size-6 place-items-center rounded-sm text-faint transition-colors hover:bg-accent hover:text-foreground data-[state=open]:bg-accent data-[state=open]:text-foreground';
  return (
    <div className="flex h-6 items-center gap-0.5 opacity-0 transition-opacity group-hover/user:opacity-100 has-[[data-state=open]]:opacity-100">
      <time className="mr-1 text-[11px] text-faint" dateTime={turn.timestamp}>
        {formatTime(turn.timestamp)}
      </time>
      {text && (
        <button
          type="button"
          className={button}
          title={tr.prompt.copy}
          aria-label={tr.prompt.copyLabel}
          onClick={() => {
            actions.copy(raw ? text : untagDictated(text).text);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1200);
          }}
        >
          {copied ? <Check className="size-3.5 text-st-done" /> : <Copy className="size-3.5" />}
        </button>
      )}
      {onEdit && (
        <button type="button" className={button} title={tr.prompt.edit} aria-label={tr.prompt.editLabel} onClick={onEdit}>
          <Pencil className="size-3.5" />
        </button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className={button} title={tr.prompt.rewindTitle} aria-label={tr.prompt.rewind}>
            <History className="size-3.5" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72">
          <DropdownMenuItem onSelect={() => actions.rewind(turn.id, 'conversation')}>
            <div className="flex flex-col">
              <span>{tr.prompt.rewindConversation}</span>
              <span className="text-xs text-muted-foreground">{tr.prompt.rewindConversationHint}</span>
            </div>
          </DropdownMenuItem>
          <DropdownMenuItem disabled={!turn.uuid} onSelect={() => actions.rewind(turn.id, 'code')}>
            <div className="flex flex-col">
              <span>{tr.prompt.restoreCode}</span>
              <span className="text-xs text-muted-foreground">
                {turn.uuid ? tr.prompt.restoreCodeHint : tr.prompt.noCheckpoint}
              </span>
            </div>
          </DropdownMenuItem>
          <DropdownMenuItem disabled={!turn.uuid} onSelect={() => actions.rewind(turn.id, 'both')}>
            <div className="flex flex-col">
              <span>{tr.prompt.rewindBoth}</span>
              <span className="text-xs text-muted-foreground">{tr.prompt.rewindBothHint}</span>
            </div>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

/** A prompt being edited, in place of its bubble. Enter sends, Shift+Enter is a new line, Esc cancels. */
function PromptEditor({ initial, onCancel, onSend }: { initial: string; onCancel: () => void; onSend: (text: string) => Promise<boolean> }) {
  const t = useT();
  const [text, setText] = useState(initial);
  const [sending, setSending] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 320)}px`;
  }, [text]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  const send = async () => {
    if (!text.trim() || sending) return;
    setSending(true);
    const ok = await onSend(text);
    setSending(false);
    if (ok) onCancel();
  };
  return (
    <div className="flex flex-col items-end gap-1.5">
      <div className="av-bubble w-full max-w-[85%] rounded-2xl rounded-br-md border border-accent-text/40 bg-secondary px-4 py-2.5">
        <textarea
          ref={ref}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              onCancel();
            } else if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
          className="agent-leading block w-full resize-none bg-transparent text-sm text-foreground outline-none"
        />
      </div>
      <div className="flex items-center gap-2 text-xs">
        <span className="text-faint">{t.agent.turns.prompt.editHint}</span>
        <button type="button" onClick={onCancel} className="rounded-sm px-2 py-1 text-muted-foreground hover:bg-accent hover:text-foreground">
          {t.common.cancel}
        </button>
        <button
          type="button"
          disabled={!text.trim() || sending}
          onClick={() => void send()}
          className="rounded-sm bg-primary px-2.5 py-1 font-medium text-primary-foreground hover:bg-accent-hover disabled:bg-muted disabled:text-faint"
        >
          {sending ? t.agent.turns.prompt.sending : t.agent.turns.prompt.send}
        </button>
      </div>
    </div>
  );
}

function AssistantTurn({
  turn,
  live,
  last,
  subagents,
}: {
  turn: Extract<Turn, { kind: 'assistant' }>;
  live: boolean;
  /** The conversation ends with it. */
  last: boolean;
  subagents: Record<string, string>;
}) {
  const tr = useT().agent.turns;
  const lastIndex = turn.blocks.length - 1;
  const text = turn.blocks
    .filter((b): b is Extract<Block, { kind: 'text' }> => b.kind === 'text')
    .map((b) => b.text)
    .join('\n\n');
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void writeText(text).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    });
  };
  // Reading the answer aloud (Settings > Agents > Voice).
  const voiceOut = useAppStore((s) => s.settings?.terminal?.voiceOutput ?? 'system');
  const voiceAuto = useAppStore((s) => s.settings?.terminal?.voiceOutputAuto === true);
  const speaking = useSpeaking(turn.id);
  const read = useCallback(() => {
    const voice = useAppStore.getState().settings?.terminal;
    if (voice) speakAnswer(turn.id, text, voice);
  }, [turn.id, text]);
  // Read as the turn ends, when asked to: the answer that was live, once.
  const wasLive = useRef(live);
  const paneId = useContext(AgentPaneContext);
  useEffect(() => {
    // Not twice: the ear reads the sessions you talk to.
    if (wasLive.current && !live && voiceOut === 'system' && voiceAuto && text && !readByEar(paneId)) {
      read();
    }
    wasLive.current = live;
  }, [live, voiceOut, voiceAuto, text, paneId, read]);

  return (
    <div className="group/answer flex flex-col gap-3">
      {turn.blocks.map((block, i) => (
        <BlockView key={block.key} block={block} live={live && i === lastIndex} subagents={subagents} />
      ))}
      {!live && text && (
        // In sight under the last answer, and while it reads; under the others, when you point at them.
        <div
          className={cn(
            '-mt-1 flex h-6 items-center gap-1 transition-opacity focus-within:opacity-100 group-hover/answer:opacity-100',
            last || speaking !== 'no' ? 'opacity-100' : 'opacity-0'
          )}
        >
          <button
            type="button"
            onClick={copy}
            className="grid size-6 place-items-center rounded-md text-faint hover:bg-accent hover:text-foreground"
            title={tr.answer.copy}
            aria-label={tr.answer.copy}
          >
            {copied ? <Check className="size-3.5 text-st-done" /> : <Copy className="size-3.5" />}
          </button>
          {voiceOut === 'system' && (
            <button
              type="button"
              onClick={() => (speaking === 'no' ? read() : stopSpeaking())}
              className={cn(
                'flex h-6 items-center gap-1.5 rounded-md px-1.5 text-[11px] hover:bg-accent hover:text-foreground',
                speaking === 'no' ? 'text-faint' : 'text-accent-text'
              )}
              title={speaking === 'no' ? tr.answer.readAloud : tr.answer.stopReading}
            >
              {speaking === 'no' ? (
                <Volume2 className="size-3.5" />
              ) : speaking === 'waiting' ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Square className="size-3 fill-current" />
              )}
              {speaking === 'no' ? tr.answer.listen : tr.answer.stop}
            </button>
          )}
          <time className="text-[11px] text-faint" dateTime={turn.timestamp}>
            {formatTime(turn.timestamp)}
          </time>
        </div>
      )}
    </div>
  );
}

/**
 * Under Claude Code's "/vim isn't available in this environment": a button
 * that does it anyway — in a panel of the view when it has one, else in
 * Claude Code's terminal, on this conversation.
 */
function UnavailableCommand({ text }: { text: string }) {
  const r = useT().agentPanels.panels.terminalRun;
  const view = useContext(ViewCommandContext);
  const name = unavailableCommand(text);
  if (!name || !view) return null;
  const routed = view.route(`/${name}`) ?? { kind: 'terminal' as const, name, arg: '' };
  return (
    <button
      type="button"
      onClick={() => view.run(routed)}
      className="not-prose mt-2 inline-flex h-7 items-center gap-1.5 rounded-md border border-border px-2.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
    >
      <SquareTerminal className="size-3.5" />
      {routed.kind === 'terminal' ? r.button : r.here}
    </button>
  );
}

function BlockView({ block, live, subagents }: { block: Block; live: boolean; subagents: Record<string, string> }) {
  const tr = useT().agent.turns;
  switch (block.kind) {
    case 'sent':
      return <SentLine to={block.to} text={block.text} />;
    case 'report':
      return (
        <AgentCard icon={FileCheck} title={tr.report} who={tr.reportTo} tone="report">
          <div className="agent-prose text-sm text-foreground">
            <Markdown text={block.text} />
          </div>
        </AgentCard>
      );
    case 'text':
      return (
        <div className="agent-prose text-sm text-foreground">
          <Markdown text={block.text} />
          {!live && <PathImages text={block.text} className="mt-2" />}
          {!live && <UnavailableCommand text={block.text} />}
        </div>
      );
    case 'thinking':
      return <Thinking text={block.text} live={live} />;
    case 'steps':
      return <Steps steps={block.steps} live={live} subagents={subagents} />;
    case 'browser':
      return (
        <BrowserGroup
          block={block}
          live={live}
          renderText={(text) => <Markdown text={text} />}
          renderThinking={(text) => <Thinking text={text} live={false} />}
        />
      );
    case 'todos':
      return <Todos todos={block.todos} />;
    case 'plan':
      return (
        <div className="av-card overflow-hidden rounded-md border border-border bg-card/80">
          <div className="flex items-center gap-2 border-b border-border/60 px-4 py-2.5 text-xs">
            <ListChecks className="size-4 text-primary" />
            <span className="font-medium text-foreground">{tr.plan}</span>
            {block.result && (
              <span
                className={cn(
                  'ml-auto rounded-full px-2 py-0.5 text-xs',
                  block.result.isError ? 'bg-muted text-muted-foreground' : 'bg-st-done/15 text-st-done'
                )}
              >
                {block.result.isError ? tr.notApproved : tr.approved}
              </span>
            )}
          </div>
          <div className="agent-prose max-h-[28rem] overflow-auto px-4 py-3 text-sm">
            <Markdown text={block.plan} />
          </div>
        </div>
      );
    case 'question':
      return (
        <div className="av-card flex items-start gap-2.5 rounded-md border border-border bg-card/70 px-4 py-3 text-sm">
          <MessageCircleQuestion className="mt-0.5 size-4 shrink-0 text-primary" />
          <div className="min-w-0 space-y-1">
            {block.questions.map((q) => (
              <p key={q} className="text-foreground">
                {q}
              </p>
            ))}
            {block.answer ? (
              <p className="text-muted-foreground">
                <span className="text-faint">{tr.youAnswered}</span> {block.answer}
              </p>
            ) : (
              block.pending && <p className="text-xs text-faint">{tr.waitingAnswer}</p>
            )}
          </div>
        </div>
      );
  }
}

function Thinking({ text, live }: { text: string; live: boolean }) {
  const tr = useT().agent.turns;
  const [open, setOpen] = useState(false);
  return (
    <div className="text-sm">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="group/think inline-flex items-center gap-1.5 rounded-md py-0.5 text-muted-foreground hover:text-foreground"
      >
        <Brain className="size-3.5" />
        {live ? <Shimmer as="span">{tr.thinking}</Shimmer> : <span>{tr.thought}</span>}
        <ChevronRight className={cn('size-3.5 transition-transform', open && 'rotate-90')} />
      </button>
      {open && (
        <div className="mt-1.5 border-l-2 border-border pl-3 text-xs leading-6 whitespace-pre-wrap text-muted-foreground">{text}</div>
      )}
    </div>
  );
}

/** A run of tool calls: one row each, or folded under a summary when there are several. */
function Steps({ steps, live, subagents }: { steps: Step[]; live: boolean; subagents: Record<string, string> }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const running = live ? steps.find((s) => !s.result) ?? null : null;
  if (steps.length === 1) return <StepRow step={steps[0]} live={live} activity={subagents[steps[0].call.toolId]} />;
  const failed = steps.filter((s) => s.result?.isError).length;
  // The images its tools brought back (a screenshot read…), seen without unfolding.
  const pictures = open
    ? []
    : steps.flatMap((s) => {
        const label = stepLabel(s.call, true, undefined, t.agent);
        return (s.result?.images ?? []).map((img, i) => ({ src: dataUrl(img), alt: `${label.target || label.verb} · ${i + 1}` }));
      });
  return (
    <div className="text-sm">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-md py-0.5 text-left text-muted-foreground hover:text-foreground"
        >
          <span className="flex -space-x-1">
            {[...new Set(steps.map((s) => stepLabel(s.call, true, undefined, t.agent).category))].slice(0, 3).map((c) => {
              const Icon = CATEGORY_ICON[c];
              return (
                <span key={c} className="grid size-4 place-items-center rounded-full bg-background ring-1 ring-border">
                  <Icon className="size-2.5" />
                </span>
              );
            })}
          </span>
          <span className="truncate">{stepsSummary(steps, t.agent)}</span>
          {failed > 0 && <span className="shrink-0 text-xs text-st-blocked">· {t.agent.turns.failed(failed)}</span>}
          <ChevronRight className={cn('size-3.5 shrink-0 transition-transform', open && 'rotate-90')} />
        </button>
        <ThumbnailStrip images={pictures} className="ml-auto" />
      </div>
      {open ? (
        <div className="mt-1.5 ml-2 flex flex-col gap-0.5 border-l border-border pl-3">
          {steps.map((s) => (
            <StepRow key={s.call.toolId} step={s} live={live} activity={subagents[s.call.toolId]} />
          ))}
        </div>
      ) : (
        running && (
          <div className="mt-1 ml-2 border-l border-border pl-3">
            <StepRow step={running} live activity={subagents[running.call.toolId]} />
          </div>
        )
      )}
    </div>
  );
}

function StepRow({ step, live: turnLive, activity: turnActivity }: { step: Step; live: boolean; activity?: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  // A sub-agent (or command) sent to the background: its call returned, it works on.
  const background = useContext(RunningTasksContext).get(step.call.toolId);
  const live = turnLive || !!background;
  const activity = background
    ? (background.summary ?? (background.lastTool ? t.agent.turns.usingTool(background.lastTool) : t.agent.turns.workingInBackground))
    : turnActivity;
  const done = !!step.result && !background;
  const directory = useContext(AgentDirectoryContext);
  const label = stepLabel(step.call, done || !live, directory?.titleOf, t.agent);
  const Icon = CATEGORY_ICON[label.category];
  const stats = editStats(step.call);
  const error = step.result?.isError ?? false;
  // An MCP tool with its own interface (MCP App).
  const mcp = useContext(McpAppsContext);
  const mcpApp = mcp?.apps[step.call.name];
  return (
    <div className="text-sm">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="group/step flex w-full min-w-0 items-center gap-2 rounded-md py-0.5 text-left text-muted-foreground hover:text-foreground"
      >
        {!done && live ? (
          <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" />
        ) : (
          <Icon className={cn('size-3.5 shrink-0', error && 'text-st-blocked')} />
        )}
        <span className="shrink-0">{!done && live ? <Shimmer as="span">{label.verb}</Shimmer> : label.verb}</span>
        {label.target && (
          <span className={cn('min-w-0 truncate text-foreground/90', label.mono && 'font-mono text-[0.92em]')} title={label.target}>
            {label.target}
          </span>
        )}
        {stats && (stats.added > 0 || stats.removed > 0) && (
          <span className="shrink-0 font-mono text-xs">
            {stats.added > 0 && <span className="text-st-done">+{stats.added}</span>}
            {stats.removed > 0 && <span className="ml-1 text-st-blocked">−{stats.removed}</span>}
          </span>
        )}
        {error && <X className="size-3.5 shrink-0 text-st-blocked" />}
        <ChevronRight className={cn('ml-auto size-3.5 shrink-0 opacity-0 transition-all group-hover/step:opacity-100', open && 'rotate-90 opacity-100')} />
      </button>
      {activity && !done && live && (
        <p className="ml-5 truncate text-xs text-faint" title={activity}>
          ↳ {activity}
        </p>
      )}
      {step.result?.images && step.result.images.length > 0 && (
        <Thumbnails
          images={step.result.images.map((img, i) => ({ src: dataUrl(img), alt: `${label.target || label.verb} · ${i + 1}` }))}
          className="mt-1.5 mb-1 ml-5"
        />
      )}
      {mcpApp && mcp && <McpAppStep paneKey={mcp.paneKey} app={mcpApp} step={step} />}
      {open && <StepDetail step={step} />}
    </div>
  );
}

/**
 * A step whose MCP tool brings its own interface: drawn under it. Only a
 * running session loads it (reading the resource asks Claude Code); in a
 * resumed transcript the app waits for a click, which starts the session.
 */
function McpAppStep({ paneKey, app, step }: { paneKey: string; app: McpApp; step: Step }) {
  const tr = useT().agent.turns;
  const running = useAgentGuiStore((s) => s.panes[paneKey]?.status === 'running');
  const [wanted, setWanted] = useState(false);
  if (!running && !wanted) {
    return (
      <button
        type="button"
        onClick={() => setWanted(true)}
        className="mt-1 ml-5 inline-flex h-6 items-center gap-1.5 rounded-sm border border-border px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
        title={tr.mcpAppTitle}
      >
        {tr.showMcpApp(app.tool)}
      </button>
    );
  }
  return <McpAppFrame paneKey={paneKey} app={app} call={step.call} result={step.result} />;
}

function StepDetail({ step }: { step: Step }) {
  const t = useT();
  const tr = t.agent.turns;
  const [all, setAll] = useState(false);
  const openSubagent = useContext(SubagentOpenerContext);
  const preview = toolPreview(step.call);
  const output = step.result?.output ?? '';
  const shown = all || output.length <= OUTPUT_LIMIT ? output : output.slice(0, OUTPUT_LIMIT);
  const isAgent = step.call.name === 'Agent' || step.call.name === 'Task';
  const directory = useContext(AgentDirectoryContext);
  if (step.call.name === 'SendMessage') {
    const to = messageTarget(step.call);
    const agentId = to ? (directory?.idOf(to) ?? (/^a[0-9a-f]{6,}$/.test(to) ? to : null)) : null;
    const title = to ? (recipientName(to, directory?.titleOf) ?? tr.otherSession) : t.agent.steps.anAgent;
    return (
      <div className="mt-1.5 mb-2 ml-5">
        <AgentCard
          icon={Send}
          title={tr.to}
          who={title}
          tone="peer"
          action={<OpenAgentButton agentId={agentId} title={title} />}
        >
          <FoldedText text={messageText(step.call) || tr.emptyMessage} lines="max-h-40" />
          {step.result?.isError && <p className="mt-1.5 font-mono text-xs text-destructive">{output}</p>}
        </AgentCard>
      </div>
    );
  }
  return (
    <div className="av-card mt-1.5 mb-2 space-y-2 overflow-hidden rounded-md border border-border bg-card/70 p-2.5">
      {isAgent && openSubagent && (
        <button
          type="button"
          onClick={() =>
            openSubagent({
              agentId: agentIdOf(step.result?.output),
              toolUseId: step.call.toolId,
              title: stepLabel(step.call, true, undefined, t.agent).target || tr.subagent,
            })
          }
          className="inline-flex h-6 items-center gap-1.5 rounded-sm border border-border px-2 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <Bot className="size-3.5" />
          {tr.openConversation}
        </button>
      )}
      {preview.kind === 'command' && (
        <pre className="av-code overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted/60 px-2.5 py-1.5 font-mono text-xs text-foreground">
          <span className="select-none text-faint">$ </span>
          {preview.command}
        </pre>
      )}
      {preview.kind === 'edit' && (
        <div className="av-code max-h-80 overflow-auto rounded-md bg-muted/40 py-1 font-mono text-xs">
          <p className="truncate px-2.5 pb-1 text-faint" title={preview.path}>
            {preview.path}
          </p>
          {preview.hunks.map((hunk, i) => (
            <div key={i} className={cn(i > 0 && 'mt-1 border-t border-border/60 pt-1')}>
              {diffLines(hunk).map((line, j) => (
                <div
                  key={j}
                  className={cn(
                    'whitespace-pre-wrap break-words px-2.5',
                    line.sign === '-' ? 'bg-destructive/10 text-destructive' : 'bg-st-done/10 text-st-done'
                  )}
                >
                  <span className="mr-2 select-none opacity-60">{line.sign}</span>
                  {line.text}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
      {preview.kind === 'write' && (
        <pre className="av-code max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted/40 px-2.5 py-1.5 font-mono text-xs">
          {preview.content}
        </pre>
      )}
      {(preview.kind === 'generic' || preview.kind === 'url' || preview.kind === 'question' || preview.kind === 'plan') && (
        <pre className="av-code max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted/40 px-2.5 py-1.5 font-mono text-xs text-muted-foreground">
          {JSON.stringify(step.call.input, null, 2)}
        </pre>
      )}
      {step.result && preview.kind !== 'edit' && preview.kind !== 'write' && (
        <div>
          <pre
            className={cn(
              'max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-md px-2.5 py-1.5 font-mono text-xs',
              step.result.isError ? 'bg-destructive/10 text-destructive' : 'bg-muted/40 text-foreground/90'
            )}
          >
            {shown || tr.noOutput}
          </pre>
          {shown.length < output.length ? (
            <button type="button" onClick={() => setAll(true)} className="mt-1 text-xs text-primary hover:underline">
              {tr.showAllChars(output.length.toLocaleString())}
            </button>
          ) : (
            all &&
            output.length > OUTPUT_LIMIT && (
              <button type="button" onClick={() => setAll(false)} className="mt-1 text-xs text-primary hover:underline">
                {t.common.showLess}
              </button>
            )
          )}
        </div>
      )}
      {step.result?.isError && (preview.kind === 'edit' || preview.kind === 'write') && (
        <p className="rounded-md bg-destructive/10 px-2.5 py-1.5 font-mono text-xs text-destructive">{output}</p>
      )}
    </div>
  );
}

function Todos({ todos }: { todos: Todo[] }) {
  const tr = useT().agent.turns;
  const done = todos.filter((t) => t.status === 'completed').length;
  return (
    <div className="av-card rounded-md border border-border bg-card/70 px-4 py-3">
      <div className="mb-2 flex items-center gap-2 text-xs">
        <ListChecks className="size-4 text-primary" />
        <span className="font-medium text-foreground">{tr.todo}</span>
        <span className="text-faint">
          {done}/{todos.length}
        </span>
        <span className="ml-auto h-1 w-24 overflow-hidden rounded-full bg-muted">
          <span className="block h-full rounded-full bg-accent-text transition-all" style={{ width: `${(done / Math.max(1, todos.length)) * 100}%` }} />
        </span>
      </div>
      <ul className="space-y-1">
        {todos.map((t, i) => (
          <li key={i} className="flex items-start gap-2 text-sm">
            {t.status === 'completed' ? (
              <Check className="mt-1 size-3.5 shrink-0 text-st-done" />
            ) : t.status === 'in_progress' ? (
              <CircleDot className="mt-1 size-3.5 shrink-0 animate-pulse text-primary" />
            ) : (
              <Circle className="mt-1 size-3.5 shrink-0 text-faint" />
            )}
            <span
              className={cn(
                'min-w-0 break-words',
                t.status === 'completed' && 'text-muted-foreground line-through decoration-border-strong',
                t.status === 'in_progress' && 'font-medium text-foreground'
              )}
            >
              {t.status === 'in_progress' && t.activeForm ? t.activeForm : t.content}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
