/**
 * Tests for the conversation as Markdown (`conversationExport.ts`).
 *
 *     node src/components/terminal/agent-view/conversationExport.test.ts
 */
import { conversationMarkdown } from './conversationExport.ts';
import type { Turn } from './conversationModel.ts';

let passed = 0;
const failures: string[] = [];
function ok(name: string, cond: boolean, got: string) {
  if (cond) passed++;
  else failures.push(`${name}\n${got}`);
}

const turns: Turn[] = [
  { kind: 'user', id: 'u', timestamp: '2026-12-03T10:00:00Z', text: 'fix the bug\nplease', pictures: [], images: 1, command: null },
  {
    kind: 'assistant',
    id: 'a',
    timestamp: '2026-12-03T10:01:00Z',
    blocks: [
      { kind: 'thinking', key: 't', text: 'secret' },
      {
        kind: 'steps',
        key: 's',
        steps: [{ call: { type: 'tool-call', toolId: '1', name: 'Read', input: { file_path: '/x/src/main.rs' } } as never, result: null }],
      },
      { kind: 'text', key: 'x', text: 'Fixed **it**.' },
    ],
  },
  { kind: 'shell', id: 's', timestamp: '', command: 'ls', output: { stdout: 'a.txt', stderr: '' }, running: false },
];
const md = conversationMarkdown(turns);
ok('the prompt, quoted', md.includes('> fix the bug\n> please'), md);
ok('its image', md.includes('_An image._'), md);
ok('a step in one line', md.includes('- Read `main.rs`'), md);
ok('the answer in full', md.includes('Fixed **it**.'), md);
ok('no thinking', !md.includes('secret'), md);
ok('a shell command', md.includes('$ ls\na.txt'), md);
ok('headed', md.startsWith('# Conversation with Claude\n'), md);

if (failures.length > 0) throw new Error(failures.join('\n\n'));
console.log(`conversationExport: ${passed} passed`);
