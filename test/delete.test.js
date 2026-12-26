'use strict';
// Smazání varianty/řádku/části a kombinace (rozhodnutí PM 1, plán 2.3, UX 4.3).
const test = require('node:test');
const assert = require('node:assert/strict');
const { LC, run, fromText } = require('./helpers.js');

const M = LC.model;

/** Tři řádky, B má varianty B1/B2; K1 = A+B1+C (3 řádky), K2 = A+B1 (2 řádky), K3 = B2+C. */
function setup() {
  let { song, lines } = fromText('A\nB1\nC');
  const [la, lb, lc] = lines;
  const A = song.r[la].m, B1 = song.r[lb].m, C = song.r[lc].m;
  const rb = run(song, { type: 'addVariant', line: lb, x: 'B2' });
  song = rb.song;
  const B2 = rb.created[0];
  const k = [];
  for (const m of [{ [la]: A, [lb]: B1, [lc]: C }, { [la]: A, [lb]: B1 }, { [lb]: B2, [lc]: C }]) {
    const r = run(song, { type: 'addCombo', m });
    song = r.song;
    k.push(r.created[0]);
  }
  return { song, la, lb, lc, A, B1, B2, C, K1: k[0], K2: k[1], K3: k[2] };
}

test('affectedCombos před smazáním varianty: kdo ztratí řádek, kdo zanikne', () => {
  const e = setup();
  const aff = LC.ops.affectedCombos(e.song, { type: 'deleteVariant', variant: e.B1 });
  assert.deepEqual(aff.map((x) => [x.i, x.effect, x.left]), [
    [e.K1, 'line-removed', 2],
    [e.K2, 'deleted', 1],
  ]);
  // K3 obsahuje řádek B, ale s jinou variantou → nedotčena.
  assert.ok(!aff.some((x) => x.i === e.K3));
});

test('smazání varianty: z kombinace vypadne jen řádek, kombinace s 1 řádkem zanikne', () => {
  const e = setup();
  const s = run(e.song, { type: 'deleteVariant', variant: e.B1 }).song;
  assert.equal(s.a[e.B1], undefined);
  assert.deepEqual(s.r[e.lb].v, [e.B2]);
  // Byla hlavní → hlavní je první zbývající.
  assert.equal(s.r[e.lb].m, e.B2);
  const ids = M.combos(s).map((c) => c.i);
  assert.deepEqual(ids, [e.K1, e.K3]);
  assert.deepEqual(M.combos(s)[0].m, { [e.la]: e.A, [e.lc]: e.C });
  assert.deepEqual(M.combos(s)[1].m, { [e.lb]: e.B2, [e.lc]: e.C });
});

test('smazání varianty je jeden krok Zpět a vrátí přesně původní stav', () => {
  const e = setup();
  const h = LC.history.createHistory(e.song);
  h.commit(run(e.song, { type: 'deleteVariant', variant: e.B1 }).song);
  assert.ok(h.canUndo);
  assert.deepEqual(h.undo(), e.song);
  assert.ok(!h.canUndo);
  assert.ok(h.canRedo);
  assert.equal(M.combos(h.redo()).length, 2);
});

test('poslední variantu řádku smazat nejde', () => {
  const e = setup();
  assert.throws(() => run(e.song, { type: 'deleteVariant', variant: e.A }), { code: 'op' });
});

test('smazání nehlavní varianty hlavní nemění', () => {
  const e = setup();
  const s = run(e.song, { type: 'deleteVariant', variant: e.B2 }).song;
  assert.equal(s.r[e.lb].m, e.B1);
  // K3 = B2 + C → zbyl by 1 řádek → zanikne.
  assert.deepEqual(M.combos(s).map((c) => c.i), [e.K1, e.K2]);
});

test('smazání řádku: stejné pravidlo pro všechny kombinace s tímto řádkem', () => {
  const e = setup();
  const aff = LC.ops.affectedCombos(e.song, { type: 'deleteLine', line: e.lb });
  assert.deepEqual(aff.map((x) => [x.i, x.effect]), [
    [e.K1, 'line-removed'],
    [e.K2, 'deleted'],
    [e.K3, 'deleted'],
  ]);
  const s = run(e.song, { type: 'deleteLine', line: e.lb }).song;
  assert.equal(s.r[e.lb], undefined);
  assert.equal(s.a[e.B1], undefined);
  assert.equal(s.a[e.B2], undefined);
  assert.deepEqual(M.combos(s).map((c) => c.i), [e.K1]);
  assert.deepEqual(s.p[0].r, [e.la, e.lc]);
});

test('smazání části: všechny její řádky, kombinace bez nich zaniknou, UI stav se uklidí', () => {
  let { song, lines } = fromText('a\nb\n\nc\nd');
  song = run(song, { type: 'addCombo', lines: [lines[0], lines[2]] }).song;
  song = run(song, { type: 'addCombo', lines: [lines[2], lines[3]] }).song;
  song = run(song, { type: 'setUi', ui: { s: lines[2], d: [lines[0], lines[3]] } }).song;
  const part2 = song.p[1].i;
  const aff = LC.ops.affectedCombos(song, { type: 'deletePart', part: part2 });
  assert.deepEqual(aff.map((x) => x.effect), ['deleted', 'deleted']);
  const s = run(song, { type: 'deletePart', part: part2 }).song;
  assert.equal(s.p.length, 1);
  assert.equal(s.c, undefined);
  assert.deepEqual(s.ui, { d: [lines[0]] });
  assert.deepEqual(Object.keys(s.r).sort(), [lines[0], lines[1]].sort());
});

test('smazání kombinace a affectedCombos pro ni', () => {
  const e = setup();
  assert.deepEqual(LC.ops.affectedCombos(e.song, { type: 'deleteCombo', combo: e.K2 }).map((x) => x.effect), ['deleted']);
  const s = run(e.song, { type: 'deleteCombo', combo: e.K2 }).song;
  assert.deepEqual(M.combos(s).map((c) => c.i), [e.K1, e.K3]);
  assert.deepEqual(LC.ops.affectedCombos(e.song, { type: 'setText', variant: e.A, x: '' }), []);
});

test('smazání jediné části: zůstane prázdná „Sloka 1“ s prázdným řádkem, Zpět vrátí původní', () => {
  const { song } = fromText('a\nb');
  assert.equal(song.p.length, 1);
  const s = run(song, { type: 'deletePart', part: song.p[0].i }).song;
  assert.equal(s.p.length, 1);
  assert.equal(s.p[0].t, 'Sloka 1');
  assert.notEqual(s.p[0].i, song.p[0].i);
  assert.equal(s.p[0].r.length, 1);
  const lid = s.p[0].r[0];
  assert.deepEqual(Object.keys(s.r), [lid]);
  assert.equal(s.r[lid].v.length, 1);
  assert.equal(s.a[s.r[lid].m].x, '');
  assert.equal(Object.keys(s.a).length, 1);
  assert.doesNotThrow(() => LC.validate.validateSong(JSON.parse(LC.canon.stringify(s))));
  const h = LC.history.createHistory(song);
  h.commit(s);
  h.undo();
  assert.equal(LC.canon.stringify(h.present), LC.canon.stringify(song));
});
