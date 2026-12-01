/**
 * Tests for `@` mentions in the composer (`mentions.ts`).
 *
 *     node src/components/terminal/agent-view/mentions.test.ts
 */
import { applyMention, mentionAt, mentionItems } from './mentions.ts';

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

test('the @word under the caret', () => {
  assert.equal(mentionAt('look at @src/a', 14), { start: 8, query: 'src/a' });
  assert.equal(mentionAt('@', 1), { start: 0, query: '' });
  assert.equal(mentionAt('mail me@example.com', 19), null);
  assert.equal(mentionAt('@src/a then', 11), null);
});

test('files, folders, then agents', () => {
  const items = mentionItems('ex', ['src/', 'src/explore.ts', 'my file.md'], [
    { name: 'Explore', description: 'Read-only search' },
    { name: 'claude', description: 'Catch-all' },
  ]);
  assert.equal(items.map((i) => [i.kind, i.value]), [
    ['folder', 'src/'],
    ['file', 'src/explore.ts'],
    ['file', '"my file.md"'],
    ['agent', 'agent-Explore'],
  ]);
});

test('inserting keeps completing in a folder, ends a file with a space', () => {
  const folder = { value: 'src/', label: 'src/', kind: 'folder' as const, detail: '' };
  const file = { value: 'src/app.ts', label: 'src/app.ts', kind: 'file' as const, detail: '' };
  assert.equal(applyMention('see @sr now', 7, 4, folder), { text: 'see @src/ now', caret: 9 });
  assert.equal(applyMention('see @src/a', 10, 4, file), { text: 'see @src/app.ts ', caret: 16 });
});

if (failures.length > 0) {
  console.error(`${failures.length} failed, ${passed} passed\n\n${failures.join('\n\n')}`);
  throw new Error(`${failures.length} test(s) failed`);
}
console.log(`mentions: ${passed} passed`);
