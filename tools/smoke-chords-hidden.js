// Smoke 43 – akordy v této písni (pole písně kh, docs/url-format.md kap. 2c). Kontroly: panel Píseň →
// Akordy v této písni nahoře, Zobrazit akordy s větou „Všechny písně na tomto zařízení.“ jen u zapnuté
// písně; Tab + Mezera schová akordy a fokus zůstane na přepínači; ve schované písni zmizí nastavení
// zobrazení i odznak transpozice, zůstane Zapsat akord a věta; Psaní, Čtení, Oblíbené a kombinace bez
// akordů, TXT jen text, druhá píseň s akordy dál; Zpět / Znovu; obnovení stránky a odkaz v novém profilu
// pole přenesou; Alt+Shift+K ve schované písni ohlásí, kde se akordy zapnou, a v jiné písni akordy zmizí;
// zápis Alt+K Am ␣ G ⏎ akordy zapne, jeden toast až po zavření bubliny, jedno Zpět vrátí akord
// i schování (i s vypnutým zařízením); schovaná píseň s transpozicí: hláška „schované a transponované“ v panelu,
// pásu i toastu; smazání akordu ve schované písni nic nezapne; zpěvník: Jen píseň → Bez akordů (neukládá se), S akordy → věta
// o schované písni bez volby transpozice, víc písní → „U 1 písně jsou akordy schované.“; 1280 světlý a 390 tmavý.
// Jen sekce 43: SMOKE_ONLY=43.
'use strict';

const fs = require('node:fs');

const LINES = ['Když Praha spí a Eva jde', 'domů přes most, kde lampy blikají', 'ticho je tu všude'];
const HIDDEN_HERE = 'Akordy v této písni jsou schované. Zapneš je v Píseň → Akordy v této písni.';
const HIDDEN_KEY = 'Akordy v této písni jsou schované a transponované (+2). Pro zápis je vrať do původní tóniny.';

/** @param {any} t pomocníci ze smoke.js */
module.exports = async function smokeChordsHidden(t) {
  const { browser, port, check, open, shot, waitFor } = t;
  const base = `http://127.0.0.1:${port}/sub/dir/index.html`;

  /** Otevřená píseň → testovací text s akordy na prvních dvou řádcích. @param {any} page @param {string} title */
  const fill = (page, title) => page.evaluate(([lines, ti]) => {
    const D = /** @type {any} */ (globalThis).lyriconDebug;
    const old = D.song().p.map((/** @type {any} */ p) => p.i);
    D.act({ type: 'insertParts', index: 0, parts: [{ t: 'Sloka 1', lines }] });
    for (const pid of old) D.act({ type: 'deletePart', part: pid });
    for (const k of ['st', 'sy']) if (D.song()[k]) D.act({ type: k === 'st' ? 'setStressMode' : 'setSyllableMode', on: false });
    D.act({ type: 'setTitle', t: ti });
    const s = D.song();
    const [l1, l2] = s.p[0].r;
    D.act({ type: 'setChords', variant: s.r[l1].m, k: [[0, 'Am'], [5, 'G'], [15, 'C']] });
    D.act({ type: 'setChords', variant: s.r[l2].m, k: [[0, 'F'], [5, 'E']] });
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    return /** @type {string[]} */ (D.song().p[0].r);
  }, [LINES, title]);

  /** Nová prázdná píseň z knihovny. @param {any} page */
  async function newSong(page) {
    const prev = await page.evaluate('lyriconDebug.song().id');
    if (await page.evaluate('innerWidth < 760')) {
      await page.tap('#lib-toggle');
      await page.waitForTimeout(300);
    }
    await page.click('.new-song');
    await page.click('.menu button:has-text("Prázdná")');
    await waitFor(page, `lyriconDebug.song().id !== ${JSON.stringify(prev)} && !!document.querySelector('#editor .line .text')`);
  }

  /** Otevře píseň z knihovny. @param {any} page @param {string} id */
  async function openSong(page, id) {
    if (await page.evaluate('innerWidth < 760')) {
      await page.tap('#lib-toggle');
      await page.waitForTimeout(300);
    }
    await page.click(`#library li[data-song="${id}"] .song-open`);
    await waitFor(page, `lyriconDebug.song().id === ${JSON.stringify(id)}`);
  }

  /** @param {any} page */
  const songState = (page) => page.evaluate(() => {
    const s = /** @type {any} */ (globalThis).lyriconDebug.song();
    return { kh: s.kh, ed: document.querySelectorAll('#editor .stress-layer .ch').length };
  });
  /** @param {any} page */
  const focusKey = (page) => page.evaluate(() => /** @type {HTMLElement | null} */ (document.activeElement)?.dataset.focus || '');
  /** Sekce Akordy v panelu Píseň. @param {any} page */
  const panel = (page) => page.evaluate(() => {
    const sec = document.querySelector('#panel section[aria-labelledby="sp-h-chords"]');
    const sw = /** @type {HTMLInputElement | null} */ (sec && sec.querySelector('[data-focus="cp:song"]'));
    const show = sec && sec.querySelector('[data-focus="cp:show"]');
    const labs = sec ? [...sec.querySelectorAll('.cp-lab')].map((e) => (e.firstChild && e.firstChild.textContent) || '') : [];
    return {
      write: !!(sec && sec.querySelector('.sp-write')), sw: sw ? sw.checked : null, swLabel: sw ? sw.closest('label')?.textContent : '', show: !!show,
      showHint: sec?.querySelector('.cp-show-hint')?.textContent || '', hidden: sec?.querySelector('.sp-hidden')?.textContent || '', labs,
      order: sec ? [...sec.querySelectorAll('[data-focus]')].map((e) => /** @type {HTMLElement} */ (e).dataset.focus) : [],
      badge: !!document.querySelector('#song-btn .badge'), btnLabel: document.getElementById('song-btn')?.getAttribute('aria-label'),
    };
  });
  /** @param {any} page */
  const live = (page) => page.waitForTimeout(120).then(() => page.textContent('#live'));
  /** Počítadlo zobrazených toastů s textem (MutationObserver). @param {any} page */
  const countToasts = (page) => page.evaluate(() => {
    const w = /** @type {any} */ (window);
    w.__toasts = [];
    const el = /** @type {HTMLElement} */ (document.getElementById('toast'));
    if (w.__toastObs) w.__toastObs.disconnect();
    w.__toastObs = new MutationObserver(() => {
      const tx = el.classList.contains('hidden') ? '' : el.textContent || '';
      if (tx && w.__toasts[w.__toasts.length - 1] !== tx) w.__toasts.push(tx);
    });
    w.__toastObs.observe(el, { childList: true, subtree: true, characterData: true, attributes: true });
  });
  /** @param {any} page */
  const toasts = (page) => page.evaluate(() => /** @type {any} */ (window).__toasts.slice());
  /** @param {any} page @param {string} v */
  const view = (page, v) => page.evaluate((v) => /** @type {HTMLElement} */ (document.querySelector(`button[data-view="${v}"]`)).click(), v);
  /** Otevře panel Píseň (počítač: inspektor, telefon: list). @param {any} page */
  async function openPanel(page) {
    if (!(await page.evaluate(`document.getElementById('song-btn').getAttribute('aria-expanded') === 'true'`))) await page.click('#song-btn');
    await waitFor(page, `!!document.querySelector('#panel .sp-write')`);
  }
  /** Zápis Alt+K Am ␣ G ⏎ na začátku řádku. @param {any} page @param {string} lid */
  async function writeChords(page, lid) {
    await page.evaluate((lid) => {
      const ta = /** @type {HTMLTextAreaElement} */ (document.querySelector(`#editor [data-line="${lid}"] .text`));
      ta.focus();
      ta.setSelectionRange(0, 0);
    }, lid);
    await page.keyboard.press('Alt+KeyK');
    await waitFor(page, `!!document.querySelector('.chord-ed')`);
    await page.keyboard.type('Am');
    await page.keyboard.press('Space');
    await page.waitForTimeout(150);
    const during = { toasts: (await toasts(page)).length, kh: (await songState(page)).kh };
    await page.keyboard.type('G');
    await page.keyboard.press('Enter');
    await waitFor(page, `!document.querySelector('.chord-ed')`);
    await page.waitForTimeout(150);
    return during;
  }

  const setups = [
    { name: '1280', scheme: 'light', ctx: { viewport: { width: 1280, height: 860 }, acceptDownloads: true } },
    { name: '390', scheme: 'dark', ctx: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, acceptDownloads: true } },
  ];
  for (const S of setups) {
    const N = S.name;
    const ctx = await browser.newContext({ ...S.ctx, colorScheme: S.scheme });
    const { page: p, errors } = await open(ctx, base);
    await p.waitForSelector('.line .text');
    const [l1, l2, l3] = await fill(p, 'Recitace');
    const idA = await p.evaluate('lyriconDebug.song().id');
    await p.evaluate('lyriconDebug.flush()');

    // 1. Panel: zapnutá píseň, přepínač nahoře, Zobrazit akordy s větou pod ním; transpozice +2 = odznak.
    await openPanel(p);
    await p.click('#panel [data-focus="cp:plus"]');
    await p.click('#panel [data-focus="cp:plus"]');
    let pn = await panel(p);
    check(`43: ${N}: zapnutá píseň: Zapsat akord, Akordy v této písni (zapnuto), pod ním Zobrazit akordy a „Všechny písně na tomto zařízení.“`,
      pn.write && pn.sw === true && pn.show && pn.showHint === 'Všechny písně na tomto zařízení.' &&
      pn.order.indexOf('sp-write') < pn.order.indexOf('cp:song') && pn.order.indexOf('cp:song') < pn.order.indexOf('cp:show') && pn.order.includes('cp:plus'), JSON.stringify(pn));
    check(`43: ${N}: transpozice +2 → odznak na tlačítku Píseň`, pn.badge && /transpo/i.test(pn.btnLabel || ''), JSON.stringify(pn));
    await shot(p, `ah01-panel-zapnuto-${N}-${S.scheme}`);

    // 2. Tab + Mezera: schovat; fokus na přepínači; ve schované písni jen Zapsat akord a věta.
    // Před přepínačem je při transpozici Vrátit tóninu (Zapsat akord je zablokované).
    const prev = pn.order[pn.order.indexOf('cp:song') - 1];
    await p.focus(`#panel [data-focus="${prev}"]`);
    await p.keyboard.press('Tab');
    const tabbed = await focusKey(p);
    await p.keyboard.press('Space');
    await waitFor(p, `lyriconDebug.song().kh === 1`);
    await p.waitForTimeout(100);
    pn = await panel(p);
    const said = await live(p);
    check(`43: ${N}: Tab z předchozího prvku na přepínač, Mezera schová akordy, fokus zůstane na přepínači`,
      tabbed === 'cp:song' && (await focusKey(p)) === 'cp:song', JSON.stringify({ tabbed, f: await focusKey(p) }));
    check(`43: ${N}: schovaná píseň: Zapsat akord zůstane, Zobrazit akordy / transpozice / capo / posuvky / zápis zmizí, věta pod přepínačem`,
      pn.write && pn.sw === false && !pn.show && pn.order.filter((k) => k !== 'help-link:chords' && k !== 'sp-unblock').join(',') === 'sp-write,cp:song' && pn.labs.length === 1 &&
      pn.hidden === 'Akordy jsou schované, nic se nesmazalo. Uvidí to každý, s kým píseň sdílíš.', JSON.stringify(pn));
    check(`43: ${N}: schovaná píseň: odznak transpozice zmizí, popisek tlačítka transpozici nezmiňuje; ohlášení „Akordy v této písni jsou schované.“`,
      !pn.badge && pn.btnLabel === 'Píseň' && said === 'Akordy v této písni jsou schované.', JSON.stringify({ pn, said }));
    check(`43: ${N}: Psaní: žádné štítky akordů, akordy v písni zůstaly`, (await songState(p)).ed === 0 &&
      (await p.evaluate((l1) => { const s = /** @type {any} */ (globalThis).lyriconDebug.song(); return (s.a[s.r[l1].m].k || []).length; }, l1)) === 3);
    await shot(p, `ah02a-panel-schovano-transpozice-${N}-${S.scheme}`);

    // 3. Zpět / Znovu.
    await p.evaluate(`document.getElementById('undo').click()`);
    await waitFor(p, `lyriconDebug.song().kh === undefined && document.querySelectorAll('#editor .stress-layer .ch').length > 0`);
    check(`43: ${N}: Zpět vrátí zobrazené akordy`, true);
    await p.evaluate(`document.getElementById('redo').click()`);
    await waitFor(p, `lyriconDebug.song().kh === 1 && document.querySelectorAll('#editor .stress-layer .ch').length === 0`);
    check(`43: ${N}: Znovu je zase schová`, true);
    if (N === '390') {
      await p.keyboard.press('Escape');
      await p.waitForTimeout(300);
    }

    // 4. Čtení, Oblíbené, kombinace, TXT.
    await p.evaluate(([l1, l2]) => {
      const D = /** @type {any} */ (globalThis).lyriconDebug;
      const s = D.song();
      D.act({ type: 'setHeart', variant: s.r[l1].m, h: true });
      const c = D.act({ type: 'addCombo', t: 'Verze A', m: { [l1]: s.r[l1].m, [l2]: s.r[l2].m } }).created[0];
      D.act({ type: 'setComboHeart', combo: c, h: true });
    }, [l1, l2]);
    await view(p, 'r');
    await waitFor(p, `!document.getElementById('reader').classList.contains('hidden')`);
    const rd = await p.evaluate(() => ({ cs: document.querySelectorAll('#reader .cs').length, note: !!document.querySelector('#reader .reader-note'), text: document.getElementById('reader')?.textContent || '' }));
    check(`43: ${N}: Čtení bez akordů a bez řádku transpozice`, rd.cs === 0 && !rd.note && rd.text.includes('Když Praha spí'), JSON.stringify({ cs: rd.cs, note: rd.note }));
    await view(p, 'f');
    await waitFor(p, `!document.getElementById('favs').classList.contains('hidden')`);
    const fv = await p.evaluate(() => ({ cs: document.querySelectorAll('#favs .cs').length, main: document.querySelectorAll('#favs .fav-main').length, combo: document.querySelectorAll('#favs .fav-combo-text').length }));
    check(`43: ${N}: Oblíbené: řádek i kombinace bez akordů`, fv.cs === 0 && fv.main > 0 && fv.combo > 0, JSON.stringify(fv));
    await view(p, 'e');
    if (N === '1280') {
      const dl = p.waitForEvent('download');
      await p.click('#txt');
      const txt = fs.readFileSync(await (await dl).path(), 'utf8');
      check(`43: ${N}: Stáhnout TXT bez nabídky Text s akordy, jen text`, txt.includes('Když Praha spí a Eva jde') && !/\bAm\b|\bG\b/.test(txt), txt.slice(0, 120));
    }

    // 5. Druhá píseň s akordy dál; Alt+Shift+K ve schované písni ohlásí, v jiné písni akordy zmizí.
    await newSong(p);
    await fill(p, 'Píseň s akordy');
    const idB = await p.evaluate('lyriconDebug.song().id');
    await p.evaluate('lyriconDebug.flush()');
    await waitFor(p, `document.querySelectorAll('#editor .stress-layer .ch').length > 0`);
    check(`43: ${N}: druhá píseň má akordy vidět`, (await songState(p)).kh === undefined);
    await openSong(p, idA);
    await waitFor(p, `lyriconDebug.song().kh === 1`);
    check(`43: ${N}: schovaná píseň po přepnutí z knihovny dál bez akordů`, (await songState(p)).ed === 0);
    await countToasts(p);
    await p.evaluate(() => /** @type {HTMLElement} */ (document.activeElement)?.blur());
    await p.keyboard.press('Alt+Shift+KeyK');
    await p.waitForTimeout(150);
    const ts = await toasts(p);
    check(`43: ${N}: Alt+Shift+K ve schované písni: toast i ohlášení „${HIDDEN_HERE}“, zařízení přepnuté`,
      ts.includes(HIDDEN_HERE) && (await live(p)) === HIDDEN_HERE && (await p.evaluate(`localStorage.getItem('lyricon:chord-view')`)) === '0',
      JSON.stringify({ ts, dev: await p.evaluate(`localStorage.getItem('lyricon:chord-view')`) }));
    await openSong(p, idB);
    await p.waitForTimeout(200);
    check(`43: ${N}: v jiné písni akordy po Alt+Shift+K zmizely`, (await songState(p)).ed === 0);
    await p.evaluate(() => /** @type {HTMLElement} */ (document.activeElement)?.blur());
    await p.keyboard.press('Alt+Shift+KeyK');
    await waitFor(p, `document.querySelectorAll('#editor .stress-layer .ch').length > 0`);
    await openSong(p, idA);

    // 6. Obnovení stránky a odkaz v novém profilu nesou pole.
    if (N === '1280') {
      await p.evaluate('lyriconDebug.flush()');
      await p.reload();
      await p.waitForSelector('html[data-ready="1"]');
      await p.waitForTimeout(200);
      const rl = await songState(p);
      check(`43: ${N}: po obnovení stránky píseň dál schovaná, bez štítků akordů`, rl.kh === 1 && rl.ed === 0, JSON.stringify(rl));
      const href = await p.evaluate('location.href');
      const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 860 } });
      const { page: q } = await open(ctx2, href);
      await q.waitForSelector('.line .text');
      await q.waitForTimeout(200);
      const lk = await q.evaluate(() => {
        const s = /** @type {any} */ (globalThis).lyriconDebug.song();
        return { kh: s.kh, t: s.t, k: Object.values(s.a).filter((/** @type {any} */ v) => v.k).length, ed: document.querySelectorAll('#editor .stress-layer .ch').length };
      });
      check(`43: ${N}: odkaz v novém profilu: píseň se schovanými akordy, akordy v ní jsou`, lk.kh === 1 && lk.t === 'Recitace' && lk.k >= 2 && lk.ed === 0, JSON.stringify(lk));
      await ctx2.close();
    }

    // 7. Schovaná píseň s transpozicí: hláška řekne, že jsou akordy schované a transponované (panel, pás, toast).
    await openPanel(p);
    const spB = await p.evaluate(() => document.querySelector('#panel .sp-blocked')?.textContent || '');
    check(`43: ${N}: schovaná píseň s transpozicí +2: panel „${HIDDEN_KEY}“ s Vrátit tóninu`, spB === HIDDEN_KEY + ' Vrátit tóninu', spB);
    await shot(p, `ah06-hlaska-schovana-transpozice-${N}-${S.scheme}`);
    if (N === '390') {
      await p.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('.sheet-close'))?.click());
      await p.waitForTimeout(300);
      await p.tap(`#editor [data-line="${l1}"] .text`);
      await p.waitForTimeout(200);
      await p.evaluate(() => /** @type {HTMLElement} */ (document.activeElement)?.blur());
      await p.waitForTimeout(500);
      await p.tap(`#editor [data-line="${l1}"] .more`);
    } else {
      await p.click(`#editor [data-line="${l1}"] .text`);
    }
    await waitFor(p, `!!document.querySelector('#panel .chord-block')`);
    const bandB = await p.evaluate(() => ({ text: document.querySelector('#panel .chord-block .hint')?.textContent || '', btn: !!document.querySelector('#panel .chord-unblock') }));
    check(`43: ${N}: schovaná píseň s transpozicí +2: pás „${HIDDEN_KEY}“ s Vrátit tóninu`, bandB.text === HIDDEN_KEY && bandB.btn, JSON.stringify(bandB));
    if (N === '390') {
      await p.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('.sheet-close'))?.click());
      await p.waitForTimeout(300);
    }

    // Zápis akordu ve schované písni s transpozicí: zablokovaný s Vrátit tóninu (transpozice zůstala uložená).
    await p.evaluate((l3) => {
      const ta = /** @type {HTMLTextAreaElement} */ (document.querySelector(`#editor [data-line="${l3}"] .text`));
      ta.focus();
      ta.setSelectionRange(0, 0);
    }, l3);
    await p.keyboard.press('Alt+KeyK');
    await waitFor(p, `/schované a transponované \\(\\+2\\)/.test(document.getElementById('toast').textContent)`);
    const tB = await p.evaluate(() => document.querySelector('#toast')?.textContent || '');
    check(`43: ${N}: schovaná píseň s transpozicí +2: zápis zablokovaný, toast „${HIDDEN_KEY}“ s Vrátit tóninu (transpozice zůstala uložená)`,
      !(await p.$('.chord-ed')) && tB.startsWith(HIDDEN_KEY) && tB.includes('Vrátit tóninu'), tB);
    await p.evaluate(() => /** @type {HTMLElement} */ ([...document.querySelectorAll('#toast button')].find((b) => b.textContent === 'Vrátit tóninu')).click());
    await waitFor(p, `!/"\\w+",2,/.test(localStorage.getItem('lyricon:chord-key') || '')`);

    // Panel schované písně bez transpozice: jen Zapsat akord, přepínač a věta.
    await openPanel(p);
    pn = await panel(p);
    check(`43: ${N}: schovaná píseň bez transpozice: v sekci Akordy jen Zapsat akord, přepínač a věta`,
      pn.order.filter((k) => k !== 'help-link:chords').join(',') === 'sp-write,cp:song' && !!pn.hidden, JSON.stringify(pn));
    await shot(p, `ah02-panel-schovano-${N}-${S.scheme}`);
    if (N === '390') {
      await p.keyboard.press('Escape');
      await p.waitForTimeout(300);
    }

    // Zápis akordu ve schované písni: akordy se zapnou, jeden toast po zavření bubliny, jedno Zpět.
    await countToasts(p);
    const before = await p.evaluate((l3) => { const s = /** @type {any} */ (globalThis).lyriconDebug.song(); return JSON.stringify(s.a[s.r[l3].m].k || null); }, l3);
    const during = await writeChords(p, l3);
    const after = await p.evaluate((l3) => {
      const s = /** @type {any} */ (globalThis).lyriconDebug.song();
      return { kh: s.kh, k: (s.a[s.r[l3].m].k || []).map((/** @type {any} */ c) => c[1]).join(' '), ed: document.querySelectorAll('#editor .stress-layer .ch').length, focus: /** @type {HTMLElement} */ (document.activeElement)?.dataset.focus };
    }, l3);
    let tl = await toasts(p);
    check(`43: ${N}: během psaní v bublině žádný toast, akordy se zapnou hned po prvním uloženém`, during.toasts === 0 && during.kh === undefined, JSON.stringify(during));
    check(`43: ${N}: Alt+K Am ␣ G ⏎ ve schované písni: akordy Am G uložené a vidět, fokus zpět v řádku`,
      after.kh === undefined && after.k === 'Am G' && after.ed > 3 && after.focus === 'line:' + l3, JSON.stringify(after));
    check(`43: ${N}: po zavření bubliny jeden toast „Akordy v této písni se zase zobrazují.“`,
      tl.length === 1 && tl[0] === 'Akordy v této písni se zase zobrazují.', JSON.stringify(tl));
    await shot(p, `ah03-toast-${N}-${S.scheme}`);
    await p.evaluate(`document.getElementById('undo').click()`);
    await waitFor(p, `lyriconDebug.song().kh === 1`);
    const back = await p.evaluate((l3) => { const s = /** @type {any} */ (globalThis).lyriconDebug.song(); return JSON.stringify(s.a[s.r[l3].m].k || null); }, l3);
    check(`43: ${N}: jedno Zpět vrátí akord i schování`, back === before && (await songState(p)).ed === 0, JSON.stringify({ back, before }));

    // s vypnutým zařízením: věta pro píseň i zařízení
    await p.evaluate(() => /** @type {HTMLElement} */ (document.activeElement)?.blur());
    await p.keyboard.press('Alt+Shift+KeyK');
    await p.waitForTimeout(150);
    await countToasts(p);
    await writeChords(p, l3);
    tl = await toasts(p);
    const dev = await p.evaluate(`localStorage.getItem('lyricon:chord-view')`);
    check(`43: ${N}: schovaná píseň i vypnuté zařízení: zápis zapne obojí, toast „Akordy se zase zobrazují (v této písni i na tomto zařízení).“`,
      tl.length === 1 && tl[0] === 'Akordy se zase zobrazují (v této písni i na tomto zařízení).' && dev !== '0' && (await songState(p)).ed > 3, JSON.stringify({ tl, dev }));
    await p.evaluate(`document.getElementById('undo').click()`);
    await waitFor(p, `lyriconDebug.song().kh === 1`);

    // Smazání akordu ve schované písni není zápis: kh zůstane, vypnuté zařízení se nezapne, jen „Akord smazán.“
    await p.evaluate(() => /** @type {HTMLElement} */ (document.activeElement)?.blur());
    await p.keyboard.press('Alt+Shift+KeyK');
    await waitFor(p, `localStorage.getItem('lyricon:chord-view') === '0'`);
    await countToasts(p);
    await p.evaluate((l1) => {
      const ta = /** @type {HTMLTextAreaElement} */ (document.querySelector(`#editor [data-line="${l1}"] .text`));
      ta.focus();
      ta.setSelectionRange(0, 0);
    }, l1);
    await p.keyboard.press('Alt+KeyK');
    await waitFor(p, `!!document.querySelector('.chord-ed')`);
    const edVal = await p.inputValue('.ce-in');
    await p.fill('.ce-in', '');
    await p.keyboard.press('Enter');
    await waitFor(p, `!document.querySelector('.chord-ed')`);
    const del = await p.evaluate((l1) => {
      const s = /** @type {any} */ (globalThis).lyriconDebug.song();
      return { kh: s.kh, k: (s.a[s.r[l1].m].k || []).map((/** @type {any} */ c) => c.join(':')).join(' '), dev: localStorage.getItem('lyricon:chord-view'), ed: document.querySelectorAll('#editor .stress-layer .ch').length };
    }, l1);
    const delLive = await live(p);
    tl = await toasts(p);
    check(`43: ${N}: smazání akordu ve schované písni: píseň dál schovaná, zařízení dál vypnuté, žádný toast, ohlášení „Akord smazán.“`,
      edVal === 'Am' && del.kh === 1 && del.k === '5:G 15:C' && del.dev === '0' && del.ed === 0 && tl.length === 0 && delLive === 'Akord smazán.',
      JSON.stringify({ edVal, del, tl, delLive }));
    await p.evaluate(`document.getElementById('undo').click()`);
    await waitFor(p, `(lyriconDebug.song().a[lyriconDebug.song().r[${JSON.stringify(l1)}].m].k || []).length === 3`);
    await p.evaluate(() => /** @type {HTMLElement} */ (document.activeElement)?.blur());
    await p.keyboard.press('Alt+Shift+KeyK');
    await waitFor(p, `localStorage.getItem('lyricon:chord-view') !== '0'`);

    // 8. Zpěvník: Jen píseň → Bez akordů (odvozené, neuloží se), S akordy → věta; víc písní → „U 1 písně…“.
    await view(p, 'r');
    await waitFor(p, `!document.getElementById('reader').classList.contains('hidden')`);
    await p.click('#reader [data-focus="reader-book"]');
    await p.waitForSelector('.sb-screen[open]');
    await waitFor(p, `document.querySelectorAll('.sb-screen .sb-doc .sb-song').length === 1 && document.querySelector('.sb-progress').textContent === ''`);
    const sb1 = await p.evaluate(() => ({
      src: /** @type {HTMLSelectElement} */ (document.querySelector('.sb-src')).value,
      sel: /** @type {HTMLInputElement | null} */ (document.querySelector('.sb-opts .seg[aria-label="Akordy"] input:checked'))?.value,
      hint: document.querySelector('.sb-hidden-hint:not(.hidden)')?.textContent || '', cs: document.querySelectorAll('.sb-doc .cs').length,
      saved: localStorage.getItem('lyricon:songbook'),
    }));
    check(`43: ${N}: zpěvník Jen píseň se schovanými akordy: výchozí Bez akordů, bez věty, bez akordů v náhledu, volba se neuložila`,
      sb1.src === 'one' && sb1.sel === 'off' && !sb1.hint && sb1.cs === 0 && !/"chords":false/.test(sb1.saved || ''), JSON.stringify(sb1));
    if (N === '390') {
      await p.click('.sb-opts-btn');
      await p.waitForTimeout(300);
    }
    await p.locator('.sb-opts .seg-opt', { hasText: 'S akordy' }).click();
    await p.waitForTimeout(400);
    /** Volba „Transpozice a capo z tohoto zařízení“ a věta pod ní (skryté třídou hidden). @param {any} page */
    const keyOpt = (page) => page.evaluate(() => {
      const lab = [...document.querySelectorAll('.sb-opts .sb-check')].find((l) => /Transpozice a capo/.test(l.textContent || ''));
      const hint = document.querySelector('.sb-opts .sb-key-hint');
      return { chk: !!lab && !lab.classList.contains('hidden'), hint: !!hint && !hint.classList.contains('hidden') };
    });
    const sb2 = await p.evaluate(() => ({
      hint: document.querySelector('.sb-hidden-hint:not(.hidden)')?.textContent || '', cs: document.querySelectorAll('.sb-doc .cs').length, saved: localStorage.getItem('lyricon:songbook'),
    }));
    const ko2 = await keyOpt(p);
    check(`43: ${N}: zpěvník Jen píseň (schovaná) → S akordy: volba „Transpozice a capo z tohoto zařízení“ i věta pod ní skryté`, !ko2.chk && !ko2.hint, JSON.stringify(ko2));
    check(`43: ${N}: zpěvník Jen píseň → S akordy: věta „${HIDDEN_HERE}“, akordy v náhledu dál schované`,
      sb2.hint === HIDDEN_HERE && sb2.cs === 0 && /"chords":true/.test(sb2.saved || ''), JSON.stringify(sb2));
    await shot(p, `ah04-zpevnik-jedna-${N}-${S.scheme}`);
    await p.keyboard.press('Escape');
    if (N === '390') {
      await p.waitForTimeout(200);
      if (await p.$('.sb-screen[open]')) await p.keyboard.press('Escape');
    }
    await p.waitForSelector('.sb-screen[open]', { state: 'detached' }).catch(() => {});
    await waitFor(p, `!document.querySelector('.sb-screen[open]')`);

    // víc písní: obě se štítkem
    await p.evaluate(`localStorage.removeItem('lyricon:songbook')`);
    for (const id of [idB, idA]) {
      await openSong(p, id);
      await p.evaluate(() => /** @type {any} */ (globalThis).lyriconDebug.act({ type: 'setTags', tags: ['koncert'] }));
      await p.evaluate('lyriconDebug.flush()');
    }
    await view(p, 'r');
    await waitFor(p, `!document.getElementById('reader').classList.contains('hidden')`);
    await p.click('#reader [data-focus="reader-book"]');
    await p.waitForSelector('.sb-screen[open]');
    await waitFor(p, `document.querySelectorAll('.sb-screen .sb-doc .sb-song').length === 2 && document.querySelector('.sb-progress').textContent === ''`);
    const sb3 = await p.evaluate(() => {
      const songs = [...document.querySelectorAll('.sb-doc .sb-song')].map((a) => ({ t: a.querySelector('.sb-title')?.textContent || '', cs: a.querySelectorAll('.cs').length }));
      return {
        src: /** @type {HTMLSelectElement} */ (document.querySelector('.sb-src')).value,
        sel: /** @type {HTMLInputElement | null} */ (document.querySelector('.sb-opts .seg[aria-label="Akordy"] input:checked'))?.value,
        hint: document.querySelector('.sb-hidden-hint:not(.hidden)')?.textContent || '', songs,
      };
    });
    const ko3 = await keyOpt(p);
    check(`43: ${N}: zpěvník víc písní, jedna s viditelnými akordy: volba transpozice a věta vidět`, ko3.chk && ko3.hint, JSON.stringify(ko3));
    const rec = sb3.songs.find((x) => /Recitace/.test(x.t));
    const other = sb3.songs.find((x) => /Píseň s akordy/.test(x.t));
    check(`43: ${N}: zpěvník víc písní, S akordy = podle písní: „U 1 písně jsou akordy schované.“, schovaná bez akordů, druhá s akordy`,
      sb3.src === 't:koncert' && sb3.sel === 'on' && sb3.hint === 'U 1 písně jsou akordy schované.' && !!rec && rec.cs === 0 && !!other && other.cs > 0, JSON.stringify(sb3));
    await shot(p, `ah05-zpevnik-vic-${N}-${S.scheme}`);
    if (N === '390') {
      await p.click('.sb-opts-btn');
      await p.waitForTimeout(300);
    }
    await p.locator('.sb-opts .seg-opt', { hasText: 'Bez akordů' }).click();
    await p.waitForTimeout(400);
    const sb4 = await p.evaluate(() => ({ hint: document.querySelector('.sb-hidden-hint:not(.hidden)')?.textContent || '', cs: document.querySelectorAll('.sb-doc .cs').length }));
    check(`43: ${N}: zpěvník Bez akordů schová akordy u všech, věta zmizí`, sb4.cs === 0 && !sb4.hint, JSON.stringify(sb4));
    await p.keyboard.press('Escape');

    check(`43: ${N}: bez chyb v konzoli`, errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
};
