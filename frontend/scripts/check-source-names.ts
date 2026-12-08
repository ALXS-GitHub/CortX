/**
 * Guard: no two source files may have the same name but for its case and
 * extension (`BrowserSteps.tsx` beside `browserSteps.ts`).
 *
 * On Linux they are two files; on macOS and Windows, whose file systems
 * ignore case, `import './BrowserSteps'` may find the other one. Release
 * 1.0.21's macOS and Windows builds failed on exactly that, while Linux and
 * the tests passed.
 *
 * Run by `npm test`.
 */
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'src');

const clashes: string[] = [];
let count = 0;
function walk(dir: string) {
  const seen = new Map<string, string>();
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      walk(join(dir, entry.name));
      continue;
    }
    count++;
    // `foo.test.ts` and `foo.ts` are different modules: only the last extension goes.
    const key = entry.name.replace(/\.(tsx?|css|json|html)$/, '').toLowerCase();
    const other = seen.get(key);
    if (other && other !== entry.name) clashes.push(`${join(dir, other)} and ${entry.name}`);
    else seen.set(key, entry.name);
  }
}
walk(SRC);

if (clashes.length > 0) {
  console.error('check-source-names: names that differ only by case or extension (one file on macOS and Windows):');
  for (const c of clashes) console.error(`  ${c}`);
  process.exit(1);
}
console.log(`check-source-names: ${count} files, no clash`);
