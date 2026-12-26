'use strict';
// Validace struktury a vazeb (plán kap. 3.3 body 6–8) a pravidlo neznámých polí.
const test = require('node:test');
const assert = require('node:assert/strict');
const { LC, run, fromText } = require('./helpers.js');
const { fragOf, rejects } = require('./examples.js');

const V = LC.validate;

/** Platná píseň jako čistý JSON (2 řádky, druhý se 2 variantami, 1 kombinace). */
function base() {
  return {
    id: 'k3j9x2qa7m', t: 'Název', u: 1766700000000, nx: 9,
    p: [{ i: '1', t: 'Refrén', r: ['2', '3'] }],
    r: { '2': { m: '4', v: ['4'] }, '3': { m: '5', v: ['5', '6'] } },
    a: { '4': { x: 'verš A', h: 1 }, '5': { x: 'verš B1', n: 'rytmus?' }, '6': { x: 'verš B2' } },
    c: [{ i: '7', t: 'A+B1', h: 1, m: { '2': '4', '3': '5' } }, { i: '8', t: 'A+B2', m: { '2': '4', '3': '6' } }],
    ui: { w: 'e', s: '3', d: ['2'] },
  };
}

function invalid(mutate, re) {
  const o = base();
  mutate(o);
  assert.throws(() => V.validateSong(o), (e) => {
    assert.equal(e.code, 'invalid');
    if (re) assert.match(e.message, re);
    return true;
  });
}

test('platná píseň projde beze změny a bez varování', () => {
  const { song, warnings } = V.validateSong(base());
  assert.deepEqual(warnings, []);
  assert.deepEqual(song, base());
});

test('typy a povinná pole', () => {
  invalid((o) => (o.id = 'KRÁTKÉ'), /id písně/);
  invalid((o) => delete o.id);
  invalid((o) => (o.t = 5), /název písně/);
  invalid((o) => (o.u = 'včera'));
  invalid((o) => (o.nx = 0));
  invalid((o) => (o.p = {}));
  invalid((o) => delete o.r);
  invalid((o) => (o.a = []));
  invalid((o) => (o.f = 2));
  invalid((o) => (o.o = 'x'));
  invalid((o) => (o.a['4'].h = true), /srdíčko/);
  invalid((o) => (o.a['4'].x = null), /text varianty/);
  assert.throws(() => V.validateSong(null), { code: 'invalid' });
  assert.throws(() => V.validateSong([]), { code: 'invalid' });
});

test('limity délek textů a řídicí znaky', () => {
  const L = LC.util.LIMITS;
  invalid((o) => (o.a['4'].x = 'x'.repeat(L.lineText + 1)), /příliš dlouhý/);
  invalid((o) => (o.a['5'].n = 'x'.repeat(L.note + 1)), /příliš dlouhý/);
  invalid((o) => (o.t = 'x'.repeat(L.title + 1)), /příliš dlouhý/);
  invalid((o) => (o.a['4'].x = 'a\nb'), /řídicí/);
  invalid((o) => (o.a['4'].x = 'a\u0000b'), /řídicí/);
  // Tabulátor ve verši a \n v poznámce jsou povolené.
  const o = base();
  o.a['4'].x = 'a\tb';
  o.a['5'].n = 'a\nb';
  assert.doesNotThrow(() => V.validateSong(o));
});

test('limity počtů', () => {
  const L = LC.util.LIMITS;
  invalid((o) => (o.p = Array.from({ length: L.parts + 1 }, (_, i) => ({ i: 'p' + i, t: '', r: [] }))), /částí/);
  invalid((o) => {
    for (let i = 0; i <= L.lines; i++) o.r['l' + i] = { m: '4', v: ['4'] };
  }, /řádků/);
  invalid((o) => {
    for (let i = 0; i <= L.variants; i++) o.a['v' + i] = { x: '' };
  }, /variant/);
  invalid((o) => (o.c = Array.from({ length: L.combos + 1 }, () => o.c[0])), /kombinací/);
});

test('ID: formát a unikátnost napříč entitami', () => {
  invalid((o) => (o.p[0].i = 'Velké'), /ID/);
  invalid((o) => (o.p[0].i = '2'), /duplicitní/); // část se stejným ID jako řádek
  invalid((o) => {
    o.r['4'] = o.r['2'];
    delete o.r['2'];
    o.p[0].r[0] = '4'; // řádek se stejným ID jako varianta
  }, /duplicitní/);
});

test('vazby: řádek právě v jedné části, varianta právě v jednom řádku, hlavní ∈ varianty', () => {
  invalid((o) => o.p.push({ i: '9', t: 'Další', r: ['2'] }), /ve více částech/);
  invalid((o) => (o.p[0].r = ['2']), /není v žádné části/);
  invalid((o) => (o.p[0].r = ['2', '3', 'zz']), /neexistující řádek/);
  invalid((o) => (o.r['2'].v = ['4', '5']), /ve více řádcích/);
  invalid((o) => (o.r['3'].v = ['5']), /není v žádném řádku/);
  invalid((o) => (o.r['3'].v = ['5', '6', 'zz']), /neexistující variantu/);
  invalid((o) => (o.r['3'].m = '4'), /hlavní/);
  invalid((o) => (o.r['3'].v = []), /bez variant/);
  invalid((o) => (o.p[0].r = ['2', '2', '3']), /ve více částech/);
});

test('poškozené kombinace se vynechají s varováním (UX 10.4), píseň se otevře', () => {
  const o = base();
  o.c.push({ i: '9', t: 'cizí varianta', m: { '2': '5', '3': '6' } }); // 5 patří řádku 3
  o.c.push({ i: 'a', t: 'jeden řádek', m: { '2': '4' } });
  o.c.push({ i: 'b', t: 'chybí řádek', m: { '2': '4', zz: '6' } });
  o.c.push({ i: '7', t: 'duplicitní id', m: { '2': '4', '3': '6' } });
  o.c.push({ i: '1', t: 'id části', m: { '2': '4', '3': '6' } });
  o.c.push('nesmysl');
  o.nx = 12;
  const { song, warnings } = V.validateSong(o);
  assert.deepEqual(song.c.map((c) => c.i), ['7', '8']);
  assert.deepEqual(warnings, [{ code: 'combo-dropped', count: 6 }]);
});

test('čítač nx menší než největší ID se dopočítá', () => {
  const o = base();
  o.nx = 3;
  const { song, warnings } = V.validateSong(o);
  assert.equal(song.nx, 9);
  assert.deepEqual(warnings, [{ code: 'nx-fixed', count: 1 }]);
});

test('neplatný UI stav se zahodí, píseň se otevře', () => {
  const o = base();
  o.ui = { w: 'x', s: 'zz', d: ['2', '2'], neznámé: 1 };
  const { song, warnings } = V.validateSong(o);
  assert.equal(song.ui, undefined);
  assert.deepEqual(warnings, [{ code: 'ui-dropped', count: 1 }]);
  const o2 = base();
  o2.ui = 'nesmysl';
  assert.equal(V.validateSong(o2).song.ui, undefined);
  const o3 = base();
  o3.ui = { w: 'r', s: 'zz' };
  assert.deepEqual(V.validateSong(o3).song.ui, { w: 'r' });
});

test('chyby validace přes celý kodek: rozbité vazby, duplicitní ID, cizí varianta', async () => {
  const bad1 = base();
  bad1.r['2'].v = ['4', '5'];
  await rejects(fragOf(bad1), 'invalid');
  const bad2 = base();
  bad2.p[0].i = '3';
  await rejects(fragOf(bad2, 'j'), 'invalid');
  const ok = base();
  ok.c[0].m['3'] = '4';
  const { song, warnings } = await LC.codec.decode(fragOf(ok));
  assert.equal(song.c.length, 1);
  assert.deepEqual(warnings, [{ code: 'combo-dropped', count: 1 }]);
});

// --- neznámá volitelná pole (rozšíření bez nové verze, doplněk PM) ---

function withExtras() {
  const o = base();
  o.au = 'TK'; // píseň
  o.lic = { name: 'CC-BY', v: 4 };
  o.p[0].rep = 2; // část
  o.r['3'].lock = true; // řádek
  o.a['5'].b = 'JN'; // varianta (např. iniciály autora)
  o.a['5'].nb = 'JN'; // autor poznámky
  o.a['6'].ts = [1, 2, 3];
  o.c[0].b = 'TK'; // kombinace
  return o;
}

test('neznámá pole na všech úrovních projdou validací beze změny', () => {
  const { song, warnings } = V.validateSong(withExtras());
  assert.deepEqual(warnings, []);
  assert.deepEqual(song, withExtras());
});

test('neznámá pole přežijí úpravu a nové zakódování (z i j)', async () => {
  for (const mode of ['z', 'j']) {
    const { song } = await LC.codec.decode(fragOf(withExtras(), mode));
    let s = run(song, { type: 'setText', variant: '5', x: 'verš B1 upravený' }).song;
    s = run(s, { type: 'addVariant', line: '3', x: 'verš B3' }).song;
    s = run(s, { type: 'applyCombo', combo: '8' }).song;
    s = run(s, { type: 'setHeart', variant: '6', h: true }).song;
    const back = (await LC.codec.decode(await LC.codec.encode(s, { mode }))).song;
    assert.equal(back.au, 'TK');
    assert.deepEqual(back.lic, { name: 'CC-BY', v: 4 });
    assert.equal(back.p[0].rep, 2);
    assert.equal(back.r['3'].lock, true);
    assert.equal(back.a['5'].b, 'JN');
    assert.equal(back.a['5'].nb, 'JN');
    assert.equal(back.a['5'].x, 'verš B1 upravený');
    assert.deepEqual(back.a['6'].ts, [1, 2, 3]);
    assert.equal(back.a['6'].h, 1);
    assert.equal(back.c[0].b, 'TK');
  }
});

test('neznámé pole se špatným jménem nebo nad limit se vynechá s varováním, píseň se otevře', () => {
  const o = base();
  o['$zlé jméno'] = 1;
  o.a['4'].velke = 'x'.repeat(LC.util.LIMITS.extraJson + 1);
  let deep = 1;
  for (let i = 0; i < 20; i++) deep = [deep];
  o.c[0].deep = deep;
  o.p[0].ok = 'zůstane';
  const { song, warnings } = V.validateSong(o);
  assert.equal(song['$zlé jméno'], undefined);
  assert.equal(song.a['4'].velke, undefined);
  assert.equal(song.c[0].deep, undefined);
  assert.equal(song.p[0].ok, 'zůstane');
  assert.deepEqual(warnings, [{ code: 'extra-dropped', count: 3 }]);
});

test('neznámá pole se kanonizují deterministicky (za známými klíči, abecedně)', () => {
  const a = withExtras();
  const b = withExtras();
  b.a['5'] = { nb: 'JN', b: 'JN', n: 'rytmus?', x: 'verš B1' };
  b.lic = { v: 4, name: 'CC-BY' };
  const sa = LC.canon.stringify(V.validateSong(a).song);
  const sb = LC.canon.stringify(V.validateSong(b).song);
  assert.equal(sa, sb);
  assert.match(sa, /"5":\{"x":"verš B1","n":"rytmus\?","nb":"JN","b":"JN"\}/); // nb je od kroku 5 známé pole
});

test('píseň vytvořená v aplikaci projde vlastní validací', () => {
  const { song } = fromText('[Refrén]\na\nb\n\nc');
  assert.doesNotThrow(() => V.validateSong(JSON.parse(LC.canon.stringify(song))));
});

test('neznámé pole __proto__ / constructor / prototype se vynechá a nezmění prototyp', () => {
  const json = JSON.stringify(base()).replace(/^\{/, '{"__proto__":{"polluted":1},"constructor":{"x":1},"prototype":2,');
  const o = JSON.parse(json);
  assert.ok(Object.prototype.hasOwnProperty.call(o, '__proto__'));
  const res = V.validateSong(o);
  assert.equal(Object.getPrototypeOf(res.song), Object.prototype);
  assert.equal(/** @type {any} */ (res.song).polluted, undefined);
  assert.equal(Object.prototype.hasOwnProperty.call(res.song, 'constructor'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(res.song, 'prototype'), false);
  assert.deepEqual(res.warnings, [{ code: 'extra-dropped', count: 3 }]);
  // Totéž na úrovni části, řádku, varianty i kombinace.
  const o2 = base();
  for (const x of [o2.p[0], o2.r['2'], o2.a['4'], o2.c[0]]) {
    Object.defineProperty(x, '__proto__', { value: { polluted: 1 }, enumerable: true, writable: true, configurable: true });
  }
  const res2 = V.validateSong(o2);
  for (const x of [res2.song.p[0], res2.song.r['2'], res2.song.a['4'], res2.song.c[0]]) {
    assert.equal(Object.getPrototypeOf(x), Object.prototype);
    assert.equal(x.polluted, undefined);
  }
});

test('__proto__ uvnitř hodnoty neznámého pole zůstane obyčejnou vlastností (kanonizace i kodek)', async () => {
  const o = JSON.parse(JSON.stringify(base()).replace(/^\{/, '{"autor":{"__proto__":{"polluted":1},"jmeno":"X"},'));
  const res = V.validateSong(o);
  const autor = /** @type {any} */ (res.song).autor;
  assert.equal(Object.getPrototypeOf(autor), Object.prototype);
  assert.equal(autor.polluted, undefined);
  assert.deepEqual(Object.keys(autor), ['__proto__', 'jmeno']);
  const canon = LC.canon.canonical(res.song).autor;
  assert.equal(Object.getPrototypeOf(canon), Object.prototype);
  assert.deepEqual(Object.keys(canon), ['__proto__', 'jmeno']);
  for (const mode of ['z', 'j']) {
    const back = (await LC.codec.decode(await LC.codec.encode(res.song, { mode }))).song;
    assert.equal(LC.canon.stringify(back), LC.canon.stringify(res.song));
    assert.equal(/** @type {any} */ (back).autor.polluted, undefined);
  }
});

test('čítač nx nad 36^8 je neplatný (nová ID by měla víc než 8 znaků)', () => {
  invalid((o) => (o.nx = 1e15), /čítač/);
  invalid((o) => (o.nx = 36 ** 8 + 1), /čítač/);
  const ok = base();
  ok.nx = 36 ** 8;
  const song = V.validateSong(ok).song;
  assert.equal(song.nx, 36 ** 8);
  // Vyčerpaný čítač: nové ID už nevznikne, operace skončí limitem (ne neplatným ID).
  assert.throws(() => run(song, { type: 'addVariant', line: '2' }), (e) => e.code === 'limit');
  const near = V.validateSong({ ...base(), nx: 36 ** 8 - 1 }).song;
  const res = LC.ops.apply(near, { type: 'addVariant', line: '2' });
  assert.equal(res.created[0], 'zzzzzzzz');
  assert.doesNotThrow(() => V.validateSong(JSON.parse(LC.canon.stringify(res.song))));
});

test('píseň bez částí z cizího odkazu dostane prázdnou Sloku 1 (jako nová píseň)', () => {
  const o = { id: 'k3j9x2qa7m', t: 'Prázdná', u: 1766700000000, nx: 5, p: [], r: {}, a: {} };
  const { song, warnings } = V.validateSong(o);
  assert.deepEqual(warnings, [{ code: 'empty-filled', count: 1 }]);
  assert.equal(song.p.length, 1);
  assert.equal(song.p[0].t, 'Sloka 1');
  const lid = song.p[0].r[0];
  assert.equal(song.a[song.r[lid].m].x, '');
  assert.equal(song.nx, 8);
  // Výsledek je platná píseň.
  assert.deepEqual(V.validateSong(JSON.parse(JSON.stringify(song))).warnings, []);
});
