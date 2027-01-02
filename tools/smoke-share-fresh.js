// Smoke 45 – Sdílet nevydá starou verzi písně. Karta A přidá do ukázky 15 rozpoznatelných variant k smazání
// a pak je smaže; kritérium pro každý vydaný odkaz: v dekódovaném odkazu není žádné smazané id ani
// text, zbylé varianty, kombinace a hlavní volby sedí s aktuální verzí.
//  a. Karta se starou verzí (jen lišta „změnila v jiné kartě“): Sdílet nejdřív načte aktuální verzi,
//     tichá věta „Sdílíš aktuální verzi.“ (aria-describedby); odkaz, soubor i TXT z dialogu aktuální.
//  b. Dialog otevřený před změnou v jiné kartě: pole a délka se obnoví na místě, po kopírování
//     „Zkopíruj ho znovu.“ a tlačítko zpět na Kopírovat odkaz, fokus nespadne na body; klepnutí
//     dřív, než se dialog obnoví, nic nevydá (pojistka) a řekne „zkopíruj ho znovu“.
//  c. Dávka úprav v této kartě (jako od AI) za otevřeného dialogu: jedna zpráva „odkaz se obnovil“.
//  d. Načíst změny ve staré kartě a pak Sdílet: odkaz aktuální (dřív vydal poslední zápis karty).
//  e. Souběh (rozepsaná změna + jiná karta): výběr „Kterou verzi sdílet?“, fokus na Sdílet aktuální
//     verzi, Esc vrátí fokus na Sdílet; Sdílet aktuální verzi / Sdílet kopii, u kopie jen jeden dotaz.
//  f. Plné úložiště: kopii ze souběhu nejde zapsat → žádný dialog, lišta o plném úložišti, píseň ani
//     text se nezmění, žádná kopie v úložišti; po uvolnění místa výběr verze. Kopie už zapsaná, pak
//     plné úložiště a psaní do kopie: Sdílet ani Sdílet aktuální verzi nepřepnou na originál, jen
//     lišta o plném úložišti, text zůstane v editoru a po uvolnění místa se zapíše.
//  g. Druhé zařízení (falešný GitHub): otevřená píseň aktualizovaná synchronizací → Sdílet aktuální.
//  h. Úprava písně (jako od AI) během zápisu při otevírání dialogu: pole má hned odkaz se změnou.
// Jen sekce 45: SMOKE_ONLY=45.
'use strict';
const { FakeGitHub } = require('../test/fake-github.js');

const FULL = 'tomas-pise/lyricon-sdileni';
const TOKEN_A = 'github_pat_11TOMASSHAREA000000000000000000';
const TOKEN_B = 'github_pat_11TOMASSHAREB000000000000000000';
const NET_NOISE = /Failed to load resource: the server responded with a status of (304|401|403|404|409|422|502)/;
const TIMING = `lyriconDebug.syncTiming({ idle: 1500, max: 5000, pull: 2500, transient: 2500 })`;

/** @param {any} t pomocníci ze smoke.js */
module.exports = async function smokeShareFresh(t) {
  const { browser, port, fileUrl, check, open, shot, waitFor } = t;
  const base = `http://127.0.0.1:${port}/sub/dir/`;
  const origin = `http://127.0.0.1:${port}`;
  const contexts = [];
  const P = 'lyricon:song:';

  async function context(extra = {}) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 850 }, acceptDownloads: true, ...extra });
    contexts.push(ctx);
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
    return ctx;
  }
  const noticeKind = (p) => p.evaluate(`document.querySelector('#notice').classList.contains('hidden') ? '' : document.querySelector('#notice').dataset.kind`);
  const msgText = (p) => p.evaluate(`(document.querySelector('dialog.share-dialog .share-msg') || {}).textContent || ''`);
  const fieldUrl = (p) => p.inputValue('dialog.share-dialog .share-url');
  const clip = (p) => p.evaluate('navigator.clipboard.readText()');

  /** Ukázka + 15 variant „TAJNE“ na prvních 3 řádcích; vrací id písně a id variant. */
  async function setup(a) {
    await a.evaluate(`document.querySelector('#library .demo-song').click()`);
    await waitFor(a, `LC.model.lineOrder(lyriconDebug.song()).length > 4`);
    return a.evaluate(`(async () => {
      const s = lyriconDebug.song();
      const lines = LC.model.lineOrder(s).slice(0, 3);
      for (let i = 0; i < 5; i++) for (const l of lines) lyriconDebug.act({ type: 'addVariant', line: l, x: 'TAJNE ' + i + ' ' + l });
      await lyriconDebug.flush();
      return { id: s.id, secret: Object.entries(lyriconDebug.song().a).filter(([, v]) => /TAJNE/.test(v.x)).map(([k]) => k) };
    })()`);
  }
  /** Smaže varianty jedním krokem a uloží. */
  const del = (p, ids) => p.evaluate(`(async () => {
    const ids = ${JSON.stringify(ids)};
    lyriconDebug.act((s) => ids.reduce((x, v) => LC.ops.apply(x, { type: 'deleteVariant', variant: v }).song, s));
    await lyriconDebug.flush();
  })()`);
  /** Shrnutí písně pro kritérium: varianty, seznamy variant řádků, kombinace, hlavní volby. */
  const summaryOf = (s) => `(() => { const s = ${s};
    const stable = (x) => (Array.isArray(x) ? '[' + x.map(stable).join(',') + ']' : x && typeof x === 'object' ? '{' + Object.keys(x).sort().map((k) => JSON.stringify(k) + ':' + stable(x[k])).join(',') + '}' : JSON.stringify(x));
    return { id: s.id, a: Object.keys(s.a).sort(), v: Object.fromEntries(Object.entries(s.r).map(([l, r]) => [l, r.v.slice()])),
      m: Object.fromEntries(Object.entries(s.r).map(([l, r]) => [l, r.m])), c: stable(s.c || []), json: JSON.stringify(s) }; })()`;
  const editorSummary = (p) => p.evaluate(summaryOf('lyriconDebug.song()'));
  const urlSummary = (p, url) => p.evaluate(`LC.codec.decode(${JSON.stringify(url)}).then((d) => ${summaryOf('d.song')})`);
  /** Kritérium: žádné smazané id ani text, zbytek stejný jako aktuální verze. */
  function clean(got, want, secret) {
    const bad = [];
    if (got.id !== want.id) bad.push('id');
    if (secret.some((v) => got.a.includes(v) || Object.values(got.v).some((l) => l.includes(v)))) bad.push('smazané id');
    if (/TAJNE/.test(got.json)) bad.push('smazaný text');
    if (JSON.stringify(got.a) !== JSON.stringify(want.a)) bad.push('varianty');
    if (JSON.stringify(got.v) !== JSON.stringify(want.v)) bad.push('seznamy variant');
    if (JSON.stringify(got.m) !== JSON.stringify(want.m)) bad.push('hlavní volby');
    if (got.c !== want.c) bad.push('kombinace ' + got.c.slice(0, 300) + ' ≠ ' + want.c.slice(0, 300));
    return bad;
  }
  async function openShare(p) {
    await p.click('#share');
    await p.waitForSelector('dialog.share-dialog[open]');
  }
  async function closeShare(p) {
    await p.keyboard.press('Escape');
    await waitFor(p, `!document.querySelector('dialog[open]')`, 3000);
  }

  try {
    // ---------- 45a. karta se starou verzí ----------
    {
      const ctx = await context();
      const { page: a, errors: errA } = await open(ctx, base);
      const { id, secret } = await setup(a);
      check('příprava: 15 variant navíc v ukázce', secret.length === 15, String(secret.length));
      const { page: b, errors: errB } = await open(ctx, base);
      await waitFor(b, `lyriconDebug.song().id === ${JSON.stringify(id)}`);
      await del(a, secret);
      const want = await editorSummary(a);
      await waitFor(b, `document.querySelector('#notice').dataset.kind === 'elsewhere'`, 5000);
      await shot(b, 'sf01-stara-karta');
      await openShare(b);
      const fresh = await b.evaluate(`(() => { const d = document.querySelector('dialog.share-dialog'); const f = d.querySelector('.share-fresh'); return { text: f ? f.textContent : '', desc: !!f && d.getAttribute('aria-describedby') === f.id, focus: document.activeElement.classList.contains('share-copy') }; })()`);
      check('A: Sdílet ve staré kartě – tichá věta „Píseň se mezitím změnila v jiné kartě. Sdílíš aktuální verzi.“ (aria-describedby), fokus na Kopírovat odkaz',
        fresh.text === 'Píseň se mezitím změnila v jiné kartě. Sdílíš aktuální verzi.' && fresh.desc && fresh.focus, JSON.stringify(fresh));
      check('A: editor pod dialogem načetl aktuální verzi, lišta „změnila v jiné kartě“ zmizela',
        clean(await editorSummary(b), want, secret).length === 0 && (await noticeKind(b)) !== 'elsewhere', clean(await editorSummary(b), want, secret).join(',') + ' / ' + (await noticeKind(b)));
      await shot(b, 'sf02-stara-karta-dialog');
      let bad = clean(await urlSummary(b, await fieldUrl(b)), want, secret);
      check('A: odkaz v poli = aktuální verze (žádné smazané id ani text, varianty, kombinace a hlavní volby sedí)', bad.length === 0, bad.join(','));
      await b.click('dialog.share-dialog .share-copy');
      await waitFor(b, `lyriconDebug.copied() !== null`);
      bad = clean(await urlSummary(b, await clip(b)), want, secret);
      check('A: Kopírovat odkaz – schránka = aktuální verze', bad.length === 0, bad.join(','));
      const [dl] = await Promise.all([b.waitForEvent('download'), b.click('dialog.share-dialog .share-file')]);
      const fileText = require('node:fs').readFileSync(await dl.path(), 'utf8');
      const fileSong = await b.evaluate(summaryOf(`LC.codec.decodeFile(${JSON.stringify(fileText)}).song`));
      bad = clean(fileSong, want, secret);
      check('A: soubor z dialogu = aktuální verze', bad.length === 0, bad.join(','));
      const [tl] = await Promise.all([b.waitForEvent('download'), b.click('dialog.share-dialog .share-txt button')]);
      const txt = require('node:fs').readFileSync(await tl.path(), 'utf8');
      await closeShare(b);
      await a.bringToFront();
      await openShare(a);
      const [ta] = await Promise.all([a.waitForEvent('download'), a.click('dialog.share-dialog .share-txt button')]);
      const txtA = require('node:fs').readFileSync(await ta.path(), 'utf8');
      check('A: TXT z dialogu = TXT aktuální verze (z karty, která varianty smazala)', txt === txtA && !/TAJNE/.test(txt), txt.slice(0, 80));
      await closeShare(a);
      check('A: bez chyb konzole', errA.length === 0 && errB.length === 0, [...errA, ...errB].join(' | '));
      await ctx.close();
    }

    // ---------- 45b. dialog otevřený před změnou v jiné kartě ----------
    {
      const ctx = await context();
      const { page: a, errors: errA } = await open(ctx, base);
      const { id, secret } = await setup(a);
      const { page: b, errors: errB } = await open(ctx, base);
      await waitFor(b, `lyriconDebug.song().id === ${JSON.stringify(id)}`);
      await a.bringToFront();
      await openShare(a);
      const len0 = await a.textContent('dialog.share-dialog .share-len');
      await a.click('dialog.share-dialog .share-copy');
      await waitFor(a, `document.querySelector('dialog.share-dialog .share-copy').textContent === 'Zkopírováno ✓'`);
      await del(b, secret);
      const want = await editorSummary(b);
      await waitFor(a, `!/TAJNE/.test(JSON.stringify(document.querySelector('dialog.share-dialog .share-url').value)) && document.querySelector('dialog.share-dialog .share-msg').textContent !== 'Odkaz zkopírován.'`, 5000);
      await waitFor(a, `LC.codec.decode(document.querySelector('dialog.share-dialog .share-url').value).then((d) => !JSON.stringify(d.song).includes('TAJNE'))`, 5000);
      const st = await a.evaluate(`(() => { const d = document.querySelector('dialog.share-dialog'); return { btn: d.querySelector('.share-copy').textContent, focus: d.contains(document.activeElement) && document.activeElement !== document.body, len: d.querySelector('.share-len').textContent, open: d.open }; })()`);
      check('B: dialog se obnovil na místě – „Píseň se mezitím změnila v jiné kartě. Odkaz se obnovil na aktuální verzi. Zkopíruj ho znovu.“',
        (await msgText(a)) === 'Píseň se mezitím změnila v jiné kartě. Odkaz se obnovil na aktuální verzi. Zkopíruj ho znovu.', await msgText(a));
      check('B: tlačítko zpět na „Kopírovat odkaz“, nová délka, fokus v dialogu (ne body)', st.btn === 'Kopírovat odkaz' && st.len !== len0 && st.focus && st.open, JSON.stringify(st) + ' / ' + len0);
      check('B: editor karty s dialogem načetl aktuální verzi', clean(await editorSummary(a), want, secret).length === 0);
      await shot(a, 'sf03-dialog-obnoveny');
      let bad = clean(await urlSummary(a, await fieldUrl(a)), want, secret);
      check('B: odkaz v poli = aktuální verze', bad.length === 0, bad.join(','));
      await a.click('dialog.share-dialog .share-copy');
      await waitFor(a, `document.querySelector('dialog.share-dialog .share-copy').textContent === 'Zkopírováno ✓'`);
      bad = clean(await urlSummary(a, await clip(a)), want, secret);
      check('B: Kopírovat odkaz po obnovení – schránka = aktuální verze', bad.length === 0, bad.join(','));
      // Pojistka: jiná karta změní píseň a klepnutí přijde dřív, než se dialog sám obnoví.
      const before = await clip(a);
      await b.evaluate(`(async () => { lyriconDebug.act({ type: 'setTitle', t: 'Nový název z jiné karty' }); await lyriconDebug.flush(); })()`);
      await a.click('dialog.share-dialog .share-copy');
      const guardMsg = await msgText(a);
      check('B pojistka: klepnutí na starý odkaz nic nezkopíruje', (await clip(a)) === before);
      await waitFor(a, `/Nový název z jiné karty/.test(document.querySelector('dialog.share-dialog h2').textContent)`, 5000);
      check('B pojistka: zpráva „Píseň se mezitím změnila v jiné kartě. Odkaz se obnovil, zkopíruj ho znovu.“, nadpis s novým názvem',
        (await msgText(a)) === 'Píseň se mezitím změnila v jiné kartě. Odkaz se obnovil, zkopíruj ho znovu.', guardMsg + ' → ' + (await msgText(a)));
      await a.click('dialog.share-dialog .share-copy');
      await waitFor(a, `document.querySelector('dialog.share-dialog .share-copy').textContent === 'Zkopírováno ✓'`);
      const s2 = await a.evaluate(`navigator.clipboard.readText().then((u) => LC.codec.decode(u)).then((d) => d.song.t)`);
      check('B pojistka: další klepnutí zkopíruje aktuální verzi', s2 === 'Nový název z jiné karty', s2);

      // ---------- 45c. dávka úprav v této kartě za otevřeného dialogu ----------
      await a.evaluate(`(() => { const m = document.querySelector('dialog.share-dialog .share-msg'); window.__msgs = []; new MutationObserver(() => window.__msgs.push(m.textContent)).observe(m, { childList: true, characterData: true, subtree: true }); })()`);
      await a.evaluate(`(async () => { const s = lyriconDebug.song(); const l = LC.model.lineOrder(s)[0];
        for (let i = 0; i < 3; i++) { lyriconDebug.act({ type: 'addVariant', line: l, x: 'dávka ' + i }); await new Promise((r) => setTimeout(r, 120)); } })()`);
      await waitFor(a, `document.querySelector('dialog.share-dialog .share-msg').textContent === 'Píseň se změnila, odkaz se obnovil. Zkopíruj ho znovu.'`, 5000);
      await a.waitForTimeout(800);
      const msgs = await a.evaluate('window.__msgs');
      const inField = await a.evaluate(`LC.codec.decode(document.querySelector('dialog.share-dialog .share-url').value).then((d) => Object.values(d.song.a).filter((v) => /^dávka /.test(v.x)).length)`);
      check('C: dávka úprav v této kartě (po kopírování) = jedna zpráva „Píseň se změnila, odkaz se obnovil. Zkopíruj ho znovu.“, odkaz se všemi třemi změnami',
        msgs.filter((x) => x).length === 1 && inField === 3, JSON.stringify(msgs) + ' / ' + inField);
      await closeShare(a);
      check('B/C: bez chyb konzole', errA.length === 0 && errB.length === 0, [...errA, ...errB].join(' | '));
      await ctx.close();
    }

    // ---------- 45d. Načíst změny ve staré kartě, pak Sdílet ----------
    {
      const ctx = await context();
      const { page: a, errors: errA } = await open(ctx, base);
      const { id, secret } = await setup(a);
      const { page: b, errors: errB } = await open(ctx, base);
      await waitFor(b, `lyriconDebug.song().id === ${JSON.stringify(id)}`);
      await del(a, secret);
      const want = await editorSummary(a);
      await waitFor(b, `document.querySelector('#notice').dataset.kind === 'elsewhere'`, 5000);
      await b.click('#notice button:has-text("Načíst změny")');
      await waitFor(b, `!JSON.stringify(lyriconDebug.song()).includes('TAJNE')`);
      await openShare(b);
      const bad = clean(await urlSummary(b, await fieldUrl(b)), want, secret);
      check('D: Načíst změny a pak Sdílet – odkaz = aktuální verze (ne poslední zápis karty)', bad.length === 0, bad.join(','));
      await closeShare(b);
      check('D: bez chyb konzole', errA.length === 0 && errB.length === 0, [...errA, ...errB].join(' | '));
      await ctx.close();
    }

    // ---------- 45e. souběh: výběr verze ----------
    {
      const ctx = await context();
      const { page: a, errors: errA } = await open(ctx, base);
      const { id, secret } = await setup(a);
      const { page: b, errors: errB } = await open(ctx, base);
      await waitFor(b, `lyriconDebug.song().id === ${JSON.stringify(id)}`);
      // B píše (zápis čeká), A mezitím smaže varianty.
      await b.click('#editor .line .text');
      await b.keyboard.press('End');
      await b.keyboard.type(' psaní v B');
      await del(a, secret);
      const want = await editorSummary(a);
      await b.click('#share');
      await b.waitForSelector('dialog.share-choice[open]');
      const ch = await b.evaluate(`(() => { const d = document.querySelector('dialog.share-choice'); return { h: d.querySelector('h2').textContent, text: d.querySelector('.share-choice-text').textContent,
        buttons: [...d.querySelectorAll('.dialog-buttons button')].map((x) => x.textContent).join('|'), focus: document.activeElement.textContent }; })()`);
      check('souběh: dialog „Kterou verzi sdílet?“ – text o jiné kartě a kopii, tlačítka Zrušit | Sdílet kopii | Sdílet aktuální verzi, fokus na Sdílet aktuální verzi',
        ch.h === 'Kterou verzi sdílet?' && /^Píseň „Marešův Blues“ se mezitím změnila v jiné kartě\. Změny z této karty jsou uložené jako kopie „Marešův Blues \(souběžná úprava \d+\. \d+\.\)“\. Kopie může obsahovat i to, co se v aktuální verzi mezitím smazalo\.$/.test(ch.text) &&
        ch.buttons === 'Zrušit|Sdílet kopii|Sdílet aktuální verzi' && ch.focus === 'Sdílet aktuální verzi', JSON.stringify(ch));
      await shot(b, 'sf04-vyber-verze');
      await b.keyboard.press('Escape');
      await waitFor(b, `!document.querySelector('dialog[open]')`, 3000);
      check('souběh: Esc = Zrušit, nic se nesdílí, fokus zpět na Sdílet, lišta souběhu zůstala',
        (await b.evaluate(`document.activeElement.id`)) === 'share' && (await noticeKind(b)) === 'conflict', (await b.evaluate(`document.activeElement.id`)) + ' / ' + (await noticeKind(b)));
      await b.click('#share');
      await b.waitForSelector('dialog.share-choice[open]');
      check('souběh: po Zrušit se Sdílet ptá znovu', true);
      await b.click('dialog.share-choice .dialog-buttons .primary');
      await b.waitForSelector('dialog.share-dialog[open]');
      const note = await b.textContent('dialog.share-dialog .share-fresh');
      check('Sdílet aktuální verzi: otevřel se originál, věta „Sdílíš aktuální verzi. Změny z této karty zůstaly v kopii „…“.“',
        (await b.evaluate('lyriconDebug.song().id')) === id && /^Sdílíš aktuální verzi\. Změny z této karty zůstaly v kopii „Marešův Blues \(souběžná úprava \d+\. \d+\.\)“\.$/.test(note), note);
      const bad = clean(await urlSummary(b, await fieldUrl(b)), want, secret);
      check('Sdílet aktuální verzi: odkaz = aktuální verze originálu', bad.length === 0, bad.join(','));
      await shot(b, 'sf05-sdilet-aktualni');
      await closeShare(b);
      // Druhý souběh: tentokrát Sdílet kopii.
      await b.click('#editor .line .text');
      await b.keyboard.press('End');
      await b.keyboard.type(' znovu v B');
      await a.evaluate(`(async () => { await new Promise((r) => setTimeout(r, 50)); })()`);
      await b.evaluate(`(async () => { const k = ${JSON.stringify(P + id)}; const s = (await LC.codec.decode(localStorage.getItem(k))).song;
        const n = LC.ops.apply(s, { type: 'setTitle', t: 'Marešův Blues v2' }).song; localStorage.setItem(k, LC.codec.withFragment(location.href, await LC.codec.encode(n))); })()`);
      await b.click('#share');
      await b.waitForSelector('dialog.share-choice[open]');
      await b.click('dialog.share-choice .dialog-buttons button:has-text("Sdílet kopii")');
      await b.waitForSelector('dialog.share-dialog[open]');
      const cp = await b.evaluate(`(() => { const d = document.querySelector('dialog.share-dialog'); return { h: d.querySelector('h2').textContent, note: d.querySelector('.share-fresh').textContent, id: lyriconDebug.song().id }; })()`);
      const copyUrl = await urlSummary(b, await fieldUrl(b));
      check('Sdílet kopii: nadpis s názvem kopie, věta o kopii, odkaz = kopie se změnami z této karty',
        /^Sdílet „Marešův Blues \(souběžná úprava \d+\. \d+\.\)“$/.test(cp.h) && cp.note === 'Sdílíš kopii se změnami z této karty. Může obsahovat i to, co se v aktuální verzi smazalo.' &&
        cp.id !== id && copyUrl.id === cp.id && /znovu v B/.test(copyUrl.json), JSON.stringify(cp));
      await closeShare(b);
      await b.click('#share');
      await b.waitForSelector('dialog.share-dialog[open], dialog.share-choice[open]');
      check('Sdílet kopii: pro tuto kopii se už neptá (rovnou dialog Sdílet)', await b.evaluate(`!!document.querySelector('dialog.share-dialog[open]') && !document.querySelector('dialog.share-choice')`));
      await closeShare(b);
      check('souběh: bez chyb konzole', errA.length === 0 && errB.length === 0, [...errA, ...errB].join(' | '));
      await ctx.close();
    }

    // ---------- 45f. plné úložiště: kopii ze souběhu nejde zapsat ----------
    {
      const ctx = await context();
      await ctx.addInitScript(() => {
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) {
          if (/** @type {any} */ (window).__full && String(k).startsWith('lyricon:song:')) throw new DOMException('plné úložiště', 'QuotaExceededError');
          return set.call(this, k, v);
        };
      });
      const { page: a, errors: errA } = await open(ctx, base);
      const { id, secret } = await setup(a);
      const { page: b, errors: errB } = await open(ctx, base);
      await waitFor(b, `lyriconDebug.song().id === ${JSON.stringify(id)}`);
      await b.evaluate('window.__full = true');
      await b.click('#editor .line .text');
      await b.keyboard.press('End');
      await b.keyboard.type(' neuloženo');
      await waitFor(b, `document.querySelector('#notice').dataset.kind === 'quota'`, 5000);
      await del(a, secret);
      const keys0 = await b.evaluate(`Object.keys(localStorage).filter((k) => k.startsWith(${JSON.stringify(P)})).sort().join()`);
      const text0 = await b.evaluate('JSON.stringify(lyriconDebug.song().a)');
      await b.click('#share');
      await b.waitForTimeout(1200);
      const st = await b.evaluate(`({ dialog: !!document.querySelector('dialog[open]'), kind: document.querySelector('#notice').dataset.kind, text: document.querySelector('#notice .notice-text').textContent,
        id: lyriconDebug.song().id, title: lyriconDebug.song().t, a: JSON.stringify(lyriconDebug.song().a), keys: Object.keys(localStorage).filter((k) => k.startsWith(${JSON.stringify(P)})).sort().join(), copied: lyriconDebug.copied() })`);
      check('plné úložiště + souběh: Sdílet nic nevydá (žádný dialog), lišta o plném úložišti',
        !st.dialog && st.kind === 'quota' && /^Nedaří se ukládat – úložiště prohlížeče je plné\./.test(st.text) && st.copied === null, JSON.stringify({ dialog: st.dialog, kind: st.kind, text: st.text }));
      check('plné úložiště + souběh: píseň se nepřepnula ani nenačetla (stejné id a název, rozepsaný text zůstal), v úložišti žádná kopie',
        st.id === id && st.title === 'Marešův Blues' && st.a === text0 && /neuloženo/.test(st.a) && st.keys === keys0, JSON.stringify({ id: st.id === id, t: st.title, keys: st.keys === keys0 }));
      await shot(b, 'sf06-plne-uloziste');
      await b.evaluate('window.__full = false');
      await b.click('#share');
      await b.waitForSelector('dialog.share-choice[open]', { timeout: 5000 });
      check('plné úložiště: po uvolnění místa se kopie zapíše a Sdílet nabídne výběr verze', true);
      await b.keyboard.press('Escape');
      await waitFor(b, `!document.querySelector('dialog[open]')`, 3000);
      // Kopie je zapsaná; úložiště se znovu zaplní a do kopie se píše dál.
      const copyId = await b.evaluate('lyriconDebug.song().id');
      const copyKey = JSON.stringify(P + copyId);
      const stateOf = `({ dialog: !!document.querySelector('dialog[open]'), kind: document.querySelector('#notice').classList.contains('hidden') ? '' : document.querySelector('#notice').dataset.kind,
        id: lyriconDebug.song().id, a: JSON.stringify(lyriconDebug.song().a), copied: lyriconDebug.copied() })`;
      await b.evaluate('window.__full = true');
      await b.click('#editor .line .text');
      await b.keyboard.press('End');
      await b.keyboard.type(' po zaplnění');
      await waitFor(b, `document.querySelector('#notice').dataset.kind === 'quota' && !document.querySelector('#notice').classList.contains('hidden')`, 5000);
      await b.click('#share');
      await b.waitForTimeout(1200);
      let s2 = await b.evaluate(stateOf);
      check('plné úložiště po kopii: Sdílet nenabídne výběr verze ani dialog, jen lišta o plném úložišti; kopie zůstala otevřená s rozepsaným textem',
        !s2.dialog && s2.kind === 'quota' && s2.copied === null && s2.id === copyId && /po zaplnění/.test(s2.a), JSON.stringify({ ...s2, a: /po zaplnění/.test(s2.a) }));
      await shot(b, 'sf06b-plne-uloziste-kopie');
      // Výběr verze otevřený dřív, než se úprava nepovedla zapsat: Sdílet aktuální verzi nepřepne.
      await b.evaluate('window.__full = false');
      await b.evaluate('lyriconDebug.flush()');
      await b.click('#share');
      await b.waitForSelector('dialog.share-choice[open]', { timeout: 5000 });
      await b.evaluate(`window.__full = true; lyriconDebug.act((s) => LC.ops.apply(s, { type: 'setTitle', t: 'Kopie po zaplnění' }).song)`);
      await b.click('dialog.share-choice .dialog-buttons .primary');
      await b.waitForTimeout(1200);
      s2 = await b.evaluate(stateOf);
      const title2 = await b.evaluate('lyriconDebug.song().t');
      check('plné úložiště po kopii: Sdílet aktuální verzi nepřepne na originál (nezapsaná úprava kopie), jen lišta o plném úložišti',
        !s2.dialog && s2.kind === 'quota' && s2.id === copyId && title2 === 'Kopie po zaplnění' && s2.copied === null, JSON.stringify({ ...s2, a: undefined, title2 }));
      await b.evaluate('window.__full = false');
      await b.evaluate('lyriconDebug.flush()');
      const stored = await b.evaluate(`LC.codec.decode(localStorage.getItem(${copyKey})).then((d) => ({ t: d.song.t, a: JSON.stringify(d.song.a) }))`);
      check('plné úložiště po kopii: po uvolnění místa se rozepsaný text i název kopie zapíšou',
        /po zaplnění/.test(stored.a) && stored.t === 'Kopie po zaplnění', JSON.stringify({ t: stored.t }));
      check('plné úložiště: bez chyb konzole', errA.length === 0 && errB.length === 0, [...errA, ...errB].join(' | '));
      await ctx.close();
    }

    // ---------- 45g. druhé zařízení: aktualizace synchronizací, pak Sdílet ----------
    {
      const fake = new FakeGitHub();
      fake.addRepo(FULL);
      fake.addToken(TOKEN_A, [FULL]);
      fake.addToken(TOKEN_B, [FULL]);
      const outside = [];
      const ghContext = async () => {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
        contexts.push(ctx);
        await ctx.route(() => true, async (route) => {
          const req = route.request();
          const u = req.url();
          if (u.startsWith('https://api.github.com/')) {
            const out = fake.handle({ method: req.method(), url: u, headers: req.headers(), body: req.postData() });
            return route.fulfill({ status: out.status, headers: out.headers, body: out.body });
          }
          if (u.startsWith('file:') || u.startsWith('data:')) return route.continue();
          outside.push(u);
          return route.abort();
        });
        return ctx;
      };
      const connect = async (p, token) => {
        await p.click('#library .lib-storage');
        await p.waitForSelector('dialog.storage-dialog[open]');
        await p.click('.gh-start');
        await p.fill('#gh-repo', FULL);
        await p.fill('#gh-token', token);
        await p.click('.gh-submit');
        await p.waitForSelector('.gh-done', { timeout: 15000 });
        await p.click('.gh-done');
        await waitFor(p, `!document.querySelector('dialog[open]')`, 3000);
      };
      const idle = (p) => waitFor(p, `document.querySelector('#cloud').dataset.kind === 'ok' && !lyriconDebug.cloud().syncing && !!lyriconDebug.cloud().last`, 15000);
      const ctxA = await ghContext();
      const { page: a, errors: errA } = await open(ctxA, fileUrl);
      await a.evaluate(TIMING);
      const { id, secret } = await setup(a);
      await connect(a, TOKEN_A);
      await idle(a);
      const ctxB = await ghContext();
      const { page: b, errors: errB } = await open(ctxB, fileUrl);
      await b.evaluate(TIMING);
      await connect(b, TOKEN_B);
      await idle(b);
      await b.click(`#library .song-open:has-text("Marešův Blues")`);
      await waitFor(b, `lyriconDebug.song().id === ${JSON.stringify(id)} && JSON.stringify(lyriconDebug.song()).includes('TAJNE')`);
      await b.evaluate('lyriconDebug.flush()');
      await del(a, secret);
      const want = await editorSummary(a);
      await waitFor(b, `!JSON.stringify(lyriconDebug.song()).includes('TAJNE') && /aktualizována z jiného/.test(document.querySelector('#notice').textContent)`, 20000);
      await openShare(b);
      const bad = clean(await urlSummary(b, await fieldUrl(b)), want, secret);
      check('druhé zařízení: po aktualizaci synchronizací Sdílet vydá aktuální verzi (ne poslední zápis karty)', bad.length === 0, bad.join(','));
      await shot(b, 'sf07-druhe-zarizeni');
      await closeShare(b);
      const errs = [...errA, ...errB].filter((e) => !NET_NOISE.test(e));
      check('druhé zařízení: nic nejde ven, bez chyb konzole', outside.length === 0 && errs.length === 0, [...outside, ...errs].join(' | '));
    }

    // ---------- 45h. úprava (jako od AI) během zápisu při otevírání dialogu ----------
    {
      const ctx = await context();
      const { page: a, errors: errA } = await open(ctx, base);
      await setup(a);
      // Rozepsaná změna a hned Sdílet (ve stejném kroku, zápis tedy čeká); první zápis po klepnutí
      // dostane uprostřed úpravu písně.
      await a.evaluate(`(() => { const enc = LC.codec.encode; window.__hit = false;
        LC.codec.encode = async (...x) => { const r = await enc(...x);
          if (!window.__hit) { window.__hit = true; lyriconDebug.act((s) => LC.ops.apply(s, { type: 'setTitle', t: 'Změna během zápisu' }).song); }
          return r; };
        lyriconDebug.act((s) => LC.ops.apply(s, { type: 'setTitle', t: 'Rozepsáno' }).song);
        document.querySelector('#share').click(); })()`);
      await a.waitForSelector('dialog.share-dialog[open]');
      const got = await urlSummary(a, await fieldUrl(a));
      const hit = await a.evaluate('window.__hit');
      check('úprava během zápisu při otevírání: pole hned obsahuje odkaz se změnou (ne stav před ní)', hit && /Změna během zápisu/.test(got.json), hit + ' ' + got.json.slice(0, 160));
      await closeShare(a);
      check('úprava během zápisu: bez chyb konzole', errA.length === 0, errA.join(' | '));
    }
  } finally {
    for (const c of contexts) await c.close().catch(() => {});
  }
};
