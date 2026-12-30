// Smoke 39 – polohy akordů (před slovem, mezi slovy, za koncem řádku), sledy akordů na jednom místě
// a lomené akordy. Kontroly: Alt+K a Shift+Tab na začátek řádku (G,D), mezera mezi slovy (E), sled
// C,G,Am nad slovem, Mezera za posledním slovem na konec řádku (E7,Am) a akordy zůstanou za textem
// i po připsání slova, lomený akord D/H a sled D/H,G při transpozici +2, Backspace na mezeře s akordem
// + Ctrl+Z, TXT, klik myší na akord uvnitř sledu. Telefon 390 tmavý s dotykem: segmenty začátek/konec
// (44 px), čip na začátek, + Další akord na stejné místo, ◀ do mezery před slovem, bez vodorovného
// posuvu. Akord za koncem řádku ve Čtení a ve zpěvníku ve stejné výšce jako akord na písmenu (1280 i 390).
// Snímky 1280 světlý, 390 tmavý, forced-colors 1280.
'use strict';
const fs = require('node:fs');

const LINES = ['Když Praha spí', 'domů přes most'];

/** @param {any} page */
async function setup(page) {
  await page.waitForSelector('.line .text');
  return page.evaluate((lines) => {
    const D = /** @type {any} */ (globalThis).lyriconDebug;
    const old = D.song().p.map((/** @type {any} */ p) => p.i);
    D.act({ type: 'insertParts', index: 0, parts: [{ t: 'Sloka 1', lines }] });
    for (const pid of old) D.act({ type: 'deletePart', part: pid });
    if (D.song().n) D.act({ type: 'setSongNote', n: '' });
    D.act({ type: 'setTitle', t: 'Polohy akordů' });
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    return D.song().p[0].r;
  }, LINES);
}

/** Akordy používané varianty řádku jako text „-1G 0Am“. @param {any} page @param {string} lid */
const kOf = (page, lid) => page.evaluate((lid) => {
  const s = /** @type {any} */ (globalThis).lyriconDebug.song();
  const k = s.a[s.r[lid].m].k || [];
  return k.map((/** @type {[number, string]} */ c) => c[0] + c[1]).join(' ');
}, lid);

/** Text používané varianty řádku. @param {any} page @param {string} lid */
const xOf = (page, lid) => page.evaluate((lid) => {
  const s = /** @type {any} */ (globalThis).lyriconDebug.song();
  return s.a[s.r[lid].m].x;
}, lid);

/** Stav bubliny. @param {any} page */
const bubble = (page) => page.evaluate(() => {
  const el = document.querySelector('.chord-ed');
  const input = /** @type {HTMLInputElement | null} */ (el && el.querySelector('.ce-in'));
  const a = document.activeElement;
  return el && input ? {
    open: true, value: input.value, cap: el.querySelector('.ce-cap')?.textContent || '', label: input.getAttribute('aria-label') || '',
    hint: el.textContent || '', inInput: a === input,
    selected: input.selectionStart === 0 && input.selectionEnd === input.value.length,
  } : { open: false };
});

/** Text v #live po oznámení. @param {any} page */
const live = async (page) => {
  await page.waitForTimeout(120);
  return page.evaluate(() => document.getElementById('live')?.textContent || '');
};

/** Kurzor v řádku na pozici `at` a Alt+K. @param {any} page @param {string} lid @param {number} at */
async function altK(page, lid, at, waitFor) {
  await page.click(`#editor [data-line="${lid}"] .text`);
  await page.evaluate(({ lid, at }) => {
    const ta = /** @type {HTMLTextAreaElement} */ (document.querySelector(`#editor [data-line="${lid}"] textarea`));
    ta.focus();
    ta.setSelectionRange(at, at);
  }, { lid, at });
  await page.keyboard.press('Alt+KeyK');
  await waitFor(page, `!!document.querySelector('.chord-ed')`);
}

/**
 * Stopky míst v poli řádku: u začátku vzdálenost pravé hrany stopky od levé hrany prvního písmene (0–2 px),
 * u mezery, jestli střed stopky leží v mezeře. Stopka je ::after kotvy (poloha z vypočteného stylu).
 * @param {any} page @param {string} sel
 */
const stemsIn = (page, sel) => page.evaluate((sel) => {
  const out = [];
  for (const at of document.querySelectorAll(sel + ' .stress-layer .ch-at.ch-has.ch-start, ' + sel + ' .stress-layer .ch-at.ch-has.ch-sp')) {
    const a = at.getBoundingClientRect();
    const st = getComputedStyle(at, '::after');
    const left = a.left + parseFloat(st.left);
    const right = left + parseFloat(st.width);
    const label = /** @type {HTMLElement | null} */ (at.querySelector('.ch'));
    const moved = !!label && (!!label.style.marginLeft || !!label.style.translate);
    if (at.classList.contains('ch-start')) {
      // první znak textu za kotvou
      const walker = document.createTreeWalker(/** @type {Node} */ (at.parentNode), NodeFilter.SHOW_TEXT);
      /** @type {Node | null} */
      let n = null;
      let past = false;
      while ((n = walker.nextNode())) {
        if (!past) { if (!at.contains(n)) past = !!(at.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING); }
        if (past && n.textContent && !(n.parentElement && n.parentElement.closest('.ch')) && n.textContent !== '\u2060') break;
      }
      const r = document.createRange();
      if (n) { r.setStart(n, 0); r.setEnd(n, 1); }
      const c = r.getBoundingClientRect();
      out.push({ kind: 'start', d: Math.round((c.left - right) * 10) / 10, moved, shown: st.content !== 'none' && st.content !== 'normal' });
    } else {
      const mid = (left + right) / 2;
      out.push({ kind: 'space', inside: mid >= a.left && mid <= a.right, moved, shown: st.content !== 'none' && st.content !== 'normal' });
    }
  }
  return out;
}, sel);

/**
 * Mezery mezi štítky dvou míst ve stejném vizuálním řádku pole a největší mezera mezi akordy uvnitř
 * sekvence (px).
 * @param {any} page @param {string} sel
 */
const gapsIn = (page, sel) => page.evaluate((sel) => {
  const labels = [...document.querySelectorAll(sel + ' .stress-layer .ch')].map((e) => e.getBoundingClientRect()).sort((a, b) => a.top - b.top || a.left - b.left);
  const between = [];
  for (let i = 1; i < labels.length; i++) if (Math.abs(labels[i].top - labels[i - 1].top) < 2) between.push(labels[i].left - labels[i - 1].right);
  let inner = 0;
  for (const seq of document.querySelectorAll(sel + ' .stress-layer .ch.seq')) {
    const q = [...seq.querySelectorAll('.chq')].map((e) => e.getBoundingClientRect());
    for (let i = 1; i < q.length; i++) inner = Math.max(inner, q[i].left - q[i - 1].right);
  }
  return { between: between.map((x) => Math.round(x * 10) / 10), inner: Math.round(inner * 10) / 10 };
}, sel);

/**
 * Svislá poloha akordů ve Čtení (nebo náhledu zpěvníku) v řádku s textem `text`: top a účaří štítku (.c)
 * u akordu na písmenu a u akordu za koncem řádku (sloupec bez textu). Účaří = horní hrana prázdného
 * inline-block vloženého na chvíli do štítku.
 * @param {any} page @param {string} root @param {string} text
 */
const endHeight = (page, root, text) => page.evaluate(({ root, text }) => {
  const line = [...document.querySelectorAll(root + ' .ch-line')].find((e) => (e.textContent || '').includes(text));
  if (!line) return null;
  const m = (/** @type {Element} */ cs) => {
    const c = /** @type {HTMLElement} */ (cs.querySelector('.c'));
    const probe = document.createElement('span');
    probe.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
    c.append(probe);
    const base = probe.getBoundingClientRect().top;
    probe.remove();
    return { chord: (c.textContent || '').trim(), top: Math.round(c.getBoundingClientRect().top * 10) / 10, base: Math.round(base * 10) / 10 };
  };
  const cols = [...line.querySelectorAll('.cs')];
  const end = cols.find((cs) => (cs.querySelector('.t')?.textContent || '') === '');
  const letter = cols.find((cs) => (cs.querySelector('.t')?.textContent || '').trim() !== '');
  return end && letter ? { letter: m(letter), end: m(end) } : null;
}, { root, text });

/**
 * Akord za koncem řádku ve Čtení a ve zpěvníku ve stejné výšce jako akord na písmenu (top i účaří štítku).
 * Řádek `lid` dostane akordy G na „domů“ a E7 za koncem; na konci se vrátí Psaní.
 * @param {any} page @param {string} lid @param {any} t @param {string} w
 */
async function endChordSameHeight(page, lid, t, w) {
  const { check, waitFor } = t;
  await page.evaluate((lid) => {
    const D = /** @type {any} */ (globalThis).lyriconDebug;
    const v = D.song().r[lid].m;
    D.act({ type: 'setChords', variant: v, k: [[0, 'G'], [D.song().a[v].x.length, 'E7']] });
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }, lid);
  await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('.top button[data-view="r"], button[data-view="r"]')).click());
  await waitFor(page, `!document.getElementById('reader').classList.contains('hidden')`);
  const same = (/** @type {any} */ r) => !!r && r.end.chord === 'E7' && Math.abs(r.end.top - r.letter.top) < 0.5 && Math.abs(r.end.base - r.letter.base) < 0.5;
  const rd = await endHeight(page, '#reader', 'domů přes most');
  check(`39: Čtení ${w}: akord za koncem řádku ve stejné výšce jako akord na písmenu (top i účaří)`, same(rd), JSON.stringify(rd));
  await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('#reader [data-focus="reader-book"]')).click());
  await waitFor(page, `(() => { const d = document.querySelector('.sb-screen[open] .sb-doc'); return !!d && d.querySelectorAll('.sb-song').length > 0 && document.querySelector('.sb-progress').textContent === ''; })()`);
  const sb = await endHeight(page, '.sb-screen .sb-doc', 'domů přes most');
  check(`39: zpěvník ${w}: akord za koncem řádku ve stejné výšce jako akord na písmenu (top i účaří)`, same(sb), JSON.stringify(sb));
  await page.keyboard.press('Escape');
  await waitFor(page, `!document.querySelector('.sb-screen[open]')`);
  await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('.top button[data-view="e"], button[data-view="e"]')).click());
  await waitFor(page, `!document.getElementById('editor').classList.contains('hidden')`);
}

module.exports = async function smokeChordPos(t) {
  const { browser, fileUrl, check, open, shot, waitFor } = t;
  const lineSel = (/** @type {string} */ lid) => `#editor [data-line="${lid}"]`;
  const closed = (/** @type {any} */ p) => waitFor(p, `!document.querySelector('.chord-ed')`);

  // ---------- počítač 1280, světlý ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    const { page: p, errors } = await open(ctx, fileUrl);
    const [l1, l2] = await setup(p);

    // 1. Začátek řádku: Alt+K na „Když“, Shift+Tab, G,D ⏎.
    await altK(p, l1, 0, waitFor);
    await p.keyboard.press('Shift+Tab');
    const b1 = await bubble(p);
    check('39: Shift+Tab z prvního slova → „Akord na začátku řádku“ (popisek „…, před slovem Když“)',
      b1.open && b1.cap === 'Akord na začátku řádku' && /před slovem Když/.test(b1.label), JSON.stringify(b1));
    check('39: nápověda bubliny zmiňuje čárku', /Čárka = další akord sem/.test(b1.hint || ''), b1.hint);
    await p.keyboard.type('G,D');
    await p.keyboard.press('Enter');
    await closed(p);
    check('39: G,D ⏎ na začátku řádku → k [-1,G],[-1,D]', (await kOf(p, l1)) === '-1G -1D', await kOf(p, l1));
    check('39: oznámení akordů na začátku řádku', /G, D na začátku řádku/.test(await live(p)));
    const start = await p.evaluate((sel) => {
      const lab = document.querySelector(sel + ' .stress-layer .ch-start .ch');
      const ta = document.querySelector(sel + ' textarea');
      const wrap = document.querySelector(sel + ' .stress-wrap') || ta;
      if (!lab || !ta || !wrap) return null;
      const r = lab.getBoundingClientRect();
      return { text: lab.textContent, inside: r.left >= wrap.getBoundingClientRect().left - 1 };
    }, lineSel(l1));
    check('39: štítek „G D“ před textem řádku a nevyčnívá z pole vlevo', !!start && /G\s*D/.test(start.text || '') && start.inside, JSON.stringify(start));

    // 2. Mezera mezi slovy: kurzor za „Praha“.
    await altK(p, l1, 10, waitFor);
    const b2 = await bubble(p);
    check('39: Alt+K za „Praha“ → „Akord mezi „Praha“ a „spí““', b2.cap === 'Akord mezi „Praha“ a „spí“', JSON.stringify(b2));
    await p.keyboard.type('E');
    await p.keyboard.press('Enter');
    await closed(p);
    check('39: E na mezeře mezi slovy → poloha 10', (await kOf(p, l1)) === '-1G -1D 10E', await kOf(p, l1));

    // 3. Sled C,G,Am nad „spí“.
    await altK(p, l1, 11, waitFor);
    await p.keyboard.type('c,g,am');
    check('39: sled v bublině: malá písmena po čárce zvětšená (C,G,Am)', (await bubble(p)).value === 'C,G,Am', (await bubble(p)).value);
    await p.keyboard.press('Enter');
    await closed(p);
    check('39: C,G,Am ⏎ → tři akordy na poloze 11', (await kOf(p, l1)) === '-1G -1D 10E 11C 11G 11Am', await kOf(p, l1));
    check('39: oznámení „Akordy C, G, Am nad spí.“', (await live(p)) === 'Akordy C, G, Am nad spí.');
    const seq = await p.$$eval(lineSel(l1) + ' .stress-layer .ch', (els) => els.map((e) => e.textContent));
    check('39: sled je jeden štítek nad slovem (3 štítky: G D, E, C G Am)', seq.length === 3, JSON.stringify(seq));

    // 4. Konec řádku: Mezera za posledním slovem, E7,Am; pak připsat „ ven“.
    await altK(p, l1, 11, waitFor);
    await p.keyboard.press('Space');
    const b4 = await bubble(p);
    check('39: Mezera na posledním slově → „Akord na konci řádku“', b4.open && b4.cap === 'Akord na konci řádku', JSON.stringify(b4));
    await p.keyboard.type('E7,Am');
    await p.keyboard.press('Enter');
    await closed(p);
    check('39: E7,Am na konci řádku → poloha 14 (délka textu)', (await kOf(p, l1)) === '-1G -1D 10E 11C 11G 11Am 14E7 14Am', await kOf(p, l1));
    await shot(p, 'cp01-polohy-1280');
    await p.click(`${lineSel(l1)} .text`);
    await p.keyboard.press('End');
    await p.keyboard.type(' ven');
    await p.waitForTimeout(450);
    check('39: po připsání „ ven“ zůstanou akordy konce za textem (poloha 18)', (await xOf(p, l1)) === 'Když Praha spí ven' && /18E7 18Am$/.test(await kOf(p, l1)), await kOf(p, l1));
    const endLab = await p.evaluate((sel) => {
      const lab = document.querySelector(sel + ' .stress-layer .ch-end .ch');
      return lab ? { text: lab.textContent } : null;
    }, lineSel(l1));
    check('39: štítek konce řádku je za posledním písmenem', !!endLab && /E7\s*Am/.test(endLab.text || ''), JSON.stringify(endLab));

    // 6. Backspace na mezeře s akordem a Ctrl+Z (Zpět může vrátit i předchozí psaní „ ven“).
    await p.evaluate((sel) => {
      const ta = /** @type {HTMLTextAreaElement} */ (document.querySelector(sel + ' textarea'));
      ta.focus();
      ta.setSelectionRange(11, 11);
    }, lineSel(l1));
    await p.keyboard.press('Backspace');
    await p.waitForTimeout(450);
    const merged = await kOf(p, l1);
    check('39: Backspace na mezeře s akordem → E jde na písmeno za ní, před sled C G Am',
      (await xOf(p, l1)) === 'Když Prahaspí ven' && /^-1G -1D 10E 10C 10G 10Am 17E7 17Am$/.test(merged), merged);
    await p.keyboard.press('Control+KeyZ');
    await p.waitForTimeout(200);
    const undoneX = await xOf(p, l1);
    const undoneK = await kOf(p, l1);
    check('39: Ctrl+Z vrátí mezeru i akord na ní',
      /^Když Praha spí( ven)?$/.test(undoneX) && /^-1G -1D 10E 11C 11G 11Am (14|18)E7 (14|18)Am$/.test(undoneK), JSON.stringify({ undoneX, undoneK }));

    // 8. Klik myší na G uvnitř sledu: bublina s celým sledem, vybraný.
    const g = await p.$(`${lineSel(l1)} .stress-layer .ch.seq[data-pos="11"]`);
    const gb = g && (await g.boundingBox());
    if (gb) await p.mouse.click(gb.x + gb.width / 2, gb.y + gb.height / 2);
    await waitFor(p, `!!document.querySelector('.chord-ed')`);
    const b8 = await bubble(p);
    check('39: klik na akord uvnitř sledu → bublina „Akordy nad „spí““ s C,G,Am celé vybrané',
      b8.value === 'C,G,Am' && b8.selected && b8.cap === 'Akordy nad „spí“', JSON.stringify(b8));
    await p.keyboard.press('Escape');
    await closed(p);

    // 5. Lomený akord D/H a sled D/H,G při transpozici +2.
    await p.evaluate((l2) => {
      const D = /** @type {any} */ (globalThis).lyriconDebug;
      D.act({ type: 'setChords', variant: D.song().r[l2].m, k: [[0, 'D/H'], [5, 'D/H'], [5, 'G']] });
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    }, l2);
    await p.waitForTimeout(150);
    const lab2 = () => p.$$eval(lineSel(l2) + ' .stress-layer .ch', (els) => els.map((e) => (e.textContent || '').replace(/\s+/g, ' ').trim()));
    check('39: D/H je jeden štítek, sled D/H,G jeden štítek', JSON.stringify(await lab2()) === JSON.stringify(['D/H', 'D/H G']), JSON.stringify(await lab2()));
    const desc = await p.evaluate((sel) => {
      const ta = document.querySelector(sel + ' textarea');
      const id = ta && ta.getAttribute('aria-describedby');
      const d = id && document.getElementById(id);
      return d ? d.textContent : '';
    }, lineSel(l2));
    check('39: čtečka: „D, bas H nad domů“', /D, bas H nad domů/.test(desc || ''), String(desc));
    await p.click('#song-btn');
    await waitFor(p, `!!document.querySelector('#panel .cp-plus')`);
    await p.click('#panel .cp-plus');
    await p.click('#panel .cp-plus');
    await p.waitForTimeout(150);
    check('39: transpozice +2: D/H → E/C#, D/H,G → E/C# A', JSON.stringify(await lab2()) === JSON.stringify(['E/C#', 'E/C# A']), JSON.stringify(await lab2()));

    // Ve vysokém kontrastu má zakázané Zapsat akord barvu GrayText (ne jen průhlednost).
    await p.emulateMedia({ forcedColors: 'active' });
    const gray = await p.evaluate(() => {
      const w = document.querySelector('#panel .sp-write[aria-disabled="true"]');
      const ref = document.createElement('span');
      ref.style.color = 'GrayText';
      document.body.append(ref);
      const want = getComputedStyle(ref).color;
      ref.remove();
      return w ? { got: getComputedStyle(w).color, want } : null;
    });
    await p.emulateMedia({ forcedColors: 'none' });
    check('39: forced-colors: zakázané Zapsat akord má barvu GrayText', !!gray && gray.got === gray.want, JSON.stringify(gray));

    // 7. TXT s akordy (transpozice +2): začátek řádku, mezera, sled, konec.
    await p.click('#song-btn');
    await p.click('#txt');
    await waitFor(p, `[...document.querySelectorAll('.menu button')].some((b) => b.textContent === 'Text s akordy')`);
    const dl = p.waitForEvent('download');
    await p.evaluate(() => /** @type {HTMLElement} */ ([...document.querySelectorAll('.menu button')].find((b) => b.textContent === 'Text s akordy'))?.click());
    const txt = fs.readFileSync(await (await dl).path(), 'utf8');
    check('39: TXT: akordy začátku před textem (odsazení 2 mezery), mezi místy 2 mezery, v sledu 1, konec řádku',
      /^A E {12}F# {2}D A Hm {2}F#7 Hm\n {5}Když Praha spí( ven)?$/m.test(txt) && /^E\/C# {2}E\/C# A\n/m.test(txt), txt.slice(0, 200));
    console.log('    TXT smoke 39:\n' + txt.split('\n').slice(0, 7).map((l) => '    | ' + l).join('\n'));
    // transpozice zpět na 0
    await p.click('#song-btn');
    await waitFor(p, `!!document.querySelector('#panel .cp-minus')`);
    await p.click('#panel .cp-minus');
    await p.click('#panel .cp-minus');
    await p.click('#song-btn');

    // Stopky a mezery mezi místy: dlouhý Cmaj7 na „Pra“ odsune štítek E v mezeře.
    await p.evaluate((l1) => {
      const D = /** @type {any} */ (globalThis).lyriconDebug;
      D.act({ type: 'setChord', variant: D.song().r[l1].m, at: 5, chords: ['Cmaj7'] });
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    }, l1);
    await p.waitForTimeout(200);
    const st1 = await stemsIn(p, lineSel(l1));
    const sStart = st1.find((x) => x.kind === 'start');
    const sSp = st1.find((x) => x.kind === 'space');
    check('39: 1280: stopka začátku řádku 0–2 px před prvním písmenem, i když se štítek posunul',
      !!sStart && sStart.shown && sStart.d >= -0.5 && sStart.d <= 2, JSON.stringify(st1));
    check('39: 1280: stopka mezery zůstane v mezeře i po srážce (štítek E odsunutý za Cmaj7)',
      !!sSp && sSp.shown && sSp.inside && sSp.moved, JSON.stringify(st1));
    const g1 = await gapsIn(p, lineSel(l1));
    check('39: 1280: mezera mezi místy aspoň 12 px a aspoň 2× mezera uvnitř sledu',
      g1.between.length >= 3 && g1.inner > 0 && g1.between.every((x) => x >= 11.5 && x >= 2 * g1.inner), JSON.stringify(g1));
    // Čtení: mezi sloupci dvou míst aspoň 2× mezera uvnitř sledu.
    await p.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('.top button[data-view="r"], button[data-view="r"]')).click());
    await waitFor(p, `!document.getElementById('reader').classList.contains('hidden')`);
    const rg = await p.evaluate(() => {
      const cols = [...document.querySelectorAll('#reader .cs .c')].filter((c) => (c.textContent || '').trim());
      const range = document.createRange();
      const box = (/** @type {Element} */ c) => { range.selectNodeContents(c); return range.getBoundingClientRect(); };
      const between = [];
      for (let i = 1; i < cols.length; i++) {
        const a = box(cols[i - 1]);
        const b = cols[i].getBoundingClientRect();
        if (Math.abs(a.top - b.top) < 2) between.push(Math.round((b.left - a.right) * 10) / 10);
      }
      // mezera uvnitř sledu = šířka mezery mezi akordy jedné buňky
      const seq = cols.find((c) => /\s/.test((c.textContent || '').trim()));
      let inner = 0;
      if (seq) {
        const kids = [...seq.children];
        for (let i = 1; i < kids.length; i++) inner = Math.max(inner, kids[i].getBoundingClientRect().left - kids[i - 1].getBoundingClientRect().right);
      }
      return { between, inner: Math.round(inner * 10) / 10 };
    });
    check('39: Čtení 1280: mezera mezi sloupci míst aspoň 2× mezera uvnitř sledu', rg.inner > 0 && rg.between.length >= 3 && rg.between.every((x) => x >= 2 * rg.inner), JSON.stringify(rg));
    await p.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('.top button[data-view="e"], button[data-view="e"]')).click());
    await waitFor(p, `!document.getElementById('editor').classList.contains('hidden')`);

    // Snímky: světlý 1280, forced-colors 1280, bez vodorovného posuvu.
    await p.evaluate(() => /** @type {HTMLElement} */ (document.activeElement)?.blur());
    await shot(p, 'cp02-polohy-1280');
    await p.emulateMedia({ forcedColors: 'active' });
    await p.waitForTimeout(150);
    const fc = await p.evaluate((sel) => {
      const at = document.querySelector(sel + ' .stress-layer .ch-at.ch-has.ch-sp');
      return at ? getComputedStyle(at, '::after').backgroundColor : null;
    }, lineSel(l1));
    check('39: forced-colors: stopka akordu mezi slovy je vidět', !!fc && !/rgba\(0, 0, 0, 0\)|transparent/.test(fc), String(fc));
    await shot(p, 'cp03-forced-1280');
    await p.emulateMedia({ forcedColors: 'none' });
    await endChordSameHeight(p, l2, t, '1280');
    check('39: počítač bez chyb v konzoli', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---------- telefon 390, tmavý, dotyk ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    const { page: p, errors } = await open(ctx, fileUrl);
    const [l1, l2] = await setup(p);
    const tap = async (/** @type {string} */ sel) => {
      await p.evaluate((sel) => document.querySelector(sel)?.scrollIntoView({ block: 'center' }), sel);
      const b = await p.$(sel);
      const bb = b && (await b.boundingBox());
      if (!bb) throw new Error('nenalezeno ' + sel);
      await p.touchscreen.tap(bb.x + bb.width / 2, bb.y + bb.height / 2);
      await p.waitForTimeout(150);
    };
    const cur = () => p.evaluate(() => {
      const c = document.querySelector('#panel .cband-seg[aria-current="true"]');
      return c ? { kind: /** @type {HTMLElement} */ (c).dataset.kind, t: c.querySelector('.cband-t')?.textContent } : null;
    });
    // Odznak tlačítka Píseň pod 400 px jen s transpozicí (capo v popisku), název písně ≥ 96 px.
    // (odznak má jen píseň s akordy)
    await p.evaluate((l1) => {
      const D = /** @type {any} */ (globalThis).lyriconDebug;
      D.act({ type: 'setChords', variant: D.song().r[l1].m, k: [[0, 'Am']] });
      D.flush();
      localStorage.setItem('lyricon:chord-key', JSON.stringify([[D.song().id, -11, 11]]));
    }, l1);
    await p.reload();
    await p.waitForSelector('.line .text');
    const badge = await p.evaluate(() => {
      const b = document.querySelector('#song-btn .badge');
      const vis = (/** @type {string} */ sel) => { const e = document.querySelector(sel); return !!e && getComputedStyle(e).display !== 'none'; };
      return {
        t: vis('#song-btn .badge .bt'), c: vis('#song-btn .badge .bc'), text: b ? b.textContent : null,
        label: document.getElementById('song-btn')?.getAttribute('aria-label'),
        title: Math.round(/** @type {HTMLElement} */ (document.getElementById('title')).getBoundingClientRect().width),
      };
    });
    check('39: telefon 390: odznak Píseň jen „−11“ (capo jen v popisku), název písně ≥ 96 px',
      badge.t && !badge.c && badge.label === 'Píseň, transpozice −11, capo 11' && badge.title >= 96, JSON.stringify(badge));
    await shot(p, 'cp06-odznak-390');
    await p.evaluate(() => localStorage.removeItem('lyricon:chord-key'));
    await p.reload();
    await p.waitForSelector('.line .text');

    // Píseň s akordem, ať se pás ukáže hned.
    await p.evaluate((l1) => {
      const D = /** @type {any} */ (globalThis).lyriconDebug;
      D.act({ type: 'setChords', variant: D.song().r[l1].m, k: [[0, 'Am']] });
    }, l1);
    await tap(`${lineSel(l1)} .text`);
    await tap(`${lineSel(l1)} .more`);
    await waitFor(p, `!!document.querySelector('#panel .cband')`);

    // 9. Segmenty začátek/konec ≥ 44 px; ťuk na začátek + čip G → −1, výběr jde na první slabiku.
    const edges = await p.evaluate(() => [...document.querySelectorAll('#panel .cband-seg.edge')].map((e) => ({
      kind: /** @type {HTMLElement} */ (e).dataset.kind, h: e.getBoundingClientRect().height, w: e.getBoundingClientRect().width, t: e.querySelector('.cband-t')?.textContent,
    })));
    check('39: telefon: segmenty začátek a konec řádku (aspoň 44 px)', edges.length === 2 && edges[0].kind === 'start' && edges[1].kind === 'end' &&
      edges.every((e) => e.h >= 43.5 && e.w >= 43.5), JSON.stringify(edges));
    await tap('#panel .cband-seg[data-kind="start"]');
    await p.evaluate(() => {
      const c = [...document.querySelectorAll('#panel .cband-chip')].find((b) => b.textContent === 'Am');
      if (c) /** @type {HTMLElement} */ (c).click();
    });
    await p.waitForTimeout(150);
    check('39: telefon: začátek + čip Am → poloha −1, výběr jde na první slabiku', (await kOf(p, l1)) === '-1Am 0Am' &&
      JSON.stringify(await cur()) === JSON.stringify({ kind: 'syl', t: 'Když' }), JSON.stringify({ k: await kOf(p, l1), cur: await cur() }));

    // 10. spí: čip Am, ťuk zpět, + Další, napsat G → pole Am,G, Enter.
    await tap('#panel .cband-seg[aria-label^="spí"]');
    await tap('#panel .cband-chip');
    await tap('#panel .cband-seg[aria-label^="spí"]');
    const moreVis = await p.evaluate(() => {
      const m = document.querySelector('#panel .cband-more');
      return m ? { hidden: m.classList.contains('hidden'), h: m.getBoundingClientRect().height } : null;
    });
    check('39: telefon: + Další akord na stejné místo u slabiky s akordem (44 px)', !!moreVis && !moreVis.hidden && moreVis.h >= 43.5, JSON.stringify(moreVis));
    await tap('#panel .cband-more');
    const afterMore = await p.evaluate(() => ({
      v: /** @type {HTMLInputElement} */ (document.querySelector('#panel .cband-in'))?.value,
      comma: !document.querySelector('#panel .cband-comma')?.classList.contains('hidden'),
      focus: document.activeElement?.classList.contains('cband-in'),
    }));
    check('39: telefon: + Další připíše čárku, fokus v poli, věta o čárce', afterMore.v === 'Am,' && afterMore.comma && afterMore.focus, JSON.stringify(afterMore));
    await p.keyboard.type('G');
    check('39: telefon: pole ukazuje Am,G', (await p.evaluate(() => /** @type {HTMLInputElement} */ (document.querySelector('#panel .cband-in'))?.value)) === 'Am,G');
    await p.keyboard.press('Enter');
    await p.waitForTimeout(150);
    check('39: telefon: Enter uloží sled Am,G na spí', /11Am 11G$/.test(await kOf(p, l1)), await kOf(p, l1));

    // 11. ◀ posune akord do mezery před slovem (úzký segment ␣).
    await tap('#panel .cband-seg[aria-label^="spí"]');
    await tap('#panel .cband-move[aria-label="Posunout akord doleva"]');
    const gap = await p.evaluate(() => {
      const g = document.querySelector('#panel .cband-seg.gap');
      return g ? { t: g.querySelector('.cband-t')?.textContent, cur: g.getAttribute('aria-current'), label: g.getAttribute('aria-label') } : null;
    });
    check('39: telefon: ◀ posune sled do mezery mezi „Praha“ a „spí“ (segment ␣ vybraný)', /10Am 10G$/.test(await kOf(p, l1)) && !!gap && gap.t === '␣' &&
      gap.cur === 'true' && /^Akord mezi slovy Praha a spí/.test(gap.label || ''), JSON.stringify({ k: await kOf(p, l1), gap }));
    await shot(p, 'cp04-pas-390');
    const hs = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    check('39: telefon: bez vodorovného posuvu', !hs);
    await p.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('.sheet-close'))?.click());
    await p.waitForTimeout(150);
    const st2 = await stemsIn(p, lineSel(l1));
    const g2 = await gapsIn(p, lineSel(l1));
    check('39: 390: stopka začátku 0–2 px před prvním písmenem (štítek posunutý do pole), stopka mezery v mezeře',
      st2.some((x) => x.kind === 'start' && x.shown && x.d >= -0.5 && x.d <= 2) && st2.some((x) => x.kind === 'space' && x.shown && x.inside), JSON.stringify(st2));
    check('39: 390: mezera mezi místy aspoň 12 px a aspoň 2× mezera uvnitř sledu',
      g2.inner > 0 && g2.between.length >= 1 && g2.between.every((x) => x >= 11.5 && x >= 2 * g2.inner), JSON.stringify(g2));
    await shot(p, 'cp05-psani-390');
    await endChordSameHeight(p, l2, t, '390');
    check('39: telefon: bez chyb v konzoli', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
};
