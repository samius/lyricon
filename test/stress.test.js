'use strict';
// Přízvuky krok A: parser značení důrazu a „Přepnout důraz“ (tech. poznámka přízvuků kap. 2, 4.1, 4.2;
// UX přízvuků kap. 5 a 12; zadání se značkou „+“).
const test = require('node:test');
const assert = require('node:assert/strict');
const { LC, NOW, run, empty } = require('./helpers.js');

const S = LC.stress;
const Y = LC.syllables;

/** Přízvučné úseky k podtržení jako texty (z plain). */
function stressed(x, st = true) {
  const p = S.parse(x, st);
  const ch = Array.from(p.plain);
  return p.syl.filter((s) => s.stress).map((s) => ch.slice(s.hl[0], s.hl[1]).join(''));
}
/** Přízvučné slabiky jako texty (z plain). */
function stressedSyl(x) {
  const p = S.parse(x);
  const ch = Array.from(p.plain);
  return p.syl.filter((s) => s.stress).map((s) => ch.slice(s.from, s.to).join(''));
}
/** Přepnutí důrazu na pozici (index v UTF-16 = v kódových bodech pro texty bez astrálních znaků). */
function tg(x, at, end) {
  const r = S.toggle(x, at, end);
  return r.ok ? r.x : 'ne: ' + r.reason;
}

test('hraniční případy z tech. poznámky 2.4 a zadání (důraz, text bez značek)', () => {
  /** [text, přízvučné slabiky, plain] */
  const table = [
    ['A', [], 'A'],
    ['A já', [], 'A já'],
    ['+A já', ['A'], 'A já'],
    ['Ano', [], 'Ano'],
    ['ANO', ['A', 'NO'], 'ANO'],
    ['+Ano', ['A'], 'Ano'],
    ['A+no', ['no'], 'Ano'],
    ['šla Eva domů', [], 'šla Eva domů'],
    ['šla +Eva', ['E'], 'šla Eva'],
    ['PRAha', ['PRA'], 'PRAha'],
    ['Praha', [], 'Praha'],
    ['*DJ* hraje', [], 'DJ hraje'],
    ['*OK*', [], 'OK'],
    ['Vltava', [], 'Vltava'],
    ['VLtava', ['VL'], 'VLtava'],
    ['vLtava', ['vL'], 'vLtava'],
    ['Rty', [], 'Rty'],
    ['RTY', ['RTY'], 'RTY'],
    ['krk', [], 'krk'],
    ['kRk', ['kRk'], 'kRk'],
    ['2+1', [], '2+1'],
    ['a + b', [], 'a + b'],
    ['slovo+', [], 'slovo+'],
    ['\\+Eva', [], '+Eva'],
    ['ne+umím', ['u'], 'neumím'],
    ['+eva', ['e'], 'eva'],
    ['iPhone', [], 'iPhone'],
    ['McDonald', [], 'McDonald'],
    ['LA LA LA', ['LA', 'LA', 'LA'], 'LA LA LA'],
    ['Úsměv', [], 'Úsměv'],
    ['Ó', [], 'Ó'],
    ['ULIce', ['U', 'LI'], 'ULIce'],
    ['miLUju', ['LU'], 'miLUju'],
    ['C++a', ['a'], 'C+a'],
    ['++Ano', ['A'], '+Ano'],
    ['+ Ano', [], '+ Ano'],
    ['\\*', [], '*'],
    ['\\\\', [], '\\'],
    ['\\x', [], '\\x'],
    ['*DJ', [], '*DJ'],
    ['* a *', [], '* a *'],
    ['*a**b*', [], 'ab'],
    ['*+A*', [], '+A'],
  ];
  for (const [x, want, plain] of table) {
    assert.deepEqual(stressedSyl(x), want, x);
    assert.equal(S.parse(x).plain, plain, x);
  }
});

test('UX kap. 12: zápis → podtržení, Čtení, počet slabik a Přepnout důraz', () => {
  /** [zápis, podtržené úseky, Čtení, slabiky, [kurzor, výsledek přepnutí]…] */
  const table = [
    ['A', [], 'A', 1, [0, '+A']],
    ['A já', [], 'A já', 2, [0, '+A já'], [2, 'A JÁ']],
    ['Ano', [], 'Ano', 2, [0, '+Ano'], [1, 'A+no']],
    ['ANO', ['A', 'NO'], 'Ano', 2, [0, 'aNO'], [1, 'ANo']],
    ['+Ano', ['A'], 'Ano', 2, [1, 'Ano']],
    ['a Eva šla', [], 'a Eva šla', 4, [2, 'a +Eva šla']],
    ['jdu +Eva', ['E'], 'jdu Eva', 3, [4, 'jdu Eva']],
    ['PRAha', ['PRA'], 'Praha', 2, [0, 'Praha']],
    ['jdu do PRAhy', ['PRA'], 'jdu do prahy', 4, [7, 'jdu do prahy']],
    ['Praha', [], 'Praha', 2, [0, '+Praha'], [3, 'PraHA']],
    ['*DJ*', [], 'DJ', 2, [1, 'ne: literal']],
    ['*OK*', [], 'OK', 2, [1, 'ne: literal']],
    ['OK', ['OK'], 'Ok', 1, [0, 'Ok']],
    ['řekl OK', ['OK'], 'řekl ok', 3, [5, 'řekl ok']],
    ['VLK', ['VLK'], 'Vlk', 1, [0, 'Vlk']],
    ['vlk', [], 'vlk', 1, [0, 'VLK']],
    ['Rty', [], 'Rty', 1, [0, '+Rty']],
    ['RTY', ['RTY'], 'Rty', 1, [0, 'Rty']],
    ['a RTY', ['RTY'], 'a rty', 2, [2, 'a rty']],
    ['smrt', [], 'smrt', 1, [0, 'SMRT']],
    ['Vltava', [], 'Vltava', 3, [0, '+Vltava'], [2, 'VlTAva']],
    ['2+1', [], '2+1', 3, [0, 'ne: no-syllable']],
    ['a + b', [], 'a + b', 2, [0, '+a + b']],
    ['slovo+', [], 'slovo+', 2],
    ['\\+Ano', [], '+Ano', 2, [2, '\\++Ano']],
    ['++Ano', ['A'], '+Ano', 2, [2, '\\+Ano']],
    ['+ Ano', [], '+ Ano', 2, [2, '+ +Ano']],
    ['\\*', [], '*', 0],
    ['*DJ', [], '*DJ', 2],
    ['MOucha', ['MO'], 'Moucha', 2, [0, 'Moucha']],
    ['a MOucha', ['MO'], 'a moucha', 3, [2, 'a moucha']],
    ['moucha', [], 'moucha', 2, [0, 'MOUcha']],
    ['nauka', [], 'nauka', 3, [2, 'naUka']],
    ['neuron', [], 'neuron', 2, [0, 'NEUron']],
    ['Úsměv', [], 'Úsměv', 2, [0, '+Úsměv']],
    ['ČAS', ['ČAS'], 'Čas', 1, [0, 'Čas']],
    ['a ČAS', ['ČAS'], 'a čas', 2, [2, 'a čas']],
  ];
  for (const [x, hl, read, syl, ...toggles] of table) {
    assert.deepEqual(stressed(x), hl, x + ' (podtržení)');
    assert.equal(S.readText(x), read, x + ' (Čtení)');
    assert.equal(Y.count(x, { st: true }).n, syl, x + ' (slabiky)');
    for (const [at, want] of toggles) assert.equal(tg(x, at), want, `${x} @${at}`);
  }
  // #34: vypnutý režim – všechno doslovně, žádný důraz
  const off = 'PRAha +Ano *DJ*';
  assert.deepEqual(stressed(off, false), []);
  assert.equal(S.parse(off, false).plain, off);
  assert.equal(S.readText(off, false), off);
});

test('kurzor a výběr (UX 5.1): konec slova, „+“, mezera, výběr přes víc slabik', () => {
  assert.equal(tg('praha', 5), 'praHA', 'kurzor za posledním písmenem → poslední slabika');
  assert.equal(tg('praha spí', 5), 'praHA spí');
  assert.equal(tg('a +Eva', 2), 'a Eva', 'kurzor na „+“ → slabika za ním');
  assert.equal(tg('a  b', 2), 'ne: no-word');
  assert.equal(tg('a, b', 2), 'ne: no-word', 'interpunkce mimo slovo');
  assert.equal(tg('v lese', 0), 'ne: no-syllable', 'slovo bez slabiky');
  assert.equal(tg('a 25 b', 2), 'ne: no-syllable', 'číslice');
  assert.equal(tg('', 0), 'ne: no-word');
  assert.equal(tg('miluju tě moc', 0, 13), 'MILUJU TĚ MOC', 'výběr: zapne všem');
  assert.equal(tg('MILUJU TĚ MOC', 0, 13), 'Miluju tě moc', 'výběr s důrazem všude: zruší všem');
  assert.equal(tg('miLUju tě', 0, 9), 'MILUJU TĚ', 'některá bez důrazu → zapne zbylým');
  assert.equal(tg('Ano a Eva', 0, 9), '+ANO +a +EVA');
  // nový kurzor se posune o vložené „+“
  const r = S.toggle('a eva', 2, 2);
  assert.ok(r.ok);
  assert.equal(r.x, 'a +eva');
  assert.equal(r.at, 3);
  assert.equal(tg('a eva', 3), 'a eVA', 'kurzor před „v“ = slabika va');
});

test('akordy: posun vlastních akordů o vložené / smazané „+“, pozice zůstanou rostoucí', () => {
  const r = S.toggle('a eva šla', 2);
  assert.ok(r.ok);
  assert.equal(r.x, 'a +eva šla');
  assert.deepEqual(S.shiftChords([[0, 'C'], [2, 'G'], [6, 'Am']], r.edits), [[0, 'C'], [3, 'G'], [7, 'Am']]);
  const back = S.toggle(r.x, 3);
  assert.ok(back.ok);
  assert.equal(back.x, 'a eva šla');
  assert.deepEqual(S.shiftChords([[0, 'C'], [2, 'D'], [3, 'G'], [7, 'Am']], back.edits), [[0, 'C'], [1, 'D'], [2, 'G'], [6, 'Am']], 'akord ze smazaného „+“ se posune před akord písmene za ním');
  const caps = S.toggle('praha', 0);
  assert.ok(caps.ok);
  assert.deepEqual(caps.edits.map((e) => e.del), [1, 1, 1], 'verzálky = záměna znaků na místě');
  assert.deepEqual(S.shiftChords([[0, 'C'], [2, 'G']], caps.edits), [[0, 'C'], [2, 'G']], 'záměna znaků akordy neposune');
  assert.equal(S.shiftChords(undefined, r.edits), undefined);
  // Začátek řádku (−1) se nemění, sekvence na jednom místě jede celá.
  assert.deepEqual(S.shiftChords([[-1, 'G'], [-1, 'D'], [2, 'C'], [2, 'G'], [6, 'Am']], r.edits), [[-1, 'G'], [-1, 'D'], [3, 'C'], [3, 'G'], [7, 'Am']]);
  assert.deepEqual(S.shiftChords([[0, 'C'], [2, 'D'], [2, 'E'], [3, 'G']], back.edits), [[0, 'C'], [1, 'D'], [1, 'E'], [2, 'G']], 'sekvence ze smazaného „+“ se neroztrhne');
});

test('op toggleStress: jen v režimu st, posune vlastní k varianty, k řádku ne, vrátí kurzor', () => {
  let song = empty();
  const lid = song.p[0].r[0];
  const vid = song.r[lid].m;
  song = run(song, { type: 'setText', variant: vid, x: 'a eva šla' }).song;
  assert.throws(() => run(song, { type: 'toggleStress', variant: vid, at: 2 }), (e) => e.code === 'op');
  song = { ...song, st: 1, a: { ...song.a, [vid]: { ...song.a[vid], k: [[2, 'G'], [6, 'Am']] } }, r: { ...song.r, [lid]: { ...song.r[lid], k: [[2, 'C']] } } };
  const res = run(song, { type: 'toggleStress', variant: vid, at: 2 });
  assert.equal(res.song.a[vid].x, 'a +eva šla');
  assert.deepEqual(res.song.a[vid].k, [[3, 'G'], [7, 'Am']]);
  assert.deepEqual(res.song.r[lid].k, [[2, 'C']]);
  assert.deepEqual(res.cursor, [3, 3]);
  assert.equal(res.song.u, NOW);
  const other = run(res.song, { type: 'addVariant', line: lid, x: 'a , b' });
  assert.throws(() => run(other.song, { type: 'toggleStress', variant: other.created[0], at: 2 }), (e) => e.code === 'stress' && e.message === 'no-word');
  assert.throws(() => run(song, { type: 'toggleStress', variant: 'nic', at: 0 }), (e) => e.code === 'op');
  assert.throws(() => run(song, { type: 'toggleStress', variant: vid }), (e) => e.code === 'op');
  assert.ok(LC.ops.TYPES.includes('toggleStress'));
});

test('Čtení, kostra a mapa pozic', () => {
  assert.equal(S.readText('PRAha spí, jdu do PRAhy'), 'Praha spí, jdu do prahy');
  assert.equal(S.readText('*DJ* HRAje'), 'DJ hraje', 'první slovo řádku je doslovné, výjimka se na další slovo nepřenáší');
  assert.equal(S.readText('„PRAha“'), '„Praha“');
  assert.equal(S.skeleton('PRAha, +Ano *DJ*!'), 'praha ano dj');
  assert.equal(S.skeleton('praha ano dj'), S.skeleton('PRAha, +Ano *DJ*!'));
  const p = S.parse('a +Eva \\+ *DJ*');
  assert.equal(p.plain, 'a Eva + DJ');
  assert.deepEqual(p.map, [0, 1, 3, 4, 5, 6, 8, 9, 11, 12, 14]);
  assert.deepEqual(p.marks, [2]);
  assert.deepEqual(p.lit, [false, false, false, false, false, false, false, false, true, true]);
  assert.equal(S.parse('x', true), S.parse('x', true), 'cache');
  // rozložená diakritika (NFD z macOS) se sjednotí
  assert.deepEqual(stressedSyl('PRÁha'.normalize('NFD')), ['PRÁ']);
});

test('podtržení verzálek jen v hranicích slabiky', () => {
  assert.deepEqual(stressed('ANo'), ['A']);
  assert.deepEqual(stressed('PRAHA'), ['PRA', 'HA']);
  assert.deepEqual(stressed('MOucha'), ['MO']);
  assert.deepEqual(stressed('a VLtava'), ['VL']);
});

test('rozložená diakritika (NFD): přepnutí i akordy podle původních pozic, zápis v NFC', () => {
  const nfc = 'žena přišla domů';
  const nfd = nfc.normalize('NFD');
  assert.notEqual(nfd, nfc);
  const cp = (s, sub) => Array.from(s.slice(0, s.indexOf(sub))).length;
  const n = S.toNfc(nfd);
  assert.equal(n.x, nfc);
  assert.equal(n.pos(cp(nfd, 'd')), cp(nfc, 'd'));
  assert.equal(n.pos(Array.from(nfd).length), Array.from(nfc).length);
  assert.ok(n.moved(1), 'háček u ž splynul se z');
  assert.ok(!n.moved(2));
  const r = S.toggle(nfd, cp(nfd, 'd'));
  assert.ok(r.ok);
  assert.equal(r.x, 'žena přišla DOmů');
  assert.equal(r.at, cp(nfc, 'd'));
  // op: akordy C na „d“ a G na „ř“ zůstanou na svých písmenech, akord na háčku u „ž“ se nezahodí
  let song = empty();
  const lid = song.p[0].r[0];
  const vid = song.r[lid].m;
  assert.equal(run(song, { type: 'setText', variant: vid, x: nfd }).song.a[vid].x, nfc, 'setText ukládá NFC');
  // Uložený text v NFD (ze starší verze aplikace) se převede až při přepnutí.
  const k = [[0, 'Am'], [1, 'E'], [cp(nfd, 'r'), 'G'], [cp(nfd, 'd'), 'C']];
  song = { ...song, st: 1, a: { ...song.a, [vid]: { ...song.a[vid], x: nfd, k } } };
  const res = run(song, { type: 'toggleStress', variant: vid, at: cp(nfd, 'd') });
  const x = res.song.a[vid].x;
  assert.equal(x, 'žena přišla DOmů');
  const out = res.song.a[vid].k;
  assert.deepEqual(out, [[0, 'Am'], [1, 'E'], [cp(nfc, 'ř'), 'G'], [cp(nfc, 'd'), 'C']]);
  const chars = Array.from(x);
  assert.equal(chars[out[2][0]], 'ř');
  assert.equal(chars[out[3][0]], 'D');
  assert.deepEqual(res.cursor, [cp(nfc, 'd'), cp(nfc, 'd')]);
  // výběr v NFD
  assert.equal(tg(nfd, 0, Array.from(nfd).length), 'ŽENA PŘIŠLA DOMŮ');
});

test('akordy: akord ze smazaného „+“ se zachová, bez místa se přidá do sledu další slabiky', () => {
  let song = empty();
  const lid = song.p[0].r[0];
  const vid = song.r[lid].m;
  const withK = (s, x, k) => ({ ...s, st: 1, a: { ...s.a, [vid]: { ...s.a[vid], x, k } } });
  const a = run(withK(song, 'a +Eva šla', [[2, 'C'], [3, 'G']]), { type: 'toggleStress', variant: vid, at: 3 });
  assert.equal(a.song.a[vid].x, 'a Eva šla');
  assert.deepEqual(a.song.a[vid].k, [[1, 'C'], [2, 'G']], 'C z „+“ před G, nic se neztratí');
  const b = run(withK(song, 'a +Eva šla', [[2, 'C']]), { type: 'toggleStress', variant: vid, at: 3 });
  assert.deepEqual(b.song.a[vid].k, [[2, 'C']], 'samotný akord na „+“ zůstane na písmenu');
  const c = run(withK(song, '+Eva šla', [[0, 'C'], [1, 'G']]), { type: 'toggleStress', variant: vid, at: 1 });
  assert.equal(c.song.a[vid].x, 'Eva šla');
  assert.deepEqual(c.song.a[vid].k, [[0, 'C'], [0, 'G']], 'C před G na E, ne na začátek řádku');
  assert.deepEqual(S.shiftChords([[0, 'C'], [1, 'G']], [{ at: 0, del: 1 }]), [[0, 'C'], [0, 'G']]);
  assert.deepEqual(S.shiftChords([[-1, 'D'], [0, 'C'], [1, 'G']], [{ at: 0, del: 1 }]), [[-1, 'D'], [0, 'C'], [0, 'G']]);
});

test('akordy: začátek řádku (−1) přežije přepnutí důrazu i u textu v NFD', () => {
  const song = empty();
  const lid = song.p[0].r[0];
  const vid = song.r[lid].m;
  const s = { ...song, st: 1, a: { ...song.a, [vid]: { ...song.a[vid], x: 'noční město'.normalize('NFD'), k: [[-1, 'A'], [0, 'B']] } } };
  const r = run(s, { type: 'toggleStress', variant: vid, at: 0 });
  assert.notEqual(r.song.a[vid].x, s.a[vid].x, 'důraz se přepnul');
  assert.deepEqual(r.song.a[vid].k, [[-1, 'A'], [0, 'B']]);
});

test('výkon: dlouhý řádek a dlouhé slovo v rozumném čase, cache omezená součtem délek', () => {
  const words = ['praha', 'moucha', 'neumím', 'jablko', 'vltava', 'miluju', 'auto', 'neuron'];
  let x = '';
  for (let i = 0; x.length < 2000; i++) x += words[i % words.length] + ' ';
  x = x.slice(0, 2000);
  const time = (f) => {
    const t0 = Date.now();
    const r = f();
    return { r, ms: Date.now() - t0 };
  };
  // Limity jsou velkorysé (na atlasu ~0,03–0,2 s), hlídají jen kvadratický návrat.
  const sel = time(() => S.toggle(x, 0, 2000));
  assert.ok(sel.r.ok && sel.ms < 5000, 'výběr celého řádku ' + sel.ms + ' ms');
  const off = time(() => S.toggle(sel.r.x, 0, Array.from(sel.r.x).length));
  assert.ok(off.r.ok && off.ms < 5000, 'zrušení výběru ' + off.ms + ' ms');
  assert.equal(S.parse(off.r.x).syl.filter((s) => s.stress).length, 0);
  const cur = time(() => S.toggle(x, 1000));
  assert.ok(cur.r.ok && cur.ms < 2000, 'kurzor ' + cur.ms + ' ms');
  for (const w of ['pa'.repeat(S.SELECT_WORD_MAX), 'au'.repeat(S.SELECT_WORD_MAX)]) {
    const r = time(() => S.toggle(w, 0, w.length));
    assert.ok(r.r.ok && r.ms < 5000, `slovo o ${S.SELECT_WORD_MAX} slabikách ${r.ms} ms`);
  }
  const big = 'ou'.repeat(1000);
  const tooLong = time(() => S.toggle(big, 0, 2000));
  assert.deepEqual(tooLong.r, { ok: false, reason: 'too-long' });
  assert.ok(tooLong.ms < 2000, 'odmítnutí ' + tooLong.ms + ' ms');
  const one = time(() => S.toggle(big, 1000));
  assert.ok(one.r.ok && one.ms < 2000, 'kurzor ve slově o 1000 slabikách ' + one.ms + ' ms');
  assert.ok(time(() => Y.count('ou'.repeat(1000))).ms < 2000);
  // cache rozborů: součet délek klíčů pod limitem
  S.clearCache();
  for (let i = 0; i * 2000 < S.CACHE_CHARS + 10000; i++) S.parse(x.slice(0, 1990) + i);
  assert.ok(S.cacheStats().chars <= S.CACHE_CHARS);
  assert.ok(S.cacheStats().size <= S.CACHE_CHARS / 1990 + 1);
  assert.equal(S.parse('PRAha').syl[0].stress, true, 'po vyprázdnění cache rozbor dál funguje');
});

// ---------- vlastnosti na náhodných řádcích (STRESS_SEEDS, výchozí 1-300) ----------

function rng(seed) {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
}

const WORDS = ['praha', 'ano', 'eva', 'vlk', 'krk', 'vltava', 'moucha', 'nauka', 'neumím', 'smrt', 'rty', 'a', 'já', 'v', 'sedmnáct', 'písnička', 'miluju', 'úsměv', 'ó', 'auto', 'jablko', 'ulice', 'dj', 'ok', 'hey', 'čtvrt'];
const JUNK = ['+', '\\', '*', ' ', ' ', ' ', ',', '2', '+1', '…', '-', "'", '\\+', '\\*', '!'];

/** Náhodný řádek s velkými písmeny, značkami, číslicemi a interpunkcí. */
function line(rand) {
  const pick = (a) => a[Math.floor(rand() * a.length)];
  let out = '';
  const n = 1 + Math.floor(rand() * 6);
  for (let i = 0; i < n; i++) {
    let w = Array.from(pick(WORDS))
      .map((ch) => (rand() < 0.3 ? ch.toLocaleUpperCase('cs') : ch))
      .join('');
    if (rand() < 0.2) w = '+' + w;
    if (rand() < 0.1) w = '*' + w.toUpperCase() + '*';
    out += w;
    out += rand() < 0.7 ? ' ' : pick(JUNK);
  }
  return out;
}

test('vlastnosti: rozbor nespadne, mapa roste, bez režimu nic, přepnutí je involuce a mění jen cíl', () => {
  const [from, to] = (process.env.STRESS_SEEDS || '1-300').split('-').map(Number);
  let toggled = 0;
  for (let seed = from; seed <= to; seed++) {
    const rand = rng(seed * 7919);
    const x = line(rand);
    const ctx = `seed ${seed}: ${JSON.stringify(x)}`;
    const p = S.parse(x);
    const xLen = Array.from(x).length;
    // 1. mapa: rostoucí, míří do x, poslední = délka x
    assert.equal(p.map.length, Array.from(p.plain).length + 1, ctx);
    for (let i = 1; i < p.map.length; i++) assert.ok(p.map[i] > p.map[i - 1], ctx);
    assert.equal(p.map[p.map.length - 1], xLen, ctx);
    assert.equal(Array.from(p.read).length, Array.from(p.plain).length, ctx);
    // 2. bez režimu se nic nečte
    const off = S.parse(x, false);
    assert.equal(off.plain, x, ctx);
    assert.ok(off.syl.every((s) => !s.stress), ctx);
    // 7. počet je ≥ 0 a omezený
    const c = Y.count(x, { st: true });
    const chars = (x.match(/[\p{L}\p{N}]/gu) || []).length;
    assert.ok(c.n >= 0 && c.n <= chars * 4, ctx);
    // 3.–6. přepnutí každé slabiky
    const before = S.stressSet(p);
    for (const s of p.syl) {
      const at = p.map[s.from];
      const r = S.toggle(x, at);
      assert.ok(r.ok, `${ctx} @${at}: ${r.ok ? '' : r.reason}`);
      if (!r.ok) continue;
      toggled++;
      const q = S.parse(r.x);
      const after = S.stressSet(q);
      const want = new Set(before);
      if (before.has(s.from)) want.delete(s.from);
      else want.add(s.from);
      assert.deepEqual([...after].sort((a, b) => a - b), [...want].sort((a, b) => a - b), `${ctx} @${at} → ${r.x}`);
      assert.equal(S.skeleton(r.x), S.skeleton(x), `${ctx} kostra`);
      assert.equal(Y.count(r.x, { st: true }).n, c.n, `${ctx} počet → ${r.x}`);
      assert.equal(q.plain.toLocaleLowerCase('cs'), p.plain.toLocaleLowerCase('cs'), ctx);
      // involuce
      const back = S.toggle(r.x, r.at);
      assert.ok(back.ok, `${ctx} zpět z ${r.x}`);
      if (!back.ok) continue;
      assert.deepEqual([...S.stressSet(S.parse(back.x))].sort(), [...before].sort(), `${ctx} zpět ${r.x} → ${back.x}`);
      // Text se vrátí přesně, když slabika byla celá malými (jinak „heY“ → „HEY“ → „hey“) a nejde o první
      // slovo řádku (výjimka velkého písmena) ani o zdvojené „\\“ před vloženým „+“.
      const letters = Array.from(p.plain).slice(s.from, s.to);
      const allLower = letters.every((ch) => !Y.isUpper(ch));
      if (s.word !== 0 && allLower && !before.has(s.from) && !x.includes('\\')) assert.equal(back.x, x.normalize('NFC'), `${ctx} zpět ${r.x} (text)`);
    }
  }
  assert.ok(toggled > 500, 'přepnuto ' + toggled);
});

test('segments: editovaný řádek 1:1 s tučnými úseky, mimo editaci text ke čtení s podtrženými (UX 7, 12)', () => {
  const seg = (/** @type {string} */ x, /** @type {'edit' | 'read'} */ how, show = true) =>
    S.segments(x, how, 'cs', show).map((p) => (p.on ? '[' + p.t + ']' : p.t)).join('');
  assert.equal(seg('+Ano, VRÁtí se, *DJ* zas hraje', 'edit'), '+[A]no, [VRÁ]tí se, *DJ* zas hraje');
  assert.equal(seg('+Ano, VRÁtí se, *DJ* zas hraje', 'read'), '[A]no, [vrá]tí se, DJ zas hraje');
  assert.equal(seg('PRAha spí, +Eva, *DJ*', 'read'), '[Pra]ha spí, [E]va, DJ');
  assert.equal(seg('Ano, Eva, Rty', 'edit'), 'Ano, Eva, Rty');
  assert.equal(seg('A+no', 'edit'), 'A+[no]');
  assert.equal(seg('MOucha', 'edit'), '[MOu]cha');
  assert.equal(seg('MOucha', 'read'), '[Mou]cha');
  assert.equal(seg('jdu do PRAhy', 'read'), 'jdu do [pra]hy');
  assert.equal(seg('++Ano', 'read'), '+[A]no');
  assert.equal(seg('sám jak VLK', 'read'), 'sám jak [vlk]');
  // Zobrazit důraz vypnuté: stejný text bez vyznačení.
  assert.equal(seg('+Ano, TIcho', 'edit', false), '+Ano, TIcho');
  assert.equal(seg('+Ano, TIcho', 'read', false), 'Ano, ticho');
  // Rozložená diakritika: editovaný řádek v NFC (jako uložený text).
  assert.equal(seg('VRÁtí'.normalize('NFD'), 'edit'), '[VRÁ]tí');
  assert.deepEqual(S.segments('', 'edit'), []);
});
