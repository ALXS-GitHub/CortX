/**
 * What CortX itself tells the orchestrator (`src-tauri/src/orchestrator.rs`,
 * "Following up"). Its agent receives it as a prompt, there is no other way
 * in; the conversation shows it for what it is, not as yours. Pure, tested in
 * `sessionNote.test.ts`.
 */
export type SessionNote =
  | { kind: 'finished'; title: string; reply: string }
  | { kind: 'needs-you'; title: string }
  | { kind: 'other'; text: string };

const MARK = '[CortX] ';
const FINISHED = /^The session "(.*?)" \([^()]*\) has finished its turn\. Its last message: (.*)$/s;
const NEEDS = /^The session "(.*?)" \([^()]*\) has stopped: it needs the person/s;

/** The notes a prompt is made of; null when it is yours. */
export function sessionNotes(text: string): SessionNote[] | null {
  if (!text.startsWith(MARK)) return null;
  return text
    .slice(MARK.length)
    .split(`\n${MARK}`)
    .map((note): SessionNote => {
      const finished = FINISHED.exec(note);
      if (finished) return { kind: 'finished', title: finished[1], reply: finished[2] === '(no text)' ? '' : finished[2].trim() };
      const needs = NEEDS.exec(note);
      return needs ? { kind: 'needs-you', title: needs[1] } : { kind: 'other', text: note.trim() };
    });
}
