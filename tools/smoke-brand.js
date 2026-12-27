// Smoke 25 – redesign krok 3: logo, ikony, og:image, landing (redesign kap. 9, DESIGN.md).
// Logo v hlavičce (alt Lyricon, načtené, 20 px na navy štítku 32 px, světlý i tmavý režim, jen ≥ 1100 px),
// manifest (name/short_name Lyricon, barvy #141b3d, ikony existují a mají uvedený rozměr, maskable a
// apple-touch-icon bez průhlednosti v rozích, ikona „any“ se zaoblením), favicon / apple-touch-icon / og:image
// odkazují na existující soubory (aplikace i landing), dist:cloudflare je obsahuje a og:image není v cache SW,
// landing bez chyb konzole (CSP) ve světlém i tmavém, svislé logo načtené, nic nepřetéká na 320/390 px,
// kontrast CTA, přepínač „používám“ podle mock.css (kroužek 2 px --border, výplň --surface) v obou režimech.
// Jen sekce 25: SMOKE_ONLY=25.
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..');

/** Pixely obrázku ve stránce: rozměr a alfa / barva v rozích a uprostřed. */
const PIXELS_JS = `async (src) => {
  const img = new Image();
  img.src = src;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  const px = (x, y) => [...g.getImageData(x, y, 1, 1).data];
  const w = c.width - 1, h = c.height - 1;
  return { w: img.naturalWidth, h: img.naturalHeight, corners: [px(0, 0), px(w, 0), px(0, h), px(w, h)], center: px(w >> 1, h >> 1) };
}`;

/** @param {any} t pomocníci ze smoke.js */
module.exports = async function smokeBrand(t) {
  const { browser, port, check, open, shot } = t;
  const base = `http://127.0.0.1:${port}/sub/dir/`;
  /** @type {any[]} */
  const contexts = [];
  async function ctx(/** @type {any} */ opts) {
    const c = await browser.newContext(opts);
    contexts.push(c);
    return c;
  }
  try {
    // ---------- 25a. logo v hlavičce: světlý i tmavý režim, 1440 / 768 / 390 ----------
    for (const scheme of ['light', 'dark']) {
      const c = await ctx({ viewport: { width: 1440, height: 900 }, colorScheme: scheme });
      const { page: p, errors } = await open(c, base + 'index.html');
      const head = await p.evaluate(`(() => {
        const b = document.querySelector('.top .brand'); const img = b && b.querySelector('img');
        const r = img && img.getBoundingClientRect(); const br = b && b.getBoundingClientRect();
        return img && { alt: img.alt, src: img.getAttribute('src'), loaded: img.complete && img.naturalWidth > 0, nat: [img.naturalWidth, img.naturalHeight],
          h: Math.round(r.height * 10) / 10, w: Math.round(r.width), bh: Math.round(br.height), bbg: getComputedStyle(b).backgroundColor,
          inside: r.left >= br.left && r.right <= br.right && r.top >= br.top && r.bottom <= br.bottom,
          text: b.textContent.trim(), tab: b.tabIndex, top: Math.round(document.querySelector('.top').getBoundingClientRect().height) };
      })()`);
      check(`25: hlavička ${scheme}: vodorovné logo (alt „Lyricon“, načtené 2×), 20 px na navy štítku 32 px, hlavička 56 px`,
        !!head && head.alt === 'Lyricon' && head.src === './icons/brand/logo-h.webp' && head.loaded && head.nat[1] === 40 && head.h === 20 && head.bh === 32 &&
        head.bbg === 'rgb(20, 27, 61)' && head.inside && head.text === '' && head.tab === -1 && head.top === 56, JSON.stringify(head));
      // Čtečka logo nečte dvakrát: jediný přístupný název „Lyricon“ (alt), štítek sám nic nepřidává.
      const ax = await p.evaluate(`[...document.querySelectorAll('.top [alt], .top .brand [aria-label]')].map((e) => e.getAttribute('alt') || e.getAttribute('aria-label'))`);
      check(`25: hlavička ${scheme}: jediný přístupný název loga`, JSON.stringify(ax) === '["Lyricon"]', JSON.stringify(ax));
      await shot(p, `b1-hlavicka-1440-${scheme}`);
      for (const [w, h] of [[768, 1024], [390, 844]]) {
        await p.setViewportSize({ width: w, height: h });
        const vis = await p.evaluate(`!!document.querySelector('.top .brand').offsetParent`);
        check(`25: hlavička ${scheme} ${w} px: bez loga (místo patří názvu písně)`, !vis);
      }
      check(`25: hlavička ${scheme}: bez chyb konzole`, errors.length === 0, errors.join(' | '));
      await c.close();
    }

    // ---------- 25b. manifest, ikony, favicon, apple-touch-icon, og meta aplikace ----------
    {
      const c = await ctx({ viewport: { width: 1280, height: 900 } });
      const { page: p, errors } = await open(c, base + 'index.html');
      const man = await p.evaluate(`(async () => { const r = await fetch('./manifest.webmanifest'); return { type: r.headers.get('content-type'), m: await r.json() }; })()`);
      const m = man.m;
      check('25: manifest: name a short_name „Lyricon“, theme_color i background_color #141b3d',
        m.name === 'Lyricon' && m.short_name === 'Lyricon' && m.theme_color === '#141b3d' && m.background_color === '#141b3d', JSON.stringify([m.name, m.short_name, m.theme_color, m.background_color]));
      /** @type {any[]} */
      const icons = [];
      for (const ic of m.icons) {
        const px = await p.evaluate(`(${PIXELS_JS})(${JSON.stringify(ic.src)})`);
        icons.push({ ...ic, px });
      }
      check('25: manifest: každá ikona existuje a má uvedený rozměr',
        icons.length === 4 && icons.every((ic) => ic.sizes === `${ic.px.w}x${ic.px.h}`), JSON.stringify(icons.map((i) => [i.src, i.sizes, i.px.w])));
      const mask = icons.filter((i) => i.purpose === 'maskable');
      check('25: maskable 192 a 512: plná navy plocha bez průhlednosti (rohy neprůhledné, tmavé)',
        mask.length === 2 && mask.every((i) => i.px.corners.every((/** @type {number[]} */ q) => q[3] === 255 && q[0] < 40 && q[1] < 50 && q[2] < 80)), JSON.stringify(mask.map((i) => i.px.corners)));
      const any = icons.filter((i) => i.purpose === 'any');
      check('25: ikony „any“ 192 a 512: zaoblené rohy průhledné, střed neprůhledný',
        any.length === 2 && any.every((i) => i.px.corners.every((/** @type {number[]} */ q) => q[3] === 0) && i.px.center[3] === 255), JSON.stringify(any.map((i) => [i.px.corners[0], i.px.center])));
      const refs = await p.evaluate(`({
        icon: [...document.querySelectorAll('link[rel="icon"]')].map((l) => l.getAttribute('href')),
        apple: document.querySelector('link[rel="apple-touch-icon"]').getAttribute('href'),
        og: Object.fromEntries([...document.querySelectorAll('meta[property^="og:"], meta[name^="twitter:"]')].map((x) => [x.getAttribute('property') || x.getAttribute('name'), x.content])),
        title: document.title,
      })`);
      const apple = await p.evaluate(`(${PIXELS_JS})(${JSON.stringify(refs.apple)})`);
      check('25: apple-touch-icon 180×180 bez průhlednosti', apple.w === 180 && apple.h === 180 && apple.corners.every((/** @type {number[]} */ q) => q[3] === 255), JSON.stringify(apple.corners));
      const favs = [];
      for (const href of refs.icon) favs.push(await p.evaluate(`(async () => { const r = await fetch(${JSON.stringify(href)}); return [${JSON.stringify(href)}, r.status, (await r.arrayBuffer()).byteLength]; })()`));
      check('25: favicon odkazy (favicon.ico, PNG) se načtou', favs.length >= 2 && favs.every((f) => f[1] === 200 && f[2] > 0) && refs.icon.includes('./favicon.ico'), JSON.stringify(favs));
      const ogFile = new URL(refs.og['og:image']).pathname.slice(1);
      const og = await p.evaluate(`(${PIXELS_JS})(${JSON.stringify('./' + ogFile)})`);
      check('25: og/twitter meta aplikace: og:image = soubor 1200×630 na webu, karta summary_large_image, titulek Lyricon',
        refs.og['og:image'] === 'https://app.lyricon.cz/og-image.png' && og.w === 1200 && og.h === 630 && refs.og['og:image:width'] === '1200' && refs.og['og:image:height'] === '630' &&
        refs.og['og:title'] === 'Lyricon' && refs.og['og:url'] === 'https://app.lyricon.cz/' && refs.og['twitter:card'] === 'summary_large_image' && !!refs.og['og:image:alt'] && /Lyricon$/.test(refs.title),
        JSON.stringify(refs.og));
      check('25: manifest a ikony bez chyb konzole', errors.length === 0, errors.join(' | '));
      await c.close();
    }

    // ---------- 25c. dist:cloudflare obsahuje ikony, logo, favicon a og:image; og:image mimo cache SW ----------
    {
      const { dist } = require('./dist.js');
      const web = require('./webfiles.js');
      const out = fs.mkdtempSync(path.join(os.tmpdir(), 'lyricon-dist-brand-'));
      try {
        const { dir } = dist(path.join(out, 'cf'), { cloudflare: true });
        const need = ['favicon.ico', 'og-image.png', 'icons/brand/logo-h.webp', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-192.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png', 'manifest.webmanifest'];
        const missing = need.filter((f) => !fs.existsSync(path.join(dir, f)) || !fs.readFileSync(path.join(dir, f)).equals(fs.readFileSync(path.join(root, f))));
        check('25: dist:cloudflare obsahuje favicon, logo, ikony, manifest a og:image', missing.length === 0, missing.join(','));
        const pre = web.precacheFiles();
        check('25: sw.js: logo, favicon a ikony v cache, og:image ne',
          need.filter((f) => f !== 'og-image.png').every((f) => pre.includes(f)) && !pre.includes('og-image.png'), pre.filter((f) => !f.startsWith('src/')).join(','));
      } finally {
        fs.rmSync(out, { recursive: true, force: true });
      }
    }

    // ---------- 25d. landing: světlý i tmavý, 1440 / 390 / 320, bez chyb konzole ----------
    for (const scheme of ['light', 'dark']) {
      for (const [w, h] of [[1440, 900], [390, 844], [320, 640]]) {
        const c = await ctx({ viewport: { width: w, height: h }, colorScheme: scheme });
        const p = await c.newPage();
        /** @type {string[]} */
        const errors = [];
        p.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
        p.on('pageerror', (e) => errors.push(String(e)));
        /** @type {string[]} */
        const failed = [];
        p.on('requestfailed', (r) => failed.push(r.url()));
        p.on('response', (r) => { if (r.status() >= 400) failed.push(r.status() + ' ' + r.url()); });
        await p.goto(base + 'landing/index.html');
        await p.waitForLoadState('load');
        const st = await p.evaluate(`(async () => {
          const img = document.querySelector('.hero img.logo');
          await img.decode().catch(() => {});
          const r = img.getBoundingClientRect();
          const cta = document.querySelector('a.cta'); const cs = getComputedStyle(cta);
          const lum = (s) => { const v = s.match(/\\d+/g).slice(0, 3).map(Number).map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
          const ratio = (a, b) => { const x = lum(a), y = lum(b); return Math.round(((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)) * 100) / 100; };
          const card = document.querySelector('section.trust'); const cc = getComputedStyle(card);
          return { alt: img.alt, loaded: img.complete && img.naturalWidth > 0, cur: img.currentSrc.split('/').pop(), w: Math.round(r.width), right: r.right,
            overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
            cta: ratio(cs.color, cs.backgroundColor), ctaH: Math.round(cta.getBoundingClientRect().height), card: cc.backgroundColor, cardText: ratio(cc.color, cc.backgroundColor),
            title: document.title, h1: document.querySelector('h1').textContent.trim() };
        })()`);
        const cardBg = scheme === 'dark' ? 'rgb(22, 29, 64)' : 'rgb(255, 255, 255)';
        check(`25: landing ${scheme} ${w} px: svislé logo (WebP) v hero, nic nepřetéká, CTA ≥ 4,5 : 1 a 48 px, plocha Soukromí podle režimu`,
          st.alt === 'Lyricon – songwriting app' && st.loaded && st.cur === 'logo-svisle-400.webp' && st.w <= 240 && st.w >= Math.min(200, Math.floor(w * 0.52)) - 1 && st.right <= w && !st.overflow &&
          st.cta >= 4.5 && st.ctaH >= 48 && st.card === cardBg && st.cardText >= 4.5 && st.title === 'Lyricon – psaní textů písní' && st.h1 === 'Piš texty písní po svém', JSON.stringify(st));
        check(`25: landing ${scheme} ${w} px: bez chyb konzole (CSP) a bez chybějících souborů`, errors.length === 0 && failed.length === 0, errors.concat(failed).join(' | '));
        if (w !== 320) await shot(p, `b2-landing-${w}-${scheme}`);
        await c.close();
      }
    }
    // Landing: favicon, apple-touch-icon a og:image odkazují na soubory ve složce landing/ (nasazuje se samostatně).
    {
      const c = await ctx({ viewport: { width: 800, height: 600 } });
      const p = await c.newPage();
      await p.goto(base + 'landing/index.html');
      // CSP landingu zakazuje fetch ze stránky (default-src 'none'), proto se soubory stahují z Node.
      const refs = await p.evaluate(`(() => {
        const og = document.querySelector('meta[property="og:image"]').content;
        const list = [...document.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]')].map((l) => l.href).concat([new URL(new URL(og).pathname.slice(1), location.href).href]);
        return { og, card: document.querySelector('meta[name="twitter:card"]').content, list };
      })()`);
      refs.out = [];
      for (const u of refs.list) {
        const r = await fetch(u);
        refs.out.push([u.slice(base.length), r.status, (await r.arrayBuffer()).byteLength]);
      }
      check('25: landing: favicon, apple-touch-icon a og:image (https://lyricon.cz/og-image.png) existují v landing/',
        refs.og === 'https://lyricon.cz/og-image.png' && refs.card === 'summary_large_image' && refs.out.length === 3 && refs.out.every((/** @type {any[]} */ r) => r[1] === 200), JSON.stringify(refs));
      await c.close();
    }

    // ---------- 25e. přepínač „používám“ (radio) podle mock.css v obou režimech ----------
    for (const scheme of ['light', 'dark']) {
      const c = await ctx({ viewport: { width: 1440, height: 900 }, colorScheme: scheme });
      const { page: p, errors } = await open(c, base + 'index.html');
      await p.evaluate(`document.querySelector('#library .demo-song').click()`);
      await t.waitFor(p, `document.querySelectorAll('#editor .line').length >= 6`);
      // Řádek s variantami: vybrat ho, ať je panel řádku se dvěma kartami.
      await p.evaluate(`(() => { const s = lyriconDebug.song(); const id = Object.keys(s.r).find((k) => s.r[k].v.length > 1); document.querySelector('#editor [data-line="' + id + '"] textarea').focus(); })()`);
      await t.waitFor(p, `document.querySelectorAll('#panel .variant input[type="radio"]').length >= 2`);
      const radios = await p.evaluate(`(() => {
        const tok = (k) => { const d = document.createElement('i'); d.style.color = getComputedStyle(document.documentElement).getPropertyValue(k).trim(); document.body.appendChild(d); const v = getComputedStyle(d).color; d.remove(); return v; };
        return { border: tok('--border'), surface: tok('--surface'), primary: tok('--primary'),
          list: [...document.querySelectorAll('#panel .variant input[type="radio"]')].map((r) => { const cs = getComputedStyle(r); return { on: r.checked, app: cs.appearance, bw: cs.borderTopWidth, bc: cs.borderTopColor, bg: cs.backgroundColor, w: r.getBoundingClientRect().width }; }) };
      })()`);
      const off = radios.list.filter((/** @type {any} */ r) => !r.on);
      const on = radios.list.filter((/** @type {any} */ r) => r.on);
      check(`25: přepínač „používám“ ${scheme}: vlastní kroužek (2 px --border, výplň --surface), zapnutý 5 px --primary`,
        radios.list.every((/** @type {any} */ r) => r.app === 'none' && r.w === 18) && off.length >= 1 && off.every((/** @type {any} */ r) => r.bw === '2px' && r.bc === radios.border && r.bg === radios.surface) &&
        on.length === 1 && on[0].bw === '5px' && on[0].bc === radios.primary, JSON.stringify(radios));
      await shot(p, `b3-pouzivam-${scheme}`);
      check(`25: přepínač ${scheme}: bez chyb konzole`, errors.length === 0, errors.join(' | '));
      await c.close();
    }
  } finally {
    for (const c of contexts) await c.close().catch(() => {});
  }
};
