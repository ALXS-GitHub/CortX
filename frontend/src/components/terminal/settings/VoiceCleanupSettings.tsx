/**
 * Settings > Agents > Voice: **Tidy up with Claude** (`src-tauri/src/voice_cleanup.rs`).
 * Once a dictation is over (any mode but Built-in), Claude — Haiku by default,
 * through your Claude Code — puts its punctuation, misheard words,
 * hesitations and self-corrections right, with instructions you can change
 * and the context you choose (project, branch, file names, your words).
 */
import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { SettingField, SwitchField } from './controls';
import { useTerminalSettings } from './useTerminalSettings';

/** What the tidying model can be told, in the order shown. */
const CONTEXT_SOURCES = [
  { id: 'project', label: 'Project name', hint: 'The CortX project, or the folder' },
  { id: 'branch', label: 'Git branch' },
  { id: 'files', label: 'File names', hint: 'The files you changed, then those of the last commits (names only, up to 60)' },
  { id: 'words', label: 'Your words', hint: 'The list below, and the corrected words of “Words to correct”' },
] as const;
const ALL_SOURCES = CONTEXT_SOURCES.map((s) => s.id);

const MODELS = [
  { value: 'haiku', label: 'Haiku (fast, default)' },
  { value: 'sonnet', label: 'Sonnet' },
];

export function VoiceCleanupSettings({ offline }: { offline: boolean }) {
  const { terminal, patch } = useTerminalSettings();
  const on = terminal?.voiceCleanup === true;
  const [defaults, setDefaults] = useState<{ instructions: string; model: string } | null>(null);
  useEffect(() => {
    void invoke<{ instructions: string; model: string }>('voice_cleanup_defaults').then(setDefaults).catch(() => {});
  }, []);
  const sources: string[] = terminal?.voiceContext ?? ALL_SOURCES;
  const setSource = (id: string, checked: boolean) => {
    const next = ALL_SOURCES.filter((s) => (s === id ? checked : sources.includes(s)));
    patch({ voiceContext: next.length === ALL_SOURCES.length ? undefined : next });
  };
  // Typed as text (one per line or comma), kept as a list.
  const [words, setWords] = useState(() => (terminal?.voiceVocabulary ?? []).join('\n'));
  const saveWords = (text: string) => {
    const list = text
      .split(/[\n,]/)
      .map((w) => w.trim())
      .filter(Boolean);
    patch({ voiceVocabulary: list.length ? list : undefined });
  };
  const instructions = terminal?.voiceCleanupInstructions ?? defaults?.instructions ?? '';

  return (
    <>
      <SwitchField
        k="voiceCleanup"
        id="voice-cleanup"
        label="Tidy up with Claude"
        hint="When a dictation is over, Claude puts it right — punctuation, misheard words, hesitations (euh, hum), what you took back — without rewriting it; a second or two, the text dimmed meanwhile. It goes through your Claude Code (no tools, not saved as a session): the text was going to Claude anyway, it is a prompt."
        checked={on}
        onChange={(v) => patch({ voiceCleanup: v ? true : undefined })}
      />
      {on && (
        <>
          <SettingField k="voiceCleanupModel" label="Model" indent hint="Haiku is quick and enough for this; Sonnet takes longer.">
            <Select value={terminal?.voiceCleanupModel ?? 'haiku'} onValueChange={(v) => patch({ voiceCleanupModel: v === 'haiku' ? undefined : v })}>
              <SelectTrigger className="w-48" aria-label="Tidying model">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MODELS.map((m) => (
                  <SelectItem key={m.value} value={m.value}>
                    {m.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </SettingField>
          <SettingField
            k="voiceCleanupInstructions"
            label="Instructions"
            indent
            wide
            hint="What Claude is asked to do with each dictation. Change them as you like; the reset arrow brings CortX's back."
          >
            <Textarea
              key={terminal?.voiceCleanupInstructions === undefined ? 'default' : 'yours'}
              defaultValue={instructions}
              rows={10}
              className="max-h-96 font-mono text-xs leading-5"
              aria-label="Tidying instructions"
              onBlur={(e) => {
                const v = e.currentTarget.value;
                patch({ voiceCleanupInstructions: !v.trim() || v === defaults?.instructions ? undefined : v });
              }}
            />
          </SettingField>
          {offline && (
            <SwitchField
              k="voiceCleanupPreview"
              id="voice-cleanup-preview"
              label="Give Claude the preview"
              hint="The words the preview heard that the offline model wrote differently go along, marked as a rougher, faster recognizer's — not the text: Claude uses one only where the model seems to have misheard a name or a term. Off, Claude gets the model's text alone."
              checked={terminal?.voiceCleanupPreview !== false}
              onChange={(v) => patch({ voiceCleanupPreview: v ? undefined : false })}
              indent
            />
          )}
          <SettingField
            k="voiceContext"
            label="Context given"
            indent
            wide
            hint="What Claude is told about where the dictation goes, to spell names right. Only this goes along with the text — nothing is sent to the speech model."
          >
            <div className="flex flex-col gap-1.5">
              {CONTEXT_SOURCES.map((s) => (
                <label key={s.id} className="flex cursor-pointer items-start gap-2 text-sm">
                  <Checkbox className="mt-0.5" checked={sources.includes(s.id)} onCheckedChange={(c) => setSource(s.id, c === true)} />
                  <span>
                    {s.label}
                    {'hint' in s && s.hint && <span className="ml-1.5 text-xs text-muted-foreground">{s.hint}</span>}
                  </span>
                </label>
              ))}
            </div>
          </SettingField>
          <SettingField k="voiceVocabulary" label="Your words" indent wide hint="Names, tools, jargon you say (Zorg, CortX, Tauri…): one per line or separated by commas.">
            <div className="flex w-full flex-col gap-1.5">
              <Textarea
                value={words}
                rows={3}
                placeholder={'Zorg\nCortX'}
                aria-label="Your words"
                onChange={(e) => setWords(e.currentTarget.value)}
                onBlur={(e) => saveWords(e.currentTarget.value)}
              />
              {words.trim() !== (terminal?.voiceVocabulary ?? []).join('\n').trim() && (
                <Button size="sm" variant="outline" className="self-start" onClick={() => saveWords(words)}>
                  Save
                </Button>
              )}
            </div>
          </SettingField>
        </>
      )}
    </>
  );
}
