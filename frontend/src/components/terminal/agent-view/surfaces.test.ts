/**
 * Tests for the agent view's surface colours (`surfaces.ts`).
 *
 *     node src/components/terminal/agent-view/surfaces.test.ts
 */
import { surfaceSetting, surfaceStyle, SURFACES } from './surfaces.ts';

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

const assert = {
  equal(actual: unknown, expected: unknown) {
    const a = JSON.stringify(actual);
    const e = JSON.stringify(expected);
    if (a !== e) throw new Error(`expected ${e}, got ${a}`);
  },
};

test('nothing set: the theme look, no variable', () => {
  assert.equal(surfaceStyle({}), { vars: {}, on: '' });
  assert.equal(surfaceStyle(null), { vars: {}, on: '' });
  // An opacity at its default is "nothing set".
  assert.equal(surfaceStyle({ agentViewCardOpacity: 75, agentViewBubbleColor: '  ' }), { vars: {}, on: '' });
});

test('a colour, an opacity, both', () => {
  const s = surfaceStyle({
    agentViewBubbleColor: '#ff0000',
    agentViewCodeOpacity: 60,
    agentViewTableColor: '#000000',
    agentViewTableOpacity: 30,
  });
  assert.equal(s.vars, {
    '--av-bubble-bg': '#ff0000',
    '--av-code-bg': 'color-mix(in srgb, var(--sidebar) 60%, transparent)',
    '--av-table-bg': 'color-mix(in srgb, #000000 30%, transparent)',
  });
  assert.equal(s.on, 'bubble code table');
});

test('a colour keeps the surface default opacity', () => {
  assert.equal(surfaceStyle({ agentViewPanelColor: '#123456' }).vars, {
    '--av-panel-bg': 'color-mix(in srgb, #123456 40%, transparent)',
  });
});

test('blur, and clamped values', () => {
  assert.equal(surfaceStyle({ agentViewSurfaceBlur: 12 }), { vars: { '--av-blur': '12px' }, on: 'blur' });
  assert.equal(surfaceSetting({ agentViewCodeOpacity: 140 }, SURFACES[1]).opacity, 100);
  assert.equal(surfaceSetting({ agentViewCodeOpacity: 'x' }, SURFACES[1]).opacity, 100);
});

if (failures.length > 0) {
  console.error(`${failures.length} failed, ${passed} passed\n\n${failures.join('\n\n')}`);
  throw new Error(`${failures.length} test(s) failed`);
}
console.log(`surfaces: ${passed} passed`);
