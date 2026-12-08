/**
 * Writing the user's look into a theme's file, as its suggestions ("Save as
 * the theme's suggestions" in Settings): the theme is read fresh from disk,
 * changed where asked, and saved through the theme store (which reloads it
 * everywhere). Always behind a confirmation listing the changes.
 */
import { toast } from 'sonner';
import { getTerminalTheme } from '@/lib/tauri';
import { useTerminalThemeStore } from '@/stores/terminalThemeStore';
import type { TerminalTheme } from '@/types';
import { msg } from '@/i18n';

export async function saveThemeSuggestions(key: string, change: (theme: TerminalTheme) => TerminalTheme): Promise<void> {
  const theme = await getTerminalTheme(key).catch(() => null);
  if (!theme) {
    toast.error(msg().settings.terminal.themeSuggestions.readFailed, { description: key });
    return;
  }
  const saved = await useTerminalThemeStore.getState().save(change(theme));
  if (saved) toast.success(msg().settings.terminal.themeSuggestions.saved(saved.name));
}
