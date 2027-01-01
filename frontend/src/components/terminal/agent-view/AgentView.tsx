import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ArrowDown,
  Check,
  Gauge,
  Loader2,
  ListChecks,
  Minus,
  PanelRight,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  SquareTerminal,
  TriangleAlert,
  X,
} from 'lucide-react';
import { Shimmer } from '@/components/ai-elements/shimmer';
import { AgentProviderIcon } from '@/components/agents/AgentProviderIcon';
import { ClaudeLogo } from '@/components/agents/ProviderLogos';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Segmented } from '@/components/ui/Segmented';
import { patchTerminalSettings } from '../settings/useTerminalSettings';
import type { AgentViewLineHeight, AgentViewWidth } from '@/types';
import { useAppStore } from '@/stores/appStore';
import { msg, useT } from '@/i18n';
import { comboLabelFor } from '@/lib/keybindings';
import { cn } from '@/lib/utils';
import { AGENT_VIEW_FIND_EVENT, AGENT_VIEW_FOCUS_EVENT, closeGuiToShell, switchToTui } from './paneMode';
import { ConversationFind } from './ConversationFind';
import { AgentViewComposer, type AgentViewComposerHandle } from './AgentViewComposer';
import { PermissionCard } from './AgentViewPrompt';
import { ConversationTurns } from './ConversationTurns';
import {
  editPrompt,
  ensurePaneAgent,
  rewindPrompt,
  sendQueuedNow,
  takeBackQueued,
  setPanePermissionMode,
  startPaneAgent,
  useAgentGuiStore,
  interruptPaneAgent,
  addPaneDir,
  sendPanePrompt,
} from './agentGuiStore';
import { CLAUDE_CODE_CHANGELOG, CLAUDE_CODE_ISSUES, copyIndex, isAbsoluteDir, lastAnswer } from './viewCommands';
import { open as openExternal } from '@tauri-apps/plugin-shell';
import {
  quoteImageInComposer,
  quoteInComposer,
  RunningTasksContext,
  setComposerText,
  SubagentOpenerContext,
  TurnActionsContext,
  ViewCommandContext,
  type SubagentRef,
  type TurnActions,
} from './turnActions';
import { AgentWorkspace } from './AgentWorkspace';
import { QuoteSelection } from './QuoteSelection';
import { allCommands, viewCommand, type NativePanel, type ViewCommand } from './slashCommands';
import { NativePanelView } from './NativePanels';
import { StatusBar } from './StatusBar';
import { currentModel, modelName, statusItemsOf } from './statusItems';
import type { RewindMode } from './rewind';
import { ask, open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog';
import { toast } from 'sonner';
import { writeFile } from '@tauri-apps/plugin-fs';
import { conversationMarkdown } from './conversationExport';
import { basename, buildTurns } from './conversationModel';
import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import { runningTaskTools, visibleMessages, type BackgroundTask } from './streamJson';
import { taskListOf } from './taskList';
import { TaskListCard } from './TaskListCard';
import { TasksStrip } from './BackgroundTasks';
import { OwnAgentsStrip } from './OwnAgentsStrip';
import { surfaceStyle } from './surfaces';
import { attachLinkHover } from './agentLinkHover';
import { findFile, touchedFiles } from './fileLookup';
import { projectIndex } from './projectIndex';
import { pathExists, resolveCandidate } from '@/lib/terminalLinks';
import { useCurrentTerminalTheme } from '@/stores/terminalThemeStore';
import { ImageLightbox } from './AgentImages';
import { AgentCwdContext, AgentPaneContext, QuoteImageContext } from './agentImageStore';
import { McpAppsContext } from './turnActions';
import { AgentSideArea } from './AgentSideArea';
import { openAgentTab, openSideChatTab, openWork, toggleInfo, toggleWork, usePaneSide, useSideAreaStore } from './sideArea';
import { adjustAgentViewZoom, resetAgentViewZoom, useAgentViewZoom } from './agentViewZoom';
import { useInterfaceScale } from '@/lib/interfaceScale';
import { copyOnSelectEnabled } from '@/lib/terminalKeys';
import { DictatedText } from './DictatedText';


/** The width of an element, followed. */
function useWidth(ref: React.RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return width;
}

interface AgentViewProps {
  terminalId: string;
  cwd: string;
  /** The session the pane resumes (restore, switch from the TUI). */
  sessionId: string | null;
  /** The pane is the one in front (active leaf of the active tab). */
  active: boolean;
  onShowTerminal: () => void;
  /** The pane's own actions (split, dock, close…), at the end of the header: one bar, not two. */
  paneActions?: ReactNode;
}

const NO_AGENTS: { name: string; description: string }[] = [];
const NO_TASKS: Record<string, BackgroundTask> = {};
/** How long a first Ctrl+C waits for the second (Claude Code's terminal: about a second). */
const CTRL_C_WINDOW_MS = 1200;

const WIDTH_CLASS: Record<string, string> = {
  narrow: 'max-w-3xl',
  wide: 'max-w-5xl',
  full: 'max-w-none',
};

/** Line height of the conversation, per Settings > Agents > Line spacing. */
const LEADING: Record<string, number> = {
  compact: 1.5,
  normal: 1.65,
  relaxed: 1.85,
};

/** The permission modes (their words: `agent.view.modes`). */
const MODES = ['default', 'acceptEdits', 'plan', 'bypassPermissions'] as const;
type ModeValue = (typeof MODES)[number];

/** Seconds since `since`, ticking. */
function useElapsed(since: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (since === null) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [since]);
  return since === null ? 0 : Math.max(0, Math.round((now - since) / 1000));
}

function formatElapsed(s: number): string {
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
}

/**
 * A pane in GUI mode (ticket CORT-62): the conversation with the agent CortX
 * runs for it in stream-json mode, live — the answer is drawn as it is
 * written, tool calls show as they run, permission requests come as cards —
 * and a composer. See `agentView.ts` for the two modes of a pane.
 */
/** Where a pane's conversation was being read: at its bottom, or a block and its distance from the top. */
interface SavedScroll {
  stuck: boolean;
  /** Index of the first block in sight in the conversation's column. */
  anchor: number;
  /** That block's distance from the top of the view (px). */
  offset: number;
  /** The raw position, if the block is not there any more. */
  top: number;
}

/** Per pane and conversation, for this run of the app: a pane shown again picks up where it was read. */
const SCROLL_MEMORY = new Map<string, SavedScroll>();

/** Within this (CSS px, a zoomed view rounds), the view is at its very bottom. */
const BOTTOM_EPSILON = 3;
/** How long a pane shown again keeps its place against its content settling. */
const RESTORE_FOR_MS = 1500;
const restoreDeadline = () => performance.now() + RESTORE_FOR_MS;
const restoreExpired = (until: number) => performance.now() > until;

export function AgentView({ terminalId, cwd, sessionId, active, onShowTerminal, paneActions }: AgentViewProps) {
  const t = useT();
  const keybindings = useAppStore((s) => s.settings?.terminal?.keybindings);
  const background = useAppStore((s) => s.settings?.terminal?.agentViewBackground ?? 'terminal');
  const font = useAppStore((s) => s.settings?.terminal?.agentViewFont ?? 'interface');
  // Its size (Settings > Agents > Agent view > Size), whatever the
  // interface's: the page is zoomed by the interface's scale, the view
  // divides it out. The pane's own zoom (Ctrl + = / −) comes on top.
  const viewSize = useAppStore((s) => s.settings?.terminal?.agentViewScale ?? 100);
  const pageScale = useInterfaceScale();
  const rootZoom = Math.max(0.5, Math.min(2, viewSize / 100)) / pageScale;
  const width = useAppStore((s) => s.settings?.terminal?.agentViewWidth ?? 'wide');
  const lineHeight = useAppStore((s) => s.settings?.terminal?.agentViewLineHeight ?? 'normal');
  const terminalFont = useAppStore((s) => s.settings?.terminal?.fontFamily);
  // Settings > Agents > Agent view surfaces, and what the theme suggests
  // for them (`surfaces.ts`).
  const terminalCfg = useAppStore((s) => s.settings?.terminal);
  const themeSurfaces = useCurrentTerminalTheme()?.cortx?.agentView;
  const surfaces = useMemo(
    () => surfaceStyle(terminalCfg as unknown as Record<string, unknown> | undefined, themeSurfaces),
    [terminalCfg, themeSurfaces]
  );
  const column = WIDTH_CLASS[width] ?? WIDTH_CLASS.wide;
  const zoom = useAgentViewZoom(terminalId);

  useEffect(() => ensurePaneAgent(terminalId, cwd, sessionId), [terminalId, cwd, sessionId]);
  const pane = useAgentGuiStore((s) => s.panes[terminalId]);
  const workDir = pane?.cwd || cwd;
  const state = pane?.state;
  const live = useMemo(() => (state ? visibleMessages(state) : []), [state]);
  const history = pane?.history;
  const messages = useMemo(() => [...(history ?? []), ...live], [history, live]);
  const taskItems = useMemo(() => taskListOf(messages), [messages]);
  // A sub-agent's conversation: a tab of the workspace.
  const openSubagent = useCallback((ref: SubagentRef) => openAgentTab(terminalId, ref), [terminalId]);
  // `/mcp`, `/model`, `/context`…: the view's own panels (`NativePanels.tsx`).
  const [nativePanel, setNativePanel] = useState<NativePanel | null>(null);
  const [panelArg, setPanelArg] = useState('');
  // A side chat (`/btw`): open, and the question it opened with.
  const openPanel = useCallback(
    (panel: NativePanel, arg = '') => {
      if (panel === 'btw') return openSideChatTab(terminalId);
      setPanelArg(arg);
      setNativePanel(panel);
    },
    [terminalId],
  );
  const tasks = state?.tasks ?? NO_TASKS;
  // Background tasks by the tool call that started them (a sub-agent whose call returned at once).
  const runningByTool = useMemo(() => {
    const ids = runningTaskTools(tasks);
    return new Map(
      Object.values(tasks)
        .filter((t) => t.toolUseId && ids.has(t.toolUseId))
        .map((t) => [t.toolUseId!, t]),
    );
  }, [tasks]);
  const busy = !!state?.busy;
  const permissions = state?.permissions ?? [];
  const elapsed = useElapsed(busy ? (pane?.turnStartedAt ?? null) : null);

  // What the live line says: the block being written, or what runs.
  const streamingBlocks = state?.streaming ? Object.values(state.streaming.blocks) : [];
  const lastStreaming = streamingBlocks[streamingBlocks.length - 1];
  const liveLabel =
    state?.activity ??
    (lastStreaming?.type === 'reasoning'
      ? t.agent.view.live.thinking
      : lastStreaming?.type === 'text'
        ? t.agent.view.live.writing
        : lastStreaming?.type === 'tool-call'
          ? t.agent.view.live.preparing(lastStreaming.name)
          : t.agent.view.live.working);

  const composerRef = useRef<AgentViewComposerHandle>(null);

  const agentCommands = state?.commands;
  const agentCommandNames = state?.slashCommands;
  const terminalCommandNames = state?.terminalSlashCommands;
  const slashItems = useMemo(
    () => allCommands(agentCommands ?? [], agentCommandNames ?? [], terminalCommandNames ?? []),
    [agentCommands, agentCommandNames, terminalCommandNames],
  );
  // A typed `/command`: a panel, an action of the view, Claude Code's terminal — or sent.
  const routeCommand = (text: string) =>
    viewCommand(text, [...(agentCommandNames ?? []), ...(agentCommands ?? []).map((c) => c.name)], terminalCommandNames ?? []);
  // Claude Code's screens that only its terminal has: the pane switches to it,
  // on this conversation, and the command is typed there.
  const runInTerminal = (line: string) => {
    const r = msg().agentPanels.panels.terminalRun;
    toast.message(r.opening(line), { description: r.openingHint });
    void switchToTui(terminalId, { then: line });
  };
  const runViewCommand = (command: ViewCommand) => {
    if (command.kind === 'panel') return openPanel(command.panel, command.arg);
    if (command.kind === 'terminal') return runInTerminal(`/${command.name}${command.arg ? ` ${command.arg}` : ''}`);
    const v = msg().agentPanels.panels.viewActions;
    const name = basename(workDir) || 'conversation';
    switch (command.action) {
      case 'export':
        void (async () => {
          try {
            const path = await saveDialog({ defaultPath: `claude-${name}-${new Date().toISOString().slice(0, 10)}.md`, filters: [{ name: 'Markdown', extensions: ['md'] }] });
            if (!path) return;
            await writeFile(path, new TextEncoder().encode(conversationMarkdown(buildTurns(messages), `Claude — ${name}`)));
            toast.success(v.exportSaved, { description: path });
          } catch (e) {
            toast.error(v.exportFailed, { description: String(e) });
          }
        })();
        return;
      case 'copy': {
        const text = lastAnswer(buildTurns(messages), copyIndex(command.arg));
        if (!text) return void toast.message(v.nothingToCopy);
        void writeText(text).then(() => toast.success(v.copied));
        return;
      }
      case 'plan':
        void (async () => {
          await setPanePermissionMode(terminalId, 'plan');
          toast.message(v.planOn);
          if (command.arg) await sendPanePrompt(terminalId, { text: command.arg, images: [], files: [] });
        })();
        return;
      case 'exit':
        void closeGuiToShell(terminalId);
        return;
      case 'tasks':
        openWork(terminalId, 'tasks');
        return;
      case 'add-dir':
        void (async () => {
          const picked = command.arg || (await openDialog({ directory: true, multiple: false, defaultPath: workDir, title: v.addDirPick }));
          const dir = typeof picked === 'string' ? picked.trim().replace(/^["']|["']$/g, '') : '';
          if (!dir) return;
          if (!isAbsoluteDir(dir)) return void toast.error(v.addDirBad, { description: dir });
          try {
            await addPaneDir(terminalId, dir);
            toast.success(v.addDirAdded(dir));
          } catch (e) {
            toast.error(v.addDirBad, { description: String(e) });
          }
        })();
        return;
      case 'release-notes':
        void openExternal(CLAUDE_CODE_CHANGELOG).catch(() => {});
        return;
      case 'feedback':
        void openExternal(CLAUDE_CODE_ISSUES).catch(() => {});
        return;
    }
  };
  // For the conversation (a button under "/x isn't available"): steady, the latest of both.
  const viewCommandRef = useRef<{ run: (c: ViewCommand) => void; route: (text: string) => ViewCommand | null }>({ run: () => {}, route: () => null });
  useEffect(() => {
    viewCommandRef.current = { run: runViewCommand, route: routeCommand };
  });
  const viewCommands = useMemo(
    () => ({ run: (c: ViewCommand) => viewCommandRef.current.run(c), route: (text: string) => viewCommandRef.current.route(text) }),
    [],
  );
  // The line under the composer (Settings > Agents > Agent view, or the header's button).
  const statusBarOn = useAppStore((s) => s.settings?.terminal?.agentViewStatusBar ?? true);
  // Long lines of code blocks wrap (Settings > Agents > Agent view), else scroll sideways.
  const wrapCode = useAppStore((s) => s.settings?.terminal?.agentViewWrapCode ?? true);
  const statusItemsSetting = useAppStore((s) => s.settings?.terminal?.agentViewStatusItems);
  const statusItems = useMemo(() => statusItemsOf(statusItemsSetting), [statusItemsSetting]);

  // Copy / edit / rewind a prompt of yours (`rewind.ts`). Rewinding stops a
  // turn under way: asked first.
  const busyRef = useRef(busy);
  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);
  const turnActions = useMemo<TurnActions>(() => {
    const okToStop = async () =>
      !busyRef.current || (await ask(msg().agent.view.rewindConfirm, { title: msg().agent.view.rewindTitle, kind: 'warning' }));
    return {
      copy: (text) => void writeText(text),
      edit: async (messageId, text) => {
        if (!(await okToStop())) return false;
        return editPrompt(terminalId, messageId, text);
      },
      rewind: (messageId, mode: RewindMode) => {
        void (async () => {
          if (!(await okToStop())) return;
          const text = await rewindPrompt(terminalId, messageId, mode);
          if (text !== null) setComposerText(terminalId, text);
        })();
      },
    };
  }, [terminalId]);
  useEffect(() => {
    const onFocus = (e: Event) => {
      if ((e as CustomEvent).detail?.terminalId === terminalId) composerRef.current?.focus();
    };
    window.addEventListener(AGENT_VIEW_FOCUS_EVENT, onFocus);
    return () => window.removeEventListener(AGENT_VIEW_FOCUS_EVENT, onFocus);
  }, [terminalId]);
  useEffect(() => {
    if (active) composerRef.current?.focus();
  }, [active]);
  // MCP tools with their own interface (MCP Apps), drawn under their steps.
  const mcpApps = state?.mcpApps;
  const mcpAppsValue = useMemo(() => ({ paneKey: terminalId, apps: mcpApps ?? {} }), [terminalId, mcpApps]);
  // Find in the conversation (Ctrl+F in a GUI pane: `openFindInActiveTerminal`).
  const [finding, setFinding] = useState(false);
  useEffect(() => {
    const onFind = (e: Event) => {
      if ((e as CustomEvent).detail?.terminalId === terminalId) setFinding(true);
    };
    window.addEventListener(AGENT_VIEW_FIND_EVENT, onFind);
    return () => window.removeEventListener(AGENT_VIEW_FIND_EVENT, onFind);
  }, [terminalId]);
  // Copy on select, as in the terminal (Settings > Terminal: Copy on
  // select): text selected in the conversation goes to the clipboard when
  // the mouse is released — only for a selection this gesture made (a drag,
  // a double / triple click), never the one left from before a refocus, and
  // never a selection in a field (the composer is being edited).
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let pressed: { x: number; y: number } | null = null;
    const onDown = (e: MouseEvent) => {
      pressed = e.button === 0 ? { x: e.clientX, y: e.clientY } : null;
    };
    const onUp = (e: MouseEvent) => {
      const from = pressed;
      pressed = null;
      if (e.button !== 0 || !from || !copyOnSelectEnabled()) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('textarea, input, [contenteditable="true"]')) return;
      const dragged = Math.hypot(e.clientX - from.x, e.clientY - from.y) > 4;
      if (!dragged && e.detail < 2) return;
      // A turn later: the selection settles after this mouseup.
      window.setTimeout(() => {
        const sel = window.getSelection();
        const text = sel?.toString() ?? '';
        if (!text.trim() || !sel?.anchorNode || !root.contains(sel.anchorNode)) return;
        void writeText(text).catch(() => {});
      }, 0);
    };
    root.addEventListener('mousedown', onDown);
    document.addEventListener('mouseup', onUp, true);
    return () => {
      root.removeEventListener('mousedown', onDown);
      document.removeEventListener('mouseup', onUp, true);
    };
  }, []);

  // Typing in the active pane's view while no field has the focus (after a
  // click in the conversation, say) writes into its composer, at its caret.
  // Pasting too, text or images: Ctrl+V (⌘V) gives the field the focus
  // before the browser pastes, so the paste lands in it as if made there; a
  // paste that still reaches the page (the Edit menu) is passed to it.
  useEffect(() => {
    if (!active) return;
    // The view takes the keys or the paste: no field focused, the focus in
    // this view or on nothing, and no dialog or menu open over the window.
    const ours = () => {
      const el = document.activeElement as HTMLElement | null;
      const editable = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
      if (editable) return false;
      const root = rootRef.current;
      if (!root || (el && el !== document.body && !root.contains(el))) return false;
      return !document.querySelector('[role="dialog"][data-state="open"], [role="menu"][data-state="open"]');
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.altKey) return;
      const paste = (e.ctrlKey || e.metaKey) && (e.code === 'KeyV' || e.key.toLowerCase() === 'v');
      if (!paste && (e.ctrlKey || e.metaKey || e.key.length !== 1)) return;
      if (!ours()) return;
      if (paste) {
        composerRef.current?.focus();
        return;
      }
      e.preventDefault();
      composerRef.current?.typeText(e.key);
    };
    const onPaste = (e: ClipboardEvent) => {
      if (e.defaultPrevented || !e.clipboardData || !ours()) return;
      e.preventDefault();
      composerRef.current?.paste(e.clipboardData);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('paste', onPaste);
    };
  }, [active]);

  // Stick to the bottom while the answer is written, unless you scrolled up.
  // The content keeps growing after a message lands (the history coming in,
  // code highlighted, images decoded, the composer growing under it), so
  // the scroller and its content are watched and brought back down while
  // stuck. Only a scroll *up* of yours unsticks it: growth alone used to
  // leave the view a little above the bottom and unstuck.
  const scrollRef = useRef<HTMLDivElement>(null);
  // Where you were reading in this pane, kept across switching panes and
  // tabs (the view is mounted again when it comes back): at the bottom,
  // or scrolled up to a place, which is given back.
  const scrollKey = `${terminalId}|${sessionId ?? ''}`;
  const [saved] = useState(() => SCROLL_MEMORY.get(scrollKey) ?? null);
  const scrollKeyRef = useRef(scrollKey);
  useEffect(() => {
    scrollKeyRef.current = scrollKey;
  }, [scrollKey]);
  const stuck = useRef(saved ? saved.stuck : true);
  // How far from the bottom the view was before its own size changed: only
  // a view exactly at the bottom follows a taller or shorter composer.
  const gapBefore = useRef(saved && !saved.stuck ? Infinity : 0);
  const lastTop = useRef(0);
  // While set, the place to keep in sight as the content settles (code
  // highlighted, images decoded…); a scroll of yours drops it.
  const restoring = useRef<SavedScroll | null>(saved && !saved.stuck ? saved : null);
  // Until when that place is kept: the content settles within a moment of
  // coming back. Kept longer, it pulled the view back to an old place much
  // later — a line taken by the composer as you typed was enough.
  const restoringUntil = useRef(Infinity);
  useEffect(() => {
    restoringUntil.current = restoreDeadline();
  }, []);
  const restoreFrom = (at: SavedScroll | null | undefined) => {
    restoring.current = at ?? restoring.current;
    restoringUntil.current = restoreDeadline();
  };
  // The ↓ button's own state (`JumpToLatest`): shown or hidden as you
  // scroll, it must not draw the whole conversation again — that cost a
  // stutter right as a scroll up from the bottom began.
  const [initialJump] = useState(!!saved && !saved.stuck);
  const showJumpRef = useRef<(show: boolean) => void>(() => {});
  const toBottom = () => {
    const el = scrollRef.current;
    if (!el || !stuck.current) return;
    el.scrollTop = el.scrollHeight;
    lastTop.current = el.scrollTop;
  };
  const toSavedPlace = () => {
    const el = scrollRef.current;
    if (restoring.current && restoreExpired(restoringUntil.current)) restoring.current = null;
    const at = restoring.current;
    if (!el || !at) return;
    const block = el.firstElementChild?.children[at.anchor] as HTMLElement | undefined;
    if (block) el.scrollTop += block.getBoundingClientRect().top - el.getBoundingClientRect().top - at.offset;
    else el.scrollTop = at.top;
    lastTop.current = el.scrollTop;
  };
  useLayoutEffect(() => {
    toSavedPlace();
    toBottom();
    const el = scrollRef.current;
    if (el) gapBefore.current = el.scrollHeight - el.scrollTop - el.clientHeight;
  }, [messages, busy, permissions.length]);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let height = el.clientHeight;
    const ro = new ResizeObserver(() => {
      // Shown again after being hidden (a hidden view loses its scroll):
      // back to where it was read.
      if (height === 0 && el.clientHeight > 0 && !stuck.current) restoreFrom(SCROLL_MEMORY.get(scrollKeyRef.current));
      if (restoring.current && restoreExpired(restoringUntil.current)) restoring.current = null;
      const resized = height > 0 && el.clientHeight > 0 && el.clientHeight !== height;
      height = el.clientHeight;
      // The view itself got taller or shorter (the composer took a line, or
      // gave one back): exactly at the bottom, it stays there; anywhere
      // else, the place read is left alone — whatever `stuck` says.
      if (resized && !restoring.current) {
        if (gapBefore.current <= BOTTOM_EPSILON) {
          el.scrollTop = el.scrollHeight;
          lastTop.current = el.scrollTop;
        }
        gapBefore.current = el.scrollHeight - el.scrollTop - el.clientHeight;
        return;
      }
      toSavedPlace();
      toBottom();
      gapBefore.current = el.scrollHeight - el.scrollTop - el.clientHeight;
    });
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, []);
  // Coming back to this pane (or this mode): at the bottom if you were, else where you were.
  useEffect(() => {
    if (active && !stuck.current) restoreFrom(SCROLL_MEMORY.get(scrollKeyRef.current));
    if (active)
      requestAnimationFrame(() => {
        toSavedPlace();
        toBottom();
      });
  }, [active]);
  /** Remember where this pane is read (the first block in sight, and how far it is from the top). */
  const remember = () => {
    const el = scrollRef.current;
    if (!el) return;
    if (stuck.current) {
      SCROLL_MEMORY.set(scrollKeyRef.current, { stuck: true, anchor: 0, offset: 0, top: 0 });
      return;
    }
    const top = el.getBoundingClientRect().top;
    const blocks = Array.from(el.firstElementChild?.children ?? []) as HTMLElement[];
    const anchor = Math.max(0, blocks.findIndex((b) => b.getBoundingClientRect().bottom > top));
    const offset = blocks[anchor] ? blocks[anchor].getBoundingClientRect().top - top : 0;
    SCROLL_MEMORY.set(scrollKeyRef.current, { stuck: false, anchor, offset, top: el.scrollTop });
  };
  const rememberFrame = useRef(0);
  // A scroll of yours: the place to give back is now wherever you go.
  const userScrolls = () => {
    restoring.current = null;
  };
  /**
   * You scroll up (wheel, keys, touch, the scrollbar): the view lets go of
   * the bottom at once — before the scroll even lands. Waiting for the
   * scroll to say so lost against an answer being written: a wheel's first
   * small steps stayed "near the bottom", and the next words pulled the
   * view back down, again and again.
   */
  const letGo = () => {
    restoring.current = null;
    stuck.current = false;
  };
  const dragging = useRef(false);
  const nudgeFrame = useRef(0);
  const nudgeTimer = useRef(0);
  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    // WebKit: the blurred surfaces scrolled with the conversation keep the
    // blur of where they were drawn (or none) — their backdrop is not taken
    // again as the scroll moves them. A filter that changes (`data-av-nudge`,
    // `styles/webkit-backdrop.css`) makes it take it again: on each frame of
    // a scroll, and once more when it stops.
    if (document.documentElement.dataset.webkit !== undefined) {
      const nudge = () => {
        el.dataset.avNudge = el.dataset.avNudge === '1' ? '0' : '1';
      };
      cancelAnimationFrame(nudgeFrame.current);
      nudgeFrame.current = requestAnimationFrame(nudge);
      window.clearTimeout(nudgeTimer.current);
      nudgeTimer.current = window.setTimeout(nudge, 160);
    }
    const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
    gapBefore.current = gap;
    // Back at the very bottom (by your own scroll, or the jump): it follows again.
    if (gap <= BOTTOM_EPSILON + 2) {
      stuck.current = true;
      restoring.current = null;
    } else if (el.scrollTop < lastTop.current - 2 || dragging.current) stuck.current = false;
    lastTop.current = el.scrollTop;
    showJumpRef.current(gap >= 80);
    cancelAnimationFrame(rememberFrame.current);
    rememberFrame.current = requestAnimationFrame(remember);
  };
  const jump = () => {
    const el = scrollRef.current;
    if (!el) return;
    restoring.current = null;
    stuck.current = true;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  };

  const rootRef = useRef<HTMLDivElement>(null);
  // Paths and links under the pointer: the terminal's panel (Open, Open
  // folder, Copy) and Ctrl+click (`agentLinkHover.ts`).
  const workDirRef = useRef(workDir);
  useEffect(() => {
    workDirRef.current = workDir;
  }, [workDir]);
  // The files the conversation read or wrote: where a bare name is looked up first.
  const touched = useMemo(() => touchedFiles(messages), [messages]);
  const touchedRef = useRef(touched);
  useEffect(() => {
    touchedRef.current = touched;
  }, [touched]);
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    // A path also opens in the workspace's Files tab.
    // A file named without a path the disk places: looked up among the
    // conversation's files, then the project's (`fileLookup.ts`).
    const lookup = async (raw: string) => {
      const dir = workDirRef.current || undefined;
      const touched = touchedRef.current;
      const path = findFile(raw, touched, dir, null) ?? findFile(raw, touched, dir, await projectIndex(dir));
      const native = path ? await resolveCandidate(path, dir) : null;
      return native && (await pathExists(native)) ? native : null;
    };
    return attachLinkHover(
      el,
      () => workDirRef.current || undefined,
      (link) =>
        link.kind === 'path'
          ? [{ label: msg().agentPanels.files.showInFiles, icon: 'panel', run: () => openWork(terminalId, 'files', { file: link.target }) }]
          : [],
      lookup,
    );
  }, [terminalId]);
  const paneWidth = useWidth(rootRef);
  const panelOpen = useSideAreaStore((st) => st.open);
  const side = usePaneSide(terminalId);
  // A narrow pane: the panel goes over the conversation, closed by default.
  // Zoomed in, the conversation has less room: the threshold follows.
  const narrowPane = paneWidth > 0 && paneWidth / zoom < 780;
  // The activity panel: a column beside the conversation, or a card over the
  // view in a narrow pane and while the workspace is open.
  const infoCard = narrowPane || side.work;
  const showPanel = infoCard ? side.info : panelOpen;
  const workFull = side.work && side.full && !narrowPane;

  const viewCombo = comboLabelFor('agent.view', keybindings);
  const workspaceCombo = comboLabelFor('agent.workspace', keybindings);
  // Ctrl+C, as in Claude Code's terminal: the first one stops the turn (or
  // clears the composer), a second one within a second quits — the GUI agent
  // stops and the pane's shell shows again. With text selected it copies.
  const [exitArmedAt, setExitArmedAt] = useState<number | null>(null);
  useEffect(() => {
    if (exitArmedAt === null) return;
    const timer = window.setTimeout(() => setExitArmedAt(null), CTRL_C_WINDOW_MS);
    return () => window.clearTimeout(timer);
  }, [exitArmedAt]);
  const onCtrlC = (e: React.KeyboardEvent | KeyboardEvent) => {
    if (e.defaultPrevented || !e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'c') return;
    const field = e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement ? e.target : null;
    const selected = field ? field.selectionStart !== field.selectionEnd : !!window.getSelection()?.toString();
    if (selected) return; // copy
    e.preventDefault();
    e.stopPropagation();
    if (exitArmedAt !== null && Date.now() - exitArmedAt < CTRL_C_WINDOW_MS) {
      setExitArmedAt(null);
      void closeGuiToShell(terminalId);
      return;
    }
    if (busy) void interruptPaneAgent(terminalId);
    else if (field && field.value) setComposerText(terminalId, '');
    setExitArmedAt(Date.now());
  };

  // Outside the composer too: after a click in the conversation the focus
  // is on nothing (the page), and the keys do not go through the view — the
  // active pane takes them then. Not from another field, a dialog or a menu.
  const onCtrlCRef = useRef(onCtrlC);
  useEffect(() => {
    onCtrlCRef.current = onCtrlC;
  });
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      if (el && el !== document.body) return; // in the view: its own handler; elsewhere: not ours
      if (document.querySelector('[role="dialog"][data-state="open"], [role="menu"][data-state="open"]')) return;
      onCtrlCRef.current(e);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active]);

  const modeValue: ModeValue = MODES.find((m) => m === (state?.permissionMode ?? 'default')) ?? MODES[0];
  const mode = { value: modeValue, ...t.agent.view.modes[modeValue] };
  const empty = messages.length === 0 && pane?.historyState !== 'loading';

  return (
    <AgentPaneContext.Provider value={terminalId}>
    <AgentCwdContext.Provider value={workDir}>
      <QuoteImageContext.Provider value={(image) => quoteImageInComposer(terminalId, image.src)}>
      <SubagentOpenerContext.Provider value={openSubagent}>
        <div
          ref={rootRef}
          data-agent-view={terminalId}
          onKeyDownCapture={onCtrlC}
          // Drops attach to the composer (`pasteDroppedPaths`).
          data-agent-bar={terminalId}
          data-av-surfaces={surfaces.on || undefined}
          data-av-wrap-code={wrapCode || undefined}
          data-av-frosted={surfaces.frosted || undefined}
          className={cn(
            'agent-view absolute inset-0 z-10 flex flex-col outline-none',
            background === 'app' ? 'bg-background' : 'bg-terminal',
            font === 'terminal' ? 'font-mono' : 'font-sans',
          )}
          style={
            {
              '--agent-view-text': '14px',
              ...(Math.abs(rootZoom - 1) > 1e-3 ? { zoom: rootZoom } : {}),
              '--agent-view-leading': LEADING[lineHeight] ?? LEADING.normal,
              ...surfaces.vars,
              ...(font === 'terminal' && terminalFont ? { fontFamily: terminalFont } : {}),
            } as React.CSSProperties
          }
        >
          {/* Header: the view's controls, then the pane's (split, dock, close). */}
          <div className="flex h-10 shrink-0 items-center gap-2 border-b border-border/50 pr-1.5 pl-3 text-xs">
            <AgentProviderIcon provider="claude-code" plain />
            <span className="font-medium text-foreground">Claude</span>
            {state?.model && (
              <span className="truncate text-xs text-faint" title={state.model}>
                {(() => {
                  const option = currentModel(state);
                  return option ? modelName(option, state.models) : state.model;
                })()}
              </span>
            )}
            <span
              className={cn(
                'size-1.5 shrink-0 rounded-full',
                pane?.status === 'running'
                  ? busy
                    ? 'animate-pulse bg-st-agent'
                    : 'bg-st-done'
                  : pane?.status === 'starting'
                    ? 'animate-pulse bg-st-progress'
                    : 'bg-faint',
              )}
              title={pane ? t.agent.view.status[pane.status] : undefined}
            />
            {(mode.value === 'plan' || mode.value === 'acceptEdits') && (
              <span className="shrink-0 rounded-full bg-accent-text/12 px-2 py-0.5 text-[11px] font-medium text-primary" title={mode.hint}>
                {mode.label}
              </span>
            )}
            <ViewOptions
              terminalId={terminalId}
              zoom={zoom}
              width={width as AgentViewWidth}
              lineHeight={lineHeight}
              mode={mode.value}
              canSetMode={pane?.status === 'running'}
              exportMarkdown={() => conversationMarkdown(buildTurns(messages), `Claude — ${basename(workDir) || 'conversation'}`)}
              exportName={`claude-${basename(workDir) || 'conversation'}-${new Date().toISOString().slice(0, 10)}.md`}
            />
            <button
              type="button"
              onClick={() => patchTerminalSettings({ agentViewStatusBar: !statusBarOn })}
              className={cn(
                'grid size-7 shrink-0 place-items-center rounded-sm transition-colors hover:bg-surface-muted hover:text-foreground',
                statusBarOn ? 'text-primary' : 'text-muted-foreground',
              )}
              title={statusBarOn ? t.agent.view.statusBarHide : t.agent.view.statusBarShow}
              aria-label={t.agent.view.statusBar}
            >
              <Gauge className="size-3.5" />
            </button>
            {/* The view's three switches, named: what shows beside the
                conversation (the activity panel, the workspace), and the
                terminal — apart from the pane's own icons (split, dock,
                close) that follow. */}
            <span className="mx-0.5 h-4 w-px shrink-0 bg-border/70" aria-hidden />
            <button
              type="button"
              data-activity-toggle=""
              onClick={() => toggleInfo(terminalId, infoCard)}
              className={cn(
                'inline-flex h-7 shrink-0 items-center gap-1 rounded-sm px-2 text-xs transition-colors hover:bg-surface-muted hover:text-foreground',
                showPanel ? 'bg-surface-muted text-foreground' : 'text-muted-foreground',
              )}
              title={showPanel ? t.agent.view.activityHide : t.agent.view.activityShow}
              aria-pressed={showPanel}
            >
              <ListChecks className="size-3.5" />
              {t.agent.view.activity}
            </button>
            <button
              type="button"
              onClick={() => toggleWork(terminalId)}
              className={cn(
                'inline-flex h-7 shrink-0 items-center gap-1 rounded-sm px-2 text-xs transition-colors hover:bg-surface-muted hover:text-foreground',
                side.work ? 'bg-surface-muted text-foreground' : 'text-muted-foreground',
              )}
              title={side.work ? t.agent.view.workspaceHide : t.agent.view.workspaceShow(workspaceCombo)}
              aria-pressed={side.work}
            >
              <PanelRight className="size-3.5" />
              {t.agent.view.workspace}
              {!side.work && side.tabs.length > 0 && (
                <span className="rounded-full bg-accent px-1.5 text-[10px] leading-4 text-foreground tabular-nums">{side.tabs.length}</span>
              )}
            </button>
            <button
              type="button"
              onClick={onShowTerminal}
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-sm px-2 text-xs text-muted-foreground transition-colors hover:bg-surface-muted hover:text-foreground"
              title={t.agent.view.continueInTerminal(viewCombo)}
            >
              <SquareTerminal className="size-3.5" />
              {t.agent.view.terminal}
            </button>
            {paneActions && (
              <div className="flex shrink-0 items-center gap-0.5 border-l border-border/60 pl-1.5">{paneActions}</div>
            )}
          </div>

          <div className="relative flex min-h-0 flex-1" style={zoom !== 1 ? { zoom } : undefined}>
            <QuoteSelection scrollerRef={scrollRef} onQuote={(text) => quoteInComposer(terminalId, text)} />
            {finding && (
              <ConversationFind
                scrollerRef={scrollRef}
                onClose={() => {
                  setFinding(false);
                  composerRef.current?.focus();
                }}
              />
            )}
            {/* A size container: the cards over the composer are sized from its height (`cqh`). */}
            <div className={cn('flex min-w-0 flex-1 flex-col [container-type:size]', workFull && 'hidden')}>
              <div
                ref={scrollRef}
                data-av-scroller=""
                onScroll={onScroll}
                onWheel={(e) => (e.deltaY < 0 ? letGo() : userScrolls())}
                onPointerDown={(e) => {
                  userScrolls();
                  // On the scrollbar (the scroller itself, not its content): a drag of yours.
                  if (e.target === e.currentTarget) dragging.current = true;
                }}
                onPointerUp={() => {
                  dragging.current = false;
                }}
                onPointerCancel={() => {
                  dragging.current = false;
                }}
                onKeyDown={(e) => {
                  if (['ArrowUp', 'PageUp', 'Home'].includes(e.key) || (e.key === ' ' && e.shiftKey)) letGo();
                  else userScrolls();
                }}
                onTouchStart={userScrolls}
                onTouchMove={letGo}
                className="relative min-h-0 flex-1 overflow-y-auto"
              >
                <div className={cn('mx-auto flex w-full flex-col gap-6 px-5 pt-6 pb-4', column)}>
                  {pane?.historyState === 'loading' && (
                    <div className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
                      <Loader2 className="size-4 animate-spin" /> {t.agent.view.loading}
                    </div>
                  )}
                  {empty && (
                    <div className="flex flex-col items-center gap-3 py-16 text-center">
                      <span className="grid size-11 place-items-center rounded-lg bg-accent-text/12">
                        <ClaudeLogo className="size-6" />
                      </span>
                      <p className="font-display text-lg font-semibold tracking-tight text-foreground">{t.agent.view.emptyTitle}</p>
                      <p className="max-w-sm text-sm text-muted-foreground">
                        {t.agent.view.worksIn.before}
                        <span className="font-mono text-xs">{workDir || t.agent.view.worksIn.thisFolder}</span>
                        {t.agent.view.worksIn.after}
                      </p>
                    </div>
                  )}
                  <TurnActionsContext.Provider value={turnActions}>
                    <ViewCommandContext.Provider value={viewCommands}>
                      <RunningTasksContext.Provider value={runningByTool}>
                        <McpAppsContext.Provider value={mcpAppsValue}>
                          <ConversationTurns messages={messages} live={busy} subagents={state?.subagents ?? {}} />
                        </McpAppsContext.Provider>
                      </RunningTasksContext.Provider>
                    </ViewCommandContext.Provider>
                  </TurnActionsContext.Provider>
                  {(state?.queue ?? []).map((q) => (
                    <QueuedRow
                      key={q.uuid}
                      text={q.text}
                      images={q.images.length}
                      onSendNow={() => void sendQueuedNow(terminalId, q.uuid)}
                      onTakeBack={() =>
                        void takeBackQueued(terminalId, q.uuid).then((text) => {
                          if (text !== null) setComposerText(terminalId, text);
                        })
                      }
                    />
                  ))}
                  {busy && permissions.length === 0 && (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <span className="relative flex size-2.5">
                        <span className="absolute inline-flex size-full animate-ping rounded-full bg-accent-text/50" />
                        <span className="relative inline-flex size-2.5 rounded-full bg-accent-text" />
                      </span>
                      <Shimmer as="span" className="text-sm">{`${liveLabel}…`}</Shimmer>
                      <span className="font-mono text-xs text-faint">{formatElapsed(elapsed)}</span>
                      <span className="text-xs text-faint">{t.agent.view.escToStop}</span>
                    </div>
                  )}
                  {!busy && state?.lastResult?.isError && (
                    <div className="flex items-start gap-2 rounded-md border border-st-blocked/30 bg-st-blocked/10 px-3 py-2 text-xs text-st-blocked">
                      <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
                      <span className="whitespace-pre-wrap">
                        {state.lastResult.text || t.agent.view.turnError(state.lastResult.subtype)}
                      </span>
                    </div>
                  )}
                  {pane?.status === 'exited' && pane.error && (
                    <div className="space-y-2 rounded-md border border-st-blocked/30 bg-st-blocked/10 px-3 py-2.5 text-xs">
                      <p className="flex items-center gap-1.5 font-medium text-st-blocked">
                        <TriangleAlert className="size-3.5" /> {t.agent.view.stopped}
                      </p>
                      <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-xs text-muted-foreground">
                        {pane.error}
                      </pre>
                      <button
                        type="button"
                        onClick={() => void startPaneAgent(terminalId)}
                        className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-foreground hover:bg-accent"
                      >
                        <RotateCcw className="size-3" /> {t.agent.view.startAgain}
                      </button>
                    </div>
                  )}
                </div>
                {/* Out of the flow (a zero-height sticky line): shown, it must not
                    make the conversation taller — gone at the bottom, it took 40
                    pixels with it and the view jumped up. */}
                <div className="pointer-events-none sticky bottom-3 h-0">
                  <JumpToLatest initial={initialJump} setterRef={showJumpRef} onJump={jump} label={t.agent.view.scrollLatest} />
                </div>
              </div>

              <div className={cn('mx-auto flex w-full shrink-0 flex-col gap-2 px-5 pt-1 pb-4', column)}>
                {permissions.map((request) => (
                  <PermissionCard key={request.requestId} paneKey={terminalId} request={request} />
                ))}
                {nativePanel && state && (
                  <NativePanelView
                    paneKey={terminalId}
                    panel={nativePanel}
                    arg={panelArg}
                    state={state}
                    onClose={() => {
                      setNativePanel(null);
                      composerRef.current?.focus();
                    }}
                    onInsert={(text) => {
                      setNativePanel(null);
                      setComposerText(terminalId, text);
                    }}
                    messages={messages}
                    onRewind={turnActions.rewind}
                  />
                )}
                {exitArmedAt !== null && (
                <p className="text-center text-xs text-muted-foreground" role="status">
                  {t.agent.view.ctrlCAgain.before}
                  <kbd className="kbd">Ctrl</kbd>+<kbd className="kbd">C</kbd>
                  {t.agent.view.ctrlCAgain.after}
                </p>
              )}
              <TaskListCard items={taskItems} working={busy} />
                <TasksStrip paneKey={terminalId} tasks={tasks} />
                <OwnAgentsStrip paneKey={terminalId} />
                <AgentViewComposer
                  ref={composerRef}
                  terminalId={terminalId}
                  agentName="Claude"
                  cwd={workDir}
                  working={busy}
                  locked={permissions.length > 0}
                  commands={slashItems}
                  onPanel={openPanel}
                  route={routeCommand}
                  onCommand={runViewCommand}
                  queued={state?.queue.length ?? 0}
                  agents={state?.agents ?? NO_AGENTS}
                  onSideChat={(question) => openSideChatTab(terminalId, question)}
                  suggestion={state?.suggestion ?? null}
                  onTakeBackQueue={async () => {
                    const texts: string[] = [];
                    for (const q of useAgentGuiStore.getState().panes[terminalId]?.state.queue ?? []) {
                      const text = await takeBackQueued(terminalId, q.uuid);
                      if (text !== null) texts.push(text);
                    }
                    return texts.length > 0 ? texts.join('\n') : null;
                  }}
                  status={
                    statusBarOn && state ? (
                      <StatusBar
                        paneKey={terminalId}
                        state={state}
                        cwd={workDir}
                        items={statusItems}
                        onItems={(next) => patchTerminalSettings({ agentViewStatusItems: next })}
                        onPanel={openPanel}
                      />
                    ) : undefined
                  }
                />
              </div>
            </div>
            {side.work && (
              <AgentWorkspace
                paneKey={terminalId}
                state={state}
                messages={messages}
                busy={busy}
                cwd={workDir}
                sessionId={state?.sessionId ?? sessionId ?? null}
                overlay={narrowPane}
                rowWidth={paneWidth / zoom}
                zoom={zoom}
              />
            )}
            {showPanel && state && (
              <AgentSideArea paneKey={terminalId} state={state} messages={messages} busy={busy} cwd={workDir} card={infoCard} />
            )}
          </div>
          <ImageLightbox />
        </div>
      </SubagentOpenerContext.Provider>
      </QuoteImageContext.Provider>
    </AgentCwdContext.Provider>
    </AgentPaneContext.Provider>
  );
}

/**
 * How the conversation looks, from the view itself (CORT-66): this pane's
 * zoom, the column width and the line spacing (Settings > Agents, for every
 * pane), and the session's permission mode — kept out of the composer's
 * bar, where it took room under every message for a choice made once.
 */
function ViewOptions({
  terminalId,
  zoom,
  width,
  lineHeight,
  mode,
  canSetMode,
  exportMarkdown,
  exportName,
}: {
  terminalId: string;
  zoom: number;
  width: AgentViewWidth;
  lineHeight: AgentViewLineHeight;
  mode: string;
  canSetMode: boolean;
  /** The conversation as Markdown (`conversationExport.ts`). */
  exportMarkdown: () => string;
  exportName: string;
}) {
  const t = useT();
  const o = t.agent.view.options;
  const keybindings = useAppStore((s) => s.settings?.terminal?.keybindings);
  const zoomIn = comboLabelFor('terminal.zoomIn', keybindings);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="ml-auto grid size-7 shrink-0 place-items-center rounded-sm text-muted-foreground transition-colors hover:bg-surface-muted hover:text-foreground data-[state=open]:text-primary"
          title={o.title}
          aria-label={o.title}
        >
          <SlidersHorizontal className="size-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 space-y-3 p-3 text-xs">
        <div className="space-y-1.5">
          <p className="font-medium text-foreground">{o.zoom}</p>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => adjustAgentViewZoom(terminalId, -1)}
              className="grid size-7 place-items-center rounded-md border border-border hover:bg-accent"
              aria-label={o.zoomOut}
            >
              <Minus className="size-3.5" />
            </button>
            <span className="w-12 text-center font-mono text-xs tabular-nums">{Math.round(zoom * 100)}%</span>
            <button
              type="button"
              onClick={() => adjustAgentViewZoom(terminalId, 1)}
              className="grid size-7 place-items-center rounded-md border border-border hover:bg-accent"
              aria-label={o.zoomIn}
            >
              <Plus className="size-3.5" />
            </button>
            {zoom !== 1 && (
              <button type="button" onClick={() => resetAgentViewZoom(terminalId)} className="ml-1 text-xs text-primary hover:underline">
                {t.common.reset}
              </button>
            )}
          </div>
          <p className="text-xs text-faint">{o.thisPaneOnly(zoomIn)}</p>
        </div>
        <div className="space-y-1.5">
          <p className="font-medium text-foreground">{o.width}</p>
          <Segmented<AgentViewWidth>
            size="sm"
            value={width}
            onChange={(v) => patchTerminalSettings({ agentViewWidth: v })}
            options={[
              { value: 'narrow', label: o.narrow },
              { value: 'wide', label: o.wide },
              { value: 'full', label: o.full },
            ]}
          />
        </div>
        <div className="space-y-1.5">
          <p className="font-medium text-foreground">{o.lineSpacing}</p>
          <Segmented<AgentViewLineHeight>
            size="sm"
            value={lineHeight}
            onChange={(v) => patchTerminalSettings({ agentViewLineHeight: v })}
            options={[
              { value: 'compact', label: o.compact },
              { value: 'normal', label: o.normal },
              { value: 'relaxed', label: o.relaxed },
            ]}
          />
        </div>
        <div className="space-y-1">
          <p className="font-medium text-foreground">{o.permissions}</p>
          {!canSetMode && <p className="text-xs text-faint">{o.permissionsLater}</p>}
          {MODES.map((value) => ({ value, ...t.agent.view.modes[value] })).map((m) => (
            <button
              key={m.value}
              type="button"
              disabled={!canSetMode}
              onClick={() => void setPanePermissionMode(terminalId, m.value)}
              className="flex w-full items-start gap-2 rounded-md px-1.5 py-1 text-left hover:bg-accent disabled:pointer-events-none disabled:opacity-50"
            >
              <Check className={cn('mt-0.5 size-3.5 shrink-0 text-primary', m.value !== mode && 'invisible')} />
              <span className="flex flex-col">
                <span className={cn(m.value === mode && 'font-medium text-foreground')}>{m.label}</span>
                <span className="text-xs text-muted-foreground">{m.hint}</span>
              </span>
            </button>
          ))}
        </div>
        <div className="space-y-1.5 border-t border-border pt-3">
          <p className="font-medium text-foreground">{o.conversation}</p>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() =>
                void writeText(exportMarkdown())
                  .then(() => toast.success(o.copied))
                  .catch((e) => toast.error(o.copyFailed, { description: String(e) }))
              }
              className="rounded-md border border-border px-2 py-1 hover:bg-accent"
            >
              {o.copy}
            </button>
            <button
              type="button"
              onClick={() =>
                void (async () => {
                  const path = await saveDialog({ defaultPath: exportName, filters: [{ name: 'Markdown', extensions: ['md'] }] });
                  if (!path) return;
                  try {
                    await writeFile(path, new TextEncoder().encode(exportMarkdown()));
                    toast.success(o.saved, { description: path });
                  } catch (e) {
                    toast.error(o.saveFailed, { description: String(e) });
                  }
                })()
              }
              className="rounded-md border border-border px-2 py-1 hover:bg-accent"
            >
              {o.save}
            </button>
          </div>
          <p className="text-xs text-faint">{o.exportHint}</p>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/**
 * A prompt waiting in the agent's queue, as Claude Code shows one: in gray,
 * under the conversation, until the agent reads it. Send now makes room for
 * it at once; ✕ takes it back to the composer (while it is still unread).
 */
function QueuedRow({
  text,
  images,
  onSendNow,
  onTakeBack,
}: {
  text: string;
  images: number;
  onSendNow: () => void;
  onTakeBack: () => void;
}) {
  const q = useT().agent.view.queued;
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="max-w-[85%] rounded-2xl rounded-br-md border border-dashed border-border-strong px-4 py-2.5 text-sm whitespace-pre-wrap break-words text-muted-foreground opacity-80">
        {images > 0 && <span className="mb-1 block text-xs text-faint">{q.images(images)}</span>}
        <DictatedText text={text} />
      </div>
      <div className="flex items-center gap-1 text-[11px] text-faint">
        <span>{q.queued}</span>
        <span>·</span>
        <button
          type="button"
          onClick={onSendNow}
          className="rounded-sm px-1.5 py-0.5 text-accent-text hover:bg-accent"
          title={q.sendNowTitle}
        >
          {q.sendNow}
        </button>
        <button
          type="button"
          onClick={onTakeBack}
          className="grid size-5 place-items-center rounded-sm hover:bg-accent hover:text-foreground"
          title={q.takeBackTitle}
          aria-label={q.takeBack}
        >
          <X className="size-3" />
        </button>
      </div>
    </div>
  );
}

/** The ↓ button back to the latest message, with its own state (see `showJumpRef`). */
function JumpToLatest({
  initial,
  setterRef,
  onJump,
  label,
}: {
  initial: boolean;
  setterRef: { current: (show: boolean) => void };
  onJump: () => void;
  label: string;
}) {
  const [show, setShow] = useState(initial);
  useEffect(() => {
    setterRef.current = setShow;
  }, [setterRef]);
  if (!show) return null;
  return (
    <button
      type="button"
      onClick={onJump}
      className="pointer-events-auto absolute bottom-0 left-1/2 grid size-8 -translate-x-1/2 place-items-center rounded-full border border-border bg-card text-muted-foreground shadow-pop hover:text-foreground"
      aria-label={label}
    >
      <ArrowDown className="size-4" />
    </button>
  );
}
