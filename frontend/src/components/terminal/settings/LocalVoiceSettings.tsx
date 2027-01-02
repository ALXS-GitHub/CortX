/**
 * Settings > Agents > Voice, the **Local realtime** and **Local offline**
 * dictation modes: the models that run on this machine
 * (`src-tauri/src/voice_local.rs`, catalog in `cortx_core::voice`). Pick one
 * of the mode's kind, download it, delete it; see what each takes on disk
 * and in memory, where it runs (GPU or CPU). Offline: what shows while you
 * speak (the preview) and the background passes. And the words to correct
 * after a dictation.
 */
import { useCallback, useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { Check, ChevronDown, ChevronUp, Cpu, Download, FolderOpen, HardDrive, Loader2, MemoryStick, Plus, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Segmented } from '@/components/ui/Segmented';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { openInExplorer } from '@/lib/tauri';
import { cn } from '@/lib/utils';
import { msg, useT } from '@/i18n';
import { SettingField, SwitchField } from './controls';
import { Interleave, MoreSettings } from '@/components/settings/SettingsPrimitives';
import { benchOf, byWeight, mistakes, recommendedFor, serves, shortlisted, speaks, type DictationMode, type ModelView } from '@/lib/voiceModels';
import { askForMicrophone, DEFAULT_VOICE_LANGUAGE } from '@/lib/voice';
import { ModelStats } from './ModelStats';
import { useTerminalSettings } from './useTerminalSettings';

interface ComponentView {
  id: string;
  name: string;
  description: string;
  installed: boolean;
  diskBytes: number;
  downloadBytes: number | null;
}
interface CatalogView {
  platform: string;
  models: ModelView[];
  components: ComponentView[];
  totalBytes: number;
  catalogPath: string;
  modelsDir: string;
  warnings: string[];
  gpuOnnx: string | null;
  gpuWhisper: string | null;
}
interface LoadedView {
  id: string;
  device: string;
  ramMb: number | null;
}
interface StatusView {
  /** The models in memory: an offline one and a realtime one can be. */
  loaded: LoadedView[];
  recording: boolean;
}
interface DownloadEvent {
  id: string;
  stage: 'runtime' | 'model';
  done: number;
  total: number | null;
  state: 'running' | 'done' | 'error' | 'cancelled';
  error: string | null;
}

// Read when shown, in the current language (the units: GB, or Go in French).
function formatBytes(n: number | null | undefined): string {
  const u = msg().settings.terminal.localVoice.units;
  if (n == null) return '?';
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)} ${u.gb}`;
  if (n >= 1024 ** 2) return `${Math.round(n / 1024 ** 2)} ${u.mb}`;
  if (n >= 1024) return `${Math.round(n / 1024)} ${u.kb}`;
  return `${n} ${u.b}`;
}

function formatMb(mb: number | null | undefined): string {
  const u = msg().settings.terminal.localVoice.units;
  if (mb == null) return '?';
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} ${u.gb}` : `${mb} ${u.mb}`;
}

function languagesLabel(langs: string[]): string {
  const lv = msg().settings.terminal.localVoice;
  if (langs.length === 0) return '';
  if (langs.includes('multilingual')) return lv.manyLanguages;
  return lv.languages(langs.includes('fr'), langs.length);
}

/** The model of a kind the settings choose (the older single setting when it is of that kind). */
function chosenModel(
  terminal: { voiceRealtimeModel?: string; voiceOfflineModel?: string; voiceLocalModel?: string } | undefined,
  models: ModelView[] | undefined,
  mode: DictationMode,
): string | undefined {
  const own = mode === 'realtime' ? terminal?.voiceRealtimeModel : terminal?.voiceOfflineModel;
  if (own) return own;
  const old = terminal?.voiceLocalModel;
  return old && models?.some((m) => m.id === old && serves(m, mode)) ? old : undefined;
}

/** `ear`: for what the orchestrator hears, which has no background passes: each pause is one. */
export function LocalVoiceSettings({ mode, ear = false }: { mode: DictationMode; ear?: boolean }) {
  const { terminal, patch } = useTerminalSettings();
  const t = useT();
  const lv = t.settings.terminal.localVoice;
  const [catalog, setCatalog] = useState<CatalogView | null>(null);
  const [status, setStatus] = useState<StatusView | null>(null);
  const [progress, setProgress] = useState<Record<string, DownloadEvent>>({});
  const [loading, setLoading] = useState(false);
  const realtime = mode === 'realtime';
  const selected = chosenModel(terminal ?? undefined, catalog?.models, mode);
  const language = (terminal?.voiceLanguage?.trim() || DEFAULT_VOICE_LANGUAGE).split(/[-_]/)[0].toLowerCase();
  const [all, setAll] = useState(false);
  const preview = terminal?.voicePreview ?? 'web';
  const processor = terminal?.voiceLocalProcessor ?? 'auto';

  const refresh = useCallback(() => {
    void invoke<CatalogView>('voice_local_catalog').then(setCatalog).catch(() => {});
    void invoke<StatusView>('voice_local_status').then(setStatus).catch(() => {});
  }, []);

  useEffect(() => {
    refresh();
    // Downloads started before this page opened.
    void invoke<string[]>('voice_local_downloads')
      .then((ids) =>
        setProgress((p) => ({ ...p, ...Object.fromEntries(ids.map((id) => [id, { id, stage: 'model', done: 0, total: null, state: 'running', error: null }])) }))
      )
      .catch(() => {});
    const offs: Promise<() => void>[] = [
      listen<DownloadEvent>('voice-local-download', (e) => {
        const ev = e.payload;
        if (ev.state === 'running') {
          setProgress((p) => ({ ...p, [ev.id]: ev }));
          return;
        }
        setProgress((p) => {
          const next = { ...p };
          delete next[ev.id];
          return next;
        });
        if (ev.state === 'error') toast.error(msg().settings.terminal.localVoice.downloadFailed, { description: ev.error ?? undefined, duration: 12_000 });
        refresh();
      }),
      listen('voice-local-model', () => refresh()),
    ];
    return () => offs.forEach((p) => void p.then((off) => off()));
  }, [refresh]);

  if (!catalog) {
    return (
      <SettingField k="voiceLocalModel" label={lv.model} hint={lv.readingCatalog}>
        <Loader2 className="size-4 animate-spin text-muted-foreground" />
      </SettingField>
    );
  }

  const install = (id: string) => {
    setProgress((p) => ({ ...p, [id]: { id, stage: 'model', done: 0, total: null, state: 'running', error: null } }));
    void invoke('voice_local_install', { id }).catch((e) => {
      toast.error(lv.downloadFailed, { description: String(e) });
      setProgress((p) => {
        const next = { ...p };
        delete next[id];
        return next;
      });
    });
  };
  const remove = (m: ModelView) =>
    void invoke('voice_local_remove', { id: m.id })
      .then(refresh)
      .catch((e) => toast.error(lv.deleteFailed, { description: String(e) }));
  const removeComponent = (c: ComponentView) =>
    void invoke('voice_local_remove_component', { id: c.id })
      .then(refresh)
      .catch((e) => toast.error(lv.deleteFailed, { description: String(e) }));
  const load = () => {
    setLoading(true);
    void invoke('voice_local_load', { orchestrator: ear })
      .catch((e) => toast.error(lv.loadFailed, { description: String(e), duration: 12_000 }))
      .finally(() => {
        setLoading(false);
        refresh();
      });
  };

  const current = catalog.models.find((m) => m.id === selected);
  const loaded = status?.loaded ?? [];
  const select = (kind: DictationMode, id: string) => patch(kind === 'realtime' ? { voiceRealtimeModel: id } : { voiceOfflineModel: id });
  const gpuNote = [
    lv.gpuParakeet(catalog.gpuOnnx),
    lv.gpuNemotron(catalog.gpuOnnx === 'DirectML'),
    lv.gpuWhisper(catalog.gpuWhisper),
  ].join(' · ');
  const modelCard = (kind: DictationMode, chosen: string | undefined, m: ModelView) => {
    const p = progress[m.id];
    const isSelected = chosen === m.id;
    const inMemory = loaded.find((l) => l.id === m.id);
    const bench = benchOf(m, kind);
    const own = language === 'fr' || language === 'en' ? language : null;
    const wrong = mistakes(m, kind, language) ?? (bench ? null : m.wer);
    const late = kind === 'realtime' && own ? bench?.[own]?.word_late_s : undefined;
    const advised = recommendedFor(m, kind, language);
    // Ours are said in your language; a model of yours says it its own way.
    const about = (m.source === 'builtin' && lv.about[m.id]) || m.description;
    const pct = p?.total ? Math.min(100, (p.done / p.total) * 100) : null;
    return (
      <div
        key={m.id}
        className={cn(
          'rounded-md border px-3 py-2 transition-colors',
          isSelected ? 'border-accent-text/50 bg-accent-text/5' : 'border-border',
          !m.supported && 'opacity-60'
        )}
      >
        <div className="flex items-start gap-3">
          <button
            type="button"
            disabled={!m.installed}
            onClick={() => select(kind, m.id)}
            className={cn(
              'mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border',
              isSelected ? 'border-accent-text bg-accent-text text-background' : 'border-border-strong',
              !m.installed && 'cursor-not-allowed opacity-40'
            )}
            title={m.installed ? lv.useThis : lv.downloadFirst}
            aria-label={lv.use(m.name)}
            aria-pressed={isSelected}
          >
            {isSelected && <Check className="size-3" />}
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="text-sm font-medium text-foreground">{m.name}</span>
              <ModelStats
                name={m.name}
                why={lv.why[m.id] ?? about}
                recommended={advised}
                bench={bench}
                kind={kind}
                vocabulary={m.vocabulary}
                license={m.license}
                personal={m.personal}
                close={m.bench?.close}
              />
              {advised && <span className="rounded-full bg-st-done/15 px-1.5 py-px text-[10px] font-medium text-st-done">{lv.recommended}</span>}
              {!speaks(m, language) && <span className="rounded-full bg-st-blocked/12 px-1.5 py-px text-[10px] text-st-blocked">{lv.otherLanguage}</span>}
              {m.source !== 'builtin' && (
                <span className="rounded-full bg-surface-muted px-1.5 py-px text-[10px] text-muted-foreground">{m.source === 'user' ? lv.yours : lv.yoursEdited}</span>
              )}
              {inMemory && <span className="rounded-full bg-accent-text/12 px-1.5 py-px text-[10px] text-accent-text">{lv.inMemory(inMemory.device)}</span>}
            </div>
            {about && <p className="mt-0.5 text-xs text-muted-foreground">{about}</p>}
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-faint">
              <span>{lv.engines[m.engine] ?? m.engine}</span>
              {m.languages.length > 0 && <span>{languagesLabel(m.languages)}</span>}
              <span className="flex items-center gap-1" title={lv.downloadSize}>
                <HardDrive className="size-3" /> {formatBytes(m.downloadBytes)}
              </span>
              <span className="flex items-center gap-1" title={lv.memory}>
                <MemoryStick className="size-3" /> {inMemory?.ramMb ? lv.measured(formatMb(inMemory.ramMb)) : `≈ ${formatMb(m.ramMb)}`}
              </span>
              {wrong != null && <span title={lv.errorsTitle}>{lv.errors(wrong)}</span>}
              {late != null && <span title={lv.stats.late}>{lv.late(late)}</span>}
            </div>
            {!m.supported && m.unsupportedReason && <p className="mt-1 text-[11px] text-st-blocked">{m.unsupportedReason}</p>}
            {p && (
              <div className="mt-2 flex items-center gap-2">
                {pct != null ? <Progress value={pct} className="h-1.5 flex-1" /> : <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
                <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                  {p.stage === 'runtime' ? lv.runtime : ''}
                  {p.total ? `${formatBytes(p.done)} / ${formatBytes(p.total)}` : formatBytes(p.done)}
                </span>
                <Button variant="ghost" size="xs" onClick={() => void invoke('voice_local_cancel_install', { id: m.id })} title={t.common.cancel} aria-label={lv.cancelDownload}>
                  <X />
                </Button>
              </div>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {m.installed ? (
              <>
                <span className="text-[11px] text-faint">{formatBytes(m.diskBytes)}</span>
                <Button variant="ghost" size="xs" onClick={() => remove(m)} title={lv.deleteFiles} aria-label={lv.delete(m.name)}>
                  <Trash2 />
                </Button>
              </>
            ) : (
              !p && (
                <Button variant="outline" size="xs" disabled={!m.supported} onClick={() => install(m.id)}>
                  <Download /> {m.diskBytes > 0 ? lv.resume : lv.download}
                </Button>
              )
            )}
          </div>
        </div>
      </div>
    );
  };
  /** Light, medium, heavy; the recommended and downloaded ones only, until all are asked for. */
  const modelCards = (kind: DictationMode, chosen: string | undefined) => {
    const groups = byWeight(catalog.models, kind, language).map((g) => ({ ...g, shown: all ? g.models : g.models.filter((m) => shortlisted(m, kind, chosen, language)) }));
    const count = groups.reduce((n, g) => n + g.models.length, 0);
    const hidden = groups.some((g) => g.models.some((m) => !shortlisted(m, kind, chosen, language)));
    return (
      <>
        {groups
          .filter((g) => g.shown.length > 0)
          .map((g) => (
            <div key={g.weight} className="flex flex-col gap-1.5">
              <p className="pt-1 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">{lv.weights[g.weight].label}</span> · {lv.weights[g.weight].hint}
              </p>
              {g.shown.map((m) => modelCard(kind, chosen, m))}
            </div>
          ))}
        {hidden && (
          <Button variant="outline" size="xs" className="self-start" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? <ChevronUp /> : <ChevronDown />} {all ? lv.fewerModels : lv.allModels(count)}
          </Button>
        )}
      </>
    );
  };

  return (
    <>
      <SettingField
        k="voiceLocalModel"
        label={lv.model}
        indent
      wide
        hint={`${realtime ? lv.modelHintRealtime : lv.modelHintOffline}${lv.modelHintEnd}`}
      >
        <div className="flex w-full flex-col gap-1.5">
          {modelCards(mode, selected)}
          {catalog.components.map((c) => (
            <div key={c.id} className="flex items-center gap-3 rounded-md border border-dashed border-border px-3 py-1.5 text-xs">
              <Cpu className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className="text-foreground">{c.name}</span>
                <span className="text-faint"> · {c.installed ? lv.onDisk(formatBytes(c.diskBytes)) : lv.withFirstModel(formatBytes(c.downloadBytes))}</span>
                <span className="block text-[11px] text-faint">{c.description}</span>
              </span>
              {c.installed && (
                <Button variant="ghost" size="xs" onClick={() => removeComponent(c)} title={lv.deleteIt} aria-label={lv.delete(c.name)}>
                  <Trash2 />
                </Button>
              )}
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-[11px] text-faint">
            <span>{lv.usedInAll(formatBytes(catalog.totalBytes))}</span>
            <button type="button" className="flex items-center gap-1 hover:text-foreground" onClick={() => void openInExplorer(catalog.modelsDir).catch(() => {})}>
              <FolderOpen className="size-3" /> {lv.modelsFolder}
            </button>
            <span title={catalog.catalogPath}>
              <Interleave
                parts={lv.moreModels}
                nodes={[
                  <code key="a" className="font-mono">
                    cortx voice models add
                  </code>,
                  <code key="b" className="font-mono">
                    cortx docs
                  </code>,
                ]}
              />
            </span>
          </div>
          {catalog.warnings.map((w) => (
            <p key={w} className="text-[11px] text-st-blocked">
              {w}
            </p>
          ))}
        </div>
      </SettingField>

      {!realtime && (
        <>
          <SettingField
            k="voicePreview"
            label={lv.preview}
            indent
            hint={preview === 'web' ? lv.previewWeb : preview === 'local' ? lv.previewLocal : lv.previewOff}
          >
            <Segmented<'web' | 'local' | 'off'>
              size="sm"
              value={preview}
              onChange={(v) => {
                patch({ voicePreview: v === 'web' ? undefined : v });
                if (ear && v === 'web') askForMicrophone();
              }}
              options={[
                { value: 'web', label: lv.web, title: lv.webTitle },
                { value: 'local', label: lv.realtimeModel, title: lv.realtimeModelTitle },
                { value: 'off', label: lv.off },
              ]}
            />
          </SettingField>
          {preview === 'local' && (
            <SettingField k="voiceRealtimeModel" label={lv.previewModel} indent wide hint={lv.previewModelHint}>
              <div className="flex w-full flex-col gap-1.5">{modelCards('realtime', chosenModel(terminal ?? undefined, catalog.models, 'realtime'))}</div>
            </SettingField>
          )}
          {!ear && <SwitchField
            k="voiceBackgroundPasses"
            id="voice-background-passes"
            label={lv.backgroundPasses}
            hint={lv.backgroundPassesHint}
            checked={terminal?.voiceBackgroundPasses !== false}
            onChange={(v) => patch({ voiceBackgroundPasses: v ? undefined : false })}
            indent
          />}
        </>
      )}

      <MoreSettings>
        <SettingField
          k="voiceLocalProcessor"
          label={lv.runsOn}
          indent
          hint={lv.runsOnHint(gpuNote)}
        >
          <div className="flex flex-col items-end gap-1.5">
            <Segmented<'auto' | 'gpu' | 'cpu'>
              size="sm"
              value={processor}
              onChange={(v) => patch({ voiceLocalProcessor: v === 'auto' ? undefined : v })}
              options={[
                { value: 'auto', label: lv.automatic },
                { value: 'gpu', label: 'GPU' },
                { value: 'cpu', label: 'CPU' },
              ]}
            />
            {/* One model a line, in a narrow column: the label and its hint keep their width. */}
            <div className="flex max-w-64 items-start justify-end gap-2 text-[11px] text-muted-foreground">
              {loaded.length > 0 ? (
                <>
                  <ul className="min-w-0 text-right">
                    {loaded.map((l) => (
                      <li key={l.id} className="break-words">
                        <span className="text-foreground">{catalog.models.find((m) => m.id === l.id)?.name ?? l.id}</span>
                        {lv.loadedOn(l.device)}
                        {l.ramMb ? ` · ${formatMb(l.ramMb)}` : ''}
                      </li>
                    ))}
                  </ul>
                  <Button variant="ghost" size="xs" className="shrink-0" onClick={() => void invoke('voice_local_unload').then(refresh)}>
                    {lv.unload}
                  </Button>
                </>
              ) : (
                current?.installed && (
                  <Button variant="ghost" size="xs" onClick={load} disabled={loading}>
                    {loading ? <Loader2 className="animate-spin" /> : null} {lv.loadNow}
                  </Button>
                )
              )}
            </div>
          </div>
        </SettingField>

        <SettingField k="voiceLocalUnloadMinutes" label={lv.unloadAfter} indent hint={lv.unloadAfterHint}>
          <Select
            value={String(terminal?.voiceLocalUnloadMinutes ?? 10)}
            onValueChange={(v) => patch({ voiceLocalUnloadMinutes: Number(v) === 10 ? undefined : Number(v) })}
          >
            <SelectTrigger className="w-40" aria-label={lv.unloadAfterLabel}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[2, 5, 10, 30, 60, 0].map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n === 0 ? lv.never : lv.minutes(n)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingField>
      </MoreSettings>
    </>
  );
}

/** The words a model always gets wrong, put right after it. */
export function VoiceReplacements() {
  const { terminal, patch } = useTerminalSettings();
  const t = useT();
  const lv = t.settings.terminal.localVoice;
  const replacements = terminal?.voiceLocalReplacements ?? [];
  const setReplacements = (list: { from: string; to: string }[]) => patch({ voiceLocalReplacements: list.length ? list : undefined });
  return (
    <SettingField
      k="voiceLocalReplacements"
      label={lv.replacements}
      wide
      hint={lv.replacementsHint}
    >
      <div className="flex w-full flex-col gap-1.5">
        {replacements.map((r, i) => (
          <div key={i} className="flex items-center gap-2">
            <Input
              value={r.from}
              placeholder={lv.heard}
              className="h-7 flex-1 text-xs"
              onChange={(e) => setReplacements(replacements.map((x, j) => (j === i ? { ...x, from: e.target.value } : x)))}
            />
            <span className="text-faint">→</span>
            <Input
              value={r.to}
              placeholder={lv.written}
              className="h-7 flex-1 text-xs"
              onChange={(e) => setReplacements(replacements.map((x, j) => (j === i ? { ...x, to: e.target.value } : x)))}
            />
            <Button variant="ghost" size="xs" onClick={() => setReplacements(replacements.filter((_, j) => j !== i))} aria-label={t.common.remove}>
              <X />
            </Button>
          </div>
        ))}
        <div>
          <Button variant="outline" size="xs" onClick={() => setReplacements([...replacements, { from: '', to: '' }])}>
            <Plus /> {lv.addWord}
          </Button>
        </div>
      </div>
    </SettingField>
  );
}
