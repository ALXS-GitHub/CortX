/**
 * Tests for the Video utility's times and ffmpeg arguments.
 *
 *     bun run test      (node --test "src/**\/*.test.ts")
 */
import { buildPlan, DEFAULT_OPTIONS, EMPTY_PROBE, outputExtension, readProbe, scaleFilter, type Probe, type VideoOptions } from './args.ts';
import { formatTime, isTimeValid, parseTime } from './time.ts';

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
  console.log(`video-convert: ${passed} passed, ${failures.length} failed`);
  if (failures.length) {
    for (const f of failures) console.log(`  x ${f}`);
    throw new Error(`${failures.length} video-convert test(s) failed`);
  }
}

const probe: Probe = { duration: 60, width: 1920, height: 1080, size: 1000, hasAudio: true };
const opts = (patch: Partial<VideoOptions>): VideoOptions => ({ ...DEFAULT_OPTIONS, ...patch });
const noTimes = { start: '', end: '' };

test('times are read the way people type them', () => {
  assert.deepEqual(parseTime('90'), 90);
  assert.deepEqual(parseTime('1:30'), 90);
  assert.deepEqual(parseTime(' 1:30.5 '), 90.5);
  assert.deepEqual(parseTime('12,5'), 12.5);
  assert.deepEqual(parseTime('01:02:03'), 3723);
  assert.deepEqual(parseTime(''), null);
  assert.deepEqual(parseTime('1.5:30'), null);
  assert.deepEqual(parseTime('abc'), null);
  assert.deepEqual(parseTime('1:2:3:4'), null);
  assert.deepEqual(parseTime('-5'), null);
  assert.deepEqual(isTimeValid(''), true);
  assert.deepEqual(isTimeValid('x'), false);
});

test('times are shown as m:ss', () => {
  assert.deepEqual(formatTime(5), '0:05');
  assert.deepEqual(formatTime(75.25), '1:15.25');
  assert.deepEqual(formatTime(75.5), '1:15.5');
  assert.deepEqual(formatTime(3725), '1:02:05');
  assert.deepEqual(parseTime(formatTime(75.25)), 75.25);
});

test('ffprobe output is read, a cover picture is not the video', () => {
  const read = readProbe({
    format: { duration: '12.500000', size: '2048' },
    streams: [
      { codec_type: 'video', width: 600, height: 600, disposition: { attached_pic: 1 } },
      { codec_type: 'video', width: 1280, height: 720, disposition: { attached_pic: 0 } },
      { codec_type: 'audio' },
    ],
  });
  assert.deepEqual(read, { duration: 12.5, width: 1280, height: 720, size: 2048, hasAudio: true });
  // The fallback without ffprobe: a duration, no streams.
  assert.deepEqual(readProbe({ format: { duration: '3', size: null }, streams: [] }), { ...EMPTY_PROBE, duration: 3 });
  assert.deepEqual(readProbe(null), EMPTY_PROBE);
});

test('a GIF: palette, width capped to the source, loop, its length', () => {
  const plan = buildPlan('/v/in.mp4', 'mp4', opts({ action: 'gif', gifWidth: 4000, gifQuality: 'small', gifLoop: false }), probe, { start: '0:58', end: '' });
  assert.deepEqual(plan.ok, true);
  if (!plan.ok) return;
  assert.deepEqual(plan.args.slice(0, 9), ['-hide_banner', '-nostdin', '-y', '-ss', '58', '-t', '5', '-i', '/v/in.mp4']);
  assert.deepEqual(
    plan.args[10],
    'fps=12,scale=1920:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=64[p];[b][p]paletteuse=dither=bayer:bayer_scale=5',
  );
  assert.deepEqual(plan.args.slice(-2), ['-loop', '-1']);
  assert.deepEqual(plan.seconds, 2, 'only 2 s left after 0:58');
});

test('a trim: stream copy or exact, start and end checked', () => {
  const fast = buildPlan('/v/in.mov', 'mov', opts({ action: 'trim' }), probe, { start: '10', end: '0:20' });
  assert.deepEqual(fast.ok && fast.args, ['-hide_banner', '-nostdin', '-y', '-ss', '10', '-t', '10', '-i', '/v/in.mov', '-c', 'copy', '-avoid_negative_ts', 'make_zero']);
  assert.deepEqual(fast.ok && fast.seconds, 10);
  const exact = buildPlan('/v/in.webm', 'webm', opts({ action: 'trim', trimFast: false }), probe, { start: '', end: '' });
  assert.deepEqual(exact.ok && exact.args.includes('libvpx-vp9'), true);
  assert.deepEqual(exact.ok && exact.seconds, 60);
  assert.deepEqual(buildPlan('i', 'mp4', opts({ action: 'trim' }), probe, { start: '20', end: '10' }), { ok: false, problem: 'endBeforeStart' });
  assert.deepEqual(buildPlan('i', 'mp4', opts({ action: 'trim' }), probe, { start: 'x', end: '' }), { ok: false, problem: 'badStart' });
  assert.deepEqual(buildPlan('i', 'mp4', opts({ action: 'trim' }), probe, { start: '', end: 'y' }), { ok: false, problem: 'badEnd' });
  assert.deepEqual(buildPlan('i', 'mp4', opts({ action: 'gif' }), probe, { start: '61', end: '' }), { ok: false, problem: 'startAfterEnd' });
});

test('audio: codec and bitrate, none for lossless, none without a track', () => {
  const mp3 = buildPlan('i', 'mp4', opts({ action: 'audio', audioFormat: 'mp3', audioBitrate: 256 }), probe, noTimes);
  assert.deepEqual(mp3.ok && mp3.args.slice(3), ['-i', 'i', '-vn', '-sn', '-dn', '-c:a', 'libmp3lame', '-b:a', '256k']);
  const flac = buildPlan('i', 'mp4', opts({ action: 'audio', audioFormat: 'flac' }), probe, noTimes);
  assert.deepEqual(flac.ok && flac.args.includes('-b:a'), false);
  assert.deepEqual(buildPlan('i', 'mp4', opts({ action: 'audio' }), { ...probe, hasAudio: false }, noTimes), { ok: false, problem: 'noAudio' });
  assert.deepEqual(outputExtension(opts({ action: 'audio', audioFormat: 'ogg' }), 'mp4'), 'ogg');
});

test('compress: CRF per level, the short side capped', () => {
  const plan = buildPlan('i', 'mov', opts({ action: 'compress', compressLevel: 'strong', compressMax: '720' }), probe, noTimes);
  assert.deepEqual(plan.ok && plan.args.slice(5, 7), ['-vf', 'scale=-2:720,setsar=1']);
  assert.deepEqual(plan.ok && plan.args.includes('32'), true);
  assert.deepEqual(scaleFilter('720', { ...probe, width: 1080, height: 1920 }), ['-vf', 'scale=720:-2,setsar=1']);
  assert.deepEqual(scaleFilter('1080', probe), [], 'already 1080p');
  assert.deepEqual(scaleFilter('480', EMPTY_PROBE), ['-vf', "scale=-2:'min(480,ih)',setsar=1"]);
  assert.deepEqual(outputExtension(opts({ action: 'compress' }), 'mov'), 'mp4');
});

test('convert: H.264 for MP4/MOV/MKV, VP9 for WebM', () => {
  const mkv = buildPlan('i', 'mp4', opts({ action: 'convert', convertTo: 'mkv' }), probe, noTimes);
  assert.deepEqual(mkv.ok && mkv.args.includes('libx264') && !mkv.args.includes('+faststart'), true);
  const webm = buildPlan('i', 'mp4', opts({ action: 'convert', convertTo: 'webm' }), probe, noTimes);
  assert.deepEqual(webm.ok && webm.args.includes('libopus'), true);
  assert.deepEqual(outputExtension(opts({ action: 'trim' }), 'mkv'), 'mkv');
});

report();
