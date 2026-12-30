// @ts-check
// Společné konstanty, chyby a drobné pomocné funkce.
(function (LC) {
  'use strict';

  /** Aktuální verze schématu odkazu (`lc1`). */
  const FORMAT_VERSION = 1;

  /** Nad tolik znaků odkazu upozorní sdílení na možné zkrácení (plán kap. 3.2). */
  const LONG_URL = 8000;

  /** Limity nedůvěryhodného vstupu (plán kap. 3.3). */
  const LIMITS = Object.freeze({
    fragmentChars: 4 * 1024 * 1024,
    jsonBytes: 2 * 1024 * 1024,
    parts: 500,
    lines: 5000,
    variants: 20000,
    combos: 2000,
    comboLines: 500,
    lineText: 2000,
    note: 10000,
    title: 300,
    extraJson: 10000,
    extraDepth: 8,
    /** Formát pro kapelu (docs/url-format.md kap. 2a): hlasy u srdíčka, akordy na řádek, délka akordu. */
    voters: 20,
    chords: 200,
    chordText: 16,
    /** Soubor .lyricon (plán kap. 6.3). */
    fileBytes: 4 * 1024 * 1024,
  });

  /**
   * Chyba s kódem, podle kterého UI vybere text (UX kap. 10.4).
   * Kódy: not-lyricon, bad-file, newer-version, corrupt, too-large, invalid, unsupported, limit, op.
   */
  class LcError extends Error {
    /** @param {string} code @param {string} [message] */
    constructor(code, message) {
      super(message || code);
      this.name = 'LcError';
      this.code = code;
    }
  }

  /** @param {object} obj @param {string} key */
  function has(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  /** @param {unknown} v @returns {v is Record<string, any>} */
  function isObj(v) {
    return typeof v === 'object' && v !== null && !Array.isArray(v);
  }

  const ID_RE = /^[0-9a-z]{1,8}$/;
  const SONG_ID_RE = /^[0-9a-z]{6,32}$/;
  /** Horní mez čítače ID: všechna ID mají nejvýš 8 znaků base36 (nx = 36^8 = čítač vyčerpán). */
  const MAX_NX = 36 ** 8;

  /** @param {number} n */
  function idFromNumber(n) {
    return n.toString(36);
  }

  /** @param {string} id */
  function idToNumber(id) {
    return parseInt(id, 36);
  }

  /**
   * Nové ID písně: UUID verze 4 zapsané jako 32 malých hex znaků bez pomlček (vejde se do SONG_ID_RE,
   * verze formátu se nemění). Stará 10znaková ID dál platí. Jediné místo, kde ID písně vzniká
   * (nová píseň i každá kopie – kopie nese v `o` původní ID).
   * @param {() => number} [rng] vrací číslo z [0, 1) (jen pro testy: deterministická ID)
   * @param {{ randomUUID?: () => string, getRandomValues?: (b: Uint8Array) => Uint8Array }} [cr]
   *   zdroj náhody (výchozí globalThis.crypto; pro testy záložní cesty)
   */
  function randomSongId(rng, cr = globalThis.crypto) {
    if (!rng && cr && typeof cr.randomUUID === 'function') return cr.randomUUID().replace(/-/g, '');
    const b = new Uint8Array(16);
    if (!rng && cr && typeof cr.getRandomValues === 'function') cr.getRandomValues(b);
    else for (let i = 0; i < 16; i++) b[i] = Math.floor((rng || Math.random)() * 256);
    b[6] = (b[6] & 0x0f) | 0x40; // verze 4
    b[8] = (b[8] & 0x3f) | 0x80; // varianta RFC 4122 (10xx)
    let s = '';
    for (const x of b) s += x.toString(16).padStart(2, '0');
    return s;
  }

  /**
   * Nové ID písně, které ještě není obsazené.
   * @param {(id: string) => boolean} [taken] @param {() => number} [rng]
   */
  function newSongId(taken, rng) {
    let id;
    do id = randomSongId(rng); while (taken && taken(id));
    return id;
  }

  // Konce řádků včetně U+2028/U+2029 (zapsané přes kód, ať zdroják zůstane čistý ASCII v regexech).
  const LINE_BREAKS = new RegExp('\\r\\n|[\\r\\n' + String.fromCharCode(0x2028, 0x2029) + ']', 'g');

  // Řídicí znaky kromě tabulátoru (a u poznámek kromě \n).
  const CTRL_LINE = /[\u0000-\u0008\u000a-\u001f\u007f]/;
  const CTRL_NOTE = /[\u0000-\u0008\u000b-\u001f\u007f]/;

  /**
   * Text jednoho řádku: konce řádků na mezeru, ostatní řídicí znaky pryč, NFC (rozložená diakritika,
   * např. vložená z macOS, se složí – pozice akordů a důrazu se počítají v NFC), zkrátit na limit.
   * Jinak se nic nemění (diakritika, uvozovky, mezery uvnitř).
   * @param {string} s @param {number} [max]
   */
  function cleanLine(s, max = LIMITS.lineText) {
    const out = String(s)
      .replace(LINE_BREAKS, ' ')
      .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
      .normalize('NFC');
    return cutChars(out, max);
  }

  /** Znaky, které v řádku nejsou vidět: mezery (i NBSP), nulová šířka, měkký spojovník, směr textu, BOM. */
  const INVISIBLE = /[\s\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0]/gu;

  /**
   * Je text řádku prázdný? Po odstranění mezer a neviditelných znaků (vložený text, iOS) nic nezbude.
   * @param {string} s
   */
  function isBlank(s) {
    return String(s).replace(INVISIBLE, '') === '';
  }

  /**
   * Pozice v textu po cleanLine: kolik UTF-16 jednotek zabere vyčištěný úsek před `pos`. Textarea drží text,
   * jak ho prohlížeč dostal (třeba NFD), uložený text je NFC – kurzor se musí přepočítat. Bez zkrácení na limit.
   * @param {string} s @param {number} pos
   */
  function cleanPos(s, pos) {
    return cleanLine(String(s).slice(0, Math.max(0, pos)), Infinity).length;
  }

  /**
   * Kurzor po spojení dvou řádků (Backspace na začátku řádku): konec předchozího řádku ve spojeném textu po
   * cleanLine. Kombinující znak na začátku dalšího řádku se složí s posledním písmenem předchozího, kurzor
   * pak stojí za složeným písmenem. @param {string} prev @param {string} next
   */
  function joinPos(prev, next) {
    return cleanPos(String(prev) + String(next), String(prev).length);
  }

  /** Víceřádkový text (poznámka): \r\n → \n, řídicí znaky pryč. @param {string} s */
  function cleanNote(s) {
    const out = String(s)
      .replace(/\r\n?/g, '\n')
      .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '');
    return cutChars(out, LIMITS.note);
  }

  /** Zkrátí na `max` UTF-16 jednotek, nerozdělí náhradní pár. @param {string} s @param {number} max */
  function cutChars(s, max) {
    if (s.length <= max) return s;
    let end = max;
    const c = s.charCodeAt(end - 1);
    if (c >= 0xd800 && c <= 0xdbff) end--;
    return s.slice(0, end);
  }

  /**
   * Iniciály autora poznámky (UX 8.1): 1–3 písmena jakékoli abecedy, velkými. Mezery, tečky,
   * číslice a jiné znaky se tiše zahodí („t. k.“ → „TK“), nad 3 písmena se zkrátí.
   * @param {unknown} s
   */
  function cleanSign(s) {
    const letters = String(s === undefined || s === null ? '' : s).toUpperCase().match(/\p{L}\p{M}*/gu) || [];
    return letters.slice(0, 3).join('');
  }

  /** Jsou to platné iniciály (neprázdné, už vyčištěné)? @param {unknown} v */
  function isSign(v) {
    return typeof v === 'string' && v !== '' && v.length <= 24 && cleanSign(v) === v;
  }

  /** Datum „26. 12.“ pro název kopie. @param {number} ms */
  function shortDate(ms) {
    const d = new Date(ms);
    return d.getDate() + '. ' + (d.getMonth() + 1) + '.';
  }

  /**
   * Souběh načítání: z několika rychle po sobě spuštěných volání se uplatní jen výsledek posledního
   * (čítač generací). Starší volání, které doběhne později, výsledek zahodí (`apply` se nezavolá) a počká
   * na nejnovější, takže `await` po něm vidí aktuální stav. Chybu svého načtení starší volání spolkne
   * (počká na nejnovější); chyba nejnovějšího volání se propaguje.
   * @template T
   * @param {() => Promise<T>} load @param {(v: T) => void} apply
   * @returns {() => Promise<void>}
   */
  function latestOnly(load, apply) {
    let gen = 0;
    /** @type {Promise<void>} */
    let last = Promise.resolve();
    return function run() {
      const my = ++gen;
      const p = (async () => {
        let v;
        try {
          v = await load();
        } catch (e) {
          // Chyba staršího volání nevadí, když mezitím běží novější: jen počká na něj.
          if (my === gen) throw e;
          await last;
          return;
        }
        if (my === gen) apply(v);
        else await last;
      })();
      last = p;
      return p;
    };
  }

  const api = {
    latestOnly, FORMAT_VERSION, LONG_URL, LIMITS, LcError, has, isObj,
    ID_RE, SONG_ID_RE, newSongId, MAX_NX, CTRL_LINE, CTRL_NOTE,
    idFromNumber, idToNumber, randomSongId, cleanLine, isBlank, cleanPos, joinPos, cleanNote, cleanSign, isSign, cutChars, shortDate,
  };
  LC.util = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
