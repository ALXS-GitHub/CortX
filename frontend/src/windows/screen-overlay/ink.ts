/**
 * The screen pen's drawing: what is drawn (strokes, shapes, text), how it
 * is painted on a 2D canvas, and what the eraser touches. Pure, in CSS
 * pixels; the canvas is scaled to the screen's pixels by its owner.
 */
import { getStroke } from 'perfect-freehand';

export type InkTool = 'pen' | 'highlighter' | 'laser' | 'line' | 'arrow' | 'rect' | 'ellipse' | 'text';

export interface Point {
  x: number;
  y: number;
  /** 0–1 (a stylus), 0.5 for a mouse. */
  p: number;
}

export interface Shape {
  id: number;
  tool: InkTool;
  color: string;
  /** Line width in CSS pixels (text: font size). */
  width: number;
  points: Point[];
  text?: string;
  /** The laser's: when its last point was drawn (ms). */
  at?: number;
}

/** The four widths, small to large, per kind. */
export const WIDTHS = [3, 5, 9, 15];
export const widthFor = (tool: InkTool, size: number) => {
  const w = WIDTHS[Math.max(0, Math.min(WIDTHS.length - 1, size))];
  if (tool === 'highlighter') return w * 3.5;
  if (tool === 'text') return 14 + w * 2.5;
  if (tool === 'laser') return Math.max(4, w);
  return w;
};

export const isFreehand = (tool: InkTool) => tool === 'pen' || tool === 'highlighter' || tool === 'laser';

/** Hold Shift: lines at 45° steps, squares and circles. */
export function constrain(tool: InkTool, from: Point, to: Point): Point {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (tool === 'rect' || tool === 'ellipse') {
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    return { ...to, x: from.x + Math.sign(dx || 1) * side, y: from.y + Math.sign(dy || 1) * side };
  }
  const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  const len = Math.hypot(dx, dy);
  return { ...to, x: from.x + Math.cos(angle) * len, y: from.y + Math.sin(angle) * len };
}

function outline(shape: Shape): number[][] {
  const pressure = shape.points.some((p) => p.p !== 0.5);
  return getStroke(
    shape.points.map((p) => [p.x, p.y, p.p]),
    {
      size: shape.width,
      thinning: shape.tool === 'pen' ? 0.55 : 0,
      smoothing: 0.6,
      streamline: shape.tool === 'highlighter' ? 0.6 : 0.45,
      simulatePressure: shape.tool === 'pen' && !pressure,
      start: { cap: true },
      end: { cap: true },
    },
  );
}

function fillOutline(ctx: CanvasRenderingContext2D, points: number[][]) {
  if (points.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i += 1) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[(i + 1) % points.length];
    ctx.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
  }
  ctx.closePath();
  ctx.fill();
}

const FONT = '600 {size}px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
export const fontFor = (size: number) => FONT.replace('{size}', String(Math.round(size)));

/** Half the angle at the tip of an arrow's head. */
const HEAD_ANGLE = (27 * Math.PI) / 180;

/**
 * An arrow from `a` that points exactly at `b`: a solid head, and a shaft
 * that stops inside it (drawn to the tip, its round end stuck out of the
 * point). A short arrow is a smaller one, shaft and all, so it still reads
 * as an arrow.
 */
export function arrowGeometry(a: { x: number; y: number }, b: { x: number; y: number }, width: number) {
  const length = Math.max(0.01, Math.hypot(b.x - a.x, b.y - a.y));
  const u = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
  const head = Math.min(length * 0.65, 10 + width * 3.2);
  const shaft = Math.min(width, head * 0.3);
  // The outline that rounds the head goes this far out of it: at the tip,
  // all of it along the arrow.
  const round = Math.min(width * 0.6, head * 0.15);
  const back = (d: number, side = 0) => ({ x: b.x - u.x * d - u.y * side, y: b.y - u.y * d + u.x * side });
  const inset = round / 2;
  const base = head - inset;
  const half = Math.max(0, (base - inset) * Math.tan(HEAD_ANGLE));
  return {
    tip: back(inset),
    left: back(base, half),
    right: back(base, -half),
    round,
    shaft,
    shaftEnd: back(head * 0.75),
  };
}

/** Paint one shape. `alpha` fades the laser. */
export function paint(ctx: CanvasRenderingContext2D, shape: Shape, alpha = 1) {
  const pts = shape.points;
  if (pts.length === 0) return;
  ctx.save();
  ctx.globalAlpha = alpha * (shape.tool === 'highlighter' ? 0.38 : 1);
  ctx.fillStyle = shape.color;
  ctx.strokeStyle = shape.color;
  ctx.lineWidth = shape.width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (shape.tool === 'laser') {
    ctx.shadowColor = shape.color;
    ctx.shadowBlur = shape.width * 2.5;
  }
  const a = pts[0];
  const b = pts[pts.length - 1];
  switch (shape.tool) {
    case 'pen':
    case 'highlighter':
    case 'laser':
      if (pts.length === 1) {
        ctx.beginPath();
        ctx.arc(a.x, a.y, shape.width / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        fillOutline(ctx, outline(shape));
      }
      break;
    case 'line':
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      break;
    case 'arrow': {
      const g = arrowGeometry(a, b, shape.width);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(g.shaftEnd.x, g.shaftEnd.y);
      ctx.lineWidth = g.shaft;
      ctx.stroke();
      // Filled and outlined: the outline rounds its corners.
      ctx.beginPath();
      ctx.moveTo(g.tip.x, g.tip.y);
      ctx.lineTo(g.left.x, g.left.y);
      ctx.lineTo(g.right.x, g.right.y);
      ctx.closePath();
      ctx.lineWidth = g.round;
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'rect':
      ctx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      break;
    case 'ellipse':
      ctx.beginPath();
      ctx.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2, 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    case 'text': {
      ctx.font = fontFor(shape.width);
      ctx.textBaseline = 'top';
      const lines = (shape.text ?? '').split('\n');
      lines.forEach((line, i) => ctx.fillText(line, a.x, a.y + i * shape.width * 1.25));
      break;
    }
  }
  ctx.restore();
}

function distanceToSegment(p: { x: number; y: number }, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Does the eraser, a disc of `radius` at `p`, touch the shape? */
export function hits(shape: Shape, p: { x: number; y: number }, radius: number, measure?: (s: Shape) => number): boolean {
  const pts = shape.points;
  const reach = radius + shape.width / 2;
  const a = pts[0];
  const b = pts[pts.length - 1];
  switch (shape.tool) {
    case 'pen':
    case 'highlighter':
    case 'laser':
      if (pts.length === 1) return Math.hypot(p.x - a.x, p.y - a.y) <= reach;
      for (let i = 1; i < pts.length; i += 1) if (distanceToSegment(p, pts[i - 1], pts[i]) <= reach) return true;
      return false;
    case 'line':
    case 'arrow':
      return distanceToSegment(p, a, b) <= reach;
    case 'rect': {
      const tl = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), p: 0.5 };
      const br = { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y), p: 0.5 };
      const tr = { x: br.x, y: tl.y, p: 0.5 };
      const bl = { x: tl.x, y: br.y, p: 0.5 };
      return [
        [tl, tr],
        [tr, br],
        [br, bl],
        [bl, tl],
      ].some(([s, e]) => distanceToSegment(p, s, e) <= reach);
    }
    case 'ellipse': {
      const cx = (a.x + b.x) / 2;
      const cy = (a.y + b.y) / 2;
      const rx = Math.max(1, Math.abs(b.x - a.x) / 2);
      const ry = Math.max(1, Math.abs(b.y - a.y) / 2);
      // Distance to the outline, close enough for an eraser.
      const k = Math.hypot((p.x - cx) / rx, (p.y - cy) / ry);
      return Math.abs(k - 1) * Math.min(rx, ry) <= reach;
    }
    case 'text': {
      const lines = (shape.text ?? '').split('\n');
      const w = measure ? measure(shape) : Math.max(...lines.map((l) => l.length)) * shape.width * 0.6;
      const h = lines.length * shape.width * 1.25;
      return p.x >= a.x - radius && p.x <= a.x + w + radius && p.y >= a.y - radius && p.y <= a.y + h + radius;
    }
  }
}

/** How visible a laser stroke still is, from 1 to 0 over `fade` ms. */
export function laserAlpha(shape: Shape, now: number, fade: number): number {
  if (shape.at === undefined) return 1;
  const age = now - shape.at;
  const hold = fade * 0.4;
  if (age <= hold) return 1;
  return Math.max(0, 1 - (age - hold) / (fade - hold));
}
