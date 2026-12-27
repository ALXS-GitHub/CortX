/**
 * Windows' pointer files, written and read: `.cur` (one picture, in several
 * sizes) and `.ani` (a RIFF of them, with the order and the pace).
 */

export interface Picture {
  /** Side of the square, in pixels. */
  side: number;
  /** RGBA, straight alpha, rows from the top. */
  rgba: Uint8ClampedArray;
  hot: [number, number];
}

const tag = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export function writeCur(pictures: Picture[]): Uint8Array {
  const head = new Uint8Array(6 + 16 * pictures.length);
  const h = new DataView(head.buffer);
  h.setUint16(2, 2, true);
  h.setUint16(4, pictures.length, true);
  const parts = [head];
  let offset = head.length;
  pictures.forEach(({ side, rgba, hot }, i) => {
    // 32-bit pixels, then a one-bit mask, both from the bottom row up.
    const stride = Math.ceil(side / 32) * 4;
    const data = new Uint8Array(40 + side * side * 4 + stride * side);
    const d = new DataView(data.buffer);
    d.setUint32(0, 40, true);
    d.setInt32(4, side, true);
    d.setInt32(8, side * 2, true);
    d.setUint16(12, 1, true);
    d.setUint16(14, 32, true);
    d.setUint32(20, data.length - 40, true);
    const mask = 40 + side * side * 4;
    for (let y = 0; y < side; y++) {
      for (let x = 0; x < side; x++) {
        const from = ((side - 1 - y) * side + x) * 4;
        const to = 40 + (y * side + x) * 4;
        const alpha = rgba[from + 3];
        if (alpha) {
          data[to] = rgba[from + 2];
          data[to + 1] = rgba[from + 1];
          data[to + 2] = rgba[from];
          data[to + 3] = alpha;
        } else {
          data[mask + y * stride + (x >> 3)] |= 128 >> (x & 7);
        }
      }
    }
    const e = 6 + 16 * i;
    head[e] = side & 255; // 0 stands for 256
    head[e + 1] = side & 255;
    h.setUint16(e + 4, Math.min(side - 1, Math.max(0, Math.floor(hot[0]))), true);
    h.setUint16(e + 6, Math.min(side - 1, Math.max(0, Math.floor(hot[1]))), true);
    h.setUint32(e + 8, data.length, true);
    h.setUint32(e + 12, offset, true);
    offset += data.length;
    parts.push(data);
  });
  return concat(parts);
}

function chunk(id: string, data: Uint8Array): Uint8Array {
  const size = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, data.length, true);
  return concat([tag(id), size, data, new Uint8Array(data.length % 2)]);
}

function longs(values: number[]): Uint8Array {
  const out = new Uint8Array(values.length * 4);
  const d = new DataView(out.buffer);
  values.forEach((v, i) => d.setUint32(i * 4, v, true));
  return out;
}

const alike = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

/** `rates`: how long each frame stays, in sixtieths of a second. Frames that come back are written once. */
export function writeAni(frames: Uint8Array[], rates: number[]): Uint8Array {
  const unique: Uint8Array[] = [];
  const order = frames.map((f) => {
    const known = unique.findIndex((u) => alike(u, f));
    return known >= 0 ? known : unique.push(f) - 1;
  });
  const even = rates.every((r) => r === rates[0]);
  // Flags: 1 = the frames are pointers, 2 = there is an order.
  const header = longs([36, unique.length, order.length, 0, 0, 0, 0, rates[0], 3]);
  return chunk(
    'RIFF',
    concat([
      tag('ACON'),
      chunk('anih', header),
      ...(even ? [] : [chunk('rate', longs(rates))]),
      chunk('seq ', longs(order)),
      chunk('LIST', concat([tag('fram'), ...unique.map((u) => chunk('icon', u))])),
    ]),
  );
}

export interface PointerFile {
  /** Each a whole `.cur` (or `.ico`), in the order they play. */
  frames: Uint8Array[];
  /** Sixtieths of a second. */
  rates: number[];
}

const text = (b: Uint8Array, at: number) => String.fromCharCode(...b.subarray(at, at + 4));

/** A `.cur` or an `.ani`, whatever the extension says. Throws on anything else. */
export function readPointer(bytes: Uint8Array): PointerFile {
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length > 22 && d.getUint16(0, true) === 0 && [1, 2].includes(d.getUint16(2, true))) return { frames: [bytes], rates: [60] };
  if (bytes.length < 12 || text(bytes, 0) !== 'RIFF' || text(bytes, 8) !== 'ACON') throw new Error('not a pointer file');
  const pictures: Uint8Array[] = [];
  let order: number[] = [];
  let rates: number[] = [];
  let pace = 6;
  let steps = 0;
  const list = (at: number, size: number) =>
    Array.from({ length: Math.floor(size / 4) }, (_, i) => d.getUint32(at + i * 4, true));
  const walk = (from: number, to: number) => {
    for (let at = from; at + 8 <= to; ) {
      const id = text(bytes, at);
      const size = Math.min(d.getUint32(at + 4, true), to - at - 8);
      const body = at + 8;
      if (id === 'anih' && size >= 32) {
        steps = d.getUint32(body + 8, true);
        pace = d.getUint32(body + 28, true) || pace;
      } else if (id === 'rate') rates = list(body, size);
      else if (id === 'seq ') order = list(body, size);
      else if (id === 'icon') pictures.push(bytes.subarray(body, body + size));
      else if (id === 'LIST') walk(body + 4, body + size);
      at = body + size + (size % 2);
    }
  };
  walk(12, bytes.length);
  if (pictures.length === 0) throw new Error('no picture in this pointer');
  if (order.length === 0) order = pictures.map((_, i) => i);
  // A few files claim thousands of steps.
  const count = Math.min(steps || order.length, order.length, 240);
  const played = order.slice(0, count).map((n) => pictures[Math.min(n, pictures.length - 1)]);
  return { frames: played, rates: played.map((_, i) => Math.max(1, rates[i] || pace)) };
}

/**
 * The largest picture of a `.cur`, as an `.ico` of its own (which a browser
 * can draw), and its hot spot.
 */
export function largestPicture(cur: Uint8Array): { ico: Uint8Array; side: number; hot: [number, number] } {
  const d = new DataView(cur.buffer, cur.byteOffset, cur.byteLength);
  let best = -1;
  let side = 0;
  for (let i = 0, n = d.getUint16(4, true); i < n && 22 + i * 16 <= cur.length; i++) {
    const w = cur[6 + i * 16] || 256;
    // The last of the same size: packs put the richest colours last.
    if (w >= side) [best, side] = [i, w];
  }
  if (best < 0) throw new Error('empty pointer');
  const e = 6 + best * 16;
  const size = d.getUint32(e + 8, true);
  const offset = d.getUint32(e + 12, true);
  const data = cur.subarray(offset, offset + size);
  if (data.length < 40) throw new Error('cut pointer');
  const png = data[0] === 0x89 && data[1] === 0x50;
  const bits = png ? 32 : new DataView(data.buffer, data.byteOffset).getUint16(14, true);
  const head = new Uint8Array(22);
  const h = new DataView(head.buffer);
  h.setUint16(2, 1, true);
  h.setUint16(4, 1, true);
  head.set(cur.subarray(e, e + 4), 6);
  h.setUint16(10, 1, true);
  h.setUint16(12, bits, true);
  h.setUint32(14, data.length, true);
  h.setUint32(18, 22, true);
  const isCursor = d.getUint16(2, true) === 2;
  return { ico: concat([head, data]), side, hot: isCursor ? [d.getUint16(e + 4, true), d.getUint16(e + 6, true)] : [0, 0] };
}
