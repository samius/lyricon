// @ts-check
// Otevření písně z odkazu nebo souboru bez tichého přepsání (plán kap. 4.3, UX 10.3,
// rozhodnutí PM 2). Čistá logika nad seznamem písní knihovny; zápis dělá store.js.
//
//  1. Stejný obsah už v knihovně (stejná píseň nebo její kopie z odkazu) → otevře uloženou.
//  2. Píseň s tímto id v knihovně není → nová se stejným id a štítkem „z odkazu“ (f: 1).
//  3. Píseň s tímto id je, ale obsah se liší, nebo id není a `o` odkazu je id písně v knihovně
//     (spoluautor posílá svoji kopii) → nabídka sloučení do mé verze (kind 'merge', UX sloučení
//     kap. 2): otevře se moje píseň beze změny, nic se nezapíše; co přidat, ukáže LC.merge.plan.
//     Párování jen přes id / o, nikdy přes název.
// „Otevřít jako kopii“ (copyFor) = dřívější chování: píseň s tímto id je → nová kopie (nové id,
// o = původní id, f: 1, název s příponou „(z odkazu 26. 12.)“), jinak nová píseň s f: 1.
// „Nahradit moji verzi“ je jen výslovná akce (replaceExisting).
(function (LC) {
  'use strict';
  const U = LC.util;
  const C = LC.canon;

  const SUFFIX_RE = / \(z odkazu \d{1,2}\. \d{1,2}\.\)$/;

  /** Název kopie podle UX 10.3. @param {string} t @param {number} now */
  function copyTitle(t, now) {
    const suffix = ' (z odkazu ' + U.shortDate(now) + ')';
    return U.cutChars(t || 'Bez názvu', U.LIMITS.title - suffix.length) + suffix;
  }

  /**
   * Je uložená píseň `s` stejná jako příchozí `inc`? Obsah bez id, času, UI a štítků;
   * u kopie se ignoruje přípona názvu.
   * @param {Song} s @param {Song} inc @param {string} incKey
   */
  function sameSong(s, inc, incKey) {
    if (s.id === inc.id) return s.t === inc.t && C.contentKey(s) === incKey;
    if (s.o !== inc.id) return false;
    return copyTitleMatches(s.t, inc.t) && C.contentKey(s) === incKey;
  }

  /**
   * Odpovídá název kopie `copy` názvu příchozí písně `t`? Kopie má název podle copyTitle:
   * prázdný název → „Bez názvu“, dlouhý zkrácený tak, aby se vešla přípona s datem.
   * @param {string} copy @param {string} t
   */
  function copyTitleMatches(copy, t) {
    const m = SUFFIX_RE.exec(copy);
    if (!m) return copy === t;
    const base = copy.slice(0, m.index);
    return base === t || base === U.cutChars(t || 'Bez názvu', U.LIMITS.title - m[0].length);
  }

  /**
   * Rozhodne, co s příchozí písní. Nic nezapisuje.
   * @param {Song[]} library písně v knihovně (dekódované)
   * @param {Song} incoming validovaná píseň z odkazu
   * @param {{ now?: number, rng?: () => number }} [opts]
   * @returns {{ kind: 'same' | 'new' | 'copy', song: Song, originalId?: string } | { kind: 'merge', song: Song, incoming: Song, plan: ReturnType<typeof LC.merge.plan> }}
   */
  function resolve(library, incoming, opts = {}) {
    const key = C.contentKey(incoming);
    // Přednost má píseň se stejným id, pak kopie.
    const same = library.find((s) => s.id === incoming.id && sameSong(s, incoming, key)) ||
      library.find((s) => sameSong(s, incoming, key));
    if (same) {
      // Otevře uloženou; UI stav (pohled, výběr) přebere z odkazu.
      const song = { ...same };
      if (incoming.ui) song.ui = incoming.ui;
      else delete song.ui;
      return { kind: 'same', song };
    }
    // P2 (stejné id) má přednost před P3 (o odkazu = id mé písně).
    const target = library.find((s) => s.id === incoming.id) ||
      (incoming.o ? library.find((s) => s.id === incoming.o) : undefined);
    if (target) return { kind: 'merge', song: target, incoming, plan: LC.merge.plan(target, incoming) };
    return copyFor(library, incoming, opts);
  }

  /**
   * „Otevřít jako kopii“ (UX sloučení 3.1 bod 5): jako před sloučením. Píseň s tímto id v knihovně
   * je → nová kopie s příponou názvu; jinak nová píseň se stejným id (i s `o` odkazu).
   * @param {Song[]} library @param {Song} incoming
   * @param {{ now?: number, rng?: () => number }} [opts]
   * @returns {{ kind: 'new' | 'copy', song: Song, originalId?: string }}
   */
  function copyFor(library, incoming, opts = {}) {
    const now = opts.now === undefined ? Date.now() : opts.now;
    if (!library.some((s) => s.id === incoming.id)) {
      return { kind: 'new', song: { ...incoming, f: 1 } };
    }
    const taken = new Set(library.map((s) => s.id));
    const id = U.newSongId((x) => taken.has(x), opts.rng);
    return {
      kind: 'copy',
      song: { ...incoming, id, o: incoming.id, f: 1, t: copyTitle(incoming.t, now) },
      originalId: incoming.id,
    };
  }

  /**
   * Výslovná akce „Nahradit moji verzi“: obsah příchozí písně pod id existující.
   * @param {Song} existing @param {Song} incoming
   * @returns {Song}
   */
  function replaceExisting(existing, incoming) {
    const song = { ...incoming, id: existing.id, t: incoming.t.replace(SUFFIX_RE, '') };
    delete song.o;
    if (existing.f) song.f = 1;
    else delete song.f;
    return song;
  }

  const api = { resolve, copyFor, replaceExisting, copyTitle, sameSong, copyTitleMatches };
  LC.importer = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
