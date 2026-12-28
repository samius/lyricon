// @ts-check
// Akordy nad textem (pole `k` varianty / řádku, docs/url-format.md kap. 2a). Čistá logika bez DOM:
// rozpoznání zápisu akordu, transpozice, tónina, akordy platné pro variantu, poloha v zobrazení,
// řádek akordů pro TXT a posun akordů při úpravě textu.
//
// Ukládá se, co autor napsal; parser slouží jen pro zobrazení a transpozici. Nerozpoznaný zápis
// (`N.C.`, `%`, `x2`, `(Am)`) zůstává doslova a transpozice ho nemění.
//
// Zápis H/B: česky (`cs`, výchozí) `H` = h, `B` = b (B♭); anglicky (`en`) `B` = h, `Bb` = b. `Bb`, `B♭`
// i `Hb` je b v obou zápisech. Píseň, ve které je akord s kořenem `H`, se čte česky vždy (namesOf).
//
// Pozice akordů jsou indexy kódových bodů v textu varianty `x` (se značkami důrazu v režimu `st`).
(function (LC) {
  'use strict';
  const U = LC.util;

  /**
   * @typedef {'ascii' | 'uni' | 'cz' | ''} AccStyle zápis posuvky: # b / ♯ ♭ / is es (prázdný = bez posuvky)
   * @typedef {{ root: number, text: string, acc: number, style: AccStyle }} ChordRoot
   *   root = výška 0–11 (C = 0), text = kořen jak je napsaný (`Fis`, `Bb`), acc = +1 / −1 / 0
   * @typedef {ChordRoot & { minor: boolean, quality: string, bass?: ChordRoot }} ParsedChord
   * @typedef {'cs' | 'en'} ChordNames
   * @typedef {'auto' | 'sharp' | 'flat'} AccMode
   * @typedef {{ names?: ChordNames, acc?: AccMode, flat?: boolean, style?: AccStyle }} TransposeOpts
   *   flat = pravopis posuvek daný tóninou písně (spelling); bez něj podle samotného akordu
   * @typedef {{ root: number, minor: boolean, flat: boolean }} ChordKey tónina = první rozpoznaný akord
   * @typedef {{ at: number, pos: number, chord: string, text: string, known: boolean }} ChordView
   *   at = index v textu bez značek (plain), pos = uložená pozice (kódový bod v x), chord = zobrazený
   *   (po transpozici), text = uložený zápis
   */

  /** Výšky přirozených kořenů; B podle zápisu. */
  const NATURAL = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, H: 11 };
  /** Kořen v kvalitě dovolené části (nejdelší shoda první). Zbytek kvality = číslice. */
  const TOKENS = ['omit', 'maj', 'min', 'dim', 'aug', 'sus', 'add', 'alt', 'no', 'mi', 'm', 'M', 'Δ', '°', 'ø', '+', '-', '#', '♯', 'b', '♭', '(', ')', '/', ',', '.'];
  /** Tóniny psané béčky (výšky kořene): dur F, B, Es, As, Des; moll d, g, c, f, b. */
  const FLAT_MAJOR = new Set([5, 10, 3, 8, 1]);
  const FLAT_MINOR = new Set([2, 7, 0, 5, 10]);
  /** Tóniny, kde rozhoduje posuvka autora (Fis / Ges dur, dis / es moll). */
  const EITHER_MAJOR = 6;
  const EITHER_MINOR = 3;
  /** Velikost cache rozborů (počet zápisů); po naplnění se vyprázdní. */
  const CACHE_MAX = 2000;

  /** @type {Map<string, ParsedChord | null>} */
  const cache = new Map();

  /**
   * Kořen akordu na pozici i: písmeno A–H a posuvka (#, ♯, b, ♭, česky is / es / s). `Esus4` není
   * `Es` + `us4`: posuvka s / es se nebere, když za ní následuje „us“. `s` jen po A a E (As, Es).
   * @param {string} s @param {number} i @param {ChordNames} names
   * @returns {(ChordRoot & { end: number }) | null}
   */
  function rootAt(s, i, names) {
    const ch = s[i];
    if (!/^[A-H]$/.test(ch || '')) return null;
    const base = ch === 'B' ? (names === 'en' ? 11 : 10) : NATURAL[/** @type {keyof typeof NATURAL} */ (ch)];
    const rest = s.slice(i + 1);
    /** @type {[string, number, AccStyle] | null} */
    let acc = null;
    if (rest.startsWith('#')) acc = ['#', 1, 'ascii'];
    else if (rest.startsWith('♯')) acc = ['♯', 1, 'uni'];
    else if (rest.startsWith('♭')) acc = ['♭', -1, 'uni'];
    else if (rest.startsWith('b')) acc = ['b', -1, 'ascii'];
    else if (rest.startsWith('is')) acc = ['is', 1, 'cz'];
    else if (rest.startsWith('es') && !rest.startsWith('esus')) acc = ['es', -1, 'cz'];
    else if (rest.startsWith('s') && (ch === 'A' || ch === 'E') && !rest.startsWith('sus')) acc = ['s', -1, 'cz'];
    if (!acc) return { root: base, text: ch, acc: 0, style: '', end: i + 1 };
    // B s béčkem (Bb, B♭, Bes) je b v obou zápisech.
    const root = ch === 'B' && acc[1] < 0 ? 10 : (base + acc[1] + 12) % 12;
    return { root, text: ch + acc[0], acc: acc[1], style: acc[2], end: i + 1 + acc[0].length };
  }

  /** Skládá se kvalita jen z povolených částí? @param {string} q */
  function validQuality(q) {
    let i = 0;
    while (i < q.length) {
      const d = /^\d+/.exec(q.slice(i));
      if (d) {
        i += d[0].length;
        continue;
      }
      const t = TOKENS.find((x) => q.startsWith(x, i));
      if (!t) return false;
      i += t.length;
    }
    return true;
  }

  /**
   * Rozbor zápisu akordu: kořen [kvalita] [/bas]. Kvalita se nerozebírá (jen se pozná moll: m, mi,
   * min nebo - na začátku, ne maj); lomítko s číslicí je kvalita (`6/9`), bas začíná písmenem A–H
   * a končí zápis. Nerozpoznaný zápis → null. Výsledek je z cache: neměnit.
   * @param {string} s @param {ChordNames} [names]
   * @returns {ParsedChord | null}
   */
  function parse(s, names = 'cs') {
    const key = names + '\u0001' + s;
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    const res = parseRaw(String(s), names);
    if (cache.size >= CACHE_MAX) cache.clear();
    cache.set(key, res);
    return res;
  }

  /** @param {string} s @param {ChordNames} names @returns {ParsedChord | null} */
  function parseRaw(s, names) {
    const r = rootAt(s, 0, names);
    if (!r) return null;
    let end = s.length;
    /** @type {ChordRoot | undefined} */
    let bass;
    const slash = s.lastIndexOf('/');
    if (slash >= r.end && /^[A-H]$/.test(s[slash + 1] || '')) {
      const b = rootAt(s, slash + 1, names);
      if (!b || b.end !== s.length) return null;
      bass = { root: b.root, text: b.text, acc: b.acc, style: b.style };
      end = slash;
    }
    const quality = s.slice(r.end, end);
    if (!validQuality(quality)) return null;
    const minor = /^(m(?!aj)|-)/.test(quality);
    /** @type {ParsedChord} */
    const out = { root: r.root, text: r.text, acc: r.acc, style: r.style, minor, quality };
    if (bass) out.bass = bass;
    return out;
  }

  /**
   * Zápis výšky kořene. Černé klávesy křížkem (C# / C♯ / Cis) nebo béčkem (Db / D♭ / Des, Es, As);
   * b česky vždy `B`, h česky `H`, anglicky `B` (b anglicky `Bb` / `B♭`).
   * @param {number} pc @param {boolean} flat @param {AccStyle} style @param {ChordNames} names
   */
  function spell(pc, flat, style, names) {
    const h = names === 'en' ? 'B' : 'H';
    const nat = ['C', '', 'D', '', 'E', 'F', '', 'G', '', 'A', '', h];
    if (nat[pc]) return nat[pc];
    if (!flat) {
      const letter = nat[pc - 1];
      return letter + (style === 'uni' ? '♯' : style === 'cz' ? 'is' : '#');
    }
    if (pc === 10 && names !== 'en') return 'B';
    const letter = pc === 10 ? 'B' : nat[pc + 1];
    if (style === 'uni') return letter + '♭';
    if (style === 'cz' && pc !== 10) return letter + (letter === 'E' || letter === 'A' ? 's' : 'es');
    return letter + 'b';
  }

  /**
   * Psát tóninu béčky? auto: dur F, B, Es, As, Des a moll d, g, c, f, b béčky; Fis/Ges dur a dis/es moll
   * podle posuvky autora (`authorFlat`), jinak křížky.
   * @param {number} root @param {boolean} minor @param {AccMode} [acc] @param {boolean} [authorFlat]
   */
  function prefersFlat(root, minor, acc = 'auto', authorFlat = false) {
    if (acc === 'sharp') return false;
    if (acc === 'flat') return true;
    if ((minor && root === EITHER_MINOR) || (!minor && root === EITHER_MAJOR)) return !!authorFlat;
    return minor ? FLAT_MINOR.has(root) : FLAT_MAJOR.has(root);
  }

  /** @param {number} n */
  function mod12(n) {
    return ((Math.trunc(n) % 12) + 12) % 12;
  }

  /**
   * Akord posunutý o `n` půltónů. Kořen i bas se přepočítají, kvalita zůstane doslova; zápis posuvky
   * ve stylu autora (# / ♯ / is), u kořene bez posuvky `opts.style` (převládající v písni). n ≡ 0
   * nebo nerozpoznaný akord → beze změny.
   * @param {string} s @param {number} n @param {TransposeOpts} [opts]
   */
  function transpose(s, n, opts = {}) {
    const shift = mod12(n);
    if (!shift) return s;
    const names = opts.names || 'cs';
    const p = parse(s, names);
    if (!p) return s;
    const root = (p.root + shift) % 12;
    const flat = opts.flat !== undefined ? opts.flat : prefersFlat(root, p.minor, opts.acc || 'auto', p.acc < 0);
    const style = p.style || opts.style || 'ascii';
    let out = spell(root, flat, style, names) + p.quality;
    if (p.bass) out += '/' + spell((p.bass.root + shift) % 12, flat, p.bass.style || style, names);
    return out;
  }

  /**
   * Akordy platné pro variantu: vlastní `k`, jinak `k` řádku (pozice, jak jsou uložené).
   * @param {Song} song @param {string} variantId @param {string} [lineId] řádek varianty (jinak se dohledá)
   * @returns {Chords | undefined}
   */
  function effective(song, variantId, lineId) {
    const v = song.a[variantId];
    if (!v) return undefined;
    if (v.k && v.k.length) return v.k;
    const lid = lineId !== undefined ? lineId : LC.model.lineOfVariant(song).get(variantId);
    const line = lid !== undefined ? song.r[lid] : undefined;
    return line && line.k && line.k.length ? line.k : undefined;
  }

  /**
   * Všechny zápisy akordů písně: `main` = jen používané varianty v pořadí písně, jinak všechny
   * varianty i řádky.
   * @param {Song} song @param {boolean} [main]
   */
  function chordTexts(song, main = false) {
    /** @type {string[]} */
    const out = [];
    if (main) {
      for (const lid of LC.model.lineOrder(song)) {
        const k = effective(song, song.r[lid].m, lid);
        if (k) for (const c of k) out.push(c[1]);
      }
      return out;
    }
    for (const line of Object.values(song.r)) if (line.k) for (const c of line.k) out.push(c[1]);
    for (const v of Object.values(song.a)) if (v.k) for (const c of v.k) out.push(c[1]);
    return out;
  }

  /**
   * Zápis H/B pro píseň: akord s kořenem `H` = česky vždy, jinak podle nastavení.
   * @param {Song} song @param {ChordNames} [pref]
   * @returns {ChordNames}
   */
  function namesOf(song, pref = 'cs') {
    return chordTexts(song).some((c) => /^H/.test(c) && parse(c, 'cs')) ? 'cs' : pref;
  }

  /**
   * Tónina: první rozpoznaný akord (písně v pořadí používaných variant, nebo seznamu zápisů).
   * @param {Song | string[]} src @param {ChordNames} [names]
   * @returns {ChordKey | null}
   */
  function keyOf(src, names = 'cs') {
    const list = Array.isArray(src) ? src : chordTexts(src, true);
    for (const c of list) {
      const p = parse(c, names);
      if (p) return { root: p.root, minor: p.minor, flat: p.acc < 0 };
    }
    return null;
  }

  /**
   * Převládající zápis posuvek v písni (pro kořeny bez posuvky); bez posuvek ascii.
   * @param {Song} song @param {ChordNames} [names] @returns {AccStyle}
   */
  function styleOf(song, names = 'cs') {
    /** @type {Record<string, number>} */
    const n = { ascii: 0, uni: 0, cz: 0 };
    for (const c of chordTexts(song)) {
      const p = parse(c, names);
      if (p && p.style) n[p.style]++;
    }
    return n.cz > n.ascii && n.cz >= n.uni ? 'cz' : n.uni > n.ascii ? 'uni' : 'ascii';
  }

  /**
   * Pravopis transpozice celé písně o `n` (jednotné ♯/♭ podle tóniny po transpozici).
   * @param {Song} song @param {number} n @param {{ names?: ChordNames, acc?: AccMode }} [opts]
   * @returns {TransposeOpts}
   */
  function spelling(song, n, opts = {}) {
    const names = namesOf(song, opts.names || 'cs');
    const acc = opts.acc || 'auto';
    const key = keyOf(song, names);
    /** @type {TransposeOpts} */
    const out = { names, acc, style: styleOf(song, names) };
    if (key) out.flat = prefersFlat((key.root + mod12(n)) % 12, key.minor, acc, key.flat);
    return out;
  }

  /**
   * Akordy k zobrazení nad textem: pozice v textu bez značek (v režimu `st` přes rozbor důrazu, akord
   * na značce „+“ patří k písmenu za ní), pozice za koncem textu na konci. Pořadí zůstává, pozice
   * jsou neklesající (dva akordy mohou připadnout na stejné místo). `shift` = transpozice − capo.
   * @param {string} x @param {Chords | undefined} k
   * @param {TransposeOpts & { st?: boolean, lg?: string, shift?: number }} [opts]
   * @returns {ChordView[]}
   */
  function display(x, k, opts = {}) {
    if (!k || !k.length) return [];
    const names = opts.names || 'cs';
    const shift = mod12(opts.shift || 0);
    const p = opts.st ? LC.stress.parse(x, true, opts.lg || 'cs') : null;
    const len = p ? p.map.length - 1 : Array.from(x).length;
    const xLen = p ? p.map[p.map.length - 1] : len;
    return k.map(([pos, text]) => {
      const xi = Math.min(pos, xLen);
      const at = p ? LC.stress.toPlain(p, xi) : xi;
      return { at, pos, chord: shift ? transpose(text, shift, opts) : text, text, known: !!parse(text, names) };
    });
  }

  /**
   * Řádek akordů pro text pevné šířky (TXT): akord ve sloupci svého znaku, srážka → hned za předchozím
   * s jednou mezerou. Bez mezer na konci.
   * @param {{ at: number, chord: string }[]} items
   */
  function chordLine(items) {
    let out = '';
    let col = 0;
    for (const it of items) {
      const at = col ? Math.max(it.at, col + 1) : it.at;
      out += ' '.repeat(at - col) + it.chord;
      col = at + Array.from(it.chord).length;
    }
    return out;
  }

  /**
   * Zápis akordu k uložení: NFC, bez bílých a řídicích znaků, nejvýš 16 znaků (UTF-16, jako validace).
   * @param {unknown} s
   */
  function clean(s) {
    const out = String(s === undefined || s === null ? '' : s)
      .normalize('NFC')
      .replace(/[\s\u0000-\u001f\u007f]/g, '');
    return U.cutChars(out, U.LIMITS.chordText);
  }

  /** Vstup z pole (UX akordů kap. 2): první písmeno a–h velké (`am` → `Am`). @param {string} s */
  function fixCase(s) {
    return /^[a-h]/.test(s) ? s[0].toUpperCase() + s.slice(1) : s;
  }

  /**
   * Jedna úprava, která z `a` udělá `b` (společný začátek a konec v kódových bodech).
   * @param {string} a @param {string} b @returns {{ at: number, del: number, ins: string }}
   */
  function diff(a, b) {
    const x = Array.from(a);
    const y = Array.from(b);
    let p = 0;
    while (p < x.length && p < y.length && x[p] === y[p]) p++;
    let s = 0;
    while (s < x.length - p && s < y.length - p && x[x.length - 1 - s] === y[y.length - 1 - s]) s++;
    return { at: p, del: x.length - p - s, ins: y.slice(p, y.length - s).join('') };
  }

  /**
   * Akordy po změně textu varianty z `before` na `after` (UX akordů 3.4). Akord jede se svým znakem;
   * akord na smazaném znaku jde na začátek smazaného úseku (na přepsaném znaku zůstane, když nový text
   * sahá až k němu). Při srážce jde přesunutý akord na nejbližší volné místo před dalším akordem; když
   * tam místo není, posunou se akordy doprava (i za konec textu, kde „čekají“). Akordy se nemažou;
   * zahodí se jen akord s pozicí nad limit formátu.
   * @param {Chords | undefined} k @param {string} before @param {string} after
   * @returns {Chords | undefined}
   */
  function shiftForText(k, before, after) {
    if (!k || !k.length || before === after) return k;
    const e = diff(before, after);
    const ins = Array.from(e.ins).length;
    const end = e.at + e.del;
    const items = k.map(([p, chord]) => {
      if (p < e.at) return { p, chord, moved: false };
      if (p >= end) return { p: p + ins - e.del, chord, moved: false };
      return { p: p < e.at + ins ? p : e.at, chord, moved: true };
    });
    /** @type {Chords} */
    let out = [];
    let fits = true;
    for (let i = 0; i < items.length && fits; i++) {
      const it = items[i];
      const lo = out.length ? out[out.length - 1][0] + 1 : 0;
      if (!it.moved) {
        if (it.p < lo) fits = false;
        else out.push([it.p, it.chord]);
        continue;
      }
      // Horní mez: před dalším akordem, který zůstal na svém znaku (s místem pro přesunuté mezi nimi).
      let hi = Infinity;
      for (let j = i + 1; j < items.length; j++) {
        if (!items[j].moved) {
          hi = items[j].p - (j - i);
          break;
        }
      }
      if (hi < lo) fits = false;
      else out.push([Math.min(Math.max(it.p, lo), hi), it.chord]);
    }
    if (!fits) {
      out = [];
      for (const it of items) out.push([Math.max(it.p, out.length ? out[out.length - 1][0] + 1 : 0), it.chord]);
    }
    const kept = out.filter((c) => c[0] <= U.LIMITS.lineText);
    return kept.length ? kept : undefined;
  }

  /** Počet kódových bodů. @param {string} s */
  function cpLength(s) {
    return Array.from(s).length;
  }

  function clearCache() {
    cache.clear();
  }

  const api = {
    parse, transpose, prefersFlat, spell, effective, chordTexts, namesOf, keyOf, styleOf, spelling, display,
    chordLine, clean, fixCase, diff, shiftForText, cpLength, clearCache, CACHE_MAX,
  };
  LC.chords = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
