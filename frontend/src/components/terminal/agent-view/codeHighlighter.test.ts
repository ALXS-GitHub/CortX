/**
 * Tests for the code blocks' highlighter (`codeHighlighter.ts`).
 *
 *     node src/components/terminal/agent-view/codeHighlighter.test.ts
 */
import { codeHighlighter, plainResult } from './codeHighlighter.ts';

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

const lines = (r: ReturnType<typeof plainResult> | null) => r?.tokens.map((l) => l.map((t) => t.content).join(''));

test('a block without a known language answers at once, with all of its text', () => {
  // Streamed: each new piece must replace what was drawn first.
  const theme = { themes: ['github-light', 'github-dark'] };
  assert.equal(lines(codeHighlighter.highlight({ code: 'Cent', language: '', ...theme } as never)), ['Cent']);
  assert.equal(lines(codeHighlighter.highlight({ code: 'Centre\n12 rue des Lilas\nFRANCE\n', language: 'text', ...theme } as never)), [
    'Centre',
    '12 rue des Lilas',
    'FRANCE',
  ]);
});

test('plain text keeps empty lines, drops the trailing newlines', () => {
  assert.equal(lines(plainResult('a\n\nb\n\n')), ['a', '', 'b']);
});

if (failures.length > 0) {
  console.error(`${failures.length} failed, ${passed} passed\n\n${failures.join('\n\n')}`);
  throw new Error(`${failures.length} test(s) failed`);
}
console.log(`codeHighlighter: ${passed} passed`);
