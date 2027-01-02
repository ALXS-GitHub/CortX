/**
 * Tests for when a passage starts to be heard (`pcmPlayer.ts`).
 *
 *     node src/lib/pcmPlayer.test.ts
 */
import { canStart } from './pcmPlayer.ts';

function equal(got: unknown, want: unknown, name = '') {
  if (got !== want) throw new Error(`${name}: ${String(got)} instead of ${String(want)}`);
}

// Made faster than it is heard: at once.
equal(canStart(0.3, 8, 2.5), true);
equal(canStart(0.1, 8, 2.5), false);
// Half as fast: not before a good part of it is there.
equal(canStart(2, 6, 0.5), false);
equal(canStart(5, 3, 0.5), true);
// Nothing came yet.
equal(canStart(0.3, 8, 0), false);

// Whatever the pace, what starts never runs dry (the pace as seen, or 15% slower).
for (const pace of [0.3, 0.6, 0.9, 1, 1.2, 3]) {
  const all = 8;
  for (const real of [pace, pace * 0.86]) {
    let made = 0;
    while (made < all && !canStart(made, all - made, pace)) made += 0.08;
    for (let t = 0; t < (all - made) / real; t += 0.05) equal(made + real * t >= t - 0.01, true, `pace ${pace}: dry at ${t}`);
  }
}
console.log('pcmPlayer: passed');
