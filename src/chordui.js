// @ts-check
// Zobrazení akordů (UX akordů kap. 4–6, 10) bez DOM: nastavení zařízení (Zobrazit akordy, transpozice
// a capo podle písně, posuvky, zápis H/B), akordy řádku k zobrazení, rozdělení řádku na úseky „akord nad
// textem“ pro Čtení / Oblíbené / kombinace, výslovnost akordu a popis řádku pro čtečku.
//
// Nastavení patří zařízení: do písně, odkazu, souboru, synchronizace ani Zpět nejde (docs/url-format.md
// kap. 2a „Transpozice je jen zobrazení“).
(function (LC) {
  'use strict';

  /** Klíče localStorage (konvence `lyricon:…`). */
  const KEYS = {
    view: 'lyricon:chord-view',
    key: 'lyricon:chord-key',
    acc: 'lyricon:chord-acc',
    names: 'lyricon:chord-names',
  };
  /** Transpozice a capo se pamatují pro tolik naposledy změněných písní. */
  const KEY_MAX = 200;
  const T_MAX = 11;
  const C_MAX = 11;

  /**
   * @typedef {{ t: number, c: number }} ChordKeyView transpozice (−11…11) a capo (0–11) jedné písně
   * @typedef {{ getItem(k: string): string | null, setItem(k: string, v: string): void, removeItem?(k: string): void }} PrefStorage
   */

  /** @param {unknown} n @param {number} lo @param {number} hi */
  function clampInt(n, lo, hi) {
    const v = Math.trunc(Number(n));
    return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : 0;
  }

  /**
   * Nastavení akordů na tomto zařízení. Bez úložiště (nebo při chybě) platí jen do obnovení stránky.
   * @param {PrefStorage | null} storage
   */
  function createPrefs(storage) {
    /** @type {Record<string, string>} */
    const mem = {};
    /** @param {string} k */
    const get = (k) => {
      try {
        const v = storage ? storage.getItem(k) : null;
        return v === null || v === undefined ? (k in mem ? mem[k] : null) : v;
      } catch {
        return k in mem ? mem[k] : null;
      }
    };
    /** @param {string} k @param {string} v */
    const set = (k, v) => {
      mem[k] = v;
      try {
        if (storage) storage.setItem(k, v);
      } catch {
        /* bez úložiště: platí do obnovení stránky */
      }
    };
    /** @returns {[string, number, number][]} */
    const keyList = () => {
      try {
        const v = JSON.parse(get(KEYS.key) || '[]');
        return Array.isArray(v) ? v.filter((x) => Array.isArray(x) && typeof x[0] === 'string') : [];
      } catch {
        return [];
      }
    };
    return {
      /** Zobrazit akordy (výchozí ano). */
      show: () => get(KEYS.view) !== '0',
      /** @param {boolean} on */
      setShow: (on) => set(KEYS.view, on ? '1' : '0'),
      /** @returns {'auto' | 'sharp' | 'flat'} */
      acc: () => {
        const v = get(KEYS.acc);
        return v === 'sharp' || v === 'flat' ? v : 'auto';
      },
      /** @param {'auto' | 'sharp' | 'flat'} v */
      setAcc: (v) => set(KEYS.acc, v),
      /** @returns {'cs' | 'en'} */
      names: () => (get(KEYS.names) === 'en' ? 'en' : 'cs'),
      /** @param {'cs' | 'en'} v */
      setNames: (v) => set(KEYS.names, v),
      /** Transpozice a capo písně `id`. @param {string} id @returns {ChordKeyView} */
      key: (id) => {
        const hit = keyList().find((x) => x[0] === id);
        return hit ? { t: clampInt(hit[1], -T_MAX, T_MAX), c: clampInt(hit[2], 0, C_MAX) } : { t: 0, c: 0 };
      },
      /**
       * Uloží transpozici a capo písně (nuly záznam odeberou); naposledy změněná píseň je na konci,
       * nejstarší nad KEY_MAX vypadnou.
       * @param {string} id @param {ChordKeyView} v
       */
      setKey: (id, v) => {
        const t = clampInt(v.t, -T_MAX, T_MAX);
        const c = clampInt(v.c, 0, C_MAX);
        const list = keyList().filter((x) => x[0] !== id);
        if (t || c) list.push([id, t, c]);
        set(KEYS.key, JSON.stringify(list.slice(-KEY_MAX)));
      },
    };
  }

  /** Má píseň aspoň jeden akord (u varianty nebo řádku)? @param {Song} song */
  function hasChords(song) {
    for (const v of Object.values(song.a)) if (v.k && v.k.length) return true;
    for (const l of Object.values(song.r)) if (l.k && l.k.length) return true;
    return false;
  }

  /**
   * Volby zobrazení akordů písně: posun = transpozice − capo, jednotný pravopis ♯/♭ podle tóniny po posunu.
   * @param {Song} song @param {{ t: number, c: number, names: 'cs' | 'en', acc: 'auto' | 'sharp' | 'flat' }} v
   */
  function viewOpts(song, v) {
    const shift = v.t - v.c;
    const sp = LC.chords.spelling(song, shift, { names: v.names, acc: v.acc });
    return { ...sp, shift, st: song.st === 1, lg: typeof song.lg === 'string' ? song.lg : 'cs', t: v.t, c: v.c };
  }

  /**
   * Akordy varianty k zobrazení. `raw` = pozice v zápisu 1:1 (editovaný řádek písně s důrazem), jinak
   * v textu ke čtení.
   * @param {Song} song @param {string} vid @param {string | undefined} lid
   * @param {ReturnType<typeof viewOpts>} opts @param {boolean} [raw]
   */
  function items(song, vid, lid, opts, raw = false) {
    const v = song.a[vid];
    if (!v) return [];
    return LC.chords.display(v.x, LC.chords.effective(song, vid, lid), { ...opts, st: raw ? false : opts.st });
  }

  /** České názvy tónů: křížkem, béčkem. */
  const CZ_SHARP = ['C', 'Cis', 'D', 'Dis', 'E', 'F', 'Fis', 'G', 'Gis', 'A', 'Ais', 'H'];
  const CZ_FLAT = ['C', 'Des', 'D', 'Es', 'E', 'F', 'Ges', 'G', 'As', 'A', 'B', 'H'];

  /** @param {{ root: number, acc: number }} r */
  function czName(r) {
    return (r.acc > 0 ? CZ_SHARP : CZ_FLAT)[r.root];
  }

  /**
   * Výslovnost akordu pro čtečku (UX akordů 10): kořen česky podle zápisu, „moll“, kvalita doslova,
   * „bas H“. Nerozpoznaný doslova.
   * @param {string} chord @param {'cs' | 'en'} [names]
   */
  function speak(chord, names = 'cs') {
    const p = LC.chords.parse(chord, names);
    if (!p) return chord;
    let q = p.quality;
    let out = czName(p);
    if (p.minor) {
      q = q.replace(/^(min|mi|m|-)/, '');
      out = out.toLowerCase() + ' moll';
    }
    if (q) out += ' ' + q;
    if (p.bass) out += ', bas ' + czName(p.bass);
    return out;
  }

  /** @param {string} ch */
  const isSpace = (ch) => /\s/.test(ch);

  /**
   * Slovo, nad kterým akord leží (pozice v kódových bodech textu); nad mezerou další slovo, za koncem null.
   * @param {string[]} cps @param {number} at
   */
  function wordAt(cps, at) {
    let i = at;
    while (i < cps.length && isSpace(cps[i])) i++;
    if (i >= cps.length) return null;
    let a = i;
    while (a > 0 && !isSpace(cps[a - 1])) a--;
    let b = i;
    while (b < cps.length && !isSpace(cps[b])) b++;
    return cps.slice(a, b).join('');
  }

  /**
   * Popis akordů řádku pro čtečku: „Akordy: a moll nad Když, G nad spí.“ (prázdný = bez akordů).
   * @param {{ at: number, chord: string, known: boolean }[]} list @param {string} text text ke čtení
   * @param {{ names?: 'cs' | 'en', shift?: number }} [opts]
   */
  function describe(list, text, opts = {}) {
    if (!list.length) return '';
    const cps = Array.from(text);
    const parts = list.map((it) => {
      const w = wordAt(cps, it.at);
      const say = speak(it.chord, opts.names) + (!it.known && opts.shift ? ', nerozpoznaný' : '');
      return say + (w ? ' nad ' + w : ' na konci');
    });
    return 'Akordy: ' + parts.join(', ') + '.';
  }

  /**
   * @typedef {{ chords: { chord: string, known: boolean }[], t: string, mid: boolean }} ChordCol
   *   sloupec „akord nad textem“: t = text pod akordem (do konce slova nebo do dalšího akordu);
   *   mid = sloupec končí uprostřed slova (další akord ve stejném slově, spojovník při roztažení)
   * @typedef {string | { word: (string | ChordCol)[] }} ReadPiece volný text, nebo nedělitelné slovo s akordy
   */

  /**
   * Řádek ke čtení rozdělený na úseky (UX akordů 4.5): akordy na stejném místě v jednom sloupci, sloupec
   * nese text od akordu do konce slova, zbytek je volný text (zalamuje se). Části slova se sloupci tvoří
   * nedělitelné slovo. Akordy za koncem textu = sloupec bez textu na konci.
   * @param {string} text text ke čtení (kódové body jako `at`)
   * @param {{ at: number, chord: string, known: boolean }[]} list pozice neklesající
   * @returns {ReadPiece[]}
   */
  function readPieces(text, list) {
    const cps = Array.from(text);
    /** @type {{ at: number, chords: { chord: string, known: boolean }[] }[]} */
    const cols = [];
    for (const it of list) {
      const at = Math.min(it.at, cps.length);
      const last = cols[cols.length - 1];
      if (last && last.at === at) last.chords.push({ chord: it.chord, known: it.known });
      else cols.push({ at, chords: [{ chord: it.chord, known: it.known }] });
    }
    /** @type {(string | ChordCol)[]} */
    const units = [];
    if (!cols.length || cols[0].at > 0) units.push(cps.slice(0, cols.length ? cols[0].at : cps.length).join(''));
    cols.forEach((c, i) => {
      const end = i + 1 < cols.length ? cols[i + 1].at : cps.length;
      let j = c.at;
      // Nad mezerou: sloupec nese jen tu mezeru.
      if (j < end && isSpace(cps[j])) j++;
      else while (j < end && !isSpace(cps[j])) j++;
      const mid = j === end && end < cps.length && end > c.at && !isSpace(cps[end - 1]) && !isSpace(cps[end]);
      units.push({ chords: c.chords, t: cps.slice(c.at, j).join(''), mid });
      if (j < end) units.push(cps.slice(j, end).join(''));
    });
    // Slova: konec volného textu bez mezery na konci patří k následujícímu sloupci; sloupec uprostřed
    // slova (mid) drží další sloupec ve stejném slově.
    /** @type {ReadPiece[]} */
    const out = [];
    /** @type {(string | ChordCol)[] | null} */
    let word = null;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (typeof u === 'string') {
        if (!u) continue;
        const next = units[i + 1];
        const m = /\S+$/.exec(u);
        if (next && typeof next !== 'string' && m && !/^\s/.test(next.t)) {
          if (m.index) out.push(u.slice(0, m.index));
          word = [m[0]];
        } else out.push(u);
        continue;
      }
      if (!word) word = [];
      word.push(u);
      if (!u.mid) {
        out.push({ word });
        word = null;
      }
    }
    if (word) out.push({ word });
    return out;
  }

  /** Znaménko transpozice: +2, −1 (U+2212), 0. @param {number} n */
  function signed(n) {
    return n > 0 ? '+' + n : n < 0 ? '−' + -n : '0';
  }

  /** Stav na tlačítku v hlavičce: „+2“, „c3“, „+2 c3“ (prázdný = bez posunu). @param {ChordKeyView} v */
  function badge(v) {
    return [v.t ? signed(v.t) : '', v.c ? 'c' + v.c : ''].filter(Boolean).join(' ');
  }

  /**
   * Popisek tlačítka Píseň pro čtečku: „Píseň“, „, transpozice +2“, „, capo 3“, „, má vzkaz“.
   * @param {ChordKeyView} v @param {boolean} note
   */
  function buttonLabel(v, note) {
    return 'Píseň' + (v.t ? ', transpozice ' + signed(v.t) : '') + (v.c ? ', capo ' + v.c : '') + (note ? ', má vzkaz' : '');
  }

  /** Řádek pod názvem ve Čtení: „Capo 3“, „Transpozice +2“, „Capo 3 · transpozice +2“. @param {ChordKeyView} v */
  function readerNote(v) {
    if (v.c && v.t) return 'Capo ' + v.c + ' · transpozice ' + signed(v.t);
    if (v.c) return 'Capo ' + v.c;
    if (v.t) return 'Transpozice ' + signed(v.t);
    return '';
  }

  /** „půltón / půltóny / půltónů“ (1, 2–4, 5+). @param {number} n */
  function semitones(n) {
    const a = Math.abs(n);
    return signed(n) + ' ' + (a === 1 ? 'půltón' : a >= 2 && a <= 4 ? 'půltóny' : 'půltónů');
  }

  /**
   * Tónina pro popisky nabídky: název tóniny po posunu o `n` (kořen prvního rozpoznaného akordu, moll
   * s „m“), nebo null bez rozpoznaného akordu.
   * @param {Song} song @param {number} n @param {{ names: 'cs' | 'en', acc: 'auto' | 'sharp' | 'flat' }} v
   */
  function keyName(song, n, v) {
    const sp = LC.chords.spelling(song, n, { names: v.names, acc: v.acc });
    const key = LC.chords.keyOf(song, sp.names || 'cs');
    if (!key) return null;
    const root = (key.root + ((n % 12) + 12)) % 12;
    const style = sp.style || 'ascii';
    const name = n % 12 === 0 ? firstRootText(song, sp.names || 'cs') : LC.chords.spell(root, !!sp.flat, style, sp.names || 'cs');
    return name + (key.minor ? 'm' : '');
  }

  /** Kořen prvního rozpoznaného akordu, jak je napsaný. @param {Song} song @param {'cs' | 'en'} names */
  function firstRootText(song, names) {
    for (const c of LC.chords.chordTexts(song, true)) {
      const p = LC.chords.parse(c, names);
      if (p) return p.text;
    }
    return '';
  }


  // ---------- zápis akordů (UX akordů kap. 3.2, 3.3, 4.2, 4.3) ----------

  /**
   * Začátky slov v zápisu varianty (kódové body). Značky důrazu mezery nemají, takže slovo začíná
   * i značkou „+“ (akord na ní patří k písmenu za ní).
   * @param {string} x
   */
  function wordStarts(x) {
    const cps = Array.from(x);
    /** @type {number[]} */
    const out = [];
    for (let i = 0; i < cps.length; i++) if (!isSpace(cps[i]) && (i === 0 || isSpace(cps[i - 1]))) out.push(i);
    return out;
  }

  /**
   * Místo akordu v zápisu varianty (kódový bod): v písni s důrazem jsou značka „+“ (a jiné značky před
   * písmenem) a písmeno za ní jedno místo – vrací pozici písmena, stejně jako pás slabik. Bez důrazu
   * a za koncem textu (čekající akordy) beze změny.
   * @param {string} x @param {number} at @param {boolean} st @param {string} lg
   */
  function placeAt(x, at, st, lg) {
    if (!st || at < 0 || at >= Array.from(x).length) return at;
    const p = LC.stress.parse(x, true, lg);
    return p.map[LC.stress.toPlain(p, at)];
  }

  /**
   * Začátek dalšího (dir 1) nebo předchozího (dir −1) slova od pozice `at`; null = žádné není
   * (bublina na posledním slově zavře, UX akordů 3.2).
   * @param {string} x @param {number} at @param {1 | -1} dir
   * @returns {number | null}
   */
  function nextWord(x, at, dir) {
    const starts = wordStarts(x);
    if (dir > 0) {
      const n = starts.find((w) => w > at);
      return n === undefined ? null : n;
    }
    // Uvnitř slova: předchozí slovo je to před ním (ne začátek téhož slova).
    const cps = Array.from(x);
    let from = at;
    if (at < cps.length && !isSpace(cps[at])) while (from > 0 && !isSpace(cps[from - 1])) from--;
    for (let i = starts.length - 1; i >= 0; i--) if (starts[i] < from) return starts[i];
    return null;
  }

  /**
   * Slovo a slabika textu ke čtení nad pozicí `at` zápisu (popisek bubliny „Akord nad „lampy““ a pole
   * pro čtečku). Nad mezerou další slovo; za koncem textu prázdné.
   * @param {string} x @param {number} at @param {boolean} st @param {string} lg
   * @returns {{ word: string, syllable: string }}
   */
  function placeInfo(x, at, st, lg) {
    const p = LC.stress.parse(x, st, lg);
    const pi = st ? LC.stress.toPlain(p, at) : Math.min(at, p.read.length);
    const cps = Array.from(p.read);
    const word = wordAt(cps, pi) || '';
    let i = pi;
    while (i < cps.length && isSpace(cps[i])) i++;
    const y = p.syl.find((q) => q.from <= i && i < q.to);
    return { word, syllable: y ? cps.slice(y.from, y.to).join('') : word };
  }

  /**
   * @typedef {{ text: string, syllable: string, word: string, at: number,
   *   chords: { pos: number, chord: string }[] }} BandSeg
   *   segment pásu slabik: text (s interpunkcí slova), slabika a slovo pro popisek, at = začátek
   *   segmentu v zápisu (kódový bod v x, sem se zapisuje nový akord), akordy v segmentu (pos = uložená
   *   pozice) v pořadí
   * @typedef {{ words: BandSeg[][], segs: BandSeg[], exact: boolean }} Band
   *   exact = řádek má akord mimo začátek slabiky nebo dva v jedné slabice (věta o přesné poloze)
   */

  /**
   * Pás slabik pro zápis akordů (UX akordů 4.3): slova jako skupiny segmentů po slabikách (interpunkce
   * drží slabiku), slovo bez slabik (číslice, *DJ*) je jeden segment. Akord patří do segmentu, ve kterém
   * leží; nad mezerou do dalšího segmentu, za koncem textu do posledního. `view` = volby zobrazení
   * (viewOpts): akordy po transpozici / capu a v pravopisu jako vrstva v Psaní (jen k zobrazení, zápis
   * je pak zablokovaný); bez něj akordy doslova.
   * @param {string} x @param {Chords | undefined} k uložené akordy varianty (bez transpozice)
   * @param {boolean} st @param {string} lg @param {ReturnType<typeof viewOpts> | null} [view]
   * @returns {Band}
   */
  function band(x, k, st, lg, view = null) {
    const p = LC.stress.parse(x, st, lg);
    const ch = Array.from(p.read);
    const lower = Array.from(p.read.toLocaleLowerCase('cs'));
    /** @type {BandSeg[][]} */
    const words = [];
    /** @type {{ seg: BandSeg, a: number, b: number }[]} */
    const flat = [];
    let i = 0;
    while (i < ch.length) {
      if (isSpace(ch[i])) {
        i++;
        continue;
      }
      let j = i;
      while (j < ch.length && !isSpace(ch[j])) j++;
      const syls = p.syl.filter((y) => y.from >= i && y.from < j);
      const word = lower.slice(i, j).join('');
      /** @type {BandSeg[]} */
      const segs = [];
      const bounds = syls.length ? syls.map((y, n) => [n === 0 ? i : y.from, n === syls.length - 1 ? j : syls[n + 1].from, y.from, y.to]) : [[i, j, i, j]];
      for (const [a, b, sa, sb] of bounds) {
        const seg = { text: ch.slice(a, b).join(''), syllable: lower.slice(sa, sb).join(''), word, at: p.map[a], chords: /** @type {{ pos: number, chord: string }[]} */ ([]) };
        segs.push(seg);
        flat.push({ seg, a, b });
      }
      words.push(segs);
      i = j;
    }
    let exact = false;
    if (flat.length) {
      for (const it of LC.chords.display(x, k, { ...(view || {}), st, lg })) {
        const hit = flat.find((f) => it.at < f.b) || flat[flat.length - 1];
        if (it.at < hit.a || it.at >= hit.b) exact = true;
        else if (it.at !== hit.a) exact = true;
        if (hit.seg.chords.length) exact = true;
        hit.seg.chords.push({ pos: it.pos, chord: view ? it.chord : it.text });
      }
    }
    return { words, segs: flat.map((f) => f.seg), exact };
  }

  /**
   * Čipy rychlého zápisu (UX akordů 3.3): akordy, které píseň už má, nejčastější první (při shodě
   * podle prvního výskytu v pořadí písně), nejvýš `max`.
   * @param {Song} song @param {number} [max]
   */
  function topChords(song, max = 8) {
    /** @type {Map<string, number>} */
    const n = new Map();
    for (const c of LC.chords.chordTexts(song, true)) n.set(c, (n.get(c) || 0) + 1);
    for (const c of LC.chords.chordTexts(song)) if (!n.has(c)) n.set(c, 0.5);
    // Řazení je stabilní: při shodě zůstane pořadí prvního výskytu (pořadí vložení do mapy).
    return [...n.entries()].sort((a, b) => b[1] - a[1]).slice(0, max).map((e) => e[0]);
  }

  /**
   * Akordy, na kterých se zápis zastaví (UX akordů 3.5 bod 7): transpozice nebo capo ≠ 0 → zápis
   * zablokovaný, vrací hlášku; jinak null.
   * @param {ChordKeyView} v
   */
  function writeBlocked(v) {
    if (!v.t && !v.c) return null;
    return 'Akordy jsou transponované (' + (v.t ? signed(v.t) : 'capo ' + v.c) + '). Pro úpravy je vrať do původní tóniny.';
  }

  const api = {
    KEYS, KEY_MAX, createPrefs, hasChords, viewOpts, items, speak, wordAt, describe, readPieces, signed, badge,
    buttonLabel, readerNote, semitones, keyName, wordStarts, placeAt, nextWord, placeInfo, band, topChords, writeBlocked,
  };
  LC.chordui = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
