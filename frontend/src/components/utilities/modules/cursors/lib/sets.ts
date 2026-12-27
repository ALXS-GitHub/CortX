/**
 * The twelve sets, drawn by code: any size stays sharp, any mix is possible,
 * and nothing but these lines ships in the app. Each has variants: its own
 * colours, a light one and a dark one, where they make sense.
 */
import {
  CLASSIC,
  HAND,
  KITE,
  TAU,
  TRIANGLE,
  abs,
  at,
  box,
  bump,
  canvas,
  clamp,
  cos,
  fill,
  floor,
  fold,
  hypot,
  join,
  knuckles,
  line,
  linear,
  max,
  mix,
  oval,
  poly,
  sin,
  smooth,
  within,
  type Ctx,
} from './paint.ts';

export type Variant = 'color' | 'light' | 'dark';
export type Family = 'plain' | 'effects' | 'fun';

export interface CursorSet {
  id: string;
  family: Family;
  variants: Variant[];
  /** Drawn on a grid of 16: never smoothed, no shadow. */
  pixel?: boolean;
  /** Where the arrow and the hand point, when not at the usual place. */
  arrowHot?: [number, number];
  handHot?: [number, number];
  /** What is written on a painted disc (the question mark). */
  ink(v: Variant): string;
  /** Any plain shape, in the set's manner. `t` goes from 0 to 1 over the loop. */
  paint(c: Ctx, path: Path2D, v: Variant, t?: number): void;
  arrow(c: Ctx, t: number, v: Variant): void;
  hand(c: Ctx, t: number, v: Variant): void;
  busy(c: Ctx, t: number, v: Variant): void;
}

/** The colours of a variant; a set without that one falls back to its first. */
const pick = <T>(palettes: Partial<Record<Variant, T>>, v: Variant): T => palettes[v] ?? (Object.values(palettes)[0] as T);

// ---------------------------------------------------------------- plain

const ZINC = {
  dark: { body: '#24272b', edge: '#ffffff', line: '#7a8087' },
  light: { body: '#ffffff', edge: '#24272b', line: '#a3a8ad' },
};
const YELLOW = '#ffcf1f';
const zinc: CursorSet = {
  id: 'zinc',
  family: 'plain',
  variants: ['dark', 'light'],
  ink: (v) => pick(ZINC, v).edge,
  paint(c, p, v) {
    const k = pick(ZINC, v);
    line(c, p, 3, k.edge);
    fill(c, p, k.body);
  },
  arrow(c, t, v) {
    const p = poly(KITE);
    const o = 1.6 + 1.5 * smooth(bump(t, 0.1, 0.9));
    at(c, o, o, 0, 1, () => {
      line(c, p, 3, pick(ZINC, v).edge);
      fill(c, p, YELLOW);
    });
    this.paint(c, p, v);
  },
  hand(c, t, v) {
    const p = poly(HAND);
    const o = 0.8 + 1.3 * smooth(bump(t, 0.1, 0.9));
    at(c, o, o, 0, 1, () => {
      line(c, p, 3, pick(ZINC, v).edge);
      fill(c, p, YELLOW);
    });
    this.paint(c, p, v);
    knuckles(c, pick(ZINC, v).line);
  },
  busy(c, t, v) {
    const k = pick(ZINC, v);
    line(c, oval(16, 16, 9), 7, k.edge);
    line(c, oval(16, 16, 9), 4, k.body);
    const [a, l] = [t * TAU * 2, 0.5 + 1.9 * smooth(bump(t, 0, 1))];
    const p = new Path2D();
    p.arc(16, 16, 9, a - l / 2, a + l / 2);
    line(c, p, 4, YELLOW);
  },
};

const INK = {
  dark: { body: '#0c0d16', edge: '#ffffff', shine: 'rgba(255,255,255,.85)', line: '#5a5d75' },
  light: { body: '#ffffff', edge: '#14151f', shine: 'rgba(120,130,165,.65)', line: '#b3b7c9' },
};
const encre: CursorSet = {
  id: 'ink',
  family: 'plain',
  variants: ['dark', 'light'],
  ink: (v) => pick(INK, v).edge,
  paint(c, p, v) {
    line(c, p, 2.6, pick(INK, v).edge);
    fill(c, p, pick(INK, v).body);
  },
  arrow(c, t, v) {
    const k = pick(INK, v);
    const points = TRIANGLE.map((p) => [...p] as typeof p);
    const grown = smooth(t / 0.45);
    const y = 22 + 3 * grown;
    const fall = clamp((t - 0.45) / 0.45);
    if (t < 0.45) points[1][1] += 2.2 * grown;
    const body = poly(points);
    this.paint(c, body, v);
    if (fall < 1) {
      const drop = t < 0.45 ? oval(4.4, y - 1, 1.5 * grown) : oval(4.4, 24 + 7 * fall * fall, 1.7 * (1 - fall * fall));
      line(c, drop, 2, k.edge);
      fill(c, drop, k.body);
      fill(c, body, k.body);
    }
    line(c, new Path2D('M5.6 8.5V14'), 1.3, k.shine);
    fill(c, oval(5.6, 16.6, 0.65), k.shine);
  },
  hand(c, t, v) {
    const k = pick(INK, v);
    this.paint(c, poly(HAND), v);
    knuckles(c, k.line);
    line(c, new Path2D('M12.5 5.4V9'), 1.2, k.shine);
    const d = clamp(t * 1.3);
    if (d > 0 && d < 1) {
      const drop = oval(20, 27 + 4 * d * d, 1.4 * sin(Math.PI * d));
      line(c, drop, 1.5, k.edge);
      fill(c, drop, k.body);
    }
  },
  busy(c, t, v) {
    const k = pick(INK, v);
    const a = t * TAU;
    const blob = new Path2D();
    for (let i = 0; i <= 72; i++) {
      const h = (i / 72) * TAU;
      const r = 8 + 1.5 * sin(3 * h + a) + 1.1 * sin(2 * h - a * 2);
      blob.lineTo(16 + r * cos(h), 16 + r * sin(h));
    }
    blob.closePath();
    const moon = oval(16 + 12.2 * cos(a), 16 + 12.2 * sin(a), 1.9);
    line(c, join(blob, moon), 2.6, k.edge);
    fill(c, blob, k.body);
    fill(c, moon, k.body);
    line(c, new Path2D('M11.5 13.2Q12.6 10.8 15 10.4'), 1.4, k.shine);
  },
};

const GLASS = {
  light: {
    edge: 'rgba(22,44,74,.88)',
    body: ['rgba(255,255,255,.88)', 'rgba(196,226,255,.52)', 'rgba(140,190,245,.72)'],
    rim: 'rgba(255,255,255,.95)',
    shine: 'rgba(255,255,255,.85)',
    line: 'rgba(22,44,74,.55)',
    ink: '#112233',
  },
  dark: {
    edge: 'rgba(214,226,255,.85)',
    body: ['rgba(92,104,136,.92)', 'rgba(38,44,64,.80)', 'rgba(16,19,32,.92)'],
    rim: 'rgba(150,170,220,.55)',
    shine: 'rgba(200,215,255,.55)',
    line: 'rgba(200,215,255,.5)',
    ink: '#e8eeff',
  },
};
const verre: CursorSet = {
  id: 'glass',
  family: 'plain',
  variants: ['light', 'dark'],
  ink: (v) => pick(GLASS, v).ink,
  paint(c, p, v, t = 0.5) {
    const k = pick(GLASS, v);
    line(c, p, 2.6, k.edge);
    c.save();
    c.globalCompositeOperation = 'destination-out';
    fill(c, p, '#000');
    c.restore();
    fill(c, p, linear(c, 4, 3, 22, 26, ...k.body));
    within(c, p, () => {
      line(c, p, 1.7, k.rim);
      const x = mix(-14, 46, smooth((t - 0.25) / 0.5));
      fill(c, new Path2D(`M${x} 0H${x + 4}L${x - 14} 32H${x - 18}Z`), k.shine);
    });
  },
  arrow(c, t, v) {
    this.paint(c, poly(CLASSIC), v, t);
  },
  hand(c, t, v) {
    this.paint(c, poly(HAND), v, t);
    knuckles(c, pick(GLASS, v).line);
  },
  busy(c, t, v) {
    const a = t * TAU;
    this.paint(c, oval(16, 16, 10.5), v, 0);
    within(c, oval(16, 16, 9.4), () => {
      for (const [ink, late] of [
        ['rgba(70,140,235,.55)', 0],
        ['rgba(35,105,220,.85)', 1.4],
      ] as const) {
        const w = new Path2D('M0 32');
        for (let x = 0; x <= 32; x++) w.lineTo(x, 16.5 + late + 1.7 * sin(x * 0.42 + a + late * 2) + (x - 16) * 0.13 * sin(a));
        w.lineTo(32, 32);
        w.closePath();
        fill(c, w, ink);
      }
    });
    line(c, new Path2D('M9.4 12.4Q11 8.6 14.6 7.9'), 1.7, '#fff');
  },
};

const HOLO = {
  dark: { edge: '#0a0910', body: '#14121d', ink: '#ffffff', star: '#ffffff', foil: 0.42 },
  light: { edge: '#3a3650', body: '#fbfaff', ink: '#14121d', star: '#ffffff', foil: 0.55 },
};
const rainbow = (c: Ctx, t: number, x = 16, y = 16) => {
  const g = c.createConicGradient(t * TAU, x, y);
  ['#5ce1ff', '#a88bff', '#ff7ccb', '#ffd36e', '#7dffb0', '#5ce1ff'].forEach((ink, i) => g.addColorStop(i / 5, ink));
  return g;
};
const holo: CursorSet = {
  id: 'holo',
  family: 'plain',
  variants: ['dark', 'light'],
  ink: (v) => pick(HOLO, v).ink,
  paint(c, p, v, t = 0) {
    const k = pick(HOLO, v);
    line(c, p, 4.4, k.edge);
    line(c, p, 3.2, rainbow(c, t));
    fill(c, p, k.body);
  },
  arrow(c, t, v) {
    const p = poly(KITE);
    this.paint(c, p, v, t);
    within(c, p, () => {
      c.globalAlpha = pick(HOLO, v).foil;
      fill(c, new Path2D('M3 2L13 15L24 10Z'), rainbow(c, t, 8, 8));
      c.globalAlpha = 1;
    });
  },
  hand(c, t, v) {
    this.paint(c, poly(HAND), v, t);
    knuckles(c, rainbow(c, t, 18, 14));
  },
  busy(c, t, v) {
    const k = pick(HOLO, v);
    const p = new Path2D();
    p.arc(16, 16, 10, t * TAU, t * TAU + 4.7);
    line(c, p, 5, k.edge);
    line(c, p, 3, rainbow(c, t));
    at(c, 16, 16, (t * TAU) / 4, 1 + 0.18 * sin(t * TAU * 2), () => {
      const s = new Path2D('M0 -6Q.8 -.8 6 0Q.8 .8 0 6Q-.8 .8 -6 0Q-.8 -.8 0 -6Z');
      line(c, s, 1.8, k.edge);
      fill(c, s, k.star);
    });
  },
};

// ---------------------------------------------------------------- effects

const NEON = {
  dark: {
    back: 'rgba(24,8,34,.72)',
    edge: '#1d0a29',
    tube: '#ff3db0',
    glow: '#ff2fa8',
    off: '#7a2a5e',
    core: '#ffffff',
    coreOff: '#b0749c',
    ink: '#ffd9f3',
    wait: [40, 70, 96, 60, 214, 255],
    waitCore: '#fff',
  },
  light: {
    back: 'rgba(255,255,255,.80)',
    edge: '#ffffff',
    tube: '#ff2a9d',
    glow: '#ff5fba',
    off: '#f3b6d8',
    core: '#ffd3ec',
    coreOff: '#fbe6f2',
    ink: '#e01a86',
    wait: [205, 222, 235, 0, 160, 235],
    waitCore: '#d5f3ff',
  },
};
/** A bad contact, twice a loop. */
const lit = (t: number) => !((t > 0.62 && t < 0.66) || (t > 0.7 && t < 0.73));
const neon: CursorSet = {
  id: 'neon',
  family: 'effects',
  variants: ['dark', 'light'],
  ink: (v) => pick(NEON, v).ink,
  paint(c, p, v, t = 0) {
    const k = pick(NEON, v);
    const on = lit(t);
    fill(c, p, k.back);
    line(c, p, 4.2, k.edge);
    c.save();
    c.shadowColor = k.glow;
    c.shadowBlur = (on ? 1 : 0.25) * c.getTransform().a * 2.2;
    line(c, p, 2.3, on ? k.tube : k.off);
    c.restore();
    line(c, p, 0.9, on ? k.core : k.coreOff);
  },
  arrow(c, t, v) {
    this.paint(c, poly(TRIANGLE), v, t);
  },
  hand(c, t, v) {
    this.paint(c, poly(HAND), v, t);
  },
  busy(c, t, v) {
    const k = pick(NEON, v);
    const [r0, g0, b0, r1, g1, b1] = k.wait;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      const f = 1 - ((i / 8 - t + 1) % 1);
      const p = new Path2D(`M${16 + 6 * cos(a)} ${16 + 6 * sin(a)}L${16 + 11 * cos(a)} ${16 + 11 * sin(a)}`);
      line(c, p, 4.4, k.edge);
      c.save();
      c.shadowColor = `rgb(${r1},${g1},${b1})`;
      c.shadowBlur = f * c.getTransform().a * 2;
      line(c, p, 2.4, `rgb(${mix(r0, r1, f)},${mix(g0, g1, f)},${mix(b0, b1, f)})`);
      c.restore();
      if (f > 0.55) line(c, p, 0.9, k.waitCore);
    }
  },
};

/** Fire, and a cold one for the light variant. */
const FIRE = {
  color: {
    steps: ['#fff3b0', '#ffc93c', '#ff7a1f', '#e23413'],
    edge: '#5a1206',
    rim: ['#ff7a1f', '#ffd45c'],
    body: '#2b1410',
    ink: '#ffe9a8',
    tip: ['#ffffff', '#fff3b0', '#ffc93c'],
  },
  light: {
    steps: ['#ffffff', '#c9f1ff', '#6cc7ff', '#3b7dff'],
    edge: '#17306e',
    rim: ['#3b7dff', '#a8e4ff'],
    body: '#f4fbff',
    ink: '#17306e',
    tip: ['#ffffff', '#ffffff', '#c9f1ff'],
  },
};
function sparks(c: Ctx, v: Variant, list: { x: number; y: number; r: number; age: number }[], edge = 0.9) {
  const k = pick(FIRE, v);
  for (const { x, y, r } of list) fill(c, oval(x, y, max(r + edge, 0.01)), k.edge);
  for (const { x, y, r, age } of list) fill(c, oval(x, y, max(r, 0.01)), k.steps[age < 0.18 ? 0 : age < 0.42 ? 1 : age < 0.7 ? 2 : 3]);
}
const braise: CursorSet = {
  id: 'ember',
  family: 'effects',
  variants: ['color', 'light'],
  ink: (v) => pick(FIRE, v).ink,
  paint(c, p, v) {
    const k = pick(FIRE, v);
    line(c, p, 3, k.rim[0]);
    line(c, p, 1.2, k.rim[1]);
    fill(c, p, k.body);
  },
  arrow(c, t, v) {
    const k = pick(FIRE, v);
    sparks(
      c,
      v,
      Array.from({ length: 16 }, (_, i) => {
        const l = (t * 2 + i / 16) % 1;
        const w = sin(i * 2.4 + t * TAU * 2) * (0.5 + l * 2.4);
        return { x: 8.5 + l * 12.6 + w * 0.7, y: 9.5 + l * 13.6 - w * 0.6, r: (1 - l) * 4.1, age: l * 0.9 + 0.12 };
      }),
    );
    const p = poly([
      [3, 2.5, 0.8],
      [6.6, 15.6, 1.4],
      [9.6, 9.8, 0.8],
      [15.4, 6.8, 1.4],
    ]);
    line(c, p, 2.4, k.edge);
    fill(c, p, linear(c, 3, 3, 12, 12, ...k.tip));
  },
  hand(c, t, v) {
    const k = pick(FIRE, v);
    sparks(
      c,
      v,
      Array.from({ length: 10 }, (_, i) => {
        const l = (t * 2 + i / 10) % 1;
        return { x: 16 + sin(i * 2.1) * 7 + sin(t * TAU + i), y: 28 - l * 3, r: (1 - l) * 2.4, age: l };
      }),
      0.8,
    );
    this.paint(c, poly(HAND), v);
    c.globalAlpha = 0.75 + 0.25 * sin(t * TAU);
    fill(c, box(11.3, 3.7, 3.2, 5, 1.6), linear(c, 12, 3, 12, 9, k.steps[1], 'rgba(255,255,255,0)'));
    c.globalAlpha = 1;
    knuckles(c, k.rim[0]);
  },
  busy(c, t, v) {
    sparks(
      c,
      v,
      Array.from({ length: 22 }, (_, i) => {
        const l = i / 22;
        const a = t * TAU - l * 4.6;
        const r = 9.5 + sin(i * 3 + t * TAU * 2) * 0.7 * l;
        return { x: 16 + r * cos(a), y: 16 + r * sin(a), r: (1 - l) * 3.8, age: l };
      }),
    );
  },
};

const PAPER = {
  color: { edge: '#fff7ea', a: '#f0583c', b: '#b92a1a', body: '#e8472d', back: '#8f1f13', flap: '#ffb9a4', wing: '#ff7a5e', crease: '#ffd2c4', ink: '#ffffff' },
  light: { edge: '#39405a', a: '#ffffff', b: '#d9dfec', body: '#f3f5fa', back: '#b6bfd3', flap: '#c7cfe0', wing: '#ffffff', crease: '#aab4ca', ink: '#39405a' },
  dark: { edge: '#f2f4fa', a: '#4a5068', b: '#1d2030', body: '#353a4e', back: '#12141f', flap: '#7f87a6', wing: '#5a617d', crease: '#8b93b2', ink: '#ffffff' },
};
const origami: CursorSet = {
  id: 'origami',
  family: 'effects',
  variants: ['color', 'light', 'dark'],
  handHot: [3, 4.5],
  ink: (v) => pick(PAPER, v).ink,
  paint(c, p, v) {
    const k = pick(PAPER, v);
    line(c, p, 2.6, k.edge);
    fill(c, p, k.body);
    within(c, p, () => fill(c, new Path2D('M0 0L32 32V0Z'), k.b));
  },
  arrow(c, t, v) {
    const k = pick(PAPER, v);
    const f = 1.5 * sin(t * TAU);
    const [tip, left, notch, right] = [
      [3, 2.5],
      [8.6 - f * 0.3, 24.6],
      [13.2, 14],
      [23.8, 9.8 + f * 0.4],
    ] as [number, number][];
    line(c, fold(tip, left, notch, right), 2.8, k.edge);
    fill(c, fold(tip, left, notch), k.a);
    fill(c, fold(tip, notch, right), k.b);
    fill(c, fold([5.6, 12], left, [10.9, 19.2]), k.flap);
    line(c, new Path2D('M3 2.5L13.2 14'), 0.6, k.crease);
  },
  // On a link the paper is a crane, its beak on what it points at.
  hand(c, t, v) {
    const k = pick(PAPER, v);
    const f = sin(t * TAU) * 4.5;
    const tail = fold([31, 8], [17, 20], [20, 23.5]);
    const neck = fold([3, 4.5], [8.6, 5.2], [15.5, 20.5], [11, 22]);
    const body = fold([10.5, 19], [16, 16.5], [23.5, 20], [16.5, 26.5]);
    const far = fold([14.5, 18.5], [25.5, 4 - f * 0.7], [23.5, 19.5]);
    const wing = fold([12, 18.8], [16.6, 2.6 + f], [22, 20]);
    for (const p of [tail, far, neck, body, wing]) line(c, p, 2.6, k.edge);
    fill(c, tail, k.b);
    fill(c, far, k.back);
    fill(c, neck, k.body);
    fill(c, body, k.b);
    line(c, wing, 0.9, k.edge);
    fill(c, wing, k.wing);
    line(c, new Path2D(`M16.8 ${4 + f}L17 19.4`), 0.6, k.crease);
    fill(c, fold([3, 4.5], [8.6, 5.2], [7.6, 8.4]), k.back);
  },
  busy(c, t, v) {
    const k = pick(PAPER, v);
    at(c, 16, 16, (smooth(t) * TAU) / 2, 1, () => {
      const blade = new Path2D('M0 0V-12L8.4 -8.4Z');
      const quarter = (i: number, draw: () => void) => at(c, 0, 0, (i * TAU) / 4, 1, draw);
      for (let i = 0; i < 4; i++) quarter(i, () => line(c, blade, 2.6, k.edge));
      for (let i = 0; i < 4; i++) {
        quarter(i, () => {
          fill(c, blade, i % 2 ? k.body : k.a);
          fill(c, new Path2D('M0 0L8.4 -8.4L4.2 -10.2Z'), k.b);
        });
      }
    });
    line(c, oval(16, 16, 1.5), 1, k.b);
    fill(c, oval(16, 16, 1.6), k.edge);
  },
};

const PIXEL = {
  light: { edge: '#1a1530', steps: ['#ffffff', '#c9f3ff', '#7fd8ff'], shine: '#ffe14d' },
  dark: { edge: '#e8ecff', steps: ['#4b4675', '#312c55', '#1a1530'], shine: '#ff7ac2' },
};
const ARROW_BITS =
  'k...........|kk..........|kwk.........|kwwk........|kwwwk.......|kwwwwk......|kwwwwwk.....|kwwwwwwk....|kwwwwkkkk...|kwwkwk......|kwk.kwk.....|kk..kwwk....|.....kk.....'.split(
    '|',
  );
const HAND_BITS =
  '....kk......|...kwwk.....|...kwwk.....|...kwwk.....|...kwwkkk...|...kwwkwwkk.|.kkkwwkwwkwk|kwwkwwwwwwwk|kwwwwwwwwwwk|.kwwwwwwwwwk|..kwwwwwwwwk|..kwwwwwwwk.|...kkkkkkkk.'.split(
    '|',
  );
const dot = (c: Ctx, x: number, y: number, ink: string) => {
  c.fillStyle = ink;
  c.fillRect(x, y, 2.02, 2.02);
};
function bits(c: Ctx, rows: string[], ox: number, oy: number, edge: string, ink: (x: number, y: number) => string) {
  rows.forEach((row, y) => [...row].forEach((bit, x) => bit !== '.' && dot(c, ox + x * 2, oy + y * 2, bit === 'k' ? edge : ink(x, y))));
}
const pixel: CursorSet = {
  id: 'pixel',
  family: 'effects',
  variants: ['light', 'dark'],
  pixel: true,
  ink: () => '#ffe14d',
  paint(c, p, v) {
    const k = pick(PIXEL, v);
    const small = canvas(16).getContext('2d', { willReadFrequently: true })!;
    small.scale(0.5, 0.5);
    small.fill(p);
    const { data } = small.getImageData(0, 0, 16, 16);
    const on = (x: number, y: number) => x >= 0 && y >= 0 && x < 16 && y < 16 && data[(y * 16 + x) * 4 + 3] > 105;
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        if (on(x, y)) dot(c, x * 2, y * 2, k.steps[y < 8 ? 0 : 2]);
        else if (on(x - 1, y) || on(x + 1, y) || on(x, y - 1) || on(x, y + 1)) dot(c, x * 2, y * 2, k.edge);
      }
    }
  },
  arrow(c, t, v) {
    const k = pick(PIXEL, v);
    const s = floor(t * 40) - 6;
    bits(c, ARROW_BITS, 2, 2, k.edge, (x, y) => (x + y === s || x + y === s - 1 ? k.shine : k.steps[y < 4 ? 0 : y < 7 ? 1 : 2]));
  },
  hand(c, t, v) {
    const k = pick(PIXEL, v);
    const blink = t % 0.5 >= 0.25;
    bits(c, HAND_BITS, 4, 2, k.edge, (_, y) => (blink && y < 4 ? k.shine : k.steps[y < 6 ? 0 : y < 9 ? 1 : 2]));
  },
  // A coin that turns.
  busy(c, t, v) {
    const { edge } = pick(PIXEL, v);
    const w = [5, 4, 2, 1, 2, 4][floor(t * 6) % 6];
    for (let y = -6; y < 6; y++) {
      for (let x = -6; x < 6; x++) {
        const [px, py] = [abs(x + 0.5), y + 0.5];
        const r = hypot((px / w) * 5, py);
        if (px > w + 0.6 || (r > 6.3 && px > 0.9) || abs(py) > 5.6) continue;
        const rim = r > 4.9 || px > w - 0.1;
        const mark = w > 3 && px < 1 && abs(py) < 3;
        dot(c, 16 + x * 2, 16 + y * 2, rim ? (v === 'dark' ? edge : '#1a1530') : mark ? '#c47a12' : x < 0 ? '#ffe76b' : '#ffc629');
      }
    }
  },
};

// ---------------------------------------------------------------- fun

const SLIME = {
  color: { edge: '#0f3b2c', body: ['#a4ffcf', '#43dd97', '#17b27a'], eye: '#12352a', shine: 'rgba(255,255,255,.85)' },
  light: { edge: '#4a5674', body: ['#ffffff', '#eaf0ff', '#c3d0f2'], eye: '#2b3350', shine: 'rgba(255,255,255,.95)' },
  dark: { edge: '#e6e2ff', body: ['#6a5fb0', '#3a3170', '#1f1a45'], eye: '#ffffff', shine: 'rgba(214,206,255,.7)' },
};
function eyes(c: Ctx, x: number, y: number, apart: number, r: number, shut: number, ink: string) {
  for (const s of [0, 1]) {
    const [ex, ey] = [x + s * apart, y + s * 0.5];
    if (shut > 0.6) line(c, new Path2D(`M${ex - r} ${ey}h${2 * r}`), 1, ink);
    else {
      fill(c, oval(ex, ey, r, r * 1.25 * (1 - shut)), ink);
      if (ink !== '#ffffff') fill(c, oval(ex - r * 0.3, ey - r * 0.45, r * 0.36), '#fff');
    }
  }
}
const gelee: CursorSet = {
  id: 'slime',
  family: 'fun',
  variants: ['color', 'light', 'dark'],
  ink: (v) => pick(SLIME, v).eye,
  paint(c, p, v) {
    const k = pick(SLIME, v);
    line(c, p, 3.4, k.edge);
    fill(c, p, linear(c, 4, 2, 20, 28, ...k.body));
  },
  arrow(c, t, v) {
    const k = pick(SLIME, v);
    const w = (i: number, by: number) => sin(t * TAU + i) * by;
    this.paint(
      c,
      poly([
        [3, 2, 1.2],
        [2.6 + w(0, 0.5), 24 + w(1, 0.8), 3.2],
        [9.5 + w(2, 0.3), 21 + w(2, 0.5), 3],
        [20.6 + w(3, 0.9), 18.6 + w(4, 0.7), 3.4],
      ]),
      v,
    );
    line(c, new Path2D('M4.7 7.2V11'), 1.4, k.shine);
    eyes(c, 6.9 + w(1, 0.2), 14.2 + w(2, 0.3), 4.6, 1.35, bump(t, 0.7, 0.82), k.eye);
    line(c, new Path2D(`M8.3 ${17.6 + w(2, 0.3)}q1 .9 2 .1`), 0.8, k.eye);
  },
  hand(c, t, v) {
    const k = pick(SLIME, v);
    this.paint(c, poly(HAND), v);
    line(c, new Path2D('M12.3 5.6V9'), 1.3, k.shine);
    const y = 17.6 + 0.5 * sin(t * TAU * 2);
    eyes(c, 14.2, y, 5.6, 1.5, 0, k.eye);
    fill(c, new Path2D(`M15 ${y + 3}q2.2 .5 4.4 .2q-.4 3.6 -2.2 3.5q-1.9 -.1 -2.2 -3.7Z`), k.eye);
  },
  busy(c, t, v) {
    const k = pick(SLIME, v);
    const h = abs(sin(t * TAU));
    const q = 1 - 0.34 * (1 - h) ** 3;
    const [y, w, tall] = [26 - h * 9, 8.4 / q ** 0.7, 12 * q];
    const p = new Path2D();
    p.moveTo(16 - w, y);
    p.bezierCurveTo(16 - w, y - tall * 1.25, 16 + w, y - tall * 1.25, 16 + w, y);
    p.quadraticCurveTo(16 + w, y + 2, 13 + w, y + 2);
    p.lineTo(19 - w, y + 2);
    p.quadraticCurveTo(16 - w, y + 2, 16 - w, y);
    this.paint(c, p, v);
    line(c, new Path2D(`M${16 - w * 0.55} ${y - tall * 0.45}q.6 -2 2 -2.8`), 1.4, k.shine);
    eyes(c, 13.4, y - tall * 0.33, 5.2, 1.3, q < 0.8 ? 0.9 : 0, k.eye);
  },
};

const CAT = {
  color: { edge: '#4a2413', fur: '#f39a45', stripe: '#c9641c', sock: '#fff6ea', pad: '#ff8f9d', rim: '#ffffff' },
  light: { edge: '#5b5363', fur: '#fbf7f3', stripe: '#ded3cc', sock: '#ffffff', pad: '#ffa9b3', rim: '#ffffff' },
  dark: { edge: '#17151f', fur: '#35313f', stripe: '#221f2a', sock: '#4a4556', pad: '#ff8f9d', rim: '#ffffff' },
};
const patte: CursorSet = {
  id: 'paw',
  family: 'fun',
  variants: ['color', 'light', 'dark'],
  arrowHot: [3.6, 4],
  handHot: [16, 4],
  ink: (v) => (v === 'light' ? CAT.light.edge : '#ffffff'),
  paint(c, p, v) {
    const k = pick(CAT, v);
    line(c, p, 4, k.rim);
    line(c, p, 2.2, k.edge);
    fill(c, p, k.fur);
  },
  arrow(c, t, v) {
    const k = pick(CAT, v);
    const s = sin(t * TAU) * 2.2;
    const arm = new Path2D(`M8.6 8.4Q${19 + s} ${15 - s} 29 33`);
    line(c, arm, 13, k.rim);
    line(c, arm, 11.2, k.edge);
    line(c, arm, 8.8, k.fur);
    for (const q of [0.42, 0.6, 0.78]) {
      const m = 1 - q;
      const [x, y] = [m * m * 8.6 + 2 * m * q * (19 + s) + q * q * 29, m * m * 8.4 + 2 * m * q * (15 - s) + q * q * 33];
      at(c, x, y, 0.95 + q * 0.25, 1, () => line(c, new Path2D('M0 -3.6Q1 -1 .4 .8'), 1.7, k.stripe));
    }
    const paw = oval(7.8, 7.6, 5.4, 5, 0.75);
    line(c, paw, 3.6, k.rim);
    line(c, paw, 2.2, k.edge);
    fill(c, paw, k.sock);
    fill(c, oval(9.4, 9.2, 4.3, 3.8, 0.75), k.sock);
    const f = smooth(bump(t, 0.4, 0.6)) * 0.5;
    line(c, new Path2D(`M3.2 ${8.4 + f}l2.6 1.7M5.4 ${4.6 + f}l2.7 2.4M9 ${3 - f * 0.4}l1.5 2.8`), 1, k.edge);
  },
  hand(c, t, v) {
    const k = pick(CAT, v);
    const grow = 1 + 0.07 * smooth(bump(t, 0.2, 0.7));
    const arm = box(11, 20, 10, 14, 4);
    line(c, arm, 4, k.rim);
    line(c, arm, 2.4, k.edge);
    const toes: [number, number][] = [
      [7.4, 12.6],
      [12.6, 6.4],
      [19.4, 6.4],
      [24.6, 12.6],
    ];
    const place = ([x, y]: [number, number], dy = 0): [number, number, number] => [16 + (x - 16) * grow, 16 + dy + (y - 16) * grow, (x - 16) * 0.05];
    const paw = join(
      oval(16, 18.5, 8, 7.2),
      ...toes.map((q) => {
        const [x, y, turn] = place(q);
        return oval(x, y, 3.5, 4.1, turn);
      }),
    );
    line(c, paw, 4.2, k.rim);
    line(c, paw, 2.4, k.edge);
    fill(c, arm, k.fur);
    fill(c, paw, k.sock);
    fill(
      c,
      poly([
        [16, 13.4, 2.4],
        [21.6, 20.6, 2.6],
        [16, 21.2, 1],
        [10.4, 20.6, 2.6],
      ]),
      k.pad,
    );
    for (const q of toes) {
      const [x, y, turn] = place(q, 0.6);
      fill(c, oval(x, y, 1.7, 2.1, turn), k.pad);
    }
  },
  // A ball of wool.
  busy(c, t) {
    const a = t * TAU;
    const ball = oval(16, 15, 9.6);
    const thread = new Path2D(`M22 22Q${27 + sin(a)} 28 30 ${27 + sin(a)}`);
    line(c, thread, 3.4, '#fff');
    line(c, thread, 1.6, '#c93b5c');
    line(c, ball, 3.6, '#fff');
    line(c, ball, 1.8, '#6d1630');
    fill(c, ball, '#ef5f80');
    within(c, ball, () =>
      at(c, 16, 15, a, 1, () => {
        for (let i = -3; i < 4; i++) line(c, new Path2D(`M${i * 3} -12Q${i * 3 + 5} 0 ${i * 3} 12`), 0.9, '#b52f51');
        line(c, new Path2D('M-11 -3Q0 -9 11 -3M-11 1Q0 -5 11 1M-11 5Q0 -1 11 5'), 1, '#ffb3c4');
      }),
    );
  },
};

const DUCK = {
  color: {
    edge: '#7a4306',
    body: ['#ffdf45', '#ffb91a'],
    head: ['#fff07e', '#ffd12e'],
    wing: '#c98410',
    beak: '#ff8424',
    under: '#e4570c',
    eye: '#3a1d02',
    ink: '#6b3a06',
  },
  light: {
    edge: '#5c6072',
    body: ['#ffffff', '#dfe5ee'],
    head: ['#ffffff', '#f0f3f8'],
    wing: '#aeb7c6',
    beak: '#ff9a3c',
    under: '#e4660c',
    eye: '#22242c',
    ink: '#3f4352',
  },
  dark: {
    edge: '#12131a',
    body: ['#4c5164', '#23262f'],
    head: ['#2f8a72', '#14503f'],
    wing: '#7f879c',
    beak: '#ffc13c',
    under: '#d98a12',
    eye: '#ffffff',
    ink: '#ffffff',
  },
};
function duck(c: Ctx, t: number, v: Variant, open: number) {
  const k = pick(DUCK, v);
  const w = sin(t * TAU * 2) * 0.8;
  const body = poly([
    [10, 16.5, 4],
    [22, 17.4, 3],
    [29.6, 11.8 + w, 1],
    [28.4, 24, 6],
    [20, 28.4, 6],
    [10, 28.2, 6],
    [7.2, 20, 3],
  ]);
  const head = oval(12.8, 11, 6.4);
  const upper = poly([
    [2.6, 10.6 - open, 0.7],
    [8.4, 8.6 - open * 0.6, 0.8],
    [9.6, 12.6, 0.8],
  ]);
  const lower = poly([
    [3.4, 12 + open, 0.7],
    [9.4, 11.6, 0.6],
    [8.8, 14.6 + open * 0.7, 1],
  ]);
  line(c, join(body, head), 3.8, '#fff');
  line(c, join(upper, lower), 3.4, '#fff');
  line(c, join(body, head), 2, k.edge);
  line(c, join(upper, lower), 1.8, k.edge);
  fill(c, lower, k.under);
  fill(c, body, linear(c, 8, 16, 20, 29, ...k.body));
  fill(c, head, linear(c, 8, 5, 17, 17, ...k.head));
  fill(c, upper, k.beak);
  line(c, new Path2D('M15.5 20.4Q17 25 23.6 21.6'), 1.3, k.wing);
  if (bump(t, 0.55, 0.68) > 0.5) line(c, new Path2D('M10.2 9.8h3'), 1.1, k.eye);
  else {
    fill(c, oval(11.6, 9.6, 1.35, 1.7), k.eye);
    if (v === 'dark') fill(c, oval(11.3, 9.8, 0.7), '#12131a');
    else fill(c, oval(11.1, 8.9, 0.5), '#fff');
  }
}
const canard: CursorSet = {
  id: 'duck',
  family: 'fun',
  variants: ['color', 'light', 'dark'],
  arrowHot: [2.8, 10.8],
  handHot: [2.8, 10.8],
  ink: (v) => pick(DUCK, v).ink,
  paint(c, p, v) {
    const k = pick(DUCK, v);
    line(c, p, 3.8, '#fff');
    line(c, p, 2, k.edge);
    fill(c, p, linear(c, 6, 4, 20, 28, ...k.body));
  },
  arrow(c, t, v) {
    duck(c, t, v, 0);
  },
  // It quacks at links.
  hand(c, t, v) {
    const open = t % 0.5 < 0.25 ? 1.7 : 0;
    duck(c, t, v, open);
    if (!open) return;
    const noise = new Path2D('M2.4 5.6L.9 4M5.6 4L5 1.8M1.8 17L.6 18.4');
    line(c, noise, 2.4, '#fff');
    line(c, noise, 1.2, pick(DUCK, v).edge);
  },
  busy(c, t, v) {
    const a = t * TAU;
    at(c, 16, 12.5 + sin(a) * 1.2, sin(a) * 0.16, 0.82, () => {
      c.translate(-17, -16);
      duck(c, t, v, 0);
    });
    const water = new Path2D('M3 31');
    for (let x = 3; x <= 29; x += 0.5) water.lineTo(x, 23.6 + 1.2 * sin(x * 0.72 + a));
    water.lineTo(29, 31);
    water.closePath();
    line(c, water, 2.4, '#fff');
    fill(c, water, '#3aa7ec');
    const wave = new Path2D();
    for (let x = 3.4; x <= 28.6; x += 0.5) wave.lineTo(x, 26.6 + 0.9 * sin(x * 0.72 - a + 2));
    line(c, wave, 1, '#bfe6ff');
  },
};

const RABBIT = {
  color: { body: '#b8743f', edge: '#ffffff', ink: '#ffffff' },
  light: { body: '#ffffff', edge: '#6b5a52', ink: '#6b5a52' },
  dark: { body: '#35343f', edge: '#ffffff', ink: '#ffffff' },
};
/** The rabbit's pictures: three rows (sitting, happy, asleep) of twenty frames of 96 px. */
const fur: Partial<Record<Variant, CanvasImageSource>> = {};
export function setRabbit(v: Variant, picture: CanvasImageSource) {
  fur[v] = picture;
}
function rabbit(c: Ctx, row: number, t: number, v: Variant, x: number, y: number, side: number) {
  const picture = fur[v] ?? fur.color;
  if (picture) c.drawImage(picture, floor(clamp(t, 0, 0.999) * 20) * 96, row * 96, 96, 96, x, y, side, side);
}
const smallArrow = () =>
  poly([
    [2.6, 2.2, 0.8],
    [2.6, 13.2, 1.1],
    [6, 10.2, 0.6],
    [10.8, 10, 1.1],
  ]);
const lapin: CursorSet = {
  id: 'rabbit',
  family: 'fun',
  variants: ['color', 'light', 'dark'],
  handHot: [3, 2.6],
  ink: (v) => pick(RABBIT, v).ink,
  paint(c, p, v) {
    line(c, p, 3.2, pick(RABBIT, v).edge);
    fill(c, p, pick(RABBIT, v).body);
  },
  arrow(c, t, v) {
    rabbit(c, 0, t, v, 1.5, -1, 36);
    this.paint(c, smallArrow(), v);
  },
  hand(c, t, v) {
    rabbit(c, 1, t, v, 1.5, -1 - abs(sin(t * TAU)) * 2, 36);
    line(c, smallArrow(), 3.2, '#fff');
    fill(c, smallArrow(), '#f0566a');
  },
  busy(c, t, v) {
    rabbit(c, 2, t, v, -6.5, -8, 45);
    for (const [late, scale] of [
      [0, 1],
      [0.5, 0.75],
    ]) {
      const l = (t + late) % 1;
      c.globalAlpha = sin(Math.PI * l);
      at(c, 21 + l * 5, 11 - l * 8, 0.1, scale * (0.6 + l * 0.6), () => {
        const z = new Path2D('M-2.4 -2.6H2.4L-2.4 2.6H2.4');
        line(c, z, 3.4, '#fff');
        line(c, z, 1.5, '#4a3b57');
      });
      c.globalAlpha = 1;
    }
  },
};

export const SETS: CursorSet[] = [zinc, encre, verre, holo, neon, braise, origami, pixel, gelee, patte, canard, lapin];
