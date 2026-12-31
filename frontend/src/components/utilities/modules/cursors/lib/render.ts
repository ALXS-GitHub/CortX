/** From a set, or a pointer file, to pictures and to Windows' files. */
import { largestPicture, readPointer, writeAni, writeCur, type Picture } from './files.ts';
import { at, canvas, fill, join, line, oval, poly, shapeOf, type Ctx } from './paint.ts';
import type { Role } from './roles.ts';
import type { CursorSet, Variant } from './sets.ts';

/** How long the moving ones last: frames, then sixtieths of a second for each. */
const LOOPS: Partial<Record<Role, [frames: number, pace: number]>> = {
  Arrow: [30, 4],
  Help: [30, 4],
  Pin: [30, 4],
  Person: [30, 4],
  Hand: [24, 4],
  AppStarting: [24, 4],
  Wait: [24, 4],
};
const ON_ARROW: Role[] = ['Arrow', 'Help', 'AppStarting', 'Pin', 'Person'];

/** A pointer whatever it comes from: what is needed to draw it at any size. */
export interface Source {
  /** Sixtieths of a second for each frame. */
  rates: number[];
  /** Where it points, over a side of 1. */
  hot: [number, number];
  /** Draw the frame over `side` pixels from the corner. */
  draw(c: Ctx, frame: number, side: number): void;
}

function hotOf(set: CursorSet, role: Role): [number, number] {
  if (role === 'Hand') return set.handHot ?? [12.8, 3.2];
  if (role === 'NWPen') return [4, 28];
  if (role === 'UpArrow') return [16, 3];
  return ON_ARROW.includes(role) ? (set.arrowHot ?? [3, 2.6]) : [16, 16];
}

const QUESTION = ['.www.', 'w...w', '...w.', '..w..', '.....', '..w..'];

function drawRole(c: Ctx, set: CursorSet, v: Variant, role: Role, t: number) {
  if (role === 'Arrow') return set.arrow(c, t, v);
  if (role === 'Hand') return set.hand(c, t, v);
  if (role === 'Wait') return set.busy(c, t, v);
  const shape = shapeOf(role);
  if (shape) return set.paint(c, shape, v, 0.5);
  // The arrow, a little smaller, with a sign at its foot.
  const [x, y] = hotOf(set, 'Arrow');
  at(c, x, y, 0, set.pixel ? 1 : 0.84, () => {
    c.translate(-x, -y);
    set.arrow(c, t, v);
  });
  if (role === 'AppStarting') return at(c, 16.6, 16.6, 0, 0.48, () => set.busy(c, t, v));
  if (role === 'Pin') {
    set.paint(
      c,
      poly([
        [23.5, 31, 0.6],
        [18, 23.5, 1],
        [18.2, 16.6, 4.4],
        [28.8, 16.6, 4.4],
        [29, 23.5, 1],
      ]),
      v,
    );
    return fill(c, oval(23.5, 20.9, 2), set.ink(v));
  }
  if (role === 'Person')
    return set.paint(
      c,
      join(
        oval(23.5, 19, 3.2),
        poly([
          [18, 24, 2.8],
          [29, 24, 2.8],
          [29.4, 30.4, 1],
          [17.6, 30.4, 1],
        ]),
      ),
      v,
    );
  if (set.pixel) {
    c.fillStyle = '#1a1530';
    c.fillRect(18, 16, 14, 16);
    c.fillStyle = set.ink(v);
    QUESTION.forEach((row, n) => [...row].forEach((bit, i) => bit === 'w' && c.fillRect(20 + i * 2, 18 + n * 2, 2, 2)));
    return;
  }
  set.paint(c, oval(23.4, 23.4, 6), v);
  line(c, new Path2D('M21.4 22Q21.5 20 23.5 20Q25.6 20 25.5 21.9Q25.4 23.2 23.5 23.9V24.6'), 1.5, set.ink(v));
  fill(c, oval(23.5, 26.9, 0.95), set.ink(v));
}

export function setSource(set: CursorSet, v: Variant, role: Role): Source {
  const [frames, pace] = LOOPS[role] ?? [1, 60];
  const [x, y] = hotOf(set, role);
  return {
    rates: Array.from({ length: frames }, () => pace),
    hot: [x / 32, y / 32],
    draw(c, frame, side) {
      const k = side / 32;
      if (set.pixel) {
        c.save();
        c.scale(k, k);
        drawRole(c, set, v, role, frame / frames);
        c.restore();
        return;
      }
      // Its shadow goes with it, so that it shows on anything.
      const layer = canvas(Math.max(1, Math.ceil(side)));
      const l = layer.getContext('2d')!;
      l.scale(k, k);
      drawRole(l, set, v, role, frame / frames);
      c.save();
      c.shadowColor = 'rgba(10,12,25,.34)';
      c.shadowBlur = k * 2;
      c.shadowOffsetY = k * 0.8;
      c.drawImage(layer, 0, 0);
      c.restore();
    },
  };
}

/** A user's `.cur` or `.ani`. Rejects when it cannot be read. */
export async function fileSource(bytes: Uint8Array): Promise<Source> {
  const { frames, rates } = readPointer(bytes);
  // The same frame comes back many times: decoded once.
  const decoded = new Map<Uint8Array, Promise<ImageBitmap>>();
  let hot: [number, number] = [0, 0];
  const pictures = await Promise.all(
    frames.map((frame) => {
      let picture = decoded.get(frame);
      if (!picture) {
        const { ico, side, hot: spot } = largestPicture(frame);
        if (decoded.size === 0) hot = [spot[0] / side, spot[1] / side];
        picture = createImageBitmap(new Blob([ico as BlobPart], { type: 'image/x-icon' }));
        decoded.set(frame, picture);
      }
      return picture;
    }),
  );
  return {
    rates,
    hot,
    draw(c, frame, side) {
      const picture = pictures[frame];
      c.save();
      // Enlarged pixel art stays pixel art.
      c.imageSmoothingEnabled = !(picture.width <= 48 && side >= picture.width * 2);
      c.imageSmoothingQuality = 'high';
      c.drawImage(picture, 0, 0, side, side);
      c.restore();
    },
  };
}

/** Which frame shows `ms` after the start. */
export function frameAt({ rates }: Source, ms: number): number {
  if (rates.length < 2) return 0;
  const total = rates.reduce((a, b) => a + b, 0);
  let left = ((ms * 60) / 1000) % total;
  for (let i = 0; i < rates.length; i++) {
    left -= rates[i];
    if (left < 0) return i;
  }
  return 0;
}

/** Windows shows every pointer at one size, times the screen's scale: a picture for each usual scale. */
function sides(base: number): number[] {
  return [1, 1.25, 1.5, 2].map((f) => Math.round(base * f)).filter((s, i, all) => s <= 256 && (i % 2 === 0 || base < 64) && all.indexOf(s) === i);
}

/**
 * The file for Windows. `base` is the size Windows shows all the pointers at;
 * one wanted smaller (`size`) is drawn smaller in its square.
 */
export function pointerFile(source: Source, size: number, base: number): { bytes: Uint8Array; extension: 'cur' | 'ani' } {
  const share = Math.min(1, size / base);
  const boards = sides(base).map((side) => ({ side, c: canvas(side).getContext('2d', { willReadFrequently: true })! }));
  const frames = source.rates.map((_, frame) =>
    writeCur(
      boards.map(({ side, c }): Picture => {
        const own = side * share;
        c.clearRect(0, 0, side, side);
        source.draw(c, frame, own);
        return { side, rgba: c.getImageData(0, 0, side, side).data, hot: [source.hot[0] * own, source.hot[1] * own] };
      }),
    ),
  );
  return frames.length > 1 ? { bytes: writeAni(frames, source.rates), extension: 'ani' } : { bytes: frames[0], extension: 'cur' };
}
