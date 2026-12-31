/**
 * Tests for the agent view's conversation model (`conversationModel.ts`).
 *
 *     node src/components/terminal/agent-view/conversationModel.test.ts
 */
import { agentDirectoryOf, answerOf, buildTurns, editStats, peerMessageOf, recipientName, sessionMessageOf, stepLabel, stepsSummary, unreadBySubagent } from './conversationModel.ts';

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

let seq = 0;
const at = '2026-11-26T10:00:00Z';
const msg = (role: 'user' | 'assistant', parts: unknown[]) =>
  ({ id: `m${++seq}`, role, timestamp: at, parts, isSidechain: false }) as never;
const text = (t: string) => ({ type: 'text', text: t });
const call = (toolId: string, name: string, input: unknown) => ({ type: 'tool-call', toolId, name, input });
const result = (toolId: string, output = 'ok') => ({ type: 'tool-result', toolId, output, isError: false });

test('a pasted image keeps its place in the prompt, tied to its marker', () => {
  const img = (d: string) => ({ type: 'image', mediaType: 'image/png', data: d });
  const [turn] = buildTurns([
    msg('user', [text('look at [Image #2]'), img('A'), text(' and this [Image #5]'), img('B'), text(' here'), img('C')]),
  ]) as never as { text: string; pictures: unknown[]; placed: Record<number, number> }[];
  assert.equal(turn.text, 'look at [Image #2] and this [Image #5] here');
  assert.equal(turn.placed, { 2: 0, 5: 1 });
  assert.equal(turn.pictures.length, 3);
  // A marker with no image after it is left out.
  const [plain] = buildTurns([msg('user', [text('typed [Image #1] by hand')])]) as never as { text: string; placed?: unknown }[];
  assert.equal([plain.text, plain.placed], ['typed  by hand', undefined]);
});

test('one answer for everything the agent did until you spoke again', () => {
  const turns = buildTurns([
    msg('user', [text('fix the build')]),
    msg('assistant', [text('Looking.'), call('a', 'Read', { file_path: '/p/src/a.ts' })]),
    msg('user', [result('a')]),
    msg('assistant', [call('b', 'Read', { file_path: '/p/src/b.ts' })]),
    msg('user', [result('b')]),
    msg('assistant', [call('c', 'Edit', { file_path: '/p/src/a.ts', old_string: 'x', new_string: 'y\nz' })]),
    msg('user', [result('c')]),
    msg('assistant', [text('Done.')]),
  ]);
  assert.equal(turns.map((t) => t.kind), ['user', 'assistant']);
  const answer = turns[1] as Extract<(typeof turns)[number], { kind: 'assistant' }>;
  assert.equal(answer.blocks.map((b) => b.kind), ['text', 'steps', 'text']);
  const steps = answer.blocks[1] as { steps: { call: { toolId: string }; result: unknown }[] };
  assert.equal(steps.steps.map((s) => s.call.toolId), ['a', 'b', 'c']);
  assert.equal(steps.steps.every((s) => s.result !== null), true);
});

test("Claude Code's bookkeeping does not show; commands and interruptions do", () => {
  const turns = buildTurns([
    msg('user', [text('<local-command-caveat>Caveat</local-command-caveat>')]),
    msg('user', [text('<command-name>/model</command-name>\n<command-message>model</command-message>\n<command-args>opus</command-args>')]),
    msg('user', [text('<local-command-stdout>Set model to opus</local-command-stdout>')]),
    msg('user', [text('<system-reminder>be nice</system-reminder>')]),
    msg('user', [text('[Request interrupted by user]')]),
    msg('user', [text('look at [Image #1] please'), { type: 'attachment', description: 'image' }]),
  ]);
  assert.equal(turns.map((t) => t.kind), ['user', 'notice', 'notice', 'user']);
  assert.equal((turns[0] as { command: unknown }).command, { name: '/model', args: 'opus' });
  assert.equal((turns[1] as { text: string }).text, 'Set model to opus');
  assert.equal((turns[2] as { text: string }).text, 'Interrupted');
  assert.equal([(turns[3] as { text: string }).text, (turns[3] as { images: number }).images], ['look at  please', 1]);
});

test('the to-do list, the plan and a question are content, not steps', () => {
  const turns = buildTurns([
    msg('user', [text('go')]),
    msg('assistant', [call('t', 'TodoWrite', { todos: [{ content: 'A', status: 'completed' }, { content: 'B', status: 'in_progress', activeForm: 'Doing B' }] })]),
    msg('user', [result('t')]),
    msg('assistant', [call('q', 'AskUserQuestion', { questions: [{ question: 'Which DB?' }] })]),
    msg('user', [result('q', 'User has answered your questions: "Which DB?"="Postgres". You can now continue.')]),
    msg('assistant', [call('p', 'ExitPlanMode', { plan: '# Plan' })]),
  ]);
  const blocks = (turns[1] as { blocks: { kind: string }[] }).blocks;
  assert.equal(blocks.map((b) => b.kind), ['todos', 'question', 'plan']);
  assert.equal((blocks[1] as unknown as { answer: string }).answer, 'Postgres');
  assert.equal((blocks[2] as unknown as { result: unknown }).result, null);
});

test('step labels', () => {
  assert.equal(stepLabel(call('a', 'Read', { file_path: 'C:\\p\\x.ts' }) as never, true), { category: 'read', verb: 'Read', target: 'x.ts', mono: true });
  assert.equal(stepLabel(call('a', 'Bash', { command: 'npm test', description: 'Run the tests' }) as never, false).verb, 'Running');
  assert.equal(stepLabel(call('a', 'mcp__zorg__show_ticket', {}) as never, true).target, 'show_ticket · zorg');
});

test('steps summary', () => {
  const s = (id: string, name: string, input: unknown) => ({ call: call(id, name, input) as never, result: null });
  assert.equal(
    stepsSummary([
      s('1', 'Read', { file_path: 'a' }),
      s('2', 'Read', { file_path: 'b' }),
      s('3', 'Read', { file_path: 'a' }),
      s('4', 'Bash', { command: 'ls' }),
      s('5', 'Edit', { file_path: 'a' }),
    ]),
    'Read 2 files, ran a command, edited a file'
  );
  assert.equal(stepsSummary([s('1', 'Grep', { pattern: 'x' })]), 'Searched once');
});

test('edit stats and answers', () => {
  assert.equal(editStats(call('a', 'Edit', { old_string: 'a\nb', new_string: 'c' }) as never), { added: 1, removed: 2 });
  assert.equal(editStats(call('a', 'Read', {}) as never), null);
  assert.equal(answerOf('User has answered your questions: "A?"="x", "B?"="y". You can now continue.'), 'x · y');
});

test('a `!` command shows with its output, in one message or two', () => {
  const turns = buildTurns([
    msg('user', [text('<bash-input>ls</bash-input>\n<bash-stdout>a\nb\n</bash-stdout><bash-stderr></bash-stderr>')]),
    msg('user', [text('<bash-input>false</bash-input>')]),
    msg('user', [text('<bash-stdout></bash-stdout><bash-stderr>nope</bash-stderr>')]),
  ]) as { kind: string; command?: string; output?: unknown; running?: boolean }[];
  assert.equal(turns.map((t) => [t.kind, t.command, t.output, t.running]), [
    ['shell', 'ls', { stdout: 'a\nb', stderr: '' }, false],
    ['shell', 'false', { stdout: '', stderr: 'nope' }, false],
  ]);
});

test('a `!` command of the view runs until its output is in', () => {
  const turns = buildTurns([{ id: 'local:u1', role: 'user', timestamp: at, parts: [text('<bash-input>sleep 1</bash-input>')], isSidechain: false } as never]);
  assert.equal((turns[0] as { running?: boolean }).running, true);
});

test("Claude Code's notes for the model never show as your prompts", () => {
  const turns = buildTurns([
    msg('user', [text('Base directory for this skill: /Users/a/.claude/skills/dev-browser\n\n# Dev Browser')]),
    msg('user', [text('[Image: original 2298x1268, displayed at 2000x1104. Multiply coordinates by 1.15 to map to original image.]')]),
    msg('user', [text('Tool loaded.')]),
    msg('user', [text('Look at [Image: this one] please')]),
  ]) as { kind: string; text?: string }[];
  assert.equal(turns.map((t) => [t.kind, t.text]), [['user', 'Look at [Image: this one] please']]);
});

test("a sub-agent's report is its own turn, without Claude Code's frame", () => {
  const frame =
    '<agent-message from="a1b2c3d4">\n[Subagent hand-back] The text below is the final report of a subagent. The report follows:\n' +
    '  [harness: subagent output matched a pattern.]\n  \n  ## Findings\n  - one\n</agent-message>';
  assert.equal(peerMessageOf(frame), { from: 'a1b2c3d4', text: '## Findings\n- one', report: true });
  assert.equal(peerMessageOf('<agent-message from="x">\nAlmost done</agent-message>'), { from: 'x', text: 'Almost done', report: false });
  // Delivered inside a system reminder, it still shows as the report.
  const turns = buildTurns([msg('user', [text(`<system-reminder>\nAnother Claude session sent a message:\n${frame}\n</system-reminder>`)])]);
  assert.equal(turns.map((t) => t.kind), ['peer']);
});

test("a sub-agent's conversation: its task, the main agent's messages, its report", () => {
  const messages = [
    msg('user', [text('Write the guide')]),
    msg('user', [text('<system-reminder>\nYour final report is delivered through SubagentHandback.\n</system-reminder>')]),
    msg('assistant', [text('On it.'), call('t1', 'Read', { file_path: 'a.md' })]),
    msg('user', [result('t1')]),
    { ...(msg('user', [text('A placeholder exists now.')]) as object), origin: 'coordinator' } as never,
    msg('assistant', [call('h1', 'SubagentHandback', { message: '## Done' })]),
  ];
  const turns = buildTurns(messages, { subagent: { done: true } }) as { kind: string; role?: string; blocks?: { kind: string; text?: string }[] }[];
  assert.equal(turns.map((t) => (t.kind === 'brief' ? `brief:${t.role}` : t.kind)), ['brief:task', 'assistant', 'brief:message', 'assistant']);
  assert.equal(turns[3].blocks!.map((b) => [b.kind, b.text]), [['report', '## Done']]);
  // Without a hand-back, the last words of a finished sub-agent are its report.
  const plain = buildTurns([msg('user', [text('Look')]), msg('assistant', [text('Found it.')])], { subagent: { done: true } }) as { blocks?: { kind: string }[] }[];
  assert.equal(plain[1].blocks!.map((b) => b.kind), ['report']);
  // In the main conversation, nothing of this.
  assert.equal(buildTurns([msg('user', [text('Look')]), msg('assistant', [text('Found it.')])]).map((t) => t.kind), ['user', 'assistant']);
});

/** As Claude Code 2.1 writes it: a line before, the envelope, its advice after. */
const fromSession = (body: string, attrs = 'from="uds:/tmp/a.sock" from-name="seed-catalog" from-mode="prompting"') =>
  `Another Claude session sent a message:\n<cross-session-message ${attrs}>\n${body}\n</cross-session-message>\n\nThis came from another Claude session — not typed by your user.`;

test("another session's message is its own turn, without Claude Code's frame", () => {
  const seen = { from: 'uds:/tmp/a.sock', name: 'seed-catalog', text: 'The seeds arrived.\nMove them?' };
  assert.equal(sessionMessageOf(fromSession(seen.text)), seen);
  // Received while the agent worked: the envelope alone.
  assert.equal(sessionMessageOf('<cross-session-message from="uds:/tmp/a.sock">\nHi\n</cross-session-message>'), { from: 'uds:/tmp/a.sock', name: null, text: 'Hi' });
  // A prompt of yours that quotes one is still yours.
  assert.equal(sessionMessageOf(`Look at this:\n${fromSession('x')}`), null);
  const turns = buildTurns([msg('user', [text(fromSession(seen.text))]), msg('assistant', [text('Moved.')])]) as { kind: string; name?: string }[];
  assert.equal(turns.map((t) => t.kind), ['session', 'assistant']);
});

test('a message sent to another session shows on its own, under its name', () => {
  const sent = '{"success":true,"message":"“Done” → garden-planner (another Claude session on this machine; in that session\'s inbox)"}';
  const messages = [
    msg('user', [text(fromSession('The seeds arrived.'))]),
    msg('assistant', [call('s1', 'SendMessage', { to: 'uds:/tmp/a.sock', message: 'Done' })]),
    msg('user', [result('s1', '{"success":true,"message":"“Done” → uds:/tmp/a.sock"}')]),
    msg('assistant', [call('s2', 'SendMessage', { to: 'garden-planner [503b34]', message: 'Done' })]),
    msg('user', [result('s2', sent)]),
    msg('assistant', [call('s3', 'SendMessage', { to: 'gone', message: 'Done' })]),
    msg('user', [result('s3', '{"success":false,"message":"No agent named gone"}')]),
    msg('assistant', [call('s4', 'SendMessage', { to: 'auditor', message: 'Read x' })]),
    msg('user', [result('s4', '{"success":true,"message":"Message queued for auditor"}')]),
  ];
  const blocks = (buildTurns(messages)[1] as unknown as { blocks: { kind: string; to?: string }[] }).blocks;
  assert.equal(blocks.map((b) => b.kind), ['sent', 'sent', 'steps']);
  const { titleOf } = agentDirectoryOf(messages);
  assert.equal(blocks.slice(0, 2).map((b) => recipientName(b.to!, titleOf)), ['seed-catalog', 'garden-planner']);
  assert.equal(recipientName('uds:/tmp/b.sock', titleOf), null);
});

test('what you wrote to a sub-agent is yours, the rest is the main agent’s', () => {
  const mine = Object.assign(msg('user', [text('Skip the drafts.')]), { origin: 'human' as const });
  const messages = [msg('user', [text('Write the guide.')]), msg('user', [text('A placeholder exists.')]), mine, msg('user', [text('And the\nindex.')])];
  const kinds = (yours: string[]) => buildTurns(messages, { subagent: { done: false, yours } }).map((t) => (t.kind === 'brief' ? t.role : t.kind));
  assert.equal(kinds([]), ['task', 'message', 'user', 'message']);
  // An older transcript does not say who wrote: CortX remembers.
  assert.equal(kinds(['And the index.']), ['task', 'message', 'user', 'user']);
  // Its task stays its task, whatever the words.
  assert.equal(kinds(['Write the guide.'])[0], 'task');
});

test('a message to a sub-agent waits until its transcript has it', () => {
  const now = Date.parse(at);
  const sent = [
    { id: 's1', text: 'Go on.', at: now + 60_000 },
    { id: 's2', text: 'Go on.', at: now + 70_000 },
  ];
  const later = (t: string, ms: number) => Object.assign(msg('user', [text(t)]), { timestamp: new Date(now + ms).toISOString() });
  const ids = (messages: Parameters<typeof unreadBySubagent>[1]) => unreadBySubagent(sent, messages).map((s) => s.id);
  // The same words in its task, before: not this message.
  assert.equal(ids([later('Go on. Then stop.', 0)]), ['s1', 's2']);
  assert.equal(ids([later('Go  on.', 61_000)]), ['s2']);
  assert.equal(ids([later('Go on.', 61_000), later('Go on.', 72_000)]), []);
});

test('a message to a sub-agent names it', () => {
  const messages = [
    msg('assistant', [call('c1', 'Agent', { description: 'Audit the CLI', name: 'auditor', prompt: '…' })]),
    msg('user', [result('c1', 'Started.\nagentId: a9f8e7d6c5 (use SendMessage)')]),
    msg('assistant', [call('s1', 'SendMessage', { to: 'auditor', summary: 'New file', message: 'Read x.md first' })]),
  ];
  const dir = agentDirectoryOf(messages);
  assert.equal([dir.idOf('auditor'), dir.titleOf('auditor'), dir.titleOf('a9f8e7d6c5')], ['a9f8e7d6c5', 'Audit the CLI', 'Audit the CLI']);
  const label = stepLabel(call('s1', 'SendMessage', { to: 'auditor', summary: 'New file' }) as never, true, dir.titleOf);
  assert.equal([label.category, label.verb, label.target], ['message', 'Messaged Audit the CLI:', 'New file']);
});

if (failures.length > 0) {
  console.error(`${failures.length} failed, ${passed} passed\n\n${failures.join('\n\n')}`);
  throw new Error(`${failures.length} test(s) failed`);
}
console.log(`conversationModel: ${passed} passed`);
