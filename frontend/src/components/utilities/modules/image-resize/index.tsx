import { useCallback } from 'react';
import { RotateCcw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useT } from '@/i18n';

import { JobInputs, JobResults } from '../../FileFields';
import { NumberField, PanelLayout, Row, SelectField, TextField, Toggle, Advanced } from '../../fields';
import { useFileJob } from '../../job';
import {
  blobToBytes,
  fitOptions,
  imageFilters,
  imageFormatOptions,
  loadBitmap,
  renderBitmap,
  resolveSize,
  type FitMode,
  type ImageFormat,
} from '../../lib/image';
import { usePanelOptions } from '../../options';
import type { UtilityPanelProps } from '../../types';

type SizeMode = 'dimensions' | 'percent' | 'keep';

interface ResizeOptions {
  sizeMode: SizeMode;
  width: number;
  height: number;
  percent: number;
  keepRatio: boolean;
  fit: FitMode;
  format: ImageFormat;
  quality: number;
  background: string;
  smoothing: boolean;
}

const DEFAULT_OPTIONS: ResizeOptions = {
  sizeMode: 'dimensions',
  width: 1920,
  height: 0,
  percent: 50,
  keepRatio: true,
  fit: 'contain',
  format: 'png',
  quality: 90,
  background: '#00000000',
  smoothing: true,
};

const SIZE_MODES: SizeMode[] = ['dimensions', 'percent', 'keep'];

export default function ImageResizePanel({ ctx }: UtilityPanelProps) {
  const t = useT();
  const m = t.tools.utilities.imageResize;
  const sizeModeOptions = SIZE_MODES.map((value) => ({ value, label: m.sizeModes[value] }));
  const { options, update, reset } = usePanelOptions<ResizeOptions>(ctx, DEFAULT_OPTIONS);
  const job = useFileJob(ctx, { suffix: '-resized', ext: options.format === 'jpeg' ? 'jpg' : options.format });

  const process = useCallback(async () => {
    await job.run(async (bytes) => {
      const bitmap = await loadBitmap(bytes);

      const size =
        options.sizeMode === 'keep'
          ? { width: bitmap.width, height: bitmap.height }
          : resolveSize(
              bitmap,
              options.sizeMode === 'percent'
                ? { percent: options.percent }
                : { width: options.width || undefined, height: options.height || undefined },
              options.keepRatio,
            );

      const blob = await renderBitmap(bitmap, {
        ...size,
        // Only "cover" needs cropping logic; the rest already matches the box.
        fit: options.keepRatio ? options.fit : 'stretch',
        // JPEG has no alpha: without a backdrop, transparency turns black.
        background: options.format === 'jpeg' ? options.background || '#ffffff' : options.background,
        format: options.format,
        quality: options.quality / 100,
        smoothing: options.smoothing,
      });
      bitmap.close();

      return { data: await blobToBytes(blob), ext: options.format === 'jpeg' ? 'jpg' : options.format };
    });
  }, [job, options]);

  return (
    <PanelLayout
      options={
        <>

          <SelectField
            label={m.size}
            value={options.sizeMode}
            onChange={(sizeMode) => update({ sizeMode })}
            options={sizeModeOptions}
          />

          {options.sizeMode === 'dimensions' && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <NumberField
                  label={m.width}
                  hint={m.derive}
                  min={0}
                  max={20000}
                  suffix="px"
                  value={options.width}
                  onChange={(width) => update({ width })}
                />
                <NumberField
                  label={m.height}
                  hint={m.derive}
                  min={0}
                  max={20000}
                  suffix="px"
                  value={options.height}
                  onChange={(height) => update({ height })}
                />
              </div>
              <Toggle
                label={m.keepRatio}
                checked={options.keepRatio}
                onChange={(keepRatio) => update({ keepRatio })}
              />
              {options.keepRatio && options.width > 0 && options.height > 0 && (
                <SelectField
                  label={m.fit}
                  value={options.fit}
                  onChange={(fit) => update({ fit })}
                  options={fitOptions(t)}
                />
              )}
            </>
          )}

          {options.sizeMode === 'percent' && (
            <NumberField
              label={m.scale}
              min={1}
              max={800}
              suffix="%"
              value={options.percent}
              onChange={(percent) => update({ percent })}
            />
          )}

          <SelectField
            label={m.outputFormat}
            value={options.format}
            onChange={(format) => update({ format })}
            options={imageFormatOptions(t)}
          />

          {options.format !== 'png' && (
            <NumberField
              label={m.quality}
              min={1}
              max={100}
              suffix="%"
              value={options.quality}
              onChange={(quality) => update({ quality })}
            />
          )}

          <Advanced active={options.background !== DEFAULT_OPTIONS.background || !options.smoothing}>
            <TextField
              label={m.background}
              hint={m.backgroundHint}
              mono
              value={options.background}
              onChange={(background) => update({ background })}
            />

            <Toggle
              label={m.smoothing}
              checked={options.smoothing}
              onChange={(smoothing) => update({ smoothing })}
            />
          </Advanced>

          <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={reset}>
            <RotateCcw className="size-3.5" />
            {t.tools.utilities.resetDefaults}
          </Button>
        </>
      }
      output={
        <>
          <JobInputs
            files={ctx.files}
            job={job}
            pickOptions={{ title: m.pickImages, filters: imageFilters(t) }}
            dropLabel={m.dropImages}
          />
          <JobResults job={job} onRun={process} actionLabel={m.resize}>
            {job.inputs.length === 0 && (
              <Row>
                <p className="text-sm text-muted-foreground">
                  {m.emptyHint}
                </p>
              </Row>
            )}
          </JobResults>
        </>
      }
    />
  );
}
