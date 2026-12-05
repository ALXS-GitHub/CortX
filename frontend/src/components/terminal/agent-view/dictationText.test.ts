/**
 * Tests for where dictation writes (`dictationText.ts`).
 *
 *     node src/components/terminal/agent-view/dictationText.test.ts
 */
import { dictatedParts, freshWords, joinSpoken, placeSpoken, shiftRange, tagDictated, untagDictated } from './dictationText.ts';

let passed = 0;
const failures: string[] = [];
function equal(name: string, actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed++;
  else failures.push(`${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

// At the caret in the middle of the text, spaced from both sides.
let s = placeSpoken('fix thebug', { start: 7, length: 0 }, 'parser');
equal('inserted at the caret', s.text, 'fix the parser bug');
equal('caret after the words', s.caret, 14);
// The phrase being heard changes: it replaces itself, not appends.
s = placeSpoken(s.text, s.region, 'parser and the');
equal('a partial replaces the last one', s.text, 'fix the parser and the bug');
s = placeSpoken(s.text, s.region, joinSpoken('parser and the', 'lexer'));
equal('then the finished phrases', s.text, 'fix the parser and the lexer bug');
equal('in an empty field', placeSpoken('', { start: 0, length: 0 }, ' hello ').text, 'hello');
equal('after a space, no second one', placeSpoken('fix ', { start: 4, length: 0 }, 'it').text, 'fix it');
equal('nothing heard leaves the text', placeSpoken('a b', { start: 1, length: 0 }, '').text, 'a b');
equal('joined phrases', joinSpoken(' one', '', 'two '), 'one two');

// A dictated range through edits ("Go [fix the bug] now").
const said = { start: 3, end: 14 };
const base = 'Go fix the bug now';
equal('typed before: moved along', shiftRange(said, base, 'Please go fix the bug now'.replace('Please go', 'Go, please,')), { start: 12, end: 23 });
equal('typed after: kept', shiftRange(said, base, 'Go fix the bug now please'), said);
equal('typed right after it: not part of it', shiftRange(said, base, 'Go fix the bug!! now'), said);
equal('typed right before it: not part of it', shiftRange(said, base, 'Go: fix the bug now'), { start: 4, end: 15 });
equal('edited inside: grows', shiftRange(said, base, 'Go fix the nasty bug now'), { start: 3, end: 20 });
equal('a word taken out inside: shrinks', shiftRange(said, base, 'Go fix bug now'), { start: 3, end: 10 });
equal('an edit across its edge: gone', shiftRange(said, base, 'Go fix'), null);
equal('all of it erased: gone', shiftRange(said, base, 'Go  now'), null);
equal('no change', shiftRange(said, base, base), said);

// Dictated passages tagged for the agent, and back.
const prompt = 'Go fix the bug now';
const tagged = tagDictated(prompt, [{ start: 3, end: 14 }]);
equal('a passage tagged', tagged, 'Go <dictated>fix the bug</dictated> now');
equal('untagged: the text and the passage', untagDictated(tagged), { text: prompt, ranges: [{ start: 3, end: 14 }] });
equal('two passages, in order', tagDictated('a b c', [{ start: 4, end: 5 }, { start: 0, end: 1 }]), '<dictated>a</dictated> b <dictated>c</dictated>');
equal('an empty or blank passage is not tagged', tagDictated('a  b', [{ start: 1, end: 2 }, { start: 2, end: 2 }]), 'a  b');
equal('no passage: the text as it is', tagDictated(prompt, []), prompt);
equal('parts for the display', dictatedParts('x <dictated>y</dictated>'), [{ text: 'x ', dictated: false }, { text: 'y', dictated: true }]);
equal('an unclosed tag is text', untagDictated('a <dictated>b').text, 'a <dictated>b');

equal('nothing stale: all of it', freshWords('fix the bug', ''), 'fix the bug');
equal('the words after the edit only', freshWords('fix the bug in the parser', 'fix the bug'), 'in the parser');
equal('a revised last word is written whole', freshWords('fix the bugs now', 'fix the bug'), 'bugs now');
equal('nothing new yet', freshWords('fix the bug', 'fix the bug'), '');

if (failures.length > 0) throw new Error(failures.join('\n'));
console.log(`dictationText: ${passed} passed`);
