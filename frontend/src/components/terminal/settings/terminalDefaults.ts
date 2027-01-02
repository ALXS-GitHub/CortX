/**
 * What every terminal setting is worth when nobody has touched it — and the
 * arithmetic that answers "have I touched this one?" (ticket #39).
 *
 * ## Why this file exists
 *
 * The settings panel holds seventy-odd controls, and a `settings.json` with
 * sixty-eight keys written out explicitly looks **exactly** like a file with
 * none: every control shows a value, and not one of them says whether that
 * value is the user's or the factory's. Reorganising the cards did not fix
 * that, and could not. What fixes it is knowing the default.
 *
 * ## Where the truth lives
 *
 * There were two answers before ticket #39, and they could drift:
 *
 * - **Rust** — `TerminalConfig`'s `impl Default` and its `#[serde(default =
 *   …)]`. This is the one that reaches the disk: for a field that is not an
 *   `Option`, serde fills the default in and it is written to
 *   `settings.json`, whether the user ever looked at it or not.
 * - **TypeScript** — the `?? 13`, `?? true`, `?? 'canvas'` scattered across
 *   the readers. This is the one that reaches the terminal for a field that
 *   *is* an `Option`: Rust writes nothing, so the fallback in the component
 *   is the effective value.
 *
 * Neither one alone is the default a user experiences. The default that
 * matters is the **effective** one: Rust's value where Rust writes one, the
 * TS fallback where Rust writes nothing. So the two halves are split along
 * exactly that line, and each is asked of whoever actually knows it:
 *
 * - **The backend answers for everything serde writes.** At startup the app
 *   store calls the `terminal_default_settings` command — which is literally
 *   `TerminalConfig::default()` — and hands the object to
 *   [`setRustTerminalDefaults`]. Those settings carry [`FROM_RUST`] in the
 *   table below instead of a value, so there is nothing here to keep in step:
 *   change a default in `models.rs` and the markers follow, with no snapshot
 *   to regenerate. (There used to be one, `terminalDefaults.rust.ts`, pasted
 *   in by hand when a Rust test complained. It is gone, and so is the test.)
 * - **This file answers for the `Option` fields**, the seventeen serde skips
 *   entirely. Asking the backend for those would get `fontSize: null` while a
 *   terminal opens at 13 — Rust's own doc comment there still says 12, which
 *   is precisely the drift a null would hide. `None` carries no value, so the
 *   value has to live on the side that supplies it.
 *
 * The boundary between the two is not a promise either: [`checkTerminalDefaults`]
 * runs over the backend's answer at startup and complains, by name, about a
 * setting this table claims that serde does not write, a setting serde writes
 * that this table also carries a fallback for, a field the backend has that no
 * setting here covers, and a reader fallback elsewhere in the frontend that no
 * longer agrees with Rust. It is the snapshot test's job, done against the
 * running backend rather than against a pasted file.
 *
 * ## Nothing here touches a store, the DOM or Tauri
 *
 * Every function takes the config it is asked about, and the backend's
 * defaults are *pushed in* rather than fetched. That is what lets
 * `terminalDefaults.test.ts` run under plain Node, and it is why the reset
 * gestures can be unit-tested without clicking anything in the user's own
 * settings.
 */
import type { TerminalConfig, TerminalTabDisplay } from '@/types';
import {
  DEFAULT_LONG_COMMAND_SECONDS,
  DEFAULT_MUTED_COMMANDS,
  DEFAULT_NOTIFY_ONLY_WHEN_HIDDEN,
} from './notificationPolicy.ts';
import { DEFAULT_AGENT_COLORS } from '../agentColors.ts';
import { msg } from '../../../i18n/index.ts';

// ---------------------------------------------------------------------------
// Values a setting can hold
// ---------------------------------------------------------------------------

export type SettingValue = string | number | boolean | readonly string[] | Record<string, string> | undefined;

/** Config shape these functions need: a partial one, or nothing loaded yet. */
export type TerminalConfigLike = Partial<TerminalConfig> | null | undefined;

/**
 * Stand-in for "nothing is stored here", in the space `normalize` compares in.
 *
 * A bare word is safe as a sentinel because every other value goes through
 * `JSON.stringify`, which never returns one: a string comes back quoted, and
 * anything else starts with a digit, a sign, `t` / `f` / `n`, `[` or `{`.
 */
const ABSENT = 'absent';

/**
 * Blank and absent are the same thing.
 *
 * The text fields write `undefined` when they are cleared (`v.trim() ||
 * undefined`) but an older file may hold `""`, and `customPath`'s own default
 * *is* `""`. Folding the three together is what stops an empty box from
 * reading as a change.
 */
function normalize(value: SettingValue): string {
  if (value === undefined || value === null || value === '') return ABSENT;
  return JSON.stringify(value);
}

/** Nothing is stored for this setting, so whatever it does is the default. */
function isAbsent(value: SettingValue): boolean {
  return normalize(value) === ABSENT;
}

/** Compare two setting values the way the panel means it. */
export function sameSettingValue(a: SettingValue, b: SettingValue): boolean {
  return normalize(a) === normalize(b);
}

// ---------------------------------------------------------------------------
// The half of the defaults the backend owns
// ---------------------------------------------------------------------------

/**
 * "Whatever `TerminalConfig::default()` says" — the `fallback` of every
 * setting serde writes out.
 *
 * A symbol rather than a string so it cannot collide with a real default, and
 * so `tsc` refuses to let one be used as a value by accident.
 */
export const FROM_RUST = Symbol('TerminalConfig::default()');

/**
 * The backend's answer, once it has given one. `null` until then.
 *
 * Module-level state in a file that is otherwise pure, on purpose: it is
 * written exactly once, from the app store, and a test can set it to a fixture
 * in one line. The alternative — threading the defaults through every
 * `settingDefault` call — would reach into `SettingMark`, `ResetSetting`,
 * `ResetScope` and four section components for no gain.
 */
let rustDefaults: Record<string, SettingValue> | null = null;

/** Has the backend answered yet? Nothing is marked before it has. */
export function rustTerminalDefaultsLoaded(): boolean {
  return rustDefaults !== null;
}

/** `rustDefaults` at `key`, walking one dot (`tabDisplay.cwd`). */
function rustDefault(key: string): SettingValue {
  if (!rustDefaults) return undefined;
  const dot = key.indexOf('.');
  if (dot < 0) return rustDefaults[key];
  const parent = rustDefaults[key.slice(0, dot)] as Record<string, SettingValue> | undefined;
  return parent?.[key.slice(dot + 1)];
}

/**
 * Reader fallbacks elsewhere in the frontend that stand in for a default Rust
 * owns — `cfg.scrollbackLines ?? DEFAULT_SCROLLBACK_LINES` and friends.
 *
 * They cannot come from the backend: the modules that use them want a number
 * at import time, before any command has been sent, and what they are for is
 * the frame before `settings.json` has been read. But they are still second
 * copies of a Rust number, which is the thing this file exists to stop, so
 * [`checkTerminalDefaults`] holds them against the real one.
 *
 * Only constants declared in this file or in `notificationPolicy.ts` are
 * listed: the rest live in `lib/terminalSessions.ts`, which imports *from*
 * here, and naming them would close an import cycle.
 *
 * A function rather than a `const` because two of the four are declared
 * further down this very file.
 */
function mirroredReaderDefaults(): Record<string, SettingValue> {
  return {
    scrollbackLines: DEFAULT_SCROLLBACK_LINES,
    inputPosition: DEFAULT_INPUT_POSITION,
    longCommandSeconds: DEFAULT_LONG_COMMAND_SECONDS,
    notifyOnlyWhenHidden: DEFAULT_NOTIFY_ONLY_WHEN_HIDDEN,
  };
}

/**
 * Take the backend's `TerminalConfig::default()` and return what is wrong with
 * the split between it and this table — an empty array when nothing is.
 *
 * This is what the deleted snapshot test used to buy, checked against the
 * process that actually writes `settings.json` instead of against a JSON
 * literal somebody had to remember to repaste. The app store logs whatever
 * comes back.
 */
export function checkTerminalDefaults(payload: Readonly<Record<string, unknown>>): string[] {
  const problems: string[] = [];
  const written = new Set<string>();
  for (const [key, value] of Object.entries(payload)) {
    // `tabDisplay` is one serde field and six settings here.
    if (key === 'tabDisplay' && value && typeof value === 'object') {
      for (const sub of Object.keys(value as object)) written.add(`tabDisplay.${sub}`);
    } else {
      written.add(key);
    }
  }

  for (const key of ALL_KEYS) {
    const ownedByRust = TERMINAL_SETTINGS[key].fallback === FROM_RUST;
    if (ownedByRust && !written.has(key)) {
      problems.push(`${key}: marked FROM_RUST, but TerminalConfig::default() writes no such field`);
    } else if (!ownedByRust && written.has(key)) {
      problems.push(`${key}: has a fallback here *and* is written by serde — two defaults that can disagree`);
    }
  }

  const unmarked = new Set<string>(UNMARKED_TERMINAL_FIELDS);
  for (const key of written) {
    if (!unmarked.has(key) && !(key in TERMINAL_SETTINGS)) {
      problems.push(`${key}: written by the backend, but no setting in this table claims it`);
    }
  }

  for (const [key, mirror] of Object.entries(mirroredReaderDefaults())) {
    const value = payload[key] as SettingValue;
    if (!sameSettingValue(value, mirror)) {
      problems.push(
        `${key}: the backend says ${JSON.stringify(value)}, the frontend's reader fallback still says ${JSON.stringify(mirror)}`
      );
    }
  }

  return problems;
}

/**
 * Publish the backend's defaults, and return [`checkTerminalDefaults`]'s
 * verdict on them.
 *
 * Pass `null` to go back to "not answered yet", which is what a test does when
 * it wants to see the panel before the command lands.
 */
export function setRustTerminalDefaults(payload: Readonly<Record<string, unknown>> | null): string[] {
  if (!payload) {
    rustDefaults = null;
    return [];
  }
  rustDefaults = payload as Record<string, SettingValue>;
  return checkTerminalDefaults(payload);
}

// ---------------------------------------------------------------------------
// The three defaults ticket #39 moved, as typed constants
// ---------------------------------------------------------------------------
//
// Named separately from the table below because the modules that *apply* them
// want a number, not a `SettingValue` union, at import time — before any
// command has been answered. `lib/terminalSessions.ts` and
// `lib/terminalInputPosition.ts` re-export them rather than carrying a second
// literal.
//
// Only `DEFAULT_FONT_SIZE` is still a default in the table's sense: `font_size`
// is an `Option`, so this file really is the only place that value exists. The
// other two belong to Rust and the table takes them from `FROM_RUST`; the
// literals here are the "nothing loaded yet" fallback of the readers, and
// `checkTerminalDefaults` shouts if they stop agreeing with the backend.

/**
 * Font size of a fresh install, in px.
 *
 * 12 for a long time. Warp opens at 13, and 12 px is small on a dense screen —
 * the first thing a new user reaches for. Rust keeps `font_size` as an
 * `Option`, so this fallback, not the struct, is what a terminal actually
 * opens at.
 */
export const DEFAULT_FONT_SIZE = 13;

/**
 * Lines kept per terminal. See `default_scrollback_lines` in
 * `crates/cortx-core/src/models.rs` for why it is 25 000 and what it costs.
 */
export const DEFAULT_SCROLLBACK_LINES = 25000;

/**
 * Where the input line sits. `bottom` is Warp's `pinned_to_bottom` and half of
 * what makes the blocks read as blocks. Purely visual — no PTY is resized.
 */
export const DEFAULT_INPUT_POSITION = 'bottom';

// ---------------------------------------------------------------------------
// The groups, and the settings page each one sits on
// ---------------------------------------------------------------------------

/**
 * A settings page holding terminal settings (ticket #64). The name is kept
 * from the time each of these was one card: the page header carries the
 * "N changed" count and reset a card header used to.
 */
export type CardId =
  | 'shell'
  | 'text'
  | 'theme'
  | 'blocks'
  | 'input'
  | 'keyboard'
  | 'tabs'
  | 'history'
  | 'shortcuts'
  | 'external'
  | 'notifications'
  | 'agents';

/** A `Group`: one titled card on a page, with its own "N changed" reset. */
export type GroupId =
  // Terminal › Shell & sessions
  | 'shell'
  | 'sessions'
  | 'targets'
  // Terminal › Text
  | 'text'
  | 'accessibility'
  // Terminal › Theme & window
  | 'theme'
  | 'cursor'
  | 'window'
  | 'wallpaper'
  // Terminal › Blocks
  | 'blocks'
  // Terminal › Input & completion
  | 'completion'
  | 'inputLine'
  // Terminal › Keyboard & mouse
  | 'keys'
  | 'mouse'
  | 'programs'
  // Terminal › Tabs
  | 'tabs'
  | 'tabLook'
  | 'tabContents'
  // Terminal › History
  | 'scrollback'
  | 'history'
  // Terminal › Shortcuts, External terminal
  | 'keybindings'
  | 'external'
  // Notifications
  | 'notifications'
  | 'agentNotify'
  | 'delivery'
  | 'bell'
  // Agents
  | 'agentNew'
  | 'agentView'
  | 'agentViewColors'
  | 'agentPrompt'
  | 'agentVoice'
  | 'grid'
  | 'agentColors';

export const GROUP_CARD: Record<GroupId, CardId> = {
  shell: 'shell',
  sessions: 'shell',
  targets: 'shell',
  text: 'text',
  accessibility: 'text',
  theme: 'theme',
  cursor: 'theme',
  window: 'theme',
  wallpaper: 'theme',
  blocks: 'blocks',
  completion: 'input',
  inputLine: 'input',
  keys: 'keyboard',
  mouse: 'keyboard',
  programs: 'keyboard',
  tabs: 'tabs',
  tabLook: 'tabs',
  tabContents: 'tabs',
  scrollback: 'history',
  history: 'history',
  keybindings: 'shortcuts',
  external: 'external',
  notifications: 'notifications',
  agentNotify: 'notifications',
  delivery: 'notifications',
  bell: 'notifications',
  agentNew: 'agents',
  agentView: 'agents',
  agentViewColors: 'agents',
  agentPrompt: 'agents',
  agentVoice: 'agents',
  grid: 'agents',
  agentColors: 'agents',
};

// ---------------------------------------------------------------------------
// The table
// ---------------------------------------------------------------------------

interface SettingMeta {
  readonly group: GroupId;
  /**
   * The effective default: [`FROM_RUST`] when serde writes the field and the
   * backend is the one that knows, or — for an `Option` field, which serde
   * skips — a value, or a function of the rest of the config.
   */
  readonly fallback: SettingValue | typeof FROM_RUST | ((cfg: TerminalConfigLike) => SettingValue);
  /** Effective stored value. Defaults to `cfg[key]`. */
  readonly read?: (cfg: TerminalConfigLike) => SettingValue;
  /** Patch that puts it back. Defaults to `{ [key]: <the default> }`. */
  readonly reset?: (cfg: TerminalConfigLike, fallback: SettingValue) => Partial<TerminalConfig>;
}

/**
 * A `tabDisplay` sub-field, addressed as its own setting.
 *
 * `tab_display` is one serde field holding a struct with no `Option` in it, so
 * all six defaults come from the backend: the table key `tabDisplay.cwd` is
 * also the path `rustDefault` walks into the answer.
 */
function tabDisplayMeta(sub: keyof TerminalTabDisplay): SettingMeta {
  return {
    group: 'tabContents',
    fallback: FROM_RUST,
    read: (cfg: TerminalConfigLike) => cfg?.tabDisplay?.[sub] as SettingValue,
    reset: (cfg: TerminalConfigLike, value: SettingValue) => ({ tabDisplay: { ...cfg?.tabDisplay, [sub]: value } }),
  };
}

/**
 * Every setting the panel shows, with what it is worth untouched, in the
 * order the settings pages draw them.
 *
 * One field of `TerminalConfig` is deliberately **not** here, and the coverage
 * test knows it by name: `windowZoom`, the Terminal window's Ctrl+wheel zoom.
 * It is state the window keeps for itself, not a choice made in the settings
 * (ticket #64 took its control off the panel), so it must not count as
 * "changed" nor be put back by a group reset.
 */
export const TERMINAL_SETTINGS = {
  // === Terminal › Shell & sessions ========================================
  integratedShell: { group: 'shell', fallback: undefined },
  shellIntegration: { group: 'shell', fallback: FROM_RUST },

  confirmCloseRunning: { group: 'sessions', fallback: FROM_RUST },
  restoreSessions: { group: 'sessions', fallback: FROM_RUST },
  restoreScrollback: { group: 'sessions', fallback: FROM_RUST },
  restoreScrollbackLines: { group: 'sessions', fallback: FROM_RUST },

  openProcessesIn: { group: 'targets', fallback: FROM_RUST },
  openDevSessionsIn: { group: 'targets', fallback: FROM_RUST },

  // === Terminal › Text =====================================================
  fontFamily: { group: 'text', fallback: undefined },
  fontSize: { group: 'text', fallback: DEFAULT_FONT_SIZE },
  // The one default that is not a constant: the browser renderer needs a line
  // box of exactly 1 or powerline separators show a hairline between rows.
  // Mirrors `defaultLineHeight` in `lib/terminalSessions.ts`.
  lineHeight: {
    group: 'text',
    fallback: (cfg: TerminalConfigLike) => ((cfg?.renderer ?? 'canvas') === 'dom' ? 1 : 1.2),
  },
  fontWeight: { group: 'text', fallback: 400 },
  fontWeightBold: { group: 'text', fallback: 700 },
  letterSpacing: { group: 'text', fallback: undefined },
  ligatures: { group: 'text', fallback: FROM_RUST },
  renderer: { group: 'text', fallback: FROM_RUST },

  minimumContrastRatio: { group: 'accessibility', fallback: FROM_RUST },
  screenReaderMode: { group: 'accessibility', fallback: FROM_RUST },

  // === Terminal › Theme & window ===========================================
  themeDark: { group: 'theme', fallback: 'dark-modern' },
  themeLight: { group: 'theme', fallback: 'light-modern' },
  themeFollowsApp: { group: 'theme', fallback: FROM_RUST },
  dockTheme: { group: 'theme', fallback: 'app' },

  cursorStyle: { group: 'cursor', fallback: FROM_RUST },
  cursorBlink: { group: 'cursor', fallback: FROM_RUST },
  cursorInactiveStyle: { group: 'cursor', fallback: FROM_RUST },
  padding: { group: 'cursor', fallback: FROM_RUST },
  themeTerminalLook: { group: 'cursor', fallback: 'theme' },
  selectionColor: { group: 'cursor', fallback: undefined },

  windowOpacity: { group: 'window', fallback: FROM_RUST },
  interfaceSize: { group: 'window', fallback: 100 },
  themeWindowLook: { group: 'window', fallback: 'theme' },
  windowEffect: { group: 'window', fallback: FROM_RUST },
  chromeOpacity: { group: 'window', fallback: FROM_RUST },
  chromeBlur: { group: 'window', fallback: FROM_RUST },
  chromeMaterial: { group: 'window', fallback: 'blur' },

  themeWallpaperLook: { group: 'wallpaper', fallback: undefined },
  wallpaperScale: { group: 'wallpaper', fallback: undefined },
  wallpaperArea: { group: 'wallpaper', fallback: undefined },
  wallpaperOpacity: { group: 'wallpaper', fallback: undefined },
  wallpaperBlur: { group: 'wallpaper', fallback: undefined },
  wallpaperDim: { group: 'wallpaper', fallback: FROM_RUST },
  wallpaperVideoSound: { group: 'wallpaper', fallback: false },
  wallpaperVideoVolume: { group: 'wallpaper', fallback: 50 },
  wallpaperFit: { group: 'wallpaper', fallback: undefined },

  // === Terminal › Blocks ===================================================
  blocks: { group: 'blocks', fallback: FROM_RUST },
  blockLayout: { group: 'blocks', fallback: FROM_RUST },
  blockSpacing: { group: 'blocks', fallback: FROM_RUST },
  blockDividers: { group: 'blocks', fallback: FROM_RUST },
  blockActions: { group: 'blocks', fallback: FROM_RUST },
  blockFailedWash: { group: 'blocks', fallback: FROM_RUST },
  blockStickyHeader: { group: 'blocks', fallback: FROM_RUST },
  blockGutter: { group: 'blocks', fallback: FROM_RUST },
  blockCards: { group: 'blocks', fallback: FROM_RUST },
  blockJumpToBottom: { group: 'blocks', fallback: FROM_RUST },

  // === Terminal › Input & completion =======================================
  inlineSuggestions: { group: 'completion', fallback: FROM_RUST },
  suggestionsFromOutput: { group: 'completion', fallback: FROM_RUST },
  suggestionConfidence: { group: 'completion', fallback: FROM_RUST },
  completionMenu: { group: 'completion', fallback: FROM_RUST },
  completionSpecs: { group: 'completion', fallback: FROM_RUST },
  completionContext: { group: 'completion', fallback: FROM_RUST },

  inputPosition: { group: 'inputLine', fallback: FROM_RUST },
  inputEditor: { group: 'inputLine', fallback: FROM_RUST },
  inputEditorHandoff: { group: 'inputLine', fallback: FROM_RUST },

  // === Terminal › Keyboard & mouse =========================================
  shiftEnter: { group: 'keys', fallback: FROM_RUST },
  macOptionAsMeta: { group: 'keys', fallback: FROM_RUST },
  ctrlTabBehavior: { group: 'keys', fallback: FROM_RUST },

  copyOnSelect: { group: 'mouse', fallback: FROM_RUST },
  smoothScrollDuration: { group: 'mouse', fallback: FROM_RUST },
  filePathLinks: { group: 'mouse', fallback: FROM_RUST },
  linkTooltip: { group: 'mouse', fallback: FROM_RUST },

  osc52: { group: 'programs', fallback: FROM_RUST },
  kittyGraphics: { group: 'programs', fallback: FROM_RUST },

  // === Terminal › Tabs =====================================================
  tabsPlacement: { group: 'tabs', fallback: FROM_RUST },
  followProjectOnCd: { group: 'tabs', fallback: FROM_RUST },
  themeTabsLook: { group: 'tabLook', fallback: 'theme' },
  tabCurrentMaterial: { group: 'tabLook', fallback: undefined },
  tabCurrentColor: { group: 'tabLook', fallback: undefined },
  tabCurrentOpacity: { group: 'tabLook', fallback: undefined },
  tabCurrentBlur: { group: 'tabLook', fallback: undefined },
  tabOtherMaterial: { group: 'tabLook', fallback: undefined },
  tabOtherColor: { group: 'tabLook', fallback: undefined },
  tabOtherOpacity: { group: 'tabLook', fallback: undefined },
  tabOtherBlur: { group: 'tabLook', fallback: undefined },
  tabCustomColors: { group: 'tabLook', fallback: [] },
  'tabDisplay.cwd': tabDisplayMeta('cwd'),
  'tabDisplay.command': tabDisplayMeta('command'),
  'tabDisplay.status': tabDisplayMeta('status'),
  'tabDisplay.agent': tabDisplayMeta('agent'),
  'tabDisplay.agentActivity': tabDisplayMeta('agentActivity'),
  'tabDisplay.colorBar': tabDisplayMeta('colorBar'),
  'tabDisplay.index': tabDisplayMeta('index'),

  // === Terminal › History ==================================================
  scrollbackLines: { group: 'scrollback', fallback: FROM_RUST },
  historyMaxMb: { group: 'history', fallback: FROM_RUST },
  redactSecrets: { group: 'history', fallback: FROM_RUST },

  // === Terminal › Shortcuts ================================================
  keybindings: { group: 'keybindings', fallback: FROM_RUST },

  // === Terminal › External terminal ========================================
  preset: { group: 'external', fallback: FROM_RUST },
  customPath: { group: 'external', fallback: FROM_RUST },
  customArgs: { group: 'external', fallback: FROM_RUST },

  // === Notifications =======================================================
  notifyWhen: { group: 'notifications', fallback: 'failed' },
  longCommandSeconds: { group: 'notifications', fallback: FROM_RUST },
  // The built-in list *is* the default, and the card lets it be edited back
  // to exactly that. Reading a verbatim copy as `undefined` keeps the marker
  // off a list that only looks changed.
  notifyMutedCommands: {
    group: 'notifications',
    fallback: undefined,
    read: (cfg: TerminalConfigLike) =>
      cfg?.notifyMutedCommands && !sameSettingValue(cfg.notifyMutedCommands, DEFAULT_MUTED_COMMANDS)
        ? cfg.notifyMutedCommands
        : undefined,
  },

  agentNotifyNeedsYou: { group: 'agentNotify', fallback: FROM_RUST },
  agentNotifyDone: { group: 'agentNotify', fallback: FROM_RUST },

  notifyStyle: { group: 'delivery', fallback: 'both' },
  // One switch on screen, two fields in the file: commands and agents each
  // keep their own, so an older file that set them apart still reads right.
  notifyOnlyWhenHidden: { group: 'delivery', fallback: FROM_RUST },
  agentNotifyOnlyWhenHidden: { group: 'delivery', fallback: FROM_RUST },
  agentNotifyPosition: { group: 'delivery', fallback: FROM_RUST },
  toastOpacity: { group: 'delivery', fallback: 100 },
  toastMaterial: { group: 'delivery', fallback: 'blur' },
  toastBlur: { group: 'delivery', fallback: 12 },

  bell: { group: 'bell', fallback: FROM_RUST },

  // === Agents ==============================================================
  agentDefaultMode: { group: 'agentNew', fallback: 'tui' },
  agentLaunchCommand: { group: 'agentNew', fallback: FROM_RUST },
  agentGuiCommand: { group: 'agentNew', fallback: 'claude' },
  agentGuiPermissionMode: { group: 'agentNew', fallback: undefined },
  agentGuiTaskList: { group: 'agentNew', fallback: true },
  agentGuiPromptSuggestions: { group: 'agentNew', fallback: true },
  voiceInput: { group: 'agentVoice', fallback: 'off' },
  voiceLanguage: { group: 'agentVoice', fallback: undefined },
  voiceOutput: { group: 'agentVoice', fallback: 'system' },
  voiceOutputFrench: { group: 'agentVoice', fallback: undefined },
  voiceOutputEnglish: { group: 'agentVoice', fallback: undefined },
  voiceOutputRate: { group: 'agentVoice', fallback: 100 },
  voiceOutputAuto: { group: 'agentVoice', fallback: false },
  voiceLocalModel: { group: 'agentVoice', fallback: undefined },
  voiceRealtimeModel: { group: 'agentVoice', fallback: undefined },
  voiceOfflineModel: { group: 'agentVoice', fallback: undefined },
  voicePreview: { group: 'agentVoice', fallback: 'web' },
  voiceBackgroundPasses: { group: 'agentVoice', fallback: true },
  voiceLocalProcessor: { group: 'agentVoice', fallback: 'auto' },
  voiceLocalUnloadMinutes: { group: 'agentVoice', fallback: 10 },
  voiceLocalReplacements: { group: 'agentVoice', fallback: undefined },
  voiceCleanup: { group: 'agentVoice', fallback: false },
  voiceCleanupPreview: { group: 'agentVoice', fallback: true },
  voiceTagDictated: { group: 'agentVoice', fallback: true },
  voiceTagDisplay: { group: 'agentVoice', fallback: 'highlight' },
  voiceVersions: { group: 'agentVoice', fallback: true },
  voiceCleanupModel: { group: 'agentVoice', fallback: 'haiku' },
  voiceCleanupInstructions: { group: 'agentVoice', fallback: undefined },
  voiceContext: { group: 'agentVoice', fallback: undefined },
  voiceVocabulary: { group: 'agentVoice', fallback: undefined },

  agentViewBackground: { group: 'agentView', fallback: 'terminal' },
  agentViewFont: { group: 'agentView', fallback: 'interface' },
  agentViewScale: { group: 'agentView', fallback: 100 },
  agentViewWidth: { group: 'agentView', fallback: 'wide' },
  agentViewLineHeight: { group: 'agentView', fallback: 'normal' },
  agentViewBubbleColor: { group: 'agentViewColors', fallback: undefined },
  agentViewBubbleOpacity: { group: 'agentViewColors', fallback: 100 },
  agentViewCodeColor: { group: 'agentViewColors', fallback: undefined },
  agentViewCodeOpacity: { group: 'agentViewColors', fallback: 100 },
  agentViewTableColor: { group: 'agentViewColors', fallback: undefined },
  agentViewTableOpacity: { group: 'agentViewColors', fallback: 100 },
  agentViewCardColor: { group: 'agentViewColors', fallback: undefined },
  agentViewCardOpacity: { group: 'agentViewColors', fallback: 75 },
  agentViewComposerColor: { group: 'agentViewColors', fallback: undefined },
  agentViewComposerOpacity: { group: 'agentViewColors', fallback: 100 },
  agentViewPanelColor: { group: 'agentViewColors', fallback: undefined },
  agentViewPanelOpacity: { group: 'agentViewColors', fallback: 40 },
  agentViewSurfaceBlur: { group: 'agentViewColors', fallback: 0 },
  themeAgentViewLook: { group: 'agentViewColors', fallback: 'theme' },
  agentViewBubbleMaterial: { group: 'agentViewColors', fallback: undefined },
  agentViewBubbleBlur: { group: 'agentViewColors', fallback: undefined },
  agentViewCodeMaterial: { group: 'agentViewColors', fallback: undefined },
  agentViewCodeBlur: { group: 'agentViewColors', fallback: undefined },
  agentViewTableMaterial: { group: 'agentViewColors', fallback: undefined },
  agentViewTableBlur: { group: 'agentViewColors', fallback: undefined },
  agentViewCardMaterial: { group: 'agentViewColors', fallback: undefined },
  agentViewCardBlur: { group: 'agentViewColors', fallback: undefined },
  agentViewComposerMaterial: { group: 'agentViewColors', fallback: undefined },
  agentViewComposerBlur: { group: 'agentViewColors', fallback: undefined },
  agentViewPanelMaterial: { group: 'agentViewColors', fallback: undefined },
  agentViewPanelBlur: { group: 'agentViewColors', fallback: undefined },
  agentViewStatusBar: { group: 'agentView', fallback: true },
  agentViewWrapCode: { group: 'agentView', fallback: true },
  agentViewFileIcons: { group: 'agentView', fallback: true },
  agentAutocorrect: { group: 'agentView', fallback: false },
  agentViewStatusItems: { group: 'agentView', fallback: ['context', 'model', 'effort', 'mode'] },

  agentPromptBar: { group: 'agentPrompt', fallback: FROM_RUST },
  agentStatusBar: { group: 'agentPrompt', fallback: FROM_RUST },
  agentPromptColor: { group: 'agentPrompt', fallback: undefined },
  agentPromptOpacity: { group: 'agentPrompt', fallback: FROM_RUST },
  agentPromptMaterial: { group: 'agentPrompt', fallback: 'blur' },
  agentPromptBlur: { group: 'agentPrompt', fallback: 8 },

  agentModeHidesTabs: { group: 'grid', fallback: FROM_RUST },
  gridTilesInteractive: { group: 'grid', fallback: FROM_RUST },
  gridTilesKeepSize: { group: 'grid', fallback: FROM_RUST },
  gridTileTextScale: { group: 'grid', fallback: FROM_RUST },
  gridTileInfo: { group: 'grid', fallback: FROM_RUST },

  agentColorWorking: { group: 'agentColors', fallback: DEFAULT_AGENT_COLORS.working },
  agentColorNeedsYou: { group: 'agentColors', fallback: DEFAULT_AGENT_COLORS.needsYou },
  agentColorDone: { group: 'agentColors', fallback: DEFAULT_AGENT_COLORS.done },
  agentColorIdle: { group: 'agentColors', fallback: DEFAULT_AGENT_COLORS.idle },
} satisfies Record<string, SettingMeta>;

export type TerminalSettingKey = keyof typeof TERMINAL_SETTINGS;

/** Fields of `TerminalConfig` that are deliberately not marked. See above. */
export const UNMARKED_TERMINAL_FIELDS = ['windowZoom'] as const;

/**
 * Compile-time guard: **every** field of `TerminalConfig` is either marked or
 * listed as deliberately unmarked.
 *
 * This is the check that keeps the next setting honest. Add a field to
 * `TerminalConfig` and forget the table, and `bunx tsc -b` fails right here
 * naming it - rather than the panel silently growing one more control that
 * can never say it was changed, which is the whole complaint ticket #39 came
 * from. `tabDisplay` is excluded because its six sub-fields are marked one by
 * one instead.
 */
type UnmarkedField = (typeof UNMARKED_TERMINAL_FIELDS)[number];
type MarkedField = Extract<TerminalSettingKey, keyof TerminalConfig>;
type UncoveredField = Exclude<keyof TerminalConfig, MarkedField | UnmarkedField | 'tabDisplay'>;
type AssertNoUncoveredField<T extends never> = T;
export type _EverySettingIsAccountedFor = AssertNoUncoveredField<UncoveredField>;

const ALL_KEYS = Object.keys(TERMINAL_SETTINGS) as TerminalSettingKey[];

/** Every setting in a group, in table order. */
export const GROUP_KEYS: Record<GroupId, TerminalSettingKey[]> = (() => {
  const out = {} as Record<GroupId, TerminalSettingKey[]>;
  for (const group of Object.keys(GROUP_CARD) as GroupId[]) out[group] = [];
  for (const key of ALL_KEYS) out[TERMINAL_SETTINGS[key].group].push(key);
  return out;
})();

/** Every setting on a page, in table order. */
export const CARD_KEYS: Record<CardId, TerminalSettingKey[]> = (() => {
  const out = {} as Record<CardId, TerminalSettingKey[]>;
  for (const card of Object.values(GROUP_CARD)) out[card] = [];
  for (const key of ALL_KEYS) out[GROUP_CARD[TERMINAL_SETTINGS[key].group]].push(key);
  return out;
})();

/** The groups on a page, in table order. */
export const CARD_GROUPS: Record<CardId, GroupId[]> = (() => {
  const out = {} as Record<CardId, GroupId[]>;
  for (const [group, card] of Object.entries(GROUP_CARD) as [GroupId, CardId][]) (out[card] ??= []).push(group);
  return out;
})();

// ---------------------------------------------------------------------------
// Reading the table
// ---------------------------------------------------------------------------

/**
 * What this setting is worth when nobody has touched it.
 *
 * For a [`FROM_RUST`] setting before the backend has answered there is no
 * honest answer, and this returns `undefined` — which reads as "nothing
 * stored". Callers must gate on [`isSettingModified`], which knows the
 * difference; every caller in the panel already does.
 */
export function settingDefault(key: TerminalSettingKey, cfg?: TerminalConfigLike): SettingValue {
  const meta: SettingMeta = TERMINAL_SETTINGS[key];
  if (meta.fallback === FROM_RUST) return rustDefault(key);
  return typeof meta.fallback === 'function' ? meta.fallback(cfg) : meta.fallback;
}

/** What it is worth right now — `undefined` when nothing is stored. */
export function settingValue(cfg: TerminalConfigLike, key: TerminalSettingKey): SettingValue {
  const meta: SettingMeta = TERMINAL_SETTINGS[key];
  if (meta.read) return meta.read(cfg);
  return (cfg as Record<string, SettingValue> | null | undefined)?.[key];
}

/**
 * Is this setting away from its default?
 *
 * Note what this deliberately does *not* ask: whether the key is present in
 * `settings.json`. Sixty-eight of them are, because serde writes every
 * non-`Option` field out — so "is it written down" answers yes for almost
 * everything and means nothing. Only the value counts.
 *
 * And it answers **no** for a [`FROM_RUST`] setting until the backend has
 * said what its default is. That window is short — the app store fetches the
 * defaults in the same `Promise.all` as `settings.json`, so the panel has both
 * or neither — but "I do not know" must not come out as "changed": a marker
 * that appears a frame late is invisible, one that appears on a value nobody
 * touched is a lie, and a group reset built on it would overwrite real
 * settings with `undefined`.
 */
export function isSettingModified(cfg: TerminalConfigLike, key: TerminalSettingKey): boolean {
  if (!cfg) return false;
  if (TERMINAL_SETTINGS[key].fallback === FROM_RUST && rustDefaults === null) return false;
  const value = settingValue(cfg, key);
  // Nothing stored: the setting *is* its default, whatever that default is.
  // This is the case for every `Option` field serde never wrote, and for the
  // whole config for the frame before `settings.json` has been read.
  if (isAbsent(value)) return false;
  return !sameSettingValue(value, settingDefault(key, cfg));
}

/** Those of `keys` that are away from their default, in table order. */
export function modifiedSettings(cfg: TerminalConfigLike, keys: readonly TerminalSettingKey[]): TerminalSettingKey[] {
  return keys.filter((key) => isSettingModified(cfg, key));
}

/** How many of `keys` are away from their default. */
export function modifiedCount(cfg: TerminalConfigLike, keys: readonly TerminalSettingKey[]): number {
  return modifiedSettings(cfg, keys).length;
}

// ---------------------------------------------------------------------------
// Putting one back
// ---------------------------------------------------------------------------

/**
 * The patch that puts `keys` back to their defaults.
 *
 * Settings already at their default contribute nothing, so the patch is
 * exactly the set of changes — which is what makes the confirmation honest
 * and the undo below exact.
 *
 * A default of `undefined` is written as `undefined` rather than deleted:
 * `JSON.stringify` drops it on the way to `settings.json`, serde fills the
 * field back in on the way out, and every reader already falls back. The
 * nested keys (`tabDisplay.*`) carry their own `reset` in the table.
 */
export function resetPatch(cfg: TerminalConfigLike, keys: readonly TerminalSettingKey[]): Partial<TerminalConfig> {
  let patch: Partial<TerminalConfig> = {};
  for (const key of modifiedSettings(cfg, keys)) {
    const meta: SettingMeta = TERMINAL_SETTINGS[key];
    const value = settingDefault(key, cfg);
    // `{ ...cfg, ...patch }`: a group reset touching two `tabDisplay`
    // sub-fields must build on the sub-field the previous step just set.
    const step = meta.reset
      ? meta.reset({ ...cfg, ...patch }, value)
      : ({ [key]: value } as Partial<TerminalConfig>);
    patch = { ...patch, ...step };
  }
  return patch;
}

/**
 * The patch that puts back exactly what `keys` hold right now — the undo of
 * `resetPatch`, captured before it is applied.
 */
export function restorePatch(cfg: TerminalConfigLike, keys: readonly TerminalSettingKey[]): Partial<TerminalConfig> {
  let patch: Partial<TerminalConfig> = {};
  for (const key of keys) {
    const meta: SettingMeta = TERMINAL_SETTINGS[key];
    const step = meta.reset
      ? restoreStep(cfg, key, meta)
      : ({ [key]: settingValue(cfg, key) } as Partial<TerminalConfig>);
    patch = { ...patch, ...step };
  }
  return patch;
}

/**
 * Undo for a key with a custom reset (the `tabDisplay.*` sub-fields): replay
 * the reset's own shape with the current value instead of the default.
 */
function restoreStep(cfg: TerminalConfigLike, key: TerminalSettingKey, meta: SettingMeta): Partial<TerminalConfig> {
  return meta.reset ? meta.reset(cfg, settingValue(cfg, key)) : {};
}

// ---------------------------------------------------------------------------
// Saying what would change
// ---------------------------------------------------------------------------

export interface SettingChange {
  readonly key: TerminalSettingKey;
  readonly label: string;
  readonly from: string;
  readonly to: string;
}

/** Short name of a setting, for the "this will change" list of a group reset (in the current language). */
export function settingLabel(key: TerminalSettingKey): string {
  return msg().settings.terminal.labels[key];
}

/** A number, a flag or a name as the confirmation should print it. */
export function formatSettingValue(value: SettingValue): string {
  const v = msg().settings.terminal.values;
  if (value === undefined || value === null || value === '') return v.default;
  if (typeof value === 'boolean') return value ? v.on : v.off;
  if (typeof value === 'number') return v.number(value);
  if (Array.isArray(value)) return value.length === 0 ? v.empty : v.entries(value.length);
  if (typeof value === 'object') {
    const size = Object.keys(value).length;
    return size === 0 ? v.none : v.changed(size);
  }
  return String(value);
}

/** Every change a reset of `keys` would make, named — what the dialog lists. */
export function settingChanges(cfg: TerminalConfigLike, keys: readonly TerminalSettingKey[]): SettingChange[] {
  return modifiedSettings(cfg, keys).map((key) => ({
    key,
    label: settingLabel(key),
    from: formatSettingValue(settingValue(cfg, key)),
    to: formatSettingValue(settingDefault(key, cfg)),
  }));
}
