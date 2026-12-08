import { useCallback, useMemo, useState } from 'react';
import { Loader2, Play, RotateCcw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useT } from '@/i18n';

import { FileDropZone, OutputFields, SelectedFiles } from '../../FileFields';
import { ToolStatusNotice } from '../../ToolStatusNotice';
import { NumberField, PanelLayout, Row, SelectField, TextField, Toggle } from '../../fields';
import { useExternalTool } from '../../lib/external';
import { usePanelOptions } from '../../options';
import { useOutputTarget } from '../../output';
import type { UtilityPanelProps } from '../../types';

type Mode = 'gif' | 'trim' | 'audio';

interface VideoOptions {
  mode: Mode;
  start: string;
  end: string;
  useRange: boolean;
  fps: number;
  width: number;
  colors: number;
  dither: string;
  loop: boolean;
  reencode: boolean;
  crf: number;
  audioFormat: string;
  audioBitrate: number;
}

const DEFAULT_OPTIONS: VideoOptions = {
  mode: 'gif',
  start: '00:00:00',
  end: '00:00:05',
  useRange: true,
  fps: 12,
  width: 480,
  colors: 128,
  dither: 'sierra2_4a',
  loop: true,
  reencode: false,
  crf: 20,
  audioFormat: 'mp3',
  audioBitrate: 192,
};

const MODES: Mode[] = ['gif', 'trim', 'audio'];

const DITHERS = ['sierra2_4a', 'bayer', 'floyd_steinberg', 'none'];

const AUDIO_FORMATS = [
  { value: 'mp3', codec: 'libmp3lame' },
  { value: 'm4a', codec: 'aac' },
  { value: 'opus', codec: 'libopus' },
  { value: 'flac', codec: 'flac' },
  { value: 'wav', codec: 'pcm_s16le' },
];

const VIDEO_EXTENSIONS = ['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v', 'gif', 'wmv', 'flv'];

/** `undefined` means "keep the input's extension", which is what trim wants. */
function extensionFor(options: VideoOptions): string | undefined {
  if (options.mode === 'gif') return 'gif';
  if (options.mode === 'audio') return options.audioFormat;
  return undefined;
}

export default function VideoConvertPanel({ ctx }: UtilityPanelProps) {
  const t = useT();
  const u = t.tools.utilities;
  const m = u.video;
  const modeOptions = MODES.map((value) => ({ value, label: m.modes[value] }));
  const ditherOptions = DITHERS.map((value) => ({ value, label: m.dithers[value] }));
  const audioOptions = AUDIO_FORMATS.map(({ value }) => ({ value, label: m.audioFormats[value] }));
  const { options, update, reset } = usePanelOptions<VideoOptions>(ctx, DEFAULT_OPTIONS);
  const ffmpeg = useExternalTool(ctx, 'ffmpeg');

  const [input, setInput] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const target = useOutputTarget(ctx.files, input, {
    // Trim keeps the container, so it needs a suffix to avoid landing on the
    // source file; the other modes already change the extension.
    suffix: options.mode === 'trim' ? '-trim' : '',
    ext: extensionFor(options),
  });

  const args = useMemo(() => {
    if (!input) return [];

    const range: string[] = options.useRange
      ? ['-ss', options.start, ...(options.end ? ['-to', options.end] : [])]
      : [];

    if (options.mode === 'gif') {
      const filter =
        `fps=${options.fps},scale=${options.width}:-1:flags=lanczos,split [a][b];` +
        `[a] palettegen=max_colors=${options.colors} [p];[b][p] paletteuse=dither=${options.dither}`;
      return [
        ...range,
        '-i', input,
        '-filter_complex', filter,
        '-loop', options.loop ? '0' : '-1',
        '-y',
      ];
    }

    if (options.mode === 'audio') {
      const codec = AUDIO_FORMATS.find((f) => f.value === options.audioFormat)?.codec ?? 'libmp3lame';
      return [
        ...range,
        '-i', input,
        '-vn',
        '-c:a', codec,
        // Lossless codecs reject a bitrate setting.
        ...(codec === 'flac' || codec === 'pcm_s16le' ? [] : ['-b:a', `${options.audioBitrate}k`]),
        '-y',
      ];
    }

    return [
      ...range,
      '-i', input,
      ...(options.reencode
        ? ['-c:v', 'libx264', '-crf', String(options.crf), '-c:a', 'aac']
        : // Stream copy is instant but can only cut on a keyframe.
          ['-c', 'copy']),
      '-y',
    ];
  }, [input, options]);

  const run = useCallback(async () => {
    if (!input || !target.ready) return;

    setRunning(true);
    setError(null);
    setSaved(null);
    setLog([]);

    try {
      const output = await target.resolve();
      const result = await ctx.run('ffmpeg', [...args, output], {
        onLog: (line) => setLog((prev) => [...prev.slice(-200), line]),
      });

      if (result.code !== 0) {
        // ffmpeg writes everything to stderr, including its own errors.
        const tail = result.stderr.trim().split('\n').slice(-4).join('\n');
        throw new Error(tail || u.externalTool.exitCode('ffmpeg', result.code));
      }

      setSaved(output);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRunning(false);
    }
  }, [ctx, input, args, target, u]);

  return (
    <PanelLayout
      options={
        <>
          <ToolStatusNotice
            tool={ffmpeg}
            name="ffmpeg"
            installHint={m.installHint}
          />

          <FileDropZone
            files={ctx.files}
            onFiles={(paths) => setInput(paths[0] ?? null)}
            pickOptions={{ title: m.pickVideo, filters: [{ name: m.videoFilter, extensions: VIDEO_EXTENSIONS }] }}
            label={m.dropVideo}
          />
          <SelectedFiles paths={input ? [input] : []} />

          <SelectField
            label={m.whatToDo}
            value={options.mode}
            onChange={(mode) => update({ mode })}
            options={modeOptions}
          />

          <Toggle
            label={m.useRange}
            checked={options.useRange}
            onChange={(useRange) => update({ useRange })}
          />

          {options.useRange && (
            <div className="grid grid-cols-2 gap-3">
              <TextField
                label={m.start}
                hint="hh:mm:ss"
                mono
                value={options.start}
                onChange={(start) => update({ start })}
              />
              <TextField
                label={m.end}
                hint={m.endHint}
                mono
                value={options.end}
                onChange={(end) => update({ end })}
              />
            </div>
          )}

          {options.mode === 'gif' && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <NumberField
                  label={m.frameRate}
                  min={1}
                  max={50}
                  suffix="fps"
                  value={options.fps}
                  onChange={(fps) => update({ fps })}
                />
                <NumberField
                  label={m.width}
                  hint={m.heightFollows}
                  min={16}
                  max={1920}
                  suffix="px"
                  value={options.width}
                  onChange={(width) => update({ width })}
                />
              </div>
              <NumberField
                label={m.colors}
                hint={m.colorsHint}
                min={2}
                max={256}
                value={options.colors}
                onChange={(colors) => update({ colors })}
              />
              <SelectField
                label={m.dithering}
                value={options.dither}
                onChange={(dither) => update({ dither })}
                options={ditherOptions}
              />
              <Toggle label={m.loop} checked={options.loop} onChange={(loop) => update({ loop })} />
            </>
          )}

          {options.mode === 'trim' && (
            <>
              <Toggle
                label={m.reencode}
                checked={options.reencode}
                onChange={(reencode) => update({ reencode })}
              />
              {options.reencode ? (
                <NumberField
                  label={m.crf}
                  hint={m.crfHint}
                  min={0}
                  max={51}
                  value={options.crf}
                  onChange={(crf) => update({ crf })}
                />
              ) : (
                <p className="text-xs text-muted-foreground">
                  {m.streamCopyHint}
                </p>
              )}
            </>
          )}

          {options.mode === 'audio' && (
            <>
              <SelectField
                label={m.audioFormat}
                value={options.audioFormat}
                onChange={(audioFormat) => update({ audioFormat })}
                options={audioOptions}
              />
              {options.audioFormat !== 'flac' && options.audioFormat !== 'wav' && (
                <NumberField
                  label={m.bitrate}
                  min={32}
                  max={512}
                  suffix="kbps"
                  value={options.audioBitrate}
                  onChange={(audioBitrate) => update({ audioBitrate })}
                />
              )}
            </>
          )}

          {input && <OutputFields files={ctx.files} target={target} />}

          <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={reset}>
            <RotateCcw className="size-3.5" />
            {u.resetDefaults}
          </Button>
        </>
      }
      output={
        <>
          <Button
            onClick={run}
            disabled={running || !input || !target.ready || ffmpeg.status !== 'ready'}
          >
            {running ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />}
            {options.mode === 'gif' ? m.makeGif : options.mode === 'trim' ? m.trim : m.extractAudio}
          </Button>

          {input && (
            <Row label={m.command}>
              <pre className="max-h-24 overflow-auto rounded-md border p-3 font-mono text-[11px]">
                ffmpeg {args.join(' ')} {'<output>'}
              </pre>
            </Row>
          )}

          {log.length > 0 && (
            <Row label={m.output}>
              <pre className="max-h-64 overflow-auto rounded-md border p-3 font-mono text-[11px]">
                {log.join('\n')}
              </pre>
            </Row>
          )}

          {saved && (
            <div className="flex items-center gap-2 text-xs">
              <code className="min-w-0 flex-1 truncate font-mono">{saved}</code>
              <Button size="sm" variant="outline" onClick={() => ctx.files.reveal(saved)}>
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
