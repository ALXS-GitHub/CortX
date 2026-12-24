import { useEffect, useRef, useState } from 'react';

import { fetchFrame, setScreenFrozen, type ScreenFrame, type ScreenSession } from '@/lib/screenTools';

/**
 * The screen a tool works on: frozen, its image painted on a canvas that
 * covers the window, or live, the canvas empty and the apps going on
 * below. `freeze` and `thaw` go from one to the other. `toFrame` turns a
 * pointer position (CSS pixels) into the screen's own pixels, whatever the
 * scaling.
 */
export function useFrozenScreen(session: ScreenSession) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [live, setLive] = useState(!session.frozen);
  const [frame, setFrame] = useState<ScreenFrame | null>(null);
  const [failed, setFailed] = useState<string | null>(session.error);

  const show = (f: ScreenFrame | null) => {
    const canvas = canvasRef.current;
    if (canvas) {
      // Setting a size also clears it.
      canvas.width = f?.width ?? 1;
      canvas.height = f?.height ?? 1;
      if (f) canvas.getContext('2d')?.putImageData(new ImageData(f.data, f.width, f.height), 0, 0);
    }
    setFrame(f);
  };

  useEffect(() => {
    if (session.error || !session.frozen) return;
    let cancelled = false;
    fetchFrame().then(
      (f) => {
        if (cancelled) return;
        if (f) show(f);
        else setFailed('empty');
      },
      (e) => {
        if (!cancelled) setFailed(String(e));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [session]);

  /** The screen as it is now; null when it cannot be captured (`failed` says why). */
  const freeze = (): Promise<ScreenFrame | null> =>
    setScreenFrozen(true).then(
      (f) => {
        if (!f) {
          setFailed('empty');
          return null;
        }
        show(f);
        setLive(false);
        return f;
      },
      (e: unknown) => {
        setFailed(String(e));
        return null;
      },
    );

  const thaw = (): Promise<void> =>
    setScreenFrozen(false).then(
      () => {
        show(null);
        setLive(true);
      },
      () => {
        // This system cannot: it stays frozen.
      },
    );

  const toFrame = (x: number, y: number) => {
    const sx = (frame?.width ?? session.width) / window.innerWidth;
    const sy = (frame?.height ?? session.height) / window.innerHeight;
    return { x: x * sx, y: y * sy, sx, sy };
  };

  return { canvasRef, frame, live, canLive: session.canLive, failed, toFrame, freeze, thaw };
}
