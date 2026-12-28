// Smoke 34 (pokračování) – zápis akordů (kapela akordy krok C). Kontroly: sólo píseň jen Přidat akordy;
// Alt+K otevře bublinu nad písmenem u kurzoru (zapne Zobrazit akordy, značka místa, popisky pro čtečku);
// `am ␣ G ␣ ␣ C ⏎` zapíše akordy na začátky slov (am → Am), fokus zpět na kurzor, jedno Zpět vrátí celé
// otevření; klik myší na akord = úprava, Alt+←/→ posune akord a přes jiný nepřeskočí, Shift+Tab na
// předchozí slovo, Esc nic neuloží, Mezera na posledním slově zavře, prázdné pole smaže akord;
// nerozpoznaný zápis s upozorněním; klik mimo uloží a zavře, klik dovnitř nechá otevřené (Tab z bubliny
// do pole, Esc z bubliny zavře); srážky štítků a posun akordů s textem v živé vrstvě po psaní; karta
// varianty; píseň s důrazem; blokace při transpozici (Vrátit tóninu); pás slabik klávesnicí (roving
// tabindex). Telefon 390 tmavý s dotykem (CDP): Přidat akordy, pole + Enter, čipy, ◀ ▶, Smazat, ťuknutí
// na štítek v Psaní bublinu neotevře, blokace v pásu, bez vodorovného posuvu.
'use strict';

const LINES = ['Když Praha spí a Eva jde', 'domů přes most', 'Dm N.C. tady'];

/** @param {any} page */
async function setup(page) {
  await page.waitForSelector('.line .text');
  return page.evaluate((lines) => {
    const D = /** @type {any} */ (globalThis).lyriconDebug;
    const old = D.song().p.map((/** @type {any} */ p) => p.i);
    D.act({ type: 'insertParts', index: 0, parts: [{ t: 'Sloka 1', lines }] });
    for (const pid of old) D.act({ type: 'deletePart', part: pid });
    if (D.song().n) D.act({ type: 'setSongNote', n: '' });
    D.act({ type: 'setTitle', t: 'Zápis akordů' });
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    return D.song().p[0].r;
  }, LINES);
}

/** Akordy používané varianty řádku jako text „0Am 5G“. @param {any} page @param {string} lid */
const kOf = (page, lid) => page.evaluate((lid) => {
  const s = /** @type {any} */ (globalThis).lyriconDebug.song();
  const k = s.a[s.r[lid].m].k || [];
  return k.map((/** @type {[number, string]} */ c) => c[0] + c[1]).join(' ');
}, lid);

/** Stav bubliny. @param {any} page */
const bubble = (page) => page.evaluate(() => {
  const el = document.querySelector('.chord-ed');
  const input = /** @type {HTMLInputElement | null} */ (el && el.querySelector('.ce-in'));
  const a = document.activeElement;
  return el && input ? {
    open: true, value: input.value, cap: el.querySelector('.ce-cap')?.textContent || '', label: input.getAttribute('aria-label') || '',
    warn: el.querySelector('.ce-warn:not(.hidden)')?.textContent || '', inInput: a === input, onBubble: a === el,
    selected: input.selectionStart === 0 && input.selectionEnd === input.value.length,
  } : { open: false, focus: a instanceof HTMLElement ? a.dataset.focus || a.className : '', caret: a instanceof HTMLTextAreaElement ? a.selectionStart : null };
});

/** Text v #live po oznámení (announce píše po 50 ms). @param {any} page */
const live = async (page) => {
  await page.waitForTimeout(120);
  return page.evaluate(() => document.getElementById('live')?.textContent || '');
};

module.exports = async function smokeChordInput(t, helpers) {
  const { browser, fileUrl, check, open, shot, waitFor } = t;
  const { labelsIn, alignBad } = helpers;
  const lineSel = (/** @type {string} */ lid) => `#editor [data-line="${lid}"]`;

  // ---------- počítač 1280, světlý ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const { page: p, errors } = await open(ctx, fileUrl);
    const [l1, l2, l3] = await setup(p);

    // 1. Sólo píseň: v panelu Řádek jen Přidat akordy, žádná sekce AKORDY, bublina ani vrstva.
    await p.click(`${lineSel(l1)} .text`);
    await waitFor(p, `!!document.querySelector('#panel .add-chords')`);
    const solo = await p.evaluate(() => ({
      add: document.querySelector('#panel .add-chords')?.textContent,
      last: document.querySelector('#panel')?.lastElementChild?.classList.contains('add-chords'),
      band: document.querySelectorAll('.cband, .chord-head').length,
      layer: document.querySelectorAll('#editor .stress-layer, .chord-ed').length,
    }));
    check('34: zápis: sólo píseň bez akordů – v panelu Řádek jen „Přidat akordy“ (poslední), žádná sekce, vrstva ani bublina',
      solo.add === 'Přidat akordy' && solo.last && solo.band === 0 && solo.layer === 0, JSON.stringify(solo));

    // 2. Alt+K: zapne Zobrazit akordy, bublina nad písmenem u kurzoru, značka místa, popisky.
    await p.evaluate(() => localStorage.setItem('lyricon:chord-view', '0'));
    await p.click(`${lineSel(l1)} .text`);
    await p.keyboard.press('Home');
    await p.keyboard.press('Alt+KeyK');
    await waitFor(p, `!!document.querySelector('.chord-ed')`);
    const b1 = await bubble(p);
    const geo = await p.evaluate((sel) => {
      const mark = document.querySelector(sel + ' .ch-cur .ch-mark');
      const ed = document.querySelector('.chord-ed');
      const row = document.querySelector(sel);
      if (!mark || !ed || !row) return null;
      const m = mark.getBoundingClientRect();
      const e = ed.getBoundingClientRect();
      const range = document.createRange();
      const ta = /** @type {HTMLTextAreaElement} */ (row.querySelector('textarea'));
      return { above: e.bottom <= m.top + 1, markH: Math.round(m.height), lh: getComputedStyle(ta).lineHeight, hasChords: row.classList.contains('has-chords'), role: ed.getAttribute('role'), w: Math.round(e.width), range: !!range };
    }, lineSel(l1));
    check('34: zápis: Alt+K otevře bublinu nad písmenem u kurzoru – fokus v poli, „Akord nad „Když““, popisek pro čtečku',
      b1.open && b1.inInput && b1.cap === 'Akord nad „Když“' && b1.label === 'Akord nad slabikou Když, slovo Když', JSON.stringify(b1));
    check('34: zápis: řádek dostane místo pro akordy (60 px), značka místa 18 px, bublina nad ní (248 px, role dialog)',
      !!geo && geo.above && geo.markH === 18 && geo.lh === '60px' && geo.hasChords && geo.role === 'dialog' && geo.w === 248, JSON.stringify(geo));
    check('34: zápis: Alt+K zapne Zobrazit akordy („Akordy se zobrazují.“)',
      (await p.evaluate(() => localStorage.getItem('lyricon:chord-view'))) === '1');
    await shot(p, 'ci01-bublina-1280');

    // 3. am ␣ G ␣ ␣ C ⏎
    await p.keyboard.type('am');
    check('34: zápis: první písmeno a–h se při psaní zvětší (am → Am)', (await bubble(p)).value === 'Am');
    await p.keyboard.press('Space');
    const b2 = await bubble(p);
    check('34: zápis: Mezera uloží a skočí na další slovo (pole prázdné)', b2.cap === 'Akord nad „Praha“' && b2.value === '' && (await kOf(p, l1)) === '0Am', JSON.stringify(b2));
    await p.keyboard.type('G');
    await p.keyboard.press('Space');
    await p.keyboard.press('Space');
    await p.keyboard.type('C');
    await p.keyboard.press('Enter');
    await waitFor(p, `!document.querySelector('.chord-ed')`);
    const after = await bubble(p);
    check('34: zápis: `am ␣ G ␣ ␣ C ⏎` → Am, G a C na začátcích 1., 2. a 4. slova, fokus zpět do řádku na kurzor',
      (await kOf(p, l1)) === '0Am 5G 15C' && after.focus === 'line:' + l1 && after.caret === 0, JSON.stringify(after));
    check('34: zápis: oznámení „Akord C nad a.“', (await live(p)) === 'Akord C nad a.');
    let r1 = await labelsIn(p, lineSel(l1));
    check('34: zápis: štítky nad svými písmeny', alignBad(r1).length === 0 && r1.labels.map((/** @type {any} */ l) => l.chord + l.under).join(' ') === 'AmK GP Ca', JSON.stringify({ bad: alignBad(r1), l: r1.labels.map((/** @type {any} */ l) => l.chord + l.under) }));
    check('34: zápis: popis pole pro čtečku', /a moll nad Když, G nad Praha, C nad a/.test(r1.desc || ''), String(r1.desc));
    await p.keyboard.press('Control+KeyZ');
    await p.waitForTimeout(100);
    const undone = await kOf(p, l1);
    await p.keyboard.press('Control+Shift+KeyZ');
    await p.waitForTimeout(100);
    check('34: zápis: jedno otevření bubliny = jeden krok Zpět (Ctrl+Z vrátí všechny tři, Znovu je vrátí)', undone === '' && (await kOf(p, l1)) === '0Am 5G 15C', undone);

    // 4. Klik myší na akord = úprava; Alt+→ posun; Shift+Tab; Esc; Zpět celého otevření.
    const g = await p.$(`${lineSel(l1)} .stress-layer .ch[data-pos="5"]`);
    const gb = g && (await g.boundingBox());
    if (gb) await p.mouse.click(gb.x + gb.width / 2, gb.y + gb.height / 2);
    await waitFor(p, `!!document.querySelector('.chord-ed')`);
    const b3 = await bubble(p);
    const title = await p.getAttribute(`${lineSel(l1)} .stress-layer .ch[data-pos="5"]`, 'title').catch(() => null);
    check('34: zápis: klik myší na akord otevře jeho úpravu (pole předvyplněné a označené, title „Upravit akord (Alt+K)“)',
      b3.open && b3.value === 'G' && b3.selected && b3.inInput && title === 'Upravit akord (Alt+K)', JSON.stringify({ b3, title }));
    await p.keyboard.press('Alt+ArrowRight');
    await p.keyboard.press('Alt+ArrowRight');
    check('34: zápis: Alt+→ posune akord o znak (G z 5 na 7), značka jde s ním', (await kOf(p, l1)) === '0Am 7G 15C' && (await bubble(p)).value === 'G');
    await p.keyboard.press('Shift+Tab');
    const b4 = await bubble(p);
    check('34: zápis: Shift+Tab na předchozí slovo (Když, Am předvyplněné)', b4.cap === 'Akord nad „Když“' && b4.value === 'Am', JSON.stringify(b4));
    await p.keyboard.press('Alt+ArrowLeft');
    check('34: zápis: Alt+← na začátku řádku nic neposune', (await kOf(p, l1)) === '0Am 7G 15C');
    await p.keyboard.type('Dm');
    await p.keyboard.press('Escape');
    await waitFor(p, `!document.querySelector('.chord-ed')`);
    const esc = await bubble(p);
    check('34: zápis: Esc zavře bez uložení rozepsaného (dřív uložený posun zůstane), fokus do řádku', (await kOf(p, l1)) === '0Am 7G 15C' && esc.focus === 'line:' + l1, JSON.stringify(esc));
    await p.keyboard.press('Control+KeyZ');
    await p.waitForTimeout(100);
    check('34: zápis: Zpět vrátí celé otevření (G zpět na 5)', (await kOf(p, l1)) === '0Am 5G 15C');

    // 5. Srážka: akord přes jiný nepřeskočí; prázdné pole smaže; Mezera na posledním slově zavře.
    await p.click(`${lineSel(l3)} .text`);
    await p.keyboard.press('Home');
    await p.keyboard.press('Alt+KeyK');
    await p.keyboard.type('Dm7');
    await p.keyboard.press('Alt+ArrowRight');
    await p.keyboard.press('Alt+ArrowLeft');
    await p.keyboard.press('Alt+ArrowRight');
    // Dm7 na 1; další akord přímo vedle na 2
    await p.keyboard.press('Enter');
    await p.click(`${lineSel(l3)} .text`);
    await p.keyboard.press('Home');
    await p.keyboard.press('ArrowRight');
    await p.keyboard.press('ArrowRight');
    await p.keyboard.press('Alt+KeyK');
    await p.keyboard.type('N.C.');
    const unk = await bubble(p);
    check('34: zápis: nerozpoznaný zápis – upozornění pod polem, uložit jde', unk.warn === 'Tento zápis neznám – uloží se, jak je, a transpozice ho nezmění.', JSON.stringify(unk));
    await p.keyboard.press('Alt+ArrowLeft');
    check('34: zápis: Alt+← přes jiný akord nepřeskočí (N.C. zůstane vedle Dm7)', (await kOf(p, l3)) === '1Dm7 2N.C.', await kOf(p, l3));
    await p.keyboard.press('Enter');
    await waitFor(p, `!document.querySelector('.chord-ed')`);
    const r3 = await labelsIn(p, lineSel(l3));
    check('34: zápis: dva akordy na sousedních písmenech se nepřekrývají (N.C. posunuté)', alignBad(r3).length === 0 && r3.labels.some((/** @type {any} */ l) => l.chord === 'N.C.' && l.moved), JSON.stringify(alignBad(r3)));
    await p.click(`${lineSel(l3)} .text`);
    await p.keyboard.press('Home');
    await p.keyboard.press('ArrowRight');
    await p.keyboard.press('Alt+KeyK');
    await p.keyboard.press('Delete');
    await p.keyboard.press('Backspace');
    await p.keyboard.press('Enter');
    await waitFor(p, `!document.querySelector('.chord-ed')`);
    check('34: zápis: prázdné pole na místě s akordem akord smaže („Akord smazán.“)', (await kOf(p, l3)) === '2N.C.' && (await live(p)) === 'Akord smazán.', await kOf(p, l3));
    await p.click(`${lineSel(l3)} .text`);
    await p.keyboard.press('End');
    await p.keyboard.press('Control+ArrowLeft');
    await p.keyboard.press('Alt+KeyK');
    await p.keyboard.type('fis');
    await p.keyboard.press('Tab');
    await waitFor(p, `!document.querySelector('.chord-ed')`);
    check('34: zápis: Tab na posledním slově uloží a zavře, fis uloženo jako Fis', / 8Fis$/.test(await kOf(p, l3)) && (await bubble(p)).focus === 'line:' + l3, await kOf(p, l3));

    // 6. Klik dovnitř nechá otevřené, Tab z bubliny do pole, Esc z bubliny zavře; klik mimo uloží a zavře.
    await p.click(`${lineSel(l2)} .text`);
    await p.keyboard.press('Home');
    await p.keyboard.press('Alt+KeyK');
    await p.keyboard.type('F');
    await p.click('.chord-ed .ce-cap');
    await p.waitForTimeout(60);
    const in1 = await bubble(p);
    await p.click('.chord-ed .ce-hint');
    await p.waitForTimeout(60);
    const in2 = await bubble(p);
    check('34: zápis: klik dovnitř na popisek a nápovědu bublinu nechá otevřenou (fokus na bublině), text zůstane',
      in1.open && in1.onBubble && in2.open && in2.onBubble && in2.value === 'F', JSON.stringify({ in1, in2 }));
    await p.keyboard.press('Tab');
    const tab = await bubble(p);
    check('34: zápis: Tab z bubliny vrátí fokus do pole', tab.open && tab.inInput, JSON.stringify(tab));
    await p.click('.chord-ed .ce-cap');
    await p.keyboard.press('Escape');
    await waitFor(p, `!document.querySelector('.chord-ed')`);
    const escB = await bubble(p);
    check('34: zápis: Esc s fokusem na bublině zavře bez uložení, fokus do řádku', escB.focus === 'line:' + l2 && (await kOf(p, l2)) === '', JSON.stringify(escB));
    await p.keyboard.press('Alt+KeyK');
    await p.keyboard.type('F');
    const box = await p.evaluate(() => { const r = document.getElementById('editor')?.getBoundingClientRect(); return r ? { x: r.left + r.width / 2, y: r.bottom - 40 } : null; });
    if (box) await p.mouse.click(box.x, box.y);
    await waitFor(p, `!document.querySelector('.chord-ed')`);
    check('34: zápis: klik mimo bublinu uloží a zavře', (await kOf(p, l2)) === '0F');

    // 7. Posun akordů s textem v živé vrstvě po psaní (bez opuštění řádku).
    await p.click(`${lineSel(l1)} .text`);
    await p.keyboard.press('Home');
    await p.keyboard.type('Ach ');
    await p.waitForTimeout(80);
    r1 = await labelsIn(p, lineSel(l1));
    const typed = { k: await kOf(p, l1), focus: (await bubble(p)).focus, bad: alignBad(r1), l: r1.labels.map((/** @type {any} */ l) => l.chord + l.under).join(' ') };
    check('34: zápis: psaní před akordy je posune (k 4/9/19) a štítky v živé vrstvě zůstanou nad svými písmeny',
      typed.k === '4Am 9G 19C' && typed.focus === 'line:' + l1 && typed.bad.length === 0 && typed.l === 'AmK GP Ca', JSON.stringify(typed));
    for (let i = 0; i < 4; i++) await p.keyboard.press('Backspace');
    await p.waitForTimeout(80);
    r1 = await labelsIn(p, lineSel(l1));
    check('34: zápis: smazání textu před akordy je vrátí zpět, štítky nad písmeny', (await kOf(p, l1)) === '0Am 5G 15C' && alignBad(r1).length === 0, JSON.stringify(alignBad(r1)));

    // 8. Karta varianty: Alt+K v kartě, bublina nad kartou.
    await waitFor(p, `!!document.querySelector('#panel .variant textarea.vtext')`);
    const vSel = '#panel .variant.main';
    await p.click(`${vSel} textarea.vtext`);
    await p.keyboard.press('End');
    await p.keyboard.press('Control+ArrowLeft');
    await p.keyboard.press('Alt+KeyK');
    await waitFor(p, `!!document.querySelector('.chord-ed')`);
    const cardGeo = await p.evaluate(() => {
      const mark = document.querySelector('#panel .variant .ch-cur');
      const ed = document.querySelector('.chord-ed');
      const panel = document.getElementById('panel');
      if (!mark || !ed || !panel) return null;
      const e = ed.getBoundingClientRect();
      const pr = panel.getBoundingClientRect();
      return { inPanel: e.left >= pr.left + 7 && e.right <= pr.right - 7, cap: ed.querySelector('.ce-cap')?.textContent };
    });
    await p.keyboard.type('E');
    await p.keyboard.press('Enter');
    await waitFor(p, `!document.querySelector('.chord-ed')`);
    check('34: zápis: Alt+K v kartě varianty – bublina v panelu nad slovem, akord uložen, fokus zpět do karty',
      !!cardGeo && cardGeo.inPanel && cardGeo.cap === 'Akord nad „jde“' && /\b21E$/.test(await kOf(p, l1)) && /^variant:/.test(String((await bubble(p)).focus)), JSON.stringify({ cardGeo, k: await kOf(p, l1) }));

    // 9. Sekce AKORDY na počítači a pás slabik klávesnicí (roving tabindex, Enter vybere, pole + Enter).
    const sec = await p.evaluate(() => ({
      head: document.querySelector('#panel .chord-head')?.textContent,
      hint: [...document.querySelectorAll('#panel .hint')].some((x) => x.textContent === 'Klikni na slabiku nebo použij Alt+K v řádku.'),
      group: document.querySelector('#panel .cband')?.getAttribute('aria-label'),
      tabbable: document.querySelectorAll('#panel .cband-seg[tabindex="0"]').length,
      first: document.querySelector('#panel .cband-seg')?.getAttribute('aria-label'),
      add: !!document.querySelector('#panel .add-chords'),
    }));
    check('34: zápis: sekce AKORDY v panelu (nadpis, věta, skupina „Akordy – slabiky řádku 1“, jeden tab stop, popisek segmentu s akordem), bez Přidat akordy',
      sec.head === 'Akordy' && sec.hint && sec.group === 'Akordy – slabiky řádku 1' && sec.tabbable === 1 && sec.first === 'když, akord a moll' && !sec.add, JSON.stringify(sec));
    await p.focus('#panel .cband-seg[tabindex="0"]');
    await p.keyboard.press('ArrowRight');
    await p.keyboard.press('ArrowRight');
    const roving = await p.evaluate(() => [document.activeElement?.getAttribute('aria-label'), document.querySelectorAll('#panel .cband-seg[tabindex="0"]').length]);
    await p.keyboard.press('Enter');
    await waitFor(p, `!!document.querySelector('#panel .cband-in')`);
    const selSeg = await p.evaluate(() => [document.querySelector('#panel .cband-seg[aria-current="true"]')?.getAttribute('aria-label'), document.activeElement?.getAttribute('aria-current')]);
    await p.keyboard.press('Tab');
    const field = await p.evaluate(() => [document.activeElement?.classList.contains('cband-in'), document.activeElement?.getAttribute('aria-label')]);
    await p.keyboard.type('d');
    await p.keyboard.press('Enter');
    await p.waitForTimeout(100);
    check('34: zápis: pás klávesnicí – šipky přesouvají jediný tab stop, Enter vybere slabiku, Tab do pole, „d“ + Enter uloží D a vybere další slabiku',
      roving[0] === 'ha, slovo praha, bez akordu' && roving[1] === 1 && selSeg[0] === 'ha, slovo praha, bez akordu' && selSeg[1] === 'true' &&
      field[0] === true && field[1] === 'Akord nad slabikou ha, slovo praha' && /\b8D\b/.test(await kOf(p, l1)) &&
      (await p.evaluate(() => document.querySelector('#panel .cband-seg[aria-current="true"] .cband-t')?.textContent)) === 'spí',
      JSON.stringify({ roving, selSeg, field, k: await kOf(p, l1) }));
    await shot(p, 'ci02-sekce-1280');

    // 10. Píseň s důrazem: bublina nad písmenem textu ke čtení.
    await p.evaluate(() => /** @type {any} */ (globalThis).lyriconDebug.act({ type: 'setStressMode', on: true }));
    await p.click(`${lineSel(l2)} .text`);
    await p.keyboard.press('Home');
    for (let i = 0; i < 10; i++) await p.keyboard.press('ArrowRight');
    await p.keyboard.press('Alt+KeyK');
    await waitFor(p, `!!document.querySelector('.chord-ed')`);
    const stB = await bubble(p);
    const stGeo = await p.evaluate((sel) => {
      const cur = document.querySelector(sel + ' .ch-cur');
      return cur ? cur.lastChild?.textContent : null;
    }, lineSel(l2));
    await p.keyboard.press('Escape');
    check('34: zápis: píseň s důrazem – bublina nad slovem textu ke čtení, značka nad jeho písmenem', stB.cap === 'Akord nad „most“' && stGeo === 'm', JSON.stringify({ stB, stGeo }));
    await p.evaluate(() => /** @type {any} */ (globalThis).lyriconDebug.act({ type: 'setStressMode', on: false }));

    // 11. Transpozice: zápis zablokovaný, hláška s Vrátit tóninu.
    await p.click('#chords');
    await waitFor(p, `!!document.querySelector('.chord-pop')`);
    await p.click('.chord-pop .cp-plus');
    await p.keyboard.press('Escape');
    await p.click(`${lineSel(l2)} .text`);
    await p.keyboard.press('Alt+KeyK');
    await p.waitForTimeout(150);
    const blocked = await p.evaluate(() => ({
      ed: !!document.querySelector('.chord-ed'), toast: document.getElementById('toast')?.textContent || '',
      band: document.querySelector('#panel .chord-block')?.textContent || '', field: !!document.querySelector('#panel .cband-in'),
    }));
    check('34: zápis: při transpozici Alt+K bublinu neotevře, hláška „Akordy jsou transponované (+1)…“ s Vrátit tóninu; v panelu totéž místo pole',
      !blocked.ed && /^Akordy jsou transponované \(\+1\)\. Pro úpravy je vrať do původní tóniny\.Vrátit tóninu/.test(blocked.toast) && /Vrátit tóninu/.test(blocked.band) && !blocked.field, JSON.stringify(blocked));
    await p.click('#toast button');
    await p.waitForTimeout(100);
    check('34: zápis: Vrátit tóninu vynuluje transpozici', !(await p.textContent('#chords'))?.includes('+1'));
    check('34: zápis: počítač bez chyb v konzoli', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---------- telefon 390, tmavý, dotyk (CDP) ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    const { page: p, errors } = await open(ctx, fileUrl);
    const [l1] = await setup(p);
    const tap = async (/** @type {string} */ sel) => {
      await p.evaluate((sel) => document.querySelector(sel)?.scrollIntoView({ block: 'center' }), sel);
      const b = await p.$(sel);
      const bb = b && (await b.boundingBox());
      if (!bb) throw new Error('nenalezeno ' + sel);
      await p.touchscreen.tap(bb.x + bb.width / 2, bb.y + bb.height / 2);
      await p.waitForTimeout(120);
    };
    await tap(`${lineSel(l1)} .text`);
    await tap(`${lineSel(l1)} .more`);
    await waitFor(p, `!!document.querySelector('#panel .add-chords')`);
    await tap('#panel .add-chords');
    const add = await p.evaluate(() => ({
      head: document.querySelector('#panel .chord-head')?.textContent, segs: document.querySelectorAll('#panel .cband-seg').length,
      cur: document.querySelector('#panel .cband-seg[aria-current="true"] .cband-t')?.textContent, focus: /** @type {HTMLElement} */ (document.activeElement)?.dataset.focus,
      add: !!document.querySelector('#panel .add-chords'), small: [...document.querySelectorAll('#panel .cband-seg, #panel .cband-in, #panel .cband-move')].filter((e) => e.getBoundingClientRect().height < 43.5).length,
      field: document.querySelector('#panel .cband-in')?.getAttribute('enterkeyhint'),
    }));
    check('34: telefon: Přidat akordy otevře sekci „Akordy – ťukni na slabiku“ s první slabikou vybranou, ovládání aspoň 44 px',
      add.head === 'Akordy – ťukni na slabiku' && add.segs === 8 && add.cur === 'Když' && add.focus === 'cband:' + l1 + ':0' && !add.add && add.small === 0 && add.field === 'next', JSON.stringify(add));
    await tap('#panel .cband-in');
    await p.keyboard.type('am');
    await p.keyboard.press('Enter');
    await p.waitForTimeout(120);
    check('34: telefon: pole + Enter uloží Am a vybere další slabiku', (await kOf(p, l1)) === '0Am' && (await p.evaluate(() => document.querySelector('#panel .cband-seg[aria-current="true"] .cband-t')?.textContent)) === 'Pra');
    await tap('#panel .cband-chip');
    const chip = await p.evaluate(() => [...document.querySelectorAll('#panel .cband-chip')].map((c) => c.textContent).join(' '));
    check('34: telefon: čip Am uloží akord a výběr jde na další slabiku', (await kOf(p, l1)) === '0Am 5Am' && chip === 'Am' &&
      (await p.evaluate(() => document.querySelector('#panel .cband-seg[aria-current="true"] .cband-t')?.textContent)) === 'ha');
    await tap('#panel .cband-seg[aria-label^="když"]');
    const blockedMove = await p.evaluate(() => /** @type {HTMLButtonElement} */ (document.querySelector('#panel .cband-move[aria-label="Posunout akord doprava"]')).disabled);
    check('34: telefon: ▶ nejde na slabiku, která akord má (přes jiný akord nepřeskočí)', blockedMove);
    await tap('#panel .cband-seg[aria-label^="pra"]');
    await tap('#panel .cband-move[aria-label="Posunout akord doprava"]');
    check('34: telefon: ▶ posune akord o slabiku (Pra → ha), výběr jde s ním', (await kOf(p, l1)) === '0Am 8Am' &&
      (await p.evaluate(() => document.querySelector('#panel .cband-seg[aria-current="true"] .cband-t')?.textContent)) === 'ha');
    await tap('#panel .cband-del');
    check('34: telefon: Smazat smaže akord vybrané slabiky', (await kOf(p, l1)) === '0Am', await kOf(p, l1));
    await tap('#panel .cband-seg[aria-label^="spí"]');
    await tap('#panel .cband-in');
    await p.keyboard.type('C');
    await tap('#panel .cband-seg[aria-label^="a,"]');
    await p.waitForTimeout(450);
    check('34: telefon: napsaný akord se uloží i ťuknutím na jinou slabiku (výběr se přesune, nic se nezahodí)', (await kOf(p, l1)) === '0Am 11C' &&
      (await p.evaluate(() => document.querySelector('#panel .cband-seg[aria-current="true"] .cband-t')?.textContent)) === 'a', await kOf(p, l1));
    await shot(p, 'ci03-pas-390');
    // Ťuknutí na štítek v Psaní bublinu neotevře.
    await p.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('.sheet-close'))?.click());
    await p.waitForTimeout(150);
    const lab = await p.$(`${lineSel(l1)} .stress-layer .ch`);
    const lb = lab && (await lab.boundingBox());
    if (lb) await p.touchscreen.tap(lb.x + lb.width / 2, lb.y + lb.height / 2);
    await p.waitForTimeout(150);
    check('34: telefon: ťuknutí na štítek v Psaní bublinu neotevře', !!lb && !(await p.$('.chord-ed')));
    const hs = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    check('34: telefon: zápis bez vodorovného posuvu', !hs);
    // Blokace v pásu při capu (capo z nabídky Akordy, nabídku zavře další ťuknutí na tlačítko).
    await tap('#chords');
    await p.selectOption('.chord-pop .cp-capo', '2');
    await tap('#chords');
    await tap(`${lineSel(l1)} .more`);
    await waitFor(p, `!!document.querySelector('#panel .cband')`);
    const blk = await p.evaluate(() => ({ text: document.querySelector('#panel .chord-block')?.textContent || '', field: !!document.querySelector('#panel .cband-in') }));
    check('34: telefon: při capu pás bez pole, hláška „(capo 2)“ s Vrátit tóninu', /\(capo 2\)/.test(blk.text) && /Vrátit tóninu/.test(blk.text) && !blk.field, JSON.stringify(blk));
    await tap('#panel .chord-unblock');
    check('34: telefon: Vrátit tóninu vrátí pole do pásu', await p.evaluate(() => !document.querySelector('#panel .chord-block')));
    check('34: telefon: zápis bez chyb v konzoli', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
};
