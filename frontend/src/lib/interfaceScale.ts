/**
 * How big CortX's interface is: a **size** (Settings > Appearance, kept in the
 * settings, the same in every window) and a **zoom** on top of it (Ctrl+= /
 * Ctrl+− / Ctrl+0 in the main window, the palette in a Terminal window; back
 * to 100 % of the size with Ctrl+0). The two never move each other.
 *
 * Applied as the webview's own zoom — everything scales as a page does in a
 * browser, menus and dialogs included. The terminals and the agent view have
 * sizes of their own: they divide by this scale (`interfaceScale()`) so it
 * leaves them as they were.
 */
import { useEffect } from 'react';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { create } from 'zustand';
import { useAppStore } from '@/stores/appStore';

/** The sizes offered in Settings, in %. */
export const INTERFACE_SIZES = [80, 90, 100, 110, 125, 150] as const;

/** The zoom's steps, as a browser has them. */
const ZOOM_STEPS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
const ZOOM_KEY = 'cortx.interfaceZoom';

function readZoom(): number {
  try {
    const n = Number(localStorage.getItem(ZOOM_KEY));
    return ZOOM_STEPS.includes(n) ? n : 1;
  } catch {
    return 1;
  }
}

/** The zoom of this window (remembered in this browser, a convenience). */
export const useInterfaceZoom = create<{ zoom: number }>(() => ({ zoom: readZoom() }));

/** The size from the settings, as a factor (1 = 100 %). */
export function interfaceSize(percent: unknown = useAppStore.getState().settings?.appearance?.interfaceSize): number {
  const n = typeof percent === 'number' && Number.isFinite(percent) ? percent : 100;
  return Math.max(50, Math.min(200, n)) / 100;
}

/** Size × zoom: what the whole page is scaled by. */
export function interfaceScale(): number {
  return interfaceSize() * useInterfaceZoom.getState().zoom;
}

/** The same, in a component (re-renders when either changes). */
export function useInterfaceScale(): number {
  const size = useAppStore((s) => interfaceSize(s.settings?.appearance?.interfaceSize));
  const zoom = useInterfaceZoom((s) => s.zoom);
  return size * zoom;
}

/** One step in (1), out (-1), or back to 100 % of the size (0). */
export function zoomInterface(direction: 1 | -1 | 0) {
  const current = useInterfaceZoom.getState().zoom;
  let next = 1;
  if (direction !== 0) {
    const i = ZOOM_STEPS.findIndex((s) => s >= current - 1e-6);
    const at = i < 0 ? ZOOM_STEPS.length - 1 : i;
    next = ZOOM_STEPS[Math.max(0, Math.min(ZOOM_STEPS.length - 1, at + direction))];
  }
  useInterfaceZoom.setState({ zoom: next });
  try {
    localStorage.setItem(ZOOM_KEY, String(next));
  } catch {
    // Not remembered: fine.
  }
}

const listeners = new Set<() => void>();

/** Called after the scale changed (the terminals re-measure their font). */
export function onInterfaceScaleChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// NaN: the first pass always applies (a reloaded webview keeps its last zoom).
let applied = Number.NaN;

function apply() {
  const scale = interfaceScale();
  if (Math.abs(scale - applied) < 1e-6) return;
  applied = scale;
  getCurrentWebview()
    .setZoom(scale)
    .catch((error) => console.warn('Interface size not applied:', error));
  for (const fn of listeners) fn();
}

/** Keep this window's webview at the interface's scale. Mount once per window. */
export function useInterfaceScaleSync() {
  useEffect(() => {
    apply();
    const offSettings = useAppStore.subscribe(apply);
    const offZoom = useInterfaceZoom.subscribe(apply);
    return () => {
      offSettings();
      offZoom();
    };
  }, []);
}
