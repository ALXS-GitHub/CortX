/**
 * Tests for rewinding a conversation (`rewind.ts`).
 *
 *     node src/components/terminal/agent-view/rewind.test.ts
 */
import { rewindPlan } from './rewind.ts';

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

const m = (id: string, role: 'user' | 'assistant', text: string, uuid?: string) =>
  ({ id, role, timestamp: '', parts: [{ type: 'text', text }], isSidechain: false, uuid }) as never;

const messages = [
  m('p1', 'user', 'first', 'u1'),
  m('a1', 'assistant', 'answer one', 'a1-last'),
  m('r1', 'user', '', 'tool-result-line'),
  m('a2', 'assistant', 'answer two', 'a2-last'),
  m('local:2', 'user', 'second'),
];

test('rewind to before a prompt: resume at the agent message before it', () => {
  assert.equal(rewindPlan(messages, 'local:2'), { index: 4, text: 'second', resumeAt: 'a2-last', checkpoint: null });
});

test('the first prompt: nothing to resume, a new session', () => {
  assert.equal(rewindPlan(messages, 'p1'), { index: 0, text: 'first', resumeAt: null, checkpoint: 'u1' });
});

test('not a prompt, or unknown: no plan', () => {
  assert.equal(rewindPlan(messages, 'a1'), null);
  assert.equal(rewindPlan(messages, 'nope'), null);
});

if (failures.length > 0) {
  console.error(`${failures.length} failed, ${passed} passed\n\n${failures.join('\n\n')}`);
  throw new Error(`${failures.length} test(s) failed`);
}
console.log(`rewind: ${passed} passed`);
