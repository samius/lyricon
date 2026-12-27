// @ts-check
// Ukázková píseň: rozepsaná „pracovní verze“ české hymny (původní text J. K. Tyl, hudba F. Škroup –
// volné dílo). Ukazuje varianty, srdíčka s hlasy dvou spoluautorů, pojmenované kombinace, poznámky
// k variantám i k písni.
// Skládá se stejnými operacemi jako úpravy v editoru, takže je vždy platná.
(function (LC) {
  'use strict';

  const TITLE = 'Marešův song';
  const TAGS = ['hymna', 'rozepsáno'];
  const PART = 'Sloka';
  const NOTE = 'text J. K. Tyl, hudba F. Škroup, volné dílo';

  // Celý text na jednom místě: řádek = [hlavní znění, ...varianty]. Kombinace, srdíčka a poznámka
  // níž odkazují na řádky a varianty jen čísly, takže změna znění je úprava jednoho řetězce.
  const LINES = [
    /* 1 */ ['Kde domov můj,', 'Kde domov mám,'],
    /* 2 */ ['kde domov můj?', 'to nevím sám.', 'Nepovím vám.', 'Snad někde tam.', 'to dobře znám.'],
    /* 3 */ ['Voda hučí po lučinách,', 'Tam za vodou, za lučinou,', 'vybaven jsa mapou starou,', 'Sbalím batoh se svačinou,', 'Kdybych věděl, kde se skrývá,'],
    /* 4 */ ['bory šumí po skalinách,', 'sbalím batoh se svačinou,', 'vydám se tam přímou čarou.', 'vydám se tam za rodinou.', 'sotva bych se tázal zpěvem.'],
    /* 5 */ ['V sadě skví se jara květ,', 'Vidím známý hlohu květ,', 'Takových míst máme dost,', 'Kde však mám své bydliště,'],
    /* 6 */ ['zemský ráj to na pohled!', 'tudy už jsem jednou šel!', 'jsem na místě, odkud jsem vyšel!', 'chtělo by to přesnější popis.', 'zjistím zítra na poště.'],
    /* 7 */ ['A to je ta krásná země,', 'A tu cosi svitlo ve mně,'],
    /* 8 */ ['země česká, domov můj!', 'Vždyť je to můj vlastní dům!'],
    /* 9 */ ['Země česká, domov můj!'],
  ];

  /**
   * Kombinace: m = { číslo řádku (od 1): index varianty (0 = hlavní znění) }, hb = hlasy u srdíčka.
   * @type {{ t: string, m: Record<number, number>, hb?: string[], open?: boolean }[]}
   */
  const COMBOS = [
    { t: 'Originál (J. K. Tyl, 1834)', m: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0 } },
    { t: 'Pracovní verze', m: { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1, 7: 1, 8: 1 }, hb: ['JKT'], open: true },
    { t: 'S mapou', m: { 3: 2, 4: 2 } },
    { t: 'Kartografická', m: { 3: 0, 4: 0, 5: 2, 6: 3 } },
    { t: 'Cestovatelská', m: { 1: 1, 2: 1, 3: 3, 4: 3 } },
    { t: 'Filozofická', m: { 1: 1, 2: 1, 3: 4, 4: 4 } },
    { t: 'Úřední', m: { 1: 1, 2: 4, 5: 3, 6: 4 }, hb: ['FŠ'] },
  ];

  /**
   * Srdíčka u variant: [číslo řádku, index varianty, hlasy (iniciály, docs/url-format.md kap. 2a)].
   * @type {[number, number, string[]][]}
   */
  const HEARTS = [[2, 1, ['FŠ']], [3, 1, ['JKT']], [7, 1, ['FŠ', 'JKT']]];

  /**
   * Poznámky spoluautorů u variant: at = [číslo řádku, index varianty].
   * @type {{ at: [number, number], n: string, b: string }[]}
   */
  const VARIANT_NOTES = [
    { at: [1, 1], n: 'První dva verše bych ponechal shodné. Hudbu už mám.', b: 'FŠ' },
    { at: [3, 2], n: 'Mapu mám, jen nevím, kterým koncem nahoru.', b: 'JKT' },
  ];

  /**
   * Starší ukázka „Ranní tramvaj“ z dřívějších verzí: název a otisk obsahu (canon.contentKey) nedotčené
   * písně. Kdo ji má v knihovně z dřívější verze, té se synchronizace také neodesílá.
   */
  const LEGACY = Object.freeze({
    TITLE: 'Ranní tramvaj (ukázka)',
    KEY: [
    '{"n":"Ukázka: řádky s číslem v okraji mají víc variant. Čipy nad slokou přepnou celou dvojici rýmů n',
    'aráz.","p":[{"i":"4","t":"Sloka 1","r":["5","7","9","b"]},{"i":"d","t":"Refrén","r":["e","g"]}],"r":',
    '{"5":{"m":"6","v":["6"]},"7":{"m":"8","v":["8","i"]},"9":{"m":"a","v":["a"]},"b":{"m":"c","v":["c","',
    'j"]},"e":{"m":"f","v":["f","k"]},"g":{"m":"h","v":["h"]}},"a":{"6":{"x":"Ranní tramvaj zvoní v mlze,',
    '"},"8":{"x":"okna mají dech jak sklo,","h":1},"i":{"x":"na skle kreslím prstem kruh,","n":"Kruh na s',
    'kle – možná moc kreslené? Rozhodnu se podle refrénu."},"a":{"x":"v kapse lístek, v hlavě píseň,"},"c',
    '":{"x":"co mi v noci uteklo."},"j":{"x":"co si v noci zpíval vzduch.","h":1},"f":{"x":"Jedu dál a mě',
    'sto zpívá,"},"k":{"x":"Jedu dál, i když se stmívá,","h":1},"h":{"x":"každá zastávka má svůj hlas."}}',
    ',"c":[{"i":"l","t":"Rým sklo – uteklo","h":1,"m":{"7":"8","b":"c"}},{"i":"m","t":"Rým kruh – vzduch"',
    ',"m":{"7":"i","b":"j"}}]}',
    ].join(''),
  });

  /**
   * @param {{ now?: number, id?: string }} [opts]
   * @returns {Song}
   */
  function create(opts = {}) {
    const O = LC.ops;
    const o = { now: opts.now };
    let song = LC.model.createSong({ id: opts.id, t: TITLE, now: opts.now });
    /** @param {any} op */
    const run = (op) => {
      const res = O.apply(song, op, o);
      song = res.song;
      return res.created ? res.created[0] : '';
    };
    const first = song.p[0].i;
    run({ type: 'addPart', t: PART, lines: LINES.map((l) => l[0]) });
    run({ type: 'deletePart', part: first });
    const lids = LC.model.lineOrder(song);
    /** @type {string[][]} ID variant po řádcích, ve stejném pořadí jako LINES */
    const vids = LINES.map((texts, i) => {
      const lid = lids[i];
      return [song.r[lid].m, ...texts.slice(1).map((x) => run({ type: 'addVariant', line: lid, x }))];
    });
    /** @param {number} line @param {number} v */
    const vid = (line, v) => vids[line - 1][v];
    run({ type: 'setTags', tags: TAGS });
    for (const [line, v] of HEARTS) run({ type: 'setHeart', variant: vid(line, v), h: true });
    for (const vn of VARIANT_NOTES) run({ type: 'setVariantNote', variant: vid(vn.at[0], vn.at[1]), n: vn.n, b: vn.b });
    let open = '';
    /** @type {[string, string[]][]} hlasy kombinací: [ID kombinace, iniciály] */
    const comboVotes = [];
    for (const c of COMBOS) {
      /** @type {Record<string, string>} */
      const m = {};
      for (const [line, v] of Object.entries(c.m)) m[lids[Number(line) - 1]] = vid(Number(line), v);
      const k = run({ type: 'addCombo', m, t: c.t });
      if (c.hb) {
        run({ type: 'setComboHeart', combo: k, h: true });
        comboVotes.push([k, c.hb]);
      }
      if (c.open) open = k;
    }
    if (open) run({ type: 'applyCombo', combo: open });
    run({ type: 'setSongNote', n: NOTE });
    // Hlasy `hb` zatím nemají vlastní op (kap. 2a), doplní se na hotové srdíčka.
    const a = { ...song.a };
    for (const [line, v, hb] of HEARTS) {
      const id = vid(line, v);
      a[id] = { ...a[id], hb: hb.slice() };
    }
    const votes = new Map(comboVotes);
    const c = (song.c || []).map((k) => (votes.has(k.i) ? { ...k, hb: /** @type {string[]} */ (votes.get(k.i)).slice() } : k));
    return { ...song, a, c };
  }

  const api = { create, TITLE, LEGACY };
  LC.demo = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
