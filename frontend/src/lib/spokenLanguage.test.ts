/**
 * Tests for the language of a text read aloud (`spokenLanguage.ts`).
 *
 *     node src/lib/spokenLanguage.test.ts
 */
import { spokenLanguage } from './spokenLanguage.ts';

function equal(got: unknown, want: unknown, name = '') {
  if (got !== want) throw new Error(`${name}: ${String(got)} instead of ${String(want)}`);
}

const cases: [string, 'fr' | 'en'][] = [
  ["C'est fait, les tests passent.", 'fr'],
  ['Done, the tests pass.', 'en'],
  ['J’ai fait un commit et un push sur main : le build passe, et le hook pre-commit aussi.', 'fr'],
  ['I renamed the « déjà vu » file to deja-vu.ts and pushed it.', 'en'],
  ['Terminé.', 'fr'],
  ['Le refactoring du store est fini. Zustand, React Query et Tailwind restent à jour.', 'fr'],
  ['It works on my side. You can restart the app now.', 'en'],
];
for (const [text, want] of cases) for (const otherwise of ['fr', 'en'] as const) equal(spokenLanguage(text, otherwise), want, text);
// Nothing tells: the one you speak.
equal(spokenLanguage('OK.', 'fr'), 'fr');
equal(spokenLanguage('CortX 1.0.45', 'en'), 'en');

console.log(`spokenLanguage: ${cases.length * 2 + 2} passed`);
