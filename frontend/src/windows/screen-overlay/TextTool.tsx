import { useEffect, useState } from 'react';
import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import { Check, Copy, Pilcrow, X } from 'lucide-react';

import { useT } from '@/i18n';
import { joinLines } from '@/lib/ocrText';
import { notifyMain, readScreenPrefs, recognizeText, rememberText, writeScreenPrefs } from '@/lib/screenTools';

import { CaptureFailed, FrozenCanvas } from './FrozenScreen';
import { mod, VEIL } from './overlayUtils';
import { FreezeButton } from './ScreenButtons';
import type { ToolProps } from './ScreenOverlay';
import { useFrozenScreen } from './useFrozenScreen';

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const norm = (a: { x: number; y: number }, b: { x: number; y: number }): Rect => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  w: Math.abs(b.x - a.x),
  h: Math.abs(b.y - a.y),
});

type Read = { state: 'reading' } | { state: 'done'; raw: string } | { state: 'failed'; reason: string };

/**
 * The text extractor: drag a box over the screen, the system's OCR
 * reads it and the text goes to the clipboard. The card shows it, to fix
 * a word or join the lines before copying again.
 */
export function TextTool({ session, onClose }: ToolProps) {
  const t = useT().screen;
  const { canvasRef, frame, live, canLive, failed, toFrame, freeze, thaw } = useFrozenScreen(session);
  // Frozen by a reading, not by choice: live again for the next one.
  const [resume, setResume] = useState(false);
  const [sel, setSel] = useState<Rect | null>(null);
  const [from, setFrom] = useState<{ x: number; y: number } | null>(null);
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);
  const [read, setRead] = useState<Read | null>(null);
  const [keepLines, setKeepLines] = useState(() => readScreenPrefs('text').keepLines);
  const [text, setText] = useState('');
  const [copied, setCopied] = useState(false);

  const W = window.innerWidth;
  const H = window.innerHeight;

  const copy = (value: string) =>
    writeText(value).then(
      () => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1200);
      },
      (e: unknown) => setRead({ state: 'failed', reason: String(e) }),
    );

  const recognize = async (r: Rect) => {
    setRead({ state: 'reading' });
    if (live) {
      // The words are read where they are now.
      if (!(await freeze())) return;
      setResume(true);
    }
    const a = toFrame(r.x, r.y);
    const b = toFrame(r.x + r.w, r.y + r.h);
    recognizeText({ x: a.x, y: a.y, width: b.x - a.x, height: b.y - a.y }).then(
      (raw) => {
        const value = keepLines ? raw.trim() : joinLines(raw);
        setRead({ state: 'done', raw });
        setText(value);
        if (!value) return;
        rememberText(value);
        void notifyMain('text', value);
        void copy(value);
      },
      (e: unknown) => setRead({ state: 'failed', reason: String(e) }),
    );
  };

  const toggleLines = () => {
    const next = !keepLines;
    setKeepLines(next);
    writeScreenPrefs('text', { keepLines: next });
    if (read?.state === 'done') {
      const value = next ? read.raw.trim() : joinLines(read.raw);
      setText(value);
      if (value) void copy(value);
    }
  };

  const again = () => {
    setSel(null);
    setRead(null);
    setText('');
    if (resume) {
      setResume(false);
      void thaw();
    }
  };
  const toggleLive = () => {
    setResume(false);
    void (live ? freeze() : thaw());
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const inCard = (e.target as HTMLElement | null)?.tagName === 'TEXTAREA';
      if (e.key === 'Escape') {
        if (sel && !inCard) again();
        else if (inCard) (e.target as HTMLElement).blur();
        else onClose();
      } else if (e.key === 'Enter' && read?.state === 'done' && (!inCard || mod(e))) {
        void copy(text).then(() => window.setTimeout(onClose, 250));
      } else if (!inCard && !mod(e) && e.key.toLowerCase() === 'f' && canLive) toggleLive();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (failed) return <CaptureFailed reason={failed} onClose={onClose} />;

  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button === 2) {
      if (sel) again();
      else onClose();
      return;
    }
    if (e.button !== 0 || (!frame && !live)) return;
    const p = { x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
    setRead(null);
    setText('');
    setFrom(p);
    setSel({ x: p.x, y: p.y, w: 0, h: 0 });
  };

  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = { x: Math.max(0, Math.min(W, e.clientX)), y: Math.max(0, Math.min(H, e.clientY)) };
    setPointer(p);
    if (from) setSel(norm(from, p));
  };

  const onUp = () => {
    if (!from) return;
    setFrom(null);
    if (!sel || sel.w < 6 || sel.h < 6) {
      setSel(null);
      return;
    }
    void recognize(sel);
  };

  const cardW = 380;
  const cardLeft = sel ? Math.max(8, Math.min(W - cardW - 8, sel.x)) : 0;
  const below = sel ? sel.y + sel.h + 220 < H : true;

  return (
    <div
      className="fixed inset-0"
      style={{ cursor: read?.state === 'reading' ? 'progress' : 'crosshair', background: VEIL }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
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
            <line x1={pointer.x} y1={0} x2={pointer.x} y2={H} stroke="rgba(255,255,255,0.5)" strokeDasharray="4 4" />
            <line x1={0} y1={pointer.y} x2={W} y2={pointer.y} stroke="rgba(255,255,255,0.5)" strokeDasharray="4 4" />
          </>
        )}
        {sel && (
          <rect
            x={sel.x}
            y={sel.y}
            width={sel.w}
            height={sel.h}
            fill="none"
            stroke="#fff"
            strokeWidth={1.5}
            className={read?.state === 'reading' ? 'screen-scan' : undefined}
          />
        )}
      </svg>

      {sel && read && (
        <div
          className="screen-glass absolute flex flex-col gap-2 rounded-xl p-2.5 text-sm"
          style={{
            left: cardLeft,
            width: cardW,
            ...(below ? { top: sel.y + sel.h + 10 } : { bottom: Math.max(8, H - sel.y + 10) }),
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {read.state === 'reading' && <p className="px-1 py-2 text-zinc-300">{t.text.reading}</p>}
          {read.state === 'failed' && (
            <p className="px-1 py-1 text-red-300">
              {read.reason === 'no-engine' ? t.text.noEngine : read.reason === 'no-language' ? t.text.noLanguage : t.errors.failed(read.reason)}
            </p>
          )}
          {read.state === 'done' &&
            (text ? (
              <>
                <textarea
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  spellCheck={false}
                  className="max-h-60 min-h-20 resize-y rounded-lg border border-white/10 bg-black/30 px-2 py-1.5 text-[13px] leading-snug text-zinc-100 outline-none focus:border-white/30"
                  style={{ fieldSizing: 'content' } as React.CSSProperties}
                />
                <div className="flex items-center gap-1">
                  <span className="mr-auto flex items-center gap-1.5 px-1 text-xs text-zinc-400">
                    {copied && <Check size={13} className="text-emerald-400" />}
                    {copied ? t.text.copied : t.text.hint}
                  </span>
                  <button
                    type="button"
                    className="screen-btn"
                    aria-pressed={!keepLines}
                    title={t.text.joinLines}
                    aria-label={t.text.joinLines}
                    onClick={toggleLines}
                  >
                    <Pilcrow size={15} />
                  </button>
                  <button
                    type="button"
                    className="screen-btn !w-auto gap-1.5 px-2.5 text-xs"
                    style={{ display: 'flex' }}
                    onClick={() => void copy(text).then(() => window.setTimeout(onClose, 250))}
                  >
                    <Copy size={14} />
                    {t.text.copy}
                  </button>
                  <button type="button" className="screen-btn" title={`${t.close} (Esc)`} aria-label={t.close} onClick={onClose}>
                    <X size={16} />
                  </button>
                </div>
              </>
            ) : (
              <p className="px-1 py-1 text-zinc-300">{t.text.nothing}</p>
            ))}
        </div>
      )}

      {!sel && (
        <div
          className="screen-glass absolute bottom-5 left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-xl px-3 py-2 text-xs text-zinc-300"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <span>{t.text.dragHint}</span>
          <FreezeButton live={live} canLive={canLive} onToggle={toggleLive} label />
          <button type="button" className="screen-btn !h-7 !w-7" title={`${t.close} (Esc)`} aria-label={t.close} onClick={onClose}>
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
