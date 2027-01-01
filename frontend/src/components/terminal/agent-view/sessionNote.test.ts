/**
 * Tests for CortX's notes to the orchestrator (`sessionNote.ts`).
 *
 *     node src/components/terminal/agent-view/sessionNote.test.ts
 */
import { sessionNotes } from './sessionNote.ts';

let passed = 0;
const failures: string[] = [];
function equal(name: string, actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed++;
  else failures.push(`${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

equal('yours', sessionNotes('Lance les tests'), null);
equal('the mark elsewhere', sessionNotes('Dis [CortX] à voix haute'), null);
equal(
  'a session has finished',
  sessionNotes('[CortX] The session "alxs-minecraft-mods" (5a2d) has finished its turn. Its last message: Parfait, amuse-toi bien !'),
  [{ kind: 'finished', title: 'alxs-minecraft-mods', reply: 'Parfait, amuse-toi bien !' }]
);
equal(
  'several at once',
  sessionNotes(
    '[CortX] The session "A (b)" (1) has finished its turn. Its last message: (no text)\n[CortX] The session "C" (2) has stopped: it needs the person to answer it in CortX.\n[CortX] Something else.'
  ),
  [
    { kind: 'finished', title: 'A (b)', reply: '' },
    { kind: 'needs-you', title: 'C' },
    { kind: 'other', text: 'Something else.' },
  ]
);

if (failures.length > 0) throw new Error(failures.join('\n'));
console.log(`sessionNote: ${passed} passed`);
