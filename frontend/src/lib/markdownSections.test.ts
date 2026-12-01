/**
 * Tests for the Info view's Markdown cutting (`markdownSections.ts`).
 *
 *     node src/lib/markdownSections.test.ts
 */
import { searchSections, splitSections } from './markdownSections.ts';

let passed = 0;
const failures: string[] = [];
function equal(name: string, actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed++;
  else failures.push(`${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

const doc = splitSections(`# CortX guide

Welcome.

## Getting started
Install it.

\`\`\`md
## not a section
\`\`\`

## Terminal
Tabs and splits.

## Terminal
Again.
`);
equal('title', doc.title, 'CortX guide');
equal('intro', doc.intro, 'Welcome.');
equal('sections', doc.sections.map((s) => [s.id, s.title]), [
  ['getting-started', 'Getting started'],
  ['terminal', 'Terminal'],
  ['terminal-2', 'Terminal'],
]);
equal('fenced heading kept in the body', doc.sections[0].body.includes('## not a section'), true);
equal('search', searchSections(doc.sections, 'TABS splits').map((s) => s.id), ['terminal']);
equal('changelog versions', splitSections('# Changelog\n\n## 0.17.1 — 2026-11-28\n### Fixed\n- x').sections[0].title, '0.17.1 — 2026-11-28');

if (failures.length > 0) throw new Error(failures.join('\n'));
console.log(`markdownSections: ${passed} passed`);
