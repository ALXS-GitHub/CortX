/**
 * The voice that reads aloud (Settings > Agents > Voice, and the
 * orchestrator's own): a natural one, made on this machine by a small model
 * you download (`lib/speech.ts`), or one of the system's.
 */
import { useEffect } from 'react';
import { Download, Loader2, Play, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { CONTROL_WIDTH } from '@/components/settings/SettingsPrimitives';
import { cancelSpeechInstall, installSpeech, naturalVoice, removeSpeech, speechVoice, useSpeechStore, watchSpeech, type SpeechModel } from '@/lib/speech';
import { DEFAULT_VOICE_LANGUAGE, speakAnswer, useSystemVoices } from '@/lib/voice';
import { msg, useT } from '@/i18n';
import { SettingField, SliderField } from './controls';
import { useTerminalSettings } from './useTerminalSettings';

const mb = (bytes: number) => Math.max(1, Math.round(bytes / 1_000_000));

/** F1, M2: a woman's, a man's; else its name. */
function voiceLabel(voice: string): string {
  const v = msg().settings.terminal.spokenVoice;
  const n = Number(voice.slice(1));
  if (/^[FM]\d$/.test(voice)) return voice[0] === 'F' ? v.woman(n) : v.man(n);
  return voice[0].toUpperCase() + voice.slice(1);
}

export function SpokenVoiceSettings() {
  const { terminal, patch } = useTerminalSettings();
  const t = useT();
  const vo = t.settings.terminal.voice;
  const v = t.settings.terminal.spokenVoice;
  const models = useSpeechStore((s) => s.models);
  const progress = useSpeechStore((s) => s.progress);
  const system = useSystemVoices();
  const lang = terminal?.voiceLanguage?.trim() || DEFAULT_VOICE_LANGUAGE;
  const base = lang.split('-')[0].toLowerCase();
  useEffect(() => void watchSpeech(), []);

  // The voices of the dictation language first, then the rest.
  const sorted = [...system].sort((a, b) => {
    const far = (x: SpeechSynthesisVoice) => (x.lang.toLowerCase().startsWith(base) ? 0 : 1);
    return far(a) - far(b) || a.name.localeCompare(b.name);
  });
  const chosen = terminal?.voiceOutputVoice;
  const used = naturalVoice(models, chosen, lang);
  // What is chosen may have gone: the field says what is heard instead.
  const value = used && chosen?.startsWith('cortx:') ? speechVoice(used.model, used.voice) : chosen && !chosen.startsWith('cortx:') ? chosen : '__default';
  const byDefault = naturalVoice(models, undefined, lang);
  const say = (voice: string | undefined) =>
    speakAnswer('settings-test', base === 'fr' ? 'Bonjour ! Voici comment je lis les réponses. C’est envoyé, je te dis quand c’est fini.' : 'Hello! This is how I read the answers. It is sent, I will tell you when it is done.', {
      voice,
      rate: terminal?.voiceOutputRate,
      lang,
    });
  const install = (m: SpeechModel) => void installSpeech(m.id).catch((e) => toast.error(t.settings.terminal.localVoice.downloadFailed, { description: String(e) }));

  return (
    <>
      <SettingField k="voiceOutputVoice" label={v.models} indent wide hint={v.modelsHint}>
        <div className="flex w-full flex-col gap-1.5">
          {models.map((m) => {
            const done = progress[m.id];
            const busy = m.installing || done !== undefined;
            return (
              <div key={m.id} className="rounded-md border border-border px-3 py-2">
                <div className="flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-foreground">{m.name}</div>
                    <p className="text-xs text-muted-foreground">
                      {[m.maker, v.about[m.id], v.voices(m.voices.length)].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  {busy ? (
                    <Button variant="ghost" size="xs" onClick={() => void cancelSpeechInstall()} title={t.common.cancel} aria-label={t.settings.terminal.localVoice.cancelDownload}>
                      <X />
                    </Button>
                  ) : m.installed ? (
                    <>
                      <Button variant="ghost" size="xs" onClick={() => say(speechVoice(m.id, used?.model === m.id ? used.voice : m.voices[0]))}>
                        <Play />
                        {vo.test}
                      </Button>
                      <Button
                        variant="ghost"
                        size="xs"
                        title={t.settings.terminal.localVoice.deleteFiles}
                        aria-label={t.settings.terminal.localVoice.delete(m.name)}
                        onClick={() => void removeSpeech(m.id).catch((e) => toast.error(t.settings.terminal.localVoice.deleteFailed, { description: String(e) }))}
                      >
                        <Trash2 />
                      </Button>
                    </>
                  ) : (
                    <Button variant="outline" size="xs" disabled={!m.downloadBytes || models.some((x) => x.installing || progress[x.id] !== undefined)} onClick={() => install(m)}>
                      <Download />
                      {v.download(mb(m.downloadBytes))}
                    </Button>
                  )}
                </div>
                {busy && <div className="mt-2">{done ? <Progress value={done * 100} className="h-1.5" /> : <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}</div>}
              </div>
            );
          })}
        </div>
      </SettingField>
      <SettingField k="voiceOutputVoice" label={vo.voice} indent hint={byDefault ? v.hint : v.hintSystem}>
        <div className="flex items-center gap-2">
          <Select value={value} onValueChange={(x) => patch({ voiceOutputVoice: x === '__default' ? undefined : x })} disabled={!terminal}>
            <SelectTrigger className={CONTROL_WIDTH} aria-label={vo.voice}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="max-h-80">
              <SelectItem value="__default">{byDefault ? v.automatic(voiceLabel(byDefault.voice)) : vo.languageDefault}</SelectItem>
              {models
                .filter((m) => m.installed)
                .map((m) => (
                  <SelectGroup key={m.id}>
                    <SelectLabel>{m.name}</SelectLabel>
                    {m.voices.map((x) => (
                      <SelectItem key={x} value={speechVoice(m.id, x)}>
                        {voiceLabel(x)}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                ))}
              {sorted.length > 0 && (
                <SelectGroup>
                  <SelectLabel>{v.system}</SelectLabel>
                  {sorted.map((x) => (
                    <SelectItem key={x.voiceURI} value={x.name}>
                      {x.name} <span className="text-faint">({x.lang})</span>
                    </SelectItem>
                  ))}
                </SelectGroup>
              )}
            </SelectContent>
          </Select>
          <Button variant="ghost" size="xs" onClick={() => say(chosen)}>
            {vo.test}
          </Button>
        </div>
      </SettingField>
      <SliderField
        k="voiceOutputRate"
        id="voice-output-rate"
        label={vo.speed}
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
