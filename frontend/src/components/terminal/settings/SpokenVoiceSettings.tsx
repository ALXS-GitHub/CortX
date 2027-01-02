/**
 * What reads aloud (Settings > Agents > Voice, and the orchestrator's own):
 * the natural voices to download (`lib/speech.ts`), then, for the answers in
 * French and for those in English, the voice, its tone and its pace.
 */
import { useEffect } from 'react';
import { Download, Loader2, Play, Square, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Segmented } from '@/components/ui/Segmented';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { CONTROL_WIDTH, SettingRow } from '@/components/settings/SettingsPrimitives';
import { chosenVoice, naturalVoice, NO_TONE, speechVoice, VOICE_KEY, type SpeechModel, type SpeechVoice } from '@/lib/naturalVoice';
import { cancelSpeechInstall, installSpeech, removeSpeech, useSpeechStore, watchSpeech } from '@/lib/speech';
import type { SpokenLanguage } from '@/lib/spokenLanguage';
import { ownLanguage, speakAnswer, stopSpeaking, useSpeaking, useSystemVoices } from '@/lib/voice';
import { useT } from '@/i18n';
import type { SpokenVoice } from '@/types';
import { SettingField, SliderField } from './controls';
import { ModelStats } from './ModelStats';
import { useTerminalSettings } from './useTerminalSettings';

const mb = (bytes: number) => Math.max(1, Math.round(bytes / 1_000_000));

export function SpokenVoiceSettings() {
  const { terminal, patch } = useTerminalSettings();
  const t = useT();
  const own = ownLanguage(terminal ?? {});
  useEffect(() => void watchSpeech(), []);
  return (
    <>
      <NaturalVoices />
      {/* Yours first. */}
      {(own === 'fr' ? (['fr', 'en'] as const) : (['en', 'fr'] as const)).map((language) => (
        <LanguageVoice key={language} language={language} />
      ))}
      <SliderField
        k="voiceOutputRate"
        id="voice-output-rate"
        label={t.settings.terminal.voice.speed}
        value={terminal?.voiceOutputRate ?? 100}
        min={50}
        max={200}
        unit="%"
        onChange={(x) => patch({ voiceOutputRate: x })}
        disabled={!terminal}
      />
    </>
  );
}

/** The models: what each is good for, to download or take away. */
function NaturalVoices() {
  const t = useT();
  const v = t.settings.terminal.spokenVoice;
  const local = t.settings.terminal.localVoice;
  const models = useSpeechStore((s) => s.models);
  const progress = useSpeechStore((s) => s.progress);
  const busy = (m: SpeechModel) => m.installing || progress[m.id] !== undefined;
  const voices = (m: SpeechModel) => {
    const of = (l: string) => m.voices.filter((x) => x.language === l).length;
    return of('fr') ? v.voicesEach(of('fr'), of('en')) : v.voices(m.voices.length, m.tones.length);
  };
  return (
    <SettingRow label={v.models} indent wide hint={v.modelsHint}>
      <div className="flex w-full flex-col gap-1.5">
        {models.map((m) => (
          <div key={m.id} className="rounded-md border border-border px-3 py-2">
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-medium text-foreground">
                  <span>
                    {m.name} <span className="font-normal text-faint">{m.maker}</span>
                  </span>
                  <ModelStats name={m.name} why={v.why[m.id]} recommended={m.recommended} bench={m.bench} kind="voice" license={m.bench?.license} personal={m.personal} />
                  {m.recommended && <span className="rounded-full bg-st-done/15 px-1.5 py-px text-[10px] font-medium text-st-done">{local.recommended}</span>}
                </div>
                <p className="text-xs text-muted-foreground">{[v.about[m.id], voices(m), m.personal && v.personal].filter(Boolean).join(' · ')}</p>
              </div>
              {busy(m) ? (
                <Button variant="ghost" size="xs" onClick={() => void cancelSpeechInstall()} title={t.common.cancel} aria-label={local.cancelDownload}>
                  <X />
                </Button>
              ) : m.installed ? (
                <Button
                  variant="ghost"
                  size="xs"
                  title={local.deleteFiles}
                  aria-label={local.delete(m.name)}
                  onClick={() => void removeSpeech(m.id).catch((e) => toast.error(local.deleteFailed, { description: String(e) }))}
                >
                  <Trash2 />
                </Button>
              ) : (
                <Button
                  variant="outline"
                  size="xs"
                  disabled={!m.downloadBytes || models.some(busy)}
                  title={m.downloadBytes ? undefined : v.notHere}
                  onClick={() => void installSpeech(m.id).catch((e) => toast.error(local.downloadFailed, { description: String(e) }))}
                >
                  <Download />
                  {m.downloadBytes ? v.download(mb(m.downloadBytes)) : v.notHere}
                </Button>
              )}
            </div>
            {busy(m) && (
              <div className="mt-2">
                {progress[m.id] ? <Progress value={progress[m.id] * 100} className="h-1.5" /> : <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
              </div>
            )}
          </div>
        ))}
      </div>
    </SettingRow>
  );
}

/** The voice of one language, how it speaks, and how it sounds. */
function LanguageVoice({ language }: { language: SpokenLanguage }) {
  const { terminal, patch } = useTerminalSettings();
  const t = useT();
  const v = t.settings.terminal.spokenVoice;
  const models = useSpeechStore((s) => s.models);
  const system = useSystemVoices().filter((x) => x.lang.toLowerCase().startsWith(language));
  const key = VOICE_KEY[language];
  const chosen = terminal ? chosenVoice(terminal, language) : undefined;
  const used = naturalVoice(models, chosen, language);
  const byDefault = naturalVoice(models, undefined, language);
  // What is chosen may have gone: the field says what is heard instead.
  const value = !chosen?.voice ? '__default' : used ? speechVoice(used.model.id, used.voice.id) : system.some((x) => x.name === chosen.voice) ? chosen.voice : '__default';
  const set = (change: SpokenVoice) => {
    const next = Object.fromEntries(Object.entries({ ...chosen, ...change }).filter(([, x]) => x !== undefined)) as SpokenVoice;
    patch({ [key]: Object.keys(next).length ? next : undefined });
  };
  const about = (x: SpeechVoice) => [x.woman ? v.woman : v.man, v.voiceNotes[x.id]].filter(Boolean).join(', ');
  const test = `settings-test-${language}`;
  const speaking = useSpeaking(test);
  return (
    <>
      <SettingField k={key} label={v.answersIn[language]} indent hint={!used && models.length ? v.hintSystem : language === ownLanguage(terminal ?? {}) ? v.hint : undefined}>
        <div className="flex items-center gap-2">
          <Select value={value} onValueChange={(x) => set({ voice: x === '__default' ? undefined : x })} disabled={!terminal}>
            <SelectTrigger className={CONTROL_WIDTH} aria-label={v.voiceOf[language]}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="max-h-80">
              <SelectItem value="__default">{byDefault ? v.automatic(byDefault.voice.name) : t.settings.terminal.voice.languageDefault}</SelectItem>
              {models
                .filter((m) => m.installed)
                .map((m) => (
                  <SelectGroup key={m.id}>
                    <SelectLabel>{m.name}</SelectLabel>
                    {m.voices
                      .filter((x) => !x.language || x.language === language)
                      .map((x) => (
                        <SelectItem key={x.id} value={speechVoice(m.id, x.id)}>
                          {x.name} <span className="text-faint">{about(x)}</span>
                        </SelectItem>
                      ))}
                  </SelectGroup>
                ))}
              {system.length > 0 && (
                <SelectGroup>
                  <SelectLabel>{v.system}</SelectLabel>
                  {system.map((x) => (
                    <SelectItem key={x.voiceURI} value={x.name}>
                      {x.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              )}
            </SelectContent>
          </Select>
          <Button
            variant="ghost"
            size="xs"
            className="w-20"
            disabled={!terminal}
            onClick={() => (speaking === 'no' ? speakAnswer(test, v.sample[language], terminal ?? {}, language) : stopSpeaking())}
          >
            {speaking === 'no' ? <Play /> : speaking === 'waiting' ? <Loader2 className="animate-spin" /> : <Square className="fill-current" />}
            {speaking === 'no' ? t.settings.terminal.voice.test : v.stop}
          </Button>
        </div>
      </SettingField>
      {used && used.model.tones.length > 0 && (
        <SettingRow label={v.tone} indent hint={used.tone === NO_TONE ? v.noToneHint : v.toneHint}>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {used.tone !== NO_TONE && (
              <Segmented<NonNullable<SpokenVoice['pace']>>
                size="sm"
                value={used.pace}
                onChange={(x) => set({ pace: x === 'fast' ? undefined : x })}
                options={(['slow', 'normal', 'fast'] as const).map((p) => ({ value: p, label: v.paces[p] }))}
              />
            )}
            <Select value={used.tone} onValueChange={(x) => set({ tone: x === used.model.tones[0] ? undefined : x })}>
              <SelectTrigger className="w-36" aria-label={v.toneOf[language]}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="max-h-80">
                {[...used.model.tones, NO_TONE].map((x) => (
                  <SelectItem key={x} value={x}>
                    {v.tones[x] ?? x}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </SettingRow>
      )}
    </>
  );
}
