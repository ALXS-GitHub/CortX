/**
 * The terminal's behaviour and text, one component per settings page
 * (ticket #64): Shell & sessions, Text, Blocks, Input & completion, Keyboard &
 * mouse, Tabs, History. They used to be the groups of one card,
 * "Integrated terminal", thirty-odd controls deep.
 *
 * Every page is store-backed (`useTerminalSettings`), so the Settings screen
 * and the Terminal window's panel edit the very same `settings.terminal`. A
 * page renders all of its `Group`s; each one is skipped when a search filters
 * it out (see `components/settings/settingsNav.ts`).
 *
 * Which group a setting belongs to — and so which "N changed" counts it — is
 * `terminalDefaults.ts`'s call; moving a control between pages means moving
 * its block here *and* its `group` there, and `terminalDefaults.test.ts`
 * catches a group left empty.
 */
import { useMemo, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { BetaBadge } from '@/components/ui/BetaBadge';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Code, Interleave, SectionNote, SettingRow } from '@/components/settings/SettingsPrimitives';
import { useT } from '@/i18n';
import { Group, NumberField, SelectField, SwitchField, TextField } from './controls';
import { useTerminalSettings } from './useTerminalSettings';
import { getPlatform, TERMINAL_FONT_SUGGESTIONS } from './meta';
import { DEFAULT_MAC_OPTION_AS_META, DEFAULT_SHIFT_ENTER, DEFAULT_SMOOTH_SCROLL_DURATION } from '@/lib/terminalKeys';
import { DEFAULT_FONT_SIZE, DEFAULT_INPUT_POSITION } from './terminalDefaults';
import {
  DEFAULT_MINIMUM_CONTRAST,
  DEFAULT_HISTORY_MAX_MB,
  DEFAULT_SCROLLBACK_LINES,
  MAX_SCROLLBACK_LINES,
  MIN_SCROLLBACK_LINES,
  SCROLLBACK_WARN_LINES,
  fontFamilyResolves,
} from '@/lib/terminalSessions';
import { resolveTabDisplay } from '@/components/terminal/model';
import { redactCommandHistory, type RedactionReport } from '@/lib/tauri';
import type {
  CompletionMenuKey,
  MacOptionAsMeta,
  ShiftEnterKey,
  SuggestionConfidence,
  TabIndexDisplay,
  TerminalBlockSpacing,
  TerminalCtrlTabBehavior,
  TerminalInputPosition,
  TerminalOsc52Access,
  TerminalTargetSurface,
} from '@/types';
import { TabLookSettings } from './TabLookSettings';

// ===========================================================================
// Shell & sessions
// ===========================================================================

export function TerminalShellPage() {
  const { terminal, patch } = useTerminalSettings();
  const t = useT();
  const b = t.settings.terminal.behaviour;
  const off = !terminal;
  const restoreSessions = terminal?.restoreSessions ?? true;
  const restoreScrollback = terminal?.restoreScrollback ?? true;

  return (
    <>
      <Group group="shell">
        <TextField
          k="integratedShell"
          id="integrated-shell"
          label={b.shell.label}
          wide
          hint={
            <Interleave
              parts={b.shell.hint}
              nodes={[<Code key="a">pwsh -NoLogo</Code>, <Code key="b">nu</Code>, <Code key="c">/bin/zsh -l</Code>]}
            />
          }
          value={terminal?.integratedShell ?? ''}
          onCommit={(v) => patch({ integratedShell: v.trim() || undefined })}
          placeholder={
            navigator.userAgent.includes('Windows') ? b.shell.placeholderWindows : b.shell.placeholderUnix
          }
          disabled={off}
        />
        <SwitchField
          k="shellIntegration"
          id="shell-integration"
          label={b.shellIntegration.label}
          hint={<Interleave parts={b.shellIntegration.hint} nodes={[<Code key="a">cortx init</Code>]} />}
          checked={terminal?.shellIntegration ?? true}
          onChange={(v) => patch({ shellIntegration: v })}
          disabled={off}
        />
      </Group>

      <Group group="sessions">
        <SwitchField
          k="restoreSessions"
          id="restore-sessions"
          label={b.restoreSessions.label}
          hint={b.restoreSessions.hint}
          checked={restoreSessions}
          onChange={(v) => patch({ restoreSessions: v })}
          disabled={off}
        />
        <SwitchField
          k="restoreScrollback"
          id="restore-scrollback"
          label={b.restoreScrollback.label}
          hint={b.restoreScrollback.hint}
          checked={restoreScrollback}
          onChange={(v) => patch({ restoreScrollback: v })}
          disabled={off || !restoreSessions}
          indent
        />
        <NumberField
          k="restoreScrollbackLines"
          id="restore-scrollback-lines"
          label={b.restoreScrollbackLines.label}
          hint={b.restoreScrollbackLines.hint}
          value={terminal?.restoreScrollbackLines ?? 200}
          min={20}
          max={2000}
          onCommit={(v) => patch({ restoreScrollbackLines: v ?? 200 })}
          disabled={off || !restoreSessions || !restoreScrollback}
          indent
        />
        <SwitchField
          k="confirmCloseRunning"
          id="confirm-close-running"
          label={b.confirmClose.label}
          hint={b.confirmClose.hint}
          checked={terminal?.confirmCloseRunning ?? true}
          onChange={(v) => patch({ confirmCloseRunning: v })}
          disabled={off}
        />
      </Group>

      <Group group="targets">
        <SelectField<TerminalTargetSurface>
          k="openProcessesIn"
          id="open-processes-in"
          label={b.openProcessesIn.label}
          hint={b.openProcessesIn.hint}
          value={terminal?.openProcessesIn ?? 'dock'}
          options={[
            { value: 'dock', label: b.targetDock },
            { value: 'window', label: b.targetWindow },
          ]}
          onChange={(v) => patch({ openProcessesIn: v })}
          disabled={off}
        />
        <SelectField<TerminalTargetSurface>
          k="openDevSessionsIn"
          id="open-dev-sessions-in"
          label={b.openDevSessionsIn.label}
          hint={b.openDevSessionsIn.hint}
          value={terminal?.openDevSessionsIn ?? 'window'}
          options={[
            { value: 'window', label: b.targetWindow },
            { value: 'dock', label: b.targetDock },
          ]}
          onChange={(v) => patch({ openDevSessionsIn: v })}
          disabled={off}
        />
      </Group>
    </>
  );
}

// ===========================================================================
// Text
// ===========================================================================

/** Why a font the user typed did not resolve, per platform (issues 34, 49). */
function FontMissing() {
  const platform = getPlatform();
  const f = useT().settings.terminal.behaviour.fontMissing;
  return (
    <div className="mt-2 space-y-1 text-xs">
      <p className="text-destructive">{f.title}</p>
      {/* Issue 49: on macOS the usual cause is not a typo. A WKWebView does
          not see `~/Library/Fonts`, which is where Font Book installs by
          default, so a font you can pick in every other app is invisible here. */}
      {platform === 'macos' && (
        <p className="text-muted-foreground">
          <Interleave
            parts={f.macos}
            nodes={[<Code key="a">~/Library/Fonts</Code>, <em key="b">{f.macosInstallAll}</em>, <Code key="c">SF Mono</Code>]}
          />
        </p>
      )}
      {platform === 'linux' && (
        <p className="text-muted-foreground">
          <Interleave
            parts={f.linux}
            nodes={[
              <Code key="a">~/.local/share/fonts</Code>,
              <Code key="b">/usr/local/share/fonts</Code>,
              <Code key="c">fc-cache -f</Code>,
            ]}
          />
        </p>
      )}
      {platform === 'windows' && (
        <p className="text-muted-foreground">
          <Interleave parts={f.windows} nodes={[<em key="a">{f.windowsFamily}</em>]} />
        </p>
      )}
    </div>
  );
}

export function TerminalTextPage() {
  const { terminal, patch } = useTerminalSettings();
  const t = useT();
  const b = t.settings.terminal.behaviour;
  const off = !terminal;
  const platform = getPlatform();
  const renderer = terminal?.renderer ?? 'canvas';
  const fontFamily = terminal?.fontFamily ?? '';
  // Mirrors `defaultLineHeight` in `lib/terminalSessions.ts`: with no value
  // stored, the browser renderer runs at 1.0 so powerline separators stay
  // joined (ticket #39).
  const defaultLineHeight = renderer === 'dom' ? 1 : 1.2;
  // Issue 34: a family CSS cannot resolve falls back to the default stack in
  // silence — `Hack NF` is a real family on Windows and on no Mac at all.
  const fontMissing = useMemo(() => fontFamily.trim() !== '' && !fontFamilyResolves(fontFamily), [fontFamily]);

  return (
    <>
      <Group group="text">
        <TextField
          k="fontFamily"
          id="terminal-font"
          label={b.font.label}
          wide
          hint={
            <Interleave
              parts={b.font.hint}
              nodes={[
                <Code key="a">{TERMINAL_FONT_SUGGESTIONS[platform][0]}</Code>,
                <Code key="b">{TERMINAL_FONT_SUGGESTIONS[platform][1]}</Code>,
                <Code key="c">… Nerd Font Mono</Code>,
              ]}
            />
          }
          value={fontFamily}
          onCommit={(v) => patch({ fontFamily: v.trim() || undefined })}
          placeholder={b.font.placeholder}
          list="terminal-font-suggestions"
          disabled={off}
        >
          <datalist id="terminal-font-suggestions">
            {TERMINAL_FONT_SUGGESTIONS[platform].map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          {fontMissing && <FontMissing />}
        </TextField>
        <NumberField
          k="fontSize"
          id="terminal-font-size"
          label={b.size.label}
          hint={
            // The Terminal window's Ctrl + / − zoom (`windowZoom`, px on top of
            // this size): shown here, since it is not a setting of its own.
            terminal?.windowZoom ? (
              <>
                {b.size.zoomed(
                  terminal.windowZoom > 0 ? '+' : '−',
                  Math.abs(terminal.windowZoom),
                  (terminal.fontSize ?? DEFAULT_FONT_SIZE) + terminal.windowZoom
                )}
                <code>Ctrl + / −</code>
                {b.size.zoomedAfter}{' '}
                <button type="button" className="text-primary hover:underline" onClick={() => patch({ windowZoom: 0 })}>
                  {b.size.resetZoom}
                </button>
              </>
            ) : undefined
          }
          value={terminal?.fontSize ?? DEFAULT_FONT_SIZE}
          min={8}
          max={32}
          unit="px"
          onCommit={(v) => patch({ fontSize: v ?? DEFAULT_FONT_SIZE })}
          disabled={off}
        />
        <NumberField
          k="lineHeight"
          id="terminal-line-height"
          label={b.lineHeight.label}
          hint={renderer === 'dom' ? b.lineHeight.domHint : undefined}
          value={terminal?.lineHeight ?? defaultLineHeight}
          min={1}
          max={2}
          step={0.05}
          onCommit={(v) => patch({ lineHeight: v ?? defaultLineHeight })}
          disabled={off}
        />
        <NumberField
          k="fontWeight"
          id="terminal-font-weight"
          label={b.fontWeight.label}
          hint={b.fontWeight.hint}
          value={terminal?.fontWeight ?? 400}
          min={100}
          max={900}
          step={100}
          onCommit={(v) => patch({ fontWeight: v ?? 400 })}
          disabled={off}
        />
        <NumberField
          k="fontWeightBold"
          id="terminal-font-weight-bold"
          label={b.fontWeightBold.label}
          hint={b.fontWeightBold.hint}
          value={terminal?.fontWeightBold ?? 700}
          min={100}
          max={900}
          step={100}
          onCommit={(v) => patch({ fontWeightBold: v ?? 700 })}
          disabled={off}
        />
        <NumberField
          k="letterSpacing"
          id="terminal-letter-spacing"
          label={b.letterSpacing.label}
          hint={b.letterSpacing.hint}
          value={terminal?.letterSpacing}
          min={-2}
          max={6}
          step={0.5}
          unit="px"
          allowEmpty
          placeholder={b.letterSpacing.placeholder}
          onCommit={(v) => patch({ letterSpacing: v })}
          disabled={off}
        />
        <SwitchField
          k="ligatures"
          id="terminal-ligatures"
          label={b.ligatures.label}
          hint={
            <Interleave
              parts={b.ligatures.hint}
              nodes={[<Code key="a">!=</Code>, <Code key="b">=&gt;</Code>, <Code key="c">-&gt;</Code>]}
            />
          }
          checked={terminal?.ligatures ?? false}
          onChange={(v) => patch({ ligatures: v })}
          disabled={off}
        />
        <SelectField<'dom' | 'webgl' | 'canvas'>
          k="renderer"
          id="terminal-renderer"
          label={b.renderer.label}
          hint={b.renderer.hint}
          value={renderer}
          options={[
            { value: 'canvas', label: b.renderer.canvas },
            { value: 'webgl', label: b.renderer.webgl },
            { value: 'dom', label: b.renderer.dom },
          ]}
          onChange={(v) => patch({ renderer: v })}
          disabled={off}
        />
      </Group>

      {/* Issue 52: two xterm options that were sitting at their default —
          one that makes unreadable colours readable, one without which the
          terminal is silent to a screen reader. */}
      <Group group="accessibility">
        <SelectField<string>
          k="minimumContrastRatio"
          id="terminal-min-contrast"
          label={b.contrast.label}
          hint={b.contrast.hint}
          value={String(terminal?.minimumContrastRatio ?? DEFAULT_MINIMUM_CONTRAST)}
          options={[
            { value: '1', label: b.contrast.off },
            { value: '3', label: b.contrast.large },
            { value: '4.5', label: b.contrast.aa },
            { value: '7', label: b.contrast.aaa },
            { value: '21', label: b.contrast.max },
          ]}
          onChange={(v) => patch({ minimumContrastRatio: Number(v) })}
          disabled={off}
        />
        <SwitchField
          k="screenReaderMode"
          id="terminal-screen-reader"
          label={b.screenReader.label}
          hint={b.screenReader.hint}
          checked={terminal?.screenReaderMode ?? false}
          onChange={(v) => patch({ screenReaderMode: v })}
          disabled={off}
        />
      </Group>
    </>
  );
}

// ===========================================================================
// Blocks
// ===========================================================================

type BlockMode = 'off' | 'overlay' | 'layout';

export function TerminalBlocksPage() {
  const { terminal, patch } = useTerminalSettings();
  const t = useT();
  const b = t.settings.terminal.behaviour;
  const shellIntegration = terminal?.shellIntegration ?? true;
  // `blocks` (on / off) and `blockLayout` (how) are one choice on screen:
  // "Block layout" was a select that only meant anything with blocks on.
  const mode: BlockMode = !(terminal?.blocks ?? true) ? 'off' : terminal?.blockLayout === 'classic' ? 'overlay' : 'layout';
  const off = !terminal || !shellIntegration || mode === 'off';
  const overlayOnly = off || mode !== 'overlay';
  const overlayHint = mode === 'layout' ? b.overlayOnly : '';

  return (
    <Group group="blocks">
      <SelectField<BlockMode>
        k={['blocks', 'blockLayout']}
        id="terminal-block-mode"
        label={b.blockMode.label}
        hint={shellIntegration ? b.blockMode.hints[mode] : b.shellIntegrationNeeded}
        value={mode}
        options={[
          { value: 'off', label: b.blockMode.off },
          { value: 'overlay', label: b.blockMode.overlay },
          { value: 'layout', label: b.blockMode.layout },
        ]}
        onChange={(v) =>
          patch(v === 'off' ? { blocks: false } : { blocks: true, blockLayout: v === 'layout' ? 'blocks' : 'classic' })
        }
        disabled={!terminal || !shellIntegration}
      />
      <SelectField<TerminalBlockSpacing>
        k="blockSpacing"
        id="terminal-block-spacing"
        label={b.blockSpacing.label}
        hint={b.blockSpacing.hint}
        value={terminal?.blockSpacing ?? 'comfortable'}
        options={[
          { value: 'comfortable', label: b.blockSpacing.comfortable },
          { value: 'normal', label: b.blockSpacing.normal },
          { value: 'compact', label: b.blockSpacing.compact },
        ]}
        onChange={(v) => patch({ blockSpacing: v })}
        disabled={off}
        indent
      />
      <SwitchField
        k="blockDividers"
        id="terminal-block-dividers"
        label={b.blockDividers.label}
        hint={b.blockDividers.hint}
        checked={terminal?.blockDividers ?? true}
        onChange={(v) => patch({ blockDividers: v })}
        disabled={off}
        indent
      />
      <SwitchField
        k="blockActions"
        id="terminal-block-actions"
        label={b.blockActions.label}
        hint={b.blockActions.hint}
        checked={terminal?.blockActions ?? true}
        onChange={(v) => patch({ blockActions: v })}
        disabled={off}
        indent
      />
      <SwitchField
        k="blockFailedWash"
        id="terminal-block-failed-wash"
        label={b.blockFailedWash.label}
        hint={b.blockFailedWash.hint}
        checked={terminal?.blockFailedWash ?? true}
        onChange={(v) => patch({ blockFailedWash: v })}
        disabled={off}
        indent
      />
      <SwitchField
        k="blockStickyHeader"
        id="terminal-block-sticky-header"
        label={b.blockSticky.label}
        hint={b.blockSticky.hint}
        checked={terminal?.blockStickyHeader ?? true}
        onChange={(v) => patch({ blockStickyHeader: v })}
        disabled={off}
        indent
      />
      <SwitchField
        k="blockGutter"
        id="terminal-block-gutter"
        label={b.blockGutter.label}
        hint={`${b.blockGutter.hint}${overlayHint}`}
        checked={terminal?.blockGutter ?? true}
        onChange={(v) => patch({ blockGutter: v })}
        disabled={overlayOnly}
        indent
      />
      <SwitchField
        k="blockCards"
        id="terminal-block-cards"
        label={b.blockCards.label}
        hint={`${b.blockCards.hint}${overlayHint}`}
        checked={terminal?.blockCards ?? true}
        onChange={(v) => patch({ blockCards: v })}
        disabled={overlayOnly}
        indent
      />
      <SwitchField
        k="blockJumpToBottom"
        id="terminal-block-jump-to-bottom"
        label={b.blockJump.label}
        hint={`${b.blockJump.hint}${overlayHint}`}
        checked={terminal?.blockJumpToBottom ?? true}
        onChange={(v) => patch({ blockJumpToBottom: v })}
        disabled={overlayOnly}
        indent
      />
    </Group>
  );
}

// ===========================================================================
// Input & completion
// ===========================================================================

export function TerminalInputPage() {
  const { terminal, patch } = useTerminalSettings();
  const t = useT();
  const b = t.settings.terminal.behaviour;
  const shellIntegration = terminal?.shellIntegration ?? true;
  const suggestions = terminal?.inlineSuggestions ?? true;
  const noSuggestions = !terminal || !suggestions;
  const inputEditor = terminal?.inputEditor ?? false;

  return (
    <>
      <Group group="completion">
        <SwitchField
          k="inlineSuggestions"
          id="inline-suggestions"
          label={b.inlineSuggestions.label}
          hint={shellIntegration ? b.inlineSuggestions.hint : b.shellIntegrationNeeded}
          checked={suggestions}
          onChange={(v) => patch({ inlineSuggestions: v })}
          disabled={!terminal || !shellIntegration}
        />
        <SwitchField
          k="suggestionsFromOutput"
          id="suggestions-from-output"
          label={b.suggestionsFromOutput.label}
          hint={b.suggestionsFromOutput.hint}
          checked={terminal?.suggestionsFromOutput ?? true}
          onChange={(v) => patch({ suggestionsFromOutput: v })}
          disabled={noSuggestions}
          indent
        />
        <SelectField<SuggestionConfidence>
          k="suggestionConfidence"
          id="suggestion-confidence"
          label={b.suggestionConfidence.label}
          hint={b.suggestionConfidence.hint}
          value={terminal?.suggestionConfidence ?? 'balanced'}
          options={[
            { value: 'strict', label: b.suggestionConfidence.strict },
            { value: 'balanced', label: b.suggestionConfidence.balanced },
            { value: 'loose', label: b.suggestionConfidence.loose },
          ]}
          onChange={(v) => patch({ suggestionConfidence: v })}
          disabled={noSuggestions}
          indent
        />
        <SelectField<CompletionMenuKey>
          k="completionMenu"
          id="completion-menu"
          label={b.completionMenu.label}
          hint={b.completionMenu.hint}
          value={terminal?.completionMenu ?? 'ctrlSpace'}
          options={[
            { value: 'ctrlSpace', label: b.completionMenu.ctrlSpace },
            { value: 'tab', label: b.completionMenu.tab },
            { value: 'off', label: b.completionMenu.off },
          ]}
          onChange={(v) => patch({ completionMenu: v })}
          disabled={noSuggestions}
          indent
        />
        <SwitchField
          k="completionSpecs"
          id="completion-specs"
          label={b.completionSpecs.label}
          hint={b.completionSpecs.hint}
          checked={terminal?.completionSpecs ?? true}
          onChange={(v) => patch({ completionSpecs: v })}
          disabled={noSuggestions}
          indent
        />
        <SwitchField
          k="completionContext"
          id="completion-context"
          label={b.completionContext.label}
          hint={b.completionContext.hint}
          checked={terminal?.completionContext ?? true}
          onChange={(v) => patch({ completionContext: v })}
          disabled={noSuggestions}
          indent
        />
      </Group>

      <Group group="inputLine">
        <SelectField<TerminalInputPosition>
          k="inputPosition"
          id="input-position"
          label={b.inputPosition.label}
          hint={b.inputPosition.hint}
          value={terminal?.inputPosition ?? DEFAULT_INPUT_POSITION}
          options={[
            { value: 'bottom', label: b.inputPosition.bottom },
            { value: 'flow', label: b.inputPosition.flow },
          ]}
          onChange={(v) => patch({ inputPosition: v })}
          disabled={!terminal}
        />
        <SwitchField
          k="inputEditor"
          id="input-editor"
          label={
            <>
              {b.inputEditor.label} <BetaBadge />
            </>
          }
          hint={
            shellIntegration ? (
              <Interleave parts={b.inputEditor.hint} nodes={[<Code key="a">ssh</Code>]} />
            ) : (
              b.shellIntegrationNeeded
            )
          }
          checked={inputEditor}
          onChange={(v) => patch({ inputEditor: v })}
          disabled={!terminal || !shellIntegration}
        />
        <SwitchField
          k="inputEditorHandoff"
          id="input-editor-handoff"
          label={b.inputEditorHandoff.label}
          hint={b.inputEditorHandoff.hint}
          checked={terminal?.inputEditorHandoff ?? true}
          onChange={(v) => patch({ inputEditorHandoff: v })}
          disabled={!terminal || !inputEditor}
          indent
        />
      </Group>
    </>
  );
}

// ===========================================================================
// Keyboard & mouse
// ===========================================================================

export function TerminalKeyboardPage() {
  const { terminal, patch } = useTerminalSettings();
  const t = useT();
  const b = t.settings.terminal.behaviour;
  const off = !terminal;
  const platform = getPlatform();

  return (
    <>
      <Group group="keys">
        <SelectField<ShiftEnterKey>
          k="shiftEnter"
          id="terminal-shift-enter"
          label={b.shiftEnter.label}
          hint={b.shiftEnter.hint}
          value={terminal?.shiftEnter ?? DEFAULT_SHIFT_ENTER}
          options={[
            { value: 'escape-enter', label: b.shiftEnter.newLine },
            { value: 'enter', label: b.shiftEnter.enter },
          ]}
          onChange={(v) => patch({ shiftEnter: v })}
          disabled={off}
        />
        {platform === 'macos' && (
          <SelectField<MacOptionAsMeta>
            k="macOptionAsMeta"
            id="mac-option-as-meta"
            label={b.macOptionAsMeta.label}
            hint={b.macOptionAsMeta.hint}
            value={terminal?.macOptionAsMeta ?? DEFAULT_MAC_OPTION_AS_META}
            options={[
              { value: 'wordKeys', label: b.macOptionAsMeta.wordKeys },
              { value: 'never', label: b.macOptionAsMeta.never },
              { value: 'always', label: b.macOptionAsMeta.always },
            ]}
            onChange={(v) => patch({ macOptionAsMeta: v })}
            disabled={off}
          />
        )}
        <SelectField<TerminalCtrlTabBehavior>
          k="ctrlTabBehavior"
          id="ctrl-tab-behavior"
          label={b.ctrlTab.label}
          hint={b.ctrlTab.hint}
          value={terminal?.ctrlTabBehavior ?? 'sequential'}
          options={[
            { value: 'sequential', label: b.ctrlTab.sequential },
            { value: 'recentlyUsed', label: b.ctrlTab.recentlyUsed },
          ]}
          onChange={(v) => patch({ ctrlTabBehavior: v })}
          disabled={off}
        />
      </Group>

      <Group group="mouse">
        <SwitchField
          k="copyOnSelect"
          id="terminal-copy-on-select"
          label={b.copyOnSelect.label}
          hint={b.copyOnSelect.hint}
          checked={terminal?.copyOnSelect ?? true}
          onChange={(v) => patch({ copyOnSelect: v })}
          disabled={off}
        />
        <SwitchField
          k="smoothScrollDuration"
          id="smooth-scroll"
          label={b.smoothScroll.label}
          hint={b.smoothScroll.hint}
          checked={(terminal?.smoothScrollDuration ?? DEFAULT_SMOOTH_SCROLL_DURATION) > 0}
          onChange={(v) => patch({ smoothScrollDuration: v ? DEFAULT_SMOOTH_SCROLL_DURATION : 0 })}
          disabled={off}
        />
        <SwitchField
          k="filePathLinks"
          id="file-path-links"
          label={b.filePathLinks.label}
          hint={b.filePathLinks.hint}
          checked={terminal?.filePathLinks ?? true}
          onChange={(v) => patch({ filePathLinks: v })}
          disabled={off}
        />
        <SwitchField
          k="linkTooltip"
          id="link-tooltip"
          label={b.linkTooltip.label}
          hint={b.linkTooltip.hint}
          checked={terminal?.linkTooltip ?? true}
          onChange={(v) => patch({ linkTooltip: v })}
          disabled={off}
        />
      </Group>

      <Group group="programs">
        <SelectField<TerminalOsc52Access>
          k="osc52"
          id="terminal-osc52"
          label={b.osc52.label}
          hint={b.osc52.hint}
          value={terminal?.osc52 ?? 'deny'}
          options={[
            { value: 'deny', label: b.osc52.deny },
            { value: 'writeOnly', label: b.osc52.writeOnly },
            { value: 'readWrite', label: b.osc52.readWrite },
          ]}
          onChange={(v) => patch({ osc52: v })}
          disabled={off}
        />
        <SwitchField
          k="kittyGraphics"
          id="kitty-graphics"
          label={b.kittyGraphics.label}
          hint={b.kittyGraphics.hint}
          checked={terminal?.kittyGraphics ?? true}
          onChange={(v) => patch({ kittyGraphics: v })}
          disabled={off}
        />
      </Group>
    </>
  );
}

// ===========================================================================
// Tabs
// ===========================================================================

/** The parts of a tab that can be switched off, in the order they are drawn (their texts: `behaviour.tabDisplay`). */
const TAB_DISPLAY_TOGGLES = ['cwd', 'command', 'status', 'agent', 'agentActivity', 'colorBar'] as const;

export function TerminalTabsPage() {
  const { terminal, patch } = useTerminalSettings();
  const t = useT();
  const b = t.settings.terminal.behaviour;
  const off = !terminal;
  const tabDisplay = resolveTabDisplay(terminal?.tabDisplay);

  return (
    <>
      <Group group="tabs">
        <SelectField<'sidebar' | 'top'>
          k="tabsPlacement"
          id="tabs-placement"
          label={b.tabsPlacement.label}
          hint={b.tabsPlacement.hint}
          value={terminal?.tabsPlacement ?? 'sidebar'}
          options={[
            { value: 'sidebar', label: b.tabsPlacement.sidebar },
            { value: 'top', label: b.tabsPlacement.top },
          ]}
          onChange={(v) => patch({ tabsPlacement: v })}
          disabled={off}
        />
        <SwitchField
          k="followProjectOnCd"
          id="follow-project-on-cd"
          label={b.followProjectOnCd.label}
          hint={b.followProjectOnCd.hint}
          checked={terminal?.followProjectOnCd ?? true}
          onChange={(v) => patch({ followProjectOnCd: v })}
          disabled={off}
        />
      </Group>

      <TabLookSettings />

      {/* `tabDisplay` is one object in the file, but it is six decisions on
          screen, so `terminalDefaults.ts` addresses each sub-field as a
          setting of its own, with its own marker and reset. */}
      <Group group="tabContents">
        {TAB_DISPLAY_TOGGLES.map((key) => (
          <SwitchField
            key={key}
            k={`tabDisplay.${key}`}
            id={`tab-display-${key}`}
            label={b.tabDisplay[key].label}
            hint={b.tabDisplay[key].hint}
            checked={tabDisplay[key]}
            onChange={(v) => patch({ tabDisplay: { ...tabDisplay, [key]: v } })}
            disabled={off}
          />
        ))}
        <SelectField<TabIndexDisplay>
          k="tabDisplay.index"
          id="tab-display-index"
          label={b.tabIndex.label}
          hint={b.tabIndex.hint}
          value={tabDisplay.index}
          options={[
            { value: 'never', label: b.tabIndex.never },
            { value: 'ctrl', label: b.tabIndex.ctrl },
            { value: 'always', label: b.tabIndex.always },
          ]}
          onChange={(v) => patch({ tabDisplay: { ...tabDisplay, index: v } })}
          disabled={off}
        />
      </Group>
    </>
  );
}

// ===========================================================================
// History
// ===========================================================================

/**
 * The one-off pass of the secret filter over the history **already on disk**
 * (ticket #41). A button, not a consequence of the toggle above it: switching
 * masking on must not silently rewrite a file. The rewrite cannot be undone,
 * so it asks first and says no backup is kept (a `.bak` with the secrets in it
 * would defeat the exercise), and the report stays shown afterwards — it is
 * the answer to "did that do anything?".
 */
function RedactExistingHistory() {
  const [open, setOpen] = useState(false);
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState<RedactionReport | null>(null);
  const t = useT();
  const r = t.settings.terminal.behaviour.redact;

  const run = async () => {
    setRunning(true);
    try {
      const result = await redactCommandHistory();
      setReport(result);
      toast.success(result.redacted > 0 ? r.masked(result.redacted, result.scanned) : r.nothing(result.scanned));
    } catch (error) {
      setReport(null);
      toast.error(r.failed, { description: String(error) });
    } finally {
      setRunning(false);
    }
  };

  return (
    <SettingRow
      label={r.label}
      hint={
        report ? (
          <span role="status">
            {r.report(report.scanned, report.redacted)}
            {report.skipped > 0 && r.reportSkipped(report.skipped)}
            {r.reportEnd}
          </span>
        ) : (
          r.hint
        )
      }
      indent
    >
      <Button variant="outline" size="sm" onClick={() => setOpen(true)} disabled={running}>
        <ShieldCheck />
        {running ? r.masking : r.maskNow}
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{r.dialogTitle}</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2">
                <p>
                  <Interleave
                    parts={r.dialogWhat}
                    nodes={[<Code key="a">command-history.jsonl</Code>, <Code key="b">.jsonl.1</Code>]}
                  />
                </p>
                <p className="text-foreground">{r.dialogWarning}</p>
                <p>{r.dialogUntouched}</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.common.cancel}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void run()}>{r.confirm}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingRow>
  );
}

export function TerminalHistoryPage() {
  const { terminal, patch } = useTerminalSettings();
  const t = useT();
  const b = t.settings.terminal.behaviour;
  const off = !terminal;
  const scrollbackLines = terminal?.scrollbackLines ?? DEFAULT_SCROLLBACK_LINES;

  return (
    <>
      <Group group="scrollback">
        <NumberField
          k="scrollbackLines"
          id="terminal-scrollback-lines"
          label={b.scrollback.label}
          hint={b.scrollback.hint}
          value={scrollbackLines}
          min={MIN_SCROLLBACK_LINES}
          max={MAX_SCROLLBACK_LINES}
          step={1000}
          onCommit={(v) => patch({ scrollbackLines: v ?? DEFAULT_SCROLLBACK_LINES })}
          disabled={off}
        />
        {scrollbackLines > SCROLLBACK_WARN_LINES && (
          <SectionNote tone="warning">{b.scrollback.warn(SCROLLBACK_WARN_LINES)}</SectionNote>
        )}
      </Group>

      <Group group="history">
        <NumberField
          k="historyMaxMb"
          id="history-max-mb"
          label={b.historyMaxMb.label}
          hint={b.historyMaxMb.hint}
          value={terminal?.historyMaxMb ?? DEFAULT_HISTORY_MAX_MB}
          min={1}
          max={200}
          step={5}
          unit={b.historyMaxMb.unit}
          onCommit={(v) => patch({ historyMaxMb: v ?? DEFAULT_HISTORY_MAX_MB })}
          disabled={off}
        />
        <SwitchField
          k="redactSecrets"
          id="terminal-redact-secrets"
          label={b.redactSecrets.label}
          hint={b.redactSecrets.hint}
          checked={terminal?.redactSecrets ?? true}
          onChange={(v) => patch({ redactSecrets: v })}
          disabled={off}
        />
        <RedactExistingHistory />
      </Group>
    </>
  );
}
