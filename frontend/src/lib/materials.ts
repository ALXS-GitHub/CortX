/**
 * The "materials" a see-through surface can be made of — one model for every
 * background CortX lets you tune (the agent view's bubbles, cards, composer,
 * panel…, the Terminal window's title bar and rail), so an opacity and a blur
 * mean the same thing everywhere and only show where they have an effect:
 *
 * - **Default** (`theme`): nothing changed — CortX's own look for the
 *   element, in the theme's colours. Not the theme's *suggestions*.
 * - **Transparent**: no background at all; what is behind shows as it is.
 * - **Tinted**: the colour at an opacity; what is behind stays sharp.
 * - **Blurred**: the colour at an opacity, what is behind blurred.
 * - **Frosted**: a stronger, milky blur — colours behind brightened, a faint
 *   highlight on the top edge — as glass that diffuses light.
 * - **Solid**: the colour, opaque; nothing shows through.
 *
 * An opacity matters only for Tinted, Blurred and Frosted; a blur only for
 * Blurred and Frosted — and a blur only shows where something is behind (a
 * wallpaper, a see-through window): over a plain colour it changes nothing.
 *
 * Pure, tested in `materials.test.ts`.
 */

export type MaterialKind = 'theme' | 'clear' | 'tint' | 'blur' | 'frosted' | 'solid';
/** What the Terminal window's title bar and rail can be: no "theme" — they are the theme's own chrome. */
export type ChromeMaterialKind = Exclude<MaterialKind, 'theme'>;
/** What a floating surface you read (a toast, the agent prompt) can be: never transparent. */
export type PopMaterialKind = Exclude<MaterialKind, 'theme' | 'clear'>;
export const POP_KINDS: readonly MaterialKind[] = ['tint', 'blur', 'frosted', 'solid'];

export interface Material {
  kind: MaterialKind;
  /** Any CSS colour; null: the element's own (theme) colour. */
  color: string | null;
  /** 0–100 %. */
  opacity: number;
  /** px. */
  blur: number;
}

export const MATERIAL_KINDS: readonly {
  kind: MaterialKind;
  label: string;
  hint: string;
  opacity: boolean;
  blur: boolean;
}[] = [
  {
    kind: 'theme',
    label: 'Default',
    hint: "CortX's own look for it, in the theme's colours — nothing of yours set.",
    opacity: false,
    blur: false,
  },
  {
    kind: 'clear',
    label: 'Transparent',
    hint: 'No background: what is behind shows as it is.',
    opacity: false,
    blur: false,
  },
  {
    kind: 'tint',
    label: 'Tinted',
    hint: 'The colour at an opacity; what is behind stays sharp.',
    opacity: true,
    blur: false,
  },
  {
    kind: 'blur',
    label: 'Blurred',
    hint: 'The colour at an opacity; what is behind is blurred.',
    opacity: true,
    blur: true,
  },
  {
    kind: 'frosted',
    label: 'Frosted',
    hint: 'A milky blur: what is behind blurred and brightened, a light edge on top.',
    opacity: true,
    blur: true,
  },
  {
    kind: 'solid',
    label: 'Solid',
    hint: 'The colour, opaque: nothing shows through.',
    opacity: false,
    blur: false,
  },
];

export function materialKind(kind: MaterialKind) {
  return MATERIAL_KINDS.find((k) => k.kind === kind) ?? MATERIAL_KINDS[0];
}

const KINDS = new Set<MaterialKind>(MATERIAL_KINDS.map((k) => k.kind));

function clamp(n: unknown, min: number, max: number, fallback: number): number {
  return typeof n === 'number' && Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
}

/** A stored material, checked (a settings file is edited by hand too). */
export function readMaterial(raw: unknown, defaults: Partial<Material> = {}): Material {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const kind = typeof o.kind === 'string' && KINDS.has(o.kind as MaterialKind) ? (o.kind as MaterialKind) : (defaults.kind ?? 'theme');
  const color = typeof o.color === 'string' && o.color.trim() ? o.color.trim() : (defaults.color ?? null);
  return {
    kind,
    color,
    opacity: clamp(o.opacity, 0, 100, defaults.opacity ?? 80),
    blur: clamp(o.blur, 0, 60, defaults.blur ?? (kind === 'frosted' ? 24 : 12)),
  };
}

export interface MaterialCss {
  /** The background (a colour, possibly see-through, or `transparent`). */
  background: string;
  /** `backdrop-filter` (`none` when nothing is blurred). */
  filter: string;
  /** A highlight for Frosted, `none` otherwise. */
  shadow: string;
}

function at(color: string, opacity: number): string {
  return opacity >= 100 ? color : `color-mix(in srgb, ${color} ${opacity}%, transparent)`;
}

/**
 * The CSS of a material over an element whose own colour is `base` (a CSS
 * colour or `var(...)`). Null for "Default": leave the element alone.
 */
export function materialCss(m: Material, base: string): MaterialCss | null {
  const color = m.color ?? base;
  switch (m.kind) {
    case 'theme':
      return null;
    case 'clear':
      return { background: 'transparent', filter: 'none', shadow: 'none' };
    case 'solid':
      return { background: color, filter: 'none', shadow: 'none' };
    case 'tint':
      return {
        background: at(color, m.opacity),
        filter: 'none',
        shadow: 'none',
      };
    case 'blur':
      return {
        background: at(color, m.opacity),
        filter: m.blur > 0 ? `blur(${m.blur}px)` : 'none',
        shadow: 'none',
      };
    case 'frosted':
      return {
        // A touch of white in the tint: frosted glass scatters light.
        background: `color-mix(in srgb, ${at(color, m.opacity)} 88%, rgb(255 255 255 / ${Math.round(m.opacity * 0.12)}%))`,
        filter: `blur(${Math.max(m.blur, 1)}px) saturate(170%) brightness(1.04)`,
        shadow: 'inset 0 1px 0 rgb(255 255 255 / 12%)',
      };
  }
}

/** "Blurred, 70 %, 12 px" — a material in words. */
export function describeMaterial(m: Material): string {
  const k = materialKind(m.kind);
  const parts: string[] = [k.label];
  if (k.opacity) parts.push(`${m.opacity} %`);
  if (k.blur) parts.push(`${m.blur} px`);
  return parts.join(', ');
}
