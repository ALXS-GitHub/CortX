/**
 * Tests for numbers in words (`spokenNumbers.ts`).
 *
 *     node src/lib/spokenNumbers.test.ts
 */
import { numbersInWords } from './spokenNumbers.ts';

let passed = 0;
const failures: string[] = [];
function says(text: string, expected: string, lang = 'fr') {
  const actual = numbersInWords(text, lang);
  if (actual === expected) passed++;
  else failures.push(`${text}: expected "${expected}", got "${actual}"`);
}

says('128 passent, 2 échouent.', 'cent vingt-huit passent, deux échouent.');
says('21 71 80 81 91 99', 'vingt et un soixante et onze quatre-vingts quatre-vingt-un quatre-vingt-onze quatre-vingt-dix-neuf');
says('200 et 280', 'deux cents et deux cent quatre-vingts');
says('la v2', 'la v deux');
says('1000, 80000, 2000000, 12 500', 'mille, quatre-vingt mille, deux millions, douze mille cinq cents');
says('la version 2.4.1', 'la version deux point quatre point un');
says('3,5 Go, 40 %', 'trois virgule cinq Go, quarante pour cent');
says('à 14h30', 'à quatorze heures trente');
says('inbox.tsx. Ensuite', 'inbox point tsx. Ensuite');
says('Fini en 2027.', 'Fini en deux mille vingt-sept.');
says('le code 007', 'le code zéro zéro sept');
says('12,500 files, 3.5 GB', 'twelve thousand five hundred files, three point five GB', 'en');
says('128 Tests', '128 Tests', 'de');

if (failures.length > 0) throw new Error(failures.join('\n'));
console.log(`spokenNumbers: ${passed} passed`);
