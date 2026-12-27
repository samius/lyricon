'use strict';
// v1.1 krok 3: texty GitHubu v aplikaci (src/ghui.js) – hlášky podle kódů chyb (UX v1.0 6.2, v2.0 7.3)
// a souhrny synchronizace (UX v1.0 3.2, 4.2). DOM se tu netestuje (smoke).
const test = require('node:test');
const assert = require('node:assert/strict');
const LC = require('./load.js');
require('../src/ghui.js');

const UI = LC.ghui;
const C = { owner: 'tomas-pise', repo: 'lyricon-texty', branch: '', dir: 'lyricon' };

function res(over = {}) {
  return {
    busy: false, unchanged: false, error: null, downloaded: [], uploaded: [], adopted: [], copies: [],
    deletedLocal: [], deletedRemote: [], kept: [], restored: [], broken: [], skipped: [], held: [],
    massDelete: 0, demo: 0, merged: [], badLocal: [], joined: [], ...over,
  };
}

test('hláška při připojování: každý kód míří k poli, které má uživatel opravit', () => {
  const f = (code, c = C) => UI.formError(code, c);
  assert.deepEqual(f('gh-auth'), { field: 'token', text: 'Token nefunguje. Zkontroluj, že jsi ho vložil(a) celý, nebo vytvoř nový.' });
  assert.equal(f('gh-not-found').field, 'repo');
  assert.match(f('gh-not-found').text, /„tomas-pise\/lyricon-texty“ se nenašlo.*Repository access/);
  assert.match(f('gh-forbidden').text, /Contents: Read and write/);
  assert.deepEqual(f('gh-branch', { ...C, branch: 'main2' }), { field: 'branch', text: 'Větev „main2“ v repu není. Nech pole prázdné pro výchozí větev.' });
  assert.equal(f('gh-empty').field, 'repo');
  assert.match(f('gh-readonly').text, /archivované/);
  assert.match(f('gh-offline').text, /^Jsi offline/);
  assert.match(UI.formError('gh-rate', C, 1000 + 3 * 60000, 1000).text, /za 3 minuty/);
  assert.match(f('gh-server').text, /neodpovídá/);
  assert.match(f('nesmysl').text, /neodpovídá/);
});

test('hláška v provozu: nadpis, co dělat a akce; offline není chyba; pojistka mazání nabídne potvrzení', () => {
  const r = (code, x) => UI.runError(code, C, x);
  assert.deepEqual(r('gh-auth'), { title: 'GitHub token přestal fungovat.', text: 'Písně se ukládají jen do zařízení.', actions: ['token'], warn: true });
  assert.deepEqual(r('gh-not-found').actions, ['edit']);
  assert.equal(r('gh-offline').warn, false);
  assert.match(r('gh-rate', { retryAt: new Date(2026, 11, 26, 14, 35).getTime() }).text, /v 14:35/);
  const m = r('gh-mass-delete', { massDelete: 5 });
  assert.equal(m.title, 'V GitHubu chybí 5 písní, které tu máš.');
  assert.deepEqual(m.actions, ['edit', 'confirm']);
  for (const code of ['gh-auth', 'gh-forbidden', 'gh-not-found', 'gh-branch', 'gh-readonly', 'gh-rate', 'gh-offline', 'gh-server', 'gh-too-many', 'gh-mass-delete', 'quota', 'busy']) {
    const e = r(code);
    assert.ok(e.title && !/github_pat_|ghp_/.test(e.title + e.text), code);
  }
});

test('výsledek první synchronizace: řádky s nulou se nevypisují, čísla a slovesa podle počtu', () => {
  const before = new Set(['bbbbbbbbbb']);
  assert.deepEqual(UI.resultLines(res(), before), []);
  assert.deepEqual(UI.resultLines(res({
    downloaded: ['aaaaaaaaaa', 'bbbbbbbbbb', 'cccccccccc', 'dddddddddd', 'eeeeeeeeee', 'ffffffffff', 'gggggggggg', 'hhhhhhhhhh', 'iiiiiiiiii', 'jjjjjjjjjj', 'kkkkkkkkkk', 'llllllllll'],
    uploaded: ['xxxxxxxxxx', 'yyyyyyyyyy', 'zzzzzzzzzz', 'kopie00001'],
    copies: [{ id: 'kopie00001', from: 'bbbbbbbbbb' }],
  }), before), [
    'Z GitHubu přidáno 12 písní.',
    'Z tohoto zařízení uloženy 3 písně.',
    '1 píseň se lišila – máš obě verze (souběžná úprava).',
  ]);
  assert.deepEqual(UI.resultLines(res({ downloaded: ['aaaaaaaaaa'], uploaded: ['xxxxxxxxxx'] }), before), ['Z GitHubu přidána 1 píseň.', 'Z tohoto zařízení uložena 1 píseň.']);
});

test('lišta po Synchronizovat teď: přidané / aktualizované / kopie / smazané jinde / poškozené, jinak „Synchronizováno.“', () => {
  const before = new Set(['bbbbbbbbbb', 'cccccccccc']);
  assert.equal(UI.summary(res(), before), 'Synchronizováno.');
  assert.equal(UI.summary(res({ uploaded: ['bbbbbbbbbb'] }), before), 'Synchronizováno.');
  assert.equal(UI.summary(res({ downloaded: ['aaaaaaaaaa', 'dddddddddd'] }), before), 'Z GitHubu přidány 2 písně.');
  assert.equal(UI.summary(res({ downloaded: ['bbbbbbbbbb', 'cccccccccc'] }), before), 'Aktualizovány 2 písně.');
  assert.equal(UI.summary(res({ downloaded: ['bbbbbbbbbb'] }), before), 'Aktualizována 1 píseň.');
  assert.equal(UI.summary(res({ copies: [{ id: 'x', from: 'bbbbbbbbbb' }] }), before), '1 píseň se změnila na dvou zařízeních – máš obě verze.');
  assert.equal(UI.summary(res({ deletedLocal: ['bbbbbbbbbb'] }), before), '1 píseň byla smazána na jiném zařízení.');
  assert.equal(UI.summary(res({ broken: ['aaaaaaaaaa.lyricon', 'bbbbbbbbbb.lyricon', 'cccccccccc.lyricon'] }), before),
    '3 soubory v repu se nepodařilo přečíst (aaaaaaaaaa.lyricon, bbbbbbbbbb.lyricon, …). Ostatní písně jsou v pořádku.');
});

test('kde se ukládá: repo, složka nebo kořen, větev', () => {
  assert.equal(UI.where(C), 'tomas-pise/lyricon-texty (složka lyricon)');
  assert.equal(UI.where({ ...C, dir: '', branch: 'texty' }), 'tomas-pise/lyricon-texty (kořen repa, větev texty)');
});

test('skloňování kopií: 1 píseň se lišila, 3 písně se lišily, 5 písní se lišilo (i „změnila na dvou zařízeních“)', () => {
  const before = new Set();
  const copies = (n) => res({ copies: Array.from({ length: n }, (_, i) => ({ id: 'k' + i, from: 'x' + i })) });
  assert.deepEqual(UI.resultLines(copies(1), before), ['1 píseň se lišila – máš obě verze (souběžná úprava).']);
  assert.deepEqual(UI.resultLines(copies(3), before), ['3 písně se lišily – máš obě verze (souběžná úprava).']);
  assert.deepEqual(UI.resultLines(copies(5), before), ['5 písní se lišilo – máš obě verze (souběžná úprava).']);
  assert.equal(UI.summary(copies(2), before), '2 písně se změnily na dvou zařízeních – máš obě verze.');
  assert.equal(UI.summary(copies(7), before), '7 písní se změnilo na dvou zařízeních – máš obě verze.');
});

test('poškozený soubor: tučný začátek a zbytek zvlášť (rámeček), dohromady stejná věta', () => {
  assert.deepEqual(UI.brokenParts(['zzzzzzzzzz.lyricon']), { title: '1 soubor v repu se nepodařilo přečíst', text: '(zzzzzzzzzz.lyricon). Ostatní písně jsou v pořádku.' });
  assert.equal(UI.brokenText(['zzzzzzzzzz.lyricon']), '1 soubor v repu se nepodařilo přečíst (zzzzzzzzzz.lyricon). Ostatní písně jsou v pořádku.');
});

// --- create() bez DOM: odpojení a víc karet nad falešným GitHubem ---------------------------

const { FakeGitHub } = require('./fake-github.js');
const { fromText } = require('./helpers.js');

const TOKEN = 'github_pat_11TOMASGHUITEST00000000000000000';
const FULL = 'tomas-pise/lyricon-texty';
const HREF = 'file:///home/x/lyricon/index.html';
const SONG = LC.store.SONG_PREFIX;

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

/** Repo s jednou písní (nahraná „jiným zařízením“) a id repa. */
async function repoWithSong() {
  const fake = new FakeGitHub();
  fake.addRepo(FULL);
  fake.addToken(TOKEN, [FULL]);
  const [owner, repo] = FULL.split('/');
  const st = memStorage();
  const gh = LC.gh.createGitHub({ fetch: fake.fetch, auth: LC.auth.createAuth(st, TOKEN), owner, repo, branch: '', dir: 'lyricon' });
  const info = await gh.check();
  const s = { ...fromText('Na nádraží svítí lampa', 'Noční vlak').song, id: 'aaaaaaaaaa' };
  st.setItem(SONG + s.id, LC.codec.withFragment(HREF, LC.codec.encodeSync(s)));
  const r = await LC.sync.createSync({ storage: st, provider: gh, getHref: () => HREF }).run();
  assert.deepEqual(r.uploaded, ['aaaaaaaaaa']);
  return { fake, rid: info.rid };
}

/** Uložené připojení (jako po Připojit tokenem). */
function connect(storage, rid) {
  LC.auth.savePat(storage, TOKEN);
  LC.gh.writeConfig(storage, { p: 'github', owner: 'tomas-pise', repo: 'lyricon-texty', branch: '', dir: 'lyricon', rid, etag: null, at: 0, via: 'pat' });
}

/** Zařízení s ghui.create; fetch jde přes `gate` (zdržení požadavků podle adresy). */
function ui(storage, fake, gate = () => null) {
  const toasts = [];
  const cloud = LC.ghui.create({
    storage,
    fetch: async (url, init) => {
      const g = gate(url);
      if (g) await g;
      return fake.fetch(url, init);
    },
    protocol: 'file:', online: () => true, getHref: () => HREF, locks: null,
    flush: async () => {},
    localIds: () => new Set(),
    songCount: () => 0,
    requestPersist: () => {},
    toast: (t) => toasts.push(t),
    onSynced: () => {},
    onChange: () => {},
    deleteAllSongs: async () => {
      for (const k of [...storage.map.keys()]) if (k.startsWith(SONG) || k === LC.store.LAST_KEY) storage.removeItem(k);
    },
    openDialog: () => {},
  });
  return { cloud, toasts };
}

const leftovers = (storage) => [...storage.map.keys()].filter((k) => k.startsWith(SONG) || k.startsWith(LC.sync.CONFIG_KEY) || k === LC.auth.KEY);

test('B1: odpojit a smazat písně během zdrženého čtení blobu – v úložišti nezůstane píseň ani záznam synchronizace', async () => {
  const { fake, rid } = await repoWithSong();
  const storage = memStorage();
  connect(storage, rid);
  let release;
  const held = new Promise((r) => (release = r));
  let reading;
  const blobAsked = new Promise((r) => (reading = r));
  const { cloud, toasts } = ui(storage, fake, (url) => {
    if (!url.includes('/git/blobs/')) return null;
    reading();
    return held;
  });
  assert.equal(cloud.connected(), true);
  const run = cloud.syncNow();
  await blobAsked;
  assert.equal(cloud.syncing, true);
  const off = cloud.disconnect(true);
  // Token je pryč hned, i když požadavek s ním ještě běží.
  assert.equal(storage.getItem(LC.auth.KEY), null);
  assert.equal(cloud.connected(), false);
  release();
  assert.equal(await run, null, 'výsledek starého připojení se zahodí');
  await off;
  assert.deepEqual(leftovers(storage), []);
  assert.equal(storage.getItem(LC.store.LAST_KEY), null);
  assert.equal(toasts.at(-1), 'GitHub odpojen, token zapomenut.');
  assert.equal(cloud.syncNow() instanceof Promise, true);
  assert.equal(await cloud.syncNow(), null, 'po odpojení se nesynchronizuje');
});

test('B1: odpojit (písně nechat) během čtení blobu – zdržená píseň se nezapíše, záznamy synchronizace pryč', async () => {
  const { fake, rid } = await repoWithSong();
  const storage = memStorage();
  connect(storage, rid);
  let release;
  const held = new Promise((r) => (release = r));
  let reading;
  const blobAsked = new Promise((r) => (reading = r));
  const { cloud } = ui(storage, fake, (url) => (url.includes('/git/blobs/') ? (reading(), held) : null));
  const run = cloud.syncNow();
  await blobAsked;
  const off = cloud.disconnect(false);
  release();
  await run;
  await off;
  assert.deepEqual(leftovers(storage), [], 'stažení po odpojení nic nezapsalo');
});

test('sync.stop(): průchod po zastavení nic nezapíše a skončí chybou stopped; další run nic nedělá', async () => {
  const { fake, rid } = await repoWithSong();
  const storage = memStorage();
  let release;
  const held = new Promise((r) => (release = r));
  let reading;
  const blobAsked = new Promise((r) => (reading = r));
  const gh = LC.gh.createGitHub({
    fetch: async (url, init) => {
      if (url.includes('/git/blobs/')) {
        reading();
        await held;
      }
      return fake.fetch(url, init);
    },
    auth: LC.auth.createAuth(storage, TOKEN), owner: 'tomas-pise', repo: 'lyricon-texty', branch: '', dir: 'lyricon', rid,
  });
  const sync = LC.sync.createSync({ storage, provider: gh, getHref: () => HREF });
  const run = sync.run();
  await blobAsked;
  const keys = [...storage.map.keys()].sort();
  sync.stop();
  release();
  const r = await run;
  assert.equal(r.error && r.error.code, 'stopped');
  await sync.idle();
  assert.deepEqual([...storage.map.keys()].sort(), keys, 'po stop() se nic nezapsalo ani nesmazalo');
  assert.equal((await sync.run()).error.code, 'stopped');
});

test('D1: víc karet – připojení, výměna tokenu a odpojení v jiné kartě se projeví (událost storage)', async () => {
  const { fake, rid } = await repoWithSong();
  const storage = memStorage();
  const { cloud } = ui(storage, fake);
  assert.equal(cloud.connected(), false);
  // Jiná karta připojí GitHub.
  connect(storage, rid);
  cloud.storageChanged(LC.sync.CONFIG_KEY);
  assert.equal(cloud.connected(), true);
  assert.equal(cloud.footer().title, '☁ GitHub');
  const r = await cloud.syncNow({ quiet: true });
  assert.deepEqual([...r.res.downloaded], ['aaaaaaaaaa']);
  // Smazání v této kartě se teď zapíše jako čekající smazání (dřív by ho synchronizace stáhla zpět).
  storage.removeItem(SONG + 'aaaaaaaaaa');
  cloud.markDeleted('aaaaaaaaaa', 'Noční vlak');
  assert.equal(LC.sync.parseRecord(storage.getItem(LC.sync.REC_PREFIX + 'aaaaaaaaaa')).d, 1);
  // Jiná karta synchronizovala (čas v nastavení): jen se překreslí.
  LC.gh.patchConfig(storage, { at: 1766750000000 });
  cloud.storageChanged(LC.sync.CONFIG_KEY);
  assert.match(cloud.footer().title, /uloženo/);
  // Záznamy písní nastavení nemění.
  cloud.storageChanged(LC.sync.REC_PREFIX + 'aaaaaaaaaa');
  assert.equal(cloud.connected(), true);
  // Jiná karta odpojí: tady už není připojeno a smazání se nikam nezapisuje.
  LC.sync.forget(storage);
  LC.auth.forget(storage);
  cloud.storageChanged(LC.auth.KEY);
  cloud.storageChanged(LC.sync.CONFIG_KEY);
  assert.equal(cloud.connected(), false);
  assert.equal(cloud.footer(), null);
  cloud.markDeleted('bbbbbbbbbb', 'x');
  assert.deepEqual(leftovers(storage), []);
  // Vymazání celého úložiště (key null) jinde.
  connect(storage, rid);
  cloud.storageChanged(null);
  assert.equal(cloud.connected(), true);
  storage.map.clear();
  cloud.storageChanged(null);
  assert.equal(cloud.connected(), false);
});

test('D1: odpojení v jiné kartě během synchronizace v této – zdržené stažení se nezapíše', async () => {
  const { fake, rid } = await repoWithSong();
  const storage = memStorage();
  connect(storage, rid);
  let release;
  const held = new Promise((r) => (release = r));
  let reading;
  const blobAsked = new Promise((r) => (reading = r));
  const { cloud } = ui(storage, fake, (url) => (url.includes('/git/blobs/') ? (reading(), held) : null));
  const run = cloud.syncNow({ quiet: true });
  await blobAsked;
  LC.sync.forget(storage);
  LC.auth.forget(storage);
  cloud.storageChanged(LC.auth.KEY);
  release();
  assert.equal(await run, null);
  assert.deepEqual(leftovers(storage), []);
});

test('D-a: odpojení v jiné kartě během synchronizace, událost storage ještě nedorazila – zdržené stažení se nezapíše', async () => {
  const { fake, rid } = await repoWithSong();
  const storage = memStorage();
  connect(storage, rid);
  let release;
  const held = new Promise((r) => (release = r));
  let reading;
  const blobAsked = new Promise((r) => (reading = r));
  const { cloud, toasts } = ui(storage, fake, (url) => (url.includes('/git/blobs/') ? (reading(), held) : null));
  const run = cloud.syncNow({ quiet: true });
  await blobAsked;
  // Jiná karta odpojí (token i záznamy pryč); tahle karta storageChanged nedostane.
  LC.sync.forget(storage);
  LC.auth.forget(storage);
  release();
  assert.equal(await run, null, 'výsledek zastaveného průchodu se zahodí');
  assert.deepEqual(leftovers(storage), [], 'žádná píseň, záznam ani sync-of');
  assert.deepEqual(toasts, []);
});

test('D-b: ETag starého připojení doručený po odpojení a novém připojení se do nového nastavení nezapíše', async () => {
  for (const event of [false, true]) {
    const { fake, rid } = await repoWithSong();
    const storage = memStorage();
    connect(storage, rid);
    let release;
    const held = new Promise((r) => (release = r));
    let listing;
    const listAsked = new Promise((r) => (listing = r));
    let first = true;
    const { cloud } = ui(storage, fake, (url) => {
      if (!first || !/\/contents\/lyricon\/songs(\?|$)/.test(url)) return null;
      first = false;
      listing();
      return held;
    });
    const run = cloud.syncNow({ quiet: true });
    await listAsked;
    // Jiná karta odpojí, smaže písně a připojí znovu stejné repo (nové nastavení bez ETagu).
    LC.sync.forget(storage);
    LC.auth.forget(storage);
    if (event) cloud.storageChanged(LC.auth.KEY);
    for (const k of [...storage.map.keys()]) if (k.startsWith(SONG)) storage.removeItem(k);
    connect(storage, rid);
    if (event) cloud.storageChanged(LC.sync.CONFIG_KEY);
    release();
    assert.equal(await run, null);
    assert.equal(LC.gh.readConfig(storage).etag, null, 'ETag starého připojení se nezapsal' + (event ? ' (s událostí)' : ''));
    // Nové připojení (nová karta) stáhne písně z repa.
    const fresh = ui(storage, fake).cloud;
    const r = await fresh.syncNow({ quiet: true });
    assert.deepEqual([...r.res.downloaded], ['aaaaaaaaaa']);
    assert.ok(LC.gh.readConfig(storage).etag, 'ETag nového připojení se zapamatuje');
  }
});

test('sloučené souběžné úpravy: věta o sloučení v souhrnu i v řádcích, nepočítají se jako uložené ani aktualizované', () => {
  const before = new Set(['aaaaaaaaaa', 'bbbbbbbbbb']);
  const r = (n) => res({ joined: ['aaaaaaaaaa', 'bbbbbbbbbb', 'cccccccccc'].slice(0, n), uploaded: ['aaaaaaaaaa', 'bbbbbbbbbb', 'cccccccccc'].slice(0, n) });
  assert.equal(UI.summary(r(1), before), '1 píseň se změnila na dvou zařízeních – změny jsou sloučené.');
  assert.equal(UI.summary(r(2), before), '2 písně se změnily na dvou zařízeních – změny jsou sloučené.');
  assert.deepEqual(UI.resultLines(r(3), before), ['3 písně se změnily na dvou zařízeních – změny jsou sloučené.']);
  assert.equal(UI.joinedText(5), '5 písní se změnilo na dvou zařízeních – změny jsou sloučené.');
  // Po 409 sloučeno dvakrát = jedna píseň; sloučeno a pak kopie = jen věta o kopii.
  assert.equal(UI.summary(res({ joined: ['cccccccccc', 'cccccccccc'], uploaded: ['cccccccccc'] }), before), '1 píseň se změnila na dvou zařízeních – změny jsou sloučené.');
  assert.equal(UI.summary(res({ joined: ['cccccccccc'], copies: [{ id: 'dddddddddd', from: 'cccccccccc' }], uploaded: ['dddddddddd'] }), before),
    '1 píseň se změnila na dvou zařízeních – máš obě verze.');
  assert.deepEqual(UI.resultLines(res({ joined: ['cccccccccc'], copies: [{ id: 'dddddddddd', from: 'cccccccccc' }], uploaded: ['dddddddddd'] }), before),
    ['1 píseň se lišila – máš obě verze (souběžná úprava).']);
  // Starší výsledek bez pole joined.
  const old = res({});
  delete old.joined;
  assert.equal(UI.summary(old, before), 'Synchronizováno.');
});

test('B1 kolo 2: zápis v jedné kartě zahodí ETag i druhé kartě – smazání na GitHubu se v ní neschová za 304', async () => {
  for (const event of [false, true]) {
    const { fake, rid } = await repoWithSong();
    const storage = memStorage();
    connect(storage, rid);
    const a = ui(storage, fake).cloud;
    // A vypíše L0 (jen aaaaaaaaaa) a uloží jeho ETag; B se otevře s tímto ETagem.
    assert.deepEqual([...(await a.syncNow({ quiet: true })).res.downloaded], ['aaaaaaaaaa']);
    const e0 = LC.gh.readConfig(storage).etag;
    assert.ok(e0);
    const b = ui(storage, fake).cloud;
    // A nahraje X → ETag v nastavení zahozen.
    const x = { ...fromText('Ráno je chladné', 'Ráno').song, id: 'xxxxxxxxxx' };
    storage.setItem(SONG + x.id, LC.codec.withFragment(HREF, LC.codec.encodeSync(x)));
    assert.deepEqual([...(await a.syncNow({ quiet: true })).res.uploaded], ['xxxxxxxxxx']);
    assert.equal(LC.gh.readConfig(storage).etag, null);
    if (event) b.storageChanged(LC.sync.CONFIG_KEY);
    // Na GitHubu X smažou: složka má zase obsah L0 (ETag e0).
    fake.del(FULL, 'lyricon/songs/xxxxxxxxxx.lyricon');
    const r = (await b.syncNow({ quiet: true })).res;
    assert.equal(r.error, null);
    assert.notEqual(r.unchanged, true, 'B nesmí vrátit „beze změny“' + (event ? ' (s událostí)' : ''));
    assert.deepEqual([...r.deletedLocal], ['xxxxxxxxxx']);
    assert.equal(storage.getItem(SONG + 'xxxxxxxxxx'), null);
  }
});
