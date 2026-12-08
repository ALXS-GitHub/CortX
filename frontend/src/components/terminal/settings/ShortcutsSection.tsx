/**
 * Terminal › Shortcuts: the Terminal window's keyboard shortcuts (Warp-like
 * defaults, grouped by category). Copy on select and Shift+Enter, which used
 * to sit on a card of their own above this one, moved to Keyboard & mouse
 * (ticket #64): they are about what keys do inside a terminal, not about the
 * window's shortcuts.
 */
import { useEffect, useMemo, useState } from 'react';
import { RotateCcw, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Section, SectionSubheading } from '@/components/settings/SettingsPrimitives';
import {
  IS_MAC,
  KEYBINDING_ACTIONS,
  KEYBINDING_CATEGORIES,
  comboFromEvent,
  conflicts,
  effectiveCombos,
  formatCombo,
  isOverridden,
  keybindingAction,
  keybindingCategoryLabel,
  type KeybindingActionId,
  type KeybindingOverrides,
} from '@/lib/keybindings';
import { cn } from '@/lib/utils';
import { useT } from '@/i18n';
import { terminalGroup } from './terminalPages';

interface ShortcutsSectionProps {
  /** The user's overrides (`settings.terminal.keybindings`); undefined = all defaults. */
  value: KeybindingOverrides | undefined;
  /** Reports the next overrides record. */
  onChange: (next: KeybindingOverrides) => void;
}

/**
 * One row: the action, its combo(s) as `kbd` chips, "Change" (then press the
 * new keys — Esc cancels, Backspace unbinds) and a per-row reset once it
 * differs from the default. A warning shows when another action answers to
 * the same combo.
 */
function ShortcutRow({
  id,
  overrides,
  recording,
  conflictsWith,
  onRecord,
  onReset,
}: {
  id: KeybindingActionId;
  overrides: KeybindingOverrides;
  recording: boolean;
  conflictsWith: string[];
  onRecord: () => void;
  onReset: () => void;
}) {
  const t = useT();
  const k = t.settings.terminal.shortcuts;
  const action = keybindingAction(id);
  const combos = effectiveCombos(id, overrides);
  const overridden = isOverridden(id, overrides);
  return (
    <div className={cn('flex flex-col gap-1 px-4 py-2', recording && 'bg-surface-muted')}>
      <div className="flex items-center gap-3">
        <span className="inline-flex min-w-0 flex-1 items-center gap-1.5 truncate text-sm">
          {action.label}
          {overridden && (
            <>
              <span aria-hidden title={k.changed} className="inline-block size-1.5 shrink-0 rounded-full bg-primary" />
              <span className="sr-only">{t.settings.terminal.controls.changedSr}</span>
            </>
          )}
        </span>
        <div className="flex min-w-0 shrink items-center gap-1">
          {recording ? (
            <span className="animate-pulse text-xs text-accent-text">{k.recording}</span>
          ) : combos.length === 0 ? (
            <span className="text-xs text-faint">{t.common.none}</span>
          ) : (
            combos.map((c) => (
              <kbd key={c} className="kbd">
                {formatCombo(c)}
              </kbd>
            ))
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={onReset}
            title={k.backToDefault}
            aria-label={k.resetOne(action.label)}
            className={cn('text-faint hover:text-foreground', !overridden && 'pointer-events-none invisible')}
          >
            <RotateCcw />
          </Button>
          <Button variant="outline" size="xs" onClick={onRecord} disabled={recording} className="min-w-16">
            {recording ? k.listening : k.change}
          </Button>
        </div>
      </div>
      {conflictsWith.length > 0 && (
        <p className="flex items-center gap-1.5 text-xs text-st-progress">
          <TriangleAlert className="size-3.5 shrink-0" />
          {k.conflict(conflictsWith.join(', '))}
        </p>
      )}
    </div>
  );
}

export function ShortcutsSection({ value, onChange }: ShortcutsSectionProps) {
  const t = useT();
  const k = t.settings.terminal.shortcuts;
  const overrides = useMemo(() => value ?? {}, [value]);
  const [recording, setRecording] = useState<KeybindingActionId | null>(null);

  // Which other actions share each action's combos, for the inline warning.
  const conflictLabels = useMemo(() => {
    const out = new Map<KeybindingActionId, string[]>();
    for (const c of conflicts(overrides)) {
      for (const id of c.actionIds) {
        const others = c.actionIds.filter((o) => o !== id).map((o) => `${keybindingAction(o).label} (${formatCombo(c.combo)})`);
        out.set(id, [...(out.get(id) ?? []), ...others]);
      }
    }
    return out;
  }, [overrides]);

  const overriddenCount = useMemo(() => KEYBINDING_ACTIONS.filter((a) => isOverridden(a.id, overrides)).length, [overrides]);

  // Capture the next chord while a row is listening. Registered in the
  // capture phase so the page's own shortcuts do not react to it.
  useEffect(() => {
    if (!recording) return;
    const id = recording;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === 'Escape') {
        setRecording(null);
        return;
      }
      if (e.key === 'Backspace' && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
        onChange({ ...overrides, [id]: '' });
        setRecording(null);
        return;
      }
      const combo = comboFromEvent(e);
      if (!combo) return; // a bare modifier: keep listening
      const defaults = keybindingAction(id).defaults;
      const next = { ...overrides };
      if (defaults.length === 1 && defaults[0] === combo) delete next[id];
      else next[id] = combo;
      onChange(next);
      setRecording(null);
    };
    const onBlur = () => setRecording(null);
    window.addEventListener('keydown', onKey, { capture: true });
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKey, { capture: true });
      window.removeEventListener('blur', onBlur);
    };
  }, [recording, overrides, onChange]);

  const reset = (id: KeybindingActionId) => {
    if (!(id in overrides)) return;
    const next = { ...overrides };
    delete next[id];
    onChange(next);
  };

  return (
    <Section
      id="keybindings"
      title={terminalGroup(t, 'keybindings').title}
      description={k.description(IS_MAC)}
      action={
        <Button variant="ghost" size="xs" onClick={() => onChange({})} disabled={overriddenCount === 0}>
          <RotateCcw />
          {overriddenCount > 0 ? k.resetAllCount(overriddenCount) : k.resetAll}
        </Button>
      }
      className="divide-y-0"
    >
      {KEYBINDING_CATEGORIES.map((category) => (
        <div key={category} className="border-t border-border pb-1 first:border-t-0">
          <SectionSubheading>{keybindingCategoryLabel(category)}</SectionSubheading>
          {KEYBINDING_ACTIONS.filter((a) => a.category === category).map((a) => (
            <ShortcutRow
              key={a.id}
              id={a.id}
              overrides={overrides}
              recording={recording === a.id}
              conflictsWith={conflictLabels.get(a.id) ?? []}
              onRecord={() => setRecording(a.id)}
              onReset={() => reset(a.id)}
            />
          ))}
        </div>
      ))}
    </Section>
  );
}
