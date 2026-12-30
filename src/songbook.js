// @ts-check
// Zpěvník a pořadí písní (UX zkoušky/koncertu kap. 3.7, 4, 6, tech kap. 3.2, 4): výběr písní podle
// štítku, pořadí a vynechané písně, číslování, obsah, text „Kopírovat pořadí“, krok stránky při hraní,
// možnosti a texty zpěvníku.
// Jen výpočty bez DOM (testy v Node); vykreslení v src/app.js.
// Pořadí patří zařízení, ne písni: localStorage lyricon:setlists = { [klíč štítku]: { o, x, t?, u } }.
//  - o = pořadí id písní (i písní, které štítek zrovna nemají – vrátí-li se štítek, píseň se vrátí na místo),
//  - x = vynechané písně, t = název zpěvníku, u = čas poslední změny (ořez na MAX_LISTS nejdéle nepoužitých).
// Formát písně (lc1), synchronizace ani MCP se tím nemění.
(function (LC) {
  'use strict';
  const G = LC.tags;

  /** Klíč v localStorage. */
  const KEY = 'lyricon:setlists';
  /** Nejvýš uložených seznamů (štítků); nejdéle nepoužité vypadnou. */
  const MAX_LISTS = 50;
  /** Nejvýš id v jednom seznamu (pojistka proti nafouknutí úložiště). */
  const MAX_IDS = 2000;
  /** Klíč seznamu „Všechny písně“ (prázdný štítek neexistuje, takže se se štítkem nesrazí). */
  const ALL = '';

  /**
   * @typedef {{ id: string, t: string, u: number, g?: unknown, kh?: boolean }} SongRef
   * @typedef {{ o: string[], x: string[], t?: string, u?: number }} Setlist
   * @typedef {{ song: SongRef, on: boolean, n: number }} Item
   */

  /** Název k zobrazení (prázdný = „Bez názvu“, jako LC.text.songTitle). @param {{ t: string }} s */
  function title(s) {
    return String(s.t || '').trim() || 'Bez názvu';
  }

  /** Řazení podle názvu česky, při shodě podle id (stejné pořadí na všech zařízeních). @param {SongRef} a @param {SongRef} b */
  function byTitle(a, b) {
    return title(a).localeCompare(title(b), 'cs') || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  }

  /** Nejnovější první (podle času úpravy), při shodě podle názvu. @param {SongRef} a @param {SongRef} b */
  function byNewest(a, b) {
    return b.u - a.u || byTitle(a, b);
  }

  /**
   * Písně se štítkem (klíč bez rozlišení velikosti písmen); ALL = všechny písně.
   * @template {SongRef} S @param {S[]} songs @param {string} tagKey @returns {S[]}
   */
  function select(songs, tagKey) {
    if (tagKey === ALL) return songs.slice();
    return songs.filter((s) => G.of(s).some((t) => G.key(t) === tagKey));
  }

  /** Pole id: jen texty, bez duplicit, nejvýš MAX_IDS. @param {unknown} v @returns {string[]} */
  function idList(v) {
    if (!Array.isArray(v)) return [];
    const out = [];
    const seen = new Set();
    for (const x of v) {
      if (typeof x !== 'string' || !x || seen.has(x)) continue;
      seen.add(x);
      out.push(x);
      if (out.length >= MAX_IDS) break;
    }
    return out;
  }

  /** Uložený seznam po kontrole (cokoli jiného = prázdný). @param {unknown} v @returns {Setlist} */
  function clean(v) {
    const o = v && typeof v === 'object' ? /** @type {Record<string, unknown>} */ (v) : {};
    /** @type {Setlist} */
    const out = { o: idList(o.o), x: idList(o.x) };
    if (typeof o.t === 'string' && o.t.trim()) out.t = o.t.slice(0, 200);
    if (typeof o.u === 'number' && Number.isFinite(o.u)) out.u = o.u;
    return out;
  }

  /**
   * Písně seznamu v pořadí: nejdřív podle uloženého `o`, písně, které v něm nejsou, na konec podle
   * názvu. Vynechané (`x`) mají n = 0, ostatní číslo v pořadí od 1.
   * @param {SongRef[]} songs písně se štítkem (select) @param {Setlist | null | undefined} saved
   * @returns {Item[]}
   */
  function order(songs, saved) {
    const list = clean(saved);
    const byId = new Map(songs.map((s) => [s.id, s]));
    /** @type {SongRef[]} */
    const seq = [];
    for (const id of list.o) {
      const s = byId.get(id);
      if (s) {
        seq.push(s);
        byId.delete(id);
      }
    }
    seq.push(...[...byId.values()].sort(byTitle));
    const off = new Set(list.x);
    let n = 0;
    return seq.map((song) => {
      const on = !off.has(song.id);
      return { song, on, n: on ? ++n : 0 };
    });
  }

  /**
   * Nové `o` po změně zobrazeného pořadí: místa id, které se nezobrazují (píseň bez štítku), zůstanou,
   * zobrazená id se do svých míst doplní v novém pořadí, nová na konec. Nad MAX_IDS vypadnou nejdřív
   * nezobrazená id, která nejsou ani v knihovně (`known`), pak nezobrazená od začátku pořadí,
   * takže se nové pořadí zobrazených písní neztratí.
   * @param {Setlist | null | undefined} saved @param {string[]} visible zobrazené id v novém pořadí
   * @param {Iterable<string>} [known] id všech písní knihovny
   * @returns {Setlist}
   */
  function withOrder(saved, visible, known = []) {
    const list = clean(saved);
    const vis = new Set(visible);
    const queue = visible.slice();
    /** @type {string[]} */
    const o = [];
    for (const id of list.o) {
      if (!vis.has(id)) o.push(id);
      else if (queue.length) o.push(/** @type {string} */ (queue.shift()));
    }
    o.push(...queue);
    return { ...list, o: idList(fit(o, vis, new Set(known))) };
  }

  /**
   * Zkrátí pořadí na MAX_IDS: nejdřív vyhodí nezobrazená id mimo knihovnu, pak nezobrazená od začátku.
   * @param {string[]} o @param {Set<string>} vis @param {Set<string>} known @returns {string[]}
   */
  function fit(o, vis, known) {
    let extra = o.length - MAX_IDS;
    if (extra <= 0) return o;
    for (const keep of [(/** @type {string} */ id) => known.has(id), () => false]) {
      o = o.filter((id) => {
        if (extra <= 0 || vis.has(id) || keep(id)) return true;
        extra -= 1;
        return false;
      });
    }
    return o;
  }

  /**
   * Přesune píseň o `delta` míst v zobrazeném pořadí (na krajích beze změny).
   * Vrací nový seznam a novou pozici (od 0), nebo null, když se nic nepohne.
   * @param {Setlist | null | undefined} saved @param {Item[]} items @param {string} id @param {number} delta
   * @param {Iterable<string>} [known] id všech písní knihovny (viz withOrder)
   * @returns {{ list: Setlist, at: number } | null}
   */
  function move(saved, items, id, delta, known) {
    const ids = items.map((it) => it.song.id);
    const from = ids.indexOf(id);
    if (from < 0) return null;
    const to = Math.max(0, Math.min(ids.length - 1, from + delta));
    if (to === from) return null;
    ids.splice(from, 1);
    ids.splice(to, 0, id);
    return { list: withOrder(saved, ids, known), at: to };
  }

  /**
   * Zařadí / vynechá píseň.
   * @param {Setlist | null | undefined} saved @param {string} id @param {boolean} on
   * @returns {Setlist}
   */
  function setOn(saved, id, on) {
    const list = clean(saved);
    const x = list.x.filter((y) => y !== id);
    if (!on) x.push(id);
    return { ...list, x: idList(x) };
  }

  /**
   * Seřadí zobrazené písně jednorázově (podle názvu / nejnovější první); vynechané zůstanou vynechané.
   * @param {Setlist | null | undefined} saved @param {Item[]} items @param {'title' | 'new'} by
   * @param {Iterable<string>} [known] id všech písní knihovny (viz withOrder)
   * @returns {Setlist}
   */
  function sort(saved, items, by, known) {
    const songs = items.map((it) => it.song).sort(by === 'new' ? byNewest : byTitle);
    return withOrder(saved, songs.map((s) => s.id), known);
  }

  /** Počet zařazených písní. @param {Item[]} items */
  function count(items) {
    return items.reduce((n, it) => n + (it.on ? 1 : 0), 0);
  }

  /**
   * Hlášení pro čtečku po přesunu (UX kap. 4): „Noční město je teď 2. z 9.“; vynechaná píseň
   * hlásí místo v seznamu.
   * @param {Item[]} items @param {string} id
   */
  function moved(items, id) {
    const i = items.findIndex((it) => it.song.id === id);
    if (i < 0) return '';
    const it = items[i];
    const name = title(it.song);
    return it.on
      ? name + ' je teď ' + it.n + '. z ' + count(items) + '.'
      : name + ' je teď na ' + (i + 1) + '. místě z ' + items.length + ' (vynechaná).';
  }

  /**
   * Text pro chat kapely (UX kap. 4): název seznamu, pak „1. Název“ zařazených písní, capo jen když
   * je na tomto zařízení > 0 (transpozice je osobní).
   * @param {string} heading @param {Item[]} items @param {(id: string) => number} capoOf
   */
  function copyText(heading, items, capoOf) {
    const lines = items.filter((it) => it.on).map((it) => {
      const c = capoOf(it.song.id);
      return it.n + '. ' + title(it.song) + (c > 0 ? ' (capo ' + c + ')' : '');
    });
    return [heading.trim(), ...lines].filter(Boolean).join('\n') + '\n';
  }

  /**
   * Položky obsahu zpěvníku: číslo písně, název a kotva (#sb-<n>).
   * @param {Item[]} items @returns {{ n: number, title: string, id: string, anchor: string }[]}
   */
  function toc(items) {
    return items.filter((it) => it.on).map((it) => ({ n: it.n, title: title(it.song), id: it.song.id, anchor: 'sb-' + it.n }));
  }

  /**
   * Krok o „stránku“ při hraní (UX kap. 2.2): výška plochy − 2 řádky písně, aspoň jeden řádek.
   * @param {number} viewHeight @param {number} lineHeight
   */
  function pageStep(viewHeight, lineHeight) {
    const lh = Math.max(0, lineHeight);
    return Math.max(lh, Math.round(viewHeight - 2 * lh), 1);
  }

  /**
   * Seznamy pořadí v úložišti zařízení. Bez úložiště (nebo plné) platí do obnovení stránky.
   * @param {{ getItem(k: string): string | null, setItem(k: string, v: string): void } | null} storage @param {() => number} [now]
   */
  function createStore(storage, now = Date.now) {
    /** @type {Record<string, Setlist> | null} */
    let mem = null;
    /** Poslední zápis do úložiště selhal (plné): platí paměť. */
    let failed = false;
    /** @returns {Record<string, Setlist>} */
    const readAll = () => {
      /** @type {string | null} */
      let raw = null;
      try {
        raw = storage ? storage.getItem(KEY) : null;
      } catch {
        /* nedostupné úložiště: jen paměť */
      }
      // Bez záznamu (bez úložiště) nebo po nepovedeném zápisu platí, co je v paměti.
      if (mem && (failed || raw === null || raw === undefined)) return mem;
      if (raw === null || raw === undefined) return {};
      try {
        const v = JSON.parse(raw);
        if (v && typeof v === 'object' && !Array.isArray(v)) return v;
      } catch {
        /* poškozený záznam: jako prázdný */
      }
      return {};
    };
    return {
      /** Uložený seznam štítku (nikdy null). @param {string} tagKey @returns {Setlist} */
      get(tagKey) {
        const all = readAll();
        return clean(Object.prototype.hasOwnProperty.call(all, tagKey) ? all[tagKey] : null);
      },
      /**
       * Uloží seznam štítku; nad MAX_LISTS vypadnou nejdéle nepoužité.
       * @param {string} tagKey @param {Setlist} list
       */
      set(tagKey, list) {
        const all = readAll();
        // Bez prototypu: štítek „__proto__“ je obyčejný klíč.
        /** @type {Record<string, Setlist>} */
        const next = Object.create(null);
        for (const [k, v] of Object.entries(all)) if (k !== tagKey) next[k] = clean(v);
        next[tagKey] = { ...clean(list), u: now() };
        const keys = Object.keys(next).sort((a, b) => (next[b].u || 0) - (next[a].u || 0));
        for (const k of keys.slice(MAX_LISTS)) delete next[k];
        mem = next;
        try {
          if (storage) storage.setItem(KEY, JSON.stringify(next));
          failed = false;
        } catch {
          /* plné úložiště: platí do obnovení stránky */
          failed = true;
        }
      },
    };
  }

  // ---------- zpěvník (UX koncertu kap. 3.7, 6; tech kap. 4) ----------

  /** Klíč možností zpěvníku v localStorage (nastavení zařízení, ne štítku). */
  const OPTIONS_KEY = 'lyricon:songbook';
  /** Velikost textu písně v tisku (pt): Menší / Běžné / Větší. */
  const FONT_PT = { s: 10.5, m: 12, l: 14 };

  /**
   * @typedef {{ cover: boolean, num: boolean, chords: boolean | null, key: boolean, pages: 'flow' | 'page', font: 's' | 'm' | 'l' }} BookOptions
   * chords null = podle Zobrazit akordy na zařízení.
   */

  /**
   * Možnosti zpěvníku z úložiště po kontrole (neznámé nebo chybějící = výchozí).
   * @param {unknown} raw JSON text nebo objekt @returns {BookOptions}
   */
  function options(raw) {
    /** @type {Record<string, unknown>} */
    let o = {};
    try {
      const v = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (v && typeof v === 'object' && !Array.isArray(v)) o = /** @type {Record<string, unknown>} */ (v);
    } catch {
      /* poškozený záznam: výchozí možnosti */
    }
    return {
      cover: o.cover !== false,
      num: o.num !== false,
      chords: typeof o.chords === 'boolean' ? o.chords : null,
      key: o.key !== false,
      pages: o.pages === 'page' ? 'page' : 'flow',
      font: o.font === 's' || o.font === 'l' ? o.font : 'm',
    };
  }

  /** „1 píseň“, „3 písně“, „5 písní“. @param {number} n */
  function songsWord(n) {
    return n + (n === 1 ? ' píseň' : n >= 2 && n <= 4 ? ' písně' : ' písní');
  }

  /** Hlavička obrazovky: „Zpěvník · 9 písní“. @param {number} n */
  function heading(n) {
    return 'Zpěvník · ' + songsWord(n);
  }

  /** Podtitul titulní strany: „9 písní · 28. 12. 2026“. @param {number} n @param {Date} date */
  function coverLine(n, date) {
    return songsWord(n) + ' · ' + date.getDate() + '. ' + (date.getMonth() + 1) + '. ' + date.getFullYear();
  }

  /**
   * Popisek pod volbou Transpozice a capo (UX 3.7): které vybrané písně mají na zařízení posun.
   * @param {{ title: string, t: number, c: number }[]} songs jen písně s akordy, v pořadí zpěvníku
   */
  function keyNote(songs) {
    const hit = songs.filter((s) => s.t || s.c);
    if (!hit.length) return 'Žádná vybraná píseň nemá transpozici ani capo.';
    const one = (/** @type {{ title: string, t: number, c: number }} */ s) =>
      s.title + ' (' + [s.t ? LC.chordui.signed(s.t) : '', s.c ? 'capo ' + s.c : ''].filter(Boolean).join(', ') + ')';
    const shown = hit.slice(0, 3).map(one).join(', ');
    const rest = hit.length - 3;
    return 'Týká se ' + hit.length + (hit.length === 1 ? ' písně: ' : ' písní: ') + shown + (rest > 0 ? ' a další ' + rest : '') + '.';
  }

  /**
   * Věta pod volbou S akordy, když mají některé vybrané písně akordy schované (pole písně `kh`):
   * u jediné písně zpěvníku odkaz, kde se akordy zapnou, jinak počet. Bez schovaných písní ''.
   * @param {number} hidden počet písní se schovanými akordy @param {boolean} one zdroj Jen píseň
   */
  function hiddenNote(hidden, one) {
    if (!hidden) return '';
    if (one) return 'Akordy v této písni jsou schované. Zapneš je v Píseň → Akordy v této písni.';
    return 'U ' + hidden + (hidden === 1 ? ' písně' : ' písní') + ' jsou akordy schované.';
  }

  /**
   * Výchozí volba Akordy zpěvníku: uložená volba, jinak Zobrazit akordy zařízení. Zdroj Jen píseň se
   * schovanými akordy začíná Bez akordů, dokud uživatel v tomto zpěvníku nezvolí sám (`picked`) –
   * odvozená volba se neukládá, aby neovlivnila další zpěvníky.
   * @param {boolean | null} saved uložená volba @param {boolean} device Zobrazit akordy
   * @param {{ hiddenOne: boolean, picked: boolean }} ctx
   */
  function chordsShown(saved, device, ctx) {
    if (ctx.hiddenOne && !ctx.picked) return false;
    return saved === null ? device : saved;
  }

  /**
   * Píseň v zpěvníku chybí (nejde načíst): „1 píseň se nepodařilo načíst a ve zpěvníku chybí: A.“
   * @param {string[]} titles
   */
  function brokenNote(titles) {
    if (!titles.length) return '';
    return songsWord(titles.length) + ' se nepodařilo načíst a ve zpěvníku chybí: ' + titles.join(', ') + '.';
  }

  /**
   * Platforma jen pro text nápovědy k PDF (UX 6.2).
   * @param {{ userAgent?: string, platform?: string, maxTouchPoints?: number }} nav
   * @returns {'ios' | 'android' | 'other'}
   */
  function platformOf(nav) {
    const ua = nav.userAgent || '';
    if (/iPad|iPhone|iPod/.test(ua) || (nav.platform === 'MacIntel' && (nav.maxTouchPoints || 0) > 1)) return 'ios';
    if (/Android/.test(ua)) return 'android';
    return 'other';
  }

  /** Věta nápovědy k PDF podle platformy (UX 6.2). @param {'ios' | 'android' | 'other'} p */
  function pdfHint(p) {
    if (p === 'ios') return 'V náhledu tisku klepni na Sdílet ↑ → Uložit do Souborů. Vznikne PDF. Když se okno tisku neotevře, otevři Lyricon v Safari.';
    if (p === 'android') return 'V okně tisku zvol tiskárnu „Uložit jako PDF“.';
    return 'V okně tisku zvol „Uložit jako PDF“ a vypni Záhlaví a zápatí.';
  }

  /**
   * Název zpěvníku: zadaný název, jinak název štítku; u jedné písně a všech písní bez názvu prázdný
   * (titulní strana pak má nadpis „Zpěvník“).
   * @param {string | undefined} typed @param {string} tagName
   */
  function bookTitle(typed, tagName) {
    return String(typed || '').trim() || tagName.trim();
  }

  const api = {
    KEY, MAX_LISTS, MAX_IDS, ALL, title, byTitle, byNewest, select, clean, order, withOrder, move, setOn, sort, count, moved,
    copyText, toc, pageStep, createStore,
    OPTIONS_KEY, FONT_PT, options, songsWord, heading, coverLine, keyNote, hiddenNote, chordsShown, brokenNote, platformOf, pdfHint, bookTitle,
  };
  LC.songbook = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
