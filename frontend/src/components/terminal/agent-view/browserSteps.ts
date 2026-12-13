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
 * Pure functions, tested in `browserSteps.test.ts`. The words come from the
 * `agent` messages (`m`, the current language by default).
 */
import { msg, type Messages } from '../../../i18n/index.ts';

type AgentMessages = Messages['agent'];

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
    // `localhost:5173` is an address without its scheme, not a scheme.
    return new URL(/^[a-z][\w+.-]*:(\/\/|[a-z])/i.test(url) ? url : `https://${url}`).host || null;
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
export function actionLabel(tool: string, input: Input, done: boolean, m: AgentMessages = msg().agent): BrowserLabel {
  const a = m.browser.actions;
  const v = ([past, present]: readonly [string, string]) => (done ? past : present);
  // The model's own few words for a click, a key, a fill.
  const summary = str(input, 'action_summary');
  switch (tool) {
    case 'computer': {
      const action = str(input, 'action') ?? '';
      if (summary && action !== 'screenshot') return { verb: summary, target: '' };
      switch (action) {
        case 'screenshot':
          return { verb: v(a.screenshot), target: '' };
        case 'zoom':
          return { verb: v(a.zoom), target: '' };
        case 'left_click':
          return { verb: v(a.leftClick), target: str(input, 'ref') ?? '' };
        case 'right_click':
          return { verb: v(a.rightClick), target: '' };
        case 'double_click':
          return { verb: v(a.doubleClick), target: '' };
        case 'triple_click':
          return { verb: v(a.tripleClick), target: '' };
        case 'left_click_drag':
          return { verb: v(a.drag), target: '' };
        case 'hover':
          return { verb: v(a.hover), target: '' };
        case 'type':
          return { verb: v(a.type), target: m.browser.quote(oneLine(str(input, 'text') ?? '', 50)) };
        case 'key': {
          const keys = (str(input, 'text') ?? '').split(/\s+/).map((k) => KEY_NAMES[k] ?? k).join(' ');
          return { verb: v(a.key), target: keys };
        }
        case 'scroll': {
          const dir = str(input, 'scroll_direction');
          return { verb: v(a.scroll), target: dir ?? '' };
        }
        case 'scroll_to':
          return { verb: v(a.scrollTo), target: '' };
        case 'wait': {
          const s = input.duration;
          return { verb: v(a.wait), target: typeof s === 'number' ? `${s} s` : '' };
        }
        default:
          return { verb: v(a.other), target: action };
      }
    }
    case 'browser_batch': {
      const n = batchActions(tool, input).length;
      return { verb: m.browser.batch(n), target: batchSummary(input, m) };
    }
    case 'navigate': {
      const url = str(input, 'url') ?? '';
      if (url === 'back') return { verb: v(a.back), target: '' };
      if (url === 'forward') return { verb: v(a.forward), target: '' };
      return { verb: v(a.open), target: hostOf(url) ?? url };
    }
    case 'read_page':
      return { verb: v(a.readPage), target: '' };
    case 'get_page_text':
      return { verb: v(a.pageText), target: '' };
    case 'find':
      return { verb: v(a.find), target: m.browser.quote(oneLine(str(input, 'query') ?? '', 50)) };
    case 'form_input':
      return summary ? { verb: summary, target: '' } : { verb: v(a.formInput), target: '' };
    case 'javascript_tool':
      return { verb: v(a.javascript), target: '' };
    case 'tabs_context_mcp':
      return { verb: v(a.tabsContext), target: '' };
    case 'tabs_create_mcp':
      return { verb: v(a.tabsCreate), target: '' };
    case 'tabs_close_mcp':
      return { verb: v(a.tabsClose), target: '' };
    case 'request_user_tab':
      return { verb: v(a.requestTab), target: str(input, 'hint') ?? '' };
    case 'read_console_messages':
      return { verb: v(a.console), target: '' };
    case 'read_network_requests':
      return { verb: v(a.network), target: '' };
    case 'gif_creator': {
      const gif = str(input, 'action');
      if (gif === 'start_recording') return { verb: v(a.gifStart), target: '' };
      if (gif === 'stop_recording') return { verb: v(a.gifStop), target: '' };
      if (gif === 'export') return { verb: v(a.gifSave), target: str(input, 'filename') ?? '' };
      return { verb: v(a.gifClear), target: '' };
    }
    case 'upload_image':
      return { verb: v(a.uploadImage), target: '' };
    case 'file_upload':
      return { verb: v(a.fileUpload), target: '' };
    case 'resize_window':
      return { verb: v(a.resize), target: '' };
    case 'switch_browser':
    case 'select_browser':
    case 'list_connected_browsers':
      return { verb: v(a.chooseBrowser), target: '' };
    case 'shortcuts_list':
      return { verb: v(a.shortcutsList), target: '' };
    case 'shortcuts_execute':
      return { verb: v(a.shortcutsRun), target: '' };
    default:
      return { verb: v(a.other), target: tool };
  }
}

/** A batch in a few words: the model's own summaries, else what it does ("click, type text and capture the page"). */
function batchSummary(input: unknown, m: AgentMessages): string {
  const actions = batchActions('browser_batch', input);
  const said = actions.map((a) => str(a.input, 'action_summary')).filter((s): s is string => !!s);
  if (said.length > 0) return oneLine(said.join(' · '), 90);
  const words: string[] = [];
  for (const a of actions) {
    const w = actionLabel(a.name, { ...a.input, action_summary: undefined }, true, m).verb.toLowerCase();
    if (!words.includes(w)) words.push(w);
  }
  if (words.length <= 1) return words[0] ?? '';
  return m.browser.and(words.slice(0, -1).join(', '), words[words.length - 1]);
}

/** A browser call in words, from its full tool name. */
export function browserLabel(name: string, input: unknown, done: boolean, m: AgentMessages = msg().agent): BrowserLabel {
  return actionLabel(browserTool(name) ?? name, obj(input), done, m);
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
 * The site of an address the browser was on: a web page's host — not one of
 * Chrome's own pages (`chrome://newtab/`, the empty tab Claude opens before
 * going anywhere), nor `about:blank`. Without an address: none.
 */
function siteOf(url: string | null | undefined): string | null {
  if (!url || /^(?!https?:)[a-z][\w+.-]*:(\/\/|[a-z])/i.test(url)) return null;
  return hostOf(url);
}

/**
 * The sites the browser was on, in order (hosts), the last one last: from
 * the addresses it opened, and from the tabs as they were after each action
 * (the listing Claude in Chrome adds to its results) — a link clicked takes
 * the tab to another page, and that page is where it went.
 */
export function sitesOf(steps: readonly SiteStep[]): string[] {
  const tabUrl = new Map<number, string>();
  const sites: string[] = [];
  const visit = (url: string | null | undefined) => {
    const host = siteOf(url);
    if (!host) return;
    const i = sites.indexOf(host);
    if (i >= 0) sites.splice(i, 1);
    sites.push(host);
  };
  for (const s of steps) {
    const tool = browserTool(s.name);
    if (!tool) continue;
    const actions = tool === 'browser_batch' ? batchActions(tool, s.input) : [{ name: tool, input: obj(s.input) }];
    // The tab the step worked in last.
    let tab: number | null = null;
    for (const a of actions) {
      const tabId = typeof a.input.tabId === 'number' ? a.input.tabId : null;
      if (tabId !== null) tab = tabId;
      const host = a.name === 'navigate' ? siteOf(str(a.input, 'url') ?? '') : null;
      if (host) {
        if (tabId !== null) tabUrl.set(tabId, `https://${host}`);
        visit(`https://${host}`);
      } else if (tabId !== null) visit(tabUrl.get(tabId));
    }
    // The tabs after the step: where that tab really is now.
    if (s.output && (tool === 'tabs_context_mcp' || tool === 'tabs_create_mcp' || s.output.includes('"availableTabs"') || s.output.includes('tabId '))) {
      const listed = tabsOf(s.output);
      for (const [id, t] of listed) tabUrl.set(id, t.url);
      if (tab !== null && listed.has(tab)) visit(listed.get(tab)!.url);
    }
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
