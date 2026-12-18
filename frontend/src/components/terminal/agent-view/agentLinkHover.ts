/**
 * File paths and links in the agent view behave as in the terminal: hover one
 * and the terminal's link panel comes up — the resolved target, **Open**,
 * **Open folder** (a path) or **Open** / **Copy** (a URL) — and Ctrl+click
 * (⌘ on macOS) opens it, Ctrl+Alt+click shows a path in its folder.
 *
 * What counts, anywhere in the conversation (answers, inline code, code
 * blocks, step headers, tool output): a URL; a markdown link; a file path
 * that exists, relative paths resolved against the agent's folder, a
 * `:line:col` suffix opening the editor at that line. The text under the
 * pointer is read from the DOM (`caretPositionFromPoint`), across the inline
 * elements of its block — a highlighted code line is many spans — and
 * `lib/pageLinks.ts` finds the link in it. The hovered link is underlined
 * with the CSS Custom Highlight API where the webview has it.
 *
 * Every link is also **marked** as one, all the time, in the theme's link
 * colour (the readable accent) — URLs, and paths once the disk says they
 * exist — through the same Highlight API: no DOM is touched, so React's
 * text stays React's. Rescanned (debounced) as the conversation changes.
 *
 * The composer and other fields are left alone: their text is being written.
 */
import { pageLinkCandidates, pageTokenAt } from '@/lib/pageLinks';
import {
  filePathLinksEnabled,
  hidePageLinkPanel,
  isLinkOpenClick,
  linkTooltipEnabled,
  openPageLink,
  pageLinkPanelHasPointer,
  pathExists,
  resolveCandidate,
  showPageLinkPanel,
  wantsReveal,
  watchOpenModifier,
  type LinkAction,
  type PageLink,
} from '@/lib/terminalLinks';

const HOVER_DELAY_MS = 110;
const CLOSE_DELAY_MS = 160;
/** Text read around the pointer, at most (a huge code block). */
const MAX_TEXT = 20_000;
const HIGHLIGHT = 'cortx-page-link';
const BLOCK = 'p,li,td,th,pre,h1,h2,h3,h4,h5,h6,blockquote,summary,dd,dt,figcaption,button,div';
const SKIP = 'textarea,input,select,[contenteditable="true"],[contenteditable=""],.av-composer,.cortx-link-pop';

interface Found {
  link: PageLink;
  /** The rectangles of the link's text, for the panel and the click test. */
  rects: DOMRect[];
  range: Range | null;
  key: string;
  /** The file chip it is the name of (`[data-av-file]`): the panel's anchor, lit while hovered. */
  chip?: HTMLElement | null;
}

/**
 * Finds a file an answer names without a path the disk places
 * (`fileLookup.ts`): the resolved path, or null.
 */
export type FileLookup = (raw: string) => Promise<string | null>;

const FILE_NAME = '[data-av-file]';
const POSITION = /:(\d+)(?::(\d+))?$/;

/** A link found by lookup, with the `:line:col` its text carried. */
function lookedUp(path: string, raw: string): PageLink {
  const m = POSITION.exec(raw.trim());
  return { kind: 'path', target: path, line: m ? Number(m[1]) : undefined, column: m?.[2] ? Number(m[2]) : undefined };
}

/** A link in a file chip: the whole chip, logo and all, is what the panel points at. */
function inChip(found: Found, chip: HTMLElement | null): Found {
  if (!chip || !found.range || !chip.contains(found.range.startContainer)) return found;
  return { ...found, rects: [...chip.getClientRects()], chip };
}

/** The text node and offset under a point, if the point is on a character. */
function caretAt(x: number, y: number): { node: Text; offset: number } | null {
  const doc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
  };
  let node: Node | null = null;
  let offset = 0;
  if (doc.caretPositionFromPoint) {
    const p = doc.caretPositionFromPoint(x, y);
    if (p) ({ offsetNode: node, offset } = p);
  } else if (document.caretRangeFromPoint) {
    const r = document.caretRangeFromPoint(x, y);
    if (r) {
      node = r.startContainer;
      offset = r.startOffset;
    }
  }
  if (!node || node.nodeType !== Node.TEXT_NODE) return null;
  const text = node as Text;
  // The caret snaps to the nearest character even off the text (past a
  // line's end): keep it only if the character at, or just before, it is
  // really under the point.
  for (const at of [offset, offset - 1]) {
    if (at < 0 || at >= text.length) continue;
    const r = document.createRange();
    r.setStart(text, at);
    r.setEnd(text, at + 1);
    for (const rect of r.getClientRects()) {
      if (x >= rect.left - 1 && x <= rect.right + 1 && y >= rect.top - 1 && y <= rect.bottom + 1) return { node: text, offset: at };
    }
  }
  return null;
}

/** The text of the block holding `node`, with each text node's place in it. */
function blockText(node: Text): { text: string; nodes: { node: Text; start: number }[] } {
  const container = node.parentElement?.closest(BLOCK) ?? node.parentElement;
  const nodes: { node: Text; start: number }[] = [];
  let text = '';
  if (container) {
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
      nodes.push({ node: n, start: text.length });
      text += n.data;
      if (text.length > MAX_TEXT) break;
    }
  }
  if (!nodes.some((n) => n.node === node)) return { text: node.data, nodes: [{ node, start: 0 }] };
  return { text, nodes };
}

function rangeOf(nodes: { node: Text; start: number }[], start: number, end: number): Range | null {
  const at = (offset: number, preferNext: boolean) => {
    for (let i = 0; i < nodes.length; i++) {
      const { node, start: s } = nodes[i];
      const e = s + node.length;
      if (offset < e || (offset === e && !preferNext) || i === nodes.length - 1) return { node, offset: Math.min(node.length, Math.max(0, offset - s)) };
    }
    return null;
  };
  const a = at(start, true);
  const b = at(end, false);
  if (!a || !b) return null;
  const r = document.createRange();
  r.setStart(a.node, a.offset);
  r.setEnd(b.node, b.offset);
  return r;
}

async function findAt(x: number, y: number, target: Element, cwd: string | undefined, lookup?: FileLookup): Promise<Found | null> {
  if (target.closest(SKIP)) return null;
  const anchor = target.closest('a[href]') as HTMLAnchorElement | null;
  if (anchor) {
    const href = anchor.getAttribute('href') ?? '';
    const rects = [...anchor.getClientRects()];
    if (/^(https?:|mailto:)/i.test(href)) return { link: { kind: 'url', target: href }, rects, range: null, key: `url\0${href}` };
    const path = await resolveLinkPath(href, cwd);
    if (path) return { link: { kind: 'path', target: path }, rects, range: null, key: `path\0${path}` };
    return null;
  }
  const caret = caretAt(x, y);
  if (!caret) return null;
  const chip = caret.node.parentElement?.closest<HTMLElement>(FILE_NAME) ?? null;
  const found = await findInText(caret, cwd, lookup);
  if (found) return inChip(found, chip);
  // A file named alone (`service.yaml`): the chip's whole name, looked up.
  if (!chip || !lookup || !filePathLinksEnabled()) return null;
  const raw = chip.textContent ?? '';
  const path = await lookup(raw);
  if (!path) return null;
  const range = document.createRange();
  range.selectNodeContents(chip);
  return { link: lookedUp(path, raw), rects: [...chip.getClientRects()], range, key: `path\0${path}\0chip`, chip };
}

async function findInText(caret: { node: Text; offset: number }, cwd: string | undefined, lookup?: FileLookup): Promise<Found | null> {
  const { text, nodes } = blockText(caret.node);
  const offset = (nodes.find((n) => n.node === caret.node)?.start ?? 0) + caret.offset;
  const token = pageTokenAt(text, offset);
  if (!token) return null;
  if (token.kind === 'url') {
    const range = rangeOf(nodes, token.start, token.end);
    return { link: { kind: 'url', target: token.url }, rects: range ? [...range.getClientRects()] : [], range, key: `url\0${token.url}\0${token.start}` };
  }
  if (!filePathLinksEnabled()) return null;
  for (const v of token.variants) {
    const resolved = await resolveCandidate(v.raw, cwd);
    if (!resolved || !(await pathExists(resolved))) continue;
    const range = rangeOf(nodes, v.index, v.index + v.length);
    return {
      link: { kind: 'path', target: resolved, line: v.line, column: v.column },
      rects: range ? [...range.getClientRects()] : [],
      range,
      key: `path\0${resolved}\0${v.index}`,
    };
  }
  // Not where the folder says (`deploy/x.md` from a sub-folder): looked up.
  for (const v of lookup ? token.variants : []) {
    const path = await lookup!(v.raw);
    if (!path) continue;
    const range = rangeOf(nodes, v.index, v.index + v.length);
    return { link: lookedUp(path, v.raw), rects: range ? [...range.getClientRects()] : [], range, key: `path\0${path}\0${v.index}` };
  }
  return null;
}

/** A markdown link's target as a path on disk (`file://`, relative, `#L12`). */
export async function resolveLinkPath(href: string, cwd: string | undefined): Promise<string | null> {
  if (!href || href.startsWith('#')) return null;
  let raw = href;
  if (/^file:/i.test(raw)) raw = raw.replace(/^file:(\/\/)?/i, '');
  // Any other scheme (`https:`, `mailto:`, `vscode:`) is not a file — a drive
  // letter (`C:\x`) is.
  else if (/^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^[A-Za-z]:[\\/]/.test(raw)) return null;
  raw = raw.replace(/#.*$/, '');
  try {
    raw = decodeURIComponent(raw);
  } catch {
    // Kept as written.
  }
  if (/^\/[A-Za-z]:[\\/]/.test(raw)) raw = raw.slice(1); // file:///C:/x
  if (!raw) return null;
  const resolved = await resolveCandidate(raw, cwd);
  return resolved && (await pathExists(resolved)) ? resolved : null;
}

function contains(rects: DOMRect[], x: number, y: number): boolean {
  return rects.some((r) => x >= r.left - 1 && x <= r.right + 1 && y >= r.top - 1 && y <= r.bottom + 1);
}

type HighlightRegistry = { set(name: string, value: unknown): void; delete(name: string): void };
function highlights(): HighlightRegistry | null {
  const css = globalThis.CSS as unknown as { highlights?: HighlightRegistry } | undefined;
  const H = (globalThis as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
  return css?.highlights && H ? css.highlights : null;
}

// ---------------------------------------------------------------------------
// Marking every link
// ---------------------------------------------------------------------------

const MARKS = 'cortx-page-links';
/** Each watched view's marked ranges; the one Highlight holds them all. */
const marked = new Map<HTMLElement, Range[]>();
/** Path existence, kept longer than the hover's: a scan asks about many. */
const known = new Map<string, { at: number; path: string | null }>();
const KNOWN_TTL_MS = 60_000;
const SCAN_DELAY_MS = 400;
/** A scan's ceilings: a huge transcript is marked in part rather than slowly. */
const MAX_NODES = 1500;
const MAX_CHECKS = 150;

function publishMarks() {
  const reg = highlights();
  if (!reg) return;
  const all = [...marked.values()].flat();
  if (all.length === 0) return reg.delete(MARKS);
  const H = (globalThis as unknown as { Highlight: new (...r: Range[]) => unknown }).Highlight;
  reg.set(MARKS, new H(...all));
}

async function existingPath(raw: string, cwd: string | undefined, budget: { left: number }): Promise<string | null> {
  const key = `${cwd ?? ''}\0${raw}`;
  const hit = known.get(key);
  if (hit && Date.now() - hit.at < KNOWN_TTL_MS) return hit.path;
  if (budget.left <= 0) return null;
  budget.left--;
  const resolved = await resolveCandidate(raw, cwd);
  const path = resolved && (await pathExists(resolved)) ? resolved : null;
  if (known.size > 2000) known.clear();
  known.set(key, { at: Date.now(), path });
  return path;
}

/** A file name looked up, kept as long as a path's existence. */
async function lookedUpPath(raw: string, cwd: string | undefined, lookup: FileLookup, budget: { left: number }): Promise<string | null> {
  const key = `lookup\0${cwd ?? ''}\0${raw}`;
  const hit = known.get(key);
  if (hit && Date.now() - hit.at < KNOWN_TTL_MS) return hit.path;
  if (budget.left <= 0) return null;
  budget.left--;
  const path = await lookup(raw);
  if (known.size > 2000) known.clear();
  known.set(key, { at: Date.now(), path });
  return path;
}

/** Find and mark every link in `root` (text nodes one by one). */
async function scanLinks(root: HTMLElement, cwd: string | undefined, alive: () => boolean, lookup?: FileLookup) {
  if (!highlights()) return;
  const ranges: Range[] = [];
  const budget = { left: MAX_CHECKS };
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => {
      const el = n.parentElement;
      if (!el || !n.nodeValue || !(/[\\/]/.test(n.nodeValue) || el.closest(FILE_NAME))) return NodeFilter.FILTER_REJECT;
      // Markdown links are links already; fields are being written.
      return el.closest(`a[href],${SKIP}`) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
    },
  });
  let count = 0;
  for (let n = walker.nextNode() as Text | null; n && count < MAX_NODES; n = walker.nextNode() as Text | null, count++) {
    const node = n;
    const before = ranges.length;
    for (const c of pageLinkCandidates(node.data)) {
      if (c.kind === 'url') {
        const r = document.createRange();
        r.setStart(node, c.start);
        r.setEnd(node, c.end);
        ranges.push(r);
        continue;
      }
      if (!filePathLinksEnabled()) continue;
      // Where the folder says, else looked up (`fileLookup.ts`).
      const exists = async (raw: string) => (await existingPath(raw, cwd, budget)) ?? (lookup ? await lookedUpPath(raw, cwd, lookup, budget) : null);
      for (const v of c.variants) {
        if (!(await exists(v.raw))) continue;
        if (!alive() || !node.isConnected || v.index + v.length > node.length) break;
        const r = document.createRange();
        r.setStart(node, v.index);
        r.setEnd(node, v.index + v.length);
        ranges.push(r);
        break;
      }
    }
    // A file chip the disk did not place: its name, looked up.
    const chip = lookup && ranges.length === before && filePathLinksEnabled() ? node.parentElement?.closest(FILE_NAME) : null;
    if (chip && chip.textContent === node.data && (await lookedUpPath(node.data, cwd, lookup!, budget))) {
      if (!alive() || !node.isConnected) return;
      const r = document.createRange();
      r.selectNodeContents(node);
      ranges.push(r);
    }
    if (!alive()) return;
  }
  if (!alive()) return;
  marked.set(root, ranges);
  publishMarks();
}

/** Watch `root` for links under the pointer. Returns the disposer. */
export function attachLinkHover(
  root: HTMLElement,
  cwd: () => string | undefined,
  extra: (link: PageLink) => LinkAction[] = () => [],
  lookup?: FileLookup
): () => void {
  watchOpenModifier();
  // Every link marked, rescanned a moment after the conversation changes.
  let scanTimer = 0;
  let scanGen = 0;
  let firstPending = 0;
  const scheduleScan = () => {
    // Debounced, but never put off for long: a streaming answer changes the
    // page every few milliseconds and still gets its links marked.
    const now = Date.now();
    if (firstPending && now - firstPending > 1500) return;
    if (!firstPending) firstPending = now;
    window.clearTimeout(scanTimer);
    scanTimer = window.setTimeout(() => {
      firstPending = 0;
      const gen = ++scanGen;
      void scanLinks(root, cwd(), () => gen === scanGen, lookup);
    }, SCAN_DELAY_MS);
  };
  const observer = new MutationObserver(scheduleScan);
  observer.observe(root, { childList: true, subtree: true, characterData: true });
  scheduleScan();
  const owner = {};
  let timer = 0;
  let closeTimer = 0;
  let generation = 0;
  let current: Found | null = null;

  const underline = (range: Range | null) => {
    const reg = highlights();
    if (!reg) return;
    if (range) {
      const H = (globalThis as unknown as { Highlight: new (...r: Range[]) => unknown }).Highlight;
      reg.set(HIGHLIGHT, new H(range));
    } else reg.delete(HIGHLIGHT);
  };

  /** The hovered look (underline, lit chip, hand): on the link only, never lingering. */
  const light = (on: boolean) => {
    if (on) {
      current?.chip?.setAttribute('data-link-hot', '');
      root.setAttribute('data-link-hot', '');
      underline(current?.range ?? null);
    } else {
      current?.chip?.removeAttribute('data-link-hot');
      root.removeAttribute('data-link-hot');
      underline(null);
    }
  };
  const cancelClose = () => {
    window.clearTimeout(closeTimer);
    closeTimer = 0;
  };
  const close = () => {
    window.clearTimeout(timer);
    cancelClose();
    generation++;
    light(false);
    current = null;
    hidePageLinkPanel(owner);
  };
  /**
   * The panel's grace period, armed once: the pointer moving on does not push
   * it back. The link's own look goes at once; only the panel waits, for the
   * pointer to reach it.
   */
  const scheduleClose = () => {
    light(false);
    if (closeTimer) return;
    closeTimer = window.setTimeout(() => {
      closeTimer = 0;
      if (pageLinkPanelHasPointer(owner)) return;
      close();
    }, CLOSE_DELAY_MS);
  };

  const present = async (x: number, y: number, target: Element) => {
    const gen = ++generation;
    const found = await findAt(x, y, target, cwd(), lookup);
    if (gen !== generation || pageLinkPanelHasPointer(owner)) return;
    if (!found || found.rects.length === 0) return scheduleClose();
    cancelClose();
    if (current?.key === found.key) return light(true);
    light(false);
    current = found;
    light(true);
    if (!linkTooltipEnabled()) return;
    const rect = found.rects.find((r) => contains([r], x, y)) ?? found.rects[0];
    showPageLinkPanel(
      owner,
      found.link,
      { left: rect.left, top: rect.top, bottom: rect.bottom },
      { onEnter: cancelClose, onLeave: scheduleClose, extra: extra(found.link) }
    );
  };

  const onMove = (e: MouseEvent) => {
    if (e.buttons !== 0) return; // a selection being dragged
    if (pageLinkPanelHasPointer(owner)) return;
    if (current && contains(current.rects, e.clientX, e.clientY)) {
      cancelClose();
      light(true);
      return;
    }
    if (current) scheduleClose();
    window.clearTimeout(timer);
    const { clientX: x, clientY: y } = e;
    const target = e.target as Element;
    timer = window.setTimeout(() => void present(x, y, target), HOVER_DELAY_MS);
  };

  const onClick = (e: MouseEvent) => {
    if (!isLinkOpenClick(e)) return;
    const target = e.target as Element;
    if (target.closest(SKIP)) return;
    if (current && contains(current.rects, e.clientX, e.clientY)) {
      e.preventDefault();
      e.stopPropagation();
      openPageLink(current.link, wantsReveal(e));
      return;
    }
    // Clicked before the hover settled: find it now.
    void findAt(e.clientX, e.clientY, target, cwd(), lookup).then((found) => {
      if (found) openPageLink(found.link, wantsReveal(e));
    });
  };

  const onLeave = () => {
    window.clearTimeout(timer);
    scheduleClose();
  };

  root.addEventListener('mousemove', onMove);
  root.addEventListener('mouseleave', onLeave);
  root.addEventListener('click', onClick, true);
  root.addEventListener('scroll', close, true);
  return () => {
    root.removeEventListener('mousemove', onMove);
    root.removeEventListener('mouseleave', onLeave);
    root.removeEventListener('click', onClick, true);
    root.removeEventListener('scroll', close, true);
    observer.disconnect();
    window.clearTimeout(scanTimer);
    scanGen++;
    marked.delete(root);
    publishMarks();
    close();
  };
}
