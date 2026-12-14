/**
 * Tests for the composer's `/` list (`slashCommands.ts`).
 *
 *     node src/components/terminal/agent-view/slashCommands.test.ts
 */
import { allCommands, matchCommands, panelCommand, panelOf } from './slashCommands.ts';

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

const agent = [
  { name: 'compact', description: 'Clear history but keep a summary', argumentHint: '<focus>' },
  { name: 'mcp', description: 'Manage MCP servers' },
  { name: 'design:ux-copy', description: 'Write UX copy' },
  ...Array.from({ length: 40 }, (_, i) => ({ name: `skill-${i}`, description: 'a skill' })),
];

test('every command is listed, none cut off; the view panels first, no duplicates', () => {
  const items = allCommands(agent);
  // The view's 25 panels, its 12 actions, the terminal's 18 screens, compact,
  // design:ux-copy, the 40 skills, and /clear and /init (Claude Code's own, not announced).
  assert.equal(items.length, 25 + 12 + 18 + 1 + 1 + 40 + 2);
  assert.equal(items[0].name, 'mcp');
  assert.equal(items.filter((i) => i.name === 'mcp').length, 1);
  assert.equal(matchCommands('', items).length, items.length);
  assert.equal(matchCommands('skill', items).length, 41); // the 40 skills, and /skills
});

test('commands an announced list left out are still there', () => {
  // Only in the init message's list: listed, with Claude Code's own description when it is one.
  const items = allCommands([{ name: 'review', description: 'Review a PR' }], ['review', 'compact', 'my-command']);
  const compact = items.find((i) => i.name === 'compact');
  assert.equal(compact?.description, 'Free up context by summarizing the conversation so far');
  assert.equal(items.filter((i) => i.name === 'review').length, 1);
  assert.equal(items.some((i) => i.name === 'my-command'), true);
  // In neither list: /compact, /clear and /init all the same.
  const bare = allCommands([]).map((i) => i.name);
  assert.equal(['compact', 'clear', 'init'].every((n) => bare.includes(n)), true);
  // The agent's own description wins over CortX's.
  assert.equal(allCommands(agent).find((i) => i.name === 'compact')?.description, 'Clear history but keep a summary');
});

test('names starting with the query, then containing it, then descriptions', () => {
  const items = allCommands(agent);
  assert.equal(matchCommands('co', items).map((i) => i.name).slice(0, 3), ['context', 'cost', 'config']);
  assert.equal(matchCommands('ux', items).map((i) => i.name), ['design:ux-copy']);
  assert.equal(matchCommands('summary', items).map((i) => i.name), ['compact']);
});

test('the typed lines that open a panel', () => {
  assert.equal(panelOf('/mcp'), 'mcp');
  assert.equal(panelOf(' /Model  '), 'model');
  assert.equal(panelOf('/cost'), 'usage');
  assert.equal(panelOf('/compact'), null);
  assert.equal(panelOf('/model sonnet'), null);
  assert.equal(panelOf('hello /mcp'), null);
  assert.equal(panelOf('/resume'), 'resume');
  assert.equal(panelOf('/rc'), 'remote');
  assert.equal(panelCommand('/remote-control My laptop'), { panel: 'remote', arg: 'My laptop' });
  // Only /resume takes an argument: it searches the list.
  assert.equal(panelCommand('/resume  favorites album '), { panel: 'resume', arg: 'favorites album' });
  assert.equal(panelCommand('/mcp'), { panel: 'mcp', arg: '' });
  assert.equal(panelCommand('/model sonnet'), null);
  assert.equal(panelCommand('/compact now'), null);
});

if (failures.length > 0) {
  console.error(`${failures.length} failed, ${passed} passed\n\n${failures.join('\n\n')}`);
  throw new Error(`${failures.length} test(s) failed`);
}
console.log(`slashCommands: ${passed} passed`);
