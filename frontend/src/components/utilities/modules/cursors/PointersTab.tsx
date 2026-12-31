import { useEffect, useMemo, useState } from 'react';
import { FileUp, FolderInput, Loader2, RotateCcw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/Segmented';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';

import type { UtilityContext } from '../../types';
import { BOTH_GROUNDS, Preview } from './Preview';
import {
  MAX_SIZE,
  MIN_SIZE,
  applyChoice,
  chosen,
  importPointers,
  parseSet,
  repair,
  sourceOf,
  withRole,
  type Choice,
  type Import,
  type SourceId,
} from './lib/choice';
import { setSource, type Source } from './lib/render';
import { ROLES, type Role } from './lib/roles';
import { SETS, type CursorSet, type Family, type Variant } from './lib/sets';

const FAMILIES: Family[] = ['plain', 'effects', 'fun'];
const ON_CARD: Role[] = ['Arrow', 'Hand', 'Wait'];
const SIZES = [24, 28, 32, 40, 48, 56, 64, 80, 96];

export interface CursorStatus {
  supported: boolean;
  applied: boolean;
  hasBackup: boolean;
  folder: string;
}

interface Props {
  ctx: UtilityContext;
  status: CursorStatus;
  onStatus: () => Promise<void>;
  imports: Import[];
  onImports: () => Promise<Import[]>;
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function PointersTab({ ctx, status, onStatus, imports, onImports }: Props) {
  const t = useT().cursors;
  const [choice, setChoice] = useState<Choice>(() => repair(ctx.state.get<Partial<Choice>>('choice', {}), imports));
  const [applied, setApplied] = useState(() => ctx.state.get<string>('applied', ''));
  const [progress, setProgress] = useState<number | null>(null);

  const update = (next: Choice) => {
    setChoice(next);
    ctx.state.set('choice', next);
  };
  const markApplied = (value: string) => {
    setApplied(value);
    ctx.state.set('applied', value);
  };
  const takeSet = (source: SourceId) => {
    // A set for all: the sizes stay, the pointers taken elsewhere do not.
    const roles: Choice['roles'] = {};
    for (const role of ROLES) if (choice.roles[role]?.size !== undefined) roles[role] = { size: choice.roles[role].size };
    update({ ...choice, source, roles });
  };
  const inPlace = status.applied && applied === JSON.stringify(choice);

  const apply = async () => {
    setProgress(0);
    try {
      await applyChoice(ctx, status.folder, imports, choice, setProgress);
      markApplied(JSON.stringify(choice));
      toast.success(t.applied);
    } catch (e) {
      toast.error(t.applyFailed(errorText(e)));
    }
    setProgress(null);
    await onStatus();
  };

  const restore = async () => {
    try {
      await ctx.invoke('cursor_restore');
      markApplied('');
      toast.success(t.restored);
    } catch (e) {
      toast.error(t.restoreFailed(errorText(e)));
    }
    await onStatus();
  };

  /** What was brought in is chosen at once: that is why it was. */
  const bring = async (paths: string[], name: string, role?: Role) => {
    if (paths.length === 0) return;
    try {
      const added = await importPointers(ctx, status.folder, paths, name, role);
      if (!added) {
        toast.error(t.importEmpty);
        return;
      }
      await onImports();
      const id: SourceId = `import:${added.id}`;
      if (role) update(withRole(choice, role, { source: id }));
      else {
        takeSet(id);
        toast.success(t.imported(Object.keys(added.files).length));
      }
    } catch (e) {
      toast.error(t.importFailed(errorText(e)));
    }
  };
  const stem = (path: string) => (path.split(/[\\/]/).pop() ?? path).replace(/\.[^.]+$/, '');
  const pickFiles = async (role?: Role) => {
    const paths = await ctx.files.pick({
      title: t.import,
      multiple: !role,
      filters: [{ name: '.cur, .ani', extensions: ['cur', 'ani', 'inf'] }],
    });
    await bring(paths, paths.length > 0 ? stem(paths[0]) : '', role);
  };
  const pickFolder = async () => {
    const folder = await ctx.files.pickDirectory(t.importFolder);
    if (!folder) return;
    try {
      const entries = (await ctx.files.readDir(folder)).filter((e) => !e.isDirectory);
      const paths = await Promise.all(entries.map((e) => ctx.files.join(folder, e.name)));
      await bring(paths.length > 0 ? paths : [folder], folder.split(/[\\/]/).pop() ?? folder);
    } catch (e) {
      toast.error(t.importFailed(errorText(e)));
    }
  };
  const remove = async (id: string) => {
    try {
      await ctx.invoke('cursor_remove_import', { id });
      update(repair(choice, await onImports()));
      if (status.applied) toast.message(t.removeInUse);
    } catch (e) {
      toast.error(errorText(e));
    }
  };

  const mixed = ROLES.some((r) => choice.roles[r]?.source !== undefined);

  return (
    <div className="space-y-7">
      <div className="sticky top-0 z-10 -mx-1 flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-border bg-surface px-1 py-3">
        <label className="flex min-w-64 flex-1 items-center gap-3 text-sm" title={t.sizeHint}>
          <span className="font-medium">{t.size}</span>
          <input
            type="range"
            min={MIN_SIZE}
            max={MAX_SIZE}
            step={4}
            value={choice.size}
            onChange={(e) => update({ ...choice, size: Number(e.target.value) })}
            className="max-w-72 flex-1 accent-primary"
          />
          <span className="w-12 font-mono text-xs tabular-nums text-muted-foreground">{t.px(choice.size)}</span>
        </label>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">{inPlace ? t.inUse : t.pending}</span>
          {status.hasBackup && (
            <Button variant="outline" onClick={() => void restore()} disabled={progress !== null}>
              <RotateCcw className="size-4" />
              {t.restore}
            </Button>
          )}
          <Button onClick={() => void apply()} disabled={progress !== null || inPlace}>
            {progress !== null && <Loader2 className="size-4 animate-spin" />}
            {progress === null ? t.apply : t.applying(Math.round(progress * 100))}
          </Button>
        </div>
      </div>

      {FAMILIES.map((family) => (
        <section key={family} className="space-y-3">
          <h2 className="text-sm font-semibold">{t.families[family]}</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {SETS.filter((s) => s.family === family).map((set) => (
              <SetCard key={set.id} set={set} choice={choice} onChoose={takeSet} />
            ))}
          </div>
        </section>
      ))}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-auto text-sm font-semibold">{t.families.imports}</h2>
          <Button variant="outline" size="sm" onClick={() => void pickFiles()}>
            <FileUp className="size-4" />
            {t.import}
          </Button>
          <Button variant="outline" size="sm" onClick={() => void pickFolder()}>
            <FolderInput className="size-4" />
            {t.importFolder}
          </Button>
        </div>
        <p className="max-w-prose text-xs text-faint">{t.importHint}</p>
        {imports.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {imports.map((pack) => (
              <ImportCard
                key={pack.id}
                ctx={ctx}
                folder={status.folder}
                pack={pack}
                choice={choice}
                onChoose={takeSet}
                onRemove={() => void remove(pack.id)}
              />
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 className="text-sm font-semibold">{t.oneByOne}</h2>
          <p className="text-xs text-faint">{t.oneByOneHint}</p>
          {mixed && (
            <Button variant="ghost" size="sm" className="ml-auto" onClick={() => takeSet(choice.source)}>
              {t.resetRoles}
            </Button>
          )}
        </div>
        <div className="grid gap-2 xl:grid-cols-2">
          {ROLES.map((role) => (
            <RoleRow
              key={role}
              ctx={ctx}
              folder={status.folder}
              imports={imports}
              role={role}
              choice={choice}
              onChange={(patch) => update(withRole(choice, role, patch))}
              onFile={() => void pickFiles(role)}
            />
          ))}
        </div>
      </section>
    </div>
  );
}

const cardClass = (active: boolean) =>
  cn(
    'overflow-hidden rounded-md border bg-card transition-colors',
    active ? 'border-primary ring-1 ring-primary' : 'border-border hover:border-border-strong',
  );
const heroClass = cn(
  'flex h-24 w-full items-center justify-around px-2 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
  BOTH_GROUNDS,
);

function SetCard({ set, choice, onChoose }: { set: CursorSet; choice: Choice; onChoose: (id: SourceId) => void }) {
  const t = useT().cursors;
  const used = parseSet(choice.source);
  const active = used?.set.id === set.id;
  // Looking at a variant is choosing it, once the set is.
  const [looked, setLooked] = useState<Variant>(active ? used.variant : set.variants[0]);
  const variant = active ? used.variant : looked;
  const sources = useMemo(() => ON_CARD.map((role) => setSource(set, variant, role)), [set, variant]);
  const id = (v: Variant): SourceId => `set:${set.id}:${v}`;

  return (
    <div className={cardClass(active)}>
      <button
        type="button"
        title={t.useSet}
        aria-label={`${t.sets[set.id as keyof typeof t.sets]}: ${t.useSet}`}
        aria-pressed={active}
        onClick={() => onChoose(id(variant))}
        className={heroClass}
      >
        {sources.map((source, i) => (
          <Preview key={ON_CARD[i]} source={source} size={i === 0 ? 56 : 44} />
        ))}
      </button>
      <div className="flex flex-wrap items-center justify-between gap-2 p-2.5">
        <span className="text-sm font-medium">{t.sets[set.id as keyof typeof t.sets]}</span>
        <Segmented
          size="sm"
          value={variant}
          onChange={(v) => {
            setLooked(v);
            if (active) onChoose(id(v));
          }}
          options={set.variants.map((v) => ({ value: v, label: t.variants[v] }))}
        />
      </div>
    </div>
  );
}

/** A pointer that may have to be read from the disk first. */
function useSource(ctx: UtilityContext, folder: string, imports: Import[], id: SourceId, role: Role): Source | null {
  const drawn = useMemo(() => {
    const set = parseSet(id);
    return set ? setSource(set.set, set.variant, role) : null;
  }, [id, role]);
  const [read, setRead] = useState<{ key: string; source: Source | null } | null>(null);
  const key = `${id}/${role}`;
  useEffect(() => {
    if (!id.startsWith('import:')) return;
    let gone = false;
    sourceOf(ctx, folder, imports, id, role)
      .catch(() => null)
      .then((source) => !gone && setRead({ key, source }));
    return () => {
      gone = true;
    };
  }, [ctx, folder, imports, id, role, key]);
  return drawn ?? (read?.key === key ? read.source : null);
}

function Loaded({
  ctx,
  folder,
  imports,
  id,
  role,
  size,
}: {
  ctx: UtilityContext;
  folder: string;
  imports: Import[];
  id: SourceId;
  role: Role;
  size: number;
}) {
  const source = useSource(ctx, folder, imports, id, role);
  return source ? <Preview source={source} size={size} /> : <span style={{ width: size, height: size }} />;
}

function ImportCard({
  ctx,
  folder,
  pack,
  choice,
  onChoose,
  onRemove,
}: {
  ctx: UtilityContext;
  folder: string;
  pack: Import;
  choice: Choice;
  onChoose: (id: SourceId) => void;
  onRemove: () => void;
}) {
  const t = useT().cursors;
  const id: SourceId = `import:${pack.id}`;
  const packs = useMemo(() => [pack], [pack]);
  const have = ROLES.filter((r) => pack.files[r]);
  const roles = [...ON_CARD.filter((r) => have.includes(r)), ...have.filter((r) => !ON_CARD.includes(r))].slice(0, 3);
  return (
    <div className={cardClass(choice.source === id)}>
      <button
        type="button"
        title={t.useSet}
        aria-label={`${pack.name}: ${t.useSet}`}
        aria-pressed={choice.source === id}
        onClick={() => onChoose(id)}
        className={heroClass}
      >
        {roles.map((role) => (
          <Loaded key={role} ctx={ctx} folder={folder} imports={packs} id={id} role={role} size={48} />
        ))}
      </button>
      <div className="flex items-center gap-2 p-2.5">
        <span className="min-w-0 flex-1 truncate text-sm font-medium" title={pack.name}>
          {pack.name}
        </span>
        <span className="text-xs tabular-nums text-faint">{have.length}/17</span>
        <Button variant="ghost" size="icon-sm" title={t.removeImport} aria-label={t.removeImport} onClick={onRemove}>
          <Trash2 className="size-4" />
        </Button>
      </div>
    </div>
  );
}

function RoleRow({
  ctx,
  folder,
  imports,
  role,
  choice,
  onChange,
  onFile,
}: {
  ctx: UtilityContext;
  folder: string;
  imports: Import[];
  role: Role;
  choice: Choice;
  onChange: (patch: { source?: SourceId; size?: number }) => void;
  onFile: () => void;
}) {
  const t = useT().cursors;
  const { source, size } = chosen(choice, role);
  const own = choice.roles[role];
  const missing = source.startsWith('import:') && !imports.find((i) => source === `import:${i.id}`)?.files[role];
  return (
    <div className="flex items-center gap-3 rounded-md border border-border bg-card p-2">
      <div className={cn('grid size-16 shrink-0 place-items-center overflow-hidden rounded-sm', BOTH_GROUNDS)}>
        <Loaded ctx={ctx} folder={folder} imports={imports} id={source} role={role} size={Math.min(size, 60)} />
      </div>
      <div className="min-w-0 flex-1 space-y-1.5">
        <p className="truncate text-sm font-medium">
          {t.roles[role]}
          {missing && <span className="ml-2 text-xs font-normal text-faint">{t.notInImport}</span>}
        </p>
        <div className="flex flex-wrap gap-2">
          <Select value={source} onValueChange={(v) => onChange({ source: v as SourceId })}>
            <SelectTrigger
              size="sm"
              className={cn('min-w-36 flex-1', own?.source === undefined && 'text-muted-foreground')}
              aria-label={`${t.roles[role]}: ${t.source}`}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="windows">{t.previous}</SelectItem>
              {imports.length > 0 && (
                <SelectGroup>
                  <SelectLabel>{t.families.imports}</SelectLabel>
                  {imports
                    .filter((i) => i.files[role] || source === `import:${i.id}`)
                    .map((i) => (
                      <SelectItem key={i.id} value={`import:${i.id}`}>
                        {i.name}
                      </SelectItem>
                    ))}
                </SelectGroup>
              )}
              {FAMILIES.map((family) => (
                <SelectGroup key={family}>
                  <SelectLabel>{t.families[family]}</SelectLabel>
                  {SETS.filter((s) => s.family === family).flatMap((s) =>
                    s.variants.map((v) => (
                      <SelectItem key={`${s.id}:${v}`} value={`set:${s.id}:${v}`}>
                        {t.sets[s.id as keyof typeof t.sets]} · {t.variants[v]}
                      </SelectItem>
                    )),
                  )}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={own?.size === undefined ? 'same' : String(own.size)}
            onValueChange={(v) => onChange({ size: v === 'same' ? choice.size : Number(v) })}
          >
            <SelectTrigger
              size="sm"
              className={cn('w-44', own?.size === undefined && 'text-muted-foreground')}
              aria-label={`${t.roles[role]}: ${t.size}`}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="same">{t.sameSize(choice.size)}</SelectItem>
              {SIZES.filter((s) => s !== choice.size).map((s) => (
                <SelectItem key={s} value={String(s)}>
                  {t.px(s)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="ghost" size="icon-sm" title={t.file} aria-label={`${t.roles[role]}: ${t.file}`} onClick={onFile}>
            <FileUp className="size-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
