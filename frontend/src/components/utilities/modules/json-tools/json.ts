/**
 * The JSON utility's own parser and printer.
 *
 * Why not `JSON.parse` + `JSON.stringify`: a formatter must not change the
 * data, and those two do — `12345678901234567890` comes back as
 * `12345678901234567000`, `"\u00e9"` comes back as `"é"`, and a duplicated
 * key silently loses a value. Here numbers and strings keep their exact
 * source text and every key stays. It also gives the same error position
 * and message in every webview, where `JSON.parse`'s messages differ by
 * engine (WebKit gives no position at all).
 *
 * Lenient mode skips `//` and `/* *\/` comments and trailing commas
 * (JSONC, as in tsconfig or VS Code settings); the output drops them.
 *
 * Pure (no React, no app import): also run by Node's tests.
 */

export type JsonNode =
  | { kind: 'object'; entries: JsonEntry[] }
  | { kind: 'array'; items: JsonNode[] }
  /** `raw` is the source text, quotes and escapes included. */
  | { kind: 'string'; raw: string }
  | { kind: 'number'; raw: string }
  | { kind: 'boolean'; value: boolean }
  | { kind: 'null' };

export interface JsonEntry {
  /** The key as written (quotes included) and decoded, for sorting and display. */
  rawKey: string;
  key: string;
  value: JsonNode;
}

export type JsonErrorCode =
  | 'empty'
  | 'unexpectedEnd'
  | 'unexpectedChar'
  | 'expectedKey'
  | 'expectedColon'
  | 'expectedCommaOrBrace'
  | 'expectedCommaOrBracket'
  | 'trailingComma'
  | 'comment'
  | 'unterminatedComment'
  | 'unterminatedString'
  | 'controlChar'
  | 'badEscape'
  | 'badNumber'
  | 'extraContent'
  | 'tooDeep';

export interface JsonError {
  code: JsonErrorCode;
  /** 0-based offset; line and column are 1-based. */
  offset: number;
  line: number;
  column: number;
  /** The character found there, for `unexpectedChar`. */
  found?: string;
}

export type ParseResult = { ok: true; node: JsonNode } | { ok: false; error: JsonError };

/** Deeper than any real document; past it the recursion would risk the stack. */
const MAX_DEPTH = 1000;

class Failure {
  code: JsonErrorCode;
  offset: number;
  found?: string;
  constructor(code: JsonErrorCode, offset: number, found?: string) {
    this.code = code;
    this.offset = offset;
    this.found = found;
  }
}

export function locate(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < offset && i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      line++;
      lineStart = i + 1;
    }
  }
  return { line, column: offset - lineStart + 1 };
}

const NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;

export function parseJson(text: string, options: { lenient?: boolean } = {}): ParseResult {
  const lenient = options.lenient ?? false;
  let pos = text.charCodeAt(0) === 0xfeff ? 1 : 0;

  function fail(code: JsonErrorCode, at = pos, found?: string): never {
    throw new Failure(code, at, found);
  }

  /** Whitespace, and comments when lenient. */
  const skip = () => {
    for (;;) {
      const c = text.charCodeAt(pos);
      if (c === 32 || c === 9 || c === 10 || c === 13) {
        pos++;
      } else if (c === 47 /* / */) {
        const next = text.charCodeAt(pos + 1);
        if (next !== 47 && next !== 42) return;
        if (!lenient) fail('comment');
        if (next === 47) {
          const end = text.indexOf('\n', pos);
          pos = end === -1 ? text.length : end + 1;
        } else {
          const end = text.indexOf('*/', pos + 2);
          if (end === -1) fail('unterminatedComment');
          pos = end + 2;
        }
      } else {
        return;
      }
    }
  };

  const string = (): string => {
    const start = pos;
    pos++;
    for (;;) {
      if (pos >= text.length) fail('unterminatedString', start);
      const c = text.charCodeAt(pos);
      if (c === 34 /* " */) {
        pos++;
        return text.slice(start, pos);
      }
      if (c < 0x20) fail(c === 10 ? 'unterminatedString' : 'controlChar', c === 10 ? start : pos);
      if (c === 92 /* \ */) {
        const e = text[pos + 1];
        if (e === 'u') {
          if (!/^[0-9a-fA-F]{4}$/.test(text.slice(pos + 2, pos + 6))) fail('badEscape');
          pos += 6;
          continue;
        }
        if (e === undefined || !'"\\/bfnrt'.includes(e)) fail('badEscape');
        pos += 2;
        continue;
      }
      pos++;
    }
  };

  const value = (depth: number): JsonNode => {
    if (depth > MAX_DEPTH) fail('tooDeep');
    skip();
    if (pos >= text.length) fail('unexpectedEnd');
    const c = text[pos];

    if (c === '{') {
      pos++;
      const entries: JsonEntry[] = [];
      skip();
      if (text[pos] === '}') {
        pos++;
        return { kind: 'object', entries };
      }
      for (;;) {
        skip();
        if (pos >= text.length) fail('unexpectedEnd');
        if (text[pos] !== '"') fail('expectedKey', pos, text[pos]);
        const rawKey = string();
        skip();
        if (pos >= text.length) fail('unexpectedEnd');
        if (text[pos] !== ':') fail('expectedColon', pos, text[pos]);
        pos++;
        entries.push({ rawKey, key: JSON.parse(rawKey) as string, value: value(depth + 1) });
        skip();
        if (pos >= text.length) fail('unexpectedEnd');
        if (text[pos] === '}') {
          pos++;
          return { kind: 'object', entries };
        }
        if (text[pos] !== ',') fail('expectedCommaOrBrace', pos, text[pos]);
        const comma = pos;
        pos++;
        skip();
        if (text[pos] === '}') {
          if (!lenient) fail('trailingComma', comma);
          pos++;
          return { kind: 'object', entries };
        }
      }
    }

    if (c === '[') {
      pos++;
      const items: JsonNode[] = [];
      skip();
      if (text[pos] === ']') {
        pos++;
        return { kind: 'array', items };
      }
      for (;;) {
        items.push(value(depth + 1));
        skip();
        if (pos >= text.length) fail('unexpectedEnd');
        if (text[pos] === ']') {
          pos++;
          return { kind: 'array', items };
        }
        if (text[pos] !== ',') fail('expectedCommaOrBracket', pos, text[pos]);
        const comma = pos;
        pos++;
        skip();
        if (text[pos] === ']') {
          if (!lenient) fail('trailingComma', comma);
          pos++;
          return { kind: 'array', items };
        }
      }
    }

    if (c === '"') return { kind: 'string', raw: string() };

    if (c === '-' || (c >= '0' && c <= '9')) {
      NUMBER.lastIndex = pos;
      const m = NUMBER.exec(text);
      if (!m) fail('badNumber');
      const raw = m[0];
      const after = text[pos + raw.length];
      // `01`, `1.`, `1e`: the regex stopped early on something a number cannot hold.
      if (after !== undefined && /[0-9.eE+-]/.test(after)) fail('badNumber');
      pos += raw.length;
      return { kind: 'number', raw };
    }

    for (const [word, node] of [
      ['true', { kind: 'boolean', value: true }],
      ['false', { kind: 'boolean', value: false }],
      ['null', { kind: 'null' }],
    ] as const) {
      if (text.startsWith(word, pos)) {
        pos += word.length;
        return node;
      }
    }

    return fail('unexpectedChar', pos, String.fromCodePoint(text.codePointAt(pos) ?? 0));
  };

  try {
    skip();
    if (pos >= text.length) fail('empty');
    const node = value(0);
    skip();
    if (pos < text.length) fail('extraContent');
    return { ok: true, node };
  } catch (e) {
    if (!(e instanceof Failure)) throw e;
    return { ok: false, error: { code: e.code, offset: e.offset, ...locate(text, e.offset), found: e.found } };
  }
}

export type Indent = '2' | '4' | 'tab';
export const INDENTS: Indent[] = ['2', '4', 'tab'];

export interface PrintOptions {
  /** `null` prints on one line, with no spaces (minified). */
  indent: Indent | null;
  sortKeys: boolean;
}

const compareKeys = (a: JsonEntry, b: JsonEntry) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

export function printJson(node: JsonNode, options: PrintOptions): string {
  const unit = options.indent === null ? '' : options.indent === 'tab' ? '\t' : ' '.repeat(Number(options.indent));
  const pretty = options.indent !== null;
  const out: string[] = [];

  const write = (n: JsonNode, level: number) => {
    switch (n.kind) {
      case 'string':
      case 'number':
        out.push(n.raw);
        return;
      case 'boolean':
        out.push(n.value ? 'true' : 'false');
        return;
      case 'null':
        out.push('null');
        return;
      case 'array':
      case 'object': {
        const children = n.kind === 'array' ? n.items : options.sortKeys ? [...n.entries].sort(compareKeys) : n.entries;
        const [open, close] = n.kind === 'array' ? ['[', ']'] : ['{', '}'];
        if (children.length === 0) {
          out.push(open, close);
          return;
        }
        const inner = pretty ? `\n${unit.repeat(level + 1)}` : '';
        out.push(open);
        children.forEach((child, i) => {
          if (i > 0) out.push(',');
          out.push(inner);
          if ('rawKey' in child) {
            out.push(child.rawKey, pretty ? ': ' : ':');
            write(child.value, level + 1);
          } else {
            write(child, level + 1);
          }
        });
        out.push(pretty ? `\n${unit.repeat(level)}` : '', close);
      }
    }
  };

  write(node, 0);
  return out.join('');
}

/** Keys of an object or items of an array; 0 for a plain value. */
export function childCount(node: JsonNode): number {
  return node.kind === 'object' ? node.entries.length : node.kind === 'array' ? node.items.length : 0;
}
