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
import { Check, Cpu, Download, FolderOpen, HardDrive, Loader2, MemoryStick, Plus, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Segmented } from '@/components/ui/Segmented';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { openInExplorer } from '@/lib/tauri';
import { cn } from '@/lib/utils';
import { SettingField, SwitchField } from './controls';
import { useTerminalSettings } from './useTerminalSettings';

interface ModelView {
  id: string;
  name: string;
  engine: string;
  /** Realtime (streaming): writes out speech as it comes; live text always on. */
  realtime: boolean;
  description: string;
  languages: string[];
  quantization: string | null;
  ramMb: number | null;
  wer: number | null;
  speed: number | null;
  recommended: boolean;
  source: 'builtin' | 'user' | 'override';
  supported: boolean;
  unsupportedReason: string | null;
  installed: boolean;
  diskBytes: number;
  downloadBytes: number | null;
  component: string | null;
}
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

function formatBytes(n: number | null | undefined): string {
  if (n == null) return '?';
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)} GB`;
  if (n >= 1024 ** 2) return `${Math.round(n / 1024 ** 2)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

function formatMb(mb: number | null | undefined): string {
  if (mb == null) return '?';
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`;
}

const ENGINE_LABEL: Record<string, string> = {
  parakeet: 'Parakeet (ONNX)',
  whisper: 'Whisper (transcribe.cpp)',
  nemotron: 'Nemotron (ONNX)',
  gguf: 'GGUF (transcribe.cpp)',
};

function languagesLabel(langs: string[]): string {
  if (langs.length === 0) return '';
  if (langs.includes('multilingual')) return '99 languages';
  const fr = langs.includes('fr') ? 'French, ' : '';
  return `${fr}${langs.length} languages`;
}

/** The model of a kind the settings choose (the older single setting when it is of that kind). */
function chosenModel(
  terminal: { voiceRealtimeModel?: string; voiceOfflineModel?: string; voiceLocalModel?: string } | undefined,
  models: ModelView[] | undefined,
  realtime: boolean,
): string | undefined {
  const own = realtime ? terminal?.voiceRealtimeModel : terminal?.voiceOfflineModel;
  if (own) return own;
  const old = terminal?.voiceLocalModel;
  return old && models?.some((m) => m.id === old && m.realtime === realtime) ? old : undefined;
}

export function LocalVoiceSettings({ mode }: { mode: 'realtime' | 'offline' }) {
  const { terminal, patch } = useTerminalSettings();
  const [catalog, setCatalog] = useState<CatalogView | null>(null);
  const [status, setStatus] = useState<StatusView | null>(null);
  const [progress, setProgress] = useState<Record<string, DownloadEvent>>({});
  const [loading, setLoading] = useState(false);
  const realtime = mode === 'realtime';
  const selected = chosenModel(terminal ?? undefined, catalog?.models, realtime);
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
        if (ev.state === 'error') toast.error('Download failed', { description: ev.error ?? undefined, duration: 12_000 });
        refresh();
      }),
      listen('voice-local-model', () => refresh()),
    ];
    return () => offs.forEach((p) => void p.then((off) => off()));
  }, [refresh]);

  if (!catalog) {
    return (
      <SettingField k="voiceLocalModel" label="Model" hint="Reading the catalog…">
        <Loader2 className="size-4 animate-spin text-muted-foreground" />
      </SettingField>
    );
  }

  const install = (id: string) => {
    setProgress((p) => ({ ...p, [id]: { id, stage: 'model', done: 0, total: null, state: 'running', error: null } }));
    void invoke('voice_local_install', { id }).catch((e) => {
      toast.error('Download failed', { description: String(e) });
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
      .catch((e) => toast.error('Could not delete it', { description: String(e) }));
  const removeComponent = (c: ComponentView) =>
    void invoke('voice_local_remove_component', { id: c.id })
      .then(refresh)
      .catch((e) => toast.error('Could not delete it', { description: String(e) }));
  const load = () => {
    setLoading(true);
    void invoke('voice_local_load')
      .catch((e) => toast.error('The model could not load', { description: String(e), duration: 12_000 }))
      .finally(() => {
        setLoading(false);
        refresh();
      });
  };

  const current = catalog.models.find((m) => m.id === selected);
  const loaded = status?.loaded ?? [];
  const select = (kind: 'realtime' | 'offline', id: string) => patch(kind === 'realtime' ? { voiceRealtimeModel: id } : { voiceOfflineModel: id });
  const gpuNote = [
    catalog.gpuOnnx ? `Parakeet: ${catalog.gpuOnnx}` : 'Parakeet: CPU only here',
    catalog.gpuOnnx === 'DirectML' ? 'Nemotron: DirectML' : 'Nemotron: CPU',
    catalog.gpuWhisper ? `Whisper, Voxtral, Nemotron Unified: ${catalog.gpuWhisper}` : 'Whisper, Voxtral, Nemotron Unified: CPU only here',
  ].join(' · ');
  const replacements = terminal?.voiceLocalReplacements ?? [];
  const modelCards = (kind: 'realtime' | 'offline', chosen: string | undefined) =>
    catalog.models
      .filter((m) => m.realtime === (kind === 'realtime'))
      .map((m) => {
            const p = progress[m.id];
            const isSelected = chosen === m.id;
            const inMemory = loaded.find((l) => l.id === m.id);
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
                    title={m.installed ? 'Use this model' : 'Download it first'}
                    aria-label={`Use ${m.name}`}
                    aria-pressed={isSelected}
                  >
                    {isSelected && <Check className="size-3" />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-sm font-medium text-foreground">{m.name}</span>
                      <span
                        className={cn(
                          'rounded-full px-1.5 py-px text-[10px] font-medium',
                          m.realtime ? 'bg-accent-text/12 text-accent-text' : 'bg-surface-muted text-muted-foreground'
                        )}
                        title={
                          m.realtime
                            ? 'Built for streaming: writes out what you say as it comes, about half a second behind (Local realtime, or the preview of Local offline).'
                            : 'Writes out a recording once it is whole (Local offline): better, but only once you stop — or at each long pause.'
                        }
                      >
                        {m.realtime ? 'Realtime' : 'Offline'}
                      </span>
                      {m.recommended && <span className="rounded-full bg-st-done/15 px-1.5 py-px text-[10px] font-medium text-st-done">Recommended</span>}
                      {m.source !== 'builtin' && (
                        <span className="rounded-full bg-surface-muted px-1.5 py-px text-[10px] text-muted-foreground">{m.source === 'user' ? 'Yours' : 'Yours (edited)'}</span>
                      )}
                      {inMemory && <span className="rounded-full bg-accent-text/12 px-1.5 py-px text-[10px] text-accent-text">In memory · {inMemory.device}</span>}
                    </div>
                    {m.description && <p className="mt-0.5 text-xs text-muted-foreground">{m.description}</p>}
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-faint">
                      <span>{ENGINE_LABEL[m.engine] ?? m.engine}</span>
                      {m.languages.length > 0 && <span>{languagesLabel(m.languages)}</span>}
                      <span className="flex items-center gap-1" title="Download size">
                        <HardDrive className="size-3" /> {formatBytes(m.downloadBytes)}
                      </span>
                      <span className="flex items-center gap-1" title="Memory while loaded">
                        <MemoryStick className="size-3" /> {inMemory?.ramMb ? `${formatMb(inMemory.ramMb)} measured` : `≈ ${formatMb(m.ramMb)}`}
                      </span>
                      {m.wer != null && <span title="Words wrong (indicative)">{m.wer}% errors</span>}
                      {m.speed != null && <span title="× real time (indicative)">{m.speed}× real time</span>}
                    </div>
                    {!m.supported && m.unsupportedReason && <p className="mt-1 text-[11px] text-st-blocked">{m.unsupportedReason}</p>}
                    {p && (
                      <div className="mt-2 flex items-center gap-2">
                        {pct != null ? <Progress value={pct} className="h-1.5 flex-1" /> : <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
                        <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                          {p.stage === 'runtime' ? 'Runtime ' : ''}
                          {p.total ? `${formatBytes(p.done)} / ${formatBytes(p.total)}` : formatBytes(p.done)}
                        </span>
                        <Button variant="ghost" size="xs" onClick={() => void invoke('voice_local_cancel_install', { id: m.id })} title="Cancel" aria-label="Cancel the download">
                          <X />
                        </Button>
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {m.installed ? (
                      <>
                        <span className="text-[11px] text-faint">{formatBytes(m.diskBytes)}</span>
                        <Button variant="ghost" size="xs" onClick={() => remove(m)} title="Delete its files" aria-label={`Delete ${m.name}`}>
                          <Trash2 />
                        </Button>
                      </>
                    ) : (
                      !p && (
                        <Button variant="outline" size="xs" disabled={!m.supported} onClick={() => install(m.id)}>
                          <Download /> {m.diskBytes > 0 ? 'Resume' : 'Download'}
                        </Button>
                      )
                    )}
                  </div>
                </div>
              </div>
            );
          });

  const setReplacements = (list: { from: string; to: string }[]) => patch({ voiceLocalReplacements: list.length ? list : undefined });

  return (
    <>
      <SettingField
        k="voiceLocalModel"
        label="Model"
        indent
        wide
        hint={`${realtime ? "Realtime models are built for streaming: what they write as you speak is the text." : "Offline models write out a recording once it is whole — whole when they can take it, Parakeet in pieces of 20 seconds at most cut at pauses."} Downloaded once, then everything stays on this machine. The memory is what the model takes while loaded; the error rate and speed are indicative (published by Superwhisper, on an Apple M4).`}
      >
        <div className="flex w-full flex-col gap-1.5">
          {modelCards(mode, selected)}
          {catalog.components.map((c) => (
            <div key={c.id} className="flex items-center gap-3 rounded-md border border-dashed border-border px-3 py-1.5 text-xs">
              <Cpu className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className="text-foreground">{c.name}</span>
                <span className="text-faint"> · {c.installed ? `${formatBytes(c.diskBytes)} on disk` : `${formatBytes(c.downloadBytes)}, downloaded with its first model`}</span>
                <span className="block text-[11px] text-faint">{c.description}</span>
              </span>
              {c.installed && (
                <Button variant="ghost" size="xs" onClick={() => removeComponent(c)} title="Delete it" aria-label={`Delete ${c.name}`}>
                  <Trash2 />
                </Button>
              )}
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-[11px] text-faint">
            <span>{formatBytes(catalog.totalBytes)} used in all</span>
            <button type="button" className="flex items-center gap-1 hover:text-foreground" onClick={() => void openInExplorer(catalog.modelsDir).catch(() => {})}>
              <FolderOpen className="size-3" /> Models folder
            </button>
            <span title={catalog.catalogPath}>
              More models: your catalog file, or <code className="font-mono">cortx voice models add</code> (see <code className="font-mono">cortx docs</code>)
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
            label="Preview while you speak"
            indent
            hint={
              preview === 'web'
                ? "The window's speech recognition shows what you say, dimmed, and the offline model's text takes its place. It is only for show; on Windows it is Microsoft's online service, which may fail inside an app — then there is no preview, the dictation goes on."
                : preview === 'local'
                  ? 'A realtime model below shows what you say, dimmed, and the offline model’s text takes its place: both stay on this machine, and both are in memory.'
                  : 'Nothing shows while you speak: the text comes when the offline model has written it out (at each long pause, with the background passes).'
            }
          >
            <Segmented<'web' | 'local' | 'off'>
              size="sm"
              value={preview}
              onChange={(v) => patch({ voicePreview: v === 'web' ? undefined : v })}
              options={[
                { value: 'web', label: 'Web', title: "The window's speech recognition" },
                { value: 'local', label: 'Realtime model', title: 'A realtime model on this machine' },
                { value: 'off', label: 'Off' },
              ]}
            />
          </SettingField>
          {preview === 'local' && (
            <SettingField k="voiceRealtimeModel" label="Preview model" indent wide hint="A realtime model, for the preview only.">
              <div className="flex w-full flex-col gap-1.5">{modelCards('realtime', chosenModel(terminal ?? undefined, catalog.models, true))}</div>
            </SettingField>
          )}
          <SwitchField
            k="voiceBackgroundPasses"
            id="voice-background-passes"
            label="Write phrases out at long pauses"
            hint="While you speak, each time you pause for a second the offline model writes out the phrase before it, in place of its preview: when you stop, only the last one is left to write. Off: all of it is written out when you stop."
            checked={terminal?.voiceBackgroundPasses !== false}
            onChange={(v) => patch({ voiceBackgroundPasses: v ? undefined : false })}
            indent
          />
        </>
      )}

      <SettingField
        k="voiceLocalProcessor"
        label="Runs on"
        indent
        hint={`Automatic: the graphics card when there is a way to it, else the processor — and the processor again if the card fails to load the model. ${gpuNote}.`}
      >
        <div className="flex flex-col items-end gap-1.5">
          <Segmented<'auto' | 'gpu' | 'cpu'>
            size="sm"
            value={processor}
            onChange={(v) => patch({ voiceLocalProcessor: v === 'auto' ? undefined : v })}
            options={[
              { value: 'auto', label: 'Automatic' },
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
                      <span className="text-foreground">{catalog.models.find((m) => m.id === l.id)?.name ?? l.id}</span> on {l.device}
                      {l.ramMb ? ` · ${formatMb(l.ramMb)}` : ''}
                    </li>
                  ))}
                </ul>
                <Button variant="ghost" size="xs" className="shrink-0" onClick={() => void invoke('voice_local_unload').then(refresh)}>
                  Unload
                </Button>
              </>
            ) : (
              current?.installed && (
                <Button variant="ghost" size="xs" onClick={load} disabled={loading}>
                  {loading ? <Loader2 className="animate-spin" /> : null} Load now
                </Button>
              )
            )}
          </div>
        </div>
      </SettingField>

      <SettingField k="voiceLocalUnloadMinutes" label="Free the memory after" indent hint="Without a dictation for this long, the model leaves memory; the next dictation loads it again (a second or two).">
        <Select
          value={String(terminal?.voiceLocalUnloadMinutes ?? 10)}
          onValueChange={(v) => patch({ voiceLocalUnloadMinutes: Number(v) === 10 ? undefined : Number(v) })}
        >
          <SelectTrigger className="w-40" aria-label="Unload the model after">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {[2, 5, 10, 30, 60, 0].map((n) => (
              <SelectItem key={n} value={String(n)}>
                {n === 0 ? 'Never' : `${n} minutes${n === 10 ? ' (default)' : ''}`}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingField>

      <SettingField
        k="voiceLocalReplacements"
        label="Words to correct"
        indent
        wide
        hint="Put right after each dictation, whole words, any case. The corrected words are also given to Whisper as vocabulary, which helps it spell them."
      >
        <div className="flex w-full flex-col gap-1.5">
          {replacements.map((r, i) => (
            <div key={i} className="flex items-center gap-2">
              <Input
                value={r.from}
                placeholder="heard"
                className="h-7 flex-1 text-xs"
                onChange={(e) => setReplacements(replacements.map((x, j) => (j === i ? { ...x, from: e.target.value } : x)))}
              />
              <span className="text-faint">→</span>
              <Input
                value={r.to}
                placeholder="written"
                className="h-7 flex-1 text-xs"
                onChange={(e) => setReplacements(replacements.map((x, j) => (j === i ? { ...x, to: e.target.value } : x)))}
              />
              <Button variant="ghost" size="xs" onClick={() => setReplacements(replacements.filter((_, j) => j !== i))} aria-label="Remove">
                <X />
              </Button>
            </div>
          ))}
          <div>
            <Button variant="outline" size="xs" onClick={() => setReplacements([...replacements, { from: '', to: '' }])}>
              <Plus /> Add a word
            </Button>
          </div>
        </div>
      </SettingField>
    </>
  );
}
