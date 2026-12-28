// @ts-check
// Operace nad písní (plán kap. 2.4). `apply(song, op)` je čistá funkce: vrací novou píseň,
// vstup nikdy nemění. Undo tak může držet celé předchozí stavy (history.js).
//
// Op je objekt { type, ...argumenty }. Seznam typů je v OPS níže, popis v docs/url-format.md
// (kap. Model) a v testech. Operace vytvářející entity vrací jejich ID v `created`.
(function (LC) {
  'use strict';
  const U = LC.util;
  const M = LC.model;

  /** @param {string} msg */
  function fail(msg) {
    return new U.LcError('op', msg);
  }

  /** @param {Song} song @param {string} id */
  function partIndex(song, id) {
    const i = song.p.findIndex((p) => p.i === id);
    if (i < 0) throw fail('neznámá část ' + id);
    return i;
  }
  /** @param {Song} song @param {string} id */
  function needLine(song, id) {
    if (typeof id !== 'string' || !U.has(song.r, id)) throw fail('neznámý řádek ' + id);
    return song.r[id];
  }
  /** @param {Song} song @param {string} id */
  function needVariant(song, id) {
    if (typeof id !== 'string' || !U.has(song.a, id)) throw fail('neznámá varianta ' + id);
    return song.a[id];
  }
  /** @param {Song} song @param {string} id */
  function comboIndex(song, id) {
    const i = M.combos(song).findIndex((c) => c.i === id);
    if (i < 0) throw fail('neznámá kombinace ' + id);
    return i;
  }
  /** @param {number} i @param {number} len */
  function clampIndex(i, len) {
    if (i === undefined || i === null || !Number.isFinite(i)) return len;
    return Math.max(0, Math.min(len, Math.floor(i)));
  }

  /** @param {Song} song @param {(c: Combo, i: number) => Combo} fn */
  function mapCombos(song, fn) {
    return { ...song, c: M.combos(song).map(fn) };
  }
  /** @param {Song} song @param {string} id @param {(c: Combo) => Combo} fn */
  function updateCombo(song, id, fn) {
    const idx = comboIndex(song, id);
    return mapCombos(song, (c, i) => (i === idx ? fn(c) : c));
  }
  /** @param {Song} song @param {string} id @param {(v: Variant) => Variant} fn */
  function updateVariant(song, id, fn) {
    const v = needVariant(song, id);
    return { ...song, a: { ...song.a, [id]: fn(v) } };
  }
  /** @param {Song} song @param {string} id @param {(l: Line) => Line} fn */
  function updateLine(song, id, fn) {
    const l = needLine(song, id);
    return { ...song, r: { ...song.r, [id]: fn(l) } };
  }
  /** @param {Song} song @param {string} id @param {(p: Part) => Part} fn */
  function updatePart(song, id, fn) {
    const idx = partIndex(song, id);
    return { ...song, p: song.p.map((p, i) => (i === idx ? fn(p) : p)) };
  }

  /**
   * Co se stane s kombinacemi, když z nich zmizí dané položky.
   * `remove` = řádky, které z písně zmizí celé; `variants` = smazané varianty (z kombinace
   * vypadne jen řádek, kde je právě tahle varianta).
   * @param {Song} song @param {Set<string>} lines @param {Set<string>} variants
   * @returns {{ i: string, t: string, effect: 'line-removed' | 'deleted', left: number }[]}
   */
  function comboEffects(song, lines, variants) {
    const out = [];
    for (const c of M.combos(song)) {
      const keys = Object.keys(c.m);
      const gone = keys.filter((l) => lines.has(l) || variants.has(c.m[l]));
      if (!gone.length) continue;
      const left = keys.length - gone.length;
      out.push({ i: c.i, t: c.t, effect: left < 2 ? /** @type {const} */ ('deleted') : /** @type {const} */ ('line-removed'), left });
    }
    return out;
  }

  /**
   * Odstraní z kombinací řádky/varianty; kombinace s méně než 2 řádky zanikne (rozhodnutí PM,
   * UX 4.3). Uklidí i UI stav, který na smazané řádky ukazoval.
   * @param {Song} song @param {Set<string>} lines @param {Set<string>} variants
   */
  function dropFromCombos(song, lines, variants) {
    /** @type {Combo[]} */
    const next = [];
    for (const c of M.combos(song)) {
      const keys = Object.keys(c.m);
      const keep = keys.filter((l) => !lines.has(l) && !variants.has(c.m[l]));
      if (keep.length === keys.length) next.push(c);
      else if (keep.length >= 2) {
        /** @type {Record<string, string>} */
        const m = {};
        for (const l of keep) m[l] = c.m[l];
        next.push({ ...c, m });
      }
    }
    /** @type {Song} */
    let out = { ...song, c: next };
    if (song.ui && lines.size) {
      const ui = { ...song.ui };
      if (ui.s && lines.has(ui.s)) delete ui.s;
      if (ui.d) ui.d = ui.d.filter((l) => !lines.has(l));
      out = { ...out, ui };
    }
    return out;
  }

  /**
   * Odstraní řádky z písně (z částí, řádků, variant i kombinací).
   * @param {Song} song @param {string[]} ids
   */
  function removeLines(song, ids) {
    const set = new Set(ids);
    const r = { ...song.r };
    const a = { ...song.a };
    for (const lid of ids) {
      for (const v of r[lid].v) delete a[v];
      delete r[lid];
    }
    const p = song.p.map((part) => (part.r.some((l) => set.has(l)) ? { ...part, r: part.r.filter((l) => !set.has(l)) } : part));
    return dropFromCombos({ ...song, p, r, a }, set, new Set());
  }

  /**
   * Vytvoří řádky s jednou variantou. Vrací píseň (s novými řádky v r/a, ale ještě ne v části) a ID řádků.
   * @param {Song} song @param {string[]} texts
   */
  function makeLines(song, texts) {
    const alloc = M.allocIds(song, texts.length * 2);
    const r = { ...alloc.song.r };
    const a = { ...alloc.song.a };
    const lineIds = [];
    texts.forEach((text, k) => {
      const lid = alloc.ids[2 * k];
      const vid = alloc.ids[2 * k + 1];
      r[lid] = { m: vid, v: [vid] };
      a[vid] = { x: U.cleanLine(text) };
      lineIds.push(lid);
    });
    return { song: { ...alloc.song, r, a }, lineIds, created: alloc.ids };
  }

  /**
   * Název nové části na pozici `index`: „Sloka N“, kde N je o jedna víc než nejvyšší číslo
   * sloky v částech před ní (vlastní názvy se nepočítají).
   * @param {Song} song @param {number} index
   */
  function nextVerseTitle(song, index) {
    let n = 0;
    for (const p of song.p.slice(0, index)) {
      const m = /^sloka (\d{1,4})$/i.exec(p.t.trim());
      if (m) n = Math.max(n, Number(m[1]));
    }
    return 'Sloka ' + (n + 1);
  }

  /**
   * Výchozí název nové kombinace: „Kombinace N“, N = počet kombinací + 1, a když už takový
   * název je (po smazání), první volné vyšší číslo (UX 5.1).
   * @param {Song} song
   */
  function comboTitle(song) {
    const taken = new Set(M.combos(song).map((c) => c.t));
    let n = M.combos(song).length + 1;
    while (taken.has('Kombinace ' + n)) n++;
    return 'Kombinace ' + n;
  }

  /** @param {unknown} t */
  function title(t) {
    return U.cutChars(U.cleanLine(String(t === undefined || t === null ? '' : t)), U.LIMITS.title);
  }

  /** @type {Record<string, (song: Song, op: any) => { song: Song, created?: string[], cursor?: [number, number] }>} */
  const OPS = {
    // --- píseň ---
    setTitle: (s, op) => ({ song: { ...s, t: title(op.t) } }),
    setSongNote: (s, op) => ({ song: withNote(s, op) }),
    /** { tags: string[] } – štítky písně podle pravidel LC.tags (sjednocení s knihovnou dělá volající) */
    /** { on: boolean } – režim důrazných slabik písně (`st`, docs/url-format.md kap. 2b) */
    setStressMode: (s, op) => ({ song: withOptional(s, 'st', op.on ? 1 : 0) }),
    /** { on: boolean } – počet slabik u řádků písně (`sy` písně, docs/url-format.md kap. 2b) */
    setSyllableMode: (s, op) => ({ song: withOptional(s, 'sy', op.on ? 1 : 0) }),
    /** { lg: string } – jazyk písně pro počet slabik (kód ISO 639, 2–3 malá písmena); výchozí cs se nezapisuje */
    setLanguage: (s, op) => {
      if (typeof op.lg !== 'string' || !LC.validate.LANG_RE.test(op.lg)) throw fail('neplatný jazyk písně');
      return { song: withOptional(s, 'lg', op.lg === LC.validate.DEFAULT_LANG ? '' : op.lg) };
    },
    setTags: (s, op) => {
      if (!Array.isArray(op.tags)) throw fail('setTags bez tags');
      const g = LC.tags.normalizeList(op.tags);
      return { song: withOptional(s, 'g', g.length ? g : 0) };
    },

    // --- části ---
    /** { index?, t?, lines?: string[] } – bez lines (nebo s prázdným) vznikne část s jedním prázdným řádkem */
    addPart: (s, op) => {
      // Část má vždy aspoň jeden řádek, jinak by do ní nešlo psát (vložený samotný název).
      const texts = Array.isArray(op.lines) && op.lines.length ? op.lines : [''];
      const alloc = M.allocIds(s, 1);
      const made = makeLines(alloc.song, texts);
      const at = clampIndex(op.index, s.p.length);
      const part = { i: alloc.ids[0], t: title(op.t === undefined ? nextVerseTitle(s, at) : op.t), r: made.lineIds };
      const p = s.p.slice();
      p.splice(at, 0, part);
      return { song: { ...made.song, p }, created: [alloc.ids[0], ...made.created] };
    },
    /** { index?, parts: {t, lines}[] } – vložení textu rozděleného paste.parseText */
    insertParts: (s, op) => {
      if (!Array.isArray(op.parts)) throw fail('insertParts bez parts');
      let song = s;
      const created = [];
      let index = clampIndex(op.index, s.p.length);
      for (const part of op.parts) {
        const res = OPS.addPart(song, { index: index++, t: part.t, lines: part.lines });
        song = res.song;
        // Smyčka místo push(...spread): spread s desítkami tisíc ID přeteče zásobník (review v1.2).
        for (const id of res.created || []) created.push(id);
      }
      return { song, created };
    },
    renamePart: (s, op) => ({ song: updatePart(s, op.part, (p) => ({ ...p, t: title(op.t) })) }),
    movePart: (s, op) => {
      const from = partIndex(s, op.part);
      const p = s.p.slice();
      const [part] = p.splice(from, 1);
      p.splice(clampIndex(op.index, p.length), 0, part);
      return { song: { ...s, p } };
    },
    deletePart: (s, op) => {
      const part = s.p[partIndex(s, op.part)];
      const song = { ...removeLines(s, part.r), p: s.p.filter((p) => p.i !== part.i) };
      // Píseň má vždy aspoň jednu část: po smazání poslední zůstane prázdná „Sloka 1“
      // s jedním prázdným řádkem, jako u nové písně (UX 3.1). Zpět vrátí původní část.
      if (!song.p.length) return OPS.addPart(song, { t: 'Sloka 1' });
      return { song };
    },
    /** Opakovaný refrén v1 = samostatná kopie části (rozhodnutí PM). Kombinace se nekopírují. */
    duplicatePart: (s, op) => {
      const idx = partIndex(s, op.part);
      const src = s.p[idx];
      let nVar = 0;
      for (const l of src.r) nVar += s.r[l].v.length;
      const alloc = M.allocIds(s, 1 + src.r.length + nVar);
      let k = 0;
      const next = () => alloc.ids[k++];
      const pid = next();
      const r = { ...alloc.song.r };
      const a = { ...alloc.song.a };
      const lines = src.r.map((lid) => {
        const line = s.r[lid];
        const nid = next();
        /** @type {Record<string, string>} */
        const vmap = {};
        for (const v of line.v) {
          vmap[v] = next();
          a[vmap[v]] = { ...s.a[v] };
        }
        r[nid] = { ...line, m: vmap[line.m], v: line.v.map((v) => vmap[v]) };
        return nid;
      });
      const p = s.p.slice();
      p.splice(idx + 1, 0, { ...src, i: pid, r: lines });
      return { song: { ...alloc.song, p, r, a }, created: alloc.ids };
    },

    // --- řádky ---
    /** { part, index?, text? } */
    insertLine: (s, op) => {
      const idx = partIndex(s, op.part);
      const made = makeLines(s, [op.text || '']);
      const part = s.p[idx];
      const r = part.r.slice();
      r.splice(clampIndex(op.index, r.length), 0, made.lineIds[0]);
      const p = s.p.map((x, i) => (i === idx ? { ...part, r } : x));
      return { song: { ...made.song, p }, created: made.created };
    },
    /**
     * Enter v řádku (UX 3.1): { line, at } – řádek bez alternativ se rozdělí v místě `at`
     * (text za kurzorem jde do nového řádku pod ním); řádek s alternativami se nedělí,
     * pod ním vznikne prázdný řádek. Původní řádek si nechá ID (kombinace se nemění).
     */
    splitLine: (s, op) => {
      const line = needLine(s, op.line);
      const pid = M.partOfLine(s).get(op.line);
      if (!pid) throw fail('řádek bez části');
      const part = s.p[partIndex(s, pid)];
      const index = part.r.indexOf(op.line) + 1;
      if (line.v.length > 1) return OPS.insertLine(s, { part: pid, index });
      const x = s.a[line.m].x;
      const at = clampIndex(op.at, x.length);
      const head = { ...s, a: { ...s.a, [line.m]: withText(s, s.a[line.m], x.slice(0, at)) } };
      return OPS.insertLine(head, { part: pid, index, text: x.slice(at) });
    },
    /**
     * Backspace na začátku řádku (UX 3.1): { line } – spojí řádek s předchozím řádkem části.
     * Jen když oba nemají alternativy; řádek zmizí (i z kombinací), text se připojí k předchozímu.
     */
    joinLine: (s, op) => {
      const line = needLine(s, op.line);
      const pid = M.partOfLine(s).get(op.line);
      if (!pid) throw fail('řádek bez části');
      const part = s.p[partIndex(s, pid)];
      const idx = part.r.indexOf(op.line);
      if (idx < 1) throw fail('řádek nemá předchozí řádek v části');
      const prev = s.r[part.r[idx - 1]];
      if (line.v.length > 1 || prev.v.length > 1) throw fail('řádek s alternativami nejde spojit');
      if (!canJoin(s, op.line)) throw fail('spojený řádek by byl delší než limit');
      const joined = U.cleanLine(s.a[prev.m].x + s.a[line.m].x);
      const out = removeLines(s, [op.line]);
      return { song: { ...out, a: { ...out.a, [prev.m]: withText(s, out.a[prev.m], joined) } } };
    },
    /**
     * Enter na prázdném řádku (UX 3.1): { part, at } – řádky od `at` dál přejdou do nové části
     * pod touto („Sloka N“). Kombinace odkazují na ID řádků, nic se neposune.
     */
    splitPart: (s, op) => {
      const idx = partIndex(s, op.part);
      const part = s.p[idx];
      const at = clampIndex(op.at, part.r.length);
      if (at < 1 || at > part.r.length - 1) throw fail('část nejde rozdělit');
      const alloc = M.allocIds(s, 1);
      const t = title(op.t === undefined ? nextVerseTitle(s, idx + 1) : op.t);
      const p = s.p.slice();
      p.splice(idx, 1, { ...part, r: part.r.slice(0, at) }, { i: alloc.ids[0], t, r: part.r.slice(at) });
      return { song: { ...alloc.song, p }, created: alloc.ids };
    },
    /**
     * Backspace na začátku první řádky části: { part } – řádky části se připojí na konec
     * předchozí části a část zanikne (název se ztratí, Zpět ho vrátí).
     */
    mergePart: (s, op) => {
      const idx = partIndex(s, op.part);
      if (idx < 1) throw fail('první část nemá předchozí');
      const prev = s.p[idx - 1];
      const p = s.p.slice();
      p.splice(idx - 1, 2, { ...prev, r: prev.r.concat(s.p[idx].r) });
      return { song: { ...s, p } };
    },
    deleteLine: (s, op) => {
      needLine(s, op.line);
      return { song: removeLines(s, [op.line]) };
    },
    /** { line, part, index? } – přesun i do jiné části */
    moveLine: (s, op) => {
      needLine(s, op.line);
      const to = partIndex(s, op.part);
      let p = s.p.map((part) => (part.r.includes(op.line) ? { ...part, r: part.r.filter((l) => l !== op.line) } : part));
      const r = p[to].r.slice();
      r.splice(clampIndex(op.index, r.length), 0, op.line);
      p = p.map((part, i) => (i === to ? { ...part, r } : part));
      return { song: { ...s, p } };
    },

    // --- varianty ---
    setText: (s, op) => ({ song: updateVariant(s, op.variant, (v) => withText(s, v, U.cleanLine(op.x))) }),
    /**
     * { variant, n: number | null } – ruční počet slabik varianty (0–200), null ji zruší (docs/url-format.md
     * kap. 2b). Uloží se s otiskem kostry textu, takže po změně slov přestane platit.
     */
    setSyllables: (s, op) => {
      const v = needVariant(s, op.variant);
      if (op.n === null || op.n === undefined) {
        /** @type {Variant} */
        const nv = { ...v };
        delete nv.sy;
        return { song: { ...s, a: { ...s.a, [op.variant]: nv } } };
      }
      if (!Number.isInteger(op.n) || op.n < 0 || op.n > LC.validate.SY_MAX) throw fail('neplatný počet slabik');
      return { song: { ...s, a: { ...s.a, [op.variant]: { ...v, sy: [op.n, LC.stress.syPrint(v.x, s.st === 1)] } } } };
    },
    /**
     * { variant, at, end? } – přepne důraz slabiky pod kurzorem nebo ve výběru [at, end) (LC.stress.toggle,
     * pozice v kódových bodech). Jen v písni s režimem důrazných slabik (`st`). Vlastní akordy varianty
     * (`k`) se posunou o vložené / smazané značky, akordy řádku ne (tech. poznámka přízvuků kap. 2.6).
     * Text s rozloženou diakritikou (NFD) se zapíše v NFC a vlastní akordy se převedou s ním. Nový kurzor
     * vrací v `cursor` [at, end] (v novém textu).
     */
    toggleStress: (s, op) => {
      if (s.st !== 1) throw fail('důrazné slabiky jsou v písni vypnuté');
      const v = needVariant(s, op.variant);
      if (!Number.isInteger(op.at) || op.at < 0) throw fail('toggleStress bez pozice');
      const end = Number.isInteger(op.end) ? op.end : op.at;
      const res = LC.stress.toggle(v.x, op.at, end, typeof s.lg === 'string' ? s.lg : 'cs');
      if (!res.ok) throw new U.LcError('stress', res.reason);
      if (res.x.length > U.LIMITS.lineText) throw new U.LcError('limit', 'řádek by překročil limit délky');
      /** @type {Variant} */
      const nv = { ...v, x: res.x };
      if (v.k) {
        const k = LC.stress.shiftChords(v.k, res.edits, LC.stress.toNfc(v.x));
        if (!k) throw new U.LcError('stress', 'cannot');
        // Akord posunutý za limit délky řádku by validace zahodila i se všemi ostatními akordy varianty.
        if (k.length && k[k.length - 1][0] > U.LIMITS.lineText) throw new U.LcError('limit', 'akord by překročil limit délky řádku');
        nv.k = k;
      }
      return { song: { ...s, a: { ...s.a, [op.variant]: nv } }, cursor: [res.at, res.end] };
    },
    /** { line, x?, index? } – bez x kopie hlavního znění; hlavní se nemění (UX 4.2) */
    addVariant: (s, op) => {
      const line = needLine(s, op.line);
      const alloc = M.allocIds(s, 1);
      const vid = alloc.ids[0];
      const x = op.x === undefined ? s.a[line.m].x : U.cleanLine(op.x);
      const v = line.v.slice();
      v.splice(clampIndex(op.index, v.length), 0, vid);
      return {
        song: { ...alloc.song, r: { ...s.r, [op.line]: { ...line, v } }, a: { ...s.a, [vid]: { x } } },
        created: [vid],
      };
    },
    /** Rozhodnutý řádek (`d`) jinou používanou variantu nedostane: nejdřív setDecided d: false (UX hlasování 4.5). */
    setMain: (s, op) => {
      const line = needLine(s, op.line);
      if (!line.v.includes(op.variant)) throw fail('varianta nepatří řádku');
      if (line.d && line.m !== op.variant) throw new U.LcError('decided', 'řádek je rozhodnutý');
      return { song: updateLine(s, op.line, (l) => ({ ...l, m: op.variant })) };
    },
    /** Srdíčko bez jmen (sólo, MCP). Vypnutí smaže i hlasy `hb`, ať nezůstanou v paměti písně. */
    setHeart: (s, op) => ({ song: updateVariant(s, op.variant, (v) => withHeart(v, op.h)) }),
    /**
     * { variant | combo, by, on } – přidá / odebere jeden hlas s iniciálami `by` (UX hlasování kap. 2).
     * Hlas bez jména (prosté `h`) první podepsaný hlas převezme; poslední odebraný hlas vypne i `h`.
     * Nad limit 20 hlasů chyba `limit`.
     */
    setVote: (s, op) => {
      const by = U.cleanSign(op.by);
      if (!by || by !== op.by) throw fail('hlas bez platných iniciál');
      const fn = (/** @type {any} */ o) => withVote(o, by, !!op.on);
      return { song: op.combo !== undefined ? updateCombo(s, op.combo, fn) : updateVariant(s, op.variant, fn) };
    },
    /** { line, d } – Rozhodnuto: používané znění řádku je vybrané (`d: 1`). */
    setDecided: (s, op) => ({ song: updateLine(s, op.line, (l) => withOptional(l, 'd', op.d ? 1 : 0)) }),
    setVariantNote: (s, op) => ({ song: { ...s, a: { ...s.a, [op.variant]: withNote(needVariant(s, op.variant), op) } } }),
    /** Smazání varianty (plán 2.3, UX 4.3). Poslední variantu řádku smazat nejde. */
    deleteVariant: (s, op) => {
      needVariant(s, op.variant);
      const lid = M.lineOfVariant(s).get(op.variant);
      if (!lid) throw fail('varianta bez řádku');
      const line = s.r[lid];
      if (line.v.length < 2) throw fail('poslední variantu řádku nejde smazat');
      const v = line.v.filter((x) => x !== op.variant);
      const m = line.m === op.variant ? v[0] : line.m;
      const a = { ...s.a };
      delete a[op.variant];
      // Smazaná používaná varianta rozhodnutého řádku: rozhodnutí zmizí s ní (UX hlasování 4.5).
      const nl = withOptional({ ...line, m, v }, 'd', line.d && m === line.m ? 1 : 0);
      const song = { ...s, r: { ...s.r, [lid]: nl }, a };
      return { song: dropFromCombos(song, new Set(), new Set([op.variant])) };
    },

    // --- kombinace ---
    /** { lines?: string[] } (z hlavních variant) nebo { m: {řádek: varianta} }; { t? } */
    addCombo: (s, op) => {
      /** @type {Record<string, string>} */
      const m = {};
      if (op.m) {
        for (const lid of Object.keys(op.m)) {
          if (!needLine(s, lid).v.includes(op.m[lid])) throw fail('varianta nepatří řádku');
          m[lid] = op.m[lid];
        }
      } else {
        for (const lid of op.lines || []) m[lid] = needLine(s, lid).m;
      }
      const n = Object.keys(m).length;
      if (n < 2) throw fail('kombinace potřebuje aspoň 2 řádky');
      if (n > U.LIMITS.comboLines) throw new U.LcError('limit', 'příliš mnoho řádků v kombinaci');
      const alloc = M.allocIds(s, 1);
      const combos = M.combos(s);
      const combo = { i: alloc.ids[0], t: title(op.t === undefined ? comboTitle(s) : op.t), m };
      return { song: { ...alloc.song, c: combos.concat([combo]) }, created: [combo.i] };
    },
    /** { combo, line, variant } – jiná varianta pro řádek, který v kombinaci už je */
    setComboVariant: (s, op) => {
      if (!needLine(s, op.line).v.includes(op.variant)) throw fail('varianta nepatří řádku');
      return {
        song: updateCombo(s, op.combo, (c) => {
          if (!U.has(c.m, op.line)) throw fail('řádek není v kombinaci');
          return { ...c, m: { ...c.m, [op.line]: op.variant } };
        }),
      };
    },
    renameCombo: (s, op) => ({ song: updateCombo(s, op.combo, (c) => ({ ...c, t: title(op.t) })) }),
    setComboHeart: (s, op) => ({ song: updateCombo(s, op.combo, (c) => withHeart(c, op.h)) }),
    setComboNote: (s, op) => ({ song: updateCombo(s, op.combo, (c) => withNote(c, op)) }),
    deleteCombo: (s, op) => {
      comboIndex(s, op.combo);
      return { song: { ...s, c: M.combos(s).filter((c) => c.i !== op.combo) } };
    },
    /**
     * Použít kombinaci: nastaví hlavní varianty jejích řádků (plán 2.2). Rozhodnutý řádek, kterému
     * se znění mění, rozhodnutí ztratí (UX hlasování 4.5, O2); kolika řádků se to týká, řekne undecided().
     */
    applyCombo: (s, op) => {
      const c = M.combos(s)[comboIndex(s, op.combo)];
      const r = { ...s.r };
      for (const lid of Object.keys(c.m)) {
        const l = { ...r[lid], m: c.m[lid] };
        if (l.d && r[lid].m !== c.m[lid]) delete l.d;
        r[lid] = l;
      }
      return { song: { ...s, r } };
    },

    // --- UI stav (do historie Zpět nepatří, viz history.setUi) ---
    setUi: (s, op) => ({ song: { ...s, ui: { ...(s.ui || {}), ...op.ui } } }),
  };

  /**
   * Poznámka `{ n, b? }` (UX 8, 8.1): `b` = iniciály toho, kdo poznámku naposledy změnil (vyčistí
   * se, prázdné = bez podpisu). Prázdná poznámka zmizí i s podpisem.
   * @template {Record<string, any>} T
   * @param {T} obj @param {{ n?: string, b?: string }} op
   * @returns {T}
   */
  function withNote(obj, op) {
    const n = U.cleanNote(op.n || '');
    return withOptional(withOptional(obj, 'n', n), 'nb', n ? U.cleanSign(op.b) : '');
  }

  /**
   * Srdíčko zapnout / vypnout (bez jmen). Vypnutí odstraní i hlasy `hb`; zapnutí nechá dané hlasy.
   * @template {Record<string, any>} T
   * @param {T} obj @param {unknown} on @returns {T}
   */
  function withHeart(obj, on) {
    const out = withOptional(obj, 'h', on ? 1 : 0);
    if (!on) delete out.hb;
    return out;
  }

  /**
   * Varianta / kombinace s přidaným nebo odebraným hlasem `by` (UX hlasování kap. 2).
   * @template {Record<string, any>} T
   * @param {T} obj @param {string} by @param {boolean} on @returns {T}
   */
  function withVote(obj, by, on) {
    /** @type {string[]} */
    const hb = obj.h && Array.isArray(obj.hb) ? obj.hb : [];
    /** @type {Record<string, any>} */
    const out = { ...obj };
    if (on) {
      if (hb.includes(by)) return obj;
      if (hb.length >= U.LIMITS.voters) throw new U.LcError('limit', 'u srdíčka může být nejvýš ' + U.LIMITS.voters + ' hlasů');
      out.h = 1;
      out.hb = hb.concat([by]);
      return /** @type {T} */ (out);
    }
    if (!hb.includes(by)) return obj;
    const rest = hb.filter((x) => x !== by);
    if (rest.length) out.hb = rest;
    else {
      delete out.h;
      delete out.hb;
    }
    return /** @type {T} */ (out);
  }

  /**
   * Varianta s novým textem. Ruční počet slabik `sy` zůstane, jen když nový text má stejnou kostru
   * (stejná slova; velikost písmen a značky důrazu nevadí), jinak zmizí (docs/url-format.md kap. 2b).
   * @param {Song} song @param {Variant} v @param {string} x
   * @returns {Variant}
   */
  function withText(song, v, x) {
    /** @type {Variant} */
    const out = { ...v, x };
    if (out.sy !== undefined && x !== v.x && (!Array.isArray(out.sy) || out.sy[1] !== LC.stress.syPrint(x, song.st === 1))) delete out.sy;
    return out;
  }

  /**
   * Vrátí kopii objektu s volitelným polem: prázdná/nulová hodnota pole odstraní.
   * @template {Record<string, any>} T
   * @param {T} obj @param {string} key @param {unknown} value
   * @returns {T}
   */
  function withOptional(obj, key, value) {
    /** @type {Record<string, any>} */
    const out = { ...obj };
    if (value) out[key] = value;
    else delete out[key];
    return /** @type {T} */ (out);
  }

  /**
   * Provede operaci. Vstupní píseň se nemění.
   * @param {Song} song
   * @param {{ type: string, [k: string]: any }} op
   * @param {{ now?: number }} [opts]
   * @returns {{ song: Song, created: string[], cursor?: [number, number] }}
   */
  function apply(song, op, opts = {}) {
    const fn = op && U.has(OPS, op.type) ? OPS[op.type] : null;
    if (!fn) throw fail('neznámá operace ' + (op && op.type));
    const res = fn(song, op);
    let next = res.song;
    if (next.c && next.c.length === 0) {
      next = { ...next };
      delete next.c;
    }
    if (op.type !== 'setUi') {
      next = { ...next, u: opts.now === undefined ? Date.now() : opts.now };
      checkLimits(next);
    }
    return res.cursor ? { song: next, created: res.created || [], cursor: res.cursor } : { song: next, created: res.created || [] };
  }

  /** @param {Song} song */
  function checkLimits(song) {
    const n = M.counts(song);
    const L = U.LIMITS;
    if (n.parts > L.parts || n.lines > L.lines || n.variants > L.variants || n.combos > L.combos) {
      throw new U.LcError('limit', 'píseň by překročila limit velikosti');
    }
  }

  /**
   * Seznam kombinací, kterých se mazání dotkne, a co se s nimi stane – pro potvrzovací dialog
   * před provedením (rozhodnutí PM 1). Pro jiné operace vrací [].
   * @param {Song} song
   * @param {{ type: string, [k: string]: any }} op
   */
  function affectedCombos(song, op) {
    switch (op.type) {
      case 'deleteVariant':
        needVariant(song, op.variant);
        return comboEffects(song, new Set(), new Set([op.variant]));
      case 'deleteLine':
      case 'joinLine':
        needLine(song, op.line);
        return comboEffects(song, new Set([op.line]), new Set());
      case 'deletePart':
        return comboEffects(song, new Set(song.p[partIndex(song, op.part)].r), new Set());
      case 'deleteCombo': {
        const c = M.combos(song)[comboIndex(song, op.combo)];
        return [{ i: c.i, t: c.t, effect: /** @type {const} */ ('deleted'), left: 0 }];
      }
      default:
        return [];
    }
  }

  /**
   * Jde řádek spojit s předchozím (Backspace na začátku)? Jen bez alternativ a když spojený text
   * nepřesáhne limit řádku – jinak by se konec tiše uřízl (review kola 2).
   * @param {Song} song @param {string} lineId
   */
  function canJoin(song, lineId) {
    const line = needLine(song, lineId);
    const pid = M.partOfLine(song).get(lineId);
    const part = pid ? song.p.find((p) => p.i === pid) : undefined;
    const idx = part ? part.r.indexOf(lineId) : -1;
    if (!part || idx < 1) return false;
    const prev = song.r[part.r[idx - 1]];
    if (line.v.length > 1 || prev.v.length > 1) return false;
    return song.a[prev.m].x.length + song.a[line.m].x.length <= U.LIMITS.lineText;
  }

  /**
   * Kolika rozhodnutým řádkům by Použít kombinaci změnilo znění (a tím zrušilo rozhodnutí).
   * @param {Song} song @param {string} combo
   */
  function undecided(song, combo) {
    const c = M.combos(song)[comboIndex(song, combo)];
    return Object.keys(c.m).filter((lid) => song.r[lid] && song.r[lid].d && song.r[lid].m !== c.m[lid]).length;
  }

  const api = { apply, affectedCombos, checkLimits, nextVerseTitle, comboTitle, canJoin, undecided, TYPES: Object.keys(OPS) };
  LC.ops = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
