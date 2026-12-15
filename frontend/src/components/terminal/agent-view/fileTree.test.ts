/**
 * Tests for the workspace's Files tab (`fileTree.ts`) and its tabs (`sideArea.ts`).
 *
 *     node src/components/terminal/agent-view/fileTree.test.ts
 */
import { buildTree, filterFiles, joinRoot, parentsOf, relativeTo, visibleRows } from './fileTree.ts';
import { paneSide, withTab, withoutTab } from './sideArea.ts';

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
  equal(actual: unknown, expected: unknown) {
    const a = JSON.stringify(actual);
    const e = JSON.stringify(expected);
    if (a !== e) throw new Error(`expected ${e}, got ${a}`);
  },
};

const FILES = ['README.md', 'src/main.ts', 'src/lib/a.ts', 'src/lib/b10.ts', 'src/lib/b9.ts', 'docs/guide.md', '.gitignore'];

test('the tree: folders first, names sorted as a person would', () => {
  const tree = buildTree(FILES);
  assert.equal(
    tree.map((n) => n.name),
    ['docs', 'src', '.gitignore', 'README.md'],
  );
  const src = tree.find((n) => n.name === 'src')!;
  assert.equal(
    src.children.map((n) => n.path),
    ['src/lib', 'src/main.ts'],
  );
  assert.equal(
    src.children[0].children.map((n) => n.name),
    ['a.ts', 'b9.ts', 'b10.ts'],
  );
});

test('only the open folders show their files', () => {
  const tree = buildTree(FILES);
  assert.equal(visibleRows(tree, new Set()).length, 4);
  const rows = visibleRows(tree, new Set(['src', 'src/lib']));
  assert.equal(
    rows.map((r) => `${r.depth}:${r.node.name}`),
    ['0:docs', '0:src', '1:lib', '2:a.ts', '2:b9.ts', '2:b10.ts', '1:main.ts', '0:.gitignore', '0:README.md'],
  );
});

test('the filter: every word, names before folders', () => {
  assert.equal(filterFiles(FILES, ''), []);
  assert.equal(filterFiles(FILES, 'lib'), ['src/lib/a.ts', 'src/lib/b9.ts', 'src/lib/b10.ts']);
  assert.equal(filterFiles(['guide/main.md', 'src/guide.md'], 'guide'), ['src/guide.md', 'guide/main.md']);
  assert.equal(filterFiles(FILES, 'src b9'), ['src/lib/b9.ts']);
  assert.equal(filterFiles(FILES, 'nothing'), []);
});

test('paths: parents, absolute and back', () => {
  assert.equal(parentsOf('src/lib/a.ts'), ['src', 'src/lib']);
  assert.equal(parentsOf('README.md'), []);
  assert.equal(joinRoot('/Users/me/app', 'src/a.ts'), '/Users/me/app/src/a.ts');
  assert.equal(joinRoot('/Users/me/app/', 'src/a.ts'), '/Users/me/app/src/a.ts');
  assert.equal(joinRoot('C:\\dev\\app', 'src/a.ts'), 'C:\\dev\\app\\src\\a.ts');
  assert.equal(relativeTo('/Users/me/app', '/Users/me/app/src/a.ts'), 'src/a.ts');
  assert.equal(relativeTo('/Users/me/app', '/Users/me/apple/a.ts'), null);
  assert.equal(relativeTo('/Users/me/app', '/Users/me/app'), null);
  assert.equal(relativeTo('C:\\dev\\app', 'c:\\dev\\app\\src\\a.ts'), 'src/a.ts');
});

test('workspace tabs: added after the active one, closed to a neighbour', () => {
  let p = paneSide('test');
  p = withTab(p, { id: 'changes', kind: 'changes' });
  p = withTab(p, { id: 'files', kind: 'files' });
  p = withTab({ ...p, active: 'changes' }, { id: 'chat', kind: 'chat' });
  assert.equal(
    p.tabs.map((x) => x.id),
    ['changes', 'chat', 'files'],
  );
  assert.equal([p.active, p.work], ['chat', true]);
  // Open again: shown, not added twice.
  p = withTab(p, { id: 'changes', kind: 'changes' });
  assert.equal([p.tabs.length, p.active], [3, 'changes']);
  p = withoutTab(p, 'changes');
  assert.equal([p.active, p.work], ['chat', true]);
  p = withoutTab(withoutTab(p, 'chat'), 'files');
  assert.equal([p.tabs.length, p.active, p.work], [0, null, false]);
});

if (failures.length > 0) {
  console.error(`${failures.length} failed, ${passed} passed\n\n${failures.join('\n\n')}`);
  throw new Error(`${failures.length} test(s) failed`);
}
console.log(`fileTree: ${passed} passed`);
