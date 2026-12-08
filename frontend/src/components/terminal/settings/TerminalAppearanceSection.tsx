/**
 * Terminal › Theme & window (ticket #64): the theme per mode and the dock,
 * the cursor and the selection, the Terminal window's own look and the
 * wallpaper overrides. Store-backed, like every terminal page.
 *
 * The theme has two editors on purpose: the selects here, and the picker
 * (search, live preview, Warp imports) they open. Both write the same three
 * fields (`themeDark`, `themeLight`, `themeFollowsApp`).
 */
import { useEffect, useMemo, useState } from 'react';
import { Minus, Palette, RectangleHorizontal, TextCursor, Underline } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/Segmented';
import { ColorField } from '@/components/ui/ColorField';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { CONTROL_WIDTH, SectionBody } from '@/components/settings/SettingsPrimitives';
import { ThemePicker, ThemeSwatches } from '@/components/terminal/theme/ThemePicker';
import { ThemeStudio } from '@/components/terminal/theme/ThemeStudio';
import { Group, SelectField, SettingField, SliderField, SwitchField, NumberField } from './controls';
import { useTerminalSettings } from './useTerminalSettings';
import { INTERFACE_SIZES } from '@/lib/interfaceScale';
import { MaterialPicker, MaterialPreview } from '@/components/settings/MaterialPicker';
import { LookChoice } from './LookChoice';
import { lookChanges } from './lookChanges';
import { saveThemeSuggestions } from './themeSuggestions';
import { describeMaterial, materialKind, readMaterial, type MaterialKind } from '@/lib/materials';
import { useTerminalThemeStore, useCurrentTerminalTheme } from '@/stores/terminalThemeStore';
import { useAppStore } from '@/stores/appStore';
import { useT, type Messages } from '@/i18n';
import {
  DEFAULT_CHROME_BLUR,
  DEFAULT_CHROME_OPACITY,
  DEFAULT_THEME_DARK,
  DEFAULT_THEME_LIGHT,
  clampOpacity,
  dockThemeMode,
  effectiveTerminalLook,
  effectiveWallpaper,
  effectiveWindowLook,
  wallpaperFollowsTheme,
  isAppDark,
  mix,
  rgba,
  themeAccentCss,
  themeCanvasCss,
} from '@/lib/terminalTheme';
import type {
  ChromeMaterialKind,
  TerminalConfig,
  TerminalCursorInactiveStyle,
  TerminalDockTheme,
  TerminalThemeSummary,
  TerminalThemeImageFit,
  TerminalThemeTerminal,
  TerminalThemeWindow,
} from '@/types';
import type { TerminalLook } from '@/lib/terminalTheme';

const IS_WINDOWS = /Windows/i.test(navigator.userAgent);
const IS_MAC = /Mac/i.test(navigator.userAgent);

type WindowEffect = NonNullable<TerminalConfig['windowEffect']>;
/** This page's texts. */
type ThemeText = Messages['settings']['terminal']['themePage'];

/** The title bar and rail are the theme's own chrome: no "Theme" material. */
const CHROME_KINDS: readonly MaterialKind[] = ['clear', 'tint', 'blur', 'frosted', 'solid'];

/** A theme's window suggestions, in words ("88 % opacity, acrylic"). */
function describeSuggestions(a: ThemeText, w: TerminalThemeWindow | null | undefined): string[] {
  if (!w) return [];
  const s = a.suggestion;
  const out: string[] = [];
  if (w.opacity != null) out.push(s.opacity(w.opacity));
  if (w.effect) out.push(w.effect === 'none' ? s.noEffect : s.effect(w.effect));
  if (w.chromeMaterial != null) out.push(s.chromeMaterial(materialKind(w.chromeMaterial).label.toLowerCase()));
  if (w.chromeOpacity != null) out.push(s.chromeOpacity(w.chromeOpacity));
  if (w.chromeBlur != null) out.push(s.blur(w.chromeBlur));
  if (w.interfaceSize != null) out.push(s.interfaceSize(w.interfaceSize));
  return out;
}

/** A cursor shape in words ("Bar"). */
const cursorWord = (a: ThemeText, style: string) =>
  style === 'block' ? a.cursorBlock : style === 'underline' ? a.cursorUnderline : a.cursorBar;

/** A theme's cursor and padding suggestions, in words ("bar cursor, steady"). */
function describeTerminal(a: ThemeText, t: TerminalThemeTerminal | null | undefined): string[] {
  if (!t) return [];
  const s = a.suggestion;
  const out: string[] = [];
  if (t.cursorStyle) out.push(s.cursor(cursorWord(a, t.cursorStyle).toLowerCase()));
  if (t.cursorBlink != null) out.push(s.blink(t.cursorBlink));
  if (t.cursorInactiveStyle) out.push(s.inactive((a.inactiveWords[t.cursorInactiveStyle] ?? t.cursorInactiveStyle).toLowerCase()));
  if (t.padding != null) out.push(s.padding(t.padding));
  return out;
}

/** The rows a cursor and padding change shows, from two looks. */
function terminalRows(a: ThemeText, from: TerminalLook | null, to: TerminalLook) {
  const notSuggested = a.notSuggested;
  return [
    { label: a.cursor, from: from ? cursorWord(a, from.cursorStyle) : notSuggested, to: cursorWord(a, to.cursorStyle) },
    { label: a.blink, from: from ? (from.cursorBlink ? a.blinkOn : a.blinkOff) : notSuggested, to: to.cursorBlink ? a.blinkOn : a.blinkOff },
    {
      label: a.inactive,
      from: from ? (a.inactiveWords[from.cursorInactiveStyle] ?? from.cursorInactiveStyle) : notSuggested,
      to: a.inactiveWords[to.cursorInactiveStyle] ?? to.cursorInactiveStyle,
    },
    { label: a.padding, from: from ? `${from.padding} px` : notSuggested, to: `${to.padding} px` },
  ];
}

/** The title bar and rail as a material, in words ("Blurred, 72 %, 20 px"). */
function chromeWords(kind: ChromeMaterialKind | null | undefined, opacity: number | null | undefined, blur: number | null | undefined) {
  return describeMaterial(
    readMaterial({ kind: kind ?? 'blur', opacity: opacity ?? DEFAULT_CHROME_OPACITY, blur: blur ?? DEFAULT_CHROME_BLUR })
  );
}

/** The window values of a look, as settings (only those it has). */
function windowValues(look: ReturnType<typeof effectiveWindowLook>): Partial<TerminalConfig> {
  const out: Partial<TerminalConfig> = { windowEffect: look.effect };
  if (look.opacity !== undefined) out.windowOpacity = clampOpacity(look.opacity);
  if (look.chromeOpacity !== undefined) out.chromeOpacity = look.chromeOpacity;
  if (look.chromeBlur !== undefined) out.chromeBlur = look.chromeBlur;
  out.chromeMaterial = look.chromeMaterial;
  if (look.interfaceSize !== undefined) out.interfaceSize = look.interfaceSize;
  return out;
}
type CursorStyle = NonNullable<TerminalConfig['cursorStyle']>;
type WallpaperFit = TerminalThemeImageFit;

/** The backdrop effects of this platform (their names: `themePage.effects`). */
const EFFECT_OPTIONS: WindowEffect[] = IS_WINDOWS ? ['none', 'acrylic', 'mica'] : IS_MAC ? ['none', 'vibrancy'] : ['none'];

/** The system blur a "Blurred" window uses here (none on Linux). */
const SYSTEM_BLUR: WindowEffect | null = IS_WINDOWS ? 'acrylic' : IS_MAC ? 'vibrancy' : null;
const WINDOW_KINDS: readonly MaterialKind[] = SYSTEM_BLUR ? ['tint', 'blur', 'solid'] : ['tint', 'solid'];
const windowHints = (a: ThemeText): Partial<Record<MaterialKind, string>> => ({
  tint: a.windowHints.tint,
  blur: IS_WINDOWS ? a.windowHints.blurWindows : a.windowHints.blurMac,
  solid: a.windowHints.solid,
});

/** The window as a material: its opacity and the system effect behind it. */
function windowMaterial(opacity: number, effect: WindowEffect) {
  return readMaterial({ kind: effect !== 'none' ? 'blur' : opacity >= 100 ? 'solid' : 'tint', opacity, blur: 0 });
}

/** The window in words ("Tinted, 85 %", "Acrylic, 90 %", "Solid"). */
function windowWords(a: ThemeText, opacity: number | undefined, effect: WindowEffect): string {
  const o = clampOpacity(opacity);
  if (effect !== 'none') return a.windowWords.effect(a.effects[effect] ?? effect, o);
  return o >= 100 ? a.windowWords.solid : a.windowWords.tinted(o);
}

/** The window's look as one set of values (a draft of the theme's suggestions, or what applies). */
interface WinValues {
  opacity: number;
  effect: WindowEffect;
  chromeMaterial: ChromeMaterialKind;
  chromeOpacity: number;
  chromeBlur: number;
  interfaceSize: number;
}

function shownWinOf(look: ReturnType<typeof effectiveWindowLook>): WinValues {
  return {
    opacity: clampOpacity(look.opacity),
    effect: look.effect,
    chromeMaterial: look.chromeMaterial,
    chromeOpacity: look.chromeOpacity ?? DEFAULT_CHROME_OPACITY,
    chromeBlur: look.chromeBlur ?? DEFAULT_CHROME_BLUR,
    interfaceSize: look.interfaceSize ?? 100,
  };
}

/** The wallpaper fits, in the order the select shows them (their names: `themePage.fits`). */
const FITS: WallpaperFit[] = ['cover', 'contain', 'stretch', 'fit-width', 'fit-height', 'tile', 'center'];

function ThemeSelect({
  id,
  value,
  fallback,
  themes,
  disabled,
  onChange,
}: {
  id: string;
  value: string | undefined;
  fallback: string;
  themes: TerminalThemeSummary[];
  disabled?: boolean;
  onChange: (key: string) => void;
}) {
  const a = useT().settings.terminal.themePage;
  const bundled = themes.filter((t) => t.source === 'bundled');
  const imported = themes.filter((t) => t.source !== 'bundled');
  const current = value?.trim() || fallback;
  const known = themes.some((t) => t.key === current);
  const item = (t: TerminalThemeSummary) => (
    <SelectItem key={t.key} value={t.key}>
      <span className="flex items-center gap-2">
        <ThemeSwatches theme={t} />
        {t.name}
      </span>
    </SelectItem>
  );
  return (
    <Select value={current} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger id={id} className={CONTROL_WIDTH}>
        <SelectValue placeholder={a.chooseTheme} />
      </SelectTrigger>
      <SelectContent>
        {!known && (
          <SelectItem value={current}>
            <span className="text-muted-foreground">{a.missing(current)}</span>
          </SelectItem>
        )}
        {bundled.length > 0 && (
          <SelectGroup>
            <SelectLabel>{a.bundled}</SelectLabel>
            {bundled.map(item)}
          </SelectGroup>
        )}
        {imported.length > 0 && (
          <SelectGroup>
            <SelectLabel>{a.imported}</SelectLabel>
            {imported.map(item)}
          </SelectGroup>
        )}
      </SelectContent>
    </Select>
  );
}

/**
 * A tiny mock of the Terminal window in the theme's colours. Its colours are
 * the theme's, not the app's: it is a picture of the terminal, the one place
 * on this page where a hex value is the point. The checkerboard stands in for
 * the desktop behind a translucent window.
 */
function PreviewStrip({
  theme,
  opacity,
  cursorStyle,
  padding,
}: {
  theme: TerminalThemeSummary | null;
  opacity: number;
  cursorStyle: CursorStyle;
  padding: number;
}) {
  const a = useT().settings.terminal.themePage;
  if (!theme) {
    return (
      <div className="grid h-28 place-items-center rounded-sm border border-dashed border-border-strong text-xs text-faint">
        {a.previewEmpty}
      </div>
    );
  }
  const dark = theme.details !== 'lighter';
  const alpha = clampOpacity(opacity) / 100;
  const card = dark ? mix(theme.background, '#ffffff', 0.06) : mix(theme.background, '#ffffff', 0.45);
  const muted = mix(theme.foreground, theme.background, 0.35);
  const [black, red, green, yellow, blue, magenta, cyan] = theme.swatches;
  const cursor: React.CSSProperties =
    cursorStyle === 'block'
      ? { display: 'inline-block', width: '0.6em', height: '1.1em', background: theme.foreground, verticalAlign: 'text-bottom' }
      : cursorStyle === 'underline'
        ? { display: 'inline-block', width: '0.6em', height: '1.1em', borderBottom: `2px solid ${theme.foreground}`, verticalAlign: 'text-bottom' }
        : { display: 'inline-block', width: '2px', height: '1.1em', background: theme.foreground, verticalAlign: 'text-bottom' };
  return (
    <div
      className="overflow-hidden rounded-sm border border-border-strong font-mono text-[11px] leading-relaxed"
      style={{
        backgroundImage:
          'linear-gradient(45deg, rgba(128,128,128,.25) 25%, transparent 25%, transparent 75%, rgba(128,128,128,.25) 75%), linear-gradient(45deg, rgba(128,128,128,.25) 25%, transparent 25%, transparent 75%, rgba(128,128,128,.25) 75%)',
        backgroundSize: '12px 12px',
        backgroundPosition: '0 0, 6px 6px',
      }}
    >
      {/* `themeCanvasCss` carries a `{top, bottom}` gradient when the theme has one. */}
      <div style={{ background: themeCanvasCss(theme, alpha), color: theme.foreground }}>
        <div
          className="flex h-6 items-center gap-2 border-b px-2"
          style={{ background: rgba(card, 0.72 * alpha), borderColor: rgba(theme.foreground, 0.12), color: muted }}
        >
          <span className="size-2 rounded-full" style={{ background: themeAccentCss(theme) }} />
          Terminal — {theme.name}
        </div>
        <div className="flex">
          <div
            className="flex w-20 shrink-0 flex-col gap-1 border-r p-1.5"
            style={{ background: rgba(card, 0.55 * alpha), borderColor: rgba(theme.foreground, 0.12) }}
          >
            <span className="truncate rounded-xs px-1.5 py-0.5" style={{ background: rgba(theme.accent, 0.18) }}>
              pwsh
            </span>
            <span className="truncate px-1.5 py-0.5" style={{ color: muted }}>
              bun dev
            </span>
            <span className="truncate px-1.5 py-0.5" style={{ color: muted }}>
              claude
            </span>
          </div>
          <pre className="m-0 min-w-0 flex-1 overflow-hidden whitespace-pre" style={{ padding: `${Math.min(padding, 16)}px` }}>
            <span style={{ color: green }}>~/cortx</span> <span style={{ color: theme.accent }}>❯</span> git status{'\n'}
            <span style={{ color: red }}>red</span> <span style={{ color: green }}>green</span>{' '}
            <span style={{ color: yellow }}>yellow</span> <span style={{ color: blue }}>blue</span>{' '}
            <span style={{ color: magenta }}>magenta</span> <span style={{ color: cyan }}>cyan</span>{' '}
            <span style={{ color: black }}>black</span>{'\n'}
            <span style={{ color: green }}>~/cortx</span> <span style={{ color: theme.accent }}>❯</span> <span style={cursor} />
          </pre>
        </div>
      </div>
    </div>
  );
}

/** "Follows the theme" under a slider whose value is still the theme's. */
function themeValueHint(a: ThemeText, value: number | undefined): string | undefined {
  return value === undefined ? a.themeValue : undefined;
}

export function TerminalThemePage() {
  const { terminal, patch } = useTerminalSettings();
  const t = useT();
  const a = t.settings.terminal.themePage;
  const EDITING_HINT = a.editingHint;
  const fitLabel = (fit: string) => a.fits[fit] ?? fit;
  const areaLabel = (area: string) => (area === 'content' ? a.areaContentOption : a.areaWindowOption);
  const themeName = (name: string | undefined) => name ?? a.thisTheme;
  const themes = useTerminalThemeStore((s) => s.themes);
  const loaded = useTerminalThemeStore((s) => s.loaded);
  const loading = useTerminalThemeStore((s) => s.loading);
  const load = useTerminalThemeStore((s) => s.load);
  const openPicker = useTerminalThemeStore((s) => s.openPicker);
  const settings = useAppStore((s) => s.settings);

  useEffect(() => {
    if (!loaded && !loading) void load();
  }, [loaded, loading, load]);

  // The colour you want for a selection is almost always one already in the
  // theme, at an opacity — so the picker opens with the theme's own palette.
  const currentTheme = useCurrentTerminalTheme();
  const selectionSwatches = useMemo(() => {
    if (!currentTheme) return undefined;
    const c = currentTheme.terminal_colors;
    return [
      currentTheme.accent,
      currentTheme.foreground,
      currentTheme.background,
      c?.normal.blue,
      c?.normal.magenta,
      c?.normal.cyan,
      c?.bright.black,
    ].filter((x): x is string => typeof x === 'string' && x.length > 0);
  }, [currentTheme]);

  const value = terminal ?? ({} as TerminalConfig);
  const off = !terminal;
  const follows = value.themeFollowsApp ?? true;
  const dark = isAppDark(settings);
  // The cursor and padding as they apply: the theme's suggestions (while
  // "Cursor and padding look" follows them) or your settings; locked, and
  // editable as the theme's, the way the window's are below.
  const suggestedTerminal = currentTheme?.cortx?.terminal ?? null;
  const terminalSuggestions = describeTerminal(a, suggestedTerminal);
  const terminalFollows = (value.themeTerminalLook ?? 'theme') === 'theme';
  const termLook = effectiveTerminalLook(value, currentTheme);
  const termLocked = {
    cursorStyle: terminalFollows && !!suggestedTerminal?.cursorStyle,
    cursorBlink: terminalFollows && suggestedTerminal?.cursorBlink != null,
    cursorInactiveStyle: terminalFollows && !!suggestedTerminal?.cursorInactiveStyle,
    padding: terminalFollows && suggestedTerminal?.padding != null,
  };
  const [termDraft, setTermDraft] = useState<(TerminalLook & { key: string }) | null>(null);
  const editingTerm = terminalFollows && !!termDraft && termDraft.key === currentTheme?.key;
  const shownTerm: TerminalLook = editingTerm && termDraft ? termDraft : termLook;
  const applyTerm = (change: Partial<TerminalLook>) => {
    if (editingTerm) setTermDraft((d) => (d ? { ...d, ...change } : d));
    else patch(change);
  };
  const termHint = (k: keyof typeof termLocked, hint?: string) =>
    editingTerm ? EDITING_HINT : termLocked[k] ? a.terminalLocked : hint;
  const adoptTerminal = () => {
    const undo: Partial<TerminalConfig> = {
      cursorStyle: value.cursorStyle,
      cursorBlink: value.cursorBlink,
      cursorInactiveStyle: value.cursorInactiveStyle,
      padding: value.padding,
      themeTerminalLook: value.themeTerminalLook,
    };
    const theirs = effectiveTerminalLook({ ...value, themeTerminalLook: 'theme' }, currentTheme);
    patch({ ...theirs, themeTerminalLook: 'settings' });
    toast.success(a.adoptedTerminal, { action: { label: a.undo, onClick: () => patch(undo) } });
  };
  const cursorStyle: CursorStyle = shownTerm.cursorStyle;
  const padding = shownTerm.padding;
  // The window's look as it applies: the theme's suggestions (while "Window
  // look" follows them) for what it suggests, your settings for the rest.
  const suggested = currentTheme?.cortx?.window ?? null;
  const suggestions = describeSuggestions(a, suggested);
  const followsThemeLook = (value.themeWindowLook ?? 'theme') === 'theme';
  const look = effectiveWindowLook(value, currentTheme);
  const opacity = clampOpacity(look.opacity);
  /**
   * While the theme's suggestions apply, what the theme suggests is locked:
   * changing it would have to switch to your settings and rewrite them, so
   * nothing of yours is touched behind your back. The values it does not
   * suggest stay yours and editable. "My settings" unlocks everything.
   */
  const locked = {
    opacity: followsThemeLook && suggested?.opacity != null,
    effect: followsThemeLook && !!suggested?.effect,
    chrome:
      followsThemeLook && (suggested?.chromeMaterial != null || suggested?.chromeOpacity != null || suggested?.chromeBlur != null),
    interfaceSize: followsThemeLook && suggested?.interfaceSize != null,
  };
  const LOCKED_HINT = a.lockedHint;
  const patchWindow = (change: Partial<TerminalConfig>) => patch(change);
  /** The theme's suggestions copied into your settings (undo in the toast). */
  const adoptSuggestions = () => {
    const undo: Partial<TerminalConfig> = {
      windowOpacity: value.windowOpacity,
      windowEffect: value.windowEffect,
      chromeMaterial: value.chromeMaterial,
      chromeOpacity: value.chromeOpacity,
      chromeBlur: value.chromeBlur,
      interfaceSize: value.interfaceSize,
      themeWindowLook: value.themeWindowLook,
    };
    patch({ ...windowValues(effectiveWindowLook({ ...value, themeWindowLook: 'theme' }, currentTheme)), themeWindowLook: 'settings' });
    toast.success(a.adoptedWindow, {
      action: { label: a.undo, onClick: () => patch(undo) },
    });
  };
  // The wallpaper: the theme's values or yours (Wallpaper look), locked
  // like the window's while the theme's apply.
  const wallpaper = effectiveWallpaper(value, currentTheme);
  const wallpaperFollows = wallpaperFollowsTheme(value);
  const themeImage = currentTheme?.background_image;
  const theirWallpaper = [
    themeImage?.opacity != null ? a.suggestion.opacity(themeImage.opacity) : null,
    currentTheme?.cortx?.blur != null ? a.suggestion.blur(currentTheme.cortx.blur) : null,
    currentTheme?.cortx?.imageFit ? a.suggestion.fit(fitLabel(currentTheme.cortx.imageFit).toLowerCase()) : null,
    currentTheme?.cortx?.imageDim != null ? a.suggestion.dim(currentTheme.cortx.imageDim) : null,
    currentTheme?.cortx?.imageScale != null ? a.suggestion.scale(currentTheme.cortx.imageScale) : null,
    currentTheme?.cortx?.imageArea ? a.suggestion.area(currentTheme.cortx.imageArea === 'content') : null,
  ].filter((x): x is string => !!x);
  const wallpaperLocked = {
    opacity: wallpaperFollows && themeImage?.opacity != null,
    blur: wallpaperFollows && currentTheme?.cortx?.blur != null,
    fit: wallpaperFollows && !!currentTheme?.cortx?.imageFit,
    dim: wallpaperFollows && currentTheme?.cortx?.imageDim != null,
    scale: wallpaperFollows && currentTheme?.cortx?.imageScale != null,
    area: wallpaperFollows && !!currentTheme?.cortx?.imageArea,
  };
  const wpHint = (k: keyof typeof wallpaperLocked, hint?: string) =>
    editingWp ? EDITING_HINT : wallpaperLocked[k] ? WALLPAPER_LOCKED : hint;
  /** The wallpaper rows a change shows (opacity, blur, fit, dimming, size, area). */
  const wallpaperRows = (from: ReturnType<typeof effectiveWallpaper>, to: ReturnType<typeof effectiveWallpaper>) => [
    { label: a.opacity, from: `${from.opacity} %`, to: `${to.opacity} %` },
    { label: a.blur, from: `${from.blur} px`, to: `${to.blur} px` },
    { label: a.fit, from: fitLabel(from.fit), to: fitLabel(to.fit) },
    { label: a.dimming, from: `${from.dim} %`, to: `${to.dim} %` },
    { label: a.imageSize, from: `${from.scale} %`, to: `${to.scale} %` },
    { label: a.area, from: areaLabel(from.area), to: areaLabel(to.area) },
  ];
  // Editing the theme's wallpaper values (from "Theme's suggestions" only).
  type WpValues = Omit<ReturnType<typeof effectiveWallpaper>, 'fit'> & { fit: WallpaperFit };
  const [wpDraft, setWpDraft] = useState<(WpValues & { key: string }) | null>(null);
  const editingWp = wallpaperFollows && !!wpDraft && wpDraft.key === currentTheme?.key;
  const shownWp: WpValues = editingWp && wpDraft ? wpDraft : wallpaper;
  const applyWp = (change: Partial<WpValues>, mine: Partial<TerminalConfig>) =>
    editingWp ? setWpDraft((d) => (d ? { ...d, ...change } : d)) : patch(mine);
  const WALLPAPER_LOCKED = a.wallpaperLocked;
  const adoptWallpaper = () => {
    const undo: Partial<TerminalConfig> = {
      wallpaperOpacity: value.wallpaperOpacity,
      wallpaperBlur: value.wallpaperBlur,
      wallpaperFit: value.wallpaperFit,
      wallpaperDim: value.wallpaperDim,
      wallpaperScale: value.wallpaperScale,
      wallpaperArea: value.wallpaperArea,
      themeWallpaperLook: value.themeWallpaperLook,
    };
    const c = currentTheme?.cortx;
    patch({
      ...(themeImage?.opacity != null ? { wallpaperOpacity: themeImage.opacity } : {}),
      ...(c?.blur != null ? { wallpaperBlur: c.blur } : {}),
      ...(c?.imageFit ? { wallpaperFit: c.imageFit } : {}),
      ...(c?.imageDim != null ? { wallpaperDim: c.imageDim } : {}),
      ...(c?.imageScale != null ? { wallpaperScale: c.imageScale } : {}),
      ...(c?.imageArea ? { wallpaperArea: c.imageArea === 'window' ? undefined : c.imageArea } : {}),
      themeWallpaperLook: 'settings',
    });
    toast.success(a.adoptedWallpaper, { action: { label: a.undo, onClick: () => patch(undo) } });
  };
  // Editing the theme's window suggestions (from "Theme's suggestions"
  // only): a draft shown in the controls, written to the theme on Save.
  const [winDraft, setWinDraft] = useState<(WinValues & { key: string }) | null>(null);
  const editingWin = followsThemeLook && !!winDraft && winDraft.key === currentTheme?.key;
  const shownWin: WinValues = editingWin && winDraft ? winDraft : shownWinOf(look);
  const shownChrome = readMaterial({ kind: shownWin.chromeMaterial, opacity: shownWin.chromeOpacity, blur: shownWin.chromeBlur });
  const applyWin = (change: Partial<TerminalConfig>) => {
    if (editingWin) {
      setWinDraft((d: (WinValues & { key: string }) | null) =>
        d
          ? {
              ...d,
              opacity: change.windowOpacity ?? d.opacity,
              effect: change.windowEffect ?? d.effect,
              chromeMaterial: change.chromeMaterial ?? d.chromeMaterial,
              chromeOpacity: change.chromeOpacity ?? d.chromeOpacity,
              chromeBlur: change.chromeBlur ?? d.chromeBlur,
              interfaceSize: change.interfaceSize ?? d.interfaceSize,
            }
          : d
      );
    } else patchWindow(change);
  };
  const previewKey =
    follows && !dark ? value.themeLight?.trim() || DEFAULT_THEME_LIGHT : value.themeDark?.trim() || DEFAULT_THEME_DARK;
  // A lookup in a short list: no memo (the React compiler keeps this component).
  const previewTheme = themes.find((t) => t.key === previewKey) ?? null;

  return (
    <>
      <Group group="theme">
        <SectionBody className="space-y-3">
          <PreviewStrip theme={previewTheme} opacity={opacity} cursorStyle={cursorStyle} padding={padding} />
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <Button variant="outline" size="sm" onClick={openPicker}>
              <Palette />
              {a.chooseThemeButton}
            </Button>
            <span className="text-xs text-muted-foreground">{a.chooseThemeHint}</span>
          </div>
        </SectionBody>
        <SwitchField
          k="themeFollowsApp"
          id="terminal-theme-follows"
          label={a.followsApp}
          hint={a.followsAppHint}
          checked={follows}
          onChange={(v) => patch({ themeFollowsApp: v })}
          disabled={off}
        />
        <SettingField k="themeDark" label={follows ? a.themeDark : a.theme} htmlFor="terminal-theme-dark">
          <ThemeSelect
            id="terminal-theme-dark"
            value={value.themeDark}
            fallback={DEFAULT_THEME_DARK}
            themes={themes}
            disabled={off}
            onChange={(key) => patch({ themeDark: key })}
          />
        </SettingField>
        {follows && (
          <SettingField k="themeLight" label={a.themeLight} htmlFor="terminal-theme-light">
            <ThemeSelect
              id="terminal-theme-light"
              value={value.themeLight}
              fallback={DEFAULT_THEME_LIGHT}
              themes={themes}
              disabled={off}
              onChange={(key) => patch({ themeLight: key })}
            />
          </SettingField>
        )}
        <SelectField<TerminalDockTheme>
          k="dockTheme"
          id="terminal-dock-theme"
          label={a.dockTheme}
          hint={a.dockThemeHint}
          value={dockThemeMode(value)}
          options={[
            { value: 'app', label: a.dockApp },
            { value: 'canvas', label: a.dockCanvas },
            { value: 'chrome', label: a.dockChrome },
          ]}
          onChange={(v) => patch({ dockTheme: v })}
          disabled={off}
        />
      </Group>

      <Group group="cursor">
        <SettingField
          k="themeTerminalLook"
          label={a.terminalLook}
          hint={
            terminalSuggestions.length > 0 ? (
              <>
                {a.terminalSuggests(themeName(currentTheme?.name), terminalSuggestions.join(', '))}{' '}
                {terminalFollows ? a.terminalApplied : a.terminalYours}
              </>
            ) : (
              a.terminalNothing(themeName(currentTheme?.name))
            )
          }
        >
          <LookChoice
            what={a.whatTerminal}
            follows={terminalFollows}
            disabled={off}
            onFollow={(v) => patch({ themeTerminalLook: v ? 'theme' : 'settings' })}
            switchChanges={(toTheme) =>
              lookChanges(
                terminalRows(a, termLook, effectiveTerminalLook({ ...value, themeTerminalLook: toTheme ? 'theme' : 'settings' }, currentTheme))
              )
            }
            adopt={
              terminalSuggestions.length > 0 && !terminalFollows
                ? {
                    changes: () =>
                      lookChanges(terminalRows(a, termLook, effectiveTerminalLook({ ...value, themeTerminalLook: 'theme' }, currentTheme))),
                    run: adoptTerminal,
                  }
                : null
            }
            suggestions={
              currentTheme
                ? {
                    theme: currentTheme.name,
                    editing: editingTerm,
                    start: () => setTermDraft({ key: currentTheme.key, ...termLook }),
                    cancel: () => setTermDraft(null),
                    changes: () => {
                      if (!termDraft) return [];
                      const st = suggestedTerminal;
                      const rows = terminalRows(a, termLook, termDraft);
                      // "From": what the theme suggested, "Not suggested" where it did not.
                      rows[0].from = st?.cursorStyle ? cursorWord(a, st.cursorStyle) : a.notSuggested;
                      rows[1].from = st?.cursorBlink != null ? (st.cursorBlink ? a.blinkOn : a.blinkOff) : a.notSuggested;
                      rows[2].from = st?.cursorInactiveStyle ? (a.inactiveWords[st.cursorInactiveStyle] ?? st.cursorInactiveStyle) : a.notSuggested;
                      rows[3].from = st?.padding != null ? `${st.padding} px` : a.notSuggested;
                      // Only what Save writes: what it suggested, or what you changed.
                      const keys = ['cursorStyle', 'cursorBlink', 'cursorInactiveStyle', 'padding'] as const;
                      return lookChanges(rows.filter((_, i) => st?.[keys[i]] != null || termDraft[keys[i]] !== termLook[keys[i]]));
                    },
                    save: async () => {
                      if (!termDraft) return;
                      const d = termDraft;
                      const st = suggestedTerminal;
                      const start = termLook;
                      // What the theme suggested or what you changed; the rest stays yours.
                      const keep = <K extends keyof TerminalLook>(k: K) => (st?.[k] != null || d[k] !== start[k] ? d[k] : undefined);
                      await saveThemeSuggestions(currentTheme.key, (t) => ({
                        ...t,
                        cortx: {
                          ...(t.cortx ?? {}),
                          terminal: {
                            cursorStyle: keep('cursorStyle'),
                            cursorBlink: keep('cursorBlink'),
                            cursorInactiveStyle: keep('cursorInactiveStyle'),
                            padding: keep('padding'),
                          },
                        },
                      }));
                      setTermDraft(null);
                    },
                  }
                : null
            }
          />
        </SettingField>
        <SettingField k="cursorStyle" label={a.cursor} hint={termHint('cursorStyle')}>
          {/* Locked: shown, not movable (the segmented control has no disabled state). */}
          <div
            aria-disabled={off || (termLocked.cursorStyle && !editingTerm) || undefined}
            className={off || (termLocked.cursorStyle && !editingTerm) ? 'pointer-events-none opacity-50' : undefined}
          >
            <Segmented<CursorStyle>
              size="sm"
              value={cursorStyle}
              onChange={(v) => applyTerm({ cursorStyle: v })}
              options={[
                { value: 'block', label: a.cursorBlock, icon: RectangleHorizontal },
                { value: 'underline', label: a.cursorUnderline, icon: Underline },
                { value: 'bar', label: a.cursorBar, icon: TextCursor },
              ]}
            />
          </div>
        </SettingField>
        <SwitchField
          k="cursorBlink"
          id="terminal-cursor-blink"
          label={a.blink}
          hint={termHint('cursorBlink')}
          checked={shownTerm.cursorBlink}
          onChange={(v) => applyTerm({ cursorBlink: v })}
          disabled={off || (termLocked.cursorBlink && !editingTerm)}
          indent
        />
        {/* Issue 52: with splits open, the cursor is the cheapest answer to
            "which pane are my keys going to". */}
        <SelectField<TerminalCursorInactiveStyle>
          k="cursorInactiveStyle"
          id="terminal-cursor-inactive"
          label={a.inactive}
          hint={termHint('cursorInactiveStyle', a.inactiveHint)}
          value={shownTerm.cursorInactiveStyle}
          options={[
            { value: 'outline', label: a.inactiveOutline },
            { value: 'none', label: a.inactiveNone },
            { value: 'bar', label: a.cursorBar },
            { value: 'block', label: a.cursorBlock },
            { value: 'underline', label: a.cursorUnderline },
          ]}
          onChange={(v) => applyTerm({ cursorInactiveStyle: v })}
          disabled={off || (termLocked.cursorInactiveStyle && !editingTerm)}
          indent
        />
        <NumberField
          k="padding"
          id="terminal-padding"
          label={a.padding}
          hint={termHint('padding', a.paddingHint)}
          value={padding}
          min={0}
          max={48}
          unit="px"
          onCommit={(v) => applyTerm({ padding: Math.round(v ?? 8) })}
          disabled={off || (termLocked.padding && !editingTerm)}
        />
        <SettingField
          k="selectionColor"
          label={a.selection}
          hint={a.selectionHint}
        >
          <ColorField
            value={value.selectionColor ?? ''}
            onChange={(hex) => patch({ selectionColor: hex || undefined })}
            allowAlpha
            clearable
            placeholder={a.selectionPlaceholder}
            swatches={selectionSwatches}
            disabled={off}
            aria-label={a.selection}
            className={CONTROL_WIDTH}
          />
        </SettingField>
      </Group>

      <Group group="window">
        <SettingField
          k="themeWindowLook"
          label={a.windowLook}
          hint={
            suggestions.length > 0 ? (
              <>
                {a.suggests(themeName(currentTheme?.name), suggestions.join(', '))}{' '}
                {followsThemeLook ? a.suggestsApplied : a.suggestsYours}
              </>
            ) : (
              a.suggestsNothing(themeName(currentTheme?.name))
            )
          }
        >
          <LookChoice
            what={a.whatWindow}
            follows={followsThemeLook}
            disabled={off}
            onFollow={(v) => patch({ themeWindowLook: v ? 'theme' : 'settings' })}
            switchChanges={(toTheme) => {
              const now = look;
              const next = effectiveWindowLook({ ...value, themeWindowLook: toTheme ? 'theme' : 'settings' }, currentTheme);
              return lookChanges([
                { label: a.window, from: windowWords(a, now.opacity, now.effect), to: windowWords(a, next.opacity, next.effect) },
                {
                  label: a.chrome,
                  from: chromeWords(now.chromeMaterial, now.chromeOpacity, now.chromeBlur),
                  to: chromeWords(next.chromeMaterial, next.chromeOpacity, next.chromeBlur),
                },
                { label: a.interfaceSize, from: `${now.interfaceSize ?? 100} %`, to: `${next.interfaceSize ?? 100} %` },
              ]);
            }}
            adopt={
              suggestions.length > 0 && !followsThemeLook
                ? {
                    changes: () => {
                      const theirs = effectiveWindowLook({ ...value, themeWindowLook: 'theme' }, currentTheme);
                      return lookChanges([
                        {
                          label: a.window,
                          from: windowWords(a, value.windowOpacity, value.windowEffect ?? 'none'),
                          to: windowWords(a, theirs.opacity, theirs.effect),
                        },
                        {
                          label: a.chrome,
                          from: chromeWords(value.chromeMaterial, value.chromeOpacity, value.chromeBlur),
                          to: chromeWords(theirs.chromeMaterial, theirs.chromeOpacity, theirs.chromeBlur),
                        },
                        { label: a.interfaceSize, from: `${value.interfaceSize ?? 100} %`, to: `${theirs.interfaceSize ?? 100} %` },
                      ]);
                    },
                    run: adoptSuggestions,
                  }
                : null
            }
            suggestions={
              currentTheme
                ? {
                    theme: currentTheme.name,
                    editing: editingWin,
                    start: () => setWinDraft({ key: currentTheme.key, ...shownWinOf(look) }),
                    cancel: () => setWinDraft(null),
                    changes: () => {
                      if (!winDraft) return [];
                      return lookChanges([
                        {
                          label: a.window,
                          from:
                            suggested?.opacity != null || suggested?.effect
                              ? windowWords(a, suggested?.opacity ?? 100, suggested?.effect ?? 'none')
                              : a.notSuggested,
                          to: windowWords(a, winDraft.opacity, winDraft.effect),
                        },
                        {
                          label: a.chrome,
                          from:
                            suggested && (suggested.chromeMaterial || suggested.chromeOpacity != null || suggested.chromeBlur != null)
                              ? chromeWords(suggested.chromeMaterial, suggested.chromeOpacity, suggested.chromeBlur)
                              : a.notSuggested,
                          to: chromeWords(winDraft.chromeMaterial, winDraft.chromeOpacity, winDraft.chromeBlur),
                        },
                        ...(suggested?.interfaceSize != null || winDraft.interfaceSize !== shownWinOf(look).interfaceSize
                          ? [
                              {
                                label: a.interfaceSize,
                                from: suggested?.interfaceSize != null ? `${suggested.interfaceSize} %` : a.notSuggested,
                                to: `${winDraft.interfaceSize} %`,
                              },
                            ]
                          : []),
                      ]);
                    },
                    save: async () => {
                      if (!winDraft) return;
                      const d = winDraft;
                      await saveThemeSuggestions(currentTheme.key, (t) => ({
                        ...t,
                        cortx: {
                          ...(t.cortx ?? {}),
                          window: {
                            opacity: clampOpacity(d.opacity),
                            effect: d.effect,
                            chromeMaterial: d.chromeMaterial,
                            chromeOpacity: d.chromeOpacity,
                            chromeBlur: d.chromeBlur,
                            // Only when it suggested one or you changed it: a size is personal.
                            interfaceSize:
                              suggested?.interfaceSize != null || d.interfaceSize !== shownWinOf(look).interfaceSize
                                ? d.interfaceSize
                                : undefined,
                          },
                        },
                      }));
                      setWinDraft(null);
                    },
                  }
                : null
            }
          />
        </SettingField>
        <SelectField<string>
          k="interfaceSize"
          id="terminal-interface-size"
          label={a.interfaceSize}
          hint={editingWin ? EDITING_HINT : locked.interfaceSize ? LOCKED_HINT : a.interfaceSizeHint}
          value={String(shownWin.interfaceSize)}
          options={[
            ...(INTERFACE_SIZES as readonly number[]).includes(shownWin.interfaceSize)
              ? []
              : [{ value: String(shownWin.interfaceSize), label: a.interfaceSizeOption(shownWin.interfaceSize) }],
            ...INTERFACE_SIZES.map((n) => ({ value: String(n), label: a.interfaceSizeOption(n) })),
          ]}
          onChange={(v) => applyWin({ interfaceSize: Number(v) })}
          disabled={off || (locked.interfaceSize && !editingWin)}
        />
        <SettingField
          k={['windowOpacity', 'windowEffect']}
          label={a.window}
          wide
          hint={
            editingWin
              ? EDITING_HINT
              : locked.opacity || locked.effect
                ? LOCKED_HINT
                : a.windowHint
          }
        >
          <div className="flex w-full items-start gap-3">
            <div className="min-w-0 flex-1">
              <MaterialPicker
                label={a.window}
                kinds={WINDOW_KINDS}
                hints={windowHints(a)}
                colorable={false}
                blurControl={false}
                minOpacity={20}
                value={windowMaterial(shownWin.opacity, shownWin.effect)}
                onChange={(m) => {
                  const soft = (o: number) => clampOpacity(o >= 100 ? 85 : o);
                  if (m.kind === 'solid') applyWin({ windowOpacity: 100, windowEffect: 'none' });
                  else if (m.kind === 'tint') applyWin({ windowOpacity: soft(m.opacity), windowEffect: 'none' });
                  else
                    applyWin({
                      windowOpacity: shownWin.effect === 'none' ? soft(m.opacity) : clampOpacity(m.opacity),
                      windowEffect: shownWin.effect !== 'none' ? shownWin.effect : (SYSTEM_BLUR ?? 'none'),
                    });
                }}
                disabled={off || ((locked.opacity || locked.effect) && !editingWin)}
              >
                {shownWin.effect !== 'none' && EFFECT_OPTIONS.length > 2 && (
                  <div className="flex items-center gap-2 text-xs">
                    <span className="w-14 shrink-0 text-muted-foreground">{a.effect}</span>
                    <Select value={shownWin.effect} onValueChange={(v) => applyWin({ windowEffect: v as WindowEffect })}>
                      <SelectTrigger className="h-7 w-40 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {EFFECT_OPTIONS.filter((e) => e !== 'none').map((e) => (
                          <SelectItem key={e} value={e}>
                            {a.effects[e] ?? e}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                {shownWin.effect !== 'none' && !EFFECT_OPTIONS.includes(shownWin.effect) && (
                  <p className="flex items-center gap-1 text-xs text-muted-foreground">
                    <Minus className="size-3" /> {a.otherPlatformEffect(shownWin.effect)}
                  </p>
                )}
              </MaterialPicker>
            </div>
            <MaterialPreview
              material={windowMaterial(shownWin.opacity, shownWin.effect)}
              base="var(--terminal-window-solid, var(--card))"
            />
          </div>
        </SettingField>
        <SettingField
          k={['chromeMaterial', 'chromeOpacity', 'chromeBlur']}
          label={a.chrome}
          wide
          hint={
            editingWin
              ? EDITING_HINT
              : locked.chrome
                ? LOCKED_HINT
                : a.chromeHint
          }
        >
          <div className="flex w-full items-start gap-3">
            <div className="min-w-0 flex-1">
              <MaterialPicker
                label={a.chrome}
                kinds={CHROME_KINDS}
                colorable={false}
                value={shownChrome}
                onChange={(m) => applyWin({ chromeMaterial: m.kind as ChromeMaterialKind, chromeOpacity: m.opacity, chromeBlur: m.blur })}
                disabled={off || (locked.chrome && !editingWin)}
              />
            </div>
            <MaterialPreview material={shownChrome} base="var(--card)" />
          </div>
        </SettingField>
      </Group>

      <Group group="wallpaper">
        <SettingField
          k="themeWallpaperLook"
          label={a.wallpaperLook}
          hint={
            !currentTheme?.background_image
              ? a.noWallpaper(themeName(currentTheme?.name))
              : theirWallpaper.length > 0
                ? `${a.wallpaperSets(currentTheme.name, theirWallpaper.join(', '))} ${
                    wallpaperFollows ? a.wallpaperApplied : a.wallpaperYours
                  }`
                : a.wallpaperNothing(currentTheme.name)
          }
        >
          <LookChoice
            what={a.whatWallpaper}
            follows={wallpaperFollows}
            disabled={off}
            onFollow={(v) => patch({ themeWallpaperLook: v ? 'theme' : 'settings' })}
            switchChanges={(toTheme) =>
              lookChanges(wallpaperRows(wallpaper, effectiveWallpaper({ ...value, themeWallpaperLook: toTheme ? 'theme' : 'settings' }, currentTheme)))
            }
            adopt={
              theirWallpaper.length > 0 && !wallpaperFollows
                ? {
                    changes: () => lookChanges(wallpaperRows(wallpaper, effectiveWallpaper({ ...value, themeWallpaperLook: 'theme' }, currentTheme))),
                    run: adoptWallpaper,
                  }
                : null
            }
            suggestions={
              currentTheme?.background_image
                ? {
                    theme: currentTheme.name,
                    editing: editingWp,
                    start: () => setWpDraft({ key: currentTheme.key, ...wallpaper }),
                    cancel: () => setWpDraft(null),
                    changes: () => {
                      if (!wpDraft) return [];
                      const img = currentTheme.background_image;
                      const c = currentTheme.cortx;
                      const rows = wallpaperRows(wallpaper, wpDraft);
                      // "From": what the theme sets, "Not set" where it does not.
                      rows[0].from = img?.opacity != null ? `${img.opacity} %` : a.notSet;
                      rows[1].from = c?.blur != null ? `${c.blur} px` : a.notSet;
                      rows[2].from = c?.imageFit ? fitLabel(c.imageFit) : a.notSet;
                      rows[3].from = c?.imageDim != null ? `${c.imageDim} %` : a.notSet;
                      rows[4].from = c?.imageScale != null ? `${c.imageScale} %` : a.notSet;
                      rows[5].from = c?.imageArea ? areaLabel(c.imageArea) : a.notSet;
                      // The dimming, size and area only when Save writes them (set by the theme, or changed).
                      const written = [true, true, true, c?.imageDim != null || wpDraft.dim !== wallpaper.dim,
                        c?.imageScale != null || wpDraft.scale !== wallpaper.scale, c?.imageArea != null || wpDraft.area !== wallpaper.area];
                      return lookChanges(rows.filter((_, i) => written[i]));
                    },
                    save: async () => {
                      if (!wpDraft) return;
                      const d = wpDraft;
                      const c = currentTheme.cortx;
                      // The dimming, size and area only when the theme set them or you changed them.
                      const dim = c?.imageDim != null || d.dim !== wallpaper.dim ? d.dim : undefined;
                      const scale = c?.imageScale != null || d.scale !== wallpaper.scale ? d.scale : undefined;
                      const area = c?.imageArea != null || d.area !== wallpaper.area ? d.area : undefined;
                      await saveThemeSuggestions(currentTheme.key, (t) => ({
                        ...t,
                        background_image: t.background_image ? { ...t.background_image, opacity: d.opacity } : t.background_image,
                        cortx: { ...(t.cortx ?? {}), blur: d.blur, imageFit: d.fit, imageDim: dim, imageScale: scale, imageArea: area },
                      }));
                      setWpDraft(null);
                    },
                  }
                : null
            }
          />
        </SettingField>
        <SliderField
          k="wallpaperOpacity"
          id="terminal-wallpaper-opacity"
          label={a.opacity}
          hint={wpHint('opacity', themeValueHint(a, value.wallpaperOpacity))}
          value={shownWp.opacity}
          min={0}
          max={100}
          unit="%"
          onChange={(v) => applyWp({ opacity: v }, { wallpaperOpacity: v })}
          disabled={off || (wallpaperLocked.opacity && !editingWp)}
        />
        <SliderField
          k="wallpaperBlur"
          id="terminal-wallpaper-blur"
          label={a.blur}
          hint={wpHint('blur', themeValueHint(a, value.wallpaperBlur))}
          value={shownWp.blur}
          min={0}
          max={40}
          unit="px"
          onChange={(v) => applyWp({ blur: v }, { wallpaperBlur: v })}
          disabled={off || (wallpaperLocked.blur && !editingWp)}
        />
        <SliderField
          k="wallpaperDim"
          id="terminal-wallpaper-dim"
          label={a.dimming}
          hint={wpHint('dim', a.dimmingHint)}
          value={shownWp.dim}
          min={0}
          max={90}
          unit="%"
          onChange={(v) => applyWp({ dim: v }, { wallpaperDim: v })}
          disabled={off || (wallpaperLocked.dim && !editingWp)}
        />
        <SelectField<WallpaperFit | 'theme'>
          k="wallpaperFit"
          id="terminal-wallpaper-fit"
          label={a.fit}
          hint={wpHint('fit', a.fitHints[shownWp.fit])}
          value={editingWp ? shownWp.fit : wallpaperLocked.fit ? wallpaper.fit : ((value.wallpaperFit as WallpaperFit | undefined) ?? 'theme')}
          options={[
            { value: 'theme', label: a.themesFit(fitLabel(currentTheme?.cortx?.imageFit ?? 'cover')) },
            ...FITS.map((fit) => ({ value: fit, label: fitLabel(fit) })),
          ]}
          onChange={(v) =>
            editingWp
              ? setWpDraft((d) => (d ? { ...d, fit: v === 'theme' ? (currentTheme?.cortx?.imageFit ?? 'cover') : v } : d))
              : patch({ wallpaperFit: v === 'theme' ? undefined : v })
          }
          disabled={off || (wallpaperLocked.fit && !editingWp)}
        />
        {(shownWp.fit === 'tile' || shownWp.fit === 'center') && (
          <SliderField
            k="wallpaperScale"
            id="terminal-wallpaper-scale"
            label={a.imageSize}
            hint={wpHint('scale', a.imageSizeHint)}
            value={shownWp.scale}
            min={5}
            max={400}
            unit="%"
            onChange={(v) => applyWp({ scale: v }, { wallpaperScale: v })}
            disabled={off || (wallpaperLocked.scale && !editingWp)}
          />
        )}
        <SelectField<'window' | 'content'>
          k="wallpaperArea"
          id="terminal-wallpaper-area"
          label={a.area}
          hint={wpHint('area', shownWp.area === 'content' ? a.areaContent : a.areaWindow)}
          value={shownWp.area}
          options={[
            { value: 'window', label: a.areaWindowOption },
            { value: 'content', label: a.areaContentOption },
          ]}
          onChange={(v) => applyWp({ area: v }, { wallpaperArea: v === 'window' ? undefined : v })}
          disabled={off || (wallpaperLocked.area && !editingWp)}
        />
      </Group>

      {/* The picker edits the same three fields as the selects above. */}
      <ThemePicker
        config={value}
        onChoose={(key, slot) => patch({ [slot]: key })}
        onFollowsChange={(v) => patch({ themeFollowsApp: v })}
      />
      {/* Mounted beside the picker rather than inside it: the studio outlives
          the picker (opening it closes the picker, closing it brings the
          picker back), so it cannot be a child of what it replaces. */}
      <ThemeStudio />
    </>
  );
}
