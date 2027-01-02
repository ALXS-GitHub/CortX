/**
 * Tests for what is read, held and dropped when you speak (`readingQueue.ts`,
 * `readingHold.ts`).
 *
 *     node src/lib/readingQueue.test.ts
 */
// @ts-expect-error -- node:test has no types here (this project ships no @types/node)
import test from 'node:test';
// @ts-expect-error -- same for node:assert
import assert from 'node:assert/strict';
import { ReadingQueue } from './readingQueue.ts';
import { holdReading, readingHeld, released } from './readingHold.ts';

const tick = () => new Promise((r) => setTimeout(r, 0));

/** A reading that lasts until it is stopped or finished by the test. */
function setup() {
  const log: string[] = [];
  const ends = new Map<string, () => void>();
  const queue = new ReadingQueue(() => log.push('over'));
  const add = (name: string) =>
    queue.add(
      (signal) =>
        new Promise<void>((resolve) => {
          log.push(name);
          ends.set(name, resolve);
          signal.addEventListener('abort', () => {
            log.push(`${name} stopped`);
            resolve();
          });
        })
    );
  return { log, queue, add, end: async (name: string) => { ends.get(name)?.(); await tick(); } };
}

test('one after the other, and over once', async () => {
  const { log, add, end } = setup();
  add('a');
  add('b');
  await tick();
  assert.deepEqual(log, ['a']);
  await end('a');
  await end('b');
  assert.deepEqual(log, ['a', 'b', 'over']);
});

test('what came while you spoke is still read', async () => {
  const { log, queue, add, end } = setup();
  add('old');
  add('old too');
  await tick();
  queue.mark();
  add('new');
  queue.hush(false);
  await tick();
  assert.deepEqual(log, ['old', 'old stopped', 'new']);
  await end('new');
  assert.equal(log.at(-1), 'over');
});

test('stop is for all of it', async () => {
  const { log, queue, add } = setup();
  add('a');
  add('b');
  await tick();
  queue.hush(true);
  await tick();
  assert.deepEqual(log, ['a', 'a stopped', 'over']);
  add('c');
  await tick();
  assert.equal(log.at(-1), 'c');
});

test('a reading waits while it is held', async () => {
  let went = false;
  holdReading(true);
  assert.equal(readingHeld(), true);
  void released(new AbortController().signal).then(() => (went = true));
  await tick();
  assert.equal(went, false);
  holdReading(false);
  await tick();
  assert.equal(went, true);
  // Stopped meanwhile: it does not wait for ever.
  holdReading(true);
  const stop = new AbortController();
  const wait = released(stop.signal);
  stop.abort();
  await wait;
  holdReading(false);
});
