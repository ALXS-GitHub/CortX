/**
 * The screen tools (screen pen, colour picker, screen ruler, region
 * capture, text extractor, presentation zoom): opened from Utilities or from their global shortcuts, shown in
 * the `screen-overlay` window over every app (`src-tauri/src/screen_tools.rs`).
 *
 * Their preferences are in localStorage, under `cortx:screen:<tool>`: the
 * overlay and the main window share the origin, so what the Utilities panel
 * sets is what the overlay reads when it opens.
 */
import { invoke } from '@tauri-apps/api/core';

export type ScreenToolId = 'draw' | 'picker' | 'ruler' | 'capture' | 'text' | 'zoom';
export const SCREEN_TOOLS: ScreenToolId[] = ['draw', 'picker', 'ruler', 'capture', 'text', 'zoom'];

/** Default global shortcuts (the Rust side has the same). */
export const DEFAULT_SCREEN_HOTKEYS: Record<ScreenToolId, string> = {
  draw: 'CmdOrCtrl+Alt+Shift+D',
  picker: 'CmdOrCtrl+Alt+Shift+C',
  ruler: 'CmdOrCtrl+Alt+Shift+M',
  capture: 'CmdOrCtrl+Alt+Shift+S',
  text: 'CmdOrCtrl+Alt+Shift+T',
  zoom: 'CmdOrCtrl+Alt+Shift+Z',
};

/**
 * Whether a tool works on a frozen image of the screen or over the live one,
 * unless changed on its page (the Rust side has the same): what one selects,
 * reads or presents holds still, the others leave the apps alive.
 */
export const DEFAULT_FROZEN: Record<ScreenToolId, boolean> = {
  draw: false,
  picker: false,
  ruler: false,
  capture: true,
  text: true,
  zoom: true,
};

export interface ScreenSession {
  tool: ScreenToolId;
  nonce: number;
  /** The monitor, in physical pixels. */
  x: number;
  y: number;
  width: number;
  height: number;
  scale: number;
  /** On a frozen image, or over the live screen. */
  frozen: boolean;
  /** Whether the tool can go live on this system. */
  canLive: boolean;
  frameWidth: number;
  frameHeight: number;
  /** `permission` (macOS Screen Recording), or what failed. */
  error: string | null;
}

export interface ScreenFrame {
  width: number;
  height: number;
  data: Uint8ClampedArray<ArrayBuffer>;
}

/** A region of the screen, in the monitor's physical pixels. */
export interface ScreenRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The pixels of a region: `x`/`y` say where they start. */
export interface ScreenPatch extends ScreenFrame {
  x: number;
  y: number;
}

export interface HotkeyStatus {
  tool: ScreenToolId;
  combo: string;
  error: string | null;
}

export const openScreenTool = (tool: ScreenToolId) => invoke<void>('open_screen_tool', { tool });
/** From the command palette: CortX steps aside first when it was only up for the palette. */
export const openScreenToolFromPalette = (tool: ScreenToolId) => invoke<void>('open_screen_tool_from_palette', { tool });
export const closeScreenTool = () => invoke<void>('close_screen_tool');
export const screenToolSession = () => invoke<ScreenSession | null>('screen_tool_session');
export const screenToolHotkeys = (reload: boolean) => invoke<HotkeyStatus[]>('screen_tool_hotkeys', { reload });
/** `follow`: the pointer's place comes as `screen-tool-cursor` events meanwhile. */
export const setPassthrough = (enabled: boolean, rects: ScreenRegion[], follow = false) =>
  invoke<void>('screen_tool_passthrough', { enabled, rects, follow });
export const notifyMain = (kind: 'color' | 'capture' | 'measure' | 'text', value: string) =>
  invoke<void>('screen_tool_notify', { kind, value });
export const defaultCaptureFolder = () => invoke<string>('screen_tool_default_folder');
/** The text in a region of the frozen screen (frame pixels), one line per line. */
export const recognizeText = (region: { x: number; y: number; width: number; height: number }) =>
  invoke<string>('screen_tool_ocr', {
    x: Math.round(region.x),
    y: Math.round(region.y),
    width: Math.round(region.width),
    height: Math.round(region.height),
  });

/** PNG bytes to the clipboard, as an image (the raw body: no JSON array). */
export const copyPngToClipboard = (png: Uint8Array) => invoke<void>('screen_tool_copy_png', png);

function toFrame(buffer: ArrayBuffer): ScreenFrame | null {
  if (buffer.byteLength < 8) return null;
  const head = new DataView(buffer, 0, 8);
  const width = head.getUint32(0, true);
  const height = head.getUint32(4, true);
  if (!width || !height || buffer.byteLength < 8 + width * height * 4) return null;
  return { width, height, data: new Uint8ClampedArray(buffer, 8, width * height * 4) };
}

/** The frozen screen of the current session. */
export async function fetchFrame(): Promise<ScreenFrame | null> {
  return toFrame(await invoke<ArrayBuffer>('screen_tool_frame'));
}

/** Freeze the screen as it is now (its image), or let it live again (null). */
export async function setScreenFrozen(frozen: boolean): Promise<ScreenFrame | null> {
  return toFrame(await invoke<ArrayBuffer>('screen_tool_set_frozen', { frozen }));
}

/** Pixels of the live screen, without the overlay. */
export async function sampleScreen(region: ScreenRegion): Promise<ScreenPatch> {
  const buffer = await invoke<ArrayBuffer>('screen_tool_sample', {
    x: Math.max(0, Math.floor(region.x)),
    y: Math.max(0, Math.floor(region.y)),
    width: Math.max(1, Math.ceil(region.width)),
    height: Math.max(1, Math.ceil(region.height)),
  });
  const head = new DataView(buffer, 0, 16);
  const [x, y, width, height] = [0, 4, 8, 12].map((at) => head.getUint32(at, true));
  return { x, y, width, height, data: new Uint8ClampedArray(buffer, 16, width * height * 4) };
}

/** The live screen under the overlay. */
export async function captureBelow(): Promise<ScreenFrame | null> {
  return toFrame(await invoke<ArrayBuffer>('screen_tool_capture_below'));
}

// ---------------------------------------------------------------- preferences

export type ColorFormat = 'hex' | 'rgb' | 'hsl' | 'hsv' | 'oklch';
export const COLOR_FORMATS: ColorFormat[] = ['hex', 'rgb', 'hsl', 'hsv', 'oklch'];

export interface PickerPrefs {
  format: ColorFormat;
  uppercase: boolean;
  /** Most recent first, as `#rrggbb`. */
  history: string[];
}

export interface CapturePrefs {
  /** What Enter does: copy the image, save it, or both. */
  action: 'copy' | 'save' | 'both';
  /** Empty: Pictures/CortX. */
  folder: string;
}

export interface RulerPrefs {
  mode: 'spacing' | 'horizontal' | 'vertical' | 'bounds';
  /** How different a pixel must be to count as an edge (0–255). */
  tolerance: number;
}

export interface DrawPrefs {
  color: string;
  size: number;
  /** Where the toolbar was left (CSS pixels from the top left), or none: top centre. */
  toolbar: { x: number; y: number } | null;
  /** The laser's ink fades after this many milliseconds. */
  laserFade: number;
}

export interface TextPrefs {
  /** Keep the line breaks as on screen, or join the lines into one paragraph. */
  keepLines: boolean;
  /** The last texts read, most recent first. */
  history: string[];
}

export interface ZoomPrefs {
  /** How much it zooms when it opens. */
  start: number;
  color: string;
}

export interface ScreenPrefs {
  picker: PickerPrefs;
  capture: CapturePrefs;
  ruler: RulerPrefs;
  draw: DrawPrefs;
  text: TextPrefs;
  zoom: ZoomPrefs;
}

export const DEFAULT_SCREEN_PREFS: ScreenPrefs = {
  picker: { format: 'hex', uppercase: false, history: [] },
  capture: { action: 'copy', folder: '' },
  ruler: { mode: 'spacing', tolerance: 24 },
  draw: { color: '#ef4444', size: 1, toolbar: null, laserFade: 1400 },
  text: { keepLines: true, history: [] },
  zoom: { start: 2, color: '#ef4444' },
};

const KEY = (tool: keyof ScreenPrefs) => `cortx:screen:${tool}`;

export function readScreenPrefs<K extends keyof ScreenPrefs>(tool: K): ScreenPrefs[K] {
  try {
    const raw = localStorage.getItem(KEY(tool));
    return { ...DEFAULT_SCREEN_PREFS[tool], ...(raw ? (JSON.parse(raw) as Partial<ScreenPrefs[K]>) : {}) };
  } catch {
    return { ...DEFAULT_SCREEN_PREFS[tool] };
  }
}

export function writeScreenPrefs<K extends keyof ScreenPrefs>(tool: K, patch: Partial<ScreenPrefs[K]>): ScreenPrefs[K] {
  const next = { ...readScreenPrefs(tool), ...patch };
  try {
    localStorage.setItem(KEY(tool), JSON.stringify(next));
  } catch {
    // Private mode or full: the tool still works, it forgets.
  }
  return next;
}

/** A colour just picked goes first in the history (24 kept, no duplicates). */
export function rememberColor(hex: string): string[] {
  const history = [hex, ...readScreenPrefs('picker').history.filter((h) => h !== hex)].slice(0, 24);
  writeScreenPrefs('picker', { history });
  return history;
}

/** A text just read goes first in the history (10 kept). */
export function rememberText(text: string): void {
  const history = [text, ...readScreenPrefs('text').history.filter((t) => t !== text)].slice(0, 10);
  writeScreenPrefs('text', { history });
}

/** `CortX 2026-12-24 14.03.22.png` */
export function captureFileName(date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `CortX ${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())} ${p(date.getHours())}.${p(date.getMinutes())}.${p(date.getSeconds())}.png`;
}
