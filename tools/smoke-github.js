// Smoke 19 – v1.1 krok 3: GitHub vlastním tokenem proti falešnému GitHubu (test/fake-github.js) v procesu
// testu. Každý kontext má hlídač: požadavek mimo 127.0.0.1 a api.github.com (falešné) se zablokuje a test
// selže – nic nejde ven, žádné skutečné tokeny. Tokeny, účty a repa jsou vymyšlené (Tomáš TK, Jana JN).
//  - bez konfigurace jen vlastní token; formulář, návod, varování; chyby pod poli (token, repo, větev,
//    složka), mezikroky klasický token a veřejné repo;
//  - připojení → README ve složce, první synchronizace, výsledek, stav v dialogu a patičce;
//  - druhé zařízení: sloučení, úprava, Synchronizovat teď, otevřená píseň se přenačte, souběh = kopie,
//    smazání se rozšíří; chyby v provozu (token přestal fungovat → Vyměnit token), poškozený soubor,
//    offline; token nikde mimo lyricon:gh-auth (adresa, úložiště, záloha, repo, requesty);
//  - odpojení (nechat písně / smazat i ze zařízení, varování o neodeslaných změnách); persist() z Připojit
//    tokenem a „Nevadí – písně jsou uložené v GitHubu.“; telefon; CSP blokuje jiný původ.
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { FakeGitHub } = require('../test/fake-github.js');

/** Nové ID písně: UUID v4 jako 32 hex znaků (docs/url-format.md kap. 2). */
const UUID_RE = /^[0-9a-f]{12}4[0-9a-f]{3}[89ab][0-9a-f]{15}$/;

const FULL = 'tomas-pise/lyricon-texty';
const TOKEN = 'github_pat_11TOMASSMOKE000000000000000000000';
const TOKEN2 = 'github_pat_11TOMASSMOKENOVY0000000000000000';
const TOKEN_B = 'github_pat_11TOMASTELEFON00000000000000000';
const CLASSIC = 'ghp_TOMASKLASICKY0000000000000000000000';
const CLASSIC2 = 'ghp_TOMASKLASICKYDRUHY00000000000000000';
/** Chyby, které vypisuje prohlížeč sám u odpovědí API (404 složky, 409…), ne naše console.*. */
const NET_NOISE = /Failed to load resource: the server responded with a status of (304|401|403|404|409|422|502)/;

/** @param {any} t pomocníci ze smoke.js */
module.exports = async function smokeGithub(t) {
  const { browser, port, fileUrl, check, open, shot, waitFor, typeLine } = t;
  const fake = new FakeGitHub();
  fake.addRepo(FULL);
  fake.addRepo('tomas-pise/verejne', { private: false });
  fake.addRepo('tomas-pise/verejne2', { private: false });
  fake.addToken(TOKEN, [FULL, 'tomas-pise/verejne', 'tomas-pise/verejne2']);
  fake.addToken(TOKEN_B, [FULL]);
  fake.addToken(CLASSIC, '*');
  fake.addToken(CLASSIC2, '*');
  /** Požadavky, které by šly ven (mimo 127.0.0.1 a falešné api.github.com). */
  const outside = [];
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lyricon-gh-'));
  const contexts = [];
  /** Zdržení čtení blobů (odpojení během synchronizace): { hold: Promise, seen: () => void } nebo null. */
  let blobGate = null;

  /** Kontext s falešným GitHubem a hlídačem. */
  async function ghContext(opts = {}) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true, ...opts });
    contexts.push(ctx);
    await ctx.route(() => true, async (route) => {
      const req = route.request();
      const u = req.url();
      if (u.startsWith('https://api.github.com/')) {
        if (blobGate && u.includes('/git/blobs/')) {
          const g = blobGate;
          g.seen();
          await g.hold;
        }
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
  const toastText = (pg) => pg.evaluate(`document.querySelector('#toast').classList.contains('hidden') ? '' : document.querySelector('#toast .toast-text').textContent`);
  const libTitles = (pg) => pg.evaluate(`[...document.querySelectorAll('#library .song-title')].map((e) => e.textContent).sort()`);
  const songJson = (pg) => pg.evaluate('JSON.stringify(lyriconDebug.song())');
  const files = () => [...(fake.files(FULL) || new Map()).keys()].sort();

  async function newSong(pg, title, text, first = false) {
    if (!first) {
      await pg.click('.new-song');
      await pg.click('.menu [role="menuitem"]:has-text("Prázdná")');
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
  /** Vyplní a odešle formulář Připojit GitHub. */
  async function submitForm(pg, f) {
    await openDialog(pg);
    if (await pg.isVisible('.gh-start')) await pg.click('.gh-start');
    await pg.waitForSelector('#gh-repo');
    await pg.fill('#gh-repo', f.repo);
    await pg.fill('#gh-token', f.token);
    if (f.branch !== undefined || f.dir !== undefined) {
      if (!(await pg.evaluate(`document.querySelector('.gh-adv').open`))) await pg.click('.gh-adv summary');
      if (f.branch !== undefined) await pg.fill('#gh-branch', f.branch);
      if (f.dir !== undefined) await pg.fill('#gh-dir', f.dir);
    }
    await pg.click('.gh-submit');
  }
  /** Chyba pod polem (text, aria-invalid, fokus). */
  async function fieldError(pg, key) {
    await pg.waitForSelector(`#gh-${key}-err, .gh-form-error`, { timeout: 5000 });
    return pg.evaluate(`(() => { const e = document.querySelector('#gh-${key}-err'); const i = document.querySelector('#gh-${key}'); return { text: e ? e.textContent : '', invalid: i && i.getAttribute('aria-invalid'), described: i && i.getAttribute('aria-describedby'), focus: document.activeElement && document.activeElement.id }; })()`);
  }

  try {
    // ---------- A: první zařízení (file://), formulář a chyby ----------
    const ctxA = await ghContext();
    const { page: a, errors: errA } = await open(ctxA, fileUrl);
    await newSong(a, 'Noční vlak', 'Na nádraží svítí lampa', true);
    await newSong(a, 'Zimní', 'Sníh padá potichu');
    await waitFor(a, `document.querySelectorAll('#library .song').length === 2`);
    await openDialog(a);
    const startA = await a.evaluate(`(() => { const d = document.querySelector('dialog.storage-dialog'); return { h3: [...d.querySelectorAll('h3')].map((x) => x.textContent), text: d.querySelector('.gh-section').textContent, focus: document.activeElement.className }; })()`);
    check('GitHub (bez konfigurace): sekce Uložit do GitHubu s jediným tlačítkem Připojit GitHub, bez Přihlásit přes GitHub (nad ní na file:// jen věta o Google Disku)',
      startA.h3.join('|').startsWith('Uložit na Google Disk|Uložit do GitHubu') && /Připojit GitHub/.test(startA.text) && !/Přihlásit přes (GitHub|Google)/.test(startA.text) && startA.focus === 'primary gh-start', JSON.stringify(startA));
    await shot(a, 'g01-dialog-nepripojeno');
    await a.click('.gh-start');
    await a.waitForSelector('#gh-repo');
    const formA = await a.evaluate(`(() => { const d = document.querySelector('dialog.storage-dialog'); return { h2: d.querySelector('h2').textContent, backup: !!d.querySelector('.backup-section').offsetParent, focus: document.activeElement.id, disabled: d.querySelector('.gh-submit').disabled, type: d.querySelector('#gh-token').type, ac: d.querySelector('#gh-token').getAttribute('autocomplete'), warn: d.querySelector('.token-warn') && d.querySelector('.token-warn').getAttribute('role'), warnText: d.querySelector('.token-warn').textContent }; })()`);
    check('formulář: nadpis Připojit GitHub, ostatní sekce skryté, fokus na Repo, Připojit tokenem neaktivní, token jako heslo bez doplňování',
      formA.h2 === 'Připojit GitHub' && !formA.backup && formA.focus === 'gh-repo' && formA.disabled && formA.type === 'password' && formA.ac === 'off', JSON.stringify(formA));
    check('varování o tokenu (role=note) nad tlačítkem, na file:// s větou navíc',
      formA.warn === 'note' && /Token je jako klíč ke všemu, k čemu má přístup\./.test(formA.warnText) && /otevřený ze souboru/.test(formA.warnText), formA.warnText);
    await a.click('.gh-guide summary');
    const guide = await a.textContent('.gh-guide');
    check('návod krok za krokem v dialogu (repo lyricon-texty, Only select repositories, Contents: Read and write, vypršení tokenu)',
      /lyricon-texty/.test(guide) && /Only select repositories/.test(guide) && /Read and write/.test(guide) && /GitHub token přestal fungovat/.test(guide), guide.slice(0, 120));
    await shot(a, 'g02-formular-navod');
    await a.click('.gh-guide summary');
    await a.fill('#gh-token', 'x');
    check('Připojit tokenem aktivní až s vyplněným repem i tokenem', await a.evaluate(`document.querySelector('.gh-submit').disabled`));
    await a.click('.gh-show');
    check('Zobrazit / Skrýt token (aria-pressed)', (await a.getAttribute('#gh-token', 'type')) === 'text' && (await a.getAttribute('.gh-show', 'aria-pressed')) === 'true');
    await a.click('.gh-show');

    // Chyby pod poli (UX v1.0 6.2).
    await submitForm(a, { repo: 'https://github.com/tomas-pise/lyricon-texty.git', token: 'github_pat_11NEPLATNY00000000000000000000' });
    let fe = await fieldError(a, 'token');
    check('špatný token: hláška pod Token, aria-invalid, aria-describedby, fokus na pole',
      /^Token nefunguje\./.test(fe.text) && fe.invalid === 'true' && /gh-token-err/.test(fe.described || '') && fe.focus === 'gh-token', JSON.stringify(fe));
    await shot(a, 'g03-chyba-token');
    check('formulář zůstal vyplněný', (await a.inputValue('#gh-repo')) === 'https://github.com/tomas-pise/lyricon-texty.git');
    await submitForm(a, { repo: 'tomas-pise/neni', token: TOKEN });
    fe = await fieldError(a, 'repo');
    check('neexistující / nepřístupné repo: hláška pod Repo', /^Repo „tomas-pise\/neni“ se nenašlo\./.test(fe.text) && fe.focus === 'gh-repo', JSON.stringify(fe));
    await submitForm(a, { repo: 'nesmysl', token: TOKEN });
    fe = await fieldError(a, 'repo');
    check('nesmysl v Repo: hláška bez dotazu na GitHub', /vlastník\/repo/.test(fe.text), fe.text);
    await submitForm(a, { repo: FULL, token: TOKEN, branch: 'neni' });
    fe = await fieldError(a, 'branch');
    check('neexistující větev: hláška pod Větev, Pokročilé rozbalené',
      fe.text === 'Větev „neni“ v repu není. Nech pole prázdné pro výchozí větev.' && (await a.evaluate(`document.querySelector('.gh-adv').open`)), JSON.stringify(fe));
    await submitForm(a, { repo: FULL, token: TOKEN, branch: '', dir: 'a/../b' });
    fe = await fieldError(a, 'dir');
    check('neplatná složka: hláška pod Složka', /Složka smí obsahovat/.test(fe.text), fe.text);
    await a.fill('#gh-dir', 'lyricon');
    await submitForm(a, { repo: FULL, token: CLASSIC });
    await a.waitForSelector('.gh-confirm');
    check('klasický token: mezikrok „Tohle je klasický token.“ [Zpět] [Přesto použít]',
      /Tohle je klasický token\./.test(await a.textContent('.gh-section')) && (await a.isVisible('button:has-text("Zpět")')));
    await a.click('.gh-section button:has-text("Zpět")');
    await submitForm(a, { repo: 'tomas-pise/verejne', token: TOKEN, branch: 'neni' });
    await a.waitForSelector('.gh-confirm');
    check('veřejné repo: mezikrok „Repo … je veřejné.“ [Zrušit] [Přesto připojit]',
      /Repo „tomas-pise\/verejne“ je veřejné\./.test(await a.textContent('.gh-section')) && (await a.textContent('.gh-confirm')) === 'Přesto připojit');
    await shot(a, 'g04-verejne-repo');
    // Souhlas platí jen pro repo / token, ke kterému byl dán (review D2).
    await a.click('.gh-confirm');
    fe = await fieldError(a, 'branch');
    check('veřejné repo potvrzeno, připojení selže na větvi: hláška pod Větev', /^Větev „neni“/.test(fe.text), JSON.stringify(fe));
    await a.fill('#gh-repo', 'tomas-pise/verejne2');
    await a.fill('#gh-branch', '');
    await a.click('.gh-submit');
    await a.waitForSelector('.gh-confirm');
    check('jiné veřejné repo po potvrzení prvního: mezikrok znovu (souhlas se nepřenáší)', /Repo „tomas-pise\/verejne2“ je veřejné\./.test(await a.textContent('.gh-section')));
    await a.click('.gh-section button:has-text("Zrušit")');
    await a.fill('#gh-repo', 'tomas-pise/neni');
    await a.fill('#gh-token', CLASSIC);
    await a.click('.gh-submit');
    await a.waitForSelector('.gh-confirm');
    await a.click('.gh-confirm');
    await fieldError(a, 'repo');
    await a.fill('#gh-token', CLASSIC2);
    await a.click('.gh-submit');
    await a.waitForSelector('.gh-confirm', { timeout: 5000 }).catch(() => {});
    check('jiný klasický token po potvrzení prvního: mezikrok znovu', /Tohle je klasický token\./.test(await a.textContent('.gh-section')));
    await a.click('.gh-section button:has-text("Zpět")');
    check('nic z toho nic neuložilo (token ani nastavení)', await a.evaluate(`localStorage.getItem('lyricon:gh-auth') === null && localStorage.getItem('lyricon:sync') === null`));
    check('chybné pokusy nic nezapsaly do repa', fake.commits.length === 0, JSON.stringify(fake.commits));

    // Připojení.
    await submitForm(a, { repo: 'https://github.com/tomas-pise/lyricon-texty', token: '  ' + TOKEN + '\n' });
    await a.waitForSelector('.gh-done', { timeout: 10000 });
    const resA = await a.textContent('dialog.storage-dialog');
    check('připojeno: „GitHub je připojený“, kam se ukládá, „Z tohoto zařízení uloženy 2 písně.“',
      /GitHub je připojený/.test(resA) && /✓ Písně se ukládají do tomas-pise\/lyricon-texty \(složka lyricon\)\./.test(resA) && /Z tohoto zařízení uloženy 2 písně\./.test(resA), resA);
    const resView = await a.evaluate(`(() => { const d = document.querySelector('dialog.storage-dialog'); const vis = (e) => !!(e && e.offsetParent); return { h2: d.querySelector('h2').textContent, h3: [...d.querySelectorAll('.gh-section h3')].length, backup: vis(d.querySelector('.backup-section')), primary: [...d.querySelectorAll('button.primary')].filter(vis).map((b) => b.textContent), focus: document.activeElement.className }; })()`);
    check('výsledek nahradí obsah dialogu: nadpis „GitHub je připojený“, záloha a Zavřít skryté, jediné hlavní tlačítko Hotovo (s fokusem)',
      resView.h2 === 'GitHub je připojený' && resView.h3 === 0 && !resView.backup && resView.primary.join('|') === 'Hotovo' && /gh-done/.test(resView.focus), JSON.stringify(resView));
    await shot(a, 'g05-vysledek');
    check('v repu README ve složce a jeden soubor na píseň (songs/<id>.lyricon), commity s názvem písně',
      files().length === 3 && files().includes('lyricon/README.md') && files().filter((f) => /^lyricon\/songs\/[0-9a-z]+\.lyricon$/.test(f)).length === 2 &&
      fake.commits.some((c) => c.message === 'lyricon: Noční vlak') && fake.commits.some((c) => c.message === 'lyricon: Zimní'), JSON.stringify(files()));
    await a.click('.gh-done');
    await waitFor(a, "!document.querySelector('dialog[open]')", 3000);
    check('Hotovo dialog zavře', true);
    await openDialog(a);
    await waitFor(a, `/Uloženo v GitHubu/.test(document.querySelector('.gh-when').textContent)`);
    const conA = await a.evaluate(`(() => { const d = document.querySelector('dialog.storage-dialog'); return { when: d.querySelector('.gh-when').textContent, repo: d.querySelector('.gh-repo').textContent, text: d.textContent, href: d.querySelector('.gh-web').href, target: d.querySelector('.gh-web').target, backup: !!d.querySelector('.backup-section').offsetParent, focus: document.activeElement.className }; })()`);
    check('připojeno: „☁✓ Uloženo v GitHubu dnes …“, repo a složka, Otevřít na GitHubu (nová karta), Vyměnit token, Odpojit a zapomenout token, záloha zůstává',
      /^☁✓ Uloženo v GitHubu dnes \d+:\d\d · 2 písně$/.test(conA.when) && conA.repo === 'Repo: tomas-pise/lyricon-texty · složka lyricon' &&
      conA.href === 'https://github.com/tomas-pise/lyricon-texty/tree/HEAD/lyricon' && conA.target === '_blank' && /Vyměnit token/.test(conA.text) && /Odpojit a zapomenout token/.test(conA.text) && conA.backup, JSON.stringify(conA));
    await shot(a, 'g06-pripojeno');
    // Token nikde mimo lyricon:gh-auth (tech 5.9): adresa, úložiště, záloha, repo, requesty.
    const [dl] = await Promise.all([a.waitForEvent('download'), a.click('.backup-download')]);
    const backupPath = path.join(tmp, 'zaloha');
    await dl.saveAs(backupPath);
    const leak = await a.evaluate(`(() => { const out = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k !== 'lyricon:gh-auth' && localStorage.getItem(k).includes('github_pat_')) out.push(k); } return { keys: out, url: location.href.includes('github_pat_'), auth: JSON.parse(localStorage.getItem('lyricon:gh-auth')).at === '${TOKEN}', all: Object.keys(localStorage).filter((k) => !k.startsWith('lyricon:song:')).sort() }; })()`);
    const repoLeak = [...fake.files(FULL).values()].some((f) => f.text.includes('github_pat_')) || fake.commits.some((c) => c.message.includes('github_pat_')) || fake.requests.some((r) => r.url.includes('github_pat_'));
    check('token jen v lyricon:gh-auth (ořezaný): ne v adrese, jiných klíčích, záloze knihovny, souborech a commitech v repu ani v adresách requestů',
      leak.keys.length === 0 && !leak.url && leak.auth && !fs.readFileSync(backupPath, 'utf8').includes('github_pat_') && !repoLeak, JSON.stringify(leak));
    check('localStorage: jen písně, lyricon:last, lyricon:gh-auth a lyricon:sync*',
      leak.all.every((k) => k === 'lyricon:last' || k === 'lyricon:gh-auth' || k === 'lyricon:sync' || k.startsWith('lyricon:sync:') || k.startsWith('lyricon:sync-')), leak.all.join(', '));
    await closeDialog(a);
    const footA = await a.evaluate(`(() => { const f = document.querySelector('#library .lib-foot'); return { title: f.querySelector('.lib-storage-title').textContent, icon: !!f.querySelector('.lib-storage svg.ico-cloud, .lib-storage svg.ico-cloudok'), sync: f.querySelector('.lib-sync') && f.querySelector('.lib-sync').textContent }; })()`);
    check('patička knihovny: „☁ GitHub · uloženo dnes …“ + Synchronizovat teď', /^GitHub · uloženo dnes \d+:\d\d$/.test(footA.title) && footA.icon && footA.sync === 'Synchronizovat teď', JSON.stringify(footA));
    // Mezera nesmí záviset na délce času v titulku: „dnes 0:18“ se vejde na řádek, „dnes 23:58“ se zalomí (dřív 20 vs. 14 px podle hodiny).
    const footBox = await a.evaluate(`(() => { const el = document.querySelector('#library .lib-storage-title'); const b = document.querySelector('#library .lib-sync'); const orig = el.textContent; const gaps = {}; for (const txt of [orig, 'GitHub · uloženo dnes 0:18', 'GitHub · uloženo dnes 23:58']) { el.textContent = txt; gaps[txt] = { lines: Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)), gap: Math.round(b.getBoundingClientRect().top - el.getBoundingClientRect().bottom) }; } el.textContent = orig; const cs = getComputedStyle(b); return { gaps, bg: cs.backgroundColor, h: Math.round(b.getBoundingClientRect().height) }; })()`);
    // Redesign: malé šedé tlačítko (--fill) místo rámečku.
    check('patička: Synchronizovat teď hned pod řádkem GitHubu (mezera ≤ 16 px při titulku na 1 i 2 řádky) jako malé šedé tlačítko',
      Object.values(footBox.gaps).every((g) => g.gap <= 16) && new Set(Object.values(footBox.gaps).map((g) => g.lines)).size === 2 && footBox.bg === 'rgba(20, 27, 61, 0.07)' && footBox.h >= 28, JSON.stringify(footBox));
    await shot(a, 'g07-paticka');

    // ---------- B: druhé zařízení – sloučení, úpravy, souběh, smazání ----------
    const ctxB = await ghContext();
    const { page: b, errors: errB } = await open(ctxB, fileUrl);
    await newSong(b, 'Jarní', 'Tráva roste', true);
    await submitForm(b, { repo: FULL, token: TOKEN_B });
    await b.waitForSelector('.gh-done', { timeout: 10000 });
    const resB = await b.textContent('.gh-section');
    check('druhé zařízení: sloučení – „Z GitHubu přidány 2 písně.“ a „Z tohoto zařízení uložena 1 píseň.“, nic se nesmazalo',
      /Z GitHubu přidány 2 písně\./.test(resB) && /Z tohoto zařízení uložena 1 píseň\./.test(resB) && files().length === 4, resB);
    await b.click('.gh-done');
    await waitFor(b, "!document.querySelector('dialog[open]')", 3000);
    check('druhé zařízení: v knihovně všechny 3 písně', (await libTitles(b)).join('|') === 'Jarní|Noční vlak|Zimní', (await libTitles(b)).join('|'));
    await b.click('#library .song-open:has-text("Zimní")');
    await waitFor(b, `lyriconDebug.song().t === 'Zimní'`);
    const zimniId = await b.evaluate('lyriconDebug.song().id');
    await b.click('.line .text');
    await b.keyboard.press('End');
    await typeLine(b, ' z telefonu');
    await b.evaluate('lyriconDebug.flush()');
    await b.click('#library .lib-sync');
    await waitFor(b, `/^Synchronizováno\\./.test(document.querySelector('#toast').textContent)`);
    check('Synchronizovat teď (patička): lišta „Synchronizováno.“', true);
    // A psala naposledy před pár sekundami: kdyby psala ještě teď (< 3 s), otevřená píseň se nepřenačte,
    // jen lišta nabídne Načíst změny (smoke 22). Tady se testuje přenačtení.
    await a.waitForTimeout(3100);
    await a.click('#library .lib-sync');
    await waitFor(a, `/Aktualizován/.test(document.querySelector('#toast').textContent)`);
    check('první zařízení: „Aktualizována 1 píseň.“ (+ „Z GitHubu přidána 1 píseň.“) a otevřená píseň se přenačetla',
      /Z GitHubu přidána 1 píseň\. Aktualizována 1 píseň\./.test(await toastText(a)) && (await songJson(a)).includes('z telefonu'),
      await toastText(a) + ' | ' + (await a.evaluate(`JSON.stringify({ t: lyriconDebug.song().t, notice: document.querySelector('#notice').textContent, last: lyriconDebug.cloud().last })`)));
    check('první zařízení: Jarní z druhého zařízení v knihovně', (await libTitles(a)).includes('Jarní'));
    // Souběžná úprava stejné písně na obou zařízeních.
    await a.click('.line .text');
    await a.keyboard.press('End');
    await typeLine(a, ' A');
    await a.evaluate('lyriconDebug.flush()');
    await b.click('.line .text');
    await b.keyboard.press('End');
    await typeLine(b, ' B');
    await b.evaluate('lyriconDebug.flush()');
    await a.click('#library .lib-sync');
    await waitFor(a, `/Synchronizováno/.test(document.querySelector('#toast').textContent)`);
    await b.click('#library .lib-sync');
    await waitFor(b, `/dvou zařízeních/.test(document.querySelector('#toast').textContent)`);
    const titlesB = await libTitles(b);
    check('souběh: „1 píseň se změnila na dvou zařízeních – máš obě verze.“, kopie „Zimní (souběžná úprava …)“, editor zůstal u úprav z tohoto zařízení',
      titlesB.length === 4 && titlesB.some((x) => /^Zimní \(souběžná úprava \d+\. \d+\.\)$/.test(x)) && (await songJson(b)).includes('z telefonu B') && /souběžná úprava/.test(await b.inputValue('#title')), titlesB.join('|'));
    const copyB = await b.evaluate('lyriconDebug.song()');
    check('souběh: kopie má nové UUID a v o id původní písně', UUID_RE.test(copyB.id) && copyB.o === zimniId && copyB.id !== zimniId, `${copyB.id} o=${copyB.o} ${zimniId}`);
    await shot(b, 'g08-soubeh-kopie');
    await b.click('.line .text');
    await typeLine(b, '!');
    await b.evaluate('lyriconDebug.flush()');
    check('psaní v kopii po synchronizaci nevytvoří další kopii', (await libTitles(b)).length === 4, (await libTitles(b)).join('|'));
    // Smazání se rozšíří.
    const before = files().length;
    await a.click('#library .song:has-text("Noční vlak") .song-menu');
    await a.click('.menu [role="menuitem"]:has-text("Smazat")');
    await a.click('#library .lib-sync');
    await waitFor(a, `/Synchronizováno|přidána/.test(document.querySelector('#toast').textContent)`);
    check('smazání v knihovně → smazáno i v repu (commit „lyricon: smazáno – Noční vlak“)',
      files().length === before - 1 && fake.commits.some((c) => c.message === 'lyricon: smazáno – Noční vlak'), fake.commits.at(-1).message);
    await b.click('#library .lib-sync');
    await waitFor(b, `/smazána na jiném zařízení/.test(document.querySelector('#toast').textContent)`);
    check('druhé zařízení: „1 píseň byla smazána na jiném zařízení.“ a zmizela z knihovny', !(await libTitles(b)).includes('Noční vlak'), await toastText(b));

    // ---------- chyby v provozu ----------
    fake.tokens.delete(TOKEN);
    await a.click('#library .lib-sync');
    await waitFor(a, `/GitHub token přestal fungovat/.test(document.querySelector('#toast').textContent)`);
    const footErr = await a.evaluate(`(() => { const e = document.querySelector('#library .lib-storage'); return (e.querySelector('svg.ico-warn') ? '⚠ ' : '') + e.querySelector('.lib-storage-sub').textContent; })()`);
    check('token přestal fungovat: lišta s Vyměnit token, patička „⚠ GitHub neukládá“',
      (await a.isVisible('#toast button:has-text("Vyměnit token")')) && /⚠ GitHub neukládá/.test(footErr), footErr);
    await openDialog(a);
    check('dialog: oranžový rámeček s hláškou a Vyměnit token', /GitHub token přestal fungovat\. Písně se ukládají jen do zařízení\./.test(await a.textContent('.gh-problem')));
    await shot(a, 'g09-token-nefunguje');
    check('token nefunguje: Synchronizovat teď vypnuté v dialogu i v knihovně (kontrola přihlášení D2)', await a.evaluate(`document.querySelector('.gh-sync').disabled && document.querySelector('#library .lib-sync').disabled`));
    await closeDialog(a);
    // Synchronizovat teď je vypnuté (D2): Vyměnit token z lišty, která chybu ohlásila (zůstává do akce).
    await a.click('#toast button:has-text("Vyměnit token")');
    await a.waitForSelector('dialog.storage-dialog[open] #gh-token');
    check('Vyměnit token z lišty: dialog jen s polem Token, fokus v něm', (await a.evaluate('document.activeElement.id')) === 'gh-token' && !(await a.isVisible('#gh-repo')));
    fake.addToken(TOKEN2, [FULL]);
    await a.fill('#gh-token', TOKEN2);
    await a.click('.gh-submit');
    await waitFor(a, `/Token vyměněn/.test(document.querySelector('#toast').textContent)`);
    check('Vyměnit token: uloží nový, repo a záznamy zůstanou (nesynchronizuje se od nuly)',
      await a.evaluate(`JSON.parse(localStorage.getItem('lyricon:gh-auth')).at === '${TOKEN2}' && Object.keys(localStorage).some((k) => k.startsWith('lyricon:sync:'))`));
    const writesBefore = fake.commits.length;
    await a.click('.gh-sync');
    await waitFor(a, `/Synchronizováno|přidána|Aktualizován/.test(document.querySelector('#toast').textContent)`);
    check('po výměně tokenu synchronizace jede, nic se neodesílá znovu', fake.commits.length === writesBefore, String(fake.commits.length - writesBefore));
    fake.put(FULL, 'lyricon/songs/zzzzzzzzzz.lyricon', 'tohle není píseň');
    await a.click('.gh-sync');
    await waitFor(a, `!!document.querySelector('.gh-problem') && /nepodařilo přečíst/.test(document.querySelector('.gh-section').textContent)`);
    check('poškozený soubor v repu: „1 soubor v repu se nepodařilo přečíst (zzzzzzzzzz.lyricon).“ v dialogu i v liště, nic se nesmazalo',
      /1 soubor v repu se nepodařilo přečíst \(zzzzzzzzzz\.lyricon\)\./.test(await a.textContent('.gh-section')) && /nepodařilo přečíst/.test(await toastText(a)) && fake.text(FULL, 'lyricon/songs/zzzzzzzzzz.lyricon') === 'tohle není píseň');
    const boldBroken = await a.evaluate(`[...document.querySelectorAll('.gh-section .gh-problem strong')].map((e) => e.textContent).join('|')`);
    check('poškozený soubor: tučně jen začátek „⚠ 1 soubor v repu se nepodařilo přečíst“', boldBroken === '⚠ 1 soubor v repu se nepodařilo přečíst', boldBroken);
    await shot(a, 'g10-poskozeny-soubor');
    await ctxA.setOffline(true);
    await waitFor(a, `document.querySelector('.gh-sync').disabled`);
    check('offline: Synchronizovat teď neaktivní s popiskem „Jsi offline“ (dialog i patička)',
      (await a.getAttribute('.gh-sync', 'title')) === 'Jsi offline' && (await a.evaluate(`document.querySelector('#library .lib-sync').disabled`)));
    await ctxA.setOffline(false);
    await waitFor(a, `!document.querySelector('.gh-sync').disabled`);

    // ---------- odpojení ----------
    await closeDialog(a);
    await a.click('.line .text');
    await typeLine(a, ' neodesláno');
    await a.evaluate('lyriconDebug.flush()');
    await openDialog(a);
    await a.click('.gh-disconnect');
    await a.waitForSelector('.gh-do-disconnect');
    const disc = await a.textContent('.gh-section');
    check('Odpojit GitHub?: volba nechat/smazat písně, varování „1 změna ještě není v GitHubu…“ + Nejdřív synchronizovat, odkaz na zrušení tokenu',
      /Token se z tohoto prohlížeče smaže\. Písně v GitHubu zůstanou\./.test(disc) && /Nechat písně v tomto zařízení/.test(disc) && /1 změna ještě není v GitHubu\. Po odpojení zůstanou jen v tomto zařízení\./.test(disc) &&
      (await a.isVisible('.gh-sync-first')) && /github\.com\/settings\/personal-access-tokens/.test(disc) && (await a.textContent('.gh-do-disconnect')) === 'Odpojit', disc);
    await shot(a, 'g11-odpojit');
    await a.click('.gh-sync-first');
    await waitFor(a, `!document.querySelector('.gh-sync-first')`);
    check('Nejdřív synchronizovat: varování zmizí', true);
    await a.click('.gh-do-disconnect');
    await waitFor(a, `/GitHub odpojen, token zapomenut\\./.test(document.querySelector('#toast').textContent)`);
    const afterA = await a.evaluate(`({ keys: Object.keys(localStorage).filter((k) => !k.startsWith('lyricon:song:') && k !== 'lyricon:last'), songs: Object.keys(localStorage).filter((k) => k.startsWith('lyricon:song:')).length, foot: document.querySelector('#library .lib-storage').textContent, start: !!document.querySelector('.gh-start') })`);
    check('odpojeno: token ani lyricon:sync* v úložišti nejsou, písně zůstaly, patička zase „Písně jsou jen v tomto prohlížeči.“',
      afterA.keys.length === 0 && afterA.songs === 3 && afterA.foot === 'Úložiště a záloha' + 'Písně jsou jen v tomto prohlížeči.' && afterA.start, JSON.stringify(afterA));
    await closeDialog(a);
    // Odpojení během synchronizace (review B1, D1): B synchronizuje a čtení blobu nové písně čeká;
    // druhá karta téhož prohlížeče mezitím odpojí a smaže písně.
    const { page: b2, errors: errB2 } = await open(ctxB, fileUrl);
    // Nová karta při startu sama stahuje – počkat, ať zdržené čtení blobu chytí až karta B.
    await waitFor(b2, `!!lyriconDebug.cloud() && !!lyriconDebug.cloud().last && !lyriconDebug.cloud().syncing`, 8000);
    const fileText = await b.evaluate(`LC.sync.fileText(Object.assign({}, lyriconDebug.song(), { id: 'nnnnnnnnnn', t: 'Zdržená' }))`);
    fake.put(FULL, 'lyricon/songs/nnnnnnnnnn.lyricon', fileText);
    /** @type {() => void} */
    let seen = () => {};
    const seenP = new Promise((r) => (seen = r));
    /** @type {() => void} */
    let release = () => {};
    blobGate = { hold: new Promise((r) => (release = r)), seen };
    await b.click('#library .lib-sync');
    await seenP;
    await openDialog(b);
    const busyB = await b.evaluate(`({ dis: document.querySelector('.gh-disconnect').disabled, when: document.querySelector('.gh-when').textContent })`);
    check('během synchronizace je Odpojit a zapomenout token neaktivní', busyB.dis && /Synchronizuji|Načítám písně z GitHubu/.test(busyB.when), JSON.stringify(busyB));
    await shot(b, 'g14-odpojit-behem-synchronizace');
    await closeDialog(b);
    await openDialog(b2);
    await b2.click('.gh-disconnect');
    await b2.check('.gh-delete-songs');
    check('Smazat písně i z tohoto zařízení: červené „Odpojit a smazat“', (await b2.textContent('.gh-do-disconnect')) === 'Odpojit a smazat' && (await b2.getAttribute('.gh-do-disconnect', 'class')).includes('danger'));
    await b2.click('.gh-do-disconnect');
    await waitFor(b2, `/GitHub odpojen/.test(document.querySelector('#toast').textContent)`);
    await waitFor(b, `!document.querySelector('#library .lib-sync') && /jen v tomto prohlížeči/.test(document.querySelector('#library .lib-storage').textContent)`);
    check('první karta se dozví o odpojení v jiné kartě (patička bez GitHubu)', true);
    blobGate = null;
    release();
    await b.waitForTimeout(800);
    const leftB = await b.evaluate(`Object.keys(localStorage).filter((k) => k.startsWith('lyricon:song:') || k.startsWith('lyricon:sync') || k === 'lyricon:gh-auth')`);
    check('odpojit a smazat v jiné kartě během zdrženého čtení blobu: v prohlížeči žádná píseň, záznam ani token ani po doběhnutí čtení, v repu písně zůstaly',
      leftB.length === 0 && (await b2.evaluate(`document.querySelectorAll('#library .song').length`)) === 0 && files().length >= 5, leftB.join(', '));
    check('GitHub A/B: bez chyb konzole', errorsOf(errA).length === 0 && errorsOf(errB).length === 0 && errorsOf(errB2).length === 0, [...errorsOf(errA), ...errorsOf(errB), ...errorsOf(errB2)].join(' | '));

    // ---------- obnova po smazaném prohlížeči + persist() přes http ----------
    const ctxC = await ghContext();
    await ctxC.addInitScript(`(() => {
      const st = { calls: 0, on: false };
      window.__persist = st;
      const sm = navigator.storage;
      Object.defineProperty(sm, 'persisted', { value: async () => st.on, configurable: true });
      Object.defineProperty(sm, 'persist', { value: async () => { st.calls++; return false; }, configurable: true });
    })()`);
    const { page: c, errors: errC } = await open(ctxC, `http://127.0.0.1:${port}/sub/dir/index.html`);
    await submitForm(c, { repo: FULL, token: TOKEN_B });
    await c.waitForSelector('.gh-done', { timeout: 10000 });
    check('prázdný prohlížeč: po vložení tokenu se všechno obnoví z repa (4 písně vč. Zdržené, poškozený soubor se nestáhne)',
      /Z GitHubu přidány 4 písně\./.test(await c.textContent('.gh-section')) && /nepodařilo přečíst/.test(await c.textContent('.gh-section')), await c.textContent('.gh-section'));
    check('persist(): žádost z kliknutí na Připojit tokenem', (await c.evaluate('window.__persist.calls')) === 1);
    await c.click('.gh-done');
    await waitFor(c, "!document.querySelector('dialog[open]')", 3000);
    await openDialog(c);
    await waitFor(c, `/Nevadí/.test(document.querySelector('.persist-hint').textContent)`);
    check('Toto zařízení (nepovolené, GitHub připojený): „Nevadí – písně jsou uložené v GitHubu.“', (await c.textContent('.persist-hint')) === 'Nevadí – písně jsou uložené v GitHubu.');
    await shot(c, 'g12-nevadi-github');
    const csp = await c.evaluate(`fetch('https://example.com/').then(() => 'prošlo', () => 'blokováno')`);
    check('CSP: jiný původ než api.github.com stránka nedosáhne', csp === 'blokováno' && errC.some((e) => /Content Security Policy/.test(e)) && !outside.some((u) => u.includes('example.com')), csp);
    check('GitHub http: bez chyb konzole (kromě zablokovaného jiného původu)', errorsOf(errC).filter((e) => !/Content Security Policy|example\.com/.test(e)).length === 0, errorsOf(errC).join(' | '));

    // ---------- telefon ----------
    const ctxP = await ghContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const { page: ph, errors: errP } = await open(ctxP, fileUrl);
    await ph.tap('#lib-toggle');
    await ph.waitForSelector('#library .lib-storage', { state: 'visible' });
    await ph.waitForTimeout(400);
    await ph.tap('#library .lib-storage');
    await ph.waitForSelector('dialog.storage-dialog[open]');
    await ph.tap('.gh-start');
    await ph.waitForSelector('#gh-repo');
    await ph.evaluate(`document.activeElement.blur()`);
    const phone = await ph.evaluate(`(() => { const d = document.querySelector('dialog.storage-dialog').getBoundingClientRect(); const els = [...document.querySelectorAll('.storage-dialog button, .storage-dialog .gh-input, .storage-dialog summary')].filter((e) => e.offsetParent).map((e) => Math.round(e.getBoundingClientRect().height)); return { w: Math.round(d.width), vw: innerWidth, minH: Math.min(...els), sw: document.querySelector('dialog.storage-dialog').scrollWidth <= innerWidth }; })()`);
    check('telefon: formulář na celou šířku, tlačítka, pole i rozbalovací ≥ 44 px, nic nepřetéká do šířky', phone.w === phone.vw && phone.minH >= 44 && phone.sw, JSON.stringify(phone));
    await shot(ph, 'g13-telefon-formular');
    // Redesign: vlastní chevron (::before s rámečkem, otočený) na všech šířkách – zavřený ›, otevřený ⌄.
    const arrow = async () => ph.evaluate(`[...document.querySelectorAll('.gh-guide summary, .gh-adv summary')].map((e) => { const cs = getComputedStyle(e, '::before'); const m = new DOMMatrix(cs.transform); const deg = Math.round(Math.atan2(m.b, m.a) * 180 / Math.PI); return cs.content === '""' && cs.borderRightWidth !== '0px' && cs.display !== 'none' ? (deg === -45 ? '▸' : deg === 45 ? '▾' : String(deg)) : 'x'; }).join('|')`);
    const closedArrows = await arrow();
    await ph.tap('.gh-adv summary');
    const openArrows = await arrow();
    await ph.tap('.gh-adv summary');
    check('telefon: Návod a Pokročilé mají šipku ▸, rozbalené ▾', closedArrows === '▸|▸' && openArrows === '▸|▾', closedArrows + ' → ' + openArrows);
    check('telefon: bez chyb konzole', errorsOf(errP).length === 0, errorsOf(errP).join(' | '));

    check('nic nešlo ven: žádný požadavek mimo 127.0.0.1 a falešné api.github.com', outside.length === 0, outside.join(' | '));
  } finally {
    for (const ctx of contexts) await ctx.close().catch(() => {});
    fs.rmSync(tmp, { recursive: true, force: true });
  }
};
