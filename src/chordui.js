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
   * Místo akordu slovy (akordy-pozice kap. 4): „nad Když“, „mezi most, a kde“, „na začátku řádku“,
   * „na konci řádku“.
   * @param {string[]} cps text ke čtení @param {number} at
   */
  function placeWords(cps, at) {
    if (at < 0) return 'na začátku řádku';
    if (at >= cps.length || !cps.slice(at).some((c) => !isSpace(c))) return 'na konci řádku';
    if (isSpace(cps[at])) {
      const before = wordBefore(cps, at);
      const after = wordAt(cps, at);
      if (before && after) return 'mezi ' + before + ' a ' + after;
    }
    const w = wordAt(cps, at);
    return w ? 'nad ' + w : 'na konci řádku';
  }

  /** Slovo před pozicí `at` (přes mezery zpět). @param {string[]} cps @param {number} at */
  function wordBefore(cps, at) {
    let b = at;
    while (b > 0 && isSpace(cps[b - 1])) b--;
    let a = b;
    while (a > 0 && !isSpace(cps[a - 1])) a--;
    return cps.slice(a, b).join('');
  }

  /**
   * Popis akordů řádku pro čtečku: „Akordy: a moll nad Když, C, G, a moll nad spí, E na konci řádku.“
   * (prázdný = bez akordů). Sekvence na jednom místě jedním popisem.
   * @param {{ at: number, chord: string, known: boolean }[]} list @param {string} text text ke čtení
   * @param {{ names?: 'cs' | 'en', shift?: number }} [opts]
   */
  function describe(list, text, opts = {}) {
    if (!list.length) return '';
    const cps = Array.from(text);
    /** @type {{ at: number, say: string[] }[]} */
    const places = [];
    for (const it of list) {
      const at = Math.min(it.at, cps.length);
      const say = speak(it.chord, opts.names) + (!it.known && opts.shift ? ', nerozpoznaný' : '');
      const last = places[places.length - 1];
      if (last && last.at === at) last.say.push(say);
      else places.push({ at, say: [say] });
    }
    return 'Akordy: ' + places.map((p) => p.say.join(', ') + ' ' + placeWords(cps, p.at)).join(', ') + '.';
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
   * nedělitelné slovo. Akordy za koncem textu = sloupec bez textu na konci, akordy začátku řádku (at −1)
   * = sloupec bez textu na začátku.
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
    // Začátek řádku (at −1): prázdný sloupec před textem.
    const start = cols.length && cols[0].at < 0 ? cols.shift() : null;
    if (start) units.push({ chords: start.chords, t: '', mid: false });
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
   * Místo zápisu `at` pro popisky bubliny a čtečku (akordy-pozice kap. 4): druh místa (písmeno,
   * mezera mezi slovy, začátek −1, konec), slovo a slabika textu ke čtení (nad mezerou další slovo,
   * u začátku první slovo), u mezery slova před a za ní.
   * @param {string} x @param {number} at @param {boolean} st @param {string} lg
   * @returns {{ kind: 'syl' | 'space' | 'start' | 'end', word: string, syllable: string, before: string, after: string }}
   */
  function placeInfo(x, at, st, lg) {
    const p = LC.stress.parse(x, st, lg);
    const cps = Array.from(p.read);
    const pi = at < 0 ? -1 : st ? LC.stress.toPlain(p, at) : Math.min(at, p.read.length);
    if (pi < 0) {
      const first = wordAt(cps, 0) || '';
      return { kind: 'start', word: first, syllable: first, before: '', after: first };
    }
    const word = wordAt(cps, pi) || '';
    if (!word) return { kind: 'end', word: '', syllable: '', before: '', after: '' };
    if (isSpace(cps[pi])) {
      const before = wordBefore(cps, pi);
      if (before) return { kind: 'space', word, syllable: word, before, after: word };
    }
    let i = pi;
    while (i < cps.length && isSpace(cps[i])) i++;
    const y = p.syl.find((q) => q.from <= i && i < q.to);
    return { kind: 'syl', word, syllable: y ? cps.slice(y.from, y.to).join('') : word, before: '', after: '' };
  }

  /**
   * Popisky místa (akordy-pozice kap. 4): popisek bubliny, popis pole pro čtečku a místo do hlášení
   * po uložení („nad Když“, „mezi most, a kde“, „na začátku řádku“, „na konci řádku“). `seq` = víc
   * akordů (množné číslo).
   * @param {ReturnType<typeof placeInfo>} info @param {boolean} seq
   */
  function placeText(info, seq) {
    const A = seq ? 'Akordy' : 'Akord';
    if (info.kind === 'start') return { cap: A + ' na začátku řádku', label: A + ' na začátku řádku' + (info.word ? ', před slovem ' + info.word : ''), where: 'na začátku řádku' };
    if (info.kind === 'end') return { cap: A + ' na konci řádku', label: A + ' na konci řádku', where: 'na konci řádku' };
    if (info.kind === 'space') return { cap: A + ' mezi „' + info.before + '“ a „' + info.after + '“', label: A + ' mezi slovy ' + info.before + ' a ' + info.after, where: 'mezi ' + info.before + ' a ' + info.after };
    return { cap: A + ' nad „' + info.word + '“', label: A + ' nad slabikou ' + info.syllable + ', slovo ' + info.word, where: 'nad ' + info.word };
  }

  /**
   * @typedef {{ kind: 'start' | 'syl' | 'space' | 'end', text: string, syllable: string, word: string, at: number,
   *   chords: { pos: number, chord: string }[], before?: string, after?: string }} BandSeg
   *   segment pásu: slabika (`syl`, text s interpunkcí slova), začátek a konec řádku, mezera s akordem;
   *   slabika a slovo pro popisek (u mezery slova `before` a `after`, u začátku první slovo), at = místo
   *   v zápisu (kódový bod v x, −1 = začátek, délka = konec; sem se zapisuje nový akord), akordy
   *   v segmentu (pos = uložená pozice) v pořadí
   * @typedef {{ words: BandSeg[][], segs: BandSeg[], places: number[], exact: boolean }} Band
   *   words = skupiny segmentů (slova; začátek, konec a mezera samostatně), places = místa pro ◀ ▶
   *   (začátek, začátky slabik, mezery mezi slovy, konec; vzestupně); exact = řádek má akord mimo
   *   začátek slabiky nebo dvě místa v jedné slabice (věta o přesné poloze)
   */

  /**
   * Pás slabik pro zápis akordů (UX akordů 4.3, akordy-pozice kap. 5): na krajích segmenty začátek
   * a konec řádku, mezi nimi slova jako skupiny segmentů po slabikách (interpunkce drží slabiku), slovo
   * bez slabik (číslice, *DJ*) je jeden segment. Mezera s akordem je úzký segment mezi slovy. Akord
   * patří do segmentu, ve kterém leží. `view` = volby zobrazení (viewOpts): akordy po transpozici
   * / capu a v pravopisu jako vrstva v Psaní (jen k zobrazení, zápis je pak zablokovaný); bez něj
   * akordy doslova. Prázdný řádek = bez segmentů.
   * @param {string} x @param {Chords | undefined} k uložené akordy varianty (bez transpozice)
   * @param {boolean} st @param {string} lg @param {ReturnType<typeof viewOpts> | null} [view]
   * @returns {Band}
   */
  function band(x, k, st, lg, view = null) {
    const p = LC.stress.parse(x, st, lg);
    const ch = Array.from(p.read);
    const lower = Array.from(p.read.toLocaleLowerCase('cs'));
    const xLen = Array.from(x).length;
    /** @type {BandSeg[][]} */
    const words = [];
    /** @type {{ seg: BandSeg, a: number, b: number }[]} */
    const flat = [];
    /** @type {number[]} mezery mezi slovy (index v textu ke čtení) */
    const gaps = [];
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
        /** @type {BandSeg} */
        const seg = { kind: 'syl', text: ch.slice(a, b).join(''), syllable: lower.slice(sa, sb).join(''), word, at: p.map[a], chords: [] };
        segs.push(seg);
        flat.push({ seg, a, b });
      }
      words.push(segs);
      let n = j;
      while (n < ch.length && isSpace(ch[n])) n++;
      if (n < ch.length) gaps.push(j);
      i = j;
    }
    if (!flat.length) return { words: [], segs: [], places: [], exact: false };
    const wordAround = (/** @type {number} */ at, /** @type {-1 | 1} */ dir) => {
      let b = at;
      if (dir < 0) {
        while (b > 0 && isSpace(ch[b - 1])) b--;
        let a = b;
        while (a > 0 && !isSpace(ch[a - 1])) a--;
        return ch.slice(a, b).join('');
      }
      while (b < ch.length && isSpace(ch[b])) b++;
      let e = b;
      while (e < ch.length && !isSpace(ch[e])) e++;
      return ch.slice(b, e).join('');
    };
    /** @type {BandSeg} */
    const start = { kind: 'start', text: 'začátek', syllable: '', word: wordAround(0, 1), at: -1, chords: [] };
    /** @type {BandSeg} */
    const end = { kind: 'end', text: 'konec', syllable: '', word: '', at: xLen, chords: [] };
    /** @type {Map<number, BandSeg>} mezery s akordem (index v textu ke čtení) */
    const spaces = new Map();
    let exact = false;
    /** @type {Map<BandSeg, number>} uložená pozice prvního akordu segmentu slabiky */
    const placeOf = new Map();
    for (const it of LC.chords.display(x, k, { ...(view || {}), st, lg })) {
      const c = { pos: it.pos, chord: view ? it.chord : it.text };
      if (it.at < 0) {
        start.chords.push(c);
        continue;
      }
      if (it.at >= ch.length || !ch.slice(it.at).some((q) => !isSpace(q))) {
        end.chords.push(c);
        continue;
      }
      if (isSpace(ch[it.at])) {
        let sp = spaces.get(it.at);
        if (!sp) {
          sp = { kind: 'space', text: '␣', syllable: '', word: '', at: p.map[it.at], chords: [], before: wordAround(it.at, -1), after: wordAround(it.at, 1) };
          spaces.set(it.at, sp);
        }
        sp.chords.push(c);
        continue;
      }
      const hit = flat.find((f) => it.at < f.b) || flat[flat.length - 1];
      if (it.at !== hit.a) exact = true;
      const prev = placeOf.get(hit.seg);
      if (prev !== undefined && prev !== it.pos) exact = true;
      placeOf.set(hit.seg, it.pos);
      hit.seg.chords.push(c);
    }
    // Skupiny: začátek, slova a mezery s akordem v pořadí textu, konec.
    /** @type {BandSeg[][]} */
    const out = [[start]];
    const sp = [...spaces.entries()].sort((q, r) => q[0] - r[0]);
    for (const segs of words) {
      const from = flat.findIndex((f) => f.seg === segs[0]);
      const a = flat[from].a;
      while (sp.length && sp[0][0] < a) out.push([/** @type {[number, BandSeg]} */ (sp.shift())[1]]);
      out.push(segs);
    }
    for (const rest of sp) out.push([rest[1]]);
    out.push([end]);
    /** @type {number[]} */
    const places = [-1];
    for (const f of flat) places.push(f.seg.at);
    for (const g of gaps) places.push(p.map[g]);
    places.push(xLen);
    places.sort((q, r) => q - r);
    return { words: out, segs: out.flat(), places: [...new Set(places)], exact };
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
   * zablokovaný, vrací hlášku; jinak null. `hidden` = akordy v písni jsou schované (transpozici nic
   * neukazuje, hláška řekne proč).
   * @param {ChordKeyView} v @param {boolean} [hidden]
   */
  function writeBlocked(v, hidden = false) {
    if (!v.t && !v.c) return null;
    const what = '(' + (v.t ? signed(v.t) : 'capo ' + v.c) + ')';
    if (hidden) return 'Akordy v této písni jsou schované a transponované ' + what + '. Pro zápis je vrať do původní tóniny.';
    return 'Akordy jsou transponované ' + what + '. Pro úpravy je vrať do původní tóniny.';
  }

  const api = {
    KEYS, KEY_MAX, createPrefs, hasChords, viewOpts, items, speak, wordAt, describe, readPieces, signed, badge,
    buttonLabel, readerNote, semitones, keyName, wordStarts, placeAt, nextWord, placeInfo, placeText, band, topChords, writeBlocked,
  };
  LC.chordui = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
