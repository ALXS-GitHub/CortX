/**
 * The project's files as git lists them (`agent_project_files`), kept a
 * minute per folder: a name in an answer is looked up in memory, the list
 * read once (`fileLookup.ts`).
 */
import { agentProjectFiles } from '@/lib/tauri';
import type { ProjectIndex } from './fileLookup';

const TTL_MS = 60_000;
const cache = new Map<string, { at: number; index: Promise<ProjectIndex | null> }>();

export function projectIndex(cwd: string | undefined): Promise<ProjectIndex | null> {
  if (!cwd) return Promise.resolve(null);
  const hit = cache.get(cwd);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.index;
  const index = agentProjectFiles(cwd)
    .then((p) => ({ root: p.root, files: p.files, complete: !p.truncated }))
    .catch(() => null);
  cache.set(cwd, { at: Date.now(), index });
  return index;
}
