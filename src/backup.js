// @ts-check
// Záloha celé knihovny do souboru a obnovení se sloučením (tech v1.1 kap. 6, UX kap. 7).
//  - Soubor `.lyricon-knihovna`: čitelný JSON {"format":"lyricon-library","v":1,"exported":<ms>,"songs":[…]},
//    písně v kanonickém tvaru bez `ui` (stav konkrétního prohlížeče). Token ani nastavení nic nenese.
//  - Druh souboru se pozná podle pole `format`, ne podle přípony: decodeAny() přijme soubor s písní
//    (`lyricon`) i zálohu knihovny (`lyricon-library`), takže oba vstupy (Vložit odkaz nebo soubor,
//    Obnovit ze zálohy…) berou oba druhy.
//  - Obnovení nic nemaže ani nepřepisuje: stejná píseň → přeskočit, nová → přidat (se stejným id),
//    jiný obsah se stejným id → kopie (nové id, `o` = původní, název „… (ze zálohy 26. 12.)“).
//    Poškozená píseň v záloze zbytek nezastaví, jen se započítá.
// Čistá logika bez DOM, testuje se v Node; zápis plánu dělá write() přes store.putNew() (nikdy nepřepíše
// klíč, který mezitím obsadila jiná karta).
(function (LC) {
  'use strict';
  const U = LC.util;
  const C = LC.canon;

  const FORMAT = 'lyricon-library';
  const EXT = '.lyricon-knihovna';
  /** Limit souboru zálohy (tech kap. 6); každá píseň zvlášť má limity v1 (jsonBytes). */
  const MAX_BYTES = 20 * 1024 * 1024;
  const SUFFIX_RE = / \(ze zálohy \d{1,2}\. \d{1,2}\.\)$/;

  /**
   * Text souboru zálohy. Písně nejnovější první, jedna píseň = jeden řádek pole (čitelný diff,
   * malý soubor).
   * @param {Song[]} songs @param {number} [now]
   */
  function encodeLibrary(songs, now = Date.now()) {
    const list = songs.slice().sort((a, b) => b.u - a.u).map((s) => JSON.stringify(C.canonical(s, { omit: ['ui'] })));
    const head = JSON.stringify({ format: FORMAT, v: U.FORMAT_VERSION, exported: now });
    return head.slice(0, -1) + ',"songs":[' + (list.length ? '\n' + list.join(',\n') + '\n' : '') + ']}\n';
  }

  /** Jméno souboru zálohy podle místního data. @param {number} [now] */
  function fileName(now = Date.now()) {
    const d = new Date(now);
    const p = (/** @type {number} */ n) => String(n).padStart(2, '0');
    return 'lyricon-zaloha-knihovny-' + d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + EXT;
  }

  /**
   * Přečte zálohu knihovny (nedůvěryhodný vstup). Selže s LcError (bad-backup = má format
   * lyricon-library, ale je poškozená; newer-version, too-large); jednotlivé poškozené písně jen spočítá do `broken`.
   * @param {unknown} obj rozparsovaný JSON s format === 'lyricon-library'
   * @param {{ steps?: Record<number, (o: any) => any>, current?: number }} [migrateOpts] (pro testy)
   * @returns {{ exported: number | null, songs: Song[], broken: number }}
   */
  function readLibrary(obj, migrateOpts) {
    if (!U.isObj(obj) || obj.format !== FORMAT || !Number.isInteger(obj.v) || obj.v < 1) throw new U.LcError('bad-backup', 'tohle není platná záloha knihovny Lyricon');
    const current = (migrateOpts && migrateOpts.current) || U.FORMAT_VERSION;
    if (obj.v > current) throw new U.LcError('newer-version', 'záloha je z novější verze aplikace');
    if (!Array.isArray(obj.songs)) throw new U.LcError('bad-backup', 'v záloze chybí seznam písní');
    // Datum zálohy jen tehdy, když z něj jde udělat platné datum (1e20 → „NaN. NaN.“).
    const exported = typeof obj.exported === 'number' && obj.exported > 0 && Number.isFinite(new Date(obj.exported).getTime()) ? obj.exported : null;
    /** @type {Song[]} */
    const songs = [];
    let broken = 0;
    const enc = new TextEncoder();
    for (const raw of obj.songs) {
      try {
        if (!U.isObj(raw)) throw new U.LcError('invalid');
        if (enc.encode(JSON.stringify(raw)).length > U.LIMITS.jsonBytes) throw new U.LcError('too-large');
        const song = LC.validate.validateSong(LC.migrate.migrate(raw, obj.v, migrateOpts)).song;
        delete song.ui;
        songs.push(song);
      } catch {
        broken++;
      }
    }
    return { exported, songs, broken };
  }

  /**
   * Soubor s písní i záloha knihovny podle pole `format`. Úplně cizí soubor = LcError('not-ours').
   * @param {string} text
   * @param {{ steps?: Record<number, (o: any) => any>, current?: number }} [migrateOpts]
   * @returns {{ kind: 'song', decoded: ReturnType<typeof LC.codec.decodeFile> } | { kind: 'library', exported: number | null, songs: Song[], broken: number }}
   */
  function decodeAny(text, migrateOpts) {
    if (typeof text !== 'string') throw new U.LcError('not-ours', 'soubor není text');
    if (text.length > MAX_BYTES) throw new U.LcError('too-large', 'soubor je příliš velký');
    let obj;
    try {
      obj = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
    } catch {
      throw new U.LcError('not-ours', 'soubor není JSON');
    }
    if (U.isObj(obj) && obj.format === FORMAT) return { kind: 'library', ...readLibrary(obj, migrateOpts) };
    if (U.isObj(obj) && obj.format === 'lyricon') {
      if (text.length > U.LIMITS.fileBytes) throw new U.LcError('too-large', 'soubor je příliš velký');
      return { kind: 'song', decoded: LC.codec.decodeFile(text, migrateOpts) };
    }
    throw new U.LcError('not-ours', 'tohle není záloha ani soubor s písní Lyricon');
  }

  /** Název kopie při obnovení. @param {string} t @param {number} ms */
  function copyTitle(t, ms) {
    const suffix = ' (ze zálohy ' + U.shortDate(ms) + ')';
    return U.cutChars(t || 'Bez názvu', U.LIMITS.title - suffix.length) + suffix;
  }

  /**
   * Název kopie ze zálohy pro knihovnu (UX kontrola kroku 1, P3): přípona „(ze zálohy 26. 12.)“
   * by se v úzké knihovně usekla, proto se ukáže jako štítek pod názvem. Jiný název = null.
   * @param {string} t @returns {{ base: string, label: string } | null}
   */
  function splitTitle(t) {
    const m = SUFFIX_RE.exec(t);
    if (!m || m.index === 0) return null;
    return { base: t.slice(0, m.index), label: m[0].trim().slice(1, -1) };
  }

  /**
   * Je uložená píseň `s` stejná jako píseň `inc` ze zálohy? Stejná píseň, její kopie z odkazu
   * (importer.sameSong) nebo kopie z dřívějšího obnovení téže zálohy.
   * @param {Song} s @param {Song} inc @param {string} key contentKey(inc)
   */
  function same(s, inc, key) {
    if (LC.importer.sameSong(s, inc, key)) return true;
    if (s.o !== inc.id) return false;
    const m = SUFFIX_RE.exec(s.t);
    if (!m) return false;
    const base = s.t.slice(0, m.index);
    const t = inc.t;
    return (base === t || base === U.cutChars(t || 'Bez názvu', U.LIMITS.title - m[0].length)) && C.contentKey(s) === key;
  }

  /**
   * Sloučení zálohy do knihovny. Nic nezapisuje, vrací jen písně k přidání.
   * @param {Song[]} library písně v knihovně
   * @param {Song[]} incoming písně ze zálohy (validované)
   * @param {{ now?: number, rng?: () => number, reserved?: string[] }} [opts] now = datum do názvu
   *   kopie; reserved = id, která se nesmí použít (poškozené záznamy v úložišti – nepřepsat je)
   * @returns {{ add: Song[], same: number, copies: number, copyIds: string[] }}
   */
  function merge(library, incoming, opts = {}) {
    const now = opts.now === undefined ? Date.now() : opts.now;
    const all = library.slice();
    const taken = new Set([...all.map((s) => s.id), ...(opts.reserved || [])]);
    /** @type {string[]} */
    const copyIds = [];
    /** @type {Song[]} */
    const add = [];
    let sameN = 0;
    let copies = 0;
    for (const inc of incoming) {
      const key = C.contentKey(inc);
      if (all.some((s) => same(s, inc, key))) {
        sameN++;
        continue;
      }
      /** @type {Song} */
      let song;
      if (!taken.has(inc.id)) song = { ...inc };
      else {
        const id = U.newSongId((x) => taken.has(x), opts.rng);
        song = { ...inc, id, o: inc.id, t: copyTitle(inc.t, now) };
        copies++;
        copyIds.push(id);
      }
      delete song.ui;
      taken.add(song.id);
      all.push(song);
      add.push(song);
    }
    return { add, same: sameN, copies, copyIds };
  }

  /**
   * Zapíše plán sloučení (merge) přes `putNew`, které nikdy nepřepíše obsazený klíč. Když se
   * id mezitím obsadilo (jiná karta uložila píseň se stejným id, než obnovení doběhlo), porovná
   * píseň znovu s tou, která tam teď je: stejná = započítat jako stejnou, jiná = kopie s novým id
   * (taky přes putNew). Po prvním nezdaru zápisu (plné úložiště) skončí, zbytek = failed.
   * @param {{ add: Song[], copyIds: string[] }} plan výsledek merge()
   * @param {{
   *   putNew: (s: Song) => Promise<{ result: 'ok' | 'taken' | 'failed' }>,
   *   read: (id: string) => Promise<Song | null>,
   *   now?: number, rng?: () => number,
   * }} io read = píseň, která je pod id v úložišti teď (null = chybí nebo je poškozená)
   * @returns {Promise<{ added: number, same: number, copies: number, failed: number }>}
   *   same = jen písně, které se ukázaly stejné až při zápisu
   */
  async function write(plan, io) {
    const now = io.now === undefined ? Date.now() : io.now;
    const copyIds = new Set(plan.copyIds);
    const out = { added: 0, same: 0, copies: 0, failed: 0 };
    for (let i = 0; i < plan.add.length; i++) {
      let song = plan.add[i];
      let copy = copyIds.has(song.id);
      let res = await io.putNew(song);
      if (res.result === 'taken' && !copy) {
        const there = await io.read(song.id);
        if (there && same(there, song, C.contentKey(song))) {
          out.same++;
          continue;
        }
      }
      // Obsazené id: kopie s novým id (náhodné id se může taky trefit do obsazeného, zkusit znovu).
      for (let tries = 0; res.result === 'taken' && tries < 20; tries++) {
        const id = U.newSongId(undefined, io.rng);
        song = copy ? { ...song, id } : { ...song, id, o: song.id, t: copyTitle(song.t, now) };
        copy = true;
        res = await io.putNew(song);
      }
      if (res.result !== 'ok') {
        out.failed = plan.add.length - i;
        break;
      }
      if (copy) out.copies++;
      else out.added++;
    }
    return out;
  }

  /** Tvar podle počtu: 1 / 2–4 / 0 a 5+. @param {number} n @param {[string, string, string]} f */
  function pick(n, f) {
    return n === 1 ? f[0] : n >= 2 && n <= 4 ? f[1] : f[2];
  }

  /**
   * Výsledek obnovení pro lištu (UX 7.2): „Obnoveno: přidáno 12 písní, 2 už v knihovně byly.“
   * @param {{ added: number, same: number, copies: number, broken: number, failed: number }} r
   *   added = přidané nové písně (bez kopií), copies = přidané kopie
   */
  function summary(r) {
    const parts = [];
    if (r.added) parts.push(pick(r.added, ['přidána', 'přidány', 'přidáno']) + ' ' + r.added + ' ' + pick(r.added, ['píseň', 'písně', 'písní']));
    if (r.same) parts.push(r.same + ' ' + pick(r.same, ['už v knihovně byla', 'už v knihovně byly', 'už v knihovně bylo']));
    if (r.copies) parts.push(r.copies + ' ' + pick(r.copies, ['se lišila – máš obě verze', 'se lišily – máš obě verze', 'se lišilo – máš obě verze']));
    if (r.broken) parts.push(r.broken + ' ' + pick(r.broken, ['byla v záloze poškozená', 'byly v záloze poškozené', 'bylo v záloze poškozených']));
    if (!r.added && !r.copies && !r.failed) parts.unshift('nic nového');
    let text = 'Obnoveno: ' + parts.join(', ') + '.';
    if (r.failed) text += ' ' + r.failed + ' ' + pick(r.failed, ['píseň se nevešla', 'písně se nevešly', 'písní se nevešlo']) + ' – úložiště prohlížeče je plné.';
    return text;
  }

  const api = { FORMAT, EXT, MAX_BYTES, encodeLibrary, fileName, readLibrary, decodeAny, merge, write, summary, copyTitle, splitTitle, same };
  LC.backup = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
