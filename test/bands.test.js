'use strict';
// Knihovny kapel v UI (src/bands.js, UX kapela-repo krok B): texty stavů a lišt, řadič synchronizace
// knihovny kapely nad falešným GitHubem se dvěma členy na jednom repu (tech kapela-repo kap. 6) –
// Odpojit a odhlášení nic nemažou v repu, Smazat smaže jen v repu dané knihovny, Vrátit před odesláním
// i po něm, úprava jiného člena vyhraje nad smazáním, člen jen pro čtení.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { LC, fromText } = require('./helpers.js');
require('../src/ghui.js');
require('../src/bands.js');
const { FakeGitHub } = require('./fake-github.js');

const B = LC.bands;
const A = LC.auth;
const ORIGIN = 'https://lyricon.example';
const GH = { clientId: 'Iv1.testlyricon0000', appSlug: 'lyricon-test', appName: 'Lyricon Test (falešná)', origins: [ORIGIN] };
const SECRET = 'falesny-secret-' + crypto.randomBytes(8).toString('hex');
const BAND = 'tomas-pise/kapela-pisne';
const MINE = 'tomas-pise/lyricon-texty';
const HREF = ORIGIN + '/';
const SONG = LC.store.SONG_PREFIX;

function memStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    key: (i) => [...m.keys()][i] ?? null,
    get length() {
      return m.size;
    },
    map: m,
  };
}

/** Falešný GitHub s přihlašovací službou v procesu: Tomáš (vlastník repa kapely) a Jana (spolupracovnice). */
async function world(opts = {}) {
  const { handle } = await import('../server/github-auth.mjs');
  const fake = new FakeGitHub();
  fake.clientId = GH.clientId;
  fake.clientSecret = SECRET;
  fake.addRepo(MINE);
  fake.addRepo(BAND, { private: true });
  fake.put(BAND, 'README.md', '# Kapela');
  fake.addUser('tomas-pise');
  fake.addUser('jana-zpiva');
  const inst = fake.addInstallation('tomas-pise', [MINE, BAND]);
  fake.addCollaborator(BAND, 'jana-zpiva', { push: opts.janaPush !== false });
  const fetch = (url, init = {}) => {
    if (!String(url).startsWith(ORIGIN)) return fake.fetch(url, init);
    const req = new Request(url, { ...init, headers: { ...(init.headers || {}), Origin: ORIGIN } });
    return handle(req, { GITHUB_CLIENT_SECRET: SECRET }, fake.oauthFetch);
  };
  return { fake, fetch, inst };
}

/** Prohlížeč člena kapely: přihlášení přes GitHub App, knihovna kapely, řadič. */
async function member(w, login) {
  const storage = memStorage();
  const session = memStorage();
  const url = new URL(await A.begin({ session, config: GH, origin: ORIGIN, back: '' }));
  const code = w.fake.authorize(login, Object.fromEntries(url.searchParams));
  A.saveApp(storage, await A.finish({ session, storage, config: GH, origin: ORIGIN, ret: { code, state: url.searchParams.get('state') }, fetch: w.fetch }));
  A.setUser(storage, login);
  const r = w.fake.repos.get(BAND);
  const out = LC.libs.add(storage, { name: 'Modrá louka', kind: 'github', owner: 'tomas-pise', repo: 'kapela-pisne', rid: r.id, inst: w.inst, etag: null, at: 0 });
  assert.ok(out.ok);
  /** @type {string[]} */
  const toasts = [];
  const bands = B.create({
    storage, fetch: w.fetch, online: () => true, getHref: () => HREF, flush: async () => {},
    localIds: () => new Set([...storage.map.keys()].filter((k) => k.startsWith(SONG)).map((k) => k.slice(SONG.length))),
    toast: (t) => toasts.push(t), onSynced: () => {}, onChange: () => {},
    config: { github: GH }, origin: ORIGIN, protocol: 'https:',
    // Bez časovačů: synchronizace jen ručně (syncNow), odeslání po klidu se v testu nespouští.
    setTimer: () => 0, clearTimer: () => {},
    titleOf: (id) => title(storage, id),
  });
  return { storage, bands, L: out.lib.L, toasts };
}

/** Uloží píseň do knihovny (L) nebo do Moje písně (""). @returns {string} id */
function write(storage, L, t, text) {
  const { song } = fromText(text, t);
  song.id = LC.util.newSongId((x) => storage.getItem(SONG + x) !== null);
  if (L) LC.libs.setIn(storage, song.id, L);
  storage.setItem(SONG + song.id, LC.codec.withFragment(HREF, LC.codec.encodeSync(song)));
  titles.set(song.id, t);
  return song.id;
}

/** Názvy písní podle id (zapisuje write a test úprav). */
const titles = new Map();

/** @returns {Promise<any>} */
async function read(storage, id) {
  const url = storage.getItem(SONG + id);
  return url ? (await LC.codec.decode(url)).song : null;
}

function title(_storage, id) {
  return titles.get(id) || '';
}

/** Soubory písní v repu (bez README). */
function files(fake, full) {
  const repo = fake.repos.get(full);
  const branch = repo.branches.get(repo.defaultBranch);
  return [...branch.keys()].filter((p) => p.endsWith('.lyricon'));
}

const deletes = (fake) => fake.requests.filter((r) => r.method === 'DELETE');

/** Smazání v aplikaci: záznam písně pryč, smazání do fronty (jako deleteSong v app.js). */
function remove(m, id) {
  const t = title(m.storage, id);
  const url = m.storage.getItem(SONG + id);
  m.storage.removeItem(SONG + id);
  const inRepo = m.bands.markDeleted(m.L, id, t);
  return { url, inRepo, t };
}

test('stav sekce: pořadí nepřihlášeno > chyba > jen ke čtení > synchronizace > offline > čeká > uloženo', () => {
  const f = { login: 'ok', online: true, syncing: false, first: false, progress: null, error: '', transient: false, writable: true, waiting: 0, pushing: false, at: 0 };
  assert.equal(B.stateOf({ ...f, login: 'none' }).text, 'Nepřihlášeno');
  assert.equal(B.stateOf({ ...f, login: 'expired' }).text, 'Přihlas se znovu');
  assert.equal(B.stateOf({ ...f, error: 'gh-not-found' }).text, 'Bez přístupu');
  assert.deepEqual(B.stateOf({ ...f, writable: false }), { kind: 'readonly', text: 'Jen ke čtení', icon: 'warn', code: 'readonly' });
  assert.equal(B.stateOf({ ...f, syncing: true, first: true, progress: { done: 3, total: 40 } }).text, 'Načítám… 3 z 40');
  assert.equal(B.stateOf({ ...f, syncing: true }).text, 'Synchronizuji…');
  assert.equal(B.stateOf({ ...f, online: false, waiting: 2 }).text, 'Offline · 2 změny čekají');
  assert.equal(B.stateOf({ ...f, online: false, waiting: 5 }).text, 'Offline · 5 změn čeká');
  assert.equal(B.stateOf({ ...f, error: 'gh-server', transient: true }).text, 'GitHub teď neodpovídá');
  assert.equal(B.stateOf({ ...f, error: 'gh-server' }).text, 'Neukládá');
  assert.equal(B.stateOf({ ...f, pushing: true }).text, 'Uloženo v zařízení');
  assert.equal(B.stateOf({ ...f }).text, 'Zatím nesynchronizováno');
  assert.match(B.stateOf({ ...f, at: Date.now() }).text, /^Uloženo dnes \d+:\d\d$/);
});

test('texty: smazání v kapele, úprava vyhrála, člen jen pro čtení, návod pro vlastníka', () => {
  const lib = /** @type {any} */ ({ L: 'g1', name: 'Modrá louka', owner: 'tomas-pise', repo: 'kapela-pisne' });
  assert.equal(B.deletedText('Píseň o louce', 'Modrá louka'), 'Píseň „Píseň o louce“ smazána z knihovny Modrá louka – zmizí všem členům kapely.');
  assert.equal(B.keptText('Píseň o louce', 'Modrá louka'), '„Píseň o louce“ mezitím někdo z kapely upravil, takže zůstala v knihovně Modrá louka.');
  const ro = B.cardError('readonly', lib);
  assert.equal(ro && ro.title, 'Do repa tomas-pise/kapela-pisne teď nemůžeš zapisovat.');
  assert.deepEqual(ro && ro.actions, ['retry', 'disconnect']);
  assert.equal(B.repoBlock({ rid: 5, push: false }, { mineRid: null, libs: [] }), 'jen ke čtení – o zápis požádej vlastníka');
  assert.equal(B.repoBlock({ rid: 5 }, { mineRid: 5, libs: [] }), 'tady jsou Moje písně');
  assert.equal(B.repoBlock({ rid: 5 }, { mineRid: null, libs: [/** @type {any} */ ({ rid: 5, name: 'Modrá louka' })] }), 'už připojeno jako Modrá louka');
  assert.match(B.ownerMessage('jana-zpiva', 'https://github.com/apps/lyricon-test/installations/new'), /Add people → můj účet @jana-zpiva\. 2\. Povolit Lyricon pro repo kapely: https:\/\/github\.com\/apps\/lyricon-test\/installations\/new\./);
  assert.match(B.ownerMessage('', 'u'), /můj účet na GitHubu/);
  assert.equal(B.DELETE, typeof B.DELETE === 'boolean' ? B.DELETE : null, 'smazání v kapelách zapíná jediná konstanta');
});

test('falešný GitHub: spolupracovnice vidí instalaci vlastníka a repo kapely s právem zápisu', async () => {
  const w = await world({ janaPush: false });
  const jana = await member(w, 'jana-zpiva');
  const acct = LC.gh.createAccount({ fetch: w.fetch, auth: A.createAuth(jana.storage, undefined, { fetch: w.fetch, config: GH, origin: ORIGIN }) });
  const insts = await acct.installations();
  assert.deepEqual(insts.map((i) => i.id), [w.inst]);
  const repos = await acct.repos(w.inst);
  // Repo Moje písně Tomáše Jana nevidí, repo kapely jen pro čtení.
  assert.deepEqual(repos.map((r) => r.owner + '/' + r.repo + ':' + r.push), [BAND + ':false']);
});

test('dva členové na jednom repu: nová píseň projde k druhému, souběžná přidání se nepřepíšou', async () => {
  const w = await world();
  const tomas = await member(w, 'tomas-pise');
  const jana = await member(w, 'jana-zpiva');
  const a = write(tomas.storage, tomas.L, 'Píseň o louce', 'Za vodou louka');
  const mine = write(tomas.storage, '', 'Jen moje', 'Nikomu to neříkej');
  const r1 = await tomas.bands.syncAll();
  assert.equal(r1[0] && r1[0].res.error, null);
  assert.equal(files(w.fake, BAND).length, 1, 'v repu kapely jen píseň kapely');
  assert.ok(!files(w.fake, BAND).some((p) => p.includes(mine)), 'Moje písně do repa kapely nejdou');
  const b = write(jana.storage, jana.L, 'Jarní', 'Tráva roste');
  await jana.bands.syncAll();
  assert.ok((await read(jana.storage, a)), 'Jana má Tomášovu píseň');
  assert.equal(LC.libs.libOf(jana.storage, a), jana.L);
  await tomas.bands.syncAll();
  assert.ok((await read(tomas.storage, b)), 'Tomáš má Janinu píseň');
  assert.equal(files(w.fake, BAND).length, 2);
  assert.equal(tomas.bands.state(tomas.L)?.kind, 'ok');
  assert.equal(deletes(w.fake).length, 0);
});

test('Odpojit nepošle DELETE: zmizí jen místní kopie, písně, příslušnost a záznamy knihovny', async () => {
  const w = await world();
  const tomas = await member(w, 'tomas-pise');
  const a = write(tomas.storage, tomas.L, 'Píseň o louce', 'Za vodou louka');
  const mine = write(tomas.storage, '', 'Jen moje', 'Nikomu to neříkej');
  await tomas.bands.syncAll();
  await tomas.bands.disconnect(tomas.L);
  assert.equal(deletes(w.fake).length, 0);
  assert.equal(files(w.fake, BAND).length, 1, 'v repu píseň zůstala');
  assert.equal((await read(tomas.storage, a)), null);
  assert.ok((await read(tomas.storage, mine)), 'Moje písně zůstaly');
  const left = [...tomas.storage.map.keys()].filter((k) => k.startsWith(LC.libs.IN_PREFIX) || k.startsWith('lyricon:sync@'));
  assert.deepEqual(left, []);
  assert.deepEqual(LC.libs.list(tomas.storage), []);
  assert.deepEqual(tomas.toasts.slice(-1), ['Knihovna Modrá louka je odpojená.']);
});

test('Odhlásit (i se smazáním písní ze zařízení) nepošle DELETE; po přihlášení se písně stáhnou znovu', async () => {
  const w = await world();
  const tomas = await member(w, 'tomas-pise');
  const a = write(tomas.storage, tomas.L, 'Píseň o louce', 'Za vodou louka');
  await tomas.bands.syncAll();
  // Odhlášení bez smazání: knihovna zůstane s frontou, stav Nepřihlášeno, synchronizace nic nepošle.
  const saved = tomas.storage.getItem(A.KEY);
  A.forget(tomas.storage);
  tomas.bands.relogin();
  assert.equal(tomas.bands.state(tomas.L)?.text, 'Nepřihlášeno');
  const before = w.fake.requests.length;
  await tomas.bands.syncAll();
  assert.equal(w.fake.requests.length, before, 'bez přihlášení žádný požadavek');
  // „Smazat písně i z tohoto zařízení“: místní kopie pryč, knihovna připojená.
  await tomas.bands.wipeAll();
  assert.equal((await read(tomas.storage, a)), null);
  assert.equal(LC.libs.list(tomas.storage).length, 1);
  assert.equal(deletes(w.fake).length, 0);
  // Nové přihlášení: písně se stáhnou z repa, nic se nemaže.
  tomas.storage.setItem(A.KEY, /** @type {string} */ (saved));
  tomas.bands.relogin();
  await tomas.bands.syncAll();
  assert.ok((await read(tomas.storage, a)));
  assert.equal(deletes(w.fake).length, 0);
  assert.equal(files(w.fake, BAND).length, 1);
});

test('čekající změny kapely se počítají i bez přihlášení a s vlastním tokenem (odhlášení z Disku je hlásí)', async () => {
  const w = await world();
  const tomas = await member(w, 'tomas-pise');
  const a = write(tomas.storage, tomas.L, 'Píseň o louce', 'Za vodou louka');
  const b = write(tomas.storage, tomas.L, 'Druhá', 'Druhý řádek');
  await tomas.bands.syncAll();
  assert.deepEqual(await tomas.bands.pendingAll(), [{ name: 'Modrá louka', n: 0 }]);
  A.forget(tomas.storage);
  tomas.bands.relogin();
  assert.equal(tomas.bands.state(tomas.L)?.text, 'Nepřihlášeno');
  // Úprava písně kapely bez přihlášení: uloží se na později.
  const { song } = fromText('Za vodou louka\nA ještě řádek', 'Píseň o louce');
  song.id = a;
  tomas.storage.setItem(SONG + a, LC.codec.withFragment(HREF, LC.codec.encodeSync(song)));
  assert.deepEqual(await tomas.bands.pendingAll(), [{ name: 'Modrá louka', n: 1 }], 'Nepřihlášeno: upravená píseň čeká');
  remove(tomas, b);
  assert.deepEqual(await tomas.bands.pendingAll(), [{ name: 'Modrá louka', n: 2 }], 'i smazání čeká');
  // Vlastní token: knihovny kapel se nesynchronizují (jen GitHub App), počet je stejný.
  A.savePat(tomas.storage, 'github_pat_11BANDTOKEN000000000000000000');
  tomas.bands.relogin();
  assert.deepEqual(await tomas.bands.pendingAll(), [{ name: 'Modrá louka', n: 2 }], 'vlastní token');
});

test('Smazat v kapele: DELETE jen do repa té knihovny, commit „lyricon: smazáno – …“, druhému členovi píseň zmizí', async () => {
  const w = await world();
  const tomas = await member(w, 'tomas-pise');
  const jana = await member(w, 'jana-zpiva');
  const a = write(tomas.storage, tomas.L, 'Píseň o louce', 'Za vodou louka');
  await tomas.bands.syncAll();
  await jana.bands.syncAll();
  assert.ok((await read(jana.storage, a)));
  const del = remove(tomas, a);
  assert.equal(del.inRepo, true);
  await tomas.bands.syncAll();
  const sent = deletes(w.fake);
  assert.equal(sent.length, 1);
  assert.match(sent[0].path, new RegExp('^/repos/' + BAND + '/contents/'));
  assert.ok(w.fake.commits.some((c) => c.repo === BAND && c.op === 'remove' && c.message === 'lyricon: smazáno – Píseň o louce'));
  assert.equal(files(w.fake, BAND).length, 0);
  assert.equal(files(w.fake, MINE).length, 0, 'repo Moje písně beze změny');
  await jana.bands.syncAll();
  assert.equal((await read(jana.storage, a)), null);
  assert.equal(LC.libs.libOf(jana.storage, a), '', 'příslušnost uklizená');
});

test('Vrátit před odesláním smazání: nic se nesmaže', async () => {
  const w = await world();
  const tomas = await member(w, 'tomas-pise');
  const a = write(tomas.storage, tomas.L, 'Píseň o louce', 'Za vodou louka');
  await tomas.bands.syncAll();
  const del = remove(tomas, a);
  tomas.storage.setItem(SONG + a, /** @type {string} */ (del.url));
  tomas.bands.unmarkDeleted(tomas.L, a);
  await tomas.bands.syncAll();
  assert.equal(deletes(w.fake).length, 0);
  assert.equal(files(w.fake, BAND).length, 1);
  assert.ok((await read(tomas.storage, a)));
});

test('Vrátit po odeslání smazání: píseň se do repa zapíše znovu', async () => {
  const w = await world();
  const tomas = await member(w, 'tomas-pise');
  const jana = await member(w, 'jana-zpiva');
  const a = write(tomas.storage, tomas.L, 'Píseň o louce', 'Za vodou louka');
  await tomas.bands.syncAll();
  const del = remove(tomas, a);
  await tomas.bands.syncAll();
  assert.equal(files(w.fake, BAND).length, 0);
  // Po odeslání synchronizace uklidila i příslušnost; Vrátit ji zapíše znovu (deleteSong v app.js).
  assert.equal(LC.libs.libOf(tomas.storage, a), '');
  LC.libs.setIn(tomas.storage, a, tomas.L);
  tomas.storage.setItem(SONG + a, /** @type {string} */ (del.url));
  tomas.bands.unmarkDeleted(tomas.L, a);
  await tomas.bands.syncAll();
  assert.equal(files(w.fake, BAND).length, 1, 'píseň je zpátky v repu');
  await jana.bands.syncAll();
  assert.equal((await read(jana.storage, a))?.t, 'Píseň o louce');
});

test('úprava jiným členem vyhraje nad smazáním: píseň se vrátí a lišta to řekne', async () => {
  const w = await world();
  const tomas = await member(w, 'tomas-pise');
  const jana = await member(w, 'jana-zpiva');
  const a = write(tomas.storage, tomas.L, 'Píseň o louce', 'Za vodou louka');
  await tomas.bands.syncAll();
  await jana.bands.syncAll();
  remove(tomas, a);
  // Jana mezitím píseň upraví a odešle.
  const s = await read(jana.storage, a);
  const next = LC.ops.apply(s, { type: 'setTitle', t: 'Píseň o louce (nová sloka)' }).song;
  jana.storage.setItem(SONG + a, LC.codec.withFragment(HREF, LC.codec.encodeSync(next)));
  titles.set(a, next.t);
  await jana.bands.syncAll();
  const out = await tomas.bands.syncAll();
  assert.deepEqual(out[0] && out[0].res.restored, [a]);
  assert.equal(deletes(w.fake).length, 0);
  assert.equal((await read(tomas.storage, a))?.t, 'Píseň o louce (nová sloka)');
  assert.deepEqual(tomas.toasts.slice(-1), ['„Píseň o louce (nová sloka)“ mezitím někdo z kapely upravil, takže zůstala v knihovně Modrá louka.']);
});

test('člen jen pro čtení: změna se neodešle, knihovna Jen ke čtení s kartou podle UX', async () => {
  const w = await world({ janaPush: false });
  const jana = await member(w, 'jana-zpiva');
  write(jana.storage, jana.L, 'Jarní', 'Tráva roste');
  await jana.bands.syncAll();
  assert.equal(files(w.fake, BAND).length, 0);
  assert.equal(LC.libs.get(jana.storage, jana.L)?.writable, false);
  const st = jana.bands.state(jana.L);
  assert.equal(st && st.text, 'Jen ke čtení');
  assert.match(jana.toasts.join('\n'), /Modrá louka: Do repa tomas-pise\/kapela-pisne teď nemůžeš zapisovat\./);
  assert.equal(jana.bands.worst()?.kind, 'error');
});
