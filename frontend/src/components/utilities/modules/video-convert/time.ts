/**
 * Times as people type them: `90`, `1:30`, `1:30.5`, `01:02:03`, a comma
 * for the decimals (`12,5`). `null` when empty or not a time.
 */
export function parseTime(text: string): number | null {
  const value = text.trim().replace(',', '.');
  if (!value) return null;
  const parts = value.split(':');
  if (parts.length > 3) return null;

  let seconds = 0;
  for (const [i, part] of parts.entries()) {
    // Only the last part may carry decimals: `1.5:30` is not a time.
    const pattern = i === parts.length - 1 ? /^\d+(\.\d+)?$/ : /^\d+$/;
    if (!pattern.test(part)) return null;
    seconds = seconds * 60 + Number(part);
  }
  return Number.isFinite(seconds) ? seconds : null;
}

/** Empty, or a time `parseTime` understands. */
export function isTimeValid(text: string): boolean {
  return text.trim() === '' || parseTime(text) !== null;
}

/** `75.25` → `1:15.25`, `3725` → `1:02:05`, `5` → `0:05`. */
export function formatTime(seconds: number): string {
  const total = Math.max(0, Math.round(seconds * 100) / 100);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = total - hours * 3600 - minutes * 60;

  const whole = Math.floor(rest);
  const fraction = Math.round((rest - whole) * 100);
  const secs = `${String(whole).padStart(2, '0')}${fraction ? `.${String(fraction).padStart(2, '0').replace(/0$/, '')}` : ''}`;

  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${secs}` : `${minutes}:${secs}`;
}

/** Seconds as an ffmpeg argument: `12.5`, never `1e-7`. */
export function ffmpegSeconds(seconds: number): string {
  return String(Math.round(Math.max(0, seconds) * 1000) / 1000);
}
