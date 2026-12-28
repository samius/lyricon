'use strict';
// Kapela krok b: hlasování s iniciálami a Rozhodnuto (op setVote / setDecided, model votes / byVotes).
const test = require('node:test');
const assert = require('node:assert/strict');
const { LC, run } = require('./helpers.js');

const M = LC.model;
const V = LC.validate;

/** Řádek se třemi variantami, druhý řádek, kombinace. */
function song() {
  return V.validateSong({
    id: 'k3j9x2qa7m', t: 'Hlasy', u: 1766700000000, nx: 9,
    p: [{ i: '1', t: 'Sloka', r: ['2', '3'] }],
    r: { '2': { m: '4', v: ['4', '5', '6'] }, '3': { m: '7', v: ['7', '8'] } },
    a: { '4': { x: 'verš A' }, '5': { x: 'verš A2', h: 1 }, '6': { x: 'verš A3', h: 1, hb: ['JN'] }, '7': { x: 'verš B' }, '8': { x: 'verš B2' } },
    c: [{ i: '9', t: 'Verze A', m: { '2': '5', '3': '8' } }],
  }).song;
}

/** @param {any} s */
const canon = (s) => LC.canon.canonical(s);

test('setVote: první hlas zapne srdíčko s iniciálami, druhé klepnutí ho vezme zpět', () => {
  let s = run(song(), { type: 'setVote', variant: '4', by: 'TK', on: true }).song;
  assert.deepEqual(canon(s).a['4'], { x: 'verš A', h: 1, hb: ['TK'] });
  s = run(s, { type: 'setVote', variant: '4', by: 'TK', on: false }).song;
  assert.deepEqual(canon(s).a['4'], { x: 'verš A' });
});

test('setVote: cizí hlas zůstane, můj se přidá na konec a jde odebrat jen můj', () => {
  let s = run(song(), { type: 'setVote', variant: '6', by: 'TK', on: true }).song;
  assert.deepEqual(s.a['6'].hb, ['JN', 'TK']);
  assert.equal(M.votes(s.a['6']), 2);
  s = run(s, { type: 'setVote', variant: '6', by: 'TK', on: false }).song;
  assert.deepEqual(s.a['6'].hb, ['JN']);
  assert.equal(s.a['6'].h, 1);
  // Odebrání hlasu, který tam není, nic nemění.
  const same = run(s, { type: 'setVote', variant: '6', by: 'PM', on: false }).song;
  assert.deepEqual(same.a['6'], s.a['6']);
});

test('setVote: hlas bez jména převezme první podepsaný hlas', () => {
  const s = run(song(), { type: 'setVote', variant: '5', by: 'TK', on: true }).song;
  assert.deepEqual(canon(s).a['5'], { x: 'verš A2', h: 1, hb: ['TK'] });
  assert.equal(M.votes(s.a['5']), 1);
});

test('setVote: nejvýš 20 hlasů, neplatné iniciály odmítne', () => {
  let s = song();
  const letters = 'ABCDEFGHIJKLMNOPQRST'.split('');
  for (const l of letters) s = run(s, { type: 'setVote', variant: '4', by: l + 'X', on: true }).song;
  assert.equal(s.a['4'].hb.length, 20);
  assert.throws(() => run(s, { type: 'setVote', variant: '4', by: 'ZZ', on: true }), (e) => e.code === 'limit');
  assert.throws(() => run(song(), { type: 'setVote', variant: '4', by: 'tk', on: true }), (e) => e.code === 'op');
  assert.throws(() => run(song(), { type: 'setVote', variant: '4', by: '', on: true }), (e) => e.code === 'op');
  // Výsledek projde validací beze ztráty.
  assert.deepEqual(V.validateSong(JSON.parse(LC.canon.stringify(s))).warnings, []);
});

test('setVote u kombinace: stejná pravidla, nezávislé na hlasech řádků', () => {
  let s = run(song(), { type: 'setVote', combo: '9', by: 'TK', on: true }).song;
  assert.deepEqual(M.combos(s)[0].hb, ['TK']);
  assert.equal(s.a['5'].hb, undefined);
  s = run(s, { type: 'setVote', combo: '9', by: 'JN', on: true }).song;
  s = run(s, { type: 'setVote', combo: '9', by: 'TK', on: false }).song;
  assert.deepEqual(M.combos(s)[0].hb, ['JN']);
  assert.equal(M.votes(M.combos(s)[0]), 2 - 1);
});

test('setHeart a setComboHeart vypnutím smažou i hlasy (nezůstanou v paměti písně)', () => {
  let s = run(song(), { type: 'setHeart', variant: '6', h: false }).song;
  assert.equal('hb' in s.a['6'], false);
  s = run(s, { type: 'setVote', combo: '9', by: 'TK', on: true }).song;
  s = run(s, { type: 'setComboHeart', combo: '9', h: false }).song;
  assert.equal('hb' in M.combos(s)[0], false);
  // Zapnutí nechá dané hlasy.
  const on = run(song(), { type: 'setHeart', variant: '6', h: true }).song;
  assert.deepEqual(on.a['6'].hb, ['JN']);
});

test('setDecided: zapne a vypne d, setMain na rozhodnutém řádku chyba, text jde upravit', () => {
  let s = run(song(), { type: 'setDecided', line: '2', d: true }).song;
  assert.match(LC.canon.stringify(s), /"2":\{"m":"4","v":\["4","5","6"\],"d":1\}/);
  assert.throws(() => run(s, { type: 'setMain', line: '2', variant: '5' }), (e) => e.code === 'decided');
  // Stejná varianta jako dnes = nic se nemění, chyba ne.
  run(s, { type: 'setMain', line: '2', variant: '4' });
  s = run(s, { type: 'setText', variant: '4', x: 'verš A opravený' }).song;
  assert.equal(s.r['2'].d, 1);
  s = run(s, { type: 'setDecided', line: '2', d: false }).song;
  assert.equal('d' in s.r['2'], false);
  s = run(s, { type: 'setMain', line: '2', variant: '5' }).song;
  assert.equal(s.r['2'].m, '5');
});

test('smazání používané varianty rozhodnutého řádku zruší rozhodnutí, jiné varianty ne', () => {
  const s = run(song(), { type: 'setDecided', line: '2', d: true }).song;
  assert.equal(run(s, { type: 'deleteVariant', variant: '6' }).song.r['2'].d, 1);
  const del = run(s, { type: 'deleteVariant', variant: '4' }).song;
  assert.equal(del.r['2'].m, '5');
  assert.equal('d' in del.r['2'], false);
});

test('Použít kombinaci zruší rozhodnutí jen u řádků, kterým mění znění (undecided spočítá kolik)', () => {
  let s = run(song(), { type: 'setDecided', line: '2', d: true }).song;
  s = run(s, { type: 'setMain', line: '3', variant: '8' }).song;
  s = run(s, { type: 'setDecided', line: '3', d: true }).song;
  assert.equal(LC.ops.undecided(s, '9'), 1);
  const out = run(s, { type: 'applyCombo', combo: '9' }).song;
  assert.equal(out.r['2'].m, '5');
  assert.equal('d' in out.r['2'], false);
  assert.equal(out.r['3'].d, 1);
  assert.equal(LC.ops.undecided(out, '9'), 0);
});

test('votes, voters, isBandSong', () => {
  const s = song();
  assert.equal(M.votes(s.a['4']), 0);
  assert.equal(M.votes(s.a['5']), 1);
  assert.equal(M.votes(s.a['6']), 1);
  assert.deepEqual(M.voters(s.a['5']), []);
  assert.deepEqual(M.voters(s.a['6']), ['JN']);
  assert.equal(M.isBandSong(s), true);
  const solo = run(s, { type: 'setHeart', variant: '6', h: false }).song;
  assert.equal(M.isBandSong(solo), false);
  assert.equal(M.isBandSong(run(solo, { type: 'setVariantNote', variant: '4', n: 'pozn', b: 'JN' }).song), true);
  // hb bez h (starší aplikace srdíčko vypnula) se nepočítá.
  assert.equal(M.isBandSong({ ...solo, a: { ...solo.a, '4': { x: 'a', hb: ['JN'] } } }), false);
});

test('byVotes: od nejvíc hlasů, prosté srdíčko = 1, při shodě v pořadí písně, kombinace před prvním řádkem', () => {
  let s = song();
  s = run(s, { type: 'setVote', variant: '8', by: 'TK', on: true }).song;
  s = run(s, { type: 'setVote', variant: '8', by: 'JN', on: true }).song;
  s = run(s, { type: 'setVote', combo: '9', by: 'JN', on: true }).song;
  assert.deepEqual(M.byVotes(s), [
    { variant: '8', line: '3', votes: 2 },
    { combo: '9', votes: 1 },
    { variant: '5', line: '2', votes: 1 },
    { variant: '6', line: '2', votes: 1 },
  ]);
});

test('favorites: ostatní oblíbené varianty pod řádkem podle počtu hlasů', () => {
  let s = run(song(), { type: 'setVote', variant: '6', by: 'TK', on: true }).song;
  const line = M.favorites(s).parts[0].items.find((it) => 'line' in it && it.line === '2');
  assert.deepEqual(/** @type {any} */ (line).others, ['6', '5']);
});

test('voteView: texty hlasů (ty první, bez jména, +N, sólo bez textu)', () => {
  const T = LC.text;
  assert.deepEqual(T.voteView({}, 'TK'), { n: 0, mine: false, others: false, anon: false, names: [], text: '0 · ', label: '0 hlasů: ' });
  // Jen můj hlas: žádný text (others false).
  let v = T.voteView({ h: 1, hb: ['TK'] }, 'TK');
  assert.deepEqual([v.mine, v.others], [true, false]);
  v = T.voteView({ h: 1, hb: ['JN', 'TK', 'PM'] }, 'TK');
  assert.deepEqual([v.mine, v.others, v.text, v.label], [true, true, '3 · ty, JN, PM', '3 hlasy: ty, JN, PM']);
  v = T.voteView({ h: 1, hb: ['JN'] }, 'TK');
  assert.deepEqual([v.mine, v.others, v.text], [false, true, '1 · JN']);
  v = T.voteView({ h: 1, hb: ['A', 'B', 'C', 'TK', 'D', 'E'] }, 'TK');
  assert.equal(v.text, '6 · ty, A, B +3');
  assert.equal(v.label, '6 hlasů: ty, A, B, C, D, E');
  // Hlas bez jména: s iniciálami cizí, bez iniciál můj.
  v = T.voteView({ h: 1 }, 'TK');
  assert.deepEqual([v.mine, v.others, v.text, v.label], [false, true, '1 · bez jména', '1 hlas bez jména']);
  v = T.voteView({ h: 1 }, '');
  assert.deepEqual([v.mine, v.others], [true, false]);
  v = T.voteView({ h: 1, hb: ['JN'] }, '');
  assert.deepEqual([v.mine, v.others, v.text], [false, true, '1 · JN']);
});
