// @ts-check
// Knihovny: Moje písně + knihovny kapel (tech kapela-repo kap. 2, 3). Čistá logika nad localStorage,
// bez DOM a bez sítě; na úložišti závisí jen providerFor.
//  - Knihovna = `L`: "" = Moje písně (dnešní úložiště: jen prohlížeč, GitHub, nebo Disk), knihovna
//    kapely má id podle úložiště, stálé i po přejmenování: `g<id repa>` (GitHub) nebo `d<id složky>`
//    (Google Disk). Stejné repo nebo složku lze připojit jen jednou a nesmí to být úložiště Mých písní.
//  - `lyricon:libs` = seznam knihoven kapel (pořadí = pořadí sekcí). Název knihovny platí jen v tomto
//    zařízení, do úložiště se nepíše.
//  - Id písně patří navždy jedné knihovně: `lyricon:in:<id>` = L (chybí = Moje písně). Kopie i přesun
//    vytvoří v cíli nové id (`o` = původní), takže `lyricon:song:<id>` zůstává jeden jmenný prostor.
//  - Synchronizace každé knihovny zvlášť: LC.sync.createSync({ ...syncEnv(storage, L) }) = jmenný
//    prostor klíčů a výběr členů.
//  - Přesun Z → K (transfer): v jednom synchronním kroku nová píseň v K, ve zdroji smazání se záznamem
//    `m` = „<nové id>@K“. Synchronizace Z soubor smaže až po zápisu do K (sync.js moveState).
//    Novou píseň jde dál přesunout až po smazání ve zdroji (řetězený přesun = pending).
//    undo() přesun nebo kopii vrátí, disconnect() odpojí knihovnu kapely (smaže jen místní kopii).
(function (LC) {
  'use strict';
  const U = LC.util;
  const S = LC.sync;

  const KEY = 'lyricon:libs';
  const IN_PREFIX = S.IN_PREFIX;
  const SONG = LC.store.SONG_PREFIX;
  const LAST = LC.store.LAST_KEY;
  /** Moje písně. */
  const MINE = '';
  /** Nejdelší název knihovny (UX 4.5). */
  const NAME_MAX = 40;

  /**
   * Knihovna kapely. writable = smí se do ní zapisovat (člen jen pro čtení se nepřipojí, příznak je
   * pro případ, že právo zápisu později zmizí). Úložiště: GitHub owner/repo/rid (+ inst, etag),
   * Google Disk fid.
   * @typedef {{
   *   L: string, name: string, kind: 'github' | 'gdrive', at: number, writable: boolean,
   *   owner?: string, repo?: string, rid?: number, inst?: number, etag?: string | null, fid?: string,
   * }} Lib
   * @typedef {{ getItem(k: string): string | null, setItem(k: string, v: string): void,
   *   removeItem(k: string): void, key(i: number): string | null, readonly length: number }} StorageLike
   */

  /** Id knihovny kapely podle úložiště, nebo null. @param {{ kind: string, rid?: unknown, fid?: unknown }} lib */
  function idFor(lib) {
    let L = null;
    if (lib.kind === 'github' && typeof lib.rid === 'number' && Number.isSafeInteger(lib.rid) && lib.rid > 0) L = 'g' + lib.rid;
    if (lib.kind === 'gdrive' && typeof lib.fid === 'string') L = 'd' + lib.fid;
    return L && S.NS_RE.test(L) ? L : null;
  }

  /** Název knihovny: jeden řádek, nejvýš NAME_MAX znaků. @param {unknown} name */
  function cleanName(name) {
    return U.cutChars(String(name ?? '').replace(/\s+/g, ' ').trim(), NAME_MAX).trim();
  }

  /** Jedna položka `lyricon:libs` po kontrole, nebo null. @param {unknown} v @returns {Lib | null} */
  function cleanLib(v) {
    if (!U.isObj(v)) return null;
    const o = /** @type {Record<string, unknown>} */ (v);
    if (o.kind !== 'github' && o.kind !== 'gdrive') return null;
    const L = idFor(/** @type {any} */ (o));
    if (!L || o.L !== L) return null;
    /** @type {Lib} */
    const lib = { L, name: cleanName(o.name), kind: o.kind, at: typeof o.at === 'number' ? o.at : 0, writable: o.writable !== false };
    if (o.kind === 'github') {
      if (typeof o.owner !== 'string' || !o.owner || typeof o.repo !== 'string' || !o.repo) return null;
      lib.owner = o.owner;
      lib.repo = o.repo;
      lib.rid = /** @type {number} */ (o.rid);
      if (typeof o.inst === 'number') lib.inst = o.inst;
      lib.etag = typeof o.etag === 'string' ? o.etag : null;
    } else lib.fid = /** @type {string} */ (o.fid);
    if (!lib.name) lib.name = defaultName(lib);
    return lib;
  }

  /** Výchozí název: repo bez vlastníka, u Disku „Knihovna kapely“ (jméno složky dodá výběr). @param {Lib} lib */
  function defaultName(lib) {
    return cleanName(lib.kind === 'github' ? lib.repo : '') || 'Knihovna kapely';
  }

  /**
   * Uložený seznam; null = záznam je poškozený: není to pole, některá položka neprojde kontrolou
   * nebo je tam knihovna dvakrát. Pak se nic neuklízí ani nepřidává, ať se kvůli jedné vadné
   * položce nesmažou písně knihovny, kterou nejde přečíst. @param {StorageLike} storage @returns {Lib[] | null}
   */
  function read(storage) {
    const raw = storage.getItem(KEY);
    if (raw === null) return [];
    try {
      const v = JSON.parse(raw);
      if (!Array.isArray(v)) return null;
      /** @type {Lib[]} */
      const out = [];
      for (const x of v) {
        const lib = cleanLib(x);
        if (!lib || out.some((l) => l.L === lib.L)) return null;
        out.push(lib);
      }
      return out;
    } catch {
      return null;
    }
  }

  /** Knihovny kapel (poškozený záznam = žádné). @param {StorageLike} storage */
  function list(storage) {
    return read(storage) || [];
  }

  /** @param {StorageLike} storage @param {string} L */
  function get(storage, L) {
    return list(storage).find((l) => l.L === L) || null;
  }

  /** @param {StorageLike} storage @param {Lib[]} libs */
  function write(storage, libs) {
    if (libs.length) storage.setItem(KEY, JSON.stringify(libs));
    else storage.removeItem(KEY);
  }

  /** Je repo / složka úložištěm Mých písní (`lyricon:sync`)? @param {StorageLike} storage @param {Lib} lib */
  function isMine(storage, lib) {
    let cfg;
    try {
      cfg = JSON.parse(storage.getItem(S.CONFIG_KEY) || 'null');
    } catch {
      return false;
    }
    if (!U.isObj(cfg)) return false;
    if (lib.kind === 'github') return cfg.p === 'github' && cfg.rid === lib.rid;
    return cfg.p === 'gdrive' && cfg.fid === lib.fid;
  }

  /**
   * Přidá knihovnu kapely (na konec). invalid = chybí úložiště; exists = už připojená; mine = je to
   * úložiště Mých písní. Výjimka = plné úložiště prohlížeče.
   * @param {StorageLike} storage @param {Omit<Lib, 'L' | 'at' | 'writable'> & { at?: number, writable?: boolean }} input
   * @returns {{ ok: true, lib: Lib } | { ok: false, code: 'invalid' | 'exists' | 'mine' | 'broken' }}
   */
  function add(storage, input) {
    const libs = read(storage);
    if (!libs) return { ok: false, code: 'broken' };
    const lib = cleanLib({ ...input, L: idFor(input), at: input.at ?? Date.now(), writable: input.writable ?? true });
    if (!lib) return { ok: false, code: 'invalid' };
    if (libs.some((l) => l.L === lib.L)) return { ok: false, code: 'exists' };
    if (isMine(storage, lib)) return { ok: false, code: 'mine' };
    write(storage, [...libs, lib]);
    return { ok: true, lib };
  }

  /**
   * Změní pole knihovny (název, ETag, writable, …); L, druh ani úložiště se nemění. false = není.
   * @param {StorageLike} storage @param {string} L @param {Partial<Lib>} patch
   */
  function update(storage, L, patch) {
    const libs = read(storage);
    const i = libs ? libs.findIndex((l) => l.L === L) : -1;
    if (!libs || i < 0) return false;
    const cur = libs[i];
    const next = cleanLib({ ...cur, ...patch, L: cur.L, kind: cur.kind, rid: cur.rid, fid: cur.fid });
    if (!next) return false;
    libs[i] = next;
    write(storage, libs);
    return true;
  }

  /** Přejmenování (prázdný název = výchozí). @param {StorageLike} storage @param {string} L @param {string} name */
  function rename(storage, L, name) {
    return update(storage, L, { name: cleanName(name) });
  }

  /** Knihovna, do které píseň patří ("" = Moje písně). @param {StorageLike} storage @param {string} id */
  function libOf(storage, id) {
    return storage.getItem(IN_PREFIX + id) || MINE;
  }

  /** Výběr členů knihovny pro synchronizaci. @param {StorageLike} storage @param {string} L */
  function member(storage, L) {
    return (/** @type {string} */ id) => libOf(storage, id) === L;
  }

  /** Prostředí synchronizace knihovny (do LC.sync.createSync). @param {StorageLike} storage @param {string} L */
  function syncEnv(storage, L) {
    return { ns: L, member: member(storage, L) };
  }

  /** Zápis příslušnosti (Moje písně = bez klíče). @param {StorageLike} storage @param {string} id @param {string} L */
  function setIn(storage, id, L) {
    if (L) storage.setItem(IN_PREFIX + id, L);
    else storage.removeItem(IN_PREFIX + id);
  }

  /** Id písní knihovny podle `lyricon:in:*` (jen kapely; Moje písně = vše bez klíče). @param {StorageLike} storage @param {string} L */
  function idsIn(storage, L) {
    const out = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && k.startsWith(IN_PREFIX) && storage.getItem(k) === L) out.push(k.slice(IN_PREFIX.length));
    }
    return out;
  }

  /** Klíče záznamů synchronizace všech knihoven (Moje písně i kapely). @param {StorageLike} storage */
  function allRecordKeys(storage) {
    const out = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (!k) continue;
      const L = S.nsOfKey(k);
      if (k.startsWith(S.REC_PREFIX) || (L !== null && k.startsWith(S.keysFor(L).rec))) out.push(k);
    }
    return out;
  }

  /** Ukazuje `lyricon:last` na tuto URL? @param {StorageLike} storage @param {string} url */
  function lastIs(storage, url) {
    const last = storage.getItem(LAST);
    return !!last && LC.codec.extractFragment(last) === LC.codec.extractFragment(url);
  }

  /**
   * Může knihovna kapely L synchronizovat (připojená a platné přihlášení přes GitHub App)? Bez toho
   * (i při vypršeném přihlášení) žádný průchod neběží: neodešle nic a neuklidí ani značky přesunů.
   * @param {StorageLike} storage @param {string} L
   */
  function syncable(storage, L) {
    return LC.auth.via(storage) === 'app' && !LC.auth.expired(storage) && !!get(storage, L);
  }

  /**
   * Zdroj nedokončeného přesunu, jehož cílem je píseň `id` (řetězený přesun = pending), nebo null.
   * Některý záznam synchronizace má čekající smazání s `m` = „<id>@…“: průchod zdroje ještě nesmazal
   * soubor, ze kterého se píseň přesunula. Nebo značka přesunu písně bez záznamu
   * (S.MOVING_PREFIX), kterou zdroj možná právě poprvé odesílá. from = zdrojová knihovna.
   * Značka platí, jen dokud zdroj může synchronizovat: kapela Nepřihlášeno žádné odeslání nemá
   * (upload po odhlášení nic nezapíše, sync.js alive) a značku by nikdo neuklidil.
   * @param {StorageLike} storage @param {string} id @returns {{ from: string } | null}
   */
  function pendingFrom(storage, id) {
    for (const k of allRecordKeys(storage)) {
      const rec = S.parseRecord(storage.getItem(k));
      const mv = rec && rec.d && rec.m ? S.parseMove(rec.m) : null;
      if (mv && mv.id === id) return { from: k.startsWith(S.REC_PREFIX) ? MINE : /** @type {string} */ (S.nsOfKey(k)) };
    }
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      const mv = k && k.startsWith(S.MOVING_PREFIX) ? S.parseMoving(storage.getItem(k)) : null;
      const to = mv ? S.parseMove(mv.m) : null;
      if (mv && to && to.id === id && (mv.f ? syncable(storage, mv.f) : storage.getItem(S.CONFIG_KEY) !== null)) return { from: mv.f };
    }
    return null;
  }

  /** Je píseň cílem nedokončeného přesunu (pendingFrom)? @param {StorageLike} storage @param {string} id */
  function pendingTo(storage, id) {
    return pendingFrom(storage, id) !== null;
  }

  /**
   * Zápis všech klíčů najednou: fn zapisuje jen do `keys`; když selže (plné úložiště), vrátí se
   * všechny na původní hodnoty (napřed smazání, pak zápisy – vrácení se vejde, nová data pryč).
   * @param {StorageLike} storage @param {string[]} keys @param {() => void} fn @returns {boolean}
   */
  function atomic(storage, keys, fn) {
    /** @type {Map<string, string | null>} */
    const orig = new Map();
    for (const k of keys) if (!orig.has(k)) orig.set(k, storage.getItem(k));
    try {
      fn();
      return true;
    } catch {
      for (const [k, v] of orig) if (v === null) storage.removeItem(k);
      for (const [k, v] of orig) {
        if (v === null || storage.getItem(k) === v) continue;
        try {
          storage.setItem(k, v);
        } catch {
          /* nevejde se ani původní hodnota: nic víc udělat nejde */
        }
      }
      return false;
    }
  }

  /**
   * Přemapování id v pořadí písní štítků (`lyricon:setlists`) po přesunu (staré id → nové). Pořadí
   * patří zařízení, ostatní zařízení přesunutou píseň zařadí jako novou. Čas použití (u) se nemění.
   * @param {StorageLike} storage @param {Record<string, string>} map
   */
  function remapSetlists(storage, map) {
    const raw = storage.getItem(LC.songbook.KEY);
    if (raw === null) return;
    let all;
    try {
      all = JSON.parse(raw);
    } catch {
      return;
    }
    if (!U.isObj(all)) return;
    let changed = false;
    const swap = (/** @type {unknown} */ ids) =>
      Array.isArray(ids)
        ? ids.map((x) => {
          if (typeof x === 'string' && Object.prototype.hasOwnProperty.call(map, x)) {
            changed = true;
            return map[x];
          }
          return x;
        })
        : ids;
    for (const list of Object.values(all)) {
      if (!U.isObj(list)) continue;
      list.o = swap(list.o);
      list.x = swap(list.x);
    }
    if (changed) storage.setItem(LC.songbook.KEY, JSON.stringify(all));
  }

  /**
   * Píseň do cíle: obsah stejný, nové id, `o` = původní, bez štítku „z odkazu“; kopie i bez stavu
   * prohlížeče (ui), přesunutá ho nechá (otevřená píseň zůstane, jak byla).
   * @param {Song} song @param {string} id @param {boolean} move @returns {Song}
   */
  function moved(song, id, move) {
    /** @type {Song} */
    const s = { ...song, id, o: song.id };
    delete s.f;
    if (!move) delete s.ui;
    return s;
  }

  /**
   * @typedef {{ from: string, to: string, move: boolean, oldId: string, oldUrl: string, newId: string, newUrl: string }} Transfer
   */

  /**
   * Kopírovat / Přesunout do knihovny `to` (tech 3). Nová píseň s novým id a `lyricon:in`, u přesunu
   * ve zdroji smazání: má-li píseň ve zdroji záznam synchronizace, dostane `d:1` a `m` = „<nové id>@to“
   * (soubor ve zdroji se smaže až po zápisu do cíle), jinak (jen v prohlížeči) se jen smaže. Přesun
   * posune `lyricon:last` a pořadí štítků na nové id. Vše synchronně po jednom await, s kontrolou, že
   * je v úložišti pořád URL, ze které se vyšlo.
   * Chyby: missing = píseň není; same = už je v cíli; unknown = cílová knihovna není; read_only =
   * do cíle (nebo u přesunu ze zdroje) nejde zapisovat; pending = přesouvaná píseň je cílem
   * nedokončeného přesunu (řetězený přesun se nedělá: smazání prvního zdroje by čekalo na píseň,
   * která už jde dál; počkat na synchronizaci, nebo první přesun vrátit); stale = píseň se mezitím
   * změnila; quota = plné úložiště (nic se nezměnilo).
   * @param {StorageLike} storage
   * @param {{ id: string, to: string, move: boolean, getHref: () => string, rng?: () => number }} opts
   * @returns {Promise<{ ok: true, id: string, url: string, undo: Transfer } | { ok: false, code: 'missing' | 'same' | 'unknown' | 'read_only' | 'pending' | 'stale' | 'quota' | 'bad' }>}
   */
  async function transfer(storage, opts) {
    const { id, to, move } = opts;
    const url = storage.getItem(SONG + id);
    if (url === null) return { ok: false, code: 'missing' };
    const from = libOf(storage, id);
    if (from === to) return { ok: false, code: 'same' };
    const target = to ? get(storage, to) : null;
    if (to && !target) return { ok: false, code: 'unknown' };
    if (target && !target.writable) return { ok: false, code: 'read_only' };
    const source = from ? get(storage, from) : null;
    if (move && source && !source.writable) return { ok: false, code: 'read_only' };
    if (move && pendingTo(storage, id)) return { ok: false, code: 'pending' };
    let song;
    try {
      song = (await LC.codec.decode(url)).song;
    } catch {
      return { ok: false, code: 'bad' };
    }
    const taken = (/** @type {string} */ x) =>
      storage.getItem(SONG + x) !== null || storage.getItem(IN_PREFIX + x) !== null || S.recordedIn(storage, x).length > 0;
    const newId = U.newSongId(taken, opts.rng);
    const newUrl = LC.codec.withFragment(opts.getHref(), await LC.codec.encode(moved(song, newId, move)));
    if (storage.getItem(SONG + id) !== url || taken(newId)) return { ok: false, code: 'stale' };
    const srcKey = S.recKey(from, id);
    const srcRec = S.parseRecord(storage.getItem(srcKey));
    const moveLast = move && lastIs(storage, url);
    // Bez záznamu ve zdroji, který má úložiště: první odeslání může právě běžet (sync.js upload).
    const mark = move && !srcRec && (from ? !!source : storage.getItem(S.CONFIG_KEY) !== null);
    const keys = [IN_PREFIX + newId, SONG + newId, srcKey, SONG + id, IN_PREFIX + id, LAST, S.MOVING_PREFIX + id];
    const ok = atomic(storage, keys, () => {
      setIn(storage, newId, to);
      storage.setItem(SONG + newId, newUrl);
      if (move) {
        if (srcRec) {
          /** @type {{ r: string, h?: string, d?: 1, t?: string, m?: string }} */
          const rec = { r: srcRec.r, d: 1, t: U.cutChars(song.t, 80), m: newId + '@' + to };
          if (srcRec.h) rec.h = srcRec.h;
          storage.setItem(srcKey, JSON.stringify(rec));
        } else if (mark) storage.setItem(S.MOVING_PREFIX + id, JSON.stringify({ m: newId + '@' + to, f: from }));
        storage.removeItem(SONG + id);
        storage.removeItem(IN_PREFIX + id);
        if (moveLast) storage.setItem(LAST, newUrl);
      }
    });
    if (!ok) return { ok: false, code: 'quota' };
    if (move) {
      try {
        remapSetlists(storage, { [id]: newId });
      } catch {
        /* plné úložiště: pořadí štítku jen píseň zařadí jako novou */
      }
    }
    return { ok: true, id: newId, url: newUrl, undo: { from, to, move, oldId: id, oldUrl: url, newId, newUrl } };
  }

  /**
   * Vrátit kopii nebo přesun (lišta Vrátit). Nová píseň zmizí z cíle (byla-li už odeslaná, smaže se
   * tam příští synchronizací), u přesunu se píseň vrátí do zdroje pod původním id: čekající smazání
   * se zruší, a když už soubor ve zdroji smazaný je, odešle se znovu. false = novou píseň mezitím
   * někdo upravil, zdrojová knihovna přesunu je mezitím odpojená nebo jen pro čtení, nebo plné
   * úložiště (ve všech případech se nic nezmění).
   * @param {StorageLike} storage @param {Transfer} t
   */
  function undo(storage, t) {
    if (t.move && t.from) {
      const src = get(storage, t.from);
      if (!src || !src.writable) return false;
    }
    if (storage.getItem(SONG + t.newId) !== t.newUrl) return false;
    const tgtKey = S.recKey(t.to, t.newId);
    const tgt = S.parseRecord(storage.getItem(tgtKey));
    const moveLast = t.move && lastIs(storage, t.newUrl);
    const srcKey = S.recKey(t.from, t.oldId);
    const keys = [srcKey, IN_PREFIX + t.oldId, SONG + t.oldId, LAST, tgtKey, SONG + t.newId, IN_PREFIX + t.newId, S.MOVING_PREFIX + t.oldId];
    const ok = atomic(storage, keys, () => {
      if (t.move && storage.getItem(SONG + t.oldId) === null) {
        storage.removeItem(S.MOVING_PREFIX + t.oldId);
        const src = S.parseRecord(storage.getItem(srcKey));
        if (src && src.d && src.m === t.newId + '@' + t.to) {
          /** @type {{ r: string, h?: string, d?: 1, t?: string, m?: string }} */
          const rec = { r: src.r };
          if (src.h) rec.h = src.h;
          storage.setItem(srcKey, JSON.stringify(rec));
        }
        setIn(storage, t.oldId, t.from);
        storage.setItem(SONG + t.oldId, t.oldUrl);
        if (moveLast) storage.setItem(LAST, t.oldUrl);
      }
      if (tgt) {
        /** @type {{ r: string, h?: string, d?: 1, t?: string, m?: string }} */
        const rec = { r: tgt.r, d: 1 };
        if (tgt.h) rec.h = tgt.h;
        if (tgt.t) rec.t = tgt.t;
        storage.setItem(tgtKey, JSON.stringify(rec));
      }
      if (!t.move && lastIs(storage, t.newUrl)) storage.removeItem(LAST);
      storage.removeItem(SONG + t.newId);
      storage.removeItem(IN_PREFIX + t.newId);
    });
    if (!ok) return false;
    if (t.move) {
      try {
        remapSetlists(storage, { [t.newId]: t.oldId });
      } catch {
        /* plné úložiště */
      }
    }
    return true;
  }

  /**
   * Odpojení knihovny kapely (synchronizaci knihovny předtím zastavit: stop() + idle()). Smaže jen
   * místní kopii: písně knihovny, jejich `lyricon:in` a klíče synchronizace `lyricon:sync@L…`.
   * V úložišti kapely se nic nemění, token ani Moje písně taky ne. Neodeslané změny knihovny se
   * ztratí (počet ukáže dialog přes sync.pending()). Čekající přesuny do této knihovny: byla-li
   * cílová píseň už odeslaná, smazání ve zdroji proběhne; jinak se zruší a píseň se do zdroje vrátí.
   * @param {StorageLike} storage @param {string} L @returns {{ songs: string[] }}
   */
  function disconnect(storage, L) {
    if (!L || !S.NS_RE.test(L)) throw new Error('Moje písně se neodpojují');
    for (const k of allRecordKeys(storage)) {
      const rec = S.parseRecord(storage.getItem(k));
      const mv = rec && rec.m ? S.parseMove(rec.m) : null;
      if (!rec || !mv || mv.to !== L) continue;
      /** @type {{ r: string, h?: string, d?: 1, t?: string, m?: string }} */
      const next = { r: rec.r };
      if (rec.h) next.h = rec.h;
      if (S.parseRecord(storage.getItem(S.recKey(L, mv.id)))) {
        next.d = 1;
        if (rec.t) next.t = rec.t;
      }
      storage.setItem(k, JSON.stringify(next));
    }
    for (let i = storage.length - 1; i >= 0; i--) {
      const k = storage.key(i);
      const mv = k && k.startsWith(S.MOVING_PREFIX) ? S.parseMoving(storage.getItem(k)) : null;
      if (k && mv && mv.f === L) storage.removeItem(k);
    }
    const ids = idsIn(storage, L);
    for (const id of ids) {
      const url = storage.getItem(SONG + id);
      if (url !== null && lastIs(storage, url)) storage.removeItem(LAST);
      storage.removeItem(SONG + id);
      storage.removeItem(IN_PREFIX + id);
    }
    S.forget(storage, L);
    const libs = read(storage);
    if (libs) write(storage, libs.filter((l) => l.L !== L));
    return { songs: ids };
  }

  /**
   * Úklid při startu: příslušnost k neznámé knihovně (pozůstatek po pádu při odpojení) = místní
   * kopie písně pryč (v úložišti kapely zůstává), stejně jako klíče synchronizace neznámé knihovny.
   * `lyricon:in` bez písně a s hodnotou "" se jen smaže. Poškozený `lyricon:libs` = nic se neuklízí.
   * @param {StorageLike} storage @returns {string[]} smazané písně
   */
  function prune(storage) {
    const libs = read(storage);
    if (!libs) return [];
    const known = new Set(libs.map((l) => l.L));
    const removed = [];
    /** @type {Set<string>} */
    const gone = new Set();
    const keys = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k) keys.push(k);
    }
    for (const k of keys) {
      if (k.startsWith(IN_PREFIX)) {
        const id = k.slice(IN_PREFIX.length);
        const L = storage.getItem(k) || '';
        if (L && known.has(L)) continue;
        const url = storage.getItem(SONG + id);
        if (L && url !== null) {
          if (lastIs(storage, url)) storage.removeItem(LAST);
          storage.removeItem(SONG + id);
          removed.push(id);
        }
        storage.removeItem(k);
      } else if (k.startsWith(S.MOVING_PREFIX)) {
        const mv = S.parseMoving(storage.getItem(k));
        if (!mv || (mv.f && !known.has(mv.f))) storage.removeItem(k);
      } else {
        const L = S.nsOfKey(k);
        if (L !== null && !known.has(L)) gone.add(L);
      }
    }
    for (const L of gone) S.forget(storage, L);
    return removed;
  }

  /**
   * Poskytovatel úložiště knihovny kapely (rozhraní LC.sync Provider). GitHub: repo kapely, výchozí
   * větev a složka jako u Mých písní, ETag v `lyricon:libs`. Google Disk vrací null (pevná složka
   * bez zakládání zatím není).
   * @param {StorageLike} storage @param {Lib} lib
   * @param {{ fetch?: (url: string, init: RequestInit) => Promise<Response>, auth: { token(): Promise<string>, refresh(failed?: string): Promise<boolean> }, now?: () => number }} deps
   */
  function providerFor(storage, lib, deps) {
    if (lib.kind !== 'github' || !lib.owner || !lib.repo) return null;
    return LC.gh.createGitHub({
      fetch: deps.fetch,
      auth: deps.auth,
      now: deps.now,
      owner: lib.owner,
      repo: lib.repo,
      rid: lib.rid ?? null,
      etag: () => {
        const cur = get(storage, lib.L);
        return cur ? cur.etag || null : null;
      },
      onEtag: (etag) => {
        try {
          update(storage, lib.L, { etag });
        } catch {
          /* plné úložiště: ETag se jen nezapamatuje */
        }
      },
    });
  }

  const api = {
    KEY, IN_PREFIX, MINE, NAME_MAX,
    idFor, cleanName, list, get, add, update, rename, libOf, member, syncEnv, setIn, idsIn,
    remapSetlists, syncable, pendingFrom, pendingTo, transfer, undo, disconnect, prune, providerFor,
  };
  LC.libs = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
