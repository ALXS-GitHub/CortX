/**
 * Panels for Claude Code's commands that, driven by a program (stream-json
 * mode), it answers with "/x isn't available in this environment":
 *
 * - `/login`, `/logout`, `/status`: the account. What it is signed in with
 *   comes from `claude auth status`; signing out is `claude auth logout`.
 *   Signing in is a browser flow Claude Code only runs in a terminal: it
 *   runs in the pane's own terminal (`claude auth login`), and the
 *   conversation opens again there once it is done.
 * - `/help`: every command, and what it does.
 * - `/rewind`: back to before one of your messages, as under each of them.
 */
import { useEffect, useMemo, useState } from 'react';
import { LogIn, LogOut, RefreshCw, RotateCcw, Search } from 'lucide-react';
import { ask } from '@tauri-apps/plugin-dialog';
import { toast } from 'sonner';
import { useT } from '@/i18n';
import { agentClaudeCli } from '@/lib/tauri';
import { cn } from '@/lib/utils';
import { restartPaneAgent, useAgentGuiStore } from './agentGuiStore';
import { SmallButton } from './CatalogList';
import { buildTurns } from './conversationModel';
import { switchToTui } from './paneMode';
import type { RewindMode } from './rewind';
import { allCommands, matchCommands, type SlashItem } from './slashCommands';
import { statusLines } from './viewCommands';
import type { GuiAgentState } from './streamJson';
import type { AgentMessage } from '@/types';

interface AuthState {
  loggedIn: boolean | null;
  /** `claude auth status --text`, line by line: "Login method: Claude Max account"… */
  lines: [string, string][];
}

async function readAuth(cwd: string): Promise<AuthState> {
  const [json, text] = await Promise.all([
    agentClaudeCli(cwd, ['auth', 'status', '--json']).catch(() => null),
    agentClaudeCli(cwd, ['auth', 'status', '--text']).catch(() => null),
  ]);
  let loggedIn: boolean | null = null;
  try {
    const parsed = json?.stdout ? (JSON.parse(json.stdout) as { loggedIn?: unknown }) : null;
    if (typeof parsed?.loggedIn === 'boolean') loggedIn = parsed.loggedIn;
  } catch {
    // Another shape: the text lines say it all the same.
  }
  return { loggedIn, lines: text?.stdout ? statusLines(text.stdout) : [] };
}

export function AccountPanel({ paneKey, state, onClose }: { paneKey: string; state: GuiAgentState; onClose: () => void }) {
  const t = useT().agentPanels.panels.account;
  const pane = useAgentGuiStore((s) => s.panes[paneKey]);
  const cwd = pane?.cwd || state.info.cwd || '';
  const [auth, setAuth] = useState<AuthState | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    setFailed(false);
    try {
      setAuth(await readAuth(cwd));
    } catch {
      setFailed(true);
    }
  };
  useEffect(() => {
    let cancelled = false;
    void readAuth(cwd)
      .then((a) => {
        if (!cancelled) setAuth(a);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [cwd]);

  const signIn = (flag: '--claudeai' | '--console' | '--sso') => {
    onClose();
    void switchToTui(paneKey, { before: `claude auth login ${flag}` });
  };
  const signOut = async () => {
    if (!(await ask(t.signOutConfirm, { title: t.signOutTitle, kind: 'warning' }))) return;
    setBusy(true);
    try {
      const out = await agentClaudeCli(cwd, ['auth', 'logout']);
      if (out.code !== 0) throw new Error(out.stderr || out.stdout);
      toast.success(t.signedOutToast);
      await load();
    } catch (e) {
      toast.error(t.signOutFailed, { description: String(e) });
    } finally {
      setBusy(false);
    }
  };

  const session: [string, string | null][] = [
    [t.account, state.info.account],
    [t.version, state.info.version],
    [t.sessionId, state.sessionId],
    [t.folder, state.info.cwd],
    [t.model, state.model],
    [t.mode, state.permissionMode],
  ];
  const running = pane?.status === 'running' || pane?.status === 'starting';

  return (
    <div className="space-y-3 p-2 text-sm">
      <div className="rounded-md border border-border/70 bg-background/40 px-3 py-2">
        <div className="flex items-center gap-2">
          <span
            className={cn(
              'size-2 shrink-0 rounded-full',
              auth?.loggedIn ? 'bg-st-done' : auth?.loggedIn === false ? 'bg-destructive' : 'bg-st-progress',
            )}
          />
          <span className="flex-1 font-medium text-foreground">
            {failed ? t.failed : !auth ? t.loading : auth.loggedIn === false ? t.signedOut : t.signedIn}
          </span>
          <SmallButton onClick={() => void load()} title={t.refresh}>
            <RefreshCw className="size-3" />
          </SmallButton>
        </div>
        {auth && auth.lines.length > 0 && (
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
            {auth.lines.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="min-w-0 truncate text-foreground" title={v}>
                  {v}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>

      <div className="space-y-1.5">
        <p className="px-1 text-xs font-medium text-foreground">{auth?.loggedIn ? t.switchAccount : t.signIn}</p>
        <div className="flex flex-wrap gap-1.5">
          <SmallButton onClick={() => signIn('--claudeai')}>
            <LogIn className="size-3" />
            {t.claudeai}
          </SmallButton>
          <SmallButton onClick={() => signIn('--console')}>{t.console}</SmallButton>
          <SmallButton onClick={() => signIn('--sso')}>{t.sso}</SmallButton>
          {auth?.loggedIn !== false && (
            <SmallButton onClick={() => void signOut()} disabled={busy}>
              <LogOut className="size-3" />
              {t.signOut}
            </SmallButton>
          )}
        </div>
        <p className="px-1 text-xs text-muted-foreground">{t.signInNote}</p>
      </div>

      <div className="space-y-1">
        <p className="px-1 text-xs font-medium text-foreground">{t.session}</p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 px-1 text-xs">
          {session
            .filter(([, v]) => !!v)
            .map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="min-w-0 truncate font-mono text-foreground" title={v ?? ''}>
                  {v}
                </dd>
              </div>
            ))}
        </dl>
      </div>

      {running && (
        <div className="flex items-center gap-2 px-1">
          <p className="flex-1 text-xs text-muted-foreground">{t.restartNote}</p>
          <SmallButton onClick={() => void restartPaneAgent(paneKey)}>
            <RotateCcw className="size-3" />
            {t.restart}
          </SmallButton>
        </div>
      )}
    </div>
  );
}

/** `/help`: every command, searchable; one chosen goes in the composer. */
export function HelpPanel({ state, onInsert }: { state: GuiAgentState; onInsert: (text: string) => void }) {
  const t = useT().agentPanels.panels.help;
  const [query, setQuery] = useState('');
  const items = useMemo(
    () => allCommands(state.commands ?? [], state.slashCommands, state.terminalSlashCommands ?? []),
    [state.commands, state.slashCommands, state.terminalSlashCommands],
  );
  const shown = matchCommands(query.trim().replace(/^\//, ''), items);
  const tag = (c: SlashItem) => (c.panel ? t.panel : c.run === 'action' ? t.action : c.run === 'terminal' ? t.terminal : null);
  return (
    <div className="space-y-2 p-1 text-sm">
      <p className="px-2 text-xs text-muted-foreground">
        {t.intro.before}
        <kbd className="kbd">/</kbd>
        {t.intro.after}
      </p>
      <label className="flex items-center gap-2 rounded-md border border-border/70 bg-background/40 px-2 py-1">
        <Search className="size-3.5 text-muted-foreground" />
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t.search}
          className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-faint"
        />
      </label>
      <div>
        {shown.map((c) => (
          <button
            key={c.name}
            type="button"
            onClick={() => onInsert(`/${c.name} `)}
            className="flex w-full items-baseline gap-3 rounded-sm px-2 py-1 text-left text-xs hover:bg-accent"
          >
            <span className="shrink-0 font-mono text-foreground">/{c.name}</span>
            {c.argumentHint && <span className="shrink-0 font-mono text-faint">{c.argumentHint}</span>}
            <span className="min-w-0 flex-1 truncate text-muted-foreground" title={c.description}>
              {c.description}
            </span>
            {tag(c) && <span className="shrink-0 rounded-sm bg-accent-text/10 px-1.5 text-[10px] text-accent-text">{tag(c)}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

/** `/rewind`: your messages, the latest first, each with the three ways back. */
export function RewindPanel({
  messages,
  onRewind,
  onDone,
}: {
  messages: readonly AgentMessage[];
  onRewind: (messageId: string, mode: RewindMode) => void;
  onDone: () => void;
}) {
  const t = useT().agentPanels.panels.rewind;
  const prompts = useMemo(
    () =>
      buildTurns(messages)
        .filter((turn) => turn.kind === 'user' && !turn.command && turn.text.trim() !== '')
        .reverse(),
    [messages],
  );
  if (prompts.length === 0) return <p className="px-3 py-4 text-center text-sm text-muted-foreground">{t.empty}</p>;
  const go = (id: string, mode: RewindMode) => {
    onDone();
    onRewind(id, mode);
  };
  return (
    <div className="p-1">
      {prompts.map((turn) => {
        if (turn.kind !== 'user') return null;
        const checkpoint = !!turn.uuid;
        return (
          <div key={turn.id} className="flex items-center gap-2 rounded-sm px-2 py-1.5 text-xs hover:bg-accent/50">
            <span className="min-w-0 flex-1 truncate text-foreground" title={turn.text}>
              {turn.text.replace(/\s+/g, ' ')}
            </span>
            <SmallButton onClick={() => go(turn.id, 'conversation')} title={t.conversationTitle}>
              {t.conversation}
            </SmallButton>
            <SmallButton onClick={() => go(turn.id, 'code')} title={checkpoint ? t.codeTitle : t.noCheckpoint} disabled={!checkpoint}>
              {t.code}
            </SmallButton>
            <SmallButton onClick={() => go(turn.id, 'both')} title={checkpoint ? t.bothTitle : t.noCheckpoint} disabled={!checkpoint}>
              {t.both}
            </SmallButton>
          </div>
        );
      })}
    </div>
  );
}
