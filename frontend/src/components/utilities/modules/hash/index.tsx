import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Copy, Loader2, RefreshCw, RotateCcw, X, XCircle } from 'lucide-react';

import { Segmented } from '@/components/ui/Segmented';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Textarea } from '@/components/ui/textarea';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';

import { FileDropZone } from '../../FileFields';
import { Advanced, PanelLayout, Row, Toggle } from '../../fields';
import { formatBytes } from '../../lib/image';
import { usePanelOptions } from '../../options';
import type { UtilityPanelProps } from '../../types';
import {
  ALGORITHM_LABELS,
  ALGORITHMS,
  findMatch,
  guessAlgorithm,
  hashBytes,
  type Algorithm,
} from './algorithms';

type Source = 'text' | 'files';

interface HashOptions {
  source: Source;
  uppercase: boolean;
  algorithms: Algorithm[];
}

const DEFAULT_OPTIONS: HashOptions = {
  source: 'text',
  uppercase: false,
  algorithms: [...ALGORITHMS],
};

/**
 * `ctx.files.read` returns the whole file at once, and Web Crypto has no
 * streaming digest either, so a file has to fit in memory: past this, it is
 * refused with its size rather than left to fail somewhere inside the webview.
 */
const MAX_FILE_BYTES = 2 * 1024 ** 3;

type Digests = Partial<Record<Algorithm, string>>;

interface HashedFile {
  path: string;
  name: string;
  size?: number;
  state: 'reading' | 'hashing' | 'done' | 'error' | 'tooLarge';
  progress: number;
  digests: Digests;
  error?: string;
}

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

export default function HashPanel({ ctx }: UtilityPanelProps) {
  const t = useT();
  const m = t.tools.utilities.hash;
  const { options, update, reset } = usePanelOptions<HashOptions>(ctx, DEFAULT_OPTIONS);
  const [text, setText] = useState('');
  const [textDigests, setTextDigests] = useState<{ for: string; digests: Digests } | null>(null);
  const [files, setFiles] = useState<HashedFile[]>([]);
  const [expected, setExpected] = useState('');

  // Kept in display order whatever order they were ticked in.
  const algorithms = useMemo(() => ALGORITHMS.filter((a) => options.algorithms.includes(a)), [options.algorithms]);
  const algorithmsKey = algorithms.join(',');

  // Text is hashed as typed. Web Crypto is async, so a stale answer is
  // dropped by checking which text it was for.
  useEffect(() => {
    if (options.source !== 'text' || !text) return;
    let cancelled = false;
    const list = algorithmsKey.split(',').filter(Boolean) as Algorithm[];
    hashBytes(new TextEncoder().encode(text), list).then((digests) => {
      if (!cancelled) setTextDigests({ for: `${algorithmsKey}\u0000${text}`, digests });
    });
    return () => {
      cancelled = true;
    };
  }, [text, algorithmsKey, options.source]);

  const currentText =
    text && textDigests && textDigests.for === `${algorithmsKey}\u0000${text}` ? textDigests.digests : null;

  const patchFile = useCallback((path: string, patch: Partial<HashedFile>) => {
    setFiles((prev) => prev.map((f) => (f.path === path ? { ...f, ...patch } : f)));
  }, []);

  const hashFile = useCallback(
    async (path: string, list: Algorithm[]) => {
      patchFile(path, { state: 'reading', progress: 0, error: undefined });
      try {
        const size = await ctx.files.size(path);
        if (size > MAX_FILE_BYTES) {
          patchFile(path, { size, state: 'tooLarge' });
          return;
        }
        patchFile(path, { size });
        const bytes = (await ctx.files.read(path)) as Uint8Array<ArrayBuffer>;
        patchFile(path, { state: 'hashing' });
        const digests = await hashBytes(bytes, list, (share) =>
          patchFile(path, { progress: Math.round(share * 100) }),
        );
        patchFile(path, { state: 'done', progress: 100, digests });
      } catch (e) {
        patchFile(path, { state: 'error', error: e instanceof Error ? e.message : String(e) });
      }
    },
    [ctx.files, patchFile],
  );

  const addFiles = useCallback(
    async (paths: string[]) => {
      const fresh = paths.filter((p) => !files.some((f) => f.path === p));
      if (fresh.length === 0) return;
      setFiles((prev) => [
        ...prev,
        ...fresh.map((path) => ({ path, name: baseName(path), state: 'reading' as const, progress: 0, digests: {} })),
      ]);
      // One at a time: two big files read together would double the memory.
      for (const path of fresh) await hashFile(path, algorithms);
    },
    [files, hashFile, algorithms],
  );

  const display = (hex: string | undefined) => (hex && options.uppercase ? hex.toUpperCase() : hex);

  // What the pasted checksum matches, across the text or every file.
  const verdict = (() => {
    if (!expected.trim()) return null;
    if (options.source === 'text') {
      if (!currentText) return null;
      const algorithm = findMatch(expected, currentText);
      return { algorithm, file: null as string | null };
    }
    const done = files.filter((f) => f.state === 'done');
    if (done.length === 0) return null;
    for (const file of done) {
      const algorithm = findMatch(expected, file.digests);
      if (algorithm) return { algorithm, file: done.length > 1 ? file.name : null };
    }
    return { algorithm: null, file: null };
  })();

  const guess = verdict && !verdict.algorithm ? guessAlgorithm(expected) : null;

  const toggleAlgorithm = (algorithm: Algorithm, on: boolean) => {
    const next = on ? [...options.algorithms, algorithm] : options.algorithms.filter((a) => a !== algorithm);
    // At least one, or there would be nothing to show.
    if (next.length > 0) update({ algorithms: next });
  };

  const digestRows = (digests: Digests, key: string, onRehash?: () => void) => (
    <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
      {algorithms.map((algorithm) => {
        const value = display(digests[algorithm]);
        const matched = verdict?.algorithm === algorithm && findMatch(expected, digests) === algorithm;
        return (
          <div
            key={`${key}-${algorithm}`}
            className={cn('flex items-start gap-3 px-3 py-2', matched && 'bg-success/14')}
          >
            <span
              className={cn(
                'flex w-20 shrink-0 items-center gap-1 pt-0.5 text-xs text-muted-foreground',
                matched && 'font-medium text-success',
              )}
            >
              {matched && <CheckCircle2 className="size-3.5" />}
              {ALGORITHM_LABELS[algorithm]}
            </span>
            {value ? (
              <>
                <code className="min-w-0 flex-1 break-all font-mono text-[13px]">{value}</code>
                <Button size="icon-xs" variant="ghost" title={t.common.copy} onClick={() => ctx.copy(value)}>
                  <Copy />
                </Button>
              </>
            ) : (
              <span className="flex flex-1 items-center gap-2 text-xs text-faint">
                {m.notComputed}
                {onRehash && (
                  <Button size="xs" variant="ghost" onClick={onRehash}>
                    <RefreshCw />
                    {m.hashAgain}
                  </Button>
                )}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );

  const hasOutput = options.source === 'text' ? currentText !== null : files.some((f) => f.state === 'done');

  return (
    <PanelLayout
      options={
        <>
          <Row label={m.source}>
            <Segmented
              value={options.source}
              onChange={(source) => update({ source })}
              options={[
                { value: 'text', label: m.sources.text },
                { value: 'files', label: m.sources.files },
              ]}
              className="flex w-full *:flex-1"
            />
          </Row>

          <Toggle label={m.uppercase} checked={options.uppercase} onChange={(uppercase) => update({ uppercase })} />

          <Advanced active={algorithms.length !== ALGORITHMS.length}>
            <Row label={m.algorithms} hint={m.algorithmsHint}>
              <div className="grid grid-cols-2 gap-2">
                {ALGORITHMS.map((algorithm) => (
                  <Toggle
                    key={algorithm}
                    label={ALGORITHM_LABELS[algorithm]}
                    checked={options.algorithms.includes(algorithm)}
                    onChange={(on) => toggleAlgorithm(algorithm, on)}
                  />
                ))}
              </div>
            </Row>
          </Advanced>

          <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={reset}>
            <RotateCcw className="size-3.5" />
            {t.tools.utilities.resetDefaults}
          </Button>
        </>
      }
      output={
        <>
          {options.source === 'text' ? (
            <Row label={m.text} hint={m.textHint}>
              <Textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                className="min-h-28 font-mono text-sm"
              />
            </Row>
          ) : (
            <FileDropZone
              files={ctx.files}
              onFiles={addFiles}
              pickOptions={{ title: m.pickFiles, multiple: true }}
              label={m.dropFiles}
              className={files.length > 0 ? 'py-5' : undefined}
            />
          )}

          {hasOutput && (
            <Row label={m.compare} hint={verdict ? undefined : m.compareHint}>
              <Input
                value={expected}
                onChange={(e) => setExpected(e.target.value)}
                className="font-mono text-xs"
                spellCheck={false}
              />
            </Row>
          )}

          {verdict &&
            (verdict.algorithm ? (
              <div className="flex items-center gap-2 rounded-md border border-success/40 bg-success/14 px-3 py-2 text-sm font-medium text-success">
                <CheckCircle2 className="size-4 shrink-0" />
                {verdict.file
                  ? m.matchesFile(ALGORITHM_LABELS[verdict.algorithm], verdict.file)
                  : m.matches(ALGORITHM_LABELS[verdict.algorithm])}
              </div>
            ) : (
              <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                <XCircle className="mt-0.5 size-4 shrink-0" />
                <span>
                  <span className="font-medium">{m.noMatch}</span>
                  {guess && <span className="block text-xs">{m.looksLike(ALGORITHM_LABELS[guess])}</span>}
                </span>
              </div>
            ))}

          {options.source === 'text' &&
            (text ? (
              currentText ? (
                digestRows(currentText, 'text')
              ) : (
                <Loader2 className="size-4 animate-spin text-muted-foreground" />
              )
            ) : (
              <p className="text-sm text-muted-foreground">{m.emptyText}</p>
            ))}

          {options.source === 'files' &&
            (files.length === 0 ? (
              <p className="text-sm text-muted-foreground">{m.emptyFiles}</p>
            ) : (
              <>
                {files.map((file) => (
                  <div key={file.path} className="space-y-2">
                    <div className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-sm font-medium" title={file.path}>
                        {file.name}
                      </span>
                      {file.size !== undefined && (
                        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                          {formatBytes(file.size)}
                        </span>
                      )}
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        title={t.common.remove}
                        onClick={() => setFiles((prev) => prev.filter((f) => f.path !== file.path))}
                      >
                        <X />
                      </Button>
                    </div>

                    {(file.state === 'reading' || file.state === 'hashing') && (
                      <div className="space-y-1.5">
                        <p className="flex items-center gap-2 text-xs text-muted-foreground">
                          <Loader2 className="size-3.5 animate-spin" />
                          {file.state === 'reading' ? m.reading : m.hashing(file.progress)}
                        </p>
                        {file.state === 'hashing' && <Progress value={file.progress} />}
                      </div>
                    )}

                    {(file.state === 'error' || file.state === 'tooLarge') && (
                      <p className="flex items-start gap-2 text-xs text-destructive">
                        <AlertCircle className="mt-px size-3.5 shrink-0" />
                        {file.state === 'tooLarge' ? m.tooLarge(formatBytes(file.size ?? 0)) : file.error}
                      </p>
                    )}

                    {file.state === 'done' && digestRows(file.digests, file.path, () => hashFile(file.path, algorithms))}
                  </div>
                ))}

                {files.length > 1 && (
                  <Button size="sm" variant="ghost" onClick={() => setFiles([])}>
                    {m.clear}
                  </Button>
                )}
              </>
            ))}
        </>
      }
    />
  );
}
