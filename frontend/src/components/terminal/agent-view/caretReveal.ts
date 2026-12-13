/**
 * Scroll a textarea so its caret is in sight. The browser does it for
 * typing, not for text written by the app (dictation): at its full height,
 * the field went on growing out of view while you spoke.
 *
 * The caret's line is measured in a hidden copy of the field (same font,
 * text width, padding, wrapping), the text up to the caret in it.
 */
const COPIED = [
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontStyle',
  'fontVariant',
  'letterSpacing',
  'lineHeight',
  'textTransform',
  'textIndent',
  'tabSize',
  'wordSpacing',
] as const;

/** The caret's line in the field's content: its top and height, in pixels. */
function caretLine(field: HTMLTextAreaElement, caret: number): { top: number; height: number } {
  const style = getComputedStyle(field);
  const copy = document.createElement('div');
  for (const key of COPIED) copy.style[key] = style[key];
  // The width the text wraps in: the field's, less its scrollbar (a copy
  // with the field's own width wrapped later than the field, and put the
  // caret's line too high once the text had a few lines).
  const padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
  copy.style.boxSizing = 'content-box';
  copy.style.width = `${Math.max(0, field.clientWidth - padX)}px`;
  copy.style.position = 'absolute';
  copy.style.visibility = 'hidden';
  copy.style.top = '0';
  copy.style.left = '-9999px';
  copy.style.whiteSpace = 'pre-wrap';
  copy.style.overflowWrap = 'break-word';
  copy.style.height = 'auto';
  copy.style.overflow = 'hidden';
  copy.textContent = field.value.slice(0, caret);
  const mark = document.createElement('span');
  // Something to measure even at the end of a line.
  mark.textContent = field.value.slice(caret, caret + 1) || '.';
  copy.appendChild(mark);
  document.body.appendChild(copy);
  const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.4;
  const top = mark.offsetTop;
  copy.remove();
  return { top, height: lineHeight };
}

/** Scroll the field (only as much as needed) so the line of `caret` shows. */
export function revealCaret(field: HTMLTextAreaElement, caret = field.selectionEnd): void {
  if (field.scrollHeight <= field.clientHeight) return;
  // At the end: the bottom, no measuring.
  if (caret >= field.value.length) {
    field.scrollTop = field.scrollHeight;
    return;
  }
  const { top, height } = caretLine(field, caret);
  const padBottom = parseFloat(getComputedStyle(field).paddingBottom) || 0;
  if (top < field.scrollTop) field.scrollTop = Math.max(0, top - height / 2);
  else if (top + height > field.scrollTop + field.clientHeight - padBottom) field.scrollTop = top + height - field.clientHeight + padBottom;
}
