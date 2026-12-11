/**
 * `/chrome` in the agent view: Claude in Chrome for this conversation.
 *
 * In its terminal, Claude Code turns it on from your own choice (`/chrome` ›
 * Enabled by default). Driven by CortX (stream-json mode), it never does by
 * itself: it takes `--chrome` at its start. So the view starts it with your
 * choice (`agent_gui_start`), and this panel turns it on or off for the
 * conversation — the agent restarted on the same session — and reconnects
 * the extension.
 */
import { useEffect, useState } from 'react';
import { ExternalLink, RefreshCw } from 'lucide-react';
import { open as openExternal } from '@tauri-apps/plugin-shell';
import { useT } from '@/i18n';
import { agentGuiChromeDefault } from '@/lib/tauri';
import { cn } from '@/lib/utils';
import { reconnectPaneMcp, setPaneChrome, useAgentGuiStore } from './agentGuiStore';
import { SmallButton, Switch } from './CatalogList';
import type { GuiAgentState } from './streamJson';

/** The MCP server Claude Code runs Claude in Chrome through. */
const CHROME_SERVER = 'claude-in-chrome';
/** Where the extension is installed from. */
const EXTENSION_URL = 'https://claude.ai/chrome';

export function ChromePanel({ paneKey, state }: { paneKey: string; state: GuiAgentState }) {
  const t = useT().agentPanels.panels.chrome;
  const pane = useAgentGuiStore((s) => s.panes[paneKey]);
  const [byDefault, setByDefault] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void agentGuiChromeDefault()
      .then((on) => {
        if (!cancelled) setByDefault(on);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const running = pane?.status === 'running' || pane?.status === 'starting';
  // What this conversation asks for: your choice here, else Claude Code's.
  const wanted = pane?.chrome ?? byDefault ?? false;
  const active = running ? !!pane?.chromeActive : wanted;
  const server = state.info.mcpServers.find((m) => m.name === CHROME_SERVER);

  const toggle = async (on: boolean) => {
    setBusy(true);
    try {
      await setPaneChrome(paneKey, on);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 p-2 text-sm">
      <div className="flex items-start gap-3">
        <Switch on={active} onChange={(on) => void toggle(on)} disabled={busy} />
        <div className="min-w-0 flex-1">
          <p className="text-foreground">{active ? t.on : t.off}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{running ? t.restartNote : t.nextStartNote}</p>
        </div>
      </div>
      {active && running && (
        <div className="flex items-center gap-2 rounded-md border border-border/70 bg-background/40 px-3 py-2 text-xs">
          <span
            className={cn(
              'size-2 shrink-0 rounded-full',
              server?.status === 'connected' ? 'bg-st-done' : server?.status === 'failed' ? 'bg-destructive' : 'bg-st-progress',
            )}
          />
          <span className="min-w-0 flex-1 text-muted-foreground">
            {server?.status === 'connected' ? t.connected : server ? t.notConnected(server.status) : t.notListed}
          </span>
          <SmallButton onClick={() => void reconnectPaneMcp(paneKey, CHROME_SERVER)} title={t.reconnectTitle}>
            <RefreshCw className="size-3" />
            {t.reconnect}
          </SmallButton>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        {byDefault === null ? null : byDefault ? t.defaultOn : t.defaultOff}{' '}
        <button
          type="button"
          onClick={() => void openExternal(EXTENSION_URL).catch(() => {})}
          className="inline-flex items-center gap-1 text-accent-text hover:underline"
        >
          {t.extension}
          <ExternalLink className="size-3" />
        </button>
      </p>
    </div>
  );
}
