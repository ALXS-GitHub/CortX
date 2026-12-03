/**
 * Applies the tabs' look (`tabSurfaces.ts`) to the window: `--cx-tab-*`
 * variables and `data-tab-surfaces` on `<html>`, from the settings and the
 * current theme's suggestions. Mount once per window that shows tabs.
 */
import { useEffect } from 'react';
import { useAppStore } from '@/stores/appStore';
import { useCurrentTerminalTheme } from '@/stores/terminalThemeStore';
import { tabSurfaceStyle } from './tabSurfaces';

export function useTabSurfaces() {
  const cfg = useAppStore((s) => s.settings?.terminal) as unknown as Record<string, unknown> | undefined;
  const suggestions = useCurrentTerminalTheme()?.cortx?.tabs;
  useEffect(() => {
    const root = document.documentElement;
    const { vars, on } = tabSurfaceStyle(cfg, suggestions);
    for (const id of ['current', 'other']) {
      for (const part of ['bg', 'filter', 'shadow']) root.style.removeProperty(`--cx-tab-${id}-${part}`);
    }
    for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
    if (on) root.setAttribute('data-tab-surfaces', on);
    else root.removeAttribute('data-tab-surfaces');
  }, [cfg, suggestions]);
}
