/**
 * The checksums the Hash utility computes. SHA-1/256/384/512 come from the
 * webview (`crypto.subtle`, off the main thread); MD5 and CRC32 are not in
 * Web Crypto, so they are written here, small and incremental, and fed in
 * chunks so a big file never freezes the window.
 *
 * No React and no app import: this file is also run by Node's tests.
 */

export type Algorithm = 'md5' | 'sha1' | 'sha256' | 'sha384' | 'sha512' | 'crc32';

/** In display order. */
export const ALGORITHMS: Algorithm[] = ['md5', 'sha1', 'sha256', 'sha384', 'sha512', 'crc32'];

export const ALGORITHM_LABELS: Record<Algorithm, string> = {
  md5: 'MD5',
  sha1: 'SHA-1',
  sha256: 'SHA-256',
  sha384: 'SHA-384',
  sha512: 'SHA-512',
  crc32: 'CRC32',
};

/** Hex length of each digest, to name what a pasted checksum looks like. */
const HEX_LENGTHS: Record<Algorithm, number> = {
  crc32: 8,
  md5: 32,
  sha1: 40,
  sha256: 64,
  sha384: 96,
  sha512: 128,
};

const SUBTLE_NAMES: Partial<Record<Algorithm, string>> = {
  sha1: 'SHA-1',
  sha256: 'SHA-256',
  sha384: 'SHA-384',
  sha512: 'SHA-512',
};

// ---------------------------------------------------------------- CRC32

/** IEEE 802.3 polynomial, reflected: the CRC32 of zip, gzip and PNG. */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export class Crc32 {
  private crc = 0xffffffff;

  update(data: Uint8Array): this {
    let c = this.crc;
    for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
    this.crc = c;
    return this;
  }

  /** Big-endian, the way CRC32 values are written (`cbf43926`). */
  digest(): Uint8Array {
    const v = (this.crc ^ 0xffffffff) >>> 0;
    return new Uint8Array([v >>> 24, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff]);
  }
}

// ------------------------------------------------------------------ MD5

/** Per-round shift amounts (RFC 1321). */
const SHIFTS = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

/** floor(|sin(i + 1)| × 2³²), as RFC 1321 defines them. */
const CONSTANTS = (() => {
  const k = new Uint32Array(64);
  for (let i = 0; i < 64; i++) k[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0;
  return k;
})();

export class Md5 {
  private state = new Uint32Array([0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476]);
  private buffer = new Uint8Array(64);
  private buffered = 0;
  /** Bytes seen so far (a double is exact far beyond any file). */
  private length = 0;
  private words = new Uint32Array(16);

  update(data: Uint8Array): this {
    this.length += data.length;
    this.feed(data);
    return this;
  }

  digest(): Uint8Array {
    const bits = this.length * 8;
    const padLength = this.buffered < 56 ? 56 - this.buffered : 120 - this.buffered;
    const pad = new Uint8Array(padLength + 8);
    pad[0] = 0x80;
    const low = bits % 0x100000000;
    const high = Math.floor(bits / 0x100000000);
    for (let i = 0; i < 4; i++) {
      pad[padLength + i] = (low >>> (8 * i)) & 0xff;
      pad[padLength + 4 + i] = (high >>> (8 * i)) & 0xff;
    }
    this.feed(pad);

    const out = new Uint8Array(16);
    for (let i = 0; i < 4; i++) {
      const word = this.state[i];
      out[i * 4] = word & 0xff;
      out[i * 4 + 1] = (word >>> 8) & 0xff;
      out[i * 4 + 2] = (word >>> 16) & 0xff;
      out[i * 4 + 3] = (word >>> 24) & 0xff;
    }
    return out;
  }

  private feed(data: Uint8Array) {
    let offset = 0;
    if (this.buffered > 0) {
      const take = Math.min(64 - this.buffered, data.length);
      this.buffer.set(data.subarray(0, take), this.buffered);
      this.buffered += take;
      offset = take;
      if (this.buffered === 64) {
        this.block(this.buffer, 0);
        this.buffered = 0;
      }
    }
    while (offset + 64 <= data.length) {
      this.block(data, offset);
      offset += 64;
    }
    if (offset < data.length) {
      this.buffer.set(data.subarray(offset), 0);
      this.buffered = data.length - offset;
    }
  }

  private block(bytes: Uint8Array, at: number) {
    const w = this.words;
    for (let i = 0; i < 16; i++) {
      const j = at + i * 4;
      w[i] = (bytes[j] | (bytes[j + 1] << 8) | (bytes[j + 2] << 16) | (bytes[j + 3] << 24)) >>> 0;
    }

    let a = this.state[0];
    let b = this.state[1];
    let c = this.state[2];
    let d = this.state[3];

    for (let i = 0; i < 64; i++) {
      let f: number;
      let g: number;
      if (i < 16) {
        f = (b & c) | (~b & d);
        g = i;
      } else if (i < 32) {
        f = (d & b) | (~d & c);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        f = b ^ c ^ d;
        g = (3 * i + 5) % 16;
      } else {
        f = c ^ (b | ~d);
        g = (7 * i) % 16;
      }
      const next = d;
      d = c;
      c = b;
      const x = (a + f + CONSTANTS[i] + w[g]) | 0;
      const s = SHIFTS[i];
      b = (b + ((x << s) | (x >>> (32 - s)))) | 0;
      a = next;
    }

    this.state[0] += a;
    this.state[1] += b;
    this.state[2] += c;
    this.state[3] += d;
  }
}

// ----------------------------------------------------------- Shared bits

export function toHex(bytes: Uint8Array, upper = false): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
  return upper ? out.toUpperCase() : out;
}

/** Bytes between two pauses of the pure-TS digests, so the window can repaint. */
const CHUNK = 8 * 1024 * 1024;

const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Every requested digest of `data`, as lowercase hex. `onProgress` gets the
 * share done (0 to 1) of the pure-TS part, the only slow one.
 */
export async function hashBytes(
  data: Uint8Array<ArrayBuffer>,
  algorithms: Algorithm[],
  onProgress?: (share: number) => void,
): Promise<Partial<Record<Algorithm, string>>> {
  const out: Partial<Record<Algorithm, string>> = {};

  const subtle = algorithms.filter((a) => SUBTLE_NAMES[a]);
  const pending = subtle.map(async (algorithm) => {
    const digest = await crypto.subtle.digest(SUBTLE_NAMES[algorithm] as string, data);
    out[algorithm] = toHex(new Uint8Array(digest));
  });

  const md5 = algorithms.includes('md5') ? new Md5() : null;
  const crc = algorithms.includes('crc32') ? new Crc32() : null;
  if (md5 || crc) {
    let offset = 0;
    do {
      const chunk = data.subarray(offset, offset + CHUNK);
      md5?.update(chunk);
      crc?.update(chunk);
      offset += CHUNK;
      onProgress?.(Math.min(1, offset / Math.max(1, data.length)));
      if (offset < data.length) await pause();
    } while (offset < data.length);
    if (md5) out.md5 = toHex(md5.digest());
    if (crc) out.crc32 = toHex(crc.digest());
  }

  await Promise.all(pending);
  return out;
}

/**
 * A pasted checksum, reduced to bare lowercase hex. Accepts what people
 * actually paste: `sha256sum` output (`<hash>  <file>`), a `sha256:` prefix,
 * `0x`, colon- or space-separated byte pairs, any case.
 */
export function normalizeChecksum(input: string): string {
  let text = input.trim().replace(/^(md5|sha-?1|sha-?256|sha-?384|sha-?512|crc-?32)\s*[:=]\s*/i, '');
  const tokens = text.split(/\s+/).filter(Boolean);
  if (tokens.length > 1) {
    text = tokens.every((t) => /^[0-9a-f]{2}$/i.test(t)) ? tokens.join('') : tokens[0];
  }
  return text.replace(/^0x/i, '').replace(/:/g, '').toLowerCase();
}

/** The algorithm whose digest equals the pasted checksum, if any. */
export function findMatch(
  expected: string,
  digests: Partial<Record<Algorithm, string>>,
): Algorithm | null {
  const wanted = normalizeChecksum(expected);
  if (!wanted) return null;
  for (const algorithm of ALGORITHMS) {
    if (digests[algorithm] === wanted) return algorithm;
  }
  return null;
}

/** What a checksum of this length usually is, to explain a mismatch. */
export function guessAlgorithm(expected: string): Algorithm | null {
  const hex = normalizeChecksum(expected);
  if (!/^[0-9a-f]+$/.test(hex)) return null;
  return ALGORITHMS.find((a) => HEX_LENGTHS[a] === hex.length) ?? null;
}
