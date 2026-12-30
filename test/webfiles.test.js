'use strict';
// Soubory pro web, manifest, ikony a service worker (plán kap. 5): seznam v sw.js musí odpovídat
// skutečným souborům aplikace, cache se jen naplní při instalaci a nikdy se do ní nic nepřidá.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { webFiles, precacheFiles, version, withHeader, root, OG_IMAGE } = require('../tools/webfiles.js');
const { dist, MARK, CF_HEADERS, CF_ROUTES } = require('../tools/dist.js');
const LC = require('./load.js');
const { ORDER } = LC;

const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const html = read('index.html');
/** Místní odkazy z index.html (src= a href=), bez „./“. */
const htmlRefs = [...html.matchAll(/\s(?:src|href)="([^"]+)"/g)].map((m) => m[1].replace(/^\.\//, ''));
const scripts = [...html.matchAll(/<script (?:defer )?src="\.\/([^"]+)"><\/script>/g)].map((m) => m[1]);

test('všechny soubory pro web existují a jsou to soubory', () => {
  for (const f of webFiles()) assert.ok(fs.statSync(path.join(root, f)).isFile(), f);
});

test('index.html odkazuje jen na soubory pro web a načítá každý skript ze src/ a config.js (jako první)', () => {
  const files = new Set(webFiles());
  for (const r of htmlRefs) assert.ok(files.has(r), 'index.html odkazuje na ' + r + ', který není v seznamu pro web');
  assert.equal(scripts[0], 'config.js', 'config.js se načítá před ostatními skripty (tech 7)');
  const srcJs = webFiles().filter((f) => f.startsWith('src/') || f === 'config.js');
  assert.deepEqual([...srcJs].sort(), [...scripts].sort(), 'každý src/*.js má být v index.html (a nic navíc)');
});

test('vzhled: src/theme.js je jediný synchronní skript, v <head> za meta theme-color (první snímek ve zvoleném režimu)', () => {
  const sync = [...html.matchAll(/<script src="\.\/([^"]+)"><\/script>/g)].map((m) => m[1]);
  assert.deepEqual(sync, ['src/theme.js']);
  const at = html.indexOf('<script src="./src/theme.js">');
  assert.ok(at > html.lastIndexOf('<meta name="theme-color"'), 'theme.js až za meta theme-color');
  assert.ok(at < html.indexOf('</head>'), 'theme.js v <head>');
  assert.ok(precacheFiles().includes('src/theme.js'), 'theme.js v přednačtení service workeru');
});

test('test/load.js načítá moduly ve stejném pořadí jako index.html', () => {
  const order = scripts.map((s) => s.replace(/^src\/|\.js$/g, '')).filter((n) => ORDER.includes(n));
  assert.deepEqual(order, ORDER);
});

test('manifest: česky, relativní start_url a scope, ikony z webu se správnou velikostí', () => {
  const m = JSON.parse(read('manifest.webmanifest'));
  assert.equal(m.name, 'Lyricon');
  assert.equal(m.short_name, 'Lyricon');
  // Barvy značky (DESIGN.md: theme_color i background_color navy, splash = zlaté logo na navy).
  assert.equal(m.theme_color, '#141b3d');
  assert.equal(m.background_color, '#141b3d');
  assert.equal(m.lang, 'cs');
  assert.equal(m.start_url, './');
  assert.equal(m.scope, './');
  assert.equal(m.display, 'standalone');
  const files = new Set(webFiles());
  const purposes = new Set();
  for (const ic of m.icons) {
    assert.ok(files.has(ic.src), 'ikona ' + ic.src + ' není v seznamu pro web');
    purposes.add(ic.purpose + ' ' + ic.sizes);
    if (ic.type === 'image/png') {
      const b = fs.readFileSync(path.join(root, ic.src));
      assert.equal(b.toString('latin1', 1, 4), 'PNG');
      const [w, hgt] = [b.readUInt32BE(16), b.readUInt32BE(20)];
      assert.equal(`${w}x${hgt}`, ic.sizes, ic.src);
    }
  }
  for (const need of ['any 192x192', 'any 512x512', 'maskable 192x192', 'maskable 512x512']) assert.ok(purposes.has(need), need);
  const apple = fs.readFileSync(path.join(root, 'icons/apple-touch-icon.png'));
  assert.equal(apple.readUInt32BE(16), 180);
});

/** Rozměr PNG (IHDR) a typ barvy (6 = RGBA, 2 = RGB). @param {Buffer} b */
const pngInfo = (b) => ({ png: b.toString('latin1', 1, 4) === 'PNG', w: b.readUInt32BE(16), h: b.readUInt32BE(20), type: b.readUInt8(25) });

test('favicon.ico: ICO se dvěma PNG 16 a 32 px (stejný soubor na webu aplikace i landingu)', () => {
  for (const f of ['favicon.ico', 'landing/favicon.ico']) {
    const b = fs.readFileSync(path.join(root, f));
    assert.equal(b.readUInt16LE(2), 1, f + ': typ ICO');
    assert.equal(b.readUInt16LE(4), 2, f);
    const sizes = [0, 1].map((i) => {
      const off = b.readUInt32LE(6 + 16 * i + 12);
      const len = b.readUInt32LE(6 + 16 * i + 8);
      const p = pngInfo(b.subarray(off, off + len));
      assert.ok(p.png && p.w === b.readUInt8(6 + 16 * i), f);
      return `${p.w}x${p.h}`;
    });
    assert.deepEqual(sizes, ['16x16', '32x32']);
  }
  assert.ok(fs.readFileSync(path.join(root, 'favicon.ico')).equals(fs.readFileSync(path.join(root, 'landing/favicon.ico'))));
});

test('ikony PWA a apple-touch-icon: PNG ve správném rozměru a v seznamu pro web (průhlednost rohů hlídá smoke 25)', () => {
  const files = new Set(webFiles());
  for (const [f, s] of [['icons/icon-192.png', 192], ['icons/icon-512.png', 512], ['icons/maskable-192.png', 192], ['icons/maskable-512.png', 512], ['icons/apple-touch-icon.png', 180]]) {
    const p = pngInfo(fs.readFileSync(path.join(root, f)));
    assert.ok(p.png && p.w === s && p.h === s, f);
    assert.ok(files.has(f), f + ' není v seznamu pro web');
  }
});

test('og:image 1200×630 pro aplikaci i landing: na webu, ale ne v cache service workeru', () => {
  for (const f of [OG_IMAGE, 'landing/' + OG_IMAGE]) {
    const p = pngInfo(fs.readFileSync(path.join(root, f)));
    assert.deepEqual([p.png, p.w, p.h], [true, 1200, 630], f);
    assert.ok(fs.statSync(path.join(root, f)).size < 200 * 1024, f + ' do 200 kB (tools/png-palette.js)');
  }
  assert.ok(fs.readFileSync(path.join(root, OG_IMAGE)).equals(fs.readFileSync(path.join(root, 'landing', OG_IMAGE))), 'aplikace i landing mají bajtově stejný og-image.png');
  assert.ok(webFiles().includes(OG_IMAGE));
  assert.ok(!precacheFiles().includes(OG_IMAGE));
});

/** Hodnota <meta property|name="…" content="…">. @param {string} doc @param {string} key */
const meta = (doc, key) => {
  const m = new RegExp(`<meta (?:property|name)="${key.replace(/[.:]/g, '\\$&')}" content="([^"]*)">`).exec(doc);
  return m ? m[1] : null;
};

test('index.html: titulek Lyricon, og/twitter meta s absolutní og:image, favicon a apple-touch-icon na webu', () => {
  assert.match(html, /<title>Lyricon<\/title>/);
  assert.equal(meta(html, 'og:title'), 'Lyricon');
  assert.equal(meta(html, 'og:site_name'), 'Lyricon');
  assert.equal(meta(html, 'og:url'), 'https://app.lyricon.cz/');
  assert.equal(meta(html, 'og:image'), 'https://app.lyricon.cz/' + OG_IMAGE);
  assert.equal(meta(html, 'og:image:width'), '1200');
  assert.equal(meta(html, 'og:image:height'), '630');
  assert.ok(meta(html, 'og:image:alt'));
  assert.ok(meta(html, 'og:description'));
  assert.equal(meta(html, 'twitter:card'), 'summary_large_image');
  assert.match(html, /<link rel="icon" href="\.\/favicon\.ico"/);
  assert.match(html, /<link rel="apple-touch-icon" href="\.\/icons\/apple-touch-icon\.png">/);
  assert.match(html, /<span class="brand"><img src="\.\/icons\/brand\/logo-h\.webp" alt="Lyricon"/);
});

test('landing: titulek, og meta, odkazy jen na soubory v landing/ (nasazuje se samostatně), CSP bez cizích zdrojů', () => {
  const land = read('landing/index.html');
  assert.match(land, /<title>Lyricon – psaní textů písní<\/title>/);
  assert.equal(meta(land, 'og:url'), 'https://lyricon.cz/');
  assert.equal(meta(land, 'og:image'), 'https://lyricon.cz/' + OG_IMAGE);
  assert.equal(meta(land, 'twitter:card'), 'summary_large_image');
  assert.equal(meta(land, 'theme-color'), '#141b3d');
  // Odkazy <a> smějí ven jen na aplikaci a zdrojový kód; vše ostatní (obrázky, ikony) jsou soubory v landing/.
  const links = [...land.matchAll(/<a\s[^>]*href="([^"]+)"/g)].map((m) => m[1]);
  for (const l of links) assert.match(l, /^(https:\/\/(app\.lyricon\.cz\/$|github\.com\/samius\/lyricon(\/|$))|\/soukromi$|mailto:[^@\s"]+@[^@\s"]+$)/, 'odkaz ' + l);
  assert.ok(links.includes('/soukromi'), 'patička odkazuje na Zásady ochrany soukromí');
  const refs = [...land.matchAll(/<(?!a\s)[^>]*\s(?:src|href|srcset)="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(refs.length >= 4);
  for (const r of refs) assert.ok(fs.statSync(path.join(root, 'landing', r)).isFile(), 'landing odkazuje na ' + r);
  for (const f of [OG_IMAGE]) assert.ok(fs.existsSync(path.join(root, 'landing', f)), f);
  const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(land)?.[1] || '';
  assert.equal(csp, "default-src 'none'; script-src https://lyricon.cz/theme.js https://www.lyricon.cz/theme.js; style-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'");
  const noLinks = land.replace(/<a\s[^>]*>/g, '');
  assert.doesNotMatch(noLinks, /https?:\/\/(?!app\.lyricon\.cz\/|(?:www\.)?lyricon\.cz\/)/, 'žádný cizí web mimo odkazy (písma z CDN apod.)');
  assert.deepEqual(land.match(/<script\b[^>]*>/gi), ['<script src="theme.js">'], 'jediný skript úvodní stránky je theme.js (volba vzhledu), žádný inline');
});

test('landing/soukromi.html: Zásady ochrany soukromí na lyricon.cz/soukromi, jediný skript theme.js, bez cizích zdrojů, stejná CSP', () => {
  const page = read('landing/soukromi.html');
  assert.match(page, /<html lang="cs">/);
  assert.match(page, /<title>Zásady ochrany soukromí – Lyricon<\/title>/);
  assert.equal(meta(page, 'og:url'), 'https://lyricon.cz/soukromi');
  assert.equal(meta(page, 'og:image'), 'https://lyricon.cz/' + OG_IMAGE);
  assert.equal(meta(page, 'theme-color'), '#141b3d');
  assert.equal((page.match(/<h1\b/g) || []).length, 1, 'jediný h1');
  assert.deepEqual(page.match(/<script\b[^>]*>/gi), ['<script src="theme.js">'], 'jediný skript stránky je theme.js (volba vzhledu), žádný inline');
  assert.doesNotMatch(page, /<!--/, 'žádné komentáře v HTML');
  assert.doesNotMatch(page, /GOOGLE:/, 'značky variant z návrhu textu na stránku nepatří');
  const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(page)?.[1] || '';
  assert.equal(csp, "default-src 'none'; script-src https://lyricon.cz/theme.js https://www.lyricon.cz/theme.js; style-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'");
  // Odkazy ven jen na aplikaci, zdrojový kód a zásady Google API; zpět na úvodní stránku a na sebe sama.
  const links = [...page.matchAll(/<a\s[^>]*href="([^"]+)"/g)].map((m) => m[1]);
  for (const l of links) assert.match(l, /^(https:\/\/(app\.lyricon\.cz\/$|github\.com\/samius\/lyricon(\/|$)|developers\.google\.com\/terms\/api-services-user-data-policy$)|\/$|\/soukromi$|mailto:[^@\s"]+@[^@\s"]+$)/, 'odkaz ' + l);
  assert.ok(links.includes('/') && links.includes('https://github.com/samius/lyricon'));
  const refs = [...page.matchAll(/<(?!a\s)[^>]*\s(?:src|href|srcset)="([^"]+)"/g)].map((m) => m[1]);
  for (const r of refs) assert.ok(fs.statSync(path.join(root, 'landing', r)).isFile(), 'soukromi odkazuje na ' + r);
  const noLinks = page.replace(/<a\s[^>]*>/g, '');
  assert.doesNotMatch(noLinks, /https?:\/\/(?!app\.lyricon\.cz\/|(?:www\.)?lyricon\.cz\/)/, 'žádný cizí web mimo odkazy');
});

test('landing a Zásady: jedna a táž kontaktní adresa (mailto), stejná patička, bez věty o počítání požadavků z IP', () => {
  const pages = ['landing/index.html', 'landing/soukromi.html'].map(read);
  const mails = new Set(pages.flatMap((p) => [...p.matchAll(/href="mailto:([^"]+)"/g)].map((m) => m[1])));
  assert.equal(mails.size, 1, 'mailto: jen jedna adresa, shodná na obou stránkách');
  for (const p of pages) assert.match(p, /href="mailto:/, 'obě stránky mají kontakt');
  const footer = (/** @type {string} */ p) => (/<footer>[\s\S]*<\/footer>/.exec(p) || [''])[0].replace(/ aria-current="page"/, '');
  assert.equal(footer(pages[0]), footer(pages[1]), 'patička je na obou stránkách stejná');
  for (const p of pages) assert.doesNotMatch(p, /požadavky z jedné IP/, 'věta o počítání požadavků z IP na web nepatří');
});

test('dialog Úložiště a záloha odkazuje na Zásady ochrany soukromí (nová karta)', () => {
  const src = read('src/ghui.js');
  assert.match(src, /const PRIVACY_URL = 'https:\/\/lyricon\.cz\/soukromi';/);
  assert.match(src, /ext\(PRIVACY_URL, 'Zásady ochrany soukromí'\)/);
});

test('dialog Úložiště: text o přihlašovací službě (T3) se shoduje s landingem, bez věty o počítání požadavků z IP', () => {
  const t3 = (/const T3 = '([^']*)';/.exec(read('src/ghui.js')) || [])[1];
  assert.ok(t3, 'T3 v src/ghui.js');
  assert.ok(read('landing/index.html').includes(`<p>${t3}</p>`), 'T3 je na landingu slovo od slova');
  assert.doesNotMatch(read('src/ghui.js'), /požadavky z jedné IP/);
});

test('pwa.js registruje ./sw.js a přidá ./manifest.webmanifest, které jsou v seznamu pro web', () => {
  const src = read('src/pwa.js');
  assert.match(src, /register\('\.\/sw\.js'/);
  assert.match(src, /'\.\/manifest\.webmanifest'/);
  assert.ok(webFiles().includes('sw.js') && webFiles().includes('manifest.webmanifest'));
});

test('sw.js je aktuální: seznam souborů = soubory pro web (bez sw.js) + „./“, verze = otisk obsahu', () => {
  const sw = read('sw.js');
  assert.equal(withHeader(sw), sw, 'sw.js není aktuální – spusť `npm run sw`');
  const env = loadSw();
  assert.deepEqual([...env.FILES], precacheFiles());
  assert.equal(env.VERSION, version());
  for (const f of env.FILES) if (f !== './') assert.ok(fs.existsSync(path.join(root, f)), f);
  // Nic z vývoje (testy, nástroje, dokumentace, balíčky) do cache nejde.
  assert.ok(env.FILES.every((f) => !/^(test|tools|docs|node_modules|smoke-out|dist)\/|package|README|DEPLOY|\.md$/.test(f)));
});

/**
 * sw.js ve vm s falešným self/caches/fetch.
 * @param {Record<string, string[]>} [existing] už existující cache
 */
function loadSw(existing = {}) {
  /** @type {Record<string, Function>} */
  const handlers = {};
  /** @type {Map<string, Map<string, string>>} */
  const store = new Map(Object.entries(existing).map(([k, v]) => [k, new Map(v.map((u) => [u, 'old']))]));
  const log = { put: 0, fetched: /** @type {string[]} */ ([]), skip: 0, claim: 0 };
  const scope = 'https://lyricon.example/app/';
  const abs = (u) => new URL(u, scope).href.replace(/\?.*$/, '');
  const cacheObj = (name) => {
    if (!store.has(name)) store.set(name, new Map());
    const m = store.get(name);
    return {
      addAll: async (reqs) => reqs.forEach((r) => m.set(abs(r.url), 'body:' + r.url + ':' + r.cache)),
      put: async () => { log.put++; },
      add: async () => { log.put++; },
      match: async (req, opts = {}) => {
        const u = typeof req === 'string' ? abs(req) : (opts.ignoreSearch ? abs(req.url) : req.url);
        return m.get(u) || undefined;
      },
    };
  };
  const ctx = {
    self: {
      addEventListener: (t, fn) => (handlers[t] = fn),
      skipWaiting: async () => { log.skip++; },
      clients: { claim: async () => { log.claim++; } },
      registration: { scope },
    },
    caches: {
      open: async (n) => cacheObj(n),
      keys: async () => [...store.keys()],
      delete: async (n) => store.delete(n),
    },
    fetch: async (req) => {
      log.fetched.push(req.url);
      return 'network:' + req.url;
    },
    Request: class { constructor(u, o = {}) { this.url = new URL(u, scope).href; this.cache = o.cache; } },
    URL,
    Promise,
  };
  vm.createContext(ctx);
  vm.runInContext(read('sw.js') + '\n;globalThis.FILES = FILES; globalThis.VERSION = VERSION; globalThis.CACHE = CACHE;', ctx);
  /** Událost s waitUntil / respondWith; vrací slib, na který SW čekal, nebo odpověď. */
  const fire = async (type, extra = {}) => {
    let p = null;
    let r = undefined;
    handlers[type]({ ...extra, waitUntil: (x) => (p = x), respondWith: (x) => (r = x) });
    if (p) await p;
    return r === undefined ? undefined : await r;
  };
  return { FILES: ctx.FILES, VERSION: ctx.VERSION, CACHE: ctx.CACHE, fire, store, log, scope };
}

test('SW: instalace uloží přesně seznam souborů (mimo HTTP cache), aktivace smaže jen staré cache lyricon', async () => {
  const sw = loadSw({ 'lyricon-stara': ['https://lyricon.example/app/index.html'], 'cizi-cache': ['x'] });
  await sw.fire('install');
  const mine = sw.store.get(sw.CACHE);
  assert.equal(mine.size, sw.FILES.length);
  assert.ok([...mine.values()].every((v) => v.endsWith(':reload')));
  assert.equal(sw.log.skip, 1);
  await sw.fire('activate');
  assert.deepEqual([...sw.store.keys()].sort(), ['cizi-cache', sw.CACHE].sort());
  assert.equal(sw.log.claim, 1);
});

test('SW: cache-first, stránka s fragmentem i dotazem = index.html z cache, nic dalšího se do cache nezapíše', async () => {
  const sw = loadSw();
  await sw.fire('install');
  const req = (u, mode = 'no-cors', method = 'GET') => ({ url: new URL(u, sw.scope).href, mode, method });
  // Fragment se na SW neposílá: navigace na ./ nebo ./index.html (i s ?…) dostane index z cache.
  assert.match(String(await sw.fire('fetch', { request: req('./', 'navigate') })), /^body:/);
  assert.match(String(await sw.fire('fetch', { request: req('./index.html?x=1', 'navigate') })), /^body:/);
  assert.match(String(await sw.fire('fetch', { request: req('./src/app.js') })), /^body:/);
  assert.deepEqual(sw.log.fetched, []);
  // Neznámý soubor jde na síť a do cache se neuloží.
  assert.equal(await sw.fire('fetch', { request: req('./neco.json') }), 'network:https://lyricon.example/app/neco.json');
  // Mimo scope, cizí původ a POST SW neobsluhuje vůbec.
  assert.equal(await sw.fire('fetch', { request: req('https://lyricon.example/jinde.js') }), undefined);
  assert.equal(await sw.fire('fetch', { request: req('https://cizi.example/app/x.js') }), undefined);
  assert.equal(await sw.fire('fetch', { request: req('./', 'navigate', 'POST') }), undefined);
  assert.equal(sw.log.put, 0);
  assert.equal(sw.store.get(sw.CACHE).size, sw.FILES.length);
  assert.doesNotMatch(read('sw.js').replace(/\/\/.*$/gm, ''), /\.put\(|cache\.add\(|localStorage|location\.hash/);
});

test('SW: api.github.com (GET i PUT, s tokenem) neobsluhuje, nic z něj nejde do cache (tech 3.4)', async () => {
  const sw = loadSw();
  await sw.fire('install');
  for (const [url, method] of [['https://api.github.com/repos/tomas-pise/lyricon-texty/contents/lyricon/songs', 'GET'], ['https://api.github.com/repos/tomas-pise/lyricon-texty/git/blobs/' + 'a'.repeat(40), 'GET'], ['https://api.github.com/repos/tomas-pise/lyricon-texty/contents/lyricon/songs/aaaaaaaaaa.lyricon', 'PUT']]) {
    assert.equal(await sw.fire('fetch', { request: { url, mode: 'cors', method } }), undefined, url);
  }
  assert.deepEqual(sw.log.fetched, []);
  assert.equal(sw.log.put, 0);
  assert.equal(sw.store.get(sw.CACHE).size, sw.FILES.length);
});

test('CSP v repu: connect-src jen self, https://api.github.com, https://www.googleapis.com (Google Disk) a most lyricon-mcp na 127.0.0.1:47815–47819 (tech 3.4, 7; v1.2 3.2)', () => {
  const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(read('index.html'))[1];
  const connect = csp.split(';').map((x) => x.trim()).find((x) => x.startsWith('connect-src'));
  const ports = LC.aiconnect.PORTS.map((p) => 'ws://127.0.0.1:' + p);
  assert.equal(connect, "connect-src 'self' https://api.github.com https://www.googleapis.com " + ports.join(' '));
  assert.doesNotMatch(csp, /accounts\.google\.com|oauth2\.googleapis\.com/, 'přihlášení je navigace a výměna kódu jde přes vlastní původ');
  assert.deepEqual(LC.aiconnect.PORTS, [47815, 47816, 47817, 47818, 47819]);
  assert.doesNotMatch(csp, /localhost/, 'jen IP, localhost může překládat jinam');
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /script-src 'self';/);
});

test('npm run dist: složka obsahuje přesně soubory pro web a značku, opakovaný dist do ní projde', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'lyricon-dist-'));
  try {
    const walk = (/** @type {string} */ dir, d = dir) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(dir, path.join(d, e.name)) : [path.relative(dir, path.join(d, e.name)).split(path.sep).join('/')]));
    const { dir, files } = dist(path.join(out, 'web'));
    assert.deepEqual(walk(dir).sort(), [...files, MARK].sort());
    for (const f of files) assert.ok(fs.readFileSync(path.join(dir, f)).equals(fs.readFileSync(path.join(root, f))), f);
    fs.writeFileSync(path.join(dir, 'stary-soubor.js'), 'x'); // ze starší verze: dist s naší značkou ho smaže
    dist(dir);
    assert.deepEqual(walk(dir).sort(), [...files, MARK].sort());
    fs.rmSync(path.join(dir, MARK)); // bez značky, ale jen soubory pro web (např. starší dist) → projde
    dist(dir);
    assert.ok(fs.existsSync(path.join(dir, MARK)));
    fs.mkdirSync(path.join(out, 'prazdna'));
    dist(path.join(out, 'prazdna'));
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test('npm run dist odmítne kořen disku, repo a nad ním i cizí neprázdnou složku a nic nesmaže', () => {
  assert.throws(() => dist('/'), /kořen disku/);
  assert.throws(() => dist(path.parse(root).root), /kořen disku/);
  assert.throws(() => dist(root), /výstup nesmí být repo/);
  assert.throws(() => dist(path.dirname(root)), /výstup nesmí být repo/);
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'lyricon-dist-'));
  try {
    // jiný web vedle (překlep /var/www místo /var/www/lyricon)
    fs.mkdirSync(path.join(out, 'jiny-web'));
    fs.writeFileSync(path.join(out, 'jiny-web', 'index.html'), 'cizí');
    assert.throws(() => dist(out), /není prázdná.*jiny-web/);
    assert.equal(fs.readFileSync(path.join(out, 'jiny-web', 'index.html'), 'utf8'), 'cizí');
    // soubory pro web + cizí soubor ve stejné složce
    const w = path.join(out, 'w');
    fs.mkdirSync(path.join(w, 'src'), { recursive: true });
    fs.writeFileSync(path.join(w, 'index.html'), 'x');
    fs.writeFileSync(path.join(w, 'src', 'cizi.js'), 'x');
    assert.throws(() => dist(w), /cizí src\/cizi\.js/);
    assert.ok(fs.existsSync(path.join(w, 'src', 'cizi.js')));
    // značka jako složka se nepočítá
    fs.mkdirSync(path.join(w, MARK));
    assert.throws(() => dist(w), /není prázdná/);
    // soubor místo složky
    fs.writeFileSync(path.join(out, 'soubor'), 'x');
    assert.throws(() => dist(path.join(out, 'soubor')), /není složka/);
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test('npm run dist:cloudflare: výstup = soubory pro web + _headers + _routes.json (bez značky), hlavičky = CSP z index.html + nginx', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'lyricon-dist-'));
  try {
    const walk = (/** @type {string} */ dir, d = dir) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(dir, path.join(d, e.name)) : [path.relative(dir, path.join(d, e.name)).split(path.sep).join('/')]));
    const { dir, files } = dist(path.join(out, 'cf'), { cloudflare: true });
    assert.deepEqual(walk(dir).sort(), [...webFiles(), CF_HEADERS, CF_ROUTES].sort());
    assert.deepEqual(files.sort(), [...webFiles(), CF_HEADERS, CF_ROUTES].sort());
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, CF_ROUTES), 'utf8')).include, ['/auth/*']);
    dist(dir, { cloudflare: true }); // opakovaně do stejné složky (bez značky, jen soubory pro web + _headers)
    dist(dir); // a zpět na běžný dist
    assert.ok(fs.existsSync(path.join(dir, MARK)));

    // Formát Cloudflare Pages: řádek s cestou, pod ním odsazené „Jméno: hodnota“, # komentář.
    /** @type {Record<string, Record<string, string>>} */
    const rules = {};
    let cur = '';
    for (const line of read('cloudflare/_headers').split('\n')) {
      if (!line.trim() || line.startsWith('#')) continue;
      if (!/^\s/.test(line)) {
        cur = line.trim();
        rules[cur] = {};
        continue;
      }
      const m = /^\s+([A-Za-z-]+): (.+)$/.exec(line);
      assert.ok(m && cur, line);
      rules[cur][m[1].toLowerCase()] = m[2];
    }
    const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(read('index.html'))[1];
    const all = rules['/*'];
    assert.equal(all['content-security-policy'], csp + "; frame-ancestors 'none'");
    // Stejné hodnoty jako nginx v DEPLOY.md kap. 3.
    const nginx = Object.fromEntries([...read('DEPLOY.md').matchAll(/add_header ([A-Za-z-]+) "([^"]+)" always;/g)].map((m) => [m[1].toLowerCase(), m[2]]));
    assert.deepEqual(Object.keys(nginx).sort(), ['cache-control', 'content-security-policy', 'referrer-policy', 'strict-transport-security', 'x-content-type-options']);
    for (const [k, v] of Object.entries(nginx)) {
      if (k === 'content-security-policy') assert.ok(all[k].endsWith(v), 'frame-ancestors jako nginx');
      else assert.equal(all[k], v, k);
    }
    assert.equal(rules['/manifest.webmanifest']['content-type'], 'application/manifest+json');
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test('Loga služeb úložiště jen z repa: v aplikaci žádná adresa gstatic.com ani obrázku GitHubu, žádný <link> na ikony, jen ./icons/brand/*.png ze složky (UX ikon úložišť kap. 5 bod 7)', () => {
  const app = ['index.html', 'app.css', 'config.js', ...webFiles().filter((f) => /^src\/.*\.js$/.test(f))];
  for (const f of app) {
    const text = read(f);
    assert.doesNotMatch(text, /gstatic\.com|googleusercontent\.com\/.*\.(png|svg)|github\.com\/[^\s'"`]*\.(svg|png)|githubassets\.com/i, f);
    for (const m of text.matchAll(/['"(]\.\/icons\/brand\/([^'")]+)['")]/g)) {
      assert.match(m[1], /^[\w-]+\.(png|webp)$/, f + ': ' + m[1]);
      assert.ok(fs.existsSync(path.join(root, 'icons/brand', m[1])), f + ': chybí icons/brand/' + m[1]);
    }
  }
  assert.doesNotMatch(html, /<link[^>]+icons\/brand/);
  const dom = read('src/dom.js');
  for (const f of ['google-g.png', 'google-drive.png']) {
    assert.ok(dom.includes(`'./icons/brand/${f}'`), f);
    assert.ok(webFiles().includes('icons/brand/' + f) && precacheFiles().includes('icons/brand/' + f), 'web i cache: ' + f);
  }
  // Oficiální soubory: G oříznuté na 112 × 112, logo Disku beze změny 128 × 128 (icons/brand/README.md).
  const size = (f) => { const b = fs.readFileSync(path.join(root, 'icons/brand', f)); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
  assert.deepEqual(size('google-g.png'), [112, 112]);
  assert.deepEqual(size('google-drive.png'), [128, 128]);
});
