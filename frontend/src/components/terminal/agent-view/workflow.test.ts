/**
 * Tests for the workflow approval card's reading of a script (`workflow.ts`).
 *
 *     node src/components/terminal/agent-view/workflow.test.ts
 */
import { workflowMeta } from './workflow.ts';

let passed = 0;
const failures: string[] = [];
function equal(name: string, actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed++;
  else failures.push(`${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

const script = `export const meta = {
  name: 'review-changes',
  description: "Review the diff, verify each finding",
  phases: [{ title: 'Review', detail: 'one agent per file' }, { title: 'Verify' }],
}
const x = { title: 'not a phase' }`;
equal('meta of a script', workflowMeta({ script }), {
  name: 'review-changes',
  description: 'Review the diff, verify each finding',
  phases: ['Review', 'Verify'],
});
equal('a saved workflow', workflowMeta({ name: 'nightly' }), { name: 'nightly', description: null, phases: [] });

if (failures.length > 0) throw new Error(failures.join('\n'));
console.log(`workflow: ${passed} passed`);
