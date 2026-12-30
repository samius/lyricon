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
   * Odstraní z kombinací řádky/varianty; kombinace s méně než 2 řádky zanikne
   * (UX 4.3). Uklidí i UI stav, který na smazané řádky ukazoval.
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
    /** { on: boolean } – akordy v této písni schované (`kh`, docs/url-format.md kap. 2c); akordy zůstávají */
    setChordsHidden: (s, op) => ({ song: withOptional(s, 'kh', op.on ? 1 : 0) }),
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
        // Smyčka místo push(...spread): spread s desítkami tisíc ID přeteče zásobník.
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
    /** Opakovaný refrén je ve v1 samostatná kopie části (bez odkazu na originál). Kombinace se nekopírují. */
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
      // Akordy od místa rozdělení dál (i akord přesně na něm) jdou s textem na nový řádek (UX akordů 3.4);
      // začátek řádku zůstává nahoře, konec řádku při Enter na konci textu taky (akordy-pozice kap. 2).
      const k = LC.chords.effective(s, line.m, op.line) || [];
      const len = Array.from(x).length;
      const cut = at >= x.length ? len + 1 : Array.from(x.slice(0, at)).length;
      const base = detachLineChords(s, op.line);
      const head = { ...base, a: { ...base.a, [line.m]: withChords(withText(base, base.a[line.m], x.slice(0, at)), k.filter((c) => c[0] < cut)) } };
      const res = OPS.insertLine(head, { part: pid, index, text: x.slice(at) });
      const tail = k.filter((c) => c[0] >= cut).map(([p, c]) => /** @type {[number, string]} */ ([p - cut, c]));
      if (!tail.length) return res;
      const vid = /** @type {string[]} */ (res.created)[1];
      return { ...res, song: { ...res.song, a: { ...res.song.a, [vid]: withChords(res.song.a[vid], tail) } } };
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
      // Akordy připojeného řádku zůstanou nad svým textem (UX akordů 3.4).
      const off = Array.from(s.a[prev.m].x).length;
      const k = joinChords(LC.chords.effective(s, prev.m, part.r[idx - 1]) || [], LC.chords.effective(s, line.m, op.line) || [], off, /\s$/.test(s.a[prev.m].x));
      if (k.length > U.LIMITS.chords || (k.length && k[k.length - 1][0] > U.LIMITS.lineText)) {
        throw new U.LcError('limit', 'spojený řádek by měl příliš mnoho akordů');
      }
      const out = removeLines(detachLineChords(s, part.r[idx - 1]), [op.line]);
      return { song: { ...out, a: { ...out.a, [prev.m]: withChords(withText(s, out.a[prev.m], joined), k) } } };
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
    /**
     * { variant, x } – nový text varianty. Akordy jedou se svým textem (LC.chords.shiftForText): psaní
     * před akordem ho posune, akord na smazaném textu jde na začátek smazaného úseku (UX akordů 3.4).
     * Akordy převzaté z řádku se před posunem zkopírují do variant (detachLineChords).
     */
    setText: (s, op) => {
      const v = needVariant(s, op.variant);
      const x = U.cleanLine(op.x);
      if (x === v.x || !LC.chords.effective(s, op.variant)) return { song: updateVariant(s, op.variant, (w) => withText(s, w, x)) };
      const base = detachLineChords(s, lineOf(s, op.variant));
      const nv = base.a[op.variant];
      return { song: { ...base, a: { ...base.a, [op.variant]: withChords(withText(base, nv, x), LC.chords.shiftForText(nv.k, nv.x, x)) } } };
    },
    /**
     * { variant, at, chord } nebo { variant, at, chords } – nastaví / nahradí akordy místa `at` (kódový bod
     * v textu varianty, −1 = začátek řádku, délka textu = konec řádku; UX akordů-pozice kap. 2, 7):
     * `chords` = sekvence v pořadí hraní, `chord` = jeden akord. Prázdné místo smaže. Zápisy se vyčistí
     * (LC.chords.clean). Místo s akordy na `at` se nahradí celé; pozice za koncem textu
     * se přichytí na konec řádku (konec = všechny akordy od délky textu dál). Nad 200 akordů chyba `limit`.
     */
    setChord: (s, op) => {
      needVariant(s, op.variant);
      if (!Number.isInteger(op.at) || op.at < -1) throw fail('setChord bez pozice');
      const base = detachLineChords(s, lineOf(s, op.variant));
      const v = base.a[op.variant];
      const list = (Array.isArray(op.chords) ? op.chords : [op.chord]).map((c) => LC.chords.clean(c)).filter(Boolean);
      const k = v.k || [];
      const len = LC.chords.cpLength(v.x);
      const at = op.at < 0 ? -1 : Math.min(op.at, len);
      // Konec řádku je jedno místo: patří k němu i starší akordy uložené dál za koncem textu.
      const rest = k.filter((c) => (at === len ? c[0] < len : c[0] !== at));
      if (rest.length === k.length && !list.length) return { song: base };
      const i = rest.findIndex((c) => c[0] > at);
      /** @type {Chords} */
      const out = rest.slice();
      out.splice(i < 0 ? out.length : i, 0, ...list.map((c) => /** @type {[number, string]} */ ([at, c])));
      if (out.length > U.LIMITS.chords) throw new U.LcError('limit', 'řádek může mít nejvýš ' + U.LIMITS.chords + ' akordů');
      const next = { ...base, a: { ...base.a, [op.variant]: withChords(v, out) } };
      // Zápis nového nebo změněného akordu akordy v písni zase zapne (ve stejném kroku Zpět); smazání ne.
      if (list.length && next.kh && !sameChords(k, out)) delete next.kh;
      return { song: next };
    },
    /**
     * { variant, from, to } – přesun všech akordů místa `from` (sekvence jede celá) na místo `to` (−1 =
     * začátek řádku, za koncem textu se přichytí na konec); obsazené místo = chyba `taken`.
     */
    moveChord: (s, op) => {
      needVariant(s, op.variant);
      if (!Number.isInteger(op.to) || op.to < -1) throw fail('moveChord bez cílové pozice');
      const base = detachLineChords(s, lineOf(s, op.variant));
      const v = base.a[op.variant];
      const k = v.k || [];
      const moving = k.filter((c) => c[0] === op.from);
      if (!moving.length) throw fail('na pozici ' + op.from + ' akord není');
      const to = op.to < 0 ? -1 : Math.min(op.to, Math.max(LC.chords.cpLength(v.x), op.from));
      if (to === op.from) return { song: base };
      if (k.some((c) => c[0] === to)) throw new U.LcError('taken', 'na místě už akord je');
      const rest = k.filter((c) => c[0] !== op.from);
      const i = rest.findIndex((c) => c[0] > to);
      rest.splice(i < 0 ? rest.length : i, 0, ...moving.map((c) => /** @type {[number, string]} */ ([to, c[1]])));
      return { song: { ...base, a: { ...base.a, [op.variant]: withChords(v, rest) } } };
    },
    /** { variant, k } – všechny akordy varianty naráz (pravidla jako validace formátu); [] = bez akordů. */
    setChords: (s, op) => {
      needVariant(s, op.variant);
      if (!Array.isArray(op.k) || (op.k.length && !LC.validate.validChords(op.k))) throw fail('neplatné akordy');
      const base = detachLineChords(s, lineOf(s, op.variant));
      /** @type {Chords} */
      const k = op.k.map((/** @type {[number, string]} */ c) => [c[0], c[1]]);
      return { song: { ...base, a: { ...base.a, [op.variant]: withChords(base.a[op.variant], k) } } };
    },
    /**
     * { n, variant?, names?, acc? } – trvalý přepis akordů o n půltónů (sdílená změna tóniny, UX akordů
     * 3.6): bez `variant` všechny akordy písně (varianty i řádky), jinak akordy varianty. Pravopis
     * podle tóniny písně (LC.chords.spelling; names = zápis H/B zařízení, acc = posuvky). Nerozpoznané
     * akordy beze změny; akord delší než 16 znaků = chyba `limit`.
     */
    transposeChords: (s, op) => {
      if (!Number.isInteger(op.n)) throw fail('transposeChords bez počtu půltónů');
      const sp = LC.chords.spelling(s, op.n, { names: op.names, acc: op.acc });
      const tr = (/** @type {Chords} */ k) => k.map(([p, c]) => {
        const t = LC.chords.transpose(c, op.n, sp);
        if (t.length > U.LIMITS.chordText) throw new U.LcError('limit', 'akord by byl delší než ' + U.LIMITS.chordText + ' znaků');
        return /** @type {[number, string]} */ ([p, t]);
      });
      if (op.variant !== undefined) {
        needVariant(s, op.variant);
        const base = detachLineChords(s, lineOf(s, op.variant));
        const v = base.a[op.variant];
        return { song: v.k ? { ...base, a: { ...base.a, [op.variant]: { ...v, k: tr(v.k) } } } : base };
      }
      const a = { ...s.a };
      const r = { ...s.r };
      for (const id of Object.keys(a)) if (a[id].k) a[id] = { ...a[id], k: tr(/** @type {Chords} */ (a[id].k)) };
      for (const id of Object.keys(r)) if (r[id].k) r[id] = { ...r[id], k: tr(/** @type {Chords} */ (r[id].k)) };
      return { song: { ...s, a, r } };
    },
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
      const copy = op.x === undefined;
      const x = copy ? s.a[line.m].x : U.cleanLine(op.x);
      // Kopie hlavního znění má i jeho akordy, nová varianta s vlastním textem je bez akordů (UX akordů 3.4).
      const k = copy ? LC.chords.effective(s, line.m, op.line) : undefined;
      const base = detachLineChords(alloc.song, op.line);
      const v = line.v.slice();
      v.splice(clampIndex(op.index, v.length), 0, vid);
      return {
        song: { ...base, r: { ...base.r, [op.line]: { ...base.r[op.line], v } }, a: { ...base.a, [vid]: withChords({ x }, k) } },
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
     * se znění mění, rozhodnutí ztratí (UX hlasování 4.5); kolika řádků se to týká, řekne undecided().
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

  /** Řádek varianty. @param {Song} song @param {string} variantId */
  function lineOf(song, variantId) {
    const lid = M.lineOfVariant(song).get(variantId);
    if (lid === undefined) throw fail('varianta bez řádku');
    return lid;
  }

  /**
   * Akordy spojeného řádku (akordy-pozice kap. 2): akordy předchozího řádku (`head`, text délky `off`
   * kódových bodů) a za nimi akordy připojeného řádku (`tail`) posunuté o `off`. Konec předchozího
   * řádku (pozice ≥ off) a začátek připojeného (−1) se sejdou na jednom místě: na mezeře na konci
   * předchozího textu (`space`), jinak na konci předchozího textu (první znak připojeného). Pozice
   * zůstanou neklesající. Limity kontroluje volající.
   * @param {Chords} head @param {Chords} tail @param {number} off @param {boolean} [space]
   * @returns {Chords}
   */
  function joinChords(head, tail, off, space = false) {
    const place = space && off > 0 ? off - 1 : off;
    /** @type {(c: [number, string], p: number) => [number, string]} */
    const at = (c, p) => [p, c[1]];
    return head.filter((c) => c[0] < off).map((c) => at(c, c[0]))
      .concat(head.filter((c) => c[0] >= off).map((c) => at(c, place)))
      .concat(tail.filter((c) => c[0] < 0).map((c) => at(c, place)))
      .concat(tail.filter((c) => c[0] >= 0).map((c) => at(c, c[0] + off)));
  }

  /**
   * Varianta s vlastními akordy `k` (prázdné nebo žádné = pole odstraní). Pole se kopíruje.
   * @param {Variant} v @param {Chords | undefined} k @returns {Variant}
   */
  function withChords(v, k) {
    /** @type {Variant} */
    const out = { ...v };
    if (k && k.length) out.k = k.map((c) => /** @type {[number, string]} */ ([c[0], c[1]]));
    else delete out.k;
    return out;
  }

  /**
   * Akordy řádku (`k` řádku platí pro varianty bez vlastního `k`) předá variantám bez vlastních akordů
   * a z řádku je odebere. Co se zobrazí, se nemění; další úprava jedné varianty už ostatní neovlivní
   * a varianta může zůstat bez akordů (prázdné `k` formát nezapisuje). Nová aplikace `k` řádku sama
   * nevytváří, týká se jen starších dat.
   * @param {Song} song @param {string} lineId @returns {Song}
   */
  function detachLineChords(song, lineId) {
    const line = song.r[lineId];
    if (!line || !line.k) return song;
    const lk = line.k.length ? line.k : undefined;
    const a = { ...song.a };
    for (const vid of line.v) if (!(a[vid].k && a[vid].k.length)) a[vid] = withChords(a[vid], lk);
    /** @type {Line} */
    const nl = { ...line };
    delete nl.k;
    return { ...song, a, r: { ...song.r, [lineId]: nl } };
  }

  /** Stejné akordy (pozice i zápis) ve stejném pořadí. @param {Chords} a @param {Chords} b */
  function sameChords(a, b) {
    return a.length === b.length && a.every((c, i) => c[0] === b[i][0] && c[1] === b[i][1]);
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
   * před provedením (mazání s dopadem na kombinace se nejdřív potvrzuje). Pro jiné operace vrací [].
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
   * nepřesáhne limit řádku – jinak by se konec tiše uřízl.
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
