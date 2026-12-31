import { useEffect, useRef } from 'react';

import { cn } from '@/lib/utils';

import { animate } from './lib/loop';
import { frameAt, type Source } from './lib/render';

/** A pointer at `size` pixels, moving as it will on the screen. */
export function Preview({ source, size, className }: { source: Source; size: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const c = canvas?.getContext('2d');
    if (!canvas || !c) return;
    const side = Math.round(size * window.devicePixelRatio);
    canvas.width = canvas.height = side;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let last = -1;
    return animate(canvas, (now) => {
      const frame = still ? 0 : frameAt(source, now);
      if (frame === last) return;
      last = frame;
      c.clearRect(0, 0, side, side);
      source.draw(c, frame, side);
    });
  }, [source, size]);

  return <canvas ref={ref} aria-hidden className={cn('shrink-0', className)} style={{ width: size, height: size }} />;
}

/** Half light, half dark: a pointer has to show on both. */
export const BOTH_GROUNDS = 'bg-[linear-gradient(105deg,#fff_50%,#24272c_50.2%)]';
