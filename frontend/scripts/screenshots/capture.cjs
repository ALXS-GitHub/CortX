/**
 * Takes the README's screenshots from the demo mode (`demo.html`): the real
 * frontend, Tauri mocked, made-up projects, the themes of `themes/`.
 *
 *     node scripts/screenshots/capture.cjs            # every shot
 *     node scripts/screenshots/capture.cjs agent      # the shots whose name contains "agent"
 *
 * Starts Vite on port 5199 unless something already answers there. Writes
 * `images/readme/<name>.jpg` at the repository root, and `themes.jpg`, the
 * six generated themes side by side.
 */
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const FRONTEND = path.resolve(__dirname, '../..');
const OUT = path.resolve(FRONTEND, '../images/readme');
const PORT = 5199;
const BASE = `http://localhost:${PORT}/scripts/screenshots/demo.html`;
const SIZE = { width: 1600, height: 1000 };

/** name → the demo's query, and what to do before the picture. */
const SHOTS = [
  { name: 'projects', q: 'window=main&mode=light&scene=projects' },
  { name: 'project', q: 'window=main&mode=dark&scene=project' },
  { name: 'scripts', q: 'window=main&mode=light&scene=scripts' },
  { name: 'agents', q: 'window=main&mode=dark&scene=agents' },
  { name: 'terminal', q: 'window=terminal&mode=dark&theme=ember&scene=terminal' },
  { name: 'agent-view', q: 'window=terminal&mode=light&theme=petal&scene=agent', prepare: showPrompt },
  { name: 'agent-view-dark', q: 'window=terminal&mode=dark&theme=aurora&scene=agent', prepare: showPrompt },
  // The six generated themes, for the collage.
  { name: 'theme-petal', q: 'window=terminal&mode=light&theme=petal&scene=terminal', theme: true },
  { name: 'theme-lagoon', q: 'window=terminal&mode=light&theme=lagoon&scene=orbit', theme: true },
  { name: 'theme-dune', q: 'window=terminal&mode=light&theme=dune&scene=tidepool', theme: true },
  { name: 'theme-ember', q: 'window=terminal&mode=dark&theme=ember&scene=orbit', theme: true },
  { name: 'theme-abyss', q: 'window=terminal&mode=dark&theme=abyss&scene=terminal', theme: true },
  { name: 'theme-aurora', q: 'window=terminal&mode=dark&theme=aurora&scene=tidepool', theme: true },
];

/** The agent view opens at its end: bring the question back into sight. */
async function showPrompt(page) {
  await page.evaluate(() => {
    const el = [...document.querySelectorAll('p, div')].find((n) => n.childElementCount === 0 && n.textContent?.startsWith('Add a "Favorites" album'));
    el?.scrollIntoView({ block: 'start' });
    // A little air above it.
    let s = el?.parentElement;
    while (s && s.scrollHeight <= s.clientHeight) s = s.parentElement;
    if (s) s.scrollTop -= 24;
  });
}

async function up() {
  try {
    return (await fetch(BASE)).ok;
  } catch {
    return false;
  }
}

async function main() {
  const only = process.argv[2];
  const shots = only ? SHOTS.filter((s) => s.name.includes(only)) : SHOTS;
  fs.mkdirSync(OUT, { recursive: true });

  let vite = null;
  if (!(await up())) {
    vite = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], { cwd: FRONTEND, stdio: 'ignore' });
    for (let i = 0; i < 60 && !(await up()); i++) await new Promise((r) => setTimeout(r, 500));
  }

  const browser = await chromium.launch();
  try {
    // The first load lets Vite optimise its dependencies (and reload).
    const warm = await browser.newPage();
    await warm.goto(`${BASE}?window=main`);
    await warm.waitForTimeout(15000);
    await warm.close();

    for (const shot of shots) {
      const page = await browser.newPage({ viewport: SIZE, deviceScaleFactor: 2 });
      page.on('pageerror', (e) => console.error(`${shot.name}: ${e.message}`));
      await page.goto(`${BASE}?${shot.q}`);
      await page.waitForTimeout(6000);
      if (shot.prepare) {
        await shot.prepare(page);
        await page.waitForTimeout(500);
      }
      await page.screenshot({ path: path.join(OUT, `${shot.name}.jpg`), type: 'jpeg', quality: 88 });
      await page.close();
      console.log(`✓ ${shot.name}`);
    }

    if (!only || 'themes'.includes(only)) await collage(browser);
  } finally {
    await browser.close();
    vite?.kill();
  }
}

/** The six themes, two rows of three, on a quiet background. */
async function collage(browser) {
  const names = SHOTS.filter((s) => s.theme).map((s) => s.name);
  const cells = names
    .map((n) => {
      const data = fs.readFileSync(path.join(OUT, `${n}.jpg`)).toString('base64');
      return `<figure><img src="data:image/jpeg;base64,${data}"><figcaption>${n.replace('theme-', '')}</figcaption></figure>`;
    })
    .join('');
  const page = await browser.newPage({ viewport: { width: 1600, height: 760 }, deviceScaleFactor: 2 });
  await page.setContent(`<!doctype html><style>
    body { margin: 0; padding: 36px; background: #f4f3f1; font: 500 15px/1 system-ui, sans-serif; color: #55524d; }
    main { display: grid; grid-template-columns: repeat(3, 1fr); gap: 28px 28px; }
    figure { margin: 0; }
    img { width: 100%; display: block; border-radius: 10px; box-shadow: 0 1px 2px rgb(0 0 0 / .08), 0 10px 28px rgb(0 0 0 / .14); }
    figcaption { margin-top: 12px; text-align: center; text-transform: capitalize; letter-spacing: .02em; }
  </style><main>${cells}</main>`);
  await page.waitForTimeout(300);
  const box = await page.locator('body').boundingBox();
  await page.screenshot({ path: path.join(OUT, 'themes.jpg'), type: 'jpeg', quality: 90, clip: { x: 0, y: 0, width: 1600, height: Math.ceil(box.height) } });
  await page.close();
  for (const n of names) fs.rmSync(path.join(OUT, `${n}.jpg`));
  console.log('✓ themes');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
