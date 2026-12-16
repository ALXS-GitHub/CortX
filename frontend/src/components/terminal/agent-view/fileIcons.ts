/**
 * The logo of a file named in the agent's answer (`api/main.py` → Python),
 * as editors show them. The logos come from `fileIconData.ts`.
 */
import { FILE_ICON_DEFAULT, FILE_ICON_EXTENSIONS, FILE_ICON_LIGHT, FILE_ICON_NAMES, FILE_ICON_SVGS } from './fileIconData.ts';

/** A file's logo: shown on dark themes, and its twin on light ones when it has one. */
export interface FileIcon {
  id: string;
  dark: string;
  light: string | null;
}

/** One path, maybe with `:line:col`: no spaces, no brackets, no call. */
const PATH_LIKE = /^[\w@~.\\/+-]+$/;
const POSITION = /(?::\d+){1,2}$/;
/** Words that end like an extension in code (`console.log`, `process.env`). */
const CODE_STEMS = new Set([
  'console',
  'process',
  'logger',
  'import',
  'window',
  'this',
  'self',
  'os',
  'sys',
  'document',
  'navigator',
  'math',
  'json',
  'object',
  'array',
  'promise',
  'e',
  'err',
]);
/** Library names written like a file (`Node.js`, `Three.js`). */
const LIBRARY_STEMS = new Set(['node', 'next', 'vue', 'nuxt', 'three', 'express', 'd3', 'chart', 'react', 'p5', 'ember', 'backbone', 'socket', 'anime', 'alpine', 'solid']);
/** Extensions that also end words of code or sites (`event.key`, `claude.ai`): only trusted with a folder. */
const AMBIGUOUS = new Set(['log', 'env', 'lock', 'cfg', 'conf', 'db', 'sql', 'key', 'ai', 'fs', 'm', 'r']);

const urls = new Map<string, string>();

/** The `data:` URL of a logo, built once. */
export function fileIconUrl(id: string): string {
  let url = urls.get(id);
  if (!url) {
    url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(FILE_ICON_SVGS[id] ?? FILE_ICON_SVGS[FILE_ICON_DEFAULT])}`;
    urls.set(id, url);
  }
  return url;
}

/**
 * The logo for this text when it reads as a file path or name, else null.
 * A bare name needs a known extension or name; a path (with a slash) with
 * any short extension gets the generic file logo. `isPath`: the text is
 * known to be a path (a link's target), spaces and all.
 */
export function fileIconId(text: string, isPath = false): string | null {
  const raw = text.trim();
  if (!raw || raw.length > 260) return null;
  const path = raw.replace(POSITION, '');
  // `C:\dir\file.rs` keeps its drive; any other colon (a URL) is no path.
  if (!isPath && !PATH_LIKE.test(path.replace(/^[a-z]:(?=[\\/])/i, ''))) return null;
  if (/[\\/]$/.test(path)) return null;
  const hasDir = isPath || /[\\/]/.test(path);
  const name = path.split(/[\\/]/).pop() ?? '';
  if (!name || name === '.' || name === '..') return null;
  const lower = name.toLowerCase();
  const byName = FILE_ICON_NAMES[lower];
  if (byName) return byName;
  const dot = lower.lastIndexOf('.');
  if (dot < 0 || dot === lower.length - 1) return null;
  const ext = lower.slice(dot + 1);
  const stem = lower.slice(0, dot);
  // `.env.local`, `.eslintrc`: a dotfile is a file.
  const dotfile = lower.startsWith('.');
  if (!hasDir && !dotfile) {
    // `console.log`, `foo.bar.baz()` read as code, not files.
    if (CODE_STEMS.has(stem) || AMBIGUOUS.has(ext)) return null;
    if (ext === 'js' && LIBRARY_STEMS.has(stem)) return null;
    // A version (`v1.2`, `1.0.28`) or a number is no file.
    if (/^v?\d/.test(stem) && /^\d+$/.test(ext)) return null;
  }
  const byExt = FILE_ICON_EXTENSIONS[ext];
  if (byExt) return byExt;
  // `.env.local` → the `.env` logo.
  const first = dotfile ? FILE_ICON_NAMES[`.${lower.slice(1).split('.')[0]}`] : undefined;
  if (first) return first;
  return hasDir && /^[a-z0-9]{1,6}$/.test(ext) && !/^\d+$/.test(ext) ? FILE_ICON_DEFAULT : null;
}

/** The logo (and its light twin) for this text, or null. */
export function fileIconFor(text: string, isPath = false): FileIcon | null {
  const id = fileIconId(text, isPath);
  if (!id) return null;
  const lightId = FILE_ICON_LIGHT[id];
  return { id, dark: fileIconUrl(id), light: lightId ? fileIconUrl(lightId) : null };
}
