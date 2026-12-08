import { useCallback, useState } from 'react';
import { Loader2, Play, RotateCcw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useT } from '@/i18n';

import { FileDropZone, OutputFields, SelectedFiles } from '../../FileFields';
import { ToolStatusNotice } from '../../ToolStatusNotice';
import { NumberField, PanelLayout, Row, SelectField, Toggle } from '../../fields';
import { useExternalTool } from '../../lib/external';
import { formatBytes } from '../../lib/image';
import { usePanelOptions } from '../../options';
import { useOutputTarget } from '../../output';
import type { UtilityPanelProps } from '../../types';

/**
 * Two very different jobs live behind "compress a PDF":
 *
 * - qpdf rewrites the file's *structure* — object streams, flate levels,
 *   duplicate objects. Strictly lossless: forms, annotations and tagging come
 *   out intact. It wins on PDFs bloated by their generator, and does nothing
 *   for a scan.
 * - Ghostscript re-interprets the document and downsamples its *images*. It is
 *   the only one that helps on scans and slide exports, and the cost is real:
 *   form fields and tagging can be flattened, fonts re-subset.
 *
 * Picking the wrong one either does nothing or quietly damages the document,
 * and you cannot tell which from the outside — hence Auto as the default, with
 * both still selectable when you already know.
 */
type Mode = 'auto' | 'lossless' | 'downsample';

type Preset = 'screen' | 'ebook' | 'printer' | 'prepress' | 'custom';

interface PdfOptions {
  mode: Mode;
  autoThreshold: number;
  preset: Preset;
  imageDpi: number;
  downsample: boolean;
  grayscale: boolean;
  compatibility: string;
  linearize: boolean;
  keepLarger: boolean;
}

const DEFAULT_OPTIONS: PdfOptions = {
  mode: 'auto',
  autoThreshold: 10,
  preset: 'ebook',
  imageDpi: 150,
  downsample: true,
  grayscale: false,
  compatibility: '1.5',
  linearize: false,
  keepLarger: false,
};

const MODES: Mode[] = ['auto', 'lossless', 'downsample'];

const PRESETS: Preset[] = ['screen', 'ebook', 'printer', 'prepress', 'custom'];

const COMPATIBILITY = ['1.3', '1.4', '1.5', '1.7'] as const;

const PDF_FILTERS = [{ name: 'PDF', extensions: ['pdf'] }];

interface Attempt {
  backend: 'qpdf' | 'ghostscript';
  path: string;
  size: number;
}

export default function PdfCompressPanel({ ctx }: UtilityPanelProps) {
  const t = useT();
  const u = t.tools.utilities;
  const m = u.pdfCompress;
  const modeOptions = MODES.map((value) => ({ value, label: m.modes[value] }));
  const presetOptions = PRESETS.map((value) => ({ value, label: m.presets[value] }));
  const compatibilityOptions = COMPATIBILITY.map((value) => ({ value: value as string, label: m.compatibility[value] }));
  const { options, update, reset } = usePanelOptions<PdfOptions>(ctx, DEFAULT_OPTIONS);

  const qpdf = useExternalTool(ctx, 'qpdf', ['--version']);
  // Ghostscript's console binary is named differently on Windows.
  const ghostscript = useExternalTool(ctx, ['gs', 'gswin64c', 'gswin32c'], ['--version']);

  const [input, setInput] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    path: string;
    before: number;
    after: number;
    backend: string;
  } | null>(null);

  const target = useOutputTarget(ctx.files, input, { suffix: '-min', ext: 'pdf' });

  const needsQpdf = options.mode !== 'downsample';
  const needsGhostscript = options.mode !== 'lossless';
  const ready =
    (!needsQpdf || qpdf.status === 'ready') && (!needsGhostscript || ghostscript.status === 'ready');

  const qpdfArgs = useCallback(
    (source: string, output: string) => [
      '--object-streams=generate',
      '--compress-streams=y',
      '--recompress-flate',
      '--compression-level=9',
      ...(options.linearize ? ['--linearize'] : []),
      source,
      output,
    ],
    [options.linearize],
  );

  const ghostscriptArgs = useCallback(
    (source: string, output: string) => {
      const args = [
        '-sDEVICE=pdfwrite',
        `-dCompatibilityLevel=${options.compatibility}`,
        '-dNOPAUSE',
        '-dQUIET',
        '-dBATCH',
        '-dSAFER',
      ];

      if (options.preset === 'custom') {
        args.push(
          '-dPDFSETTINGS=/default',
          `-dDownsampleColorImages=${options.downsample}`,
          `-dDownsampleGrayImages=${options.downsample}`,
          `-dDownsampleMonoImages=${options.downsample}`,
          `-dColorImageResolution=${options.imageDpi}`,
          `-dGrayImageResolution=${options.imageDpi}`,
          `-dMonoImageResolution=${options.imageDpi * 2}`,
        );
      } else {
        args.push(`-dPDFSETTINGS=/${options.preset}`);
      }

      if (options.grayscale) {
        args.push('-sColorConversionStrategy=Gray', '-dProcessColorModel=/DeviceGray');
      }

      return [...args, `-sOutputFile=${output}`, source];
    },
    [options.compatibility, options.preset, options.downsample, options.imageDpi, options.grayscale],
  );

  const run = useCallback(async () => {
    if (!input || !target.ready) return;

    setRunning(true);
    setError(null);
    setResult(null);
    setStatus(null);

    try {
      const output = await target.resolve();
      const before = (await ctx.files.read(input)).byteLength;
      const attempts: Attempt[] = [];

      const runQpdf = async (destination: string) => {
        setStatus(m.rewriting);
        const run = await ctx.run('qpdf', qpdfArgs(input, destination));
        // qpdf exits 3 on warnings but still writes a valid file.
        if (run.code !== 0 && run.code !== 3) {
          throw new Error(run.stderr.trim() || u.externalTool.exitCode('qpdf', run.code));
        }
        attempts.push({
          backend: 'qpdf',
          path: destination,
          size: (await ctx.files.read(destination)).byteLength,
        });
      };

      const runGhostscript = async (destination: string) => {
        if (!ghostscript.program) throw new Error(u.externalTool.notFound('Ghostscript'));
        setStatus(m.downsampling);
        const run = await ctx.run(ghostscript.program, ghostscriptArgs(input, destination));
        if (run.code !== 0) {
          throw new Error(run.stderr.trim() || u.externalTool.exitCode('Ghostscript', run.code));
        }
        attempts.push({
          backend: 'ghostscript',
          path: destination,
          size: (await ctx.files.read(destination)).byteLength,
        });
      };

      if (options.mode === 'lossless') {
        await runQpdf(output);
      } else if (options.mode === 'downsample') {
        await runGhostscript(output);
      } else {
        // Auto: try the safe pass first, and only reach for the lossy one when
        // the safe pass didn't get far enough.
        await runQpdf(output);
        const gain = 1 - attempts[0].size / before;

        if (gain * 100 < options.autoThreshold) {
          const scratch = await ctx.files.join(
            await ctx.files.tempDir(),
            `cortx-pdf-${before}-${attempts[0].size}.pdf`,
          );
          await runGhostscript(scratch);

          // Keep whichever actually came out smaller.
          if (attempts[1].size < attempts[0].size) {
            await ctx.files.write(output, await ctx.files.read(scratch));
          }
        }
      }

      const best = attempts.reduce((a, b) => (b.size < a.size ? b : a));
      const after = (await ctx.files.read(output)).byteLength;

      setResult({ path: output, before, after, backend: best.backend });
      setStatus(
        attempts.length > 1
          ? m.both(formatBytes(attempts[0].size), formatBytes(attempts[1].size), best.backend)
          : null,
      );

      // Both backends will happily rewrite an already-optimised PDF into a
      // bigger one; saying so beats silently "compressing" it upwards.
      if (!options.keepLarger && after >= before) {
        setError(m.notSmaller(formatBytes(after), formatBytes(before)));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRunning(false);
    }
  }, [ctx, input, target, options, qpdfArgs, ghostscriptArgs, ghostscript.program, m, u]);

  return (
    <PanelLayout
      options={
        <>
          <FileDropZone
            files={ctx.files}
            onFiles={(paths) => setInput(paths[0] ?? null)}
            pickOptions={{ title: m.pickPdf, filters: PDF_FILTERS }}
            label={m.dropPdf}
          />
          <SelectedFiles paths={input ? [input] : []} />

          <SelectField
            label={m.mode}
            value={options.mode}
            onChange={(mode) => update({ mode })}
            options={modeOptions}
          />

          {needsQpdf && (
            <ToolStatusNotice
              tool={qpdf}
              name="qpdf"
              installHint={m.qpdfHint}
            />
          )}
          {needsGhostscript && (
            <ToolStatusNotice
              tool={ghostscript}
              name="Ghostscript"
              installHint={m.ghostscriptHint}
            />
          )}

          {options.mode === 'auto' && (
            <NumberField
              label={m.fallBack}
              hint={m.fallBackHint}
              min={0}
              max={90}
              suffix="%"
              value={options.autoThreshold}
              onChange={(autoThreshold) => update({ autoThreshold })}
            />
          )}

          {needsGhostscript && (
            <>
              <SelectField
                label={m.preset}
                value={options.preset}
                onChange={(preset) => update({ preset })}
                options={presetOptions}
              />

              {options.preset === 'custom' && (
                <>
                  <NumberField
                    label={m.imageResolution}
                    min={36}
                    max={600}
                    suffix="dpi"
                    value={options.imageDpi}
                    onChange={(imageDpi) => update({ imageDpi })}
                  />
                  <Toggle
                    label={m.downsample}
                    checked={options.downsample}
                    onChange={(downsample) => update({ downsample })}
                  />
                </>
              )}

              <Toggle
                label={m.grayscale}
                checked={options.grayscale}
                onChange={(grayscale) => update({ grayscale })}
              />

              <SelectField
                label={m.pdfCompatibility}
                value={options.compatibility}
                onChange={(compatibility) => update({ compatibility })}
                options={compatibilityOptions}
              />
            </>
          )}

          {needsQpdf && (
            <Toggle
              label={m.linearize}
              checked={options.linearize}
              onChange={(linearize) => update({ linearize })}
            />
          )}

          <Toggle
            label={m.keepLarger}
            checked={options.keepLarger}
            onChange={(keepLarger) => update({ keepLarger })}
          />

          {input && <OutputFields files={ctx.files} target={target} />}

          <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={reset}>
            <RotateCcw className="size-3.5" />
            {u.resetDefaults}
          </Button>
        </>
      }
      output={
        <>
          <Button onClick={run} disabled={running || !input || !target.ready || !ready}>
            {running ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />}
            {m.compress}
          </Button>

          {!input && (
            <p className="text-sm text-muted-foreground">
              {m.emptyHint}
            </p>
          )}

          {input && (
            <Row label={m.commands}>
              <pre className="max-h-32 overflow-auto rounded-md border p-3 font-mono text-[11px]">
                {needsQpdf && `qpdf ${qpdfArgs('<input>', '<output>').join(' ')}\n`}
                {needsGhostscript &&
                  `${ghostscript.program ?? 'gs'} ${ghostscriptArgs('<input>', '<output>').join(' ')}`}
              </pre>
            </Row>
          )}

          {status && <p className="text-xs text-muted-foreground">{status}</p>}

          {result && (
            <div className="space-y-1 rounded-md border p-3 text-xs">
              <code className="block truncate font-mono">{result.path}</code>
              <p className="text-muted-foreground">
                {formatBytes(result.before)} → {formatBytes(result.after)} (
                {result.after <= result.before ? '−' : '+'}
                {Math.abs(Math.round((1 - result.after / result.before) * 100))}%) · {result.backend}
              </p>
              <Button size="sm" variant="outline" onClick={() => ctx.files.reveal(result.path)}>
                {u.showInFolder}
              </Button>
            </div>
          )}

          {error && (
            <pre className="whitespace-pre-wrap rounded-md border border-destructive/40 bg-destructive/10 p-3 font-mono text-xs text-destructive">
              {error}
            </pre>
          )}
        </>
      }
    />
  );
}
