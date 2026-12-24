import { join } from '@tauri-apps/api/path';
import { mkdir, writeFile } from '@tauri-apps/plugin-fs';

import { captureFileName, defaultCaptureFolder, readScreenPrefs, type ScreenFrame } from '@/lib/screenTools';

/** A canvas as PNG bytes. */
export function canvasToPng(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('empty image'));
        return;
      }
      blob.arrayBuffer().then((b) => resolve(new Uint8Array(b)), reject);
    }, 'image/png');
  });
}

/** A frame (or a region of it, in its pixels) on a canvas of its own. */
export function frameCanvas(frame: ScreenFrame, region?: { x: number; y: number; w: number; h: number }): HTMLCanvasElement {
  const r = region ?? { x: 0, y: 0, w: frame.width, h: frame.height };
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(r.w));
  canvas.height = Math.max(1, Math.round(r.h));
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.putImageData(new ImageData(frame.data, frame.width, frame.height), -Math.round(r.x), -Math.round(r.y));
  }
  return canvas;
}

/** Saves a capture in the chosen folder (Pictures/CortX by default); returns its path. */
export async function saveCapture(png: Uint8Array): Promise<string> {
  const folder = readScreenPrefs('capture').folder || (await defaultCaptureFolder());
  await mkdir(folder, { recursive: true }).catch(() => {});
  const path = await join(folder, captureFileName());
  await writeFile(path, png);
  return path;
}

/** A hair of colour: a fully clear pixel lets the clicks through on some
 *  systems, and nothing shows of this one. */
export const VEIL = 'rgba(0,0,0,0.004)';

/** Is a text field being typed in (its keys are its own)? */
export const typing = (e: KeyboardEvent) =>
  e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement;

/** Cmd on a Mac, Ctrl elsewhere. */
export const mod = (e: KeyboardEvent | React.KeyboardEvent) => e.metaKey || e.ctrlKey;
