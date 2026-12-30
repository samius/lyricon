'use strict';
// Akordy v této písni: volitelné pole písně `kh` (docs/url-format.md kap. 2c), op setChordsHidden,
// Zpět, zápis akordu akordy v písni zase zapne, sloučení, synchronizace a výchozí volba zpěvníku.
const test = require('node:test');
const assert = require('node:assert/strict');
const { LC, NOW, run, fromText } = require('./helpers.js');

const V = LC.validate;
const C = LC.canon;

/** Píseň s akordy na prvním řádku a schovanými akordy. */
function hidden() {
  let { song, lines } = fromText('Když Praha spí\na Eva jde', 'Noční město');
  const v0 = song.r[lines[0]].m;
  const v1 = song.r[lines[1]].m;
  song = run(song, { type: 'setChords', variant: v0, k: [[0, 'Am'], [5, 'G']] }).song;
  song = run(song, { type: 'setChordsHidden', on: true }).song;
  return { song, v0, v1 };
}

test('kh projde validací, kodekem (z, j, .lyricon) a zálohou; akordy zůstanou; v kanonu za sy', async () => {
  const { song, v0 } = hidden();
  assert.equal(song.kh, 1);
  assert.deepEqual(song.a[v0].k, [[0, 'Am'], [5, 'G']]);
  const json = C.stringify({ ...song, st: 1, sy: 1 });
  assert.match(json, /"st":1,"sy":1,"kh":1\}$/);
  const r = V.validateSong(JSON.parse(C.stringify(song)));
  assert.deepEqual(r.warnings, []);
  assert.equal(C.stringify(r.song), C.stringify(song));
  for (const frag of [await LC.codec.encode(song), LC.codec.encodeSync(song)]) {
    assert.equal((await LC.codec.decode(frag)).song.kh, 1);
  }
  assert.equal(LC.codec.decodeFile(LC.codec.encodeFile(song)).song.kh, 1);
  const lib = LC.backup.readLibrary(JSON.parse(LC.backup.encodeLibrary([song], NOW)));
  assert.equal(lib.songs[0].kh, 1);
});

test('kh 0 se tiše vynechá, neplatné se zahodí s varováním chords-hidden-dropped a píseň se otevře', () => {
  const { song } = hidden();
  const obj = JSON.parse(C.stringify(song));
  let r = V.validateSong({ ...obj, kh: 0 });
  assert.deepEqual(r.warnings, []);
  assert.equal(r.song.kh, undefined);
  for (const bad of [2, true, '1', -1, [1], { on: 1 }]) {
    r = V.validateSong({ ...obj, kh: bad });
    assert.deepEqual(r.warnings, [{ code: 'chords-hidden-dropped', count: 1 }], JSON.stringify(bad));
    assert.equal(r.song.kh, undefined);
  }
  // Zobrazené akordy se nezapisují.
  const shown = run(song, { type: 'setChordsHidden', on: false }).song;
  assert.equal('kh' in shown, false);
  assert.equal(C.stringify(shown).includes('"kh"'), false);
});

test('setChordsHidden jde vrátit krokem Zpět a znovu', () => {
  const { song: base } = hidden();
  const start = run(base, { type: 'setChordsHidden', on: false }).song;
  const h = LC.history.createHistory(start);
  const off = run(start, { type: 'setChordsHidden', on: true }).song;
  h.commit(off);
  assert.equal(h.undo().kh, undefined);
  assert.equal(h.redo().kh, 1);
});

test('zápis nového nebo změněného akordu kh zruší ve stejném kroku; smazání, stejný akord a ostatní op ne', () => {
  const { song, v0, v1 } = hidden();
  // nový akord na jiném řádku
  let s = run(song, { type: 'setChord', variant: v1, at: 0, chords: ['C'] }).song;
  assert.equal(s.kh, undefined);
  assert.deepEqual(s.a[v1].k, [[0, 'C']]);
  // změněný akord
  s = run(song, { type: 'setChord', variant: v0, at: 5, chord: 'G7' }).song;
  assert.equal(s.kh, undefined);
  // stejný akord = žádná změna
  s = run(song, { type: 'setChord', variant: v0, at: 5, chord: 'G' }).song;
  assert.equal(s.kh, 1);
  // smazání
  s = run(song, { type: 'setChord', variant: v0, at: 5, chords: [] }).song;
  assert.equal(s.kh, 1);
  assert.deepEqual(s.a[v0].k, [[0, 'Am']]);
  // posun, přepis a hromadné nastavení akordů schování nemění
  assert.equal(run(song, { type: 'moveChord', variant: v0, from: 5, to: 6 }).song.kh, 1);
  assert.equal(run(song, { type: 'transposeChords', n: 2 }).song.kh, 1);
  assert.equal(run(song, { type: 'setChords', variant: v1, k: [[0, 'D']] }).song.kh, 1);
  // jedno Zpět vrátí akord i schování
  const h = LC.history.createHistory(song);
  h.commit(run(song, { type: 'setChord', variant: v1, at: 0, chords: ['C'] }).song);
  const back = h.undo();
  assert.equal(back.kh, 1);
  assert.equal(back.a[v1].k, undefined);
});

test('sloučení odkazu: jiné kh = spor (výchozí Moje), Z odkazu převezme; stejné = nic', () => {
  const { song: mine } = hidden();
  const theirs = run(mine, { type: 'setChordsHidden', on: false }).song;
  const p = LC.merge.plan(mine, theirs);
  const c = p.conflicts.find((x) => x.id === 'kh');
  assert.ok(c, 'spor kh');
  assert.equal(c.kind, 'chords-hidden');
  assert.equal(c.mine, 'schované');
  assert.equal(c.theirs, 'zobrazené');
  assert.equal(LC.merge.apply(mine, theirs, { items: [] }).song.kh, 1);
  assert.equal(LC.merge.apply(mine, theirs, { items: [], take: ['kh'] }).song.kh, undefined);
  assert.equal(LC.merge.plan(mine, mine).conflicts.some((x) => x.id === 'kh'), false);
});

test('synchronizace: změna kh jen na jedné straně se přijme a sloučí s přídavky druhé', () => {
  const { song: base, v1 } = hidden();
  const mine = run(base, { type: 'setChordsHidden', on: false }).song;
  const theirs = run(base, { type: 'addVariant', line: Object.keys(base.r).find((l) => base.r[l].v.includes(v1)), x: 'a Eva spí' }).song;
  const r = LC.merge.forSync(base, mine, theirs);
  assert.equal(r.reason, '');
  assert.equal(r.song.kh, undefined);
  assert.ok(Object.values(r.song.a).some((v) => v.x === 'a Eva spí'));
  const r2 = LC.merge.forSync(base, theirs, mine);
  assert.equal(r2.song.kh, undefined);
});

test('zpěvník: věta o schovaných akordech a výchozí volba (odvozená se neukládá)', () => {
  const SB = LC.songbook;
  assert.equal(SB.hiddenNote(0, false), '');
  assert.equal(SB.hiddenNote(0, true), '');
  assert.equal(SB.hiddenNote(1, false), 'U 1 písně jsou akordy schované.');
  assert.equal(SB.hiddenNote(3, false), 'U 3 písní jsou akordy schované.');
  assert.equal(SB.hiddenNote(1, true), 'Akordy v této písni jsou schované. Zapneš je v Píseň → Akordy v této písni.');
  // Jen píseň se schovanými akordy: Bez akordů, i když je uložené S akordy nebo zařízení ukazuje akordy.
  assert.equal(SB.chordsShown(null, true, { hiddenOne: true, picked: false }), false);
  assert.equal(SB.chordsShown(true, true, { hiddenOne: true, picked: false }), false);
  // Po vlastní volbě v tomto zpěvníku platí volba.
  assert.equal(SB.chordsShown(true, false, { hiddenOne: true, picked: true }), true);
  // Jinak uložená volba, bez ní zařízení.
  assert.equal(SB.chordsShown(null, true, { hiddenOne: false, picked: false }), true);
  assert.equal(SB.chordsShown(null, false, { hiddenOne: false, picked: false }), false);
  assert.equal(SB.chordsShown(false, true, { hiddenOne: false, picked: false }), false);
});
