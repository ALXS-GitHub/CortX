import { useEffect, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';

import { setPassthrough } from '@/lib/screenTools';

/**
 * The mouse mode of a live tool: the clicks go to the apps below, except
 * over its bar; the tool's shortcut, or its button, ends it. With
 * `onCursor`, the pointer's place still comes in (the webview has no
 * pointer event then).
 */
export function useMouseMode(bar: React.RefObject<HTMLElement | null>, onCursor?: (p: { x: number; y: number }) => void) {
  const [mouse, setMouse] = useState(false);
  const follow = Boolean(onCursor);
  const cursor = useRef(onCursor);
  useEffect(() => {
    cursor.current = onCursor;
  });

  useEffect(() => {
    const unlisten = listen('screen-tool-toggle', () => setMouse(false));
    return () => {
      void unlisten.then((off) => off());
    };
  }, []);

  useEffect(() => {
    if (!mouse) return;
    const send = () => {
      const r = bar.current?.getBoundingClientRect();
      void setPassthrough(true, r ? [{ x: r.left, y: r.top, width: r.width, height: r.height }] : [], follow);
    };
    send();
    const observer = new ResizeObserver(send);
    if (bar.current) observer.observe(bar.current);
    return () => {
      observer.disconnect();
      void setPassthrough(false, []);
    };
  }, [mouse, bar, follow]);

  useEffect(() => {
    if (!mouse || !follow) return;
    const unlisten = listen<{ x: number; y: number }>('screen-tool-cursor', (e) => cursor.current?.(e.payload));
    return () => {
      void unlisten.then((off) => off());
    };
  }, [mouse, follow]);

  return [mouse, setMouse] as const;
}
