// @ts-check
// Úložiště a synchronizace s adresou (plán kap. 4.1, 4.2).
//  - localStorage obsahuje VÝHRADNĚ URL: `lyricon:song:<id>` → celá URL písně,
//    `lyricon:last` → URL naposledy otevřené písně. Přehled knihovny vzniká dekódováním.
//  - Po změně: stav v paměti hned, zakódování + replaceState + zápis s debounce 400 ms.
//  - flush() zruší čekání a vrátí Promise zápisu nejnovějšího stavu (pro Sdílet/Kopírovat).
//    Zápisy běží sériově, starší výsledek nikdy nepřepíše novější.
//  - flushSync() při odchodu ze stránky (pagehide, visibilitychange:hidden): async gzip by
//    nedoběhl, takže čekající stav zapíše hned synchronně jako lc1.j; další úprava pak
//    zapíše zase lc1.z. Pozdě doběhlý starší async zápis ho nepřepíše (pořadová čísla).
//  - sessionStorage (jen pro tuto kartu) si pamatuje id písně, kterou karta naposledy
//    uložila. Jen při obnovení stránky (a Zpět/Vpřed, resumeFor) platí: reload může vzít adresu se starším fragmentem, než je v localStorage
//    (URL pro reload se určí na začátku navigace, před pagehide); open() s `resume`
//    pak otevře uloženou novější verzi místo kopie „z odkazu“.
//  - Souběh dvou karet (compare-and-swap, plán 4.3): store si pro každou píseň pamatuje URL, kterou
//    naposledy přečetl nebo zapsal. Když je v localStorage před zápisem jiná (zapsala ji jiná karta),
//    nepřepíše ji: stav této karty uloží jako kopii (nové id, `o` = původní, název „… (souběžná
//    úprava 26. 12.)“) a ohlásí to přes onConflict. Novější verze z druhé karty zůstane.
//  - Podpis (iniciály u poznámek, UX 8.1) je nastavení prohlížeče. I ten je v localStorage jako
//    URL: `lyricon:sign` → adresa aplikace + `#podpis=TK` (prázdné = tip už se neukazuje).
// Závislosti na prohlížeči (localStorage, history, časovače) jdou zvenku, takže modul
// běží i v Node testech nad falešným úložištěm.
(function (LC) {
  'use strict';
  const U = LC.util;

  const SONG_PREFIX = 'lyricon:song:';
  const LAST_KEY = 'lyricon:last';
  const TAB_KEY = 'lyricon:tab';
  const SIGN_KEY = 'lyricon:sign';
  const SIGN_FRAG = 'podpis=';

  /**
   * @typedef {{
   *   getItem(k: string): string | null, setItem(k: string, v: string): void,
   *   removeItem(k: string): void, key(i: number): string | null, readonly length: number
   * }} StorageLike
   *
   * @typedef {'saved' | 'saving' | 'quota' | 'no-storage'} SaveStatus
   */

  /**
   * @param {{
   *   storage: StorageLike | null,
   *   session?: StorageLike | null,
   *   getHref: () => string,
   *   replaceUrl: (url: string) => void,
   *   debounceMs?: number,
   *   onStatus?: (s: SaveStatus) => void,
   *   onConflict?: (copy: Song, originalId: string) => void,
   *   onNew?: (id: string, from: string | null) => void,
   *   now?: () => number,
   *   setTimer?: (fn: () => void, ms: number) => any,
   *   clearTimer?: (t: any) => void,
   * }} env
   */
  function createStore(env) {
    const debounceMs = env.debounceMs === undefined ? 400 : env.debounceMs;
    const setTimer = env.setTimer || ((fn, ms) => setTimeout(fn, ms));
    const clearTimer = env.clearTimer || ((t) => clearTimeout(t));
    const storage = usable(env.storage) ? env.storage : null;
    /** @type {SaveStatus} */
    let status = storage ? 'saved' : 'no-storage';
    /** @type {Song | null} */
    let pending = null;
    /** @type {any} */
    let timer = null;
    /** @type {Promise<void>} */
    let chain = Promise.resolve();
    /** @type {string | null} */
    let lastUrl = null;
    /** Pořadí naplánovaných stavů: poslední naplánovaný a poslední, jehož zápis se zkusil. */
    let seq = 0;
    let writtenSeq = 0;
    /** Pořadí posledního stavu, který je opravdu v úložišti (zápis při plném úložišti ho neposune). */
    let savedSeq = 0;
    /** Pořadové číslo posledního stavu se změnou obsahu (ne jen pohledu nebo výběru). */
    let contentSeq = 0;
    /** @type {Song | null} poslední naplánovaný stav (i když už se zapisuje async) */
    let latest = null;
    /** Stavy do tohoto pořadí patří písni, od které se odešlo (detach): do adresy už nesmí. */
    let detachedSeq = 0;
    /** CAS: id písně → URL, kterou tento store naposledy přečetl nebo zapsal (null = má chybět). */
    /** @type {Map<string, string | null>} */
    const known = new Map();
    /** Písně uložené kvůli souběhu jako kopie: staré id → kopie (pro stavy naplánované předtím). */
    /** @type {Map<string, { id: string, t: string }>} */
    const renamed = new Map();
    const now = env.now || (() => Date.now());

    /** @param {SaveStatus} s */
    function setStatus(s) {
      status = s;
      if (env.onStatus) env.onStatus(s);
    }

    /**
     * Zapíše URL do úložiště; překročení kvóty aplikaci neshodí. Když záznam mezitím změnila jiná
     * karta (není to URL, kterou store zná), nezapíše nic a vrátí 'conflict'. První zápis nové písně
     * nejdřív ohlásí onNew (aplikace zapíše knihovnu písně, src/libs.js); `from` = id písně, ze které
     * vznikla kopie při souběhu.
     * @param {Song} song @param {string} url @param {string | null} [from] @returns {'ok' | 'conflict' | 'fail'}
     */
    function persist(song, url, from = null) {
      if (!storage) return 'ok';
      const key = SONG_PREFIX + song.id;
      try {
        if (known.has(song.id) && storage.getItem(key) !== known.get(song.id)) return 'conflict';
        if (env.onNew && storage.getItem(key) === null) env.onNew(song.id, from);
        storage.setItem(key, url);
        known.set(song.id, url);
        storage.setItem(LAST_KEY, url);
        setStatus('saved');
        return 'ok';
      } catch {
        setStatus('quota');
        return 'fail';
      }
    }

    /** Stav naplánovaný před uložením kopie (souběh) patří kopii. @param {Song} song @returns {Song} */
    function fix(song) {
      const r = renamed.get(song.id);
      if (!r) return song;
      /** @type {Song} */
      const out = { ...song, id: r.id, o: song.id, t: r.t };
      delete out.f;
      return out;
    }

    /** Kopie písně při souběhu dvou karet (nové id, které v úložišti není). @param {Song} song */
    function conflictCopy(song) {
      const id = U.newSongId((x) => !!storage && storage.getItem(SONG_PREFIX + x) !== null);
      /** @type {Song} */
      const copy = { ...song, id, o: song.id, t: conflictTitle(song.t, now()) };
      delete copy.f;
      return copy;
    }

    /**
     * Zápis písně se CAS: při souběhu se uloží kopie (lc1.j synchronně, další úprava zapíše zase z).
     * @param {Song} song @param {string} url
     * @returns {{ song: Song, url: string, ok: boolean }}
     */
    function persistCas(song, url) {
      const res = persist(song, url);
      if (res !== 'conflict') return { song, url, ok: res === 'ok' };
      const copy = conflictCopy(song);
      const curl = LC.codec.withFragment(env.getHref(), LC.codec.encodeSync(copy));
      // Kopii se nepodařilo zapsat (plné úložiště): kopie neexistuje, takže se nic neohlásí a stav
      // dál čeká pod původním id. Další pokus o zápis udělá novou kopii (souběh trvá).
      if (persist(copy, curl, song.id) !== 'ok') return { song, url, ok: false };
      renamed.set(song.id, { id: copy.id, t: copy.t });
      if (env.onConflict) env.onConflict(copy, song.id);
      return { song: copy, url: curl, ok: true };
    }

    /** Zapamatuje si v kartě id uložené písně (pro reload se starším fragmentem). @param {string} id */
    function rememberTab(id) {
      if (!env.session) return;
      try {
        env.session.setItem(TAB_KEY, id);
      } catch {
        /* nedostupné sessionStorage: bez obnovy po reloadu */
      }
    }

    /** @param {Song} song @param {string} frag @param {number} n */
    function commit(song, frag, n) {
      writtenSeq = n;
      const res = persistCas(song, LC.codec.withFragment(env.getHref(), frag));
      // Nepovedený zápis (plné úložiště): stav dál čeká, další flush/flushSync/detach ho zkusí znovu.
      if (res.ok) savedSeq = n;
      lastUrl = res.url;
      env.replaceUrl(res.url);
      rememberTab(res.song.id);
      return res.url;
    }

    /** @param {Song} song @param {number} n */
    async function write(song, n) {
      song = fix(song);
      const frag = await LC.codec.encode(song);
      // Mezitím už zapsal novější stav (flushSync), nebo je tento už uložený → výsledek zahodit.
      // Stejný stav, jehož zápis se nepovedl (plné úložiště), se zkusí znovu.
      if (n < writtenSeq || n <= savedSeq) return lastUrl;
      // Píseň, od které se mezitím odešlo (detach ji už uložil synchronně): zahodit.
      if (n <= detachedSeq) return null;
      return commit(song, frag, n);
    }

    return {
      get status() {
        return status;
      },
      /** URL posledního zápisu. */
      get lastUrl() {
        return lastUrl;
      },
      /** Pořadí posledního naplánovaného stavu: mění se s každou změnou v této kartě (pojistka Sdílet). */
      get seq() {
        return seq;
      },
      /**
       * Naplánuje uložení (debounce). `ui`: mění se jen pohled nebo výběr, ne obsah písně.
       * @param {Song} song @param {{ ui?: boolean }} [opts]
       */
      schedule(song, opts = {}) {
        pending = song;
        latest = song;
        seq++;
        if (!opts.ui) contentSeq = seq;
        if (status === 'saved') setStatus('saving');
        if (timer !== null) clearTimer(timer);
        timer = setTimer(() => {
          timer = null;
          this.flush();
        }, debounceMs);
      },
      /**
       * Uloží nejnovější stav hned a vrátí jeho URL (nebo URL posledního zápisu, když nic nečeká).
       * Nepovedený dřívější zápis (plné úložiště) zkusí znovu.
       * @returns {Promise<string | null>}
       */
      flush() {
        if (timer !== null) {
          clearTimer(timer);
          timer = null;
        }
        // Bez čekajícího stavu zkusí znovu nejnovější stav, jehož zápis se nepovedl (plné úložiště).
        const song = pending || (latest && seq > savedSeq ? latest : null);
        const n = seq;
        pending = null;
        /** @type {Promise<string | null>} */
        const result = chain.then(() => (song ? write(song, n) : lastUrl));
        chain = result.then(() => {}, () => {});
        return result;
      },
      /**
       * Uloží píseň hned (např. po otevření odkazu). `adopt`: píseň se právě otevírá z úložiště,
       * takže její uložená URL je ta, kterou tato karta zná (CAS). true = URL, která je v úložišti
       * teď; řetězec/null = URL, ze které se píseň opravdu přečetla (null = záznam má chybět).
       * @param {Song} song @param {{ adopt?: boolean | string | null }} [opts]
       */
      save(song, opts = {}) {
        if (opts.adopt === true) this.adopt(song.id);
        else if (opts.adopt !== undefined && opts.adopt !== false) this.adopt(song.id, opts.adopt);
        pending = song;
        latest = song;
        seq++;
        contentSeq = seq;
        return this.flush();
      },
      /**
       * Odchod od otevřené písně, když adresa už ukazuje jinam (popstate, hashchange): ještě
       * nezapsaný stav se hned synchronně uloží jen do úložiště (lc1.j, do adresy nikdy) a už
       * běžící async zápis se zahodí, takže pozdě nepřepíše `lyricon:last` ani adresu nové písně.
       * Synchronní: po návratu je stará píseň v úložišti. Zkusí zapsat i stav, jehož dřívější zápis
       * se nepovedl (plné úložiště). Vrací výsledek zápisu (`song` = kopie při souběhu), nebo null,
       * když nebylo co zapsat.
       * @returns {{ song: Song, url: string, ok: boolean } | null}
       */
      detach() {
        if (timer !== null) {
          clearTimer(timer);
          timer = null;
        }
        pending = null;
        const song = latest ? fix(latest) : null;
        latest = null;
        detachedSeq = seq;
        const unsaved = song && seq > savedSeq;
        // Od písně se odchází: další stavy patří jiné písni, tato už nečeká (ani při nepovedeném zápisu).
        writtenSeq = seq;
        savedSeq = seq;
        if (!song || !unsaved) return null;
        return persistCas(song, LC.codec.withFragment(env.getHref(), LC.codec.encodeSync(song)));
      },
      /**
       * Otevřenou píseň smazala jiná karta: ještě nezapsaný stav se zahodí (nic se nezapíše, ani
       * pozdě doběhlý async zápis), aby se smazaná píseň další úpravou neuložila zpět.
       */
      drop() {
        if (timer !== null) {
          clearTimer(timer);
          timer = null;
        }
        pending = null;
        latest = null;
        detachedSeq = seq;
        writtenSeq = seq;
        savedSeq = seq;
      },
      /**
       * Synchronní zápis při odchodu ze stránky: když nejnovější stav ještě není zapsaný
       * (čeká na debounce nebo na async gzip, nebo se jeho zápis nepovedl), zapíše ho hned jako lc1.j.
       * @returns {string | null} URL zápisu, nebo null, když nebylo co zapsat
       */
      flushSync() {
        if (timer !== null) {
          clearTimer(timer);
          timer = null;
        }
        pending = null;
        if (!latest || seq <= savedSeq) return null;
        const song = fix(latest);
        return commit(song, LC.codec.encodeSync(song), seq);
      },
      /**
       * Zapíše jinou než otevřenou píseň (přejmenování nebo duplikát v knihovně). Adresu, kartu
       * ani `lyricon:last` nemění. Vrací URL, nebo null, když se zápis nepovedl (kvóta).
       * @param {Song} song
       */
      async put(song) {
        const url = LC.codec.withFragment(env.getHref(), await LC.codec.encode(song));
        if (!storage) return null;
        try {
          storage.setItem(SONG_PREFIX + song.id, url);
          known.set(song.id, url);
          return url;
        } catch {
          setStatus('quota');
          return null;
        }
      },
      /**
       * Zapíše novou píseň jen tehdy, když její klíč v úložišti ještě není (obnovení ze zálohy).
       * Volné místo se ověřuje synchronně až po zakódování, těsně před zápisem: píseň, kterou
       * mezitím uložila jiná karta, se nikdy nepřepíše.
       * @param {Song} song
       * @returns {Promise<{ result: 'ok', url: string } | { result: 'taken' | 'failed', url: null }>}
       *   taken = klíč je obsazený, failed = úložiště chybí nebo je plné
       */
      async putNew(song) {
        const url = LC.codec.withFragment(env.getHref(), await LC.codec.encode(song));
        if (!storage) return { result: 'failed', url: null };
        try {
          if (storage.getItem(SONG_PREFIX + song.id) !== null) return { result: 'taken', url: null };
          storage.setItem(SONG_PREFIX + song.id, url);
          known.set(song.id, url);
          return { result: 'ok', url };
        } catch {
          setStatus('quota');
          return { result: 'failed', url: null };
        }
      },
      /**
       * Zapíše jinou než otevřenou píseň jen tehdy, když je v úložišti pořád `expect` (URL, ze které
       * se píseň přečetla) – compare-and-swap pro akce (src/actions.js). Kontrola je synchronní až
       * po zakódování, těsně před zápisem. Adresu, kartu ani `lyricon:last` nemění.
       * @param {Song} song @param {string} expect
       * @returns {Promise<'ok' | 'conflict' | 'failed'>} conflict = záznam mezitím změnila jiná karta
       */
      async replace(song, expect) {
        const url = LC.codec.withFragment(env.getHref(), await LC.codec.encode(song));
        if (!storage) return 'failed';
        try {
          if (storage.getItem(SONG_PREFIX + song.id) !== expect) return 'conflict';
          storage.setItem(SONG_PREFIX + song.id, url);
          // `known` (CAS otevřené písně) se tu nemění: když uživatel tutéž píseň otevřel během
          // await kódování, zná editor adresu, ze které ji přečetl, a jeho další zápis tak skončí
          // jako kopie (souběh), místo aby tiše přepsal tento zápis.
          return 'ok';
        } catch {
          setStatus('quota');
          return 'failed';
        }
      },
      /** Uložená URL písně, nebo null. @param {string} id */
      urlOf(id) {
        return storage ? storage.getItem(SONG_PREFIX + id) : null;
      },
      /**
       * Smaže píseň z knihovny (a `lyricon:last`, když ukazuje na ni). Vrací, co bylo smazáno,
       * pro Vrátit (restore).
       * @param {string} id
       * @returns {{ id: string, url: string | null, last: string | null }}
       */
      remove(id) {
        /** @type {{ id: string, url: string | null, last: string | null }} */
        const out = { id, url: null, last: null };
        if (!storage) return out;
        const url = storage.getItem(SONG_PREFIX + id);
        out.url = url;
        const last = storage.getItem(LAST_KEY);
        if (last && url && LC.codec.extractFragment(last) === LC.codec.extractFragment(url)) {
          out.last = last;
          storage.removeItem(LAST_KEY);
        }
        storage.removeItem(SONG_PREFIX + id);
        known.set(id, null);
        // Smazaná otevřená píseň: nezapsaný stav (např. po plném úložišti) se zahodí, aby ho další
        // flush/detach nezapsal zpět pod původním id.
        if (latest && fix(latest).id === id) this.drop();
        return out;
      },
      /** Vrátí smazanou píseň. @param {{ id: string, url: string | null, last: string | null }} removed */
      restore(removed) {
        if (!storage || !removed.url) return;
        try {
          storage.setItem(SONG_PREFIX + removed.id, removed.url);
          known.set(removed.id, removed.url);
          if (removed.last) storage.setItem(LAST_KEY, removed.last);
        } catch {
          setStatus('quota');
        }
      },
      /**
       * Píseň se otevírá z úložiště: její URL tam (nebo `url`, ze které se právě přečetla) je
       * výchozí bod pro CAS.
       * @param {string} id @param {string | null} [url]
       */
      adopt(id, url) {
        // Původní píseň se otevírá znovu (výslovně): její stavy už do kopie ze souběhu nepatří.
        renamed.delete(id);
        if (!storage) return;
        known.set(id, url !== undefined ? url : storage.getItem(SONG_PREFIX + id));
      },
      /**
       * Změnila uloženou píseň jiná karta (v úložišti je jiná URL, než kterou tato karta zná)?
       * @param {string} id
       */
      changedElsewhere(id) {
        if (!storage || !known.has(id)) return false;
        return storage.getItem(SONG_PREFIX + id) !== known.get(id);
      },
      /** Nic nečeká na zápis (žádná neuložená změna v této kartě). */
      get idle() {
        return timer === null && pending === null && seq <= savedSeq;
      },
      /**
       * Čeká na zápis změna obsahu (úprava uživatele nebo AI), ne jen změna pohledu či výběru? Tu
       * nejde zahodit, když synchronizace přinese novější verzi z jiného zařízení.
       */
      get contentPending() {
        return contentSeq > savedSeq;
      },
      /**
       * Změnu obsahu se nepodařilo zapsat, protože je úložiště plné (ne jen čeká na zápis, třeba
       * úprava od AI, která přišla během zápisu).
       */
      get quotaPending() {
        return contentSeq > savedSeq && status === 'quota';
      },
      /**
       * Podpis u poznámek (UX 8.1) zapamatovaný v tomto prohlížeči. `set` = už ho někdo zadal nebo
       * uložil poznámku bez podpisu (tip se pak neukazuje).
       * @returns {{ sign: string, set: boolean }}
       */
      readSign() {
        if (!storage) return { sign: '', set: false };
        try {
          const url = storage.getItem(SIGN_KEY);
          if (url === null) return { sign: '', set: false };
          const frag = LC.codec.extractFragment(url);
          let sign = '';
          if (frag.startsWith(SIGN_FRAG)) {
            try {
              sign = U.cleanSign(decodeURIComponent(frag.slice(SIGN_FRAG.length)));
            } catch {
              sign = '';
            }
          }
          return { sign, set: true };
        } catch {
          return { sign: '', set: false };
        }
      },
      /** Zapamatuje podpis (i prázdný). @param {string} sign */
      writeSign(sign) {
        if (!storage) return;
        try {
          storage.setItem(SIGN_KEY, LC.codec.withFragment(env.getHref(), SIGN_FRAG + encodeURIComponent(U.cleanSign(sign))));
        } catch {
          /* plné úložiště: podpis jen do konce relace (hlášku dá ukládání písně) */
        }
      },
      /** Id písně, kterou tato karta naposledy uložila (sessionStorage), nebo null. */
      tabSongId() {
        if (!env.session) return null;
        try {
          return env.session.getItem(TAB_KEY);
        } catch {
          return null;
        }
      },
      /**
       * Písně v knihovně, nejnovější první. Poškozené záznamy vrací zvlášť (nic se nemaže).
       * @returns {Promise<{ songs: { song: Song, url: string }[], broken: { key: string, error: string }[] }>}
       */
      async library() {
        const songs = [];
        const broken = [];
        if (!storage) return { songs, broken };
        for (const key of songKeys(storage)) {
          const url = storage.getItem(key);
          try {
            const { song } = await LC.codec.decode(url || '');
            songs.push({ song, url: /** @type {string} */ (url) });
          } catch (e) {
            broken.push({ key, error: e instanceof U.LcError ? e.code : 'error' });
          }
        }
        songs.sort((a, b) => b.song.u - a.song.u);
        return { songs, broken };
      },
      /** URL naposledy otevřené písně. */
      lastOpened() {
        return storage ? storage.getItem(LAST_KEY) : null;
      },
      /**
       * Otevře odkaz/fragment podle pravidel kap. 4.3 a uloží výsledek.
       * `resume`: id písně, kterou tato karta sama uložila (start stránky po reloadu), nebo '*'
       * (Zpět/Vpřed mezi písněmi uvnitř aplikace). Je-li v odkazu
       * stejné id a v knihovně stejně nová nebo novější verze, jde o starší fragment z reloadu
       * → otevře se uložená verze (kind 'resume'), žádná kopie.
       * @param {string} input
       * @param {{ now?: number, rng?: () => number, resume?: string | null }} [opts]
       */
      async open(input, opts = {}) {
        return this.openDecoded(await LC.codec.decode(input), opts);
      },
      /**
       * Jako open(), ale nad už dekódovanou písní (soubor .lyricon).
       * @param {{ song: Song, warnings: { code: string, count: number }[] }} decoded
       * @param {{ now?: number, rng?: () => number, resume?: string | null }} [opts]
       */
      async openDecoded(decoded, opts = {}) {
        const lib = await this.library();
        const inc = decoded.song;
        const mine = opts.resume && (opts.resume === '*' || opts.resume === inc.id) ? lib.songs.find((x) => x.song.id === inc.id) : undefined;
        if (mine && mine.song.u >= inc.u) {
          // CAS proti URL, ze které se knihovna přečetla, ne proti té, co je v úložišti teď
          // (jiná karta mohla píseň uložit během dekódování knihovny → kopie ze souběhu).
          const url = await this.save(mine.song, { adopt: mine.url });
          return { kind: /** @type {const} */ ('resume'), song: mine.song, url, warnings: decoded.warnings };
        }
        const res = LC.importer.resolve(lib.songs.map((x) => x.song), inc, opts);
        const known = res.kind === 'same' || res.kind === 'merge' ? lib.songs.find((x) => x.song.id === res.song.id) : undefined;
        // Sloučení: otevře se moje píseň beze změny (uloží se stejná URL, jako po otevření z knihovny).
        const url = await this.save(res.song, { adopt: known ? known.url : null });
        return { ...res, url, warnings: decoded.warnings };
      },
      /**
       * „Otevřít jako kopii“ místo sloučení (UX sloučení 3.1 bod 5): dřívější chování otevření odkazu.
       * @param {{ song: Song, warnings: { code: string, count: number }[] }} decoded
       * @param {{ now?: number, rng?: () => number }} [opts]
       */
      async openCopy(decoded, opts = {}) {
        const lib = await this.library();
        const res = LC.importer.copyFor(lib.songs.map((x) => x.song), decoded.song, opts);
        const url = await this.save(res.song, { adopt: null });
        return { ...res, url, warnings: decoded.warnings };
      },
    };
  }

  /** Název kopie při souběhu dvou karet. @param {string} t @param {number} ms */
  function conflictTitle(t, ms) {
    const suffix = ' (souběžná úprava ' + U.shortDate(ms) + ')';
    return U.cutChars(t || 'Bez názvu', U.LIMITS.title - suffix.length) + suffix;
  }

  /** @param {StorageLike} storage */
  function songKeys(storage) {
    const keys = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && k.startsWith(SONG_PREFIX)) keys.push(k);
    }
    return keys;
  }

  /** Je úložiště použitelné (soukromé okno, zakázané cookies → ne)? @param {StorageLike | null} s */
  function usable(s) {
    if (!s) return false;
    try {
      const k = 'lyricon:probe';
      s.setItem(k, '1');
      s.removeItem(k);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Úložiště v prohlížeči, nebo null, když přístup k němu hodí výjimku.
   * @returns {StorageLike | null}
   */
  function browserStorage() {
    try {
      return globalThis.localStorage || null;
    } catch {
      return null;
    }
  }

  /** sessionStorage v prohlížeči, nebo null. @returns {StorageLike | null} */
  function browserSession() {
    try {
      return globalThis.sessionStorage || null;
    } catch {
      return null;
    }
  }

  /**
   * Obnova uložené verze při startu jen po obnovení stránky nebo Zpět/Vpřed v prohlížeči.
   * Běžná navigace na starou záložku ve stejné kartě se řídí pravidly
   * otevření odkazu (kopie, plán 4.3).
   * @param {string | undefined} navType PerformanceNavigationTiming.type
   * @param {string | null} tabId id písně, kterou karta naposledy uložila
   */
  function resumeFor(navType, tabId) {
    return navType === 'reload' || navType === 'back_forward' ? tabId : null;
  }

  /** Typ navigace této stránky (navigate / reload / back_forward / prerender), nebo undefined. */
  function navigationType() {
    try {
      const nav = /** @type {PerformanceNavigationTiming | undefined} */ (performance.getEntriesByType('navigation')[0]);
      return nav ? nav.type : undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * Odpojit a smazat písně i z tohoto zařízení (UX v1.0 6.1). Písně kapel zůstanou, když se nemažou
   * i knihovny kapel (`withBands` false): jejich smazání by se jinak odeslalo do repa. Otevřená
   * píseň, která se smaže, zahodí i nezapsaný stav: nová píseň, kterou plné úložiště nikdy nezapsalo
   * (v knihovně není, remove ji nemine), i píseň kapely smazaná s knihovnami kapel (ty se mažou
   * přímo v úložišti). Jinak by ji další flush/detach zapsal zpět, případně jako kopii při souběhu.
   * @param {ReturnType<typeof createStore>} store
   * @param {{ withBands: boolean, openId: string, isBand: (id: string) => boolean, wipeBands: () => Promise<void> }} o
   */
  async function wipeSongs(store, o) {
    const dropOpen = o.withBands || !o.isBand(o.openId);
    await store.flush();
    if (o.withBands) await o.wipeBands();
    const lib = await store.library();
    const mine = (/** @type {string} */ id) => !o.isBand(id);
    for (const x of lib.songs) if (mine(x.song.id)) store.remove(x.song.id);
    for (const b of lib.broken) {
      const id = b.key.slice(SONG_PREFIX.length);
      if (mine(id)) store.remove(id);
    }
    if (dropOpen) store.drop();
  }

  const api = { createStore, wipeSongs, browserStorage, browserSession, resumeFor, navigationType, conflictTitle, SONG_PREFIX, LAST_KEY, TAB_KEY, SIGN_KEY };
  LC.store = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
