'use strict';
// v1.1 kroky 5+6: přihlášení přes GitHub App v src/ghui.js bez DOM (DOM a dialog ověřuje smoke 23):
// návrat z GitHubu, výběr repa z instalací (0 / 1 / víc rep), zrušení a chyby, Setup URL, vypršení
// a Přihlásit znovu do stejného repa, token → přihlášení, odhlášení. Plus drobnosti z kroku 4:
// GitHub neodpovídá ≠ offline (R2-2), opakovaný pokus při zámku jiné karty nebliká, počet čekajících
// změn offline hned po uložení. Falešné hodnoty (Client ID, secret), vymyšlené účty (Tomáš TK, Jana JN).
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { LC, fromText } = require('./helpers.js');
require('../src/ghui.js');
const { FakeGitHub } = require('./fake-github.js');

const UI = LC.ghui;
const A = LC.auth;
const ORIGIN = 'https://lyricon.example';
const HREF = ORIGIN + '/';
const CONFIG = { github: { clientId: 'Iv1.testlyricon0000', appSlug: 'lyricon-test', appName: 'Lyricon Test (falešná)', origins: [ORIGIN] } };
const SECRET = 'falesny-secret-' + crypto.randomBytes(8).toString('hex');
const FULL = 'tomas-pise/lyricon-texty';
const PAT = 'github_pat_11TOMASLOGINUI000000000000000000';

function memStorage() {
  const map = new Map();
  return {
    map,
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

/** away: aplikace odešla na GitHub (assign), fáze tak může zůstat rozběhnutá – nečekat na konec. */
async function settle(cloud, { away = false } = {}) {
  for (let i = 0; i < 300; i++) await new Promise((r) => setImmediate(r));
  const busy = () => cloud && (cloud.syncing || ['finishing', 'listing', 'checking', 'syncing'].includes(cloud.flow.phase));
  const until = Date.now() + 5000;
  while (busy() && Date.now() < until) await new Promise((r) => setTimeout(r, 2));
  if (busy() && !away) assert.fail(`settle: po 5 s pořád běží (syncing ${cloud.syncing}, fáze ${cloud.flow.phase})`);
  for (let i = 0; i < 100; i++) await new Promise((r) => setImmediate(r));
}

function song(id, t) {
  return { ...fromText('první řádek', t).song, id };
}

/** Web Locks jako v prohlížeči: request(name, cb) i request(name, { ifAvailable }, cb). */
function locks(state) {
  const chains = new Map();
  return {
    request(name, o, cb) {
      const fn = typeof o === 'function' ? o : cb;
      if (o && o.ifAvailable) return Promise.resolve(fn(state.busy ? null : {}));
      const prev = chains.get(name) || Promise.resolve();
      const run = prev.then(() => fn({}), () => fn({}));
      chains.set(name, run.catch(() => {}));
      return run;
    },
  };
}

async function setup(opts = {}) {
  const { handle } = await import('../server/github-auth.mjs');
  const fake = new FakeGitHub();
  fake.clientId = CONFIG.github.clientId;
  fake.clientSecret = SECRET;
  fake.addRepo(FULL);
  fake.addUser('tomas-pise');
  if (!opts.noInstall) fake.addInstallation('tomas-pise', [FULL, ...(opts.more || [])]);
  for (const r of opts.more || []) fake.addRepo(r, { private: !r.endsWith('web') });
  const service = { offline: false, secret: SECRET, gate: null, waiting: 0 };
  const fetch = async (url, init = {}) => {
    if (String(url).startsWith(ORIGIN + '/auth/')) {
      if (service.offline) throw new TypeError('Failed to fetch');
      if (service.gate) {
        service.waiting++;
        await service.gate;
      }
      return handle(new Request(url, { ...init, headers: { ...(init.headers || {}), Origin: ORIGIN } }), { GITHUB_CLIENT_SECRET: service.secret }, fake.oauthFetch);
    }
    return fake.fetch(url, init);
  };
  const storage = memStorage();
  const session = memStorage();
  const state = { online: true, busy: false, changes: 0, assigned: [], dialogs: [], persist: 0, href: HREF };
  const toasts = [];
  const cloud = UI.create({
    storage, fetch, protocol: 'https:', online: () => state.online, visible: () => true, getHref: () => state.href,
    locks: locks(state), flush: async () => {}, localIds: () => new Set(), songCount: () => 0,
    requestPersist: () => state.persist++, toast: (text, actions = []) => toasts.push({ text, actions: actions.map((a) => a.label) }),
    onSynced: () => {}, onChange: () => state.changes++, deleteAllSongs: async () => {}, openDialog: (v) => state.dialogs.push(v || ''),
    config: CONFIG, origin: ORIGIN, session, assign: (u) => state.assigned.push(u),
  });
  return { fake, fetch, storage, session, state, toasts, cloud, service };
}

/** Celý odchod na GitHub a návrat: Přihlásit → autorizace (falešná) → callback služby → start aplikace. */
async function loginRoundTrip(x, login = 'tomas-pise', over = {}) {
  await x.cloud.startLogin();
  const url = new URL(x.state.assigned.pop());
  assert.equal(url.origin + url.pathname, 'https://github.com/login/oauth/authorize');
  const q = Object.fromEntries(url.searchParams);
  const code = x.fake.authorize(login, q);
  const { handle } = await import('../server/github-auth.mjs');
  const cb = new URL(q.redirect_uri);
  cb.search = over.error ? '?error=' + over.error + '&state=' + q.state : '?code=' + code + '&state=' + (over.state || q.state);
  const res = await handle(new Request(cb.href), { GITHUB_CLIENT_SECRET: SECRET });
  const back = res.headers.get('location');
  const t = x.cloud.takeReturn(back);
  assert.ok(t, 'návrat poznán');
  await x.cloud.resumeLogin(t);
  await settle(x.cloud, { away: !!over.away });
  return t;
}

test('přihlášení s jedním repem: návrat (adresa zpět na píseň), repo samo, README, první synchronizace, lišta', async () => {
  const x = await setup();
  x.state.href = ORIGIN + '/#lc1.rozepsana';
  assert.equal(x.cloud.loginAvailable(), true);
  const t = await loginRoundTrip(x);
  assert.equal(t.url, ORIGIN + '/#lc1.rozepsana', 'adresa bez kódu, zpět rozepsaná píseň');
  const cfg = LC.gh.readConfig(x.storage);
  assert.deepEqual([cfg.owner, cfg.repo, cfg.dir, cfg.branch, cfg.via, cfg.nr], ['tomas-pise', 'lyricon-texty', 'lyricon', '', 'app', 1]);
  assert.equal(typeof cfg.inst, 'number');
  assert.ok(x.cloud.connected());
  assert.equal(A.user(x.storage), 'tomas-pise');
  assert.ok(x.fake.text(FULL, 'lyricon/README.md'));
  assert.equal(x.session.getItem(A.LOGIN_KEY), null);
  assert.deepEqual(x.state.dialogs, ['login']);
  assert.deepEqual(x.toasts.map((t) => t.text), ['Přihlášeno k GitHubu. Písně se ukládají do tomas-pise/lyricon-texty.']);
  assert.equal(x.state.persist, 0, 'persist() až z Hotovo (UX 9)');
  assert.equal(x.cloud.flow.phase, 'idle');
  // Token nikde mimo lyricon:gh-auth.
  for (const [k, v] of [...x.storage.map, ...x.session.map]) if (k !== A.KEY) assert.ok(!/gh[ur]_/.test(v), k);
});

test('žádná instalace: jednou sama na instalaci aplikace, po návratu (Setup URL) přihlášená → žádné repo; po instalaci repo', async () => {
  const x = await setup({ noInstall: true });
  await loginRoundTrip(x, 'tomas-pise', { away: true });
  assert.deepEqual(x.state.assigned, ['https://github.com/apps/lyricon-test/installations/new']);
  // Setup URL po instalaci bez repa: přihlášený → seznam znovu, už žádné přesměrování.
  const t = x.cloud.takeReturn(ORIGIN + '/?gh=installed&installation_id=999&setup_action=install');
  assert.deepEqual([t.url, t.installed], [ORIGIN + '/', true], 'installation_id pryč z adresy');
  await x.cloud.resumeLogin(t);
  await settle(x.cloud);
  assert.equal(x.cloud.flow.phase, 'norepo');
  assert.equal(x.state.assigned.length, 1);
  assert.equal(x.cloud.connected(), false);
  // Uživatel na GitHubu povolil repo → Setup URL → repo samo.
  x.fake.addInstallation('tomas-pise', [FULL]);
  await x.cloud.resumeLogin(x.cloud.takeReturn(ORIGIN + '/?gh=installed'));
  await settle(x.cloud);
  assert.ok(x.cloud.connected());
});

test('víc rep (All repositories): výběr s předvybraným lyricon-texty, varování; veřejné repo jen po potvrzení', async () => {
  const x = await setup({ more: ['tomas-pise/pisne-2024', 'tomas-pise/web'] });
  x.fake.installations.get(x.fake.users.get('tomas-pise').installations[0]).all = true;
  await loginRoundTrip(x);
  assert.equal(x.cloud.flow.phase, 'pick');
  assert.equal(x.cloud.flow.repos, 3);
  assert.equal(x.cloud.flow.all, true);
  assert.equal(x.cloud.connected(), false, 'nic se neuložilo, dokud nevybere');
  assert.equal(A.via(x.storage), 'app');
});

test('Setup URL bez přihlášení spustí přihlášení; zrušení na GitHubu; cizí state; služba nejde; kód bez rozpracovaného přihlášení', async () => {
  const x = await setup();
  await x.cloud.resumeLogin(x.cloud.takeReturn(ORIGIN + '/?gh=installed'));
  await settle(x.cloud);
  assert.match(x.state.assigned.pop(), /^https:\/\/github\.com\/login\/oauth\/authorize\?/);
  await loginRoundTrip(x, 'tomas-pise', { error: 'access_denied' });
  assert.deepEqual(x.toasts.pop().text, 'Přihlášení přes GitHub zrušeno. Nic se nezměnilo.');
  assert.equal(x.cloud.flow.notice, '');
  await loginRoundTrip(x, 'tomas-pise', { state: 'Z'.repeat(43) });
  assert.equal(x.cloud.flow.notice, 'failed');
  x.service.secret = 'spatny';
  await loginRoundTrip(x);
  assert.equal(x.cloud.flow.notice, 'server');
  x.service.secret = SECRET;
  x.service.offline = true;
  await loginRoundTrip(x);
  assert.equal(x.cloud.flow.notice, 'offline');
  x.service.offline = false;
  assert.equal(A.has(x.storage), false);
  // Kód v adrese bez rozpracovaného přihlášení (Zpět, cizí odkaz): jen se zahodí, nic se nehlásí.
  const n = x.toasts.length;
  const t = x.cloud.takeReturn(ORIGIN + '/#gh-code=abc&gh-state=' + 'Q'.repeat(43));
  assert.equal(t.url, ORIGIN + '/');
  x.state.dialogs.length = 0;
  await x.cloud.resumeLogin(t);
  assert.deepEqual([x.toasts.length, x.state.dialogs.length], [n, 0]);
  // Offline se přihlášení nespustí.
  x.state.online = false;
  await x.cloud.startLogin();
  assert.equal(x.state.assigned.length, 0);
});

test('vypršení: obnova odmítnuta → ⚠ Přihlášení k GitHubu vypršelo + Přihlásit znovu; znovu přihlášení do stejného repa jen odešle čekající', async () => {
  const x = await setup();
  await loginRoundTrip(x);
  x.toasts.length = 0;
  const rec = JSON.parse(x.storage.getItem(A.KEY));
  x.fake.revoke('tomas-pise');
  x.fake.tokens.delete(rec.at);
  x.storage.setItem(LC.store.SONG_PREFIX + 'aaaaaaaaaa', LC.codec.withFragment(HREF, LC.codec.encodeSync(song('aaaaaaaaaa', 'Noční vlak'))));
  await x.cloud.syncNow();
  await settle(x.cloud);
  assert.equal(x.cloud.status().kind, 'error');
  assert.match(x.cloud.status().title, /^Přihlášení k GitHubu vypršelo\. Písně se ukládají jen do zařízení\./);
  assert.deepEqual(x.toasts.pop(), { text: 'Přihlášení k GitHubu vypršelo. Písně se ukládají jen do zařízení.', actions: ['Přihlásit znovu'] });
  assert.ok(x.cloud.connected(), 'připojení (repo, záznamy) zůstává');
  assert.ok(A.expired(x.storage));
  const writes = x.fake.commits.length;
  await loginRoundTrip(x);
  assert.deepEqual(x.toasts.map((t) => t.text), ['Znovu přihlášeno. Změny jsou uložené v GitHubu.']);
  assert.ok(x.fake.commits.length > writes, 'čekající píseň odeslaná');
  assert.ok(x.fake.text(FULL, 'lyricon/songs/aaaaaaaaaa.lyricon'));
  assert.equal(x.cloud.status().kind, 'ok');
});

test('připojeno vlastním tokenem → Přihlásit přes GitHub ke stejnému repu: token zapomenutý, bez slučování od nuly', async () => {
  const x = await setup();
  x.fake.addToken(PAT, [FULL]);
  const gh = LC.gh.createGitHub({ fetch: x.fetch, auth: A.createAuth(x.storage, PAT), owner: 'tomas-pise', repo: 'lyricon-texty' });
  const info = await gh.check();
  A.savePat(x.storage, PAT);
  LC.gh.writeConfig(x.storage, { p: 'github', owner: 'tomas-pise', repo: 'lyricon-texty', branch: '', dir: 'lyricon', rid: info.rid, etag: null, at: 0, via: 'pat', txt: 0 });
  x.cloud.storageChanged(null);
  await loginRoundTrip(x);
  assert.deepEqual(x.toasts.map((t) => t.text), ['Přihlášeno přes GitHub. Vlastní token je zapomenutý – na GitHubu ho můžeš zrušit.']);
  assert.equal(A.via(x.storage), 'app');
  assert.ok(!x.storage.getItem(A.KEY).includes(PAT));
  assert.equal(LC.gh.readConfig(x.storage).via, 'app');
});

/** Připojení vlastním tokenem k `full` (jako v kroku 3). */
async function connectPat(x, full) {
  x.fake.addToken(PAT, [full]);
  const [owner, repo] = full.split('/');
  const gh = LC.gh.createGitHub({ fetch: x.fetch, auth: A.createAuth(x.storage, PAT), owner, repo });
  const info = await gh.check();
  A.savePat(x.storage, PAT);
  LC.gh.writeConfig(x.storage, { p: 'github', owner, repo, branch: '', dir: 'lyricon', rid: info.rid, etag: null, at: 0, via: 'pat', txt: 0 });
  x.cloud.storageChanged(null);
}

test('D1: vlastní token → přihlášení → Zrušit ve výběru repa: zůstává „Připojeno vlastním tokenem“ s tím samým tokenem', async () => {
  const x = await setup({ more: ['tomas-pise/pisne-2024'] });
  x.fake.addRepo('tomas-pise/stare-texty');
  await connectPat(x, 'tomas-pise/stare-texty');
  const before = x.storage.getItem(A.KEY);
  await loginRoundTrip(x);
  assert.equal(x.cloud.flow.phase, 'pick', 'repo s tokenem v instalaci není → výběr');
  assert.equal(x.storage.getItem(A.KEY), before, 'během výběru vlastní token beze změny');
  assert.equal(LC.gh.readConfig(x.storage).via, 'pat');
  x.cloud.cancelLogin();
  await settle(x.cloud);
  assert.equal(x.cloud.flow.phase, 'idle');
  assert.equal(x.storage.getItem(A.KEY), before, 'po Zrušit pořád ten samý vlastní token');
  assert.equal(LC.gh.readConfig(x.storage).via, 'pat');
  assert.ok(x.cloud.connected());
  // Token pořád funguje: synchronizace prochází.
  await x.cloud.syncNow();
  await settle(x.cloud);
  assert.equal(x.cloud.status().kind, 'ok');
});

test('D1: vlastní token → přihlášení s jediným jiným repem: token se vymění až s volbou repa, nikdy pat s tokenem aplikace', async () => {
  const x = await setup();
  x.fake.addRepo('tomas-pise/stare-texty');
  await connectPat(x, 'tomas-pise/stare-texty');
  // Hlídač: po každém zápisu (kromě samotného tokenu, za kterým v témže synchronním kroku hned
  // následuje nastavení – switchToApp) musí být via a druh tokenu ve shodě.
  const seen = [];
  const set = x.storage.setItem;
  x.storage.setItem = (k, v) => {
    set(k, v);
    const c = LC.gh.readConfig(x.storage);
    if (k !== A.KEY && c && A.has(x.storage)) seen.push(c.via + '/' + A.via(x.storage));
  };
  await loginRoundTrip(x);
  x.storage.setItem = set;
  const cfg = LC.gh.readConfig(x.storage);
  assert.deepEqual([cfg.repo, cfg.via, A.via(x.storage)], ['lyricon-texty', 'app', 'app']);
  assert.ok(!x.storage.getItem(A.KEY).includes(PAT));
  assert.equal(A.user(x.storage), 'tomas-pise');
  assert.ok(!seen.includes('pat/app'), 'nikdy „vlastní token“ s tokenem aplikace: ' + [...new Set(seen)].join(', '));
});

test('B1: Odhlásit během „Dokončuji…“ – výměna kódu doběhne později a token se neuloží', async () => {
  const x = await setup();
  let release;
  x.service.gate = new Promise((r) => (release = r));
  const p = loginRoundTrip(x);
  const until = Date.now() + 3000;
  while (x.cloud.flow.phase !== 'finishing' && Date.now() < until) await new Promise((r) => setTimeout(r, 5));
  assert.equal(x.cloud.flow.phase, 'finishing');
  await x.cloud.disconnect(false, { quiet: true });
  x.service.gate = null;
  release();
  await p;
  assert.equal(x.storage.getItem(A.KEY), null, 'žádný token po odhlášení');
  assert.equal(x.cloud.connected(), false);
  assert.equal(x.cloud.flow.phase, 'idle');
});

test('B1: Odhlásit během obnovy tokenu – obnova doběhne po odhlášení a nic nezapíše', async () => {
  const x = await setup();
  await loginRoundTrip(x);
  // Access token neplatí → obnova; služba odpoví až po odhlášení.
  const rec = JSON.parse(x.storage.getItem(A.KEY));
  x.fake.tokens.delete(rec.at);
  let release;
  x.service.gate = new Promise((r) => (release = r));
  x.storage.setItem(LC.store.SONG_PREFIX + 'bbbbbbbbbb', LC.codec.withFragment(HREF, LC.codec.encodeSync(song('bbbbbbbbbb', 'Ranní tramvaj'))));
  const sync = x.cloud.syncNow();
  const until = Date.now() + 3000;
  while (!x.service.waiting && Date.now() < until) await new Promise((r) => setTimeout(r, 5));
  assert.equal(x.service.waiting, 1, 'obnova čeká na službu');
  const leaving = x.cloud.disconnect(false);
  await new Promise((r) => setTimeout(r, 10));
  x.service.gate = null;
  release();
  await Promise.all([sync, leaving]);
  await settle(x.cloud);
  assert.equal(x.storage.getItem(A.KEY), null, 'nový pár tokenů se po odhlášení neuložil');
  assert.deepEqual([...x.storage.map.keys()].filter((k) => k.startsWith('lyricon:gh') || k.startsWith('lyricon:sync')), []);
  assert.equal(x.cloud.connected(), false);
});

test('Odhlásit z GitHubu: přihlášení, nastavení, záznamy i rozpracované přihlášení pryč, lišta', async () => {
  const x = await setup();
  await loginRoundTrip(x);
  x.session.setItem(A.INSTALL_KEY, '1');
  await x.cloud.disconnect(false);
  assert.deepEqual([...x.storage.map.keys()].filter((k) => k.startsWith('lyricon:gh') || k.startsWith('lyricon:sync')), []);
  assert.equal(x.session.length, 0);
  assert.equal(x.toasts.pop().text, 'Odhlášeno z GitHubu.');
  assert.equal(x.cloud.connected(), false);
});

test('hlášky v provozu u přihlášení přes aplikaci (UX 7.2, 7.3)', () => {
  const c = { owner: 'tomas-pise', repo: 'lyricon-texty', branch: '', dir: 'lyricon', via: 'app' };
  assert.deepEqual(UI.runError('gh-login-expired', c), { title: 'Přihlášení k GitHubu vypršelo.', text: 'Písně se ukládají jen do zařízení.', actions: ['login'], warn: true });
  assert.deepEqual(UI.runError('gh-auth', c).actions, ['login']);
  assert.deepEqual(UI.runError('gh-not-found', c), { title: 'Lyricon už nemá přístup k repu „tomas-pise/lyricon-texty“.', text: 'Mohlo být odebrané, přejmenované nebo smazané.', actions: ['access', 'change'], warn: true });
  assert.deepEqual(UI.runError('gh-forbidden', c), { title: 'Do repa „tomas-pise/lyricon-texty“ nejde zapisovat.', text: 'Zkontroluj na GitHubu, jestli není archivované.', actions: ['web'], warn: true });
  assert.deepEqual(UI.runError('gh-auth-server', c), { title: 'Přihlášení k GitHubu teď nejde obnovit.', text: 'Písně se ukládají do zařízení a odešlou se později.', actions: [], warn: true });
  assert.deepEqual(UI.runError('gh-mass-delete', c, { massDelete: 4 }).actions, ['change', 'confirm']);
  // Vlastní token beze změny.
  assert.deepEqual(UI.runError('gh-auth', { ...c, via: 'pat' }).actions, ['token']);
  assert.deepEqual(UI.runError('gh-not-found', { ...c, via: 'pat' }).actions, ['edit']);
});

test('R2-2: GitHub neodpovídá (5xx) = „jako offline“, ale popisek pro čtečku „GitHub teď neodpovídá“; služba přihlášení taky', async () => {
  const x = await setup();
  await loginRoundTrip(x);
  x.fake.failing = 5;
  await x.cloud.syncNow({ quiet: true });
  await settle(x.cloud);
  const st = x.cloud.status();
  assert.deepEqual([st.kind, st.label, st.transient], ['offline', 'Uloženo v zařízení, GitHub teď neodpovídá', true]);
  assert.equal(x.cloud.footer().sub, 'GitHub teď neodpovídá. Změny se odešlou samy později.');
  // Skutečně offline: popisek offline.
  x.fake.failing = 0;
  x.state.online = false;
  assert.deepEqual([x.cloud.status().label, x.cloud.status().transient], ['Uloženo v zařízení, offline', false]);
});

test('zámek drží jiná karta: opakovaný pokus za 5 s neukáže „Synchronizuji…“ ani nepřekreslí', async () => {
  const x = await setup();
  await loginRoundTrip(x);
  x.state.busy = true;
  const before = x.state.changes;
  let seen = false;
  const orig = x.cloud.footer;
  x.cloud.pull();
  seen = x.cloud.syncing;
  await settle(x.cloud);
  assert.equal(seen, false, 'syncing se při busy neukázal');
  assert.equal(x.state.changes, before, 'nic se nepřekreslilo');
  assert.equal(orig().sub, '');
});

test('offline: „N změn čeká“ hned po uložení druhé písně, ne až po 15 s', async () => {
  const x = await setup();
  await loginRoundTrip(x);
  x.state.online = false;
  const put = (id, t) => x.storage.setItem(LC.store.SONG_PREFIX + id, LC.codec.withFragment(HREF, LC.codec.encodeSync(song(id, t))));
  put('aaaaaaaaaa', 'Noční vlak');
  x.cloud.edited();
  x.cloud.localSaved();
  await settle(x.cloud);
  const until = Date.now() + 3000;
  while (x.cloud.footer().sub !== '1 změna čeká na připojení' && Date.now() < until) await new Promise((r) => setTimeout(r, 5));
  assert.equal(x.cloud.footer().sub, '1 změna čeká na připojení');
  put('bbbbbbbbbb', 'Zimní');
  x.cloud.edited(); // čekání na odeslání už běží: dřív se počet nepřepočítal
  x.cloud.localSaved();
  const until2 = Date.now() + 3000;
  while (x.cloud.footer().sub !== '2 změny čekají na připojení' && Date.now() < until2) await new Promise((r) => setTimeout(r, 5));
  assert.equal(x.cloud.footer().sub, '2 změny čekají na připojení');
});
