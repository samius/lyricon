// Screenshoty aplikace pro úvodní stránku (landing/img/*.webp) s vestavěnou ukázkovou písní (src/demo.js).
// Soubory repa se podávají lokálně pod adresou https://app.lyricon.cz (route v Playwrightu, nic nejde do sítě),
// aby dialogy ukazovaly to, co uvidí uživatel na ostré adrese (odkaz ke sdílení, Přihlásit přes Google a přes GitHub).
// Písmo: system-ui je na každém stroji jiné, proto se k podávanému app.css připojí pevné rodiny DejaVu
// (FONTS níže). Stejný stroj i jiný stroj s DejaVu pak dají stejné snímky; soubory aplikace se nemění.
// Ruční nástroj (headless Chromium z playwright-core), není součástí npm test:
//   npm run landing:shots [-- <výstupní složka>]     výchozí složka landing/img
// Výstupy (světlý i tmavý režim, -light / -dark):
//   psani-*.webp          1400×950  Psaní na tabletu na šířku (980×665, 2×), vybraný řádek s akordy a variantami
//   psani-telefon-*.webp  600×800   Psaní na telefonu (390×780, 2×), od nadpisu sloky po 4. řádek s akordy
//   varianty-*.webp       560×833   telefon: list Řádek se zněními řádku
//   sdilet-*.webp         840×501   dialog Sdílet
//   uloziste-*.webp       760×875   dialog Úložiště a záloha od nadpisu po „Pokročilé: vlastní token“: obě
//                                   přihlášení (Přihlásit přes Google, Přihlásit přes GitHub)
//   pisen-*.webp          600×1380  panel Píseň (tlačítko Píseň v liště): sekce Akordy (Zapsat akord, transpozice,
//                                   capo, zápis), Důraz a Slabiky
//   zpevnik-*.webp        760×687   zpěvník (Čtení → Zpěvník): levý horní roh stránky A4 v náhledu 1 : 1, píseň s akordy
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');

const root = path.join(__dirname, '..', '..');
const out = path.resolve(process.argv[2] || path.join(root, 'landing', 'img'));
const ORIGIN = 'https://app.lyricon.cz';
const QUALITY = Number(process.env.LANDING_WEBP_Q) || 0.6;
/** Pevné písmo snímků (tokeny z app.css). */
const FONTS = '\n:root { --font-sans: "DejaVu Sans", sans-serif; --font-serif: "DejaVu Serif", serif; --font-mono: "DejaVu Sans Mono", monospace; }\n';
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
        const body = fs.readFileSync(f);
        return route.fulfill({ status: 200, contentType: MIME[path.extname(f)] || 'application/octet-stream', body: u.pathname === '/app.css' ? Buffer.concat([body, Buffer.from(FONTS)]) : body });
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
      /**
       * Výřez okna (CSS px) uložený na šířku `ow`; výška podle poměru stran výřezu, takže se nic neořízne.
       * @param {{ x: number, y: number, width: number, height: number }} clip @param {number} ow @param {string} file
       */
      const cut = async (clip, ow, file) => save(await p.screenshot({ clip }), ow, Math.round(ow * clip.height / clip.width), file);
      /** Obdélník prvku v okně. @param {string} sel @returns {Promise<{ x: number, y: number, width: number, height: number, bottom: number }>} */
      const box = (sel) => p.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, bottom: r.bottom }; })()`);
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
        // Panel Píseň: okno tak vysoké, aby se sekce Akordy, Důraz a Slabiky vešly bez posouvání. Výřez je panel
        // od horního okraje po mezeru za sekcí Slabiky (další sekce začíná linkou).
        await p.setViewportSize({ width: w, height: 1000 });
        await p.click('#song-btn');
        await waitFor(p, `document.querySelectorAll('#panel .sp-sec').length >= 3`);
        await blur();
        const panel = await box('#panel');
        const secs = await box('#panel .sp-sec:nth-of-type(3)');
        await cut({ x: panel.x, y: panel.y, width: panel.width, height: Math.round(secs.bottom - panel.y) + 12 }, 600, 'pisen' + sfx);
        await p.click('#song-btn');
        await waitFor(p, `!document.querySelector('#panel .sp-sec')`);
        await p.setViewportSize({ width: w, height: h });
        await p.waitForTimeout(300);
        await p.click('#share');
        await waitFor(p, `!!document.querySelector('dialog[open]')`);
        await p.waitForTimeout(500);
        await blur();
        await save(await p.locator('dialog[open]').screenshot(), 840, 501, 'sdilet' + sfx);
        await p.keyboard.press('Escape');
        await waitFor(p, `!document.querySelector('dialog[open]')`);
        // Úložiště a záloha: ve vyšším okně se dialog neposouvá. Výřez od horního okraje dialogu po sbalené
        // „Pokročilé: vlastní token“, řez v půli mezery před sekcí Záloha do souboru. Obě přihlášení musí být vidět.
        await p.setViewportSize({ width: w, height: 1300 });
        await p.keyboard.press('Alt+u');
        await waitFor(p, `!!document.querySelector('dialog[open] .gd-login') && !!document.querySelector('dialog[open] .gh-login')`);
        await p.waitForTimeout(400);
        await blur();
        const dlg = await box('dialog[open]');
        const last = await box('dialog[open] details.gh-pat summary');
        const next = await box('dialog[open] .backup-section');
        await cut({ x: dlg.x, y: dlg.y, width: dlg.width, height: Math.round((last.bottom + next.y) / 2 - dlg.y) }, 760, 'uloziste' + sfx);
        await p.keyboard.press('Escape');
        await waitFor(p, `!document.querySelector('dialog[open]')`);
        // Zpěvník: okno 1202 px dá náhled stránky A4 skoro 1 : 1. Výřez je levý horní roh samotné stránky (bílý
        // papír ve světlém i tmavém režimu); píseň končí nad dolním okrajem výřezu a vpravo od textu je stránka
        // prázdná, takže se nic neusekne.
        await p.setViewportSize({ width: 1202, height: 800 });
        await p.keyboard.press('Alt+3');
        await waitFor(p, `!!document.querySelector('#reader [data-focus="reader-book"]')`);
        await p.click('#reader [data-focus="reader-book"]');
        await waitFor(p, `!!document.querySelector('dialog[open] .sb-sheet')`);
        await p.waitForTimeout(1200);
        await blur();
        const sheet = await box('dialog[open] .sb-sheet');
        await cut({ x: sheet.x, y: sheet.y, width: 520, height: 470 }, 760, 'zpevnik' + sfx);
      }
      await ctx.close();
    }
  }
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
