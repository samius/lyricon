// @ts-check
// Datový model písně (plán kap. 2): vytvoření, ID a odvozené pohledy.
// Model je čistá data (JSON). Změny dělá jen ops.apply, které vrací novou píseň.
(function (LC) {
  'use strict';
  const U = LC.util;

  /**
   * Nová prázdná píseň: jedna část „Sloka 1“ s jedním prázdným řádkem.
   * @param {{ id?: string, t?: string, now?: number, rng?: () => number }} [opts]
   * @returns {Song}
   */
  function createSong(opts = {}) {
    const id = opts.id || U.newSongId(undefined, opts.rng);
    // ID entit: 1 = část, 2 = řádek, 3 = varianta.
    return {
      id,
      t: opts.t === undefined ? '' : U.cutChars(U.cleanLine(opts.t), U.LIMITS.title),
      u: opts.now === undefined ? Date.now() : opts.now,
      nx: 4,
      p: [{ i: '1', t: 'Sloka 1', r: ['2'] }],
      r: { '2': { m: '3', v: ['3'] } },
      a: { '3': { x: '' } },
    };
  }

  /**
   * Přidělí `count` nových ID z čítače písně. Vrací píseň s posunutým čítačem.
   * @param {Song} song @param {number} count
   * @returns {{ song: Song, ids: string[] }}
   */
  function allocIds(song, count) {
    if (song.nx + count > U.MAX_NX) throw new U.LcError('limit', 'došla ID (nejvýš 8 znaků)');
    const ids = [];
    for (let k = 0; k < count; k++) ids.push(U.idFromNumber(song.nx + k));
    return { song: { ...song, nx: song.nx + count }, ids };
  }

  /** Řádky v pořadí písně. @param {Song} song @returns {string[]} */
  function lineOrder(song) {
    const out = [];
    for (const part of song.p) for (const l of part.r) out.push(l);
    return out;
  }

  /** Mapa řádek → část. @param {Song} song */
  function partOfLine(song) {
    /** @type {Map<string, string>} */
    const map = new Map();
    for (const part of song.p) for (const l of part.r) map.set(l, part.i);
    return map;
  }

  /** Mapa varianta → řádek. @param {Song} song */
  function lineOfVariant(song) {
    /** @type {Map<string, string>} */
    const map = new Map();
    for (const lid of Object.keys(song.r)) for (const v of song.r[lid].v) map.set(v, lid);
    return map;
  }

  /** @param {Song} song @returns {Combo[]} */
  function combos(song) {
    return song.c || [];
  }

  /**
   * Kombinace je použitá (aktivní), když všechny její řádky mají jako hlavní její varianty.
   * Neukládá se, počítá se (plán kap. 2.2).
   * @param {Song} song @param {Combo} combo
   */
  function isComboActive(song, combo) {
    for (const lid of Object.keys(combo.m)) {
      const line = song.r[lid];
      if (!line || line.m !== combo.m[lid]) return false;
    }
    return true;
  }

  /** @param {Song} song @returns {string[]} ID použitých kombinací */
  function activeCombos(song) {
    return combos(song).filter((c) => isComboActive(song, c)).map((c) => c.i);
  }

  /** Text hlavní varianty řádku. @param {Song} song @param {string} lineId */
  function mainText(song, lineId) {
    const line = song.r[lineId];
    return line ? song.a[line.m].x : '';
  }

  /** Kombinace, ve kterých je řádek. @param {Song} song @param {string} lineId */
  function combosWithLine(song, lineId) {
    return combos(song).filter((c) => U.has(c.m, lineId));
  }

  /** Kombinace, ve kterých je právě tahle varianta. @param {Song} song @param {string} variantId */
  function combosWithVariant(song, variantId) {
    return combos(song).filter((c) => Object.keys(c.m).some((l) => c.m[l] === variantId));
  }

  /** ID řádků seřazená podle pořadí v písni (neexistující vypadnou, duplicity taky). @param {Song} song @param {string[]} ids */
  function inSongOrder(song, ids) {
    const want = new Set(ids);
    return lineOrder(song).filter((l) => want.has(l));
  }

  /**
   * Souvislý úsek řádků mezi dvěma řádky včetně, v pořadí písně (i přes hranici části).
   * Označení Shift+klikem a Shift+Alt+šipkami (UX 5.1).
   * @param {Song} song @param {string} from @param {string} to
   */
  function lineRange(song, from, to) {
    const order = lineOrder(song);
    const i = order.indexOf(from);
    const j = order.indexOf(to);
    if (i < 0 || j < 0) return j < 0 ? (i < 0 ? [] : [from]) : [to];
    return order.slice(Math.min(i, j), Math.max(i, j) + 1);
  }

  /** Řádky kombinace v pořadí písně. @param {Song} song @param {Combo} combo */
  function comboLines(song, combo) {
    return inSongOrder(song, Object.keys(combo.m));
  }

  /**
   * Část, nad kterou má kombinace čip: ta s jejím prvním řádkem (UX 5.3).
   * @param {Song} song @param {Combo} combo @returns {string | undefined}
   */
  function comboHome(song, combo) {
    const first = comboLines(song, combo)[0];
    return first === undefined ? undefined : partOfLine(song).get(first);
  }

  /**
   * Kombinace jen z řádků s jediným zněním: je vždy použitá a od jiných kombinací stejných řádků
   * se neliší (kontrola kroku 3 – nápověda v kartě kombinace a v Oblíbených).
   * @param {Song} song @param {Combo} combo
   */
  function isComboFixed(song, combo) {
    return Object.keys(combo.m).every((lid) => !song.r[lid] || song.r[lid].v.length === 1);
  }

  /**
   * Pohled Oblíbené (UX 6, plán kap. 3): celá píseň v pořadí, jen výpočet, nic se neukládá.
   * Každý řádek: hlavní (používaná) varianta, pod ní ostatní varianty se srdíčkem v pořadí řádku;
   * `fav` = některá varianta řádku má srdíčko. Oblíbená kombinace (♥ kombinace, nezávislé na
   * srdíčkách řádků) je celá skupina v místě svého prvního řádku, před ním.
   * @param {Song} song
   * @returns {{ empty: boolean, parts: { part: string, items: ({ combo: string } | { line: string, main: string, others: string[], fav: boolean })[] }[] }}
   */
  function favorites(song) {
    /** @type {Map<string, string[]>} první řádek → oblíbené kombinace */
    const at = new Map();
    for (const c of combos(song)) {
      if (!c.h) continue;
      const first = comboLines(song, c)[0];
      if (first === undefined) continue;
      at.set(first, [...(at.get(first) || []), c.i]);
    }
    let empty = at.size === 0;
    const parts = song.p.map((part) => ({
      part: part.i,
      items: part.r.flatMap((lid) => {
        const line = song.r[lid];
        const fav = line.v.some((v) => !!song.a[v].h);
        if (fav) empty = false;
        return [
          ...(at.get(lid) || []).map((combo) => ({ combo })),
          { line: lid, main: line.m, others: line.v.filter((v) => v !== line.m && !!song.a[v].h), fav },
        ];
      }),
    }));
    return { empty, parts };
  }

  /** Počty pro přehled a kontrolu limitů. @param {Song} song */
  function counts(song) {
    return {
      parts: song.p.length,
      lines: Object.keys(song.r).length,
      variants: Object.keys(song.a).length,
      combos: combos(song).length,
    };
  }

  const api = {
    createSong, allocIds, lineOrder, partOfLine, lineOfVariant, combos,
    isComboActive, activeCombos, mainText, combosWithLine, combosWithVariant, counts,
    inSongOrder, lineRange, comboLines, comboHome, isComboFixed, favorites,
  };
  LC.model = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
