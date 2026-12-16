import { useEffect, useState } from 'react';

/**
 * Whether a menu or dialog closed most of the time should be in the tree:
 * while open, and a moment after it closes (its exit animation). Closed, it
 * is not rendered at all — a palette or a tab's menu otherwise rebuilds its
 * whole content on every render of what holds it (a pane switch).
 */
export function useLinger(open: boolean, ms = 300): boolean {
  const [shown, setShown] = useState(open);
  if (open && !shown) setShown(true);
  useEffect(() => {
    if (open || !shown) return;
    const timer = window.setTimeout(() => setShown(false), ms);
    return () => window.clearTimeout(timer);
  }, [open, shown, ms]);
  return open || shown;
}
