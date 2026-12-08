/**
 * What the tabs are made of (Settings > Tabs > Tab look): the current tab and
 * the others, in the sessions rail and the tab strip, each a material
 * (`lib/materials.ts`) — the agent view's surfaces model, with its own look
 * switch (`themeTabsLook`) and the theme's suggestions (`cortx.tabs`). A tab
 * you coloured keeps its colour's tint (`.tt-tint`).
 *
 * The colours a tab can be given: the theme's palette when it has one (and
 * the tabs look follows it), else CortX's; then the colours you added.
 *
 * Pure but for the defaults it imports.
 */
import { materialCss } from '../../lib/materials.ts';
import { msg } from '../../i18n/index.ts';
import { effectiveSurface, type SurfaceDef, type SurfaceSuggestions } from './agent-view/surfaces.ts';

export type TabSurfaceId = 'current' | 'other';
export const TABS_LOOK_KEY = 'themeTabsLook';

/** Its words (label, hint, theme look) are read in the current language when shown. */
export const TAB_SURFACES: readonly SurfaceDef<TabSurfaceId>[] = [
  {
    id: 'current',
    get label() {
      return msg().terminal.tabSurfaces.current.label;
    },
    get hint() {
      return msg().terminal.tabSurfaces.current.hint;
    },
    colorKey: 'tabCurrentColor',
    opacityKey: 'tabCurrentOpacity',
    materialKey: 'tabCurrentMaterial',
    blurKey: 'tabCurrentBlur',
    token: 'var(--surface)',
    defaultOpacity: 100,
    get themeLook() {
      return msg().terminal.tabSurfaces.current.themeLook;
    },
  },
  {
    id: 'other',
    get label() {
      return msg().terminal.tabSurfaces.other.label;
    },
    get hint() {
      return msg().terminal.tabSurfaces.other.hint;
    },
    colorKey: 'tabOtherColor',
    opacityKey: 'tabOtherOpacity',
    materialKey: 'tabOtherMaterial',
    blurKey: 'tabOtherBlur',
    token: 'var(--card)',
    defaultOpacity: 40,
    get themeLook() {
      return msg().terminal.tabSurfaces.other.themeLook;
    },
  },
];

type Config = Record<string, unknown> | null | undefined;

/** `:root` variables and the surfaces that are set (`data-tab-surfaces`). */
export function tabSurfaceStyle(cfg: Config, suggestions: SurfaceSuggestions): { vars: Record<string, string>; on: string } {
  const vars: Record<string, string> = {};
  const on: string[] = [];
  for (const s of TAB_SURFACES) {
    const m = effectiveSurface(cfg, s, suggestions, TABS_LOOK_KEY).material;
    const css = materialCss(m, s.token);
    if (!css) continue;
    vars[`--cx-tab-${s.id}-bg`] = css.background;
    vars[`--cx-tab-${s.id}-filter`] = css.filter;
    vars[`--cx-tab-${s.id}-shadow`] = css.shadow;
    on.push(s.id);
  }
  return { vars, on: on.join(' ') };
}

/** A colour of the tab menu. */
export interface TabColor {
  name: string;
  value: string;
}

/**
 * The colours offered for a tab: the theme's palette (while the tabs look
 * follows the theme and it has one), else `fallback` (CortX's); then yours.
 */
export function tabPalette(
  cfg: Config,
  themePalette: readonly string[] | null | undefined,
  fallback: readonly TabColor[]
): { colors: TabColor[]; fromTheme: boolean; custom: string[] } {
  const follows = cfg?.[TABS_LOOK_KEY] !== 'settings';
  const theirs = follows ? (themePalette ?? []).filter((c) => /^#[0-9a-f]{3,8}$/i.test(c)) : [];
  const base = theirs.length > 0 ? theirs.map((value) => ({ name: value, value })) : [...fallback];
  const raw = cfg?.tabCustomColors;
  const custom = Array.isArray(raw) ? raw.filter((c): c is string => typeof c === 'string' && /^#[0-9a-f]{3,8}$/i.test(c)) : [];
  const seen = new Set(base.map((c) => c.value.toLowerCase()));
  return {
    colors: [...base, ...custom.filter((c) => !seen.has(c.toLowerCase())).map((value) => ({ name: value, value }))],
    fromTheme: theirs.length > 0,
    custom,
  };
}

