// Smoke 22 – v1.1 krok 4: automatická synchronizace v aplikaci proti falešnému GitHubu (test/fake-github.js)
// v procesu testu; požadavek mimo 127.0.0.1 a falešné api.github.com test shodí (nic nejde ven). Časování
// automatiky je zkrácené přes lyriconDebug.syncTiming (klid 1,5 s, nejpozději 5 s, stahování po 2,5 s).
// Tokeny, účty a repa jsou vymyšlené (Tomáš TK).
//  - TXT vedle písně v Pokročilých (výchozí vypnutý), automatické odeslání po klidu bez klikání, TXT v repu;
//  - ukazatel v hlavičce: Uloženo + ikona mraku s fajfkou / Uloženo + mrak (čeká) / offline / GitHub neukládá + varování (lišta jednou),
//    klik = dialog; telefon jen ikona (mrak s křížkem, varování) (44×44);
//  - druhé zařízení: otevřená píseň se sama přenačte (lišta „aktualizována z jiného zařízení“), souběh
//    u otevřené písně = kopie + lišta [Otevřít verzi z jiného zařízení], u neotevřené lišta [Zobrazit],
//    smazání jinde u otevřené písně (lišta), „smazána i z GitHubu“ [Vrátit];
//  - po návratu online se změny odešlou samy; průběh „Načítám písně z GitHubu… N z 40“;
//  - karta s písní, kterou jiná karta smazala (Odpojit a smazat), ji další úpravou neuloží zpět;
//  - souběžné přídavky na dvou zařízeních se sloučí (bez kopie): otevřená píseň lišta „sloučena se
//    změnami z jiného zařízení“, neotevřená lišta „1 píseň se změnila na dvou zařízeních – změny jsou sloučené.“ [Zobrazit],
//    při psaní Načíst změny → „sloučena“;
//  - štítek „ze zálohy“ pod názvem; Firefox: persist() ne při psaní, jen ze zálohy.
'use strict';
const { FakeGitHub } = require('../test/fake-github.js');

const FULL = 'tomas-pise/lyricon-texty';
const TOKEN_A = 'github_pat_11TOMASSYNCA0000000000000000000';
const TOKEN_B = 'github_pat_11TOMASSYNCB0000000000000000000';
const TOKEN_C = 'github_pat_11TOMASSYNCC0000000000000000000';
const TOKEN_D = 'github_pat_11TOMASSYNCD0000000000000000000';
const TOKEN_E = 'github_pat_11TOMASSYNCE0000000000000000000';
const BAND = 'tomas-pise/kapela';
const TOKEN_G = 'github_pat_11TOMASSYNCG0000000000000000000';
const TOKEN_H = 'github_pat_11TOMASSYNCH0000000000000000000';
/** Automatika „skoro nikdy“: synchronizuje jen Synchronizovat teď (karta, která má zůstat pasivní). */
const NEVER = `lyriconDebug.syncTiming({ idle: 1e7, max: 1e7, pull: 1e7, transient: 1e7 })`;
const NET_NOISE = /Failed to load resource: the server responded with a status of (304|401|403|404|409|422|502)/;
const TIMING = `lyriconDebug.syncTiming({ idle: 1500, max: 5000, pull: 2500, transient: 2500 })`;

/** @param {any} t pomocníci ze smoke.js */
module.exports = async function smokeSync(t) {
  const { browser, port, fileUrl, check, open, shot, waitFor, typeLine } = t;
  const fake = new FakeGitHub();
  fake.addRepo(FULL);
  fake.addToken(TOKEN_A, [FULL]);
  fake.addToken(TOKEN_B, [FULL]);
  fake.addToken(TOKEN_C, [FULL]);
  fake.addToken(TOKEN_D, [FULL]);
  fake.addToken(TOKEN_E, [FULL]);
  fake.addRepo(BAND);
  fake.addToken(TOKEN_G, [BAND]);
  fake.addToken(TOKEN_H, [BAND]);
  const outside = [];
  const contexts = [];
  /** Zdržení čtení blobů (průběh): Promise, na kterou čeká každé čtení, nebo null. */
  let blobHold = null;

  async function ghContext(opts = {}) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true, ...opts });
    contexts.push(ctx);
    await ctx.route(() => true, async (route) => {
      const req = route.request();
      const u = req.url();
      if (u.startsWith('https://api.github.com/')) {
        if (blobHold && u.includes('/git/blobs/')) await blobHold;
        const out = fake.handle({ method: req.method(), url: u, headers: req.headers(), body: req.postData() });
        return route.fulfill({ status: out.status, headers: out.headers, body: out.body });
      }
      if (/^http:\/\/127\.0\.0\.1:\d+\//.test(u) || u.startsWith('file:') || u.startsWith('data:')) return route.continue();
      outside.push(u);
      return route.abort();
    });
    return ctx;
  }
  const errorsOf = (errs) => errs.filter((e) => !NET_NOISE.test(e));
  const files = (pre = 'lyricon/songs/') => [...(fake.files(FULL) || new Map()).keys()].filter((p) => p.startsWith(pre)).sort();
  const songWrites = () => fake.commits.filter((c) => c.op === 'write' && c.path.startsWith('lyricon/songs/')).length;
  const ind = (pg) => pg.evaluate(`(() => { const e = document.querySelector('#cloud'); const r = e.getBoundingClientRect(); return { hidden: e.classList.contains('hidden') || !e.offsetParent, kind: e.dataset.kind, text: e.querySelector('.cloud-text') ? e.querySelector('.cloud-text').textContent : '', icon: e.dataset.ico || '', svg: (e.querySelector('.cloud-icon svg') || { getAttribute: () => '' }).getAttribute('class'), title: e.title, w: Math.round(r.width), h: Math.round(r.height), color: getComputedStyle(e).color, status: document.querySelector('#status').textContent }; })()`);
  const noticeText = (pg) => pg.evaluate(`document.querySelector('#notice').classList.contains('hidden') ? '' : document.querySelector('#notice .notice-text').textContent`);
  const toastText = (pg) => pg.evaluate(`document.querySelector('#toast').classList.contains('hidden') ? '' : document.querySelector('#toast .toast-text').textContent`);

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
  async function openDialog(pg) {
    if (await pg.evaluate(`!!document.querySelector('dialog.storage-dialog[open]')`)) return;
    await pg.click('#library .lib-storage');
    await pg.waitForSelector('dialog.storage-dialog[open]');
  }
  async function closeDialog(pg) {
    await pg.keyboard.press('Escape');
    await waitFor(pg, "!document.querySelector('dialog[open]')", 3000);
  }
  async function connect(pg, token, opts = {}) {
    await openDialog(pg);
    await pg.click('.gh-start');
    await pg.waitForSelector('#gh-repo');
    await pg.fill('#gh-repo', opts.repo || FULL);
    await pg.fill('#gh-token', token);
    if (opts.txt) {
      await pg.click('.gh-adv summary');
      check('Pokročilé: zaškrtávátko „Ukládat vedle písně i čitelný TXT“ je výchozí vypnuté', !(await pg.isChecked('#gh-txt')) && /Ukládat vedle písně i čitelný TXT/.test(await pg.textContent('.gh-adv')));
      await pg.check('#gh-txt');
      if (opts.shot) await shot(pg, opts.shot);
    }
    await pg.click('.gh-submit');
    await pg.waitForSelector('.gh-done', { timeout: 15000 });
    await pg.click('.gh-done');
    await waitFor(pg, "!document.querySelector('dialog[open]')", 3000);
  }
  /** Nový řádek na konec otevřené písně (přídavek, který jde sloučit). */
  async function addLine(pg, text) {
    await pg.click('#editor .line:last-child .text');
    await pg.keyboard.press('End');
    await pg.keyboard.press('Enter');
    await typeLine(pg, text);
    await pg.evaluate('lyriconDebug.flush()');
  }
  /** Hlavní znění řádků otevřené písně. */
  const lineTexts = (pg) => pg.evaluate(`(() => { const s = lyriconDebug.song(); return LC.model.lineOrder(s).map((l) => s.a[s.r[l].m].x); })()`);
  /** Úprava řádku otevřené písně (na konec prvního řádku). */
  async function edit(pg, text) {
    await pg.click('.line .text');
    await pg.keyboard.press('End');
    await typeLine(pg, text);
    await pg.evaluate('lyriconDebug.flush()');
  }

  try {
    // ---------- A: připojení s TXT, ukazatel, automatické odeslání ----------
    const ctxA = await ghContext();
    const { page: a, errors: errA } = await open(ctxA, fileUrl);
    await a.evaluate(TIMING);
    await newSong(a, 'Noční vlak', 'Na nádraží svítí lampa', true);
    await newSong(a, 'Zimní', 'Sníh padá potichu');
    check('bez GitHubu ukazatel v hlavičce není (aplikace jako v1)', (await ind(a)).hidden && (await ind(a)).status === 'Uloženo');
    await connect(a, TOKEN_A, { txt: true, shot: 's01-pokrocile-txt' });
    check('nastavení: TXT zapnutý (txt: 1)', await a.evaluate(`JSON.parse(localStorage.getItem('lyricon:sync')).txt === 1`));
    check('první synchronizace s TXT: v repu txt/<id>.txt pro obě písně', files('lyricon/txt/').length === 2 && /^Zimní\n\n\[Sloka 1\]\nSníh padá potichu\n$/.test(fake.text(FULL, files('lyricon/txt/').find((p) => fake.text(FULL, p).startsWith('Zimní')) || '') || ''), files('lyricon/txt/').join(', '));
    await waitFor(a, `document.querySelector('#cloud').dataset.kind === 'ok' && !lyriconDebug.cloud().syncing`);
    let i = await ind(a);
    check('ukazatel u názvu: „Uloženo“ s ikonou mraku s fajfkou, popisek „Uloženo v GitHubu dnes …“, místní „Uloženo“ se neopakuje', !i.hidden && i.text === 'Uloženo' && i.icon === 'cloudok' && /ico-cloudok/.test(i.svg) && /^Uloženo v GitHubu dnes \d+:\d\d$/.test(i.title) && i.status === '', JSON.stringify(i));
    await shot(a, 's02-ukazatel-ulozeno');
    const writes0 = songWrites();
    await edit(a, ' a dál');
    i = await ind(a);
    check('po úpravě: „Uloženo“ s ikonou mraku (v zařízení, do GitHubu po klidu), zatím žádný commit', i.kind === 'waiting' && i.text === 'Uloženo' && i.icon === 'cloud' && songWrites() === writes0, JSON.stringify(i));
    await waitFor(a, `document.querySelector('#cloud').dataset.kind === 'ok' && !lyriconDebug.cloud().syncing`, 8000);
    const zimniId = await a.evaluate('lyriconDebug.song().id');
    check('automatické odeslání po klidu bez klikání: commit písně i TXT',
      songWrites() === writes0 + 1 && /a dál/.test(fake.text(FULL, 'lyricon/txt/' + zimniId + '.txt') || ''), String(songWrites() - writes0));
    // Ukládám… s ikonou mraku při pomalé synchronizaci (> 1 s).
    let release = () => {};
    const slow = new Promise((r) => (release = r));
    await ctxA.route('https://api.github.com/**', async (route) => {
      await slow;
      await route.fallback();
    });
    await a.click('#library .lib-sync');
    await waitFor(a, `document.querySelector('#cloud').dataset.kind === 'saving'`, 4000);
    i = await ind(a);
    check('pomalá synchronizace: „Ukládám…“ s ikonou mraku (až po ~1 s)', i.text === 'Ukládám…' && i.icon === 'cloud', JSON.stringify(i));
    release();
    await ctxA.unroute('https://api.github.com/**');
    await waitFor(a, `document.querySelector('#cloud').dataset.kind === 'ok' && !lyriconDebug.cloud().syncing`);
    await a.click('#cloud');
    await a.waitForSelector('dialog.storage-dialog[open]');
    check('klik na ukazatel = dialog Úložiště a záloha (repo s „i čitelný TXT“)', /i čitelný TXT/.test(await a.textContent('.gh-repo')));
    await closeDialog(a);

    // ---------- B: druhé zařízení, přenačtení, souběh, smazání ----------
    const ctxB = await ghContext();
    const { page: b, errors: errB } = await open(ctxB, fileUrl);
    await b.evaluate(TIMING);
    await connect(b, TOKEN_B);
    await b.click('#library .song-open:has-text("Zimní")');
    await waitFor(b, `lyriconDebug.song().t === 'Zimní'`);
    await edit(a, ' z počítače');
    // Čekat na obojí: píseň se přenačte dřív, než se ukáže lišta (review kroku 1).
    await waitFor(b, `JSON.stringify(lyriconDebug.song()).includes('z počítače') && !document.querySelector('#notice').classList.contains('hidden') && /aktualizována z jiného/.test(document.querySelector('#notice').textContent)`, 15000);
    check('B: otevřená píseň se sama přenačetla (bez klikání), lišta „Píseň byla aktualizována z jiného zařízení.“', (await noticeText(b)) === 'Píseň byla aktualizována z jiného zařízení.', await noticeText(b));
    await shot(b, 's03-aktualizovano-z-jineho-zarizeni');
    // Změna z jiného zařízení přijde, když v otevřené písni zrovna píšu (obsah beze změny): nic se
    // nepřepíše pod rukama, lišta nabídne Načíst změny.
    await b.evaluate(`lyriconDebug.syncTiming({ pull: 600000 })`);
    const w0 = songWrites();
    await edit(a, ' ještě jednou');
    await waitFor(a, `document.querySelector('#cloud').dataset.kind === 'ok' && !lyriconDebug.cloud().syncing`, 8000);
    check('A: další úprava odeslaná', songWrites() === w0 + 1);
    await b.click('.line .text');
    await b.keyboard.press('End');
    await b.keyboard.type('x');
    await b.keyboard.press('Backspace');
    await b.evaluate(`document.dispatchEvent(new Event('visibilitychange'))`);
    await waitFor(b, `/mezitím změnila/.test(document.querySelector('#notice').textContent)`, 8000);
    check('B během psaní: lišta „Píseň se mezitím změnila na jiném zařízení.“ s Načíst změny, editor beze změny',
      (await noticeText(b)) === 'Píseň se mezitím změnila na jiném zařízení.' && (await b.isVisible('#notice button:has-text("Načíst změny")')) &&
      !(await b.evaluate(`JSON.stringify(lyriconDebug.song())`)).includes('ještě jednou'), await noticeText(b));
    await b.click('#notice button:has-text("Načíst změny")');
    await waitFor(b, `JSON.stringify(lyriconDebug.song()).includes('ještě jednou')`);
    await b.waitForTimeout(2000);
    const titlesNow = await b.evaluate(`[...document.querySelectorAll('#library .song-title')].map((e) => e.textContent).join('|')`);
    check('Načíst změny: píseň s úpravou z jiného zařízení, lišta „aktualizována“, žádná kopie',
      (await noticeText(b)) === 'Píseň byla aktualizována z jiného zařízení.' && !/souběžná/.test(titlesNow), (await noticeText(b)) + ' | ' + titlesNow);
    await b.evaluate(TIMING);

    // Offline: ukazatel, změny čekají, po online se odešlou samy; souběh u otevřené písně = kopie.
    await ctxB.setOffline(true);
    await waitFor(b, `document.querySelector('#cloud').dataset.kind === 'offline'`);
    i = await ind(b);
    check('offline: „Uloženo v zařízení · offline“ (šedě, ne chyba)', i.text === 'Uloženo v zařízení · offline' && !/179, 38, 30|172, 72, 28/.test(i.color), JSON.stringify(i));
    await shot(b, 's04-ukazatel-offline');
    await edit(b, ' z telefonu');
    const footSub = (pg) => pg.evaluate(`(document.querySelector('#library .lib-storage-sub') || { textContent: '' }).textContent`);
    await waitFor(b, `(document.querySelector('#library .lib-storage-sub') || {}).textContent === '1 změna čeká na připojení'`, 8000);
    check('offline: patička knihovny „1 změna čeká na připojení“ (UX kontrola D5)', (await footSub(b)) === '1 změna čeká na připojení', await footSub(b));
    await shot(b, 'r2-d5-offline-1-zmena-ceka');
    await edit(a, ' znovu z počítače');
    await waitFor(a, `document.querySelector('#cloud').dataset.kind === 'ok' && !lyriconDebug.cloud().syncing`, 8000);
    const bWrites = songWrites();
    await b.waitForTimeout(2000);
    check('offline nic neodešle', songWrites() === bWrites);
    await ctxB.setOffline(false);
    // Kopie se otevře dřív, než se ukáže lišta: čekat na obojí (review kroku 1, padalo 2× z 9).
    await waitFor(b, `/souběžná úprava/.test(lyriconDebug.song().t) && !document.querySelector('#notice').classList.contains('hidden') && /jiné zařízení/.test(document.querySelector('#notice').textContent) && !!document.querySelector('#notice button')`, 15000);
    const nb = await noticeText(b);
    check('souběh u otevřené písně: editor v kopii „Zimní (souběžná úprava …)“, lišta o jiném zařízení s [Otevřít verzi z jiného zařízení]',
      /^Píseň mezitím změnilo jiné zařízení\. Aby se nic nepřepsalo, změny z tohoto zařízení jsou uložené jako kopie „Zimní \(souběžná úprava \d+\. \d+\.\)“\.$/.test(nb) &&
      (await b.isVisible('#notice button:has-text("Otevřít verzi z jiného zařízení")')) && (await b.evaluate(`JSON.stringify(lyriconDebug.song())`)).includes('z telefonu'), nb);
    await shot(b, 's05-soubeh-otevrena');
    await waitFor(b, `document.querySelector('#cloud').dataset.kind === 'ok' && !lyriconDebug.cloud().syncing`, 8000);
    for (let k = 0; k < 80 && files().length !== 3; k++) await b.waitForTimeout(100);
    check('po návratu online se kopie sama odeslala do repa', files().length === 3, files().join(', '));
    await b.click('#notice button:has-text("Otevřít verzi z jiného zařízení")');
    await waitFor(b, `lyriconDebug.song().t === 'Zimní' && JSON.stringify(lyriconDebug.song()).includes('znovu z počítače')`);
    check('Otevřít verzi z jiného zařízení: otevře původní píseň s úpravou z počítače', (await b.evaluate(`JSON.stringify(lyriconDebug.song())`)).includes('znovu z počítače'));

    // Souběh u neotevřené písně: lišta [Zobrazit] otevře kopii.
    await ctxB.setOffline(true);
    await waitFor(b, `document.querySelector('#cloud').dataset.kind === 'offline'`);
    await b.click('#library .song:has-text("Noční vlak") .song-menu');
    await b.click('.menu [role="menuitem"]:has-text("Přejmenovat")');
    await b.fill('#library input', 'Noční vlak (telefon)');
    await b.keyboard.press('Enter');
    await a.click('#library .song-open:has-text("Noční vlak")');
    await waitFor(a, `lyriconDebug.song().t === 'Noční vlak'`);
    await edit(a, ' v noci');
    await waitFor(a, `document.querySelector('#cloud').dataset.kind === 'ok' && !lyriconDebug.cloud().syncing`, 8000);
    await ctxB.setOffline(false);
    await waitFor(b, `/dvou zařízeních/.test(document.querySelector('#toast').textContent)`, 15000);
    check('souběh u neotevřené písně: lišta „1 píseň se změnila na dvou zařízeních – máš obě verze.“ [Zobrazit]',
      (await toastText(b)) === '1 píseň se změnila na dvou zařízeních – máš obě verze.' && (await b.isVisible('#toast button:has-text("Zobrazit")')), await toastText(b));
    await shot(b, 's06-soubeh-zobrazit');
    await b.click('#toast button:has-text("Zobrazit")');
    await waitFor(b, `/^Noční vlak \\(telefon\\) \\(souběžná úprava/.test(lyriconDebug.song().t)`);
    check('Zobrazit otevře kopii s úpravou z tohoto zařízení', true);

    // Smazání: A smaže Zimní (B ji má otevřenou) → lišta s Vrátit, po klidu i v repu, B dostane lištu.
    await b.click('#library .song:has(.song-title:text-is("Zimní")) .song-open');
    await waitFor(b, `lyriconDebug.song().t === 'Zimní'`);
    await a.click('#library .song:has(.song-title:text-is("Zimní")) .song-menu');
    await a.click('.menu [role="menuitem"]:has-text("Smazat")');
    check('smazání s připojeným GitHubem: lišta „Píseň „Zimní“ smazána i z GitHubu.“ [Vrátit]',
      (await toastText(a)) === 'Píseň „Zimní“ smazána i z GitHubu.' && (await a.isVisible('#toast button:has-text("Vrátit")')), await toastText(a));
    await shot(a, 's07-smazano-i-z-githubu');
    await waitFor(b, `/byla smazána na jiném zařízení/.test(document.querySelector('#notice').textContent) && !document.querySelector('#notice').classList.contains('hidden') && lyriconDebug.song().t !== 'Zimní'`, 20000);
    check('B: otevřená píseň smazaná jinde → lišta „Píseň „Zimní“ byla smazána na jiném zařízení. …“, editor na jiné písni',
      /^Píseň „Zimní“ byla smazána na jiném zařízení\./.test(await noticeText(b)) && (await b.evaluate('lyriconDebug.song().t')) !== 'Zimní', await noticeText(b));
    await shot(b, 's08-smazano-jinde');

    // Chyba: token přestal fungovat → GitHub neukládá (červeně, varovná ikona), lišta jednou.
    await b.evaluate(`(() => { window.__tokenToasts = 0; const el = document.querySelector('#toast'); new MutationObserver(() => { if (!el.classList.contains('hidden') && /token přestal fungovat/.test(el.textContent)) window.__tokenToasts++; }).observe(el, { childList: true, subtree: true }); })()`);
    fake.tokens.delete(TOKEN_B);
    await waitFor(b, `document.querySelector('#cloud').dataset.kind === 'error' && /token přestal fungovat/.test(document.querySelector('#toast').textContent) && /GitHub neukládá/.test(document.querySelector('#cloud-live').textContent)`, 10000);
    i = await ind(b);
    check('chyba: „GitHub neukládá“ s varovnou ikonou červeně (--danger #b3261e), popisek s hláškou', i.text === 'GitHub neukládá' && i.icon === 'warn' && i.color === 'rgb(179, 38, 30)' && /GitHub token přestal fungovat/.test(i.title), JSON.stringify(i));
    check('chyba: lišta jednou s Vyměnit token', /GitHub token přestal fungovat/.test(await toastText(b)) && (await b.isVisible('#toast button:has-text("Vyměnit token")')));
    check('čtečka: přechod do chyby oznámen (aria-live)', /GitHub neukládá/.test(await b.textContent('#cloud-live')));
    await shot(b, 's09-ukazatel-chyba');
    const shows = await b.evaluate('window.__tokenToasts');
    await b.waitForTimeout(6000);
    check('stejná chyba při dalších pokusech (stahování po 2,5 s) lištu znovu neukáže', (await b.evaluate('window.__tokenToasts')) === shows && shows >= 1, shows + ' → ' + (await b.evaluate('window.__tokenToasts')));
    fake.addToken(TOKEN_B, [FULL]);
    check('GitHub A/B: bez chyb konzole', errorsOf(errA).length === 0 && errorsOf(errB).length === 0, [...errorsOf(errA), ...errorsOf(errB)].join(' | '));

    // ---------- telefon: ukazatel jen offline / chyba ----------
    const ctxP = await ghContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const { page: ph, errors: errP } = await open(ctxP, fileUrl);
    await ph.evaluate(TIMING);
    await ph.tap('#lib-toggle');
    await ph.waitForSelector('#library .lib-storage', { state: 'visible' });
    await ph.waitForTimeout(400);
    await ph.tap('#library .lib-storage');
    await ph.waitForSelector('dialog.storage-dialog[open]');
    await ph.tap('.gh-start');
    await ph.fill('#gh-repo', FULL);
    await ph.fill('#gh-token', TOKEN_C);
    await ph.tap('.gh-submit');
    await ph.waitForSelector('.gh-done', { timeout: 15000 });
    await ph.tap('.gh-done');
    await waitFor(ph, "!document.querySelector('dialog[open]')", 3000);
    await waitFor(ph, `document.querySelector('#cloud').dataset.kind === 'ok' && !lyriconDebug.cloud().syncing`);
    check('telefon: v normálním stavu v hlavičce nic nového', (await ind(ph)).hidden);
    await ctxP.setOffline(true);
    await waitFor(ph, `document.querySelector('#cloud').dataset.kind === 'offline'`);
    i = await ind(ph);
    check('telefon offline: jen ikona mraku s křížkem (44×44)', !i.hidden && i.icon === 'cloudoff' && /ico-cloudoff/.test(i.svg) && i.w >= 44 && i.h >= 44, JSON.stringify(i));
    await shot(ph, 's10-telefon-offline');
    await ctxP.setOffline(false);
    fake.tokens.delete(TOKEN_C);
    await waitFor(ph, `document.querySelector('#cloud').dataset.kind === 'error'`, 10000);
    i = await ind(ph);
    check('telefon chyba: jen varovná ikona (44×44, klikací)', !i.hidden && i.icon === 'warn' && /ico-warn/.test(i.svg) && i.w >= 44 && i.h >= 44, JSON.stringify(i));
    await shot(ph, 's11-telefon-chyba');
    await ph.tap('#cloud');
    await ph.waitForSelector('dialog.storage-dialog[open]');
    check('telefon: klepnutí na varovnou ikonu otevře dialog s oranžovým rámečkem', /GitHub token přestal fungovat/.test(await ph.textContent('.gh-problem')));
    check('telefon: bez chyb konzole', errorsOf(errP).length === 0, errorsOf(errP).join(' | '));

    // ---------- průběh velké knihovny (40 písní) ----------
    const tpl = await a.evaluate(`LC.sync.fileText(Object.assign({}, lyriconDebug.song(), { id: 'p00000000000', t: 'x' }))`);
    const big = 'tomas-pise/velka';
    fake.addRepo(big);
    fake.addToken(TOKEN_C, [big]);
    for (let n = 0; n < 40; n++) {
      const id = 'p' + String(n).padStart(11, '0');
      const song = JSON.parse(tpl);
      song.song.id = id;
      song.song.t = 'Píseň ' + (n + 1);
      fake.put(big, 'lyricon/songs/' + id + '.lyricon', JSON.stringify(song));
    }
    const ctxC = await ghContext();
    const { page: c, errors: errC } = await open(ctxC, fileUrl);
    await c.evaluate(TIMING);
    let go = () => {};
    blobHold = new Promise((r) => (go = r));
    await openDialog(c);
    await c.click('.gh-start');
    await c.fill('#gh-repo', big);
    await c.fill('#gh-token', TOKEN_C);
    await c.click('.gh-submit');
    await waitFor(c, `/Načítám písně z GitHubu… \\d+ z 40/.test(document.querySelector('.gh-busy') ? document.querySelector('.gh-busy').textContent : '')`, 10000);
    const prog = await c.textContent('.gh-busy');
    check('průběh: „Načítám písně z GitHubu… N z 40“', /^Načítám písně z GitHubu… \d+ z 40$/.test(prog), prog);
    await shot(c, 's12-prubeh');
    // D3: knihovna při první synchronizaci místo prázdného stavu s ukázkou ukazuje průběh.
    await c.evaluate(`document.querySelector('dialog.storage-dialog[open]').close()`);
    await waitFor(c, `!!document.querySelector('#library .lib-loading')`, 5000);
    const libLoad = await c.evaluate(`(() => { const e = document.querySelector('#library .lib-loading'); return { text: e ? e.textContent : '', demo: !!document.querySelector('#library .demo-song'), ind: document.querySelector('#cloud').querySelector('.cloud-text').textContent }; })()`);
    check('první synchronizace: knihovna „Načítám písně z GitHubu… N z 40“, bez Otevřít ukázkovou píseň, ukazatel „Ukládám…“ (D3, D2)',
      /^Načítám písně z GitHubu… \d+ z 40$/.test(libLoad.text) && !libLoad.demo && libLoad.ind === 'Ukládám…', JSON.stringify(libLoad));
    await shot(c, 'r2-d3-knihovna-nacitam');
    blobHold = null;
    go();
    // Dialog je zavřený: výsledek první synchronizace přijde lištou (UX v1.0 3.2).
    await waitFor(c, `/Z GitHubu přidáno 40 písní/.test(document.querySelector('#toast').textContent)`, 30000);
    check('velká knihovna: Z GitHubu přidáno 40 písní', /Z GitHubu přidáno 40 písní\./.test(await toastText(c)), await toastText(c));
    check('po první synchronizaci knihovna se 40 písněmi, bez „Načítám“', (await c.evaluate(`document.querySelectorAll('#library .song').length`)) >= 40 && !(await c.$('#library .lib-loading')));
    check('průběh: bez chyb konzole', errorsOf(errC).length === 0, errorsOf(errC).join(' | '));

    // ---------- karta s písní smazanou v jiné kartě (Odpojit a smazat) ----------
    const { page: a2 } = await open(ctxA, fileUrl);
    await waitFor(a2, `document.documentElement.dataset.ready === '1'`);
    const openT = await a.evaluate('lyriconDebug.song().t');
    const openId = await a.evaluate('lyriconDebug.song().id');
    await openDialog(a2);
    await a2.click('.gh-disconnect');
    await a2.check('.gh-delete-songs');
    await a2.click('.gh-do-disconnect');
    await waitFor(a2, `/GitHub odpojen/.test(document.querySelector('#toast').textContent)`);
    await waitFor(a, `/smazána v jiné kartě/.test(document.querySelector('#notice').textContent) && lyriconDebug.song().id !== ${JSON.stringify(openId)}`, 5000);
    check('jiná karta smazala otevřenou píseň: lišta „Píseň „…“ byla smazána v jiné kartě, proto se tady zavřela.“ (D4), editor prázdný',
      (await noticeText(a)) === 'Píseň „' + openT + '“ byla smazána v jiné kartě, proto se tady zavřela.' && (await a.evaluate('lyriconDebug.song().id')) !== openId, await noticeText(a));
    await shot(a, 's13-smazano-v-jine-karte');
    await a.click('.line .text');
    await typeLine(a, 'nový text');
    await a.evaluate('lyriconDebug.flush()');
    const back = await a.evaluate(`Object.keys(localStorage).filter((k) => k.startsWith('lyricon:song:')).map((k) => k.slice(13))`);
    check('další úprava smazanou píseň neuloží zpět (ani jako kopii), vznikne jen nová píseň', !back.includes(openId) && back.length === 1 && !/souběžná/.test(await a.evaluate('lyriconDebug.song().t')), back.join(','));

    // ---------- jiná karta téhož zařízení sloučila / smazala otevřenou píseň (review kroku 4) ----------
    // D = zařízení se dvěma kartami (d1 má píseň otevřenou a sama nesynchronizuje, d2 synchronizuje),
    // E = jiné zařízení, které píseň upraví a pak smaže.
    const ctxD = await ghContext();
    const { page: d1, errors: errD1 } = await open(ctxD, fileUrl);
    await d1.evaluate(TIMING);
    await newSong(d1, 'Ranní káva', 'Pára nad hrnkem', true);
    await connect(d1, TOKEN_D);
    await waitFor(d1, `document.querySelector('#cloud').dataset.kind === 'ok' && !lyriconDebug.cloud().syncing`, 8000);
    const coffeeId = await d1.evaluate('lyriconDebug.song().id');
    await d1.evaluate(NEVER);
    const { page: d2, errors: errD2 } = await open(ctxD, fileUrl);
    await d2.evaluate(NEVER);
    await waitFor(d2, `!!lyriconDebug.cloud() && !!lyriconDebug.cloud().last && !lyriconDebug.cloud().syncing`, 10000);
    const ctxE = await ghContext();
    const { page: e1, errors: errE } = await open(ctxE, fileUrl);
    await e1.evaluate(TIMING);
    await connect(e1, TOKEN_E);
    await e1.click('#library .song:has(.song-title:text-is("Ranní káva")) .song-open');
    await waitFor(e1, `lyriconDebug.song().t === 'Ranní káva'`);
    const coffeeWrites = () => fake.commits.filter((c) => c.op === 'write' && c.path.includes(coffeeId)).length;
    const writesBefore = coffeeWrites();
    await edit(e1, ' a v okně svítá');
    for (let i = 0; i < 100 && coffeeWrites() === writesBefore; i++) await e1.waitForTimeout(100);
    await waitFor(e1, `!lyriconDebug.cloud().syncing`, 10000);
    const linkV2 = await e1.evaluate('lyriconDebug.flush().then(() => location.hash)');
    // d1 otevře odkaz na novější verzi, d1 ji má ještě starou → nabídka sloučení, Otevřít jako kopii
    // → kopie „(z odkazu …)“ s o = původní.
    await d1.evaluate(`location.hash = ${JSON.stringify(linkV2)}`);
    await waitFor(d1, `lyriconDebug.merge().pending`, 8000);
    await d1.click('#notice button:has-text("Otevřít jako kopii")');
    await waitFor(d1, `lyriconDebug.song().o === ${JSON.stringify(coffeeId)} && lyriconDebug.song().f === 1`, 8000);
    const copyT = await d1.evaluate('lyriconDebug.song().t');
    await openDialog(d2);
    await d2.click('.gh-sync');
    await waitFor(d1, `/už v knihovně je/.test(document.querySelector('#notice').textContent) && !!document.querySelector('#notice button')`, 15000);
    const merged = { text: await noticeText(d1), open: await d1.isVisible('#notice button:has-text("Otevřít")'), last: await d2.evaluate('JSON.stringify(lyriconDebug.cloud().last && lyriconDebug.cloud().last.merged)') };
    check('jiná karta sloučila otevřenou kopii z odkazu: „Píseň „…“ už v knihovně je – synchronizace ji spojila s původní písní, proto se tady zavřela.“ [Otevřít]',
      merged.text === 'Píseň „' + copyT + '“ už v knihovně je – synchronizace ji spojila s původní písní, proto se tady zavřela.' && merged.open, JSON.stringify(merged));
    await shot(d1, 's15-sloucila-se');
    await d1.click('#notice button:has-text("Otevřít")');
    await waitFor(d1, `lyriconDebug.song().id === ${JSON.stringify(coffeeId)}`, 5000);
    check('Otevřít ukáže původní píseň s úpravou z druhého zařízení', /a v okně svítá/.test(await d1.evaluate('JSON.stringify(lyriconDebug.song().a)')));
    await closeDialog(d2);
    // E píseň smaže, d2 to stáhne a smaže i záznam → d1 pozná smazání na jiném zařízení.
    await e1.click('#library .song:has(.song-title:text-is("Ranní káva")) .song-menu');
    await e1.click('.menu [role="menuitem"]:has-text("Smazat")');
    for (let i = 0; i < 100 && files().some((p) => p.includes(coffeeId)); i++) await e1.waitForTimeout(100);
    check('E: smazání je po klidu i v repu', !files().some((p) => p.includes(coffeeId)), files().join(','));
    await openDialog(d2);
    await d2.click('.gh-sync');
    await waitFor(d1, `/byla smazána na jiném zařízení/.test(document.querySelector('#notice').textContent) && lyriconDebug.song().id !== ${JSON.stringify(coffeeId)}`, 15000);
    check('jiná karta stáhla smazání otevřené písně: „Píseň „Ranní káva“ byla smazána na jiném zařízení, proto se tady zavřela. …“',
      (await noticeText(d1)) === 'Píseň „Ranní káva“ byla smazána na jiném zařízení, proto se tady zavřela. V historii repa na GitHubu zůstala.' && (await d1.evaluate('lyriconDebug.song().id')) !== coffeeId, await noticeText(d1));
    await shot(d1, 's16-smazano-na-jinem-zarizeni-jina-karta');
    check('sloučení/smazání v jiné kartě: bez chyb konzole', errorsOf([...errD1, ...errD2, ...errE]).length === 0, errorsOf([...errD1, ...errD2, ...errE]).join(' | '));

    // ---------- souběžné přídavky na dvou zařízeních se sloučí (kapela a, 2. část) ----------
    const bandFiles = () => [...(fake.files(BAND) || new Map()).keys()].filter((p) => p.startsWith('lyricon/songs/')).sort();
    const ctxG = await ghContext();
    const { page: g, errors: errG } = await open(ctxG, fileUrl);
    await g.evaluate(TIMING);
    await newSong(g, 'Dálnice', 'Asfalt se leskne', true);
    await connect(g, TOKEN_G, { repo: BAND });
    await waitFor(g, `document.querySelector('#cloud').dataset.kind === 'ok' && !lyriconDebug.cloud().syncing && !!lyriconDebug.cloud().last`, 8000);
    const ctxH = await ghContext();
    const { page: hp, errors: errH } = await open(ctxH, fileUrl);
    await hp.evaluate(TIMING);
    await connect(hp, TOKEN_H, { repo: BAND });
    await waitFor(hp, `!!lyriconDebug.cloud().last && !lyriconDebug.cloud().syncing`, 10000);
    await hp.click('#library .song:has(.song-title:text-is("Dálnice")) .song-open');
    await waitFor(hp, `lyriconDebug.song().t === 'Dálnice'`);
    // H offline přidá řádek, G mezitím přidá jiný řádek a odešle.
    await ctxH.setOffline(true);
    await waitFor(hp, `document.querySelector('#cloud').dataset.kind === 'offline'`);
    await addLine(hp, 'Kola zpívají');
    const bandLog = () => fake.commits.filter((c) => c.repo === BAND).length;
    const log0 = bandLog();
    await addLine(g, 'Svodidla září');
    for (let k = 0; k < 100 && bandLog() === log0; k++) await g.waitForTimeout(100);
    await waitFor(g, `document.querySelector('#cloud').dataset.kind === 'ok' && !lyriconDebug.cloud().syncing`, 8000);
    // Psaní na H skončilo (práh „píše“ 3 s), jinak lišta nabídne Načíst změny jako u stažené verze.
    await hp.waitForTimeout(3200);
    await ctxH.setOffline(false);
    await waitFor(hp, `/sloučena/.test(document.querySelector('#notice').textContent) && !document.querySelector('#notice').classList.contains('hidden')`, 15000);
    let lt = await lineTexts(hp);
    check('souběžné přídavky u otevřené písně: lišta „Píseň byla sloučena se změnami z jiného zařízení.“, oba nové řádky, žádná kopie',
      (await noticeText(hp)) === 'Píseň byla sloučena se změnami z jiného zařízení.' && lt.includes('Kola zpívají') && lt.includes('Svodidla září') &&
      !/souběžná/.test(await hp.textContent('#library')) && (await hp.evaluate('lyriconDebug.song().t')) === 'Dálnice', (await noticeText(hp)) + ' | ' + lt.join(' / '));
    await shot(hp, 's17-slouceno-otevrena');
    await waitFor(hp, `document.querySelector('#cloud').dataset.kind === 'ok' && !lyriconDebug.cloud().syncing`, 8000);
    check('sloučená verze je v repu jednou (žádný soubor kopie)', bandFiles().length === 1, bandFiles().join(', '));
    await waitFor(g, `(() => { const s = lyriconDebug.song(); return LC.model.lineOrder(s).some((l) => s.a[s.r[l].m].x === 'Kola zpívají'); })()`, 15000);
    lt = await lineTexts(g);
    check('druhé zařízení stáhne sloučenou verzi: lišta „aktualizována z jiného zařízení“, stejné řádky',
      (await noticeText(g)) === 'Píseň byla aktualizována z jiného zařízení.' && JSON.stringify(lt) === JSON.stringify(await lineTexts(hp)), (await noticeText(g)) + ' | ' + lt.join(' / '));
    const log1 = bandLog();
    await g.waitForTimeout(3500);
    check('po sloučení žádné další zápisy (obě zařízení v klidu)', bandLog() === log1, (bandLog() - log1) + ' zápisů');

    // Neotevřená píseň: H má otevřenou Dálnici, souběžné přídavky v „Most“ → lišta Sloučeno [Zobrazit].
    await newSong(g, 'Most', 'Pod mostem teče řeka');
    await waitFor(g, `document.querySelector('#cloud').dataset.kind === 'ok' && !lyriconDebug.cloud().syncing`, 8000);
    await waitFor(hp, `!!document.querySelector('#library .song .song-title') && [...document.querySelectorAll('#library .song-title')].some((x) => x.textContent === 'Most')`, 15000);
    await hp.click('#library .song:has(.song-title:text-is("Most")) .song-open');
    await waitFor(hp, `lyriconDebug.song().t === 'Most'`);
    await ctxH.setOffline(true);
    await waitFor(hp, `document.querySelector('#cloud').dataset.kind === 'offline'`);
    await addLine(hp, 'Ryby spí');
    await hp.click('#library .song:has(.song-title:text-is("Dálnice")) .song-open');
    await waitFor(hp, `lyriconDebug.song().t === 'Dálnice'`);
    const log2 = bandLog();
    await addLine(g, 'Lampy blikají');
    for (let k = 0; k < 100 && bandLog() === log2; k++) await g.waitForTimeout(100);
    await waitFor(g, `!lyriconDebug.cloud().syncing`, 8000);
    await ctxH.setOffline(false);
    await waitFor(hp, `/sloučené/.test(document.querySelector('#toast').textContent) && !document.querySelector('#toast').classList.contains('hidden')`, 15000);
    check('souběžné přídavky u neotevřené písně: lišta „1 píseň se změnila na dvou zařízeních – změny jsou sloučené.“ [Zobrazit], editor zůstal u otevřené písně',
      (await toastText(hp)) === '1 píseň se změnila na dvou zařízeních – změny jsou sloučené.' && (await hp.isVisible('#toast button:has-text("Zobrazit")')) && (await hp.evaluate('lyriconDebug.song().t')) === 'Dálnice', await toastText(hp));
    await shot(hp, 's18-slouceno-zobrazit');
    await hp.click('#toast button:has-text("Zobrazit")');
    await waitFor(hp, `lyriconDebug.song().t === 'Most'`);
    lt = await lineTexts(hp);
    check('Zobrazit otevře sloučenou píseň s oběma přidanými řádky', lt.includes('Ryby spí') && lt.includes('Lampy blikají') && !/souběžná/.test(await hp.textContent('#library')), lt.join(' / '));
    // Sloučení otevřené písně, když na H zrovna píšu: lišta nabídne Načíst změny a po klepnutí
    // řekne „sloučena“, ne „aktualizována“.
    await waitFor(hp, `document.querySelector('#cloud').dataset.kind === 'ok' && !lyriconDebug.cloud().syncing`, 8000);
    await waitFor(g, `!lyriconDebug.cloud().syncing && (() => { const s = lyriconDebug.song(); return LC.model.lineOrder(s).some((l) => s.a[s.r[l].m].x === 'Ryby spí'); })()`, 15000);
    await ctxH.setOffline(true);
    await waitFor(hp, `document.querySelector('#cloud').dataset.kind === 'offline'`);
    await addLine(hp, 'Ryby plavou');
    const log3 = bandLog();
    await addLine(g, 'Lampy svítí');
    for (let k = 0; k < 100 && bandLog() === log3; k++) await g.waitForTimeout(100);
    await waitFor(g, `!lyriconDebug.cloud().syncing`, 8000);
    await hp.click('.line .text');
    await hp.keyboard.press('End');
    await hp.keyboard.type('x');
    await hp.keyboard.press('Backspace');
    await ctxH.setOffline(false);
    await waitFor(hp, `/mezitím změnila/.test(document.querySelector('#notice').textContent) && !document.querySelector('#notice').classList.contains('hidden')`, 15000);
    check('sloučení otevřené písně během psaní: lišta „Píseň se mezitím změnila na jiném zařízení.“ s Načíst změny',
      (await noticeText(hp)) === 'Píseň se mezitím změnila na jiném zařízení.' && (await hp.isVisible('#notice button:has-text("Načíst změny")')), await noticeText(hp));
    await hp.click('#notice button:has-text("Načíst změny")');
    await waitFor(hp, `/sloučena/.test(document.querySelector('#notice').textContent)`, 8000);
    lt = await lineTexts(hp);
    check('Načíst změny po sloučení: lišta „Píseň byla sloučena se změnami z jiného zařízení.“, oba nové řádky, žádná kopie',
      (await noticeText(hp)) === 'Píseň byla sloučena se změnami z jiného zařízení.' && lt.includes('Ryby plavou') && lt.includes('Lampy svítí') &&
      !/souběžná/.test(await hp.textContent('#library')), (await noticeText(hp)) + ' | ' + lt.join(' / '));
    check('sloučení v synchronizaci: bez chyb konzole', errorsOf([...errG, ...errH]).length === 0, errorsOf([...errG, ...errH]).join(' | '));

    // ---------- štítek ze zálohy, Firefox a persist() ----------
    const ctxF = await ghContext({ viewport: { width: 1280, height: 900 }, userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0' });
    await ctxF.addInitScript(`(() => {
      const st = { calls: 0 };
      window.__persist = st;
      const sm = navigator.storage;
      Object.defineProperty(sm, 'persisted', { value: async () => false, configurable: true });
      Object.defineProperty(sm, 'persist', { value: async () => { st.calls++; return false; }, configurable: true });
    })()`);
    const { page: f, errors: errF } = await open(ctxF, `http://127.0.0.1:${port}/sub/dir/index.html`);
    await newSong(f, 'Zimní (ze zálohy 26. 12.)', 'Sníh', true);
    await newSong(f, 'Jarní', 'Tráva');
    check('Firefox: psaní o trvalé úložiště nežádá', (await f.evaluate('window.__persist.calls')) === 0);
    await openDialog(f);
    await Promise.all([f.waitForEvent('download'), f.click('.backup-download')]);
    await waitFor(f, 'window.__persist.calls === 1');
    check('Firefox: stažení zálohy o trvalé úložiště požádá', true);
    await closeDialog(f);
    const lab = await f.evaluate(`(() => { const li = [...document.querySelectorAll('#library .song')].find((x) => x.querySelector('.song-title').textContent === 'Zimní'); return li && { title: li.querySelector('.song-title').title, tag: li.querySelector('.tag-backup') && li.querySelector('.tag-backup').textContent }; })()`);
    check('kopie ze zálohy: v knihovně „Zimní“ se štítkem „ze zálohy 26. 12.“ pod názvem, celý název v popisku',
      !!lab && lab.tag === 'ze zálohy 26. 12.' && lab.title === 'Zimní (ze zálohy 26. 12.)', JSON.stringify(lab));
    await f.setViewportSize({ width: 390, height: 844 });
    await f.click('#lib-toggle');
    await f.waitForTimeout(400);
    await shot(f, 's14-stitek-ze-zalohy');
    check('Firefox/štítek: bez chyb konzole', errorsOf(errF).length === 0, errorsOf(errF).join(' | '));

    check('nic nešlo ven: žádný požadavek mimo 127.0.0.1 a falešné api.github.com', outside.length === 0, outside.join(' | '));
  } finally {
    for (const ctx of contexts) await ctx.close().catch(() => {});
  }
};
