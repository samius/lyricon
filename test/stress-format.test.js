'use strict';
// Přízvuky krok B: volitelná pole `st`, `lg` (píseň) a `sy` (varianta) v lc1 (docs/url-format.md kap. 2b),
// op, Zpět, TXT bez značek, NFC při vstupu a kompatibilita se starší verzí aplikace.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { LC, NOW, run, fromText } = require('./helpers.js');

const V = LC.validate;
const C = LC.canon;
const S = LC.stress;

/** Píseň „Nad městem“ s režimem důrazu, angličtinou a ruční opravou počtu slabik u první varianty. */
function stressed() {
  const { song, lines } = fromText('PRAha je +Eva\nsvítá a *DJ* hraje\n\nNA kopci', 'Nad městem');
  const v0 = song.r[lines[0]].m;
  let s = run(song, { type: 'setStressMode', on: true }).song;
  s = run(s, { type: 'setLanguage', lg: 'sk' }).song;
  s = run(s, { type: 'setSyllables', variant: v0, n: 6 }).song;
  return { song: s, lines, v0 };
}

test('nová pole projdou validací, kodekem (z, j, .lyricon) a zálohou beze změny', async () => {
  const { song, v0 } = stressed();
  assert.equal(song.st, 1);
  assert.equal(song.lg, 'sk');
  assert.deepEqual(song.a[v0].sy, [6, S.syPrint('PRAha je +Eva')]);
  const json = C.stringify(song);
  const r = V.validateSong(JSON.parse(json));
  assert.deepEqual(r.warnings, []);
  assert.equal(C.stringify(r.song), json);
  // Pořadí: g, lg, st na konci písně; sy za k u varianty (abecedně = jako neznámá pole starší aplikace).
  assert.match(json, /"lg":"sk","st":1\}$/);
  assert.match(json, new RegExp('"x":"PRAha je \\+Eva","sy":\\[6,"' + song.a[v0].sy[1] + '"\\]\\}'));
  for (const frag of [await LC.codec.encode(song), LC.codec.encodeSync(song)]) {
    assert.equal(C.stringify((await LC.codec.decode(frag)).song), json);
  }
  assert.equal(C.stringify(LC.codec.decodeFile(LC.codec.encodeFile(song)).song), json);
  const lib = LC.backup.readLibrary(JSON.parse(LC.backup.encodeLibrary([{ ...song, extraField: { a: 1 } }], NOW)));
  assert.equal(lib.broken, 0);
  assert.equal(C.stringify(lib.songs[0]), C.stringify({ ...song, extraField: { a: 1 } }));
});

test('výchozí hodnoty se nezapisují; neplatné se zahodí s varováním stress-dropped a píseň se otevře', () => {
  const { song, v0 } = stressed();
  const obj = JSON.parse(C.stringify(song));
  const plain = (o) => V.validateSong(o);
  // st 0 a lg cs = výchozí, bez varování a bez pole
  let r = plain({ ...obj, st: 0, lg: 'cs' });
  assert.deepEqual(r.warnings, []);
  assert.equal(r.song.st, undefined);
  assert.equal(r.song.lg, undefined);
  assert.equal(C.stringify({ ...song, lg: 'cs' }).includes('"lg"'), false, 'kanon cs nezapíše');
  const bad = [
    ['st', 2], ['st', true], ['st', '1'], ['lg', 'CZ'], ['lg', 'čeština'], ['lg', 'c'], ['lg', 'abcd'], ['lg', 5],
  ];
  for (const [k, v] of bad) {
    r = plain({ ...obj, [k]: v });
    assert.deepEqual(r.warnings, [{ code: 'stress-dropped', count: 1 }], k + '=' + JSON.stringify(v));
    assert.equal(r.song[k], undefined);
    assert.equal(r.song.a[v0].x, song.a[v0].x);
  }
  for (const sy of [[201, 'abc'], [-1, 'abc'], [1.5, 'abc'], [3, ''], [3, 'ABC'], [3, 'x'.repeat(13)], [3], [3, 'a', 1], '3', { n: 3 }]) {
    const o = JSON.parse(JSON.stringify(obj));
    o.a[v0].sy = sy;
    r = plain(o);
    assert.deepEqual(r.warnings, [{ code: 'stress-dropped', count: 1 }], JSON.stringify(sy));
    assert.equal(r.song.a[v0].sy, undefined);
  }
  // Otisk, který nesedí s textem, je platný tvar: zůstane, jen se nepoužije.
  const o = JSON.parse(JSON.stringify(obj));
  o.a[v0].sy = [9, 'zzz'];
  r = plain(o);
  assert.deepEqual(r.warnings, []);
  assert.deepEqual(r.song.a[v0].sy, [9, 'zzz']);
  assert.equal(S.manualCount(r.song.a[v0]), null);
  assert.equal(S.manualCount(song.a[v0]), 6);
});

test('kanonický JSON písně bez nových polí je stejný jako dřív; s novými poli jako u starší aplikace (neznámá pole)', () => {
  const { song } = fromText('Ulice prázdné jsou\nJeště je tma', 'Bez přízvuků');
  const json = C.stringify(song);
  assert.ok(!/"(st|lg|sy)"/.test(json));
  // Starší aplikace řadí `lg`, `st`, `sy` jako neznámá pole: za známými klíči, abecedně.
  const order = (obj, known) => [...known.filter((k) => k in obj), ...Object.keys(obj).filter((k) => !known.includes(k)).sort()];
  const canon = C.canonical({ ...run(stressed().song, { type: 'setSyllableMode', on: true }).song, g: ['folk'] });
  assert.ok('sy' in canon);
  assert.deepEqual(Object.keys(canon), order(canon, C.SONG_KEYS.filter((k) => k !== 'lg' && k !== 'st' && k !== 'sy')));
  // Aplikace z kroku B zná `lg` a `st`, `sy` písně ne.
  assert.deepEqual(Object.keys(canon), order(canon, C.SONG_KEYS.filter((k) => k !== 'sy')));
  for (const v of Object.values(canon.a)) assert.deepEqual(Object.keys(v), order(v, C.VARIANT_KEYS.filter((k) => k !== 'sy')));
});

test('počet slabik u řádků (sy písně): validace, kanon na konci, výchozí se nezapisuje, op a Zpět', () => {
  const { song } = fromText('Praha\nvoda', 'X');
  const on = run(song, { type: 'setSyllableMode', on: true }).song;
  assert.equal(on.sy, 1);
  assert.equal(run(on, { type: 'setSyllableMode', on: false }).song.sy, undefined);
  assert.ok(LC.ops.TYPES.includes('setSyllableMode'));
  const st = run(on, { type: 'setStressMode', on: true }).song;
  const json = C.stringify(st);
  assert.match(json, /"st":1,"sy":1\}$/);
  assert.match(C.stringify(on), /"sy":1\}$/);
  let r = V.validateSong(JSON.parse(json));
  assert.deepEqual(r.warnings, []);
  assert.equal(C.stringify(r.song), json);
  // sy 0 = výchozí, bez varování a bez pole
  r = V.validateSong({ ...JSON.parse(json), sy: 0 });
  assert.deepEqual(r.warnings, []);
  assert.equal(r.song.sy, undefined);
  for (const bad of [2, true, '1', [1], { on: 1 }, null]) {
    r = V.validateSong({ ...JSON.parse(json), sy: bad });
    assert.deepEqual(r.warnings, [{ code: 'stress-dropped', count: 1 }], JSON.stringify(bad));
    assert.equal(r.song.sy, undefined);
    assert.equal(r.song.st, 1);
  }
  // Zpět vrátí vypnuto (jeden krok).
  const h = LC.history.createHistory(song, { now: () => NOW });
  h.commit(run(h.present, { type: 'setSyllableMode', on: true }).song);
  assert.equal(h.present.sy, 1);
  assert.equal(h.undo().sy, undefined);
  assert.equal(C.stringify(h.present), C.stringify(song));
});

test('op: setStressMode, setLanguage, setSyllables (s otiskem), neplatné vstupy, Zpět', () => {
  const { song, lines } = fromText('Praha\nvoda', 'X');
  const v0 = song.r[lines[0]].m;
  let s = run(song, { type: 'setStressMode', on: true }).song;
  assert.equal(s.st, 1);
  assert.equal(run(s, { type: 'setStressMode', on: false }).song.st, undefined);
  s = run(s, { type: 'setLanguage', lg: 'en' }).song;
  assert.equal(s.lg, 'en');
  assert.equal(run(s, { type: 'setLanguage', lg: 'cs' }).song.lg, undefined, 'cs = výchozí, pole zmizí');
  for (const lg of ['EN', 'english', '', null, 3]) assert.throws(() => run(s, { type: 'setLanguage', lg }), (e) => e.code === 'op', String(lg));
  s = run(s, { type: 'setSyllables', variant: v0, n: 3 }).song;
  assert.deepEqual(s.a[v0].sy, [3, S.syPrint('Praha')]);
  assert.equal(S.manualCount(s.a[v0], true), 3);
  assert.equal(run(s, { type: 'setSyllables', variant: v0, n: null }).song.a[v0].sy, undefined);
  for (const n of [-1, 201, 2.5, '3']) assert.throws(() => run(s, { type: 'setSyllables', variant: v0, n }), (e) => e.code === 'op', String(n));
  assert.throws(() => run(s, { type: 'setSyllables', variant: 'nic', n: 1 }), (e) => e.code === 'op');
  for (const t of ['setStressMode', 'setLanguage', 'setSyllables']) assert.ok(LC.ops.TYPES.includes(t));
  // Zpět vrátí stav před každou změnou.
  const h = LC.history.createHistory(song, { now: () => NOW });
  for (const op of [{ type: 'setStressMode', on: true }, { type: 'setLanguage', lg: 'en' }, { type: 'setSyllables', variant: v0, n: 4 }]) h.commit(run(h.present, op).song);
  assert.deepEqual([h.present.st, h.present.lg, h.present.a[v0].sy && h.present.a[v0].sy[0]], [1, 'en', 4]);
  assert.equal(h.undo().a[v0].sy, undefined);
  assert.equal(h.undo().lg, undefined);
  assert.equal(h.undo().st, undefined);
  assert.equal(C.stringify(h.present), C.stringify(song));
});

test('ruční počet slabik: změna velikosti písmen a přepnutí důrazu ho nechá, jiné slovo ho zruší (i rozdělení a spojení řádku)', () => {
  const { song, lines } = fromText('Praha je město\nza řekou', 'X');
  const v0 = song.r[lines[0]].m;
  let s = run(run(song, { type: 'setStressMode', on: true }).song, { type: 'setSyllables', variant: v0, n: 5 }).song;
  const sy = s.a[v0].sy;
  assert.deepEqual(run(s, { type: 'setText', variant: v0, x: 'PRAha je MĚsto' }).song.a[v0].sy, sy, 'verzálky');
  assert.deepEqual(run(s, { type: 'setText', variant: v0, x: 'Praha,  je město!' }).song.a[v0].sy, sy, 'interpunkce a mezery');
  const toggled = run(s, { type: 'toggleStress', variant: v0, at: 0 }).song;
  assert.notEqual(toggled.a[v0].x, s.a[v0].x);
  assert.deepEqual(toggled.a[v0].sy, sy, 'přepnutí důrazu');
  assert.equal(run(s, { type: 'setText', variant: v0, x: 'Praha je krásná' }).song.a[v0].sy, undefined, 'jiné slovo');
  assert.equal(run(s, { type: 'splitLine', line: lines[0], at: 6 }).song.a[v0].sy, undefined, 'rozdělení');
  const joined = run(s, { type: 'joinLine', line: lines[1] }).song;
  assert.equal(joined.a[v0].x, 'Praha je městoza řekou');
  assert.equal(joined.a[v0].sy, undefined, 'spojení');
  const added = run(s, { type: 'addVariant', line: lines[0] });
  assert.equal(added.song.a[added.created[0]].sy, undefined, 'nová varianta opravu nezdědí');
  // Starší aplikace změní text a sy nechá: nová ho ignoruje a při další úpravě zahodí.
  const old = { ...s, a: { ...s.a, [v0]: { ...s.a[v0], x: 'úplně jiný text' } } };
  assert.equal(S.manualCount(old.a[v0], true), null);
  assert.equal(run(old, { type: 'setText', variant: v0, x: 'úplně jiný text!' }).song.a[v0].sy, undefined);
});

test('NFC při vstupu: setText, vložení textu, nová varianta, název', () => {
  const nfd = 'žluťoučký kůň'.normalize('NFD');
  assert.notEqual(nfd, nfd.normalize('NFC'));
  const { song, lines } = fromText('a', 'X');
  const v0 = song.r[lines[0]].m;
  assert.equal(run(song, { type: 'setText', variant: v0, x: nfd }).song.a[v0].x, 'žluťoučký kůň');
  const pasted = run(song, { type: 'insertParts', index: 0, parts: LC.paste.parseText(nfd + '\n' + nfd) }).song;
  for (const v of Object.values(pasted.a)) assert.equal(v.x, v.x.normalize('NFC'));
  const add = run(song, { type: 'addVariant', line: lines[0], x: nfd });
  assert.equal(add.song.a[add.created[0]].x, 'žluťoučký kůň');
  assert.equal(run(song, { type: 'setTitle', t: nfd }).song.t, 'žluťoučký kůň');
  assert.equal(LC.util.cleanLine(nfd), 'žluťoučký kůň');
});

test('cleanPos: kurzor z rozloženého (NFD) pole do uloženého NFC textu – Enter a Backspace v editoru', () => {
  const U = LC.util;
  const nfd = 'Příliš žluťoučký'.normalize('NFD');
  const at = nfd.indexOf(' ');
  assert.ok(at > 6);
  assert.equal(U.cleanPos(nfd, at), 6);
  assert.equal(U.cleanPos(nfd, 0), 0);
  assert.equal(U.cleanPos(nfd, nfd.length), 16);
  assert.equal(U.cleanPos('a\u0001b', 3), 2);
  // Enter: uložený text je po setText NFC, rozdělení na přepočtené pozici.
  const { song, lines } = fromText('a', 'X');
  const v0 = song.r[lines[0]].m;
  const s1 = run(song, { type: 'setText', variant: v0, x: nfd }).song;
  const split = run(s1, { type: 'splitLine', line: lines[0], at: U.cleanPos(nfd, at) });
  assert.equal(split.song.a[v0].x, 'Příliš');
  assert.equal(split.song.a[split.song.r[split.created[0]].m].x, ' žluťoučký');
  // Výběr + Enter: „žluťoučký“ vybraný, smaže se a řádek se rozdělí za „Příliš “.
  const cut = nfd.slice(0, at + 1) + nfd.slice(nfd.length);
  const s2 = run(s1, { type: 'setText', variant: v0, x: cut }).song;
  assert.equal(s2.a[v0].x, 'Příliš ');
  assert.equal(U.cleanPos(nfd, at + 1), 7);
  // Backspace: předchozí řádek uložený rozloženě (starší data), spojený text je NFC → konec předchozího
  // řádku je na cleanPos(předchozí, Infinity), ne na jeho délce.
  const two = fromText('a\nb', 'Y');
  const p0 = two.song.r[two.lines[0]].m;
  const prevNfd = 'Kůň'.normalize('NFD');
  const s3 = { ...two.song, a: { ...two.song.a, [p0]: { ...two.song.a[p0], x: prevNfd } } };
  const joined = run(s3, { type: 'joinLine', line: two.lines[1] }).song.a[p0].x;
  assert.equal(joined, 'Kůňb');
  assert.notEqual(prevNfd.length, 3);
  assert.equal(U.cleanPos(prevNfd, Infinity), 3);
  assert.equal(joined.slice(U.cleanPos(prevNfd, Infinity)), 'b');
  assert.equal(U.joinPos(prevNfd, 'b'), 3);
});

test('joinPos: kurzor po spojení řádků, i když se znak na hranici složí (kombinující znak na začátku dalšího)', () => {
  const U = LC.util;
  const two = fromText('Kave\nxy', 'Z');
  const p0 = two.song.r[two.lines[0]].m;
  const n0 = two.song.r[two.lines[1]].m;
  // Další řádek začíná samotnou čárkou (U+0301): po spojení vznikne „é“ z posledního písmena předchozího.
  const s = { ...two.song, a: { ...two.song.a, [n0]: { ...two.song.a[n0], x: '\u0301 domů' } } };
  const joined = run(s, { type: 'joinLine', line: two.lines[1] }).song.a[p0].x;
  assert.equal(joined, 'Kavé domů');
  const at = U.joinPos(s.a[p0].x, s.a[n0].x);
  assert.equal(at, 4);
  assert.equal(joined.slice(0, at), 'Kavé');
  assert.equal(U.joinPos('', 'abc'), 0);
  assert.equal(U.joinPos('ab', ''), 2);
  assert.equal(U.joinPos('Kůň'.normalize('NFD'), 'b'), 3);
});

test('toggleStress: akord posunutý za limit délky řádku → limit (akordy se nezahodí validací)', () => {
  const { song, lines } = fromText('a', 'X');
  const v0 = song.r[lines[0]].m;
  const L = LC.util.LIMITS.lineText;
  // Text o délce limitu − 1: „Eva“ na začátku (jméno → „+“), akord na pozici limitu (za koncem textu).
  const x = 'Eva ' + 'a'.repeat(L - 5);
  const s = { ...song, st: 1, a: { ...song.a, [v0]: { x, k: [[L, 'C']] } } };
  assert.throws(() => run(s, { type: 'toggleStress', variant: v0, at: 0 }), (e) => e.code === 'limit');
  // Bez akordu se text o jeden znak delší vejde.
  const ok = run({ ...s, a: { ...s.a, [v0]: { x } } }, { type: 'toggleStress', variant: v0, at: 0 }).song;
  assert.equal(ok.a[v0].x, '+' + x);
  // Posun na pozici limitu je ještě platný.
  const edge = run({ ...s, a: { ...s.a, [v0]: { x, k: [[L - 1, 'C']] } } }, { type: 'toggleStress', variant: v0, at: 0 }).song;
  assert.deepEqual(edge.a[v0].k, [[L, 'C']]);
  assert.deepEqual(V.validateSong(JSON.parse(C.stringify(edge))).warnings, []);
});

test('TXT: výchozí bez značek (důraz malými, + pryč, *X* → X, escape → znak), volba se značkami, bez režimu doslovně', () => {
  const { song } = fromText('PRAha je +Eva a NA\nsvítá a *DJ* hraje 2+1 \\+ \\* \\\\\n\nNA kopci', 'Nad městem');
  const st = run(song, { type: 'setStressMode', on: true }).song;
  assert.equal(LC.text.toTxt(st), 'Nad městem\n\n[Sloka 1]\nPraha je Eva a na\nsvítá a DJ hraje 2+1 + * \\\n\n[Sloka 2]\nNa kopci\n');
  assert.equal(LC.text.toTxt(st, { marks: true }), LC.text.toTxt(song));
  assert.equal(LC.text.toTxt(song), 'Nad městem\n\n[Sloka 1]\nPRAha je +Eva a NA\nsvítá a *DJ* hraje 2+1 \\+ \\* \\\\\n\n[Sloka 2]\nNA kopci\n');
});

test('výkon: úsek s „*“ se ověřuje jen po nejbližší pár, ne celým řádkem', () => {
  const build = (w) => {
    const out = [];
    while (out.join(' ').length < 1990) out.push(w);
    return out.join(' ');
  };
  const time = (x) => {
    S.clearCache();
    const t0 = Date.now();
    const r = S.toggle(x, 0, Array.from(x).length);
    assert.ok(r.ok, x.slice(0, 20));
    return Date.now() - t0;
  };
  const plain = time(build('praha'));
  // Dřív ~20× pomalejší než bez hvězdiček (každá slabika ověřená celým řádkem).
  for (const w of ['pra*ha', '*a*ko', 'a*b*c']) {
    const ms = time(build(w));
    assert.ok(ms < plain * 4 + 300, `${w}: ${ms} ms, bez hvězdiček ${plain} ms`);
  }
});

test('vlastnosti: výběr přes páry hvězdiček přepne všechny slabiky (výsledek = přepnutí celým řádkem)', () => {
  let x = 1;
  const rand = () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
  const bits = ['pra', 'ha', 'Eva', 'NO', '*', '*DJ*', ' ', ' ', '+', '\\', 'au', 'vlk', '*a b*', 'ne+u', '\\*'];
  for (let i = 0; i < 300; i++) {
    let line = '';
    const n = 3 + Math.floor(rand() * 14);
    for (let k = 0; k < n; k++) line += bits[Math.floor(rand() * bits.length)];
    const p = S.parse(line);
    const len = Array.from(line).length;
    const r = S.toggle(line, 0, len);
    if (!p.syl.length) continue;
    assert.ok(r.ok, JSON.stringify(line) + ' ' + (r.ok ? '' : r.reason));
    const q = S.parse(r.x);
    const all = p.syl.some((s) => !s.stress);
    assert.ok(q.syl.every((s) => s.stress === all), JSON.stringify(line) + ' → ' + r.x);
  }
});

// ---------- starší verze aplikace (main 9e6fa6b) ----------

const OLD = '9e6fa6b';
const ROOT = path.join(__dirname, '..');

/** Moduly starší aplikace v dočasné složce, nebo null (mělký klon bez té revize, např. CI). */
function oldApp(rev = OLD) {
  try {
    execFileSync('git', ['cat-file', '-e', rev + '^{commit}'], { cwd: ROOT, stdio: 'ignore' });
  } catch {
    return null;
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lyricon-old-'));
  const tar = execFileSync('git', ['archive', rev, 'src', 'test/load.js'], { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 });
  execFileSync('tar', ['-x', '-C', dir], { input: tar });
  return dir;
}

test('starší aplikace (main 9e6fa6b) přečte nový odkaz i soubor .lyricon, nová pole nezahodí a kanon je bajtově stejný', async (t) => {
  const dir = oldApp();
  if (!dir) {
    t.skip('revize ' + OLD + ' v klonu není (mělký klon)');
    return;
  }
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { song } = stressed();
  const withExtra = { ...song, a: { ...song.a } };
  const input = {
    z: await LC.codec.encode(withExtra),
    j: LC.codec.encodeSync(withExtra),
    file: LC.codec.encodeFile(withExtra),
    plain: C.stringify(fromText('Ulice prázdné jsou\nJeště je tma', 'Bez přízvuků').song),
  };
  // Starší aplikace v samostatném procesu (vlastní globalThis.LC): dekóduje, zakóduje znovu, kanon.
  const script = `
    const LC = require(${JSON.stringify(path.join(dir, 'test/load.js'))});
    (async () => {
      const inp = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
      const out = {};
      for (const k of ['z', 'j']) {
        const d = await LC.codec.decode(inp[k]);
        out[k] = { canon: LC.canon.stringify(d.song), warnings: d.warnings, again: await LC.codec.encode(d.song), sync: LC.codec.encodeSync(d.song) };
      }
      const f = LC.codec.decodeFile(inp.file);
      out.file = { canon: LC.canon.stringify(f.song), warnings: f.warnings, again: LC.codec.encodeFile(f.song) };
      // Úprava ve starší aplikaci (jiné slovo): sy zůstane, nová aplikace ho pak ignoruje.
      const vid = Object.keys(f.song.a).find((v) => f.song.a[v].sy);
      out.edited = LC.codec.encodeFile(LC.ops.apply(f.song, { type: 'setText', variant: vid, x: 'úplně jiný text' }, { now: 1 }).song);
      out.plain = LC.canon.stringify(LC.validate.validateSong(JSON.parse(inp.plain)).song);
      out.hasSt = LC.canon.SONG_KEYS.includes('st');
      process.stdout.write(JSON.stringify(out));
    })().catch((e) => { console.error(e); process.exit(1); });`;
  const res = JSON.parse(execFileSync(process.execPath, ['-e', script], { input: JSON.stringify(input), maxBuffer: 64 * 1024 * 1024 }).toString());
  assert.equal(res.hasSt, false, 'starší aplikace pole nezná');
  const json = C.stringify(withExtra);
  for (const k of ['z', 'j', 'file']) {
    assert.deepEqual(res[k].warnings, [], k);
    assert.equal(res[k].canon, json, k + ': kanon starší aplikace = kanon nové');
  }
  // Round-trip: co starší aplikace zapíše, nová přečte se všemi poli.
  for (const frag of [res.z.again, res.z.sync, res.j.again]) assert.equal(C.stringify((await LC.codec.decode(frag)).song), json);
  assert.equal(C.stringify(LC.codec.decodeFile(res.file.again).song), json);
  const edited = LC.codec.decodeFile(res.edited).song;
  const vid = Object.keys(edited.a).find((v) => edited.a[v].sy);
  assert.ok(vid, 'sy po úpravě ve starší aplikaci zůstal');
  assert.equal(S.manualCount(edited.a[vid], edited.st === 1), null, 'otisk nesedí → oprava se nepoužije');
  assert.equal(edited.st, 1);
  assert.equal(edited.lg, 'sk');
  assert.equal(res.plain, input.plain, 'píseň bez nových polí: stejný kanon');
});

// Aplikace s krokem B (main 4c682a3) zná `st`, `lg` a `sy` varianty, ne `sy` písně; 9e6fa6b nezná nic z toho.
for (const rev of [OLD, '4c682a3']) {
  test('starší aplikace (main ' + rev + ') přenese sy písně (počet slabik u řádků) v odkazu i souboru, kanon je bajtově stejný', async (t) => {
    const dir = oldApp(rev);
    if (!dir) {
      t.skip('revize ' + rev + ' v klonu není (mělký klon)');
      return;
    }
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const song = run(stressed().song, { type: 'setSyllableMode', on: true }).song;
    const json = C.stringify(song);
    const input = { z: await LC.codec.encode(song), file: LC.codec.encodeFile(song) };
    const script = `
      const LC = require(${JSON.stringify(path.join(dir, 'test/load.js'))});
      (async () => {
        const inp = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
        const d = await LC.codec.decode(inp.z);
        const f = LC.codec.decodeFile(inp.file);
        // Úprava ve starší aplikaci: pole písně zůstane.
        const edited = LC.ops.apply(f.song, { type: 'setTitle', t: 'Jinak' }, { now: 1 }).song;
        process.stdout.write(JSON.stringify({ canon: LC.canon.stringify(d.song), warnings: d.warnings, again: await LC.codec.encode(d.song),
          file: LC.canon.stringify(f.song), edited: LC.codec.encodeFile(edited), knows: LC.canon.SONG_KEYS.includes('sy') }));
      })().catch((e) => { console.error(e); process.exit(1); });`;
    const res = JSON.parse(execFileSync(process.execPath, ['-e', script], { input: JSON.stringify(input), maxBuffer: 64 * 1024 * 1024 }).toString());
    assert.equal(res.knows, false, 'starší aplikace sy písně nezná');
    assert.deepEqual(res.warnings, []);
    assert.equal(res.canon, json);
    assert.equal(res.file, json);
    assert.equal(C.stringify((await LC.codec.decode(res.again)).song), json);
    const edited = LC.codec.decodeFile(res.edited).song;
    assert.equal(edited.sy, 1);
    assert.equal(edited.t, 'Jinak');
  });
}
