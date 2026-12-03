/**
 * MCP Apps (SEP-1865, ticket CORT-69): an MCP tool may declare its own
 * interface — a `ui://` HTML resource in its `_meta.ui.resourceUri` (or the
 * older flat `ui/resourceUri`) — which a host shows in a sandboxed frame in
 * place of the raw result. Claude Code reports each tool's `_meta` in
 * `mcp_status`, reads the resource with `mcp_read_resource`, and calls tools
 * with `mcp_call`; `McpAppFrame.tsx` draws the frame and its message bridge.
 *
 * Pure, tested in `mcpApps.test.ts`.
 */

export interface McpApp {
  /** The server's name as `mcp_status` reports it (for `mcp_read_resource`). */
  server: string;
  /** The tool's own name on that server (for an app calling it again). */
  tool: string;
  uri: string;
}

/** Claude Code's name for a server's tool: `mcp__<server>__<tool>`, the server normalized. */
export function mcpToolName(server: string, tool: string): string {
  return `mcp__${server.replace(/[^a-zA-Z0-9_-]/g, '_')}__${tool}`;
}

function uiUri(meta: unknown): string | null {
  if (!meta || typeof meta !== 'object') return null;
  const m = meta as Record<string, unknown>;
  const ui = m.ui;
  const nested = ui && typeof ui === 'object' ? (ui as Record<string, unknown>).resourceUri : undefined;
  const uri = typeof nested === 'string' ? nested : typeof m['ui/resourceUri'] === 'string' ? (m['ui/resourceUri'] as string) : null;
  return uri && uri.startsWith('ui://') ? uri : null;
}

/** The tools that have an interface, by their full name, from `mcp_status`'s answer. */
export function mcpAppsOf(status: unknown): Record<string, McpApp> {
  const out: Record<string, McpApp> = {};
  const servers = status && typeof status === 'object' ? (status as Record<string, unknown>).mcpServers : null;
  if (!Array.isArray(servers)) return out;
  for (const s of servers) {
    if (!s || typeof s !== 'object') continue;
    const server = (s as Record<string, unknown>).name;
    const tools = (s as Record<string, unknown>).tools;
    if (typeof server !== 'string' || !Array.isArray(tools)) continue;
    for (const t of tools) {
      if (!t || typeof t !== 'object') continue;
      const name = (t as Record<string, unknown>).name;
      const uri = uiUri((t as Record<string, unknown>)._meta);
      if (typeof name === 'string' && uri) out[mcpToolName(server, name)] = { server, tool: name, uri };
    }
  }
  return out;
}

/** The HTML of `mcp_read_resource`'s answer (a ReadResourceResult), or null. */
export function resourceHtml(response: unknown): string | null {
  const contents = response && typeof response === 'object' ? (response as Record<string, unknown>).contents : null;
  if (!Array.isArray(contents)) return null;
  for (const c of contents) {
    if (!c || typeof c !== 'object') continue;
    const r = c as Record<string, unknown>;
    if (typeof r.text === 'string') return r.text;
    if (typeof r.blob === 'string') {
      try {
        return new TextDecoder().decode(Uint8Array.from(atob(r.blob), (ch) => ch.charCodeAt(0)));
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** The domains an app's resource asks for (`_meta.ui.csp`), for its frame's CSP. */
export function resourceCsp(response: unknown): { connect: string[]; resources: string[] } {
  const out = { connect: [] as string[], resources: [] as string[] };
  const contents = response && typeof response === 'object' ? (response as Record<string, unknown>).contents : null;
  const first = Array.isArray(contents) ? (contents[0] as Record<string, unknown> | undefined) : undefined;
  const ui = (first?._meta as Record<string, unknown> | undefined)?.ui as Record<string, unknown> | undefined;
  const csp = ui?.csp as Record<string, unknown> | undefined;
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((d): d is string => typeof d === 'string' && /^https:\/\/[^\s;'"]+$/.test(d)) : []);
  out.connect = list(csp?.connectDomains);
  out.resources = list(csp?.resourceDomains);
  return out;
}

/** The frame's Content-Security-Policy: no network but what the app declared. */
export function appCsp(csp: { connect: string[]; resources: string[] }): string {
  const res = ["'self'", 'data:', 'blob:', ...csp.resources].join(' ');
  return [
    "default-src 'none'",
    `script-src 'unsafe-inline' ${res}`,
    `style-src 'unsafe-inline' ${res}`,
    `img-src ${res}`,
    `font-src ${res}`,
    `media-src ${res}`,
    `connect-src ${csp.connect.length ? csp.connect.join(' ') : "'none'"}`,
    "frame-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
  ].join('; ');
}

/** The resource's HTML with the CSP put first in its head. */
export function withCsp(html: string, csp: string): string {
  const meta = `<meta http-equiv="Content-Security-Policy" content="${csp.replace(/"/g, '&quot;')}">`;
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, (h) => `${h}${meta}`);
  if (/<html[^>]*>/i.test(html)) return html.replace(/<html[^>]*>/i, (h) => `${h}<head>${meta}</head>`);
  return `<!doctype html><html><head>${meta}</head><body>${html}</body></html>`;
}
