/**
 * Tests for the view's own commands (`viewCommands.ts`) and their routing (`slashCommands.ts`).
 *
 *     node src/components/terminal/agent-view/viewCommands.test.ts
 */
import { copyIndex, isAbsoluteDir, lastAnswer, statusLines } from './viewCommands.ts';
import { allCommands, unavailableCommand, viewCommand } from './slashCommands.ts';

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

test('the commands Claude Code does not run here go to a panel, an action, or its terminal', () => {
  assert.equal(viewCommand('/login'), { kind: 'panel', panel: 'account', arg: '' });
  assert.equal(viewCommand('/logout'), { kind: 'panel', panel: 'account', arg: '' });
  assert.equal(viewCommand('/status'), { kind: 'panel', panel: 'account', arg: '' });
  assert.equal(viewCommand('/help'), { kind: 'panel', panel: 'help', arg: '' });
  assert.equal(viewCommand('/rewind'), { kind: 'panel', panel: 'rewind', arg: '' });
  assert.equal(viewCommand('/copy 2'), { kind: 'action', action: 'copy', arg: '2' });
  assert.equal(viewCommand('/plan fix the login page'), { kind: 'action', action: 'plan', arg: 'fix the login page' });
  assert.equal(viewCommand('/add-dir /Users/me/other'), { kind: 'action', action: 'add-dir', arg: '/Users/me/other' });
  assert.equal(viewCommand('/exit'), { kind: 'action', action: 'exit', arg: '' });
  assert.equal(viewCommand('/bashes'), { kind: 'action', action: 'tasks', arg: '' });
  assert.equal(viewCommand('/vim'), { kind: 'terminal', name: 'vim', arg: '' });
  assert.equal(viewCommand('/terminal-setup'), { kind: 'terminal', name: 'terminal-setup', arg: '' });
  // Sent as typed: Claude Code runs them in this mode.
  assert.equal(viewCommand('/compact keep the API notes'), null);
  assert.equal(viewCommand('/my-skill'), null);
  assert.equal(viewCommand('hello /vim'), null);
  // A skill of yours named like a terminal screen is yours: sent.
  assert.equal(viewCommand('/doctor', ['doctor']), null);
  // Unless Claude Code says only its terminal has it.
  assert.equal(viewCommand('/doctor', ['doctor'], ['doctor']), { kind: 'terminal', name: 'doctor', arg: '' });
  assert.equal(viewCommand('/new-screen', [], ['new-screen']), { kind: 'terminal', name: 'new-screen', arg: '' });
});

test('the / list has them all, each once, marked', () => {
  const items = allCommands([{ name: 'doctor', description: 'Check things' }], ['doctor', 'color'], ['color']);
  const names = items.map((i) => i.name);
  for (const n of ['login', 'logout', 'status', 'help', 'rewind', 'export', 'copy', 'plan', 'add-dir', 'exit', 'vim', 'ide', 'color']) {
    if (!names.includes(n)) throw new Error(`/${n} missing`);
  }
  assert.equal(names.length, new Set(names).size);
  assert.equal(items.find((i) => i.name === 'color')?.run, 'terminal');
  assert.equal(items.find((i) => i.name === 'export')?.run, 'action');
  assert.equal(items.find((i) => i.name === 'login')?.panel, 'account');
  // Announced, not terminal-only: Claude Code's own (a skill), sent.
  assert.equal(items.find((i) => i.name === 'doctor')?.run, undefined);
});

test("Claude Code's refusal names the command", () => {
  assert.equal(unavailableCommand("/vim isn't available in this environment."), 'vim');
  assert.equal(unavailableCommand('/login isn’t available in this environment'), 'login');
  assert.equal(unavailableCommand('Sure, /vim is a command.'), null);
});

test('/copy takes the answer n back, its text only', () => {
  const turns = [
    { kind: 'user', id: 'u1', timestamp: '', text: 'hi', pictures: [], images: 0, command: null },
    { kind: 'assistant', id: 'a1', timestamp: '', blocks: [{ kind: 'text', key: 'k', text: 'First answer' }] },
    { kind: 'user', id: 'u2', timestamp: '', text: 'more', pictures: [], images: 0, command: null },
    { kind: 'assistant', id: 'a2', timestamp: '', blocks: [{ kind: 'text', key: 'k1', text: 'Second' }, { kind: 'tools', key: 'k2' }, { kind: 'text', key: 'k3', text: 'answer' }] },
  ] as never;
  assert.equal(lastAnswer(turns), 'Second\n\nanswer');
  assert.equal(lastAnswer(turns, 2), 'First answer');
  assert.equal(lastAnswer(turns, 3), null);
  assert.equal(copyIndex('2'), 2);
  assert.equal(copyIndex(''), 1);
  assert.equal(copyIndex('x'), 1);
});

test('/add-dir takes absolute folders', () => {
  assert.equal(isAbsoluteDir('/Users/me/x'), true);
  assert.equal(isAbsoluteDir('C:\\dev\\x'), true);
  assert.equal(isAbsoluteDir('dev/x'), false);
  assert.equal(isAbsoluteDir('~/dev'), false);
});

test('the sign-in, line by line', () => {
  assert.equal(statusLines('Login method: Claude Max account\nOrganization: Example\n\nEmail: someone@example.com\nno colon here'), [
    ['Login method', 'Claude Max account'],
    ['Organization', 'Example'],
    ['Email', 'someone@example.com'],
  ]);
});

if (failures.length > 0) {
  console.error(`${failures.length} failed, ${passed} passed\n\n${failures.join('\n\n')}`);
  throw new Error(`${failures.length} test(s) failed`);
}
console.log(`viewCommands: ${passed} passed`);
