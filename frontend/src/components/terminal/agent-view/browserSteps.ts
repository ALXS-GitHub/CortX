/**
 * Claude in Chrome in the agent view, as the Claude desktop app shows it:
 * the browser's tool calls of an answer gathered under one line ("Used
 * Claude in Chrome · 23 actions · 2 min 42 s"), the site and the latest
 * screenshots on a card, each call a row in words — a batch as "Batch · 3
 * actions" — with what it saw.
 *
 * The tools are Claude Code's Chrome extension's (`mcp__claude-in-chrome__*`,
 * read from Claude Code itself): `computer` (click, type, key, scroll,
 * screenshot, zoom…, each with an optional `action_summary`), `browser_batch`
 * (`actions: [{name, input}]`, one round trip), `navigate`, `read_page`,
 * `find`, `form_input`, `get_page_text`, `javascript_tool`,
 * `tabs_context_mcp` (its result: `{"availableTabs":[{tabId,title,url}]}`),
 * `tabs_create_mcp`, `tabs_close_mcp`, `read_console_messages`,
 * `read_network_requests`, `gif_creator`, `upload_image`, `file_upload`,
 * `resize_window`, `request_user_tab`, `switch_browser`, `select_browser`,
 * `list_connected_browsers`, `shortcuts_list`, `shortcuts_execute`.
 *
 * Pure functions, tested in `browserSteps.test.ts`.
 */

/** Claude Code's names for the Chrome extension's server, local or through a linked computer. */
const PREFIXES = [
  'mcp__claude-in-chrome__',
  'mcp__Claude_in_Chrome__',
  'mcp__remote-devices__claude-in-chrome__',
  'mcp__remote-devices__Claude_in_Chrome__',
  'mcp__claude-device__chrome_',
];

/** The browser tool's own name (`computer`), or null when it is not a Claude in Chrome tool. */
export function browserTool(name: string): string | null {
  for (const p of PREFIXES) if (name.startsWith(p)) return name.slice(p.length);
  return null;
}

export function isBrowserTool(name: string): boolean {
  return browserTool(name) !== null;
}

type Input = Record<string, unknown>;

function obj(v: unknown): Input {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Input) : {};
}

function str(input: Input, key: string): string | null {
  const v = input[key];
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

function oneLine(s: string, max = 70): string {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

export function hostOf(url: string): string | null {
  if (!url || url === 'back' || url === 'forward') return null;
  try {
    return new URL(/^[a-z][\w+.-]*:/i.test(url) ? url : `https://${url}`).host || null;
  } catch {
    return null;
  }
}

/** One action of a batch: its tool and input. */
export interface BrowserAction {
  name: string;
  input: Input;
}

/** The actions of a `browser_batch` call (none for another tool). */
export function batchActions(tool: string | null, input: unknown): BrowserAction[] {
  if (tool !== 'browser_batch') return [];
  const list = obj(input).actions;
  if (!Array.isArray(list)) return [];
  return list
    .map((a) => obj(a))
    .filter((a) => typeof a.name === 'string')
    .map((a) => ({ name: browserTool(a.name as string) ?? (a.name as string), input: obj(a.input) }));
}

/** How many browser actions a call made (a batch counts each of its actions). */
export function actionCount(name: string, input: unknown): number {
  const tool = browserTool(name);
  if (tool === 'browser_batch') return Math.max(1, batchActions(tool, input).length);
  return 1;
}

export interface BrowserLabel {
  verb: string;
  /** What it was done to: a site, a query, the words typed. */
  target: string;
}

const KEY_NAMES: Record<string, string> = { Return: 'Enter', Escape: 'Esc', BackSpace: 'Backspace' };

/** One action in words (`computer` by its `action`, the others by their tool). */
export function actionLabel(tool: string, input: Input, done: boolean): BrowserLabel {
  const v = (past: string, present: string) => (done ? past : present);
  // The model's own few words for a click, a key, a fill.
  const summary = str(input, 'action_summary');
  switch (tool) {
    case 'computer': {
      const action = str(input, 'action') ?? '';
      if (summary && action !== 'screenshot') return { verb: summary, target: '' };
      switch (action) {
        case 'screenshot':
          return { verb: v('Captured the page', 'Capturing the page'), target: '' };
        case 'zoom':
          return { verb: v('Zoomed in on the page', 'Zooming in on the page'), target: '' };
        case 'left_click':
          return { verb: v('Clicked', 'Clicking'), target: str(input, 'ref') ?? '' };
        case 'right_click':
          return { verb: v('Right-clicked', 'Right-clicking'), target: '' };
        case 'double_click':
          return { verb: v('Double-clicked', 'Double-clicking'), target: '' };
        case 'triple_click':
          return { verb: v('Triple-clicked', 'Triple-clicking'), target: '' };
        case 'left_click_drag':
          return { verb: v('Dragged', 'Dragging'), target: '' };
        case 'hover':
          return { verb: v('Hovered', 'Hovering'), target: '' };
        case 'type':
          return { verb: v('Typed', 'Typing'), target: `“${oneLine(str(input, 'text') ?? '', 50)}”` };
        case 'key': {
          const keys = (str(input, 'text') ?? '').split(/\s+/).map((k) => KEY_NAMES[k] ?? k).join(' ');
          return { verb: v('Pressed', 'Pressing'), target: keys };
        }
        case 'scroll': {
          const dir = str(input, 'scroll_direction');
          return { verb: v('Scrolled', 'Scrolling'), target: dir ?? '' };
        }
        case 'scroll_to':
          return { verb: v('Scrolled to an element', 'Scrolling to an element'), target: '' };
        case 'wait': {
          const s = input.duration;
          return { verb: v('Waited', 'Waiting'), target: typeof s === 'number' ? `${s} s` : '' };
        }
        default:
          return { verb: v('Used the browser', 'Using the browser'), target: action };
      }
    }
    case 'browser_batch': {
      const n = batchActions(tool, input).length;
      return { verb: `Batch · ${n} action${n === 1 ? '' : 's'}`, target: batchSummary(input) };
    }
    case 'navigate': {
      const url = str(input, 'url') ?? '';
      if (url === 'back') return { verb: v('Went back', 'Going back'), target: '' };
      if (url === 'forward') return { verb: v('Went forward', 'Going forward'), target: '' };
      return { verb: v('Opened', 'Opening'), target: hostOf(url) ?? url };
    }
    case 'read_page':
      return { verb: v('Read the page', 'Reading the page'), target: '' };
    case 'get_page_text':
      return { verb: v("Read the page's text", "Reading the page's text"), target: '' };
    case 'find':
      return { verb: v('Looked for', 'Looking for'), target: `“${oneLine(str(input, 'query') ?? '', 50)}”` };
    case 'form_input':
      return summary ? { verb: summary, target: '' } : { verb: v('Filled in a field', 'Filling in a field'), target: '' };
    case 'javascript_tool':
      return { verb: v('Ran JavaScript on the page', 'Running JavaScript on the page'), target: '' };
    case 'tabs_context_mcp':
      return { verb: v('Read the browser tabs', 'Reading the browser tabs'), target: '' };
    case 'tabs_create_mcp':
      return { verb: v('Opened a new tab', 'Opening a new tab'), target: '' };
    case 'tabs_close_mcp':
      return { verb: v('Closed a tab', 'Closing a tab'), target: '' };
    case 'request_user_tab':
      return { verb: v('Asked you for a tab', 'Asking you for a tab'), target: str(input, 'hint') ?? '' };
    case 'read_console_messages':
      return { verb: v('Read the console', 'Reading the console'), target: '' };
    case 'read_network_requests':
      return { verb: v('Read the network requests', 'Reading the network requests'), target: '' };
    case 'gif_creator': {
      const a = str(input, 'action');
      if (a === 'start_recording') return { verb: v('Started recording a GIF', 'Starting to record a GIF'), target: '' };
      if (a === 'stop_recording') return { verb: v('Stopped recording', 'Stopping the recording'), target: '' };
      if (a === 'export') return { verb: v('Saved the GIF', 'Saving the GIF'), target: str(input, 'filename') ?? '' };
      return { verb: v('Cleared the recording', 'Clearing the recording'), target: '' };
    }
    case 'upload_image':
      return { verb: v('Uploaded a screenshot', 'Uploading a screenshot'), target: '' };
    case 'file_upload':
      return { verb: v('Uploaded a file', 'Uploading a file'), target: '' };
    case 'resize_window':
      return { verb: v('Resized the window', 'Resizing the window'), target: '' };
    case 'switch_browser':
    case 'select_browser':
    case 'list_connected_browsers':
      return { verb: v('Chose a browser', 'Choosing a browser'), target: '' };
    case 'shortcuts_list':
      return { verb: v('Listed the shortcuts', 'Listing the shortcuts'), target: '' };
    case 'shortcuts_execute':
      return { verb: v('Ran a shortcut', 'Running a shortcut'), target: '' };
    default:
      return { verb: v('Used the browser', 'Using the browser'), target: tool };
  }
}

/** A batch in a few words: the model's own summaries, else what it does ("click, type text and capture the page"). */
function batchSummary(input: unknown): string {
  const actions = batchActions('browser_batch', input);
  const said = actions.map((a) => str(a.input, 'action_summary')).filter((s): s is string => !!s);
  if (said.length > 0) return oneLine(said.join(' · '), 90);
  const words: string[] = [];
  for (const a of actions) {
    const w = actionLabel(a.name, { ...a.input, action_summary: undefined }, true).verb.toLowerCase();
    if (!words.includes(w)) words.push(w);
  }
  if (words.length <= 1) return words[0] ?? '';
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/** A browser call in words, from its full tool name. */
export function browserLabel(name: string, input: unknown, done: boolean): BrowserLabel {
  return actionLabel(browserTool(name) ?? name, obj(input), done);
}

/** The tabs a `tabs_context_mcp` / `tabs_create_mcp` result lists, by id. */
export function tabsOf(output: string): Map<number, { url: string; title: string }> {
  const tabs = new Map<number, { url: string; title: string }>();
  for (const line of output.split('\n')) {
    const at = line.indexOf('{"availableTabs"');
    if (at < 0) continue;
    try {
      const parsed = JSON.parse(line.slice(at)) as { availableTabs?: unknown };
      if (!Array.isArray(parsed.availableTabs)) continue;
      for (const t of parsed.availableTabs) {
        const tab = obj(t);
        if (typeof tab.tabId === 'number' && typeof tab.url === 'string') {
          tabs.set(tab.tabId, { url: tab.url, title: typeof tab.title === 'string' ? tab.title : '' });
        }
      }
    } catch {
      // Not the listing (cut, or another shape): the lines below may hold it.
    }
  }
  // The listing in words: `• tabId 12: "Inbox" ("https://mail.google.com/")`.
  for (const m of output.matchAll(/tabId (\d+): "((?:[^"\\]|\\.)*)" \("((?:[^"\\]|\\.)*)"\)/g)) {
    const id = Number(m[1]);
    if (!tabs.has(id)) tabs.set(id, { title: m[2], url: m[3] });
  }
  return tabs;
}

/** A call (with its result) as far as the sites go. */
export interface SiteStep {
  name: string;
  input: unknown;
  output: string | null;
}

/**
 * The sites the browser was on, in order (hosts), the last one last: from
 * the addresses it opened and the tabs it listed, for the tab each action
 * worked in.
 */
export function sitesOf(steps: readonly SiteStep[]): string[] {
  const tabUrl = new Map<number, string>();
  const sites: string[] = [];
  const visit = (url: string | null | undefined) => {
    const host = url ? hostOf(url) : null;
    if (!host) return;
    const i = sites.indexOf(host);
    if (i >= 0) sites.splice(i, 1);
    sites.push(host);
  };
  const act = (tool: string, input: Input) => {
    const tabId = typeof input.tabId === 'number' ? input.tabId : null;
    if (tool === 'navigate') {
      const host = hostOf(str(input, 'url') ?? '');
      if (host) {
        if (tabId !== null) tabUrl.set(tabId, `https://${host}`);
        visit(`https://${host}`);
        return;
      }
    }
    if (tabId !== null) visit(tabUrl.get(tabId));
  };
  for (const s of steps) {
    const tool = browserTool(s.name);
    if (!tool) continue;
    if (s.output && (tool === 'tabs_context_mcp' || tool === 'tabs_create_mcp' || s.output.includes('"availableTabs"'))) {
      for (const [id, tab] of tabsOf(s.output)) tabUrl.set(id, tab.url);
    }
    const actions = tool === 'browser_batch' ? batchActions(tool, s.input) : [{ name: tool, input: obj(s.input) }];
    for (const a of actions) act(a.name, a.input);
  }
  return sites;
}

/** "2 min 42 s", "38 s" — how long the browser worked. */
export function formatSpan(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min${s % 60 ? ` ${s % 60} s` : ''}`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}
