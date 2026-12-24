import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import {
  ChevronsLeft,
  ChevronsRight,
  Circle,
  Copy,
  Download,
  Eraser,
  Eye,
  EyeOff,
  GripVertical,
  Highlighter,
  Minus,
  MousePointer2,
  MoveUpRight,
  PenLine,
  Presentation,
  Redo2,
  Square,
  Trash2,
  Type,
  Undo2,
  X,
  Zap,
  type LucideIcon,
} from 'lucide-react';

import { useT } from '@/i18n';
import { captureBelow, copyPngToClipboard, notifyMain, readScreenPrefs, setPassthrough, writeScreenPrefs } from '@/lib/screenTools';

import { constrain, fontFor, hits, isFreehand, laserAlpha, paint, widthFor, type InkTool, type Point, type Shape } from './ink';
import { FrozenCanvas } from './FrozenScreen';
import { canvasToPng, frameCanvas, mod, saveCapture, typing, VEIL } from './overlayUtils';
import { FreezeButton } from './ScreenButtons';
import type { ToolProps } from './ScreenOverlay';
import { useFrozenScreen } from './useFrozenScreen';

type Mode = InkTool | 'mouse' | 'eraser';
type Board = 'none' | 'white' | 'black';

const COLORS = ['#ef4444', '#f97316', '#facc15', '#22c55e', '#3b82f6', '#a855f7', '#ffffff', '#18181b'];
const ERASER_RADIUS = 14;

/** Keys of the tools (with nothing held). */
const KEYS: Record<string, Mode> = {
  m: 'mouse',
  p: 'pen',
  h: 'highlighter',
  l: 'laser',
  i: 'line',
  a: 'arrow',
  r: 'rect',
  o: 'ellipse',
  t: 'text',
  e: 'eraser',
};

function cursorFor(mode: Mode, color: string, width: number): string {
  if (mode === 'eraser') {
    const d = ERASER_RADIUS * 2 + 4;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${d}" height="${d}"><circle cx="${d / 2}" cy="${d / 2}" r="${ERASER_RADIUS}" fill="rgba(255,255,255,0.25)" stroke="black" stroke-width="1.5"/><circle cx="${d / 2}" cy="${d / 2}" r="${ERASER_RADIUS - 1.5}" fill="none" stroke="white" stroke-width="1"/></svg>`;
    return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${d / 2} ${d / 2}, crosshair`;
  }
  if (mode === 'text') return 'text';
  if (mode === 'pen' || mode === 'highlighter' || mode === 'laser') {
    const r = Math.max(3, Math.min(30, width / 2));
    const d = Math.ceil(r * 2 + 6);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${d}" height="${d}"><circle cx="${d / 2}" cy="${d / 2}" r="${r}" fill="${color}" fill-opacity="${mode === 'highlighter' ? 0.45 : 0.9}" stroke="white" stroke-width="1.5"/><circle cx="${d / 2}" cy="${d / 2}" r="${r + 1.5}" fill="none" stroke="black" stroke-opacity="0.5" stroke-width="1"/></svg>`;
    return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${d / 2} ${d / 2}, crosshair`;
  }
  return 'crosshair';
}

let lastId = 0;
/** A new shape id (outside the component: the compiler keeps it pure). */
function newId(): number {
  lastId += 1;
  return lastId;
}

/**
 * The screen pen (Epic Pen style): draw over any app, then switch to the
 * mouse — the clicks go through to the apps, the drawing stays — and back
 * with the shortcut or the toolbar. The screen stays live under the ink,
 * unless frozen (F); the mouse mode always gives it back live.
 */
export function DrawTool({ session, onClose }: ToolProps) {
  const t = useT().screen.draw;
  const { canvasRef: stillRef, frame, live, canLive, freeze, thaw } = useFrozenScreen(session);
  const [prefs] = useState(() => readScreenPrefs('draw'));
  const [mode, setMode] = useState<Mode>('pen');
  const lastInk = useRef<Mode>('pen');
  const [color, setColor] = useState(prefs.color);
  const [size, setSize] = useState(prefs.size);
  const [shapes, setShapes] = useState<Shape[]>([]);
  const [past, setPast] = useState<Shape[][]>([]);
  const [future, setFuture] = useState<Shape[][]>([]);
  const [board, setBoard] = useState<Board>('none');
  const [hidden, setHidden] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [editing, setEditing] = useState<{ x: number; y: number; value: string } | null>(null);
  const [toolbarPos, setToolbarPos] = useState(prefs.toolbar);
  const [flash, setFlash] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const shapesRef = useRef(shapes);
  const current = useRef<Shape | null>(null);
  const erasing = useRef<{ before: Shape[]; removed: boolean } | null>(null);
  const lasers = useRef<Shape[]>([]);
  const frameRequest = useRef(0);
  // The laser's next frame (a ref: `redraw` cannot name itself).
  const tick = useRef<() => void>(() => {});

  useEffect(() => {
    shapesRef.current = shapes;
  }, [shapes]);

  const ink = (m: Mode): m is InkTool => m !== 'mouse' && m !== 'eraser';
  const width = widthFor(ink(mode) ? mode : 'pen', size);

  // ---------------------------------------------------------------- painting

  const redraw = useCallback(() => {
    frameRequest.current = 0;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const s of shapesRef.current) paint(ctx, s);
    if (current.current && current.current.tool !== 'laser') paint(ctx, current.current);
    const now = performance.now();
    const fade = readScreenPrefs('draw').laserFade;
    lasers.current = lasers.current.filter((s) => laserAlpha(s, now, fade) > 0);
    for (const s of lasers.current) paint(ctx, s, laserAlpha(s, now, fade));
    if (current.current?.tool === 'laser') paint(ctx, current.current);
    // The laser fades by itself.
    if (lasers.current.length > 0) frameRequest.current = requestAnimationFrame(() => tick.current());
  }, []);
  useEffect(() => {
    tick.current = redraw;
  }, [redraw]);

  const schedule = useCallback(() => {
    if (!frameRequest.current) frameRequest.current = requestAnimationFrame(redraw);
  }, [redraw]);

  useLayoutEffect(() => {
    const resize = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(window.innerWidth * dpr);
      canvas.height = Math.round(window.innerHeight * dpr);
      redraw();
    };
    resize();
    window.addEventListener('resize', resize);
    return () => {
      window.removeEventListener('resize', resize);
      cancelAnimationFrame(frameRequest.current);
    };
  }, [redraw]);

  useEffect(() => {
    schedule();
  }, [shapes, schedule]);

  // ---------------------------------------------------------------- history

  const commit = useCallback((next: Shape[], before?: Shape[]) => {
    const prev = before ?? shapesRef.current;
    setPast((p) => [...p.slice(-99), prev]);
    setFuture([]);
    shapesRef.current = next;
    setShapes(next);
  }, []);

  const undo = () => {
    if (past.length === 0) return;
    setFuture((f) => [shapes, ...f]);
    setShapes(past[past.length - 1]);
    setPast(past.slice(0, -1));
  };
  const redo = () => {
    if (future.length === 0) return;
    setPast((p) => [...p, shapes]);
    setShapes(future[0]);
    setFuture(future.slice(1));
  };
  const clear = () => {
    if (shapes.length > 0) commit([]);
  };

  // ---------------------------------------------------------------- modes

  const choose = useCallback((next: Mode) => {
    if (next !== 'mouse') lastInk.current = next;
    setMode(next);
  }, []);

  const pickColor = (c: string) => {
    setColor(c);
    writeScreenPrefs('draw', { color: c });
    if (mode === 'mouse' || mode === 'eraser') choose(lastInk.current === 'mouse' ? 'pen' : lastInk.current);
  };
  const pickSize = (n: number) => {
    const s = Math.max(0, Math.min(3, n));
    setSize(s);
    writeScreenPrefs('draw', { size: s });
  };

  // The shortcut again: the mouse, or back to the last tool.
  useEffect(() => {
    const unlisten = listen('screen-tool-toggle', () => {
      setMode((m) => (m === 'mouse' ? (lastInk.current === 'mouse' ? 'pen' : lastInk.current) : 'mouse'));
    });
    return () => {
      void unlisten.then((off) => off());
    };
  }, []);

  // In the mouse mode the clicks go through, except over the toolbar.
  useEffect(() => {
    if (mode !== 'mouse') {
      void setPassthrough(false, []);
      return;
    }
    const send = () => {
      const r = toolbarRef.current?.getBoundingClientRect();
      void setPassthrough(true, r ? [{ x: r.left, y: r.top, width: r.width, height: r.height }] : []);
    };
    send();
    const observer = new ResizeObserver(send);
    if (toolbarRef.current) observer.observe(toolbarRef.current);
    return () => observer.disconnect();
  }, [mode, toolbarPos, collapsed]);

  useEffect(() => () => void setPassthrough(false, []), []);

  // A still would hide what the clicks do.
  const thawRef = useRef(thaw);
  useEffect(() => {
    thawRef.current = thaw;
  });
  useEffect(() => {
    if (mode === 'mouse' && !live) void thawRef.current();
  }, [mode, live]);

  // ---------------------------------------------------------------- text

  const commitText = useCallback(() => {
    setEditing((e) => {
      if (e && e.value.trim()) {
        commit([
          ...shapesRef.current,
          { id: newId(), tool: 'text', color, width: widthFor('text', size), points: [{ x: e.x, y: e.y, p: 0.5 }], text: e.value },
        ]);
      }
      return null;
    });
  }, [color, size, commit]);

  // ---------------------------------------------------------------- pointer

  const pointOf = (e: React.PointerEvent | PointerEvent): Point => ({
    x: e.clientX,
    y: e.clientY,
    p: e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.5,
  });

  const eraseAt = (p: Point) => {
    const ctx = canvasRef.current?.getContext('2d');
    const measure = (s: Shape) => {
      if (!ctx) return 0;
      ctx.font = fontFor(s.width);
      return Math.max(...(s.text ?? '').split('\n').map((l) => ctx.measureText(l).width));
    };
    const left = shapesRef.current.filter((s) => !hits(s, p, ERASER_RADIUS, measure));
    if (left.length !== shapesRef.current.length && erasing.current) {
      erasing.current.removed = true;
      shapesRef.current = left;
      setShapes(left);
    }
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 || mode === 'mouse') return;
    const p = pointOf(e);
    if (editing) {
      commitText();
      return;
    }
    if (mode === 'text') {
      // Keeps the focus off the canvas: the text box takes it.
      e.preventDefault();
      setEditing({ x: p.x, y: p.y - widthFor('text', size) * 0.15, value: '' });
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    if (mode === 'eraser') {
      erasing.current = { before: shapesRef.current, removed: false };
      eraseAt(p);
      return;
    }
    current.current = {
      id: newId(),
      tool: mode,
      color,
      width: widthFor(mode, size),
      points: isFreehand(mode) ? [p] : [p, p],
      at: mode === 'laser' ? performance.now() : undefined,
    };
    schedule();
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (erasing.current) {
      eraseAt(pointOf(e));
      return;
    }
    const shape = current.current;
    if (!shape) return;
    if (isFreehand(shape.tool)) {
      const events = typeof e.nativeEvent.getCoalescedEvents === 'function' ? e.nativeEvent.getCoalescedEvents() : [];
      for (const ev of events.length > 0 ? events : [e.nativeEvent]) shape.points.push(pointOf(ev));
      if (shape.tool === 'laser') shape.at = performance.now();
    } else {
      const to = pointOf(e);
      shape.points[1] = e.shiftKey ? constrain(shape.tool, shape.points[0], to) : to;
    }
    schedule();
  };

  const onPointerUp = () => {
    if (erasing.current) {
      const { before, removed } = erasing.current;
      erasing.current = null;
      if (removed) commit(shapesRef.current, before);
      return;
    }
    const shape = current.current;
    current.current = null;
    if (!shape) return;
    if (shape.tool === 'laser') {
      shape.at = performance.now();
      lasers.current.push(shape);
      schedule();
      return;
    }
    const [a, b] = [shape.points[0], shape.points[shape.points.length - 1]];
    // A click with a shape tool draws nothing.
    if (!isFreehand(shape.tool) && Math.hypot(b.x - a.x, b.y - a.y) < 3) {
      schedule();
      return;
    }
    commit([...shapesRef.current, shape]);
  };

  // ---------------------------------------------------------------- copy / save

  const composite = async (): Promise<Uint8Array | null> => {
    const ink = canvasRef.current;
    if (!ink) return null;
    setBusy(true);
    const below = board !== 'none' ? null : live ? await captureBelow().catch(() => null) : frame;
    const w = below?.width ?? ink.width;
    const h = below?.height ?? ink.height;
    const out = below ? frameCanvas(below) : document.createElement('canvas');
    if (!below) {
      out.width = w;
      out.height = h;
    }
    const ctx = out.getContext('2d');
    if (ctx) {
      if (board !== 'none') {
        ctx.fillStyle = board === 'white' ? '#ffffff' : '#1c1c1f';
        ctx.fillRect(0, 0, w, h);
      }
      ctx.drawImage(ink, 0, 0, w, h);
    }
    const png = ctx ? await canvasToPng(out).catch(() => null) : null;
    setBusy(false);
    return png;
  };

  const showFlash = (text: string) => {
    setFlash(text);
    window.setTimeout(() => setFlash(null), 1600);
  };

  const copyScreen = async () => {
    const png = await composite();
    if (!png) return showFlash(t.failed);
    try {
      await copyPngToClipboard(png);
      showFlash(t.copied);
    } catch {
      showFlash(t.failed);
    }
  };
  const saveScreen = async () => {
    const png = await composite();
    if (!png) return showFlash(t.failed);
    try {
      const path = await saveCapture(png);
      void notifyMain('capture', path);
      showFlash(t.saved);
    } catch {
      showFlash(t.failed);
    }
  };

  const toggleLive = () => {
    if (!live) return void thaw();
    if (mode === 'mouse') choose(lastInk.current === 'mouse' ? 'pen' : lastInk.current);
    void freeze().then((f) => {
      if (!f) showFlash(t.failed);
    });
  };

  const close = () => {
    void setPassthrough(false, []);
    onClose();
  };

  // ---------------------------------------------------------------- keys

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e)) return;
      const key = e.key.toLowerCase();
      if (mod(e) && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (mod(e) && key === 'y') {
        e.preventDefault();
        redo();
        return;
      }
      if (mod(e) && key === 'c') {
        e.preventDefault();
        void copyScreen();
        return;
      }
      if (mod(e) && key === 's') {
        e.preventDefault();
        void saveScreen();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (key === 'escape') {
        if (current.current) {
          current.current = null;
          schedule();
        } else if (shapes.length > 0) {
          choose('mouse');
        } else {
          close();
        }
        return;
      }
      if (key === 'delete' || key === 'backspace') return clear();
      if (key === 'w') return setBoard((b) => (b === 'white' ? 'none' : 'white'));
      if (key === 'k') return setBoard((b) => (b === 'black' ? 'none' : 'black'));
      if (key === 'f') return toggleLive();
      if (key === '[') return pickSize(size - 1);
      if (key === ']') return pickSize(size + 1);
      if (/^[1-8]$/.test(key)) return pickColor(COLORS[Number(key) - 1]);
      if (KEYS[key]) choose(KEYS[key]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ---------------------------------------------------------------- toolbar drag

  const dragFrom = useRef<{ dx: number; dy: number } | null>(null);
  const onGripDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = toolbarRef.current?.getBoundingClientRect();
    if (!r) return;
    dragFrom.current = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onGripMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const from = dragFrom.current;
    const r = toolbarRef.current?.getBoundingClientRect();
    if (!from || !r) return;
    setToolbarPos({
      x: Math.max(0, Math.min(window.innerWidth - r.width, e.clientX - from.dx)),
      y: Math.max(0, Math.min(window.innerHeight - r.height, e.clientY - from.dy)),
    });
  };
  const onGripUp = () => {
    if (!dragFrom.current) return;
    dragFrom.current = null;
    writeScreenPrefs('draw', { toolbar: toolbarPos });
  };

  // ---------------------------------------------------------------- render

  const tool = (m: Mode, Icon: LucideIcon, key: string) => (
    <ToolButton key={m} icon={Icon} label={t.tools[m]} title={`${t.tools[m]} (${key})`} pressed={mode === m} onClick={() => choose(m)} />
  );

  const toolbarStyle: React.CSSProperties = toolbarPos
    ? { left: toolbarPos.x, top: toolbarPos.y }
    : { left: '50%', top: 16, transform: 'translateX(-50%)' };

  const boardLabel = board === 'none' ? t.board.white : board === 'white' ? t.board.black : t.board.none;

  return (
    <div className="fixed inset-0" style={{ pointerEvents: mode === 'mouse' ? 'none' : 'auto' }}>
      <FrozenCanvas canvasRef={stillRef} />
      {board !== 'none' && (
        <div className="absolute inset-0" style={{ background: board === 'white' ? '#ffffff' : '#1c1c1f' }} />
      )}
      {/* `VEIL` so the window takes the clicks; none in the mouse mode. */}
      <canvas
        ref={canvasRef}
        className="absolute inset-0 size-full touch-none"
        style={{
          cursor: cursorFor(mode, color, width),
          visibility: hidden ? 'hidden' : 'visible',
          background: mode === 'mouse' || board !== 'none' ? 'transparent' : VEIL,
          pointerEvents: mode === 'mouse' ? 'none' : 'auto',
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onContextMenu={(e) => e.preventDefault()}
      />

      {editing && (
        <textarea
          autoFocus
          value={editing.value}
          placeholder={t.textPlaceholder}
          onChange={(e) => setEditing({ ...editing, value: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              commitText();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setEditing(null);
            }
          }}
          onBlur={commitText}
          rows={Math.max(1, editing.value.split('\n').length)}
          className="absolute resize-none overflow-hidden border-0 bg-transparent p-0 outline-none placeholder:text-white/50"
          style={{
            left: editing.x,
            top: editing.y,
            color,
            font: fontFor(widthFor('text', size)),
            lineHeight: 1.25,
            minWidth: 200,
            width: `${Math.max(12, ...editing.value.split('\n').map((l) => l.length + 2))}ch`,
            textShadow: '0 0 1px rgba(0,0,0,0.35)',
          }}
        />
      )}

      <div
        ref={toolbarRef}
        className="screen-glass absolute flex items-center gap-0.5 rounded-2xl p-1.5"
        style={{ ...toolbarStyle, pointerEvents: 'auto' }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div
          className="grid h-8 w-5 cursor-grab place-items-center text-zinc-400 active:cursor-grabbing"
          title={t.move}
          onPointerDown={onGripDown}
          onPointerMove={onGripMove}
          onPointerUp={onGripUp}
        >
          <GripVertical size={16} />
        </div>
        {tool('mouse', MousePointer2, 'M')}
        <span className="screen-sep" />
        {collapsed ? (
          <>
            {mode !== 'mouse' && tool(mode, iconOf(mode), keyOf(mode))}
            <span className="mx-1 size-4 rounded-full ring-2 ring-white/40" style={{ background: color }} />
            <ActionButton label={t.expand} icon={ChevronsRight} onClick={() => setCollapsed(false)} />
          </>
        ) : (
          <>
            {tool('pen', PenLine, 'P')}
            {tool('highlighter', Highlighter, 'H')}
            {tool('laser', Zap, 'L')}
            <span className="screen-sep" />
            {tool('line', Minus, 'I')}
            {tool('arrow', MoveUpRight, 'A')}
            {tool('rect', Square, 'R')}
            {tool('ellipse', Circle, 'O')}
            {tool('text', Type, 'T')}
            {tool('eraser', Eraser, 'E')}
            <span className="screen-sep" />
            <div className="flex items-center gap-1 px-1">
              {COLORS.map((c, i) => (
                <button
                  key={c}
                  type="button"
                  title={`${t.color} (${i + 1})`}
                  aria-label={`${t.color} ${c}`}
                  aria-pressed={color === c}
                  onClick={() => pickColor(c)}
                  className="size-[18px] rounded-full transition-transform hover:scale-110 aria-pressed:scale-110 aria-pressed:ring-2 aria-pressed:ring-white aria-pressed:ring-offset-2 aria-pressed:ring-offset-zinc-900"
                  style={{ background: c, boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.25)' }}
                />
              ))}
              <label
                title={t.custom}
                className="relative ml-0.5 size-[18px] cursor-pointer overflow-hidden rounded-full"
                style={{ background: 'conic-gradient(red, yellow, lime, cyan, blue, magenta, red)' }}
              >
                <input
                  type="color"
                  value={color}
                  onChange={(e) => pickColor(e.target.value)}
                  className="absolute inset-0 cursor-pointer opacity-0"
                  aria-label={t.custom}
                />
              </label>
            </div>
            <span className="screen-sep" />
            <div className="flex items-center gap-0.5" title={`${t.size} ([ ])`}>
              {[0, 1, 2, 3].map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-label={t.sizes[n]}
                  title={`${t.sizes[n]} ([ ])`}
                  aria-pressed={size === n}
                  onClick={() => pickSize(n)}
                  className="screen-btn !w-7"
                >
                  <span className="rounded-full bg-current" style={{ width: 3 + n * 3, height: 3 + n * 3 }} />
                </button>
              ))}
            </div>
            <span className="screen-sep" />
            <ActionButton label={`${t.undo} (Ctrl+Z)`} icon={Undo2} onClick={undo} disabled={past.length === 0} />
            <ActionButton label={`${t.redo} (Ctrl+Y)`} icon={Redo2} onClick={redo} disabled={future.length === 0} />
            <ActionButton label={`${t.clear} (Del)`} icon={Trash2} onClick={clear} disabled={shapes.length === 0} />
            <span className="screen-sep" />
            <ActionButton
              label={`${boardLabel} (W, K)`}
              icon={Presentation}
              onClick={() => setBoard((b) => (b === 'none' ? 'white' : b === 'white' ? 'black' : 'none'))}
              pressed={board !== 'none'}
            />
            <FreezeButton live={live} canLive={canLive} onToggle={toggleLive} />
            <ActionButton label={hidden ? t.show : t.hide} icon={hidden ? EyeOff : Eye} onClick={() => setHidden((h) => !h)} pressed={hidden} />
            <ActionButton label={`${t.copy} (Ctrl+C)`} icon={Copy} onClick={() => void copyScreen()} disabled={busy} />
            <ActionButton label={`${t.save} (Ctrl+S)`} icon={Download} onClick={() => void saveScreen()} disabled={busy} />
            <span className="screen-sep" />
            <ActionButton label={t.collapse} icon={ChevronsLeft} onClick={() => setCollapsed(true)} />
          </>
        )}
        <ActionButton label={t.close} icon={X} onClick={close} />
      </div>

      {flash && (
        <div
          className="screen-glass pointer-events-none absolute rounded-xl px-3 py-1.5 text-sm"
          style={{ ...toolbarStyle, top: (toolbarPos?.y ?? 16) + 56 }}
        >
          {flash}
        </div>
      )}

      {mode === 'mouse' && shapes.length === 0 && !flash && (
        <div
          className="screen-glass pointer-events-none absolute rounded-xl px-3 py-1.5 text-xs text-zinc-300"
          style={{ ...toolbarStyle, top: (toolbarPos?.y ?? 16) + 56 }}
        >
          {t.mouseHint}
        </div>
      )}
    </div>
  );
}

function ToolButton({ icon: Icon, label, title, pressed, onClick }: { icon: LucideIcon; label: string; title: string; pressed: boolean; onClick: () => void }) {
  return (
    <button type="button" className="screen-btn" aria-pressed={pressed} title={title} aria-label={label} onClick={onClick}>
      <Icon size={17} />
    </button>
  );
}

function ActionButton({
  icon: Icon,
  label,
  onClick,
  disabled,
  pressed,
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  pressed?: boolean;
}) {
  return (
    <button type="button" className="screen-btn" title={label} aria-label={label} disabled={disabled} aria-pressed={pressed} onClick={onClick}>
      <Icon size={17} />
    </button>
  );
}

function iconOf(mode: Mode): LucideIcon {
  const icons: Record<Mode, LucideIcon> = {
    mouse: MousePointer2,
    pen: PenLine,
    highlighter: Highlighter,
    laser: Zap,
    line: Minus,
    arrow: MoveUpRight,
    rect: Square,
    ellipse: Circle,
    text: Type,
    eraser: Eraser,
  };
  return icons[mode];
}

function keyOf(mode: Mode): string {
  return (Object.keys(KEYS).find((k) => KEYS[k] === mode) ?? '').toUpperCase();
}
