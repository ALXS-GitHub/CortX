import { useEffect, useState } from 'react';
import { getStroke } from 'perfect-freehand';
import { Eraser, Lock, LockOpen, Undo2, X } from 'lucide-react';

import { useT } from '@/i18n';
import { readScreenPrefs, writeScreenPrefs } from '@/lib/screenTools';

import { CaptureFailed, FrozenCanvas } from './FrozenScreen';
import { mod, typing } from './overlayUtils';
import type { ToolProps } from './ScreenOverlay';
import { useFrozenScreen } from './useFrozenScreen';

const MIN = 1;
const MAX = 12;
const COLORS = ['#ef4444', '#facc15', '#22c55e', '#3b82f6', '#ffffff', '#18181b'];
const COLOR_KEYS: Record<string, string> = { r: '#ef4444', y: '#facc15', g: '#22c55e', b: '#3b82f6', w: '#ffffff', k: '#18181b' };
/** Ink width on screen, whatever the zoom. */
const INK = 5;

interface Stroke {
  color: string;
  /** In the screen's own coordinates (unzoomed CSS pixels). */
  width: number;
  points: [number, number, number][];
}

/** What part of the screen is shown: a point `c` of it is at `(c - o) × z`. */
interface View {
  z: number;
  ox: number;
  oy: number;
}

const clampView = (v: View, W: number, H: number): View => ({
  z: v.z,
  ox: Math.max(0, Math.min(W - W / v.z, v.ox)),
  oy: Math.max(0, Math.min(H - H / v.z, v.oy)),
});

/** Following the pointer: the point under it stays under it, so the edges are in reach. */
const followView = (z: number, p: { x: number; y: number }): View => ({ z, ox: p.x * (1 - 1 / z), oy: p.y * (1 - 1 / z) });

function strokePath(s: Stroke): string {
  const outline = getStroke(s.points, { size: s.width, thinning: 0.45, smoothing: 0.6, streamline: 0.45, simulatePressure: s.points.every((p) => p[2] === 0.5) });
  if (outline.length < 2) {
    const [x, y] = s.points[0] ?? [0, 0];
    const r = s.width / 2;
    return `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
  }
  return outline.reduce((d, [x, y], i) => `${d}${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`, '') + 'Z';
}

/**
 * The presentation zoom (as ZoomIt): a still of the screen, magnified
 * around the pointer and following it. The wheel zooms in and out; a click
 * (or Space) holds the view still to draw on it, and again lets it follow.
 */
export function ZoomTool({ session, onClose }: ToolProps) {
  const t = useT().screen;
  const { canvasRef, frame, failed } = useFrozenScreen(session);
  const W = window.innerWidth;
  const H = window.innerHeight;
  const [prefs] = useState(() => readScreenPrefs('zoom'));
  const [view, setView] = useState<View>(() => followView(prefs.start, { x: W / 2, y: H / 2 }));
  const [locked, setLocked] = useState(false);
  const [color, setColor] = useState(prefs.color);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [drawing, setDrawing] = useState<Stroke | null>(null);
  const [pointer, setPointer] = useState({ x: W / 2, y: H / 2 });
  const [bar, setBar] = useState(true);

  const toContent = (s: { x: number; y: number }, v = view) => ({ x: s.x / v.z + v.ox, y: s.y / v.z + v.oy });

  /** Zoom by `factor`, keeping the point under the pointer where it is. */
  const zoomBy = (factor: number, at = pointer) => {
    const z = Math.max(MIN, Math.min(MAX, view.z * factor));
    if (z === view.z) return;
    if (!locked) {
      setView(followView(z, at));
      return;
    }
    const c = toContent(at);
    setView(clampView({ z, ox: c.x - at.x / z, oy: c.y - at.y / z }, W, H));
  };

  const pickColor = (c: string) => {
    setColor(c);
    writeScreenPrefs('zoom', { color: c });
  };

  const toggleLock = () => {
    if (locked) setView(followView(view.z, pointer));
    setLocked(!locked);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e)) return;
      const k = e.key.toLowerCase();
      if (e.key === 'Escape') onClose();
      else if (e.key === ' ') toggleLock();
      else if (e.key === '+' || e.key === '=') zoomBy(1.25);
      else if (e.key === '-' || e.key === '_') zoomBy(0.8);
      else if (e.key === '0') setView(locked ? clampView({ ...view, z: prefs.start }, W, H) : followView(prefs.start, pointer));
      else if (mod(e) && k === 'z') setStrokes((s) => s.slice(0, -1));
      else if (!mod(e) && k === 'e') setStrokes([]);
      else if (!mod(e) && k === 'h') setBar((b) => !b);
      else if (!mod(e) && COLOR_KEYS[k]) pickColor(COLOR_KEYS[k]);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15, { x: e.clientX, y: e.clientY });
    };
    window.addEventListener('wheel', onWheel, { passive: false });
    return () => window.removeEventListener('wheel', onWheel);
  });

  if (failed) return <CaptureFailed reason={failed} onClose={onClose} />;

  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button === 2) {
      if (locked) toggleLock();
      else onClose();
      return;
    }
    if (e.button !== 0) return;
    if (!locked) {
      setLocked(true);
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    const c = toContent({ x: e.clientX, y: e.clientY });
    const pressure = e.pointerType === 'pen' ? e.pressure : 0.5;
    setDrawing({ color, width: INK / view.z, points: [[c.x, c.y, pressure]] });
  };

  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = { x: e.clientX, y: e.clientY };
    setPointer(p);
    if (!locked) {
      setView(followView(view.z, p));
      return;
    }
    if (drawing) {
      const c = toContent(p);
      const pressure = e.pointerType === 'pen' ? e.pressure : 0.5;
      setDrawing({ ...drawing, points: [...drawing.points, [c.x, c.y, pressure]] });
    }
  };

  const onUp = () => {
    if (!drawing) return;
    setStrokes((s) => [...s, drawing]);
    setDrawing(null);
  };

  const shown = drawing ? [...strokes, drawing] : strokes;

  return (
    <div
      className="fixed inset-0 overflow-hidden bg-black"
      style={{ cursor: locked ? 'crosshair' : 'default' }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div
        className="absolute top-0 left-0"
        style={{
          width: W,
          height: H,
          transformOrigin: '0 0',
          transform: `translate(${-view.ox * view.z}px, ${-view.oy * view.z}px) scale(${view.z})`,
          transition: drawing ? undefined : 'transform 70ms ease-out',
          visibility: frame ? 'visible' : 'hidden',
        }}
      >
        <FrozenCanvas canvasRef={canvasRef} smooth />
        <svg className="pointer-events-none absolute inset-0 size-full" viewBox={`0 0 ${W} ${H}`}>
          {shown.map((s, i) => (
            <path key={i} d={strokePath(s)} fill={s.color} />
          ))}
        </svg>
      </div>

      {bar && (
        <div
          className="screen-glass absolute bottom-5 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-xl p-1 text-xs text-zinc-300"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <span className="w-12 text-center font-mono text-[12px] text-zinc-100">{`${(Math.round(view.z * 10) / 10).toLocaleString(document.documentElement.lang || undefined)}×`}</span>
          <button
            type="button"
            className="screen-btn"
            aria-pressed={locked}
            title={`${locked ? t.zoom.follow : t.zoom.hold} (Space)`}
            aria-label={locked ? t.zoom.follow : t.zoom.hold}
            onClick={toggleLock}
          >
            {locked ? <Lock size={15} /> : <LockOpen size={15} />}
          </button>
          <span className="screen-sep" />
          {COLORS.map((c) => (
            <button
              key={c}
              type="button"
              className="screen-btn !w-7"
              aria-pressed={c === color}
              aria-label={c}
              onClick={() => pickColor(c)}
            >
              <span className="size-3.5 rounded-full border border-white/30" style={{ background: c }} />
            </button>
          ))}
          <span className="screen-sep" />
          <button type="button" className="screen-btn" title={`${t.draw.undo} (Ctrl+Z)`} aria-label={t.draw.undo} disabled={!strokes.length} onClick={() => setStrokes((s) => s.slice(0, -1))}>
            <Undo2 size={15} />
          </button>
          <button type="button" className="screen-btn" title={`${t.draw.clear} (E)`} aria-label={t.draw.clear} disabled={!strokes.length} onClick={() => setStrokes([])}>
            <Eraser size={15} />
          </button>
          <span className="max-w-[28rem] truncate px-2">{locked ? t.zoom.hintHeld : t.zoom.hint}</span>
          <button type="button" className="screen-btn" title={`${t.close} (Esc)`} aria-label={t.close} onClick={onClose}>
            <X size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
