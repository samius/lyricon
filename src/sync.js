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
//  - `lyricon:sync-broken` = {jméno souboru: rev} poškozených souborů z posledního úplného výpisu:
//    při „beze změny“ se hlásí dál (UI je ukazuje trvale) a stejná verze se znovu nečte.
//  - Rozhodnutí po písních podle tabulky 4.1; konflikt = kopie „… (souběžná úprava 26. 12.)“, verze
//    poskytovatele zůstává pod původním id (4.2); úprava vyhrává nad smazáním; pojistka hromadného
//    mazání (4.3); slučování bez záznamů nic nemaže (4.4).
//  - Souběžná úprava, kterou jde bezpečně sloučit (LC.merge.forSync: obě strany oproti poslední
//    dorovnané verzi jen přidávaly, žádný spor hlavní volby ani názvu), se místo kopie sloučí:
//    verze z repu zůstává základem i s ID, doplní se místní přídavky a výsledek se hned odešle.
//    Poslední dorovnaná verze se čte od poskytovatele podle `r` záznamu a musí mít otisk `h`.
//    Kde to nejde (chybí záznam nebo base, něco ubráno, spor, limit, nejednoznačné párování), kopie.
//  - Každý zápis do localStorage po await znovu ověří, že je tam pořád URL, ze které průchod vyšel
//    (souběžná karta, editor v této kartě). Když ne, píseň přeskočí (dorovná ji další průchod).
//  - Dva průchody naráz: v jedné instanci se sdílí běžící průchod; mezi kartami zámek Web Locks
//    (`env.locks` = navigator.locks), druhá karta dostane `busy`. Bez Web Locks se nic neztratí:
//    zápis k poskytovateli hlídá rev a stejný obsah není konflikt.
//  - stop() (odpojení): běžící průchod od té chvíle nic nezapíše do localStorage (každý zápis vyhodí
//    SyncError('stopped')) a skončí; idle() počká, až doběhne.
//  - Víc knihoven (Moje písně + knihovny kapel, src/libs.js): každá synchronizuje zvlášť ve svém
//    jmenném prostoru klíčů `ns` (keysFor). `ns = ""` = Moje písně s klíči přesně jako dřív,
//    knihovna kapely `lyricon:sync@<ns>…` a zámek `lyricon-sync@<ns>`. Průchod bere jen místní písně,
//    pro které platí env.member(id); stažená nová píseň kapely dostane `lyricon:in:<id>` = ns ještě
//    před klíčem písně. Soubor, jehož id je místně v jiné knihovně, se nestahuje (`duplicate`).
//  - Přesun mezi knihovnami (src/libs.js transfer): zdroj má záznam s čekajícím smazáním a `m` =
//    „<nové id>@<cílová knihovna>“. Soubor ve zdroji se smaže, až má cílová píseň záznam (je
//    odeslaná); do té doby smazání čeká (`moving`). Když cílová píseň zmizela bez odeslání
//    (vrácený přesun, odpojená knihovna), smazání se zruší a píseň se do zdroje vrátí (`unmoved`).
// Čistá logika bez DOM a bez sítě, testuje se v Node s falešným poskytovatelem (test/fake-provider.js).
(function (LC) {
  'use strict';
  const U = LC.util;
  const C = LC.canon;

  const CONFIG_KEY = 'lyricon:sync';
  const REC_PREFIX = 'lyricon:sync:';
  const OF_KEY = 'lyricon:sync-of';
  const DIRTY_KEY = 'lyricon:sync-dirty';
  const BROKEN_KEY = 'lyricon:sync-broken';
  const LOCK_NAME = 'lyricon-sync';
  /** Příslušnost písně ke knihovně kapely (`lyricon:in:<id>` = ns; chybí = Moje písně). */
  const IN_PREFIX = 'lyricon:in:';
  /** Jmenný prostor knihovny kapely: `g<id repa>` (GitHub) nebo `d<id složky>` (Google Disk). */
  const NS_RE = /^(?:g[0-9]{1,20}|d[A-Za-z0-9_-]{1,128})$/;
  /** Záznam čekajícího přesunu: „<nové id>@<cílová knihovna>“ (Moje písně = prázdná). */
  const MOVE_RE = /^([0-9a-z]{6,32})@(.*)$/;
  /**
   * Přesun písně, která ve zdroji ještě nemá záznam (`lyricon:moving:<staré id>` = JSON { m, f }, f =
   * zdrojová knihovna): její první odeslání může právě běžet. Když zápis doběhne a píseň už ve zdroji
   * není, záznam dostane `m` odsud, takže se zdroj smaže až po odeslání cíle. Průchod zdroje značky
   * uklidí na začátku (pod zámkem žádné odeslání neběží).
   */
  const MOVING_PREFIX = 'lyricon:moving:';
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
   * neexistujícího souboru je v pořádku. `size` = velikost souboru v bajtech (větší než
   * LIMITS.fileBytes se nečte, hlásí se jako poškozený).
   * **Poskytovatel vyhazuje jen SyncError** (síťová chyba, TypeError z fetch = `gh-offline`). Jiná
   * výjimka je chyba programu a průchod ji ohlásí jako `gh-server`.
   * Odvozené soubory (volitelný čitelný TXT vedle písně, tech kap. 2) = nepovinné metody
   * `writeDerived(path, text, message)` (přepíše bez kontroly verze, soubor se nikdy nečte) a
   * `removeDerived(path, message)`; `path` je relativní ke kořeni složky poskytovatele (`txt/<id>.txt`),
   * ne ke složce písní. Volá je synchronizace (háček nezávislý na poskytovateli) po odeslání / smazání
   * písně; poskytovatel bez nich TXT neumí. Chyba odvozeného souboru průchod nezastaví (TXT je jen
   * pro čtení na GitHubu, aplikace ho nikdy nečte).
   * Nepovinné `prepare()` se volá na začátku každého průchodu ještě před `id()` (Google Disk: ověří,
   * že složka existuje, jinak najde nebo založí jinou – `id()` se pak změní a záznamy se zahodí, viz
   * výše „jiné úložiště“). `recreated: true` = úložiště se založilo znovu (výsledek to nese v `recreated`),
   * `unified: true` = přešlo se na starší z dvou složek knihovny (výsledek to nese v `unified`).
   * `conflict` se stejnou rev, jakou měl zápis za základ, znamená, že se obsah nezměnil (jen metadata,
   * Google Disk): zápis i smazání se jednou zopakují, kopie nevzniká.
   * @typedef {{
   *   kind: string,
   *   id(): string,
   *   check(): Promise<unknown>,
   *   list(opts?: { fresh?: boolean }): Promise<{ changed: boolean, files?: { name: string, rev: string, size?: number }[] }>,
   *   read(name: string, rev: string): Promise<string>,
   *   write(name: string, text: string, baseRev: string | null, message: string): Promise<{ rev: string }>,
   *   remove(name: string, baseRev: string, message: string): Promise<void>,
   *   writeDerived?(path: string, text: string, message: string): Promise<void>,
   *   removeDerived?(path: string, message: string): Promise<void>,
   *   prepare?(): Promise<{ recreated: boolean, unified?: boolean }>,
   * }} Provider
   *
   * @typedef {{ r: string, h?: string, d?: 1, t?: string, m?: string }} SyncRecord
   *  m = čekající přesun (jen s d): „<nové id>@<cílová knihovna>“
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
   *   merged: { id: string, into: string }[], badLocal: string[], joined: string[], recreated: boolean, unified: boolean,
   *   duplicate: string[], moving: string[], unmoved: { id: string, to: string, lib: string }[],
   *   notes?: string[],
   * }} SyncResult
   *  busy = jiná karta právě synchronizuje (nic se nedělalo); unchanged = poskytovatel hlásil „beze
   *  změny“; downloaded/uploaded = id stažených/odeslaných písní; adopted = stejný obsah na obou
   *  stranách, jen se převzal rev; copies = kopie ze souběhu (id kopie, původní id); deletedLocal =
   *  smazané jinde, tady bez změn; deletedRemote = čekající smazání provedené u poskytovatele; kept =
   *  smazané jinde, ale tady upravené (vrátily se); restored = smazané tady, ale jinde upravené
   *  (stáhly se zpět); broken = jména souborů, které neprošly validací; skipped = id přeskočená kvůli
   *  souběžné změně; held = id zadržená pojistkou; massDelete = kolik dorovnaných písní
   *  u poskytovatele chybí, když zasáhla pojistka (jinak 0); demo = neodeslané nedotčené ukázkové
   *  písně; merged = místní kopie „(z odkazu)“ (s příznakem f) bez záznamu, které jsou stejné jako píseň
   *  u poskytovatele (importer.sameSong), takže se neodeslaly a z knihovny zmizely – píseň v ní
   *  zůstává pod původním id (into); badLocal = poškozené místní záznamy (nikdy se neodešlou ani
   *  nepřepíšou, průchod kvůli nim nezůstane nedokončený); joined = souběžné úpravy sloučené
   *  (LC.merge.forSync) místo kopie – místní píseň je sloučená verze (a je i v uploaded, pokud se
   *  odesílala); recreated = poskytovatel úložiště na začátku průchodu založil znovu (Google Disk: složka
   *  chyběla nebo byla v koši), písně z tohoto zařízení se do něj nahrály; unified = poskytovatel na
   *  začátku průchodu přešel na starší z dvou složek knihovny (Google Disk) a průchod do ní sloučil;
   *  duplicate = id souborů, které jsou místně v jiné knihovně (nestahují se, průchod kvůli nim
   *  nezůstane nedokončený); moving = přesunuté písně, jejichž smazání ve zdroji čeká na odeslání
   *  do cíle; unmoved = přesuny, které se nedokončily a píseň zůstala i ve zdroji (cílová píseň
   *  zmizela bez odeslání, nebo ji mezitím někdo ve zdroji upravil) – to = nové id v cíli, lib =
   *  cílová knihovna; notes = věty pro lištu, které po průchodu doplní aplikace (synchronizace je nepíše).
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
      if (rec.d && typeof o.m === 'string' && MOVE_RE.test(o.m)) rec.m = o.m;
      return rec;
    } catch {
      return null;
    }
  }

  /**
   * Klíče synchronizace jedné knihovny. `""` = Moje písně (`lyricon:sync`, `lyricon:sync:<id>`,
   * `lyricon:sync-of` …, jako dřív), knihovna kapely `lyricon:sync@<ns>`, `lyricon:sync@<ns>:<id>`,
   * `lyricon:sync@<ns>/of`, `/dirty`, `/broken`. Předpona `lyricon:sync@` nezačíná na `lyricon:sync:`
   * ani `lyricon:sync-`, takže úklid Mých písní knihovny kapel nesmaže. ns nesmí obsahovat „:“ ani „/“
   * (NS_RE), takže z klíče jde knihovnu přečíst jednoznačně (nsOfKey) – id složky na Disku smí
   * obsahovat „-“ i končit na „-of“. Neplatné ns = výjimka (chyba programu).
   * @param {string} [ns]
   */
  function keysFor(ns = '') {
    if (!ns) return { config: CONFIG_KEY, rec: REC_PREFIX, of: OF_KEY, dirty: DIRTY_KEY, broken: BROKEN_KEY, lock: LOCK_NAME };
    if (!NS_RE.test(ns)) throw new Error('Neplatný jmenný prostor knihovny');
    const c = CONFIG_KEY + '@' + ns;
    return { config: c, rec: c + ':', of: c + '/of', dirty: c + '/dirty', broken: c + '/broken', lock: LOCK_NAME + '@' + ns };
  }

  /**
   * Knihovna kapely, které patří klíč synchronizace `lyricon:sync@<ns>…` (keysFor), nebo null (klíč
   * Mých písní, cizí nebo neplatný). @param {string} k @returns {string | null}
   */
  function nsOfKey(k) {
    const pre = CONFIG_KEY + '@';
    if (!k.startsWith(pre)) return null;
    const m = /^([^:/]*)(?:$|:[^:/]+$|\/(?:of|dirty|broken)$)/.exec(k.slice(pre.length));
    return m && NS_RE.test(m[1]) ? m[1] : null;
  }

  /** Klíč záznamu písně v knihovně ns. @param {string} ns @param {string} id */
  function recKey(ns, id) {
    return keysFor(ns).rec + id;
  }

  /** Všechny klíče synchronizace knihovny ns (nastavení, záznamy, `of`, `dirty`, `broken`). @param {StorageLike} storage @param {string} [ns] */
  function syncKeys(storage, ns = '') {
    const K = keysFor(ns);
    const keys = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (!k) continue;
      // Moje písně: vše s `lyricon:sync-` (jako dřív). Kapela jen přesně své klíče.
      if (k === K.config || k.startsWith(K.rec) || (ns ? k === K.of || k === K.dirty || k === K.broken : k.startsWith(CONFIG_KEY + '-'))) keys.push(k);
    }
    return keys;
  }

  /**
   * Odpojení: smaže nastavení i všechny záznamy synchronizace knihovny ns (písně v prohlížeči
   * zůstanou). Bez ns Moje písně – knihovny kapel zůstanou. Token je věc kódu nastavení (gh.js),
   * ten ho maže sám.
   * @param {StorageLike} storage @param {string} [ns]
   */
  function forget(storage, ns = '') {
    for (const k of syncKeys(storage, ns)) storage.removeItem(k);
  }

  /**
   * Jmenné prostory, ve kterých má píseň záznam synchronizace (volné id, rozpoznání souboru, který
   * je místně v jiné knihovně). @param {StorageLike} storage @param {string} id @returns {string[]}
   */
  function recordedIn(storage, id) {
    const out = [];
    const tail = ':' + id;
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (!k || !k.endsWith(tail)) continue;
      if (k === REC_PREFIX + id) out.push('');
      else if (k.startsWith(CONFIG_KEY + '@')) {
        const x = k.slice(CONFIG_KEY.length + 1, k.length - tail.length);
        if (NS_RE.test(x)) out.push(x);
      }
    }
    return out;
  }

  /** Rozbor `m` čekajícího přesunu, nebo null. @param {string | undefined} m @returns {{ id: string, to: string } | null} */
  function parseMove(m) {
    const x = m ? MOVE_RE.exec(m) : null;
    if (!x || (x[2] && !NS_RE.test(x[2]))) return null;
    return { id: x[1], to: x[2] };
  }

  /** Značka přesunu písně bez záznamu (MOVING_PREFIX), nebo null. @param {string | null} v @returns {{ m: string, f: string } | null} */
  function parseMoving(v) {
    try {
      const o = v === null ? null : JSON.parse(v);
      if (!U.isObj(o) || typeof o.m !== 'string' || !parseMove(o.m) || typeof o.f !== 'string' || (o.f && !NS_RE.test(o.f))) return null;
      return { m: o.m, f: o.f };
    } catch {
      return null;
    }
  }

  /** Klíče záznamů synchronizace všech knihoven (Moje písně i kapely). @param {StorageLike} storage */
  function allRecordKeys(storage) {
    const out = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (!k) continue;
      const L = nsOfKey(k);
      if (k.startsWith(REC_PREFIX) || (L !== null && k.startsWith(keysFor(L).rec))) out.push(k);
    }
    return out;
  }

  /**
   * Čekající přesuny do knihovny ns, jejichž cílová píseň je odeslaná (sent), se změní na obyčejné
   * smazání zdroje (záznam bez `m`). Volá se, když záznamy cíle zmizí (odpojení knihovny, jiné
   * úložiště): bez záznamu cíle by zdroj přesun zrušil a píseň stáhl zpět, i když ji cíl už má.
   * @param {StorageLike} storage @param {string} ns @param {(id: string) => boolean} sent
   */
  function settleMovesTo(storage, ns, sent) {
    for (const k of allRecordKeys(storage)) {
      const r = parseRecord(storage.getItem(k));
      const mv = r && r.d && r.m ? parseMove(r.m) : null;
      if (!r || !mv || mv.to !== ns || !sent(mv.id)) continue;
      /** @type {SyncRecord} */
      const next = { r: r.r, d: 1 };
      if (r.h) next.h = r.h;
      if (r.t) next.t = r.t;
      storage.setItem(k, JSON.stringify(next));
    }
  }

  /** @returns {SyncResult} */
  function emptyResult() {
    return {
      busy: false, unchanged: false, error: null,
      downloaded: [], uploaded: [], adopted: [], copies: [],
      deletedLocal: [], deletedRemote: [], kept: [], restored: [],
      broken: [], skipped: [], held: [], massDelete: 0, demo: 0, merged: [], badLocal: [], joined: [], recreated: false, unified: false,
      duplicate: [], moving: [], unmoved: [],
    };
  }

  /** Signál „píseň přeskočit, dorovná ji další průchod“ (souběžná změna v úložišti). */
  class Skip extends Error {}
  /** Soubor u poskytovatele neprošel validací (nebo je příliš velký). */
  class Broken extends Error {}
  /** Poškozený místní záznam. */
  class BadLocal extends Error {}

  /** @param {unknown} v @returns {Record<string, string>} */
  function parseBroken(v) {
    try {
      const o = typeof v === 'string' ? JSON.parse(v) : null;
      if (!U.isObj(o)) return {};
      /** @type {Record<string, string>} */
      const out = {};
      for (const [k, r] of Object.entries(o)) if (typeof r === 'string' && idOf(k)) out[k] = r;
      return out;
    } catch {
      return {};
    }
  }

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
   *   connected?: () => boolean,
   *   txt?: (song: Song | null) => string | null,
   *   ns?: string,
   *   member?: (id: string) => boolean,
   * }} env ns = jmenný prostor knihovny (keysFor, výchozí "" = Moje písně); member = patří místní
   *   píseň do této knihovny (výchozí všechny – jen jedna knihovna); txt = text odvozeného čitelného TXT vedle písně, null = vypnuto (tech kap. 2; při
   *   smazání se volá s null a stačí nenull);
   *   connected = je připojení pořád uložené (u GitHubu token); čte se synchronně před
   *   každým zápisem, protože odpojení v jiné kartě ohlásí událost storage až později
   */
  function createSync(env) {
    const ns = env.ns || '';
    const K = keysFor(ns);
    const REC = K.rec;
    const member = env.member || (() => true);
    /** Zastavený průchod (odpojení, jiné nastavení v jiné kartě) už nic nezapíše. */
    let stopped = false;
    /** Úložiště poskytovatele (`lyricon:sync-of`), pro které průchod píše; null = zatím žádný průchod. @type {string | null} */
    let ofNow = null;
    /**
     * Platí připojení i podle úložiště? Odpojení v jiné kartě smaže token a `lyricon:sync-of` hned,
     * ale událost storage dorazí až po chvíli – do té doby by tato karta ještě zapsala píseň a záznam.
     */
    const connected = () => (ofNow === null || env.storage.getItem(K.of) === ofNow) && (!env.connected || env.connected());
    const alive = () => {
      if (!stopped && !connected()) stopped = true;
      if (stopped) throw new SyncError('stopped');
    };
    /** Úložiště, do kterého po stop() nejde zapisovat (zápis vyhodí SyncError('stopped')). @type {StorageLike} */
    const storage = {
      getItem: (k) => env.storage.getItem(k),
      key: (i) => env.storage.key(i),
      get length() {
        return env.storage.length;
      },
      setItem: (k, v) => {
        alive();
        env.storage.setItem(k, v);
      },
      removeItem: (k) => {
        alive();
        env.storage.removeItem(k);
      },
    };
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

    /**
     * Nedotčená ukázková píseň (UX 4.4: do úložiště se neodesílá), dnešní i starší z dřívější verze.
     * @param {Song} song
     */
    function isUntouchedDemo(song) {
      if (song.t === LC.demo.TITLE) {
        if (demoKey === null) demoKey = C.contentKey(LC.demo.create({ now: 0 }));
        if (C.contentKey(song) === demoKey) return true;
      }
      return LC.demo.LEGACY.some((d) => song.t === d.TITLE && C.contentKey(song) === d.KEY);
    }

    /** @param {string} id */
    function readRecord(id) {
      return parseRecord(storage.getItem(REC + id));
    }

    /** @param {string} id @param {SyncRecord | null} rec */
    function writeRecord(id, rec) {
      if (rec) setItem(REC + id, JSON.stringify(rec));
      else storage.removeItem(REC + id);
    }

    /** setItem; plné úložiště ukončí průchod. @param {string} k @param {string} v */
    function setItem(k, v) {
      alive();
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
      return U.newSongId(
        (x) => storage.getItem(SONG + x) !== null || storage.getItem(IN_PREFIX + x) !== null || recordedIn(storage, x).length > 0,
        env.rng,
      );
    }

    /**
     * Píseň knihovny kapely: příslušnost `lyricon:in:<id>` se zapíše před klíčem písně (jiná karta
     * ji tak ani na chvíli neuvidí v Mých písních). V Mých písních nic.
     * @param {string} id
     */
    function claim(id) {
      if (ns && storage.getItem(IN_PREFIX + id) !== ns) setItem(IN_PREFIX + id, ns);
    }

    /** Úklid příslušnosti, když píseň místně není (smazaná). @param {string} id */
    function release(id) {
      if (ns && storage.getItem(SONG + id) === null && storage.getItem(IN_PREFIX + id) === ns) storage.removeItem(IN_PREFIX + id);
    }

    /**
     * Soubor tohoto úložiště, jehož id je místně v jiné knihovně (ruční kopie souborů mezi úložišti):
     * píseň, která sem nepatří, příslušnost k jiné knihovně, nebo záznam jiné knihovny.
     * @param {string} id
     */
    function elsewhere(id) {
      if (storage.getItem(SONG + id) !== null) return !member(id);
      const owner = storage.getItem(IN_PREFIX + id);
      if (owner !== null && owner !== ns) return true;
      return recordedIn(storage, id).some((x) => x !== ns);
    }

    /**
     * Smí se už smazat zdroj přesunu? ready = cílová píseň má záznam (je odeslaná), nebo je cílem
     * Moje písně bez úložiště; wait = cílová píseň čeká na odeslání; gone = cílová píseň zmizela bez
     * odeslání (vrácený přesun, odpojená knihovna) nebo `m` nedává smysl → přesun zrušit. Odeslanou
     * cílovou píseň, která pak zmizela, převede na obyčejné smazání zdroje průchod cíle (dropSent).
     * @param {string} m @returns {'ready' | 'wait' | 'gone'}
     */
    function moveState(m) {
      const mv = parseMove(m);
      if (!mv) return 'gone';
      if (parseRecord(storage.getItem(recKey(mv.to, mv.id)))) return 'ready';
      if (storage.getItem(SONG + mv.id) === null) return 'gone';
      if (!mv.to && storage.getItem(CONFIG_KEY) === null) return 'ready';
      return 'wait';
    }

    /** Značky přesunů písní bez záznamu z této knihovny pryč: pod zámkem teď žádné odeslání neběží. */
    function clearMoving() {
      for (let i = storage.length - 1; i >= 0; i--) {
        const k = storage.key(i);
        if (!k || !k.startsWith(MOVING_PREFIX)) continue;
        const mv = parseMoving(storage.getItem(k));
        if (!mv || mv.f === ns) storage.removeItem(k);
      }
    }

    /**
     * Jeden průchod. onProgress(hotovo, celkem) = průběh stahování (soubory, které se u poskytovatele
     * liší od záznamu: „Načítám písně z GitHubu… 8 z 40“, UX 3.5).
     * @param {{ confirmMassDelete?: boolean, onProgress?: (done: number, total: number) => void }} opts
     * @returns {Promise<SyncResult>}
     */
    async function pass(opts) {
      const res = emptyResult();
      // Úklid značek hned na začátku, i když průchod pak skončí offline nebo chybou (jinak by cíl
      // přesunu zůstal „přesouvá se“). Zastavený průchod (odpojeno) je nechá – uklidí je odpojení.
      if (!stopped && connected()) clearMoving();
      if (env.online && !env.online()) {
        res.error = new SyncError('gh-offline');
        return res;
      }
      /** Průchod byl úplný (smí se smazat K.dirty). */
      let clean = true;
      let freshOf = false;
      /**
       * Záznamy, jak byly při výpisu (a jak je tento průchod zapsal). Záznam, který mezitím zapsal
       * jiný průchod (karta bez Web Locks), je novější než výpis: podle výpisu se o písni nerozhoduje.
       * @type {Map<string, string | null>}
       */
      const seen = new Map();
      /** Velikosti souborů z výpisu (id → bajty). @type {Map<string, number>} */
      const sizes = new Map();
      /** Poškozené soubory z minulého úplného výpisu a z tohoto průchodu (jméno → rev). */
      const prevBroken = parseBroken(storage.getItem(K.broken));
      /** @type {Record<string, string>} */
      const brokenNow = {};
      /** Odložené kopie „(z odkazu)“ (settleCopy). @type {{ id: string, url: string, song: Song, h: string }[]} */
      const later = [];

      /**
       * Pokračuje, jen když je v úložišti pořád URL, ze které průchod vyšel, a záznam z doby výpisu.
       * @param {string} id @param {string | null} url
       */
      function expect(id, url) {
        if (storage.getItem(SONG + id) !== url) throw new Skip();
        if (storage.getItem(REC + id) !== (seen.get(id) ?? null)) throw new Skip();
      }

      /** Zápis záznamu tímto průchodem. @param {string} id @param {SyncRecord | null} rec */
      function record(id, rec) {
        writeRecord(id, rec);
        seen.set(id, storage.getItem(REC + id));
      }

      /** Klíče záznamů (všech knihoven) s čekajícím přesunem sem; načtou se při prvním smazání. @type {string[] | null} */
      let movesHere = null;

      /**
       * Odeslaná píseň zmizela (smazaná tady nebo jiným členem, jiným členem přesunutá dál): záznam
       * pryč a čekající přesuny na ni se změní na obyčejné smazání zdroje (jako libs.disconnect).
       * Jinak by zdroj bez záznamu cíle hlásil gone a smazanou píseň stáhl zpět. Gone tak zůstává
       * jen pro cíl, který se nikdy neodeslal. @param {string} id
       */
      function dropSent(id) {
        if (movesHere === null) {
          movesHere = [];
          for (let i = 0; i < storage.length; i++) {
            const k = storage.key(i);
            const L = k ? nsOfKey(k) : null;
            if (!k || !(k.startsWith(REC_PREFIX) || (L !== null && k.startsWith(keysFor(L).rec)))) continue;
            const r = parseRecord(storage.getItem(k));
            const mv = r && r.d && r.m ? parseMove(r.m) : null;
            if (mv && mv.to === ns) movesHere.push(k);
          }
        }
        for (const k of movesHere) {
          const r = parseRecord(storage.getItem(k));
          const mv = r && r.d && r.m ? parseMove(r.m) : null;
          if (!r || !mv || mv.id !== id || mv.to !== ns) continue;
          /** @type {SyncRecord} */
          const next = { r: r.r, d: 1 };
          if (r.h) next.h = r.h;
          if (r.t) next.t = r.t;
          setItem(k, JSON.stringify(next));
        }
        record(id, null);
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
          // Přesun během prvního odeslání (píseň ještě neměla záznam): m ze značky přesunu.
          const moving = cur ? null : parseMoving(storage.getItem(MOVING_PREFIX + id));
          if (!cur) storage.removeItem(MOVING_PREFIX + id);
          const m = cur && cur.m ? cur.m : moving && moving.f === ns ? moving.m : null;
          if (storage.getItem(SONG + id) === null || (cur && cur.d)) {
            // Smazaná nebo přesunutá během odesílání: čekající přesun (m) zůstane.
            record(id, { r: rev, h, d: 1, t: (cur && cur.t) || U.cutChars(song.t, 80), ...(m ? { m } : {}) });
          } else {
            record(id, { r: rev, h });
            await derived(id, song);
          }
          res.uploaded.push(id);
        } catch (e) {
          if (!(e instanceof SyncError) || e.code !== 'conflict') throw e;
          // Opakovaný souběh (někdo zapisuje pořád dokola): píseň přeskočit, dorovná ji další průchod.
          if (depth > 1) throw new Skip();
          const rev = await currentRev(id);
          if (rev === null) return upload(id, song, h, null, url, depth + 1);
          // Stejná verze obsahu (změnila se jen metadata, Google Disk): zkusit znovu, žádná kopie.
          if (base !== null && rev === base) return upload(id, song, h, base, url, depth + 1);
          return resolve(id, song, h, url, rev, depth + 1);
        }
      }

      /**
       * Odvozený čitelný TXT vedle písně (tech kap. 2, výchozí vypnuto): po odeslání se přepíše,
       * po smazání (song null) smaže. Chyba se jen spolkne – TXT se dorovná příští úpravou písně.
       * @param {string} id @param {Song | null} song
       */
      async function derived(id, song) {
        const p = 'txt/' + id + '.txt';
        try {
          // I chyba převodu na text (env.txt) jen spolkne – píseň už je odeslaná.
          const text = env.txt ? env.txt(song) : null;
          if (text === null) return;
          if (song) {
            if (provider.writeDerived) await provider.writeDerived(p, text, message(song));
          } else if (provider.removeDerived) await provider.removeDerived(p, 'lyricon: smazáno – ' + id);
        } catch (e) {
          if (e instanceof SyncError && e.code === 'stopped') throw e;
          // Odvozený soubor nesmí zastavit synchronizaci písní.
        }
      }

      /**
       * Text souboru v dané verzi a validovaná píseň. Příliš velký soubor ani verze, která byla
       * poškozená už minule, se nečtou (Broken). @param {string} id @param {string} rev
       */
      async function fetchRemote(id, rev) {
        const name = fileName(id);
        const size = sizes.get(id);
        if ((size !== undefined && size > U.LIMITS.fileBytes) || prevBroken[name] === rev) {
          brokenNow[name] = rev;
          throw new Broken();
        }
        try {
          return decodeRemote(id, await provider.read(name, rev));
        } catch (e) {
          if (e instanceof Broken) brokenNow[name] = rev;
          throw e;
        }
      }

      /**
       * Stažení verze `rev` místo místní (url = co tam teď je, null = nic).
       * @param {string} id @param {string} rev @param {string | null} url @param {Song | null} local
       */
      async function download(id, rev, url, local) {
        const remote = await fetchRemote(id, rev);
        const h = await fingerprint(remote);
        const next = await urlFor(withLocalState(remote, local));
        expect(id, url);
        if (url === null) claim(id);
        try {
          replaceSong(id, url, next);
        } catch (e) {
          release(id);
          throw e;
        }
        record(id, { r: rev, h });
        res.downloaded.push(id);
      }

      /**
       * Sloučení souběžné úpravy (LC.merge.forSync), nebo null = udělat kopii. Potřebuje záznam
       * s otiskem a poslední dorovnanou verzi od poskytovatele (podle `r`) se stejným otiskem.
       * @param {string} id @param {Song} local @param {Song} remote @param {string} rev
       * @returns {Promise<{ song: Song, base: Song } | null>}
       */
      async function mergeWith(id, local, remote, rev) {
        const rec = readRecord(id);
        if (!rec || !rec.h || rec.r === rev) return null;
        let base;
        try {
          base = decodeRemote(id, await provider.read(fileName(id), rec.r));
        } catch (e) {
          // Chybějící nebo poškozená stará verze = kopie jako dřív; výpadek sítě ukončí průchod.
          if (e instanceof SyncError && e.code !== 'gh-not-found') throw e;
          return null;
        }
        if ((await fingerprint(base)) !== rec.h) return null;
        const out = LC.merge.forSync(base, strip(local), remote, { now: now() });
        return out.song ? { song: out.song, base } : null;
      }

      /**
       * Místní stav prohlížeče pro sloučenou verzi: ID řádků z base jsou v ní stejné, místní nové
       * řádky dostaly nová ID – výběr na nich by ukazoval jinam, proto se zahodí.
       * @param {Song} local @param {Song} base @returns {Song}
       */
      function keepState(local, base) {
        if (!local.ui) return local;
        /** @type {UiState} */
        const ui = {};
        if (local.ui.w) ui.w = local.ui.w;
        if (local.ui.s && U.has(base.r, local.ui.s)) ui.s = local.ui.s;
        const d = (local.ui.d || []).filter((l) => U.has(base.r, l));
        if (d.length) ui.d = d;
        return { ...local, ui };
      }

      /**
       * Obě strany mají píseň s tímto id a místní se liší od dorovnané (konflikt 4.2, slučování 4.4).
       * Stejný obsah → jen převzít rev. Jde-li bezpečně sloučit (mergeWith), sloučená verze nahradí
       * místní a odešle se. Jinak verze poskytovatele pod původním id, místní jako kopie
       * „(souběžná úprava …)“, která se hned odešle jako nový soubor.
       * @param {string} id @param {Song} song @param {string} h @param {string} url @param {string} rev
       * @param {number} [depth]
       */
      async function resolve(id, song, h, url, rev, depth = 0) {
        const remote = await fetchRemote(id, rev);
        const hr = await fingerprint(remote);
        if (hr === h) {
          expect(id, url);
          record(id, { r: rev, h });
          res.adopted.push(id);
          return;
        }
        const joined = await mergeWith(id, song, remote, rev);
        if (joined) {
          const hm = await fingerprint(joined.song);
          const next = await urlFor(withLocalState(joined.song, keepState(song, joined.base)));
          expect(id, url);
          replaceSong(id, url, next);
          // Dorovnaná je teď verze z repu; sloučená místní se od ní liší, takže když odeslání
          // selže, další průchod ji odešle (nebo znovu sloučí s novější verzí z repu).
          record(id, { r: rev, h: hr });
          // Po 409 na odeslání sloučené verze se může sloučit znovu: píseň se počítá jednou.
          if (!res.joined.includes(id)) res.joined.push(id);
          if (hm !== hr) await upload(id, joined.song, hm, rev, next, depth);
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
        // Synchronně: kopie (ve stejné knihovně), pak verze poskytovatele pod původním id (při chybě
        // kopii vrátit).
        claim(copyId);
        try {
          setItem(SONG + copyId, copyUrl);
          replaceSong(id, url, next);
        } catch (e) {
          storage.removeItem(SONG + copyId);
          release(copyId);
          throw e;
        }
        record(id, { r: rev, h: hr });
        // Sloučená verze se po 409 nakonec nedala sloučit s novější: hlásí se jen kopie.
        res.joined = res.joined.filter((j) => j !== id);
        res.copies.push({ id: copyId, from: id });
        await upload(copyId, copy, hc, null, copyUrl, depth);
      }

      /**
       * Odložená kopie (handle): je-li stejná jako dorovnaný originál v knihovně (importer.sameSong),
       * jen zmizí – obsah je v knihovně pod původním id a v úložišti. Jinak se odešle jako nová.
       * @param {{ id: string, url: string, song: Song, h: string }} c
       */
      async function settleCopy(c) {
        const o = /** @type {string} */ (c.song.o);
        const ourl = storage.getItem(SONG + o);
        const orec = readRecord(o);
        let orig = null;
        if (ourl !== null && orec && !orec.d) {
          try {
            orig = (await LC.codec.decode(ourl)).song;
          } catch {
            orig = null;
          }
        }
        if (orig && orec && orec.h === (await fingerprint(orig)) && LC.importer.sameSong(c.song, orig, C.contentKey(orig))) {
          expect(c.id, c.url);
          if (storage.getItem(SONG + o) !== ourl) throw new Skip();
          if (lastIs(c.url)) setItem(LAST, /** @type {string} */ (ourl));
          storage.removeItem(SONG + c.id);
          res.merged.push({ id: c.id, into: o });
          return;
        }
        await upload(c.id, c.song, c.h, null, c.url);
      }

      /** Smazání místní písně, kterou smazalo jiné zařízení. @param {string} id @param {string} url */
      function deleteLocal(id, url) {
        expect(id, url);
        if (lastIs(url)) storage.removeItem(LAST);
        storage.removeItem(SONG + id);
        release(id);
        dropSent(id);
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
        if (storage.getItem(REC + id) !== (seen.get(id) ?? null)) throw new Skip();
        const rec = readRecord(id);
        // Beze změny od minula: u poskytovatele je to, co říkají záznamy.
        const rem = remote ? (remote.has(id) ? /** @type {string} */ (remote.get(id)) : null) : rec ? rec.r : null;

        // Píseň (nebo její id) je místně v jiné knihovně: sem nepatří, nic se nestahuje ani nemaže.
        if (url !== null ? !member(id) : !rec && rem !== null && elsewhere(id)) {
          res.duplicate.push(id);
          return;
        }

        if (url !== null) {
          let song;
          try {
            song = (await LC.codec.decode(url)).song;
          } catch {
            // Poškozený místní záznam se nikdy nepřepíše ani neodešle.
            throw new BadLocal();
          }
          const h = await fingerprint(song);
          if (!rec) {
            if (rem === null) {
              // Ukázka a slučování kopií „(z odkazu)“ jen v Mých písních.
              if (!ns && isUntouchedDemo(song)) {
                res.demo++;
                return;
              }
              // Kopie „(z odkazu)“ písně, která u poskytovatele je: o ní se rozhodne až po
              // dorovnání originálu (stejná = žádný duplikát v úložišti, tech 4.4). Jen kopie
              // s příznakem f (vznikla z odkazu nebo souboru); duplikát ani kopie ze souběhu ho
              // nemají, takže nikdy nesplynou, ani když mají stejný název a obsah.
              if (!ns && song.f && song.o && song.o !== id && (remote ? remote.has(song.o) : !!parseRecord(seen.get(song.o) ?? null))) {
                later.push({ id, url, song, h });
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
          const mv = rec.m ? parseMove(rec.m) : null;
          if (rem === null) {
            dropSent(id);
            return release(id);
          }
          if (rem === rec.r && rec.m) {
            // Přesun: zdroj se smaže až po zápisu do cíle.
            const st = moveState(rec.m);
            if (st === 'wait') {
              res.moving.push(id);
              return;
            }
            if (st === 'gone') {
              // Cílová píseň zmizela bez odeslání: přesun se ruší, píseň se do zdroje vrátí.
              await download(id, rem, null, null);
              res.unmoved.push({ id, to: mv ? mv.id : '', lib: mv ? mv.to : '' });
              return;
            }
          }
          if (rem === rec.r) {
            try {
              await provider.remove(fileName(id), rec.r, 'lyricon: smazáno – ' + (rec.t || id));
            } catch (e) {
              if (!(e instanceof SyncError) || e.code !== 'conflict') throw e;
              // Mezitím upravená jinde: nemazat, stáhnout zpět.
              let rev = await currentRev(id);
              if (rev === rec.r) {
                // Stejná verze obsahu (jen metadata, Google Disk): smazání ještě jednou.
                try {
                  await provider.remove(fileName(id), rec.r, 'lyricon: smazáno – ' + (rec.t || id));
                  rev = null;
                } catch (e2) {
                  if (!(e2 instanceof SyncError) || e2.code !== 'conflict') throw e2;
                  rev = await currentRev(id);
                  if (rev === rec.r) throw new Skip();
                }
                if (rev === null) {
                  dropSent(id);
                  release(id);
                  res.deletedRemote.push(id);
                  await derived(id, null);
                  return;
                }
              }
              expect(id, null);
              if (rev === null) {
                dropSent(id);
                return release(id);
              }
              await download(id, rev, null, null);
              res.restored.push(id);
              if (mv) res.unmoved.push({ id, to: mv.id, lib: mv.to });
              return;
            }
            // Záznam pryč i po Vrátit během mazání: píseň se pak odešle jako nová, nesmaže se.
            dropSent(id);
            release(id);
            res.deletedRemote.push(id);
            await derived(id, null);
            return;
          }
          await download(id, rem, null, null); // smazaná tady, upravená jinde → vyhrává úprava
          res.restored.push(id);
          if (mv) res.unmoved.push({ id, to: mv.id, lib: mv.to });
          return;
        }
        // Záznam bez čekajícího smazání, ale píseň místně chybí (smazaná mimo synchronizaci):
        // nic se neztratí, stáhne se zpět; chybí-li i u poskytovatele, záznam pryč.
        if (rem === null) {
          if (held.has(id)) res.held.push(id);
          else {
            dropSent(id);
            release(id);
          }
          return;
        }
        await download(id, rem, null, null);
      }

      try {
        // Google Disk: složka existuje? Jinak jiná / nová – id() se změní ještě před sync-of.
        if (provider.prepare) {
          alive();
          const prep = await provider.prepare();
          if (prep && prep.recreated) res.recreated = true;
          if (prep && prep.unified) res.unified = true;
        }
        // Jiné úložiště (repo, větev, složka) = staré záznamy neplatí, začíná se slučováním.
        const of = provider.kind + ':' + provider.id();
        // Odpojení v jiné kartě od minulého průchodu (sync-of pryč nebo jiný) = zastaveno.
        alive();
        ofNow = null;
        if (storage.getItem(K.of) !== of) {
          // Odeslané cíle přesunů sem: zdroj se smaže (jinak by bez záznamu cíle přesun zrušil).
          settleMovesTo(storage, ns, (x) => !!readRecord(x));
          for (const k of syncKeys(storage, ns)) if (k.startsWith(REC)) storage.removeItem(k);
          storage.removeItem(K.dirty);
          storage.removeItem(K.broken);
          for (const k of Object.keys(prevBroken)) delete prevBroken[k];
          setItem(K.of, of);
          // Nové úložiště (i po odpojení a novém připojení): úplný výpis, ETag ze starého
          // připojení by vrátil „beze změny“ a zařízení by zůstalo prázdné.
          freshOf = true;
        }
        ofNow = of;
        clearMoving();
        const fresh = freshOf || storage.getItem(K.dirty) !== null;
        setItem(K.dirty, '1');
        // Záznamy z doby před výpisem: co se zapíše až během výpisu, je novější než výpis.
        for (let i = 0; i < storage.length; i++) {
          const k = storage.key(i);
          if (k && k.startsWith(REC)) seen.set(k.slice(REC.length), storage.getItem(k));
        }
        const listing = await provider.list({ fresh });

        /** @type {Map<string, string> | null} */
        let remote = null;
        if (listing.changed === false) res.unchanged = true;
        else {
          remote = new Map();
          for (const f of listing.files || []) {
            const id = idOf(f.name);
            if (!id) continue;
            remote.set(id, f.rev);
            if (typeof f.size === 'number') sizes.set(id, f.size);
          }
        }

        /** @type {Set<string>} */
        const ids = new Set();
        /** @type {string[]} */
        const synced = [];
        for (let i = 0; i < storage.length; i++) {
          const k = storage.key(i);
          // Písně jiných knihoven průchod nebere (bez záznamu tady o nich nerozhoduje).
          if (k && k.startsWith(SONG) && member(k.slice(SONG.length))) ids.add(k.slice(SONG.length));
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

        /** @param {string} id @param {() => Promise<void>} fn */
        const guarded = async (id, fn) => {
          alive();
          try {
            await fn();
          } catch (e) {
            if (e instanceof Skip) {
              res.skipped.push(id);
              clean = false;
            } else if (e instanceof Broken) res.broken.push(fileName(id));
            else if (e instanceof BadLocal) res.badLocal.push(id);
            else throw e;
          }
        };
        // Průběh: soubory, které se u poskytovatele liší od záznamu (stáhnou se nebo porovnají).
        /** @type {Set<string>} */
        const todo = new Set();
        if (remote) {
          for (const [id, rev] of remote) {
            const rec = parseRecord(seen.get(id) ?? null);
            if (U.SONG_ID_RE.test(id) && (!rec || rec.r !== rev)) todo.add(id);
          }
        }
        let done = 0;
        const progress = opts.onProgress;
        if (progress && todo.size) progress(0, todo.size);
        for (const id of [...ids].sort()) {
          if (!U.SONG_ID_RE.test(id)) continue;
          await guarded(id, () => handle(id, remote, held));
          if (progress && todo.has(id)) progress(++done, todo.size);
        }
        for (const c of later) await guarded(c.id, () => settleCopy(c));
        if (remote) {
          // Úplný výpis: seznam poškozených = co je poškozené teď (opravený soubor z něj zmizí).
          if (Object.keys(brokenNow).length) setItem(K.broken, JSON.stringify(brokenNow));
          else storage.removeItem(K.broken);
        } else {
          // Beze změny: poškozené soubory jsou pořád tam (UI je ukazuje trvale).
          for (const name of Object.keys(prevBroken)) if (!res.broken.includes(name)) res.broken.push(name);
        }
        if (clean) storage.removeItem(K.dirty);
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

    const self = {
      /**
       * Jeden průchod synchronizace. Běží-li v této instanci, vrátí běžící; běží-li v jiné kartě
       * (Web Locks), vrátí výsledek s `busy`. Chyby poskytovatele jsou v `error` (průchod skončí,
       * co se stihlo, zůstane zapsané).
       * @param {{ confirmMassDelete?: boolean, onProgress?: (done: number, total: number) => void }} [opts]
       *   confirmMassDelete = uživatel potvrdil smazání přes pojistku hromadného mazání; onProgress =
       *   průběh stahování
       * @returns {Promise<SyncResult>}
       */
      run(opts = {}) {
        if (stopped) {
          const r = emptyResult();
          r.error = new SyncError('stopped');
          return Promise.resolve(r);
        }
        // Potvrzené mazání přes pojistku se nesmí zahodit: počká na běžící průchod a spustí nový.
        if (running) return opts.confirmMassDelete ? running.then(() => self.run(opts)) : running;
        const go = () => pass(opts);
        const p = env.locks
          ? env.locks.request(K.lock, { ifAvailable: true }, async (lock) => {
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
          if (k.startsWith(REC)) {
            const rec = parseRecord(storage.getItem(k));
            if (rec && rec.d && storage.getItem(SONG + k.slice(REC.length)) === null) n++;
            continue;
          }
          if (!k.startsWith(SONG)) continue;
          const id = k.slice(SONG.length);
          if (!member(id)) continue;
          let song;
          try {
            song = (await LC.codec.decode(storage.getItem(k) || '')).song;
          } catch {
            continue;
          }
          const rec = readRecord(id);
          if (!rec) {
            if (ns || !isUntouchedDemo(song)) n++;
          } else if (rec.h !== (await fingerprint(song))) n++;
        }
        return n;
      },
      /**
       * Smazání písně v knihovně: je-li u poskytovatele, smaže se tam při dalším průchodu.
       * @param {string} id @param {string} [title] název pro zprávu commitu
       */
      markDeleted(id, title) {
        if (stopped || !connected()) return;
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
        if (stopped || !connected()) return;
        const rec = readRecord(id);
        if (!rec || !rec.d) return;
        /** @type {SyncRecord} */
        const next = { r: rec.r };
        if (rec.h) next.h = rec.h;
        writeRecord(id, next);
      },
      /**
       * Zastavit (odpojení): běžící průchod od teď nic nezapíše do úložiště ani nepošle dál
       * (skončí s chybou 'stopped'), další run() nic nedělá. Na doběhnutí počká idle().
       */
      stop() {
        stopped = true;
      },
      /** Doběhl průchod této instance? (Promise se splní, až žádný neběží.) */
      idle() {
        return running ? running.then(() => {}, () => {}) : Promise.resolve();
      },
      /** Otisk písně (pro testy a UI). @param {Song} song */
      fingerprint,
    };
    return self;
  }

  /**
   * Otisk obsahu písně mimo synchronizaci (tech v2.0 11.4/4): stejný jako `h` v záznamech
   * synchronizace, tedy `baseHash` nástrojů MCP (src/actions.js). Nemění se přepnutím pohledu ani
   * synchronizací beze změny.
   * @param {Song} song @param {(text: string) => Promise<string>} [digest]
   */
  function contentHash(song, digest) {
    return (digest || defaultDigest())(fingerprintInput(song));
  }

  const api = {
    createSync, forget, fileName, idOf, fileText, fingerprintInput, contentHash, parseRecord, fnv, SyncError,
    CONFIG_KEY, REC_PREFIX, OF_KEY, DIRTY_KEY, BROKEN_KEY, LOCK_NAME, MASS_MIN,
    IN_PREFIX, NS_RE, MOVING_PREFIX, keysFor, nsOfKey, recKey, recordedIn, parseMove, parseMoving, allRecordKeys, settleMovesTo,
  };
  LC.sync = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
