/**
 * Tests for the /plugins panel's reading of `claude plugin list --json`.
 *
 *     node src/components/terminal/agent-view/pluginsCli.test.ts
 */
import { parseMarketplaces, parsePluginList } from './pluginList.ts';

const failures: string[] = [];
let passed = 0;
function test(name: string, body: () => void) {
  try {
    body();
    passed++;
  } catch (error) {
    failures.push(`${name}\n    ${error instanceof Error ? error.message : String(error)}`);
  }
}
const assert = {
  equal(actual: unknown, expected: unknown) {
    const a = JSON.stringify(actual);
    const e = JSON.stringify(expected);
    if (a !== e) throw new Error(`expected ${e}, got ${a}`);
  },
};

test('installed plugins with their scope and state, either shape of the output', () => {
  const installed = [
    { id: 'zinc@synced', version: '1.0.0', scope: 'synced', enabled: true, installPath: '/p/zinc' },
    { id: 'cc-plugin-you-should-know@builtin', version: 'unknown', scope: 'user', enabled: false },
  ];
  const a = parsePluginList(installed);
  const b = parsePluginList({ installed, available: [] });
  assert.equal(a, b);
  assert.equal(
    a.installed.map((p) => [p.name, p.marketplace, p.scope, p.enabled, p.version]),
    [
      ['zinc', 'synced', 'synced', true, '1.0.0'],
      ['cc-plugin-you-should-know', 'builtin', 'user', false, null],
    ]
  );
});

test('the catalog leaves out what is installed', () => {
  const c = parsePluginList({
    installed: [{ id: 'superpowers@dir', scope: 'user', enabled: true }],
    available: [
      { pluginId: 'superpowers@dir', name: 'superpowers', marketplaceName: 'dir', description: 'x' },
      { pluginId: 'frontend-design@dir', name: 'frontend-design', marketplaceName: 'dir', description: 'Interfaces', version: '1.2.0' },
    ],
  });
  assert.equal(c.available.map((p) => [p.id, p.version]), [['frontend-design@dir', '1.2.0']]);
});

test('marketplaces with where they come from', () => {
  assert.equal(
    parseMarketplaces([
      { name: 'claude-plugins-official', source: 'github', repo: 'anthropics/claude-plugins-official', installLocation: '/x' },
      { name: 'local', source: 'directory', path: '/home/me/plugins' },
      { nope: true },
    ]),
    [
      { name: 'claude-plugins-official', source: 'github', location: 'anthropics/claude-plugins-official' },
      { name: 'local', source: 'directory', location: '/home/me/plugins' },
    ]
  );
  assert.equal(parseMarketplaces({}), []);
});

if (failures.length > 0) {
  console.error(`${failures.length} failed, ${passed} passed\n\n${failures.join('\n\n')}`);
  throw new Error(`${failures.length} test(s) failed`);
}
console.log(`pluginsCli: ${passed} passed`);
