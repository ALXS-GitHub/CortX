import type { ComponentType } from 'react';
import type { LucideIcon } from 'lucide-react';

/**
 * Utilities = the workbench section (things you *run*), as opposed to Tools
 * which is the inventory (things installed on the machine).
 *
 * The `screen` category is a section of its own in the sidebar (Screen): what
 * works over the screen rather than on a file or a text.
 *
 * One folder under `modules/` = one utility. A module ships two files:
 *   - `meta.ts`    default-exports a `UtilityMeta` (eager: needed to draw the grid)
 *   - `index.tsx`  default-exports the panel component (lazy: one chunk per utility)
 *
 * Hard rule: a module never imports `appStore`, `lib/tauri`, or another module.
 * Everything it is allowed to touch arrives through `UtilityContext`. That keeps
 * modules swappable and is the exact seam where a real plugin loader would plug
 * in later, if it ever becomes worth it.
 */

export type UtilityCategory = 'screen' | 'text' | 'color' | 'image' | 'media' | 'files' | 'dev';

/** In display order; their names are in the messages (`tools.utilities.categories`). */
export const UTILITY_CATEGORIES: UtilityCategory[] = ['screen', 'text', 'color', 'image', 'media', 'files', 'dev'];

export interface UtilityMeta {
  /** Must match the folder name under `modules/`. */
  id: string;
  name: string;
  description: string;
  category: UtilityCategory;
  icon: LucideIcon;
  /** Extra search terms (the name and description are already indexed). */
  keywords?: string[];
  /** Nothing to show elsewhere. */
  windowsOnly?: boolean;
  /** A screen tool (works over any app, has a global shortcut): its id. */
  screenTool?: 'draw' | 'picker' | 'ruler' | 'capture' | 'text' | 'zoom';
}

/** Namespaced key/value store so a module can remember its last settings. */
export interface UtilityState {
  get<T>(key: string, fallback: T): T;
  set(key: string, value: unknown): void;
}

export interface PickOptions {
  title?: string;
  multiple?: boolean;
  /** e.g. `[{ name: 'Images', extensions: ['png', 'jpg'] }]` */
  filters?: { name: string; extensions: string[] }[];
}

/** Filesystem access, funnelled so no module ever imports a Tauri plugin. */
export interface UtilityFiles {
  pick(options?: PickOptions): Promise<string[]>;
  pickDirectory(title?: string): Promise<string | null>;
  read(path: string): Promise<Uint8Array>;
  write(path: string, data: Uint8Array): Promise<void>;
  exists(path: string): Promise<boolean>;
  /** Size in bytes, without reading the file. */
  size(path: string): Promise<number>;
  /**
   * Rename (or move) a file or folder. Like the OS call underneath, it may
   * replace an existing file at `to` without asking: check `exists` first.
   */
  rename(from: string, to: string): Promise<void>;
  mkdir(path: string): Promise<void>;
  readDir(path: string): Promise<{ name: string; isDirectory: boolean }[]>;
  reveal(path: string): Promise<void>;
  tempDir(): Promise<string>;
  dirname(path: string): Promise<string>;
  basename(path: string): Promise<string>;
  extname(path: string): Promise<string>;
  join(...parts: string[]): Promise<string>;
  /**
   * A URL the webview can load the file from (a `<video>` preview). The file
   * must also be allowed on the asset protocol by a Rust command first.
   */
  url(path: string): string;
}

/**
 * The whole API surface a module gets. Grows deliberately: anything added here
 * becomes a contract every future module can rely on.
 */
export interface UtilityContext {
  state: UtilityState;
  copy(text: string): Promise<void>;
  files: UtilityFiles;
  /**
   * Call a command of the app's Rust side (a `#[tauri::command]` registered
   * in `src-tauri/src/lib.rs`), for work the webview can't do well: native
   * codecs, big files streamed from disk. Argument names are camelCase (Tauri
   * maps them to the Rust snake_case ones). Rejects with the command's error
   * string.
   */
  invoke<T>(command: string, args?: Record<string, unknown>): Promise<T>;
  /**
   * Subscribe to an event the Rust side emits (a long command's progress).
   * Resolves to the unsubscribe function: call it when the panel unmounts.
   */
  listen<T>(event: string, handler: (payload: T) => void): Promise<() => void>;
}

export interface UtilityPanelProps {
  meta: UtilityMeta;
  ctx: UtilityContext;
}

export type UtilityPanel = ComponentType<UtilityPanelProps>;

export interface UtilityModule {
  meta: UtilityMeta;
  Panel: UtilityPanel;
}
