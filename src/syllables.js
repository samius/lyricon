// @ts-check
// Počet slabik řádku a dělení slov na slabiky (zadání přízvuků 2, tech. poznámka přízvuků kap. 3).
// Čistá logika bez DOM. Počet se nikdy neukládá do písně; ukládá se jen ruční oprava (krok B).
//
// Indexy jsou v kódových bodech (jako pozice akordů `k`, docs/url-format.md kap. 2a), ne v UTF-16.
//
// Čeština (`cs`, `sk`):
//  - jádro = samohláska (a e i o u y, dlouhé, ů, ě; cizí ä ö ü … podle základního písmena), sousední
//    samohlásky jsou samostatné slabiky (Ma-ri-e, rá-di-o, zo-o); „y“ po samohlásce jádro není (hey, okay);
//  - dvojhlásky ou/au/eu = jedno jádro i v cizích slovech (neu-ron, neu-trál-ní, pneu-ma-ti-ka), kromě
//    hranice předpony (na-u-ka, ne-u-mím, po-u-čit, ne-na-u-číš) a latinské koncovky -eum/-eus
//    (mu-ze-um, Or-fe-us);
//  - slabikotvorné r/l mezi souhláskami nebo na konci po souhlásce (vlk, Vl-ta-va, bra-tr), nikdy
//    na začátku slova (rty, lhát) ani hned po jiném slabikotvorném r/l;
//  - m jen v sedm/osm a jejich tvarech před souhláskou (se-dm, se-dm-náct, o-sm-de-sát);
//  - číslice → základní číslovka slovy (nejisté), zkratky verzálkami bez samohlásky → hláskování (nejisté).
// Angličtina (`en`): heuristika bez slovníku (skupiny samohlásek, tiché koncové -e, -es, -ed, výjimky).
// Jiný jazyk: skupiny samohlásek, vždy nejisté.
(function (LC) {
  'use strict';

  /** Velikost cache počtů: součet délek klíčů (znaky); po naplnění se cache vyprázdní. */
  const CACHE_CHARS = 300000;

  /** @param {string} ch */
  function baseOf(ch) {
    return ch.normalize('NFD').charAt(0).toLowerCase();
  }
  /** Malé písmeno po jednom kódovém bodu; mění-li převod délku, zůstane původní. @param {string} ch */
  function lower(ch) {
    const l = ch.toLocaleLowerCase('cs');
    return Array.from(l).length === 1 ? l : ch;
  }
  /** @param {string} ch */
  function isLetter(ch) {
    return /^\p{L}$/u.test(ch);
  }
  /** Velké písmeno (má malý tvar a je sám velký). @param {string} ch */
  function isUpper(ch) {
    return ch !== ch.toLocaleLowerCase('cs') && ch === ch.toLocaleUpperCase('cs');
  }

  const VOWEL_BASE = new Set(['a', 'e', 'i', 'o', 'u', 'y']);

  // ---------- čeština ----------

  /** Předpony, za kterými „u“ začíná novou slabiku (řetěz předpon, poslední z nich končí na a/e). */
  const PREFIX_AU_EU = /^(?:ne|nej|na|za|po|do|pro|vy|pře|při)*(?:ne|na|za)$/;
  const PREFIX_OU = /^(?:ne|nej|na|za|po|do|pro|vy|pře|při)*(?:po|do|pro)$/;
  /** Kmeny za po-/do-/pro-, kde „ou“ není dvojhláska (po-u-čit, po-u-žít, pro-u-ká-zat). Jinak pou-ze, pouť. */
  const OU_STEMS = ['uč', 'ukaz', 'ukáz', 'uprav', 'ukl', 'už', 'usm', 'uvol', 'ust'];
  /** Cizí kmeny začínající „neu“, kde „ne“ není předpona (neu-ron, neu-ró-za, neu-trál-ní, neu-tron). */
  const FOREIGN_NEU = /^neu(?:r[oó]n|r[oó]z|rolog|ralg|rochir|tr[aá]l|tron|trin)/;

  /**
   * Jádra slabik ve slově (čeština a slovenština).
   * @param {string[]} c malá písmena slova (kódové body)
   * @param {string} lg
   * @returns {[number, number][]}
   */
  function nucleiCs(c, lg) {
    const L = c.length;
    const b = c.map(baseOf);
    const word = c.join('');
    const sk = lg === 'sk';
    /** @param {number} i */
    const vowel = (i) => {
      if (i < 0 || i >= L) return false;
      if (sk && (c[i] === 'ŕ' || c[i] === 'ĺ')) return true;
      if (!VOWEL_BASE.has(b[i])) return false;
      // „y“ po samohlásce jádro není (hey, okay, boy).
      if (c[i] === 'y' && i > 0 && VOWEL_BASE.has(b[i - 1]) && c[i - 1] !== 'y') return false;
      return true;
    };
    /** @param {number} i */
    const cons = (i) => i >= 0 && i < L && isLetter(c[i]) && !vowel(i);
    /** @type {[number, number][]} */
    const nuc = [];
    const endsAt = (/** @type {number} */ i) => nuc.length > 0 && nuc[nuc.length - 1][1] === i;
    const mAt = /^sedm/.test(word) ? 3 : /^osm/.test(word) ? 2 : -1;
    let i = 0;
    while (i < L) {
      if (vowel(i)) {
        if (c[i + 1] === 'u' && (c[i] === 'o' || c[i] === 'a' || c[i] === 'e') && !splitDiphthong(c, i, word)) {
          nuc.push([i, i + 2]);
          i += 2;
          continue;
        }
        if (sk && c[i] === 'i' && (c[i + 1] === 'a' || c[i + 1] === 'e' || c[i + 1] === 'u')) {
          nuc.push([i, i + 2]);
          i += 2;
          continue;
        }
        nuc.push([i, i + 1]);
        i++;
        continue;
      }
      const liquid = c[i] === 'r' || c[i] === 'l';
      if (liquid && i > 0 && cons(i - 1) && !endsAt(i) && (i + 1 >= L || !isLetter(c[i + 1]) || cons(i + 1))) {
        nuc.push([i, i + 1]);
      } else if (i === mAt && c[i] === 'm' && !endsAt(i) && !vowel(i + 1)) {
        nuc.push([i, i + 1]);
      }
      i++;
    }
    return nuc;
  }

  /**
   * Je „au“/„eu“/„ou“ na pozici i hranice předpony nebo koncovka -eum/-eus (dvě slabiky)?
   * @param {string[]} c @param {number} i @param {string} word
   */
  function splitDiphthong(c, i, word) {
    // Řetěz předpon je krátký; delší začátek slova předponou není (a test zůstane lineární).
    const head = i < 12 ? c.slice(0, i + 1).join('') : '';
    // -eum/-eus na konci víceslabičného slova (mu-ze-um, Or-fe-us; jednoslabičné Zeus ne).
    if (c[i] === 'e' && (c[i + 2] === 'm' || c[i + 2] === 's') && i + 3 === c.length && c.slice(0, i).some((x) => VOWEL_BASE.has(baseOf(x)))) return true;
    if (i >= 1 && FOREIGN_NEU.test(c.slice(i - 1, i + 11).join(''))) return false;
    if (!head) return false;
    if (c[i] === 'o') {
      if (!PREFIX_OU.test(head)) return false;
      const rest = word.slice(head.length);
      return OU_STEMS.some((s) => rest.startsWith(s));
    }
    return PREFIX_AU_EU.test(head);
  }

  // ---------- angličtina ----------

  /** Častá slova, kde heuristika chybuje (počet slabik). */
  const EN_EXCEPTIONS = new Map(
    Object.entries({
      every: 2, everything: 3, everyone: 3, everybody: 4, everywhere: 3, business: 2, area: 3, idea: 3, ideas: 3,
      fire: 1, fires: 1, tired: 1, desire: 2, people: 2, video: 3, radio: 3, poem: 2, poet: 2, quiet: 2, science: 2,
      being: 2, create: 2, created: 3, really: 2, cruel: 2, fuel: 2, violin: 3, react: 2, theatre: 3, theater: 3,
      different: 3, family: 3, interest: 3, evening: 2, chocolate: 3, camera: 3, several: 3, average: 3, general: 3,
      natural: 3, favorite: 3, comfortable: 3, vegetable: 4, wednesday: 2, february: 4, maybe: 2, someone: 2,
      somewhere: 2, sometimes: 2, something: 2, anyone: 3, whatever: 3, forever: 3, however: 3, recipe: 3, cafe: 2,
      coyote: 3, naive: 2, rhythm: 2, chaos: 2, queue: 1, eye: 1, eyes: 1, bye: 1, goodbye: 2, dye: 1, lie: 1,
      lies: 1, die: 1, dies: 1, tie: 1, ties: 1, pie: 1, cried: 1, tried: 1, died: 1, lied: 1, fried: 1, dried: 1,
      cities: 2, ladies: 2, stories: 2, diet: 2, client: 2, lion: 2, lions: 2, million: 2, union: 2,
      onion: 2, opinion: 3, region: 2, ruin: 2, ruined: 2, liar: 2, prior: 2, poetry: 3, genuine: 3,
      orange: 2, sure: 1, whose: 1, lose: 1, move: 1, prove: 1, more: 1, before: 2, yeah: 1, oh: 1,
      hello: 2, heaven: 2, baby: 2, lady: 2, only: 2, very: 2, story: 2, alive: 2, above: 2, alone: 2,
      awake: 2, became: 2, become: 2, believe: 2, beside: 2, inside: 2, outside: 2, sunrise: 2, tonight: 2,
      tomorrow: 3, together: 3, mind: 1, world: 1, our: 1, hour: 1, hours: 1, flower: 2, flowers: 2, power: 2,
      tower: 2, shower: 2, lower: 2, higher: 2, fireworks: 2, wanna: 2, gonna: 2, gotta: 2,
    }),
  );

  /**
   * Jádra (skupiny samohlásek) anglického slova.
   * @param {string[]} c malá písmena (apostrofy už vynechané)
   * @returns {[number, number][]}
   */
  function nucleiEn(c) {
    const L = c.length;
    const v = c.map((ch, i) => {
      const bch = baseOf(ch);
      if (!VOWEL_BASE.has(bch)) return false;
      // y na začátku slova před samohláskou je souhláska (you, yes).
      if (bch === 'y' && i === 0 && L > 1 && VOWEL_BASE.has(baseOf(c[1]))) return false;
      return true;
    });
    // u po q je souhláska (queen, quiet); y mezi samohláskami taky (player, loyal).
    for (let i = 1; i < L; i++) if (c[i] === 'u' && c[i - 1] === 'q') v[i] = false;
    for (let i = 1; i < L - 1; i++) if (c[i] === 'y' && v[i - 1] && v[i + 1]) v[i] = false;
    /** @type {[number, number][]} */
    let g = [];
    for (let i = 0; i < L; i++) {
      if (!v[i]) continue;
      let j = i;
      while (j + 1 < L && v[j + 1]) j++;
      g.push([i, j + 1]);
      i = j;
    }
    // ia, io, iu = dvě slabiky (ra-di-o, li-on), kromě -tion, -sion, -cial, -gion, -xious.
    /** @type {[number, number][]} */
    const split = [];
    for (const [s, e] of g) {
      let from = s;
      for (let k = s; k < e - 1; k++) {
        if (c[k] === 'i' && 'aou'.includes(c[k + 1]) && !(k > 0 && 'tscgx'.includes(c[k - 1]))) {
          split.push([from, k + 1]);
          from = k + 1;
        }
      }
      split.push([from, e]);
    }
    g = split;
    const word = c.join('');
    const consAt = (/** @type {number} */ i) => i >= 0 && i < L && /\p{L}/u.test(c[i]) && !v[i];
    const lone = (/** @type {[number, number]} */ x, /** @type {number} */ at) => x[0] === at && x[1] === at + 1;
    // -ing po samohlásce: i je vlastní slabika (go-ing, see-ing).
    if (/ing$/.test(word) && L >= 4 && v[L - 4]) {
      const k = g.findIndex(([s, e]) => s < L - 3 && e > L - 3);
      if (k >= 0) g.splice(k, 1, [g[k][0], L - 3], [L - 3, g[k][1]]);
    }
    if (g.length > 1) {
      const last = g[g.length - 1];
      if (word.endsWith('e') && lone(last, L - 1) && !(L >= 3 && c[L - 2] === 'l' && consAt(L - 3))) {
        // tiché koncové e (fire, love), ne -le po souhlásce (ta-ble)
        g.pop();
      } else if (/es$/.test(word) && lone(last, L - 2) && !/(?:[szxcg]|ch|sh)es$/.test(word) && !(L >= 4 && c[L - 3] === 'l' && consAt(L - 4))) {
        g.pop(); // loves, makes (ne boxes, places, tables)
      } else if (/ed$/.test(word) && lone(last, L - 2) && !/[td]ed$/.test(word)) {
        g.pop(); // loved (ne wanted)
      }
    }
    // some- ve složeninách (someday, somehow)
    if (/^some[^aeiouy]/.test(word)) {
      const k = g.findIndex((x) => lone(x, 3));
      if (k > 0) g.splice(k, 1);
    }
    // tiché e před příponou (lovely, hopeful, movement, homeless)
    if (g.length > 1) {
      const m = word.match(/e(ly|ful|fully|less|lessly|ment|ments|ness)$/);
      if (m) {
        const at = L - m[0].length;
        const k = g.findIndex((x) => lone(x, at));
        if (k > 0 && consAt(at - 1)) g.splice(k, 1);
      }
    }
    return g;
  }

  // ---------- obecně ----------

  /**
   * Jádra slabik slova. Slovo se bere po kódových bodech; nepísmena (apostrof) jádro nejsou.
   * @param {string} word libovolná velikost písmen
   * @param {string} [lg]
   * @returns {{ nuc: [number, number][], n: number }} `n` = počet slabik (u anglických výjimek se může lišit od nuc.length)
   */
  function nuclei(word, lg = 'cs') {
    const c = Array.from(String(word).normalize('NFC')).map(lower);
    if (lg === 'cs' || lg === 'sk') {
      const nuc = nucleiCs(c, lg);
      return { nuc, n: nuc.length };
    }
    if (lg === 'en') {
      // Apostrofy pryč (don't, I'm), indexy zpět na původní pozice.
      const keep = [];
      for (let i = 0; i < c.length; i++) if (isLetter(c[i])) keep.push(i);
      const letters = keep.map((i) => c[i]);
      const nuc = nucleiEn(letters).map(([s, e]) => /** @type {[number, number]} */ ([keep[s], keep[e - 1] + 1]));
      const ex = EN_EXCEPTIONS.get(letters.join(''));
      const n = ex !== undefined ? ex : letters.length ? Math.max(1, nuc.length) : 0;
      return { nuc, n };
    }
    /** @type {[number, number][]} */
    const nuc = [];
    for (let i = 0; i < c.length; i++) {
      if (!VOWEL_BASE.has(baseOf(c[i]))) continue;
      let j = i;
      while (j + 1 < c.length && VOWEL_BASE.has(baseOf(c[j + 1]))) j++;
      nuc.push([i, j + 1]);
      i = j;
    }
    return { nuc, n: c.some(isLetter) ? Math.max(1, nuc.length) : 0 };
  }

  /**
   * Slabiky slova: úseky [from, to) pokrývající celé slovo (souhlásky mezi jádry patří k další
   * slabice, PRA|ha, ja|bl|ko, se|stra) a jádro [n0, n1). Slovo bez jádra nemá žádnou slabiku.
   * @param {string} word
   * @param {string} [lg]
   * @returns {{ from: number, to: number, n0: number, n1: number }[]}
   */
  function spans(word, lg = 'cs') {
    const len = Array.from(String(word).normalize('NFC')).length;
    const { nuc } = nuclei(word, lg);
    return nuc.map(([n0, n1], k) => ({ from: k === 0 ? 0 : nuc[k - 1][1], to: k === nuc.length - 1 ? len : n1, n0, n1 }));
  }

  // ---------- číslovky a zkratky ----------

  const CS_ONES = ['nula', 'jedna', 'dva', 'tři', 'čtyři', 'pět', 'šest', 'sedm', 'osm', 'devět', 'deset', 'jedenáct', 'dvanáct', 'třináct', 'čtrnáct', 'patnáct', 'šestnáct', 'sedmnáct', 'osmnáct', 'devatenáct'];
  const CS_TENS = ['', '', 'dvacet', 'třicet', 'čtyřicet', 'padesát', 'šedesát', 'sedmdesát', 'osmdesát', 'devadesát'];
  const CS_HUNDREDS = ['', 'sto', 'dvě stě', 'tři sta', 'čtyři sta', 'pět set', 'šest set', 'sedm set', 'osm set', 'devět set'];
  const CS_THOUSANDS = ['', 'tisíc', 'dva tisíce', 'tři tisíce', 'čtyři tisíce', 'pět tisíc', 'šest tisíc', 'sedm tisíc', 'osm tisíc', 'devět tisíc'];
  const EN_ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  const EN_TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

  /**
   * Základní číslovka slovy (0–9999), jinak null.
   * @param {number} n @param {string} [lg]
   * @returns {string | null}
   */
  function numberWords(n, lg = 'cs') {
    if (!Number.isInteger(n) || n < 0 || n > 9999) return null;
    const en = lg === 'en';
    const ones = en ? EN_ONES : CS_ONES;
    const tens = en ? EN_TENS : CS_TENS;
    if (n < 20) return ones[n];
    const out = [];
    const th = Math.floor(n / 1000);
    const hu = Math.floor((n % 1000) / 100);
    const rest = n % 100;
    if (th) out.push(en ? ones[th] + ' thousand' : CS_THOUSANDS[th]);
    if (hu) out.push(en ? ones[hu] + ' hundred' : CS_HUNDREDS[hu]);
    if (rest) {
      if (rest < 20) out.push(ones[rest]);
      else out.push(tens[Math.floor(rest / 10)] + (rest % 10 ? ' ' + ones[rest % 10] : ''));
    }
    return out.join(' ');
  }

  /**
   * Slabiky hláskovaného písmene (česká jména písmen: bé, ef, iks; Y yp-si-lon). W ve zkratkách se
   * čte „vé“ (WC = vé-cé), ne „dvojité vé“.
   * @param {string} ch @param {string} lg
   */
  function spelled(ch, lg) {
    const b = baseOf(ch);
    if (lg === 'en') return b === 'w' ? 3 : 1;
    if (b === 'y') return 3;
    return 1;
  }

  /**
   * Je slovo zkratka k hláskování (mimo hvězdičky)? 2–3 písmena, všechna velká, bez samohlásky;
   * trojice se slabikotvorným r/l uprostřed (VLK, KRK) je slovo.
   * @param {string[]} ch
   */
  function isAbbr(ch) {
    if (ch.length < 2 || ch.length > 3 || !ch.every((x) => isLetter(x) && isUpper(x))) return false;
    if (ch.some((x) => VOWEL_BASE.has(baseOf(x)))) return false;
    if (ch.length === 3 && /[rlŕĺ]/.test(lower(ch[1]))) return false;
    return true;
  }

  // ---------- počet slabik řádku ----------

  /** @type {Map<string, Count>} */
  const cache = new Map();
  let cacheChars = 0;

  /**
   * @typedef {{ text: string, n: number, how: 'word' | 'number' | 'abbr' | 'guess', sure: boolean }} WordCount
   * @typedef {{ n: number, sure: boolean, words: WordCount[] }} Count
   */

  /**
   * Počet slabik textu řádku. Interpunkce, mezery, emoji a značky se nepočítají.
   * `sure: false` = obsahuje číslici, zkratku nebo slovo, kde si heuristika není jistá (UI ukáže „~“).
   * Výsledek je z cache a sdílený: neměnit.
   * @param {string} x text varianty
   * @param {{ lg?: string, st?: boolean }} [opts] `st` = píseň v režimu důrazných slabik (text se čte přes LC.stress.parse)
   * @returns {Count}
   */
  function count(x, opts = {}) {
    const lg = opts.lg || 'cs';
    const st = !!opts.st;
    const key = lg + '\u0001' + (st ? 1 : 0) + '\u0001' + x;
    const hit = cache.get(key);
    if (hit) return hit;
    const res = compute(String(x), lg, st);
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

  /** @param {string} x @param {string} lg @param {boolean} st @returns {Count} */
  function compute(x, lg, st) {
    /** @type {string} */
    let plain;
    /** @type {boolean[] | null} */
    let lit = null;
    if (st) {
      const p = LC.stress.parse(x, true);
      plain = p.plain;
      lit = p.lit;
    } else {
      plain = x.normalize('NFC');
    }
    const cps = Array.from(plain);
    /** @type {WordCount[]} */
    const words = [];
    const known = lg === 'cs' || lg === 'sk' || lg === 'en';
    const re = /[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*['’]?|\p{Nd}+/gu;
    // Indexy kódových bodů pro shodu (re dává UTF-16).
    const cpIndex = new Map();
    {
      let u = 0;
      cps.forEach((ch, i) => {
        cpIndex.set(u, i);
        u += ch.length;
      });
      cpIndex.set(u, cps.length);
    }
    let m;
    while ((m = re.exec(plain))) {
      const from = cpIndex.get(m.index);
      const tokenCps = Array.from(m[0]);
      // Hranice doslovného úseku *…* dělí slovo.
      /** @type {{ ch: string[], literal: boolean }[]} */
      const parts = [];
      tokenCps.forEach((ch, k) => {
        const l = !!(lit && lit[from + k]);
        const last = parts[parts.length - 1];
        if (last && last.literal === l) last.ch.push(ch);
        else parts.push({ ch: [ch], literal: l });
      });
      for (const part of parts) words.push(countWord(part.ch, part.literal, lg, known));
    }
    let n = 0;
    let sure = true;
    for (const w of words) {
      n += w.n;
      if (!w.sure) sure = false;
    }
    return { n, sure, words };
  }

  /**
   * @param {string[]} ch @param {boolean} literal @param {string} lg @param {boolean} known
   * @returns {WordCount}
   */
  function countWord(ch, literal, lg, known) {
    const text = ch.join('');
    if (/^\p{Nd}+$/u.test(text)) {
      const num = Number(text);
      const words = numberWords(num, lg === 'en' ? 'en' : 'cs');
      const nlg = lg === 'en' ? 'en' : 'cs';
      let n = 0;
      if (words !== null) {
        for (const w of words.split(' ')) n += nuclei(w, nlg).n;
      } else {
        for (const d of ch) n += Number(/** @type {string} */ (numberWords(Number(d), nlg)).split(' ').reduce((a, w) => a + nuclei(w, nlg).n, 0));
      }
      return { text, n, how: 'number', sure: false };
    }
    const letters = ch.filter(isLetter);
    const allUpper = letters.length > 0 && letters.every(isUpper);
    // Samotná souhláska, která není neslabičná předložka (v, s, z, k), se čte jako písmeno („a + b“).
    if (lg !== 'en' && known && ch.length === 1 && letters.length === 1 && !VOWEL_BASE.has(baseOf(ch[0])) && !/^[vszk]$/.test(lower(ch[0]))) {
      return { text, n: spelled(ch[0], lg), how: 'abbr', sure: false };
    }
    if ((literal && allUpper && letters.length <= 3) || (!literal && isAbbr(ch))) {
      return { text, n: letters.reduce((a, l) => a + spelled(l, lg), 0), how: 'abbr', sure: false };
    }
    const { n } = nuclei(text, known ? lg : 'xx');
    if (literal && allUpper) return { text, n, how: 'abbr', sure: false };
    if (!known) return { text, n, how: 'guess', sure: false };
    // Slovo bez jádra o víc písmenech (hm, pst) – citoslovce, počet nejistý. Jednopísmenné (v, s, k) = 0 jistě.
    return { text, n, how: 'word', sure: !(n === 0 && letters.length > 1) };
  }

  function clearCache() {
    cache.clear();
    cacheChars = 0;
  }

  /** Velikost cache (počet záznamů, součet délek klíčů) pro testy. */
  const cacheStats = () => ({ size: cache.size, chars: cacheChars });

  const api = { nuclei, spans, count, numberWords, isUpper, lower, clearCache, cacheStats, CACHE_CHARS };
  LC.syllables = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
