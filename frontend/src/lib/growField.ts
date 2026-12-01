/**
 * A text field that grows with its text, then scrolls: up to `maxLines`
 * lines, and never more than a share of the pane it sits in (a split pane
 * is small — a third of the window could be all of it). Never less than
 * three lines' worth of cap.
 */
export function growField(field: HTMLTextAreaElement, pane: Element | null, maxLines = 12, paneShare = 0.4) {
  const style = getComputedStyle(field);
  const line = parseFloat(style.lineHeight) || 20;
  const padding = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
  const room = pane?.clientHeight ? pane.clientHeight * paneShare : window.innerHeight / 3;
  const max = Math.max(line * 3 + padding, Math.min(line * maxLines + padding, room));
  field.style.height = 'auto';
  const needed = field.scrollHeight;
  field.style.height = `${Math.min(needed, max)}px`;
  field.style.overflowY = needed > max ? 'auto' : 'hidden';
}
