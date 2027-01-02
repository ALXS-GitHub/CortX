/**
 * Tests for the sound that comes after the answer (`arrival.ts`).
 *
 *     node src/lib/arrival.test.ts
 */
import { Arrival } from './arrival.ts';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
function is(got: boolean, name: string) {
  if (!got) throw new Error(name);
}
const never = new AbortController().signal;

// The last piece comes after the answer: it is waited for.
const a = new Arrival();
a.add(100);
let over = false;
const all = a.of(150, never).then(() => (over = true));
await wait(20);
is(!over, 'it did not wait for the last piece');
a.add(50);
await all;

// All there already.
await a.of(150, never);

// Stopped.
const stop = new AbortController();
const stopped = a.of(1_000, stop.signal);
stop.abort();
await stopped;
await a.of(1_000, stop.signal);

// Lost for good: it goes on, but not while some still comes.
const began = performance.now();
const lost = a.of(1_000, never, 60);
await wait(40);
a.add(10);
await lost;
is(performance.now() - began >= 90, 'it gave up while some still came');
console.log('arrival: passed');
