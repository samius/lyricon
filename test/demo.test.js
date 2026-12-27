'use strict';
// Ukázková píseň: rozepsaná pracovní verze hymny (volné dílo), platná píseň s variantami, srdíčky,
// pojmenovanými kombinacemi a poznámkami.
const test = require('node:test');
const assert = require('node:assert/strict');
const { LC } = require('./helpers.js');

const TITLE = 'Marešův song';
/** Text řádku hlavní varianty / všech variant bez značek důrazu (ukázka má zapnuté důrazné slabiky). */
const read = (x) => LC.stress.readText(x);
const mainOf = (s, lid) => read(s.a[s.r[lid].m].x);
const textsOf = (s, lid) => s.r[lid].v.map((v) => read(s.a[v].x));

test('ukázka je platná píseň a projde odkazem beze změny', async () => {
  const s = LC.demo.create({ id: 'ukazka0001', now: 1766750000000 });
  const { song, warnings } = LC.validate.validateSong(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(warnings, []);
  assert.equal(song.t, TITLE);
  assert.equal(LC.demo.TITLE, TITLE);
  const url = 'file:///x/index.html#' + (await LC.codec.encode(s));
  const back = (await LC.codec.decode(url)).song;
  assert.equal(LC.canon.contentKey(back), LC.canon.contentKey(s));
});

test('ukázka: jedna Sloka, 9 řádků (8 s variantami), štítky a kredit v poznámce písně', () => {
  const s = LC.demo.create();
  assert.deepEqual(s.p.map((p) => p.t), ['Sloka']);
  const lids = LC.model.lineOrder(s);
  assert.equal(lids.length, 9);
  assert.deepEqual(lids.map((l) => s.r[l].v.length), [2, 5, 5, 5, 4, 5, 2, 2, 1]);
  assert.deepEqual(textsOf(s, lids[0]), ['Kde domov můj,', 'Kde domov mám,']);
  assert.deepEqual(textsOf(s, lids[8]), ['Země česká, domov můj!']);
  assert.deepEqual(s.g, ['hymna', 'rozepsáno']);
  assert.equal(s.n, 'text J. K. Tyl, hudba F. Škroup, volné dílo');
  assert.ok(!s.nb);
});

test('ukázka: sedm pojmenovaných kombinací, použitá je Pracovní verze, Originál vrátí Tylův text', () => {
  const s = LC.demo.create();
  const lids = LC.model.lineOrder(s);
  assert.deepEqual(s.c.map((c) => c.t), ['Originál (J. K. Tyl, 1834)', 'Pracovní verze', 'S mapou', 'Kartografická', 'Cestovatelská', 'Filozofická', 'Úřední']);
  assert.deepEqual(LC.model.activeCombos(s), [s.c[1].i]);
  assert.deepEqual(s.c.filter((c) => c.h).map((c) => [c.t, c.hb]), [['Pracovní verze', ['JKT']], ['Úřední', ['FŠ']]]);
  assert.deepEqual(lids.slice(0, 8).map((l) => mainOf(s, l)), [
    'Kde domov mám,', 'to nevím sám.', 'Tam za vodou, za lučinou,', 'sbalím batoh se svačinou,',
    'Vidím známý hlohu květ,', 'tudy už jsem jednou šel!', 'A tu cosi svitlo ve mně,', 'Vždyť je to můj vlastní dům!',
  ]);
  const orig = LC.ops.apply(s, { type: 'applyCombo', combo: s.c[0].i }).song;
  assert.deepEqual(lids.map((l) => mainOf(orig, l)), [
    'Kde domov můj,', 'kde domov můj?', 'Voda hučí po lučinách,', 'bory šumí po skalinách,',
    'V sadě skví se jara květ,', 'zemský ráj to na pohled!', 'A to je ta krásná země,', 'země česká, domov můj!', 'Země česká, domov můj!',
  ]);
  /** @param {string} t */
  const comboText = (t) => {
    const c = s.c.find((k) => k.t === t);
    return lids.filter((l) => l in c.m).map((l) => `${lids.indexOf(l) + 1} ${read(s.a[c.m[l]].x)}`);
  };
  assert.deepEqual(comboText('S mapou'), ['3 vybaven jsa mapou starou,', '4 vydám se tam přímou čarou.']);
  assert.deepEqual(comboText('Kartografická'), ['3 Voda hučí po lučinách,', '4 bory šumí po skalinách,', '5 Takových míst máme dost,', '6 chtělo by to přesnější popis.']);
  assert.deepEqual(comboText('Cestovatelská'), ['1 Kde domov mám,', '2 to nevím sám.', '3 Sbalím batoh se svačinou,', '4 vydám se tam za rodinou.']);
  assert.deepEqual(comboText('Filozofická'), ['1 Kde domov mám,', '2 to nevím sám.', '3 Kdybych věděl, kde se skrývá,', '4 sotva bych se tázal zpěvem.']);
  assert.deepEqual(comboText('Úřední'), ['1 Kde domov mám,', '2 to dobře znám.', '5 Kde však mám své bydliště,', '6 zjistím zítra na poště.']);
});

test('ukázka: srdíčka s hlasy FŠ a JKT, poznámky spoluautorů u variant', () => {
  const s = LC.demo.create();
  const vs = Object.values(s.a);
  assert.deepEqual(vs.filter((v) => v.h).map((v) => [v.x, v.hb]).sort(), [
    ['A tu cosi svitlo ve mně,', ['FŠ', 'JKT']], ['Tam za vodou, za lučinou,', ['JKT']], ['to nevím sám.', ['FŠ']],
  ].sort());
  const noted = vs.filter((v) => v.n).map((v) => [read(v.x), v.n, v.nb]);
  assert.deepEqual(noted.sort(), [
    ['Kde domov mám,', 'První dva verše bych ponechal shodné. Hudbu už mám.', 'FŠ'],
    ['vybaven jsa mapou starou,', 'Mapu mám, jen nevím, kterým koncem nahoru.', 'JKT'],
  ].sort());
});

test('každá ukázka má vlastní id (dvě otevření = dvě písně)', () => {
  assert.notEqual(LC.demo.create().id, LC.demo.create().id);
});

test('ukázka: zapnuté důrazné slabiky, pár důrazů (DOmov), počet slabik variant řádku 6', () => {
  const s = LC.demo.create();
  assert.equal(s.st, 1);
  assert.equal(s.lg, undefined);
  const lids = LC.model.lineOrder(s);
  const raw = (lid) => s.r[lid].v.map((v) => s.a[v].x);
  assert.deepEqual(raw(lids[0]), ['Kde DOmov můj,', 'Kde DOmov mám,']);
  assert.equal(raw(lids[1])[0], 'kde DOmov můj?');
  assert.deepEqual(raw(lids[8]), ['ZEmě česká, DOmov můj!']);
  const stressed = (x) => LC.stress.segments(x, 'read').filter((p) => p.on).map((p) => p.t);
  assert.deepEqual(stressed('Kde DOmov mám,'), ['do']);
  assert.deepEqual(stressed('ZEmě česká, DOmov můj!'), ['Ze', 'do']);
  // Počet slabik (UX přízvuků kap. 14 bod 12): jen se zobrazí, nic se neporovnává.
  const counts = raw(lids[5]).map((x) => LC.syllables.count(x, { st: true }).n);
  assert.deepEqual(counts, [7, 7, 9, 9, 7]);
});
