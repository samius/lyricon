'use strict';
// v1.2 krok 1: formát pro kapelu (docs/url-format.md kap. 2a) – jen schéma a validace, bez UI.
// Hlasy u srdíček `hb`, Rozhodnuto `d` u řádku, akordy `k` u řádku nebo varianty. Verze lc1 se nemění.
const test = require('node:test');
const assert = require('node:assert/strict');
const { LC, run } = require('./helpers.js');

const V = LC.validate;

/** Píseň z příkladu formátu (dva řádky, druhý se dvěma variantami, kombinace). */
function base() {
  return {
    id: 'k3j9x2qa7m', t: 'Název', u: 1766700000000, nx: 9,
    p: [{ i: '1', t: 'Refrén', r: ['2', '3'] }],
    r: { '2': { m: '4', v: ['4'] }, '3': { m: '5', v: ['5', '6'] } },
    a: { '4': { x: 'verš A', h: 1 }, '5': { x: 'verš B1', n: 'rytmus?' }, '6': { x: 'verš B2' } },
    c: [{ i: '7', t: 'A+B1', h: 1, m: { '2': '4', '3': '5' } }],
  };
}

/** Píseň se všemi novými poli. */
function band() {
  const o = base();
  o.a['4'].hb = ['TK', 'JN'];
  o.a['6'] = { x: 'verš B2', h: 1, hb: ['JN'], k: [[0, 'Am'], [5, 'G/H']] };
  o.r['3'].d = 1;
  o.r['2'].k = [[0, 'C'], [3, 'F#m7']];
  o.c[0].hb = ['TK'];
  return o;
}

test('starý odkaz s prostým srdíčkem se otevře beze změny a srdíčko zůstane platné', async () => {
  const { song, warnings } = V.validateSong(base());
  assert.deepEqual(warnings, []);
  assert.equal(song.a['4'].h, 1);
  assert.equal(song.a['4'].hb, undefined);
  const frag = await LC.codec.encode(song);
  assert.deepEqual((await LC.codec.decode(frag)).song, song);
});

test('nová pole projdou validací, přežijí lc1.z, lc1.j i .lyricon a kanonický tvar je stálý', async () => {
  const { song, warnings } = V.validateSong(band());
  assert.deepEqual(warnings, []);
  assert.deepEqual(song.a['4'].hb, ['TK', 'JN']);
  assert.deepEqual(song.a['6'].k, [[0, 'Am'], [5, 'G/H']]);
  assert.equal(song.r['3'].d, 1);
  assert.deepEqual(song.r['2'].k, [[0, 'C'], [3, 'F#m7']]);
  assert.deepEqual(song.c[0].hb, ['TK']);
  const json = LC.canon.stringify(song);
  // Nová pole na konci objektů v abecedním pořadí = stejně jako je zapíše starší aplikace (kap. 4).
  assert.match(json, /"3":\{"m":"5","v":\["5","6"\],"d":1\}/);
  assert.match(json, /"6":\{"x":"verš B2","h":1,"hb":\["JN"\],"k":\[\[0,"Am"\],\[5,"G\/H"\]\]\}/);
  assert.match(json, /"m":\{"2":"4","3":"5"\},"hb":\["TK"\]\}/);
  for (const frag of [await LC.codec.encode(song), LC.codec.encodeSync(song)]) {
    assert.match(frag, /^lc1\./);
    assert.equal(LC.canon.stringify((await LC.codec.decode(frag)).song), json);
  }
  assert.equal(LC.canon.stringify(LC.codec.decodeFile(LC.codec.encodeFile(song)).song), json);
});

test('kanonický JSON je stejný jako u starší aplikace, která nová pole přenáší jako neznámá', () => {
  const song = V.validateSong(band()).song;
  // Starší aplikace: nová pole nezná → extras za známými klíči, abecedně.
  const C = LC.canon;
  const oldKeys = { song: C.SONG_KEYS.filter((k) => k !== 'g'), line: ['m', 'v'], variant: ['x', 'h', 'n', 'nb'], combo: ['i', 't', 'h', 'n', 'nb', 'm'] };
  const order = (obj, known) => [...known.filter((k) => k in obj), ...Object.keys(obj).filter((k) => !known.includes(k)).sort()];
  const canon = C.canonical({ ...song, g: ['setlist'] });
  assert.deepEqual(Object.keys(canon), order(canon, oldKeys.song));
  for (const l of Object.values(canon.r)) assert.deepEqual(Object.keys(l), order(l, oldKeys.line));
  for (const v of Object.values(canon.a)) assert.deepEqual(Object.keys(v), order(v, oldKeys.variant));
  for (const c of canon.c) assert.deepEqual(Object.keys(c), order(c, oldKeys.combo));
});

test('hlasy bez srdíčka se tiše vynechají (srdíčko odebrala starší aplikace); neplatné se zahodí s varováním', () => {
  const o = band();
  delete o.a['4'].h;
  let r = V.validateSong(o);
  assert.deepEqual(r.warnings, []);
  assert.equal(r.song.a['4'].hb, undefined);

  for (const hb of [[], ['tk'], ['TK', 'TK'], 'TK', Array.from({ length: 21 }, (_, i) => 'A' + String.fromCharCode(66 + (i % 20)))]) {
    const x = band();
    x.a['4'].hb = hb;
    r = V.validateSong(x);
    assert.deepEqual(r.warnings, [{ code: 'band-dropped', count: 1 }], JSON.stringify(hb));
    assert.equal(r.song.a['4'].hb, undefined);
    assert.equal(r.song.a['4'].h, 1, 'srdíčko zůstane');
  }
});

test('Rozhodnuto: 1 nebo nic, jiná hodnota se zahodí s varováním', () => {
  for (const [d, want, warn] of [[0, undefined, 0], [1, 1, 0], [2, undefined, 1], ['1', undefined, 1], [true, undefined, 1]]) {
    const o = base();
    o.r['2'].d = d;
    const r = V.validateSong(o);
    assert.equal(r.song.r['2'].d, want, String(d));
    assert.equal(r.warnings.length, warn, String(d));
  }
});

test('akordy: neplatné se zahodí celé s varováním, píseň se otevře', () => {
  const bad = [
    [], 'Am', [[0]], [[0, 'Am', 1]], [[2, 'Am'], [1, 'G']], [[-2, 'Am']], [[0, 'Am'], [-1, 'G']], [[0.5, 'Am']],
    [[2001, 'Am']], [[0, '']], [[0, 'A m']], [[0, 'x'.repeat(17)]], [[0, 5]],
    Array.from({ length: 201 }, (_, i) => [i, 'C']),
  ];
  for (const k of bad) {
    const o = base();
    o.a['5'].k = k;
    const r = V.validateSong(o);
    assert.equal(r.song.a['5'].k, undefined, JSON.stringify(k).slice(0, 40));
    assert.deepEqual(r.warnings, [{ code: 'band-dropped', count: 1 }]);
  }
  const ok = base();
  ok.a['5'].k = [[0, 'C'], [2000, 'N.C.']];
  assert.deepEqual(V.validateSong(ok).warnings, []);
  // Neklesající pozice (sekvence na jednom místě) a −1 (začátek řádku) jsou platné.
  const seq = base();
  seq.a['5'].k = [[-1, 'G'], [-1, 'D'], [3, 'C'], [3, 'G'], [3, 'Am'], [9, 'E7']];
  const rs = V.validateSong(seq);
  assert.deepEqual(rs.warnings, []);
  assert.deepEqual(rs.song.a['5'].k, seq.a['5'].k);
});

test('úpravy: srdíčko odebrané op setHeart vezme s sebou i hlasy; duplikát části je kopíruje; smazání řádku je smaže', () => {
  const song = V.validateSong(band()).song;
  const off = run(song, { type: 'setHeart', variant: '4', h: false }).song;
  assert.equal(LC.canon.canonical(off).a['4'].hb, undefined);
  const dup = run(song, { type: 'duplicatePart', part: '1' });
  const c = LC.canon.canonical(dup.song);
  const copies = Object.values(c.a).filter((v) => v.hb && v.hb.join() === 'JN');
  assert.equal(copies.length, 2);
  assert.equal(Object.values(c.r).filter((l) => l.d === 1).length, 2);
  const del = run(song, { type: 'deleteLine', line: '3' }).song;
  assert.equal(JSON.stringify(LC.canon.canonical(del)).includes('"d":1'), false);
});
