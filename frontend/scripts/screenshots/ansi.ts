/**
 * What the demo's terminals print: made-up shell sessions and service logs,
 * with the shell integration marks (OSC 7 for the directory, OSC 133 around
 * each prompt and command) so CortX draws its command blocks as for a real
 * shell.
 */
const ESC = '\x1b';
const OSC = (s: string) => `${ESC}]${s}\x07`;
export const c = {
  reset: `${ESC}[0m`,
  bold: `${ESC}[1m`,
  dim: `${ESC}[2m`,
  red: `${ESC}[31m`,
  green: `${ESC}[32m`,
  yellow: `${ESC}[33m`,
  blue: `${ESC}[34m`,
  magenta: `${ESC}[35m`,
  cyan: `${ESC}[36m`,
  gray: `${ESC}[90m`,
  bred: `${ESC}[91m`,
  bgreen: `${ESC}[92m`,
  byellow: `${ESC}[93m`,
  bblue: `${ESC}[94m`,
  bmagenta: `${ESC}[95m`,
  bcyan: `${ESC}[96m`,
};
const nl = (s: string) => s.replace(/\n/g, '\r\n');

function prompt(dir: string, branch: string | null) {
  const name = dir.split('/').pop();
  return (
    OSC(`7;file://demo-mac${dir}`) +
    OSC('133;A') +
    `${c.bold}${c.cyan}${name}${c.reset}` +
    (branch ? ` on ${c.bold}${c.magenta} ${branch}${c.reset}` : '') +
    `\r\n${c.bold}${c.green}❯${c.reset} ` +
    OSC('133;B')
  );
}

/** One command and what it printed, as a shell with integration writes it. */
function run(dir: string, branch: string | null, command: string, output: string, exit = 0) {
  return prompt(dir, branch) + command + '\r\n' + OSC('133;C') + nl(output) + (output.endsWith('\n') ? '' : '\r\n') + OSC(`133;D;${exit}`);
}

/** A shell: commands run, then a fresh prompt. */
export function shell(dir: string, branch: string | null, commands: [string, string, number?][]) {
  return commands.map(([cmd, out, exit]) => run(dir, branch, cmd, out, exit ?? 0)).join('') + prompt(dir, branch);
}

const { reset: r, bold: b, dim, gray, green, yellow, byellow, cyan, bcyan, bblue, magenta, red } = c;

export const LUMEN = '/Users/demo/dev/lumen';
export const ORBIT = '/Users/demo/dev/orbit';
export const TIDEPOOL = '/Users/demo/dev/tidepool';

export const OUTPUT: Record<string, string> = {
  lumenShell: shell(LUMEN, 'main', [
    ['git status -sb', [`${green}## main${r}...${red}origin/main${r} [ahead ${green}2${r}]`, ` ${yellow}M${r} api/albums/albums.go`, ` ${yellow}M${r} web/src/albums/AlbumGrid.tsx`, `${red}??${r} web/src/albums/StarBadge.tsx`].join('\n')],
    [
      'git log --oneline --graph -7',
      [
        `* ${yellow}a41f9c2${r} ${b}(HEAD -> main)${r} Albums: drag photos between albums`,
        `* ${yellow}9e03b7d${r} API: paginate the timeline by cursor`,
        `* ${yellow}5c2d1e8${r} Worker: AVIF thumbnails, 40% smaller`,
        `${red}|${r}${green}\\${r}`,
        `${red}|${r} * ${yellow}77b8a10${r} ${b}(origin/maps)${r} Map view of where photos were taken`,
        `${red}|${r}${green}/${r}`,
        `* ${yellow}2f6e4c1${r} Upload: resume big files after a drop`,
      ].join('\n'),
    ],
    [
      'bun run build',
      [
        `${bcyan}vite v6.0.7${r} ${green}building for production...${r}`,
        `${green}✓${r} 1284 modules transformed.`,
        `${gray}dist/${r}index.html                   ${dim}  0.62 kB │ gzip:  0.38 kB${r}`,
        `${gray}dist/assets/${r}${magenta}index-C9xk2.css${r}      ${dim} 38.14 kB │ gzip:  7.92 kB${r}`,
        `${gray}dist/assets/${r}${cyan}index-Bq81f.js${r}       ${dim}214.70 kB │ gzip: 69.33 kB${r}`,
        `${green}✓ built in 2.41s${r}`,
      ].join('\n'),
    ],
    ['bun test api', [`${b}bun test${r} ${gray}v1.2.4${r}`, '', `${gray}api/timeline.test.ts:${r}`, `${green}✓${r} paginates by cursor ${gray}[3.12ms]${r}`, `${green}✓${r} keeps the order across pages ${gray}[1.04ms]${r}`, `${green}✓${r} hides private albums ${gray}[0.88ms]${r}`, '', ` ${green}24 pass${r}`, ` ${gray}0 fail${r}`, ` Ran 24 tests across 6 files. ${gray}[412.00ms]${r}`].join('\n')],
  ]),

  lumenApi: [
    `${gray}2026/11/30 09:12:01${r} ${bblue}INFO${r}  starting lumen-api ${gray}version=0.18.2${r}`,
    `${gray}2026/11/30 09:12:01${r} ${bblue}INFO${r}  database ready ${gray}pool=8 latency=1.2ms${r}`,
    `${gray}2026/11/30 09:12:01${r} ${bblue}INFO${r}  listening on ${cyan}http://localhost:4100${r}`,
    `${gray}2026/11/30 09:12:14${r} ${green}GET ${r} /api/timeline?cursor=0      ${green}200${r} ${gray}14ms${r}`,
    `${gray}2026/11/30 09:12:14${r} ${green}GET ${r} /api/albums                 ${green}200${r} ${gray}6ms${r}`,
    `${gray}2026/11/30 09:12:19${r} ${yellow}POST${r} /api/photos                 ${green}201${r} ${gray}182ms${r}`,
    `${gray}2026/11/30 09:12:19${r} ${bblue}INFO${r}  queued thumbnails ${gray}photo=8c1f sizes=3${r}`,
    `${gray}2026/11/30 09:12:23${r} ${green}GET ${r} /api/timeline?cursor=40     ${green}200${r} ${gray}11ms${r}`,
    `${gray}2026/11/30 09:12:31${r} ${byellow}WARN${r}  slow query ${gray}route=/api/search took=412ms${r}`,
    `${gray}2026/11/30 09:12:31${r} ${green}GET ${r} /api/search?q=beach         ${green}200${r} ${gray}415ms${r}`,
    '',
  ].join('\r\n'),

  lumenWeb: [
    '',
    `  ${b}${green}VITE${r} ${green}v6.0.7${r}  ${dim}ready in${r} ${b}312${r} ms`,
    '',
    `  ${green}➜${r}  ${b}Local${r}:   ${cyan}http://localhost:${b}5173${r}${cyan}/${r}`,
    `  ${green}➜${r}  ${dim}Network${r}: ${dim}use ${b}--host${r}${dim} to expose${r}`,
    `  ${green}➜${r}  ${dim}press ${b}h + enter${r}${dim} to show help${r}`,
    '',
    `${dim}9:14:02 AM${r} ${cyan}${b}[vite]${r} ${green}hmr update${r} ${dim}/src/albums/AlbumGrid.tsx${r}`,
    `${dim}9:14:09 AM${r} ${cyan}${b}[vite]${r} ${green}hmr update${r} ${dim}/src/albums/AlbumGrid.tsx, /src/index.css${r}`,
    '',
  ].join('\r\n'),

  lumenWorker: [
    `${gray}09:12:02${r} worker ready ${gray}queue=thumbnails concurrency=4${r}`,
    `${gray}09:12:19${r} ${green}✓${r} 8c1f  320w ${gray}avif 18 KB${r}`,
    `${gray}09:12:19${r} ${green}✓${r} 8c1f  960w ${gray}avif 96 KB${r}`,
    `${gray}09:12:20${r} ${green}✓${r} 8c1f 1920w ${gray}avif 241 KB${r}`,
    '',
  ].join('\r\n'),

  orbitShell: shell(ORBIT, 'feat/passes', [
    ['eza --tree --level 2 src', [`${bblue}src${r}`, `├── ${bblue}cli${r}`, `│   ├── mod.rs`, `│   └── table.rs`, `├── main.rs`, `├── ${bblue}passes${r}`, `│   ├── mod.rs`, `│   └── visible.rs`, `├── ${bblue}sky${r}`, `│   └── sun.rs`, `└── ${bblue}tle${r}`, `    ├── fetch.rs`, `    └── parse.rs`].join('\n')],
    ['cargo test', [`${b}${green}   Compiling${r} orbit v0.4.0 (${ORBIT})`, `${b}${green}    Finished${r} \`test\` profile [unoptimized + debuginfo] target(s) in 3.84s`, `${b}${green}     Running${r} unittests src/main.rs (target/debug/deps/orbit-3f9a)`, '', 'running 6 tests', `test tle::parses_two_line_elements ... ${green}ok${r}`, `test sky::sun_below_horizon_at_night ... ${green}ok${r}`, `test passes::finds_iss_passes ... ${green}ok${r}`, `test passes::merges_overlapping ... ${green}ok${r}`, `test passes::visible_needs_darkness ... ${green}ok${r}`, `test cli::prints_a_table ... ${green}ok${r}`, '', `test result: ${green}ok${r}. 6 passed; 0 failed; 0 ignored; finished in 0.21s`].join('\n')],
    ['orbit tonight --lat 48.85 --lon 2.35', [`${b}Visible passes tonight${r} ${gray}(Paris, clear sky)${r}`, '', `${gray}  SATELLITE         RISES   HIGHEST       SETS    MAG${r}`, `  ${bcyan}ISS (ZARYA)${r}      21:04   ${b}21:07  74°${r}   21:11   ${byellow}-3.4${r}`, `  ${bcyan}TIANGONG${r}         21:38   21:41  38°    21:44   -1.6`, `  ${bcyan}HUBBLE${r}           22:15   22:18  29°    22:20    1.8`, '', `${green}→${r} best: ${b}ISS at 21:07${r}, look ${b}south-west${r}`].join('\n')],
  ]),

  tidepoolShell: shell(TIDEPOOL, 'main', [
    ['uv run pytest -q', [`${green}........................................${r} ${gray}[ 71%]${r}`, `${green}................${r}                         ${gray}[100%]${r}`, `${green}56 passed${r} in 1.42s`].join('\n')],
    ['uv run tidepool report --since 24h', [`${b}Buoys, last 24 h${r}`, '', `${gray}  BUOY        WAVES   PERIOD   WATER    STATUS${r}`, `  north-07    1.8 m   9.2 s    14.1°    ${green}● ok${r}`, `  reef-03     0.9 m   6.4 s    16.8°    ${green}● ok${r}`, `  cape-12     3.1 m   11.7 s   12.9°    ${yellow}● swell${r}`, `  bay-01      —       —        —        ${red}● offline 3h${r}`, '', `${gray}4 buoys, 3 reporting, 2 216 readings${r}`].join('\n')],
  ]),
};
