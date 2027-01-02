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
import { useT } from '@/i18n';

/** What the tidying model can be told, in the order shown (their texts: `terminal.cleanup.sources`). */
const CONTEXT_SOURCES = ['project', 'branch', 'files', 'words'] as const;
const ALL_SOURCES: string[] = [...CONTEXT_SOURCES];

const MODELS = ['haiku', 'sonnet'] as const;

export function VoiceCleanupSettings({ offline }: { offline: boolean }) {
  const { terminal, patch } = useTerminalSettings();
  const t = useT();
  const c = t.settings.terminal.cleanup;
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
  const instructions = terminal?.voiceCleanupInstructions ?? defaults?.instructions ?? '';

  return (
    <>
      <SwitchField
        k="voiceCleanup"
        id="voice-cleanup"
        label={c.label}
        hint={c.hint}
        checked={on}
        onChange={(v) => patch({ voiceCleanup: v ? true : undefined })}
      />
      {on && (
        <>
          <SettingField k="voiceCleanupModel" label={c.model} indent hint={c.modelHint}>
            <Select value={terminal?.voiceCleanupModel ?? 'haiku'} onValueChange={(v) => patch({ voiceCleanupModel: v === 'haiku' ? undefined : v })}>
              <SelectTrigger className="w-48" aria-label={c.modelLabel}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MODELS.map((m) => (
                  <SelectItem key={m} value={m}>
                    {c[m]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </SettingField>
          <SettingField
            k="voiceCleanupInstructions"
            label={c.instructions}
            indent
            wide
            hint={c.instructionsHint}
          >
            <Textarea
              key={terminal?.voiceCleanupInstructions === undefined ? 'default' : 'yours'}
              defaultValue={instructions}
              rows={10}
              className="max-h-96 font-mono text-xs leading-5"
              aria-label={c.instructionsLabel}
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
              label={c.preview}
              hint={c.previewHint}
              checked={terminal?.voiceCleanupPreview !== false}
              onChange={(v) => patch({ voiceCleanupPreview: v ? undefined : false })}
              indent
            />
          )}
          <SettingField
            k="voiceContext"
            label={c.context}
            indent
            wide
            hint={c.contextHint}
          >
            <div className="flex flex-col gap-1.5">
              {CONTEXT_SOURCES.map((id) => (
                <label key={id} className="flex cursor-pointer items-start gap-2 text-sm">
                  <Checkbox className="mt-0.5" checked={sources.includes(id)} onCheckedChange={(v) => setSource(id, v === true)} />
                  <span>
                    {c.sources[id].label}
                    {c.sources[id].hint && <span className="ml-1.5 text-xs text-muted-foreground">{c.sources[id].hint}</span>}
                  </span>
                </label>
              ))}
            </div>
          </SettingField>
        </>
      )}
    </>
  );
}

/** The names and terms you say: for the models that take a list, and for Claude. */
export function VoiceWords() {
  const { terminal, patch } = useTerminalSettings();
  const t = useT();
  const c = t.settings.terminal.cleanup;
  // Typed as text (one per line or comma), kept as a list.
  const [words, setWords] = useState(() => (terminal?.voiceVocabulary ?? []).join('\n'));
  const saveWords = (text: string) => {
    const list = text
      .split(/[\n,]/)
      .map((w) => w.trim())
      .filter(Boolean);
    patch({ voiceVocabulary: list.length ? list : undefined });
  };
  return (
    <SettingField k="voiceVocabulary" label={c.words} wide hint={c.wordsHint}>
      <div className="flex w-full flex-col gap-1.5">
        <Textarea
          value={words}
          rows={3}
          placeholder={'Zorg\nCortX'}
          aria-label={c.words}
          onChange={(e) => setWords(e.currentTarget.value)}
          onBlur={(e) => saveWords(e.currentTarget.value)}
        />
        {words.trim() !== (terminal?.voiceVocabulary ?? []).join('\n').trim() && (
          <Button size="sm" variant="outline" className="self-start" onClick={() => saveWords(words)}>
            {t.common.save}
          </Button>
        )}
      </div>
    </SettingField>
  );
}
