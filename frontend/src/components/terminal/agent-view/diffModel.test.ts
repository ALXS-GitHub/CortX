/**
 * Tests for the Changes pane's diff reading (`diffModel.ts`).
 *
 *     node src/components/terminal/agent-view/diffModel.test.ts
 */
import { parseUnifiedDiff, reviewPrompt } from './diffModel.ts';

let passed = 0;
const failures: string[] = [];
function equal(name: string, actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed++;
  else failures.push(`${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

const diff = `diff --git a/a.ts b/a.ts
index 1..2 100644
--- a/a.ts
+++ b/a.ts
@@ -1,3 +1,3 @@ function f() {
 one
-two
+deux
 three
\\ No newline at end of file
`;
const parsed = parseUnifiedDiff(diff);
equal('one hunk', parsed.hunks.length, 1);
equal('its header', parsed.hunks[0].header, 'function f() {');
equal(
  'numbered lines',
  parsed.hunks[0].lines.map((l) => [l.kind, l.oldNo, l.newNo, l.text]),
  [
    ['ctx', 1, 1, 'one'],
    ['del', 2, null, 'two'],
    ['add', null, 2, 'deux'],
    ['ctx', 3, 3, 'three'],
  ]
);
equal('binary', parseUnifiedDiff('diff --git a/x.png b/x.png\nBinary files a/x.png and b/x.png differ\n').binary, true);
equal(
  'review prompt',
  reviewPrompt([{ path: 'a.ts', where: 'L2', code: 'deux', text: 'English please' }]),
  'Here are my review comments on the current changes. Please address each one:\n\na.ts:\n- L2 `deux` — English please'
);

if (failures.length > 0) throw new Error(failures.join('\n'));
console.log(`diffModel: ${passed} passed`);
