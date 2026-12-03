/**
 * Tests for the composer's undoable edits (`fieldEdit.ts`).
 *
 *     node src/components/terminal/agent-view/fieldEdit.test.ts
 */
import { textEdit } from './fieldEdit.ts';

let passed = 0;
const failures: string[] = [];
function equal(name: string, actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed++;
  else failures.push(`${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}
const apply = (prev: string, e: { start: number; end: number; insert: string }) => prev.slice(0, e.start) + e.insert + prev.slice(e.end);

for (const [prev, next] of [
  ['', 'hello'],
  ['hello', ''],
  ['fix the bug', 'fix the parser bug'],
  ['aaa', 'aaaa'],
  ['/help', '/model '],
  ['a [Image #1] b', 'a  b'],
] as const) {
  equal(`${JSON.stringify(prev)} → ${JSON.stringify(next)}`, apply(prev, textEdit(prev, next)), next);
}
equal('only the change is typed', textEdit('fix the bug', 'fix the parser bug'), { start: 8, end: 8, insert: 'parser ' });
equal('nothing to do', textEdit('same', 'same'), { start: 4, end: 4, insert: '' });

if (failures.length > 0) throw new Error(failures.join('\n'));
console.log(`fieldEdit: ${passed} passed`);
