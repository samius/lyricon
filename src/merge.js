// @ts-check
// Sloučení vráceného odkazu do mé verze písně (UX sloučení kap. 4). Čistá logika bez DOM.
//
//  plan(mine, theirs)  → co z příchozí písně v mé chybí (položky s checkboxem) a spory (volba,
//                         výchozí Moje). Nic nemění.
//  apply(mine, theirs, { items, take }) → nová píseň: moje + vybrané položky + spory přepnuté na
//                         Z odkazu. Jen přidává: nic z mé písně nezmizí, nic se tiše nepřepíše.
//
// Párování entit (ID řádků/variant jsou z čítače `nx` písně, takže obě strany po rozdělení dávají
// stejná ID různým věcem):
//  - část: stejné id; jinak část se stejným názvem a aspoň jedním společným (neprázdným) zněním,
//    kterou nespárovalo id (tak se po sloučení s novými ID pozná znovu – sloučit dvakrát = jednou);
//  - řádek: stejné id a (společné znění nebo stejná část podle id); jinak nespárovaný řádek cílové
//    části se společným zněním (opět kvůli opakovanému sloučení);
//  - varianta: ve spárovaném řádku stejný text (`x`); stejné id s jiným textem = nové znění;
//  - kombinace: stejné mapování řádek → varianta po spárování.
// Všechno nové dostane nová ID z mého `nx`, reference se přeloží.
(function (LC) {
  'use strict';
  const U = LC.util;
  const G = LC.tags;
  const M = LC.model;

  /** Delší text v položce se zkrátí na tolik znaků (UX 3.2). */
  const SHORT = 80;

  /**
   * @typedef {{ id: string, kind: string, group: string, groupTitle: string, order: number,
   *   label: string, full: string, text?: string, meta: string[], needs: string[], disabled?: string,
   *   lines: string[] }} MergeItem
   *   `needs`: položky, bez kterých tahle nejde (kombinace bez potřebného znění), `lines`: řádky mé
   *   písně, kterých se týká (pro záblesk po sloučení; nové řádky dostanou ID až při apply).
   * @typedef {{ id: string, kind: 'main' | 'title' | 'stress' | 'lang' | 'syllables' | 'chords' | 'chords-hidden', legend: string, mine: string, theirs: string,
   *   theirsNew: boolean, needs?: string, theirsDecided?: boolean }} MergeConflict
   *   `theirsDecided`: u spoluautora je řádek rozhodnutý (volba Z odkazu převezme i Rozhodnuto).
   * @typedef {{ items: MergeItem[], conflicts: MergeConflict[], lineConflicts: number, empty: boolean }} MergePlan
   */

  /** Text na jeden řádek, nejvýš SHORT znaků s „…“. @param {string} s */
  function short(s) {
    const one = String(s).replace(/\s+/g, ' ').trim();
    const chars = Array.from(one);
    return chars.length > SHORT ? chars.slice(0, SHORT - 1).join('') + '…' : one;
  }

  /** „text“ (zkrácený / celý). @param {string} s @param {boolean} [full] */
  function q(s, full) {
    return '„' + (full ? String(s).replace(/\s+/g, ' ').trim() : short(s)) + '“';
  }

  /** @param {number} n @param {[string, string, string]} forms */
  function count(n, forms) {
    return n + ' ' + (n === 1 ? forms[0] : n >= 2 && n <= 4 ? forms[1] : forms[2]);
  }

  /** Iniciály „od TK“ / „od TK, JN“ / ''. @param {string[] | string | undefined} who */
  function from(who) {
    const list = Array.isArray(who) ? who : who ? [who] : [];
    return list.length ? ' od ' + list.join(', ') : '';
  }

  /** @param {Combo} c */
  function comboName(c) {
    return c.t.trim() || 'Bez názvu';
  }

  /** @template T @param {T} v @returns {T} */
  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }

  /** Odstavce poznámky (oddělené prázdným řádkem). @param {string} s */
  function paragraphs(s) {
    return s.split(/\n[^\S\n]*\n/).map((p) => p.trim()).filter(Boolean);
  }

  /** Text s jednou mezerou místo bílých znaků (pro porovnání). @param {string} s */
  function norm(s) {
    return s.replace(/\s+/g, ' ').trim();
  }

  /** Odstavec bez úvodních iniciál „TK: “ → { by, raw }. @param {string} p */
  function splitSign(p) {
    const m = /^([^\s:]{1,24}): /u.exec(p);
    return m && U.isSign(m[1]) ? { by: m[1], raw: p.slice(m[0].length).trim() } : { by: undefined, raw: p };
  }

  /**
   * Poznámka rozdělená podle autorů pro zobrazení: odstavec „TK: …“ začíná komentář od TK, odstavec bez
   * iniciál patří k předchozímu komentáři. První komentář bez iniciál je od autora poznámky (`nb`).
   * Poznámka bez podepsaných odstavců = jeden komentář s nezměněným textem.
   * @param {string} n @param {string | undefined} nb @returns {{ by: string | undefined, text: string }[]}
   */
  function noteParts(n, nb) {
    const ps = paragraphs(n).map(splitSign);
    if (!ps.some((p) => p.by && p.raw)) return [{ by: nb, text: n }];
    /** @type {{ by: string | undefined, text: string }[]} */
    const out = [];
    for (const { by, raw } of ps) {
      const last = out[out.length - 1];
      if (last && (!by || by === last.by)) last.text += '\n\n' + raw;
      else out.push({ by: by || nb, text: raw });
    }
    return out;
  }

  /**
   * Výsledek sloučení dvou poznámek (UX 4.8), nebo null, když není co přidat.
   * Moje prázdná → jejich i s iniciálami. Jinak se po odstavcích připojí jen to, co u mě ještě není
   * (porovnává se text bez úvodních iniciál, takže poznámky poslané tam a zpět se nezdvojují):
   * odstavec s iniciálami zůstane, jak je, odstavec bez nich dostane iniciály jejich poznámky
   * („TK: “, ne u mých vlastních). Když jen doplnili můj odstavec, připojí se jen doplněná část.
   * Moje iniciály zůstávají (i prázdné). `add` = připojovaný text bez iniciál (pro náhled).
   * @param {string | undefined} mine @param {string | undefined} mineBy
   * @param {string | undefined} theirs @param {string | undefined} theirsBy
   * @returns {{ n: string, nb?: string, append: boolean, add: string } | null}
   */
  function mergeNote(mine, mineBy, theirs, theirsBy) {
    if (!theirs) return null;
    if (!mine) return { n: theirs, nb: theirsBy, append: false, add: theirs };
    const mineRaw = paragraphs(mine).map((p) => splitSign(p).raw);
    const mineNorm = mineRaw.map(norm);
    let have = mineNorm.join(' ');
    /** @type {string[]} */
    const out = [];
    /** @type {string[]} */
    const added = [];
    for (const p of paragraphs(theirs)) {
      const { by, raw } = splitSign(p);
      const body = norm(raw);
      if (!body || have.includes(body)) continue;
      // Jen doplnili můj odstavec → připojit doplněnou část (za nejdelším mým odstavcem, kterým začíná).
      let rest = raw;
      let best = 0;
      mineNorm.forEach((q, k) => {
        if (!q || q.length <= best || !body.startsWith(q)) return;
        best = q.length;
        rest = raw.startsWith(mineRaw[k]) ? raw.slice(mineRaw[k].length).trim() : body.slice(q.length).trim();
      });
      if (!rest || have.includes(norm(rest))) continue;
      const who = by || theirsBy;
      out.push((who && who !== mineBy ? who + ': ' : '') + rest);
      added.push(rest);
      have += ' ' + norm(rest);
    }
    if (!out.length) return null;
    return { n: mine + '\n\n' + out.join('\n\n'), nb: mineBy, append: true, add: added.join(' ') };
  }

  /** Názvy častých jazyků písně (lg, docs/url-format.md kap. 2b); jiné kódy se ukážou jako kód. */
  const LANGS = { cs: 'čeština', sk: 'slovenština', en: 'angličtina', de: 'němčina', pl: 'polština', fr: 'francouzština', es: 'španělština', it: 'italština' };

  /** Jazyk písně (výchozí cs). @param {Song} s */
  function langOf(s) {
    return typeof s.lg === 'string' && s.lg ? s.lg : 'cs';
  }

  /** @param {string} lg */
  function langName(lg) {
    return U.has(LANGS, lg) ? LANGS[/** @type {keyof typeof LANGS} */ (lg)] : lg;
  }

  /** @param {Song} s */
  function stressName(s) {
    return s.st ? 'zapnuté' : 'vypnuté';
  }

  /** Počet slabik u řádků (sy písně). @param {Song} s */
  function sylModeName(s) {
    return s.sy ? 'zapnutý' : 'vypnutý';
  }

  /** Akordy v této písni (kh písně). @param {Song} s */
  function hiddenName(s) {
    return s.kh ? 'schované' : 'zobrazené';
  }

  /** „7 slabik“. @param {number} n */
  function syllablesName(n) {
    return count(n, ['slabika', 'slabiky', 'slabik']);
  }

  /** Platná ruční oprava počtu slabik varianty (otisk sedí s textem), jinak null. @param {Song} s @param {Variant} v */
  function manualSy(s, v) {
    return LC.stress.manualCount(v, s.st === 1);
  }

  /** Akordy platné pro variantu (vlastní `k`, jinak `k` řádku). @param {Song} s @param {string} lid @param {string} vid */
  function chordsAt(s, lid, vid) {
    const v = s.a[vid];
    if (v.k && v.k.length) return v.k;
    const line = s.r[lid];
    return line.k && line.k.length ? line.k : undefined;
  }

  /** Náhled akordů „Am · G · C“ (UX akordů kap. 7). @param {Chords} k */
  function chordNames(k) {
    return k.map((c) => c[1]).join(' · ');
  }

  /**
   * Nové hlasy u srdíčka (UX 4.7): iniciály z `theirs`, které `mine` nemá. Moje prosté srdíčko
   * (bez jmen) a jejich se jmény → jejich jména jsou nová.
   * @param {string[] | undefined} mine @param {string[] | undefined} theirs
   */
  function newVoters(mine, theirs) {
    const have = new Set(mine || []);
    return (theirs || []).filter((x) => !have.has(x));
  }

  /**
   * Spárování obou písní (kap. 4.1–4.4).
   * @param {Song} mine @param {Song} theirs
   */
  function pair(mine, theirs) {
    const myPartOf = M.partOfLine(mine);
    const myParts = new Map(mine.p.map((p) => [p.i, p]));
    /** @type {Map<string, string>} jejich část → moje */
    const partMap = new Map();

    /** Texty variant řádku. @param {Song} s @param {string} lid */
    const texts = (s, lid) => new Set(s.r[lid].v.map((v) => s.a[v].x));
    const shares = (/** @type {Set<string>} */ a, /** @type {Set<string>} */ b) => {
      for (const x of a) if (b.has(x)) return true;
      return false;
    };

    /** Neprázdné texty variant řádků části. @param {Song} s @param {Part} part */
    const lineTexts = (s, part) => part.r.map((l) => new Set([...texts(s, l)].filter((x) => x.trim())));
    // Části (kap. 4.3): přednost má shoda obsahu – dvojice se stejným id nebo stejným názvem, kde
    // nejvíc jejich řádků sdílí znění (a hlavní znění) s mou částí. Pak zbylé části se stejným id. ID částí jsou
    // z čítače písně, takže stejné id může na obou stranách patřit jiné části (a přidaná část dostane
    // při sloučení nové id); shoda obsahu je spolehlivější.
    /** @type {[number, boolean, boolean, Part, Part][]} skóre, stejný název, stejné id, jejich, moje */
    const cands = [];
    for (const p of theirs.p) {
      const tl = lineTexts(theirs, p);
      const tm = p.r.map((l) => theirs.a[theirs.r[l].m].x);
      for (const mp of mine.p) {
        if (p.i !== mp.i && p.t !== mp.t) continue;
        const ml = lineTexts(mine, mp);
        const mm = mp.r.map((l) => mine.a[mine.r[l].m].x);
        // Skóre: 2 za každý jejich řádek se společným zněním s dosud nezapočteným mým řádkem, +1 když je
        // jeho hlavní znění u toho řádku hlavní. Každý můj řádek se počítá jednou (dva jejich stejné
        // řádky proti jednomu mému nejsou silnější shoda než dva různé).
        const used = new Set();
        let score = 0;
        tl.forEach((set, k) => {
          let j = mm.findIndex((x, i) => !used.has(i) && x === tm[k] && shares(set, ml[i]));
          const main = j >= 0;
          if (!main) j = ml.findIndex((x, i) => !used.has(i) && shares(set, x));
          if (j < 0) return;
          used.add(j);
          score += 2 + (main ? 1 : 0);
        });
        if (score) cands.push([score, p.t === mp.t, p.i === mp.i, p, mp]);
      }
    }
    // Při shodném skóre má přednost stejný název před stejným id: nová id z mého `nx` se mohou krýt
    // s id jiných částí spoluautora a druhé sloučení téhož odkazu by pak část nabídlo znovu.
    cands.sort((x, y) => y[0] - x[0] || Number(y[1]) - Number(x[1]) || Number(y[2]) - Number(x[2]));
    const takenParts = new Set();
    for (const [, , , p, mp] of cands) {
      if (partMap.has(p.i) || takenParts.has(mp.i)) continue;
      partMap.set(p.i, mp.i);
      takenParts.add(mp.i);
    }
    for (const p of theirs.p) {
      if (partMap.has(p.i) || !myParts.has(p.i) || takenParts.has(p.i)) continue;
      partMap.set(p.i, p.i);
      takenParts.add(p.i);
    }

    // Řádky (kap. 4.2). Pořadí podle síly shody:
    //  1. ve spárované části zarovnání podle pořadí (vážená nejdelší společná posloupnost řádků se
    //     společným zněním) – po sloučení mají přidané řádky nová ID a
    //     stejné texty (opakovaný verš) se tak párují ve správném pořadí;
    //  2. stejné id se společným zněním kdekoli (řádek přesunutý do jiné části);
    //  3. nespárovaný řádek cílové části (nebo části, kam vedou její řádky) se společným zněním;
    //  4. stejné id ve stejné části bez společného znění (oprava překlepu = nové znění téhož řádku).
    /** @type {Map<string, string>} jejich řádek → můj */
    const lineMap = new Map();
    const takenLines = new Set();
    const link = (/** @type {string} */ tl, /** @type {string} */ ml) => {
      lineMap.set(tl, ml);
      takenLines.add(ml);
    };
    for (const p of theirs.p) {
      const target = partMap.get(p.i);
      if (!target) continue;
      const a = p.r;
      const b = /** @type {Part} */ (myParts.get(target)).r;
      const ta = a.map((l) => texts(theirs, l));
      const tb = b.map((l) => texts(mine, l));
      // Vážená LCS: společné znění 1000, navíc 600 za stejné hlavní znění a 600 za stejné id (silnější
      // shoda má přednost před víc slabými, které by se křížily).
      const ma = a.map((l) => theirs.a[theirs.r[l].m].x);
      const mb = b.map((l) => mine.a[mine.r[l].m].x);
      const W = (/** @type {number} */ i, /** @type {number} */ j) => (shares(ta[i], tb[j])
        ? 1000 + (ma[i] === mb[j] ? 600 : 0) + (a[i] === b[j] ? 600 : 0) : 0);
      const n = a.length;
      const m = b.length;
      const dp = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
      for (let i = n - 1; i >= 0; i--) {
        for (let j = m - 1; j >= 0; j--) {
          const w = W(i, j);
          dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1], w ? w + dp[i + 1][j + 1] : 0);
        }
      }
      for (let i = 0, j = 0; i < n && j < m;) {
        const w = W(i, j);
        if (w && dp[i][j] === w + dp[i + 1][j + 1]) {
          link(a[i], b[j]);
          i++;
          j++;
        } else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
        else j++;
      }
    }
    for (const p of theirs.p) {
      for (const lid of p.r) {
        if (lineMap.has(lid) || takenLines.has(lid) || !U.has(mine.r, lid)) continue;
        if (shares(texts(theirs, lid), texts(mine, lid))) link(lid, lid);
      }
    }
    for (const p of theirs.p) {
      const target = partMap.get(p.i);
      if (!target) continue;
      // Cílová část, pak části, kam vedou jiné spárované řádky této části (nový řádek se při sloučení
      // vloží za předchozí řádek z odkazu, i když ten je u mě v jiné části).
      const where = [target];
      for (const l of p.r) {
        const ml = lineMap.get(l);
        const mp = ml === undefined ? undefined : myPartOf.get(ml);
        if (mp !== undefined && !where.includes(mp)) where.push(mp);
      }
      const free = where.flatMap((pid) => /** @type {Part} */ (myParts.get(pid)).r);
      for (const lid of p.r) {
        if (lineMap.has(lid)) continue;
        const tt = texts(theirs, lid);
        const main = theirs.a[theirs.r[lid].m].x;
        const pick = free.find((l) => !takenLines.has(l) && mine.a[mine.r[l].m].x === main) ||
          free.find((l) => !takenLines.has(l) && shares(texts(mine, l), tt));
        if (pick) link(lid, pick);
      }
    }

    // Zbylé řádky se stejným id ve stejné části (oprava překlepu = nové znění téhož řádku).
    for (const p of theirs.p) {
      for (const lid of p.r) {
        if (lineMap.has(lid) || takenLines.has(lid) || !U.has(mine.r, lid) || myPartOf.get(lid) !== partMap.get(p.i)) continue;
        link(lid, lid);
      }
    }

    // Varianty ve spárovaných řádcích podle textu. Stejný text víckrát v řádku: jejich hlavní ke
    // mé hlavní, ostatní po pořadí (k-tá s k-tou, nová znění se přidávají na konec ve stejném pořadí).
    /** @type {Map<string, string>} jejich varianta → moje */
    const varMap = new Map();
    for (const [tl, ml] of lineMap) {
      const used = new Set();
      const tline = theirs.r[tl];
      const myMain = mine.r[ml].m;
      if (theirs.a[tline.m].x === mine.a[myMain].x) {
        varMap.set(tline.m, myMain);
        used.add(myMain);
      }
      for (const tv of tline.v) {
        if (varMap.has(tv)) continue;
        const x = theirs.a[tv].x;
        const same = mine.r[ml].v.filter((v) => mine.a[v].x === x);
        if (!same.length) continue;
        const mv = same.find((v) => !used.has(v)) || same[0];
        used.add(mv);
        varMap.set(tv, mv);
      }
    }
    return { partMap, lineMap, varMap };
  }

  /**
   * Úplný rozbor: spárování, položky, spory a údaje pro apply.
   * @param {Song} mine @param {Song} theirs
   */
  function analyze(mine, theirs) {
    const { partMap, lineMap, varMap } = pair(mine, theirs);
    const myOrder = M.lineOrder(mine);
    const myIndex = new Map(myOrder.map((l, i) => [l, i]));
    const myPartOf = M.partOfLine(mine);
    const myParts = new Map(mine.p.map((p) => [p.i, p]));
    /** @type {MergeItem[]} */
    const items = [];
    /** @type {MergeConflict[]} */
    const conflicts = [];

    const partTitle = (/** @type {string} */ pid) => (/** @type {Part} */ (myParts.get(pid))).t.trim() || 'Bez názvu';
    /** Číslo řádku v jeho části (od 1). @param {string} ml */
    const lineNo = (ml) => (/** @type {Part} */ (myParts.get(/** @type {string} */ (myPartOf.get(ml))))).r.indexOf(ml) + 1;
    const theirText = (/** @type {string} */ tl) => theirs.a[theirs.r[tl].m].x;

    /**
     * @param {string} id @param {string} kind @param {string} ml můj řádek (skupina, pořadí) @param {number} sub
     * @param {string} label @param {string} full @param {Partial<MergeItem>} [more]
     */
    const lineItem = (id, kind, ml, sub, label, full, more = {}) => {
      const pid = /** @type {string} */ (myPartOf.get(ml));
      items.push({
        id, kind, group: 'p:' + pid, groupTitle: partTitle(pid),
        order: /** @type {number} */ (myIndex.get(ml)) + sub, label, full, meta: [], needs: [], lines: [ml], ...more,
      });
    };

    /** Popisek srdíčka a poznámky pod textem znění. @param {Variant | Combo} v */
    const metaOf = (v) => {
      const out = [];
      if (v.h) out.push('♥' + (v.hb && v.hb.length ? ' ' + v.hb.join(', ') : ''));
      if (v.n) out.push('Poznámka' + from(v.nb) + ': ' + q(v.n));
      return out;
    };

    // ---- nové části a řádky ----
    /** @type {Map<string, string>} jejich nový řádek → položka, která ho nese ('l:…' nebo 'p:…') */
    const carrier = new Map();
    // Kde se nový řádek ukáže v dialogu: za kotvou (můj spárovaný řádek před ním), jinak na začátku části.
    for (let pi = 0; pi < theirs.p.length; pi++) {
      const p = theirs.p[pi];
      const target = partMap.get(p.i);
      const fresh = p.r.filter((l) => !lineMap.has(l));
      if (!fresh.length) continue;
      if (target) {
        for (const tl of fresh) {
          carrier.set(tl, 'l:' + tl);
          const k = p.r.indexOf(tl);
          let prev = null;
          for (let j = k - 1; j >= 0 && !prev; j--) if (lineMap.has(p.r[j])) prev = /** @type {string} */ (lineMap.get(p.r[j]));
          const anchor = prev || /** @type {Part} */ (myParts.get(target)).r[0];
          const label = k > 0 ? 'Nový řádek za ' + q(theirText(p.r[k - 1])) : 'Nový řádek na začátku části ' + partTitle(target);
          const fullLabel = k > 0 ? 'Nový řádek za ' + q(theirText(p.r[k - 1]), true) : label;
          const others = theirs.r[tl].v.length - 1;
          const pidOfAnchor = prev ? /** @type {string} */ (myPartOf.get(prev)) : target;
          items.push({
            id: 'l:' + tl, kind: 'line', group: 'p:' + pidOfAnchor, groupTitle: partTitle(pidOfAnchor),
            order: anchor !== undefined && myIndex.has(anchor) ? /** @type {number} */ (myIndex.get(anchor)) + (prev ? 0.5 : -0.5) + k / 1e4 : 1e8,
            label, full: fullLabel, text: theirText(tl),
            meta: others > 0 ? ['+ ' + count(others, ['další znění', 'další znění', 'dalších znění'])] : [],
            needs: [], lines: [],
          });
        }
      } else {
        for (const tl of fresh) carrier.set(tl, 'p:' + p.i);
        // Za nejbližší předchozí spárovanou část; jinak na konec písně.
        let after = null;
        for (let j = pi - 1; j >= 0 && !after; j--) after = partMap.get(theirs.p[j].i) || null;
        const afterPart = after ? myParts.get(after) : null;
        const lastLine = afterPart ? afterPart.r[afterPart.r.length - 1] : undefined;
        const order = lastLine !== undefined ? /** @type {number} */ (myIndex.get(lastLine)) + 0.9 + pi / 1e4 : 1e8 + pi;
        const shown = fresh.slice(0, 2).map((l) => q(theirText(l))).join(', ') + (fresh.length > 2 ? ', …' : '');
        const shownFull = fresh.map((l) => q(theirText(l), true)).join(', ');
        const n = count(fresh.length, ['řádek', 'řádky', 'řádků']);
        items.push({
          id: 'p:' + p.i, kind: 'part', group: 'np:' + p.i, groupTitle: 'Nová část ' + q(p.t.trim() || 'Bez názvu'),
          order, label: n + ': ' + shown, full: n + ': ' + shownFull, meta: [], needs: [], lines: [],
        });
      }
    }

    // ---- spárované řádky: nová znění, srdíčka, hlasy, poznámky, spor hlavní volby ----
    for (const p of theirs.p) {
      for (const tl of p.r) {
        const ml = lineMap.get(tl);
        if (ml === undefined) continue;
        const n = lineNo(ml);
        const tline = theirs.r[tl];
        tline.v.forEach((tv, k) => {
          const tvar = theirs.a[tv];
          const mv = varMap.get(tv);
          if (mv === undefined) {
            lineItem('v:' + tv, 'variant', ml, 0.1 + k / 1e4, 'Nové znění řádku ' + n, 'Nové znění řádku ' + n, { text: tvar.x, meta: metaOf(tvar) });
            return;
          }
          const myv = mine.a[mv];
          const at = ' u ' + q(myv.x);
          const atFull = ' u ' + q(myv.x, true);
          if (tvar.h && !myv.h) {
            const who = from(tvar.hb);
            lineItem('h:' + tv, 'heart', ml, 0.2 + k / 1e4, 'Srdíčko' + who + at, 'Srdíčko' + who + atFull);
          } else if (tvar.h && myv.h) {
            // Moje srdíčko bez jména jejich jména převezmou (UX hlasování kap. 5) – pro mě je to „Srdíčko od …“.
            const add = newVoters(myv.hb, tvar.hb);
            const what = M.voters(myv).length ? 'Hlas' : 'Srdíčko';
            if (add.length) lineItem('hb:' + tv, 'voters', ml, 0.3 + k / 1e4, what + from(add) + at, what + from(add) + atFull);
          }
          const note = mergeNote(myv.n, myv.nb, tvar.n, tvar.nb);
          if (note) {
            const meta = [q(note.add) + (note.append ? ' · připojí se pod tvoji' : '')];
            const disabled = note.n.length > U.LIMITS.note ? 'Poznámka by byla delší než 10 000 znaků' : undefined;
            lineItem('n:' + tv, 'note', ml, 0.4 + k / 1e4, 'Poznámka' + from(tvar.nb) + at, 'Poznámka' + from(tvar.nb) + atFull, { meta, disabled });
          }
          // Ruční počet slabik (kap. 2b): u mě žádný (nebo neplatný) → položka, oba jiný → spor.
          // Akordy (UX akordů kap. 7): u mě žádné → položka, oba jiné → spor. Porovnávají se akordy platné
          // pro variantu (vlastní, jinak řádku); texty spárovaných variant jsou stejné, takže i pozice sedí.
          const tk = chordsAt(theirs, tl, tv);
          const mk = chordsAt(mine, ml, mv);
          if (tk && !mk) {
            lineItem('k:' + tv, 'chords', ml, 0.45 + k / 1e4, 'Akordy' + at, 'Akordy' + atFull, { meta: [chordNames(tk)] });
          } else if (tk && mk && same(tk) !== same(mk)) {
            conflicts.push({ id: 'k:' + tv, kind: 'chords', legend: 'Akordy' + at, mine: chordNames(mk), theirs: chordNames(tk), theirsNew: false });
          }
          const tsy = manualSy(theirs, tvar);
          const msy = manualSy(mine, myv);
          if (tsy !== null && msy === null) {
            lineItem('sy:' + tv, 'syllables', ml, 0.5 + k / 1e4, 'Počet slabik ' + tsy + at, 'Počet slabik ' + tsy + atFull);
          } else if (tsy !== null && msy !== null && tsy !== msy) {
            conflicts.push({
              id: 'sy:' + tv, kind: 'syllables', legend: partTitle(/** @type {string} */ (myPartOf.get(ml))) + ' · řádek ' + n + ' · počet slabik' + at,
              mine: syllablesName(msy), theirs: syllablesName(tsy), theirsNew: false,
            });
          }
        });
        // Spor hlavní volby: jejich hlavní znění je u mě jiná varianta (nebo nové znění).
        const theirMain = varMap.get(tline.m);
        if (theirMain !== mine.r[ml].m) {
          conflicts.push({
            id: 'm:' + tl, kind: 'main', legend: partTitle(/** @type {string} */ (myPartOf.get(ml))) + ' · řádek ' + n,
            mine: mine.a[mine.r[ml].m].x, theirs: theirs.a[tline.m].x, theirsNew: theirMain === undefined,
            ...(theirMain === undefined ? { needs: 'v:' + tline.m } : {}),
            ...(tline.d ? { theirsDecided: true } : {}),
          });
        } else if (tline.d && !mine.r[ml].d) {
          // Rozhodnuto u stejné hlavní volby = položka (zamyká znění, jde odškrtnout; UX hlasování kap. 5).
          const x = mine.a[mine.r[ml].m].x;
          lineItem('d:' + tl, 'decided', ml, 0.6, 'Rozhodnuto u ' + q(x), 'Rozhodnuto u ' + q(x, true));
        }
      }
    }

    // ---- kombinace ----
    const myCombos = M.combos(mine);
    const comboKey = (/** @type {Record<string, string>} */ m) => JSON.stringify(Object.keys(m).sort().map((l) => [l, m[l]]));
    const myComboKeys = new Map(myCombos.map((c) => [comboKey(c.m), c]));
    for (const tc of M.combos(theirs)) {
      /** @type {Record<string, string>} */
      const mapped = {};
      /** @type {string[]} */
      const needs = [];
      let all = true;
      for (const tl of Object.keys(tc.m)) {
        const tv = tc.m[tl];
        const ml = lineMap.get(tl);
        if (ml === undefined) {
          all = false;
          const c = carrier.get(tl);
          if (c && !needs.includes(c)) needs.push(c);
          continue;
        }
        const mv = varMap.get(tv);
        if (mv === undefined) {
          all = false;
          needs.push('v:' + tv);
        } else mapped[ml] = mv;
      }
      const name = comboName(tc);
      const mc = all ? myComboKeys.get(comboKey(mapped)) : undefined;
      const comboItem = (/** @type {string} */ id, /** @type {string} */ kind, /** @type {number} */ sub, /** @type {string} */ label, /** @type {Partial<MergeItem>} */ more = {}) =>
        items.push({ id, kind, group: 'combo', groupTitle: 'Kombinace', order: 1e9 + myCombos.length + sub, label, full: label, meta: [], needs: [], lines: [], ...more });
      if (!mc) {
        const k = Object.keys(tc.m).length;
        const label = q(name) + ' (' + count(k, ['řádek', 'řádky', 'řádků']) + ')';
        comboItem('c:' + tc.i, 'combo', items.length / 1e4, label, {
          full: q(name, true) + ' (' + count(k, ['řádek', 'řádky', 'řádků']) + ')',
          meta: tc.h ? ['♥' + (tc.hb && tc.hb.length ? ' ' + tc.hb.join(', ') : '')] : [], needs,
        });
        continue;
      }
      const at = ' u kombinace ' + q(comboName(mc));
      const ord = myCombos.indexOf(mc) - myCombos.length;
      if (tc.h && !mc.h) comboItem('ch:' + tc.i, 'combo-heart', ord + 0.2, 'Srdíčko' + from(tc.hb) + at);
      else if (tc.h && mc.h) {
        const add = newVoters(mc.hb, tc.hb);
        if (add.length) comboItem('chb:' + tc.i, 'combo-voters', ord + 0.3, 'Hlas' + from(add) + at);
      }
      const note = mergeNote(mc.n, mc.nb, tc.n, tc.nb);
      if (note) {
        comboItem('cn:' + tc.i, 'combo-note', ord + 0.4, 'Poznámka' + from(tc.nb) + at, {
          meta: [q(note.add) + (note.append ? ' · připojí se pod tvoji' : '')],
          disabled: note.n.length > U.LIMITS.note ? 'Poznámka by byla delší než 10 000 znaků' : undefined,
        });
      }
    }

    // ---- píseň: štítky, vzkaz ----
    const myTags = mine.g || [];
    const haveTags = new Set(myTags.map(G.key));
    let free = G.MAX_TAGS - myTags.length;
    for (const tag of theirs.g || []) {
      const k = G.key(tag);
      if (haveTags.has(k)) continue;
      haveTags.add(k);
      const label = 'Štítek ' + q(tag);
      const disabled = free > 0 ? undefined : myTags.length >= G.MAX_TAGS ? 'Píseň už má ' + G.MAX_TAGS + ' štítků' : 'Píseň by měla víc než ' + G.MAX_TAGS + ' štítků';
      free--;
      items.push({ id: 'g:' + k, kind: 'tag', group: 'song', groupTitle: 'Píseň', order: 2e9 + items.length / 1e4, label, full: label, meta: [], needs: [], lines: [], disabled });
    }
    const sn = mergeNote(mine.n, mine.nb, theirs.n, theirs.nb);
    if (sn) {
      const first = (theirs.n || '').split('\n')[0];
      items.push({
        id: 'sn', kind: 'song-note', group: 'song', groupTitle: 'Píseň', order: 3e9,
        label: 'Vzkaz k písni' + from(theirs.nb) + ': ' + q(first), full: 'Vzkaz k písni' + from(theirs.nb) + ': ' + q(theirs.n || '', true),
        meta: sn.append ? ['připojí se pod tvůj'] : [], needs: [], lines: [],
        disabled: sn.n.length > U.LIMITS.note ? 'Poznámka by byla delší než 10 000 znaků' : undefined,
      });
    }

    // ---- spor režimu důrazných slabik, počtu slabik u řádků a jazyka písně (kap. 2b), výchozí Moje ----
    if (!!theirs.st !== !!mine.st) {
      conflicts.push({ id: 'st', kind: 'stress', legend: 'Důrazné slabiky', mine: stressName(mine), theirs: stressName(theirs), theirsNew: false });
    }
    if (!!theirs.sy !== !!mine.sy) {
      conflicts.push({ id: 'sy', kind: 'syllables', legend: 'Počet slabik u řádků', mine: sylModeName(mine), theirs: sylModeName(theirs), theirsNew: false });
    }
    if (!!theirs.kh !== !!mine.kh) {
      conflicts.push({ id: 'kh', kind: 'chords-hidden', legend: 'Akordy v této písni', mine: hiddenName(mine), theirs: hiddenName(theirs), theirsNew: false });
    }
    if (langOf(theirs) !== langOf(mine)) {
      conflicts.push({ id: 'lg', kind: 'lang', legend: 'Jazyk písně', mine: langName(langOf(mine)), theirs: langName(langOf(theirs)), theirsNew: false });
    }

    // ---- spor názvu (kopie s příponou „(z odkazu …)“ se za jiný název nepočítá) ----
    if (theirs.t.trim() && theirs.t !== mine.t && !LC.importer.copyTitleMatches(theirs.t, mine.t)) {
      conflicts.push({ id: 't', kind: 'title', legend: 'Název písně', mine: mine.t, theirs: theirs.t, theirsNew: false });
    }

    // ---- limity písně (kap. 4.12): položka, která by limit překročila, je vypnutá ----
    items.sort((a, b) => a.order - b.order);
    const L = U.LIMITS;
    let parts = mine.p.length;
    let lines = myOrder.length;
    let variants = Object.keys(mine.a).length;
    let combos = myCombos.length;
    let ids = mine.nx;
    for (const it of items) {
      if (it.disabled) continue;
      let dp = 0;
      let dl = 0;
      let dv = 0;
      let dc = 0;
      if (it.kind === 'variant') dv = 1;
      else if (it.kind === 'line') {
        dl = 1;
        dv = theirs.r[it.id.slice(2)].v.length;
      } else if (it.kind === 'part') {
        dp = 1;
        for (const [tl, c] of carrier) {
          if (c !== it.id) continue;
          dl++;
          dv += theirs.r[tl].v.length;
        }
      } else if (it.kind === 'combo') dc = 1;
      const dIds = dp + dl + dv + dc;
      const over = parts + dp > L.parts ? 'Píseň by měla víc než ' + L.parts + ' částí'
        : lines + dl > L.lines ? 'Píseň by měla víc než ' + L.lines + ' řádků'
          : variants + dv > L.variants ? 'Píseň by měla víc než ' + L.variants + ' znění'
            : combos + dc > L.combos ? 'Píseň by měla víc než ' + L.combos + ' kombinací'
              : ids + dIds > U.MAX_NX ? 'Píseň by měla příliš mnoho ID' : '';
      if (over) {
        it.disabled = over;
        continue;
      }
      parts += dp;
      lines += dl;
      variants += dv;
      combos += dc;
      ids += dIds;
    }
    for (const c of conflicts) {
      const need = c.needs && items.find((it) => it.id === c.needs);
      if (need && need.disabled) c.theirsNew = true;
    }
    return { partMap, lineMap, varMap, carrier, items, conflicts };
  }

  /**
   * Co z příchozí písně v mé chybí. Nic nemění.
   * @param {Song} mine @param {Song} theirs
   * @returns {MergePlan}
   */
  function plan(mine, theirs) {
    const { items, conflicts } = analyze(mine, theirs);
    return {
      items,
      conflicts,
      lineConflicts: conflicts.filter((c) => c.kind === 'main').length,
      empty: !items.length && !conflicts.length,
    };
  }

  /**
   * Vybrané položky doplněné o ty, které vyžadují spory přepnuté na Z odkazu, bez vypnutých a bez
   * kombinací, kterým chybí potřebná položka.
   * @param {MergeItem[]} items @param {MergeConflict[]} conflicts
   * @param {Iterable<string>} chosen @param {Iterable<string>} take
   */
  function effective(items, conflicts, chosen, take) {
    const byId = new Map(items.map((it) => [it.id, it]));
    const takeSet = new Set([...take].filter((id) => conflicts.some((c) => c.id === id)));
    const sel = new Set([...chosen].filter((id) => byId.has(id)));
    for (const c of conflicts) if (takeSet.has(c.id) && c.needs) sel.add(c.needs);
    for (const id of [...sel]) {
      const it = /** @type {MergeItem} */ (byId.get(id));
      if (it.disabled) sel.delete(id);
    }
    // Spor, jehož nové znění nejde přidat (limit), zůstane Moje.
    for (const c of conflicts) if (takeSet.has(c.id) && c.needs && !sel.has(c.needs)) takeSet.delete(c.id);
    for (const id of [...sel]) {
      const it = /** @type {MergeItem} */ (byId.get(id));
      if (it.needs.some((n) => !sel.has(n))) sel.delete(id);
    }
    return { sel, take: takeSet };
  }

  /**
   * Počet změn, které sloučení s danou volbou udělá (tlačítko „Sloučit vybrané (n)“, toast).
   * @param {MergePlan} p @param {Iterable<string>} chosen @param {Iterable<string>} take
   */
  function changes(p, chosen, take) {
    const e = effective(p.items, p.conflicts, chosen, take);
    return e.sel.size + e.take.size;
  }

  /**
   * Sloučí vybrané do mé písně. Vrací novou píseň (moje se nemění) a ID mých řádků, které se změnily
   * nebo přibyly (záblesk).
   * @param {Song} mine @param {Song} theirs
   * @param {{ items?: Iterable<string>, take?: Iterable<string> }} choice
   *   items: ID vybraných položek (výchozí žádné), take: ID sporů přepnutých na Z odkazu
   * @param {{ now?: number }} [opts]
   * @returns {{ song: Song, changed: number, lines: string[] }}
   */
  function apply(mine, theirs, choice, opts = {}) {
    const A = analyze(mine, theirs);
    const { sel, take } = effective(A.items, A.conflicts, choice.items || [], choice.take || []);
    const s = clone(mine);
    let nx = s.nx;
    const alloc = () => {
      if (nx >= U.MAX_NX) throw new U.LcError('limit', 'došla ID (nejvýš 8 znaků)');
      return U.idFromNumber(nx++);
    };
    /** @type {Set<string>} */
    const touched = new Set();
    /** Vybrané položky, které se nakonec neprovedly (kombinace bez dvou řádků, poznámka bez nového textu). */
    let skipped = 0;
    /** @type {Map<string, string>} jejich nová varianta → nové ID */
    const newVar = new Map();
    /** @type {Map<string, string>} jejich nový řádek → nové ID */
    const newLine = new Map();
    /** @type {Map<string, string>} jejich nová část → nové ID */
    const newPart = new Map();

    /** Kopie jejich varianty s novým ID (všechna pole včetně neznámých). @param {string} tv */
    const copyVariant = (tv) => {
      const id = alloc();
      newVar.set(tv, id);
      s.a[id] = clone(theirs.a[tv]);
      return id;
    };
    /** Kde je řádek v mé písni: [část, index]. @param {string} lid */
    const locate = (lid) => {
      for (const p of s.p) {
        const i = p.r.indexOf(lid);
        if (i >= 0) return /** @type {[Part, number]} */ ([p, i]);
      }
      return null;
    };

    // 1. Nové části (v jejich pořadí) za nejbližší předchozí spárovanou / přidanou část, jinak na konec.
    theirs.p.forEach((tp, pi) => {
      if (!sel.has('p:' + tp.i)) return;
      const id = alloc();
      newPart.set(tp.i, id);
      const part = { ...clone(tp), i: id, r: /** @type {string[]} */ ([]) };
      let after = null;
      for (let j = pi - 1; j >= 0 && !after; j--) after = A.partMap.get(theirs.p[j].i) || newPart.get(theirs.p[j].i) || null;
      const at = after ? s.p.findIndex((p) => p.i === after) : -1;
      if (at >= 0) s.p.splice(at + 1, 0, part);
      else s.p.push(part);
    });

    // 2. Nové řádky: za nejbližší předchozí řádek z odkazu, který v mé písni je; jinak na začátek části.
    for (const tp of theirs.p) {
      tp.r.forEach((tl, k) => {
        const c = A.carrier.get(tl);
        if (!c || !sel.has(c)) return;
        const id = alloc();
        newLine.set(tl, id);
        const src = theirs.r[tl];
        const v = src.v.map(copyVariant);
        s.r[id] = { ...clone(src), m: /** @type {string} */ (newVar.get(src.m)), v };
        touched.add(id);
        if (c.startsWith('p:')) {
          // Nová část dostane své nové řádky v jejich pořadí.
          /** @type {Part} */ (s.p.find((p) => p.i === newPart.get(tp.i))).r.push(id);
          return;
        }
        let prev = null;
        for (let j = k - 1; j >= 0 && !prev; j--) prev = A.lineMap.get(tp.r[j]) || newLine.get(tp.r[j]) || null;
        const where = prev ? locate(prev) : null;
        if (where) where[0].r.splice(where[1] + 1, 0, id);
        else /** @type {Part} */ (s.p.find((p) => p.i === A.partMap.get(tp.i))).r.unshift(id);
      });
    }

    // 3. Spárované řádky: nová znění (na konec), srdíčka, hlasy, poznámky, Rozhodnuto; tiché doplnění k.
    const takenMain = new Set([...take].filter((id) => id.startsWith('m:')).map((id) => id.slice(2)));
    for (const tp of theirs.p) {
      for (const tl of tp.r) {
        const ml = A.lineMap.get(tl);
        if (ml === undefined) continue;
        const tline = theirs.r[tl];
        const line = s.r[ml];
        for (const tv of tline.v) {
          const mv = A.varMap.get(tv);
          if (mv === undefined) {
            if (!sel.has('v:' + tv)) continue;
            const nv = copyVariant(tv);
            // Nové znění bez vlastních akordů nese akordy svého řádku.
            const lk = chordsAt(theirs, tl, tv);
            if (lk && !theirs.a[tv].k) s.a[nv].k = clone(lk);
            line.v.push(nv);
            touched.add(ml);
            continue;
          }
          const tvar = theirs.a[tv];
          const v = s.a[mv];
          if (sel.has('h:' + tv)) {
            v.h = 1;
            if (tvar.hb && tvar.hb.length) v.hb = tvar.hb.slice(0, U.LIMITS.voters);
            touched.add(ml);
          }
          if (sel.has('hb:' + tv)) {
            v.hb = (v.hb || []).concat(newVoters(v.hb, tvar.hb)).slice(0, U.LIMITS.voters);
            touched.add(ml);
          }
          if (sel.has('n:' + tv)) {
            const note = mergeNote(v.n, v.nb, tvar.n, tvar.nb);
            if (note) {
              v.n = note.n;
              if (note.nb) v.nb = note.nb;
              else delete v.nb;
              touched.add(ml);
            }
          }
          if ((sel.has('sy:' + tv) || take.has('sy:' + tv)) && tvar.sy) {
            v.sy = [tvar.sy[0], tvar.sy[1]];
            touched.add(ml);
          }
          if (sel.has('k:' + tv) || take.has('k:' + tv)) {
            const tk = chordsAt(theirs, tl, tv);
            if (tk) {
              v.k = clone(tk);
              touched.add(ml);
            }
          }
        }
        if (takenMain.has(tl)) {
          const m = A.varMap.get(tline.m) || newVar.get(tline.m);
          if (m) {
            line.m = m;
            if (tline.d) line.d = 1;
            else delete line.d;
            touched.add(ml);
          }
        } else if (sel.has('d:' + tl) && A.varMap.get(tline.m) === line.m) {
          line.d = 1;
          touched.add(ml);
        }
      }
    }

    // 4. Kombinace: nové na konec, u spárovaných srdíčko, hlasy, poznámka.
    const myCombos = M.combos(mine);
    const comboKey = (/** @type {Record<string, string>} */ m) => JSON.stringify(Object.keys(m).sort().map((l) => [l, m[l]]));
    const myComboKeys = new Map(myCombos.map((c, i) => [comboKey(c.m), i]));
    for (const tc of M.combos(theirs)) {
      if (sel.has('c:' + tc.i)) {
        /** @type {Record<string, string>} */
        const m = {};
        for (const tl of Object.keys(tc.m)) {
          const l = A.lineMap.get(tl) || newLine.get(tl);
          const v = A.varMap.get(tc.m[tl]) || newVar.get(tc.m[tl]);
          if (l && v) m[l] = v;
        }
        if (Object.keys(m).length < 2) {
          skipped++;
          continue;
        }
        s.c = (s.c || []).concat([{ ...clone(tc), i: alloc(), m }]);
        for (const l of Object.keys(m)) touched.add(l);
        continue;
      }
      const ch = sel.has('ch:' + tc.i);
      const chb = sel.has('chb:' + tc.i);
      const cn = sel.has('cn:' + tc.i);
      if (!ch && !chb && !cn) continue;
      /** @type {Record<string, string>} */
      const mapped = {};
      for (const tl of Object.keys(tc.m)) mapped[/** @type {string} */ (A.lineMap.get(tl))] = /** @type {string} */ (A.varMap.get(tc.m[tl]));
      const idx = myComboKeys.get(comboKey(mapped));
      if (idx === undefined || !s.c) continue;
      const c = s.c[idx];
      if (ch) {
        c.h = 1;
        if (tc.hb && tc.hb.length) c.hb = tc.hb.slice(0, U.LIMITS.voters);
      }
      if (chb) c.hb = (c.hb || []).concat(newVoters(c.hb, tc.hb)).slice(0, U.LIMITS.voters);
      if (cn) {
        const note = mergeNote(c.n, c.nb, tc.n, tc.nb);
        if (note) {
          c.n = note.n;
          if (note.nb) c.nb = note.nb;
          else delete c.nb;
        }
      }
    }

    // 5. Štítky (na konec), vzkaz k písni, název.
    for (const tag of theirs.g || []) {
      if (!sel.has('g:' + G.key(tag))) continue;
      const g = s.g || [];
      if (g.length >= G.MAX_TAGS || g.some((x) => G.key(x) === G.key(tag))) continue;
      s.g = g.concat([tag]);
    }
    if (sel.has('sn')) {
      const note = mergeNote(s.n, s.nb, theirs.n, theirs.nb);
      if (note) {
        s.n = note.n;
        if (note.nb) s.nb = note.nb;
        else delete s.nb;
      }
    }
    if (take.has('t')) s.t = theirs.t;
    if (take.has('st')) {
      if (theirs.st) s.st = 1;
      else delete s.st;
    }
    if (take.has('sy')) {
      if (theirs.sy) s.sy = 1;
      else delete s.sy;
    }
    if (take.has('kh')) {
      if (theirs.kh) s.kh = 1;
      else delete s.kh;
    }
    if (take.has('lg')) {
      if (langOf(theirs) !== 'cs') s.lg = theirs.lg;
      else delete s.lg;
    }

    s.nx = nx;
    s.u = opts.now === undefined ? Date.now() : opts.now;
    return { song: s, changed: sel.size + take.size - skipped, lines: M.lineOrder(s).filter((l) => touched.has(l)) };
  }

  // ---------- sloučení při synchronizaci (zadání kapely a, 2. část) ----------
  //
  // Synchronizace zná poslední dorovnanou verzi (base = soubor v repu podle záznamu), místní verzi
  // a verzi v repu. Slučuje se, jen když obě strany base jen doplnily (podle ID entit, která v jedné
  // linii písně zůstávají): nic neubraly, nepřepsaly, nepřesunuly ani nezměnily hlavní volbu nebo
  // název. Jinak by sloučení (které jen přidává) muselo něco odebrat nebo rozhodnout spor → null
  // a synchronizace udělá kopii jako dřív.

  /** JSON s abecedními klíči (porovnání hodnot). @param {unknown} v */
  function same(v) {
    return JSON.stringify(LC.canon.sortDeep(v === undefined ? null : v));
  }

  /** Neznámá pole objektu (klíče mimo `known`). @param {Record<string, unknown>} o @param {string[]} known */
  function extrasOf(o, known) {
    /** @type {Record<string, unknown>} */
    const out = {};
    for (const k of Object.keys(o).sort()) if (!known.includes(k) && o[k] !== undefined) out[k] = o[k];
    return same(out);
  }

  /** Akordy pro porovnání (prázdné = žádné). @param {Chords | undefined} k */
  function chordsOf(k) {
    return same(k && k.length ? k : null);
  }

  /** Je `a` podposloupnost `b` (stejné pořadí, mezi smí být další)? @param {string[]} a @param {string[]} b */
  function subseq(a, b) {
    let j = 0;
    for (const x of b) if (j < a.length && x === a[j]) j++;
    return j === a.length;
  }

  /**
   * Poznámka jen doplněná: base prázdná, nebo stejná / prodloužená na konci se stejnými iniciálami.
   * @param {string | undefined} bn @param {string | undefined} bnb @param {string | undefined} sn @param {string | undefined} snb
   */
  function noteGrows(bn, bnb, sn, snb) {
    if (!bn) return true;
    if (!sn || (bnb || '') !== (snb || '')) return false;
    return sn.startsWith(bn);
  }

  /**
   * Srdíčko jen přibylo (srdíčko ani hlas nezmizel).
   * @param {{ h?: number, hb?: string[] }} b @param {{ h?: number, hb?: string[] }} s
   */
  function heartGrows(b, s) {
    if (!b.h) return true;
    if (!s.h) return false;
    const have = new Set(s.hb || []);
    return (b.hb || []).every((x) => have.has(x));
  }

  /**
   * Je `song` jen doplněná `base` (stejná linie písně, porovnání podle ID)? Všechno z base zůstává
   * se stejným textem, názvem, hlavní volbou, Rozhodnuto i neznámými poli; části a řádky
   * ve stejném pořadí a stejné části; přibýt smí nové entity, srdíčka, hlasy, Rozhodnuto, štítky a text na konci
   * poznámek a ruční počet slabik tam, kde base žádný neměl. Stav prohlížeče (ui, f), čas a čítač se
   * neporovnávají. Režim důrazných slabik `st`, počet slabik u řádků `sy`, jazyk `lg` a akordy `k` (varianta i řádek)
   * taky ne: forSync je dorovná zvlášť (změna na jedné straně se přijme, dvě různé = spor).
   * @param {Song} base @param {Song} song
   */
  function grows(base, song) {
    const C = LC.canon;
    if (song.t !== base.t || extrasOf(song, C.SONG_KEYS) !== extrasOf(base, C.SONG_KEYS)) return false;
    if (!noteGrows(base.n, base.nb, song.n, song.nb)) return false;
    const tags = new Set((song.g || []).map(G.key));
    if (!(base.g || []).every((t) => tags.has(G.key(t)))) return false;
    if (!subseq(base.p.map((p) => p.i), song.p.map((p) => p.i))) return false;
    const parts = new Map(song.p.map((p) => [p.i, p]));
    for (const bp of base.p) {
      const sp = /** @type {Part} */ (parts.get(bp.i));
      if (sp.t !== bp.t || extrasOf(sp, C.PART_KEYS) !== extrasOf(bp, C.PART_KEYS) || !subseq(bp.r, sp.r)) return false;
      for (const lid of bp.r) {
        const bl = base.r[lid];
        const sl = song.r[lid];
        // Rozhodnuto smí přibýt (sloučí se jako položka), zrušené = ubráno.
        if (!sl || sl.m !== bl.m || (bl.d && !sl.d)) return false;
        if (extrasOf(sl, C.LINE_KEYS) !== extrasOf(bl, C.LINE_KEYS) || !subseq(bl.v, sl.v)) return false;
        for (const vid of bl.v) {
          const bv = base.a[vid];
          const sv = song.a[vid];
          if (!sv || sv.x !== bv.x || extrasOf(sv, C.VARIANT_KEYS) !== extrasOf(bv, C.VARIANT_KEYS)) return false;
          if (!heartGrows(bv, sv) || !noteGrows(bv.n, bv.nb, sv.n, sv.nb)) return false;
          if (bv.sy !== undefined && same(sv.sy) !== same(bv.sy)) return false;
        }
      }
    }
    const combos = new Map((song.c || []).map((c) => [c.i, c]));
    for (const bc of base.c || []) {
      const sc = combos.get(bc.i);
      if (!sc || sc.t !== bc.t || same(sc.m) !== same(bc.m) || extrasOf(sc, C.COMBO_KEYS) !== extrasOf(bc, C.COMBO_KEYS)) return false;
      if (!heartGrows(bc, sc) || !noteGrows(bc.n, bc.nb, sc.n, sc.nb)) return false;
    }
    return true;
  }

  /**
   * Místní píseň s novými entitami (mimo base) přečíslovanými od `from`: obě strany přidělují nová
   * ID ze stejného čítače base, takže dva různé nové řádky by měly stejné id a sloučení by je
   * spárovalo (spor). Obsah se nemění. Null = došla ID.
   * @param {Song} base @param {Song} song @param {number} from @returns {Song | null}
   */
  function renumberNew(base, song, from) {
    const s = clone(song);
    let nx = from;
    /** @type {Map<string, string>} */
    const map = new Map();
    const fresh = (/** @type {string} */ id, /** @type {boolean} */ known) => {
      if (known) return id;
      if (!map.has(id)) {
        if (nx >= U.MAX_NX) throw new U.LcError('limit', 'došla ID');
        map.set(id, U.idFromNumber(nx++));
      }
      return /** @type {string} */ (map.get(id));
    };
    const parts = new Set(base.p.map((p) => p.i));
    const combos = new Set((base.c || []).map((c) => c.i));
    try {
      const lid = (/** @type {string} */ l) => fresh(l, U.has(base.r, l));
      const vid = (/** @type {string} */ v) => fresh(v, U.has(base.a, v));
      for (const p of s.p) {
        p.i = fresh(p.i, parts.has(p.i));
        p.r = p.r.map(lid);
      }
      /** @type {Record<string, Line>} */
      const r = {};
      for (const [l, line] of Object.entries(s.r)) r[lid(l)] = { ...line, m: vid(line.m), v: line.v.map(vid) };
      /** @type {Record<string, Variant>} */
      const a = {};
      for (const [v, variant] of Object.entries(s.a)) a[vid(v)] = variant;
      s.r = r;
      s.a = a;
      if (s.c) {
        s.c = s.c.map((c) => {
          /** @type {Record<string, string>} */
          const m = {};
          for (const [l, v] of Object.entries(c.m)) m[lid(l)] = vid(v);
          return { ...c, i: fresh(c.i, combos.has(c.i)), m };
        });
      }
    } catch {
      return null;
    }
    s.nx = nx;
    return s;
  }

  /**
   * Hodnota po souběžné změně: kde se jedna strana od base nezměnila, platí druhá; jinak musí být obě
   * stejné, jinak null (spor).
   * @template T @param {T} b @param {T} m @param {T} t @returns {T | null}
   */
  function pick(b, m, t) {
    if (m === t) return m;
    if (m === b) return t;
    if (t === b) return m;
    return null;
  }

  /**
   * Píseň s režimem důrazu, počtem slabik u řádků a jazykem (kopie jen při změně).
   * @param {Song} s @param {{ st: number, sy: number, kh: number, lg: string }} f
   */
  function withFlags(s, f) {
    const { st, sy, kh, lg } = f;
    if ((s.st ? 1 : 0) === st && (s.sy ? 1 : 0) === sy && (s.kh ? 1 : 0) === kh && langOf(s) === lg) return s;
    /** @type {Song} */
    const out = { ...s };
    if (st) out.st = 1;
    else delete out.st;
    if (sy) out.sy = 1;
    else delete out.sy;
    if (kh) out.kh = 1;
    else delete out.kh;
    if (lg !== 'cs') out.lg = lg;
    else delete out.lg;
    return out;
  }

  /**
   * Akordy po souběžné změně (třícestně proti base, jako `st`): pro každý řádek a variantu z base, který
   * je na obou stranách, platí změněná strana; dvě různé změny = spor (null). Obě vrácené písně nesou
   * výsledné akordy, takže plan ani ověření rozdíl nevidí. Nové entity nesou své akordy samy.
   * @param {Song} base @param {Song} mine @param {Song} theirs @returns {[Song, Song] | null}
   */
  function syncChords(base, mine, theirs) {
    const m = { ...mine, r: { ...mine.r }, a: { ...mine.a } };
    const t = { ...theirs, r: { ...theirs.r }, a: { ...theirs.a } };
    for (const key of /** @type {const} */ (['r', 'a'])) {
      for (const id of Object.keys(base[key])) {
        const b = /** @type {Record<string, Line | Variant>} */ (base[key])[id];
        const mo = /** @type {Record<string, Line | Variant>} */ (m[key])[id];
        const to = /** @type {Record<string, Line | Variant>} */ (t[key])[id];
        if (!mo || !to) continue;
        const sb = chordsOf(b.k);
        const sm = chordsOf(mo.k);
        const st = chordsOf(to.k);
        if (sm === st) continue;
        if (sm !== sb && st !== sb) return null;
        const k = sm === sb ? to.k : mo.k;
        for (const side of [m, t]) {
          const o = { .../** @type {Record<string, Line | Variant>} */ (side[key])[id] };
          if (k && k.length) o.k = clone(k);
          else delete o.k;
          /** @type {Record<string, Line | Variant>} */ (side[key])[id] = o;
        }
      }
    }
    return [m, t];
  }

  /**
   * Sloučení souběžných úprav při synchronizaci. `theirs` (verze v repu, sdílená ostatními
   * zařízeními) zůstává základem i s ID, doplní se všechno, co přidala místní verze (`mine`; její
   * nové entity se nejdřív přečíslují, aby se nespárovaly s jinými novými entitami podle id).
   * Vrací null s důvodem, když to bezpečně nejde:
   *  - 'changed'  některá strana oproti base něco ubrala nebo přepsala (sloučení by muselo odebrat),
   *  - 'conflict' spor hlavní volby, názvu, jazyka písně, ručního počtu slabik nebo akordů,
   *  - 'limit'    něco by se nevešlo do limitů písně (něco by chybělo),
   *  - 'unstable' výsledek nepokrývá obě strany nebo by druhé sloučení ještě něco přidalo (párování
   *               řádků není jednoznačné) – kopie místo opakovaných zápisů.
   * @param {Song} base @param {Song} mine @param {Song} theirs @param {{ now?: number }} [opts]
   * @returns {{ song: Song | null, reason: '' | 'changed' | 'conflict' | 'limit' | 'unstable' }}
   */
  function forSync(base, mine, theirs, opts = {}) {
    if (!grows(base, mine) || !grows(base, theirs)) return { song: null, reason: 'changed' };
    // Režim důrazných slabik, počet slabik u řádků, schované akordy a jazyk: změna jen na jedné straně oproti base se
    // přijme, obě strany stejně = taky; dvě různé změny jazyka = spor (u zapnuto/vypnuto nastat nemůže).
    // Obě strany pak nesou výslednou hodnotu, takže plan ani ověření spor nevidí.
    const st = pick(base.st ? 1 : 0, mine.st ? 1 : 0, theirs.st ? 1 : 0);
    const sy = pick(base.sy ? 1 : 0, mine.sy ? 1 : 0, theirs.sy ? 1 : 0);
    const kh = pick(base.kh ? 1 : 0, mine.kh ? 1 : 0, theirs.kh ? 1 : 0);
    const lg = pick(langOf(base), langOf(mine), langOf(theirs));
    if (st === null || sy === null || kh === null || lg === null) return { song: null, reason: 'conflict' };
    mine = withFlags(mine, { st, sy, kh, lg });
    theirs = withFlags(theirs, { st, sy, kh, lg });
    const chords = syncChords(base, mine, theirs);
    if (!chords) return { song: null, reason: 'conflict' };
    [mine, theirs] = chords;
    const own = renumberNew(base, mine, Math.max(mine.nx, theirs.nx));
    if (!own) return { song: null, reason: 'limit' };
    mine = own;
    const p = plan(theirs, mine);
    if (p.conflicts.length) return { song: null, reason: 'conflict' };
    if (p.items.some((it) => it.disabled)) return { song: null, reason: 'limit' };
    let song;
    try {
      song = apply(theirs, mine, { items: p.items.map((it) => it.id) }, opts).song;
    } catch {
      return { song: null, reason: 'limit' };
    }
    try {
      const v = LC.validate.validateSong(JSON.parse(LC.canon.stringify(song)));
      if (v.warnings.length) return { song: null, reason: 'unstable' };
    } catch {
      return { song: null, reason: 'unstable' };
    }
    if (!grows(theirs, song) || !plan(song, mine).empty || !plan(song, theirs).empty) return { song: null, reason: 'unstable' };
    return { song, reason: '' };
  }

  const api = { plan, apply, changes, effective, mergeNote, noteParts, short, forSync, grows, SHORT };
  LC.merge = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
