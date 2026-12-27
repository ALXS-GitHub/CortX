import { lazy, type LazyExoticComponent } from 'react';

import { msg } from '@/i18n';

import type { UtilityMeta, UtilityPanel } from './types';

/**
 * Auto-discovery: dropping a folder under `modules/` is all it takes to add a
 * utility — nothing to register here, in `App.tsx`, or in the sidebar.
 *
 * `meta.ts` is eager (a few bytes, needed to render the grid), `index.tsx` is
 * lazy so each utility is its own chunk: a utility you never open costs nothing
 * at startup and adds nothing to the main bundle.
 */

const metaModules = import.meta.glob<{ default: UtilityMeta }>('./modules/*/meta.ts', {
  eager: true,
});
const panelModules = import.meta.glob<{ default: UtilityPanel }>('./modules/*/index.tsx');

export interface RegisteredUtility {
  meta: UtilityMeta;
  Panel: LazyExoticComponent<UtilityPanel>;
}

/** `./modules/id-generator/meta.ts` -> `id-generator` */
function folderOf(path: string): string {
  return path.split('/')[2] ?? '';
}

/**
 * The meta in the current language: name, description and keywords are read
 * from the messages (`tools.utilities.modules[id]`) each time they are shown,
 * so the grid and the command palette follow a change of language. A module
 * the messages do not know keeps its own English texts.
 */
function localize(meta: UtilityMeta): UtilityMeta {
  const texts = () =>
    (msg().tools.utilities.modules as Record<string, { name: string; description: string; keywords: string[] } | undefined>)[
      meta.id
    ];
  return {
    ...meta,
    get name() {
      return texts()?.name ?? meta.name;
    },
    get description() {
      return texts()?.description ?? meta.description;
    },
    // The English keywords stay searchable in every language.
    get keywords() {
      return [...(meta.keywords ?? []), ...(texts()?.keywords ?? [])];
    },
  };
}

function build(): RegisteredUtility[] {
  const utilities: RegisteredUtility[] = [];

  for (const [metaPath, mod] of Object.entries(metaModules)) {
    const folder = folderOf(metaPath);
    const meta = mod.default;

    if (!meta) {
      console.warn(`[utilities] ${metaPath} has no default export, skipping`);
      continue;
    }
    if (meta.id !== folder) {
      // Ids are used for state namespacing and command palette entries, so a
      // mismatch would silently break persistence on rename.
      console.warn(`[utilities] id "${meta.id}" does not match folder "${folder}"`);
    }

    const loadPanel = panelModules[`./modules/${folder}/index.tsx`];
    if (!loadPanel) {
      console.warn(`[utilities] ${folder} has a meta.ts but no index.tsx, skipping`);
      continue;
    }

    utilities.push({ meta: localize(meta), Panel: lazy(loadPanel) });
  }

  return utilities.sort((a, b) => a.meta.name.localeCompare(b.meta.name));
}

const WINDOWS = typeof navigator !== 'undefined' && /Win/.test(navigator.platform);

export const UTILITIES: RegisteredUtility[] = build().filter((u) => WINDOWS || !u.meta.windowsOnly);

/** The sidebar's section a utility is in. */
export type UtilitySection = 'utilities' | 'screen';

export function sectionOf(meta: UtilityMeta): UtilitySection {
  return meta.category === 'screen' ? 'screen' : 'utilities';
}

export function getUtility(id: string): RegisteredUtility | undefined {
  return UTILITIES.find((u) => u.meta.id === id);
}
