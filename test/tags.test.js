'use strict';
// v1.2 krok 1: štítky písně – pravidla (UX štítků kap. 1), pole `g` v odkazu, souboru a synchronizaci.
const test = require('node:test');
const assert = require('node:assert/strict');
const { LC, NOW, run, fromText } = require('./helpers.js');

const G = LC.tags;

test('čištění: mezery, úvodní #, čárka a konce řádků; diakritika a emoji zůstanou', () => {
  assert.equal(G.clean('  Rosa   nocturna '), 'Rosa nocturna');
  assert.equal(G.clean('#setlist'), 'setlist');
  assert.equal(G.clean('## hotovo'), 'hotovo');
  assert.equal(G.clean('a,b'), 'a b');
  assert.equal(G.clean('řádek\nnový'), 'řádek nový');
  assert.equal(G.clean('rozepsáno 🎸'), 'rozepsáno 🎸');
  assert.equal(G.clean('café'), 'café', 'NFC');
  assert.equal(G.clean(',#'), '', 'samotný # není štítek');
  assert.equal(G.clean('# #x'), 'x', 'úvodní # a mezery opakovaně');
  assert.equal(G.clean('# # #'), '');
  for (const x of ['# #x', ' ## # a#b ', '#', 'a  b', ', # ,x']) assert.equal(G.clean(G.clean(x)), G.clean(x), 'clean je idempotentní: ' + x);
  assert.deepEqual(G.normalizeList(['# #x', 'x']), ['x'], 'po vyčištění stejný štítek jen jednou');
});

test('limity: 30 znaků (emoji = 1 znak) a 10 štítků; duplicity bez ohledu na velikost písmen', () => {
  assert.equal(G.cut('x'.repeat(40)), 'x'.repeat(30));
  assert.equal(G.cut('🎸'.repeat(31)), '🎸'.repeat(30));
  const list = G.normalizeList(['Hotovo', 'hotovo', 'HOTOVO', '', '  ', 5, null, 'hotovó', ...Array.from({ length: 12 }, (_, i) => 't' + i)]);
  assert.deepEqual(list.slice(0, 2), ['Hotovo', 'hotovó'], 'první tvar vyhrává, diakritika se rozlišuje');
  assert.equal(list.length, 10);
  assert.deepEqual(G.normalizeList('Dejavu'), []);
});

test('klíč (velikost písmen ne, diakritika ano) a hledání bez diakritiky', () => {
  assert.equal(G.key('Hotovo'), G.key('hotovo'));
  assert.notEqual(G.key('hotovo'), G.key('hotovó'));
  assert.equal(G.key('ŘÍJEN'), 'říjen');
  assert.ok(G.fold('Rozepsáno').includes(G.fold('rozepsa')));
});

test('knihovna: zobrazovaný tvar = nejčastější, při shodě z naposledy upravené písně; počet písní', () => {
  const lib = G.library([
    { g: ['Hotovo', 'Dejavu'], u: 1 },
    { g: ['hotovo'], u: 3 },
    { g: ['Hotovo'], u: 2 },
    { g: ['dejavu'], u: 5 },
    { u: 9 },
  ]);
  assert.deepEqual(lib.get('hotovo'), { tag: 'Hotovo', songs: 3 });
  assert.deepEqual(lib.get('dejavu'), { tag: 'dejavu', songs: 2 }, 'shoda 1:1 → naposledy upravená');
  assert.equal(lib.size, 2);
});

test('filtr A zároveň, bez ohledu na velikost písmen', () => {
  const s = { g: ['Dejavu', 'hotovo'] };
  assert.ok(G.matches(s, ['dejavu']));
  assert.ok(G.matches(s, ['DEJAVU', 'Hotovo']));
  assert.ok(!G.matches(s, ['dejavu', 'nápad']));
  assert.ok(G.matches({}, []));
  assert.ok(!G.matches({}, ['x']));
});

test('op setTags: normalizuje, prázdný seznam pole odstraní; ostatní obsah se nemění', () => {
  const { song } = fromText('a\nb');
  const s1 = run(song, { type: 'setTags', tags: [' #Dejavu ', 'dejavu', 'nápad'] }).song;
  assert.deepEqual(s1.g, ['Dejavu', 'nápad']);
  assert.equal(s1.u, NOW);
  const s2 = run(s1, { type: 'setTags', tags: [] }).song;
  assert.equal('g' in s2, false);
  assert.equal(LC.canon.contentKey(s2), LC.canon.contentKey(song));
  assert.notEqual(LC.canon.contentKey(s1), LC.canon.contentKey(song), 'štítky jsou obsah písně (synchronizace je nese)');
});

test('odkaz: starý bez štítků se otevře; štítky přežijí lc1.z, lc1.j i .lyricon v kanonickém tvaru (za ui, verze lc1)', async () => {
  const { song } = fromText('a\nb', 'Noční vlak');
  const old = await LC.codec.encode(song);
  assert.match(old, /^lc1\.z\./);
  assert.equal((await LC.codec.decode(old)).song.g, undefined);

  const tagged = { ...run(song, { type: 'setTags', tags: ['Dejavu', 'hotovo'] }).song, ui: { w: 'f' } };
  const json = LC.canon.stringify(tagged);
  assert.match(json, /"ui":\{"w":"f"\},"g":\["Dejavu","hotovo"\]\}$/);
  for (const frag of [await LC.codec.encode(tagged), LC.codec.encodeSync(tagged)]) {
    assert.match(frag, /^lc1\./);
    const back = (await LC.codec.decode(frag)).song;
    assert.deepEqual(back.g, ['Dejavu', 'hotovo']);
    assert.equal(LC.canon.stringify(back), json);
  }
  const file = LC.codec.decodeFile(LC.codec.encodeFile(tagged)).song;
  assert.deepEqual(file.g, ['Dejavu', 'hotovo']);
});

test('štítky z cizího odkazu projdou pravidly: zkrátí se, sjednotí, 11. a další vypadnou, bez varování', () => {
  const { song } = fromText('a');
  const raw = JSON.parse(LC.canon.stringify(song));
  raw.g = ['#Dejavu', 'DEJAVU', 'x'.repeat(50), 7, ...Array.from({ length: 12 }, (_, i) => 't' + i)];
  const { song: v, warnings } = LC.validate.validateSong(raw);
  assert.deepEqual(warnings, []);
  assert.equal(v.g.length, 10);
  assert.deepEqual(v.g.slice(0, 3), ['Dejavu', 'x'.repeat(30), 't0']);
  raw.g = 'Dejavu';
  assert.equal(LC.validate.validateSong(raw).song.g, undefined, 'ne-pole se tiše vynechá');
  raw.g = [];
  assert.equal(LC.validate.validateSong(raw).song.g, undefined);
});

test('synchronizace: otisk písně se změní se štítky a soubor v úložišti je nese', async () => {
  const { song } = fromText('a');
  const tagged = run(song, { type: 'setTags', tags: ['setlist'] }).song;
  assert.notEqual(LC.sync.fingerprintInput(song), LC.sync.fingerprintInput(tagged));
  assert.match(LC.sync.fileText(tagged), /"g": \[\s*"setlist"\s*\]/);
});
