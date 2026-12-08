/**
 * Settings > Agents > Voice (experimental): dictating to an agent and hearing
 * its answers (`lib/voice.ts`). Off by default; each mode says what it uses
 * on this system and what it needs.
 */
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/Segmented';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { CONTROL_WIDTH, SectionNote } from '@/components/settings/SettingsPrimitives';
import { DEFAULT_VOICE_LANGUAGE, nativeVoiceKind, speakAnswer, VOICE_LANGUAGES, speechAvailable, stopSpeaking, useSystemVoices, webDictationAvailable } from '@/lib/voice';
import { cn } from '@/lib/utils';
import { useT, type Messages } from '@/i18n';
import { Group, SettingField, SliderField, SwitchField } from './controls';
import { useTerminalSettings } from './useTerminalSettings';
import { LocalVoiceSettings } from './LocalVoiceSettings';
import { VoiceCleanupSettings } from './VoiceCleanupSettings';

const IS_MAC = /Mac/i.test(navigator.userAgent);
const IS_WINDOWS = /Windows/i.test(navigator.userAgent);

type InputMode = 'off' | 'web' | 'native' | 'realtime' | 'offline';

function inputHint(t: Messages, mode: InputMode): string {
  const h = t.settings.terminal.voice.inputHints;
  if (mode === 'off') return h.off;
  if (mode === 'realtime') return h.realtime;
  if (mode === 'offline') return h.offline;
  if (mode === 'web') {
    if (!webDictationAvailable()) return h.webUnavailable;
    return IS_MAC ? h.webMac : IS_WINDOWS ? h.webWindows : h.web;
  }
  const kind = nativeVoiceKind();
  if (kind === 'system-dictation') return h.systemDictation;
  if (kind === 'voice-typing') return h.voiceTyping;
  return h.none;
}

export function AgentVoiceSettings() {
  const { terminal, patch } = useTerminalSettings();
  const t = useT();
  const vo = t.settings.terminal.voice;
  const off = !terminal;
  const input = terminal?.voiceInput ?? 'off';
  const output = terminal?.voiceOutput ?? 'off';
  const voices = useSystemVoices();
  const lang = terminal?.voiceLanguage?.trim() || DEFAULT_VOICE_LANGUAGE;
  const base = lang.split('-')[0].toLowerCase();
  // The voices of the dictation language first, then the rest.
  const sorted = [...voices].sort((a, b) => {
    const am = a.lang.toLowerCase().startsWith(base) ? 0 : 1;
    const bm = b.lang.toLowerCase().startsWith(base) ? 0 : 1;
    return am - bm || a.name.localeCompare(b.name);
  });
  const nativeOk = nativeVoiceKind() !== 'none';

  return (
    <Group group="agentVoice">
      <SettingField k="voiceInput" label={vo.dictation} hint={inputHint(t, input)}>
        <div className={cn(off && 'pointer-events-none opacity-50')}>
          <Segmented<InputMode>
            size="sm"
            value={input}
            onChange={(v) => patch({ voiceInput: v })}
            options={[
              { value: 'off', label: vo.off },
              { value: 'web', label: vo.web, title: vo.webTitle },
              ...(nativeOk
                ? [{ value: 'native' as const, label: vo.builtIn, title: IS_MAC ? vo.builtInMac : vo.builtInWindows }]
                : []),
              { value: 'realtime', label: vo.realtime, title: vo.realtimeTitle },
              { value: 'offline', label: vo.offline, title: vo.offlineTitle },
            ]}
          />
        </div>
      </SettingField>
      <SettingField
        k="voiceLanguage"
        label={vo.language}
        hint={`${vo.languageHint}${input === 'native' ? vo.languageNative : ''}${
          input === 'realtime' || input === 'offline' ? vo.languageLocal : ''
        }`}
      >
        <Select
          value={VOICE_LANGUAGES.some((l) => l.tag === lang) ? lang : DEFAULT_VOICE_LANGUAGE}
          onValueChange={(v) => patch({ voiceLanguage: v })}
          disabled={off}
        >
          <SelectTrigger className="w-40" aria-label={vo.languageLabel}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {VOICE_LANGUAGES.map((l) => (
              <SelectItem key={l.tag} value={l.tag}>
                {l.label}
                {l.tag === DEFAULT_VOICE_LANGUAGE ? vo.default : ''}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingField>
      {(input === 'realtime' || input === 'offline') && <LocalVoiceSettings key={input} mode={input} />}
      {input !== 'off' && input !== 'native' && <VoiceCleanupSettings offline={input === 'offline'} />}
      {input !== 'off' && input !== 'native' && (
        <>
          <SwitchField
            k="voiceVersions"
            id="voice-versions"
            label={vo.versions}
            hint={vo.versionsHint}
            checked={terminal?.voiceVersions !== false}
            onChange={(v) => patch({ voiceVersions: v ? undefined : false })}
          />
          <SwitchField
            k="voiceTagDictated"
            id="voice-tag-dictated"
            label={vo.tag}
            hint={vo.tagHint}
            checked={terminal?.voiceTagDictated !== false}
            onChange={(v) => patch({ voiceTagDictated: v ? undefined : false })}
          />
          {terminal?.voiceTagDictated !== false && (
            <SettingField
              k="voiceTagDisplay"
              label={vo.tagDisplay}
              indent
              hint={vo.tagDisplayHint}
            >
              <Segmented<'highlight' | 'mic' | 'plain' | 'raw'>
                size="sm"
                value={terminal?.voiceTagDisplay ?? 'highlight'}
                onChange={(v) => patch({ voiceTagDisplay: v === 'highlight' ? undefined : v })}
                options={[
                  { value: 'highlight', label: vo.tinted, title: vo.tintedTitle },
                  { value: 'mic', label: vo.microphone, title: vo.microphoneTitle },
                  { value: 'plain', label: vo.plain, title: vo.plainTitle },
                  { value: 'raw', label: vo.tags, title: vo.tagsTitle },
                ]}
              />
            </SettingField>
          )}
        </>
      )}

      <SettingField
        k="voiceOutput"
        label={vo.read}
        hint={speechAvailable() ? vo.readHint : vo.readUnavailable}
      >
        <div className={cn((off || !speechAvailable()) && 'pointer-events-none opacity-50')}>
          <Segmented<'off' | 'system'>
            size="sm"
            value={output}
            onChange={(v) => {
              if (v === 'off') stopSpeaking();
              patch({ voiceOutput: v });
            }}
            options={[
              { value: 'off', label: vo.off },
              { value: 'system', label: vo.systemVoices },
            ]}
          />
        </div>
      </SettingField>
      {output === 'system' && (
        <>
          <SettingField k="voiceOutputVoice" label={vo.voice} indent hint={vo.voiceHint(voices.length, base)}>
            <div className="flex items-center gap-2">
              <Select
                value={terminal?.voiceOutputVoice ?? '__default'}
                onValueChange={(v) => patch({ voiceOutputVoice: v === '__default' ? undefined : v })}
                disabled={off}
              >
                <SelectTrigger className={CONTROL_WIDTH}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-80">
                  <SelectItem value="__default">{vo.languageDefault}</SelectItem>
                  {sorted.map((v) => (
                    <SelectItem key={v.voiceURI} value={v.name}>
                      {v.name} <span className="text-faint">({v.lang})</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                variant="ghost"
                size="xs"
                onClick={() =>
                  speakAnswer('settings-test', base === 'fr' ? 'Bonjour, voici comment je lis les réponses.' : 'Hello, this is how I read the answers.', {
                    voice: terminal?.voiceOutputVoice,
                    rate: terminal?.voiceOutputRate,
                    lang,
                  })
                }
              >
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
            onChange={(v) => patch({ voiceOutputRate: v })}
            disabled={off}
          />
          <SwitchField
            k="voiceOutputAuto"
            id="voice-output-auto"
            label={vo.auto}
            hint={vo.autoHint}
            checked={terminal?.voiceOutputAuto === true}
            onChange={(v) => patch({ voiceOutputAuto: v })}
            disabled={off}
            indent
          />
        </>
      )}
      <SectionNote>{vo.note}</SectionNote>
    </Group>
  );
}
