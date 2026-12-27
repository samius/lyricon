'use strict';
// v1.1 krok 4: automatická synchronizace v aplikaci (src/ghui.js, tech 3.2): odeslání 15 s po poslední
// úpravě, nejpozději 3 min při souvislém psaní, stahování každé 2 min jen ve viditelné kartě, lišty
// po automatickém průchodu (chyba jen jednou, GitHub neodpovídá prvních 10 min „jako offline“),
// ukazatel stavu, průběh stahování, volitelný TXT vedle písně (gh.js writeDerived/removeDerived),
// skloňování lišt, štítek „ze zálohy“, store.drop(). Falešný GitHub (test/fake-github.js), falešné hodiny.
const test = require('node:test');
const assert = require('node:assert/strict');
const { LC, fromText } = require('./helpers.js');
require('../src/ghui.js');
const { FakeGitHub } = require('./fake-github.js');

const TOKEN = 'github_pat_11TOMASAUTOTEST00000000000000000';
const FULL = 'tomas-pise/lyricon-texty';
const HREF = 'file:///home/x/lyricon/index.html';
const SONG = LC.store.SONG_PREFIX;
const UI = LC.ghui;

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

/** Falešné hodiny: setTimer/clearTimer/now, advance(ms) spustí, co dozrálo. */
function clock() {
  let t = 1_000_000;
  let id = 0;
  /** @type {Map<number, { at: number, fn: () => void }>} */
  const timers = new Map();
  return {
    now: () => t,
    setTimer: (fn, ms) => {
      timers.set(++id, { at: t + ms, fn });
      return id;
    },
    clearTimer: (k) => timers.delete(k),
    /** Čekající časovače (ms do spuštění). */
    pending: () => [...timers.values()].map((x) => x.at - t).sort((a, b) => a - b),
    async advance(ms) {
      const end = t + ms;
      for (;;) {
        const next = [...timers.entries()].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        timers.delete(next[0]);
        t = next[1].at;
        next[1].fn();
        await settle();
      }
      t = end;
      await settle();
    },
  };
}

/** Nech doběhnout sliby (falešný fetch je asynchronní, ale bez skutečného čekání). */
/** @type {{ syncing: boolean } | null} Právě testovaná instance (settle počká, až průchod doběhne). */
let active = null;

/** Počká, až patička ukáže čekaný text (počet změn se počítá asynchronně). */
async function footerIs(cloud, text) {
  const until = Date.now() + 5000;
  while (cloud.footer().sub !== text && Date.now() < until) await new Promise((r) => setTimeout(r, 5));
  return cloud.footer().sub;
}

async function settle() {
  for (let i = 0; i < 200; i++) await new Promise((r) => setImmediate(r));
  // SHA-1 (crypto.subtle) běží mimo hlavní vlákno: pod zátěží může průchod trvat déle než 200 kol.
  const until = Date.now() + 5000;
  while (active && active.syncing && Date.now() < until) await new Promise((r) => setTimeout(r, 1));
  for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r));
}

function song(id, t, text = 'první řádek') {
  return { ...fromText(text, t).song, id };
}

function put(storage, s) {
  storage.setItem(SONG + s.id, LC.codec.withFragment(HREF, LC.codec.encodeSync(s)));
}

async function setup(opts = {}) {
  const fake = new FakeGitHub();
  fake.addRepo(FULL);
  fake.addToken(TOKEN, [FULL]);
  const storage = memStorage();
  const [owner, repo] = FULL.split('/');
  const gh = LC.gh.createGitHub({ fetch: fake.fetch, auth: LC.auth.createAuth(storage, TOKEN), owner, repo, dir: 'lyricon' });
  const info = await gh.check();
  LC.auth.savePat(storage, TOKEN);
  LC.gh.writeConfig(storage, { p: 'github', owner, repo, branch: '', dir: 'lyricon', rid: info.rid, etag: null, at: 0, via: 'pat', txt: opts.txt ? 1 : 0 });
  const c = clock();
  const toasts = [];
  const state = { online: true, visible: true, open: null, busy: false, changes: 0 };
  const cloud = UI.create({
    storage, fetch: fake.fetch, protocol: 'file:', online: () => state.online, visible: () => state.visible,
    getHref: () => HREF, locks: { request: (name, o, cb) => cb(state.busy ? null : {}) }, flush: async () => {}, localIds: () => new Set(), songCount: () => 0,
    requestPersist: () => {}, toast: (text, actions = []) => toasts.push({ text, actions: actions.map((a) => a.label) }),
    onSynced: () => {}, onChange: () => state.changes++, deleteAllSongs: async () => {}, openDialog: () => {},
    openSong: () => {}, openId: () => state.open, txt: (s) => LC.text.toTxt(s),
    now: c.now, setTimer: c.setTimer, clearTimer: c.clearTimer,
  });
  active = cloud;
  return { fake, storage, cloud, clock: c, toasts, state };
}

const songWrites = (fake) => fake.commits.filter((x) => x.op === 'write' && x.path.includes('/songs/')).length;

test('odeslání 15 s po poslední úpravě; další úprava čekání posune', async () => {
  const { fake, storage, cloud, clock: c } = await setup();
  put(storage, song('aaaaaaaaaa', 'Noční vlak'));
  cloud.edited();
  assert.equal(cloud.status().kind, 'waiting');
  await c.advance(10_000);
  cloud.edited();
  await c.advance(14_000);
  assert.equal(songWrites(fake), 0, 'ještě se čeká na klid');
  await c.advance(1_000);
  assert.equal(songWrites(fake), 1);
  assert.equal(cloud.status().kind, 'ok');
  assert.equal(cloud.status().text, 'Uloženo ☁✓');
});

test('souvislé psaní: odeslání nejpozději 3 min po první neodeslané úpravě', async () => {
  const { fake, storage, cloud, clock: c } = await setup();
  let n = 0;
  put(storage, song('aaaaaaaaaa', 'Noční vlak', 'řádek ' + n));
  cloud.edited();
  for (let i = 0; i < 17; i++) {
    await c.advance(10_000);
    put(storage, song('aaaaaaaaaa', 'Noční vlak', 'řádek ' + ++n));
    cloud.edited();
  }
  // 170 s od první úpravy: zbývá 10 s do 3 min, ne celých 15 s klidu.
  assert.equal(songWrites(fake), 0);
  assert.equal(c.pending()[0], 10_000);
  await c.advance(10_000);
  assert.equal(songWrites(fake), 1);
});

test('stahování každé 2 min jen ve viditelné kartě; čekající odeslání ho nahradí', async () => {
  const { fake, cloud, clock: c, state } = await setup();
  const lists = () => fake.requests.filter((r) => r.method === 'GET' && /\/contents\/lyricon\/songs/.test(r.path)).length;
  state.visible = false;
  await c.advance(UI.PULL_MS);
  assert.equal(lists(), 0, 'neviditelná karta nestahuje');
  state.visible = true;
  await c.advance(UI.PULL_MS);
  assert.equal(lists(), 1);
  cloud.edited();
  await c.advance(UI.PULL_MS - 1);
  assert.equal(lists(), 2, 'jen odeslání po 15 s (to zároveň stáhne), žádné stahování navíc');
});

test('automatika: stažené změny tiše, kopie ze souběhu lištou se Zobrazit (ne u otevřené písně)', async () => {
  const { fake, storage, cloud, toasts, state } = await setup();
  put(storage, song('aaaaaaaaaa', 'Noční vlak'));
  await cloud.syncNow({ quiet: true });
  // Jiné zařízení: nová píseň a změna Nočního vlaku; tady mezitím jiná změna stejné písně.
  fake.put(FULL, 'lyricon/songs/bbbbbbbbbb.lyricon', LC.sync.fileText(song('bbbbbbbbbb', 'Jarní')));
  fake.put(FULL, 'lyricon/songs/aaaaaaaaaa.lyricon', LC.sync.fileText(song('aaaaaaaaaa', 'Noční vlak', 'z telefonu')));
  await cloud.pull();
  await settle();
  assert.equal(toasts.length, 0, 'stažení je tiché');
  fake.put(FULL, 'lyricon/songs/aaaaaaaaaa.lyricon', LC.sync.fileText(song('aaaaaaaaaa', 'Noční vlak', 'z telefonu 2')));
  put(storage, song('aaaaaaaaaa', 'Noční vlak', 'z počítače'));
  state.open = 'aaaaaaaaaa';
  await cloud.pull();
  await settle();
  assert.equal(toasts.length, 0, 'kopii otevřené písně hlásí aplikace lištou nahoře');
  fake.put(FULL, 'lyricon/songs/aaaaaaaaaa.lyricon', LC.sync.fileText(song('aaaaaaaaaa', 'Noční vlak', 'z telefonu 3')));
  put(storage, song('aaaaaaaaaa', 'Noční vlak', 'z počítače 2'));
  state.open = null;
  await cloud.pull();
  await settle();
  assert.deepEqual(toasts, [{ text: '1 píseň se změnila na dvou zařízeních – máš obě verze.', actions: ['Zobrazit'] }]);
});

test('automatika: chyba tokenu lištou jen jednou; GitHub neodpovídá prvních 10 min jako offline, pak ⚠', async () => {
  const { fake, cloud, toasts, clock: c } = await setup();
  fake.failing = 100;
  await cloud.pull();
  await settle();
  assert.equal(toasts.length, 0);
  assert.equal(cloud.status().kind, 'offline');
  assert.equal(cloud.footer().error, false);
  await c.advance(UI.TRANSIENT_MS);
  assert.equal(cloud.status().kind, 'error');
  assert.equal(cloud.status().text, '⚠ GitHub neukládá');
  assert.equal(toasts.length, 1);
  assert.match(toasts[0].text, /^GitHub teď neodpovídá\./);
  fake.failing = 0;
  await c.advance(UI.PULL_MS);
  assert.equal(cloud.status().kind, 'ok');
  fake.tokens.delete(TOKEN);
  await cloud.pull();
  await settle();
  await c.advance(UI.PULL_MS);
  assert.equal(toasts.filter((x) => /token přestal fungovat/.test(x.text)).length, 1, 'lišta jen při vzniku chyby');
  assert.deepEqual(toasts.at(-1).actions, ['Vyměnit token']);
  assert.equal(cloud.status().kind, 'error');
});

test('offline: ukazatel offline, automatika nic nezkouší; Synchronizovat teď počká na běžící průchod', async () => {
  const { fake, cloud, state } = await setup();
  state.online = false;
  const before = fake.requests.length;
  assert.equal(await cloud.pull(), undefined);
  await settle();
  assert.equal(fake.requests.length, before);
  assert.equal(cloud.status().kind, 'offline');
  assert.equal(cloud.status().text, 'Uloženo v zařízení · offline');
  state.online = true;
  const a = cloud.syncNow({ quiet: true });
  const b = cloud.syncNow({ quiet: true });
  const [ra, rb] = await Promise.all([a, b]);
  assert.ok(ra && rb && ra.res !== rb.res, 'dva ruční průchody po sobě, žádný se nezahodí');
});

test('průběh stahování: onProgress 0 z N … N z N (jen soubory, které se liší od záznamu)', async () => {
  const fake = new FakeGitHub();
  fake.addRepo(FULL);
  fake.addToken(TOKEN, [FULL]);
  for (const id of ['aaaaaaaaaa', 'bbbbbbbbbb', 'cccccccccc']) fake.put(FULL, 'lyricon/songs/' + id + '.lyricon', LC.sync.fileText(song(id, 'P ' + id)));
  const storage = memStorage();
  const gh = LC.gh.createGitHub({ fetch: fake.fetch, auth: LC.auth.createAuth(storage, TOKEN), owner: 'tomas-pise', repo: 'lyricon-texty', dir: 'lyricon' });
  await gh.check();
  put(storage, song('dddddddddd', 'Místní'));
  const seen = [];
  const r = await LC.sync.createSync({ storage, provider: gh, getHref: () => HREF }).run({ onProgress: (d, t) => seen.push(d + '/' + t) });
  assert.equal(r.downloaded.length, 3);
  assert.deepEqual(seen, ['0/3', '1/3', '2/3', '3/3']);
});

test('TXT vedle písně: zapnutý = txt/<id>.txt při odeslání, jen při změně, smaže se s písní; vypnutý = nic', async () => {
  const { fake, storage, cloud } = await setup({ txt: true });
  put(storage, song('aaaaaaaaaa', 'Noční vlak', 'Na nádraží svítí lampa'));
  await cloud.syncNow({ quiet: true });
  assert.equal(fake.text(FULL, 'lyricon/txt/aaaaaaaaaa.txt'), 'Noční vlak\n\n[Sloka 1]\nNa nádraží svítí lampa\n');
  const txtWrites = () => fake.commits.filter((x) => x.path.endsWith('.txt')).length;
  assert.equal(txtWrites(), 1);
  // Změna, která TXT nemění (vzkaz k písni): commit písně, TXT ne.
  const s = song('aaaaaaaaaa', 'Noční vlak', 'Na nádraží svítí lampa');
  put(storage, { ...s, n: 'vzkaz' });
  await cloud.syncNow({ quiet: true });
  assert.equal(songWrites(fake), 2);
  assert.equal(txtWrites(), 1);
  storage.removeItem(SONG + 'aaaaaaaaaa');
  cloud.markDeleted('aaaaaaaaaa', 'Noční vlak');
  await cloud.syncNow({ quiet: true });
  assert.equal(fake.text(FULL, 'lyricon/txt/aaaaaaaaaa.txt'), undefined);
  assert.equal(fake.text(FULL, 'lyricon/songs/aaaaaaaaaa.lyricon'), undefined);

  const off = await setup();
  put(off.storage, song('bbbbbbbbbb', 'Jarní'));
  await off.cloud.syncNow({ quiet: true });
  assert.ok(![...off.fake.files(FULL).keys()].some((p) => p.includes('/txt/')));
});

test('gh.writeDerived/removeDerived: stejný obsah bez commitu, souběh s jiným zařízením se jednou zopakuje, cesta jen uvnitř složky', async () => {
  const fake = new FakeGitHub();
  fake.addRepo(FULL);
  fake.addToken(TOKEN, [FULL]);
  const st = memStorage();
  const gh = LC.gh.createGitHub({ fetch: fake.fetch, auth: LC.auth.createAuth(st, TOKEN), owner: 'tomas-pise', repo: 'lyricon-texty', dir: 'lyricon' });
  await gh.writeDerived('txt/aaaaaaaaaa.txt', 'Ahoj\n', 'lyricon: A');
  const n = fake.commits.length;
  await gh.writeDerived('txt/aaaaaaaaaa.txt', 'Ahoj\n', 'lyricon: A');
  assert.equal(fake.commits.length, n, 'stejný obsah = žádný commit');
  // Jiné zařízení zapíše mezi zjištěním sha a zápisem.
  let once = true;
  fake.hooks.push(({ method }) => {
    if (method === 'GET' && once) {
      once = false;
      fake.put(FULL, 'lyricon/txt/aaaaaaaaaa.txt', 'Cizí\n');
    }
  });
  await gh.writeDerived('txt/aaaaaaaaaa.txt', 'Nové\n', 'lyricon: A');
  assert.equal(fake.text(FULL, 'lyricon/txt/aaaaaaaaaa.txt'), 'Nové\n');
  await gh.removeDerived('txt/aaaaaaaaaa.txt', 'lyricon: smazáno');
  assert.equal(fake.text(FULL, 'lyricon/txt/aaaaaaaaaa.txt'), undefined);
  await gh.removeDerived('txt/aaaaaaaaaa.txt', 'lyricon: smazáno');
  for (const bad of ['../x.txt', 'txt/../../x.txt', '/x.txt', 'a/b/c.txt']) {
    await assert.rejects(gh.writeDerived(bad, 'x', 'm'), /gh-server/, bad);
  }
  assert.equal(await LC.gh.blobSha('Ahoj\n'), require('./fake-github.js').blobSha('Ahoj\n'));
});

test('jiná karta synchronizuje (busy, Web Locks): automatika nesmaže známou chybu, ruční ohlásí „už běží v jiné kartě“', async () => {
  const { fake, cloud, toasts, state } = await setup();
  fake.tokens.delete(TOKEN);
  await cloud.pull();
  await settle();
  const st = cloud.status();
  assert.equal(st.kind, 'error');
  state.busy = true;
  await cloud.pull();
  await settle();
  assert.deepEqual(cloud.status(), st);
  assert.equal(toasts.length, 1);
  await cloud.syncNow();
  assert.match(toasts.at(-1).text, /^Synchronizace už běží v jiné kartě\./);
});

test('skloňování lišt: smazané jinde zůstaly / smazané se vrátily (1, 2–4, 5+); autoSummary vynechá otevřenou píseň', () => {
  assert.equal(UI.keptText(1), '1 píseň byla smazána na jiném zařízení, ale tady se mezitím změnila, takže zůstala.');
  assert.equal(UI.keptText(3), '3 písně smazané jinde tu zůstaly, protože se tady změnily.');
  assert.equal(UI.keptText(5), '5 písní smazaných jinde tu zůstalo, protože se tady změnily.');
  assert.equal(UI.restoredText(1), '1 smazaná píseň se vrátila – na jiném zařízení se mezitím změnila.');
  assert.equal(UI.restoredText(2), '2 smazané písně se vrátily – na jiném zařízení se mezitím změnily.');
  assert.equal(UI.restoredText(7), '7 smazaných písní se vrátilo – na jiném zařízení se mezitím změnily.');
  const base = { copies: [], deletedLocal: [], kept: [], restored: [] };
  assert.equal(UI.autoSummary(/** @type {any} */ ({ ...base, downloaded: ['x'] }), null), null);
  assert.equal(UI.autoSummary(/** @type {any} */ ({ ...base, copies: [{ id: 'k', from: 'o' }], deletedLocal: ['o'] }), 'o'), null);
  assert.deepEqual(UI.autoSummary(/** @type {any} */ ({ ...base, deletedLocal: ['a', 'b'], restored: ['r'] }), 'o'),
    { text: '2 písně byly smazány na jiném zařízení. 1 smazaná píseň se vrátila – na jiném zařízení se mezitím změnila.', show: 'r' });
});

test('štítek „ze zálohy“ pod názvem: přípona se oddělí, jiný název zůstane', () => {
  assert.deepEqual(LC.backup.splitTitle('Zimní (ze zálohy 26. 12.)'), { base: 'Zimní', label: 'ze zálohy 26. 12.' });
  assert.equal(LC.backup.splitTitle('Zimní (souběžná úprava 26. 12.)'), null);
  assert.equal(LC.backup.splitTitle(' (ze zálohy 26. 12.)'.trim()), null);
  assert.equal(LC.backup.splitTitle(LC.backup.copyTitle('Noční vlak', new Date(2026, 0, 5).getTime())).label, 'ze zálohy 5. 1.');
});

test('store.drop(): neuložený stav ani pozdě doběhlý zápis smazanou píseň nevrátí', async () => {
  const storage = memStorage();
  const timers = [];
  const store = LC.store.createStore({
    storage, getHref: () => HREF, replaceUrl: () => {},
    setTimer: (fn) => (timers.push(fn), timers.length), clearTimer: () => {},
  });
  const s = song('aaaaaaaaaa', 'Noční vlak');
  await store.save(s);
  const p = store.flush();
  store.schedule({ ...s, t: 'Noční vlak 2' });
  const writing = store.flush();
  storage.removeItem(SONG + s.id);
  store.drop();
  await p;
  await writing;
  store.flushSync();
  assert.equal(storage.getItem(SONG + s.id), null);
  assert.ok(store.idle);
});

test('úhoz nepřekresluje: onChange jen při přechodu do „čeká na odeslání“ (review kola 1, bod 1)', async () => {
  const { cloud, state, storage } = await setup();
  put(storage, song('aaaaaaaaaa', 'Noční vlak'));
  const n = state.changes;
  cloud.edited();
  assert.equal(state.changes, n + 1);
  for (let i = 0; i < 20; i++) cloud.edited();
  assert.equal(state.changes, n + 1, 'další úhozy už nic nepřekreslují');
  assert.equal(cloud.status().kind, 'waiting');
});

test('store.contentPending: změna pohledu ne, úprava obsahu (i od AI) ano, po zápisu ne (review kola 1, bod 2)', async () => {
  const storage = memStorage();
  const timers = [];
  const store = LC.store.createStore({
    storage, getHref: () => HREF, replaceUrl: () => {},
    setTimer: (fn) => (timers.push(fn), timers.length), clearTimer: () => {},
  });
  const s = song('aaaaaaaaaa', 'Noční vlak');
  await store.save(s);
  assert.equal(store.contentPending, false);
  store.schedule({ ...s, ui: { ...s.ui, v: 'r' } }, { ui: true });
  assert.equal(store.idle, false);
  assert.equal(store.contentPending, false, 'jen pohled: smí se zahodit');
  store.schedule({ ...s, t: 'Noční vlak (AI)' });
  store.schedule({ ...s, t: 'Noční vlak (AI)', ui: { ...s.ui, v: 'e' } }, { ui: true });
  assert.equal(store.contentPending, true, 'úprava obsahu čeká, i když po ní přišla změna pohledu');
  await store.flush();
  assert.equal(store.contentPending, false);
  assert.equal(store.idle, true);
  store.schedule({ ...s, t: 'Zase' });
  store.drop();
  assert.equal(store.contentPending, false, 'drop = nic nečeká');
});

test('chyba TXT (převod i zápis) neskryje chybu písně ani nezastaví odeslání (review kola 1, body 3 a 5)', async () => {
  const fake = new FakeGitHub();
  fake.addRepo(FULL);
  fake.addToken(TOKEN, [FULL]);
  const storage = memStorage();
  const fetch = (url, init) => {
    // Zápis TXT selže a zároveň přestane platit token: další zápis písně musí ohlásit gh-auth.
    if (/\/txt\//.test(decodeURIComponent(String(url))) && init && init.method === 'PUT') {
      fake.tokens.delete(TOKEN);
      return Promise.resolve(new Response('{"message":"Server Error"}', { status: 502, headers: { 'content-type': 'application/json' } }));
    }
    return fake.fetch(url, init);
  };
  const gh = LC.gh.createGitHub({ fetch, auth: LC.auth.createAuth(storage, TOKEN), owner: 'tomas-pise', repo: 'lyricon-texty', dir: 'lyricon' });
  await gh.check();
  put(storage, song('aaaaaaaaaa', 'První'));
  put(storage, song('bbbbbbbbbb', 'Druhá'));
  // Převod na TXT hodí výjimku: písně se odešlou, chyba žádná.
  const throwing = await LC.sync.createSync({ storage, provider: gh, getHref: () => HREF, txt: () => {
    throw new Error('toTxt');
  } }).run();
  assert.equal(throwing.error, null);
  assert.equal(throwing.uploaded.length, 2);
  // Zápis TXT první písně selže (502) a token přestane platit: druhá píseň ohlásí gh-auth.
  put(storage, song('aaaaaaaaaa', 'První', 'změna'));
  put(storage, song('bbbbbbbbbb', 'Druhá', 'změna'));
  const r = await LC.sync.createSync({ storage, provider: gh, getHref: () => HREF, txt: (x) => (x ? LC.text.toTxt(x) : '') }).run();
  assert.equal(r.uploaded.length, 1);
  assert.ok(r.error, 'chyba písně se neztratí');
  assert.equal(r.error.code, 'gh-auth');
});

test('jiná karta drží synchronizaci (busy): automatika to zkusí znovu za 5 s, ne až za 2 min (review kola 1, bod 4)', async () => {
  const { fake, cloud, state, storage, clock: c } = await setup();
  put(storage, song('aaaaaaaaaa', 'Noční vlak'));
  state.busy = true;
  await cloud.pull();
  await settle();
  assert.equal(songWrites(fake), 0);
  assert.deepEqual(c.pending(), [UI.BUSY_RETRY_MS]);
  state.busy = false;
  await c.advance(UI.BUSY_RETRY_MS);
  assert.equal(songWrites(fake), 1);
  assert.deepEqual(c.pending(), [UI.PULL_MS], 'po úspěchu zase každé 2 min');
});

test('ukazatel a patička (UX kontrola kroku 4): D1 čtečka, D2 první synchronizace, D3 knihovna, D5 offline s počtem, D6 GitHub neodpovídá, D8 limit', async () => {
  const { fake, cloud, state, storage, clock: c } = await setup();
  // D2 + D3: první synchronizace (at = 0) hned „Ukládám… ☁“ a knihovna „Načítám písně z GitHubu…“.
  for (const id of ['cccccccccc', 'dddddddddd']) fake.put(FULL, 'lyricon/songs/' + id + '.lyricon', LC.sync.fileText(song(id, 'P ' + id)));
  let mid = null;
  fake.hooks.push(() => {
    mid = { status: cloud.status(), loading: cloud.loading() };
  });
  await cloud.pull();
  await settle();
  assert.equal(mid.status.kind, 'saving');
  assert.equal(mid.status.text, 'Ukládám… ☁');
  assert.match(mid.loading, /^Načítám písně z GitHubu…/);
  assert.equal(cloud.loading(), null, 'po první synchronizaci už ne');
  // D1: čekání a uloženo zní pro čtečku jinak.
  assert.equal(cloud.status().label, 'Uloženo v GitHubu');
  put(storage, song('aaaaaaaaaa', 'Noční vlak'));
  cloud.edited();
  assert.equal(cloud.status().label, 'Uloženo v zařízení, do GitHubu se odešle za chvíli');
  // D5: offline s počtem čekajících změn.
  state.online = false;
  await c.advance(UI.PUSH_IDLE_MS);
  await settle();
  assert.equal(await footerIs(cloud, '1 změna čeká na připojení'), '1 změna čeká na připojení');
  put(storage, song('eeeeeeeeee', 'Druhá'));
  put(storage, song('ffffffffff', 'Třetí'));
  cloud.refresh();
  await settle();
  assert.equal(await footerIs(cloud, '3 změny čekají na připojení'), '3 změny čekají na připojení');
  for (const id of ['g', 'h', 'i'].map((x) => x.repeat(10))) put(storage, song(id, 'Další'));
  cloud.refresh();
  await settle();
  assert.equal(await footerIs(cloud, '6 změn čeká na připojení'), '6 změn čeká na připojení');
  assert.equal(cloud.status().title, 'Změny se uloží do GitHubu po připojení k internetu.');
  // Bez čekajících změn jen „Offline“.
  state.online = true;
  await cloud.syncNow({ quiet: true });
  state.online = false;
  cloud.refresh();
  await settle();
  assert.equal(await footerIs(cloud, 'Offline'), 'Offline');
  // D6: GitHub neodpovídá (internet je) – jiný popisek.
  state.online = true;
  fake.failing = 100;
  await cloud.pull();
  await settle();
  assert.equal(cloud.status().kind, 'offline');
  assert.equal(cloud.status().title, 'GitHub teď neodpovídá. Změny se odešlou samy později.');
  assert.equal(cloud.footer().sub, 'GitHub teď neodpovídá. Změny se odešlou samy později.');
  fake.failing = 0;
  // D8: limit požadavků – aplikace to zkusí sama.
  const at = new Date(2026, 11, 26, 14, 35).getTime();
  assert.equal(UI.runError('gh-rate', { owner: 'a', repo: 'b', branch: '' }, { retryAt: at }).text, 'Zkusím to znovu v 14:35.');
});

test('autoSummary: sloučené písně se hlásí jednou větou, otevřená píseň se vynechá (hlásí ji lišta), jedna = Zobrazit', () => {
  const base = {
    busy: false, unchanged: false, error: null, downloaded: [], uploaded: [], adopted: [], copies: [], deletedLocal: [], deletedRemote: [],
    kept: [], restored: [], broken: [], skipped: [], held: [], massDelete: 0, demo: 0, merged: [], badLocal: [], joined: [],
  };
  assert.deepEqual(UI.autoSummary(/** @type {any} */ ({ ...base, joined: ['a'], uploaded: ['a'] }), null), { text: '1 píseň se změnila na dvou zařízeních – změny jsou sloučené.', show: 'a' });
  assert.deepEqual(UI.autoSummary(/** @type {any} */ ({ ...base, joined: ['a', 'b'] }), 'a'), { text: '1 píseň se změnila na dvou zařízeních – změny jsou sloučené.', show: 'b' });
  assert.equal(UI.autoSummary(/** @type {any} */ ({ ...base, joined: ['o'] }), 'o'), null);
  assert.deepEqual(UI.autoSummary(/** @type {any} */ ({ ...base, joined: ['a', 'a'] }), null), { text: '1 píseň se změnila na dvou zařízeních – změny jsou sloučené.', show: 'a' });
  assert.deepEqual(UI.autoSummary(/** @type {any} */ ({ ...base, joined: ['a'], copies: [{ id: 'k', from: 'a' }] }), null),
    { text: '1 píseň se změnila na dvou zařízeních – máš obě verze.', show: 'k' });
  assert.deepEqual(UI.autoSummary(/** @type {any} */ ({ ...base, joined: ['a', 'b', 'c'] }), null), { text: '3 písně se změnily na dvou zařízeních – změny jsou sloučené.', show: null });
});
