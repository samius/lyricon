// @ts-check
// Štítky v UI (UX štítků kap. 2–4, 6): našeptávač, sjednocení tvaru, filtr knihovny a texty lišt od AI.
// Jen výpočty bez DOM (testy v Node); pravidla štítku samotná jsou v src/tags.js, vykreslení v src/app.js.
(function (LC) {
  'use strict';
  const G = LC.tags;

  /** Nejvýš návrhů v našeptávači (UX 3). */
  const MAX_SUGGEST = 8;
  /** Délka názvu čipu ve filtru, pak trojtečka (UX 4.2). */
  const CHIP_LEN = 18;
  /** Od kolika znaků se u pole ukáže počítadlo (UX 1). */
  const COUNTER_FROM = 25;

  /** @typedef {Map<string, { tag: string, songs: number }>} TagLib */

  /** Řazení: víc písní dřív, pak abecedně česky. @param {{ tag: string, songs: number }} a @param {{ tag: string, songs: number }} b */
  function byUse(a, b) {
    return b.songs - a.songs || a.tag.localeCompare(b.tag, 'cs');
  }

  /** Zobrazovaný tvar štítku (nejčastější v knihovně, UX 1.1). @param {string} tag @param {TagLib} lib */
  function display(tag, lib) {
    const x = lib.get(G.key(tag));
    return x ? x.tag : tag;
  }

  /**
   * Zadaný text jako štítek: vyčištěný a sjednocený na tvar, který už v knihovně je (UX 1.1).
   * Prázdný řetězec = nic.
   * @param {string} text @param {TagLib} lib
   */
  function unify(text, lib) {
    const c = G.cut(text);
    if (!c) return '';
    const x = lib.get(c.toLowerCase());
    return x ? x.tag : c;
  }

  /**
   * Text pole bez znaků, které do štítku nepatří, a zkrácený na limit (UX 1: další znaky se nevloží).
   * Čárky a konce řádků tu nejsou: ty štítek potvrzují (řeší volající).
   * @param {string} text
   */
  function fieldText(text) {
    const s = String(text).replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ');
    return G.length(s) <= G.MAX_LEN ? s : Array.from(s).slice(0, G.MAX_LEN).join('');
  }

  /** Počítadlo u pole: „27/30“ od 25 znaků, jinak ''. @param {string} text */
  function counter(text) {
    const n = G.length(String(text).trim());
    return n >= COUNTER_FROM ? n + '/' + G.MAX_LEN : '';
  }

  /** Začíná shoda na začátku slova? @param {string} hay složený tvar @param {number} at */
  function wordStart(hay, at) {
    return at === 0 || !/[\p{L}\p{N}]/u.test(hay[at - 1]);
  }

  /**
   * Návrhy našeptávače (UX 3). Bez textu: nejpoužívanější štítky, které píseň ještě nemá. S textem:
   * shoda kdekoli ve štítku bez ohledu na velikost písmen a diakritiku, nejdřív od začátku slova.
   * `create` = text pro „Vytvořit „…““, jen když napsané neodpovídá existujícímu štítku ani štítku písně.
   * `has` = napsaný štítek už píseň má.
   * @param {TagLib} lib @param {string[]} have štítky písně @param {string} query
   * @returns {{ items: { tag: string, songs: number }[], create: string | null, has: boolean }}
   */
  function suggest(lib, have, query) {
    const own = new Set(have.map(G.key));
    const q = G.clean(query);
    const free = [...lib.entries()].filter(([k]) => !own.has(k)).map(([, x]) => x);
    if (!q) return { items: free.sort(byUse).slice(0, MAX_SUGGEST), create: null, has: false };
    const fq = G.fold(q);
    /** @type {{ tag: string, songs: number }[]} */
    const first = [];
    /** @type {{ tag: string, songs: number }[]} */
    const rest = [];
    for (const x of free) {
      const f = G.fold(x.tag);
      let at = f.indexOf(fq);
      if (at < 0) continue;
      let start = false;
      while (at >= 0 && !start) {
        start = wordStart(f, at);
        at = f.indexOf(fq, at + 1);
      }
      (start ? first : rest).push(x);
    }
    const k = G.key(q);
    // Přesná shoda (bez rozlišení velikosti písmen) vždy jako první.
    const exact = (/** @type {{ tag: string }} */ x) => (G.key(x.tag) === k ? 0 : 1);
    const items = first.sort(byUse).concat(rest.sort(byUse)).sort((a, b) => exact(a) - exact(b)).slice(0, MAX_SUGGEST);
    const has = own.has(k);
    const create = has || lib.has(k) ? null : G.cut(q);
    return { items, create, has };
  }

  /**
   * Filtr knihovny (UX 4.2): víc štítků = A zároveň. `hits` = id písní se všemi vybranými štítky,
   * `chips` = štítky knihovny (podle počtu písní, pak abecedně) s počtem písní, které by zůstaly,
   * kdyby se štítek k filtru přidal (u vybraného = současný výsledek). `sel` = výběr bez štítků, které
   * v knihovně teď nejsou (poslední píseň s nimi smazána: nefiltrují, čip není vidět).
   * @param {{ id: string, g?: string[] }[]} songs @param {string[]} sel klíče vybraných štítků
   * @param {TagLib} lib
   */
  function filter(songs, sel, lib) {
    const keys = sel.filter((k) => lib.has(k));
    const keySets = songs.map((s) => ({ id: s.id, have: new Set(G.of(s).map(G.key)) }));
    const inAll = (/** @type {Set<string>} */ have, /** @type {string[]} */ ks) => ks.every((k) => have.has(k));
    const hits = new Set(keySets.filter((x) => inAll(x.have, keys)).map((x) => x.id));
    const chips = [...lib.entries()].map(([k, x]) => {
      const on = keys.includes(k);
      const want = on ? keys : keys.concat(k);
      const n = keySets.filter((s) => inAll(s.have, want)).length;
      return { key: k, tag: x.tag, songs: x.songs, n, on };
    }).sort(byUse);
    return { sel: keys, hits, chips, active: keys.length > 0 };
  }

  /** Klíč v sessionStorage karty: vybrané klíče štítků filtru (JSON pole). */
  const FILTER_KEY = 'lyricon:tag-filter';

  /**
   * Výběr filtru knihovny (UX 4.2). `sel` = co uživatel vybral; vykreslení ho jen čte
   * (view), takže štítek, který v knihovně na chvíli není (jiná karta, synchronizace, Vrátit), nefiltruje,
   * ale po návratu se filtr zase uplatní. Štítky mimo knihovnu z výběru vypadnou až akcí uživatele
   * (toggle podle zobrazeného výběru, clear) nebo při obnovení po načtení stránky (restore).
   * S `storage` (sessionStorage karty) si výběr pamatuje přes obnovení stránky (telefon kartu na pozadí
   * zahodí a po návratu ji načte znovu); prázdný výběr klíč smaže.
   * @param {{ getItem(k: string): string | null, setItem(k: string, v: string): void, removeItem(k: string): void } | null} [storage]
   */
  function createFilter(storage = null) {
    /** @param {string[]} sel */
    const save = (sel) => {
      if (!storage) return;
      try {
        if (sel.length) storage.setItem(FILTER_KEY, JSON.stringify(sel));
        else storage.removeItem(FILTER_KEY);
      } catch {
        /* nedostupné úložiště: filtr jen do obnovení stránky */
      }
    };
    return {
      open: false,
      /** @type {string[]} */
      sel: [],
      /** Filtr pro vykreslení, výběr nemění. @param {{ id: string, g?: string[] }[]} songs @param {TagLib} lib */
      view(songs, lib) {
        return filter(songs, this.sel, lib);
      },
      /** Klik na čip: přidá nebo odebere štítek k zobrazenému výběru. @param {ReturnType<typeof filter>} filt @param {string} key */
      toggle(filt, key) {
        this.sel = filt.sel.includes(key) ? filt.sel.filter((k) => k !== key) : filt.sel.concat(key);
        save(this.sel);
      },
      clear() {
        this.sel = [];
        save(this.sel);
      },
      /**
       * Po načtení stránky: výběr z úložiště karty, bez štítků, které v knihovně už nejsou (tiše).
       * @param {TagLib} lib
       */
      restore(lib) {
        if (!storage) return;
        /** @type {unknown} */
        let raw = null;
        try {
          const v = storage.getItem(FILTER_KEY);
          raw = v === null ? null : JSON.parse(v);
        } catch {
          raw = null;
        }
        if (raw === null) return;
        const keys = Array.isArray(raw) ? raw.filter((k) => typeof k === 'string' && lib.has(k)) : [];
        this.sel = [...new Set(keys)];
        save(this.sel);
      },
    };
  }

  /** Dlouhý název zkrácený s trojtečkou. @param {string} tag @param {number} [n] */
  function short(tag, n = CHIP_LEN) {
    const a = Array.from(tag);
    return a.length <= n ? tag : a.slice(0, n - 1).join('').trimEnd() + '…';
  }

  /** @param {string} t */
  function q(t) {
    return '„' + (String(t).trim() || 'Bez názvu') + '“';
  }

  /**
   * Lišta po změně štítků jedné písně od AI (UX štítků kap. 6).
   * @param {string[]} before @param {string[]} after @param {string} title
   */
  function aiText(before, after, title) {
    const bk = new Set(before.map(G.key));
    const ak = new Set(after.map(G.key));
    const added = after.filter((t) => !bk.has(G.key(t)));
    const removed = before.filter((t) => !ak.has(G.key(t)));
    if (added.length === 1 && !removed.length) return 'AI přidala štítek ' + q(added[0]) + ' k ' + q(title) + '.';
    if (removed.length === 1 && !added.length) return 'AI odebrala štítek ' + q(removed[0]) + ' z ' + q(title) + '.';
    return 'AI změnila štítky u ' + q(title) + '.';
  }

  /** Klíče štítků, které v `after` přibyly proti `before` (✦ u čipu po změně od AI). @param {string[]} before @param {string[]} after */
  function addedKeys(before, after) {
    const bk = new Set(before.map(G.key));
    return after.map(G.key).filter((k) => !bk.has(k));
  }

  const api = { FILTER_KEY, MAX_SUGGEST, CHIP_LEN, COUNTER_FROM, display, unify, fieldText, counter, suggest, filter, createFilter, short, aiText, addedKeys };
  LC.tagui = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
