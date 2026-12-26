// @ts-check
// Ukázková píseň (zadání: „vlastní krátký fiktivní text“): krátká vymyšlená píseň s variantami,
// srdíčky, dvěma kombinacemi, které sdílejí řádek, poznámkou k variantě a vzkazem k písni.
// Skládá se stejnými operacemi jako úpravy v editoru, takže je vždy platná.
(function (LC) {
  'use strict';

  const TITLE = 'Ranní tramvaj (ukázka)';
  const TEXT = [
    'Ranní tramvaj zvoní v mlze,',
    'okna mají dech jak sklo,',
    'v kapse lístek, v hlavě píseň,',
    'co mi v noci uteklo.',
    '',
    'Refrén:',
    'Jedu dál a město zpívá,',
    'každá zastávka má svůj hlas.',
  ].join('\n');
  const NOTE = 'Ukázka: řádky s číslem v okraji mají víc variant. Čipy nad slokou přepnou celou dvojici rýmů naráz.';

  /**
   * @param {{ now?: number, id?: string }} [opts]
   * @returns {Song}
   */
  function create(opts = {}) {
    const O = LC.ops;
    const o = { now: opts.now };
    let song = LC.model.createSong({ id: opts.id, t: TITLE, now: opts.now });
    const first = song.p[0].i;
    song = O.apply(song, { type: 'insertParts', index: 0, parts: LC.paste.parseText(TEXT) }, o).song;
    song = O.apply(song, { type: 'deletePart', part: first }, o).song;
    const [, l2, , l4, r1] = LC.model.lineOrder(song);
    const B1 = song.r[l2].m;
    const D1 = song.r[l4].m;
    /** @param {any} op */
    const run = (op) => {
      const res = O.apply(song, op, o);
      song = res.song;
      return res.created[0];
    };
    const B2 = run({ type: 'addVariant', line: l2, x: 'na skle kreslím prstem kruh,' });
    const D2 = run({ type: 'addVariant', line: l4, x: 'co si v noci zpíval vzduch.' });
    const R2 = run({ type: 'addVariant', line: r1, x: 'Jedu dál, i když se stmívá,' });
    run({ type: 'setHeart', variant: B1, h: true });
    run({ type: 'setHeart', variant: D2, h: true });
    run({ type: 'setHeart', variant: R2, h: true });
    run({ type: 'setVariantNote', variant: B2, n: 'Kruh na skle – možná moc kreslené? Rozhodnu se podle refrénu.' });
    const K1 = run({ type: 'addCombo', m: { [l2]: B1, [l4]: D1 }, t: 'Rým sklo – uteklo' });
    run({ type: 'addCombo', m: { [l2]: B2, [l4]: D2 }, t: 'Rým kruh – vzduch' });
    run({ type: 'setComboHeart', combo: K1, h: true });
    run({ type: 'setSongNote', n: NOTE });
    return song;
  }

  const api = { create, TITLE };
  LC.demo = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
