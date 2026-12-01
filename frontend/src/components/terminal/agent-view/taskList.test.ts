/**
 * Tests for the agent view's task list (`taskList.ts`).
 *
 *     node src/components/terminal/agent-view/taskList.test.ts
 */
import { taskLabel, taskListOf } from './taskList.ts';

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

function equal(actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`expected ${e}, got ${a}`);
}

let seq = 0;
const msg = (role: 'user' | 'assistant', parts: unknown[]) =>
  ({ id: `m${++seq}`, role, timestamp: '2026-12-01T10:00:00Z', parts, isSidechain: false }) as never;
const call = (toolId: string, name: string, input: unknown) => ({ type: 'tool-call', toolId, name, input });
const result = (toolId: string, output: string, isError = false) => ({ type: 'tool-result', toolId, output, isError });

test('TaskCreate adds, TaskUpdate moves and deletes', () => {
  const items = taskListOf([
    msg('assistant', [
      call('a', 'TaskCreate', { subject: 'Read the code', description: 'all of it', activeForm: 'Reading the code' }),
      call('b', 'TaskCreate', { subject: 'Fix the bug' }),
      call('c', 'TaskCreate', { subject: 'Drop me' }),
    ]),
    msg('user', [
      result('a', 'Task #1 created successfully: Read the code'),
      result('b', 'Task #2 created successfully: Fix the bug'),
      result('c', 'Task #3 created successfully: Drop me'),
    ]),
    msg('assistant', [
      call('d', 'TaskUpdate', { taskId: '1', status: 'completed' }),
      call('e', 'TaskUpdate', { task_id: '2', status: 'in_progress', activeForm: 'Fixing the bug', addBlockedBy: ['1'] }),
      call('f', 'TaskUpdate', { taskId: '3', status: 'deleted' }),
    ]),
    msg('user', [result('d', 'Updated task #1 status'), result('e', 'Updated task #2 status'), result('f', 'Updated task #3 status')]),
  ]);
  equal(
    items.map((t) => [t.id, t.status, taskLabel(t), t.blockedBy]),
    [
      ['1', 'completed', 'Read the code', []],
      ['2', 'in_progress', 'Fixing the bug', ['1']],
    ]
  );
});

test('a task shows before its result gives it an id', () => {
  const items = taskListOf([msg('assistant', [call('a', 'TaskCreate', { subject: 'Plan' })])]);
  equal(items.map((t) => [t.id, t.subject]), [['a', 'Plan']]);
});

test('TodoWrite replaces the list; a failed call changes nothing', () => {
  const items = taskListOf([
    msg('assistant', [call('a', 'TodoWrite', { todos: [{ content: 'One', status: 'completed', activeForm: 'Doing one' }, { content: 'Two', status: 'in_progress', activeForm: 'Doing two' }] })]),
    msg('user', [result('a', 'ok')]),
    msg('assistant', [call('b', 'TodoWrite', { todos: [] })]),
    msg('user', [result('b', 'boom', true)]),
  ]);
  equal(items.map((t) => [t.status, taskLabel(t)]), [['completed', 'One'], ['in_progress', 'Doing two']]);
});

if (failures.length > 0) {
  console.error(`${failures.length} failed, ${passed} passed\n\n${failures.join('\n\n')}`);
  throw new Error(`${failures.length} test(s) failed`);
}
console.log(`taskList: ${passed} passed`);
