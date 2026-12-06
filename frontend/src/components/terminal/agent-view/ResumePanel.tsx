/**
 * `/resume` in the agent view, as Claude Code's own: the earlier
 * conversations of this folder, the latest first, searchable as you type;
 * ↑ / ↓ and Enter, or a click. **All projects** lists every folder's.
 *
 * - A conversation of this folder takes the pane's place (the one left
 *   stays in the history);
 * - one already open in CortX is brought into view instead of being run
 *   twice;
 * - one of another folder opens in a new tab, in its folder (Claude Code
 *   resumes a conversation where it was held).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ask } from '@tauri-apps/plugin-dialog';
import { GitBranch, Loader2, MessageSquare, Search } from 'lucide-react';
import { listAgentSessions } from '@/lib/tauri';
import { formatRelativeTime } from '@/lib/time';
import { cn } from '@/lib/utils';
import { collectLeaves } from '@/lib/terminalLayout';
import { useTerminalLayoutStore } from '@/stores/terminalLayoutStore';
import type { AgentSession } from '@/types';
import { openAgentSession } from '../actions';
import { useTerminalAgentsStore } from '../agentsStore';
import { paneResumeFolder, resumeInPane, useAgentGuiStore } from './agentGuiStore';
import { folderName, resumeCandidates, samePath } from './resumeSessions';

/** Where a conversation is already open in CortX (a GUI pane or Claude Code in a terminal), if it is. */
function openElsewhere(sessionId: string, paneKey: string): boolean {
  const tui = [...useTerminalAgentsStore.getState().agents.values()].some((a) => a.sessionId === sessionId && a.terminalId !== paneKey);
  const gui = useTerminalLayoutStore
    .getState()
    .doc.window.tabs.flatMap((t) => collectLeaves(t.layout))
    .some((l) => l.view === 'agent' && l.agentSession === sessionId && l.terminalId !== paneKey);
  return tui || gui;
}

export function ResumePanel({ paneKey, initialQuery, onDone }: { paneKey: string; initialQuery: string; onDone: () => void }) {
  const pane = useAgentGuiStore((s) => s.panes[paneKey]);
  // Where the agent says it runs, else the pane's folder, else its shell's.
  const cwd = pane?.state.info.cwd || pane?.cwd || paneResumeFolder(paneKey);
  const currentId = pane?.state.sessionId ?? pane?.resumeId ?? null;
  const [sessions, setSessions] = useState<AgentSession[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState(initialQuery);
  const [all, setAll] = useState(false);
  const [pick, setPick] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    listAgentSessions({ sinceDays: null, includeHidden: false })
      .then((list) => alive && setSessions(list))
      .catch((e) => alive && setError(String(e)));
    return () => {
      alive = false;
    };
  }, []);

  const shown = useMemo(() => (sessions ? resumeCandidates(sessions, { cwd, currentId, all, query }) : []), [sessions, cwd, currentId, all, query]);
  // How many the other folders hold, for the switch's label.
  const elsewhere = useMemo(
    () => (sessions && !all ? resumeCandidates(sessions, { cwd, currentId, all: true, query }).length - shown.length : 0),
    [sessions, all, cwd, currentId, query, shown.length]
  );
  const picked = Math.min(pick, Math.max(0, shown.length - 1));

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${picked}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [picked]);

  const choose = async (s: AgentSession) => {
    // Open somewhere else, or of another folder: there, not here.
    if (openElsewhere(s.id, paneKey) || !samePath(s.cwd, cwd)) {
      onDone();
      await openAgentSession({ id: s.id, cwd: s.cwd, projectId: s.projectId }, 'gui');
      return;
    }
    if (useAgentGuiStore.getState().panes[paneKey]?.state.busy) {
      const ok = await ask('Claude is in the middle of a turn. Stop it and resume the other conversation?', {
        title: 'Resume a conversation',
        kind: 'warning',
      });
      if (!ok) return;
    }
    onDone();
    await resumeInPane(paneKey, s.id);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') setPick(Math.min(picked + 1, shown.length - 1));
    else if (e.key === 'ArrowUp') setPick(Math.max(picked - 1, 0));
    else if (e.key === 'Enter' && shown[picked]) void choose(shown[picked]);
    else if (e.key === 'Tab') setAll((v) => !v);
    else return;
    e.preventDefault();
  };

  return (
    <div className="flex flex-col">
      <div className="sticky -top-2 z-10 -mx-2 -mt-2 mb-1 flex items-center gap-2 border-b border-border/60 bg-card px-3 py-2">
        <Search className="size-3.5 shrink-0 text-faint" />
        <input
          autoFocus
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPick(0);
          }}
          onKeyDown={onKey}
          placeholder="Search the conversations"
          className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-faint"
        />
        <button
          type="button"
          onClick={() => {
            setAll((v) => !v);
            setPick(0);
          }}
          className={cn(
            'shrink-0 rounded-full border px-2 py-0.5 text-xs transition-colors',
            all ? 'border-accent-text/40 bg-accent-text/10 text-foreground' : 'border-border text-muted-foreground hover:text-foreground'
          )}
          title={`${cwd || 'No folder known for this pane'} — Tab: every project`}
        >
          {all ? 'All projects' : `${cwd ? folderName(cwd) : 'This folder'}${elsewhere > 0 ? ` · ${elsewhere} elsewhere` : ''}`}
        </button>
      </div>

      {error ? (
        <p className="px-3 py-4 text-center text-sm text-destructive">{error}</p>
      ) : !sessions ? (
        <div className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Reading your conversations…
        </div>
      ) : shown.length === 0 ? (
        <p className="px-3 py-4 text-center text-sm text-muted-foreground">
          {query ? `No conversation matches “${query}”.` : all ? 'No other conversation yet.' : 'No other conversation in this folder yet.'}
        </p>
      ) : (
        <div ref={listRef} role="listbox">
          {shown.map((s, i) => {
            const here = samePath(s.cwd, cwd);
            return (
              <button
                key={s.id}
                type="button"
                role="option"
                aria-selected={i === picked}
                data-index={i}
                onMouseMove={() => setPick(i)}
                onClick={() => void choose(s)}
                className={cn('flex w-full items-start gap-3 rounded-md px-3 py-2 text-left text-sm', i === picked && 'bg-accent')}
              >
                <MessageSquare className="mt-0.5 size-4 shrink-0 text-accent-text" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span className="min-w-0 flex-1 truncate text-foreground">{s.annotations?.customName || s.title}</span>
                    {(s.state === 'running' || s.state === 'waiting') && (
                      <span className="shrink-0 text-[11px] text-st-progress">{s.state === 'running' ? 'running' : 'waiting'}</span>
                    )}
                    <span className="shrink-0 text-xs text-faint">{formatRelativeTime(s.lastActivityAt)}</span>
                  </span>
                  <span className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
                    <span>{s.messageCount} messages</span>
                    {s.gitBranch && (
                      <span className="flex min-w-0 items-center gap-1 truncate">
                        <GitBranch className="size-3 shrink-0" />
                        {s.gitBranch}
                      </span>
                    )}
                    {!here && <span className="truncate text-faint">in {folderName(s.cwd)} · opens in a new tab</span>}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
