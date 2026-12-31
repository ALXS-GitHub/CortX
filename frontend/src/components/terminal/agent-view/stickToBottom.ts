import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';

/** Within this (CSS px), a conversation is at its bottom and follows what comes. */
const BOTTOM_EPSILON = 3;

/**
 * A conversation's scroller in the workspace: at the bottom, it follows what
 * comes; scrolled up, it stays. `content`: changes with what it shows.
 */
export function useStickToBottom(content: unknown) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const stuck = useRef(true);
  const follow = useCallback(() => {
    const el = scrollRef.current;
    if (el && stuck.current) el.scrollTop = el.scrollHeight;
  }, []);
  useLayoutEffect(follow, [follow, content]);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(follow);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, [follow]);
  const onScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    stuck.current = el.scrollHeight - el.scrollTop - el.clientHeight <= BOTTOM_EPSILON;
  }, []);
  return { scrollRef, onScroll };
}
