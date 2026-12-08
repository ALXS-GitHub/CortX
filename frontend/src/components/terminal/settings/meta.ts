/**
 * Constants and plain functions shared by the terminal settings cards. Kept
 * out of the `.tsx` files so each of those only exports components (fast
 * refresh).
 */
import type { TerminalBellStyle, TerminalConfig, TerminalPreset } from '@/types';

export type Platform = 'windows' | 'macos' | 'linux';

export function getPlatform(): Platform {
  const platform = navigator.platform.toLowerCase();
  if (platform.includes('win')) return 'windows';
  if (platform.includes('mac')) return 'macos';
  return 'linux';
}

/**
 * Monospace families worth suggesting for `terminal.fontFamily`, per platform
 * (issue 34).
 *
 * The list used to be the same everywhere and it was a Windows list: `Hack
 * NF`, `Hack NFM`, `Cascadia Code`, `Cascadia Mono`, `Consolas`. Not one of
 * those exists on a stock macOS or Linux machine, and CortX ships a `.dmg`,
 * a `.deb`, an `.rpm` and an `.AppImage` at every release — so on two of the
 * three platforms the suggestions were all invalid.
 *
 * `Hack NF` / `Hack NFM` are Nerd Fonts' *Windows Compatible* builds, whose
 * family names were shortened for the old 31-character limit; everywhere else
 * the same font installs as `Hack Nerd Font Mono`. The **Mono** variant is
 * the one to suggest: in the plain `Nerd Font` build the added glyphs are
 * double width and push a terminal's columns out of line.
 *
 * `SF Mono` was in the macOS list and is gone (issue 49). The file is there —
 * `/System/Library/Fonts/SFNSMono.ttf` — but Apple does not publish the SF
 * families to web engines under their name, so a WKWebView never resolves
 * `SF Mono` and never will. The way to that typeface from a browser engine is
 * the `ui-monospace` generic, which CortX's default stack already contains:
 * leaving the field empty is what gets you SF Mono on a Mac. Suggesting the
 * name only produced "this font is not installed" on the one machine where
 * the font is certainly present.
 *
 * The two Nerd Font entries stay, with a caveat the settings card now spells
 * out: a WKWebView cannot see `~/Library/Fonts`, which is where Font Book
 * installs by default ("Install for: Me only"). The same font in
 * `/Library/Fonts` resolves immediately.
 */
export const TERMINAL_FONT_SUGGESTIONS: Record<Platform, readonly string[]> = {
  windows: ['Cascadia Mono', 'Cascadia Code', 'Consolas', 'Hack NFM', 'Hack NF', 'JetBrains Mono'],
  macos: ['Menlo', 'Monaco', 'Hack Nerd Font Mono', 'JetBrains Mono'],
  linux: ['DejaVu Sans Mono', 'Liberation Mono', 'Hack Nerd Font Mono', 'JetBrains Mono'],
};

/** The external terminals, by platform. Their names and descriptions are in the messages (`settings.terminal.external.presets`). */
export const TERMINAL_PRESETS: { value: TerminalPreset; platforms: Platform[] }[] = [
  { value: 'cortxterminal', platforms: ['windows', 'macos', 'linux'] },
  { value: 'windowsterminal', platforms: ['windows'] },
  { value: 'powershell', platforms: ['windows'] },
  { value: 'cmd', platforms: ['windows'] },
  { value: 'warp', platforms: ['windows', 'macos'] },
  { value: 'macterminal', platforms: ['macos'] },
  { value: 'iterm2', platforms: ['macos'] },
  { value: 'custom', platforms: ['windows', 'macos', 'linux'] },
];

// ---------------------------------------------------------------------------
// Bell (issue 11)
// ---------------------------------------------------------------------------

/**
 * What a `BEL` (`0x07`) does. Kept here rather than in `notificationPolicy`
 * because it is deliberately *not* part of that policy: `BEL` is a byte a
 * program sends to ask for attention, `OSC 133;D` is the shell reporting that
 * a command ended. Two events, so two channels — the bell never becomes a
 * toast or a desktop notification, only a flash of the pane it came from and,
 * at `audible`, a short tone. `lib/terminalSessions` closes the last gap by
 * dropping a bell that lands in the wake of a command the notification policy
 * is already going to announce, so a build that fails *and* rings is signalled
 * once.
 *
 * `visual` is the default: better than the nothing CortX did before, and it
 * surprises nobody.
 */
export const DEFAULT_BELL: TerminalBellStyle = 'visual';

/** In the order the picker shows them; their labels and hints are in the messages (`settings.terminal.bell`). */
export const BELL_STYLES: TerminalBellStyle[] = ['off', 'visual', 'audible'];

export function resolveBellStyle(cfg?: Partial<TerminalConfig> | null): TerminalBellStyle {
  return cfg?.bell ?? DEFAULT_BELL;
}

/** DOM event the Terminal window listens to in order to show its settings panel. */
export const OPEN_TERMINAL_SETTINGS_EVENT = 'cortx:open-terminal-settings';

export function openTerminalSettingsPanel(): void {
  window.dispatchEvent(new CustomEvent(OPEN_TERMINAL_SETTINGS_EVENT));
}
