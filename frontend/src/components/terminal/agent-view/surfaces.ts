/**
 * The surfaces of the agent view (ticket CORT-62) and what each is made of:
 * Settings > Agents > Agent view surfaces.
 *
 * Each surface has a material (`lib/materials.ts`): as the theme draws it,
 * transparent, tinted, blurred, frosted or solid — plus its colour, opacity
 * and blur where the material uses them. Left as the theme, a surface keeps
 * its own look and nothing is written. Set, the view gets `--av-<id>-bg`,
 * `--av-<id>-filter` (and `--av-<id>-shadow` when frosted) and lists the
 * surface in `data-av-surfaces`, which `styles/agent-view-surfaces.css`
 * applies to the elements marked `av-<id>` (and to Streamdown's code blocks,
 * inline code and tables) — background *and* backdrop, so a Tinted surface
 * really is sharp behind, even one the theme blurs.
 *
 * A theme may suggest a material for any surface (`cortx.agentView`); while
 * "Agent view look" (`themeAgentViewLook`) follows the theme, a surface it
 * suggests one for takes it, the others keep your settings. Neither side is
 * forced: the theme can suggest nothing, you can choose "My settings".
 *
 * Settings from before materials (a colour and an opacity per surface, one
 * blur for all) are read as Tinted — Blurred when that blur was on.
 *
 * Pure, tested in `surfaces.test.ts`.
 */
import { materialCss, readMaterial, type Material, type MaterialKind } from '../../../lib/materials.ts';

export type SurfaceId = 'bubble' | 'code' | 'table' | 'card' | 'composer' | 'panel';

export interface SurfaceDef<Id extends string = SurfaceId> {
  id: Id;
  label: string;
  hint: string;
  colorKey: string;
  opacityKey: string;
  materialKey: string;
  blurKey: string;
  /** The theme colour the surface uses when no colour is set. */
  token: string;
  /** The opacity a material starts at (%): the theme's own, about. */
  defaultOpacity: number;
  /** What "Theme" looks like here, in words. */
  themeLook: string;
}

function def(
  id: SurfaceId,
  key: string,
  label: string,
  hint: string,
  token: string,
  defaultOpacity: number,
  themeLook: string,
): SurfaceDef {
  return {
    id,
    label,
    hint,
    colorKey: `agentView${key}Color`,
    opacityKey: `agentView${key}Opacity`,
    materialKey: `agentView${key}Material`,
    blurKey: `agentView${key}Blur`,
    token,
    defaultOpacity,
    themeLook,
  };
}

export const SURFACES: readonly SurfaceDef[] = [
  def('bubble', 'Bubble', 'Your messages', 'The bubbles of what you wrote.', 'var(--secondary)', 100, 'solid, a shade off the background'),
  def('code', 'Code', 'Code', "Code blocks, inline code, and the commands and diffs of the agent's steps.", 'var(--sidebar)', 100, 'solid'),
  def('table', 'Table', 'Tables', 'Tables in the answers.', 'var(--sidebar)', 100, 'solid'),
  def(
    'card',
    'Card',
    'Cards',
    'To-do list, plan, questions, permission requests, step details, background tasks.',
    'var(--card)',
    75,
    'tinted about 75 %, a light blur on the task list',
  ),
  def('composer', 'Composer', 'Composer', 'The field you write in.', 'var(--card)', 100, 'solid'),
  def('panel', 'Panel', 'Side panel', 'The session panel on the right.', 'var(--card)', 40, 'tinted 40 %, lightly blurred'),
];

/** The shade inline code starts from (Streamdown's `bg-muted`). */
export const INLINE_CODE_TOKEN = 'var(--muted)';

/** The one blur every surface shared before materials (px). */
export const LEGACY_BLUR_KEY = 'agentViewSurfaceBlur';

type Config = Record<string, unknown> | null | undefined;

function num(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

/** A surface's material as the settings hold it (older settings read in). */
export function surfaceMaterial(cfg: Config, s: SurfaceDef<string>): Material {
  const rawColor = cfg?.[s.colorKey];
  const color = typeof rawColor === 'string' && rawColor.trim() ? rawColor.trim() : null;
  const opacity = num(cfg?.[s.opacityKey]);
  const legacyBlur = num(cfg?.[LEGACY_BLUR_KEY]) ?? 0;
  const rawKind = cfg?.[s.materialKey];
  let kind: unknown = rawKind;
  if (typeof rawKind !== 'string') {
    const tinted = color !== null || (opacity !== undefined && Math.round(opacity) !== s.defaultOpacity);
    kind = legacyBlur > 0 ? 'blur' : tinted ? 'tint' : 'theme';
  }
  return readMaterial(
    {
      kind,
      color,
      opacity,
      blur: num(cfg?.[s.blurKey]) ?? (legacyBlur > 0 ? legacyBlur : undefined),
    },
    { opacity: s.defaultOpacity },
  );
}

/** The settings that store a material for a surface (the legacy blur left to the caller). */
export function surfacePatch(s: SurfaceDef<string>, m: Material): Record<string, unknown> {
  return {
    [s.materialKey]: m.kind satisfies MaterialKind,
    [s.colorKey]: m.color ?? undefined,
    [s.opacityKey]: m.opacity,
    [s.blurKey]: m.blur,
  };
}

/**
 * Every surface's material written out and the legacy shared blur dropped:
 * done on the first change, so changing one surface never changes how the
 * others read.
 */
export function materializeSurfaces(cfg: Config): Record<string, unknown> {
  const out: Record<string, unknown> = { [LEGACY_BLUR_KEY]: undefined };
  for (const s of SURFACES) {
    if (typeof cfg?.[s.materialKey] === 'string') continue;
    const m = surfaceMaterial(cfg, s);
    if (m.kind !== 'theme') Object.assign(out, surfacePatch(s, m));
  }
  return out;
}

/** What a theme suggests, per surface (any may be missing). */
/** One surface's material as a theme suggests it. */
export interface SurfaceSuggestion {
  material: string;
  color?: string | null;
  opacity?: number | null;
  blur?: number | null;
}

/**
 * What a theme suggests, per surface id (any may be missing): an object of
 * `SurfaceSuggestion`s — the agent view's (`cortx.agentView`), the tabs'
 * (`cortx.tabs`). Kept as `object` so the theme's typed interfaces fit.
 */
export type SurfaceSuggestions = object | null | undefined;

/** The material a theme suggests for a surface, null when none. */
export function suggestedMaterial(suggestions: SurfaceSuggestions, s: SurfaceDef<string>): Material | null {
  const sug = (suggestions as Record<string, SurfaceSuggestion | null | undefined> | null | undefined)?.[s.id];
  if (!sug || typeof sug.material !== 'string') return null;
  const m = readMaterial(
    {
      kind: sug.material,
      color: sug.color ?? null,
      opacity: sug.opacity ?? undefined,
      blur: sug.blur ?? undefined,
    },
    { kind: 'theme', opacity: s.defaultOpacity },
  );
  // A material it does not know: no suggestion rather than "theme".
  return m.kind === 'theme' && sug.material !== 'theme' ? null : m;
}

/** Whether the theme's suggestions apply (the setting, default yes). */
export function followsThemeSurfaces(cfg: Config, lookKey = 'themeAgentViewLook'): boolean {
  return cfg?.[lookKey] !== 'settings';
}

/** A surface's material as it applies, and where it comes from. */
export function effectiveSurface(
  cfg: Config,
  s: SurfaceDef<string>,
  suggestions: SurfaceSuggestions,
  lookKey = 'themeAgentViewLook',
): { material: Material; from: 'theme' | 'settings' } {
  const sug = followsThemeSurfaces(cfg, lookKey) ? suggestedMaterial(suggestions, s) : null;
  return sug ? { material: sug, from: 'theme' } : { material: surfaceMaterial(cfg, s), from: 'settings' };
}

/**
 * The materials that apply now, written as your settings, with the look
 * switched to "My settings": to start from the theme's suggestions, or when
 * you change one surface while they applied (that one becomes yours, the
 * others are kept as they looked).
 */
export function adoptSurfaces(cfg: Config, suggestions: SurfaceSuggestions): Record<string, unknown> {
  const out: Record<string, unknown> = {
    ...materializeSurfaces(cfg),
    themeAgentViewLook: 'settings',
  };
  for (const s of SURFACES) {
    const { material, from } = effectiveSurface(cfg, s, suggestions);
    if (from === 'theme') Object.assign(out, surfacePatch(s, material));
  }
  return out;
}

export interface SurfaceStyle {
  /** CSS variables for the view's root. */
  vars: Record<string, string>;
  /** `data-av-surfaces`: the surfaces that are set (empty = theme look everywhere). */
  on: string;
  /** `data-av-frosted`: the frosted ones (their light edge). */
  frosted: string;
}

/** The root's variables and surface lists, from the terminal settings (and the theme's suggestions). */
export function surfaceStyle(cfg: Config, suggestions?: SurfaceSuggestions): SurfaceStyle {
  const vars: Record<string, string> = {};
  const on: string[] = [];
  const frosted: string[] = [];
  for (const s of SURFACES) {
    const m = effectiveSurface(cfg, s, suggestions).material;
    const css = materialCss(m, s.token);
    if (!css) continue;
    vars[`--av-${s.id}-bg`] = css.background;
    vars[`--av-${s.id}-filter`] = css.filter;
    // Inline code sits on the page, not in a frame: from the frame's colour
    // (the page's own, about) it would vanish. It keeps its own shade — the
    // theme's `--muted`, as in the Default look — unless you chose a colour.
    // Its colour only, never a blur: a backdrop filter on a piece of code
    // cut over two lines blurs the whole box around both pieces, the text
    // of the paragraph with it.
    if (s.id === 'code') {
      vars['--av-code-inline-bg'] = materialCss(m, INLINE_CODE_TOKEN)!.background;
    }
    on.push(s.id);
    if (m.kind === 'frosted') {
      vars[`--av-${s.id}-shadow`] = css.shadow;
      frosted.push(s.id);
    }
  }
  return { vars, on: on.join(' '), frosted: frosted.join(' ') };
}
