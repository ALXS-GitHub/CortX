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
import { Group, SettingField, SliderField, SwitchField } from './controls';
import { useTerminalSettings } from './useTerminalSettings';
import { LocalVoiceSettings } from './LocalVoiceSettings';
import { VoiceCleanupSettings } from './VoiceCleanupSettings';

const IS_MAC = /Mac/i.test(navigator.userAgent);
const IS_WINDOWS = /Windows/i.test(navigator.userAgent);

type InputMode = 'off' | 'web' | 'native' | 'realtime' | 'offline';

function inputHint(mode: InputMode): string {
  if (mode === 'off') return 'No microphone in the composer.';
  if (mode === 'realtime')
    return 'A realtime model on this machine (Nemotron, Voxtral Realtime): free, offline, no limit. What it writes as you speak is the text; it writes out the end when you turn the microphone off.';
  if (mode === 'offline')
    return 'An offline model on this machine (Parakeet, Whisper, Voxtral Mini): free, offline, no limit, the best text. It writes out what you said once you stop (or at each long pause); a preview shows it meanwhile, then the model’s text takes its place.';
  if (mode === 'web') {
    if (!webDictationAvailable()) return 'This window has no web speech recognition (Linux, or an older system): use Built-in, or Off.';
    return IS_MAC
      ? "The window's speech recognition, which is Apple's: macOS asks for the microphone and speech recognition the first time."
      : IS_WINDOWS
        ? "The window's speech recognition, Microsoft's online service: it often fails inside an app (a 'network' error) — Built-in is the surer one here."
        : "The window's speech recognition.";
  }
  const kind = nativeVoiceKind();
  if (kind === 'system-dictation')
    return "macOS dictation: its own panel, typing into the composer. Turn it on in System Settings › Keyboard › Dictation; it ends on Done, Escape or a pause.";
  if (kind === 'voice-typing')
    return "Windows voice typing (Win+H): its panel types into the composer, in the language Windows uses for it. It needs Settings › Privacy & security › Speech › Online speech recognition.";
  return 'No built-in dictation on this system.';
}

export function AgentVoiceSettings() {
  const { terminal, patch } = useTerminalSettings();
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
      <SettingField k="voiceInput" label="Dictation" hint={inputHint(input)}>
        <div className={cn(off && 'pointer-events-none opacity-50')}>
          <Segmented<InputMode>
            size="sm"
            value={input}
            onChange={(v) => patch({ voiceInput: v })}
            options={[
              { value: 'off', label: 'Off' },
              { value: 'web', label: 'Web', title: 'The window\'s speech recognition' },
              ...(nativeOk
                ? [{ value: 'native' as const, label: 'Built-in', title: IS_MAC ? 'macOS dictation' : 'Windows voice typing (Win+H)' }]
                : []),
              { value: 'realtime', label: 'Local realtime', title: 'A realtime model on this machine: its text as you speak' },
              { value: 'offline', label: 'Local offline', title: 'An offline model on this machine: the best text, once you stop' },
            ]}
          />
        </div>
      </SettingField>
      <SettingField
        k="voiceLanguage"
        label="Language"
        hint={`The web dictation listens for one language at a time: this one. It is also the reading voice's language.${
          input === 'native' ? ' The built-in dictation uses the system\'s own language setting.' : ''
        }${input === 'realtime' || input === 'offline' ? ' Whisper, Voxtral Mini and the Nemotrons are set to it; Parakeet and Voxtral Realtime find the language by themselves.' : ''}`}
      >
        <Select
          value={VOICE_LANGUAGES.some((l) => l.tag === lang) ? lang : DEFAULT_VOICE_LANGUAGE}
          onValueChange={(v) => patch({ voiceLanguage: v })}
          disabled={off}
        >
          <SelectTrigger className="w-40" aria-label="Voice language">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {VOICE_LANGUAGES.map((l) => (
              <SelectItem key={l.tag} value={l.tag}>
                {l.label}
                {l.tag === DEFAULT_VOICE_LANGUAGE ? ' (default)' : ''}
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
            label="Versions of a dictation"
            hint="Hover text you dictated in the composer: it is tinted, and a button after it lists its versions — the live preview, the model's text, Claude's — to put one in its place. Off: neither, for when you trust the dictation."
            checked={terminal?.voiceVersions !== false}
            onChange={(v) => patch({ voiceVersions: v ? undefined : false })}
          />
          <SwitchField
            k="voiceTagDictated"
            id="voice-tag-dictated"
            label="Tag dictated text"
            hint="Each passage you dictated goes to the agent between <dictated> tags, and nothing else: no instructions are added to your messages (what the tags mean is in CortX's guide). The agent can tell which words came from your voice, and may have been misheard."
            checked={terminal?.voiceTagDictated !== false}
            onChange={(v) => patch({ voiceTagDictated: v ? undefined : false })}
          />
          {terminal?.voiceTagDictated !== false && (
            <SettingField
              k="voiceTagDisplay"
              label="Dictated text shows"
              indent
              hint="How your messages show the dictated passages in the conversation; the agent gets the tags whatever you choose."
            >
              <Segmented<'highlight' | 'mic' | 'plain' | 'raw'>
                size="sm"
                value={terminal?.voiceTagDisplay ?? 'highlight'}
                onChange={(v) => patch({ voiceTagDisplay: v === 'highlight' ? undefined : v })}
                options={[
                  { value: 'highlight', label: 'Tinted', title: 'Tinted, as in the composer' },
                  { value: 'mic', label: 'Microphone', title: 'After a small microphone' },
                  { value: 'plain', label: 'Plain', title: 'As any text' },
                  { value: 'raw', label: 'Tags', title: 'With the tags, as sent' },
                ]}
              />
            </SettingField>
          )}
        </>
      )}

      <SettingField
        k="voiceOutput"
        label="Read answers aloud"
        hint={
          speechAvailable()
            ? "The system's voices (free, offline): a Read button under each answer. Download better voices in the system's settings (macOS: Spoken Content › System voice › Manage voices; Windows: Time & language › Speech)."
            : 'This window cannot speak (no speech synthesis).'
        }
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
              { value: 'off', label: 'Off' },
              { value: 'system', label: 'System voices' },
            ]}
          />
        </div>
      </SettingField>
      {output === 'system' && (
        <>
          <SettingField k="voiceOutputVoice" label="Voice" indent hint={`${voices.length} voices on this system; those for “${base}” first.`}>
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
                  <SelectItem value="__default">The language's default</SelectItem>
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
                Test
              </Button>
            </div>
          </SettingField>
          <SliderField
            k="voiceOutputRate"
            id="voice-output-rate"
            label="Speed"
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
            label="Read each answer as it ends"
            hint="Its prose only: code blocks and tables are named, not read."
            checked={terminal?.voiceOutputAuto === true}
            onChange={(v) => patch({ voiceOutputAuto: v })}
            disabled={off}
            indent
          />
        </>
      )}
      <SectionNote>
        Experimental: what works depends on the system and its settings. Nothing is sent anywhere by CortX itself — the
        web dictation (and the Local offline mode's web preview) and Windows voice typing use their system's online
        service; macOS dictation and the voices are Apple's and Microsoft's own. The Local modes stay on this machine:
        only their models are downloaded (Hugging Face, NuGet). Tidy up with Claude sends the dictated text to Claude.
      </SectionNote>
    </Group>
  );
}
