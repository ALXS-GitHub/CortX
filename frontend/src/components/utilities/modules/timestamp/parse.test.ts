/**
 * Tests for the Timestamp utility's parsing and formats, and for the shared
 * relative-time wording.
 *
 *     bun run test      (node --test "src/**\/*.test.ts")
 */
import { formatRelative, relativeParts } from '../../lib/time.ts';
import {
  dayOfYear,
  datePartsIn,
  detectUnit,
  formatIsoWeek,
  isoWeek,
  isValidTimeZone,
  parseInput,
  toRfc2822,
} from './parse.ts';

const failures: string[] = [];
let passed = 0;

function test(name: string, body: () => void) {
  try {
    body();
    passed++;
  } catch (error) {
    failures.push(`${name}\n    ${error instanceof Error ? error.message : String(error)}`);
  }
}

const assert = {
  deepEqual(actual: unknown, expected: unknown, note = '') {
    const a = JSON.stringify(actual);
    const b = JSON.stringify(expected);
    if (a !== b) throw new Error(`expected ${b}, got ${a}${note ? ` (${note})` : ''}`);
  },
};

function report() {
  console.log(`timestamp: ${passed} passed, ${failures.length} failed`);
  if (failures.length) {
    for (const f of failures) console.log(`  x ${f}`);
    throw new Error(`${failures.length} timestamp test(s) failed`);
  }
}

const T = Date.UTC(2024, 2, 5, 10, 0, 0); // 2024-03-05T10:00:00Z, a Tuesday

test('the unit of a bare number is detected', () => {
  assert.deepEqual(detectUnit(1709632800), 's');
  assert.deepEqual(detectUnit(1709632800000), 'ms');
  assert.deepEqual(detectUnit(1709632800000000), 'us');
  assert.deepEqual(detectUnit(1709632800000000000), 'ns');
  assert.deepEqual(detectUnit(0), 's');
  assert.deepEqual(detectUnit(-86400), 's');
});

test('numbers are read in seconds, milliseconds and finer', () => {
  assert.deepEqual(parseInput('1709632800'), { ok: true, ms: T, kind: 's' });
  assert.deepEqual(parseInput(' 1709632800000 '), { ok: true, ms: T, kind: 'ms' });
  assert.deepEqual(parseInput('1709632800000000'), { ok: true, ms: T, kind: 'us' });
  assert.deepEqual(parseInput('1709632800.5'), { ok: true, ms: T + 500, kind: 's' });
  assert.deepEqual(parseInput('-1'), { ok: true, ms: -1000, kind: 's' });
  assert.deepEqual(parseInput('1709632800', 'ms'), { ok: true, ms: 1709632800, kind: 'ms' });
  assert.deepEqual(parseInput('99999999999999999999999'), { ok: false, error: 'outOfRange' });
});

test('ISO 8601 strings are read, with or without a zone', () => {
  assert.deepEqual(parseInput('2024-03-05T10:00:00Z'), { ok: true, ms: T, kind: 'iso' });
  assert.deepEqual(parseInput('2024-03-05 10:00:00z'), { ok: true, ms: T, kind: 'iso' });
  assert.deepEqual(parseInput('2024-03-05T12:00:00+02:00'), { ok: true, ms: T, kind: 'iso' });
  assert.deepEqual(parseInput('2024-03-05T12:00+0200'), { ok: true, ms: T, kind: 'iso' });
  assert.deepEqual(parseInput('2024-03-05T10:00:00.123456Z'), { ok: true, ms: T + 123, kind: 'iso' });
  assert.deepEqual(parseInput('2024-03-05'), { ok: true, ms: Date.UTC(2024, 2, 5), kind: 'iso' });
  assert.deepEqual(parseInput('2024-03-05T10:00:00').ok, true, 'local time');
  assert.deepEqual(parseInput('2024-13-45'), { ok: false, error: 'invalid' });
});

test('other date text goes through the engine; garbage is refused', () => {
  assert.deepEqual(parseInput('Tue, 05 Mar 2024 10:00:00 +0000'), { ok: true, ms: T, kind: 'text' });
  assert.deepEqual(parseInput('not a date'), { ok: false, error: 'invalid' });
  assert.deepEqual(parseInput('   '), { ok: false, error: 'empty' });
});

test('RFC 2822 is written in UTC', () => {
  assert.deepEqual(toRfc2822(T), 'Tue, 05 Mar 2024 10:00:00 +0000');
  assert.deepEqual(toRfc2822(0), 'Thu, 01 Jan 1970 00:00:00 +0000');
});

test('day of the year and ISO week', () => {
  assert.deepEqual(dayOfYear(2024, 1, 1), 1);
  assert.deepEqual(dayOfYear(2024, 3, 5), 65);
  assert.deepEqual(dayOfYear(2024, 12, 31), 366);
  assert.deepEqual(dayOfYear(2023, 12, 31), 365);
  assert.deepEqual(formatIsoWeek(isoWeek(2024, 3, 5)), '2024-W10');
  // Edges: early January in the previous year's week, late December in next year's.
  assert.deepEqual(formatIsoWeek(isoWeek(2021, 1, 3)), '2020-W53');
  assert.deepEqual(formatIsoWeek(isoWeek(2019, 12, 30)), '2020-W01');
  assert.deepEqual(formatIsoWeek(isoWeek(2026, 1, 1)), '2026-W01');
  assert.deepEqual(formatIsoWeek(isoWeek(2027, 1, 1)), '2026-W53');
});

test('date parts follow the time zone', () => {
  const lateUtc = Date.UTC(2024, 2, 5, 23, 30);
  assert.deepEqual(datePartsIn(lateUtc, 'UTC'), { year: 2024, month: 3, day: 5 });
  assert.deepEqual(datePartsIn(lateUtc, 'Asia/Tokyo'), { year: 2024, month: 3, day: 6 });
  assert.deepEqual(isValidTimeZone('Europe/Paris'), true);
  assert.deepEqual(isValidTimeZone('Mars/Olympus_Mons'), false);
  assert.deepEqual(isValidTimeZone(''), false);
});

test('relative times read naturally, in the app language', () => {
  const now = T;
  const H = 3_600_000;
  assert.deepEqual(relativeParts(now + 3 * 24 * H, now), { value: 3, unit: 'day' });
  assert.deepEqual(relativeParts(now - 2 * H, now), { value: -2, unit: 'hour' });
  assert.deepEqual(relativeParts(now + 2000, now), { value: 0, unit: 'second' });
  assert.deepEqual(relativeParts(now - 400 * 24 * H, now), { value: -1, unit: 'year' });
  assert.deepEqual(formatRelative(now + 3 * 24 * H, now, 'en'), 'in 3 days');
  assert.deepEqual(formatRelative(now - 2 * H, now, 'en'), '2 hours ago');
  assert.deepEqual(formatRelative(now + 24 * H, now, 'en'), 'tomorrow');
  assert.deepEqual(formatRelative(now - 2 * H, now, 'fr'), 'il y a 2 heures');
  assert.deepEqual(formatRelative(now, now, 'en'), 'now');
});

report();
