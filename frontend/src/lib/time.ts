/**
 * Compact relative time ("just now", "2 min ago", "3 h ago", "5 d ago").
 * Falls back to a short absolute date past ~4 weeks so old items stay readable.
 */
import { msg } from '../i18n/index.ts';

export function formatRelativeTime(iso: string, now: number = Date.now()): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  const diff = Math.max(0, now - t);
  const sec = Math.round(diff / 1000);
  const t = msg().lib.time;
  if (sec < 45) return t.justNow;
  const min = Math.round(sec / 60);
  if (min < 60) return t.minutesAgo(min);
  const hours = Math.round(min / 60);
  if (hours < 24) return t.hoursAgo(hours);
  const days = Math.round(hours / 24);
  if (days < 28) return t.daysAgo(days);
  const d = new Date(t);
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return d.toLocaleDateString(undefined, sameYear
    ? { day: 'numeric', month: 'short' }
    : { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Full local date-time for tooltips. */
export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString();
}
