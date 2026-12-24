/**
 * What the Timestamp utility reads and writes, kept apart from the panel so
 * it can be tested: a Unix timestamp in any common unit, an ISO 8601 string,
 * or a date as the engine understands it; and the formats the panel shows.
 *
 * Pure (no React, no app import): also run by Node's tests.
 */

export type NumericUnit = 's' | 'ms' | 'us' | 'ns';
export type UnitSetting = 'auto' | NumericUnit;
export const UNIT_SETTINGS: UnitSetting[] = ['auto', 's', 'ms', 'us', 'ns'];

export type InputKind = NumericUnit | 'iso' | 'text';

export type Parsed =
  | { ok: true; ms: number; kind: InputKind }
  | { ok: false; error: 'empty' | 'invalid' | 'outOfRange' };

/** The furthest a JavaScript date reaches either side of 1970 (±100 million days). */
const MAX_MS = 8.64e15;

const UNIT_MS: Record<NumericUnit, number> = { s: 1000, ms: 1, us: 1e-3, ns: 1e-6 };

/**
 * The unit a bare number most likely is. Seconds stay below 10¹¹ until the
 * year 5138, milliseconds below 10¹⁴ until 5138 as well, and so on: one
 * order of magnitude per unit leaves no realistic overlap.
 */
export function detectUnit(value: number): NumericUnit {
  const abs = Math.abs(value);
  if (abs < 1e11) return 's';
  if (abs < 1e14) return 'ms';
  if (abs < 1e17) return 'us';
  return 'ns';
}

const NUMBER = /^[+-]?\d+(\.\d+)?$/;
const ISO =
  /^(\d{4})-(\d{2})(?:-(\d{2}))?(?:[T ](\d{2}):(\d{2})(?::(\d{2})(\.\d+)?)?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?$/i;

/** An ISO 8601 string in the one shape every engine's `Date.parse` accepts. */
function normalizeIso(text: string): string | null {
  const m = ISO.exec(text);
  if (!m) return null;
  const [, year, month, day = '01', hour, minute, second = '00', fraction = '', zone = ''] = m;
  const date = `${year}-${month}-${day}`;
  if (hour === undefined) {
    // A bare date is midnight UTC by the standard; a time is local unless it
    // carries a zone. Same rules as the engines, written out once.
    return zone ? `${date}T00:00:00${zoneOf(zone)}` : date;
  }
  const ms = fraction ? fraction.slice(0, 4).padEnd(4, '0') : '';
  return `${date}T${hour}:${minute}:${second}${ms}${zone ? zoneOf(zone) : ''}`;
}

function zoneOf(zone: string): string {
  if (zone.toUpperCase() === 'Z') return 'Z';
  const digits = zone.slice(1).replace(':', '').padEnd(4, '0');
  return `${zone[0]}${digits.slice(0, 2)}:${digits.slice(2, 4)}`;
}

export function parseInput(input: string, unit: UnitSetting = 'auto'): Parsed {
  const text = input.trim();
  if (!text) return { ok: false, error: 'empty' };

  if (NUMBER.test(text)) {
    const value = Number(text);
    const kind = unit === 'auto' ? detectUnit(value) : unit;
    const ms = value * UNIT_MS[kind];
    if (!Number.isFinite(ms) || Math.abs(ms) > MAX_MS) return { ok: false, error: 'outOfRange' };
    return { ok: true, ms: Math.round(ms * 1000) / 1000, kind };
  }

  const iso = normalizeIso(text);
  if (iso) {
    const ms = Date.parse(iso);
    return Number.isNaN(ms) ? { ok: false, error: 'invalid' } : { ok: true, ms, kind: 'iso' };
  }

  // RFC 2822 and the other forms the engine knows ("Tue, 05 Mar 2024 …").
  const ms = Date.parse(text);
  return Number.isNaN(ms) ? { ok: false, error: 'invalid' } : { ok: true, ms, kind: 'text' };
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number, width = 2) => String(Math.abs(n)).padStart(width, '0');

/** RFC 2822 in UTC: `Tue, 05 Mar 2024 10:00:00 +0000` (English names, as the RFC wants). */
export function toRfc2822(ms: number): string {
  const d = new Date(ms);
  return (
    `${DAYS[d.getUTCDay()]}, ${pad(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()} ` +
    `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} +0000`
  );
}

/** ISO 8601 with the machine's offset: `2024-03-05T11:00:00.000+01:00`. */
export function toIsoLocal(ms: number): string {
  const d = new Date(ms);
  const offset = -d.getTimezoneOffset();
  const sign = offset >= 0 ? '+' : '-';
  return (
    `${String(d.getFullYear()).padStart(4, '0')}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}` +
    `${sign}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`
  );
}

/** 1 for January 1st, 366 for December 31st of a leap year. `month` is 1–12. */
export function dayOfYear(year: number, month: number, day: number): number {
  return Math.round((Date.UTC(year, month - 1, day) - Date.UTC(year, 0, 1)) / 86_400_000) + 1;
}

/** ISO 8601 week (weeks start on Monday; week 1 holds the year's first Thursday). */
export function isoWeek(year: number, month: number, day: number): { year: number; week: number } {
  const date = new Date(Date.UTC(year, month - 1, day));
  const weekday = (date.getUTCDay() + 6) % 7;
  // The Thursday of this week decides which year the week belongs to.
  date.setUTCDate(date.getUTCDate() - weekday + 3);
  const weekYear = date.getUTCFullYear();
  const firstThursday = new Date(Date.UTC(weekYear, 0, 4));
  firstThursday.setUTCDate(firstThursday.getUTCDate() - ((firstThursday.getUTCDay() + 6) % 7) + 3);
  return { year: weekYear, week: 1 + Math.round((date.getTime() - firstThursday.getTime()) / (7 * 86_400_000)) };
}

export function formatIsoWeek(week: { year: number; week: number }): string {
  return `${week.year}-W${pad(week.week)}`;
}

/** Year, month (1–12) and day of an instant as seen in a time zone. */
export function datePartsIn(ms: number, timeZone?: string): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    era: 'short',
  }).formatToParts(new Date(ms));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const era = parts.find((p) => p.type === 'era')?.value ?? 'AD';
  const year = get('year');
  // Astronomical numbering before year 1 (1 BC is year 0), as Date.UTC wants.
  return { year: era.startsWith('B') ? 1 - year : year, month: get('month'), day: get('day') };
}

export function isValidTimeZone(zone: string): boolean {
  if (!zone) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** Every zone the engine knows, or a short list where it cannot say. */
export function listTimeZones(): string[] {
  const intl = Intl as typeof Intl & { supportedValuesOf?: (key: string) => string[] };
  const zones = intl.supportedValuesOf?.('timeZone') ?? [];
  if (zones.length > 0) return zones.includes('UTC') ? zones : ['UTC', ...zones];
  return ['UTC', 'Europe/London', 'Europe/Paris', 'America/New_York', 'America/Los_Angeles', 'Asia/Tokyo', 'Australia/Sydney'];
}
