// Screenshoty aplikace pro úvodní stránku (landing/img/*.webp) s vestavěnou ukázkovou písní (src/demo.js).
// Soubory repa se podávají lokálně pod adresou https://app.lyricon.cz (route v Playwrightu, nic nejde do sítě),
// aby dialogy ukazovaly to, co uvidí uživatel na ostré adrese (odkaz ke sdílení, Přihlásit přes Google a přes GitHub).
// Písmo: system-ui je na každém stroji jiné, proto se k podávanému app.css připojí pevné rodiny DejaVu
// (FONTS níže). Stejný stroj i jiný stroj s DejaVu pak dají stejné snímky; soubory aplikace se nemění.
// Ruční nástroj (headless Chromium z playwright-core), není součástí npm test:
//   npm run landing:shots [-- <výstupní složka>]     výchozí složka landing/img
// Výstupy (světlý i tmavý režim, -light / -dark):
//   psani-*.webp          1400×950  Psaní na tabletu na šířku (980×665, 2×), vybraný řádek s variantami, akordy schované
//   psani-telefon-*.webp  600×800   Psaní na telefonu (390×780, 2×), od nadpisu sloky, akordy schované
//   varianty-*.webp       560×833   telefon: list Řádek se zněními řádku
//   sdilet-*.webp         700×1140  dialog Sdílet s rozbaleným QR kódem (okno 984×1000, 1,25×). V kódu je odkaz z pole
//                                   dialogu, tedy ukázková píseň na app.lyricon.cz; skript to před uložením ověří.
//                                   Uloženo bezeztrátově v 8 barvách: hrany QR kódu zůstanou ostré a soubor malý.
//   uloziste-*.webp       760×…     dialog Úložiště a záloha od nadpisu po sekci Knihovny kapel: obě přihlášení
//                                   (Přihlásit přes Google, Přihlásit přes GitHub) a Přidat knihovnu kapely
//   pisen-*.webp          600×1500  panel Píseň (tlačítko Píseň v liště): sekce Akordy (Zapsat akord, přepínače
//                                   Akordy v této písni a Zobrazit akordy, transpozice, capo, zápis), Důraz a Slabiky
//   vzkaz-*.webp          640×…     panel Píseň, sekce Vzkaz k písni s komentáři dvou lidí
//   zpevnik-*.webp        760×687   zpěvník (Čtení → Zpěvník): levý horní roh stránky A4 v náhledu 1 : 1, píseň s akordy
//   kapela-*.webp         560×…     přehled písní (panel Knihovna) se sekcemi Moje písně a knihovna kapely, dole celá
//                                   patička s volbou Vzhled (Systém / Světlý / Tmavý). GitHub je
//                                   falešný (test/fake-github.js): účet, repo, kapela i písně jsou vymyšlené a čas
//                                   v prohlížeči je pevný (BAND_NOW), takže data u písní vyjdou vždy stejně.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');
const { FakeGitHub } = require('../../test/fake-github.js');

const root = path.join(__dirname, '..', '..');
const out = path.resolve(process.argv[2] || path.join(root, 'landing', 'img'));
const ORIGIN = 'https://app.lyricon.cz';
const QUALITY = Number(process.env.LANDING_WEBP_Q) || 0.6;
/** Pevné písmo snímků (tokeny z app.css). */
const FONTS = '\n:root { --font-sans: "DejaVu Sans", sans-serif; --font-serif: "DejaVu Serif", serif; --font-mono: "DejaVu Sans Mono", monospace; }\n';
/** @type {Record<string, string>} */
/** Snímek knihovny kapely: vymyšlený účet, jeho repo s Mými písněmi, repo kapely, název knihovny a písně. */
const BAND_USER = 'kytarista';
const BAND_MINE = 'kytarista/moje-pisne';
const BAND_REPO = 'kytarista/kapela-pisne';
const BAND_NAME = 'Naše kapela';
/** Pevný čas v prohlížeči při posledním uložení (středa 30. 12. 2026 10:12 v Praze). */
const BAND_NOW = Date.parse('2026-12-30T10:12:00+01:00');
const DAY = 24 * 3600 * 1000;
/** [knihovna (m = Moje písně, b = kapela), název, první řádek, o kolik dřív než BAND_NOW vznikla]. Poslední zůstane otevřená. */
const BAND_SONGS = /** @type {[string, string, string, number][]} */ ([
  ['m', 'Ranní vlak', 'Vlak v šest deset', 9 * DAY],
  ['b', 'Za vodou', 'Za vodou svítá', 6 * DAY],
  ['b', 'Přídavek', 'Ještě jednu, než zhasnou', 2 * DAY],
  ['m', 'Rozepsaná', 'První řádek mám', DAY],
  ['b', 'Píseň o louce', 'Za vodou louka', 0],
]);
/** Snímek dialogu Sdílet: okno, měřítko a výsledná velikost (rozměry jsou i v landing/index.html). */
const SHARE_VIEW = { width: 984, height: 1000 };
const SHARE_DPR = 1.25;
const SHARE_SIZE = [700, 1140];
const SHARE_COLORS = 8;
/** Okraj QR kódu v modulech (QUIET v src/qr.js). */
const QR_QUIET = require('../../src/qr.js').QUIET;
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

  /**
   * Soubory repa pod adresou aplikace; s `fake` jde api.github.com na falešný GitHub. Nic jiného ven nejde.
   * @param {import('playwright-core').Route} route @param {InstanceType<typeof FakeGitHub>} [fake]
   */
  const serve = (route, fake) => {
    const req = route.request();
    const u = new URL(req.url());
    if (fake && u.origin === 'https://api.github.com') {
      const r = fake.handle({ method: req.method(), url: req.url(), headers: req.headers(), body: req.postData() });
      return route.fulfill({ status: r.status, headers: r.headers, body: r.body });
    }
    if (u.origin !== ORIGIN) return route.abort();
    const f = path.join(root, u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname));
    if (!f.startsWith(root + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return route.fulfill({ status: 404, body: '' });
    const body = fs.readFileSync(f);
    return route.fulfill({ status: 200, contentType: MIME[path.extname(f)] || 'application/octet-stream', body: u.pathname === '/app.css' ? Buffer.concat([body, Buffer.from(FONTS)]) : body });
  };

  /**
   * kapela-*.webp: panel Knihovna se sekcemi Moje písně a knihovna kapely, každá ve svém repu na falešném
   * GitHubu. Přihlášení a repo Mých písní jsou vložené do úložiště prohlížeče (token vydá falešný GitHub, jako
   * tools/smoke-band.js), knihovna kapely se připojí dialogem Přidat knihovnu kapely jako u uživatele a písně
   * vzniknou v aplikaci.
   * @param {string} scheme
   */
  /** Počet souborů písní v repu. @param {InstanceType<typeof FakeGitHub>} fake @param {string} full */
  const songFiles = (fake, full) => [...(fake.files(full) || new Map()).keys()].filter((f) => f.endsWith('.lyricon')).length;
  const bandShot = async (scheme) => {
    const fake = new FakeGitHub();
    const mine = fake.addRepo(BAND_MINE, { private: true });
    fake.addRepo(BAND_REPO, { private: true });
    fake.put(BAND_MINE, 'README.md', '# Moje písně');
    fake.put(BAND_REPO, 'README.md', '# ' + BAND_NAME);
    fake.addUser(BAND_USER);
    fake.addInstallation(BAND_USER, [BAND_MINE, BAND_REPO]);
    const tok = fake.issue(BAND_USER);
    const first = BAND_NOW - 10 * DAY;
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 760 }, deviceScaleFactor: 2, colorScheme: /** @type {'light' | 'dark'} */ (scheme), serviceWorkers: 'block', locale: 'cs-CZ', timezoneId: 'Europe/Prague' });
    await ctx.route('**/*', (route) => serve(route, fake));
    await ctx.clock.setFixedTime(first);
    const [owner, repo] = BAND_MINE.split('/');
    await ctx.addInitScript(([auth, sync]) => {
      localStorage.setItem('lyricon:stress-tip', '1');
      localStorage.setItem('lyricon:chord-tip', '1');
      if (!localStorage.getItem('lyricon:gh-auth')) localStorage.setItem('lyricon:gh-auth', auth);
      if (!localStorage.getItem('lyricon:sync')) localStorage.setItem('lyricon:sync', sync);
    }, [
      JSON.stringify({ k: 'app', at: tok.access_token, ae: BAND_NOW + 8 * 3600e3, rt: tok.refresh_token, re: BAND_NOW + 180 * DAY, u: BAND_USER }),
      JSON.stringify({ p: 'github', owner, repo, branch: '', dir: 'lyricon', rid: mine.id, etag: null, at: 0, via: 'app', txt: 0 }),
    ]);
    const p = await ctx.newPage();
    await p.goto(ORIGIN + '/');
    await waitFor(p, `document.documentElement.dataset.ready === '1'`);
    await p.evaluate(`lyriconDebug.bandTiming({ idle: 200, max: 1000, pull: 60000 }); lyriconDebug.syncTiming({ idle: 200, max: 1000, pull: 60000 })`);
    await p.keyboard.press('Alt+u');
    await waitFor(p, `!!document.querySelector('dialog[open] .band-add')`);
    await p.click('dialog[open] .band-add');
    await waitFor(p, `!!document.querySelector('dialog.band-add-dialog[open] input[name="band-repo"]')`, 15000);
    await p.fill('#band-name', BAND_NAME);
    await p.click('.band-do-add');
    await waitFor(p, `!!document.querySelector('.band-add-dialog .band-done')`, 15000);
    await p.click('.band-done');
    await p.keyboard.press('Escape');
    await waitFor(p, `!document.querySelector('dialog[open]') && document.querySelectorAll('#library .lsec').length === 2`);
    const L = await p.evaluate(`lyriconDebug.bands()[0].L`);
    for (const [lib, title, line, ago] of BAND_SONGS) {
      await ctx.clock.setFixedTime(BAND_NOW - ago);
      const key = lib === 'm' ? 'm' : L;
      await p.click(`#library .lsec[data-lib="${key}"] .lsec-new`);
      await p.evaluate(`(() => { lyriconDebug.act({ type: 'setTitle', t: ${JSON.stringify(title)} }); const s = lyriconDebug.song(); lyriconDebug.act({ type: 'insertLine', part: s.p[0].i, index: 1, text: ${JSON.stringify(line)} }); })()`);
      await p.evaluate(`lyriconDebug.flush()`);
      await waitFor(p, `[...document.querySelectorAll('#library .lsec[data-lib="${key}"] [data-song]')].some((x) => x.textContent.includes(${JSON.stringify(title)}))`);
      // Píseň musí být ve svém repu dřív, než se čas posune dál (stav sekce „Uloženo …“).
      const want = BAND_SONGS.slice(0, BAND_SONGS.findIndex((x) => x[1] === title) + 1).filter((x) => x[0] === lib).length;
      const end = Date.now() + 15000;
      while (songFiles(fake, lib === 'm' ? BAND_MINE : BAND_REPO) < want) {
        if (Date.now() > end) throw new Error('píseň „' + title + '“ se neodeslala do repa');
        await p.waitForTimeout(100);
      }
      await waitFor(p, `/^Uloženo/.test(document.querySelector('#library .lsec[data-lib="${key}"] .lsec-state').textContent.trim())`, 15000);
    }
    // Každá píseň jen ve svém repu.
    for (const [lib, full] of [['m', BAND_MINE], ['b', BAND_REPO]]) {
      const want = BAND_SONGS.filter((x) => x[0] === lib).length;
      if (songFiles(fake, full) !== want) throw new Error('v repu ' + full + ' je ' + songFiles(fake, full) + ' písní, čekám ' + want);
    }
    await waitFor(p, `/^Vše uloženo/.test(document.querySelector('#library .lib-storage-sub').textContent.trim())`, 15000);
    await p.evaluate(`document.activeElement && document.activeElement.blur()`);
    await p.mouse.move(900, 500);
    // Panel Knihovna je vysoký jako okno a delší obsah se v něm posouvá. Okno se zvýší o to, co se nevešlo, aby
    // byla patička vidět celá (Úložiště a záloha, Připojit AI, Vzhled).
    const over = /** @type {number} */ (await p.evaluate(`(() => { const l = document.querySelector('#library'); return l.scrollHeight - l.clientHeight; })()`));
    if (over > 0) await p.setViewportSize({ width: 1280, height: 760 + over });
    await p.waitForTimeout(500);
    if (await p.evaluate(`(() => { const l = document.querySelector('#library'); return l.scrollHeight > l.clientHeight || !document.querySelector('#library .lib-theme input:checked'); })()`)) throw new Error('patička knihovny (volba Vzhled) není na snímku celá');
    const r = await p.evaluate(`(() => { const r = document.querySelector('#library').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()`);
    await save(await p.screenshot({ clip: r }), 560, Math.round(560 * r.height / r.width), 'kapela-' + scheme + '.webp');
    await ctx.close();
  };

  /**
   * sdilet-*.webp: dialog Sdílet nad ukázkovou písní s rozbaleným QR kódem. Vlastní okno s měřítkem 1,25: modul
   * kódu vyjde na 4 celé pixely a snímek se ukládá 1 : 1 (bez zmenšení, které by kód rozmazalo). Před uložením se
   * ověří, že kód na snímku je odkaz z pole dialogu a že ten odkaz je ukázková píseň na adrese aplikace.
   * @param {string} scheme
   */
  const shareShot = async (scheme) => {
    const ctx = await browser.newContext({ viewport: SHARE_VIEW, deviceScaleFactor: SHARE_DPR, colorScheme: /** @type {'light' | 'dark'} */ (scheme), serviceWorkers: 'block', locale: 'cs-CZ' });
    await ctx.route('**/*', (route) => serve(route));
    await ctx.addInitScript(() => {
      localStorage.setItem('lyricon:stress-tip', '1');
      localStorage.setItem('lyricon:chord-tip', '1');
    });
    const p = await ctx.newPage();
    await p.goto(ORIGIN + '/');
    await waitFor(p, `!!document.querySelector('#library .demo-song')`);
    // Knihovna může být v tomhle okně schovaná, tlačítko ukázky ale v DOM je.
    await p.evaluate(`document.querySelector('#library .demo-song').click()`);
    await waitFor(p, `document.querySelectorAll('#editor .line').length >= 6`);
    await p.waitForTimeout(400);
    await p.click('#share');
    await waitFor(p, `!!document.querySelector('dialog.share-dialog[open] .share-qr-btn')`);
    await p.click('dialog.share-dialog[open] .share-qr-btn');
    await waitFor(p, `!!document.querySelector('dialog.share-dialog[open] svg.qr')`);
    await p.evaluate(`document.activeElement && document.activeElement.blur()`);
    await p.mouse.move(5, 5);
    await p.waitForTimeout(500);
    // Co je v kódu: odkaz z pole, a ten vede na ukázkovou píseň (otevřenou v aplikaci) na adrese aplikace.
    const qr = /** @type {{ url: string, same: boolean, title: string, id: string, open: string, demo: string, rows: string[] }} */ (await p.evaluate(`(async () => {
      const d = document.querySelector('dialog.share-dialog[open]');
      const url = d.querySelector('.share-url').value;
      const code = LC.qr.encode(url, { maxVersion: LC.qr.MAX_VERSION });
      const s = (await LC.codec.decode(url)).song;
      return { url, same: !!code && LC.qr.path(code) === d.querySelector('svg.qr path').getAttribute('d'), title: s.t, id: s.id, open: lyriconDebug.song().id, demo: LC.demo.create().t, rows: code ? LC.qr.rows(code) : [] };
    })()`));
    if (!qr.url.startsWith(ORIGIN + '/#') || !qr.same || qr.title !== qr.demo || qr.id !== qr.open) throw new Error('QR kód na snímku Sdílet nevede na ukázkovou píseň: ' + JSON.stringify({ ...qr, rows: qr.rows.length, url: qr.url.slice(0, 40) }));
    // Obdélník dialogu a kódu v pixelech snímku. Krajní řádky, které by se míchaly s pozadím, se nevezmou.
    const r = /** @type {{ x: number, y: number, w: number, h: number, qx: number, qy: number, qw: number, scroll: number }} */ (await p.evaluate(`(() => {
      const k = ${SHARE_DPR};
      const d = document.querySelector('dialog.share-dialog[open]');
      const a = d.getBoundingClientRect(), q = d.querySelector('svg.qr').getBoundingClientRect();
      const y = Math.ceil(a.y * k - 0.01);
      return { x: Math.round(a.x * k), y, w: Math.round(a.width * k), h: Math.floor(a.bottom * k + 0.01) - y, qx: Math.round(q.x * k), qy: Math.round(q.y * k), qw: Math.round(q.width * k), scroll: d.scrollHeight - d.clientHeight };
    })()`));
    if (r.scroll > 0) throw new Error('dialog Sdílet se do okna nevešel celý (chybí ' + r.scroll + ' px)');
    if (r.w !== SHARE_SIZE[0] || r.h !== SHARE_SIZE[1]) throw new Error('snímek Sdílet má ' + r.w + '×' + r.h + ', čekám ' + SHARE_SIZE.join('×') + ' (rozměry jsou i v landing/index.html)');
    const png = await p.screenshot();
    // Výřez 1 : 1, barvy na SHARE_COLORS nejčastějších (vyhlazené hrany písma na nejbližší z nich) a WebP bez ztráty.
    const res = await tool.evaluate(async ([src, r, colors, rows, quiet]) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = r.w;
      c.height = r.h;
      const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
      g.drawImage(img, -r.x, -r.y);
      const data = g.getImageData(0, 0, r.w, r.h);
      const px = new Uint32Array(data.data.buffer);
      /** @type {Map<number, number>} */
      const count = new Map();
      for (const v of px) count.set(v, (count.get(v) || 0) + 1);
      const pal = [...count.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, colors).map((x) => x[0]);
      /** @type {Map<number, number>} */
      const near = new Map();
      for (let i = 0; i < px.length; i++) {
        const v = px[i];
        let to = near.get(v);
        if (to === undefined) {
          let best = Infinity;
          to = pal[0];
          for (const q of pal) {
            const d = ((q & 255) - (v & 255)) ** 2 + ((q >> 8 & 255) - (v >> 8 & 255)) ** 2 + ((q >> 16 & 255) - (v >> 16 & 255)) ** 2;
            if (d < best) {
              best = d;
              to = q;
            }
          }
          near.set(v, to);
        }
        px[i] = to;
      }
      // Kód v hotovém obrázku, modul po modulu: každý má celý počet pixelů, je celý černý nebo celý bílý a sedí
      // s kódem odkazu z pole (rows). Okraj kódu má v aplikaci zaoblené rohy, proto se kontrolují jen moduly.
      // Prohlížeč kód při kreslení zarovná na celé pixely, proto se zkouší i posun o pixel nebo dva.
      const m = r.qw / (rows.length + 2 * quiet);
      const bad = (/** @type {number} */ ox, /** @type {number} */ oy) => {
        let n = 0;
        for (let j = 0; j < rows.length; j++) for (let i = 0; i < rows.length; i++) {
          const want = rows[j][i] === '1' ? 0 : 0xffffff;
          let ok = true;
          for (let y = 0; y < m && ok; y++) for (let x = 0; x < m; x++) {
            if ((px[(r.qy - r.y + oy + (j + quiet) * m + y) * r.w + r.qx - r.x + ox + (i + quiet) * m + x] & 0xffffff) !== want) {
              ok = false;
              break;
            }
          }
          if (!ok) n++;
        }
        return n;
      };
      let wrong = -1;
      if (Number.isInteger(m)) {
        wrong = Infinity;
        for (let oy = -2; oy <= 2; oy++) for (let ox = -2; ox <= 2; ox++) wrong = Math.min(wrong, bad(ox, oy));
      }
      g.putImageData(data, 0, 0);
      return { url: c.toDataURL('image/webp', 1), wrong, m };
    }, /** @type {[string, typeof r, number, string[], number]} */ (['data:image/png;base64,' + png.toString('base64'), r, SHARE_COLORS, qr.rows, QR_QUIET]));
    if (res.wrong) throw new Error('QR kód na snímku Sdílet nesedí s odkazem z dialogu (modul ' + res.m + ' px, špatných modulů ' + res.wrong + ')');
    fs.writeFileSync(path.join(out, 'sdilet-' + scheme + '.webp'), Buffer.from(res.url.slice(res.url.indexOf(',') + 1), 'base64'));
    console.log('sdilet-' + scheme + '.webp');
    await ctx.close();
  };

  for (const scheme of ['light', 'dark']) {
    for (const mobile of [false, true]) {
      const [w, h] = mobile ? [390, 780] : [980, 640];
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, colorScheme: /** @type {'light' | 'dark'} */ (scheme), hasTouch: mobile, isMobile: mobile, serviceWorkers: 'block', locale: 'cs-CZ' });
      await ctx.route('**/*', (route) => serve(route));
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
        // Úvodní snímky ukazují psaní textu: akordy jsou na tomhle zařízení schované (Zobrazit akordy, Alt+Shift+K).
      const chords = async (/** @type {boolean} */ on) => {
        await blur();
        await p.keyboard.press('Alt+Shift+K');
        await waitFor(p, `localStorage.getItem('lyricon:chord-view') ${on ? '!==' : '==='} '0'`);
        await p.waitForTimeout(300);
      };
      await chords(false);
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
        await chords(true);
        // Panel Píseň: okno tak vysoké, aby se sekce Akordy, Důraz a Slabiky vešly bez posouvání. Výřez je panel
        // od horního okraje po mezeru za sekcí Slabiky (další sekce začíná linkou).
        await p.setViewportSize({ width: w, height: 1000 });
        await p.click('#song-btn');
        await waitFor(p, `document.querySelectorAll('#panel .sp-sec').length >= 3`);
        // Na snímku musí být oba přepínače akordů: Akordy v této písni (píseň) i Zobrazit akordy (zařízení), oba zapnuté.
        await waitFor(p, `['cp:song', 'cp:show'].every((k) => { const i = document.querySelector('#panel input[data-focus="' + k + '"]'); return !!i && i.checked; })`);
        await blur();
        const panel = await box('#panel');
        const secs = await box('#panel .sp-sec:nth-of-type(3)');
        await cut({ x: panel.x, y: panel.y, width: panel.width, height: Math.round(secs.bottom - panel.y) + 12 }, 600, 'pisen' + sfx);
        // Vzkaz k písni se dvěma lidmi (FŠ a JAS): jen sekce Vzkaz k písni z panelu Píseň.
        await p.evaluate(`document.querySelector('#panel .sp-sec:nth-of-type(4)').scrollIntoView({ block: 'end' })`);
        await p.waitForTimeout(300);
        const tags = await p.evaluate(`[...document.querySelectorAll('#panel .sp-sec:nth-of-type(4) .sign-tag')].map((x) => x.textContent).join(' ')`);
        if (tags !== 'FŠ JAS') throw new Error('vzkaz k písni nemá štítky obou autorů: ' + tags);
        const msg = await box('#panel .sp-sec:nth-of-type(4)');
        await cut({ x: panel.x + 1, y: msg.y + 2, width: panel.width - 1, height: msg.height - 2 }, 640, 'vzkaz' + sfx);
        await p.click('#song-btn');
        await waitFor(p, `!document.querySelector('#panel .sp-sec')`);
        await p.setViewportSize({ width: w, height: h });
        await p.waitForTimeout(300);
        // Úložiště a záloha: ve vyšším okně se dialog neposouvá. Výřez od horního okraje dialogu po sekci
        // Knihovny kapel (Přidat knihovnu kapely), řez v půli mezery před sekcí Záloha do souboru. Obě přihlášení
        // i celá sekce Knihovny kapel musí být vidět.
        await p.setViewportSize({ width: w, height: 1500 });
        await p.keyboard.press('Alt+u');
        await waitFor(p, `!!document.querySelector('dialog[open] .gd-login') && !!document.querySelector('dialog[open] .gh-login') && !!document.querySelector('dialog[open] .bands-section .band-add')`);
        await p.waitForTimeout(400);
        await blur();
        const dlg = await box('dialog[open]');
        const last = await box('dialog[open] .bands-section');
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
    await shareShot(scheme);
    await bandShot(scheme);
  }
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
