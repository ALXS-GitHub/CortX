/**
 * Tests for the ruler's edges (`measure.ts`) and the pen's arrows (`ink.ts`).
 *
 *     node src/windows/screen-overlay/measure.test.ts
 */
import { arrowGeometry } from './ink.ts';
import { spanAt, type Pixels } from './measure.ts';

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

const equal = (actual: unknown, expected: unknown) => {
  const [a, e] = [JSON.stringify(actual), JSON.stringify(expected)];
  if (a !== e) throw new Error(`expected ${e}, got ${a}`);
};
const ok = (value: boolean, what: string) => {
  if (!value) throw new Error(what);
};

/** A white 20×12 screen with a dark box from (5,3) to (14,8). */
function screen(): Pixels {
  const [width, height] = [20, 12];
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let y = 3; y <= 8; y += 1) for (let x = 5; x <= 14; x += 1) data.set([20, 20, 20], (y * width + x) * 4);
  return { width, height, data };
}

function part(s: Pixels, x: number, y: number, width: number, height: number): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let j = 0; j < height; j += 1)
    for (let i = 0; i < width; i += 1) data.set(s.data.subarray(((y + j) * s.width + x + i) * 4, ((y + j) * s.width + x + i) * 4 + 4), (j * width + i) * 4);
  return { x, y, width, height, data };
}

test('the ruler measures the same on a frame and on live patches', () => {
  const s = screen();
  const expected = { left: 5, right: 14, top: 3, bottom: 8, x: 9, y: 6 };
  equal(spanAt(s, s, 9, 6, 10), expected);
  equal(spanAt(part(s, 0, 6, 20, 1), part(s, 9, 0, 1, 12), 9, 6, 10), expected);
});

test('nothing of an arrow goes past its point, and the shaft stops in the head', () => {
  for (const width of [2, 4, 8, 14]) {
    for (const length of [6, 20, 60, 400]) {
      const what = `width ${width}, length ${length}`;
      const g = arrowGeometry({ x: 0, y: 0 }, { x: length, y: 0 }, width);
      ok(Math.abs(g.tip.x + g.round / 2 - length) < 1e-9, `${what}: the point`);
      // The corners of the shaft's round end, inside the head's outline.
      const end = g.shaftEnd.x + g.shaft / 2;
      const half = (Math.abs(g.left.y) * (g.tip.x - end)) / (g.tip.x - g.left.x);
      ok(end < g.tip.x && half > 0, `${what}: the shaft's end`);
      ok(g.shaftEnd.x > g.left.x && g.left.x > 0, `${what}: the shaft reaches the head`);
      ok(g.shaft / 2 < Math.abs(g.left.y), `${what}: the head is wider`);
    }
  }
});

console.log(`measure: ${passed} passed, ${failures.length} failed`);
if (failures.length) {
  for (const f of failures) console.log(`  x ${f}`);
  throw new Error(`${failures.length} test(s) failed`);
}
