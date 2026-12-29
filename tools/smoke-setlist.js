// Smoke 35 – pořadí písní štítku (zpěvník krok A, UX zkoušky/koncertu kap. 4): tlačítko Hrát ve
// Čtení, dialog Hrát se zdrojem Se štítkem, výchozí pořadí podle názvu, odznak capa, přesun ˄ ˅ myší a Alt+↑/↓
// z klávesnice (fokus zůstane, hlášení pro čtečku), zaškrtnutí = zařadit/vynechat, tah za úchyt myší
// (page.mouse) i prstem (dotykové události CDP), Esc během tahu tah zruší a dialog nechá, Seřadit s Vrátit,
// Kopírovat pořadí (schránka), pořadí přežije zavření i obnovení stránky, písně (lyricon:song:*) se
// nemění, Esc a Zrušit vrátí fokus na tlačítko, klik dovnitř na neinteraktivní místo dialog nezavře,
// Tab/Shift+Tab drží fokus v dialogu. Telefon 390: tah prstem, cíle ≥ 44 px, bez vodorovného posuvu;
// tmavý režim. Změna pořadí během tahu (puštění podle cílové písně), role list, hlášení v DOM, nástroje
// v jedné řádce na 1280, telefon 320 s písmem 200 % (odznak pod názvem). Jen sekce 35: SMOKE_ONLY=35.
'use strict';

/** @param {any} t */
module.exports = async function smokeSetlist(t) {
  const { browser, port, check, open, shot, waitFor } = t;
  const base = `http://127.0.0.1:${port}/sub/dir/index.html`;

  /** Nová píseň s názvem, jedním řádkem a štítky. @param {any} page @param {string} title @param {string[]} tags */
  async function makeSong(page, title, tags) {
    const prev = await page.evaluate('lyriconDebug.song().id');
    if (await page.evaluate('innerWidth < 760')) {
      await page.tap('#lib-toggle');
      await page.waitForTimeout(300);
    }
    await page.click('.new-song');
    await page.click('.menu button:has-text("Prázdná")');
    await waitFor(page, `lyriconDebug.song().id !== ${JSON.stringify(prev)} && document.activeElement && document.activeElement.matches('#editor .line .text')`);
    await page.keyboard.type('řádek písně ' + title.toLowerCase());
    await page.evaluate(([ti, g]) => {
      const D = /** @type {any} */ (globalThis).lyriconDebug;
      D.act({ type: 'setTitle', t: ti });
      D.act({ type: 'setTags', tags: g });
    }, [title, tags]);
    await page.evaluate('lyriconDebug.flush()');
    await waitFor(page, `[...document.querySelectorAll('#library .song-title')].some((x) => x.textContent === ${JSON.stringify(title)})`);
    return /** @type {string} */ (await page.evaluate('lyriconDebug.song().id'));
  }

  /** Názvy v seznamu dialogu. @param {any} page */
  const titles = (page) => page.$$eval('.setlist-dialog .setlist-row .setlist-t', (els) => els.map((e) => e.textContent));
  /** Čísla v seznamu dialogu. @param {any} page */
  const nums = (page) => page.$$eval('.setlist-dialog .setlist-row .setlist-n', (els) => els.map((e) => e.textContent));
  /** data-k prvku s fokusem (nebo jeho třída / tag). @param {any} page */
  const focusK = (page) => page.evaluate(() => {
    const a = /** @type {HTMLElement | null} */ (document.activeElement);
    return !a ? '' : a.dataset.k || a.dataset.focus || a.className || a.tagName;
  });
  /** Text hlášení pro čtečku v komponentě (zapisuje se se zpožděním 50 ms). @param {any} page @param {string} text */
  const liveIs = (page, text) => waitFor(page, `(() => { const l = document.querySelector('.setlist-dialog .setlist-editor [aria-live]'); return !!l && l.textContent === ${JSON.stringify(text)}; })()`, 3000).then(() => true, () => false);
  /** Všechny uložené písně (pro kontrolu, že pořadí písně nemění). @param {any} page */
  const songsRaw = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('lyricon:song:')).sort().map((k) => k + '=' + localStorage.getItem(k)).join('\n'));
  /** Řádek seznamu podle názvu. @param {any} page @param {string} title */
  const rowBox = async (page, title) => {
    const li = page.locator('.setlist-dialog .setlist-row', { hasText: title });
    return { grip: await li.locator('.setlist-grip').boundingBox(), row: await li.boundingBox() };
  };
  // Pořadí písní je v dialogu Hrát pod volbou Se štítkem (krok hraní nahradil dočasné tlačítko).
  const openDialog = async (/** @type {any} */ page) => {
    await page.click('#reader [data-focus="reader-play"]');
    await page.waitForSelector('.setlist-dialog[open]');
    await page.click('.setlist-dialog .play-opt-l');
    await page.focus('.setlist-dialog .setlist-tag');
  };

  // ---------- počítač 1280 ----------
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: `http://127.0.0.1:${port}` });
  const { page, errors } = await open(ctx, base);
  const ids = {
    ranni: await makeSong(page, 'Ranní vlak', ['Koncert']),
    most: await makeSong(page, 'Most přes řeku', ['koncert']),
    nocni: await makeSong(page, 'Noční město', ['Koncert']),
    jina: await makeSong(page, 'Jiná', ['Zkouška']),
    cajovna: await makeSong(page, 'Čajovna', ['Koncert', 'Zkouška']),
  };
  // Capo 3 a transpozice +2 u Noční město na tomto zařízení (nastavení akordů podle id písně).
  await page.evaluate((id) => localStorage.setItem('lyricon:chord-key', JSON.stringify([[id, 2, 3]])), ids.nocni);
  await page.click('.top [data-view="r"]');
  await page.waitForSelector('#reader .reader-title');

  // 1. Čtení: Hrát vlevo, pak Kopírovat text a Stáhnout TXT; Tab v tomto pořadí.
  const tools = await page.$$eval('#reader .reader-tools button', (els) => els.map((e) => e.textContent));
  const lead = await page.$eval('#reader [data-focus="reader-play"]', (el) => {
    const r = el.getBoundingClientRect();
    const p = /** @type {HTMLElement} */ (el.parentElement).getBoundingClientRect();
    return { left: Math.round(r.left - p.left), popup: el.getAttribute('aria-haspopup') };
  });
  check('35: Čtení má vlevo „Hrát“ (aria-haspopup dialog), pak Zpěvník, Kopírovat text a Stáhnout TXT',
    JSON.stringify(tools) === JSON.stringify(['Hrát', 'Zpěvník', 'Kopírovat text', 'Stáhnout TXT']) && lead.left === 0 && lead.popup === 'dialog', JSON.stringify({ tools, lead }));
  // Přepnutí na Čtení uloží pohled písně (ui) se zpožděním: počkat, ať se do porovnání nepočítá.
  await page.evaluate('lyriconDebug.flush()');
  await page.waitForTimeout(600);
  await page.evaluate('lyriconDebug.flush()');
  const before = await songsRaw(page);

  // 2. Dialog: výchozí štítek = první štítek otevřené písně, fokus na výběru, pořadí podle názvu.
  await openDialog(page);
  const st = await page.evaluate(() => {
    const sel = /** @type {HTMLSelectElement} */ (document.querySelector('.setlist-dialog .setlist-tag'));
    return { value: sel.value, options: [...sel.options].map((o) => o.textContent), focus: document.activeElement === sel,
      title: document.querySelector('.setlist-dialog h2')?.textContent, hint: document.querySelector('.setlist-dialog .hint')?.textContent };
  });
  check('35: dialog Hrát, Se štítkem – štítek Koncert (první štítek písně), fokus na výběru štítku, volby „štítek · počet“',
    st.value === 'koncert' && st.focus && st.title === 'Hrát' && JSON.stringify(st.options) === JSON.stringify(['Koncert · 4', 'Zkouška · 2']), JSON.stringify(st));
  check('35: věta pod seznamem podle UX',
    st.hint === 'Pořadí a vynechané písně si Lyricon pamatuje pro tento štítek na tomto zařízení.', String(st.hint));
  check('35: výchozí pořadí podle názvu (Č za C), čísla 1–4',
    JSON.stringify(await titles(page)) === JSON.stringify(['Čajovna', 'Most přes řeku', 'Noční město', 'Ranní vlak']) && JSON.stringify(await nums(page)) === '["1","2","3","4"]',
    JSON.stringify([await titles(page), await nums(page)]));
  const badge = await page.$$eval('.setlist-dialog .setlist-row', (els) => els.map((li) => (li.querySelector('.setlist-key') || { textContent: '' }).textContent));
  check('35: odznak transpozice a capa jen u Noční město (+2 c3)', JSON.stringify(badge) === JSON.stringify(['', '', '+2 c3', '']), JSON.stringify(badge));
  const a11y = await page.evaluate(() => {
    const li = document.querySelectorAll('.setlist-dialog .setlist-row');
    const up = li[0].querySelector('.setlist-mv');
    const down = li[3].querySelectorAll('.setlist-mv')[1];
    const box = /** @type {HTMLInputElement} */ (li[1].querySelector('input[type=checkbox]'));
    return { ol: document.querySelector('.setlist-dialog ol.setlist') !== null, up: up?.getAttribute('aria-label'), upDis: up?.getAttribute('aria-disabled'),
      down: down?.getAttribute('aria-label'), downDis: down?.getAttribute('aria-disabled'), box: box.labels && box.labels[0] ? box.labels[0].textContent : '',
      grip: li[0].querySelector('.setlist-grip')?.getAttribute('aria-hidden') };
  });
  check('35: seznam je <ol>, zaškrtávátko s popiskem názvu, ˄ ˅ s názvem v aria-label, na krajích aria-disabled, úchyt skrytý čtečce',
    a11y.ol && a11y.up === 'Posunout Čajovna výš' && a11y.upDis === 'true' && a11y.down === 'Posunout Ranní vlak níž' && a11y.downDis === 'true' &&
    /Most přes řeku/.test(a11y.box) && a11y.grip === 'true', JSON.stringify(a11y));
  await shot(page, 'sl01-dialog-1280');
  const lay1280 = await page.evaluate(() => {
    const ol = document.querySelector('.setlist-dialog ol.setlist');
    const msg = /** @type {HTMLElement} */ (document.querySelector('.setlist-dialog .setlist-msg'));
    const li = [...document.querySelectorAll('.setlist-dialog .setlist-row')].find((r) => r.querySelector('.setlist-key'));
    const t = li ? li.querySelector('.setlist-t').getBoundingClientRect() : null;
    const k = li ? li.querySelector('.setlist-key').getBoundingClientRect() : null;
    const tops = [...document.querySelectorAll('.setlist-dialog .setlist-tools > *')].map((e) => Math.round(e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2));
    return { role: ol && ol.getAttribute('role'), msgShown: getComputedStyle(msg).display !== 'none', msgEmpty: msg.textContent === '',
      oneRow: !!t && !!k && k.left >= t.right - 1 && Math.abs((k.top + k.height / 2) - (t.top + t.height / 2)) < 4, toolsRow: Math.max(...tops) - Math.min(...tops) <= 2 };
  });
  check('35: <ol> má role list, prázdné hlášení (role status) není display:none, odznak vedle názvu, nástroje v jedné řádce',
    lay1280.role === 'list' && lay1280.msgShown && lay1280.msgEmpty && lay1280.oneRow && lay1280.toolsRow, JSON.stringify(lay1280));

  // 3. Klik na ˅ u Most přes řeku: posun níž, fokus zůstane na ˅ té písně, hlášení.
  await page.locator('.setlist-dialog .setlist-row', { hasText: 'Most přes řeku' }).locator('.setlist-mv').nth(1).click();
  check('35: ˅ myší posune píseň níž a fokus zůstane na ˅ přesunuté písně',
    JSON.stringify(await titles(page)) === JSON.stringify(['Čajovna', 'Noční město', 'Most přes řeku', 'Ranní vlak']) && (await focusK(page)) === 'down:' + ids.most,
    JSON.stringify([await titles(page), await focusK(page)]));
  check('35: čtečka slyší „Most přes řeku je teď 3. z 4.“', await liveIs(page, 'Most přes řeku je teď 3. z 4.'));

  // 4. Alt+↑ z klávesnice (fokus na ˅): zpět nahoru, fokus pořád na ˅ té písně.
  await page.keyboard.press('Alt+ArrowUp');
  await page.keyboard.press('Alt+ArrowUp');
  check('35: Alt+↑ dvakrát posune píseň o dvě místa výš, fokus zůstane',
    JSON.stringify(await titles(page)) === JSON.stringify(['Most přes řeku', 'Čajovna', 'Noční město', 'Ranní vlak']) && (await focusK(page)) === 'down:' + ids.most,
    JSON.stringify([await titles(page), await focusK(page)]));
  check('35: hlášení „Most přes řeku je teď 1. z 4.“', await liveIs(page, 'Most přes řeku je teď 1. z 4.'));
  await page.keyboard.press('Alt+ArrowUp');
  check('35: Alt+↑ na prvním místě nic nedělá', (await titles(page))[0] === 'Most přes řeku' && (await focusK(page)) === 'down:' + ids.most);

  // 5. Jen klávesnice: Shift+Tab na zaškrtávátko řádku, mezerník vynechá píseň (číslo –, ostatní se přečíslují).
  await page.keyboard.press('Shift+Tab'); // ˄
  await page.keyboard.press('Shift+Tab'); // zaškrtávátko
  const onBox = await focusK(page);
  await page.keyboard.press('Space');
  check('35: Tab vede přes zaškrtávátko, ˄, ˅; mezerník vynechá píseň (číslo –, ostatní 1–3)',
    onBox === 'on:' + ids.most && JSON.stringify(await nums(page)) === '["–","1","2","3"]' && (await focusK(page)) === 'on:' + ids.most,
    JSON.stringify([onBox, await nums(page), await focusK(page)]));
  // Alt+↓ na zaškrtávátku taky přesouvá; vynechaná píseň hlásí místo v seznamu.
  await page.keyboard.press('Alt+ArrowDown');
  check('35: Alt+↓ na zaškrtávátku přesune i vynechanou píseň, hlášení s „vynechaná“',
    (await titles(page))[1] === 'Most přes řeku' && (await focusK(page)) === 'on:' + ids.most && await liveIs(page, 'Most přes řeku je teď na 2. místě z 4 (vynechaná).'),
    JSON.stringify(await titles(page)));
  await page.keyboard.press('Space');
  check('35: mezerník píseň zase zařadí', JSON.stringify(await nums(page)) === '["1","2","3","4"]');

  // 6. Tah myší za úchyt: Ranní vlak (poslední) nahoru na první místo.
  {
    const from = await rowBox(page, 'Ranní vlak');
    const to = await rowBox(page, 'Čajovna');
    await page.mouse.move(from.grip.x + from.grip.width / 2, from.grip.y + from.grip.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.grip.x + from.grip.width / 2, to.row.y + 4, { steps: 12 });
    const during = await page.evaluate(() => ({ dragging: !!document.querySelector('.setlist.dragging .setlist-row.dragging'), shifted: [...document.querySelectorAll('.setlist-row')].filter((r) => /** @type {HTMLElement} */ (r).style.transform).length }));
    await page.mouse.up();
    check('35: tah myší za úchyt: řádek jde za myší, ostatní uhýbají, puštění uloží pořadí',
      during.dragging && during.shifted >= 3 && JSON.stringify(await titles(page)) === JSON.stringify(['Ranní vlak', 'Čajovna', 'Most přes řeku', 'Noční město']),
      JSON.stringify([during, await titles(page)]));
    check('35: po tahu hlášení nové pozice', await liveIs(page, 'Ranní vlak je teď 1. z 4.'));
  }

  // 6b. Pořadí se během tahu změní (synchronizace z jiné karty): puštění přesune podle cílové písně,
  // ne o posun spočtený na začátku tahu. Noční město (4.) na místo Čajovny (2.) = před Čajovnu.
  {
    const from = await rowBox(page, 'Noční město');
    const to = await rowBox(page, 'Čajovna');
    await page.mouse.move(from.grip.x + from.grip.width / 2, from.grip.y + from.grip.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.grip.x + from.grip.width / 2, to.row.y + 4, { steps: 12 });
    const setOrder = (/** @type {string[]} */ o) => page.evaluate((list) => {
      const all = JSON.parse(localStorage.getItem('lyricon:setlists') || '{}');
      all.koncert = { ...all.koncert, o: list };
      localStorage.setItem('lyricon:setlists', JSON.stringify(all));
    }, o);
    await setOrder([ids.cajovna, ids.most, ids.ranni, ids.nocni]);
    await page.mouse.up();
    check('35: změna pořadí během tahu – puštění dá píseň před cílovou píseň (ne o původní posun)',
      JSON.stringify(await titles(page)) === JSON.stringify(['Noční město', 'Čajovna', 'Most přes řeku', 'Ranní vlak']), JSON.stringify(await titles(page)));
    // Zpět na pořadí z kroku 6 (překreslení zaškrtnutím tam a zpět).
    await setOrder([ids.ranni, ids.cajovna, ids.most, ids.nocni]);
    const box = page.locator('.setlist-dialog .setlist-row', { hasText: 'Most přes řeku' }).locator('input[type=checkbox]');
    await box.click();
    await box.click();
    check('35: (pořadí z kroku 6 obnoveno)', JSON.stringify(await titles(page)) === JSON.stringify(['Ranní vlak', 'Čajovna', 'Most přes řeku', 'Noční město']), JSON.stringify(await titles(page)));
  }

  // 7. Esc během tahu tah zruší, dialog zůstane otevřený a pořadí beze změny.
  {
    const from = await rowBox(page, 'Noční město');
    await page.mouse.move(from.grip.x + 10, from.grip.y + 10);
    await page.mouse.down();
    await page.mouse.move(from.grip.x + 10, from.grip.y - 90, { steps: 8 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    check('35: Esc během tahu tah zruší a dialog nechá otevřený',
      (await page.$$('.setlist-dialog[open]')).length === 1 && JSON.stringify(await titles(page)) === JSON.stringify(['Ranní vlak', 'Čajovna', 'Most přes řeku', 'Noční město']) &&
      (await page.$$('.setlist-row[style*="transform"], .setlist.dragging')).length === 0, JSON.stringify(await titles(page)));
  }

  // 8. Seřadit podle názvu + Vrátit (zpráva s Vrátit uvnitř dialogu).
  await page.click('.setlist-dialog .setlist-tools button:has-text("Podle názvu")');
  const sorted = await titles(page);
  const msg = await page.$eval('.setlist-dialog .setlist-msg', (e) => e.textContent);
  check('35: Seřadit podle názvu přeřadí seznam a ukáže „Seřazeno podle názvu.“ s Vrátit',
    JSON.stringify(sorted) === JSON.stringify(['Čajovna', 'Most přes řeku', 'Noční město', 'Ranní vlak']) && msg === 'Seřazeno podle názvu.Vrátit', JSON.stringify([sorted, msg]));
  await page.click('.setlist-dialog .setlist-msg button:has-text("Vrátit")');
  check('35: Vrátit vrátí předchozí pořadí, zpráva zmizí',
    JSON.stringify(await titles(page)) === JSON.stringify(['Ranní vlak', 'Čajovna', 'Most přes řeku', 'Noční město']) && (await page.$eval('.setlist-dialog .setlist-msg', (e) => e.textContent)) === '');
  await page.click('.setlist-dialog .setlist-tools button:has-text("Nejnovější první")');
  check('35: Seřadit nejnovější první (Čajovna vznikla poslední)',
    JSON.stringify(await titles(page)) === JSON.stringify(['Čajovna', 'Noční město', 'Most přes řeku', 'Ranní vlak']) &&
    (await page.$eval('.setlist-dialog .setlist-msg', (e) => e.textContent)) === 'Seřazeno od nejnovější.Vrátit', JSON.stringify(await titles(page)));
  await page.click('.setlist-dialog .setlist-msg button:has-text("Vrátit")');

  // 9. Vynechaná píseň se do Kopírovat pořadí nedostane; capo ano, transpozice ne.
  await page.locator('.setlist-dialog .setlist-row', { hasText: 'Most přes řeku' }).locator('input[type=checkbox]').click();
  await page.evaluate(() => navigator.clipboard.writeText(''));
  await page.click('.setlist-dialog .setlist-copy');
  await waitFor(page, `document.querySelector('.setlist-dialog .setlist-msg').textContent === 'Pořadí je ve schránce.'`, 3000).catch(() => {});
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  check('35: Kopírovat pořadí – název štítku, jen zařazené písně, capo u Noční město, transpozice ne; „Pořadí je ve schránce.“',
    clip === 'Koncert\n1. Ranní vlak\n2. Čajovna\n3. Noční město (capo 3)\n', JSON.stringify(clip));

  // 10. Klik dovnitř na neinteraktivní místo dialog nezavře; Tab/Shift+Tab z krajů zůstane v dialogu.
  await page.click('.setlist-dialog .hint');
  check('35: klik na text v dialogu dialog nezavře', (await page.$$('.setlist-dialog[open]')).length === 1);
  // Modální <dialog>: stránka pod ním je netečná, Tab z posledního prvku jde nanejvýš do lišty prohlížeče
  // (v headless body), nikdy na prvek stránky; Shift+Tab se vrátí do dialogu.
  const outside = () => page.evaluate(() => {
    const a = document.activeElement;
    return !!a && a !== document.body && !a.closest('.setlist-dialog');
  });
  await page.locator('.setlist-dialog .dialog-buttons .play-go').focus();
  await page.keyboard.press('Tab');
  const out1 = await outside();
  await page.keyboard.press('Shift+Tab');
  const back = await page.evaluate(() => !!document.activeElement && !!document.activeElement.closest('.setlist-dialog'));
  await page.locator('.setlist-dialog .setlist-tag').focus();
  await page.keyboard.press('Shift+Tab');
  const out2 = await outside();
  await page.keyboard.press('Tab');
  const back2 = await page.evaluate(() => !!document.activeElement && !!document.activeElement.closest('.setlist-dialog'));
  check('35: Tab ze Začít ani Shift+Tab z výběru štítku nevede fokus na stránku pod dialogem a vrací se do dialogu', !out1 && !out2 && back && back2,
    JSON.stringify({ out1, back, out2, back2 }));

  // 11. Zrušit zavře, fokus na Hrát; pořadí po znovuotevření i po obnovení stránky zůstane.
  await page.click('.setlist-dialog .dialog-buttons button:has-text("Zrušit")');
  await waitFor(page, `!document.querySelector('.setlist-dialog') && document.activeElement && document.activeElement.dataset.focus === 'reader-play'`, 2000).catch(() => {});
  check('35: Zrušit zavře dialog a vrátí fokus na Hrát',
    (await page.$$('.setlist-dialog')).length === 0 && (await focusK(page)) === 'reader-play', await focusK(page));
  const after = await songsRaw(page);
  check('35: pořadí ani vynechání písně nemění (lyricon:song:* beze změny)', after === before,
    after.split('\n').filter((l) => !before.split('\n').includes(l)).map((l) => l.slice(0, 60)).join(' | '));
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('lyricon:setlists') || '{}'));
  check('35: pořadí uložené v zařízení pod štítkem (lyricon:setlists, o + x)',
    JSON.stringify(saved.koncert && saved.koncert.o) === JSON.stringify([ids.ranni, ids.cajovna, ids.most, ids.nocni]) && JSON.stringify(saved.koncert.x) === JSON.stringify([ids.most]),
    JSON.stringify(saved));
  await page.reload();
  await page.waitForSelector('html[data-ready="1"]');
  await page.waitForSelector('#reader .reader-title');
  await openDialog(page);
  check('35: po obnovení stránky pořadí i vynechání zůstanou',
    JSON.stringify(await titles(page)) === JSON.stringify(['Ranní vlak', 'Čajovna', 'Most přes řeku', 'Noční město']) && JSON.stringify(await nums(page)) === '["1","2","–","3"]',
    JSON.stringify([await titles(page), await nums(page)]));

  // 12. Jiný štítek: jiný seznam (výchozí podle názvu).
  await page.selectOption('.setlist-dialog .setlist-tag', 'zkouška');
  check('35: změna štítku ukáže jeho písně', JSON.stringify(await titles(page)) === JSON.stringify(['Čajovna', 'Jiná']));
  // Žádná zařazená píseň → upozornění.
  for (const n of ['Čajovna', 'Jiná']) await page.locator('.setlist-dialog .setlist-row', { hasText: n }).locator('input[type=checkbox]').click();
  check('35: 0 zařazených písní → „Vyber aspoň jednu píseň.“',
    (await page.isVisible('.setlist-dialog .setlist-warn')) && (await page.textContent('.setlist-dialog .setlist-warn')) === 'Vyber aspoň jednu píseň.');
  await page.keyboard.press('Escape');
  await waitFor(page, `!document.querySelector('.setlist-dialog')`, 2000).catch(() => {});
  check('35: Esc zavře dialog a vrátí fokus na Hrát', (await page.$$('.setlist-dialog')).length === 0 && (await focusK(page)) === 'reader-play', await focusK(page));
  check('35: počítač bez chyb v konzoli', errors.length === 0, errors.join(' | '));
  await ctx.close();

  // ---------- telefon 390 (dotyk) světlý i tmavý ----------
  for (const scheme of ['light', 'dark']) {
    const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, colorScheme: /** @type {any} */ (scheme) });
    const { page: mp, errors: merr } = await open(mctx, base);
    await makeSong(mp, 'Ranní vlak', ['Koncert']);
    await makeSong(mp, 'Most přes řeku', ['Koncert']);
    await makeSong(mp, 'Čajovna', ['Koncert']);
    // Při psaní je spodní lišta schovaná: pole opustit.
    await mp.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).blur());
    await mp.tap('.bottom-bar [data-view="r"]');
    await mp.waitForSelector('#reader .reader-title');
    await mp.tap('#reader [data-focus="reader-play"]');
    await mp.waitForSelector('.setlist-dialog[open]');
    await mp.tap('.setlist-dialog .play-opt-l');
    const lay = await mp.evaluate(() => {
      const small = [...document.querySelectorAll('.setlist-dialog button, .setlist-dialog .setlist-label')].filter((e) => {
        const r = e.getBoundingClientRect();
        return r.width && (r.height < 43.5 || (e.classList.contains('setlist-mv') && r.width < 43.5));
      }).map((e) => e.className || e.textContent);
      const d = /** @type {HTMLElement} */ (document.querySelector('.setlist-dialog')).getBoundingClientRect();
      return { small, over: document.documentElement.scrollWidth > innerWidth + 1, inside: d.left >= 0 && d.right <= innerWidth };
    });
    check(`35: telefon ${scheme}: cíle ≥ 44 px, dialog v okně, bez vodorovného posuvu`, !lay.small.length && !lay.over && lay.inside, JSON.stringify(lay));
    // Tah prstem za úchyt: Ranní vlak (poslední) na první místo. Dotyk přes CDP (touchStart/Move/End).
    const cdp = await mctx.newCDPSession(mp);
    const from = await rowBox(mp, 'Ranní vlak');
    const to = await rowBox(mp, 'Čajovna');
    const x = from.grip.x + from.grip.width / 2;
    const y0 = from.grip.y + from.grip.height / 2;
    const touch = (/** @type {string} */ type, /** @type {number} */ y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    await touch('touchStart', y0);
    for (let i = 1; i <= 10; i++) await touch('touchMove', y0 + ((to.row.y + 4) - y0) * i / 10);
    await touch('touchEnd', 0);
    await waitFor(mp, `document.querySelector('.setlist-dialog .setlist-row .setlist-t').textContent === 'Ranní vlak'`, 3000).catch(() => {});
    check(`35: telefon ${scheme}: tah prstem za úchyt přesune píseň`,
      JSON.stringify(await titles(mp)) === JSON.stringify(['Ranní vlak', 'Čajovna', 'Most přes řeku']), JSON.stringify(await titles(mp)));
    // Ťuk na ˅ (touchscreen) taky přesouvá.
    const dn = await mp.locator('.setlist-dialog .setlist-row', { hasText: 'Ranní vlak' }).locator('.setlist-mv').nth(1).boundingBox();
    // Chromium ťuk těsně po dotykovém tahu nebere jako klik (i na prázdné stránce): chvíli počkat.
    await mp.waitForTimeout(800);
    await mp.touchscreen.tap(dn.x + dn.width / 2, dn.y + dn.height / 2);
    await waitFor(mp, `document.querySelectorAll('.setlist-dialog .setlist-row .setlist-t')[1].textContent === 'Ranní vlak'`, 2000).catch(() => {});
    check(`35: telefon ${scheme}: ťuk na ˅ posune píseň`, (await titles(mp))[1] === 'Ranní vlak', JSON.stringify(await titles(mp)));
    await shot(mp, 'sl02-dialog-390-' + scheme);
    check(`35: telefon ${scheme}: bez chyb v konzoli`, merr.length === 0, merr.join(' | '));
    await mctx.close();
  }

  // ---------- telefon 320, písmo 200 %: odznak pod názvem, název vidět celý ----------
  {
    const nctx = await browser.newContext({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const { page: np, errors: nerr } = await open(nctx, base);
    const long = await makeSong(np, 'Píseň s dlouhým názvem na úzkém displeji', ['Koncert']);
    await np.evaluate((id) => localStorage.setItem('lyricon:chord-key', JSON.stringify([[id, -3, 5]])), long);
    await np.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).blur());
    await np.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    await np.tap('.bottom-bar [data-view="r"]');
    await np.waitForSelector('#reader .reader-title');
    await np.tap('#reader [data-focus="reader-play"]');
    await np.waitForSelector('.setlist-dialog[open]');
    await np.tap('.setlist-dialog .play-opt-l');
    const nl = await np.evaluate(() => {
      const li = /** @type {HTMLElement} */ (document.querySelector('.setlist-dialog .setlist-row'));
      const t = /** @type {HTMLElement} */ (li.querySelector('.setlist-t'));
      const k = /** @type {HTMLElement} */ (li.querySelector('.setlist-key'));
      const tr = t.getBoundingClientRect();
      const kr = k.getBoundingClientRect();
      const lr = li.getBoundingClientRect();
      return { font: getComputedStyle(t).fontSize, below: kr.top >= tr.bottom - 1, clipped: t.scrollWidth > t.clientWidth + 1 || t.scrollHeight > t.clientHeight + 1,
        width: Math.round(tr.width), inRow: tr.left >= lr.left && tr.right <= lr.right + 1 && kr.right <= lr.right + 1, over: document.documentElement.scrollWidth > innerWidth + 1 };
    });
    check('35: telefon 320 při 200 % písma: odznak pod názvem, název celý (zalomený), nic nepřetéká',
      nl.below && !nl.clipped && nl.width >= 60 && nl.inRow && !nl.over, JSON.stringify(nl));
    await shot(np, 'sl03-dialog-320-200pct');
    check('35: telefon 320: bez chyb v konzoli', nerr.length === 0, nerr.join(' | '));
    await nctx.close();
  }
};
