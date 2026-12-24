import { useEffect, useRef, useState } from 'react';

import { fetchFrame, type ScreenFrame, type ScreenSession } from '@/lib/screenTools';

/**
 * The frozen screen of a session, painted on a canvas that covers the
 * window. `toFrame` turns a pointer position (CSS pixels) into the frame's
 * pixels — the same as the screen's, whatever the scaling.
 */
export function useFrozenScreen(session: ScreenSession) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [frame, setFrame] = useState<ScreenFrame | null>(null);
  const [failed, setFailed] = useState<string | null>(session.error);

  useEffect(() => {
    if (session.error) return;
    let cancelled = false;
    fetchFrame().then(
      (f) => {
        if (cancelled) return;
        if (!f) {
          setFailed('empty');
          return;
        }
        const canvas = canvasRef.current;
        if (canvas) {
          canvas.width = f.width;
          canvas.height = f.height;
          canvas.getContext('2d')?.putImageData(new ImageData(f.data, f.width, f.height), 0, 0);
        }
        setFrame(f);
      },
      (e) => {
        if (!cancelled) setFailed(String(e));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [session]);

  const toFrame = (x: number, y: number) => {
    const sx = (frame?.width ?? session.width) / window.innerWidth;
    const sy = (frame?.height ?? session.height) / window.innerHeight;
    return { x: x * sx, y: y * sy, sx, sy };
  };

  return { canvasRef, frame, failed, toFrame };
}

