import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { useLinger } from '@/lib/useLinger';
import { AppWindow, Bot, Columns2, Copy, CopyPlus, Eraser, FolderOpen, Globe, Hash, History, Inbox, LayoutGrid, Maximize2, MessagesSquare, Minimize2, PanelLeft, Pencil, Plus, Rocket, Rows2, Save, Search, Settings2, SwatchBook, X, ZoomIn, ZoomOut } from 'lucide-react';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command';
import { useAppStore } from '@/stores/appStore';
import { useT } from '@/i18n';
import { useTerminalLayoutStore } from '@/stores/terminalLayoutStore';
import { showMainWindow } from '@/lib/tauri';
import { collectLeaves, projectIdOfWorkspace } from '@/lib/terminalLayout';
import { comboLabelFor, tabShortcutNumber, type KeybindingActionId } from '@/lib/keybindings';
import { openThemePicker, runAction, terminalCwd } from './actions';
import { zoomInterface } from '@/lib/interfaceScale';
import { openTerminalSettingsPanel } from './settings/meta';
import { activeLeafOf, tabTitle, useItemMap, visibleTabOrder } from './model';
import { SaveLaunchConfigDialog } from './launch/SaveLaunchConfigDialog';
import { CommandHistoryView } from './history/CommandHistoryView';
import { openCommandHistory } from './history/openHistory';
import { launchProjectName, runLaunchConfigWithToast, sortLaunchConfigs, useLaunchConfigs } from './launch/useLaunchConfigs';

interface TerminalPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Right-aligned shortcut hint of a palette row. */
function Hint({ children }: { children: ReactNode }) {
  return children ? <span className="ml-auto pl-3 text-xs text-faint">{children}</span> : null;
}

/**
 * Command palette of the Terminal window (Ctrl+K). Everything that would
 * otherwise need a button in the way: every keyboard action with its current
 * combo, launch configurations (run, save the current tabs), scope, theme,
 * settings.
 */
export function TerminalPalette({ open, onOpenChange }: TerminalPaletteProps) {
  const [saveOpen, setSaveOpen] = useState(false);
  // Closed, the list is not built: it reads every tab, project and binding,
  // and the window re-renders the palette on each pane switch.
  const mounted = useLinger(open);
  const onSave = useCallback(() => setSaveOpen(true), []);
  return (
    <>
      {mounted && <PaletteDialog open={open} onOpenChange={onOpenChange} onSave={onSave} />}
      <SaveLaunchConfigDialog open={saveOpen} onOpenChange={setSaveOpen} />
      {/*
        The history view (#39) is mounted here rather than in the window root
        because it is opened the same way the palette is — from a keybinding,
        from this list, and later from the input editor — and because a
        surface nobody has opened must cost nothing: it renders null until an
        `openCommandHistory` event arrives.
      */}
      <CommandHistoryView />
    </>
  );
}

function PaletteDialog({ open, onOpenChange, onSave }: TerminalPaletteProps & { onSave: () => void }) {
  const t = useT();
  const tp = t.terminal.palette;
  const [query, setQuery] = useState('');
  const projects = useAppStore((s) => s.projects);
  const keybindings = useAppStore((s) => s.settings?.terminal.keybindings);
  const tabsPlacement = useAppStore((s) => s.settings?.terminal.tabsPlacement ?? 'sidebar');
  const win = useTerminalLayoutStore((s) => s.doc.window);
  const closedTabs = useTerminalLayoutStore((s) => s.closedTabs);
  const setScope = useTerminalLayoutStore((s) => s.setScope);
  const items = useItemMap();
  const { configs } = useLaunchConfigs(open);

  const scopedProjectId = win.scope === 'global' ? null : win.scope.projectId;
  const sortedConfigs = useMemo(() => sortLaunchConfigs(configs, scopedProjectId), [configs, scopedProjectId]);
  // Projects worth scoping to: those with tabs, plus the current one.
  const scopeProjects = useMemo(() => {
    const withTabs = new Set(win.tabs.map((t) => projectIdOfWorkspace(t.workspaceId)).filter(Boolean));
    if (scopedProjectId) withTabs.add(scopedProjectId);
    return projects.filter((p) => withTabs.has(p.id));
  }, [projects, win.tabs, scopedProjectId]);
  const orderedTabs = useMemo(() => visibleTabOrder(win, projects, tabsPlacement), [win, projects, tabsPlacement]);
  const activeTab = win.tabs.find((t) => t.id === win.activeTabId) ?? null;
  const activeLeaf = activeTab ? activeLeafOf(activeTab) : null;
  const multi = activeTab ? collectLeaves(activeTab.layout).length > 1 : false;
  const maximized = Boolean(activeTab?.maximizedLeafId);
  const cwd = activeLeaf ? terminalCwd(activeLeaf.terminalId) ?? activeLeaf.cwd ?? null : null;

  const combo = (id: KeybindingActionId) => comboLabelFor(id, keybindings);

  const handleOpenChange = (next: boolean) => {
    if (!next) setQuery('');
    onOpenChange(next);
  };

  const run = (fn: () => void | Promise<void>) => {
    handleOpenChange(false);
    void fn();
  };
  // Actions that want the keyboard focus afterwards (find, rename) must run
  // once the dialog has given it back — after its 200 ms exit animation.
  const runAfterClose = (id: KeybindingActionId) => run(() => void setTimeout(() => runAction(id), 300));

  return (
    <CommandDialog open={open} onOpenChange={handleOpenChange}>
      <CommandInput placeholder={tp.placeholder} value={query} onValueChange={setQuery} />
      <CommandList>
        <CommandEmpty>{tp.noResults}</CommandEmpty>
        <CommandGroup heading={tp.groups.terminal}>
          <CommandItem value={`new terminal ${tp.newTerminal}`} onSelect={() => run(() => void runAction('tab.new'))}>
            <Plus />
            {tp.newTerminal}
            <Hint>{combo('tab.new')}</Hint>
          </CommandItem>
          {activeLeaf && (
            <>
              <CommandItem value={`split right ${tp.splitRight}`} onSelect={() => run(() => void runAction('pane.splitRight'))}>
                <Columns2 />
                {tp.splitRight}
                <Hint>{combo('pane.splitRight')}</Hint>
              </CommandItem>
              <CommandItem value={`split down ${tp.splitDown}`} onSelect={() => run(() => void runAction('pane.splitDown'))}>
                <Rows2 />
                {tp.splitDown}
                <Hint>{combo('pane.splitDown')}</Hint>
              </CommandItem>
              {(multi || maximized) && (
                <CommandItem value={`maximize restore pane layout ${tp.maximize} ${tp.restoreLayout}`} onSelect={() => run(() => void runAction('pane.maximize'))}>
                  {maximized ? <Minimize2 /> : <Maximize2 />}
                  {maximized ? tp.restoreLayout : tp.maximize}
                  <Hint>{combo('pane.maximize')}</Hint>
                </CommandItem>
              )}
              <CommandItem value={`find in terminal search ${tp.find}`} onSelect={() => runAfterClose('terminal.find')}>
                <Search />
                {tp.find}
                <Hint>{combo('terminal.find')}</Hint>
              </CommandItem>
              <CommandItem value={`clear terminal scrollback ${tp.clear}`} onSelect={() => run(() => void runAction('terminal.clear'))}>
                <Eraser />
                {tp.clear}
                <Hint>{combo('terminal.clear')}</Hint>
              </CommandItem>
              <CommandItem value={`rename tab ${tp.rename}`} onSelect={() => runAfterClose('tab.rename')}>
                <Pencil />
                {tp.rename}
                <Hint>{combo('tab.rename')}</Hint>
              </CommandItem>
              <CommandItem value={`duplicate tab ${tp.duplicate}`} onSelect={() => run(() => void runAction('tab.duplicate'))}>
                <CopyPlus />
                {tp.duplicate}
                <Hint>{combo('tab.duplicate')}</Hint>
              </CommandItem>
              {cwd && (
                <>
                  <CommandItem value={`copy path working directory cwd ${tp.copyPath}`} onSelect={() => run(() => void runAction('terminal.copyCwd'))}>
                    <Copy />
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span>{tp.copyPath}</span>
                      <span className="truncate font-mono text-xs text-faint">{cwd}</span>
                    </div>
                    <Hint>{combo('terminal.copyCwd')}</Hint>
                  </CommandItem>
                  <CommandItem value={`open in explorer finder working directory ${tp.openCwd}`} onSelect={() => run(() => void runAction('terminal.openCwd'))}>
                    <FolderOpen />
                    {tp.openCwd}
                    <Hint>{combo('terminal.openCwd')}</Hint>
                  </CommandItem>
                </>
              )}
              <CommandItem value={`close pane ${tp.closePane}`} onSelect={() => run(() => void runAction('tab.close'))}>
                <X />
                {tp.closePane}
                <Hint>{combo('tab.close')}</Hint>
              </CommandItem>
            </>
          )}
          {closedTabs.length > 0 && (
            <CommandItem value={`reopen closed tab ${tp.reopen}`} onSelect={() => run(() => void runAction('tab.reopen'))}>
              <History />
              <div className="flex min-w-0 flex-1 flex-col">
                <span>{tp.reopen}</span>
                <span className="truncate text-xs text-faint">{closedTabs[0].title ?? tp.untitled}</span>
              </div>
              <Hint>{combo('tab.reopen')}</Hint>
            </CommandItem>
          )}
          <CommandItem value={`zoom in bigger font ${tp.zoomIn}`} onSelect={() => run(() => void runAction('terminal.zoomIn'))}>
            <ZoomIn />
            {tp.zoomIn}
            <Hint>{combo('terminal.zoomIn')}</Hint>
          </CommandItem>
          <CommandItem value={`zoom out smaller font ${tp.zoomOut}`} onSelect={() => run(() => void runAction('terminal.zoomOut'))}>
            <ZoomOut />
            {tp.zoomOut}
            <Hint>{combo('terminal.zoomOut')}</Hint>
          </CommandItem>
          <CommandItem value={`zoom reset font size ${tp.zoomReset}`} onSelect={() => run(() => void runAction('terminal.zoomReset'))}>
            <ZoomOut className="opacity-0" />
            {tp.zoomReset}
            <Hint>{combo('terminal.zoomReset')}</Hint>
          </CommandItem>
          <CommandItem
            value={`command history search past commands rerun failures ${tp.history} ${tp.historyHint}`}
            onSelect={() =>
              run(() =>
                // After the dialog's exit animation, like find and rename:
                // two dialogs must not fight over the keyboard focus.
                // Scoped to a project, the history opens on that project;
                // in Global scope it opens on everything, like the window.
                void setTimeout(() => openCommandHistory({ projectId: scopedProjectId ?? undefined }), 300)
              )
            }
          >
            <History />
            <div className="flex min-w-0 flex-1 flex-col">
              <span>{tp.history}</span>
              <span className="truncate text-xs text-faint">{tp.historyHint}</span>
            </div>
            <Hint>{combo('window.history')}</Hint>
          </CommandItem>
          <CommandItem value={`toggle sessions rail sidebar ${tp.toggleRail}`} onSelect={() => run(() => void runAction('window.rail'))}>
            <PanelLeft />
            {tp.toggleRail}
            <Hint>{combo('window.rail')}</Hint>
          </CommandItem>
          <CommandItem value={`agent mode grid view every terminal agents tiles overview ${tp.grid}`} onSelect={() => run(() => void runAction('window.grid'))}>
            <LayoutGrid />
            {tp.grid}
            <Hint>{combo('window.grid')}</Hint>
          </CommandItem>
          <CommandItem value={`interface size zoom in bigger ${tp.uiZoomIn}`} onSelect={() => run(() => zoomInterface(1))}>
            <ZoomIn />
            {tp.uiZoomIn}
          </CommandItem>
          <CommandItem value={`interface size zoom out smaller ${tp.uiZoomOut}`} onSelect={() => run(() => zoomInterface(-1))}>
            <ZoomOut />
            {tp.uiZoomOut}
          </CommandItem>
          <CommandItem value={`interface size zoom reset actual ${tp.uiZoomReset}`} onSelect={() => run(() => zoomInterface(0))}>
            <Search />
            {tp.uiZoomReset}
          </CommandItem>
          <CommandItem value={`new agent claude codex launch ${tp.newAgent}`} onSelect={() => run(() => void runAction('tab.newAgent'))}>
            <Bot />
            {tp.newAgent}
            <Hint>{combo('tab.newAgent')}</Hint>
          </CommandItem>
          <CommandItem
            value={`claude gui mode here this pane conversation view agent terminal switch ${tp.guiMode}`}
            onSelect={() => run(() => void runAction('agent.view'))}
          >
            <MessagesSquare />
            {tp.guiMode}
            <Hint>{combo('agent.view')}</Hint>
          </CommandItem>
          <CommandItem value={`next agent needs you waiting inbox attention ${tp.nextAgent}`} onSelect={() => run(() => void runAction('agents.next'))}>
            <Inbox />
            {tp.nextAgent}
            <Hint>{combo('agents.next')}</Hint>
          </CommandItem>
        </CommandGroup>

        {orderedTabs.length > 1 && (
          <>
            <CommandSeparator />
            <CommandGroup heading={tp.groups.tabs}>
              {orderedTabs.map((tab, i) => {
                const n = i + 1;
                // Past nine tabs Ctrl+9 means "the last tab", so only the
                // tabs a digit really reaches carry a hint (ticket #34).
                const shortcut = tabShortcutNumber(n, orderedTabs.length);
                const actionId = shortcut ? (`tab.goto${shortcut}` as KeybindingActionId) : null;
                return (
                  <CommandItem
                    key={tab.id}
                    value={`go to tab ${n} ${tp.goToTab} ${tabTitle(tab, items)}`}
                    onSelect={() => run(() => useTerminalLayoutStore.getState().setActiveTab(tab.id))}
                  >
                    <Hash />
                    <span className="w-4 text-right font-mono text-xs tabular-nums text-faint">{n}</span>
                    <span className="truncate">{tabTitle(tab, items)}</span>
                    {tab.id === win.activeTabId && <span className="text-xs text-faint">{tp.currentTab}</span>}
                    <Hint>{actionId ? combo(actionId) : null}</Hint>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </>
        )}

        <CommandSeparator />
        <CommandGroup heading={tp.groups.launch}>
          <CommandItem value={`save tabs as launch configuration ${tp.saveLaunch}`} onSelect={() => run(onSave)}>
            <Save />
            {tp.saveLaunch}
          </CommandItem>
          {sortedConfigs.map((config) => (
            <CommandItem
              key={config.id}
              value={`run launch ${tp.runKeyword} ${config.name} ${launchProjectName(config, projects)}`}
              onSelect={() => run(() => runLaunchConfigWithToast(config, 'window'))}
            >
              <Rocket />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate">{tp.runConfig(config.name)}</span>
                <span className="truncate text-xs text-faint">{launchProjectName(config, projects)}</span>
              </div>
            </CommandItem>
          ))}
        </CommandGroup>

        <CommandSeparator />
        <CommandGroup heading={tp.groups.scope}>
          <CommandItem value={`scope global all projects ${tp.scopeKeywords}`} onSelect={() => run(() => setScope('global'))}>
            <Globe />
            {t.terminal.scope.global}
            {win.scope === 'global' ? <Hint>{tp.current}</Hint> : <Hint>{combo('window.scopeGlobal')}</Hint>}
          </CommandItem>
          {scopeProjects.map((p) => (
            <CommandItem key={p.id} value={`scope project ${tp.scopeKeywords} ${p.name}`} onSelect={() => run(() => setScope({ projectId: p.id }))}>
              <Globe className="opacity-0" />
              {p.name}
              {scopedProjectId === p.id && <Hint>{tp.current}</Hint>}
            </CommandItem>
          ))}
        </CommandGroup>

        <CommandSeparator />
        <CommandGroup heading={tp.groups.window}>
          <CommandItem value={`open theme picker terminal themes colours ${tp.themePicker}`} onSelect={() => run(openThemePicker)}>
            <SwatchBook />
            {tp.themePicker}
          </CommandItem>
          <CommandItem
            value={`terminal settings shortcuts keybindings notifications preferences ${tp.settings}`}
            onSelect={() => run(openTerminalSettingsPanel)}
          >
            <Settings2 />
            {tp.settings}
            <Hint>Ctrl ,</Hint>
          </CommandItem>
          <CommandItem value={`open cortx main window ${tp.openCortx}`} onSelect={() => run(() => showMainWindow())}>
            <AppWindow />
            {tp.openCortx}
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
