/**
 * The one control for what a surface is made of (`lib/materials.ts`): the
 * material, then only the values it uses — a colour, an opacity (Tinted,
 * Blurred, Frosted), a blur (Blurred, Frosted) — and a preview of the result
 * over a busy backdrop, so the difference between Tinted, Blurred and Frosted
 * is visible before it is applied.
 *
 * Used for the agent view's surfaces and the Terminal window's title bar and
 * rail; any other see-through surface should take it too.
 */
import type { CSSProperties, ReactNode } from 'react';
import { Input } from '@/components/ui/input';
import { ColorField } from '@/components/ui/ColorField';
import { MATERIAL_KINDS, materialCss, materialKind, type Material, type MaterialKind } from '@/lib/materials';
import { cn } from '@/lib/utils';
import { useT } from '@/i18n';

/** A colourful, detailed backdrop: what is behind shows, and a blur shows on it. */
const BACKDROP: CSSProperties = {
  backgroundImage: [
    'repeating-linear-gradient(135deg, rgb(255 255 255 / 0.55) 0 2px, transparent 2px 7px)',
    'linear-gradient(90deg, #f43f5e, #f59e0b 30%, #10b981 60%, #3b82f6)',
  ].join(', '),
};

/**
 * The material over a striped, colourful backdrop. `themeLook` is how the
 * surface looks as the theme draws it, for "Theme".
 */
export function MaterialPreview({
  material,
  base,
  themeLook,
  className,
}: {
  material: Material;
  /** The surface's own colour (CSS). */
  base: string;
  themeLook?: Material;
  className?: string;
}) {
  const css = materialCss(material.kind === 'theme' && themeLook ? themeLook : material, base) ?? {
    background: base,
    filter: 'none',
    shadow: 'none',
  };
  return (
    <div
      aria-hidden
      className={cn('relative h-12 w-20 shrink-0 overflow-hidden rounded-md border border-border', className)}
      style={BACKDROP}
    >
      <span className="absolute top-1 left-1.5 text-[10px] font-bold text-white mix-blend-difference">Aa</span>
      <div
        className="absolute inset-x-2 top-3 bottom-1.5 grid place-items-center rounded-[5px] border border-white/15 text-[10px] font-medium text-foreground"
        style={{
          background: css.background,
          backdropFilter: css.filter,
          WebkitBackdropFilter: css.filter,
          boxShadow: css.shadow,
        }}
      >
        Aa
      </div>
    </div>
  );
}

function MiniSlider({
  label,
  value,
  min,
  max,
  unit,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  unit: string;
  disabled?: boolean;
  onChange: (v: number) => void;
}) {
  const clamp = (n: number) => Math.min(max, Math.max(min, Math.round(n)));
  return (
    <label className="flex items-center gap-2 text-xs">
      <span className="w-14 shrink-0 text-muted-foreground">{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={1}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(clamp(Number(e.target.value)))}
        className="h-1.5 w-32 cursor-pointer accent-primary disabled:cursor-not-allowed disabled:opacity-50"
      />
      <Input
        type="number"
        min={min}
        max={max}
        value={value}
        disabled={disabled}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (Number.isFinite(n)) onChange(clamp(n));
        }}
        className="h-7 w-16 text-xs tabular-nums"
        aria-label={label}
      />
      <span className="w-5 text-muted-foreground">{unit}</span>
    </label>
  );
}

export function MaterialPicker({
  value,
  onChange,
  kinds,
  colorable = true,
  maxBlur = 60,
  disabled,
  label,
  hideKinds = false,
  minOpacity = 0,
  blurControl = true,
  hints,
  children,
}: {
  value: Material;
  onChange: (m: Material) => void;
  /** The materials offered (default: all). */
  kinds?: readonly MaterialKind[];
  /** Whether a colour can be set (else the surface's own is used). */
  colorable?: boolean;
  maxBlur?: number;
  disabled?: boolean;
  /** For the accessible names. */
  label: string;
  /** Only the values (the material is chosen elsewhere). */
  hideKinds?: boolean;
  /** The lowest opacity allowed (a window cannot vanish: 20). */
  minOpacity?: number;
  /** A blur slider for Blurred / Frosted (false: the blur is the system's). */
  blurControl?: boolean;
  /** What a material means here, when it differs from the general hint. */
  hints?: Partial<Record<MaterialKind, string>>;
  /** More controls under the values (a system effect to pick…). */
  children?: ReactNode;
}) {
  const t = useT();
  const m = t.settings.material;
  const offered = MATERIAL_KINDS.filter((k) => !kinds || kinds.includes(k.kind));
  const kind = materialKind(value.kind);
  const set = (change: Partial<Material>) => onChange({ ...value, ...change });
  const showColor = colorable && value.kind !== 'theme' && value.kind !== 'clear';
  return (
    <div className={cn('space-y-2', disabled && 'pointer-events-none opacity-50')}>
      {!hideKinds && (
        <>
          {/* A regular grid, not a wrapping pill row: six choices in
              two even rows read as one control at any card width. */}
          <div role="radiogroup" aria-label={m.material(label)} className="grid grid-cols-3 gap-1 rounded-sm bg-muted p-1 text-xs">
            {offered.map((k) => {
              const active = k.kind === value.kind;
              return (
                <button
                  key={k.kind}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  title={hints?.[k.kind] ?? k.hint}
                  onClick={() => set({ kind: k.kind })}
                  className={cn(
                    'h-7 truncate rounded-[calc(var(--rad-sm)-2px)] px-1.5 font-medium transition-colors',
                    active
                      ? 'bg-[var(--tab-active-bg)] text-[var(--tab-active-fg)] shadow-[var(--tab-active-shadow)]'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {k.label}
                </button>
              );
            })}
          </div>
          <p className="text-xs text-muted-foreground">{hints?.[kind.kind] ?? kind.hint}</p>
        </>
      )}
      {(showColor || kind.opacity || (kind.blur && blurControl) || children) && (
        <div className="space-y-1.5">
          {showColor && (
            <div className="flex items-center gap-2 text-xs">
              <span className="w-14 shrink-0 text-muted-foreground">{m.colour}</span>
              <ColorField
                value={value.color ?? ''}
                onChange={(hex) => set({ color: hex || null })}
                clearable
                placeholder={m.itsOwn}
                aria-label={m.colourLabel(label)}
                className="w-40"
              />
            </div>
          )}
          {kind.opacity && (
            <MiniSlider
              label={m.opacity}
              value={Math.max(minOpacity, value.opacity)}
              min={minOpacity}
              max={100}
              unit="%"
              onChange={(v) => set({ opacity: v })}
            />
          )}
          {kind.blur && blurControl && (
            <MiniSlider label={m.blur} value={value.blur} min={0} max={maxBlur} unit="px" onChange={(v) => set({ blur: v })} />
          )}
          {children}
        </div>
      )}
    </div>
  );
}
