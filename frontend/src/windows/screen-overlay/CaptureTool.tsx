import { useEffect, useState } from 'react';
import { Copy, Download, Maximize, X } from 'lucide-react';

import { useT } from '@/i18n';
import { copyPngToClipboard, notifyMain, readScreenPrefs } from '@/lib/screenTools';

import { sizeLabel } from './measure';
import { canvasToPng, frameCanvas, mod, saveCapture, VEIL } from './overlayUtils';
import type { ToolProps } from './ScreenOverlay';
import { CaptureFailed, FrozenCanvas } from './FrozenScreen';
import { FreezeButton } from './ScreenButtons';
import { useFrozenScreen } from './useFrozenScreen';

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

type Handle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
const HANDLES: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

const norm = (a: { x: number; y: number }, b: { x: number; y: number }): Rect => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  w: Math.abs(b.x - a.x),
  h: Math.abs(b.y - a.y),
});

/**
 * The region capture: drag a box over the screen, adjust it, then copy it
 * as an image or save it as a PNG (Pictures/CortX by default). Live, the
 * image is the screen at that last moment, not as the tool opened.
 */
export function CaptureTool({ session, onClose }: ToolProps) {
  const t = useT().screen;
  const { canvasRef, frame, live, canLive, failed, freeze, thaw } = useFrozenScreen(session);
  const [sel, setSel] = useState<Rect | null>(null);
  const [drag, setDrag] = useState<
    { kind: 'new'; from: { x: number; y: number } } | { kind: 'move'; from: { x: number; y: number }; start: Rect } | { kind: Handle; start: Rect } | null
  >(null);
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const W = window.innerWidth;
  const H = window.innerHeight;

  const crop = async (r: Rect): Promise<Uint8Array | null> => {
    const shot = live ? await freeze() : frame;
    if (!shot) return null;
    const sx = shot.width / W;
    const sy = shot.height / H;
    return canvasToPng(frameCanvas(shot, { x: r.x * sx, y: r.y * sy, w: r.w * sx, h: r.h * sy }));
  };

  const fail = (e: unknown) => {
    setFlash(t.errors.failed(String(e)));
    setBusy(false);
  };

  const finish = async (how: 'copy' | 'save' | 'both', r: Rect | null = sel) => {
    const region = r ?? { x: 0, y: 0, w: W, h: H };
    if (busy || region.w < 2 || region.h < 2) return;
    setBusy(true);
    const png = await crop(region).catch(() => null);
    if (!png) return fail('empty');
    try {
      if (how !== 'save') await copyPngToClipboard(png);
      if (how !== 'copy') {
        const path = await saveCapture(png);
        void notifyMain('capture', path);
      }
    } catch (e) {
      return fail(e);
    }
    setFlash(how === 'copy' ? t.capture.copied : t.capture.saved);
    window.setTimeout(onClose, 450);
  };

  const toggleLive = () => void (live ? freeze() : thaw());

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const step = e.shiftKey ? 10 : 1;
      if (e.key === 'Escape') {
        if (sel) setSel(null);
        else onClose();
      } else if (e.key === 'Enter') void finish(readScreenPrefs('capture').action);
      else if (!mod(e) && e.key.toLowerCase() === 'f' && canLive) toggleLive();
      else if (mod(e) && e.key.toLowerCase() === 'c') void finish('copy');
      else if (mod(e) && e.key.toLowerCase() === 's') void finish('save');
      else if (sel && e.key.startsWith('Arrow')) {
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        setSel({ ...sel, x: Math.max(0, Math.min(W - sel.w, sel.x + dx)), y: Math.max(0, Math.min(H - sel.h, sel.y + dy)) });
      } else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (failed) return <CaptureFailed reason={failed} onClose={onClose} />;

  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button === 2) {
      if (sel) setSel(null);
      else onClose();
      return;
    }
    if (e.button !== 0) return;
    const p = { x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
    if (sel && p.x >= sel.x && p.x <= sel.x + sel.w && p.y >= sel.y && p.y <= sel.y + sel.h) {
      setDrag({ kind: 'move', from: p, start: sel });
    } else {
      setDrag({ kind: 'new', from: p });
      setSel({ x: p.x, y: p.y, w: 0, h: 0 });
    }
  };

  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = { x: Math.max(0, Math.min(W, e.clientX)), y: Math.max(0, Math.min(H, e.clientY)) };
    setPointer(p);
    if (!drag) return;
    if (drag.kind === 'new') setSel(norm(drag.from, p));
    else if (drag.kind === 'move') {
      const s = drag.start;
      setSel({
        ...s,
        x: Math.max(0, Math.min(W - s.w, s.x + p.x - drag.from.x)),
        y: Math.max(0, Math.min(H - s.h, s.y + p.y - drag.from.y)),
      });
    } else {
      const s = drag.start;
      let { x: l, y: tp } = s;
      let r = s.x + s.w;
      let b = s.y + s.h;
      if (drag.kind.includes('w')) l = p.x;
      if (drag.kind.includes('e')) r = p.x;
      if (drag.kind.includes('n')) tp = p.y;
      if (drag.kind.includes('s')) b = p.y;
      setSel(norm({ x: l, y: tp }, { x: r, y: b }));
    }
  };

  const onUp = () => {
    if (drag?.kind === 'new' && sel && (sel.w < 3 || sel.h < 3)) setSel(null);
    setDrag(null);
  };

  const sx = (frame?.width ?? session.width) / W;
  const sy = (frame?.height ?? session.height) / H;
  const barBelow = sel ? sel.y + sel.h + 52 < H : true;

  return (
    <div
      className="fixed inset-0"
      style={{ cursor: drag?.kind === 'move' ? 'grabbing' : 'crosshair', background: VEIL }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onDoubleClick={() => void finish(readScreenPrefs('capture').action, sel)}
      onContextMenu={(e) => e.preventDefault()}
    >
      <FrozenCanvas canvasRef={canvasRef} />
      <svg className="pointer-events-none absolute inset-0 size-full">
        <path
          fillRule="evenodd"
          fill="rgba(0,0,0,0.45)"
          d={`M0 0H${W}V${H}H0Z${sel ? `M${sel.x} ${sel.y}h${sel.w}v${sel.h}h${-sel.w}Z` : ''}`}
        />
        {!sel && pointer && (
          <>
            <line x1={pointer.x} y1={0} x2={pointer.x} y2={H} stroke="rgba(255,255,255,0.55)" strokeDasharray="4 4" />
            <line x1={0} y1={pointer.y} x2={W} y2={pointer.y} stroke="rgba(255,255,255,0.55)" strokeDasharray="4 4" />
          </>
        )}
        {sel && <rect x={sel.x} y={sel.y} width={sel.w} height={sel.h} fill="none" stroke="#fff" strokeWidth={1.5} />}
      </svg>

      {sel && sel.w > 0 && (
        <>
          <div
            className="screen-glass pointer-events-none absolute rounded-md px-1.5 py-0.5 font-mono text-[12px]"
            style={{ left: sel.x, top: sel.y > 28 ? sel.y - 26 : sel.y + 4 }}
          >
            {sizeLabel(sel.w * sx, sel.h * sy)}
          </div>
          {!drag &&
            HANDLES.map((h) => {
              const hx = h.includes('w') ? sel.x : h.includes('e') ? sel.x + sel.w : sel.x + sel.w / 2;
              const hy = h.includes('n') ? sel.y : h.includes('s') ? sel.y + sel.h : sel.y + sel.h / 2;
              return (
                <div
                  key={h}
                  className="absolute size-2.5 rounded-sm border border-black/50 bg-white"
                  style={{ left: hx - 5, top: hy - 5, cursor: `${h}-resize` }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    e.currentTarget.parentElement?.setPointerCapture(e.pointerId);
                    setDrag({ kind: h, start: sel });
                  }}
                />
              );
            })}
          {!drag && (
            <div
              className="screen-glass absolute flex items-center gap-1 rounded-xl p-1"
              style={{
                left: Math.max(8, Math.min(W - 330, sel.x + sel.w - 320)),
                top: barBelow ? sel.y + sel.h + 8 : Math.max(8, sel.y - 48),
              }}
              onPointerDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
            >
              <button type="button" className="screen-btn !w-auto gap-1.5 px-2.5 text-xs" style={{ display: 'flex' }} onClick={() => void finish('copy')} disabled={busy}>
                <Copy size={15} />
                {t.capture.copy}
              </button>
              <button type="button" className="screen-btn !w-auto gap-1.5 px-2.5 text-xs" style={{ display: 'flex' }} onClick={() => void finish('save')} disabled={busy}>
                <Download size={15} />
                {t.capture.save}
              </button>
              <button type="button" className="screen-btn !w-auto gap-1.5 px-2.5 text-xs" style={{ display: 'flex' }} onClick={() => void finish('both')} disabled={busy}>
                {t.capture.both}
              </button>
              <span className="screen-sep" />
              <button type="button" className="screen-btn" title={`${t.close} (Esc)`} aria-label={t.close} onClick={onClose}>
                <X size={16} />
              </button>
            </div>
          )}
        </>
      )}

      {!sel && (
        <div
          className="screen-glass absolute bottom-5 left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-xl px-3 py-2 text-xs text-zinc-300"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <span>{t.capture.hint}</span>
          <button type="button" className="screen-btn !h-7 !w-auto gap-1.5 px-2 text-xs" style={{ display: 'flex' }} onClick={() => void finish(readScreenPrefs('capture').action, null)}>
            <Maximize size={14} />
            {t.capture.fullScreen}
          </button>
          <FreezeButton live={live} canLive={canLive} onToggle={toggleLive} label />
          <button type="button" className="screen-btn !h-7 !w-7" title={`${t.close} (Esc)`} aria-label={t.close} onClick={onClose}>
            <X size={14} />
          </button>
        </div>
      )}

      {flash && (
        <div className="screen-glass pointer-events-none absolute top-6 left-1/2 -translate-x-1/2 rounded-xl px-3 py-1.5 text-sm">{flash}</div>
      )}
    </div>
  );
}
