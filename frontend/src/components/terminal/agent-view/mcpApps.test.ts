/**
 * Tests for MCP Apps' pure half (`mcpApps.ts`).
 *
 *     node src/components/terminal/agent-view/mcpApps.test.ts
 */
import { appCsp, mcpAppsOf, mcpToolName, resourceCsp, resourceHtml, withCsp } from './mcpApps.ts';

let passed = 0;
const failures: string[] = [];
function equal(name: string, actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed++;
  else failures.push(`${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

equal('tool name, server normalized', mcpToolName('my server.io', 'chart'), 'mcp__my_server_io__chart');
const status = {
  mcpServers: [
    {
      name: 'charts',
      tools: [
        { name: 'bar', _meta: { ui: { resourceUri: 'ui://charts/bar.html', visibility: ['model', 'app'] } } },
        { name: 'old', _meta: { 'ui/resourceUri': 'ui://charts/old.html' } },
        { name: 'plain' },
        { name: 'web', _meta: { ui: { resourceUri: 'https://evil' } } },
      ],
    },
  ],
};
equal('tools with an interface', mcpAppsOf(status), {
  mcp__charts__bar: { server: 'charts', tool: 'bar', uri: 'ui://charts/bar.html' },
  mcp__charts__old: { server: 'charts', tool: 'old', uri: 'ui://charts/old.html' },
});
equal('nothing to read', mcpAppsOf(null), {});
equal('html from text', resourceHtml({ contents: [{ uri: 'ui://x', mimeType: 'text/html', text: '<p>hi</p>' }] }), '<p>hi</p>');
equal('html from a blob', resourceHtml({ contents: [{ blob: btoa('<b>x</b>') }] }), '<b>x</b>');
equal(
  'declared domains, https only',
  resourceCsp({ contents: [{ _meta: { ui: { csp: { connectDomains: ['https://api.x.com', 'http://no'], resourceDomains: ['https://cdn.x.com'] } } } }] }),
  { connect: ['https://api.x.com'], resources: ['https://cdn.x.com'] }
);
equal('no network by default', appCsp({ connect: [], resources: [] }).includes("connect-src 'none'"), true);
equal('csp first in the head', withCsp('<html><head><title>t</title></head></html>', "default-src 'none'").startsWith('<html><head><meta http-equiv'), true);
equal('a fragment gets a document', withCsp('<p>x</p>', 'x').startsWith('<!doctype html><html><head><meta'), true);

if (failures.length > 0) throw new Error(failures.join('\n'));
console.log(`mcpApps: ${passed} passed`);
