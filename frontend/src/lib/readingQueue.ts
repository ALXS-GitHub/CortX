/**
 * Answers to read, one after the other. Yours to speak: what was being read
 * waits, and is dropped if you say something; what came meanwhile is not.
 * Apart from the sound, to be tested (`readingQueue.test.ts`).
 */
export interface QueuedReading {
  stop: AbortController;
  /** It was there when you began to speak. */
  before: boolean;
}

export class ReadingQueue {
  private items = new Set<QueuedReading>();
  private last: Promise<unknown> = Promise.resolve();
  private over: () => void;

  /** `over`: nothing is left to read. */
  constructor(over: () => void) {
    this.over = over;
  }

  add(read: (signal: AbortSignal) => Promise<void>) {
    const item: QueuedReading = { stop: new AbortController(), before: false };
    this.items.add(item);
    this.last = this.last
      .then(() => (item.stop.signal.aborted ? undefined : read(item.stop.signal)))
      .catch(() => {})
      .then(() => this.drop(item));
  }

  /** You begin to speak. */
  mark() {
    this.items.forEach((i) => (i.before = true));
  }

  /** `all`, or what was there before you spoke. */
  hush(all: boolean) {
    for (const item of [...this.items]) {
      if (!all && !item.before) continue;
      item.stop.abort();
      this.drop(item);
    }
  }

  private drop(item: QueuedReading) {
    if (this.items.delete(item) && this.items.size === 0) this.over();
  }
}
