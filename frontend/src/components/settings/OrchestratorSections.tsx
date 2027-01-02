/**
 * Settings > Orchestrator (alpha), in the order of a conversation: who you
 * talk to, how you begin, how your message ends, what is read aloud, how you
 * are written down; then the orchestrator itself, what it is told and your
 * projects (`src-tauri/src/orchestrator.rs`, `ear.rs`).
 * Every change is written at once, then applied on the Rust side.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { listen } from '@tauri-apps/api/event';
import { Check, Download, Loader2, Mic, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Segmented } from '@/components/ui/Segmented';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { stopPaneAgent } from '@/components/terminal/agent-view/agentGuiStore';
import { msg, useT } from '@/i18n';
import {
  applyOrchestrator,
  DEFAULT_ORCHESTRATOR,
  earStatus,
  forgetWord,
  installEar,
  listenNow,
  ORCHESTRATOR_VOICE_KEYS,
  orchestratorOverview,
  orchestratorVoice,
  recordSpeech,
  recordWord,
  sayToOrchestrator,
  saveWord,
  useVoiceHeld,
  watchEar,
  type EarStatus,
  type OrchestratorOverview,
  type WordKind,
} from '@/lib/orchestrator';
import { talkTo } from '@/lib/talkTo';
import { nativeVoiceKind } from '@/lib/voice';
import { SpokenVoiceSettings } from '@/components/terminal/settings/SpokenVoiceSettings';
import { VoiceSettings } from '@/components/terminal/settings/VoiceSettings';
import { TerminalSettingsContext, type TerminalSettingsHandle } from '@/components/terminal/settings/useTerminalSettings';
import { allWindowLeaves } from '@/lib/terminalLayout';
import { cn } from '@/lib/utils';
import { useAppStore } from '@/stores/appStore';
import { useTerminalLayoutStore } from '@/stores/terminalLayoutStore';
import type { CodeWord, OrchestratorSettings, ProjectGuidance, TerminalConfig } from '@/types';
import { HotkeyInput } from './HotkeyInput';
import { CONTROL_WIDTH, MoreSettings, Section, SectionBody, SectionNote, SettingRow } from './SettingsPrimitives';

const WORD_TIMES = 4;
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;

// Writes go one after the other: the last one wins, and is applied last.
let writing: Promise<unknown> = Promise.resolve();

function useOrchestrator() {
  const stored = useAppStore((s) => s.settings?.orchestrator);
  const settings = useMemo(() => ({ ...DEFAULT_ORCHESTRATOR, ...stored }), [stored]);
  const patch = useCallback((change: Partial<OrchestratorSettings>) => {
    writing = writing
      .then(async () => {
        const { settings: all, updateSettings } = useAppStore.getState();
        if (!all) return;
        await updateSettings({ ...all, orchestrator: { ...DEFAULT_ORCHESTRATOR, ...all.orchestrator, ...change } });
        await applyOrchestrator();
      })
      .catch((e) => toast.error(msg().orchestrator.saveFailed, { description: String(e) }));
  }, []);
  return { settings, patch };
}

/** A text kept while it is typed, written when the field is left. */
function DraftInput({ value, onCommit, ...props }: { value: string; onCommit: (v: string) => void } & Omit<React.ComponentProps<typeof Input>, 'value' | 'onChange' | 'onBlur'>) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <Input
      {...props}
      value={draft ?? value}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== null && draft.trim() !== value) onCommit(draft.trim());
        setDraft(null);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
    />
  );
}

function DraftArea({ value, onCommit, ...props }: { value: string; onCommit: (v: string) => void } & Omit<React.ComponentProps<typeof Textarea>, 'value' | 'onChange' | 'onBlur'>) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <Textarea
      {...props}
      value={draft ?? value}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== null && draft !== value) onCommit(draft);
        setDraft(null);
      }}
    />
  );
}

export function OrchestratorSections() {
  const { settings, patch } = useOrchestrator();
  const [overview, setOverview] = useState<OrchestratorOverview | null>(null);
  useEffect(() => {
    // The settings are written and applied first: the texts follow them.
    void writing.then(orchestratorOverview).then(setOverview).catch(() => {});
  }, [settings]);
  return (
    <>
      <WhoSection settings={settings} patch={patch} overview={overview} />
      <EarSection settings={settings} patch={patch} />
      <EndSection settings={settings} patch={patch} />
      <AloudSection settings={settings} patch={patch} />
      <VoiceSection settings={settings} patch={patch} />
      {settings.enabled && <AgentSection settings={settings} patch={patch} />}
      <ProjectsSection settings={settings} patch={patch} overview={overview} />
      <InstructionsSection settings={settings} patch={patch} overview={overview} />
    </>
  );
}

interface SectionProps {
  settings: OrchestratorSettings;
  patch: (change: Partial<OrchestratorSettings>) => void;
}

// ---------------------------------------------------------------------------

function AgentSection({ settings: s, patch }: SectionProps) {
  const o = useT().orchestrator.main;
  const [say, setSay] = useState('');
  const [sending, setSending] = useState(false);
  const send = async () => {
    if (!say.trim() || sending) return;
    setSending(true);
    try {
      await sayToOrchestrator(say.trim());
      setSay('');
      toast.success(o.sent);
    } catch (e) {
      toast.error(String(e));
    } finally {
      setSending(false);
    }
  };
  const restart = async () => {
    const at = allWindowLeaves(useTerminalLayoutStore.getState().doc.window).find(({ leaf }) => leaf.role === 'orchestrator');
    if (at) await stopPaneAgent(at.leaf.terminalId);
    toast.success(o.restarted);
  };
  const toggle = (key: 'delegateOnly' | 'followUp', label: string, hint: string) => (
    <SettingRow label={label} hint={hint} htmlFor={`orchestrator-${key}`}>
      <Switch id={`orchestrator-${key}`} checked={s[key]} onCheckedChange={(v) => patch({ [key]: v })} />
    </SettingRow>
  );
  return (
    <Section id="orchestrator-agent" title={o.title} description={o.description}>
          <SettingRow label={o.say} hint={o.sayHint} htmlFor="orchestrator-say" wide>
            <div className="flex gap-2">
              <Input
                id="orchestrator-say"
                value={say}
                placeholder={o.sayPlaceholder}
                onChange={(e) => setSay(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void send();
                }}
              />
              <Button variant="outline" disabled={!say.trim() || sending} onClick={() => void send()}>
                {sending && <Loader2 className="animate-spin" />}
                {o.send}
              </Button>
            </div>
          </SettingRow>
          <SettingRow label={o.replyMode} hint={o.replyHints[s.replyMode]}>
            <Segmented<'short' | 'full'>
              size="sm"
              value={s.replyMode}
              onChange={(v) => patch({ replyMode: v })}
              options={[
                { value: 'short', label: o.short },
                { value: 'full', label: o.full },
              ]}
            />
          </SettingRow>
          {toggle('delegateOnly', o.delegate, o.delegateHint)}
          {toggle('followUp', o.followUp, o.followUpHint)}
          <SettingRow label={o.model} hint={o.modelHint} htmlFor="orchestrator-model">
            <DraftInput id="orchestrator-model" className={CONTROL_WIDTH} value={s.model ?? ''} onCommit={(v) => patch({ model: v || undefined })} />
          </SettingRow>
          <SettingRow label={o.effort}>
            <Select value={s.effort ?? 'default'} onValueChange={(v) => patch({ effort: v === 'default' ? undefined : v })}>
              <SelectTrigger className={CONTROL_WIDTH} aria-label={o.effort}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="default">{o.effortDefault}</SelectItem>
                {EFFORTS.map((e) => (
                  <SelectItem key={e} value={e}>
                    {e}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </SettingRow>
          <SettingRow label={o.folder} hint={o.folderHint} htmlFor="orchestrator-folder" wide>
            <DraftInput id="orchestrator-folder" value={s.folder ?? ''} onCommit={(v) => patch({ folder: v || undefined })} />
          </SettingRow>
          <SectionBody className="flex flex-wrap items-center justify-between gap-3">
            <p className="min-w-0 flex-1 text-xs text-muted-foreground">{o.next}</p>
            <Button variant="outline" size="sm" onClick={() => void restart()}>
              <RotateCcw />
              {o.restart}
            </Button>
          </SectionBody>
    </Section>
  );
}

// ---------------------------------------------------------------------------

function InstructionsSection({ settings: s, patch, overview }: SectionProps & { overview: OrchestratorOverview | null }) {
  const o = useT().orchestrator.instructions;
  const [shown, setShown] = useState(false);
  return (
    <Section
      id="orchestrator-instructions"
      title={o.title}
      description={o.description}
      action={
        s.prompt ? (
          <Button variant="ghost" size="xs" onClick={() => patch({ prompt: undefined })}>
            <RotateCcw />
            {o.reset}
          </Button>
        ) : (
          <Button variant="ghost" size="xs" disabled={!overview} onClick={() => patch({ prompt: overview?.defaultInstructions })}>
            {o.start}
          </Button>
        )
      }
    >
      <SettingRow label={o.label} hint={o.hint} htmlFor="orchestrator-prompt" wide>
        <DraftArea
          id="orchestrator-prompt"
          className="max-h-96 min-h-32 text-xs"
          value={s.prompt ?? ''}
          placeholder={overview?.defaultInstructions}
          onCommit={(v) => patch({ prompt: v.trim() ? v : undefined })}
        />
      </SettingRow>
      <SectionBody>
        <Button variant="ghost" size="xs" disabled={!overview} onClick={() => setShown((v) => !v)}>
          {shown ? o.hide : o.show}
        </Button>
        {shown && <pre className="mt-2 max-h-80 overflow-auto rounded-sm bg-surface-muted p-3 font-mono text-xs whitespace-pre-wrap">{overview?.fullInstructions}</pre>}
      </SectionBody>
    </Section>
  );
}

// ---------------------------------------------------------------------------

function ProjectsSection({ settings: s, patch, overview }: SectionProps & { overview: OrchestratorOverview | null }) {
  const o = useT().orchestrator.projects;
  const projects = useAppStore((st) => st.projects);
  const [query, setQuery] = useState('');
  const sessionsOf = (id: string) => (overview?.sessions.find((g) => g.projectId === id)?.sessions ?? []).filter((x) => !x.orchestrator);
  const set = (id: string, change: Partial<ProjectGuidance>) => {
    const next = { ...s.projects?.[id], ...change };
    const all = { ...s.projects };
    if (next.note?.trim() || next.mainSession) all[id] = next;
    else delete all[id];
    patch({ projects: all });
  };
  // Those with sessions or a note first: the ones you are working on.
  const weight = (id: string) => (sessionsOf(id).length > 0 ? 2 : 0) + (s.projects?.[id] ? 1 : 0);
  const listed = projects
    .filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => weight(b.id) - weight(a.id) || a.name.localeCompare(b.name));
  return (
    <Section id="orchestrator-projects" title={o.title} description={o.description}>
      {projects.length === 0 && <SectionNote>{o.none}</SectionNote>}
      {projects.length > 6 && (
        <SectionBody>
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={o.search} aria-label={o.search} />
        </SectionBody>
      )}
      {listed.map((p, i) => {
        const sessions = sessionsOf(p.id);
        const main = s.projects?.[p.id]?.mainSession;
        const gone = !!main && !!overview && !sessions.some((x) => x.leafId === main);
        return (
          <SectionBody key={p.id} className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate text-sm font-medium">{p.name}</div>
                <div className="text-xs text-muted-foreground">{o.open(sessions.length)}</div>
              </div>
              {(sessions.length > 1 || main) && (
                <Select value={main ?? 'auto'} onValueChange={(v) => set(p.id, { mainSession: v === 'auto' ? undefined : v })}>
                  <SelectTrigger className={CONTROL_WIDTH} aria-label={o.mainLabel(p.name)}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto">{o.mainAuto}</SelectItem>
                    {gone && <SelectItem value={main}>{o.mainGone}</SelectItem>}
                    {sessions.map((x) => (
                      <SelectItem key={x.leafId} value={x.leafId}>
                        {x.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
            <DraftArea
              className="min-h-9 text-sm"
              rows={1}
              value={s.projects?.[p.id]?.note ?? ''}
              placeholder={i === 0 ? o.notePlaceholder : undefined}
              aria-label={o.noteLabel(p.name)}
              onCommit={(v) => set(p.id, { note: v })}
            />
          </SectionBody>
        );
      })}
    </Section>
  );
}

// ---------------------------------------------------------------------------

function WhoSection({ settings: s, patch, overview }: SectionProps & { overview: OrchestratorOverview | null }) {
  const o = useT().orchestrator.direct;
  const held = useVoiceHeld();
  const groups = (overview?.sessions ?? []).map((g) => ({ ...g, sessions: g.sessions.filter((x) => x.agent && !x.orchestrator) }));
  const open = groups.flatMap((g) => g.sessions.map((x) => ({ value: x.leafId, label: `${g.projectId ? `${g.project} · ` : ''}${x.title}` })));
  const codes = s.codes ?? [];
  const set = (i: number, change: CodeWord | null) =>
    patch({ codes: change ? codes.map((c, j) => (j === i ? change : c)) : codes.filter((_, j) => j !== i) });
  return (
    <Section id="orchestrator-main" title={o.title} description={o.description}>
      <SettingRow label={o.enable} hint={o.enableHint} htmlFor="orchestrator-enabled">
        <Switch id="orchestrator-enabled" checked={s.enabled} onCheckedChange={(v) => patch({ enabled: v })} />
      </SettingRow>
      <SettingRow label={o.now} hint={s.enabled ? o.nowHint : o.nowHintAlone}>
        <Select value={held?.leaf ?? 'orchestrator'} onValueChange={(v) => void talkTo(v === 'orchestrator' ? null : v)}>
          <SelectTrigger className={CONTROL_WIDTH} aria-label={o.now}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="orchestrator">{s.enabled ? o.orchestrator : o.nobody}</SelectItem>
            {held && !open.some((x) => x.value === held.leaf) && <SelectItem value={held.leaf}>{held.title}</SelectItem>}
            {open.map((x) => (
              <SelectItem key={x.value} value={x.value}>
                {x.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingRow>
      <SettingRow label={o.codes} hint={o.codesHint} wide>
        <div className="space-y-2">
          {codes.map((c, i) => {
            const value = c.session ?? (c.project ? `project:${c.project}` : '');
            return (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <DraftInput className="w-44" value={c.word} placeholder={o.word} aria-label={o.word} onCommit={(word) => set(i, { ...c, word })} />
                <Select value={value} onValueChange={(v) => set(i, v.startsWith('project:') ? { word: c.word, project: v.slice('project:'.length) } : { word: c.word, session: v })}>
                  <SelectTrigger className="min-w-56 flex-1" aria-label={o.target(c.word)}>
                    <SelectValue placeholder={o.choose} />
                  </SelectTrigger>
                  <SelectContent>
                    {c.session && !open.some((x) => x.value === c.session) && <SelectItem value={c.session}>{o.gone}</SelectItem>}
                    {groups.filter((g) => g.projectId).map((g) => (
                      <SelectItem key={g.projectId} value={`project:${g.projectId}`}>
                        {o.project(g.project)}
                      </SelectItem>
                    ))}
                    {open.map((x) => (
                      <SelectItem key={x.value} value={x.value}>
                        {x.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button variant="ghost" size="icon-sm" title={o.remove(c.word)} aria-label={o.remove(c.word)} onClick={() => set(i, null)}>
                  <Trash2 />
                </Button>
              </div>
            );
          })}
          <Button variant="outline" size="sm" onClick={() => patch({ codes: [...codes, { word: '' }] })}>
            <Plus />
            {o.add}
          </Button>
        </div>
      </SettingRow>
    </Section>
  );
}

// ---------------------------------------------------------------------------

// As `patchTerminalSettings`: shown at once, written when the typing pauses.
let voiceTimer: number | null = null;
function patchVoice(change: Partial<TerminalConfig>) {
  const { settings: all } = useAppStore.getState();
  if (!all) return;
  const before = { ...DEFAULT_ORCHESTRATOR, ...all.orchestrator };
  useAppStore.setState({ settings: { ...all, orchestrator: { ...before, voice: { ...before.voice, ...change } } } });
  if (voiceTimer !== null) window.clearTimeout(voiceTimer);
  voiceTimer = window.setTimeout(flushVoice, 250);
}
function flushVoice() {
  if (voiceTimer === null) return;
  window.clearTimeout(voiceTimer);
  voiceTimer = null;
  const { settings, updateSettings } = useAppStore.getState();
  if (!settings) return;
  writing = writing.then(() => updateSettings(settings)).catch((e) => toast.error(msg().orchestrator.saveFailed, { description: String(e) }));
}

/** The voice settings it goes by, written through `TerminalSettingsContext`. */
function OwnVoice({ children }: { children: ReactNode }) {
  const all = useAppStore((st) => st.settings);
  const terminal = useMemo(() => orchestratorVoice(all), [all]);
  const handle = useMemo<TerminalSettingsHandle>(() => ({ terminal, patch: patchVoice }), [terminal]);
  useEffect(() => flushVoice, []);
  return <TerminalSettingsContext.Provider value={handle}>{children}</TerminalSettingsContext.Provider>;
}

/** How you are written down: with the settings of Agents > Voice, or its own. */
function VoiceSection({ settings: s, patch }: SectionProps) {
  const t = useT();
  const o = t.orchestrator.voice;
  const e = t.orchestrator.ear;
  const all = useAppStore((st) => st.settings);
  const { status } = useEar(s);
  const own = s.ownVoice && !!s.voice;
  const quickWrite = !!status?.quickWrite && s.engine === 'claude';
  const input = orchestratorVoice(all)?.voiceInput;
  const mode = input === 'offline' || input === 'web' || (input === 'native' && nativeVoiceKind() !== 'none') ? input : 'realtime';
  const local = mode === 'realtime' || mode === 'offline';
  const choose = (v: 'same' | 'own') => {
    if (v === 'same') return patch({ ownVoice: false });
    // The first time, from where Agents > Voice stands.
    const from = all && !s.voice ? Object.fromEntries(ORCHESTRATOR_VOICE_KEYS.map((k) => [k, all.terminal[k]])) : undefined;
    patch({ ownVoice: true, ...(from ? { voice: { ...from, voiceInput: !from.voiceInput || from.voiceInput === 'off' ? 'realtime' : from.voiceInput } as Partial<TerminalConfig> } : {}) });
  };
  return (
    <Section id="orchestrator-voice" title={o.title} description={o.description}>
      <SettingRow label={o.source} hint={own ? o.ownHint : o.sameHint}>
        <Segmented<'same' | 'own'>
          size="sm"
          value={own ? 'own' : 'same'}
          onChange={choose}
          options={[
            { value: 'same', label: o.same },
            { value: 'own', label: o.own },
          ]}
        />
      </SettingRow>
      {own && (
        <OwnVoice>
          <VoiceSettings ear />
        </OwnVoice>
      )}
      {(!local || quickWrite) && (
        <SettingRow label={e.fallback} hint={e.fallbackHint} htmlFor="orchestrator-voice-fallback">
          <Switch id="orchestrator-voice-fallback" checked={s.localFallback} onCheckedChange={(v) => patch({ localFallback: v })} />
        </SettingRow>
      )}
      {status?.quickWrite && (
        <MoreSettings label={e.quickWrite}>
        <SettingRow label={e.engine} hint={quickWrite ? e.engineHints.claude : e.engineHints.local}>
          <Segmented<'local' | 'claude'>
            size="sm"
            value={quickWrite ? 'claude' : 'local'}
            onChange={(v) => patch({ engine: v })}
            options={[
              { value: 'local', label: e.local },
              { value: 'claude', label: e.quickWrite },
            ]}
          />
        </SettingRow>
        {quickWrite && (
        <>
          <SettingRow label={e.key} hint={e.keyHint} indent>
            <Select value={s.quickWriteKey} onValueChange={(v) => patch({ quickWriteKey: v as OrchestratorSettings['quickWriteKey'] })}>
              <SelectTrigger className="w-40" aria-label={e.key}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(['rightCtrl', 'rightAlt', 'rightShift'] as const).map((k) => (
                  <SelectItem key={k} value={k}>
                    {e.keys[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </SettingRow>
          <SettingRow label={e.capture} hint={e.captureHints[s.quickWriteCapture]} indent>
            <Segmented<OrchestratorSettings['quickWriteCapture']>
              size="sm"
              value={s.quickWriteCapture}
              onChange={(v) => patch({ quickWriteCapture: v })}
              options={(['auto', 'bubble', 'clipboard'] as const).map((v) => ({ value: v, label: e.captures[v] }))}
            />
          </SettingRow>
        </>
      )}
        </MoreSettings>
      )}
    </Section>
  );
}

/** What is read aloud, where it shows, and with which voice. */
function AloudSection({ settings: s, patch }: SectionProps) {
  const o = useT().orchestrator.aloud;
  const own = s.ownVoice && !!s.voice;
  return (
    <Section id="orchestrator-aloud" title={o.title} description={o.description}>
      <SettingRow label={o.speak} hint={o.speakHint} htmlFor="orchestrator-speak">
        <Switch id="orchestrator-speak" checked={s.speak} disabled={!s.enabled} onCheckedChange={(v) => patch({ speak: v })} />
      </SettingRow>
      <SettingRow label={o.direct} hint={o.directHints[s.directSpeech]}>
        <Segmented<OrchestratorSettings['directSpeech']>
          size="sm"
          value={s.directSpeech}
          onChange={(v) => patch({ directSpeech: v })}
          options={(['off', 'news', 'reply'] as const).map((v) => ({ value: v, label: o.directs[v] }))}
        />
      </SettingRow>
      <SettingRow label={o.bubble} hint={o.bubbleHints[s.readingBubble]}>
        <Segmented<OrchestratorSettings['readingBubble']>
          size="sm"
          value={s.readingBubble}
          onChange={(v) => patch({ readingBubble: v })}
          options={(['always', 'away', 'never'] as const).map((v) => ({ value: v, label: o.bubbles[v] }))}
        />
      </SettingRow>
      {own ? (
        <OwnVoice>
          <SpokenVoiceSettings />
        </OwnVoice>
      ) : (
        <SectionNote>{o.sameVoice}</SectionNote>
      )}
    </Section>
  );
}

// ---------------------------------------------------------------------------

type Recording = { step: 'word' | 'gap' | 'speech' | 'working'; n: number };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** What the ear is at, asked again when the settings or itself change. */
function useEar(s: OrchestratorSettings) {
  const [status, setStatus] = useState<EarStatus | null>(null);
  const look = useCallback(() => void earStatus().then(setStatus).catch(() => {}), []);
  useEffect(() => {
    void writing.then(look);
  }, [look, s]);
  useEffect(() => {
    const off = listen('ear-changed', look);
    return () => void off.then((f) => f());
  }, [look]);
  return { status, look };
}

/** A word of yours: recorded, recorded again, forgotten. */
function WordRow({ kind, label, hint, status, look }: { kind: WordKind; label: string; hint: string; status: EarStatus | null; look: () => void }) {
  const o = useT().orchestrator.ear;
  const [recording, setRecording] = useState<Recording | null>(null);
  const [level, setLevel] = useState(0);
  useEffect(() => {
    const off = listen<number>('ear-level', (e) => setLevel(Math.min(1, e.payload * 9)));
    return () => void off.then((f) => f());
  }, []);
  const learn = async () => {
    try {
      for (let n = 1; n <= WORD_TIMES; n++) {
        setRecording({ step: 'word', n });
        await recordWord(kind, n === 1);
        setRecording({ step: 'gap', n });
        await sleep(700);
      }
      setRecording({ step: 'speech', n: 0 });
      await recordSpeech();
      setRecording({ step: 'working', n: 0 });
      if (await saveWord(kind)) toast.success(o.saved);
      else toast.warning(o.weak);
    } catch (e) {
      toast.error(String(e));
    } finally {
      setRecording(null);
      look();
    }
  };
  const w = status?.[kind];
  return (
    <SettingRow label={label} hint={hint} wide>
      {recording ? (
        <div className="flex items-center gap-3 rounded-sm bg-surface-muted px-3 py-2.5" role="status">
          {recording.step === 'working' ? <Loader2 className="size-4 animate-spin" /> : <Mic className={cn('size-4', recording.step === 'gap' ? 'text-faint' : 'text-accent-text')} />}
          <span className="min-w-0 flex-1 text-sm font-medium">
            {recording.step === 'word' ? o.sayWord(recording.n, WORD_TIMES) : recording.step === 'gap' ? o.sayNext : recording.step === 'speech' ? o.speakNow : o.working}
          </span>
          <Meter value={level} />
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" disabled={!status?.installed} onClick={() => void learn()}>
            <Mic />
            {w?.recorded ? o.again : o.record}
          </Button>
          {w?.recorded && (
            <>
              <Button variant="ghost" size="icon-sm" title={o.forget} aria-label={`${o.forget} (${label})`} onClick={() => void forgetWord(kind).then(look)}>
                <Trash2 />
              </Button>
              <span className={cn('inline-flex items-center gap-1.5 text-xs', w.usable ? 'text-st-done' : 'text-st-progress')}>
                {w.usable && <Check className="size-3.5" />}
                {w.usable ? o.recorded : o.weak}
              </span>
            </>
          )}
        </div>
      )}
    </SettingRow>
  );
}

const RIGHT_CTRL = 'RightCtrl';
const DEFAULT_HOTKEY = 'CmdOrCtrl+Alt+V';

/** How you begin: your word, or a key. */
function EarSection({ settings: s, patch }: SectionProps) {
  const o = useT().orchestrator.ear;
  const held = useVoiceHeld();
  const { status, look } = useEar(s);
  const [installing, setInstalling] = useState(false);
  const install = async () => {
    setInstalling(true);
    try {
      await installEar();
    } catch (e) {
      toast.error(String(e));
    } finally {
      setInstalling(false);
      look();
    }
  };
  const key = !s.hotkey ? 'none' : s.hotkey === RIGHT_CTRL ? 'ctrl' : 'keys';
  const on = s.enabled || !!held;
  return (
    <Section id="orchestrator-ear" title={o.title} description={o.description}>
      <SettingRow label={o.models} hint={o.modelsHint}>
        {status?.installed ? (
          <span className="inline-flex items-center gap-1.5 text-xs text-st-done">
            <Check className="size-3.5" />
            {o.ready}
          </span>
        ) : (
          <Button variant="outline" size="sm" disabled={!status || installing} onClick={() => void install()}>
            {installing ? <Loader2 className="animate-spin" /> : <Download />}
            {installing ? o.downloading : o.download(Math.max(1, Math.round((status?.downloadBytes ?? 0) / 1_000_000)))}
          </Button>
        )}
      </SettingRow>
      <WordRow kind="wake" label={o.word} hint={o.wordHint} status={status} look={look} />
      <SettingRow label={o.wake} hint={o.wakeHint} htmlFor="orchestrator-wake">
        <Switch id="orchestrator-wake" checked={s.wake} disabled={!status?.wake.usable} onCheckedChange={(v) => patch({ wake: v })} />
      </SettingRow>
      {on && s.wake && (
        <>
          <SliderRow
            id="orchestrator-sensitivity"
            label={o.sensitivity}
            hint={o.sensitivityHint}
            value={s.wakeSensitivity}
            min={0}
            max={100}
            step={5}
            indent
            show={(v) => (v < 35 ? o.strict : v > 65 ? o.lenient : `${v} %`)}
            onCommit={(v) => patch({ wakeSensitivity: v })}
          />
          <WakeTest label={o.test} hint={o.testHint} />
        </>
      )}
      {s.wake && (
        <SettingRow label={o.interrupt} hint={o.interruptHint} htmlFor="orchestrator-interrupt" indent>
          <Switch id="orchestrator-interrupt" checked={s.interrupt} onCheckedChange={(v) => patch({ interrupt: v })} />
        </SettingRow>
      )}
      {on && status?.error && <SectionNote tone="warning">{status.error}</SectionNote>}
      <SettingRow label={o.hotkey} hint={key === 'ctrl' ? o.hotkeyCtrlHint : o.hotkeyHint}>
        <Segmented<typeof key>
          size="sm"
          value={key}
          onChange={(v) => patch({ hotkey: v === 'none' ? undefined : v === 'ctrl' ? RIGHT_CTRL : DEFAULT_HOTKEY })}
          options={[{ value: 'none', label: o.hotkeys.none }, ...(status?.quickWrite || key === 'ctrl' ? [{ value: 'ctrl' as const, label: o.hotkeys.ctrl }] : []), { value: 'keys', label: o.hotkeys.keys }]}
        />
      </SettingRow>
      {key === 'keys' && (
        <SettingRow label={o.combo} indent>
          <HotkeyInput value={s.hotkey ?? ''} defaultCombo={DEFAULT_HOTKEY} onChange={(v) => patch({ hotkey: v || undefined })} />
        </SettingRow>
      )}
      {key !== 'none' && (
        <SettingRow label={o.hotkeyMode} hint={o.hotkeyModeHints[s.hotkeyMode]} indent>
          <Segmented<OrchestratorSettings['hotkeyMode']>
            size="sm"
            value={s.hotkeyMode}
            onChange={(v) => patch({ hotkeyMode: v })}
            options={(['both', 'hold', 'toggle'] as const).map((v) => ({ value: v, label: o.hotkeyModes[v] }))}
          />
        </SettingRow>
      )}
      <SettingRow label={o.listen} hint={o.listenHint}>
        <Button variant="outline" size="sm" disabled={!on || !status?.installed} onClick={() => void listenNow()}>
          <Mic />
          {o.listenButton}
        </Button>
      </SettingRow>
    </Section>
  );
}

/** How your message ends: it goes, waits, or is thrown away. */
function EndSection({ settings: s, patch }: SectionProps) {
  const t = useT();
  const o = t.orchestrator.end;
  const { status, look } = useEar(s);
  return (
    <Section id="orchestrator-end" title={o.title} description={o.description}>
      <SettingRow label={o.when} hint={s.confirm ? o.whenHints.word : o.whenHints.auto}>
        <Segmented<'auto' | 'word'>
          size="sm"
          value={s.confirm ? 'word' : 'auto'}
          onChange={(v) => patch({ confirm: v === 'word' })}
          options={(['auto', 'word'] as const).map((v) => ({ value: v, label: o.whens[v] }))}
        />
      </SettingRow>
      <SliderRow id="orchestrator-pause" label={o.pause} hint={o.pauseHint} value={s.pauseMs} min={800} max={5000} step={200} show={seconds} onCommit={(v) => patch({ pauseMs: v })} />
      {!s.confirm && (
        <>
          <SliderRow
            id="orchestrator-go-on"
            label={o.goOn}
            hint={o.goOnHint}
            value={s.continueMs}
            min={0}
            max={8000}
            step={500}
            show={(v) => (v === 0 ? t.orchestrator.off : seconds(v))}
            onCommit={(v) => patch({ continueMs: v })}
          />
          <SectionNote>{o.total(seconds(s.pauseMs), s.continueMs ? seconds(s.continueMs) : '', seconds(s.pauseMs + s.continueMs))}</SectionNote>
        </>
      )}
      <SettingRow label={o.sendText} hint={s.confirm ? o.sendTextHints.word : o.sendTextHints.auto} htmlFor="orchestrator-send-text">
        <DraftInput id="orchestrator-send-text" className={CONTROL_WIDTH} value={s.sendWord} placeholder={s.confirm ? o.sendDefault : o.none} onCommit={(v) => patch({ sendWord: v })} />
      </SettingRow>
      <SettingRow label={o.cancelText} hint={o.cancelTextHint} htmlFor="orchestrator-cancel-text">
        <DraftInput id="orchestrator-cancel-text" className={CONTROL_WIDTH} value={s.cancelWord} placeholder={o.none} onCommit={(v) => patch({ cancelWord: v })} />
      </SettingRow>
      <MoreSettings>
        <WordRow kind="send" label={o.sendWord} hint={o.sendWordHint} status={status} look={look} />
      </MoreSettings>
    </Section>
  );
}

const seconds = (ms: number) => `${(ms / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 })} s`;

function Meter({ value, mark }: { value: number; mark?: number }) {
  return (
    <span className="relative block h-1.5 w-32 overflow-hidden rounded-full bg-border" aria-hidden>
      <span className="absolute inset-y-0 left-0 bg-accent-text transition-[width] duration-75" style={{ width: `${Math.round(value * 100)}%` }} />
      {mark !== undefined && <span className="absolute inset-y-0 w-0.5 bg-foreground" style={{ left: `${Math.round(mark * 100)}%` }} />}
    </span>
  );
}

/** How close what is heard comes to the word, live. */
function WakeTest({ label, hint }: { label: string; hint: string }) {
  const [near, setNear] = useState({ value: 0, mark: 0.7 });
  useEffect(() => {
    void watchEar(true).catch(() => {});
    let fade: number | null = null;
    const off = listen<{ score: number; threshold: number; other: number }>('ear-near', ({ payload: p }) => {
      // Full at a perfect match, empty well past ordinary speech.
      const far = p.other * 1.6;
      const place = (d: number) => Math.min(1, Math.max(0, 1 - d / far));
      setNear((n) => ({ value: Math.max(place(p.score), n.value * 0.9), mark: place(p.threshold) }));
      if (fade !== null) window.clearTimeout(fade);
      fade = window.setTimeout(() => setNear((n) => ({ ...n, value: 0 })), 1200);
    });
    return () => {
      if (fade !== null) window.clearTimeout(fade);
      void watchEar(false).catch(() => {});
      void off.then((f) => f());
    };
  }, []);
  return (
    <SettingRow label={label} hint={hint} indent>
      <Meter value={near.value} mark={near.mark} />
    </SettingRow>
  );
}

function SliderRow({ id, label, hint, indent, value, min, max, step, show, onCommit }: { id: string; indent?: boolean; label: string; hint?: string; value: number; min: number; max: number; step: number; show: (v: number) => string; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState<number | null>(null);
  const commit = () => {
    if (draft !== null && draft !== value) onCommit(draft);
    setDraft(null);
  };
  return (
    <SettingRow label={label} hint={hint} htmlFor={id} indent={indent}>
      <input
        id={id}
        type="range"
        className="w-40 accent-primary"
        min={min}
        max={max}
        step={step}
        value={draft ?? value}
        onChange={(e) => setDraft(Number(e.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
      />
      <span className="w-20 text-right text-xs text-muted-foreground tabular-nums">{show(draft ?? value)}</span>
    </SettingRow>
  );
}
