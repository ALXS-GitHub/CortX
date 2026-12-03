/**
 * Tests for the status a resumed session shows before its agent starts
 * (`statusMemory.ts`).
 *
 *     node src/components/terminal/agent-view/statusMemory.test.ts
 */
import { baseModel, contextWindowOf, DEFAULT_CONTEXT_WINDOW, mergePreview } from './statusMemory.ts';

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

test('base model and windows', () => {
  assert.equal(baseModel('claude-opus-5-5[1m]'), 'claude-opus-5-5');
  assert.equal(contextWindowOf('claude-opus-5-5[1m]', {}), 1_000_000);
  assert.equal(contextWindowOf('claude-opus-5-5', { 'claude-opus-5-5': 500_000 }), 500_000);
  assert.equal(contextWindowOf(null, {}), DEFAULT_CONTEXT_WINDOW);
});

test('nothing known: nothing shown', () => {
  assert.equal(mergePreview(undefined, null, {}), { model: null, effort: null, context: null });
});

test('from the transcript only', () => {
  const p = mergePreview(undefined, { model: 'claude-sonnet-5-5', contextTokens: 50_000 }, {});
  assert.equal(p.model, 'claude-sonnet-5-5');
  assert.equal(p.context?.percentage, 25);
  assert.equal(p.effort, null);
});

test('what was kept fills the effort, the window and the exact model name', () => {
  const kept = { model: 'claude-opus-5-5[1m]', effort: 'high', context: { total: 10_000, max: 1_000_000 }, at: 1 };
  const p = mergePreview(kept, { model: 'claude-opus-5-5', contextTokens: 250_000 }, {});
  assert.equal(p.model, 'claude-opus-5-5[1m]');
  assert.equal(p.effort, 'high');
  assert.equal(p.context?.total, 250_000);
  assert.equal(p.context?.max, 1_000_000);
  assert.equal(p.context?.percentage, 25);
});

test('the session went on with another model in a terminal: the transcript wins', () => {
  const kept = { model: 'opus', effort: 'low', context: { total: 1, max: 200_000 }, at: 1 };
  const p = mergePreview(kept, { model: 'claude-haiku-5-5', contextTokens: 20_000 }, { 'claude-haiku-5-5': 200_000 });
  assert.equal(p.model, 'claude-haiku-5-5');
  assert.equal(p.context?.percentage, 10);
});

test('no transcript tokens: what was kept', () => {
  const kept = { model: 'opus', effort: null, context: { total: 50_000, max: 200_000 }, at: 1 };
  assert.equal(mergePreview(kept, null, {}).context?.percentage, 25);
});

if (failures.length > 0) {
  console.error(`${failures.length} failed, ${passed} passed\n\n${failures.join('\n\n')}`);
  throw new Error(`${failures.length} test(s) failed`);
}
console.log(`statusMemory: ${passed} passed`);
