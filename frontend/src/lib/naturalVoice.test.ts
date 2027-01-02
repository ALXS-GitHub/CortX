/**
 * Tests for the voice chosen for a language (`naturalVoice.ts`).
 *
 *     node src/lib/naturalVoice.test.ts
 */
import type { SpokenVoice } from '../types/index.ts';
import { naturalVoice, type SpeechModel } from './naturalVoice.ts';

let passed = 0;
function equal(name: string, got: unknown, want: unknown) {
  if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${name}: ${JSON.stringify(got)} instead of ${JSON.stringify(want)}`);
  passed += 1;
}

const voice = (id: string, language: string | null = null) => ({ id, name: id, language, woman: true });
const model = (id: string, voices: SpeechModel['voices'], tones: string[], installed = true): SpeechModel => ({
  id, name: id, maker: '', voices, tones, personal: false, recommended: false, bench: null, installed, installing: false, downloadBytes: 0,
});
const libra = model('libra', [voice('nina'), voice('omar')], ['clear', 'calm']);
const phonon = model('phonon', [voice('helene', 'fr'), voice('marius', 'fr'), voice('harper', 'en')], []);
const pick = (models: SpeechModel[], chosen: SpokenVoice | undefined, language: 'fr' | 'en') => {
  const v = naturalVoice(models, chosen, language);
  return v && [v.model.id, v.voice.id, v.tone, v.pace];
};

equal('the first model, clear and quick', pick([libra, phonon], undefined, 'fr'), ['libra', 'nina', 'clear', 'fast']);
equal('what is chosen', pick([libra, phonon], { voice: 'cortx:libra:omar', tone: 'calm', pace: 'slow' }, 'en'), ['libra', 'omar', 'calm', 'slow']);
equal('no tone', pick([libra], { tone: 'none' }, 'fr'), ['libra', 'nina', 'none', 'fast']);
equal('a tone it does not know', pick([libra], { tone: 'robot' }, 'fr'), ['libra', 'nina', 'clear', 'fast']);
equal('each language its own first', [pick([phonon], undefined, 'fr'), pick([phonon], undefined, 'en')], [
  ['phonon', 'helene', 'none', 'fast'],
  ['phonon', 'harper', 'none', 'fast'],
]);
equal('a voice of the other language', pick([libra, phonon], { voice: 'cortx:phonon:harper' }, 'fr'), ['phonon', 'helene', 'none', 'fast']);
equal('its model has gone', pick([{ ...libra, installed: false }, phonon], { voice: 'cortx:libra:omar' }, 'fr'), ['phonon', 'helene', 'none', 'fast']);
equal('a system voice', pick([libra], { voice: 'Microsoft Hortense' }, 'fr'), null);
equal('nothing installed', pick([{ ...libra, installed: false }], undefined, 'fr'), null);

console.log(`naturalVoice: ${passed} passed`);
