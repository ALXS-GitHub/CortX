export const IS_MAC =
  typeof navigator !== 'undefined' && /Mac|iPod|iPhone|iPad/.test(navigator.platform);

/** Translate "CmdOrCtrl+Shift+Space" to display tokens like ["⌘","⇧","Space"]. */
export function formatCombo(combo: string): string[] {
  if (!combo) return [];
  return combo.split('+').map((tok) => {
    const t = tok.trim();
    if (t === 'CmdOrCtrl' || t === 'CommandOrControl') return IS_MAC ? '⌘' : 'Ctrl';
    if (t === 'Cmd' || t === 'Command' || t === 'Super' || t === 'Meta') return IS_MAC ? '⌘' : 'Win';
    if (t === 'Ctrl' || t === 'Control') return 'Ctrl';
    if (t === 'Shift') return IS_MAC ? '⇧' : 'Shift';
    if (t === 'Alt' || t === 'Option') return IS_MAC ? '⌥' : 'Alt';
    return t;
  });
}
