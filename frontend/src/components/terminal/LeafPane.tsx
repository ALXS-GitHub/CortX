import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Columns2, Maximize2, MessagesSquare, Minimize2, PanelBottom, RotateCcw, Rows2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { XtermView } from '@/components/layout/XtermView';
import { focusTerminal } from '@/lib/terminalSessions';
import { useAppStore } from '@/stores/appStore';
import { useTerminalLayoutStore } from '@/stores/terminalLayoutStore';
import type { LeafNode, TerminalTab } from '@/lib/terminalLayout';
import { comboLabelFor, type KeybindingActionId } from '@/lib/keybindings';
import { cn } from '@/lib/utils';
import type { TerminalItem } from '@/components/layout/terminal-dnd/types';
import type { GlobalScript } from '@/types';
import { closeLeaf, sendLeafToDock, splitLeaf } from './actions';
import { hasEnded } from './model';
import { AgentPromptBar } from './AgentPromptBar';
import { useTerminalAgent } from './agentsStore';
import { AgentView } from './agent-view/AgentView';
import { toggleAgentView } from './agent-view/paneMode';

/**
 * How to start the process behind an ended service / script leaf again. The
 * restarted process keeps its terminal id, so the leaf comes back alive by
 * itself. `null` for shells and for global scripts that need parameters.
 */
function restartActionFor(item: TerminalItem | undefined, globalScripts: GlobalScript[]): (() => Promise<void>) | null {
  if (!item || item.type === 'shell') return null;
  const id = item.id.slice(item.id.indexOf(':') + 1);
  const app = useAppStore.getState;
  switch (item.type) {
    case 'service':
      return () => app().startService(id);
    case 'script':
      return () => app().runScript(id);
    case 'global-script': {
      const script = globalScripts.find((s) => s.id === id);
      if (!script) return null;
      const needsInput = script.parameters.some((p) => p.required && !p.defaultValue);
      if (needsInput && !script.defaultPresetId) return null;
      return () => app().runGlobalScript(id);
    }
    default:
      return null;
  }
}

interface LeafPaneProps {
  tab: TerminalTab;
  leaf: LeafNode;
  item: TerminalItem | undefined;
  /** This leaf is the tab's active leaf. */
  isActiveLeaf: boolean;
  /** The tab is the window's active tab (keyboard focus goes here). */
  isActiveTab: boolean;
  /** The tab holds several leaves (show the active ring). */
  multi: boolean;
  /** Shown alone, the rest of the split hidden. */
  maximized?: boolean;
}

/** One ghost icon button of the floating cluster. */
function PaneAction({ label, onClick, danger, children }: { label: string; onClick: () => void; danger?: boolean; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          onClick={(e) => {
            e.stopPropagation();
            onClick();
          }}
          className={cn(
            'grid size-7 place-items-center rounded-sm text-muted-foreground transition-colors',
            danger ? 'hover:bg-destructive/15 hover:text-destructive' : 'hover:bg-surface-muted hover:text-foreground'
          )}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * Wait a moment before declaring a terminal unknown: at boot the layout
 * arrives before the shell runtimes, and a flash of "ended" would be wrong.
 */
function useSettled(delayMs: number): boolean {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setSettled(true), delayMs);
    return () => window.clearTimeout(t);
  }, [delayMs]);
  return settled;
}

/** `Label (Ctrl+Shift+X)` for a tooltip, from the user's bindings. */
function withCombo(label: string, combo: string | null): string {
  return combo ? `${label} (${combo})` : label;
}

/**
 * One terminal of a tab: the persistent xterm session filling the pane, with
 * a floating cluster of actions (split, maximize, dock, close) at the
 * top-right that shows on hover — or stays while this is the active leaf of
 * a split tab. Clicking anywhere makes it the tab's active leaf.
 */
export function LeafPane({ tab, leaf, item, isActiveLeaf, isActiveTab, multi, maximized = false }: LeafPaneProps) {
  const setActiveLeaf = useTerminalLayoutStore((s) => s.setActiveLeaf);
  const toggleMaximizeLeaf = useTerminalLayoutStore((s) => s.toggleMaximizeLeaf);
  const markTerminalSeen = useAppStore((s) => s.markTerminalSeen);
  const globalScripts = useAppStore((s) => s.globalScripts);
  const keybindings = useAppStore((s) => s.settings?.terminal.keybindings);
  const settled = useSettled(1500);
  const restart = useMemo(() => restartActionFor(item, globalScripts), [item, globalScripts]);
  const handleRestart = async () => {
    if (!restart) return;
    try {
      await restart();
    } catch (error) {
      toast.error(`Failed to restart ${item?.name ?? 'the process'}`, { description: String(error) });
    }
  };

  // GUI mode (ticket CORT-62): the pane is the conversation view of an agent
  // CortX runs in stream-json mode. The shell stays mounted underneath, out
  // of sight, for the switch back to Claude Code's TUI.
  const agent = useTerminalAgent(leaf.terminalId);
  const agentView = leaf.view === 'agent';
  const canSwitch = agentView || agent?.provider === 'claude-code';
  const focused = isActiveTab && isActiveLeaf;
  const wasAgentView = useRef(agentView);
  useEffect(() => {
    if (wasAgentView.current && !agentView && focused) focusTerminal(leaf.terminalId);
    wasAgentView.current = agentView;
  }, [agentView, focused, leaf.terminalId]);

  const ended = item ? hasEnded(item) : settled;
  const exitCode = item?.lastExitCode ?? item?.shell?.lastExitCode ?? null;

  const activate = () => {
    if (!isActiveLeaf || !isActiveTab) setActiveLeaf(tab.id, leaf.id);
    markTerminalSeen(leaf.terminalId);
  };

  const combo = (id: KeybindingActionId) => comboLabelFor(id, keybindings);

  const paneActions = (
    <>
      {maximized && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            toggleMaximizeLeaf(tab.id, null);
          }}
          className="flex h-7 items-center gap-1.5 rounded-sm px-2 text-xs text-muted-foreground transition-colors hover:bg-surface-muted hover:text-foreground"
          title={withCombo('Restore layout', combo('pane.maximize'))}
        >
          <Minimize2 className="size-3.5" />
          Restore layout
        </button>
      )}
      <PaneAction label={withCombo('Split right', combo('pane.splitRight'))} onClick={() => void splitLeaf(tab.id, leaf.id, 'horizontal')}>
        <Columns2 className="size-3.5" />
      </PaneAction>
      <PaneAction label={withCombo('Split down', combo('pane.splitDown'))} onClick={() => void splitLeaf(tab.id, leaf.id, 'vertical')}>
        <Rows2 className="size-3.5" />
      </PaneAction>
      {multi && !maximized && (
        <PaneAction label={withCombo('Maximize pane', combo('pane.maximize'))} onClick={() => toggleMaximizeLeaf(tab.id, leaf.id)}>
          <Maximize2 className="size-3.5" />
        </PaneAction>
      )}
      <PaneAction label="Send to dock" onClick={() => sendLeafToDock(leaf.terminalId)}>
        <PanelBottom className="size-3.5" />
      </PaneAction>
      <PaneAction label={withCombo('Close', combo('tab.close'))} danger onClick={() => closeLeaf(leaf.terminalId)}>
        <X className="size-3.5" />
      </PaneAction>
    </>
  );

  return (
    <div
      data-terminal-id={leaf.terminalId}
      data-leaf-id={leaf.id}
      className={cn(
        'group/leaf relative flex min-h-0 min-w-0 flex-1 flex-col',
        multi && isActiveLeaf && 'ring-1 ring-inset ring-accent-text/45'
      )}
      onMouseDownCapture={activate}
    >
      {/* Terminal, edge to edge */}
      <div className={cn('relative min-h-0 flex-1', agentView && 'invisible')} aria-hidden={agentView ? true : undefined}>
        <XtermView terminalId={leaf.terminalId} autoFocus={focused && !agentView} />
        {ended && (
          <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center">
            <div className="pointer-events-auto flex items-center gap-3 rounded-md border border-border bg-popover py-2 pl-4 pr-2 text-[13px] text-popover-foreground shadow-pop">
              <span className="text-muted-foreground">
                {item ? 'Process ended' : 'Terminal not found'}
                {item && exitCode != null && (
                  <span className={cn('ml-1 font-mono', exitCode === 0 ? 'text-st-done' : 'text-st-blocked')}>· exit {exitCode}</span>
                )}
              </span>
              {restart && (
                <Button variant="outline" size="xs" onClick={() => void handleRestart()}>
                  <RotateCcw />
                  Restart
                </Button>
              )}
              <Button variant="outline" size="xs" onClick={() => closeLeaf(leaf.terminalId)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* While an agent runs here: the prompt that writes to it (Warp's rich
          input). Below the terminal, so the agent's own rows stay visible. */}
      {!agentView && <AgentPromptBar terminalId={leaf.terminalId} />}

      {agentView && (
        <AgentView
          terminalId={leaf.terminalId}
          cwd={leaf.cwd ?? ''}
          sessionId={leaf.agentSession ?? null}
          active={focused}
          onShowTerminal={() => toggleAgentView(leaf.terminalId)}
          paneActions={paneActions}
        />
      )}

      {/* Floating actions — in GUI mode, at the end of the view's own
          header instead (one bar, not two side by side). */}
      {!agentView && (
        <div
          className={cn(
            'glass absolute right-3 top-2 z-20 flex items-center gap-0.5 rounded-md border border-border p-0.5 shadow-sm transition-opacity',
            (multi && isActiveLeaf) || maximized ? 'opacity-100' : 'opacity-0 focus-within:opacity-100 group-hover/leaf:opacity-100'
          )}
        >
          {/* Claude in this pane, as a conversation: the agent running in
              the terminal resumed in GUI mode, or a new one when there is none. */}
          {(canSwitch || !agent) && (
            <PaneAction
              label={withCombo(canSwitch ? 'Continue in the GUI mode' : 'Claude here, in GUI mode', combo('agent.view'))}
              onClick={() => toggleAgentView(leaf.terminalId)}
            >
              <MessagesSquare className="size-3.5" />
            </PaneAction>
          )}
          {paneActions}
        </div>
      )}
    </div>
  );
}
