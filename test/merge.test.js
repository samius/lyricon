'use strict';
// Sloučení vráceného odkazu do mé verze (UX sloučení kap. 4): čistá funkce LC.merge.
const test = require('node:test');
const assert = require('node:assert/strict');
const { LC, NOW, run, chain, fromText } = require('./helpers.js');

const Mg = LC.merge;
const C = LC.canon;
const M = LC.model;

/** Všechny položky a všechny spory na Z odkazu. */
function all(p) {
  return { items: p.items.map((i) => i.id), take: p.conflicts.map((c) => c.id) };
}

/** Výsledek projde validací odkazu beze změny a bez varování. */
function valid(song) {
  const res = LC.validate.validateSong(JSON.parse(C.stringify(song)));
  assert.deepEqual(res.warnings, [], 'varování validace');
  assert.equal(C.stringify(res.song), C.stringify(song), 'validace píseň změnila');
}

/** Nic z mé písně nezmizelo: každá entita, text, srdíčko, hlas, poznámka a štítek dál existuje. */
function keepsMine(mine, out) {
  for (const p of mine.p) {
    const q = out.p.find((x) => x.i === p.i);
    assert.ok(q, 'část ' + p.i);
    assert.equal(q.t, p.t);
    for (const l of p.r) assert.ok(q.r.includes(l), 'řádek ' + l + ' ve své části');
  }
  // Pořadí mých řádků v části zůstává (nové se jen vkládají mezi).
  for (const p of mine.p) {
    const q = out.p.find((x) => x.i === p.i);
    assert.deepEqual(q.r.filter((l) => p.r.includes(l)), p.r);
  }
  assert.deepEqual(out.p.map((p) => p.i).filter((i) => mine.p.some((p) => p.i === i)), mine.p.map((p) => p.i));
  for (const lid of Object.keys(mine.r)) {
    const a = mine.r[lid];
    const b = out.r[lid];
    assert.ok(b, 'řádek ' + lid);
    assert.deepEqual(b.v.slice(0, a.v.length), a.v, 'varianty řádku ' + lid + ' zůstávají na místě');
  }
  for (const vid of Object.keys(mine.a)) {
    const a = mine.a[vid];
    const b = out.a[vid];
    assert.ok(b, 'varianta ' + vid);
    assert.equal(b.x, a.x);
    if (a.h) assert.equal(b.h, 1);
    for (const x of a.hb || []) assert.ok((b.hb || []).includes(x));
    if (a.n) assert.ok(b.n.includes(a.n), 'poznámka ' + vid);
    // Ruční počet slabik se nikdy neztratí (spor ho může jen nahradit jejich).
    if (a.sy) assert.ok(b.sy, 'počet slabik ' + vid);
  }
  for (const c of mine.c || []) {
    const d = (out.c || []).find((x) => x.i === c.i);
    assert.ok(d, 'kombinace ' + c.i);
    assert.deepEqual(d.m, c.m);
    assert.equal(d.t, c.t);
    if (c.h) assert.equal(d.h, 1);
    if (c.n) assert.ok(d.n.includes(c.n));
  }
  for (const g of mine.g || []) assert.ok((out.g || []).includes(g));
  if (mine.n) assert.ok(out.n.includes(mine.n));
  assert.equal(out.id, mine.id);
  assert.equal(out.o, mine.o);
  assert.equal(out.f, mine.f);
  assert.deepEqual(out.ui, mine.ui);
}

/** Nové entity mají ID z mého čítače, žádné nekoliduje. */
function freshIds(mine, out) {
  const ids = [...out.p.map((p) => p.i), ...Object.keys(out.r), ...Object.keys(out.a), ...(out.c || []).map((c) => c.i)];
  assert.equal(new Set(ids).size, ids.length, 'ID jsou unikátní');
  const old = new Set([...mine.p.map((p) => p.i), ...Object.keys(mine.r), ...Object.keys(mine.a), ...(mine.c || []).map((c) => c.i)]);
  for (const id of ids) {
    if (old.has(id)) continue;
    const n = LC.util.idToNumber(id);
    assert.ok(n >= mine.nx && n < out.nx, 'nové ID ' + id + ' z mého nx');
  }
  assert.ok(out.nx >= mine.nx);
}

/** Základ: píseň, kterou jsem poslal spoluautorovi. */
function base() {
  const { song, lines } = fromText('Ulice prázdné jsou\nJeště je tma nad střechami\nSvítá a město ještě spí\n\nAť zůstane tma\nA ráno nás nenajde', 'Nad městem svítá');
  return { song, lines };
}

test('stejná píseň → nic nového, žádný spor', () => {
  const { song } = base();
  const p = Mg.plan(song, { ...song, u: NOW + 5 });
  assert.equal(p.empty, true);
  assert.deepEqual(p.items, []);
});

test('nové znění existujícího řádku: položka, po sloučení další znění na konci řádku s novým ID', () => {
  const { song, lines } = base();
  const theirs = run(song, { type: 'addVariant', line: lines[1], x: 'Svítá nad městem, ty ještě spíš' }).song;
  const p = Mg.plan(song, theirs);
  assert.equal(p.items.length, 1);
  assert.equal(p.items[0].kind, 'variant');
  assert.equal(p.items[0].label, 'Nové znění řádku 2');
  assert.equal(p.items[0].groupTitle, 'Sloka 1');
  assert.equal(p.conflicts.length, 0);
  const out = Mg.apply(song, theirs, all(p), { now: NOW + 1 });
  const v = out.song.r[lines[1]].v;
  assert.equal(v.length, 2);
  assert.equal(out.song.a[v[1]].x, 'Svítá nad městem, ty ještě spíš');
  assert.equal(out.song.r[lines[1]].m, song.r[lines[1]].m, 'hlavní volba se nemění');
  assert.equal(out.changed, 1);
  assert.deepEqual(out.lines, [lines[1]]);
  assert.equal(out.song.u, NOW + 1);
  keepsMine(song, out.song);
  freshIds(song, out.song);
  valid(out.song);
});

test('kolize ID: obě strany přidaly variantu se stejným ID a jiným textem → obě znění, nová má nové ID', () => {
  const { song, lines } = base();
  const mine = run(song, { type: 'addVariant', line: lines[0], x: 'moje znění' });
  const theirs = run(song, { type: 'addVariant', line: lines[0], x: 'jejich znění' });
  assert.equal(mine.created[0], theirs.created[0], 'stejné ID z čítače');
  const p = Mg.plan(mine.song, theirs.song);
  assert.equal(p.items.length, 1);
  const out = Mg.apply(mine.song, theirs.song, all(p), { now: NOW });
  const texts = out.song.r[lines[0]].v.map((v) => out.song.a[v].x);
  assert.deepEqual(texts, ['Ulice prázdné jsou', 'moje znění', 'jejich znění']);
  assert.ok(out.song.nx > mine.song.nx);
  keepsMine(mine.song, out.song);
  freshIds(mine.song, out.song);
  valid(out.song);
});

test('kolize ID řádků: oba přidali řádek se stejným ID do jiné části → nový řádek s novým ID', () => {
  const { song } = base();
  const mine = run(song, { type: 'insertLine', part: song.p[0].i, index: 3, text: 'můj nový' });
  const theirs = run(song, { type: 'insertLine', part: song.p[1].i, index: 2, text: 'A ještě jeden' });
  assert.equal(mine.created[0], theirs.created[0]);
  const p = Mg.plan(mine.song, theirs.song);
  assert.deepEqual(p.items.map((i) => i.kind), ['line']);
  assert.equal(p.items[0].label, 'Nový řádek za „A ráno nás nenajde“');
  assert.equal(p.items[0].groupTitle, 'Sloka 2');
  const out = Mg.apply(mine.song, theirs.song, all(p), { now: NOW });
  const refren = out.song.p[1].r.map((l) => M.mainText(out.song, l));
  assert.deepEqual(refren, ['Ať zůstane tma', 'A ráno nás nenajde', 'A ještě jeden']);
  assert.equal(M.mainText(out.song, mine.created[0]), 'můj nový');
  keepsMine(mine.song, out.song);
  freshIds(mine.song, out.song);
  valid(out.song);
});

test('nový řádek na začátku části a mezi řádky: správné místo', () => {
  const { song } = base();
  const theirs = chain(song, [
    { type: 'insertLine', part: song.p[1].i, index: 0, text: 'První' },
    { type: 'insertLine', part: song.p[0].i, index: 1, text: 'Mezi' },
  ]).song;
  const p = Mg.plan(song, theirs);
  assert.deepEqual(p.items.map((i) => i.label), ['Nový řádek za „Ulice prázdné jsou“', 'Nový řádek na začátku části Sloka 2']);
  const out = Mg.apply(song, theirs, all(p), { now: NOW });
  assert.deepEqual(out.song.p[0].r.map((l) => M.mainText(out.song, l)), ['Ulice prázdné jsou', 'Mezi', 'Ještě je tma nad střechami', 'Svítá a město ještě spí']);
  assert.deepEqual(out.song.p[1].r.map((l) => M.mainText(out.song, l)), ['První', 'Ať zůstane tma', 'A ráno nás nenajde']);
  valid(out.song);
});

test('nová část: jedna položka se všemi řádky, vloží se za část, za kterou je v odkazu', () => {
  const { song } = base();
  const theirs = run(song, { type: 'addPart', index: 1, t: 'Most', lines: ['Most přes řeku', 'Druhý břeh', 'Třetí'] }).song;
  const p = Mg.plan(song, theirs);
  assert.equal(p.items.length, 1);
  assert.equal(p.items[0].kind, 'part');
  assert.equal(p.items[0].groupTitle, 'Nová část „Most“');
  assert.equal(p.items[0].label, '3 řádky: „Most přes řeku“, „Druhý břeh“, …');
  const out = Mg.apply(song, theirs, all(p), { now: NOW });
  assert.deepEqual(out.song.p.map((x) => x.t), ['Sloka 1', 'Most', 'Sloka 2']);
  assert.deepEqual(out.song.p[1].r.map((l) => M.mainText(out.song, l)), ['Most přes řeku', 'Druhý břeh', 'Třetí']);
  assert.equal(out.lines.length, 3);
  keepsMine(song, out.song);
  freshIds(song, out.song);
  valid(out.song);
});

test('srdíčko, hlasy, poznámka (prázdná i připojená s iniciálami)', () => {
  const { song, lines } = base();
  const v0 = song.r[lines[0]].m;
  const v1 = song.r[lines[1]].m;
  const v3 = song.r[lines[3]].m;
  const mine = chain(song, [
    { type: 'setVariantNote', variant: v3, n: 'moje poznámka', b: 'MK' },
    { type: 'setHeart', variant: v1, h: true },
  ]).song;
  let theirs = chain(song, [
    { type: 'setHeart', variant: v0, h: true },
    { type: 'setHeart', variant: v1, h: true },
    { type: 'setVariantNote', variant: v0, n: 'zkusit tišeji', b: 'TK' },
    { type: 'setVariantNote', variant: v3, n: 'tady zpomalit', b: 'TK' },
  ]).song;
  theirs = { ...theirs, a: { ...theirs.a, [v0]: { ...theirs.a[v0], hb: ['JN'] }, [v1]: { ...theirs.a[v1], hb: ['TK', 'JN'] } } };
  const p = Mg.plan(mine, theirs);
  assert.deepEqual(p.items.map((i) => i.label), [
    'Srdíčko od JN u „Ulice prázdné jsou“',
    'Poznámka od TK u „Ulice prázdné jsou“',
    // Moje prosté srdíčko jejich jména převezmou → pro mě „Srdíčko od …“ (UX hlasování 10.11).
    'Srdíčko od TK, JN u „Ještě je tma nad střechami“',
    'Poznámka od TK u „Ať zůstane tma“',
  ]);
  assert.deepEqual(p.items[3].meta, ['„tady zpomalit“ · připojí se pod tvoji']);
  const out = Mg.apply(mine, theirs, all(p), { now: NOW }).song;
  assert.equal(out.a[v0].h, 1);
  assert.deepEqual(out.a[v0].hb, ['JN']);
  assert.equal(out.a[v0].n, 'zkusit tišeji');
  assert.equal(out.a[v0].nb, 'TK');
  assert.deepEqual(out.a[v1].hb, ['TK', 'JN'], 'prosté srdíčko + jména → jména');
  assert.equal(out.a[v3].n, 'moje poznámka\n\nTK: tady zpomalit');
  assert.equal(out.a[v3].nb, 'MK', 'iniciály zůstávají moje');
  keepsMine(mine, out);
  valid(out);
  assert.equal(Mg.plan(out, theirs).empty, true, 'podruhé nic');
});

test('hb sjednocení: moje jména zůstávají první, nová za nimi, nejvýš 20', () => {
  const { song, lines } = base();
  const v = song.r[lines[0]].m;
  const many = Array.from({ length: 19 }, (_, i) => String.fromCharCode(65 + i));
  const mine = { ...song, a: { ...song.a, [v]: { ...song.a[v], h: 1, hb: many } } };
  const theirs = { ...song, a: { ...song.a, [v]: { ...song.a[v], h: 1, hb: ['TK', 'A', 'JN'] } } };
  const p = Mg.plan(mine, theirs);
  assert.equal(p.items[0].label, 'Hlas od TK, JN u „Ulice prázdné jsou“');
  const out = Mg.apply(mine, theirs, all(p), { now: NOW }).song;
  assert.deepEqual(out.a[v].hb, many.concat(['TK']));
  valid(out);
});

test('poznámka: jejich už je v mojí → nic; jen doplnili moji → doplněk s jejich iniciálami; nad 10 000 znaků → vypnutá', () => {
  const { song, lines } = base();
  const v = song.r[lines[0]].m;
  const withNote = (s, n, b) => run(s, { type: 'setVariantNote', variant: v, n, b }).song;
  assert.equal(Mg.plan(withNote(song, 'A\n\nTK: B', 'MK'), withNote(song, 'B', 'TK')).empty, true);
  const p = Mg.plan(withNote(song, 'A', 'MK'), withNote(song, 'A a ještě B', 'TK'));
  const out = Mg.apply(withNote(song, 'A', 'MK'), withNote(song, 'A a ještě B', 'TK'), all(p), { now: NOW }).song;
  assert.equal(out.a[v].n, 'A\n\nTK: a ještě B');
  assert.equal(out.a[v].nb, 'MK');
  assert.deepEqual(p.items[0].meta, ['„a ještě B“ · připojí se pod tvoji']);
  assert.equal(Mg.plan(out, withNote(song, 'A a ještě B', 'TK')).empty, true, 'podruhé nic');
  // Moje nepodepsaná poznámka zůstane nepodepsaná, doplněk dostane jejich iniciály.
  const unsigned = { ...song, a: { ...song.a, [v]: { ...song.a[v], n: 'A' } } };
  const out2 = Mg.apply(unsigned, withNote(song, 'A a ještě B', 'TK'), all(Mg.plan(unsigned, withNote(song, 'A a ještě B', 'TK'))), { now: NOW }).song;
  assert.equal(out2.a[v].n, 'A\n\nTK: a ještě B');
  assert.equal(out2.a[v].nb, undefined);
  const big = Mg.plan(withNote(song, 'x'.repeat(6000), 'MK'), withNote(song, 'y'.repeat(6000), 'TK'));
  assert.equal(big.items[0].disabled, 'Poznámka by byla delší než 10 000 znaků');
  const none = Mg.apply(withNote(song, 'x'.repeat(6000), 'MK'), withNote(song, 'y'.repeat(6000), 'TK'), all(big), { now: NOW });
  assert.equal(none.changed, 0);
});

test('poznámky poslané tam a zpět se nezdvojují (ping-pong 3 kola)', () => {
  const { song, lines } = fromText('Ať zůstane tma\nA ráno nás nenajde');
  const v = song.r[lines[0]].m;
  let a = chain(song, [
    { type: 'setVariantNote', variant: v, n: 'zpomalit', b: 'MK' },
    { type: 'setSongNote', n: 'Tempo 90.', b: 'MK' },
  ]).song;
  let b = chain(song, [
    { type: 'setVariantNote', variant: v, n: 'tišeji', b: 'TK' },
    { type: 'setSongNote', n: 'Capo 2.', b: 'TK' },
  ]).song;
  for (let k = 0; k < 3; k++) {
    a = Mg.apply(a, b, all(Mg.plan(a, b)), { now: NOW }).song;
    b = Mg.apply(b, a, all(Mg.plan(b, a)), { now: NOW }).song;
  }
  assert.equal(a.a[v].n, 'zpomalit\n\nTK: tišeji');
  assert.equal(a.a[v].nb, 'MK');
  assert.equal(b.a[v].n, 'tišeji\n\nMK: zpomalit');
  assert.equal(b.a[v].nb, 'TK');
  assert.equal(a.n, 'Tempo 90.\n\nTK: Capo 2.');
  assert.equal(b.n, 'Capo 2.\n\nMK: Tempo 90.');
  assert.equal(Mg.plan(a, b).empty, true);
  assert.equal(Mg.plan(b, a).empty, true);
  // Odstavec s iniciálami někoho třetího se přenese, jak je, a podruhé se nenabídne.
  const c = run(b, { type: 'setVariantNote', variant: v, n: b.a[v].n + '\n\nJN: ještě o tón níž', b: 'TK' }).song;
  const ac = Mg.apply(a, c, all(Mg.plan(a, c)), { now: NOW }).song;
  assert.equal(ac.a[v].n, 'zpomalit\n\nTK: tišeji\n\nJN: ještě o tón níž');
  assert.equal(Mg.plan(ac, c).empty, true);
});

test('kolize id částí: nová část dostane id, které má u spoluautora jiná část → podruhé se nenabídne', () => {
  const { song, lines } = fromText('a\nb\nc\n\nb\nb', 'abc');
  // Moje 5 nových znění posune čítač tak, že přidaná „Sloka 3“ dostane id jejich „Mostu“.
  const mine = chain(song, ['x1', 'x2', 'x3', 'x4', 'x5'].map((x) => ({ type: 'addVariant', line: lines[0], x }))).song;
  const theirs = chain(song, [
    { type: 'addPart', index: 2, t: 'Sloka 3', lines: ['b', 'b'] },
    { type: 'addPart', index: 3, t: 'Most', lines: ['b', 'b'] },
  ]).song;
  const full = Mg.apply(mine, theirs, all(Mg.plan(mine, theirs)), { now: NOW }).song;
  const most = theirs.p.find((x) => x.t === 'Most');
  assert.equal(full.p.find((x) => x.t === 'Sloka 3').i, most.i, 'id se opravdu kryjí');
  assert.equal(Mg.plan(full, theirs).empty, true, 'stejný název má přednost před stejným id');
});

test('spor hlavní volby: výchozí Moje nechá m a přidá jejich znění; Z odkazu přepne m', () => {
  const { song, lines } = base();
  const l = lines[2];
  const theirsRes = run(song, { type: 'addVariant', line: l, x: 'Svítá, město nespí' });
  const theirs = run(theirsRes.song, { type: 'setMain', line: l, variant: theirsRes.created[0] }).song;
  const p = Mg.plan(song, theirs);
  assert.equal(p.conflicts.length, 1);
  const c = p.conflicts[0];
  assert.equal(c.legend, 'Sloka 1 · řádek 3');
  assert.equal(c.mine, 'Svítá a město ještě spí');
  assert.equal(c.theirs, 'Svítá, město nespí');
  assert.equal(c.theirsNew, true);
  assert.equal(c.needs, 'v:' + theirsRes.created[0]);
  assert.equal(p.lineConflicts, 1);
  // Moje (výchozí): spor se bez volby nikdy nerozhodne.
  const keep = Mg.apply(song, theirs, { items: p.items.map((i) => i.id) }, { now: NOW }).song;
  assert.equal(keep.r[l].m, song.r[l].m);
  assert.equal(keep.r[l].v.length, 2);
  // Z odkazu bez zaškrtnuté položky znění: položku si spor vynutí.
  const take = Mg.apply(song, theirs, { items: [], take: [c.id] }, { now: NOW });
  assert.equal(take.song.a[take.song.r[l].m].x, 'Svítá, město nespí');
  assert.equal(take.changed, 2);
  assert.equal(Mg.changes(p, [], [c.id]), 2);
  valid(take.song);
  // Opakované otevření: zbyde jen spor (když jsem nechal Moje), po Z odkazu nic.
  const again = Mg.plan(keep, theirs);
  assert.deepEqual(again.items, []);
  assert.equal(again.conflicts.length, 1);
  assert.equal(again.conflicts[0].theirsNew, false);
  assert.equal(Mg.plan(take.song, theirs).empty, true);
});

test('spor názvu písně; kopie s příponou „(z odkazu …)“ se za jiný název nepočítá', () => {
  const { song } = base();
  const p = Mg.plan(song, run(song, { type: 'setTitle', t: 'Nad městem svítá (live)' }).song);
  assert.deepEqual(p.conflicts.map((c) => [c.kind, c.mine, c.theirs]), [['title', 'Nad městem svítá', 'Nad městem svítá (live)']]);
  assert.equal(p.lineConflicts, 0);
  const out = Mg.apply(song, run(song, { type: 'setTitle', t: 'Nad městem svítá (live)' }).song, { take: ['t'] }, { now: NOW }).song;
  assert.equal(out.t, 'Nad městem svítá (live)');
  const copy = { ...song, t: LC.importer.copyTitle(song.t, NOW) };
  assert.equal(Mg.plan(song, copy).empty, true);
});

test('kombinace: nová s potřebným zněním; bez znění se nesloučí a validace projde', () => {
  const { song, lines } = base();
  const r = run(song, { type: 'addVariant', line: lines[3], x: 'Ať zůstane tma, ať' });
  const theirs = run(r.song, { type: 'addCombo', m: { [lines[3]]: r.created[0], [lines[4]]: song.r[lines[4]].m }, t: 'Tichý refrén' }).song;
  const p = Mg.plan(song, theirs);
  const combo = p.items.find((i) => i.kind === 'combo');
  assert.equal(combo.label, '„Tichý refrén“ (2 řádky)');
  assert.deepEqual(combo.needs, ['v:' + r.created[0]]);
  const without = Mg.apply(song, theirs, { items: [combo.id] }, { now: NOW });
  assert.equal(without.changed, 0);
  assert.equal(C.stringify({ ...without.song, u: song.u }), C.stringify(song));
  const out = Mg.apply(song, theirs, all(p), { now: NOW }).song;
  assert.equal(out.c.length, 1);
  const c = out.c[0];
  assert.equal(c.t, 'Tichý refrén');
  assert.equal(out.a[c.m[lines[3]]].x, 'Ať zůstane tma, ať');
  freshIds(song, out);
  valid(out);
  assert.equal(Mg.plan(out, theirs).empty, true, 'stejná kombinace se znovu nenabízí');
});

test('kombinace, kterou mám: srdíčko a poznámka u kombinace', () => {
  const { song, lines } = base();
  const mine = run(song, { type: 'addCombo', lines: [lines[3], lines[4]], t: 'Refrén A' });
  const cid = mine.created[0];
  const theirs = chain(mine.song, [{ type: 'setComboHeart', combo: cid, h: true }, { type: 'setComboNote', combo: cid, n: 'dvakrát', b: 'TK' }, { type: 'renameCombo', combo: cid, t: 'Jiný název' }]).song;
  const p = Mg.plan(mine.song, theirs);
  assert.deepEqual(p.items.map((i) => i.label), ['Srdíčko u kombinace „Refrén A“', 'Poznámka od TK u kombinace „Refrén A“']);
  const out = Mg.apply(mine.song, theirs, all(p), { now: NOW }).song;
  assert.equal(out.c[0].h, 1);
  assert.equal(out.c[0].n, 'dvakrát');
  assert.equal(out.c[0].t, 'Refrén A', 'název kombinace není spor, zůstává můj');
  valid(out);
});

test('kombinace s novým řádkem potřebuje jeho položku', () => {
  const { song, lines } = base();
  const r = run(song, { type: 'insertLine', part: song.p[1].i, index: 2, text: 'konec' });
  const theirs = run(r.song, { type: 'addCombo', lines: [lines[4], r.created[0]] }).song;
  const p = Mg.plan(song, theirs);
  const combo = p.items.find((i) => i.kind === 'combo');
  assert.deepEqual(combo.needs, ['l:' + r.created[0]]);
  const out = Mg.apply(song, theirs, all(p), { now: NOW }).song;
  const c = out.c[0];
  assert.deepEqual(Object.keys(c.m).map((l) => M.mainText(out, l)), ['A ráno nás nenajde', 'konec']);
  valid(out);
});

test('štítky: sjednocení bez rozlišení velikosti písmen, nad 10 vypnuté s důvodem', () => {
  const { song } = base();
  const mine = run(song, { type: 'setTags', tags: ['Hotovo', 'pro kapelu'] }).song;
  const theirs = run(song, { type: 'setTags', tags: ['PRO KAPELU', 'živě'] }).song;
  const p = Mg.plan(mine, theirs);
  assert.deepEqual(p.items.map((i) => i.label), ['Štítek „živě“']);
  assert.deepEqual(Mg.apply(mine, theirs, all(p), { now: NOW }).song.g, ['Hotovo', 'pro kapelu', 'živě']);
  const full = run(song, { type: 'setTags', tags: Array.from({ length: 10 }, (_, i) => 't' + i) }).song;
  const pf = Mg.plan(full, theirs);
  assert.deepEqual(pf.items.map((i) => i.disabled), ['Píseň už má 10 štítků', 'Píseň už má 10 štítků']);
  assert.equal(Mg.apply(full, theirs, all(pf), { now: NOW }).changed, 0);
  const nine = run(song, { type: 'setTags', tags: Array.from({ length: 9 }, (_, i) => 't' + i) }).song;
  assert.deepEqual(Mg.plan(nine, theirs).items.map((i) => i.disabled), [undefined, 'Píseň by měla víc než 10 štítků']);
});

test('vzkaz k písni: převezme se, nebo připojí pod můj', () => {
  const { song } = base();
  const theirs = run(song, { type: 'setSongNote', n: 'Refrén bych dal dvakrát.\nA pomaleji.', b: 'TK' }).song;
  const p = Mg.plan(song, theirs);
  assert.equal(p.items[0].label, 'Vzkaz k písni od TK: „Refrén bych dal dvakrát.“');
  assert.equal(Mg.apply(song, theirs, all(p), { now: NOW }).song.n, 'Refrén bych dal dvakrát.\nA pomaleji.');
  const mine = run(song, { type: 'setSongNote', n: 'Tempo 90.', b: 'MK' }).song;
  const p2 = Mg.plan(mine, theirs);
  assert.deepEqual(p2.items[0].meta, ['připojí se pod tvůj']);
  const out = Mg.apply(mine, theirs, all(p2), { now: NOW }).song;
  assert.equal(out.n, 'Tempo 90.\n\nTK: Refrén bych dal dvakrát.\nA pomaleji.');
  assert.equal(out.nb, 'MK');
});

test('starší odkaz bez nb/hb/g: položky bez „od …“, bez chyb', () => {
  const { song, lines } = base();
  const v = song.r[lines[0]].m;
  const theirs = chain(song, [{ type: 'setHeart', variant: v, h: true }, { type: 'setVariantNote', variant: v, n: 'bez podpisu' }]).song;
  const p = Mg.plan(song, theirs);
  assert.deepEqual(p.items.map((i) => i.label), ['Srdíčko u „Ulice prázdné jsou“', 'Poznámka u „Ulice prázdné jsou“']);
  valid(Mg.apply(song, theirs, all(p), { now: NOW }).song);
});

test('dlouhé texty se v položkách zkrátí na 80 znaků s „…“, plný text zůstává ve full', () => {
  const { song, lines } = base();
  const long = 'slovo '.repeat(60).trim();
  const theirs = run(song, { type: 'insertLine', part: song.p[0].i, index: 1, text: 'x' }).song;
  const t2 = run(run(song, { type: 'setText', variant: song.r[lines[0]].m, x: long }).song, { type: 'insertLine', part: song.p[0].i, index: 1, text: 'x' }).song;
  const p = Mg.plan(song, t2);
  const line = p.items.find((i) => i.kind === 'line');
  assert.ok(line.label.length < 100);
  assert.match(line.label, /…“$/);
  assert.ok(line.full.includes(long));
  assert.ok(Mg.plan(song, theirs).items.length === 1);
});

test('ui, f, o, id z odkazu se ignorují; neznámá pole nových entit se přenesou', () => {
  const { song, lines } = base();
  const mine = { ...song, f: 1, ui: { w: 'r', s: lines[0] } };
  const r = run(song, { type: 'addVariant', line: lines[0], x: 'nové' });
  const theirs = { ...r.song, id: 'jinaid0001', o: 'cosi00001', ui: { w: 'f' }, a: { ...r.song.a, [r.created[0]]: { x: 'nové', zz: { a: 1 } } } };
  const out = Mg.apply(mine, theirs, all(Mg.plan(mine, theirs)), { now: NOW }).song;
  assert.equal(out.id, song.id);
  assert.equal(out.f, 1);
  assert.equal(out.o, undefined);
  assert.deepEqual(out.ui, mine.ui);
  const nv = out.r[lines[0]].v[1];
  assert.deepEqual(out.a[nv].zz, { a: 1 });
  valid(out);
});

test('nic nevybráno → píseň beze změny (jen čas)', () => {
  const { song, lines } = base();
  const theirs = run(song, { type: 'addVariant', line: lines[0], x: 'nové' }).song;
  const out = Mg.apply(song, theirs, {}, { now: NOW + 9 });
  assert.equal(out.changed, 0);
  assert.equal(C.stringify({ ...out.song, u: song.u }), C.stringify(song));
});

test('limit řádků: položka, která by limit překročila, je vypnutá s důvodem', () => {
  const { song } = base();
  const max = LC.util.LIMITS.lines;
  const filler = Array.from({ length: max - M.lineOrder(song).length }, (_, i) => 'r' + i);
  const mine = run(song, { type: 'addPart', t: 'Výplň', lines: filler }).song;
  assert.equal(M.lineOrder(mine).length, max);
  const theirs = run(song, { type: 'insertLine', part: song.p[0].i, index: 0, text: 'navíc' }).song;
  const p = Mg.plan(mine, theirs);
  assert.equal(p.items[0].disabled, 'Píseň by měla víc než 5000 řádků');
});

// ---------- vlastnosti na náhodných úpravách obou stran ----------

function rng(seed) {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
}

const WORDS = ['svítá', 'město', 'tma', 'ráno', 'most', 'řeka', 'ulice', 'spí', 'dál', 'zpívej'];

/** Akordy všech řádků a variant jsou platné (op nesmí vyrobit akordy, které by validace zahodila). */
function chordsValid(song, msg) {
  for (const o of [...Object.values(song.a), ...Object.values(song.r)]) {
    if (o.k !== undefined) assert.ok(LC.validate.validChords(o.k), msg + ': platné akordy ' + JSON.stringify(o.k));
  }
}

/** Pozice akordu v náhodném testu: polovinu případů konec textu nebo za ním (až délka + 4). @param {string} x @param {() => number} rand */
function chordAt(x, rand) {
  const len = Array.from(x).length;
  return rand() < 0.5 ? len + Math.floor(rand() * 5) : Math.floor(rand() * (len + 5));
}

/**
 * Složená úprava pro fuzz akordů: akord za koncem předchozího řádku (délka + 0…4), akord na pozici 0
 * řádku `lid`, pak joinLine. Null, když řádek nemá předchozí řádek ve stejné části.
 * @returns {object[] | null}
 */
function joinWithChords(song, lid, rand, pick) {
  const part = song.p.find((p) => p.r.includes(lid));
  const idx = part ? part.r.indexOf(lid) : -1;
  if (idx < 1) return null;
  const prev = song.r[part.r[idx - 1]];
  const at = Array.from(song.a[prev.m].x).length + Math.floor(rand() * 5);
  return [
    { type: 'setChord', variant: prev.m, at, chord: pick(['Am', 'G', 'C', 'F#m']) },
    { type: 'setChord', variant: song.r[lid].m, at: 0, chord: pick(['Am', 'G', 'C']) },
    { type: 'joinLine', line: lid },
  ];
}

/**
 * Náhodné úpravy jedné strany (jen platné operace). band = i hlasy a Rozhodnuto, chords = i akordy a
 * rozdělení / spojení řádků (jen na vyžádání, ať se náhodné řady starších seedů nemění).
 */
function edit(song, rand, n, who, words = WORDS, band = false, chords = false) {
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const word = () => (words === WORDS ? pick(words) + ' ' + pick(words) : pick(words));
  for (let k = 0; k < n; k++) {
    const lines = M.lineOrder(song);
    if (!lines.length) break;
    const lid = pick(lines);
    const line = song.r[lid];
    const vid = pick(line.v);
    const ops = [
      () => ({ type: 'addVariant', line: lid, x: word() }),
      () => ({ type: 'setText', variant: vid, x: word() }),
      () => ({ type: 'insertLine', part: pick(song.p).i, index: Math.floor(rand() * 4), text: word() }),
      () => ({ type: 'addPart', index: Math.floor(rand() * (song.p.length + 1)), t: pick(['Most', 'Sloka 3', 'Outro']), lines: [word(), word()] }),
      () => ({ type: 'setMain', line: lid, variant: vid }),
      () => ({ type: 'setHeart', variant: vid, h: rand() < 0.8 }),
      () => ({ type: 'setVariantNote', variant: vid, n: word(), b: who }),
      () => ({ type: 'addCombo', lines: [pick(lines), pick(lines), pick(lines)] }),
      () => ({ type: 'setTags', tags: (song.g || []).concat([word()]) }),
      () => ({ type: 'setSongNote', n: (song.n ? song.n + ' ' : '') + word(), b: who }),
      () => ({ type: 'deleteVariant', variant: vid }),
      () => ({ type: 'deleteLine', line: lid }),
      () => ({ type: 'setTitle', t: word() }),
      // Přízvuky (docs/url-format.md kap. 2b): režim, jazyk, ruční počet slabik.
      () => ({ type: 'setStressMode', on: rand() < 0.7 }),
      () => ({ type: 'setSyllableMode', on: rand() < 0.7 }),
      () => ({ type: 'setLanguage', lg: pick(['cs', 'en', 'sk']) }),
      () => ({ type: 'setSyllables', variant: vid, n: rand() < 0.1 ? null : Math.floor(rand() * 12) }),
      // Hlasy a Rozhodnuto (kapela krok b); jen na vyžádání, ať se náhodné řady starších testů nemění.
      ...(band ? [
        () => ({ type: 'setVote', variant: vid, by: who, on: rand() < 0.8 }),
        () => ({ type: 'setVote', variant: vid, by: pick(['JN', 'PM']), on: rand() < 0.8 }),
        () => ({ type: 'setDecided', line: lid, d: rand() < 0.8 }),
      ] : []),
      // Akordy (krok A): i čekající za koncem textu, rozdělení a spojení řádků s akordy.
      ...(chords ? [
        () => ({ type: 'setChord', variant: vid, at: Math.floor(rand() * 16), chord: pick(['Am', 'G', 'C', 'F#m', 'N.C.', '']) }),
        // Často na konci textu a za ním (čekající akordy, at až délka + 4) a na začátku dalšího řádku.
        () => ({ type: 'setChord', variant: vid, at: chordAt(song.a[vid].x, rand), chord: pick(['Am', 'G', 'C', 'F#m', 'N.C.', '']) }),
        () => ({ type: 'setChord', variant: vid, at: chordAt(song.a[vid].x, rand), chord: pick(['Am', 'G', 'C', 'F#m', 'N.C.']) }),
        () => {
          const next = lines[lines.indexOf(lid) + 1];
          return next ? { type: 'setChord', variant: song.r[next].m, at: 0, chord: pick(['Am', 'G', 'C']) } : null;
        },
        () => ({ type: 'transposeChords', n: 1 + Math.floor(rand() * 11) }),
        () => ({ type: 'transposeChords', n: -1, variant: vid }),
        () => ({ type: 'splitLine', line: lid, at: Math.floor(rand() * 12) }),
        () => ({ type: 'joinLine', line: lid }),
        // Složená úprava: akord za koncem předchozího řádku, akord na začátku tohoto, pak spojení řádků.
        () => joinWithChords(song, lid, rand, pick),
      ] : []),
    ];
    let next;
    try {
      const o = pick(ops)();
      if (o) next = (Array.isArray(o) ? o : [o]).reduce((cur, x) => run(cur, x).song, song);
    } catch {
      /* neplatná operace (např. kombinace s jedním řádkem) – přeskočit */
    }
    if (next) {
      chordsValid(next, 'po op');
      song = next;
    }
  }
  if (rand() < 0.5) {
    // Hlasy u srdíček (formát pro kapelu, zatím bez UI).
    const a = { ...song.a };
    for (const v of Object.keys(a)) if (a[v].h && rand() < 0.5) a[v] = { ...a[v], hb: [who] };
    song = { ...song, a };
  }
  return song;
}

test('vlastnosti: nic nezmizí, nová ID bez kolize, platný výsledek, sloučit dvakrát = jednou, spor jen s volbou', () => {
  // Víc případů: MERGE_SEEDS=1-3000 npm test (výchozí 1-300, 1001-1150 a 2001-2150). Seedy nad 1000 přidávají hlasy
  // a Rozhodnuto, nad 2000 i akordy, takže rozsah přes 2000 (např. 1-3000) je zahrne.
  const [from, to] = (process.env.MERGE_SEEDS || '1-300').split('-').map(Number);
  const extra = process.env.MERGE_SEEDS ? [] : [1001, 2001].flatMap((f) => Array.from({ length: 150 }, (_, i) => f + i));
  for (const seed of [...Array.from({ length: to - from + 1 }, (_, i) => from + i), ...extra]) {
    const rand = rng(seed * 7919);
    const { song } = base();
    const band = seed > 1000;
    const chords = seed > 2000;
    const mine = edit(song, rand, 1 + Math.floor(rand() * 20), 'MK', WORDS, band, chords);
    const theirs = edit(song, rand, 1 + Math.floor(rand() * 20), 'TK', WORDS, band, chords);
    const p = Mg.plan(mine, theirs);
    const msg = 'seed ' + seed;
    // Vše + všechny spory na Z odkazu.
    const full = Mg.apply(mine, theirs, all(p), { now: NOW }).song;
    assert.doesNotThrow(() => keepsMine(mine, full), msg);
    freshIds(mine, full);
    assert.doesNotThrow(() => valid(full), msg);
    chordsValid(full, msg);
    const r2 = Mg.plan(full, theirs);
    assert.deepEqual(r2.conflicts, [], msg + ': podruhé žádný spor');
    assert.deepEqual(r2.items.filter((i) => !i.disabled), [], msg + ': podruhé nic nového (kromě položek nad limit)');
    // Idempotence přes apply: druhé sloučení nic nezmění.
    const twice = Mg.apply(full, theirs, all(Mg.plan(full, theirs)), { now: NOW }).song;
    assert.equal(C.stringify(twice), C.stringify(full), msg);
    // Vše bez sporů: hlavní volby a název zůstávají moje, zbydou jen spory.
    const keep = Mg.apply(mine, theirs, { items: p.items.map((i) => i.id) }, { now: NOW }).song;
    for (const l of Object.keys(mine.r)) assert.equal(keep.r[l].m, mine.r[l].m, msg + ': spor bez volby');
    for (const v of Object.keys(mine.a)) {
      // Platný ruční počet slabik zůstává můj; neplatný (jiný text) může nahradit položka z odkazu.
      if (LC.stress.manualCount(mine.a[v], mine.st === 1) !== null) assert.deepEqual(keep.a[v].sy, mine.a[v].sy, msg + ': počet slabik bez volby');
    }
    assert.equal(keep.t, mine.t, msg);
    assert.equal(keep.st, mine.st, msg + ': režim důrazu bez volby');
    assert.equal(keep.lg, mine.lg, msg + ': jazyk bez volby');
    keepsMine(mine, keep);
    valid(keep);
    const rest = Mg.plan(keep, theirs);
    assert.deepEqual(rest.items.filter((i) => !i.disabled), [], msg + ': zbydou jen spory');
    // Náhodný výběr: pořád platné a nic mého nechybí.
    const someItems = p.items.filter(() => rand() < 0.5).map((i) => i.id);
    const someTake = p.conflicts.filter(() => rand() < 0.5).map((c) => c.id);
    const part = Mg.apply(mine, theirs, { items: someItems, take: someTake }, { now: NOW });
    keepsMine(mine, part.song);
    freshIds(mine, part.song);
    valid(part.song);
    assert.equal(part.changed, Mg.changes(p, someItems, someTake), msg);
  }
});

test('vlastnosti: verše jen a/b/c (kolize id i textů) → po sloučení se žádná část nenabídne znovu', () => {
  // Řádky a znění se při verších jen z a/b/c párují nejednoznačně (ty kontroluje test výš s pestřejšími
  // verši); tady jde o párování částí. Ani to není úplné: v MERGE_ABC_SEEDS=1-5000 zbývají 3 případy
  // (první 2206), kde stejný název i stejné id vedou k různým částem.
  const [from, to] = (process.env.MERGE_ABC_SEEDS || '1-400').split('-').map(Number);
  for (let seed = from; seed <= to; seed++) {
    const rand = rng(seed * 104729);
    const { song } = fromText('a\nb\nc\n\na\nb', 'abc');
    const mine = edit(song, rand, 1 + Math.floor(rand() * 20), 'MK', ['a', 'b', 'c']);
    const theirs = edit(song, rand, 1 + Math.floor(rand() * 20), 'TK', ['a', 'b', 'c']);
    const msg = 'seed ' + seed;
    const full = Mg.apply(mine, theirs, all(Mg.plan(mine, theirs)), { now: NOW }).song;
    assert.doesNotThrow(() => keepsMine(mine, full), msg);
    assert.doesNotThrow(() => valid(full), msg);
    assert.deepEqual(Mg.plan(full, theirs).items.filter((i) => i.kind === 'part').map((i) => i.label), [], msg);
  }
});

test('vlastnosti: ping-pong (A←B, B←A, 3 kola všeho) → oběma směry nic nového', () => {
  const [from, to] = (process.env.MERGE_SEEDS || '1-200').split('-').map(Number);
  for (let seed = from; seed <= to; seed++) {
    const rand = rng(seed * 6007);
    const { song } = base();
    let a = edit(song, rand, 1 + Math.floor(rand() * 20), 'MK');
    let b = edit(song, rand, 1 + Math.floor(rand() * 20), 'TK');
    const msg = 'seed ' + seed;
    for (let k = 0; k < 3; k++) {
      a = Mg.apply(a, b, all(Mg.plan(a, b)), { now: NOW }).song;
      b = Mg.apply(b, a, all(Mg.plan(b, a)), { now: NOW }).song;
    }
    valid(a);
    valid(b);
    assert.deepEqual(Mg.plan(a, b).items.filter((i) => !i.disabled).map((i) => i.label), [], msg + ': A←B');
    assert.deepEqual(Mg.plan(b, a).items.filter((i) => !i.disabled).map((i) => i.label), [], msg + ': B←A');
  }
});

test('čistá funkce: vstupy se nemění', () => {
  const { song, lines } = base();
  const theirs = run(song, { type: 'addVariant', line: lines[0], x: 'nové' }).song;
  const a = JSON.stringify(song);
  const b = JSON.stringify(theirs);
  Mg.apply(song, theirs, all(Mg.plan(song, theirs)), { now: NOW });
  assert.equal(JSON.stringify(song), a);
  assert.equal(JSON.stringify(theirs), b);
});

// ---------- sloučení při synchronizaci (forSync) ----------

test('grows: přídavky ano; přepis, smazání, přesun, hlavní volba, název, odebrané srdíčko ne', () => {
  const { song, lines } = base();
  const v0 = song.r[lines[0]].m;
  const ok = [
    { type: 'addVariant', line: lines[0], x: 'nové' },
    { type: 'insertLine', part: song.p[0].i, index: 1, text: 'nový řádek' },
    { type: 'addPart', index: 2, t: 'Most', lines: ['a'] },
    { type: 'setHeart', variant: v0, h: true },
    { type: 'setVariantNote', variant: v0, n: 'pozn', b: 'TK' },
    { type: 'setTags', tags: ['folk'] },
    { type: 'setSongNote', n: 'vzkaz', b: 'TK' },
  ];
  for (const o of ok) assert.ok(Mg.grows(song, run(song, o).song), o.type);
  const hearted = run(song, { type: 'setHeart', variant: v0, h: true }).song;
  const noted = run(song, { type: 'setSongNote', n: 'vzkaz', b: 'TK' }).song;
  const two = run(song, { type: 'addVariant', line: lines[0], x: 'druhé' }).song;
  const bad = [
    [song, { type: 'setText', variant: v0, x: 'jinak' }],
    [song, { type: 'deleteLine', line: lines[1] }],
    [song, { type: 'setTitle', t: 'Jiný' }],
    [two, { type: 'setMain', line: lines[0], variant: two.r[lines[0]].v[1] }],
    [hearted, { type: 'setHeart', variant: v0, h: false }],
    [noted, { type: 'setSongNote', n: 'jiný vzkaz', b: 'TK' }],
    [noted, { type: 'setSongNote', n: 'vzkaz a dál', b: 'JN' }],
  ];
  for (const [b, o] of bad) assert.ok(!Mg.grows(b, run(b, o).song), o.type);
  assert.ok(Mg.grows(noted, run(noted, { type: 'setSongNote', n: 'vzkaz a dál', b: 'TK' }).song), 'poznámka prodloužená na konci');
  // Přesun řádku do jiné části a prohození pořadí řádků.
  const moved = JSON.parse(JSON.stringify(song));
  moved.p[0].r = moved.p[0].r.filter((l) => l !== lines[2]);
  moved.p[1].r.unshift(lines[2]);
  assert.ok(!Mg.grows(song, moved), 'přesun řádku do jiné části');
  const swapped = JSON.parse(JSON.stringify(song));
  swapped.p[0].r = [swapped.p[0].r[1], swapped.p[0].r[0], ...swapped.p[0].r.slice(2)];
  assert.ok(!Mg.grows(song, swapped), 'jiné pořadí řádků');
});

test('forSync: přídavky obou stran se sloučí (verze z repu i s ID zůstává), nové řádky se stejným id se nespárují', () => {
  const { song } = base();
  const mine = run(song, { type: 'insertLine', part: song.p[0].i, index: 1, text: 'můj řádek' }).song;
  const theirs = run(song, { type: 'insertLine', part: song.p[0].i, index: 1, text: 'jejich řádek' }).song;
  assert.equal(mine.p[0].r[1], theirs.p[0].r[1], 'stejné id nového řádku na obou stranách');
  const out = Mg.forSync(song, mine, theirs, { now: NOW });
  assert.equal(out.reason, '');
  valid(out.song);
  keepsMine(theirs, out.song);
  const order = M.lineOrder(out.song).map((l) => out.song.a[out.song.r[l].m].x);
  assert.deepEqual(order.slice(0, 4), ['Ulice prázdné jsou', 'můj řádek', 'jejich řádek', 'Ještě je tma nad střechami']);
  // Znovu = nic nového (podruhé se sloučená verze s místní ani s verzí z repu neliší).
  assert.ok(Mg.plan(out.song, mine).empty);
  assert.ok(Mg.plan(out.song, theirs).empty);
});

test('forSync: důvody, proč nesloučit', () => {
  const { song, lines } = base();
  const add = run(song, { type: 'addVariant', line: lines[0], x: 'přídavek' }).song;
  assert.equal(Mg.forSync(song, run(song, { type: 'setTitle', t: 'Jiný' }).song, add).reason, 'changed');
  assert.equal(Mg.forSync(song, add, run(song, { type: 'deleteLine', line: lines[1] }).song).reason, 'changed');
  const nl = run(song, { type: 'insertLine', part: song.p[0].i, index: 0, text: 'nový' }).song;
  const lid = nl.p[0].r[0];
  const two = run(nl, { type: 'addVariant', line: lid, x: 'jiný' }).song;
  const other = run(two, { type: 'setMain', line: lid, variant: two.r[lid].v[1] }).song;
  assert.equal(Mg.forSync(song, other, two).reason, 'conflict');
  assert.equal(Mg.forSync(song, add, add).reason, '');
});

// ---------- přízvuky: režim důrazu, jazyk, ruční počet slabik (docs/url-format.md kap. 2b) ----------

test('přízvuky ve sloučení odkazu: spor režimu a jazyka (výchozí Moje), počet slabik jako položka nebo spor', () => {
  const { song, lines } = base();
  const v0 = song.r[lines[0]].m;
  const v1 = song.r[lines[1]].m;
  const mine = chain(song, [{ type: 'setSyllables', variant: v1, n: 8 }]).song;
  const theirs = chain(song, [
    { type: 'setStressMode', on: true },
    { type: 'setLanguage', lg: 'en' },
    { type: 'setSyllables', variant: v0, n: 5 },
    { type: 'setSyllables', variant: v1, n: 9 },
  ]).song;
  const p = Mg.plan(mine, theirs);
  assert.deepEqual(p.conflicts.map((c) => [c.id, c.kind, c.mine, c.theirs]), [
    ['sy:' + v1, 'syllables', '8 slabik', '9 slabik'],
    ['st', 'stress', 'vypnuté', 'zapnuté'],
    ['lg', 'lang', 'čeština', 'angličtina'],
  ]);
  assert.match(p.conflicts[0].legend, /řádek 2 · počet slabik u „Ještě je tma nad střechami“/);
  assert.equal(p.lineConflicts, 0);
  assert.deepEqual(p.items.map((i) => [i.id, i.kind, i.label]), [['sy:' + v0, 'syllables', 'Počet slabik 5 u „Ulice prázdné jsou“']]);
  // Výchozí volba: moje režim, jazyk i počet; položka přidá počet, kde jsem žádný neměl.
  const keep = Mg.apply(mine, theirs, { items: ['sy:' + v0] }, { now: NOW }).song;
  assert.equal(keep.st, undefined);
  assert.equal(keep.lg, undefined);
  assert.deepEqual(keep.a[v1].sy, mine.a[v1].sy);
  assert.deepEqual(keep.a[v0].sy, theirs.a[v0].sy);
  valid(keep);
  // Z odkazu: všechno jejich.
  const take = Mg.apply(mine, theirs, all(p), { now: NOW }).song;
  assert.equal(take.st, 1);
  assert.equal(take.lg, 'en');
  assert.deepEqual(take.a[v1].sy, theirs.a[v1].sy);
  valid(take);
  assert.ok(Mg.plan(take, theirs).empty, 'podruhé nic');
  // Zpátky na výchozí hodnoty (vypnuto, čeština) z odkazu.
  const back = Mg.apply(take, song, { take: ['st', 'lg'] }, { now: NOW }).song;
  assert.equal(back.st, undefined);
  assert.equal(back.lg, undefined);
  // Neplatná oprava (otisk jiného textu) se nepočítá: jejich se nabídne, neplatná jejich se ignoruje.
  const stale = { ...mine, a: { ...mine.a, [v1]: { ...mine.a[v1], sy: [8, 'zzz'] } } };
  assert.deepEqual(Mg.plan(stale, theirs).items.map((i) => i.id), ['sy:' + v0, 'sy:' + v1]);
  const theirsStale = { ...theirs, a: { ...theirs.a, [v0]: { ...theirs.a[v0], sy: [5, 'zzz'] } } };
  assert.ok(!Mg.plan(mine, theirsStale).items.some((i) => i.kind === 'syllables'));
});

test('počet slabik u řádků (sy písně) ve sloučení odkazu: spor (výchozí Moje), Z odkazu převezme zapnuto i vypnuto', () => {
  const { song } = base();
  const on = run(song, { type: 'setSyllableMode', on: true }).song;
  assert.equal(on.sy, 1);
  let p = Mg.plan(song, on);
  assert.deepEqual(p.conflicts.map((c) => [c.id, c.kind, c.legend, c.mine, c.theirs]), [['sy', 'syllables', 'Počet slabik u řádků', 'vypnutý', 'zapnutý']]);
  assert.deepEqual(p.items, []);
  assert.equal(Mg.apply(song, on, {}, { now: NOW }).song.sy, undefined, 'výchozí Moje');
  const take = Mg.apply(song, on, { take: ['sy'] }, { now: NOW }).song;
  assert.equal(take.sy, 1);
  valid(take);
  assert.ok(Mg.plan(take, on).empty, 'podruhé nic');
  p = Mg.plan(on, song);
  assert.deepEqual(p.conflicts.map((c) => [c.id, c.mine, c.theirs]), [['sy', 'zapnutý', 'vypnutý']]);
  assert.equal(Mg.apply(on, song, { take: ['sy'] }, { now: NOW }).song.sy, undefined);
  assert.equal(Mg.apply(on, song, {}, { now: NOW }).song.sy, 1);
  // Stejné nastavení na obou stranách = žádný spor.
  assert.ok(Mg.plan(on, on).empty);
});

test('počet slabik u řádků (sy písně) v synchronizaci (forSync): změna na jedné straně se přijme, grows ho neposuzuje', () => {
  const { song } = base();
  const line = { type: 'insertLine', part: song.p[0].i, index: 1, text: 'jejich řádek' };
  const theirs = run(song, line).song;
  const on = run(song, { type: 'setSyllableMode', on: true }).song;
  // zapnuto jen u mě + řádek u nich = sloučeno se zapnutým; i obráceně
  let out = Mg.forSync(song, on, theirs, { now: NOW });
  assert.equal(out.reason, '');
  assert.equal(out.song.sy, 1);
  assert.ok(M.lineOrder(out.song).some((l) => out.song.a[out.song.r[l].m].x === 'jejich řádek'));
  valid(out.song);
  out = Mg.forSync(song, theirs, on, { now: NOW });
  assert.equal(out.reason, '');
  assert.equal(out.song.sy, 1);
  // vypnutí na jedné straně (base zapnutá) se přijme
  out = Mg.forSync(on, run(on, line).song, run(on, { type: 'setSyllableMode', on: false }).song, { now: NOW });
  assert.equal(out.reason, '');
  assert.equal(out.song.sy, undefined);
  // obě strany stejně = taky
  assert.equal(Mg.forSync(song, on, run(on, line).song).song.sy, 1);
  assert.ok(Mg.grows(song, on));
  assert.ok(Mg.grows(on, song));
});

test('přízvuky v synchronizaci (forSync): režim na jedné straně se přijme, dva jazyky = spor, nový počet = přídavek', () => {
  const { song, lines } = base();
  const v0 = song.r[lines[0]].m;
  const line = { type: 'insertLine', part: song.p[0].i, index: 1, text: 'jejich řádek' };
  const theirs = run(song, line).song;
  // režim důrazu zapnutý jen u mě + přidaný řádek u nich = sloučeno se zapnutým režimem
  let out = Mg.forSync(song, run(song, { type: 'setStressMode', on: true }).song, theirs, { now: NOW });
  assert.equal(out.reason, '');
  assert.equal(out.song.st, 1);
  assert.ok(M.lineOrder(out.song).some((l) => out.song.a[out.song.r[l].m].x === 'jejich řádek'));
  valid(out.song);
  // vypnutí u nich (base zapnutá) se přijme taky
  const on = run(song, { type: 'setStressMode', on: true }).song;
  out = Mg.forSync(on, run(on, line).song, run(on, { type: 'setStressMode', on: false }).song, { now: NOW });
  assert.equal(out.reason, '');
  assert.equal(out.song.st, undefined);
  // jazyk: jedna strana = přijmout, obě stejně = taky, dva různé = spor (kopie)
  out = Mg.forSync(song, run(song, { type: 'setLanguage', lg: 'en' }).song, theirs, { now: NOW });
  assert.equal(out.song.lg, 'en');
  const en = run(song, { type: 'setLanguage', lg: 'en' }).song;
  assert.equal(Mg.forSync(song, en, run(en, line).song).reason, '');
  assert.equal(Mg.forSync(song, en, run(song, { type: 'setLanguage', lg: 'sk' }).song).reason, 'conflict');
  // ruční počet slabik: přidaný = sloučeno; změněný nebo odebraný = kopie; dva různé nové = spor
  const sy = run(song, { type: 'setSyllables', variant: v0, n: 5 }).song;
  out = Mg.forSync(song, sy, theirs, { now: NOW });
  assert.equal(out.reason, '');
  assert.deepEqual(out.song.a[v0].sy, sy.a[v0].sy);
  assert.equal(Mg.forSync(sy, run(sy, { type: 'setSyllables', variant: v0, n: 6 }).song, run(sy, line).song).reason, 'changed');
  assert.equal(Mg.forSync(sy, run(sy, { type: 'setSyllables', variant: v0, n: null }).song, run(sy, line).song).reason, 'changed');
  assert.equal(Mg.forSync(song, sy, run(song, { type: 'setSyllables', variant: v0, n: 6 }).song).reason, 'conflict');
  assert.equal(Mg.forSync(song, sy, sy).reason, '');
  // přepnutý důraz v textu = změna textu = kopie
  const st = run(song, { type: 'setStressMode', on: true }).song;
  assert.equal(Mg.forSync(st, run(st, { type: 'toggleStress', variant: v0, at: 0 }).song, run(st, line).song).reason, 'changed');
  // grows: nový počet ano, změna ne; režim a jazyk grows neposuzuje (dorovná je forSync)
  assert.ok(Mg.grows(song, sy));
  assert.ok(!Mg.grows(sy, run(sy, { type: 'setSyllables', variant: v0, n: 6 }).song));
  assert.ok(Mg.grows(song, en));
});

// ---------- hlasy a Rozhodnuto (kapela krok b) ----------

test('Rozhodnuto ve sloučení odkazu: položka při stejné hlavní volbě, odškrtnutá d nepřenese; spor nese u spoluautora rozhodnuto', () => {
  const { song, lines } = base();
  const l0 = lines[0];
  const theirs = run(song, { type: 'setDecided', line: l0, d: true }).song;
  const p = Mg.plan(song, theirs);
  assert.deepEqual(p.items.map((i) => [i.id, i.kind, i.label]), [['d:' + l0, 'decided', 'Rozhodnuto u „Ulice prázdné jsou“']]);
  assert.equal(Mg.apply(song, theirs, all(p), { now: NOW }).song.r[l0].d, 1);
  assert.equal('d' in Mg.apply(song, theirs, { items: [] }, { now: NOW }).song.r[l0], false);
  assert.equal(Mg.plan(Mg.apply(song, theirs, all(p), { now: NOW }).song, theirs).empty, true);
  // Jejich jiná hlavní volba + rozhodnuto: spor, Z odkazu převezme i d, Moje ne.
  const res = run(song, { type: 'addVariant', line: l0, x: 'Ulice jsou prázdné' });
  let other = run(res.song, { type: 'setMain', line: l0, variant: res.created[0] }).song;
  other = run(other, { type: 'setDecided', line: l0, d: true }).song;
  const q = Mg.plan(song, other);
  assert.equal(q.conflicts.length, 1);
  assert.equal(q.conflicts[0].theirsDecided, true);
  assert.equal(q.items.some((i) => i.kind === 'decided'), false);
  const take = Mg.apply(song, other, { items: [], take: [q.conflicts[0].id] }, { now: NOW }).song;
  assert.equal(take.r[l0].d, 1);
  const keep = Mg.apply(song, other, { items: q.items.map((i) => i.id) }, { now: NOW }).song;
  assert.equal('d' in keep.r[l0], false);
  valid(take);
});

test('hlasy přes setVote ve sloučení: jejich hlas přibude, odebraný hlas se odkazem nepřenese', () => {
  const { song, lines } = base();
  const v = song.r[lines[0]].m;
  const both = chain(song, [{ type: 'setVote', variant: v, by: 'TK', on: true }, { type: 'setVote', variant: v, by: 'JN', on: true }]).song;
  const theirs = run(both, { type: 'setVote', variant: v, by: 'TK', on: false }).song;
  assert.equal(Mg.plan(both, theirs).empty, true, 'JN vzala hlas zpět jinde, u mě zůstane');
  const p = Mg.plan(theirs, both);
  assert.equal(p.items[0].label, 'Hlas od TK u „Ulice prázdné jsou“');
  assert.deepEqual(Mg.apply(theirs, both, all(p), { now: NOW }).song.a[v].hb, ['JN', 'TK']);
});

test('forSync: přidané hlasy a nové Rozhodnuto se sloučí, odebraný hlas nebo zrušené Rozhodnuto = kopie', () => {
  const { song, lines } = base();
  const v0 = song.r[lines[0]].m;
  const v1 = song.r[lines[1]].m;
  const b = run(song, { type: 'setVote', variant: v0, by: 'JN', on: true }).song;
  const mine = chain(b, [{ type: 'setVote', variant: v0, by: 'TK', on: true }, { type: 'setDecided', line: lines[2], d: true }]).song;
  const theirs = chain(b, [{ type: 'setVote', variant: v1, by: 'PM', on: true }, { type: 'setDecided', line: lines[0], d: true }]).song;
  assert.ok(Mg.grows(b, mine));
  const out = Mg.forSync(b, mine, theirs, { now: NOW });
  assert.equal(out.reason, '');
  assert.deepEqual(out.song.a[v0].hb, ['JN', 'TK']);
  assert.deepEqual(out.song.a[v1].hb, ['PM']);
  assert.equal(out.song.r[lines[0]].d, 1);
  assert.equal(out.song.r[lines[2]].d, 1);
  valid(out.song);
  const decided = run(b, { type: 'setDecided', line: lines[0], d: true }).song;
  assert.ok(!Mg.grows(decided, run(decided, { type: 'setDecided', line: lines[0], d: false }).song), 'zrušené Rozhodnuto');
  assert.equal(Mg.forSync(b, run(b, { type: 'setVote', variant: v0, by: 'JN', on: false }).song, theirs).reason, 'changed');
});

test('noteParts: každý podepsaný odstavec je komentář se svým autorem, text bez podpisů se nemění', () => {
  const parts = LC.merge.noteParts;
  assert.deepEqual(parts('To není špatné\n\nJAS: Ještě druhou sloku', 'FŠ'), [{ by: 'FŠ', text: 'To není špatné' }, { by: 'JAS', text: 'Ještě druhou sloku' }]);
  assert.deepEqual(parts('jedna\n\nTK: dva\n\ntři\n\nTK: čtyři', undefined), [{ by: undefined, text: 'jedna' }, { by: 'TK', text: 'dva\n\ntři\n\nčtyři' }]);
  assert.deepEqual(parts(' a\n\n\nb ', 'TK'), [{ by: 'TK', text: ' a\n\n\nb ' }]);
  assert.deepEqual(parts('Refrén: zopakovat\n\nPozn: capo', 'TK'), [{ by: 'TK', text: 'Refrén: zopakovat\n\nPozn: capo' }]);
  // Poznámka složená sloučením se rozdělí zpátky na oba autory.
  const m = LC.merge.mergeNote('moje', 'TK', 'jejich', 'JN');
  assert.ok(m);
  assert.deepEqual(parts(m.n, m.nb), [{ by: 'TK', text: 'moje' }, { by: 'JN', text: 'jejich' }]);
});
