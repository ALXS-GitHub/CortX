/**
 * A conversation as Markdown (agent view › Export / Copy the conversation):
 * your prompts and Claude's answers in full, its steps in one line each
 * ("Read main.rs", "Ran `npm test`"), its to-do lists and plans; thinking and
 * tool output are left out — the transcript keeps them.
 *
 * Pure, tested in `conversationExport.test.ts`.
 */
import { recipientName, stepLabel, type Turn } from './conversationModel.ts';
import { untagDictated } from './dictationText.ts';
import { sessionNotes } from './sessionNote.ts';
// The file is written in English, whatever the app's language.
import { agent as english } from '../../../i18n/en/agent.ts';

function quoteBlock(text: string): string {
  return text
    .split('\n')
    .map((l) => (l ? `> ${l}` : '>'))
    .join('\n');
}

const sessionTitle = (name: string | null) => (name ? `another session (${name})` : 'another session');

function time(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().replace('T', ' ').slice(0, 16);
}

export function conversationMarkdown(turns: readonly Turn[], title = 'Conversation with Claude'): string {
  const out: string[] = [`# ${title}`, ''];
  const sessions = new Map(turns.flatMap((t) => (t.kind === 'session' && t.name ? [[t.from, t.name] as const] : [])));
  for (const t of turns) {
    switch (t.kind) {
      case 'user': {
        const when = time(t.timestamp);
        const notes = sessionNotes(t.text);
        if (notes) {
          // CortX's word, not yours.
          out.push(`## CortX${when ? ` · ${when}` : ''}`, '', quoteBlock(t.text.replaceAll('[CortX] ', '')), '');
          break;
        }
        out.push(`## You${when ? ` · ${when}` : ''}`, '');
        const pics = t.pictures.length + t.images;
        // Dictated passages as plain words (the tags are for the agent).
        const said = untagDictated(t.text).text.trim();
        if (said) out.push(quoteBlock(said), '');
        if (pics) out.push(`_${pics === 1 ? 'An image' : `${pics} images`}._`, '');
        break;
      }
      case 'shell':
        out.push('## You ran', '', '```sh', `$ ${t.command}`, ...(t.output ? [t.output.stdout, t.output.stderr].filter(Boolean) : []), '```', '');
        break;
      case 'notice':
        out.push(`_${t.text}_`, '');
        break;
      case 'assistant': {
        const when = time(t.timestamp);
        out.push(`## Claude${when ? ` · ${when}` : ''}`, '');
        for (const b of t.blocks) {
          if (b.kind === 'text' && b.text.trim()) out.push(b.text.trim(), '');
          else if (b.kind === 'steps' && b.steps.length) {
            for (const s of b.steps) {
              const l = stepLabel(s.call, true, undefined, english);
              out.push(`- ${l.verb}${l.target ? ` ${l.mono ? `\`${l.target}\`` : l.target}` : ''}`);
            }
            out.push('');
          } else if (b.kind === 'todos' && b.todos.length) {
            for (const td of b.todos) out.push(`- [${td.status === 'completed' ? 'x' : ' '}] ${td.content}`);
            out.push('');
          } else if (b.kind === 'plan' && b.plan.trim()) {
            out.push('**Plan**', '', b.plan.trim(), '');
          } else if (b.kind === 'question' && b.questions.length) {
            out.push(...b.questions.map((q) => `**Question:** ${q}`), ...(b.answer ? [`**Answer:** ${b.answer}`] : []), '');
          } else if (b.kind === 'browser') {
            out.push('**Claude in Chrome**', '');
            for (const it of b.items) {
              if (it.kind === 'step') {
                const l = stepLabel(it.step.call, true, undefined, english);
                out.push(`- ${l.verb}${l.target ? ` ${l.target}` : ''}`);
              } else if (it.kind === 'text' && it.text.trim()) out.push(`- _${it.text.trim().replace(/\s+/g, ' ')}_`);
            }
            out.push('');
          } else if (b.kind === 'sent') {
            out.push(`**Message to ${sessionTitle(recipientName(b.to, (to) => sessions.get(to) ?? null))}**`, '', quoteBlock(b.text), '');
          } else if (b.kind === 'report' && b.text.trim()) {
            out.push('**Report**', '', b.text.trim(), '');
          }
        }
        break;
      }
      case 'peer': {
        const when = time(t.timestamp);
        out.push(`## ${t.report ? 'Report from' : 'Message from'} sub-agent ${t.from}${when ? ` · ${when}` : ''}`, '', quoteBlock(t.text), '');
        break;
      }
      case 'session': {
        const when = time(t.timestamp);
        out.push(`## Message from ${sessionTitle(t.name)}${when ? ` · ${when}` : ''}`, '', quoteBlock(t.text), '');
        break;
      }
      case 'brief': {
        const when = time(t.timestamp);
        out.push(`## ${t.role === 'task' ? 'Task' : 'Message'} from the main agent${when ? ` · ${when}` : ''}`, '', quoteBlock(t.text), '');
        break;
      }
    }
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}
