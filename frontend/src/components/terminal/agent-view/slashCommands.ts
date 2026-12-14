/**
 * The `/` list of the agent view's composer (ticket CORT-62).
 *
 * Every command Claude Code announces (`initialize`: built-ins, skills,
 * plugins, your own commands) is listed, with what it does. Typed and sent,
 * a command runs as in the terminal — `/compact`, `/init`, `/review`… The
 * ones that are an interactive screen in the TUI (`/mcp`, `/model`,
 * `/effort`, `/context`…) open the view's own panel instead: in stream-json
 * mode Claude Code can only print them as text.
 *
 * Pure, tested in `slashCommands.test.ts`.
 */
import { msg, type Messages } from '../../../i18n/index.ts';

export type NativePanel =
  | 'mcp'
  | 'model'
  | 'effort'
  | 'context'
  | 'skills'
  | 'plugins'
  | 'agents'
  | 'usage'
  | 'memory'
  | 'permissions'
  | 'hooks'
  | 'config'
  | 'fast'
  | 'resume'
  | 'remote'
  | 'chrome'
  | 'account'
  | 'help'
  | 'rewind'
  | 'btw';

type NativeKey = keyof Messages['agentPanels']['slash']['native'];

/** A panel's command; its description is read when shown, in the current language. */
function native(name: string, panel: NativePanel, key: NativeKey = panel as NativeKey) {
  return {
    name,
    panel,
    get description() {
      return msg().agentPanels.slash.native[key];
    },
  };
}

export interface SlashItem {
  name: string;
  description: string;
  argumentHint: string;
  /** Opens a panel of the view instead of being sent. */
  panel: NativePanel | null;
  /** Done by the view (`VIEW_ACTIONS`), or in Claude Code's terminal (`TERMINAL_COMMANDS`). */
  run?: 'action' | 'terminal';
}

/** The commands the view answers with a panel, and what they show (read in the current language). */
export const NATIVE_COMMANDS: readonly { name: string; panel: NativePanel; readonly description: string }[] = [
  native('mcp', 'mcp'),
  native('model', 'model'),
  native('effort', 'effort'),
  native('context', 'context'),
  native('skills', 'skills'),
  native('plugins', 'plugins'),
  native('agents', 'agents'),
  native('usage', 'usage'),
  native('cost', 'usage', 'cost'),
  native('memory', 'memory'),
  native('permissions', 'permissions'),
  native('hooks', 'hooks'),
  native('config', 'config'),
  native('fast', 'fast'),
  native('btw', 'btw'),
  native('resume', 'resume'),
  native('remote-control', 'remote'),
  native('rc', 'remote'),
  native('chrome', 'chrome'),
  // Claude Code's sign-in screens: in this mode it answers "isn't available".
  native('login', 'account', 'login'),
  native('logout', 'account', 'logout'),
  native('status', 'account', 'status'),
  native('help', 'help'),
  native('rewind', 'rewind'),
  native('checkpoint', 'rewind'),
];

/** The panels a typed line may give an argument to (`/resume favorites`): it fills the panel's search. */
const PANELS_WITH_ARGUMENT: ReadonlySet<NativePanel> = new Set(['resume', 'remote']);

/** The panel a typed line opens (`/mcp`, `/model ` …), or null when it is sent. */
export function panelOf(text: string): NativePanel | null {
  const m = /^\/([\w:-]+)\s*$/.exec(text.trim());
  if (!m) return null;
  return NATIVE_COMMANDS.find((c) => c.name === m[1].toLowerCase())?.panel ?? null;
}

/**
 * The panel a typed line opens, with what follows the command when that
 * panel takes it (`/resume favorites` → the resume list, searched); null
 * when the line is sent.
 */
export function panelCommand(text: string): { panel: NativePanel; arg: string } | null {
  const bare = panelOf(text);
  if (bare) return { panel: bare, arg: '' };
  const m = /^\/([\w:-]+)\s+(.+)$/s.exec(text.trim());
  if (!m) return null;
  const panel = NATIVE_COMMANDS.find((c) => c.name === m[1].toLowerCase())?.panel;
  return panel && PANELS_WITH_ARGUMENT.has(panel) ? { panel, arg: m[2].trim() } : null;
}

/**
 * Claude Code's commands that, driven by a program, it answers with "/x isn't
 * available in this environment", and that the view does itself instead.
 */
export type ViewAction = 'export' | 'copy' | 'plan' | 'exit' | 'tasks' | 'add-dir' | 'release-notes' | 'feedback';
type ActionKey = keyof Messages['agentPanels']['slash']['actions'];

function action(name: string, run: ViewAction, key: ActionKey, hint?: 'planHint' | 'addDirHint' | 'copyHint') {
  return {
    name,
    action: run,
    get description() {
      return msg().agentPanels.slash.actions[key];
    },
    get argumentHint() {
      return hint ? msg().agentPanels.slash.actions[hint] : '';
    },
  };
}

export const VIEW_ACTIONS: readonly { name: string; action: ViewAction; readonly description: string; readonly argumentHint: string }[] = [
  action('export', 'export', 'export'),
  action('copy', 'copy', 'copy', 'copyHint'),
  action('plan', 'plan', 'plan', 'planHint'),
  action('add-dir', 'add-dir', 'addDir', 'addDirHint'),
  action('tasks', 'tasks', 'tasks'),
  action('bashes', 'tasks', 'tasks'),
  action('todos', 'tasks', 'tasks'),
  action('exit', 'exit', 'exit'),
  action('quit', 'exit', 'exit'),
  action('release-notes', 'release-notes', 'releaseNotes'),
  action('feedback', 'feedback', 'feedback'),
  action('bug', 'feedback', 'feedback'),
];

/**
 * Screens that only exist in Claude Code's terminal (its own settings, its
 * editor mode, its installers…): run there — the pane switches to Claude
 * Code's terminal on this same conversation, and the command is typed in it.
 * Claude Code names more of them itself (`terminal_slash_commands`).
 */
type TerminalKey = keyof Messages['agentPanels']['slash']['terminal'];
function terminal(name: string, key: TerminalKey) {
  return {
    name,
    get description() {
      return msg().agentPanels.slash.terminal[key];
    },
  };
}
export const TERMINAL_COMMANDS: readonly { name: string; readonly description: string }[] = [
  terminal('theme', 'theme'),
  terminal('vim', 'vim'),
  terminal('statusline', 'statusline'),
  terminal('terminal-setup', 'terminalSetup'),
  terminal('keybindings', 'keybindings'),
  terminal('ide', 'ide'),
  terminal('doctor', 'doctor'),
  terminal('privacy-settings', 'privacySettings'),
  terminal('upgrade', 'upgrade'),
  terminal('extra-usage', 'extraUsage'),
  terminal('sandbox', 'sandbox'),
  terminal('install-github-app', 'installGithubApp'),
  terminal('install-slack-app', 'installSlackApp'),
  terminal('stickers', 'stickers'),
  terminal('mobile', 'mobile'),
  terminal('color', 'color'),
  terminal('focus', 'focus'),
  terminal('reload-plugins', 'reloadPlugins'),
];

/** What a typed line asks the view to do instead of sending it. */
export type ViewCommand =
  | { kind: 'panel'; panel: NativePanel; arg: string }
  | { kind: 'action'; action: ViewAction; arg: string }
  | { kind: 'terminal'; name: string; arg: string };

/**
 * What a typed `/command` is for the view: one of its panels, one of its
 * actions, a screen of Claude Code's terminal — or null: it is sent.
 * `agentNames`: the commands Claude Code runs in this mode (its `init`), so
 * that a skill or a command of yours with a terminal screen's name is sent;
 * `terminalNames`: those it says only its terminal has.
 */
export function viewCommand(text: string, agentNames: readonly string[] = [], terminalNames: readonly string[] = []): ViewCommand | null {
  const panel = panelCommand(text);
  if (panel) return { kind: 'panel', ...panel };
  const m = /^\/([\w:-]+)(?:\s+([\s\S]*))?$/.exec(text.trim());
  if (!m) return null;
  const name = m[1].toLowerCase();
  const arg = (m[2] ?? '').trim();
  const act = VIEW_ACTIONS.find((a) => a.name === name);
  if (act) return { kind: 'action', action: act.action, arg };
  if (terminalNames.includes(name)) return { kind: 'terminal', name, arg };
  if (TERMINAL_COMMANDS.some((c) => c.name === name) && !agentNames.includes(name)) return { kind: 'terminal', name, arg };
  return null;
}

/**
 * The command Claude Code refused in this mode: "/vim isn't available in this
 * environment." — for a button that runs it in its terminal.
 */
export function unavailableCommand(text: string): string | null {
  return /^\/([\w:-]+) isn['’]t available in this environment\.?$/.exec(text.trim())?.[1] ?? null;
}

/**
 * Claude Code's own commands that run in this mode (sent as typed). Its
 * announced lists can leave some out — a version announcing `/compact` in
 * one list and not the other, or in neither, while it runs it all the same.
 */
export const BUILTIN_COMMANDS: readonly { name: string; readonly description: string; readonly argumentHint?: string }[] = [
  {
    name: 'compact',
    get description() {
      return msg().agentPanels.slash.builtin.compact;
    },
    get argumentHint() {
      return msg().agentPanels.slash.builtin.compactHint;
    },
  },
  {
    name: 'clear',
    get description() {
      return msg().agentPanels.slash.builtin.clear;
    },
  },
  {
    name: 'init',
    get description() {
      return msg().agentPanels.slash.builtin.init;
    },
  },
];

/**
 * Every command: the view's panels first, then the agent's — the commands
 * `initialize` gives (with their descriptions), the names its `init` message
 * lists that are not among them, and Claude Code's own commands that run
 * here if neither had them. Deduplicated.
 */
export function allCommands(
  agent: readonly { name: string; description?: string; argumentHint?: string }[],
  names: readonly string[] = [],
  terminalNames: readonly string[] = []
): SlashItem[] {
  // Descriptions read when shown: the list follows a change of language.
  const items: SlashItem[] = NATIVE_COMMANDS.map((c) => ({
    name: c.name,
    get description() {
      return c.description;
    },
    argumentHint: '',
    panel: c.panel,
  }));
  // The view's own actions, then the terminal's screens — Claude Code's
  // own word first (`terminalNames`): such a command it announces runs there.
  for (const a of VIEW_ACTIONS) {
    items.push({
      name: a.name,
      get description() {
        return a.description;
      },
      get argumentHint() {
        return a.argumentHint;
      },
      panel: null,
      run: 'action',
    });
  }
  const terminalList = new Map(TERMINAL_COMMANDS.map((c) => [c.name, c]));
  const announced = new Set([...agent.map((c) => c.name), ...names]);
  const onTerminal = [
    ...terminalNames,
    ...TERMINAL_COMMANDS.map((c) => c.name).filter((n) => !announced.has(n) && !terminalNames.includes(n)),
  ];
  for (const name of onTerminal) {
    const own = terminalList.get(name) ?? agent.find((c) => c.name === name);
    items.push({
      name,
      get description() {
        return own?.description ?? '';
      },
      argumentHint: '',
      panel: null,
      run: 'terminal',
    });
  }
  const seen = new Set(items.map((i) => i.name));
  const add = (c: { name: string; description?: string; argumentHint?: string }) => {
    if (seen.has(c.name)) return;
    seen.add(c.name);
    items.push({
      name: c.name,
      get description() {
        return c.description ?? '';
      },
      get argumentHint() {
        return c.argumentHint ?? '';
      },
      panel: null,
    });
  };
  agent.forEach(add);
  const builtins = new Map(BUILTIN_COMMANDS.map((c) => [c.name, c]));
  names.forEach((name) => add(builtins.get(name) ?? { name }));
  BUILTIN_COMMANDS.forEach(add);
  return items;
}

/**
 * The commands matching what follows the `/`: names starting with it first,
 * then names containing it, then descriptions containing it. All of them —
 * the list scrolls.
 */
export function matchCommands(query: string, items: readonly SlashItem[]): SlashItem[] {
  const q = query.toLowerCase();
  if (!q) return [...items];
  const starts: SlashItem[] = [];
  const contains: SlashItem[] = [];
  const described: SlashItem[] = [];
  for (const it of items) {
    const name = it.name.toLowerCase();
    if (name.startsWith(q)) starts.push(it);
    else if (name.includes(q)) contains.push(it);
    else if (it.description.toLowerCase().includes(q)) described.push(it);
  }
  return [...starts, ...contains, ...described];
}
