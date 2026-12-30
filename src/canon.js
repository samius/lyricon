// @ts-check
// Kanonický JSON (plán kap. 3.1): pevné pořadí klíčů, vynechané prázdné a výchozí hodnoty,
// mapy v pořadí písně. Stejný stav = stejný JSON = stejný odkaz.
// Neznámá pole (z novější verze aplikace) se zachovají: za známými klíči, abecedně.
// `nb` (iniciály autora poznámky, UX 8.1) se zapíše jen spolu s poznámkou `n`, `hb` (hlasy) jen se
// srdíčkem `h`.
(function (LC) {
  'use strict';
  const U = LC.util;

  // Pole přidaná po kroku 6 (štítky `g`, hlasy `hb`, Rozhodnuto `d`, akordy `k`) jsou na konci
  // v abecedním pořadí: kanonický JSON je tak stejný jako u starší aplikace, která je přenáší jako
  // neznámá pole (docs/url-format.md kap. 4) – stejná píseň = stejný otisk na všech verzích.
  // Totéž platí pro důrazné slabiky `st`, jazyk `lg` (píseň) a ruční počet slabik `sy` (varianta),
  // docs/url-format.md kap. 2b: „g, lg, st“ i „k, sy“ jsou abecedně. Počet slabik u řádků `sy` (píseň)
  // přibyl po `st`, proto je až za ním.
  const SONG_KEYS = ['id', 't', 'n', 'nb', 'u', 'nx', 'f', 'o', 'p', 'r', 'a', 'c', 'ui', 'g', 'lg', 'st', 'sy', 'kh'];
  const PART_KEYS = ['i', 't', 'r'];
  const LINE_KEYS = ['m', 'v', 'd', 'k'];
  const VARIANT_KEYS = ['x', 'h', 'n', 'nb', 'hb', 'k', 'sy'];
  const COMBO_KEYS = ['i', 't', 'h', 'n', 'nb', 'm', 'hb'];
  const UI_KEYS = ['w', 's', 'd'];

  /** Libovolná JSON hodnota s abecedně seřazenými klíči objektů. @param {unknown} v @returns {unknown} */
  function sortDeep(v) {
    if (Array.isArray(v)) return v.map(sortDeep);
    if (U.isObj(v)) {
      /** @type {Record<string, unknown>} */
      const out = {};
      // defineProperty: klíč „__proto__“ uvnitř neznámého pole zůstane obyčejnou
      // vlastností a nezmění prototyp (přiřazení out[k] = … by ho změnilo).
      for (const k of Object.keys(v).sort()) {
        Object.defineProperty(out, k, { value: sortDeep(v[k]), enumerable: true, writable: true, configurable: true });
      }
      return out;
    }
    return v;
  }

  /**
   * Zkopíruje neznámá pole objektu `src` (klíče mimo `known`) do `out`, abecedně.
   * @param {Record<string, any>} src @param {string[]} known @param {Record<string, any>} out
   */
  function extras(src, known, out) {
    for (const k of Object.keys(src).filter((k) => !known.includes(k)).sort()) {
      if (src[k] !== undefined) out[k] = sortDeep(src[k]);
    }
    return out;
  }

  /**
   * Kanonická podoba písně (nový objekt).
   * @param {Song} song
   * @param {{ omit?: string[] }} [opts] klíče písně, které se vynechají (pro porovnání obsahu)
   */
  function canonical(song, opts = {}) {
    const omit = opts.omit || [];
    /** @type {Record<string, any>} */
    const out = {};
    const put = (/** @type {string} */ k, /** @type {unknown} */ v) => {
      if (!omit.includes(k)) out[k] = v;
    };
    put('id', song.id);
    put('t', song.t);
    if (song.n) put('n', song.n);
    if (song.n && song.nb) put('nb', song.nb);
    put('u', song.u);
    put('nx', song.nx);
    if (song.f) put('f', 1);
    if (song.o) put('o', song.o);

    put('p', song.p.map((p) => extras(p, PART_KEYS, { i: p.i, t: p.t, r: p.r.slice() })));

    /** @type {Record<string, any>} */
    const r = {};
    /** @type {Record<string, any>} */
    const a = {};
    /** @type {string[]} */
    const order = [];
    for (const part of song.p) {
      for (const lid of part.r) {
        order.push(lid);
        const line = song.r[lid];
        /** @type {Record<string, any>} */
        const lo = { m: line.m, v: line.v.slice() };
        if (line.d) lo.d = 1;
        if (line.k && line.k.length) lo.k = chords(line.k);
        r[lid] = extras(line, LINE_KEYS, lo);
        for (const vid of line.v) a[vid] = variant(song.a[vid]);
      }
    }
    put('r', r);
    put('a', a);

    const combos = song.c || [];
    if (combos.length) {
      put('c', combos.map((c) => {
        /** @type {Record<string, any>} */
        const o = { i: c.i, t: c.t };
        if (c.h) o.h = 1;
        if (c.n) o.n = c.n;
        if (c.n && c.nb) o.nb = c.nb;
        /** @type {Record<string, string>} */
        const m = {};
        for (const lid of order) if (U.has(c.m, lid)) m[lid] = c.m[lid];
        o.m = m;
        if (c.h && c.hb && c.hb.length) o.hb = c.hb.slice();
        return extras(c, COMBO_KEYS, o);
      }));
    }

    if (song.ui) {
      /** @type {Record<string, any>} */
      const ui = {};
      if (song.ui.w && song.ui.w !== 'e') ui.w = song.ui.w;
      if (song.ui.s) ui.s = song.ui.s;
      if (song.ui.d && song.ui.d.length) ui.d = song.ui.d.slice();
      if (Object.keys(ui).length) put('ui', ui);
    }
    if (song.g && song.g.length) put('g', song.g.slice());
    if (song.lg && song.lg !== 'cs') put('lg', song.lg);
    if (song.st) put('st', 1);
    if (song.sy) put('sy', 1);
    if (song.kh) put('kh', 1);
    return extras(song, SONG_KEYS.concat(omit), out);
  }

  /** @param {Variant} v */
  function variant(v) {
    /** @type {Record<string, any>} */
    const o = { x: v.x };
    if (v.h) o.h = 1;
    if (v.n) o.n = v.n;
    if (v.n && v.nb) o.nb = v.nb;
    if (v.h && v.hb && v.hb.length) o.hb = v.hb.slice();
    if (v.k && v.k.length) o.k = chords(v.k);
    if (v.sy) o.sy = [v.sy[0], v.sy[1]];
    return extras(v, VARIANT_KEYS, o);
  }

  /** Akordy `[[pozice, akord], …]` (nová pole). @param {[number, string][]} k */
  function chords(k) {
    return k.map((x) => [x[0], x[1]]);
  }

  /** Kanonický JSON text. @param {Song} song */
  function stringify(song) {
    return JSON.stringify(canonical(song));
  }

  /**
   * Otisk obsahu pro „stejná píseň“ (plán kap. 4.3): bez id, času změny, čítače ID, UI stavu,
   * štítku „z odkazu“ a původu kopie. Název se porovnává zvlášť (kopie má příponu).
   * @param {Song} song
   */
  function contentKey(song) {
    return JSON.stringify(canonical(song, { omit: ['id', 't', 'u', 'nx', 'ui', 'f', 'o'] }));
  }

  const api = { canonical, stringify, contentKey, sortDeep, SONG_KEYS, PART_KEYS, LINE_KEYS, VARIANT_KEYS, COMBO_KEYS, UI_KEYS };
  LC.canon = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
