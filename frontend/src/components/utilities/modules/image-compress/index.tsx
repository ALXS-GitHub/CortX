import { useCallback } from 'react';
import { RotateCcw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useT } from '@/i18n';

import { JobInputs, JobResults } from '../../FileFields';
import { NumberField, PanelLayout, Row, SelectField, TextField, Toggle, Advanced } from '../../fields';
import { useFileJob } from '../../job';
import {
  blobToBytes,
  encodeToTargetSize,
  imageFilters,
  imageFormatOptions,
  loadBitmap,
  renderBitmap,
  resolveSize,
  type ImageFormat,
} from '../../lib/image';
import { usePanelOptions } from '../../options';
import type { UtilityPanelProps } from '../../types';

type CompressMode = 'quality' | 'target-size';

interface CompressOptions {
  mode: CompressMode;
  format: ImageFormat;
  quality: number;
  targetKb: number;
  maxWidth: number;
  background: string;
  keepLarger: boolean;
}

const DEFAULT_OPTIONS: CompressOptions = {
  mode: 'quality',
  format: 'webp',
  quality: 80,
  targetKb: 300,
  maxWidth: 0,
  background: '#ffffff',
  keepLarger: false,
};

const MODES: CompressMode[] = ['quality', 'target-size'];

export default function ImageCompressPanel({ ctx }: UtilityPanelProps) {
  const t = useT();
  const m = t.tools.utilities.imageCompress;
  const modeOptions = MODES.map((value) => ({ value, label: m.modes[value] }));
  const { options, update, reset } = usePanelOptions<CompressOptions>(ctx, DEFAULT_OPTIONS);
  const ext = options.format === 'jpeg' ? 'jpg' : options.format;
  const job = useFileJob(ctx, { suffix: '-min', ext });

  const process = useCallback(async () => {
    await job.run(async (bytes) => {
      const bitmap = await loadBitmap(bytes);

      const size =
        options.maxWidth > 0 && bitmap.width > options.maxWidth
          ? resolveSize(bitmap, { width: options.maxWidth }, true)
          : { width: bitmap.width, height: bitmap.height };

      const base = {
        ...size,
        fit: 'stretch' as const,
        background: options.format === 'jpeg' ? options.background || '#ffffff' : undefined,
        format: options.format,
      };

      const blob =
        options.mode === 'target-size'
          ? (await encodeToTargetSize(bitmap, base, options.targetKb * 1024)).blob
          : await renderBitmap(bitmap, { ...base, quality: options.quality / 100 });

      bitmap.close();

      // Re-encoding a well-compressed source can make it bigger; unless asked,
      // keep the original rather than pretending that is an optimisation.
      if (!options.keepLarger && blob.size >= bytes.byteLength) {
        throw new Error(m.grew(blob.size, bytes.byteLength));
      }

      return { data: await blobToBytes(blob), ext };
    });
  }, [job, options, ext, m]);

  return (
    <PanelLayout
      options={
        <>

          <SelectField
            label={m.mode}
            value={options.mode}
            onChange={(mode) => update({ mode })}
            options={modeOptions}
          />

          {options.mode === 'quality' ? (
            <NumberField
              label={m.quality}
              min={1}
              max={100}
              suffix="%"
              value={options.quality}
              onChange={(quality) => update({ quality })}
            />
          ) : (
            <NumberField
              label={m.targetSize}
              hint={m.targetSizeHint}
              min={5}
              max={20000}
              suffix="kB"
              value={options.targetKb}
              onChange={(targetKb) => update({ targetKb })}
            />
          )}

          <SelectField
            label={m.outputFormat}
            value={options.format}
            onChange={(format) => update({ format })}
            options={imageFormatOptions(t)}
          />

          <Advanced active={options.maxWidth > 0 || options.keepLarger}>
            <NumberField
              label={m.maxWidth}
              hint={m.neverDownscale}
              min={0}
              max={20000}
              suffix="px"
              value={options.maxWidth}
              onChange={(maxWidth) => update({ maxWidth })}
            />

            {options.format === 'jpeg' && (
              <TextField
                label={m.background}
                hint={m.noTransparency}
                mono
                value={options.background}
                onChange={(background) => update({ background })}
              />
            )}

            <Toggle
              label={m.keepLarger}
              checked={options.keepLarger}
              onChange={(keepLarger) => update({ keepLarger })}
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
          <JobResults job={job} onRun={process} actionLabel={m.compress}>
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
