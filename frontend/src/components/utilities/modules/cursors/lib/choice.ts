/** What the user chose: a set for every pointer, and what differs from it, pointer by pointer. */
import type { UtilityContext } from '../../../types';
import { ROLES, guessRole, readInf, type Role } from './roles.ts';
import { readPointer } from './files.ts';
import { fileSource, pointerFile, setSource, type Source } from './render.ts';
import { SETS, type CursorSet, type Variant } from './sets.ts';

/** `windows`: the pointer the user had before CortX. */
export type SourceId = 'windows' | `set:${string}:${Variant}` | `import:${string}`;

export interface Choice {
  source: SourceId;
  size: number;
  roles: Partial<Record<Role, { source?: SourceId; size?: number }>>;
}

export const DEFAULT_CHOICE: Choice = { source: 'set:zinc:dark', size: 32, roles: {} };
export const MIN_SIZE = 24;
export const MAX_SIZE = 96;

export interface Import {
  id: string;
  name: string;
  /** Role → its file in the import's folder. */
  files: Partial<Record<Role, string>>;
}

export function chosen(choice: Choice, role: Role): { source: SourceId; size: number } {
  const own = choice.roles[role];
  return { source: own?.source ?? choice.source, size: own?.size ?? choice.size };
}

/** With `patch` for one role; what is the same as the set's is not kept. */
export function withRole(choice: Choice, role: Role, patch: { source?: SourceId; size?: number }): Choice {
  const own = { ...choice.roles[role], ...patch };
  if (own.source === choice.source) delete own.source;
  if (own.size === choice.size) delete own.size;
  const roles = { ...choice.roles, [role]: own };
  if (own.source === undefined && own.size === undefined) delete roles[role];
  return { ...choice, roles };
}

export function parseSet(id: SourceId): { set: CursorSet; variant: Variant } | null {
  const [kind, name, variant] = id.split(':');
  const set = kind === 'set' ? SETS.find((s) => s.id === name) : undefined;
  if (!set) return null;
  return { set, variant: set.variants.find((v) => v === variant) ?? set.variants[0] };
}

/** Settings of another version, or of an import since removed, fall back to what exists. */
export function repair(raw: Partial<Choice>, imports: Import[]): Choice {
  const known = (id: SourceId | undefined): id is SourceId =>
    id !== undefined && (id === 'windows' || parseSet(id) !== null || imports.some((i) => id === `import:${i.id}`));
  const size = (n: unknown) => (typeof n === 'number' && n >= MIN_SIZE && n <= MAX_SIZE ? n : undefined);
  let out: Choice = {
    source: known(raw.source) ? raw.source : DEFAULT_CHOICE.source,
    size: size(raw.size) ?? DEFAULT_CHOICE.size,
    roles: {},
  };
  for (const role of ROLES) {
    const own = raw.roles?.[role];
    if (own) out = withRole(out, role, { source: known(own.source) ? own.source : out.source, size: size(own.size) ?? out.size });
  }
  return out;
}

const files = new Map<string, Promise<Source>>();

/** The pointer to draw; null when it stays the one the user had. */
export async function sourceOf(ctx: UtilityContext, folder: string, imports: Import[], id: SourceId, role: Role): Promise<Source | null> {
  const drawn = parseSet(id);
  if (drawn) return setSource(drawn.set, drawn.variant, role);
  const pack = imports.find((i) => id === `import:${i.id}`);
  const file = pack?.files[role];
  if (!pack || !file) return null;
  const path = await ctx.files.join(folder, 'library', pack.id, file);
  let source = files.get(path);
  if (!source) {
    source = ctx.files.read(path).then(fileSource);
    files.set(path, source);
  }
  return source;
}

/** Draw every pointer, write the files and have Windows use them. */
export async function applyChoice(
  ctx: UtilityContext,
  folder: string,
  imports: Import[],
  choice: Choice,
  onProgress: (done: number) => void,
): Promise<void> {
  // One size for all in Windows, by steps of 16: the largest one wanted.
  const largest = Math.max(...ROLES.map((r) => chosen(choice, r).size));
  const base = Math.max(32, Math.ceil(largest / 16) * 16);
  const name = `s${Date.now().toString(36)}`;
  const target = await ctx.files.join(folder, 'set', name);
  await ctx.files.mkdir(target);
  const written: Partial<Record<Role, string>> = {};
  for (const [n, role] of ROLES.entries()) {
    const { source: id, size } = chosen(choice, role);
    const source = await sourceOf(ctx, folder, imports, id, role);
    if (source) {
      const { bytes, extension } = pointerFile(source, size, base);
      written[role] = `${role}.${extension}`;
      await ctx.files.write(await ctx.files.join(target, `${role}.${extension}`), bytes);
    }
    onProgress((n + 1) / ROLES.length);
    // Let the page breathe between two of them.
    await new Promise((done) => setTimeout(done));
  }
  await ctx.invoke('cursor_apply', { set: name, files: written, size: base });
}

export async function listImports(ctx: UtilityContext, folder: string): Promise<Import[]> {
  const library = await ctx.files.join(folder, 'library');
  if (!(await ctx.files.exists(library))) return [];
  const out: Import[] = [];
  for (const entry of await ctx.files.readDir(library)) {
    if (!entry.isDirectory) continue;
    try {
      const text = new TextDecoder().decode(await ctx.files.read(await ctx.files.join(library, entry.name, 'set.json')));
      const saved = JSON.parse(text) as Omit<Import, 'id'>;
      out.push({ id: entry.name, name: saved.name, files: saved.files });
    } catch {
      // Half an import (the app was closed in the middle): not shown.
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

const nameOf = (path: string) => path.split(/[\\/]/).pop() ?? path;

/** An `.inf` is often UTF-16, or in the old code page of its author. */
function infText(bytes: Uint8Array): string {
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : 'windows-1252';
  return new TextDecoder(encoding).decode(bytes);
}

/**
 * Copy pointer files into CortX's folder as one set. What each is for comes
 * from the pack's `.inf`, else from its name, or from `role` for a single
 * file. Null when none of them is a pointer Windows could use.
 */
export async function importPointers(
  ctx: UtilityContext,
  folder: string,
  paths: string[],
  name: string,
  role?: Role,
): Promise<Import | null> {
  const inf = paths.find((p) => /\.inf$/i.test(p));
  const said = inf ? readInf(infText(await ctx.files.read(inf))) : {};
  const id = `i${Date.now().toString(36)}`;
  const target = await ctx.files.join(folder, 'library', id);
  const kept: Partial<Record<Role, string>> = {};
  const pointers = paths.filter((p) => /\.(cur|ani)$/i.test(p));
  for (const path of pointers) {
    const file = nameOf(path);
    const byInf = ROLES.find((r) => said[r]?.toLowerCase() === file.toLowerCase());
    const use = role ?? byInf ?? guessRole(file) ?? (pointers.length === 1 ? 'Arrow' : null);
    if (!use || (kept[use] && !byInf)) continue;
    try {
      const bytes = await ctx.files.read(path);
      readPointer(bytes);
      await fileSource(bytes);
      if (Object.keys(kept).length === 0) await ctx.files.mkdir(target);
      const extension = /\.ani$/i.test(file) ? 'ani' : 'cur';
      await ctx.files.write(await ctx.files.join(target, `${use}.${extension}`), bytes);
      kept[use] = `${use}.${extension}`;
    } catch (error) {
      console.warn('[cursors]', file, error);
    }
  }
  if (Object.keys(kept).length === 0) return null;
  const saved = { name, files: kept };
  await ctx.files.write(await ctx.files.join(target, 'set.json'), new TextEncoder().encode(JSON.stringify(saved, null, 2)));
  return { id, ...saved };
}
