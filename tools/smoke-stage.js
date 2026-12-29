// Smoke 37 – hraní, zkouška a koncert (UX zkoušky/koncertu kap. 2.1, 2.2, 3.2–3.6, 5, 7, 8; tech kap. 2, 7):
// tlačítko Hrát ve Čtení, dialog Hrát (zdroj, režim, Začít / Od „…“, 0 vybraných), zkouška (lišta, poznámka písně
// a varianty, nerozhodnutý řádek, meta se štítky, Upravit → Psaní na řádku), koncert (celá obrazovka jen v gestu,
// lišta na 4 s / Tab / ťuk nahoře, žádná hláška během hraní, po konci ano), klávesy a pedál (PageDown/PageUp, šipky,
// mezerník, Enter, repeat ignorován, karta Další a druhý stisk, Zpět na začátku → konec předchozí, N/P, Home/End,
// +/−, Esc i v celé obrazovce), ťuk (levá třetina / zbytek / horní pás, tah prstem neotáčí), Wake Lock (request
// při startu, znovu po visibilitychange, release na konci; bez API věta v Aa), nabídky Aa / Písně / Akordy,
// obnovení stránky během hraní, nic se nezapisuje do písní ani lyricon:last, Esc → Čtení naposledy hrané písně
// s fokusem na Hrát. Profily iPhone (bez celé obrazovky, tip Přidat na plochu, nápověda zón) a iPad (celá
// obrazovka, dotyk). Wake Lock a Fullscreen API podvržené přes addInitScript. Jen sekce 37: SMOKE_ONLY=37.
'use strict';

/** @param {any} t */
module.exports = async function smokeStage(t) {
  const { browser, port, check, open, shot, waitFor } = t;
  const base = `http://127.0.0.1:${port}/sub/dir/index.html`;

  // Podvržené API: Wake Lock (počty request/release) a Fullscreen (počty, gesto při žádosti). Bez API:
  // window.__noWake / __noFs nastavené dřívějším init skriptem.
  const fakes = () => {
    const w = /** @type {any} */ (window);
    w.__wl = { req: 0, rel: 0, active: 0 };
    w.__fs = { req: 0, exit: 0, gesture: [] };
    if (!w.__noWake) {
      Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async (/** @type {string} */ type) => {
        w.__wl.req++;
        w.__wl.active++;
        const s = { released: false, type, release: async () => {
          if (s.released) return;
          s.released = true;
          w.__wl.rel++;
          w.__wl.active--;
        }, addEventListener() {}, removeEventListener() {} };
        w.__wlLast = s;
        return s;
      } } });
    } else Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: undefined });
    /** @type {Element | null} */
    let fs = null;
    Object.defineProperty(Document.prototype, 'fullscreenEnabled', { configurable: true, get: () => !w.__noFs });
    Object.defineProperty(Document.prototype, 'fullscreenElement', { configurable: true, get: () => fs });
    Element.prototype.requestFullscreen = function () {
      w.__fs.req++;
      w.__fs.gesture.push(!!(navigator.userActivation && navigator.userActivation.isActive));
      fs = this;
      setTimeout(() => document.dispatchEvent(new Event('fullscreenchange')), 0);
      return Promise.resolve();
    };
    Document.prototype.exitFullscreen = function () {
      w.__fs.exit++;
      fs = null;
      setTimeout(() => document.dispatchEvent(new Event('fullscreenchange')), 0);
      return Promise.resolve();
    };
  };

  /** Nová píseň s názvem, částmi a štítky. @param {any} page @param {string} title @param {string[]} tags @param {number} n počet řádků */
  async function makeSong(page, title, tags, n) {
    const prev = await page.evaluate('lyriconDebug.song().id');
    // Knihovna je pod 1100 px vysouvací (telefon, iPad na výšku).
    if (await page.evaluate('innerWidth < 1100')) {
      await page.tap('#lib-toggle');
      await page.waitForTimeout(300);
    }
    await page.click('.new-song');
    await page.click('.menu button:has-text("Prázdná")');
    await waitFor(page, `lyriconDebug.song().id !== ${JSON.stringify(prev)} && document.activeElement && document.activeElement.matches('#editor .line .text')`);
    await page.evaluate(([ti, g, count]) => {
      const D = /** @type {any} */ (globalThis).lyriconDebug;
      const old = D.song().p.map((/** @type {any} */ p) => p.i);
      const lines = Array.from({ length: /** @type {number} */ (count) }, (_, i) => ti + ' řádek ' + (i + 1));
      D.act({ type: 'insertParts', index: 0, parts: [{ t: 'Sloka 1', lines: lines.slice(0, Math.ceil(lines.length / 2)) }, { t: 'Refrén', lines: lines.slice(Math.ceil(lines.length / 2)) }] });
      for (const pid of old) D.act({ type: 'deletePart', part: pid });
      D.act({ type: 'setTitle', t: ti });
      D.act({ type: 'setTags', tags: g });
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    }, [title, tags, n]);
    await page.evaluate('lyriconDebug.flush()');
    await waitFor(page, `[...document.querySelectorAll('#library .song-title')].some((x) => x.textContent === ${JSON.stringify(title)})`);
    return /** @type {string} */ (await page.evaluate('lyriconDebug.song().id'));
  }

  /** Písně a poslední otevřená v úložišti (hraní je nesmí měnit). @param {any} page */
  const songsRaw = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('lyricon:song:') || k === 'lyricon:last').sort().map((k) => k + '=' + localStorage.getItem(k)).join('\n'));
  /** Stav hraní. @param {any} page */
  const st = (page) => page.evaluate(() => {
    const d = /** @type {HTMLElement | null} */ (document.querySelector('dialog.stage[open]'));
    if (!d) return null;
    const sc = /** @type {HTMLElement} */ (d.querySelector('.stage-scroll'));
    return {
      title: d.querySelector('.stage-title')?.textContent || '', top: Math.round(sc.scrollTop), max: sc.scrollHeight - sc.clientHeight,
      pos: d.querySelector('.stage-pos')?.getAttribute('aria-label') || '', concert: d.classList.contains('concert'), bar: d.classList.contains('bar-on'),
      label: d.getAttribute('aria-label'), live: d.querySelector('[aria-live]')?.textContent || '', focusIn: d.contains(document.activeElement),
      focus: /** @type {HTMLElement | null} */ (document.activeElement)?.className || '',
    };
  });
  /** Počká, až se posun ustálí (plynulý posun 200 ms), a vrátí stav. @param {any} page */
  const settle = async (page) => {
    let last = -1;
    for (let i = 0; i < 40; i++) {
      await page.waitForTimeout(80);
      const s = await st(page);
      if (s && s.top === last) return s;
      last = s ? s.top : -2;
    }
    return st(page);
  };
  /** Fokus je na ploše písně. @param {any} page */
  const onScroll = (page) => page.evaluate(() => !!document.activeElement?.matches('dialog.stage .stage-scroll'));
  /** Čeká na hranou píseň s názvem. @param {any} page @param {string} title */
  const titleIs = (page, title) => waitFor(page, `(document.querySelector('dialog.stage .stage-title') || {}).textContent === ${JSON.stringify(title)}`, 3000).catch(() => {});
  const wl = (/** @type {any} */ page) => page.evaluate(() => ({ ...(/** @type {any} */ (window).__wl), fs: /** @type {any} */ (window).__fs, full: !!document.fullscreenElement }));
  /** Otevře dialog Hrát. @param {any} page */
  const openPlay = async (page) => {
    await page.click('#reader [data-focus="reader-play"]');
    await page.waitForSelector('.play-dialog[open]');
  };

  // ---------- počítač 1280 ----------
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(fakes);
  const { page, errors } = await open(ctx, base);
  const ids = {
    beta: await makeSong(page, 'Beta', ['Koncert'], 4),
    jina: await makeSong(page, 'Jiná', ['Zkouška'], 4),
    gama: await makeSong(page, 'Gama', ['Koncert'], 40),
    alfa: await makeSong(page, 'Alfa', ['Koncert'], 40),
  };
  // Alfa (otevřená): akordy, poznámka písně, nerozhodnutý řádek (2 varianty) s poznámkou varianty, rozhodnutý řádek.
  const lids = await page.evaluate(() => {
    const D = /** @type {any} */ (globalThis).lyriconDebug;
    let s = D.song();
    const [l1, l2, l3] = s.p[0].r;
    D.act({ type: 'setChords', variant: s.r[l1].m, k: [[0, 'Am'], [5, 'G']] });
    D.act({ type: 'setSongNote', n: 'Refrén 2× na konci, poslední pomalu.', b: 'JN' });
    D.act({ type: 'addVariant', line: l2, x: 'Alfa jiná varianta' });
    s = D.song();
    D.act({ type: 'setVariantNote', variant: s.r[l2].m, n: 'zkusit na zkoušce', b: 'JN' });
    D.act({ type: 'addVariant', line: l3, x: 'Alfa rozhodnutá varianta' });
    D.act({ type: 'setDecided', line: l3, d: true });
    return { l1, l2, l3 };
  });
  await page.evaluate('lyriconDebug.flush()');
  await page.evaluate((id) => localStorage.setItem('lyricon:chord-key', JSON.stringify([[id, 2, 3]])), ids.alfa);
  await page.reload();
  await page.waitForSelector('html[data-ready="1"]');
  await page.click('.top [data-view="r"]');
  await page.waitForSelector('#reader .reader-title');
  await page.evaluate('lyriconDebug.flush()');
  await page.waitForTimeout(600);
  await page.evaluate('lyriconDebug.flush()');
  const before = await songsRaw(page);

  // 1. Čtení: Hrát vlevo (hlavní akce), pak Zpěvník; Tab Hrát → Zpěvník → Kopírovat → TXT.
  const tools = await page.$$eval('#reader .reader-tools button', (els) => els.map((e) => e.textContent));
  check('37 Čtení: Hrát, Zpěvník, Kopírovat text, Stáhnout TXT', JSON.stringify(tools) === JSON.stringify(['Hrát', 'Zpěvník', 'Kopírovat text', 'Stáhnout TXT']), JSON.stringify(tools));

  // 2. Dialog Hrát: výchozí zdroj Jen „Alfa“ (filtr bez štítku), režim Zkouška, Začít.
  await openPlay(page);
  const d1 = await page.evaluate(() => {
    const d = /** @type {HTMLElement} */ (document.querySelector('.play-dialog'));
    const r = /** @type {HTMLInputElement} */ (d.querySelector('.play-src input:checked'));
    return { title: d.querySelector('h2')?.textContent, src: r.value, label: r.parentElement?.textContent, focus: document.activeElement === r,
      editor: !d.querySelector('.setlist-editor')?.classList.contains('hidden'), go: d.querySelector('.play-go')?.textContent,
      from: d.querySelector('.play-from')?.classList.contains('hidden'), mode: /** @type {HTMLInputElement} */ (d.querySelector('.play-mode input:checked')).value,
      desc: d.querySelector('.play-mode-desc')?.textContent, h3: [...d.querySelectorAll('h3')].map((x) => x.textContent) };
  });
  check('37 dialog Hrát: Jen „Alfa“ (fokus), seznam schovaný, Zkouška s popisem, Začít',
    d1.title === 'Hrát' && d1.src === 'one' && d1.label === 'Jen „Alfa“' && d1.focus && !d1.editor && d1.go === 'Začít' && d1.from && d1.mode === 'rehearsal' &&
    d1.desc === 'Zkouška: lišta s ovládáním, poznámky kapely a nerozhodnuté řádky.' && JSON.stringify(d1.h3) === '["Písně","Režim"]', JSON.stringify(d1));
  await page.click('.play-dialog .play-opt-l');
  // Pořadí: Gama, Alfa, Beta (Alfa není první → „Od „Alfa““).
  await page.evaluate(([g, a, b]) => localStorage.setItem('lyricon:setlists', JSON.stringify({ koncert: { o: [g, a, b], x: [] } })), [ids.gama, ids.alfa, ids.beta]);
  await page.selectOption('.play-dialog .setlist-tag', 'zkouška');
  await page.selectOption('.play-dialog .setlist-tag', 'koncert');
  const d2 = await page.evaluate(() => {
    const d = /** @type {HTMLElement} */ (document.querySelector('.play-dialog'));
    return { go: d.querySelector('.play-go')?.textContent, from: d.querySelector('.play-from:not(.hidden)')?.textContent || '',
      rows: [...d.querySelectorAll('.setlist-row .setlist-t')].map((x) => x.textContent) };
  });
  check('37 dialog Hrát: Se štítkem – seznam v pořadí, Začít od 1. písně a Od „Alfa“',
    d2.go === 'Začít od 1. písně' && d2.from === 'Od „Alfa“' && JSON.stringify(d2.rows) === '["Gama","Alfa","Beta"]', JSON.stringify(d2));
  // 0 zaškrtnutých: Začít zakázané, klik = fokus na hlášku.
  for (const n of ['Gama', 'Alfa', 'Beta']) await page.locator('.play-dialog .setlist-row', { hasText: n }).locator('input[type=checkbox]').click();
  await page.click('.play-dialog .play-go', { force: true });
  const zero = await page.evaluate(() => ({ dis: document.querySelector('.play-dialog .play-go')?.getAttribute('aria-disabled'), open: !!document.querySelector('.play-dialog[open]'),
    focus: document.activeElement?.classList.contains('setlist-warn'), stage: !!document.querySelector('dialog.stage') }));
  check('37 dialog Hrát: 0 vybraných – Začít aria-disabled, klik dá fokus na „Vyber aspoň jednu píseň.“', zero.dis === 'true' && zero.open && zero.focus && !zero.stage, JSON.stringify(zero));
  for (const n of ['Gama', 'Alfa', 'Beta']) await page.locator('.play-dialog .setlist-row', { hasText: n }).locator('input[type=checkbox]').click();
  await shot(page, 'st01-hrat-1280');

  // 3. Zkouška od Alfa.
  await page.click('.play-dialog .play-from');
  await page.waitForSelector('dialog.stage[open] .stage-title');
  await waitFor(page, `(document.querySelector('dialog.stage .stage-title') || {}).textContent === 'Alfa'`);
  let s = await st(page);
  const r1 = await page.evaluate(() => {
    const d = /** @type {HTMLElement} */ (document.querySelector('dialog.stage'));
    const und = [...d.querySelectorAll('p.stage-undecided')].map((p) => p.textContent);
    return {
      bar: !!d.querySelector('.stage-bar') && getComputedStyle(/** @type {Element} */ (d.querySelector('.stage-bar'))).opacity === '1',
      meta: d.querySelector('.stage-meta')?.textContent, note: d.querySelector('.stage-col > .note')?.getAttribute('aria-label'),
      cap: [...d.querySelectorAll('.stage-cap')].map((c) => c.textContent), und, h1: d.querySelectorAll('h1').length, h2: [...d.querySelectorAll('.reader-part h2')].map((x) => x.textContent),
      mode: d.querySelector('.stage-mode')?.textContent, edit: !d.querySelector('.stage-edit')?.classList.contains('hidden'),
      chords: d.querySelectorAll('.cs .c').length > 0, chordBtn: d.querySelector('.stage-chords')?.getAttribute('aria-label'),
      next: d.querySelector('.stage-next-lab')?.textContent, nextTitle: d.querySelector('.stage-next-title')?.textContent,
      size: getComputedStyle(/** @type {Element} */ (d.querySelector('.stage-col'))).fontSize,
      modal: d.matches(':modal'), header: document.querySelector('.top')?.closest('[inert]') !== null || d.matches(':modal'),
    };
  });
  check('37 zkouška: aria-label „Hraní – zkouška“, Píseň 2 z 3, fokus v hraní, modální', !!s && s.label === 'Hraní – zkouška' && s.pos === 'Píseň 2 z 3: Alfa. Seznam písní' && s.focusIn && r1.modal, JSON.stringify(s));
  check('37 zkouška: lišta vidět, štítek ZKOUŠKA, Upravit, ♪ s transpozicí', r1.bar && r1.mode === 'Zkouška' && r1.edit && /transpozice \+2, capo 3/.test(String(r1.chordBtn)), JSON.stringify(r1));
  check('37 zkouška: meta „Capo 3 · transpozice +2 · štítky Koncert“, poznámka písně s iniciálami',
    r1.meta === 'Capo 3 · transpozice +2 · štítky Koncert' && r1.note === 'Poznámka od JN: Refrén 2× na konci, poslední pomalu.', JSON.stringify(r1));
  check('37 zkouška: nerozhodnutý řádek s „2 varianty · nerozhodnuto“ a poznámkou varianty, rozhodnutý bez značky',
    r1.und.length === 1 && r1.cap.length === 1 && /^2 varianty · nerozhodnuto/.test(r1.cap[0]) && /zkusit na zkoušce/.test(r1.cap[0]), JSON.stringify(r1));
  check('37 zkouška: h1 = název, h2 = části, akordy, písmo 28 px (stupeň 3 na počítači)', r1.h1 === 1 && JSON.stringify(r1.h2) === '["Sloka 1","Refrén"]' && r1.chords && r1.size === '28px', JSON.stringify(r1));
  check('37 zkouška: karta Další · 3/3 – Beta', r1.next === 'Další · 3/3' && r1.nextTitle === 'Beta', JSON.stringify(r1));
  await waitFor(page, `(document.querySelector('dialog.stage [aria-live]') || {}).textContent === 'Píseň 2 z 3: Alfa'`, 2000).catch(() => {});
  check('37 zkouška: čtečka „Píseň 2 z 3: Alfa“', (await st(page))?.live === 'Píseň 2 z 3: Alfa');
  const w1 = await wl(page);
  check('37 Wake Lock: request při startu, zkouška bez celé obrazovky', w1.req === 1 && w1.active === 1 && w1.fs.req === 0, JSON.stringify(w1));
  await shot(page, 'st02-zkouska-1280');

  // 4. Klávesy: PageDown posune o stránku (výška − 2 řádky), repeat se ignoruje, PageUp zpět.
  const view = await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('.stage-scroll')).clientHeight);
  await page.keyboard.press('PageDown');
  s = await settle(page);
  const step1 = s ? s.top : -1;
  check('37 PageDown: o výšku plochy − 2 řádky (80 px)', Math.abs(step1 - (view - 80)) <= 2, `${step1} vs ${view - 80}`);
  await page.evaluate(() => document.querySelector('.stage-scroll')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', repeat: true, bubbles: true, cancelable: true })));
  s = await settle(page);
  check('37 podržený pedál (repeat) neotočí', s?.top === step1, String(s?.top));
  for (const key of ['ArrowDown', 'ArrowRight', ' ', 'Enter']) {
    const was = (await st(page))?.top || 0;
    await page.keyboard.press(key === ' ' ? 'Space' : key);
    s = await settle(page);
    check(`37 ${key === ' ' ? 'mezerník' : key} = dál`, !!s && (s.top > was || s.top === s.max), `${was} → ${s?.top}`);
    if (s && s.top === s.max) break;
  }
  await page.keyboard.press('Home');
  s = await settle(page);
  check('37 Home = začátek písně', s?.top === 0, String(s?.top));
  await page.keyboard.press('End');
  s = await settle(page);
  check('37 End = konec písně', !!s && Math.abs(s.top - s.max) <= 1, JSON.stringify(s));
  await page.keyboard.press('Shift+Space');
  s = await settle(page);
  check('37 Shift+mezerník = zpět', !!s && s.top < s.max, JSON.stringify(s));
  await page.keyboard.press('End');
  await settle(page);
  // Na konci: karta Další je vidět → Dál přepne na Beta (začátek).
  await page.keyboard.press('PageDown');
  await waitFor(page, `(document.querySelector('dialog.stage .stage-title') || {}).textContent === 'Beta'`, 3000).catch(() => {});
  s = await st(page);
  check('37 karta Další celá vidět → Dál přepne na další píseň (začátek)', s?.title === 'Beta' && s.top === 0, JSON.stringify(s));
  check('37 Beta (poslední): „Konec seznamu.“, › zakázané', await page.evaluate(() => document.querySelector('dialog.stage .stage-end')?.textContent === 'Konec seznamu.' &&
    document.querySelector('dialog.stage .stage-next-btn')?.getAttribute('aria-disabled') === 'true'));
  await page.keyboard.press('PageDown');
  await page.waitForTimeout(400);
  check('37 Dál na konci poslední písně nic', (await st(page))?.title === 'Beta');
  // Zpět na začátku → předchozí píseň na její konec.
  await page.keyboard.press('PageUp');
  await waitFor(page, `(document.querySelector('dialog.stage .stage-title') || {}).textContent === 'Alfa'`, 3000).catch(() => {});
  s = await settle(page);
  check('37 Zpět na začátku písně → předchozí píseň na její konec', s?.title === 'Alfa' && Math.abs(s.top - s.max) <= 1, JSON.stringify(s));
  await page.keyboard.press('p');
  await waitFor(page, `(document.querySelector('dialog.stage .stage-title') || {}).textContent === 'Gama'`, 3000).catch(() => {});
  s = await st(page);
  check('37 P = předchozí píseň (začátek)', s?.title === 'Gama' && s.top === 0, JSON.stringify(s));
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(300);
  check('37 Zpět na 1. písni nic', (await st(page))?.title === 'Gama');
  await page.keyboard.press('n');
  await waitFor(page, `(document.querySelector('dialog.stage .stage-title') || {}).textContent === 'Alfa'`, 3000).catch(() => {});
  check('37 N = další píseň', (await st(page))?.title === 'Alfa');
  // Ťuk mimo otevřenou nabídku ji jen zavře: stránka se neotočí, na začátku písně ani nepřeskočí na předchozí.
  await page.click('dialog.stage .stage-aa');
  await page.mouse.click(1150, 500);
  s = await settle(page);
  check('37 ťuk vpravo mimo otevřenou Aa: nabídka zavřená, stránka se neotočí', await page.evaluate(() => !document.querySelector('.stage-pop')) && s?.title === 'Alfa' && s.top === 0, JSON.stringify(s));
  await page.keyboard.press('Home');
  await settle(page);
  await page.click('dialog.stage .stage-aa');
  await page.mouse.click(100, 500);
  s = await settle(page);
  check('37 ťuk vlevo mimo otevřenou Aa na začátku písně: nabídka zavřená, bez skoku na předchozí píseň', await page.evaluate(() => !document.querySelector('.stage-pop')) && s?.title === 'Alfa' && s.top === 0, JSON.stringify(s));
  await page.mouse.click(1150, 500);
  s = await settle(page);
  check('37 další ťuk (bez nabídky) už otočí', !!s && s.top > 0, JSON.stringify(s));
  // Přechod písně tlačítkem: fokus zůstane na ploše písně (ne na body).
  await page.keyboard.press('End');
  await settle(page);
  await page.focus('dialog.stage .stage-next-go');
  await page.keyboard.press('Enter');
  await titleIs(page, 'Beta');
  check('37 Enter na kartě Další → Beta, fokus na ploše písně', (await st(page))?.title === 'Beta' && await onScroll(page), JSON.stringify(await st(page)));
  // Ctrl+P během hraní tiskne hranou píseň (Beta), ne otevřenou v editoru (Alfa).
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  const pr = await page.evaluate(() => document.querySelector('.sb-print')?.textContent || '');
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  check('37 Ctrl+P během hraní tiskne hranou píseň', /Beta řádek 1/.test(pr) && !/Alfa řádek/.test(pr), pr.slice(0, 80));
  await page.keyboard.press('p');
  await titleIs(page, 'Alfa');
  await page.keyboard.press('End');
  await settle(page);
  await page.click('dialog.stage .stage-next-go');
  await titleIs(page, 'Beta');
  check('37 klik na Další píseň → Beta, fokus na ploše písně', (await st(page))?.title === 'Beta' && await onScroll(page), JSON.stringify(await st(page)));
  await page.click('dialog.stage .stage-pos');
  await page.focus('.stage-pop-list .stage-list-item >> nth=0');
  await page.keyboard.press('Enter');
  await titleIs(page, 'Gama');
  check('37 Enter na písni v nabídce Písně → Gama, fokus na ploše písně', (await st(page))?.title === 'Gama' && await onScroll(page), JSON.stringify(await st(page)));
  await page.click('dialog.stage .stage-pos');
  await page.click('.stage-pop-list .stage-list-item >> nth=1');
  await titleIs(page, 'Alfa');
  check('37 klik na píseň v nabídce Písně → Alfa, fokus na ploše písně', (await st(page))?.title === 'Alfa' && await onScroll(page), JSON.stringify(await st(page)));
  // + / − velikost písma (stupeň uložený v zařízení), hlášení.
  await page.keyboard.press('+');
  const big = await page.evaluate(() => ({ size: getComputedStyle(/** @type {Element} */ (document.querySelector('dialog.stage .stage-col'))).fontSize, saved: localStorage.getItem('lyricon:stage') }));
  await waitFor(page, `(document.querySelector('dialog.stage [aria-live]') || {}).textContent === 'Velikost písma 4 z 5'`, 2000).catch(() => {});
  check('37 + = větší písmo (34 px, stupeň 4 v lyricon:stage), čtečka „Velikost písma 4 z 5“', big.size === '34px' && JSON.parse(big.saved || '{}').size === 4 && (await st(page))?.live === 'Velikost písma 4 z 5', JSON.stringify(big));
  await page.keyboard.press('-');

  // 5. Nabídka Aa: velikost, Zobrazit akordy, Režim, nápověda kláves, Wake Lock.
  await page.click('dialog.stage .stage-aa');
  const aa = await page.evaluate(() => {
    const p = /** @type {HTMLElement} */ (document.querySelector('dialog.stage .stage-pop-aa'));
    return { lvl: p.querySelector('.stage-lvl')?.textContent, keys: p.querySelector('.stage-keys')?.textContent, wake: p.querySelector('.stage-wake')?.textContent,
      show: !!p.querySelector('input[role=switch]'), focus: p.contains(document.activeElement), minus: p.querySelector('.cp-minus')?.getAttribute('aria-label') };
  });
  check('37 Aa: „3 z 5“, A− (Menší písmo), Zobrazit akordy, nápověda kláves, „Obrazovka během hraní nezhasne.“',
    aa.lvl === '3 z 5' && aa.minus === 'Menší písmo' && aa.show && aa.focus && aa.wake === 'Obrazovka během hraní nezhasne.' &&
    aa.keys === 'Ovládání: pedál, mezerník, PageDown nebo šipka dolů/vpravo = dál; Shift+mezerník, PageUp nebo šipka nahoru/vlevo = zpět; N / P = další / předchozí píseň; Esc = konec.', JSON.stringify(aa));
  await shot(page, 'st03-aa-1280');
  await page.keyboard.press('Escape');
  check('37 Esc zavře nabídku Aa (hraní běží), fokus na Aa', await page.evaluate(() => !document.querySelector('.stage-pop') && !!document.querySelector('dialog.stage[open]') && document.activeElement?.classList.contains('stage-aa')));
  // Nabídka Písně: aktuální označená, klik = skok.
  await page.click('dialog.stage .stage-pos');
  const list = await page.evaluate(() => ({ head: document.querySelector('.stage-pop-list .cp-title')?.textContent,
    items: [...document.querySelectorAll('.stage-pop-list .stage-list-item')].map((b) => b.textContent + (b.getAttribute('aria-current') === 'true' ? '*' : '')),
    reorder: document.querySelector('.stage-pop-list .stage-reorder')?.textContent }));
  check('37 Písně: „Koncert · 3 písně“, aktuální Alfa, Změnit pořadí…', list.head === 'Koncert · 3 písně' && JSON.stringify(list.items) === '["1Gama","2Alfa*","3Beta"]' && list.reorder === 'Změnit pořadí…', JSON.stringify(list));
  await shot(page, 'st04-pisne-1280');
  // Změnit pořadí… → dialog Hrát nad hraním, Pokračovat hraje dál Alfa v novém pořadí.
  await page.click('.stage-pop-list .stage-reorder');
  await page.waitForSelector('.play-dialog[open]');
  const cont = await page.evaluate(() => document.querySelector('.play-dialog .play-go')?.textContent);
  await page.locator('.play-dialog .setlist-row', { hasText: 'Beta' }).locator('.setlist-mv').first().click();
  await page.locator('.play-dialog .setlist-row', { hasText: 'Beta' }).locator('.setlist-mv').first().click();
  await page.click('.play-dialog .play-go');
  await waitFor(page, `!document.querySelector('.play-dialog')`, 2000).catch(() => {});
  s = await st(page);
  check('37 Změnit pořadí… → Pokračovat: hraje dál Alfa, nová pozice 3 z 3', cont === 'Pokračovat' && s?.title === 'Alfa' && /^Píseň 3 z 3/.test(s.pos), JSON.stringify({ cont, s }));
  await page.keyboard.press('p');
  await waitFor(page, `(document.querySelector('dialog.stage .stage-title') || {}).textContent === 'Gama'`, 3000).catch(() => {});
  check('37 nové pořadí platí (P → Gama)', (await st(page))?.title === 'Gama');
  await page.keyboard.press('n');
  await waitFor(page, `(document.querySelector('dialog.stage .stage-title') || {}).textContent === 'Alfa'`, 3000).catch(() => {});

  // 6. Hraní nic nezapisuje (ani lyricon:last).
  check('37 hraní nic nezapisuje do písní ani lyricon:last', (await songsRaw(page)) === before);
  check('37 stav hraní v sessionStorage lyricon:stage-run', await page.evaluate(() => {
    const r = JSON.parse(sessionStorage.getItem('lyricon:stage-run') || 'null');
    return !!r && r.ids.length === 3 && r.mode === 'rehearsal';
  }));

  // 7. Obnovení stránky: stejná píseň, stejný režim.
  await page.reload();
  await page.waitForSelector('html[data-ready="1"]');
  await waitFor(page, `(document.querySelector('dialog.stage[open] .stage-title') || {}).textContent === 'Alfa'`, 5000).catch(() => {});
  s = await st(page);
  check('37 obnovení stránky během hraní: stejná píseň (Alfa 3 z 3)', s?.title === 'Alfa' && /^Píseň 3 z 3/.test(s.pos), JSON.stringify(s));

  // 8. Wake Lock: skrytí stránky uvolní, návrat požádá znovu.
  await page.evaluate(async () => {
    const w = /** @type {any} */ (window);
    await w.__wlLast.release();
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForTimeout(200);
  const w2 = await wl(page);
  check('37 Wake Lock: po návratu na stránku (visibilitychange) nový request', w2.req === 2 && w2.active === 1, JSON.stringify(w2));

  // 9. Upravit → Psaní na řádku, který byl nahoře.
  await page.keyboard.press('Home');
  await settle(page);
  await page.click('dialog.stage .stage-edit');
  await waitFor(page, `!document.querySelector('dialog.stage') && document.activeElement && document.activeElement.matches('#editor .line .text')`, 4000).catch(() => {});
  const ed = await page.evaluate(() => ({ view: document.body.dataset.view || '', line: /** @type {HTMLElement} */ (document.activeElement)?.closest('[data-line]')?.getAttribute('data-line'),
    song: /** @type {any} */ (globalThis).lyriconDebug.song().t, run: sessionStorage.getItem('lyricon:stage-run') }));
  const w3 = await wl(page);
  check('37 Upravit: konec hraní, Psaní písně Alfa na řádku nahoře, Wake Lock uvolněný, stav hraní smazaný', ed.song === 'Alfa' && ed.line === lids.l1 && w3.active === 0 && ed.run === null, JSON.stringify({ ed, w3 }));

  // Výměna karty Další po přednačtení a Přeskočit u nečitelné písně: fokus zůstane v hraní.
  await page.click('.top [data-view="r"]');
  await page.waitForSelector('#reader .reader-title');
  await page.evaluate(() => {
    const w = /** @type {any} */ (window);
    const C = w.LC.codec;
    const orig = C.decode;
    w.__hold = null;
    w.__bad = null;
    C.decode = async (/** @type {string} */ u) => {
      const r = await orig(u);
      if (r.song.t === w.__bad) throw new Error('nečitelná');
      if (r.song.t === w.__hold) await new Promise((res) => (w.__release = res));
      return r;
    };
  });
  const startRehearsal = async () => {
    await openPlay(page);
    await page.click('.play-dialog .play-opt-l');
    await page.locator('.play-dialog .play-mode .seg-opt', { hasText: 'Zkouška' }).click();
    await page.click('.play-dialog .play-go');
    await page.waitForSelector('dialog.stage[open] .stage-title');
    await titleIs(page, 'Alfa');
  };
  await page.evaluate(([a2, g, b]) => localStorage.setItem('lyricon:setlists', JSON.stringify({ koncert: { o: [a2, g, b], x: [] } })), [ids.alfa, ids.gama, ids.beta]);
  await page.evaluate(() => (/** @type {any} */ (window).__hold = 'Gama'));
  await startRehearsal();
  await page.focus('dialog.stage .stage-next-go');
  await page.evaluate(() => /** @type {any} */ (window).__release && /** @type {any} */ (window).__release());
  await page.waitForTimeout(300);
  check('37 výměna karty Další po přednačtení: fokus z karty přejde na plochu písně', await onScroll(page), JSON.stringify(await st(page)));
  await page.keyboard.press('Escape');
  await waitFor(page, `!document.querySelector('dialog.stage')`, 3000).catch(() => {});
  await page.evaluate(() => {
    const w = /** @type {any} */ (window);
    w.__hold = null;
    w.__bad = 'Gama';
  });
  await startRehearsal();
  await page.keyboard.press('n');
  await waitFor(page, `!!document.querySelector('dialog.stage .stage-skip')`, 3000).catch(() => {});
  await page.focus('dialog.stage .stage-skip');
  await page.keyboard.press('Enter');
  await titleIs(page, 'Beta');
  check('37 Přeskočit nečitelnou píseň → Beta, fokus na ploše písně', (await st(page))?.title === 'Beta' && await onScroll(page), JSON.stringify(await st(page)));
  await page.evaluate(() => (/** @type {any} */ (window).__bad = null));
  await page.keyboard.press('Escape');
  await waitFor(page, `!document.querySelector('dialog.stage')`, 3000).catch(() => {});

  // 10. Koncert: celá obrazovka jen z gesta, lišta 4 s, Tab ji ukáže, žádná hláška během hraní.
  await page.click('.top [data-view="r"]');
  await page.waitForSelector('#reader .reader-title');
  await page.evaluate(([g, a2, b]) => localStorage.setItem('lyricon:setlists', JSON.stringify({ koncert: { o: [g, a2, b], x: [] } })), [ids.gama, ids.alfa, ids.beta]);
  await openPlay(page);
  await page.click('.play-dialog .play-opt-l');
  await page.locator('.play-dialog .play-mode .seg-opt', { hasText: 'Koncert' }).click();
  const cdesc = await page.textContent('.play-dialog .play-mode-desc');
  await page.click('.play-dialog .play-go');
  await page.waitForSelector('dialog.stage.concert[open] .stage-title');
  await page.waitForTimeout(100);
  s = await st(page);
  const w4 = await wl(page);
  check('37 koncert: popis režimu, aria-label „Hraní – koncert“, celá obrazovka v gestu kliknutí, Wake Lock',
    cdesc === 'Koncert: celá obrazovka, jen text a akordy, bez poznámek a hlášek.' && s?.label === 'Hraní – koncert' && w4.fs.req === 1 && w4.fs.gesture[0] === true && w4.full && w4.active === 1,
    JSON.stringify({ cdesc, s, w4 }));
  const c1 = await page.evaluate(() => {
    const d = /** @type {HTMLElement} */ (document.querySelector('dialog.stage'));
    return { first: d.querySelector('.stage-title')?.textContent, note: !!d.querySelector('.stage-col > .note'), cap: d.querySelectorAll('.stage-cap, .stage-undecided').length,
      meta: d.querySelector('.stage-meta')?.textContent || '', corner: d.querySelector('.stage-corner')?.textContent, edit: d.querySelector('.stage-edit')?.classList.contains('hidden') };
  });
  check('37 koncert: bez poznámek, značek a štítků v meta, 1/3 vpravo nahoře, bez Upravit', !c1.note && c1.cap === 0 && !/štítky/.test(c1.meta) && c1.corner === '1/3' && c1.edit, JSON.stringify(c1));
  check('37 koncert: lišta po startu vidět', !!s?.bar);
  await shot(page, 'st05-koncert-lista-1280');
  await page.waitForTimeout(4300);
  check('37 koncert: lišta se po 4 s schová', !(await st(page))?.bar);
  await shot(page, 'st06-koncert-1280');
  // Hláška aplikace (uložení, synchronizace) se během koncertu neukáže; po konci ano.
  await page.evaluate(() => /** @type {any} */ (globalThis).lyriconDebug.toast('Zkušební hláška'));
  await page.waitForTimeout(200);
  check('37 koncert: hláška aplikace se neukáže', await page.evaluate(() => document.getElementById('toast')?.classList.contains('hidden')));
  await page.keyboard.press('Tab');
  await page.waitForTimeout(250);
  s = await st(page);
  check('37 koncert: Tab z plochy ukáže lištu (fokus na Ukončit hraní)', !!s?.bar && /stage-close/.test(s.focus), JSON.stringify(s));
  await page.locator('dialog.stage .stage-scroll').focus();
  // Ťuk myší: horní pás ukáže lištu, levá třetina zpět, zbytek dál.
  await page.waitForTimeout(4300);
  await page.mouse.click(900, 600);
  s = await settle(page);
  check('37 ťuk vpravo = dál', !!s && s.top > 0, JSON.stringify(s));
  const topAfter = s ? s.top : 0;
  await page.mouse.click(100, 600);
  s = await settle(page);
  check('37 ťuk v levé třetině = zpět', !!s && s.top < topAfter, JSON.stringify(s));
  await page.mouse.move(640, 300);
  await page.waitForTimeout(4300);
  await page.mouse.click(640, 20);
  await page.waitForTimeout(250);
  check('37 ťuk do horního pásu ukáže lištu', !!(await st(page))?.bar);
  // Esc v celé obrazovce ukončí jen ji, druhé Esc hraní.
  await page.locator('dialog.stage .stage-scroll').focus();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  const e1 = await wl(page);
  check('37 první Esc v celé obrazovce ukončí jen ji', !e1.full && !!(await st(page)), JSON.stringify(e1));
  await page.keyboard.press('Escape');
  await waitFor(page, `!document.querySelector('dialog.stage') && document.activeElement && document.activeElement.dataset.focus === 'reader-play'`, 4000).catch(() => {});
  const back = await page.evaluate(() => ({ focus: /** @type {HTMLElement} */ (document.activeElement)?.dataset.focus, song: /** @type {any} */ (globalThis).lyriconDebug.song().t,
    reader: !!document.querySelector('#reader .reader-title'), toast: document.getElementById('toast')?.textContent || '' }));
  const w5 = await wl(page);
  check('37 druhé Esc: konec, Čtení naposledy hrané písně (Gama), fokus na Hrát, Wake Lock uvolněný', back.focus === 'reader-play' && back.song === 'Gama' && back.reader && w5.active === 0, JSON.stringify({ back, w5 }));
  check('37 odložená hláška se ukáže po konci hraní', /Zkušební hláška/.test(back.toast), back.toast);
  // Ctrl+P / beforeprint dál funguje (krok B): po hraní tiskne otevřenou píseň.
  check('37 1280: bez chyb v konzoli', errors.length === 0, errors.join(' | '));
  await ctx.close();

  // ---------- bez Wake Lock API, tmavý režim ----------
  {
    const nctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark' });
    await nctx.addInitScript(() => (/** @type {any} */ (window).__noWake = true));
    await nctx.addInitScript(fakes);
    const { page: np, errors: nerr } = await open(nctx, base);
    await makeSong(np, 'Sólo', [], 6);
    await np.click('.top [data-view="r"]');
    await np.waitForSelector('#reader .reader-title');
    await openPlay(np);
    const noTag = await np.evaluate(() => ({ dis: /** @type {HTMLInputElement} */ (document.querySelector('.play-dialog input[value=tag]')).disabled, txt: document.querySelector('.play-dialog .play-none')?.textContent }));
    check('37 knihovna bez štítků: Se štítkem zakázané, „Žádná píseň nemá štítek.“', noTag.dis && noTag.txt === 'Žádná píseň nemá štítek.', JSON.stringify(noTag));
    await np.click('.play-dialog .play-go');
    await np.waitForSelector('dialog.stage[open] .stage-title');
    const one = await np.evaluate(() => {
      const d = /** @type {HTMLElement} */ (document.querySelector('dialog.stage'));
      return { prev: d.querySelector('.stage-prev')?.classList.contains('hidden'), pos: d.querySelector('.stage-pos')?.getAttribute('aria-disabled'), card: !!d.querySelector('.stage-next'),
        chord: d.querySelector('.stage-chords')?.classList.contains('hidden') };
    });
    check('37 jedna píseň: bez ‹ ›, pozice není nabídka, bez karty Další, bez ♪', one.prev && one.pos === 'true' && !one.card && one.chord, JSON.stringify(one));
    await np.click('dialog.stage .stage-aa');
    const wake = await np.textContent('.stage-pop-aa .stage-wake');
    check('37 bez Wake Lock API: věta v Aa', wake === 'Obrazovka může během hraní zhasnout – prohlížeč ji neumí držet rozsvícenou. Vypni uspání v nastavení zařízení.', String(wake));
    // Režim v Aa za běhu: zkouška → koncert požádá o celou obrazovku (gesto), zpět ji ukončí.
    await np.locator('.stage-pop-aa .seg-opt', { hasText: 'Koncert' }).click();
    await np.waitForTimeout(100);
    const m1 = await wl(np);
    await np.locator('.stage-pop-aa .seg-opt', { hasText: 'Zkouška' }).click();
    await np.waitForTimeout(100);
    const m2 = await wl(np);
    check('37 Režim v Aa za běhu: koncert → celá obrazovka (gesto), zkouška → konec celé obrazovky', m1.full && m1.fs.gesture[0] === true && !m2.full && m2.fs.exit === 1, JSON.stringify({ m1, m2 }));
    await shot(np, 'st07-aa-tmavy-1280');
    const dark = await np.evaluate(() => {
      const d = /** @type {HTMLElement} */ (document.querySelector('dialog.stage'));
      return { bg: getComputedStyle(d).backgroundColor, color: getComputedStyle(d).color, over: d.scrollWidth > innerWidth + 1 };
    });
    check('37 tmavý režim: tmavé pozadí, světlý text', /rgb\((\d{1,2}), (\d{1,2}), (\d{1,2})\)/.test(dark.bg) && !dark.over, JSON.stringify(dark));
    await np.keyboard.press('Escape');
    // Dialog zavřený jinak než přes ✕ / Esc (prohlížeč): hraní skončí celé.
    await np.evaluate(() => /** @type {HTMLDialogElement} */ (document.querySelector('dialog.stage')).close());
    await waitFor(np, `!document.querySelector('dialog.stage')`, 3000).catch(() => {});
    const closed = await np.evaluate(() => ({ dlg: !!document.querySelector('dialog.stage'), run: sessionStorage.getItem('lyricon:stage-run') }));
    check('37 zavření dialogu zvenku ukončí hraní (stav hraní smazaný)', !closed.dlg && closed.run === null, JSON.stringify(closed));
    check('37 bez Wake Lock: bez chyb v konzoli', nerr.length === 0, nerr.join(' | '));
    await nctx.close();
  }

  // ---------- iPhone (bez celé obrazovky) a iPad (dotyk) ----------
  for (const dev of [
    { name: 'iPhone', w: 390, h: 844, ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', noFs: true, scheme: 'light' },
    { name: 'iPad', w: 1024, h: 1366, ua: 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', noFs: false, scheme: 'dark' },
  ]) {
    const mctx = await browser.newContext({ viewport: { width: dev.w, height: dev.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, userAgent: dev.ua, colorScheme: /** @type {'light' | 'dark'} */ (dev.scheme) });
    if (dev.noFs) await mctx.addInitScript(() => (/** @type {any} */ (window).__noFs = true));
    await mctx.addInitScript(fakes);
    const { page: mp, errors: merr } = await open(mctx, base);
    await makeSong(mp, 'Raz', ['Set'], 60);
    await makeSong(mp, 'Dva', ['Set'], 60);
    await mp.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).blur());
    if (dev.w < 760) await mp.tap('.bottom-bar [data-view="r"]');
    else await mp.click('.top [data-view="r"]');
    await mp.waitForSelector('#reader .reader-title');
    await mp.tap('#reader [data-focus="reader-play"]');
    await mp.waitForSelector('.play-dialog[open]');
    await mp.tap('.play-dialog .play-opt-l');
    await mp.locator('.play-dialog .play-mode .seg-opt', { hasText: 'Koncert' }).tap();
    await shot(mp, `st08-hrat-${dev.name}`);
    const small = await mp.evaluate(() => [...document.querySelectorAll('.play-dialog button, .play-dialog .play-opt, .play-dialog .play-opt-l')].filter((e) => {
      const r = e.getBoundingClientRect();
      return r.width && r.height < 43.5;
    }).map((e) => e.className || e.textContent));
    check(`37 ${dev.name}: dialog Hrát – cíle ≥ 44 px`, !small.length, JSON.stringify(small));
    await mp.tap('.play-dialog .play-go');
    await mp.waitForSelector('dialog.stage[open] .stage-title');
    await mp.waitForTimeout(200);
    const m = await mp.evaluate(() => {
      const d = /** @type {HTMLElement} */ (document.querySelector('dialog.stage'));
      return { zones: !!d.querySelector('.stage-zones'), zonesText: d.querySelector('.stage-zones')?.textContent || '', notice: d.querySelector('.stage-notice:not(.hidden)')?.textContent || '',
        size: getComputedStyle(/** @type {Element} */ (d.querySelector('.stage-col'))).fontSize, over: d.scrollWidth > innerWidth + 1 || document.documentElement.scrollWidth > innerWidth + 1 };
    });
    const mw = await wl(mp);
    if (dev.noFs) {
      check('37 iPhone: koncert bez celé obrazovky, jednou tip „Bez lišt prohlížeče: Sdílet → Přidat na plochu a hraj z ikony.“', mw.fs.req === 0 && m.notice === 'Bez lišt prohlížeče: Sdílet → Přidat na plochu a hraj z ikony.', JSON.stringify({ mw, m }));
      check('37 iPhone: písmo 24 px (stupeň 2 na telefonu), bez vodorovného posuvu', m.size === '24px' && !m.over, JSON.stringify(m));
    } else {
      check('37 iPad: koncert požádá o celou obrazovku v gestu ťuknutí', mw.fs.req === 1 && mw.fs.gesture[0] === true && m.notice === '', JSON.stringify({ mw, m }));
      check('37 iPad: písmo 28 px (stupeň 3), bez vodorovného posuvu', m.size === '28px' && !m.over, JSON.stringify(m));
    }
    check(`37 ${dev.name}: první start na dotyku ukáže zóny (Zpět / Dál, nápověda)`, m.zones && /Zpět/.test(m.zonesText) && /Ťuknutí, pedál, mezerník nebo šipky\./.test(m.zonesText) && /Ovládání: ťukni na horní okraj\./.test(m.zonesText), m.zonesText);
    // Texty zón na neprůhledném štítku: kontrast textu ≥ 4,5 : 1 (světlý i tmavý režim).
    const zc = await mp.evaluate(() => {
      const rgb = (/** @type {string} */ c) => (c.match(/[\d.]+/g) || []).map(Number);
      const lum = (/** @type {number[]} */ c) => {
        const [r, g, b] = c.slice(0, 3).map((v) => {
          const x = v / 255;
          return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const labels = [...document.querySelectorAll('.stage-zone-label')];
      const out = labels.flatMap((l) => {
        const bg = rgb(getComputedStyle(l).backgroundColor);
        return [...l.querySelectorAll('p')].map((p) => {
          const a = lum(rgb(getComputedStyle(p).color));
          const b = lum(bg);
          return { alpha: bg.length > 3 ? bg[3] : 1, ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) };
        });
      });
      return { n: labels.length, out };
    });
    check(`37 ${dev.name} (${dev.scheme}): texty zón na neprůhledném štítku, kontrast ≥ 4,5`, zc.n === 2 && zc.out.length === 4 && zc.out.every((x) => x.alpha === 1 && x.ratio >= 4.5), JSON.stringify(zc));
    await shot(mp, `st09-zony-${dev.name}`);
    let s0;
    if (dev.noFs) {
      // První ťuk zóny schová (a nic neotočí).
      await mp.touchscreen.tap(dev.w * 0.7, dev.h * 0.6);
      await mp.waitForTimeout(300);
      s0 = await st(mp);
      check(`37 ${dev.name}: první ťuk schová nápovědu zón`, await mp.evaluate(() => !document.querySelector('.stage-zones') && localStorage.getItem('lyricon:stage-zones') === '1') && s0?.top === 0, JSON.stringify(s0));
    } else {
      // Pedál (PageDown) nápovědu schová a zároveň otočí stránku.
      await mp.keyboard.press('PageDown');
      s0 = await settle(mp);
      check(`37 ${dev.name}: první pedál schová nápovědu zón a otočí stránku`, await mp.evaluate(() => !document.querySelector('.stage-zones') && localStorage.getItem('lyricon:stage-zones') === '1') && !!s0 && s0.top > 0, JSON.stringify(s0));
    }
    // Ťuk vpravo = dál, vlevo = zpět, tah prstem neotáčí (jen posouvá).
    await mp.waitForTimeout(900);
    await mp.touchscreen.tap(dev.w * 0.7, dev.h * 0.6);
    let ms = await settle(mp);
    const t1 = ms ? ms.top : 0;
    check(`37 ${dev.name}: ťuk vpravo = dál`, t1 > 0, String(t1));
    await mp.waitForTimeout(900);
    await mp.touchscreen.tap(dev.w * 0.15, dev.h * 0.6);
    ms = await settle(mp);
    check(`37 ${dev.name}: ťuk v levé třetině = zpět`, !!ms && ms.top < t1, JSON.stringify(ms));
    const cdp = await mctx.newCDPSession(mp);
    const x = dev.w * 0.7;
    const touch = (/** @type {string} */ type, /** @type {number} */ y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const y0 = dev.h * 0.7;
    const was = (await st(mp))?.top || 0;
    await touch('touchStart', y0);
    for (let i = 1; i <= 8; i++) await touch('touchMove', y0 - i * 20);
    await touch('touchEnd', 0);
    ms = await settle(mp);
    const moved = ms ? ms.top - was : 0;
    const page1 = await mp.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('.stage-scroll')).clientHeight - 2 * parseFloat(getComputedStyle(/** @type {Element} */ (document.querySelector('.stage-col'))).lineHeight));
    check(`37 ${dev.name}: tah prstem jen posune (ne o stránku)`, moved > 0 && Math.abs(moved - page1) > 2 && ms?.title === s0?.title, `${was} → ${ms?.top}, stránka ${page1}`);
    // Ťuk do horního pásu ukáže lištu; cíle lišty ≥ 44 px.
    await mp.waitForTimeout(4300);
    await mp.touchscreen.tap(dev.w / 2, 20);
    await mp.waitForTimeout(300);
    const barOk = await mp.evaluate(() => {
      const d = /** @type {HTMLElement} */ (document.querySelector('dialog.stage'));
      const small2 = [...d.querySelectorAll('.stage-bar button')].filter((b) => {
        const r = b.getBoundingClientRect();
        return r.width && (r.height < 43.5 || r.width < 43.5);
      }).map((b) => b.className);
      return { on: d.classList.contains('bar-on'), small: small2 };
    });
    check(`37 ${dev.name}: ťuk nahoře ukáže lištu, cíle ≥ 44 px`, barOk.on && !barOk.small.length, JSON.stringify(barOk));
    await shot(mp, `st10-lista-${dev.name}`);
    if (dev.noFs) {
      // 320 px s 200 % písma: název písně v liště zůstane (číslo se schová), nabídka Aa nepřetéká vodorovně.
      await mp.setViewportSize({ width: 320, height: dev.h });
      await mp.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      await mp.touchscreen.tap(160, 20);
      await mp.waitForTimeout(300);
      await mp.tap('dialog.stage .stage-aa');
      await mp.waitForSelector('.stage-pop-aa');
      const narrow = await mp.evaluate(() => {
        const d = /** @type {HTMLElement} */ (document.querySelector('dialog.stage'));
        const pop = /** @type {HTMLElement} */ (d.querySelector('.stage-pop-aa'));
        const n = d.querySelector('.stage-pos-n');
        return { n: n ? getComputedStyle(n).display : 'none', text: Math.round(/** @type {HTMLElement} */ (d.querySelector('.stage-pos-text')).getBoundingClientRect().width),
          over: pop.scrollWidth - pop.clientWidth };
      });
      check('37 320 px s 200 % písma: číslo písně schované, název v liště vidět, Aa nepřetéká', narrow.n === 'none' && narrow.text > 20 && narrow.over <= 0, JSON.stringify(narrow));
      await shot(mp, 'st11-aa-320-200');
      await mp.tap('dialog.stage .stage-aa');
      await mp.evaluate(() => (document.documentElement.style.fontSize = ''));
      await mp.setViewportSize({ width: dev.w, height: dev.h });
      await mp.waitForTimeout(200);
    }
    await mp.tap('dialog.stage .stage-close');
    await waitFor(mp, `!document.querySelector('dialog.stage')`, 3000).catch(() => {});
    const end = await wl(mp);
    check(`37 ${dev.name}: ✕ ukončí hraní, Wake Lock uvolněný`, end.active === 0 && !end.full, JSON.stringify(end));
    check(`37 ${dev.name}: bez chyb v konzoli`, merr.length === 0, merr.join(' | '));
    await mctx.close();
  }
};
