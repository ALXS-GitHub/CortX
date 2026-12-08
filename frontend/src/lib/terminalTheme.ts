/**
 * Terminal themes (DEV-13 P3): resolution, xterm palette, and the
 * whole-window chrome theming of the Terminal window.
 *
 * A theme (Warp's YAML, see `cortx_core::terminal::themes`) carries one
 * background, one accent, one foreground, 16 ANSI colours and a
 * `darker` / `lighter` hint. Background and accent may be *gradients* in
 * Warp's format (`{top, bottom}` / `{left, right}`): the flat colour is then
 * the blend of the stops (everything that takes a single colour uses it) and
 * the stops themselves paint the window through `themeBackgroundCss`. In the Terminal window the theme drives
 * *everything* the way Warp does: `applyWindowTheme` rewrites the design
 * tokens on `<html>` (canvas, cards, glass, borders, text, accent) so the
 * title bar, the sessions rail, the panes and every popover follow it. The
 * xterm palette is derived from the same object (`themeToXterm`).
 *
 * Transparency: the Terminal window is created transparent. The window
 * background is painted by `.terminal-window-root` with the theme colour at
 * `--terminal-window-alpha` (the "window opacity" setting); the wallpaper
 * layer sits above it and the xterm canvases are see-through, so opacity,
 * wallpaper and acrylic / mica all compose like in Warp.
 */
import type { ITheme } from '@xterm/xterm';
import type {
  AppSettings,
  ChromeMaterialKind,
  TerminalConfig,
  TerminalCursorInactiveStyle,
  TerminalTheme,
  TerminalThemeGradient,
  TerminalThemeImageFit,
  TerminalThemeSummary,
} from '@/types';
import { accentForeground, setAppThemeSuspended } from '@/lib/theme';
import { CONTRAST, parseHex as parseRgb, readableOn, toHex as rgbToHex } from '@/lib/color';

export const DEFAULT_THEME_DARK = 'dark-modern';
export const DEFAULT_THEME_LIGHT = 'light-modern';

/** `window.dispatchEvent(new CustomEvent(OPEN_THEME_PICKER_EVENT))` opens the picker. */
export const OPEN_THEME_PICKER_EVENT = 'cortx:open-theme-picker';

/** Class set on `<html>` while the Terminal window is themed. */
export const WINDOW_THEME_CLASS = 'terminal-window';

// ---------------------------------------------------------------------------
// Resolution
// ---------------------------------------------------------------------------

/** Light / dark mode of the *app* (settings + OS), independent of any theme override on `<html>`. */
export function isAppDark(settings: AppSettings | null | undefined): boolean {
  const mode = settings?.appearance.theme ?? 'system';
  if (mode === 'dark') return true;
  if (mode === 'light') return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

/** Which settings slot the current mode reads (and the picker writes). */
export function themeSlotForMode(terminal: TerminalConfig | undefined, isDark: boolean): 'themeDark' | 'themeLight' {
  if (terminal?.themeFollowsApp === false) return 'themeDark';
  return isDark ? 'themeDark' : 'themeLight';
}

/** Theme key to use for the mode; bundled defaults when nothing is set. */
export function resolveActiveThemeName(terminal: TerminalConfig | undefined, isDark: boolean): string {
  const slot = themeSlotForMode(terminal, isDark);
  const chosen = terminal?.[slot]?.trim();
  if (chosen) return chosen;
  return slot === 'themeDark' ? DEFAULT_THEME_DARK : DEFAULT_THEME_LIGHT;
}

export function clampOpacity(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 100;
  return Math.min(100, Math.max(20, Math.round(value)));
}

// ---------------------------------------------------------------------------
// Colour maths (hex only — the theme format guarantees hex)
// ---------------------------------------------------------------------------

export type Rgba = [number, number, number, number];

export function parseHex(hex: string): Rgba | null {
  const h = hex.trim().replace(/^#/, '');
  const full =
    h.length === 3 || h.length === 4
      ? h
          .split('')
          .map((c) => c + c)
          .join('')
      : h;
  if (full.length !== 6 && full.length !== 8) return null;
  const n = Number.parseInt(full, 16);
  if (Number.isNaN(n)) return null;
  if (full.length === 6) return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
  return [(n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, (n & 255) / 255];
}

function toHex([r, g, b]: Rgba): string {
  return '#' + [r, g, b].map((c) => Math.round(c).toString(16).padStart(2, '0')).join('');
}

/** `rgba()` string of a hex colour with a new alpha. */
export function rgba(hex: string, alpha: number): string {
  const c = parseHex(hex) ?? [128, 128, 128, 1];
  return `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

/** Linear mix of two hex colours (`t` = share of `b`), as hex. */
export function mix(a: string, b: string, t: number): string {
  const ca = parseHex(a) ?? [0, 0, 0, 1];
  const cb = parseHex(b) ?? [0, 0, 0, 1];
  const k = Math.max(0, Math.min(1, t));
  return toHex([ca[0] + (cb[0] - ca[0]) * k, ca[1] + (cb[1] - ca[1]) * k, ca[2] + (cb[2] - ca[2]) * k, 1]);
}

/**
 * `color`, moved in lightness (hue kept) just enough to reach `min`:1
 * against `ground` — Zinc's `accent-text` rule ("the accent's readable
 * version") applied to a terminal theme. An imported theme is free to pick an
 * accent that disappears on its own surfaces (aespa_wda: #0c161f on a dark
 * red); a check mark, a link or a focus ring drawn in it would be invisible.
 * A readable accent comes back unchanged.
 */
function readableHex(color: string, ground: string, min: number): string {
  const c = parseRgb(color);
  const g = parseRgb(ground);
  if (!c || !g) return color;
  return rgbToHex(readableOn(c, g, min));
}

// ---------------------------------------------------------------------------
// Gradients (Warp's `background: {top, bottom}` / `accent: {left, right}`)
// ---------------------------------------------------------------------------

/** Anything carrying a flat colour plus its optional gradient stops. */
export interface GradientColor {
  color: string;
  gradient?: TerminalThemeGradient | null;
}

/** `[from, to, vertical]` of a gradient, `null` when it has no usable pair. */
export function gradientStops(g: TerminalThemeGradient | null | undefined): [string, string, boolean] | null {
  if (!g) return null;
  if (g.top && g.bottom) return [g.top, g.bottom, true];
  if (g.left && g.right) return [g.left, g.right, false];
  return null;
}

/**
 * CSS `background` of a themed surface: a `linear-gradient` when the theme
 * has stops, the flat colour otherwise. `alpha` (0–1) applies to every stop,
 * so the window opacity keeps working over a gradient.
 *
 * Always a `background` *shorthand* value — never assign it to
 * `background-color`, which cannot hold a gradient.
 */
export function gradientCss({ color, gradient }: GradientColor, alpha = 1): string {
  const stops = gradientStops(gradient);
  if (!stops) return alpha >= 1 ? color : rgba(color, alpha);
  const [from, to, vertical] = stops;
  const dir = vertical ? 'to bottom' : 'to right';
  return `linear-gradient(${dir}, ${rgba(from, alpha)}, ${rgba(to, alpha)})`;
}

/** The theme's window background (gradient included) at `alpha`. */
export function themeBackgroundCss(
  theme: { background: string; background_gradient?: TerminalThemeGradient | null },
  alpha = 1
): string {
  return gradientCss({ color: theme.background, gradient: theme.background_gradient }, alpha);
}

/**
 * Same for a picker row / card, which works off the summary DTO (camelCase
 * field names, no `terminal_colors`).
 */
export function themeCanvasCss(theme: TerminalThemeSummary, alpha = 1): string {
  return gradientCss({ color: theme.background, gradient: theme.backgroundGradient }, alpha);
}

/** The summary's accent — a gradient too in a few Warp themes. */
export function themeAccentCss(theme: TerminalThemeSummary): string {
  return gradientCss({ color: theme.accent, gradient: theme.accentGradient });
}

// ---------------------------------------------------------------------------
// xterm palette
// ---------------------------------------------------------------------------

export function themeCursor(theme: TerminalTheme): string {
  return theme.cortx?.cursor ?? theme.foreground;
}

/**
 * Selection colour: the user's setting first (`selectionColor`, any CSS
 * colour), then the theme's `cortx.selection`, then a wash of the accent —
 * the plain grey of a foreground wash reads as dull over a wallpaper.
 */
export function themeSelection(theme: TerminalTheme, override?: string | null): string {
  const custom = override?.trim();
  if (custom) return custom;
  return theme.cortx?.selection ?? rgba(theme.accent, 0.42);
}

/**
 * xterm `ITheme` for a theme. With `transparentBackground` the canvas is
 * see-through (the window root paints the colour, wallpaper on top).
 *
 * A gradient theme cannot reach xterm — its canvas takes one colour — so the
 * palette uses `theme.background`, the blend of the stops computed by the
 * backend. In the Terminal window that colour is invisible anyway (the canvas
 * is transparent and the root paints the real gradient); in the dock it is
 * the plausible flat stand-in.
 */
export function themeToXterm(
  theme: TerminalTheme,
  opts: { transparentBackground?: boolean; selectionColor?: string | null } = {}
): ITheme {
  const { normal, bright } = theme.terminal_colors;
  const selection = themeSelection(theme, opts.selectionColor);
  return {
    background: opts.transparentBackground ? rgba(theme.background, 0) : theme.background,
    foreground: theme.foreground,
    cursor: themeCursor(theme),
    cursorAccent: theme.cortx?.cursorText ?? theme.background,
    selectionBackground: selection,
    ...(theme.cortx?.selectionText ? { selectionForeground: theme.cortx.selectionText } : {}),
    selectionInactiveBackground:
      theme.cortx?.selectionInactive ?? (opts.selectionColor || theme.cortx?.selection ? selection : rgba(theme.foreground, 0.15)),
    ...(theme.cortx?.scrollbar
      ? {
          scrollbarSliderBackground: theme.cortx.scrollbar,
          scrollbarSliderHoverBackground: theme.cortx.scrollbar,
          scrollbarSliderActiveBackground: theme.cortx.scrollbar,
        }
      : {}),
    black: normal.black,
    red: normal.red,
    green: normal.green,
    yellow: normal.yellow,
    blue: normal.blue,
    magenta: normal.magenta,
    cyan: normal.cyan,
    white: normal.white,
    brightBlack: bright.black,
    brightRed: bright.red,
    brightGreen: bright.green,
    brightYellow: bright.yellow,
    brightBlue: bright.blue,
    brightMagenta: bright.magenta,
    brightCyan: bright.cyan,
    brightWhite: bright.white,
  };
}

// The theme every xterm session should use (set by the theme store; null =
// derive from the app's CSS tokens as before).
let xtermOverride: TerminalTheme | null = null;

const overrideListeners = new Set<() => void>();

export function setXtermThemeOverride(theme: TerminalTheme | null): void {
  if (theme === xtermOverride) return;
  xtermOverride = theme;
  for (const fn of overrideListeners) fn();
}

/**
 * Called when the theme the terminals paint with changes: what it suggests
 * for them (cursor, padding) changes with it.
 */
export function onXtermThemeOverrideChange(fn: () => void): () => void {
  overrideListeners.add(fn);
  return () => overrideListeners.delete(fn);
}

export function getXtermThemeOverride(): TerminalTheme | null {
  return xtermOverride;
}

// ---------------------------------------------------------------------------
// Window chrome
// ---------------------------------------------------------------------------

let windowThemeActive = false;

/** True while `applyWindowTheme` has a theme applied to `<html>` (Terminal window only). */
export function isWindowThemeActive(): boolean {
  return windowThemeActive;
}

const CHROME_TOKENS = [
  '--background',
  '--foreground',
  '--card',
  '--card-foreground',
  '--popover',
  '--popover-foreground',
  '--primary',
  '--primary-foreground',
  '--theme-primary',
  '--secondary',
  '--secondary-foreground',
  '--muted',
  '--muted-foreground',
  '--accent',
  '--accent-foreground',
  '--border',
  '--border-strong',
  '--input',
  '--ring',
  '--text-faint',
  '--accent-border',
  '--bg-sidebar',
  '--bg-glass',
  '--bg-input',
  '--bg-terminal',
  '--terminal-fg',
  '--tab-active-bg',
  '--btn-outline-bg',
  '--canvas-wash',
  '--terminal-window-bg',
  '--terminal-window-alpha',
  '--terminal-window-solid',
  '--glass-blur',
  '--glass-strong-blur',
  '--glass-saturate',
  '--terminal-selection',
  '--terminal-cursor',
  // Zinc's own names: the components read these directly.
  '--bg',
  '--surface',
  '--surface-subtle',
  '--surface-muted',
  '--surface-sunken',
  '--text',
  '--text-muted',
  '--border-control',
  '--accent-hover',
  '--accent-soft',
  '--accent-text',
  '--on-accent',
  '--focus-ring',
] as const;

/**
 * The window's opacity, backdrop effect, and title bar and rail opacity and
 * blur, as they apply: the theme's own (`cortx.window`) for each it sets
 * while `terminal.themeWindowLook` follows the theme (the default), the
 * user's settings otherwise.
 */
export function effectiveWindowLook(
  cfg: TerminalConfig | undefined | null,
  theme: TerminalTheme | null | undefined
): {
  opacity: number | undefined;
  effect: 'none' | 'acrylic' | 'mica' | 'vibrancy';
  chromeOpacity: number | undefined;
  chromeBlur: number | undefined;
  chromeMaterial: ChromeMaterialKind;
} {
  const fromTheme = (cfg?.themeWindowLook ?? 'theme') === 'theme' ? theme?.cortx?.window : null;
  return {
    opacity: fromTheme?.opacity ?? cfg?.windowOpacity,
    effect: fromTheme?.effect ?? cfg?.windowEffect ?? 'none',
    chromeOpacity: fromTheme?.chromeOpacity ?? cfg?.chromeOpacity,
    chromeBlur: fromTheme?.chromeBlur ?? cfg?.chromeBlur,
    chromeMaterial: fromTheme?.chromeMaterial ?? cfg?.chromeMaterial ?? 'blur',
  };
}

/** The cursor and padding as they apply (see `effectiveTerminalLook`). */
export interface TerminalLook {
  cursorStyle: 'block' | 'underline' | 'bar';
  cursorBlink: boolean;
  cursorInactiveStyle: TerminalCursorInactiveStyle;
  padding: number;
  /** The selection colour to use over the theme's own (`themeSelection`); undefined: the theme's. */
  selectionColor: string | undefined;
}

/**
 * Whether the cursor, selection and padding take the theme's suggestions.
 * Unset, they do — unless you had chosen a selection colour before this
 * choice existed: it kept applying over the theme's then, and still does.
 */
export function terminalLookFollowsTheme(cfg: Partial<TerminalConfig> | undefined | null): boolean {
  const look = cfg?.themeTerminalLook;
  if (look) return look === 'theme';
  return !cfg?.selectionColor?.trim();
}

/**
 * The terminals' cursor, selection colour and padding as they apply: the
 * theme's (`cortx.terminal`, `cortx.selection`) for each it suggests while
 * `terminal.themeTerminalLook` follows the theme, the user's settings
 * otherwise.
 */
export function effectiveTerminalLook(cfg: Partial<TerminalConfig> | undefined | null, theme: TerminalTheme | null | undefined): TerminalLook {
  const follows = terminalLookFollowsTheme(cfg);
  const fromTheme = follows ? theme?.cortx?.terminal : null;
  const themeSelection = follows ? theme?.cortx?.selection : null;
  const padding = fromTheme?.padding ?? cfg?.padding;
  return {
    selectionColor: themeSelection ?? (cfg?.selectionColor?.trim() || undefined),
    cursorStyle: fromTheme?.cursorStyle ?? cfg?.cursorStyle ?? 'bar',
    cursorBlink: fromTheme?.cursorBlink ?? cfg?.cursorBlink ?? true,
    cursorInactiveStyle: fromTheme?.cursorInactiveStyle ?? cfg?.cursorInactiveStyle ?? 'outline',
    padding: padding === undefined || !Number.isFinite(padding) ? 8 : Math.min(48, Math.max(0, Math.round(padding))),
  };
}

/**
 * Whether the wallpaper takes the theme's own values. Unset, it does —
 * unless one of yours was set before this choice existed: those kept
 * applying then, and they still do.
 */
export function wallpaperFollowsTheme(cfg: TerminalConfig | undefined | null): boolean {
  const look = cfg?.themeWallpaperLook;
  if (look) return look === 'theme';
  return cfg?.wallpaperOpacity == null && cfg?.wallpaperBlur == null && cfg?.wallpaperFit == null;
}

/**
 * The wallpaper's values as they apply. Following the theme: the theme's
 * where it has one, yours for the rest. Your settings: yours where set, the
 * theme's for the rest.
 */
export function effectiveWallpaper(
  cfg: TerminalConfig | undefined | null,
  theme: TerminalTheme | null | undefined
): { opacity: number; blur: number; fit: TerminalThemeImageFit; dim: number; scale: number; area: 'window' | 'content' } {
  const c = theme?.cortx;
  const theirs = {
    opacity: theme?.background_image?.opacity,
    blur: c?.blur ?? undefined,
    fit: c?.imageFit ?? undefined,
    dim: c?.imageDim ?? undefined,
    scale: c?.imageScale ?? undefined,
    area: c?.imageArea ?? undefined,
  };
  const mine = {
    opacity: cfg?.wallpaperOpacity,
    blur: cfg?.wallpaperBlur,
    fit: cfg?.wallpaperFit,
    dim: cfg?.wallpaperDim,
    scale: cfg?.wallpaperScale,
    area: cfg?.wallpaperArea,
  };
  const [first, then] = wallpaperFollowsTheme(cfg) ? [theirs, mine] : [mine, theirs];
  return {
    opacity: first.opacity ?? then.opacity ?? 100,
    blur: Math.max(0, first.blur ?? then.blur ?? 0),
    fit: first.fit ?? then.fit ?? 'cover',
    dim: Math.max(0, Math.min(90, first.dim ?? then.dim ?? 0)),
    scale: Math.max(5, Math.min(400, first.scale ?? then.scale ?? 100)),
    area: (first.area ?? then.area) === 'content' ? 'content' : 'window',
  };
}

/** User-level look of the window chrome (title bar + rail); see TerminalConfig. */
export interface ChromeLook {
  /** Background alpha of the title bar and rail, 0–100 %. Default 72. */
  chromeOpacity?: number;
  /** Backdrop blur of the title bar and rail, px. Default 20. */
  chromeBlur?: number;
  /** What the title bar and rail are made of (`lib/materials.ts`). Default `blur`. */
  chromeMaterial?: ChromeMaterialKind;
  /** Selection colour override (any CSS colour). */
  selectionColor?: string | null;
}

export const DEFAULT_CHROME_OPACITY = 72;
export const DEFAULT_CHROME_BLUR = 20;

/** The design tokens a theme maps to (also used by the settings preview strip). */
export function chromeTokens(theme: TerminalTheme, opacity = 100, look: ChromeLook = {}): Record<string, string> {
  const dark = theme.details !== 'lighter';
  const bg = theme.background;
  const fg = theme.foreground;
  const ac = theme.accent;
  const alpha = clampOpacity(opacity) / 100;
  // The title bar and rail's material: its opacity and blur only count
  // where it uses them (Transparent: none; Solid: opaque, nothing to blur).
  const material = look.chromeMaterial ?? 'blur';
  const chromeOpacity = Math.max(0, Math.min(100, look.chromeOpacity ?? DEFAULT_CHROME_OPACITY)) / 100;
  const chrome = material === 'clear' ? 0 : material === 'solid' ? 1 : chromeOpacity;
  const chromeBlur = Math.max(0, Math.min(80, look.chromeBlur ?? DEFAULT_CHROME_BLUR));
  const blur = material === 'blur' || material === 'frosted' ? (material === 'frosted' ? Math.max(1, chromeBlur) : chromeBlur) : 0;
  // Surfaces lift towards white on both sides: a dark theme's card is a hair
  // lighter than the canvas, a light theme's card is nearly white.
  const ext = theme.cortx ?? {};
  const card = ext.surface ?? (dark ? mix(bg, '#ffffff', 0.06) : mix(bg, '#ffffff', 0.45));
  // The title bar and rail: the theme's own colour, else the surfaces'.
  const chromeTint = ext.chrome ?? card;
  const glassTint = material === 'frosted' ? mix(chromeTint, '#ffffff', dark ? 0.06 : 0.2) : chromeTint;
  const muted = ext.mutedText ?? mix(fg, bg, 0.35);
  // The accent as text or icon (checks, links, the active item) and as a
  // focus ring: Zinc's `accent-text` / `focus-ring`, the readable versions of
  // the accent — 4.5:1 on the surfaces, 3:1 against the canvas for a ring.
  const accentText = readableHex(ac, card, CONTRAST.text);
  const focusRing = readableHex(ac, bg, CONTRAST.ui);
  return {
    // Transparent: the window root paints the theme colour and the wallpaper,
    // and any `bg-background` surface above them must not hide it. Inverted
    // text (tooltips are `text-background`) uses `--terminal-window-solid`.
    '--background': 'transparent',
    '--foreground': fg,
    '--card': card,
    '--card-foreground': fg,
    '--popover': rgba(card, 0.94),
    '--popover-foreground': fg,
    '--primary': ac,
    '--primary-foreground': accentForeground(ac),
    '--theme-primary': ac,
    '--secondary': mix(bg, fg, 0.1),
    '--secondary-foreground': fg,
    '--muted': mix(bg, fg, 0.08),
    '--muted-foreground': muted,
    // Zinc's `--accent` is the solid accent; the old tint is `--accent-soft`.
    '--accent': ac,
    '--accent-hover': mix(ac, dark ? '#ffffff' : '#000000', 0.12),
    '--accent-soft': rgba(ac, dark ? 0.18 : 0.14),
    '--accent-text': accentText,
    '--on-accent': accentForeground(ac),
    '--focus-ring': focusRing,
    '--accent-foreground': fg,
    // Zinc planes, lifted from the theme's own background like `--card`.
    // `--bg` is see-through for the same reason as `--background`.
    '--bg': 'transparent',
    '--surface': card,
    '--surface-subtle': mix(card, fg, 0.03),
    '--surface-muted': mix(bg, fg, 0.08),
    '--surface-sunken': bg,
    '--text': fg,
    '--text-muted': muted,
    '--border-control': rgba(fg, 0.32),
    '--border': ext.border ?? rgba(fg, 0.12),
    '--border-strong': ext.border ? mix(ext.border, fg, 0.15) : rgba(fg, 0.2),
    '--input': rgba(fg, 0.16),
    '--ring': focusRing,
    '--text-faint': mix(fg, bg, 0.5),
    '--accent-border': rgba(ac, 0.4),
    // The rail a shade lighter than the title bar — except Solid, opaque.
    // Frosted glass scatters light: its tint lifts a little towards white.
    '--bg-sidebar': rgba(glassTint, chrome * (material === 'solid' ? 1 : 0.8) * alpha),
    '--bg-glass': rgba(glassTint, chrome * alpha),
    '--glass-blur': `${blur}px`,
    '--glass-strong-blur': `${blur}px`,
    // No saturation boost over a wallpaper: the app skin punches colours up
    // by 1.5×, which made the rail and title bar look garish (worse the more
    // see-through they are).
    '--glass-saturate': material === 'frosted' ? '170%' : '100%',
    '--bg-input': rgba(card, 0.9),
    // Panes are see-through: the root paints the colour, wallpaper above.
    '--bg-terminal': 'transparent',
    '--terminal-fg': fg,
    '--tab-active-bg': ext.tabActive ?? rgba(ac, 0.18),
    '--btn-outline-bg': rgba(card, 0.7),
    '--canvas-wash': 'none',
    // A `background` shorthand: a gradient theme paints its stops here, so
    // the whole window carries the gradient the file asks for.
    '--terminal-window-bg': themeBackgroundCss(theme, alpha),
    '--terminal-window-solid': bg,
    '--terminal-window-alpha': alpha.toFixed(3),
    '--terminal-selection': themeSelection(theme, look.selectionColor),
    '--terminal-cursor': themeCursor(theme),
  };
}

/**
 * Theme the whole Terminal window: rewrite the design tokens on `<html>`
 * and set the `dark` class from the theme's `details`. `null` restores the
 * app's own look (`dark` per `opts.dark`, accent from the theme store).
 */
export function applyWindowTheme(
  theme: TerminalTheme | null,
  opts: { opacity?: number; dark?: boolean; look?: ChromeLook } = {}
): void {
  const root = document.documentElement;
  if (!theme) {
    if (!windowThemeActive) return;
    windowThemeActive = false;
    for (const token of CHROME_TOKENS) root.style.removeProperty(token);
    root.classList.remove(WINDOW_THEME_CLASS);
    if (opts.dark !== undefined) root.classList.toggle('dark', opts.dark);
    // Put the app's own colours back (the Zinc engine writes them inline too).
    setAppThemeSuspended(false);
    return;
  }
  setAppThemeSuspended(true);
  const tokens = chromeTokens(theme, opts.opacity, opts.look);
  for (const [name, value] of Object.entries(tokens)) root.style.setProperty(name, value);
  root.classList.add(WINDOW_THEME_CLASS);
  root.classList.toggle('dark', theme.details !== 'lighter');
  windowThemeActive = true;
}

// ---------------------------------------------------------------------------
// Dock chrome (main window)
// ---------------------------------------------------------------------------

/**
 * How much of the terminal theme the dock of the main window takes.
 *
 * - `app` — nothing: the dock keeps the app skin, panes included.
 * - `canvas` — the panes only. The xterm palette follows the theme, the
 *   header and the tab rows stay the app's. This is what "on" used to mean,
 *   and it is what ticket #38 is about: a slab of the theme colour dropped
 *   into a light interface with white chrome around it.
 * - `chrome` — the whole dock, the way the Terminal window does it. One
 *   answer to one question in both places.
 */
export type DockThemeMode = 'app' | 'canvas' | 'chrome';

/**
 * The dock's theme mode. The old `dockUsesTerminalTheme` boolean is migrated
 * to `dockTheme` when the settings are read (Rust, `TerminalConfig`). The
 * value is still validated rather than trusted: `settings.json` is a file on
 * disk a user can edit.
 */
export function dockThemeMode(terminal: TerminalConfig | null | undefined): DockThemeMode {
  const raw = terminal?.dockTheme;
  if (raw === 'app' || raw === 'canvas' || raw === 'chrome') return raw;
  return 'app';
}

/**
 * The design tokens of a *docked* panel: `chromeTokens` with the handful of
 * values that only make sense in a transparent, full-screen window put back
 * on their feet.
 *
 * The dock is embedded in the main window — nothing shows through it, there
 * is no wallpaper layer and no window opacity — so every surface the Terminal
 * window leaves see-through (`--background`, `--bg-terminal`) is opaque here,
 * and the flat colour is used even for a gradient theme, because the xterm
 * canvas below can only hold one colour (see `themeToXterm`).
 *
 * Everything else is deliberately *not* re-derived: the same theme must read
 * the same in the dock and in the window, and `chromeTokens` is where that
 * derivation lives — including the two traps it already avoids (surfaces are
 * lifted from the theme's own background, never from `--foreground` at a high
 * percentage; the saturation boost of the app skin is off).
 */
export function dockChromeTokens(theme: TerminalTheme, look: ChromeLook = {}): Record<string, string> {
  const base = chromeTokens(theme, 100, look);
  const dark = theme.details !== 'lighter';
  const bg = theme.background;
  const card = dark ? mix(bg, '#ffffff', 0.06) : mix(bg, '#ffffff', 0.45);
  const chrome = Math.max(0, Math.min(100, look.chromeOpacity ?? DEFAULT_CHROME_OPACITY)) / 100;
  const tokens: Record<string, string> = {
    ...base,
    '--background': bg,
    '--bg': bg,
    '--bg-terminal': bg,
    // No window alpha to fold in: the dock never lets the desktop through.
    '--bg-sidebar': rgba(card, chrome * 0.8),
    '--bg-glass': rgba(card, chrome),
    // What the panel itself is painted with.
    '--dock-bg': bg,
    // The header and the tab rows, lifted further than `--card`: the Terminal
    // window separates its title bar from its panes with a blur and a
    // wallpaper behind both, and the dock has neither. Flat on flat, 6 % is
    // invisible — the rows have to step forward on colour alone or they stop
    // reading as chrome, which is exactly the half of the job the dock was
    // already doing badly.
    '--dock-chrome': mix(bg, '#ffffff', dark ? 0.12 : 0.5),
    // The edge between two worlds. `--border` inside the dock is the theme's
    // foreground at 12 %, which vanishes against the app's light canvas above
    // it, so the top line gets its own colour: the theme's background pushed
    // towards black. Dark enough to draw a line on a white app, and still a
    // colour belonging to the panel it closes.
    '--dock-edge': mix(bg, '#000000', dark ? 0.4 : 0.22),
    // A lit top edge inside the panel, the way a card catches the light.
    // Always white, never the foreground: on a light theme the foreground is
    // dark and this would double the edge line into a 2 px band instead of
    // fading out of the way, which is what it should do there.
    '--dock-edge-inner': rgba('#ffffff', dark ? 0.12 : 0.6),
  };
  // Window-only knobs: they mean nothing on a subtree of the main window and
  // would only confuse anything reading them there.
  for (const key of ['--terminal-window-bg', '--terminal-window-solid', '--terminal-window-alpha', '--canvas-wash']) {
    delete tokens[key];
  }
  return tokens;
}
