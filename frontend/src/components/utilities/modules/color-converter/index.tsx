import { useEffect, useMemo, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { Copy, Pipette } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useT } from '@/i18n';
import { openScreenTool } from '@/lib/screenTools';
import { cn } from '@/lib/utils';

import { NumberField, PanelLayout, Row, Toggle } from '../../fields';
import { usePanelOptions } from '../../options';
import type { UtilityPanelProps } from '../../types';
import {
  buildScale,
  contrastRatio,
  formatHex,
  formatHsl,
  formatHsv,
  formatOklch,
  formatRgb,
  parseColor,
  readableTextOn,
  wcagRating,
  type Rgb,
} from '../../lib/color';

interface ColorOptions {
  input: string;
  alpha: number;
  showScale: boolean;
  contrastAgainst: string;
}

const DEFAULT_OPTIONS: ColorOptions = {
  input: '#6366f1',
  alpha: 100,
  showScale: true,
  contrastAgainst: '#ffffff',
};

const PRESETS = ['#6366f1', '#ef4444', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899', '#64748b'];

function Swatch({ color, className }: { color: Rgb; className?: string }) {
  return (
    <div
      className={cn('rounded-md border', className)}
      style={{ backgroundColor: formatRgb(color) }}
      aria-hidden
    />
  );
}

export default function ColorConverterPanel({ ctx }: UtilityPanelProps) {
  const t = useT();
  const m = t.tools.utilities.colorConverter;
  const { options, update, reset } = usePanelOptions<ColorOptions>(ctx, DEFAULT_OPTIONS);
  const [pickerError, setPickerError] = useState<string | null>(null);
  const waiting = useRef(false);

  const parsed = useMemo(() => parseColor(options.input), [options.input]);
  const color = useMemo<Rgb | null>(
    () => (parsed ? { ...parsed, a: options.alpha / 100 } : null),
    [parsed, options.alpha],
  );

  const background = useMemo(() => parseColor(options.contrastAgainst), [options.contrastAgainst]);
  const scale = useMemo(() => (color && options.showScale ? buildScale(color) : []), [color, options.showScale]);

  const formats = useMemo(() => {
    if (!color) return [];
    return [
      { label: 'HEX', value: formatHex(color, color.a < 1) },
      { label: 'RGB', value: formatRgb(color) },
      { label: 'HSL', value: formatHsl(color) },
      { label: 'HSV', value: formatHsv(color) },
      { label: 'OKLCH', value: formatOklch(color) },
    ];
  }, [color]);

  const contrast = color && background ? contrastRatio(color, background) : null;

  // CortX's own picker (works over any app), then the colour it copied.
  useEffect(() => {
    const off = listen<{ kind: string; value: string }>('screen-tool-result', (e) => {
      if (e.payload.kind === 'color' && waiting.current) {
        waiting.current = false;
        update({ input: e.payload.value });
      }
    });
    return () => {
      void off.then((f) => f());
    };
  }, [update]);

  const pickFromScreen = () => {
    waiting.current = true;
    openScreenTool('picker').then(
      () => setPickerError(null),
      (error: unknown) => setPickerError(`${m.noPicker} (${String(error)})`),
    );
  };

  return (
    <PanelLayout
      options={
        <>
          <Row label={m.color} hint={m.colorHint}>
            <div className="flex gap-2">
              <Input
                value={options.input}
                onChange={(e) => update({ input: e.target.value })}
                placeholder="#6366f1"
                className={cn('font-mono', !parsed && options.input && 'border-destructive')}
              />
              <Button variant="outline" size="icon" onClick={pickFromScreen} title={m.pickFromScreen}>
                <Pipette className="size-4" />
              </Button>
            </div>
          </Row>

          {pickerError && <p className="text-xs text-destructive">{pickerError}</p>}

          <Row label={m.presets}>
            <div className="flex flex-wrap gap-1.5">
              {PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => update({ input: preset })}
                  className="size-7 rounded-md border transition-transform hover:scale-110"
                  style={{ backgroundColor: preset }}
                  title={preset}
                />
              ))}
            </div>
          </Row>

          <NumberField
            label={m.alpha}
            min={0}
            max={100}
            suffix="%"
            value={options.alpha}
            onChange={(alpha) => update({ alpha })}
          />

          <Row label={m.contrastAgainst}>
            <Input
              value={options.contrastAgainst}
              onChange={(e) => update({ contrastAgainst: e.target.value })}
              placeholder="#ffffff"
              className={cn('font-mono', !background && 'border-destructive')}
            />
          </Row>

          <Toggle
            label={m.showScale}
            checked={options.showScale}
            onChange={(showScale) => update({ showScale })}
          />

          <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={reset}>
            {t.tools.utilities.resetDefaults}
          </Button>
        </>
      }
      output={
        !color ? (
          <p className="text-sm text-muted-foreground">{m.enterColor}</p>
        ) : (
          <>
            <div
              className="flex h-28 items-end justify-between rounded-lg border p-4"
              style={{ backgroundColor: formatRgb(color) }}
            >
              <span
                className="font-mono text-sm font-medium"
                style={{ color: formatRgb(readableTextOn(color)) }}
              >
                {formatHex(color, color.a < 1)}
              </span>
              {contrast !== null && (
                <Badge variant="secondary">
                  {contrast.toFixed(2)}:1 · {wcagRating(contrast)}
                </Badge>
              )}
            </div>

            <div className="divide-y rounded-md border">
              {formats.map((format) => (
                <button
                  key={format.label}
                  type="button"
                  onClick={() => ctx.copy(format.value)}
                  title={t.tools.utilities.clickToCopy}
                  className="group flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-accent/50"
                >
                  <span className="w-16 shrink-0 text-xs text-muted-foreground">{format.label}</span>
                  <code className="min-w-0 flex-1 break-all font-mono text-sm">{format.value}</code>
                  <Copy className="size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                </button>
              ))}
            </div>

            {scale.length > 0 && (
              <Row label={m.scale}>
                <div className="overflow-hidden rounded-md border">
                  <div className="flex">
                    {scale.map(({ step, color: shade }) => (
                      <button
                        key={step}
                        type="button"
                        onClick={() => ctx.copy(formatHex(shade))}
                        title={`${step} — ${formatHex(shade)}`}
                        className="h-16 flex-1 text-[11px] font-medium"
                        style={{
                          backgroundColor: formatRgb(shade),
                          color: formatRgb(readableTextOn(shade)),
                        }}
                      >
                        {step}
                      </button>
                    ))}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-2"
                  onClick={() =>
                    ctx.copy(scale.map(({ step, color: shade }) => `${step}: ${formatHex(shade)}`).join('\n'))
                  }
                >
                  <Copy className="size-4" />
                  {m.copyScale}
                </Button>
              </Row>
            )}

            {background && (
              <Row label={m.previewOnBackground}>
                <div
                  className="flex items-center gap-3 rounded-md border p-4"
                  style={{ backgroundColor: formatRgb(background) }}
                >
                  <Swatch color={color} className="size-10" />
                  <span className="font-medium" style={{ color: formatRgb(color) }}>
                    {m.pangram}
                  </span>
                </div>
              </Row>
            )}
          </>
        )
      }
    />
  );
}
