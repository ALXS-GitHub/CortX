/**
 * Tests for the Hash utility's digests and checksum matching.
 *
 *     bun run test      (node --test "src/**\/*.test.ts")
 */
import { Crc32, findMatch, guessAlgorithm, hashBytes, Md5, normalizeChecksum, toHex } from './algorithms.ts';

const failures: string[] = [];
let passed = 0;
const pending: Promise<void>[] = [];

function test(name: string, body: () => void | Promise<void>) {
  const fail = (error: unknown) => {
    failures.push(`${name}\n    ${error instanceof Error ? error.message : String(error)}`);
  };
  try {
    const result = body();
    if (result) pending.push(result.then(() => void passed++, fail));
    else passed++;
  } catch (error) {
    fail(error);
  }
}

const assert = {
  deepEqual(actual: unknown, expected: unknown, note = '') {
    const a = JSON.stringify(actual);
    const b = JSON.stringify(expected);
    if (a !== b) throw new Error(`expected ${b}, got ${a}${note ? ` (${note})` : ''}`);
  },
};

async function report() {
  await Promise.all(pending);
  console.log(`hash: ${passed} passed, ${failures.length} failed`);
  if (failures.length) {
    for (const f of failures) console.log(`  x ${f}`);
    throw new Error(`${failures.length} hash test(s) failed`);
  }
}

const utf8 = (text: string) => new TextEncoder().encode(text);
const md5 = (text: string) => toHex(new Md5().update(utf8(text)).digest());
const crc = (text: string) => toHex(new Crc32().update(utf8(text)).digest());
const FOX = 'The quick brown fox jumps over the lazy dog';

test('MD5 matches the RFC 1321 vectors', () => {
  assert.deepEqual(md5(''), 'd41d8cd98f00b204e9800998ecf8427e');
  assert.deepEqual(md5('a'), '0cc175b9c0f1b6a831c399e269772661');
  assert.deepEqual(md5('abc'), '900150983cd24fb0d6963f7d28e17f72');
  assert.deepEqual(md5('message digest'), 'f96b697d7cb7938d525a2f31aaf161d0');
  assert.deepEqual(md5('abcdefghijklmnopqrstuvwxyz'), 'c3fcd3d76192e4007dfb496cca67e13b');
  assert.deepEqual(
    md5('12345678901234567890123456789012345678901234567890123456789012345678901234567890'),
    '57edf4a22be3c955ac49da2e2107b67a',
  );
  assert.deepEqual(md5(FOX), '9e107d9d372bb6826bd81d3542a419d6');
});

test('MD5 gives the same digest however the input is chunked', () => {
  const data = new Uint8Array(1000).map((_, i) => (i * 31 + 7) & 0xff);
  const whole = toHex(new Md5().update(data).digest());
  for (const size of [1, 3, 55, 56, 63, 64, 65, 333]) {
    const h = new Md5();
    for (let i = 0; i < data.length; i += size) h.update(data.subarray(i, i + size));
    assert.deepEqual(toHex(h.digest()), whole, `chunks of ${size}`);
  }
  // Lengths around the padding boundary (55, 56, 64 bytes).
  assert.deepEqual(md5('a'.repeat(55)), 'ef1772b6dff9a122358552954ad0df65');
  assert.deepEqual(md5('a'.repeat(56)), '3b0c8ac703f828b04c6c197006d17218');
  assert.deepEqual(md5('a'.repeat(64)), '014842d480b571495a4a0363793f7367');
});

test('CRC32 is the zip/PNG one', () => {
  assert.deepEqual(crc(''), '00000000');
  assert.deepEqual(crc('123456789'), 'cbf43926');
  assert.deepEqual(crc(FOX), '414fa339');
  const split = new Crc32().update(utf8('1234')).update(utf8('56789'));
  assert.deepEqual(toHex(split.digest()), 'cbf43926');
  assert.deepEqual(toHex(new Uint8Array([0xab, 0x01]), true), 'AB01');
});

test('hashBytes runs every algorithm, UTF-8 text included', async () => {
  const all = await hashBytes(utf8('abc'), ['md5', 'sha1', 'sha256', 'sha384', 'sha512', 'crc32']);
  assert.deepEqual(all.md5, '900150983cd24fb0d6963f7d28e17f72');
  assert.deepEqual(all.sha1, 'a9993e364706816aba3e25717850c26c9cd0d89d');
  assert.deepEqual(all.sha256, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.deepEqual(
    all.sha384,
    'cb00753f45a35e8bb5a03d699ac65007272c32ab0eded1631a8b605a43ff5bed8086072ba1e7cc2358baeca134c825a7',
  );
  assert.deepEqual(
    all.sha512,
    'ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f',
  );
  assert.deepEqual(all.crc32, '352441c2');

  const accented = await hashBytes(utf8('café'), ['md5']);
  assert.deepEqual(accented.md5, '07117fe4a1ebd544965dc19573183da2');

  const empty = await hashBytes(new Uint8Array(0), ['md5', 'crc32']);
  assert.deepEqual(empty, { md5: 'd41d8cd98f00b204e9800998ecf8427e', crc32: '00000000' });
});

test('pasted checksums are normalized', () => {
  assert.deepEqual(normalizeChecksum('  ABCDEF01  '), 'abcdef01');
  assert.deepEqual(normalizeChecksum('abcdef01  release-notes.txt'), 'abcdef01');
  assert.deepEqual(normalizeChecksum('sha256: ABCD'), 'abcd');
  assert.deepEqual(normalizeChecksum('SHA-256=abcd'), 'abcd');
  assert.deepEqual(normalizeChecksum('0xCBF43926'), 'cbf43926');
  assert.deepEqual(normalizeChecksum('ab:cd:ef'), 'abcdef');
  assert.deepEqual(normalizeChecksum('ab cd ef'), 'abcdef');
  assert.deepEqual(normalizeChecksum(''), '');
});

test('the matching algorithm is found, and a mismatch is explained', () => {
  const digests = { md5: '900150983cd24fb0d6963f7d28e17f72', crc32: '352441c2' };
  assert.deepEqual(findMatch('900150983CD24FB0D6963F7D28E17F72', digests), 'md5');
  assert.deepEqual(findMatch('352441c2  sample.bin', digests), 'crc32');
  assert.deepEqual(findMatch('deadbeef', digests), null);
  assert.deepEqual(findMatch('   ', digests), null);
  assert.deepEqual(guessAlgorithm('a'.repeat(64)), 'sha256');
  assert.deepEqual(guessAlgorithm('a'.repeat(40)), 'sha1');
  assert.deepEqual(guessAlgorithm('a'.repeat(10)), null);
  assert.deepEqual(guessAlgorithm('not hex at all'), null);
});

await report();
