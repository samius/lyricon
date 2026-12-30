// @ts-check
// Validace rozbaleného JSON písně (plán kap. 3.3, body 6–8). Vstup je nedůvěryhodný.
//
// - Strukturální chyba (typy, limity, vazby částí/řádků/variant) → LcError('invalid'),
//   píseň se neotevře, nic se potichu neopravuje.
// - Neplatná kombinace (chybějící řádek, cizí varianta, < 2 řádky, špatné ID) se vynechá
//   s varováním – podle UX 10.4 „Píseň otevřena, ale N kombinací bylo poškozených“.
// - UI stav se ověřuje tolerantně: neplatná část se zahodí.
// - Neznámá pole se zachovají (pro budoucí volitelná pole, např. autora); pole se špatným
//   jménem nebo nad limit velikosti se vynechá s varováním. Pravidlo v docs/url-format.md.
(function (LC) {
  'use strict';
  const U = LC.util;
  const C = LC.canon;
  const L = U.LIMITS;

  const EXTRA_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,31}$/;
  /** Jazyk písně `lg` (kód ISO 639, kap. 2b); výchozí čeština se nezapisuje. */
  const LANG_RE = /^[a-z]{2,3}$/;
  const DEFAULT_LANG = 'cs';
  /** Ruční počet slabik `sy` (kap. 2b): nejvyšší počet a tvar otisku. */
  const SY_MAX = 200;
  const SY_PRINT_RE = /^[0-9a-z]{1,12}$/;
  /** Jména, která by v JS objektu změnila prototyp nebo zastínila jeho vlastnosti. */
  const EXTRA_FORBIDDEN = ['__proto__', 'constructor', 'prototype'];

  /** @param {string} msg @returns {never} */
  function bad(msg) {
    throw new U.LcError('invalid', msg);
  }

  /**
   * @typedef {{ code: string, count: number }} Warning
   */

  /**
   * @param {unknown} input
   * @returns {{ song: Song, warnings: Warning[] }}
   */
  function validateSong(input) {
    /** @type {Record<string, number>} */
    const warn = {};
    const addWarn = (/** @type {string} */ code) => {
      warn[code] = (warn[code] || 0) + 1;
    };

    if (!U.isObj(input)) bad('píseň není objekt');
    const obj = /** @type {Record<string, any>} */ (input);

    /** Zkopíruje přijatelná neznámá pole. @param {Record<string, any>} src @param {string[]} known @param {Record<string, any>} out */
    function extras(src, known, out) {
      for (const k of Object.keys(src)) {
        if (known.includes(k)) continue;
        const v = src[k];
        if (EXTRA_NAME.test(k) && !EXTRA_FORBIDDEN.includes(k) && v !== undefined && depth(v) <= L.extraDepth && JSON.stringify(v).length <= L.extraJson) {
          out[k] = C.sortDeep(v);
        } else addWarn('extra-dropped');
      }
      return out;
    }

    /**
     * Iniciály poznámky `nb` (UX 8.1, volitelné, bez změny verze): platí jen u poznámky; neplatné
     * se zahodí s varováním (poznámka zůstane, jen bez podpisu), bez poznámky se vynechají.
     * @param {Record<string, any>} src @param {Record<string, any>} out
     */
    function sign(src, out) {
      if (src.nb === undefined) return;
      if (!U.isSign(src.nb)) addWarn('sign-dropped');
      else if (out.n) out.nb = src.nb;
    }

    /**
     * Hlasy u srdíčka `hb` (formát pro kapelu, kap. 2a): 1–20 různých platných iniciál, jen se
     * srdíčkem `h`. Neplatné se zahodí s varováním (srdíčko zůstane), bez srdíčka se vynechají.
     * @param {Record<string, any>} src @param {Record<string, any>} out
     */
    function voters(src, out) {
      const hb = src.hb;
      if (hb === undefined) return;
      if (!Array.isArray(hb) || hb.length === 0 || hb.length > L.voters || !hb.every(U.isSign) || new Set(hb).size !== hb.length) {
        addWarn('band-dropped');
      } else if (out.h) out.hb = hb.slice();
    }

    /**
     * Ruční počet slabik `sy` = [n, otisk] (kap. 2b): n celé 0–200, otisk 1–12 znaků [0-9a-z].
     * Neplatný se zahodí s varováním. Jestli otisk sedí s textem, se neřeší tady (LC.stress.manualCount).
     * @param {Record<string, any>} src @param {Record<string, any>} out
     */
    function syllablesOf(src, out) {
      if (src.sy === undefined) return;
      if (validSy(src.sy)) out.sy = [src.sy[0], src.sy[1]];
      else addWarn('stress-dropped');
    }

    /** Akordy `k` (kap. 2a); neplatné se zahodí celé s varováním. @param {Record<string, any>} src @param {Record<string, any>} out */
    function chordsOf(src, out) {
      if (src.k === undefined) return;
      if (validChords(src.k)) out.k = src.k.map((/** @type {[number, string]} */ x) => [x[0], x[1]]);
      else addWarn('band-dropped');
    }

    // --- píseň ---
    const id = obj.id;
    if (typeof id !== 'string' || !U.SONG_ID_RE.test(id)) bad('neplatné id písně');
    const t = text(obj.t, L.title, U.CTRL_LINE, 'název písně');
    if (typeof obj.u !== 'number' || !Number.isFinite(obj.u) || obj.u < 0) bad('neplatný čas změny');
    if (!Number.isInteger(obj.nx) || obj.nx < 1 || obj.nx > U.MAX_NX) bad('neplatný čítač ID');
    /** @type {Record<string, any>} */
    const song = { id, t, u: obj.u, nx: obj.nx };
    if (obj.n !== undefined && obj.n !== '') song.n = text(obj.n, L.note, U.CTRL_NOTE, 'vzkaz k písni');
    sign(obj, song);
    if (obj.f !== undefined && obj.f !== 0) {
      if (obj.f !== 1) bad('neplatný příznak f');
      song.f = 1;
    }
    if (obj.o !== undefined) {
      if (typeof obj.o !== 'string' || !U.SONG_ID_RE.test(obj.o)) bad('neplatný původ o');
      song.o = obj.o;
    }

    /** @type {Set<string>} */
    const ids = new Set();
    let maxId = 0;
    const claim = (/** @type {unknown} */ x, /** @type {string} */ what) => {
      if (typeof x !== 'string' || !U.ID_RE.test(x)) bad('neplatné ID: ' + what);
      if (ids.has(x)) bad('duplicitní ID ' + x);
      ids.add(x);
      maxId = Math.max(maxId, U.idToNumber(x));
      return x;
    };

    // --- části ---
    if (!Array.isArray(obj.p)) bad('chybí části');
    if (obj.p.length > L.parts) bad('příliš mnoho částí');
    if (!U.isObj(obj.r)) bad('chybí řádky');
    if (!U.isObj(obj.a)) bad('chybí varianty');
    const lineKeys = Object.keys(obj.r);
    const varKeys = Object.keys(obj.a);
    if (lineKeys.length > L.lines) bad('příliš mnoho řádků');
    if (varKeys.length > L.variants) bad('příliš mnoho variant');

    /** @type {Set<string>} */
    const seenLines = new Set();
    /** @type {Set<string>} */
    const seenVars = new Set();
    /** @type {Record<string, any>} */
    const r = {};
    /** @type {Record<string, any>} */
    const a = {};
    /** @type {Map<string, string>} varianta → řádek */
    const varLine = new Map();

    song.p = obj.p.map((/** @type {unknown} */ part) => {
      if (!U.isObj(part)) bad('část není objekt');
      const pid = claim(part.i, 'část');
      const pt = text(part.t, L.title, U.CTRL_LINE, 'název části');
      if (!Array.isArray(part.r)) bad('část bez seznamu řádků');
      const pr = part.r.map((/** @type {unknown} */ lid) => {
        if (typeof lid !== 'string' || !U.has(obj.r, lid)) bad('část odkazuje na neexistující řádek');
        if (seenLines.has(lid)) bad('řádek ' + lid + ' je ve více částech');
        seenLines.add(lid);
        claim(lid, 'řádek');
        r[lid] = line(obj.r[lid], lid);
        return lid;
      });
      return extras(part, C.PART_KEYS, { i: pid, t: pt, r: pr });
    });
    if (seenLines.size !== lineKeys.length) bad('řádek, který není v žádné části');
    if (seenVars.size !== varKeys.length) bad('varianta, která není v žádném řádku');
    song.r = r;
    song.a = a;

    /** @param {unknown} ln @param {string} lid */
    function line(ln, lid) {
      if (!U.isObj(ln)) bad('řádek není objekt');
      if (!Array.isArray(ln.v) || ln.v.length === 0) bad('řádek bez variant');
      const v = ln.v.map((/** @type {unknown} */ vid) => {
        if (typeof vid !== 'string' || !U.has(obj.a, vid)) bad('řádek odkazuje na neexistující variantu');
        if (seenVars.has(vid)) bad('varianta ' + vid + ' je ve více řádcích');
        seenVars.add(vid);
        claim(vid, 'varianta');
        varLine.set(vid, lid);
        a[vid] = variant(obj.a[vid]);
        return vid;
      });
      if (typeof ln.m !== 'string' || !v.includes(ln.m)) bad('hlavní varianta nepatří řádku');
      /** @type {Record<string, any>} */
      const out = { m: ln.m, v };
      // Rozhodnuto (kap. 2a): 1 nebo nic; jiná hodnota se zahodí s varováním.
      if (ln.d !== undefined && ln.d !== 0) {
        if (ln.d === 1) out.d = 1;
        else addWarn('band-dropped');
      }
      chordsOf(ln, out);
      return extras(ln, C.LINE_KEYS, out);
    }

    /** @param {unknown} va */
    function variant(va) {
      if (!U.isObj(va)) bad('varianta není objekt');
      /** @type {Record<string, any>} */
      const out = { x: text(va.x, L.lineText, U.CTRL_LINE, 'text varianty') };
      if (flag(va.h, 'srdíčko varianty')) out.h = 1;
      if (va.n !== undefined && va.n !== '') out.n = text(va.n, L.note, U.CTRL_NOTE, 'poznámka varianty');
      sign(va, out);
      voters(va, out);
      chordsOf(va, out);
      syllablesOf(va, out);
      return extras(va, C.VARIANT_KEYS, out);
    }

    // --- kombinace (neplatná se vynechá) ---
    if (obj.c !== undefined) {
      if (!Array.isArray(obj.c)) bad('kombinace nejsou pole');
      if (obj.c.length > L.combos) bad('příliš mnoho kombinací');
      /** @type {Combo[]} */
      const combos = [];
      for (const c of obj.c) {
        const ok = combo(c);
        if (ok) combos.push(ok);
        else addWarn('combo-dropped');
      }
      if (combos.length) song.c = combos;
    }

    /** @param {unknown} c @returns {Combo | null} */
    function combo(c) {
      if (!U.isObj(c) || typeof c.i !== 'string' || !U.ID_RE.test(c.i) || ids.has(c.i)) return null;
      if (!U.isObj(c.m)) return null;
      const keys = Object.keys(c.m);
      if (keys.length < 2 || keys.length > L.comboLines) return null;
      /** @type {Record<string, string>} */
      const m = {};
      for (const lid of keys) {
        const vid = c.m[lid];
        if (!U.has(r, lid) || typeof vid !== 'string' || varLine.get(vid) !== lid) return null;
        m[lid] = vid;
      }
      let ct, cn, ch;
      try {
        ct = text(c.t, L.title, U.CTRL_LINE, 'název kombinace');
        cn = c.n === undefined || c.n === '' ? '' : text(c.n, L.note, U.CTRL_NOTE, 'poznámka kombinace');
        ch = flag(c.h, 'srdíčko kombinace');
      } catch {
        return null;
      }
      ids.add(c.i);
      maxId = Math.max(maxId, U.idToNumber(c.i));
      /** @type {Record<string, any>} */
      const out = { i: c.i, t: ct };
      if (ch) out.h = 1;
      if (cn) out.n = cn;
      sign(c, out);
      out.m = m;
      voters(c, out);
      return /** @type {Combo} */ (extras(c, C.COMBO_KEYS, out));
    }

    // --- čítač ID ---
    if (song.nx <= maxId) {
      song.nx = maxId + 1;
      addWarn('nx-fixed');
    }

    // --- píseň bez částí (cizí odkaz) → prázdná Sloka 1, jako nová píseň ---
    if (song.p.length === 0 && song.nx + 3 <= U.MAX_NX) {
      const [pid, lid, vid] = [0, 1, 2].map((k) => U.idFromNumber(song.nx + k));
      song.nx += 3;
      song.p = [{ i: pid, t: 'Sloka 1', r: [lid] }];
      song.r = { [lid]: { m: vid, v: [vid] } };
      song.a = { [vid]: { x: '' } };
      addWarn('empty-filled');
    }

    // --- UI stav (tolerantně) ---
    if (obj.ui !== undefined) {
      const ui = uiState(obj.ui, r);
      if (ui.dropped) addWarn('ui-dropped');
      if (Object.keys(ui.value).length) song.ui = ui.value;
    }

    // --- štítky: stejná pravidla jako při zadání, delší se zkrátí, 11. a další vypadnou, bez hlášky (UX štítků 6) ---
    if (obj.g !== undefined) {
      const g = LC.tags.normalizeList(obj.g);
      if (g.length) song.g = g;
    }

    // --- důrazné slabiky `st` a jazyk `lg` (kap. 2b): neplatné se zahodí s varováním, výchozí se nezapíše ---
    if (obj.st !== undefined && obj.st !== 0) {
      if (obj.st === 1) song.st = 1;
      else addWarn('stress-dropped');
    }
    if (obj.lg !== undefined) {
      if (typeof obj.lg !== 'string' || !LANG_RE.test(obj.lg)) addWarn('stress-dropped');
      else if (obj.lg !== DEFAULT_LANG) song.lg = obj.lg;
    }

    // --- počet slabik u řádků `sy` (kap. 2b): jako `st` ---
    if (obj.sy !== undefined && obj.sy !== 0) {
      if (obj.sy === 1) song.sy = 1;
      else addWarn('stress-dropped');
    }

    // --- akordy v písni schované `kh` (kap. 2c): výchozí zobrazené se nezapisuje, neplatné se zahodí ---
    if (obj.kh !== undefined && obj.kh !== 0) {
      if (obj.kh === 1) song.kh = 1;
      else addWarn('chords-hidden-dropped');
    }

    // --- neznámá pole písně ---
    extras(obj, C.SONG_KEYS, song);

    const warnings = Object.keys(warn).map((code) => ({ code, count: warn[code] }));
    return { song: /** @type {Song} */ (song), warnings };
  }

  /**
   * @param {unknown} ui @param {Record<string, any>} lines
   * @returns {{ value: UiState, dropped: boolean }}
   */
  function uiState(ui, lines) {
    /** @type {UiState} */
    const value = {};
    let dropped = false;
    if (!U.isObj(ui)) return { value, dropped: true };
    for (const k of Object.keys(ui)) {
      const v = ui[k];
      if (k === 'w' && (v === 'e' || v === 'f' || v === 'r')) value.w = v;
      else if (k === 's' && typeof v === 'string' && U.has(lines, v)) value.s = v;
      else if (k === 'd' && Array.isArray(v) && v.length <= L.comboLines && v.every((l, i) => typeof l === 'string' && U.has(lines, l) && v.indexOf(l) === i)) {
        value.d = v.slice();
      } else dropped = true;
    }
    return { value, dropped };
  }

  /** @param {unknown} v @param {number} max @param {RegExp} ctrl @param {string} what @returns {string} */
  function text(v, max, ctrl, what) {
    if (typeof v !== 'string') bad(what + ' není text');
    if (v.length > max) bad(what + ' je příliš dlouhý');
    if (ctrl.test(v)) bad(what + ' obsahuje řídicí znaky');
    return v;
  }

  /**
   * Platné akordy: 1–200 dvojic [pozice, akord], pozice celé číslo −1…2000 neklesající (stejná pozice
   * víckrát = sekvence v pořadí hraní, −1 = začátek řádku), akord 1–16 znaků bez mezer a řídicích znaků.
   * @param {unknown} k
   */
  function validChords(k) {
    if (!Array.isArray(k) || k.length === 0 || k.length > L.chords) return false;
    let prev = -1;
    for (const x of k) {
      if (!Array.isArray(x) || x.length !== 2) return false;
      const [p, c] = x;
      if (!Number.isInteger(p) || p < prev || p > L.lineText) return false;
      if (typeof c !== 'string' || c.length === 0 || c.length > L.chordText || /[\s\u0000-\u001f\u007f]/.test(c)) return false;
      prev = p;
    }
    return true;
  }

  /** Ruční počet slabik `sy` (kap. 2b). @param {unknown} sy */
  function validSy(sy) {
    return Array.isArray(sy) && sy.length === 2 && Number.isInteger(sy[0]) && sy[0] >= 0 && sy[0] <= SY_MAX &&
      typeof sy[1] === 'string' && SY_PRINT_RE.test(sy[1]);
  }

  /** @param {unknown} v @param {string} what */
  function flag(v, what) {
    if (v === undefined || v === 0) return false;
    if (v === 1) return true;
    return bad('neplatné ' + what);
  }

  /**
   * Hloubka vnoření JSON hodnoty; nad `max` přestane počítat (ochrana zásobníku).
   * @param {unknown} v @param {number} [max] @returns {number}
   */
  function depth(v, max = L.extraDepth) {
    if (max < 0) return Infinity;
    let d = 0;
    if (Array.isArray(v)) for (const x of v) d = Math.max(d, depth(x, max - 1));
    else if (U.isObj(v)) for (const k of Object.keys(v)) d = Math.max(d, depth(v[k], max - 1));
    else return 0;
    return d + 1;
  }

  const api = { validateSong, validSy, validChords, LANG_RE, DEFAULT_LANG, SY_MAX };
  LC.validate = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
