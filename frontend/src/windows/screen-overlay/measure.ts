/**
 * The screen ruler and the colour picker read the frozen screen: a pixel's
 * colour, and how far the same colour goes from a point (the edges the
 * ruler snaps to). Pure, in the screen's pixels.
 */
import type { ScreenFrame } from '@/lib/screenTools';

export interface Rgb8 {
  r: number;
  g: number;
  b: number;
}

export function pixelAt(frame: ScreenFrame, x: number, y: number): Rgb8 {
  const cx = Math.max(0, Math.min(frame.width - 1, Math.round(x)));
  const cy = Math.max(0, Math.min(frame.height - 1, Math.round(y)));
  const i = (cy * frame.width + cx) * 4;
  return { r: frame.data[i], g: frame.data[i + 1], b: frame.data[i + 2] };
}

const differs = (a: Rgb8, b: Rgb8, tolerance: number) =>
  Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b)) > tolerance;

/**
 * From `(x, y)`, how many pixels the colour there goes on each side before
 * one differs by more than `tolerance`: the left, right, top and bottom
 * edges (inclusive pixel coordinates of the last matching pixel).
 */
export function spanAt(frame: ScreenFrame, x: number, y: number, tolerance: number) {
  const px = Math.max(0, Math.min(frame.width - 1, Math.round(x)));
  const py = Math.max(0, Math.min(frame.height - 1, Math.round(y)));
  const base = pixelAt(frame, px, py);
  let left = px;
  while (left > 0 && !differs(pixelAt(frame, left - 1, py), base, tolerance)) left -= 1;
  let right = px;
  while (right < frame.width - 1 && !differs(pixelAt(frame, right + 1, py), base, tolerance)) right += 1;
  let top = py;
  while (top > 0 && !differs(pixelAt(frame, px, top - 1), base, tolerance)) top -= 1;
  let bottom = py;
  while (bottom < frame.height - 1 && !differs(pixelAt(frame, px, bottom + 1), base, tolerance)) bottom += 1;
  return { left, right, top, bottom, x: px, y: py };
}

/** "123 × 45" (the sizes in pixels, inclusive). */
export const sizeLabel = (w: number, h: number) => `${Math.round(w)} × ${Math.round(h)}`;

export const toHex = ({ r, g, b }: Rgb8) =>
  `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
