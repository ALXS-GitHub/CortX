/**
 * The image viewer's state and the helpers the agent view's images share
 * (ticket CORT-62); the components are in `AgentImages.tsx`.
 */
import { createContext } from 'react';
import { create } from 'zustand';
import { readFile, stat } from '@tauri-apps/plugin-fs';
import type { AgentImage } from '@/types';

export interface ViewerImage {
  src: string;
  alt?: string;
}

interface LightboxState {
  images: ViewerImage[];
  index: number;
  /** Quotes the image shown in the composer of the view it was opened from ("Reply"). */
  onQuote: ((image: ViewerImage) => void) | null;
  open: (images: ViewerImage[], index: number, onQuote?: ((image: ViewerImage) => void) | null) => void;
  close: () => void;
  step: (delta: number) => void;
}

export const useLightbox = create<LightboxState>()((set) => ({
  images: [],
  index: 0,
  onQuote: null,
  open: (images, index, onQuote) => set({ images, index, onQuote: onQuote ?? null }),
  close: () => set({ images: [], index: 0, onQuote: null }),
  step: (delta) => set((s) => (s.images.length ? { index: (s.index + delta + s.images.length) % s.images.length } : s)),
}));

export function dataUrl(image: AgentImage): string {
  return `data:${image.mediaType};base64,${image.data}`;
}

/**
 * "Reply" on an image of the conversation (one you sent, one Claude read or
 * made): the agent view puts it in its composer, quoted. Unset outside an
 * agent view: no Reply button.
 */
export const QuoteImageContext = createContext<((image: ViewerImage) => void) | null>(null);

/** The directory relative image paths are read from (the agent's cwd). */
/** The pane a conversation is in (its terminal's id). */
export const AgentPaneContext = createContext<string>('');
export const AgentCwdContext = createContext<string>('');

/** Each file read, with the modification time it had then. */
const localUrls = new Map<string, { mtime: number | null; url: Promise<string> }>();

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp' };

/**
 * A local image file as a blob URL, read again only once the file has
 * changed: an image or a GIF Claude writes over shows its latest version,
 * not the one first read (its modification time tells; unknown, the copy
 * read is kept).
 */
export async function imageFileUrl(path: string): Promise<string> {
  const mtime = await stat(path)
    .then((info) => info.mtime?.getTime() ?? null)
    .catch(() => null);
  const hit = localUrls.get(path);
  if (hit && (mtime === null || hit.mtime === mtime)) return hit.url;
  const url = readFile(path).then((bytes) => {
    const type = MIME[path.split('.').pop()?.toLowerCase() ?? ''] ?? 'image/png';
    return URL.createObjectURL(new Blob([bytes], { type }));
  });
  url.catch(() => {
    if (localUrls.get(path)?.url === url) localUrls.delete(path);
  });
  localUrls.set(path, { mtime, url });
  return url;
}

/**
 * When the images shown should look at their files again: after each turn
 * of an agent (it may have written over one) and when the window comes back
 * to the front (something else may have). The components showing a local
 * image re-read it on each tick — at the cost of one `stat` when nothing changed.
 */
export const useImageRefresh = create<{ tick: number; bump: () => void }>()((set) => ({
  tick: 0,
  bump: () => set((s) => ({ tick: s.tick + 1 })),
}));
if (typeof window !== 'undefined') window.addEventListener('focus', () => useImageRefresh.getState().bump());
