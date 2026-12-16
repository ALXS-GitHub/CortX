/**
 * Tests for `/resume`'s list (`resumeSessions.ts`).
 *
 *     node src/components/terminal/agent-view/resumeSessions.test.ts
 */
import { encodeCwd, filedUnder, folderName, normalizePath, resumeCandidates, samePath } from './resumeSessions.ts';
import type { AgentSession } from '../../../types/index.ts';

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

function session(id: string, cwd: string, lastActivityAt: string, extra: Partial<AgentSession> = {}): AgentSession {
  return {
    id,
    provider: 'claude-code',
    title: `Session ${id}`,
    titleSource: 'auto',
    cwd,
    state: 'stopped',
    startedAt: lastActivityAt,
    lastActivityAt,
    messageCount: 4,
    subagentCount: 0,
    transcriptPath: '',
    ticketRefs: [],
    annotations: { tags: [], pinned: false, hidden: false, updatedAt: lastActivityAt },
    ...extra,
  };
}

const SESSIONS = [
  session('a', '/dev/lumen', '2026-12-01T10:00:00Z', { title: 'Favorites album', gitBranch: 'feat/favorites' }),
  session('b', '/dev/lumen/', '2026-12-02T10:00:00Z', { title: 'Thumbnail worker pool' }),
  session('c', '/dev/orbit', '2026-12-03T10:00:00Z', { title: 'Polar orbits' }),
  session('d', '/dev/lumen', '2026-12-03T09:00:00Z', { provider: 'codex' }),
  session('e', '/dev/lumen', '2026-12-03T08:00:00Z', { messageCount: 0 }),
  session('cur', '/dev/lumen', '2026-12-03T11:00:00Z'),
];
const ids = (list: AgentSession[]) => list.map((s) => s.id);

test('this folder: Claude Code, not empty, not the current one, the latest first', () => {
  assert.equal(ids(resumeCandidates(SESSIONS, { cwd: '/dev/lumen', currentId: 'cur', all: false, query: '' })), ['b', 'a']);
});

test('every project on demand', () => {
  assert.equal(ids(resumeCandidates(SESSIONS, { cwd: '/dev/lumen', currentId: 'cur', all: true, query: '' })), ['c', 'b', 'a']);
});

test('search: every word, in the title, branch, folder or id', () => {
  const f = { cwd: '/dev/lumen', currentId: null, all: true, query: '' };
  assert.equal(ids(resumeCandidates(SESSIONS, { ...f, query: 'album favorites' })), ['a']);
  assert.equal(ids(resumeCandidates(SESSIONS, { ...f, query: 'feat/fav' })), ['a']);
  assert.equal(ids(resumeCandidates(SESSIONS, { ...f, query: 'ORBIT' })), ['c']);
  assert.equal(ids(resumeCandidates(SESSIONS, { ...f, query: 'album polar' })), []);
});

test('paths: slashes, trailing slash, drive letter case', () => {
  assert.equal(samePath('C:\\Dev\\Lumen\\', 'c:/dev/lumen'), true);
  assert.equal(samePath('/Users/me/Dev', '/Users/me/dev'), false);
  assert.equal(samePath('', ''), false);
  assert.equal(normalizePath('/'), '/');
  assert.equal(folderName('C:\\dev\\lumen\\'), 'lumen');
  assert.equal(folderName('/Users/demo/dev/orbit'), 'orbit');
});

test('filed under this folder: shown, whatever folder it names inside', () => {
  const resumed = session('r', '/dev/orbit', '2026-12-04T10:00:00Z', { transcriptPath: '/home/me/.claude/projects/-dev-lumen/r.jsonl' });
  assert.equal(ids(resumeCandidates([...SESSIONS, resumed], { cwd: '/dev/lumen', currentId: 'cur', all: false, query: '' })), ['r', 'b', 'a']);
  assert.equal(encodeCwd('C:\\Users\\Me\\my_proj\\'), 'C--Users-Me-my-proj');
  assert.equal(filedUnder('C:\\Users\\Me\\.claude\\projects\\C--Users-Me-Proj\\x.jsonl', 'c:/Users/Me/Proj'), true);
  assert.equal(filedUnder('/home/me/.claude/projects/-dev-lumen-api/x.jsonl', '/dev/lumen'), false);
  assert.equal(filedUnder('', '/dev/lumen'), false);
});

if (failures.length > 0) {
  console.error(`${failures.length} failed, ${passed} passed\n\n${failures.join('\n\n')}`);
  throw new Error(`${failures.length} test(s) failed`);
}
console.log(`resumeSessions: ${passed} passed`);
