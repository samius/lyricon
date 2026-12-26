// Vyrenderuje PNG ikony z icons/*.svg v headless Chromiu (na atlasu není ImageMagick).
// apple-touch-icon je z maskable.svg (iOS si rohy zakulatí sám, průhledné by vyplnil černou).
// Výsledné PNG jsou v repu; spouští se jen po změně SVG: `npm run icons`.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');

const dir = path.join(__dirname, '..', 'icons');
const OUT = [
  ['icon.svg', 'icon-192.png', 192],
  ['icon.svg', 'icon-512.png', 512],
  ['maskable.svg', 'maskable-512.png', 512],
  ['maskable.svg', 'apple-touch-icon.png', 180],
];

async function main() {
  const browser = await chromium.launch();
  try {
    for (const [svg, png, size] of OUT) {
      const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
      const data = 'data:image/svg+xml;base64,' + fs.readFileSync(path.join(dir, svg)).toString('base64');
      await page.setContent(`<style>html,body{margin:0;background:transparent}img{display:block;width:${size}px;height:${size}px}</style><img src="${data}">`);
      await page.waitForFunction(() => document.images[0].complete);
      await page.screenshot({ path: path.join(dir, png), omitBackground: true });
      await page.close();
      console.log(`icons/${png} (${size}×${size})`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
