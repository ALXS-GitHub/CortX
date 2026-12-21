/**
 * A selection in the conversation as Markdown, for "Reply" (`QuoteSelection`).
 * The selection's plain text loses what the answer was made of: a table's
 * cells come out joined by tabs, a code block without its fences (and with
 * its header's language label), inline code without its backticks. Here the
 * rendered elements the selection crosses are written back as Markdown:
 *
 * - a table: the selected rows and columns, under the table's header row (a
 *   single cell is its text alone);
 * - a code block: fenced with its language (a few words inside one line:
 *   inline code);
 * - inline code, bold, italic, strike-through, links to the web;
 * - lists (with their numbers), headings, block quotes, rules, line breaks;
 * - math: its TeX source.
 *
 * Buttons, icons, hidden and unselectable parts (line numbers, labels) are
 * left out; a diagram, drawn as an image, too.
 */

/** A paragraph break between blocks, put as `\n\n` once the blocks are joined. */
const BREAK = '\u2029';

const SKIPPED =
  'button, svg, script, style, textarea, input, select, [aria-hidden="true"], [data-streamdown="code-block-header"], [data-streamdown="code-block-actions"], [data-streamdown="mermaid-block-actions"]';

function style(el: Element): CSSStyleDeclaration {
  return getComputedStyle(el);
}

function shown(el: Element): boolean {
  const s = style(el);
  if (s.display === 'none' || s.visibility === 'hidden') return false;
  const select = s.userSelect || (s as CSSStyleDeclaration & { webkitUserSelect?: string }).webkitUserSelect;
  return select !== 'none';
}

function isBlock(el: Element): boolean {
  const d = style(el).display;
  return !(d.startsWith('inline') || d === 'contents');
}

/** The part of a text node inside the range. */
function clip(node: Text, range: Range): string {
  const start = node === range.startContainer ? range.startOffset : 0;
  const end = node === range.endContainer ? range.endOffset : node.data.length;
  return node.data.slice(start, end);
}

/** Blocks joined by a blank line, spaces at their edges and empty blocks dropped. */
function tidy(text: string): string {
  return text
    .replace(/\s*\u2029\s*/g, BREAK)
    .replace(/^\u2029+|\u2029+$/g, '')
    .replace(/\u2029/g, '\n\n')
    .replace(/^[ \t]+|\s+$/g, '');
}

function block(text: string): string {
  return `${BREAK}${text}${BREAK}`;
}

/** `text` between `mark`s, the spaces at its edges kept outside them. */
function wrap(text: string, mark: string): string {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
  if (!m || !m[2]) return text;
  return `${m[1]}${mark}${m[2]}${mark}${m[3]}`;
}

/** Code between enough backticks that none inside closes it. */
function fenced(code: string, inline: boolean): string {
  const longest = Math.max(0, ...(code.match(/`+/g) ?? []).map((run) => run.length));
  if (inline) {
    const ticks = '`'.repeat(longest + 1);
    const pad = code.startsWith('`') || code.endsWith('`') ? ' ' : '';
    return `${ticks}${pad}${code}${pad}${ticks}`;
  }
  return '`'.repeat(Math.max(3, longest + 1));
}

/** The selected text of a code block, its lines (drawn as blocks) one per line. */
function codeText(node: Node, range: Range, top = true): string {
  if (!range.intersectsNode(node)) return '';
  if (node instanceof Text) return clip(node, range);
  if (!(node instanceof Element) || node.matches(SKIPPED) || !shown(node)) return '';
  let text = '';
  for (const child of node.childNodes) text += codeText(child, range, false);
  if (!top && isBlock(node) && !text.endsWith('\n')) text += '\n';
  return text;
}

function wholeCode(pre: HTMLElement): string {
  const range = document.createRange();
  range.selectNodeContents(pre);
  return codeText(pre, range);
}

function codeBlock(pre: HTMLElement, range: Range): string {
  const code = codeText(pre, range).replace(/^\n+|\n+$/g, '');
  if (!code.trim()) return '';
  // A few words inside one line: inline code; a whole block stays a block.
  const inside = pre.contains(range.startContainer) && pre.contains(range.endContainer);
  if (inside && !code.includes('\n') && code.trim() !== wholeCode(pre).trim()) return fenced(code.trim(), true);
  const lang =
    pre.closest('[data-language]')?.getAttribute('data-language') ??
    /language-(\S+)/.exec(pre.querySelector('code')?.className ?? '')?.[1] ??
    '';
  const fence = fenced(code, false);
  return block(`${fence}${lang}\n${code}\n${fence}`);
}

/** A whole element, as if it were all selected. */
function whole(el: Element): string {
  const range = document.createRange();
  range.selectNodeContents(el);
  return markdownOf(el, range);
}

/** A table cell's Markdown on one line, its pipes escaped. */
function cellText(text: string): string {
  return tidy(text)
    .replace(/\s*\n+\s*/g, ' ')
    .replace(/\|/g, '\\|');
}

function table(el: HTMLTableElement, range: Range): string {
  const rows = [...el.rows];
  const head =
    rows.find((row) => row.parentElement?.tagName === 'THEAD') ??
    (rows[0] && [...rows[0].cells].every((c) => c.tagName === 'TH') ? rows[0] : undefined);
  const picked = rows.filter((row) => row !== head && range.intersectsNode(row));
  const columns = new Set<number>();
  const cells: HTMLTableCellElement[] = [];
  for (const row of head && range.intersectsNode(head) ? [head, ...picked] : picked) {
    [...row.cells].forEach((cell, i) => {
      if (!range.intersectsNode(cell)) return;
      columns.add(i);
      cells.push(cell);
    });
  }
  if (cells.length === 0) return '';
  // One cell: its text, not a table of one.
  if (cells.length === 1) return block(tidy(markdownOf(cells[0], range)));
  const picks = [...columns].sort((a, b) => a - b);
  const line = (values: string[]) => `| ${values.join(' | ')} |`;
  // The header row always comes along, in full: it says what the columns are.
  const header = head ?? picked.shift();
  const lines = [
    line(picks.map((i) => (header?.cells[i] ? cellText(head ? whole(header.cells[i]) : markdownOf(header.cells[i], range)) : ''))),
    line(picks.map(() => '---')),
    ...picked.map((row) =>
      line(picks.map((i) => (row.cells[i] && range.intersectsNode(row.cells[i]) ? cellText(markdownOf(row.cells[i], range)) : ''))),
    ),
  ];
  return block(lines.join('\n'));
}

function list(el: HTMLOListElement | HTMLUListElement, range: Range): string {
  const items = [...el.children].filter((c): c is HTMLLIElement => c.tagName === 'LI');
  const start = el instanceof HTMLOListElement && el.hasAttribute('start') ? el.start : 1;
  const lines: string[] = [];
  items.forEach((item, i) => {
    if (!range.intersectsNode(item)) return;
    const text = tidy(markdownOf(item, range, true));
    if (!text) return;
    const marker = el instanceof HTMLOListElement ? `${start + i}. ` : '- ';
    const pad = ' '.repeat(marker.length);
    lines.push(
      text
        .split('\n')
        .map((l, n) => (n === 0 ? marker + l : l ? pad + l : l))
        .join('\n'),
    );
  });
  return lines.length ? block(lines.join('\n')) : '';
}

function math(el: Element): string {
  const tex = el.querySelector('annotation[encoding="application/x-tex"]')?.textContent?.trim();
  if (!tex) return el.textContent ?? '';
  return el.closest('.katex-display') ? block(`$$\n${tex}\n$$`) : `$${tex}$`;
}

/** The Markdown of what `range` selects in `node`; `content` is set for an element whose own block is already written (a list item). */
function markdownOf(node: Node, range: Range, content = false): string {
  if (!range.intersectsNode(node)) return '';
  if (node instanceof Text) {
    const text = clip(node, range);
    const parent = node.parentElement;
    return parent && /^(pre|break-spaces)/.test(style(parent).whiteSpace) ? text : text.replace(/[ \t\n\r\f]+/g, ' ');
  }
  if (!(node instanceof HTMLElement)) return '';
  if (node.classList.contains('katex')) return math(node);
  if (node.matches(SKIPPED) || !shown(node)) return '';
  const inner = () => {
    let text = '';
    for (const child of node.childNodes) text += markdownOf(child, range);
    return text;
  };
  const tag = node.tagName;
  if (content) return inner();
  switch (tag) {
    case 'BR':
      return '\n';
    case 'IMG':
      return (node as HTMLImageElement).alt;
    case 'HR':
      return block('---');
    case 'PRE':
      return codeBlock(node, range);
    case 'CODE': {
      const code = inner().replace(/\s+/g, ' ');
      return code.trim() ? fenced(code, true) : code;
    }
    case 'TABLE':
      return table(node as HTMLTableElement, range);
    case 'UL':
    case 'OL':
      return list(node as HTMLUListElement | HTMLOListElement, range);
    case 'BLOCKQUOTE': {
      const text = tidy(inner());
      return text ? block(text.split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n')) : '';
    }
    case 'STRONG':
    case 'B':
      return wrap(inner(), '**');
    case 'EM':
    case 'I':
      return wrap(inner(), '*');
    case 'DEL':
    case 'S':
      return wrap(inner(), '~~');
    case 'A': {
      const text = inner();
      const href = (node as HTMLAnchorElement).getAttribute('href') ?? '';
      return /^https?:\/\//.test(href) && text.trim() && text.trim() !== href ? `[${text.trim()}](${href})` : text;
    }
  }
  const heading = /^H([1-6])$/.exec(tag);
  if (heading) {
    const text = tidy(inner()).replace(/\s*\n\s*/g, ' ');
    return text ? block(`${'#'.repeat(Number(heading[1]))} ${text}`) : '';
  }
  return isBlock(node) ? block(inner()) : inner();
}

/** The selection in `root` as Markdown ('' when nothing of it is text). */
export function selectionMarkdown(range: Range, root: Element): string {
  return tidy(markdownOf(root, range));
}
