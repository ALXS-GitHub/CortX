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
equal('a code block is skipped', speakableText('Run this:\n\n```bash\nnpm test\n```\n\nThen push.'), 'Run this:\n\nThen push.');
equal('a table is skipped', speakableText('Here:\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nOk.'), 'Here:\n\nOk.');
equal('bullets and URLs', speakableText('- one https://x.dev/a\n- two'), 'one \ntwo');
equal('a fence inside a fence', speakableText('````md\n```js\nx\n```\n````\nEnd'), 'End');
equal('what is not shown is not read', speakableText('Done.<!-- note to self:\nnever said --> Next.\n<details><summary>More</summary>text</details>\n[1]: https://x.dev "Title"\n[^a]: hidden\nSee[^a] it.'), 'Done. Next.\nMoretext\n\n\nSee it.'.replace('\n\n\n', '\n\n'));
equal('inline code is as shown', speakableText('Use `Vec<String>` and `<!-- x -->`, 2 < 3 &amp; 4 > 1.'), 'Use Vec<String> and <!-- x -->, 2 < 3 & 4 > 1.');
equal('a comment in a code block stays in it', speakableText('A\n```html\n<!-- open\n```\nB'), 'A\nB');

if (failures.length > 0) throw new Error(failures.join('\n'));
console.log(`speakable: ${passed} passed`);
