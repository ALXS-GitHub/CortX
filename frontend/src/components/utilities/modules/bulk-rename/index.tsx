import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, ArrowRight, CheckCircle2, FolderPlus, Loader2, RotateCcw, TextCursorInput, Undo2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';

import { FileDropZone } from '../../FileFields';
import { Advanced, NumberField, PanelLayout, SelectField, TextField, Toggle } from '../../fields';
import { usePanelOptions } from '../../options';
import type { UtilityPanelProps } from '../../types';
import {
  CASE_TRANSFORMS,
  collectFiles,
  DEFAULT_RENAME_OPTIONS,
  diffNames,
  executeRenames,
  joinPath,
  numberFor,
  planRenames,
  reverseOps,
  SCOPES,
  splitPath,
  tempName,
  type Collected,
  type PlanRow,
  type RenameOp,
  type RenameOptions,
} from './plan';

interface BulkRenameOptions extends RenameOptions {
  includeSubfolders: boolean;
}

const DEFAULT_OPTIONS: BulkRenameOptions = { ...DEFAULT_RENAME_OPTIONS, includeSubfolders: false };

/** Windows also refuses trailing dots and spaces and names such as CON. */
const WINDOWS = typeof navigator !== 'undefined' && /windows/i.test(navigator.userAgent);

/** Rows drawn in the preview; the plan itself always covers every file. */
const MAX_ROWS = 500;

type Message = { kind: 'success' | 'error'; text: string };

function NameDiff({ row }: { row: PlanRow }) {
  const diff = diffNames(row.item.name, row.newName);
  const changed = row.status !== 'unchanged';
  return (
    <>
      <span className="min-w-0 break-all font-mono text-[12px]" title={joinPath(row.item.dir, row.item.name)}>
        {diff.prefix}
        {diff.removed && <span className="rounded-sm bg-destructive/15 text-destructive line-through">{diff.removed}</span>}
        {diff.suffix}
      </span>
      <ArrowRight className={cn('mt-0.5 size-3.5 shrink-0', changed ? 'text-muted-foreground' : 'text-faint')} />
      <span className={cn('min-w-0 break-all font-mono text-[12px]', !changed && 'text-faint')}>
        {diff.prefix}
        {diff.added && <span className="rounded-sm bg-success/20 text-success">{diff.added}</span>}
        {diff.suffix}
      </span>
    </>
  );
}

export default function BulkRenamePanel({ ctx }: UtilityPanelProps) {
  const t = useT();
  const m = t.tools.utilities.bulkRename;
  const { options, update, reset } = usePanelOptions<BulkRenameOptions>(ctx, DEFAULT_OPTIONS);
  const [sources, setSources] = useState<string[]>([]);
  // Re-read the folders after a rename: names changed under the list.
  const [version, setVersion] = useState(0);
  const [collected, setCollected] = useState<{ key: string; value: Collected } | null>(null);
  const [lastBatch, setLastBatch] = useState<RenameOp[] | null>(null);
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);

  const include = options.includeSubfolders;
  const key = `${version}|${include}|${sources.join('\n')}`;

  useEffect(() => {
    if (sources.length === 0) return;
    let cancelled = false;
    collectFiles(sources, include, ctx.files)
      .then((value) => {
        if (!cancelled) setCollected({ key: `${version}|${include}|${sources.join('\n')}`, value });
      })
      .catch((e: unknown) => {
        if (!cancelled) setMessage({ kind: 'error', text: e instanceof Error ? e.message : String(e) });
      });
    return () => {
      cancelled = true;
    };
  }, [sources, include, version, ctx.files]);

  const current = sources.length > 0 && collected?.key === key ? collected.value : null;
  const loading = sources.length > 0 && !current;

  const plan = useMemo(
    () => (current ? planRenames(current.items, current.siblings, options, WINDOWS) : null),
    [current, options],
  );

  const addSources = useCallback((paths: string[]) => {
    setMessage(null);
    setSources((prev) => [...new Set([...prev, ...paths])]);
  }, []);

  const addFolder = async () => {
    const folder = await ctx.files.pickDirectory(m.pickFolder);
    if (folder) addSources([folder]);
  };

  const clear = () => {
    setSources([]);
    setCollected(null);
    setMessage(null);
  };

  /** Dropped files that were renamed are followed under their new name. */
  const followRenames = (ops: RenameOp[]) => {
    const moved = new Map(ops.map((op) => [op.from, op.to]));
    setSources((prev) => prev.map((path) => moved.get(path) ?? path));
    setVersion((v) => v + 1);
  };

  const runBatch = async (ops: RenameOp[]) => {
    const outcome = await executeRenames(ops, ctx.files);
    if (outcome.failed) {
      const name = splitPath(outcome.failed.op.from).name;
      setMessage({ kind: 'error', text: m.failed(name, outcome.failed.message) });
      setVersion((v) => v + 1);
      return null;
    }
    followRenames(outcome.done);
    return outcome.done;
  };

  const rename = async () => {
    setRunning(true);
    setMessage(null);
    try {
      // The folders may have changed since the preview: plan again on what is there now.
      const fresh = await collectFiles(sources, include, ctx.files);
      const freshPlan = planRenames(fresh.items, fresh.siblings, options, WINDOWS);
      setCollected({ key, value: fresh });
      if (freshPlan.ok && freshPlan.blocked === 0 && freshPlan.changed > 0) {
        const token = Math.random().toString(36).slice(2, 8);
        const ops = freshPlan.rows
          .filter((row) => row.status === 'ok')
          .map((row, i) => ({
            from: joinPath(row.item.dir, row.item.name),
            to: joinPath(row.item.dir, row.newName),
            temp: joinPath(row.item.dir, tempName(token, i)),
          }));
        const done = await runBatch(ops);
        if (done) {
          setLastBatch(done);
          setMessage({ kind: 'success', text: m.renamed(done.length) });
        }
      }
    } catch (e) {
      setMessage({ kind: 'error', text: e instanceof Error ? e.message : String(e) });
    }
    setRunning(false);
  };

  const undo = async () => {
    if (!lastBatch) return;
    setRunning(true);
    setMessage(null);
    try {
      const token = Math.random().toString(36).slice(2, 8);
      const ops = reverseOps(lastBatch, (op, i) => joinPath(splitPath(op.to).dir, tempName(token, i)));
      const done = await runBatch(ops);
      if (done) {
        setLastBatch(null);
        setMessage({ kind: 'success', text: m.undone(done.length) });
      }
    } catch (e) {
      setMessage({ kind: 'error', text: e instanceof Error ? e.message : String(e) });
    }
    setRunning(false);
  };

  const scopeOptions = SCOPES.map((value) => ({ value, label: m.scopes[value] }));
  const caseOptions = CASE_TRANSFORMS.map((value) => ({ value, label: m.transforms[value] }));
  const manyFolders = current ? new Set(current.items.map((i) => i.dir)).size > 1 : false;
  const canRename = !running && plan?.ok === true && plan.changed > 0 && plan.blocked === 0;

  return (
    <PanelLayout
      options={
        <>
          <TextField label={m.search} mono value={options.search} onChange={(search) => update({ search })} />
          <TextField
            label={m.replace}
            hint={m.replaceHint}
            mono
            value={options.replace}
            onChange={(replace) => update({ replace })}
          />

          <div className="space-y-2">
            <Toggle label={m.regex} checked={options.regex} onChange={(regex) => update({ regex })} />
            <Toggle
              label={m.caseSensitive}
              checked={options.caseSensitive}
              onChange={(caseSensitive) => update({ caseSensitive })}
            />
            <Toggle label={m.matchAll} checked={options.matchAll} onChange={(matchAll) => update({ matchAll })} />
          </div>

          <SelectField label={m.scope} value={options.scope} onChange={(scope) => update({ scope })} options={scopeOptions} />
          <SelectField
            label={m.transform}
            value={options.transform}
            onChange={(transform) => update({ transform })}
            options={caseOptions}
          />

          <Advanced active={options.numberStart !== 1 || options.numberPad !== 0 || options.includeSubfolders}>
            <div className="grid grid-cols-2 gap-3">
              <NumberField
                label={m.numberStart}
                min={0}
                max={999999}
                value={options.numberStart}
                onChange={(numberStart) => update({ numberStart })}
              />
              <NumberField
                label={m.numberPad}
                min={0}
                max={10}
                value={options.numberPad}
                onChange={(numberPad) => update({ numberPad })}
              />
            </div>
            <p className="text-xs text-faint">{m.numberHint(numberFor(0, options))}</p>
            <Toggle
              label={m.includeSubfolders}
              checked={options.includeSubfolders}
              onChange={(includeSubfolders) => update({ includeSubfolders })}
            />
          </Advanced>

          <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={reset}>
            <RotateCcw className="size-3.5" />
            {t.tools.utilities.resetDefaults}
          </Button>
        </>
      }
      output={
        <>
          <FileDropZone
            files={ctx.files}
            onFiles={addSources}
            pickOptions={{ title: m.pickFiles, multiple: true }}
            label={m.drop}
            className={sources.length > 0 ? 'py-5' : undefined}
          />

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={addFolder}>
              <FolderPlus />
              {m.addFolder}
            </Button>
            {sources.length > 0 && (
              <Button variant="ghost" size="sm" onClick={clear}>
                {m.clear}
              </Button>
            )}
          </div>

          {sources.length === 0 && <p className="text-sm text-muted-foreground">{m.emptyHint}</p>}

          {loading && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              {m.loading}
            </p>
          )}

          {plan && !plan.ok && (
            <p className="flex items-start gap-2 text-sm text-destructive">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              {m.badRegex(plan.error)}
            </p>
          )}

          {current && plan?.ok && (
            <>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <span>{m.summary(plan.rows.length, plan.changed)}</span>
                {plan.blocked > 0 && <span className="font-medium text-destructive">{m.conflicts(plan.blocked)}</span>}
                {current.truncated && <span>{m.truncated(current.items.length)}</span>}
              </div>

              {plan.rows.length > 0 && (
                <div className="overflow-hidden rounded-lg border border-border bg-card">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] gap-x-2 border-b border-border px-3 py-1.5 text-[11px] font-medium text-muted-foreground">
                    <span>{m.before}</span>
                    <span className="w-3.5" />
                    <span>{m.after}</span>
                  </div>
                  <div className="max-h-[28rem] divide-y divide-border overflow-auto">
                    {plan.rows.slice(0, MAX_ROWS).map((row) => {
                      const blocked = row.status === 'duplicate' || row.status === 'exists' || row.status === 'invalid';
                      return (
                        <div
                          key={`${row.item.dir}\u0000${row.item.name}`}
                          className={cn('px-3 py-1.5', blocked && 'bg-destructive/10')}
                        >
                          <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-x-2">
                            <NameDiff row={row} />
                          </div>
                          {(manyFolders || blocked) && (
                            <div className="mt-0.5 flex flex-wrap gap-x-3 text-[11px]">
                              {manyFolders && <span className="truncate text-faint">{row.item.dir}</span>}
                              {blocked && (
                                <span className="text-destructive">{m.status[row.status as 'duplicate' | 'exists' | 'invalid']}</span>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {plan.rows.length > MAX_ROWS && (
                      <div className="px-3 py-1.5 text-xs text-muted-foreground">{m.moreRows(plan.rows.length - MAX_ROWS)}</div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          {(sources.length > 0 || lastBatch) && (
            <div className="flex flex-wrap items-center gap-2">
              <Button size="lg" className="min-w-48" onClick={rename} disabled={!canRename}>
                {running ? <Loader2 className="animate-spin" /> : <TextCursorInput />}
                {m.rename(plan?.ok ? plan.changed : 0)}
              </Button>
              {lastBatch && (
                <Button variant="outline" onClick={undo} disabled={running}>
                  <Undo2 />
                  {m.undo(lastBatch.length)}
                </Button>
              )}
            </div>
          )}

          {plan?.ok && !running && plan.blocked > 0 && <p className="text-xs text-destructive">{m.blocked(plan.blocked)}</p>}
          {plan?.ok && !running && plan.blocked === 0 && plan.changed === 0 && plan.rows.length > 0 && !message && (
            <p className="text-xs text-muted-foreground">{m.nothingToDo}</p>
          )}

          {message && (
            <p className={cn('flex items-start gap-2 text-sm', message.kind === 'error' ? 'text-destructive' : 'text-success')}>
              {message.kind === 'error' ? (
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
              ) : (
                <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
              )}
              {message.text}
            </p>
          )}
        </>
      }
    />
  );
}
