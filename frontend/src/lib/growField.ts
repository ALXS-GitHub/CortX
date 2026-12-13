/**
 * A text field that grows with its text, then scrolls: up to `maxLines`
 * lines, and never more than a share of the pane it sits in (a split pane
 * is small — a third of the window could be all of it). Never less than
 * three lines' worth of cap.
 *
 * `keep`: the scroller above the field (the agent view's conversation),
 * whose place must not move. To read the height its text needs, the field is
 * collapsed (`height: auto`) for an instant — giving that scroller, for that
 * instant, the room the field had. WebKit (macOS) then brings the scroll
 * within its new, larger bounds, and when the field took its height back, a
 * conversation read at its bottom was left scrolled up: now and then, as you
 * typed in a field of several lines. Its place is put back before anything
 * is drawn.
 *
 * The field's own scroll is kept the same way: collapsed, it has nothing to
 * scroll, and WebKit put it back at the top — a long text you were writing
 * (or dictating) at its bottom jumped to its first lines, and stayed there.
 */
export function growField(
  field: HTMLTextAreaElement,
  pane: Element | null,
  maxLines = 12,
  paneShare = 0.4,
  keep: Element | null = null,
) {
  const style = getComputedStyle(field);
  const line = parseFloat(style.lineHeight) || 20;
  const padding = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
  const room = pane?.clientHeight ? pane.clientHeight * paneShare : window.innerHeight / 3;
  const max = Math.max(line * 3 + padding, Math.min(line * maxLines + padding, room));
  const top = keep ? keep.scrollTop : 0;
  const ownTop = field.scrollTop;
  const before = field.style.height;
  field.style.height = 'auto';
  const needed = field.scrollHeight;
  const height = `${Math.min(needed, max)}px`;
  field.style.height = height;
  field.style.overflowY = needed > max ? 'auto' : 'hidden';
  if (field.scrollTop !== ownTop) field.scrollTop = ownTop;
  // Unchanged height: the scroller is exactly as it was — its place too.
  // Changed: kept where it was (the view's own resize logic then decides,
  // from where it was read, whether it follows the bottom).
  if (keep && keep.scrollTop !== top && (height === before || keep.scrollTop < top)) keep.scrollTop = top;
}
