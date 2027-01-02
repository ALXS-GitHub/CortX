/**
 * Waits for all that was sent to be there: what goes through a Tauri channel
 * can arrive after the answer of the command that sent it. Pure, tested in
 * `arrival.test.ts`.
 */
export class Arrival {
  private there = 0;
  private tell = () => {};

  add(bytes: number) {
    this.there += bytes;
    this.tell();
  }

  /** Resolves once `bytes` are there, when `signal` stops it, or after `patience` ms with nothing new. */
  of(bytes: number, signal: AbortSignal, patience = 2_000): Promise<void> {
    return new Promise((resolve) => {
      let late: ReturnType<typeof setTimeout> | undefined;
      const done = () => {
        clearTimeout(late);
        signal.removeEventListener('abort', done);
        this.tell = () => {};
        resolve();
      };
      this.tell = () => {
        if (this.there >= bytes || signal.aborted) return done();
        clearTimeout(late);
        late = setTimeout(done, patience);
      };
      signal.addEventListener('abort', done);
      this.tell();
    });
  }
}
