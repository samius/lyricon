// Kontrola stránek lyricon.cz (landing/index.html a soukromi.html) v headless Chromiu (playwright-core), ručně, není součástí npm test:
//   npm run landing:check [-- <složka pro screenshoty>]
// Soubory ze složky landing/ se podávají lokálně pod adresou https://lyricon.cz (route v Playwrightu, nic nejde do
// sítě) s hlavičkami z landing/_headers, tedy tak, jak je uvidí návštěvník: CSP stránek povoluje jediný skript
// právě na téhle adrese (script-src https://lyricon.cz/theme.js, i s www), z file:// by se nespustil.
// Šířky 360 / 768 / 1024 / 1440, světlý i tmavý režim:
//   - žádný požadavek mimo vlastní soubory, žádná chyba ani varování v konzoli, žádný nenačtený obrázek,
//   - nic nepřetéká do strany, samostatné odkazy aspoň 44 × 44 px,
//   - kontrast (WCAG 2.x, AA) každého viditelného textu proti jeho pozadí: 4,5 : 1, velký text 3 : 1;
//     u přechodu (hero) se počítá s jeho nejhorší barvou,
//   - jediný <script> je theme.js v <head> (žádný inline kód ani obsluha událostí v atributech), CSP v <meta> ho
//     povoluje přesnou adresou, theme.js nesahá na síť ani na nic jiného než svůj klíč v localStorage,
//   - zakázané formulace o soukromí nikde v textu ani v alt,
//   - velikost jednoho načtení (HTML + theme.js + obrázky zobrazené v daném režimu a šířce); nic se nestáhne zbytečně,
//   - přepínač vzhledu (Podle systému / Světlý / Tmavý): v každé šířce a v obou systémových režimech se klávesnicí
//     přepne na opačný vzhled a znovu se zkontroluje totéž (kontrast, přetečení, cíle, obrázky). Navíc: barvy
//     stránky i všechny snímky aplikace odpovídají zvolenému vzhledu, snímků je vidět stejně jako před přepnutím,
//     fokus na přepínači je vidět, a přepnutím se stáhnou jen varianty, které jsou teď vidět. Limit velikosti
//     platí pro to, co je po přepnutí zobrazené (jako nové načtení v tom vzhledu); kolik se stáhlo od otevření
//     stránky celkem, se vypíše zvlášť.
//   - paměť volby vzhledu (theme.js, klíč lyricon:theme): uložení, obnovení stránky (vzhled platí dřív, než vznikne
//     <body>, a stáhnou se jen snímky zvoleného vzhledu), přechod na Zásady, návrat na Podle systému (klíč zmizí)
//     a zpět na úvodní stránku; neplatná hodnota klíče = podle systému,
//   - bez JavaScriptu a s nedostupným úložištěm přepínač dál přepíná (jen si volbu nepamatuje) a nic nehlásí chybu,
//   - skripty, které do stránky vkládá Cloudflare (inline i z /cdn-cgi/), CSP zablokuje a theme.js přitom běží.
// Se složkou uloží celou stránku jako <šířka>-<režim>.png (Zásady jako soukromi-<šířka>-<režim>.png), po přepnutí
// jako <šířka>-<režim systému>-na-<vzhled>.png. Při nálezu skončí s kódem 1.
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
/** Adresa, pod kterou se landing podává (stejná jako v CSP). */
const ORIGIN = 'https://lyricon.cz';
/** Jediný povolený skript a klíč, do kterého si pamatuje volbu vzhledu. */
const SCRIPT = 'theme.js';
const KEY = 'lyricon:theme';
const CSP = `default-src 'none'; script-src ${ORIGIN}/${SCRIPT} https://www.lyricon.cz/${SCRIPT}; style-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'`;
/** @type {Record<string, string>} */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon' };
/** Co theme.js nesmí obsahovat: síť, cookies, vkládání HTML, vyhodnocování textu, cizí adresy. */
const SCRIPT_RULES = [/\bfetch\s*\(/, /XMLHttpRequest/, /sendBeacon/, /WebSocket/, /EventSource/, /\bimport\b/, /\beval\s*\(/, /new\s+Function/, /\.cookie\b/, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/, /sessionStorage|indexedDB/, /\bconsole\s*\./, /https?:\/\/(?!lyricon\.cz\/theme\.js)/];

/** Hlavičky pro všechny soubory z landing/_headers (blok „/*“). @returns {Record<string, string>} */
function siteHeaders() {
  /** @type {Record<string, string>} */
  const out = {};
  let on = false;
  for (const line of fs.readFileSync(path.join(dir, '_headers'), 'utf8').split('\n')) {
    if (/^\S/.test(line)) on = line.trim() === '/*';
    else if (on && line.includes(':')) out[line.slice(0, line.indexOf(':')).trim()] = line.slice(line.indexOf(':') + 1).trim();
  }
  return out;
}

/** Soubor landingu pro cestu z adresy (Cloudflare Pages: / = index.html, /soukromi = soukromi.html), nebo null. @param {string} pathname */
function fileFor(pathname) {
  const rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname.slice(1));
  for (const f of [rel, rel + '.html']) {
    const full = path.join(dir, f);
    if (full.startsWith(dir + path.sep) && fs.existsSync(full) && fs.statSync(full).isFile()) return full;
  }
  return null;
}
/** Pozadí stránky (--bg) podle vzhledu. @type {Record<string, string>} */
const BG = { light: 'rgb(245, 246, 250)', dark: 'rgb(14, 20, 48)' };

(async () => {
  /** @type {string[]} */
  const problems = [];
  for (const [file] of PAGES) {
    const html = fs.readFileSync(path.join(dir, file), 'utf8');
    // Jediný skript: theme.js v <head>, bez inline kódu, bez defer/async (vzhled musí platit před vykreslením).
    const scripts = html.match(/<script\b[^>]*>[\s\S]*?<\/script>/gi) || [];
    if (scripts.length !== 1 || scripts[0] !== `<script src="${SCRIPT}"></script>`) problems.push(file + ': jediný povolený skript je <script src="' + SCRIPT + '"></script>, stránka má: ' + (scripts.join(' ') || 'žádný'));
    if ((html.match(/<script\b/gi) || []).length !== scripts.length) problems.push(file + ': neuzavřený nebo další <script>');
    if (html.indexOf('<script') > html.indexOf('</head>') || html.indexOf('<script') < html.indexOf('Content-Security-Policy')) problems.push(file + ': theme.js patří do <head> za CSP');
    if (/<[^>]+\son[a-z]+\s*=/i.test(html) || /javascript:/i.test(html)) problems.push(file + ': obsluha událostí v atributu nebo adresa javascript:');
    const csp = (/http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html) || ['', ''])[1];
    if (csp !== CSP) problems.push(file + ': CSP v <meta> má být přesně: ' + CSP);
    const plain = html.replace(/<[^>]*\salt="([^"]*)"[^>]*>/g, ' $1 ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    for (const re of FORBIDDEN) if (re.test(plain)) problems.push(file + ': zakázaná formulace: ' + re);
    // Přepínač vzhledu: tři přepínače se jménem pro čtečku, výchozí Podle systému; bez :has() se nesmí ukázat.
    const css = (/<style>([\s\S]*?)<\/style>/.exec(html) || ['', ''])[1];
    if (!/<div class="theme" role="radiogroup" aria-label="[^"]+">/.test(html)) problems.push(file + ': chybí přepínač vzhledu (radiogroup se jménem)');
    if (!/<input type="radio" name="theme" id="theme-auto" checked>/.test(html) || /id="theme-(light|dark)" checked/.test(html)) problems.push(file + ': výchozí vzhled musí být Podle systému');
    const shown = [...css.matchAll(/\.theme\s*\{[^}]*display:\s*([a-z-]+)/g)].map((m) => ({ at: m.index || 0, v: m[1] }));
    const sup = css.indexOf('@supports selector(:has(*))');
    if (sup < 0 || !shown.length || shown[0].v !== 'none' || shown.some((x) => x.v !== 'none' && x.at < sup)) problems.push(file + ': přepínač vzhledu musí být skrytý a ukázat se jen v @supports selector(:has(*))');
  }
  const js = fs.readFileSync(path.join(dir, SCRIPT), 'utf8');
  const code = js.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const re of SCRIPT_RULES) if (re.test(code)) problems.push(SCRIPT + ': zakázaná konstrukce ' + re);
  const keys = [...code.matchAll(/['"]lyricon:[^'"]*['"]/g)].map((m) => m[0].slice(1, -1));
  if (keys.length !== 1 || keys[0] !== KEY) problems.push(SCRIPT + ': jediný klíč úložiště má být ' + KEY + ', v kódu: ' + keys.join(', '));
  // Hlavička CSP z _headers nesmí skript zakázat (platí průnik s <meta>) ani povolit víc než <meta>.
  const headers = siteHeaders();
  const hcsp = headers['Content-Security-Policy'] || '';
  if (/(^|;)\s*(default-src|script-src)\b/.test(hcsp) && !hcsp.includes(`script-src ${ORIGIN}/${SCRIPT}`)) problems.push('_headers: CSP v hlavičce musí skript povolit stejně jako <meta>: script-src ' + ORIGIN + '/' + SCRIPT);
  // Nálezy ze zdrojového textu vypsat hned (kontroly v prohlížeči níž se vypisují po řádcích samy).
  for (const x of problems) console.log(x);
  if (shots) fs.mkdirSync(shots, { recursive: true });

  const browser = await chromium.launch();
  /**
   * Podá soubory landingu pod ORIGIN s hlavičkami z _headers; cokoli jiného odmítne. `edit` umí změnit HTML
   * (vložení skriptů jako od Cloudflare), `extra` přidá další odpovědi podle cesty.
   * @param {import('playwright-core').BrowserContext} ctx
   * @param {{ edit?: (html: string) => string, extra?: Record<string, string> }} [opts]
   */
  const serve = (ctx, opts = {}) => ctx.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (u.origin !== ORIGIN) return route.abort();
    if (opts.extra && opts.extra[u.pathname] !== undefined) return route.fulfill({ status: 200, headers: { ...headers, 'content-type': MIME['.js'] }, body: opts.extra[u.pathname] });
    const f = fileFor(u.pathname);
    if (!f) return route.fulfill({ status: 404, headers, body: '' });
    const type = MIME[path.extname(f)] || 'application/octet-stream';
    const body = opts.edit && type.startsWith('text/html') ? Buffer.from(opts.edit(fs.readFileSync(f, 'utf8'))) : fs.readFileSync(f);
    return route.fulfill({ status: 200, headers: { ...headers, 'content-type': type }, body });
  });
  /** Stav vzhledu stránky. @param {import('playwright-core').Page} p @returns {Promise<{ bg: string, picked: string, attr: string | null, stored: string | null, imgs: string[] }>} */
  const themeState = (p) => p.evaluate(`(() => { let stored = null; try { stored = localStorage.getItem(${JSON.stringify(KEY)}); } catch (e) { stored = 'nedostupné'; } return { bg: getComputedStyle(document.body).backgroundColor, picked: (document.querySelector('.theme input:checked') || {}).id || '', attr: document.documentElement.getAttribute('data-theme'), stored, imgs: [...document.images].filter((i) => i.getClientRects().length).map((i) => (i.currentSrc || i.src).split('/').pop()) }; })()`);
  /** Klávesnicí zvolí vzhled (auto / light / dark): fokus na vybranou volbu a šipkami na cílovou. @param {import('playwright-core').Page} p @param {string} to */
  const pick = async (p, to) => {
    const order = ['auto', 'light', 'dark'];
    await p.focus('.theme input:checked');
    const from = order.indexOf((await p.evaluate(`document.activeElement.id`)).replace('theme-', ''));
    const d = order.indexOf(to) - from;
    for (let k = 0; k < Math.abs(d); k++) await p.keyboard.press(d > 0 ? 'ArrowRight' : 'ArrowLeft');
    await p.evaluate(`document.activeElement && document.activeElement.blur()`);
  };
  for (const [file, prefix] of PAGES) for (const scheme of ['light', 'dark']) {
    for (const [w, h] of WIDTHS) {
      const mobile = w < 760;
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, colorScheme: /** @type {'light' | 'dark'} */ (scheme), hasTouch: mobile, isMobile: mobile });
      await serve(ctx);
      const p = await ctx.newPage();
      /** @type {string[]} */
      let issues = [];
      /** Stažené soubory (cesta → bajty), každý jednou. @type {Map<string, number>} */
      const loaded = new Map();
      p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') issues.push('konzole ' + m.type() + ': ' + m.text()); });
      p.on('pageerror', (e) => issues.push('chyba stránky: ' + e.message));
      p.on('request', (r) => {
        const u = r.url();
        if (u.startsWith('data:')) return;
        if (!u.startsWith(ORIGIN + '/')) issues.push('požadavek mimo stránku: ' + u);
        else {
          const f = fileFor(new URL(u).pathname);
          if (f) loaded.set(f, fs.statSync(f).size);
          else issues.push('chybí soubor: ' + u);
        }
      });
      p.on('requestfailed', (r) => issues.push('nenačteno: ' + r.url()));
      const kb = (/** @type {number} */ n) => (n / 1024).toFixed(0) + ' kB';
      const sum = (/** @type {Iterable<number>} */ xs) => [...xs].reduce((a, x) => a + x, 0);
      /**
       * Projede stránku (líné obrázky) a změří ji. theme = vzhled, který má stránka mít.
       * @param {string} theme
       */
      const measure = async (theme) => {
        // Líné obrázky: projet stránku, ať se načtou jako u čtenáře, který dojede na konec. Čeká se jen na
        // obrázky, které jsou vidět (skrytá varianta druhého vzhledu se nenačítá nikdy).
        await p.evaluate(`(async () => {
          for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight / 2) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 30)); }
          scrollTo(0, 0);
          await Promise.all([...document.images].filter((i) => i.getClientRects().length).map((i) => i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; })));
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
        document.querySelectorAll('a, button, summary, .theme label').forEach((el) => {
          const r = el.getBoundingClientRect();
          if (!r.width || getComputedStyle(el).display === 'inline') return;
          if (r.height < 44 || r.width < 44) small.push(el.tagName + ' „' + el.textContent.trim().slice(0, 30) + '“ ' + Math.round(r.width) + '×' + Math.round(r.height));
        });
        // Jen obrázky, které jsou vidět: skrytá varianta druhého vzhledu se nenačítá a naturalWidth nemá.
        const vis = [...document.images].filter((i) => i.getClientRects().length);
        const broken = vis.filter((i) => !i.naturalWidth).map((i) => i.currentSrc || i.src);
        const srcs = vis.map((i) => decodeURIComponent(new URL(i.currentSrc || i.src).pathname));
        const sw = document.querySelector('.theme');
        return { overflow: de.scrollWidth - de.clientWidth, height: de.scrollHeight, low, small, broken, srcs, bg: getComputedStyle(document.body).backgroundColor,
          sw: !!sw && sw.getClientRects().length > 0 && sw.getBoundingClientRect().top < 200, picked: (document.querySelector('.theme input:checked') || {}).id || '' };
      })()`);
        if (info.overflow > 0) issues.push('přetéká do strany o ' + info.overflow + ' px');
        for (const x of info.low) issues.push('kontrast: ' + x);
        for (const x of info.small) issues.push('malý cíl: ' + x);
        for (const x of info.broken) issues.push('nenačtený obrázek: ' + x);
        if (!info.sw) issues.push('přepínač vzhledu není vidět nahoře na stránce');
        if (info.bg !== BG[theme]) issues.push('pozadí stránky ' + info.bg + ' neodpovídá vzhledu ' + theme);
        const other = theme === 'light' ? 'dark' : 'light';
        for (const x of info.srcs) if (new RegExp('-' + other + '\\.webp$').test(x)) issues.push('snímek druhého vzhledu: ' + path.basename(x));
        return info;
      };
      const page = path.join(dir, file);
      const script = path.join(dir, SCRIPT);
      /** Cesty v adrese → soubory (jako loaded). @param {string[]} srcs */
      const files = (srcs) => srcs.map((x) => fileFor(x) || x);
      await p.goto(ORIGIN + (file === 'index.html' ? '/' : '/' + file.replace(/\.html$/, '')));
      const info = await measure(scheme);
      info.srcs = files(info.srcs);
      if (!loaded.has(script)) issues.push(SCRIPT + ' se nenačetl');
      if (info.picked !== 'theme-auto') issues.push('výchozí volba přepínače je ' + info.picked);
      const first = new Set(loaded.keys());
      const bytes = sum(loaded.values());
      for (const f of first) if (f !== page && f !== script && !info.srcs.includes(f)) issues.push('staženo zbytečně: ' + path.basename(f));
      if (bytes > MAX_BYTES) issues.push('načtení ' + Math.round(bytes / 1024) + ' kB > ' + MAX_BYTES / 1024 + ' kB');
      if (shots) await p.screenshot({ path: path.join(shots, `${prefix}${w}-${scheme}.png`), fullPage: true });
      console.log(`${file} ${w} ${scheme}: výška ${info.height} px, načteno ${kb(bytes)}` + (issues.length ? '\n  ' + issues.join('\n  ') : ', ok'));
      problems.push(...issues.map((i) => `${file} ${w} ${scheme}: ${i}`));

      // Přepnutí proti systému jen klávesnicí: Tab dojde na přepínač (nejvýš třetí zastávka od začátku
      // stránky), šipka vpravo jednou = Světlý, dvakrát = Tmavý.
      issues = [];
      const to = scheme === 'light' ? 'dark' : 'light';
      await p.evaluate(`document.activeElement && document.activeElement.blur()`);
      let tabs = 0;
      while (tabs < 3 && (await p.evaluate(`document.activeElement ? document.activeElement.id : ''`)) !== 'theme-auto') {
        await p.keyboard.press('Tab');
        tabs++;
      }
      if ((await p.evaluate(`document.activeElement ? document.activeElement.id : ''`)) !== 'theme-auto') issues.push('na přepínač vzhledu se nejde dostat klávesou Tab');
      for (let k = 0; k < (to === 'light' ? 1 : 2); k++) await p.keyboard.press('ArrowRight');
      const focus = await p.evaluate(`(() => { const a = document.activeElement; const s = a && a.nextElementSibling; const cs = s ? getComputedStyle(s) : null; return { id: a ? a.id : '', checked: !!(a && a.checked), ring: !!cs && cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2, ringColor: cs ? cs.outlineColor : '', back: cs ? cs.backgroundColor : '' }; })()`);
      if (focus.id !== 'theme-' + to || !focus.checked) issues.push('klávesnicí se nepřepnulo na ' + to + ' (fokus ' + focus.id + ')');
      if (!focus.ring || focus.ringColor === focus.back) issues.push('fokus na přepínači není vidět');
      const sw = await measure(to);
      sw.srcs = files(sw.srcs);
      const kept = await themeState(p);
      if (kept.stored !== to) issues.push('volba se neuložila: ' + KEY + ' = ' + kept.stored);
      if (sw.srcs.length !== info.srcs.length) issues.push('po přepnutí je vidět ' + sw.srcs.length + ' obrázků, před ním ' + info.srcs.length);
      // Co je teď zobrazené (jako nové načtení v tomhle vzhledu) a co se stáhlo od otevření stránky celkem.
      const view = fs.statSync(page).size + fs.statSync(script).size + sum([...new Set(sw.srcs)].map((f) => loaded.get(f) || 0));
      const total = sum(loaded.values());
      for (const f of loaded.keys()) if (!first.has(f) && !sw.srcs.includes(f)) issues.push('přepnutí stáhlo obrázek, který není vidět: ' + path.basename(f));
      if (view > MAX_BYTES) issues.push('zobrazeno ' + Math.round(view / 1024) + ' kB > ' + MAX_BYTES / 1024 + ' kB');
      if (shots) {
        await p.evaluate(`document.activeElement && document.activeElement.blur()`);
        await p.screenshot({ path: path.join(shots, `${prefix}${w}-${scheme}-na-${to}.png`), fullPage: true });
      }
      console.log(`${file} ${w} ${scheme} → přepnuto na ${to}: zobrazeno ${kb(view)}, od otevření staženo celkem ${kb(total)}` + (issues.length ? '\n  ' + issues.join('\n  ') : ', ok'));
      problems.push(...issues.map((i) => `${file} ${w} ${scheme} → ${to}: ${i}`));
      await ctx.close();
    }
  }
  /** Vypíše výsledek scénáře a přidá nálezy. @param {string} name @param {string[]} issues */
  const report = (name, issues) => {
    console.log(name + (issues.length ? '\n  ' + issues.join('\n  ') : ', ok'));
    problems.push(...issues.map((i) => name + ': ' + i));
  };
  /** Zapíše do `issues`, co se na stránce pokazilo (konzole, chyby, požadavky ven). @param {import('playwright-core').Page} p @param {string[]} issues */
  const watch = (p, issues) => {
    p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') issues.push('konzole ' + m.type() + ': ' + m.text()); });
    p.on('pageerror', (e) => issues.push('chyba stránky: ' + e.message));
    p.on('request', (r) => { if (!r.url().startsWith(ORIGIN + '/') && !r.url().startsWith('data:')) issues.push('požadavek mimo stránku: ' + r.url()); });
  };

  // ---------- paměť volby vzhledu: uložení, obnovení, Zásady, návrat na Podle systému ----------
  for (const scheme of ['light', 'dark']) for (const [w, h] of [WIDTHS[0], WIDTHS[3]]) {
    const to = scheme === 'light' ? 'dark' : 'light';
    /** @type {string[]} */
    const issues = [];
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: /** @type {'light' | 'dark'} */ (scheme), hasTouch: w < 760, isMobile: w < 760 });
    await serve(ctx);
    // Vzhled ve chvíli, kdy vznikne <body>: uložená volba musí platit dřív, než je co vykreslit.
    await ctx.addInitScript(() => {
      const seen = new MutationObserver(() => {
        if (!document.body) return;
        seen.disconnect();
        /** @type {any} */ (window).__atBody = document.documentElement.getAttribute('data-theme');
      });
      seen.observe(document, { childList: true, subtree: true });
    });
    const p = await ctx.newPage();
    watch(p, issues);
    /** Obrázky stažené od posledního vynulování. @type {string[]} */
    let got = [];
    p.on('request', (r) => { if (/\.(webp|png)$/.test(r.url())) got.push(r.url().split('/').pop() || ''); });
    /** @param {string} what @param {string} theme vzhled, který má být vidět @param {string} picked @param {string | null} stored */
    const expect = async (what, theme, picked, stored) => {
      const st = await themeState(p);
      if (st.bg !== BG[theme]) issues.push(what + ': pozadí ' + st.bg + ' není ' + theme);
      if (st.picked !== 'theme-' + picked) issues.push(what + ': vybraná volba ' + st.picked + ', čekám theme-' + picked);
      if (st.stored !== stored) issues.push(what + ': ' + KEY + ' = ' + st.stored + ', čekám ' + stored);
      if (st.attr !== stored) issues.push(what + ': data-theme = ' + st.attr + ', čekám ' + stored);
      const other = theme === 'light' ? 'dark' : 'light';
      for (const x of st.imgs) if (x.endsWith('-' + other + '.webp')) issues.push(what + ': snímek druhého vzhledu ' + x);
      return st;
    };
    const scrollAll = () => p.evaluate(`(async () => { for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight / 2) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 30)); } scrollTo(0, 0); await new Promise((r) => setTimeout(r, 200)); })()`);
    await p.goto(ORIGIN + '/');
    await expect('první otevření', scheme, 'auto', null);
    await pick(p, to);
    await expect('po přepnutí', to, to, to);
    // Obnovení: volba platí před vznikem <body>, stáhnou se jen snímky zvoleného vzhledu a vejdou se do limitu.
    got = [];
    await p.reload();
    await scrollAll();
    await expect('po obnovení', to, to, to);
    if ((await p.evaluate(`window.__atBody`)) !== to) issues.push('po obnovení: při vzniku <body> je data-theme ' + (await p.evaluate(`String(window.__atBody)`)) + ', čekám ' + to);
    for (const x of got) if (x.endsWith('-' + scheme + '.webp')) issues.push('po obnovení se stáhl snímek systémového vzhledu: ' + x);
    const bytes = fs.statSync(path.join(dir, 'index.html')).size + fs.statSync(path.join(dir, SCRIPT)).size + [...new Set(got)].reduce((a, x) => a + fs.statSync(fileFor('/img/' + x) || fileFor('/' + x) || '').size, 0);
    if (bytes > MAX_BYTES) issues.push('po obnovení načteno ' + Math.round(bytes / 1024) + ' kB > ' + MAX_BYTES / 1024 + ' kB');
    // Přechod na Zásady odkazem v patičce: stejná volba.
    await Promise.all([p.waitForURL(ORIGIN + '/soukromi'), p.click('footer a[href="/soukromi"]')]);
    await expect('Zásady', to, to, to);
    if ((await p.evaluate(`window.__atBody`)) !== to) issues.push('Zásady: při vzniku <body> je data-theme ' + (await p.evaluate(`String(window.__atBody)`)));
    // Zpět na Podle systému: klíč zmizí, stránka podle systému; platí i po návratu na úvodní stránku.
    await pick(p, 'auto');
    await expect('Zásady → Podle systému', scheme, 'auto', null);
    await Promise.all([p.waitForURL(ORIGIN + '/'), p.click('a.back')]);
    await expect('návrat na úvodní stránku', scheme, 'auto', null);
    // Neplatná hodnota klíče (ruční zásah, starší verze): podle systému, nic se nerozbije.
    await p.evaluate(`localStorage.setItem(${JSON.stringify(KEY)}, 'cosi')`);
    await p.reload();
    const bad = await themeState(p);
    if (bad.bg !== BG[scheme] || bad.picked !== 'theme-auto' || bad.attr !== null) issues.push('neplatná hodnota klíče: pozadí ' + bad.bg + ', volba ' + bad.picked + ', data-theme ' + bad.attr);
    report(`paměť vzhledu ${w} ${scheme} → ${to}: po obnovení ${(bytes / 1024).toFixed(0)} kB`, issues);
    await ctx.close();
  }

  // ---------- bez JavaScriptu a bez úložiště: přepínač přepíná, jen si volbu nepamatuje ----------
  for (const [name, opts, init] of /** @type {[string, object, boolean][]} */ ([['bez JavaScriptu', { javaScriptEnabled: false }, false], ['úložiště nedostupné', {}, true]])) {
    for (const file of ['/', '/soukromi']) {
      /** @type {string[]} */
      const issues = [];
      const ctx = await browser.newContext({ viewport: { width: 1024, height: 768 }, colorScheme: 'light', ...opts });
      await serve(ctx);
      if (init) await ctx.addInitScript(() => Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Access is denied', 'SecurityError'); } }));
      const p = await ctx.newPage();
      watch(p, issues);
      await p.goto(ORIGIN + file);
      // Čtení stavu přes CDP funguje i s vypnutým JavaScriptem stránky; klik je skutečný vstup.
      const bg = () => p.evaluate(`getComputedStyle(document.body).backgroundColor`);
      if ((await bg()) !== BG.light) issues.push('výchozí pozadí ' + (await bg()));
      await p.click('label:has(#theme-dark)');
      if ((await bg()) !== BG.dark) issues.push('po volbě Tmavý je pozadí ' + (await bg()));
      if (file === '/') {
        const imgs = await p.evaluate(`[...document.images].filter((i) => i.getClientRects().length).map((i) => (i.currentSrc || i.src).split('/').pop())`);
        if (imgs.some((/** @type {string} */ x) => x.endsWith('-light.webp')) || !imgs.some((/** @type {string} */ x) => x.endsWith('-dark.webp'))) issues.push('po volbě Tmavý jsou vidět snímky: ' + imgs.join(' '));
      }
      await p.click('label:has(#theme-auto)');
      if ((await bg()) !== BG.light) issues.push('po volbě Podle systému je pozadí ' + (await bg()));
      await p.click('label:has(#theme-dark)');
      await p.reload();
      if ((await bg()) !== BG.light) issues.push('po obnovení si stránka volbu pamatuje, i když nemá kam: pozadí ' + (await bg()));
      report(`${name} ${file}`, issues);
      await ctx.close();
    }
  }

  // ---------- skripty vložené Cloudflarem (inline i /cdn-cgi/) zůstávají blokované, theme.js běží ----------
  for (const file of ['/', '/soukromi']) {
    /** @type {string[]} */
    const issues = [];
    /** @type {string[]} */
    const blocked = [];
    const cf = '/cdn-cgi/challenge-platform/scripts/jsd/main.js';
    const ctx = await browser.newContext({ viewport: { width: 1024, height: 768 }, colorScheme: 'light' });
    await serve(ctx, {
      edit: (html) => html.replace('</body>', `<script>window.__cfInline = 1;</script><script src="${cf}"></script><img src="apple-touch-icon.png" alt="" onerror="window.__cfAttr = 1" onload="window.__cfAttr = 1"></body>`),
      extra: { [cf]: 'window.__cfFile = 1;' },
    });
    await ctx.addInitScript((key) => localStorage.setItem(key, 'dark'), KEY);
    const p = await ctx.newPage();
    p.on('console', (m) => { if (/Content Security Policy/.test(m.text())) blocked.push(m.text()); else if (m.type() === 'error' || m.type() === 'warning') issues.push('konzole: ' + m.text()); });
    p.on('pageerror', (e) => issues.push('chyba stránky: ' + e.message));
    await p.goto(ORIGIN + file);
    await p.waitForTimeout(300);
    const ran = await p.evaluate(`[window.__cfInline, window.__cfFile, window.__cfAttr].map((x) => x === 1)`);
    if (ran[0]) issues.push('inline skript se spustil');
    if (ran[1]) issues.push('skript z /cdn-cgi/ se spustil');
    if (ran[2]) issues.push('obsluha události v atributu se spustila');
    if (blocked.length < 3) issues.push('CSP ohlásila jen ' + blocked.length + ' zablokování ze 3');
    const st = await themeState(p);
    if (st.attr !== 'dark' || st.bg !== BG.dark) issues.push('theme.js neběžel: data-theme ' + st.attr + ', pozadí ' + st.bg);
    report(`vložené skripty blokované ${file}: CSP zablokovala ${blocked.length}`, issues);
    await ctx.close();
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
