import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Film, FolderOpen, Loader2, Play, Square, Timer } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Segmented } from '@/components/ui/Segmented';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';

import { FileDropZone, OutputFields } from '../../FileFields';
import { NumberField, Row, SelectField, Toggle } from '../../fields';
import { formatBytes } from '../../lib/image';
import { usePanelOptions } from '../../options';
import { useOutputTarget } from '../../output';
import type { UtilityPanelProps } from '../../types';
import {
  ACTIONS,
  AUDIO_BITRATES,
  AUDIO_FORMATS,
  buildPlan,
  COMPRESS_LEVELS,
  CONTAINERS,
  DEFAULT_OPTIONS,
  EMPTY_PROBE,
  GIF_QUALITIES,
  MAX_RESOLUTIONS,
  outputExtension,
  outputSuffix,
  readProbe,
  type Probe,
  type VideoOptions,
} from './args';
import { FfmpegSetup } from './FfmpegSetup';
import { formatTime, isTimeValid } from './time';
import { useFfmpeg } from './useFfmpeg';

const VIDEO_EXTENSIONS = ['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v', 'wmv', 'flv', 'mpg', 'mpeg', 'ts', '3gp', 'gif'];

/** `ffmpeg_run`'s answer. */
interface RunOutcome {
  code: number | null;
  stderr_tail: string;
  cancelled: boolean;
}

interface Result {
  output: string;
  size: number | null;
}

const MAX_LOG_LINES = 400;

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function fileName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

/** A start or end time: typed as `mm:ss` or seconds, or taken from the preview. */
function TimeField({
  label,
  hint,
  value,
  onChange,
  onPick,
  pickTitle,
}: {
  label: string;
  hint: string;
  value: string;
  onChange: (value: string) => void;
  onPick?: () => void;
  pickTitle: string;
}) {
  const invalid = !isTimeValid(value);
  return (
    <Row label={label} hint={hint}>
      <div className="flex gap-1.5">
        <Input
          value={value}
          placeholder="0:00"
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={invalid || undefined}
          className="font-mono"
        />
        {onPick && (
          <Button variant="outline" size="icon" onClick={onPick} title={pickTitle} aria-label={pickTitle}>
            <Timer />
          </Button>
        )}
      </div>
    </Row>
  );
}

export default function VideoConvertPanel({ ctx }: UtilityPanelProps) {
  const t = useT();
  const u = t.tools.utilities;
  const m = u.video;
  const { options, update } = usePanelOptions<VideoOptions>(ctx, DEFAULT_OPTIONS);
  const ffmpeg = useFfmpeg(ctx);
  const ready = ffmpeg.status?.available === true && !ffmpeg.installing;

  const [input, setInput] = useState<string | null>(null);
  const [inputExt, setInputExt] = useState('');
  // Keyed by the file they describe, so a new pick never shows the old one's.
  const [probed, setProbed] = useState<{ path: string; probe: Probe } | null>(null);
  const [preview, setPreview] = useState<{ path: string; url: string | null; duration: number | null } | null>(null);
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');

  const [running, setRunning] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [log, setLog] = useState<string[]>([]);
  const [command, setCommand] = useState<string[] | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cancelled, setCancelled] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const jobRef = useRef<string | null>(null);

  const chooseInput = useCallback((paths: string[]) => {
    const path = paths[0];
    if (!path) return;
    setInput(path);
    setStart('');
    setEnd('');
    setResult(null);
    setError(null);
    setCancelled(false);
    setLog([]);
    setCommand(null);
  }, []);

  // The preview: the asset protocol only serves files allowed on it.
  useEffect(() => {
    if (!input) return;
    let cancelled = false;
    ctx
      .invoke('ffmpeg_allow_preview', { path: input })
      .then(() => {
        if (!cancelled) setPreview({ path: input, url: ctx.files.url(input), duration: null });
      })
      .catch(() => {
        if (!cancelled) setPreview({ path: input, url: null, duration: null });
      });
    ctx.files
      .extname(input)
      .catch(() => '')
      .then((ext) => {
        if (!cancelled) setInputExt(ext.toLowerCase());
      });
    return () => {
      cancelled = true;
    };
  }, [ctx, input]);

  // Duration, size, dimensions: once ffmpeg is there.
  useEffect(() => {
    if (!input || !ready) return;
    let cancelled = false;
    ctx
      .invoke<unknown>('ffprobe_json', { path: input })
      .then((json) => {
        if (!cancelled) setProbed({ path: input, probe: readProbe(json) });
      })
      .catch(() => {
        if (!cancelled) setProbed({ path: input, probe: EMPTY_PROBE });
      });
    return () => {
      cancelled = true;
    };
  }, [ctx, input, ready]);

  // ffmpeg's lines and progress, for the job under way only.
  useEffect(() => {
    let disposed = false;
    const stops: (() => void)[] = [];
    const keep = (listening: Promise<() => void>) =>
      listening.then((stop) => {
        if (disposed) stop();
        else stops.push(stop);
      });
    keep(
      ctx.listen<{ jobId: string; seconds: number }>('ffmpeg-progress', (p) => {
        if (p.jobId === jobRef.current) setSeconds(p.seconds);
      }),
    );
    keep(
      ctx.listen<{ jobId: string; line: string }>('ffmpeg-log', (p) => {
        if (p.jobId !== jobRef.current) return;
        setLog((prev) => (prev.length >= MAX_LOG_LINES ? [...prev.slice(1 - MAX_LOG_LINES), p.line] : [...prev, p.line]));
      }),
    );
    return () => {
      disposed = true;
      for (const stop of stops) stop();
    };
  }, [ctx]);

  const currentPreview = preview && preview.path === input ? preview : null;
  const probe = useMemo<Probe>(() => {
    const base = probed && probed.path === input ? probed.probe : EMPTY_PROBE;
    // No duration from ffprobe: the preview's, when it could read the file.
    return { ...base, duration: base.duration ?? currentPreview?.duration ?? null };
  }, [probed, input, currentPreview]);

  const plan = useMemo(
    () => (input ? buildPlan(input, inputExt, options, probe, { start, end }) : null),
    [input, inputExt, options, probe, start, end],
  );

  const target = useOutputTarget(ctx.files, input, {
    suffix: outputSuffix(options),
    ext: outputExtension(options, inputExt),
  });

  const pickOptions = { title: m.pickVideo, filters: [{ name: m.videoFilter, extensions: VIDEO_EXTENSIONS }] };

  const pickAnother = async () => chooseInput(await ctx.files.pick(pickOptions));

  const pickFromVideo = currentPreview?.url
    ? (set: (value: string) => void) => () => {
        const video = videoRef.current;
        if (video) set(formatTime(video.currentTime));
      }
    : null;

  const run = async () => {
    if (!input || !plan?.ok || !ready || !target.ready) return;
    const id = `video-${Date.now().toString(36)}`;
    setRunning(true);
    setError(null);
    setResult(null);
    setCancelled(false);
    setLog([]);
    setSeconds(0);
    try {
      const output = await target.resolve();
      if (output === input) throw new Error(m.sameAsInput);
      const args = [...plan.args, output];
      setCommand(args);
      jobRef.current = id;
      const outcome = await ctx.invoke<RunOutcome>('ffmpeg_run', { args, jobId: id, output });
      if (outcome.cancelled) {
        setCancelled(true);
      } else if (outcome.code !== 0) {
        setError(outcome.stderr_tail || m.exitCode(outcome.code));
      } else {
        const size = await ctx
          .invoke<unknown>('ffprobe_json', { path: output })
          .then((json) => readProbe(json).size)
          .catch(() => null);
        setResult({ output, size });
      }
    } catch (e) {
      setError(messageOf(e));
    }
    jobRef.current = null;
    setRunning(false);
  };

  const stop = () => {
    if (jobRef.current) void ctx.invoke('ffmpeg_cancel', { jobId: jobRef.current });
  };

  const percent = plan?.ok && plan.seconds ? Math.min(100, (seconds / plan.seconds) * 100) : null;
  const action = options.action;

  return (
    <div className="space-y-4">
      <FfmpegSetup ffmpeg={ffmpeg} />

      {!input ? (
        <FileDropZone
          files={ctx.files}
          onFiles={chooseInput}
          pickOptions={pickOptions}
          label={m.dropVideo}
          className="py-16"
        />
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
          {/* The video */}
          <div className="min-w-0 space-y-2">
            {currentPreview?.url ? (
              <video
                key={currentPreview.url}
                ref={videoRef}
                src={currentPreview.url}
                controls
                preload="metadata"
                className="max-h-[60vh] w-full rounded-lg border border-border bg-black"
                onLoadedMetadata={(e) => {
                  const duration = e.currentTarget.duration;
                  if (Number.isFinite(duration)) setPreview((p) => (p && p.path === input ? { ...p, duration } : p));
                }}
                onError={() => setPreview((p) => (p && p.path === input ? { ...p, url: null } : p))}
              />
            ) : (
              currentPreview && (
                <div className="flex aspect-video max-h-[60vh] w-full items-center justify-center rounded-lg border border-dashed border-border-strong p-6 text-center text-xs text-muted-foreground">
                  {m.noPreview}
                </div>
              )
            )}
            <div className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2">
              <Film className="size-4 shrink-0 text-faint" />
              <div className="min-w-0 flex-1">
                <code className="block truncate font-mono text-xs" title={input}>
                  {fileName(input)}
                </code>
                <div className="flex flex-wrap gap-x-3 text-[11px] tabular-nums text-muted-foreground">
                  {probe.duration !== null && <span>{formatTime(probe.duration)}</span>}
                  {probe.width && probe.height && (
                    <span>
                      {probe.width}×{probe.height}
                    </span>
                  )}
                  {probe.size !== null && <span>{formatBytes(probe.size)}</span>}
                </div>
              </div>
              <Button size="sm" variant="outline" onClick={pickAnother} disabled={running}>
                {m.change}
              </Button>
            </div>
          </div>

          {/* What to do with it */}
          <Card size="sm" className="self-start">
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Segmented
                  value={action}
                  onChange={(next) => update({ action: next })}
                  options={ACTIONS.map((value) => ({ value, label: m.actions[value] }))}
                  size="sm"
                  className="flex w-full [&>button]:flex-1"
                />
                <p className="text-xs text-muted-foreground">{m.actionHints[action]}</p>
              </div>

              {(action === 'gif' || action === 'trim') && (
                <div className="grid grid-cols-2 gap-3">
                  <TimeField
                    label={m.start}
                    hint={m.timeHint}
                    value={start}
                    onChange={setStart}
                    onPick={pickFromVideo?.(setStart)}
                    pickTitle={m.setFromVideo}
                  />
                  {action === 'gif' ? (
                    <NumberField
                      label={m.length}
                      min={0.5}
                      max={60}
                      step={0.5}
                      suffix="s"
                      value={options.gifDuration}
                      onChange={(gifDuration) => update({ gifDuration })}
                    />
                  ) : (
                    <TimeField
                      label={m.end}
                      hint={m.endHint}
                      value={end}
                      onChange={setEnd}
                      onPick={pickFromVideo?.(setEnd)}
                      pickTitle={m.setFromVideo}
                    />
                  )}
                </div>
              )}

              {action === 'gif' && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <NumberField
                      label={m.width}
                      hint={m.widthHint}
                      min={64}
                      max={1920}
                      step={16}
                      suffix="px"
                      value={options.gifWidth}
                      onChange={(gifWidth) => update({ gifWidth })}
                    />
                    <NumberField
                      label={m.fps}
                      min={1}
                      max={50}
                      value={options.gifFps}
                      onChange={(gifFps) => update({ gifFps })}
                    />
                  </div>
                  <Row label={m.quality}>
                    <Segmented
                      value={options.gifQuality}
                      onChange={(gifQuality) => update({ gifQuality })}
                      options={GIF_QUALITIES.map((value) => ({ value, label: m.gifQualities[value] }))}
                      size="sm"
                      className="flex w-full [&>button]:flex-1"
                    />
                  </Row>
                  <Toggle label={m.loop} checked={options.gifLoop} onChange={(gifLoop) => update({ gifLoop })} />
                </>
              )}

              {action === 'trim' && (
                <div className="space-y-1">
                  <Toggle label={m.fastTrim} checked={options.trimFast} onChange={(trimFast) => update({ trimFast })} />
                  <p className="pl-6 text-xs text-muted-foreground">
                    {options.trimFast ? m.fastTrimHint : m.exactTrimHint}
                  </p>
                </div>
              )}

              {action === 'audio' && (
                <div className="grid grid-cols-2 gap-3">
                  <SelectField
                    label={m.audioFormat}
                    value={options.audioFormat}
                    onChange={(audioFormat) => update({ audioFormat })}
                    options={AUDIO_FORMATS.map((value) => ({ value, label: m.audioFormats[value] }))}
                  />
                  {options.audioFormat === 'wav' || options.audioFormat === 'flac' ? (
                    <Row label={m.bitrate}>
                      <p className="pt-2 text-xs text-muted-foreground">{m.losslessHint}</p>
                    </Row>
                  ) : (
                    <SelectField
                      label={m.bitrate}
                      value={String(options.audioBitrate)}
                      onChange={(value) => update({ audioBitrate: Number(value) })}
                      options={AUDIO_BITRATES.map((kbps) => ({ value: String(kbps), label: m.bitrates(kbps) }))}
                    />
                  )}
                </div>
              )}

              {action === 'compress' && (
                <>
                  <Row label={m.compression} hint={m.compressHints[options.compressLevel]}>
                    <Segmented
                      value={options.compressLevel}
                      onChange={(compressLevel) => update({ compressLevel })}
                      options={COMPRESS_LEVELS.map((value) => ({ value, label: m.compressLevels[value] }))}
                      size="sm"
                      className="flex w-full [&>button]:flex-1"
                    />
                  </Row>
                  <Row label={m.maxResolution}>
                    <Segmented
                      value={options.compressMax}
                      onChange={(compressMax) => update({ compressMax })}
                      options={MAX_RESOLUTIONS.map((value) => ({ value, label: m.resolutions[value] }))}
                      size="sm"
                      className="flex w-full [&>button]:flex-1"
                    />
                  </Row>
                </>
              )}

              {action === 'convert' && (
                <SelectField
                  label={m.convertTo}
                  value={options.convertTo}
                  onChange={(convertTo) => update({ convertTo })}
                  options={CONTAINERS.map((value) => ({ value, label: m.containers[value] }))}
                />
              )}

              <div className="space-y-4 border-t border-border pt-4">
                <OutputFields files={ctx.files} target={target} />
              </div>

              {plan && !plan.ok && (
                <p className="flex items-start gap-1.5 text-xs text-destructive">
                  <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                  {m.problems[plan.problem]}
                </p>
              )}

              {running ? (
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <Loader2 className="size-4 animate-spin text-muted-foreground" />
                    <span className="flex-1 text-xs tabular-nums text-muted-foreground">
                      {plan?.ok && plan.seconds
                        ? `${formatTime(Math.min(seconds, plan.seconds))} / ${formatTime(plan.seconds)}`
                        : m.working}
                    </span>
                    <Button size="sm" variant="outline" onClick={stop}>
                      <Square className="size-3" />
                      {m.stop}
                    </Button>
                  </div>
                  <Progress
                    value={percent ?? 100}
                    className={cn(percent === null && 'animate-pulse')}
                  />
                </div>
              ) : (
                <Button
                  className="w-full"
                  onClick={run}
                  disabled={!ready || !plan?.ok || !target.ready}
                >
                  <Play />
                  {m.run[action]}
                </Button>
              )}

              {result && !running && (
                <div className="space-y-2 rounded-lg border border-border bg-card p-3 text-xs">
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-st-done" />
                    <div className="min-w-0 flex-1">
                      <code className="block truncate font-mono text-[11px]" title={result.output}>
                        {fileName(result.output)}
                      </code>
                      {result.size !== null && (
                        <span className="tabular-nums text-muted-foreground">
                          {probe.size !== null ? `${formatBytes(probe.size)} → ` : ''}
                          {formatBytes(result.size)}
                          {probe.size ? ` (${result.size <= probe.size ? '−' : '+'}${Math.abs(Math.round((1 - result.size / probe.size) * 100))}\u00a0%)` : ''}
                        </span>
                      )}
                    </div>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => ctx.files.reveal(result.output)}>
                    <FolderOpen />
                    {u.showInFolder}
                  </Button>
                </div>
              )}

              {cancelled && !running && <p className="text-xs text-muted-foreground">{m.cancelled}</p>}

              {error && !running && (
                <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-md border border-destructive/40 bg-destructive/10 p-3 font-mono text-[11px] text-destructive">
                  {error}
                </pre>
              )}

              {command && (
                <details className="group text-xs">
                  <summary className="cursor-pointer select-none text-muted-foreground hover:text-foreground">
                    {m.details}
                  </summary>
                  <div className="mt-2 space-y-2">
                    <Row label={m.command}>
                      <pre className="max-h-24 overflow-auto whitespace-pre-wrap break-all rounded-md border p-2 font-mono text-[10px]">
                        ffmpeg {command.join(' ')}
                      </pre>
                    </Row>
                    {log.length > 0 && (
                      <Row label={m.log}>
                        <pre className="max-h-64 overflow-auto rounded-md border p-2 font-mono text-[10px]">
                          {log.join('\n')}
                        </pre>
                      </Row>
                    )}
                  </div>
                </details>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
