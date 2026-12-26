'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { LC, run, chain, fromText } = require('./helpers.js');
const { example2, fragOf, rejects, rich } = require('./examples.js');

const codec = LC.codec;

for (const mode of ['z', 'j']) {
  test(`round-trip ${mode}: stav po dekódování je stejný`, async () => {
    const s = rich();
    const frag = await codec.encode(s, { mode });
    assert.ok(frag.startsWith(`lc1.${mode}.`));
    assert.match(frag, /^[A-Za-z0-9._-]+$/);
    const { song, warnings } = await codec.decode('https://example.org/sub/dir/#' + frag);
    assert.deepEqual(warnings, []);
    assert.equal(LC.canon.stringify(song), LC.canon.stringify(s));
    assert.equal(song.a[Object.keys(song.a).find((k) => song.a[k].n && song.a[k].n.includes('🎸'))].n, 'poznámka 🎸 𝄞');
    assert.equal(song.t, 'Píseň „o vlaku“ – ’70s');
    assert.deepEqual(song.ui, s.ui);
  });
}

test('kanoničnost: stejný stav = stejný odkaz, nezávisle na pořadí klíčů v paměti', async () => {
  const s = rich();
  // Stejný obsah, jiné pořadí klíčů objektů.
  const shuffled = JSON.parse(JSON.stringify(s, Object.keys(s).reverse()));
  const reorder = (o) => Object.fromEntries(Object.entries(o).reverse());
  shuffled.r = reorder(s.r);
  shuffled.a = reorder(s.a);
  shuffled.p = s.p;
  shuffled.c = s.c.map((c) => ({ m: reorder(c.m), t: c.t, i: c.i, ...(c.h ? { h: 1 } : {}), ...(c.n ? { n: c.n } : {}) }));
  shuffled.ui = s.ui;
  assert.equal(await codec.encode(shuffled), await codec.encode(s));
  assert.equal(await codec.encode(s, { mode: 'j' }), await codec.encode(s, { mode: 'j' }));
});

test('kanonický JSON vynechá prázdné a výchozí hodnoty', () => {
  const { song, lines } = fromText('a\nb');
  let s = chain(song, [
    { type: 'setHeart', variant: song.r[lines[0]].m, h: false },
    { type: 'setSongNote', n: '' },
    { type: 'setUi', ui: { w: 'e' } },
  ]).song;
  const json = LC.canon.stringify(s);
  assert.doesNotMatch(json, /"h"|"n"|"ui"|"c"|"f"|"o"/);
});

test('Base64URL bez paddingu, všechny délky zbytku', () => {
  for (let n = 0; n < 10; n++) {
    const bytes = new Uint8Array(n).map((_, i) => (i * 97 + 13) & 255);
    const s = codec.toBase64Url(bytes);
    assert.doesNotMatch(s, /[=+/]/);
    assert.equal(s, Buffer.from(bytes).toString('base64url'));
    assert.deepEqual(Array.from(codec.fromBase64Url(s)), Array.from(bytes));
  }
});

test('dlouhý obsah: 10 částí × 8 řádků × 3 varianty, 20 kombinací', async () => {
  let s = LC.model.createSong({ id: 'dlouha0001', now: 1 });
  const parts = Array.from({ length: 10 }, (_, p) => ({
    t: 'Část ' + (p + 1),
    lines: Array.from({ length: 8 }, (_, l) => `Řádek ${l + 1} části ${p + 1}, kde vítr fouká přes pole a louky`),
  }));
  s = run(s, { type: 'insertParts', index: 0, parts }).song;
  for (const lid of LC.model.lineOrder(s)) {
    s = run(s, { type: 'addVariant', line: lid, x: 'jiná verze: ' + LC.model.mainText(s, lid) }).song;
    s = run(s, { type: 'addVariant', line: lid, x: 'třetí verze řádku' }).song;
  }
  const order = LC.model.lineOrder(s);
  for (let k = 0; k < 20; k++) s = run(s, { type: 'addCombo', lines: order.slice(k * 4, k * 4 + 4) }).song;
  const frag = await codec.encode(s);
  const url = 'file:///home/x/lyricon/index.html#' + frag;
  const { song } = await codec.decode(url);
  assert.equal(LC.canon.stringify(song), LC.canon.stringify(s));
  // Dlouhý odkaz se pozná (hranice 8 000 znaků).
  assert.equal(codec.isLongUrl(url), url.length > 8000);
  assert.equal(codec.isLongUrl('x'.repeat(8000)), false);
  assert.equal(codec.isLongUrl('x'.repeat(8001)), true);
  assert.equal(LC.util.LONG_URL, 8000);
});

test('extractFragment přijme celou URL, #fragment i holý fragment', () => {
  assert.equal(codec.extractFragment('file:///C:/cizi/cesta/index.html#lc1.z.abc'), 'lc1.z.abc');
  assert.equal(codec.extractFragment('  #lc1.j.abc '), 'lc1.j.abc');
  assert.equal(codec.extractFragment('lc1.j.abc'), 'lc1.j.abc');
  assert.equal(codec.withFragment('http://h/a/#staré', 'lc1.z.x'), 'http://h/a/#lc1.z.x');
});

// --- negativní případy (plán kap. 3.3, kap. 7.1) ---

test('cizí prefix → not-lyricon', async () => {
  await rejects('https://example.org/#neco-jineho', 'not-lyricon');
  await rejects('', 'not-lyricon');
  await rejects('lc1.x.abc', 'not-lyricon');
  await rejects('lc0.z.abc', 'not-lyricon');
});

test('neznámá vyšší verze lc9 → newer-version', async () => {
  await rejects('lc9.z.' + fragOf({}).slice(6), 'newer-version');
  await rejects('#lc2.j.e30', 'newer-version');
});

test('poškozený Base64 → corrupt', async () => {
  const frag = await codec.encode(rich());
  await rejects(frag.slice(0, 20) + '!' + frag.slice(21), 'corrupt');
  await rejects(frag + '=', 'corrupt');
  await rejects('lc1.z.A', 'corrupt'); // délka % 4 == 1
});

test('uříznutý gzip → corrupt', async () => {
  const frag = await codec.encode(rich());
  await rejects(frag.slice(0, frag.length - 12), 'corrupt');
});

test('špatné CRC → corrupt', async () => {
  const frag = await codec.encode(rich(), { mode: 'z' });
  const bytes = codec.fromBase64Url(frag.slice(6));
  bytes[bytes.length - 6] ^= 0xff; // CRC32 je v posledních 8 bajtech
  await rejects('lc1.z.' + codec.toBase64Url(bytes), 'corrupt');
});

test('gzip bomba nad limit 2 MB → too-large (proudově, bez rozbalení všeho)', async () => {
  const big = '{"t":"' + ' '.repeat(3 * 1024 * 1024) + '"}';
  const frag = fragOf(big, 'z');
  assert.ok(frag.length < 10000);
  await rejects(frag, 'too-large');
});

test('nekomprimovaný obsah nad limit → too-large; fragment nad 4 MB znaků → too-large', async () => {
  await rejects(fragOf('"' + 'a'.repeat(2 * 1024 * 1024 + 10) + '"', 'j'), 'too-large');
  await rejects('lc1.j.' + 'A'.repeat(4 * 1024 * 1024), 'too-large');
});

test('neplatné UTF-8 a neplatný JSON → corrupt', async () => {
  await rejects('lc1.j.' + codec.toBase64Url(new Uint8Array([0x7b, 0xff, 0xfe, 0x7d])), 'corrupt');
  await rejects(fragOf('{"id":', 'j'), 'corrupt');
  await rejects(fragOf('{"id":', 'z'), 'corrupt');
});

test('text z odkazu zůstane textem: HTML, javascript:, RTL znaky beze změny', async () => {
  const { song, lines } = fromText('x');
  const evil = '<img src=x onerror=alert(1)></script>javascript:alert(1)\u202Eobráceně';
  const s = run(song, { type: 'setText', variant: song.r[lines[0]].m, x: evil }).song;
  const { song: back } = await codec.decode(await codec.encode(s));
  assert.equal(LC.model.mainText(back, lines[0]), evil);
});

test('příklad 2 přežije odkaz včetně aktivní kombinace', async () => {
  const e = example2();
  const s = run(e.song, { type: 'applyCombo', combo: e.K2 }).song;
  const { song } = await codec.decode(await codec.encode(s));
  assert.deepEqual(LC.model.activeCombos(song), [e.K2]);
});

