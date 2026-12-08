import { getLocale, msg } from '../i18n/index.ts';

/**
 * Compact relative time ("just now", "2 min ago", "3 h ago", "5 d ago").
 * Falls back to a short absolute date past ~4 weeks so old items stay readable.
 */
export function formatRelativeTime(iso: string, now: number = Date.now()): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  const diff = Math.max(0, now - t);
  const sec = Math.round(diff / 1000);
  const words = msg().lib.time;
  if (sec < 45) return words.justNow;
  const min = Math.round(sec / 60);
  if (min < 60) return words.minutesAgo(min);
  const hours = Math.round(min / 60);
  if (hours < 24) return words.hoursAgo(hours);
  const days = Math.round(hours / 24);
  if (days < 28) return words.daysAgo(days);
  const d = new Date(t);
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return d.toLocaleDateString(getLocale(), sameYear
    ? { day: 'numeric', month: 'short' }
    : { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Full local date-time for tooltips. */
export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString();
}
