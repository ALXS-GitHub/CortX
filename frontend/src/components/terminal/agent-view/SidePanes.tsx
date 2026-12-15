/**
 * The panes of the agent view's side area beside the session's facts
 * (ticket CORT-62), as the Claude desktop app has them:
 *
 * - **Changes**: what the folder changed since the last commit, file by file,
 *   as a diff; a comment on any line, the comments sent to Claude as one
 *   review; then commit, push, or have Claude open the pull request.
 * - **Plan**: the plan Claude proposed last (plan mode), to read beside the work.
 * - **File**: a file read in place (Markdown rendered, code highlighted, images).
 * - **Preview**: a web page — the dev server Claude started — in the pane.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpFromLine,
  ExternalLink,
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  Loader2,
  MessageSquarePlus,
  RefreshCw,
  Send,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { open as openExternal } from '@tauri-apps/plugin-shell';
import { readFile, stat } from '@tauri-apps/plugin-fs';
import { MessageResponse } from '@/components/ai-elements/message';
import {
  agentGitChanges,
  agentGitCommit,
  agentGitDiff,
  agentGitPush,
  openInEditor,
  type GitChangedFile,
  type GitChanges,
} from '@/lib/tauri';
import { msg, useT } from '@/i18n';
import { cn } from '@/lib/utils';
import type { AgentMessage } from '@/types';
import { sendPanePrompt } from './agentGuiStore';
import { parseUnifiedDiff, reviewPrompt, type DiffLine, type ReviewComment } from './diffModel';
import { setSideChanged, setSideUrl, usePaneSide } from './sideArea';
import { localUrls } from './sidePaneModel';
import { imageFileUrl } from './agentImageStore';

const button =
  'inline-flex h-7 items-center gap-1.5 rounded-sm border border-border px-2.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50';

function ask(paneKey: string, text: string) {
  void sendPanePrompt(paneKey, { text, images: [], files: [] });
}

// ---------------------------------------------------------------------------
// Changes
// ---------------------------------------------------------------------------

const STATUS: Record<GitChangedFile['status'], { letter: string; tone: string }> = {
  modified: { letter: 'M', tone: 'text-st-progress' },
  added: { letter: 'A', tone: 'text-st-done' },
  untracked: { letter: 'U', tone: 'text-st-done' },
  deleted: { letter: 'D', tone: 'text-st-blocked' },
  renamed: { letter: 'R', tone: 'text-accent-text' },
  conflicted: { letter: '!', tone: 'text-st-blocked' },
};

export function ChangesPane({ paneKey, cwd, busy }: { paneKey: string; cwd: string; busy: boolean }) {
  const words = useT();
  const t = words.agentPanels.panes.changes;
  const side = usePaneSide(paneKey);
  const [changes, setChanges] = useState<GitChanges | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [comments, setComments] = useState<ReviewComment[]>([]);
  const [committing, setCommitting] = useState(false);
  const [message, setMessage] = useState('');
  const [working, setWorking] = useState<string | null>(null);

  const refresh = useMemo(
    () => () => {
      if (!cwd) return;
      setLoading(true);
      agentGitChanges(cwd)
        .then((c) => {
          setChanges(c);
          setError(null);
        })
        .catch((e) => setError(String(e)))
        .finally(() => setLoading(false));
    },
    [cwd],
  );
  // Again each time Claude is done with a turn: it may have changed files.
  useEffect(() => {
    if (!busy) refresh();
  }, [busy, refresh]);

  const selected = changes?.files.find((f) => f.path === side.changed) ?? null;

  const commit = async () => {
    if (!changes) return;
    setWorking('commit');
    try {
      const summary = await agentGitCommit(changes.root, message);
      toast.success(msg().agentPanels.panes.changes.committed, { description: summary });
      setMessage('');
      setCommitting(false);
      refresh();
    } catch (e) {
      toast.error(msg().agentPanels.panes.changes.commitFailed, { description: String(e) });
    } finally {
      setWorking(null);
    }
  };
  const push = async () => {
    if (!changes) return;
    setWorking('push');
    try {
      await agentGitPush(changes.root);
      toast.success(msg().agentPanels.panes.changes.pushed(changes.branch));
      refresh();
    } catch (e) {
      toast.error(msg().agentPanels.panes.changes.pushFailed, { description: String(e) });
    } finally {
      setWorking(null);
    }
  };

  if (!cwd) return <p className="p-4 text-sm text-muted-foreground">{t.noFolder}</p>;
  if (error)
    return (
      <p className="p-4 text-sm text-muted-foreground">
        {error === 'Not a git repository' ? t.notRepo : error}
      </p>
    );
  if (!changes) return <Spinner />;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-border/60 px-3 py-2 text-xs">
        <GitBranch className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="truncate font-mono text-foreground">{changes.branch ?? t.detached}</span>
        {changes.ahead ? <span className="shrink-0 text-faint">{t.toPush(changes.ahead)}</span> : null}
        <span className="ml-auto shrink-0 text-faint">
          {t.files(changes.files.length)}
        </span>
        <button
          type="button"
          onClick={refresh}
          className="grid size-6 place-items-center rounded-sm text-muted-foreground hover:bg-accent"
          title={words.common.refresh}
        >
          <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} />
        </button>
      </div>

      {changes.files.length === 0 ? (
        <p className="p-4 text-sm text-muted-foreground">{t.nothing}</p>
      ) : (
        <ul className={cn('shrink-0 overflow-y-auto border-b border-border/60 py-1', selected ? 'max-h-40' : 'min-h-0 flex-1')}>
          {changes.files.map((f) => {
            const st = STATUS[f.status];
            const slash = f.path.lastIndexOf('/');
            const count = comments.filter((c) => c.path === f.path).length;
            return (
              <li key={f.path}>
                <button
                  type="button"
                  onClick={() => setSideChanged(paneKey, f.path === side.changed ? null : f.path)}
                  className={cn(
                    'flex w-full items-center gap-2 px-3 py-1 text-left text-xs hover:bg-accent/60',
                    f.path === side.changed && 'bg-accent',
                  )}
                  title={f.path}
                >
                  <span className={cn('w-3 shrink-0 text-center font-mono font-semibold', st.tone)}>{st.letter}</span>
                  <span className="min-w-0 flex-1 truncate">
                    <span className="text-foreground">{f.path.slice(slash + 1)}</span>
                    {slash > 0 && <span className="ml-1.5 text-faint">{f.path.slice(0, slash)}</span>}
                  </span>
                  {count > 0 && <span className="shrink-0 rounded-full bg-primary/15 px-1.5 text-[10px] text-primary">{count}</span>}
                  <span className="shrink-0 font-mono text-[11px]">
                    {f.added ? <span className="text-st-done">+{f.added}</span> : null}
                    {f.removed ? <span className="ml-1 text-st-blocked">−{f.removed}</span> : null}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {selected && (
        <DiffView
          key={selected.path}
          root={changes.root}
          file={selected}
          comments={comments.filter((c) => c.path === selected.path)}
          onComment={(c) => setComments((all) => [...all, c])}
          onRemove={(c) => setComments((all) => all.filter((x) => x !== c))}
        />
      )}

      <div className="mt-auto shrink-0 space-y-2 border-t border-border/60 p-2.5">
        {comments.length > 0 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                ask(paneKey, reviewPrompt(comments));
                setComments([]);
              }}
              className="inline-flex h-7 items-center gap-1.5 rounded-sm bg-primary px-2.5 text-xs font-medium text-primary-foreground hover:bg-accent-hover"
            >
              <Send className="size-3.5" />
              {t.send(comments.length)}
            </button>
            <button type="button" onClick={() => setComments([])} className="text-xs text-muted-foreground hover:text-foreground">
              {t.discard}
            </button>
          </div>
        )}
        {committing ? (
          <div className="space-y-1.5">
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={3}
              autoFocus
              placeholder={t.message}
              className="block w-full resize-none rounded-sm border border-border bg-background/60 px-2 py-1.5 text-xs text-foreground outline-none focus:border-accent-text/60"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void commit();
                if (e.key === 'Escape') setCommitting(false);
              }}
            />
            <div className="flex flex-wrap items-center gap-1.5">
              <button type="button" disabled={!message.trim() || !!working} onClick={() => void commit()} className={button}>
                {working === 'commit' ? <Loader2 className="size-3.5 animate-spin" /> : <GitCommitHorizontal className="size-3.5" />}
                {t.commitAll}
              </button>
              <button
                type="button"
                onClick={() => {
                  ask(paneKey, 'Commit the current changes with a clear, conventional commit message (do not push).');
                  setCommitting(false);
                }}
                className={button}
              >
                {t.letClaude}
              </button>
              <button type="button" onClick={() => setCommitting(false)} className="text-xs text-muted-foreground hover:text-foreground">
                {words.common.cancel}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" disabled={changes.files.length === 0} onClick={() => setCommitting(true)} className={button}>
              <GitCommitHorizontal className="size-3.5" />
              {t.commit}
            </button>
            <button type="button" disabled={!!working || !changes.branch} onClick={() => void push()} className={button}>
              {working === 'push' ? <Loader2 className="size-3.5 animate-spin" /> : <ArrowUpFromLine className="size-3.5" />}
              {t.push}
            </button>
            <button
              type="button"
              disabled={!changes.branch}
              onClick={() =>
                ask(
                  paneKey,
                  'Open a pull request for the current branch: commit what is left if needed, push the branch, then create the PR (gh) with a clear title and a description of the changes.',
                )
              }
              className={button}
              title={t.prHint}
            >
              <GitPullRequest className="size-3.5" />
              {t.createPr}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function DiffView({
  root,
  file,
  comments,
  onComment,
  onRemove,
}: {
  root: string;
  file: GitChangedFile;
  comments: ReviewComment[];
  onComment: (c: ReviewComment) => void;
  onRemove: (c: ReviewComment) => void;
}) {
  const words = useT();
  const t = words.agentPanels.panes.diff;
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  useEffect(() => {
    let alive = true;
    agentGitDiff(root, file.path, file.status === 'untracked')
      .then((t) => alive && setText(t))
      .catch((e) => alive && setError(String(e)));
    return () => {
      alive = false;
    };
  }, [root, file.path, file.status]);
  const diff = useMemo(() => (text === null ? null : parseUnifiedDiff(text)), [text]);

  if (error) return <p className="p-3 text-xs text-st-blocked">{error}</p>;
  if (!diff) return <Spinner />;
  if (diff.binary) return <p className="p-3 text-xs text-muted-foreground">{t.binary}</p>;
  if (diff.hunks.length === 0) return <p className="p-3 text-xs text-muted-foreground">{t.noLine}</p>;

  const where = (l: DiffLine) => (l.newNo !== null ? `L${l.newNo}` : `removed L${l.oldNo}`);
  return (
    <div className="av-code min-h-0 flex-1 overflow-auto font-mono text-[12px] leading-5">
      <div className="flex items-center gap-2 px-3 py-1.5 font-sans text-[11px] text-faint">
        <span className="truncate">{file.path}</span>
        <button
          type="button"
          onClick={() => void openInEditor(`${root}/${file.path}`)}
          className="ml-auto shrink-0 hover:text-foreground"
          title={t.openInEditor}
        >
          <ExternalLink className="size-3.5" />
        </button>
      </div>
      {diff.hunks.map((h, hi) => (
        <div key={hi} className="mb-2">
          <div className="bg-muted/50 px-3 py-0.5 text-[11px] text-faint">{h.header ? `@@ ${h.header}` : '@@'}</div>
          {h.lines.map((l, li) => {
            const id = `${hi}:${li}`;
            const here = comments.filter((c) => c.where === where(l));
            return (
              <div key={id}>
                <div className={cn('group/line flex', l.kind === 'add' && 'bg-st-done/12', l.kind === 'del' && 'bg-st-blocked/12')}>
                  <span className="w-9 shrink-0 pr-1 text-right text-faint select-none">{l.oldNo ?? ''}</span>
                  <span className="w-9 shrink-0 pr-1 text-right text-faint select-none">{l.newNo ?? ''}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(id);
                      setDraft('');
                    }}
                    className="grid w-5 shrink-0 place-items-center text-primary opacity-0 group-hover/line:opacity-100"
                    title={t.commentLine}
                    aria-label={t.commentLine}
                  >
                    <MessageSquarePlus className="size-3" />
                  </button>
                  <span
                    className={cn(
                      'w-3 shrink-0 select-none',
                      l.kind === 'add' ? 'text-st-done' : l.kind === 'del' ? 'text-st-blocked' : 'text-faint',
                    )}
                  >
                    {l.kind === 'add' ? '+' : l.kind === 'del' ? '−' : ' '}
                  </span>
                  <span className="min-w-0 flex-1 pr-3 whitespace-pre-wrap break-all text-foreground">{l.text || ' '}</span>
                </div>
                {here.map((c, ci) => (
                  <div
                    key={ci}
                    className="mx-3 my-1 flex items-start gap-2 rounded-md border border-primary/30 bg-primary/5 px-2 py-1 font-sans text-xs text-foreground"
                  >
                    <span className="min-w-0 flex-1 whitespace-pre-wrap">{c.text}</span>
                    <button
                      type="button"
                      onClick={() => onRemove(c)}
                      className="shrink-0 text-faint hover:text-st-blocked"
                      aria-label={t.removeComment}
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                ))}
                {editing === id && (
                  <div className="mx-3 my-1 space-y-1 font-sans">
                    <textarea
                      autoFocus
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      rows={2}
                      placeholder={t.placeholder}
                      className="block w-full resize-none rounded-sm border border-border bg-background px-2 py-1 text-xs text-foreground outline-none focus:border-accent-text/60"
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') setEditing(null);
                        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && draft.trim()) {
                          onComment({ path: file.path, where: where(l), code: l.text, text: draft });
                          setEditing(null);
                        }
                      }}
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={!draft.trim()}
                        onClick={() => {
                          onComment({ path: file.path, where: where(l), code: l.text, text: draft });
                          setEditing(null);
                        }}
                        className="text-xs font-medium text-primary hover:underline disabled:opacity-50"
                      >
                        {t.addComment}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditing(null)}
                        className="text-xs text-muted-foreground hover:text-foreground"
                      >
                        {words.common.cancel}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function Spinner() {
  return (
    <div className="flex items-center justify-center gap-2 p-6 text-sm text-muted-foreground">
      <Loader2 className="size-4 animate-spin" />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Plan
// ---------------------------------------------------------------------------

export function PlanPane({ plan }: { plan: string | null }) {
  const t = useT().agentPanels.panes.plan;
  if (!plan) return <p className="p-4 text-sm text-muted-foreground">{t.none}</p>;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 text-sm">
      <MessageResponse>{plan}</MessageResponse>
    </div>
  );
}

// ---------------------------------------------------------------------------
// File
// ---------------------------------------------------------------------------

const IMAGE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
};

const FENCE_LANG: Record<string, string> = {
  ts: 'ts',
  tsx: 'tsx',
  js: 'js',
  jsx: 'jsx',
  rs: 'rust',
  py: 'python',
  json: 'json',
  toml: 'toml',
  yaml: 'yaml',
  yml: 'yaml',
  css: 'css',
  html: 'html',
  sh: 'bash',
  go: 'go',
  java: 'java',
  sql: 'sql',
  csv: 'csv',
};

/** Enough of a text file to read here; the editor has the rest. */
const SHOWN_BYTES = 512_000;
/** Past this, not read at all (a log, a dump): the editor opens it. */
const READ_LIMIT = 8_000_000;

/** A file to show: an image's URL, or the beginning of a text. */
async function readShown(path: string, image: boolean): Promise<{ contents: string | null; truncated: boolean; error: string | null }> {
  const t = msg().agentPanels.panes.file;
  try {
    if (image) return { contents: await imageFileUrl(path), truncated: false, error: null };
    const info = await stat(path);
    if (info.isDirectory) return { contents: null, truncated: false, error: t.folder };
    if (info.size > READ_LIMIT) return { contents: null, truncated: false, error: t.tooBig };
    const bytes = await readFile(path);
    const head = bytes.subarray(0, SHOWN_BYTES);
    // A NUL in its beginning: not text.
    if (head.subarray(0, 8000).includes(0)) return { contents: null, truncated: false, error: t.binary };
    return { contents: new TextDecoder().decode(head), truncated: bytes.length > SHOWN_BYTES, error: null };
  } catch (e) {
    return { contents: null, truncated: false, error: `${t.readFailed}: ${e instanceof Error ? e.message : String(e)}` };
  }
}

export function FilePane({ paneKey, path }: { paneKey: string; path: string | null }) {
  const t = useT().agentPanels.panes.file;
  const [state, setState] = useState<{ path: string; contents: string | null; truncated: boolean; error: string | null } | null>(null);
  const ext = path?.split('.').pop()?.toLowerCase() ?? '';
  const image = IMAGE_TYPES[ext];
  // Read from the disk by CortX itself: no agent needed (nor started) for it.
  useEffect(() => {
    if (!path) return;
    let alive = true;
    void readShown(path, !!image).then((read) => alive && setState({ path, ...read }));
    return () => {
      alive = false;
    };
  }, [paneKey, path, image]);

  if (!path) return <p className="p-4 text-sm text-muted-foreground">{t.none}</p>;
  const current = state?.path === path ? state : null;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-border/60 px-3 py-2 text-xs">
        <span className="min-w-0 flex-1 truncate font-mono text-foreground" title={path}>
          {path.split(/[\\/]/).pop()}
        </span>
        <button type="button" onClick={() => void openInEditor(path)} className={button}>
          <ExternalLink className="size-3.5" />
          {t.editor}
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-4 py-3 text-sm">
        {!current ? (
          <Spinner />
        ) : current.error ? (
          <p className="text-muted-foreground">{current.error}</p>
        ) : image ? (
          <img src={current.contents ?? ''} alt={path} className="max-w-full rounded-md" />
        ) : ext === 'md' || ext === 'markdown' || ext === 'mdx' ? (
          <MessageResponse>{current.contents ?? ''}</MessageResponse>
        ) : (
          <MessageResponse>{`\`\`\`\`${FENCE_LANG[ext] ?? ''}\n${current.contents ?? ''}\n\`\`\`\``}</MessageResponse>
        )}
        {current?.truncated && <p className="mt-2 text-xs text-faint">{t.truncated}</p>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Preview
// ---------------------------------------------------------------------------

/** The address bar: what you type, until Enter. Starts over on each page shown. */
function AddressField({ initial, onGo }: { initial: string; onGo: (value: string) => void }) {
  const [field, setField] = useState(initial);
  return (
    <input
      value={field}
      onChange={(e) => setField(e.target.value)}
      onKeyDown={(e) => e.key === 'Enter' && onGo(field)}
      placeholder="localhost:5173"
      className="h-7 min-w-0 flex-1 rounded-sm border border-border bg-background/60 px-2 font-mono text-xs text-foreground outline-none focus:border-accent-text/60"
    />
  );
}

export function PreviewPane({ paneKey, messages }: { paneKey: string; messages: readonly AgentMessage[] }) {
  const t = useT().agentPanels.panes.preview;
  const side = usePaneSide(paneKey);
  const found = useMemo(() => localUrls(messages), [messages]);
  const url = side.url ?? found[0] ?? null;
  const [reload, setReload] = useState(0);
  const frameRef = useRef<HTMLIFrameElement>(null);

  const go = (value: string) => {
    const v = value.trim();
    if (!v) return;
    setSideUrl(paneKey, /^https?:\/\//.test(v) ? v : `http://${v}`);
    setReload((n) => n + 1);
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-1.5 border-b border-border/60 px-2 py-1.5">
        <AddressField key={url ?? ''} initial={url ?? ''} onGo={go} />
        <button
          type="button"
          onClick={() => setReload((n) => n + 1)}
          disabled={!url}
          className="grid size-7 place-items-center rounded-sm text-muted-foreground hover:bg-accent disabled:opacity-50"
          title={t.reload}
        >
          <RefreshCw className="size-3.5" />
        </button>
        <button
          type="button"
          onClick={() => url && void openExternal(url)}
          disabled={!url}
          className="grid size-7 place-items-center rounded-sm text-muted-foreground hover:bg-accent disabled:opacity-50"
          title={t.openInBrowser}
        >
          <ExternalLink className="size-3.5" />
        </button>
      </div>
      {found.length > 0 && (
        <div className="flex shrink-0 flex-wrap gap-1 border-b border-border/60 px-2 py-1.5">
          {found.map((u) => (
            <button
              key={u}
              type="button"
              onClick={() => go(u)}
              className={cn(
                'rounded-full border px-2 py-0.5 font-mono text-[11px]',
                u === url ? 'border-primary/50 text-primary' : 'border-border text-muted-foreground hover:text-foreground',
              )}
            >
              {u.replace(/^https?:\/\//, '')}
            </button>
          ))}
        </div>
      )}
      {url ? (
        <iframe key={`${url}#${reload}`} ref={frameRef} src={url} title={t.title} className="min-h-0 w-full flex-1 bg-white" />
      ) : (
        <p className="p-4 text-sm text-muted-foreground">{t.none}</p>
      )}
    </div>
  );
}
