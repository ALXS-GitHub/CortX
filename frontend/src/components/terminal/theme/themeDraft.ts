/**
 * The shape the theme studio edits, and the two conversions around it.
 *
 * A `TerminalTheme` is what the yaml holds and the backend validates; a
 * `Draft` is what a form can hold while it is being filled in — every colour
 * a plain string (including an empty one, which a half-typed hex is), the
 * wallpaper carrying both the path that will be saved and a URL that can be
 * shown before anything is written, and `details` remembering whether the
 * user took it over from the derivation.
 *
 * Keeping the two apart is what lets the form stay editable: a draft is never
 * rejected, it is only ever *audited* (`auditTheme`), and the conversion back
 * happens once, on Save.
 */
import { readFile, writeFile } from '@tauri-apps/plugin-fs';
import { convertFileSrc } from '@tauri-apps/api/core';
import { join, tempDir } from '@tauri-apps/api/path';
import { isDarkBackground, parseHex } from '@/lib/color';
import { msg } from '@/i18n';
import type { AnsiSet, ThemeDraft as Generated } from '@/lib/terminalThemeGen';
import type {
  ChromeMaterialKind,
  TerminalCursorInactiveStyle,
  TerminalTheme,
  TerminalThemeAgentView,
  TerminalThemeImageFit,
  TerminalThemeTabs,
  TerminalThemeVideo,
} from '@/types';

export interface DraftImage {
  /**
   * What gets written to the theme. An absolute path is a picture the user
   * just chose and the backend will copy into the themes folder; a bare file
   * name is one already there.
   */
  path: string;
  /** Something an `<img>` can show right now (a data or blob URL). */
  url: string;
  opacity: number;
  blur: number;
  fit: TerminalThemeImageFit;
  /** Dimming, image size and area it suggests (null: none). */
  dim: number | null;
  scale: number | null;
  area: 'window' | 'content' | null;
}

export interface Draft {
  /** The file stem being edited; null while creating. */
  key: string | null;
  name: string;
  background: string;
  foreground: string;
  accent: string;
  details: 'darker' | 'lighter';
  /**
   * `details` follows the background unless the user says otherwise.
   *
   * It is the field that decides whether surfaces are lifted towards white by
   * 6 % or by 45 %, and a theme that declares the wrong one paints pale cards
   * under light text. Deriving it by default is the whole fix; the override
   * stays because a theme with a mid-tone canvas is a real, if rare, judgment
   * call — and the audit shouts when the two disagree.
   */
  detailsAuto: boolean;
  /** CortX extensions; empty string means "not set". */
  cursor: string;
  selection: string;
  /** The finer colours (empty: derived from the base ones). */
  extra: Record<ExtraColor, string>;
  /** The window settings the theme suggests (null: none for that one). */
  window: DraftWindow;
  /** The cursor and padding it suggests (null: none for that one). */
  terminal: DraftTerminal;
  /** Its video wallpaper (a file or a YouTube link), over the picture. */
  video: TerminalThemeVideo | null;
  /** The agent view materials it suggests (a surface missing: none for it). */
  agentView: TerminalThemeAgentView;
  /** The tabs' materials and palette it suggests. */
  tabs: TerminalThemeTabs;
  image: DraftImage | null;
  normal: AnsiSet;
  bright: AnsiSet;
}

/** The finer colours a theme may set, in the studio's order (named by `t.terminal.theme.studio.extraColors`). */
export const EXTRA_COLORS = [
  { key: 'cursorText', alpha: false },
  { key: 'selectionText', alpha: false },
  { key: 'selectionInactive', alpha: true },
  { key: 'scrollbar', alpha: true },
  { key: 'surface', alpha: false },
  { key: 'chrome', alpha: false },
  { key: 'border', alpha: true },
  { key: 'mutedText', alpha: false },
  { key: 'tabActive', alpha: true },
] as const;

export type ExtraColor = (typeof EXTRA_COLORS)[number]['key'];

export interface DraftWindow {
  opacity: number | null;
  effect: 'none' | 'acrylic' | 'mica' | 'vibrancy' | null;
  chromeOpacity: number | null;
  chromeBlur: number | null;
  chromeMaterial: ChromeMaterialKind | null;
}

/** The cursor and padding a theme suggests (null: none for that one). */
export interface DraftTerminal {
  cursorStyle: 'block' | 'underline' | 'bar' | null;
  cursorBlink: boolean | null;
  cursorInactiveStyle: TerminalCursorInactiveStyle | null;
  padding: number | null;
}

function emptyExtra(): Record<ExtraColor, string> {
  return Object.fromEntries(EXTRA_COLORS.map((c) => [c.key, ''])) as Record<ExtraColor, string>;
}

const DEFAULT_NORMAL: AnsiSet = {
  black: '#45475a',
  red: '#f38ba8',
  green: '#a6e3a1',
  yellow: '#f9e2af',
  blue: '#89b4fa',
  magenta: '#f5c2e7',
  cyan: '#94e2d5',
  white: '#bac2de',
};

const DEFAULT_BRIGHT: AnsiSet = {
  black: '#585b70',
  red: '#f5a3bc',
  green: '#bdf2b9',
  yellow: '#fbecc6',
  blue: '#a6c8fb',
  magenta: '#f8d4ee',
  cyan: '#aeeae0',
  white: '#d6dcec',
};

export function blankDraft(): Draft {
  return {
    key: null,
    name: '',
    background: '#101418',
    foreground: '#e6e9ef',
    accent: '#89b4fa',
    details: 'darker',
    detailsAuto: true,
    cursor: '',
    selection: '',
    extra: emptyExtra(),
    window: { opacity: null, effect: null, chromeOpacity: null, chromeBlur: null, chromeMaterial: null },
    terminal: { cursorStyle: null, cursorBlink: null, cursorInactiveStyle: null, padding: null },
    video: null,
    agentView: {},
    tabs: {},
    image: null,
    normal: { ...DEFAULT_NORMAL },
    bright: { ...DEFAULT_BRIGHT },
  };
}

/**
 * Load an existing theme into the form.
 *
 * `copy` is what "duplicate and edit" needs: the key is dropped so Save makes
 * a new file rather than overwriting a bundled theme, and the wallpaper keeps
 * its bare name — the backend resolves it against the themes folder, so the
 * copy points at the same picture without a second one being written.
 */
export function draftFromTheme(theme: TerminalTheme, imageUrl: string | null, copy = false): Draft {
  const img = theme.background_image;
  return {
    key: copy ? null : theme.key,
    name: copy ? `${theme.name} copy` : theme.name,
    background: theme.background,
    foreground: theme.foreground,
    accent: theme.accent,
    details: theme.details,
    // An existing file states its own side; do not silently rewrite it on
    // open. The audit points it out instead if it is wrong.
    detailsAuto: false,
    cursor: theme.cortx?.cursor ?? '',
    selection: theme.cortx?.selection ?? '',
    extra: Object.fromEntries(EXTRA_COLORS.map((c) => [c.key, theme.cortx?.[c.key] ?? ''])) as Record<ExtraColor, string>,
    window: {
      opacity: theme.cortx?.window?.opacity ?? null,
      effect: theme.cortx?.window?.effect ?? null,
      chromeOpacity: theme.cortx?.window?.chromeOpacity ?? null,
      chromeBlur: theme.cortx?.window?.chromeBlur ?? null,
      chromeMaterial: theme.cortx?.window?.chromeMaterial ?? null,
    },
    terminal: {
      cursorStyle: theme.cortx?.terminal?.cursorStyle ?? null,
      cursorBlink: theme.cortx?.terminal?.cursorBlink ?? null,
      cursorInactiveStyle: theme.cortx?.terminal?.cursorInactiveStyle ?? null,
      padding: theme.cortx?.terminal?.padding ?? null,
    },
    video: theme.cortx?.video ?? null,
    agentView: { ...(theme.cortx?.agentView ?? {}) },
    tabs: { ...(theme.cortx?.tabs ?? {}) },
    image:
      img && imageUrl
        ? {
            path: img.path,
            url: imageUrl,
            opacity: img.opacity ?? 30,
            blur: theme.cortx?.blur ?? 0,
            fit: theme.cortx?.imageFit ?? 'cover',
            dim: theme.cortx?.imageDim ?? null,
            scale: theme.cortx?.imageScale ?? null,
            area: theme.cortx?.imageArea ?? null,
          }
        : null,
    normal: { ...DEFAULT_NORMAL, ...theme.terminal_colors?.normal },
    bright: { ...DEFAULT_BRIGHT, ...theme.terminal_colors?.bright },
  };
}

/** Fold a generated variant into the draft, keeping the name and wallpaper. */
export function applyGenerated(draft: Draft, gen: Generated): Draft {
  return {
    ...draft,
    background: gen.background,
    foreground: gen.foreground,
    accent: gen.accent,
    details: gen.details,
    detailsAuto: true,
    normal: { ...gen.normal },
    bright: { ...gen.bright },
  };
}

/** `details` as it will be saved: derived from the canvas unless overridden. */
export function resolvedDetails(draft: Draft): 'darker' | 'lighter' {
  if (!draft.detailsAuto) return draft.details;
  const bg = parseHex(draft.background);
  if (!bg) return draft.details;
  return isDarkBackground(bg) ? 'darker' : 'lighter';
}

/**
 * Back to what the backend takes.
 *
 * An empty `cortx` block is sent as `null` rather than as an object of
 * undefineds: the Rust side skips empty extensions when it serialises, and a
 * theme that never asked for a cursor override should not grow a `cortx:` key
 * in its file the first time it is opened in the studio.
 */
export function draftToTheme(draft: Draft): TerminalTheme {
  const w = draft.window;
  const window = {
    opacity: w.opacity ?? undefined,
    effect: w.effect ?? undefined,
    chromeOpacity: w.chromeOpacity ?? undefined,
    chromeBlur: w.chromeBlur ?? undefined,
    chromeMaterial: w.chromeMaterial ?? undefined,
  };
  const tm = draft.terminal;
  const terminal = {
    cursorStyle: tm.cursorStyle ?? undefined,
    cursorBlink: tm.cursorBlink ?? undefined,
    cursorInactiveStyle: tm.cursorInactiveStyle ?? undefined,
    padding: tm.padding ?? undefined,
  };
  const agentView = Object.fromEntries(Object.entries(draft.agentView).filter(([, v]) => v));
  const cortx = {
    cursor: draft.cursor.trim() || undefined,
    selection: draft.selection.trim() || undefined,
    ...Object.fromEntries(EXTRA_COLORS.map((c) => [c.key, draft.extra[c.key].trim() || undefined])),
    blur: draft.image && draft.image.blur > 0 ? draft.image.blur : undefined,
    imageFit: draft.image ? draft.image.fit : undefined,
    imageDim: draft.image?.dim ?? undefined,
    imageScale: draft.image?.scale ?? undefined,
    imageArea: draft.image?.area ?? undefined,
    terminal: Object.values(terminal).some((v) => v !== undefined) ? terminal : undefined,
    video: draft.video?.path?.trim() || draft.video?.youtube?.trim() ? draft.video : undefined,
    window: Object.values(window).some((v) => v !== undefined) ? window : undefined,
    agentView: Object.keys(agentView).length > 0 ? agentView : undefined,
    tabs: draft.tabs.current || draft.tabs.other || draft.tabs.palette?.length ? draft.tabs : undefined,
  };
  const hasCortx = Object.values(cortx).some((v) => v !== undefined);
  return {
    key: draft.key ?? '',
    name: draft.name.trim(),
    background: draft.background,
    accent: draft.accent,
    foreground: draft.foreground,
    details: resolvedDetails(draft),
    background_image: draft.image ? { path: draft.image.path, opacity: draft.image.opacity } : null,
    terminal_colors: { normal: { ...draft.normal }, bright: { ...draft.bright } },
    cortx: hasCortx ? cortx : null,
  };
}

// ---------------------------------------------------------------------------
// Reading a picture
// ---------------------------------------------------------------------------

/** A chosen wallpaper: what to show now, what to save, and its pixels. */
export interface LoadedImage {
  path: string;
  url: string;
  pixels: Uint8ClampedArray;
}

/**
 * Decode an image file into pixels the palette generator can read.
 *
 * Two things happen at once because both need the bytes: a blob URL so the
 * preview can show the picture before it has been copied anywhere, and a
 * downscaled `getImageData` for the palette.
 *
 * The decode is scaled to at most 160 px on the long side. That is not about
 * speed — `quantize` already skips pixels — it is about *what the palette
 * means*: at full size a photograph's palette is dominated by noise and JPEG
 * ringing, while a thumbnail is the colours a person would say the picture
 * is made of.
 */
export async function loadImage(path: string): Promise<LoadedImage> {
  const bytes = await readFile(path);
  // `readFile` hands back a view that may be a slice of a larger buffer;
  // `BlobPart` wants the bytes themselves.
  const blob = new Blob([bytes.slice().buffer as ArrayBuffer]);
  const url = URL.createObjectURL(blob);
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, 160 / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    bitmap.close();
    throw new Error(msg().terminal.theme.studio.cannotDecode);
  }
  ctx.drawImage(bitmap, 0, 0, w, h);
  const pixels = ctx.getImageData(0, 0, w, h).data;
  bitmap.close();
  return { path, url, pixels };
}

/**
 * A frame of a video (a second in, or its middle when shorter), saved as a
 * JPEG in the temporary folder: the poster of a video wallpaper. `null`
 * when the webview cannot draw it (a format it does not play).
 */
export async function captureVideoFrame(path: string): Promise<string | null> {
  const video = document.createElement('video');
  video.muted = true;
  video.preload = 'auto';
  video.crossOrigin = 'anonymous';
  video.src = convertFileSrc(path);
  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => {
        video.currentTime = Math.min(1, (video.duration || 2) / 2);
      };
      video.onseeked = () => resolve();
      video.onerror = () => reject(new Error('unreadable'));
      setTimeout(() => reject(new Error('timeout')), 15_000);
    });
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d')?.drawImage(video, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    if (!blob) return null;
    const name = (path.split(/[\\/]/).pop() ?? 'video').replace(/\.[^.]+$/, '');
    const out = await join(await tempDir(), `cortx-poster-${name}.jpg`);
    await writeFile(out, new Uint8Array(await blob.arrayBuffer()));
    return out;
  } catch {
    return null;
  } finally {
    video.removeAttribute('src');
    video.load();
  }
}

/** CSS for the wallpaper layer of a preview, matching how the window paints it. */
export function wallpaperStyle(image: DraftImage | null): Record<string, string> {
  if (!image) return {};
  // A preview is a small window: tile and centre are shown in proportion
  // (their real size depends on the screen and Settings > Wallpaper > Image size).
  const size =
    image.fit === 'tile'
      ? '25% auto'
      : image.fit === 'center'
        ? '50% auto'
        : image.fit === 'stretch'
          ? '100% 100%'
          : image.fit === 'fit-width'
            ? '100% auto'
            : image.fit === 'fit-height'
              ? 'auto 100%'
              : image.fit;
  return {
    backgroundImage: `url("${image.url}")`,
    backgroundSize: size,
    backgroundPosition: 'center',
    backgroundRepeat: image.fit === 'tile' ? 'repeat' : 'no-repeat',
    opacity: String(Math.max(0, Math.min(100, image.opacity)) / 100),
    filter: image.blur > 0 ? `blur(${image.blur}px)` : 'none',
  };
}
