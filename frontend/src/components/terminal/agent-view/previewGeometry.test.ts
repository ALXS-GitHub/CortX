/**
 * Tests for the Preview tab's geometry (`previewGeometry.ts`).
 *
 *     node src/components/terminal/agent-view/previewGeometry.test.ts
 */
import { previewGeometry } from './previewGeometry.ts';

const failures: string[] = [];
let passed = 0;

function test(name: string, body: () => void) {
  try {
    body();
    passed++;
  } catch (e) {
    failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

function near(actual: number, expected: number, what: string) {
  if (Math.abs(actual - expected) > 1e-6) throw new Error(`${what}: expected ${expected}, got ${actual}`);
}

test('at 100 %, unzoomed: the page is laid out at the pane width', () => {
  const g = previewGeometry({ width: 600, height: 800, zoom: 1, inherit: 1 }, null, 1);
  near(g.width, 600, 'width');
  near(g.height, 800, 'height');
  near(g.scale, 1, 'scale');
  near(g.pageWidth, 600, 'page width');
  near(g.shown, 1, 'shown');
});

test('a view zoomed 125 % that Chromium passes into the frame is undone', () => {
  // The box is 480 CSS px (600 window px); the page would get 480 px.
  const g = previewGeometry({ width: 480, height: 640, zoom: 1.25, inherit: 1 }, null, 1);
  near(g.pageWidth, 600, 'page width');
  near(g.width * g.scale, 480, 'fills the box');
  near(g.height * g.scale, 640, 'fills the height');
});

test('an engine that does not pass the zoom on needs no correction', () => {
  const g = previewGeometry({ width: 480, height: 640, zoom: 1.25, inherit: 1.25 }, null, 1);
  near(g.scale, 1, 'scale');
  near(g.pageWidth, 600, 'page width');
});

test('zooming out lays the page out wider, still filling the pane', () => {
  const g = previewGeometry({ width: 600, height: 800, zoom: 1, inherit: 1 }, null, 0.5);
  near(g.pageWidth, 1200, 'page width');
  near(g.width * g.scale, 600, 'fills the box');
  near(g.shown, 0.5, 'shown');
});

test('a desktop width is scaled down to the pane, centred when narrower', () => {
  const g = previewGeometry({ width: 640, height: 800, zoom: 1, inherit: 1 }, 1280, 1);
  near(g.pageWidth, 1280, 'page width');
  near(g.scale, 0.5, 'scale');
  near(g.left, 0, 'left');
  near(g.height * g.scale, 800, 'fills the height');
});

test('a phone width in a wide pane stays at 100 % and centres', () => {
  const g = previewGeometry({ width: 800, height: 800, zoom: 1, inherit: 1 }, 390, 1);
  near(g.scale, 1, 'scale');
  near(g.left, 205, 'left');
});

test('zooming a device width past the pane overflows (the box scrolls)', () => {
  const g = previewGeometry({ width: 640, height: 800, zoom: 1, inherit: 1 }, 1280, 2);
  near(g.scale, 1, 'scale');
  near(g.left, 0, 'left');
  near(g.shown, 1, 'shown');
});

if (failures.length) {
  console.error(failures.join('\n'));
  throw new Error(`previewGeometry: ${failures.length} test(s) failed`);
}
console.log(`previewGeometry: ${passed} passed`);
