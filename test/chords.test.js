'use strict';
// Akordy krok A: rozpoznání zápisu, transpozice, akordy varianty, poloha v zobrazení, op pro akordy,
// posun akordů při úpravě textu, sloučení odkazu a synchronizace, TXT s akordy, MCP beze změny
// (tech. poznámka akordů kap. 3–8, 10, 11; UX akordů kap. 2–5, 7, 14).
const test = require('node:test');
const assert = require('node:assert/strict');
const { LC, NOW, run, fromText } = require('./helpers.js');

const K = LC.chords;

/** Píseň z textu, akordy jednotlivých řádků (pole k nebo undefined) a ID řádků / hlavních variant. */
function withChords(text, chords = [], t = 'Noční město') {
  let { song, lines } = fromText(text, t);
  chords.forEach((k, i) => {
    if (k) song = run(song, { type: 'setChords', variant: song.r[lines[i]].m, k }).song;
  });
  return { song, lines, vids: lines.map((l) => song.r[l].m) };
}

// --- rozpoznání zápisu ----------------------------------------------------------------------

test('parser: tabulka zápisů (H/B, is/es, Esus4 vs Es, 6/9, bas, moll, nerozpoznané)', () => {
  /** [zápis, zápis H/B, kořen, moll, kvalita, bas] – null = nerozpoznaný */
  const rows = [
    ['C', 'cs', 0, false, '', null],
    ['Am', 'cs', 9, true, 'm', null],
    ['Ami7', 'cs', 9, true, 'mi7', null],
    ['Amin', 'cs', 9, true, 'min', null],
    ['A-7', 'cs', 9, true, '-7', null],
    ['F#m7', 'cs', 6, true, 'm7', null],
    ['F♯', 'cs', 6, false, '', null],
    ['Fis', 'cs', 6, false, '', null],
    ['Cis', 'cs', 1, false, '', null],
    ['Des', 'cs', 1, false, '', null],
    ['Es', 'cs', 3, false, '', null],
    ['Es7', 'cs', 3, false, '7', null],
    ['Ges', 'cs', 6, false, '', null],
    ['As', 'cs', 8, false, '', null],
    ['Ab', 'cs', 8, false, '', null],
    ['E♭maj7', 'cs', 3, false, 'maj7', null],
    ['Esus4', 'cs', 4, false, 'sus4', null],
    ['Esus', 'cs', 4, false, 'sus', null],
    ['Asus2', 'cs', 9, false, 'sus2', null],
    ['H', 'cs', 11, false, '', null],
    ['H7', 'en', 11, false, '7', null],
    ['B', 'cs', 10, false, '', null],
    ['B', 'en', 11, false, '', null],
    ['Bb', 'cs', 10, false, '', null],
    ['Bb', 'en', 10, false, '', null],
    ['B♭', 'en', 10, false, '', null],
    ['Hb', 'cs', 10, false, '', null],
    ['C6/9', 'cs', 0, false, '6/9', null],
    ['G/H', 'cs', 7, false, '', 11],
    ['D/F#', 'cs', 2, false, '', 6],
    ['Am7/G', 'cs', 9, true, 'm7', 7],
    ['Cmaj7', 'cs', 0, false, 'maj7', null],
    ['CM7', 'cs', 0, false, 'M7', null],
    ['Cm(maj7)', 'cs', 0, true, 'm(maj7)', null],
    ['Hdim', 'cs', 11, false, 'dim', null],
    ['C°', 'cs', 0, false, '°', null],
    ['Hø7', 'cs', 11, false, 'ø7', null],
    ['C+', 'cs', 0, false, '+', null],
    ['Caug', 'cs', 0, false, 'aug', null],
    ['Cadd9', 'cs', 0, false, 'add9', null],
    ['G7b9', 'cs', 7, false, '7b9', null],
    ['G7#5', 'cs', 7, false, '7#5', null],
    ['C7(b9)', 'cs', 0, false, '7(b9)', null],
    ['Am7b5', 'cs', 9, true, 'm7b5', null],
  ];
  for (const [s, names, root, minor, quality, bass] of rows) {
    const p = K.parse(s, names);
    assert.ok(p, s + ' má být rozpoznaný');
    assert.equal(p.root, root, s + ' kořen');
    assert.equal(p.minor, minor, s + ' moll');
    assert.equal(p.quality, quality, s + ' kvalita');
    assert.equal(p.bass ? p.bass.root : null, bass, s + ' bas');
  }
  for (const s of ['N.C.', '%', 'x2', '(Am)', 'Riff', 'am', 'Ahoj', 'Cmoll', 'C/E7', '', '7', 'Ax', 'H/x']) assert.equal(K.parse(s), null, s + ' nemá být rozpoznaný');
  assert.equal(K.parse('Fis').style, 'cz');
  assert.equal(K.parse('F#').style, 'ascii');
  assert.equal(K.parse('F♯').style, 'uni');
  assert.equal(K.parse('F').style, '');
});

// --- transpozice ----------------------------------------------------------------------------

test('transpozice: 12 půltónů × křížky / béčka, zápis H/B a styl posuvky autora', () => {
  const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'H'];
  const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'B', 'H'];
  const FLAT_EN = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  const SHARP_CZ = ['C', 'Cis', 'D', 'Dis', 'E', 'F', 'Fis', 'G', 'Gis', 'A', 'Ais', 'H'];
  const FLAT_CZ = ['C', 'Des', 'D', 'Es', 'E', 'F', 'Ges', 'G', 'As', 'A', 'B', 'H'];
  const FLAT_UNI = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B', 'H'];
  for (let n = 0; n < 12; n++) {
    assert.equal(K.transpose('C', n, { acc: 'sharp' }), SHARP[n], 'C +' + n + ' ♯');
    assert.equal(K.transpose('C', n, { acc: 'flat' }), FLAT[n], 'C +' + n + ' ♭');
    assert.equal(K.transpose('C', n, { acc: 'flat', names: 'en' }), FLAT_EN[n], 'C +' + n + ' ♭ en');
    assert.equal(K.transpose('C', n, { acc: 'sharp', style: 'cz' }), SHARP_CZ[n], 'C +' + n + ' ♯ česky');
    assert.equal(K.transpose('C', n, { acc: 'flat', style: 'cz' }), FLAT_CZ[n], 'C +' + n + ' ♭ česky');
    assert.equal(K.transpose('C', n, { acc: 'flat', style: 'uni' }), FLAT_UNI[n], 'C +' + n + ' ♭ ♭');
    assert.equal(K.transpose('C', n - 12, { acc: 'sharp' }), SHARP[n], 'C ' + (n - 12));
    // Tam a zpět: stejná výška kořene i basu pro každý kořen.
    for (const c of SHARP) {
      for (const s of [c + 'm7', c + '/E', c]) {
        const back = K.parse(K.transpose(K.transpose(s, n), -n));
        const p = K.parse(s);
        assert.equal(back.root, p.root, s + ' ±' + n);
        assert.equal(back.quality, p.quality, s + ' ±' + n);
        assert.equal(back.bass ? back.bass.root : null, p.bass ? p.bass.root : null, s + ' ±' + n);
      }
    }
  }
  // Podle tóniny (výchozí): kořen akordu po transpozici jako tónina.
  assert.equal(K.transpose('G', 1), 'Ab', 'As dur béčky');
  assert.equal(K.transpose('G', 3), 'B', 'B dur česky B');
  assert.equal(K.transpose('G', 3, { names: 'en' }), 'Bb');
  assert.equal(K.transpose('Em', 1), 'Fm');
  assert.equal(K.transpose('Em', 2), 'F#m');
  assert.equal(K.transpose('Gm', 1), 'G#m', 'gis moll křížky');
  assert.equal(K.transpose('E', 2), 'F#', 'Fis/Ges bez posuvky autora křížky');
  assert.equal(K.transpose('Eb', 3), 'Gb', 'Fis/Ges s béčkem autora béčky');
  // Kvalita doslova, bas, styl autora.
  assert.equal(K.transpose('Ami7', 2), 'Hmi7');
  assert.equal(K.transpose('Ami7', 2, { names: 'en' }), 'Bmi7');
  assert.equal(K.transpose('D/F#', 2), 'E/G#');
  assert.equal(K.transpose('Fism', 2), 'Gism');
  assert.equal(K.transpose('Fis', 2, { acc: 'sharp' }), 'Gis');
  assert.equal(K.transpose('F♯m', 1), 'Gm');
  assert.equal(K.transpose('C6/9', 2), 'D6/9');
  assert.equal(K.transpose('Esus4', 1), 'Fsus4');
  // Nerozpoznané a nulová transpozice beze změny (ani normalizace).
  for (const s of ['N.C.', '%', 'x2', '(Am)']) assert.equal(K.transpose(s, 5), s);
  assert.equal(K.transpose('Ami', 0), 'Ami');
  assert.equal(K.transpose('Ami', 12), 'Ami');
});

test('tónina, zápis H/B písně, pravopis transpozice celé písně', () => {
  const { song } = withChords('Když Praha spí\na Eva jde', [[[0, 'N.C.'], [5, 'F'], [11, 'G']], [[0, 'C'], [2, 'Dm']]]);
  assert.deepEqual(K.keyOf(song), { root: 5, minor: false, flat: false });
  assert.deepEqual(K.keyOf(['%', 'Am', 'G']), { root: 9, minor: true, flat: false });
  assert.equal(K.keyOf(['N.C.']), null);
  // F + 5 = B dur → béčka: G → C, C → F, Dm → Gm, F → B (česky) / Bb (anglicky).
  const sp = K.spelling(song, 5);
  assert.deepEqual(['F', 'G', 'C', 'Dm', 'A'].map((c) => K.transpose(c, 5, sp)), ['B', 'C', 'F', 'Gm', 'D']);
  const en = K.spelling(song, 5, { names: 'en' });
  assert.equal(en.names, 'en');
  assert.equal(K.transpose('F', 5, en), 'Bb');
  // F + 1 = Fis/Ges bez béčka autora → křížky jednotně, i u akordu, který by sám chtěl béčka.
  const up = K.spelling(song, 1);
  assert.deepEqual(['F', 'G', 'C'].map((c) => K.transpose(c, 1, up)), ['F#', 'G#', 'C#']);
  assert.equal(K.spelling(song, 1, { acc: 'flat' }).flat, true);
  // Akord H v písni = česky i při anglickém nastavení.
  const h = withChords('Když Praha spí', [[[0, 'H'], [5, 'B']]]).song;
  assert.equal(K.namesOf(h, 'en'), 'cs');
  assert.equal(K.namesOf(song, 'en'), 'en');
  // Převládající styl posuvek.
  const cz = withChords('Když Praha spí', [[[0, 'Fis'], [5, 'Cis'], [11, 'E']]]).song;
  assert.equal(K.styleOf(cz), 'cz');
  // Fis + 2 = As dur → béčka ve stylu písně.
  assert.equal(K.transpose('E', 2, K.spelling(cz, 2)), 'Ges');
  assert.equal(K.styleOf(song), 'ascii');
});

// --- akordy varianty a zobrazení ------------------------------------------------------------

test('effective: vlastní k varianty, jinak k řádku; display: pozice v textu bez značek, za koncem na konci, transpozice', () => {
  const { song, lines, vids } = withChords('Když Praha spí', []);
  const lid = lines[0];
  const s = { ...song, r: { ...song.r, [lid]: { ...song.r[lid], k: [[0, 'Am']] } } };
  assert.deepEqual(K.effective(s, vids[0]), [[0, 'Am']]);
  assert.deepEqual(K.effective(s, vids[0], lid), [[0, 'Am']]);
  const own = { ...s, a: { ...s.a, [vids[0]]: { ...s.a[vids[0]], k: [[5, 'G']] } } };
  assert.deepEqual(K.effective(own, vids[0]), [[5, 'G']]);
  assert.equal(K.effective(song, vids[0]), undefined);
  assert.equal(K.effective(song, 'nic'), undefined);

  assert.deepEqual(K.display('Když Praha', [[0, 'Am'], [5, 'G'], [50, 'C']]).map((c) => c.at), [0, 5, 10]);
  // Režim důrazu: akord na „+“ patří k písmenu za ní, pozice v plain.
  const st = K.display('A+no PRAha', [[0, 'C'], [1, 'G'], [5, 'Am']], { st: true });
  assert.deepEqual(st.map((c) => c.at), [0, 1, 4]);
  assert.deepEqual(K.display('A+no', [[1, 'G']]).map((c) => c.at), [1], 'bez režimu doslova');
  assert.deepEqual(K.display('A+no PRAha', [[1, 'G'], [50, 'C']], { st: true }).map((c) => c.pos), [1, 50], 'pos = uložená pozice (zápis akordu, úprava v bublině)');
  const tr = K.display('Když Praha', [[0, 'Am'], [5, 'N.C.']], { shift: 2 });
  assert.deepEqual(tr.map((c) => [c.chord, c.text, c.known]), [['Hm', 'Am', true], ['N.C.', 'N.C.', false]]);
  assert.deepEqual(K.display('x', undefined), []);
  // Řádek akordů pro TXT: sloupec = znak, srážka → za předchozím s mezerou.
  assert.equal(K.chordLine([{ at: 0, chord: 'Am' }, { at: 5, chord: 'G' }]), 'Am   G');
  assert.equal(K.chordLine([{ at: 0, chord: 'Esus4' }, { at: 2, chord: 'E' }, { at: 2, chord: 'D' }]), 'Esus4  E D', 'mezi místy 2 mezery, v sekvenci 1');
  assert.equal(K.chordLine([{ at: 3, chord: 'C' }]), '   C');
  assert.equal(K.chordLine([]), '');
});

test('clean a fixCase: NFC, bez mezer, 16 znaků; první písmeno a–h velké jen přes fixCase', () => {
  assert.equal(K.clean('  F#m 7 '), 'F#m7');
  assert.equal(K.clean('Ć'), 'Ć');
  assert.equal(K.clean('Cmaj7add9sus4b13#11'), 'Cmaj7add9sus4b13');
  assert.equal(K.clean('🎸'.repeat(9)).length, 16);
  assert.equal(K.clean(null), '');
  assert.equal(K.fixCase('am'), 'Am');
  assert.equal(K.fixCase('fis'), 'Fis');
  assert.equal(K.fixCase('x2'), 'x2');
  assert.equal(K.fixCase('N.C.'), 'N.C.');
});

// --- op pro akordy ---------------------------------------------------------------------------

test('setChord / moveChord / setChords: nastavit, nahradit, smazat, přichytit na konec, obsazeno, limit', () => {
  let { song, vids } = withChords('Když Praha spí', []);
  const v = vids[0];
  const k = () => song.a[v].k;
  song = run(song, { type: 'setChord', variant: v, at: 5, chord: ' G ' }).song;
  song = run(song, { type: 'setChord', variant: v, at: 0, chord: 'Am' }).song;
  assert.deepEqual(k(), [[0, 'Am'], [5, 'G']]);
  song = run(song, { type: 'setChord', variant: v, at: 5, chord: 'G7' }).song;
  assert.deepEqual(k(), [[0, 'Am'], [5, 'G7']]);
  song = run(song, { type: 'setChord', variant: v, at: 99, chord: 'C' }).song;
  assert.deepEqual(k(), [[0, 'Am'], [5, 'G7'], [14, 'C']], 'za koncem → na konec textu');
  song = run(song, { type: 'setChord', variant: v, at: 50, chord: 'D' }).song;
  assert.deepEqual(k(), [[0, 'Am'], [5, 'G7'], [14, 'D']], 'za koncem znovu → nahradí konec řádku');
  song = run(song, { type: 'setChord', variant: v, at: 14, chord: '' }).song;
  assert.deepEqual(k(), [[0, 'Am'], [5, 'G7']]);
  assert.equal(run(song, { type: 'setChord', variant: v, at: 3, chord: '' }).song.a[v].k.length, 2, 'smazat prázdné místo = nic');
  assert.throws(() => run(song, { type: 'setChord', variant: v, at: -2, chord: 'C' }), (e) => e.code === 'op');
  assert.throws(() => run(song, { type: 'setChord', variant: 'nic', at: 0, chord: 'C' }), (e) => e.code === 'op');

  song = run(song, { type: 'moveChord', variant: v, from: 5, to: 7 }).song;
  assert.deepEqual(k(), [[0, 'Am'], [7, 'G7']]);
  song = run(song, { type: 'moveChord', variant: v, from: 7, to: 99 }).song;
  assert.deepEqual(k(), [[0, 'Am'], [14, 'G7']]);
  assert.throws(() => run(song, { type: 'moveChord', variant: v, from: 14, to: 0 }), (e) => e.code === 'taken');
  assert.throws(() => run(song, { type: 'moveChord', variant: v, from: 3, to: 4 }), (e) => e.code === 'op');

  song = run(song, { type: 'setChords', variant: v, k: [[1, 'C'], [2, 'D']] }).song;
  assert.deepEqual(k(), [[1, 'C'], [2, 'D']]);
  assert.throws(() => run(song, { type: 'setChords', variant: v, k: [[2, 'C'], [1, 'D']] }), (e) => e.code === 'op');
  assert.deepEqual(run(song, { type: 'setChords', variant: v, k: [[-1, 'G'], [1, 'C'], [1, 'D']] }).song.a[v].k, [[-1, 'G'], [1, 'C'], [1, 'D']], 'sekvence a začátek');
  assert.throws(() => run(song, { type: 'setChords', variant: v, k: [[-2, 'C']] }), (e) => e.code === 'op');
  assert.throws(() => run(song, { type: 'setChords', variant: v, k: [[1, 'C D']] }), (e) => e.code === 'op');
  song = run(song, { type: 'setChords', variant: v, k: [] }).song;
  assert.equal('k' in song.a[v], false);

  // Limit 200 akordů ve variantě.
  const long = withChords('x'.repeat(300), []);
  let s2 = run(long.song, { type: 'setChords', variant: long.vids[0], k: Array.from({ length: 200 }, (_, i) => [i, 'C']) }).song;
  assert.throws(() => run(s2, { type: 'setChord', variant: long.vids[0], at: 250, chord: 'D' }), (e) => e.code === 'limit');
  s2 = run(s2, { type: 'setChord', variant: long.vids[0], at: 3, chord: 'D' }).song;
  assert.equal(s2.a[long.vids[0]].k[3][1], 'D', 'nahrazení v limitu jde');
});

test('akordy řádku: první úprava je předá variantám bez vlastních akordů, zobrazení ostatních se nemění', () => {
  let { song, lines, vids } = withChords('Když Praha spí', []);
  const lid = lines[0];
  song = run(song, { type: 'addVariant', line: lid, x: 'Když Brno spí' }).song;
  const [v1, v2] = song.r[lid].v;
  song = { ...song, r: { ...song.r, [lid]: { ...song.r[lid], k: [[0, 'Am'], [5, 'G']] } } };
  const after = run(song, { type: 'setChord', variant: v1, at: 5, chord: '' }).song;
  assert.deepEqual(after.a[v1].k, [[0, 'Am']]);
  assert.deepEqual(after.a[v2].k, [[0, 'Am'], [5, 'G']], 'druhá varianta vidí totéž');
  assert.equal('k' in after.r[lid], false);
  // Smazání všech akordů varianty: akordy řádku se znovu neobjeví.
  const none = run(song, { type: 'setChords', variant: v1, k: [] }).song;
  assert.equal(K.effective(none, v1), undefined);
  assert.deepEqual(K.effective(none, v2), [[0, 'Am'], [5, 'G']]);
  // Nová varianta s vlastním textem je bez akordů i v řádku s akordy řádku.
  const nv = run(song, { type: 'addVariant', line: lid, x: 'Jinak' });
  assert.equal(K.effective(nv.song, nv.created[0]), undefined);
  assert.deepEqual(K.effective(nv.song, v1), [[0, 'Am'], [5, 'G']]);
  assert.equal(vids.length, 1);
});

test('transposeChords: trvalý přepis celé písně (varianty i řádky) nebo varianty, pravopis podle tóniny, limit délky', () => {
  let { song, lines, vids } = withChords('Když Praha spí\na Eva jde', [[[0, 'F'], [5, 'C/E']], [[0, 'Dm'], [2, 'N.C.']]]);
  song = { ...song, r: { ...song.r, [lines[1]]: { ...song.r[lines[1]], k: [[0, 'G7']] } } };
  const up = run(song, { type: 'transposeChords', n: 5 }).song;
  assert.deepEqual(up.a[vids[0]].k, [[0, 'B'], [5, 'F/A']]);
  assert.deepEqual(up.a[vids[1]].k, [[0, 'Gm'], [2, 'N.C.']]);
  assert.deepEqual(up.r[lines[1]].k, [[0, 'C7']]);
  assert.deepEqual(run(song, { type: 'transposeChords', n: 5, names: 'en' }).song.a[vids[0]].k, [[0, 'Bb'], [5, 'F/A']]);
  const back = run(up, { type: 'transposeChords', n: -5 }).song;
  assert.deepEqual(back.a[vids[0]].k, [[0, 'F'], [5, 'C/E']]);
  const one = run(song, { type: 'transposeChords', n: 2, variant: vids[1] }).song;
  assert.deepEqual(one.a[vids[1]].k, [[0, 'Em'], [2, 'N.C.']]);
  assert.deepEqual(one.a[vids[0]].k, [[0, 'F'], [5, 'C/E']]);
  assert.deepEqual(run(song, { type: 'transposeChords', n: 0 }).song.a, song.a);
  assert.throws(() => run(song, { type: 'transposeChords', n: 1.5 }), (e) => e.code === 'op');
  const big = withChords('Když', [[[0, 'C13(b9#11)add6/E']]]);
  assert.equal(big.song.a[big.vids[0]].k[0][1].length, 16);
  assert.throws(() => run(big.song, { type: 'transposeChords', n: 1, acc: 'sharp' }), (e) => e.code === 'limit');
});

// --- posun akordů při úpravě textu ------------------------------------------------------------

test('setText: psaní před akordem ho posune, smazání pod akordem → začátek úseku, nic se nemaže', () => {
  const { song, vids } = withChords('Když Praha spí', [[[0, 'Am'], [5, 'G'], [11, 'C']]]);
  const v = vids[0];
  const set = (x, s = song) => run(s, { type: 'setText', variant: v, x }).song.a[v].k;
  assert.deepEqual(set('A Když Praha spí'), [[2, 'Am'], [7, 'G'], [13, 'C']]);
  assert.deepEqual(set('Když Prahaa spí'), [[0, 'Am'], [5, 'G'], [12, 'C']]);
  assert.deepEqual(set('Když spí'), [[0, 'Am'], [5, 'G'], [5, 'C']], 'akord na smazaném slově na začátek úseku, s akordem tam do sledu');
  assert.deepEqual(set('Když Brno spí'), [[0, 'Am'], [5, 'G'], [10, 'C']], 'přepsané slovo: akord zůstane na prvním písmenu');
  assert.deepEqual(set(''), [[0, 'Am'], [0, 'G'], [0, 'C']], 'prázdný řádek: akordy na konci řádku (jedno místo), nic se neztratí');
  assert.deepEqual(set('Když Praha spí'), [[0, 'Am'], [5, 'G'], [11, 'C']]);
  // Kódové body: emoji před akordem posune o 1.
  assert.deepEqual(set('🎸Když Praha spí'), [[1, 'Am'], [6, 'G'], [12, 'C']]);
  // NFD vstup se uloží v NFC, akordy sedí.
  assert.deepEqual(set('Ty Když Praha spí'.normalize('NFD')), [[3, 'Am'], [8, 'G'], [14, 'C']]);
  // Bez akordů beze změny a bez pole k.
  const plain = withChords('Když', []);
  assert.equal('k' in run(plain.song, { type: 'setText', variant: plain.vids[0], x: 'Jinak' }).song.a[plain.vids[0]], false);
});

test('splitLine / joinLine / addVariant (kopie): akordy jdou s textem', () => {
  const { song, lines, vids } = withChords('Když Praha spí', [[[0, 'Am'], [5, 'G'], [11, 'C']]]);
  const split = run(song, { type: 'splitLine', line: lines[0], at: 5 });
  const nl = split.created[0];
  assert.deepEqual(split.song.a[vids[0]].k, [[0, 'Am']]);
  assert.deepEqual(split.song.a[split.song.r[nl].m].k, [[0, 'G'], [6, 'C']], 'akord přesně na místě rozdělení jde dolů');
  const joined = run(split.song, { type: 'joinLine', line: nl }).song;
  assert.equal(joined.a[vids[0]].x, 'Když Praha spí');
  assert.deepEqual(joined.a[vids[0]].k, [[0, 'Am'], [5, 'G'], [11, 'C']]);
  // Rozdělení bez akordů za místem: nový řádek bez k.
  const tail = run(song, { type: 'splitLine', line: lines[0], at: 14 });
  assert.equal('k' in tail.song.a[tail.song.r[tail.created[0]].m], false);
  // Rozdělení v UTF-16 indexu za emoji (pozice akordů v kódových bodech).
  const emo = withChords('🎸 Praha', [[[0, 'C'], [2, 'G']]]);
  const se = run(emo.song, { type: 'splitLine', line: emo.lines[0], at: 3 });
  assert.deepEqual(se.song.a[emo.vids[0]].k, [[0, 'C']]);
  assert.deepEqual(se.song.a[se.song.r[se.created[0]].m].k, [[0, 'G']]);
  // Ctrl+Enter: kopie hlavního znění i s akordy.
  const copy = run(song, { type: 'addVariant', line: lines[0] });
  assert.deepEqual(copy.song.a[copy.created[0]].k, [[0, 'Am'], [5, 'G'], [11, 'C']]);
  assert.notEqual(copy.song.a[copy.created[0]].k, song.a[vids[0]].k, 'kopie, ne stejné pole');
  // Duplikát části kopíruje akordy.
  const dup = run(song, { type: 'duplicatePart', part: song.p[0].i });
  const dl = dup.song.p[1].r[0];
  assert.deepEqual(dup.song.a[dup.song.r[dl].m].k, [[0, 'Am'], [5, 'G'], [11, 'C']]);
});

test('joinLine: konec prvního a začátek připojeného řádku se sejdou na jednom místě (nic se neztratí)', () => {
  // Konec „ab“ (G) + začátek „cd“ (Am na písmenu): bez mezery na konci prvního textu na prvním znaku připojeného.
  let { song, lines, vids } = withChords('ab\ncd');
  song = run(song, { type: 'setChord', variant: vids[0], at: 5, chord: 'G' }).song;
  assert.deepEqual(song.a[vids[0]].k, [[2, 'G']]);
  song = run(song, { type: 'setChord', variant: vids[1], at: 0, chord: 'Am' }).song;
  const j1 = run(song, { type: 'joinLine', line: lines[1] }).song;
  assert.equal(j1.a[vids[0]].x, 'abcd');
  assert.deepEqual(j1.a[vids[0]].k, [[2, 'G'], [2, 'Am']]);
  const vj = LC.validate.validateSong(JSON.parse(JSON.stringify(j1)));
  assert.deepEqual(vj.warnings, [], 'validace nic nezahodí');
  // Mezera na konci prvního textu: konec a začátek (−1) připojeného jdou na ni.
  const r2 = withChords('Když\nPraha', [undefined, [[-1, 'G'], [-1, 'D'], [0, 'C']]]);
  let s2 = run(r2.song, { type: 'setText', variant: r2.vids[0], x: 'Když ' }).song;
  s2 = run(s2, { type: 'setChords', variant: r2.vids[0], k: [[0, 'Am'], [5, 'E7']] }).song;
  const j2 = run(s2, { type: 'joinLine', line: r2.lines[1] }).song;
  assert.equal(j2.a[r2.vids[0]].x, 'Když Praha');
  assert.deepEqual(j2.a[r2.vids[0]].k, [[0, 'Am'], [4, 'E7'], [4, 'G'], [4, 'D'], [5, 'C']]);
  // Prázdný první řádek: všechno na začátek textu.
  const r3 = withChords('x\ncd', [[[0, 'C']], [[-1, 'Am']]]);
  let s3 = run(r3.song, { type: 'setText', variant: r3.vids[0], x: '' }).song;
  const j3 = run(s3, { type: 'joinLine', line: r3.lines[1] }).song;
  assert.equal(j3.a[r3.vids[0]].x, 'cd');
  assert.deepEqual(j3.a[r3.vids[0]].k, [[0, 'C'], [0, 'Am']]);
  assert.ok(LC.validate.validChords(j3.a[r3.vids[0]].k));
});

test('splitLine: začátek řádku zůstává nahoře, Enter na konci nechá nahoře i konec, sekvence jde celá', () => {
  const { song, lines, vids } = withChords('Když Praha spí', [[[-1, 'G'], [0, 'Am'], [5, 'C'], [5, 'G'], [14, 'E7']]]);
  const mid = run(song, { type: 'splitLine', line: lines[0], at: 5 });
  assert.deepEqual(mid.song.a[vids[0]].k, [[-1, 'G'], [0, 'Am']]);
  assert.deepEqual(mid.song.a[mid.song.r[mid.created[0]].m].k, [[0, 'C'], [0, 'G'], [9, 'E7']]);
  const end = run(song, { type: 'splitLine', line: lines[0], at: 14 });
  assert.deepEqual(end.song.a[vids[0]].k, [[-1, 'G'], [0, 'Am'], [5, 'C'], [5, 'G'], [14, 'E7']], 'konec zůstane nahoře');
  assert.equal('k' in end.song.a[end.song.r[end.created[0]].m], false);
  const start = run(song, { type: 'splitLine', line: lines[0], at: 0 });
  assert.deepEqual(start.song.a[vids[0]].k, [[-1, 'G']], 'začátek zůstane nahoře');
  assert.deepEqual(start.song.a[start.song.r[start.created[0]].m].k, [[0, 'Am'], [5, 'C'], [5, 'G'], [14, 'E7']]);
});

test('setChord se sekvencí, začátek a konec řádku; moveChord přesune celou sekvenci', () => {
  let { song, vids } = withChords('Když Praha spí', []);
  const v = vids[0];
  const k = () => song.a[v].k;
  song = run(song, { type: 'setChord', variant: v, at: -1, chords: ['G', 'D'] }).song;
  song = run(song, { type: 'setChord', variant: v, at: 11, chords: ['C', ' g ', '', 'Am'] }).song;
  song = run(song, { type: 'setChord', variant: v, at: 4, chord: 'E' }).song;
  song = run(song, { type: 'setChord', variant: v, at: 40, chords: ['E7', 'Am'] }).song;
  assert.deepEqual(k(), [[-1, 'G'], [-1, 'D'], [4, 'E'], [11, 'C'], [11, 'g'], [11, 'Am'], [14, 'E7'], [14, 'Am']]);
  assert.ok(LC.validate.validChords(k()));
  song = run(song, { type: 'setChord', variant: v, at: 11, chords: ['F'] }).song;
  assert.deepEqual(k().filter((c) => c[0] === 11), [[11, 'F']], 'sekvence se nahradí celá');
  song = run(song, { type: 'setChord', variant: v, at: -1, chords: [] }).song;
  assert.equal(k().some((c) => c[0] === -1), false, 'prázdná = smazat místo');
  song = run(song, { type: 'setChord', variant: v, at: 14, chords: ['E7', 'Am'] }).song;
  song = run(song, { type: 'moveChord', variant: v, from: 14, to: -1 }).song;
  assert.deepEqual(k(), [[-1, 'E7'], [-1, 'Am'], [4, 'E'], [11, 'F']]);
  assert.throws(() => run(song, { type: 'moveChord', variant: v, from: -1, to: 4 }), (e) => e.code === 'taken');
  song = run(song, { type: 'moveChord', variant: v, from: -1, to: 99 }).song;
  assert.deepEqual(k(), [[4, 'E'], [11, 'F'], [14, 'E7'], [14, 'Am']]);
  // Limit 200 akordů platí i pro sekvenci.
  const long = withChords('x'.repeat(300), []);
  const s2 = run(long.song, { type: 'setChords', variant: long.vids[0], k: Array.from({ length: 199 }, (_, i) => [i, 'C']) }).song;
  assert.throws(() => run(s2, { type: 'setChord', variant: long.vids[0], at: 250, chords: ['D', 'E'] }), (e) => e.code === 'limit');
});

test('splitSeq: čárka dělí, v závorce ne; mezery a prázdné položky pryč, fixCase a clean', () => {
  assert.deepEqual(K.splitSeq('C,G,Am'), ['C', 'G', 'Am']);
  assert.deepEqual(K.splitSeq('c, g ,am'), ['C', 'G', 'Am']);
  assert.deepEqual(K.splitSeq('C,,G,'), ['C', 'G']);
  assert.deepEqual(K.splitSeq('G7(b9,13),D/H'), ['G7(b9,13)', 'D/H']);
  assert.deepEqual(K.splitSeq(''), []);
  assert.deepEqual(K.splitSeq(' , '), []);
  assert.deepEqual(K.splitSeq('x2,N.C.'), ['x2', 'N.C.']);
});

test('fuzz: rozdělení a spojení řádků s čekajícími akordy → akordy platné a žádný se neztratí', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const rand = xorshift(seed * 40503);
    const rnd = (n) => Math.floor(rand() * n);
    const CH = ['a', 'b', ' ', 'ř', '🎸'];
    const word = (n) => Array.from({ length: n }, () => CH[rnd(CH.length)]).join('');
    let { song } = withChords(Array.from({ length: 4 }, () => word(rnd(6)) || 'a').join('\n'));
    const count = (s) => Object.values(s.a).reduce((n, v) => n + (v.k ? v.k.length : 0), 0) + Object.values(s.r).reduce((n, l) => n + (l.k ? l.k.length : 0), 0);
    for (let step = 0; step < 25; step++) {
      const lines = LC.model.lineOrder(song);
      const lid = lines[rnd(lines.length)];
      const vid = song.r[lid].m;
      const len = Array.from(song.a[vid].x).length;
      const ops = [
        () => ({ type: 'setChord', variant: vid, at: rnd(len + 4), chord: ['Am', 'G', 'C', 'D7'][rnd(4)] }),
        () => ({ type: 'setText', variant: vid, x: rand() < 0.3 ? '' : word(rnd(5)) }),
        () => ({ type: 'splitLine', line: lid, at: rnd(song.a[vid].x.length + 1) }),
        () => ({ type: 'joinLine', line: lid }),
        () => ({ type: 'joinLine', line: lid }),
      ];
      const o = ops[rnd(ops.length)]();
      const before = count(song);
      let next;
      try {
        next = run(song, o).song;
      } catch {
        continue;
      }
      const msg = 'seed ' + seed + ' krok ' + step + ' ' + JSON.stringify(o);
      for (const v of Object.values(next.a)) if (v.k) assert.ok(LC.validate.validChords(v.k), msg + ': platné ' + JSON.stringify(v.k));
      if (o.type === 'joinLine' || o.type === 'splitLine' || o.type === 'setText') assert.equal(count(next), before, msg + ': počet akordů');
      song = next;
    }
  }
});

function xorshift(seed) {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
}

test('setChord na konci řádku nahradí i starší akordy uložené dál za koncem textu', () => {
  const { song, vids } = withChords('ab', [[[0, 'Am'], [4, 'G'], [6, 'C']]]);
  const v = vids[0];
  const set = (at, chords) => run(song, { type: 'setChord', variant: v, at, chords }).song.a[v].k;
  assert.deepEqual(set(2, ['D']), [[0, 'Am'], [2, 'D']]);
  assert.deepEqual(set(9, ['D', 'E']), [[0, 'Am'], [2, 'D'], [2, 'E']]);
  assert.deepEqual(set(2, []), [[0, 'Am']]);
  assert.deepEqual(set(0, ['F']), [[0, 'F'], [4, 'G'], [6, 'C']]);
});

test('fixSeqCase: velké první písmeno každého akordu sledu, za čárkou v závorce ne', () => {
  assert.equal(K.fixSeqCase('c,g,am'), 'C,G,Am');
  assert.equal(K.fixSeqCase('am, d'), 'Am, D');
  assert.equal(K.fixSeqCase('g7(b9,b13),c'), 'G7(b9,b13),C');
  assert.equal(K.fixSeqCase('x2,n.c.'), 'x2,n.c.');
  assert.equal(K.fixSeqCase('Dm7'), 'Dm7');
});

test('smazaná mezera s akordem: akord přejde na písmeno za ní, se sledem tam se spojí (E před C G Am)', () => {
  assert.deepEqual(K.shiftForText([[10, 'E']], 'Když Praha spí', 'Když Prahaspí'), [[10, 'E']]);
  assert.deepEqual(K.shiftForText([[-1, 'G'], [10, 'E'], [11, 'C'], [11, 'G'], [11, 'Am']], 'Když Praha spí', 'Když Prahaspí'),
    [[-1, 'G'], [10, 'E'], [10, 'C'], [10, 'G'], [10, 'Am']]);
  // Smazané slovo: obě skupiny ze smazaného úseku jdou na písmeno za ním v pořadí.
  assert.deepEqual(K.shiftForText([[5, 'G'], [8, 'D'], [11, 'C']], 'Když Praha spí', 'Když spí'), [[5, 'G'], [5, 'D'], [5, 'C']]);
});

test('fuzz: náhodné úpravy textu s akordy → akordy platné, sekvence a začátek drží, žádný se neztratí, před úpravou beze změny', () => {
  const CH = ['a', 'b', ' ', 'á', 'ř', '🎸', 'K', '+'];
  for (let seed = 1; seed <= 400; seed++) {
    const rand = xorshift(seed * 2654435761);
    const rnd = (n) => Math.floor(rand() * n);
    const word = (n) => Array.from({ length: n }, () => CH[rnd(CH.length)]).join('');
    let x = word(1 + rnd(30));
    /** @type {[number, string][]} */
    let k = [];
    let n = 0;
    const len0 = Array.from(x).length;
    for (let p = rand() < 0.3 ? -1 : rnd(3); p <= len0 && k.length < 12; p += 1 + rnd(4)) {
      const m = rand() < 0.3 ? 1 + rnd(3) : 1;
      for (let j = 0; j < m; j++) k.push([p, 'C' + n++]);
    }
    if (!k.length) k = [[0, 'C0']];
    for (let step = 0; step < 15; step++) {
      const cps = Array.from(x);
      const at = rnd(cps.length + 1);
      const del = rnd(Math.min(5, cps.length - at) + 1);
      const ins = rand() < 0.6 ? word(rnd(4)) : '';
      const next = cps.slice(0, at).join('') + ins + cps.slice(at + del).join('');
      const nlen = Array.from(next).length;
      const out = K.shiftForText(k, x, next) || [];
      const msg = 'seed ' + seed + ' krok ' + step + ' ' + JSON.stringify([x, next, k]);
      const e = K.diff(x, next);
      const hit = (/** @type {number} */ p) => p >= e.at && p < e.at + e.del;
      assert.equal(out.length, k.length, msg + ': počet');
      assert.deepEqual(out.map((c) => c[1]), k.map((c) => c[1]), msg + ': pořadí');
      for (let i = 1; i < out.length; i++) {
        assert.ok(out[i][0] >= out[i - 1][0], msg + ': neklesající');
        // Sekvence se neroztrhne; různá místa se spojí jen na konci řádku, nebo když se znak jednoho smazal.
        if (k[i][0] === k[i - 1][0]) assert.equal(out[i][0], out[i - 1][0], msg + ': sekvence drží');
        else if (out[i][0] === out[i - 1][0]) assert.ok(out[i][0] === nlen || hit(k[i][0]) || hit(k[i - 1][0]), msg + ': spojení jen na konci nebo ze smazaného');
      }
      for (let i = 0; i < k.length; i++) {
        if (k[i][0] < 0) assert.equal(out[i][0], -1, msg + ': začátek se nehne');
        assert.ok(out[i][0] <= nlen, msg + ': nejvýš konec řádku');
      }
      assert.ok(LC.validate.validChords(out), msg + ': platné');
      // Akordy před místem úpravy (podle skutečného rozdílu) se nehnou.
      for (let i = 0; i < k.length && k[i][0] < e.at; i++) assert.equal(out[i][0], k[i][0], msg + ': před úpravou');
      // Bez akordu v upraveném úseku zůstanou akordy za ním na svém znaku.
      if (!k.some((c) => c[0] >= e.at && c[0] < e.at + e.del)) {
        const d = Array.from(e.ins).length - e.del;
        for (let i = 0; i < k.length; i++) if (k[i][0] >= e.at + e.del) assert.equal(out[i][0], Math.min(k[i][0] + d, nlen), msg + ': za úpravou');
      }
      x = next;
      k = out;
    }
  }
});

test('lomené akordy: bas se transponuje zvlášť, posuvka basu jako u kořene (cs, en, styl písně), i v sekvenci', () => {
  const T = (c, n, o = { names: 'cs', flat: false }) => K.transpose(c, n, o);
  assert.equal(T('D/H', 2), 'E/C#');
  assert.equal(T('Bb/D', 2), 'C/E');
  assert.equal(T('G/H', 2), 'A/C#');
  assert.equal(T('Fis/Ais', 2), 'Gis/C');
  assert.equal(T('Am/G', 2), 'Hm/A');
  assert.equal(T('C6/9', 2), 'D6/9', '6/9 není bas');
  assert.equal(T('D/H', 2, { names: 'cs', flat: false, style: 'cz' }), 'E/Cis', 'píseň psaná česky: bas bez posuvky přebírá styl');
  assert.equal(T('D/H', 2, { names: 'en', flat: false }), 'E/C#');
  assert.equal(T('G/B', 2, { names: 'en', flat: false }), 'A/C#', 'anglicky B = h i u basu');
  assert.equal(T('D/X', 2), 'D/X', 'nerozpoznaný bas = celý akord beze změny');
  // Sekvence D/H,G v písni: zobrazení i trvalý přepis po akordech.
  let { song, vids } = withChords('Když Praha spí', [[[0, 'D/H'], [0, 'G'], [5, 'Em']]]);
  const sp = K.spelling(song, 2, { names: 'cs' });
  assert.deepEqual(K.display(song.a[vids[0]].x, song.a[vids[0]].k, { ...sp, shift: 2 }).map((it) => it.at + ':' + it.chord), ['0:E/C#', '0:A', '5:F#m']);
  song = run(song, { type: 'transposeChords', n: 2 }).song;
  assert.deepEqual(song.a[vids[0]].k, [[0, 'E/C#'], [0, 'A'], [5, 'F#m']]);
  const items = K.display('Když', [[0, 'D/H'], [0, 'G']], { names: 'cs' });
  assert.equal(LC.chordui.describe(items, 'Když'), 'Akordy: D, bas H, G nad Když.');
});

test('TXT s akordy: začátek řádku odsadí text, mezera, sekvence vedle sebe, konec 1 mezeru za textem', () => {
  const { song } = withChords('Když Praha spí', [[[-1, 'G'], [-1, 'D'], [0, 'Am'], [4, 'E'], [11, 'C'], [11, 'G'], [11, 'Am'], [14, 'E7']]]);
  assert.equal(LC.text.toTxt(song, { chords: true }), 'Noční město\n\n[Sloka 1]\nG D  Am  E      C G Am  E7\n     Když Praha spí\n');
  assert.equal(LC.text.toTxt(song, { chords: { t: 2 } }), 'Noční město\n\n[Sloka 1]\nA E  Hm  F#     D A Hm  F#7\n     Když Praha spí\n');
  // Konec řádku: 1 mezera za textem.
  const end = withChords('Praha', [[[0, 'C'], [5, 'G']]]);
  assert.equal(LC.text.toTxt(end.song, { chords: true }), 'Noční město\n\n[Sloka 1]\nC     G\nPraha\n');
  assert.equal(K.chordLine([{ at: -1, chord: 'G' }, { at: 2, chord: 'C' }], 5), 'G    C');
  assert.equal(K.chordIndent([{ at: -1, chord: 'G' }, { at: -1, chord: 'D' }]), 5);
  assert.equal(K.chordIndent([{ at: 0, chord: 'G' }]), 0);
});

// --- sloučení odkazu --------------------------------------------------------------------------

test('sloučení odkazu: akordy u mě chybí → položka, jiné → spor (výchozí Moje), stejné → nic; k řádku z odkazu', () => {
  const base = withChords('Když Praha spí\na Eva jde', []);
  const v0 = base.vids[0];
  const theirs = run(base.song, { type: 'setChords', variant: v0, k: [[0, 'Am'], [5, 'G']] }).song;
  const p = LC.merge.plan(base.song, theirs);
  assert.equal(p.conflicts.length, 0);
  assert.equal(p.items.length, 1);
  assert.equal(p.items[0].id, 'k:' + v0);
  assert.equal(p.items[0].kind, 'chords');
  assert.equal(p.items[0].label, 'Akordy u „Když Praha spí“');
  assert.deepEqual(p.items[0].meta, ['Am · G']);
  // Bez výběru se nic nepřevezme (žádné tiché doplnění).
  assert.equal('k' in LC.merge.apply(base.song, theirs, {}, { now: NOW }).song.a[v0], false);
  const merged = LC.merge.apply(base.song, theirs, { items: ['k:' + v0] }, { now: NOW }).song;
  assert.deepEqual(merged.a[v0].k, [[0, 'Am'], [5, 'G']]);
  assert.ok(LC.merge.plan(merged, theirs).empty, 'podruhé nic');
  // Stejné akordy = nic.
  assert.ok(LC.merge.plan(theirs, theirs).empty);
  // Jiné akordy = spor, výchozí Moje.
  const mine = run(base.song, { type: 'setChords', variant: v0, k: [[0, 'Am'], [5, 'C']] }).song;
  const c = LC.merge.plan(mine, theirs);
  assert.equal(c.items.length, 0);
  assert.deepEqual(c.conflicts.map((x) => [x.id, x.kind, x.legend, x.mine, x.theirs]), [['k:' + v0, 'chords', 'Akordy u „Když Praha spí“', 'Am · C', 'Am · G']]);
  assert.deepEqual(LC.merge.apply(mine, theirs, {}, { now: NOW }).song.a[v0].k, [[0, 'Am'], [5, 'C']]);
  const took = LC.merge.apply(mine, theirs, { take: ['k:' + v0] }, { now: NOW }).song;
  assert.deepEqual(took.a[v0].k, [[0, 'Am'], [5, 'G']]);
  assert.ok(LC.merge.plan(took, theirs).empty);
  // k řádku z odkazu (starší data): porovnají se akordy platné pro variantu, převezme se jako k varianty.
  const lid = base.lines[1];
  const lineK = { ...base.song, r: { ...base.song.r, [lid]: { ...base.song.r[lid], k: [[0, 'Dm']] } } };
  const pl = LC.merge.plan(base.song, lineK);
  assert.deepEqual(pl.items.map((x) => x.id), ['k:' + base.vids[1]]);
  const ml = LC.merge.apply(base.song, lineK, { items: ['k:' + base.vids[1]] }, { now: NOW }).song;
  assert.deepEqual(ml.a[base.vids[1]].k, [[0, 'Dm']]);
  assert.ok(LC.merge.plan(ml, lineK).empty);
  // Nová varianta z odkazu nese své akordy (i akordy svého řádku).
  const nv = run(base.song, { type: 'addVariant', line: lid, x: 'a Eva spí' }).song;
  const nvK = { ...nv, r: { ...nv.r, [lid]: { ...nv.r[lid], k: [[0, 'Dm']] } } };
  const pv = LC.merge.plan(base.song, nvK);
  const mv = LC.merge.apply(base.song, nvK, { items: pv.items.map((x) => x.id) }, { now: NOW }).song;
  const added = mv.r[lid].v.find((v) => mv.a[v].x === 'a Eva spí');
  assert.deepEqual(mv.a[added].k, [[0, 'Dm']]);
  assert.ok(LC.merge.plan(mv, nvK).empty);
});

// --- synchronizace ----------------------------------------------------------------------------

test('synchronizace: akordy změněné na jedné straně se sloučí s přídavky druhé, dvě různé změny = spor (kopie)', () => {
  const base = withChords('Když Praha spí\na Eva jde', [[[0, 'C']]]);
  const [v0, v1] = base.vids;
  const mine = run(base.song, { type: 'setChords', variant: v1, k: [[0, 'Am'], [2, 'G']] }).song;
  const theirs = run(base.song, { type: 'insertLine', part: base.song.p[0].i, index: 2, text: 'a ráno nic' }).song;
  const r = LC.merge.forSync(base.song, mine, theirs, { now: NOW });
  assert.equal(r.reason, '');
  assert.deepEqual(r.song.a[v1].k, [[0, 'Am'], [2, 'G']]);
  assert.equal(LC.model.lineOrder(r.song).length, 3);
  // Změna akordů na obou stranách u různých variant.
  const t2 = run(base.song, { type: 'transposeChords', n: 2, variant: v0 }).song;
  const r2 = LC.merge.forSync(base.song, mine, t2, { now: NOW });
  assert.equal(r2.reason, '');
  assert.deepEqual(r2.song.a[v0].k, [[0, 'D']]);
  assert.deepEqual(r2.song.a[v1].k, [[0, 'Am'], [2, 'G']]);
  // Smazané akordy na jedné straně se přijmou.
  const cleared = run(base.song, { type: 'setChords', variant: v0, k: [] }).song;
  const r3 = LC.merge.forSync(base.song, cleared, theirs, { now: NOW });
  assert.equal(r3.reason, '');
  assert.equal('k' in r3.song.a[v0], false);
  // Stejná změna na obou = v pořádku, různé = spor.
  assert.equal(LC.merge.forSync(base.song, mine, mine, { now: NOW }).reason, '');
  const other = run(base.song, { type: 'setChords', variant: v1, k: [[0, 'F']] }).song;
  assert.deepEqual(LC.merge.forSync(base.song, mine, other, { now: NOW }), { song: null, reason: 'conflict' });
  // Úprava textu s akordy je přepis (jako dřív) → kopie.
  const typed = run(base.song, { type: 'setText', variant: v0, x: 'Ach Když Praha spí' }).song;
  assert.equal(LC.merge.forSync(base.song, typed, theirs, { now: NOW }).reason, 'changed');
});

// --- TXT ----------------------------------------------------------------------------------------

test('TXT s akordy: řádek akordů nad řádkem, sloupce v textu bez značek, transpozice a capo, bez akordů beze změny', () => {
  let { song, vids } = withChords('Když Praha spí a Eva jde\n(mluveno) ticho', [[[0, 'Am'], [5, 'G'], [11, 'C']]]);
  assert.equal(LC.text.toTxt(song, { chords: true }), 'Noční město\n\n[Sloka 1]\nAm   G     C\nKdyž Praha spí a Eva jde\n(mluveno) ticho\n');
  assert.equal(LC.text.toTxt(song), 'Noční město\n\n[Sloka 1]\nKdyž Praha spí a Eva jde\n(mluveno) ticho\n', 'jen text');
  assert.equal(LC.text.toTxt(song, { chords: { t: 2 } }), 'Noční město\n\n[Sloka 1]\nHm   A     D\nKdyž Praha spí a Eva jde\n(mluveno) ticho\n');
  assert.equal(LC.text.toTxt(song, { chords: { c: 3 } }), 'Noční město\nCapo 3\n\n[Sloka 1]\nF#m  E     A\nKdyž Praha spí a Eva jde\n(mluveno) ticho\n');
  // Režim důrazu: TXT bez značek, akordy ve sloupcích textu bez značek; se značkami bez akordů.
  song = run(song, { type: 'setStressMode', on: true }).song;
  song = run(song, { type: 'setText', variant: vids[0], x: 'KDYž +Praha spí a Eva jde' }).song;
  assert.deepEqual(song.a[vids[0]].k, [[0, 'Am'], [6, 'G'], [12, 'C']]);
  assert.equal(LC.text.toTxt(song, { chords: true }), 'Noční město\n\n[Sloka 1]\nAm   G     C\nKdyž Praha spí a Eva jde\n(mluveno) ticho\n');
  assert.equal(LC.text.toTxt(song, { chords: true, marks: true }), LC.text.toTxt(song, { marks: true }));
  // Řádek bez textu s čekajícími akordy: jen řádek akordů (akordy se neztratí), bez akordů se vynechá.
  const wait = withChords('Ulice\nx', [undefined, [[0, 'G'], [1, 'D']]]);
  const ws = run(wait.song, { type: 'setText', variant: wait.vids[1], x: '' }).song;
  assert.equal(LC.text.toTxt(ws, { chords: true }), 'Noční město\n\n[Sloka 1]\nUlice\nG D\n');
  assert.equal(LC.text.toTxt(ws), 'Noční město\n\n[Sloka 1]\nUlice\n');
  const plain = fromText('Ulice prázdné jsou\n\nJeště je tma').song;
  assert.equal(LC.text.toTxt(plain, { chords: true }), LC.text.toTxt(plain));
});

// --- MCP ------------------------------------------------------------------------------------------

test('MCP beze změny: nové op nejsou pro AI, get_song vrací stejný výstup s akordy i bez, setText od AI akordy posune', async () => {
  const A = LC.actions;
  for (const t of ['setChord', 'moveChord', 'setChords', 'transposeChords']) {
    assert.ok(LC.ops.TYPES.includes(t), t);
    assert.ok(!A.OPS.includes(t), t + ' není v nástrojích AI');
  }
  const map = new Map();
  const storage = { get length() { return map.size; }, key: (i) => [...map.keys()][i] ?? null, getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
  const HREF = 'file:///home/x/lyricon/index.html';
  const plainSong = { ...fromText('Když Praha spí\na Eva jde', 'Noční město').song, id: 'aaaaaaaaaa' };
  const vid = plainSong.r[plainSong.p[0].r[0]].m;
  const chordSong = { ...run(plainSong, { type: 'setChords', variant: vid, k: [[0, 'Am'], [5, 'G']] }).song, id: 'bbbbbbbbbb', u: plainSong.u };
  for (const s of [plainSong, chordSong]) storage.setItem(LC.store.SONG_PREFIX + s.id, LC.codec.withFragment(HREF, LC.codec.encodeSync(s)));
  const store = LC.store.createStore({ storage, getHref: () => HREF + '#x', replaceUrl: () => {}, debounceMs: 0 });
  const ctx = { store, now: () => NOW + 1000, notify: () => {} };
  const call = async (name, input) => {
    const r = await A.call(ctx, name, input);
    assert.equal(r.ok, true, JSON.stringify(r.error));
    return r.data;
  };
  for (const format of ['text', 'structure']) {
    const a = await call('lyricon_get_song', { id: plainSong.id, format });
    const b = await call('lyricon_get_song', { id: chordSong.id, format });
    assert.notEqual(a.hash, b.hash, 'obsah se liší → jiný hash');
    const strip = (o) => JSON.stringify({ ...o, hash: undefined, id: undefined });
    assert.equal(strip(a), strip(b), format);
  }
  const list = await call('lyricon_list_songs', {});
  assert.equal(list.songs.length, 2);
  const { hash } = await call('lyricon_get_song', { id: chordSong.id });
  await call('lyricon_edit_song', { id: chordSong.id, baseHash: hash, ops: [{ type: 'setText', variant: vid, x: 'Ach Když Praha spí' }] });
  const got = (await LC.codec.decode(storage.getItem(LC.store.SONG_PREFIX + chordSong.id))).song;
  assert.deepEqual(got.a[vid].k, [[4, 'Am'], [9, 'G']]);
});

// --- starší aplikace --------------------------------------------------------------------------

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

/** Zdrojáky aplikace z revize `rev` do dočasné složky (null = revize v klonu není, mělký klon). */
function oldApp(rev) {
  const root = path.join(__dirname, '..');
  try {
    execFileSync('git', ['cat-file', '-e', rev + '^{commit}'], { cwd: root, stdio: 'ignore' });
  } catch {
    return null;
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lyricon-old-'));
  const tar = execFileSync('git', ['archive', rev, 'src', 'test/load.js'], { cwd: root, maxBuffer: 64 * 1024 * 1024 });
  execFileSync('tar', ['-x', '-C', dir], { input: tar });
  return dir;
}

// 9e6fa6b = před přízvuky, v0.2.0 = poslední vydaná verze; obě znají `k` jen jako data (validace, kanon).
for (const rev of ['9e6fa6b', 'v0.2.0']) {
  test('starší aplikace (' + rev + ') otevře píseň s akordy (varianta, řádek, důraz), kanon je bajtově stejný, úprava akordy nezahodí', async (t) => {
    const dir = oldApp(rev);
    if (!dir) {
      t.skip('revize ' + rev + ' v klonu není (mělký klon)');
      return;
    }
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    let { song, lines, vids } = withChords('KDYž +Praha spí\na Eva jde', [[[0, 'Am'], [6, 'G/H'], [12, 'C']]]);
    song = run(song, { type: 'setStressMode', on: true }).song;
    song = { ...song, r: { ...song.r, [lines[1]]: { ...song.r[lines[1]], k: [[0, 'Dm7'], [2, 'N.C.']] } } };
    const json = LC.canon.stringify(song);
    const input = { z: await LC.codec.encode(song), file: LC.codec.encodeFile(song), vid: vids[0] };
    const script = `
      const LC = require(${JSON.stringify(path.join(dir, 'test/load.js'))});
      (async () => {
        const inp = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
        const d = await LC.codec.decode(inp.z);
        const f = LC.codec.decodeFile(inp.file);
        const edited = LC.ops.apply(f.song, { type: 'setText', variant: inp.vid, x: 'Ach KDYž +Praha spí' }, { now: 1 }).song;
        process.stdout.write(JSON.stringify({ canon: LC.canon.stringify(d.song), warnings: d.warnings.concat(f.warnings),
          again: await LC.codec.encode(d.song), file: LC.canon.stringify(f.song), edited: LC.codec.encodeFile(edited) }));
      })().catch((e) => { console.error(e); process.exit(1); });`;
    const res = JSON.parse(execFileSync(process.execPath, ['-e', script], { input: JSON.stringify(input), maxBuffer: 64 * 1024 * 1024 }).toString());
    assert.deepEqual(res.warnings, []);
    assert.equal(res.canon, json, 'kanon starší aplikace = kanon nové');
    assert.equal(res.file, json);
    assert.equal(LC.canon.stringify((await LC.codec.decode(res.again)).song), json, 'co starší zapíše, nová přečte celé');
    // Starší aplikace akordy při psaní neposouvá, ale nezahodí; nová píseň otevře bez varování.
    const edited = LC.codec.decodeFile(res.edited);
    assert.deepEqual(edited.warnings, []);
    assert.deepEqual(edited.song.a[vids[0]].k, [[0, 'Am'], [6, 'G/H'], [12, 'C']]);
    assert.deepEqual(edited.song.r[lines[1]].k, [[0, 'Dm7'], [2, 'N.C.']]);
  });
}
