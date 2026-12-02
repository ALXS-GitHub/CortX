/**
 * `data-pointer-away` on `<html>` while the page cannot know where the mouse
 * is: its window lost the focus, or the pointer left the page. The `hover:`
 * variant (`styles/cortx-profile.css`) holds only without it, so a button
 * does not stay lit after the mouse has gone. The first move back in the
 * page clears it.
 */
export function watchPointerAway(): void {
  const root = document.documentElement;
  const away = () => root.setAttribute('data-pointer-away', '');
  const back = () => {
    if (root.hasAttribute('data-pointer-away')) root.removeAttribute('data-pointer-away');
  };
  window.addEventListener('blur', away);
  document.addEventListener('mouseout', (e) => {
    if (!e.relatedTarget) away();
  });
  document.addEventListener('pointermove', back, { passive: true });
  document.addEventListener('pointerdown', back, { passive: true });
}
