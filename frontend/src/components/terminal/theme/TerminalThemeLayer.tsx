import { effectiveWallpaper, effectiveWindowLook } from '@/lib/terminalTheme';
import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { useAppStore } from '@/stores/appStore';
import { loadThemeImage, loadThemeThumbnail, useCurrentTerminalTheme, useTerminalThemeStore } from '@/stores/terminalThemeStore';

import type { TerminalThemeImageFit } from '@/types';
import { VideoWallpaper } from './VideoWallpaper';

type Fit = TerminalThemeImageFit;

/** `background-size` of a fit; tile and centre take the picture's own size on this screen. */
function backgroundSize(fit: Fit, natural: { w: number; h: number } | null, scale: number): string {
  switch (fit) {
    case 'cover':
    case 'contain':
      return fit;
    case 'stretch':
      return '100% 100%';
    case 'fit-width':
      return '100% auto';
    case 'fit-height':
      return 'auto 100%';
    case 'tile':
    case 'center': {
      // Its pixels over the screen's scale: a 3840 px picture on a 2× screen
      // is 1920 CSS px, as it shows anywhere else — not twice too large.
      if (!natural) return 'auto';
      const k = scale / 100 / (window.devicePixelRatio || 1);
      return `${Math.max(1, Math.round(natural.w * k))}px ${Math.max(1, Math.round(natural.h * k))}px`;
    }
  }
}

/**
 * Wallpaper of the current terminal theme, painted behind the whole
 * Terminal window (`background_image` + `cortx.blur` / `cortx.imageFit`,
 * each overridable from Settings: `wallpaperOpacity`, `wallpaperBlur`,
 * `wallpaperFit`), plus a `wallpaperDim` overlay in the theme colour that
 * tones the picture down. Sits at `z-index: -1` inside
 * `.terminal-window-root`, above the window background colour and below
 * every panel.
 */
export function TerminalThemeLayer({ area = 'window' }: { area?: 'window' | 'content' }) {
  const theme = useCurrentTerminalTheme();
  const look = useAppStore((s) => s.settings?.terminal);
  // The picture's own size, for the tile and centre fits.
  const [natural, setNatural] = useState<{ url: string; w: number; h: number } | null>(null);
  // Bumped when the theme files change on disk: a wallpaper replaced under
  // the same theme key must be read again (the store cleared its cache).
  const assetVersion = useTerminalThemeStore((s) => s.assetVersion);
  const key = theme?.key;
  const imagePath = theme?.background_image?.path;
  // `thumb`: the small picture shown while the full one is read (a preview
  // or a theme just chosen paints at once instead of after a 24 MB read).
  const [src, setSrc] = useState<{ key: string; url: string; thumb?: boolean } | null>(null);
  // The theme whose video covers the wallpaper now (`VideoWallpaper`'s `onCover`).
  const [videoCovers, setVideoCovers] = useState<string | null>(null);
  const onVideoCover = useCallback((covers: boolean) => setVideoCovers(covers ? key ?? null : null), [key]);

  useEffect(() => {
    if (!key || !imagePath) return;
    let cancelled = false;
    let retry: number | null = null;
    let attempt = 0;
    let full = false;
    void loadThemeThumbnail(key).then((url) => {
      if (!cancelled && !full && url) setSrc((cur) => (cur?.key === key && !cur.thumb ? cur : { key, url, thumb: true }));
    });
    const load = () => {
      retry = null;
      loadThemeImage(key).then((url) => {
        if (cancelled) return;
        if (url) {
          attempt = 0;
          full = true;
          setSrc({ key, url });
          return;
        }
        // The backend may not be ready yet (app start, dev restart, the file
        // being written). Never give up: giving up leaves the window with its
        // theme colour but no picture until the user reloads by hand, which
        // reads as "my wallpaper disappeared".
        attempt += 1;
        retry = window.setTimeout(load, Math.min(10_000, 600 * attempt));
      });
    };
    load();
    // A failed read often means the backend was busy; coming back to the
    // window is a good moment to try again immediately.
    const onWake = () => {
      if (cancelled || document.visibilityState !== 'visible') return;
      if (retry !== null) {
        window.clearTimeout(retry);
        load();
      }
    };
    window.addEventListener('focus', onWake);
    document.addEventListener('visibilitychange', onWake);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', onWake);
      document.removeEventListener('visibilitychange', onWake);
      if (retry !== null) window.clearTimeout(retry);
    };
  }, [key, imagePath, assetVersion]);

  const url = src?.url;
  useEffect(() => {
    if (!url) return;
    const img = new Image();
    img.onload = () => setNatural({ url, w: img.naturalWidth, h: img.naturalHeight });
    img.src = url;
  }, [url]);

  // A stale `src` (previous theme) is ignored rather than cleared: the key
  // check below hides it until the new wallpaper is in.
  const video = theme?.cortx?.video;
  const hasVideo = !!(video?.path?.trim() || video?.youtube?.trim());
  if (!theme) return null;
  const picture = imagePath && src && src.key === theme.key ? src : null;
  if (!picture && !hasVideo) return null;

  // The theme's values or yours, as Wallpaper look says (`effectiveWallpaper`).
  const wallpaper = effectiveWallpaper(look, theme);
  const opacityPct = wallpaper.opacity;
  // The window opacity applies to the wallpaper too: at 60 % you must see
  // the desktop through the picture, not just around it.
  const windowAlpha = Math.max(0, Math.min(100, effectiveWindowLook(look, theme).opacity ?? 100)) / 100;
  const opacity = Math.max(0, Math.min(1, (opacityPct / 100) * windowAlpha));
  // Painted where Wallpaper > Area says: the whole window, or the panes only
  // (this layer is mounted in both places; the other one draws nothing).
  if (wallpaper.area !== area) return null;
  const fit: Fit = wallpaper.fit;
  // Tile and centre are sized from the picture's own pixels: the thumbnail's
  // would be wrong, so they wait for the full one.
  // The video, once it plays, is the wallpaper: its picture (the poster)
  // only shows until then, or if it cannot play.
  const showPicture = !!picture && !(picture.thumb && (fit === 'tile' || fit === 'center')) && !(hasVideo && videoCovers === theme.key);
  if (!showPicture && !hasVideo) return null;
  const blur = wallpaper.blur;
  const dim = wallpaper.dim / 100;
  // Opacity, blur and its bleed: the picture's and the video's alike.
  const layer: CSSProperties = { opacity };
  if (blur > 0) {
    layer.filter = `blur(${blur}px)`;
    // Bleed past the edges so the blur never fades to transparent there.
    layer.inset = `${-blur * 2}px`;
  }
  const style: CSSProperties = picture
    ? {
        ...layer,
        backgroundImage: `url("${picture.url}")`,
        backgroundSize: backgroundSize(fit, natural && natural.url === picture.url ? natural : null, wallpaper.scale),
        backgroundRepeat: fit === 'tile' ? 'repeat' : 'no-repeat',
      }
    : layer;
  return (
    // A clipping box: the blur's bleed stays inside the area it paints.
    <div aria-hidden className="terminal-theme-area">
      {showPicture && <div aria-hidden className="terminal-theme-layer" style={style} />}
      {hasVideo && (
        <VideoWallpaper
          onCover={onVideoCover}
          themeKey={theme.key}
          fit={fit}
          scale={wallpaper.scale}
          layerStyle={layer}
          sound={look?.wallpaperVideoSound === true}
          volume={look?.wallpaperVideoVolume ?? 50}
        />
      )}
      {dim > 0 && (
        // Black, not the theme colour: dimming must darken the picture, not
        // tint it further (set the wallpaper opacity to 100 and dim to taste
        // to keep the image's own colours).
        <div
          aria-hidden
          className="terminal-theme-layer"
          style={{ backgroundImage: 'none', backgroundColor: '#000', opacity: dim * windowAlpha }}
        />
      )}
    </div>
  );
}

/**
 * Wrap the Terminal window's content in this: it paints the theme's
 * background at the window opacity and mounts the wallpaper layer. The
 * store must be started with `initTerminalThemeStore({ windowChrome: true })`.
 */
export function TerminalThemeRoot({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('terminal-window-root', className)}>
      <TerminalThemeLayer />
      {children}
    </div>
  );
}
