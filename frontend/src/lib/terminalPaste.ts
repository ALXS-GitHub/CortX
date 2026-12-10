/**
 * Pasting several lines at a shell prompt. Shells that ask for bracketed
 * paste (bash, zsh, fish) take xterm.js's paste as it is. PowerShell, on
 * Windows, asks for none: each line break of a paste arrives as an Enter,
 * and PSReadLine runs the first line at once. Its own paste (Ctrl+V, its
 * Windows binding) reads the clipboard and puts every line in the prompt, to
 * run together on Enter — so there, CortX hands it that key.
 *
 * Shared by the grid (`terminalSessions.ts`) and the universal input editor
 * (`terminalInputEditor.ts`).
 */
import * as api from '@/lib/tauri';
import { useAppStore } from '@/stores/appStore';

const IS_WINDOWS = typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent);

/**
 * Where each terminal's shell stands: at its prompt (between `OSC 133;B` and
 * `133;C`), or running something. Kept by the grid's OSC 133 handler.
 */
export const atShellPrompt = new Map<string, boolean>();

/** PowerShell (with PSReadLine) runs this terminal's shell, on Windows. */
export function isWindowsPowerShell(terminalId: string): boolean {
  if (!IS_WINDOWS || !terminalId.startsWith('shell:')) return false;
  const program = useAppStore.getState().shellRuntimes.get(terminalId.slice('shell:'.length))?.program ?? '';
  const base = program.split(/[\\/]/).pop()?.toLowerCase().replace(/\.exe$/, '') ?? '';
  return base === 'pwsh' || base === 'powershell';
}

/** Does this paste, into this terminal now, want PSReadLine's own paste? */
export function wantsPsReadLinePaste(terminalId: string, text: string): boolean {
  return /[\r\n]/.test(text.replace(/[\r\n]+$/, '')) && atShellPrompt.get(terminalId) === true && isWindowsPowerShell(terminalId);
}

/** PSReadLine's paste (the clipboard must hold `text`); `true` when done. */
export function pasteLinesIntoPsReadLine(terminalId: string, text: string): boolean {
  if (!wantsPsReadLinePaste(terminalId, text)) return false;
  api.writeTerminal(terminalId, '\x16').catch(() => {});
  return true;
}

/** The byte PSReadLine's paste is bound to (Ctrl+V). */
export const PSREADLINE_PASTE = '\x16';
