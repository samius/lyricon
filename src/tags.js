// @ts-check
// Štítky písně (zadání štítků, UX štítků kap. 1): pravidla na jednom místě pro odkaz, soubor,
// synchronizaci, MCP i budoucí UI.
//  - volný text, mezery na krajích pryč, víc mezer uvnitř = jedna, úvodní # pryč, čárka a konce
//    řádků se nevloží, nejvýš 30 znaků (kódových bodů), nejvýš 10 štítků na píseň;
//  - velikost písmen se nerozlišuje (porovnání po NFC + malá písmena), diakritika ano;
//  - hledání (našeptávač, MCP) ignoruje i diakritiku (fold);
//  - zobrazovaný tvar v knihovně = tvar, který má víc písní (při shodě z naposledy upravené).
// Pole písně `g` (pole textů, v pořadí přidání) – docs/url-format.md kap. 2.
(function (LC) {
  'use strict';

  /** Nejvýš znaků (kódových bodů) na štítek. */
  const MAX_LEN = 30;
  /** Nejvýš štítků na píseň. */
  const MAX_TAGS = 10;

  /** Délka v kódových bodech (emoji = 1). @param {string} s */
  function length(s) {
    return Array.from(s).length;
  }

  /**
   * Vyčištěný štítek bez zkrácení: NFC, řídicí znaky, čárky a konce řádků pryč, mezery sloučené,
   * úvodní # pryč. Prázdný řetězec = žádný štítek.
   * @param {unknown} s
   */
  function clean(s) {
    return String(s === undefined || s === null ? '' : s)
      .normalize('NFC')
      .replace(/[\u0000-\u001f\u007f\u2028\u2029,]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      // Úvodní # i mezery opakovaně („# #x“ → „x“), aby clean(clean(x)) === clean(x).
      .replace(/^[#\s]+/, '');
  }

  /** Štítek zkrácený na limit (pro data z odkazu: delší se zkrátí bez hlášky). @param {unknown} s */
  function cut(s) {
    const c = clean(s);
    return length(c) <= MAX_LEN ? c : Array.from(c).slice(0, MAX_LEN).join('').trim();
  }

  /** Klíč pro porovnání: bez rozlišení velikosti písmen, s diakritikou. @param {string} s */
  function key(s) {
    return clean(s).toLowerCase();
  }

  /** Tvar pro hledání: navíc bez diakritiky. @param {string} s */
  function fold(s) {
    return String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  }

  /**
   * Seznam štítků písně podle pravidel: vyčistit, zkrátit, vynechat prázdné a duplicitní (podle
   * klíče, první tvar vyhrává), nejvýš 10. Ne-pole a ne-texty se vynechají.
   * @param {unknown} list
   * @returns {string[]}
   */
  function normalizeList(list) {
    if (!Array.isArray(list)) return [];
    /** @type {string[]} */
    const out = [];
    const seen = new Set();
    for (const t of list) {
      if (typeof t !== 'string') continue;
      const c = cut(t);
      const k = c.toLowerCase();
      if (!c || seen.has(k)) continue;
      seen.add(k);
      out.push(c);
      if (out.length >= MAX_TAGS) break;
    }
    return out;
  }

  /** Štítky písně (pole `g`, chybí = žádné). @param {{ g?: unknown }} song @returns {string[]} */
  function of(song) {
    return Array.isArray(song.g) ? /** @type {string[]} */ (song.g) : [];
  }

  /**
   * Štítky knihovny: klíč → { zobrazovaný tvar, počet písní }. Tvar = ten, který má víc písní,
   * při shodě tvar z naposledy upravené písně (UX 1.1).
   * @param {{ g?: unknown, u: number }[]} songs
   * @returns {Map<string, { tag: string, songs: number }>}
   */
  function library(songs) {
    /** @type {Map<string, Map<string, { n: number, u: number }>>} */
    const forms = new Map();
    for (const s of songs) {
      for (const t of of(s)) {
        const k = key(t);
        if (!forms.has(k)) forms.set(k, new Map());
        const f = /** @type {Map<string, { n: number, u: number }>} */ (forms.get(k));
        const x = f.get(t) || { n: 0, u: -Infinity };
        f.set(t, { n: x.n + 1, u: Math.max(x.u, s.u) });
      }
    }
    /** @type {Map<string, { tag: string, songs: number }>} */
    const out = new Map();
    for (const [k, f] of forms) {
      let best = '';
      let bn = -1;
      let bu = -Infinity;
      let total = 0;
      for (const [t, x] of f) {
        total += x.n;
        if (x.n > bn || (x.n === bn && x.u > bu)) {
          best = t;
          bn = x.n;
          bu = x.u;
        }
      }
      out.set(k, { tag: best, songs: total });
    }
    return out;
  }

  /**
   * Má píseň všechny štítky (A zároveň, bez rozlišení velikosti písmen)?
   * @param {{ g?: unknown }} song @param {string[]} wanted
   */
  function matches(song, wanted) {
    const have = new Set(of(song).map(key));
    return wanted.every((t) => have.has(key(t)));
  }

  const api = { MAX_LEN, MAX_TAGS, length, clean, cut, key, fold, normalizeList, of, library, matches };
  LC.tags = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
