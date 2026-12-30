// Screenshoty aplikace pro úvodní stránku (landing/img/*.webp) s vestavěnou ukázkovou písní (src/demo.js).
// Soubory repa se podávají lokálně pod adresou https://app.lyricon.cz (route v Playwrightu, nic nejde do sítě),
// aby dialogy ukazovaly to, co uvidí uživatel na ostré adrese (odkaz ke sdílení, Přihlásit přes GitHub).
// Ruční nástroj (headless Chromium z playwright-core), není součástí npm test:
//   npm run landing:shots [-- <výstupní složka>]     výchozí složka landing/img
// Výstupy (světlý i tmavý režim, -light / -dark):
//   psani-*.webp          1400×950  Psaní na tabletu na šířku (980×665, 2×), vybraný řádek s akordy a variantami
//   psani-telefon-*.webp  600×800   Psaní na telefonu (390×780, 2×), od nadpisu sloky po 4. řádek s akordy
//   varianty-*.webp       560×833   telefon: list Řádek se zněními řádku
//   sdilet-*.webp         840×501   dialog Sdílet
//   uloziste-*.webp       760×722   dialog Úložiště a záloha (sbalené „Co Lyricon na GitHubu smí?“) po tlačítka
//                                   zálohy, dole stejný okraj jako nahoře
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');

const root = path.join(__dirname, '..', '..');
const out = path.resolve(process.argv[2] || path.join(root, 'landing', 'img'));
const ORIGIN = 'https://app.lyricon.cz';
const QUALITY = Number(process.env.LANDING_WEBP_Q) || 0.6;
/** @type {Record<string, string>} */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };

/**
 * Čeká, až výraz ve stránce platí (waitForFunction pod CSP aplikace nejde – unsafe-eval).
 * @param {import('playwright-core').Page} p @param {string} expr
 */
async function waitFor(p, expr, ms = 5000) {
  const end = Date.now() + ms;
  for (;;) {
    if (await p.evaluate(expr)) return;
    if (Date.now() > end) throw new Error('nesplněno: ' + expr);
    await p.waitForTimeout(50);
  }
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  // Zmenšení, ořez od horního okraje a převod do WebP na prázdné stránce (bez CSP aplikace).
  const tool = await browser.newPage();
  /** @param {Buffer} png @param {number} w @param {number} h @param {string} file */
  const save = async (png, w, h, file) => {
    const url = await tool.evaluate(async ([src, w, h, q]) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const k = Math.max(w / img.naturalWidth, h / img.naturalHeight);
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, (w - img.naturalWidth * k) / 2, 0, img.naturalWidth * k, img.naturalHeight * k);
      return c.toDataURL('image/webp', q);
    }, /** @type {[string, number, number, number]} */ (['data:image/png;base64,' + png.toString('base64'), w, h, QUALITY]));
    fs.writeFileSync(path.join(out, file), Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
    console.log(file);
  };

  for (const scheme of ['light', 'dark']) {
    for (const mobile of [false, true]) {
      const [w, h] = mobile ? [390, 780] : [980, 640];
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, colorScheme: /** @type {'light' | 'dark'} */ (scheme), hasTouch: mobile, isMobile: mobile, serviceWorkers: 'block', locale: 'cs-CZ' });
      await ctx.route('**/*', (route) => {
        const u = new URL(route.request().url());
        if (u.origin !== ORIGIN) return route.abort();
        const f = path.join(root, u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname));
        if (!f.startsWith(root + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return route.fulfill({ status: 404, body: '' });
        return route.fulfill({ status: 200, contentType: MIME[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
      });
      // Tipy k důrazu a akordům (jednorázové lišty) jsou na snímcích už zavřené.
      await ctx.addInitScript(() => {
        localStorage.setItem('lyricon:stress-tip', '1');
        localStorage.setItem('lyricon:chord-tip', '1');
      });
      const p = await ctx.newPage();
      const blur = async () => {
        await p.evaluate(`document.activeElement && document.activeElement.blur()`);
        await p.waitForTimeout(300);
      };
      await p.goto(ORIGIN + '/');
      await waitFor(p, `!!document.querySelector('#library .demo-song')`);
      // Knihovna je na telefonu skrytá, tlačítko ukázky ale v DOM je.
      await p.evaluate(`document.querySelector('#library .demo-song').click()`);
      await waitFor(p, `document.querySelectorAll('#editor .line').length >= 6`);
      await p.waitForTimeout(400);
      const sfx = '-' + scheme + '.webp';
      if (mobile) {
        await blur();
        // Stránka posunutá tak, aby výřez končil pod 4. řádkem (Bory šumí): hlavička i nadpis sloky zůstanou,
        // místo prázdného místa nad slokou jsou vidět řádky s akordy.
        await p.evaluate(`window.scrollBy(0, Math.max(0, document.querySelectorAll('#editor .line')[3].getBoundingClientRect().bottom - 520))`);
        await p.waitForTimeout(300);
        await save(await p.screenshot({ clip: { x: 0, y: 0, width: 390, height: 520 } }), 600, 800, 'psani-telefon' + sfx);
        await p.evaluate(`window.scrollTo(0, 0)`);
        await p.waitForTimeout(300);
        await p.locator('#editor .line.multi .count').first().tap();
        await waitFor(p, `!!document.querySelector('#panel .variant')`);
        await p.waitForTimeout(700);
        await save(await p.screenshot({ clip: { x: 0, y: 0, width: 390, height: 580 } }), 560, 833, 'varianty' + sfx);
      } else {
        // Řádek 3 ukázky (Voda hučí) má akordy, víc znění a poznámku: panel Řádek ukáže znění s akordy.
        await p.locator('#editor .line.multi textarea.text').nth(2).click();
        await waitFor(p, `document.querySelectorAll('#panel .variant').length >= 2`);
        // Bez kurzoru v poli: řádek zůstane vybraný a panel Řádek otevřený, důraz se kreslí podtržením jako
        // u ostatních řádků (s kurzorem by byl zápis velkými písmeny a rámeček fokusu).
        await blur();
        await p.waitForTimeout(400);
        // Vyšší okno jen pro tenhle snímek; dialogy níž se fotí v původní výšce okna.
        await p.setViewportSize({ width: 980, height: 665 });
        await p.waitForTimeout(300);
        await save(await p.screenshot(), 1400, 950, 'psani' + sfx);
        await p.setViewportSize({ width: w, height: h });
        await p.waitForTimeout(300);
        await p.click('#share');
        await waitFor(p, `!!document.querySelector('dialog[open]')`);
        await p.waitForTimeout(500);
        await blur();
        await save(await p.locator('dialog[open]').screenshot(), 840, 501, 'sdilet' + sfx);
        await p.keyboard.press('Escape');
        await waitFor(p, `!document.querySelector('dialog[open]')`);
        await p.keyboard.press('Alt+u');
        await waitFor(p, `!!document.querySelector('dialog[open] summary')`);
        await p.waitForTimeout(400);
        await blur();
        await save(await p.locator('dialog[open]').screenshot(), 760, 722, 'uloziste' + sfx);
      }
      await ctx.close();
    }
  }
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
