import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Eye,
  EyeOff,
  File as FileIcon,
  Folder,
  FolderOpen,
  FolderPlus,
  Loader2,
  Lock,
  Play,
  RotateCcw,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Segmented } from '@/components/ui/Segmented';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';

import { FileDropZone, OutputFields, SelectedFiles } from '../../FileFields';
import { PanelLayout, Row, SelectField, Toggle } from '../../fields';
import { formatBytes } from '../../lib/image';
import { usePanelOptions } from '../../options';
import { useOutputTarget } from '../../output';
import type { UtilityContext, UtilityPanelProps } from '../../types';

/**
 * Everything runs natively in the Rust side (`src-tauri/src/archives.rs`):
 * zip (AES-256, Zip64), 7z (AES-256), tar and tar.gz / .xz / .zst. Nothing to
 * install, nothing read into the webview — the commands stream from disk to
 * disk and report through the `archive-progress` event.
 */

type ArchiveFormat = 'zip' | '7z' | 'tar.gz' | 'tar.xz' | 'tar.zst' | 'tar';
type Level = 'fast' | 'normal' | 'max';

const FORMATS: ArchiveFormat[] = ['zip', '7z', 'tar.gz', 'tar.xz', 'tar.zst', 'tar'];
const LEVELS: Level[] = ['fast', 'normal', 'max'];
/** The 0–9 scale every codec gets (the Rust side maps it for zstd). */
const LEVEL_VALUES: Record<Level, number> = { fast: 1, normal: 5, max: 9 };

const DEFAULT_EXCLUDE = 'node_modules, .git, .DS_Store, target, dist';
const ARCHIVE_SUFFIX = /\.(zip|7z|tar\.gz|tar\.xz|tar\.zst|tgz|txz|tzst|tar)$/i;
const ARCHIVE_EXTENSIONS = ['zip', '7z', 'tar', 'gz', 'tgz', 'xz', 'txz', 'zst', 'tzst'];
/** Rows drawn in the preview; the counts above it stay exact. */
const PREVIEW_ROWS = 200;

interface ArchiveOptions {
  /** Not `format`/`level`: those keys held the old 7-Zip settings. */
  archiveFormat: ArchiveFormat;
  compression: Level;
  exclude: string;
  intoSubfolder: boolean;
}

const DEFAULT_OPTIONS: ArchiveOptions = {
  archiveFormat: 'zip',
  compression: 'normal',
  exclude: DEFAULT_EXCLUDE,
  intoSubfolder: true,
};

/** `{ jobId, done, total, current }`, emitted by the Rust side ~10 times a second. */
interface ProgressEvent {
  jobId: string;
  done: number;
  total: number;
  current: string;
}

interface CreateResult {
  path: string;
  files: number;
  dirs: number;
  bytesIn: number;
  bytesOut: number;
}

interface ExtractResult {
  dest: string;
  files: number;
  dirs: number;
  bytes: number;
  skipped: number;
}

interface ListEntry {
  name: string;
  size: number;
  isDir: boolean;
  encrypted: boolean;
}

interface ArchiveListing {
  format: string;
  entries: ListEntry[];
  fileCount: number;
  dirCount: number;
  totalSize: number;
  encrypted: boolean;
  truncated: boolean;
}

type Outcome<T> = { ok: true; value: T } | { ok: false; error: string };

function parsePatterns(value: string): string[] {
  return value
    .split(/[\n,;]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

/** The prefix the Rust side puts before the errors the panel reacts to. */
function errorCode(error: string): string {
  return /^[a-z-]+(?=:|$)/.exec(error)?.[0] ?? '';
}

function needsPassword(error: string | null): boolean {
  const code = error ? errorCode(error) : '';
  return code === 'password-required' || code === 'wrong-password';
}

/**
 * One long command at a time: a fresh job id, the progress events that carry
 * it, and a cancel that reaches the Rust side. Leaving the panel cancels what
 * is still running.
 */
function useArchiveJob(ctx: UtilityContext) {
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<ProgressEvent | null>(null);
  // An object, so the unmount cleanup reads the id of the job running then.
  const job = useRef<{ id: string | null }>({ id: null });

  useEffect(() => {
    const state = job.current;
    let unlisten: (() => void) | undefined;
    let cancelled = false;

    ctx
      .listen<ProgressEvent>('archive-progress', (event) => {
        if (event.jobId === state.id) setProgress(event);
      })
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      });

    return () => {
      cancelled = true;
      unlisten?.();
      if (state.id) void ctx.invoke('archive_cancel', { jobId: state.id });
    };
  }, [ctx]);

  const run = useCallback(
    async <T,>(command: string, args: Record<string, unknown>): Promise<Outcome<T>> => {
      const id = crypto.randomUUID();
      job.current.id = id;
      setProgress(null);
      setRunning(true);

      let outcome: Outcome<T>;
      try {
        outcome = { ok: true, value: await ctx.invoke<T>(command, { ...args, jobId: id }) };
      } catch (e) {
        outcome = { ok: false, error: e instanceof Error ? e.message : String(e) };
      }

      job.current.id = null;
      setRunning(false);
      return outcome;
    },
    [ctx],
  );

  const cancel = useCallback(() => {
    const id = job.current.id;
    if (id) void ctx.invoke('archive_cancel', { jobId: id });
  }, [ctx]);

  return { running, progress, run, cancel };
}

type ArchiveJob = ReturnType<typeof useArchiveJob>;

function JobProgress({ job }: { job: ArchiveJob }) {
  const t = useT();
  const m = t.tools.utilities.archives;
  if (!job.running) return null;

  const p = job.progress;
  const percent = p && p.total > 0 ? Math.min(100, (p.done / p.total) * 100) : 0;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-3">
        <Progress value={percent} className="flex-1" />
        <span className="w-12 text-right text-xs tabular-nums text-muted-foreground">
          {m.percent(Math.round(percent))}
        </span>
        <Button size="sm" variant="outline" onClick={job.cancel}>
          {t.common.cancel}
        </Button>
      </div>
      <p className="truncate font-mono text-[11px] text-faint" title={p?.current}>
        {p?.current || m.working}
      </p>
    </div>
  );
}

function ResultCard({
  title,
  path,
  summary,
  note,
  onReveal,
}: {
  title: string;
  path: string;
  summary: string;
  note?: string;
  onReveal: () => void;
}) {
  const t = useT();
  return (
    <div className="flex items-start gap-3 rounded-lg border border-border bg-card p-3">
      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-st-done" />
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="text-sm font-medium">{title}</p>
        <code className="block truncate font-mono text-[11px] text-muted-foreground" title={path}>
          {path}
        </code>
        <p className="text-xs tabular-nums text-muted-foreground">{summary}</p>
        {note && <p className="text-xs text-muted-foreground">{note}</p>}
      </div>
      <Button size="sm" variant="outline" onClick={onReveal}>
        <FolderOpen />
        {t.tools.utilities.showInFolder}
      </Button>
    </div>
  );
}

function ErrorBox({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
      <AlertCircle className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0 whitespace-pre-wrap break-words">{children}</span>
    </div>
  );
}

function PasswordInput({
  value,
  onChange,
  disabled,
  placeholder,
  onEnter,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
  onEnter?: () => void;
}) {
  const t = useT();
  const m = t.tools.utilities.archives;
  const [visible, setVisible] = useState(false);

  return (
    <div className="relative">
      <Input
        type={visible ? 'text' : 'password'}
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        autoComplete="new-password"
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onEnter?.();
        }}
        className="pr-9"
      />
      <Button
        type="button"
        size="icon-xs"
        variant="ghost"
        disabled={disabled}
        className="absolute right-1.5 top-1/2 -translate-y-1/2 text-muted-foreground"
        title={visible ? m.hidePassword : m.showPassword}
        onClick={() => setVisible((v) => !v)}
      >
        {visible ? <EyeOff /> : <Eye />}
      </Button>
    </div>
  );
}

export default function ArchivesPanel({ ctx }: UtilityPanelProps) {
  const t = useT();
  const u = t.tools.utilities;
  const m = u.archives;
  const { options, update, reset } = usePanelOptions<ArchiveOptions>(ctx, DEFAULT_OPTIONS);

  // Settings saved by an older version may not be valid values any more.
  const format: ArchiveFormat = FORMATS.includes(options.archiveFormat) ? options.archiveFormat : 'zip';
  const level: Level = LEVELS.includes(options.compression) ? options.compression : 'normal';
  const passwordAllowed = format === 'zip' || format === '7z';

  const describe = (error: string): string => {
    const rest = error.slice(error.indexOf(':') + 1).trim();
    switch (errorCode(error)) {
      case 'wrong-password':
        return m.errors.wrongPassword;
      case 'password-required':
        return m.errors.passwordRequired;
      case 'unsafe-entry':
        return m.errors.unsafeEntry(rest);
      case 'unsupported-format':
        return m.errors.unsupportedFormat(rest);
      case 'nothing-to-archive':
        return m.errors.nothingToArchive;
      case 'password-unsupported':
        return m.errors.passwordUnsupported;
      default:
        return error;
    }
  };

  // ── Create ────────────────────────────────────────────────────────────────

  const createJob = useArchiveJob(ctx);
  const [sources, setSources] = useState<string[]>([]);
  const [password, setPassword] = useState('');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [created, setCreated] = useState<CreateResult | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const target = useOutputTarget(ctx.files, sources[0] ?? null, { ext: format });

  const addSources = useCallback((paths: string[]) => {
    setSources((prev) => [...new Set([...prev, ...paths])]);
    setCreated(null);
    setCreateError(null);
  }, []);

  const addFolder = async () => {
    const folder = await ctx.files.pickDirectory(m.pickFolder);
    if (folder) addSources([folder]);
  };

  const setFormat = (next: ArchiveFormat) => {
    update({ archiveFormat: next });
    // A name typed by hand keeps its stem but follows the format.
    if (ARCHIVE_SUFFIX.test(target.name)) target.setName(target.name.replace(ARCHIVE_SUFFIX, `.${next}`));
  };

  const createArchive = async () => {
    setCreated(null);
    setCreateError(null);
    const output = await target.resolve();
    const outcome = await createJob.run<CreateResult>('archive_create', {
      sources,
      output,
      format,
      level: LEVEL_VALUES[level],
      password: passwordAllowed && password ? password : null,
      exclude: parsePatterns(options.exclude),
    });
    if (outcome.ok) setCreated(outcome.value);
    else setCreateError(outcome.error);
  };

  const passwordHint = !passwordAllowed
    ? m.passwordUnavailable(m.formats[format])
    : format === 'zip'
      ? m.passwordZip
      : m.password7z;

  const formatOptions = FORMATS.map((value) => ({ value, label: m.formats[value] }));
  const levelOptions = LEVELS.map((value) => ({ value, label: m.levels[value] }));

  // ── Extract ───────────────────────────────────────────────────────────────

  const extractJob = useArchiveJob(ctx);
  const [archive, setArchive] = useState<string | null>(null);
  const [dest, setDest] = useState('');
  const [archivePassword, setArchivePassword] = useState('');
  const [listing, setListing] = useState<ArchiveListing | null>(null);
  const [listingLoading, setListingLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [extracted, setExtracted] = useState<ExtractResult | null>(null);
  const [extractError, setExtractError] = useState<string | null>(null);
  // Only the answer to the latest request is kept, when archives are swapped quickly.
  const listRequest = useRef(0);

  const loadListing = useCallback(
    async (path: string, pw: string) => {
      listRequest.current += 1;
      const request = listRequest.current;
      setListingLoading(true);
      setListError(null);

      let next: ArchiveListing | null = null;
      let error: string | null = null;
      try {
        next = await ctx.invoke<ArchiveListing>('archive_list', { archive: path, password: pw || null });
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
      }

      if (request !== listRequest.current) return;
      setListing(next);
      setListError(error);
      setListingLoading(false);
    },
    [ctx],
  );

  const chooseArchive = useCallback(
    async (paths: string[]) => {
      const path = paths[0];
      if (!path) return;
      setArchive(path);
      setArchivePassword('');
      setListing(null);
      setExtracted(null);
      setExtractError(null);
      setDest(await ctx.files.dirname(path));
      await loadListing(path, '');
    },
    [ctx.files, loadListing],
  );

  const browseDest = async () => {
    const folder = await ctx.files.pickDirectory(m.destination);
    if (folder) setDest(folder);
  };

  const extract = async () => {
    if (!archive) return;
    setExtracted(null);
    setExtractError(null);
    const outcome = await extractJob.run<ExtractResult>('archive_extract', {
      archive,
      dest,
      password: archivePassword || null,
      intoSubfolder: options.intoSubfolder,
    });
    if (outcome.ok) setExtracted(outcome.value);
    else setExtractError(outcome.error);
  };

  // The header of an encrypted 7z hides the entries: the listing needs the password first.
  const locked = !listing && needsPassword(listError);
  const showArchivePassword = Boolean(listing?.encrypted) || locked || needsPassword(extractError);
  const unlockOrExtract = () => {
    if (!archive) return;
    if (locked) void loadListing(archive, archivePassword);
    else if (!extractJob.running) void extract();
  };

  return (
    <Tabs defaultValue="create">
      <TabsList className="mb-4">
        <TabsTrigger value="create">{m.create}</TabsTrigger>
        <TabsTrigger value="extract">{m.extract}</TabsTrigger>
      </TabsList>

      <TabsContent value="create">
        <PanelLayout
          options={
            <>
              <FileDropZone
                files={ctx.files}
                onFiles={addSources}
                pickOptions={{ title: m.pickFiles, multiple: true }}
                label={m.dropSources}
              />
              <Button variant="outline" size="sm" className="w-full" onClick={addFolder}>
                <FolderPlus />
                {m.addFolder}
              </Button>
              <SelectedFiles
                paths={sources}
                onRemove={(path) => setSources((prev) => prev.filter((p) => p !== path))}
                onClear={() => setSources([])}
              />

              <SelectField
                label={m.format}
                hint={m.formatHints[format]}
                value={format}
                onChange={setFormat}
                options={formatOptions}
              />

              <Row label={m.level} hint={m.levelHints[level]}>
                <Segmented
                  value={level}
                  onChange={(compression) => update({ compression })}
                  options={levelOptions}
                  className="flex w-full *:flex-1"
                />
              </Row>

              <Row label={m.password} hint={passwordHint}>
                <PasswordInput
                  value={passwordAllowed ? password : ''}
                  onChange={setPassword}
                  disabled={!passwordAllowed}
                  placeholder={m.passwordPlaceholder}
                />
              </Row>

              <Collapsible open={advancedOpen} onOpenChange={setAdvancedOpen}>
                <CollapsibleTrigger className="flex items-center gap-1 rounded-sm text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60">
                  <ChevronRight className={cn('size-3.5 transition-transform', advancedOpen && 'rotate-90')} />
                  {m.advanced}
                </CollapsibleTrigger>
                <CollapsibleContent className="pt-3">
                  <Row label={m.exclude} hint={m.excludeHint}>
                    <Input
                      value={options.exclude}
                      placeholder={DEFAULT_EXCLUDE}
                      onChange={(e) => update({ exclude: e.target.value })}
                      className="font-mono text-xs"
                    />
                  </Row>
                </CollapsibleContent>
              </Collapsible>

              <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={reset}>
                <RotateCcw className="size-3.5" />
                {u.resetDefaults}
              </Button>
            </>
          }
          output={
            <>
              {sources.length > 0 ? (
                <div className="space-y-3 rounded-lg border border-border bg-card p-3">
                  <OutputFields files={ctx.files} target={target} />
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">{m.createHint}</p>
              )}

              <Button
                size="lg"
                className="w-full"
                onClick={createArchive}
                disabled={createJob.running || sources.length === 0 || !target.ready}
              >
                {createJob.running ? <Loader2 className="animate-spin" /> : <Play />}
                {m.createArchive}
              </Button>

              <JobProgress job={createJob} />

              {created && !createJob.running && (
                <ResultCard
                  title={m.created}
                  path={created.path}
                  summary={m.createdSummary(
                    created.files,
                    formatBytes(created.bytesIn),
                    formatBytes(created.bytesOut),
                  )}
                  onReveal={() => ctx.files.reveal(created.path)}
                />
              )}
              {createError &&
                (errorCode(createError) === 'cancelled' ? (
                  <p className="text-xs text-muted-foreground">{m.cancelled}</p>
                ) : (
                  <ErrorBox>{describe(createError)}</ErrorBox>
                ))}
            </>
          }
        />
      </TabsContent>

      <TabsContent value="extract">
        <PanelLayout
          options={
            <>
              <FileDropZone
                files={ctx.files}
                onFiles={chooseArchive}
                pickOptions={{
                  title: m.pickArchive,
                  filters: [{ name: m.archivesFilter, extensions: ARCHIVE_EXTENSIONS }],
                }}
                label={m.dropArchive}
              />
              <SelectedFiles paths={archive ? [archive] : []} />

              {showArchivePassword && (
                <Row label={m.archivePassword}>
                  <div className="flex gap-2">
                    <div className="min-w-0 flex-1">
                      <PasswordInput value={archivePassword} onChange={setArchivePassword} onEnter={unlockOrExtract} />
                    </div>
                    {locked && (
                      <Button
                        variant="outline"
                        disabled={!archivePassword || listingLoading}
                        onClick={() => archive && loadListing(archive, archivePassword)}
                      >
                        {m.open}
                      </Button>
                    )}
                  </div>
                </Row>
              )}

              <Toggle
                label={m.intoSubfolder}
                checked={options.intoSubfolder}
                onChange={(intoSubfolder) => update({ intoSubfolder })}
              />

              {archive && (
                <Row label={m.destination}>
                  <div className="flex gap-2">
                    <Input value={dest} onChange={(e) => setDest(e.target.value)} className="font-mono text-xs" />
                    <Button variant="outline" size="icon" onClick={browseDest} title={t.common.browse}>
                      <FolderOpen />
                    </Button>
                  </div>
                </Row>
              )}
            </>
          }
          output={
            <>
              {!archive && <p className="text-sm text-muted-foreground">{m.extractHint}</p>}

              {archive && listingLoading && (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" />
                  {m.reading}
                </p>
              )}

              {listing && !listingLoading && (
                <div className="overflow-hidden rounded-lg border border-border bg-card">
                  <div className="flex items-center gap-2 border-b border-border px-3 py-2 text-xs">
                    <span className="rounded-xs bg-muted px-1.5 py-0.5 font-mono text-[11px] uppercase">
                      {listing.format}
                    </span>
                    <span className="tabular-nums text-muted-foreground">
                      {m.contents(listing.fileCount, listing.dirCount, formatBytes(listing.totalSize))}
                    </span>
                    {listing.encrypted && (
                      <span className="ml-auto flex items-center gap-1 text-muted-foreground">
                        <Lock className="size-3.5" />
                        {m.encrypted}
                      </span>
                    )}
                  </div>
                  <div className="max-h-72 divide-y divide-border overflow-y-auto">
                    {listing.entries.slice(0, PREVIEW_ROWS).map((entry, i) => (
                      <div key={`${entry.name}-${i}`} className="flex items-center gap-2 px-3 py-1 text-xs">
                        {entry.isDir ? (
                          <Folder className="size-3.5 shrink-0 text-faint" />
                        ) : (
                          <FileIcon className="size-3.5 shrink-0 text-faint" />
                        )}
                        <code className="min-w-0 flex-1 truncate font-mono text-[11px]" title={entry.name}>
                          {entry.name}
                        </code>
                        {!entry.isDir && (
                          <span className="shrink-0 tabular-nums text-faint">{formatBytes(entry.size)}</span>
                        )}
                      </div>
                    ))}
                    {listing.fileCount + listing.dirCount > PREVIEW_ROWS && (
                      <p className="px-3 py-1.5 text-xs text-faint">
                        {m.moreEntries(listing.fileCount + listing.dirCount - PREVIEW_ROWS)}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {listError && !listingLoading && <ErrorBox>{describe(listError)}</ErrorBox>}

              {archive && (
                <Button
                  size="lg"
                  className="w-full"
                  onClick={extract}
                  disabled={extractJob.running || listingLoading || listError !== null || !dest}
                >
                  {extractJob.running ? <Loader2 className="animate-spin" /> : <Play />}
                  {m.extractButton}
                </Button>
              )}

              <JobProgress job={extractJob} />

              {extracted && !extractJob.running && (
                <ResultCard
                  title={m.extracted}
                  path={extracted.dest}
                  summary={m.extractedSummary(extracted.files, formatBytes(extracted.bytes))}
                  note={extracted.skipped > 0 ? m.skipped(extracted.skipped) : undefined}
                  onReveal={() => ctx.files.reveal(extracted.dest)}
                />
              )}
              {extractError &&
                (errorCode(extractError) === 'cancelled' ? (
                  <p className="text-xs text-muted-foreground">{m.cancelled}</p>
                ) : (
                  <ErrorBox>{describe(extractError)}</ErrorBox>
                ))}
            </>
          }
        />
      </TabsContent>
    </Tabs>
  );
}
