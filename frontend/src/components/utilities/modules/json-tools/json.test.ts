/**
 * Tests for the JSON utility's parser and printer.
 *
 *     bun run test      (node --test "src/**\/*.test.ts")
 */
import { childCount, parseJson, printJson, type JsonNode, type PrintOptions } from './json.ts';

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
  console.log(`json-tools: ${passed} passed, ${failures.length} failed`);
  if (failures.length) {
    for (const f of failures) console.log(`  x ${f}`);
    throw new Error(`${failures.length} json-tools test(s) failed`);
  }
}

function node(text: string, lenient = false): JsonNode {
  const result = parseJson(text, { lenient });
  if (!result.ok) throw new Error(`parse failed: ${JSON.stringify(result.error)}`);
  return result.node;
}

const format = (text: string, options: Partial<PrintOptions> = {}, lenient = false) =>
  printJson(node(text, lenient), { indent: '2', sortKeys: false, ...options });

const errorOf = (text: string, lenient = false) => {
  const result = parseJson(text, { lenient });
  return result.ok ? null : result.error;
};

test('formats with 2, 4 or tab indent, and minifies', () => {
  const src = '{"name":"Sample","tags":["a","b"],"nested":{"x":1,"y":[]},"empty":{}}';
  assert.deepEqual(
    format(src),
    '{\n  "name": "Sample",\n  "tags": [\n    "a",\n    "b"\n  ],\n  "nested": {\n    "x": 1,\n    "y": []\n  },\n  "empty": {}\n}',
  );
  assert.deepEqual(format('[1,[2]]', { indent: '4' }), '[\n    1,\n    [\n        2\n    ]\n]');
  assert.deepEqual(format('{"a":1}', { indent: 'tab' }), '{\n\t"a": 1\n}');
  assert.deepEqual(format(' {\n "a" : [ 1 , true , null ] } ', { indent: null }), '{"a":[1,true,null]}');
  assert.deepEqual(format('"just a string"'), '"just a string"');
});

test('numbers, escapes and duplicate keys come out exactly as written', () => {
  assert.deepEqual(format('[12345678901234567890, 1.50, -0, 1e+400]', { indent: null }), '[12345678901234567890,1.50,-0,1e+400]');
  assert.deepEqual(format('{"k":"caf\\u00e9 \\"q\\" \\n"}', { indent: null }), '{"k":"caf\\u00e9 \\"q\\" \\n"}');
  assert.deepEqual(format('{"a":1,"a":2}', { indent: null }), '{"a":1,"a":2}');
  assert.deepEqual(format('{"__proto__":{"x":1}}', { indent: null }), '{"__proto__":{"x":1}}');
});

test('keys are sorted recursively, arrays keep their order', () => {
  assert.deepEqual(
    format('{"b":1,"a":{"d":[{"z":0,"y":0}],"c":2}}', { indent: null, sortKeys: true }),
    '{"a":{"c":2,"d":[{"y":0,"z":0}]},"b":1}',
  );
  assert.deepEqual(format('{"\\u0062":1,"a":2}', { indent: null, sortKeys: true }), '{"a":2,"\\u0062":1}', 'sorted by decoded key');
});

test('errors carry a line, a column and a reason', () => {
  assert.deepEqual(errorOf('{\n  "a": 1,\n  "b" 2\n}'), { code: 'expectedColon', offset: 18, line: 3, column: 7, found: '2' });
  assert.deepEqual(errorOf('[1, 2'), { code: 'unexpectedEnd', offset: 5, line: 1, column: 6 });
  assert.deepEqual(errorOf('{"a": tru}')?.code, 'unexpectedChar');
  assert.deepEqual(errorOf('{"a": tru}')?.found, 't');
  assert.deepEqual(errorOf("{'a': 1}")?.code, 'expectedKey');
  assert.deepEqual(errorOf('[1 2]')?.code, 'expectedCommaOrBracket');
  assert.deepEqual(errorOf('{"a":1 "b":2}')?.code, 'expectedCommaOrBrace');
  assert.deepEqual(errorOf('"open')?.code, 'unterminatedString');
  assert.deepEqual(errorOf('"tab\there"')?.code, 'controlChar');
  assert.deepEqual(errorOf('"\\q"')?.code, 'badEscape');
  assert.deepEqual(errorOf('"\\u12"')?.code, 'badEscape');
  assert.deepEqual(errorOf('01')?.code, 'badNumber');
  assert.deepEqual(errorOf('1.')?.code, 'badNumber');
  assert.deepEqual(errorOf('-')?.code, 'badNumber');
  assert.deepEqual(errorOf('{} {}')?.code, 'extraContent');
  assert.deepEqual(errorOf('   '), { code: 'empty', offset: 3, line: 1, column: 4 });
  assert.deepEqual(errorOf('NaN')?.code, 'unexpectedChar');
  assert.deepEqual(errorOf('['.repeat(2000) + ']'.repeat(2000))?.code, 'tooDeep');
});

test('comments and trailing commas: refused when strict, skipped when lenient', () => {
  const jsonc = '{\n  // the port\n  "port": 8080, /* inline */\n  "hosts": ["a", "b",],\n}\n';
  assert.deepEqual(errorOf(jsonc)?.code, 'comment');
  assert.deepEqual(errorOf(jsonc)?.line, 2);
  assert.deepEqual(errorOf('[1,]')?.code, 'trailingComma');
  assert.deepEqual(errorOf('[1,]')?.column, 3);
  assert.deepEqual(errorOf('{"a":1,}')?.code, 'trailingComma');
  assert.deepEqual(format(jsonc, { indent: null }, true), '{"port":8080,"hosts":["a","b"]}');
  assert.deepEqual(errorOf('/* never closed', true)?.code, 'unterminatedComment');
  assert.deepEqual(format('// only a comment\n42', { indent: null }, true), '42');
  assert.deepEqual(format('{"url":"https://example.com/*x*/"}', { indent: null }, true), '{"url":"https://example.com/*x*/"}', 'not a comment inside a string');
});

test('a byte-order mark is skipped', () => {
  assert.deepEqual(format('\ufeff{"a":1}', { indent: null }), '{"a":1}');
});

test('children are counted for the tree', () => {
  assert.deepEqual(childCount(node('{"a":1,"b":2}')), 2);
  assert.deepEqual(childCount(node('[1,2,3]')), 3);
  assert.deepEqual(childCount(node('7')), 0);
});

report();
