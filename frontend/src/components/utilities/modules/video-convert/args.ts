import { ffmpegSeconds, parseTime } from './time.ts';

/**
 * What each action asks ffmpeg for, kept apart from the panel so it can be
 * tested: options in, an argument array out (never a shell string). The
 * output path is appended at run time, once the collision policy has picked
 * it.
 */

export type Action = 'gif' | 'trim' | 'audio' | 'compress' | 'convert';
export const ACTIONS: Action[] = ['gif', 'trim', 'audio', 'compress', 'convert'];

export type GifQuality = 'small' | 'balanced' | 'best';
export const GIF_QUALITIES: GifQuality[] = ['small', 'balanced', 'best'];

export type AudioFormat = 'mp3' | 'm4a' | 'wav' | 'ogg' | 'flac';
export const AUDIO_FORMATS: AudioFormat[] = ['mp3', 'm4a', 'wav', 'ogg', 'flac'];
export const AUDIO_BITRATES = [96, 128, 192, 256, 320];

export type CompressLevel = 'light' | 'balanced' | 'strong';
export const COMPRESS_LEVELS: CompressLevel[] = ['light', 'balanced', 'strong'];

export type MaxResolution = 'original' | '1080' | '720' | '480';
export const MAX_RESOLUTIONS: MaxResolution[] = ['original', '1080', '720', '480'];

export type Container = 'mp4' | 'webm' | 'mov' | 'mkv';
export const CONTAINERS: Container[] = ['mp4', 'webm', 'mov', 'mkv'];

/** Remembered between visits (start and end are per video, so they are not). */
export interface VideoOptions {
  action: Action;
  gifDuration: number;
  gifWidth: number;
  gifFps: number;
  gifQuality: GifQuality;
  gifLoop: boolean;
  trimFast: boolean;
  audioFormat: AudioFormat;
  audioBitrate: number;
  compressLevel: CompressLevel;
  compressMax: MaxResolution;
  convertTo: Container;
}

export const DEFAULT_OPTIONS: VideoOptions = {
  action: 'gif',
  gifDuration: 5,
  gifWidth: 480,
  gifFps: 12,
  gifQuality: 'balanced',
  gifLoop: true,
  trimFast: true,
  audioFormat: 'mp3',
  audioBitrate: 192,
  compressLevel: 'balanced',
  compressMax: 'original',
  convertTo: 'mp4',
};

/** What ffprobe told about the input; any of it may be missing. */
export interface Probe {
  duration: number | null;
  width: number | null;
  height: number | null;
  size: number | null;
  /** `null`: unknown (no stream list). */
  hasAudio: boolean | null;
}

export const EMPTY_PROBE: Probe = { duration: null, width: null, height: null, size: null, hasAudio: null };

/** The bits of `ffprobe -print_format json -show_format -show_streams` used here. */
export function readProbe(json: unknown): Probe {
  const data = (json ?? {}) as {
    format?: { duration?: string | number | null; size?: string | number | null };
    streams?: { codec_type?: string; width?: number; height?: number; disposition?: { attached_pic?: number } }[];
  };
  const num = (v: unknown) => {
    const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const streams = Array.isArray(data.streams) ? data.streams : [];
  // A cover picture is a "video" stream too; the real one is what is wanted.
  const video = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  return {
    duration: num(data.format?.duration),
    width: num(video?.width),
    height: num(video?.height),
    size: num(data.format?.size),
    hasAudio: streams.length > 0 ? streams.some((s) => s.codec_type === 'audio') : null,
  };
}

/** Extension of the produced file; `inputExt` is what Trim keeps. */
export function outputExtension(options: VideoOptions, inputExt: string): string {
  switch (options.action) {
    case 'gif':
      return 'gif';
    case 'audio':
      return options.audioFormat;
    case 'compress':
      return 'mp4';
    case 'convert':
      return options.convertTo;
    case 'trim':
      return inputExt || 'mp4';
  }
}

/** Appended to the input's name, so the result never lands on its source. */
export function outputSuffix(options: VideoOptions): string {
  if (options.action === 'trim') return '-trim';
  if (options.action === 'compress') return '-compressed';
  if (options.action === 'convert') return '-converted';
  return '';
}

export type PlanProblem = 'badStart' | 'badEnd' | 'endBeforeStart' | 'startAfterEnd' | 'noAudio';

export type Plan =
  | {
      ok: true;
      /** Everything but the output path, which goes last. */
      args: string[];
      /** How long the output plays, for the progress bar; `null` when unknown. */
      seconds: number | null;
    }
  | { ok: false; problem: PlanProblem };

const H264 = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p'];
const VP9 = ['-c:v', 'libvpx-vp9', '-b:v', '0', '-deadline', 'good', '-cpu-used', '4', '-row-mt', '1'];

/**
 * `-vf scale` so the short side is at most `max` (720p is 1280×720 landscape
 * and 720×1280 portrait); nothing when the video is already that small.
 */
export function scaleFilter(max: MaxResolution, probe: Probe): string[] {
  if (max === 'original') return [];
  const limit = Number(max);
  const { width, height } = probe;
  if (width && height) {
    if (Math.min(width, height) <= limit) return [];
    return ['-vf', width >= height ? `scale=-2:${limit},setsar=1` : `scale=${limit}:-2,setsar=1`];
  }
  return ['-vf', `scale=-2:'min(${limit},ih)',setsar=1`];
}

/** The codecs for a container: H.264/AAC everywhere but WebM (VP9/Opus). */
function videoCodecs(container: string, crf: number, audioKbps: number): string[] {
  if (container === 'webm') {
    return [...VP9, '-crf', String(crf + 11), '-c:a', 'libopus', '-b:a', `${Math.min(audioKbps, 160)}k`];
  }
  if (container === 'gif') return [];
  const faststart = container === 'mp4' || container === 'mov' || container === 'm4v' ? ['-movflags', '+faststart'] : [];
  return [...H264, '-crf', String(crf), '-preset', 'medium', '-c:a', 'aac', '-b:a', `${audioKbps}k`, ...faststart];
}

const GIF_PALETTES: Record<GifQuality, { colors: number; dither: string }> = {
  small: { colors: 64, dither: 'bayer:bayer_scale=5' },
  balanced: { colors: 128, dither: 'sierra2_4a' },
  best: { colors: 256, dither: 'sierra2_4a' },
};

const COMPRESS: Record<CompressLevel, { crf: number; audio: number }> = {
  light: { crf: 23, audio: 160 },
  balanced: { crf: 28, audio: 128 },
  strong: { crf: 32, audio: 96 },
};

const AUDIO_CODECS: Record<AudioFormat, { codec: string; lossless: boolean }> = {
  mp3: { codec: 'libmp3lame', lossless: false },
  m4a: { codec: 'aac', lossless: false },
  ogg: { codec: 'libvorbis', lossless: false },
  wav: { codec: 'pcm_s16le', lossless: true },
  flac: { codec: 'flac', lossless: true },
};

export function buildPlan(
  input: string,
  inputExt: string,
  options: VideoOptions,
  probe: Probe,
  times: { start: string; end: string },
): Plan {
  const head = ['-hide_banner', '-nostdin', '-y'];
  const duration = probe.duration;

  if (options.action === 'gif' || options.action === 'trim') {
    const start = times.start.trim() ? parseTime(times.start) : 0;
    if (start === null) return { ok: false, problem: 'badStart' };
    if (duration !== null && start >= duration) return { ok: false, problem: 'startAfterEnd' };

    if (options.action === 'gif') {
      const wanted = Math.max(0.1, options.gifDuration);
      const length = duration !== null ? Math.min(wanted, duration - start) : wanted;
      const { colors, dither } = GIF_PALETTES[options.gifQuality];
      const width = probe.width ? Math.min(options.gifWidth, probe.width) : options.gifWidth;
      const filter =
        `fps=${options.gifFps},scale=${Math.round(width)}:-1:flags=lanczos,split[a][b];` +
        `[a]palettegen=max_colors=${colors}[p];[b][p]paletteuse=dither=${dither}`;
      return {
        ok: true,
        args: [
          ...head,
          ...(start > 0 ? ['-ss', ffmpegSeconds(start)] : []),
          '-t', ffmpegSeconds(wanted),
          '-i', input,
          '-filter_complex', filter,
          '-loop', options.gifLoop ? '0' : '-1',
        ],
        seconds: length,
      };
    }

    let end: number | null = null;
    if (times.end.trim()) {
      end = parseTime(times.end);
      if (end === null) return { ok: false, problem: 'badEnd' };
      if (end <= start) return { ok: false, problem: 'endBeforeStart' };
    }
    const stop = end ?? duration;
    const ext = inputExt.toLowerCase();
    return {
      ok: true,
      args: [
        ...head,
        ...(start > 0 ? ['-ss', ffmpegSeconds(start)] : []),
        ...(end !== null ? ['-t', ffmpegSeconds(end - start)] : []),
        '-i', input,
        ...(options.trimFast
          ? // Stream copy: instant and lossless, cut on the keyframe before.
            ['-c', 'copy', '-avoid_negative_ts', 'make_zero']
          : videoCodecs(ext, 18, 192)),
      ],
      seconds: stop !== null ? stop - start : null,
    };
  }

  if (options.action === 'audio') {
    if (probe.hasAudio === false) return { ok: false, problem: 'noAudio' };
    const { codec, lossless } = AUDIO_CODECS[options.audioFormat];
    return {
      ok: true,
      args: [
        ...head,
        '-i', input,
        '-vn', '-sn', '-dn',
        '-c:a', codec,
        // Lossless codecs take no bitrate.
        ...(lossless ? [] : ['-b:a', `${options.audioBitrate}k`]),
        ...(options.audioFormat === 'm4a' ? ['-movflags', '+faststart'] : []),
      ],
      seconds: duration,
    };
  }

  if (options.action === 'compress') {
    const { crf, audio } = COMPRESS[options.compressLevel];
    return {
      ok: true,
      args: [...head, '-i', input, ...scaleFilter(options.compressMax, probe), ...videoCodecs('mp4', crf, audio)],
      seconds: duration,
    };
  }

  return {
    ok: true,
    args: [...head, '-i', input, ...videoCodecs(options.convertTo, 20, 192)],
    seconds: duration,
  };
}
