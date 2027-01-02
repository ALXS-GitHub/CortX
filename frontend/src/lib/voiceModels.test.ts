/**
 * Tests for the lists of dictation models (`voiceModels.ts`).
 *
 *     node src/lib/voiceModels.test.ts
 */
import { byWeight, mistakes, serves, shortlisted, speaks, weightOf, type ModelView } from './voiceModels.ts';

let passed = 0;
function equal(name: string, got: unknown, want: unknown) {
  if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${name}: ${JSON.stringify(got)} instead of ${JSON.stringify(want)}`);
  passed += 1;
}

const model = (id: string, x: Partial<ModelView> = {}): ModelView => ({
  id, name: id, engine: 'gguf', realtime: false, both: false, description: '', languages: ['fr', 'en'], quantization: null, ramMb: null, wer: null, speed: null,
  recommended: false, recommendedFor: null, license: null, personal: false, vocabulary: false, bench: null, source: 'builtin', supported: true, unsupportedReason: null, installed: false,
  diskBytes: 0, downloadBytes: 100e6, component: null, ...x,
});
const heard = (fr: number, list?: number) => ({ offline: { fr: { wrong: fr, wrong_list: list } }, realtime: null, close: false });

equal('offline only', [serves(model('a'), 'offline'), serves(model('a'), 'realtime')], [true, false]);
equal('realtime only', [serves(model('a', { realtime: true }), 'offline'), serves(model('a', { realtime: true }), 'realtime')], [false, true]);
equal('both', serves(model('a', { realtime: true, both: true }), 'offline'), true);

equal('light', weightOf(model('a', { downloadBytes: 574e6 })), 'light');
equal('medium', weightOf(model('a', { downloadBytes: 1.67e9 })), 'medium');
equal('heavy', weightOf(model('a', { downloadBytes: 2.35e9 })), 'heavy');
equal('by its memory, without a size', weightOf(model('a', { downloadBytes: null, ramMb: 300 })), 'light');

equal('with your words', mistakes(model('a', { bench: heard(4, 2), vocabulary: true }), 'offline', 'fr'), 2);
equal('not given your words', mistakes(model('a', { bench: heard(4, 2) }), 'offline', 'fr'), 4);
equal('not measured that way', mistakes(model('a', { bench: heard(4) }), 'realtime', 'fr'), null);
equal('not measured in that language', mistakes(model('a', { bench: heard(4) }), 'offline', 'de'), null);

equal(
  'recommended first, then the fewest mistakes, those of another language last',
  byWeight(
    [
      model('untested'),
      model('worse', { bench: heard(9) }),
      model('english', { languages: ['en'], recommended: true }),
      model('better', { bench: heard(3) }),
      model('advised', { bench: heard(5), recommended: true }),
      model('big', { downloadBytes: 5e9 }),
      model('live', { realtime: true }),
    ],
    'offline',
    'fr'
  ).map((g) => [g.weight, g.models.map((m) => m.id)]),
  [
    ['light', ['advised', 'better', 'worse', 'untested', 'english']],
    ['heavy', ['big']],
  ]
);

equal('recommended: shown', shortlisted(model('a', { recommended: true }), 'offline', undefined, 'fr'), true);
equal('recommended the other way: not', shortlisted(model('a', { recommended: true, recommendedFor: 'realtime', both: true }), 'offline', undefined, 'fr'), false);
equal('recommended, in another language: not', shortlisted(model('a', { recommended: true, languages: ['en'] }), 'offline', undefined, 'fr'), false);
equal('downloaded: shown', shortlisted(model('a', { installed: true }), 'offline', undefined, 'fr'), true);
equal('chosen: shown', [shortlisted(model('a'), 'offline', 'a', 'fr'), shortlisted(model('a'), 'offline', 'b', 'fr')], [true, false]);
equal('many languages', speaks(model('a', { languages: ['multilingual'] }), 'ja'), true);

console.log(`voiceModels: ${passed} checks passed`);
