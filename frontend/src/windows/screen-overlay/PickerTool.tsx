import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { writeText } from '@tauri-apps/plugin-clipboard-manager';

import { formatHex, type Rgb } from '@/components/utilities/lib/color';
import { useT } from '@/i18n';
import { COLOR_FORMATS, notifyMain, readScreenPrefs, rememberColor, writeScreenPrefs } from '@/lib/screenTools';

import { formatColor } from './colorFormat';
import { pixelAt, toHex } from './measure';
import type { ToolProps } from './ScreenOverlay';
import { CaptureFailed, FrozenCanvas } from './FrozenScreen';
import { useFrozenScreen } from './useFrozenScreen';

const LENS = 150;

/**
 * The colour picker (PowerToys style): a magnifier follows the pointer over
 * the frozen screen; a click copies the colour under it in the chosen
 * format and keeps it in the history.
 */
export function PickerTool({ session, onClose }: ToolProps) {
  const t = useT().screen;
  const { canvasRef, frame, failed, toFrame } = useFrozenScreen(session);
  const lensRef = useRef<HTMLCanvasElement>(null);
  const [prefs, setPrefs] = useState(() => readScreenPrefs('picker'));
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);
  // Arrow keys move the point by one screen pixel from the pointer.
  const [nudge, setNudge] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(10);
  const [copied, setCopied] = useState<string | null>(null);

  const at = pointer && frame ? toFrame(pointer.x, pointer.y) : null;
  const fx = at ? Math.round(at.x - 0.5) + nudge.x : 0;
  const fy = at ? Math.round(at.y - 0.5) + nudge.y : 0;
  const px = frame && at ? pixelAt(frame, fx, fy) : null;
  const rgb: Rgb | null = px ? { ...px, a: 1 } : null;
  const value = rgb ? formatColor(rgb, prefs.format, prefs.uppercase) : '';

  useLayoutEffect(() => {
    const lens = lensRef.current;
    const source = canvasRef.current;
    const ctx = lens?.getContext('2d');
    if (!lens || !source || !ctx || !frame || !at) return;
    const dpr = window.devicePixelRatio || 1;
    lens.width = LENS * dpr;
    lens.height = LENS * dpr;
    const cells = Math.max(5, Math.round(LENS / zoom) | 1);
    const cell = (LENS * dpr) / cells;
    const half = Math.floor(cells / 2);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, lens.width, lens.height);
    ctx.drawImage(source, fx - half, fy - half, cells, cells, 0, 0, lens.width, lens.height);
    ctx.strokeStyle = 'rgba(0,0,0,0.18)';
    ctx.lineWidth = 1;
    for (let i = 1; i < cells; i += 1) {
      ctx.beginPath();
      ctx.moveTo(i * cell, 0);
      ctx.lineTo(i * cell, lens.height);
      ctx.moveTo(0, i * cell);
      ctx.lineTo(lens.width, i * cell);
      ctx.stroke();
    }
    ctx.lineWidth = 2 * dpr;
    ctx.strokeStyle = '#000';
    ctx.strokeRect(half * cell, half * cell, cell, cell);
    ctx.lineWidth = 1 * dpr;
    ctx.strokeStyle = '#fff';
    ctx.strokeRect(half * cell + dpr, half * cell + dpr, cell - 2 * dpr, cell - 2 * dpr);
  });

  const pick = async (keepOpen: boolean) => {
    if (!rgb || !px) return;
    try {
      await writeText(value);
    } catch {
      // The value still shows; the history keeps it.
    }
    const history = rememberColor(toHex(px));
    setPrefs((p) => ({ ...p, history }));
    void notifyMain('color', toHex(px));
    setCopied(value);
    if (!keepOpen) window.setTimeout(onClose, 380);
    else window.setTimeout(() => setCopied(null), 900);
  };

  const cycleFormat = (step: number) => {
    const i = COLOR_FORMATS.indexOf(prefs.format);
    const format = COLOR_FORMATS[(i + step + COLOR_FORMATS.length) % COLOR_FORMATS.length];
    setPrefs(writeScreenPrefs('picker', { format }));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const step = e.shiftKey ? 10 : 1;
      if (e.key === 'Escape') onClose();
      else if (e.key === 'Enter' || e.key === ' ') void pick(e.shiftKey);
      else if (e.key === 'Tab') {
        e.preventDefault();
        cycleFormat(e.shiftKey ? -1 : 1);
      } else if (e.key === 'ArrowLeft') setNudge((n) => ({ ...n, x: n.x - step }));
      else if (e.key === 'ArrowRight') setNudge((n) => ({ ...n, x: n.x + step }));
      else if (e.key === 'ArrowUp') setNudge((n) => ({ ...n, y: n.y - step }));
      else if (e.key === 'ArrowDown') setNudge((n) => ({ ...n, y: n.y + step }));
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (failed) return <CaptureFailed reason={failed} onClose={onClose} />;

  // The lens sits below right of the point, flipped near the edges.
  const lx = pointer ? (pointer.x + 24 + LENS > window.innerWidth ? pointer.x - 24 - LENS : pointer.x + 24) : 0;
  const ly = pointer ? (pointer.y + 24 + LENS + 70 > window.innerHeight ? pointer.y - 24 - LENS - 70 : pointer.y + 24) : 0;

  return (
    <div
      className="fixed inset-0"
      style={{ cursor: 'crosshair' }}
      onPointerMove={(e) => {
        setPointer({ x: e.clientX, y: e.clientY });
        setNudge({ x: 0, y: 0 });
      }}
      onPointerDown={(e) => {
        if (e.button === 2) onClose();
        else if (e.button === 0) void pick(e.shiftKey);
      }}
      onContextMenu={(e) => e.preventDefault()}
      onWheel={(e) => setZoom((z) => Math.max(4, Math.min(30, z + (e.deltaY < 0 ? 2 : -2))))}
    >
      <FrozenCanvas canvasRef={canvasRef} />
      {pointer && frame && (
        <div className="pointer-events-none absolute" style={{ left: lx, top: ly }}>
          <canvas
            ref={lensRef}
            className="rounded-full shadow-2xl"
            style={{ width: LENS, height: LENS, border: '3px solid white', outline: '1px solid rgba(0,0,0,0.5)' }}
          />
          <div className="screen-glass mt-2 flex items-center gap-2 rounded-xl px-2.5 py-1.5">
            <span className="size-5 shrink-0 rounded-md ring-1 ring-white/30" style={{ background: rgb ? formatHex(rgb) : 'transparent' }} />
            <span className="font-mono text-[13px] whitespace-nowrap">{copied ? t.picker.copied(copied) : value}</span>
          </div>
        </div>
      )}
      <div className="screen-glass pointer-events-none absolute bottom-5 left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-xl px-3 py-2 text-xs text-zinc-300">
        <span className="font-medium text-zinc-100">{t.picker.format}: {prefs.format.toUpperCase()}</span>
        <span>{t.picker.hint}</span>
        {prefs.history.length > 0 && (
          <span className="flex items-center gap-1">
            {prefs.history.slice(0, 8).map((h) => (
              <span key={h} className="size-3.5 rounded-sm ring-1 ring-white/25" style={{ background: h }} />
            ))}
          </span>
        )}
      </div>
    </div>
  );
}
