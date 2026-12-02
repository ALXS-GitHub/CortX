/**
 * Tests for finding a link under the pointer in page text (`pageLinks.ts`).
 *
 *     node src/lib/pageLinks.test.ts
 */
import { pageLinkCandidates, pageTokenAt } from './pageLinks.ts';

let passed = 0;
const failures: string[] = [];
function equal(name: string, actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed++;
  else failures.push(`${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

function paths(text: string, at: string, nth = 0) {
  let offset = -1;
  for (let i = 0; i <= nth; i++) offset = text.indexOf(at, offset + 1);
  const t = pageTokenAt(text, offset);
  return t?.kind === 'path' ? t.variants.map((v) => [v.raw, v.line ?? null, v.column ?? null]) : t;
}

equal('a path with a position', paths('see src/main.rs:42:7 for it', 'main'), [['src/main.rs', 42, 7]]);
equal('sentence punctuation is not the path', paths('Edited `src/a.ts`.', 'a.ts'), [['src/a.ts', null, null]]);
equal('a word is not a path', pageTokenAt('nothing here', 3), null);
equal('a space is nothing', pageTokenAt('a b', 1), null);
equal(
  'a path with a space, from its second half, longest first',
  paths('open C:\\Users\\Jane Doe\\x.txt now', 'Doe'),
  [
    ['C:\\Users\\Jane Doe\\x.txt now', null, null],
    ['C:\\Users\\Jane Doe\\x.txt', null, null],
    ['Doe\\x.txt now', null, null],
    ['Doe\\x.txt', null, null],
  ]
);
equal('from the first half: with and without the second', (paths('C:\\Users\\Jane Doe\\x.txt', 'Users') as unknown[]).length, 2);
equal('a URL', pageTokenAt('go to https://example.com/a?b=1, then', 12), {
  kind: 'url',
  url: 'https://example.com/a?b=1',
  start: 6,
  end: 31,
});
equal('a URL is not taken for a path', (pageTokenAt('https://x.dev/a/b', 10) as { kind: string }).kind, 'url');

const all = pageLinkCandidates('Edited src/a.ts:3 and ./b/c.md, see https://x.dev/p/q and docs/');
equal(
  'every candidate, URLs and paths',
  all.map((t) => (t.kind === 'url' ? t.url : t.variants.map((v) => v.raw))),
  ['https://x.dev/p/q', ['src/a.ts'], ['./b/c.md, see', './b/c.md'], ['docs/']]
);
equal('no path inside a URL', pageLinkCandidates('https://x.dev/a/b').length, 1);

if (failures.length > 0) throw new Error(failures.join('\n'));
console.log(`pageLinks: ${passed} passed`);
