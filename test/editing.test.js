'use strict';
// Psaní jako v textovém editoru (UX 3.1): Enter dělí řádek, Enter na prázdném řádku = nová část,
// Backspace na začátku spojí s předchozím; řádky s alternativami se nedělí ani nespojují.
const test = require('node:test');
const assert = require('node:assert/strict');
const { LC, run, fromText } = require('./helpers.js');

const M = LC.model;
const texts = (song) => song.p.map((p) => p.t + ': ' + p.r.map((l) => M.mainText(song, l)).join(' / '));

test('Enter uprostřed řádku rozdělí text v místě kurzoru; původní řádek si nechá ID', () => {
  const { song, lines } = fromText('Na nádraží svítí lampa\nkufr');
  const res = run(song, { type: 'splitLine', line: lines[0], at: 11 });
  assert.deepEqual(texts(res.song), ['Sloka 1: Na nádraží  / svítí lampa / kufr']);
  assert.equal(res.song.p[0].r[0], lines[0]);
  assert.equal(res.song.p[0].r[1], res.created[0]);
});

test('Enter na konci řádku = nový prázdný řádek pod; na začátku = prázdný řádek nad textem', () => {
  const { song, lines } = fromText('abc');
  assert.deepEqual(texts(run(song, { type: 'splitLine', line: lines[0], at: 3 }).song), ['Sloka 1: abc / ']);
  assert.deepEqual(texts(run(song, { type: 'splitLine', line: lines[0], at: 0 }).song), ['Sloka 1:  / abc']);
});

test('Enter v řádku s alternativami text nedělí, jen přidá prázdný řádek pod', () => {
  const { song, lines } = fromText('abc\ndef');
  const two = run(song, { type: 'addVariant', line: lines[0], x: 'xyz' }).song;
  const res = run(two, { type: 'splitLine', line: lines[0], at: 1 });
  assert.deepEqual(texts(res.song), ['Sloka 1: abc /  / def']);
  assert.equal(res.song.r[lines[0]].v.length, 2);
});

test('Backspace na začátku spojí s předchozím řádkem; kombinace s řádkem se uklidí', () => {
  const { song: s0, lines } = fromText('Na nádraží\nsvítí lampa\nkufr');
  const song = run(s0, { type: 'setText', variant: s0.r[lines[0]].m, x: 'Na nádraží ' }).song;
  const res = run(song, { type: 'joinLine', line: lines[1] });
  assert.deepEqual(texts(res.song), ['Sloka 1: Na nádraží svítí lampa / kufr']);
  // Řádek v kombinaci: affectedCombos ukáže dopad, spojení ho z kombinace vyřadí.
  const withCombo = run(song, { type: 'addCombo', lines: [lines[1], lines[2]] }).song;
  const aff = LC.ops.affectedCombos(withCombo, { type: 'joinLine', line: lines[1] });
  assert.equal(aff.length, 1);
  assert.equal(aff[0].effect, 'deleted');
  assert.equal(run(withCombo, { type: 'joinLine', line: lines[1] }).song.c, undefined);
});

test('Backspace: řádek s alternativami (nebo předchozí s alternativami) spojit nejde', () => {
  const { song, lines } = fromText('a\nb');
  const alt1 = run(song, { type: 'addVariant', line: lines[1], x: 'c' }).song;
  assert.throws(() => run(alt1, { type: 'joinLine', line: lines[1] }), /alternativami/);
  const alt0 = run(song, { type: 'addVariant', line: lines[0], x: 'c' }).song;
  assert.throws(() => run(alt0, { type: 'joinLine', line: lines[1] }), /alternativami/);
  assert.throws(() => run(song, { type: 'joinLine', line: lines[0] }), /předchozí/);
});

test('Enter na prázdném řádku: řádky od něj přejdou do nové části „Sloka N+1“ pod', () => {
  const { song } = fromText('a\nb\nc');
  const part = song.p[0];
  const withEmpty = run(song, { type: 'insertLine', part: part.i, index: 1 }).song;
  const res = run(withEmpty, { type: 'splitPart', part: part.i, at: 1 });
  assert.deepEqual(texts(res.song), ['Sloka 1: a', 'Sloka 2:  / b / c']);
  assert.equal(res.song.p[1].i, res.created[0]);
  assert.throws(() => run(withEmpty, { type: 'splitPart', part: part.i, at: 0 }), /rozdělit/);
});

test('číslo nové sloky navazuje na nejvyšší číslo sloky před ní, vlastní názvy se nepočítají', () => {
  const { song } = fromText('Refrén:\na\n\nSloka 3\nb\nc');
  const s3 = song.p[1];
  const res = run(song, { type: 'splitPart', part: s3.i, at: 1 });
  assert.deepEqual(res.song.p.map((p) => p.t), ['Refrén', 'Sloka 3', 'Sloka 4']);
  assert.equal(LC.ops.nextVerseTitle(song, 1), 'Sloka 1');
});

test('Backspace na začátku první řádky části spojí část s předchozí; Zpět vrátí název', () => {
  const { song } = fromText('a\n\nRefrén:\nb\nc');
  const h = LC.history.createHistory(song);
  h.commit(run(song, { type: 'mergePart', part: song.p[1].i }).song);
  assert.deepEqual(texts(h.present), ['Sloka 1: a / b / c']);
  h.undo();
  assert.deepEqual(texts(h.present), ['Sloka 1: a', 'Refrén: b / c']);
  assert.throws(() => run(song, { type: 'mergePart', part: song.p[0].i }), /předchozí/);
});

test('kombinace po dělení a spojování dál ukazují na stejné verše', () => {
  const { song, lines } = fromText('A1\nB1\n\nC1');
  let s = run(song, { type: 'addCombo', lines: [lines[0], lines[2]] }).song;
  s = run(s, { type: 'splitLine', line: lines[0], at: 1 }).song; // „A“ / „1“
  s = run(s, { type: 'mergePart', part: s.p[1].i }).song;
  const combo = s.c[0];
  assert.deepEqual(Object.keys(combo.m).sort(), [lines[0], lines[2]].sort());
  assert.equal(M.mainText(s, lines[2]), 'C1');
});

test('vložený samotný název části („Mezihra“) = část s jedním prázdným řádkem', () => {
  const { song } = fromText('a\n\nMezihra');
  assert.deepEqual(texts(song), ['Sloka 1: a', 'Mezihra: ']);
});

test('Backspace: spojení, které by přesáhlo limit řádku, se neprovede (nic se neuřízne)', () => {
  const { song: s0, lines } = fromText('a\nb\nc');
  const L = LC.util.LIMITS.lineText;
  let song = run(s0, { type: 'setText', variant: s0.r[lines[0]].m, x: 'x'.repeat(L - 5) }).song;
  song = run(song, { type: 'setText', variant: song.r[lines[1]].m, x: 'y'.repeat(6) }).song;
  assert.equal(LC.ops.canJoin(song, lines[1]), false);
  assert.throws(() => run(song, { type: 'joinLine', line: lines[1] }), /limit/);
  // Přesně na limit spojit jde.
  song = run(song, { type: 'setText', variant: song.r[lines[1]].m, x: 'y'.repeat(5) }).song;
  assert.equal(LC.ops.canJoin(song, lines[1]), true);
  const res = run(song, { type: 'joinLine', line: lines[1] });
  assert.equal(M.mainText(res.song, lines[0]).length, L);
  // První řádek části a řádek s alternativami spojit nejde.
  assert.equal(LC.ops.canJoin(song, lines[0]), false);
  const two = run(song, { type: 'addVariant', line: lines[2], x: 'z' }).song;
  assert.equal(LC.ops.canJoin(two, lines[2]), false);
});
