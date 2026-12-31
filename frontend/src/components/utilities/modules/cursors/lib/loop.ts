/** Everything that moves is drawn by one loop, and only while it is on screen. */
const shown = new Set<(now: number) => void>();
let loop = 0;
function tick(now: number) {
  for (const draw of shown) draw(now);
  loop = shown.size > 0 ? requestAnimationFrame(tick) : 0;
}
export function animate(element: Element, draw: (now: number) => void): () => void {
  const watch = new IntersectionObserver(([entry]) => {
    if (entry.isIntersecting) shown.add(draw);
    else shown.delete(draw);
    if (shown.size > 0 && !loop) loop = requestAnimationFrame(tick);
  });
  watch.observe(element);
  return () => {
    watch.disconnect();
    shown.delete(draw);
  };
}
