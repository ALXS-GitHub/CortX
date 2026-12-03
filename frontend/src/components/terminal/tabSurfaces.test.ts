/**
 * Tests for the tabs' look (`tabSurfaces.ts`).
 *
 *     node src/components/terminal/tabSurfaces.test.ts
 */
import { tabPalette, tabSurfaceStyle } from './tabSurfaces.ts';

let passed = 0;
const failures: string[] = [];
function equal(name: string, actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed++;
  else failures.push(`${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

const cortx = [{ name: 'Teal', value: '#0d9488' }];
equal('nothing set: CortX look', tabSurfaceStyle({}, null).on, '');
equal('a setting', tabSurfaceStyle({ tabCurrentMaterial: 'solid', tabCurrentColor: '#123456' }, null).vars['--cx-tab-current-bg'], '#123456');
equal('the theme suggests', tabSurfaceStyle({}, { other: { material: 'clear' } }).vars['--cx-tab-other-bg'], 'transparent');
equal('your settings win when chosen', tabSurfaceStyle({ themeTabsLook: 'settings' }, { other: { material: 'clear' } }).on, '');
equal('CortX palette by default', tabPalette({}, null, cortx).colors.map((c) => c.value), ['#0d9488']);
equal('the theme palette', tabPalette({}, ['#ff0000', 'nope'], cortx).colors.map((c) => c.value), ['#ff0000']);
equal('not while My settings', tabPalette({ themeTabsLook: 'settings' }, ['#ff0000'], cortx).fromTheme, false);
equal('your colours after it, once', tabPalette({ tabCustomColors: ['#00ff00', '#0D9488'] }, null, cortx).colors.map((c) => c.value), ['#0d9488', '#00ff00']);

if (failures.length > 0) throw new Error(failures.join('\n'));
console.log(`tabSurfaces: ${passed} passed`);
