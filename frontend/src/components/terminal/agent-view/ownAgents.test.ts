/**
 * Tests for the agents you start beside a conversation (`ownAgents.ts`).
 *
 *     node src/components/terminal/agent-view/ownAgents.test.ts
 */
import { firstAsked, lastAnswer, nextOwnTab, ownAgentKey, ownAgentTitle } from './ownAgents.ts';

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

function equal(actual: unknown, expected: unknown) {
  const [a, e] = [JSON.stringify(actual), JSON.stringify(expected)];
  if (a !== e) throw new Error(`expected ${e}, got ${a}`);
}

let n = 0;
const said = (role: 'user' | 'assistant', ...texts: string[]) => ({
  id: `m${++n}`,
  role,
  timestamp: '2026-12-31T10:00:00Z',
  isSidechain: false,
  parts: texts.map((text) => ({ type: 'text' as const, text })),
});

test('its key belongs to the pane, as its side chat does', () => {
  equal(ownAgentKey('shell:7', 'own:3'), 'shell:7::side:3');
  equal('shell:7::side:3'.split('::side')[0], 'shell:7');
});

test('a new tab never takes the id of an open one', () => {
  equal(nextOwnTab([]), 'own:1');
  equal(nextOwnTab(['chat', 'own:1', 'agent:own:9', 'own:4']), 'own:5');
});

test('its title is the start of what it was first asked', () => {
  equal(ownAgentTitle([]), null);
  equal(ownAgentTitle([said('user', 'Check the\n seed list'), said('user', 'And more')]), 'Check the seed list');
  equal(ownAgentTitle([said('user', 'a'.repeat(80))])?.length, 60);
  equal(firstAsked([said('assistant', 'Hello'), said('user', 'Go')]), 'Go');
});

test('its answer: the last words since your last message', () => {
  equal(lastAnswer([said('user', 'Go'), said('assistant', 'I look.', 'Two are missing.')]), 'Two are missing.');
  equal(lastAnswer([said('user', 'Go'), said('assistant', 'Done.'), said('user', 'Again')]), null);
  // A tool's result is no message of yours.
  const result = { ...said('user'), parts: [{ type: 'tool-result' as const, toolId: 't', output: 'ok', isError: false }] };
  equal(lastAnswer([said('user', 'Go'), said('assistant', 'Done.'), result]), 'Done.');
});

if (failures.length > 0) {
  console.error(`${failures.length} failed, ${passed} passed\n\n${failures.join('\n\n')}`);
  throw new Error(`${failures.length} test(s) failed`);
}
console.log(`ownAgents: ${passed} passed`);
