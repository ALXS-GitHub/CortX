/**
 * Tests for the stream-json reducer of the agent view (`streamJson.ts`).
 *
 *     node src/components/terminal/agent-view/streamJson.test.ts
 */
import {
  allowResponse,
  denyResponse,
  initialState,
  parseContextUsage,
  parseMcpStatus,
  parsePlanLimits,
  reduce,
  runningTaskTools,
  shellMessageText,
  unansweredPrompt,
  withInterrupt,
  userMessage,
  withShellCommand,
  withShellOutput,
  withQueuedPrompt,
  visibleMessages,
  withPendingControl,
  withUserPrompt,
  type GuiAgentState,
} from './streamJson.ts';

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

const fold = (state: GuiAgentState, ...messages: Record<string, unknown>[]) => messages.reduce((s, m) => reduce(s, m, 0), state);
const delta = (index: number, d: Record<string, unknown>) => ({ type: 'stream_event', event: { type: 'content_block_delta', index, delta: d } });

test('init gives the session, the model, the commands and the connectors', () => {
  const s = fold(initialState(), {
    type: 'system',
    subtype: 'init',
    session_id: 'sess-1',
    model: 'claude-opus',
    permissionMode: 'default',
    slash_commands: ['compact', 'review'],
    cwd: '/p',
    claude_code_version: '2.1.332',
    mcp_servers: [{ name: 'zorg', status: 'connected' }],
    tools: ['Bash', 'Read'],
  });
  assert.equal([s.sessionId, s.model, s.permissionMode, s.slashCommands], ['sess-1', 'claude-opus', 'default', ['compact', 'review']]);
  assert.equal([s.info.cwd, s.info.version, s.info.mcpServers, s.info.tools], ['/p', '2.1.332', [{ name: 'zorg', status: 'connected' }], 2]);
});

test('usage, cost and context window', () => {
  const s = fold(
    initialState(),
    { type: 'assistant', message: { id: 'm', content: [{ type: 'text', text: 'x' }], usage: { input_tokens: 5, cache_read_input_tokens: 100 } } },
    { type: 'result', subtype: 'success', total_cost_usd: 0.2, num_turns: 3, modelUsage: { opus: { contextWindow: 200000 } } }
  );
  assert.equal([s.usage, s.costUsd, s.turns, s.contextWindow], [{ input_tokens: 5, cache_read_input_tokens: 100 }, 0.2, 3, 200000]);
});

test('the answer streams in, then the finished block takes its place', () => {
  let s = withUserPrompt(initialState(), 'hello', [], 0);
  s = fold(
    s,
    { type: 'stream_event', event: { type: 'message_start', message: { id: 'msg_1' } } },
    { type: 'stream_event', event: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } } },
    delta(0, { type: 'text_delta', text: 'Hel' }),
    delta(0, { type: 'text_delta', text: 'lo!' })
  );
  let shown = visibleMessages(s);
  assert.equal(shown.map((m) => m.role), ['user', 'assistant']);
  assert.equal(shown[1].parts, [{ type: 'text', text: 'Hello!' }]);
  assert.equal(s.busy, true);

  // The block arrives whole: drawn once, not twice.
  s = fold(s, { type: 'assistant', message: { id: 'msg_1', content: [{ type: 'text', text: 'Hello!' }] } });
  shown = visibleMessages(s);
  assert.equal(shown.length, 2);
  assert.equal(shown[1].parts, [{ type: 'text', text: 'Hello!' }]);

  // A tool call of the same message: one message, two parts.
  s = fold(
    s,
    { type: 'stream_event', event: { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 't1', name: 'Read' } } },
    { type: 'assistant', message: { id: 'msg_1', content: [{ type: 'tool_use', id: 't1', name: 'Read', input: { file_path: 'a' } }] } },
    { type: 'stream_event', event: { type: 'message_stop' } }
  );
  shown = visibleMessages(s);
  assert.equal(shown.length, 2);
  assert.equal(shown[1].parts.map((p) => p.type), ['text', 'tool-call']);
});

test('tool results, then the end of the turn', () => {
  let s = withUserPrompt(initialState(), 'go', [], 0);
  s = fold(
    s,
    { type: 'assistant', message: { id: 'm', content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } }] } },
    { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: [{ type: 'text', text: 'a\nb' }] }] } },
    { type: 'result', subtype: 'success', is_error: false, duration_ms: 1200, total_cost_usd: 0.01, result: 'done', session_id: 's' }
  );
  assert.equal(s.messages[2].parts, [{ type: 'tool-result', toolId: 't1', output: 'a\nb', isError: false }]);
  assert.equal([s.busy, s.lastResult?.durationMs, s.sessionId], [false, 1200, 's']);
});

test('images: in a tool result, and in a prompt', () => {
  const png = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAA' } };
  const s = fold(
    withUserPrompt(initialState(), 'look', [{ mediaType: 'image/jpeg', data: 'BBB' }], 0),
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't', content: [png, { type: 'text', text: 'shot' }] }] } }
  );
  assert.equal(s.messages[0].parts[1], { type: 'image', mediaType: 'image/jpeg', data: 'BBB' });
  assert.equal(s.messages[1].parts[0], {
    type: 'tool-result',
    toolId: 't',
    output: '[image]\nshot',
    isError: false,
    images: [{ mediaType: 'image/png', data: 'AAA' }],
  });
});

test('a permission request, and the answers to it', () => {
  const s = fold(initialState(), {
    type: 'control_request',
    request_id: 'r1',
    request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'rm x' }, permission_suggestions: [{ type: 'addRules' }], tool_use_id: 't9' },
  });
  assert.equal(s.permissions.map((p) => [p.requestId, p.toolName]), [['r1', 'Bash']]);
  const req = s.permissions[0];
  assert.equal(allowResponse(req, { always: true }), {
    type: 'control_response',
    response: {
      subtype: 'success',
      request_id: 'r1',
      response: { behavior: 'allow', updatedInput: { command: 'rm x' }, updatedPermissions: [{ type: 'addRules' }], toolUseID: 't9' },
    },
  });
  assert.equal((denyResponse(req, 'no') as { response: { response: unknown } }).response.response, { behavior: 'deny', message: 'no', toolUseID: 't9' });
  assert.equal(fold(s, { type: 'control_cancel_request', request_id: 'r1' }).permissions, []);
});

test("sub-agents' messages say what they do, without entering the conversation", () => {
  let s = fold(initialState(), {
    type: 'assistant',
    parent_tool_use_id: 'task1',
    message: { id: 'x', content: [{ type: 'tool_use', id: 'z', name: 'Read', input: { file_path: '/p/a.ts' } }] },
  });
  assert.equal([s.messages.length, s.subagents], [0, { task1: 'Read · a.ts' }]);
  s = fold(s, { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'task1', content: 'ok' }] } });
  assert.equal(s.subagents, {});
});

test('the response to our initialize gives the commands', () => {
  let s = withPendingControl(initialState(), 'c1', 'initialize');
  s = fold(s, { type: 'control_response', response: { subtype: 'success', request_id: 'c1', response: { commands: [{ name: 'review' }] } } });
  assert.equal([s.slashCommands, s.pendingControl, s.initialized], [['review'], {}, true]);
});

test('the permission mode follows the agent: taken, or refused', () => {
  let s = withPendingControl({ ...initialState(), permissionMode: 'default' }, 'm1', 'set_permission_mode');
  s = fold(s, { type: 'control_response', response: { subtype: 'success', request_id: 'm1', response: { mode: 'bypassPermissions' } } });
  assert.equal([s.permissionMode, s.controlError], ['bypassPermissions', null]);
  s = withPendingControl({ ...s, permissionMode: 'default' }, 'm2', 'set_permission_mode');
  s = fold(s, {
    type: 'control_response',
    response: { subtype: 'error', request_id: 'm2', error: 'Cannot set permission mode to bypassPermissions', error_code: 'bypass_not_launched' },
  });
  assert.equal([s.permissionMode, s.controlError], ['default', { subtype: 'set_permission_mode', message: 'Cannot set permission mode to bypassPermissions' }]);
});

test('a prompt echoed back gets its uuid, and is not shown twice; assistant messages keep their last uuid', () => {
  let s = withUserPrompt(initialState(), 'fix it', [], 0);
  s = fold(s, { type: 'user', isReplay: true, uuid: 'u-1', message: { role: 'user', content: [{ type: 'text', text: 'fix it' }] } });
  assert.equal([s.messages.length, s.messages[0].uuid, s.messages[0].id.startsWith('local:')], [1, 'u-1', true]);
  // A second echo of the same prompt (nothing pending any more): ignored.
  s = fold(s, { type: 'user', isReplay: true, uuid: 'u-1', message: { role: 'user', content: [{ type: 'text', text: 'fix it' }] } });
  assert.equal(s.messages.length, 1);
  s = fold(
    s,
    { type: 'assistant', uuid: 'a-1', message: { id: 'm', content: [{ type: 'text', text: 'Looking' }] } },
    { type: 'assistant', uuid: 'a-2', message: { id: 'm', content: [{ type: 'tool_use', id: 't', name: 'Read', input: {} }] } },
    { type: 'user', uuid: 'r-1', message: { content: [{ type: 'tool_result', tool_use_id: 't', content: 'ok' }] } }
  );
  assert.equal(s.messages.map((m) => [m.role, m.uuid]), [['user', 'u-1'], ['assistant', 'a-2'], ['user', 'r-1']]);
});

test('a message sent from a Remote Control client shows, with its images and files', () => {
  let s = initialState();
  // Idle: it joins the conversation at once.
  s = fold(s, {
    type: 'user',
    isReplay: true,
    uuid: 'r1',
    message: { role: 'user', content: [{ type: 'text', text: 'from my phone' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAA' } }] },
  });
  assert.equal(s.messages.map((m) => [m.uuid, m.parts.map((p) => p.type)]), [['r1', ['text', 'image']]]);
  // Its echo again: not twice.
  s = fold(s, { type: 'user', isReplay: true, uuid: 'r1', message: { role: 'user', content: 'from my phone' } });
  assert.equal(s.messages.length, 1);
  // Files it names by reference: an image it does not carry shows as attached.
  s = fold(s, {
    type: 'user',
    isReplay: true,
    uuid: 'r2',
    message: { role: 'user', content: 'look' },
    file_attachments: [{ file_uuid: 'f', file_name: 'shot.png', is_image: true }, { file_uuid: 'g', file_name: 'notes.pdf' }],
  });
  assert.equal(s.messages[1].parts, [
    { type: 'text', text: 'look' },
    { type: 'attachment', description: 'shot.png' },
    { type: 'text', text: '📎 notes.pdf' },
  ]);
  // While a turn runs: queued, then read.
  s = { ...s, busy: true };
  s = fold(s, { type: 'user', isReplay: true, uuid: 'r3', message: { role: 'user', content: 'and also' } });
  assert.equal([s.messages.length, s.queue.map((q) => [q.uuid, q.text])], [2, [['r3', 'and also']]]);
  s = fold(s, { type: 'command_lifecycle', command_uuid: 'r3', state: 'started' });
  assert.equal([s.messages.map((m) => m.uuid), s.queue], [['r1', 'r2', 'r3'], []]);
});

test('replayed local commands of a resumed session are not shown again', () => {
  const s = fold(initialState(), {
    type: 'user',
    isReplay: true,
    uuid: 'c1',
    message: { role: 'user', content: '<command-name>/model</command-name>' },
  });
  assert.equal(s.messages.length, 0);
});

test('a background task notice echoed back is neither shown nor queued', () => {
  let s = { ...initialState(), busy: true };
  const notice = '<task-notification>\n<task-id>a1</task-id>\n<status>completed</status>\n<result># Report\n\nAll done.</result>\n</task-notification>';
  s = fold(s, { type: 'user', isReplay: true, uuid: 'n1', message: { role: 'user', content: notice } });
  s = fold(s, { type: 'user', isReplay: true, uuid: 'n2', message: { role: 'user', content: [{ type: 'text', text: '<system-reminder>x</system-reminder>' }] } });
  assert.equal([s.messages.length, s.queue.length], [0, 0]);
  // A message of yours that only starts with a tag still shows.
  s = fold({ ...s, busy: false }, { type: 'user', isReplay: true, uuid: 'r1', message: { role: 'user', content: '<div> is not closed here' } });
  assert.equal(s.messages.length, 1);
});

test("another session's message stays, never as a prompt of yours", () => {
  const envelope = '<cross-session-message from="uds:/tmp/a.sock" from-name="seed-catalog">\nThe seeds arrived.\n</cross-session-message>';
  const frame = (uuid: string, content: string) => ({ type: 'user', isReplay: true, isSynthetic: true, uuid, message: { role: 'user', content } });
  let s = fold(initialState(), frame('p1', `Another Claude session sent a message:\n${envelope}\n\nAdvice.`));
  assert.equal([s.messages.length, s.messages[0].uuid], [1, 'p1']);
  // While a turn runs, it was read already: not queued.
  s = fold({ ...s, busy: true }, frame('p2', envelope));
  assert.equal([s.messages.length, s.queue.length], [2, 0]);
});

test('initialize: commands with what they do, models with their efforts, agents, the mode', () => {
  let s = withPendingControl(initialState(), 'c1', 'initialize');
  s = fold(s, {
    type: 'control_response',
    response: {
      subtype: 'success',
      request_id: 'c1',
      response: {
        commands: [{ name: 'compact', description: 'Compact the conversation', argumentHint: '<focus>', builtin: true }],
        models: [{ value: 'sonnet', displayName: 'Sonnet 5.5', description: 'Fast', supportedEffortLevels: ['low', 'high'] }],
        agents: [{ name: 'Explore', description: 'Read-only search' }],
        current_permission_mode: 'bypassPermissions',
      },
    },
  });
  assert.equal(s.commands, [{ name: 'compact', description: 'Compact the conversation', argumentHint: '<focus>', builtin: true }]);
  assert.equal(s.models, [{ value: 'sonnet', displayName: 'Sonnet 5.5', description: 'Fast', efforts: ['low', 'high'] }]);
  assert.equal([s.agents.length, s.permissionMode, s.slashCommands], [1, 'bypassPermissions', ['compact']]);
});

test('context usage and MCP status answers', () => {
  assert.equal(parseContextUsage({ totalTokens: 50, maxTokens: 200, percentage: 25, categories: [{ name: 'Messages', tokens: 50, kind: 'used' }] }), {
    total: 50,
    max: 200,
    percentage: 25,
    categories: [{ name: 'Messages', tokens: 50, kind: 'used' }],
  });
  assert.equal(parseContextUsage({}), null);
  assert.equal(parseMcpStatus({ mcpServers: [{ name: 'zorg', status: 'connected', transport: 'http' }] }), [
    { name: 'zorg', status: 'connected', error: null, transport: 'http', scope: null, source: null },
  ]);
});

test('a queued prompt stays queued until the agent reads it, then joins the conversation', () => {
  const q = (uuid: string) => ({ uuid, text: `msg ${uuid}`, images: [], content: [{ type: 'text' as const, text: `msg ${uuid}` }] });
  let s = withQueuedPrompt(withQueuedPrompt(withUserPrompt(initialState(), 'go', [], 0, 'u0'), q('q1')), q('q2'));
  // Its echo does not show it twice, nor take it out of the queue.
  s = fold(s, { type: 'user', isReplay: true, uuid: 'q1', message: { role: 'user', content: [{ type: 'text', text: 'msg q1' }] } });
  assert.equal([s.messages.length, s.queue.map((x) => x.uuid)], [1, ['q1', 'q2']]);
  // Read mid-turn (command_lifecycle), then by a frame that answers it.
  s = fold(s, { type: 'command_lifecycle', command_uuid: 'q1', state: 'started' });
  assert.equal([s.messages.map((m) => m.uuid), s.queue.map((x) => x.uuid)], [['u0', 'q1'], ['q2']]);
  s = fold(s, { type: 'assistant', user_message_uuid: 'q2', message: { id: 'm', content: [{ type: 'text', text: 'ok' }] } });
  assert.equal([s.messages.map((m) => m.uuid ?? m.role), s.queue], [['u0', 'q1', 'q2', 'assistant'], []]);
});

test('a cancelled queued prompt leaves; a result lists the prompts its turn read', () => {
  const q = (uuid: string) => ({ uuid, text: uuid, images: [], content: [] });
  let s = withQueuedPrompt(withQueuedPrompt(initialState(), q('a')), q('b'));
  s = fold(s, { type: 'command_lifecycle', command_uuid: 'a', state: 'cancelled' });
  assert.equal(s.queue.map((x) => x.uuid), ['b']);
  s = fold(s, { type: 'result', subtype: 'success', user_message_uuids: ['b'] });
  assert.equal([s.queue, s.messages.map((m) => m.uuid)], [[], ['b']]);
});

test('send now: renamed before the cancel, the cancel report spares it, its start shows it', () => {
  // What Claude Code sends (checked on the real CLI): the cancel's report
  // comes before its answer, then the resent prompt is queued and started.
  const q = { uuid: 'fresh', text: '2+2?', images: [], content: [] };
  let s = withQueuedPrompt(withUserPrompt(initialState(), 'story', [], 0, 'u0'), q);
  s = fold(s, { type: 'command_lifecycle', command_uuid: 'old', state: 'cancelled' });
  assert.equal(s.queue.map((x) => x.uuid), ['fresh']);
  s = fold(s, { type: 'command_lifecycle', command_uuid: 'fresh', state: 'queued' });
  s = fold(s, { type: 'command_lifecycle', command_uuid: 'fresh', state: 'started' });
  assert.equal([s.messages.map((m) => m.uuid), s.queue], [['u0', 'fresh'], []]);
  // Its echo then is not shown twice.
  s = fold(s, { type: 'user', isReplay: true, uuid: 'fresh', message: { role: 'user', content: [{ type: 'text', text: '2+2?' }] } });
  assert.equal(s.messages.filter((m) => m.role === 'user').length, 2);
});

test('a prompt says who typed it, and how urgent it is', () => {
  assert.equal(userMessage([{ type: 'text', text: 'hi' }], 's', { uuid: 'u', priority: 'now' }), {
    type: 'user',
    message: { role: 'user', content: [{ type: 'text', text: 'hi' }] },
    parent_tool_use_id: null,
    session_id: 's',
    origin: { kind: 'human' },
    uuid: 'u',
    priority: 'now',
  });
});

test('a `!` command: shown at once, its echo and its turn-less result change nothing else', () => {
  let s: GuiAgentState = { ...initialState(), costUsd: 1.5, turns: 4 };
  s = withShellCommand(s, 'sh1', 'ls', 0);
  assert.equal(s.busy, false);
  const text = shellMessageText('ls', { stdout: 'a', stderr: '' });
  s = withShellOutput(s, 'sh1', text);
  s = fold(
    s,
    { type: 'user', uuid: 'sh1', isReplay: true, message: { role: 'user', content: [{ type: 'text', text }] } },
    { type: 'result', subtype: 'success', num_turns: 0, total_cost_usd: 0, user_message_uuids: ['sh1'] }
  );
  assert.equal(s.messages.length, 1);
  assert.equal(s.messages[0].parts, [{ type: 'text', text }]);
  assert.equal([s.costUsd, s.turns, s.lastResult], [1.5, 4, null]);
});

test('background tasks: started, progress, stopped, and the level signal', () => {
  const sys = (subtype: string, extra: Record<string, unknown>) => ({ type: 'system', subtype, ...extra });
  let s = fold(
    initialState(),
    sys('task_started', { task_id: 't1', tool_use_id: 'call1', description: 'Explore the repo', task_type: 'local_agent', subagent_type: 'Explore', is_backgrounded: true, prompt: 'Find it' }),
    sys('task_started', { task_id: 't2', description: 'npm test', task_type: 'local_bash', parent_task_id: 't1' }),
    sys('task_progress', { task_id: 't1', description: 'Explore the repo', usage: { total_tokens: 1200, tool_uses: 3, duration_ms: 900 }, last_tool_name: 'Grep' }),
    sys('task_updated', { task_id: 't2', patch: { status: 'killed', end_time: 5 } })
  );
  assert.equal(
    Object.values(s.tasks).map((t) => [t.id, t.type, t.status, t.tokens, t.lastTool, t.parentTaskId, t.endedAt]),
    [
      ['t1', 'local_agent', 'running', 1200, 'Grep', null, null],
      ['t2', 'local_bash', 'stopped', null, null, 't1', 5],
    ]
  );
  assert.equal([...runningTaskTools(s.tasks)], ['call1']);
  // A turn ending does not end the work beside it.
  s = fold(s, { type: 'result', subtype: 'success', num_turns: 1 });
  assert.equal(s.tasks.t1.status, 'running');
  // The level signal: what it no longer names has ended.
  s = fold(s, sys('background_tasks_changed', { tasks: [] }));
  assert.equal(s.tasks.t1.status, 'completed');
  s = fold(s, sys('task_notification', { task_id: 't1', status: 'failed', summary: 'It broke', output_file: '' }));
  assert.equal([s.tasks.t1.status, s.tasks.t1.summary], ['failed', 'It broke']);
});

test('a stop: no error shown, and the prompt is taken back only when nothing answered it', () => {
  let s = withUserPrompt(initialState(), 'test', [], 0, 'u1');
  assert.equal(unansweredPrompt(s)?.uuid, 'u1');
  s = withInterrupt(s);
  s = fold(s, { type: 'result', subtype: 'error_during_execution', is_error: true, num_turns: 0 });
  assert.equal([s.lastResult?.isError, s.lastResult?.subtype, s.interrupting], [false, 'interrupted', false]);
  // Answered already: the answer stays.
  let t = withUserPrompt(initialState(), 'test', [], 0, 'u2');
  t = fold(t, { type: 'assistant', uuid: 'a1', message: { id: 'm1', role: 'assistant', content: [{ type: 'text', text: 'Sure' }] } });
  assert.equal(unansweredPrompt(t), null);
  // An error that is not a stop still shows.
  const e = fold(withUserPrompt(initialState(), 'x', [], 0), { type: 'result', subtype: 'error_during_execution', is_error: true });
  assert.equal(e.lastResult?.isError, true);
});

test('background work after the result does not bring the turn back', () => {
  let s = withUserPrompt(initialState(), 'review it', [], 0);
  s = fold(
    s,
    { type: 'control_request', request_id: 'main', request: { subtype: 'can_use_tool', tool_name: 'Write', input: {} } },
    { type: 'control_request', request_id: 'bg', request: { subtype: 'can_use_tool', tool_name: 'Bash', input: {}, agent_id: 'a1' } },
    { type: 'result', subtype: 'error_during_execution' }
  );
  // The turn is over; the background sub-agent still waits for its answer.
  assert.equal([s.busy, s.permissions.map((p) => p.requestId)], [false, ['bg']]);
  // Its tool calls, and Claude Code staying `running` for it, are no turn.
  s = fold(
    s,
    { type: 'assistant', parent_tool_use_id: 't1', message: { id: 'x', content: [{ type: 'tool_use', id: 'z', name: 'Read', input: {} }] } },
    { type: 'system', subtype: 'session_state_changed', state: 'requires_action' },
    { type: 'system', subtype: 'session_state_changed', state: 'running' }
  );
  assert.equal(s.busy, false);
  s = fold(s, { type: 'system', subtype: 'session_state_changed', state: 'idle' });
  assert.equal([s.busy, s.permissions], [false, []]);
});

test('plan limits: the week, 5 hours, a model of its own; none with an API key', () => {
  const limits = parsePlanLimits({
    subscription_type: 'max',
    rate_limits_available: true,
    rate_limits: {
      five_hour: { utilization: 12.4, resets_at: '2026-12-01T20:00:00Z' },
      seven_day: { utilization: 63, resets_at: '2026-12-04T08:00:00Z' },
      seven_day_opus: { utilization: 80, resets_at: null },
      model_scoped: [{ display_name: 'Fable', utilization: 5, resets_at: null }],
    },
  });
  assert.equal(
    [limits?.plan, limits?.sevenDay?.utilization, limits?.fiveHour?.utilization, limits?.models.map((m) => m.name)],
    ['max', 63, 12.4, ['Opus', 'Fable']]
  );
  assert.equal(parsePlanLimits({ subscription_type: null, rate_limits_available: false, rate_limits: null }), null);
});

test("Claude Code's synthetic messages (a skill's text) are no prompt of yours", () => {
  let s = withUserPrompt(initialState(), 'use the skill', [], 0);
  s = fold(s, {
    type: 'user',
    uuid: 'meta1',
    isSynthetic: true,
    message: { role: 'user', content: [{ type: 'text', text: 'Base directory for this skill: /x\n# Skill' }] },
  });
  assert.equal(s.messages.length, 1);
  // The prompt under way keeps waiting for its own uuid.
  assert.equal(s.messages[0].uuid, undefined);
  // An image it carries still shows.
  s = fold(s, {
    type: 'user',
    uuid: 'meta2',
    isSynthetic: true,
    message: { role: 'user', content: [{ type: 'text', text: '[Image: original 10x10]' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AA==' } }] },
  });
  assert.equal(s.messages[1].parts.map((p) => p.type), ['image']);
});

test("Claude Code's suggested next prompt: kept after a turn, dropped once you send one", () => {
  let s = fold(initialState(), { type: 'prompt_suggestion', suggestion: 'Run the tests' });
  assert.equal(s.suggestion, 'Run the tests');
  s = withUserPrompt(s, 'Something else', [], 0);
  assert.equal(s.suggestion, null);
  // One arriving while a turn runs is stale.
  s = fold(s, { type: 'prompt_suggestion', suggestion: 'Late' });
  assert.equal(s.suggestion, null);
});

if (failures.length > 0) {
  console.error(`${failures.length} failed, ${passed} passed\n\n${failures.join('\n\n')}`);
  throw new Error(`${failures.length} test(s) failed`);
}
console.log(`streamJson: ${passed} passed`);
