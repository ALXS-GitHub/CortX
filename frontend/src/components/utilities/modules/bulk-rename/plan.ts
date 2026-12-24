/**
 * Bulk Rename, without the panel: which files a drop means, what each one
 * would be called, which new names clash, and how a batch is carried out
 * (and undone) safely.
 *
 * Pure (no React, no app import): the filesystem comes in as functions, so
 * Node's tests can run all of it against an in-memory one.
 */

export type Scope = 'name' | 'ext' | 'both';
export const SCOPES: Scope[] = ['name', 'ext', 'both'];

export type CaseTransform = 'none' | 'lower' | 'upper' | 'title';
export const CASE_TRANSFORMS: CaseTransform[] = ['none', 'lower', 'upper', 'title'];

export interface RenameOptions {
  search: string;
  replace: string;
  regex: boolean;
  caseSensitive: boolean;
  /** Replace every occurrence, not only the first. */
  matchAll: boolean;
  scope: Scope;
  transform: CaseTransform;
  /** `${n}` in the replacement: the first number and its zero padding. */
  numberStart: number;
  numberPad: number;
}

export const DEFAULT_RENAME_OPTIONS: RenameOptions = {
  search: '',
  replace: '',
  regex: false,
  caseSensitive: false,
  matchAll: true,
  scope: 'name',
  transform: 'none',
  numberStart: 1,
  numberPad: 0,
};

export interface RenameItem {
  dir: string;
  name: string;
}

export type RowStatus = 'unchanged' | 'ok' | 'invalid' | 'duplicate' | 'exists';

export interface PlanRow {
  item: RenameItem;
  newName: string;
  status: RowStatus;
}

export type Plan =
  | { ok: true; rows: PlanRow[]; changed: number; blocked: number }
  | { ok: false; error: string };

// ------------------------------------------------------------- Paths

/** The separator a path already uses: Windows paths from Tauri come with `\`. */
function separatorOf(path: string): string {
  return path.includes('\\') && !path.includes('/') ? '\\' : '/';
}

export function joinPath(dir: string, name: string): string {
  const sep = separatorOf(dir);
  return dir.endsWith('/') || dir.endsWith('\\') ? `${dir}${name}` : `${dir}${sep}${name}`;
}

/** Without trailing separators, except on a root (`/`, `C:\`). */
export function trimSeparators(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, '');
  if (trimmed === '') return path.slice(0, 1);
  return /^[A-Za-z]:$/.test(trimmed) ? path.slice(0, 3) : trimmed;
}

export function splitPath(path: string): RenameItem {
  const trimmed = trimSeparators(path);
  const at = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  if (at === -1) return { dir: '', name: trimmed };
  let dir = trimmed.slice(0, at);
  // `/file` and `C:\file`: the folder is the root, separator kept.
  if (dir === '' || /^[A-Za-z]:$/.test(dir)) dir += trimmed[at];
  return { dir, name: trimmed.slice(at + 1) };
}

/** `photo.jpeg` → `photo` + `jpeg`; `.env` and `README` have no extension. */
export function splitName(name: string): { stem: string; ext: string | null } {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? { stem: name.slice(0, dot), ext: name.slice(dot + 1) } : { stem: name, ext: null };
}

// ----------------------------------------------------------- Naming

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The search as a RegExp, or the reason it is not one. */
export function buildMatcher(options: RenameOptions): RegExp | { error: string } | null {
  if (!options.search) return null;
  const flags = (options.matchAll ? 'g' : '') + (options.caseSensitive ? '' : 'i');
  try {
    return new RegExp(options.regex ? options.search : escapeRegex(options.search), flags);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

function applyCase(text: string, transform: CaseTransform): string {
  switch (transform) {
    case 'lower':
      return text.toLowerCase();
    case 'upper':
      return text.toUpperCase();
    case 'title':
      return text
        .toLowerCase()
        .replace(/(^|[\s_\-.([{])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase());
    case 'none':
      return text;
  }
}

export function numberFor(index: number, options: Pick<RenameOptions, 'numberStart' | 'numberPad'>): string {
  return String(options.numberStart + index).padStart(options.numberPad, '0');
}

/**
 * The new name of one file. `index` is its place in the list, for `${n}`.
 * An empty search with a replacement replaces the whole part (name,
 * extension or both), so "photo-${n}" alone numbers a folder.
 */
export function computeName(name: string, index: number, options: RenameOptions, matcher: RegExp | null): string {
  const { stem, ext } = splitName(name);
  const part = options.scope === 'name' ? stem : options.scope === 'ext' ? (ext ?? '') : name;
  const replacement = options.replace.split('${n}').join(numberFor(index, options));

  let next = part;
  if (matcher) {
    matcher.lastIndex = 0;
    next = options.regex ? part.replace(matcher, replacement) : part.replace(matcher, () => replacement);
  } else if (!options.search && options.replace) {
    next = replacement;
  }
  next = applyCase(next, options.transform);

  if (options.scope === 'name') return ext === null ? next : `${next}.${ext}`;
  if (options.scope === 'ext') return next ? `${stem}.${next}` : stem;
  return next;
}

const FORBIDDEN = /[\\/:*?"<>|]/;
const hasControl = (name: string) => [...name].some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f);
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;

/**
 * Whether a name can be given to a file. The characters Windows refuses are
 * refused everywhere, so a batch made on one system works on the others.
 */
export function isValidName(name: string, windows: boolean): boolean {
  if (!name || name === '.' || name === '..' || FORBIDDEN.test(name) || hasControl(name)) return false;
  if (windows && (/[ .]$/.test(name) || WINDOWS_RESERVED.test(name))) return false;
  return true;
}

/** How two names are compared for clashes: case and Unicode form ignored, as macOS and Windows do. */
const keyOf = (dir: string, name: string) => `${dir}\u0000${name.normalize('NFC').toLowerCase()}`;

/**
 * Every row's new name and whether it may go ahead. `siblings` lists what
 * each folder already holds (files and folders alike).
 */
export function planRenames(
  items: RenameItem[],
  siblings: Map<string, string[]>,
  options: RenameOptions,
  windows = false,
): Plan {
  const matcher = buildMatcher(options);
  if (matcher && !(matcher instanceof RegExp)) return { ok: false, error: matcher.error };

  const rows: PlanRow[] = items.map((item, index) => {
    const newName = computeName(item.name, index, options, matcher);
    return {
      item,
      newName,
      status: !isValidName(newName, windows) ? 'invalid' : newName === item.name ? 'unchanged' : 'ok',
    };
  });

  // The batch's own files free their names; whatever else is in the folder stays.
  const moving = new Set(items.map((item) => keyOf(item.dir, item.name)));
  const occupied = new Set<string>();
  for (const [dir, names] of siblings) {
    for (const name of names) {
      const key = keyOf(dir, name);
      if (!moving.has(key)) occupied.add(key);
    }
  }

  const targets = new Map<string, number>();
  for (const row of rows) {
    const key = keyOf(row.item.dir, row.newName);
    targets.set(key, (targets.get(key) ?? 0) + 1);
  }

  for (const row of rows) {
    if (row.status === 'invalid') continue;
    const key = keyOf(row.item.dir, row.newName);
    if ((targets.get(key) ?? 0) > 1) row.status = 'duplicate';
    else if (row.status === 'ok' && occupied.has(key)) row.status = 'exists';
  }

  return {
    ok: true,
    rows,
    changed: rows.filter((r) => r.status === 'ok').length,
    blocked: rows.filter((r) => r.status === 'invalid' || r.status === 'duplicate' || r.status === 'exists').length,
  };
}

/** Old and new name cut into the common start, the changed middle and the common end. */
export function diffNames(before: string, after: string): { prefix: string; removed: string; added: string; suffix: string } {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let end = 0;
  while (
    end < before.length - start &&
    end < after.length - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  ) {
    end++;
  }
  return {
    prefix: before.slice(0, start),
    removed: before.slice(start, before.length - end),
    added: after.slice(start, after.length - end),
    suffix: before.slice(before.length - end),
  };
}

// ---------------------------------------------------------- Sources

export interface ListingFs {
  /** Rejects when `path` is not a folder (or cannot be read). */
  readDir(path: string): Promise<{ name: string; isDirectory: boolean }[]>;
}

export interface Collected {
  items: RenameItem[];
  siblings: Map<string, string[]>;
  /** More files than `limit`: the rest were left out. */
  truncated: boolean;
}

const natural = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/**
 * The files a drop means: a dropped file is itself, a dropped folder is the
 * files directly in it (and in its subfolders when `recursive`). Hidden
 * files inside folders (`.DS_Store`, `.git`) are left out; a hidden file
 * dropped on its own is kept. Sorted by folder then name, as a file manager
 * shows them, which is the order `${n}` counts in.
 */
export async function collectFiles(
  sources: string[],
  recursive: boolean,
  fs: ListingFs,
  limit = 5000,
): Promise<Collected> {
  const siblings = new Map<string, string[]>();
  const found = new Map<string, RenameItem>();
  let truncated = false;

  const list = async (dir: string) => {
    const entries = await fs.readDir(dir);
    siblings.set(dir, entries.map((e) => e.name));
    return entries;
  };

  const add = (item: RenameItem) => {
    if (found.size >= limit) {
      truncated = true;
      return;
    }
    found.set(keyOf(item.dir, item.name), item);
  };

  const walk = async (dir: string, entries: { name: string; isDirectory: boolean }[]) => {
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      if (!entry.isDirectory) add({ dir, name: entry.name });
      else if (recursive) {
        const sub = joinPath(dir, entry.name);
        const subEntries = await list(sub).catch(() => null);
        if (subEntries) await walk(sub, subEntries);
      }
    }
  };

  for (const source of sources.map(trimSeparators)) {
    const asFolder = await fs.readDir(source).catch(() => null);
    if (asFolder) {
      const dir = source;
      siblings.set(dir, asFolder.map((e) => e.name));
      await walk(dir, asFolder);
    } else {
      const item = splitPath(source);
      if (!siblings.has(item.dir)) await list(item.dir).catch(() => siblings.set(item.dir, [item.name]));
      add(item);
    }
  }

  const items = [...found.values()].sort((a, b) => natural.compare(a.dir, b.dir) || natural.compare(a.name, b.name));
  return { items, siblings, truncated };
}

// --------------------------------------------------------- Renaming

export interface RenameFs {
  rename(from: string, to: string): Promise<void>;
  exists(path: string): Promise<boolean>;
}

export interface RenameOp {
  from: string;
  to: string;
  /** A free name in the same folder, used in between. */
  temp: string;
}

export interface RenameOutcome {
  /** What was renamed, for Undo. Empty when the batch failed and was put back. */
  done: RenameOp[];
  failed?: { op: RenameOp; message: string };
}

export function tempName(token: string, index: number): string {
  return `cortx-rename-${token}-${index}.tmp`;
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Renames in two passes through temporary names, so swaps (a → b, b → a)
 * and case-only changes on macOS and Windows work. Every rename refuses to
 * land on an existing file — the filesystem's own rename would replace it
 * silently. If anything fails, what was already moved is put back.
 */
export async function executeRenames(ops: RenameOp[], fs: RenameFs): Promise<RenameOutcome> {
  const careful = async (from: string, to: string) => {
    if (await fs.exists(to)) throw new Error(`already exists: ${to}`);
    await fs.rename(from, to);
  };

  /** Best effort: a failure while putting things back must not hide the first one. */
  const restore = async (pairs: [string, string][]) => {
    for (const [from, to] of pairs) await careful(from, to).catch(() => undefined);
  };

  for (let i = 0; i < ops.length; i++) {
    try {
      await careful(ops[i].from, ops[i].temp);
    } catch (e) {
      await restore(ops.slice(0, i).map((op) => [op.temp, op.from]));
      return { done: [], failed: { op: ops[i], message: messageOf(e) } };
    }
  }

  for (let i = 0; i < ops.length; i++) {
    try {
      await careful(ops[i].temp, ops[i].to);
    } catch (e) {
      // Back to the temporary names first, so every original name is free again.
      await restore(ops.slice(0, i).map((op) => [op.to, op.temp]));
      await restore(ops.map((op) => [op.temp, op.from]));
      return { done: [], failed: { op: ops[i], message: messageOf(e) } };
    }
  }

  return { done: ops };
}

/** The batch that undoes `done`, with fresh temporary names. */
export function reverseOps(done: RenameOp[], temp: (op: RenameOp, index: number) => string): RenameOp[] {
  return done.map((op, i) => ({ from: op.to, to: op.from, temp: temp(op, i) }));
}
