import { useInterfaceScaleSync } from '@/lib/interfaceScale';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { AppWindow, Bot, LayoutGrid, Loader2, Plus, Search, SlidersHorizontal, SquareTerminal } from 'lucide-react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Toaster } from '@/components/ui/sonner';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/EmptyState';
import { TitleBar } from '@/components/layout/TitleBar';
import { ScopeSwitcher } from '@/components/terminal/ScopeSwitcher';
import { SessionRail as SessionRailComponent } from '@/components/terminal/SessionRail';
import { CloseConfirmDialog as CloseConfirmDialogComponent } from '@/components/terminal/CloseConfirmDialog';
import { WindowTabStrip as WindowTabStripComponent } from '@/components/terminal/WindowTabStrip';
import { SplitTree } from '@/components/terminal/SplitTree';
import { TerminalPalette as TerminalPaletteComponent } from '@/components/terminal/TerminalPalette';
import { FindBar as FindBarComponent } from '@/components/terminal/FindBar';
import { TerminalThemeLayer as TerminalThemeLayerComponent, TerminalThemeRoot } from '@/components/terminal/theme/TerminalThemeLayer';
import { useTabSurfaces } from '@/components/terminal/useTabSurfaces';
import { ThemePicker as ThemePickerComponent } from '@/components/terminal/theme/ThemePicker';
import { ThemeStudio as ThemeStudioComponent } from '@/components/terminal/theme/ThemeStudio';
import { TerminalSettingsView } from '@/components/terminal/settings/TerminalSettingsView';
import { OPEN_TERMINAL_SETTINGS_EVENT, openTerminalSettingsPanel } from '@/components/terminal/settings/meta';
import { flushTerminalSettings } from '@/components/terminal/settings/useTerminalSettings';
import { initTerminalThemeStore } from '@/stores/terminalThemeStore';
import { TERMINAL_EVENTS, closeTabs, openNewTerminal } from '@/components/terminal/actions';
import { useItemMap, visibleTabOrder } from '@/components/terminal/model';
import { GridViewMenu, TerminalGrid, ZoomedBar } from '@/components/terminal/TerminalGrid';
import { AgentInboxMenu } from '@/components/terminal/AgentInboxMenu';
import { useTerminalGridStore } from '@/stores/terminalGridStore';
import { useTerminalAgentsStore } from '@/components/terminal/agentsStore';
import { comboLabelFor } from '@/lib/keybindings';
import { useTerminalFileDrop, useTerminalWheelZoom, useTerminalWindowShortcuts } from '@/components/terminal/useTerminalWindowShortcuts';
import { useAppBootstrap } from '@/hooks/useAppBootstrap';
import { useTerminalLayoutStore, TERMINAL_WINDOW_ID } from '@/stores/terminalLayoutStore';
import { useAppStore } from '@/stores/appStore';
import {
  collectLeaves,
  findLeaf,
  isAgentsScope,
  PRIMARY_TERMINAL_WINDOW,
  tabIsLocal,
  tabsInScope,
  terminalWindowName,
} from '@/lib/terminalLayout';
import { fitTerminal, focusTerminal, listTerminalSessionIds } from '@/lib/terminalSessions';
import { cn } from '@/lib/utils';
import { msg, useT } from '@/i18n';
import {
  hideTerminalWindow,
  openTerminalWindow,
  REVEAL_SIBLINGS_EVENT,
  siblingWindowsWithTabs,
} from '@/components/terminal/terminalWindows';
import { StopReadingButton } from '@/components/layout/StopReadingButton';
import { OpenOrchestratorButton } from '@/components/terminal/OrchestratorTab';
import { OtherWindowsMenu } from '@/components/terminal/OtherWindowsMenu';
import { restoreTerminalSessions } from '@/lib/terminalRestore';
import { DetachDropHint as DetachDropHintComponent } from '@/components/terminal/DetachDropHint';
import { SubshellBanner as SubshellBannerComponent } from '@/components/terminal/SubshellBanner';
import { bootstrapThemeStyle } from '@/lib/theme';
import {
  onTerminalScope,
  showMainWindow,
  takeTerminalWindowScope,
  takeTerminalWindowLaunch,
  onTerminalLaunch,
  getLaunchConfig,
} from '@/lib/tauri';
import { runLaunchConfig } from '@/lib/launchConfigs';
import { toast } from 'sonner';

// What the window holds besides its panes: each re-renders only when its own
// props or stores change, not on every focus change of the window (a pane
// switch re-renders the window; the theme studio alone took ~100 ms).
const SessionRail = memo(SessionRailComponent);
const CloseConfirmDialog = memo(CloseConfirmDialogComponent);
const WindowTabStrip = memo(WindowTabStripComponent);
const TerminalPalette = memo(TerminalPaletteComponent);
const FindBar = memo(FindBarComponent);
const TerminalThemeLayer = memo(TerminalThemeLayerComponent);
const ThemePicker = memo(ThemePickerComponent);
const ThemeStudio = memo(ThemeStudioComponent);
const DetachDropHint = memo(DetachDropHintComponent);
const SubshellBanner = memo(SubshellBannerComponent);

bootstrapThemeStyle();

/** Is this the window a tab lands in by default (`terminal`)? */
const IS_PRIMARY_WINDOW = TERMINAL_WINDOW_ID === PRIMARY_TERMINAL_WINDOW;
/** "Terminal" for the first window, "Terminal 2"… for a detached one. */
const WINDOW_NAME = terminalWindowName(TERMINAL_WINDOW_ID);

/**
 * Closing a Terminal window only hides it (the backend prevents the close),
 * so this webview keeps running. `self` says whether the user has hidden
 * *this* window: while it is hidden it must not put itself back into the
 * document's list of open windows — but while it is visible it must, because
 * the backend clears `windowOpen` whenever the first window is hidden, even
 * if a detached one is still up.
 */
const hidden = { self: false };

/**
 * The X of this window, the title bar's or the system's (Alt+F4, the red
 * button on a Mac).
 *
 * The first window only hides: its shells keep running, and it is where the
 * Terminal comes back. A detached one (`terminal-2`…) really closes (ticket
 * #53): its own tabs go with it — behind the usual confirmation when a
 * command runs in one of them — and the window is hidden once they are gone.
 * It used to hide with its tabs still in it, so it showed as open everywhere
 * and came back every time the Terminal was opened, with no way to be rid of
 * it short of closing its tabs one by one.
 */
async function closeThisWindow(): Promise<void> {
  if (!IS_PRIMARY_WINDOW) {
    const own = useTerminalLayoutStore.getState().doc.window.tabs.filter(tabIsLocal).map((t) => t.id);
    const subject = msg().terminal.window.closeWindowSubject(WINDOW_NAME, own.length);
    if (own.length > 0 && !(await closeTabs(own, subject))) return;
  }
  // Recorded before the window goes: `openWindows` is what the next start
  // reads to decide which Terminal windows to bring back.
  hidden.self = true;
  useTerminalLayoutStore.getState().markWindowClosed(TERMINAL_WINDOW_ID);
  if (IS_PRIMARY_WINDOW) await getCurrentWindow().close();
  else await hideTerminalWindow();
}

/**
 * Root of a Terminal window (DEV-13 P1). Since ticket #20 there can be
 * several: they share one document, each drawing the tabs whose `windowId`
 * is its own Tauri label.
 */
export function TerminalWindow() {
  const t = useT();
  const tw = t.terminal.window;
  useAppBootstrap();
  useTerminalWindowShortcuts();
  // What the tabs are made of (Settings > Tabs > Tab look).
  useTabSurfaces();
  // The interface's size and zoom (Settings > Appearance; the palette here,
  // Ctrl+= being the terminals' zoom). Terminals and agent views keep theirs.
  useInterfaceScaleSync();
  useTerminalWheelZoom();
  useTerminalFileDrop();
  const loaded = useTerminalLayoutStore((s) => s.loaded);
  // Session restore from the window itself (ticket #45). The main window
  // restores before it opens this one, but `cortx terminal` opens it from the
  // backend and nothing restored: every tab pointed at a shell of the previous
  // run and showed "Terminal not found". The call is shared with
  // `openTerminalWindow` (once per webview), shells that are alive are
  // skipped, and the backend hands back the same shell when two webviews
  // restore the same terminal. Tabs are drawn once it is done, so none mounts
  // a shell about to be replaced.
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    if (!loaded) return;
    let cancelled = false;
    void restoreTerminalSessions().then(() => {
      if (!cancelled) setRestored(true);
    });
    return () => {
      cancelled = true;
    };
  }, [loaded]);
  const ready = loaded && restored;
  const setScope = useTerminalLayoutStore((s) => s.setScope);
  const win = useTerminalLayoutStore((s) => s.doc.window);
  const items = useItemMap();
  const [paletteOpen, setPaletteOpen] = useState(false);
  // Terminal settings, full space (ticket #27): a panel that takes the content
  // area over, not a tab and no longer a dialog. See `TerminalSettingsView`.
  const [settingsOpen, setSettingsOpen] = useState(false);
  const closeSettings = useCallback(() => {
    // The controls save on a short debounce; closing must not drop the last one.
    flushTerminalSettings();
    setSettingsOpen(false);
  }, []);

  // Terminal theme drives the whole window (title bar, rail, panes,
  // wallpaper, opacity), like Warp. Returns its disposer.
  useEffect(() => initTerminalThemeStore({ windowChrome: true }), []);

  // The `window.palette` keybinding action (rebindable) and the palette's own
  // items reach the dialog through this event.
  useEffect(() => {
    const onToggle = () => setPaletteOpen((v) => !v);
    window.addEventListener(TERMINAL_EVENTS.palette, onToggle);
    return () => window.removeEventListener(TERMINAL_EVENTS.palette, onToggle);
  }, []);
  // Sessions rail (default) or tab strip: one or the other, never both.
  const tabsPlacement = useAppStore((s) => s.settings?.terminal.tabsPlacement ?? 'sidebar');

  useEffect(() => {
    document.title = IS_PRIMARY_WINDOW ? 'CortX Terminal' : `CortX ${WINDOW_NAME}`;
  }, []);

  // Which Terminal windows are up is part of the shared document, so the next
  // start brings every one of them back (ticket #20). The webview survives a
  // close (the backend hides the window instead of destroying it), hence the
  // focus listener: coming back up must put the window back in the list.
  const windowOpen = useTerminalLayoutStore((s) => s.doc.windowOpen);
  useEffect(() => {
    if (!loaded) return;
    const layout = useTerminalLayoutStore.getState();
    if (!hidden.self) layout.markWindowOpen(TERMINAL_WINDOW_ID);
    let unlistenFocus: (() => void) | undefined;
    let unlistenClose: (() => void) | undefined;
    let cancelled = false;
    const win = getCurrentWindow();
    win
      .onFocusChanged(({ payload: focused }) => {
        if (!focused) return;
        hidden.self = false;
        useTerminalLayoutStore.getState().markWindowOpen(TERMINAL_WINDOW_ID);
      })
      .then((u) => (cancelled ? u() : (unlistenFocus = u)));
    // Raw listener on purpose: `onCloseRequested` destroys the window when the
    // handler does not prevent it, and CortX only ever hides it. The backend
    // has already hidden the first window; a detached one it leaves to us.
    win
      .listen('tauri://close-requested', () => {
        if (!IS_PRIMARY_WINDOW) {
          void closeThisWindow();
          return;
        }
        hidden.self = true;
        useTerminalLayoutStore.getState().markWindowClosed(TERMINAL_WINDOW_ID);
      })
      .then((u) => (cancelled ? u() : (unlistenClose = u)));
    return () => {
      cancelled = true;
      unlistenFocus?.();
      unlistenClose?.();
    };
    // `windowOpen` is a dependency on purpose: see the repair below.
  }, [loaded, windowOpen]);

  // The first window brings its detached siblings up with it: on boot, and
  // every time the Terminal is opened again (`REVEAL_SIBLINGS_EVENT`). It
  // boots after session restore has respawned the shells (restore is what
  // opens it), so the siblings never attach to terminals that are gone.
  //
  // Every sibling that holds a tab, whether or not it was up last time: a
  // window closed with its X only hides, its shells keep running, and it used
  // to stay out of sight for the rest of the run. Only those with a tab
  // (ticket #37) — an emptied one would come back blank, and closes itself a
  // moment later anyway (see `hasOwnTabs` below).
  const revealedAtBoot = useRef(false);
  useEffect(() => {
    if (!ready || !IS_PRIMARY_WINDOW) return;
    const reveal = async () => {
      const labels = siblingWindowsWithTabs(useTerminalLayoutStore.getState().doc.window.tabs);
      if (labels.length === 0) return;
      for (const label of labels) {
        await openTerminalWindow(label).catch((e) => console.warn(`Could not reopen ${label}`, e));
      }
      // Each sibling took the focus as it came up; the Terminal that was
      // asked for is this one.
      await openTerminalWindow(PRIMARY_TERMINAL_WINDOW).catch(() => {});
    };
    if (!revealedAtBoot.current) {
      revealedAtBoot.current = true;
      void reveal();
    }
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    void getCurrentWindow()
      .listen(REVEAL_SIBLINGS_EVENT, () => void reveal())
      .then((u) => (cancelled ? u() : (unlisten = u)));
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [ready]);

  // Everything that asks for the settings — the palette entry, the title bar
  // button, the OSC 52 toast — goes through this one event, so none of them
  // has to know where the panel lives.
  useEffect(() => {
    const onOpen = () => setSettingsOpen(true);
    window.addEventListener(OPEN_TERMINAL_SETTINGS_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_TERMINAL_SETTINGS_EVENT, onOpen);
  }, []);

  // Ctrl+, toggles the settings panel — the shortcut that opens it closes it
  // again, like Ctrl+K on the palette. Not part of the rebindable registry
  // yet (`lib/keybindings.ts` has no `window.settings` action); the palette
  // entry is the discoverable way in.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return;
      if (e.key !== ',') return;
      e.preventDefault();
      if (settingsOpen) closeSettings();
      else setSettingsOpen(true);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settingsOpen, closeSettings]);

  // Coming back from the panel. The tree of terminals was only hidden, never
  // unmounted (see the render below), and `fit()` is a no-op on a box with no
  // size — so every pane still holds the size it had, and the PTYs were never
  // resized. Re-fitting anyway is what covers the window being resized while
  // the panel was up; two frames so the layout has settled first. Focus goes
  // back to the pane the user left, which `XtermView`'s `autoFocus` effect
  // cannot do on its own (it never re-ran: nothing about it changed).
  const settingsWasOpen = useRef(false);
  useEffect(() => {
    if (settingsOpen) {
      settingsWasOpen.current = true;
      return;
    }
    if (!settingsWasOpen.current) return;
    settingsWasOpen.current = false;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        for (const id of listTerminalSessionIds()) fitTerminal(id);
        // The tab on screen now (as `activeTab` below), read from the store:
        // it only matters on the frame the panel closes on.
        const w = useTerminalLayoutStore.getState().doc.window;
        const scoped = tabsInScope(w, w.scope);
        const tab = scoped.find((t) => t.id === w.activeTabId) ?? scoped[0];
        if (!tab) return;
        const leaf = (tab.activeLeafId ? findLeaf(tab.layout, tab.activeLeafId) : null) ?? collectLeaves(tab.layout)[0];
        if (leaf) focusTerminal(leaf.terminalId);
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [settingsOpen]);

  // Scope requested at creation (`cortx terminal --project`, or a project's
  // "open terminal"), applied once the shared layout is in.
  useEffect(() => {
    if (!loaded) return;
    let cancelled = false;
    takeTerminalWindowScope()
      .then((projectId) => {
        if (!cancelled && projectId) setScope({ projectId });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [loaded, setScope]);

  // Launch configuration requested at creation (`cortx terminal --layout`,
  // a project's "open a dev session"), then any pushed while open.
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    const run = async (launchId: string) => {
      const config = await getLaunchConfig(launchId);
      if (cancelled) return;
      if (!config) {
        toast.error(msg().terminal.window.launchNotFound, { description: launchId });
        return;
      }
      await runLaunchConfig(config, 'window');
    };
    takeTerminalWindowLaunch()
      .then((id) => (id ? run(id) : undefined))
      .catch((e) => toast.error(msg().terminal.window.launchFailed, { description: String(e) }));
    let unlisten: (() => void) | undefined;
    onTerminalLaunch((id) => {
      run(id).catch((e) => toast.error(msg().terminal.window.launchFailed, { description: String(e) }));
    }).then((u) => {
      if (cancelled) u();
      else unlisten = u;
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [ready]);

  // Scope pushed while the window is already open.
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    onTerminalScope((projectId) => setScope({ projectId })).then((u) => {
      if (cancelled) u();
      else unlisten = u;
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [setScope]);

  // The tab on screen: the active one, else the first of the scope.
  const activeTab = useMemo(() => {
    const scoped = tabsInScope(win, win.scope);
    return scoped.find((t) => t.id === win.activeTabId) ?? scoped[0] ?? null;
  }, [win]);

  // Grid view (ticket #55): the scope's tabs in the order the rail / strip
  // draws them, so the tiles read in the same order as the list beside them.
  const gridMode = useTerminalGridStore((s) => s.mode);
  const backToGrid = useTerminalGridStore((s) => s.backToGrid);
  const setGridMode = useTerminalGridStore((s) => s.setMode);
  // Agent mode can take the rail (or the tab strip) away entirely — a
  // setting, off by default; the plain Terminal always keeps it.
  const hideTabsSetting = useAppStore((s) => s.settings?.terminal.agentModeHidesTabs ?? false);
  const hideTabs = hideTabsSetting && gridMode !== 'off';
  const projects = useAppStore((s) => s.projects);
  // Agent mode shows the agents: the tabs a Claude Code (or Codex) session
  // runs in, in the terminal or in GUI mode — not every shell of the scope.
  const agentIds = useTerminalAgentsStore((s) => s.agents);
  const gridTabs = useMemo(
    () =>
      gridMode === 'off'
        ? []
        : visibleTabOrder(win, projects, tabsPlacement).filter((t) => collectLeaves(t.layout).some((l) => agentIds.has(l.terminalId))),
    [gridMode, win, projects, tabsPlacement, agentIds]
  );
  const keybindings = useAppStore((s) => s.settings?.terminal.keybindings);
  const gridCombo = comboLabelFor('window.grid', keybindings);

  // The tab in front is read: a finished agent turn in it is no longer
  // "not seen". In the grid nothing is in front until a tile is opened or
  // clicked into (a tile's pane marks itself on the click, see LeafPane).
  const activeTerminalIds = useMemo(
    () => (activeTab ? collectLeaves(activeTab.layout).map((l) => l.terminalId).join('|') : ''),
    [activeTab]
  );
  const agentsRevision = useTerminalAgentsStore((s) => s.revision);
  useEffect(() => {
    if (!activeTerminalIds || gridMode === 'grid' || !document.hasFocus()) return;
    useTerminalAgentsStore.getState().markSeen(activeTerminalIds.split('|'));
  }, [activeTerminalIds, gridMode, agentsRevision]);

  // Does this window still hold anything, whatever the scope shows?
  const hasOwnTabs = useMemo(() => win.tabs.some(tabIsLocal), [win]);

  // An empty scope is never shown: a shell opens right away (once per empty
  // state, so closing the last tab on purpose does not fight the user).
  // A *detached* window that runs out of tabs closes instead — that is what
  // moving its last tab elsewhere means, and it is what a browser does.
  // A project's scope whose last tab was just closed goes back to Global
  // rather than opening a shell in that project again; picking a project
  // that has no tab yet still opens one there.
  const autoOpenedRef = useRef(false);
  const scopeKey = JSON.stringify(win.scope);
  const lastScopeRef = useRef<{ scope: string; hadTab: boolean }>({ scope: '', hadTab: false });
  useEffect(() => {
    if (!ready) return;
    const before = lastScopeRef.current;
    lastScopeRef.current = { scope: scopeKey, hadTab: !!activeTab };
    if (activeTab) {
      autoOpenedRef.current = false;
      return;
    }
    if (win.scope !== 'global' && before.scope === scopeKey && before.hadTab) {
      setScope('global');
      return;
    }
    if (!IS_PRIMARY_WINDOW && !hasOwnTabs) {
      const timer = window.setTimeout(() => void closeThisWindow(), 150);
      return () => window.clearTimeout(timer);
    }
    if (autoOpenedRef.current) return;
    autoOpenedRef.current = true;
    const timer = window.setTimeout(() => void openNewTerminal(), 150);
    return () => window.clearTimeout(timer);
  }, [ready, activeTab, hasOwnTabs, scopeKey, win.scope, setScope]);

  return (
    <TooltipProvider>
      <TerminalThemeRoot>
      <div className="flex h-screen flex-col overflow-hidden bg-background text-foreground">
        <TitleBar
          title={WINDOW_NAME}
          center={ready ? <ScopeSwitcher /> : undefined}
          trailing={
            <>
              <StopReadingButton />
              {ready && <OpenOrchestratorButton />}
              {IS_PRIMARY_WINDOW && ready && <OtherWindowsMenu />}
              {/* Agent mode (opt-in, per window): the counter and its inbox,
                  the grid, and the way back to it. Off, the Terminal is the
                  plain one — none of this is drawn. */}
              {ready && gridMode !== 'off' && <AgentInboxMenu />}
              {ready && gridMode === 'grid' && <GridViewMenu />}
              {ready && gridMode !== 'off' && (
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={backToGrid}
                  aria-pressed={gridMode === 'grid'}
                  className={cn(gridMode === 'grid' && 'bg-surface-muted text-foreground')}
                  title={gridMode === 'zoomed' ? (gridCombo ? t.terminal.grid.backWithCombo(gridCombo) : t.terminal.grid.back) : t.terminal.grid.grid}
                  aria-label={t.terminal.grid.grid}
                >
                  <LayoutGrid />
                </Button>
              )}
              {ready && (
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => setGridMode(gridMode === 'off' ? 'grid' : 'off')}
                  aria-pressed={gridMode !== 'off'}
                  className={cn(gridMode !== 'off' && 'bg-surface-muted text-foreground')}
                  title={gridMode === 'off' ? tw.agentModeTitle : tw.leaveAgentMode}
                  aria-label={tw.agentMode}
                >
                  <Bot />
                </Button>
              )}
              <Button variant="ghost" size="xs" onClick={() => setPaletteOpen(true)} title={tw.palette}>
                <Search />
                <span className="kbd">Ctrl K</span>
              </Button>
              <Button
                variant="ghost"
                size="xs"
                onClick={openTerminalSettingsPanel}
                title={tw.settingsTitle}
                aria-label={tw.settings}
              >
                <SlidersHorizontal />
              </Button>
              <Button variant="ghost" size="xs" onClick={() => void showMainWindow()} title={tw.bringMain}>
                <AppWindow />
                {t.terminal.palette.openCortx}
              </Button>
            </>
          }
          closeLabel={IS_PRIMARY_WINDOW ? tw.closeWindow : tw.closeWindowAndTerminals}
          onClose={() => void closeThisWindow()}
        />
        {!ready ? (
          <div className="flex min-h-0 flex-1 items-center justify-center gap-2 text-xs text-faint">
            <Loader2 className="size-3.5 animate-spin" />
            {tw.loading}
          </div>
        ) : (
          <div className="flex min-h-0 flex-1">
            {tabsPlacement === 'sidebar' && !hideTabs && <SessionRail />}
            {/* The rail and the strip each mount the close confirmation; with
                both hidden, a close that asks would wait forever. */}
            {hideTabs && <CloseConfirmDialog />}
            <div className="flex min-w-0 flex-1 flex-col">
              {tabsPlacement === 'top' && !hideTabs && <WindowTabStrip />}
              <div className="terminal-dock relative flex min-h-0 flex-1">
                {/* The wallpaper when it covers the panes only (Settings >
                    Wallpaper > Area). */}
                <TerminalThemeLayer area="content" />
                {/* Settings take the content area over (ticket #27), but the
                    terminals are only *hidden*: unmounting the tree would take
                    every xterm instance with it and a running agent would lose
                    its output. A hidden box has no size, so nothing is resized
                    and no PTY is told the window shrank. */}
                <div className={cn('flex min-h-0 min-w-0 flex-1', settingsOpen && 'hidden')}>
                  {/* "A sub-shell is running here without shell integration"
                      (ticket #16) — an offer, never an automatic injection. */}
                  <SubshellBanner />
                  {gridMode === 'grid' ? (
                    <TerminalGrid tabs={gridTabs} items={items} showProject={win.scope === 'global' || isAgentsScope(win.scope)} />
                  ) : activeTab ? (
                    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                      {gridMode === 'zoomed' && <ZoomedBar tab={activeTab} items={items} count={gridTabs.length} />}
                      <SplitTree key={activeTab.id} tab={activeTab} items={items} isActiveTab />
                    </div>
                  ) : (
                    <div className="flex flex-1 items-center justify-center">
                      <EmptyState
                        compact
                        icon={SquareTerminal}
                        title={tw.emptyTitle}
                        description={
                          win.scope === 'global'
                            ? tw.emptyGlobal
                            : tw.emptyProject
                        }
                        action={
                          <Button onClick={() => void openNewTerminal()}>
                            <Plus />
                            {t.terminal.tabStrip.newTerminal}
                          </Button>
                        }
                      />
                    </div>
                  )}
                </div>
                {/* Rendered after the tree so it wins the stacking order, and
                    only while open: the cards subscribe to the settings store,
                    and a closed panel should not be listening. */}
                {settingsOpen && <TerminalSettingsView onClose={closeSettings} />}
              </div>
            </div>
          </div>
        )}
      </div>
      </TerminalThemeRoot>
      <TerminalPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
      <ThemePicker />
      <ThemeStudio />
      <FindBar />
      <DetachDropHint />
      <Toaster position="bottom-right" />
    </TooltipProvider>
  );
}
