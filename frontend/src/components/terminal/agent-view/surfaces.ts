/**
 * The surfaces of the agent view (ticket CORT-62) whose colour and opacity
 * the user can set: Settings > Agents > Agent view colours.
 *
 * Nothing set, a surface keeps the theme's look. Set (a colour, or an
 * opacity other than its default), the view gets `--av-<id>-bg` and lists
 * the surface in `data-av-surfaces`, which `styles/agent-view-surfaces.css`
 * applies to the elements marked `av-<id>` (and to Streamdown's code blocks,
 * inline code and tables).
 *
 * Pure, tested in `surfaces.test.ts`.
 */

export type SurfaceId = 'bubble' | 'code' | 'table' | 'card' | 'composer' | 'panel';

export interface SurfaceDef {
  id: SurfaceId;
  label: string;
  hint: string;
  colorKey: string;
  opacityKey: string;
  /** The theme colour the surface uses when no colour is set. */
  token: string;
  /** Its opacity in the theme's own look (%), the slider's default. */
  defaultOpacity: number;
}

export const SURFACES: readonly SurfaceDef[] = [
  {
    id: 'bubble',
    label: 'Your messages',
    hint: 'The bubbles of what you wrote.',
    colorKey: 'agentViewBubbleColor',
    opacityKey: 'agentViewBubbleOpacity',
    token: 'var(--secondary)',
    defaultOpacity: 100,
  },
  {
    id: 'code',
    label: 'Code',
    hint: "Code blocks, inline code, and the commands and diffs of the agent's steps.",
    colorKey: 'agentViewCodeColor',
    opacityKey: 'agentViewCodeOpacity',
    token: 'var(--sidebar)',
    defaultOpacity: 100,
  },
  {
    id: 'table',
    label: 'Tables',
    hint: 'Tables in the answers.',
    colorKey: 'agentViewTableColor',
    opacityKey: 'agentViewTableOpacity',
    token: 'var(--sidebar)',
    defaultOpacity: 100,
  },
  {
    id: 'card',
    label: 'Cards',
    hint: 'To-do list, plan, questions, permission requests, step details.',
    colorKey: 'agentViewCardColor',
    opacityKey: 'agentViewCardOpacity',
    token: 'var(--card)',
    defaultOpacity: 75,
  },
  {
    id: 'composer',
    label: 'Composer',
    hint: 'The field you write in.',
    colorKey: 'agentViewComposerColor',
    opacityKey: 'agentViewComposerOpacity',
    token: 'var(--card)',
    defaultOpacity: 100,
  },
  {
    id: 'panel',
    label: 'Side panel',
    hint: 'The session panel on the right.',
    colorKey: 'agentViewPanelColor',
    opacityKey: 'agentViewPanelOpacity',
    token: 'var(--card)',
    defaultOpacity: 40,
  },
];

export const BLUR_KEY = 'agentViewSurfaceBlur';

type Config = Record<string, unknown> | null | undefined;

function clampPct(v: number): number {
  return Math.min(100, Math.max(0, Math.round(v)));
}

/** A surface's colour (null = the theme's) and opacity, as the settings hold them. */
export function surfaceSetting(cfg: Config, s: SurfaceDef): { color: string | null; opacity: number } {
  const raw = cfg?.[s.colorKey];
  const color = typeof raw === 'string' && raw.trim() ? raw.trim() : null;
  const op = cfg?.[s.opacityKey];
  return { color, opacity: typeof op === 'number' && Number.isFinite(op) ? clampPct(op) : s.defaultOpacity };
}

export interface SurfaceStyle {
  /** CSS variables for the view's root. */
  vars: Record<string, string>;
  /** `data-av-surfaces`: the surfaces that are set (empty = theme look everywhere). */
  on: string;
}

/** The root's variables and surface list, from the terminal settings. */
export function surfaceStyle(cfg: Config): SurfaceStyle {
  const vars: Record<string, string> = {};
  const on: string[] = [];
  for (const s of SURFACES) {
    const { color, opacity } = surfaceSetting(cfg, s);
    if (!color && opacity === s.defaultOpacity) continue;
    vars[`--av-${s.id}-bg`] = opacity >= 100 ? color ?? s.token : `color-mix(in srgb, ${color ?? s.token} ${opacity}%, transparent)`;
    on.push(s.id);
  }
  const blur = cfg?.[BLUR_KEY];
  if (typeof blur === 'number' && blur > 0) {
    vars['--av-blur'] = `${Math.min(40, Math.round(blur))}px`;
    on.push('blur');
  }
  return { vars, on: on.join(' ') };
}
