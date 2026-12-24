import { useEffect, useRef, useState } from 'react';

import { sampleScreen, type ScreenPatch, type ScreenRegion } from '@/lib/screenTools';

/** What was asked, and the pixels it gave (one patch per region). */
export interface Samples<T> {
  asked: T;
  patches: ScreenPatch[];
}

/** After this many failures in a row, the live screen cannot be read. */
const GIVE_UP = 8;

/**
 * Reads parts of the live screen over and over while `active`: `want` is
 * what the tool needs now (with the regions it covers), or null for
 * nothing. One reading at a time, at most one every `every` milliseconds.
 */
export function useLiveSamples<T extends { regions: ScreenRegion[] }>(
  active: boolean,
  want: T | null,
  every: number,
  onGiveUp: () => void,
): Samples<T> | null {
  const [samples, setSamples] = useState<Samples<T> | null>(null);
  const wanted = useRef(want);
  const giveUp = useRef(onGiveUp);
  useEffect(() => {
    wanted.current = want;
    giveUp.current = onGiveUp;
  });

  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let timer = 0;
    let failures = 0;
    const again = (delay: number) => {
      if (!stopped) timer = window.setTimeout(read, delay);
    };
    function read() {
      const asked = wanted.current;
      if (!asked) {
        again(40);
        return;
      }
      const started = performance.now();
      Promise.all(asked.regions.map(sampleScreen)).then(
        (patches) => {
          if (stopped) return;
          failures = 0;
          setSamples({ asked, patches });
          again(Math.max(0, every - (performance.now() - started)));
        },
        () => {
          failures += 1;
          if (failures < GIVE_UP) again(120);
          else if (!stopped) giveUp.current();
        },
      );
    }
    read();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      setSamples(null);
    };
  }, [active, every]);

  return samples;
}
