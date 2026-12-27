// Smoke 21 – štítky v UI (UX štítků kap. 2–7): řádek štítků nad první částí v Psaní, našeptávač
// (diakritika, sjednocení tvaru, čárka, Tab, šipky, Esc, už přidaný štítek, 30 znaků, 10 štítků),
// odebrání s Vrátit a Ctrl+Z, štítky v knihovně, filtr (A zároveň, počty, čip s 0, „N z M písní“,
// Zrušit, otevřená píseň mimo filtr, prázdný výsledek, nepamatuje se, štítek dočasně mimo knihovnu), štítky nejsou v Čtení/TXT/Oblíbených,
// upozornění v Sdílet, odkaz se smíšenými tvary (Hotovo/hotovo), lišty po změně štítků od AI (skutečný
// most lyricon-mcp), telefon (44 px, našeptávač pod polem), WebMCP s falešným navigator.modelContext.
// Jména a texty jsou vymyšlené.
// Jen sekce 21: SMOKE_ONLY=21.
'use strict';
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const CODE = '864213';

/** @param {any} t pomocníci ze smoke.js */
module.exports = async function smokeTags(t) {
  const { browser, port, check, open, shot, waitFor } = t;
  const base = `http://127.0.0.1:${port}/sub/dir/index.html`;
  /** @type {any[]} */
  const contexts = [];
  /** @type {any[]} */
  const bridges = [];

  async function newContext(opts = {}) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...opts });
    contexts.push(ctx);
    return ctx;
  }
  const tags = (page) => page.evaluate('JSON.stringify(lyriconDebug.song().g || [])').then(JSON.parse);
  const chips = (page) => page.evaluate(`[...document.querySelectorAll('#editor .tag-chip .tag-text')].map((x) => x.textContent)`);
  const options = (page) => page.evaluate(`[...document.querySelectorAll('#tag-options .tag-option')].map((x) => x.textContent)`);
  const toastText = (page) => page.evaluate(`(() => { const t = document.querySelector('#toast:not(.hidden) .toast-text'); return t ? t.textContent : ''; })()`);
  const waitToast = (page, re, ms = 8000) => waitFor(page, `(() => { const t = document.querySelector('#toast:not(.hidden) .toast-text'); return !!t && ${re}.test(t.textContent); })()`, ms)
    .catch(async (err) => { throw new Error(err.message + ' – lišta: ' + JSON.stringify(await toastText(page))); });
  const libRows = (page) => page.evaluate(`[...document.querySelectorAll('#library .song')].map((li) => li.querySelector('.song-title').textContent + ' | ' + li.querySelector('.song-meta').textContent)`);
  // Text přepínače filtru jako dřív se šipkou: ▾/▴ je teď ikona (redesign), ✓ u čipu taky.
  const filterToggle = (page) => page.evaluate(`(() => { const t = document.querySelector('#library .filter-toggle'); return t.querySelector('.filter-label').textContent + (t.querySelector('svg.ico-up') ? ' ▴' : t.querySelector('svg.ico-down') ? ' ▾' : ''); })()`);
  const focused = (page) => page.evaluate(`(() => { const a = document.activeElement; return a ? (a.dataset.focus || a.dataset.lfocus || a.className) : ''; })()`);

  /** Nová píseň s názvem, jedním řádkem a štítky (štítky přímo operací, UI se testuje jinde). */
  async function makeSong(page, title, list) {
    const prev = await page.evaluate('lyriconDebug.song().id');
    const narrow = await page.evaluate('innerWidth < 760');
    if (narrow) {
      await page.tap('#lib-toggle');
      await page.waitForTimeout(300);
    }
    await page.click('.new-song');
    await page.click('.menu button:has-text("Prázdná")');
    await waitFor(page, `lyriconDebug.song().id !== ${JSON.stringify(prev)} && document.activeElement && document.activeElement.matches('#editor .line .text')`);
    await page.keyboard.type(title.toLowerCase());
    await page.evaluate(([ti, g]) => {
      lyriconDebug.act({ type: 'setTitle', t: ti });
      if (g.length) lyriconDebug.act({ type: 'setTags', tags: g });
    }, [title, list]);
    await page.evaluate('lyriconDebug.flush()');
    await waitFor(page, `[...document.querySelectorAll('#library .song-title')].some((x) => x.textContent === ${JSON.stringify(title)})`);
  }

  try {
    // ---------- 21a. bez štítků: jen + Štítek, filtr skrytý ----------
    const ctx = await newContext();
    const { page, errors } = await open(ctx, base);
    await page.click('#editor .line .text');
    await page.keyboard.type('Na nádraží svítí lampa');
    await page.evaluate(`lyriconDebug.act({ type: 'setTitle', t: 'Noční vlak' })`);
    await page.evaluate('lyriconDebug.flush()');
    const empty = await page.evaluate(`(() => { const row = document.querySelector('#editor .tags-row'); const first = document.querySelector('#editor > *'); const add = row && row.querySelector('.tag-add');
      return { first: first && first.className, add: add ? add.textContent : null, plus: !!(add && add.querySelector('svg.ico-plus')), chips: row ? row.querySelectorAll('.tag-chip').length : -1, ul: row && row.querySelector('ul.tag-list').getAttribute('aria-label'),
        color: add ? getComputedStyle(add).color : '', size: add ? getComputedStyle(add).fontSize : '', filter: !!document.querySelector('#library .tag-filter') }; })()`);
    // Redesign: + je ikona, popisek footnote 13 px v --text-muted.
    check('štítky: bez štítků jen šedý „+ Štítek“ (ikona +, 13 px) nad první částí, filtr v knihovně skrytý',
      empty.first === 'tags-row' && empty.add === 'Štítek' && empty.plus && empty.chips === 0 && empty.ul === 'Štítky písně' && empty.color === 'rgb(85, 92, 124)' && empty.size === '13px' && !empty.filter, JSON.stringify(empty));
    await shot(page, 't01-bez-stitku');

    // Knihovna s několika písněmi se štítky (pro našeptávač a filtr).
    await makeSong(page, 'Zimní', ['Rosa nocturna', 'hotovo']);
    await makeSong(page, 'Kopec', ['Dejavu', 'hotovo', 'setlist']);
    await makeSong(page, 'Řeka', ['nápad']);
    await makeSong(page, 'Vítr', ['Dejavu', 'rozepsáno']);
    check('štítky: po první písni se štítkem je filtr v knihovně vidět (zavřený)', (await filterToggle(page)) === 'Filtr podle štítků ▾');
    await page.click('#library .song[data-song] .song-open >> text=Noční vlak');
    await waitFor(page, `lyriconDebug.song().t === 'Noční vlak'`);

    // ---------- 21b. našeptávač ----------
    await page.click('#editor .tag-add');
    await waitFor(page, `document.activeElement && document.activeElement.id === 'tag-input'`);
    const combo = await page.evaluate(`(() => { const i = document.getElementById('tag-input'); return { role: i.getAttribute('role'), label: i.getAttribute('aria-label'), exp: i.getAttribute('aria-expanded'), lb: document.getElementById('tag-options').getAttribute('role'), hint: i.getAttribute('enterkeyhint') }; })()`);
    check('našeptávač: pole je combobox „Přidat štítek“, návrhy listbox, enterkeyhint=done',
      combo.role === 'combobox' && combo.label === 'Přidat štítek' && combo.exp === 'true' && combo.lb === 'listbox' && combo.hint === 'done', JSON.stringify(combo));
    check('našeptávač bez psaní: nejpoužívanější štítky (počet písní, pak abecedně) s počtem',
      JSON.stringify(await options(page)) === JSON.stringify(['Dejavu2, 2 písně', 'hotovo2, 2 písně', 'nápad1, 1 píseň', 'Rosa nocturna1, 1 píseň', 'rozepsáno1, 1 píseň', 'setlist1, 1 píseň']), JSON.stringify(await options(page)));
    await page.keyboard.type('napa');
    check('našeptávač: diakritika se při hledání ignoruje („napa“ → nápad) a první návrh je zvýrazněný',
      (await options(page))[0].startsWith('nápad') && (await page.evaluate(`document.getElementById('tag-input').getAttribute('aria-activedescendant')`)) === 'tag-opt-0', JSON.stringify(await options(page)));
    await page.keyboard.press('Enter');
    await waitFor(page, `(lyriconDebug.song().g || []).length === 1`);
    check('Enter přidá zvýrazněný návrh, pole zůstane otevřené a prázdné, oznámení pro čtečku',
      JSON.stringify(await tags(page)) === '["nápad"]' && (await page.evaluate(`document.activeElement.id === 'tag-input' && document.activeElement.value === ''`)) &&
      (await waitFor(page, `document.getElementById('live').textContent === 'Štítek nápad přidán.'`, 3000).then(() => true, () => false)));
    await page.keyboard.type('HOTOVO');
    check('napsaný tvar existujícího štítku: nabídne se jen existující tvar (bez Vytvořit)', JSON.stringify(await options(page)) === JSON.stringify(['hotovo2, 2 písně']), JSON.stringify(await options(page)));
    await page.keyboard.press('Escape');
    check('Esc pole zavře (bez přidání), fokus na + Štítek', (await focused(page)) === 'tags:add' && (await tags(page)).length === 1 && !(await page.$('#tag-input')));
    await page.keyboard.press('Enter');
    await page.keyboard.type('DEJ');
    await page.keyboard.press('ArrowDown');
    check('šipka ↓ posune výběr na Vytvořit „DEJ“', (await page.evaluate(`document.querySelector('#tag-options [aria-selected="true"]').textContent`)) === 'Vytvořit „DEJ“');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Tab');
    check('Tab převezme zvýrazněný návrh do pole (nepotvrdí)', (await page.inputValue('#tag-input')) === 'Dejavu' && (await tags(page)).length === 1);
    await page.keyboard.press(',');
    await waitFor(page, `(lyriconDebug.song().g || []).length === 2`);
    await page.keyboard.type('Rosa nocturna');
    await page.keyboard.press('Enter');
    await page.keyboard.type('hotovo,setlist,');
    await waitFor(page, `(lyriconDebug.song().g || []).length === 5`);
    check('čárka potvrdí štítek (i víc štítků z textu s čárkami), tvar se sjednotí', JSON.stringify(await tags(page)) === '["nápad","Dejavu","Rosa nocturna","hotovo","setlist"]', JSON.stringify(await tags(page)));
    await page.keyboard.type('#NÁPAD');
    await page.keyboard.press('Enter');
    const flash = await page.evaluate(`(() => { const c = document.querySelector('#editor .tag-chip.flash'); return c ? c.textContent : null; })()`);
    check('štítek, který píseň už má: nepřidá se podruhé, čip zabliká, pole se vyprázdní',
      (await tags(page)).length === 5 && /^nápad/.test(flash || '') && (await page.inputValue('#tag-input')) === '', String(flash));
    await page.waitForTimeout(1100);
    check('bliknutí po 1 s zmizí', !(await page.$('#editor .tag-chip.flash')));
    await page.keyboard.type('Velmi dlouhý štítek pro zkoušku limitu');
    const long = await page.evaluate(`({ v: document.getElementById('tag-input').value, c: document.querySelector('#editor .tag-count').textContent })`);
    check('30 znaků: další znaky se nevloží, počítadlo 30/30', [...long.v].length === 30 && long.c === '30/30', JSON.stringify(long));
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');
    check('počítadlo od 25 znaků (27/30)', (await page.textContent('#editor .tag-count')) === '27/30');
    await page.keyboard.press('Enter');
    await shot(page, 't02-stitky-a-naseptavac');
    // Až 10 štítků, pak „Max. 10 štítků“.
    for (const x of ['a1', 'a2', 'a3', 'a4']) {
      await page.keyboard.type(x);
      await page.keyboard.press('Enter');
    }
    await waitFor(page, `(lyriconDebug.song().g || []).length === 10`);
    const max = await page.evaluate(`({ max: (document.querySelector('#editor .tag-max') || {}).textContent, input: !!document.getElementById('tag-input'), add: !!document.querySelector('#editor .tag-add'), focus: document.activeElement && document.activeElement.className })`);
    check('10 štítků: místo + Štítek šedě „Max. 10 štítků“, pole se zavře', max.max === 'Max. 10 štítků' && !max.input && !max.add, JSON.stringify(max));
    await page.setViewportSize({ width: 1100, height: 900 });
    await shot(page, 't03-deset-stitku');
    await page.setViewportSize({ width: 1280, height: 900 });

    // ---------- 21c. odebrání: lišta s Vrátit, Ctrl+Z, fokus ----------
    await page.focus('#editor .tag-chip:nth-child(2) .tag-x');
    const xLabel = await page.getAttribute('#editor .tag-chip:nth-child(2) .tag-x', 'aria-label');
    await page.keyboard.press('Enter');
    await waitToast(page, /^Štítek „Dejavu“ odebrán\.$/);
    check('× odebere štítek bez potvrzení: lišta „Štítek „Dejavu“ odebrán.“ s Vrátit, fokus na další čip',
      xLabel === 'Odebrat štítek Dejavu' && !(await tags(page)).includes('Dejavu') && (await focused(page)) === 'tagx:rosa nocturna' &&
      (await page.evaluate(`[...document.querySelectorAll('#toast button')].map((b) => b.textContent).join()`)) === 'Vrátit');
    await page.click('#toast button');
    check('Vrátit vrátí štítek na původní místo', (await tags(page))[1] === 'Dejavu');
    await page.click('#editor .tag-chip:last-child .tag-x');
    check('odebrání posledního čipu: fokus na + Štítek', (await focused(page)) === 'tags:add' && (await tags(page)).length === 9);
    await page.keyboard.press('Control+z');
    check('odebrání = jeden krok Ctrl+Z', (await tags(page)).length === 10);
    // Štítky s " a \ (review štítků B1): klíč fokusu se v selektoru escapuje, fokus se neztratí.
    const errsBefore = errors.length;
    await page.evaluate((g) => lyriconDebug.act({ type: 'setTags', tags: g }), ['před', 'a"b', 'c\\d']);
    await page.focus('#editor .tag-chip:nth-child(1) .tag-x');
    await page.keyboard.press('Enter');
    await waitFor(page, `(lyriconDebug.song().g || []).length === 2`);
    const q1 = await focused(page);
    await page.keyboard.press('Enter');
    await waitFor(page, `(lyriconDebug.song().g || []).length === 1`);
    const q2 = await focused(page);
    await page.keyboard.press('Control+z');
    await waitFor(page, `(lyriconDebug.song().g || []).length === 2`);
    check('štítky s " a \\: odebrání sousedního čipu dá fokus na další čip, Ctrl+Z vrátí, bez chyby stránky',
      q1 === 'tagx:a"b' && q2 === 'tagx:c\\d' && JSON.stringify(await tags(page)) === JSON.stringify(['a"b', 'c\\d']) && errors.length === errsBefore, JSON.stringify([q1, q2, errors.slice(errsBefore)]));
    await page.click('#library .filter-toggle');
    await page.locator('#library .filter-chip', { hasText: 'a"b' }).click();
    await waitFor(page, `!!document.querySelector('#library .filter-count')`);
    const q3 = await focused(page);
    await page.locator('#library .filter-chip', { hasText: 'c\\d' }).click();
    await waitFor(page, `document.querySelectorAll('#library .filter-chip.on').length === 2`);
    const q4 = await focused(page);
    check('filtr se štítky s " a \\: fokus zůstane na čipu filtru, bez chyby stránky', q3 === 'chip:a"b' && q4 === 'chip:c\\d' && errors.length === errsBefore, JSON.stringify([q3, q4, errors.slice(errsBefore)]));
    await page.click('#library .filter-count button');
    await page.click('#library .filter-toggle');
    // Pole štítku se po přepnutí na Čtení a zpět znovu neotevře (UX kontrola štítků 2).
    await page.click('#editor .tag-add');
    await waitFor(page, `document.activeElement && document.activeElement.id === 'tag-input'`);
    await page.keyboard.type('roz');
    await page.click('.top [data-view="r"]');
    await page.click('.top [data-view="e"]');
    check('přepnutí na Čtení a zpět: pole štítku zavřené, místo něj + Štítek', !(await page.$('#tag-input')) && !!(await page.$('#editor .tag-add')));
    // Zpátky na 2 štítky (Dejavu, rozepsáno-like) pro filtr: nechat nápad, Dejavu, hotovo.
    await page.evaluate(`lyriconDebug.act({ type: 'setTags', tags: ['nápad', 'Dejavu', 'hotovo'] })`);
    await page.evaluate('lyriconDebug.flush()');

    // ---------- 21d. knihovna: štítky za datem ----------
    await waitFor(page, `[...document.querySelectorAll('#library .song')].some((li) => /Noční vlak/.test(li.textContent) && /nápad · Dejavu · hotovo/.test(li.textContent))`);
    const row = await page.evaluate(`(() => { const li = [...document.querySelectorAll('#library .song')].find((x) => /Kopec/.test(x.textContent)); const tg = li.querySelector('.song-tags'); const s = getComputedStyle(tg);
      return { text: li.querySelector('.song-meta').textContent, title: tg.title, label: li.querySelector('.song-open').getAttribute('aria-label'), size: s.fontSize, ellipsis: s.textOverflow, chip: !!li.querySelector('.tag-chip') }; })()`);
    check('knihovna: štítky šedě 13 px (footnote) za datem oddělené tečkou, title s celým seznamem, čtečka „…, štítky …“, bez čipů',
      /^dnes \d+:\d\d· Dejavu · hotovo · setlist$/.test(row.text) && row.title === 'Dejavu, hotovo, setlist' && /^Kopec, upraveno dnes \d+:\d\d, štítky Dejavu, hotovo, setlist$/.test(row.label) &&
      row.size === '13px' && row.ellipsis === 'ellipsis' && !row.chip, JSON.stringify(row));

    // ---------- 21e. filtr ----------
    await page.click('#library .filter-toggle');
    const f0 = await page.evaluate(`({ exp: document.querySelector('#library .filter-toggle').getAttribute('aria-expanded'), chips: [...document.querySelectorAll('#library .filter-chip')].map((c) => c.textContent + (c.getAttribute('aria-disabled') ? '!' : '')), count: !!document.querySelector('#library .filter-count') })`);
    check('filtr otevřený: čipy podle počtu písní, pak abecedně, s počty; bez filtru bez „N z M“',
      f0.exp === 'true' && JSON.stringify(f0.chips) === JSON.stringify(['Dejavu 3', 'hotovo 3', 'nápad 2', 'Rosa nocturna 1', 'rozepsáno 1', 'setlist 1']) && !f0.count, JSON.stringify(f0));
    await page.click('#library .filter-chip:has-text("Dejavu")');
    await waitFor(page, `!!document.querySelector('#library .filter-count')`);
    const f1 = await page.evaluate(`({ on: [...document.querySelectorAll('#library .filter-chip.on')].map((c) => (c.querySelector('.filter-check svg.ico-check') ? '✓ ' : '') + c.textContent), pressed: document.querySelector('#library .filter-chip.on').getAttribute('aria-pressed'), label: document.querySelector('#library .filter-chip:not(.on)').getAttribute('aria-label'),
      count: document.querySelector('#library .filter-count').textContent, songs: [...document.querySelectorAll('#library .song-title')].map((x) => x.textContent), focus: document.activeElement.dataset.lfocus,
      off: [...document.querySelectorAll('#library .filter-chip[aria-disabled="true"]')].map((c) => c.textContent) })`);
    check('filtr Dejavu: stisknutý čip „✓ Dejavu“ (aria-pressed), „3 z 5 písní Zrušit“, jen písně s Dejavu, fokus zůstane na čipu',
      JSON.stringify(f1.on) === '["✓ Dejavu 3"]' && f1.pressed === 'true' && f1.count === '3 z 5 písníZrušit' && JSON.stringify(f1.songs) === '["Noční vlak","Vítr","Kopec"]' && f1.focus === 'chip:dejavu', JSON.stringify(f1));
    check('filtr: čísla = kolik písní zůstane; čip s 0 ztlumený, aria-disabled', f1.label === 'hotovo, zůstane 2 písně' && JSON.stringify(f1.off) === '["Rosa nocturna 0"]', JSON.stringify(f1));
    await waitFor(page, `document.getElementById('live').textContent === 'Zobrazeno 3 z 5 písní.'`, 3000).catch(() => {});
    check('filtr: změna výsledku pro čtečku „Zobrazeno 3 z 5 písní.“', (await page.textContent('#live')) === 'Zobrazeno 3 z 5 písní.');
    await page.click('#library .filter-chip:has-text("Rosa nocturna")', { force: true });
    check('čip s 0 nejde stisknout (prázdný výsledek kliknutím nevznikne)', (await page.textContent('#library .filter-count')) === '3 z 5 písníZrušit');
    await page.click('#library .filter-chip:has-text("hotovo")');
    await waitFor(page, `document.querySelector('#library .filter-count').textContent === '2 z 5 písníZrušit'`);
    check('víc štítků = A zároveň (Dejavu + hotovo → Noční vlak, Kopec)', JSON.stringify(await page.evaluate(`[...document.querySelectorAll('#library .song-title')].map((x) => x.textContent)`)) === '["Noční vlak","Kopec"]');
    await shot(page, 't04-filtr-otevreny');
    await page.click('#library .filter-toggle');
    const closed = await page.evaluate(`({ t: (() => { const t = document.querySelector('#library .filter-toggle'); return t.querySelector('.filter-label').textContent + (t.querySelector('svg.ico-up') ? ' ▴' : t.querySelector('svg.ico-down') ? ' ▾' : ''); })(), chips: document.querySelectorAll('#library .filter-chip').length, count: document.querySelector('#library .filter-count').textContent })`);
    check('zavřený filtr: „Filtr: Dejavu, hotovo ▾“ a „2 z 5 písní [Zrušit]“ zůstane vidět', closed.t === 'Filtr: Dejavu, hotovo ▾' && closed.chips === 0 && closed.count === '2 z 5 písníZrušit', JSON.stringify(closed));
    await shot(page, 't05-filtr-zavreny');
    // Otevřená píseň mimo filtr: odebrat jí hotovo.
    await page.click('#editor .tag-chip:has-text("hotovo") .tag-x');
    await waitFor(page, `[...document.querySelectorAll('#library .song')].some((li) => /mimo filtr/.test(li.textContent))`);
    const outside = await page.evaluate(`({ songs: [...document.querySelectorAll('#library .song-title')].map((x) => x.textContent), count: document.querySelector('#library .filter-count').textContent, cur: document.querySelector('#library .song.current .song-meta').textContent })`);
    check('otevřená píseň zůstane v seznamu i mimo filtr, šedě „mimo filtr“; počet ji nezahrnuje',
      JSON.stringify(outside.songs) === '["Noční vlak","Kopec"]' && /mimo filtr/.test(outside.cur) && outside.count === '1 z 5 písníZrušit', JSON.stringify(outside));
    await shot(page, 't06-mimo-filtr');
    await page.click('#library .song-open >> text=Kopec');
    await waitFor(page, `lyriconDebug.song().t === 'Kopec'`);
    check('po přepnutí na jinou píseň píseň mimo filtr zmizí', JSON.stringify(await page.evaluate(`[...document.querySelectorAll('#library .song-title')].map((x) => x.textContent)`)) === '["Kopec"]');
    // Prázdný výsledek: Kopec přijde o hotovo, pak přepnout jinam.
    await page.click('#editor .tag-chip:has-text("hotovo") .tag-x');
    await page.evaluate('lyriconDebug.flush()');
    await page.click('.new-song');
    await page.click('.menu button:has-text("Prázdná")');
    await waitFor(page, `!!document.querySelector('#library .filter-empty')`);
    const none = await page.evaluate(`({ text: document.querySelector('#library .filter-empty').textContent, songs: document.querySelectorAll('#library .song').length })`);
    check('filtr nic nenajde: „Žádná píseň nemá všechny vybrané štítky.“ [Zrušit filtr]', none.text === 'Žádná píseň nemá všechny vybrané štítky.Zrušit filtr' && none.songs === 0, JSON.stringify(none));
    check('filtr nic nenajde: bez stavu prázdné knihovny (Tady budou tvoje písně / ukázková píseň)', !(await page.$('#library .lib-empty')) && !(await page.$('#library .demo-song')));
    await shot(page, 't07-filtr-prazdny');
    await page.click('#library .filter-clear');
    check('Zrušit filtr: všechny písně, bez „N z M“', (await page.$$('#library .song')).length === 5 && !(await page.$('#library .filter-count')) && (await filterToggle(page)) === 'Filtr podle štítků ▾');
    // Filtr přežije obnovení stránky (telefon kartu na pozadí zahodí a načte znovu): pamatuje si ho karta.
    const filterKey = `sessionStorage.getItem('lyricon:tag-filter')`;
    await page.click('#library .filter-toggle');
    await page.click('#library .filter-chip:has-text("Dejavu")');
    await page.click('#library .song-open >> text=Vítr');
    await waitFor(page, `lyriconDebug.song().t === 'Vítr'`);
    check('výběr filtru je v sessionStorage karty (ne v localStorage)',
      (await page.evaluate(filterKey)) === '["dejavu"]' && !(await page.evaluate(`Object.keys(localStorage).some((k) => /filter/.test(k))`)), String(await page.evaluate(filterKey)));
    await page.reload();
    await page.waitForSelector('html[data-ready="1"]');
    await waitFor(page, `!!document.querySelector('#library .filter-count')`, 5000).catch(() => {});
    const kept = await page.evaluate(`({ label: document.querySelector('#library .filter-label').textContent, count: (document.querySelector('#library .filter-count') || {}).textContent || null, songs: [...document.querySelectorAll('#library .song-title')].map((x) => x.textContent) })`);
    check('filtr přežije obnovení stránky (Filtr: Dejavu, jen písně s Dejavu)', kept.label === 'Filtr: Dejavu' && /^[1-4] z 5/.test(kept.count || ''), JSON.stringify(kept));
    // Štítek, který v knihovně už není, se po obnovení tiše vynechá.
    await page.evaluate(`sessionStorage.setItem('lyricon:tag-filter', JSON.stringify(['dejavu', 'už není']))`);
    await page.reload();
    await page.waitForSelector('html[data-ready="1"]');
    await waitFor(page, `!!document.querySelector('#library .filter-count')`, 5000).catch(() => {});
    check('obnovení: štítek mimo knihovnu se tiše vynechá, ostatní filtrují',
      (await page.textContent('#library .filter-label')) === 'Filtr: Dejavu' && (await page.evaluate(filterKey)) === '["dejavu"]', String(await page.evaluate(filterKey)));
    await page.click('#library .filter-count button');
    await waitFor(page, `document.querySelectorAll('#library .song').length === 5`);
    check('Zrušit filtr smaže výběr z úložiště karty', (await page.evaluate(filterKey)) === null);
    await page.reload();
    await page.waitForSelector('html[data-ready="1"]');
    await waitFor(page, `document.querySelectorAll('#library .song').length === 5`);
    check('po zrušení a obnovení stránky filtr nic nevybírá', (await filterToggle(page)) === 'Filtr podle štítků ▾' && !(await page.$('#library .filter-count')));
    // Poslední píseň se štítkem smazána: štítek z filtru vypadne.
    await page.click('#library .filter-toggle');
    await page.click('#library .filter-chip:has-text("Rosa nocturna")');
    await waitFor(page, `document.querySelector('#library .filter-count') && /^1 z 5/.test(document.querySelector('#library .filter-count').textContent)`);
    const rosaOn = `!!document.querySelector('#library .filter-count') && /^1 z 5/.test(document.querySelector('#library .filter-count').textContent) && document.querySelectorAll('#library .song').length <= 2 && document.querySelector('#library .filter-label').textContent === 'Filtr: Rosa nocturna'`;
    const rosaOff = `!document.querySelector('#library .filter-count') && document.querySelectorAll('#library .song').length === 5`;
    // Štítek na chvíli mimo knihovnu (jiná karta ho odebere a vrátí): po návratu filtr platí dál, ne všechny písně.
    {
      const { page: p2 } = await open(ctx, base);
      await p2.click('#library .song-open >> text=Zimní');
      await waitFor(p2, `lyriconDebug.song().t === 'Zimní'`);
      const before = await tags(p2);
      await p2.evaluate((g) => lyriconDebug.act({ type: 'setTags', tags: g }), before.filter((x) => x !== 'Rosa nocturna'));
      await p2.evaluate('lyriconDebug.flush()');
      const gone = await waitFor(page, rosaOff, 5000).then(() => true, () => false);
      await p2.evaluate((g) => lyriconDebug.act({ type: 'setTags', tags: g }), before);
      await p2.evaluate('lyriconDebug.flush()');
      const back = await waitFor(page, rosaOn, 5000).then(() => true, () => false);
      check('filtr: štítek odebraný a vrácený v jiné kartě – mezitím nefiltruje, po návratu filtr zase platí (ne všechny písně)', gone && back,
        JSON.stringify(await page.evaluate(`[document.querySelector('#library .filter-label').textContent, document.querySelectorAll('#library .song').length]`)));
      await p2.close();
    }
    // Totéž v této kartě: × u štítku otevřené písně a Vrátit.
    await page.click('#library .song-open >> text=Zimní');
    await waitFor(page, `lyriconDebug.song().t === 'Zimní'`);
    await page.click('#editor .tag-chip:has-text("Rosa nocturna") .tag-x');
    await waitFor(page, `!document.querySelector('#library .filter-count')`);
    await page.click('#toast button:has-text("Vrátit")');
    check('filtr: × u štítku a Vrátit – filtr podle vráceného štítku zase platí',
      await waitFor(page, rosaOn, 5000).then(() => true, () => false),
      JSON.stringify(await page.evaluate(`[document.querySelector('#library .filter-label').textContent, document.querySelectorAll('#library .song').length]`)));
    // Zpět na Vítr (mimo filtr) s filtrem Rosa nocturna, jako před touto částí.
    await page.click('#library .filter-cancel');
    await page.click('#library .song-open >> text=Vítr');
    await waitFor(page, `lyriconDebug.song().t === 'Vítr'`);
    await page.click('#library .filter-chip:has-text("Rosa nocturna")');
    await waitFor(page, rosaOn);
    await page.click('#library .song:has-text("Zimní") .song-menu');
    await page.click('.menu button:has-text("Smazat")');
    const confirm = await page.$('dialog[open] .danger');
    if (confirm) await confirm.click();
    await waitFor(page, `!document.querySelector('#library .filter-count') && ![...document.querySelectorAll('#library .filter-chip')].some((c) => /Rosa/.test(c.textContent))`);
    check('poslední píseň se štítkem smazaná: štítek z filtru zmizí a filtr se vypne', (await page.$$('#library .song')).length === 4);
    // Smazání vrácené (Vrátit): píseň je zpět a filtr podle jejího štítku zase platí.
    await page.click('#toast button:has-text("Vrátit")');
    check('smazání vrácené: filtr podle štítku vrácené písně zase platí', await waitFor(page, rosaOn, 5000).then(() => true, () => false),
      JSON.stringify(await page.evaluate(`[document.querySelector('#library .filter-label').textContent, document.querySelectorAll('#library .song').length]`)));
    // Zpátky na stav bez Zimní pro další části.
    await page.click('#library .song:has-text("Zimní") .song-menu');
    await page.click('.menu button:has-text("Smazat")');
    const confirm2 = await page.$('dialog[open] .danger');
    if (confirm2) await confirm2.click();
    await waitFor(page, `!document.querySelector('#library .filter-count') && document.querySelectorAll('#library .song').length === 4`);

    // ---------- 21f. Čtení, TXT, Oblíbené ne; Sdílet ano ----------
    await page.click('#library .song-open >> text=Vítr');
    await waitFor(page, `lyriconDebug.song().t === 'Vítr'`);
    await page.keyboard.press('Alt+3');
    const reader = await page.evaluate(`({ row: !!document.querySelector('#reader .tags-row, #reader .tag-chip'), text: document.getElementById('reader').textContent, txt: LC.text.toTxt(lyriconDebug.song()) })`);
    check('štítky nejsou v Čtení ani v TXT', !reader.row && !/rozepsáno|Dejavu/.test(reader.text) && !/rozepsáno|Dejavu/.test(reader.txt), JSON.stringify(reader).slice(0, 200));
    await page.keyboard.press('Alt+2');
    check('štítky nejsou v Oblíbených', !(await page.$('#favs .tags-row, #favs .tag-chip')));
    await page.keyboard.press('Alt+1');
    await page.click('#share');
    await page.waitForSelector('dialog.share-dialog[open]');
    check('Sdílet: upozornění zmiňuje štítky', /poznámky \(i s iniciálami\) a štítky\./.test(await page.textContent('.share-warn')));
    const link = await page.inputValue('.share-url');
    await page.keyboard.press('Escape');
    check('štítky: bez chyb konzole', errors.length === 0, errors.join(' | '));

    // ---------- 21g. odkaz se smíšeným tvarem (Hotovo/hotovo) ----------
    const ctxB = await newContext();
    const { page: b, errors: errB } = await open(ctxB, base);
    await b.click('#editor .line .text');
    await b.keyboard.type('Sníh padá');
    await b.evaluate(`(() => { lyriconDebug.act({ type: 'setTitle', t: 'Sníh' }); lyriconDebug.act({ type: 'setTags', tags: ['NÁPAD', 'zima'] }); })()`);
    const linkB = await b.evaluate(`(async () => { await lyriconDebug.flush(); return location.href; })()`);
    // V původním profilu je „nápad“ u 2 písní: otevřená píseň ukáže tvar knihovny, filtr počítá 3.
    await page.goto(linkB);
    await page.waitForSelector('html[data-ready="1"]');
    await waitFor(page, `lyriconDebug.song().t.startsWith('Sníh')`);
    await page.evaluate('lyriconDebug.flush()');
    await waitFor(page, `[...document.querySelectorAll('#library .song-title')].some((x) => x.textContent.startsWith('Sníh'))`);
    const mixed = await page.evaluate(`(() => { const t = document.querySelector('#library .filter-toggle'); if (t.getAttribute('aria-expanded') !== 'true') t.click(); return { chips: [...document.querySelectorAll('#editor .tag-chip .tag-text')].map((x) => x.textContent), stored: lyriconDebug.song().g,
      filter: [...document.querySelectorAll('#library .filter-chip')].map((c) => c.textContent).filter((x) => /nápad/i.test(x)) }; })()`);
    check('smíšené tvary z odkazu: zobrazí se tvar, který má víc písní (nápad), uložený tvar se nepřepíše, filtr jeden štítek',
      JSON.stringify(mixed.chips) === '["nápad","zima"]' && JSON.stringify(mixed.stored) === '["NÁPAD","zima"]' && JSON.stringify(mixed.filter) === '["nápad 3"]', JSON.stringify(mixed));
    await shot(page, 't13-smisene-tvary');
    check('odkaz z jiného profilu: bez chyb konzole', errB.length === 0, errB.join(' | '));
    void link;

    // ---------- 21h. telefon ----------
    const ctxP = await newContext({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const { page: p, errors: errP } = await open(ctxP, base);
    await p.tap('#editor .line .text');
    await p.keyboard.type('Ráno');
    const longTags = ['Dlouhý štítek číslo jedna ABCD', 'Druhý velmi dlouhý štítek XYZ', 'Dejavu', 'hotovo', 'setlist', 'Rosa nocturna', 'nápad', 'rozepsáno', 'kapela 🎸', 'koncert'];
    await p.evaluate((g) => { lyriconDebug.act({ type: 'setTitle', t: 'Ráno' }); lyriconDebug.act({ type: 'setTags', tags: g }); }, longTags);
    await p.evaluate('lyriconDebug.flush()');
    await p.waitForTimeout(200);
    const ph = await p.evaluate(`(() => { const r = (el) => el.getBoundingClientRect(); const chip = document.querySelector('#editor .tag-chip'); const x = chip.querySelector('.tag-x'); const xr = r(x); const before = getComputedStyle(x, '::before');
      const rows = [...document.querySelectorAll('#editor .tag-chip')].map(r); return { chipH: Math.round(r(chip).height), xW: Math.round(xr.width) + 12, xH: Math.round(xr.height) + 12, inset: before.top,
      maxRight: Math.max(...rows.map((q) => Math.round(q.right))), vw: innerWidth, scroll: document.documentElement.scrollWidth, max: (document.querySelector('#editor .tag-max') || {}).textContent }; })()`);
    check('telefon 320 px: 10 štítků po 30 znacích se zalamují, nic nepřetéká, čip 32 px, × 44×44 px, „Max. 10 štítků“',
      ph.chipH === 32 && ph.xW >= 44 && ph.xH >= 44 && ph.inset === '-6px' && ph.maxRight <= ph.vw && ph.scroll <= ph.vw && ph.max === 'Max. 10 štítků', JSON.stringify(ph));
    await shot(p, 't08-telefon-deset-stitku');
    await p.evaluate(`lyriconDebug.act({ type: 'setTags', tags: ['Dejavu', 'rozepsáno'] })`);
    await p.evaluate('lyriconDebug.flush()');
    await p.tap('#editor .tag-add');
    await p.keyboard.type('ro');
    await p.waitForTimeout(400);
    const pc = await p.evaluate(`(() => { const r = (el) => el.getBoundingClientRect(); const i = document.getElementById('tag-input'); const lb = document.getElementById('tag-options'); const o = lb.querySelector('.tag-option');
      return { inputW: Math.round(r(i).width), inputH: Math.round(r(i).height), vw: innerWidth, pos: getComputedStyle(lb).position, optH: o ? Math.round(r(o).height) : 0, below: Math.round(r(lb).top) >= Math.round(r(i).bottom) }; })()`);
    check('telefon: pole přes celou šířku (44 px), návrhy jako seznam pod ním (řádky 44 px)', pc.inputH >= 44 && pc.inputW >= pc.vw - 40 && pc.pos === 'static' && pc.optH >= 44 && pc.below, JSON.stringify(pc));
    await shot(p, 't09-telefon-naseptavac');
    await p.keyboard.press('Escape');
    await p.tap('#lib-toggle');
    await p.waitForSelector('#library .filter-toggle', { state: 'visible' });
    await p.waitForTimeout(300);
    await p.tap('#library .filter-toggle');
    const pf = await p.evaluate(`(() => { const hs = [...document.querySelectorAll('#library .filter-chip, #library .filter-toggle')].map((c) => Math.round(c.getBoundingClientRect().height)); return { min: Math.min(...hs), n: hs.length }; })()`);
    check('telefon: filtr v panelu knihovny, čipy a přepínač ≥ 44 px', pf.min >= 44 && pf.n === 3, JSON.stringify(pf));
    await p.tap('#library .filter-chip:has-text("Dejavu")');
    await p.waitForTimeout(200);
    await shot(p, 't10-telefon-filtr');
    check('telefon: bez chyb konzole', errP.length === 0, errP.join(' | '));

    // ---------- 21i. lišty po změně štítků od AI (skutečný most) ----------
    const { spawnBridge } = await import(pathToFileURL(path.join(__dirname, '..', 'mcp', 'test', 'helpers.js')).href);
    const br = spawnBridge([], { LYRICON_MCP_TEST: '1', LYRICON_MCP_TEST_CODE: CODE });
    bridges.push(br);
    await br.ready();
    await br.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude-code', version: '1' } });
    br.notify('notifications/initialized');
    const tool = async (name, args = {}) => {
      const r = await br.callTool(name, args);
      return { text: r.content[0].text, isError: !!r.isError, data: (() => { try { return JSON.parse(r.content[0].text); } catch { return null; } })() };
    };
    const ctxA = await newContext();
    const { page: a, errors: errA } = await open(ctxA, base);
    await a.click('#editor .line .text');
    await a.keyboard.type('Sníh padá');
    await a.evaluate(`lyriconDebug.act({ type: 'setTitle', t: 'Zimní' })`);
    await a.evaluate('lyriconDebug.flush()');
    await makeSong(a, 'Kopec', ['Dejavu']);
    await makeSong(a, 'Řeka', ['nápad']);
    await a.click('#library .song-open >> text=Zimní');
    await waitFor(a, `lyriconDebug.song().t === 'Zimní'`);
    await a.evaluate(`lyriconDebug.aiConnect(${JSON.stringify(CODE)})`);
    await waitFor(a, 'lyriconDebug.ai().connected', 10000);
    const zid = await a.evaluate('lyriconDebug.song().id');
    const r1 = await tool('lyricon_set_tags', { id: zid, add: ['HOTOVO'] });
    await waitToast(a, /^AI přidala štítek „HOTOVO“ k „Zimní“\.$/);
    const aiChip = await a.evaluate(`(() => { const c = document.querySelector('#editor .tag-chip.ai'); return c ? { text: c.textContent, mark: c.querySelector('.tag-ai').textContent, hidden: c.querySelector('.tag-ai').getAttribute('aria-hidden'), sr: (c.querySelector('.sr-only') || {}).textContent } : null; })()`);
    check('AI: štítek otevřené písně → lišta „AI přidala štítek „HOTOVO“ k „Zimní“.“ s Vrátit, čip s ✦',
      !r1.isError && !!aiChip && aiChip.mark === '✦' && aiChip.hidden === 'true' && aiChip.sr === ', přidala AI' && /HOTOVO/.test(aiChip.text) && (await a.evaluate(`[...document.querySelectorAll('#toast button')].map((b) => b.textContent).join()`)) === 'Vrátit', JSON.stringify([r1.text.slice(0, 120), aiChip]));
    await shot(a, 't11-ai-stitek');
    await a.click('#toast button');
    await waitFor(a, `(lyriconDebug.song().g || []).length === 0`);
    check('AI: Vrátit odebere štítek od AI', !(await a.$('#editor .tag-chip')));
    await tool('lyricon_set_tags', { id: zid, add: ['nápad', 'x'] });
    await waitFor(a, `(lyriconDebug.song().g || []).length === 2`);
    await tool('lyricon_set_tags', { id: zid, remove: ['x'] });
    await waitToast(a, /^AI odebrala štítek „x“ z „Zimní“\.$/);
    check('AI: odebrání → „AI odebrala štítek „x“ z „Zimní“.“', true);
    // Víc písní najednou (v 5 s): souhrnná lišta se Zobrazit a Vrátit. Nejdřív 5 s nic, ať se nepřičtou změny Zimní.
    await a.waitForTimeout(5100);
    const songs = (await tool('lyricon_list_songs')).data.songs;
    const kid = songs.find((s) => s.title === 'Kopec').id;
    const rid = songs.find((s) => s.title === 'Řeka').id;
    await tool('lyricon_set_tags', { id: kid, add: ['setlist'] });
    await tool('lyricon_set_tags', { id: rid, add: ['setlist'] });
    await waitToast(a, /^AI změnila štítky u 2 písní\.$/);
    check('AI: štítky víc písní najednou → „AI změnila štítky u 2 písní.“ [Zobrazit] [Vrátit]',
      (await a.evaluate(`[...document.querySelectorAll('#toast button')].map((b) => b.textContent).join()`)) === 'Zobrazit,Vrátit');
    await shot(a, 't12-ai-vic-pisni');
    await a.click('#toast button:has-text("Vrátit")');
    await waitFor(a, `(() => { const rows = [...document.querySelectorAll('#library .song')].map((li) => li.querySelector('.song-title').textContent + ' | ' + li.querySelector('.song-meta').textContent);
      return !rows.some((x) => /setlist/.test(x)) && rows.some((x) => /^Zimní \| .*· nápad$/.test(x)) && rows.some((x) => /^Kopec \| .*· Dejavu$/.test(x)); })()`, 8000)
      .catch(async (e) => { throw new Error(e.message + ' ' + JSON.stringify(await libRows(a))); });
    check('AI: Vrátit v souhrnné liště vrátí štítky obou písní, Zimní beze změny', true, JSON.stringify(await libRows(a)));
    // Neúspěšné pokusy o spojení s dalšími porty mostu loguje Chromium jako chybu (stejně jako smoke 20).
    const errA2 = errA.filter((e) => !/ERR_CONNECTION_REFUSED|WebSocket connection to 'ws:\/\/127\.0\.0\.1:4781\d\/' failed/.test(e));
    check('AI štítky: bez chyb konzole (kromě pokusů o další porty mostu)', errA2.length === 0, errA2.join(' | '));

    // ---------- 21j. WebMCP s falešným navigator.modelContext (skutečný WebMCP na atlasu není) ----------
    const ctxW = await newContext();
    await ctxW.addInitScript(() => {
      const tools = new Map();
      Object.defineProperty(navigator, 'modelContext', { configurable: true, value: { registerTool: (t) => { tools.set(t.name, t); return { unregister: () => tools.delete(t.name) }; } } });
      window.__webmcp = tools;
    });
    const { page: w, errors: errW } = await open(ctxW, base);
    const names = await w.evaluate('[...window.__webmcp.keys()]');
    check('WebMCP: s navigator.modelContext se zaregistrují akce lyriconu (bez lyricon_pair)', names.includes('lyricon_set_tags') && names.includes('lyricon_create_song') && !names.includes('lyricon_pair'), names.join(','));
    const wr = await w.evaluate(`window.__webmcp.get('lyricon_create_song').execute({ title: 'Zimní', text: 'Sníh padá', tags: ['setlist'] })`);
    await waitToast(w, /^AI vytvořila píseň „Zimní“\.$/);
    check('WebMCP: execute volá akci v kartě (píseň v knihovně se štítkem, lišta jako od AI)', !wr.isError && (await libRows(w)).some((x) => /^Zimní \| .*· setlist$/.test(x)), JSON.stringify(wr).slice(0, 160));
    check('WebMCP: bez chyb konzole', errW.length === 0, errW.join(' | '));
    // Rozbité navigator.modelContext (registerTool hází): start aplikace doběhne (review štítků D1).
    const ctxW2 = await newContext();
    await ctxW2.addInitScript(() => {
      Object.defineProperty(navigator, 'modelContext', { configurable: true, value: { registerTool: () => { throw new Error('rozbité WebMCP'); }, provideContext: () => { throw new Error('rozbité WebMCP'); } } });
    });
    const { page: w2, errors: errW2 } = await open(ctxW2, base);
    await w2.click('#editor .line .text');
    await w2.keyboard.type('Pořád to jde');
    check('WebMCP hází při registraci: aplikace nastartuje (data-ready), jde psát, bez chyby stránky',
      (await w2.evaluate('lyriconDebug.song().r')) !== undefined && /Pořád to jde/.test(await w2.evaluate('document.querySelector("#editor .line .text").value')) && errW2.length === 0, errW2.join(' | '));
  } finally {
    for (const br of bridges) {
      try {
        br.child.stdin.end();
        br.child.kill();
      } catch {
        /* už skončil */
      }
    }
    for (const c of contexts) await c.close().catch(() => {});
  }
};
