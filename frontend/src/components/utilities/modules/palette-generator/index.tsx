import { useCallback, useMemo, useState } from 'react';
import { Copy, Loader2, RotateCcw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';

import { FileDropZone } from '../../FileFields';
import { NumberField, PanelLayout, Row, SelectField, Toggle } from '../../fields';
import { formatHex, formatRgb, parseColor, readableTextOn, type Rgb } from '../../lib/color';
import { usePanelOptions } from '../../options';
import type { UtilityPanelProps } from '../../types';
import {
  EXPORT_FORMATS,
  SCHEMES,
  buildPalette,
  exportPalette,
  exportScale,
  extractPalette,
  pixelsFromImage,
  type ExportFormat,
  type Scheme,
} from './palette';

interface PaletteOptions {
  base: string;
  scheme: Scheme;
  count: number;
  name: string;
  exportFormat: ExportFormat;
  exportAsScale: boolean;
  extractCount: number;
}

const DEFAULT_OPTIONS: PaletteOptions = {
  base: '#6366f1',
  scheme: 'analogous',
  count: 5,
  name: 'brand',
  exportFormat: 'css',
  exportAsScale: false,
  extractCount: 6,
};

const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'avif', 'gif', 'bmp'];

function Swatches({ colors, onCopy }: { colors: Rgb[]; onCopy: (value: string) => void }) {
  const t = useT();
  return (
    <div className="flex overflow-hidden rounded-md border">
      {colors.map((color, i) => (
        <button
          key={i}
          type="button"
          onClick={() => onCopy(formatHex(color))}
          title={t.tools.utilities.palette.swatchTitle(formatHex(color))}
          className="h-24 flex-1 text-[11px] font-medium transition-transform hover:scale-y-105"
          style={{ backgroundColor: formatRgb(color), color: formatRgb(readableTextOn(color)) }}
        >
          {formatHex(color)}
        </button>
      ))}
    </div>
  );
}

export default function PaletteGeneratorPanel({ ctx }: UtilityPanelProps) {
  const t = useT();
  const m = t.tools.utilities.palette;
  const schemeOptions = SCHEMES.map((value: Scheme) => ({ value, label: m.schemes[value] }));
  const exportOptions = EXPORT_FORMATS.map((value: ExportFormat) => ({ value, label: m.exports[value] }));
  const imageFilter = [{ name: t.tools.utilities.image.filterName, extensions: IMAGE_EXTENSIONS }];
  const { options, update, reset } = usePanelOptions<PaletteOptions>(ctx, DEFAULT_OPTIONS);
  const [extracted, setExtracted] = useState<Rgb[]>([]);
  const [extracting, setExtracting] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [source, setSource] = useState<string | null>(null);

  const base = useMemo(() => parseColor(options.base), [options.base]);

  const generated = useMemo(
    () => (base ? buildPalette(base, options.scheme, options.count) : []),
    [base, options.scheme, options.count],
  );

  const extract = useCallback(
    async (paths: string[]) => {
      const path = paths[0];
      if (!path) return;

      setExtracting(true);
      setExtractError(null);
      setSource(path);

      try {
        const bytes = await ctx.files.read(path);
        // `bytes.buffer` may be a shared or oversized buffer; slice to the view.
        const blob = new Blob([bytes.slice().buffer]);
        const pixels = await pixelsFromImage(blob);
        if (pixels.length === 0) throw new Error(m.noOpaquePixels);
        setExtracted(extractPalette(pixels, options.extractCount));
      } catch (e) {
        setExtracted([]);
        setExtractError(e instanceof Error ? e.message : String(e));
      } finally {
        setExtracting(false);
      }
    },
    [ctx.files, options.extractCount, m.noOpaquePixels],
  );

  const exported = useMemo(() => {
    if (options.exportAsScale && base) return exportScale(base, options.name, options.exportFormat);
    return exportPalette(generated, options.exportFormat, options.name);
  }, [options.exportAsScale, options.exportFormat, options.name, base, generated]);

  const exportedExtracted = useMemo(
    () => exportPalette(extracted, options.exportFormat, options.name),
    [extracted, options.exportFormat, options.name],
  );

  return (
    <Tabs defaultValue="generate">
      <TabsList className="mb-4">
        <TabsTrigger value="generate">{m.fromColor}</TabsTrigger>
        <TabsTrigger value="image">{m.fromImage}</TabsTrigger>
      </TabsList>

      <TabsContent value="generate">
        <PanelLayout
          options={
            <>
              <Row label={m.baseColor}>
                <Input
                  value={options.base}
                  onChange={(e) => update({ base: e.target.value })}
                  placeholder="#6366f1"
                  className={cn('font-mono', !base && 'border-destructive')}
                />
              </Row>

              <SelectField
                label={m.scheme}
                value={options.scheme}
                onChange={(scheme) => update({ scheme })}
                options={schemeOptions}
              />

              <NumberField
                label={m.howMany}
                min={2}
                max={16}
                value={options.count}
                onChange={(count) => update({ count })}
              />

              <Row label={m.name} hint={m.nameHint}>
                <Input value={options.name} onChange={(e) => update({ name: e.target.value })} />
              </Row>

              <SelectField
                label={m.exportAs}
                value={options.exportFormat}
                onChange={(exportFormat) => update({ exportFormat })}
                options={exportOptions}
              />

              <Toggle
                label={m.exportScale}
                checked={options.exportAsScale}
                onChange={(exportAsScale) => update({ exportAsScale })}
              />

              <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={reset}>
                <RotateCcw className="size-3.5" />
                {t.tools.utilities.resetDefaults}
              </Button>
            </>
          }
          output={
            !base ? (
              <p className="text-sm text-muted-foreground">{m.invalidBase}</p>
            ) : (
              <>
                <Swatches colors={generated} onCopy={ctx.copy} />
                <Row label={m.exports[options.exportFormat]}>
                  <div className="relative">
                    <pre className="max-h-72 overflow-auto rounded-md border p-3 pr-12 font-mono text-xs">
                      {exported}
                    </pre>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="absolute right-1 top-1"
                      onClick={() => ctx.copy(exported)}
                    >
                      <Copy className="size-4" />
                    </Button>
                  </div>
                </Row>
              </>
            )
          }
        />
      </TabsContent>

      <TabsContent value="image">
        <PanelLayout
          options={
            <>
              <FileDropZone
                files={ctx.files}
                onFiles={extract}
                pickOptions={{ title: m.pickImage, filters: imageFilter }}
                label={m.dropImage}
              />

              {source && (
                <p className="truncate font-mono text-xs text-muted-foreground" title={source}>
                  {source}
                </p>
              )}

              <NumberField
                label={m.howMany}
                min={2}
                max={16}
                value={options.extractCount}
                onChange={(extractCount) => update({ extractCount })}
                hint={m.redropHint}
              />

              <SelectField
                label={m.exportAs}
                value={options.exportFormat}
                onChange={(exportFormat) => update({ exportFormat })}
                options={exportOptions}
              />

              <Row label={m.name}>
                <Input value={options.name} onChange={(e) => update({ name: e.target.value })} />
              </Row>
            </>
          }
          output={
            extracting ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" />
                {m.extracting}
              </div>
            ) : extractError ? (
              <p className="text-sm text-destructive">{extractError}</p>
            ) : extracted.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {m.extractHint}
              </p>
            ) : (
              <>
                <Swatches colors={extracted} onCopy={ctx.copy} />
                <Row label={m.exports[options.exportFormat]}>
                  <div className="relative">
                    <pre className="max-h-72 overflow-auto rounded-md border p-3 pr-12 font-mono text-xs">
                      {exportedExtracted}
                    </pre>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="absolute right-1 top-1"
                      onClick={() => ctx.copy(exportedExtracted)}
                    >
                      <Copy className="size-4" />
                    </Button>
                  </div>
                </Row>
              </>
            )
          }
        />
      </TabsContent>
    </Tabs>
  );
}
