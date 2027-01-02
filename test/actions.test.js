'use strict';
// v1.2 krok 1: akce knihovny pro AI (src/actions.js, tech v1.2 kap. 1, 5.1) nad skutečným store
// s paměťovým úložištěm a falešným editorem.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { LC, NOW, UUID_RE, run, fromText } = require('./helpers.js');

const A = LC.actions;
const SONG = LC.store.SONG_PREFIX;
const HREF = 'file:///home/x/lyricon/index.html';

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

/** Falešný editor: otevřená píseň v paměti, apply = jeden krok Zpět. */
function fakeEditor(song) {
  return {
    song,
    steps: [],
    songId() {
      return this.song ? this.song.id : null;
    },
    current() {
      return this.song;
    },
    apply(s, label) {
      this.song = s;
      this.steps.push(label);
    },
  };
}

/** Prostředí akcí nad úložištěm s písněmi. */
function setup(songs = [], opts = {}) {
  const storage = memStorage();
  for (const s of songs) storage.setItem(SONG + s.id, LC.codec.withFragment(HREF, LC.codec.encodeSync(s)));
  const store = LC.store.createStore({ storage, getHref: () => HREF + '#x', replaceUrl: () => {}, debounceMs: 0 });
  const events = [];
  const ctx = { store, now: () => NOW + 1000, notify: (e) => events.push(e), ...opts };
  return {
    storage,
    store,
    ctx,
    events,
    call: (name, input) => A.call(ctx, name, input),
    async get(id) {
      const url = storage.getItem(SONG + id);
      return url === null ? null : (await LC.codec.decode(url)).song;
    },
  };
}

function song(id, t = 'Noční vlak', text = 'Na nádraží svítí lampa\nvlak už jede\n\nRefrén:\nhoří to') {
  return { ...fromText(text, t).song, id };
}

async function ok(p) {
  const r = await p;
  assert.equal(r.ok, true, JSON.stringify(r.error));
  return r.data;
}

async function fails(p, code, re) {
  const r = await p;
  assert.equal(r.ok, false, 'čekal jsem chybu ' + code);
  assert.equal(r.error.code, code, r.error.message);
  if (re) assert.match(r.error.message, re);
  return r.error;
}

// --- definice ---------------------------------------------------------------------------

test('nástroje: jména, anotace, schémata jen z podporovaných klíčových slov', () => {
  assert.deepEqual(A.ACTIONS.map((a) => a.name), [
    'lyricon_status', 'lyricon_list_songs', 'lyricon_list_tags', 'lyricon_get_song', 'lyricon_create_song',
    'lyricon_edit_song', 'lyricon_set_tags', 'lyricon_delete_song', 'lyricon_copy_song', 'lyricon_move_song',
    'lyricon_open_song', 'lyricon_pair',
  ]);
  const walk = (s, where) => {
    assert.ok(s && typeof s === 'object', where);
    for (const k of Object.keys(s)) assert.ok(A.KEYWORDS.includes(k), where + ': nepodporované klíčové slovo ' + k);
    if (s.properties) for (const [k, v] of Object.entries(s.properties)) walk(v, where + '.' + k);
    if (s.items) walk(s.items, where + '[]');
    if (s.oneOf) s.oneOf.forEach((b, i) => walk(b, where + '|' + i));
    if (s.additionalProperties && typeof s.additionalProperties === 'object') walk(s.additionalProperties, where + '{}');
    if (s.pattern) new RegExp(s.pattern);
  };
  for (const a of A.ACTIONS) {
    assert.equal(a.inputSchema.type, 'object', a.name);
    assert.equal(a.inputSchema.additionalProperties, false, a.name);
    walk(a.inputSchema, a.name);
    assert.ok(a.description.length > 20, a.name);
    assert.equal(typeof a.readOnly, 'boolean');
    assert.equal(a.destructive, ['lyricon_delete_song', 'lyricon_move_song'].includes(a.name));
    assert.equal(!!a.run, a.name !== 'lyricon_pair', a.name);
  }
});

test('ops pro AI: podmnožina ops.js podle plánu, bez setUi, applyCombo, splitLine, joinLine, insertParts', () => {
  for (const t of A.OPS) assert.ok(LC.ops.TYPES.includes(t), t);
  for (const t of ['setUi', 'applyCombo', 'splitLine', 'joinLine', 'insertParts', 'setTags', 'setVote']) assert.ok(!A.OPS.includes(t), t);
  assert.equal(A.OPS.length, 25);
});

test('mcp/tools.json je vygenerovaný z akcí (npm run mcp:tools)', () => {
  const { generate, file } = require('../tools/mcp-tools.js');
  assert.equal(fs.readFileSync(file, 'utf8'), generate(), 'spusť npm run mcp:tools');
  const tools = JSON.parse(generate()).tools;
  assert.deepEqual(tools.find((t) => t.name === 'lyricon_delete_song').annotations, { readOnlyHint: false, destructiveHint: true });
});

test('kontrola vstupu: chybějící, navíc, špatný typ, neznámá op → invalid a nic se nezmění', async () => {
  const s = song('aaaaaaaaaa');
  const env = setup([s]);
  const before = env.storage.getItem(SONG + s.id);
  await fails(env.call('lyricon_get_song', {}), 'invalid', /input\.id: required/);
  await fails(env.call('lyricon_get_song', { id: 'NE' }), 'invalid', /invalid format/);
  await fails(env.call('lyricon_get_song', { id: s.id, extra: 1 }), 'invalid', /unknown property/);
  await fails(env.call('lyricon_list_songs', { limit: 0 }), 'invalid', /at least 1/);
  const { hash } = await ok(env.call('lyricon_get_song', { id: s.id }));
  await fails(env.call('lyricon_edit_song', { id: s.id, baseHash: hash, ops: [{ type: 'setUi', ui: {} }] }), 'invalid', /ops\[0\]\.type: unknown operation/);
  await fails(env.call('lyricon_edit_song', { id: s.id, baseHash: hash, ops: [{ type: 'setTitle', t: 'x', y: 1 }] }), 'invalid', /ops\[0\]\.y: unknown property/);
  await fails(env.call('lyricon_edit_song', { id: s.id, baseHash: hash, ops: [{ type: 'setHeart', variant: '3', h: 1 }] }), 'invalid', /true or false/);
  await fails(env.call('lyricon_edit_song', { id: s.id, baseHash: hash, ops: [] }), 'invalid', /at least 1/);
  await fails(env.call('lyricon_nic', {}), 'invalid', /Neznámý nástroj/);
  await fails(env.call('lyricon_pair', {}), 'unsupported', /lyricon-mcp/);
  assert.equal(env.storage.getItem(SONG + s.id), before);
});

// --- čtení --------------------------------------------------------------------------------

test('list_songs: nejnovější první, hledání bez diakritiky v názvu i textu, filtr štítků A zároveň, limit', async () => {
  const a = { ...song('aaaaaaaaaa', 'Noční vlak'), g: ['Dejavu', 'hotovo'], u: NOW - 3 };
  const b = { ...song('bbbbbbbbbb', 'Zimní', 'sníh padá\nna střechy'), g: ['dejavu'], u: NOW - 1 };
  const c = { ...song('cccccccccc', 'Kopec', 'nahoru'), u: NOW - 2 };
  const env = setup([a, b, c]);
  let r = await ok(env.call('lyricon_list_songs', {}));
  assert.deepEqual(r.songs.map((x) => x.id), [b.id, c.id, a.id]);
  assert.equal(r.total, 3);
  assert.deepEqual(Object.keys(r.songs[0]), ['id', 'title', 'updated', 'tags', 'parts', 'lines', 'hash']);
  assert.equal(r.songs[2].lines, 3);
  r = await ok(env.call('lyricon_list_songs', { query: 'NADRAZI' }));
  assert.deepEqual(r.songs.map((x) => x.id), [a.id]);
  r = await ok(env.call('lyricon_list_songs', { query: 'snih' }));
  assert.deepEqual(r.songs.map((x) => x.id), [b.id]);
  r = await ok(env.call('lyricon_list_songs', { tags: ['DEJAVU'] }));
  assert.deepEqual(r.songs.map((x) => x.id), [b.id, a.id]);
  r = await ok(env.call('lyricon_list_songs', { tags: ['dejavu', 'Hotovo'] }));
  assert.deepEqual(r.songs.map((x) => x.id), [a.id]);
  r = await ok(env.call('lyricon_list_songs', { tags: ['#dejavu', 'hotovó'] }));
  assert.deepEqual(r.songs, [], 'diakritika se rozlišuje');
  r = await ok(env.call('lyricon_list_songs', { limit: 1 }));
  assert.equal(r.songs.length, 1);
  assert.equal(r.total, 3);
  const tags = await ok(env.call('lyricon_list_tags', {}));
  assert.deepEqual(tags.tags, [{ tag: 'dejavu', songs: 2 }, { tag: 'hotovo', songs: 1 }]);
});

test('get_song: text s variantami, ♥, poznámkou a kombinací; structure s ID; hash stejný jako v seznamu', async () => {
  let s = song('aaaaaaaaaa');
  s = run(s, { type: 'addVariant', line: s.p[0].r[1], x: 'vlak odjíždí' }).song;
  const v2 = s.r[s.p[0].r[1]].v[1];
  s = run(s, { type: 'setHeart', variant: v2, h: 1 }).song;
  s = run(s, { type: 'setVariantNote', variant: v2, n: 'lepší rytmus' }).song;
  s = run(s, { type: 'addCombo', lines: s.p[0].r, t: 'Ranní' }).song;
  s = { ...s, g: ['rozepsáno'] };
  const env = setup([s]);
  const t = await ok(env.call('lyricon_get_song', { id: s.id }));
  assert.equal(t.text, [
    'Noční vlak',
    'Štítky: rozepsáno',
    '',
    '[Sloka 1]',
    'Na nádraží svítí lampa',
    'vlak už jede',
    '  ↳ vlak odjíždí ♥  [poznámka: lepší rytmus]',
    '',
    '[Refrén]',
    'hoří to',
    '',
    'Kombinace:',
    '- Ranní (používá se): Na nádraží svítí lampa / vlak už jede',
    '',
  ].join('\n'));
  const st = await ok(env.call('lyricon_get_song', { id: s.id, format: 'structure' }));
  assert.equal(st.text, undefined);
  assert.equal(st.parts.length, 2);
  assert.deepEqual(st.parts[0].lines[1].variants[1], { id: v2, text: 'vlak odjíždí', heart: true, note: 'lepší rytmus' });
  assert.equal(st.parts[0].lines[1].variants[0].main, true);
  assert.deepEqual(st.combos[0].lines.map((x) => x.line), s.p[0].r);
  assert.equal(st.combos[0].active, true);
  assert.deepEqual(st.tags, ['rozepsáno']);
  const list = await ok(env.call('lyricon_list_songs', {}));
  assert.equal(list.songs[0].hash, t.hash);
  assert.equal(t.hash, await LC.sync.contentHash(s), 'stejný otisk jako synchronizace');
  await fails(env.call('lyricon_get_song', { id: 'zzzzzzzzzz' }), 'not_found', /Načti seznam písní znovu/);
});

test('hash se nemění přepnutím pohledu (ui), id ani časem; mění se obsahem a názvem', async () => {
  const s = song('aaaaaaaaaa');
  const h = await LC.sync.contentHash(s);
  assert.equal(await LC.sync.contentHash({ ...s, ui: { w: 'f' }, u: 1, id: 'bbbbbbbbbb', f: 1 }), h);
  assert.notEqual(await LC.sync.contentHash(run(s, { type: 'setTitle', t: 'Jiný' }).song), h);
  assert.notEqual(await LC.sync.contentHash(run(s, { type: 'setText', variant: s.r[s.p[0].r[0]].m, x: 'x' }).song), h);
});

test('schéma addPart: lines nejvýš L.lines řádků', () => {
  const variants = A.get('lyricon_edit_song').inputSchema.properties.ops.items.oneOf;
  const add = variants.find((v) => JSON.stringify(v.properties.type).includes('"addPart"'));
  assert.equal(add.properties.lines.maxItems, LC.util.LIMITS.lines);
});

// --- vytvoření ----------------------------------------------------------------------------

test('create_song: stejný výsledek jako vložení textu v UI, nové UUID, štítky sjednocené s knihovnou', async () => {
  const other = { ...song('aaaaaaaaaa'), g: ['Hotovo'] };
  const env = setup([other]);
  const text = 'Na nádraží svítí lampa\nvlak už jede\n\n[Refrén]\nhoří to';
  const r = await ok(env.call('lyricon_create_song', { title: '  Kopec ', text, tags: ['hotovo', 'nápad', 'x'.repeat(31)] }));
  assert.match(r.id, UUID_RE);
  assert.deepEqual(r.tags, ['Hotovo', 'nápad']);
  assert.match(r.message, /Štítek uložen jako „Hotovo“ \(tak už je v knihovně\)\./);
  assert.match(r.message, /nejvýš 10 štítků po 30 znacích; tyto se nepřidaly: x{31}\./);
  const saved = await env.get(r.id);
  assert.equal(saved.t, 'Kopec');
  // UI (pasteDialog): createSong + insertParts + smazání výchozí části.
  const ui = fromText(text, 'Kopec').song;
  assert.equal(LC.canon.contentKey({ ...saved, g: undefined }), LC.canon.contentKey(ui));
  assert.equal(r.hash, await LC.sync.contentHash(saved));
  assert.deepEqual(env.events.map((e) => e.type + ':' + e.id), ['create:' + r.id]);
  const empty = await ok(env.call('lyricon_create_song', { title: 'Prázdná', text: '' }));
  assert.equal(empty.lines, 1);
});

test('create_song: plné úložiště → storage_error', async () => {
  const env = setup([]);
  env.storage.setItem = () => {
    throw new Error('quota');
  };
  await fails(env.call('lyricon_create_song', { title: 'x', text: 'a' }), 'storage_error');
});

test('create_song: obrovský text (~100 tis. řádků) → invalid se srozumitelnou zprávou, nic se neuloží', async () => {
  const env = setup([]);
  const e = await fails(env.call('lyricon_create_song', { title: 'Velká', text: 'a\n'.repeat(99999) }), 'invalid', /^Text je na jednu píseň moc dlouhý \(části: 1, řádky: 99999\)\. Nová píseň může mít nejvýš 499 částí a 4 999 řádků\. Rozděl text do víc písní\. Nic se nezměnilo\.$/);
  assert.doesNotMatch(e.message, /stack/i);
  const parts = await fails(env.call('lyricon_create_song', { title: 'Části', text: 'a\n\n'.repeat(501) }), 'invalid', /části: 501,/);
  await fails(env.call('lyricon_create_song', { title: 'Hrana+', text: 'a\n'.repeat(5000) }), 'invalid', /řádky: 5000\)/);
  await fails(env.call('lyricon_create_song', { title: 'Části+', text: 'a\n\n'.repeat(500) }), 'invalid', /části: 500,/);
  assert.ok(parts);
  assert.equal(env.storage.map.size, 0);
  // Pod limitem projde (songFromParts má přechodně i výchozí část, proto 4 999 jako vložení v UI).
  const r = await ok(env.call('lyricon_create_song', { title: 'Hrana', text: 'a\n'.repeat(4999) }));
  assert.equal(r.lines, 4999);
});

test('create_song: zkrácené dlouhé řádky hlásí v message', async () => {
  const env = setup([]);
  const long = 'x'.repeat(2001);
  const r = await ok(env.call('lyricon_create_song', { title: 'Dlouhá', text: long + '\nkrátký\n' + long + '\n' + 'y'.repeat(2000) + '   ' }));
  assert.equal(r.truncatedLines, 2);
  assert.equal(r.message, '2 řádků bylo delších než 2000 znaků a byly zkráceny.');
  const one = await ok(env.call('lyricon_create_song', { title: 'Jedna', text: long, tags: ['nápad'] }));
  assert.equal(one.truncatedLines, 1);
  assert.equal(one.message, '1 řádek byl delší než 2000 znaků a byl zkrácen.');
  const saved = await env.get(one.id);
  assert.equal(saved.a[saved.r[saved.p[0].r[0]].m].x.length, 2000);
  const none = await ok(env.call('lyricon_create_song', { title: 'Krátká', text: 'ahoj' }));
  assert.equal(none.message, undefined);
  assert.equal(none.truncatedLines, undefined);
});

// --- úpravy -------------------------------------------------------------------------------

test('edit_song (píseň v úložišti): dávka, created ID podle indexu op, nový hash; zápis přes store', async () => {
  const s = song('aaaaaaaaaa');
  const env = setup([s]);
  const st = await ok(env.call('lyricon_get_song', { id: s.id, format: 'structure' }));
  const line = st.parts[0].lines[1];
  const r = await ok(env.call('lyricon_edit_song', {
    id: s.id,
    baseHash: st.hash,
    ops: [
      { type: 'setTitle', t: 'Noční rychlík' },
      { type: 'addVariant', line: line.id, x: 'vlak odjíždí' },
      { type: 'insertLine', part: st.parts[1].id, text: 'a dým stoupá' },
      { type: 'setHeart', variant: line.variants[0].id, h: true },
    ],
  }));
  assert.equal(r.created.length, 2);
  assert.equal(r.created[0].op, 1);
  assert.equal(r.created[1].op, 2);
  assert.equal(r.created[1].ids.length, 2, 'řádek + varianta');
  const saved = await env.get(s.id);
  assert.equal(saved.t, 'Noční rychlík');
  assert.equal(saved.a[r.created[0].ids[0]].x, 'vlak odjíždí');
  assert.equal(saved.a[line.variants[0].id].h, 1);
  assert.equal(saved.u, NOW + 1000);
  assert.equal(r.hash, await LC.sync.contentHash(saved));
  assert.notEqual(r.hash, st.hash);
  assert.deepEqual(env.events.map((e) => e.type), ['edit']);
});

test('edit_song: všechno, nebo nic – chyba op (s indexem) nezapíše ani předchozí op', async () => {
  const s = song('aaaaaaaaaa');
  const env = setup([s]);
  const before = env.storage.getItem(SONG + s.id);
  const { hash } = await ok(env.call('lyricon_get_song', { id: s.id }));
  await fails(env.call('lyricon_edit_song', { id: s.id, baseHash: hash, ops: [{ type: 'setTitle', t: 'Nový' }, { type: 'deleteLine', line: 'zz' }] }), 'invalid', /^ops\[1\] \(deleteLine\): neznámý řádek zz\. Nic se nezměnilo\.$/);
  await fails(env.call('lyricon_edit_song', { id: s.id, baseHash: hash, ops: [{ type: 'addCombo', lines: [s.p[0].r[0], s.p[0].r[0]] }] }), 'invalid', /aspoň 2 řádky/);
  assert.equal(env.storage.getItem(SONG + s.id), before);
  assert.deepEqual(env.events, []);
});

test('edit_song: jiný baseHash (píseň se změnila) → stale, nic se nezapíše', async () => {
  const s = song('aaaaaaaaaa');
  const env = setup([s]);
  const { hash } = await ok(env.call('lyricon_get_song', { id: s.id }));
  const changed = run(s, { type: 'setSongNote', n: 'jinde' }).song;
  env.storage.setItem(SONG + s.id, LC.codec.withFragment(HREF, LC.codec.encodeSync(changed)));
  const before = env.storage.getItem(SONG + s.id);
  await fails(env.call('lyricon_edit_song', { id: s.id, baseHash: hash, ops: [{ type: 'setTitle', t: 'x' }] }), 'stale', /^Uživatel píseň mezitím upravil\. Načti ji znovu/);
  assert.equal(env.storage.getItem(SONG + s.id), before);
  await fails(env.call('lyricon_edit_song', { id: 'zzzzzzzzzz', baseHash: hash, ops: [{ type: 'setTitle', t: 'x' }] }), 'not_found');
});

test('edit_song: jiná karta mezitím přepsala záznam beze změny obsahu → zkusí znovu a zapíše; se změnou obsahu → stale', async () => {
  const s = song('aaaaaaaaaa');
  const env = setup([s]);
  const { hash } = await ok(env.call('lyricon_get_song', { id: s.id }));
  const replace = env.store.replace.bind(env.store);
  let n = 0;
  // Těsně před prvním zápisem uloží jiná karta tutéž píseň s jiným pohledem (jiná URL, stejný obsah).
  env.store.replace = async (song, expect) => {
    if (n++ === 0) env.storage.setItem(SONG + s.id, LC.codec.withFragment(HREF, LC.codec.encodeSync({ ...s, ui: { w: 'r' } })));
    return replace(song, expect);
  };
  await ok(env.call('lyricon_edit_song', { id: s.id, baseHash: hash, ops: [{ type: 'setTitle', t: 'Druhý pokus' }] }));
  assert.equal(n, 2);
  assert.equal((await env.get(s.id)).t, 'Druhý pokus');

  const h2 = (await ok(env.call('lyricon_get_song', { id: s.id }))).hash;
  n = 0;
  env.store.replace = async (song, expect) => {
    if (n++ === 0) env.storage.setItem(SONG + s.id, LC.codec.withFragment(HREF, LC.codec.encodeSync(run(s, { type: 'setTitle', t: 'Z jiné karty' }).song)));
    return replace(song, expect);
  };
  await fails(env.call('lyricon_edit_song', { id: s.id, baseHash: h2, ops: [{ type: 'setTitle', t: 'AI' }] }), 'stale');
  assert.equal((await env.get(s.id)).t, 'Z jiné karty', 'zápis jiné karty se nepřepsal');
});

test('edit_song (otevřená píseň): přes editor jako jeden krok Zpět, čte neuložený stav editoru', async () => {
  const s = song('aaaaaaaaaa');
  const editor = fakeEditor(s);
  const env = setup([s], { editor });
  // Uživatel napsal znak: editor má novější stav, než je v úložišti.
  const lid = s.p[0].r[0];
  editor.song = run(s, { type: 'setText', variant: s.r[lid].m, x: 'Na nádraží svítí lampaa' }).song;
  const before = env.storage.getItem(SONG + s.id);
  const got = await ok(env.call('lyricon_get_song', { id: s.id }));
  assert.match(got.text, /lampaa/);
  const r = await ok(env.call('lyricon_edit_song', { id: s.id, baseHash: got.hash, ops: [{ type: 'insertLine', part: s.p[1].i, text: 'nový' }, { type: 'setTitle', t: 'S AI' }] }));
  assert.deepEqual(editor.steps, ['Úprava od AI'], 'jeden krok Zpět');
  assert.equal(editor.song.t, 'S AI');
  assert.equal(editor.song.a[s.r[lid].m].x, 'Na nádraží svítí lampaa', 'rozepsaný text zůstal');
  assert.equal(env.storage.getItem(SONG + s.id), before, 'do úložiště zapíše až editor (jeho ukládání)');
  assert.equal(r.hash, await LC.sync.contentHash(editor.song));
  // Starý hash (z doby před úhozem) → stale.
  const old = await LC.sync.contentHash(s);
  await fails(env.call('lyricon_edit_song', { id: s.id, baseHash: old, ops: [{ type: 'setTitle', t: 'x' }] }), 'stale');
  const list = await ok(env.call('lyricon_list_songs', {}));
  assert.equal(list.songs[0].title, 'S AI', 'seznam ukazuje stav editoru');
});

test('edit_song (otevřená píseň): uživatel napíše znak během výpočtu otisku → stale, editor se nepřepíše', async () => {
  const s = song('aaaaaaaaaa');
  const editor = fakeEditor(s);
  const lid = s.p[0].r[0];
  let typing = false;
  const env = setup([s], {
    editor,
    hash: async (x) => {
      const h = await LC.sync.contentHash(x);
      if (typing) {
        typing = false;
        editor.song = run(editor.song, { type: 'setText', variant: s.r[lid].m, x: 'píšu' }).song;
      }
      return h;
    },
  });
  const { hash } = await ok(env.call('lyricon_get_song', { id: s.id }));
  typing = true;
  await fails(env.call('lyricon_edit_song', { id: s.id, baseHash: hash, ops: [{ type: 'setTitle', t: 'AI' }] }), 'stale');
  assert.deepEqual(editor.steps, []);
  assert.equal(editor.song.a[s.r[lid].m].x, 'píšu');
});

// --- štítky -------------------------------------------------------------------------------

test('set_tags: přidat, odebrat, sjednotit tvar, limity; bez baseHash, se špatným stale', async () => {
  const a = { ...song('aaaaaaaaaa'), g: ['Dejavu', 'nápad'] };
  const b = { ...song('bbbbbbbbbb', 'Zimní'), g: ['Hotovo'] };
  const env = setup([a, b]);
  let r = await ok(env.call('lyricon_set_tags', { id: a.id, add: ['hotovo', '#setlist', 'dejavu'], remove: ['NÁPAD'] }));
  assert.deepEqual(r.tags, ['Dejavu', 'Hotovo', 'setlist']);
  assert.equal(r.message, 'Štítek uložen jako „Hotovo“ (tak už je v knihovně).');
  assert.deepEqual((await env.get(a.id)).g, ['Dejavu', 'Hotovo', 'setlist']);
  assert.deepEqual(env.events.map((e) => e.type), ['tags']);
  r = await ok(env.call('lyricon_set_tags', { id: a.id, add: Array.from({ length: 9 }, (_, i) => 'š' + i) }));
  assert.equal(r.tags.length, 10);
  assert.deepEqual(r.notAdded, ['š7', 'š8']);
  assert.match(r.message, /tyto se nepřidaly: š7, š8\.$/);
  r = await ok(env.call('lyricon_set_tags', { id: a.id, remove: r.tags }));
  assert.deepEqual(r.tags, []);
  assert.equal('g' in (await env.get(a.id)), false);
  await fails(env.call('lyricon_set_tags', { id: b.id, add: ['x'], baseHash: 'neplatny' }), 'stale');
  const { hash } = await ok(env.call('lyricon_get_song', { id: b.id }));
  await ok(env.call('lyricon_set_tags', { id: b.id, add: ['x'], baseHash: hash }));
  const f = await ok(env.call('lyricon_list_songs', { tags: ['X', 'hotovo'] }));
  assert.deepEqual(f.songs.map((x) => x.id), [b.id]);
});

// --- smazání ------------------------------------------------------------------------------

test('delete_song: jen po potvrzení; Nechat = declined, vypršení = timeout, píseň zůstane', async () => {
  const s = song('aaaaaaaaaa');
  const asked = [];
  let answer = 'no';
  const deleted = [];
  const env = setup([s], {
    confirm: async (req) => {
      asked.push(req);
      return answer;
    },
    sync: { markDeleted: (id, t) => deleted.push(id + ':' + t) },
  });
  const { hash } = await ok(env.call('lyricon_get_song', { id: s.id }));
  await fails(env.call('lyricon_delete_song', { id: s.id, baseHash: hash }), 'declined', /^Uživatel smazání nepotvrdil, píseň zůstala\.$/);
  assert.deepEqual(asked[0], { type: 'delete', songs: [{ id: s.id, title: 'Noční vlak', updated: new Date(s.u).toISOString(), lines: 3 }] });
  answer = 'timeout';
  await fails(env.call('lyricon_delete_song', { id: s.id, baseHash: hash }), 'timeout', /nepotvrdil/);
  assert.ok(await env.get(s.id));
  answer = 'yes';
  const r = await ok(env.call('lyricon_delete_song', { id: s.id, baseHash: hash }));
  assert.equal(r.deleted, true);
  assert.equal(await env.get(s.id), null);
  assert.deepEqual(deleted, [s.id + ':Noční vlak'], 'smazání ohlášené synchronizaci');
  assert.deepEqual(env.events.map((e) => e.type), ['delete']);
  await fails(env.call('lyricon_delete_song', { id: s.id, baseHash: hash }), 'not_found');
});

test('delete_song: bez potvrzovacího háčku nikdy nesmaže; změna během potvrzování → stale; špatný hash → bez dotazu', async () => {
  const s = song('aaaaaaaaaa');
  const env = setup([s]);
  const { hash } = await ok(env.call('lyricon_get_song', { id: s.id }));
  await fails(env.call('lyricon_delete_song', { id: s.id, baseHash: hash }), 'declined');
  assert.ok(await env.get(s.id));

  let asked = 0;
  env.ctx.confirm = async () => {
    asked++;
    env.storage.setItem(SONG + s.id, LC.codec.withFragment(HREF, LC.codec.encodeSync(run(s, { type: 'setTitle', t: 'Mezitím' }).song)));
    return 'yes';
  };
  await fails(env.call('lyricon_delete_song', { id: s.id, baseHash: hash }), 'stale');
  assert.equal((await env.get(s.id)).t, 'Mezitím');
  await fails(env.call('lyricon_delete_song', { id: s.id, baseHash: hash }), 'stale');
  assert.equal(asked, 1, 'se starým hashem se uživatele vůbec neptá');
});

test('delete_song: záznam změněný jinou kartou během druhé kontroly otisku → stale, nesmaže', async () => {
  const s = song('aaaaaaaaaa');
  const deleted = [];
  const env = setup([s], { confirm: async () => 'yes', sync: { markDeleted: (id) => deleted.push(id) } });
  const { hash } = await ok(env.call('lyricon_get_song', { id: s.id }));
  // Stejný obsah, jiná URL (jiná karta uložila píseň znovu s jiným u) – otisk se nezmění.
  const other = LC.codec.withFragment(HREF, LC.codec.encodeSync({ ...s, u: s.u + 5 }));
  assert.notEqual(other, env.storage.getItem(SONG + s.id));
  let calls = 0;
  env.ctx.hash = async (x) => {
    const h = await LC.sync.contentHash(x);
    // 1. volání = první kontrola, 2. = po potvrzení; během něj zapíše jiná karta.
    if (++calls === 2) env.storage.setItem(SONG + s.id, other);
    return h;
  };
  await fails(env.call('lyricon_delete_song', { id: s.id, baseHash: hash }), 'stale');
  assert.equal(env.storage.getItem(SONG + s.id), other);
  assert.deepEqual(deleted, []);
  assert.deepEqual(env.events, []);
});

test('delete_song otevřené písně: přes ctx.remove (aplikace), bez něj unsupported', async () => {
  const s = song('aaaaaaaaaa');
  const env = setup([s], { editor: fakeEditor(s), confirm: async () => 'yes' });
  const { hash } = await ok(env.call('lyricon_get_song', { id: s.id }));
  await fails(env.call('lyricon_delete_song', { id: s.id, baseHash: hash }), 'unsupported');
  const removed = [];
  env.ctx.remove = (id, t) => removed.push(id + ':' + t);
  await ok(env.call('lyricon_delete_song', { id: s.id, baseHash: hash }));
  assert.deepEqual(removed, [s.id + ':Noční vlak']);
});

test('delete_song přes ctx.remove: aplikace dostane očekávaný stav (URL / editor), \'stale\' z aplikace → stale, bez události', async () => {
  const a = song('aaaaaaaaaa');
  const b = song('bbbbbbbbbb', 'Zavřená');
  const editor = fakeEditor(a);
  const env = setup([a, b], { editor, confirm: async () => 'yes' });
  const seen = [];
  let answer = 'stale';
  env.ctx.remove = (id, t, expect) => {
    seen.push(expect);
    return answer;
  };
  const hb = (await ok(env.call('lyricon_get_song', { id: b.id }))).hash;
  await fails(env.call('lyricon_delete_song', { id: b.id, baseHash: hb }), 'stale');
  assert.equal(seen[0].url, env.storage.getItem(SONG + b.id));
  assert.equal(seen[0].song.id, b.id);
  const ha = (await ok(env.call('lyricon_get_song', { id: a.id }))).hash;
  await fails(env.call('lyricon_delete_song', { id: a.id, baseHash: ha }), 'stale');
  assert.equal(seen[1].url, null, 'otevřená píseň: bez URL, kontroluje se stav editoru');
  assert.equal(seen[1].song, editor.song);
  assert.deepEqual(env.events, []);
  answer = undefined;
  await ok(env.call('lyricon_delete_song', { id: b.id, baseHash: hb }));
  assert.equal(env.events.length, 1);
});

test('zrušení volání (signal) během čekání na pauzu psaní → cancelled, nic se nezapíše', async () => {
  const s = song('aaaaaaaaaa');
  const other = song('bbbbbbbbbb');
  const editor = fakeEditor(s);
  const ac = new AbortController();
  editor.ready = async () => {
    ac.abort();
    return true;
  };
  const env = setup([s, other], { editor, signal: ac.signal });
  const { hash } = await ok(env.call('lyricon_get_song', { id: s.id }));
  await fails(env.call('lyricon_edit_song', { id: s.id, baseHash: hash, ops: [{ type: 'setTitle', t: 'AI' }] }), 'cancelled');
  assert.equal(editor.song, s);
  assert.deepEqual(editor.steps, []);
  // Zavřená píseň: zrušené volání nic nezapíše ani přes store.replace.
  const before = env.storage.getItem(SONG + other.id);
  const h2 = (await ok(env.call('lyricon_get_song', { id: other.id }))).hash;
  await fails(env.call('lyricon_edit_song', { id: other.id, baseHash: h2, ops: [{ type: 'setTitle', t: 'AI' }] }), 'cancelled');
  assert.equal(env.storage.getItem(SONG + other.id), before);
  assert.deepEqual(env.events, []);
});

test('renameSong: jiná karta záznam mění při každém pokusu → stale (ne „úložiště je plné“)', async () => {
  const b = song('bbbbbbbbbb');
  const env = setup([b]);
  let tries = 0;
  env.store.replace = async () => {
    tries++;
    return 'conflict';
  };
  assert.equal(await A.renameSong(env.ctx, b.id, 'Nový'), 'stale');
  assert.equal(tries, 3);
});

// --- ostatní ------------------------------------------------------------------------------

test('open_song a status', async () => {
  const s = song('aaaaaaaaaa');
  const opened = [];
  const env = setup([s], { open: (id) => opened.push(id), status: () => ({ app: { version: 'test' }, storage: 'browser', sync: null }) });
  assert.deepEqual(await ok(env.call('lyricon_open_song', { id: s.id })), { ok: true, title: 'Noční vlak' });
  assert.deepEqual(opened, [s.id]);
  await fails(env.call('lyricon_open_song', { id: 'zzzzzzzzzz' }), 'not_found');
  assert.deepEqual(await ok(env.call('lyricon_status', {})), { app: { version: 'test' }, storage: 'browser', sync: null, songs: 1, openSong: null });
  env.ctx.editor = fakeEditor(s);
  assert.deepEqual((await ok(env.call('lyricon_status'))).openSong, { id: s.id, title: 'Noční vlak' });
  delete env.ctx.open;
  await fails(env.call('lyricon_open_song', { id: s.id }), 'unsupported');
});

test('open_song: aplikace píseň neotevřela (plné úložiště) → storage_error, ne ok', async () => {
  const s = song('aaaaaaaaaa');
  const env = setup([s], { open: async () => false });
  await fails(env.call('lyricon_open_song', { id: s.id }), 'storage_error', /neotevřela/);
});

test('limit velikosti písně → invalid, nic se nezapíše', async () => {
  const s = song('aaaaaaaaaa');
  const env = setup([s]);
  const { hash } = await ok(env.call('lyricon_get_song', { id: s.id }));
  const lines = Array.from({ length: 500 }, () => 'x');
  const ops = Array.from({ length: 11 }, () => ({ type: 'addPart', lines }));
  await fails(env.call('lyricon_edit_song', { id: s.id, baseHash: hash, ops }), 'invalid', /limit/);
});

// --- krok 3: napojení na skutečný editor ------------------------------------------------------

test('edit_song: událost pro UI nese stav před a po (lišta, Vrátit, přehled změn)', async () => {
  const s = song('aaaaaaaaaa');
  const env = setup([s]);
  const { hash } = await ok(env.call('lyricon_get_song', { id: s.id }));
  await ok(env.call('lyricon_edit_song', { id: s.id, baseHash: hash, ops: [{ type: 'setTitle', t: 'Jiný' }] }));
  const e = env.events[0];
  assert.equal(e.before.t, s.t);
  assert.equal(e.after.t, 'Jiný');
  assert.equal(e.editor, false);
});

test('otevřená píseň: zápis počká na pauzu psaní (editor.ready); bez pauzy → stale, nic se nezapíše', async () => {
  const s = song('aaaaaaaaaa');
  const editor = fakeEditor(s);
  let pause = false;
  let asked = 0;
  editor.ready = async () => {
    asked++;
    return pause;
  };
  const env = setup([s], { editor });
  const { hash } = await ok(env.call('lyricon_get_song', { id: s.id }));
  await fails(env.call('lyricon_edit_song', { id: s.id, baseHash: hash, ops: [{ type: 'setTitle', t: 'AI' }] }), 'stale');
  assert.equal(editor.song, s);
  assert.deepEqual(editor.steps, []);
  pause = true;
  await ok(env.call('lyricon_edit_song', { id: s.id, baseHash: hash, ops: [{ type: 'setTitle', t: 'AI' }] }));
  assert.equal(editor.song.t, 'AI');
  assert.deepEqual(editor.steps, ['Úprava od AI']);
  assert.equal(env.events[0].editor, true);
  assert.equal(asked, 2);
  // Jiná než otevřená píseň na pauzu nečeká.
  const other = song('bbbbbbbbbb');
  env.storage.setItem(SONG + other.id, LC.codec.withFragment(HREF, LC.codec.encodeSync(other)));
  pause = false;
  const h2 = (await ok(env.call('lyricon_get_song', { id: other.id }))).hash;
  await ok(env.call('lyricon_edit_song', { id: other.id, baseHash: h2, ops: [{ type: 'setTitle', t: 'Jinde' }] }));
  assert.equal(asked, 2);
});

test('renameSong (přejmenování v knihovně): otevřená přes editor, jiná přes CAS, zmizelá = gone', async () => {
  const a = song('aaaaaaaaaa');
  const b = song('bbbbbbbbbb');
  const editor = fakeEditor(a);
  const env = setup([a, b], { editor });
  assert.equal(await A.renameSong(env.ctx, a.id, 'Otevřená'), 'ok');
  assert.equal(editor.song.t, 'Otevřená');
  assert.deepEqual(editor.steps, ['Úprava od AI']);
  assert.equal(await A.renameSong(env.ctx, b.id, 'Zavřená'), 'ok');
  assert.equal((await env.get(b.id)).t, 'Zavřená');
  assert.equal(await A.renameSong(env.ctx, 'cccccccccc', 'x'), 'gone');
  env.storage.setItem = () => {
    throw new Error('quota');
  };
  assert.equal(await A.renameSong(env.ctx, b.id, 'Plno'), 'failed');
});

test('store.replace: píseň otevřená v editoru během await kódování → další uložení editoru nepřepíše zápis AI (kopie)', async () => {
  const s = song('aaaaaaaaaa');
  const env = setup([s]);
  const oldUrl = env.storage.getItem(SONG + s.id);
  const ai = run(s, { type: 'setTitle', t: 'Od AI' }).song;
  const pending = env.store.replace(ai, oldUrl);
  // Uživatel mezitím otevře tutéž píseň (switchTo: dekódování staré adresy, adopt).
  env.store.adopt(s.id, oldUrl);
  assert.equal(await pending, 'ok');
  const aiUrl = env.storage.getItem(SONG + s.id);
  assert.notEqual(aiUrl, oldUrl);
  assert.ok(env.store.changedElsewhere(s.id), 'editor ví, že se píseň změnila');
  // Editor pak uloží svůj (starý) stav s úhozem.
  const typed = run(s, { type: 'setSongNote', n: 'uživatel' }).song;
  await env.store.save(typed);
  assert.equal(env.storage.getItem(SONG + s.id), aiUrl, 'zápis AI zůstal');
  const all = await env.store.library();
  assert.equal(all.songs.length, 2, 'úhoz uživatele je v kopii');
  assert.ok(all.songs.some((x) => x.song.o === s.id && x.song.n === 'uživatel'));
});

test('hlasy a Rozhodnuto pro AI: srdíčko = hlas uživatele, cizí hlas zůstane, rozhodnutý řádek nejde přepnout', async () => {
  let s = song('vote000001');
  const [l1] = LC.model.lineOrder(s);
  s = run(s, { type: 'addVariant', line: l1, x: 'Na nádraží zhasla lampa' }).song;
  const v1 = s.r[l1].m;
  const v2 = s.r[l1].v[1];
  s = run(s, { type: 'setVote', variant: v2, by: 'JN', on: true }).song;
  s = run(s, { type: 'setDecided', line: l1, d: true }).song;
  let sign = '';
  const env = setup([s], { sign: () => sign });
  let data = await ok(env.call('lyricon_get_song', { id: s.id }));
  assert.match(data.text, /Na nádraží svítí lampa {2}\[rozhodnuto\]/);
  assert.match(data.text, /↳ Na nádraží zhasla lampa ♥ 1 \(JN\)/);
  data = await ok(env.call('lyricon_get_song', { id: s.id, format: 'structure' }));
  const line = data.parts[0].lines[0];
  assert.equal(line.decided, true);
  assert.deepEqual(line.variants[1].votes, ['JN']);
  // Bez iniciál a s cizím jménem u varianty: chyba, nic se nezmění.
  await fails(env.call('lyricon_edit_song', { id: s.id, baseHash: data.hash, ops: [{ type: 'setHeart', variant: v2, h: false }] }), 'invalid', /initials/);
  // S iniciálami: h false neodebere cizí hlas, h true přidá můj.
  sign = 'TK';
  await ok(env.call('lyricon_edit_song', { id: s.id, baseHash: data.hash, ops: [{ type: 'setHeart', variant: v2, h: false }] }));
  data = await ok(env.call('lyricon_get_song', { id: s.id, format: 'structure' }));
  assert.deepEqual(data.parts[0].lines[0].variants[1].votes, ['JN']);
  await ok(env.call('lyricon_edit_song', { id: s.id, baseHash: data.hash, ops: [{ type: 'setHeart', variant: v2, h: true }, { type: 'setHeart', variant: v1, h: true }] }));
  data = await ok(env.call('lyricon_get_song', { id: s.id, format: 'structure' }));
  assert.deepEqual(data.parts[0].lines[0].variants[1].votes, ['JN', 'TK']);
  assert.deepEqual(data.parts[0].lines[0].variants[0].votes, ['TK']);
  await fails(env.call('lyricon_edit_song', { id: s.id, baseHash: data.hash, ops: [{ type: 'setMain', line: l1, variant: v2 }] }), 'invalid', /Line is decided/);
});

test('Rozhodnuto od AI: setDecided zapne a vypne d řádku, bez iniciál, bez potvrzení; neznámý řádek → invalid', async () => {
  let s = song('deci000001');
  const [l1] = LC.model.lineOrder(s);
  s = run(s, { type: 'addVariant', line: l1, x: 'Na nádraží zhasla lampa' }).song;
  const v2 = s.r[l1].v[1];
  const env = setup([s]);
  let data = await ok(env.call('lyricon_get_song', { id: s.id, format: 'structure' }));
  assert.equal(data.parts[0].lines[0].decided, undefined);
  await ok(env.call('lyricon_edit_song', { id: s.id, baseHash: data.hash, ops: [{ type: 'setDecided', line: l1, d: true }] }));
  assert.equal((await env.get(s.id)).r[l1].d, 1);
  const ev = env.events.at(-1);
  assert.equal(ev.type, 'edit');
  assert.equal(ev.before.r[l1].d, undefined);
  assert.equal(ev.after.r[l1].d, 1);
  data = await ok(env.call('lyricon_get_song', { id: s.id, format: 'structure' }));
  assert.equal(data.parts[0].lines[0].decided, true);
  assert.match((await ok(env.call('lyricon_get_song', { id: s.id }))).text, /\[rozhodnuto\]/);
  // Na rozhodnutém řádku setMain selže; po d: false projde.
  await fails(env.call('lyricon_edit_song', { id: s.id, baseHash: data.hash, ops: [{ type: 'setMain', line: l1, variant: v2 }] }), 'invalid', /Line is decided/);
  await ok(env.call('lyricon_edit_song', { id: s.id, baseHash: data.hash, ops: [{ type: 'setDecided', line: l1, d: false }, { type: 'setMain', line: l1, variant: v2 }] }));
  const after = await env.get(s.id);
  assert.equal(after.r[l1].d, undefined, 'd: false pole odebere');
  assert.equal(after.r[l1].m, v2);
  data = await ok(env.call('lyricon_get_song', { id: s.id, format: 'structure' }));
  await fails(env.call('lyricon_edit_song', { id: s.id, baseHash: data.hash, ops: [{ type: 'setDecided', line: 'zz', d: true }] }), 'invalid');
  await fails(env.call('lyricon_edit_song', { id: s.id, baseHash: data.hash, ops: [{ type: 'setDecided', line: l1 }] }), 'invalid', /\.d: required/);
});

test('popisy nástrojů: hlasy patří lidem, Rozhodnuto jen na žádost, storage gdrive', () => {
  const tools = A.toolList();
  const edit = tools.find((t) => t.name === 'lyricon_edit_song');
  const op = (type) => edit.inputSchema.properties.ops.items.oneOf.find((b) => b.properties.type.const === type);
  const votes = "Votes belong to people: never add or remove a vote on someone else's behalf.";
  assert.ok(op('setHeart').description.includes(votes));
  assert.ok(op('setComboHeart').description.includes(votes));
  assert.ok(op('setDecided').description.includes('Only when the user asks to mark the line as decided.'));
  assert.deepEqual(Object.keys(op('setDecided').properties), ['type', 'line', 'd']);
  assert.match(op('setMain').description, /decided/);
  const status = tools.find((t) => t.name === 'lyricon_status');
  for (const k of ['"browser"', '"github"', '"gdrive"', 'Google Drive']) assert.ok(status.description.includes(k), k);
});

// --- kompatibilita s mostem 0.1.0 (docs/mcp-protocol.md kap. 5) --------------------------------

const { execFileSync } = require('node:child_process');
const os = require('node:os');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const OLD_TAG = 'v0.1.0';
/** SHA-256 mcp/tools.json mostu 0.1.0 (= toolsHash, který starý most posílá). */
const OLD_TOOLS_HASH = 'eb23797b9438650d3fd5a6c619c0a16c1669cc23d50e14e574bce00da458edbb';

/** Soubor z tagu, nebo null (mělký klon bez tagů). @param {string} file */
function fromTag(file) {
  try {
    return execFileSync('git', ['show', OLD_TAG + ':' + file], { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 16 * 1024 * 1024 }).toString();
  } catch {
    return null;
  }
}

test('starý most 0.1.0 + nová aplikace: jiný toolsHash (→ varování toolsMismatch), každá op starého mostu dál projde', async (t) => {
  const crypto = require('node:crypto');
  const now = crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'mcp/tools.json'))).digest('hex');
  assert.notEqual(now, OLD_TOOLS_HASH, 'nové nástroje = jiný hash, most 0.1.0 to ohlásí');
  const text = fromTag('mcp/tools.json');
  if (!text) {
    t.skip('tag ' + OLD_TAG + ' v klonu není');
    return;
  }
  assert.equal(crypto.createHash('sha256').update(text).digest('hex'), OLD_TOOLS_HASH);
  const oldEdit = JSON.parse(text).tools.find((x) => x.name === 'lyricon_edit_song');
  const oldOps = oldEdit.inputSchema.properties.ops.items.oneOf.map((b) => b.properties.type.const);
  assert.ok(!oldOps.includes('setDecided'), 'most 0.1.0 setDecided nezná');
  for (const type of oldOps) assert.ok(A.OPS.includes(type), 'nová aplikace dál bere ' + type);
  // Schémata starých op se nezměnila (starý most posílá stejné vstupy).
  const newEdit = A.toolList().find((x) => x.name === 'lyricon_edit_song');
  for (const b of oldEdit.inputSchema.properties.ops.items.oneOf) {
    const nb = newEdit.inputSchema.properties.ops.items.oneOf.find((x) => x.properties.type.const === b.properties.type.const);
    assert.deepEqual({ ...nb, description: '' }, { ...b, description: '' }, b.properties.type.const);
  }
});

test('nový most + stará aplikace 0.1.0: setDecided → invalid (neznámá op), nic se nezmění', async (t) => {
  if (!fromTag('src/actions.js')) {
    t.skip('tag ' + OLD_TAG + ' v klonu není');
    return;
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lyricon-old-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  execFileSync('tar', ['-x', '-C', dir], { input: execFileSync('git', ['archive', OLD_TAG, 'src', 'test/load.js'], { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 }) });
  const script = `
    const LC = require(${JSON.stringify(path.join(dir, 'test/load.js'))});
    LC.actions.call({}, 'lyricon_edit_song', { id: 'abcdef01', baseHash: 'h', ops: [{ type: 'setDecided', line: 'a', d: true }] })
      .then((r) => process.stdout.write(JSON.stringify(r)), (e) => { console.error(e); process.exit(1); });`;
  const r = JSON.parse(execFileSync(process.execPath, ['-e', script]).toString());
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'invalid');
  assert.match(r.error.message, /unknown operation "setDecided"/);
});

test('knihovny (krok A datový model): s ctx.libraries nesou status, seznam i píseň knihovnu, bez nich nic', async () => {
  const plain = setup([song('aaaaaaaaaa')]);
  const st0 = await ok(plain.call('lyricon_status', {}));
  assert.equal('libraries' in st0, false);
  const l0 = await ok(plain.call('lyricon_list_songs', {}));
  assert.equal('library' in l0.songs[0], false);
  assert.equal('library' in (await ok(plain.call('lyricon_get_song', { id: 'aaaaaaaaaa' }))), false);

  const libs = [
    { id: '', name: 'Moje písně', storage: 'github', where: 'tomas/moje', writable: true, pending: 0 },
    { id: 'g4242', name: 'Modrá louka', storage: 'github', where: 'kapela/louka', writable: true, pending: 1 },
  ];
  const t = setup([song('aaaaaaaaaa'), song('bbbbbbbbbb', 'Kapelní')], {
    libraries: () => libs,
    libraryOf: (id) => (id === 'bbbbbbbbbb' ? 'g4242' : ''),
  });
  const st = await ok(t.call('lyricon_status', {}));
  assert.deepEqual(st.libraries, libs);
  const l = await ok(t.call('lyricon_list_songs', {}));
  const by = Object.fromEntries(l.songs.map((s) => [s.id, [s.library, s.libraryName]]));
  assert.deepEqual(by, { aaaaaaaaaa: ['', 'Moje písně'], bbbbbbbbbb: ['g4242', 'Modrá louka'] });
  const g = await ok(t.call('lyricon_get_song', { id: 'bbbbbbbbbb' }));
  assert.equal(g.library, 'g4242');
  assert.equal(g.libraryName, 'Modrá louka');
});

/** Akce s knihovnami nad skutečným LC.libs (kapela g4242, druhá jen pro čtení g7). */
function withLibs(songs, opts = {}) {
  const t = setup(songs);
  const st = t.storage;
  LC.libs.add(st, { kind: 'github', owner: 'kapela', repo: 'louka', rid: 4242, name: 'Modrá louka' });
  LC.libs.add(st, { kind: 'github', owner: 'cizi', repo: 'repo', rid: 7, name: 'Cizí', writable: false });
  const calls = [];
  Object.assign(t.ctx, {
    libraries: () => [{ id: '', name: 'Moje písně', storage: 'browser', writable: true }, ...LC.libs.list(st).map((l) => ({ id: l.L, name: l.name, storage: 'github', writable: l.writable }))],
    libraryOf: (id) => LC.libs.libOf(st, id),
    pendingTo: (id) => LC.libs.pendingTo(st, id),
    place: (id, L) => LC.libs.setIn(st, id, L),
    transfer: async (id, L, move, expect) => {
      calls.push({ id, L, move, expect });
      if (expect && st.getItem(SONG + id) !== expect.url) return { ok: false, code: 'stale' };
      const r = await LC.libs.transfer(st, { id, to: L, move, getHref: () => HREF + '#x' });
      return r.ok ? { ok: true, id: r.id } : r;
    },
    confirm: async (req) => {
      calls.push({ confirm: req });
      return opts.answer || 'yes';
    },
    ...opts.ctx,
  });
  return { ...t, calls };
}

test('kopie do knihovny (lyricon_copy_song): nové id v kapele, původní zůstane, bez potvrzení', async () => {
  const t = withLibs([song('aaaaaaaaaa')]);
  const r = await ok(t.call('lyricon_copy_song', { id: 'aaaaaaaaaa', library: 'g4242' }));
  assert.equal(r.library, 'g4242');
  assert.equal(r.libraryName, 'Modrá louka');
  assert.notEqual(r.id, 'aaaaaaaaaa');
  assert.equal(LC.libs.libOf(t.storage, r.id), 'g4242');
  assert.ok(await t.get('aaaaaaaaaa'));
  assert.equal((await t.get(r.id)).o, 'aaaaaaaaaa');
  assert.equal(t.calls.some((c) => c.confirm), false);
  await fails(t.call('lyricon_copy_song', { id: 'aaaaaaaaaa', library: 'g7' }), 'read_only');
  await fails(t.call('lyricon_copy_song', { id: 'aaaaaaaaaa', library: 'g999' }), 'not_found', /lyricon_status/);
  await fails(t.call('lyricon_copy_song', { id: 'aaaaaaaaaa', library: '' }), 'invalid');
  await fails(t.call('lyricon_copy_song', { id: 'zzzzzzzzzz', library: 'g4242' }), 'not_found');
});

test('přesun (lyricon_move_song): potvrzení v aplikaci se zamčeným cílem, baseHash, nové id', async () => {
  const t = withLibs([song('aaaaaaaaaa')]);
  const { hash } = await ok(t.call('lyricon_get_song', { id: 'aaaaaaaaaa' }));
  await fails(t.call('lyricon_move_song', { id: 'aaaaaaaaaa', library: 'g4242', baseHash: 'jiný' }), 'stale');
  const r = await ok(t.call('lyricon_move_song', { id: 'aaaaaaaaaa', library: 'g4242', baseHash: hash }));
  const conf = t.calls.find((c) => c.confirm).confirm;
  assert.equal(conf.type, 'move');
  assert.equal(conf.library, 'g4242');
  assert.deepEqual(conf.songs.map((s) => s.id), ['aaaaaaaaaa']);
  assert.equal(await t.get('aaaaaaaaaa'), null);
  assert.equal(LC.libs.libOf(t.storage, r.id), 'g4242');
  assert.match(r.message, /je teď v knihovně Modrá louka/);
  // Kontrola obsahu po potvrzení (CAS): aplikace dostane URL, kterou akce přečetla.
  assert.equal(t.calls.find((c) => c.move).expect.url !== undefined, true);
});

test('přesun od AI: nepotvrzený / bez odpovědi nic nezmění; píseň, která se ještě přesouvá = pending; zdroj jen pro čtení = read_only', async () => {
  for (const [answer, code] of [['no', 'declined'], ['timeout', 'timeout']]) {
    const t = withLibs([song('aaaaaaaaaa')], { answer });
    const { hash } = await ok(t.call('lyricon_get_song', { id: 'aaaaaaaaaa' }));
    await fails(t.call('lyricon_move_song', { id: 'aaaaaaaaaa', library: 'g4242', baseHash: hash }), code, /přesun nepotvrdil/);
    assert.ok(await t.get('aaaaaaaaaa'));
    assert.equal(t.calls.some((c) => c.move !== undefined), false);
  }
  const t = withLibs([song('aaaaaaaaaa')]);
  // Moje písně s úložištěm: přesun neodeslané písně čeká na první odeslání zdroje (pending).
  t.storage.setItem(LC.sync.CONFIG_KEY, '{"p":"github"}');
  const { hash } = await ok(t.call('lyricon_get_song', { id: 'aaaaaaaaaa' }));
  const r = await ok(t.call('lyricon_move_song', { id: 'aaaaaaaaaa', library: 'g4242', baseHash: hash }));
  const h2 = (await ok(t.call('lyricon_get_song', { id: r.id }))).hash;
  const e = await fails(t.call('lyricon_move_song', { id: r.id, library: '', baseHash: h2 }), 'pending');
  assert.equal(e.message, 'Song is still being moved; wait for sync.');
  // Kopie během přesunu jde.
  await ok(t.call('lyricon_copy_song', { id: r.id, library: '' }));
  // Zdroj jen pro čtení: přesun ne (kopie ano), a to ještě před potvrzením.
  LC.libs.setIn(t.storage, 'aaaaaaaaaa', 'g7');
  t.storage.setItem(SONG + 'aaaaaaaaaa', LC.codec.withFragment(HREF, LC.codec.encodeSync(song('aaaaaaaaaa'))));
  const before = t.calls.length;
  const h3 = (await ok(t.call('lyricon_get_song', { id: 'aaaaaaaaaa' }))).hash;
  await fails(t.call('lyricon_move_song', { id: 'aaaaaaaaaa', library: '', baseHash: h3 }), 'read_only');
  assert.equal(t.calls.length, before);
});

test('přesun / kopie bez knihoven (jediná knihovna) = unsupported; seznam písní s filtrem knihovny; nová píseň do kapely', async () => {
  const plain = setup([song('aaaaaaaaaa')]);
  await fails(plain.call('lyricon_copy_song', { id: 'aaaaaaaaaa', library: '' }), 'unsupported');
  const t = withLibs([song('aaaaaaaaaa'), song('bbbbbbbbbb', 'Kapelní')]);
  LC.libs.setIn(t.storage, 'bbbbbbbbbb', 'g4242');
  const l = await ok(t.call('lyricon_list_songs', { library: 'g4242' }));
  assert.deepEqual(l.songs.map((s) => s.id), ['bbbbbbbbbb']);
  assert.deepEqual((await ok(t.call('lyricon_list_songs', { library: '' }))).songs.map((s) => s.id), ['aaaaaaaaaa']);
  const c = await ok(t.call('lyricon_create_song', { title: 'Nová', text: 'řádek', library: 'g4242' }));
  assert.equal(c.library, 'g4242');
  assert.equal(LC.libs.libOf(t.storage, c.id), 'g4242');
  await fails(t.call('lyricon_create_song', { title: 'Nová', text: 'řádek', library: 'g7' }), 'read_only');
  await fails(t.call('lyricon_create_song', { title: 'Nová', text: 'řádek', library: 'gx' }), 'not_found');
  const m = await ok(t.call('lyricon_create_song', { title: 'Moje', text: 'řádek' }));
  assert.equal(LC.libs.libOf(t.storage, m.id), '');
});
