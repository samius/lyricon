// Smoke 48 – synchronizace a přepnutí písně při plném úložišti. Jedna karta (1280×850), plné úložiště
// (setItem písně hází QuotaExceededError) a rozepsaný text, který se nepodařilo zapsat. Synchronizaci
// navodí zápis do úložiště mimo podvržený setItem (window.__set) a lyriconDebug.synced(res).
//  a. Synchronizace smaže otevřenou píseň (smazaná na jiném zařízení, deletedLocal): karta se nezavře,
//     rozepsaný text zůstane, lišta o plném úložišti i se záchranným tlačítkem; soubor se stavem karty
//     a věta „…byla mezitím smazána na jiném zařízení…“. Po uvolnění místa kopie a lišta o smazání,
//     smazaná píseň se nevrátí.
//  b. Synchronizace uloží souběžnou úpravu jako kopii (copies): karta zůstane u rozepsaného textu,
//     soubor s větou „…změnila na jiném zařízení…“, po uvolnění místa kopie s rozepsaným textem a lišta
//     o souběhu s Otevřít verzi z jiného zařízení; verze z jiného zařízení zůstane pod původním id.
//  c. Synchronizace spojí otevřenou píseň s původní písní v knihovně (merged): karta zůstane, soubor
//     s větou „Synchronizace mezitím spojila píseň…“, po uvolnění místa kopie a lišta s Otevřít původní
//     píseň.
//  d. Přepnutí na jinou píseň v knihovně: píseň se nepřepne, lišta o plném úložišti dostane fokus; po
//     uvolnění místa se změny uloží a přepnutí projde.
//  e. Nová prázdná píseň: totéž jako d.
//  f. Zpět v prohlížeči (popstate): píseň se nepřepne, adresa se vrátí na otevřenou píseň, lišta o plném
//     úložišti dostane fokus; po uvolnění místa se změny uloží a Zpět projde.
//  g. Ručně změněná adresa (hashchange na jinou píseň): totéž jako f.
//  h. Jen výběr jiného řádku (změna pohledu, ne obsahu) při plném úložišti: přepnutí v knihovně projde.
//  i. Jen výběr jiného řádku a synchronizace smaže otevřenou píseň: karta ji zavře jako dřív; po uvolnění
//     místa žádná kopie „… (souběžná úprava …)“ nevznikne a smazaná píseň se nevrátí.
//  j. Bez plného úložiště: synchronizace smaže otevřenou píseň, zatímco čeká běžný zápis (psaní během
//     debounce) – karta zůstane na kopii s rozepsaným textem a lišta řekne „smazána na jiném zařízení…
//     kopie“, nepřeskočí na jinou píseň.
// Jen sekce 48: SMOKE_ONLY=48.
'use strict';
const fs = require('node:fs');

/** @param {any} t pomocníci ze smoke.js */
module.exports = async function smokeSyncQuota(t) {
  const { browser, port, check, open, shot, waitFor } = t;
  const base = `http://127.0.0.1:${port}/sub/dir/`;
  const P = 'lyricon:song:';
  const QUOTA = 'Nedaří se ukládat – úložiště prohlížeče je plné. Poslední změny zatím nejsou uložené.';
  const BUTTONS = 'Stáhnout soubor s písní|Uvolnit místo';
  const contexts = [];

  /** Stav lišty a písně v kartě. */
  const state = (p) => p.evaluate(`(() => {
    const n = document.querySelector('#notice');
    const subs = [...n.querySelectorAll('.notice-sub.quota-file')];
    const a = document.activeElement;
    return { kind: n.classList.contains('hidden') ? '' : n.dataset.kind, text: (n.querySelector(':scope > .notice-text') || {}).textContent || '',
      buttons: [...n.querySelectorAll(':scope > button')].map((b) => b.textContent).join('|'), subs: subs.length, sub: subs.length ? subs[0].textContent : '',
      focus: a && a.parentElement === n ? a.textContent : (a ? a.tagName + '.' + a.className : ''),
      id: lyriconDebug.song().id, t: lyriconDebug.song().t, unsaved: JSON.stringify(lyriconDebug.song()).includes('neuloženo') };
  })()`);
  /** Uložená píseň: null, nebo { t, unsaved }. */
  const stored = (p, id) => p.evaluate(`(async () => {
    const u = localStorage.getItem(${JSON.stringify(P)} + ${JSON.stringify(id)});
    if (!u) return null;
    const s = (await LC.codec.decode(u)).song;
    return { t: s.t, unsaved: JSON.stringify(s).includes('neuloženo') };
  })()`);
  /** Karta s ukázkou a druhou písní „Druhá píseň“ v knihovně (stejný obsah jako ukázka). */
  async function setup() {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 850 }, acceptDownloads: true });
    contexts.push(ctx);
    await ctx.addInitScript(() => {
      const set = Storage.prototype.setItem;
      /** @type {any} */ (window).__set = (k, v) => set.call(localStorage, k, v);
      Storage.prototype.setItem = function (k, v) {
        if (/** @type {any} */ (window).__full && String(k).startsWith('lyricon:song:')) throw new DOMException('plné úložiště', 'QuotaExceededError');
        return set.call(this, k, v);
      };
    });
    const { page: b, errors } = await open(ctx, base);
    await b.evaluate(`document.querySelector('#library .demo-song').click()`);
    await waitFor(b, `LC.model.lineOrder(lyriconDebug.song()).length > 4`);
    await b.evaluate('lyriconDebug.flush()');
    const id = await b.evaluate('lyriconDebug.song().id');
    const other = await b.evaluate(`(async () => {
      const s = (await LC.codec.decode(localStorage.getItem(${JSON.stringify(P + id)}))).song;
      const id2 = LC.util.newSongId((x) => localStorage.getItem(${JSON.stringify(P)} + x) !== null);
      window.__set(${JSON.stringify(P)} + id2, LC.codec.withFragment(location.href, await LC.codec.encode({ ...s, id: id2, t: 'Druhá píseň' })));
      await lyriconDebug.synced({});
      return id2;
    })()`);
    await waitFor(b, `!!document.querySelector('#library [data-lfocus="open:${other}"]')`, 5000);
    return { ctx, b, id, other, errs: () => errors };
  }
  const typeB = async (b, text = ' neuloženo') => {
    await b.click('#editor .line .text');
    await b.keyboard.press('End');
    await b.keyboard.type(text);
  };
  const quotaShown = (b) => waitFor(b, `document.querySelector('#notice').dataset.kind === 'quota' && !document.querySelector('#notice').classList.contains('hidden')`, 5000);
  /** Plné úložiště a rozepsaný text, jehož zápis selhal. */
  async function full(b) {
    await b.evaluate('window.__full = true');
    await typeB(b);
    await quotaShown(b);
  }
  /** Klepnutí na Stáhnout soubor s písní v liště: obsah souboru (dekódovaná píseň) a jméno. */
  async function download(b) {
    const [dl] = await Promise.all([b.waitForEvent('download'), b.click('#notice > button:has-text("Stáhnout soubor s písní")')]);
    const text = fs.readFileSync(await dl.path(), 'utf8');
    const s = await b.evaluate(`(() => { const s = LC.codec.decodeFile(${JSON.stringify(text)}).song; return { id: s.id, unsaved: JSON.stringify(s).includes('neuloženo') }; })()`);
    return { name: dl.suggestedFilename(), song: s };
  }
  /** Uvolnění místa a další úprava (zápis projde). */
  async function free(b) {
    await b.evaluate('window.__full = false');
    await typeB(b, ' po uvolnění');
  }
  /** Podsekce: výjimka (např. chybějící tlačítko na liště) je selhaná kontrola, další podsekce běží dál. */
  async function part(name, fn) {
    try {
      await fn();
    } catch (e) {
      check(name + ': bez výjimky', false, String(e && e.message ? e.message.split('\n')[0] : e));
    }
  }
  const kept = (s, id) => s.id === id && s.unsaved && s.kind === 'quota' && s.text === QUOTA && s.buttons === BUTTONS;

  try {
    // ---------- 48a. synchronizace smaže otevřenou píseň ----------
    await part('48a', async () => {
      const { ctx, b, id, errs } = await setup();
      await full(b);
      await b.evaluate(`(async () => { localStorage.removeItem(${JSON.stringify(P + id)}); await lyriconDebug.synced({ deletedLocal: [${JSON.stringify(id)}] }); })()`);
      await b.waitForTimeout(600);
      let s = await state(b);
      check('48a: synchronizace smazala otevřenou píseň při plném úložišti – karta se nezavřela, rozepsaný text zůstal, lišta o plném úložišti se záchranným tlačítkem',
        kept(s, id), JSON.stringify(s));
      const f = await download(b);
      s = await state(b);
      check('48a: soubor = stav karty, věta „…byla mezitím smazána na jiném zařízení…“, fokus na Stáhnout',
        f.song.unsaved && f.song.id === id && s.sub === 'Staženo: ' + f.name + '. Píseň byla mezitím smazána na jiném zařízení. Soubor je verze z této karty, i s tím, co se zatím nepodařilo uložit.'
          && s.focus === 'Stáhnout soubor s písní', JSON.stringify({ f, s }));
      await shot(b, 'sq01-smazana-synchronizaci');
      await free(b);
      await waitFor(b, `document.querySelector('#notice').dataset.kind === 'gone'`, 5000).catch(() => {});
      s = await state(b);
      const copy = await stored(b, s.id);
      check('48a: po uvolnění místa kopie s rozepsaným textem a lišta „Píseň byla mezitím smazána na jiném zařízení… kopie“; smazaná píseň se nevrátila',
        s.id !== id && !!copy && copy.unsaved && /^Píseň byla mezitím smazána na jiném zařízení\. Aby se nic neztratilo, změny z této karty jsou uložené jako kopie „/.test(s.text)
          && (await stored(b, id)) === null, JSON.stringify({ s, copy }));
      await shot(b, 'sq02-smazana-po-uvolneni');
      check('48a: bez chyb konzole', errs().length === 0, errs().join(' | '));
      await ctx.close();
    });

    // ---------- 48b. synchronizace uloží souběžnou úpravu jako kopii ----------
    await part('48b', async () => {
      const { ctx, b, id, errs } = await setup();
      await full(b);
      const syncCopy = await b.evaluate(`(async () => {
        const k = ${JSON.stringify(P + id)};
        const s = (await LC.codec.decode(localStorage.getItem(k))).song;
        const c = LC.util.newSongId((x) => localStorage.getItem(${JSON.stringify(P)} + x) !== null);
        window.__set(${JSON.stringify(P)} + c, LC.codec.withFragment(location.href, await LC.codec.encode({ ...s, id: c, o: s.id, t: LC.store.conflictTitle(s.t, Date.now()) })));
        window.__set(k, LC.codec.withFragment(location.href, await LC.codec.encode({ ...s, t: 'Změna z jiného zařízení' })));
        await lyriconDebug.synced({ copies: [{ id: c, from: s.id }] });
        return c;
      })()`);
      await b.waitForTimeout(600);
      let s = await state(b);
      check('48b: synchronizace uložila souběžnou úpravu jako kopii při plném úložišti – karta zůstala u rozepsaného textu, lišta o plném úložišti se záchranným tlačítkem',
        kept(s, id), JSON.stringify(s));
      const f = await download(b);
      s = await state(b);
      check('48b: soubor = stav karty, věta „…změnila na jiném zařízení…“, fokus na Stáhnout',
        f.song.unsaved && f.song.id === id && s.sub === 'Staženo: ' + f.name + '. Píseň se mezitím změnila na jiném zařízení. Soubor je verze z této karty, takže v něm může zůstat i to, co se tam mezitím smazalo. Než ho pošleš dál, zkontroluj ho.'
          && s.focus === 'Stáhnout soubor s písní', JSON.stringify({ f, s }));
      await shot(b, 'sq03-kopie-synchronizaci');
      await free(b);
      await waitFor(b, `document.querySelector('#notice').dataset.kind === 'conflict'`, 5000).catch(() => {});
      s = await state(b);
      const copy = await stored(b, s.id);
      const orig = await stored(b, id);
      check('48b: po uvolnění místa kopie s rozepsaným textem a lišta o souběhu s Otevřít verzi z jiného zařízení; verze z jiného zařízení zůstala pod původním id',
        s.id !== id && s.id !== syncCopy && !!copy && copy.unsaved && /změnilo jiné zařízení/.test(s.text) && s.buttons.startsWith('Otevřít verzi z jiného zařízení')
          && !!orig && orig.t === 'Změna z jiného zařízení' && !orig.unsaved, JSON.stringify({ s, copy, orig }));
      await shot(b, 'sq04-kopie-po-uvolneni');
      check('48b: bez chyb konzole', errs().length === 0, errs().join(' | '));
      await ctx.close();
    });

    // ---------- 48c. synchronizace spojí otevřenou píseň s původní ----------
    await part('48c', async () => {
      const { ctx, b, id, other, errs } = await setup();
      await full(b);
      await b.evaluate(`(async () => { localStorage.removeItem(${JSON.stringify(P + id)}); await lyriconDebug.synced({ merged: [{ id: ${JSON.stringify(id)}, into: ${JSON.stringify(other)} }] }); })()`);
      await b.waitForTimeout(600);
      let s = await state(b);
      check('48c: synchronizace spojila otevřenou píseň s původní při plném úložišti – karta zůstala u rozepsaného textu, lišta o plném úložišti se záchranným tlačítkem',
        kept(s, id), JSON.stringify(s));
      const f = await download(b);
      s = await state(b);
      check('48c: soubor = stav karty, věta „Synchronizace mezitím spojila píseň s původní písní v knihovně…“, fokus na Stáhnout',
        f.song.unsaved && f.song.id === id && s.sub === 'Staženo: ' + f.name + '. Synchronizace mezitím spojila píseň s původní písní v knihovně. Soubor je verze z této karty, i s tím, co se zatím nepodařilo uložit.'
          && s.focus === 'Stáhnout soubor s písní', JSON.stringify({ f, s }));
      await shot(b, 'sq05-spojena-synchronizaci');
      await free(b);
      await waitFor(b, `document.querySelector('#notice').dataset.kind === 'gone'`, 5000).catch(() => {});
      s = await state(b);
      const copy = await stored(b, s.id);
      check('48c: po uvolnění místa kopie s rozepsaným textem a lišta „Píseň už v knihovně je… kopie“ s Otevřít původní píseň; spojená píseň se nevrátila',
        s.id !== id && s.id !== other && !!copy && copy.unsaved
          && /^Píseň už v knihovně je – synchronizace ji spojila s původní písní\. Aby se nic neztratilo, změny z této karty jsou uložené jako kopie „/.test(s.text)
          && s.buttons.startsWith('Otevřít původní píseň') && (await stored(b, id)) === null, JSON.stringify({ s, copy }));
      await shot(b, 'sq06-spojena-po-uvolneni');
      await b.click('#notice > button:has-text("Otevřít původní píseň")', { timeout: 3000 }).catch(() => {});
      await waitFor(b, `lyriconDebug.song().id === ${JSON.stringify(other)}`, 5000).catch(() => {});
      check('48c: Otevřít původní píseň otevře píseň, se kterou synchronizace spojila', (await state(b)).id === other);
      check('48c: bez chyb konzole', errs().length === 0, errs().join(' | '));
      await ctx.close();
    });

    // ---------- 48d. přepnutí na jinou píseň v knihovně ----------
    await part('48d', async () => {
      const { ctx, b, id, other, errs } = await setup();
      await full(b);
      await b.click(`#library [data-lfocus="open:${other}"]`);
      await b.waitForTimeout(600);
      let s = await state(b);
      check('48d: přepnutí na jinou píseň při plném úložišti – píseň se nepřepnula, rozepsaný text zůstal, fokus na Stáhnout soubor s písní',
        kept(s, id) && s.focus === 'Stáhnout soubor s písní', JSON.stringify(s));
      await shot(b, 'sq07-prepnuti-odmitnuto');
      await free(b);
      await waitFor(b, `document.querySelector('#notice').dataset.kind !== 'quota' || document.querySelector('#notice').classList.contains('hidden')`, 5000).catch(() => {});
      await b.click(`#library [data-lfocus="open:${other}"]`);
      await waitFor(b, `lyriconDebug.song().id === ${JSON.stringify(other)}`, 5000).catch(() => {});
      const back = await stored(b, id);
      check('48d: po uvolnění místa se změny uložily pod původní píseň a přepnutí prošlo', !!back && back.unsaved && (await state(b)).id === other, JSON.stringify(back));
      await shot(b, 'sq08-prepnuti-po-uvolneni');
      check('48d: bez chyb konzole', errs().length === 0, errs().join(' | '));
      await ctx.close();
    });

    // ---------- 48e. nová prázdná píseň ----------
    await part('48e', async () => {
      const { ctx, b, id, errs } = await setup();
      await full(b);
      await b.click('#library .new-song');
      await b.click('[role="menuitem"]:has-text("Prázdná")');
      await b.waitForTimeout(600);
      let s = await state(b);
      check('48e: nová píseň při plném úložišti – nová píseň se neotevřela, rozepsaný text zůstal, fokus na Stáhnout soubor s písní',
        kept(s, id) && s.focus === 'Stáhnout soubor s písní', JSON.stringify(s));
      await shot(b, 'sq09-nova-odmitnuto');
      await free(b);
      await waitFor(b, `document.querySelector('#notice').dataset.kind !== 'quota' || document.querySelector('#notice').classList.contains('hidden')`, 5000).catch(() => {});
      await b.click('#library .new-song');
      await b.click('[role="menuitem"]:has-text("Prázdná")');
      await waitFor(b, `lyriconDebug.song().id !== ${JSON.stringify(id)}`, 5000).catch(() => {});
      const back = await stored(b, id);
      check('48e: po uvolnění místa se změny uložily a nová píseň se otevřela', !!back && back.unsaved, JSON.stringify(back));
      await shot(b, 'sq10-nova-po-uvolneni');
      check('48e: bez chyb konzole', errs().length === 0, errs().join(' | '));
      await ctx.close();
    });

    /** Fragment adresy karty = fragment uložené verze otevřené písně (ne cíle). */
    const hashOf = (b, id) => b.evaluate(`(() => {
      const u = localStorage.getItem(${JSON.stringify(P)} + ${JSON.stringify(id)});
      return LC.codec.extractFragment(location.href) === (u && LC.codec.extractFragment(u));
    })()`);
    /** Po uvolnění místa už nic nečeká na zápis (lišta o plném úložišti pryč). */
    const freed = (b) => waitFor(b, `document.querySelector('#notice').dataset.kind !== 'quota' || document.querySelector('#notice').classList.contains('hidden')`, 5000).catch(() => {});

    // ---------- 48f. Zpět v prohlížeči ----------
    await part('48f', async () => {
      const { ctx, b, id, other, errs } = await setup();
      // Historie: …, druhá píseň, ukázka (otevřená).
      await b.click(`#library [data-lfocus="open:${other}"]`);
      await waitFor(b, `lyriconDebug.song().id === ${JSON.stringify(other)}`, 5000);
      await b.click(`#library [data-lfocus="open:${id}"]`);
      await waitFor(b, `lyriconDebug.song().id === ${JSON.stringify(id)}`, 5000);
      await b.evaluate('lyriconDebug.flush()');
      await full(b);
      await b.evaluate('history.back()');
      await b.waitForTimeout(800);
      let s = await state(b);
      check('48f: Zpět při plném úložišti – píseň se nepřepnula, rozepsaný text zůstal, fokus na Stáhnout soubor s písní',
        kept(s, id) && s.focus === 'Stáhnout soubor s písní', JSON.stringify(s));
      check('48f: adresa se vrátila na otevřenou píseň (ne na cíl Zpět)', !(await b.evaluate(`location.href.includes(LC.codec.extractFragment(localStorage.getItem(${JSON.stringify(P + other)})))`)), await b.evaluate('location.href.slice(-40)'));
      await shot(b, 'sq11-zpet-odmitnuto');
      await free(b);
      await freed(b);
      check('48f: po uvolnění místa je v adrese otevřená píseň i s rozepsaným textem', await hashOf(b, id));
      await b.evaluate('history.back()');
      await waitFor(b, `lyriconDebug.song().id === ${JSON.stringify(other)}`, 5000).catch(() => {});
      const back = await stored(b, id);
      check('48f: po uvolnění místa se změny uložily a Zpět prošlo', !!back && back.unsaved && (await state(b)).id === other, JSON.stringify(back));
      await shot(b, 'sq12-zpet-po-uvolneni');
      check('48f: bez chyb konzole', errs().length === 0, errs().join(' | '));
      await ctx.close();
    });

    // ---------- 48g. ručně změněná adresa ----------
    await part('48g', async () => {
      const { ctx, b, id, other, errs } = await setup();
      await full(b);
      const go = `location.hash = LC.codec.extractFragment(localStorage.getItem(${JSON.stringify(P + other)}))`;
      await b.evaluate(go);
      await b.waitForTimeout(800);
      let s = await state(b);
      check('48g: změněná adresa při plném úložišti – píseň se nepřepnula, rozepsaný text zůstal, fokus na Stáhnout soubor s písní',
        kept(s, id) && s.focus === 'Stáhnout soubor s písní', JSON.stringify(s));
      check('48g: adresa se vrátila na otevřenou píseň', !(await b.evaluate(`location.href.includes(LC.codec.extractFragment(localStorage.getItem(${JSON.stringify(P + other)})))`)), await b.evaluate('location.href.slice(-40)'));
      await shot(b, 'sq13-adresa-odmitnuto');
      await free(b);
      await freed(b);
      await b.evaluate(go);
      await waitFor(b, `lyriconDebug.song().id === ${JSON.stringify(other)}`, 5000).catch(() => {});
      const back = await stored(b, id);
      check('48g: po uvolnění místa se změny uložily a změněná adresa píseň otevřela', !!back && back.unsaved && (await state(b)).id === other, JSON.stringify(back));
      check('48g: bez chyb konzole', errs().length === 0, errs().join(' | '));
      await ctx.close();
    });

    /** Plné úložiště a jen výběr jiného řádku (zápis pohledu selže). */
    async function fullSelect(b) {
      await b.evaluate('window.__full = true');
      await b.click('#editor .line:nth-of-type(3) .text');
      await b.waitForTimeout(900);
    }

    // ---------- 48h. jen výběr řádku a přepnutí ----------
    await part('48h', async () => {
      const { ctx, b, id, other, errs } = await setup();
      await fullSelect(b);
      await b.click(`#library [data-lfocus="open:${other}"]`);
      await waitFor(b, `lyriconDebug.song().id === ${JSON.stringify(other)}`, 5000).catch(() => {});
      const s = await state(b);
      check('48h: jen výběr jiného řádku při plném úložišti – přepnutí v knihovně prošlo', s.id === other, JSON.stringify(s));
      await shot(b, 'sq14-vyber-prepnuti');
      check('48h: bez chyb konzole', errs().length === 0, errs().join(' | '));
      await ctx.close();
    });

    // ---------- 48i. jen výběr řádku a synchronizace smaže ----------
    await part('48i', async () => {
      const { ctx, b, id, other, errs } = await setup();
      await fullSelect(b);
      await b.evaluate(`(async () => { localStorage.removeItem(${JSON.stringify(P + id)}); await lyriconDebug.synced({ deletedLocal: [${JSON.stringify(id)}] }); })()`);
      await b.waitForTimeout(800);
      let s = await state(b);
      check('48i: jen výběr řádku a synchronizace smazala otevřenou píseň – karta ji zavřela (lišta o smazání)',
        s.id !== id && s.kind === 'gone' && /byla smazána na jiném zařízení/.test(s.text), JSON.stringify(s));
      await b.evaluate('window.__full = false');
      await typeB(b, ' po uvolnění');
      await b.waitForTimeout(1200);
      await b.evaluate('lyriconDebug.flush()');
      const titles = await b.evaluate(`(async () => {
        const out = [];
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k.startsWith(${JSON.stringify(P)})) out.push((await LC.codec.decode(localStorage.getItem(k))).song.t);
        }
        return out;
      })()`);
      check('48i: po uvolnění místa žádná kopie „(souběžná úprava …)“ nevznikla a smazaná píseň se nevrátila',
        !titles.some((t) => /souběžná úprava/.test(t)) && (await stored(b, id)) === null, JSON.stringify(titles));
      check('48i: bez chyb konzole', errs().length === 0, errs().join(' | '));
      await ctx.close();
    });

    // ---------- 48j. bez plného úložiště: smazání během čekajícího zápisu ----------
    await part('48j', async () => {
      const { ctx, b, id, other, errs } = await setup();
      await b.click('#editor .line .text');
      await b.keyboard.press('End');
      // Psaní a synchronizace hned za sebou: zápis ještě čeká na debounce.
      await b.keyboard.type(' neuloženo', { delay: 0 });
      await b.evaluate(`(async () => { localStorage.removeItem(${JSON.stringify(P + id)}); await lyriconDebug.synced({ deletedLocal: [${JSON.stringify(id)}] }); })()`);
      await b.waitForTimeout(800);
      const s = await state(b);
      const copy = await stored(b, s.id);
      check('48j: smazání během čekajícího zápisu – karta zůstala na kopii s rozepsaným textem, lišta „Píseň byla mezitím smazána na jiném zařízení… kopie“, nepřeskočila na jinou píseň',
        s.id !== id && s.id !== other && s.unsaved && !!copy && copy.unsaved && s.kind === 'gone'
          && /^Píseň byla mezitím smazána na jiném zařízení\. Aby se nic neztratilo, změny z této karty jsou uložené jako kopie „/.test(s.text)
          && (await stored(b, id)) === null, JSON.stringify({ s, copy }));
      await shot(b, 'sq15-smazana-behem-zapisu');
      check('48j: bez chyb konzole', errs().length === 0, errs().join(' | '));
      await ctx.close();
    });
  } finally {
    for (const c of contexts) await c.close().catch(() => {});
  }
};
