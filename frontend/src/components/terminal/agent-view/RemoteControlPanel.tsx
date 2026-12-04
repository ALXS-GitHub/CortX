/**
 * `/rc` (`/remote-control`) in the agent view, as Claude Code's own: the
 * command turns Remote Control on straight away, and the panel says where
 * to continue the session — a link to claude.ai/code and a QR code for the
 * Claude app on a phone — with a way to turn it off. `/rc <name>` names the
 * session there. Remote Control lasts as long as this pane's agent runs.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { open as openExternal } from '@tauri-apps/plugin-shell';
import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import { Copy, ExternalLink, Loader2, Power } from 'lucide-react';
import { toast } from 'sonner';
import { buildMatrix } from '@/components/utilities/modules/qr-code/qr';
import { setPaneRemoteControl, useAgentGuiStore } from './agentGuiStore';

/** The QR code of a link, as an SVG (dark modules on a light plate, as phones read best). */
function QrCode({ text, size = 132 }: { text: string; size?: number }) {
  const path = useMemo(() => {
    const m = buildMatrix(text, 'M');
    let d = '';
    for (let r = 0; r < m.size; r++) for (let c = 0; c < m.size; c++) if (m.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
    return { d, size: m.size };
  }, [text]);
  const margin = 2;
  const box = path.size + margin * 2;
  return (
    <svg width={size} height={size} viewBox={`${-margin} ${-margin} ${box} ${box}`} className="shrink-0 rounded-md" shapeRendering="crispEdges" role="img" aria-label="QR code of the session's link">
      <rect x={-margin} y={-margin} width={box} height={box} fill="#fff" />
      <path d={path.d} fill="#000" />
    </svg>
  );
}

export function RemoteControlPanel({ paneKey, name, onDone }: { paneKey: string; name: string; onDone: () => void }) {
  const remote = useAgentGuiStore((s) => s.panes[paneKey]?.remoteControl ?? null);
  // Off when opened: it is being turned on (below).
  const [busy, setBusy] = useState(() => !useAgentGuiStore.getState().panes[paneKey]?.remoteControl);
  const [error, setError] = useState<string | null>(null);

  // As the CLI's `/rc`: the command itself turns it on (once per opening).
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current || useAgentGuiStore.getState().panes[paneKey]?.remoteControl) return;
    asked.current = true;
    void setPaneRemoteControl(paneKey, true, name || undefined).then((err) => {
      setError(err);
      setBusy(false);
    });
  }, [paneKey, name]);

  const turnOff = async () => {
    setBusy(true);
    const err = await setPaneRemoteControl(paneKey, false);
    setBusy(false);
    if (err) setError(err);
    else onDone();
  };

  if (busy && !remote) {
    return (
      <div className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Turning Remote Control on…
      </div>
    );
  }
  if (!remote) {
    return (
      <div className="space-y-2 px-3 py-3 text-sm">
        <p className="text-destructive">{error ?? 'Remote Control is off.'}</p>
        <p className="text-xs text-muted-foreground">
          It needs a Claude account signed in to Claude Code (not an API key), and a version of Claude Code that has it.
        </p>
        <button
          type="button"
          onClick={() => {
            setError(null);
            setBusy(true);
            void setPaneRemoteControl(paneKey, true, name || undefined).then((err) => {
              setError(err);
              setBusy(false);
            });
          }}
          className="rounded-md border border-border px-2.5 py-1 text-xs hover:bg-accent"
        >
          Try again
        </button>
      </div>
    );
  }
  return (
    <div className="flex items-start gap-4 px-3 py-2">
      <QrCode text={remote.sessionUrl} />
      <div className="min-w-0 flex-1 space-y-2 text-sm">
        <p className="text-foreground">
          <span className="mr-1.5 inline-block size-2 rounded-full bg-st-done align-middle" aria-hidden />
          Remote Control is on
        </p>
        <p className="text-xs text-muted-foreground">
          Continue this session from claude.ai/code, or scan the code with the Claude app on your phone. It stays on while this pane's agent runs.
        </p>
        <p className="truncate font-mono text-xs text-muted-foreground" title={remote.sessionUrl}>
          {remote.sessionUrl}
        </p>
        <div className="flex flex-wrap gap-1.5 pt-1">
          <button
            type="button"
            onClick={() => void openExternal(remote.sessionUrl).catch(() => {})}
            className="flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs hover:bg-accent"
          >
            <ExternalLink className="size-3.5" /> Open
          </button>
          <button
            type="button"
            onClick={() =>
              void writeText(remote.sessionUrl)
                .then(() => toast.success('Link copied'))
                .catch(() => {})
            }
            className="flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs hover:bg-accent"
          >
            <Copy className="size-3.5" /> Copy link
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void turnOff()}
            className="flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50"
          >
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Power className="size-3.5" />} Turn off
          </button>
        </div>
        {error && <p className="text-xs text-destructive">{error}</p>}
      </div>
    </div>
  );
}
