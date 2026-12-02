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
import {
  DEFAULT_CHROME_BLUR,
  DEFAULT_CHROME_OPACITY,
  DEFAULT_THEME_DARK,
  DEFAULT_THEME_LIGHT,
  clampOpacity,
  dockThemeMode,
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
  TerminalThemeWindow,
} from '@/types';

const IS_WINDOWS = /Windows/i.test(navigator.userAgent);
const IS_MAC = /Mac/i.test(navigator.userAgent);

type WindowEffect = NonNullable<TerminalConfig['windowEffect']>;

/** The title bar and rail are the theme's own chrome: no "Theme" material. */
const CHROME_KINDS: readonly MaterialKind[] = ['clear', 'tint', 'blur', 'frosted', 'solid'];

/** A theme's window suggestions, in words ("88 % opacity, acrylic"). */
function describeSuggestions(w: TerminalThemeWindow | null | undefined): string[] {
  if (!w) return [];
  const out: string[] = [];
  if (w.opacity != null) out.push(`${w.opacity} % opacity`);
  if (w.effect) out.push(w.effect === 'none' ? 'no backdrop effect' : `${w.effect} backdrop`);
  if (w.chromeMaterial != null) out.push(`title bar and rail ${materialKind(w.chromeMaterial).label.toLowerCase()}`);
  if (w.chromeOpacity != null) out.push(`title bar and rail at ${w.chromeOpacity} %`);
  if (w.chromeBlur != null) out.push(`${w.chromeBlur} px blur`);
  return out;
}

const EFFECT_LABEL: Record<string, string> = { none: 'None', acrylic: 'Acrylic', mica: 'Mica', vibrancy: 'Vibrancy' };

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
  return out;
}
type CursorStyle = NonNullable<TerminalConfig['cursorStyle']>;
type WallpaperFit = TerminalThemeImageFit;

const EFFECT_OPTIONS: { value: WindowEffect; label: string; hint: string }[] = IS_WINDOWS
  ? [
      { value: 'none', label: 'None', hint: 'A plain window; the opacity alone lets the desktop through.' },
      { value: 'acrylic', label: 'Acrylic', hint: 'Frosted blur tinted with the theme colour (Windows 10 1809+).' },
      { value: 'mica', label: 'Mica', hint: 'Desktop wallpaper tint, no blur (Windows 11).' },
    ]
  : IS_MAC
    ? [
        { value: 'none', label: 'None', hint: 'A plain window; the opacity alone lets the desktop through.' },
        { value: 'vibrancy', label: 'Vibrancy', hint: 'The macOS translucent material behind the window.' },
      ]
    : [{ value: 'none', label: 'None', hint: 'Backdrop effects are not available on this platform.' }];

/** The system blur a "Blurred" window uses here (none on Linux). */
const SYSTEM_BLUR: WindowEffect | null = IS_WINDOWS ? 'acrylic' : IS_MAC ? 'vibrancy' : null;
const WINDOW_KINDS: readonly MaterialKind[] = SYSTEM_BLUR ? ['tint', 'blur', 'solid'] : ['tint', 'solid'];
const WINDOW_HINTS: Partial<Record<MaterialKind, string>> = {
  tint: 'The theme colour at an opacity: the desktop shows through, sharp.',
  blur: IS_WINDOWS
    ? 'The theme colour at an opacity over the desktop, blurred by Windows (Acrylic) or tinted by your wallpaper (Mica).'
    : 'The theme colour at an opacity over the desktop, blurred by macOS (Vibrancy).',
  solid: 'The theme colour, opaque: nothing of the desktop shows.',
};

/** The window as a material: its opacity and the system effect behind it. */
function windowMaterial(opacity: number, effect: WindowEffect) {
  return readMaterial({ kind: effect !== 'none' ? 'blur' : opacity >= 100 ? 'solid' : 'tint', opacity, blur: 0 });
}

/** The window in words ("Tinted, 85 %", "Acrylic, 90 %", "Solid"). */
function windowWords(opacity: number | undefined, effect: WindowEffect): string {
  const o = clampOpacity(opacity);
  if (effect !== 'none') return `${EFFECT_LABEL[effect] ?? effect}, ${o} %`;
  return o >= 100 ? 'Solid' : `Tinted, ${o} %`;
}

/** The window's look as one set of values (a draft of the theme's suggestions, or what applies). */
interface WinValues {
  opacity: number;
  effect: WindowEffect;
  chromeMaterial: ChromeMaterialKind;
  chromeOpacity: number;
  chromeBlur: number;
}

function shownWinOf(look: ReturnType<typeof effectiveWindowLook>): WinValues {
  return {
    opacity: clampOpacity(look.opacity),
    effect: look.effect,
    chromeMaterial: look.chromeMaterial,
    chromeOpacity: look.chromeOpacity ?? DEFAULT_CHROME_OPACITY,
    chromeBlur: look.chromeBlur ?? DEFAULT_CHROME_BLUR,
  };
}

const EDITING_HINT = "Editing the theme's suggestion: saved into the theme's file with Save to the theme, above.";

const FIT_LABEL: Record<string, string> = {
  cover: 'Cover',
  contain: 'Contain',
  stretch: 'Stretch',
  'fit-width': 'Fit width',
  'fit-height': 'Fit height',
  tile: 'Tile',
  center: 'Centre',
};
const FIT_HINT: Record<string, string> = {
  cover: 'Fills the area, cropped to keep its proportions.',
  contain: 'Whole, as large as fits; the theme colour around.',
  stretch: 'Fills the area exactly, its proportions not kept.',
  'fit-width': 'As wide as the area, cropped or bordered top and bottom.',
  'fit-height': 'As tall as the area, cropped or bordered left and right.',
  tile: 'Repeated, at its image size below.',
  center: 'Once, in the middle, at its image size below.',
};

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
        <SelectValue placeholder="Choose a theme" />
      </SelectTrigger>
      <SelectContent>
        {!known && (
          <SelectItem value={current}>
            <span className="text-muted-foreground">{current} (missing)</span>
          </SelectItem>
        )}
        {bundled.length > 0 && (
          <SelectGroup>
            <SelectLabel>Bundled</SelectLabel>
            {bundled.map(item)}
          </SelectGroup>
        )}
        {imported.length > 0 && (
          <SelectGroup>
            <SelectLabel>Imported</SelectLabel>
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
  if (!theme) {
    return (
      <div className="grid h-28 place-items-center rounded-sm border border-dashed border-border-strong text-xs text-faint">
        Theme preview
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
function themeValueHint(value: number | undefined): string | undefined {
  return value === undefined ? "The theme's own value, until you move it." : undefined;
}

export function TerminalThemePage() {
  const { terminal, patch } = useTerminalSettings();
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
  const cursorStyle: CursorStyle = value.cursorStyle ?? 'bar';
  const padding = value.padding ?? 8;
  // The window's look as it applies: the theme's suggestions (while "Window
  // look" follows them) for what it suggests, your settings for the rest.
  const suggested = currentTheme?.cortx?.window ?? null;
  const suggestions = describeSuggestions(suggested);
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
  };
  const LOCKED_HINT = 'Suggested by the theme, locked while Window look follows it — choose My settings to change it.';
  const patchWindow = (change: Partial<TerminalConfig>) => patch(change);
  /** The theme's suggestions copied into your settings (undo in the toast). */
  const adoptSuggestions = () => {
    const undo: Partial<TerminalConfig> = {
      windowOpacity: value.windowOpacity,
      windowEffect: value.windowEffect,
      chromeMaterial: value.chromeMaterial,
      chromeOpacity: value.chromeOpacity,
      chromeBlur: value.chromeBlur,
      themeWindowLook: value.themeWindowLook,
    };
    patch({ ...windowValues(effectiveWindowLook({ ...value, themeWindowLook: 'theme' }, currentTheme)), themeWindowLook: 'settings' });
    toast.success("The theme's window suggestions copied into your settings", {
      action: { label: 'Undo', onClick: () => patch(undo) },
    });
  };
  // The wallpaper: the theme's values or yours (Wallpaper look), locked
  // like the window's while the theme's apply.
  const wallpaper = effectiveWallpaper(value, currentTheme);
  const wallpaperFollows = wallpaperFollowsTheme(value);
  const themeImage = currentTheme?.background_image;
  const theirWallpaper = [
    themeImage?.opacity != null ? `${themeImage.opacity} % opacity` : null,
    currentTheme?.cortx?.blur != null ? `${currentTheme.cortx.blur} px blur` : null,
    currentTheme?.cortx?.imageFit ? `${FIT_LABEL[currentTheme.cortx.imageFit].toLowerCase()} fit` : null,
  ].filter((x): x is string => !!x);
  const wallpaperLocked = {
    opacity: wallpaperFollows && themeImage?.opacity != null,
    blur: wallpaperFollows && currentTheme?.cortx?.blur != null,
    fit: wallpaperFollows && !!currentTheme?.cortx?.imageFit,
  };
  // Editing the theme's wallpaper values (from "Theme's suggestions" only).
  const [wpDraft, setWpDraft] = useState<{ key: string; opacity: number; blur: number; fit: WallpaperFit } | null>(null);
  const editingWp = wallpaperFollows && !!wpDraft && wpDraft.key === currentTheme?.key;
  const shownWp = editingWp && wpDraft ? wpDraft : wallpaper;
  const WALLPAPER_LOCKED = 'Set by the theme, locked while Wallpaper look follows it — choose My settings to change it.';
  const adoptWallpaper = () => {
    const undo: Partial<TerminalConfig> = {
      wallpaperOpacity: value.wallpaperOpacity,
      wallpaperBlur: value.wallpaperBlur,
      wallpaperFit: value.wallpaperFit,
      themeWallpaperLook: value.themeWallpaperLook,
    };
    patch({
      ...(themeImage?.opacity != null ? { wallpaperOpacity: themeImage.opacity } : {}),
      ...(currentTheme?.cortx?.blur != null ? { wallpaperBlur: currentTheme.cortx.blur } : {}),
      ...(currentTheme?.cortx?.imageFit ? { wallpaperFit: currentTheme.cortx.imageFit } : {}),
      themeWallpaperLook: 'settings',
    });
    toast.success("The theme's wallpaper values copied into your settings", { action: { label: 'Undo', onClick: () => patch(undo) } });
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
              Choose theme…
            </Button>
            <span className="text-xs text-muted-foreground">
              Search, preview live, import Warp theme files or a whole folder.
            </span>
          </div>
        </SectionBody>
        <SwitchField
          k="themeFollowsApp"
          id="terminal-theme-follows"
          label="Follow the app's light / dark mode"
          hint="Off: the dark-mode theme is used all the time."
          checked={follows}
          onChange={(v) => patch({ themeFollowsApp: v })}
          disabled={off}
        />
        <SettingField k="themeDark" label={follows ? 'Theme in dark mode' : 'Theme'} htmlFor="terminal-theme-dark">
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
          <SettingField k="themeLight" label="Theme in light mode" htmlFor="terminal-theme-light">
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
          label="In the dock, the theme colours"
          hint="The Terminal window always wears the whole theme. The dock is a panel of the app, so it is a choice."
          value={dockThemeMode(value)}
          options={[
            { value: 'app', label: 'Nothing (default)' },
            { value: 'canvas', label: 'The terminals only' },
            { value: 'chrome', label: 'The whole dock' },
          ]}
          onChange={(v) => patch({ dockTheme: v })}
          disabled={off}
        />
      </Group>

      <Group group="cursor">
        <SettingField k="cursorStyle" label="Cursor">
          <Segmented<CursorStyle>
            size="sm"
            value={cursorStyle}
            onChange={(v) => patch({ cursorStyle: v })}
            options={[
              { value: 'block', label: 'Block', icon: RectangleHorizontal },
              { value: 'underline', label: 'Underline', icon: Underline },
              { value: 'bar', label: 'Bar', icon: TextCursor },
            ]}
          />
        </SettingField>
        <SwitchField
          k="cursorBlink"
          id="terminal-cursor-blink"
          label="Blink"
          checked={value.cursorBlink ?? true}
          onChange={(v) => patch({ cursorBlink: v })}
          disabled={off}
          indent
        />
        {/* Issue 52: with splits open, the cursor is the cheapest answer to
            "which pane are my keys going to". */}
        <SelectField<TerminalCursorInactiveStyle>
          k="cursorInactiveStyle"
          id="terminal-cursor-inactive"
          label="In a pane without the focus"
          hint="With splits open, it shows which pane your keys go to."
          value={value.cursorInactiveStyle ?? 'outline'}
          options={[
            { value: 'outline', label: 'Outline (default)' },
            { value: 'none', label: 'Nothing' },
            { value: 'bar', label: 'Bar' },
            { value: 'block', label: 'Block' },
            { value: 'underline', label: 'Underline' },
          ]}
          onChange={(v) => patch({ cursorInactiveStyle: v })}
          disabled={off}
          indent
        />
        <NumberField
          k="padding"
          id="terminal-padding"
          label="Padding"
          hint="Space around the text of every terminal."
          value={padding}
          min={0}
          max={48}
          unit="px"
          onCommit={(v) => patch({ padding: Math.round(v ?? 8) })}
          disabled={off}
        />
        <SettingField
          k="selectionColor"
          label="Selection colour"
          hint="Empty = the theme's own. A selection is a wash, so it wants an opacity."
        >
          <ColorField
            value={value.selectionColor ?? ''}
            onChange={(hex) => patch({ selectionColor: hex || undefined })}
            allowAlpha
            clearable
            placeholder="Theme"
            swatches={selectionSwatches}
            disabled={off}
            aria-label="Selection colour"
            className={CONTROL_WIDTH}
          />
        </SettingField>
      </Group>

      <Group group="window">
        <SelectField<string>
          k="interfaceSize"
          id="terminal-interface-size"
          label="Interface size"
          hint="The Terminal windows' rail, tabs, bars and panels — apart from the main window's (Settings > Appearance). The terminals' text keeps its own size, and so does the agent view."
          value={String(terminal?.interfaceSize ?? 100)}
          options={INTERFACE_SIZES.map((n) => ({ value: String(n), label: `${n} %${n === 100 ? ' (default)' : ''}` }))}
          onChange={(v) => patch({ interfaceSize: Number(v) })}
          disabled={off}
        />
        <SettingField
          k="themeWindowLook"
          label="Window look"
          hint={
            suggestions.length > 0 ? (
              <>
                {currentTheme?.name ?? 'This theme'} suggests: {suggestions.join(', ')}.{' '}
                {followsThemeLook
                  ? 'Applied, and locked below; what it does not suggest stays yours. Choose My settings to change them — your own values are kept there.'
                  : 'Your settings apply below.'}
              </>
            ) : (
              `${currentTheme?.name ?? 'This theme'} suggests no window settings: yours apply.`
            )
          }
        >
          <LookChoice
            what="the window"
            follows={followsThemeLook}
            disabled={off}
            onFollow={(v) => patch({ themeWindowLook: v ? 'theme' : 'settings' })}
            switchChanges={(toTheme) => {
              const now = look;
              const next = effectiveWindowLook({ ...value, themeWindowLook: toTheme ? 'theme' : 'settings' }, currentTheme);
              return lookChanges([
                { label: 'Window', from: windowWords(now.opacity, now.effect), to: windowWords(next.opacity, next.effect) },
                {
                  label: 'Title bar and rail',
                  from: chromeWords(now.chromeMaterial, now.chromeOpacity, now.chromeBlur),
                  to: chromeWords(next.chromeMaterial, next.chromeOpacity, next.chromeBlur),
                },
              ]);
            }}
            adopt={
              suggestions.length > 0 && !followsThemeLook
                ? {
                    changes: () => {
                      const theirs = effectiveWindowLook({ ...value, themeWindowLook: 'theme' }, currentTheme);
                      return lookChanges([
                        {
                          label: 'Window',
                          from: windowWords(value.windowOpacity, value.windowEffect ?? 'none'),
                          to: windowWords(theirs.opacity, theirs.effect),
                        },
                        {
                          label: 'Title bar and rail',
                          from: chromeWords(value.chromeMaterial, value.chromeOpacity, value.chromeBlur),
                          to: chromeWords(theirs.chromeMaterial, theirs.chromeOpacity, theirs.chromeBlur),
                        },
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
                          label: 'Window',
                          from:
                            suggested?.opacity != null || suggested?.effect
                              ? windowWords(suggested?.opacity ?? 100, suggested?.effect ?? 'none')
                              : 'Not suggested',
                          to: windowWords(winDraft.opacity, winDraft.effect),
                        },
                        {
                          label: 'Title bar and rail',
                          from:
                            suggested && (suggested.chromeMaterial || suggested.chromeOpacity != null || suggested.chromeBlur != null)
                              ? chromeWords(suggested.chromeMaterial, suggested.chromeOpacity, suggested.chromeBlur)
                              : 'Not suggested',
                          to: chromeWords(winDraft.chromeMaterial, winDraft.chromeOpacity, winDraft.chromeBlur),
                        },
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
        <SettingField
          k={['windowOpacity', 'windowEffect']}
          label="Window"
          wide
          hint={
            editingWin
              ? EDITING_HINT
              : locked.opacity || locked.effect
                ? LOCKED_HINT
                : 'What the window itself is made of, over the desktop. Its blur is the system\'s (no slider): Transparent is not offered, a window cannot vanish.'
          }
        >
          <div className="flex w-full items-start gap-3">
            <div className="min-w-0 flex-1">
              <MaterialPicker
                label="Window"
                kinds={WINDOW_KINDS}
                hints={WINDOW_HINTS}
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
                    <span className="w-14 shrink-0 text-muted-foreground">Effect</span>
                    <Select value={shownWin.effect} onValueChange={(v) => applyWin({ windowEffect: v as WindowEffect })}>
                      <SelectTrigger className="h-7 w-40 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {EFFECT_OPTIONS.filter((o) => o.value !== 'none').map((o) => (
                          <SelectItem key={o.value} value={o.value}>
                            {o.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                {shownWin.effect !== 'none' && !EFFECT_OPTIONS.some((o) => o.value === shownWin.effect) && (
                  <p className="flex items-center gap-1 text-xs text-muted-foreground">
                    <Minus className="size-3" /> {shownWin.effect}: an effect of another platform, none here.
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
          label="Title bar and rail"
          wide
          hint={
            editingWin
              ? EDITING_HINT
              : locked.chrome
                ? LOCKED_HINT
                : "What the title bar and the sessions rail are made of, in the theme's chrome colour (Theme Studio › More colours)."
          }
        >
          <div className="flex w-full items-start gap-3">
            <div className="min-w-0 flex-1">
              <MaterialPicker
                label="Title bar and rail"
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
          label="Wallpaper look"
          hint={
            !currentTheme?.background_image
              ? `${currentTheme?.name ?? 'This theme'} has no wallpaper: these settings wait for one that has.`
              : theirWallpaper.length > 0
                ? `${currentTheme.name} sets: ${theirWallpaper.join(', ')}. ${
                    wallpaperFollows
                      ? 'Applied, and locked below; the dimming stays yours. Choose My settings to change them — your own values are kept there.'
                      : 'Your settings apply below; what you have not set takes the theme\'s.'
                  }`
                : `${currentTheme.name} sets no wallpaper values: yours apply.`
          }
        >
          <LookChoice
            what="the wallpaper"
            follows={wallpaperFollows}
            disabled={off}
            onFollow={(v) => patch({ themeWallpaperLook: v ? 'theme' : 'settings' })}
            switchChanges={(toTheme) => {
              const next = effectiveWallpaper({ ...value, themeWallpaperLook: toTheme ? 'theme' : 'settings' }, currentTheme);
              return lookChanges([
                { label: 'Opacity', from: `${wallpaper.opacity} %`, to: `${next.opacity} %` },
                { label: 'Blur', from: `${wallpaper.blur} px`, to: `${next.blur} px` },
                { label: 'Fit', from: FIT_LABEL[wallpaper.fit], to: FIT_LABEL[next.fit] },
              ]);
            }}
            adopt={
              theirWallpaper.length > 0 && !wallpaperFollows
                ? {
                    changes: () => {
                      const theirs = effectiveWallpaper({ ...value, themeWallpaperLook: 'theme' }, currentTheme);
                      return lookChanges([
                        { label: 'Opacity', from: `${wallpaper.opacity} %`, to: `${theirs.opacity} %` },
                        { label: 'Blur', from: `${wallpaper.blur} px`, to: `${theirs.blur} px` },
                        { label: 'Fit', from: FIT_LABEL[wallpaper.fit], to: FIT_LABEL[theirs.fit] },
                      ]);
                    },
                    run: adoptWallpaper,
                  }
                : null
            }
            suggestions={
              currentTheme?.background_image
                ? {
                    theme: currentTheme.name,
                    editing: editingWp,
                    start: () => setWpDraft({ key: currentTheme.key, opacity: wallpaper.opacity, blur: wallpaper.blur, fit: wallpaper.fit }),
                    cancel: () => setWpDraft(null),
                    changes: () => {
                      if (!wpDraft) return [];
                      const img = currentTheme.background_image;
                      return lookChanges([
                        { label: 'Opacity', from: img?.opacity != null ? `${img.opacity} %` : 'Not set', to: `${wpDraft.opacity} %` },
                        {
                          label: 'Blur',
                          from: currentTheme.cortx?.blur != null ? `${currentTheme.cortx.blur} px` : 'Not set',
                          to: `${wpDraft.blur} px`,
                        },
                        {
                          label: 'Fit',
                          from: currentTheme.cortx?.imageFit ? FIT_LABEL[currentTheme.cortx.imageFit] : 'Not set',
                          to: FIT_LABEL[wpDraft.fit],
                        },
                      ]);
                    },
                    save: async () => {
                      if (!wpDraft) return;
                      const d = wpDraft;
                      await saveThemeSuggestions(currentTheme.key, (t) => ({
                        ...t,
                        background_image: t.background_image ? { ...t.background_image, opacity: d.opacity } : t.background_image,
                        cortx: { ...(t.cortx ?? {}), blur: d.blur, imageFit: d.fit },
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
          label="Opacity"
          hint={editingWp ? EDITING_HINT : wallpaperLocked.opacity ? WALLPAPER_LOCKED : themeValueHint(value.wallpaperOpacity)}
          value={shownWp.opacity}
          min={0}
          max={100}
          unit="%"
          onChange={(v) => (editingWp ? setWpDraft((d) => (d ? { ...d, opacity: v } : d)) : patch({ wallpaperOpacity: v }))}
          disabled={off || (wallpaperLocked.opacity && !editingWp)}
        />
        <SliderField
          k="wallpaperBlur"
          id="terminal-wallpaper-blur"
          label="Blur"
          hint={editingWp ? EDITING_HINT : wallpaperLocked.blur ? WALLPAPER_LOCKED : themeValueHint(value.wallpaperBlur)}
          value={shownWp.blur}
          min={0}
          max={40}
          unit="px"
          onChange={(v) => (editingWp ? setWpDraft((d) => (d ? { ...d, blur: v } : d)) : patch({ wallpaperBlur: v }))}
          disabled={off || (wallpaperLocked.blur && !editingWp)}
        />
        <SliderField
          k="wallpaperDim"
          id="terminal-wallpaper-dim"
          label="Dimming"
          hint="Tones the picture down with the theme colour. Always yours: no theme sets it."
          value={value.wallpaperDim ?? 0}
          min={0}
          max={90}
          unit="%"
          onChange={(v) => patch({ wallpaperDim: v })}
          disabled={off}
        />
        <SelectField<WallpaperFit | 'theme'>
          k="wallpaperFit"
          id="terminal-wallpaper-fit"
          label="Fit"
          hint={editingWp ? EDITING_HINT : wallpaperLocked.fit ? WALLPAPER_LOCKED : FIT_HINT[shownWp.fit]}
          value={editingWp ? shownWp.fit : wallpaperLocked.fit ? wallpaper.fit : ((value.wallpaperFit as WallpaperFit | undefined) ?? 'theme')}
          options={[
            { value: 'theme', label: `The theme's (${FIT_LABEL[currentTheme?.cortx?.imageFit ?? 'cover']})` },
            { value: 'cover', label: 'Cover' },
            { value: 'contain', label: 'Contain' },
            { value: 'stretch', label: 'Stretch' },
            { value: 'fit-width', label: 'Fit width' },
            { value: 'fit-height', label: 'Fit height' },
            { value: 'tile', label: 'Tile' },
            { value: 'center', label: 'Centre' },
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
            label="Image size"
            hint="For Tile and Centre: 100 % is the picture at its own size on this screen (its pixels over the screen's scale). Always yours."
            value={wallpaper.scale}
            min={5}
            max={400}
            unit="%"
            onChange={(v) => patch({ wallpaperScale: v })}
            disabled={off}
          />
        )}
        <SelectField<'window' | 'content'>
          k="wallpaperArea"
          id="terminal-wallpaper-area"
          label="Area"
          hint={
            wallpaper.area === 'content'
              ? 'Only the panes: the title bar and the rail keep the theme colour. Always yours.'
              : 'The whole window, behind the title bar and the rail too. Always yours.'
          }
          value={wallpaper.area}
          options={[
            { value: 'window', label: 'Whole window (default)' },
            { value: 'content', label: 'Panes only' },
          ]}
          onChange={(v) => patch({ wallpaperArea: v === 'window' ? undefined : v })}
          disabled={off}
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
