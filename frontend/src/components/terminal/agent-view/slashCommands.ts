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
  | 'btw';

export interface SlashItem {
  name: string;
  description: string;
  argumentHint: string;
  /** Opens a panel of the view instead of being sent. */
  panel: NativePanel | null;
}

/** The commands the view answers with a panel, and what they show. */
export const NATIVE_COMMANDS: readonly { name: string; panel: NativePanel; description: string }[] = [
  { name: 'mcp', panel: 'mcp', description: 'Connectors (MCP servers): their state, reconnect, turn on or off' },
  { name: 'model', panel: 'model', description: 'Choose the model of this session' },
  { name: 'effort', panel: 'effort', description: 'How hard Claude thinks: low to max' },
  { name: 'context', panel: 'context', description: 'What fills the context window' },
  { name: 'skills', panel: 'skills', description: 'The skills Claude can use' },
  { name: 'plugins', panel: 'plugins', description: 'Plugins: what is loaded, reload them' },
  { name: 'agents', panel: 'agents', description: 'The sub-agents Claude can start' },
  { name: 'usage', panel: 'usage', description: 'What this session cost, and your plan usage' },
  { name: 'cost', panel: 'usage', description: 'What this session cost' },
  { name: 'memory', panel: 'memory', description: 'The CLAUDE.md files Claude reads: open, edit' },
  { name: 'permissions', panel: 'permissions', description: 'Permission rules (allow, ask, deny) and where they come from' },
  { name: 'hooks', panel: 'hooks', description: 'The hooks that run, by event' },
  { name: 'config', panel: 'config', description: 'The settings this session runs with' },
  { name: 'fast', panel: 'fast', description: 'Fast mode: faster answers from the same model' },
  { name: 'btw', panel: 'btw', description: 'A side chat: ask something without sending Claude off course' },
  { name: 'resume', panel: 'resume', description: 'Resume an earlier conversation' },
  { name: 'remote-control', panel: 'remote', description: 'Remote Control: continue this session from claude.ai/code or the Claude app' },
  { name: 'rc', panel: 'remote', description: 'Remote Control: continue this session from claude.ai/code or the Claude app' },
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
export const BUILTIN_COMMANDS: readonly { name: string; description: string; argumentHint?: string }[] = [
  { name: 'compact', description: 'Free up context by summarizing the conversation so far', argumentHint: '[instructions for the summary]' },
  { name: 'clear', description: 'Start a new conversation with an empty context' },
  { name: 'init', description: 'Write a CLAUDE.md that describes this codebase' },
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
  const items: SlashItem[] = NATIVE_COMMANDS.map((c) => ({ name: c.name, description: c.description, argumentHint: '', panel: c.panel }));
  const seen = new Set(items.map((i) => i.name));
  const add = (c: { name: string; description?: string; argumentHint?: string }) => {
    if (seen.has(c.name)) return;
    seen.add(c.name);
    items.push({ name: c.name, description: c.description ?? '', argumentHint: c.argumentHint ?? '', panel: null });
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
