import { useEffect, useRef } from 'react';
import { AGENT_COLOR_VAR, agentColor, type AgentColorKey } from '@/components/terminal/agentColors';
import { toast } from 'sonner';
import { msg } from '@/i18n';
import { registerTerminalWindowView, useAppStore } from '@/stores/appStore';
import { useTerminalLayoutStore } from '@/stores/terminalLayoutStore';
import { collectLeaves, tabsInScope } from '@/lib/terminalLayout';
import {
  decideAgentNotification,
  decideCommandNotification,
  resolveAgentNotifyPosition,
} from '@/components/terminal/settings/notificationPolicy';
import { onAgentTransitions, useTerminalAgentsStore } from '@/components/terminal/agentsStore';
import { agentEventOf, shouldAnnounce } from '@/components/terminal/agentPhase';
import { revealTerminal } from '@/components/terminal/agentInbox';
import { applyThemeMode } from '@/lib/theme';
import {
  onServiceLog,
  onServiceStatus,
  onServiceExit,
  onServicePorts,
  onScriptLog,
  onScriptStatus,
  onScriptExit,
  onGlobalScriptLog,
  onGlobalScriptStatus,
  onGlobalScriptExit,
  onDataChanged,
  getRunningServices,
  onShellExit,
  onTerminalState,
  sendOsNotification,
  onTerminalLayout,
} from '@/lib/tauri';
import { formatDuration, terminalDisplayName } from '@/lib/terminalNames';
import { bootTerminalRestore } from '@/lib/terminalRestore';
import { startTerminalSnapshotScheduler, storeTerminalSnapshots } from '@/lib/terminalSnapshots';
import { initTerminalThemeStore } from '@/stores/terminalThemeStore';
import { IS_TERMINAL_WINDOW, TERMINAL_WINDOW_ID } from '@/stores/terminalLayoutStore';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { startOrchestratorHost } from '@/lib/orchestratorHost';
import type { LogEntry } from '@/types';

/**
 * Terminals drawn in the Terminal window right now: every leaf of the tab on
 * screen (a split shows all of its panes at once), or the single maximised
 * one. Mirrors how `TerminalWindow` picks its active tab.
 */
function terminalWindowVisibleIds(): string[] {
  const win = useTerminalLayoutStore.getState().doc.window;
  const scoped = tabsInScope(win, win.scope);
  const tab = scoped.find((t) => t.id === win.activeTabId) ?? scoped[0] ?? null;
  if (!tab) return [];
  const leaves = collectLeaves(tab.layout);
  if (tab.maximizedLeafId) {
    const only = leaves.find((l) => l.id === tab.maximizedLeafId);
    return only ? [only.terminalId] : [];
  }
  return leaves.map((l) => l.terminalId);
}

/**
 * Which window owns a terminal's notifications. Both windows run this hook and
 * both receive `terminal-state`, so without this every command would notify
 * twice. The shared layout says where a terminal is shown; the other window
 * stays quiet about it.
 */
function ownsTerminal(terminalId: string): boolean {
  const doc = useTerminalLayoutStore.getState().doc;
  const surface = doc.surfaces[terminalId] ?? 'dock';
  // With a tab detached into `terminal-2`, both Terminal windows hold the
  // event: only the one the tab actually lives in speaks for it.
  if (IS_TERMINAL_WINDOW) {
    return (
      surface === 'window' &&
      (useTerminalLayoutStore.getState().windowIdOfTerminal(terminalId) ?? TERMINAL_WINDOW_ID) ===
        TERMINAL_WINDOW_ID
    );
  }
  // The main window also speaks for the Terminal window's terminals while
  // that window is closed — otherwise nobody would.
  return surface === 'dock' || doc.windowOpen !== true;
}

/**
 * Everything a CortX window needs at boot, shared by the main window and the
 * Terminal window: initial data loads, backend event listeners (services,
 * scripts, shells, shell integration, shared terminal layout, file watcher),
 * "seen" tracking on focus, and the light / dark mode.
 */
export function useAppBootstrap() {
  const { loadProjects, loadSettings, loadGlobalScripts, loadTagDefinitions, loadScriptsConfig, loadTools, loadAliases, loadStatusDefinitions, loadApps } = useAppStore();

  // Keep track of whether listeners are set up
  const listenersSetUp = useRef(false);

  // Terminal window: teach the store how to tell whether a terminal is on
  // screen here, so "finished while you weren't looking" means the same thing
  // in both windows (badges and notifications alike).
  useEffect(() => {
    if (!IS_TERMINAL_WINDOW) return;
    return registerTerminalWindowView({
      isVisible: (id) => terminalWindowVisibleIds().includes(id),
      visibleIds: terminalWindowVisibleIds,
    });
  }, []);

  // What the orchestrator asks of the windows (alpha, off by default).
  useEffect(() => startOrchestratorHost(), []);

  // Load initial data
  useEffect(() => {
    loadProjects();
    loadSettings();
    loadGlobalScripts();
    loadTagDefinitions();
    loadScriptsConfig();
    loadTools();
    loadAliases();
    loadStatusDefinitions();
    loadApps();

    // Shared terminal layout first (it decides which shells belong to this
    // window's dock), then the shells still alive in the backend.
    useTerminalLayoutStore
      .getState()
      .load()
      .finally(() =>
        useAppStore
          .getState()
          .loadShells()
          // Starting CortX must not start a terminal: this only tidies the
          // snapshots and reopens the Terminal window when it was up at the
          // last quit. The shells come back when terminal mode is entered.
          .then(() => bootTerminalRestore())
          .catch((e) => console.warn('Session restore failed', e))
      );
    useAppStore.getState().loadTerminalStates();

    // Check for running services on startup
    getRunningServices().then((serviceIds) => {
      const { updateServiceStatus } = useAppStore.getState();
      serviceIds.forEach((serviceId) => {
        updateServiceStatus(serviceId, 'running');
      });
    });
  }, [loadProjects, loadSettings, loadGlobalScripts, loadTagDefinitions, loadScriptsConfig, loadTools, loadAliases, loadStatusDefinitions, loadApps]);

  // Set up event listeners - only once
  useEffect(() => {
    // Prevent duplicate listener setup
    if (listenersSetUp.current) return;
    listenersSetUp.current = true;

    // Service listeners
    let unlistenServiceLog: (() => void) | undefined;
    let unlistenServiceStatus: (() => void) | undefined;
    let unlistenServiceExit: (() => void) | undefined;
    let unlistenServicePorts: (() => void) | undefined;
    // Script listeners
    let unlistenScriptLog: (() => void) | undefined;
    let unlistenScriptStatus: (() => void) | undefined;
    let unlistenScriptExit: (() => void) | undefined;
    // Global script listeners
    let unlistenGlobalScriptLog: (() => void) | undefined;
    let unlistenGlobalScriptStatus: (() => void) | undefined;
    let unlistenGlobalScriptExit: (() => void) | undefined;
    // Shell (integrated terminal tab) listener
    let unlistenShellExit: (() => void) | undefined;
    let unlistenTerminalState: (() => void) | undefined;
    // Agent notifications: an agent stopped on you, or finished its turn.
    // Read off what the agents publish themselves (see agentsStore); one
    // window per terminal speaks, like the command notifications.
    // The same event of the same terminal, once per cooldown (see shouldAnnounce).
    const lastAnnounced = new Map<string, number>();
    const unlistenAgentTransitions = onAgentTransitions((transitions, agents) => {
      const store = useAppStore.getState();
      const cfg = store.settings?.terminal;
      const { readyAt, firstSeen } = useTerminalAgentsStore.getState();
      const now = Date.now();
      for (const t of transitions) {
        // First sight (CortX starting, an agent found mid-session) is no event.
        const event = agentEventOf(t);
        if (!event) continue;
        if (!ownsTerminal(t.terminalId)) continue;
        const key = `${t.terminalId}:${event}`;
        if (!shouldAnnounce(now, { readyAt, firstSeenAt: firstSeen.get(t.terminalId), lastAnnouncedAt: lastAnnounced.get(key) })) {
          continue;
        }
        const decision = decideAgentNotification(cfg, {
          event,
          inView: store.isTerminalInView(t.terminalId),
          windowFocused: typeof document === 'undefined' || document.hasFocus(),
        });
        if (!decision) continue;
        lastAnnounced.set(key, now);
        const agent = agents.get(t.terminalId);
        const { name, projectName } = terminalDisplayName(t.terminalId, store);
        const title = `${agent?.name || name}${projectName ? ` · ${projectName}` : ''}`;
        const words = msg().lib.notifications;
        const body =
          event === 'needs-you'
            ? agent?.needsInput === 'question'
              ? words.asksYou
              : words.needsPermission(agent?.pendingTool || null)
            : agent?.lastReply || words.agentDone;
        if (decision.toast) {
          (event === 'needs-you' ? toast.warning : toast.message)(title, {
            description: body,
            position: resolveAgentNotifyPosition(cfg),
            action: { label: words.open, onClick: () => revealTerminal(t.terminalId) },
          });
        }
        if (decision.system) sendOsNotification(title, body, t.terminalId).catch(() => {});
      }
    });
    let unlistenTerminalLayout: (() => void) | undefined;
    // A click on one of this window's system notifications (Windows): the
    // window is brought to the front by the backend; the terminal into view here.
    let unlistenNotificationClick: (() => void) | undefined;
    // Data change listener (file watcher)
    let unlistenDataChanged: (() => void) | undefined;
    let isCancelled = false;

    const setupListeners = async () => {
      // Service event listeners
      unlistenServiceLog = await onServiceLog((payload) => {
        if (isCancelled) return;
        const { appendServiceLog } = useAppStore.getState();
        const logEntry: LogEntry = {
          timestamp: new Date().toISOString(),
          stream: payload.stream,
          content: payload.content,
        };
        appendServiceLog(payload.serviceId, logEntry);
      });

      unlistenServiceStatus = await onServiceStatus((payload) => {
        if (isCancelled) return;
        const { updateServiceStatus } = useAppStore.getState();
        updateServiceStatus(payload.serviceId, payload.status, payload.pid, payload.activeMode, payload.activeArgPreset);
      });

      unlistenServiceExit = await onServiceExit((payload) => {
        if (isCancelled) return;
        console.log(`Service ${payload.serviceId} exited with code ${payload.exitCode}`);
      });

      unlistenServicePorts = await onServicePorts((payload) => {
        if (isCancelled) return;
        const { updateServiceDetectedPorts } = useAppStore.getState();
        updateServiceDetectedPorts(payload.serviceId, payload.ports);
      });

      // Script event listeners
      unlistenScriptLog = await onScriptLog((payload) => {
        if (isCancelled) return;
        const { appendScriptLog } = useAppStore.getState();
        const logEntry: LogEntry = {
          timestamp: new Date().toISOString(),
          stream: payload.stream,
          content: payload.content,
        };
        appendScriptLog(payload.scriptId, logEntry);
      });

      unlistenScriptStatus = await onScriptStatus((payload) => {
        if (isCancelled) return;
        const { updateScriptStatus } = useAppStore.getState();
        updateScriptStatus(payload.scriptId, payload.status, payload.pid);
      });

      unlistenScriptExit = await onScriptExit((payload) => {
        if (isCancelled) return;
        console.log(`Script ${payload.scriptId} exited with code ${payload.exitCode}, success: ${payload.success}`);
        const { setScriptExitResult } = useAppStore.getState();
        setScriptExitResult(payload.scriptId, payload.exitCode, payload.success);
      });

      // Global script event listeners
      unlistenGlobalScriptLog = await onGlobalScriptLog((payload) => {
        if (isCancelled) return;
        const { appendGlobalScriptLog } = useAppStore.getState();
        const logEntry: LogEntry = {
          timestamp: new Date().toISOString(),
          stream: payload.stream,
          content: payload.content,
        };
        appendGlobalScriptLog(payload.scriptId, logEntry);
      });

      unlistenGlobalScriptStatus = await onGlobalScriptStatus((payload) => {
        if (isCancelled) return;
        const { updateGlobalScriptStatus } = useAppStore.getState();
        updateGlobalScriptStatus(payload.scriptId, payload.status, payload.pid);
      });

      unlistenGlobalScriptExit = await onGlobalScriptExit((payload) => {
        if (isCancelled) return;
        console.log(`Global script ${payload.scriptId} exited with code ${payload.exitCode}, success: ${payload.success}`);
        const { setGlobalScriptExitResult, updateExecutionRecordOnExit } = useAppStore.getState();
        setGlobalScriptExitResult(payload.scriptId, payload.exitCode, payload.success);
        updateExecutionRecordOnExit(payload.scriptId, payload.exitCode ?? null, payload.success);
      });

      unlistenShellExit = await onShellExit((payload) => {
        if (isCancelled) return;
        const { markShellExited } = useAppStore.getState();
        markShellExited(payload.shellId, payload.exitCode);
      });

      // Shell integration: cwd / running command / exit codes. What earns a
      // toast or an OS notification is decided by `notificationPolicy` — by
      // default only a failed command, in a terminal out of sight, that is not
      // one of the long-lived interactive programs.
      unlistenTerminalState = await onTerminalState((payload) => {
        if (isCancelled) return;
        const store = useAppStore.getState();
        const finished = store.applyTerminalState(payload);
        // Session restore reopens a terminal in its last directory.
        if (payload.cwd) useTerminalLayoutStore.getState().updateLeafCwd(payload.terminalId, payload.cwd);
        if (!finished) return;
        // One window per terminal, or the same command notifies twice.
        if (!ownsTerminal(payload.terminalId)) return;
        const windowFocused = typeof document === 'undefined' || document.hasFocus();
        const decision = decideCommandNotification(store.settings?.terminal, {
          command: finished.command,
          exitCode: finished.exitCode,
          durationMs: finished.durationMs,
          inView: finished.inView,
          windowFocused,
        });
        if (!decision) return;
        const { name, projectName } = terminalDisplayName(payload.terminalId, store);
        const title = projectName ? `${name} · ${projectName}` : name;
        const body = msg().lib.notifications.commandFinished(
          finished.command ?? msg().lib.notifications.command,
          decision.failed,
          String(finished.exitCode),
          formatDuration(finished.durationMs)
        );
        if (decision.toast) (decision.failed ? toast.error : toast.success)(title, { description: body });
        if (decision.system) sendOsNotification(title, body, payload.terminalId).catch(() => {});
      });

      unlistenNotificationClick = await listen<{ window: string; terminalId?: string | null }>('os-notification-activated', (e) => {
        if (isCancelled || e.payload.window !== getCurrentWindow().label || !e.payload.terminalId) return;
        revealTerminal(e.payload.terminalId);
      });

      // Shared terminal layout written by the other window.
      unlistenTerminalLayout = await onTerminalLayout((event) => {
        if (isCancelled) return;
        useTerminalLayoutStore.getState().applyRemote(event);
      });

      // File watcher: reload all data when external changes detected
      unlistenDataChanged = await onDataChanged(() => {
        if (isCancelled) return;
        const store = useAppStore.getState();
        store.loadProjects();
        store.loadGlobalScripts();
        store.loadTagDefinitions();
        store.loadSettings();
        store.loadTools();
        store.loadAliases();
        store.loadStatusDefinitions();
        store.loadApps();
      });
    };

    setupListeners();

    return () => {
      isCancelled = true;
      unlistenServiceLog?.();
      unlistenServiceStatus?.();
      unlistenServiceExit?.();
      unlistenServicePorts?.();
      unlistenScriptLog?.();
      unlistenScriptStatus?.();
      unlistenScriptExit?.();
      unlistenGlobalScriptLog?.();
      unlistenGlobalScriptStatus?.();
      unlistenGlobalScriptExit?.();
      unlistenShellExit?.();
      unlistenTerminalState?.();
      unlistenAgentTransitions();
      unlistenTerminalLayout?.();
      unlistenNotificationClick?.();
      unlistenDataChanged?.();
      listenersSetUp.current = false;
    };
  }, []);

  // The agent dot colours (`terminal.agentColor*`), published as CSS custom
  // properties on :root so every dot in this window follows the settings.
  const agentColors = useAppStore((s) => {
    const t = s.settings?.terminal;
    return `${t?.agentColorWorking ?? ''}|${t?.agentColorNeedsYou ?? ''}|${t?.agentColorDone ?? ''}|${t?.agentColorIdle ?? ''}`;
  });
  useEffect(() => {
    const [working, needsYou, done, idle] = agentColors.split('|');
    const stored: Record<AgentColorKey, string> = { working, needsYou, done, idle };
    const root = document.documentElement.style;
    for (const key of Object.keys(AGENT_COLOR_VAR) as AgentColorKey[]) {
      root.setProperty(AGENT_COLOR_VAR[key], agentColor(key, stored[key]));
    }
  }, [agentColors]);

  // Coming back to the window counts as "seen" for the tabs on screen.
  useEffect(() => {
    const onFocus = () => useAppStore.getState().markVisibleTerminalsSeen();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  // Main window: dock terminals use the terminal theme's palette too (the
  // Terminal window initialises the store itself, with the window chrome).
  useEffect(() => {
    if (IS_TERMINAL_WINDOW) return;
    return initTerminalThemeStore({ windowChrome: false });
  }, []);

  // Restore snapshots: this window serialises its own xterm buffers every
  // 30 s and once more when the app starts closing (the backend waits for it).
  useEffect(() => {
    const stop = startTerminalSnapshotScheduler();
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    listen('app-closing', () => {
      void storeTerminalSnapshots(true);
    }).then((u) => {
      if (cancelled) u();
      else unlisten = u;
    });
    return () => {
      cancelled = true;
      unlisten?.();
      stop();
    };
  }, []);

  // Light / dark mode follows the app settings (and the OS when "system").
  const themeMode = useAppStore((state) => state.settings?.appearance.theme);
  useEffect(() => {
    // Default to dark while settings load.
    if (!themeMode) {
      document.documentElement.classList.add('dark');
      return;
    }
    applyThemeMode(themeMode);
    if (themeMode !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyThemeMode('system');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [themeMode]);
}
