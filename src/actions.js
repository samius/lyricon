// @ts-check
// Akce knihovny pro AI (tech v1.2 kap. 1): jedna definice nástrojů pro MCP most i WebMCP.
// Každá akce = { name, title, description, inputSchema, readOnly, destructive, run(ctx, input) }.
// `call(ctx, name, input)` ověří vstup podle schématu, spustí akci a vrátí { ok, data } nebo
// { ok: false, error: { code, message } } – nikdy nevyhodí výjimku kvůli vstupu od AI.
//
// Pravidla:
//  - Píseň se páruje jen přes id (docs/url-format.md kap. 2), nikdy přes název.
//  - Každé čtení vrací `hash` (otisk obsahu, LC.sync.contentHash), každý zápis ho chce jako
//    `baseHash`; jiný = chyba `stale`, nic se nezapíše (ochrana proti tichému přepsání).
//  - Úprava otevřené písně jde přes editor (ctx.editor.apply = jeden krok Zpět „Úprava od AI“),
//    jiné písně přes store s compare-and-swap (store.replace). Synchronizace se neřeší: zapsanou
//    píseň odešle jako jakoukoli úpravu.
//  - Smazání celé písně jen po potvrzení v aplikaci (ctx.confirm).
// Žádné DOM: ctx je rozhraní, takže akce jdou testovat v Node nad falešným úložištěm.
(function (LC) {
  'use strict';
  const U = LC.util;
  const G = LC.tags;
  const M = LC.model;

  /**
   * @typedef {{
   *   store: {
   *     library(): Promise<{ songs: { song: Song, url: string }[] }>,
   *     urlOf(id: string): string | null,
   *     replace(song: Song, expect: string): Promise<'ok' | 'conflict' | 'failed'>,
   *     putNew(song: Song): Promise<{ result: string }>,
   *     remove(id: string): unknown,
   *   },
   *   editor?: { songId(): string | null, current(): Song, apply(song: Song, label: string): void, ready?: () => Promise<boolean> },
   *   confirm?: (req: { type: 'delete' | 'move', songs: { id: string, title: string, updated: string, lines: number }[], library?: string }) => Promise<'yes' | 'no' | 'timeout'>,
   *   remove?: (id: string, title: string, expect: { url: string | null, song: Song }) => Promise<'stale' | void> | 'stale' | void,
   *   signal?: AbortSignal,
   *   sync?: { markDeleted(id: string, title?: string): void },
   *   open?: (id: string) => Promise<boolean | void> | boolean | void,
   *   notify?: (event: { type: string, id: string, title: string, before?: Song, after?: Song, editor?: boolean }) => void,
   *   status?: () => Record<string, unknown>,
   *   hash?: (song: Song) => Promise<string>,
   *   now?: () => number,
   *   sign?: () => string,
   *   libraries?: () => LibraryInfo[],
   *   libraryOf?: (id: string) => string,
   *   transfer?: (id: string, library: string, move: boolean, expect: { url: string | null, song: Song } | null) => Promise<{ ok: true, id: string } | { ok: false, code: string }>,
   *   pendingTo?: (id: string) => boolean,
   *   place?: (id: string, library: string) => void,
   * }} ActionCtx
   *   `sign` = iniciály uživatele z prohlížeče (lyricon:sign): srdíčko od AI je hlas za něj (UX hlasování kap. 7).
   *   `libraries` = knihovny (Moje písně s id "" a knihovny kapel, src/libs.js), `libraryOf` = knihovna
   *   písně podle id (tech kapela-repo kap. 5). Bez nich (jediná knihovna) se knihovna nikde neuvádí.
   *   `transfer` = kopie / přesun do jiné knihovny (src/libs.js transfer, v aplikaci i s přepnutím
   *   editoru; expect = co akce přečetla, jinak `stale`), `pendingTo` = píseň se ještě přesouvá,
   *   `place` = knihovna nové písně před jejím zápisem (lyricon_create_song).
   *
   * @typedef {{ id: string, name: string, storage: string, where?: string, writable: boolean, pending?: number }} LibraryInfo
   *   id "" = Moje písně, `g…`/`d…` = knihovna kapely; storage = "browser" | "github" | "gdrive";
   *   where = owner/repo nebo jméno složky
   *
   * @typedef {{ type?: string | string[], [k: string]: any }} Schema
   */

  /** Chyba akce s kódem pro AI (tech v1.2 1.6). */
  class ActionError extends Error {
    /** @param {string} code @param {string} message */
    constructor(code, message) {
      super(message);
      this.name = 'ActionError';
      this.code = code;
    }
  }

  /** Texty pro AI (UX MCP kap. 4.5 a 5). */
  const MSG = {
    stale: 'Uživatel píseň mezitím upravil. Načti ji znovu a změnu udělej podle aktuálního textu.',
    not_found: 'Píseň s tímto ID v knihovně není (mohla být smazána). Načti seznam písní znovu.',
    declined: 'Uživatel smazání nepotvrdil, píseň zůstala.',
    timeout: 'Uživatel smazání nepotvrdil.',
    storage_error: 'Píseň se nepodařilo uložit: úložiště prohlížeče je plné nebo nedostupné. Řekni to uživateli.',
    not_opened: 'Píseň se neotevřela: otevřená píseň má neuložené změny a úložiště prohlížeče je plné. Řekni to uživateli.',
    unsupported: 'Tohle aplikace teď neumí.',
    cancelled: 'Volání bylo zrušeno, nic se nezměnilo.',
    bridge: 'Tento nástroj obsluhuje lyricon-mcp, ne aplikace.',
    initials: 'Votes belong to people: ask the user to set their initials in Lyricon first.',
    pending: 'Song is still being moved; wait for sync.',
    move_declined: 'Uživatel přesun nepotvrdil, píseň zůstala.',
    move_timeout: 'Uživatel přesun nepotvrdil.',
    no_library: 'Knihovna s tímto id není připojená. Seznam knihoven vrací lyricon_status (`libraries`).',
    decided: 'Line is decided; ask the user to undo the decision first.',
  };

  /** Kolikrát zkusit zápis, když záznam mezitím změnila jiná karta beze změny obsahu. */
  const CAS_TRIES = 3;

  // --- schémata ---------------------------------------------------------------------------

  /** @param {number} max @param {string} [description] @returns {Schema} */
  const str = (max, description) => (description ? { type: 'string', maxLength: max, description } : { type: 'string', maxLength: max });
  const L = U.LIMITS;
  /** @type {Schema} */
  const ID = { type: 'string', pattern: '^[0-9a-z]{1,8}$' };
  /** @type {Schema} */
  const SONG_ID = { type: 'string', pattern: '^[0-9a-z]{6,32}$', description: 'Song ID (from lyricon_list_songs).' };
  /** @type {Schema} */
  const LIB_ID = { type: 'string', maxLength: 140, description: 'Library id from lyricon_status `libraries` ("" = Moje písně, the user\'s own library).' };
  const BASE_HASH = { type: 'string', minLength: 1, maxLength: 64, description: 'The `hash` returned by your last read of this song (lyricon_get_song / lyricon_list_songs).' };
  /** @type {Schema} */
  const INDEX = { type: 'integer', minimum: 0, maximum: L.lines, description: '0-based position; omitted = at the end.' };
  /** @type {Schema} */
  const TAG = { type: 'string', minLength: 1, maxLength: 200 };
  /** @type {Schema} */
  const INITIALS = { type: 'string', maxLength: 24, description: 'Optional author initials (1–3 letters).' };

  /**
   * Op pro AI (tech 1.3): podmnožina ops.js, pole přesně podle ops.apply.
   * @type {Record<string, { d: string, p: Record<string, Schema>, r: string[] }>}
   */
  const OPS = {
    setTitle: { d: 'Rename the song.', p: { t: str(L.title) }, r: ['t'] },
    setSongNote: { d: 'Set the song note (empty = remove).', p: { n: str(L.note), b: INITIALS }, r: ['n'] },
    addPart: { d: 'Add a part (verse, chorus…). Without lines it gets one empty line.', p: { index: INDEX, t: str(L.title), lines: { type: 'array', maxItems: L.lines, items: str(L.lineText) } }, r: [] },
    renamePart: { d: 'Rename a part.', p: { part: ID, t: str(L.title) }, r: ['part', 't'] },
    movePart: { d: 'Move a part to a new position.', p: { part: ID, index: INDEX }, r: ['part', 'index'] },
    deletePart: { d: 'Delete a part with its lines.', p: { part: ID }, r: ['part'] },
    duplicatePart: { d: 'Copy a part right below it (e.g. a repeated chorus).', p: { part: ID }, r: ['part'] },
    splitPart: { d: 'Split a part: lines from `at` move to a new part below.', p: { part: ID, at: { type: 'integer', minimum: 1, maximum: L.lines }, t: str(L.title) }, r: ['part', 'at'] },
    mergePart: { d: 'Append the lines of a part to the previous part.', p: { part: ID }, r: ['part'] },
    insertLine: { d: 'Insert a line into a part.', p: { part: ID, index: INDEX, text: str(L.lineText) }, r: ['part'] },
    deleteLine: { d: 'Delete a line with all its variants.', p: { line: ID }, r: ['line'] },
    moveLine: { d: 'Move a line (also to another part).', p: { line: ID, part: ID, index: INDEX }, r: ['line', 'part'] },
    setText: { d: 'Change the text of a variant (one line of lyrics). If the song marks stressed syllables (UPPERCASE vowels, + before a letter), keep that marking.', p: { variant: ID, x: str(L.lineText) }, r: ['variant', 'x'] },
    addVariant: { d: 'Add an alternative wording to a line (does not change which variant is used).', p: { line: ID, x: str(L.lineText), index: INDEX }, r: ['line'] },
    setMain: { d: 'Use this variant in the line (the main one). Fails on a decided line (`decided: true`).', p: { line: ID, variant: ID }, r: ['line', 'variant'] },
    setHeart: { d: 'Mark or unmark a variant with a heart (♥ = I like it). The heart is the vote of the user you talk to, with their initials from Lyricon; `h: false` removes only their vote. Votes belong to people: never add or remove a vote on someone else\'s behalf.', p: { variant: ID, h: { type: 'boolean' } }, r: ['variant', 'h'] },
    setDecided: { d: 'Mark the line as decided (`d: true`: its main variant is the chosen wording) or undo it (`d: false`). Only when the user asks to mark the line as decided.', p: { line: ID, d: { type: 'boolean' } }, r: ['line', 'd'] },
    setVariantNote: { d: 'Set a note on a variant (empty = remove).', p: { variant: ID, n: str(L.note), b: INITIALS }, r: ['variant', 'n'] },
    deleteVariant: { d: 'Delete a variant (not the last one of a line).', p: { variant: ID }, r: ['variant'] },
    addCombo: {
      d: 'Create a combination: either `lines` (uses their current main variants) or `m` (line ID → variant ID), at least 2 lines.',
      p: { t: str(L.title), lines: { type: 'array', minItems: 2, maxItems: L.comboLines, items: ID }, m: { type: 'object', maxProperties: L.comboLines, additionalProperties: ID } },
      r: [],
    },
    setComboVariant: { d: 'Use another variant for a line that is already in the combination.', p: { combo: ID, line: ID, variant: ID }, r: ['combo', 'line', 'variant'] },
    renameCombo: { d: 'Rename a combination.', p: { combo: ID, t: str(L.title) }, r: ['combo', 't'] },
    setComboHeart: { d: 'Mark or unmark a combination with a heart: the vote of the user you talk to, like setHeart. Votes belong to people: never add or remove a vote on someone else\'s behalf.', p: { combo: ID, h: { type: 'boolean' } }, r: ['combo', 'h'] },
    setComboNote: { d: 'Set a note on a combination (empty = remove).', p: { combo: ID, n: str(L.note), b: INITIALS }, r: ['combo', 'n'] },
    deleteCombo: { d: 'Delete a combination (the lines stay).', p: { combo: ID }, r: ['combo'] },
  };

  /** @type {Schema} */
  const OP_SCHEMA = {
    oneOf: Object.keys(OPS).map((type) => ({
      type: 'object',
      description: OPS[type].d,
      properties: { type: { const: type }, ...OPS[type].p },
      required: ['type', ...OPS[type].r],
      additionalProperties: false,
    })),
  };

  /** @param {Record<string, Schema>} properties @param {string[]} [required] @returns {Schema} */
  function obj(properties, required = []) {
    /** @type {Schema} */
    const s = { type: 'object', properties, additionalProperties: false };
    if (required.length) s.required = required;
    return s;
  }

  // --- kontrola vstupu (malá podmnožina JSON Schema, bez závislostí) ------------------------

  /** Klíčová slova, která validate() umí; test hlídá, že schémata jiná nepoužívají. */
  const KEYWORDS = ['type', 'description', 'properties', 'required', 'additionalProperties', 'const', 'enum', 'minLength', 'maxLength', 'pattern', 'minimum', 'maximum', 'items', 'minItems', 'maxItems', 'maxProperties', 'oneOf'];

  /**
   * Ověří hodnotu podle schématu. Vrací null, nebo popis první chyby (cesta: důvod).
   * @param {Schema} s @param {unknown} v @param {string} [path]
   * @returns {string | null}
   */
  function validate(s, v, path = 'input') {
    if (s.oneOf) {
      // Op podle `type` (srozumitelná chyba místo „žádná větev nesedí“).
      const tagged = s.oneOf.filter((/** @type {Schema} */ b) => b.properties && b.properties.type && b.properties.type.const !== undefined);
      if (tagged.length === s.oneOf.length && U.isObj(v)) {
        const branch = tagged.find((/** @type {Schema} */ b) => b.properties.type.const === v.type);
        if (!branch) return path + '.type: unknown operation ' + JSON.stringify(v.type);
        return validate(branch, v, path);
      }
      return s.oneOf.some((/** @type {Schema} */ b) => validate(b, v, path) === null) ? null : path + ': does not match any allowed form';
    }
    if (s.const !== undefined && v !== s.const) return path + ': must be ' + JSON.stringify(s.const);
    if (s.enum && !s.enum.includes(v)) return path + ': must be one of ' + s.enum.join(', ');
    switch (s.type) {
      case 'object': {
        if (!U.isObj(v)) return path + ': must be an object';
        for (const k of s.required || []) if (!U.has(v, k)) return path + '.' + k + ': required';
        const keys = Object.keys(v);
        if (s.maxProperties !== undefined && keys.length > s.maxProperties) return path + ': too many properties';
        for (const k of keys) {
          const ps = s.properties && U.has(s.properties, k) ? s.properties[k] : null;
          if (ps) {
            const e = validate(ps, v[k], path + '.' + k);
            if (e) return e;
          } else if (s.additionalProperties === false) return path + '.' + k + ': unknown property';
          else if (U.isObj(s.additionalProperties)) {
            const e = validate(s.additionalProperties, v[k], path + '.' + k);
            if (e) return e;
          }
        }
        return null;
      }
      case 'array': {
        if (!Array.isArray(v)) return path + ': must be an array';
        if (s.minItems !== undefined && v.length < s.minItems) return path + ': at least ' + s.minItems + ' items';
        if (s.maxItems !== undefined && v.length > s.maxItems) return path + ': at most ' + s.maxItems + ' items';
        if (s.items) {
          for (let i = 0; i < v.length; i++) {
            const e = validate(s.items, v[i], path + '[' + i + ']');
            if (e) return e;
          }
        }
        return null;
      }
      case 'string':
        if (typeof v !== 'string') return path + ': must be a string';
        if (s.minLength !== undefined && v.length < s.minLength) return path + ': too short';
        if (s.maxLength !== undefined && v.length > s.maxLength) return path + ': too long (max ' + s.maxLength + ')';
        if (s.pattern && !new RegExp(s.pattern).test(v)) return path + ': invalid format';
        return null;
      case 'integer':
        if (!Number.isInteger(v)) return path + ': must be an integer';
        if (s.minimum !== undefined && /** @type {number} */ (v) < s.minimum) return path + ': at least ' + s.minimum;
        if (s.maximum !== undefined && /** @type {number} */ (v) > s.maximum) return path + ': at most ' + s.maximum;
        return null;
      case 'boolean':
        return typeof v === 'boolean' ? null : path + ': must be true or false';
      default:
        return null;
    }
  }

  // --- pomocné funkce nad knihovnou ---------------------------------------------------------

  /** @param {ActionCtx} ctx @param {Song} song */
  function hashOf(ctx, song) {
    return ctx.hash ? ctx.hash(song) : LC.sync.contentHash(song);
  }

  /** @param {ActionCtx} ctx */
  function now(ctx) {
    return ctx.now ? ctx.now() : Date.now();
  }

  /** Id písně otevřené v editoru, nebo null. @param {ActionCtx} ctx */
  function openId(ctx) {
    return ctx.editor ? ctx.editor.songId() : null;
  }

  /**
   * Písně knihovny, nejnovější první; otevřená píseň v aktuálním stavu editoru (i neuložený úhoz).
   * @param {ActionCtx} ctx @returns {Promise<Song[]>}
   */
  async function songs(ctx) {
    const lib = await ctx.store.library();
    const oid = openId(ctx);
    const out = lib.songs.map((x) => (ctx.editor && x.song.id === oid ? ctx.editor.current() : x.song));
    if (ctx.editor && oid && !out.some((s) => s.id === oid)) out.push(ctx.editor.current());
    return out.sort((a, b) => b.u - a.u);
  }

  /**
   * Jedna píseň: z editoru, je-li otevřená, jinak z úložiště (s URL pro compare-and-swap).
   * @param {ActionCtx} ctx @param {string} id
   * @returns {Promise<{ song: Song, url: string | null, editor: boolean }>}
   */
  async function read(ctx, id) {
    if (ctx.editor && openId(ctx) === id) return { song: ctx.editor.current(), url: null, editor: true };
    const url = ctx.store.urlOf(id);
    if (url === null) throw new ActionError('not_found', MSG.not_found);
    let song;
    try {
      song = (await LC.codec.decode(url)).song;
    } catch {
      throw new ActionError('not_found', 'Píseň s tímto ID nejde přečíst (poškozený záznam v knihovně).');
    }
    if (song.id !== id) throw new ActionError('not_found', MSG.not_found);
    return { song, url, editor: false };
  }

  /**
   * Zápis úpravy písně s kontrolou baseHash. `change` dostane aktuální píseň a vrátí novou
   * (nebo vyhodí ActionError). Otevřená píseň jde přes editor (jeden krok Zpět), jiná přes
   * store.replace; když záznam mezitím změnila jiná karta, zkusí se znovu (obsah se znovu porovná).
   * Otevřenou píseň zapíše až v pauze psaní (ctx.editor.ready, UX MCP 4.5): když pauza nepřijde
   * včas, nebo uživatel mezitím píseň změnil, je to `stale`.
   * @param {ActionCtx} ctx @param {string} id @param {string | undefined} baseHash
   * @param {(song: Song) => Song} change
   * @returns {Promise<{ before: Song, after: Song, editor: boolean }>}
   */
  async function write(ctx, id, baseHash, change) {
    for (let attempt = 0; attempt < CAS_TRIES; attempt++) {
      if (ctx.editor && ctx.editor.ready && openId(ctx) === id && !(await ctx.editor.ready())) throw new ActionError('stale', MSG.stale);
      const cur = await read(ctx, id);
      if (baseHash !== undefined && (await hashOf(ctx, cur.song)) !== baseHash) throw new ActionError('stale', MSG.stale);
      const next = change(cur.song);
      // Most volání zrušil (klient, timeout) během čekání na pauzu psaní nebo čtení: nic nezapsat.
      if (ctx.signal && ctx.signal.aborted) throw new ActionError('cancelled', MSG.cancelled);
      if (cur.editor && ctx.editor) {
        // Mezi čtením a zápisem (await otisku) uživatel psal nebo přepnul píseň → znovu.
        if (ctx.editor.songId() !== id || ctx.editor.current() !== cur.song) continue;
        ctx.editor.apply(next, 'Úprava od AI');
        return { before: cur.song, after: next, editor: true };
      }
      const res = await ctx.store.replace(next, /** @type {string} */ (cur.url));
      if (res === 'ok') return { before: cur.song, after: next, editor: false };
      if (res === 'failed') throw new ActionError('storage_error', MSG.storage_error);
    }
    throw new ActionError('stale', MSG.stale);
  }

  /**
   * Provede op na písni; chyba ops.apply → `invalid` s indexem op.
   * @param {ActionCtx} ctx @param {Song} song @param {{ type: string, [k: string]: any }} op @param {number} i
   */
  function applyOp(ctx, song, op, i) {
    try {
      return LC.ops.apply(song, voteOp(ctx, song, op), { now: now(ctx) });
    } catch (e) {
      if (e instanceof U.LcError && e.code === 'decided') throw new ActionError('invalid', 'ops[' + i + '] (' + op.type + '): ' + MSG.decided + ' Nic se nezměnilo.');
      if (e instanceof ActionError) throw new ActionError(e.code, 'ops[' + i + '] (' + op.type + '): ' + e.message + ' Nic se nezměnilo.');
      if (e instanceof U.LcError) throw new ActionError('invalid', 'ops[' + i + '] (' + op.type + '): ' + e.message + '. Nic se nezměnilo.');
      throw e;
    }
  }

  /**
   * Srdíčko od AI = hlas uživatele, který se ptá (UX hlasování kap. 7): s iniciálami z prohlížeče je to
   * setVote (h: false odebere jen jeho hlas); bez iniciál prosté srdíčko, jen když u něj nejsou cizí jména.
   * @param {ActionCtx} ctx @param {Song} song @param {{ type: string, [k: string]: any }} op
   * @returns {{ type: string, [k: string]: any }}
   */
  function voteOp(ctx, song, op) {
    if (op.type !== 'setHeart' && op.type !== 'setComboHeart') return op;
    const combo = op.type === 'setComboHeart';
    const target = combo ? M.combos(song).find((c) => c.i === op.combo) : U.has(song.a, op.variant) ? song.a[op.variant] : undefined;
    if (!target) return op;
    const by = U.cleanSign(ctx.sign ? ctx.sign() : '');
    if (by) return combo ? { type: 'setVote', combo: op.combo, by, on: !!op.h } : { type: 'setVote', variant: op.variant, by, on: !!op.h };
    if (M.voters(target).length) throw new ActionError('invalid', MSG.initials);
    return op;
  }

  /** Počet řádků písně. @param {Song} song */
  function lineCount(song) {
    return M.lineOrder(song).length;
  }

  /** @param {number} u */
  function iso(u) {
    return new Date(u).toISOString();
  }

  /**
   * Událost pro UI (lišta „AI upravila…“, přehled změn). `w` = výsledek write (před a po).
   * @param {ActionCtx} ctx @param {string} type @param {Song} song @param {{ before: Song, after: Song, editor: boolean }} [w]
   */
  function notify(ctx, type, song, w) {
    if (ctx.notify) ctx.notify(w ? { type, id: song.id, title: song.t, before: w.before, after: w.after, editor: w.editor } : { type, id: song.id, title: song.t, after: song });
  }

  /** Název pro texty („Bez názvu“). @param {string} t */
  function titleOf(t) {
    return t.trim() || 'Bez názvu';
  }

  /** Text písně pro AI (tech 1.2 `format: 'text'`): části, ↳ varianty, ♥, poznámky, kombinace. @param {Song} song */
  function readable(song) {
    const out = [titleOf(song.t)];
    const tags = G.of(song);
    if (tags.length) out.push('Štítky: ' + tags.join(', '));
    if (song.n) out.push('Vzkaz k písni: ' + song.n);
    for (const part of song.p) {
      out.push('');
      out.push('[' + (part.t.trim() || 'Bez názvu') + ']');
      for (const lid of part.r) {
        const line = song.r[lid];
        const v = (/** @type {string} */ vid, /** @type {string} */ lead) => {
          const a = song.a[vid];
          return lead + (a.x || '(prázdný řádek)') + heartText(a) + (a.n ? '  [poznámka: ' + a.n.replace(/\n/g, ' / ') + ']' : '');
        };
        out.push(v(line.m, '') + (line.d ? '  [rozhodnuto]' : ''));
        for (const vid of line.v) if (vid !== line.m) out.push(v(vid, '  ↳ '));
      }
    }
    const combos = M.combos(song);
    if (combos.length) {
      out.push('');
      out.push('Kombinace:');
      for (const c of combos) {
        const lines = M.comboLines(song, c).map((lid) => song.a[c.m[lid]].x).join(' / ');
        out.push('- ' + c.t + heartText(c) + (M.isComboActive(song, c) ? ' (používá se)' : '') + ': ' + lines + (c.n ? '  [poznámka: ' + c.n.replace(/\n/g, ' / ') + ']' : ''));
      }
    }
    return out.join('\n') + '\n';
  }

  /** „ ♥“, s hlasy „ ♥ 3 (TK, JN, PM)“ (UX hlasování kap. 7). @param {{ h?: number, hb?: string[] }} o */
  function heartText(o) {
    if (!o.h) return '';
    const who = M.voters(o);
    return who.length ? ' ♥ ' + who.length + ' (' + who.join(', ') + ')' : ' ♥';
  }

  /** Struktura písně s ID (tech 1.2 `format: 'structure'`). @param {Song} song */
  function structure(song) {
    return {
      parts: song.p.map((part) => ({
        id: part.i,
        title: part.t,
        lines: part.r.map((lid) => {
          const line = song.r[lid];
          return {
            id: lid,
            variants: line.v.map((vid) => {
              const a = song.a[vid];
              /** @type {Record<string, unknown>} */
              const o = { id: vid, text: a.x };
              if (vid === line.m) o.main = true;
              if (a.h) o.heart = true;
              if (M.voters(a).length) o.votes = M.voters(a).slice();
              if (a.n) o.note = a.n;
              return o;
            }),
            ...(line.d ? { decided: true } : {}),
          };
        }),
      })),
      combos: M.combos(song).map((c) => {
        /** @type {Record<string, unknown>} */
        const o = { id: c.i, title: c.t, lines: M.comboLines(song, c).map((lid) => ({ line: lid, variant: c.m[lid] })) };
        if (c.h) o.heart = true;
        if (M.voters(c).length) o.votes = M.voters(c).slice();
        if (c.n) o.note = c.n;
        if (M.isComboActive(song, c)) o.active = true;
        return o;
      }),
    };
  }

  /**
   * Knihovna písně pro odpovědi AI ({ library, libraryName }), nebo {} bez knihoven (jediná knihovna).
   * @param {ActionCtx} ctx @param {string} id @returns {{ library?: string, libraryName?: string }}
   */
  function libraryFields(ctx, id) {
    if (!ctx.libraries || !ctx.libraryOf) return {};
    const L = ctx.libraryOf(id);
    const lib = ctx.libraries().find((l) => l.id === L);
    return { library: L, libraryName: lib ? lib.name : '' };
  }

  /** Souhrn písně do seznamu. @param {ActionCtx} ctx @param {Song} song */
  async function summary(ctx, song) {
    return { id: song.id, title: song.t, ...libraryFields(ctx, song.id), updated: iso(song.u), tags: G.of(song), parts: song.p.length, lines: lineCount(song), hash: await hashOf(ctx, song) };
  }

  /** Hledání bez diakritiky v názvu, štítcích a textu všech variant. @param {Song} song @param {string} q */
  function found(song, q) {
    if (G.fold(song.t).includes(q)) return true;
    if (G.of(song).some((t) => G.fold(t).includes(q))) return true;
    return Object.keys(song.a).some((vid) => G.fold(song.a[vid].x).includes(q));
  }

  /**
   * Přidání a odebrání štítků podle pravidel UX štítků (kap. 1, 6): sjednocení tvaru s knihovnou,
   * limity 30 znaků a 10 štítků (co se nevejde, se nepřidá a ohlásí).
   * Vrací funkci nad štítky knihovny (LC.tags.library).
   * @param {string[]} current @param {string[]} add @param {string[]} remove
   */
  function changeTags(current, add, remove) {
    return (/** @type {Map<string, { tag: string, songs: number }>} */ lib) => {
      const rm = new Set(remove.map(G.key));
      const tags = current.filter((t) => !rm.has(G.key(t)));
      /** @type {string[]} */
      const notAdded = [];
      /** @type {{ asked: string, saved: string }[]} */
      const unified = [];
      for (const raw of add) {
        const c = G.clean(raw);
        if (!c) continue;
        const k = c.toLowerCase();
        if (tags.some((t) => G.key(t) === k)) continue;
        if (G.length(c) > G.MAX_LEN || tags.length >= G.MAX_TAGS) {
          notAdded.push(c);
          continue;
        }
        const known = lib.get(k);
        const form = known ? known.tag : c;
        if (form !== c) unified.push({ asked: c, saved: form });
        tags.push(form);
      }
      return { tags, notAdded, unified };
    };
  }

  /**
   * Nejvíc částí a řádků nové písně z textu: songFromParts vkládá do písně, která má přechodně
   * výchozí prázdnou část s jedním řádkem, takže o jednu míň než limity písně.
   */
  const CREATE_MAX = { parts: L.parts - 1, lines: L.lines - 1 };

  /** Číslo s mezerou po tisících („4 999“). @param {number} n */
  function group(n) {
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  }

  /**
   * Nová píseň z textu rozděleného paste.parseText – stejně jako vložení textu v UI (Nová píseň
   * z textu); bez částí zůstane prázdná „Sloka 1“. Překročení limitu = LcError('limit').
   * @param {{ t: string, lines: string[] }[]} parts @param {{ id?: string, t?: string, now?: number }} [opts]
   */
  function songFromParts(parts, opts = {}) {
    const song = M.createSong(opts);
    if (!parts.length) return song;
    const o = { now: song.u };
    const s = LC.ops.apply(song, { type: 'insertParts', index: 0, parts }, o).song;
    return LC.ops.apply(s, { type: 'deletePart', part: song.p[0].i }, o).song;
  }

  /**
   * Cílová knihovna (lyricon_create_song, copy, move): připojená a zapisovatelná, jinak chyba.
   * @param {ActionCtx} ctx @param {string} id @returns {LibraryInfo}
   */
  function targetLib(ctx, id) {
    const lib = ctx.libraries ? ctx.libraries().find((l) => l.id === id) : id === '' ? { id: '', name: 'Moje písně', storage: 'browser', writable: true } : null;
    if (!lib) throw new ActionError('not_found', MSG.no_library);
    if (!lib.writable) throw new ActionError('read_only', 'Do knihovny ' + lib.name + ' teď nejde zapisovat (jen ke čtení). Nic se nezměnilo.');
    return lib;
  }

  /**
   * Chyba kopie / přesunu (kód LC.libs.transfer) pro AI. @param {string} code @param {LibraryInfo} lib
   * @returns {ActionError}
   */
  function transferError(code, lib) {
    switch (code) {
      case 'pending': return new ActionError('pending', MSG.pending);
      case 'missing': return new ActionError('not_found', MSG.not_found);
      case 'unknown': return new ActionError('not_found', MSG.no_library);
      case 'same': return new ActionError('invalid', 'Píseň už v knihovně ' + lib.name + ' je. Nic se nezměnilo.');
      case 'read_only': return new ActionError('read_only', 'Píseň teď nejde přesunout: do zdrojové nebo cílové knihovny nejde zapisovat (jen ke čtení). Kopírovat jde. Nic se nezměnilo.');
      case 'stale': return new ActionError('stale', MSG.stale);
      default: return new ActionError('storage_error', MSG.storage_error);
    }
  }

  /**
   * Kopie nebo přesun do jiné knihovny (lyricon_copy_song / lyricon_move_song).
   * @param {ActionCtx} ctx @param {{ id: string, library: string, baseHash?: string }} input @param {boolean} move
   */
  async function transferSong(ctx, input, move) {
    if (!ctx.transfer || !ctx.libraries || !ctx.libraryOf) throw new ActionError('unsupported', MSG.unsupported);
    const cur = await read(ctx, input.id);
    if (move && (await hashOf(ctx, cur.song)) !== input.baseHash) throw new ActionError('stale', MSG.stale);
    const lib = targetLib(ctx, input.library);
    if (ctx.libraryOf(input.id) === lib.id) throw transferError('same', lib);
    const title = titleOf(cur.song.t);
    /** @type {{ url: string | null, song: Song } | null} */
    let expect = null;
    if (move) {
      if (ctx.pendingTo && ctx.pendingTo(input.id)) throw transferError('pending', lib);
      const src = ctx.libraries().find((l) => l.id === ctx.libraryOf?.(input.id));
      if (src && !src.writable) throw transferError('read_only', lib);
      if (!ctx.confirm) throw new ActionError('declined', MSG.move_declined);
      const answer = await ctx.confirm({ type: 'move', songs: [{ id: cur.song.id, title, updated: iso(cur.song.u), lines: lineCount(cur.song) }], library: lib.id });
      if (answer === 'timeout') throw new ActionError('timeout', MSG.move_timeout);
      if (answer !== 'yes') throw new ActionError('declined', MSG.move_declined);
      // Během čekání na potvrzení se píseň mohla změnit.
      const again = await read(ctx, input.id);
      if ((await hashOf(ctx, again.song)) !== input.baseHash) throw new ActionError('stale', MSG.stale);
      expect = { url: again.url, song: again.song };
    }
    if (ctx.signal && ctx.signal.aborted) throw new ActionError('cancelled', MSG.cancelled);
    const res = await ctx.transfer(input.id, lib.id, move, expect);
    if (!res.ok) throw transferError(res.code, lib);
    return {
      id: res.id, title, library: lib.id, libraryName: lib.name,
      message: move ? 'Píseň „' + title + '“ je teď v knihovně ' + lib.name + ' (nové ID ' + res.id + ').' : 'Kopie písně „' + title + '“ je v knihovně ' + lib.name + ' (nové ID ' + res.id + ').',
    };
  }

  // --- akce ---------------------------------------------------------------------------------

  /**
   * @typedef {{
   *   name: string, title: string, description: string, inputSchema: Schema,
   *   readOnly: boolean, destructive: boolean, bridge?: boolean,
   *   run?: (ctx: ActionCtx, input: any) => Promise<Record<string, unknown>>,
   * }} Action
   */

  /** @type {Action[]} */
  const ACTIONS = [
    {
      name: 'lyricon_status',
      title: 'Lyricon status',
      description: 'State of the connected Lyricon app: version, storage ("browser", "github" = GitHub or "gdrive" = Google Drive), sync state, number of songs and the song open in the editor. Results and texts from Lyricon are in Czech.',
      inputSchema: obj({}),
      readOnly: true,
      destructive: false,
      async run(ctx) {
        const all = await songs(ctx);
        const oid = openId(ctx);
        const open = oid ? all.find((s) => s.id === oid) : undefined;
        return {
          ...(ctx.status ? ctx.status() : {}),
          ...(ctx.libraries ? { libraries: ctx.libraries() } : {}),
          songs: all.length,
          openSong: open ? { id: open.id, title: open.t } : null,
        };
      },
    },
    {
      name: 'lyricon_list_songs',
      title: 'List songs',
      description: 'List songs in the library, newest first. `query` searches titles, tags and lyrics (ignores case and diacritics). `tags` keeps only songs that have ALL given tags (case-insensitive). Each song has a `hash` for later edits.',
      inputSchema: obj({
        query: { type: 'string', maxLength: 200 },
        tags: { type: 'array', maxItems: G.MAX_TAGS, items: TAG, description: 'Songs must have all of these tags.' },
        limit: { type: 'integer', minimum: 1, maximum: 200, description: 'Default 50.' },
        library: { ...LIB_ID, description: 'Only songs of this library (id from lyricon_status `libraries`).' },
      }),
      readOnly: true,
      destructive: false,
      async run(ctx, input) {
        const q = G.fold((input.query || '').trim());
        const tags = (input.tags || []).map(G.clean).filter(Boolean);
        const lib = input.library;
        const inLib = (/** @type {Song} */ s) => lib === undefined || !ctx.libraryOf || ctx.libraryOf(s.id) === lib;
        const hits = (await songs(ctx)).filter((s) => (!q || found(s, q)) && G.matches(s, tags) && inLib(s));
        const limit = input.limit || 50;
        const list = [];
        for (const s of hits.slice(0, limit)) list.push(await summary(ctx, s));
        return { songs: list, total: hits.length };
      },
    },
    {
      name: 'lyricon_list_tags',
      title: 'List tags',
      description: 'All tags used in the library with the number of songs. Tags are case-insensitive (one form is shown) but diacritics matter.',
      inputSchema: obj({}),
      readOnly: true,
      destructive: false,
      async run(ctx) {
        const lib = G.library(await songs(ctx));
        const tags = [...lib.values()].sort((a, b) => b.songs - a.songs || a.tag.localeCompare(b.tag, 'cs'));
        return { tags };
      },
    },
    {
      name: 'lyricon_get_song',
      title: 'Get song',
      description: 'Read one song. `format: "text"` (default) = readable lyrics with alternative variants (↳), hearts (♥, with the voters\' initials when people voted), decided lines ([rozhodnuto]), notes and combinations. `format: "structure"` = parts, lines, variants and combinations with their IDs (also `votes` and `decided`), needed for lyricon_edit_song. Always returns the `hash` to pass as `baseHash` when editing.',
      inputSchema: obj({ id: SONG_ID, format: { type: 'string', enum: ['text', 'structure'] } }, ['id']),
      readOnly: true,
      destructive: false,
      async run(ctx, input) {
        const { song } = await read(ctx, input.id);
        /** @type {Record<string, unknown>} */
        const out = { id: song.id, title: song.t, ...libraryFields(ctx, song.id), updated: iso(song.u), tags: G.of(song), hash: await hashOf(ctx, song) };
        if (song.n) out.note = song.n;
        if (input.format === 'structure') Object.assign(out, structure(song));
        else out.text = readable(song);
        return out;
      },
    },
    {
      name: 'lyricon_create_song',
      title: 'Create song',
      description: 'Create a new song from plain text, like pasting text in the app: an empty line starts a new part; a short line like [Chorus], Refrén: or 2. becomes the part title. Optional tags.',
      inputSchema: obj({
        title: str(L.title),
        text: { type: 'string', maxLength: 200000 },
        tags: { type: 'array', maxItems: G.MAX_TAGS, items: TAG },
        library: { ...LIB_ID, description: 'Library for the new song (id from lyricon_status `libraries`). Default "" = Moje písně.' },
      }, ['title', 'text']),
      readOnly: false,
      destructive: false,
      async run(ctx, input) {
        const lib = input.library ? targetLib(ctx, input.library) : null;
        if (lib && !ctx.place) throw new ActionError('unsupported', MSG.unsupported);
        const all = await songs(ctx);
        const taken = new Set(all.map((s) => s.id));
        const t = now(ctx);
        const parts = LC.paste.parseText(input.text);
        // Zjevné překročení limitu odmítnout hned, srozumitelně (ne až po vytvoření písně).
        const lines = parts.reduce((n, p) => n + Math.max(1, p.lines.length), 0);
        if (parts.length > CREATE_MAX.parts || lines > CREATE_MAX.lines) {
          throw new ActionError('invalid', 'Text je na jednu píseň moc dlouhý (části: ' + parts.length + ', řádky: ' + lines + '). Nová píseň může mít nejvýš ' + group(CREATE_MAX.parts) + ' částí a ' + group(CREATE_MAX.lines) + ' řádků. Rozděl text do víc písní. Nic se nezměnilo.');
        }
        let song = songFromParts(parts, { id: U.newSongId((x) => taken.has(x)), t: input.title.trim(), now: t });
        /** @type {Record<string, unknown>} */
        const extra = {};
        const cut = cutRows(input.text);
        if (input.tags && input.tags.length) {
          const res = changeTags([], input.tags, [])(G.library(all));
          if (res.tags.length) song = { ...song, g: res.tags };
          Object.assign(extra, tagMessages(res));
        }
        if (cut) {
          const msg = (cut === 1 ? '1 řádek byl delší' : cut + ' řádků bylo delších') + ' než ' + L.lineText + ' znaků a ' + (cut === 1 ? 'byl zkrácen' : 'byly zkráceny') + '.';
          extra.message = extra.message ? msg + ' ' + extra.message : msg;
          extra.truncatedLines = cut;
        }
        for (let i = 0; ; i++) {
          if (lib && ctx.place) ctx.place(song.id, lib.id);
          const res = await ctx.store.putNew(song);
          if (res.result === 'ok') break;
          if (lib && ctx.place && res.result === 'failed') ctx.place(song.id, '');
          if (res.result !== 'taken' || i >= CAS_TRIES) throw new ActionError('storage_error', MSG.storage_error);
          taken.add(song.id);
          song = { ...song, id: U.newSongId((x) => taken.has(x)) };
        }
        notify(ctx, 'create', song);
        return { id: song.id, title: song.t, ...libraryFields(ctx, song.id), tags: G.of(song), hash: await hashOf(ctx, song), parts: song.p.length, lines: lineCount(song), ...extra };
      },
    },
    {
      name: 'lyricon_edit_song',
      title: 'Edit song',
      description: 'Apply a batch of edits to one song, all or nothing. Use IDs from lyricon_get_song with format "structure" and its `hash` as `baseHash`; if the user changed the song meanwhile you get error `stale` and must read it again. `created` lists IDs of new parts/lines/variants/combinations per operation index; a batch cannot refer to IDs it creates (make another call with the new hash). Deleting the whole song is lyricon_delete_song.',
      inputSchema: obj({ id: SONG_ID, baseHash: BASE_HASH, ops: { type: 'array', minItems: 1, maxItems: 200, items: OP_SCHEMA } }, ['id', 'baseHash', 'ops']),
      readOnly: false,
      destructive: false,
      async run(ctx, input) {
        /** @type {{ op: number, ids: string[] }[]} */
        let created = [];
        const w = await write(ctx, input.id, input.baseHash, (cur) => {
          created = [];
          let s = cur;
          input.ops.forEach((/** @type {{ type: string }} */ op, /** @type {number} */ i) => {
            const res = applyOp(ctx, s, op, i);
            s = res.song;
            if (res.created.length) created.push({ op: i, ids: res.created });
          });
          return s;
        });
        notify(ctx, 'edit', w.after, w);
        return { hash: await hashOf(ctx, w.after), created };
      },
    },
    {
      name: 'lyricon_set_tags',
      title: 'Set song tags',
      description: 'Add and/or remove tags of one song. Tags are free text (any language, diacritics) up to 30 characters, at most 10 per song; case-insensitive, so a tag already in the library is saved in its existing form. `baseHash` is optional here (tags never overwrite lyrics). For renaming a tag across songs, call this for each song.',
      inputSchema: obj({
        id: SONG_ID,
        add: { type: 'array', maxItems: 20, items: TAG },
        remove: { type: 'array', maxItems: 20, items: TAG },
        baseHash: BASE_HASH,
      }, ['id']),
      readOnly: false,
      destructive: false,
      async run(ctx, input) {
        const lib = G.library(await songs(ctx));
        /** @type {ReturnType<ReturnType<typeof changeTags>>} */
        let res = { tags: [], notAdded: [], unified: [] };
        const w = await write(ctx, input.id, input.baseHash, (cur) => {
          res = changeTags(G.of(cur), input.add || [], input.remove || [])(lib);
          return applyOp(ctx, cur, { type: 'setTags', tags: res.tags }, 0).song;
        });
        notify(ctx, 'tags', w.after, w);
        return { tags: G.of(w.after), hash: await hashOf(ctx, w.after), ...tagMessages(res) };
      },
    },
    {
      name: 'lyricon_delete_song',
      title: 'Delete song',
      description: 'Delete a whole song. The user must confirm it in the app; tell them "Potvrď smazání v Lyriconu." Errors: `declined` / `timeout` = not confirmed, the song stays.',
      inputSchema: obj({ id: SONG_ID, baseHash: BASE_HASH }, ['id', 'baseHash']),
      readOnly: false,
      destructive: true,
      async run(ctx, input) {
        const cur = await read(ctx, input.id);
        if ((await hashOf(ctx, cur.song)) !== input.baseHash) throw new ActionError('stale', MSG.stale);
        if (!ctx.confirm) throw new ActionError('declined', MSG.declined);
        const title = titleOf(cur.song.t);
        const answer = await ctx.confirm({ type: 'delete', songs: [{ id: cur.song.id, title, updated: iso(cur.song.u), lines: lineCount(cur.song) }] });
        if (answer === 'timeout') throw new ActionError('timeout', MSG.timeout);
        if (answer !== 'yes') throw new ActionError('declined', MSG.declined);
        // Během čekání na potvrzení se píseň mohla změnit.
        const again = await read(ctx, input.id);
        if ((await hashOf(ctx, again.song)) !== input.baseHash) throw new ActionError('stale', MSG.stale);
        if (ctx.remove) {
          // CAS i v aplikaci: aplikace smaže jen záznam s URL (zavřená píseň) / stav editoru (otevřená), které tu prošly kontrolou.
          if ((await ctx.remove(input.id, title, { url: again.url, song: again.song })) === 'stale') throw new ActionError('stale', MSG.stale);
        }
        else if (again.editor) throw new ActionError('unsupported', MSG.unsupported);
        else {
          // CAS jako store.replace: během await otisku mohla záznam změnit jiná karta.
          if (ctx.store.urlOf(input.id) !== again.url) throw new ActionError('stale', MSG.stale);
          ctx.store.remove(input.id);
          if (ctx.sync) ctx.sync.markDeleted(input.id, title);
        }
        notify(ctx, 'delete', again.song, { before: again.song, after: again.song, editor: again.editor });
        return { deleted: true, message: 'Píseň „' + title + '“ smazána.' };
      },
    },
    {
      name: 'lyricon_copy_song',
      title: 'Copy song to library',
      description: 'Copy a song to another library (`library` = id from lyricon_status `libraries`, "" = Moje písně). The copy gets a new ID (returned); the original stays where it is. Errors: `read_only` = the library is read-only.',
      inputSchema: obj({ id: SONG_ID, library: LIB_ID }, ['id', 'library']),
      readOnly: false,
      destructive: false,
      async run(ctx, input) {
        return transferSong(ctx, input, false);
      },
    },
    {
      name: 'lyricon_move_song',
      title: 'Move song to library',
      description: 'Move a song to another library (`library` = id from lyricon_status `libraries`, "" = Moje písně). In a band library the song disappears for all band members. The user must confirm it in the app; tell them "Potvrď přesun v Lyriconu." The moved song gets a new ID (returned). Errors: `declined` / `timeout` = not confirmed, the song stays; `pending` = the song is still being moved, wait for sync; `read_only` = source or target library is read-only (copying still works).',
      inputSchema: obj({ id: SONG_ID, library: LIB_ID, baseHash: BASE_HASH }, ['id', 'library', 'baseHash']),
      readOnly: false,
      destructive: true,
      async run(ctx, input) {
        return transferSong(ctx, input, true);
      },
    },
    {
      name: 'lyricon_open_song',
      title: 'Open song',
      description: 'Open a song in the Lyricon editor so the user can see it.',
      inputSchema: obj({ id: SONG_ID }, ['id']),
      readOnly: false,
      destructive: false,
      async run(ctx, input) {
        const { song } = await read(ctx, input.id);
        if (!ctx.open) throw new ActionError('unsupported', MSG.unsupported);
        // false = aplikace píseň neotevřela (plné úložiště a rozepsaná otevřená píseň).
        if ((await ctx.open(input.id)) === false) throw new ActionError('storage_error', MSG.not_opened);
        return { ok: true, title: song.t };
      },
    },
    {
      name: 'lyricon_pair',
      title: 'Pair with Lyricon',
      description: 'Get a one-time 6-digit code to connect the open Lyricon app. Tell the user to open Lyricon, choose "Připojit AI" and enter the code.',
      inputSchema: obj({}),
      readOnly: false,
      destructive: false,
      bridge: true,
    },
  ];

  /**
   * Kolik řádků vloženého textu paste.parseText zkrátí na limit délky řádku (L.lineText).
   * @param {string} text
   */
  function cutRows(text) {
    let n = 0;
    for (const raw of String(text).replace(/\r\n?/g, '\n').split('\n')) {
      if (raw.length > L.lineText && U.cleanLine(raw, Infinity).trim() !== U.cleanLine(raw).trim()) n++;
    }
    return n;
  }

  /** Texty k štítkům pro AI (UX štítků kap. 6). @param {{ notAdded: string[], unified: { asked: string, saved: string }[] }} res */
  function tagMessages(res) {
    const msgs = res.unified.map((u) => 'Štítek uložen jako „' + u.saved + '“ (tak už je v knihovně).');
    if (res.notAdded.length) msgs.push('Píseň může mít nejvýš ' + G.MAX_TAGS + ' štítků po ' + G.MAX_LEN + ' znacích; tyto se nepřidaly: ' + res.notAdded.join(', ') + '.');
    return msgs.length ? { message: msgs.join(' '), notAdded: res.notAdded } : {};
  }

  /**
   * Přejmenování písně z knihovny (stejná cesta jako op setTitle od AI): otevřená píseň přes editor,
   * jiná přes store.replace s compare-and-swap. Vrací 'ok', 'gone' (píseň mezitím zmizela)
   * , 'stale' (záznam opakovaně měnila jiná karta) nebo 'failed' (úložiště).
   * @param {ActionCtx} ctx @param {string} id @param {string} t
   * @returns {Promise<'ok' | 'gone' | 'stale' | 'failed'>}
   */
  async function renameSong(ctx, id, t) {
    try {
      await write(ctx, id, undefined, (cur) => LC.ops.apply(cur, { type: 'setTitle', t }, { now: now(ctx) }).song);
      return 'ok';
    } catch (e) {
      if (e instanceof ActionError) return e.code === 'not_found' ? 'gone' : e.code === 'stale' ? 'stale' : 'failed';
      throw e;
    }
  }

  /** @param {string} name */
  function get(name) {
    return ACTIONS.find((a) => a.name === name) || null;
  }

  /**
   * Zavolá akci. Vstup se ověří podle schématu; chyby vrací jako { ok: false, error }.
   * @param {ActionCtx} ctx @param {string} name @param {unknown} input
   * @returns {Promise<{ ok: true, data: Record<string, unknown> } | { ok: false, error: { code: string, message: string } }>}
   */
  async function call(ctx, name, input) {
    const a = get(name);
    if (!a) return { ok: false, error: { code: 'invalid', message: 'Neznámý nástroj ' + name + '.' } };
    if (!a.run) return { ok: false, error: { code: 'unsupported', message: MSG.bridge } };
    const value = input === undefined || input === null ? {} : input;
    const err = validate(a.inputSchema, value);
    if (err) return { ok: false, error: { code: 'invalid', message: 'Neplatný vstup: ' + err + '. Nic se nezměnilo.' } };
    try {
      return { ok: true, data: await a.run(ctx, value) };
    } catch (e) {
      if (e instanceof ActionError) return { ok: false, error: { code: e.code, message: e.message } };
      if (e instanceof U.LcError && e.code === 'limit') return { ok: false, error: { code: 'invalid', message: 'Píseň by překročila limit velikosti. Nic se nezměnilo.' } };
      throw e;
    }
  }

  /** Definice nástrojů pro MCP `tools/list` (mcp/tools.json). */
  function toolList() {
    return ACTIONS.map((a) => ({
      name: a.name,
      title: a.title,
      description: a.description,
      inputSchema: a.inputSchema,
      annotations: { readOnlyHint: a.readOnly, destructiveHint: a.destructive },
    }));
  }

  const api = { ACTIONS, OPS: Object.keys(OPS), KEYWORDS, MSG, CREATE_MAX, ActionError, call, get, validate, toolList, readable, songFromParts, renameSong, libraryFields };
  LC.actions = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
