/**
 * Tests for the Encode / Decode utility's codecs and JWT reading.
 *
 *     bun run test      (node --test "src/**\/*.test.ts")
 */
import {
  base64Decode,
  base64Encode,
  DEFAULT_CODEC_OPTIONS,
  hexDecode,
  hexEncode,
  htmlDecode,
  htmlEncode,
  transform,
  unicodeEscape,
  unicodeUnescape,
  urlDecode,
  urlEncode,
  type CodecOptions,
} from './codecs.ts';
import { decodeJwt, jwtStatus } from './jwt.ts';

const failures: string[] = [];
let passed = 0;

function test(name: string, body: () => void) {
  try {
    body();
    passed++;
  } catch (error) {
    failures.push(`${name}\n    ${error instanceof Error ? error.message : String(error)}`);
  }
}

const assert = {
  deepEqual(actual: unknown, expected: unknown, note = '') {
    const a = JSON.stringify(actual);
    const b = JSON.stringify(expected);
    if (a !== b) throw new Error(`expected ${b}, got ${a}${note ? ` (${note})` : ''}`);
  },
};

function report() {
  console.log(`encode-decode: ${passed} passed, ${failures.length} failed`);
  if (failures.length) {
    for (const f of failures) console.log(`  x ${f}`);
    throw new Error(`${failures.length} encode-decode test(s) failed`);
  }
}

const opts = (patch: Partial<CodecOptions> = {}): CodecOptions => ({ ...DEFAULT_CODEC_OPTIONS, ...patch });

test('Base64 is UTF-8 both ways', () => {
  assert.deepEqual(base64Encode('Hello', opts()), 'SGVsbG8=');
  assert.deepEqual(base64Encode('café ☕', opts()), 'Y2Fmw6kg4piV');
  assert.deepEqual(base64Encode('🙂', opts()), '8J+Zgg==');
  assert.deepEqual(base64Decode('Y2Fmw6kg4piV'), { ok: true, value: 'café ☕' });
  assert.deepEqual(base64Decode('8J+Zgg=='), { ok: true, value: '🙂' });
  assert.deepEqual(base64Encode('', opts()), '');
  assert.deepEqual(base64Decode(''), { ok: true, value: '' });
});

test('URL-safe Base64, with or without padding; decoding takes either', () => {
  assert.deepEqual(base64Encode('🙂', opts({ urlSafe: true })), '8J-Zgg==');
  assert.deepEqual(base64Encode('🙂', opts({ urlSafe: true, padding: false })), '8J-Zgg');
  assert.deepEqual(base64Decode('8J-Zgg'), { ok: true, value: '🙂' });
  assert.deepEqual(base64Decode('  SGVs\nbG8=  '), { ok: true, value: 'Hello' });
  assert.deepEqual(base64Decode('SGVsbG8'), { ok: true, value: 'Hello' });
});

test('broken Base64 is refused; binary is shown as hex', () => {
  assert.deepEqual(base64Decode('abc$'), { ok: false, error: 'invalidBase64' });
  assert.deepEqual(base64Decode('A'), { ok: false, error: 'invalidBase64' });
  assert.deepEqual(base64Decode('/w=='), { ok: true, value: 'ff', binary: true });
});

test('URL component and full URL', () => {
  assert.deepEqual(urlEncode('a b&c=d/é', 'component'), { ok: true, value: 'a%20b%26c%3Dd%2F%C3%A9' });
  assert.deepEqual(urlEncode('https://example.com/a b?q=é', 'full'), {
    ok: true,
    value: 'https://example.com/a%20b?q=%C3%A9',
  });
  assert.deepEqual(urlDecode('a%20b%26c', 'component', false), { ok: true, value: 'a b&c' });
  assert.deepEqual(urlDecode('a+b', 'component', true), { ok: true, value: 'a b' });
  assert.deepEqual(urlDecode('a+b', 'component', false), { ok: true, value: 'a+b' });
  assert.deepEqual(urlDecode('%E0%A4%A', 'component', false), { ok: false, error: 'malformedUrl' });
});

test('HTML entities', () => {
  assert.deepEqual(htmlEncode(`<a href="x">Tom & Jo's</a>`, false), '&lt;a href=&quot;x&quot;&gt;Tom &amp; Jo&#39;s&lt;/a&gt;');
  assert.deepEqual(htmlEncode('é🙂', true), '&#xE9;&#x1F642;');
  assert.deepEqual(htmlEncode('é', false), 'é');
  assert.deepEqual(htmlDecode('&lt;b&gt; &amp;amp; &eacute;&#233;&#xE9; &hellip; &unknown; &#0;'), '<b> &amp; ééé … &unknown; &#0;');
});

test('hex', () => {
  assert.deepEqual(hexEncode('Hé', opts()), '48c3a9');
  assert.deepEqual(hexEncode('Hé', opts({ hexSeparator: 'space', hexUpper: true })), '48 C3 A9');
  assert.deepEqual(hexDecode('48 c3 A9'), { ok: true, value: 'Hé' });
  assert.deepEqual(hexDecode('0x48 0x69'), { ok: true, value: 'Hi' });
  assert.deepEqual(hexDecode('\\x48\\x69'), { ok: true, value: 'Hi' });
  assert.deepEqual(hexDecode('48:69'), { ok: true, value: 'Hi' });
  assert.deepEqual(hexDecode('486'), { ok: false, error: 'oddHex' });
  assert.deepEqual(hexDecode('zz'), { ok: false, error: 'invalidHex' });
  assert.deepEqual(hexDecode('ff fe'), { ok: true, value: 'ff fe', binary: true });
});

test('Unicode escapes', () => {
  assert.deepEqual(unicodeEscape('café 🙂', false), 'caf\\u00e9 \\ud83d\\ude42');
  assert.deepEqual(unicodeEscape('Ab', true), '\\u0041\\u0062');
  assert.deepEqual(unicodeEscape('line\nbreak', false), 'line\nbreak');
  assert.deepEqual(unicodeUnescape('caf\\u00e9 \\ud83d\\ude42'), 'café 🙂');
  assert.deepEqual(unicodeUnescape('\\u{1F642} \\x41 \\n'), '🙂 A \\n');
});

test('transform dispatches by mode and direction, and round-trips', () => {
  const text = 'Ünïcödé & <tags> 🙂 / ?';
  for (const mode of ['base64', 'url', 'html', 'hex', 'unicode'] as const) {
    const encoded = transform(mode, 'encode', text, opts());
    if (!encoded.ok) throw new Error(`${mode} failed to encode`);
    assert.deepEqual(transform(mode, 'decode', encoded.value, opts()), { ok: true, value: text }, mode);
  }
});

// A fictional token, built here so nothing real ends up in the tests.
const b64url = (value: unknown) => base64Encode(JSON.stringify(value), opts({ urlSafe: true, padding: false }));
const header = { alg: 'HS256', typ: 'JWT' };
const payload = { sub: 'user-0042', name: 'Avery Example', iat: 1_700_000_000, exp: 1_700_003_600 };
const token = `${b64url(header)}.${b64url(payload)}.c2lnbmF0dXJl`;

test('a JWT is decoded, header and payload', () => {
  const result = decodeJwt(token);
  if (!result.ok) throw new Error(`decode failed: ${result.error}`);
  assert.deepEqual(result.jwt.header, header);
  assert.deepEqual(result.jwt.payload, payload);
  assert.deepEqual(result.jwt.signature, 'c2lnbmF0dXJl');
  assert.deepEqual(result.jwt.times, { exp: 1_700_003_600_000, iat: 1_700_000_000_000 });
  assert.deepEqual(result.jwt.payloadJson.split('\n')[1], '  "sub": "user-0042",');
  assert.deepEqual(decodeJwt(`Bearer ${token}`).ok, true);
  assert.deepEqual(decodeJwt(`Authorization: Bearer ${token}`).ok, true);
});

test('a broken JWT says which part is wrong', () => {
  assert.deepEqual(decodeJwt('abc'), { ok: false, error: 'parts' });
  assert.deepEqual(decodeJwt('a.b.c.d'), { ok: false, error: 'parts' });
  assert.deepEqual(decodeJwt(`!!.${b64url(payload)}.x`), { ok: false, error: 'header' });
  assert.deepEqual(decodeJwt(`${b64url(header)}.${b64url([1, 2])}.x`), { ok: false, error: 'payload' });
  assert.deepEqual(decodeJwt(`${b64url(header)}..x`), { ok: false, error: 'payload' });
  assert.deepEqual(decodeJwt(`${b64url({ alg: 'none' })}.${b64url({ sub: 'x' })}.`).ok, true, 'unsecured');
});

test('the status follows exp and nbf', () => {
  const exp = 1_700_003_600_000;
  assert.deepEqual(jwtStatus({ exp }, exp + 1), { state: 'expired', at: exp });
  assert.deepEqual(jwtStatus({ exp }, exp - 1000), { state: 'valid', at: exp });
  assert.deepEqual(jwtStatus({ exp, nbf: exp - 10 }, exp - 100), { state: 'notYetValid', at: exp - 10 });
  assert.deepEqual(jwtStatus({}, exp), { state: 'noExpiry' });
});

report();
