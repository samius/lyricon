// @ts-check
// Hraní – zkouška a koncert (UX zkoušky/koncertu kap. 2.1, 2.2, 3.3–3.6, 5, 8, 9; tech kap. 2): velikost
// písma, klávesy a pedál, zóny ťuku, krok o stránku a přechod na další píseň, texty lišty a karty Další,
// stav běžícího hraní po obnovení stránky.
// Jen výpočty bez DOM (testy v Node); vykreslení v src/app.js.
// Hraní nic nezapisuje do písní: nastavení patří zařízení (localStorage lyricon:stage = { size, mode }),
// běžící hraní kartě (sessionStorage lyricon:stage-run = { src, ids, i, mode }).
(function (LC) {
  'use strict';

  /** Nastavení hraní na tomto zařízení. */
  const KEY = 'lyricon:stage';
  /** Běžící hraní v této kartě (obnovení stránky uprostřed koncertu vrátí na stejnou píseň). */
  const RUN_KEY = 'lyricon:stage-run';
  /** Nápověda zón ťuku se ukázala (jednou na zařízení). */
  const ZONES_KEY = 'lyricon:stage-zones';
  /** Tip „Přidat na plochu“ na iPhonu se ukázal (jednou na zařízení). */
  const IOS_TIP_KEY = 'lyricon:stage-ios-tip';

  /** Stupně písma 1–5 (UX kap. 9): velikost a výška řádku v px (v CSS jako rem). */
  const SIZES = [
    { size: 21, lh: 32 },
    { size: 24, lh: 36 },
    { size: 28, lh: 40 },
    { size: 34, lh: 48 },
    { size: 40, lh: 56 },
  ];
  /** Ťuk = puštění bez pohybu přes 10 px a do 300 ms (UX 3.4). */
  const TAP_MOVE = 10;
  const TAP_MS = 300;
  /** Lišta koncertu se schová po 4 s bez interakce (UX 3.4). */
  const BAR_MS = 4000;
  /** Kurzor myši se na ploše schová po 2 s bez pohybu (UX 3.4). */
  const CURSOR_MS = 2000;
  /** Horní pás pro ukázání lišty (px bez safe area). */
  const TOP_BAND = 56;
  /** Nejvýš písní v jednom hraní (pojistka proti nafouknutí sessionStorage). */
  const MAX_IDS = 2000;

  /** @typedef {'rehearsal' | 'concert'} Mode */
  /** @typedef {{ size: number | null, mode: Mode }} Settings */
  /** @typedef {{ src: string, ids: string[], i: number, mode: Mode }} Run */

  /** @param {unknown} v @returns {Mode} */
  function mode(v) {
    return v === 'concert' ? 'concert' : 'rehearsal';
  }

  /** Stupeň písma 1–5 (cokoli jiného = null, tj. výchozí podle šířky). @param {unknown} v */
  function level(v) {
    return typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= SIZES.length ? v : null;
  }

  /** Nastavení z úložiště (poškozené = výchozí). @param {string | null} raw @returns {Settings} */
  function settings(raw) {
    /** @type {Record<string, unknown>} */
    let o = {};
    try {
      const v = raw ? JSON.parse(raw) : null;
      if (v && typeof v === 'object' && !Array.isArray(v)) o = v;
    } catch {
      /* poškozené nastavení = výchozí */
    }
    return { size: level(o.size), mode: mode(o.mode) };
  }

  /** Výchozí stupeň: telefon (užší než 760 px) 2, tablet a počítač 3 (UX kap. 0, 9). @param {number} width */
  function defaultLevel(width) {
    return width < 760 ? 2 : 3;
  }

  /** Stupeň k použití. @param {Settings} s @param {number} width */
  function sizeOf(s, width) {
    return s.size || defaultLevel(width);
  }

  /** Stupeň o `delta` výš / níž (na krajích beze změny). @param {number} lvl @param {number} delta */
  function stepLevel(lvl, delta) {
    return Math.min(SIZES.length, Math.max(1, lvl + delta));
  }

  /**
   * Klávesa → akce hraní (UX 2.2, 3.5; tech 2.2). Podržená klávesa (repeat) a zkratky s Ctrl/⌘/Alt nic.
   * `+` a `−` podle e.key (na české klávesnici je + na klávese 1).
   * @param {{ key: string, shiftKey?: boolean, ctrlKey?: boolean, metaKey?: boolean, altKey?: boolean, repeat?: boolean }} e
   * @returns {'next' | 'prev' | 'nextSong' | 'prevSong' | 'home' | 'end' | 'bigger' | 'smaller' | 'exit' | null}
   */
  function keyAction(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return null;
    if (e.key === 'Escape') return 'exit';
    if (e.repeat) return null;
    switch (e.key) {
      case 'PageDown': case 'ArrowDown': case 'ArrowRight': case 'Enter':
        return 'next';
      case ' ': case 'Spacebar':
        return e.shiftKey ? 'prev' : 'next';
      case 'PageUp': case 'ArrowUp': case 'ArrowLeft':
        return 'prev';
      case 'Home':
        return 'home';
      case 'End':
        return 'end';
      case 'n': case 'N':
        return 'nextSong';
      case 'p': case 'P':
        return 'prevSong';
      case '+': case '=':
        return 'bigger';
      case '-': case '−': case '_':
        return 'smaller';
      default:
        return null;
    }
  }

  /**
   * Ťuk (bez pohybu a krátký)? Souřadnice a časy z pointerdown a pointerup.
   * @param {{ x: number, y: number, t: number }} down @param {{ x: number, y: number, t: number }} up
   */
  function isTap(down, up) {
    return Math.hypot(up.x - down.x, up.y - down.y) <= TAP_MOVE && up.t - down.t <= TAP_MS;
  }

  /**
   * Zóna ťuku (UX 3.4): horní pás = ovládání, levá třetina šířky = zpět, zbytek = dál.
   * @param {number} x @param {number} y @param {number} width @param {number} [band] výška horního pásu
   * @returns {'controls' | 'prev' | 'next'}
   */
  function zone(x, y, width, band = TOP_BAND) {
    if (y < band) return 'controls';
    return x < width / 3 ? 'prev' : 'next';
  }

  /**
   * Co udělá Dál (UX 2.2): posun o stránku, nebo – když je karta Další už celá vidět – další píseň
   * (na poslední písni nic). Cíl z aktuální polohy, ne z čítače stránek.
   * @param {{ top: number, view: number, height: number, cardBottom: number, step: number, last: boolean }} p
   *   top = scrollTop, view = výška plochy, height = scrollHeight, cardBottom = spodní hrana karty v obsahu
   * @returns {{ kind: 'scroll', top: number } | { kind: 'song' } | { kind: 'none' }}
   */
  function forward(p) {
    const max = Math.max(0, p.height - p.view);
    if (p.cardBottom <= p.top + p.view + 1 || p.top >= max - 1) return p.last ? { kind: 'none' } : { kind: 'song' };
    return { kind: 'scroll', top: Math.min(max, p.top + p.step) };
  }

  /**
   * Co udělá Zpět (UX 2.2): posun o stránku zpět, na začátku písně předchozí píseň (na její konec),
   * na první písni nic.
   * @param {{ top: number, step: number, first: boolean }} p
   * @returns {{ kind: 'scroll', top: number } | { kind: 'song' } | { kind: 'none' }}
   */
  function backward(p) {
    if (p.top <= 1) return p.first ? { kind: 'none' } : { kind: 'song' };
    return { kind: 'scroll', top: Math.max(0, p.top - p.step) };
  }

  /** Pozice v liště: „3/9“ (jedna píseň = ''). @param {number} i od 0 @param {number} n */
  function position(i, n) {
    return n > 1 ? i + 1 + '/' + n : '';
  }

  /** Hlášení přepnutí písně (UX 2.2, 8). @param {number} i od 0 @param {number} n @param {string} title */
  function announceSong(i, n, title) {
    return n > 1 ? 'Píseň ' + (i + 1) + ' z ' + n + ': ' + title : title;
  }

  /** „Velikost písma 4 z 5“. @param {number} lvl */
  function sizeText(lvl) {
    return 'Velikost písma ' + lvl + ' z ' + SIZES.length;
  }

  /** Popisek nerozhodnutého řádku: „2 varianty · nerozhodnuto“ (2–4 varianty, 5+ variant). @param {number} n */
  function undecidedText(n) {
    return n + (n >= 2 && n <= 4 ? ' varianty' : ' variant') + ' · nerozhodnuto';
  }

  /** Nerozhodnutý řádek (UX 3.3): víc variant a ne Rozhodnuto. @param {{ v: string[], d?: unknown }} line */
  function undecided(line) {
    return line.v.length > 1 && !line.d;
  }

  /**
   * Řádek pod názvem (UX 3.3, 7): „Capo 3 · transpozice +2 · štítky Koncert Vánoce“ (části jen když jsou;
   * štítky jen ve zkoušce).
   * @param {string} keyNote „Capo 3 · transpozice +2“ (LC.chordui.readerNote) @param {string[]} tags
   */
  function meta(keyNote, tags) {
    const parts = [];
    if (keyNote) parts.push(parts.length ? keyNote.charAt(0).toLowerCase() + keyNote.slice(1) : keyNote);
    if (tags.length) parts.push('štítky ' + tags.join(', '));
    return parts.join(' · ');
  }

  /** Nadpis nabídky Písně: „KONCERT VÁNOCE · 9 PÍSNÍ“ (verzálky dělá CSS). @param {string} name @param {number} n */
  function listHeading(name, n) {
    const word = n === 1 ? 'píseň' : n >= 2 && n <= 4 ? 'písně' : 'písní';
    return (name ? name + ' · ' : '') + n + ' ' + word;
  }

  /** Popisek pozice pro čtečku: „Píseň 3 z 9: Noční město. Seznam písní“. @param {number} i @param {number} n @param {string} title */
  function positionLabel(i, n, title) {
    return 'Píseň ' + (i + 1) + ' z ' + n + ': ' + title + '. Seznam písní';
  }

  /**
   * Stav běžícího hraní (sessionStorage) po kontrole, nebo null.
   * @param {string | null} raw @returns {Run | null}
   */
  function run(raw) {
    try {
      const v = raw ? JSON.parse(raw) : null;
      if (!v || typeof v !== 'object' || typeof v.src !== 'string' || !Array.isArray(v.ids)) return null;
      const ids = v.ids.filter((/** @type {unknown} */ x) => typeof x === 'string' && x).slice(0, MAX_IDS);
      if (!ids.length) return null;
      const i = Number.isInteger(v.i) ? Math.min(ids.length - 1, Math.max(0, v.i)) : 0;
      return { src: v.src, ids, i, mode: mode(v.mode) };
    } catch {
      return null;
    }
  }

  /** @param {Run} r */
  function runText(r) {
    return JSON.stringify({ src: r.src, ids: r.ids.slice(0, MAX_IDS), i: r.i, mode: r.mode });
  }

  /**
   * Výchozí zdroj písní dialogu Hrát (UX 2.1): štítek filtru knihovny, má-li filtr právě jeden a otevřená
   * píseň ho má; jinak štítek z minula, má-li ho otevřená píseň; jinak jen tato píseň.
   * @param {string[]} filter vybrané klíče filtru @param {string[]} own klíče štítků otevřené písně
   * @param {string | null} last klíč štítku z minula
   * @returns {string} 't:<klíč>' nebo 'one'
   */
  function defaultSource(filter, own, last) {
    if (filter.length === 1 && own.includes(filter[0])) return 't:' + filter[0];
    if (last && own.includes(last)) return 't:' + last;
    return 'one';
  }

  /** iPhone / iPod (fullscreen jen pro video, tech 2.4) – jen pro tip, ne pro rozhodnutí o API. @param {{ userAgent?: string }} nav */
  function isIPhone(nav) {
    return /iPhone|iPod/.test(String(nav.userAgent || ''));
  }

  const api = {
    KEY, RUN_KEY, ZONES_KEY, IOS_TIP_KEY, SIZES, TAP_MOVE, TAP_MS, BAR_MS, CURSOR_MS, TOP_BAND,
    mode, settings, defaultLevel, sizeOf, stepLevel, keyAction, isTap, zone, forward, backward,
    position, announceSong, sizeText, undecidedText, undecided, meta, listHeading, positionLabel, run, runText,
    defaultSource, isIPhone,
  };
  LC.stage = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
