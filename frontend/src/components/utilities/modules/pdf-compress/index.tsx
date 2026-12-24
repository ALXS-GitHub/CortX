import { useCallback } from 'react';
import { AlertCircle, CheckCircle2, ChevronRight, FolderOpen, Loader2, Play, RotateCcw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Progress } from '@/components/ui/progress';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';

import { JobInputs } from '../../FileFields';
import { NumberField, PanelLayout, Row, Toggle } from '../../fields';
import { useFileJob } from '../../job';
import { formatBytes } from '../../lib/image';
import { usePanelOptions } from '../../options';
import type { UtilityPanelProps } from '../../types';

/**
 * Native PDF compression: the Rust command `pdf_compress` does everything
 * (nothing for the user to install). It always rewrites the file's structure
 * losslessly, and with Balanced or Strong it also brings down images that are
 * sharper than needed where they are drawn. It never writes a bigger file:
 * when nothing can be gained, the copy is the original, byte for byte.
 */
type Preset = 'lossless' | 'balanced' | 'strong';

const PRESETS: Preset[] = ['lossless', 'balanced', 'strong'];

/** What each preset means on the Rust side (`pdf_compress.rs`). */
const PRESET_DEFAULTS: Record<Exclude<Preset, 'lossless'>, { dpi: number; quality: number }> = {
  balanced: { dpi: 150, quality: 75 },
  strong: { dpi: 100, quality: 60 },
};

interface PdfOptions {
  preset: Preset;
  /** `null`: the preset's own value. */
  maxDpi: number | null;
  jpegQuality: number | null;
  grayscale: boolean;
  stripMetadata: boolean;
  advancedOpen: boolean;
}

const DEFAULT_OPTIONS: PdfOptions = {
  preset: 'balanced',
  maxDpi: null,
  jpegQuality: null,
  grayscale: false,
  stripMetadata: false,
  advancedOpen: false,
};

const PDF_FILTERS = [{ name: 'PDF', extensions: ['pdf'] }];

interface CompressReport {
  sizeBefore: number;
  sizeAfter: number;
  imagesRecompressed: number;
  pagesCount: number;
  keptOriginal: boolean;
}

function fileName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

export default function PdfCompressPanel({ ctx }: UtilityPanelProps) {
  const t = useT();
  const u = t.tools.utilities;
  const m = u.pdfCompress;
  const { options, update, reset } = usePanelOptions<PdfOptions>(ctx, DEFAULT_OPTIONS);
  const job = useFileJob(ctx, { suffix: '-compressed', ext: 'pdf' });

  const lossy = options.preset === 'lossless' ? null : PRESET_DEFAULTS[options.preset];
  const maxDpi = options.maxDpi ?? lossy?.dpi ?? PRESET_DEFAULTS.balanced.dpi;
  const jpegQuality = options.jpegQuality ?? lossy?.quality ?? PRESET_DEFAULTS.balanced.quality;

  const compress = useCallback(async () => {
    await job.runPaths(async (input, output) => {
      let report: CompressReport;
      try {
        report = await ctx.invoke<CompressReport>('pdf_compress', {
          input,
          output,
          preset: options.preset,
          maxDpi: lossy ? maxDpi : null,
          jpegQuality: lossy ? jpegQuality : null,
          grayscale: lossy ? options.grayscale : false,
          stripMetadata: options.stripMetadata,
        });
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        if (message.startsWith('encrypted:')) throw new Error(m.encrypted);
        if (message.startsWith('not a readable PDF')) throw new Error(m.unreadable);
        throw new Error(message);
      }

      const notes: string[] = [];
      if (report.keptOriginal) notes.push(m.nothingGained);
      else if (report.imagesRecompressed > 0) notes.push(m.images(report.imagesRecompressed));

      return { sizeBefore: report.sizeBefore, sizeAfter: report.sizeAfter, note: notes.join(' ') || undefined };
    });
  }, [job, ctx, options.preset, options.grayscale, options.stripMetadata, lossy, maxDpi, jpegQuality, m]);

  const failed = job.results.filter((r) => r.error).length;

  return (
    <PanelLayout
      options={
        <>
          <Row label={m.level}>
            <div role="radiogroup" aria-label={m.level} className="space-y-2">
              {PRESETS.map((preset) => {
                const texts = m.presets[preset];
                const selected = options.preset === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    // A new level starts from its own settings: the advanced
                    // fields fine-tune a level, they do not survive a switch.
                    onClick={() => update({ preset, maxDpi: null, jpegQuality: null })}
                    className={cn(
                      'flex w-full items-start gap-2.5 rounded-lg border px-3 py-2.5 text-left outline-none transition-colors',
                      'focus-visible:ring-2 focus-visible:ring-ring/60',
                      selected ? 'border-primary bg-accent' : 'border-border hover:bg-accent/60',
                    )}
                  >
                    <span
                      className={cn(
                        'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border',
                        selected ? 'border-primary' : 'border-border-strong',
                      )}
                    >
                      {selected && <span className="size-2 rounded-full bg-primary" />}
                    </span>
                    <span className="min-w-0 space-y-0.5">
                      <span className="block text-sm font-medium">
                        {texts.title} <span className="font-normal text-muted-foreground">({texts.tag})</span>
                      </span>
                      <span className="block text-xs text-muted-foreground">{texts.description}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </Row>

          <Collapsible open={options.advancedOpen} onOpenChange={(advancedOpen) => update({ advancedOpen })}>
            <CollapsibleTrigger asChild>
              <Button variant="ghost" size="sm" className="-ml-2 text-muted-foreground">
                <ChevronRight className={cn('size-3.5 transition-transform', options.advancedOpen && 'rotate-90')} />
                {m.advanced}
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="space-y-4 pt-2">
              {lossy ? (
                <>
                  <NumberField
                    label={m.maxDpi}
                    hint={m.maxDpiHint}
                    min={36}
                    max={1200}
                    suffix="dpi"
                    value={maxDpi}
                    onChange={(value) => update({ maxDpi: value })}
                  />
                  <NumberField
                    label={m.jpegQuality}
                    min={10}
                    max={100}
                    suffix="%"
                    value={jpegQuality}
                    onChange={(value) => update({ jpegQuality: value })}
                  />
                  <Toggle
                    label={m.grayscale}
                    checked={options.grayscale}
                    onChange={(grayscale) => update({ grayscale })}
                  />
                </>
              ) : (
                <p className="text-xs text-muted-foreground">{m.imageSettingsHint}</p>
              )}
              <Toggle
                label={m.stripMetadata}
                checked={options.stripMetadata}
                onChange={(stripMetadata) => update({ stripMetadata })}
              />
              <Button variant="ghost" size="sm" className="-ml-2 text-muted-foreground" onClick={reset}>
                <RotateCcw className="size-3.5" />
                {u.resetDefaults}
              </Button>
            </CollapsibleContent>
          </Collapsible>
        </>
      }
      output={
        <>
          <JobInputs
            files={ctx.files}
            job={job}
            pickOptions={{ title: m.pickPdf, filters: PDF_FILTERS }}
            dropLabel={m.dropPdf}
          />

          <Button size="lg" className="min-w-48" onClick={compress} disabled={job.running || job.inputs.length === 0}>
            {job.running ? <Loader2 className="animate-spin" /> : <Play />}
            {job.inputs.length > 1 ? m.compressMany(job.inputs.length) : m.compress}
          </Button>

          {job.running && job.progress.total > 1 && (
            <Progress value={(job.progress.done / job.progress.total) * 100} />
          )}

          {job.inputs.length === 0 && job.results.length === 0 && (
            <p className="text-sm text-muted-foreground">{m.emptyHint}</p>
          )}

          {job.results.length > 0 && (
            <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
              {job.results.map((result, i) => {
                const before = result.sizeBefore ?? 0;
                const after = result.sizeAfter ?? 0;
                const percent = before > 0 ? Math.round((1 - after / before) * 100) : 0;
                return (
                  <div key={`${result.input}-${i}`} className="flex items-start gap-2.5 px-3 py-2.5">
                    {result.error ? (
                      <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
                    ) : (
                      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-st-done" />
                    )}
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="truncate text-sm font-medium" title={result.output ?? result.input}>
                        {fileName(result.output ?? result.input)}
                      </p>
                      {result.error ? (
                        <p className="text-xs text-destructive">{result.error}</p>
                      ) : (
                        <>
                          <p className="text-xs tabular-nums text-muted-foreground">
                            {formatBytes(before)} → {formatBytes(after)}
                            {percent > 0 && (
                              <span className="ml-1.5 font-medium text-foreground">{m.saved(percent)}</span>
                            )}
                          </p>
                          {result.note && <p className="text-xs text-muted-foreground">{result.note}</p>}
                        </>
                      )}
                    </div>
                    {result.output && (
                      <Button size="sm" variant="outline" onClick={() => ctx.files.reveal(result.output!)}>
                        <FolderOpen />
                        {u.showInFolder}
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {failed > 0 && !job.running && <p className="text-xs text-destructive">{u.files.failed(failed)}</p>}
        </>
      }
    />
  );
}
