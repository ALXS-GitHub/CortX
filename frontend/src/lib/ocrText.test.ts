/**
 * Tests for the text extractor's line joining (`ocrText.ts`).
 *
 *     node src/lib/ocrText.test.ts
 */
import { joinLines } from './ocrText.ts';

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

const equal = (actual: unknown, expected: unknown) => {
  if (actual !== expected) throw new Error(`expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
};

test('lines become one paragraph, spaced once', () => {
  equal(joinLines('The quick brown\n  fox jumps over\nthe lazy dog.'), 'The quick brown fox jumps over the lazy dog.');
});

test('blank lines and surrounding spaces go', () => {
  equal(joinLines('\n  First line  \n\n\nSecond line\n'), 'First line Second line');
});

test('a word cut at the end of a line is joined back, accents included', () => {
  equal(joinLines('une présen-\ntation claire'), 'une présentation claire');
  equal(joinLines('Ein Bei-\nspiel'), 'Ein Beispiel');
});

test('a dash that is not a cut word stays', () => {
  equal(joinLines('Pages 10 -\n12'), 'Pages 10 - 12');
  equal(joinLines('version 2-\n3'), 'version 2- 3');
});

test('nothing in, nothing out', () => {
  equal(joinLines(''), '');
  equal(joinLines('\n \n'), '');
});

console.log(`ocrText: ${passed} passed, ${failures.length} failed`);
if (failures.length) {
  for (const f of failures) console.log(`  x ${f}`);
  throw new Error(`${failures.length} test(s) failed`);
}
