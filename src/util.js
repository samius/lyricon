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
  const ID_CHARS = '0123456789abcdefghijklmnopqrstuvwxyz';

  /** @param {number} n */
  function idFromNumber(n) {
    return n.toString(36);
  }

  /** @param {string} id */
  function idToNumber(id) {
    return parseInt(id, 36);
  }

  /**
   * Náhodné ID písně (10 znaků base36).
   * @param {() => number} [rng] vrací číslo z [0, 1)
   */
  function randomSongId(rng) {
    let s = '';
    for (let i = 0; i < 10; i++) {
      let r;
      if (rng) r = Math.floor(rng() * 36);
      else if (globalThis.crypto && globalThis.crypto.getRandomValues) {
        const b = new Uint8Array(1);
        do globalThis.crypto.getRandomValues(b); while (b[0] >= 252);
        r = b[0] % 36;
      } else r = Math.floor(Math.random() * 36);
      s += ID_CHARS[r];
    }
    return s;
  }

  // Konce řádků včetně U+2028/U+2029 (zapsané přes kód, ať zdroják zůstane čistý ASCII v regexech).
  const LINE_BREAKS = new RegExp('\\r\\n|[\\r\\n' + String.fromCharCode(0x2028, 0x2029) + ']', 'g');

  // Řídicí znaky kromě tabulátoru (a u poznámek kromě \n).
  const CTRL_LINE = /[\u0000-\u0008\u000a-\u001f\u007f]/;
  const CTRL_NOTE = /[\u0000-\u0008\u000b-\u001f\u007f]/;

  /**
   * Text jednoho řádku: konce řádků na mezeru, ostatní řídicí znaky pryč, zkrátit na limit.
   * Jinak se nic nemění (diakritika, uvozovky, mezery uvnitř).
   * @param {string} s @param {number} [max]
   */
  function cleanLine(s, max = LIMITS.lineText) {
    const out = String(s)
      .replace(LINE_BREAKS, ' ')
      .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '');
    return cutChars(out, max);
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

  const api = {
    FORMAT_VERSION, LONG_URL, LIMITS, LcError, has, isObj,
    ID_RE, SONG_ID_RE, MAX_NX, CTRL_LINE, CTRL_NOTE,
    idFromNumber, idToNumber, randomSongId, cleanLine, cleanNote, cleanSign, isSign, cutChars, shortDate,
  };
  LC.util = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
