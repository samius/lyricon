// Smoke 44 – rozepsaný text nezmizí.
// Dvě karty nad stejnou knihovnou (1280×800): karta A píše do písně a zápis ještě neproběhl, karta B
// píseň smaže → A se zavře s lištou „…byla smazána v jiné kartě… Tvoje poslední úpravy jsou uložené
// v kopii.“, rozepsaný text je v kopii „(souběžná úprava D. M.)“, lišta ji otevře (Otevřít), smazaná
// píseň se nevrátí ani pozdě doběhlým zápisem. Bez rozepsané změny se kopie nedělá a lišta o ní mlčí.
// Plné úložiště (setItem písně hází QuotaExceededError): lišta o plném úložišti, změna z jiné karty
// rozepsaný text nepřepíše (žádné Načíst změny), po uvolnění místa se další úprava uloží jako kopie.
// Plné úložiště + nová píseň, kterou se nepodařilo zapsat, + GitHub Odpojit a smazat (falešný GitHub):
// v úložišti nezůstane žádná píseň (smazání ostatních místo uvolní, nová píseň se nesmí zapsat).
// Jen sekce 44: SMOKE_ONLY=44.
'use strict';
const { FakeGitHub } = require('../test/fake-github.js');

const REPO = 'tomas-pise/lyricon-texty';
const TOKEN = 'github_pat_11TOMASUNSAVED0000000000000000';
const NET_NOISE = /Failed to load resource: the server responded with a status of (304|401|403|404|409|422|502)/;

/** @param {any} t pomocníci ze smoke.js */
module.exports = async function smokeUnsaved(t) {
  const { browser, fileUrl, check, open, shot, waitFor } = t;
  const P = 'lyricon:song:';
  const noticeText = (p) => p.evaluate(`(() => { const n = document.querySelector('#notice:not(.hidden) .notice-text'); return n ? n.textContent : ''; })()`);
  const noticeButtons = (p) => p.evaluate(`[...document.querySelectorAll('#notice:not(.hidden) button')].map((b) => b.textContent).filter(Boolean).join(',')`);
  const text = (p) => p.evaluate('(() => { const s = lyriconDebug.song(); return LC.model.lineOrder(s).map((l) => LC.model.mainText(s, l)).join("\\n"); })()');
  /** Uložené písně: id → { t, text } (dekódované v prohlížeči). */
  const stored = (p) => p.evaluate(`(async () => {
    const out = {};
    for (const k of Object.keys(localStorage).filter((k) => k.startsWith(${JSON.stringify(P)}))) {
      const s = (await LC.codec.decode(localStorage.getItem(k))).song;
      out[s.id] = { t: s.t, text: LC.model.lineOrder(s).map((l) => LC.model.mainText(s, l)).join('\\n') };
    }
    return out;
  })()`);
  /** Zápis písně se zdrží (async kódování čeká), dokud stránka nezavolá __go(). */
  const GATE = `(() => { const e = LC.codec.encode; let go; const gate = new Promise((r) => (go = r)); window.__go = () => { LC.codec.encode = e; go(); }; LC.codec.encode = async (...a) => { await gate; return e(...a); }; })()`;

  /** Nová prázdná píseň s názvem a jedním uloženým řádkem; vrací id. */
  async function fresh(p, title, line) {
    const prev = await p.evaluate('lyriconDebug.song().id');
    await p.evaluate('lyriconDebug.flush()');
    await p.click('.new-song');
    await p.click('.menu button:has-text("Prázdná")');
    await waitFor(p, `(() => { const s = lyriconDebug.song(); const a = document.activeElement;
      return s.id !== ${JSON.stringify(prev)} && LC.model.lineOrder(s).length === 1 && !!a && a.matches('#editor .line .text'); })()`);
    await p.keyboard.type(line);
    await p.evaluate(`lyriconDebug.act({ type: 'setTitle', t: ${JSON.stringify(title)} })`);
    await p.evaluate('lyriconDebug.flush()');
    return p.evaluate('lyriconDebug.song().id');
  }
  const COPY = (title) => new RegExp('^' + title + ' \\(souběžná úprava \\d+\\. \\d+\\.\\)$');

  // ---------- karta B smaže píseň, do které karta A právě píše ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const { page: a, errors: errA } = await open(ctx, fileUrl);
    const id = await fresh(a, 'Rozepsaná', 'první verze');
    const { page: b, errors: errB } = await open(ctx, fileUrl);
    await a.bringToFront();
    await a.evaluate(GATE);
    await a.click('#editor .line .text');
    await a.keyboard.press('End');
    await a.keyboard.type(' a rozepsaný text');
    await b.evaluate(`localStorage.removeItem(${JSON.stringify(P + id)})`);
    await waitFor(a, `/smazána v jiné kartě/.test(document.querySelector('#notice').textContent) && lyriconDebug.song().id !== ${JSON.stringify(id)}`, 5000);
    check('dvě karty: lišta „Píseň „Rozepsaná“ byla smazána v jiné kartě, proto se tady zavřela. Tvoje poslední úpravy jsou uložené v kopii.“ s Otevřít',
      (await noticeText(a)) === 'Píseň „Rozepsaná“ byla smazána v jiné kartě, proto se tady zavřela. Tvoje poslední úpravy jsou uložené v kopii.' && (await noticeButtons(a)) === 'Otevřít',
      (await noticeText(a)) + ' / ' + (await noticeButtons(a)));
    await shot(a, 'u1-smazano-v-jine-karte-s-kopii');
    let songs = await stored(a);
    const copies = Object.entries(songs).filter(([, s]) => COPY('Rozepsaná').test(s.t));
    check('dvě karty: rozepsaný text je v kopii „Rozepsaná (souběžná úprava D. M.)“, smazaná píseň se nevrátila',
      copies.length === 1 && copies[0][1].text === 'první verze a rozepsaný text' && !songs[id], JSON.stringify(songs));
    // Pozdě doběhlý async zápis (kódování bylo zdržené) smazanou píseň nevrátí.
    await a.evaluate('window.__go()');
    await a.waitForTimeout(600);
    songs = await stored(a);
    check('dvě karty: pozdě doběhlý zápis smazanou píseň nevrátí ani nepřidá další kopii',
      !songs[id] && Object.values(songs).filter((s) => COPY('Rozepsaná').test(s.t)).length === 1, JSON.stringify(songs));
    await a.click('#notice button:has-text("Otevřít")');
    await waitFor(a, `lyriconDebug.song().id === ${JSON.stringify(copies.length ? copies[0][0] : '')}`, 5000);
    check('dvě karty: Otevřít otevře kopii s rozepsaným textem',
      COPY('Rozepsaná').test(await a.evaluate('lyriconDebug.song().t')) && (await text(a)) === 'první verze a rozepsaný text', await text(a));
    await shot(a, 'u2-otevrena-kopie');

    // Bez rozepsané změny: žádná kopie, lišta bez Otevřít.
    const id2 = await fresh(a, 'Uložená', 'hotový text');
    await a.waitForTimeout(500);
    await b.evaluate(`localStorage.removeItem(${JSON.stringify(P + id2)})`);
    await waitFor(a, `/smazána v jiné kartě/.test(document.querySelector('#notice').textContent) && lyriconDebug.song().id !== ${JSON.stringify(id2)}`, 5000);
    songs = await stored(a);
    check('dvě karty: bez rozepsané změny se kopie nedělá a lišta nemá Otevřít ani větu o kopii',
      !songs[id2] && !Object.values(songs).some((s) => COPY('Uložená').test(s.t)) && (await noticeButtons(a)) === ''
        && (await noticeText(a)) === 'Píseň „Uložená“ byla smazána v jiné kartě, proto se tady zavřela.',
      JSON.stringify(songs) + ' / ' + (await noticeText(a)) + ' / ' + (await noticeButtons(a)));
    check('dvě karty: bez chyb konzole', errA.length === 0 && errB.length === 0, [...errA, ...errB].join(' | '));
    await ctx.close();
  }

  // ---------- plné úložiště: změna z jiné karty rozepsaný text nepřepíše ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    // Zápis písně v kartě s __full hází jako plné úložiště (ostatní klíče i jiné karty píšou normálně).
    await ctx.addInitScript(() => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) {
        if (/** @type {any} */ (window).__full && String(k).startsWith('lyricon:song:')) throw new DOMException('plné úložiště', 'QuotaExceededError');
        return set.call(this, k, v);
      };
    });
    const { page: a, errors: errA } = await open(ctx, fileUrl);
    const id = await fresh(a, 'Plné úložiště', 'uložený řádek');
    const { page: b, errors: errB } = await open(ctx, fileUrl);
    await waitFor(b, `lyriconDebug.song().id === ${JSON.stringify(id)}`, 5000);
    await a.bringToFront();
    await a.evaluate('window.__full = true');
    await a.click('#editor .line .text');
    await a.keyboard.press('End');
    await a.keyboard.type(' a neuložený text');
    await waitFor(a, `document.querySelector('#notice').dataset.kind === 'quota'`, 5000);
    check('plné úložiště: lišta „Nedaří se ukládat – úložiště prohlížeče je plné…“',
      /^Nedaří se ukládat – úložiště prohlížeče je plné\./.test(await noticeText(a)), await noticeText(a));
    await shot(a, 'u3-plne-uloziste');
    // Jiná karta uloží jinou verzi téže písně.
    await b.evaluate(`(() => { const s = lyriconDebug.song(); const l = LC.model.lineOrder(s)[0]; lyriconDebug.act({ type: 'setText', variant: s.r[l].m, x: 'verze z jiné karty' }); })()`);
    await b.evaluate('lyriconDebug.flush()');
    await a.waitForTimeout(800);
    check('plné úložiště: změna z jiné karty nenabídne Načíst změny (rozepsaný text čeká), lišta o plném úložišti zůstala',
      (await a.evaluate(`document.querySelector('#notice').dataset.kind`)) === 'quota' && (await text(a)) === 'uložený řádek a neuložený text',
      (await noticeText(a)) + ' / ' + (await text(a)));
    await shot(a, 'u3b-zmena-z-jine-karty');
    // Místo se uvolní, další úprava se uloží; verze z jiné karty zůstane a rozepsaný text jde do kopie.
    await a.evaluate('window.__full = false');
    await a.click('#editor .line .text');
    await a.keyboard.press('End');
    await a.keyboard.type('!');
    await a.evaluate('lyriconDebug.flush()');
    await waitFor(a, `lyriconDebug.status() === 'saved'`, 5000);
    const songs = await stored(a);
    const copy = Object.values(songs).find((s) => COPY('Plné úložiště').test(s.t));
    check('plné úložiště: po uvolnění místa je rozepsaný text v kopii, verze z jiné karty beze změny',
      !!copy && copy.text === 'uložený řádek a neuložený text!' && songs[id] && songs[id].text === 'verze z jiné karty', JSON.stringify(songs));
    await shot(a, 'u4-po-uvolneni-mista');
    check('plné úložiště: bez chyb konzole', errA.length === 0 && errB.length === 0, [...errA, ...errB].join(' | '));
    await ctx.close();
  }

  // ---------- plné úložiště: Odpojit a smazat nezapíše novou píseň, kterou úložiště nevzalo ----------
  {
    const fake = new FakeGitHub();
    fake.addRepo(REPO);
    fake.addToken(TOKEN, [REPO]);
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const outside = [];
    await ctx.route(() => true, async (route) => {
      const req = route.request();
      const u = req.url();
      if (u.startsWith('https://api.github.com/')) {
        const out = fake.handle({ method: req.method(), url: u, headers: req.headers(), body: req.postData() });
        return route.fulfill({ status: out.status, headers: out.headers, body: out.body });
      }
      if (/^http:\/\/127\.0\.0\.1:\d+\//.test(u) || u.startsWith('file:') || u.startsWith('data:')) return route.continue();
      outside.push(u);
      return route.abort();
    });
    // Zápis písně s __full hází jako plné úložiště; smazání písně místo uvolní.
    await ctx.addInitScript(() => {
      const set = Storage.prototype.setItem;
      const remove = Storage.prototype.removeItem;
      Storage.prototype.setItem = function (k, v) {
        if (/** @type {any} */ (window).__full && String(k).startsWith('lyricon:song:')) throw new DOMException('plné úložiště', 'QuotaExceededError');
        return set.call(this, k, v);
      };
      Storage.prototype.removeItem = function (k) {
        if (String(k).startsWith('lyricon:song:')) /** @type {any} */ (window).__full = false;
        return remove.call(this, k);
      };
    });
    const { page: a, errors } = await open(ctx, fileUrl);
    const old = await fresh(a, 'Uložená dřív', 'uložený řádek');
    await a.click('#library .lib-storage');
    await a.waitForSelector('dialog.storage-dialog[open]');
    await a.click('.gh-start');
    await a.waitForSelector('#gh-repo');
    await a.fill('#gh-repo', REPO);
    await a.fill('#gh-token', TOKEN);
    await a.click('.gh-submit');
    await a.waitForSelector('.gh-done', { timeout: 15000 });
    await a.click('.gh-done');
    await waitFor(a, `!document.querySelector('dialog[open]') && document.querySelector('#cloud').dataset.kind === 'ok' && !lyriconDebug.cloud().syncing`, 15000);
    // Nová píseň při plném úložišti: zápis se nepovede, v úložišti není.
    await a.evaluate('window.__full = true');
    await a.click('.new-song');
    await a.click('.menu button:has-text("Prázdná")');
    await waitFor(a, `(() => { const s = lyriconDebug.song(); const e = document.activeElement;
      return s.id !== ${JSON.stringify(old)} && !!e && e.matches('#editor .line .text'); })()`);
    const neu = await a.evaluate('lyriconDebug.song().id');
    await a.keyboard.type('nezapsaná nová píseň');
    await a.evaluate('lyriconDebug.flush()');
    await waitFor(a, `document.querySelector('#notice').dataset.kind === 'quota'`, 5000);
    check('Odpojit a smazat při plném úložišti: nová píseň se nezapsala (lišta o plném úložišti)',
      !(await a.evaluate(`localStorage.getItem(${JSON.stringify(P + neu)})`)), await noticeText(a));
    await a.click('#library .lib-storage');
    await a.waitForSelector('dialog.storage-dialog[open]');
    await a.click('.gh-disconnect');
    await a.check('.gh-delete-songs');
    await a.click('.gh-do-disconnect');
    await waitFor(a, `/GitHub odpojen/.test(document.querySelector('#toast').textContent)`, 10000);
    await a.evaluate('lyriconDebug.flush()');
    await a.waitForTimeout(600);
    const left = await a.evaluate(`({ songs: Object.keys(localStorage).filter((k) => k.startsWith(${JSON.stringify(P)})), last: localStorage.getItem('lyricon:last'), id: lyriconDebug.song().id })`);
    check('Odpojit a smazat při plném úložišti: v úložišti nezůstala žádná píseň ani lyricon:last, otevřená je nová prázdná píseň',
      left.songs.length === 0 && !left.last && left.id !== neu && left.id !== old && (await a.evaluate(`document.querySelectorAll('#library .song').length`)) === 0, JSON.stringify(left));
    await shot(a, 'u5-odpojit-a-smazat-plne-uloziste');
    const errs = errors.filter((e) => !NET_NOISE.test(e));
    check('Odpojit a smazat při plném úložišti: bez chyb konzole a požadavků mimo', errs.length === 0 && outside.length === 0, [...errs, ...outside].join(' | '));
    await ctx.close();
  }
};
