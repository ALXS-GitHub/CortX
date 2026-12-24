/**
 * Tests for Bulk Rename: new names, clashes, what a drop collects, and the
 * two-pass rename (swaps, failures, undo) against an in-memory filesystem.
 *
 *     bun run test      (node --test "src/**\/*.test.ts")
 */
import {
  collectFiles,
  computeName,
  DEFAULT_RENAME_OPTIONS,
  diffNames,
  executeRenames,
  isValidName,
  joinPath,
  planRenames,
  reverseOps,
  splitName,
  splitPath,
  trimSeparators,
  buildMatcher,
  type RenameFs,
  type RenameItem,
  type RenameOptions,
} from './plan.ts';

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
  console.log(`bulk-rename: ${passed} passed, ${failures.length} failed`);
  if (failures.length) {
    for (const f of failures) console.log(`  x ${f}`);
    throw new Error(`${failures.length} bulk-rename test(s) failed`);
  }
}

const opts = (patch: Partial<RenameOptions>): RenameOptions => ({ ...DEFAULT_RENAME_OPTIONS, ...patch });
const rename = (name: string, patch: Partial<RenameOptions>, index = 0) => {
  const o = opts(patch);
  const matcher = buildMatcher(o);
  if (matcher && !(matcher instanceof RegExp)) throw new Error(matcher.error);
  return computeName(name, index, o, matcher);
};

test('paths and names are split the way file managers do', () => {
  assert.deepEqual(splitPath('/home/sam/Photos/a.jpg'), { dir: '/home/sam/Photos', name: 'a.jpg' });
  assert.deepEqual(splitPath('C:\\Users\\sam\\a.jpg'), { dir: 'C:\\Users\\sam', name: 'a.jpg' });
  assert.deepEqual(splitPath('C:\\a.jpg'), { dir: 'C:\\', name: 'a.jpg' });
  assert.deepEqual(splitPath('/a.jpg'), { dir: '/', name: 'a.jpg' });
  assert.deepEqual(joinPath('C:\\Users', 'a.jpg'), 'C:\\Users\\a.jpg');
  assert.deepEqual(joinPath('/tmp', 'a.jpg'), '/tmp/a.jpg');
  assert.deepEqual(joinPath('/', 'a.jpg'), '/a.jpg');
  assert.deepEqual(trimSeparators('/home/sam/'), '/home/sam');
  assert.deepEqual(trimSeparators('/'), '/');
  assert.deepEqual(trimSeparators('C:\\'), 'C:\\');
  assert.deepEqual(trimSeparators('C:\\Users\\'), 'C:\\Users');
  assert.deepEqual(splitName('archive.tar.gz'), { stem: 'archive.tar', ext: 'gz' });
  assert.deepEqual(splitName('.env'), { stem: '.env', ext: null });
  assert.deepEqual(splitName('README'), { stem: 'README', ext: null });
});

test('search and replace: plain, case, first or all, regex', () => {
  assert.deepEqual(rename('IMG_001 img.jpg', { search: 'img', replace: 'Photo' }), 'Photo_001 Photo.jpg');
  assert.deepEqual(rename('IMG_001 img.jpg', { search: 'img', replace: 'Photo', caseSensitive: true }), 'IMG_001 Photo.jpg');
  assert.deepEqual(rename('a-a-a.txt', { search: 'a', replace: 'b', matchAll: false }), 'b-a-a.txt');
  assert.deepEqual(rename('a.b.txt', { search: '.', replace: '_' }), 'a_b.txt', 'a plain dot is literal');
  assert.deepEqual(rename('cost $5.txt', { search: '5', replace: '$&$1' }), 'cost $$&$1.txt', 'plain replacement is literal');
  assert.deepEqual(rename('2024-03-05 notes.md', { search: '(\\d+)-(\\d+)-(\\d+)', replace: '$3.$2.$1', regex: true }), '05.03.2024 notes.md');
  assert.deepEqual(buildMatcher(opts({ search: '(', regex: true })) instanceof RegExp, false);
});

test('scope: name only, extension only, or both', () => {
  assert.deepEqual(rename('jpg.jpg', { search: 'jpg', replace: 'png' }), 'png.jpg');
  assert.deepEqual(rename('jpg.jpg', { search: 'jpg', replace: 'png', scope: 'ext' }), 'jpg.png');
  assert.deepEqual(rename('jpg.jpg', { search: 'jpg', replace: 'png', scope: 'both' }), 'png.png');
  assert.deepEqual(rename('README', { replace: 'md', scope: 'ext' }), 'README.md', 'adds an extension');
  assert.deepEqual(rename('notes.txt', { search: 'txt', replace: '', scope: 'ext' }), 'notes', 'removes it');
});

test('case transforms and numbering', () => {
  assert.deepEqual(rename('My FILE name.TXT', { transform: 'lower' }), 'my file name.TXT');
  assert.deepEqual(rename('My FILE name.txt', { transform: 'upper', scope: 'both' }), 'MY FILE NAME.TXT');
  assert.deepEqual(rename('my file-name_été.txt', { transform: 'title' }), 'My File-Name_Été.txt');
  assert.deepEqual(rename('IMG_4821.jpg', { replace: 'Trip ${n}', numberStart: 1, numberPad: 3 }, 4), 'Trip 005.jpg');
  assert.deepEqual(rename('IMG_4821.jpg', { search: 'IMG_\\d+', regex: true, replace: 'pic-${n}' }, 0), 'pic-1.jpg');
  assert.deepEqual(rename('a.txt', {}), 'a.txt', 'no options, no change');
});

test('names files cannot hold are refused', () => {
  assert.deepEqual(isValidName('ok name.txt', false), true);
  assert.deepEqual(isValidName('', false), false);
  assert.deepEqual(isValidName('a/b', false), false);
  assert.deepEqual(isValidName('a:b', false), false);
  assert.deepEqual(isValidName('a\u0001b', false), false);
  assert.deepEqual(isValidName('..', false), false);
  assert.deepEqual(isValidName('trailing.', false), true);
  assert.deepEqual(isValidName('trailing.', true), false);
  assert.deepEqual(isValidName('CON.txt', true), false);
  assert.deepEqual(isValidName('icon.txt', true), true);
});

const items = (dir: string, ...names: string[]): RenameItem[] => names.map((name) => ({ dir, name }));

test('clashes: two files to one name, or a name already in the folder', () => {
  const plan = planRenames(
    items('/d', 'a1.txt', 'a2.txt', 'b.txt'),
    new Map([['/d', ['a1.txt', 'a2.txt', 'b.txt', 'keep.txt']]]),
    opts({ search: '\\d', regex: true, replace: '' }),
  );
  if (!plan.ok) throw new Error(plan.error);
  assert.deepEqual(plan.rows.map((r) => [r.newName, r.status]), [
    ['a.txt', 'duplicate'],
    ['a.txt', 'duplicate'],
    ['b.txt', 'unchanged'],
  ]);
  assert.deepEqual([plan.changed, plan.blocked], [0, 2]);

  const exists = planRenames(items('/d', 'x.txt'), new Map([['/d', ['x.txt', 'Keep.txt']]]), opts({ search: 'x', replace: 'keep' }));
  assert.deepEqual(exists.ok && exists.rows[0].status, 'exists', 'case-insensitive clash');

  const invalid = planRenames(items('/d', 'x.txt'), new Map(), opts({ search: 'x', replace: 'a/b' }));
  assert.deepEqual(invalid.ok && invalid.rows[0].status, 'invalid');

  const badRegex = planRenames(items('/d', 'x.txt'), new Map(), opts({ search: '[', regex: true }));
  assert.deepEqual(badRegex.ok, false);
});

test('a name freed by the batch, or a case-only change, is not a clash', () => {
  // 1 → 2 while 2 → 3: "2.txt" is taken now, but free once the batch runs.
  const chain = planRenames(
    items('/d', '1.txt', '2.txt'),
    new Map([['/d', ['1.txt', '2.txt']]]),
    opts({ replace: '${n}', numberStart: 2 }),
  );
  assert.deepEqual(chain.ok && chain.rows.map((r) => [r.newName, r.status]), [['2.txt', 'ok'], ['3.txt', 'ok']]);
  const caseOnly = planRenames(items('/d', 'Photo.JPG'), new Map([['/d', ['Photo.JPG']]]), opts({ transform: 'lower', scope: 'both' }));
  assert.deepEqual(caseOnly.ok && caseOnly.rows.map((r) => [r.newName, r.status]), [['photo.jpg', 'ok']]);
  // Same folder name in two folders is fine.
  const twoDirs = planRenames([...items('/a', 'x1.txt'), ...items('/b', 'x2.txt')], new Map(), opts({ search: '\\d', regex: true }));
  assert.deepEqual(twoDirs.ok && twoDirs.rows.map((r) => r.status), ['ok', 'ok']);
});

test('changed parts are found for highlighting', () => {
  assert.deepEqual(diffNames('IMG_001.jpg', 'Trip_001.jpg'), { prefix: '', removed: 'IMG', added: 'Trip', suffix: '_001.jpg' });
  assert.deepEqual(diffNames('aaa', 'aaa'), { prefix: 'aaa', removed: '', added: '', suffix: '' });
  assert.deepEqual(diffNames('ab', 'aXb'), { prefix: 'a', removed: '', added: 'X', suffix: 'b' });
});

/** An in-memory filesystem: folders hold names, files are their paths. */
function memoryFs(paths: string[], dirs: string[] = []) {
  const files = new Set(paths);
  const folders = new Set(dirs);
  const log: string[] = [];
  const fs: RenameFs & { readDir(path: string): Promise<{ name: string; isDirectory: boolean }[]> } = {
    async rename(from, to) {
      if (!files.has(from)) throw new Error(`missing ${from}`);
      if (to.includes('FAIL')) throw new Error('refused');
      files.delete(from);
      files.add(to);
      log.push(`${from} -> ${to}`);
    },
    async exists(path) {
      return files.has(path) || folders.has(path);
    },
    async readDir(path) {
      if (!folders.has(path)) throw new Error('not a folder');
      const prefix = `${path}/`;
      const children = [...files, ...folders].filter((p) => p.startsWith(prefix) && !p.slice(prefix.length).includes('/'));
      return children.map((p) => ({ name: p.slice(prefix.length), isDirectory: folders.has(p) }));
    },
  };
  return { fs, files, log };
}

const op = (from: string, to: string, i: number) => ({ from, to, temp: `${from}.tmp${i}` });

test('a swap goes through temporary names', async () => {
  const { fs, files } = memoryFs(['/d/a', '/d/b']);
  const outcome = await executeRenames([op('/d/a', '/d/b', 0), op('/d/b', '/d/a', 1)], fs);
  assert.deepEqual(outcome.failed, undefined);
  assert.deepEqual(outcome.done.length, 2);
  assert.deepEqual([...files].sort(), ['/d/a', '/d/b']);
});

test('a chain a → b → c works, and Undo puts everything back', async () => {
  const { fs, files } = memoryFs(['/d/a', '/d/b']);
  const ops = [op('/d/a', '/d/b', 0), op('/d/b', '/d/c', 1)];
  const outcome = await executeRenames(ops, fs);
  assert.deepEqual([...files].sort(), ['/d/b', '/d/c']);
  const undo = await executeRenames(reverseOps(outcome.done, (o, i) => `${o.to}.undo${i}`), fs);
  assert.deepEqual(undo.failed, undefined);
  assert.deepEqual([...files].sort(), ['/d/a', '/d/b']);
});

test('an existing file is never replaced', async () => {
  const { fs, files } = memoryFs(['/d/a', '/d/taken']);
  const outcome = await executeRenames([op('/d/a', '/d/taken', 0)], fs);
  assert.deepEqual(outcome.done, []);
  assert.deepEqual(outcome.failed?.message, 'already exists: /d/taken');
  assert.deepEqual([...files].sort(), ['/d/a', '/d/taken']);
});

test('a failure halfway puts the batch back', async () => {
  const { fs, files } = memoryFs(['/d/a', '/d/b', '/d/c']);
  const outcome = await executeRenames([op('/d/a', '/d/b', 0), op('/d/b', '/d/c2', 1), op('/d/c', '/d/FAIL', 2)], fs);
  assert.deepEqual(outcome.done, []);
  assert.deepEqual(outcome.failed?.op.to, '/d/FAIL');
  assert.deepEqual([...files].sort(), ['/d/a', '/d/b', '/d/c']);
});

test('a drop collects files, folder contents and, if asked, subfolders', async () => {
  const { fs } = memoryFs(
    ['/p/loose.txt', '/p/other.txt', '/p/f/img10.jpg', '/p/f/img2.jpg', '/p/f/.DS_Store', '/p/f/sub/deep.jpg'],
    ['/p', '/p/f', '/p/f/sub'],
  );
  const flat = await collectFiles(['/p/loose.txt', '/p/f/'], false, fs);
  assert.deepEqual(flat.items.map((i) => `${i.dir}|${i.name}`), ['/p|loose.txt', '/p/f|img2.jpg', '/p/f|img10.jpg']);
  assert.deepEqual(flat.siblings.get('/p')?.sort(), ['f', 'loose.txt', 'other.txt']);
  assert.deepEqual(flat.truncated, false);

  const deep = await collectFiles(['/p/f'], true, fs);
  assert.deepEqual(deep.items.map((i) => i.name), ['img2.jpg', 'img10.jpg', 'deep.jpg']);

  const capped = await collectFiles(['/p/f'], true, fs, 2);
  assert.deepEqual([capped.items.length, capped.truncated], [2, true]);

  const twice = await collectFiles(['/p/f', '/p/f/img2.jpg'], false, fs);
  assert.deepEqual(twice.items.length, 2, 'no duplicates');
});

await report();
