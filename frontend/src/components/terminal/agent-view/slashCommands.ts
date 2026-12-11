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
  | 'btw';

type NativeKey = keyof Messages['agentPanels']['slash']['native'];

/** A panel's command; its description is read when shown, in the current language. */
function native(name: string, panel: NativePanel, key: NativeKey = panel) {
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
  names: readonly string[] = []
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
