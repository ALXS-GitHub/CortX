/**
 * Whether a text to read aloud is in French or in English: each has its own
 * voice (`speech.ts`). Counts the small words every sentence has. Pure, tested
 * in `spokenLanguage.test.ts`.
 */
export type SpokenLanguage = 'fr' | 'en';

const FRENCH = new Set(
  'le la les l un une des du de d et est sont était a ont au aux ce c cette ces ça il elle ils elles je j tu te t vous nous on ne n pas plus que qu qui dans sur pour par avec sans se s sa son ses leur mais ou où donc fait faire être avoir tout tous toute bien oui non votre vos ton ta tes mon ma mes merci voici déjà aussi très y en'.split(' ')
);
const ENGLISH = new Set(
  'the an and is are was were be been it its this that these those of to in for with without from by at as you your we our they their he she i not no yes but or if then than so can will would should has have had do does did done all any some there here now which when what how into out up just also only'.split(' ')
);

/** The language of `text`; `otherwise` when nothing tells. */
export function spokenLanguage(text: string, otherwise: SpokenLanguage): SpokenLanguage {
  let fr = 0;
  let en = 0;
  for (const word of text.toLowerCase().match(/\p{L}+/gu) ?? []) {
    if (FRENCH.has(word)) fr += 1;
    if (ENGLISH.has(word)) en += 1;
    if (/[àâçèéêëîïôùûœ]/.test(word)) fr += 1;
  }
  return fr === en ? otherwise : fr > en ? 'fr' : 'en';
}
