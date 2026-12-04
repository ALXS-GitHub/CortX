/**
 * Tests for the agent view's surfaces (`surfaces.ts`).
 *
 *     node src/components/terminal/agent-view/surfaces.test.ts
 */
import { adoptSurfaces, effectiveSurface, materializeSurfaces, surfaceMaterial, surfaceStyle, SURFACES } from './surfaces.ts';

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

const [bubble, code, table, card, , panel] = SURFACES;

test('nothing set: the theme look, no variable', () => {
  assert.equal(surfaceStyle({}), { vars: {}, on: '', frosted: '' });
  assert.equal(surfaceStyle(null), { vars: {}, on: '', frosted: '' });
  // An opacity at its default is "nothing set".
  assert.equal(surfaceStyle({ agentViewCardOpacity: 75, agentViewBubbleColor: '  ' }), { vars: {}, on: '', frosted: '' });
});

test('older settings: a colour or an opacity is Tinted', () => {
  assert.equal(surfaceMaterial({ agentViewBubbleColor: '#ff0000' }, bubble).kind, 'tint');
  assert.equal(surfaceMaterial({ agentViewCodeOpacity: 60 }, code).opacity, 60);
  assert.equal(surfaceMaterial({ agentViewPanelColor: '#123456' }, panel).opacity, 40);
  const s = surfaceStyle({
    agentViewTableColor: '#000000',
    agentViewTableOpacity: 30,
  });
  assert.equal(s.vars, {
    '--av-table-bg': 'color-mix(in srgb, #000000 30%, transparent)',
    '--av-table-filter': 'none',
  });
  assert.equal(s.on, 'table');
});

test('older settings: the shared blur makes every surface Blurred', () => {
  const s = surfaceStyle({ agentViewSurfaceBlur: 12 });
  assert.equal(s.on, 'bubble code table card composer panel');
  assert.equal(s.vars['--av-card-filter'], 'blur(12px)');
  assert.equal(s.vars['--av-card-bg'], 'color-mix(in srgb, var(--card) 75%, transparent)');
});

test('a material wins over the older settings', () => {
  const cfg = {
    agentViewSurfaceBlur: 12,
    agentViewCardMaterial: 'tint',
    agentViewCardOpacity: 50,
  };
  assert.equal(surfaceMaterial(cfg, card), {
    kind: 'tint',
    color: null,
    opacity: 50,
    blur: 12,
  });
  assert.equal(surfaceStyle(cfg).vars['--av-card-filter'], 'none');
  assert.equal(surfaceStyle({ agentViewCodeMaterial: 'theme', agentViewCodeColor: '#fff' }).on, '');
});

test('frosted: listed for its edge', () => {
  const s = surfaceStyle({
    agentViewComposerMaterial: 'frosted',
    agentViewComposerBlur: 20,
  });
  assert.equal(s.frosted, 'composer');
  assert.equal(s.vars['--av-composer-filter'].startsWith('blur(20px)'), true);
  assert.equal(typeof s.vars['--av-composer-shadow'], 'string');
});

test('transparent and solid', () => {
  assert.equal(surfaceStyle({ agentViewBubbleMaterial: 'clear' }).vars, {
    '--av-bubble-bg': 'transparent',
    '--av-bubble-filter': 'none',
  });
  assert.equal(
    surfaceStyle({
      agentViewTableMaterial: 'solid',
      agentViewTableColor: '#222',
    }).vars['--av-table-bg'],
    '#222',
  );
  void table;
});

test('materialize: older settings written out, shared blur dropped', () => {
  const out = materializeSurfaces({
    agentViewSurfaceBlur: 8,
    agentViewBubbleMaterial: 'solid',
  });
  assert.equal(out.agentViewSurfaceBlur, undefined);
  assert.equal('agentViewSurfaceBlur' in out, true);
  assert.equal(out.agentViewBubbleMaterial, undefined);
  assert.equal(out.agentViewCardMaterial, 'blur');
  assert.equal(out.agentViewCardBlur, 8);
  assert.equal(Object.keys(materializeSurfaces({})), ['agentViewSurfaceBlur']);
});

test("the theme's suggestions: only where it has one, only while followed", () => {
  const sug = { card: { material: 'frosted', opacity: 60, blur: 18 } };
  assert.equal(effectiveSurface({}, card, sug).from, 'theme');
  assert.equal(effectiveSurface({}, card, sug).material.kind, 'frosted');
  assert.equal(effectiveSurface({ agentViewBubbleMaterial: 'solid' }, bubble, sug), {
    material: { kind: 'solid', color: null, opacity: 100, blur: 12 },
    from: 'settings',
  });
  assert.equal(effectiveSurface({ themeAgentViewLook: 'settings' }, card, sug).material.kind, 'theme');
  assert.equal(surfaceStyle({}, sug).frosted, 'card');
  assert.equal(surfaceStyle({}, null).on, '');
  assert.equal(surfaceStyle({}, { card: { material: 'nonsense' } }).on, '');
});

test('adopt: the suggestions become yours', () => {
  const out = adoptSurfaces({ agentViewBubbleMaterial: 'solid' }, { card: { material: 'blur', color: '#101010' } });
  assert.equal(out.themeAgentViewLook, 'settings');
  assert.equal(out.agentViewCardMaterial, 'blur');
  assert.equal(out.agentViewCardColor, '#101010');
  assert.equal(out.agentViewBubbleMaterial, undefined);
});

test('clamped values', () => {
  assert.equal(surfaceMaterial({ agentViewCodeOpacity: 140 }, code).opacity, 100);
  assert.equal(surfaceMaterial({ agentViewCodeOpacity: 'x' }, code).opacity, 100);
});

test('inline code keeps its own shade, or the colour you chose', () => {
  const solid = surfaceStyle({ agentViewCodeMaterial: 'solid' }).vars;
  assert.equal(solid['--av-code-bg'], 'var(--sidebar)');
  assert.equal(solid['--av-code-inline-bg'], 'var(--muted)');
  const coloured = surfaceStyle({ agentViewCodeMaterial: 'solid', agentViewCodeColor: '#123456' }).vars;
  assert.equal(coloured['--av-code-inline-bg'], '#123456');
  // Never blurred: wrapped over two lines, the blur would cover the paragraph.
  assert.equal(surfaceStyle({ agentViewCodeMaterial: 'blur', agentViewCodeBlur: 6 }).vars['--av-code-inline-filter'], undefined);
  assert.equal(surfaceStyle({ agentViewBubbleMaterial: 'solid' }).vars['--av-code-inline-bg'], undefined);
});

if (failures.length > 0) {
  console.error(`${failures.length} failed, ${passed} passed\n\n${failures.join('\n\n')}`);
  throw new Error(`${failures.length} test(s) failed`);
}
console.log(`surfaces: ${passed} passed`);
