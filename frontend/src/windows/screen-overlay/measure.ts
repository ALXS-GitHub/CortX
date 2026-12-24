/**
 * The screen ruler and the colour picker read the screen (a frozen image of
 * it, or patches of the live one): a pixel's colour, and how far the same
 * colour goes from a point (the edges the ruler snaps to). Pure, in the
 * screen's pixels.
 */
import type { ScreenFrame } from '@/lib/screenTools';

/** A whole frame, or a part of the screen that starts at `x`, `y`. */
export type Pixels = ScreenFrame & { x?: number; y?: number };

export interface Rgb8 {
  r: number;
  g: number;
  b: number;
}

/** The pixel at a point of the screen (the nearest one it has). */
export function pixelAt(frame: Pixels, x: number, y: number): Rgb8 {
  const cx = Math.max(0, Math.min(frame.width - 1, Math.round(x) - (frame.x ?? 0)));
  const cy = Math.max(0, Math.min(frame.height - 1, Math.round(y) - (frame.y ?? 0)));
  const i = (cy * frame.width + cx) * 4;
  return { r: frame.data[i], g: frame.data[i + 1], b: frame.data[i + 2] };
}

const differs = (a: Rgb8, b: Rgb8, tolerance: number) =>
  Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b)) > tolerance;

/**
 * From `(x, y)`, how many pixels the colour there goes on each side before
 * one differs by more than `tolerance`: the left, right, top and bottom
 * edges (inclusive pixel coordinates of the last matching pixel). `row`
 * holds the line through the point and `col` the column: the same frame
 * twice when frozen, two thin patches when live.
 */
export function spanAt(row: Pixels, col: Pixels, x: number, y: number, tolerance: number) {
  const x0 = row.x ?? 0;
  const y0 = col.y ?? 0;
  const px = Math.max(x0, Math.min(x0 + row.width - 1, Math.round(x)));
  const py = Math.max(y0, Math.min(y0 + col.height - 1, Math.round(y)));
  const base = pixelAt(row, px, py);
  let left = px;
  while (left > x0 && !differs(pixelAt(row, left - 1, py), base, tolerance)) left -= 1;
  let right = px;
  while (right < x0 + row.width - 1 && !differs(pixelAt(row, right + 1, py), base, tolerance)) right += 1;
  let top = py;
  while (top > y0 && !differs(pixelAt(col, px, top - 1), base, tolerance)) top -= 1;
  let bottom = py;
  while (bottom < y0 + col.height - 1 && !differs(pixelAt(col, px, bottom + 1), base, tolerance)) bottom += 1;
  return { left, right, top, bottom, x: px, y: py };
}

/** "123 × 45" (the sizes in pixels, inclusive). */
export const sizeLabel = (w: number, h: number) => `${Math.round(w)} × ${Math.round(h)}`;

export const toHex = ({ r, g, b }: Rgb8) =>
  `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
