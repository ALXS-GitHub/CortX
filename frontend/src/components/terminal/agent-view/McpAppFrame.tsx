/**
 * An MCP App (SEP-1865, ticket CORT-69): the interface an MCP tool declares
 * (`mcpApps.ts`), drawn under its step in the conversation.
 *
 * **Isolation.** The resource is untrusted third-party HTML: it runs in an
 * iframe with `sandbox="allow-scripts allow-forms"` — no same origin, so no
 * access to CortX, its storage or Tauri — from `srcdoc`, with a CSP that
 * allows no network but the domains the resource declares (`_meta.ui.csp`).
 *
 * **The bridge** (JSON-RPC 2.0 over `postMessage`, the spec's names):
 * - `ui/initialize` → the host's info, capabilities and context (theme…);
 *   once `ui/notifications/initialized` arrives, the tool's arguments
 *   (`ui/notifications/tool-input`) and its result (`…/tool-result`) follow.
 * - `ui/notifications/size-changed` → the frame takes the height asked.
 * - `tools/call` → asked first ("The app wants to run…"), then `mcp_call`.
 * - `ui/open-link` → asked first, then opened in the browser.
 * - `ui/message` → its text goes into the composer, for you to send or not.
 * - `ping`, `ui/update-model-context` → acknowledged; anything else → an
 *   error (method not found).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppWindow, ChevronDown, Loader2 } from 'lucide-react';
import { ask } from '@tauri-apps/plugin-dialog';
import { open as openExternal } from '@tauri-apps/plugin-shell';
import { msg as messages, useT } from '@/i18n';
import { cn } from '@/lib/utils';
import type { ToolCallPart, ToolResultPart } from './conversationModel';
import { askPane } from './agentGuiStore';
import { appCsp, mcpToolName, resourceCsp, resourceHtml, withCsp, type McpApp } from './mcpApps';
import { setComposerText } from './turnActions';

type Json = Record<string, unknown>;

const MIN_HEIGHT = 80;
const MAX_HEIGHT = 1200;

export function McpAppFrame({
  paneKey,
  app,
  call,
  result,
}: {
  paneKey: string;
  app: McpApp;
  call: ToolCallPart;
  result: ToolResultPart | null;
}) {
  const t = useT().agentPanels.mcpApp;
  const [doc, setDoc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [height, setHeight] = useState(320);
  const [shown, setShown] = useState(true);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const ready = useRef(false);
  const sentResult = useRef<ToolResultPart | null>(null);

  // The resource's HTML, with its CSP.
  useEffect(() => {
    let alive = true;
    void askPane(paneKey, 'mcp_read_resource', { serverName: app.server, uri: app.uri }).then(({ response, error: err }) => {
      if (!alive) return;
      const html = resourceHtml(response);
      if (!html) {
        setError(err ?? messages().agentPanels.mcpApp.noHtml);
        return;
      }
      setDoc(withCsp(html, appCsp(resourceCsp(response))));
    });
    return () => {
      alive = false;
    };
  }, [paneKey, app.server, app.uri]);

  const post = useCallback((message: Json) => {
    frameRef.current?.contentWindow?.postMessage({ jsonrpc: '2.0', ...message }, '*');
  }, []);

  const sendResult = useCallback(() => {
    if (!ready.current || !result || sentResult.current === result) return;
    sentResult.current = result;
    post({
      method: 'ui/notifications/tool-result',
      params: {
        content: [{ type: 'text', text: result.output }],
        ...(result.structured !== undefined ? { structuredContent: result.structured } : {}),
        isError: result.isError,
      },
    });
  }, [post, result]);
  useEffect(sendResult, [sendResult]);

  useEffect(() => {
    const reply = (id: unknown, outcome: { result?: unknown; error?: { code: number; message: string } }) =>
      post({ id, ...outcome });
    const onMessage = (e: MessageEvent) => {
      if (!frameRef.current || e.source !== frameRef.current.contentWindow) return;
      const msg = e.data as Json | null;
      if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return;
      const id = msg.id;
      const params = (msg.params ?? {}) as Json;
      const isRequest = id !== undefined && id !== null;
      switch (msg.method) {
        case 'ui/initialize':
          reply(id, {
            result: {
              protocolVersion: typeof params.protocolVersion === 'string' ? params.protocolVersion : '2025-06-18',
              hostInfo: { name: 'CortX', version: '1' },
              hostCapabilities: { openLinks: {}, serverTools: {}, logging: {} },
              hostContext: {
                theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light',
                displayMode: 'inline',
                availableDisplayModes: ['inline'],
                locale: navigator.language,
                platform: 'desktop',
                toolInfo: { id: call.toolId, tool: { name: app.tool } },
              },
            },
          });
          return;
        case 'ui/notifications/initialized':
          ready.current = true;
          post({ method: 'ui/notifications/tool-input', params: { arguments: call.input ?? {} } });
          sendResult();
          return;
        case 'ui/notifications/size-changed': {
          const h = Number(params.height);
          if (Number.isFinite(h)) setHeight(Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, Math.ceil(h))));
          return;
        }
        case 'tools/call': {
          const name = typeof params.name === 'string' ? params.name : '';
          void (async () => {
            const words = messages();
            const okToRun = await ask(
              words.agentPanels.mcpApp.runTool(app.server, name, params.arguments ? JSON.stringify(params.arguments).slice(0, 400) : null),
              { title: words.agentPanels.mcpApp.runTitle, kind: 'warning', okLabel: words.agentPanels.mcpApp.runIt, cancelLabel: words.common.cancel }
            );
            if (!okToRun) return reply(id, { error: { code: -32000, message: 'Refused by the user.' } });
            const { response, error: err } = await askPane(paneKey, 'mcp_call', {
              tool: mcpToolName(app.server, name),
              arguments: (params.arguments as Json | undefined) ?? {},
              soft_error_result: true,
            });
            if (err) reply(id, { error: { code: -32000, message: err } });
            else reply(id, { result: response ?? {} });
          })();
          return;
        }
        case 'ui/open-link': {
          const url = typeof params.url === 'string' ? params.url : '';
          void (async () => {
            if (!/^https?:\/\//i.test(url)) return reply(id, { error: { code: -32602, message: 'Only http(s) links.' } });
            const words = messages();
            const go = await ask(words.agentPanels.mcpApp.openLink(url), {
              title: words.agentPanels.mcpApp.linkFrom(app.server),
              okLabel: words.common.open,
              cancelLabel: words.common.cancel,
            });
            if (go) await openExternal(url).catch(() => {});
            reply(id, { result: {} });
          })();
          return;
        }
        case 'ui/message': {
          const content = params.content;
          const parts = Array.isArray(content) ? content : [content];
          const text = parts
            .map((c) => (c && typeof c === 'object' && typeof (c as Json).text === 'string' ? ((c as Json).text as string) : ''))
            .filter(Boolean)
            .join('\n');
          // Into the composer, not sent: you decide.
          if (text) setComposerText(paneKey, text);
          reply(id, { result: {} });
          return;
        }
        case 'ping':
        case 'ui/update-model-context':
          if (isRequest) reply(id, { result: {} });
          return;
        default:
          if (isRequest) reply(id, { error: { code: -32601, message: `Not supported here: ${msg.method}` } });
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [post, sendResult, call.toolId, call.input, app.server, app.tool, paneKey]);

  return (
    <div className="av-card mt-1.5 mb-2 ml-5 overflow-hidden rounded-md border border-border bg-card/70">
      <button
        type="button"
        onClick={() => setShown((v) => !v)}
        className="flex w-full items-center gap-1.5 px-2.5 py-1 text-left text-xs text-muted-foreground hover:text-foreground"
        title={t.frameHint}
      >
        <AppWindow className="size-3.5" />
        <span className="font-medium">{app.tool}</span>
        <span className="text-faint">· {app.server} · {t.app}</span>
        <ChevronDown className={cn('ml-auto size-3.5 transition-transform', !shown && '-rotate-90')} />
      </button>
      {shown &&
        (error ? (
          <p className="border-t border-border px-2.5 py-2 text-xs text-st-blocked">{t.failed(error)}</p>
        ) : !doc ? (
          <p className="flex items-center gap-1.5 border-t border-border px-2.5 py-2 text-xs text-faint">
            <Loader2 className="size-3.5 animate-spin" /> {t.loading}
          </p>
        ) : (
          <iframe
            ref={frameRef}
            title={`${app.tool} (${app.server})`}
            srcDoc={doc}
            sandbox="allow-scripts allow-forms"
            referrerPolicy="no-referrer"
            className="block w-full border-t border-border bg-white"
            style={{ height }}
            onLoad={() => {
              ready.current = false;
              sentResult.current = null;
            }}
          />
        ))}
    </div>
  );
}
