// Smoke 40 – prázdný řádek jde vždy smazat.
// Počítač 1280×800 (myš i klávesnice): Backspace na začátku prázdného řádku pod řádkem s variantami, vložené
// neviditelné znaky (NBSP, nulová šířka, \r) se smažou a nepřilepí k předchozímu řádku, samotné + a * jsou vidět,
// prázdný řádek nad textem, skrytý obsah (další varianta, poznámka, akordy, hlasy, rozhodnutý řádek) → lišta
// „Smazat i tak“ (role status, fokus z klávesnice, Esc, Enter, Vrátit), Smazat řádek v panelu Řádek (i v kombinaci,
// na jediném řádku části = „Část smazána.“), jediný řádek písně, jediný prázdný řádek první části, první řádek další části (spojení částí).
// Telefon 390×844 (dotyk): podvržený beforeinput deleteContentBackward bez keydown, keydown + beforeinput jen
// jednou, keydown smaže znak a beforeinput hned potom prázdný řádek, skrytý obsah bez přesunu fokusu, Smazat řádek ve spodním panelu (≥ 44 px).
// Jen sekce 40: SMOKE_ONLY=40.
'use strict';

/** @param {any} t pomocníci ze smoke.js */
module.exports = async function smokeBlankLine(t) {
  const { browser, fileUrl, check, open, shot, waitFor } = t;
  const sel = (lid) => `[data-line="${lid}"]`;
  const texts = (p) => p.evaluate('(() => { const s = lyriconDebug.song(); return LC.model.lineOrder(s).map((l) => LC.model.mainText(s, l)); })()');
  const parts = (p) => p.evaluate('(() => { const s = lyriconDebug.song(); return s.p.map((x) => x.r.length); })()');
  const order = (p) => p.evaluate('LC.model.lineOrder(lyriconDebug.song())');
  const toastText = (p) => p.evaluate(`(() => { const t = document.querySelector('#toast:not(.hidden) .toast-text'); return t ? t.textContent : ''; })()`);
  const toastButtons = (p) => p.evaluate(`[...document.querySelectorAll('#toast:not(.hidden) button')].map((b) => b.textContent).join(',')`);
  const focusInfo = (p) => p.evaluate(`(() => { const a = document.activeElement; return { focus: a && a.dataset ? a.dataset.focus || a.tagName : null,
    pos: a && 'selectionStart' in a ? a.selectionStart : null, toast: !!a && !!a.closest('#toast'), text: a ? a.textContent : '' }; })()`);
  const actJs = (op) => `lyriconDebug.act(${JSON.stringify(op)})`;
  const mainOf = (p, lid) => p.evaluate(`lyriconDebug.song().r[${JSON.stringify(lid)}].m`);

  /** Nová prázdná píseň a v ní vložený text (řádky = řádky textu, prázdný řádek = nová část). */
  async function fresh(p, text) {
    const prev = await p.evaluate('lyriconDebug.song().id');
    await p.evaluate('lyriconDebug.flush()');
    await p.evaluate(`document.querySelector('.new-song').click()`);
    await p.evaluate(`[...document.querySelectorAll('.menu button')].find((b) => b.textContent.includes('Prázdná')).click()`);
    await waitFor(p, `(() => { const s = lyriconDebug.song(); const a = document.activeElement;
      return s.id !== ${JSON.stringify(prev)} && LC.model.lineOrder(s).length === 1 && !!a && a.matches('#editor .line .text'); })()`);
    if (text) await paste(p, text);
    await p.evaluate('document.activeElement && document.activeElement.blur()');
    return order(p);
  }
  /** Vložení přes schránku do řádku s fokusem. Text bez konce řádku aplikace nechá prohlížeči → vložit jako psaní. */
  async function paste(p, text) {
    const handled = await p.evaluate((x) => {
      const dt = new DataTransfer();
      dt.setData('text/plain', x);
      const e = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
      document.activeElement.dispatchEvent(e);
      return e.defaultPrevented;
    }, text);
    if (!handled) await p.keyboard.insertText(text);
    await p.waitForTimeout(60);
  }
  /** Kurzor na začátek řádku (klik myší / ťuk do textu, pak Home). */
  async function caretStart(p, lid, touch = false) {
    await p.evaluate(`document.querySelector('${sel(lid)}').scrollIntoView({ block: 'center' })`);
    if (touch) await p.tap(`${sel(lid)} .text`);
    else await p.click(`${sel(lid)} .text`);
    await p.evaluate(`document.activeElement.setSelectionRange(0, 0)`);
  }
  /** Podvržený beforeinput, jak ho posílá klávesnice iOS u prázdného pole (bez keydown). Vrací defaultPrevented. */
  const fakeDelete = (p) => p.evaluate(`(() => { const e = new InputEvent('beforeinput', { inputType: 'deleteContentBackward', bubbles: true, cancelable: true });
    document.activeElement.dispatchEvent(e); return e.defaultPrevented; })()`);

  // ---------- počítač 1280×800 ----------
  {
    const c = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const { page: p, errors } = await open(c, fileUrl);
    await p.waitForSelector('.line .text');

    // 1. prázdný řádek pod řádkem s variantami (hlavní příčina): dřív Backspace jen přeskočil kurzor.
    let ls = await fresh(p, 'raz\ndva\ntri');
    await p.evaluate(actJs({ type: 'addVariant', line: ls[0], x: 'jiné znění' }));
    await p.click(`${sel(ls[1])} .text`);
    await p.keyboard.press('Control+a');
    await p.keyboard.press('Delete');
    await p.keyboard.press('Backspace');
    let f = await focusInfo(p);
    check('40: 1280: prázdný řádek pod řádkem s variantami Backspace smaže, kurzor na konci předchozího',
      JSON.stringify(await texts(p)) === '["raz","tri"]' && f.focus === 'line:' + ls[0] && f.pos === 3 && !(await toastText(p)), JSON.stringify({ t: await texts(p), f }));

    // 2. vložené neviditelné znaky: řádek se smaže a nic se nepřilepí k předchozímu.
    for (const [name, x] of [['NBSP', ' '], ['nulová šířka', '​'], ['mezery, NBSP a nulová šířka', '  ​‍ '], ['\\r', '\r']]) {
      ls = await fresh(p, 'raz\ndva\ntri');
      await p.click(`${sel(ls[1])} .text`);
      await p.keyboard.press('Control+a');
      if (x === '\r') {
        await p.keyboard.press('Delete');
        await p.evaluate(actJs({ type: 'setText', variant: await mainOf(p, ls[1]), x: '\r' }));
        await p.click(`${sel(ls[1])} .text`);
      } else await paste(p, x);
      const v = await p.evaluate(`document.querySelector('${sel(ls[1])} .text').value`);
      await p.evaluate(`document.activeElement.setSelectionRange(0, 0)`);
      await p.keyboard.press('Backspace');
      check(`40: 1280: vložený řádek „${name}“ (hodnota ${JSON.stringify(v)}) Backspace na začátku smaže, předchozí „raz“ beze změny`,
        v !== '' && JSON.stringify(await texts(p)) === '["raz","tri"]', JSON.stringify({ v, t: await texts(p) }));
    }

    // 3. samotné + a * nejsou prázdné (jsou vidět i s důrazem): Backspace za znakem ho smaže, další Backspace řádek.
    for (const st of [false, true]) {
      for (const mark of ['+', '*']) {
        ls = await fresh(p, 'raz\ndva\ntri');
        if (st) await p.evaluate(actJs({ type: 'setStressMode', on: true }));
        await p.click(`${sel(ls[1])} .text`);
        await p.keyboard.press('Control+a');
        await paste(p, mark);
        await p.evaluate('document.activeElement.blur()');
        const shown = await p.evaluate(`(() => { const row = document.querySelector('${sel(ls[1])}'); const layer = row.querySelector('.stress-layer');
          const ta = row.querySelector('.text'); return { layer: layer ? layer.textContent : null, value: ta.value, see: layer ? getComputedStyle(ta).color : '' }; })()`);
        await p.click(`${sel(ls[1])} .text`);
        await p.keyboard.press('End');
        await p.keyboard.press('Backspace');
        await p.keyboard.press('Backspace');
        check(`40: 1280: samotné „${mark}“ ${st ? 's důrazem' : 'bez důrazu'} je vidět; Backspace ho smaže, další Backspace řádek`,
          shown.value === mark && (shown.layer === null || shown.layer.includes(mark)) && JSON.stringify(await texts(p)) === '["raz","tri"]', JSON.stringify({ shown, t: await texts(p) }));
      }
    }

    // 4. prázdný řádek nad textem: Backspace na začátku „tri“ smaže prázdný řádek, NBSP se do textu nedostane.
    ls = await fresh(p, 'raz\ndva\ntri');
    await p.evaluate(actJs({ type: 'setText', variant: await mainOf(p, ls[1]), x: ' ' }));
    await caretStart(p, ls[2]);
    await p.keyboard.press('Backspace');
    f = await focusInfo(p);
    check('40: 1280: Backspace na začátku řádku pod prázdným řádkem (NBSP) smaže prázdný, text beze změny, kurzor zůstane',
      JSON.stringify(await texts(p)) === '["raz","tri"]' && f.focus === 'line:' + ls[2] && f.pos === 0, JSON.stringify({ t: await texts(p), f }));

    // 5. skrytý obsah: prázdná používaná varianta, jiná s textem → lišta, fokus na „Smazat i tak“, Esc zpět.
    ls = await fresh(p, 'raz\ndva\ntri');
    const v1 = await mainOf(p, ls[1]);
    await p.evaluate(actJs({ type: 'addVariant', line: ls[1], x: 'skryté znění' }));
    await p.evaluate(actJs({ type: 'setMain', line: ls[1], variant: v1 }));
    await p.evaluate(actJs({ type: 'setText', variant: v1, x: '' }));
    await caretStart(p, ls[1]);
    await p.keyboard.press('Backspace');
    await waitFor(p, `!!document.querySelector('#toast:not(.hidden) button')`);
    f = await focusInfo(p);
    const live = await p.evaluate(`(() => { const t = document.getElementById('toast'); return t.getAttribute('role') + '/' + t.getAttribute('aria-live'); })()`);
    check('40: 1280: skrytá varianta → lišta „Řádek má ještě další variantu s textem.“ [Smazat i tak], role status, fokus na tlačítku, řádek zůstal',
      (await toastText(p)) === 'Řádek má ještě další variantu s textem.' && (await toastButtons(p)) === 'Smazat i tak' && live === 'status/polite' &&
      f.toast && f.text === 'Smazat i tak' && (await texts(p)).length === 3, JSON.stringify({ tt: await toastText(p), live, f }));
    await shot(p, 'b-lista-skryty-obsah-1280');
    await p.keyboard.press('Escape');
    f = await focusInfo(p);
    check('40: 1280: Esc na liště ji zavře a vrátí kurzor na začátek řádku, nic se nesmaže',
      !(await toastText(p)) && f.focus === 'line:' + ls[1] && f.pos === 0 && (await texts(p)).length === 3, JSON.stringify(f));
    await p.keyboard.press('Backspace');
    await waitFor(p, `!!document.querySelector('#toast:not(.hidden) button')`);
    await p.keyboard.press('Enter');
    await waitFor(p, `LC.model.lineOrder(lyriconDebug.song()).length === 2`);
    f = await focusInfo(p);
    check('40: 1280: Enter na „Smazat i tak“ smaže řádek, lišta „Řádek smazán.“ [Vrátit], kurzor na konci předchozího',
      JSON.stringify(await texts(p)) === '["raz","tri"]' && (await toastText(p)) === 'Řádek smazán.' && (await toastButtons(p)) === 'Vrátit' &&
      f.focus === 'line:' + ls[0] && f.pos === 3, JSON.stringify({ t: await texts(p), tt: await toastText(p), f }));
    await shot(p, 'c-lista-smazano-1280');
    await p.click('#toast button');
    const back = await p.evaluate(`(() => { const s = lyriconDebug.song(); const r = s.r[${JSON.stringify(ls[1])}]; return r ? r.v.map((v) => s.a[v].x) : null; })()`);
    check('40: 1280: Vrátit vrátí řádek i se skrytou variantou', JSON.stringify(back) === '["","skryté znění"]', JSON.stringify(back));

    // 6. poznámka, akordy, hlasy najednou; klik myší na „Smazat i tak“.
    ls = await fresh(p, 'raz\ndva\ntri');
    const v2 = await mainOf(p, ls[1]);
    await p.evaluate(`(() => { ${actJs({ type: 'setText', variant: v2, x: '' })}; ${actJs({ type: 'setVariantNote', variant: v2, n: 'tady sólo' })};
      ${actJs({ type: 'setChord', variant: v2, at: 0, chord: 'Am' })}; ${actJs({ type: 'setChord', variant: v2, at: 5, chord: 'G' })}; ${actJs({ type: 'setHeart', variant: v2, h: true })}; })()`);
    await caretStart(p, ls[1]);
    await p.keyboard.press('Backspace');
    await waitFor(p, `!!document.querySelector('#toast:not(.hidden) button')`);
    const tt6 = await toastText(p);
    await p.click('#toast button');
    check('40: 1280: poznámka + akordy (na 0 i za koncem) + hlas → „Řádek má ještě poznámku, akordy a hlasy.“, klik smaže',
      tt6 === 'Řádek má ještě poznámku, akordy a hlasy.' && JSON.stringify(await texts(p)) === '["raz","tri"]', JSON.stringify({ tt6, t: await texts(p) }));

    // 7. rozhodnutý řádek s prázdnou používanou variantou a druhou s textem: taky lišta.
    ls = await fresh(p, 'raz\ndva\ntri');
    const v3 = await mainOf(p, ls[1]);
    await p.evaluate(`(() => { ${actJs({ type: 'addVariant', line: ls[1], x: 'druhá' })}; ${actJs({ type: 'setMain', line: ls[1], variant: v3 })};
      ${actJs({ type: 'setText', variant: v3, x: '' })}; ${actJs({ type: 'setDecided', line: ls[1], d: true })}; })()`);
    await caretStart(p, ls[1]);
    await p.keyboard.press('Backspace');
    await waitFor(p, `!!document.querySelector('#toast:not(.hidden) button')`);
    const tt7 = await toastText(p);
    await p.keyboard.press('Enter');
    check('40: 1280: rozhodnutý prázdný řádek s druhou variantou → lišta, Smazat i tak smaže',
      tt7 === 'Řádek má ještě další variantu s textem.' && JSON.stringify(await texts(p)) === '["raz","tri"]', JSON.stringify({ tt7, t: await texts(p) }));
    // Rozhodnutý prázdný řádek bez dalšího obsahu se smaže hned.
    ls = await fresh(p, 'raz\ndva\ntri');
    await p.evaluate(actJs({ type: 'addVariant', line: ls[1], x: '' }));
    await p.evaluate(`(() => { const s = lyriconDebug.song(); for (const v of s.r[${JSON.stringify(ls[1])}].v) lyriconDebug.act({ type: 'setText', variant: v, x: '' });
      lyriconDebug.act({ type: 'setDecided', line: ${JSON.stringify(ls[1])}, d: true }); })()`);
    await caretStart(p, ls[1]);
    await p.keyboard.press('Backspace');
    check('40: 1280: rozhodnutý prázdný řádek s prázdnými variantami se Backspacem smaže bez lišty',
      JSON.stringify(await texts(p)) === '["raz","tri"]' && !(await toastText(p)), JSON.stringify(await texts(p)));

    // 8. Smazat řádek v panelu Řádek: s textem, Vrátit; v kombinaci přes dialog.
    ls = await fresh(p, 'raz\ndva\ntri');
    await p.click(`${sel(ls[1])} .text`);
    await p.waitForSelector('#panel .del-line');
    const btn = await p.evaluate(`(() => { const b = document.querySelector('#panel .del-line'); const r = b.getBoundingClientRect();
      return { text: b.textContent, vis: !!b.offsetParent && r.width > 0, last: b === b.parentElement.lastElementChild, color: getComputedStyle(b).color }; })()`);
    check('40: 1280: panel Řádek má dole „Smazat řádek“', btn.text === 'Smazat řádek' && btn.vis && btn.last, JSON.stringify(btn));
    await shot(p, 'a-panel-smazat-radek-1280');
    await p.click('#panel .del-line');
    f = await focusInfo(p);
    check('40: 1280: Smazat řádek smaže řádek s textem, lišta „Řádek smazán.“ [Vrátit], kurzor na konci předchozího',
      JSON.stringify(await texts(p)) === '["raz","tri"]' && (await toastText(p)) === 'Řádek smazán.' && f.focus === 'line:' + ls[0] && f.pos === 3, JSON.stringify({ t: await texts(p), f }));
    await p.click('#toast button');
    check('40: 1280: Vrátit vrátí řádek „dva“', JSON.stringify(await texts(p)) === '["raz","dva","tri"]', JSON.stringify(await texts(p)));
    // Klávesnicí: Tab na tlačítko v panelu a Enter.
    await p.evaluate(actJs({ type: 'addCombo', lines: [ls[1], ls[2]] }));
    await p.click(`${sel(ls[1])} .text`);
    await p.evaluate(`document.querySelector('#panel .del-line').focus()`);
    await p.keyboard.press('Enter');
    await p.waitForSelector('dialog.confirm-dialog[open]');
    const dl = await p.textContent('dialog.confirm-dialog');
    await p.click('dialog.confirm-dialog button:has-text("Smazat řádek")');
    check('40: 1280: řádek v kombinaci: Enter na Smazat řádek → dialog „Řádek „dva“ je v 1 kombinaci“, po potvrzení smazán s Vrátit',
      /Řádek „dva“ je v 1 kombinaci/.test(dl) && JSON.stringify(await texts(p)) === '["raz","tri"]' && /^Řádek smazán, změněna 1 kombinace\.$/.test(await toastText(p)),
      JSON.stringify({ dl, t: await texts(p), tt: await toastText(p) }));

    // 9. jediný řádek písně: Backspace jen vyčistí neviditelné znaky, panel bez Smazat řádek.
    ls = await fresh(p, '');
    await p.click(`${sel(ls[0])} .text`);
    await paste(p, ' ​');
    await p.evaluate(`document.activeElement.setSelectionRange(0, 0)`);
    await p.keyboard.press('Backspace');
    const only = await p.evaluate(`(() => { const s = lyriconDebug.song(); return { n: LC.model.lineOrder(s).length, x: LC.model.mainText(s, LC.model.lineOrder(s)[0]),
      v: document.querySelector('#editor .line .text').value, del: !!document.querySelector('#panel .del-line') }; })()`);
    check('40: 1280: jediný řádek písně zůstane, neviditelné znaky pryč, v panelu není Smazat řádek',
      only.n === 1 && only.x === '' && only.v === '' && !only.del, JSON.stringify(only));

    // 10. jediný prázdný řádek první části, za kterou je další část: smaže se celá část, „Část smazána.“ [Vrátit].
    ls = await fresh(p, 'x\n\nSloka dvě\nkonec');
    await p.evaluate(actJs({ type: 'setText', variant: await mainOf(p, ls[0]), x: '​' }));
    await caretStart(p, ls[0]);
    await p.keyboard.press('Backspace');
    f = await focusInfo(p);
    check('40: 1280: jediný prázdný řádek první části → část smazána, lišta „Část smazána.“ [Vrátit], kurzor na začátku další',
      JSON.stringify(await parts(p)) === '[2]' && (await toastText(p)) === 'Část smazána.' && (await toastButtons(p)) === 'Vrátit' && f.focus === 'line:' + ls[1] && f.pos === 0,
      JSON.stringify({ p: await parts(p), tt: await toastText(p), f }));
    // 10b. Smazat řádek v panelu na jediném řádku části (s textem): smaže celou část, lišta „Část smazána.“ [Vrátit].
    ls = await fresh(p, 'x\n\nSloka dvě\nkonec');
    await p.click(`${sel(ls[0])} .text`);
    await p.waitForSelector('#panel .del-line');
    await p.click('#panel .del-line');
    const solo = { p: await parts(p), tt: await toastText(p), b: await toastButtons(p) };
    await p.click('#toast button');
    check('40: 1280: Smazat řádek v panelu na jediném řádku části → část smazána, lišta „Část smazána.“ [Vrátit], Vrátit ji vrátí',
      JSON.stringify(solo.p) === '[2]' && solo.tt === 'Část smazána.' && solo.b === 'Vrátit' && JSON.stringify(await parts(p)) === '[1,2]',
      JSON.stringify({ solo, after: await parts(p) }));
    // 11. první prázdný řádek další části: spojení částí jako dřív; pak další Backspace řádek smaže.
    ls = await fresh(p, 'raz\ndva\n\nx\nčtyři');
    await p.evaluate(actJs({ type: 'setText', variant: await mainOf(p, ls[2]), x: '' }));
    await caretStart(p, ls[2]);
    await p.keyboard.press('Backspace');
    const merged = { p: await parts(p), tt: await toastText(p) };
    await p.keyboard.press('Backspace');
    check('40: 1280: první prázdný řádek další části: Backspace spojí části („Části spojeny.“), další Backspace řádek smaže',
      JSON.stringify(merged.p) === '[4]' && merged.tt === 'Části spojeny.' && JSON.stringify(await texts(p)) === '["raz","dva","čtyři"]', JSON.stringify({ merged, t: await texts(p) }));
    // 12. poslední řádek části prázdný: smaže se, části zůstanou.
    ls = await fresh(p, 'raz\ndva\n\ntri');
    await p.evaluate(actJs({ type: 'setText', variant: await mainOf(p, ls[1]), x: ' ' }));
    await caretStart(p, ls[1]);
    await p.keyboard.press('Backspace');
    check('40: 1280: prázdný poslední řádek části se smaže, části zůstanou', JSON.stringify(await parts(p)) === '[1,1]', JSON.stringify(await parts(p)));

    check('40: 1280: bez chyb konzole', errors.length === 0, errors.join(' | '));
    await c.close();
  }

  // ---------- telefon 390×844, dotyk ----------
  {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const { page: p, errors } = await open(c, fileUrl);
    await p.waitForSelector('.line .text');

    // 1. iOS: prázdné pole, keydown nepřijde, jen beforeinput deleteContentBackward.
    let ls = await fresh(p, 'raz\ndva\ntri');
    await p.evaluate(actJs({ type: 'addVariant', line: ls[0], x: 'jiné znění' }));
    await p.evaluate(actJs({ type: 'setText', variant: await mainOf(p, ls[1]), x: ' ' }));
    await caretStart(p, ls[1], true);
    const prevented = await fakeDelete(p);
    await waitFor(p, `LC.model.lineOrder(lyriconDebug.song()).length === 2`, 3000).catch(() => {});
    let f = await focusInfo(p);
    check('40: 390: beforeinput deleteContentBackward bez keydown smaže prázdný řádek (NBSP) pod řádkem s variantami',
      prevented && JSON.stringify(await texts(p)) === '["raz","tri"]' && f.focus === 'line:' + ls[0], JSON.stringify({ prevented, t: await texts(p), f }));

    // 2. keydown Backspace + beforeinput hned po něm: smaže se jen jeden řádek.
    ls = await fresh(p, 'raz\nx\ny\ntri');
    await p.evaluate(`(() => { for (const l of LC.model.lineOrder(lyriconDebug.song()).slice(1, 3)) lyriconDebug.act({ type: 'setText', variant: lyriconDebug.song().r[l].m, x: '' }); })()`);
    await caretStart(p, ls[2], true);
    await p.keyboard.press('Backspace');
    await fakeDelete(p);
    check('40: 390: keydown Backspace a po něm beforeinput: smaže se jen jeden prázdný řádek', JSON.stringify(await texts(p)) === '["raz","","tri"]', JSON.stringify(await texts(p)));

    // 2b. keydown Backspace smaže poslední znak (kurzor nebyl na začátku) → beforeinput hned potom smaže prázdný řádek
    // (iOS: druhý Backspace do 0,5 s se nesmí ztratit).
    await p.waitForTimeout(600);
    ls = await fresh(p, 'raz\nx\ntri');
    await caretStart(p, ls[1], true);
    await p.evaluate(`document.activeElement.setSelectionRange(1, 1)`);
    await p.keyboard.press('Backspace');
    const afterChar = await texts(p);
    const prevented2 = await fakeDelete(p);
    await waitFor(p, `LC.model.lineOrder(lyriconDebug.song()).length === 2`, 3000).catch(() => {});
    check('40: 390: keydown Backspace smaže znak, beforeinput hned potom smaže prázdný řádek',
      JSON.stringify(afterChar) === '["raz","","tri"]' && prevented2 && JSON.stringify(await texts(p)) === '["raz","tri"]',
      JSON.stringify({ afterChar, prevented2, t: await texts(p) }));

    // 3. skrytý obsah přes beforeinput: lišta, fokus zůstane v řádku (klávesnice se nezavře), ťuk na Smazat i tak.
    ls = await fresh(p, 'raz\ndva\ntri');
    const v1 = await mainOf(p, ls[1]);
    await p.evaluate(`(() => { ${actJs({ type: 'addVariant', line: ls[1], x: 'skryté znění' })}; ${actJs({ type: 'setMain', line: ls[1], variant: v1 })}; ${actJs({ type: 'setText', variant: v1, x: '' })}; })()`);
    await caretStart(p, ls[1], true);
    await fakeDelete(p);
    await waitFor(p, `!!document.querySelector('#toast:not(.hidden) button')`);
    f = await focusInfo(p);
    const bb = await p.evaluate(`(() => { const r = document.querySelector('#toast button').getBoundingClientRect(); return { w: r.width, h: r.height }; })()`);
    check('40: 390: skrytá varianta přes beforeinput → lišta „Smazat i tak“, fokus zůstal v řádku',
      (await toastText(p)) === 'Řádek má ještě další variantu s textem.' && f.focus === 'line:' + ls[1], JSON.stringify({ tt: await toastText(p), f, bb }));
    await shot(p, 'b-lista-skryty-obsah-390');
    // Klik po ťuku chodí v headless až po 400 ms, kdy se po odchodu z řádku vrátí spodní lišta a lišta se posune:
    // jako jinde ve smoke nejdřív odejít z řádku a počkat na spodní lištu.
    await p.evaluate('document.activeElement.blur()');
    await waitFor(p, `!document.body.classList.contains('typing')`);
    await p.tap('#toast button');
    check('40: 390: ťuk na Smazat i tak smaže řádek, lišta Vrátit', JSON.stringify(await texts(p)) === '["raz","tri"]' && (await toastText(p)) === 'Řádek smazán.', JSON.stringify(await texts(p)));

    // 4. ⋯ → spodní panel → Smazat řádek (≥ 44 px).
    ls = await fresh(p, 'raz\ndva\ntri');
    await p.tap(`${sel(ls[1])} .text`);
    await p.tap(`${sel(ls[1])} .more`);
    await p.waitForSelector('body.sheet-open');
    await p.evaluate(`document.querySelector('#panel .del-line').scrollIntoView({ block: 'center' })`);
    const db = await p.evaluate(`(() => { const r = document.querySelector('#panel .del-line').getBoundingClientRect(); return { h: r.height, w: r.width }; })()`);
    // Lišta „Vloženo 3 řádky“ z přípravy písně by na snímku zakrývala tlačítko.
    await p.evaluate(`document.getElementById('toast').classList.add('hidden')`);
    await shot(p, 'a-panel-smazat-radek-390');
    await p.tap('#panel .del-line');
    await shot(p, 'c-lista-smazano-390');
    check('40: 390: spodní panel: Smazat řádek (výška ≥ 44 px) smaže řádek s Vrátit',
      db.h >= 44 && JSON.stringify(await texts(p)) === '["raz","tri"]' && (await toastText(p)) === 'Řádek smazán.', JSON.stringify({ db, t: await texts(p) }));

    check('40: 390: bez chyb konzole', errors.length === 0, errors.join(' | '));
    await c.close();
  }
};
