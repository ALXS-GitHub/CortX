/**
 * Tests for the pointer files and the roles, on plain Node (no Node types in
 * the app's sources, so no `node:test`: a failure throws).
 *
 *     node src/components/utilities/modules/cursors/lib/files.test.ts
 */
import { largestPicture, readPointer, writeAni, writeCur, type Picture } from './files.ts';
import { guessRole, readInf } from './roles.ts';

const failures: string[] = [];
function test(name: string, body: () => void) {
  try {
    body();
  } catch (error) {
    failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
const assert = {
  ok(value: unknown, note = 'not true') {
    if (!value) throw new Error(note);
  },
  equal(actual: unknown, expected: unknown, note = '') {
    const [a, b] = [actual, expected].map((v) => JSON.stringify(v) ?? 'undefined');
    if (a !== b) throw new Error(`${note} got ${a}, expected ${b}`);
  },
  throws(body: () => unknown) {
    let threw = false;
    try {
      body();
    } catch {
      threw = true;
    }
    if (!threw) throw new Error('it did not throw');
  },
};
const alike = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

const square = (side: number, value: number, hot: [number, number] = [1, 2]): Picture => ({
  side,
  hot,
  rgba: new Uint8ClampedArray(side * side * 4).map((_, i) => (i < side * 4 ? 0 : value)),
});

test('a .cur holds every size, the hot spot and a mask', () => {
  const cur = writeCur([square(32, 200), square(48, 200, [5, 6])]);
  const d = new DataView(cur.buffer);
  assert.equal(d.getUint16(2, true), 2);
  assert.equal([cur[6], cur[22]], [32, 48]);
  assert.equal([d.getUint16(26, true), d.getUint16(28, true)], [5, 6]);
  assert.equal(cur.length, 6 + 32 + (40 + 32 * 32 * 4 + 4 * 32) + (40 + 48 * 48 * 4 + 8 * 48));
  // The see-through top row is the last one of the mask.
  const mask = 38 + 40 + 32 * 32 * 4;
  assert.equal([...cur.subarray(mask + 31 * 4, mask + 32 * 4)], [255, 255, 255, 255]);
  assert.equal(cur[mask], 0);
  const { ico, side, hot } = largestPicture(cur);
  assert.equal([side, hot, ico[2], ico[6]], [48, [5, 6], 1, 48]);
});

test('256 pixels are written as 0', () => {
  const cur = writeCur([square(256, 9)]);
  assert.equal(cur[6], 0);
  assert.equal(largestPicture(cur).side, 256);
});

test('an .ani reads back as it was, repeated frames written once', () => {
  const [a, b] = [writeCur([square(32, 10)]), writeCur([square(32, 20)])];
  const ani = writeAni([a, b, a, a], [4, 4, 4, 4]);
  assert.ok(ani.length < a.length * 2 + 200);
  const back = readPointer(ani);
  assert.equal(back.rates, [4, 4, 4, 4]);
  assert.equal(back.frames.map((f) => (alike(f, a) ? 'a' : 'b')).join(''), 'abaa');
  assert.equal(readPointer(writeAni([a, b], [3, 30])).rates, [3, 30]);
});

test('a .cur is one frame; anything else is refused', () => {
  assert.equal(readPointer(writeCur([square(32, 1)])).frames.length, 1);
  assert.throws(() => readPointer(new Uint8Array(40)));
  assert.throws(() => readPointer(new TextEncoder().encode('RIFF....WAVEfmt and the rest')));
});

test('roles are found in the names packs use', () => {
  const names: Record<string, string> = {
    'Arrow.ani': 'Arrow',
    'Normal Select.cur': 'Arrow',
    'aero_link.cur': 'Hand',
    'Link Select.ani': 'Hand',
    'Text Select.cur': 'IBeam',
    'beam.cur': 'IBeam',
    'aero_working.ani': 'AppStarting',
    'Working in Background.ani': 'AppStarting',
    'aero_busy.ani': 'Wait',
    'Unavailable.cur': 'No',
    'aero_unavail.cur': 'No',
    'aero_ns.cur': 'SizeNS',
    'Vertical Resize.cur': 'SizeNS',
    'horz.cur': 'SizeWE',
    'aero_ew.cur': 'SizeWE',
    'Diagonal Resize 1.cur': 'SizeNWSE',
    'dgn2.cur': 'SizeNESW',
    'aero_move.cur': 'SizeAll',
    'Precision Select.cur': 'Crosshair',
    'Handwriting.cur': 'NWPen',
    'Alternate Select.cur': 'UpArrow',
    'aero_pin.cur': 'Pin',
    'Location Select.cur': 'Pin',
    'Person Select.cur': 'Person',
    'Help Select.cur': 'Help',
  };
  for (const [file, role] of Object.entries(names)) assert.equal(guessRole(file), role, file);
  assert.equal(guessRole('readme.cur'), null);
});

test('an install.inf says which file is which', () => {
  const inf = '[Strings]\r\nCUR_DIR = "Cursors\\Mine"\r\npointer = "a1.cur"\r\nwork="b.ani"\r\ndgn1 = c.cur\r\nlink = "sub\\d.cur"\r\n';
  assert.equal(readInf(inf), { Arrow: 'a1.cur', AppStarting: 'b.ani', SizeNWSE: 'c.cur', Hand: 'd.cur' });
});

if (failures.length > 0) throw new Error(`${failures.length} failed\n${failures.join('\n')}`);
console.log('cursor files: ok');
