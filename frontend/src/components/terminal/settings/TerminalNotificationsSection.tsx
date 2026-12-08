/**
 * Notifications (DEV-13 #5, ticket #64): every notification in one place —
 * finished commands, agents that need you or are done, how they are
 * delivered, and the bell. Store-backed: mounted both in the Settings screen
 * and in the Terminal window's own panel.
 *
 * The agent notifications used to live on the Agents card, with an "only out
 * of sight" switch of their own beside the commands' one. Both fields are
 * kept (an older file may set them apart), but they are one switch here.
 */
import { useState } from 'react';
import { Segmented } from '@/components/ui/Segmented';
import { Textarea } from '@/components/ui/textarea';
import { Code, Interleave, SectionNote } from '@/components/settings/SettingsPrimitives';
import { cn } from '@/lib/utils';
import { useT } from '@/i18n';
import { Group, NumberField, SelectField, SettingField, SwitchField } from './controls';
import {
  DEFAULT_LONG_COMMAND_SECONDS,
  NOTIFY_STYLE_VALUES,
  NOTIFY_WHEN_VALUES,
  TOAST_POSITIONS,
  formatMutedCommands,
  parseMutedCommands,
  resolveAgentNotifyPosition,
  resolveLongCommandSeconds,
  resolveMutedCommands,
  resolveNotifyOnlyWhenHidden,
  resolveNotifyStyle,
  resolveNotifyWhen,
} from './notificationPolicy';
import { BELL_STYLES, resolveBellStyle } from './meta';
import { useTerminalSettings } from './useTerminalSettings';
import type { PopMaterialKind, TerminalBellStyle, TerminalNotifyStyle, TerminalNotifyWhen, ToastPosition } from '@/types';
import { MaterialPicker, MaterialPreview } from '@/components/settings/MaterialPicker';
import { POP_KINDS, readMaterial } from '@/lib/materials';

export function TerminalNotificationsSection() {
  const { terminal, patch } = useTerminalSettings();
  const t = useT();
  const n = t.settings.terminal.notifications;
  const off = !terminal;

  const when = resolveNotifyWhen(terminal);
  const style = resolveNotifyStyle(terminal);
  const seconds = resolveLongCommandSeconds(terminal);
  const muted = resolveMutedCommands(terminal);
  const commandsOff = off || when === 'never';
  const agentNeedsYou = terminal?.agentNotifyNeedsYou ?? true;
  const agentDone = terminal?.agentNotifyDone ?? true;
  const agentsOff = off || (!agentNeedsYou && !agentDone);
  const nothing = commandsOff && agentsOff;

  // One switch for two fields. They agree unless an older file set them
  // apart; then the switch shows on only when both are, and says so.
  const commandsHidden = resolveNotifyOnlyWhenHidden(terminal);
  const agentsHidden = terminal?.agentNotifyOnlyWhenHidden ?? true;
  const hiddenMixed = commandsHidden !== agentsHidden;

  // The muted list is a free-text field: while it has the focus it shows the
  // raw text, so a half-typed entry does not disappear from under you.
  const storedMuted = formatMutedCommands(muted);
  const [mutedText, setMutedText] = useState('');
  const [mutedFocused, setMutedFocused] = useState(false);

  const bell = resolveBellStyle(terminal);
  const position = resolveAgentNotifyPosition(terminal);

  return (
    <>
      <Group group="notifications">
        <SelectField<TerminalNotifyWhen>
          k="notifyWhen"
          id="terminal-notify-when"
          label={n.notifyWhen}
          hint={n.when[when].hint}
          value={when}
          options={NOTIFY_WHEN_VALUES.map((value) => ({ value, label: n.when[value].label }))}
          onChange={(v) => patch({ notifyWhen: v })}
          disabled={off}
        />
        {when === 'failed-or-long' && (
          <NumberField
            k="longCommandSeconds"
            id="terminal-long-command-seconds"
            label={n.longStartsAt}
            value={seconds}
            min={1}
            max={3600}
            unit={n.secondsUnit}
            onCommit={(v) => patch({ longCommandSeconds: v ?? DEFAULT_LONG_COMMAND_SECONDS })}
            disabled={commandsOff}
            indent
          />
        )}
        <SettingField
          k="notifyMutedCommands"
          label={n.muted}
          htmlFor="terminal-notify-muted"
          wide
          disabled={commandsOff}
          hint={
            <Interleave
              parts={n.mutedHint}
              nodes={[<Code key="a">claude</Code>, <Code key="b">claude --resume</Code>, <Code key="c">npm run dev</Code>]}
            />
          }
        >
          <Textarea
            id="terminal-notify-muted"
            value={mutedFocused ? mutedText : storedMuted}
            rows={3}
            spellCheck={false}
            onFocus={() => {
              setMutedText(storedMuted);
              setMutedFocused(true);
            }}
            onBlur={() => setMutedFocused(false)}
            onChange={(e) => {
              setMutedText(e.target.value);
              patch({ notifyMutedCommands: parseMutedCommands(e.target.value) });
            }}
            placeholder="claude, codex, vim, ssh…"
            disabled={commandsOff}
          />
        </SettingField>
        <SectionNote>{n.passwordNote}</SectionNote>
      </Group>

      <Group group="agentNotify">
        <SwitchField
          k="agentNotifyNeedsYou"
          id="agent-notify-needs-you"
          label={n.agentNeedsYou}
          hint={n.agentNeedsYouHint}
          checked={agentNeedsYou}
          onChange={(v) => patch({ agentNotifyNeedsYou: v })}
          disabled={off}
        />
        <SwitchField
          k="agentNotifyDone"
          id="agent-notify-done"
          label={n.agentDone}
          hint={n.agentDoneHint}
          checked={agentDone}
          onChange={(v) => patch({ agentNotifyDone: v })}
          disabled={off}
        />
      </Group>

      <Group group="delivery">
        <SettingField
          k="notifyStyle"
          label={n.showAs}
          hint={n.style[style].hint}
          disabled={nothing}
        >
          <div className={cn(nothing && 'pointer-events-none opacity-50')}>
            <Segmented<TerminalNotifyStyle>
              value={style}
              onChange={(v) => patch({ notifyStyle: v })}
              options={NOTIFY_STYLE_VALUES.map((value) => ({ value, label: n.style[value].label }))}
              size="sm"
            />
          </div>
        </SettingField>
        <SwitchField
          k={['notifyOnlyWhenHidden', 'agentNotifyOnlyWhenHidden']}
          id="terminal-notify-hidden-only"
          label={n.onlyHidden}
          hint={hiddenMixed ? (commandsHidden ? n.onlyHiddenCommands : n.onlyHiddenAgents) : n.onlyHiddenHint}
          checked={commandsHidden && agentsHidden}
          onChange={(v) => patch({ notifyOnlyWhenHidden: v, agentNotifyOnlyWhenHidden: v })}
          disabled={nothing}
        />
        <SettingField
          k="agentNotifyPosition"
          label={n.agentToasts}
          hint={n.agentToastsHint(n.positions[position])}
          disabled={agentsOff}
        >
          <ToastPositionPicker value={position} onChange={(v) => patch({ agentNotifyPosition: v })} disabled={agentsOff} />
        </SettingField>
        <SettingField
          k={['toastMaterial', 'toastOpacity', 'toastBlur']}
          label={n.toasts}
          hint={n.toastsHint}
          wide
        >
          <div className="flex w-full items-start gap-3">
            <div className="min-w-0 flex-1">
              <MaterialPicker
                label={n.toasts}
                kinds={POP_KINDS}
                colorable={false}
                minOpacity={40}
                value={readMaterial({
                  kind: terminal?.toastMaterial ?? 'blur',
                  opacity: terminal?.toastOpacity ?? 100,
                  blur: terminal?.toastBlur ?? 12,
                })}
                onChange={(m) =>
                  patch({ toastMaterial: m.kind as PopMaterialKind, toastOpacity: Math.max(40, m.opacity), toastBlur: m.blur })
                }
              />
            </div>
            <MaterialPreview
              material={readMaterial({
                kind: terminal?.toastMaterial ?? 'blur',
                opacity: terminal?.toastOpacity ?? 100,
                blur: terminal?.toastBlur ?? 12,
              })}
              base="var(--popover)"
            />
          </div>
        </SettingField>
      </Group>

      <Group group="bell">
        <SettingField
          k="bell"
          label={n.bellLabel}
          hint={
            <>
              {t.settings.terminal.bell[bell].hint}{' '}
              <Interleave parts={n.bellHint} nodes={[<Code key="bel">BEL</Code>]} />
            </>
          }
          disabled={off}
        >
          <div className={cn(off && 'pointer-events-none opacity-50')}>
            <Segmented<TerminalBellStyle>
              value={bell}
              onChange={(v) => patch({ bell: v })}
              options={BELL_STYLES.map((value) => ({ value, label: t.settings.terminal.bell[value].label }))}
              size="sm"
            />
          </div>
        </SettingField>
      </Group>
    </>
  );
}

/**
 * A miniature window with its six toast spots: the one you click is where the
 * agent toasts appear. Tells at a glance what a list of six labels would not.
 */
function ToastPositionPicker({
  value,
  onChange,
  disabled,
}: {
  value: ToastPosition;
  onChange: (value: ToastPosition) => void;
  disabled?: boolean;
}) {
  const t = useT();
  const n = t.settings.terminal.notifications;
  return (
    <div
      role="radiogroup"
      aria-label={n.positionLabel}
      className={cn(
        'relative grid h-[72px] w-[120px] grid-cols-3 grid-rows-2 gap-1 rounded-sm border border-border-control bg-surface p-1.5 pt-3.5',
        'before:absolute before:inset-x-0 before:top-0 before:h-2 before:rounded-t-sm before:border-b before:border-border before:bg-surface-muted',
        disabled && 'pointer-events-none opacity-50'
      )}
    >
      {TOAST_POSITIONS.map((p) => {
        const on = p === value;
        const [row, col] = p.split('-') as ['top' | 'bottom', 'left' | 'center' | 'right'];
        return (
          <button
            key={p}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={n.positions[p]}
            title={n.positions[p]}
            disabled={disabled}
            onClick={() => onChange(p)}
            className={cn(
              'group flex rounded-xs transition-colors hover:bg-surface-muted',
              row === 'top' ? 'items-start' : 'items-end',
              col === 'left' ? 'justify-start' : col === 'center' ? 'justify-center' : 'justify-end'
            )}
          >
            <span
              className={cn(
                'h-2 w-6 rounded-xs border transition-colors',
                on ? 'border-primary bg-primary' : 'border-border-strong bg-surface-subtle group-hover:border-border-control'
              )}
            />
          </button>
        );
      })}
    </div>
  );
}
