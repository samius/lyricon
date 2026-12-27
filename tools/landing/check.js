// Kontrola stránek lyricon.cz (landing/index.html a soukromi.html) v headless Chromiu (playwright-core), ručně, není součástí npm test:
//   npm run landing:check [-- <složka pro screenshoty>]
// Šířky 360 / 768 / 1024 / 1440, světlý i tmavý režim, stránka z file:// (jako by ji nasadil hosting):
//   - žádný požadavek mimo vlastní soubory, žádná chyba ani varování v konzoli, žádný nenačtený obrázek,
//   - nic nepřetéká do strany, samostatné odkazy aspoň 44 × 44 px,
//   - kontrast (WCAG 2.x, AA) každého viditelného textu proti jeho pozadí: 4,5 : 1, velký text 3 : 1;
//     u přechodu (hero) se počítá s jeho nejhorší barvou,
//   - žádný <script>, CSP v <meta>, zakázané formulace o soukromí nikde v textu ani v alt,
//   - velikost jednoho načtení (HTML + obrázky zobrazené v daném režimu a šířce).
// Se složkou uloží celou stránku jako <šířka>-<režim>.png (Zásady jako soukromi-<šířka>-<režim>.png). Při nálezu skončí s kódem 1.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');

const dir = path.join(__dirname, '..', '..', 'landing');
const shots = process.argv[2] ? path.resolve(process.argv[2]) : null;
const WIDTHS = [[360, 780], [768, 1024], [1024, 768], [1440, 900]];
const FORBIDDEN = [/nic\s+neprochází\s+našimi\s+servery/i, /nevidíme\s+vůbec\s+nic/i];
const MAX_BYTES = 300 * 1024;

const PAGES = [['index.html', ''], ['soukromi.html', 'soukromi-']];

(async () => {
  /** @type {string[]} */
  const problems = [];
  for (const [file] of PAGES) {
    const html = fs.readFileSync(path.join(dir, file), 'utf8');
    if (/<script\b/i.test(html)) problems.push(file + ': stránka obsahuje <script>');
    if (!/http-equiv="Content-Security-Policy" content="default-src 'none';/.test(html)) problems.push(file + ': chybí CSP default-src \'none\' v <meta>');
    const plain = html.replace(/<[^>]*\salt="([^"]*)"[^>]*>/g, ' $1 ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    for (const re of FORBIDDEN) if (re.test(plain)) problems.push(file + ': zakázaná formulace: ' + re);
  }
  if (shots) fs.mkdirSync(shots, { recursive: true });

  const browser = await chromium.launch();
  for (const [file, prefix] of PAGES) for (const scheme of ['light', 'dark']) {
    for (const [w, h] of WIDTHS) {
      const mobile = w < 760;
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, colorScheme: /** @type {'light' | 'dark'} */ (scheme), hasTouch: mobile, isMobile: mobile });
      const p = await ctx.newPage();
      /** @type {string[]} */
      const issues = [];
      let bytes = 0;
      p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') issues.push('konzole ' + m.type() + ': ' + m.text()); });
      p.on('pageerror', (e) => issues.push('chyba stránky: ' + e.message));
      p.on('request', (r) => {
        const u = r.url();
        if (u.startsWith('data:')) return;
        if (!u.startsWith('file://')) issues.push('požadavek mimo stránku: ' + u);
        else {
          try { bytes += fs.statSync(decodeURIComponent(new URL(u).pathname)).size; } catch { issues.push('chybí soubor: ' + u); }
        }
      });
      p.on('requestfailed', (r) => issues.push('nenačteno: ' + r.url()));
      await p.goto('file://' + path.join(dir, file));
      // Líné obrázky: projet stránku, ať se načtou jako u čtenáře, který dojede na konec.
      await p.evaluate(`(async () => {
        for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight / 2) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 30)); }
        scrollTo(0, 0);
        await Promise.all([...document.images].map((i) => i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; })));
      })()`);
      await p.waitForTimeout(200);
      const info = await p.evaluate(`(() => {
        const de = document.documentElement;
        const rgba = (s) => { const m = s.match(/[\\d.]+/g) || ['0', '0', '0', '0']; return { r: +m[0], g: +m[1], b: +m[2], a: m[3] === undefined ? 1 : +m[3] }; };
        const lum = (c) => [c.r, c.g, c.b].map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
        const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
        const mix = (fg, bg) => ({ r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a), a: 1 });
        // Pozadí prvku: první předek s barvou nebo přechodem (u přechodu všechny jeho barvy).
        const backs = (el) => {
          for (let e = el; e; e = e.parentElement) {
            const cs = getComputedStyle(e);
            const grad = cs.backgroundImage.match(/rgba?\\([^)]+\\)/g);
            if (grad) return grad.map(rgba);
            const c = rgba(cs.backgroundColor);
            if (c.a > 0) return [c];
          }
          return [rgba(getComputedStyle(document.body).backgroundColor)];
        };
        const low = [];
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        const seen = new Set();
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const el = n.parentElement;
          if (!n.textContent.trim() || !el || seen.has(el)) continue;
          seen.add(el);
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          if (!r.width || !r.height || cs.visibility === 'hidden' || +cs.opacity === 0) continue;
          const size = parseFloat(cs.fontSize), bold = +cs.fontWeight >= 700;
          const min = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5;
          const fg = rgba(cs.color);
          const worst = Math.min(...backs(el).map((bg) => ratio(mix(fg, bg), bg)));
          if (worst < min) low.push(el.tagName.toLowerCase() + ' „' + n.textContent.trim().slice(0, 30) + '“ ' + worst.toFixed(2) + ' < ' + min);
        }
        const small = [];
        document.querySelectorAll('a, button, summary').forEach((el) => {
          const r = el.getBoundingClientRect();
          if (!r.width || getComputedStyle(el).display === 'inline') return;
          if (r.height < 44 || r.width < 44) small.push(el.tagName + ' „' + el.textContent.trim().slice(0, 30) + '“ ' + Math.round(r.width) + '×' + Math.round(r.height));
        });
        const broken = [...document.images].filter((i) => !i.naturalWidth).map((i) => i.currentSrc || i.src);
        return { overflow: de.scrollWidth - de.clientWidth, height: de.scrollHeight, low, small, broken };
      })()`);
      if (info.overflow > 0) issues.push('přetéká do strany o ' + info.overflow + ' px');
      for (const x of info.low) issues.push('kontrast: ' + x);
      for (const x of info.small) issues.push('malý cíl: ' + x);
      for (const x of info.broken) issues.push('nenačtený obrázek: ' + x);
      if (bytes > MAX_BYTES) issues.push('načtení ' + Math.round(bytes / 1024) + ' kB > ' + MAX_BYTES / 1024 + ' kB');
      if (shots) await p.screenshot({ path: path.join(shots, `${prefix}${w}-${scheme}.png`), fullPage: true });
      console.log(`${file} ${w} ${scheme}: výška ${info.height} px, načteno ${(bytes / 1024).toFixed(0)} kB` + (issues.length ? '\n  ' + issues.join('\n  ') : ', ok'));
      problems.push(...issues.map((i) => `${file} ${w} ${scheme}: ${i}`));
      await ctx.close();
    }
  }
  await browser.close();
  if (problems.length) {
    console.log('\nNálezy: ' + problems.length);
    process.exit(1);
  }
  console.log('\nBez nálezů.');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
