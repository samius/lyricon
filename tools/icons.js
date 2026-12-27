// Exporty loga a ikon (redesign kap. 9) z originálů loga v headless Chromiu (playwright-core, bez další závislosti;
// na atlasu není ImageMagick). Originály v repu nejsou (jsou od autora jen pro tento projekt), proto se složka
// s nimi předává parametrem:
//   npm run icons -- <složka s originály>
// Složka musí obsahovat průhledná PNG ikona.png, logo-vodorovne.png a logo-svisle-s-podtitulem.png.
// Výsledné soubory jsou v repu; skript se pouští jen po změně loga nebo kompozice.
//
// Výstupy (všechny motivy oříznuté na obrys z alfa kanálu, vycentrované podle obrysu, ne podle plátna):
//   icons/brand/logo-h.webp           vodorovné logo do hlavičky, výška 40 px (zobrazeno 20 px, 2×)
//   icons/icon-192.png, icon-512.png  navy přechod, zaoblení 22 %, rohy průhledné, motiv na výšku 72 %
//   icons/maskable-192.png, -512.png  navy přes celé plátno, motiv 60 % (celý v bezpečném kruhu 80 %)
//   icons/apple-touch-icon.png        180, bez průhlednosti a zaoblení (iOS zaoblí sám), motiv 68 %
//   favicon.ico (16 + 32)             navy čtverec 22 %, motiv 84 %; i do landing/
//   og-image.png                      1200×630 pro aplikaci i landing (landing/og-image.png), s paletou
//                                     přes tools/png-palette.js (z ~290 kB na ~100 kB bez viditelné změny)
//   landing/img/logo-svisle-400.webp + .png  svislé logo s podtitulem, šířka 400 px (zobrazeno 200–240 px)
//   landing/apple-touch-icon.png      kopie ikony pro úvodní stránku
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');
const { toPalette } = require('./png-palette.js');

const root = path.join(__dirname, '..');
const NAVY = '#141b3d';
/** Přechod ikony a hero (DESIGN.md, Barvy). */
const NAVY_BG = 'radial-gradient(circle at 50% 45%, #1f2b6b 0%, #18225a 45%, #131d38 100%)';
const OG_TEXT = 'Texty písní s variantami řádků';

/** @param {string} dir */
function sources(dir) {
  const names = { icon: 'ikona.png', h: 'logo-vodorovne.png', v: 'logo-svisle-s-podtitulem.png' };
  /** @type {Record<string, string>} */
  const out = {};
  for (const [k, f] of Object.entries(names)) {
    const p = path.join(dir, f);
    if (!fs.existsSync(p)) throw new Error('chybí ' + p);
    out[k] = 'data:image/png;base64,' + fs.readFileSync(p).toString('base64');
  }
  return out;
}

/** ICO se dvěma PNG obrázky (Windows Vista+ a všechny dnešní prohlížeče berou PNG uvnitř ICO). @param {Buffer[]} pngs */
function ico(pngs) {
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pngs.length, 4);
  let off = head.length;
  pngs.forEach((b, i) => {
    const w = b.readUInt32BE(16);
    const e = 6 + 16 * i;
    head.writeUInt8(w >= 256 ? 0 : w, e);
    head.writeUInt8(w >= 256 ? 0 : w, e + 1);
    head.writeUInt16LE(1, e + 4); // barevné roviny
    head.writeUInt16LE(32, e + 6); // bitů na pixel
    head.writeUInt32LE(b.length, e + 8);
    head.writeUInt32LE(off, e + 12);
    off += b.length;
  });
  return Buffer.concat([head, ...pngs]);
}

/** @param {string} rel @param {Buffer} buf */
function write(rel, buf) {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, buf);
  console.log(`${rel} (${buf.length} B)`);
}

/** Data URL → Buffer. @param {string} url */
const fromUrl = (url) => Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');

async function main() {
  const dir = process.argv[2];
  if (!dir) throw new Error('použití: npm run icons -- <složka s originály loga>');
  const src = sources(path.resolve(dir));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
    // Ořez na obrys motivu podle alfy (práh 8/255, ať okraj vyhlazení neroztáhne rámeček) + 2 % okraj.
    /** @type {Record<string, string>} */
    const crop = await page.evaluate(async (srcs) => {
      /** @type {Record<string, string>} */
      const out = {};
      for (const [k, url] of Object.entries(srcs)) {
        const img = new Image();
        img.src = url;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
        g.drawImage(img, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height).data;
        let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
        for (let y = 0; y < c.height; y++) {
          for (let x = 0; x < c.width; x++) {
            if (d[(y * c.width + x) * 4 + 3] > 8) {
              if (x < x0) x0 = x;
              if (x > x1) x1 = x;
              if (y < y0) y0 = y;
              if (y > y1) y1 = y;
            }
          }
        }
        const m = Math.round(0.02 * Math.max(x1 - x0, y1 - y0));
        x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m);
        x1 = Math.min(c.width - 1, x1 + m); y1 = Math.min(c.height - 1, y1 + m);
        const o = document.createElement('canvas');
        o.width = x1 - x0 + 1;
        o.height = y1 - y0 + 1;
        /** @type {CanvasRenderingContext2D} */ (o.getContext('2d')).drawImage(c, -x0, -y0);
        out[k] = o.toDataURL('image/png');
      }
      return out;
    }, src);

    /** Vykreslí HTML do PNG daného rozměru. @param {number} w @param {number} h @param {string} body @param {boolean} [transparent] */
    const shot = async (w, h, body, transparent = false) => {
      await page.setViewportSize({ width: w, height: h });
      await page.setContent(`<!DOCTYPE html><style>html,body{margin:0;width:${w}px;height:${h}px;overflow:hidden;background:transparent}
        .bg{position:absolute;inset:0;background:${NAVY_BG};display:flex;align-items:center;justify-content:center}
        .bg img{display:block;width:auto}</style>${body}`);
      await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
      return page.screenshot({ type: 'png', omitBackground: transparent });
    };
    /** PNG → WebP (kvalita 0–1) přes canvas. @param {Buffer} png @param {number} q */
    const webp = async (png, q) => fromUrl(await page.evaluate(async ([u, q]) => {
      const img = new Image();
      img.src = u;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      /** @type {CanvasRenderingContext2D} */ (c.getContext('2d')).drawImage(img, 0, 0);
      return c.toDataURL('image/webp', q);
    }, /** @type {[string, number]} */ (['data:image/png;base64,' + png.toString('base64'), q])));

    /** Logo o dané výšce/šířce na průhledném pozadí. @param {string} url @param {{h?: number, w?: number}} size */
    const logo = async (url, size) => {
      const dim = await page.evaluate(async (u) => {
        const i = new Image();
        i.src = u;
        await i.decode();
        return [i.naturalWidth, i.naturalHeight];
      }, url);
      const w = size.w || Math.round((/** @type {number} */ (size.h) * dim[0]) / dim[1]);
      const h = size.h || Math.round((/** @type {number} */ (size.w) * dim[1]) / dim[0]);
      return shot(w, h, `<img src="${url}" style="display:block;width:${w}px;height:${h}px">`, true);
    };
    /** Ikona: navy přechod, motiv na výšku `k` strany, rádius v % (0 = plný čtverec). */
    const icon = (/** @type {number} */ s, /** @type {number} */ k, /** @type {number} */ r) =>
      shot(s, s, `<div class="bg" style="border-radius:${r}%"><img src="${crop.icon}" style="height:${k * 100}%"></div>`, r > 0);

    write('icons/brand/logo-h.webp', await webp(await logo(crop.h, { h: 40 }), 0.92));
    for (const s of [192, 512]) {
      write(`icons/icon-${s}.png`, await icon(s, 0.72, 22));
      write(`icons/maskable-${s}.png`, await icon(s, 0.6, 0));
    }
    const apple = await icon(180, 0.68, 0);
    write('icons/apple-touch-icon.png', apple);
    write('landing/apple-touch-icon.png', apple);
    const fav = ico([await icon(16, 0.84, 22), await icon(32, 0.84, 22)]);
    write('favicon.ico', fav);
    write('landing/favicon.ico', fav);
    const og = toPalette(await shot(1200, 630, `<div class="bg" style="flex-direction:column;gap:40px">
      <img src="${crop.h}" style="width:640px;height:auto">
      <p style="margin:0;font:400 36px/48px system-ui,-apple-system,'Segoe UI',Roboto,'Noto Sans','DejaVu Sans',sans-serif;color:#c9cfeb">${OG_TEXT}</p></div>`));
    write('og-image.png', og);
    write('landing/og-image.png', og);
    const v = await logo(crop.v, { w: 400 });
    write('landing/img/logo-svisle-400.png', v);
    write('landing/img/logo-svisle-400.webp', await webp(v, 0.8));
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});

