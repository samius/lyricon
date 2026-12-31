// @ts-check
// Ukázková píseň „Marešův Blues“: rozepsaný blues na slova české hymny (původní text J. K. Tyl –
// volné dílo). Ukazuje varianty, akordy (i za koncem řádku), důraz a počet slabik, srdíčka s hlasy,
// pojmenované kombinace, poznámky k variantám i vzkaz k písni.
// Skládá se stejnými operacemi jako úpravy v editoru, takže je vždy platná.
(function (LC) {
  'use strict';

  const TITLE = 'Marešův Blues';
  const PART = 'Sloka 1';
  /**
   * Vzkaz k písni s iniciálami autora. Druhý odstavec je od dalšího člověka (JAS), ve tvaru, v jakém vzkazy
   * spojuje sloučení (merge.js mergeNote).
   */
  const NOTE = { n: 'To není špatné... to nasdílej celému národu\n\nJAS: Ještě druhou sloku a bude z toho virál', b: 'FŠ' };

  // Celý text na jednom místě: řádek = [hlavní znění, ...varianty]. Píseň má zapnuté důrazné slabiky
  // (`st`) a počet slabik u řádků (`sy`); verzálky jádra a „+“ = důraz (HUčí, +Kde). Akordy, kombinace,
  // srdíčka a poznámky níž odkazují na řádky a varianty jen čísly, takže změna znění je úprava jednoho řetězce.
  const LINES = [
    /* 1 */ ['+Kde domov můj', 'Kde domov mám'],
    /* 2 */ ['+Kde domov můj', 'To nevím sám', 'Nepovím vám'],
    /* 3 */ ['Voda HUčí po luČInách', 'Tam za vodou, za lučinou'],
    /* 4 */ ['Bory ŠUmí po skaLInách', 'Sbalím batoh se svačinou'],
    /* 5 */ ['V sadě SKVÍ se jara KVĚT', 'Vidím známý hlohu květ', 'Své trvalé bydliště'],
    /* 6 */ ['Zemský RÁJ to na poHLED', 'Už jsem zbrázdil celý svět', 'Zjistím zítra na poště'],
    /* 7 */ ['A to JE ta krásná ZEmě', 'A tu cosi svitlo ve mě'],
    /* 8 */ ['Země ČEská, domov MŮJ', 'Vždyť je to můj vlastní dům'],
    /* 9 */ ['Země ČEská, domov MŮJ'],
  ];

  /** Hlavní (používaná) varianta řádku, kde to není první znění: { číslo řádku: index varianty }. */
  const MAIN = { 1: 1, 2: 2 };

  /**
   * Akordy variant: [číslo řádku, index varianty, k] (pozice v textu se značkami, docs/url-format.md kap. 2a).
   * `END` = za koncem textu (konec řádku): F patří na konec řádku, ne na začátek dalšího.
   * @type {[number, number, [number | 'END', string][]][]}
   */
  const CHORDS = [
    [1, 0, [[1, 'C'], [11, 'G7']]],
    [2, 0, [[11, 'C']]],
    [3, 0, [[5, 'F'], [15, 'C']]],
    [4, 0, [[5, 'F'], [16, 'C']]],
    [5, 0, [[7, 'G7'], [20, 'C']]],
    [6, 0, [[7, 'G7'], [19, 'C']]],
    [7, 0, [[5, 'E'], [18, 'Ami'], ['END', 'F']]],
    [8, 0, [[5, 'C'], [12, 'G7'], [18, 'Ami'], ['END', 'F']]],
    [9, 0, [[5, 'C'], [12, 'G7'], [18, 'C']]],
  ];

  /**
   * Kombinace: m = { číslo řádku (od 1): index varianty (0 = hlavní znění) }, hb = hlasy u srdíčka.
   * @type {{ t: string, m: Record<number, number>, hb?: string[] }[]}
   */
  const COMBOS = [
    { t: 'final?', m: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0 } },
    { t: 'mám-sám', m: { 1: 1, 2: 1 } },
    { t: 'mám-vám', m: { 1: 1, 2: 2 }, hb: ['FŠ'] },
    { t: 'Cestovatelská', m: { 1: 1, 2: 2, 3: 1, 4: 1, 5: 1, 6: 1, 7: 1, 8: 1, 9: 0 } },
    { t: 'byrokracie', m: { 1: 1, 2: 1, 5: 2, 6: 2 }, hb: ['FŠ'] },
  ];

  /**
   * Srdíčka u variant: [číslo řádku, index varianty, hlasy (iniciály, docs/url-format.md kap. 2a)].
   * @type {[number, number, string[]][]}
   */
  const HEARTS = [[9, 0, ['FŠ']]];

  /**
   * Poznámky spoluautorů u variant: at = [číslo řádku, index varianty].
   * @type {{ at: [number, number], n: string, b: string }[]}
   */
  const VARIANT_NOTES = [
    { at: [2, 1], n: 'Tady bych zopakoval první verš', b: 'FŠ' },
    { at: [3, 0], n: 'Asi by mohla hučet i jinde, ale na "skalinách" není žádnej jinej rým', b: 'JKT' },
    { at: [5, 2], n: 'tohle mi k těm skalinám moc nesedí, dávám to do sekce Byrokratická', b: 'FŠ' },
    { at: [9, 0], n: 'To opakování tomů dá grády', b: 'FŠ' },
  ];

  /**
   * Starší ukázky z dřívějších verzí: název a otisk obsahu (canon.contentKey) nedotčené písně. Kdo některou
   * má v knihovně z dřívější verze, té se synchronizace také neodesílá. „Ranní tramvaj“ = první ukázka.
   * @type {readonly { TITLE: string, KEY: string }[]}
   */
  const LEGACY = Object.freeze([
    Object.freeze({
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
    }),
  ]);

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
    run({ type: 'setStressMode', on: true });
    run({ type: 'setSyllableMode', on: true });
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
    for (const [line, v, k] of CHORDS) {
      const len = Array.from(LINES[line - 1][v]).length;
      run({ type: 'setChords', variant: vid(line, v), k: k.map(([p, c]) => [p === 'END' ? len : p, c]) });
    }
    for (const [line, v] of Object.entries(MAIN)) run({ type: 'setMain', line: lids[Number(line) - 1], variant: vid(Number(line), v) });
    for (const [line, v, hb] of HEARTS) for (const by of hb) run({ type: 'setVote', variant: vid(line, v), by, on: true });
    for (const vn of VARIANT_NOTES) run({ type: 'setVariantNote', variant: vid(vn.at[0], vn.at[1]), n: vn.n, b: vn.b });
    for (const c of COMBOS) {
      /** @type {Record<string, string>} */
      const m = {};
      for (const [line, v] of Object.entries(c.m)) m[lids[Number(line) - 1]] = vid(Number(line), v);
      const k = run({ type: 'addCombo', m, t: c.t });
      for (const by of c.hb || []) run({ type: 'setVote', combo: k, by, on: true });
    }
    run({ type: 'setSongNote', n: NOTE.n, b: NOTE.b });
    return song;
  }

  const api = { create, TITLE, LEGACY };
  LC.demo = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
