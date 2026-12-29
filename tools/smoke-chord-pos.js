// Smoke 39 – polohy akordů (před slovem, mezi slovy, za koncem řádku), sledy akordů na jednom místě
// a lomené akordy. Kontroly: Alt+K a Shift+Tab na začátek řádku (G,D), mezera mezi slovy (E), sled
// C,G,Am nad slovem, Mezera za posledním slovem na konec řádku (E7,Am) a akordy zůstanou za textem
// i po připsání slova, lomený akord D/H a sled D/H,G při transpozici +2, Backspace na mezeře s akordem
// + Ctrl+Z, TXT, klik myší na akord uvnitř sledu. Telefon 390 tmavý s dotykem: segmenty začátek/konec
// (44 px), čip na začátek, + Další akord na stejné místo, ◀ do mezery před slovem, bez vodorovného
// posuvu. Snímky 1280 světlý, 390 tmavý, forced-colors 1280.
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
    check('39: TXT: akordy začátku před textem (odsazení), mezera, sled a konec řádku',
      /^A E\s+F#\s+D A Hm\s+F#7 Hm\n {4}Když Praha spí( ven)?$/m.test(txt) && /^E\/C#\s+E\/C# A\n/m.test(txt), txt.slice(0, 200));
    // transpozice zpět na 0
    await p.click('#song-btn');
    await waitFor(p, `!!document.querySelector('#panel .cp-minus')`);
    await p.click('#panel .cp-minus');
    await p.click('#panel .cp-minus');
    await p.click('#song-btn');

    // Snímky: světlý 1280, forced-colors 1280, bez vodorovného posuvu.
    await p.evaluate(() => /** @type {HTMLElement} */ (document.activeElement)?.blur());
    await shot(p, 'cp02-polohy-1280');
    await p.emulateMedia({ forcedColors: 'active' });
    await p.waitForTimeout(150);
    const fc = await p.evaluate((sel) => {
      const lab = document.querySelector(sel + ' .stress-layer .ch-sp .ch');
      return lab ? getComputedStyle(lab, '::after').backgroundColor : null;
    }, lineSel(l1));
    check('39: forced-colors: stopka akordu mezi slovy je vidět', !!fc && !/rgba\(0, 0, 0, 0\)|transparent/.test(fc), String(fc));
    await shot(p, 'cp03-forced-1280');
    await p.emulateMedia({ forcedColors: 'none' });
    check('39: počítač bez chyb v konzoli', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---------- telefon 390, tmavý, dotyk ----------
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
    await shot(p, 'cp05-psani-390');
    check('39: telefon: bez chyb v konzoli', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
};
