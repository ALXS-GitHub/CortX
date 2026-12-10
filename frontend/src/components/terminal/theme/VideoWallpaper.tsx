/**
 * A theme's video wallpaper (`cortx.video`), played over its picture (the
 * poster, shown until the video plays): a file, streamed through the asset
 * protocol, or a YouTube video CortX downloaded (`theme_video.rs`), its
 * sound apart. Muted unless Settings › Wallpaper › Video sound is on; paused
 * while the window is hidden. The wallpaper's opacity, blur and fit apply.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { convertFileSrc } from '@tauri-apps/api/core';
import { useT } from '@/i18n';
import * as api from '@/lib/tauri';
import type { TerminalThemeImageFit, ThemeVideoSource } from '@/types';

/** A YouTube download under way, for the badge (`null`: none). */
interface Progress {
  stage: api.ThemeVideoEvent['stage'];
  percent: number | null;
}

/** Where the video sits for a fit (tile: the video cannot repeat, it covers). */
function videoStyle(fit: TerminalThemeImageFit, natural: { w: number; h: number } | null, scale: number): CSSProperties {
  const base: CSSProperties = { position: 'absolute' };
  switch (fit) {
    case 'contain':
      return { ...base, inset: 0, width: '100%', height: '100%', objectFit: 'contain' };
    case 'stretch':
      return { ...base, inset: 0, width: '100%', height: '100%', objectFit: 'fill' };
    case 'fit-width':
      return { ...base, left: 0, top: '50%', width: '100%', height: 'auto', transform: 'translateY(-50%)' };
    case 'fit-height':
      return { ...base, top: 0, left: '50%', height: '100%', width: 'auto', transform: 'translateX(-50%)' };
    case 'center': {
      const k = scale / 100 / (window.devicePixelRatio || 1);
      const size = natural ? { width: Math.round(natural.w * k), height: Math.round(natural.h * k) } : {};
      return { ...base, left: '50%', top: '50%', transform: 'translate(-50%, -50%)', ...size };
    }
    default:
      return { ...base, inset: 0, width: '100%', height: '100%', objectFit: 'cover' };
  }
}

export function VideoWallpaper({
  themeKey,
  fit,
  scale,
  layerStyle,
  sound,
  volume,
  onCover,
}: {
  themeKey: string;
  fit: TerminalThemeImageFit;
  scale: number;
  /** The wallpaper layer's opacity, blur and bleed (as the picture's). */
  layerStyle: CSSProperties;
  sound: boolean;
  /** 0–100. */
  volume: number;
  /**
   * Whether the video now covers the wallpaper: playing, its fade-in done.
   * The picture (the poster) is hidden then — at the wallpaper's opacity,
   * the two showed through each other.
   */
  onCover?: (covers: boolean) => void;
}) {
  const t = useT().terminal.theme.video;
  const [source, setSource] = useState<{ key: string; src: ThemeVideoSource } | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [playing, setPlaying] = useState(false);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const audio = useRef<HTMLAudioElement>(null);

  // What to play; asked again when a download ends (or the sound is turned on).
  useEffect(() => {
    let cancelled = false;
    let youtube: string | null = null;
    const ask = () =>
      api
        .themeVideoSource(themeKey, sound)
        .then((src) => {
          if (cancelled) return;
          youtube = src?.youtubeId ?? null;
          setSource(src ? { key: themeKey, src } : null);
          if (!src?.downloading) setProgress(null);
        })
        .catch((err) => {
          if (!cancelled) console.warn(`Video wallpaper of "${themeKey}":`, err);
        });
    const off = api.onThemeVideo((e) => {
      if (cancelled || (youtube && e.id !== youtube)) return;
      if (e.state === 'running') setProgress({ stage: e.stage, percent: e.percent });
      else {
        setProgress(null);
        if (e.state === 'done') void ask();
        else if (e.state === 'error') console.warn(`YouTube wallpaper ${e.id}:`, e.error);
      }
    });
    void ask();
    return () => {
      cancelled = true;
      void off.then((un) => un());
    };
  }, [themeKey, sound]);

  const src = source?.key === themeKey ? source.src : null;
  const videoUrl = src?.video ? convertFileSrc(src.video) : null;
  const audioUrl = src?.audio ? convertFileSrc(src.audio) : null;

  // Sound: in the video itself, or in its own track (YouTube) kept in step.
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    const level = Math.max(0, Math.min(100, volume)) / 100;
    v.muted = !sound || !!audioUrl;
    v.volume = level;
    if (audio.current) audio.current.volume = level;
  }, [sound, volume, audioUrl, videoUrl]);

  // Play while the window shows; the separate sound follows the picture.
  useEffect(() => {
    const v = video.current;
    if (!v || !videoUrl) return;
    const a = audioUrl && sound ? audio.current : null;
    const sync = () => {
      if (a && Math.abs(a.currentTime - v.currentTime) > 0.25) a.currentTime = v.currentTime;
    };
    const play = () => {
      if (document.visibilityState !== 'visible') return;
      v.play().catch(() => {
        // Sound before any click may be refused: muted, then sound on the first click.
        v.muted = true;
        void v.play().catch(() => {});
      });
      if (a) {
        sync();
        a.play().catch(() => {
          const resume = () => {
            sync();
            void a.play().catch(() => {});
          };
          window.addEventListener('pointerdown', resume, { once: true });
          window.addEventListener('keydown', resume, { once: true });
        });
      }
    };
    const pause = () => {
      v.pause();
      a?.pause();
    };
    const onVisibility = () => (document.visibilityState === 'visible' ? play() : pause());
    const onSeeked = () => sync();
    const timer = a ? window.setInterval(sync, 2000) : null;
    // A video that should play and does not: macOS's webview pauses it now and
    // then, or waits on a part of the file (served by the asset protocol, in
    // ranges) for seconds or minutes. Paused, it is played again; stuck on the
    // same frame for 3 s, it asks for the file again from just there.
    let lastTime = -1;
    let stuck = 0;
    const watchdog = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (v.paused || v.ended) {
        stuck = 0;
        play();
      } else if (v.currentTime === lastTime) {
        stuck += 1;
        if (stuck >= 2) {
          stuck = 0;
          const next = v.currentTime + 0.05;
          v.currentTime = Number.isFinite(v.duration) && next >= v.duration ? 0 : next;
          void v.play().catch(() => {});
          sync();
        }
      } else stuck = 0;
      lastTime = v.currentTime;
    }, 1500);
    v.addEventListener('seeked', onSeeked);
    document.addEventListener('visibilitychange', onVisibility);
    play();
    return () => {
      v.removeEventListener('seeked', onSeeked);
      document.removeEventListener('visibilitychange', onVisibility);
      if (timer !== null) window.clearInterval(timer);
      window.clearInterval(watchdog);
      pause();
    };
  }, [videoUrl, audioUrl, sound]);

  // The picture goes once the video has faded in (400 ms), and comes back
  // if the video goes (another theme, a file gone, a download replaced).
  const covers = playing && !!videoUrl;
  useEffect(() => {
    if (!onCover) return;
    if (!covers) {
      onCover(false);
      return;
    }
    const timer = window.setTimeout(() => onCover(true), 450);
    return () => window.clearTimeout(timer);
  }, [covers, onCover]);
  useEffect(() => () => onCover?.(false), [onCover]);

  return (
    <>
      {videoUrl && (
        <div aria-hidden className="terminal-theme-layer" style={{ ...layerStyle, backgroundImage: 'none' }}>
          <video
            ref={video}
            key={videoUrl}
            src={videoUrl}
            loop
            muted
            playsInline
            preload="auto"
            onLoadStart={() => setPlaying(false)}
            onPlaying={() => setPlaying(true)}
            onError={() => setPlaying(false)}
            onLoadedMetadata={(e) => setNatural({ w: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight })}
            // The poster (the picture under it) shows until the first frame plays.
            style={{ ...videoStyle(fit, natural, scale), opacity: playing ? 1 : 0, transition: 'opacity 400ms ease' }}
          />
          {audioUrl && <audio ref={audio} key={audioUrl} src={audioUrl} loop preload="auto" />}
        </div>
      )}
      {progress &&
        // Out of the wallpaper's layer (under every panel): over the window.
        createPortal(
        <div className="fixed right-3 bottom-3 z-50 rounded-full border border-border bg-card/90 px-2.5 py-1 text-[11px] text-muted-foreground shadow-sm backdrop-blur">
          {t.downloading(progress.stage, progress.percent === null ? null : Math.round(progress.percent))}
        </div>,
          document.body
        )}
    </>
  );
}
