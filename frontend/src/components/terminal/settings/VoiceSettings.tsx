/**
 * Dictating and hearing the answers (`lib/voice.ts`): the same settings for
 * the agents (Settings > Agents > Voice) and for the orchestrator's own
 * (Settings > Orchestrator). Each mode says what it uses on this system and
 * what it needs.
 */
import { Segmented } from '@/components/ui/Segmented';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SectionNote } from '@/components/settings/SettingsPrimitives';
import { DEFAULT_VOICE_LANGUAGE, nativeVoiceKind, VOICE_LANGUAGES, stopSpeaking, webDictationAvailable } from '@/lib/voice';
import { cn } from '@/lib/utils';
import { useT, type Messages } from '@/i18n';
import { Group, SettingField, SwitchField } from './controls';
import { useTerminalSettings } from './useTerminalSettings';
import { LocalVoiceSettings } from './LocalVoiceSettings';
import { SpokenVoiceSettings } from './SpokenVoiceSettings';
import { VoiceCleanupSettings, VoiceWords } from './VoiceCleanupSettings';

const IS_MAC = /Mac/i.test(navigator.userAgent);
const IS_WINDOWS = /Windows/i.test(navigator.userAgent);

type InputMode = 'off' | 'web' | 'native' | 'realtime' | 'offline';

function inputHint(t: Messages, mode: InputMode, ear: boolean): string {
  if (ear && mode !== 'off') return t.orchestrator.voice.modeHints[mode];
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

/** The web dictation of the orchestrator runs in its bubble, too small for the system's question: asked here. */
function askForMicrophone() {
  void navigator.mediaDevices
    ?.getUserMedia({ audio: true })
    .then((s) => s.getTracks().forEach((track) => track.stop()))
    .catch(() => {});
}

export function AgentVoiceSettings() {
  const t = useT();
  return (
    <Group group="agentVoice">
      <VoiceSettings />
      <SectionNote>{t.settings.terminal.voice.note}</SectionNote>
    </Group>
  );
}

/**
 * `ear`: the orchestrator's, read and written through `TerminalSettingsContext`.
 * It always listens, in a bubble without a composer, and whether it answers
 * aloud is set with the rest of it.
 */
export function VoiceSettings({ ear = false }: { ear?: boolean }) {
  const { terminal, patch } = useTerminalSettings();
  const t = useT();
  const vo = t.settings.terminal.voice;
  const off = !terminal;
  const nativeOk = nativeVoiceKind() !== 'none';
  const set = terminal?.voiceInput ?? 'off';
  const input: InputMode = ear && (set === 'off' || (set === 'native' && !nativeOk)) ? 'realtime' : set;
  const local = input === 'realtime' || input === 'offline';
  const output = terminal?.voiceOutput ?? 'system';
  const lang = terminal?.voiceLanguage?.trim() || DEFAULT_VOICE_LANGUAGE;

  return (
    <>
      <SettingField k="voiceInput" label={vo.dictation} hint={inputHint(t, input, ear)}>
        <div className={cn(off && 'pointer-events-none opacity-50')}>
          <Segmented<InputMode>
            size="sm"
            value={input}
            onChange={(v) => {
              patch({ voiceInput: v });
              if (ear && v === 'web') askForMicrophone();
            }}
            options={[
              ...(ear ? [] : [{ value: 'off' as const, label: vo.off }]),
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
          local ? vo.languageLocal : ''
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
      {local && <LocalVoiceSettings key={input} mode={input} ear={ear} />}
      {(local || (input !== 'off' && input !== 'native' && terminal?.voiceCleanup === true)) && <VoiceWords />}
      {(ear || (input !== 'off' && input !== 'native')) && <VoiceCleanupSettings offline={!ear && input === 'offline'} />}
      {(ear || (input !== 'off' && input !== 'native')) && (
        <>
          {!ear && (
            <SwitchField
              k="voiceVersions"
              id="voice-versions"
              label={vo.versions}
              hint={vo.versionsHint}
              checked={terminal?.voiceVersions !== false}
              onChange={(v) => patch({ voiceVersions: v ? undefined : false })}
            />
          )}
          <SwitchField
            k="voiceTagDictated"
            id={ear ? 'orchestrator-tag-dictated' : 'voice-tag-dictated'}
            label={vo.tag}
            hint={vo.tagHint}
            checked={terminal?.voiceTagDictated !== false}
            onChange={(v) => patch({ voiceTagDictated: v ? undefined : false })}
          />
          {!ear && terminal?.voiceTagDictated !== false && (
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

      {!ear && (
        <SettingField
          k="voiceOutput"
          label={vo.read}
          hint={vo.readHint}
        >
          <div className={cn(off && 'pointer-events-none opacity-50')}>
            <Segmented<'off' | 'system'>
              size="sm"
              value={output}
              onChange={(v) => {
                if (v === 'off') stopSpeaking();
                patch({ voiceOutput: v });
              }}
              options={[
                { value: 'off', label: vo.off },
                { value: 'system', label: vo.on },
              ]}
            />
          </div>
        </SettingField>
      )}
      {(ear || output === 'system') && (
        <>
          <SpokenVoiceSettings />
          {!ear && (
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
          )}
        </>
      )}
    </>
  );
}
