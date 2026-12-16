/**
 * Tests for the file logos of the agent's answers (`fileIcons.ts`).
 *
 *     node src/components/terminal/agent-view/fileIcons.test.ts
 */
import { fileIconFor, fileIconId } from './fileIcons.ts';

let passed = 0;
const failures: string[] = [];
function equal(text: string, expected: string | null) {
  const actual = fileIconId(text);
  if (actual === expected) passed++;
  else failures.push(`${JSON.stringify(text)}: expected ${expected}, got ${actual}`);
}

// Names and paths, with a position or a drive.
equal('main.py', 'python');
equal('src/app/page.tsx', 'react_ts');
equal('src/lib/store.ts:42', 'typescript');
equal('src/lib/store.ts:42:7', 'typescript');
equal('C:\\Users\\me\\notes.md', 'markdown');
equal('./config.json', 'json');
equal('Cargo.toml', 'rust');
equal('package.json', 'nodejs');
equal('Dockerfile', 'docker');
equal('.gitignore', 'git');
equal('.env.production', 'tune');
equal('assets/hero.png', 'image');
equal('logs/server.log', 'log');
equal('docs/notes.xyz', 'file');

// Code, sites, libraries, versions and plain words are no files.
equal('console.log', null);
equal('process.env', null);
equal('event.key', null);
equal('claude.ai', null);
equal('Node.js', null);
equal('Three.js', null);
equal('1.0.28', null);
equal('v1.2', null);
equal('foo()', null);
equal('npm run build', null);
equal('https://example.com/a.js', null);
equal('src/components/', null);
equal('src/components', null);
equal('README', null);
equal('docs/notes.1', null);

// A logo with a light twin carries both.
const toml = fileIconFor('pyproject.toml');
if (toml?.dark.startsWith('data:image/svg+xml') && toml.light === null) passed++;
else failures.push(`pyproject.toml: ${JSON.stringify(toml)?.slice(0, 80)}`);
const next = fileIconFor('next.config.ts');
if (next?.light?.startsWith('data:image/svg+xml')) passed++;
else failures.push(`next.config.ts light twin: ${JSON.stringify(next)?.slice(0, 80)}`);

if (failures.length > 0) {
  console.error(`${failures.length} failed, ${passed} passed\n\n${failures.join('\n')}`);
  throw new Error(`${failures.length} test(s) failed`);
}
console.log(`fileIcons: ${passed} passed`);
