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
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpFromLine,
  Check,
  ClipboardCopy,
  Copy,
  Expand,
  ExternalLink,
  FolderOpen,
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  Loader2,
  MessageSquarePlus,
  Minus,
  Monitor,
  Plus,
  RefreshCw,
  Send,
  Smartphone,
  Tablet,
  Trash2,
  WrapText,
} from 'lucide-react';
import type { HighlightOptions } from 'streamdown';
import { writeText } from '@tauri-apps/plugin-clipboard-manager';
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
  revealInFileManager,
  type GitChangedFile,
  type GitChanges,
} from '@/lib/tauri';
import { msg, useT } from '@/i18n';
import { cn } from '@/lib/utils';
import type { AgentMessage } from '@/types';
import { sendPanePrompt } from './agentGuiStore';
import { parseUnifiedDiff, reviewPrompt, type DiffLine, type ReviewComment } from './diffModel';
import {
  PREVIEW_FITS,
  PREVIEW_WIDTHS,
  PREVIEW_ZOOMS,
  setFileWrap,
  setPreviewFit,
  setSideChanged,
  setSideUrl,
  usePaneSide,
  useWorkspaceView,
  zoomPreview,
  type PreviewFit,
} from './sideArea';
import { codeHighlighter, langOf } from './codeHighlighter';
import { FileLogo } from './FileLogo';
import { previewGeometry, type PreviewBox } from './previewGeometry';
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

/** Past this, a file shows as plain text: highlighting it would stall the pane. */
const HIGHLIGHT_LIMIT = 200_000;

type CodeToken = { content: string; htmlStyle?: Record<string, string> | string; color?: string };

/** A token's colours: the light theme's, and the dark one's for `dark:`. */
function tokenStyle(token: CodeToken): React.CSSProperties | undefined {
  const style = typeof token.htmlStyle === 'object' ? token.htmlStyle : null;
  const light = style?.color ?? token.color;
  const dark = style?.['--shiki-dark'];
  if (!light && !dark) return undefined;
  return {
    '--tc': light ?? 'inherit',
    '--shiki-dark': dark ?? light ?? 'inherit',
    ...(style?.['font-style'] ? { fontStyle: style['font-style'] } : {}),
    ...(style?.['font-weight'] ? { fontWeight: style['font-weight'] } : {}),
  } as React.CSSProperties;
}

/**
 * A text file as an editor shows it: line numbers, the language's colours
 * (the agent view's grammars, `codeHighlighter.ts`), long lines scrolling or
 * wrapped. The numbers are not selectable: a selection copies the code alone.
 */
function CodeView({ code, ext, wrap }: { code: string; ext: string; wrap: boolean }) {
  const lang = code.length <= HIGHLIGHT_LIMIT ? langOf(ext) : null;
  const plain = useMemo(() => code.replace(/\n$/, '').split('\n'), [code]);
  const [colored, setColored] = useState<{ code: string; lang: string; lines: CodeToken[][] } | null>(null);
  useEffect(() => {
    if (!lang) return;
    let alive = true;
    const done = (r: { tokens: unknown[][] }) => {
      const tokens = r.tokens as CodeToken[][];
      // The final newline ends the last line; it opens no new one.
      const lines = tokens.length > 1 && tokens[tokens.length - 1].length === 0 && code.endsWith('\n') ? tokens.slice(0, -1) : tokens;
      if (alive) setColored({ code, lang, lines });
    };
    const hit = codeHighlighter.highlight({ code, language: lang, themes: ['github-light', 'github-dark'] } as HighlightOptions, done);
    if (hit) void Promise.resolve().then(() => done(hit));
    return () => {
      alive = false;
    };
  }, [code, lang]);
  const lines = colored && colored.code === code && colored.lang === lang ? colored.lines : null;
  const count = lines ? lines.length : plain.length;
  const gutter = `${String(count).length + 1}ch`;
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <div className={cn('py-2 font-mono text-[12px] leading-[1.6] text-foreground', wrap ? 'min-w-0' : 'w-max min-w-full')}>
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className="flex hover:bg-accent/40">
            <span className="shrink-0 select-none pr-4 pl-3 text-right text-faint tabular-nums" style={{ width: `calc(${gutter} + 1.75rem)` }} aria-hidden>
              {i + 1}
            </span>
            <span className={cn('min-w-0 flex-1 pr-4', wrap ? 'whitespace-pre-wrap [overflow-wrap:anywhere]' : 'whitespace-pre')}>
              {lines
                ? lines[i].length === 0
                  ? ' '
                  : lines[i].map((token, j) => {
                      const style = tokenStyle(token);
                      return (
                        <span key={j} style={style} className={style ? 'text-[var(--tc)] dark:text-[var(--shiki-dark)]' : undefined}>
                          {token.content}
                        </span>
                      );
                    })
                : plain[i] || ' '}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** An icon button of the file's bar. */
function BarButton({ title, onClick, on, children }: { title: string; onClick: () => void; on?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={title}
      aria-pressed={on}
      className={cn(
        'grid size-7 shrink-0 place-items-center rounded-sm transition-colors hover:bg-accent hover:text-foreground',
        on ? 'bg-accent text-foreground' : 'text-muted-foreground',
      )}
    >
      {children}
    </button>
  );
}

export function FilePane({ paneKey, path }: { paneKey: string; path: string | null }) {
  const t = useT().agentPanels.panes.file;
  const wrap = useWorkspaceView((v) => v.wrap);
  const [state, setState] = useState<{ path: string; contents: string | null; truncated: boolean; error: string | null } | null>(null);
  const [source, setSource] = useState(false);
  const [copied, setCopied] = useState(false);
  const ext = path?.split('.').pop()?.toLowerCase() ?? '';
  const image = IMAGE_TYPES[ext];
  const markdown = ext === 'md' || ext === 'markdown' || ext === 'mdx';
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
  const text = current && !current.error && !image ? (current.contents ?? '') : null;
  const name = path.split(/[\\/]/).pop() ?? path;
  const failed = (err: unknown) => toast.error(t.actionFailed, { description: err instanceof Error ? err.message : String(err) });
  const copy = () => {
    if (text === null) return;
    void writeText(text)
      .then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1500);
      })
      .catch(failed);
  };
  const lines = text === null ? 0 : text.replace(/\n$/, '').split('\n').length;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="@container flex h-10 shrink-0 items-center gap-0.5 overflow-hidden border-b border-border/60 pr-1.5 pl-3 text-xs">
        <FileLogo text={path} isPath className="mr-1.5 size-4" />
        <span className="min-w-12 truncate font-mono text-foreground" title={text !== null ? `${path}\n${t.lines(lines)}` : path}>
          {name}
        </span>
        {text !== null && <span className="ml-2 hidden shrink-0 text-faint tabular-nums @lg:inline">{t.lines(lines)}</span>}
        <span className="min-w-1 flex-1" />
        {markdown && text !== null && (
          <div className="mr-1 flex shrink-0 rounded-sm border border-border/70 p-0.5">
            {[false, true].map((src) => (
              <button
                key={String(src)}
                type="button"
                onClick={() => setSource(src)}
                className={cn(
                  'rounded-[3px] px-2 py-0.5 transition-colors',
                  source === src ? 'bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {src ? t.source : t.rendered}
              </button>
            ))}
          </div>
        )}
        {text !== null && (!markdown || source) && (
          <BarButton title={t.wrap} on={wrap} onClick={() => setFileWrap(!wrap)}>
            <WrapText className="size-3.5" />
          </BarButton>
        )}
        {text !== null && (
          <BarButton title={copied ? t.copied : t.copy} onClick={copy}>
            {copied ? <Check className="size-3.5 text-primary" /> : <Copy className="size-3.5" />}
          </BarButton>
        )}
        <BarButton title={t.copyPath} onClick={() => void writeText(path).catch(failed)}>
          <ClipboardCopy className="size-3.5" />
        </BarButton>
        <BarButton title={t.reveal} onClick={() => void revealInFileManager(path).catch(failed)}>
          <FolderOpen className="size-3.5" />
        </BarButton>
        <button
          type="button"
          onClick={() => void openInEditor(path).catch(failed)}
          title={t.editor}
          aria-label={t.editor}
          className={cn(button, 'ml-1 shrink-0 px-1.5 @md:px-2.5')}
        >
          <ExternalLink className="size-3.5" />
          <span className="hidden @md:inline">{t.editor}</span>
        </button>
      </div>
      {!current ? (
        <div className="p-4">
          <Spinner />
        </div>
      ) : current.error ? (
        <p className="p-4 text-sm text-muted-foreground">{current.error}</p>
      ) : image ? (
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-4">
          <img src={current.contents ?? ''} alt={name} className="max-h-full max-w-full rounded-md object-contain shadow-sm" />
        </div>
      ) : markdown && !source ? (
        <div className="min-h-0 flex-1 overflow-auto px-5 py-4 text-sm">
          <MessageResponse>{current.contents ?? ''}</MessageResponse>
        </div>
      ) : (
        <CodeView code={current.contents ?? ''} ext={ext} wrap={wrap} />
      )}
      {current?.truncated && <p className="shrink-0 border-t border-border/60 px-3 py-1.5 text-xs text-faint">{t.truncated}</p>}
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

/** The product of the CSS zooms on the element and above it. */
function cssZoomAbove(el: Element): number {
  let z = 1;
  for (let e: Element | null = el; e; e = e.parentElement) {
    const v = parseFloat(getComputedStyle(e).zoom);
    if (Number.isFinite(v) && v > 0) z *= v;
  }
  return z;
}

/** The probe frame's width, in the box's CSS px. */
const PROBE_WIDTH = 1000;

/**
 * The page, at the width and scale the fit and the zoom ask for
 * (`previewGeometry.ts`), whatever the agent view's own zoom.
 */
function PreviewFrame({ src, title, fit, zoom }: { src: string; title: string; fit: PreviewFit; zoom: number }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const probeRef = useRef<HTMLIFrameElement>(null);
  const [box, setBox] = useState<PreviewBox | null>(null);
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => {
      const inner = probeRef.current?.contentWindow?.innerWidth;
      setBox({
        width: el.clientWidth,
        height: el.clientHeight,
        zoom: cssZoomAbove(el),
        inherit: inner ? inner / PROBE_WIDTH : 1,
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    const probe = probeRef.current;
    probe?.addEventListener('load', measure);
    return () => {
      observer.disconnect();
      probe?.removeEventListener('load', measure);
    };
  }, []);
  const g = box && box.width > 0 ? previewGeometry(box, fit === 'pane' ? null : PREVIEW_WIDTHS[fit], zoom) : null;
  return (
    <div ref={boxRef} className={cn('relative min-h-0 flex-1', g && g.width * g.scale > box!.width + 0.5 ? 'overflow-x-auto overflow-y-hidden' : 'overflow-hidden', fit !== 'pane' && 'bg-muted/40')}>
      <div aria-hidden className="pointer-events-none absolute top-0 left-0 h-0 w-0 overflow-hidden">
        <iframe ref={probeRef} srcDoc="" tabIndex={-1} title="" style={{ width: PROBE_WIDTH, height: 10, border: 0, visibility: 'hidden' }} />
      </div>
      {g && (
        <div style={{ width: Math.max(box!.width, g.width * g.scale), height: box!.height, position: 'relative' }}>
          <iframe
            src={src}
            title={title}
            className={cn('absolute top-0 border-0 bg-white', fit !== 'pane' && 'shadow-pop')}
            style={{ left: g.left, width: g.width, height: g.height, transform: `scale(${g.scale})`, transformOrigin: '0 0' }}
          />
        </div>
      )}
    </div>
  );
}

const FIT_ICONS: Record<PreviewFit, typeof Monitor> = { pane: Expand, desktop: Monitor, tablet: Tablet, mobile: Smartphone };

export function PreviewPane({ paneKey, messages }: { paneKey: string; messages: readonly AgentMessage[] }) {
  const t = useT().agentPanels.panes.preview;
  const side = usePaneSide(paneKey);
  const found = useMemo(() => localUrls(messages), [messages]);
  const url = side.url ?? found[0] ?? null;
  const [reload, setReload] = useState(0);
  const fit = useWorkspaceView((v) => v.fit);
  const zoom = useWorkspaceView((v) => v.zoom);

  const go = (value: string) => {
    const v = value.trim();
    if (!v) return;
    setSideUrl(paneKey, /^https?:\/\//.test(v) ? v : `http://${v}`);
    setReload((n) => n + 1);
  };
  const iconButton = 'grid size-7 shrink-0 place-items-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50';
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-1.5 border-b border-border/60 px-2 py-1.5">
        <AddressField key={url ?? ''} initial={url ?? ''} onGo={go} />
        <button type="button" onClick={() => setReload((n) => n + 1)} disabled={!url} className={iconButton} title={t.reload}>
          <RefreshCw className="size-3.5" />
        </button>
        <button type="button" onClick={() => url && void openExternal(url)} disabled={!url} className={iconButton} title={t.openInBrowser}>
          <ExternalLink className="size-3.5" />
        </button>
      </div>
      <div className="flex shrink-0 items-center gap-1 border-b border-border/60 px-2 py-1">
        <div className="flex shrink-0 items-center gap-0.5" role="radiogroup" aria-label={t.fit}>
          {PREVIEW_FITS.map((f) => {
            const Icon = FIT_ICONS[f];
            const label = f === 'pane' ? t.fits.pane : t.fits[f](PREVIEW_WIDTHS[f]);
            return (
              <button
                key={f}
                type="button"
                role="radio"
                aria-checked={fit === f}
                onClick={() => setPreviewFit(f)}
                title={label}
                aria-label={label}
                className={cn(
                  'grid size-7 place-items-center rounded-sm transition-colors hover:bg-accent hover:text-foreground',
                  fit === f ? 'bg-accent text-foreground' : 'text-muted-foreground',
                )}
              >
                <Icon className="size-3.5" />
              </button>
            );
          })}
        </div>
        <span className="min-w-0 flex-1 truncate px-1 text-[11px] text-faint">
          {fit === 'pane' ? t.fits.pane : t.fits[fit](PREVIEW_WIDTHS[fit])}
        </span>
        <button type="button" onClick={() => zoomPreview(-1)} disabled={zoom <= PREVIEW_ZOOMS[0]} className={iconButton} title={t.zoomOut} aria-label={t.zoomOut}>
          <Minus className="size-3.5" />
        </button>
        <button
          type="button"
          onClick={() => zoomPreview(0)}
          className="h-7 min-w-12 shrink-0 rounded-sm px-1 font-mono text-[11px] text-muted-foreground tabular-nums hover:bg-accent hover:text-foreground"
          title={t.zoomReset}
        >
          {Math.round(zoom * 100)}%
        </button>
        <button
          type="button"
          onClick={() => zoomPreview(1)}
          disabled={zoom >= PREVIEW_ZOOMS[PREVIEW_ZOOMS.length - 1]}
          className={iconButton}
          title={t.zoomIn}
          aria-label={t.zoomIn}
        >
          <Plus className="size-3.5" />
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
        <PreviewFrame key={`${url}#${reload}`} src={url} title={t.title} fit={fit} zoom={zoom} />
      ) : (
        <p className="p-4 text-sm text-muted-foreground">{t.none}</p>
      )}
    </div>
  );
}
