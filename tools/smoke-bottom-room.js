// Smoke 33 – místo pod písní po zmizení lišty dole (telefon): stránka u dna neposkočí. Delší testovací píseň
// (5 slok po 6 dlouhých řádcích, poslední sloka 2 řádky se dvěma kombinacemi). Na 390 px s dotykem, stránka
// odscrollovaná na dno: Použít kombinaci → lišta s Vrátit a místo 200 px pod písní; lišta zmizí po 10 s →
// scrollY i poloha řádku beze změny, místo zůstává; znovu lišta a zmizení změnou varianty v kartě kombinace →
// beze skoku; odscrollování nahoru → místo pryč, obsah na obrazovce se nepohne; návrat na dno → dno bez
// místa, bez skoku. Přepnutí pohledu a jiná píseň (i s viditelnou lištou) místo odeberou. Počítač 1280 px: lišta místo nepřidá.
// Jen sekce 33: SMOKE_ONLY=33.
'use strict';

const PARTS = 5;
const LINES = 6;
const TOL = 2;

/**
 * Nahradí otevřenou píseň delší testovací písní. Vrací řádky poslední sloky a její kombinace.
 * @param {any} page
 */
async function setup(page) {
  await page.waitForSelector('.line .text');
  return page.evaluate(({ PARTS, LINES }) => {
    const D = /** @type {any} */ (globalThis).lyriconDebug;
    const old = D.song().p.map((/** @type {any} */ p) => p.i);
    const parts = Array.from({ length: PARTS }, (_, k) => ({
      t: 'Sloka ' + (k + 1),
      lines: Array.from({ length: k === PARTS - 1 ? 2 : LINES }, (_, j) => 'Sloka ' + (k + 1) + ', řádek ' + (j + 1) + ' – delší text, který se na telefonu zalomí do dvou řádků'),
    }));
    D.act({ type: 'insertParts', index: 0, parts });
    for (const pid of old) D.act({ type: 'deletePart', part: pid });
    const last = D.song().p[D.song().p.length - 1];
    const [l1, l2] = last.r;
    for (const lid of [l1, l2]) D.act({ type: 'addVariant', line: lid, x: D.song().a[D.song().r[lid].m].x + ' (2. znění)' });
    const s = D.song();
    const a = D.act({ type: 'addCombo', m: { [l1]: s.r[l1].v[0], [l2]: s.r[l2].v[1] } }).created[0];
    const b = D.act({ type: 'addCombo', m: { [l1]: s.r[l1].v[1], [l2]: s.r[l2].v[0] } }).created[0];
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    return { l1, l2, a, b };
  }, { PARTS, LINES });
}

/** Stav stránky: scrollY, poloha řádku `lid` na obrazovce, výška dokumentu, třída místa, lišta. @param {any} page @param {string} lid */
function state(page, lid) {
  return page.evaluate((l) => {
    const row = document.querySelector(`#editor [data-line="${l}"]`);
    const round = (/** @type {number} */ x) => Math.round(x * 10) / 10;
    return {
      y: round(scrollY),
      top: row ? round(row.getBoundingClientRect().top) : null,
      h: document.documentElement.scrollHeight,
      room: document.body.classList.contains('bottom-room'),
      pad: getComputedStyle(/** @type {Element} */ (document.querySelector('.layout'))).paddingBottom,
      toast: !document.getElementById('toast').classList.contains('hidden'),
      atBottom: Math.abs(scrollY + innerHeight - document.documentElement.scrollHeight) <= 1,
    };
  }, lid);
}

/** Dva snímky a chvíle navíc. @param {any} page */
async function settle(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.waitForTimeout(150);
}

/** @param {any} page */
async function toBottom(page) {
  await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
  await settle(page);
}

/** @param {any} a @param {any} b */
const still = (a, b) => Math.abs(a.y - b.y) <= TOL && a.top !== null && b.top !== null && Math.abs(a.top - b.top) <= TOL;

/** @param {any} t pomocníci ze smoke.js */
module.exports = async function smokeBottomRoom(t) {
  const { browser, fileUrl, check, open, shot, waitFor } = t;
  const chip = (cid) => `#editor .chip[data-combo="${cid}"]`;

  // ---------- telefon 390 × 844 ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const { page: p, errors } = await open(ctx, fileUrl);
    const ids = await setup(p);
    const tall = await p.evaluate(() => document.documentElement.scrollHeight > 2 * innerHeight);
    const s0 = await state(p, ids.l2);
    check('33: testovací píseň je delší než dvě obrazovky, bez lišty bez místa pod písní', tall && !s0.room && s0.pad !== '200px', JSON.stringify({ tall, s0 }));

    // 1. Použít kombinaci A čipem na dně → lišta, místo 200 px.
    await toBottom(p);
    await p.tap(chip(ids.a));
    await waitFor(p, `document.querySelector('${chip(ids.a)}.on') !== null && !document.getElementById('toast').classList.contains('hidden')`);
    await toBottom(p);
    const s1 = await state(p, ids.l2);
    check('33: 390 px: Použít kombinaci na dně → lišta a místo 200 px pod písní', s1.toast && s1.room && s1.pad === '200px' && s1.atBottom, JSON.stringify(s1));
    await shot(p, 'rd1-telefon-lista');

    // 2. lišta zmizí po 10 s → stránka se nepohne, místo zůstane.
    await waitFor(p, `document.getElementById('toast').classList.contains('hidden')`, 13000);
    await settle(p);
    const s2 = await state(p, ids.l2);
    check(`33: 390 px: lišta zmizí po 10 s – scrollY i řádek na místě (≤ ${TOL} px), místo pod písní zůstane`,
      !s2.toast && s2.room && s2.h === s1.h && still(s1, s2), JSON.stringify({ s1, s2 }));
    await shot(p, 'rd2-telefon-po-liste');

    // 3. odscrollování nahoru: místo pryč, obsah na obrazovce se nepohne (jen o odscrollovanou vzdálenost).
    const ref = await p.evaluate((l) => /** @type {Element} */ (document.querySelector(`#editor [data-line="${l}"]`)).getBoundingClientRect().top, ids.l1);
    await p.evaluate(() => scrollBy({ top: -500, behavior: 'instant' }));
    await settle(p);
    const s5 = await state(p, ids.l1);
    check(`33: 390 px: odscrollování 500 px nahoru – místo pod písní pryč, scrollY i obsah posunuté přesně o 500 px (≤ ${TOL} px)`,
      !s5.room && s5.pad !== '200px' && Math.abs(s2.y - 500 - s5.y) <= TOL && s5.top !== null && Math.abs(ref + 500 - s5.top) <= TOL,
      JSON.stringify({ s2, ref, s5 }));
    // 4. návrat na dno: dokument kratší o místo, žádné nové místo, bez skoku.
    await toBottom(p);
    const s6 = await state(p, ids.l2);
    await p.waitForTimeout(300);
    const s6b = await state(p, ids.l2);
    check('33: 390 px: návrat na dno – místo pryč, dokument kratší, stránka stojí',
      !s6.room && s6.atBottom && s6.h < s2.h && still(s6, s6b), JSON.stringify({ s2, s6, s6b }));
    await shot(p, 'rd3-telefon-dno-bez-mista');

    // 5. znovu lišta (Použít kombinaci B na dně), karta kombinace B otevřená a stránka zase na dně, změna varianty
    // v kartě → lišta zmizí, beze skoku.
    await toBottom(p);
    await p.tap(chip(ids.b));
    await waitFor(p, `document.querySelector('${chip(ids.b)}.on') !== null && !document.getElementById('toast').classList.contains('hidden')`);
    await p.tap(chip(ids.b));
    await p.waitForSelector(`#panel .combo-card[data-combo="${ids.b}"]`);
    await toBottom(p);
    const s3 = await state(p, ids.l2);
    await p.selectOption(`#panel .combo-card .combo-row[data-combo-line="${ids.l2}"] .combo-variant`, { index: 1 });
    await waitFor(p, `document.getElementById('toast').classList.contains('hidden')`);
    await settle(p);
    const s3b = await state(p, ids.l2);
    check(`33: 390 px: změna varianty v kartě kombinace schová lištu – scrollY i řádek na místě (≤ ${TOL} px)`,
      s3.toast && s3.atBottom && !s3b.toast && still(s3, s3b), JSON.stringify({ s3, s3b }));
    await p.tap('#panel .combo-close');
    await waitFor(p, `!document.body.classList.contains('sheet-open')`);
    // 6. odscrollování ještě s lištou: místo zůstává, dokud je lišta vidět.
    await p.tap(chip(ids.a));
    await waitFor(p, `!document.getElementById('toast').classList.contains('hidden')`);
    await p.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    await settle(p);
    const s7 = await state(p, ids.l2);
    check('33: 390 px: s viditelnou lištou místo zůstává i odscrollované nahoře', s7.toast && s7.room, JSON.stringify(s7));
    // 7. přepnutí pohledu bez lišty místo odebere (lišta schovaná, stránka zůstala u dna).
    await toBottom(p);
    await waitFor(p, `document.getElementById('toast').classList.contains('hidden')`, 13000);
    const s8 = await state(p, ids.l2);
    await p.tap('.bottom-bar [data-view="r"]');
    await waitFor(p, `document.body.dataset.mode === 'r'`);
    const s9 = await state(p, ids.l2);
    check('33: 390 px: přepnutí na Čtení odebere místo pod písní', s8.room && !s9.room, JSON.stringify({ s8, s9 }));
    // 8. jiná píseň (nová prázdná z knihovny) místo odebere, i když je lišta ještě vidět.
    await p.tap('.bottom-bar [data-view="e"]');
    await p.waitForSelector('#editor .line .text');
    await toBottom(p);
    await p.tap(chip(ids.b));
    await waitFor(p, `document.querySelector('${chip(ids.b)}.on') !== null && !document.getElementById('toast').classList.contains('hidden')`);
    const s10 = await state(p, ids.l2);
    const prev = await p.evaluate(() => /** @type {any} */ (globalThis).lyriconDebug.song().id);
    await p.tap('#lib-toggle');
    await p.tap('#library .new-song');
    await p.tap('.menu button:has-text("Prázdná")');
    await waitFor(p, `lyriconDebug.song().id !== ${JSON.stringify(prev)} && document.querySelectorAll('#editor .line').length === 1`);
    await settle(p);
    const s11 = await state(p, ids.l2);
    check('33: 390 px: jiná píseň odebere místo pod písní i s viditelnou lištou', s10.room && s10.toast && !s11.room && s11.pad !== '200px' && !s11.toast,
      JSON.stringify({ s10, s11 }));
    check('33: 390 px: bez chyb konzole', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---------- počítač 1280 × 800: beze změny ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const { page: p, errors } = await open(ctx, fileUrl);
    const ids = await setup(p);
    const pad0 = await p.evaluate(() => getComputedStyle(/** @type {Element} */ (document.querySelector('.layout'))).paddingBottom);
    await p.click(chip(ids.a));
    await waitFor(p, `!document.getElementById('toast').classList.contains('hidden')`);
    const pad1 = await p.evaluate(() => getComputedStyle(/** @type {Element} */ (document.querySelector('.layout'))).paddingBottom);
    check('33: 1280 px: lišta nepřidá místo pod písní', pad0 === pad1, JSON.stringify({ pad0, pad1 }));
    check('33: 1280 px: bez chyb konzole', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
};
