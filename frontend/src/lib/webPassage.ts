/**
 * The web's speech recognition on one passage of what you say to the ear
 * (`src-tauri/src/ear.rs`), run by its bubble. It may stop by itself in a
 * silence: started again until the ear says that the passage is over.
 */
import { startDictation, type Dictation } from './voice';

export interface WebPassageHandlers {
  /** All it heard so far. */
  onText: (text: string) => void;
  /** Over: the text, maybe empty. Not called when cancelled. */
  onDone: (text: string) => void;
  onError: (error: string) => void;
}

/** What is still being heard gets this long to become final. */
const LAST_WORDS_MS = 2000;

export class WebPassage {
  private final: string[] = [];
  private partial = '';
  private running: Dictation | null = null;
  private stopping = false;
  private over = false;
  private timer = 0;
  /** Ended at once, several times in a row: it does not work here. */
  private stillborn = 0;
  private lang: string;
  private h: WebPassageHandlers;

  constructor(lang: string, h: WebPassageHandlers) {
    this.lang = lang;
    this.h = h;
    this.listen();
  }

  private text(): string {
    return [...this.final, this.partial].map((t) => t.trim()).filter(Boolean).join(' ');
  }

  private listen() {
    const since = performance.now();
    void startDictation('web', this.lang, {
      onFinal: (t) => {
        this.final.push(t);
        this.partial = '';
        this.show();
      },
      onPartial: (t) => {
        this.partial = t;
        this.show();
      },
      onEnd: (error) => {
        if (this.over) return;
        this.running = null;
        // Words never made final are words heard.
        if (this.partial) this.final.push(this.partial);
        this.partial = '';
        if (error) this.end(() => this.h.onError(error));
        else if (this.stopping) this.finish();
        else {
          this.stillborn = performance.now() - since < 400 ? this.stillborn + 1 : 0;
          if (this.stillborn >= 3) this.end(() => this.h.onError('no-web'));
          else this.listen();
        }
      },
    })
      .then((d) => {
        this.running = d;
        if (this.stopping || this.over) d.stop();
      })
      .catch((e: unknown) => this.end(() => this.h.onError(e instanceof Error ? e.message : String(e))));
  }

  private show() {
    if (!this.over) this.h.onText(this.text());
  }

  private end(tell: () => void) {
    if (this.over) return;
    this.over = true;
    window.clearTimeout(this.timer);
    tell();
  }

  private finish() {
    this.end(() => this.h.onDone(this.text()));
  }

  /** The passage is over. */
  stop() {
    if (this.stopping || this.over) return;
    this.stopping = true;
    this.running?.stop();
    this.timer = window.setTimeout(() => this.finish(), LAST_WORDS_MS);
  }

  cancel() {
    this.end(() => {});
    this.running?.stop();
  }
}
