/**
 * The app's languages (English, French): every fixed text of the GUI —
 * labels, buttons, descriptions, placeholders, tooltips, messages — comes
 * from here. What is dynamic (names, paths, outputs, conversations) is not
 * translated, nor anything sent to Claude or written to files. The CLI and
 * the TUI stay in English.
 *
 * The messages are typed objects, one namespace per area of the app
 * (`en/*.ts`, the source; `fr/*.ts`, the same shape): a text is reached by
 * its path (`t.settings.voice.title`), and a missing or misspelled one is a
 * type error. A text with values in it is a function
 * (`files: (n: number) => …`), which is also how plurals are written.
 *
 * - In a component: `const t = useT();` then `t.common.cancel`.
 * - Elsewhere (a toast, a store): `msg().common.cancel`, read when it is
 *   shown — never at module load, before the language is known.
 *
 * Imports carry `.ts`: the pure modules that use the messages are also run
 * by Node's tests.
 */
import { useSyncExternalStore } from 'react';
import { en } from './en/index.ts';
import { fr } from './fr/index.ts';

export type Messages = typeof en;
export type Locale = 'en' | 'fr';
/** The setting: the system's language, or one chosen. */
export type LanguageSetting = 'system' | Locale;

export const LOCALES: { id: Locale; name: string }[] = [
  { id: 'en', name: 'English' },
  { id: 'fr', name: 'Français' },
];

const CATALOG: Record<Locale, Messages> = { en, fr };

let current: Locale = 'en';
const listeners = new Set<() => void>();

/** The system's language when it is one of ours (French), else English. */
export function systemLocale(): Locale {
  const lang = typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'en';
  return lang.toLowerCase().startsWith('fr') ? 'fr' : 'en';
}

/** The language a setting means (`system`, or none, follows the system). */
export function resolveLocale(setting?: string | null): Locale {
  return setting === 'en' || setting === 'fr' ? setting : systemLocale();
}

export function getLocale(): Locale {
  return current;
}

/** Switch the app's language; what is on screen follows at once. */
export function setLocale(locale: Locale): void {
  if (locale === current) return;
  current = locale;
  if (typeof document !== 'undefined') document.documentElement.lang = locale;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The messages in the current language, outside React (read them when shown). */
export function msg(): Messages {
  return CATALOG[current];
}

/** The messages in the current language; the component follows a change of language. */
export function useT(): Messages {
  const locale = useSyncExternalStore(subscribe, getLocale, getLocale);
  return CATALOG[locale];
}

/** The current language, for what formats dates and numbers. */
export function useLocale(): Locale {
  return useSyncExternalStore(subscribe, getLocale, getLocale);
}
