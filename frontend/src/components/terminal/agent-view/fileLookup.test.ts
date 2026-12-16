/**
 * Tests for finding a file an answer names without a usable path (`fileLookup.ts`).
 *
 *     node src/components/terminal/agent-view/fileLookup.test.ts
 */
import { findFile, touchedFiles, type ProjectIndex } from './fileLookup.ts';

let passed = 0;
const failures: string[] = [];
function equal(name: string, actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed++;
  else failures.push(`${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

const project: ProjectIndex = {
  root: '/work/lumen',
  files: ['README.md', 'api/albums/albums.go', 'api/photos/README.md', 'deploy/k8s/service.yaml', 'web/src/App.tsx'],
  complete: true,
};
const touched = ['/work/lumen/api/albums/albums.go', '/tmp/out/report.patch', '/work/lumen/docs/a/notes.md', '/work/lumen/docs/b/notes.md'];

// The conversation's files first, wherever they are.
equal('touched, bare name', findFile('report.patch', touched, '/work/lumen', project), '/tmp/out/report.patch');
equal('touched, with a line', findFile('albums.go:12', touched, '/work/lumen', project), '/work/lumen/api/albums/albums.go');
equal('touched, ambiguous', findFile('notes.md', touched, '/work/lumen', project), null);
equal('touched, disambiguated by folder', findFile('a/notes.md', touched, '/work/lumen', project), '/work/lumen/docs/a/notes.md');

// Then the project, when only one file ends so.
equal('project, bare name', findFile('service.yaml', [], '/work/lumen', project), '/work/lumen/deploy/k8s/service.yaml');
equal('project, tail', findFile('k8s/service.yaml', [], '/work/lumen', project), '/work/lumen/deploy/k8s/service.yaml');
equal('project, two READMEs', findFile('README.md', [], '/work/lumen', project), null);
equal('project, nowhere', findFile('main.py', [], '/work/lumen', project), null);
equal('project cut short', findFile('service.yaml', [], '/work/lumen', { ...project, complete: false }), null);
equal('no partial names', findFile('vice.yaml', [], '/work/lumen', project), null);

// What is no name to look up.
equal('absolute', findFile('/etc/hosts', touched, '/work/lumen', project), null);
equal('home', findFile('~/x.md', touched, '/work/lumen', project), null);
equal('parent', findFile('../README.md', touched, '/work/lumen', project), null);
equal('folder', findFile('api/', touched, '/work/lumen', project), null);

// The files a conversation read or wrote.
const call = (name: string, input: unknown) => ({ role: 'assistant', parts: [{ type: 'tool-call', toolId: name, name, input }] });
equal(
  'touchedFiles',
  touchedFiles([call('Read', { file_path: '/a/x.ts' }), call('Edit', { file_path: '/a/x.ts' }), call('NotebookEdit', { notebook_path: '/a/n.ipynb' }), call('Bash', { command: 'ls /a/y.ts' })] as never),
  ['/a/x.ts', '/a/n.ipynb'],
);

if (failures.length > 0) {
  console.error(`${failures.length} failed, ${passed} passed\n\n${failures.join('\n')}`);
  throw new Error(`${failures.length} test(s) failed`);
}
console.log(`fileLookup: ${passed} passed`);
