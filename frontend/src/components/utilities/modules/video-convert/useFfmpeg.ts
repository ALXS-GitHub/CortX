import { useCallback, useEffect, useState } from 'react';

import type { UtilityContext } from '../../types';

/** `ffmpeg_status` (Rust, `ffmpeg_manager.rs`). */
export interface FfmpegStatus {
  available: boolean;
  source: 'system' | 'managed' | null;
  path: string | null;
  version: string | null;
  /** CortX's own copy is there, used or not. */
  managed: boolean;
  release: string;
}

/** `ffmpeg-install-progress`: compressed bytes of the file being downloaded. */
export interface InstallProgress {
  downloaded: number;
  total: number | null;
  file: 'ffmpeg' | 'ffprobe';
}

export interface Ffmpeg {
  /** `null` while the first check runs. */
  status: FfmpegStatus | null;
  /** What CortX's copy weighs to download, when GitHub says. */
  downloadSize: number | null;
  installing: boolean;
  progress: InstallProgress | null;
  error: string | null;
  install(): Promise<void>;
  cancelInstall(): void;
  remove(): Promise<boolean>;
  recheck(): void;
}

const CANCELLED = 'Cancelled.';

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * Which ffmpeg the Video utility runs — the system's, else CortX's own copy —
 * and the one-click download of that copy. Everything happens in Rust; this
 * only asks and listens.
 */
export function useFfmpeg(ctx: UtilityContext): Ffmpeg {
  const [status, setStatus] = useState<FfmpegStatus | null>(null);
  const [downloadSize, setDownloadSize] = useState<number | null>(null);
  const [installing, setInstalling] = useState(false);
  const [progress, setProgress] = useState<InstallProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    ctx
      .invoke<FfmpegStatus>('ffmpeg_status')
      .then((next) => {
        if (!cancelled) setStatus(next);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setStatus({ available: false, source: null, path: null, version: null, managed: false, release: '' });
        setError(messageOf(e));
      });
    return () => {
      cancelled = true;
    };
  }, [ctx, nonce]);

  const missing = status !== null && !status.available;

  // Only worth a request when there is something to offer.
  useEffect(() => {
    if (!missing) return;
    let cancelled = false;
    ctx
      .invoke<number | null>('ffmpeg_download_size')
      .then((size) => {
        if (!cancelled) setDownloadSize(size);
      })
      .catch(() => {
        // Offline or rate-limited: the card simply gives no size.
      });
    return () => {
      cancelled = true;
    };
  }, [ctx, missing]);

  const install = useCallback(async () => {
    setInstalling(true);
    setError(null);
    setProgress(null);
    const stopListening = await ctx.listen<InstallProgress>('ffmpeg-install-progress', setProgress);
    try {
      setStatus(await ctx.invoke<FfmpegStatus>('ffmpeg_install'));
    } catch (e) {
      const text = messageOf(e);
      if (text !== CANCELLED) setError(text);
    }
    stopListening();
    setInstalling(false);
    setProgress(null);
  }, [ctx]);

  const cancelInstall = useCallback(() => {
    void ctx.invoke('ffmpeg_install_cancel');
  }, [ctx]);

  const remove = useCallback(async () => {
    try {
      setStatus(await ctx.invoke<FfmpegStatus>('ffmpeg_remove'));
      return true;
    } catch (e) {
      setError(messageOf(e));
      return false;
    }
  }, [ctx]);

  const recheck = useCallback(() => {
    setError(null);
    setNonce((n) => n + 1);
  }, []);

  return { status, downloadSize, installing, progress, error, install, cancelInstall, remove, recheck };
}
