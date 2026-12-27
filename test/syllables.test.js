'use strict';
// Přízvuky krok A: počet slabik (tech. poznámka přízvuků kap. 3, 4.1, 4.3).
const test = require('node:test');
const assert = require('node:assert/strict');
const { LC } = require('./helpers.js');

const Y = LC.syllables;
const n = (x, opts) => Y.count(x, opts).n;

test('čeština: tabulka z tech. poznámky 4.1', () => {
  const table = {
    vlk: 1, Vltava: 3, krk: 1, smrt: 1, bratr: 2, Petr: 2, jablko: 3, zrnko: 2, rtuť: 1, rty: 1, lhát: 1,
    nauka: 3, neumím: 3, neuron: 2, pouze: 2, pouť: 1, poučit: 3, doučit: 3, auto: 2, euro: 2,
    Marie: 3, rádio: 3, zoo: 2, 'v lese': 2, 's tebou': 2, sedm: 2, osm: 2, '2+1': 3,
    hey: 1, okay: 2, show: 1, 'No, tak jo…': 3, 'černo-bílý': 4, "nemoh'": 2, '': 0, '…': 0,
  };
  for (const [x, want] of Object.entries(table)) assert.equal(n(x), want, x);
});

test('čeština: výjimky – předpony, cizí eu, -eum/-eus, slabikotvorné r/l, m v sedm/osm', () => {
  const table = {
    // hranice předpon (ne-, na-, za- vždy; po-, do-, pro- jen před kmeny ze seznamu)
    neuvěřitelný: 6, neustále: 4, neurčitý: 4, neutratil: 4, naučit: 3, zaujmout: 3, zauzlit: 3,
    nenaučíš: 4, ponaučení: 5, použít: 3, poukázat: 4, proukázat: 4, pousmát: 3, doučovat: 4,
    pouto: 2, pouhý: 2, poušť: 1, proud: 1, doupě: 2, pouliční: 3, zoufalý: 3, sauna: 2, pauza: 2,
    neumím: 3, nauka: 3, poučil: 3,
    // eu/au/ou jedna slabika i v cizích slovech (neuron = 2)
    neuron: 2, neurony: 3, neuróza: 3, neurolog: 3, neutrální: 3, neutralita: 4, neutron: 2,
    pneumatika: 4, euro: 2, Evropa: 3,
    // -eum/-eus (latinská koncovka, e-u zvlášť); jednoslabičné Zeus ne
    muzeum: 3, lyceum: 3, jubileum: 4, mauzoleum: 4, mausoleum: 4, Orfeus: 3, Prometheus: 4, Zeus: 1,
    // slabikotvorné r/l
    zmrzl: 2, čtvrt: 1, Brno: 2, Plzeň: 2, hrdlo: 2, mysl: 2, nesl: 2, lstivý: 2, srdce: 2, prst: 1,
    vlna: 2, trh: 1, mrtvý: 2, čtrnáct: 2, krb: 1, brr: 1, Karel: 2, perla: 2,
    // sedm/osm (sedmnáct = 3, se-dm-náct)
    sedmnáct: 3, osmnáct: 3, osmdesát: 4, sedmdesát: 4, sedmička: 3, osmý: 2,
  };
  for (const [x, want] of Object.entries(table)) assert.equal(n(x), want, x);
});

test('dělení na slabiky: úseky pokrývají slovo, jádro je uvnitř; slovo bez jádra nemá slabiku', () => {
  const split = (w) => {
    const ch = Array.from(w);
    return Y.spans(w).map((s) => ch.slice(s.from, s.to).join('')).join('-');
  };
  assert.equal(split('Praha'), 'Pra-ha');
  assert.equal(split('Vltava'), 'Vl-ta-va');
  assert.equal(split('jablko'), 'ja-bl-ko');
  assert.equal(split('neumím'), 'ne-u-mím');
  assert.equal(split('nenaučíš'), 'ne-na-u-číš');
  assert.equal(split('neuron'), 'neu-ron');
  assert.equal(split('muzeum'), 'mu-ze-um');
  assert.equal(split('moucha'), 'mou-cha');
  assert.equal(split('sedmnáct'), 'se-dm-náct');
  assert.deepEqual(Y.spans('v'), []);
  assert.deepEqual(Y.spans('DJ'), []);
  for (const w of ['nejneuvěřitelnější', 'zmrzlý', 'čtvrtek', "nemoh'", 'ÁÉÍ', 'auto']) {
    const sp = Y.spans(w);
    const len = Array.from(w).length;
    assert.equal(sp[0].from, 0, w);
    assert.equal(sp[sp.length - 1].to, len, w);
    for (let i = 0; i < sp.length; i++) {
      assert.ok(sp[i].from <= sp[i].n0 && sp[i].n0 < sp[i].n1 && sp[i].n1 <= sp[i].to, w);
      if (i) assert.equal(sp[i].from, sp[i - 1].to, w);
    }
  }
});

test('číslovky slovy a nejistý počet; zkratky hláskováním', () => {
  assert.equal(Y.numberWords(0), 'nula');
  assert.equal(Y.numberWords(17), 'sedmnáct');
  assert.equal(Y.numberWords(21), 'dvacet jedna');
  assert.equal(Y.numberWords(100), 'sto');
  assert.equal(Y.numberWords(245), 'dvě stě čtyřicet pět');
  assert.equal(Y.numberWords(1989), 'tisíc devět set osmdesát devět');
  assert.equal(Y.numberWords(10000), null);
  assert.equal(Y.numberWords(21, 'en'), 'twenty one');
  const table = { 1: 2, 2: 1, 3: 1, 4: 2, 7: 2, 11: 3, 17: 3, 19: 4, 21: 4, 100: 1, 1989: 11 };
  for (const [x, want] of Object.entries(table)) {
    const c = Y.count(x);
    assert.equal(c.n, want, x);
    assert.equal(c.sure, false, x + ' je nejisté');
    assert.equal(c.words[0].how, 'number');
  }
  assert.equal(n('12345'), 7, 'nad 9999 po číslicích: jed-na dva tři čty-ři pět');
  // zkratky mimo hvězdičky: 2–3 velká písmena bez samohlásky
  assert.equal(n('TV'), 2);
  assert.equal(n('ČR'), 2);
  assert.equal(n('ČSR'), 3);
  assert.equal(n('WC'), 2);
  assert.equal(Y.count('TV').sure, false);
  assert.equal(n('VLK'), 1, 'slabikotvorné L uprostřed = slovo');
  assert.equal(n('KRK'), 1);
  assert.equal(n('LÁSKA'), 2, 'delší verzálky se čtou jako slovo');
  assert.equal(n('K lesu'), 2, 'neslabičná předložka verzálkou se nehláskuje');
  assert.equal(Y.count('K lesu').sure, true);
  assert.equal(Y.count('hm').sure, false, 'citoslovce bez jádra');
});

test('režim důrazu: značky se nepočítají, *…* jako zkratka (DJ, OK, USA hláskováním, NATO jako slovo)', () => {
  const st = { st: true };
  assert.equal(n('PRAha +Ano', st), 4);
  assert.equal(n('*DJ* hraje', st), 4);
  assert.equal(n('*OK*', st), 2);
  assert.equal(n('*USA*', st), 3);
  assert.equal(n('*NATO*', st), 2);
  assert.equal(Y.count('*NATO*', st).sure, false);
  assert.equal(n('\\+Ano \\* \\\\', st), 2);
  assert.equal(n('*DJ*ka', st), 3, 'hranice doslovného úseku dělí slovo');
  // vypnutý režim: vše doslovně (UX 12 #34: „PRAha +Ano *DJ*“)
  assert.equal(n('PRAha +Ano *DJ*'), 6);
  assert.equal(n('PRAha +Ano *DJ*', st), 6);
});

test('angličtina: heuristika bez slovníku, aspoň 85 % slov', () => {
  const W = {
    table: 2, fire: 1, beautiful: 3, loved: 1, wanted: 2, boxes: 2, idea: 3, yes: 1, you: 1, love: 1, heart: 1,
    night: 1, light: 1, little: 2, river: 2, water: 2, dancing: 2, dreaming: 2, going: 2, feeling: 2, tonight: 2,
    together: 3, remember: 3, forever: 3, happy: 2, sunshine: 2, places: 2, makes: 1, lonely: 2, homeless: 2,
    hopeful: 2, believe: 2, radio: 3, lion: 2, nation: 2, special: 2, crazy: 2, lady: 2, baby: 2, moon: 1, blue: 1,
    true: 1, said: 1, eyes: 1, home: 1, time: 1, alone: 2, awake: 2, someday: 2, maybe: 2, every: 2, family: 3,
    music: 2, silence: 2, simple: 2, people: 2, tables: 2, danced: 1, kissed: 1, ended: 2, quiet: 2, queen: 1,
    hello: 2, world: 1, girl: 1, smile: 1, while: 1, rhythm: 2, singing: 2, story: 2, cities: 2, whispered: 2,
    wonderful: 3, yellow: 2, player: 2, saying: 2, seeing: 2, poetry: 3, shadow: 2, window: 2, broken: 2, open: 2,
    golden: 2, question: 2, tired: 1, "don't": 1, "I'm": 1, "we're": 1, somebody: 3, morning: 2, evening: 2,
    sorrow: 2, darling: 2, freedom: 2, desire: 2, dreams: 1, sleeping: 2, everything: 3, again: 2, away: 2,
  };
  const bad = [];
  for (const [w, want] of Object.entries(W)) if (n(w, { lg: 'en' }) !== want) bad.push(`${w}: ${n(w, { lg: 'en' })} ≠ ${want}`);
  const ok = 1 - bad.length / Object.keys(W).length;
  assert.ok(ok >= 0.85, `přesnost ${(ok * 100).toFixed(1)} %: ${bad.join(', ')}`);
  assert.equal(n('Hold me close tonight', { lg: 'en' }), 5);
  assert.equal(Y.count('Hold me close tonight', { lg: 'en' }).sure, true);
  assert.equal(n('in 1999', { lg: 'en' }), 1 + 9, 'one thou-sand nine hun-dred nine-ty nine');
});

test('jiný jazyk: skupiny samohlásek a vždy nejisté; slovenština s ŕ/ĺ a ia/ie/iu', () => {
  const c = Y.count('Guten Morgen', { lg: 'de' });
  assert.equal(c.n, 4);
  assert.equal(c.sure, false);
  assert.equal(n('vŕba', { lg: 'sk' }), 2);
  assert.equal(n('viera', { lg: 'sk' }), 2);
  assert.equal(n('vlk', { lg: 'sk' }), 1);
});

test('cache: stejný text a jazyk = stejný výsledek, jiný jazyk nebo režim zvlášť', () => {
  Y.clearCache();
  const a = Y.count('Ráno svítá nad městem');
  assert.equal(Y.count('Ráno svítá nad městem'), a);
  assert.notEqual(Y.count('Ráno svítá nad městem', { lg: 'en' }), a);
  assert.notEqual(Y.count('Ráno svítá nad městem', { st: true }), a);
  const long = 'a'.repeat(1000);
  for (let i = 0; i * 1000 < Y.CACHE_CHARS + 5000; i++) Y.count(long + i);
  assert.ok(Y.cacheStats().chars <= Y.CACHE_CHARS, 'cache hlídá součet délek klíčů');
  assert.ok(Y.cacheStats().size < 1000);
  assert.equal(Y.count('řádek 1').n, 4, 'po přetečení cache počítá dál správně');
});
