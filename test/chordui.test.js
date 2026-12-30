'use strict';
// Akordy krok B: zobrazení bez DOM – nastavení zařízení (Zobrazit, transpozice a capo podle písně, posuvky,
// zápis), akordy varianty k zobrazení, úseky „akord nad textem“ pro Čtení, výslovnost a popis pro čtečku,
// texty hlavičky a Čtení (UX akordů kap. 4–6, 9, 10; tech. poznámka kap. 4.4, 6, 9).
const test = require('node:test');
const assert = require('node:assert/strict');
const { LC, run, fromText } = require('./helpers.js');

const C = LC.chordui;

/** Úložiště jako localStorage. */
function memStorage() {
  /** @type {Map<string, string>} */
  const m = new Map();
  return { getItem: (/** @type {string} */ k) => (m.has(k) ? /** @type {string} */ (m.get(k)) : null), setItem: (/** @type {string} */ k, /** @type {string} */ v) => void m.set(k, String(v)), map: m };
}

/** Píseň z textu s akordy řádků. */
function withChords(text, chords = [], t = 'Noční město') {
  let { song, lines } = fromText(text, t);
  chords.forEach((k, i) => {
    if (k) song = run(song, { type: 'setChords', variant: song.r[lines[i]].m, k }).song;
  });
  return { song, lines, vids: lines.map((l) => song.r[l].m) };
}

test('nastavení: výchozí hodnoty, uložení pod klíči lyricon:chord-*, nic jiného', () => {
  const st = memStorage();
  const p = C.createPrefs(st);
  assert.equal(p.show(), true);
  assert.equal(p.acc(), 'auto');
  assert.equal(p.names(), 'cs');
  assert.deepEqual(p.key('abc'), { t: 0, c: 0 });
  p.setShow(false);
  p.setAcc('flat');
  p.setNames('en');
  p.setKey('abc', { t: 2, c: 3 });
  const again = C.createPrefs(st);
  assert.equal(again.show(), false);
  assert.equal(again.acc(), 'flat');
  assert.equal(again.names(), 'en');
  assert.deepEqual(again.key('abc'), { t: 2, c: 3 });
  assert.deepEqual([...st.map.keys()].sort(), ['lyricon:chord-acc', 'lyricon:chord-key', 'lyricon:chord-names', 'lyricon:chord-view']);
});

test('nastavení: transpozice a capo podle písně – meze, nuly odeberou záznam, nejvýš 200 písní', () => {
  const st = memStorage();
  const p = C.createPrefs(st);
  p.setKey('a', { t: 15, c: -2 });
  assert.deepEqual(p.key('a'), { t: 11, c: 0 });
  p.setKey('a', { t: -40, c: 30 });
  assert.deepEqual(p.key('a'), { t: -11, c: 11 });
  p.setKey('a', { t: 0, c: 0 });
  assert.deepEqual(JSON.parse(/** @type {string} */ (st.getItem('lyricon:chord-key'))), []);
  for (let i = 0; i < 230; i++) p.setKey('s' + i, { t: 1, c: 0 });
  const list = JSON.parse(/** @type {string} */ (st.getItem('lyricon:chord-key')));
  assert.equal(list.length, C.KEY_MAX);
  assert.deepEqual(p.key('s0'), { t: 0, c: 0 }, 'nejstarší vypadla');
  assert.deepEqual(p.key('s229'), { t: 1, c: 0 });
  // Znovu změněná píseň jde na konec (nevypadne jako nejstarší).
  p.setKey('s30', { t: 2, c: 0 });
  for (let i = 0; i < 199; i++) p.setKey('n' + i, { t: 1, c: 0 });
  assert.deepEqual(p.key('s30'), { t: 2, c: 0 });
});

test('nastavení: poškozená hodnota ani úložiště, které hází, nevadí (platí do obnovení stránky)', () => {
  const st = memStorage();
  st.setItem('lyricon:chord-key', '{nejde');
  st.setItem('lyricon:chord-acc', 'divné');
  const p = C.createPrefs(st);
  assert.deepEqual(p.key('x'), { t: 0, c: 0 });
  assert.equal(p.acc(), 'auto');
  const broken = { getItem: () => { throw new Error('zakázáno'); }, setItem: () => { throw new Error('plno'); } };
  const q = C.createPrefs(broken);
  q.setShow(false);
  q.setKey('x', { t: 3, c: 1 });
  assert.equal(q.show(), false);
  assert.deepEqual(q.key('x'), { t: 3, c: 1 });
  const none = C.createPrefs(null);
  assert.equal(none.show(), true);
});

test('hasChords: varianta i řádek; píseň bez akordů nic', () => {
  const { song } = withChords('Když Praha spí\na Eva jde');
  assert.equal(C.hasChords(song), false);
  const w = withChords('Když Praha spí\na Eva jde', [null, [[0, 'G']]]);
  assert.equal(C.hasChords(w.song), true);
  const line = { ...song, r: { ...song.r, [song.p[0].r[0]]: { ...song.r[song.p[0].r[0]], k: [[0, 'Am']] } } };
  assert.equal(C.hasChords(/** @type {any} */ (line)), true);
});

test('viewOpts + items: transpozice − capo, pravopis podle tóniny, pozice v textu ke čtení i v zápisu', () => {
  const { song, vids, lines } = withChords('Když Praha spí', [[[0, 'Am'], [5, 'G'], [11, 'C']]]);
  const o = C.viewOpts(song, { t: 2, c: 3, names: 'cs', acc: 'auto' });
  assert.equal(o.shift, -1);
  assert.deepEqual(C.items(song, vids[0], lines[0], o).map((x) => x.chord), ['G#m', 'F#', 'H']);
  const o0 = C.viewOpts(song, { t: 0, c: 0, names: 'cs', acc: 'auto' });
  assert.deepEqual(C.items(song, vids[0], lines[0], o0).map((x) => [x.at, x.chord]), [[0, 'Am'], [5, 'G'], [11, 'C']]);
  // Píseň s důrazem: akord na „+“ patří k písmenu za ní; raw = pozice v zápisu.
  let s = run(song, { type: 'setStressMode', on: true }).song;
  s = run(s, { type: 'setText', variant: vids[0], x: 'Když +Praha spí' }).song;
  const os = C.viewOpts(s, { t: 0, c: 0, names: 'cs', acc: 'auto' });
  const k = s.a[vids[0]].k;
  assert.deepEqual(k, [[0, 'Am'], [6, 'G'], [12, 'C']], 'akordy jely s textem');
  assert.deepEqual(C.items(s, vids[0], lines[0], os).map((x) => x.at), [0, 5, 11]);
  assert.deepEqual(C.items(s, vids[0], lines[0], os, true).map((x) => x.at), [0, 6, 12]);
  assert.deepEqual(C.items(s, 'neni', lines[0], os), []);
});

test('speak: kořen česky podle zápisu, moll, kvalita doslova, bas; nerozpoznaný doslova', () => {
  const rows = [
    ['Am', 'a moll'], ['Am7', 'a moll 7'], ['Ami', 'a moll'], ['A-7', 'a moll 7'], ['G', 'G'], ['Gmaj7', 'G maj7'],
    ['Fis', 'Fis'], ['F#m', 'fis moll'], ['Db', 'Des'], ['Es', 'Es'], ['As7', 'As 7'], ['B', 'B'], ['H7', 'H 7'],
    ['Bb', 'B'], ['G/H', 'G, bas H'], ['D/F#', 'D, bas Fis'], ['Esus4', 'E sus4'], ['N.C.', 'N.C.'], ['x2', 'x2'],
  ];
  for (const [c, want] of rows) assert.equal(C.speak(c), want, c);
  assert.equal(C.speak('B', 'en'), 'H', 'anglicky B = h');
});

test('describe: „Akordy: a moll nad Když, …“; mezi slovy, na začátku a konci řádku, sekvence jedním popisem', () => {
  const list = [{ at: 0, chord: 'Am', known: true }, { at: 4, chord: 'G', known: true }, { at: 14, chord: 'C', known: true }];
  assert.equal(C.describe(list, 'Když Praha spí'), 'Akordy: a moll nad Když, G mezi Když a Praha, C na konci řádku.');
  const seq = [{ at: -1, chord: 'G', known: true }, { at: -1, chord: 'D', known: true }, { at: 11, chord: 'C', known: true }, { at: 11, chord: 'G', known: true }, { at: 11, chord: 'Am', known: true }, { at: 5, chord: 'D/H', known: true }];
  assert.equal(C.describe(seq.slice(0, 5), 'Když Praha spí'), 'Akordy: G, D na začátku řádku, C, G, a moll nad spí.');
  assert.equal(C.describe([seq[5]], 'Když Praha spí'), 'Akordy: D, bas H nad Praha.');
  assert.equal(C.describe([], 'Když'), '');
  assert.equal(C.describe([{ at: 0, chord: 'N.C.', known: false }], 'ticho', { shift: 2 }), 'Akordy: N.C., nerozpoznaný nad ticho.');
  assert.equal(C.describe([{ at: 0, chord: 'N.C.', known: false }], 'ticho'), 'Akordy: N.C. nad ticho.');
});

test('readPieces: sloupec do konce slova, slovo s akordy nedělitelné, uprostřed slova mid, akordy za koncem', () => {
  const a = (at, chord) => ({ at, chord, known: true });
  const col = (chords, t, mid = false) => ({ chords: chords.map((c) => ({ chord: c, known: true })), t, mid });
  assert.deepEqual(C.readPieces('Když Praha spí', [a(0, 'Am'), a(5, 'G')]), [
    { word: [col(['Am'], 'Když')] }, ' ', { word: [col(['G'], 'Praha')] }, ' spí',
  ]);
  // Akord uprostřed slova: začátek slova patří ke slovu, dva sloupce v jednom slově (první mid).
  assert.deepEqual(C.readPieces('domů lampy', [a(5, 'Esus4'), a(8, 'E')]), [
    'domů ', { word: [col(['Esus4'], 'lam', true), col(['E'], 'py')] },
  ]);
  assert.deepEqual(C.readPieces('lampy', [a(2, 'G')]), [{ word: ['la', col(['G'], 'mpy')] }]);
  // Nad mezerou nese sloupec jen mezeru.
  assert.deepEqual(C.readPieces('a já', [a(1, 'N.C.')]), ['a', { word: [col(['N.C.'], ' ')] }, 'já']);
  // Dva akordy na stejném místě v jednom sloupci; za koncem textu sloupec bez textu.
  assert.deepEqual(C.readPieces('ab', [a(2, 'C'), a(2, 'D')]), [{ word: ['ab', col(['C', 'D'], '')] }]);
  assert.deepEqual(C.readPieces('', [a(0, 'C'), a(0, 'G')]), [{ word: [col(['C', 'G'], '')] }]);
  assert.deepEqual(C.readPieces('text', []), ['text']);
  // Začátek řádku (at −1): prázdný sloupec před textem.
  assert.deepEqual(C.readPieces('Když spí', [a(-1, 'G'), a(-1, 'D'), a(5, 'C')]), [
    { word: [col(['G', 'D'], '')] }, 'Když ', { word: [col(['C'], 'spí')] },
  ]);
  assert.deepEqual(C.readPieces('Když', [a(-1, 'G')]), [{ word: [col(['G'], '')] }, 'Když']);
});

test('readPieces: složené úseky dají zpět celý text', () => {
  const text = 'domů přes most, kde lampy blikají do tmy';
  const list = [0, 5, 9, 16, 20, 22, 23, 40].map((at, i) => ({ at, chord: 'C' + i, known: true }));
  const flat = C.readPieces(text, list).map((p) => (typeof p === 'string' ? p : p.word.map((u) => (typeof u === 'string' ? u : u.t)).join(''))).join('');
  assert.equal(flat, text);
});

test('texty: odznak, popisek tlačítka, Čtení, půltóny, tónina pro nabídku', () => {
  assert.equal(C.badge({ t: 0, c: 0 }), '');
  assert.equal(C.badge({ t: 2, c: 0 }), '+2');
  assert.equal(C.badge({ t: -1, c: 3 }), '−1 c3');
  assert.equal(C.buttonLabel({ t: 2, c: 3 }, false), 'Píseň, transpozice +2, capo 3');
  assert.equal(C.buttonLabel({ t: 0, c: 0 }, false), 'Píseň');
  assert.equal(C.buttonLabel({ t: -1, c: 0 }, true), 'Píseň, transpozice −1, má vzkaz');
  assert.equal(C.readerNote({ t: 0, c: 3 }), 'Capo 3');
  assert.equal(C.readerNote({ t: 2, c: 0 }), 'Transpozice +2');
  assert.equal(C.readerNote({ t: 2, c: 3 }), 'Capo 3 · transpozice +2');
  assert.equal(C.readerNote({ t: 0, c: 0 }), '');
  assert.equal(C.semitones(1), '+1 půltón');
  assert.equal(C.semitones(-3), '−3 půltóny');
  assert.equal(C.semitones(5), '+5 půltónů');
  const { song } = withChords('Když Praha spí', [[[0, 'G'], [5, 'C']]]);
  const v = { names: /** @type {'cs'} */ ('cs'), acc: /** @type {'auto'} */ ('auto') };
  assert.equal(C.keyName(song, 0, v), 'G');
  assert.equal(C.keyName(song, 2, v), 'A');
  assert.equal(C.keyName(song, 3, v), 'B', 'B dur česky béčkem');
  assert.equal(C.keyName(song, 3, { names: 'en', acc: 'auto' }), 'Bb');
  const minor = withChords('ticho', [[[0, 'Am']]]).song;
  assert.equal(C.keyName(minor, 2, v), 'Hm');
  assert.equal(C.keyName(withChords('ticho', [[[0, 'N.C.']]]).song, 2, v), null);
});

test('zápis: další / předchozí slovo pro Mezeru a Tab bubliny (UX akordů 3.2)', () => {
  const x = 'Když  Praha spí, a +Eva';
  assert.deepEqual(C.wordStarts(x), [0, 6, 12, 17, 19]);
  assert.equal(C.nextWord(x, 0, 1), 6);
  assert.equal(C.nextWord(x, 4, 1), 6, 'z mezery na další slovo');
  assert.equal(C.nextWord(x, 8, 1), 12, 'ze středu slova na další');
  assert.equal(C.nextWord(x, 19, 1), null, 'poslední slovo = konec');
  assert.equal(C.nextWord(x, 8, -1), 0, 'ze středu slova na předchozí slovo, ne začátek téhož');
  assert.equal(C.nextWord(x, 6, -1), 0);
  assert.equal(C.nextWord(x, 5, -1), 0, 'z mezery na slovo před ní');
  assert.equal(C.nextWord(x, 2, -1), null);
  assert.equal(C.nextWord('', 0, 1), null);
});

test('zápis: značka důrazu „+“ a písmeno za ní jsou jedno místo (jako pás slabik)', () => {
  const x = '+Praha spí a Pra+ha';
  assert.equal(C.placeAt(x, 0, true, 'cs'), 1, '„+“ na začátku slova → písmeno za ním');
  assert.equal(C.placeAt(x, 1, true, 'cs'), 1);
  assert.equal(C.placeAt(x, 16, true, 'cs'), 17, '„+“ uvnitř slova');
  assert.equal(C.placeAt(x, 0, false, 'cs'), 0, 'bez důrazu je „+“ obyčejný znak');
  assert.equal(C.placeAt('ab', 4, true, 'cs'), 4, 'čekající akord za koncem textu zůstane');
  const b = C.band(x, [[1, 'G']], true, 'cs');
  assert.equal(b.segs[1].at, C.placeAt(x, C.wordStarts(x)[0], true, 'cs'), 'bublina i pás píšou na stejné místo');
  assert.equal(C.placeAt(x, -1, true, 'cs'), -1, 'začátek řádku zůstane');
});

test('zápis: pás slabik při transpozici ukazuje akordy jako vrstva (viewOpts), bez ní doslova', () => {
  const song = withChords('Když Praha spí', [[[0, 'Am'], [5, 'G']]]).song;
  const vid = song.r[song.p[0].r[0]].m;
  const view = C.viewOpts(song, { t: 2, c: 0, names: 'cs', acc: 'auto' });
  const shown = C.band(song.a[vid].x, song.a[vid].k, false, 'cs', view);
  assert.deepEqual(shown.segs.filter((g) => g.chords.length).map((g) => g.chords[0].chord), ['Hm', 'A']);
  const raw = C.band(song.a[vid].x, song.a[vid].k, false, 'cs');
  assert.deepEqual(raw.segs.filter((g) => g.chords.length).map((g) => g.chords[0].chord), ['Am', 'G']);
});

test('zápis: místo nad pozicí (popisek bubliny) – písmeno, mezera, začátek, konec; v písni s důrazem text ke čtení', () => {
  const pick = (o) => ({ kind: o.kind, word: o.word, syllable: o.syllable, before: o.before, after: o.after });
  assert.deepEqual(pick(C.placeInfo('Když Praha spí', 5, false, 'cs')), { kind: 'syl', word: 'Praha', syllable: 'Pra', before: '', after: '' });
  assert.deepEqual(pick(C.placeInfo('Když Praha spí', 8, false, 'cs')), { kind: 'syl', word: 'Praha', syllable: 'ha', before: '', after: '' });
  assert.deepEqual(pick(C.placeInfo('Když Praha spí', 4, false, 'cs')), { kind: 'space', word: 'Praha', syllable: 'Praha', before: 'Když', after: 'Praha' }, 'mezera mezi slovy');
  assert.deepEqual(pick(C.placeInfo('Když Praha', 10, false, 'cs')), { kind: 'end', word: '', syllable: '', before: '', after: '' }, 'za koncem');
  assert.deepEqual(pick(C.placeInfo('Když Praha', -1, false, 'cs')), { kind: 'start', word: 'Když', syllable: 'Když', before: '', after: 'Když' }, 'začátek');
  assert.equal(C.placeInfo('  Když', 0, false, 'cs').kind, 'syl', 'mezera před prvním slovem patří slovu');
  assert.equal(C.placeInfo('Když PRAha', 6, true, 'cs').word, 'praha', 'důraz: verzálky malými');
  assert.equal(C.placeInfo('a +Eva', 2, true, 'cs').syllable, 'E', 'pozice na značce + patří k písmenu za ní');
  const t = (x, at, seq = false) => C.placeText(C.placeInfo(x, at, false, 'cs'), seq);
  assert.deepEqual(t('most, kde', 5), { cap: 'Akord mezi „most,“ a „kde“', label: 'Akord mezi slovy most, a kde', where: 'mezi most, a kde' });
  assert.deepEqual(t('Když spí', -1), { cap: 'Akord na začátku řádku', label: 'Akord na začátku řádku, před slovem Když', where: 'na začátku řádku' });
  assert.deepEqual(t('Když spí', 8), { cap: 'Akord na konci řádku', label: 'Akord na konci řádku', where: 'na konci řádku' });
  assert.deepEqual(t('Když spí', 5, true), { cap: 'Akordy nad „spí“', label: 'Akordy nad slabikou spí, slovo spí', where: 'nad spí' });
});

test('zápis: pás slabik – začátek a konec na krajích, slabiky, mezera s akordem, místa pro ◀ ▶, věta o přesné poloze', () => {
  const b = C.band('domů přes most, kde', [[0, 'F'], [10, 'G/H']], false, 'cs');
  assert.deepEqual(b.words.map((w) => w.map((s) => s.text)), [['začátek'], ['do', 'mů'], ['přes'], ['most,'], ['kde'], ['konec']], 'interpunkce drží slabiku');
  assert.deepEqual(b.segs.map((s) => s.kind), ['start', 'syl', 'syl', 'syl', 'syl', 'syl', 'end']);
  assert.deepEqual(b.segs.map((s) => s.at), [-1, 0, 2, 5, 10, 16, 19]);
  assert.deepEqual(b.segs.map((s) => s.chords.map((c) => c.chord).join()), ['', 'F', '', '', 'G/H', '', '']);
  assert.deepEqual(b.places, [-1, 0, 2, 4, 5, 9, 10, 15, 16, 19], 'začátek, slabiky, mezery mezi slovy, konec');
  assert.equal(b.segs[0].word, 'domů', 'začátek zná první slovo');
  assert.equal(b.segs[2].word, 'domů');
  assert.equal(b.segs[2].syllable, 'mů');
  assert.equal(b.exact, false);
  // akord uprostřed slabiky, dvě místa v jedné slabice; sekvence na jednom místě přesná je
  assert.equal(C.band('domů', [[1, 'F']], false, 'cs').exact, true);
  const two = C.band('domů přes', [[5, 'C'], [6, 'D'], [40, 'E']], false, 'cs');
  assert.deepEqual(two.segs.map((s) => s.chords.map((c) => c.pos + c.chord).join()), ['', '', '', '5C,6D', '40E']);
  assert.equal(two.exact, true);
  const seq = C.band('domů přes', [[-1, 'G'], [-1, 'D'], [5, 'C'], [5, 'G'], [5, 'Am'], [9, 'E7']], false, 'cs');
  assert.deepEqual(seq.segs.map((s) => s.chords.map((c) => c.chord).join(' ')), ['G D', '', '', 'C G Am', 'E7']);
  assert.equal(seq.exact, false, 'sekvence ani začátek a konec větu o přesné poloze neukážou');
  // mezera s akordem = úzký segment mezi slovy
  const gap = C.band('most, kde', [[5, 'E']], false, 'cs');
  assert.deepEqual(gap.segs.map((s) => s.kind + ':' + s.text), ['start:začátek', 'syl:most,', 'space:␣', 'syl:kde', 'end:konec']);
  assert.equal(gap.segs[2].at, 5);
  assert.deepEqual([gap.segs[2].before, gap.segs[2].after], ['most,', 'kde']);
  // slovo bez slabik (číslo) je jeden segment; prázdný řádek nemá segmenty
  assert.deepEqual(C.band('2x hej', undefined, false, 'cs').words.map((w) => w.length), [1, 1, 1, 1]);
  assert.deepEqual(C.band('   ', [[0, 'C']], false, 'cs').segs, []);
  // důraz: začátek segmentu je pozice v zápisu (za značkou), akord se mapuje přes text ke čtení
  const st = C.band('a +Eva', [[2, 'G']], true, 'cs');
  assert.deepEqual(st.segs.map((s) => s.text), ['začátek', 'a', 'E', 'va', 'konec']);
  assert.deepEqual(st.segs.map((s) => s.at), [-1, 0, 3, 4, 6]);
  assert.deepEqual(st.segs.map((s) => s.chords.map((c) => c.chord).join()), ['', '', 'G', '', '']);
});

test('zápis: čipy akordů písně – nejčastější první, při shodě pořadí v písni, nejvýš 8', () => {
  const { song } = withChords('a b c\nd e f', [[[0, 'C'], [2, 'G'], [4, 'Am']], [[0, 'G'], [4, 'F']]]);
  assert.deepEqual(C.topChords(song), ['G', 'C', 'Am', 'F']);
  assert.deepEqual(C.topChords(song, 2), ['G', 'C']);
  const many = withChords('a b c d e f g h i j', [Array.from({ length: 10 }, (_, i) => [i * 2, 'X' + i])]);
  assert.equal(C.topChords(many.song).length, 8);
});

test('zápis: při transpozici nebo capu zablokovaný s hláškou (UX akordů 3.5 bod 7)', () => {
  assert.equal(C.writeBlocked({ t: 0, c: 0 }), null);
  assert.equal(C.writeBlocked({ t: 2, c: 0 }), 'Akordy jsou transponované (+2). Pro úpravy je vrať do původní tóniny.');
  assert.equal(C.writeBlocked({ t: -1, c: 3 }), 'Akordy jsou transponované (−1). Pro úpravy je vrať do původní tóniny.');
  assert.equal(C.writeBlocked({ t: 0, c: 3 }), 'Akordy jsou transponované (capo 3). Pro úpravy je vrať do původní tóniny.');
  // Schované akordy v písni: hláška řekne, proč zápis brání transpozice, kterou nic neukazuje.
  assert.equal(C.writeBlocked({ t: 0, c: 0 }, true), null);
  assert.equal(C.writeBlocked({ t: 2, c: 0 }, true), 'Akordy v této písni jsou schované a transponované (+2). Pro zápis je vrať do původní tóniny.');
  assert.equal(C.writeBlocked({ t: 0, c: 2 }, true), 'Akordy v této písni jsou schované a transponované (capo 2). Pro zápis je vrať do původní tóniny.');
});
