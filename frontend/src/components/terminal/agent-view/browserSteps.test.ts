/**
 * Tests for Claude in Chrome in the agent view (`browserSteps.ts`, and its
 * group in `conversationModel.ts`).
 *
 *     node src/components/terminal/agent-view/browserSteps.test.ts
 */
import { actionCount, browserLabel, browserTool, formatSpan, sitesOf, tabsOf } from './browserSteps.ts';
import { buildTurns } from './conversationModel.ts';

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

const C = 'mcp__claude-in-chrome__';

test('the tools are known by every name Claude Code gives them', () => {
  assert.equal(
    [`${C}computer`, 'mcp__remote-devices__Claude_in_Chrome__navigate', 'mcp__claude-device__chrome_find', 'mcp__zorg__show'].map(browserTool),
    ['computer', 'navigate', 'find', null]
  );
});

test('each call in words; a batch counts its actions', () => {
  const batch = {
    actions: [
      { name: 'computer', input: { action: 'left_click', coordinate: [1, 2], tabId: 1 } },
      { name: 'computer', input: { action: 'type', text: 'hello', tabId: 1 } },
      { name: 'computer', input: { action: 'screenshot', tabId: 1 } },
    ],
  };
  assert.equal(browserLabel(`${C}browser_batch`, batch, true), { verb: 'Batch · 3 actions', target: 'clicked, typed and captured the page' });
  assert.equal(actionCount(`${C}browser_batch`, batch), 3);
  assert.equal(browserLabel(`${C}computer`, { action: 'left_click', action_summary: 'Opens the Filters menu' }, true).verb, 'Opens the Filters menu');
  assert.equal(browserLabel(`${C}computer`, { action: 'key', text: 'Return' }, false), { verb: 'Pressing', target: 'Enter' });
  assert.equal(browserLabel(`${C}navigate`, { url: 'mail.google.com/mail/u/0' }, true), { verb: 'Opened', target: 'mail.google.com' });
  assert.equal(formatSpan(162_000), '2 min 42 s');
});

test('the site comes from the address opened, or from the tab listing', () => {
  const listing = `{"availableTabs":[{"tabId":7,"title":"Inbox","url":"https://mail.google.com/mail/u/0/"}],"tabGroupId":3}\n\nTab Context:\n- Available tabs:\n  • tabId 7: "Inbox" ("https://mail.google.com/mail/u/0/")`;
  assert.equal(tabsOf(listing).get(7)?.url, 'https://mail.google.com/mail/u/0/');
  assert.equal(
    sitesOf([
      { name: `${C}tabs_context_mcp`, input: {}, output: listing },
      { name: `${C}computer`, input: { action: 'screenshot', tabId: 7 }, output: '' },
      { name: `${C}navigate`, input: { url: 'https://github.com/x', tabId: 7 }, output: '' },
    ]),
    ['mail.google.com', 'github.com']
  );
});

test("the site is where the tab went, never Chrome's empty tab", () => {
  const tabs = (url: string) => `{"availableTabs":[{"tabId":5,"title":"x","url":"${url}"}]}`;
  assert.equal(
    sitesOf([
      { name: `${C}tabs_create_mcp`, input: {}, output: tabs('chrome://newtab/') },
      { name: `${C}computer`, input: { action: 'screenshot', tabId: 5 }, output: tabs('chrome://newtab/') },
      { name: `${C}navigate`, input: { url: 'www.pinterest.com', tabId: 5 }, output: tabs('https://www.pinterest.com/') },
      // A click that took the tab to another site.
      { name: `${C}browser_batch`, input: { actions: [{ name: 'computer', input: { action: 'left_click', tabId: 5 } }] }, output: tabs('https://example.org/pin/1') },
      { name: `${C}computer`, input: { action: 'screenshot', tabId: 5 }, output: '' },
    ]),
    ['www.pinterest.com', 'example.org']
  );
  assert.equal(sitesOf([{ name: `${C}navigate`, input: { url: 'localhost:5173', tabId: 1 }, output: '' }]), ['localhost:5173']);
  assert.equal(sitesOf([{ name: `${C}navigate`, input: { url: 'about:blank', tabId: 1 }, output: '' }]), []);
});

test("an answer's browser calls are one group, with the words between them", () => {
  let k = 0;
  const msg = (role: 'user' | 'assistant', parts: unknown[], at = '2026-12-07T10:00:00Z') => ({ id: `m${++k}`, role, timestamp: at, parts, isSidechain: false }) as never;
  const call = (id: string, name: string, input: unknown) => ({ type: 'tool-call', toolId: id, name, input });
  const result = (id: string) => ({ type: 'tool-result', toolId: id, output: 'ok', isError: false });
  const turns = buildTurns([
    msg('user', [{ type: 'text', text: 'Sort my mail' }]),
    msg('assistant', [call('a', `${C}tabs_context_mcp`, {})]),
    msg('user', [result('a')], '2026-12-07T10:00:05Z'),
    msg('assistant', [{ type: 'text', text: 'Checked. Making the filter.' }, call('b', `${C}computer`, { action: 'screenshot', tabId: 1 })]),
    msg('user', [result('b')], '2026-12-07T10:02:42Z'),
    msg('assistant', [{ type: 'text', text: 'Done.' }]),
  ]) as { kind: string; blocks?: { kind: string; items?: { kind: string }[]; startedAt?: string; endedAt?: string }[] }[];
  const blocks = turns[1].blocks!;
  assert.equal(blocks.map((b) => b.kind), ['browser', 'text']);
  assert.equal(blocks[0].items!.map((i) => i.kind), ['step', 'text', 'step']);
  assert.equal([blocks[0].startedAt, blocks[0].endedAt], ['2026-12-07T10:00:00Z', '2026-12-07T10:02:42Z']);
});

if (failures.length > 0) {
  console.error(`${failures.length} failed, ${passed} passed\n\n${failures.join('\n\n')}`);
  throw new Error(`${failures.length} test(s) failed`);
}
console.log(`browserSteps: ${passed} passed`);
