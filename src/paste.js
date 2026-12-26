// @ts-check
// Rozdělení vloženého textu na části a řádky (plán kap. 2.4, UX kap. 3.2).
//  - každý neprázdný řádek textu = řádek písně (text se nemění, jen se oříznou mezery na krajích),
//  - prázdný řádek = hranice části,
//  - krátký samostatný řádek, který vypadá jako název ([Refrén], Refrén:, R:, Sloka 2, 2., Mezihra)
//    = název části, ne verš.
(function (LC) {
  'use strict';
  const U = LC.util;

  // Známé názvy částí (malými písmeny). Volitelně s číslem a dvojtečkou/tečkou.
  const NAMES = [
    'sloka', 'refrén', 'refren', 'předrefrén', 'predrefren', 'mezihra', 'bridge', 'most',
    'intro', 'outro', 'předehra', 'dohra', 'coda', 'kóda', 'verse', 'chorus', 'pre-chorus',
    'prechorus', 'interlude', 'recitativ',
  ];
  const NAMED_RE = new RegExp('^(' + NAMES.map(escapeRe).join('|') + ')(\\s+\\d{1,2})?\\s*[:.]?$', 'i');
  const SHORT_RE = /^(R|S|Ref|Rf)(\s*\d{1,2})?\s*[:.]$/i; // R:, R1:, Ref:, S2.
  const R_ALONE_RE = /^R\d{0,2}$/; // R, R2 (jen velké R)
  const NUM_RE = /^(\d{1,2})\.$/; // 2.
  const BRACKET_RE = /^\[([^\[\]]{1,40})\]$/; // [Refrén]
  const COLON_RE = /^([^:]{1,24}):$/; // Cokoli krátkého s dvojtečkou na konci

  /** @param {string} s */
  function escapeRe(s) {
    return s.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');
  }

  /**
   * Je řádek názvem části? Vrací název, nebo null.
   * @param {string} line už oříznutý řádek
   * @returns {string | null}
   */
  function headingOf(line) {
    if (!line || line.length > 40) return null;
    let m = BRACKET_RE.exec(line);
    if (m) return m[1].trim() || null;
    m = NUM_RE.exec(line);
    if (m) return 'Sloka ' + Number(m[1]);
    m = SHORT_RE.exec(line);
    if (m) {
      const kind = m[1].toLowerCase() === 's' ? 'Sloka' : 'Refrén';
      return m[2] ? kind + ' ' + Number(m[2]) : kind;
    }
    if (R_ALONE_RE.test(line)) return line.length > 1 ? 'Refrén ' + Number(line.slice(1)) : 'Refrén';
    if (NAMED_RE.test(line)) return line.replace(/\s*[:.]$/, '');
    m = COLON_RE.exec(line);
    // „Cokoli:“ jen když jsou to nejvýš 3 slova (jinak je to spíš verš končící dvojtečkou).
    if (m && m[1].trim().split(/\s+/).length <= 3) return m[1].trim();
    return null;
  }

  /**
   * @param {string} text
   * @returns {{ t: string, lines: string[] }[]} části s názvem (prázdný = doplní se číslo sloky)
   */
  function parseText(text) {
    const rows = String(text).replace(/\r\n?/g, '\n').split('\n');
    /** @type {{ t: string, lines: string[] }[]} */
    const parts = [];
    /** @type {{ t: string, lines: string[] } | null} */
    let cur = null;
    for (const raw of rows) {
      const line = U.cleanLine(raw).trim();
      if (!line) {
        cur = null;
        continue;
      }
      const h = headingOf(line);
      if (h !== null) {
        // Název na začátku nové části, nebo uprostřed části (začne novou).
        if (cur && cur.lines.length === 0 && !cur.t) cur.t = h;
        else {
          cur = { t: h, lines: [] };
          parts.push(cur);
        }
        continue;
      }
      if (!cur) {
        cur = { t: '', lines: [] };
        parts.push(cur);
      }
      cur.lines.push(line);
    }
    // Názvy bez čísla doplnit: „Sloka N“ podle pořadí nepojmenovaných částí.
    let n = 0;
    for (const p of parts) {
      if (!p.t) p.t = 'Sloka ' + ++n;
      else if (/^sloka \d+$/i.test(p.t)) n = Math.max(n, Number(p.t.split(/\s+/)[1]));
      p.t = U.cutChars(p.t, U.LIMITS.title);
    }
    return parts.filter((p) => p.lines.length > 0 || p.t);
  }

  const api = { parseText, headingOf };
  LC.paste = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
