/**
 * The workspace's Files tab: the session folder's file list (git's, or a
 * walk) as a tree, a filter over it, and the way between the absolute paths
 * the conversation names and the tree's relative ones.
 */

export interface TreeNode {
  name: string;
  /** Relative, with `/`. */
  path: string;
  dir: boolean;
  children: TreeNode[];
}

/** Folders first, then files, each by name as a person sorts them. */
function byKind(a: TreeNode, b: TreeNode): number {
  if (a.dir !== b.dir) return a.dir ? -1 : 1;
  return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
}

/** The tree of relative paths (`src/main.rs`…). */
export function buildTree(files: readonly string[]): TreeNode[] {
  const root: TreeNode = { name: '', path: '', dir: true, children: [] };
  const dirs = new Map<string, TreeNode>([['', root]]);
  for (const file of files) {
    const parts = file.split('/').filter(Boolean);
    let parent = root;
    for (let i = 0; i < parts.length; i++) {
      const path = parts.slice(0, i + 1).join('/');
      const last = i === parts.length - 1;
      if (last) {
        parent.children.push({ name: parts[i], path, dir: false, children: [] });
        break;
      }
      let dir = dirs.get(path);
      if (!dir) {
        dir = { name: parts[i], path, dir: true, children: [] };
        dirs.set(path, dir);
        parent.children.push(dir);
      }
      parent = dir;
    }
  }
  for (const dir of dirs.values()) dir.children.sort(byKind);
  return root.children;
}

/** The rows a tree shows with these folders open: each node and its depth. */
export function visibleRows(tree: readonly TreeNode[], expanded: ReadonlySet<string>): { node: TreeNode; depth: number }[] {
  const rows: { node: TreeNode; depth: number }[] = [];
  const walk = (nodes: readonly TreeNode[], depth: number) => {
    for (const node of nodes) {
      rows.push({ node, depth });
      if (node.dir && expanded.has(node.path)) walk(node.children, depth + 1);
    }
  };
  walk(tree, 0);
  return rows;
}

/**
 * The files matching a filter, best first: the name holding the words before
 * the folders holding them; every word must be found (in order or not).
 */
export function filterFiles(files: readonly string[], query: string, limit = 200): string[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const scored: { file: string; score: number }[] = [];
  for (const file of files) {
    const lower = file.toLowerCase();
    if (!words.every((w) => lower.includes(w))) continue;
    const name = lower.slice(lower.lastIndexOf('/') + 1);
    let score = 0;
    for (const w of words) {
      if (name.startsWith(w)) score += 3;
      else if (name.includes(w)) score += 2;
    }
    scored.push({ file, score: score * 1000 - file.length });
  }
  scored.sort((a, b) => b.score - a.score || a.file.localeCompare(b.file));
  return scored.slice(0, limit).map((x) => x.file);
}

/** The folders that hold a file (`a/b/c.ts` → `a`, `a/b`): opened to show it. */
export function parentsOf(rel: string): string[] {
  const parts = rel.split('/');
  return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join('/'));
}

/** `root` + a relative path, with the root's own separator. */
export function joinRoot(root: string, rel: string): string {
  const sep = root.includes('\\') && !root.includes('/') ? '\\' : '/';
  const base = root.replace(/[\\/]+$/, '');
  return `${base}${sep}${sep === '\\' ? rel.replace(/\//g, '\\') : rel}`;
}

/** An absolute path as the tree names it (relative, `/`), or null when outside the root. */
export function relativeTo(root: string, path: string): string | null {
  const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '');
  const base = norm(root);
  const full = norm(path);
  const windows = /^[a-z]:\//i.test(base);
  const same = (a: string, b: string) => (windows ? a.toLowerCase() === b.toLowerCase() : a === b);
  if (full.length <= base.length + 1 || !same(full.slice(0, base.length), base) || full[base.length] !== '/') return null;
  return full.slice(base.length + 1);
}
