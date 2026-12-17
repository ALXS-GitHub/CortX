/**
 * Where the Preview tab's page sits, and at what scale. Pure.
 *
 * The agent view is zoomed (its size, the pane's own zoom), and the zoom of
 * an iframe's ancestors reaches the page inside it in Chromium (WebView2):
 * a page shown at 125 % is laid out 20 % narrower than the pane, and a
 * dashboard with a minimum width no longer fits. The preview undoes that and
 * applies its own zoom with a transform, measured rather than assumed:
 *
 * - `zoom`: the product of the CSS zooms above the box (its CSS px to the
 *   window's).
 * - `inherit`: the page's px per CSS px of the box, read off a hidden
 *   same-origin probe frame (1 where the engine passes the zoom into frames,
 *   `zoom` where it does not).
 *
 * The page then shows at `scale · zoom / inherit` of its own size.
 */

export interface PreviewBox {
  /** The box's size, in its own CSS px. */
  width: number;
  height: number;
  zoom: number;
  inherit: number;
}

export interface PreviewGeometry {
  /** The frame's size, in the box's CSS px, before its transform. */
  width: number;
  height: number;
  /** Its transform. */
  scale: number;
  /** Its offset from the box's left (centred when narrower). */
  left: number;
  /** The width the page is laid out at, in its own px. */
  pageWidth: number;
  /** How big the page shows against the window's px (1 = 100 %). */
  shown: number;
}

/**
 * @param device the width to lay the page out at, or null for the pane's.
 * @param zoom the preview's own zoom (1 = the page at 100 %).
 */
export function previewGeometry(box: PreviewBox, device: number | null, zoom: number): PreviewGeometry {
  const z = box.zoom > 0 ? box.zoom : 1;
  const r = box.inherit > 0 ? box.inherit : 1;
  // The transform that shows the page at 100 %.
  const neutral = r / z;
  let width: number;
  let scale: number;
  if (device === null) {
    scale = neutral * zoom;
    width = box.width / scale;
  } else {
    width = device / r;
    // Scaled down to the pane's width, never up past 100 %.
    const fit = box.width > 0 ? Math.min(neutral, box.width / width) : neutral;
    scale = fit * zoom;
  }
  const height = box.height / scale;
  return {
    width,
    height,
    scale,
    left: Math.max(0, (box.width - width * scale) / 2),
    pageWidth: Math.round(width * r),
    shown: scale / neutral,
  };
}
