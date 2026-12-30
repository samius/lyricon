// @ts-check
// Důrazné (přízvučné) slabiky v textu varianty (zadání přízvuků se značkou „+“, tech. poznámka
// přízvuků kap. 2, UX přízvuků kap. 2, 5 a 12). Čistá logika bez DOM.
//
// Značení platí jen v písni s režimem důrazných slabik (`st`); bez něj je text vždy doslovný.
// Pravidla v tomto pořadí:
//  1. escape: \+ = doslovné +, \* = doslovná *, \\ = doslovné \; jiné \ je doslovné;
//  2. *…* = doslovný úsek (skutečné verzálky, *DJ*): pár hvězdiček na řádku, obsah neprázdný,
//     nezačíná ani nekončí mezerou; hvězdičky se nevykreslí; osamělá * je doslovná;
//  3. + těsně před písmenem = vynucený důraz slabiky s tím písmenem (i uprostřed slova a před malým
//     písmenem: „A+no“, „ne+umím“, „+eva“); jinde je + doslovné („2+1“, „a + b“, „slovo+“, „++“ = první
//     doslovné);
//  4. důraz verzálkami: slabika, jejíž jádro (samohláska, dvojhláska, slabikotvorné r/l) má velké
//     písmeno („PRAha“, „MOucha“, „VLK“); velká souhláska nic neznamená („iPhone“);
//  5. nejednoznačné = obyčejné velké písmeno: jádro začíná prvním písmenem slova, je velké a zbytek
//     slova je malými, nebo je slovo jednopísmenné („A já“, „Ano“, „Eva“, „Úsměv“).
// Slova a slabiky se hledají v textu bez značek (plain), takže „A+no“ je jedno slovo „Ano“.
//
// Indexy jsou v kódových bodech (jako pozice akordů `k`), ne v UTF-16. Rozbor pracuje s textem v NFC;
// rozložená diakritika (NFD, macOS) se převede přes toNfc i s pozicemi.
(function (LC) {
  'use strict';
  const Y = LC.syllables;

  /** Velikost cache rozborů: součet délek klíčů (znaky; rozbor zabere ~100 B na znak, tj. ~30 MB). Po naplnění se cache vyprázdní. */
  const CACHE_CHARS = 300000;
  /** Nejvíc slabik v jednom slově (úseku mezi mezerami), které jde přepnout výběrem naráz. */
  const SELECT_WORD_MAX = 200;

  /** @param {string} ch */
  const isLetter = (ch) => /^\p{L}$/u.test(ch);
  /** @param {string} ch */
  const isWordChar = (ch) => /^[\p{L}\p{M}]$/u.test(ch);
  /** @param {string} ch */
  const isApostrophe = (ch) => ch === "'" || ch === '’';
  /** Převod velikosti, který nemění počet kódových bodů; jinak null. @param {string} ch @param {boolean} up */
  function recase(ch, up) {
    const r = up ? ch.toLocaleUpperCase('cs') : ch.toLocaleLowerCase('cs');
    return Array.from(r).length === 1 ? r : null;
  }

  /**
   * @typedef {{ from: number, to: number, n0: number, n1: number, word: number, stress: boolean,
   *   plus: boolean, caps: boolean, hl: [number, number] }} Syllable
   *   Slabika v plain: úsek [from, to), jádro [n0, n1), index slova, důraz (plus = vynucený „+“,
   *   caps = verzálkami), hl = úsek k podtržení (u verzálek souvislá velká písmena s jádrem uvnitř
   *   slabiky, jinak celá slabika).
   * @typedef {{ from: number, to: number, literal: boolean }} Word
   * @typedef {{ st: boolean, plain: string, read: string, map: number[], lit: boolean[],
   *   words: Word[], syl: Syllable[], marks: number[] }} Parsed
   *   plain = text bez značek (velikost písmen jak je napsaná); read = text ke čtení a do TXT (důrazné
   *   verzálky malými, kromě prvního písmena prvního slova řádku); map[i] = index znaku plain[i] v x
   *   (délka plain + 1, poslední = délka x); lit[i] = znak je v doslovném úseku *…*; marks = indexy
   *   značek „+“ v x.
   */

  /** @type {Map<string, Parsed>} */
  const cache = new Map();
  let cacheChars = 0;

  /**
   * Rozbor textu varianty. Bez režimu (`st` false) je plain = x a žádný důraz. Výsledek je z cache:
   * neměnit.
   * @param {string} x
   * @param {boolean} [st]
   * @param {string} [lg] jazyk písně pro dělení na slabiky (výchozí cs)
   * @returns {Parsed}
   */
  function parse(x, st = true, lg = 'cs') {
    const key = (st ? '1' : '0') + lg + '\u0001' + x;
    const hit = cache.get(key);
    if (hit) return hit;
    const res = parseRaw(x, st, lg);
    if (cacheChars + key.length > CACHE_CHARS) {
      cache.clear();
      cacheChars = 0;
    }
    if (key.length <= CACHE_CHARS) {
      cache.set(key, res);
      cacheChars += key.length;
    }
    return res;
  }

  /** Rozbor bez cache (ověřování kandidátů při přepnutí). @param {string} x @param {boolean} st @param {string} lg */
  function parseRaw(x, st, lg) {
    return compute(String(x).normalize('NFC'), !!st, lg);
  }

  /**
   * Text v NFC a převod pozic z kódových bodů x do kódových bodů NFC. `moved(i)` = znak x[i] v NFC
   * splynul s předchozím (kombinující znak složený do písmene), jeho pozice je pozice toho písmene.
   * @param {string} x
   * @returns {{ x: string, same: boolean, pos: (i: number) => number, moved: (i: number) => boolean }}
   */
  function toNfc(x) {
    const s = String(x);
    const nfc = s.normalize('NFC');
    if (nfc === s) return { x: s, same: true, pos: (i) => i, moved: () => false };
    const cps = Array.from(s);
    const len = Array.from(nfc).length;
    /** @type {number[]} */
    const at = [];
    // Úseky = znak a jeho kombinující znaky; NFC se skládá jen uvnitř úseku (jinak záloha přes prefixy).
    let out = 0;
    let joined = '';
    for (let i = 0; i < cps.length; ) {
      let j = i + 1;
      while (j < cps.length && /\p{M}/u.test(cps[j])) j++;
      const seg = cps.slice(i, j).join('').normalize('NFC');
      const n = Array.from(seg).length;
      for (let k = i; k < j; k++) at.push(out + Math.min(k - i, n - 1));
      out += n;
      joined += seg;
      i = j;
    }
    if (joined !== nfc) {
      at.length = 0;
      for (let k = 0; k < cps.length; k++) at.push(Math.min(Array.from(cps.slice(0, k).join('').normalize('NFC')).length, len));
    }
    const pos = (/** @type {number} */ i) => (i >= cps.length ? len + (i - cps.length) : i <= 0 ? 0 : at[i]);
    const moved = (/** @type {number} */ i) => i > 0 && i < cps.length && at[i] === at[i - 1];
    return { x: nfc, same: false, pos, moved };
  }

  /**
   * Jednotky textu a páry hvězdiček (pravidla 1 a 2): escape (\+ \* \\) = jeden doslovný znak,
   * jinak znak sám; páry = index první → index druhé hvězdičky v jednotkách. Úpravy, které dělá
   * přepnutí důrazu (velikost písmen, vložené / smazané „+“ a „\“ před „+“), páry nemění.
   * @param {string[]} cps kódové body textu
   * @returns {{ units: { ch: string, at: number, raw: boolean }[], pairs: Map<number, number> }}
   */
  function scan(cps) {
    /** @type {{ ch: string, at: number, raw: boolean }[]} */
    const units = [];
    for (let i = 0; i < cps.length; i++) {
      if (cps[i] === '\\' && (cps[i + 1] === '+' || cps[i + 1] === '*' || cps[i + 1] === '\\')) {
        units.push({ ch: cps[i + 1], at: i + 1, raw: false });
        i++;
      } else units.push({ ch: cps[i], at: i, raw: true });
    }
    /** @type {Map<number, number>} */
    const pairs = new Map();
    for (let u = 0; u < units.length; u++) {
      if (!(units[u].raw && units[u].ch === '*')) continue;
      let v = u + 1;
      while (v < units.length && !(units[v].raw && units[v].ch === '*')) v++;
      if (v >= units.length) break;
      if (v > u + 1 && !/\s/u.test(units[u + 1].ch) && !/\s/u.test(units[v - 1].ch)) {
        pairs.set(u, v);
        u = v;
      }
    }
    return { units, pairs };
  }

  /** @param {string} x @param {boolean} st @param {string} lg @returns {Parsed} */
  function compute(x, st, lg) {
    const cps = Array.from(x);
    /** @type {string[]} */
    const out = [];
    /** @type {number[]} */
    const map = [];
    /** @type {boolean[]} */
    const lit = [];
    /** @type {Set<number>} */
    const forced = new Set();
    /** @type {number[]} */
    const marks = [];
    if (!st) {
      cps.forEach((ch, i) => {
        out.push(ch);
        map.push(i);
        lit.push(false);
      });
    } else {
      const { units, pairs } = scan(cps);
      let litEnd = -1;
      for (let u = 0; u < units.length; u++) {
        const t = units[u];
        if (pairs.has(u)) {
          litEnd = /** @type {number} */ (pairs.get(u));
          continue;
        }
        if (u === litEnd) {
          litEnd = -1;
          continue;
        }
        const inLit = litEnd >= 0;
        if (!inLit && t.raw && t.ch === '+' && u + 1 < units.length && units[u + 1].raw && isLetter(units[u + 1].ch) && !pairs.has(u + 1)) {
          forced.add(out.length);
          marks.push(t.at);
          continue;
        }
        out.push(t.ch);
        map.push(t.at);
        lit.push(inLit);
      }
    }
    map.push(cps.length);
    const plain = out.join('');

    // Slova: písmena (a kombinující znaky) s apostrofy uvnitř; hranice doslovného úseku slovo dělí.
    /** @type {Word[]} */
    const words = [];
    for (let i = 0; i < out.length; ) {
      if (!isWordChar(out[i])) {
        i++;
        continue;
      }
      let j = i + 1;
      while (j < out.length) {
        if (lit[j] !== lit[i]) break;
        if (isWordChar(out[j])) j++;
        else if (isApostrophe(out[j]) && j + 1 < out.length && isWordChar(out[j + 1]) && lit[j + 1] === lit[i]) j++;
        else break;
      }
      words.push({ from: i, to: j, literal: lit[i] });
      i = j;
    }

    /** @type {Syllable[]} */
    const syl = [];
    const read = out.slice();
    let firstWord = true;
    words.forEach((w, wi) => {
      const letters = out.slice(w.from, w.to);
      const first = firstWord;
      firstWord = false;
      if (w.literal) return;
      const sp = Y.spans(letters.join(''), lg);
      const ambiguousWord = letters.filter(isLetter).length === 1 || (Y.isUpper(letters[0]) && !letters.slice(1).some(Y.isUpper));
      for (const s of sp) {
        const from = w.from + s.from;
        const to = w.from + s.to;
        const n0 = w.from + s.n0;
        const n1 = w.from + s.n1;
        let plus = false;
        for (let k = from; k < to; k++) if (forced.has(k)) plus = true;
        let caps = false;
        if (st) {
          const upperNucleus = out.slice(n0, n1).some(Y.isUpper);
          const ambiguous = s.n0 === 0 && ambiguousWord;
          caps = upperNucleus && !ambiguous;
        }
        /** @type {[number, number]} */
        let hl = [from, to];
        if (caps) {
          let a = n0;
          while (!Y.isUpper(out[a])) a++;
          let b = a;
          while (a > from && Y.isUpper(out[a - 1])) a--;
          while (b < to && Y.isUpper(out[b])) b++;
          hl = [a, b];
          // Čtení: důrazné verzálky malými, kromě prvního písmena prvního slova řádku.
          for (let k = a; k < b; k++) {
            if (first && k === w.from) continue;
            const l = recase(out[k], false);
            if (l !== null) read[k] = l;
          }
        }
        syl.push({ from, to, n0, n1, word: wi, stress: plus || caps, plus, caps, hl });
      }
    });
    return { st, plain, read: read.join(''), map, lit, words, syl, marks };
  }

  /** Text bez značek ke čtení a do TXT (čistý text). @param {string} x @param {boolean} [st] @param {string} [lg] */
  function readText(x, st = true, lg = 'cs') {
    return parse(x, st, lg).read;
  }

  /**
   * Kostra textu pro otisk ruční opravy počtu slabik (tech 1.3): bez značek, malými, NFC, jen písmena
   * a číslice oddělené jednou mezerou. Přepnutí důrazu ani velikost písmen ji nemění.
   * @param {string} x @param {boolean} [st]
   */
  function skeleton(x, st = true) {
    const plain = parse(x, st).plain.toLocaleLowerCase('cs');
    return (plain.match(/[\p{L}\p{M}\p{N}]+/gu) || []).join(' ');
  }

  /**
   * Otisk kostry pro ruční počet slabik `sy` = [n, otisk] (docs/url-format.md kap. 2b): FNV-1a 32 bit
   * přes UTF-16 jednotky kostry, zapsaný v base36 (1–7 znaků).
   * @param {string} x @param {boolean} [st]
   */
  function syPrint(x, st = true) {
    const k = skeleton(x, st);
    let h = 0x811c9dc5;
    for (let i = 0; i < k.length; i++) h = Math.imul(h ^ k.charCodeAt(i), 0x01000193) >>> 0;
    return h.toString(36);
  }

  /**
   * Platná ruční oprava počtu slabik varianty, nebo null: `sy` platí, jen když otisk sedí s kostrou
   * aktuálního textu (starší aplikace při změně textu `sy` nechá, nová ho pak ignoruje).
   * @param {{ x: string, sy?: [number, string] }} v @param {boolean} [st]
   * @returns {number | null}
   */
  function manualCount(v, st = true) {
    const sy = v.sy;
    return Array.isArray(sy) && sy.length === 2 && Number.isInteger(sy[0]) && sy[1] === syPrint(v.x, st) ? sy[0] : null;
  }

  /** Index v plain pro index v x (první znak plain na pozici ≥ at). @param {Parsed} p @param {number} at */
  function toPlain(p, at) {
    let i = 0;
    while (i < p.map.length - 1 && p.map[i] < at) i++;
    return i;
  }

  /** Množina důrazů (indexy začátků slabik v plain). @param {Parsed} p */
  function stressSet(p) {
    return new Set(p.syl.filter((s) => s.stress).map((s) => s.from));
  }

  /**
   * @typedef {{ at: number, ins?: string, del?: number }} Edit úprava x: vložení textu nebo smazání znaků na pozici at
   * @typedef {{ ok: true, x: string, at: number, end: number, edits: Edit[], on: boolean }
   *   | { ok: false, reason: 'no-word' | 'no-syllable' | 'literal' | 'cannot' | 'too-long' }} ToggleResult
   *   too-long = výběr by přepínal víc než SELECT_WORD_MAX slabik v jednom slově
   */

  /**
   * Slabiky, kterých se týká kurzor nebo výběr (UX 5.1).
   * @param {Parsed} p @param {number} at @param {number} end
   * @returns {Syllable[] | 'no-word' | 'no-syllable' | 'literal'}
   */
  function targets(p, at, end) {
    const cps = Array.from(p.plain);
    if (end > at) {
      const a = toPlain(p, at);
      const b = toPlain(p, end);
      const hit = p.syl.filter((s) => s.from < b && s.to > a);
      if (hit.length) return hit;
      for (let k = a; k < b; k++) if (p.lit[k] && isWordChar(cps[k])) return 'literal';
      return 'no-syllable';
    }
    const i = toPlain(p, at);
    /** @param {number} k */
    const sylAt = (k) => p.syl.find((s) => s.from <= k && k < s.to);
    /** @param {number} k */
    const inWord = (k) => p.words.find((w) => w.from <= k && k < w.to);
    for (const k of [i, i - 1]) {
      if (k < 0 || k >= cps.length) continue;
      const w = inWord(k);
      if (!w) continue;
      if (w.literal) return 'literal';
      const s = sylAt(k);
      return s ? [s] : 'no-syllable';
    }
    const ch = i < cps.length ? cps[i] : i > 0 ? cps[i - 1] : '';
    if (!ch || /[\s\p{P}]/u.test(ch)) return 'no-word';
    return 'no-syllable';
  }

  /**
   * Použije úpravy na x (pozice v původním x, seřazené od konce, aby se neposouvaly).
   * @param {string} x @param {Edit[]} edits
   */
  function applyEdits(x, edits) {
    const cps = Array.from(x);
    for (const e of edits.slice().sort((a, b) => b.at - a.at)) cps.splice(e.at, e.del || 0, ...(e.ins ? Array.from(e.ins) : []));
    return cps.join('');
  }

  /**
   * Posun pozice (kurzor, akord) o úpravy: vložení na pozici ≤ pos posune doprava, smazání před
   * pos doleva, záměna znaku na místě pozici nemění.
   * @param {number} pos @param {Edit[]} edits v pořadí provádění (každá v souřadnicích po předchozích;
   *   úpravy jednoho kroku od konce textu, jak je vrací toggle)
   */
  function shiftPos(pos, edits) {
    let p = pos;
    for (const e of edits) {
      const ins = e.ins ? Array.from(e.ins).length : 0;
      if (e.del) {
        if (p >= e.at + e.del) p += ins - e.del;
        else if (p > e.at) p = e.at;
      } else if (ins && p >= e.at) p += ins;
    }
    return p;
  }

  /**
   * Posun vlastních akordů varianty po přepnutí důrazu (tech 2.6). Skupina akordů na jednom místě
   * (sekvence) jede jako jeden akord, začátek řádku (−1) se nemění. Akord na znaku, který zmizel
   * (smazané „+“, kombinující znak složený při převodu do NFC), se nezahodí: posune se na nejbližší
   * volné místo před následující skupinou. Pořadí se nemění a místa skupin zůstanou ostře rostoucí.
   * Když místo není (akord na „+“ na začátku řádku a akord hned na písmenu za ním), vrátí null.
   * @param {Chords | undefined} k
   * @param {Edit[]} edits úpravy z toggle (v NFC)
   * @param {{ same: boolean, pos: (i: number) => number, moved: (i: number) => boolean }} [nfc] převod
   *   původního textu do NFC (toNfc), když varianta nebyla v NFC
   * @returns {Chords | undefined | null}
   */
  function shiftChords(k, edits, nfc) {
    const conv = nfc && !nfc.same ? nfc : null;
    if (!Array.isArray(k) || (!edits.length && !conv)) return k;
    /** @type {{ pos: number, chords: string[] }[]} */
    const groups = [];
    for (const [pos, chord] of k) {
      const last = groups[groups.length - 1];
      if (last && last.pos === pos) last.chords.push(chord);
      else groups.push({ pos, chords: [chord] });
    }
    const items = groups.map(({ pos, chords }) => {
      if (pos < 0) return { p: -1, chords, moved: false };
      let p = conv ? conv.pos(pos) : pos;
      let moved = conv ? conv.moved(pos) : false;
      for (const e of edits) {
        const ins = e.ins ? Array.from(e.ins).length : 0;
        if (e.del && p >= e.at + ins && p < e.at + e.del) moved = true;
        p = shiftPos(p, [e]);
      }
      return { p, chords, moved };
    });
    /** @type {Chords} */
    const out = [];
    let last = -2;
    let joinAt = -2;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const lo = last + 1;
      let np = it.p;
      if (!it.moved) {
        if (it.p < lo && it.p !== joinAt) return null;
      } else {
        // Horní mez: před další skupinou, která zůstala na svém znaku (s místem pro přesunuté mezi nimi).
        // Přesunutý akord nejde na začátek řádku (−1); bez volného místa se přidá do sledu té skupiny.
        let hi = Infinity;
        let next = -1;
        for (let j = i + 1; j < items.length; j++) {
          if (!items[j].moved) {
            hi = items[j].p - (j - i);
            next = items[j].p;
            break;
          }
        }
        const min = Math.max(lo, 0);
        np = Math.min(Math.max(it.p, min), hi);
        if (np < min) {
          if (next < 0 || next < last) return null;
          np = next;
          joinAt = next;
        }
      }
      for (const c of it.chords) out.push([np, c]);
      last = np;
    }
    return out;
  }

  /**
   * Přepne důraz slabiky pod kurzorem `at` nebo všech slabik ve výběru [at, end) (UX 5.1, 5.2).
   * Výběr: když některá slabika důraz nemá, všem ho zapne, jinak všem zruší. Zapíše verzálky nebo „+“
   * (a „\“ tam, kde by zbylé doslovné „+“ nebo „\“ změnilo význam) a výsledek ověří rozborem:
   * důrazy = původní ± cíl, text bez značek beze změny (kromě velikosti písmen). Jen pro píseň
   * v režimu `st`.
   *
   * Text, který není v NFC, se nejdřív převede (toNfc) i s pozicemi `at` a `end`; výsledné `x`, `at`,
   * `end` a `edits` jsou v NFC (akordy převede shiftChords s toNfc původního textu).
   *
   * Kandidáty každé slabiky ověřuje jen na úseku mezi mezerami, ve kterém slabika leží (značky
   * ani escape přes mezeru nesahají); úsek, kterého se dotýká pár hvězdiček *…*, se rozšíří o celý
   * pár. Úseky se zpracují od konce řádku, aby se pozice dřívějších neposouvaly. Nakonec se jednou
   * ověří celý řádek.
   * @param {string} x @param {number} at index v x (kódové body) @param {number} [end] @param {string} [lg]
   * @returns {ToggleResult}
   */
  function toggle(x, at, end, lg = 'cs') {
    const nf = toNfc(x);
    const e0 = end === undefined || end < at ? nf.pos(at) : nf.pos(end);
    at = nf.pos(at);
    x = nf.x;
    const p0 = parse(x, true, lg);
    const t = targets(p0, at, e0);
    if (typeof t === 'string') return { ok: false, reason: t };
    const on = t.some((s) => !s.stress);
    const want = stressSet(p0);
    const lowerPlain = p0.plain.toLocaleLowerCase('cs');
    const xc = Array.from(x);
    // Úseky mezi bílými znaky: [začátek, konec) v x pro každou slabiku cíle.
    /** @type {{ xs: number, xe: number, syl: Syllable[] }[]} */
    const groups = [];
    for (const s of t) {
      if (s.stress === on) continue;
      const xi = p0.map[s.from];
      const g = groups[groups.length - 1];
      if (g && xi >= g.xs && xi < g.xe) {
        g.syl.push(s);
        continue;
      }
      const [xs, xe] = spaced(xc, xi, xi);
      groups.push({ xs, xe, syl: [s] });
    }
    if (groups.some((g) => g.syl.length > SELECT_WORD_MAX)) return { ok: false, reason: 'too-long' };
    // Úsek, kterého se dotýká pár hvězdiček, se rozšíří o celý pár (a zase po mezery): páry se počítají
    // zleva celým řádkem, ale úpravy je nemění (scan), takže úsek začínající i končící mimo pár je
    // rozebere stejně jako celý řádek. Úseky, které se pak překrývají, se slijí.
    const { units, pairs } = scan(xc);
    /** @type {[number, number][]} */
    const spans = [...pairs].map(([u, v]) => [units[u].at, units[v].at + 1]);
    /** @type {{ xs: number, xe: number, syl: Syllable[] }[]} */
    const wins = [];
    for (const g of groups) {
      let xs = g.xs;
      let xe = g.xe;
      for (let grew = true; grew;) {
        grew = false;
        for (const [a, b] of spans) {
          if (a < xe && b > xs && (a < xs || b > xe)) {
            [xs, xe] = spaced(xc, Math.min(xs, a), Math.max(xe, b) - 1);
            grew = true;
          }
        }
      }
      const last = wins[wins.length - 1];
      if (last && xs < last.xe) {
        last.xe = Math.max(last.xe, xe);
        last.xs = Math.min(last.xs, xs);
        last.syl.push(...g.syl);
      } else wins.push({ xs, xe, syl: g.syl.slice() });
    }
    let cur = xc;
    /** @type {Edit[]} */
    const all = [];
    for (let gi = wins.length - 1; gi >= 0; gi--) {
      const { xs, xe, syl } = wins[gi];
      // Úsek se ověřuje sám: lokální indexy plain = globální − off.
      const off = toPlain(p0, xs);
      let local = cur.slice(xs, xe).join('');
      const plainLen = Array.from(parseRaw(local, true, lg).plain).length;
      const lineFirst = p0.words.length > 0 && p0.words[0].from >= off;
      const localLower = Array.from(lowerPlain).slice(off, off + plainLen).join('');
      /** @type {Set<number>} */
      const localWant = new Set();
      for (const k of want) if (k >= off && k < off + plainLen) localWant.add(k - off);
      /** @type {Edit[]} */
      const groupEdits = [];
      for (const s of syl) {
        if (on) localWant.add(s.from - off);
        else localWant.delete(s.from - off);
        const step = one(local, s.from - off, on, localWant, localLower, lg, lineFirst);
        if (!step) return { ok: false, reason: 'cannot' };
        local = step.x;
        groupEdits.push(...step.edits.map((e) => ({ ...e, at: e.at + xs })));
      }
      for (const s of syl) {
        if (on) want.add(s.from);
        else want.delete(s.from);
      }
      cur = [...cur.slice(0, xs), ...Array.from(local), ...cur.slice(xe)];
      all.push(...groupEdits);
    }
    const nx = cur.join('');
    const q = parseRaw(nx, true, lg);
    if (q.plain.toLocaleLowerCase('cs') !== lowerPlain || !sameSet(stressSet(q), want)) return { ok: false, reason: 'cannot' };
    return { ok: true, x: nx, at: shiftPos(at, all), end: shiftPos(e0, all), edits: all, on };
  }

  /**
   * Úsek mezi bílými znaky, který obsahuje znaky x[a] až x[b]: [začátek, konec).
   * @param {string[]} xc @param {number} a @param {number} b @returns {[number, number]}
   */
  function spaced(xc, a, b) {
    let xs = a;
    while (xs > 0 && !/\s/u.test(xc[xs - 1])) xs--;
    let xe = Math.max(a, b);
    while (xe < xc.length && !/\s/u.test(xc[xe])) xe++;
    return [xs, xe];
  }

  /** @param {Set<number>} a @param {Set<number>} b */
  function sameSet(a, b) {
    if (a.size !== b.size) return false;
    for (const k of a) if (!b.has(k)) return false;
    return true;
  }

  /**
   * Jedna slabika (určená začátkem v plain, ten se značkami nemění): zkusí kandidáty v pořadí UX 5.2
   * a vrátí první, který ověří rozbor.
   * @param {string} x @param {number} from @param {boolean} on @param {Set<number>} want
   * @param {string} lowerPlain @param {string} lg
   * @param {boolean} lineFirst první slovo v x je první slovo řádku (x může být jen úsek řádku)
   * @returns {{ x: string, edits: Edit[] } | null}
   */
  function one(x, from, on, want, lowerPlain, lg, lineFirst) {
    const p = parseRaw(x, true, lg);
    const s = /** @type {Syllable} */ (p.syl.find((q) => q.from === from));
    const w = p.words[s.word];
    const cps = Array.from(x);
    const plainCps = Array.from(p.plain);
    /** @param {Edit[]} edits */
    const verify = (edits) => {
      const nx = applyEdits(x, edits);
      const q = parseRaw(nx, true, lg);
      if (q.plain.toLocaleLowerCase('cs') !== lowerPlain || !sameSet(stressSet(q), want)) return null;
      return { x: nx, edits };
    };
    /** Úpravy velikosti písmen slabiky (indexy plain → x). @param {number[]} ks @param {boolean} up */
    const recaseEdits = (ks, up) => {
      /** @type {Edit[]} */
      const edits = [];
      for (const k of ks) {
        const r = recase(plainCps[k], up);
        if (r === null) return null;
        if (r !== plainCps[k]) edits.push({ at: p.map[k], del: 1, ins: r });
      }
      return edits;
    };
    /** Vložení „+“ před znak plain[k]; za doslovným „\“ ho zdvojí („\\+“). @param {number} k */
    const plusBefore = (k) => {
      const xi = p.map[k];
      /** @type {Edit[][]} */
      const c = [[{ at: xi, ins: '+' }]];
      if (xi > 0 && cps[xi - 1] === '\\') c.push([{ at: xi, ins: '\\+' }]);
      return c;
    };
    const range = (/** @type {number} */ a, /** @type {number} */ b) => Array.from({ length: b - a }, (_, i) => a + i);
    const letters = range(s.from, s.to).filter((k) => isLetter(plainCps[k]));
    /** @type {(Edit[] | null)[]} */
    const cands = [];
    if (on) {
      // 1. jméno nebo slovo s velkým prvním písmenem, první slabika → „+“ před slovo
      if (s.from === w.from && Y.isUpper(plainCps[w.from])) cands.push(...plusBefore(w.from));
      // 2. verzálky celé slabiky
      cands.push(recaseEdits(letters, true));
      // 3. „+“ před první písmeno slabiky
      cands.push(...plusBefore(letters[0]));
    } else {
      // „+“ (vynucený důraz) smazat; zbylé doslovné „+“ před písmenem pak zapsat jako „\+“.
      /** @type {Edit[]} */
      const del = [];
      for (const m of p.marks) {
        const k = toPlain(p, m);
        if (k >= s.from && k < s.to) del.push({ at: m, del: 1 });
      }
      const withDel = (/** @type {Edit[] | null} */ e) => (e === null ? null : [...del, ...e]);
      const escapes = () => {
        /** @type {Edit[]} */
        const out = [];
        for (const d of del) if (d.at > 0 && cps[d.at - 1] === '+') out.push({ at: d.at - 1, ins: '\\' });
        return out;
      };
      const upper = letters.filter((k) => Y.isUpper(plainCps[k]));
      const firstOfLine = lineFirst && s.word === 0 && s.from === w.from && !p.lit[w.from] ? w.from : -1;
      const nucleus = upper.filter((k) => k >= s.n0 && k < s.n1);
      /** @type {(Edit[] | null)[]} */
      const lows = [
        [],
        recaseEdits(upper.filter((k) => k !== firstOfLine), false),
        recaseEdits(upper, false),
        recaseEdits(nucleus, false),
      ];
      for (const l of lows) {
        cands.push(withDel(l));
        if (l !== null && del.length) cands.push(withDel([...escapes(), ...l]));
      }
      // Malá písmena ve slově mohla udělat z první slabiky nejednoznačný případ („AnO“ → „Ano“):
      // její důraz pak drží „+“ před slovem („+Ano“).
      if (s.from !== w.from && want.has(w.from)) {
        for (const l of lows.slice(1)) if (l !== null) for (const pl of plusBefore(w.from)) cands.push(withDel([...l, ...pl]));
      }
    }
    for (const c of cands) {
      if (c === null) continue;
      const ok = verify(c.slice().sort((a, b) => b.at - a.at));
      if (ok) return ok;
    }
    return null;
  }

  /**
   * Úseky textu k vykreslení (UX přízvuků 7): `edit` = zápis 1:1 (NFC) s důraznými úseky (v editovaném
   * řádku tučně), `read` = text ke čtení bez značek (LC.stress.readText) s důraznými úseky (mimo editaci
   * podtržené). `show` false = bez vyznačení (Zobrazit důraz vypnuté). Úsek důrazu = `hl` slabiky.
   * @param {string} x @param {'edit' | 'read'} how @param {string} [lg] @param {boolean} [show]
   * @returns {{ t: string, on: boolean }[]}
   */
  function segments(x, how, lg = 'cs', show = true) {
    const p = parse(x, true, lg);
    const cps = Array.from(how === 'edit' ? String(x).normalize('NFC') : p.read);
    /** @type {boolean[]} */
    const on = new Array(cps.length).fill(false);
    if (show) {
      for (const sy of p.syl) {
        if (!sy.stress) continue;
        // U dvojhlásky celá dvojhláska, i když je velké jen první písmeno („MOucha“ → mou).
        const a = sy.caps ? Math.min(sy.hl[0], sy.n0) : sy.hl[0];
        const b = sy.caps ? Math.max(sy.hl[1], sy.n1) : sy.hl[1];
        if (how === 'edit') for (let k = p.map[a]; k <= p.map[b - 1]; k++) on[k] = true;
        else for (let k = a; k < b; k++) on[k] = true;
      }
    }
    /** @type {{ t: string, on: boolean }[]} */
    const out = [];
    cps.forEach((ch, i) => {
      const last = out[out.length - 1];
      if (last && last.on === on[i]) last.t += ch;
      else out.push({ t: ch, on: on[i] });
    });
    return out;
  }

  function clearCache() {
    cache.clear();
    cacheChars = 0;
  }

  /** Velikost cache (počet záznamů, součet délek klíčů) pro testy. */
  const cacheStats = () => ({ size: cache.size, chars: cacheChars });

  const api = { parse, readText, segments, skeleton, syPrint, manualCount, toggle, toNfc, shiftChords, shiftPos, applyEdits, stressSet, toPlain, clearCache, cacheStats, CACHE_CHARS, SELECT_WORD_MAX };
  LC.stress = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
