// Smoke 30 – Google Disk jako druhé úložiště: přihlášení přes Google proti falešnému Google API
// (test/fake-google.js) a skutečné přihlašovací službě (server/google-auth.mjs = Pages Function
// /auth/google/*) v procesu testu. Vlastní http server obslouží aplikaci na kořeni původu (jako
// app.lyricon.cz), /config.js s falešným Client ID a /auth/* přes handle() s falešným token endpointem.
// Souhlas na accounts.google.com a Drive API na www.googleapis.com jsou podvržené přes context.route;
// hlídač zablokuje a nahlásí cokoli jiného mimo 127.0.0.1 – nic nejde ven. Písně a tokeny jsou vymyšlené.
//  - úvod: Uložit na Google Disk nad GitHubem, hlavní tlačítko Přihlásit přes Google, GitHub sekundární;
//  - zrušení na Googlu; přihlášení (PKCE, callback, kód nikde v adrese ani úložišti) → složka Lyricon
//    v prázdném Disku → výsledek; připojený stav bez účtu Google;
//  - obnova tokenu, nové zařízení (telefon) najde složku a obnoví písně;
//  - offline fronta + souběžná úprava jinde = kopie; smazání = koš na Disku;
//  - odvolaný přístup → Přihlásit znovu; odhlášení; přechod GitHub → Disk bez ztráty písní;
//  - file:// jen věta „funguje jen na webu“; Origin jiného webu služba odmítne;
//  - screenshoty dialogu 1280 a 390 px, světlý a tmavý, nepřipojeno / připojeno / chyba;
//  - loga služeb u úložišť (tools/smoke-svc-icons.js).
'use strict';
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { FakeGoogle } = require('../test/fake-google.js');
const { FakeGitHub } = require('../test/fake-github.js');
const { webFiles } = require('./webfiles.js');

const root = path.join(__dirname, '..');
// Falešné hodnoty jen pro test (skutečné Client ID je v config.js, secret jen v Cloudflare).
const CLIENT_ID = '123456789012-smokelyricon0000.apps.googleusercontent.com';
const SECRET = 'GOCSPX-falesny-jen-pro-smoke';
const NET_NOISE = /Failed to load resource: (the server responded with a status of (304|401|403|404|409|412|422|502)|net::ERR_INTERNET_DISCONNECTED)/;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };

/** @param {any} t pomocníci ze smoke.js */
module.exports = async function smokeDrive(t) {
  const { browser, fileUrl, check, open, shot, waitFor, typeLine } = t;
  const { handle } = await import('../server/google-auth.mjs');
  const fake = new FakeGoogle();
  fake.clientId = CLIENT_ID;
  fake.clientSecret = SECRET;
  const gh = new FakeGitHub();

  const allowed = new Set(webFiles());
  /** Požadavky na náš server: { path, referer }. */
  const served = [];
  const outside = [];
  /** Navštívené stránky accounts.google.com / drive.google.com. */
  const visited = [];
  /** Odpověď souhlasu: 'ok' | 'deny' | 'noscope'. */
  let consent = 'ok';

  let origin = '';
  const configJs = () => `(function (LC) { 'use strict'; LC.config = { github: { clientId: 'Iv1.testlyricon0000', appSlug: 'lyricon-test', appName: 'Lyricon Test (falešná)', origins: [${JSON.stringify(origin)}] }, google: { clientId: ${JSON.stringify(CLIENT_ID)}, origins: [${JSON.stringify(origin)}] } }; })(globalThis.LC || (globalThis.LC = {}));\n`;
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
          const r = await handle(new Request(url, { method: req.method, headers, body }), { GOOGLE_CLIENT_SECRET: SECRET, GOOGLE_CLIENT_ID: CLIENT_ID }, fake.oauthFetch);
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

  async function driveContext(opts = {}) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...opts });
    contexts.push(ctx);
    await ctx.route(() => true, async (route) => {
      const req = route.request();
      const u = req.url();
      if (u.startsWith('https://www.googleapis.com/')) {
        const out = fake.handle({ method: req.method(), url: u, headers: req.headers(), body: req.postData() });
        return route.fulfill({ status: out.status, headers: out.headers, body: out.body });
      }
      if (u.startsWith('https://api.github.com/')) {
        const out = gh.handle({ method: req.method(), url: u, headers: req.headers(), body: req.postData() });
        return route.fulfill({ status: out.status, headers: out.headers, body: out.body });
      }
      if (u.startsWith('https://accounts.google.com/o/oauth2/v2/auth?')) {
        visited.push('consent');
        const p = Object.fromEntries(new URL(u).searchParams);
        const back = new URL(p.redirect_uri);
        if (consent === 'deny') back.searchParams.set('error', 'access_denied');
        else back.searchParams.set('code', fake.authorize({ ...p, scope: consent === 'noscope' ? '' : p.scope }));
        back.searchParams.set('state', p.state);
        return route.fulfill({ status: 302, headers: { location: back.href } });
      }
      if (u.startsWith('https://drive.google.com/') || u.startsWith('https://myaccount.google.com/')) {
        visited.push(u.replace(/\?.*$/, ''));
        return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Google</title><p>Google (falešný)</p>' });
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
  const authRec = (pg) => pg.evaluate(`JSON.parse(localStorage.getItem('lyricon:gd-auth') || 'null')`);
  const syncCfg = (pg) => pg.evaluate(`JSON.parse(localStorage.getItem('lyricon:sync') || 'null')`);
  const titles = (pg) => pg.evaluate(`[...document.querySelectorAll('#library .song-title')].map((e) => e.textContent)`);
  /** Všechno v localStorage a sessionStorage kromě lyricon:gd-auth + adresa a historie. */
  const elsewhere = (pg) => pg.evaluate(`(() => { const out = [location.href, String(history.length)];
    for (const s of [localStorage, sessionStorage]) for (let i = 0; i < s.length; i++) { const k = s.key(i); if (k !== 'lyricon:gd-auth') out.push(k + '=' + s.getItem(k)); }
    return out.join('\\n'); })()`);
  const folder = () => fake.folders()[0] || null;
  const driveNames = () => (folder() ? fake.songs(folder().id).map((f) => f.name).sort() : []);
  const idle = (pg) => waitFor(pg, `!!lyriconDebug.cloud() && !lyriconDebug.cloud().syncing && !!lyriconDebug.cloud().last`, 15000);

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
  async function closeDialog(pg) {
    if (await pg.evaluate(`!!document.querySelector('dialog.storage-dialog[open]')`)) await pg.keyboard.press('Escape');
    await waitFor(pg, "!document.querySelector('dialog[open]')", 3000);
  }
  /** Po odchodu na Google počká na návrat (nová stránka připravená). */
  async function arrive(pg, timeout = 15000) {
    const end = Date.now() + timeout;
    for (;;) {
      try {
        if (await pg.evaluate(`!window.__smokeOld && document.documentElement.dataset.ready === '1'`)) return;
      } catch {
        /* navigace právě běží */
      }
      if (Date.now() > end) throw new Error('arrive: stránka se z Googlu nevrátila');
      await pg.waitForTimeout(50);
    }
  }
  /** Klepne na tlačítko, které vede na Google, a počká na návrat. */
  async function viaGoogle(pg, selector, tap = false) {
    await pg.evaluate('window.__smokeOld = 1');
    if (tap) await pg.tap(selector);
    else await pg.click(selector);
    await arrive(pg);
  }
  try {
    // ---------- A: počítač, úvod ----------
    const ctxA = await driveContext();
    const { page: a, errors: errA } = await open(ctxA, origin + '/');
    await a.click('.line .text');
    await typeLine(a, 'Ráno v kuchyni voní káva');
    await a.fill('#title', 'Kuchyně');
    await a.evaluate('lyriconDebug.flush()');
    const songUrl = a.url();
    await openDialog(a);
    const start = await a.evaluate(`(() => { const d = document.querySelector('dialog.storage-dialog'); const g = d.querySelector('button.gd-login'); const gh = [...d.querySelectorAll('h3')].find((x) => x.textContent === 'Uložit do GitHubu');
      const block = d.querySelector('.gd-block'); const heads = [...d.querySelectorAll('h3')].map((x) => x.textContent);
      return { g: g && g.textContent, gPrimary: !!g && g.classList.contains('primary'), ghPrimary: [...d.querySelectorAll('button.primary')].filter((x) => !!x.offsetParent).map((x) => x.textContent).join(',') !== 'Přihlásit přes Google' || !d.querySelector('button.gh-login'), heads,
        before: !!block && !!gh && !!(block.compareDocumentPosition(gh) & Node.DOCUMENT_POSITION_FOLLOWING), text: block ? block.textContent : '', focus: document.activeElement && document.activeElement.className }; })()`);
    check('Disk úvod: „Uložit na Google Disk“ nad GitHubem, hlavní Přihlásit přes Google, GitHub sekundární, fokus na Googlu',
      start.g === 'Přihlásit přes Google' && start.gPrimary && !start.ghPrimary && start.before && start.heads[0] === 'Uložit na Google Disk' && start.heads.includes('Uložit do GitHubu') && /gd-login/.test(start.focus || '') &&
      start.text.includes('Písně se budou ukládat do složky Lyricon na tvém Google Disku. Budeš je mít na všech zařízeních.'), JSON.stringify(start));
    const gapA = await a.evaluate(`(() => { const d = document.querySelector('dialog.storage-dialog'); const g = d.querySelector('button.gd-login').getBoundingClientRect(); const t = d.querySelector('.gd-trust-short').getBoundingClientRect(); return Math.round((t.top - g.bottom) * 10) / 10; })()`);
    check('Disk: krátké věty důvěry aspoň 8 px pod Přihlásit přes Google (počítač)', gapA >= 8, 'odstup ' + gapA);
    await a.click('details.gd-trust summary');
    const trust = await a.evaluate(`document.querySelector('details.gd-trust').textContent`);
    check('Disk: Co Lyricon na Google Disku smí? – jen vlastní soubory, bez neověřené aplikace a testovacího režimu', /Co Lyricon na Google Disku smí/.test(trust) && !/neověřen|testovací/i.test(await dialogText(a)), trust.slice(0, 200));
    await a.click('details.gd-trust summary');

    // ---------- zrušení na Googlu ----------
    consent = 'deny';
    await viaGoogle(a, 'button.gd-login');
    await waitFor(a, `!!document.querySelector('dialog.storage-dialog[open] .gd-notice')`, 8000);
    const denied = { text: await a.evaluate(`document.querySelector('.gd-notice').textContent`), auth: await authRec(a), login: await a.evaluate(`sessionStorage.getItem('lyricon:gd-login')`), url: a.url(), btn: await a.evaluate(`!!document.querySelector('button.gd-login')`) };
    check('Disk zrušení: klidná věta, adresa písně zpět, nic uloženého, zase Přihlásit přes Google', denied.text === 'Přihlášení se nepodařilo dokončit. Zkus to znovu.' && denied.auth === null && denied.login === null && denied.url === songUrl && denied.btn, JSON.stringify(denied));
    consent = 'ok';

    // ---------- přihlášení → prázdný Disk ----------
    await viaGoogle(a, 'button.gd-login');
    await waitFor(a, `!!document.querySelector('dialog.storage-dialog[open] .gd-done')`, 15000);
    const result = await dialogText(a);
    check('Disk přihlášení: „✓ Písně se ukládají do složky Lyricon…“, nahráno, nápověda pro další zařízení',
      result.includes('✓ Písně se ukládají do složky Lyricon na tvém Google Disku.') && /Na Google Disk se nahrál/.test(result) && result.includes('Na dalším zařízení otevři Lyricon a zvol ☁ Úložiště a záloha → Přihlásit přes Google.'), result.slice(0, 400));
    check('Disk: složka Lyricon (appProperties) v kořeni a píseň v ní', !!folder() && folder().name === 'Lyricon' && folder().parents[0] === 'root' && driveNames().length === 1, JSON.stringify(driveNames()));
    await shot(a, 'd01-prihlaseno');
    const rec = await authRec(a);
    check('Disk: tokeny jen v lyricon:gd-auth (access, vypršení, refresh), nastavení {p:"gdrive", fid} bez tokenu',
      !!rec && /^ya29\./.test(rec.at) && /^1\/\//.test(rec.rt) && rec.ae > Date.now() && JSON.stringify(await syncCfg(a)).includes('"p":"gdrive"'), JSON.stringify(await syncCfg(a)));
    const other = await elsewhere(a);
    check('Disk: kód ani token nejsou v adrese, historii ani jiném úložišti', !/gd-code|ya29|1\/\/|code=/.test(other) && a.url() === songUrl, a.url());
    const codeSeen = served.filter((s) => /code=|ya29|1\/\//.test(s.path + s.referer));
    check('Disk: kód jde jen do callbacku od Googlu, nikdy v Referer', codeSeen.length >= 1 && codeSeen.every((s) => s.path.startsWith('/auth/google/callback?') && !/code=/.test(s.referer)), JSON.stringify(codeSeen.map((s) => s.path.slice(0, 30))));
    check('Disk: výměna kódu proběhla jednou přes službu (PKCE)', fake.oauthRequests.filter((r) => r.grant === 'authorization_code' && r.ok).length === 1, JSON.stringify(fake.oauthRequests));
    await a.click('.gd-done');
    await waitFor(a, "!document.querySelector('dialog[open]')", 3000);
    await waitFor(a, `document.querySelector('#cloud').dataset.kind === 'ok'`, 8000);
    const cloudLabel = await a.evaluate(`document.querySelector('#cloud').getAttribute('aria-label')`);
    check('Disk ukazatel: „Uloženo na Google Disku“', cloudLabel.startsWith('Uloženo na Google Disku'), cloudLabel);

    // ---------- připojený stav ----------
    await openDialog(a);
    const conn = await a.evaluate(`(() => { const d = document.querySelector('dialog.storage-dialog'); return { who: (d.querySelector('.gd-who') || {}).textContent, where: (d.querySelector('.gd-where') || {}).textContent,
      web: (d.querySelector('a.gd-web') || {}).href || '', disc: (d.querySelector('.gd-disconnect') || {}).textContent, text: d.textContent }; })()`);
    check('Disk připojeno: Přihlášeno přes Google, složka Lyricon, Otevřít na Google Disku, Odhlásit; žádný účet ani e-mail',
      conn.who === 'Přihlášeno přes Google' && conn.where === 'Písně jsou ve složce Lyricon na tvém Disku.' && conn.web === 'https://drive.google.com/drive/folders/' + folder().id && conn.disc === 'Odhlásit z Google Disku' && !/@/.test(conn.text), JSON.stringify({ ...conn, text: undefined }));

    // ---------- obnova tokenu ----------
    const atBefore = rec.at;
    await a.evaluate(`(() => { const r = JSON.parse(localStorage.getItem('lyricon:gd-auth')); r.ae = Date.now() + 60000; localStorage.setItem('lyricon:gd-auth', JSON.stringify(r)); })()`);
    await a.click('.gh-sync');
    await waitFor(a, `(() => { const r = JSON.parse(localStorage.getItem('lyricon:gd-auth') || 'null'); return !!r && r.at !== ${JSON.stringify(atBefore)} && !lyriconDebug.cloud().syncing; })()`, 10000);
    const renewed = await authRec(a);
    check('Disk obnova: 5 min před vypršením nový access token přes /auth/google/refresh, refresh token zůstal', fake.oauthRequests.filter((r) => r.grant === 'refresh_token' && r.ok).length === 1 && renewed.rt === rec.rt && renewed.ae > Date.now() + 3000000, JSON.stringify(fake.oauthRequests));
    await closeDialog(a);

    // ---------- B: telefon, nové zařízení ----------
    const ctxB = await driveContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const { page: b, errors: errB } = await open(ctxB, origin + '/');
    await openDialog(b, true);
    const phoneBtn = await b.evaluate(`(() => { const r = document.querySelector('button.gd-login').getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), vw: innerWidth }; })()`);
    const gapB = await b.evaluate(`(() => { const d = document.querySelector('dialog.storage-dialog'); const g = d.querySelector('button.gd-login').getBoundingClientRect(); const t = d.querySelector('.gd-trust-short').getBoundingClientRect(); return Math.round((t.top - g.bottom) * 10) / 10; })()`);
    check('Disk telefon: krátké věty důvěry aspoň 8 px pod Přihlásit přes Google', gapB >= 8, 'odstup ' + gapB);
    check('Disk telefon: Přihlásit přes Google přes celou šířku, aspoň 44 px', phoneBtn.h >= 44 && phoneBtn.w >= phoneBtn.vw - 48, JSON.stringify(phoneBtn));
    await viaGoogle(b, 'button.gd-login', true);
    await waitFor(b, `!!document.querySelector('dialog.storage-dialog[open] .gd-done')`, 15000);
    const bres = await dialogText(b);
    check('Disk nové zařízení: najde složku Lyricon a načte písně („Načtena 1 píseň z Google Disku.“)', bres.includes('Načtena 1 píseň z Google Disku.') && fake.folders().length === 1, bres.slice(0, 300));
    await shot(b, 'd02-nove-zarizeni-telefon');
    await b.tap('.gd-done');
    await waitFor(b, `[...document.querySelectorAll('#library .song-title')].some((e) => e.textContent === 'Kuchyně')`, 8000);
    check('Disk telefon: po přihlášení má píseň z počítače', true);

    // ---------- offline fronta + souběžná úprava jinde = kopie ----------
    await a.evaluate(`lyriconDebug.syncTiming({ idle: 600000, max: 600000, pull: 600000 })`);
    await ctxA.setOffline(true);
    await a.click('.line .text');
    await a.keyboard.press('End');
    await typeLine(a, ' a čaj');
    await a.evaluate('lyriconDebug.flush()');
    await waitFor(a, `document.querySelector('#cloud').dataset.kind === 'offline'`, 8000);
    const offLabel = await a.evaluate(`document.querySelector('#cloud').getAttribute('aria-label')`);
    check('Disk offline: ukazatel „Uloženo v zařízení, offline“, změna čeká', /offline/.test(offLabel), offLabel);
    // Mezitím jiné zařízení (B) upraví tutéž píseň a odešle ji.
    await b.tap('#lib-toggle').catch(() => {});
    await b.evaluate(`(() => { const t = [...document.querySelectorAll('#library .song-title')].find((e) => e.textContent === 'Kuchyně'); if (t) t.click(); })()`);
    await waitFor(b, `lyriconDebug.song().t === 'Kuchyně'`, 5000);
    await b.evaluate(`lyriconDebug.act({ type: 'setSongNote', n: 'z telefonu' })`);
    await b.evaluate('lyriconDebug.flush()');
    await openDialog(b, true);
    await b.tap('.gh-sync');
    await idle(b);
    await ctxA.setOffline(false);
    await openDialog(a);
    await a.click('.gh-sync');
    await idle(a);
    await waitFor(a, `[...document.querySelectorAll('#library .song-title')].filter((e) => e.textContent.startsWith('Kuchyně')).length === 2`, 10000);
    const copies = (await titles(a)).filter((x) => x.startsWith('Kuchyně'));
    check('Disk souběh: po připojení se úprava odešle, souběžná úprava jinde = kopie, nic se neztratí (2 písně na Disku)', copies.length === 2 && driveNames().length === 2 && fake.requests.some((r) => r.api === 'upload-v2' && r.ifMatch), JSON.stringify({ copies, drive: driveNames() }));
    await closeDialog(a);

    // ---------- smazání = koš ----------
    const copyId = await a.evaluate(`lyriconDebug.song().id`);
    const fileBefore = fake.byName(folder().id, copyId + '.lyricon');
    await a.click(`#library [data-lfocus="menu:${copyId}"]`);
    await a.click('.menu [role="menuitem"]:has-text("Smazat")');
    await waitFor(a, `!document.querySelector('#toast').classList.contains('hidden') && document.querySelector('#toast .toast-text').textContent.includes('smazána')`, 5000).catch(() => {});
    const delToast = await toastText(a);
    check('Disk smazání: toast „… smazána i z Google Disku.“', / smazána i z Google Disku\.$/.test(delToast), delToast);
    await openDialog(a);
    await a.click('.gh-sync');
    await idle(a);
    check('Disk smazání: soubor je na Disku v koši (ne trvale smazaný)', !!fileBefore && fake.files.get(fileBefore.id).trashed === true, JSON.stringify(fileBefore && fake.files.get(fileBefore.id).trashed));
    await closeDialog(a);

    // ---------- odvolaný přístup → Přihlásit znovu ----------
    fake.revoke();
    await openDialog(a);
    await a.click('.gh-sync');
    await waitFor(a, `!!document.querySelector('dialog.storage-dialog[open] .gd-relogin')`, 10000);
    const expired = { text: await dialogText(a), rec: await authRec(a), kind: await a.evaluate(`document.querySelector('#cloud').dataset.kind`) };
    check('Disk odvolaný přístup: „Přihlášení ke Google Disku vypršelo.“, Přihlásit znovu, tokeny smazané, ⚠ v ukazateli',
      expired.text.includes('Přihlášení ke Google Disku vypršelo.') && expired.text.includes('Dokud se nepřihlásíš znovu, jsou nové změny jen v tomto zařízení.') && !!expired.rec && expired.rec.x === 1 && expired.kind === 'error', JSON.stringify({ rec: expired.rec, kind: expired.kind }));
    await shot(a, 'd03-vyprseni');
    await viaGoogle(a, '.gd-relogin');
    await waitFor(a, `document.querySelector('#toast .toast-text') && document.querySelector('#toast .toast-text').textContent.startsWith('Znovu přihlášeno')`, 15000);
    const again = { toast: await toastText(a), cfg: await syncCfg(a), folders: fake.folders().length };
    check('Disk Přihlásit znovu: stejná složka, „Znovu přihlášeno. Změny jsou uložené na Google Disku.“', again.toast === 'Znovu přihlášeno. Změny jsou uložené na Google Disku.' && again.cfg.fid === folder().id && again.folders === 1, JSON.stringify(again));
    await waitFor(a, `document.querySelector('#cloud').dataset.kind === 'ok' && !lyriconDebug.cloud().syncing`, 8000);

    // ---------- složka v koši → nová ----------
    const oldFid = folder().id;
    fake.trash(oldFid);
    await openDialog(a);
    await a.click('.gh-sync');
    await idle(a);
    await waitFor(a, `!!document.querySelector('#toast .toast-text') && document.querySelector('#toast .toast-text').textContent.startsWith('Složka Lyricon na Google Disku chybí')`, 8000);
    check('Disk složka v koši: nová složka, písně ze zařízení nahrané, nic místně nesmazané', !!folder() && folder().id !== oldFid && driveNames().length === (await titles(a)).length, JSON.stringify({ drive: driveNames(), lib: await titles(a) }));
    await closeDialog(a);

    // ---------- odhlášení (s knihovnou kapely na GitHubu) ----------
    const BAND = 'tomas-pise/kapela-disk';
    const BAND_PAT = 'github_pat_11SMOKEBANDDRIVE00000000000000';
    const bandRepo = gh.addRepo(BAND);
    gh.put(BAND, 'lyricon/README.md', '# Písně\n');
    gh.addToken(BAND_PAT, [BAND]);
    // Kapela Nepřihlášeno (bez přihlášení ke GitHubu) s neodeslanou změnou: jedna píseň patří kapele, záznam v ní nemá.
    await a.evaluate(`(() => { localStorage.removeItem('lyricon:gh-auth');
      localStorage.setItem('lyricon:libs', JSON.stringify([{ L: 'g${bandRepo.id}', name: 'Modrá louka', kind: 'github', owner: 'tomas-pise', repo: 'kapela-disk', rid: ${bandRepo.id}, etag: null, at: 0, writable: true }]));
      const k = Object.keys(localStorage).find((x) => x.startsWith('lyricon:song:'));
      localStorage.setItem('lyricon:in:' + k.slice('lyricon:song:'.length), 'g${bandRepo.id}'); })()`);
    const bandDialog = `(() => { const d = document.querySelector('dialog.storage-dialog'); const lost = d.querySelector('.gh-lost');
      return { note: d.querySelector('.gh-band-note').textContent, opt: d.querySelector('input.gh-delete-songs').parentElement.textContent, btn: d.querySelector('.gh-do-disconnect').textContent,
        lost: lost ? lost.textContent : null, focus: !!document.activeElement && document.activeElement.classList.contains('gh-delete-songs') }; })()`;
    const NOTE_NONE = 'Knihovna kapely Modrá louka je na GitHubu. Když písně v zařízení necháš, zůstane tu i ona. Písně v repu kapely zůstanou vždy.';
    await openDialog(a);
    await a.click('.gd-disconnect');
    await a.waitForSelector('.gh-band-note');
    const noneKeep = await a.evaluate(bandDialog);
    check('Disk odhlášení s kapelou Nepřihlášeno: jedna věta bez přihlášení ke GitHubu, Nechat bez rámečku',
      noneKeep.note === NOTE_NONE && noneKeep.lost === null && noneKeep.btn === 'Odhlásit', JSON.stringify(noneKeep));
    await shot(a, 'd03a-odhlasit-kapela-neprihlaseno-nechat');
    await a.click('input.gh-delete-songs');
    await waitFor(a, `!!document.querySelector('dialog.storage-dialog .gh-lost')`);
    const noneDel = await a.evaluate(bandDialog);
    check('Disk odhlášení s kapelou Nepřihlášeno, Smazat písně: věta se nezmění, volba bez GitHubu, rámeček s neodeslanou změnou kapely, Odhlásit a zahodit změny',
      noneDel.note === NOTE_NONE && noneDel.opt === ' Smazat písně i z tohoto zařízení, i knihovnu kapely Modrá louka (cizí nebo sdílený počítač)' &&
      /^1 změna ještě není (na Google Disku ani )?v GitHubu \((Moje písně, )?Modrá louka\)\. Po odhlášení se ztratí\./.test(noneDel.lost || '') && noneDel.btn === 'Odhlásit a zahodit změny' && noneDel.focus, JSON.stringify(noneDel));
    await shot(a, 'd03b-odhlasit-kapela-neprihlaseno-smazat');
    await a.click('dialog.storage-dialog .gh-actions button:not(.gh-do-disconnect)');
    await closeDialog(a);

    // Neodeslané změny se počítají až po otevření dialogu: do té doby se nepotvrzuje (rychlé Smazat by je zahodilo bez rámečku).
    await a.evaluate(`(() => { const d = LC.codec.decode; window.__gate = new Promise((r) => (window.__open = r));
      LC.codec.decode = async (...x) => { await window.__gate; return d(...x); }; window.__undecode = () => { LC.codec.decode = d; }; })()`);
    const songsBefore = (await titles(a)).length;
    await openDialog(a);
    await a.click('.gd-disconnect');
    await a.waitForSelector('.gh-band-note');
    await a.click('input.gh-delete-songs');
    await a.waitForSelector('dialog.storage-dialog .gh-do-disconnect[aria-disabled="true"]');
    await a.click('.gh-do-disconnect', { force: true });
    await a.waitForTimeout(400);
    const early = await a.evaluate(`(() => { const d = document.querySelector('dialog.storage-dialog'); return { note: !!d.querySelector('.gh-band-note'), dis: d.querySelector('.gh-do-disconnect').getAttribute('aria-disabled'), auth: !!localStorage.getItem('lyricon:gd-auth') || !!localStorage.getItem('lyricon:sync') }; })()`);
    await a.evaluate(`window.__open(); window.__undecode()`);
    await waitFor(a, `(() => { const d = document.querySelector('dialog.storage-dialog'); return !!d.querySelector('.gh-lost') && !d.querySelector('.gh-do-disconnect').hasAttribute('aria-disabled'); })()`);
    check('Disk odhlášení, Smazat písně dřív, než se spočítají neodeslané změny: potvrzení aria-disabled, nic se nestalo; po spočítání rámeček a potvrdit jde',
      early.note && early.dis === 'true' && early.auth && (await syncCfg(a)) !== null && (await titles(a)).length === songsBefore, JSON.stringify(early));
    // Změna přibyla po spočítání (jiná karta): potvrzení počet ověří znovu, nic nesmaže a rámeček ukáže nový počet.
    // (smazání písně v Mých písních, které ještě neodešlo)
    const GONE = 'lyricon:sync:' + 'f'.repeat(32);
    await a.evaluate(`localStorage.setItem('${GONE}', JSON.stringify({ r: 'smoke-gone', d: 1, t: 'Smazaná' }))`);
    await a.click('.gh-do-disconnect');
    await waitFor(a, `/^2 změny ještě nejsou/.test((document.querySelector('dialog.storage-dialog .gh-lost') || {}).textContent || '')`);
    const recheck = { cfg: await syncCfg(a), songs: (await titles(a)).length, focus: await a.evaluate(`!!document.activeElement && !!document.activeElement.closest('.gh-lost')`) };
    check('Disk odhlášení se smazáním: změna přibylá po spočítání – nic se nesmazalo, rámeček „2 změny…“, fokus na něm',
      recheck.cfg !== null && recheck.songs === songsBefore && recheck.focus, JSON.stringify(recheck));
    await a.evaluate(`localStorage.removeItem('${GONE}')`);
    await a.click('dialog.storage-dialog .gh-actions button:not(.gh-do-disconnect)');
    await closeDialog(a);

    // Vlastní token: knihovny kapel se s ním nesynchronizují, se smazáním písní se zapomene.
    await a.evaluate(`localStorage.setItem('lyricon:gh-auth', JSON.stringify({ k: 'pat', at: ${JSON.stringify(BAND_PAT)} }))`);
    await openDialog(a);
    await a.click('.gd-disconnect');
    await a.waitForSelector('.gh-band-note');
    const bandKeep = await a.evaluate(`document.querySelector('.gh-band-note').textContent`);
    check('Disk odhlášení s kapelou a vlastním tokenem: stejná věta bez přihlášení ke GitHubu', bandKeep === NOTE_NONE, bandKeep);
    await a.click('input.gh-delete-songs');
    await waitFor(a, `!!document.querySelector('dialog.storage-dialog .gh-lost')`);
    const bandDel = await a.evaluate(bandDialog);
    check('Disk odhlášení s kapelou a vlastním tokenem, Smazat písně: volba zmíní zapomenutí tokenu, rámeček, fokus zůstal na volbě',
      bandDel.opt === ' Smazat písně i z tohoto zařízení, i knihovnu kapely Modrá louka, a zapomenout token GitHubu (cizí nebo sdílený počítač)' &&
      bandDel.note === NOTE_NONE && !!bandDel.lost && bandDel.btn === 'Odhlásit a zahodit změny' && bandDel.focus, JSON.stringify(bandDel));
    await shot(a, 'd03c-odhlasit-kapela-token');
    await a.click('input[name="gh-keep"][value="keep"]');
    const ask = await a.evaluate(`(() => { const d = document.querySelector('dialog.storage-dialog'); return { title: d.querySelector('h2').textContent, text: d.textContent }; })()`);
    check('Disk odhlášení: „Odhlásit z Google Disku?“, písně na Disku zůstanou, odkaz na účet Google', ask.title === 'Odhlásit z Google Disku?' && ask.text.includes('Písně na Google Disku zůstanou.') && ask.text.includes('Aplikace a služby třetích stran'), ask.text.slice(0, 300));
    await a.click('.gh-do-disconnect');
    await waitFor(a, `document.querySelector('#toast .toast-text') && document.querySelector('#toast .toast-text').textContent === 'Odhlášeno z Google Disku.'`, 8000);
    const out = { rec: await authRec(a), cfg: await syncCfg(a), btn: await a.evaluate(`!!document.querySelector('dialog.storage-dialog[open] button.gd-login')`), songs: (await titles(a)).length };
    check('Disk odhlášení: přihlášení smazané, písně zůstaly, zase Přihlásit přes Google', out.rec === null && out.cfg === null && out.btn && out.songs >= 1, JSON.stringify(out));
    check('Disk odhlášení bez smazání písní: přihlášení ke GitHubu kapele zůstalo', await a.evaluate(`!!localStorage.getItem('lyricon:gh-auth') && !!localStorage.getItem('lyricon:libs')`));
    await closeDialog(a);

    // ---------- přechod GitHub → Disk bez ztráty písní ----------
    const FULL = 'tomas-pise/pisne-tomas';
    const PAT = 'github_pat_11SMOKETOMASDRIVE00000000000000';
    const repo = gh.addRepo(FULL);
    gh.put(FULL, 'lyricon/README.md', '# Písně\n');
    gh.addToken(PAT, [FULL]);
    const ctxC = await driveContext();
    const { page: c, errors: errC } = await open(ctxC, origin + '/');
    await c.click('.line .text');
    await typeLine(c, 'Jen v GitHubu');
    await c.fill('#title', 'Z GitHubu');
    await c.evaluate('lyriconDebug.flush()');
    await c.evaluate(`(() => { localStorage.setItem('lyricon:gh-auth', JSON.stringify({ k: 'pat', at: ${JSON.stringify(PAT)} }));
      localStorage.setItem('lyricon:sync', JSON.stringify({ p: 'github', owner: 'tomas-pise', repo: 'pisne-tomas', branch: '', dir: 'lyricon', rid: ${repo.id}, etag: null, at: 0, via: 'pat', txt: 0 })); })()`);
    await c.reload();
    await idle(c);
    await openDialog(c);
    const ghView = await dialogText(c);
    check('přechod: připojený GitHub nabízí „Chceš místo GitHubu Google Disk? Odhlas se…“', ghView.includes('Chceš místo GitHubu Google Disk? Odhlas se – písně v zařízení zůstanou.'), ghView.slice(0, 300));
    await c.click('.gh-disconnect');
    await c.click('.gh-do-disconnect');
    await waitFor(c, `!!document.querySelector('dialog.storage-dialog[open] button.gd-login')`, 8000);
    await viaGoogle(c, 'button.gd-login');
    await waitFor(c, `!!document.querySelector('dialog.storage-dialog[open] .gd-done')`, 15000);
    await c.click('.gd-done');
    await waitFor(c, `[...document.querySelectorAll('#library .song-title')].some((e) => e.textContent === 'Kuchyně')`, 8000);
    const cTitles = await titles(c);
    check('přechod GitHub → Disk: písně z GitHubu i z Disku, nic se neztratilo ani nesmazalo', cTitles.includes('Z GitHubu') && cTitles.includes('Kuchyně') && driveNames().length === cTitles.length, JSON.stringify({ lib: cTitles, drive: driveNames() }));

    // ---------- file:// a Origin ----------
    const ctxF = await driveContext();
    const { page: f, errors: errF } = await open(ctxF, fileUrl);
    await openDialog(f);
    const fileView = await f.evaluate(`(() => { const d = document.querySelector('dialog.storage-dialog'); return { login: !!d.querySelector('.gd-login'), note: (d.querySelector('.gd-file-note') || {}).textContent || '' }; })()`);
    check('file://: Disk jen větou „Přihlášení přes Google funguje jen na webu app.lyricon.cz.“', !fileView.login && fileView.note === 'Přihlášení přes Google funguje jen na webu app.lyricon.cz.', JSON.stringify(fileView));
    const evil = await fetch(origin + '/auth/google/token', { method: 'POST', headers: { origin: 'https://zly.example', 'content-type': 'application/json' }, body: JSON.stringify({ client_id: CLIENT_ID, code: 'x', code_verifier: 'y'.repeat(43) }) });
    const fileGh = await f.evaluate(`(() => { const b = document.querySelector('dialog.storage-dialog button.primary.gh-start'); const i = b && b.querySelector('svg.svc-gh'); const r = i && i.getBoundingClientRect();
      return { text: b && b.textContent, first: !!i && b.firstElementChild === i, hidden: i && i.getAttribute('aria-hidden'), w: r && Math.round(r.width * 10) / 10 }; })()`);
    check('file://: Připojit GitHub s GitHub markem 20 px (ikona úložiště), text beze změny', fileGh.text === 'Připojit GitHub' && fileGh.first && fileGh.hidden === 'true' && fileGh.w === 20, JSON.stringify(fileGh));
    check('služba Google: požadavek z jiného webu (Origin) odmítne 403', evil.status === 403, String(evil.status));

    // ---------- screenshoty dialogu: 1280/390 × světlý/tmavý × nepřipojeno/připojeno/chyba ----------
    const t0 = fake.issue();
    const seeds = {
      nepripojeno: '',
      pripojeno: `localStorage.setItem('lyricon:gd-auth', ${JSON.stringify(JSON.stringify({ at: t0.access_token, ae: Date.now() + 3600e3, rt: t0.refresh_token }))});
        localStorage.setItem('lyricon:sync', ${JSON.stringify(JSON.stringify({ p: 'gdrive', fid: folder().id, at: 0 }))});`,
      chyba: `localStorage.setItem('lyricon:gd-auth', '{"x":1}');
        localStorage.setItem('lyricon:sync', ${JSON.stringify(JSON.stringify({ p: 'gdrive', fid: folder().id, at: Date.now() - 3600e3 }))});`,
    };
    const shotErrors = [];
    for (const [w, h] of [[1280, 900], [390, 844]]) {
      for (const scheme of ['light', 'dark']) {
        for (const [state, seed] of Object.entries(seeds)) {
          const phone = w < 500;
          const ctx = await driveContext({ viewport: { width: w, height: h }, colorScheme: scheme, ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
          if (seed) await ctx.addInitScript(`if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); ${seed} }`);
          const { page: p, errors } = await open(ctx, origin + '/');
          if (state !== 'nepripojeno') await idle(p).catch(() => {});
          await openDialog(p, phone);
          if (state === 'chyba') await waitFor(p, `!!document.querySelector('dialog.storage-dialog[open] .gd-relogin')`, 8000);
          if (state === 'pripojeno') await waitFor(p, `!!document.querySelector('dialog.storage-dialog[open] .gd-who')`, 8000);
          await p.waitForTimeout(250);
          await shot(p, `dialog-${w}-${scheme === 'light' ? 'svetly' : 'tmavy'}-${state}`);
          shotErrors.push(...errorsOf(errors));
          await ctx.close();
          contexts.splice(contexts.indexOf(ctx), 1);
        }
      }
    }
    check('Disk dialog ve 12 stavech (1280/390, světlý/tmavý, nepřipojeno/připojeno/chyba) bez chyb konzole', shotErrors.length === 0, shotErrors.join(' | '));

    // ---------- loga služeb úložiště (UX ikon úložišť kap. 5) ----------
    await require('./smoke-svc-icons.js')(t, {
      driveContext, openDialog, idle, origin, errorsOf,
      seeds: {
        drive: seeds.pripojeno,
        github: `localStorage.setItem('lyricon:gh-auth', ${JSON.stringify(JSON.stringify({ k: 'pat', at: PAT }))});
          localStorage.setItem('lyricon:sync', ${JSON.stringify(JSON.stringify({ p: 'github', owner: 'tomas-pise', repo: 'pisne-tomas', branch: '', dir: 'lyricon', rid: repo.id, etag: null, at: 0, via: 'pat', txt: 0 }))});`,
      },
    });

    check('Disk: nic nešlo ven (jen 127.0.0.1, falešný Google a GitHub)', outside.length === 0, outside.join(', '));
    check('Disk: bez chyb konzole', errorsOf([...errA, ...errB, ...errC, ...errF]).length === 0, errorsOf([...errA, ...errB, ...errC, ...errF]).join(' | '));
  } finally {
    for (const c of contexts) await c.close().catch(() => {});
    server.close();
  }
};
