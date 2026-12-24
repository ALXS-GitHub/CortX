/**
 * "in 3 days", "2 hours ago": one instant against another, in the largest
 * unit that reads naturally, worded by `Intl.RelativeTimeFormat` so it
 * follows the app's language. Shared by the Timestamp and JWT views.
 *
 * Pure (no React, no app import): also run by Node's tests.
 */

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MONTH = 30.436875 * DAY;
const YEAR = 365.2425 * DAY;

/** The value and unit a difference reads best in (`-2, 'hour'`). */
export function relativeParts(targetMs: number, nowMs: number): { value: number; unit: Intl.RelativeTimeFormatUnit } {
  const diff = targetMs - nowMs;
  const abs = Math.abs(diff);
  const round = (unit: number) => Math.round(diff / unit);

  if (abs < 45 * SECOND) return { value: abs < 5 * SECOND ? 0 : round(SECOND), unit: 'second' };
  if (abs < 45 * MINUTE) return { value: round(MINUTE), unit: 'minute' };
  if (abs < 22 * HOUR) return { value: round(HOUR), unit: 'hour' };
  if (abs < 26 * DAY) return { value: round(DAY), unit: 'day' };
  if (abs < 320 * DAY) return { value: Math.max(1, Math.abs(round(MONTH))) * Math.sign(diff), unit: 'month' };
  return { value: Math.max(1, Math.abs(round(YEAR))) * Math.sign(diff), unit: 'year' };
}

/** `targetMs` seen from `nowMs`, in `locale` ("in 3 days", "il y a 2 heures"). */
export function formatRelative(targetMs: number, nowMs: number, locale: string): string {
  const { value, unit } = relativeParts(targetMs, nowMs);
  return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(value, unit);
}
