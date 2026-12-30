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
  /** Panel Píseň klikem na tlačítko Píseň v hlavičce. @param {any} p */
  const openSongPanel = async (p) => {
    if ((await p.getAttribute('#song-btn', 'aria-expanded')) !== 'true') await p.click('#song-btn');
    await waitFor(p, `!!document.querySelector('#panel .sp-write')`);
  };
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
      // Poslední položka panelu kromě nebezpečné akce „Smazat řádek“ (ta je vždy úplně dole).
      last: (() => { const a = document.querySelector('#panel .add-chords'); const n = a?.nextElementSibling;
        return !!a && (!n || (n.classList.contains('del-line') && !n.nextElementSibling)); })(),
      band: document.querySelectorAll('.cband, .chord-head').length,
      layer: document.querySelectorAll('#editor .stress-layer, .chord-ed').length,
    }));
    check('34: zápis: sólo píseň bez akordů – v panelu Řádek jen „Přidat akordy“ (poslední před Smazat řádek), žádná sekce, vrstva ani bublina',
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
    const bStart = await bubble(p);
    check('34: zápis: Alt+← z prvního písmene posune akord na začátek řádku (−1)', (await kOf(p, l1)) === '-1Am 7G 15C' && bStart.cap === 'Akord na začátku řádku', JSON.stringify(bStart));
    await p.keyboard.press('Alt+ArrowLeft');
    check('34: zápis: Alt+← na začátku řádku dál nic neposune', (await kOf(p, l1)) === '-1Am 7G 15C');
    await p.keyboard.press('Alt+ArrowRight');
    check('34: zápis: Alt+→ ze začátku řádku zpět na první písmeno', (await kOf(p, l1)) === '0Am 7G 15C');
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
    check('34: zápis: nerozpoznaný zápis – upozornění pod polem, uložit jde', unk.warn === 'Tento zápis neznám: N.C. – uloží se, jak je, a transpozice ho nezmění.', JSON.stringify(unk));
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
    const bEnd = await bubble(p);
    check('34: zápis: Tab na posledním slově uloží a jde na konec řádku, fis uloženo jako Fis', / 8Fis$/.test(await kOf(p, l3)) && bEnd.open && bEnd.cap === 'Akord na konci řádku', JSON.stringify(bEnd));
    await p.keyboard.press('Tab');
    await waitFor(p, `!document.querySelector('.chord-ed')`);
    check('34: zápis: Tab na konci řádku zavře, fokus do řádku', / 8Fis$/.test(await kOf(p, l3)) && (await bubble(p)).focus === 'line:' + l3, await kOf(p, l3));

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
      first: document.querySelector('#panel .cband-seg[data-kind="syl"]')?.getAttribute('aria-label'),
      edges: [...document.querySelectorAll('#panel .cband-seg.edge')].map((e) => e.getAttribute('aria-label')),
      add: !!document.querySelector('#panel .add-chords'),
    }));
    check('34: zápis: sekce AKORDY v panelu (nadpis, věta, skupina „Akordy – slabiky řádku 1“, jeden tab stop, popisek segmentu s akordem), bez Přidat akordy',
      sec.head === 'Akordy' && sec.hint && sec.group === 'Akordy – slabiky řádku 1' && sec.tabbable === 1 && sec.first === 'když, akord a moll' && !sec.add &&
      sec.edges.join('|') === 'Akord na začátku řádku, před slovem Když, bez akordu|Akord na konci řádku, bez akordu', JSON.stringify(sec));
    await p.focus('#panel .cband-seg[tabindex="0"]');
    await p.keyboard.press('ArrowRight');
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
      field[0] === true && field[1] === 'Akord nad slabikou ha, slovo Praha' && /\b8D\b/.test(await kOf(p, l1)) &&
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
    await openSongPanel(p);
    await p.click('#panel .cp-plus');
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
    check('34: zápis: Vrátit tóninu vynuluje transpozici', !(await p.textContent('#song-btn'))?.includes('+1'));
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
      add.head === 'Akordy – ťukni na slabiku' && add.segs === 10 && add.cur === 'Když' && add.focus === 'cband:' + l1 + ':1' && !add.add && add.small === 0 && add.field === 'next', JSON.stringify(add));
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
    const touchFocus = await p.evaluate(() => /** @type {HTMLElement} */ (document.activeElement)?.dataset.focus);
    check('34: telefon: ťuknutí na slabiku nechá fokus na segmentu (bez klávesnice)', touchFocus === 'cband:' + l1 + ':1', String(touchFocus));
    // ▶ z „když“ jde do mezery před „Praha“ (místo mezi slovy), přes akord na „Pra“ nepřeskočí; ◀ zpět.
    await tap('#panel .cband-move[aria-label="Posunout akord doprava"]');
    const toGap = await kOf(p, l1);
    const gapBlocked = await p.evaluate(() => /** @type {HTMLButtonElement} */ (document.querySelector('#panel .cband-move[aria-label="Posunout akord doprava"]')).disabled);
    await tap('#panel .cband-move[aria-label="Posunout akord doleva"]');
    check('34: telefon: ▶ posune akord do mezery před další slovo, dál přes akord na „Pra“ nejde, ◀ ho vrátí',
      toGap === '4Am 5Am' && gapBlocked && (await kOf(p, l1)) === '0Am 5Am', JSON.stringify({ toGap, gapBlocked, k: await kOf(p, l1) }));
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
    // Blokace v pásu při capu (capo z listu Píseň, list zavře další ťuknutí na tlačítko Píseň).
    await tap('#song-btn');
    await waitFor(p, `!!document.querySelector('#panel .cp-capo')`);
    await p.selectOption('#panel .cp-capo', '2');
    await tap('#song-btn');
    await tap(`${lineSel(l1)} .more`);
    await waitFor(p, `!!document.querySelector('#panel .cband')`);
    const blk = await p.evaluate(() => ({ text: document.querySelector('#panel .chord-block')?.textContent || '', field: !!document.querySelector('#panel .cband-in') }));
    check('34: telefon: při capu pás bez pole, hláška „(capo 2)“ s Vrátit tóninu', /\(capo 2\)/.test(blk.text) && /Vrátit tóninu/.test(blk.text) && !blk.field, JSON.stringify(blk));
    await tap('#panel .chord-unblock');
    check('34: telefon: Vrátit tóninu vrátí pole do pásu', await p.evaluate(() => !document.querySelector('#panel .chord-block')));
    check('34: telefon: zápis bez chyb v konzoli', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---------- opravy po kontrole: 1280, světlý (myš, klávesnice) ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const { page: p, errors } = await open(ctx, fileUrl);
    await p.waitForSelector('.line .text');
    const filler = Array.from({ length: 30 }, (_, i) => 'výplň ' + (i + 1));
    const ids = await p.evaluate((lines) => {
      const D = /** @type {any} */ (globalThis).lyriconDebug;
      const old = D.song().p.map((/** @type {any} */ x) => x.i);
      D.act({ type: 'insertParts', index: 0, parts: [{ t: 'Sloka 1', lines }] });
      for (const pid of old) D.act({ type: 'deletePart', part: pid });
      if (D.song().n) D.act({ type: 'setSongNote', n: '' });
      const r = D.song().p[0].r;
      const s = D.song();
      // Řádek „ab“ s čekajícími akordy za koncem textu (krok A: po spojení řádků).
      D.act({ type: 'setChords', variant: s.r[r[2]].m, k: [[0, 'Am'], [4, 'G'], [6, 'C']] });
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      return r;
    }, ['Když Praha spí a Eva jde', 'domů přes most', 'ab', '+Praha spí', 'Pra+ha', ...filler]);
    const [l1, l2, l3, l4, l5] = ids;
    const focusInfo = () => p.evaluate(() => {
      const a = document.activeElement;
      return a instanceof HTMLElement ? { key: a.dataset.focus || a.className || a.tagName, caret: a instanceof HTMLTextAreaElement || a instanceof HTMLInputElement ? a.selectionStart : null, sel: a instanceof HTMLInputElement ? a.selectionEnd === a.value.length && a.selectionStart === 0 : null } : null;
    });
    /** Tab (opravdové stisky), dokud fokus nedojde na prvek podle selektoru. @param {string} sel */
    const tabTo = async (sel) => {
      for (let i = 0; i < 80; i++) {
        if (await p.evaluate((sel) => !!document.activeElement?.matches(sel), sel)) return true;
        await p.keyboard.press('Tab');
      }
      return false;
    };
    const clickEl = async (/** @type {string} */ sel) => {
      const el = await p.$(sel);
      const bb = el && (await el.boundingBox());
      if (!bb) throw new Error('nenalezeno ' + sel);
      await p.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
    };

    // Akordy za koncem textu (starší data: G na 4 a C na 6 u textu „ab“) jsou jedno místo konce řádku:
    // klik otevře úpravu celého místa, přepsání ho nahradí, prázdné pole smaže.
    await p.click(`${lineSel(l3)} .text`);
    await clickEl(`${lineSel(l3)} .stress-layer .ch[data-pos="4"]`);
    await waitFor(p, `!!document.querySelector('.chord-ed')`);
    const pend = await bubble(p);
    const pendEd = await p.evaluate((sel) => [...document.querySelectorAll(sel + ' .stress-layer .ch.ed')].map((e) => (e.textContent || '').replace(/\s+/g, ' ')).join(' '), lineSel(l3));
    check('34: oprava: klik na akordy za koncem textu otevře úpravu konce řádku (pole „G,C“ označené, rámeček na štítku)',
      pend.open && pend.value === 'G,C' && pend.selected && pend.cap === 'Akordy na konci řádku' && pendEd === 'G C', JSON.stringify({ pend, pendEd }));
    await p.keyboard.type('D');
    await p.keyboard.press('Enter');
    await waitFor(p, `!document.querySelector('.chord-ed')`);
    check('34: oprava: přepsání konce řádku ho nahradí (D na konci, žádný akord navíc)', (await kOf(p, l3)) === '0Am 2D', await kOf(p, l3));
    await clickEl(`${lineSel(l3)} .stress-layer .ch[data-pos="2"]`);
    await waitFor(p, `!!document.querySelector('.chord-ed')`);
    const pend2 = (await bubble(p)).value;
    await p.keyboard.press('Backspace');
    await p.keyboard.press('Enter');
    await waitFor(p, `!document.querySelector('.chord-ed')`);
    check('34: oprava: prázdné pole na konci řádku akordy konce smaže', pend2 === 'D' && (await kOf(p, l3)) === '0Am', JSON.stringify({ pend2, k: await kOf(p, l3) }));

    // Klávesy, které bublina neobsluhuje, jdou zkratkám aplikace (Alt+U = úložiště).
    await p.click(`${lineSel(l2)} .text`);
    await p.keyboard.press('Home');
    await p.keyboard.press('Alt+KeyK');
    await waitFor(p, `!!document.querySelector('.chord-ed')`);
    await p.keyboard.type('E');
    await p.keyboard.press('Alt+KeyU');
    await p.waitForTimeout(150);
    const altU = await p.evaluate(() => !!document.querySelector('dialog[open]'));
    check('34: oprava: zkratka aplikace z bubliny funguje (Alt+U otevře úložiště, napsaný akord se uloží)', altU && (await kOf(p, l2)) === '0E', JSON.stringify({ altU, k: await kOf(p, l2) }));
    await p.keyboard.press('Escape');
    await p.waitForTimeout(100);

    // Klik z otevřené bubliny na tlačítko v panelu se neztratí.
    await p.click(`${lineSel(l1)} .text`);
    await p.keyboard.press('Home');
    await p.keyboard.press('Alt+KeyK');
    await waitFor(p, `!!document.querySelector('.chord-ed')`);
    await p.keyboard.type('Am');
    await clickEl('#panel .mark-more');
    await p.waitForTimeout(500);
    const markedB = await p.evaluate(() => document.querySelectorAll('#editor .line.marked').length);
    check('34: oprava: rozepsaný akord v bublině + klik na „Vybrat více řádků“ → akord uložen a řádek označený',
      markedB === 1 && (await kOf(p, l1)) === '0Am', JSON.stringify({ markedB, k: await kOf(p, l1) }));
    await p.keyboard.press('Escape');
    await p.waitForTimeout(100);

    // Pás: klik myší na slabiku dá fokus do pole (označený obsah); rozepsané + klik na Vybrat více řádků.
    await p.click(`${lineSel(l1)} .text`);
    await waitFor(p, `!!document.querySelector('#panel .cband-seg')`);
    await clickEl('#panel .cband-seg[aria-label^="pra"]');
    await p.waitForTimeout(100);
    const mouseSeg = await focusInfo();
    check('34: oprava: klik myší na slabiku pásu dá fokus do pole akordu', !!mouseSeg && mouseSeg.key === 'cband-in:' + l1, JSON.stringify(mouseSeg));
    await clickEl('#panel .cband-seg[aria-label^="když"]');
    await p.waitForTimeout(100);
    const mouseSeg2 = await focusInfo();
    check('34: oprava: klik myší na slabiku s akordem – pole s označeným akordem', !!mouseSeg2 && mouseSeg2.key === 'cband-in:' + l1 && mouseSeg2.sel === true, JSON.stringify(mouseSeg2));
    await clickEl('#panel .cband-seg[aria-label^="pra"]');
    await p.waitForTimeout(100);
    await p.keyboard.type('d');
    await p.keyboard.press('Enter');
    check('34: oprava: oznámení z pásu má slovo tak, jak je v textu („Akord D nad Praha.“)', (await live(p)) === 'Akord D nad Praha.', await live(p));
    await clickEl('#panel .cband-seg[aria-label^="spí"]');
    await p.waitForTimeout(100);
    await p.keyboard.type('G');
    await clickEl('#panel .mark-more');
    await p.waitForTimeout(500);
    const markedP = await p.evaluate(() => document.querySelectorAll('#editor .line.marked').length);
    check('34: oprava: rozepsaný akord v poli pásu + klik na „Vybrat více řádků“ → akord uložen a řádek označený',
      markedP === 1 && (await kOf(p, l1)) === '0Am 5D 11G', JSON.stringify({ markedP, k: await kOf(p, l1) }));
    await p.keyboard.press('Escape');
    await p.waitForTimeout(100);

    // Upozornění pod polem: živá oblast zůstává vykreslená, mění se jen text.
    await p.click(`${lineSel(l2)} .text`);
    await p.keyboard.press('End');
    await p.keyboard.press('Alt+KeyK');
    await waitFor(p, `!!document.querySelector('.chord-ed')`);
    const warnState = () => p.evaluate(() => [...document.querySelectorAll('.chord-ed .ce-warn, #panel .ce-warn')].map((w) => getComputedStyle(w).display + ':' + w.textContent));
    const w0 = await warnState();
    await p.keyboard.type('x2');
    const w1 = await warnState();
    await p.keyboard.press('Escape');
    await waitFor(p, `!document.querySelector('.chord-ed')`);
    check('34: oprava: upozornění bubliny je vykreslené i prázdné (živá oblast), text se jen změní',
      w0.length === 1 && w0[0] === 'block:' && w1[0] === 'block:Tento zápis neznám: x2 – uloží se, jak je, a transpozice ho nezmění.', JSON.stringify({ w0, w1 }));
    await clickEl('#panel .cband-seg[aria-label^="most"]');
    await p.waitForTimeout(100);
    const wb0 = await warnState();
    await p.keyboard.type('x2');
    const wb1 = await warnState();
    await p.keyboard.press('Control+KeyA');
    await p.keyboard.press('Backspace');
    check('34: oprava: upozornění pod polem pásu je vykreslené i prázdné, text se jen změní',
      wb0.length === 1 && wb0[0] === 'block:' && /^block:Tento zápis neznám/.test(wb1[0] || ''), JSON.stringify({ wb0, wb1 }));

    // Značka důrazu „+“: bublina i pás píšou na totéž písmeno, akord na „+“ patří k písmenu za ní.
    await p.evaluate(() => /** @type {any} */ (globalThis).lyriconDebug.act({ type: 'setStressMode', on: true }));
    await p.click(`${lineSel(l4)} .text`);
    await p.keyboard.press('Home');
    await p.keyboard.press('Alt+KeyK');
    await waitFor(p, `!!document.querySelector('.chord-ed')`);
    await p.keyboard.type('G');
    await p.keyboard.press('Enter');
    await waitFor(p, `!document.querySelector('.chord-ed')`);
    const plusK = await kOf(p, l4);
    await p.keyboard.press('Home');
    await p.keyboard.press('ArrowRight');
    await p.keyboard.press('Alt+KeyK');
    await waitFor(p, `!!document.querySelector('.chord-ed')`);
    const plusB = await bubble(p);
    await p.keyboard.press('Escape');
    const plusBand = await p.evaluate(() => document.querySelector('#panel .cband-seg[data-kind="syl"]')?.getAttribute('aria-label'));
    check('34: oprava: důraz „+“ – Alt+K před „+“ zapíše akord na písmeno za ním (jako pás), na písmenu je pak předvyplněný',
      plusK === '1G' && plusB.value === 'G' && plusBand === 'pra, slovo praha, akord G', JSON.stringify({ plusK, plusB, plusBand }));
    await p.evaluate((lid) => {
      const D = /** @type {any} */ (globalThis).lyriconDebug;
      const s = D.song();
      D.act({ type: 'setChords', variant: s.r[lid].m, k: [[3, 'Am']] });
    }, l5);
    await p.click(`${lineSel(l5)} .text`);
    await p.keyboard.press('End');
    for (let i = 0; i < 2; i++) await p.keyboard.press('ArrowLeft');
    await p.keyboard.press('Alt+KeyK');
    await waitFor(p, `!!document.querySelector('.chord-ed')`);
    const plusOld = (await bubble(p)).value;
    await p.keyboard.type('D');
    await p.keyboard.press('Enter');
    await waitFor(p, `!document.querySelector('.chord-ed')`);
    check('34: oprava: akord uložený na „+“ se v bublině upraví na místě – nevzniknou dva akordy na jednom písmenu',
      plusOld === 'Am' && (await kOf(p, l5)) === '3D', JSON.stringify({ plusOld, k: await kOf(p, l5) }));
    await p.evaluate(() => /** @type {any} */ (globalThis).lyriconDebug.act({ type: 'setStressMode', on: false }));

    // Bublina nepřekryje hlavičku: řádek kousek pod hlavičkou → bublina pod řádek.
    const headGeo = async (/** @type {number} */ y) => {
      await p.evaluate(([sel, y]) => {
        const row = document.querySelector(String(sel));
        if (row) window.scrollBy(0, row.getBoundingClientRect().top - Number(y));
      }, [lineSel(l2), y]);
      await p.click(`${lineSel(l2)} .text`);
      await p.keyboard.press('Home');
      await p.keyboard.press('Alt+KeyK');
      await waitFor(p, `!!document.querySelector('.chord-ed')`);
      const g = await p.evaluate((sel) => {
        const ed = document.querySelector('.chord-ed')?.getBoundingClientRect();
        const head = document.querySelector('header.top')?.getBoundingClientRect();
        const row = document.querySelector(sel)?.getBoundingClientRect();
        return ed && head && row ? { top: Math.round(ed.top), bottom: Math.round(ed.bottom), head: Math.round(head.bottom), rowTop: Math.round(row.top), rowBottom: Math.round(row.bottom) } : null;
      }, lineSel(l2));
      await p.keyboard.press('Escape');
      await waitFor(p, `!document.querySelector('.chord-ed')`);
      return g;
    };
    const g150 = await headGeo(150);
    const g400 = await headGeo(400);
    check('34: oprava: řádek 150 px od horního okraje – bublina nepřekryje hlavičku (dá se pod řádek)',
      !!g150 && g150.top >= g150.head + 8 && g150.top >= g150.rowTop, JSON.stringify(g150));
    check('34: oprava: řádek níž – bublina dál nad řádkem', !!g400 && g400.bottom <= g400.rowTop, JSON.stringify(g400));
    await p.evaluate(() => window.scrollTo(0, 0));

    // Transpozice: pás ukazuje akordy jako vrstva, bez věty o klikání; Vrátit tóninu vrátí fokus.
    await openSongPanel(p);
    await p.click('#panel .cp-plus');
    await p.click('#panel .cp-plus');
    await p.keyboard.press('Escape');
    await p.click(`${lineSel(l1)} .text`);
    await waitFor(p, `!!document.querySelector('#panel .chord-block')`);
    const tr = await p.evaluate(() => ({
      ch: [...document.querySelectorAll('#panel .cband-seg.has .cband-ch')].map((e) => e.textContent).join(' '),
      label: document.querySelector('#panel .cband-seg[data-kind="syl"]')?.getAttribute('aria-label'),
      hint: [...document.querySelectorAll('#panel .hint')].some((x) => x.textContent === 'Klikni na slabiku nebo použij Alt+K v řádku.'),
    }));
    check('34: oprava: při transpozici pás ukazuje akordy jako řádek (Hm E A) i ve výslovnosti, věta „Klikni na slabiku…“ chybí',
      tr.ch === 'Hm E A' && tr.label === 'když, akord h moll' && !tr.hint, JSON.stringify(tr));
    // Vrátit tóninu v panelu klávesnicí → fokus na segment pásu (Tab cestou vybere jiný řádek, panel ukazuje ten).
    check('34: oprava: Tabem na „Vrátit tóninu“ v panelu', await tabTo('#panel .chord-unblock'));
    await p.keyboard.press('Enter');
    await p.waitForTimeout(100);
    const fPanel = await focusInfo();
    check('34: oprava: Vrátit tóninu v panelu (Enter) → fokus na segment pásu, ne body',
      !!fPanel && /^cband:[^:]+:\d+$/.test(String(fPanel.key)) && !(await p.$('#panel .chord-block')), JSON.stringify(fPanel));
    await p.keyboard.press('Enter');
    await p.keyboard.press('Tab');
    const afterPanel = await focusInfo();
    check('34: oprava: po Vrátit tóninu Enter vybere slabiku a Tab jde do pole', !!fPanel && !!afterPanel && afterPanel.key === 'cband-in:' + String(fPanel.key).split(':')[1], JSON.stringify(afterPanel));
    // Toast po zablokovaném Alt+K: Vrátit tóninu → fokus zpět do řádku na kurzor, Alt+K hned otevře bublinu.
    await openSongPanel(p);
    await p.click('#panel .cp-plus');
    await p.keyboard.press('Escape');
    await p.click(`${lineSel(l2)} .text`);
    await p.keyboard.press('Home');
    await p.keyboard.press('ArrowRight');
    await p.keyboard.press('Alt+KeyK');
    await p.waitForTimeout(150);
    check('34: oprava: Tabem na „Vrátit tóninu“ v toastu', await tabTo('#toast button'));
    await p.keyboard.press('Enter');
    await p.waitForTimeout(100);
    const fToast = await focusInfo();
    await p.keyboard.press('Alt+KeyK');
    await p.waitForTimeout(150);
    const reopened = await bubble(p);
    check('34: oprava: Vrátit tóninu v toastu → fokus zpět do řádku na kurzor, Alt+K hned otevře bublinu',
      !!fToast && fToast.key === 'line:' + l2 && fToast.caret === 1 && reopened.open, JSON.stringify({ fToast, reopened }));
    await p.keyboard.press('Escape');
    // Blokaci spustil segment pásu (klik myší) → Vrátit tóninu v toastu vrátí fokus na segment.
    await openSongPanel(p);
    await p.click('#panel .cp-plus');
    await p.keyboard.press('Escape');
    await p.click(`${lineSel(l1)} .text`);
    await waitFor(p, `!!document.querySelector('#panel .cband-seg')`);
    await clickEl('#panel .cband-seg[aria-label^="spí"]');
    await p.waitForTimeout(150);
    await clickEl('#toast button');
    await p.waitForTimeout(100);
    const fSeg = await focusInfo();
    check('34: oprava: blokaci spustil segment pásu → Vrátit tóninu v toastu dá fokus zpět na segment',
      !!fSeg && String(fSeg.key).startsWith('cband:' + l1 + ':'), JSON.stringify(fSeg));

    // Forced-colors: segmenty pásu mají hranici (vypadají jako tlačítka).
    await p.emulateMedia({ forcedColors: 'active' });
    await p.click(`${lineSel(l1)} .text`);
    await waitFor(p, `!!document.querySelector('#panel .cband-seg')`);
    const fc = await p.evaluate(() => [...document.querySelectorAll('#panel .cband-seg')].every((e) => {
      const want = e.classList.contains('edge') ? 'dashed' : 'solid';
      return getComputedStyle(e).borderTopStyle === want && getComputedStyle(e).borderLeftStyle === want;
    }));
    check('34: oprava: forced-colors – každý segment pásu má hranici (začátek a konec čárkovanou)', fc);
    await p.emulateMedia({ forcedColors: 'none' });
    check('34: oprava: počítač bez chyb v konzoli', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
};
