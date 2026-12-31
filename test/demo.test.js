'use strict';
// Ukázková píseň „Marešův Blues“: platná píseň s variantami, akordy (i za koncem řádku), důrazem,
// srdíčky s hlasy, pojmenovanými kombinacemi, poznámkami a vzkazem k písni.
const test = require('node:test');
const assert = require('node:assert/strict');
const { LC } = require('./helpers.js');

const TITLE = 'Marešův Blues';
/** Text řádku hlavní varianty / všech variant bez značek důrazu (ukázka má zapnuté důrazné slabiky). */
const read = (x) => LC.stress.readText(x);
const mainOf = (s, lid) => read(s.a[s.r[lid].m].x);
const textsOf = (s, lid) => s.r[lid].v.map((v) => read(s.a[v].x));
const kOf = (s, v) => (s.a[v].k || []).map((c) => c[0] + c[1]).join(' ');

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

test('ukázka: Sloka 1, 9 řádků, bez štítků, vzkaz k písni od FŠ', () => {
  const s = LC.demo.create();
  assert.deepEqual(s.p.map((p) => p.t), ['Sloka 1']);
  const lids = LC.model.lineOrder(s);
  assert.equal(lids.length, 9);
  assert.deepEqual(lids.map((l) => s.r[l].v.length), [2, 3, 2, 2, 3, 3, 2, 2, 1]);
  assert.deepEqual(textsOf(s, lids[1]), ['Kde domov můj', 'To nevím sám', 'Nepovím vám']);
  assert.deepEqual(lids.map((l) => mainOf(s, l)), [
    'Kde domov mám', 'Nepovím vám', 'Voda hučí po lučinách', 'Bory šumí po skalinách', 'V sadě skví se jara květ',
    'Zemský ráj to na pohled', 'A to je ta krásná země', 'Země česká, domov můj', 'Země česká, domov můj',
  ]);
  assert.equal(s.g, undefined);
  assert.equal(s.n, 'To není špatné... to nasdílej celému národu\n\nJAS: Ještě druhou sloku a bude z toho virál');
  assert.equal(s.nb, 'FŠ');
});

test('ukázka: akordy hlavních variant, F na konci řádků 7 a 8 (za koncem textu), varianty bez akordů', () => {
  const s = LC.demo.create();
  const lids = LC.model.lineOrder(s);
  const first = lids.map((l) => s.r[l].v[0]);
  assert.deepEqual(first.map((v) => kOf(s, v)), [
    '1C 11G7', '11C', '5F 15C', '5F 16C', '7G7 20C', '7G7 19C', '5E 18Ami 22F', '5C 12G7 18Ami 21F', '5C 12G7 18C',
  ]);
  for (const l of lids) for (const v of s.r[l].v.slice(1)) assert.equal(s.a[v].k, undefined, read(s.a[v].x));
  const txt = LC.text.toTxt(s, { chords: true });
  assert.match(txt, /^ {5}E {12}Ami {2}F\nA to je ta krásná země$/m);
  assert.match(txt, /^ {5}C {6}G7 {4}Ami {2}F\nZemě česká, domov můj$/m);
  assert.match(txt, /^ {5}C {6}G7 {4}C\nZemě česká, domov můj$/m);
});

test('ukázka: pět kombinací, srdíčka s hlasy FŠ, poznámky FŠ a JKT', () => {
  const s = LC.demo.create();
  const lids = LC.model.lineOrder(s);
  assert.deepEqual(s.c.map((c) => c.t), ['final?', 'mám-sám', 'mám-vám', 'Cestovatelská', 'byrokracie']);
  assert.deepEqual(s.c.filter((c) => c.h).map((c) => [c.t, c.hb]), [['mám-vám', ['FŠ']], ['byrokracie', ['FŠ']]]);
  /** @param {string} t */
  const comboText = (t) => {
    const c = s.c.find((k) => k.t === t);
    return lids.filter((l) => l in c.m).map((l) => `${lids.indexOf(l) + 1} ${read(s.a[c.m[l]].x)}`);
  };
  assert.deepEqual(comboText('mám-sám'), ['1 Kde domov mám', '2 To nevím sám']);
  assert.deepEqual(comboText('byrokracie'), ['1 Kde domov mám', '2 To nevím sám', '5 Své trvalé bydliště', '6 Zjistím zítra na poště']);
  assert.equal(comboText('final?').length, 9);
  assert.deepEqual(comboText('Cestovatelská').slice(2, 4), ['3 Tam za vodou, za lučinou', '4 Sbalím batoh se svačinou']);
  const vs = Object.values(s.a);
  assert.deepEqual(vs.filter((v) => v.h).map((v) => [read(v.x), v.hb]), [['Země česká, domov můj', ['FŠ']]]);
  assert.deepEqual(vs.filter((v) => v.n).map((v) => [read(v.x), v.n, v.nb]).sort(), [
    ['To nevím sám', 'Tady bych zopakoval první verš', 'FŠ'],
    ['Voda hučí po lučinách', 'Asi by mohla hučet i jinde, ale na "skalinách" není žádnej jinej rým', 'JKT'],
    ['Své trvalé bydliště', 'tohle mi k těm skalinám moc nesedí, dávám to do sekce Byrokratická', 'FŠ'],
    ['Země česká, domov můj', 'To opakování tomů dá grády', 'FŠ'],
  ].sort());
});

test('každá ukázka má vlastní id (dvě otevření = dvě písně)', () => {
  assert.notEqual(LC.demo.create().id, LC.demo.create().id);
});

test('ukázka: zapnuté důrazné slabiky (HUčí, +Kde) a počet slabik', () => {
  const s = LC.demo.create();
  assert.equal(s.st, 1);
  assert.equal(s.sy, 1);
  assert.equal(s.lg, undefined);
  const lids = LC.model.lineOrder(s);
  assert.equal(s.a[s.r[lids[2]].v[0]].x, 'Voda HUčí po luČInách');
  assert.equal(s.a[s.r[lids[0]].v[0]].x, '+Kde domov můj');
  const stressed = (x) => LC.stress.segments(x, 'read').filter((p) => p.on).map((p) => p.t);
  assert.deepEqual(stressed('Voda HUčí po luČInách'), ['hu', 'či']);
});
