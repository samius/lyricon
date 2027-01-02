// Smoke 46 – soubor z lišty plného úložiště. Dvě karty nad stejnou knihovnou (1280×850), v kartě B
// plné úložiště (setItem písně hází QuotaExceededError) a rozepsaný text.
//  a. Nejdřív plné úložiště, pak změna v jiné kartě: lišta o plném úložišti zůstane i se záchranným
//     tlačítkem (žádná lišta „změnila v jiné kartě“ místo ní). Stáhnout soubor s písní → soubor se
//     stavem karty (rozepsaný text), druhý řádek „…změnila v jiné kartě…“, fokus na tlačítku, žádný
//     toast; druhé klepnutí řádek jen přepíše. Po uvolnění místa se změny uloží jako kopie a lišta
//     o souběhu se ukáže (nic se neztratí).
//  b. Nejdřív změna v jiné kartě (lišta Načíst změny), pak plné úložiště a psaní: lišta o plném
//     úložišti má přednost, soubor a věta jako v a; po uvolnění místa lišta o souběhu.
//  g. Nejdřív plné úložiště, pak synchronizace z jiného zařízení (lyriconDebug.synced): lišta o plném
//     úložišti zůstane, soubor s větou „…na jiném zařízení…“, po uvolnění místa lišta o souběhu.
//  h. Nejdřív synchronizace z jiného zařízení (lišta Načíst změny), pak plné úložiště: totéž jako g.
//  c. Plné úložiště bez jiné verze: soubor + toast „Staženo: …“, žádný druhý řádek.
//  d. Jiná karta píseň smaže: karta se nezavře, rozepsaný text zůstane, lišta o plném úložišti
//     zůstane; soubor se stavem karty a věta „Píseň byla mezitím smazána v jiné kartě…“. Po uvolnění
//     místa kopie a lišta o smazání, smazaná píseň se nevrátí.
//  e. Lišta o plném úložišti už visí, v jiné kartě je novější verze a uživatel klepne na Sdílet: fokus na „Stáhnout soubor
//     s písní“, text lišty beze změny, žádný dialog.
//  f. Souběh a úprava (jako od AI) během zápisu při Sdílet: výběr verze, ne falešná lišta o plném
//     úložišti; totéž u „Sdílet aktuální verzi“.
// Jen sekce 46: SMOKE_ONLY=46.
'use strict';
const fs = require('node:fs');

/** @param {any} t pomocníci ze smoke.js */
module.exports = async function smokeQuotaFile(t) {
  const { browser, port, check, open, shot, waitFor } = t;
  const base = `http://127.0.0.1:${port}/sub/dir/`;
  const P = 'lyricon:song:';
  const QUOTA = 'Nedaří se ukládat – úložiště prohlížeče je plné. Poslední změny zatím nejsou uložené.';
  const contexts = [];

  /** Stav lišty a písně v kartě. */
  const state = (p) => p.evaluate(`(() => {
    const n = document.querySelector('#notice');
    const subs = [...n.querySelectorAll('.notice-sub.quota-file')];
    const a = document.activeElement;
    return { kind: n.classList.contains('hidden') ? '' : n.dataset.kind, text: (n.querySelector(':scope > .notice-text') || {}).textContent || '',
      buttons: [...n.querySelectorAll(':scope > button')].map((b) => b.textContent).join('|'), subs: subs.length, sub: subs.length ? subs[0].textContent : '',
      focus: a && a.parentElement === n ? a.textContent : (a ? a.tagName + '.' + a.className : ''),
      toast: document.querySelector('#toast').classList.contains('hidden') ? '' : document.querySelector('#toast').textContent,
      id: lyriconDebug.song().id, t: lyriconDebug.song().t, unsaved: JSON.stringify(lyriconDebug.song()).includes('neuloženo'),
      dialog: !!document.querySelector('dialog[open]') };
  })()`);
  /** Dvě karty nad ukázkou; v B se plné úložiště zapíná window.__full. */
  async function setup() {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 850 }, acceptDownloads: true });
    contexts.push(ctx);
    await ctx.addInitScript(() => {
      const set = Storage.prototype.setItem;
      // Zápis mimo plné úložiště (verze písně, kterou přinesla synchronizace z jiného zařízení).
      /** @type {any} */ (window).__set = (k, v) => set.call(localStorage, k, v);
      Storage.prototype.setItem = function (k, v) {
        if (/** @type {any} */ (window).__full && String(k).startsWith('lyricon:song:')) throw new DOMException('plné úložiště', 'QuotaExceededError');
        return set.call(this, k, v);
      };
    });
    const { page: a, errors: errA } = await open(ctx, base);
    await a.evaluate(`document.querySelector('#library .demo-song').click()`);
    await waitFor(a, `LC.model.lineOrder(lyriconDebug.song()).length > 4`);
    await a.evaluate('lyriconDebug.flush()');
    const id = await a.evaluate('lyriconDebug.song().id');
    const { page: b, errors: errB } = await open(ctx, base);
    await waitFor(b, `lyriconDebug.song().id === ${JSON.stringify(id)}`);
    return { ctx, a, b, id, errs: () => [...errA, ...errB] };
  }
  /** Změna a uložení v kartě A (jiná karta). */
  const editA = (a) => a.evaluate(`(async () => { lyriconDebug.act((s) => LC.ops.apply(s, { type: 'setTitle', t: 'Změna v jiné kartě' }).song); await lyriconDebug.flush(); })()`);
  const typeB = async (b, text = ' neuloženo') => {
    await b.click('#editor .line .text');
    await b.keyboard.press('End');
    await b.keyboard.type(text);
  };
  const quotaShown = (b) => waitFor(b, `document.querySelector('#notice').dataset.kind === 'quota' && !document.querySelector('#notice').classList.contains('hidden')`, 5000);
  /** Klepnutí na Stáhnout soubor s písní v liště: obsah souboru (dekódovaná píseň) a jméno. */
  async function download(b) {
    const [dl] = await Promise.all([b.waitForEvent('download'), b.click('#notice > button:has-text("Stáhnout soubor s písní")')]);
    const text = fs.readFileSync(await dl.path(), 'utf8');
    const s = await b.evaluate(`(() => { const s = LC.codec.decodeFile(${JSON.stringify(text)}).song; return { id: s.id, t: s.t, unsaved: JSON.stringify(s).includes('neuloženo') }; })()`);
    return { name: dl.suggestedFilename(), song: s };
  }
  /** Synchronizace v kartě B přinese novější verzi písně z jiného zařízení (zapíše ji a zavolá synced). */
  const syncB = (b, id) => b.evaluate(`(async () => {
    const k = ${JSON.stringify(P)} + ${JSON.stringify(id)};
    const s = (await LC.codec.decode(localStorage.getItem(k))).song;
    window.__set(k, await LC.codec.encode({ ...s, t: 'Změna z jiného zařízení' }));
    await lyriconDebug.synced({ downloaded: [${JSON.stringify(id)}] });
  })()`);
  const deviceNote = (name) => 'Staženo: ' + name + '. Píseň se mezitím změnila na jiném zařízení. Soubor je verze z této karty, takže v něm může zůstat i to, co se tam mezitím smazalo. Než ho pošleš dál, zkontroluj ho.';
  const tabNote = (name) => 'Staženo: ' + name + '. Píseň se mezitím změnila v jiné kartě. Soubor je verze z této karty, takže v něm může zůstat i to, co se tam mezitím smazalo. Než ho pošleš dál, zkontroluj ho.';

  try {
    // ---------- 46a. nejdřív plné úložiště, pak změna v jiné kartě ----------
    {
      const { ctx, a, b, id, errs } = await setup();
      await b.evaluate('window.__full = true');
      await typeB(b);
      await quotaShown(b);
      await editA(a);
      await b.waitForTimeout(1200);
      let s = await state(b);
      check('46a: plné úložiště, pak změna v jiné kartě – lišta o plném úložišti zůstala i se záchranným tlačítkem, rozepsaný text v editoru',
        s.kind === 'quota' && s.text === QUOTA && s.buttons === 'Stáhnout soubor s písní|Uvolnit místo' && s.unsaved && s.id === id, JSON.stringify(s));
      await typeB(b, ' a dál');
      await b.waitForTimeout(1200);
      s = await state(b);
      check('46a: další psaní při plném úložišti lištu nezmění', s.kind === 'quota' && s.buttons === 'Stáhnout soubor s písní|Uvolnit místo', JSON.stringify(s));
      const f = await download(b);
      s = await state(b);
      check('46a: soubor = stav této karty (rozepsaný text, původní id a název)', f.song.unsaved && f.song.id === id && f.song.t === 'Marešův Blues', JSON.stringify(f));
      check('46a: druhý řádek „…změnila v jiné kartě…“ se skutečným názvem souboru, fokus zůstal na Stáhnout, žádný toast, hlavní text beze změny',
        s.subs === 1 && s.sub === tabNote(f.name) && s.focus === 'Stáhnout soubor s písní' && s.toast === '' && s.text === QUOTA, JSON.stringify(s));
      await shot(b, 'qf01-jina-karta-soubor');
      await download(b);
      s = await state(b);
      check('46a: druhé klepnutí – pořád jeden řádek', s.subs === 1 && s.focus === 'Stáhnout soubor s písní', JSON.stringify(s));
      await b.evaluate('window.__full = false');
      await typeB(b, ' po uvolnění');
      await waitFor(b, `document.querySelector('#notice').dataset.kind === 'conflict'`, 5000);
      s = await state(b);
      check('46a: po uvolnění místa se změny uloží jako kopie a ukáže se lišta o souběhu (zpráva o jiné kartě se neztratí)',
        s.id !== id && s.unsaved && /změnila jiná karta/.test(s.text) && s.subs === 0, JSON.stringify(s));
      check('46a: bez chyb konzole', errs().length === 0, errs().join(' | '));
      await ctx.close();
    }

    // ---------- 46b. nejdřív změna v jiné kartě, pak plné úložiště ----------
    {
      const { ctx, a, b, id, errs } = await setup();
      await editA(a);
      await waitFor(b, `document.querySelector('#notice').dataset.kind === 'elsewhere'`, 5000);
      await shot(b, 'qf02-nejdriv-jina-karta');
      await b.evaluate('window.__full = true');
      await typeB(b);
      await quotaShown(b);
      await b.waitForTimeout(800);
      let s = await state(b);
      check('46b: změna v jiné kartě, pak plné úložiště a psaní – lišta o plném úložišti má přednost (záchranné tlačítko je vidět)',
        s.kind === 'quota' && s.buttons === 'Stáhnout soubor s písní|Uvolnit místo' && s.unsaved && s.id === id, JSON.stringify(s));
      const f = await download(b);
      s = await state(b);
      check('46b: soubor = stav karty, věta „…změnila v jiné kartě…“, fokus na Stáhnout, žádný toast',
        f.song.unsaved && f.song.id === id && s.sub === tabNote(f.name) && s.focus === 'Stáhnout soubor s písní' && s.toast === '', JSON.stringify({ f, s }));
      await shot(b, 'qf03-pak-plne-uloziste-soubor');
      await b.evaluate('window.__full = false');
      await typeB(b, ' po uvolnění');
      await waitFor(b, `document.querySelector('#notice').dataset.kind === 'conflict'`, 5000);
      s = await state(b);
      check('46b: po úspěšném uložení lišta o souběhu s Otevřít verzi z jiné karty', /změnila jiná karta/.test(s.text) && s.buttons.startsWith('Otevřít verzi z jiné karty') && s.unsaved, JSON.stringify(s));
      check('46b: bez chyb konzole', errs().length === 0, errs().join(' | '));
      await ctx.close();
    }

    // ---------- 46g. nejdřív plné úložiště, pak synchronizace z jiného zařízení ----------
    {
      const { ctx, b, id, errs } = await setup();
      await b.evaluate('window.__full = true');
      await typeB(b);
      await quotaShown(b);
      await syncB(b, id);
      await b.waitForTimeout(300);
      let s = await state(b);
      check('46g: plné úložiště, pak synchronizace z jiného zařízení – lišta o plném úložišti zůstala i se záchranným tlačítkem, rozepsaný text v editoru',
        s.kind === 'quota' && s.text === QUOTA && s.buttons === 'Stáhnout soubor s písní|Uvolnit místo' && s.unsaved && s.id === id, JSON.stringify(s));
      const f = await download(b);
      s = await state(b);
      check('46g: soubor = stav karty, věta „…změnila na jiném zařízení…“, fokus na Stáhnout, žádný toast',
        f.song.unsaved && f.song.id === id && f.song.t === 'Marešův Blues' && s.sub === deviceNote(f.name) && s.focus === 'Stáhnout soubor s písní' && s.toast === '', JSON.stringify({ f, s }));
      await shot(b, 'qf07-plne-pak-zarizeni-soubor');
      await b.evaluate('window.__full = false');
      await typeB(b, ' po uvolnění');
      await waitFor(b, `document.querySelector('#notice').dataset.kind === 'conflict'`, 5000);
      s = await state(b);
      check('46g: po uvolnění místa kopie a lišta o souběhu s Otevřít verzi z jiného zařízení',
        s.id !== id && s.unsaved && /změnilo jiné zařízení/.test(s.text) && s.buttons.startsWith('Otevřít verzi z jiného zařízení') && s.subs === 0, JSON.stringify(s));
      check('46g: bez chyb konzole', errs().length === 0, errs().join(' | '));
      await ctx.close();
    }

    // ---------- 46h. nejdřív synchronizace z jiného zařízení, pak plné úložiště ----------
    {
      const { ctx, b, id, errs } = await setup();
      await typeB(b);
      await b.evaluate('lyriconDebug.flush()');
      await syncB(b, id);
      await waitFor(b, `document.querySelector('#notice').dataset.kind === 'elsewhere'`, 5000);
      await b.evaluate('window.__full = true');
      await typeB(b, ' a dál');
      await quotaShown(b);
      await b.waitForTimeout(300);
      let s = await state(b);
      check('46h: synchronizace z jiného zařízení, pak plné úložiště a psaní – lišta o plném úložišti má přednost',
        s.kind === 'quota' && s.buttons === 'Stáhnout soubor s písní|Uvolnit místo' && s.unsaved && s.id === id, JSON.stringify(s));
      const f = await download(b);
      s = await state(b);
      check('46h: soubor = stav karty, věta „…změnila na jiném zařízení…“, fokus na Stáhnout, žádný toast',
        f.song.unsaved && f.song.id === id && s.sub === deviceNote(f.name) && s.focus === 'Stáhnout soubor s písní' && s.toast === '', JSON.stringify({ f, s }));
      await shot(b, 'qf08-zarizeni-pak-plne-soubor');
      await b.evaluate('window.__full = false');
      await typeB(b, ' po uvolnění');
      await waitFor(b, `document.querySelector('#notice').dataset.kind === 'conflict'`, 5000);
      s = await state(b);
      check('46h: po uvolnění místa kopie a lišta o souběhu s Otevřít verzi z jiného zařízení',
        s.id !== id && s.unsaved && /změnilo jiné zařízení/.test(s.text) && s.buttons.startsWith('Otevřít verzi z jiného zařízení'), JSON.stringify(s));
      check('46h: bez chyb konzole', errs().length === 0, errs().join(' | '));
      await ctx.close();
    }

    // ---------- 46c. plné úložiště, jiná verze není ----------
    {
      const { ctx, b, id, errs } = await setup();
      await b.evaluate('window.__full = true');
      await typeB(b);
      await quotaShown(b);
      const f = await download(b);
      await waitFor(b, `!document.querySelector('#toast').classList.contains('hidden')`, 3000);
      const s = await state(b);
      check('46c: bez jiné verze – soubor se stavem karty, toast „Staženo: …“, žádný druhý řádek',
        f.song.unsaved && f.song.id === id && s.toast === 'Staženo: ' + f.name && s.subs === 0 && s.kind === 'quota', JSON.stringify({ f, s }));
      check('46c: bez chyb konzole', errs().length === 0, errs().join(' | '));
      await ctx.close();
    }

    // ---------- 46d. jiná karta píseň smaže ----------
    {
      const { ctx, a, b, id, errs } = await setup();
      await b.evaluate('window.__full = true');
      await typeB(b);
      await quotaShown(b);
      await a.evaluate(`localStorage.removeItem(${JSON.stringify(P + id)})`);
      await b.waitForTimeout(1500);
      let s = await state(b);
      check('46d: píseň smazaná v jiné kartě při plném úložišti – karta se nezavřela, rozepsaný text zůstal, lišta o plném úložišti i se záchranným tlačítkem',
        s.id === id && s.unsaved && s.kind === 'quota' && s.buttons === 'Stáhnout soubor s písní|Uvolnit místo', JSON.stringify(s));
      const f = await download(b);
      s = await state(b);
      check('46d: soubor = stav karty (rozepsaný text), věta „Píseň byla mezitím smazána v jiné kartě…“, fokus na Stáhnout, žádný toast',
        f.song.unsaved && f.song.id === id && s.sub === 'Staženo: ' + f.name + '. Píseň byla mezitím smazána v jiné kartě. Soubor je verze z této karty, i s tím, co se zatím nepodařilo uložit.'
          && s.focus === 'Stáhnout soubor s písní' && s.toast === '', JSON.stringify({ f, s }));
      check('46d: smazaná píseň se do úložiště nevrátila', (await b.evaluate(`localStorage.getItem(${JSON.stringify(P + id)})`)) === null);
      await shot(b, 'qf04-smazana-soubor');
      await b.evaluate('window.__full = false');
      await typeB(b, ' po uvolnění');
      await waitFor(b, `document.querySelector('#notice').dataset.kind === 'gone'`, 5000);
      s = await state(b);
      const stored = await b.evaluate(`(async () => { const u = localStorage.getItem(${JSON.stringify(P)} + lyriconDebug.song().id); return u ? JSON.stringify((await LC.codec.decode(u)).song).includes('neuloženo') : false; })()`);
      check('46d: po uvolnění místa kopie s rozepsaným textem a lišta „Píseň byla mezitím smazána v jiné kartě… kopie“; původní píseň se nevrátila',
        s.id !== id && stored && /^Píseň byla mezitím smazána v jiné kartě\. Aby se nic neztratilo, změny z této karty jsou uložené jako kopie „/.test(s.text)
          && (await b.evaluate(`localStorage.getItem(${JSON.stringify(P + id)})`)) === null, JSON.stringify(s));
      await shot(b, 'qf05-smazana-po-uvolneni');
      check('46d: bez chyb konzole', errs().length === 0, errs().join(' | '));
      await ctx.close();
    }

    // ---------- 46e. lišta už visí a uživatel klepne na Sdílet ----------
    {
      // Sdílet odmítne (verzi z jiné karty nejde načíst, rozepsanou změnu zapsat) jen při jiné verzi.
      const { ctx, a, b, errs } = await setup();
      await b.evaluate('window.__full = true');
      await typeB(b);
      await quotaShown(b);
      await editA(a);
      await b.click('#editor .line .text');
      await b.click('#share');
      await waitFor(b, `document.activeElement && document.activeElement.parentElement === document.querySelector('#notice')`, 5000);
      const s = await state(b);
      check('46e: Sdílet při už visící liště – fokus na „Stáhnout soubor s písní“, text lišty beze změny, žádný dialog',
        s.focus === 'Stáhnout soubor s písní' && s.text === QUOTA && s.kind === 'quota' && !s.dialog && s.subs === 0, JSON.stringify(s));
      await shot(b, 'qf06-sdilet-pri-liste');
      check('46e: bez chyb konzole', errs().length === 0, errs().join(' | '));
      await ctx.close();
    }

    // ---------- 46f. souběh a úprava během zápisu při Sdílet ----------
    {
      const { ctx, a, b, errs } = await setup();
      await editA(a);
      await waitFor(b, `document.querySelector('#notice').dataset.kind === 'elsewhere'`, 5000);
      await typeB(b);
      await waitFor(b, `document.querySelector('#notice').dataset.kind === 'conflict'`, 5000);
      // Rozepsaná změna kopie a hned Sdílet; první zápis dostane uprostřed úpravu (jako od AI).
      const AI = `(() => { const enc = LC.codec.encode; window.__hit = false;
        LC.codec.encode = async (...x) => { const r = await enc(...x);
          if (!window.__hit) { window.__hit = true; LC.codec.encode = enc; lyriconDebug.act((s) => LC.ops.apply(s, { type: 'setTitle', t: 'Změna během zápisu' }).song); }
          return r; };
        lyriconDebug.act((s) => LC.ops.apply(s, { type: 'setTitle', t: 'Rozepsáno' }).song); })()`;
      await b.evaluate(AI + `; document.querySelector('#share').click()`);
      await b.waitForSelector('dialog.share-choice[open]', { timeout: 5000 });
      let s = await state(b);
      check('46f: souběh + úprava během zápisu při Sdílet – výběr verze, žádná falešná lišta o plném úložišti',
        (await b.evaluate('window.__hit')) && s.kind !== 'quota' && s.t === 'Změna během zápisu', JSON.stringify(s));
      // Sdílet aktuální verzi s úpravou, která přijde během zápisu: Sdílet začne znovu (zase výběr verze).
      await b.evaluate(AI + `; document.querySelector('dialog.share-choice .dialog-buttons .primary').click()`);
      await b.waitForSelector('dialog.share-choice[open], dialog.share-dialog[open]', { timeout: 5000 });
      await b.waitForTimeout(300);
      s = await state(b);
      check('46f: Sdílet aktuální verzi + úprava během zápisu – Sdílet pokračuje (dialog), žádná falešná lišta o plném úložišti',
        (await b.evaluate('window.__hit')) && s.kind !== 'quota' && s.dialog, JSON.stringify(s));
      await b.keyboard.press('Escape');
      check('46f: bez chyb konzole', errs().length === 0, errs().join(' | '));
      await ctx.close();
    }
  } finally {
    for (const c of contexts) await c.close().catch(() => {});
  }
};
