// Smoke 41 – knihovny kapel v UI (UX kapela-repo krok B, tech kap. 6): dva členové kapely na jednom repu
// proti falešnému GitHubu (test/fake-github.js) a skutečné přihlašovací službě (server/github-auth.mjs)
// v procesu testu, stejně jako smoke 23. Tomáš (vlastník repa kapely, Moje písně na GitHubu) a Jana
// (spolupracovnice, Moje písně jen v prohlížeči, telefon 390 px). Účty, repa i písně jsou vymyšlené.
//  1. Tomáš přidá knihovnu kapely (výběr repa a název), Jana se přihlásí kvůli kapele (bez instalace
//     aplikace) a přidá stejné repo; nová píseň v sekci kapely projde k Janě, Moje písně ne.
//  2. Souběžné přídavky (Tomáš offline) se sloučí, žádná kopie.
//  3. Stav po sekcích: Jana offline → „Offline · 1 změna čeká“ jen u kapely, Moje písně beze změny.
//  3b. Kopírovat do… (kopie v repu kapely, původní zůstane) a s LC.moveui.MOVE Přesunout do…: offline
//     řetězený přesun + Vrátit přesun nic nesmaže, online zápis do cíle před DELETE ve zdroji, Vrátit po
//     odeslání; Jana z čipu: rámeček přesunu do Mých písní bez úložiště.
//  4. Smazat v kapele (jen se zapnutým LC.bands.DELETE): Vrátit před odesláním nic nesmaže, smazání
//     pošle DELETE jen do repa kapely; jinak v ⋯ Smazat chybí.
//  5. Jana ztratí právo zápisu → „Jen ke čtení“ + karta; Odpojit (čeká 1 změna) → v repu nic nového,
//     přihlášení zůstane; repo jen pro čtení nejde znovu vybrat.
//  6. Petr bez přístupu → prázdný výběr s návodem, žádné přesměrování na instalaci aplikace.
//  7. Odhlášení Tomáše: věta o knihovnách kapel, po odhlášení „Nepřihlášeno“, nic se nesmaže.
//  8. Nic nejde ven. Snímky pro UX kontrolu (1280 a 390 px) do BAND_SHOTS nebo SMOKE_SHOTS.
'use strict';
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { FakeGitHub } = require('../test/fake-github.js');
const { webFiles } = require('./webfiles.js');

const root = path.join(__dirname, '..');
const TOMAS = 'tomas-pise';
const JANA = 'jana-zpiva';
const PETR = 'petr-cte';
const MINE = 'tomas-pise/moje-pisne';
const BAND = 'tomas-pise/kapela-pisne';
// Falešné hodnoty jen pro test (skutečné Client ID a slug jsou v config.js, secret jen v Cloudflare).
const CLIENT_ID = 'Iv1.testlyricon0000';
const SLUG = 'lyricon-test';
const APP_NAME = 'Lyricon Test (falešná)';
const SECRET = 'falesny-secret-jen-pro-smoke';
const NET_NOISE = /Failed to load resource: (the server responded with a status of (304|401|403|404|409|422|502)|net::ERR_INTERNET_DISCONNECTED)/;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };

/** @param {any} t pomocníci ze smoke.js */
module.exports = async function smokeBand(t) {
  const { browser, check, open, waitFor } = t;
  const shotsDir = process.env.BAND_SHOTS || process.env.SMOKE_SHOTS || '';
  /** @param {import('playwright-core').Page} pg @param {string} name */
  const snap = async (pg, name) => {
    if (!shotsDir) return;
    fs.mkdirSync(shotsDir, { recursive: true });
    // Vysouvací knihovna a dialogy mají přechod: snímek až po něm.
    await pg.waitForTimeout(500);
    await pg.screenshot({ path: path.join(shotsDir, 'kapela-' + name + '.png') });
  };
  const { handle } = await import('../server/github-auth.mjs');
  const fake = new FakeGitHub();
  fake.clientId = CLIENT_ID;
  fake.clientSecret = SECRET;
  const mineRepo = fake.addRepo(MINE);
  fake.addRepo(BAND, { private: true });
  fake.put(MINE, 'README.md', '# Moje písně');
  fake.put(BAND, 'README.md', '# Modrá louka');
  fake.addUser(TOMAS);
  fake.addUser(JANA);
  fake.addUser(PETR);
  const inst = fake.addInstallation(TOMAS, [MINE, BAND]);
  fake.addCollaborator(BAND, JANA, { push: true });

  const allowed = new Set(webFiles());
  const visited = [];
  const outside = [];
  let origin = '';
  const configJs = () => `(function (LC) { 'use strict'; LC.config = { github: { clientId: ${JSON.stringify(CLIENT_ID)}, appSlug: ${JSON.stringify(SLUG)}, appName: ${JSON.stringify(APP_NAME)}, origins: [${JSON.stringify(origin)}] } }; })(globalThis.LC || (globalThis.LC = {}));\n`;
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', async () => {
      try {
        const url = new URL(req.url || '/', origin);
        if (url.pathname.startsWith('/auth/')) {
          /** @type {Record<string, string>} */
          const headers = {};
          for (const k of ['origin', 'content-type']) if (req.headers[k]) headers[k] = String(req.headers[k]);
          const body = req.method === 'POST' ? Buffer.concat(chunks) : undefined;
          const r = await handle(new Request(url, { method: req.method, headers, body }), { GITHUB_CLIENT_SECRET: SECRET }, fake.oauthFetch);
          res.writeHead(r.status, Object.fromEntries(r.headers));
          res.end(Buffer.from(await r.arrayBuffer()));
          return;
        }
        if (url.pathname === '/config.js') {
          res.writeHead(200, { 'content-type': TYPES['.js'] }).end(configJs());
          return;
        }
        const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
        if (!allowed.has(rel)) {
          res.writeHead(404).end();
          return;
        }
        res.writeHead(200, { 'content-type': TYPES[path.extname(rel)] || 'application/octet-stream' });
        fs.createReadStream(path.join(root, rel)).pipe(res);
      } catch {
        res.writeHead(500).end();
      }
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(null)));
  origin = `http://127.0.0.1:${/** @type {any} */ (server.address()).port}`;
  const contexts = [];

  /** Prohlížeč jednoho člena: falešné API a stránky github.com, přihlášení za `login`. */
  async function context(login, opts = {}) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...opts });
    contexts.push(ctx);
    await ctx.route(() => true, async (route) => {
      const req = route.request();
      const u = req.url();
      if (u.startsWith('https://api.github.com/')) {
        const out = fake.handle({ method: req.method(), url: u, headers: req.headers(), body: req.postData() });
        return route.fulfill({ status: out.status, headers: out.headers, body: out.body });
      }
      if (u.startsWith('https://github.com/login/oauth/authorize?')) {
        visited.push(login + ':authorize');
        const p = Object.fromEntries(new URL(u).searchParams);
        const back = new URL(p.redirect_uri);
        back.searchParams.set('code', fake.authorize(login, p));
        back.searchParams.set('state', p.state);
        return route.fulfill({ status: 302, headers: { location: back.href } });
      }
      if (u.startsWith('https://github.com/')) {
        visited.push(login + ':' + u.replace(/\?.*$/, ''));
        return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>GitHub</title><p>GitHub (falešný)</p>' });
      }
      if (u.startsWith(origin + '/') || u.startsWith('data:')) return route.continue();
      outside.push(u);
      return route.abort();
    });
    return ctx;
  }
  const errorsOf = (errs) => errs.filter((e) => !NET_NOISE.test(e));
  const files = (full) => [...(fake.files(full) || new Map()).keys()].filter((p) => p.endsWith('.lyricon'));
  const deletes = () => fake.requests.filter((r) => r.method === 'DELETE');
  const toastText = (pg) => pg.evaluate(`document.querySelector('#toast').classList.contains('hidden') ? '' : document.querySelector('#toast').textContent`);
  const fast = (pg) => pg.evaluate('lyriconDebug.bandTiming({ idle: 300, max: 1500, pull: 1500 }); lyriconDebug.syncTiming({ idle: 300, max: 1500, pull: 1500 })');
  /** Text sekce knihovny podle klíče (m = Moje písně, jinak L). */
  const secState = (pg, key) => pg.evaluate(`(() => { const s = document.querySelector('.lsec[data-lib="${key}"] .lsec-state'); return s ? s.textContent.trim() : null; })()`);
  /** Otevře píseň z knihovny (na telefonu knihovnu nejdřív vysune). */
  const openSong = async (pg, id) => {
    if ((await pg.evaluate('lyriconDebug.song().id')) === id) return;
    if (!(await pg.evaluate(`document.body.classList.contains('lib-open')`))) await pg.click('#lib-toggle');
    await pg.click(`[data-song="${id}"] .song-open`);
    await waitFor(pg, `lyriconDebug.song().id === ${JSON.stringify(id)}`);
  };
  const openStorage = async (pg) => {
    await pg.keyboard.press('Escape');
    await pg.keyboard.press('Alt+KeyU');
    await pg.waitForSelector('dialog.storage-dialog[open] .bands-section', { timeout: 10000 });
  };

  try {
    // ---------- 1. Tomáš: Moje písně na GitHubu, přidá knihovnu kapely ----------
    const ctxA = await context(TOMAS);
    const { page: a, errors: errA } = await open(ctxA, origin + '/');
    const tok = fake.issue(TOMAS);
    const now = Date.now();
    await a.evaluate(`(() => {
      localStorage.setItem('lyricon:gh-auth', JSON.stringify({ k: 'app', at: ${JSON.stringify(tok.access_token)}, ae: ${now + 8 * 3600e3}, rt: ${JSON.stringify(tok.refresh_token)}, re: ${now + 180 * 86400e3}, u: ${JSON.stringify(TOMAS)} }));
      localStorage.setItem('lyricon:sync', JSON.stringify({ p: 'github', owner: 'tomas-pise', repo: 'moje-pisne', branch: '', dir: 'lyricon', rid: ${mineRepo.id}, etag: null, at: 0, via: 'app', txt: 0 }));
    })()`);
    await a.reload();
    await a.waitForSelector('html[data-ready="1"]');
    await fast(a);
    // Píseň v Moje písních (do repa kapely nesmí).
    await a.evaluate(`lyriconDebug.act({ type: 'setTitle', t: 'Jen moje' })`);
    await waitFor(a, `lyriconDebug.library().length === 1`);
    const mineId = await a.evaluate('lyriconDebug.song().id');
    check('kapela: bez knihovny kapely knihovna bez sekcí a bez čipu', await a.evaluate(`!document.querySelector('.lsec') && !document.querySelector('.lib-chip')`));
    await openStorage(a);
    check('kapela: dialog má sekci Knihovny kapel s větou a tlačítkem Přidat, bez nadpisu Moje písně',
      await a.evaluate(`(() => { const s = document.querySelector('.bands-section'); return /Knihovny kapel/.test(s.textContent) && /Psaní s kapelou/.test(s.textContent) && !!s.querySelector('.band-add') && !document.querySelector('.mine-head'); })()`));
    await snap(a, 'dialog-bez-kapely-1280');
    await a.click('.band-add');
    await a.waitForSelector('dialog.band-add-dialog[open] input[name="band-repo"]');
    const pick = await a.evaluate(`[...document.querySelectorAll('.band-add-dialog .gh-repo-opt')].map((l) => l.textContent.replace(/\\s+/g, ' ').trim())`);
    check('kapela: výběr repa – repo Moje písně nejde vybrat, repo kapely ano', pick.some((x) => /moje-pisne.*tady jsou Moje písně/.test(x)) && pick.some((x) => /kapela-pisne.*soukromé/.test(x)), JSON.stringify(pick));
    check('kapela: název knihovny = název repa, dokud ho uživatel nezmění', (await a.inputValue('#band-name')) === 'kapela-pisne');
    await a.fill('#band-name', 'Modrá louka');
    await snap(a, 'pridat-1280');
    await a.click('.band-do-add');
    await a.waitForSelector('.band-add-dialog .band-done', { timeout: 15000 });
    check('kapela: výsledek „Knihovna kapely je připojená“, 0 písní',
      await a.evaluate(`(() => { const d = document.querySelector('.band-add-dialog'); return d.querySelector('h2').textContent === 'Knihovna kapely je připojená' && /✓ Modrá louka/.test(d.textContent) && /Zatím v ní nejsou žádné písně/.test(d.textContent); })()`));
    await snap(a, 'pripojena-1280');
    await a.click('.band-done');
    const L = await a.evaluate('lyriconDebug.bands()[0].L');
    await waitFor(a, `document.activeElement && document.activeElement.dataset.lfocus === 'sec:${L}'`);
    check('kapela: Hotovo → fokus na hlavičce nové sekce', true);
    const heads = await a.evaluate(`[...document.querySelectorAll('.lsec .lsec-name')].map((e) => e.textContent)`);
    check('kapela: sekce Moje písně a Modrá louka', JSON.stringify(heads) === JSON.stringify(['Moje písně', 'Modrá louka']), JSON.stringify(heads));
    check('kapela: prázdná sekce kapely „Zatím tu nejsou žádné písně.“ + Nová píseň sem',
      await a.evaluate(`(() => { const s = document.querySelector('.lsec[data-lib="${L}"]'); return /Zatím tu nejsou žádné písně\\./.test(s.textContent) && !!s.querySelector('.lsec-empty-new'); })()`));
    check('kapela: hlavička sekce = tlačítko s aria-expanded a popiskem pro čtečku',
      await a.evaluate(`(() => { const b = document.querySelector('.lsec[data-lib="${L}"] .lsec-toggle'); return b.getAttribute('aria-expanded') === 'true' && /^Modrá louka, knihovna kapely, GitHub, 0 písní/.test(b.getAttribute('aria-label')); })()`));
    // Nová píseň + v sekci kapely: čip ukazuje knihovnu, uloží se do repa kapely.
    await a.click(`.lsec[data-lib="${L}"] .lsec-new`);
    await waitFor(a, `!!document.querySelector('.lib-chip') && document.querySelector('.lib-chip').textContent.includes('Modrá louka')`);
    check('kapela: čip knihovny první v řádku štítků = tlačítko s menu, čtečka „Knihovna Modrá louka. … do jiné knihovny“',
      await a.evaluate(`(() => { const c = document.querySelector('.tags-row').firstElementChild; return c.classList.contains('lib-chip') && c.textContent === 'Modrá louka' && c.tagName === 'BUTTON' && c.getAttribute('aria-haspopup') === 'menu' && /^Knihovna Modrá louka\\. (Přesunout nebo kopírovat|Kopírovat) do jiné knihovny$/.test(c.getAttribute('aria-label')); })()`));
    await a.evaluate(`lyriconDebug.act({ type: 'setTitle', t: 'Píseň o louce' })`);
    await a.evaluate(`(() => { const s = lyriconDebug.song(); lyriconDebug.act({ type: 'insertLine', part: s.p[0].i, index: 1, text: 'Za vodou louka' }); })()`);
    const songId = await a.evaluate('lyriconDebug.song().id');
    await waitFor(a, `lyriconDebug.libOf(${JSON.stringify(songId)}) === ${JSON.stringify(L)}`);
    const waitFile = async (full, id, timeout = 15000) => {
      const end = Date.now() + timeout;
      while (Date.now() < end && !files(full).some((p) => p.includes(id))) await a.waitForTimeout(100);
      return files(full).some((p) => p.includes(id));
    };
    check('kapela: nová píseň v sekci kapely se odešle do repa kapely', await waitFile(BAND, songId));
    check('kapela: Moje písně jdou jen do repa Moje písně', (await waitFile(MINE, mineId)) && !files(BAND).some((p) => p.includes(mineId)) && !files(MINE).some((p) => p.includes(songId)));
    await waitFor(a, `/^Uloženo/.test(document.querySelector('.lsec[data-lib="${L}"] .lsec-state').textContent)`, 15000);
    check('kapela: stav sekce kapely „Uloženo …“', /^Uloženo/.test(String(await secState(a, L))), String(await secState(a, L)));
    check('kapela: patička „Úložiště a záloha“ s nejhorším stavem', await a.evaluate(`(() => { const f = document.querySelector('.lib-storage'); return /Úložiště a záloha/.test(f.textContent) && /Vše uloženo|Uloženo v zařízení|Synchronizuji/.test(f.textContent); })()`),
      await a.evaluate(`document.querySelector('.lib-storage').textContent`));
    check('kapela: ukazatel v hlavičce nese název knihovny otevřené písně', await a.evaluate(`/\\(Modrá louka\\)/.test(document.getElementById('cloud').title)`), await a.evaluate(`document.getElementById('cloud').title`));
    await snap(a, 'knihovna-1280');
    // Šipka vlevo na hlavičce sbalí, vpravo rozbalí; stav sbalení pamatuje zařízení.
    await a.focus(`.lsec[data-lib="m"] .lsec-toggle`);
    await a.keyboard.press('ArrowLeft');
    await waitFor(a, `document.querySelector('.lsec[data-lib="m"] .lsec-toggle').getAttribute('aria-expanded') === 'false'`);
    check('kapela: Šipka vlevo sbalí sekci, zůstane fokus na hlavičce', await a.evaluate(`document.activeElement.dataset.lfocus === 'sec:m' && JSON.parse(localStorage.getItem('lyricon:lib-collapsed')).includes('m')`));
    await a.keyboard.press('ArrowRight');
    await waitFor(a, `document.querySelector('.lsec[data-lib="m"] .lsec-toggle').getAttribute('aria-expanded') === 'true'`);

    // ---------- 1b. Jana (telefon): přihlášení kvůli kapele, bez instalace aplikace ----------
    const ctxB = await context(JANA, PHONE);
    const { page: b, errors: errB } = await open(ctxB, origin + '/');
    await fast(b);
    await openStorage(b);
    await snap(b, 'dialog-bez-kapely-390');
    await b.click('.band-add');
    await b.waitForSelector('dialog.band-add-dialog[open] .band-gh-login');
    check('kapela: nepřihlášená Jana – nejdřív Přihlásit přes GitHub', await b.evaluate(`/Nejdřív se přihlas ke GitHubu/.test(document.querySelector('.band-add-dialog').textContent)`));
    await Promise.all([b.waitForURL((u) => u.href.startsWith(origin), { timeout: 15000 }), b.click('.band-gh-login')]);
    await b.waitForSelector('html[data-ready="1"]');
    await fast(b);
    await b.waitForSelector('dialog.band-add-dialog[open] input[name="band-repo"]', { timeout: 15000 });
    check('kapela: po přihlášení rovnou výběr repa kapely, bez instalace aplikace', !visited.some((v) => v.startsWith(JANA) && /installations/.test(v)), JSON.stringify(visited));
    check('kapela: přihlášení kvůli kapele nezaložilo Moje písně na GitHubu', await b.evaluate(`localStorage.getItem('lyricon:sync') === null && !!localStorage.getItem('lyricon:gh-auth')`));
    const pickB = await b.evaluate(`[...document.querySelectorAll('.band-add-dialog .gh-repo-opt')].map((l) => l.textContent.replace(/\\s+/g, ' ').trim())`);
    check('kapela: Jana vidí jen repo kapely (Tomášovo Moje písně ne)', pickB.length === 1 && /tomas-pise\/kapela-pisne/.test(pickB[0]), JSON.stringify(pickB));
    const fits = (sel) => b.evaluate(`(() => { const d = document.querySelector('dialog.band-add-dialog'); return [...d.querySelectorAll(${JSON.stringify(sel)})].map((x) => { const r = x.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }).concat(d.scrollWidth <= d.clientWidth); })()`);
    const fitPick = await fits('.dialog-buttons button');
    check('kapela: telefon – Přidat knihovnu i Zrušit celé na obrazovce, dialog nejde posouvat do strany', fitPick.length === 3 && fitPick.every(Boolean), JSON.stringify(fitPick));
    await snap(b, 'pridat-390');
    await b.click('.band-do-add');
    await b.waitForSelector('.band-add-dialog .band-done', { timeout: 15000 });
    check('kapela: Jana – výsledek „✓ kapela-pisne · 1 píseň“', await b.evaluate(`/✓ kapela-pisne · 1 píseň/.test(document.querySelector('.band-add-dialog').textContent)`),
      await b.evaluate(`document.querySelector('.band-add-dialog').textContent`));
    await b.click('.band-done');
    const LB = await b.evaluate('lyriconDebug.bands()[0].L');
    await waitFor(b, `lyriconDebug.library().includes(${JSON.stringify(songId)})`);
    check('kapela: Tomášova píseň je u Jany v sekci kapely', await b.evaluate(`!!document.querySelector('.lsec[data-lib="${LB}"] [data-song="${songId}"]')`));
    check('kapela: Moje písně u Jany „Jen v tomto prohlížeči“', (await secState(b, 'm')) === 'Jen v tomto prohlížeči', String(await secState(b, 'm')));
    await snap(b, 'knihovna-390');

    // ---------- 2. souběžné přídavky se sloučí ----------
    await a.evaluate(`lyriconDebug.flush()`);
    await ctxA.setOffline(true);
    await a.evaluate(`(() => { const s = lyriconDebug.song(); lyriconDebug.act({ type: 'insertLine', part: s.p[0].i, index: 2, text: 'Tomáš: druhý řádek' }); })()`);
    await openSong(b, songId);
    await waitFor(b, `lyriconDebug.song().id === ${JSON.stringify(songId)}`);
    await b.evaluate(`(() => { const s = lyriconDebug.song(); lyriconDebug.act({ type: 'insertLine', part: s.p[0].i, index: 0, text: 'Jana: první řádek' }); })()`);
    const endB = Date.now() + 15000;
    while (Date.now() < endB && !/Jana: první řádek/.test(String(fake.text(BAND, files(BAND).find((p) => p.includes(songId)) || '')))) await b.waitForTimeout(100);
    check('kapela: Janina úprava je v repu', /Jana: první řádek/.test(String(fake.text(BAND, files(BAND).find((p) => p.includes(songId)) || ''))));
    await ctxA.setOffline(false);
    await a.evaluate(`dispatchEvent(new Event('online'))`);
    // Tomáš právě psal: sloučená verze je v úložišti, editor nabídne Načíst změny (jako u jiného zařízení).
    const merged = `(() => { const s = lyriconDebug.song(); const t = LC.model.lineOrder(s).map((l) => s.a[s.r[l].m].x); return t.includes('Jana: první řádek') && t.includes('Tomáš: druhý řádek'); })()`;
    await waitFor(a, `${merged} || /Načíst změny/.test(document.getElementById('notice').textContent)`, 20000);
    if (!(await a.evaluate(merged))) await a.click('#notice button:has-text("Načíst změny")');
    await waitFor(a, `(() => { const s = lyriconDebug.song(); const t = LC.model.lineOrder(s).map((l) => s.a[s.r[l].m].x); return t.includes('Jana: první řádek') && t.includes('Tomáš: druhý řádek'); })()`, 20000);
    check('kapela: souběžné přídavky obou členů sloučené u Tomáše, žádná kopie', (await a.evaluate('lyriconDebug.library().length')) === 2);

    // ---------- 3. stav po sekcích: Jana offline ----------
    await ctxB.setOffline(true);
    await b.evaluate(`dispatchEvent(new Event('offline'))`);
    await b.evaluate(`(() => { const s = lyriconDebug.song(); lyriconDebug.act({ type: 'insertLine', part: s.p[0].i, index: 0, text: 'Jana offline' }); })()`);
    await b.evaluate('lyriconDebug.flush()');
    await b.keyboard.press('Escape');
    await b.click('#lib-toggle');
    await waitFor(b, `/^Offline · 1 změna čeká$/.test(document.querySelector('.lsec[data-lib="${LB}"] .lsec-state').textContent.trim())`, 15000);
    check('kapela: offline – „Offline · 1 změna čeká“ jen u sekce kapely, Moje písně beze změny', (await secState(b, 'm')) === 'Jen v tomto prohlížeči');
    await snap(b, 'offline-390');
    await ctxB.setOffline(false);
    await b.evaluate(`dispatchEvent(new Event('online'))`);
    await waitFor(b, `/^Uloženo/.test(document.querySelector('.lsec[data-lib="${LB}"] .lsec-state').textContent.trim())`, 15000);

    // ---------- 3b. Kopírovat do… / Přesunout do… (krok C, jen GitHub) ----------
    const MOVE = await a.evaluate('LC.moveui.MOVE');
    const menuOf = async (pg, id) => {
      if (!(await pg.evaluate(`document.body.classList.contains('lib-open')`))) await pg.click('#lib-toggle');
      await pg.click(`[data-song="${id}"] .song-menu`);
      return pg.evaluate(`[...document.querySelectorAll('.menu button')].map((x) => x.textContent.trim())`);
    };
    const dlgText = (pg) => pg.evaluate(`document.querySelector('dialog.move-dialog[open]').textContent.replace(/\\s+/g, ' ')`);
    const gone = async (full, id, timeout = 15000) => {
      const end = Date.now() + timeout;
      while (Date.now() < end && files(full).some((p) => p.includes(id))) await a.waitForTimeout(100);
      return !files(full).some((p) => p.includes(id));
    };
    await a.keyboard.press('Escape');
    const mineItems = await menuOf(a, mineId);
    check('kapela C: ⋯ písně v Moje písních: ' + (MOVE ? 'Přesunout do… i Kopírovat do…' : 'jen Kopírovat do… (přesun vypnutý)'),
      mineItems.includes('Kopírovat do…') && mineItems.includes('Přesunout do…') === MOVE, JSON.stringify(mineItems));
    // Kopie: nové id v repu kapely, původní zůstane v Moje písních, Jana ji uvidí.
    await a.click('.menu button:has-text("Kopírovat do…")');
    await a.waitForSelector('dialog.move-dialog[open] .move-do');
    const copyDlg = await dlgText(a);
    check('kapela C: dialog Kopírovat – nadpis, Teď v knihovně, viditelnost repa, věta o kopii, fokus na vybrané knihovně',
      /Kopírovat „Jen moje“/.test(copyDlg) && /Teď v knihovně Moje písně \(GitHub\)/.test(copyDlg) && /Uvidí ji všichni, kdo mají přístup k repu tomas-pise\/kapela-pisne\./.test(copyDlg)
      && /Vznikne kopie v knihovně Modrá louka\. Původní píseň zůstane v Moje písně\./.test(copyDlg)
      && (await a.evaluate(`document.activeElement.name === 'move-to' && document.activeElement.checked`)), copyDlg);
    await snap(a, 'kopirovat-1280');
    await a.click('dialog.move-dialog[open] .move-do');
    await waitFor(a, `/^Kopie je v knihovně Modrá louka\\./.test(document.querySelector('#toast').textContent)`);
    const copyId = await a.evaluate('lyriconDebug.song().id');
    check('kapela C: kopie otevřená, lišta s Vrátit a Otevřít původní', copyId !== mineId && (await a.evaluate(`[...document.querySelectorAll('#toast button')].map((x) => x.textContent).join('|')`)) === 'Vrátit|Otevřít původní');
    check('kapela C: kopie v repu kapely, původní v Moje písních zůstala', (await waitFile(BAND, copyId)) && files(MINE).some((p) => p.includes(mineId)) && !files(MINE).some((p) => p.includes(copyId)));
    await b.evaluate(`dispatchEvent(new Event('online'))`);
    await waitFor(b, `lyriconDebug.library().includes(${JSON.stringify(copyId)})`, 15000);
    check('kapela C: Jana kopii vidí v sekci kapely', await b.evaluate(`!!document.querySelector('.lsec[data-lib="${LB}"] [data-song="${copyId}"]')`));

    if (MOVE) {
      // Přesun offline: čeká na zápis cíle → ⋯ Přesunout do… ukáže rámeček řetězeného přesunu; Vrátit přesun nic nesmaže.
      const commits0 = fake.commits.length;
      await a.evaluate('lyriconDebug.flush()');
      await ctxA.setOffline(true);
      await a.evaluate(`dispatchEvent(new Event('offline'))`);
      await a.keyboard.press('Escape');
      // Otevřená píseň: po přesunu se otevře pod novým id.
      await openSong(a, mineId);
      await menuOf(a, mineId);
      await a.click('.menu button:has-text("Přesunout do…")');
      await a.waitForSelector('dialog.move-dialog[open] .move-do');
      const moveDlg = await dlgText(a);
      check('kapela C: dialog Přesunout – věta o zdroji „Z Moje písně zmizí. V historii repa … zůstane.“',
        /Přesunout „Jen moje“/.test(moveDlg) && /Z Moje písně zmizí\. V historii repa tomas-pise\/moje-pisne na GitHubu zůstane\./.test(moveDlg), moveDlg);
      await snap(a, 'presunout-1280');
      await a.click('dialog.move-dialog[open] .move-do');
      await waitFor(a, `/^„Jen moje“ je teď v knihovně Modrá louka\\./.test(document.querySelector('#toast').textContent)`);
      const movedId = await a.evaluate('lyriconDebug.song().id');
      check('kapela C: přesun otevřel píseň pod novým id v kapele, staré id z knihovny pryč',
        movedId !== mineId && (await a.evaluate(`lyriconDebug.libOf(${JSON.stringify(movedId)}) === ${JSON.stringify(L)} && !lyriconDebug.library().includes(${JSON.stringify(mineId)})`)));
      await a.keyboard.press('Escape');
      await menuOf(a, movedId);
      await a.click('.menu button:has-text("Přesunout do…")');
      await a.waitForSelector('dialog.move-dialog[open] .move-pending');
      const pend = await dlgText(a);
      check('kapela C: řetězený přesun – „Píseň se teprve přesouvá…“, offline věta, Vrátit přesun a Kopírovat do…',
        /Píseň se teprve přesouvá do knihovny Modrá louka\. Jinam ji přesuneš, až se dokončí synchronizace\./.test(pend) && /Jsi offline\. Přesun se dokončí po připojení k internetu\./.test(pend)
        && (await a.evaluate(`!!document.querySelector('.move-undo') && !!document.querySelector('.move-to-copy') && document.querySelector('.move-sync').disabled`)), pend);
      await snap(a, 'presouva-se-1280');
      // Synchronizovat teď (síť pořád vypnutá, prohlížeč si myslí, že je online): fokus zůstane na tlačítku,
      // „Synchronizuji…“ jde do živé oblasti, která v dialogu už byla.
      // Falešný GitHub mezitím odpovídá 502: synchronizace se nepovede a přesun dál čeká (zbytek kroku beze změny).
      const realHandle = fake.handle.bind(fake);
      fake.handle = () => ({ status: 502, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: JSON.stringify({ message: 'Bad Gateway' }) });
      await a.evaluate(`Object.defineProperty(navigator, 'onLine', { get: () => true, configurable: true })`);
      await a.click('dialog.move-dialog[open] .move-to-copy');
      await a.keyboard.press('Escape');
      await menuOf(a, movedId);
      await a.click('.menu button:has-text("Přesunout do…")');
      await a.waitForSelector('dialog.move-dialog[open] .move-pending');
      await waitFor(a, `document.activeElement && document.activeElement.classList.contains('move-sync')`);
      const during = await a.evaluate(`(() => { const st0 = document.querySelector('.move-status'); const b = document.querySelector('.move-sync'); b.click();
        const st = document.querySelector('.move-status');
        return { same: document.activeElement === b && b.isConnected, aria: b.getAttribute('aria-disabled'), dis: b.disabled, text: st.textContent, role: st.getAttribute('role'), kept: st === st0 }; })()`);
      check('kapela C: Synchronizovat teď – fokus zůstane na tlačítku (aria-disabled), „Synchronizuji…“ v existující živé oblasti',
        during.same && during.aria === 'true' && !during.dis && during.text === 'Synchronizuji…' && during.role === 'status' && during.kept, JSON.stringify(during));
      await waitFor(a, `(() => { const b = document.querySelector('dialog.move-dialog[open] .move-sync'); return !!b && !b.hasAttribute('aria-disabled') && document.activeElement === b; })()`, 15000);
      check('kapela C: po synchronizaci (přesun dál čeká) fokus zase na Synchronizovat teď', true);
      await a.evaluate(`delete navigator.onLine`);
      fake.handle = realHandle;
      await a.click('dialog.move-dialog[open] .move-undo');
      await waitFor(a, `lyriconDebug.library().includes(${JSON.stringify(mineId)}) && !lyriconDebug.library().includes(${JSON.stringify(movedId)})`);
      // Lišta přijde až po překreslení knihovny.
      await waitFor(a, `/^Přesun je vrácený\\. „Jen moje“ je zase v knihovně Moje písně\\./.test(document.querySelector('#toast').textContent)`).catch(() => {});
      check('kapela C: Vrátit přesun – píseň zpátky v Moje písních pod starým id', /^Přesun je vrácený\. „Jen moje“ je zase v knihovně Moje písně\./.test(await toastText(a)), await toastText(a));
      await ctxA.setOffline(false);
      await a.evaluate(`dispatchEvent(new Event('online'))`);
      await a.waitForTimeout(3000);
      check('kapela C: vrácený přesun nic neodeslal ani nesmazal', files(MINE).some((p) => p.includes(mineId)) && !files(BAND).some((p) => p.includes(movedId))
        && !fake.commits.slice(commits0).some((x) => x.op === 'remove'), JSON.stringify(fake.commits.slice(commits0)));

      // Přesun online: zápis do repa kapely, pak DELETE v Moje písních; Vrátit po odeslání vrátí píseň zpět.
      await a.keyboard.press('Escape');
      await openSong(a, mineId);
      await menuOf(a, mineId);
      await a.click('.menu button:has-text("Přesunout do…")');
      await a.waitForSelector('dialog.move-dialog[open] .move-do');
      const commits1 = fake.commits.length;
      await a.click('dialog.move-dialog[open] .move-do');
      await waitFor(a, `/^„Jen moje“ je teď v knihovně Modrá louka\\./.test(document.querySelector('#toast').textContent)`);
      const moved2 = await a.evaluate('lyriconDebug.song().id');
      const sentOk = (await waitFile(BAND, moved2, 7000)) && (await gone(MINE, mineId, 7000));
      const cs = fake.commits.slice(commits1);
      const wIdx = cs.findIndex((x) => x.repo === BAND && x.op === 'write' && x.path.includes(moved2));
      const rIdx = cs.findIndex((x) => x.repo === MINE && x.op === 'remove' && x.path.includes(mineId));
      check('kapela C: přesun – nejdřív zápis do repa kapely, potom smazání v Moje písních (commit „lyricon: smazáno – Jen moje“)',
        sentOk && wIdx >= 0 && rIdx > wIdx && cs[rIdx].message === 'lyricon: smazáno – Jen moje', JSON.stringify(cs.map((x) => [x.repo, x.op, x.message])));
      await b.evaluate(`dispatchEvent(new Event('online'))`);
      await waitFor(b, `lyriconDebug.library().includes(${JSON.stringify(moved2)})`, 15000);
      check('kapela C: Jana přesunutou píseň vidí', true);
      check('kapela C: lišta přesunu ještě s Vrátit', /Vrátit/.test(await toastText(a)), await toastText(a));
      await a.click('#toast button:has-text("Vrátit")');
      await waitFor(a, `lyriconDebug.library().includes(${JSON.stringify(mineId)}) && !lyriconDebug.library().includes(${JSON.stringify(moved2)})`);
      check('kapela C: Vrátit po odeslání – píseň zpátky v repu Moje písně, z repa kapely pryč', (await waitFile(MINE, mineId)) && (await gone(BAND, moved2)));
      await b.evaluate(`dispatchEvent(new Event('online'))`);
      await waitFor(b, `!lyriconDebug.library().includes(${JSON.stringify(moved2)})`, 15000);
      check('kapela C: Janě vrácená píseň z kapely zmizí', true);

      // Přesun neotevřené písně z ⋯ v knihovně: fokus na ⋯ přesunuté písně v cílové sekci, ne na souseda.
      await a.keyboard.press('Escape');
      await openSong(a, copyId);
      const libBefore = await a.evaluate('lyriconDebug.library()');
      await menuOf(a, mineId);
      await a.click('.menu button:has-text("Přesunout do…")');
      await a.waitForSelector('dialog.move-dialog[open] .move-do');
      await a.click('dialog.move-dialog[open] .move-do');
      await waitFor(a, `!lyriconDebug.library().includes(${JSON.stringify(mineId)})`);
      const moved3 = (await a.evaluate('lyriconDebug.library()')).find((x) => !libBefore.includes(x));
      await waitFor(a, `(() => { const e = document.activeElement; return !!e && e.dataset.lfocus === ${JSON.stringify('menu:' + moved3)} && !!e.closest('.lsec[data-lib="${L}"]'); })()`).catch(() => {});
      const f4 = await a.evaluate(`(() => { const e = document.activeElement; return { lfocus: e && e.dataset.lfocus, sec: e && e.closest('.lsec') && e.closest('.lsec').dataset.lib, open: lyriconDebug.song().id }; })()`);
      check('kapela C: přesun neotevřené písně z ⋯ – fokus na ⋯ přesunuté písně v sekci kapely, otevřená píseň beze změny',
        !!moved3 && f4.lfocus === 'menu:' + moved3 && f4.sec === L && f4.open === copyId, JSON.stringify({ moved3, ...f4 }));
      await a.click('#toast button:has-text("Vrátit")');
      await waitFor(a, `lyriconDebug.library().includes(${JSON.stringify(mineId)}) && !lyriconDebug.library().includes(${JSON.stringify(moved3)})`);
    }

    // Jana (390 px, Moje písně jen v prohlížeči): z čipu písně kapely.
    await b.keyboard.press('Escape');
    await openSong(b, songId);
    if (await b.evaluate(`document.body.classList.contains('lib-open')`)) await b.click('#lib-toggle');
    await b.click('#editor .lib-chip');
    const chipItems = await b.evaluate(`[...document.querySelectorAll('.menu button')].map((x) => x.textContent.trim())`);
    check('kapela C: čip na telefonu otevře menu ' + (MOVE ? 'Přesunout do… / Kopírovat do…' : 'Kopírovat do…'),
      JSON.stringify(chipItems) === JSON.stringify(MOVE ? ['Přesunout do…', 'Kopírovat do…'] : ['Kopírovat do…']), JSON.stringify(chipItems));
    await b.click(`.menu button:has-text("${MOVE ? 'Přesunout do…' : 'Kopírovat do…'}")`);
    await b.waitForSelector('dialog.move-dialog[open] .move-do');
    if (MOVE) {
      const w = await dlgText(b);
      check('kapela C: přesun z kapely do Mých písní bez úložiště – žlutý rámeček a odkaz Kopírovat',
        /Z knihovny kapela-pisne zmizí všem členům kapely hned při příští synchronizaci\. Píseň pak bude jen v tomto prohlížeči/.test(w) && (await b.evaluate(`!!document.querySelector('.move-warn') && !!document.querySelector('.move-switch')`)), w);
      await snap(b, 'presunout-varovani-390');
      const hint = await b.evaluate(`(() => { const p = document.querySelector('.move-copy-hint'); const l = p.querySelector('.move-switch'); const cs = getComputedStyle(l); return { text: p.textContent, pl: cs.paddingLeft, pr: cs.paddingRight }; })()`);
      check('kapela C: „Chceš, aby píseň zůstala i v kapele? Použij Kopírovat.“, odkaz bez vnitřních okrajů (žádná mezera před tečkou)',
        hint.text === 'Chceš, aby píseň zůstala i v kapele? Použij Kopírovat.' && hint.pl === '0px' && hint.pr === '0px', JSON.stringify(hint));
      await b.click('dialog.move-dialog[open] .move-switch');
      check('kapela C: Kopírovat místo přesunu – nadpis Kopírovat, rámeček zmizí', /^Kopírovat „/.test(await b.evaluate(`document.querySelector('dialog.move-dialog[open] h2').textContent`)) && !(await b.evaluate(`!!document.querySelector('.move-warn')`)));
    }
    await snap(b, 'kopirovat-390');
    await b.click('dialog.move-dialog[open] .move-cancel');
    await waitFor(b, `!document.querySelector('dialog.move-dialog[open]') && document.activeElement && document.activeElement.classList.contains('lib-chip')`);
    check('kapela C: Zrušit vrátí fokus na čip', true);

    // Lišta kopie Vrátit + Otevřít původní na telefonu (390 a 320); Vrátit kopii zruší.
    await b.click('#editor .lib-chip');
    await b.click('.menu button:has-text("Kopírovat do…")');
    await b.waitForSelector('dialog.move-dialog[open] .move-do');
    await b.click('dialog.move-dialog[open] .move-do');
    await waitFor(b, `/^Kopie je v knihovně Moje písně\./.test(document.querySelector('#toast').textContent)`);
    const bCopy = await b.evaluate('lyriconDebug.song().id');
    // Kopie je otevřená s fokusem v řádku (psaní): po blur se vrátí spodní lišta a lišta se posune, snímky a ťuk až potom.
    await b.evaluate(`document.activeElement && document.activeElement.blur()`);
    await b.waitForTimeout(600);
    const toastFits = () => b.evaluate(`(() => { const t = document.querySelector('#toast'); return [t, ...t.querySelectorAll('button')].every((x) => { const r = x.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; }) && document.documentElement.scrollWidth <= innerWidth; })()`);
    check('kapela C: telefon 390 – lišta kopie s Vrátit i Otevřít původní celá na obrazovce', await toastFits());
    await snap(b, 'kopie-lista-390');
    await b.setViewportSize({ width: 320, height: 640 });
    check('kapela C: telefon 320 – lišta kopie s Vrátit i Otevřít původní celá na obrazovce', await toastFits());
    await snap(b, 'kopie-lista-320');
    await b.setViewportSize({ width: 390, height: 844 });
    await b.click('#toast button:has-text("Vrátit")');
    await waitFor(b, `!lyriconDebug.library().includes(${JSON.stringify(bCopy)}) && lyriconDebug.song().id === ${JSON.stringify(songId)}`).catch(() => {});
    check('kapela C: Vrátit kopii na telefonu – kopie pryč, zase otevřená původní píseň',
      await b.evaluate(`!lyriconDebug.library().includes(${JSON.stringify(bCopy)}) && lyriconDebug.song().id === ${JSON.stringify(songId)}`),
      JSON.stringify({ toast: await toastText(b), open: await b.evaluate('lyriconDebug.song().id'), songId, bCopy, lib: await b.evaluate('lyriconDebug.library()') }));

    // Nová neuložená píseň v kapele (UX C 2.7a): Přesunout jen změní knihovnu prvního uložení.
    await b.evaluate(`document.querySelector('.lsec[data-lib="${LB}"] .lsec-new').click()`);
    await waitFor(b, `lyriconDebug.song().id !== ${JSON.stringify(songId)} && lyriconDebug.libOf(lyriconDebug.song().id) === ${JSON.stringify(LB)}`);
    const freshId = await b.evaluate('lyriconDebug.song().id');
    if (await b.evaluate(`document.body.classList.contains('lib-open')`)) await b.click('#lib-toggle');
    await b.click('#editor .lib-chip');
    await b.click(`.menu button:has-text("${MOVE ? 'Přesunout do…' : 'Kopírovat do…'}")`);
    await b.waitForSelector('dialog.move-dialog[open] .move-do');
    const fresh = await b.evaluate(`(() => { const d = document.querySelector('dialog.move-dialog[open]'); return { src: (d.querySelector('.move-src') || {}).textContent || '', warn: !!d.querySelector('.move-warn, .move-copy-hint'), text: d.textContent.replace(/\\s+/g, ' ') }; })()`);
    check('kapela C: neuložená píseň – jediná věta „Píseň ještě není uložená. Uloží se do knihovny Moje písně.“, bez rámečku a věty o kopii',
      fresh.src === 'Píseň ještě není uložená. Uloží se do knihovny Moje písně.' && !fresh.warn && !/zmizí|Vznikne kopie/.test(fresh.text), JSON.stringify(fresh));
    await snap(b, 'neulozena-390');
    await b.click('dialog.move-dialog[open] .move-do');
    await waitFor(b, `document.querySelector('#toast').textContent.startsWith('Píseň se uloží do knihovny Moje písně.')`);
    check('kapela C: neuložená píseň – lišta „Píseň se uloží do knihovny Moje písně.“ bez Vrátit, píseň pořád stejná a v Moje písních',
      (await b.evaluate(`document.querySelectorAll('#toast button:not(.toast-close)').length === 0 && lyriconDebug.song().id === ${JSON.stringify(freshId)} && !lyriconDebug.libOf(${JSON.stringify(freshId)})`)),
      await toastText(b));
    await openSong(b, songId);

    // ---------- 4. Smazat v kapele (jen se zapnutým LC.bands.DELETE) ----------
    const DELETE = await a.evaluate('LC.bands.DELETE');
    await a.click(`[data-song="${songId}"] .song-menu`);
    const items = await a.evaluate(`[...document.querySelectorAll('.menu button')].map((x) => x.textContent.trim())`);
    if (!DELETE) {
      check('kapela: smazání v kapelách vypnuté – v ⋯ písně kapely Smazat chybí', !items.includes('Smazat') && items.includes('Duplikovat'), JSON.stringify(items));
      await a.keyboard.press('Escape');
    } else {
      check('kapela: ⋯ písně kapely: Přejmenovat · Duplikovat · Smazat', items.includes('Smazat'), JSON.stringify(items));
      const before = deletes().length;
      await a.click('.menu button:has-text("Smazat")');
      // Lišta přijde až po smazání a překreslení knihovny: počkat na ni, ne číst tu předchozí.
      await waitFor(a, `(() => { const t = document.querySelector('#toast'); return !!t && !t.classList.contains('hidden') && /smazána z knihovny/.test(t.textContent); })()`);
      const tt = await toastText(a);
      check('kapela: lišta „… smazána z knihovny Modrá louka – zmizí všem členům kapely.“ s Vrátit', /^Píseň „Píseň o louce“ smazána z knihovny Modrá louka – zmizí všem členům kapely\./.test(tt), tt);
      await a.click('#toast button:has-text("Vrátit")');
      await waitFor(a, `lyriconDebug.library().includes(${JSON.stringify(songId)})`);
      await a.waitForTimeout(1500);
      check('kapela: Vrátit před odesláním – nic se nesmazalo', deletes().length === before && files(BAND).some((p) => p.includes(songId)));
      await a.click(`[data-song="${songId}"] .song-menu`);
      await a.click('.menu button:has-text("Smazat")');
      const endD = Date.now() + 15000;
      while (Date.now() < endD && files(BAND).some((p) => p.includes(songId))) await a.waitForTimeout(100);
      const sent = deletes().slice(before);
      check('kapela: smazání pošle DELETE jen do repa kapely', sent.length === 1 && sent[0].path.startsWith('/repos/' + BAND + '/'), JSON.stringify(sent.map((x) => x.path)));
      check('kapela: commit „lyricon: smazáno – Píseň o louce“', fake.commits.some((c) => c.repo === BAND && c.op === 'remove' && c.message === 'lyricon: smazáno – Píseň o louce'));
      await b.evaluate(`dispatchEvent(new Event('online'))`);
      await waitFor(b, `!lyriconDebug.library().includes(${JSON.stringify(songId)})`, 15000);
      check('kapela: Janě píseň zmizí při stažení', true);
      // Vrátit po odeslání: píseň se zapíše znovu.
      await a.click('#toast button:has-text("Vrátit")').catch(() => {});
      const endR = Date.now() + 15000;
      while (Date.now() < endR && !files(BAND).some((p) => p.includes(songId))) await a.waitForTimeout(100);
      check('kapela: Vrátit po odeslání – píseň je zpátky v repu kapely', files(BAND).some((p) => p.includes(songId)));
    }

    // ---------- 5. Jana bez práva zápisu, Odpojit ----------
    fake.addCollaborator(BAND, JANA, { push: false });
    await waitFor(b, `lyriconDebug.library().includes(${JSON.stringify(songId)})`, 15000);
    await openSong(b, songId);
    await b.evaluate(`(() => { const s = lyriconDebug.song(); lyriconDebug.act({ type: 'insertLine', part: s.p[0].i, index: 0, text: 'Jana bez zápisu' }); })()`);
    await waitFor(b, `lyriconDebug.bands()[0].writable === false`, 15000);
    await b.keyboard.press('Escape');
    if (!(await b.evaluate(`document.body.classList.contains('lib-open')`))) await b.click('#lib-toggle');
    await waitFor(b, `document.querySelector('.lsec[data-lib="${LB}"] .lsec-state').textContent.trim() === 'Jen ke čtení'`);
    check('kapela: ztráta práva zápisu – stav sekce „Jen ke čtení“', true);
    await openStorage(b);
    const card = await b.evaluate(`document.querySelector('.band-card').textContent`);
    check('kapela: karta „Do repa … teď nemůžeš zapisovat.“ + Zkusit znovu + Odpojit', /Do repa tomas-pise\/kapela-pisne teď nemůžeš zapisovat\. Vlastník ti nechal jen čtení\./.test(card) && /Zkusit znovu/.test(card) && /Odpojit/.test(card), card);
    check('kapela: dialog s kapelou má nadpis Moje písně', await b.evaluate(`!!document.querySelector('.storage-dialog .mine-head')`));
    await snap(b, 'jen-ke-cteni-390');
    const commitsBefore = fake.commits.length;
    const delBefore = deletes().length;
    await b.click('.band-card .band-disconnect');
    await b.waitForSelector('dialog.band-disconnect-dialog[open]');
    await waitFor(b, `/1 změna ještě není v GitHubu/.test(document.querySelector('.band-disconnect-dialog').textContent)`);
    check('kapela: Odpojit – věta o kopii v prohlížeči, 1 neodeslaná změna, červené Odpojit a zahodit změny, fokus na Zrušit',
      await b.evaluate(`(() => { const d = document.querySelector('.band-disconnect-dialog'); const x = d.querySelector('.band-do-disconnect'); return /Smaže se jen kopie v tomto prohlížeči\\. Písně v repu tomas-pise\\/kapela-pisne zůstanou/.test(d.textContent) && x.textContent === 'Odpojit a zahodit změny' && x.classList.contains('danger') && document.activeElement.classList.contains('band-disc-cancel'); })()`));
    await snap(b, 'odpojit-390');
    await b.click('.band-do-disconnect');
    await waitFor(b, `!document.querySelector('.lsec') || !lyriconDebug.bands().length`);
    check('kapela: po odpojení v repu nic nového a žádné DELETE', fake.commits.length === commitsBefore && deletes().length === delBefore);
    check('kapela: po odpojení u Jany písně kapely, příslušnost i záznamy pryč, přihlášení zůstalo',
      await b.evaluate(`(() => { const ks = Object.keys(localStorage); return !ks.some((k) => k.startsWith('lyricon:in:') || k.startsWith('lyricon:sync@')) && !lyriconDebug.library().includes(${JSON.stringify(songId)}) && !!localStorage.getItem('lyricon:gh-auth'); })()`));
    check('kapela: toast „Knihovna kapela-pisne je odpojená.“', /Knihovna kapela-pisne je odpojená\./.test(await toastText(b)), await toastText(b));
    // Repo jen pro čtení znovu vybrat nejde.
    await openStorage(b);
    await b.click('.band-add');
    await b.waitForSelector('.band-add-dialog .gh-repo-opt');
    check('kapela: repo jen pro čtení nejde vybrat (důvod pod názvem)', await b.evaluate(`(() => { const o = document.querySelector('.band-add-dialog .gh-repo-opt'); return o.classList.contains('off') && /jen ke čtení – o zápis požádej vlastníka/.test(o.textContent) && o.querySelector('input').disabled; })()`));
    await b.keyboard.press('Escape');
    // Veřejné repo: mezikrok „Repo je veřejné“ se dvěma tlačítky na telefonu celý na obrazovce.
    const PUB = 'tomas-pise/kapela-verejna';
    fake.addRepo(PUB, { private: false });
    fake.put(PUB, 'README.md', '# Veřejná');
    fake.installations.get(inst).repos.add(PUB);
    fake.addCollaborator(PUB, JANA, { push: true });
    await openStorage(b);
    await b.click('.band-add');
    await b.waitForSelector('.band-add-dialog input[name="band-repo"]:not([disabled])');
    await b.click('.band-add-dialog .gh-repo-opt:not(.off) input[name="band-repo"]');
    await b.click('.band-do-add');
    await b.waitForSelector('.band-add-dialog .band-public-ok', { timeout: 15000 });
    const fitPub = await fits('.dialog-buttons button');
    check('kapela: telefon – „Repo je veřejné“: Přesto použít i Zpět celé na obrazovce, dialog nejde posouvat do strany', fitPub.length === 3 && fitPub.every(Boolean), JSON.stringify(fitPub));
    await snap(b, 'verejne-390');
    await b.click('.band-public-back');
    await b.keyboard.press('Escape');
    check('kapela: veřejné repo se bez Přesto použít nepřidá', await b.evaluate('lyriconDebug.bands().length === 0'));

    // ---------- 6. Petr bez přístupu: prázdný výběr ----------
    const ctxC = await context(PETR);
    const { page: c, errors: errC } = await open(ctxC, origin + '/');
    await openStorage(c);
    await c.click('.band-add');
    await c.waitForSelector('.band-add-dialog .band-gh-login');
    await Promise.all([c.waitForURL((u) => u.href.startsWith(origin), { timeout: 15000 }), c.click('.band-gh-login')]);
    await c.waitForSelector('html[data-ready="1"]');
    await c.waitForSelector('.band-add-dialog .band-missing[open]', { timeout: 15000 });
    check('kapela: bez přístupu – „Repo kapely tu není.“ a rozbalený návod pro vlastníka', await c.evaluate(`(() => { const d = document.querySelector('.band-add-dialog'); return /Repo kapely tu není\\./.test(d.textContent) && /Ahoj, chci psát písně kapely v Lyriconu\\./.test(d.textContent) && /můj účet @petr-cte/.test(d.textContent) && d.querySelector('.band-do-add').disabled; })()`));
    check('kapela: bez přístupu žádné přesměrování na instalaci aplikace', !visited.some((v) => v.startsWith(PETR) && /installations/.test(v)) && c.url().startsWith(origin), JSON.stringify(visited));
    await snap(c, 'bez-pristupu-1280');

    // ---------- 7. Odhlášení Tomáše: knihovny kapel zůstanou ----------
    await openStorage(a);
    await a.click('.gh-disconnect, button:has-text("Odhlásit")');
    await a.waitForSelector('.gh-band-note');
    check('kapela: odhlášení – věta „Knihovna kapely Modrá louka zůstane v tomto prohlížeči…“ (jedna kapela = jednotné číslo)', await a.evaluate(`document.querySelector('.gh-band-note').textContent === 'Knihovna kapely Modrá louka zůstane v tomto prohlížeči, ukládat začne, až se znovu přihlásíš.'`));
    check('kapela: volba smazání zmíní knihovnu kapely', await a.evaluate(`/Smazat písně i z tohoto zařízení, i knihovnu kapely Modrá louka \\(/.test(document.querySelector('.storage-dialog').textContent)`));
    await snap(a, 'odhlasit-1280');
    const delA = deletes().length;
    await a.click('.gh-do-disconnect');
    await waitFor(a, `!localStorage.getItem('lyricon:gh-auth')`);
    await a.keyboard.press('Escape');
    await waitFor(a, `(() => { const s = document.querySelector('.lsec[data-lib="${L}"] .lsec-state'); return s && s.textContent.trim() === 'Nepřihlášeno'; })()`);
    check('kapela: po odhlášení sekce kapely „Nepřihlášeno“, písně zůstaly, nic se nesmazalo', deletes().length === delA && (await a.evaluate(`lyriconDebug.library().length`)) >= 1);

    // ---------- 8. nic nejde ven, konzole bez chyb ----------
    check('kapela: nic nešlo mimo 127.0.0.1 a falešný GitHub', outside.length === 0, outside.join(', '));
    const errs = [...errorsOf(errA), ...errorsOf(errB), ...errorsOf(errC)];
    check('kapela: konzole bez chyb', errs.length === 0, errs.join(' | '));
  } finally {
    for (const ctx of contexts) await ctx.close().catch(() => {});
    server.close();
  }
};
