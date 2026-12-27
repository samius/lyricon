'use strict';
// Štítky v UI (UX štítků kap. 2–4, 6): našeptávač, sjednocení tvaru, filtr knihovny, lišty od AI.
const test = require('node:test');
const assert = require('node:assert/strict');
const LC = require('./load.js');

const G = LC.tags;
const TU = LC.tagui;

/** Knihovna z párů [štítky, čas úpravy]. @param {[string[], number][]} list */
function songs(list) {
  return list.map(([g, u], i) => ({ id: 's' + i, g, u }));
}

const LIB = songs([
  [['Dejavu', 'rozepsáno'], 10],
  [['Dejavu', 'hotovo'], 9],
  [['Rosa nocturna', 'hotovo'], 8],
  [['hotovo', 'setlist'], 7],
  [['nápad'], 6],
  [['Rosa nocturna', 'rozepsáno'], 5],
  [[], 4],
]);

test('sjednocení: napsaný tvar se uloží jako existující, nový se jen vyčistí', () => {
  const lib = G.library(LIB);
  assert.equal(TU.unify('HOTOVO', lib), 'hotovo');
  assert.equal(TU.unify('  #dejavu ', lib), 'Dejavu');
  assert.equal(TU.unify('hotovó', lib), 'hotovó', 'diakritika se rozlišuje');
  assert.equal(TU.unify('nový   štítek', lib), 'nový štítek');
  assert.equal(TU.unify(' , ', lib), '');
  assert.equal(TU.unify('x'.repeat(40), lib), 'x'.repeat(30));
});

test('zobrazovaný tvar: nejčastější, při shodě z naposledy upravené písně', () => {
  const lib = G.library(songs([[['Hotovo'], 1], [['hotovo'], 2], [['hotovo'], 3], [['Nápad'], 5], [['nápad'], 4]]));
  assert.equal(TU.display('HOTOVO', lib), 'hotovo');
  assert.equal(TU.display('nápad', lib), 'Nápad');
  assert.equal(TU.display('neznámý', lib), 'neznámý');
});

test('našeptávač bez textu: nejpoužívanější štítky, které píseň nemá (max. 8, pak abecedně)', () => {
  const lib = G.library(LIB);
  const r = TU.suggest(lib, ['DEJAVU'], '');
  assert.deepEqual(r.items.map((x) => [x.tag, x.songs]), [['hotovo', 3], ['Rosa nocturna', 2], ['rozepsáno', 2], ['nápad', 1], ['setlist', 1]]);
  assert.equal(r.create, null);
  const many = G.library(songs(Array.from({ length: 12 }, (_, i) => [['t' + String(i).padStart(2, '0')], i])));
  assert.equal(TU.suggest(many, [], '').items.length, TU.MAX_SUGGEST);
});

test('našeptávač s textem: kdekoli ve štítku, bez diakritiky a velikosti písmen, nejdřív od začátku slova', () => {
  const lib = G.library(LIB);
  assert.deepEqual(TU.suggest(lib, [], 'ROZEP').items.map((x) => x.tag), ['rozepsáno']);
  // „no“: Rosa nocturna (začátek slova) před rozepsáno (uvnitř slova, bez diakritiky).
  assert.deepEqual(TU.suggest(lib, [], 'no').items.map((x) => x.tag), ['Rosa nocturna', 'rozepsáno']);
  // „S“: od začátku slova „setlist“ (1 píseň) před shodami uvnitř slova (2 písně, pak abecedně).
  assert.deepEqual(TU.suggest(lib, [], 'S').items.map((x) => x.tag), ['setlist', 'Rosa nocturna', 'rozepsáno']);
  assert.deepEqual(TU.suggest(lib, [], 'NAP').items.map((x) => x.tag), ['nápad'], 'diakritika se při hledání ignoruje');
  assert.equal(TU.suggest(lib, [], 'ro').create, 'ro', 'Vytvořit „ro“');
});

test('našeptávač: přesná shoda bez Vytvořit, štítek písně se nenabízí a pozná se', () => {
  const lib = G.library(LIB);
  const r = TU.suggest(lib, [], 'Hotovo');
  assert.equal(r.items[0].tag, 'hotovo');
  assert.equal(r.create, null);
  const own = TU.suggest(lib, ['hotovo'], 'HOTOVO');
  assert.equal(own.has, true);
  assert.equal(own.create, null);
  assert.ok(!own.items.some((x) => x.tag === 'hotovo'));
  // Jiná diakritika = jiný štítek: nabídne existující „hotovo“ i Vytvořit „hotovó“.
  const acc = TU.suggest(lib, [], 'hotovó');
  assert.equal(acc.create, 'hotovó');
  assert.ok(acc.items.some((x) => x.tag === 'hotovo'));
});

test('pole: řídicí znaky pryč, nejvýš 30 znaků (emoji = 1), počítadlo od 25', () => {
  assert.equal(TU.fieldText('a\tb'), 'a b');
  assert.equal(TU.fieldText('🎸'.repeat(35)), '🎸'.repeat(30));
  assert.equal(TU.counter('x'.repeat(24)), '');
  assert.equal(TU.counter('x'.repeat(27)), '27/30');
});

test('filtr: A zároveň, počty „kolik zůstane“, neexistující štítek se z filtru vyřadí', () => {
  const lib = G.library(LIB);
  const none = TU.filter(LIB, [], lib);
  assert.equal(none.active, false);
  assert.equal(none.hits.size, LIB.length);
  assert.deepEqual(none.chips.slice(0, 2).map((c) => [c.tag, c.n]), [['hotovo', 3], ['Dejavu', 2]]);
  const f = TU.filter(LIB, ['dejavu'], lib);
  assert.deepEqual([...f.hits], ['s0', 's1']);
  const n = Object.fromEntries(f.chips.map((c) => [c.tag, [c.n, c.on]]));
  assert.deepEqual(n.Dejavu, [2, true]);
  assert.deepEqual(n.hotovo, [1, false]);
  assert.deepEqual(n.rozepsáno, [1, false]);
  assert.deepEqual(n.nápad, [0, false], 'čip s 0 – kliknutím nevznikne prázdný výsledek');
  const both = TU.filter(LIB, ['dejavu', 'hotovo'], lib);
  assert.deepEqual([...both.hits], ['s1']);
  const gone = TU.filter(LIB, ['dejavu', 'smazaný'], lib);
  assert.deepEqual(gone.sel, ['dejavu']);
});

test('výběr filtru: překreslení ho nemění, štítek dočasně mimo knihovnu se po návratu znovu uplatní', () => {
  const lib = G.library(LIB);
  const f = TU.createFilter();
  assert.deepEqual([f.open, f.sel], [false, []]);
  f.toggle(f.view(LIB, lib), 'nápad');
  assert.deepEqual([...f.view(LIB, lib).hits], ['s4']);
  // Jiná karta, synchronizace nebo Vrátit: poslední píseň se štítkem ho na chvíli nemá.
  const without = LIB.map((s) => (s.id === 's4' ? { ...s, g: [] } : s));
  const gone = f.view(without, G.library(without));
  assert.equal(gone.active, false, 'štítek, který v knihovně není, nefiltruje');
  assert.equal(gone.hits.size, LIB.length);
  // Další překreslení se štítkem zpět: filtr platí dál, ne všechny písně.
  const back = f.view(LIB, lib);
  assert.equal(back.active, true);
  assert.deepEqual([...back.hits], ['s4']);
  assert.deepEqual(back.chips.filter((c) => c.on).map((c) => c.tag), ['nápad']);
});

test('výběr filtru: klik na čip a Zrušit pracují se zobrazeným výběrem (štítek mimo knihovnu vypadne)', () => {
  const lib = G.library(LIB);
  const f = TU.createFilter();
  f.toggle(f.view(LIB, lib), 'dejavu');
  f.toggle(f.view(LIB, lib), 'hotovo');
  assert.deepEqual([...f.view(LIB, lib).hits], ['s1']);
  f.toggle(f.view(LIB, lib), 'hotovo');
  assert.deepEqual([...f.view(LIB, lib).hits], ['s0', 's1']);
  // Štítek dejavu v knihovně chybí: klik na jiný čip ho z výběru vyřadí, po návratu už nefiltruje.
  const without = LIB.map((s) => ({ ...s, g: s.g.filter((t) => t !== 'Dejavu') }));
  f.toggle(f.view(without, G.library(without)), 'setlist');
  assert.deepEqual(f.sel, ['setlist']);
  assert.deepEqual([...f.view(LIB, lib).hits], ['s3']);
  f.clear();
  assert.deepEqual(f.sel, []);
  assert.equal(f.view(LIB, lib).active, false);
});

/** sessionStorage karty v paměti. */
function memStorage() {
  const m = new Map();
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

test('výběr filtru se pamatuje v úložišti karty a po obnovení stránky se vrátí', () => {
  const lib = G.library(LIB);
  const st = memStorage();
  const f = TU.createFilter(st);
  f.toggle(f.view(LIB, lib), 'dejavu');
  f.toggle(f.view(LIB, lib), 'hotovo');
  assert.equal(st.getItem(TU.FILTER_KEY), JSON.stringify(['dejavu', 'hotovo']));
  assert.equal(TU.FILTER_KEY.startsWith('lyricon:'), true);
  // Obnovení stránky: nový filtr, stejné úložiště.
  const g = TU.createFilter(st);
  assert.deepEqual(g.sel, [], 'před obnovením prázdný');
  g.restore(lib);
  assert.deepEqual(g.sel, ['dejavu', 'hotovo']);
  assert.deepEqual([...g.view(LIB, lib).hits], ['s1']);
  // Zrušení filtru klíč smaže, stejně jako odebrání posledního štítku.
  g.clear();
  assert.equal(st.m.has(TU.FILTER_KEY), false);
  g.toggle(g.view(LIB, lib), 'nápad');
  assert.equal(st.m.has(TU.FILTER_KEY), true);
  g.toggle(g.view(LIB, lib), 'nápad');
  assert.equal(st.m.has(TU.FILTER_KEY), false);
});

test('obnovení filtru: štítek, který v knihovně už není, se tiše vynechá; vadný záznam nic nevybere', () => {
  const lib = G.library(LIB);
  const st = memStorage();
  st.setItem(TU.FILTER_KEY, JSON.stringify(['dejavu', 'smazaný', 'dejavu', 7]));
  const f = TU.createFilter(st);
  f.restore(lib);
  assert.deepEqual(f.sel, ['dejavu']);
  assert.equal(st.getItem(TU.FILTER_KEY), JSON.stringify(['dejavu']), 'úložiště odpovídá výběru');
  st.setItem(TU.FILTER_KEY, JSON.stringify(['smazaný']));
  const g = TU.createFilter(st);
  g.restore(lib);
  assert.deepEqual(g.sel, []);
  assert.equal(st.m.has(TU.FILTER_KEY), false, 'nic nezbylo: klíč pryč');
  for (const bad of ['{', '"x"', '{"a":1}']) {
    st.setItem(TU.FILTER_KEY, bad);
    const h = TU.createFilter(st);
    h.restore(lib);
    assert.deepEqual(h.sel, [], bad);
  }
  // Bez úložiště (nebo s úložištěm, které hází) filtr funguje jen v paměti.
  const none = TU.createFilter();
  none.toggle(none.view(LIB, lib), 'nápad');
  none.restore(lib);
  assert.deepEqual(none.sel, ['nápad']);
  const boom = { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); }, removeItem() { throw new Error('x'); } };
  const b = TU.createFilter(boom);
  b.toggle(b.view(LIB, lib), 'nápad');
  b.restore(lib);
  b.clear();
  assert.deepEqual(b.sel, []);
});

test('filtr: velikost písmen se nerozlišuje (smíšené tvary z odkazu)', () => {
  const mixed = songs([[['Hotovo'], 1], [['hotovo'], 2], [['HOTOVO', 'x'], 3]]);
  const lib = G.library(mixed);
  assert.equal(TU.filter(mixed, [G.key('Hotovo')], lib).hits.size, 3);
  assert.equal(lib.get('hotovo').tag, 'HOTOVO', 'při shodě tvar z naposledy upravené písně');
});

test('zkrácení čipu na 18 znaků s trojtečkou', () => {
  assert.equal(TU.short('Rosa nocturna'), 'Rosa nocturna');
  const s = TU.short('Velmi dlouhý název štítku k písni');
  assert.equal(Array.from(s).length <= 18, true);
  assert.ok(s.endsWith('…'));
});

test('lišty od AI: přidán, odebrán, změněno; přidané klíče pro ✦', () => {
  assert.equal(TU.aiText(['nápad'], ['nápad', 'hotovo'], 'Zimní'), 'AI přidala štítek „hotovo“ k „Zimní“.');
  assert.equal(TU.aiText(['nápad', 'x'], ['x'], 'Zimní'), 'AI odebrala štítek „nápad“ z „Zimní“.');
  assert.equal(TU.aiText(['nápad'], ['hotovo'], 'Zimní'), 'AI změnila štítky u „Zimní“.');
  assert.equal(TU.aiText(['a'], ['A'], ''), 'AI změnila štítky u „Bez názvu“.', 'jen jiný tvar = změna');
  assert.deepEqual(TU.addedKeys(['Nápad'], ['nápad', 'Hotovo']), ['hotovo']);
});
