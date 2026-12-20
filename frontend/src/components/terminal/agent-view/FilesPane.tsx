/**
 * The workspace's Files tab (ticket CORT-62), as the Claude desktop app has
 * one beside the chat: the session folder's tree on the right (as git sees
 * it: ignored files left out), with a filter; the file picked, read, on the
 * left. A file's @ button mentions it in the message being written; a path
 * in the conversation opens here from its link panel ("Show in Files").
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AtSign,
  ChevronRight,
  ChevronsDownUp,
  File as FileIcon,
  Folder,
  FolderOpen,
  ListTree,
  Loader2,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { useT } from '@/i18n';
import { agentProjectFiles, type ProjectFiles } from '@/lib/tauri';
import { cn } from '@/lib/utils';
import { buildTree, filterFiles, joinRoot, parentsOf, relativeTo, visibleRows } from './fileTree';
import { FileLogo } from './FileLogo';
import { FilePane } from './SidePanes';
import { setSideFile, usePaneSide } from './sideArea';
import { insertComposerText } from './turnActions';

/** Open folders and the tree's visibility, per pane: kept while another tab shows. */
const memory = new Map<string, { expanded: Set<string>; tree: boolean }>();

function remembered(paneKey: string) {
  let m = memory.get(paneKey);
  if (!m) memory.set(paneKey, (m = { expanded: new Set(), tree: true }));
  return m;
}

const iconButton =
  'grid size-6 shrink-0 place-items-center rounded-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground';

export function FilesPane({ paneKey, cwd, busy }: { paneKey: string; cwd: string; busy: boolean }) {
  const t = useT().agentPanels.files;
  const side = usePaneSide(paneKey);
  const [list, setList] = useState<{ cwd: string; files: ProjectFiles | null; error: string | null } | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(() => remembered(paneKey).expanded);
  const [showTree, setShowTree] = useState(() => remembered(paneKey).tree);
  const [query, setQuery] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    remembered(paneKey).expanded = expanded;
    remembered(paneKey).tree = showTree;
  }, [paneKey, expanded, showTree]);

  const current = list?.cwd === cwd ? list : null;
  // Read once the tab shows, even while Claude works (else the tree said
  // "Reading the folder…" until the turn ended); again when asked, and when a
  // turn ends (Claude may have written files).
  const firstRead = busy && !current;
  useEffect(() => {
    if (!cwd || (busy && !firstRead)) return;
    let alive = true;
    agentProjectFiles(cwd)
      .then((files) => alive && setList({ cwd, files, error: null }))
      .catch((e) => alive && setList({ cwd, files: null, error: String(e) }));
    return () => {
      alive = false;
    };
    // During a turn, only the first read: none again until the turn ends.
  }, [cwd, busy, reload, firstRead]);
  const files = current?.files;
  const tree = useMemo(() => buildTree(files?.files ?? []), [files]);
  const rows = useMemo(() => visibleRows(tree, expanded), [tree, expanded]);
  const matches = useMemo(() => filterFiles(files?.files ?? [], query), [files, query]);
  const dirs = useMemo(() => new Set((files?.files ?? []).flatMap(parentsOf)), [files]);

  // The file shown, as the tree names it; its folders opened to show it
  // (once per file asked for). A folder named in the conversation: opened in
  // the tree, nothing to read.
  const selected = files && side.file ? relativeTo(files.root, side.file) : null;
  const selectedDir = !!selected && dirs.has(selected);
  const [shownFor, setShownFor] = useState<string | null>(null);
  if (files && side.file && shownFor !== side.file) {
    setShownFor(side.file);
    if (selected) setExpanded((s) => new Set([...s, ...parentsOf(selected), ...(selectedDir ? [selected] : [])]));
  }

  const toggle = useCallback((path: string) => {
    setExpanded((s) => {
      const next = new Set(s);
      if (!next.delete(path)) next.add(path);
      return next;
    });
  }, []);
  const open = (rel: string) => files && setSideFile(paneKey, joinRoot(files.root, rel));
  const mention = (rel: string) => insertComposerText(paneKey, `@${rel} `);

  const fileRow = (rel: string, label: string, depth: number, hint?: string) => (
    <div
      key={rel}
      className={cn(
        'group flex h-6 items-center gap-1 rounded-sm pr-1 text-xs',
        rel === selected ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
      )}
      style={{ paddingLeft: 6 + depth * 12 }}
    >
      <button type="button" onClick={() => open(rel)} className="flex min-w-0 flex-1 items-center gap-1.5 text-left" title={rel}>
        <span className="size-3 shrink-0" />
        <FileLogo text={rel} isPath className="size-3.5" fallback={<FileIcon className="size-3.5 shrink-0 text-faint" />} />
        <span className="truncate">{label}</span>
        {hint && <span className="min-w-0 truncate text-[11px] text-faint">{hint}</span>}
      </button>
      <button
        type="button"
        onClick={() => mention(rel)}
        className="hidden size-5 shrink-0 place-items-center rounded-sm text-faint group-hover:grid hover:bg-background/60 hover:text-foreground"
        title={t.mention(rel)}
        aria-label={t.mention(rel)}
      >
        <AtSign className="size-3" />
      </button>
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        {side.file && !selectedDir ? (
          <FilePane paneKey={paneKey} path={side.file} />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 px-8 text-center">
            <Folder className="size-6 text-faint" />
            <p className="text-sm text-foreground">{t.emptyTitle}</p>
            <p className="max-w-xs text-xs text-muted-foreground">{t.emptyHint}</p>
          </div>
        )}
      </div>
      {showTree ? (
        <div className="flex w-60 shrink-0 flex-col border-l border-border/60">
          <div className="flex shrink-0 items-center gap-1 border-b border-border/60 px-1.5 py-1.5">
            <label className="flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-sm border border-border bg-background/60 px-2 focus-within:border-accent-text/60">
              <Search className="size-3 shrink-0 text-faint" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setQuery('');
                  if (e.key === 'Enter' && matches[0]) open(matches[0]);
                }}
                placeholder={t.filter}
                className="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-faint"
              />
              {query && (
                <button type="button" onClick={() => setQuery('')} className="text-faint hover:text-foreground" aria-label={t.clear}>
                  <X className="size-3" />
                </button>
              )}
            </label>
            <button type="button" onClick={() => setExpanded(new Set())} className={iconButton} title={t.collapse}>
              <ChevronsDownUp className="size-3.5" />
            </button>
            <button type="button" onClick={() => setReload((n) => n + 1)} className={iconButton} title={t.refresh}>
              <RefreshCw className="size-3.5" />
            </button>
            <button type="button" onClick={() => setShowTree(false)} className={iconButton} title={t.hideTree}>
              <ListTree className="size-3.5" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-1">
            {!current ? (
              <p className="flex items-center gap-2 p-3 text-xs text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" /> {t.loading}
              </p>
            ) : current.error ? (
              <p className="p-3 text-xs text-st-blocked">{current.error}</p>
            ) : files && files.files.length === 0 ? (
              <p className="p-3 text-xs text-muted-foreground">{t.none}</p>
            ) : query ? (
              matches.length === 0 ? (
                <p className="p-3 text-xs text-muted-foreground">{t.noMatch}</p>
              ) : (
                matches.map((rel) => {
                  const cut = rel.lastIndexOf('/');
                  return fileRow(rel, rel.slice(cut + 1), 0, cut > 0 ? rel.slice(0, cut) : undefined);
                })
              )
            ) : (
              rows.map(({ node, depth }) =>
                node.dir ? (
                  <button
                    key={node.path}
                    type="button"
                    onClick={() => toggle(node.path)}
                    className="flex h-6 w-full items-center gap-1.5 rounded-sm pr-1 text-left text-xs text-muted-foreground hover:bg-accent/60 hover:text-foreground"
                    style={{ paddingLeft: 6 + depth * 12 }}
                    title={node.path}
                  >
                    <ChevronRight className={cn('size-3 shrink-0 transition-transform', expanded.has(node.path) && 'rotate-90')} />
                    {expanded.has(node.path) ? (
                      <FolderOpen className="size-3.5 shrink-0 text-faint" />
                    ) : (
                      <Folder className="size-3.5 shrink-0 text-faint" />
                    )}
                    <span className="truncate">{node.name}</span>
                  </button>
                ) : (
                  fileRow(node.path, node.name, depth)
                ),
              )
            )}
            {files?.truncated && <p className="p-2 text-[11px] text-faint">{t.truncated(files.files.length)}</p>}
            {files && !files.git && files.files.length > 0 && <p className="p-2 text-[11px] text-faint">{t.notGit}</p>}
          </div>
        </div>
      ) : (
        <div className="flex shrink-0 flex-col border-l border-border/60 p-1">
          <button type="button" onClick={() => setShowTree(true)} className={iconButton} title={t.showTree}>
            <ListTree className="size-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
