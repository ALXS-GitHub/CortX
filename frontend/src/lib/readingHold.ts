/**
 * What is read aloud waits while you dictate (`voice-pause`, `voice-resume`
 * from `src-tauri/src/ear.rs`), wherever it is played from: each player asks
 * to be told.
 */
let held = false;
const players = new Set<(held: boolean) => void>();

export const readingHeld = () => held;

export function holdReading(on: boolean) {
  if (held === on) return;
  held = on;
  players.forEach((tell) => tell(on));
}

/** Follow it from now on; gives how to stop following. */
export function whileHeld(tell: (held: boolean) => void): () => void {
  players.add(tell);
  if (held) tell(true);
  return () => void players.delete(tell);
}

/** Resolves once nothing holds it, or `signal` stops it. */
export function released(signal: AbortSignal): Promise<void> {
  if (!held || signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      off();
      signal.removeEventListener('abort', done);
      resolve();
    };
    const off = whileHeld((on) => {
      if (!on) done();
    });
    signal.addEventListener('abort', done);
  });
}
