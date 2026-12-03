// Draws the demo wallpapers (`wallpapers.html`) and saves them in `themes/`,
// next to the theme files that use them. Needs Playwright with Chromium.
//
//     node scripts/screenshots/wallpapers.cjs
const { chromium } = require('playwright');
const { writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(pathToFileURL(join(__dirname, 'wallpapers.html')).href);
  const only = process.argv.slice(2);
  const names = (await page.evaluate(() => Object.keys(window.WALLPAPERS))).filter((n) => only.length === 0 || only.includes(n));
  for (const name of names) {
    const data = await page.evaluate((n) => {
      const cv = document.createElement('canvas');
      cv.width = 2400;
      cv.height = 1500;
      window.WALLPAPERS[n](cv);
      return cv.toDataURL('image/jpeg', 0.9);
    }, name);
    writeFileSync(join(__dirname, 'themes', `${name}.jpg`), Buffer.from(data.split(',')[1], 'base64'));
    console.log('wallpaper', name);
  }
  await browser.close();
})();
