// Smoke 36 – zpěvník (UX zkoušky/koncertu kap. 2.3, 2.4, 3.7, 5, 6; tech kap. 4, 5, 7): tlačítko Zpěvník ve
// Čtení, obrazovka s náhledem a možnostmi, výchozí zdroj (štítek otevřené písně), titulní strana s obsahem,
// číslování, s akordy / bez, transpozice a capo ano / ne (popisek, meta pod názvem), Plynule / Píseň na
// stránku, písmo, změna pořadí v panelu, název zpěvníku (titulní strana, název PDF). Tisk: tlačítko volá
// window.print (podvržené), výtisk je samostatný prvek v body, v tiskovém médiu je vidět jen on (UI ne),
// tmavý režim tiskne černou na bílé, page.pdf má strany a odkazy obsahu. Ctrl+P mimo Zpěvník (beforeprint)
// = jen otevřená píseň bez obsahu a čísla, afterprint uklidí. 0 vybraných písní a nečitelná píseň, písně
// v úložišti beze změny, Esc a fokus zpět. Telefon 390 tmavý: spodní lišta, list Možnosti (Esc, fokus),
// zmenšený náhled, cíle ≥ 44 px, bez vodorovného posuvu. Výkon: 200 písní s akordy (čas stavby náhledu,
// přípravy tisku a page.pdf). Jen sekce 36: SMOKE_ONLY=36.
'use strict';

/** @param {any} t */
module.exports = async function smokeSongbook(t) {
  const { browser, port, check, open, shot, waitFor } = t;
  const base = `http://127.0.0.1:${port}/sub/dir/index.html`;
  // window.print podvržený: počítá volání a nic neotevře (headless by tisk zablokoval).
  const printStub = () => {
    /** @type {any} */ (window).__prints = 0;
    window.print = () => {
      /** @type {any} */ (window).__prints++;
    };
  };

  /** Nová píseň s názvem, řádky a štítky. @param {any} page @param {string} title @param {string[]} tags @param {string[]} [lines] */
  async function makeSong(page, title, tags, lines) {
    const prev = await page.evaluate('lyriconDebug.song().id');
    if (await page.evaluate('innerWidth < 760')) {
      await page.tap('#lib-toggle');
      await page.waitForTimeout(300);
    }
    await page.click('.new-song');
    await page.click('.menu button:has-text("Prázdná")');
    await waitFor(page, `lyriconDebug.song().id !== ${JSON.stringify(prev)} && document.activeElement && document.activeElement.matches('#editor .line .text')`);
    await page.evaluate(([ti, g, ls]) => {
      const D = /** @type {any} */ (globalThis).lyriconDebug;
      const old = D.song().p.map((/** @type {any} */ p) => p.i);
      D.act({ type: 'insertParts', index: 0, parts: [{ t: 'Sloka 1', lines: ls }, { t: 'Refrén', lines: ['ta la la la', 'ta la la'] }] });
      for (const pid of old) D.act({ type: 'deletePart', part: pid });
      D.act({ type: 'setTitle', t: ti });
      D.act({ type: 'setTags', tags: g });
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    }, [title, tags, lines || ['první řádek písně ' + title.toLowerCase(), 'druhý řádek']]);
    await page.evaluate('lyriconDebug.flush()');
    await waitFor(page, `[...document.querySelectorAll('#library .song-title')].some((x) => x.textContent === ${JSON.stringify(title)})`);
    return /** @type {string} */ (await page.evaluate('lyriconDebug.song().id'));
  }

  /** Akordy do prvních dvou řádků první části otevřené písně. @param {any} page */
  const addChords = (page) => page.evaluate(() => {
    const D = /** @type {any} */ (globalThis).lyriconDebug;
    const s = D.song();
    const [l1, l2] = s.p[0].r;
    D.act({ type: 'setChords', variant: s.r[l1].m, k: [[0, 'Am'], [6, 'G'], [14, 'C']] });
    D.act({ type: 'setChords', variant: s.r[l2].m, k: [[0, 'F'], [3, 'Esus4'], [4, 'E']] });
  }).then(() => page.evaluate('lyriconDebug.flush()'));

  /** Všechny uložené písně (zpěvník je nesmí měnit). @param {any} page */
  const songsRaw = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('lyricon:song:') || k === 'lyricon:last').sort().map((k) => k + '=' + localStorage.getItem(k)).join('\n'));
  /** Náhled hotový (bez ukazatele, aspoň `n` písní). @param {any} page @param {number} n */
  const built = (page, n, ms = 10000) => waitFor(page, `(() => { const d = document.querySelector('.sb-screen .sb-doc'); return !!d && d.querySelectorAll('.sb-song').length === ${n} && document.querySelector('.sb-progress').textContent === '' && document.querySelector('.sb-top .sb-print-btn').getAttribute('aria-disabled') === 'false'; })()`, ms);
  /** Názvy písní v náhledu. @param {any} page */
  const docTitles = (page) => page.$$eval('.sb-screen .sb-doc .sb-song .sb-title', (els) => els.map((e) => e.textContent));
  const openBook = async (/** @type {any} */ page) => {
    await page.click('#reader [data-focus="reader-book"]');
    await page.waitForSelector('.sb-screen[open]');
  };
  /** Klik na volbu v panelu podle textu. @param {any} page @param {string} text */
  const pick = (page, text) => page.locator('.sb-opts .seg-opt', { hasText: text }).click();
  /** Počet stran a odkazů v PDF (bez knihovny, podle slovníků objektů). @param {Buffer} pdf */
  const pdfInfo = (pdf) => {
    const s = pdf.toString('latin1');
    return { pages: (s.match(/\/Type\s*\/Page(?![s\w])/g) || []).length, links: (s.match(/\/Subtype\s*\/Link/g) || []).length };
  };

  // ---------- počítač 1280 ----------
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript(printStub);
  const { page, errors } = await open(ctx, base);
  const ids = {
    ranni: await makeSong(page, 'Ranní vlak', ['Koncert']),
    most: await makeSong(page, 'Most přes řeku', ['koncert']),
    jina: await makeSong(page, 'Jiná', ['Zkouška']),
    nocni: await makeSong(page, 'Noční město', ['Koncert'], ['Když Praha spí a lampy svítí', 'a svítání je daleko']),
  };
  await addChords(page);
  // Transpozice +2 a capo 3 u Noční město na tomto zařízení.
  await page.evaluate((id) => localStorage.setItem('lyricon:chord-key', JSON.stringify([[id, 2, 3]])), ids.nocni);
  await page.reload();
  await page.waitForSelector('html[data-ready="1"]');
  await page.click('.top [data-view="r"]');
  await page.waitForSelector('#reader .reader-title');
  // Přepnutí pohledu se ukládá s odkladem (ui písně); porovnává se až potom.
  await page.evaluate('lyriconDebug.flush()');
  await page.waitForTimeout(600);
  await page.evaluate('lyriconDebug.flush()');
  const before = await songsRaw(page);

  // 1. Čtení: Pořadí písní, Zpěvník vlevo; pak Kopírovat text a Stáhnout TXT.
  const tools = await page.$$eval('#reader .reader-tools button', (els) => els.map((e) => e.textContent));
  check('36 Čtení: tlačítko Zpěvník za Pořadí písní, před Kopírovat text', JSON.stringify(tools) === JSON.stringify(['Pořadí písní', 'Zpěvník', 'Kopírovat text', 'Stáhnout TXT']), JSON.stringify(tools));

  // 2. Obrazovka: výchozí zdroj = štítek otevřené písně, náhled s titulní stranou a čísly.
  await openBook(page);
  check('36 obrazovka: fokus na Zavřít zpěvník', await page.evaluate(() => document.activeElement && document.activeElement.getAttribute('aria-label') === 'Zavřít zpěvník'));
  check('36 výchozí zdroj = štítek otevřené písně', (await page.$eval('.sb-src', (el) => /** @type {HTMLSelectElement} */ (el).value)) === 't:koncert');
  await built(page, 3);
  check('36 hlavička Zpěvník · 3 písně', (await page.textContent('.sb-heading')) === 'Zpěvník · 3 písně');
  check('36 písně podle názvu s čísly', JSON.stringify(await docTitles(page)) === JSON.stringify(['1.Most přes řeku', '2.Noční město', '3.Ranní vlak']), JSON.stringify(await docTitles(page)));
  const cover = await page.evaluate(() => {
    const c = document.querySelector('.sb-screen .sb-cover');
    return c && {
      h1: /** @type {HTMLElement} */ (c.querySelector('h1')).textContent,
      sub: /** @type {HTMLElement} */ (c.querySelector('.sb-cover-sub')).textContent,
      toc: [...c.querySelectorAll('.sb-toc a')].map((a) => a.getAttribute('href') + ' ' + a.textContent),
    };
  });
  check('36 titulní strana: název štítku, počet a datum, obsah s čísly a odkazy', !!cover && cover.h1 === 'Koncert' && /^3 písně · \d{1,2}\. \d{1,2}\. \d{4}$/.test(cover.sub) &&
    JSON.stringify(cover.toc) === JSON.stringify(['#sb-1 1Most přes řeku', '#sb-2 2Noční město', '#sb-3 3Ranní vlak']), JSON.stringify(cover));
  check('36 nápověda k PDF v hlavičce', (await page.textContent('.sb-hint-top')) === 'V okně tisku zvol „Uložit jako PDF“ a vypni Záhlaví a zápatí.');
  check('36 náhled: listy A4 794 px, bílé, text černý', await page.evaluate(() => {
    const sh = /** @type {HTMLElement} */ (document.querySelector('.sb-screen .sb-sheet'));
    const p = /** @type {HTMLElement} */ (document.querySelector('.sb-screen .sb-song .reader-part p'));
    return sh.offsetWidth === 794 && getComputedStyle(sh).backgroundColor === 'rgb(255, 255, 255)' && getComputedStyle(p).color === 'rgb(0, 0, 0)';
  }));
  // Akordy: meta s capem a transpozicí, sloupce akord nad textem, popisek transpozice.
  const meta = await page.$$eval('.sb-screen .sb-meta', (els) => els.map((e) => e.textContent));
  check('36 meta písně: Capo 3 · transpozice +2 (jen u Noční město)', JSON.stringify(meta) === JSON.stringify(['Capo 3 · transpozice +2']), JSON.stringify(meta));
  const chordsOf = () => page.$$eval('.sb-screen .sb-doc .cs .c', (els) => els.map((e) => e.textContent));
  const withKey = await chordsOf();
  const csCount = (await page.$$('.sb-screen .sb-doc .cs')).length;
  // Transpozice +2 a capo 3 = hrané akordy o půltón níž (Am → G#m).
  check('36 akordy nad textem s transpozicí a capem', withKey.length === 6 && withKey[0] === 'G#m' && csCount === 6, JSON.stringify(withKey) + ' ' + csCount);
  check('36 popisek transpozice: Týká se 1 písně', (await page.textContent('.sb-key-hint')) === 'Týká se 1 písně: Noční město (+2, capo 3).');
  check('36 spojovník u slova roztaženého akordem (.cut)', (await page.$$('.sb-screen .sb-doc .cs.cut')).length > 0);
  await shot(page, 'sb01-zpevnik-1280');

  // 3. Transpozice vypnutá: akordy, jak jsou napsané, bez meta.
  await page.click('.sb-opts .sb-check:has-text("Transpozice a capo")');
  await waitFor(page, `(() => { const c = document.querySelector('.sb-screen .sb-doc .cs .c'); return !!c && c.textContent === 'Am'; })()`);
  check('36 bez transpozice: Am a bez meta', (await page.$$('.sb-screen .sb-meta')).length === 0);
  await page.click('.sb-opts .sb-check:has-text("Transpozice a capo")');
  await waitFor(page, `(() => { const c = document.querySelector('.sb-screen .sb-doc .cs .c'); return !!c && c.textContent === 'G#m'; })()`);
  // Bez akordů: žádné sloupce, skupina transpozice schovaná.
  await pick(page, 'Bez akordů');
  await waitFor(page, `!document.querySelector('.sb-screen .sb-doc .cs') && document.querySelectorAll('.sb-screen .sb-song').length === 3`);
  check('36 Bez akordů: bez sloupců i meta, transpozice schovaná', (await page.$$('.sb-screen .sb-meta')).length === 0 && await page.isHidden('.sb-opts .sb-check:has-text("Transpozice a capo")'));
  check('36 Bez akordů: fokus zůstane na volbě', await page.evaluate(() => document.activeElement instanceof HTMLInputElement && document.activeElement.type === 'radio' && document.activeElement.checked && document.activeElement.value === 'off'));
  await pick(page, 'S akordy');
  await waitFor(page, `document.querySelectorAll('.sb-screen .sb-doc .cs').length === ${csCount}`);

  // 4. Číslování, stránky, písmo.
  await page.click('.sb-opts .sb-check:has-text("Očíslovat písně")');
  check('36 bez čísel: čísla v nadpisu i obsahu skrytá', await page.evaluate(() => [...document.querySelectorAll('.sb-screen .sb-n')].every((e) => getComputedStyle(e).display === 'none')));
  await page.click('.sb-opts .sb-check:has-text("Očíslovat písně")');
  check('36 Plynule: titulní list + jeden list písní', (await page.$$('.sb-screen .sb-sheet')).length === 2);
  await pick(page, 'Píseň na stránku');
  check('36 Píseň na stránku: titulní list + list na píseň', (await page.$$('.sb-screen .sb-sheet')).length === 4);
  await page.click('.sb-opts .sb-check:has-text("Titulní strana")');
  check('36 bez titulní strany: jen listy písní', (await page.$$('.sb-screen .sb-sheet')).length === 3 && (await page.$$('.sb-screen .sb-cover')).length === 0);
  await page.click('.sb-opts .sb-check:has-text("Titulní strana")');
  await pick(page, 'Plynule');
  const size = (/** @type {string} */ f) => page.evaluate(() => parseFloat(getComputedStyle(/** @type {HTMLElement} */ (document.querySelector('.sb-screen .sb-song .reader-part p'))).fontSize));
  await pick(page, 'Větší');
  const big = await size('l');
  await pick(page, 'Menší');
  const small = await size('s');
  await pick(page, 'Běžné');
  const norm = await size('m');
  check('36 písmo 10,5 / 12 / 14 pt', Math.abs(small - 14) < 0.1 && Math.abs(norm - 16) < 0.1 && Math.abs(big - 18.67) < 0.1, [small, norm, big].join(' / '));
  check('36 možnosti uložené v zařízení (lyricon:songbook)', await page.evaluate(() => {
    const o = JSON.parse(localStorage.getItem('lyricon:songbook') || '{}');
    return o.cover === true && o.num === true && o.chords === true && o.key === true && o.pages === 'flow' && o.font === 'm';
  }));

  // 5. Pořadí v panelu a název zpěvníku.
  await page.click('.sb-opts [data-k="down:' + ids.most + '"]');
  await waitFor(page, `(() => { const t = document.querySelector('.sb-screen .sb-song .sb-title'); return !!t && t.textContent === '1.Noční město'; })()`);
  check('36 přesun v panelu přeskládá náhled', JSON.stringify(await docTitles(page)) === JSON.stringify(['1.Noční město', '2.Most přes řeku', '3.Ranní vlak']), JSON.stringify(await docTitles(page)));
  check('36 panel: seznam pořadí bez omezení výšky', await page.$eval('.sb-opts .setlist', (el) => getComputedStyle(el).maxHeight === 'none'));
  await page.fill('.sb-name', 'Koncert Vánoce');
  check('36 název: titulní strana a uložení u štítku', (await page.textContent('.sb-screen .sb-cover-title')) === 'Koncert Vánoce' &&
    await page.evaluate(() => JSON.parse(localStorage.getItem('lyricon:setlists') || '{}').koncert.t === 'Koncert Vánoce'));

  // Enter na odkazu obsahu v náhledu: posun na píseň a fokus na její nadpis.
  await page.focus('.sb-screen .sb-toc a[data-n="3"]');
  await page.keyboard.press('Enter');
  check('36 odkaz obsahu (Enter): fokus na nadpis písně 3', await page.evaluate(() => {
    const a = document.activeElement;
    return !!a && a.classList.contains('sb-title') && /** @type {HTMLElement} */ (a.closest('.sb-song')).dataset.n === '3' && a.textContent === '3.Ranní vlak';
  }));

  // 6. Tisk: window.print, výtisk v body, jen on v tiskovém médiu, PDF.
  const title0 = await page.title();
  await page.click('.sb-top .sb-print-btn');
  const job = await page.evaluate(() => {
    const el = /** @type {HTMLElement | null} */ (document.querySelector('body > .sb-print'));
    return { prints: /** @type {any} */ (window).__prints, title: document.title, el: !!el, songs: el ? [...el.querySelectorAll('.sb-song')].map((a) => a.id) : [], cuts: el ? el.querySelectorAll('.cs.cut').length : 0 };
  });
  check('36 tisk: window.print, výtisk v body s kotvami sb-n, název PDF', job.prints === 1 && job.el && JSON.stringify(job.songs) === JSON.stringify(['sb-1', 'sb-2', 'sb-3']) && job.title === 'Koncert Vánoce' && job.cuts > 0, JSON.stringify(job));
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })));
  check('36 tisk: klávesa hned po přípravě výtisk neuklidí', (await page.$$('body > .sb-print')).length === 1);
  await page.emulateMedia({ media: 'print' });
  const pr = await page.evaluate(() => {
    const vis = (/** @type {Element | null} */ el) => !!el && getComputedStyle(el).display !== 'none' && /** @type {HTMLElement} */ (el).getClientRects().length > 0;
    const p = /** @type {HTMLElement} */ (document.querySelector('.sb-print .reader-part p'));
    return {
      ui: ['.top', '#editor', '.sb-screen', '#library', '.bottom-bar'].filter((s) => vis(document.querySelector(s))),
      print: vis(document.querySelector('.sb-print')),
      static: getComputedStyle(/** @type {HTMLElement} */ (document.querySelector('.sb-print'))).position,
      srOnly: [...document.querySelectorAll('.sb-print .sr-only')].some((e) => getComputedStyle(e).display !== 'none'),
      color: getComputedStyle(p).color,
      bg: getComputedStyle(document.body).backgroundColor,
      song: getComputedStyle(/** @type {HTMLElement} */ (document.querySelector('.sb-print .sb-song'))).breakInside,
      sheet: getComputedStyle(/** @type {HTMLElement} */ (document.querySelectorAll('.sb-print .sb-sheet')[1])).breakBefore,
    };
  });
  check('36 tiskové médium: UI skryté, výtisk vidět, sr-only skryté', pr.ui.length === 0 && pr.print && pr.static === 'static' && !pr.srOnly, JSON.stringify(pr));
  check('36 tiskové médium: černá na bílé, píseň se nerozdělí, za titulní stranou nová strana', pr.color === 'rgb(0, 0, 0)' && pr.bg === 'rgb(255, 255, 255)' && pr.song === 'avoid' && pr.sheet === 'page', JSON.stringify(pr));
  await shot(page, 'sb02-tisk-1280');
  const t0 = Date.now();
  const pdf = pdfInfo(await page.pdf({ format: 'A4' }));
  check('36 page.pdf: titulní strana + písně, odkazy obsahu', pdf.pages >= 2 && pdf.links >= 3, JSON.stringify(pdf) + ' ' + (Date.now() - t0) + ' ms');
  await page.emulateMedia({ media: 'screen' });
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  check('36 afterprint: výtisk pryč, název stránky zpět', (await page.$$('body > .sb-print')).length === 0 && (await page.title()) === title0);

  // 7. Nic vybráno: hláška, tisk zakázaný, klik = fokus na hlášku.
  for (const id of [ids.most, ids.nocni, ids.ranni]) await page.click('.sb-opts [data-k="on:' + id + '"]');
  await waitFor(page, `document.querySelectorAll('.sb-screen .sb-song').length === 0 && document.querySelector('.sb-heading').textContent === 'Zpěvník · 0 písní'`);
  check('36 0 vybraných: hláška a tisk aria-disabled', await page.isVisible('.sb-opts .setlist-warn') && (await page.getAttribute('.sb-top .sb-print-btn', 'aria-disabled')) === 'true');
  await page.click('.sb-top .sb-print-btn', { force: true });
  check('36 0 vybraných: klik na tisk = fokus na hlášku, nic se netiskne', await page.evaluate(() => /** @type {any} */ (window).__prints === 1 && !!document.activeElement && document.activeElement.classList.contains('setlist-warn')));
  for (const id of [ids.most, ids.nocni, ids.ranni]) await page.click('.sb-opts [data-k="on:' + id + '"]');
  await built(page, 3);

  // 8. Jen tato píseň: bez titulní strany a čísel. Posunutý náhled se po změně výběru vrátí nahoru.
  await page.$eval('.sb-preview', (el) => (el.scrollTop = 600));
  const scrolled = await page.$eval('.sb-preview', (el) => el.scrollTop);
  await page.selectOption('.sb-src', 'one');
  await built(page, 1);
  check('36 změna výběru písní: náhled od začátku', scrolled > 0 && (await page.$eval('.sb-preview', (el) => el.scrollTop)) === 0, String(scrolled));
  check('36 jen tato píseň: sekce Obsah zpěvníku i s Názvem schovaná', await page.isHidden('.sb-opts .sb-name-row') && await page.isHidden('.sb-opts h3:has-text("Obsah zpěvníku")'));
  // Název napsaný a smazaný (pole je schované, obsluha ale nesmí název PDF přepsat na „Zpěvník“).
  await page.$eval('.sb-name', (el) => {
    const i = /** @type {HTMLInputElement} */ (el);
    for (const v of ['x', '']) {
      i.value = v;
      i.dispatchEvent(new Event('input'));
    }
  });
  await page.click('.sb-top .sb-print-btn');
  check('36 jen tato píseň: název PDF = název písně', (await page.evaluate(() => document.title)) === 'Noční město', await page.evaluate(() => document.title));
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  check('36 jen tato píseň: bez titulní strany, čísla a pořadí', (await page.$$('.sb-screen .sb-cover')).length === 0 && await page.isHidden('.sb-opts .setlist-editor') &&
    await page.isHidden('.sb-opts .sb-check:has-text("Titulní strana")') && (await page.textContent('.sb-heading')) === 'Zpěvník · 1 píseň' &&
    await page.$eval('.sb-screen .sb-song .sb-n', (e) => getComputedStyle(e).display === 'none'));
  await page.selectOption('.sb-src', 'all');
  await built(page, 4);
  check('36 Všechny písně · 4 (bez názvu: titulní strana Zpěvník)', (await page.textContent('.sb-screen .sb-cover-title')) === 'Zpěvník');

  // 9. Esc zavře, fokus na Zpěvník; písně beze změny.
  await page.keyboard.press('Escape');
  await page.waitForSelector('.sb-screen', { state: 'detached' });
  check('36 Esc: zpět do Čtení, fokus na Zpěvník', await page.evaluate(() => !!document.activeElement && /** @type {HTMLElement} */ (document.activeElement).dataset.focus === 'reader-book'));
  const after = await songsRaw(page);
  check('36 písně v úložišti ani lyricon:last se nezměnily', after === before, after === before ? '' : JSON.stringify([before.split('\n').filter((l) => !after.includes(l)).map((l) => l.slice(0, 60)), after.split('\n').filter((l) => !before.includes(l)).map((l) => l.slice(0, 60))]));

  // 10. Ctrl+P mimo Zpěvník: otevřená píseň vzhledem zpěvníku, bez obsahu a čísla.
  await page.click('.top [data-view="e"]');
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  await page.emulateMedia({ media: 'print' });
  const one = await page.evaluate(() => {
    const el = /** @type {HTMLElement | null} */ (document.querySelector('body > .sb-print'));
    return el && {
      songs: el.querySelectorAll('.sb-song').length, cover: el.querySelectorAll('.sb-cover').length, title: /** @type {HTMLElement} */ (el.querySelector('.sb-title')).innerText,
      num: getComputedStyle(/** @type {HTMLElement} */ (el.querySelector('.sb-n'))).display, chords: el.querySelectorAll('.cs').length,
      editor: /** @type {HTMLElement} */ (document.getElementById('editor')).getClientRects().length,
    };
  });
  check('36 Ctrl+P (beforeprint): jen otevřená píseň, bez obsahu a čísla, Psaní se netiskne', !!one && one.songs === 1 && one.cover === 0 && one.title === 'Noční město' && one.num === 'none' && one.chords === csCount && one.editor === 0, JSON.stringify(one));
  const pdf1 = pdfInfo(await page.pdf({ format: 'A4' }));
  check('36 Ctrl+P: PDF jedné písně má 1 stranu', pdf1.pages === 1, JSON.stringify(pdf1));
  await shot(page, 'sb03-ctrlp-1280');
  await page.emulateMedia({ media: 'screen' });
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  check('36 Ctrl+P: afterprint uklidí', (await page.$$('body > .sb-print')).length === 0);

  // 10b. Ctrl+P na obrazovce Zpěvník, než je náhled hotový (dekódování čeká): otevřená píseň, ne prázdný
  // dokument; po dostavění zpěvník. Návrat na stránku (visibilitychange) výtisk uklidí i bez afterprint.
  await page.click('.top [data-view="r"]');
  await page.evaluate(() => {
    const w = /** @type {any} */ (window);
    const LCg = /** @type {any} */ (globalThis).LC;
    w.__origDecode = LCg.codec.decode;
    w.__gate = new Promise((r) => (w.__open = r));
    LCg.codec.decode = async (/** @type {string} */ u) => {
      await w.__gate;
      return w.__origDecode(u);
    };
  });
  await openBook(page);
  const early = await page.evaluate(() => {
    window.dispatchEvent(new Event('beforeprint'));
    const el = document.querySelector('body > .sb-print');
    return { empty: document.querySelectorAll('.sb-screen .sb-doc .sb-song').length, songs: el ? [...el.querySelectorAll('.sb-song .sb-title')].map((x) => /** @type {HTMLElement} */ (x).innerText) : null, cover: el ? el.querySelectorAll('.sb-cover').length : -1 };
  });
  check('36 Ctrl+P během přípravy (prázdný náhled): tiskne se otevřená píseň', early.empty === 0 && JSON.stringify(early.songs) === JSON.stringify(['Noční město']) && early.cover === 0, JSON.stringify(early));
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await page.evaluate(() => {
    const w = /** @type {any} */ (window);
    w.__open();
    /** @type {any} */ (globalThis).LC.codec.decode = w.__origDecode;
  });
  await built(page, 3);
  const ready = await page.evaluate(() => {
    window.dispatchEvent(new Event('beforeprint'));
    const el = document.querySelector('body > .sb-print');
    return el ? { songs: el.querySelectorAll('.sb-song').length, cover: el.querySelectorAll('.sb-cover').length, title: document.title } : null;
  });
  check('36 Ctrl+P s hotovým náhledem: tiskne se zpěvník', !!ready && ready.songs === 3 && ready.cover === 1 && ready.title === 'Koncert Vánoce', JSON.stringify(ready));
  await page.waitForTimeout(1100);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
  check('36 bez afterprint: návrat na stránku výtisk uklidí a vrátí název', (await page.$$('body > .sb-print')).length === 0 && (await page.title()) === title0);
  await page.keyboard.press('Escape');
  await page.waitForSelector('.sb-screen', { state: 'detached' });

  // 11. Nečitelná píseň: vynechá se a nad náhledem je hláška.
  await page.click('.top [data-view="r"]');
  await page.evaluate((id) => localStorage.setItem('lyricon:song:' + id, location.href.split('#')[0] + '#lc1.z.poskozeno'), ids.ranni);
  await openBook(page);
  await built(page, 2);
  check('36 nečitelná píseň chybí a hláška ji jmenuje', (await page.textContent('.sb-broken')) === '1 píseň se nepodařilo načíst a ve zpěvníku chybí: Ranní vlak.' && await page.isVisible('.sb-broken'));
  await page.keyboard.press('Escape');
  check('36 1280: bez chyb v konzoli', errors.length === 0, errors.join(' | '));
  await ctx.close();

  // ---------- tmavý režim: tisk černou na bílé ----------
  {
    const dctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: 'dark' });
    await dctx.addInitScript(printStub);
    const { page: dp, errors: derr } = await open(dctx, base);
    await makeSong(dp, 'Tmavá', ['Noc']);
    await dp.click('.top [data-view="r"]');
    await openBook(dp);
    await built(dp, 1);
    check('36 tmavý: náhled list bílý, text černý', await dp.evaluate(() => getComputedStyle(/** @type {HTMLElement} */ (document.querySelector('.sb-screen .sb-sheet'))).backgroundColor === 'rgb(255, 255, 255)' &&
      getComputedStyle(/** @type {HTMLElement} */ (document.querySelector('.sb-screen .reader-part p'))).color === 'rgb(0, 0, 0)'));
    await shot(dp, 'sb04-zpevnik-1280-tmavy');
    // 760–1099 px: panel 340 px, nápověda k PDF nad náhledem místo v hlavičce.
    await dp.setViewportSize({ width: 900, height: 800 });
    await dp.waitForTimeout(200);
    const mid = await dp.evaluate(() => ({
      opts: Math.round(/** @type {HTMLElement} */ (document.querySelector('.sb-opts')).getBoundingClientRect().width),
      top: getComputedStyle(/** @type {HTMLElement} */ (document.querySelector('.sb-hint-top'))).display,
      inHint: getComputedStyle(/** @type {HTMLElement} */ (document.querySelector('.sb-hint-in'))).display,
      holder: /** @type {HTMLElement} */ (document.querySelector('.sb-holder')).getBoundingClientRect().width,
      overflow: document.documentElement.scrollWidth > innerWidth,
    }));
    check('36 900 px: panel 340, nápověda nad náhledem, náhled zmenšený', mid.opts === 340 && mid.top === 'none' && mid.inHint === 'block' && mid.holder < 794 && !mid.overflow, JSON.stringify(mid));
    await shot(dp, 'sb09-zpevnik-900-tmavy');
    await dp.emulateMedia({ forcedColors: 'active' });
    check('36 forced-colors: list náhledu s hranicí', await dp.evaluate(() => getComputedStyle(/** @type {HTMLElement} */ (document.querySelector('.sb-screen .sb-sheet'))).borderTopStyle === 'solid'));
    await shot(dp, 'sb10-zpevnik-900-forced');
    await dp.emulateMedia({ forcedColors: 'none' });
    await dp.setViewportSize({ width: 1280, height: 900 });
    await dp.click('.sb-top .sb-print-btn');
    await dp.emulateMedia({ media: 'print', colorScheme: 'dark' });
    const c = await dp.evaluate(() => ({
      bg: getComputedStyle(document.body).backgroundColor, html: getComputedStyle(document.documentElement).backgroundColor,
      text: getComputedStyle(/** @type {HTMLElement} */ (document.querySelector('.sb-print .reader-part p'))).color,
      h: getComputedStyle(/** @type {HTMLElement} */ (document.querySelector('.sb-print .reader-part h3'))).color,
    }));
    check('36 tmavý režim tiskne černou na bílé', c.bg === 'rgb(255, 255, 255)' && c.text === 'rgb(0, 0, 0)' && c.h === 'rgb(0, 0, 0)', JSON.stringify(c));
    await shot(dp, 'sb05-tisk-tmavy');
    check('36 tmavý: bez chyb v konzoli', derr.length === 0, derr.join(' | '));
    await dctx.close();
  }

  // ---------- vzhled Tmavý zvolený v aplikaci při světlém systému: list i tisk dál černé na bílém ----------
  {
    const vctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: 'light' });
    await vctx.addInitScript(printStub);
    await vctx.addInitScript(() => localStorage.setItem('lyricon:theme', 'dark'));
    const { page: vp, errors: verr } = await open(vctx, base);
    check('36 volba Tmavý při světlém systému: aplikace tmavá', await vp.evaluate(() => document.documentElement.dataset.theme === 'dark' && getComputedStyle(document.body).backgroundColor === 'rgb(14, 20, 48)'));
    await makeSong(vp, 'Zvolená noc', ['Volba']);
    await vp.click('.top [data-view="r"]');
    await openBook(vp);
    await built(vp, 1);
    const prev = await vp.evaluate(() => ({
      sheet: getComputedStyle(/** @type {HTMLElement} */ (document.querySelector('.sb-screen .sb-sheet'))).backgroundColor,
      text: getComputedStyle(/** @type {HTMLElement} */ (document.querySelector('.sb-screen .reader-part p'))).color,
      around: getComputedStyle(/** @type {HTMLElement} */ (document.querySelector('.sb-screen'))).backgroundColor,
    }));
    check('36 volba Tmavý: list náhledu bílý s černým textem, okolí listu tmavé', prev.sheet === 'rgb(255, 255, 255)' && prev.text === 'rgb(0, 0, 0)' && prev.around !== 'rgb(255, 255, 255)', JSON.stringify(prev));
    await shot(vp, 'sb12-zpevnik-1280-volba-tmavy');
    await vp.click('.sb-top .sb-print-btn');
    await vp.emulateMedia({ media: 'print', colorScheme: 'light' });
    const pc = await vp.evaluate(() => ({
      scheme: getComputedStyle(document.documentElement).colorScheme,
      bg: getComputedStyle(document.body).backgroundColor, html: getComputedStyle(document.documentElement).backgroundColor,
      text: getComputedStyle(/** @type {HTMLElement} */ (document.querySelector('.sb-print .reader-part p'))).color,
      h: getComputedStyle(/** @type {HTMLElement} */ (document.querySelector('.sb-print .reader-part h3'))).color,
    }));
    check('36 volba Tmavý tiskne černou na bílé (color-scheme light)', pc.scheme === 'light' && pc.bg === 'rgb(255, 255, 255)' && pc.html === 'rgb(255, 255, 255)' && pc.text === 'rgb(0, 0, 0)' && pc.h === 'rgb(0, 0, 0)', JSON.stringify(pc));
    const vpdf = pdfInfo(await vp.pdf({ format: 'A4' }));
    check('36 volba Tmavý: page.pdf má strany', vpdf.pages >= 1, JSON.stringify(vpdf));
    check('36 volba Tmavý: bez chyb v konzoli', verr.length === 0, verr.join(' | '));
    await vctx.close();
  }

  // ---------- iPad 1180: iOS nápověda vždy nad náhledem ----------
  {
    const ictx = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true, userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
    await ictx.addInitScript(printStub);
    const { page: ip, errors: ierr } = await open(ictx, base);
    await makeSong(ip, 'Tabletová', ['Kapela']);
    await ip.click('.top [data-view="r"]');
    await openBook(ip);
    await built(ip, 1);
    const ih = await ip.evaluate(() => ({
      top: document.querySelectorAll('.sb-hint-top').length,
      text: /** @type {HTMLElement} */ (document.querySelector('.sb-hint-in')).textContent,
      shown: getComputedStyle(/** @type {HTMLElement} */ (document.querySelector('.sb-hint-in'))).display,
    }));
    check('36 iPad 1180: iOS nápověda nad náhledem, ne v hlavičce', ih.top === 0 && ih.shown === 'block' && ih.text === 'V náhledu tisku klepni na Sdílet ↑ → Uložit do Souborů. Vznikne PDF. Když se okno tisku neotevře, otevři Lyricon v Safari.', JSON.stringify(ih));
    await shot(ip, 'sb11-zpevnik-ipad-1180');
    check('36 iPad: bez chyb v konzoli', ierr.length === 0, ierr.join(' | '));
    await ictx.close();
  }

  // ---------- telefon 390 tmavý ----------
  {
    const pctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: 'dark' });
    await pctx.addInitScript(printStub);
    const { page: pp, errors: perr } = await open(pctx, base);
    await makeSong(pp, 'Telefonní', ['Kapela']);
    await makeSong(pp, 'Druhá telefonní s dlouhým názvem písně, který se musí zalomit', ['Kapela']);
    await pp.tap('.bottom-bar [data-view="r"]');
    await pp.waitForSelector('#reader .reader-title');
    await pp.tap('#reader [data-focus="reader-book"]');
    await pp.waitForSelector('.sb-screen[open]');
    await built(pp, 2);
    const ph = await pp.evaluate(() => {
      const holder = /** @type {HTMLElement} */ (document.querySelector('.sb-holder'));
      const r = (/** @type {string} */ s) => /** @type {HTMLElement} */ (document.querySelector(s)).getBoundingClientRect();
      const small = [...document.querySelectorAll('.sb-screen button, .sb-screen select')].filter((b) => {
        const x = /** @type {HTMLElement} */ (b).getBoundingClientRect();
        return x.width > 0 && (x.width < 44 || x.height < 44);
      }).map((b) => /** @type {HTMLElement} */ (b).className || b.textContent);
      return {
        holder: holder.getBoundingClientRect().width, pw: /** @type {HTMLElement} */ (document.querySelector('.sb-preview')).clientWidth, sw: /** @type {HTMLElement} */ (document.querySelector('.sb-screen')).clientWidth, iw: innerWidth, overflow: document.documentElement.scrollWidth > innerWidth || /** @type {HTMLElement} */ (document.querySelector('.sb-screen')).scrollWidth > innerWidth,
        bottom: r('.sb-bottom').bottom, top: getComputedStyle(/** @type {HTMLElement} */ (document.querySelector('.sb-top .sb-print-btn'))).display,
        hint: /** @type {HTMLElement} */ (document.querySelector('.sb-hint-in')).textContent, opts: getComputedStyle(/** @type {HTMLElement} */ (document.querySelector('.sb-opts'))).display, small,
      };
    });
    check('36 telefon: zmenšený náhled, spodní lišta, tisk v ní, bez vodorovného posuvu', ph.holder <= ph.pw - 24 + 1 && ph.holder > 300 && !ph.overflow && Math.round(ph.bottom) === 844 && ph.top === 'none' && ph.opts === 'none', JSON.stringify(ph));
    check('36 telefon: nápověda k PDF nad náhledem, cíle ≥ 44 px', ph.hint === 'V okně tisku zvol „Uložit jako PDF“ a vypni Záhlaví a zápatí.' && ph.small.length === 0, JSON.stringify(ph.small));
    await shot(pp, 'sb06-zpevnik-390-tmavy');
    await pp.tap('.sb-opts-btn');
    await pp.waitForSelector('.sb-opts.open');
    const sheet = await pp.evaluate(() => ({
      role: document.querySelector('.sb-opts')?.getAttribute('role'), focus: document.activeElement && document.activeElement.className,
      inert: /** @type {HTMLElement} */ (document.querySelector('.sb-preview')).inert, title: getComputedStyle(/** @type {HTMLElement} */ (document.querySelector('.sb-sheet-title'))).display,
    }));
    check('36 telefon: list Možnosti zpěvníku (role dialog, fokus na Písně, náhled netečný)', sheet.role === 'dialog' && sheet.focus === 'sb-src' && sheet.inert && sheet.title === 'block', JSON.stringify(sheet));
    await shot(pp, 'sb07-moznosti-390-tmavy');
    await pp.keyboard.press('Escape');
    check('36 telefon: Esc zavře list, obrazovka zůstane, fokus na Možnosti', await pp.evaluate(() => !document.querySelector('.sb-opts.open') && !!document.querySelector('.sb-screen[open]') && !!document.activeElement && document.activeElement.classList.contains('sb-opts-btn')));
    await pp.tap('.sb-opts-btn');
    await pp.waitForSelector('.sb-opts.open');
    // Písmo 200 %: list se posouvá svisle, nic nepřetéká do strany.
    await pp.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    await pp.waitForTimeout(200);
    const zoom = await pp.evaluate(() => {
      const o = /** @type {HTMLElement} */ (document.querySelector('.sb-opts'));
      const wide = [...o.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).map((e) => e.className || e.tagName);
      return { sw: o.scrollWidth, cw: o.clientWidth, wide: wide.slice(0, 5) };
    });
    check('36 telefon: písmo 200 % v listu Možnosti bez vodorovného přetečení', zoom.sw <= zoom.cw + 1 && zoom.wide.length === 0, JSON.stringify(zoom));
    await shot(pp, 'sb08-moznosti-390-200pct');
    await pp.evaluate(() => (document.documentElement.style.fontSize = ''));
    await pp.tap('.sb-done');
    check('36 telefon: Hotovo zavře list', await pp.evaluate(() => !document.querySelector('.sb-opts.open')));
    await pp.tap('.sb-bottom .sb-print-btn');
    check('36 telefon: Tisk / PDF tiskne', await pp.evaluate(() => /** @type {any} */ (window).__prints === 1 && !!document.querySelector('body > .sb-print')));
    await pp.waitForTimeout(1100);
    await pp.tap('.sb-preview');
    check('36 telefon: bez afterprint (iOS) uklidí výtisk první dotek', (await pp.$$('body > .sb-print')).length === 0);
    check('36 telefon: bez chyb v konzoli', perr.length === 0, perr.join(' | '));
    await pctx.close();
  }

  // ---------- výkon: 200 písní s akordy ----------
  {
    const vctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await vctx.addInitScript(printStub);
    const { page: vp, errors: verr } = await open(vctx, base);
    await makeSong(vp, 'Vzor', ['Velký'], ['Když Praha spí a lampy svítí nad řekou', 'a svítání je daleko, daleko za mostem', 'kde tramvaj zvoní do tmy', 'a já jdu domů sám']);
    await addChords(vp);
    // 199 dalších písní ze vzoru přímo do úložiště (jako z jiného zařízení), pak obnovení stránky.
    await vp.evaluate(async () => {
      const D = /** @type {any} */ (globalThis).lyriconDebug;
      const L = /** @type {any} */ (globalThis).LC;
      const src = D.song();
      const href = location.href.split('#')[0];
      for (let i = 1; i < 200; i++) {
        const s = JSON.parse(JSON.stringify(src));
        s.id = L.util.randomSongId();
        s.t = 'Píseň ' + String(i).padStart(3, '0');
        s.u = src.u - i;
        localStorage.setItem('lyricon:song:' + s.id, L.codec.withFragment(href, await L.codec.encode(s)));
      }
    });
    await vp.reload();
    await vp.waitForSelector('html[data-ready="1"]');
    await waitFor(vp, `document.querySelectorAll('#library .song-title').length >= 200`, 20000);
    await vp.click('.top [data-view="r"]');
    await vp.waitForSelector('#reader .reader-title');
    // Texty ukazatele „Připravuji N z 200…“ během stavby.
    await vp.evaluate(() => {
      /** @type {any} */ (window).__progress = [];
      new MutationObserver(() => {
        const p = document.querySelector('.sb-progress');
        if (p && p.textContent) /** @type {any} */ (window).__progress.push(p.textContent);
      }).observe(document.body, { subtree: true, childList: true, characterData: true });
    });
    const tb = Date.now();
    await vp.click('#reader [data-focus="reader-book"]');
    await built(vp, 200, 60000);
    const buildMs = Date.now() - tb;
    const progressSeen = await vp.evaluate(() => /** @type {any} */ (window).__progress || []);
    check('36 výkon: náhled 200 písní s akordy do 5 s (atlas pod zátěží; cíl < 2 s)', buildMs < 5000, buildMs + ' ms, ukazatel: ' + (progressSeen.length ? progressSeen[0] + ' … ' + progressSeen[progressSeen.length - 1] : 'neukázal se (pod 300 ms)'));
    check('36 výkon: ukazatel jen ve tvaru „Připravuji N z 200…“', progressSeen.every((/** @type {string} */ x) => /^Připravuji \d+ z 200…$/.test(x)), JSON.stringify(progressSeen.slice(0, 3)));
    const reorder = await vp.evaluate(async () => {
      const t = performance.now();
      const b = /** @type {HTMLElement} */ (document.querySelector('.sb-opts .setlist-row:nth-child(2) .setlist-mv[aria-label$=" výš"]'));
      b.click();
      await new Promise((r) => setTimeout(r, 0));
      while (document.querySelector('.sb-screen .sb-song .sb-title')?.textContent !== '1.Píseň 002') await new Promise((r) => setTimeout(r, 10));
      return Math.round(performance.now() - t);
    });
    check('36 výkon: přesun písně přeskládá 200 písní bez nové stavby', reorder < 2000, reorder + ' ms (včetně odkladu 150 ms)');
    const fontMs = await vp.evaluate(() => {
      const t = performance.now();
      /** @type {HTMLElement} */ (document.querySelector('.sb-opts .seg-opt input[value="l"]')).click();
      void (/** @type {HTMLElement} */ (document.querySelector('.sb-screen .sb-doc')).offsetHeight);
      return Math.round(performance.now() - t);
    });
    const tp = Date.now();
    await vp.click('.sb-top .sb-print-btn');
    const prepMs = Date.now() - tp;
    await vp.emulateMedia({ media: 'print' });
    const tpdf = Date.now();
    const big = pdfInfo(await vp.pdf({ format: 'A4' }));
    const pdfMs = Date.now() - tpdf;
    await vp.emulateMedia({ media: 'screen' });
    await vp.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    // Pomalé zařízení (CPU 6× pomaleji): ukazatel „Připravuji N z 200…“ po 300 ms, tisk mezitím zakázaný.
    await vp.keyboard.press('Escape');
    await vp.waitForSelector('.sb-screen', { state: 'detached' });
    const cdp = await vctx.newCDPSession(vp);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
    await vp.evaluate(() => (/** @type {any} */ (window).__progress = []));
    await vp.click('#reader [data-focus="reader-book"]');
    const slow = Date.now();
    await waitFor(vp, `/^Připravuji \\d+ z 200…$/.test((document.querySelector('.sb-progress') || {}).textContent || '') && document.querySelector('.sb-top .sb-print-btn').getAttribute('aria-disabled') === 'true'`, 30000).then(() => true, () => false);
    await built(vp, 200, 60000);
    const slowMs = Date.now() - slow;
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    const seen = await vp.evaluate(() => /** @type {any} */ (window).__progress);
    check('36 výkon: pomalé zařízení ukáže Připravuji N z 200…', seen.length > 0 && seen.every((/** @type {string} */ x) => /^Připravuji \d+ z 200…$/.test(x)), seen.length + '× (' + (seen[0] || '') + ' … ' + (seen[seen.length - 1] || '') + '), stavba při CPU 6× ' + slowMs + ' ms');
    check('36 výkon: PDF 200 písní', big.pages >= 30 && big.links === 200, `${big.pages} stran, ${big.links} odkazů; písmo ${fontMs} ms, příprava tisku ${prepMs} ms, page.pdf ${pdfMs} ms`);
    check('36 výkon: bez chyb v konzoli', verr.length === 0, verr.join(' | '));
    await vctx.close();
  }
};
