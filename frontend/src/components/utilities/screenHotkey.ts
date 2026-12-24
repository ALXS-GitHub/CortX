import { DEFAULT_SCREEN_HOTKEYS, type ScreenToolId } from '@/lib/screenTools';
import { useAppStore } from '@/stores/appStore';
import type { ScreenToolsSettings } from '@/types';

export const SETTING: Record<ScreenToolId, Exclude<keyof ScreenToolsSettings, 'frozen'>> = {
  draw: 'drawHotkey',
  picker: 'pickerHotkey',
  ruler: 'rulerHotkey',
  capture: 'captureHotkey',
  text: 'textHotkey',
  zoom: 'zoomHotkey',
};

/** The shortcut in force for a tool (its default when none is stored). */
export function useScreenHotkey(tool: ScreenToolId): string {
  const stored = useAppStore((s) => s.settings?.screenTools?.[SETTING[tool]]);
  return stored ?? DEFAULT_SCREEN_HOTKEYS[tool];
}

