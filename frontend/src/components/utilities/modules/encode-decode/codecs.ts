/**
 * The Encode / Decode utility's codecs, kept apart from the panel so they can
 * be tested. Text is always UTF-8 on the byte side: `é` is `w6k=` in Base64
 * and `c3 a9` in hex, as every other tool writes it.
 *
 * Pure (no React, no app import): also run by Node's tests.
 */

export type Mode = 'base64' | 'url' | 'html' | 'hex' | 'unicode';
export const MODES: Mode[] = ['base64', 'url', 'html', 'hex', 'unicode'];

export type Direction = 'encode' | 'decode';

export interface CodecOptions {
  /** Base64: `-` and `_` instead of `+` and `/`. */
  urlSafe: boolean;
  /** Base64: keep the trailing `=`. */
  padding: boolean;
  /** URL: a single component (`encodeURIComponent`) or a whole URL (`encodeURI`). */
  urlScope: 'component' | 'full';
  /** URL decoding: read `+` as a space, as HTML forms send it. */
  plusAsSpace: boolean;
  /** HTML: also write every non-ASCII character as `&#x…;`. */
  htmlAllNonAscii: boolean;
  /** Hex: what goes between bytes. */
  hexSeparator: 'none' | 'space';
  hexUpper: boolean;
  /** Unicode escapes: escape ASCII too, not only what is outside it. */
  unicodeAll: boolean;
}

export const DEFAULT_CODEC_OPTIONS: CodecOptions = {
  urlSafe: false,
  padding: true,
  urlScope: 'component',
  plusAsSpace: false,
  htmlAllNonAscii: false,
  hexSeparator: 'none',
  hexUpper: false,
  unicodeAll: false,
};

export type CodecError = 'invalidBase64' | 'malformedUrl' | 'invalidHex' | 'oddHex';

/**
 * `binary`: the decoded bytes are not UTF-8 text, so `value` shows them as
 * hex rather than as mojibake.
 */
export type CodecResult = { ok: true; value: string; binary?: boolean } | { ok: false; error: CodecError };

// ------------------------------------------------------------ Bytes

const encoder = new TextEncoder();

export function bytesToHex(bytes: Uint8Array, separator = '', upper = false): string {
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i++) parts.push(bytes[i].toString(16).padStart(2, '0'));
  const hex = parts.join(separator);
  return upper ? hex.toUpperCase() : hex;
}

/** UTF-8 text, or the bytes as hex when they are not valid UTF-8. */
function bytesToText(bytes: Uint8Array): CodecResult {
  try {
    return { ok: true, value: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
  } catch {
    return { ok: true, value: bytesToHex(bytes, ' '), binary: true };
  }
}

// ----------------------------------------------------------- Base64

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  // `String.fromCharCode(...all)` overflows the stack on a large input.
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/** Bytes from standard or URL-safe Base64, padded or not; null if it is not Base64. */
export function base64ToBytes(text: string): Uint8Array | null {
  let clean = text.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) return null;
  clean = clean.replace(/=+$/, '');
  if (clean.length % 4 === 1) return null;
  clean += '='.repeat((4 - (clean.length % 4)) % 4);
  try {
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

export function base64Encode(text: string, options: Pick<CodecOptions, 'urlSafe' | 'padding'>): string {
  let out = bytesToBase64(encoder.encode(text));
  if (options.urlSafe) out = out.replace(/\+/g, '-').replace(/\//g, '_');
  if (!options.padding) out = out.replace(/=+$/, '');
  return out;
}

export function base64Decode(text: string): CodecResult {
  const bytes = base64ToBytes(text);
  return bytes ? bytesToText(bytes) : { ok: false, error: 'invalidBase64' };
}

// -------------------------------------------------------------- URL

export function urlEncode(text: string, scope: CodecOptions['urlScope']): CodecResult {
  try {
    // Throws only on a lone surrogate, which pasted text cannot really hold.
    return { ok: true, value: scope === 'full' ? encodeURI(text) : encodeURIComponent(text) };
  } catch {
    return { ok: false, error: 'malformedUrl' };
  }
}

export function urlDecode(text: string, scope: CodecOptions['urlScope'], plusAsSpace: boolean): CodecResult {
  const source = plusAsSpace ? text.replace(/\+/g, ' ') : text;
  try {
    return { ok: true, value: scope === 'full' ? decodeURI(source) : decodeURIComponent(source) };
  } catch {
    return { ok: false, error: 'malformedUrl' };
  }
}

// ----------------------------------------------------- HTML entities

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** The named entities people meet in practice; others are left as written. */
const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0',
  copy: '©', reg: '®', trade: '™', hellip: '…', mdash: '—', ndash: '–',
  lsquo: '‘', rsquo: '’', sbquo: '‚', ldquo: '“', rdquo: '”', bdquo: '„',
  laquo: '«', raquo: '»', lsaquo: '‹', rsaquo: '›', bull: '•', middot: '·',
  deg: '°', plusmn: '±', times: '×', divide: '÷', micro: 'µ', para: '¶',
  sect: '§', euro: '€', pound: '£', yen: '¥', cent: '¢', curren: '¤',
  iexcl: '¡', iquest: '¿', shy: '\u00ad', thinsp: '\u2009', ensp: '\u2002', emsp: '\u2003',
  zwj: '\u200d', zwnj: '\u200c', larr: '←', rarr: '→', uarr: '↑', darr: '↓',
  harr: '↔', le: '≤', ge: '≥', ne: '≠', asymp: '≈', infin: '∞', minus: '−',
  frac12: '½', frac14: '¼', frac34: '¾', sup1: '¹', sup2: '²', sup3: '³',
  agrave: 'à', aacute: 'á', acirc: 'â', auml: 'ä', atilde: 'ã', aring: 'å', aelig: 'æ',
  ccedil: 'ç', egrave: 'è', eacute: 'é', ecirc: 'ê', euml: 'ë', igrave: 'ì', iacute: 'í',
  icirc: 'î', iuml: 'ï', ntilde: 'ñ', ograve: 'ò', oacute: 'ó', ocirc: 'ô', ouml: 'ö',
  otilde: 'õ', oslash: 'ø', oelig: 'œ', ugrave: 'ù', uacute: 'ú', ucirc: 'û', uuml: 'ü',
  yacute: 'ý', yuml: 'ÿ', szlig: 'ß', Agrave: 'À', Aacute: 'Á', Acirc: 'Â', Auml: 'Ä',
  Ccedil: 'Ç', Egrave: 'È', Eacute: 'É', Ecirc: 'Ê', Euml: 'Ë', Icirc: 'Î', Iuml: 'Ï',
  Ntilde: 'Ñ', Ocirc: 'Ô', Ouml: 'Ö', OElig: 'Œ', Ugrave: 'Ù', Ucirc: 'Û', Uuml: 'Ü',
};

export function htmlEncode(text: string, allNonAscii: boolean): string {
  let out = '';
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (ESCAPES[char]) out += ESCAPES[char];
    else if (allNonAscii && code > 0x7e) out += `&#x${code.toString(16).toUpperCase()};`;
    else out += char;
  }
  return out;
}

export function htmlDecode(text: string): string {
  return text.replace(/&(#[xX][0-9a-fA-F]+|#\d+|[A-Za-z][A-Za-z0-9]*);/g, (whole, body: string) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return NAMED[body] ?? whole;
  });
}

// -------------------------------------------------------------- Hex

export function hexEncode(text: string, options: Pick<CodecOptions, 'hexSeparator' | 'hexUpper'>): string {
  return bytesToHex(encoder.encode(text), options.hexSeparator === 'space' ? ' ' : '', options.hexUpper);
}

/** Accepts `48 65`, `48:65`, `0x48 0x65`, `\x48\x65`, any case. */
export function hexDecode(text: string): CodecResult {
  const clean = text.replace(/0x|\\x/gi, '').replace(/[\s:,-]+/g, '');
  if (!/^[0-9a-f]*$/i.test(clean)) return { ok: false, error: 'invalidHex' };
  if (clean.length % 2 === 1) return { ok: false, error: 'oddHex' };
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return bytesToText(bytes);
}

// --------------------------------------------------- Unicode escapes

/** `é` → `\u00e9`; characters beyond U+FFFF become their two UTF-16 halves, as JSON and JavaScript write them. */
export function unicodeEscape(text: string, all: boolean): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    out += all || code > 0x7e ? `\\u${code.toString(16).padStart(4, '0')}` : text[i];
  }
  return out;
}

/** Reads `\uXXXX`, `\u{1F600}` and `\xXX`; any other backslash stays as written. */
export function unicodeUnescape(text: string): string {
  return text.replace(/\\u\{([0-9a-fA-F]{1,6})\}|\\u([0-9a-fA-F]{4})|\\x([0-9a-fA-F]{2})/g, (whole, braced, four, two) => {
    const code = parseInt(braced ?? four ?? two, 16);
    if (braced !== undefined) return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    return String.fromCharCode(code);
  });
}

// --------------------------------------------------------- Dispatch

export function transform(mode: Mode, direction: Direction, input: string, options: CodecOptions): CodecResult {
  const ok = (value: string): CodecResult => ({ ok: true, value });
  if (direction === 'encode') {
    switch (mode) {
      case 'base64':
        return ok(base64Encode(input, options));
      case 'url':
        return urlEncode(input, options.urlScope);
      case 'html':
        return ok(htmlEncode(input, options.htmlAllNonAscii));
      case 'hex':
        return ok(hexEncode(input, options));
      case 'unicode':
        return ok(unicodeEscape(input, options.unicodeAll));
    }
  }
  switch (mode) {
    case 'base64':
      return base64Decode(input);
    case 'url':
      return urlDecode(input, options.urlScope, options.plusAsSpace);
    case 'html':
      return ok(htmlDecode(input));
    case 'hex':
      return hexDecode(input);
    case 'unicode':
      return ok(unicodeUnescape(input));
  }
}
