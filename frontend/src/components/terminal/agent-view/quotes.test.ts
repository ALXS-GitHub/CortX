/**
 * Tests for quoting a passage in the composer (`quotes.ts`).
 *
 *     node src/components/terminal/agent-view/quotes.test.ts
 */
import { quoteBlock, quoteInsertion, quoteRanges, splitQuotes } from './quotes.ts';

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

test('a passage becomes a block quote, blank lines kept', () => {
  assert.equal(quoteBlock('  first line  \n\n\n\nsecond\u00a0line\n'), '> first line\n>\n> second line');
});

test('the quote goes on lines of its own, the caret after it', () => {
  assert.equal(quoteInsertion('', 'a\nb'), '> a\n> b\n');
  assert.equal(quoteInsertion('ok so\n', 'a'), '> a\n');
  assert.equal(quoteInsertion('ok so', 'a'), '\n> a\n');
  assert.equal(quoteInsertion('x', '   '), '');
});

test('quote lines are found in the text', () => {
  const text = 'hi\n> a\n>\nyes';
  assert.equal(quoteRanges(text), [
    { start: 3, end: 6 },
    { start: 7, end: 8 },
  ]);
  // `>x` is not a quote (a shell redirect, say).
  assert.equal(quoteRanges('echo >x'), []);
});

test('a sent prompt is cut into quotes and answers', () => {
  assert.equal(splitQuotes('no quote here'), [{ quote: false, text: 'no quote here' }]);
  assert.equal(splitQuotes('> one\n> two\n\nwhy?\n> three\nok'), [
    { quote: true, text: 'one\ntwo' },
    { quote: false, text: 'why?' },
    { quote: true, text: 'three' },
    { quote: false, text: 'ok' },
  ]);
});

if (failures.length > 0) {
  console.error(`${failures.length} failed, ${passed} passed\n\n${failures.join('\n\n')}`);
  throw new Error(`${failures.length} test(s) failed`);
}
console.log(`quotes: ${passed} passed`);
