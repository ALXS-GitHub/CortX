/**
 * Tests for the pieces a text is read aloud in (`spokenText.ts`).
 *
 *     node src/lib/spokenText.test.ts
 */
import { spokenPieces } from './spokenText.ts';

let passed = 0;
const failures: string[] = [];
function equal(name: string, actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed++;
  else failures.push(`${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

const first = 'C’est envoyé à la session Zorg.';
const rest = 'Elle lance les tests de la version 1.0.42 dans main.rs, puis elle corrige ce qui casse. Je te dis quand c’est fini.';
equal('sentences stay whole, the first piece is short', spokenPieces(`${first} ${rest}`), [first, rest]);
equal('short ones go together', spokenPieces('Oui. Non.'), ['Oui. Non.']);

const long = spokenPieces(`${'mot '.repeat(50).trim()}, ${'mot '.repeat(40).trim()}.`);
equal('a long sentence is cut at a comma', [long.length, long[0].endsWith(',')], [2, true]);
const bare = spokenPieces('mot '.repeat(200));
equal('else between words, none lost', [bare.every((p) => p.length <= 240), bare.join(' ').split(' ').length], [true, 200]);
equal('even one endless word', spokenPieces('a'.repeat(600)).every((p) => p.length <= 240), true);
equal('nothing to say is nothing', spokenPieces(' \n\n — … '), []);

if (failures.length > 0) throw new Error(failures.join('\n'));
console.log(`spokenText: ${passed} passed`);
