import { useCallback, useMemo, type CSSProperties } from 'react';
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, arrayMove, horizontalListSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { restrictToHorizontalAxis } from '@dnd-kit/modifiers';
import { useDetachDrag } from './useDetachDrag';
import { Pin, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { TerminalTypeIcon } from '@/components/layout/terminal-dnd/TerminalTypeIcon';
import { AgentProviderIcon } from '@/components/agents/AgentProviderIcon';
import { useAppStore } from '@/stores/appStore';
import { useTerminalLayoutStore } from '@/stores/terminalLayoutStore';
import { collectLeaves, isAgentsScope, type TerminalTab } from '@/lib/terminalLayout';
import { comboLabelFor, tabShortcutNumber } from '@/lib/keybindings';
import { cn } from '@/lib/utils';
import { useT } from '@/i18n';
import { TerminalStatusGlyph } from './TerminalStatusGlyph';
import { closeTabAndRelease, openNewTerminal } from './actions';
import { OrchestratorTab, VoiceHeldMark } from './OrchestratorTab';
import { CloseConfirmDialog } from './CloseConfirmDialog';
import {
  describeItem,
  projectColor,
  sortTabs,
  tabItem,
  tabLiveState,
  tabProject,
  tabTitle,
  tintStyle,
  useItemMap,
  useScopedTabs,
  useTabDisplay,
  type ItemMap,
  type ResolvedTabDisplay,
} from './model';
import { TabContextMenu, TabRenameInput } from './tabMenu';
import { PaneGroupChips } from './PaneTabs';
import { groupCardClass, groupHeadline, usePaneEntries, useSelectPane } from './paneModel';
import { useTabContextMenu, useTabRename } from './useTabMenu';
import type { Project } from '@/types';
import { EntityIcon } from '@/components/ui/EntityIcon';

interface WindowTabProps {
  tab: TerminalTab;
  items: ItemMap;
  projects: Project[];
  isActive: boolean;
  /** 1-based position in the strip. */
  index: number;
  /** How many tabs the strip holds — Ctrl+9 means "the last one" of them. */
  total: number;
  /** Show the project chip (scopes that mix projects). */
  showProject: boolean;
  display: ResolvedTabDisplay;
  onSelect: () => void;
  onClose: () => void;
}

/**
 * One tab of the strip: sortable, renamable on double-click, closable with
 * the X or a middle click, with a right-click menu anchored at the pointer.
 *
 * A tab holding a split renders as a **group**: the same full-height cell,
 * holding its own name, a gap, then one chip per pane (`PaneGroupChips`) —
 * the rail's box laid on its side, since a 36 px row has nowhere to indent.
 * Clicking a chip makes that pane current. The cell *is* the tab element, so
 * the group stays a single sortable unit — reorder and detach still act on the
 * tab, which is what the layout document knows.
 *
 * A tab with a colour is tinted **whole** and at rest (ticket #22): the tab
 * hands its colour to `.tt-tint` and the stylesheet does the rest, so the
 * strip and the rail cannot drift apart.
 */
function WindowTab({ tab, items, projects, isActive, index, total, showProject, display, onSelect, onClose }: WindowTabProps) {
  const t = useT();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: tab.id });
  // `CSS.Translate`, **not** `CSS.Transform`: a sorting strategy also hands
  // back a scale — the ratio between the dragged cell and the one it is over —
  // and the strip's cells are not the same width (a tab holding a split runs
  // to 400 px, a plain one to 240). Rendering that scale stretched a tab out
  // of shape mid-drag. Only the translation is wanted.
  const style: CSSProperties = { transform: CSS.Translate.toString(transform), transition, ...tintStyle(tab.color) };

  const item = tabItem(tab, items);
  const live = tabLiveState(tab, items);
  const agent = display.agent ? live.agent : undefined;
  const title = tabTitle(tab, items, display.agent);
  const project = tabProject(tab, projects);

  const rename = useTabRename(tab, title);
  const menu = useTabContextMenu();
  const panes = usePaneEntries(tab, items, display.agent);
  const selectPane = useSelectPane();
  const grouped = panes.length > 1;
  // A group header names the tab; a path would be cut mid-word here.
  const headline = grouped ? groupHeadline(title) : title;

  const accent = tab.color ?? undefined;
  const tinted = Boolean(accent);
  // Only the tabs a Ctrl+N actually reaches get a number (ticket #34): 1…8,
  // then 9 on the last one, which is where Ctrl+9 goes.
  const shortcutNumber = tabShortcutNumber(index, total);
  const showIndex = display.index !== 'never' && shortcutNumber !== null && !rename.editing;

  return (
    <div
      ref={setNodeRef}
      style={style}
      data-current={isActive ? 'true' : 'false'}
      className={cn(
        'cx-tab group/tab relative flex min-w-0 cursor-grab select-none items-center text-[13px] transition-colors',
        isActive ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
        grouped
          ? cn(
              // A grouped tab is a tab: a full-height cell, fenced by the same
              // border as its neighbours, stopping at 400 px — a tab and a
              // half, not two and a quarter. It was briefly an inset card
              // (`my-1 ml-1 h-7 max-w-[540px] self-center`), which is how a
              // tab became a floating block twice the size of the others;
              // `terminal-tabs.css` then overruled every one of those values
              // from a `div.tt-group-h` block, a seam left there while this
              // file was off-limits. The values live on the element now.
              'h-10 max-w-[400px] gap-2 self-stretch border-r border-border px-2.5',
              groupCardClass(isActive, 'horizontal'),
              tinted && 'tt-tint'
            )
          : cn(
              'h-10 max-w-[240px] gap-2 border-r border-border px-3',
              // Coloured: the wash *is* the surface, at rest and on hover.
              // Uncoloured: the current tab keeps merging with the pane below
              // it, which is what `bg-terminal` (transparent here) buys.
              tinted ? 'tt-tint' : isActive ? 'bg-terminal' : 'hover:bg-surface-muted/60'
            ),
        isDragging && 'z-10 opacity-50'
      )}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        rename.start();
      }}
      onMouseDown={(e) => {
        // Middle click: keep the browser from starting auto-scroll.
        if (e.button === 1) e.preventDefault();
      }}
      onAuxClick={(e) => {
        if (e.button === 1) {
          e.preventDefault();
          onClose();
        }
      }}
      onContextMenu={menu.onContextMenu}
      {...attributes}
      {...listeners}
    >
      {isActive && (
        // The "this tab is on screen" rule, edge to edge, whether or not the
        // tab holds a split: a grouped cell is a cell like any other, so it
        // wears the same 2 px rule at the same place. (It used to be inset for
        // the rounded card that no longer exists, and `terminal-tabs.css` put
        // it back on the edges from a `div.tt-group-h > span.bg-primary` rule.)
        <span
          // The foreground, not the accent: a terminal theme may make the
          // accent near-black, and the rule would vanish.
          className="pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-foreground/70"
          style={accent ? { backgroundColor: accent } : undefined}
        />
      )}
      {agent ? (
        <AgentProviderIcon provider={agent.provider} plain className="pointer-events-none size-3.5 shrink-0" />
      ) : (
        <TerminalTypeIcon
          type={item?.type ?? 'shell'}
          className="pointer-events-none size-3.5 shrink-0 text-faint"
        />
      )}
      <VoiceHeldMark tab={tab} />
      {tab.pinned && <Pin className="pointer-events-none size-3 shrink-0 text-faint" aria-label={t.terminal.tabStrip.pinned} />}
      {/* Grouped: each chip carries its own status, the tab-wide one would
          only repeat whichever pane happened to be loudest. */}
      {display.status && !grouped && <TerminalStatusGlyph live={live} className="pointer-events-none" />}
      {rename.editing ? (
        <TabRenameInput value={rename.draft} onChange={rename.setDraft} onCommit={rename.commit} onCancel={rename.cancel} className="w-32" />
      ) : (
        <span
          // The title used to be written in the tab colour when the tab was
          // not current; on a tinted box that is a colour on itself. The box
          // says the colour now, the text goes back to saying the state.
          className={cn('pointer-events-none truncate', grouped && 'max-w-[128px] shrink-0 font-medium')}
          title={item ? describeItem(item) : title}
        >
          {headline}
        </span>
      )}
      {grouped && !rename.editing && (
        <>
          <span className="tt-divider" aria-hidden />
          <PaneGroupChips
            tab={tab}
            panes={panes}
            tabActive={isActive}
            display={display}
            onSelect={(leafId) => selectPane(tab, leafId)}
          />
        </>
      )}
      {showProject && project && (
        <span className="pointer-events-none flex h-5 min-w-0 shrink items-center gap-1 rounded-xs bg-surface-muted px-1.5 text-[11px] text-muted-foreground">
          <EntityIcon
            icon={project.icon}
            size={12}
            fallback={<span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: projectColor(project.id) }} aria-hidden />}
          />
          <span className="truncate">{project.name}</span>
        </span>
      )}
      {showIndex && (
        <span
          className={cn(
            'pointer-events-none ml-auto shrink-0 font-mono text-[11px] tabular-nums text-faint transition-opacity',
            display.index === 'always' ? 'opacity-100' : 'opacity-0 [html[data-ctrl-held]_&]:opacity-100'
          )}
          aria-hidden
        >
          {shortcutNumber}
        </span>
      )}
      <button
        type="button"
        className={cn(
          'grid size-6 shrink-0 place-items-center rounded-sm text-muted-foreground opacity-0 transition-opacity hover:bg-surface-muted hover:text-foreground group-hover/tab:opacity-100',
          showIndex ? '' : 'ml-auto'
        )}
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          onClose();
        }}
        onPointerDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        title={t.terminal.tabStrip.closeTab}
        aria-label={t.terminal.tabStrip.closeTab}
      >
        <X className="pointer-events-none size-3.5" />
      </button>

      <TabContextMenu tab={tab} open={menu.open} onOpenChange={menu.setOpen} pos={menu.pos} onRename={rename.start} onClose={onClose} />
    </div>
  );
}

/**
 * Horizontal tab strip of the Terminal window: the tabs of the current
 * scope, pinned first, reorderable by drag, with a "+" for a new terminal.
 */
export function WindowTabStrip() {
  const t = useT();
  const items = useItemMap();
  const projects = useAppStore((s) => s.projects);
  const keybindings = useAppStore((s) => s.settings?.terminal.keybindings);
  const win = useTerminalLayoutStore((s) => s.doc.window);
  const setActiveTab = useTerminalLayoutStore((s) => s.setActiveTab);
  const reorderTabs = useTerminalLayoutStore((s) => s.reorderTabs);

  const scoped = useScopedTabs(win);
  const display = useTabDisplay();
  const tabs = useMemo(() => sortTabs(scoped), [scoped]);
  const ids = useMemo(() => tabs.map((t) => t.id), [tabs]);
  const newCombo = comboLabelFor('tab.new', keybindings);

  // A small distance threshold keeps plain clicks (select, rename, close)
  // from being swallowed by the drag sensor.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  // Dragging a tab past the edge of the window detaches it (ticket #20).
  // `describe` is what the destination window draws under the cursor once
  // the pointer is out of this one.
  const detach = useDetachDrag({
    describe: (tabId) => {
      const tab = tabs.find((x) => x.id === tabId);
      if (!tab) return { title: t.terminal.actions.terminalFallback, panes: 1, color: null };
      return {
        title: tabTitle(tab, items, display.agent),
        panes: collectLeaves(tab.layout).length,
        color: tab.color,
      };
    },
  });

  const onDragEnd = useCallback(
    (e: DragEndEvent) => {
      const { active, over } = e;
      // Dropped outside: the tab left for another window, nothing to reorder.
      if (detach.finish(String(active.id))) return;
      if (!over || active.id === over.id) return;
      const from = ids.indexOf(String(active.id));
      const to = ids.indexOf(String(over.id));
      if (from === -1 || to === -1) return;
      reorderTabs(arrayMove(ids, from, to));
    },
    [ids, reorderTabs, detach]
  );

  return (
    <div className="flex h-10 shrink-0 items-stretch border-b border-border bg-background/70">
      <div className="no-scrollbar flex min-w-0 flex-1 items-stretch overflow-x-auto">
        <OrchestratorTab shape="tab" />
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          modifiers={[restrictToHorizontalAxis]}
          onDragStart={detach.start}
          onDragCancel={detach.cancel}
          onDragEnd={onDragEnd}
        >
          <SortableContext items={ids} strategy={horizontalListSortingStrategy}>
            {tabs.map((tab, i) => (
              <WindowTab
                key={tab.id}
                tab={tab}
                items={items}
                projects={projects}
                isActive={tab.id === win.activeTabId}
                index={i + 1}
                total={tabs.length}
                showProject={win.scope === 'global' || isAgentsScope(win.scope)}
                display={display}
                onSelect={() => setActiveTab(tab.id)}
                onClose={() => closeTabAndRelease(tab.id)}
              />
            ))}
          </SortableContext>
        </DndContext>
        <div className="flex shrink-0 items-center px-1">
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-7"
            onClick={() => void openNewTerminal()}
            title={newCombo ? t.terminal.tabStrip.newTerminalWithCombo(newCombo) : t.terminal.tabStrip.newTerminal}
            aria-label={t.terminal.tabStrip.newTerminal}
          >
            <Plus className="size-4" />
          </Button>
        </div>
      </div>

      {/* "Something is still running" prompt (tab-strip layout of the window). */}
      <CloseConfirmDialog />
    </div>
  );
}
