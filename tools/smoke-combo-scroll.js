// Smoke 31 – přepnutí kombinace nechá stránku na místě (chyba: na telefonu po přepnutí skok na začátek).
// Delší testovací píseň jen pro tento test: 6 slok po 6 dlouhých řádcích, v každé sloce šest kombinací
// (poslední sloka jen 2) nad 1. a 2. řádkem (na telefonu se řádek čipů posouvá do strany). Odscrollováno na 3. sloku: přepnutí
// čipem nad slokou, z panelu řádku (⋯ → V kombinacích → Použít) a z karty kombinace (výběr varianty,
// Použít) na 390 px s dotykem, čip a karta na počítači 1280 px. Přepnutý čip se na obrazovce nesmí
// posunout svisle ani vodorovně o víc než 4 px. Enter na čipu (390 px) a klik (1280 px) vrátí fokus na přepnutý
// čip (po Enter bez náhledu, editor bez .previewing). Poslední sloka se stránkou odscrollovanou na dno (obě šířky):
// čip po přepnutí do 4 px. Jen sekce 31: SMOKE_ONLY=31.
'use strict';

const PARTS = 6;
const LINES = 6;
const TOL = 4;
/** Kombinace v každé sloce: název → varianta 1. a 2. řádku. */
const COMBOS = [['A', 0, 0], ['B', 1, 1], ['C', 2, 2], ['D', 0, 1], ['E', 1, 2], ['F', 2, 0]];

/**
 * Nahradí otevřenou píseň delší testovací písní. Vrací všechny sloky: id části, řádky, id kombinací podle názvu.
 * @param {any} page
 */
async function setup(page) {
  await page.waitForSelector('.line .text');
  return page.evaluate(({ PARTS, LINES, COMBOS }) => {
    const D = /** @type {any} */ (globalThis).lyriconDebug;
    const old = D.song().p.map((/** @type {any} */ p) => p.i);
    // Poslední sloka jen se dvěma řádky: i na telefonu je na dně stránky vidět její řádek čipů.
    const parts = Array.from({ length: PARTS }, (_, k) => ({
      t: 'Sloka ' + (k + 1),
      lines: Array.from({ length: k === PARTS - 1 ? 2 : LINES }, (_, j) => 'Sloka ' + (k + 1) + ', řádek ' + (j + 1) + ' – delší text, který se na telefonu zalomí do dvou řádků'),
    }));
    D.act({ type: 'insertParts', index: 0, parts });
    for (const pid of old) D.act({ type: 'deletePart', part: pid });
    const out = [];
    for (const part of D.song().p) {
      const [l1, l2] = part.r;
      for (const lid of [l1, l2]) {
        for (const k of [2, 3]) D.act({ type: 'addVariant', line: lid, x: D.song().a[D.song().r[lid].m].x + ' (' + k + '. znění)' });
      }
      const s = D.song();
      /** @type {Record<string, string>} */
      const ids = {};
      for (const [t, v1, v2] of COMBOS) {
        const res = D.act({ type: 'addCombo', m: { [l1]: s.r[l1].v[v1], [l2]: s.r[l2].v[v2] } });
        D.act({ type: 'renameCombo', combo: res.created[0], t: 'Kombinace ' + t });
        ids[t] = res.created[0];
      }
      out.push({ part: part.i, lines: part.r, c: ids });
    }
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    return out;
  }, { PARTS, LINES, COMBOS });
}

/** @param {string} cid */
const chip = (cid) => `#editor .chip[data-combo="${cid}"]`;

/** Poloha prvku na obrazovce a jestli je celý v okně. @param {any} page @param {string} sel */
function posOf(page, sel) {
  return page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const round = (/** @type {number} */ x) => Math.round(x * 10) / 10;
    return { top: round(r.top), left: round(r.left), inView: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, scrollY: round(scrollY) };
  }, sel);
}

/** Stejné místo na obrazovce (±TOL svisle i vodorovně). @param {any} a @param {any} b */
const same = (a, b) => !!a && !!b && Math.abs(a.top - b.top) <= TOL && Math.abs(a.left - b.left) <= TOL;

/**
 * Prvek na `y` px od horního okraje okna; čip i do viditelné části svého řádku čipů (vpravo).
 * @param {any} page @param {string} sel @param {number} y
 */
async function bring(page, sel, y) {
  await page.evaluate(({ s, y }) => {
    const el = /** @type {HTMLElement} */ (document.querySelector(s));
    const row = el.closest('.chips');
    if (row) row.scrollLeft += el.getBoundingClientRect().right - (innerWidth - 24);
    scrollBy({ top: el.getBoundingClientRect().top - y, behavior: 'instant' });
  }, { s: sel, y });
  await page.waitForTimeout(100);
}

/** Řádek čipů posune tak, aby čip byl vidět u pravého okraje (svislá poloha stránky se nemění). @param {any} page @param {string} sel */
async function rowTo(page, sel) {
  await page.evaluate((s) => {
    const el = /** @type {HTMLElement} */ (document.querySelector(s));
    const row = /** @type {HTMLElement} */ (el.closest('.chips'));
    row.scrollLeft += el.getBoundingClientRect().right - (innerWidth - 24);
  }, sel);
  await page.waitForTimeout(100);
}

/**
 * Fokus je na čipu `cid`; s `noPreview` editor navíc neukazuje náhled kombinace (po kliku myší náhled
 * zapne najetí myši na nový čip, stejně jako před opravou).
 * @param {any} page @param {string} cid @param {boolean} [noPreview]
 */
function focusOn(page, cid, noPreview = false) {
  return page.evaluate(({ c, np }) => {
    const a = document.activeElement;
    return !!a && a.matches(`.chip[data-combo="${c}"]`) && !(np && document.getElementById('editor').classList.contains('previewing'));
  }, { c: cid, np: noPreview });
}

/**
 * Poslední sloka, stránka odscrollovaná na dno: přepnutí čipem nechá čip na místě (≤ TOL).
 * @param {any} page @param {any} last poslední sloka ze setup @param {(p: any, sel: string) => Promise<void>} press
 * @returns {Promise<{ ok: boolean, info: string }>}
 */
async function bottomCase(page, last, press) {
  const sel = chip(last.c.E);
  await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
  await page.waitForTimeout(100);
  await rowTo(page, sel);
  const before = await posOf(page, sel);
  const atBottom = await page.evaluate(() => Math.abs(scrollY + innerHeight - document.documentElement.scrollHeight) <= 1);
  await press(page, sel);
  await waitForOn(page, sel);
  await settle(page);
  const after = await posOf(page, sel);
  return { ok: atBottom && !!before && before.inView && same(before, after), info: JSON.stringify({ atBottom, before, after }) };
}

/** Čeká, až je čip použitý. @param {any} page @param {string} sel */
async function waitForOn(page, sel) {
  await page.waitForSelector(sel + '.on', { state: 'attached', timeout: 5000 });
}

/** Dva snímky a chvíle navíc, ať doběhnou requestAnimationFrame po překreslení. @param {any} page */
async function settle(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.waitForTimeout(150);
}

/** @param {any} t pomocníci ze smoke.js */
module.exports = async function smokeComboScroll(t) {
  const { browser, fileUrl, check, open, shot, waitFor } = t;
  const isOn = (p, cid) => p.evaluate((c) => !!document.querySelector(`#editor .chip.on[data-combo="${c}"]`), cid);

  // ---------- telefon 390 × 844 ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const { page: p, errors } = await open(ctx, fileUrl);
    const all = await setup(p);
    const s3 = all[2];
    const geo = await p.evaluate((pid) => {
      const row = /** @type {HTMLElement} */ (document.querySelector(`#editor .part[data-part="${pid}"] .chips`));
      return { tall: document.documentElement.scrollHeight > 3 * innerHeight, rowScrolls: row.scrollWidth > row.clientWidth + 40 };
    }, s3.part);
    check('31: testovací píseň má víc než tři obrazovky a řádek čipů 3. sloky se na telefonu posouvá do strany', geo.tall && geo.rowScrolls, JSON.stringify(geo));

    // 1. čip nad 3. slokou: Kombinace F (konec řádku čipů), pak E.
    for (const name of ['F', 'E']) {
      const sel = chip(s3.c[name]);
      await bring(p, sel, 400);
      const before = await posOf(p, sel);
      await p.tap(sel);
      await waitFor(p, `document.querySelector('${sel}.on') !== null`);
      await settle(p);
      const after = await posOf(p, sel);
      check(`31: 390 px: klepnutí na čip ${name} nad 3. slokou použije kombinaci, čip zůstane na místě a vidět (≤ ${TOL} px)`,
        same(before, after) && after.inView, JSON.stringify({ before, after }));
      if (name === 'F') await shot(p, 'ks1-telefon-cip');
    }

    // 1b. Enter na čipu C (klávesnice): fokus zůstane na přepnutém čipu, bez náhledu, stránka i čip na místě.
    {
      const sel = chip(s3.c.C);
      await bring(p, sel, 400);
      await p.focus(sel);
      const before = await posOf(p, sel);
      await p.keyboard.press('Enter');
      await waitFor(p, `document.querySelector('${sel}.on') !== null`);
      await settle(p);
      const after = await posOf(p, sel);
      const focused = await focusOn(p, s3.c.C, true);
      check(`31: 390 px: Enter na čipu C použije kombinaci, fokus zůstane na čipu C (bez náhledu), stránka i čip na místě (≤ ${TOL} px)`,
        focused && same(before, after) && Math.abs(before.scrollY - after.scrollY) <= TOL, JSON.stringify({ focused, before, after }));
      await p.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).blur());
    }

    // 2. panel řádku: ⋯ u 1. řádku 3. sloky → V kombinacích → Kombinace D → Použít (řádek čipů posunutý k D).
    const l1 = `#editor [data-line="${s3.lines[0]}"]`;
    await bring(p, l1, 250);
    await p.tap(`${l1} .text`);
    await p.tap(`${l1} .more`);
    await p.waitForSelector('body.sheet-open');
    await p.tap(`#panel .combo-open[data-combo="${s3.c.D}"]`);
    await p.waitForSelector(`#panel .combo-card[data-combo="${s3.c.D}"] .apply`);
    await settle(p);
    await rowTo(p, chip(s3.c.D));
    const beforeP = await posOf(p, chip(s3.c.D));
    const lineP = await posOf(p, l1);
    await p.tap('#panel .combo-card .apply');
    await waitFor(p, `document.querySelector('${chip(s3.c.D)}.on') !== null`);
    await settle(p);
    const afterP = await posOf(p, chip(s3.c.D));
    const lineP2 = await posOf(p, l1);
    check(`31: 390 px: Použít v kartě otevřené z panelu řádku – čip i řádek 3. sloky zůstanou na místě (≤ ${TOL} px)`,
      same(beforeP, afterP) && same(lineP, lineP2), JSON.stringify({ beforeP, afterP, lineP, lineP2 }));
    await shot(p, 'ks2-telefon-panel-radku');
    await p.tap('#panel .combo-close');
    await waitFor(p, `!document.body.classList.contains('sheet-open')`);

    // 3. karta kombinace z čipu: použitý čip D otevře kartu, změna varianty, pak Použít v kartě.
    const selD = chip(s3.c.D);
    await bring(p, selD, 400);
    const beforeC = await posOf(p, selD);
    await p.tap(selD);
    await p.waitForSelector(`#panel .combo-card[data-combo="${s3.c.D}"]`);
    await settle(p);
    const afterC = await posOf(p, selD);
    check(`31: 390 px: klepnutí na použitý čip otevře kartu kombinace, čip zůstane na místě a vidět (≤ ${TOL} px)`,
      same(beforeC, afterC) && afterC.inView, JSON.stringify({ beforeC, afterC }));
    await p.selectOption(`#panel .combo-card .combo-row[data-combo-line="${s3.lines[1]}"] .combo-variant`, { index: 0 });
    await p.waitForSelector('#panel .combo-card .apply');
    await settle(p);
    const afterV = await posOf(p, selD);
    check(`31: 390 px: změna varianty v kartě kombinace – čip zůstane na místě (≤ ${TOL} px)`, same(beforeC, afterV) && !(await isOn(p, s3.c.D)),
      JSON.stringify({ beforeC, afterV }));
    await p.tap('#panel .combo-card .apply');
    await waitFor(p, `document.querySelector('${selD}.on') !== null`);
    await settle(p);
    const afterK = await posOf(p, selD);
    check(`31: 390 px: Použít v kartě kombinace – čip zůstane na místě (≤ ${TOL} px)`, same(beforeC, afterK), JSON.stringify({ beforeC, afterK }));
    await shot(p, 'ks3-telefon-karta');
    // 4. poslední sloka, stránka na dně (karta zavřená – otevřený sheet přidává editoru místo dole).
    {
      await p.tap('#panel .combo-close');
      await waitFor(p, `!document.body.classList.contains('sheet-open')`);
      const r = await bottomCase(p, all[PARTS - 1], (pg, sel) => pg.tap(sel));
      check(`31: 390 px: poslední sloka, stránka odscrollovaná na dno – čip po přepnutí na místě (≤ ${TOL} px)`, r.ok, r.info);
      await shot(p, 'ks5-telefon-dno');
    }
    check('31: 390 px: bez chyb konzole', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---------- počítač 1280 × 800 ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const { page: p, errors } = await open(ctx, fileUrl);
    const all = await setup(p);
    const s3 = all[2];
    const selF = chip(s3.c.F);
    await bring(p, selF, 400);
    const before = await posOf(p, selF);
    await p.click(selF);
    await waitFor(p, `document.querySelector('${selF}.on') !== null`);
    await settle(p);
    const after = await posOf(p, selF);
    const focusedF = await focusOn(p, s3.c.F);
    check(`31: 1280 px: klik na čip F nad 3. slokou – čip zůstane na místě (≤ ${TOL} px), fokus na čipu F`, same(before, after) && focusedF,
      JSON.stringify({ before, after, focusedF }));
    // Karta z pravého panelu řádku: Použít Kombinaci A.
    await p.click(`#editor [data-line="${s3.lines[0]}"] .text`);
    await p.click(`#panel .combo-open[data-combo="${s3.c.A}"]`);
    await p.waitForSelector(`#panel .combo-card[data-combo="${s3.c.A}"] .apply`);
    await settle(p);
    const beforeK = await posOf(p, chip(s3.c.A));
    await p.click('#panel .combo-card .apply');
    await waitFor(p, `document.querySelector('${chip(s3.c.A)}.on') !== null`);
    await settle(p);
    const afterK = await posOf(p, chip(s3.c.A));
    check(`31: 1280 px: Použít v kartě kombinace z panelu řádku – čip zůstane na místě (≤ ${TOL} px)`, same(beforeK, afterK), JSON.stringify({ beforeK, afterK }));
    await shot(p, 'ks4-pocitac');
    {
      const r = await bottomCase(p, all[PARTS - 1], (pg, sel) => pg.click(sel));
      check(`31: 1280 px: poslední sloka, stránka odscrollovaná na dno – čip po přepnutí na místě (≤ ${TOL} px)`, r.ok, r.info);
    }
    check('31: 1280 px: bez chyb konzole', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
};
