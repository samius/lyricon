// @ts-check
// Texty pro rozhraní a export (UX kap. 7, 9, 11): skloňování, data v knihovně, TXT.
// Čisté funkce bez DOM, testují se v Node.
(function (LC) {
  'use strict';
  const M = LC.model;

  /**
   * Předložka „v“ / „ve“ před číslovkou podle jejího vyslovení: ve 2 (dvou), ve 3, ve 4,
   * ve 12–14, ve 20–49, ve 100–199 (stu), ve 200–499…; jinak v (v 1, v 5, v 11, v 50).
   * @param {number} n
   */
  function vPrep(n) {
    n = Math.abs(Math.floor(n));
    if (n >= 1000) {
      const k = Math.floor(n / 1000);
      return k === 1 ? 'v' : vPrep(k);
    }
    if (n >= 100) return n < 500 ? 've' : 'v';
    if (n >= 20) return n < 50 ? 've' : 'v';
    if (n >= 10) return n >= 12 && n <= 14 ? 've' : 'v';
    return n >= 2 && n <= 4 ? 've' : 'v';
  }

  /** Číslovky, před kterými je „ze“: dvou, tří, čtyř, šesti, sedmi (a desítky/stovky z nich). */
  const ZE_DIGITS = [2, 3, 4, 6, 7];

  /**
   * Předložka „z“ / „ze“ před číslovkou ve 2. pádě podle vyslovení: ze 2 (dvou), ze 3, ze 4,
   * ze 6 (šesti), ze 7, ze 13, 14, 16, 17, ze 20–49 a 60–79, ze 100–199 (sta), ze 200… (dvou set);
   * jinak z (z 1, z 5, z 8, z 10–12, z 50, z 1000).
   * @param {number} n
   */
  function zPrep(n) {
    n = Math.abs(Math.floor(n));
    if (n >= 1000) {
      const k = Math.floor(n / 1000);
      return k === 1 ? 'z' : zPrep(k);
    }
    if (n >= 100) {
      const k = Math.floor(n / 100);
      return k === 1 || ZE_DIGITS.includes(k) ? 'ze' : 'z';
    }
    if (n >= 20) return ZE_DIGITS.includes(Math.floor(n / 10)) ? 'ze' : 'z';
    if (n >= 10) return [13, 14, 16, 17].includes(n) ? 'ze' : 'z';
    return ZE_DIGITS.includes(n) ? 'ze' : 'z';
  }

  /** „Varianta 1 z 5“, „Varianta 2 ze 2“ (UX 4.1, 4.2). @param {number} k @param {number} n */
  function variantOf(k, n) {
    return 'Varianta ' + k + ' ' + zPrep(n) + ' ' + n;
  }

  /**
   * Šestý pád s předložkou: „v 1 kombinaci“, „ve 2 kombinacích“, „v 5 kombinacích“.
   * @param {number} n @param {string} one tvar pro 1 @param {string} many tvar pro ostatní
   */
  function inN(n, one, many) {
    return vPrep(n) + ' ' + n + ' ' + (n === 1 ? one : many);
  }

  /** @param {number} n */
  function inCombos(n) {
    return inN(n, 'kombinaci', 'kombinacích');
  }

  /** @param {number} n */
  function inParts(n) {
    return inN(n, 'části', 'částech');
  }

  /**
   * Počet ve 4. pádě: 1 řádek, 2–4 řádky, 0 a 5+ řádků.
   * @param {number} n @param {[string, string, string]} forms
   */
  function count(n, forms) {
    const f = n === 1 ? forms[0] : n >= 2 && n <= 4 ? forms[1] : forms[2];
    return n + ' ' + f;
  }

  /**
   * Lišta před smazáním prázdného řádku se skrytým obsahem: „Řádek má ještě další variantu s textem a poznámku.“
   * @param {{ variants: number, note: boolean, chords: boolean, votes: boolean }} ex
   */
  function lineExtras(ex) {
    const items = [];
    if (ex.variants === 1) items.push('další variantu s textem');
    else if (ex.variants > 1) items.push(count(ex.variants, ['další variantu', 'další varianty', 'dalších variant']) + ' s textem');
    if (ex.note) items.push('poznámku');
    if (ex.chords) items.push('akordy');
    if (ex.votes) items.push('hlasy');
    const list = items.length > 1 ? items.slice(0, -1).join(', ') + ' a ' + items[items.length - 1] : items.join('');
    return 'Řádek má ještě ' + list + '.';
  }

  /** @param {number} n */
  function lines(n) {
    return count(n, ['řádek', 'řádky', 'řádků']);
  }

  /** Lišta označení (UX 5.1): „Označen 1 řádek“, „Označeny 3 řádky“, „Označeno 5 řádků“. @param {number} n */
  function markedLines(n) {
    return (n === 1 ? 'Označen ' : n >= 2 && n <= 4 ? 'Označeny ' : 'Označeno ') + lines(n);
  }

  /** @param {number} ms */
  function startOfDay(ms) {
    const d = new Date(ms);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  }

  /**
   * Čas poslední úpravy v knihovně (UX 9): „dnes 14:02“, „včera“, „12. 12.“, jiný rok „12. 12. 2025“.
   * @param {number} u @param {number} [now]
   */
  function libraryDate(u, now = Date.now()) {
    const d = new Date(u);
    const today = startOfDay(now);
    const day = startOfDay(u);
    if (day === today) return 'dnes ' + d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0');
    if (day === startOfDay(today - 12 * 3600 * 1000)) return 'včera';
    const base = d.getDate() + '. ' + (d.getMonth() + 1) + '.';
    return d.getFullYear() === new Date(now).getFullYear() ? base : base + ' ' + d.getFullYear();
  }

  /** Zobrazovaný název písně. @param {Song} song */
  function songTitle(song) {
    return song.t.trim() || 'Bez názvu';
  }

  /** Název kombinace k zobrazení: prázdný = „Bez názvu“ jako u písní. @param {{ t: string }} combo */
  function comboName(combo) {
    return combo.t.trim() || 'Bez názvu';
  }

  /**
   * Sestavený text (UX 7): používané varianty, prázdné řádky a části bez textu vynechané.
   * @param {Song} song
   * @returns {{ t: string, lines: string[] }[]}
   */
  function assembled(song) {
    const out = [];
    for (const part of song.p) {
      const ls = part.r.map((l) => M.mainText(song, l)).filter((x) => x.trim() !== '');
      if (ls.length) out.push({ t: part.t, lines: ls });
    }
    return out;
  }

  /**
   * TXT (UX 7, plán 6.3): název, prázdný řádek, části `[Název]` + verše, mezi částmi prázdný
   * řádek. Konce řádků \n, na konci jeden \n. Jen výsledné znění.
   *
   * V písni s důrazem (`st`, docs/url-format.md kap. 2b) jde výchozí TXT bez značek: důrazné verzálky
   * malými (první písmeno řádku zůstane), „+“ před písmenem zmizí, *X* → X, \+ \* \\ → znak
   * (LC.stress.readText). `marks: true` = řádky přesně se značením, jak jsou napsané.
   *
   * `chords` = text s akordy (UX akordů 4.7, písmo pevné šířky): nad řádkem s akordy řádek akordů, akord ve
   * sloupci svého znaku v textu bez značek (srážka → za předchozím s mezerou, LC.chords.chordLine). Akordy
   * jako v zobrazení: `t` transpozice, `c` capo (zobrazí se hmaty, t − c; pod názvem „Capo c“), `names`
   * zápis H/B, `acc` posuvky. Akordy začátku řádku stojí před textem (text se odsadí), akordy konce
   * řádku 1 mezeru za ním. Řádek bez textu s akordy (UX akordů 3.4) dá jen řádek akordů, ať se
   * akordy neztratí. Se značkami (`marks`) se akordy nepřidávají (nesedí na sloupce).
   * @param {Song} song
   * @param {{ marks?: boolean, chords?: boolean | { t?: number, c?: number, names?: 'cs' | 'en', acc?: 'auto' | 'sharp' | 'flat' } }} [opts]
   */
  function toTxt(song, opts = {}) {
    const clean = song.st === 1 && !opts.marks;
    const lg = typeof song.lg === 'string' ? song.lg : 'cs';
    const co = opts.chords && !opts.marks ? (opts.chords === true ? {} : opts.chords) : null;
    const capo = co && co.c ? co.c : 0;
    const shift = co ? (co.t || 0) - capo : 0;
    const sp = co ? LC.chords.spelling(song, shift, { names: co.names, acc: co.acc }) : null;
    const blocks = [songTitle(song) + (capo ? '\nCapo ' + capo : '')];
    for (const part of song.p) {
      /** @type {string[]} */
      const out = [];
      for (const lid of part.r) {
        const vid = song.r[lid].m;
        const x = song.a[vid].x;
        const empty = x.trim() === '';
        if (empty && !sp) continue;
        const text = clean ? LC.stress.readText(x, true, lg) : x;
        let indent = 0;
        if (sp) {
          const items = LC.chords.display(x, LC.chords.effective(song, vid, lid), { ...sp, st: song.st === 1, lg, shift });
          if (items.length) out.push(LC.chords.chordLine(items, empty ? 0 : Array.from(text).length));
          indent = LC.chords.chordIndent(items);
        }
        if (!empty) out.push(' '.repeat(indent) + text);
      }
      if (out.length) blocks.push((part.t.trim() ? '[' + part.t.trim() + ']\n' : '') + out.join('\n'));
    }
    return blocks.join('\n\n') + '\n';
  }

  /**
   * Jméno souboru „noční-vlak.txt“: malá písmena, mezery → pomlčky, diakritika zůstane,
   * znaky zakázané v souborových systémech pryč.
   * @param {Song} song @param {string} ext včetně tečky
   */
  function fileName(song, ext) {
    const base = songTitle(song)
      .toLocaleLowerCase('cs')
      .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, '')
      .replace(/[\s.]+/g, '-')
      .replace(/-{2,}/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80)
      .replace(/-+$/, '');
    return (base || 'bez-názvu') + ext;
  }

  /**
   * Druhý řádek lišty plného úložiště po stažení souboru, když je v úložišti jiná verze otevřené
   * písně: soubor je stav této karty, takže ho je dobré před posláním dál zkontrolovat.
   * @param {string} name jméno staženého souboru @param {'tab' | 'device' | 'merged'} where odkud je
   *   jiná verze (merged = synchronizace píseň spojila s původní písní v knihovně)
   * @param {boolean} deleted píseň tam mezitím někdo smazal (v úložišti žádná verze není)
   */
  function quotaFileNote(name, where, deleted) {
    if (where === 'merged') return 'Staženo: ' + name + '. Synchronizace mezitím spojila píseň s původní písní v knihovně. Soubor je verze z této karty, i s tím, co se zatím nepodařilo uložit.';
    const place = where === 'device' ? 'na jiném zařízení' : 'v jiné kartě';
    if (deleted) return 'Staženo: ' + name + '. Píseň byla mezitím smazána ' + place + '. Soubor je verze z této karty, i s tím, co se zatím nepodařilo uložit.';
    return 'Staženo: ' + name + '. Píseň se mezitím změnila ' + place + '. Soubor je verze z této karty, takže v něm může zůstat i to, co se tam mezitím smazalo. Než ho pošleš dál, zkontroluj ho.';
  }

  /** Adresa rýmů na rymovac.cz (UX Rýmy kap. 2). */
  const RHYME_BASE = 'https://rymovac.cz/rymy/';

  /**
   * Slovo pro rýmy (UX Rýmy kap. 2): poslední souvislá řada písmen (\p{L}\p{M}) v textu, nebo ve výběru
   * [start, end) uvnitř řádku (výběr bez slova = celý řádek); malými písmeny, diakritika zůstává. Spojovník, apostrof, interpunkce,
   * čísla a emoji slovo ukončí („černo-bílý“ → „bílý“, „nemoh'“ → „nemoh“). Bez slova null.
   * @param {string} text @param {number} [start] @param {number} [end]
   */
  function rhymeWord(text, start, end) {
    const last = (/** @type {string} */ x) => {
      // Samotné kombinující znaky (bez písmena) slovo nejsou.
      const words = (x.match(/[\p{L}\p{M}]+/gu) || []).filter((w) => /\p{L}/u.test(w));
      // NFC: text vložený s rozloženou diakritikou (NFD, např. z macOS) dá stejnou adresu jako psaný.
      return words.length ? words[words.length - 1].normalize('NFC').toLocaleLowerCase('cs') : null;
    };
    const x = String(text);
    // Výběr bez slova (mezera, interpunkce) se nebere: platí poslední slovo řádku.
    if (typeof start === 'number' && typeof end === 'number' && end > start) return last(x.slice(start, end)) || last(x);
    return last(x);
  }

  /** @param {string} word */
  function rhymeUrl(word) {
    return RHYME_BASE + encodeURIComponent(word);
  }

  /** Kolik jmen se vejde do textu hlasů, zbytek „+N“ (UX hlasování 4.2). */
  const VOTE_NAMES = 3;

  /**
   * Hlasy u srdíčka pro rozhraní (UX hlasování kap. 2, 4.2). `me` = moje iniciály (může být prázdné).
   *  - `mine`: srdíčko je můj hlas (bez iniciál je moje i srdíčko bez jména),
   *  - `others`: hlasoval i někdo jiný (s iniciálami se počítá i hlas bez jména) – jen pak je vidět text,
   *  - `names`: „ty“ první, ostatní v pořadí `hb`, hlas bez jména = „bez jména“,
   *  - `text` „3 · ty, JN, PM“ (nad 3 jména „+N“), `label` „3 hlasy: ty, JN, PM“ pro čtečku.
   * @param {{ h?: number, hb?: string[] }} o @param {string} me
   */
  function voteView(o, me) {
    const who = M.voters(o);
    const n = M.votes(o);
    const anon = !!o.h && !who.length;
    const mine = me ? who.includes(me) : anon;
    const rest = who.filter((x) => x !== me);
    const others = me ? rest.length > 0 || anon : who.length > 0;
    const names = anon ? ['bez jména'] : (mine ? ['ty'] : []).concat(rest);
    const more = names.length - VOTE_NAMES;
    const text = n + ' · ' + names.slice(0, VOTE_NAMES).join(', ') + (more > 0 ? ' +' + more : '');
    const label = count(n, ['hlas', 'hlasy', 'hlasů']) + (anon ? ' bez jména' : ': ' + names.join(', '));
    return { n, mine, others, anon, names, text, label };
  }

  const api = { rhymeWord, rhymeUrl, RHYME_BASE, vPrep, zPrep, variantOf, inN, inCombos, inParts, count, lineExtras, lines, markedLines, libraryDate, songTitle, comboName, assembled, toTxt, fileName, quotaFileNote, voteView };
  LC.text = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
