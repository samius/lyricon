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
   * na značce „+“ patří k písmenu za ní), začátek řádku −1, pozice za koncem textu na konci (délka
   * textu). Pořadí zůstává, pozice jsou neklesající (sekvence = víc akordů na stejném místě). `shift` =
   * transpozice − capo.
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
      const at = pos < 0 ? -1 : p ? LC.stress.toPlain(p, xi) : xi;
      return { at, pos, chord: shift ? transpose(text, shift, opts) : text, text, known: !!parse(text, names) };
    });
  }

  /**
   * Odsazení textu řádku pod řádkem akordů (TXT): akordy začátku řádku (at −1) stojí před textem, text
   * se odsadí o jejich šířku + 2 mezery (jako mezi místy, ať akord na prvním písmenu nevypadá jako
   * pokračování sekvence). Bez nich 0.
   * @param {{ at: number, chord: string }[]} items
   */
  function chordIndent(items) {
    const start = items.filter((it) => it.at < 0);
    return start.length ? Array.from(start.map((it) => it.chord).join(' ')).length + 2 : 0;
  }

  /**
   * Řádek akordů pro text pevné šířky (TXT): akord ve sloupci svého znaku, srážka → za předchozím
   * místem aspoň se 2 mezerami, akordy sekvence (stejné místo) oddělené 1 mezerou. Akordy začátku řádku (at −1) od sloupce 0,
   * text se pak odsadí (chordIndent); akordy konce řádku (at ≥ `len`, délka textu) 1 mezeru za textem.
   * Bez mezer na konci.
   * @param {{ at: number, chord: string }[]} items @param {number} [len] délka textu (bez ní bez konce)
   */
  function chordLine(items, len = Infinity) {
    const indent = chordIndent(items);
    let out = '';
    let col = 0;
    let prev = NaN;
    for (const it of items) {
      const want = it.at < 0 ? 0 : indent + (it.at >= len && len > 0 ? len + 1 : it.at);
      const place = it.at >= len && len > 0 ? len : it.at;
      const at = col ? (place === prev ? col + 1 : Math.max(want, col + 2)) : want;
      prev = place;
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
   * Akordy po skupinách podle místa (UX akordů-pozice kap. 7): akordy se stejnou pozicí jdoucí po sobě
   * = jedna skupina (sekvence), pořadí v poli = pořadí hraní.
   * @param {Chords} k @returns {{ p: number, chords: string[] }[]}
   */
  function groups(k) {
    /** @type {{ p: number, chords: string[] }[]} */
    const out = [];
    for (const [p, c] of k) {
      const last = out[out.length - 1];
      if (last && last.p === p) last.chords.push(c);
      else out.push({ p, chords: [c] });
    }
    return out;
  }

  /** Skupiny zpět na pole akordů. @param {{ p: number, chords: string[] }[]} gs @returns {Chords} */
  function flatten(gs) {
    /** @type {Chords} */
    const out = [];
    for (const g of gs) for (const c of g.chords) out.push([g.p, c]);
    return out;
  }

  /**
   * Akordy po změně textu varianty z `before` na `after` (UX akordů 3.4, akordy-pozice kap. 2). Skupina
   * akordů na jednom místě se chová jako jeden akord. Akord jede se svým znakem (i s mezerou); akord na
   * smazaném znaku jde na začátek smazaného úseku (na přepsaném znaku zůstane, když nový text sahá až
   * k němu). Začátek řádku (−1) se nikdy neposune, konec řádku (pozice = délka textu) jede s koncem.
   * Při srážce jde přesunutá skupina na nejbližší volné místo před další skupinou; když tam místo
   * není, posunou se skupiny doprava. Co skončí za koncem textu, patří ke konci řádku. Akordy se
   * nemažou; zahodí se jen akord s pozicí nad limit formátu.
   * @param {Chords | undefined} k @param {string} before @param {string} after
   * @returns {Chords | undefined}
   */
  function shiftForText(k, before, after) {
    if (!k || !k.length || before === after) return k;
    const e = diff(before, after);
    const ins = Array.from(e.ins).length;
    const end = e.at + e.del;
    const items = groups(k).map(({ p, chords }) => {
      if (p < 0) return { p: -1, chords, moved: false };
      if (p < e.at) return { p, chords, moved: false };
      if (p >= end) return { p: p + ins - e.del, chords, moved: false };
      return { p: p < e.at + ins ? p : e.at, chords, moved: true };
    });
    /** @type {{ p: number, chords: string[] }[]} */
    let out = [];
    let fits = true;
    let joinAt = -2;
    for (let i = 0; i < items.length && fits; i++) {
      const it = items[i];
      const last = out.length ? out[out.length - 1].p : -2;
      const lo = last + 1;
      if (!it.moved) {
        if (it.p === joinAt && it.p === last) out[out.length - 1].chords.push(...it.chords);
        else if (it.p < lo) fits = false;
        else out.push({ p: it.p, chords: it.chords });
        continue;
      }
      // Přesunutá skupina (její znak se smazal nebo přepsal) jde na začátek úpravy. Když je tam už
      // skupina, která zůstala na svém znaku, přidá se před ni do sledu (nic se neztratí, Zpět vrátí obojí).
      let next = Infinity;
      for (let j = i + 1; j < items.length; j++) {
        if (!items[j].moved) {
          next = items[j].p;
          break;
        }
      }
      const p = Math.max(it.p, lo, 0);
      if (p >= next) {
        if (next < last) fits = false;
        else if (next === last) out[out.length - 1].chords.push(...it.chords);
        else out.push({ p: next, chords: it.chords.slice() });
        joinAt = next;
      } else out.push({ p, chords: it.chords });
    }
    if (!fits) {
      out = [];
      for (const it of items) out.push({ p: Math.max(it.p, out.length ? out[out.length - 1].p + 1 : -1), chords: it.chords });
    }
    // Za koncem textu je jediné místo: konec řádku (skupiny se tam spojí v pořadí).
    const len = Array.from(after).length;
    const kept = flatten(out.map((g) => ({ p: Math.min(g.p, len), chords: g.chords }))).filter((c) => c[0] <= U.LIMITS.lineText);
    return kept.length ? kept : undefined;
  }

  /**
   * fixCase na začátku každého akordu sledu v poli zápisu (`c,g,am` → `C,G,Am`); za čárkou v závorce ne
   * (`G7(b9,b13)` zůstane).
   * @param {string} s @returns {string}
   */
  function fixSeqCase(s) {
    let depth = 0;
    let start = true;
    let out = '';
    for (const ch of String(s)) {
      if (start && /[a-h]/.test(ch)) out += ch.toUpperCase();
      else out += ch;
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      if (ch === ',' && depth === 0) start = true;
      else if (!/\s/.test(ch)) start = false;
    }
    return out;
  }

  /**
   * Sekvence akordů z pole zápisu (UX akordů-pozice 3.1): čárka odděluje akordy na stejném místě (uvnitř
   * závorky ne: `G7(b9,13)` je jeden akord), mezery kolem a prázdné položky se zahodí, každý akord
   * projde fixCase a clean.
   * @param {string} s @returns {string[]}
   */
  function splitSeq(s) {
    /** @type {string[]} */
    const parts = [];
    let depth = 0;
    let cur = '';
    for (const ch of String(s)) {
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      if (ch === ',' && depth === 0) {
        parts.push(cur);
        cur = '';
      } else cur += ch;
    }
    parts.push(cur);
    return parts.map((x) => clean(fixCase(x.trim()))).filter(Boolean);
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
    chordLine, chordIndent, clean, fixCase, fixSeqCase, diff, shiftForText, groups, splitSeq, cpLength, clearCache, CACHE_MAX,
  };
  LC.chords = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
