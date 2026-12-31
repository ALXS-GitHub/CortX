/** What the sets draw with: a 32 × 32 grid, scaled to the size asked. */
import type { Role } from './roles.ts';

export type Ctx = CanvasRenderingContext2D;
type Point = [x: number, y: number, radius?: number];

export const TAU = Math.PI * 2;
export const { sin, cos, abs, floor, min, max, hypot } = Math;
export const clamp = (x: number, a = 0, b = 1) => min(b, max(a, x));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x));
/** A bump from 0 to 1 and back while `t` goes from `a` to `b`. */
export const bump = (t: number, a: number, b: number) => (t > a && t < b ? sin((Math.PI * (t - a)) / (b - a)) : 0);

export function canvas(width: number, height = width): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c;
}

/** A closed shape with rounded corners. */
export function poly(points: Point[], path = new Path2D()): Path2D {
  const last = points[points.length - 1];
  path.moveTo((last[0] + points[0][0]) / 2, (last[1] + points[0][1]) / 2);
  points.forEach(([x, y, r = 0], i) => {
    const next = points[(i + 1) % points.length];
    path.arcTo(x, y, next[0], next[1], r);
  });
  path.closePath();
  return path;
}
/** The same, every corner as sharp as folded paper. */
export const fold = (...points: [number, number][]) => poly(points.map(([x, y]) => [x, y, 0.35]));
export function box(x: number, y: number, w: number, h: number, r: number): Path2D {
  const p = new Path2D();
  p.roundRect(x, y, w, h, r);
  return p;
}
export function oval(x: number, y: number, a: number, b = a, turn = 0): Path2D {
  const p = new Path2D();
  p.ellipse(x, y, a, b, turn, 0, TAU);
  return p;
}
export function join(...paths: Path2D[]): Path2D {
  const out = new Path2D();
  for (const p of paths) out.addPath(p);
  return out;
}
/** Turned about the middle of the grid. */
export function turned(path: Path2D, degrees: number): Path2D {
  const out = new Path2D();
  out.addPath(path, new DOMMatrix().translate(16, 16).rotate(degrees).translate(-16, -16));
  return out;
}

export type Ink = string | CanvasGradient;
export function line(c: Ctx, path: Path2D, width: number, ink: Ink) {
  c.lineWidth = width;
  c.strokeStyle = ink;
  c.lineJoin = c.lineCap = 'round';
  c.stroke(path);
}
export function fill(c: Ctx, path: Path2D, ink: Ink) {
  c.fillStyle = ink;
  c.fill(path);
}
export function at(c: Ctx, x: number, y: number, turn: number, scale: number, draw: () => void) {
  c.save();
  c.translate(x, y);
  c.rotate(turn);
  c.scale(scale, scale);
  draw();
  c.restore();
}
export function within(c: Ctx, path: Path2D, draw: () => void) {
  c.save();
  c.clip(path);
  draw();
  c.restore();
}
export function linear(c: Ctx, x0: number, y0: number, x1: number, y1: number, ...inks: string[]): CanvasGradient {
  const g = c.createLinearGradient(x0, y0, x1, y1);
  inks.forEach((ink, i) => g.addColorStop(i / (inks.length - 1), ink));
  return g;
}

// ---- The shapes most sets share

/** The classic arrow with its tail, a kite without one, a plain triangle. */
export const CLASSIC: Point[] = [
  [3, 2, 0.9],
  [3, 22.6, 1.3],
  [7.9, 18.3, 0.5],
  [11.1, 25.6, 1.3],
  [15, 24, 1.3],
  [11.8, 16.9, 0.5],
  [18.2, 16.5, 1.3],
];
export const KITE: Point[] = [
  [3, 2.5, 1.5],
  [9.4, 24.2, 1.9],
  [13.3, 14.6, 1.6],
  [23.4, 10.2, 1.9],
];
export const TRIANGLE: Point[] = [
  [3, 2, 1],
  [3, 22.4, 1.7],
  [8.8, 16.8, 1.2],
  [17.2, 16.4, 1.7],
];
export const HAND: Point[] = [
  [10.7, 3, 2],
  [15.1, 3, 2],
  [15.1, 11.4, 0.3],
  [17, 10.5, 1.3],
  [18.9, 11.6, 0.9],
  [20.5, 11.3, 1.1],
  [22, 13, 0.6],
  [23.4, 13.1, 1.1],
  [24.8, 15, 1.5],
  [24.8, 21.6, 3.6],
  [21.6, 27.6, 1.8],
  [13.2, 27.6, 1.8],
  [10.6, 24, 1.2],
  [5.8, 18, 1.6],
  [7.7, 15.5, 1.6],
  [10.7, 18, 0.3],
];
export const knuckles = (c: Ctx, ink: Ink, width = 0.8) => line(c, new Path2D('M15.1 11.5V16M18.7 12.5V16.4M21.9 14V17'), width, ink);

function shapes() {
  const vertical = poly([
    [16, 3, 0.9],
    [22, 10, 0.9],
    [17.7, 10, 0.3],
    [17.7, 22, 0.3],
    [22, 22, 0.9],
    [16, 29, 0.9],
    [10, 22, 0.9],
    [14.3, 22, 0.3],
    [14.3, 10, 0.3],
    [10, 10, 0.9],
  ]);
  const arm: Point[] = [
    [14.2, 8.6, 0.3],
    [11, 8.6, 0.8],
    [16, 2.8, 0.8],
    [21, 8.6, 0.8],
    [17.8, 8.6, 0.3],
    [17.8, 14.2, 0.4],
  ];
  const four = [0, 1, 2, 3].flatMap((quarter) =>
    arm.map(([px, py, r]): Point => {
      let [x, y] = [px - 16, py - 16];
      for (let n = 0; n < quarter; n++) [x, y] = [-y, x];
      return [x + 16, y + 16, r];
    }),
  );
  const forbidden = new Path2D();
  forbidden.arc(16, 16, 10.5, 0, TAU);
  forbidden.closePath();
  forbidden.moveTo(22.8, 16);
  forbidden.arc(16, 16, 6.8, TAU, 0, true);
  forbidden.closePath();
  forbidden.addPath(turned(box(8, 14.3, 16, 3.4, 0), 45));
  const pen = new Path2D();
  pen.addPath(
    poly([
      [0, 0, 0.5],
      [6.5, -3.1, 0.8],
      [28, -3.1, 1.6],
      [28, 3.1, 1.6],
      [6.5, 3.1, 0.8],
    ]),
    new DOMMatrix().translate(4, 28).rotate(-45),
  );
  return {
    Crosshair: join(box(14.9, 4, 2.2, 24, 1), box(4, 14.9, 24, 2.2, 1)),
    IBeam: poly([
      [11.8, 4.8, 0.9],
      [16, 5.5, 1],
      [20.2, 4.8, 0.9],
      [20.2, 6.8, 0.8],
      [17.1, 7.5, 1.4],
      [17.1, 24.5, 1.4],
      [20.2, 25.2, 0.8],
      [20.2, 27.2, 0.9],
      [16, 26.5, 1],
      [11.8, 27.2, 0.9],
      [11.8, 25.2, 0.8],
      [14.9, 24.5, 1.4],
      [14.9, 7.5, 1.4],
      [11.8, 6.8, 0.8],
    ]),
    NWPen: pen,
    No: forbidden,
    SizeNS: vertical,
    SizeWE: turned(vertical, 90),
    SizeNWSE: turned(vertical, -45),
    SizeNESW: turned(vertical, 45),
    SizeAll: poly(four),
    UpArrow: poly([
      [16, 2.6, 1],
      [24, 12, 1.2],
      [18.4, 12, 0.4],
      [18.4, 28, 1.4],
      [13.6, 28, 1.4],
      [13.6, 12, 0.4],
      [8, 12, 1.2],
    ]),
  } satisfies Partial<Record<Role, Path2D>>;
}

let known: Partial<Record<Role, Path2D>> | undefined;
/** The pointers that are one plain shape in every set. Built on first use: tests have no canvas. */
export function shapeOf(role: Role): Path2D | undefined {
  known ??= shapes();
  return known[role];
}
