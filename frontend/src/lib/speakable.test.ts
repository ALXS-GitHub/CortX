/**
 * Tests for what reading an answer aloud says (`speakable.ts`).
 *
 *     node src/lib/speakable.test.ts
 */
import { speakableText } from './speakable.ts';

let passed = 0;
const failures: string[] = [];
function equal(name: string, actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed++;
  else failures.push(`${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

equal('marks go, words stay', speakableText('## Done\n\n**Fixed** the `parser` in [main.rs](src/main.rs).'), 'Done\n\nFixed the parser in main.rs.');
equal('a code block is named, not read', speakableText('Run this:\n\n```bash\nnpm test\n```\n\nThen push.'), 'Run this:\n\nCode block.\n\nThen push.');
equal('a table is named once', speakableText('Here:\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nOk.'), 'Here:\n\nTable.\n\nOk.');
equal('bullets and URLs', speakableText('- one https://x.dev/a\n- two'), 'one \ntwo');
equal('a fence inside a fence', speakableText('````md\n```js\nx\n```\n````\nEnd'), 'Code block.\nEnd');

if (failures.length > 0) throw new Error(failures.join('\n'));
console.log(`speakable: ${passed} passed`);
