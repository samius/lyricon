// Smoke 28 – záloha × GitHub proti falešnému GitHubu
// (test/fake-github.js) v procesu testu; požadavek mimo 127.0.0.1 a falešné api.github.com test shodí.
// Trvalé úložiště je podvržené (persisted() → false, počet žádostí v sessionStorage, přežije reload),
// systémové Sdílet (navigator.canShare / share) taky. Tokeny, účty a repa jsou vymyšlené (Tomáš TK).
//  - hint v Toto zařízení – GitHub ukládá / offline „Nevadí…“, token nefunguje „Dokud GitHub neukládá…“,
//    po Vyměnit token zpátky „Nevadí…“ (vypršené přihlášení přes GitHub App hlídá smoke 23);
//  - persist(): Firefox: Připojit tokenem 1×, psaní ani v nové relaci nežádá; Chromium první úprava 1×;
//  - štítek ze zálohy: aria-label kopie ze zálohy vždy, 320/390 px s dlouhým názvem, z odkazu, ze zálohy a 3 štítky;
//  - Sdílet zálohu: Uložit zálohu knihovny… (dotyk + canShare), AbortError, NotAllowedError → stažení, bez canShare,
//    počítač, prázdná knihovna, dvojklik, persist() i ve Firefoxu; 390/1280 světlý i tmavý.
// Jen sekce 28: SMOKE_ONLY=28.
'use strict';
const path = require('node:path');
const { FakeGitHub } = require('../test/fake-github.js');
const LC = require(path.join(__dirname, '..', 'test', 'load.js'));

const FULL = 'tomas-pise/lyricon-zaloha';
const TOKEN_A = 'github_pat_11TOMASZALOHA0000000000000000000';
const TOKEN_A2 = 'github_pat_11TOMASZALOHA2000000000000000000';
const TOKEN_B = 'github_pat_11TOMASZALOHB0000000000000000000';
const NET_NOISE = /Failed to load resource: the server responded with a status of (304|401|403|404|409|422|502)/;
const FIREFOX = 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0';
const FIREFOX_ANDROID = 'Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0';
const OK_HINT = 'Nevadí – písně jsou uložené v GitHubu.';
const ERR_HINT = 'Dokud GitHub neukládá, jsou nové změny jen v tomto prohlížeči.';
const FILE_RE = /^lyricon-zaloha-knihovny-\d{4}-\d{2}-\d{2}\.lyricon-knihovna$/;

/** Podvržené trvalé úložiště: nepovolené, žádosti se počítají v sessionStorage (přežijí reload). */
const PERSIST_STUB = `(() => {
  const sm = navigator.storage;
  if (!sm) return;
  window.__persistCalls = () => +(sessionStorage.getItem('smoke:persist') || 0);
  Object.defineProperty(sm, 'persisted', { value: async () => false, configurable: true });
  Object.defineProperty(sm, 'persist', { value: async () => { sessionStorage.setItem('smoke:persist', String(window.__persistCalls() + 1)); return false; }, configurable: true });
})()`;

/**
 * Podvržené systémové Sdílet. window.__share: can (canShare), mode ('ok' | 'abort' | 'notallowed'),
 * delay (ms), calls (zaznamenaná volání share). none = prohlížeč bez canShare / share.
 * @param {{ none?: boolean }} [opts]
 */
const shareStub = (opts = {}) => `(() => {
  const st = { can: true, mode: 'ok', delay: 0, calls: [], asked: [] };
  window.__share = st;
  if (${!!opts.none}) {
    delete Navigator.prototype.canShare;
    delete Navigator.prototype.share;
    return;
  }
  Object.defineProperty(Navigator.prototype, 'canShare', { configurable: true, value: function (d) {
    st.asked.push((d.files || []).map((f) => f.name + '|' + f.type));
    return st.can && !!d.files && d.files.length > 0;
  } });
  Object.defineProperty(Navigator.prototype, 'share', { configurable: true, value: async function (d) {
    const f = d.files || [];
    const rec = { n: f.length, name: f[0] && f[0].name, type: f[0] && f[0].type, title: d.title, hasText: 'text' in d, hasUrl: 'url' in d, content: f[0] ? await f[0].text() : '' };
    st.calls.push(rec);
    if (st.delay) await new Promise((r) => setTimeout(r, st.delay));
    if (st.mode === 'abort') throw new DOMException('Share canceled', 'AbortError');
    if (st.mode === 'notallowed') throw new DOMException('Must be handling a user gesture', 'NotAllowedError');
  } });
})()`;

/** Píseň do knihovny (stejně jako po synchronizaci/odkazu): id, název, čas, f, štítky. */
function songOf(t, text, opts = {}) {
  const u = opts.u || Date.now();
  let s = LC.model.createSong({ id: LC.util.randomSongId(), t, now: u });
  s = LC.ops.apply(s, { type: 'insertParts', index: 0, parts: LC.paste.parseText(text) }, { now: u }).song;
  s = LC.ops.apply(s, { type: 'deletePart', part: s.p[s.p.length - 1].i }, { now: u }).song;
  if (opts.tags) s = LC.ops.apply(s, { type: 'setTags', tags: opts.tags }, { now: u }).song;
  return { ...s, u, ...(opts.f ? { f: 1 } : {}) };
}

/** @param {any} t pomocníci ze smoke.js */
module.exports = async function smokeBackupShare(t) {
  const { browser, port, check, open, shot, waitFor, typeLine } = t;
  const http = `http://127.0.0.1:${port}/sub/dir/index.html`;
  const fake = new FakeGitHub();
  fake.addRepo(FULL);
  fake.addToken(TOKEN_A, [FULL]);
  fake.addToken(TOKEN_B, [FULL]);
  const outside = [];
  const contexts = [];
  const allErrors = [];

  async function context(opts = {}, init = []) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true, ...opts });
    contexts.push(ctx);
    await ctx.route(() => true, async (route) => {
      const req = route.request();
      const u = req.url();
      if (u.startsWith('https://api.github.com/')) {
        const out = fake.handle({ method: req.method(), url: u, headers: req.headers(), body: req.postData() });
        return route.fulfill({ status: out.status, headers: out.headers, body: out.body });
      }
      if (/^http:\/\/127\.0\.0\.1:\d+\//.test(u) || u.startsWith('file:') || u.startsWith('data:') || u.startsWith('blob:')) return route.continue();
      outside.push(u);
      return route.abort();
    });
    for (const s of [PERSIST_STUB, ...init]) await ctx.addInitScript(s);
    const { page, errors } = await open(ctx, http);
    allErrors.push(errors);
    return { ctx, page };
  }
  /** Písně rovnou do úložiště a reload (knihovna jako po obnovení / synchronizaci). */
  async function seed(pg, songs) {
    await pg.evaluate((list) => {
      for (const [id, url] of list) localStorage.setItem('lyricon:song:' + id, url);
    }, songs.map((s) => [s.id, LC.codec.withFragment(http, LC.codec.encodeSync(s))]));
    await pg.goto(http);
    await pg.waitForSelector('html[data-ready="1"]', { timeout: 10000 });
  }
  async function newSong(pg, title, text, first = false) {
    if (!first) {
      await pg.click('.new-song');
      await pg.click('.menu [role="menuitem"]:has-text("Prázdná")');
      await waitFor(pg, `lyriconDebug.song().p.length === 1 && !!document.activeElement && document.activeElement.matches('#editor .line .text') && document.activeElement.value === ''`);
    }
    await pg.click('.line .text');
    await typeLine(pg, text);
    await pg.fill('#title', title);
    await pg.evaluate('lyriconDebug.flush()');
  }
  async function edit(pg, text) {
    await pg.click('.line .text');
    await pg.keyboard.press('End');
    await typeLine(pg, text);
    await pg.evaluate('lyriconDebug.flush()');
  }
  async function openDialog(pg) {
    if (await pg.evaluate(`!!document.querySelector('dialog.storage-dialog[open]')`)) return;
    if (!(await pg.isVisible('#library .lib-storage'))) await pg.click('#lib-toggle');
    await pg.click('#library .lib-storage');
    await pg.waitForSelector('dialog.storage-dialog[open]');
  }
  async function closeDialog(pg) {
    await pg.keyboard.press('Escape');
    await waitFor(pg, "!document.querySelector('dialog[open]')", 3000);
  }
  async function connect(pg, token) {
    await openDialog(pg);
    await pg.click('.gh-start');
    await pg.waitForSelector('#gh-repo');
    await pg.fill('#gh-repo', FULL);
    await pg.fill('#gh-token', token);
    await pg.click('.gh-submit');
    await pg.waitForSelector('.gh-done', { timeout: 15000 });
    await pg.click('.gh-done');
    await waitFor(pg, "!document.querySelector('dialog[open]')", 3000);
  }
  const hint = (pg) => pg.evaluate(`(() => { const e = document.querySelector('.storage-dialog .persist-hint'); return e && !e.classList.contains('hidden') ? e.textContent : null; })()`);
  const persistCalls = (pg) => pg.evaluate('window.__persistCalls()');
  const backupView = (pg) => pg.evaluate(`(() => { const b = document.querySelector('.storage-dialog .backup-download'); const r = b.getBoundingClientRect();
    return { text: b.textContent, msg: document.querySelector('.storage-dialog .backup-msg').textContent, focus: document.activeElement === b, busy: b.getAttribute('aria-disabled'), h: Math.round(r.height), w: Math.round(r.width) }; })()`);
  /** Klik na tlačítko zálohy; vrací počet stažení (jméno posledního) během `ms`. */
  async function clickBackup(pg, ms = 800, twice = false) {
    const names = [];
    const on = (d) => names.push(d.suggestedFilename());
    pg.on('download', on);
    if (twice) await pg.evaluate(`(() => { const b = document.querySelector('.storage-dialog .backup-download'); b.click(); b.click(); })()`);
    else await pg.click('.storage-dialog .backup-download');
    await waitFor(pg, `document.querySelector('.storage-dialog .backup-download').getAttribute('aria-disabled') === null`, 5000);
    await pg.waitForTimeout(ms);
    pg.off('download', on);
    return names;
  }

  try {
    // ---------- Hint v Toto zařízení podle stavu GitHubu ----------
    const { ctx: ctxA, page: a } = await context();
    await newSong(a, 'Noční vlak', 'Na nádraží svítí lampa', true);
    await connect(a, TOKEN_A);
    await openDialog(a);
    await waitFor(a, `!!document.querySelector('.storage-dialog .persist-hint') && document.querySelector('.storage-dialog .persist-hint').textContent !== ''`);
    check('hint úložiště: GitHub ukládá, úložiště nepovolené → „Nevadí – písně jsou uložené v GitHubu.“', (await hint(a)) === OK_HINT, await hint(a));
    await ctxA.setOffline(true);
    await waitFor(a, `document.querySelector('.gh-sync').disabled`);
    await a.waitForTimeout(300);
    check('hint úložiště: offline (není chyba) → pořád „Nevadí…“', (await hint(a)) === OK_HINT, await hint(a));
    await ctxA.setOffline(false);
    await waitFor(a, `!document.querySelector('.gh-sync').disabled`);
    fake.tokens.delete(TOKEN_A);
    // Po návratu online se synchronizace může spustit sama a chybu najít dřív než klik.
    await a.evaluate(`(() => { const b = document.querySelector('.storage-dialog .gh-sync'); if (b && !b.disabled) b.click(); })()`);
    await waitFor(a, `!!document.querySelector('.storage-dialog .gh-problem')`, 10000);
    await waitFor(a, `document.querySelector('.storage-dialog .persist-hint').textContent === ${JSON.stringify(ERR_HINT)}`, 5000);
    const errView = await a.evaluate(`(() => { const e = document.querySelector('.storage-dialog .persist-hint'); const s = getComputedStyle(e);
      return { hint: e.textContent, muted: e.classList.contains('muted'), live: e.getAttribute('aria-live') || e.getAttribute('role') || '', problem: document.querySelector('.storage-dialog .gh-problem').textContent, color: s.color }; })()`);
    check('hint úložiště: token přestal fungovat → „Dokud GitHub neukládá, jsou nové změny jen v tomto prohlížeči.“ (šedě, bez živého oznámení)',
      errView.hint === ERR_HINT && errView.muted && !errView.live && /token přestal fungovat/.test(errView.problem), JSON.stringify(errView));
    await shot(a, 'z01-p1-hint-chyba-1280-svetly');
    await a.emulateMedia({ colorScheme: 'dark' });
    await shot(a, 'z02-p1-hint-chyba-1280-tmavy');
    await a.setViewportSize({ width: 390, height: 844 });
    await a.evaluate(`document.querySelector('.storage-dialog .device-section').scrollIntoView({ block: 'center' })`);
    await shot(a, 'z03-p1-hint-chyba-390-tmavy');
    await a.emulateMedia({ colorScheme: 'light' });
    await shot(a, 'z04-p1-hint-chyba-390-svetly');
    const wrap = await a.evaluate(`(() => { const e = document.querySelector('.storage-dialog .persist-hint'); const d = document.querySelector('dialog.storage-dialog'); return e.scrollWidth <= e.clientWidth && e.getBoundingClientRect().right <= d.getBoundingClientRect().right; })()`);
    check('hint úložiště: 390 px – věta se zalamuje v šířce dialogu', wrap);
    await a.setViewportSize({ width: 1280, height: 900 });
    // Oprava: nový token → hint se sám překreslí.
    fake.addToken(TOKEN_A2, [FULL]);
    await a.click('.storage-dialog .gh-token');
    await a.waitForSelector('dialog.storage-dialog[open] #gh-token');
    await a.fill('#gh-token', TOKEN_A2);
    await a.click('.gh-submit');
    await waitFor(a, `/Token vyměněn/.test(document.querySelector('#toast').textContent)`, 10000);
    await waitFor(a, `document.querySelector('.storage-dialog .persist-hint').textContent === ${JSON.stringify(OK_HINT)}`, 5000);
    check('hint úložiště: po Vyměnit token se hint sám překreslí zpátky na „Nevadí…“', (await hint(a)) === OK_HINT, await hint(a));
    await closeDialog(a);

    // ---------- persist() ve Firefoxu a v Chromiu ----------
    const { page: f } = await context({ userAgent: FIREFOX });
    await newSong(f, 'Zimní', 'Sníh padá potichu', true);
    await edit(f, ' a dál');
    check('persist() Firefox: psaní o trvalé úložiště nežádá', (await persistCalls(f)) === 0, String(await persistCalls(f)));
    await connect(f, TOKEN_B);
    check('persist() Firefox: Připojit tokenem = 1 žádost', (await persistCalls(f)) === 1, String(await persistCalls(f)));
    await edit(f, ' a ještě');
    check('persist() Firefox: psaní po připojení – pořád 1 žádost', (await persistCalls(f)) === 1, String(await persistCalls(f)));

    const { page: f2 } = await context({ userAgent: FIREFOX });
    await newSong(f2, 'Jarní', 'Tráva roste', true);
    await f2.reload();
    await f2.waitForSelector('html[data-ready="1"]', { timeout: 10000 });
    await edit(f2, ' a kvete');
    check('persist() Firefox: dvě relace (reload) s psaním = 0 žádostí', (await persistCalls(f2)) === 0, String(await persistCalls(f2)));

    const { page: c } = await context();
    await newSong(c, 'Letní', 'Slunce pálí', true);
    check('persist() Chromium: první úprava = 1 žádost', (await persistCalls(c)) === 1, String(await persistCalls(c)));
    await edit(c, ' nad polem');
    await newSong(c, 'Podzimní', 'Listí padá');
    check('persist() Chromium: další úpravy – pořád 1 žádost', (await persistCalls(c)) === 1, String(await persistCalls(c)));

    // ---------- Štítek „ze zálohy“ a čtečka ----------
    const OLD = new Date(2025, 11, 12, 10, 0).getTime();
    const longTitle = 'Dlouhá cesta přes hory a doly, kde vítr zpívá a déšť bubnuje do oken starých chalup'.slice(0, 80);
    const tagsLong = ['Koncert v Brně na podzim 2026', 'Akustická verze pro dva hlasy', 'Zkouška ve středu s kapelou'];
    const p3songs = [
      songOf('Zimní (ze zálohy 26. 12.)', 'Sníh padá potichu', { u: OLD }),
      songOf(longTitle + ' (ze zálohy 26. 12.)', 'Vítr zpívá', { u: OLD, f: true, tags: tagsLong }),
      songOf('Jarní (ze zálohy 26. 12.)', 'Tráva', { u: OLD, tags: ['Dejavu'] }),
    ];
    for (const w of [320, 390]) {
      const { page: n } = await context({ viewport: { width: w, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
      await seed(n, p3songs);
      await n.tap('#lib-toggle');
      await n.waitForSelector('#library .song', { state: 'visible' });
      await n.waitForTimeout(400);
      const rows = await n.evaluate(`[...document.querySelectorAll('#library .song')].map((li) => {
        const b = li.querySelector('.song-open'); const m = li.querySelector('.song-meta'); const k = li.querySelector('.tag-backup'); const g = li.querySelector('.song-tags');
        const mr = m.getBoundingClientRect(); const kr = k && k.getBoundingClientRect();
        return { title: li.querySelector('.song-title').textContent, full: li.querySelector('.song-title').title, label: b.getAttribute('aria-label'),
          metaFits: m.scrollWidth <= m.clientWidth, tag: k && k.textContent, tagWhole: !!k && k.scrollWidth === k.clientWidth && kr.right <= mr.right + 0.5 && kr.height < 24,
          tagsCut: !!g && g.scrollWidth > g.clientWidth, tagsEllipsis: !!g && getComputedStyle(g).textOverflow === 'ellipsis' };
      })`);
      const date = LC.text.libraryDate(OLD);
      const zimni = rows.find((r) => r.title === 'Zimní');
      const dlouha = rows.find((r) => r.title === longTitle);
      const jarni = rows.find((r) => r.title === 'Jarní');
      if (w === 390) {
        check('štítek ze zálohy: „Zimní“ se štítkem „ze zálohy 26. 12.“, celý název v popisku', !!zimni && zimni.tag === 'ze zálohy 26. 12.' && zimni.full === 'Zimní (ze zálohy 26. 12.)', JSON.stringify(zimni));
        check('štítek ze zálohy: aria-label kopie ze zálohy i bez štítků: „Zimní, upraveno …, ze zálohy 26. 12.“', !!zimni && zimni.label === 'Zimní, upraveno ' + date + ', ze zálohy 26. 12.', zimni && zimni.label);
        check('štítek ze zálohy: aria-label se štítkem písně: „Jarní, upraveno …, ze zálohy 26. 12., štítky Dejavu“', !!jarni && jarni.label === 'Jarní, upraveno ' + date + ', ze zálohy 26. 12., štítky Dejavu', jarni && jarni.label);
        check('štítek ze zálohy: aria-label z odkazu + ze zálohy + štítky, název bez přípony',
          !!dlouha && dlouha.label === longTitle + ', upraveno ' + date + ', z odkazu, ze zálohy 26. 12., štítky ' + tagsLong.join(', '), dlouha && dlouha.label);
      }
      check(`štítek ze zálohy ${w} px: řádek data nepřetéká, štítek ze zálohy celý, štítky písně s výpustkou`,
        !!dlouha && rows.every((r) => r.metaFits && r.tagWhole) && dlouha.tagsCut && dlouha.tagsEllipsis, JSON.stringify(rows.map((r) => ({ ...r, label: undefined, full: undefined }))));
      await shot(n, `z0${w === 320 ? 5 : 6}-p3-stitek-${w}-svetly`);
      if (w === 390) {
        await n.emulateMedia({ colorScheme: 'dark' });
        await shot(n, 'z07-p3-stitek-390-tmavy');
      }
    }
    {
      const { page: d } = await context({ viewport: { width: 1280, height: 900 } });
      await seed(d, p3songs);
      await d.emulateMedia({ colorScheme: 'dark' });
      await shot(d, 'z08-p3-stitek-1280-tmavy');
      await d.emulateMedia({ colorScheme: 'light' });
      await shot(d, 'z09-p3-stitek-1280-svetly');
    }

    // ---------- Uložit zálohu knihovny… přes systémové Sdílet ----------
    const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
    const two = [songOf('Noční vlak', 'Na nádraží svítí lampa'), songOf('Ranní káva', 'Voní z kuchyně')];
    const { page: s } = await context(PHONE, [shareStub()]);
    await seed(s, two);
    await openDialog(s);
    let v = await backupView(s);
    const asked = await s.evaluate('window.__share.asked');
    check('Sdílet zálohu: dotyk + canShare → tlačítko „Uložit zálohu knihovny…“ (44 px, přes celou šířku)', v.text === 'Uložit zálohu knihovny…' && v.h >= 44 && v.w > 300, JSON.stringify(v));
    check('Sdílet zálohu: canShare se ptá souborem se stejným jménem a typem jako záloha', asked.length >= 1 && asked.every((x) => x.length === 1 && FILE_RE.test(x[0].split('|')[0]) && x[0].endsWith('|application/json')), JSON.stringify(asked));
    check('Sdílet zálohu: persist() před klikem nežádá (otevření dialogu)', (await persistCalls(s)) === 0);
    let dl = await clickBackup(s);
    let calls = await s.evaluate('window.__share.calls');
    const decoded = calls[0] ? await s.evaluate((txt) => { const a = LC.backup.decodeAny(txt); return { kind: a.kind, n: a.songs ? a.songs.length : -1 }; }, calls[0].content) : null;
    check('Sdílet zálohu: share 1×, 1 soubor lyricon-zaloha-knihovny-RRRR-MM-DD.lyricon-knihovna, application/json, title „Záloha knihovny Lyricon“, bez text',
      calls.length === 1 && calls[0].n === 1 && FILE_RE.test(calls[0].name) && calls[0].type === 'application/json' && calls[0].title === 'Záloha knihovny Lyricon' && !calls[0].hasText && !calls[0].hasUrl,
      JSON.stringify(calls.map((x) => ({ ...x, content: x.content.length }))));
    check('Sdílet zálohu: sdílený soubor je záloha knihovny se 2 písněmi', !!decoded && decoded.kind === 'library' && decoded.n === 2, JSON.stringify(decoded));
    v = await backupView(s);
    check('Sdílet zálohu: bez stažení, hláška „Záloha knihovny odeslána přes Sdílet (2 písně).“, fokus na tlačítku', dl.length === 0 && v.msg === 'Záloha knihovny odeslána přes Sdílet (2 písně).' && v.focus, JSON.stringify({ dl, v }));
    check('Sdílet zálohu, persist(): klik na Uložit zálohu knihovny… = 1 žádost o trvalé úložiště (Chromium)', (await persistCalls(s)) === 1, String(await persistCalls(s)));
    await shot(s, 'z10-p4-ulozit-390-svetly');
    await s.emulateMedia({ colorScheme: 'dark' });
    await shot(s, 'z11-p4-ulozit-390-tmavy');
    await s.emulateMedia({ colorScheme: 'light' });

    await s.evaluate(`(() => { document.querySelector('.storage-dialog .backup-msg').textContent = ''; window.__share.mode = 'abort'; })()`);
    dl = await clickBackup(s);
    v = await backupView(s);
    check('Sdílet zálohu: zavřené Sdílet (AbortError) → žádná hláška, žádné stažení, fokus na tlačítku', dl.length === 0 && v.msg === '' && v.focus && (await s.evaluate('window.__share.calls.length')) === 2, JSON.stringify({ dl, v }));

    await s.evaluate(`window.__share.mode = 'notallowed'`);
    dl = await clickBackup(s);
    v = await backupView(s);
    check('Sdílet zálohu: jiné selhání (NotAllowedError) → stažení se stejným jménem + „Sdílení se nepovedlo, záloha se místo toho stáhla (2 písně).“',
      dl.length === 1 && FILE_RE.test(dl[0]) && v.msg === 'Sdílení se nepovedlo, záloha se místo toho stáhla (2 písně).', JSON.stringify({ dl, v }));

    await s.evaluate(`(() => { window.__share.mode = 'ok'; window.__share.delay = 400; })()`);
    const before = await s.evaluate('window.__share.calls.length');
    dl = await clickBackup(s, 300, true);
    check('Sdílet zálohu: rychlý dvojklik → share 1×', (await s.evaluate('window.__share.calls.length')) === before + 1 && dl.length === 0, String((await s.evaluate('window.__share.calls.length')) - before));
    await closeDialog(s);

    // canShare → false (dotyk): stažení jako dnes.
    const { page: s2 } = await context(PHONE, [shareStub(), `window.__share.can = false`]);
    await seed(s2, two);
    await openDialog(s2);
    v = await backupView(s2);
    dl = await clickBackup(s2);
    check('Sdílet zálohu: canShare → false (dotyk) → „Stáhnout zálohu knihovny“, klik = stažení, share nezavolán',
      v.text === 'Stáhnout zálohu knihovny' && dl.length === 1 && FILE_RE.test(dl[0]) && (await s2.evaluate('window.__share.calls.length')) === 0 && (await backupView(s2)).msg === 'Záloha knihovny stažena (2 písně).', JSON.stringify({ v, dl }));

    // Bez navigator.canShare: stažení.
    const { page: s3 } = await context(PHONE, [shareStub({ none: true })]);
    await seed(s3, two);
    await openDialog(s3);
    v = await backupView(s3);
    dl = await clickBackup(s3);
    check('Sdílet zálohu: prohlížeč bez navigator.canShare → „Stáhnout zálohu knihovny“, stažení', v.text === 'Stáhnout zálohu knihovny' && dl.length === 1 && !(await s3.evaluate(`'canShare' in navigator`)), JSON.stringify({ v, dl }));

    // Počítač bez dotyku, canShare → true: stažení.
    const { page: s4 } = await context({ viewport: { width: 1280, height: 900 } }, [shareStub()]);
    await seed(s4, two);
    await openDialog(s4);
    v = await backupView(s4);
    await shot(s4, 'z12-p4-stahnout-1280-svetly');
    dl = await clickBackup(s4);
    check('Sdílet zálohu: 1280 px bez dotyku (canShare → true) → „Stáhnout zálohu knihovny“, share nezavolán, stažení',
      v.text === 'Stáhnout zálohu knihovny' && dl.length === 1 && (await s4.evaluate('window.__share.calls.length')) === 0, JSON.stringify({ v, dl }));

    // Prázdná knihovna.
    const { page: s5 } = await context(PHONE, [shareStub()]);
    await openDialog(s5);
    const empty = await s5.evaluate('lyriconDebug.library().length');
    dl = await clickBackup(s5);
    v = await backupView(s5);
    check('Sdílet zálohu: prázdná knihovna → share nezavolán, „Knihovna je prázdná – zatím není co zálohovat.“',
      v.text === 'Uložit zálohu knihovny…' && (await s5.evaluate('window.__share.calls.length')) === 0 && dl.length === 0 && v.msg === 'Knihovna je prázdná – zatím není co zálohovat.', JSON.stringify({ empty, v, dl }));

    // Firefox (Android) UA: Uložit zálohu = 1 žádost.
    const { page: s6 } = await context({ ...PHONE, userAgent: FIREFOX_ANDROID }, [shareStub()]);
    await seed(s6, two);
    await openDialog(s6);
    await clickBackup(s6);
    check('Sdílet zálohu, persist() Firefox: Uložit zálohu knihovny… = 1 žádost o trvalé úložiště', (await persistCalls(s6)) === 1 && (await s6.evaluate('window.__share.calls.length')) === 1, String(await persistCalls(s6)));

    const errs = allErrors.flat().filter((e) => !NET_NOISE.test(e));
    check('záloha × GitHub: bez chyb konzole', errs.length === 0, errs.join(' | '));
    check('záloha × GitHub: nic nešlo ven', outside.length === 0, outside.join(' | '));
  } finally {
    for (const ctx of contexts) await ctx.close().catch(() => {});
  }
};
