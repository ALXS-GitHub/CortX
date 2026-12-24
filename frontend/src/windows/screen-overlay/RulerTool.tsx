import { useEffect, useState } from 'react';
import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import { MoveHorizontal, MoveVertical, Plus, SquareDashed, X, type LucideIcon } from 'lucide-react';

import { useT } from '@/i18n';
import { readScreenPrefs, writeScreenPrefs, type RulerPrefs } from '@/lib/screenTools';

import { sizeLabel, spanAt } from './measure';
import type { ToolProps } from './ScreenOverlay';
import { CaptureFailed, FrozenCanvas } from './FrozenScreen';
import { useFrozenScreen } from './useFrozenScreen';

type Mode = RulerPrefs['mode'];

/** A measure, in the screen's pixels (inclusive edges). */
interface Measure {
  mode: Mode;
  left: number;
  top: number;
  right: number;
  bottom: number;
  /** Where it was taken (spacing modes). */
  x: number;
  y: number;
}

const ACCENT = '#22d3ee';

function label(m: Measure): string {
  const w = m.right - m.left + 1;
  const h = m.bottom - m.top + 1;
  if (m.mode === 'horizontal') return `${w} px`;
  if (m.mode === 'vertical') return `${h} px`;
  return sizeLabel(w, h);
}

/**
 * The screen ruler (PowerToys style): over the frozen screen, measure in
 * pixels how far a colour goes from the pointer — between the edges around
 * it — or the size of a box you drag. A click keeps the measure on screen
 * and copies it.
 */
export function RulerTool({ session, onClose }: ToolProps) {
  const t = useT().screen.ruler;
  const close = useT().screen.close;
  const { canvasRef, frame, failed, toFrame } = useFrozenScreen(session);
  const [prefs, setPrefs] = useState(() => readScreenPrefs('ruler'));
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const [pins, setPins] = useState<Measure[]>([]);
  const [copied, setCopied] = useState<string | null>(null);

  const mode = prefs.mode;
  const setMode = (m: Mode) => setPrefs(writeScreenPrefs('ruler', { mode: m }));

  const live: Measure | null = (() => {
    if (!frame || !pointer) return null;
    const p = toFrame(pointer.x, pointer.y);
    if (mode === 'bounds') {
      if (!drag) return null;
      const a = toFrame(drag.x, drag.y);
      return {
        mode,
        left: Math.round(Math.min(a.x, p.x)),
        top: Math.round(Math.min(a.y, p.y)),
        right: Math.round(Math.max(a.x, p.x)) - 1,
        bottom: Math.round(Math.max(a.y, p.y)) - 1,
        x: 0,
        y: 0,
      };
    }
    const s = spanAt(frame, p.x - 0.5, p.y - 0.5, prefs.tolerance);
    return { mode, ...s };
  })();

  const keep = async (m: Measure) => {
    setPins((list) => [...list, m]);
    const text = label(m);
    try {
      await writeText(text);
      setCopied(text);
      window.setTimeout(() => setCopied(null), 1200);
    } catch {
      // The measure stays on screen anyway.
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === '1') setMode('spacing');
      else if (e.key === '2') setMode('horizontal');
      else if (e.key === '3') setMode('vertical');
      else if (e.key === '4') setMode('bounds');
      else if (e.key === 'Backspace' || e.key === 'Delete') setPins((p) => p.slice(0, -1));
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && live) void keep(live);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (failed) return <CaptureFailed reason={failed} onClose={onClose} />;

  const sx = frame ? frame.width / window.innerWidth : 1;
  const sy = frame ? frame.height / window.innerHeight : 1;

  const draw = (m: Measure, key: string, faded = false) => {
    const L = m.left / sx;
    const T = m.top / sy;
    const R = (m.right + 1) / sx;
    const B = (m.bottom + 1) / sy;
    const X = (m.x + 0.5) / sx;
    const Y = (m.y + 0.5) / sy;
    const opacity = faded ? 0.75 : 1;
    const text = label(m);
    let lx = X + 12;
    let ly = Y + 12;
    if (m.mode === 'bounds') {
      lx = (L + R) / 2;
      ly = B + 10;
    }
    return (
      <g key={key} opacity={opacity}>
        {m.mode === 'bounds' && (
          <rect x={L} y={T} width={R - L} height={B - T} fill="rgba(34,211,238,0.12)" stroke={ACCENT} strokeWidth={1.5} />
        )}
        {(m.mode === 'spacing' || m.mode === 'horizontal') && (
          <>
            <line x1={L} y1={Y} x2={R} y2={Y} stroke={ACCENT} strokeWidth={1.5} />
            <line x1={L} y1={Y - 6} x2={L} y2={Y + 6} stroke={ACCENT} strokeWidth={1.5} />
            <line x1={R} y1={Y - 6} x2={R} y2={Y + 6} stroke={ACCENT} strokeWidth={1.5} />
          </>
        )}
        {(m.mode === 'spacing' || m.mode === 'vertical') && (
          <>
            <line x1={X} y1={T} x2={X} y2={B} stroke={ACCENT} strokeWidth={1.5} />
            <line x1={X - 6} y1={T} x2={X + 6} y2={T} stroke={ACCENT} strokeWidth={1.5} />
            <line x1={X - 6} y1={B} x2={X + 6} y2={B} stroke={ACCENT} strokeWidth={1.5} />
          </>
        )}
        <foreignObject
          x={m.mode === 'bounds' ? lx - 60 : Math.min(lx, window.innerWidth - 130)}
          y={Math.min(ly, window.innerHeight - 34)}
          width={120}
          height={30}
        >
          <div className={m.mode === 'bounds' ? 'flex justify-center' : ''}>
            <span className="screen-glass inline-block rounded-md px-1.5 py-0.5 font-mono text-[12px] whitespace-nowrap">{text}</span>
          </div>
        </foreignObject>
      </g>
    );
  };

  const modeButton = (m: Mode, Icon: LucideIcon, key: string) => (
    <button
      type="button"
      className="screen-btn !w-auto gap-1.5 px-2.5 text-xs"
      style={{ display: 'flex' }}
      aria-pressed={mode === m}
      title={`${t.modes[m]} (${key})`}
      onClick={() => setMode(m)}
    >
      <Icon size={15} />
      {t.modes[m]}
    </button>
  );

  return (
    <div
      className="fixed inset-0"
      style={{ cursor: 'crosshair' }}
      onPointerMove={(e) => setPointer({ x: e.clientX, y: e.clientY })}
      onPointerDown={(e) => {
        if (e.button === 2) return onClose();
        if (e.button !== 0) return;
        if (mode === 'bounds') {
          setDrag({ x: e.clientX, y: e.clientY });
          e.currentTarget.setPointerCapture(e.pointerId);
        } else if (live) void keep(live);
      }}
      onPointerUp={() => {
        if (mode === 'bounds' && drag) {
          if (live && live.right - live.left > 1 && live.bottom - live.top > 1) void keep(live);
          setDrag(null);
        }
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <FrozenCanvas canvasRef={canvasRef} />
      <svg className="pointer-events-none absolute inset-0 size-full">
        {pins.map((m, i) => draw(m, `pin-${i}`, true))}
        {live && draw(live, 'live')}
      </svg>

      <div
        className="screen-glass absolute top-4 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-2xl p-1.5"
        onPointerDown={(e) => e.stopPropagation()}
      >
        {modeButton('spacing', Plus, '1')}
        {modeButton('horizontal', MoveHorizontal, '2')}
        {modeButton('vertical', MoveVertical, '3')}
        {modeButton('bounds', SquareDashed, '4')}
        <span className="screen-sep" />
        <button type="button" className="screen-btn" title={`${close} (Esc)`} aria-label={close} onClick={onClose}>
          <X size={17} />
        </button>
      </div>

      <div className="screen-glass pointer-events-none absolute bottom-5 left-1/2 -translate-x-1/2 rounded-xl px-3 py-2 text-xs text-zinc-300">
        {copied ? t.copied(copied) : mode === 'bounds' ? t.hintBounds : t.hint}
      </div>
    </div>
  );
}
