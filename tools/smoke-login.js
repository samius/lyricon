// Smoke 23 – v1.1 kroky 5–6: přihlášení přes GitHub App proti falešnému GitHubu (test/fake-github.js)
// a skutečné přihlašovací službě (server/github-auth.mjs = Pages Function /auth/github/*) v procesu testu.
// Vlastní http server obslouží aplikaci na kořeni původu (jako app.lyricon.cz), /config.js s falešnými
// hodnotami (Client ID, slug a původ jen pro test) a /auth/* přes handle() s falešným token endpointem.
// Stránky github.com (authorize, instalace aplikace) jsou podvržené přes context.route; hlídač zablokuje
// a nahlásí cokoli jiného mimo 127.0.0.1 – nic nejde ven. Účty a repa jsou vymyšlené (Tomáš TK).
//  - úvod: Přihlásit přes GitHub, Co lyricon smí, Pokročilé (vlastní token); zrušení na GitHubu;
//  - 0 instalací → sám na instalaci → „žádné repo“ → Vybrat repo → výběr (veřejné varuje) → první
//    synchronizace → výsledek; kód ani token nikdy v adrese, Referer ani jinde než lyricon:gh-auth;
//  - druhé zařízení (telefon): chyba služby → Zkusit znovu → přihlášení, písně z prvního zařízení;
//  - obnova tokenu před vypršením, vypršení (zrušený přístup) → Přihlásit znovu = stejné repo;
//  - odhlášení; file:// nabízí jen vlastní token; Origin jiného webu služba odmítne.
'use strict';
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { FakeGitHub } = require('../test/fake-github.js');
const { webFiles } = require('./webfiles.js');

const root = path.join(__dirname, '..');
const USER = 'tomas-pise';
const FULL = 'tomas-pise/pisne-tomas';
const PUBLIC = 'tomas-pise/verejne';
// Falešné hodnoty jen pro test (skutečné Client ID a slug jsou v config.js, secret jen v Cloudflare).
const CLIENT_ID = 'Iv1.testlyricon0000';
const SLUG = 'lyricon-test';
const APP_NAME = 'Lyricon Test (falešná)';
const SECRET = 'falesny-secret-jen-pro-smoke';
const NET_NOISE = /Failed to load resource: the server responded with a status of (304|401|403|404|409|422|502)/;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };

/** @param {any} t pomocníci ze smoke.js */
module.exports = async function smokeLogin(t) {
  const { browser, fileUrl, check, open, shot, waitFor, typeLine } = t;
  const { handle } = await import('../server/github-auth.mjs');
  const fake = new FakeGitHub();
  fake.clientId = CLIENT_ID;
  fake.clientSecret = SECRET;
  fake.addRepo(FULL);
  fake.addRepo(PUBLIC, { private: false });
  fake.addUser(USER);

  const allowed = new Set(webFiles());
  /** Požadavky na náš server: { path, referer } (kód smí být jen v callbacku od GitHubu). */
  const served = [];
  /** Referer u požadavků na api.github.com. */
  const apiReferers = [];
  /** Navštívené stránky github.com (mimo API). */
  const visited = [];
  const outside = [];
  /** Co udělá další návštěva instalace aplikace: funkce, nebo null (jen stránka). */
  let onInstall = null;
  /** Odpověď autorizace: 'ok' | 'deny'. */
  let authorize = 'ok';

  let origin = '';
  const configJs = () => `(function (LC) { 'use strict'; LC.config = { github: { clientId: ${JSON.stringify(CLIENT_ID)}, appSlug: ${JSON.stringify(SLUG)}, appName: ${JSON.stringify(APP_NAME)}, origins: [${JSON.stringify(origin)}] } }; })(globalThis.LC || (globalThis.LC = {}));\n`;
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', async () => {
      try {
        const url = new URL(req.url || '/', origin);
        served.push({ path: url.pathname + url.search, referer: String(req.headers.referer || '') });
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

  async function loginContext(opts = {}) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...opts });
    contexts.push(ctx);
    await ctx.route(() => true, async (route) => {
      const req = route.request();
      const u = req.url();
      if (u.startsWith('https://api.github.com/')) {
        apiReferers.push(String(req.headers().referer || ''));
        const out = fake.handle({ method: req.method(), url: u, headers: req.headers(), body: req.postData() });
        return route.fulfill({ status: out.status, headers: out.headers, body: out.body });
      }
      if (u.startsWith('https://github.com/login/oauth/authorize?')) {
        visited.push('authorize');
        const p = Object.fromEntries(new URL(u).searchParams);
        const back = new URL(p.redirect_uri);
        if (authorize === 'deny') {
          back.searchParams.set('error', 'access_denied');
          back.searchParams.set('state', p.state);
        } else {
          back.searchParams.set('code', fake.authorize(USER, p));
          back.searchParams.set('state', p.state);
        }
        return route.fulfill({ status: 302, headers: { location: back.href } });
      }
      if (u.startsWith(`https://github.com/apps/${SLUG}/installations/new`)) {
        visited.push('install');
        const step = onInstall;
        onInstall = null;
        if (step) {
          step();
          return route.fulfill({ status: 302, headers: { location: origin + '/?gh=installed' } });
        }
        return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>GitHub</title><p>Instalace aplikace (falešná)</p>' });
      }
      if (u.startsWith('https://github.com/')) {
        visited.push(u.replace(/\?.*$/, ''));
        return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>GitHub</title><p>GitHub (falešný)</p>' });
      }
      if (u.startsWith(origin + '/') || u.startsWith('file:') || u.startsWith('data:')) return route.continue();
      outside.push(u);
      return route.abort();
    });
    return ctx;
  }
  const errorsOf = (errs) => errs.filter((e) => !NET_NOISE.test(e));
  const toastText = (pg) => pg.evaluate(`document.querySelector('#toast').classList.contains('hidden') ? '' : document.querySelector('#toast .toast-text').textContent`);
  const dialogText = (pg) => pg.evaluate(`(document.querySelector('dialog.storage-dialog[open]') || {}).textContent || ''`);
  const authRec = (pg) => pg.evaluate(`JSON.parse(localStorage.getItem('lyricon:gh-auth') || 'null')`);
  const repoFiles = () => [...(fake.files(FULL) || new Map()).keys()].sort();
  /** Všechno v localStorage a sessionStorage kromě lyricon:gh-auth + adresa a historie. */
  const elsewhere = (pg) => pg.evaluate(`(() => { const out = [location.href, String(history.length)];
    for (const s of [localStorage, sessionStorage]) for (let i = 0; i < s.length; i++) { const k = s.key(i); if (k !== 'lyricon:gh-auth') out.push(k + '=' + s.getItem(k)); }
    return out.join('\\n'); })()`);

  async function openDialog(pg, tap = false) {
    if (await pg.evaluate(`!!document.querySelector('dialog.storage-dialog[open]')`)) return;
    if (tap) {
      await pg.tap('#lib-toggle');
      await pg.waitForSelector('#library .lib-storage', { state: 'visible' });
      await pg.waitForTimeout(400);
      await pg.tap('#library .lib-storage');
    } else await pg.click('#library .lib-storage');
    await pg.waitForSelector('dialog.storage-dialog[open]');
  }
  /** Po odchodu na GitHub počká na návrat (nová stránka připravená). */
  async function arrive(pg, timeout = 15000) {
    const end = Date.now() + timeout;
    for (;;) {
      try {
        if (await pg.evaluate(`!window.__smokeOld && document.documentElement.dataset.ready === '1'`)) return;
      } catch {
        /* navigace právě běží */
      }
      if (Date.now() > end) throw new Error('arrive: stránka se z GitHubu nevrátila');
      await pg.waitForTimeout(50);
    }
  }
  /** waitFor, který snese probíhající navigaci (stránka mezitím odchází na GitHub a zpět). */
  async function waitAcross(pg, expr, timeout = 15000) {
    const end = Date.now() + timeout;
    for (;;) {
      try {
        if (await pg.evaluate(expr)) return;
      } catch {
        /* navigace právě běží */
      }
      if (Date.now() > end) throw new Error('waitAcross: ' + expr);
      await pg.waitForTimeout(50);
    }
  }
  /** Klepne na tlačítko, které vede na GitHub, a počká na návrat. */
  async function viaGithub(pg, selector, tap = false) {
    await pg.evaluate('window.__smokeOld = 1');
    if (tap) await pg.tap(selector);
    else await pg.click(selector);
    await arrive(pg);
  }

  try {
    // ---------- A: počítač, úvod ----------
    const ctxA = await loginContext();
    const { page: a, errors: errA } = await open(ctxA, origin + '/');
    await a.click('.line .text');
    await typeLine(a, 'Ráno v kuchyni voní káva');
    await a.fill('#title', 'Kuchyně');
    await a.evaluate('lyriconDebug.flush()');
    const songUrl = a.url();
    await openDialog(a);
    const start = await a.evaluate(`(() => { const d = document.querySelector('dialog.storage-dialog'); const b = d.querySelector('button.gh-login');
      return { login: !!b && b.textContent, primary: !!b && b.classList.contains('primary'), pat: !!d.querySelector('details.gh-pat .gh-start'), patOpen: !!(d.querySelector('details.gh-pat') || {}).open,
        trust: !!d.querySelector('details.gh-trust'), create: !!d.querySelector('.gh-create-row a.gh-create'), fileNote: !!d.querySelector('.gh-file-note') }; })()`);
    check('přihlášení: úvod nabízí Přihlásit přes GitHub, vlastní token je až v Pokročilých', start.login === 'Přihlásit přes GitHub' && start.primary && start.pat && !start.patOpen && start.trust && start.create && !start.fileNote, JSON.stringify(start));
    const looks = await a.evaluate(`(() => { const d = document.querySelector('dialog.storage-dialog'); const st = (sel) => { const e = d.querySelector(sel); const c = getComputedStyle(e); return c.fontSize + ' ' + c.color + ' ' + c.fontWeight; };
      return { pat: st('details.gh-pat summary'), trust: st('details.gh-trust summary'), close: [...d.querySelectorAll('.dialog-buttons button')].map((b) => b.textContent + (b.classList.contains('primary') ? '*' : '')).join(','),
        primary: [...d.querySelectorAll('button.primary')].filter((b) => !!b.offsetParent).map((b) => b.textContent) }; })()`);
    check('D5: Pokročilé: vlastní token stejně malé a zelené jako Co lyricon na GitHubu smí?', looks.pat === looks.trust, JSON.stringify(looks));
    check('D7: Zavřít v patičce sekundární, jediné hlavní tlačítko je Přihlásit přes GitHub', looks.close === 'Zavřít' && looks.primary.length === 1 && looks.primary[0] === 'Přihlásit přes GitHub', JSON.stringify(looks));
    const hint = await a.evaluate(`(() => { const e = document.querySelector('.storage-dialog .persist-hint'); return e && !e.classList.contains('hidden') ? e.textContent : ''; })()`);
    check('D4: připomínka trvalého úložiště vede na přihlášení (je-li vidět)', !hint || hint.includes('Přihlas se přes GitHub nebo si občas stáhni zálohu knihovny.'), hint);
    await a.click('details.gh-trust summary');
    const trust = await dialogText(a);
    check('přihlášení: Co lyricon smí – jen vybraná repa, nic jiného, jak přístup zrušit', trust.includes('Settings → Applications → ' + APP_NAME + ' → Configure → Uninstall') && /repo/.test(trust), trust.slice(0, 200));
    await a.click('details.gh-trust summary');
    await shot(a, 'p01-prihlaseni');

    // ---------- zrušení na GitHubu ----------
    authorize = 'deny';
    await viaGithub(a, 'button.gh-login');
    await waitFor(a, `document.querySelector('#toast .toast-text') && document.querySelector('#toast .toast-text').textContent.includes('zrušeno')`, 5000);
    const denied = { toast: await toastText(a), url: a.url(), auth: await authRec(a), login: await a.evaluate(`sessionStorage.getItem('lyricon:gh-login')`) };
    check('zrušení: „Přihlášení přes GitHub zrušeno. Nic se nezměnilo.“, adresa písně zpět, nic uloženého', denied.toast === 'Přihlášení přes GitHub zrušeno. Nic se nezměnilo.' && denied.url === songUrl && denied.auth === null && denied.login === null, JSON.stringify(denied));
    await shot(a, 'p02-zruseni');
    authorize = 'ok';

    // ---------- 0 instalací → instalace bez repa → žádné repo ----------
    let instId = 0;
    onInstall = () => {
      instId = fake.addInstallation(USER, []);
    };
    await openDialog(a);
    await viaGithub(a, 'button.gh-login');
    // Po přihlášení bez instalace jde aplikace sama na instalaci (a ta se vrátí přes Setup URL).
    await waitAcross(a, `document.documentElement.dataset.ready === '1' && !!document.querySelector('dialog.storage-dialog[open] .gh-install')`);
    const norepo = await dialogText(a);
    check('žádné repo: 0 instalací → sám na instalaci, po návratu „Lyricon zatím nemá přístup k žádnému repu.“', visited.filter((v) => v === 'install').length === 1 && norepo.includes('Lyricon zatím nemá přístup k žádnému repu.') && norepo.includes('Vybrat repo na GitHubu'), visited.join(','));
    await shot(a, 'p03-zadne-repo');

    // ---------- Vybrat repo na GitHubu → výběr ----------
    onInstall = () => {
      const inst = fake.installations.get(instId);
      inst.repos.add(FULL);
      inst.repos.add(PUBLIC);
    };
    await viaGithub(a, '.gh-install');
    await waitFor(a, `!!document.querySelector('dialog.storage-dialog[open] input[name="gh-repo-pick"]')`, 10000);
    const pick = await a.evaluate(`(() => { const d = document.querySelector('dialog.storage-dialog'); return { title: d.querySelector('h2').textContent,
      repos: [...d.querySelectorAll('.gh-repo-opt')].map((l) => l.textContent.trim()), focus: document.activeElement && document.activeElement.name, text: d.textContent }; })()`);
    check('výběr repa: „Kam ukládat písně?“, obě repa s viditelností, fokus na volbě', pick.title === 'Kam ukládat písně?' && pick.repos.length === 2 && pick.repos.some((r) => r.includes(FULL) && r.includes('soukromé')) && pick.repos.some((r) => r.includes(PUBLIC) && r.includes('veřejné')) && pick.focus === 'gh-repo-pick' && pick.text.includes('Přihlášeno jako @' + USER), JSON.stringify(pick));
    await shot(a, 'p04-vyber-repa');
    await a.click(`.gh-repo-opt:has-text("${PUBLIC}") input`);
    await a.click('.gh-continue');
    await waitFor(a, `!!document.querySelector('dialog.storage-dialog[open] .gh-confirm')`, 5000);
    check('výběr repa: veřejné repo nejdřív varuje', (await dialogText(a)).includes('je veřejné'));
    await a.click('.gh-actions button:has-text("Zpět")');
    await a.click(`.gh-repo-opt:has-text("${FULL}") input`);
    await a.click('.gh-continue');
    await waitFor(a, `!!document.querySelector('dialog.storage-dialog[open] .gh-done')`, 15000);
    const result = await dialogText(a);
    check('přihlášeno: „✓ Přihlášeno jako @…“, repo a výsledek první synchronizace', result.includes('✓ Přihlášeno jako @' + USER + '.') && result.includes(FULL), result.slice(0, 300));
    check('přihlášeno: píseň je v repu', repoFiles().some((f) => f.endsWith('.lyricon')), repoFiles().join(','));
    await shot(a, 'p05-prihlaseno');
    const rec = await authRec(a);
    check('token jen v lyricon:gh-auth (k=app, access i refresh token, uživatel)', !!rec && rec.k === 'app' && /^ghu_/.test(rec.at) && /^ghr_/.test(rec.rt) && rec.u === USER && rec.ae > Date.now(), JSON.stringify(rec && { k: rec.k, u: rec.u }));
    const other = await elsewhere(a);
    check('kód ani token nejsou v adrese, historii ani jiném úložišti', !/gh-code|ghu_|ghr_|code=/.test(other) && a.url() === songUrl, a.url());
    const codeSeen = served.filter((s) => /code=|ghu_|ghr_/.test(s.path + s.referer));
    check('kód jde jen do callbacku od GitHubu, nikdy v Referer ani jinam; API nedostane Referer s kódem', codeSeen.every((s) => s.path.startsWith('/auth/github/callback?') && !/code=/.test(s.referer)) && apiReferers.every((r) => !/code|ghu_|ghr_/.test(r)), JSON.stringify(codeSeen.map((s) => s.path.slice(0, 30) + ' ' + s.referer)));
    check('token endpoint: výměna s PKCE proběhla jednou a úspěšně', fake.oauthRequests.filter((r) => r.grant === 'code' && r.ok).length === 1 && fake.oauthRequests.every((r) => r.ok), JSON.stringify(fake.oauthRequests));
    await a.click('.gh-done');
    await waitFor(a, "!document.querySelector('dialog[open]')", 3000);
    await waitFor(a, `document.querySelector('#cloud').dataset.kind === 'ok'`, 8000);

    // ---------- obnova tokenu před vypršením ----------
    const atBefore = rec.at;
    await a.evaluate(`(() => { const r = JSON.parse(localStorage.getItem('lyricon:gh-auth')); r.ae = Date.now() + 60000; localStorage.setItem('lyricon:gh-auth', JSON.stringify(r)); })()`);
    await openDialog(a);
    await a.click('.gh-sync');
    await waitFor(a, `(() => { const r = JSON.parse(localStorage.getItem('lyricon:gh-auth') || 'null'); return !!r && r.at !== ${JSON.stringify(atBefore)} && !lyriconDebug.cloud().syncing; })()`, 10000);
    const renewed = await authRec(a);
    check('obnova: 5 min před vypršením nový pár tokenů přes /auth/github/refresh, synchronizace pokračuje', fake.oauthRequests.filter((r) => r.grant === 'refresh' && r.ok).length === 1 && renewed.ae > Date.now() + 3600000 && (await a.evaluate(`document.querySelector('#cloud').dataset.kind`)) === 'ok', JSON.stringify(fake.oauthRequests));

    // ---------- B: telefon, chyba služby → Zkusit znovu → přihlášení ----------
    const ctxB = await loginContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const { page: b, errors: errB } = await open(ctxB, origin + '/');
    await openDialog(b, true);
    const phoneBtn = await b.evaluate(`(() => { const r = document.querySelector('button.gh-login').getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), vw: innerWidth }; })()`);
    check('telefon: Přihlásit přes GitHub přes celou šířku, aspoň 44 px', phoneBtn.h >= 44 && phoneBtn.w >= phoneBtn.vw - 48, JSON.stringify(phoneBtn));
    fake.oauthFailing = 1;
    await viaGithub(b, 'button.gh-login', true);
    await waitFor(b, `!!document.querySelector('dialog.storage-dialog[open] .gh-notice .gh-retry')`, 10000);
    const failed = await dialogText(b);
    check('chyba: služba nedostala tokeny → „Přihlášení přes GitHub teď nefunguje…“, Zkusit znovu, Pokročilé otevřené', failed.includes('Přihlášení přes GitHub teď nefunguje.') && (await b.evaluate(`document.querySelector('details.gh-pat').open`)) && (await authRec(b)) === null, failed.slice(0, 200));
    const retryOnly = await b.evaluate(`(() => { const d = document.querySelector('dialog.storage-dialog'); return { login: !!d.querySelector('button.gh-login'), retry: d.querySelectorAll('.gh-retry').length }; })()`);
    check('D3: při chybě služby jen jedno tlačítko (Zkusit znovu), ne ještě Přihlásit přes GitHub', !retryOnly.login && retryOnly.retry === 1, JSON.stringify(retryOnly));
    await shot(b, 'p06-chyba-telefon');
    await viaGithub(b, '.gh-notice .gh-retry', true);
    await waitFor(b, `!!document.querySelector('dialog.storage-dialog[open] input[name="gh-repo-pick"]')`, 10000);
    await shot(b, 'p07-vyber-telefon');
    await b.tap(`.gh-repo-opt:has-text("${FULL}")`);
    await b.tap('.gh-continue');
    await waitFor(b, `!!document.querySelector('dialog.storage-dialog[open] .gh-done')`, 15000);
    await shot(b, 'p08-prihlaseno-telefon');
    await b.tap('.gh-done');
    await waitFor(b, `[...document.querySelectorAll('#library .song-title')].some((e) => e.textContent === 'Kuchyně')`, 8000);
    check('telefon: po přihlášení má písně z počítače', true);

    // ---------- vypršení: přístup zrušený na GitHubu ----------
    // Trvalé úložiště nepovolené (i po návratu z GitHubu): hint v Toto zařízení podle stavu GitHubu (UX P1–P4, P1).
    const NO_PERSIST = `Object.defineProperty(navigator.storage, 'persisted', { value: async () => false, configurable: true });
      Object.defineProperty(navigator.storage, 'persist', { value: async () => false, configurable: true });`;
    await ctxA.addInitScript(NO_PERSIST);
    await a.evaluate(NO_PERSIST);
    const persistHint = () => a.evaluate(`(() => { const e = document.querySelector('.storage-dialog .persist-hint'); return e && !e.classList.contains('hidden') ? e.textContent : null; })()`);
    fake.revoke(USER);
    await openDialog(a);
    await a.click('.gh-sync');
    await waitFor(a, `!!document.querySelector('dialog.storage-dialog[open] .gh-relogin')`, 10000);
    const expired = { text: await dialogText(a), rec: await authRec(a), kind: await a.evaluate(`document.querySelector('#cloud').dataset.kind`) };
    check('vypršení: obnova odmítnuta → „Přihlášení k GitHubu vypršelo.“, Přihlásit znovu, tokeny smazané', expired.text.includes('Přihlášení k GitHubu vypršelo.') && !!expired.rec && expired.rec.x === 1 && !expired.rec.at && !expired.rec.rt && expired.rec.u === USER && expired.kind === 'error', JSON.stringify({ rec: expired.rec, kind: expired.kind }));
    const expView = await a.evaluate(`(() => { const d = document.querySelector('dialog.storage-dialog'); const b = d.querySelector('.gh-sync'); const l = document.querySelector('#library .lib-sync');
      return { head: d.querySelector('.gh-when').textContent, sync: !!b && b.disabled, lib: !!l && l.disabled }; })()`);
    check('D2: po vypršení bez ☁✓ (jen „Naposledy uloženo“) a Synchronizovat teď vypnuté (dialog i knihovna)', !expView.head.includes('✓') && expView.head.startsWith('☁ Naposledy uloženo v GitHubu') && expView.sync && expView.lib, JSON.stringify(expView));
    await waitFor(a, `!!document.querySelector('.storage-dialog .persist-hint') && /^Dokud/.test(document.querySelector('.storage-dialog .persist-hint').textContent)`, 5000);
    check('P1: vypršené přihlášení, úložiště nepovolené → „Dokud GitHub neukládá, jsou nové změny jen v tomto prohlížeči.“', (await persistHint()) === 'Dokud GitHub neukládá, jsou nové změny jen v tomto prohlížeči.', await persistHint());
    await shot(a, 'p09-vyprseni');
    await viaGithub(a, '.gh-relogin');
    await waitFor(a, `document.querySelector('#toast .toast-text') && document.querySelector('#toast .toast-text').textContent.startsWith('Znovu přihlášeno')`, 15000);
    const again = { toast: await toastText(a), rec: await authRec(a), kind: await a.evaluate(`document.querySelector('#cloud').dataset.kind`), url: a.url() };
    check('vypršení: Přihlásit znovu → stejné repo bez výběru, „Znovu přihlášeno. Změny jsou uložené v GitHubu.“', again.toast === 'Znovu přihlášeno. Změny jsou uložené v GitHubu.' && /^ghu_/.test(again.rec.at) && again.url === songUrl, JSON.stringify({ toast: again.toast, url: again.url }));
    await waitFor(a, `document.querySelector('#cloud').dataset.kind === 'ok' && !lyriconDebug.cloud().syncing`, 8000);
    await openDialog(a);
    await waitFor(a, `!!document.querySelector('.storage-dialog .persist-hint') && /^Nevadí/.test(document.querySelector('.storage-dialog .persist-hint').textContent)`, 5000);
    check('P1: po Přihlásit znovu hint zpátky „Nevadí – písně jsou uložené v GitHubu.“', (await persistHint()) === 'Nevadí – písně jsou uložené v GitHubu.', await persistHint());

    // ---------- odhlášení ----------
    await a.keyboard.press('Escape');
    await openDialog(a);
    await a.click('.gh-disconnect');
    const ask = await a.evaluate(`(() => { const d = document.querySelector('dialog.storage-dialog'); return { title: d.querySelector('h2').textContent, back: !!d.querySelector('.gh-back'), cancel: [...d.querySelectorAll('.gh-actions button')].map((x) => x.textContent), text: d.textContent }; })()`);
    check('D6: dialog Odhlásit z GitHubu? bez ‹ Zpět, jen Zrušit a Odhlásit', ask.title === 'Odhlásit z GitHubu?' && !ask.back && ask.cancel.join(',') === 'Zrušit,Odhlásit', JSON.stringify({ ...ask, text: undefined }));
    check('odhlášení: úplné zakázání přístupu jmenuje GitHub App z config.js', ask.text.includes('Settings → Applications → ' + APP_NAME + ' → Configure → Uninstall'), ask.text.slice(0, 300));
    await shot(a, 'p10-odhlaseni-dotaz');
    await a.click('.gh-do-disconnect');
    await waitFor(a, `document.querySelector('#toast .toast-text') && document.querySelector('#toast .toast-text').textContent === 'Odhlášeno z GitHubu.'`, 8000);
    const out = { rec: await authRec(a), btn: await a.evaluate(`!!document.querySelector('dialog.storage-dialog[open] button.gh-login')`), songs: await a.evaluate(`document.querySelectorAll('#library .song-title').length`) };
    check('odhlášení: „Odhlášeno z GitHubu.“, přihlášení smazané, písně zůstaly, zase Přihlásit přes GitHub', out.rec === null && out.btn && out.songs >= 1, JSON.stringify(out));
    await shot(a, 'p11-odhlaseno');

    // ---------- D1: připojeno vlastním tokenem → přihlášení → Zrušit ve výběru repa ----------
    // (Uživatel je připojený vlastním tokenem.) Repo tokenu v instalaci aplikace není → výběr.
    const OLD = 'tomas-pise/stare-texty';
    const PAT = 'github_pat_11SMOKETOMAS000000000000000000';
    const oldRepo = fake.addRepo(OLD);
    fake.put(OLD, 'lyricon/README.md', '# Písně\n');
    fake.addToken(PAT, [OLD]);
    await a.keyboard.press('Escape');
    await a.evaluate(`(() => { localStorage.setItem('lyricon:gh-auth', JSON.stringify({ k: 'pat', at: ${JSON.stringify(PAT)} }));
      localStorage.setItem('lyricon:sync', JSON.stringify({ p: 'github', owner: 'tomas-pise', repo: 'stare-texty', branch: '', dir: 'lyricon', rid: ${oldRepo.id}, etag: null, at: 0, via: 'pat', txt: 0 })); })()`);
    await a.reload();
    await waitFor(a, `document.documentElement.dataset.ready === '1' && !lyriconDebug.cloud().syncing && !!lyriconDebug.cloud().last`, 10000);
    const patRec = JSON.stringify(await authRec(a));
    await openDialog(a);
    check('D1: připojeno vlastním tokenem, nabízí Přihlásit přes GitHub místo tokenu', (await dialogText(a)).includes('Připojeno vlastním tokenem') && (await a.evaluate(`!!document.querySelector('.gh-switch')`)));
    await viaGithub(a, '.gh-switch');
    await waitFor(a, `!!document.querySelector('dialog.storage-dialog[open] input[name="gh-repo-pick"]')`, 10000);
    check('D1: během výběru repa zůstává vlastní token (přihlášení jen v paměti)', JSON.stringify(await authRec(a)) === patRec && (await a.evaluate(`JSON.parse(localStorage.getItem('lyricon:sync')).via`)) === 'pat');
    await a.click('.gh-cancel');
    await waitFor(a, `!!document.querySelector('dialog.storage-dialog[open] .gh-switch')`, 5000);
    const kept = { text: await dialogText(a), rec: JSON.stringify(await authRec(a)) };
    check('D1: Zrušit → „Připojeno vlastním tokenem“ beze změny, tentýž token', kept.text.includes('Připojeno vlastním tokenem') && kept.rec === patRec, kept.text.slice(0, 160));
    await shot(a, 'p12-token-zrusit-vyber');
    await a.click('.gh-sync');
    await waitFor(a, `!lyriconDebug.cloud().syncing && document.querySelector('#cloud').dataset.kind === 'ok'`, 10000);
    check('D1: vlastní token po Zrušit dál funguje (synchronizace prošla)', [...(fake.files(OLD) || new Map()).keys()].some((f) => f.endsWith('.lyricon')));

    // ---------- D2 u vlastního tokenu: token přestal fungovat ----------
    fake.tokens.delete(PAT);
    await a.click('.gh-sync');
    await waitFor(a, `!lyriconDebug.cloud().syncing && document.querySelector('#cloud').dataset.kind === 'error'`, 10000);
    const patBad = await a.evaluate(`(() => { const d = document.querySelector('dialog.storage-dialog'); const b = d.querySelector('.gh-sync'); return { head: d.querySelector('.gh-when').textContent, sync: !!b && b.disabled, text: d.textContent }; })()`);
    check('D2: neplatný vlastní token → bez ☁✓, Synchronizovat teď vypnuté, Vyměnit token', !patBad.head.includes('✓') && patBad.sync && patBad.text.includes('GitHub token přestal fungovat.'), JSON.stringify({ head: patBad.head, sync: patBad.sync }));
    await shot(a, 'p13-token-nefunguje');

    // ---------- D1: přechod z tokenu dokončený volbou repa ----------
    await viaGithub(a, '.gh-switch');
    await waitFor(a, `!!document.querySelector('dialog.storage-dialog[open] input[name="gh-repo-pick"]')`, 10000);
    await a.click(`.gh-repo-opt:has-text("${FULL}") input`);
    await a.click('.gh-continue');
    await waitFor(a, `!!document.querySelector('dialog.storage-dialog[open] .gh-done')`, 15000);
    const switched = { rec: await authRec(a), via: await a.evaluate(`JSON.parse(localStorage.getItem('lyricon:sync')).via`) };
    check('D1: po volbě repa přihlášení přes aplikaci, vlastní token pryč', !!switched.rec && switched.rec.k === 'app' && switched.via === 'app' && !JSON.stringify(switched.rec).includes(PAT), JSON.stringify({ k: switched.rec && switched.rec.k, via: switched.via }));
    await a.click('.gh-done');

    // ---------- file:// jen vlastní token; Origin jiného webu ----------
    const ctxF = await loginContext();
    const { page: f, errors: errF } = await open(ctxF, fileUrl);
    await openDialog(f);
    const fileView = await f.evaluate(`(() => { const d = document.querySelector('dialog.storage-dialog'); return { login: !!d.querySelector('.gh-login'), note: (d.querySelector('.gh-file-note') || {}).textContent || '', start: !!d.querySelector('.gh-start') }; })()`);
    check('file://: jen Připojit GitHub (vlastní token) a věta, že přihlášení funguje na webu', !fileView.login && fileView.start && fileView.note.startsWith('Přihlášení přes GitHub funguje jen na webu '), JSON.stringify(fileView));
    const evil = await fetch(origin + '/auth/github/token', { method: 'POST', headers: { origin: 'https://zly.example', 'content-type': 'application/json' }, body: JSON.stringify({ client_id: CLIENT_ID, code: 'x', code_verifier: 'y'.repeat(43) }) });
    check('služba: požadavek z jiného webu (Origin) odmítne 403', evil.status === 403, String(evil.status));

    check('přihlášení: nic nešlo ven (jen 127.0.0.1 a falešný GitHub)', outside.length === 0, outside.join(', '));
    check('přihlášení: bez chyb konzole', errorsOf([...errA, ...errB, ...errF]).length === 0, errorsOf([...errA, ...errB, ...errF]).join(' | '));
  } finally {
    for (const c of contexts) await c.close().catch(() => {});
    server.close();
  }
};
