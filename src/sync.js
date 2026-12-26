// @ts-check
// Synchronizace knihovny s úložištěm poskytovatele (tech v1.1 kap. 1, 4; UX kap. 4.4, 5).
//  - Zdrojem pravdy pro editor zůstává localStorage (`lyricon:song:<id>` → URL písně). Synchronizace
//    jen dorovná místní písně se soubory poskytovatele; poskytovatel (gh.js, později Drive) přenáší
//    soubory a o písních nic neví (rozhraní Provider níže).
//  - Jeden soubor na píseň `<id>.lyricon` = codec.encodeFile bez `ui` a `f` (stav prohlížeče).
//  - Záznam `lyricon:sync:<id>` = {"r": rev naposledy dorovnané verze, "h": otisk jejího obsahu},
//    při čekajícím smazání navíc "d":1 (a "t" = název pro zprávu commitu). Píseň je neodeslaná,
//    když se její otisk liší od `h` nebo nemá záznam: fronta offline úprav je jen tenhle stav.
//  - Otisk = SHA-256 z názvu a canon.contentKey (bez id, času, čítače, ui, f, o): změna pohledu
//    ani výběru nic neodesílá.
//  - Záznamy platí pro jedno úložiště (`lyricon:sync-of` = provider.kind + id()). Jiné úložiště
//    (repo, větev, složka) je zahodí a začíná se slučováním: nikdy „co tam chybí, smaž“.
//  - `lyricon:sync-dirty` je nastavený od začátku průchodu do jeho čistého konce. Nedokončený průchod
//    (výpadek, zavřená karta, přeskočená píseň) tak příště vynutí úplný výpis místo „beze změny“.
//  - Rozhodnutí po písních podle tabulky 4.1; konflikt = kopie „… (souběžná úprava 26. 12.)“, verze
//    poskytovatele zůstává pod původním id (4.2); úprava vyhrává nad smazáním; pojistka hromadného
//    mazání (4.3); slučování bez záznamů nic nemaže (4.4).
//  - Každý zápis do localStorage po await znovu ověří, že je tam pořád URL, ze které průchod vyšel
//    (souběžná karta, editor v této kartě). Když ne, píseň přeskočí (dorovná ji další průchod).
//  - Dva průchody naráz: v jedné instanci se sdílí běžící průchod; mezi kartami zámek Web Locks
//    (`env.locks` = navigator.locks), druhá karta dostane `busy`. Bez Web Locks se nic neztratí:
//    zápis k poskytovateli hlídá rev a stejný obsah není konflikt.
// Čistá logika bez DOM a bez sítě, testuje se v Node s falešným poskytovatelem (test/fake-provider.js).
(function (LC) {
  'use strict';
  const U = LC.util;
  const C = LC.canon;

  const CONFIG_KEY = 'lyricon:sync';
  const REC_PREFIX = 'lyricon:sync:';
  const OF_KEY = 'lyricon:sync-of';
  const DIRTY_KEY = 'lyricon:sync-dirty';
  const LOCK_NAME = 'lyricon-sync';
  const EXT = '.lyricon';
  const NAME_RE = /^([0-9a-z]{6,32})\.lyricon$/;
  /** Pojistka hromadného mazání: chybí víc než polovina dorovnaných písní a víc než tolik. */
  const MASS_MIN = 3;

  /**
   * Chyba poskytovatele nebo synchronizace. Nese jen kód (tech kap. 5), stav HTTP a čas dalšího
   * pokusu, nikdy request, hlavičky ani token. `conflict` = rev už neplatí (jen interně).
   */
  class SyncError extends Error {
    /** @param {string} code @param {{ status?: number, retryAt?: number }} [opts] */
    constructor(code, opts = {}) {
      super(code);
      this.name = 'SyncError';
      this.code = code;
      this.status = opts.status;
      this.retryAt = opts.retryAt;
      /** @type {unknown} původní výjimka u chyby programu (ladění), jinak undefined */
      this.cause = undefined;
    }
  }

  /**
   * Rozhraní poskytovatele (tech kap. 1.1). `rev` je neprůhledná verze souboru (GitHub: sha blobu).
   * `id()` se musí změnit, kdykoli se změní, které soubory úložiště znamená (repo, větev, složka).
   * `list({ fresh: true })` nesmí odpovědět „beze změny“. `write` s `baseRev`, který neplatí (null =
   * soubor nesmí existovat), a `remove` se starým rev vyhodí SyncError('conflict'); `remove`
   * neexistujícího souboru je v pořádku.
   * @typedef {{
   *   kind: string,
   *   id(): string,
   *   check(): Promise<void>,
   *   list(opts?: { fresh?: boolean }): Promise<{ changed: boolean, files?: { name: string, rev: string, size?: number }[] }>,
   *   read(name: string, rev: string): Promise<string>,
   *   write(name: string, text: string, baseRev: string | null, message: string): Promise<{ rev: string }>,
   *   remove(name: string, baseRev: string, message: string): Promise<void>,
   * }} Provider
   *
   * @typedef {{ r: string, h?: string, d?: 1, t?: string }} SyncRecord
   *
   * @typedef {{ getItem(k: string): string | null, setItem(k: string, v: string): void,
   *   removeItem(k: string): void, key(i: number): string | null, readonly length: number }} StorageLike
   *
   * @typedef {{
   *   busy: boolean, unchanged: boolean, error: SyncError | null,
   *   downloaded: string[], uploaded: string[], adopted: string[],
   *   copies: { id: string, from: string }[],
   *   deletedLocal: string[], deletedRemote: string[], kept: string[], restored: string[],
   *   broken: string[], skipped: string[], held: string[], massDelete: number, demo: number,
   * }} SyncResult
   *  busy = jiná karta právě synchronizuje (nic se nedělalo); unchanged = poskytovatel hlásil „beze
   *  změny“; downloaded/uploaded = id stažených/odeslaných písní; adopted = stejný obsah na obou
   *  stranách, jen se převzal rev; copies = kopie ze souběhu (id kopie, původní id); deletedLocal =
   *  smazané jinde, tady bez změn; deletedRemote = čekající smazání provedené u poskytovatele; kept =
   *  smazané jinde, ale tady upravené (vrátily se); restored = smazané tady, ale jinde upravené
   *  (stáhly se zpět); broken = jména souborů, které neprošly validací; skipped = id přeskočená kvůli
   *  souběžné změně nebo poškozenému místnímu záznamu; held = id zadržená pojistkou; massDelete =
   *  kolik dorovnaných písní u poskytovatele chybí, když zasáhla pojistka (jinak 0); demo = neodeslané
   *  nedotčené ukázkové písně.
   */

  /** @param {string} id */
  function fileName(id) {
    return id + EXT;
  }

  /** Id písně ze jména souboru, nebo null (README, cizí soubory). @param {string} name */
  function idOf(name) {
    const m = NAME_RE.exec(name);
    return m ? m[1] : null;
  }

  /** Píseň bez stavu konkrétního prohlížeče (ui, štítek „z odkazu“). @param {Song} song */
  function strip(song) {
    /** @type {Song} */
    const s = { ...song };
    delete s.ui;
    delete s.f;
    return s;
  }

  /** Obsah souboru u poskytovatele: kanonický, stejná píseň = stejné bajty. @param {Song} song */
  function fileText(song) {
    return LC.codec.encodeFile(strip(song));
  }

  /** Text, ze kterého se počítá otisk: název + obsah bez id, času, čítače, ui, f, o. @param {Song} song */
  function fingerprintInput(song) {
    return JSON.stringify([song.t, C.contentKey(song)]);
  }

  /** SHA-256 (prvních 128 bitů, hex) přes crypto.subtle. @param {string} text */
  async function sha256(text) {
    const buf = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf).slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
  }

  /** Náhrada bez crypto.subtle: dvojitý FNV-1a (64 bitů), s předponou, ať se nesplete s SHA. @param {string} text */
  function fnv(text) {
    let a = 0x811c9dc5;
    let b = 0x01000193 ^ 0x5bd1e995;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      a = Math.imul(a ^ c, 0x01000193) >>> 0;
      b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
    }
    return 'f' + a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
  }

  /** @returns {(text: string) => Promise<string>} */
  function defaultDigest() {
    const subtle = globalThis.crypto && globalThis.crypto.subtle;
    return subtle ? sha256 : async (t) => fnv(t);
  }

  /** @param {unknown} v @returns {SyncRecord | null} */
  function parseRecord(v) {
    if (typeof v !== 'string') return null;
    try {
      const o = JSON.parse(v);
      if (!U.isObj(o) || typeof o.r !== 'string' || !o.r) return null;
      /** @type {SyncRecord} */
      const rec = { r: o.r };
      if (typeof o.h === 'string') rec.h = o.h;
      if (o.d === 1) rec.d = 1;
      if (typeof o.t === 'string') rec.t = o.t;
      return rec;
    } catch {
      return null;
    }
  }

  /** Všechny klíče synchronizace (`lyricon:sync`, `lyricon:sync:*`, `lyricon:sync-*`). @param {StorageLike} storage */
  function syncKeys(storage) {
    const keys = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && (k === CONFIG_KEY || k.startsWith(REC_PREFIX) || k.startsWith(CONFIG_KEY + '-'))) keys.push(k);
    }
    return keys;
  }

  /**
   * Odpojení: smaže nastavení i všechny záznamy synchronizace (písně v prohlížeči zůstanou).
   * Token je věc kódu nastavení (gh.js), ten ho maže sám.
   * @param {StorageLike} storage
   */
  function forget(storage) {
    for (const k of syncKeys(storage)) storage.removeItem(k);
  }

  /** @returns {SyncResult} */
  function emptyResult() {
    return {
      busy: false, unchanged: false, error: null,
      downloaded: [], uploaded: [], adopted: [], copies: [],
      deletedLocal: [], deletedRemote: [], kept: [], restored: [],
      broken: [], skipped: [], held: [], massDelete: 0, demo: 0,
    };
  }

  /** Signál „píseň přeskočit, dorovná ji další průchod“ (souběžná změna v úložišti). */
  class Skip extends Error {}
  /** Soubor u poskytovatele neprošel validací. */
  class Broken extends Error {}

  /**
   * @param {{
   *   storage: StorageLike,
   *   provider: Provider,
   *   getHref: () => string,
   *   now?: () => number,
   *   rng?: () => number,
   *   digest?: (text: string) => Promise<string>,
   *   locks?: { request(name: string, opts: { ifAvailable: boolean }, cb: (lock: unknown) => Promise<any>): Promise<any> } | null,
   *   online?: () => boolean,
   * }} env
   */
  function createSync(env) {
    const storage = env.storage;
    const provider = env.provider;
    const now = env.now || (() => Date.now());
    const digest = env.digest || defaultDigest();
    const SONG = LC.store.SONG_PREFIX;
    const LAST = LC.store.LAST_KEY;
    /** @type {Promise<SyncResult> | null} */
    let running = null;
    /** @type {string | null} */
    let demoKey = null;

    /** @param {Song} song */
    const fingerprint = (song) => digest(fingerprintInput(song));

    /** Nedotčená ukázková píseň (UX 4.4: do úložiště se neodesílá). @param {Song} song */
    function isUntouchedDemo(song) {
      if (song.t !== LC.demo.TITLE) return false;
      if (demoKey === null) demoKey = C.contentKey(LC.demo.create({ now: 0 }));
      return C.contentKey(song) === demoKey;
    }

    /** @param {string} id */
    function readRecord(id) {
      return parseRecord(storage.getItem(REC_PREFIX + id));
    }

    /** @param {string} id @param {SyncRecord | null} rec */
    function writeRecord(id, rec) {
      if (rec) setItem(REC_PREFIX + id, JSON.stringify(rec));
      else storage.removeItem(REC_PREFIX + id);
    }

    /** setItem; plné úložiště ukončí průchod. @param {string} k @param {string} v */
    function setItem(k, v) {
      try {
        storage.setItem(k, v);
      } catch {
        throw new SyncError('quota');
      }
    }

    /** Ukazuje `lyricon:last` na tuto verzi písně? @param {string | null} url */
    function lastIs(url) {
      const last = storage.getItem(LAST);
      return !!(last && url && LC.codec.extractFragment(last) === LC.codec.extractFragment(url));
    }

    /** URL písně pro localStorage. @param {Song} song */
    async function urlFor(song) {
      return LC.codec.withFragment(env.getHref(), await LC.codec.encode(song));
    }

    /**
     * Synchronní náhrada písně (po ověření expect). `lyricon:last` se posune taky, ať při startu
     * neotevře starou verzi. @param {string} id @param {string | null} old @param {string} url
     */
    function replaceSong(id, old, url) {
      const moveLast = lastIs(old);
      setItem(SONG + id, url);
      if (moveLast) setItem(LAST, url);
    }

    /** Text souboru → validovaná píseň s tímto id, jinak Broken. @param {string} id @param {string} text */
    function decodeRemote(id, text) {
      let song;
      try {
        song = LC.codec.decodeFile(text).song;
      } catch {
        throw new Broken();
      }
      // Soubor <id>.lyricon s jinou písní nesmí přepsat píseň pod tímto id.
      if (song.id !== id) throw new Broken();
      delete song.ui;
      delete song.f;
      return song;
    }

    /** Stažená verze pro localStorage; místní stav prohlížeče (ui, f) zůstane. @param {Song} remote @param {Song | null} local */
    function withLocalState(remote, local) {
      /** @type {Song} */
      const s = { ...remote };
      if (local && local.ui) s.ui = local.ui;
      if (local && local.f) s.f = 1;
      return s;
    }

    /** @param {Song} song */
    function message(song) {
      return 'lyricon: ' + (song.t || 'Bez názvu');
    }

    /** Volné id pro kopii (ani v úložišti, ani v záznamech). */
    function freeId() {
      let id;
      do id = U.randomSongId(env.rng); while (storage.getItem(SONG + id) !== null || storage.getItem(REC_PREFIX + id) !== null);
      return id;
    }

    /**
     * Jeden průchod. @param {{ confirmMassDelete?: boolean }} opts @returns {Promise<SyncResult>}
     */
    async function pass(opts) {
      const res = emptyResult();
      if (env.online && !env.online()) {
        res.error = new SyncError('gh-offline');
        return res;
      }
      /** Průchod byl úplný (smí se smazat DIRTY_KEY). */
      let clean = true;
      /**
       * Záznamy, jak byly při výpisu (a jak je tento průchod zapsal). Záznam, který mezitím zapsal
       * jiný průchod (karta bez Web Locks), je novější než výpis: podle výpisu se o písni nerozhoduje.
       * @type {Map<string, string | null>}
       */
      const seen = new Map();

      /**
       * Pokračuje, jen když je v úložišti pořád URL, ze které průchod vyšel, a záznam z doby výpisu.
       * @param {string} id @param {string | null} url
       */
      function expect(id, url) {
        if (storage.getItem(SONG + id) !== url) throw new Skip();
        if (storage.getItem(REC_PREFIX + id) !== (seen.get(id) ?? null)) throw new Skip();
      }

      /** Zápis záznamu tímto průchodem. @param {string} id @param {SyncRecord | null} rec */
      function record(id, rec) {
        writeRecord(id, rec);
        seen.set(id, storage.getItem(REC_PREFIX + id));
      }

      /** Aktuální rev souboru (po konfliktu při zápisu), nebo null, když chybí. @param {string} id */
      async function currentRev(id) {
        // Úplný výpis posune „beze změny“ poskytovatele za soubory, které tento průchod neviděl.
        clean = false;
        const l = await provider.list({ fresh: true });
        const f = (l.files || []).find((x) => x.name === fileName(id));
        return f ? f.rev : null;
      }

      /**
       * Odeslání; při konfliktu (někdo zapsal mezi výpisem a zápisem) kopie podle 4.2.
       * @param {string} id @param {Song} song @param {string} h @param {string | null} base @param {string} url
       * @param {number} [depth]
       */
      async function upload(id, song, h, base, url, depth = 0) {
        try {
          const { rev } = await provider.write(fileName(id), fileText(song), base, message(song));
          // Smazaná během odesílání (v této nebo jiné kartě): smazání platí, provede se příště.
          const cur = readRecord(id);
          if (storage.getItem(SONG + id) === null || (cur && cur.d)) {
            record(id, { r: rev, h, d: 1, t: (cur && cur.t) || U.cutChars(song.t, 80) });
          } else record(id, { r: rev, h });
          res.uploaded.push(id);
        } catch (e) {
          if (!(e instanceof SyncError) || e.code !== 'conflict' || depth > 1) throw e;
          const rev = await currentRev(id);
          if (rev === null) return upload(id, song, h, null, url, depth + 1);
          return resolve(id, song, h, url, rev, depth + 1);
        }
      }

      /**
       * Stažení verze `rev` místo místní (url = co tam teď je, null = nic).
       * @param {string} id @param {string} rev @param {string | null} url @param {Song | null} local
       */
      async function download(id, rev, url, local) {
        const remote = decodeRemote(id, await provider.read(fileName(id), rev));
        const h = await fingerprint(remote);
        const next = await urlFor(withLocalState(remote, local));
        expect(id, url);
        replaceSong(id, url, next);
        record(id, { r: rev, h });
        res.downloaded.push(id);
      }

      /**
       * Obě strany mají píseň s tímto id a místní se liší od dorovnané (konflikt 4.2, slučování 4.4).
       * Stejný obsah → jen převzít rev. Jinak verze poskytovatele pod původním id, místní jako kopie
       * „(souběžná úprava …)“, která se hned odešle jako nový soubor.
       * @param {string} id @param {Song} song @param {string} h @param {string} url @param {string} rev
       * @param {number} [depth]
       */
      async function resolve(id, song, h, url, rev, depth = 0) {
        const remote = decodeRemote(id, await provider.read(fileName(id), rev));
        const hr = await fingerprint(remote);
        if (hr === h) {
          expect(id, url);
          record(id, { r: rev, h });
          res.adopted.push(id);
          return;
        }
        const copyId = freeId();
        /** @type {Song} */
        const copy = { ...song, id: copyId, o: id, t: LC.store.conflictTitle(song.t, now()) };
        delete copy.f;
        const copyUrl = await urlFor(copy);
        const next = await urlFor(withLocalState(remote, song));
        const hc = await fingerprint(copy);
        expect(id, url);
        if (storage.getItem(SONG + copyId) !== null) throw new Skip();
        // Synchronně: kopie, pak verze poskytovatele pod původním id (při chybě kopii vrátit).
        setItem(SONG + copyId, copyUrl);
        try {
          replaceSong(id, url, next);
        } catch (e) {
          storage.removeItem(SONG + copyId);
          throw e;
        }
        record(id, { r: rev, h: hr });
        res.copies.push({ id: copyId, from: id });
        await upload(copyId, copy, hc, null, copyUrl, depth);
      }

      /** Smazání místní písně, kterou smazalo jiné zařízení. @param {string} id @param {string} url */
      function deleteLocal(id, url) {
        expect(id, url);
        if (lastIs(url)) storage.removeItem(LAST);
        storage.removeItem(SONG + id);
        record(id, null);
        res.deletedLocal.push(id);
      }

      /**
       * Rozhodnutí pro jedno id podle tabulky 4.1.
       * @param {string} id
       * @param {Map<string, string> | null} remote id → rev; null = beze změny od minulého výpisu
       * @param {Set<string>} held id zadržená pojistkou hromadného mazání
       */
      async function handle(id, remote, held) {
        const url = storage.getItem(SONG + id);
        if (storage.getItem(REC_PREFIX + id) !== (seen.get(id) ?? null)) throw new Skip();
        const rec = readRecord(id);
        // Beze změny od minula: u poskytovatele je to, co říkají záznamy.
        const rem = remote ? (remote.has(id) ? /** @type {string} */ (remote.get(id)) : null) : rec ? rec.r : null;

        if (url !== null) {
          let song;
          try {
            song = (await LC.codec.decode(url)).song;
          } catch {
            // Poškozený místní záznam se nikdy nepřepíše ani neodešle.
            throw new Skip();
          }
          const h = await fingerprint(song);
          if (!rec) {
            if (rem === null) {
              if (isUntouchedDemo(song)) {
                res.demo++;
                return;
              }
              return upload(id, song, h, null, url);
            }
            return resolve(id, song, h, url, rem); // slučování 4.4
          }
          // Píseň je v úložišti (i s čekajícím smazáním = Vrátit v jiné kartě): platí jako nesmazaná.
          const changed = h !== rec.h;
          if (rem === null) {
            if (held.has(id)) {
              res.held.push(id);
              return;
            }
            if (!changed) return deleteLocal(id, url);
            await upload(id, song, h, null, url); // úprava vyhrává nad smazáním
            res.kept.push(id);
            return;
          }
          if (rem === rec.r) {
            if (changed) return upload(id, song, h, rec.r, url);
            if (rec.d) {
              expect(id, url);
              record(id, { r: rec.r, h: rec.h || h });
            }
            return;
          }
          if (!changed) return download(id, rem, url, song);
          return resolve(id, song, h, url, rem);
        }

        // Místně píseň není.
        if (!rec) {
          if (rem !== null) await download(id, rem, null, null); // nová z jiného zařízení, obnova
          return;
        }
        if (rec.d) {
          if (rem === null) return record(id, null);
          if (rem === rec.r) {
            try {
              await provider.remove(fileName(id), rec.r, 'lyricon: smazáno – ' + (rec.t || id));
            } catch (e) {
              if (!(e instanceof SyncError) || e.code !== 'conflict') throw e;
              // Mezitím upravená jinde: nemazat, stáhnout zpět.
              const rev = await currentRev(id);
              expect(id, null);
              if (rev === null) return record(id, null);
              await download(id, rev, null, null);
              res.restored.push(id);
              return;
            }
            // Záznam pryč i po Vrátit během mazání: píseň se pak odešle jako nová, nesmaže se.
            record(id, null);
            res.deletedRemote.push(id);
            return;
          }
          await download(id, rem, null, null); // smazaná tady, upravená jinde → vyhrává úprava
          res.restored.push(id);
          return;
        }
        // Záznam bez čekajícího smazání, ale píseň místně chybí (smazaná mimo synchronizaci):
        // nic se neztratí, stáhne se zpět; chybí-li i u poskytovatele, záznam pryč.
        if (rem === null) {
          if (held.has(id)) res.held.push(id);
          else record(id, null);
          return;
        }
        await download(id, rem, null, null);
      }

      try {
        // Jiné úložiště (repo, větev, složka) = staré záznamy neplatí, začíná se slučováním.
        const of = provider.kind + ':' + provider.id();
        if (storage.getItem(OF_KEY) !== of) {
          for (const k of syncKeys(storage)) if (k.startsWith(REC_PREFIX)) storage.removeItem(k);
          storage.removeItem(DIRTY_KEY);
          setItem(OF_KEY, of);
        }
        const fresh = storage.getItem(DIRTY_KEY) !== null;
        setItem(DIRTY_KEY, '1');
        // Záznamy z doby před výpisem: co se zapíše až během výpisu, je novější než výpis.
        for (let i = 0; i < storage.length; i++) {
          const k = storage.key(i);
          if (k && k.startsWith(REC_PREFIX)) seen.set(k.slice(REC_PREFIX.length), storage.getItem(k));
        }
        const listing = await provider.list({ fresh });

        /** @type {Map<string, string> | null} */
        let remote = null;
        if (listing.changed === false) res.unchanged = true;
        else {
          remote = new Map();
          for (const f of listing.files || []) {
            const id = idOf(f.name);
            if (id) remote.set(id, f.rev);
          }
        }

        /** @type {Set<string>} */
        const ids = new Set();
        /** @type {string[]} */
        const synced = [];
        for (let i = 0; i < storage.length; i++) {
          const k = storage.key(i);
          if (k && k.startsWith(SONG)) ids.add(k.slice(SONG.length));
        }
        for (const [id, raw] of seen) {
          ids.add(id);
          const rec = parseRecord(raw);
          if (rec && !rec.d) synced.push(id);
        }
        if (remote) for (const id of remote.keys()) ids.add(id);

        // Pojistka hromadného mazání (4.3): přejmenovaná složka, jiná větev, ruční úklid.
        /** @type {Set<string>} */
        let held = new Set();
        if (remote) {
          const r = remote;
          const missing = synced.filter((id) => !r.has(id));
          if (missing.length > MASS_MIN && missing.length * 2 > synced.length && !opts.confirmMassDelete) {
            held = new Set(missing);
            res.massDelete = missing.length;
            clean = false;
          }
        }

        for (const id of [...ids].sort()) {
          if (!U.SONG_ID_RE.test(id)) continue;
          try {
            await handle(id, remote, held);
          } catch (e) {
            if (e instanceof Skip) {
              res.skipped.push(id);
              clean = false;
            } else if (e instanceof Broken) res.broken.push(fileName(id));
            else throw e;
          }
        }
        if (clean) storage.removeItem(DIRTY_KEY);
      } catch (e) {
        if (e instanceof SyncError) res.error = e;
        else {
          // Chyba mimo poskytovatele (chyba programu): kód jako u serveru, původ pro ladění.
          res.error = new SyncError('gh-server');
          res.error.cause = e;
        }
      }
      return res;
    }

    return {
      /**
       * Jeden průchod synchronizace. Běží-li v této instanci, vrátí běžící; běží-li v jiné kartě
       * (Web Locks), vrátí výsledek s `busy`. Chyby poskytovatele jsou v `error` (průchod skončí,
       * co se stihlo, zůstane zapsané).
       * @param {{ confirmMassDelete?: boolean }} [opts] confirmMassDelete = uživatel potvrdil
       *   smazání přes pojistku hromadného mazání
       * @returns {Promise<SyncResult>}
       */
      run(opts = {}) {
        if (running) return running;
        const go = () => pass(opts);
        const p = env.locks
          ? env.locks.request(LOCK_NAME, { ifAvailable: true }, async (lock) => {
            if (lock) return go();
            const r = emptyResult();
            r.busy = true;
            return r;
          })
          : go();
        running = p.finally(() => {
          running = null;
        });
        return running;
      },
      /**
       * Počet neodeslaných písní (otisk ≠ `h` nebo bez záznamu; nedotčená ukázka se nepočítá) a
       * čekajících smazání. Pro „3 změny čekají na připojení“ a varování při odpojení (UX 6.1).
       */
      async pending() {
        let n = 0;
        for (let i = 0; i < storage.length; i++) {
          const k = storage.key(i);
          if (!k) continue;
          if (k.startsWith(REC_PREFIX)) {
            const rec = parseRecord(storage.getItem(k));
            if (rec && rec.d && storage.getItem(SONG + k.slice(REC_PREFIX.length)) === null) n++;
            continue;
          }
          if (!k.startsWith(SONG)) continue;
          const id = k.slice(SONG.length);
          let song;
          try {
            song = (await LC.codec.decode(storage.getItem(k) || '')).song;
          } catch {
            continue;
          }
          const rec = readRecord(id);
          if (!rec) {
            if (!isUntouchedDemo(song)) n++;
          } else if (rec.h !== (await fingerprint(song))) n++;
        }
        return n;
      },
      /**
       * Smazání písně v knihovně: je-li u poskytovatele, smaže se tam při dalším průchodu.
       * @param {string} id @param {string} [title] název pro zprávu commitu
       */
      markDeleted(id, title) {
        const rec = readRecord(id);
        if (!rec) return;
        /** @type {SyncRecord} */
        const next = { r: rec.r, d: 1 };
        if (rec.h) next.h = rec.h;
        if (title) next.t = U.cutChars(title, 80);
        writeRecord(id, next);
      },
      /** Vrátit po smazání (před synchronizací). @param {string} id */
      unmarkDeleted(id) {
        const rec = readRecord(id);
        if (!rec || !rec.d) return;
        /** @type {SyncRecord} */
        const next = { r: rec.r };
        if (rec.h) next.h = rec.h;
        writeRecord(id, next);
      },
      /** Otisk písně (pro testy a UI). @param {Song} song */
      fingerprint,
    };
  }

  const api = {
    createSync, forget, fileName, idOf, fileText, fingerprintInput, parseRecord, fnv, SyncError,
    CONFIG_KEY, REC_PREFIX, OF_KEY, DIRTY_KEY, LOCK_NAME, MASS_MIN,
  };
  LC.sync = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
