// Smoke test v headless Chromiu (playwright-core, plán kap. 7.2), kroky 1–6 a v1.1:
//  1. index.html z file:// – CSP bez chyb, psaní, varianta, uložení do adresy a localStorage (jen URL), reload.
//  2. Spuštění z podadresáře přes malý statický server v procesu (http://127.0.0.1:<port>/sub/dir/).
//  3. Odkaz v prázdném profilu: stejný stav; úprava → nový odkaz; starý i nový odkaz platí současně;
//     vrácený odkaz v původním profilu nabídne sloučení, Otevřít jako kopii vytvoří kopii a původní píseň nezmění.
//  4. Poškozený odkaz a odkaz z novější verze: hláška, nic se nezapíše.
//  5. Napsat a hned reload / zavřít kartu: poslední znaky zůstanou, nevznikne kopie „z odkazu“.
//  6. Psaní jako v editoru: Enter/Backspace, nová část, Ctrl+Enter + Esc, Alt+↑/↓, lišty Vrátit.
//  7. Vložení textu do editoru a Nová píseň → Vložit text.
//  8. Knihovna: dvě písně, přepnutí, Zpět v prohlížeči, přejmenovat, smazat + Vrátit, reload.
//     8b. Napsat a hned Zpět (i na prázdnou novou píseň), vložený odkaz během debounce.
//     8c. Pomalé dekódování: psaní během Zpět / přepnutí / nové písně se nezapíše do jiné písně.
//  9. Kopírovat odkaz těsně po psaní (schránka i ruční kopie bez schránky).
// 10. Čtení a TXT.
// 11. Telefon: spodní panel řádku, vysouvací knihovna, spodní lišta, dotykové cíle.
// 12. Dlouhé řádky se zalamují (editor, karty variant, desktop i telefon), šipky v zalomeném řádku.
// 13. Klepnutí na dlouhý řádek bez psaní: nic se neusekne.
// 14. Kombinace: oba příklady ze zadání přes UI (sdílené A, srdíčka, přepínání, vložení řádku před
//     refrén), Vybrat část, Ctrl+klik přes části, dialog smazání + Vrátit, reload a prázdný profil
//     s rozpracovaným výběrem, telefon (zaškrtávátka, karta ve spodním panelu, čipy v posuvném řádku,
//     stálé ⛓N), prohlížeč bez field-sizing (název části se nezkrátí, ▾ hned za ním).
// 15. Oblíbené: prázdný stav, oba příklady ze zadání (dvojice / čtveřice jako celek, Použít), změna hlavní
//     v pohledu (editor i odkaz), odebrání srdíčka nezmění hlavní, srdíčko kombinace nezávislé, Jen řádky s ♥,
//     klik na text → Psaní, reload a prázdný profil zachovají pohled, telefon; fokus po odebrání ♥, dlouhý název
//     kombinace na 360 px (Použít se nesmrskne), „používám“ na telefonu, ○ u nepoužívaných řádků karty.
// 16. Spolupráce (krok 5): scénář ze zadání (odkaz v prázdném profilu, alternativa a poznámka s iniciálami,
//     nový odkaz, starý i nový stav současně, vrácení přes Vložit odkaz s cizí file:// cestou → nabídka sloučení, Otevřít jako kopii → kopie), cizí
//     poznámka (upozornění, podpis, Zpět), vzkaz k písni a lišta vzkazu, poznámka kombinace i v Oblíbených, podpis
//     v localStorage jako URL, dialog Sdílet, soubor .lyricon tam a zpět (výběr i přetažení), dvě karty (CAS,
//     Načíst změny), chybové stavy (zkrácený, novější verze, příliš velký, špatný soubor, plná kvóta), dlouhý
//     odkaz nad 8 000 znaků, telefon.
// 17. Krok 6: ukázková píseň z prázdné knihovny (počítač i telefon), nápověda zkratek (? i tlačítko, na telefonu
//     z knihovny), drobnosti UI (lišta vzkazu na telefonu, štítek iniciál nahoře, zástupný text
//     Podpisu, cizí poznámka s prázdným Podpisem, 💬 pod 360 px v knihovně), file:// bez manifestu a SW,
//     npm run dist → dist/ z file:// i přes localhost se service workerem: cache = přesně soubory ze sw.js,
//     offline reload, úpravy a nový odkaz bez sítě, data písní nikdy v cache.
// 18. v1.1 krok 1: ☁ Úložiště a záloha v patičce (počítač i telefon), dialog bez GitHubu, Alt+U, záloha knihovny
//     (.lyricon-knihovna) → obnovení v prázdném profilu (potvrzení, Zrušit, podruhé nic nového), soubor s písní
//     a cizí soubor v Obnovit ze zálohy, záloha přetažená na stránku do plné knihovny (kopie, poškozená píseň),
//     persist() přes http s podvrženým StorageManager (kdy se žádá, řádek Toto zařízení, jednorázová lišta).
// 19. v1.1 krok 3: GitHub vlastním tokenem proti falešnému GitHubu (tools/smoke-github.js): formulář, chyby,
//     připojení, dvě zařízení, souběh, smazání, chyby v provozu, odpojení, persist(), telefon, nic nejde ven.
//     Jen sekce 19: SMOKE_ONLY=19.
// 20. v1.2 krok 3: připojení AI se skutečným mostem lyricon-mcp (tools/smoke-ai.js): párování, úpravy od AI
//     (pauza psaní, ✦, Zpět, stale, jiná píseň, jiná karta), potvrzení smazání, obnovení stránky, jiná karta,
//     odpojení, konec klienta, Rýmy (odkaz, výběr, Alt+R), telefon, file://. Jen sekce 20: SMOKE_ONLY=20.
// 21. Štítky v UI (tools/smoke-tags.js): řádek štítků a našeptávač, odebrání s Vrátit, knihovna a filtr,
//     Čtení/TXT/Oblíbené bez štítků, Sdílet, smíšené tvary z odkazu, telefon, lišty od AI. Jen sekce 21: SMOKE_ONLY=21 (souhrn a exit kód jako u celé sady).
//  22. v1.1 krok 4 (tools/smoke-sync.js): automatická synchronizace proti falešnému GitHubu – odeslání po klidu,
//     ukazatel v hlavičce (desktop/telefon), přenačtení otevřené písně, souběh = kopie s lištou, smazání jinde,
//     offline/online, průběh 40 písní, TXT vedle písně, smazaná píseň v jiné kartě, štítek ze zálohy,
//     persist() ve Firefoxu. Jen sekce 22: SMOKE_ONLY=22.
//  23. v1.1 kroky 5–6 (tools/smoke-login.js): přihlášení přes GitHub App proti falešnému GitHubu a skutečné
//     Pages Function (server/github-auth.mjs) – zrušení, 0 instalací, žádné repo, výběr, veřejné repo, chyba
//     služby, obnova a vypršení tokenu, odhlášení, telefon, file://, Origin. Jen sekce 23: SMOKE_ONLY=23.
//  24. Redesign kroky 1–2 (tools/smoke-design.js): kontrast nebezpečné položky nabídky a potvrzovacího tlačítka,
//     rámeček fokusu, nic nepřetéká na 320/360/390 px s dlouhým názvem, SVG ikony místo emoji, iPad ⋯ Další
//     akce (TXT, Klávesové zkratky); tmavý režim (kontrast textu, žádná světlá plocha, theme-color), názvy kombinací v kartě
//     varianty, čipy na iPadu s myší, plné lišty (pod hlavičkou a spodní lištou nic neprosvítá). Jen sekce 24: SMOKE_ONLY=24.
//  25. Redesign krok 3 (tools/smoke-brand.js): logo v hlavičce (alt, oba režimy), manifest a ikony (rozměry, maskable
//     a apple-touch bez průhlednosti, barvy), favicon / apple-touch / og meta na existující soubory, dist:cloudflare,
//     landing bez chyb konzole (světlý, tmavý, 1440/390/320), přepínač „používám“. Jen sekce 25: SMOKE_ONLY=25.
//  26. ⋯ Možnosti řádku jen ve vybraném řádku (tools/smoke-line-more.js): počet .more 0/1, místo 44 px (rozložení 390/320),
//     přesun klepnutím a šipkou, Tab/Enter/Esc, fokus z mizejícího ⋯, smazání řádku, počítač, strom přístupnosti,
//     kontrast v tmavém režimu, 360 řádků s jediným ⋯. Jen sekce 26: SMOKE_ONLY=26.
//  27. Sloučení vráceného odkazu do mé verze (tools/smoke-merge.js): stejné id / o odkazu → lišta bez kopie, párování jen přes id/o,
//     nic nového, Sloučit vše (nic z mé písně nechybí), kolize ID, spor, závislost kombinace, Zpět/Znovu/Vrátit,
//     limit štítků, Otevřít jako kopii, klávesnice, 390/1280 světlý i tmavý. Jen sekce 27: SMOKE_ONLY=27.
//  28. Záloha × GitHub (tools/smoke-backup-share.js): hint Toto zařízení při chybě GitHubu, persist() ve
//     Firefoxu/Chromiu, štítek „ze zálohy“ (aria-label, 320/390), Uložit zálohu knihovny… přes systémové Sdílet
//     (AbortError, jiné selhání → stažení, počítač, prázdná knihovna). Jen sekce 28: SMOKE_ONLY=28.
//  29. Důraz a počet slabik, krok C (tools/smoke-stress.js): Zobrazit důraz (klik, Alt+Shift+P), podtržení mimo
//     editaci, tučné při psaní, Alt+P a pás slabik, počet slabik u řádku a variant (pevný text), ruční oprava,
//     nápověda z editoru i telefonu, Esc, tip jen jednou, TXT, Čtení; 1280/390 světlý i tmavý. SMOKE_ONLY=29.
//  30. Google Disk (tools/smoke-drive.js): přihlášení přes Google proti falešnému Google API a skutečné
//     službě /auth/google/*, prázdný Disk, nové zařízení, obnova tokenu, offline + souběh = kopie, koš,
//     odvolaný přístup, složka v koši, odhlášení, přechod GitHub → Disk, file://, Origin, 12 screenshotů
//     dialogu, loga Googlu, Google Disku a GitHubu u úložišť (tools/smoke-svc-icons.js: světlý, tmavý, vysoký
//     kontrast, připojeno, 390/320). Jen sekce 30: SMOKE_ONLY=30.
//  31. Přepnutí kombinace nechá stránku na místě (tools/smoke-combo-scroll.js): delší testovací píseň, 3. sloka,
//     čip nad slokou, panel řádku, karta kombinace na 390 px a čip na 1280 px – posun ≤ 4 px; fokus po Enter/kliku
//     na přepnutém čipu; poslední sloka se stránkou na dně (390 i 1280). SMOKE_ONLY=31.
//  32. Hlasování s iniciálami a Rozhodnuto (tools/smoke-votes.js): sólo jako dřív, hlas a vzetí zpět, cizí hlas,
//     převzetí hlasu bez jména, dialogy Podepiš a Hlasy, limit 20, Rozhodnuto, Použít kombinaci, Oblíbené podle
//     hlasů, starý odkaz; 390/1280 světlý i tmavý. SMOKE_ONLY=32.
//  33. Místo pod písní po zmizení lišty dole (tools/smoke-bottom-room.js): na 390 px u dna lišta zmizí po 10 s
//     i změnou varianty v kartě kombinace beze skoku; odscrollování odebere místo bez posunu obsahu; přepnutí
//     pohledu místo odebere; 1280 px beze změny. SMOKE_ONLY=33.
//  34. Zobrazení akordů (tools/smoke-chords.js): štítek nad písmenem (zalomený řádek, důraz, karta varianty),
//     srážky, transpozice/capo/♯♭/H-B, reload drží nastavení, odkaz ho nenese, TXT, Alt+Shift+K, Čtení,
//     Oblíbené, telefon, forced-colors, výkon 360 řádků × 4 akordy. Zápis akordů (tools/smoke-chord-input.js):
//     Alt+K a bublina klávesnicí i myší, jedno otevření = jedno Zpět, srážky, posun s textem v živé vrstvě,
//     karta varianty, blokace při transpozici, telefon: Přidat akordy, pás slabik, čipy, ◀ ▶ dotykem. SMOKE_ONLY=34.
//  35. Pořadí písní štítku (tools/smoke-setlist.js): dialog z Čtení, výchozí pořadí podle názvu, ˄ ˅ a Alt+↑/↓ s fokusem
//     a hlášením, vynechání, tah myší i prstem, Esc ruší tah, Seřadit s Vrátit, Kopírovat pořadí, uložení v zařízení,
//     písně beze změny, fokus po zavření, telefon světlý i tmavý. SMOKE_ONLY=35.
//  36. Zpěvník (tools/smoke-songbook.js): obrazovka s náhledem a možnostmi, titulní strana s obsahem, čísla, akordy
//     a transpozice, stránky, písmo, tisk (emulateMedia print, page.pdf), tmavý režim tiskne světle, Ctrl+P jen
//     otevřená píseň, 0 vybraných, nečitelná píseň, telefon s listem Možnosti, výkon 200 písní. SMOKE_ONLY=36.
//  38. Panel Píseň (tools/smoke-song-panel.js): tlačítko Píseň v liště (text, odznak, tečka vzkazu, jen ikona pod 360 px),
//     první akord bez zkratky myší i dotykem, prázdná píseň, jednorázový tip, nápověda Akordy, přepínače a zkratky,
//     Esc a fokus, Čtení, světlý, tmavý i forced-colors. SMOKE_ONLY=38.
//  39. Polohy akordů (tools/smoke-chord-pos.js): začátek řádku (Shift+Tab, G,D), mezera mezi slovy, sled C,G,Am,
//     konec řádku (akordy zůstanou za textem), D/H při transpozici, Backspace na mezeře + Ctrl+Z, TXT, klik na
//     akord ve sledu; telefon: segmenty začátek/konec, + Další akord na stejné místo, ◀ do mezery; forced-colors. SMOKE_ONLY=39.
//  40. Prázdný řádek jde smazat (tools/smoke-blank-line.js): Backspace pod řádkem s variantami, neviditelné znaky,
//     skrytý obsah → „Smazat i tak“ a Vrátit, Smazat řádek v panelu Řádek, jediný řádek, telefon (beforeinput). SMOKE_ONLY=40.
//  41. Knihovny kapel (tools/smoke-band.js): dva členové na jednom repu (falešný GitHub, přihlašovací služba
//     v procesu), přidání knihovny, sekce a čip, souběžné přídavky, stav po sekcích, Smazat v kapele (jen se
//     zapnutým LC.bands.DELETE), jen ke čtení, Odpojit bez zásahu do repa, prázdný výběr, odhlášení. SMOKE_ONLY=41.
//  42. Vzhled (tools/smoke-theme.js): Systém / Světlý / Tmavý v patičce knihovny, volba proti opačnému
//     systému, obnovení bez probliknutí (první snímek i theme-color), návrat na Systém a živé sledování,
//     GitHub mark, bez přechodů, klávesnice, druhá karta, CSP, telefon 390, 320 px s písmem 200 %. SMOKE_ONLY=42.
//  43. Akordy v této písni (tools/smoke-chords-hidden.js): přepínač v panelu Píseň (fokus, Zobrazit akordy jen
//     u zapnuté písně), Psaní / Čtení / Oblíbené / TXT bez akordů, Zpět, obnovení a odkaz, Alt+Shift+K ve
//     schované písni, zápis akordu akordy zapne (jeden toast, jedno Zpět), zpěvník; 1280 i 390. SMOKE_ONLY=43.
//  44. Rozepsaný text nezmizí (tools/smoke-unsaved.js): jiná karta smaže píseň, do které se píše → kopie
//     „(souběžná úprava)“, lišta s větou o kopii a Otevřít, bez rozepsané změny bez kopie; plné úložiště (podvržený setItem):
//     změna z jiné karty text nepřepíše, po uvolnění místa kopie; plné úložiště + nová nezapsaná píseň + Odpojit a smazat → žádná píseň v úložišti. SMOKE_ONLY=44.
//  45. Sdílet nevydá starou verzi (tools/smoke-share-fresh.js): stará karta, dialog otevřený před změnou (obnova na místě,
//     pojistka při klepnutí), dávka úprav, Načíst změny, souběh (výběr verze), plné úložiště, druhé zařízení. SMOKE_ONLY=45.
//  46. Soubor z lišty plného úložiště (tools/smoke-quota-file.js): plné úložiště × změna v jiné kartě i synchronizace z jiného zařízení v obou pořadích
//     (lišta o plném úložišti zůstane), věta o jiné verzi v souboru, smazaná píseň, Sdílet při visící liště, úprava během zápisu. SMOKE_ONLY=46.
//  47. Sdílet: QR kód a soubor (tools/smoke-share-qr.js): řádek Další způsoby sdílení, QR za rozbalením (kód = odkaz v poli, celé pixely
//     na modul, černá na bílé i v tmavém), obnova kódu za otevřeného dialogu a přechod přes hranici QR, nad 8 000 znaků, Stáhnout / Poslat
//     soubor… (zpráva v dialogu, AbortError, jiná chyba → stažení), pojistka souboru; 1280 a 390 světlý i tmavý. SMOKE_ONLY=47.
//  48. Synchronizace a přepnutí při plném úložišti (tools/smoke-sync-quota.js): synchronizace smaže, uloží jako kopii nebo spojí otevřenou
//     píseň s rozepsaným textem (karta zůstane, soubor, po uvolnění místa kopie), přepnutí na jinou, nová píseň, Zpět a změněná adresa
//     se odmítnou; samotná změna pohledu odchod nebrzdí; smazání během čekajícího zápisu bez plného úložiště. SMOKE_ONLY=48.
// Screenshoty: SMOKE_SHOTS=<složka>. Při výjimce uloží screenshot a log každé otevřené stránky do
// <SMOKE_SHOTS nebo smoke-out>/fail-<čas>/ a vypíše poslední kontrolu a stack.
// Spuštění: npm run smoke  (na atlasu radši `nice -n 19 npm run smoke`).
// Dva smoke na jednom stroji neběží souběžně: druhý vypíše „čekám na jiný smoke…“ a počká (i se SMOKE_ONLY).
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { acquire: acquireLock } = require('./smoke-lock.js');
// Název ukázkové písně (src/demo.js, sekce 17).
const DEMO_TITLE = 'Marešův Blues';

const root = path.join(__dirname, '..');
const shotsDir = process.env.SMOKE_SHOTS || '';
/** Screenshot do SMOKE_SHOTS (jen když je nastavené). */
async function shot(page, name) {
  if (!shotsDir) return;
  fs.mkdirSync(shotsDir, { recursive: true });
  await page.screenshot({ path: path.join(shotsDir, name + '.png') });
}
const fileUrl = pathToFileURL(path.join(root, 'index.html')).href;

let failures = 0;
let passed = 0;
/** Poslední kontrola (číslo a název) – při výjimce říká, kde smoke byl. */
let lastCheck = '(žádná kontrola ještě neproběhla)';
/** Řádek smoke.js, odkud se volá funkce, která tohle volá. */
function callerLine() {
  const lines = (new Error().stack || '').split('\n').slice(1);
  const own = lines.filter((l) => l.includes(__filename));
  return (own[2] || own[own.length - 1] || '').trim().replace(/^at\s+/, '');
}
/** Nové ID písně: UUID v4 jako 32 hex znaků (docs/url-format.md kap. 2). */
const UUID_RE = /^[0-9a-f]{12}4[0-9a-f]{3}[89ab][0-9a-f]{15}$/;

/** @param {string} name @param {boolean} ok @param {string} [detail] */
function check(name, ok, detail = '') {
  if (ok) passed++;
  else failures++;
  lastCheck = `#${passed + failures} „${name}“ (${ok ? 'prošla' : 'SELHALA'})`;
  console.log(`${ok ? '✔' : '✖'} ${name}${detail ? ' – ' + String(detail).replace(/\n/g, ' ⏎ ') : ''}`);
  if (!ok) console.log(`    kontrola #${passed + failures} v ${callerLine()}`);
}

/** Otevřené stránky s logem konzole (pro screenshot a log při výjimce). */
/** @type {{ page: import('playwright-core').Page, name: string, log: string[] }[]} */
const pages = [];
/** Výstupní adresář diagnostiky: SMOKE_SHOTS, jinak smoke-out/ v repu (gitignored). */
const outDir = shotsDir || path.join(root, 'smoke-out');

/** Při výjimce: krok, stack, screenshot a log každé otevřené stránky do outDir/fail-<čas>/. @param {unknown} e */
async function dumpFailure(e) {
  console.error(`\n✖ VÝJIMKA po kontrole ${lastCheck}`);
  console.error(e instanceof Error ? e.stack : String(e));
  const dir = path.join(outDir, 'fail-' + new Date().toISOString().replace(/[:.]/g, '-'));
  try {
    fs.mkdirSync(dir, { recursive: true });
    const summary = [`výjimka po kontrole ${lastCheck}`, '', e instanceof Error ? String(e.stack) : String(e), ''];
    for (const [i, p] of pages.entries()) {
      if (p.page.isClosed()) continue;
      const base = `${String(i).padStart(2, '0')}-${p.name}`;
      try {
        await p.page.screenshot({ path: path.join(dir, base + '.png'), timeout: 5000 });
      } catch (err) {
        p.log.push('screenshot selhal: ' + String(err));
      }
      let state = '';
      try {
        state = await p.page.evaluate(`(() => { try { const s = lyriconDebug.song(); return JSON.stringify({ url: location.href.slice(0, 200), active: document.activeElement && document.activeElement.outerHTML.slice(0, 300), lines: s.p.map((x) => x.r), title: s.t }); } catch (e) { return 'stav nedostupný: ' + e; } })()`);
      } catch (err) {
        state = 'stav nedostupný: ' + String(err);
      }
      fs.writeFileSync(path.join(dir, base + '.log'), [p.page.url().slice(0, 300), state, '', ...p.log].join('\n'));
      summary.push(`${base}: ${p.page.url().slice(0, 120)}`);
    }
    fs.writeFileSync(path.join(dir, 'vyjimka.txt'), summary.join('\n'));
    console.error(`diagnostika (screenshoty, logy stránek): ${dir}`);
  } catch (err) {
    console.error('diagnostiku se nepodařilo uložit: ' + String(err));
  }
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.webp': 'image/webp', '.ico': 'image/x-icon',
};

/**
 * Soubor složky `base` (repo nebo vyrobený dist/) pro statický server, nebo null: nic mimo kořen
 * (ani přes `..`, ani přes symlink ven), žádné skryté soubory a složky (.git) a žádné složky.
 * @param {string} rel @param {string} [base]
 */
function inRoot(rel, base = root) {
  const realRoot = fs.realpathSync(base);
  if (rel.includes('\0') || rel.split(/[\\/]/).some((part) => part.startsWith('.'))) return null;
  const file = path.join(realRoot, rel);
  if (!file.startsWith(realRoot + path.sep)) return null;
  let real;
  try {
    real = fs.realpathSync(file);
  } catch {
    return null;
  }
  if (!real.startsWith(realRoot + path.sep) || !fs.statSync(real).isFile()) return null;
  return real;
}

/** Statický server: repo (nebo `base`) dostupné pod /sub/dir/. @param {string} [base] */
function serve(base = root) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://x');
    if (!url.pathname.startsWith('/sub/dir/')) {
      res.writeHead(404).end();
      return;
    }
    let rel = '';
    try {
      rel = decodeURIComponent(url.pathname.slice('/sub/dir/'.length)) || 'index.html';
    } catch {
      res.writeHead(404).end();
      return;
    }
    const file = inRoot(rel, base);
    if (!file) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

/** Nová stránka s hlídáním chyb (konzole, výjimky, CSP). */
async function open(context, url) {
  const page = await context.newPage();
  const errors = [];
  /** @type {string[]} */
  const log = [];
  pages.push({ page, name: (new URL(url).hash.slice(1, 12) || 'stranka').replace(/[^\w.-]/g, '_'), log });
  const t0 = Date.now();
  page.on('console', (m) => {
    log.push(`${Date.now() - t0} ms [${m.type()}] ${m.text()}`);
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => {
    log.push(`${Date.now() - t0} ms [pageerror] ${e.stack || e}`);
    errors.push(String(e));
  });
  await page.goto(url);
  await page.waitForSelector('html[data-ready="1"]', { timeout: 10000 });
  return { page, errors };
}

/** Stav písně v stránce bez času změny, štítku z odkazu a UI stavu (pro porovnání obsahu). */
function content(page) {
  return page.evaluate('(() => { const s = lyriconDebug.song(); return LC.canon.contentKey(s) + "|" + s.t; })()');
}

async function typeLine(page, text) {
  await page.keyboard.type(text);
}

/**
 * Nová prázdná píseň z nabídky. Otevírá se asynchronně (newSong počká na uložení staré), proto
 * počkat na novou píseň s jedním prázdným řádkem a fokusem v něm – jinak se trefí řádky té staré.
 */
async function openBlank(page) {
  const prev = await page.evaluate('lyriconDebug.song().id');
  await page.click('.new-song');
  await page.click('.menu button:has-text("Prázdná")');
  await waitFor(page, `(() => { const s = lyriconDebug.song(); const a = document.activeElement;
    return s.id !== ${JSON.stringify(prev)} && s.p.length === 1 && LC.model.lineOrder(s).length === 1 &&
      document.querySelectorAll('#editor .line').length === 1 && !!a && a.matches('#editor .line .text') && a.value === ''; })()`);
}

/** Texty používaných variant po částech. */
function mainTexts(page) {
  return page.evaluate('(() => { const s = lyriconDebug.song(); return s.p.map((p) => p.r.map((l) => s.a[s.r[l].m].x)); })()');
}

/** Řádky písně v pořadí (bez stránky). */
function M_lines(song) {
  return song.p.flatMap((p) => p.r);
}

/** Text všech řádků písně (bez stránky). */
function LC_text(song) {
  return song.p.map((p) => p.r.map((l) => song.a[song.r[l].m].x).join('\n')).join('\n\n');
}

/** Vložení ze schránky (paste událost s text/plain) do prvku. */
async function paste(page, selector, text) {
  await page.focus(selector);
  await page.evaluate(([sel, t]) => {
    const dt = new DataTransfer();
    dt.setData('text/plain', t);
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, [selector, text]);
}

/** Kontrastní poměr dvou barev „rgb(r, g, b)“ (WCAG). */
function contrast(fg, bg) {
  const lum = (c) => {
    const [r, g, b] = c.match(/\d+(\.\d+)?/g).slice(0, 3).map((x) => {
      const v = Number(x) / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [hi, lo] = [lum(fg), lum(bg)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Čeká, až výraz ve stránce platí (waitForFunction s řetězcem CSP stránky zakáže). */
async function waitFor(page, expr, timeout = 10000) {
  const end = Date.now() + timeout;
  for (;;) {
    if (await page.evaluate(expr)) return;
    if (Date.now() > end) throw new Error('waitFor: ' + expr);
    await page.waitForTimeout(50);
  }
}

async function flushedUrl(page) {
  await page.evaluate('lyriconDebug.flush()');
  return page.url();
}

/** Všechny klíče a hodnoty localStorage + zda se každá hodnota dekóduje jako odkaz lyricon. */
function storageReport(page) {
  return page.evaluate(`(async () => {
    const out = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      const v = localStorage.getItem(k);
      let ok = false;
      try {
        if (k === 'lyricon:sign') ok = /^(file|https?):[^#]*#podpis=/.test(v);
        else { await LC.codec.decode(v); ok = /^(file|https?):/.test(v); }
      } catch (e) {}
      out.push({ k, ok });
    }
    return out;
  })()`);
}

async function main() {
  // Jiný smoke na stejném stroji (i z jiného klonu) by tento rušil: počkat, až skončí (tools/smoke-lock.js).
  const releaseLock = await acquireLock();
  const browser = await chromium.launch();
  const server = await serve();
  const port = server.address().port;
  try {
    // SMOKE_ONLY=19/20/21: jen ta sekce, ostatní se přeskočí, ale souhrn a exit kód platí.
    const only = { 19: './smoke-github.js', 20: './smoke-ai.js', 21: './smoke-tags.js', 22: './smoke-sync.js', 23: './smoke-login.js', 24: './smoke-design.js', 25: './smoke-brand.js', 26: './smoke-line-more.js', 27: './smoke-merge.js', 28: './smoke-backup-share.js', 29: './smoke-stress.js', 30: './smoke-drive.js', 31: './smoke-combo-scroll.js', 32: './smoke-votes.js', 33: './smoke-bottom-room.js', 34: './smoke-chords.js', 35: './smoke-setlist.js', 36: './smoke-songbook.js', 38: './smoke-song-panel.js', 39: './smoke-chord-pos.js', 40: './smoke-blank-line.js', 41: './smoke-band.js', 42: './smoke-theme.js', 43: './smoke-chords-hidden.js', 44: './smoke-unsaved.js', 45: './smoke-share-fresh.js', 46: './smoke-quota-file.js', 47: './smoke-share-qr.js', 48: './smoke-sync-quota.js' }[process.env.SMOKE_ONLY || ''];
    sections: {
    if (only) {
      await require(only)({ browser, port, fileUrl, check, open, shot, waitFor, typeLine });
      break sections;
    }
    // ---------- 0. statický server nic mimo repo neobslouží ----------
    {
      const os = require('node:os');
      const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'lyricon-out-'));
      fs.writeFileSync(path.join(outside, 'tajne.txt'), 'mimo repo');
      fs.mkdirSync(path.join(root, 'smoke-out'), { recursive: true });
      const link = path.join(root, 'smoke-out', 'ven-' + process.pid);
      fs.symlinkSync(outside, link);
      const get = async (p) => (await fetch(`http://127.0.0.1:${port}/sub/dir/${p}`)).status;
      try {
        const res = {
          index: await get('index.html'),
          dots: await get('%2e%2e/%2e%2e/%2e%2e/etc/passwd'),
          slash: await get('..%2f..%2fpackage.json'),
          git: await get('.git/config'),
          link: await get(`smoke-out/ven-${process.pid}/tajne.txt`),
          dir: await get('src'),
          bad: await get('%E0%A4%A'),
        };
        check('statický server: index ano; .., skryté soubory (.git), symlink ven z repa, složka ani vadná adresa ne',
          res.index === 200 && ['dots', 'slash', 'git', 'link', 'dir', 'bad'].every((k) => res[k] === 404), JSON.stringify(res));
      } finally {
        fs.unlinkSync(link);
        fs.rmSync(outside, { recursive: true, force: true });
      }
    }
    // ---------- 1. file:// ----------
    const ctxA = await browser.newContext();
    const { page: a, errors: errA } = await open(ctxA, fileUrl);
    await a.waitForSelector('.line .text');
    await typeLine(a, 'Na nádraží svítí lampa,');
    await a.keyboard.press('Enter');
    await typeLine(a, 'vlak už dávno odjel „pryč“');
    await a.keyboard.press('Control+Enter'); // nová varianta druhého řádku
    await a.keyboard.press('Control+A');
    await typeLine(a, 'v kapse nosím starý klíč');
    await a.click('.variant:nth-of-type(1) .heart');
    await a.fill('#title', 'Noční vlak');
    const urlA1 = await flushedUrl(a);
    check('file:// načtení bez chyb konzole a CSP', errA.length === 0, errA.join(' | '));
    check('stav je v adrese (#lc1.z.)', /#lc1\.z\./.test(urlA1), urlA1.slice(0, 80) + '…');
    // „Ukládám…“ až po ~1 s: po jednom písmenu ještě ne, po uložení „Uloženo“.
    await a.focus('#title');
    await a.keyboard.type('!');
    const st1 = await a.textContent('#status');
    await a.keyboard.press('Backspace');
    await a.evaluate('lyriconDebug.flush()');
    check('„Ukládám…“ nebliká při každém písmenu, po uložení „Uloženo“', st1 !== 'Ukládám…' && (await a.textContent('#status')) === 'Uloženo', st1);
    const sq = await a.evaluate(`getComputedStyle(document.querySelector('.line:not(.multi) .count'), '::before').content`);
    check('řádek s jednou variantou: v okraji žádný čtvereček', sq === 'none' || sq === 'normal', sq);
    const s1 = await a.evaluate('lyriconDebug.song()');
    check('nová píseň: id je UUID v4 (32 hex znaků)', UUID_RE.test(s1.id), s1.id);
    const l2 = s1.p[0].r[1];
    if (process.env.SMOKE_DEBUG) console.log(JSON.stringify(s1));
    check('dva řádky, druhý se 2 variantami, hlavní beze změny, srdíčko u první',
      s1.p[0].r.length === 2 && s1.r[l2].v.length === 2 && s1.a[s1.r[l2].m].x === 'vlak už dávno odjel „pryč“' && s1.a[s1.r[l2].v[0]].h === 1 && !s1.a[s1.r[l2].v[1]].h,
      JSON.stringify(s1.r[l2]));
    const rep = await storageReport(a);
    check('localStorage: jen klíče lyricon:* s hodnotami URL, které se dekódují',
      rep.length === 2 && rep.every((x) => x.k.startsWith('lyricon:') && x.ok), JSON.stringify(rep));
    const before = await content(a);
    const histLen = await a.evaluate('history.length');
    await a.click(`[data-line="${s1.p[0].r[0]}"] .text`);
    await a.keyboard.press('End');
    for (let i = 0; i < 20; i++) await a.keyboard.type('x');
    await flushedUrl(a);
    check('psaní neplní historii prohlížeče', (await a.evaluate('history.length')) === histLen);
    await a.click('#undo');
    await flushedUrl(a);
    check('Zpět vrátí 20 znaků jedním krokem', (await content(a)) === before);
    await a.reload();
    await a.waitForSelector('html[data-ready="1"]');
    check('po reloadu stejný stav', (await content(a)) === before);
    // Otevření bez fragmentu → poslední píseň.
    const { page: a2 } = await open(ctxA, fileUrl);
    check('index.html bez fragmentu otevře poslední píseň', (await content(a2)) === before);
    await a2.close();

    // ---------- 2. podadresář přes http ----------
    const ctxB = await browser.newContext();
    const { page: b, errors: errB } = await open(ctxB, `http://127.0.0.1:${port}/sub/dir/`);
    await b.waitForSelector('.line .text');
    await typeLine(b, 'píseň z podadresáře');
    const urlB = await flushedUrl(b);
    check('podadresář /sub/dir/: načtení bez chyb', errB.length === 0, errB.join(' | '));
    check('podadresář: adresa zůstává v /sub/dir/', urlB.startsWith(`http://127.0.0.1:${port}/sub/dir/#lc1.`), urlB.slice(0, 60));
    await b.reload();
    await b.waitForSelector('html[data-ready="1"]');
    check('podadresář: po reloadu stejný text', (await b.inputValue('.line .text')) === 'píseň z podadresáře');
    await ctxB.close();

    // ---------- 3. odkaz v prázdném profilu ----------
    const oldUrl = await flushedUrl(a);
    const ctxC = await browser.newContext();
    const { page: c, errors: errC } = await open(ctxC, oldUrl);
    check('prázdný profil: stejný stav z odkazu', (await content(c)) === before);
    check('prázdný profil: hláška „otevřena z odkazu“', /otevřena z odkazu/.test(await c.textContent('#notice')));
    check('prázdný profil: píseň má štítek z odkazu (f=1) a stejné id',
      await c.evaluate(`(() => { const s = lyriconDebug.song(); return s.f === 1 && s.id === ${JSON.stringify(s1.id)}; })()`));
    // Spoluautor přidá variantu prvního řádku.
    await c.click(`[data-line="${s1.p[0].r[0]}"] .text`);
    await c.click('.add-variant');
    await c.keyboard.press('Control+A');
    await typeLine(c, 'Na peróně bliká lampa,');
    const newUrl = await flushedUrl(c);
    check('prázdný profil: bez chyb', errC.length === 0, errC.join(' | '));
    check('nový odkaz se liší od starého', newUrl !== oldUrl);
    const after = await content(c);

    const ctxD = await browser.newContext();
    const { page: dOld } = await open(ctxD, oldUrl);
    const ctxE = await browser.newContext();
    const { page: dNew } = await open(ctxE, newUrl);
    check('starý odkaz dál ukazuje starý stav', (await content(dOld)) === before);
    check('nový odkaz ukazuje nový stav', (await content(dNew)) === after);
    await ctxD.close();
    await ctxE.close();

    // Vrácený odkaz v původním profilu → moje píseň s nabídkou sloučení (smoke 27), Otevřít jako
    // kopii → kopie jako dřív, původní píseň beze změny.
    // Obsah bez pohledu (ui), ne přesná URL: otevření mé písně ji smí překódovat (lc1.j → lc1.z)
    // a výběr řádku se uloží jako po otevření z knihovny.
    const origStored = (await a.evaluate(`LC.codec.decode(localStorage.getItem('lyricon:song:' + ${JSON.stringify(s1.id)})).then((d) => LC.canon.stringify({ ...d.song, ui: undefined }))`));
    const { page: a3 } = await open(ctxA, newUrl);
    check('vrácený odkaz: otevře se moje píseň s nabídkou sloučení',
      (await a3.evaluate('lyriconDebug.song().id')) === s1.id && /^Odkaz na tvoji píseň/.test(await a3.textContent('#notice')), await a3.textContent('#notice'));
    await a3.click('#notice button:has-text("Otevřít jako kopii")');
    await waitFor(a3, `lyriconDebug.song().id !== ${JSON.stringify(s1.id)}`);
    const s3 = await a3.evaluate('lyriconDebug.song()');
    check('vrácený odkaz: nová kopie (nové id, o = původní, název s příponou)',
      s3.id !== s1.id && s3.o === s1.id && s3.f === 1 && /^Noční vlak \(z odkazu \d+\. \d+\.\)$/.test(s3.t), `${s3.id} ${s3.o} ${s3.t}`);
    check('vrácený odkaz: kopie má nové UUID', UUID_RE.test(s3.id), s3.id);
    check('vrácený odkaz: hláška o kopii', /nová kopie/.test(await a3.textContent('#notice')));
    check('vrácený odkaz: původní píseň v úložišti beze změny',
      (await a3.evaluate(`LC.codec.decode(localStorage.getItem('lyricon:song:' + ${JSON.stringify(s1.id)})).then((d) => LC.canon.stringify({ ...d.song, ui: undefined }))`)) === origStored);
    await shot(a3, 'd03-kopie-z-odkazu');
    await a3.click('#notice button:has-text("Otevřít moji verzi")');
    await waitFor(a3, `lyriconDebug.song().id === ${JSON.stringify(s1.id)}`);
    check('lišta kopie: [Otevřít moji verzi] otevře původní píseň', (await content(a3)) === before);
    await a3.close();
    await ctxC.close();

    // Stará záložka ve stejné kartě (běžná navigace, ne reload) → kopie.
    const { page: bm } = await open(ctxA, oldUrl);
    await bm.click(`[data-line="${s1.p[0].r[0]}"] .text`);
    await bm.keyboard.press('End');
    await typeLine(bm, ' (opraveno)');
    await flushedUrl(bm);
    await bm.goto('about:blank');
    await bm.goto(oldUrl);
    await bm.waitForSelector('html[data-ready="1"]');
    check('stará záložka: nabídka sloučení s mou písní', /^Odkaz na tvoji píseň/.test(await bm.textContent('#notice')), await bm.textContent('#notice'));
    await bm.click('#notice button:has-text("Otevřít jako kopii")');
    await waitFor(bm, `lyriconDebug.song().id !== ${JSON.stringify(s1.id)}`);
    const bmSong = await bm.evaluate('lyriconDebug.song()');
    check('stará záložka ve stejné kartě (about:blank → stará URL): Otevřít jako kopii → kopie, ne obnova',
      bmSong.o === s1.id && bmSong.id !== s1.id && /nová kopie/.test(await bm.textContent('#notice')), `${bmSong.id} o=${bmSong.o}`);
    await bm.click('#notice .close');
    check('lišta kopie jde zavřít ×', await bm.isHidden('#notice'));
    await bm.close();

    // ---------- 4. poškozený odkaz, novější verze ----------
    const ctxF = await browser.newContext();
    for (const [frag, re, name] of [
      ['#lc1.z.H4sIAAAAAAAAA-poskozeno', /nepodařilo otevřít/, 'poškozený odkaz'],
      ['#lc9.z.H4sIAAAAAAAAA', /novější verze/, 'odkaz z novější verze'],
    ]) {
      const { page: f, errors: errF } = await open(ctxF, fileUrl + frag);
      await f.waitForSelector('.error-dialog');
      const keys = await f.evaluate('localStorage.length');
      check(`${name}: dialog s hláškou (UX 10.4), nic se nezapíše, žádná výjimka`,
        re.test(await f.textContent('.error-dialog')) && keys === 0 && errF.length === 0, `${keys} ${errF.join(' | ')}`);
      if (name === 'poškozený odkaz') {
        await shot(f, 'd04-poskozeny-odkaz');
        check('poškozený odkaz: cesta zpět do knihovny', (await f.$('.error-dialog button:has-text("Otevřít knihovnu")')) !== null);
        await f.click('.error-dialog button:has-text("Zavřít")');
        const gone = await waitFor(f, "!document.querySelector('.error-dialog')", 3000).then(() => true, () => false);
        check('chybový dialog jde zavřít, editor zůstane', gone && (await f.isVisible('.line .text')));
      }
      await f.close();
    }
    // Text z odkazu se zobrazí jako text.
    const evil = '<img src=x onerror="document.title=1">';
    // Karta a je zastaralá (píseň mezitím upravily jiné karty): reload načte uloženou verzi, jinak by CAS uložil kopii.
    await a.reload();
    await a.waitForSelector('html[data-ready="1"]');
    await a.fill('#title', evil);
    const evilUrl = await flushedUrl(a);
    const { page: g } = await open(ctxF, evilUrl);
    check('HTML z odkazu se zobrazí jako text', (await g.inputValue('#title')) === evil && (await g.$('img:not(.brand img)')) === null, `${await g.inputValue('#title')} ${await g.evaluate('document.querySelectorAll("img:not(.brand img)").length')}`);
    await ctxF.close();
    await ctxA.close();

    // ---------- 5. reload a zavření karty hned po psaní ----------
    const ctxH = await browser.newContext();
    const { page: hp, errors: errH } = await open(ctxH, fileUrl);
    await hp.waitForSelector('.line .text');
    await typeLine(hp, 'prvni');
    await hp.waitForTimeout(800); // debounce 400 ms doběhl, v adrese je „prvni“
    await typeLine(hp, 'XYZ');
    await hp.reload(); // hned, bez čekání na debounce
    await hp.waitForSelector('html[data-ready="1"]');
    const hSong = await hp.evaluate('lyriconDebug.song()');
    const hKeys = await hp.evaluate(`Object.keys(localStorage).filter((k) => k.startsWith('lyricon:song:'))`);
    check('reload hned po psaní: poslední znaky zůstanou', (await hp.inputValue('.line .text')) === 'prvniXYZ',
      await hp.inputValue('.line .text'));
    check('reload hned po psaní: žádná kopie z odkazu (1 píseň, bez f, bez hlášky)',
      hKeys.length === 1 && !hSong.f && !hSong.o && (await hp.evaluate(`document.getElementById('notice').dataset.kind === 'chord-tip' ? '' : document.getElementById('notice').textContent`)) === '', `${hKeys.join(',')} f=${hSong.f} ${await hp.textContent('#notice')}`);
    // Další úprava zapíše zase komprimovaný odkaz.
    await hp.click('.line .text');
    await hp.keyboard.press('End');
    await typeLine(hp, '!');
    check('další úprava po reloadu: adresa zase #lc1.z.', /#lc1\.z\./.test(await flushedUrl(hp)));
    // Zavření karty hned po psaní.
    await typeLine(hp, 'konec');
    await hp.close({ runBeforeUnload: true });
    const { page: hq } = await open(ctxH, fileUrl);
    const qKeys = await hq.evaluate(`Object.keys(localStorage).filter((k) => k.startsWith('lyricon:song:'))`);
    check('zavření karty hned po psaní: poslední znaky zůstanou, žádná kopie',
      (await hq.inputValue('.line .text')) === 'prvniXYZ!konec' && qKeys.length === 1, `${await hq.inputValue('.line .text')} ${qKeys.length}`);
    check('reload/zavření: bez chyb', errH.length === 0, errH.join(' | '));
    await ctxH.close();
    {
    // ---------- 6. psaní jako v editoru ----------
    const ctxK = await browser.newContext();
    const { page: k, errors: errK } = await open(ctxK, fileUrl);
    await k.waitForSelector('.line .text');
    await typeLine(k, 'Na nádraží svítí lampa');
    for (let i = 0; i < ' svítí lampa'.length; i++) await k.keyboard.press('ArrowLeft');
    await k.keyboard.press('Enter');
    check('Enter rozdělí řádek v místě kurzoru', JSON.stringify(await mainTexts(k)) === JSON.stringify([['Na nádraží', ' svítí lampa']]), JSON.stringify(await mainTexts(k)));
    check('po Enter je kurzor na začátku nového řádku', await k.evaluate('document.activeElement.selectionStart === 0 && document.activeElement.value === " svítí lampa"'));
    await k.keyboard.press('Backspace');
    check('Backspace na začátku spojí s předchozím řádkem', JSON.stringify(await mainTexts(k)) === JSON.stringify([['Na nádraží svítí lampa']]));
    check('po spojení kurzor v místě spoje', await k.evaluate('document.activeElement.selectionStart === "Na nádraží".length'));
    await k.keyboard.press('End');
    await k.keyboard.press('Enter');
    await typeLine(k, 'vlak už dávno odjel');
    await k.keyboard.press('Enter');
    await k.keyboard.press('Enter'); // prázdný řádek → nová část
    await typeLine(k, 'Pojď, ještě kousek dál');
    const kSong = await k.evaluate('lyriconDebug.song()');
    check('Enter na prázdném řádku = nová část „Sloka 2“ s kurzorem v textu',
      kSong.p.length === 2 && kSong.p[1].t === 'Sloka 2' && JSON.stringify(await mainTexts(k)) === JSON.stringify([['Na nádraží svítí lampa', 'vlak už dávno odjel'], ['Pojď, ještě kousek dál']]),
      JSON.stringify(await mainTexts(k)));
    await k.keyboard.press('Home');
    await k.keyboard.press('Backspace');
    check('Backspace na začátku části spojí části, lišta „Části spojeny.“ [Vrátit]',
      (await k.evaluate('lyriconDebug.song().p.length')) === 1 && /Části spojeny\./.test(await k.textContent('#toast')) && (await k.isVisible('#toast button:has-text("Vrátit")')));
    await k.keyboard.press('Control+z');
    check('Zpět vrátí rozdělení na části', (await k.evaluate('lyriconDebug.song().p.length')) === 2);
    // Ctrl+Enter + Esc: nezměněná nová varianta zmizí, Znovu ji nevrátí.
    const l2 = kSong.p[0].r[1];
    await k.click(`[data-line="${l2}"] .text`);
    await k.keyboard.press('Control+Enter');
    const afterAdd = await k.evaluate(`lyriconDebug.song().r[${JSON.stringify(l2)}].v.length`);
    await k.keyboard.press('Escape');
    const afterEsc = await k.evaluate(`lyriconDebug.song().r[${JSON.stringify(l2)}].v.length`);
    check('nezměněná nová varianta se po Esc smaže (a nejde Znovu)', afterAdd === 2 && afterEsc === 1 && (await k.isDisabled('#redo')), `${afterAdd} → ${afterEsc}`);
    check('po Esc je kurzor zpátky v řádku', await k.evaluate(`document.activeElement.dataset.focus === 'line:${l2}'`));
    await k.keyboard.press('Control+Enter');
    await k.keyboard.press('Control+a');
    await k.keyboard.press('Delete');
    await k.click(`[data-line="${kSong.p[0].r[0]}"] .text`); // odchod z prázdné varianty
    await k.waitForTimeout(50);
    check('prázdná nová varianta se po odchodu smaže', (await k.evaluate(`lyriconDebug.song().r[${JSON.stringify(l2)}].v.length`)) === 1);
    await k.click(`[data-line="${l2}"] .text`);
    await k.keyboard.press('Control+Enter');
    await k.keyboard.press('Control+a');
    await typeLine(k, 'v kapse nosím starý klíč');
    await k.keyboard.press('Escape');
    check('změněná nová varianta zůstane, používaná se nemění',
      await k.evaluate(`(() => { const s = lyriconDebug.song(); const l = s.r[${JSON.stringify(l2)}]; return l.v.length === 2 && s.a[l.m].x === 'vlak už dávno odjel'; })()`));
    await k.keyboard.press('Alt+ArrowDown');
    check('Alt+↓ přepne používanou variantu, upozornění „Varianta 2 ze 2“',
      (await k.inputValue(`[data-line="${l2}"] .text`)) === 'v kapse nosím starý klíč' && /Varianta 2 ze 2/.test(await k.textContent(`[data-line="${l2}"]`)));
    check('popisek pro čtečku „Používám, varianta 1 ze 2“',
      (await k.evaluate(`[...document.querySelectorAll('#panel input[type="radio"]')].map((e) => e.getAttribute('aria-label')).join('|')`)) === 'Používám, varianta 1 ze 2|Používám, varianta 2 ze 2');
    await k.keyboard.press('Alt+ArrowUp');
    check('Alt+↑ přepne zpět', (await k.inputValue(`[data-line="${l2}"] .text`)) === 'vlak už dávno odjel');
    await k.keyboard.press('Alt+l');
    check('Alt+L srdíčko používané varianty (plné zlaté srdíčko, SVG ikona)', !!(await k.$(`[data-line="${l2}"] .mark svg.ico-heartf`)));
    await shot(k, 'd01-psani-varianty');
    // Smazání varianty a části s lištou Vrátit.
    await k.click('.variant:nth-of-type(2) .del');
    check('smazání varianty: lišta „Varianta smazána.“ [Vrátit]', /Varianta smazána\./.test(await k.textContent('#toast')));
    await k.click('#toast button:has-text("Vrátit")');
    check('Vrátit vrátí variantu', (await k.evaluate(`lyriconDebug.song().r[${JSON.stringify(l2)}].v.length`)) === 2);
    const p2 = kSong.p[1].i;
    await k.click(`[data-part="${p2}"] .part-menu`);
    await k.click('.menu button:has-text("Smazat část")');
    check('smazání části: lišta „Část smazána.“', (await k.evaluate('lyriconDebug.song().p.length')) === 1 && /Část smazána\./.test(await k.textContent('#toast')));
    await shot(k, 'd05-cast-smazana');
    await k.click('#toast button:has-text("Vrátit")');
    check('Vrátit vrátí část', (await k.evaluate('lyriconDebug.song().p.length')) === 2);
    await k.click(`[data-part="${p2}"] .part-menu`);
    await k.click('.menu button:has-text("Refrén")');
    check('menu části: název Refrén', (await k.inputValue(`[data-part="${p2}"] .part-title`)) === 'Refrén');
    // Fokus a vybraný řádek.
    await k.click(`[data-line="${l2}"] .text`);
    const look = await k.evaluate(`(() => { const el = document.activeElement; const cs = getComputedStyle(el); const row = document.querySelector('.line.selected'); return { o: cs.outlineWidth + ' ' + cs.outlineColor, bg: row ? getComputedStyle(row).backgroundColor : '' }; })()`);
    check('fokus 3px #a5761a, vybraný řádek --primary-tint', look.o === '3px rgb(165, 118, 26)' && look.bg === 'rgb(231, 234, 248)', JSON.stringify(look));
    // Smazání varianty v kombinacích: dialog se seznamem a skloňováním (krok 3 místo window.confirm).
    const l1 = kSong.p[0].r[0];
    const l3 = kSong.p[1].r[0];
    await k.evaluate(`(() => {
      lyriconDebug.act({ type: 'addCombo', lines: [${JSON.stringify(l1)}, ${JSON.stringify(l2)}] });
      lyriconDebug.act({ type: 'addCombo', lines: [${JSON.stringify(l2)}, ${JSON.stringify(l3)}] });
    })()`);
    let nativeDialog = false;
    k.once('dialog', (d) => {
      nativeDialog = true;
      void d.dismiss();
    });
    await k.click(`[data-line="${l2}"] .text`);
    await k.click('.variant.main .del');
    await k.waitForSelector('dialog.confirm-dialog[open]');
    const dlgText = await k.textContent('dialog.confirm-dialog');
    await k.click('dialog.confirm-dialog button:has-text("Zrušit")');
    check('potvrzení: dialog „je ve 2 kombinacích“, zrušení nic nesmaže, žádný window.confirm',
      /je ve 2 kombinacích:/.test(dlgText) && !nativeDialog && (await k.evaluate(`lyriconDebug.song().r[${JSON.stringify(l2)}].v.length`)) === 2, dlgText);
    check('psaní: bez chyb konzole', errK.length === 0, errK.join(' | '));
    await ctxK.close();

    // Rozložená diakritika (NFD, např. vložená z macOS): uložený text je NFC, pole se s ním srovná,
    // takže Enter rozdělí řádek tam, kde je kurzor.
    {
      const ctxN = await browser.newContext();
      const { page: np2, errors: errN } = await open(ctxN, fileUrl);
      await np2.waitForSelector('.line .text');
      const NFC1 = 'Příliš žluťoučký kůň';
      await np2.click('.line .text');
      await np2.keyboard.insertText(NFC1.normalize('NFD'));
      const st1 = await np2.evaluate(`(() => { const el = document.activeElement; return { v: el.value, s: el.selectionStart, e: el.selectionEnd }; })()`);
      check('NFD vložený do řádku: pole i uložený text jsou NFC, kurzor na konci',
        st1.v === NFC1 && st1.s === NFC1.length && st1.e === NFC1.length && JSON.stringify(await mainTexts(np2)) === JSON.stringify([[NFC1]]), JSON.stringify(st1));
      await np2.keyboard.press('Home');
      for (let i = 0; i < 'Příliš'.length; i++) await np2.keyboard.press('ArrowRight');
      await np2.keyboard.press('Enter');
      check('NFD + Enter za „Příliš“ rozdělí řádek v místě kurzoru',
        JSON.stringify(await mainTexts(np2)) === JSON.stringify([['Příliš', ' žluťoučký kůň']]), JSON.stringify(await mainTexts(np2)));
      // Výběr + Enter: vybrané „žluťoučký“ zmizí, řádek se rozdělí na jeho místě.
      await np2.keyboard.press('End');
      await np2.keyboard.press('Enter');
      await np2.keyboard.insertText(NFC1.normalize('NFD'));
      await np2.keyboard.press('Home');
      for (let i = 0; i < 'Příliš '.length; i++) await np2.keyboard.press('ArrowRight');
      for (let i = 0; i < 'žluťoučký'.length; i++) await np2.keyboard.press('Shift+ArrowRight');
      await np2.keyboard.press('Enter');
      check('NFD + výběr + Enter: výběr zmizí, řádek se rozdělí na jeho místě',
        JSON.stringify(await mainTexts(np2)) === JSON.stringify([['Příliš', ' žluťoučký kůň', 'Příliš ', ' kůň']]), JSON.stringify(await mainTexts(np2)));
      // Karta varianty: stejné srovnání pole s uloženým textem (nová varianta začíná kopií „ kůň“).
      await np2.keyboard.press('Control+Enter');
      await np2.keyboard.insertText('Kůň úpí'.normalize('NFD'));
      const st2 = await np2.evaluate(`(() => { const el = document.activeElement; return { f: el.dataset.focus || '', v: el.value, s: el.selectionStart }; })()`);
      check('NFD v kartě varianty: pole NFC, kurzor na konci', st2.f.startsWith('variant:') && st2.v === ' kůňKůň úpí' && st2.s === 11, JSON.stringify(st2));
      check('NFD: bez chyb konzole', errN.length === 0, errN.join(' | '));
      await ctxN.close();
    }

    // ---------- 7. vložení textu ----------
    const ctxP = await browser.newContext();
    const { page: pp, errors: errP } = await open(ctxP, fileUrl);
    await pp.waitForSelector('.line .text');
    const pasted = 'Refrén:\nPojď, ještě „kousek“ dál\nnež se rozední\n\nKufr plný starých map\na já nevím, kam mám jít\n’tady‘ končí cesta';
    await paste(pp, '.line .text', pasted);
    check('vložení textu: části a řádky, názvy z „Refrén:“, uvozovky beze změny',
      JSON.stringify(await mainTexts(pp)) === JSON.stringify([['Pojď, ještě „kousek“ dál', 'než se rozední'], ['Kufr plný starých map', 'a já nevím, kam mám jít', '’tady‘ končí cesta']]) &&
      JSON.stringify(await pp.evaluate('lyriconDebug.song().p.map((p) => p.t)')) === JSON.stringify(['Refrén', 'Sloka 1']),
      JSON.stringify(await mainTexts(pp)));
    check('vložení textu: lišta „Vloženo 5 řádků ve 2 částech.“', /Vloženo 5 řádků ve 2 částech\./.test(await pp.textContent('#toast')), await pp.textContent('#toast'));
    await shot(pp, 'd02-vlozeny-text');
    await pp.click('#toast button:has-text("Vložit jako jeden řádek")');
    check('[Vložit jako jeden řádek]', (await pp.evaluate('lyriconDebug.song().p.length')) === 1 && (await pp.inputValue('.line .text')).startsWith('Pojď, ještě „kousek“ dál než se'));
    await pp.keyboard.press('Control+z');
    // Víc řádků bez názvů doprostřed části: za aktuální řádek.
    await pp.fill('.line .text', 'první');
    await paste(pp, '.line .text', 'druhý\ntřetí');
    check('vložení řádků bez názvů jde za aktuální řádek', JSON.stringify(await mainTexts(pp)) === JSON.stringify([['první', 'druhý', 'třetí']]), JSON.stringify(await mainTexts(pp)));
    // Nová píseň → Vložit text.
    await pp.click('.new-song');
    await pp.click('.menu button:has-text("Vložit text")');
    await pp.fill('.paste-area', '[Sloka]\nprvní verš\n\nR:\npojď dál\n\nMezihra');
    await shot(pp, 'd06-vlozit-text-dialog');
    await pp.click('.dialog button:has-text("Vytvořit píseň")');
    await waitFor(pp, 'lyriconDebug.song().p.length === 3');
    check('Nová píseň → Vložit text: nová píseň s částmi (samotný název = část s prázdným řádkem), v knihovně obě',
      JSON.stringify(await pp.evaluate('lyriconDebug.song().p.map((p) => p.t + ":" + p.r.length)')) === JSON.stringify(['Sloka:1', 'Refrén:1', 'Mezihra:1']) && (await pp.evaluate('lyriconDebug.library().length')) === 2);
    check('vložení: bez chyb konzole', errP.length === 0, errP.join(' | '));
    await ctxP.close();

    // ---------- 8. knihovna ----------
    const ctxL = await browser.newContext();
    const { page: lp, errors: errL } = await open(ctxL, fileUrl);
    await lp.waitForSelector('.line .text');
    check('nová píseň je v knihovně až po prvním znaku', (await lp.$$('.songs .song')).length === 0);
    await typeLine(lp, 'první píseň');
    await lp.fill('#title', 'Noční vlak');
    await lp.evaluate('lyriconDebug.flush()');
    const idA = await lp.evaluate('lyriconDebug.song().id');
    await openBlank(lp);
    await typeLine(lp, 'druhá píseň');
    await lp.fill('#title', 'Zimní');
    await lp.evaluate('lyriconDebug.flush()');
    const idB = await lp.evaluate('lyriconDebug.song().id');
    check('knihovna: dvě písně, nejnovější nahoře, „dnes hh:mm“',
      JSON.stringify(await lp.$$eval('.songs .song-title', (els) => els.map((e) => e.textContent))) === JSON.stringify(['Zimní', 'Noční vlak']) &&
      /^dnes \d{1,2}:\d\d/.test(await lp.textContent('.songs .song-meta')));
    await lp.click(`[data-song="${idA}"] .song-open`);
    await waitFor(lp, `lyriconDebug.song().id === ${JSON.stringify(idA)}`);
    check('otevřít z knihovny', (await lp.inputValue('.line .text')) === 'první píseň');
    await lp.goBack();
    await waitFor(lp, `lyriconDebug.song().id === ${JSON.stringify(idB)}`);
    check('Zpět v prohlížeči vrátí předchozí píseň bez kopie',
      (await lp.inputValue('.line .text')) === 'druhá píseň' && (await lp.evaluate('lyriconDebug.library().length')) === 2 && !(await lp.evaluate('lyriconDebug.song().o')));
    // Přejmenovat (jiná než otevřená píseň).
    await lp.click(`[data-song="${idA}"] .song-menu`);
    await lp.click('.menu button:has-text("Přejmenovat")');
    await lp.fill('.rename', 'Noční vlak 2');
    await lp.keyboard.press('Enter');
    await waitFor(lp, `document.querySelector('[data-song="${idA}"] .song-title')?.textContent === 'Noční vlak 2'`);
    check('přejmenovat v knihovně', (await lp.evaluate(`LC.codec.decode(localStorage.getItem('lyricon:song:${idA}')).then((r) => r.song.t)`)) === 'Noční vlak 2');
    await shot(lp, 'd07-knihovna');
    // Smazat otevřenou píseň + Vrátit.
    await lp.click(`[data-song="${idB}"] .song-menu`);
    await lp.click('.menu button:has-text("Smazat")');
    await waitFor(lp, `lyriconDebug.song().id === ${JSON.stringify(idA)}`);
    check('smazat otevřenou píseň: otevře se další, lišta s Vrátit',
      (await lp.evaluate(`localStorage.getItem('lyricon:song:${idB}')`)) === null && /Píseň „Zimní“ smazána\./.test(await lp.textContent('#toast')));
    await lp.click('#toast button:has-text("Vrátit")');
    await waitFor(lp, `lyriconDebug.song().id === ${JSON.stringify(idB)}`);
    check('Vrátit vrátí smazanou píseň', (await lp.evaluate('lyriconDebug.library().length')) === 2);
    await lp.reload();
    await lp.waitForSelector('html[data-ready="1"]');
    const repL = await storageReport(lp);
    check('po reloadu obě písně v knihovně, v localStorage jen URL',
      (await lp.$$('.songs .song')).length === 2 && repL.length === 3 && repL.every((x) => x.k.startsWith('lyricon:') && x.ok), JSON.stringify(repL));
    const hl = await lp.evaluate('history.length');
    for (let i = 0; i < 50; i++) await lp.keyboard.type('x');
    await lp.evaluate('lyriconDebug.flush()');
    check('50 úprav neplní historii prohlížeče', (await lp.evaluate('history.length')) === hl);
    check('knihovna: bez chyb konzole', errL.length === 0, errL.join(' | '));
    await ctxL.close();

    // ---------- 8b. napsat a hned Zpět / vložený odkaz během debounce ----------
    {
      const ctxR = await browser.newContext();
      const { page: rp, errors: errR } = await open(ctxR, fileUrl);
      await rp.waitForSelector('.line .text');
      const songOf = (url) => rp.evaluate(`LC.codec.decode(${JSON.stringify(url)}).then((r) => ({ id: r.song.id, x: r.song.a[r.song.r[r.song.p[0].r[0]].m].x }))`);
      const stored = (id) => rp.evaluate(`LC.codec.decode(localStorage.getItem('lyricon:song:${id}')).then((r) => r.song.a[r.song.r[r.song.p[0].r[0]].m].x)`);
      const newBlank = () => openBlank(rp);
      await typeLine(rp, 'píseň A');
      await rp.evaluate('lyriconDebug.flush()');
      const idA = await rp.evaluate('lyriconDebug.song().id');
      await newBlank();
      await typeLine(rp, 'píseň B');
      await rp.evaluate('lyriconDebug.flush()');
      const idB = await rp.evaluate('lyriconDebug.song().id');
      // B → A, napsat a do 400 ms Zpět.
      await rp.click(`[data-song="${idA}"] .song-open`);
      await waitFor(rp, `lyriconDebug.song().id === ${JSON.stringify(idA)}`);
      // Otevření z knihovny přepne id písně dřív, než ji vykreslí a dá kurzor na začátek 1. řádku;
      // bez čekání se psalo do starého řádku nebo na začátek (občas i na 800bc75).
      await waitFor(rp, 'document.activeElement && document.activeElement.matches(".line .text") && document.activeElement.value === LC.model.mainText(lyriconDebug.song(), LC.model.lineOrder(lyriconDebug.song())[0])');
      await rp.focus('.line .text');
      await rp.keyboard.press('End');
      await typeLine(rp, ' ZZZ');
      await rp.goBack();
      await waitFor(rp, `lyriconDebug.song().id === ${JSON.stringify(idB)}`);
      await rp.waitForTimeout(600);
      let at = await songOf(rp.url());
      check('napsat a hned Zpět: otevře se B, záznam historie B nese fragment B',
        at.id === idB && at.x === 'píseň B' && (await rp.inputValue('.line .text')) === 'píseň B', JSON.stringify(at));
      check('napsat a hned Zpět: poslední znaky A jsou uložené v knihovně', (await stored(idA)) === 'píseň A ZZZ', await stored(idA));
      await rp.goForward();
      await waitFor(rp, `lyriconDebug.song().id === ${JSON.stringify(idA)}`);
      check('Vpřed: A i s poslední úpravou, bez kopie', (await rp.inputValue('.line .text')) === 'píseň A ZZZ' && (await rp.evaluate('lyriconDebug.library().length')) === 2);
      await rp.goBack();
      await waitFor(rp, `lyriconDebug.song().id === ${JSON.stringify(idB)}`);
      check('na B jde znovu Zpět/Vpřed', (await songOf(rp.url())).id === idB);
      // Prázdná nová píseň → A, napsat a hned Zpět na záznam bez #lc.
      await newBlank();
      const blankUrl = rp.url();
      await rp.click(`[data-song="${idA}"] .song-open`);
      await waitFor(rp, `lyriconDebug.song().id === ${JSON.stringify(idA)}`);
      // Otevření z knihovny přepne id písně dřív, než ji vykreslí a dá kurzor na začátek 1. řádku;
      // bez čekání se psalo do starého řádku nebo na začátek (občas i na 800bc75).
      await waitFor(rp, 'document.activeElement && document.activeElement.matches(".line .text") && document.activeElement.value === LC.model.mainText(lyriconDebug.song(), LC.model.lineOrder(lyriconDebug.song())[0])');
      await rp.focus('.line .text');
      await rp.keyboard.press('End');
      await typeLine(rp, ' YY');
      await rp.goBack();
      await rp.waitForTimeout(600);
      check('Zpět na prázdnou novou píseň: adresa zůstane bez #lc, editor prázdný',
        rp.url() === blankUrl && !rp.url().includes('#') && (await rp.inputValue('.line .text')) === '', rp.url().slice(-40));
      check('Zpět na prázdnou novou píseň: úprava A uložená', (await stored(idA)) === 'píseň A ZZZ YY', await stored(idA));
      // Ručně vložený odkaz během debounce.
      await rp.click(`[data-song="${idA}"] .song-open`);
      await waitFor(rp, `lyriconDebug.song().id === ${JSON.stringify(idA)}`);
      const fragB = await rp.evaluate(`LC.codec.extractFragment(localStorage.getItem('lyricon:song:${idB}'))`);
      // Otevření z knihovny přepne id písně dřív, než ji vykreslí a dá kurzor na začátek 1. řádku;
      // bez čekání se psalo do starého řádku nebo na začátek (občas i na 800bc75).
      await waitFor(rp, 'document.activeElement && document.activeElement.matches(".line .text") && document.activeElement.value === LC.model.mainText(lyriconDebug.song(), LC.model.lineOrder(lyriconDebug.song())[0])');
      await rp.focus('.line .text');
      await rp.keyboard.press('End');
      await typeLine(rp, ' QQ');
      await rp.evaluate(`location.hash = ${JSON.stringify(fragB)}`);
      await waitFor(rp, `lyriconDebug.song().id === ${JSON.stringify(idB)}`);
      await rp.waitForTimeout(600);
      at = await songOf(rp.url());
      check('vložený odkaz během debounce: otevře se odkaz, adresa nese jeho fragment', at.id === idB && at.x === 'píseň B', JSON.stringify(at));
      check('vložený odkaz během debounce: úprava A uložená', (await stored(idA)) === 'píseň A ZZZ YY QQ', await stored(idA));
      // Plné úložiště: duplikát ani přejmenování nehlásí úspěch.
      await rp.evaluate(`(() => {
        const orig = Storage.prototype.setItem;
        window.__unblock = () => { Storage.prototype.setItem = orig; };
        Storage.prototype.setItem = function (k, v) {
          if (String(k).startsWith('lyricon:song:')) throw new DOMException('plné', 'QuotaExceededError');
          return orig.call(this, k, v);
        };
      })()`);
      await rp.click(`[data-song="${idA}"] .song-menu`);
      await rp.click('.menu button:has-text("Duplikovat")');
      await waitFor(rp, `/Kopii se nepodařilo uložit/.test(document.querySelector('#toast').textContent)`, 3000).catch(() => {});
      check('duplikát při plném úložišti: hláška místo „Vytvořena kopie“, nic nového',
        /Kopii se nepodařilo uložit – úložiště prohlížeče je plné\./.test(await rp.textContent('#toast')) && (await rp.evaluate('lyriconDebug.library().length')) === 2, await rp.textContent('#toast'));
      await rp.click(`[data-song="${idA}"] .song-menu`);
      await rp.click('.menu button:has-text("Přejmenovat")');
      await rp.fill('.rename', 'Nový název');
      await rp.keyboard.press('Enter');
      await waitFor(rp, `/Nový název se nepodařilo uložit/.test(document.querySelector('#toast').textContent)`, 3000).catch(() => {});
      check('přejmenování při plném úložišti: hláška', /Nový název se nepodařilo uložit/.test(await rp.textContent('#toast')), await rp.textContent('#toast'));
      await rp.evaluate('window.__unblock()');
      await rp.click(`[data-song="${idA}"] .song-menu`);
      await rp.click('.menu button:has-text("Duplikovat")');
      await waitFor(rp, 'lyriconDebug.library().length === 3');
      check('duplikát: lišta „Vytvořena kopie „… (kopie)“.“, kopie se neotevře',
        /Vytvořena kopie „.+ \(kopie\)“\./.test(await rp.textContent('#toast')) && (await rp.evaluate('lyriconDebug.song().id')) === idB, await rp.textContent('#toast'));
      const dup = await rp.evaluate(`(async () => { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (!k.startsWith('lyricon:song:')) continue; const s = (await LC.codec.decode(localStorage.getItem(k))).song; if (/ \\(kopie\\)$/.test(s.t)) return { id: s.id, o: s.o || null }; } return null; })()`);
      check('duplikát: nové UUID a v o id původní písně', !!dup && UUID_RE.test(dup.id) && dup.o === idA, JSON.stringify(dup));
      // Smazaná otevřená píseň se přes Zpět v prohlížeči nevrátí jako „z odkazu“.
      await rp.click(`[data-song="${idB}"] .song-menu`);
      await rp.click('.menu button:has-text("Smazat")');
      await waitFor(rp, `lyriconDebug.song().id !== ${JSON.stringify(idB)}`);
      await rp.goBack();
      await rp.waitForTimeout(500);
      check('po smazání otevřené písně Zpět smazanou nevrátí',
        (await rp.evaluate('lyriconDebug.song().id')) !== idB && !(await rp.evaluate('lyriconDebug.library()')).includes(idB) && (await rp.evaluate('lyriconDebug.library().length')) === 2 && !/z odkazu/.test(await rp.textContent('#notice')),
        JSON.stringify(await rp.evaluate('lyriconDebug.library()')) + ' ' + (await rp.textContent('#notice')));
      check('napsat a hned Zpět: bez chyb konzole', errR.length === 0, errR.join(' | '));
      await ctxR.close();
    }

    // ---------- 8c. pomalé dekódování: úprava se nikdy nezapíše do jiné písně ----------
    {
      const ctxW = await browser.newContext();
      const { page: wp, errors: errW } = await open(ctxW, fileUrl);
      await wp.waitForSelector('.line .text');
      const stored = (id) => wp.evaluate(`LC.codec.decode(localStorage.getItem('lyricon:song:${id}')).then((r) => r.song.a[r.song.r[r.song.p[0].r[0]].m].x)`);
      /** Píše po znaku `ch` po dobu `ms` (s fokusem tam, kde zrovna je). */
      const typeFor = async (ch, ms) => {
        const end = Date.now() + ms;
        while (Date.now() < end) {
          await wp.keyboard.type(ch);
          await wp.waitForTimeout(60);
        }
      };
      /** Editor ukazuje otevřenou píseň, stav po uložení = to, co je vidět. */
      const consistent = async () => {
        await wp.evaluate('lyriconDebug.flush()');
        const id = await wp.evaluate('lyriconDebug.song().id');
        return (await wp.inputValue('.line .text')) === (await stored(id));
      };
      await typeLine(wp, 'jedna');
      await wp.evaluate('lyriconDebug.flush()');
      const idA = await wp.evaluate('lyriconDebug.song().id');
      await openBlank(wp);
      await typeLine(wp, 'druha');
      await wp.evaluate('lyriconDebug.flush()');
      const idB = await wp.evaluate('lyriconDebug.song().id');
      // Zpomalit dekódování i zápis (velká knihovna, pomalý telefon).
      await wp.evaluate(`(() => {
        const d = LC.codec.decode, e = LC.codec.encode;
        const wait = () => new Promise((r) => setTimeout(r, 250));
        window.__fast = () => { LC.codec.decode = d; LC.codec.encode = e; };
        LC.codec.decode = async (...a) => { await wait(); return d(...a); };
        LC.codec.encode = async (...a) => { await wait(); return e(...a); };
      })()`);
      // Zpět v prohlížeči s fokusem v řádku B, psát během otevírání A i po něm.
      await wp.focus('.line .text');
      await wp.keyboard.press('End');
      await wp.evaluate('history.back()');
      await typeFor('Y', 1500);
      await waitFor(wp, `lyriconDebug.song().id === ${JSON.stringify(idA)}`);
      await wp.evaluate('lyriconDebug.flush()');
      let a = await stored(idA);
      let b = await stored(idB);
      check('pomalé dekódování, Zpět s fokusem v řádku: A ani B nedostane text té druhé',
        a.includes('jedna') && !a.includes('druha') && b.includes('druha') && !b.includes('jedna'), `A=${a} B=${b}`);
      check('pomalé dekódování, Zpět: editor = uložená otevřená píseň', await consistent());
      // Přes knihovnu (A → B).
      await wp.click(`[data-song="${idB}"] .song-open`);
      await typeFor('W', 1500);
      await waitFor(wp, `lyriconDebug.song().id === ${JSON.stringify(idB)}`);
      await wp.evaluate('lyriconDebug.flush()');
      a = await stored(idA);
      b = await stored(idB);
      check('pomalé dekódování, přepnutí v knihovně: A ani B nedostane text té druhé',
        a.includes('jedna') && !a.includes('druha') && b.includes('druha') && !b.includes('jedna'), `A=${a} B=${b}`);
      check('pomalé dekódování, knihovna: editor = uložená otevřená píseň', await consistent());
      // Nová píseň (B → prázdná).
      await wp.click('.new-song');
      await wp.click('.menu button:has-text("Prázdná")');
      await typeFor('N', 1200);
      await waitFor(wp, `lyriconDebug.song().id !== ${JSON.stringify(idB)}`);
      const idN = await wp.evaluate('lyriconDebug.song().id');
      await wp.evaluate('lyriconDebug.flush()');
      a = await stored(idA);
      b = await stored(idB);
      const n = await wp.inputValue('.line .text');
      check('pomalý zápis, Nová píseň: stará píseň nedostane text nové, nová jen to, co je v ní vidět',
        a.includes('jedna') && !a.includes('druha') && !a.includes('N') && b.includes('druha') && !b.includes('jedna') && /^N*$/.test(n) && (n === '' || (await stored(idN)) === n), `A=${a} B=${b} nová=${n}`);
      await wp.evaluate('window.__fast()');
      check('pomalé dekódování: bez chyb konzole', errW.length === 0, errW.join(' | '));
      await ctxW.close();
    }

    // ---------- 9. Sdílet a kopírovat odkaz těsně po psaní ----------
    const origin = `http://127.0.0.1:${port}`;
    const ctxS = await browser.newContext();
    await ctxS.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
    const { page: sp, errors: errS } = await open(ctxS, `${origin}/sub/dir/`);
    await sp.waitForSelector('.line .text');
    await typeLine(sp, 'rychlé psaní');
    await sp.waitForTimeout(500);
    await typeLine(sp, 'XYZ');
    await sp.click('#share'); // hned, debounce ještě čeká
    await sp.waitForSelector('.share-dialog');
    const shownUrl = await sp.inputValue('.share-url');
    check('Sdílet hned po psaní: dialog ukazuje odkaz i s posledním znakem', LC_text((await sp.evaluate(`LC.codec.decode(${JSON.stringify(shownUrl)})`)).song) === 'rychlé psaníXYZ');
    await sp.click('.share-copy');
    await waitFor(sp, 'lyriconDebug.copied() !== null');
    const clip = await sp.evaluate('navigator.clipboard.readText()');
    const clipSong = (await sp.evaluate(`LC.codec.decode(${JSON.stringify(clip)})`)).song;
    check('Kopírovat odkaz hned po psaní: schránka má odkaz i s posledním znakem',
      clip === (await sp.evaluate('lyriconDebug.copied()')) && LC_text(clipSong) === 'rychlé psaníXYZ', clip.slice(0, 60));
    await waitFor(sp, `document.querySelector('.share-copy').textContent.includes('Zkopírováno')`);
    check('tlačítko ukáže „Zkopírováno ✓“ a oznámení pro čtečku', /Odkaz zkopírován/.test(await sp.textContent('.share-msg')));
    check('kopírování: bez chyb konzole', errS.length === 0, errS.join(' | '));
    await ctxS.close();
    // Bez schránky → ruční kopie.
    const ctxN = await browser.newContext();
    await ctxN.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'clipboard', { get: () => undefined });
    });
    const { page: np } = await open(ctxN, fileUrl);
    await np.waitForSelector('.line .text');
    await typeLine(np, 'bez schránky');
    await np.click('#share');
    await np.waitForSelector('.share-dialog');
    await np.click('.share-copy');
    await waitFor(np, `/Kopírování se nepovedlo/.test(document.querySelector('.share-msg').textContent)`);
    const sel = await np.evaluate(`(() => { const f = document.querySelector('.share-url'); return { v: f.value, all: f.selectionStart === 0 && f.selectionEnd === f.value.length && document.activeElement === f }; })()`);
    check('nedostupná schránka: odkaz v poli, celý označený, text podle UX',
      sel.all && /#lc1\./.test(sel.v) && /Kopírování se nepovedlo\. Odkaz je označený, zkopíruj ho Ctrl\+C/.test(await np.textContent('.share-dialog')), JSON.stringify(sel).slice(0, 80));
    check('nedostupná schránka: odkaz obsahuje poslední znak', LC_text((await np.evaluate(`LC.codec.decode(${JSON.stringify(sel.v)})`)).song) === 'bez schránky');
    await shot(np, 'd08-rucni-kopie');
    await np.focus('.share-url');
    await np.keyboard.press('Escape');
    const closed = await waitFor(np, "!document.querySelector('.share-dialog')", 3000).then(() => true, () => false);
    check('dialog Sdílet zavře Esc', closed);

    // ---------- 10. Čtení a TXT ----------
    await np.fill('#title', 'Noční vlak');
    await np.click('.line .text');
    await np.keyboard.press('End');
    await np.keyboard.press('Enter');
    await np.keyboard.press('Enter');
    await typeLine(np, 'refrén „první“');
    await np.click('.top [data-view="r"]');
    check('Čtení: jen sestavený text bez ovládání řádků',
      (await np.isVisible('#reader')) && (await np.isHidden('#editor')) && (await np.$$('#reader input')).length === 0 &&
      JSON.stringify(await np.$$eval('#reader p', (els) => els.map((e) => e.textContent))) === JSON.stringify(['bez schránky', 'refrén „první“']));
    check('pohled Čtení je v adrese (ui.w = r)', (await np.evaluate('lyriconDebug.song().ui.w')) === 'r');
    await shot(np, 'd09-cteni');
    const [dl] = await Promise.all([np.waitForEvent('download'), np.click('#reader button:has-text("Stáhnout TXT")')]);
    const txt = fs.readFileSync(await dl.path(), 'utf8');
    check('TXT: název, [části], \\n, soubor noční-vlak.txt',
      dl.suggestedFilename() === 'noční-vlak.txt' && txt === 'Noční vlak\n\n[Sloka 1]\nbez schránky\n\n[Sloka 2]\nrefrén „první“\n', JSON.stringify(txt));
    check('lišta „Staženo: noční-vlak.txt“', /Staženo: noční-vlak\.txt/.test(await np.textContent('#toast')));
    await np.keyboard.press('Alt+1');
    check('Alt+1 zpět do Psaní', await np.isVisible('#editor'));
    await ctxN.close();

    // ---------- 11. telefon ----------
    const ctxM = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const { page: mp, errors: errM } = await open(ctxM, fileUrl);
    await mp.waitForSelector('.line .text');
    await paste(mp, '.line .text', Array.from({ length: 6 }, (_, i) => 'Sloka ' + (i + 1) + ':\n' + Array.from({ length: 4 }, (_, j) => `verš ${i + 1}.${j + 1} na nádraží svítí`).join('\n')).join('\n\n'));
    await mp.fill('#title', 'Noční vlak');
    await mp.evaluate('document.activeElement.blur()');
    await mp.waitForTimeout(450);
    check('telefon: spodní lišta Psaní/Čtení vidět, knihovna zavřená', (await mp.isVisible('.bottom-bar')) && !(await mp.evaluate('document.body.classList.contains("lib-open")')));
    await shot(mp, 'm01-psani');
    const lines = await mp.evaluate('LC.model.lineOrder(lyriconDebug.song())');
    const target = lines[17];
    await mp.evaluate(`document.querySelector('[data-line="${target}"] .text').scrollIntoView({ block: 'center' })`);
    await mp.tap(`[data-line="${target}"] .text`);
    await mp.tap(`[data-line="${target}"] .more`);
    await mp.waitForSelector('body.sheet-open');
    await mp.waitForTimeout(100);
    const geo = await mp.evaluate(`(() => { const row = document.querySelector('[data-line="${target}"]'); const r = row.getBoundingClientRect(); const p = document.querySelector('#panel').getBoundingClientRect(); return { line: r.bottom, top: r.top, next: row.nextElementSibling.getBoundingClientRect().top, panel: p.top, ph: p.height, vh: innerHeight }; })()`);
    check('telefon: panel řádku je spodní panel (~60 % výšky) a řádek je nad ním',
      geo.panel > geo.vh * 0.3 && geo.ph > geo.vh * 0.5 && geo.ph < geo.vh * 0.65 && geo.line <= geo.panel + 1 && geo.top > 0, JSON.stringify(geo));
    // Vybraný řádek končí na hraně panelu, další řádek začíná až pod ní – hrana ho nepřeřízne.
    check('telefon: řádek pod vybraným hrana panelu nepřeřízne', Math.abs(geo.line - geo.panel) <= 1 && geo.next >= geo.panel - 1, JSON.stringify(geo));
    await mp.tap('#panel .add-variant');
    await mp.keyboard.type(' (jinak)');
    await mp.keyboard.press('Escape');
    await mp.tap(`[data-line="${target}"] .more`);
    await mp.waitForSelector('body.sheet-open');
    const sizes = await mp.evaluate(`[...document.querySelectorAll('#panel .variant .radio, #panel .variant .heart, #panel .variant .del, [data-line] .count')].map((e) => { const r = e.getBoundingClientRect(); return Math.min(r.width, r.height); })`);
    check('telefon: ●, ♥, ✕ a počet variant mají cíl aspoň 44×44 px', sizes.length > 4 && sizes.every((x) => x >= 44), JSON.stringify(sizes.slice(0, 8)));
    await shot(mp, 'm02-panel-radku');
    await mp.tap('#panel .sheet-close');
    check('telefon: Zavřít panel', !(await mp.evaluate('document.body.classList.contains("sheet-open")')));
    await mp.tap('#lib-toggle');
    await mp.waitForTimeout(300);
    check('telefon: ☰ vysune knihovnu', (await mp.isVisible('#library .songs')) && (await mp.isVisible('#backdrop')));
    await shot(mp, 'm03-knihovna');
    await mp.tap('#backdrop', { position: { x: 370, y: 400 } });
    await mp.waitForTimeout(300);
    check('telefon: klepnutí vedle knihovnu zavře', !(await mp.evaluate('document.body.classList.contains("lib-open")')));
    await mp.tap('.bottom-bar [data-view="r"]');
    check('telefon: spodní lišta přepne na Čtení', await mp.isVisible('#reader'));
    await shot(mp, 'm04-cteni');
    // Řádek s kurzorem nad místem spodní lišty i nad lištou (toastem).
    await mp.tap('.bottom-bar [data-view="e"]');
    await mp.waitForSelector('#editor .text');
    const low = lines[16]; // první řádek Sloky 5
    await mp.evaluate(`document.querySelector('[data-line="${low}"]').scrollIntoView({ block: 'end' })`);
    await mp.evaluate(`document.querySelector('[data-line="${low}"] .text').focus()`);
    await mp.waitForTimeout(150);
    const g1 = await mp.evaluate(`(() => { const r = document.querySelector('[data-line="${low}"]').getBoundingClientRect(); return { b: r.bottom, vh: innerHeight }; })()`);
    check('telefon: řádek u spodního okraje se po fokusu posune nad místo spodní lišty', g1.b <= g1.vh - 56, JSON.stringify(g1));
    await mp.evaluate(`document.activeElement.setSelectionRange(0, 0)`);
    await mp.keyboard.press('Backspace');
    await mp.waitForSelector('#toast:not(.hidden)');
    await mp.waitForTimeout(150);
    const g2 = await mp.evaluate(`(() => {
      const row = document.querySelector('[data-line="${low}"]');
      const r = row.getBoundingClientRect();
      const t = document.querySelector('#toast').getBoundingClientRect();
      const m = row.querySelector('.more').getBoundingClientRect();
      const hit = document.elementFromPoint(m.left + m.width / 2, m.top + m.height / 2);
      return { b: r.bottom, toast: t.top, vh: innerHeight, more: !!hit && hit.classList.contains('more') };
    })()`);
    check('telefon: s lištou (toastem) je řádek nad ní a ⋯ jde trefit', g2.b <= g2.toast && g2.b <= g2.vh - 56 && g2.more, JSON.stringify(g2));
    await mp.tap(`[data-line="${low}"] .more`);
    await mp.waitForSelector('body.sheet-open');
    check('telefon: klepnutí na ⋯ nad lištou otevře panel řádku', true);
    await mp.tap('#panel .sheet-close');
    check('telefon: bez chyb konzole', errM.length === 0, errM.join(' | '));
    await ctxM.close();

    // ---------- 12. dlouhé řádky se zalamují ----------
    const LONG1 = 'Na nádraží svítí lampa a nikdo tam už nečeká na poslední vlak';
    const LONG2 = 'vlak už dávno odjel pryč a v kapse nosím starý klíč od domu';
    const LONG2B = 'vlak už dávno odjel pryč a v kapse nosím jen jízdenku domů';
    /** Pole se zalamuje: nic není useknuté a má víc vizuálních řádků. */
    const wrapInfo = (pg, sel) => pg.evaluate(`[...document.querySelectorAll(${JSON.stringify(sel)})].map((el) => {
      const lh = parseFloat(getComputedStyle(el).lineHeight);
      return { rows: Math.round((el.clientHeight - 6) / lh), cut: el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1, tag: el.tagName };
    })`);
    const wrapsOk = (list, min) => list.length >= min && list.every((x) => !x.cut && x.rows >= 2 && x.tag === 'TEXTAREA');
    async function longSong(pg) {
      await pg.waitForSelector('.line .text');
      await paste(pg, '.line .text', ['krátký', LONG1, LONG2, 'konec'].join('\n'));
      await pg.waitForTimeout(50);
      const ls = await pg.evaluate('LC.model.lineOrder(lyriconDebug.song())');
      await pg.click(`[data-line="${ls[2]}"] .text`);
      await pg.keyboard.press('Control+Enter');
      await pg.keyboard.press('Control+a');
      await typeLine(pg, LONG2B);
      await pg.keyboard.press('Escape');
      return ls;
    }
    // Desktop: karta varianty v pravém panelu.
    const ctxW = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const { page: wp, errors: errW } = await open(ctxW, fileUrl);
    const wl = await longSong(wp);
    await wp.click(`[data-line="${wl[2]}"] .text`);
    check('desktop: karty variant s dlouhým zněním se zalamují, nic se neusekne', wrapsOk(await wrapInfo(wp, '#panel .vtext'), 2), JSON.stringify(await wrapInfo(wp, '#panel .vtext')));
    const panelTexts = await wp.$$eval('#panel .vtext', (els) => els.map((e) => e.value));
    check('desktop: obě znění celá v kartách', JSON.stringify(panelTexts) === JSON.stringify([LONG2, LONG2B]), JSON.stringify(panelTexts));
    await shot(wp, 'd10-dlouhe-varianty');
    // Shift+Enter v kartě varianty nic nevloží a nikam neskočí, jako v editoru.
    await wp.click('#panel .vtext >> nth=1');
    await wp.keyboard.press('End');
    await wp.keyboard.press('Shift+Enter');
    const se = await wp.evaluate(`({ v: document.activeElement.value, f: document.activeElement.classList.contains('vtext') })`);
    check('Shift+Enter v kartě varianty nic nevloží a fokus zůstane v kartě', se.v === LONG2B && se.f, JSON.stringify(se));
    // Šipky uvnitř zalomeného řádku (řádek 2 na šířce editoru 720 px nezalomí → zúžit okno).
    await wp.setViewportSize({ width: 820, height: 800 });
    await wp.waitForTimeout(100);
    const edLines = await wrapInfo(wp, '#editor .text');
    check('po zúžení okna se řádky zalomí znovu (výška podle obsahu)', edLines.every((x) => !x.cut) && edLines[1].rows >= 2, JSON.stringify(edLines));
    await wp.click(`[data-line="${wl[1]}"] .text`);
    await wp.evaluate(`(() => { const el = document.activeElement; el.setSelectionRange(el.value.length, el.value.length); })()`);
    await wp.keyboard.press('ArrowUp');
    const inUp = await wp.evaluate(`({ f: document.activeElement.dataset.focus, p: document.activeElement.selectionStart })`);
    check('šipka nahoru na poslední vizuální řádce zalomeného řádku zůstane v řádku', inUp.f === 'line:' + wl[1] && inUp.p < LONG1.length, JSON.stringify(inUp));
    await wp.evaluate(`document.activeElement.setSelectionRange(0, 0)`);
    await wp.keyboard.press('ArrowDown');
    const inDown = await wp.evaluate(`({ f: document.activeElement.dataset.focus, p: document.activeElement.selectionStart })`);
    check('šipka dolů na první vizuální řádce zalomeného řádku zůstane v řádku', inDown.f === 'line:' + wl[1] && inDown.p > 0, JSON.stringify(inDown));
    await wp.evaluate(`(() => { const el = document.activeElement; el.setSelectionRange(el.value.length, el.value.length); })()`);
    await wp.keyboard.press('ArrowDown');
    check('šipka dolů na poslední vizuální řádce přejde na další řádek písně', await wp.evaluate(`document.activeElement.dataset.focus === 'line:${wl[2]}'`));
    await wp.keyboard.press('ArrowUp');
    check('šipka nahoru do zalomeného řádku: kurzor na jeho konci', await wp.evaluate(`document.activeElement.dataset.focus === 'line:${wl[1]}' && document.activeElement.selectionStart === document.activeElement.value.length`));
    await wp.evaluate(`document.activeElement.setSelectionRange(0, 0)`);
    await wp.keyboard.press('ArrowUp');
    check('šipka nahoru na první vizuální řádce přejde na předchozí řádek', await wp.evaluate(`document.activeElement.dataset.focus === 'line:${wl[0]}'`));
    // Shift+Enter nevloží konec řádku, Enter dál dělí řádek.
    await wp.click(`[data-line="${wl[0]}"] .text`);
    await wp.keyboard.press('End');
    await wp.keyboard.press('Shift+Enter');
    check('Shift+Enter nevloží do řádku konec řádku', (await wp.inputValue(`[data-line="${wl[0]}"] .text`)) === 'krátký' && (await wp.evaluate('lyriconDebug.song().p[0].r.length')) === 4);
    await wp.keyboard.press('Enter');
    check('Enter v řádku dál přidá řádek', (await wp.evaluate('lyriconDebug.song().p[0].r.length')) === 5);
    await wp.keyboard.press('Backspace');
    check('Backspace na začátku dál spojí', (await wp.evaluate('lyriconDebug.song().p[0].r.length')) === 4);
    await paste(wp, `[data-line="${wl[3]}"] .text`, 'xy\n');
    await wp.waitForTimeout(50);
    check('vložení textu s koncem řádku nevloží do pole konec řádku', !(await wp.inputValue(`[data-line="${wl[3]}"] .text`)).includes('\n'));
    // Spojení dvou dlouhých řádků přes limit 2000 znaků se neprovede.
    await wp.evaluate(`(() => { const s = lyriconDebug.song(); lyriconDebug.act({ type: 'setText', variant: s.r[${JSON.stringify(wl[0])}].m, x: 'x'.repeat(1990) }); })()`);
    await wp.click(`[data-line="${wl[1]}"] .text`);
    await wp.evaluate(`document.activeElement.setSelectionRange(0, 0)`);
    await wp.keyboard.press('Backspace');
    const lim = await wp.evaluate(`(() => { const s = lyriconDebug.song(); return { n: s.p[0].r.length, a: s.a[s.r[${JSON.stringify(wl[0])}].m].x.length, b: s.a[s.r[${JSON.stringify(wl[1])}].m].x, f: document.activeElement.dataset.focus, hint: document.querySelector('#toast .toast-text')?.textContent || '', over: !!document.querySelector('.line-hint') }; })()`);
    check('Backspace: řádky přes limit se nespojí, nic se neuřízne, kurzor přejde, hláška',
      lim.n === 4 && lim.a === 1990 && lim.b === LONG1 && lim.f === 'line:' + wl[0] && lim.hint === 'Spojený řádek by byl moc dlouhý.' && !lim.over, JSON.stringify(lim));
    check('dlouhé řádky desktop: bez chyb konzole', errW.length === 0, errW.join(' | '));
    await ctxW.close();
    // Telefon na výšku: řádek v editoru i karty ve spodním panelu.
    const ctxT = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const { page: tp, errors: errT } = await open(ctxT, fileUrl);
    const tl = await longSong(tp);
    await tp.fill('#title', 'Noční vlak');
    check('telefon: dlouhé řádky v editoru se zalamují', wrapsOk((await wrapInfo(tp, '#editor .text')).slice(1, 3), 2), JSON.stringify(await wrapInfo(tp, '#editor .text')));
    await tp.tap(`[data-line="${tl[2]}"] .text`);
    await tp.tap(`[data-line="${tl[2]}"] .more`);
    await tp.waitForSelector('body.sheet-open');
    await tp.waitForTimeout(100);
    check('telefon: obě znění v kartách spodního panelu celá, zalomená', wrapsOk(await wrapInfo(tp, '#panel .vtext'), 2), JSON.stringify(await wrapInfo(tp, '#panel .vtext')));
    await shot(tp, 'm05-dlouhe-radky');
    await tp.tap('#panel .sheet-close');
    // Telefon na šířku 844×390: telefonní rozložení (UX 2.2).
    await tp.evaluate('document.activeElement.blur()');
    await tp.setViewportSize({ width: 844, height: 390 });
    await tp.waitForTimeout(500);
    const land = await tp.evaluate(`({ panel: getComputedStyle(document.querySelector('#panel')).display, bar: getComputedStyle(document.querySelector('.bottom-bar')).display, brand: getComputedStyle(document.querySelector('.brand')).display, title: document.querySelector('#title').clientWidth })`);
    check('telefon na šířku: telefonní rozložení (bez pravého panelu, spodní lišta, celá hlavička)',
      land.panel === 'none' && land.bar === 'flex' && land.brand === 'none' && land.title > 300, JSON.stringify(land));
    // Na šířku se 60znakový verš vejde; delší se zalomí.
    await tp.evaluate(`(() => { const s = lyriconDebug.song(); lyriconDebug.act({ type: 'setText', variant: s.r[${JSON.stringify(tl[1])}].m, x: ${JSON.stringify(LONG1 + ', jen vítr honí po peronu staré noviny a hodiny tikají do tmy')} }); })()`);
    await tp.waitForTimeout(100);
    const landLines = await wrapInfo(tp, '#editor .text');
    check('telefon na šířku: dlouhé řádky celé, nejdelší zalomený', landLines.every((x) => !x.cut) && landLines[1].rows >= 2, JSON.stringify(landLines));
    await shot(tp, 'm06-dlouhe-radky-na-sirku');
    await tp.tap(`[data-line="${tl[2]}"] .text`);
    await tp.tap(`[data-line="${tl[2]}"] .more`);
    await tp.waitForSelector('body.sheet-open');
    await tp.waitForTimeout(100);
    check('telefon na šířku: karty variant celé ve spodním panelu', (await wrapInfo(tp, '#panel .vtext')).every((x) => !x.cut && x.tag === 'TEXTAREA'), JSON.stringify(await wrapInfo(tp, '#panel .vtext')));
    await shot(tp, 'm07-panel-na-sirku');
    check('dlouhé řádky telefon: bez chyb konzole', errT.length === 0, errT.join(' | '));
    await ctxT.close();

    // ---------- 13. klepnutí na dlouhý řádek bez psaní: nic se neusekne ----------
    // Vybraný řádek na dotyku dostane ⋯, pole se zúží a text se zalomí jinak; výška se musí přepočítat.
    const TAP_LINES = [
      'Kufr plný starých map, na kterých řeky dávno změnily směr',
      'a cesty, co jsme kdysi znali, zarostly trávou a mechem až po plot',
      've vlaku si čteme jména stanic, co už nejsou na žádné z map',
      'a průvodčí se usmívá, jako by věděl, kam vlastně jedem my dva',
      'tak držím tvoji ruku a za oknem se stmívá nad poli a lesy kolem trati',
    ];
    // Plus odstupňované délky: některá z nich se na dané šířce zalomí až s ⋯.
    const TAP_WORDS = 'kufr plný starých map a cesty co jsme kdysi znali zarostly trávou a mechem až po plot'.split(' ');
    for (let n = 6; n <= TAP_WORDS.length; n += 1) TAP_LINES.push(TAP_WORDS.slice(0, n).join(' '));
    for (const [name, vp] of [['telefon 390×844', { width: 390, height: 844 }], ['tablet 820×1180 s dotykem', { width: 820, height: 1180 }]]) {
      const ctxP = await browser.newContext({ viewport: vp, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
      const { page: pp, errors: errP } = await open(ctxP, fileUrl);
      await pp.waitForSelector('.line .text');
      await paste(pp, '.line .text', TAP_LINES.join('\n'));
      await pp.waitForTimeout(50);
      await pp.evaluate('document.activeElement.blur()');
      const pl = await pp.evaluate('LC.model.lineOrder(lyriconDebug.song())');
      /** @type {string[]} */
      const cut = [];
      for (const lid of pl) {
        await pp.evaluate(`document.querySelector('[data-line="${lid}"]').scrollIntoView({ block: 'center' })`);
        await pp.tap(`[data-line="${lid}"] .text`);
        await waitFor(pp, `document.querySelector('[data-line="${lid}"]').classList.contains('selected')`);
        await pp.waitForTimeout(100);
        const bad = await pp.evaluate(`[...document.querySelectorAll('#editor .text')].filter((el) => el.scrollHeight > el.clientHeight).map((el) => el.value.slice(-12) + ' ' + el.scrollHeight + '>' + el.clientHeight)`);
        if (bad.length) cut.push(lid + ': ' + bad.join(', '));
        if (lid === pl[0] && name.startsWith('telefon')) await shot(pp, 'm08-klepnuti-dlouhy-radek');
      }
      check(name + ': po klepnutí na dlouhý řádek (bez psaní) se žádný řádek neusekne', cut.length === 0, cut.join(' | '));
      check(name + ': klepání na řádky bez chyb konzole', errP.length === 0, errP.join(' | '));
      await ctxP.close();
    }
    }

    // ---------- 14. kombinace (krok 3, UX kap. 5): oba příklady ze zadání přes UI ----------
    {
      const ctxC = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const { page: c, errors: errC } = await open(ctxC, fileUrl);
      const song = () => c.evaluate('lyriconDebug.song()');
      const marked = () => c.evaluate('(lyriconDebug.song().ui && lyriconDebug.song().ui.d) || []');
      const chip = (id) => `.chip[data-combo="${id}"]`;
      const pressed = async (id) => (await c.getAttribute(chip(id), 'aria-pressed')) === 'true';
      await c.waitForSelector('.line .text');
      // Příklad 1: řádek 1 má A (s překlepem), řádek 2 má B1 a B2.
      await typeLine(c, 'verš A s překlepm');
      await c.keyboard.press('Enter');
      await typeLine(c, 'verš B1');
      await c.keyboard.press('Control+Enter');
      await c.keyboard.press('Control+a');
      await typeLine(c, 'verš B2');
      await c.keyboard.press('Escape');
      let s = await song();
      const [l1, l2] = s.p[0].r;
      const A = s.r[l1].m;
      const [B1, B2] = s.r[l2].v;
      // Označení: klik do okraje 1. řádku, Shift+klik do okraje 2. řádku.
      await c.click(`[data-line="${l1}"] .count`);
      await c.click(`[data-line="${l2}"] .count`, { modifiers: ['Shift'] });
      check('kombinace: Shift+klik do okraje označí úsek, lišta „Označeny 2 řádky“',
        JSON.stringify(await marked()) === JSON.stringify([l1, l2]) && (await c.textContent('#markbar .markbar-text')) === 'Označeny 2 řádky' && (await c.isVisible('#markbar')),
        await c.textContent('#markbar'));
      check('kombinace: označené řádky mají zaškrtávátko v okraji', (await c.getAttribute(`[data-line="${l1}"] .count`, 'aria-checked')) === 'true' && (await c.getAttribute(`[data-line="${l1}"] .count`, 'role')) === 'checkbox');
      await shot(c, 'd14-oznacene-radky');
      await c.click('#markbar .save-combo');
      await c.waitForSelector('#panel .combo-title');
      check('Uložit kombinaci: karta s názvem „Kombinace 1“ a kurzorem v názvu, výběr zrušen',
        (await c.evaluate('document.activeElement.classList.contains("combo-title") && document.activeElement.value')) === 'Kombinace 1' && (await marked()).length === 0 && !(await c.isVisible('#markbar')));
      await typeLine(c, 'A+B1');
      await c.keyboard.press('Enter');
      // Druhá dvojice: Alt+↓ přepne na B2, Shift+Alt+↑ označí oba řádky, Ctrl+K uloží.
      await c.click(`[data-line="${l2}"] .text`);
      await c.keyboard.press('Alt+ArrowDown');
      await c.keyboard.press('Shift+Alt+ArrowUp');
      check('Shift+Alt+↑ označí řádky z klávesnice', JSON.stringify(await marked()) === JSON.stringify([l1, l2]), JSON.stringify(await marked()));
      await c.keyboard.press('Control+k');
      await c.waitForSelector('#panel .combo-title');
      await typeLine(c, 'A+B2');
      await c.keyboard.press('Enter');
      s = await song();
      const [K1, K2] = s.c.map((x) => x.i);
      check('příklad 1: A+B1 a A+B2 uložené z používaných variant, A je jedna sdílená varianta',
        s.c.length === 2 && s.c[0].t === 'A+B1' && s.c[1].t === 'A+B2' && s.c[0].m[l1] === A && s.c[1].m[l1] === A && s.c[0].m[l2] === B1 && s.c[1].m[l2] === B2,
        JSON.stringify(s.c));
      check('čipy nad částí: stisknutý = použitá (A+B2), ⛓2 u obou řádků',
        (await pressed(K2)) && !(await pressed(K1)) && (await c.textContent(`[data-line="${l1}"] .chain`)) === '2' && (await c.$(`[data-line="${l1}"] .chain svg.chain-icon`)) !== null && (await c.getAttribute(`[data-line="${l2}"] .chain`, 'class')).includes('on'));
      // Srdíčka: A+B2 přes čip (použitá → otevře kartu), A+B1 přes seznam v panelu řádku.
      await c.click(chip(K2));
      await c.click('#panel .combo-card .heart');
      await c.click(`[data-line="${l1}"] .text`);
      await c.click(`#panel .combo-open[data-combo="${K1}"]`);
      await c.click('#panel .combo-card .heart');
      s = await song();
      check('příklad 1: obě dvojice se srdíčkem, srdíčka variant beze změny',
        s.c.every((x) => x.h === 1) && [A, B1, B2].every((v) => !s.a[v].h), JSON.stringify(s.c));
      // Přepínání jako celek: čip A+B1 = Použít, jeden krok Zpět.
      await c.click(chip(K1));
      s = await song();
      check('čip A+B1: použije dvojici (B1), čipy se přepnou, srdíčka beze změny, lišta s Vrátit',
        s.r[l2].m === B1 && (await pressed(K1)) && !(await pressed(K2)) && s.c.every((x) => x.h === 1) && /Použita kombinace „A\+B1“\./.test(await c.textContent('#toast')),
        await c.textContent('#toast'));
      await c.keyboard.press('Control+z');
      check('Použít je jeden krok Zpět', (await song()).r[l2].m === B2 && (await pressed(K2)));
      await c.click(chip(K1));
      // Oprava překlepu v A se projeví v obou dvojicích.
      await c.click(`[data-line="${l1}"] .text`);
      await c.keyboard.press('End');
      await c.keyboard.press('ArrowLeft');
      await typeLine(c, 'e');
      s = await song();
      await c.click(`[data-line="${l1}"] .text`);
      await c.click(`#panel .combo-open[data-combo="${K2}"]`);
      const cardText = await c.textContent(`#panel .combo-row[data-combo-line="${l1}"] .combo-text`);
      check('oprava překlepu v A: jedna varianta, obě kombinace ji ukazují',
        s.a[A].x === 'verš A s překlepem' && s.c.every((x) => x.m[l1] === A) && cardText === 'verš A s překlepem', cardText);
      // Jiné A jen pro jednu dvojici: nová varianta A2 a výběr v kartě A+B2.
      await c.click(`[data-line="${l1}"] .text`);
      await c.keyboard.press('Control+Enter');
      await c.keyboard.press('Control+a');
      await typeLine(c, 'verš A2');
      await c.keyboard.press('Escape');
      s = await song();
      const A2 = s.r[l1].v[1];
      await c.click(`[data-line="${l2}"] .text`);
      await c.click(`#panel .combo-open[data-combo="${K2}"]`);
      await c.selectOption(`#panel .combo-row[data-combo-line="${l1}"] .combo-variant`, A2);
      s = await song();
      check('karta kombinace: jiná varianta řádku jen pro A+B2 (A2), A+B1 má dál A',
        s.c[1].m[l1] === A2 && s.c[0].m[l1] === A && s.r[l1].m === A, JSON.stringify(s.c));
      const opts = await c.evaluate(`[...document.querySelectorAll('#panel .combo-row[data-combo-line="${l1}"] option')].map((o) => o.textContent)`);
      check('karta kombinace: krátký popisek varianty „1 · text (používám)“', opts[0] === '1 · verš A s překlepem (používám)' && opts[1] === '2 · verš A2', JSON.stringify(opts));
      check('karta kombinace: řádky karty nemají data-line editoru', (await c.$$('#panel [data-line]')).length === 0);
      await shot(c, 'd15-karta-kombinace');
      // Prázdný název: v čipu, aria-label i seznamu „Bez názvu“ (jako u písní).
      await c.fill('#panel .combo-title', '');
      const emptyChip = [await c.textContent(chip(K2)), await c.getAttribute(chip(K2), 'aria-label')];
      await c.keyboard.press('Enter');
      await c.click(`[data-line="${l1}"] .text`);
      const listNames = await c.evaluate(`[...document.querySelectorAll('#panel .combo-open .combo-name')].map((e) => e.textContent)`);
      check('prázdný název kombinace: „Bez názvu“ v čipu, aria-label i v seznamu panelu',
        emptyChip[0].startsWith('Bez názvu') && emptyChip[1].startsWith('Bez názvu') && listNames.includes('Bez názvu') && (await c.textContent(chip(K2))).startsWith('Bez názvu'),
        JSON.stringify([emptyChip, listNames]));
      await c.click(`#panel .combo-open[data-combo="${K2}"]`);
      // Přejmenování v kartě.
      await c.fill('#panel .combo-title', 'Rým na „dva“');
      check('karta kombinace: přejmenování', (await song()).c[1].t === 'Rým na „dva“' && (await c.textContent(chip(K2))).startsWith('Rým na „dva“'));

      // Příklad 2: čtyřřádkový refrén v nové písni.
      await openBlank(c);
      await paste(c, '.line .text', 'Sloka jedna\nSloka dvě\nSloka tři\n\n[Refrén]\nA1\nB1\nC1\nD1');
      s = await song();
      const [, , v3, a, b, cc, d] = M_lines(s);
      for (const [lid, x] of [[b, 'B2'], [cc, 'C2']]) {
        await c.click(`[data-line="${lid}"] .text`);
        await c.keyboard.press('Control+Enter');
        await c.keyboard.press('Control+a');
        await typeLine(c, x);
        await c.keyboard.press('Escape');
      }
      const ref = (await song()).p[1].i;
      await c.click(`[data-part="${ref}"] .select-part`);
      check('Vybrat část: celý refrén jedním úkonem', JSON.stringify(await marked()) === JSON.stringify([a, b, cc, d]), JSON.stringify(await marked()));
      await c.click('#markbar .save-combo');
      await typeLine(c, 'první');
      await c.keyboard.press('Enter');
      for (const lid of [b, cc]) {
        await c.click(`[data-line="${lid}"] .text`);
        await c.keyboard.press('Alt+ArrowDown');
      }
      await c.click(`[data-part="${ref}"] .part-menu`);
      await c.click('.menu button:has-text("Vybrat část")');
      await c.keyboard.press('Control+k');
      await typeLine(c, 'druhá');
      await c.keyboard.press('Enter');
      s = await song();
      const vm = (lid, k) => s.r[lid].v[k];
      const [Q1, Q2] = s.c.map((x) => x.i);
      check('příklad 2: A1+B1+C1+D1 a A1+B2+C2+D1, A1 a D1 společné',
        JSON.stringify(s.c[0].m) === JSON.stringify({ [a]: vm(a, 0), [b]: vm(b, 0), [cc]: vm(cc, 0), [d]: vm(d, 0) }) &&
        JSON.stringify(s.c[1].m) === JSON.stringify({ [a]: vm(a, 0), [b]: vm(b, 1), [cc]: vm(cc, 1), [d]: vm(d, 0) }),
        JSON.stringify(s.c));
      // Vložení řádku před refrén (Enter na konci poslední řádky sloky) nic neposune.
      const combosBefore = JSON.stringify(s.c);
      await c.click(`[data-line="${v3}"] .text`);
      await c.keyboard.press('End');
      await c.keyboard.press('Enter');
      await typeLine(c, 'vložený řádek před refrénem');
      await c.click(chip(Q1));
      const t1 = (await mainTexts(c))[1];
      await c.click(chip(Q2));
      const t2 = (await mainTexts(c))[1];
      s = await song();
      check('vložení řádku před refrén neposune odkazy, přepnutí vybere přesně čtveřici',
        JSON.stringify(s.c) === combosBefore && (await mainTexts(c))[0].length === 4 &&
        JSON.stringify(t1) === JSON.stringify(['A1', 'B1', 'C1', 'D1']) && JSON.stringify(t2) === JSON.stringify(['A1', 'B2', 'C2', 'D1']),
        JSON.stringify([t1, t2]));
      // Kombinace přes dvě části (Ctrl+klik do okraje): čip v první z nich.
      await c.click(`[data-line="${v3}"] .count`);
      await c.click(`[data-line="${d}"] .count`, { modifiers: ['Control'] });
      check('Ctrl+klik do okraje přidá nesousední řádek z jiné části', JSON.stringify(await marked()) === JSON.stringify([v3, d]), JSON.stringify(await marked()));
      await c.keyboard.press('Control+k');
      await c.keyboard.press('Enter');
      s = await song();
      const Q3 = s.c[2].i;
      check('kombinace přes dvě části má čip v první z nich', (await c.$(`[data-part="${s.p[0].i}"] ${chip(Q3)}`)) !== null && (await c.$(`[data-part="${ref}"] ${chip(Q3)}`)) === null);
      // Dlouhý název: čip s výpustkou (~18 znaků), celý název v title a aria-label, Vybrat část na řádku s názvem.
      const LONG = 'Temnější, s rýmem na mých a smutnější konec';
      await c.evaluate(`lyriconDebug.act({ type: 'renameCombo', combo: '${Q2}', t: '${LONG}' })`);
      const lg = await c.evaluate(`(() => {
        const ch = document.querySelector('.chip[data-combo="${Q2}"]');
        const nm = ch.querySelector('.chip-name');
        const head = document.querySelector('[data-part="${ref}"] .part-head');
        const t = head.querySelector('.part-title').getBoundingClientRect();
        const sp = head.querySelector('.select-part').getBoundingClientRect();
        return { w: nm.getBoundingClientRect().width, cut: nm.scrollWidth > nm.clientWidth, fs: parseFloat(getComputedStyle(nm).fontSize),
          title: ch.title, aria: ch.getAttribute('aria-label'), row: Math.abs((sp.top + sp.bottom) / 2 - (t.top + t.bottom) / 2) };
      })()`);
      check('dlouhý název kombinace: čip s výpustkou, celý název v title/aria, Vybrat část na řádku s názvem',
        lg.cut && lg.w <= lg.fs * 13 && lg.title.startsWith(LONG) && lg.aria === LONG && lg.row < 4, JSON.stringify(lg));
      await shot(c, 'd16-cipy-nad-casti');
      // Smazání varianty v kombinacích: dialog, Smazat, Vrátit vrátí přesně původní stav.
      const beforeDel = await content(c);
      await c.click(`[data-line="${b}"] .text`);
      await c.click(`#panel .variant[data-variant="${vm(b, 0)}"] .del`);
      await c.waitForSelector('dialog.confirm-dialog[open]');
      const dlg = await c.textContent('dialog.confirm-dialog');
      await shot(c, 'd17-dialog-smazat-variantu');
      check('dialog smazání varianty: „B1“ je v 1 kombinaci, „první“ – řádek z ní vypadne',
        /„B1“ je v 1 kombinaci:/.test(dlg) && /první – řádek z ní vypadne/.test(dlg), dlg);
      await c.click('dialog.confirm-dialog button:has-text("Smazat variantu")');
      s = await song();
      check('po smazání: kombinace „první“ bez řádku B, lišta „Varianta smazána, změněna 1 kombinace.“',
        Object.keys(s.c[0].m).length === 3 && !(b in s.c[0].m) && s.r[b].v.length === 1 && /Varianta smazána, změněna 1 kombinace\./.test(await c.textContent('#toast')),
        await c.textContent('#toast'));
      await c.click('#toast button:has-text("Vrátit")');
      check('Vrátit vrátí variantu i kombinaci přesně do původního stavu', (await content(c)) === beforeDel);
      // Smazání kombinace z karty s Vrátit.
      await c.click(chip(Q3));
      if (!(await c.isVisible('#panel .combo-card'))) await c.click(chip(Q3));
      await c.click('#panel .combo-menu');
      await c.click('.menu button:has-text("Smazat kombinaci")');
      check('smazání kombinace z karty: lišta s Vrátit', (await song()).c.length === 2 && /Kombinace „Kombinace 3“ smazána\./.test(await c.textContent('#toast')), await c.textContent('#toast'));
      await c.click('#toast button:has-text("Vrátit")');
      check('Vrátit vrátí kombinaci', (await song()).c.length === 3);
      // Rozpracovaný výběr v adrese: reload i odkaz v prázdném profilu zachová kombinace i výběr.
      await c.click(`[data-part="${s.p[0].i}"] .select-part`);
      const sel = await marked();
      const url = await flushedUrl(c);
      const keep = await content(c);
      await c.reload();
      await c.waitForSelector('html[data-ready="1"]');
      check('reload: kombinace i rozpracovaný výběr zůstanou (lišta Označeny 4 řádky)',
        (await content(c)) === keep && JSON.stringify(await marked()) === JSON.stringify(sel) && sel.length === 4 && (await c.isVisible('#markbar')) && (await c.textContent('#markbar .markbar-text')) === 'Označeny 4 řádky',
        JSON.stringify(sel));
      const ctxE = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const { page: e, errors: errE } = await open(ctxE, url);
      const es = await e.evaluate('lyriconDebug.song()');
      check('odkaz v prázdném profilu: kombinace, srdíčka, čipy i rozpracovaný výběr',
        es.c.length === 3 && JSON.stringify(es.ui.d) === JSON.stringify(sel) && (await e.$$('.chip')).length === 3 && (await e.$$('.line.marked')).length === 4,
        JSON.stringify(es.ui));
      check('odkaz v prázdném profilu: bez chyb konzole', errE.length === 0, errE.join(' | '));
      await ctxE.close();
      await c.keyboard.press('Escape');
      check('Esc zruší označení', (await marked()).length === 0 && !(await c.isVisible('#markbar')));
      // Shift+Alt+↑/↓ přidává úsek k označení jako Shift+klik: nesousední řádek zůstane, úsek jde i zmenšit.
      await c.click(`[data-line="${v3}"] .count`, { modifiers: ['Control'] });
      await c.click(`[data-line="${a}"] .count`, { modifiers: ['Control'] });
      await c.click(`[data-line="${a}"] .text`);
      await c.keyboard.press('Shift+Alt+ArrowDown');
      await c.keyboard.press('Shift+Alt+ArrowDown');
      const m1 = await marked();
      await c.keyboard.press('Shift+Alt+ArrowUp');
      const m2 = await marked();
      const has = (arr, yes, no) => yes.every((l) => arr.includes(l)) && no.every((l) => !arr.includes(l));
      check('Shift+Alt+↓/↑ přidá úsek k nesousednímu označení a úsek zmenší, nesousední řádek zůstane',
        has(m1, [v3, a, b, cc], [d]) && has(m2, [v3, a, b], [cc, d]), JSON.stringify([m1, m2]));
      await c.keyboard.press('Escape');
      await c.keyboard.press('Escape');
      // Spojení prázdného řádku v kombinaci: dialog „Prázdný řádek je v 1 kombinaci“.
      await c.click(`[data-line="${v3}"] .text`);
      await c.keyboard.press('Control+a');
      await c.keyboard.press('Delete');
      await c.keyboard.press('Backspace');
      await c.waitForSelector('dialog.confirm-dialog[open]');
      const jd = await c.textContent('dialog.confirm-dialog');
      check('dialog spojení u prázdného řádku: „Prázdný řádek je v 1 kombinaci“', /Prázdný řádek je v 1 kombinaci:/.test(jd) && !jd.includes('„“'), jd);
      await c.click('dialog.confirm-dialog button:has-text("Zrušit")');
      check('kombinace: bez chyb konzole', errC.length === 0, errC.join(' | '));
      await ctxC.close();

      // Telefon: Vybrat více řádků → zaškrtávátka 44×44 → Uložit → karta ve spodním panelu.
      const ctxM = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
      const { page: m, errors: errM } = await open(ctxM, fileUrl);
      await m.waitForSelector('.line .text');
      await paste(m, '.line .text', '[Refrén]\nPojď, ještě kousek dál\nnež se rozední\ntma se klube z očí mých\na já tu zůstanu stát');
      await m.evaluate('document.activeElement.blur()');
      await m.waitForTimeout(450);
      const ml = await m.evaluate('LC.model.lineOrder(lyriconDebug.song())');
      await m.tap(`[data-line="${ml[1]}"] .text`);
      await m.tap(`[data-line="${ml[1]}"] .more`);
      await m.waitForSelector('body.sheet-open');
      await m.tap('#panel .mark-more');
      await m.waitForSelector('#markbar:not(.hidden)');
      const box = await m.evaluate(`(() => { const r = document.querySelector('[data-line="${ml[2]}"] .count.check').getBoundingClientRect(); return [r.width, r.height]; })()`);
      check('telefon: Vybrat více řádků – zaškrtávátka u řádků aspoň 44×44 px, panel zavřený',
        box[0] >= 44 && box[1] >= 44 && !(await m.evaluate('document.body.classList.contains("sheet-open")')), JSON.stringify(box));
      // Průsvitná výplň (--fill) složená s plochou lišty: kontrast se počítá proti výsledné barvě.
      const dis = await m.evaluate(`(() => { const b = document.querySelector('#markbar .save-combo'); const cs = getComputedStyle(b); const num = (c) => c.match(/[\\d.]+/g).map(Number); const f = num(cs.backgroundColor); const under = num(getComputedStyle(document.getElementById('markbar')).backgroundColor); const a = f.length > 3 ? f[3] : 1; const bg = 'rgb(' + [0, 1, 2].map((i) => Math.round(f[i] * a + under[i] * (1 - a))).join(', ') + ')'; return { t: b.textContent, d: b.disabled, fg: cs.color, bg, op: cs.opacity }; })()`);
      check('neaktivní „Označ aspoň 2 řádky“: kontrast textu aspoň 4,5:1', dis.d && dis.t === 'Označ aspoň 2 řádky' && dis.op === '1' && contrast(dis.fg, dis.bg) >= 4.5,
        JSON.stringify(dis) + ' ' + contrast(dis.fg, dis.bg).toFixed(2));
      await shot(m, 'm09-oznacen-1-radek');
      await m.tap(`[data-line="${ml[2]}"] .count`);
      const bar = await m.evaluate(`(() => { const r = document.getElementById('markbar').getBoundingClientRect(); return { h: r.height, top: r.top, text: document.querySelector('#markbar .markbar-text').innerText }; })()`);
      check('telefon: lišta „2 řádky“ na jednom řádku nad spodní lištou', bar.h < 64 && bar.text === '2 řádky', JSON.stringify(bar));
      await shot(m, 'm10-oznacovani-telefon');
      await m.tap('#markbar .save-combo');
      await m.waitForSelector('body.sheet-open #panel .combo-card');
      check('telefon: Uložit kombinaci otevře kartu ve spodním panelu', (await m.evaluate('lyriconDebug.song().c.length')) === 1);
      await m.evaluate('document.activeElement.blur()');
      await m.waitForTimeout(100);
      await shot(m, 'm11-karta-kombinace-telefon');
      await m.tap('#panel .combo-close');
      check('telefon: Zavřít kartu zavře spodní panel, čip nad částí', !(await m.evaluate('document.body.classList.contains("sheet-open")')) && (await m.$$('.chip.on')).length === 1);
      await shot(m, 'm12-cip-telefon');
      // Tři kombinace s dlouhými názvy: čipy v jednom vodorovně posuvném řádku pod názvem části.
      await m.evaluate(`(() => {
        const ids = LC.model.lineOrder(lyriconDebug.song());
        for (const [ls, t] of [[[ids[0], ids[1]], 'Temnější, s rýmem na mých a smutnější konec'], [[ids[1], ids[3]], 'Ranní verze s jiným koncem refrénu']]) {
          const res = lyriconDebug.act({ type: 'addCombo', lines: ls });
          lyriconDebug.act({ type: 'renameCombo', combo: res.created[0], t });
        }
      })()`);
      await m.evaluate('document.activeElement.blur()');
      const cg = await m.evaluate(`(() => {
        const ch = document.querySelector('.chips'); const r = ch.getBoundingClientRect();
        const t = document.querySelector('.part-title').getBoundingClientRect();
        const tops = [...ch.querySelectorAll('.chip')].map((e) => Math.round(e.getBoundingClientRect().top));
        return { n: tops.length, rows: new Set(tops).size, h: r.height, below: r.top >= t.bottom - 1, scroll: ch.scrollWidth > ch.clientWidth, fit: r.right <= innerWidth };
      })()`);
      check('telefon: čipy v jednom vodorovně posuvném řádku pod názvem části', cg.n === 3 && cg.rows === 1 && cg.h < 60 && cg.below && cg.scroll && cg.fit, JSON.stringify(cg));
      // ⛓N a ⋯ na telefonu: výběr řádku nezúží text (nezalomí se) a ⛓ se neposune.
      const geoLine = (lid) => m.evaluate(`(() => { const row = document.querySelector('[data-line="${lid}"]'); const c = row.querySelector('.chain').getBoundingClientRect(); const t = row.querySelector('.text').getBoundingClientRect(); return { cx: Math.round(c.left), cy: Math.round(c.top - row.getBoundingClientRect().top), tw: Math.round(t.width), th: Math.round(t.height) }; })()`);
      const g0 = await geoLine(ml[1]);
      await m.tap(`[data-line="${ml[1]}"] .text`);
      await waitFor(m, `document.querySelector('[data-line="${ml[1]}"]').classList.contains('selected')`);
      const g1 = await geoLine(ml[1]);
      check('telefon: výběr řádku neposune ⛓N a nezúží text', JSON.stringify(g0) === JSON.stringify(g1) && (await m.isVisible(`[data-line="${ml[1]}"] .more`)), JSON.stringify([g0, g1]));
      await m.evaluate('document.activeElement.blur()');
      await m.waitForTimeout(100);
      await shot(m, 'm13-telefon-cipy-vybrany-radek');
      check('kombinace telefon: bez chyb konzole', errM.length === 0, errM.join(' | '));
      await ctxM.close();

      // Prohlížeč bez CSS field-sizing (Firefox, starší Safari), napodobený: bez bloku
      // @supports (field-sizing) v app.css a s CSS.supports('field-sizing') = false. Přes server, ať jdou pravidla číst.
      for (const [name, vp, mobile] of [['desktop', { width: 1280, height: 800 }, false], ['telefon', { width: 390, height: 844 }, true]]) {
        const ctxF = await browser.newContext({ viewport: vp, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: mobile ? 2 : 1 });
        await ctxF.addInitScript(() => {
          const orig = CSS.supports.bind(CSS);
          CSS.supports = (...a) => (String(a[0]).includes('field-sizing') ? false : orig(...a));
        });
        const { page: f, errors: errF } = await open(ctxF, `http://127.0.0.1:${port}/sub/dir/`);
        const removed = await f.evaluate(`(() => {
          let n = 0;
          for (const sh of document.styleSheets) {
            for (let i = sh.cssRules.length - 1; i >= 0; i--) {
              const r = sh.cssRules[i];
              if (r instanceof CSSSupportsRule && r.conditionText.includes('field-sizing')) { sh.deleteRule(i); n++; }
            }
          }
          return n;
        })()`);
        await f.waitForSelector('.line .text');
        await paste(f, '.line .text', '[Sloka 1]\nNa peróně stojím sám\nvlak už dávno odjel pryč\n\n[Refrén]\nPojď, ještě kousek dál\nnež se zase rozední\ntma mi kape z očí mých\n\n[Předrefrén]\nLampa bliká nad kolejí\nprůvodčí si píská dál');
        await f.evaluate(`(() => {
          const s = lyriconDebug.song();
          const add = (ls, t) => { const res = lyriconDebug.act({ type: 'addCombo', lines: ls }); lyriconDebug.act({ type: 'renameCombo', combo: res.created[0], t }); };
          add([s.p[0].r[0], s.p[0].r[1]], 'Krátká');
          add([s.p[1].r[0], s.p[1].r[1]], 'Ranní verze');
          add([s.p[1].r[1], s.p[1].r[2]], 'Temnější, s rýmem na mých a smutnější konec');
        })()`);
        await f.evaluate('document.activeElement.blur()');
        await f.waitForTimeout(100);
        const heads = await f.evaluate(`[...document.querySelectorAll('.part-head')].map((head) => {
          const t = head.querySelector('.part-title');
          const tr = t.getBoundingClientRect();
          const mr = head.querySelector('.part-menu').getBoundingClientRect();
          const ten = document.createElement('span');
          ten.className = 'part-title';
          ten.style.cssText = 'position:absolute;visibility:hidden;width:6ch;padding:0;';
          head.appendChild(ten);
          const tenW = ten.getBoundingClientRect().width;
          // Šířka samotného textu (stejné písmo a odsazení): pole nemá být o moc širší (▾ hned za textem).
          ten.style.cssText = 'position:absolute;visibility:hidden;display:inline-block;min-width:0;width:auto;white-space:pre;';
          ten.textContent = t.value;
          const textW = ten.getBoundingClientRect().width;
          ten.remove();
          return { t: t.value, w: Math.round(tr.width), tenW: Math.round(tenW), clipped: t.scrollWidth > t.clientWidth + 1,
            slack: Math.round(tr.width - Math.max(textW, tenW)), gap: Math.round(mr.left - tr.right), sameRow: Math.abs((mr.top + mr.bottom) / 2 - (tr.top + tr.bottom) / 2) < 4 };
        })`);
        const bad = heads.filter((x) => x.clipped || x.w < x.tenW - 1 || x.slack > 6 || x.gap > 12 || x.gap < -1 || !x.sameRow);
        check('bez field-sizing (' + name + '): název části se nezkrátí, aspoň 6ch, ▾ hned za názvem',
          removed === 1 && heads.length === 3 && bad.length === 0, 'odebráno ' + removed + ' ' + JSON.stringify(bad.length ? bad : heads));
        if (name === 'desktop') {
          // Psaní do názvu části: šířka roste s textem i bez field-sizing.
          const sel = '[data-part] .part-title';
          await f.click(sel);
          await f.keyboard.press('End');
          await typeLine(f, ' s velmi dlouhým názvem');
          const grown = await f.evaluate(`(() => { const t = document.querySelector('.part-title'); return t.scrollWidth <= t.clientWidth + 1 && t.value.length > 20; })()`);
          check('bez field-sizing: název části při psaní roste s textem', grown);
          await f.keyboard.press('Control+z');
          await f.evaluate('document.activeElement.blur()');
          await f.waitForTimeout(100);
        }
        await shot(f, name === 'desktop' ? 'd18-bez-field-sizing-desktop' : 'm14-bez-field-sizing-telefon');
        check('bez field-sizing (' + name + '): bez chyb konzole', errF.length === 0, errF.join(' | '));
        await ctxF.close();
      }
    }

    // ---------- 15. Oblíbené (krok 4, UX kap. 6): oba příklady ze zadání v pohledu ----------
    {
      const ctxV = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const { page: v, errors: errV } = await open(ctxV, fileUrl);
      const song = () => v.evaluate('lyriconDebug.song()');
      const card = (id) => `#favs .fav-combo[data-combo="${id}"]`;
      const order = () => v.evaluate(`[...document.querySelectorAll('#favs .fav-combo, #favs .fav-line')].map((e) => e.dataset.combo ? 'K:' + e.dataset.combo : 'L:' + e.dataset.favLine)`);
      await v.waitForSelector('.line .text');
      await v.click('.views button[data-view="f"]');
      check('Oblíbené: prázdný stav s nápovědou, pohled v adrese (ui.w = f), tlačítko stisknuté',
        (await v.isVisible('#favs .favs-empty')) && /Zatím nemáš nic oblíbeného\. V Psaní označ srdíčkem ♡ varianty nebo kombinace/.test(await v.textContent('#favs')) &&
        (await v.evaluate('lyriconDebug.song().ui.w')) === 'f' && (await v.getAttribute('.views button[data-view="f"]', 'aria-pressed')) === 'true' && !(await v.isVisible('#editor')) && !(await v.isVisible('#panel')));
      await shot(v, 'd19-oblibene-prazdne');
      await v.keyboard.press('Alt+1');
      await v.waitForSelector('.line .text:focus');
      // Příklad 1: A, B1/B2; srdíčka u B1 i B2 (Alt+L), hlavní B1; dvojice A+B1 a A+B2 se srdíčkem.
      await typeLine(v, 'verš A');
      await v.keyboard.press('Enter');
      await typeLine(v, 'verš B1');
      await v.keyboard.press('Control+Enter');
      await v.keyboard.press('Control+a');
      await typeLine(v, 'verš B2');
      await v.keyboard.press('Escape');
      await v.keyboard.press('Alt+l');
      await v.keyboard.press('Alt+ArrowDown');
      await v.keyboard.press('Alt+l');
      await v.keyboard.press('Alt+ArrowUp');
      let s = await song();
      const [l1, l2] = s.p[0].r;
      const A = s.r[l1].m;
      const [B1, B2] = s.r[l2].v;
      const [K1, K2] = await v.evaluate(`(() => {
        const D = lyriconDebug;
        const k1 = D.act({ type: 'addCombo', m: { '${l1}': '${A}', '${l2}': '${B1}' }, t: 'A+B1' }).created[0];
        const k2 = D.act({ type: 'addCombo', m: { '${l1}': '${A}', '${l2}': '${B2}' }, t: 'A+B2' }).created[0];
        D.act({ type: 'setComboHeart', combo: k1, h: true });
        D.act({ type: 'setComboHeart', combo: k2, h: true });
        return [k1, k2];
      })()`);
      await v.keyboard.press('Alt+2');
      await v.waitForSelector('#favs .fav-combo');
      check('Alt+2 = Oblíbené: obě oblíbené dvojice jako celé skupiny před prvním řádkem, v pořadí písně',
        JSON.stringify(await order()) === JSON.stringify(['K:' + K1, 'K:' + K2, 'L:' + l1, 'L:' + l2]) &&
        JSON.stringify(await v.evaluate(`[...document.querySelectorAll('${card(K2)} .fav-combo-text')].map((e) => e.firstChild.textContent)`)) === JSON.stringify(['verš A', 'verš B2']),
        JSON.stringify(await order()));
      check('Oblíbené: hlavní varianta výrazně, ostatní oblíbená menším písmem pod ní s Používat, řádek bez srdíček ztlumený',
        (await v.textContent(`[data-fav-line="${l2}"] .fav-main`)) === 'verš B1' && (await v.textContent(`[data-fav-line="${l2}"] .fav-alt-text`)) === 'verš B2' &&
        // Redesign: hlavní 20 px (lyric-fav), ostatní 17 px (lyric-s) a ztlumeně.
        (await v.evaluate(`(() => { const a = getComputedStyle(document.querySelector('[data-fav-line="${l2}"] .fav-main')); const b = getComputedStyle(document.querySelector('[data-fav-line="${l2}"] .fav-alt-text')); return parseFloat(a.fontSize) - parseFloat(b.fontSize) >= 3 && a.color !== b.color; })()`)) &&
        (await v.isVisible(`[data-fav-line="${l2}"] .fav-use`)) && (await v.getAttribute(`[data-fav-line="${l1}"]`, 'class')).includes('dim'));
      check('Oblíbené: A+B1 ✓ Použito, A+B2 s Použít',
        (await v.isVisible(`${card(K1)} .used`)) && (await v.textContent(`${card(K1)} .used`)) === '✓ Použito' && (await v.isVisible(`${card(K2)} .apply`)));
      // Přepínání jako celek.
      await v.click(`${card(K2)} .apply`);
      s = await song();
      check('Použít A+B2 v Oblíbených: dvojice jako celek, srdíčka beze změny, lišta s Vrátit',
        s.r[l2].m === B2 && s.r[l1].m === A && (await v.isVisible(`${card(K2)} .used`)) && (await v.isVisible(`${card(K1)} .apply`)) &&
        s.c.every((x) => x.h === 1) && !!s.a[B1].h && !!s.a[B2].h && !s.a[A].h && /Použita kombinace „A\+B2“\./.test(await v.textContent('#toast')),
        await v.textContent('#toast'));
      await v.click(`${card(K1)} .apply`);
      check('Použít A+B1: zpět na B1', (await song()).r[l2].m === B1 && (await v.isVisible(`${card(K1)} .used`)));
      check('nepoužívaný řádek kombinace: ○ před řádkem a text pro čtečku, používaný bez nich',
        (await v.textContent(`${card(K2)} [data-combo-line="${l2}"] .row-mark`)) === '○' &&
        /teď se používá jiné znění/.test(await v.textContent(`${card(K2)} [data-combo-line="${l2}"] .fav-combo-text .sr-only`)) &&
        (await v.textContent(`${card(K2)} [data-combo-line="${l1}"] .row-mark`)) === '' && (await v.$(`${card(K2)} [data-combo-line="${l1}"] .sr-only`)) === null);
      // Změna hlavní přímo v pohledu → editor i odkaz.
      await v.click(`[data-fav-line="${l2}"] .fav-use`);
      s = await song();
      check('Používat: hlavní varianta změněná v Oblíbených (B2 velkým písmem, B1 pod ní), fokus na řádku',
        s.r[l2].m === B2 && (await v.textContent(`[data-fav-line="${l2}"] .fav-main`)) === 'verš B2' && (await v.textContent(`[data-fav-line="${l2}"] .fav-alt-text`)) === 'verš B1' &&
        (await v.evaluate(`document.activeElement.dataset.focus === 'fav-main:${l2}'`)));
      const urlMain = await flushedUrl(v);
      const fromUrl = await v.evaluate(`LC.codec.decode(${JSON.stringify(urlMain)}).then((r) => r.song)`);
      check('změna hlavní v Oblíbených je v odkazu (hlavní B2, pohled f)', fromUrl.r[l2].m === B2 && fromUrl.ui.w === 'f');
      await v.keyboard.press('Alt+1');
      check('změna hlavní v Oblíbených se projeví v editoru', (await v.inputValue(`[data-line="${l2}"] .text`)) === 'verš B2');
      await v.click('.views button[data-view="f"]');
      // Odebrání srdíčka nezmění hlavní.
      await v.click(`[data-fav-line="${l2}"] .fav-row .heart`);
      s = await song();
      check('odebrání srdíčka hlavní varianty: hlavní zůstane B2, řádek dál v oblíbených kvůli B1, lišta „Srdíčko odebráno.“',
        s.r[l2].m === B2 && !s.a[B2].h && !!s.a[B1].h && (await v.textContent(`[data-fav-line="${l2}"] .fav-main`)) === 'verš B2' &&
        (await v.getAttribute(`[data-fav-line="${l2}"] .fav-row .heart`, 'aria-pressed')) === 'false' && /Srdíčko odebráno\./.test(await v.textContent('#toast')),
        JSON.stringify([s.r[l2].m === B2, s.a[B2].h, s.a[B1].h, await v.textContent(`[data-fav-line="${l2}"]`), await v.textContent('#toast')]));
      check('po odebrání ♥ hlavní varianty fokus na textu řádku (ne na body)', (await v.evaluate(`document.activeElement.dataset.focus === 'fav-main:${l2}'`)));
      await v.click(`[data-fav-line="${l2}"] .fav-alt .heart`);
      s = await song();
      check('odebrání srdíčka ostatní varianty: zmizí z pohledu, hlavní beze změny, řádek ztlumený',
        s.r[l2].m === B2 && !s.a[B1].h && (await v.$(`[data-fav-line="${l2}"] .fav-alt`)) === null && (await v.getAttribute(`[data-fav-line="${l2}"]`, 'class')).includes('dim'));
      check('po odebrání ♥ ostatní varianty (zmizela) fokus na textu jejího řádku', (await v.evaluate(`document.activeElement.dataset.focus === 'fav-main:${l2}'`)));
      await v.click('#toast button:has-text("Vrátit")');
      s = await song();
      check('Vrátit vrátí srdíčko', !!s.a[B1].h && s.r[l2].m === B2 && (await v.textContent(`[data-fav-line="${l2}"] .fav-alt-text`)) === 'verš B1');
      // Srdíčko kombinace nezávislé na srdíčkách řádků.
      await v.click(`${card(K1)} .heart`);
      s = await song();
      check('odebrání srdíčka kombinace: karta zmizí, srdíčka variant beze změny, Vrátit ji vrátí',
        !s.c[0].h && !!s.c[1].h && !!s.a[B1].h && (await v.$(card(K1))) === null && /odebrána z oblíbených/.test(await v.textContent('#toast')));
      check('po odebrání ♥ kombinace fokus na následujícím řádku (první řádek kombinace)', (await v.evaluate(`document.activeElement.dataset.focus === 'fav-main:${l1}'`)),
        await v.evaluate('document.activeElement.tagName + " " + (document.activeElement.dataset.focus || "")'));
      await v.click('#toast button:has-text("Vrátit")');
      check('Vrátit vrátí srdíčko kombinace', (await song()).c[0].h === 1 && (await v.$(card(K1))) !== null);
      // Jen řádky s ♥.
      await v.check('#favs .fav-only input');
      check('Jen řádky s ♥: řádek bez srdíček schovaný, kombinace a oblíbené řádky zůstanou',
        (await v.$(`[data-fav-line="${l1}"]`)) === null && (await v.$(`[data-fav-line="${l2}"]`)) !== null && (await v.$$('#favs .fav-combo')).length === 2);
      // Poslední oblíbený řádek zmizí a za ním nic není: fokus na Vrátit v liště.
      await v.click(`[data-fav-line="${l2}"] .fav-alt .heart`);
      check('Jen řádky s ♥: po odebrání ♥ posledního řádku fokus na Vrátit v liště',
        (await v.$(`[data-fav-line="${l2}"]`)) === null && (await v.evaluate(`document.activeElement.closest('#toast') !== null && document.activeElement.textContent === 'Vrátit'`)),
        await v.evaluate('document.activeElement.tagName + " " + document.activeElement.textContent'));
      await v.keyboard.press('Enter');
      await waitFor(v, `!!lyriconDebug.song().a['${B1}'].h && !!document.querySelector('[data-fav-line="${l2}"]')`);
      await shot(v, 'd20-oblibene');
      await v.uncheck('#favs .fav-only input');
      // Klik na text → Psaní na tomto řádku.
      await v.click(`[data-fav-line="${l2}"] .fav-main`);
      check('klik na text v Oblíbených: Psaní s kurzorem v tom řádku',
        (await v.evaluate('lyriconDebug.song().ui.w || "e"')) === 'e' && (await v.evaluate(`document.activeElement.dataset.focus === 'line:${l2}'`)) && (await v.isVisible('#editor')));
      await v.keyboard.press('Alt+2');
      // Reload a prázdný profil zachovají pohled.
      const urlV = await flushedUrl(v);
      await v.reload();
      await v.waitForSelector('html[data-ready="1"]');
      check('reload: pohled Oblíbené zůstane', (await v.isVisible('#favs .fav-combo')) && (await v.getAttribute('.views button[data-view="f"]', 'aria-pressed')) === 'true' && !(await v.isVisible('#editor')));
      const ctxW = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const { page: w, errors: errW } = await open(ctxW, urlV);
      check('odkaz v prázdném profilu: pohled Oblíbené, obě dvojice, hlavní B2',
        (await w.isVisible('#favs')) && (await w.$$('#favs .fav-combo')).length === 2 && (await w.textContent(`[data-fav-line="${l2}"] .fav-main`)) === 'verš B2' && (await w.evaluate('lyriconDebug.song().ui.w')) === 'f');
      check('odkaz v prázdném profilu (Oblíbené): bez chyb konzole', errW.length === 0, errW.join(' | '));
      await ctxW.close();

      // Příklad 2: čtyřřádkový refrén, A1+B1+C1+D1 a A1+B2+C2+D1 jako celé skupiny; kombinace bez variant s nápovědou.
      await v.keyboard.press('Alt+1');
      // Nová píseň se otevírá asynchronně: počkat na prázdnou píseň, ne na řádky té staré.
      await openBlank(v);
      await paste(v, '.line .text', 'Sloka jedna\nSloka dvě\n\n[Refrén]\nA1\nB1\nC1\nD1');
      await waitFor(v, 'LC.model.lineOrder(lyriconDebug.song()).length === 6');
      const ids = await v.evaluate(`(() => {
        const D = lyriconDebug;
        const [s1, s2, a, b, c, d] = LC.model.lineOrder(D.song());
        const B2 = D.act({ type: 'addVariant', line: b, x: 'B2' }).created[0];
        const C2 = D.act({ type: 'addVariant', line: c, x: 'C2' }).created[0];
        const m = (l) => D.song().r[l].m;
        const q1 = D.act({ type: 'addCombo', lines: [a, b, c, d], t: 'první' }).created[0];
        const q2 = D.act({ type: 'addCombo', m: { [a]: m(a), [b]: B2, [c]: C2, [d]: m(d) }, t: 'druhá' }).created[0];
        const q3 = D.act({ type: 'addCombo', lines: [s1, s2], t: 'pevná' }).created[0];
        for (const q of [q1, q2, q3]) D.act({ type: 'setComboHeart', combo: q, h: true });
        return { s1, s2, a, b, c, d, q1, q2, q3, ref: D.song().p[1].i, verse: D.song().p[0].i };
      })()`);
      await v.click('.views button[data-view="f"]');
      const refTexts = async () => (await mainTexts(v))[1];
      const cardTexts = (id) => v.evaluate(`[...document.querySelectorAll('${card(id)} .fav-combo-text')].map((e) => e.firstChild.textContent)`);
      check('příklad 2 v Oblíbených: obě čtveřice celé v Refrénu, před prvním řádkem',
        JSON.stringify(await cardTexts(ids.q1)) === JSON.stringify(['A1', 'B1', 'C1', 'D1']) && JSON.stringify(await cardTexts(ids.q2)) === JSON.stringify(['A1', 'B2', 'C2', 'D1']) &&
        (await v.evaluate(`document.querySelector('[data-part="${ids.ref}"].fav-part .fav-combo, [data-part="${ids.ref}"].fav-part .fav-line').dataset.combo`)) === ids.q1);
      await v.click(`${card(ids.q2)} .apply`);
      const t2 = await refTexts();
      await v.click(`${card(ids.q1)} .apply`);
      const t1 = await refTexts();
      check('příklad 2: Použít v Oblíbených vybere přesně čtveřici, A1 a D1 společné',
        JSON.stringify(t2) === JSON.stringify(['A1', 'B2', 'C2', 'D1']) && JSON.stringify(t1) === JSON.stringify(['A1', 'B1', 'C1', 'D1']), JSON.stringify([t1, t2]));
      await v.evaluate(`lyriconDebug.act({ type: 'insertLine', part: '${ids.verse}', index: 2, text: 'vložený řádek' })`);
      check('vložení řádku před refrén: karty v Oblíbených se neposunou',
        JSON.stringify(await cardTexts(ids.q2)) === JSON.stringify(['A1', 'B2', 'C2', 'D1']) && (await v.isVisible(`#favs [data-part="${ids.ref}"] .fav-combo[data-combo="${ids.q1}"]`)));
      const fixedFav = await v.textContent(`${card(ids.q3)} .hint`).catch(() => '');
      check('kombinace z řádků s jediným zněním: nápověda v Oblíbených (ostatní karty bez ní)',
        /mají jen jedno znění/.test(fixedFav) && (await v.$(`${card(ids.q1)} .hint`)) === null, fixedFav);
      await shot(v, 'd21-oblibene-refren');
      await v.keyboard.press('Alt+1');
      await v.click(`.chip[data-combo="${ids.q3}"]`);
      await v.waitForSelector('#panel .combo-card');
      check('kombinace z řádků s jediným zněním: nápověda i v kartě kombinace', /mají jen jedno znění/.test(await v.textContent('#panel .hint.fixed')));
      const chipGap = await v.evaluate(`(() => { const c = document.querySelector('.chip.on'); const a = c.querySelector('.chip-name').getBoundingClientRect(); const b = c.querySelector('.heart-mark').getBoundingClientRect(); return b.left - a.right; })()`);
      check('stisknutý čip: mezera aspoň 4 px mezi názvem a ♥', chipGap >= 3.5, String(chipGap));
      check('Oblíbené: bez chyb konzole', errV.length === 0, errV.join(' | '));
      await ctxV.close();

      // Telefon: Oblíbené ve spodní liště, Použít a Používat klepnutím, dotykové cíle 44 px.
      const ctxN = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
      const { page: n, errors: errN } = await open(ctxN, urlV);
      check('telefon: odkaz otevře Oblíbené, spodní lišta Psaní/Oblíbené/Čtení, Oblíbené stisknuté',
        (await n.isVisible('#favs .fav-combo')) && (await n.$$('.bottom-bar button')).length === 3 && (await n.getAttribute('.bottom-bar button[data-view="f"]', 'aria-pressed')) === 'true');
      const targets = await n.evaluate(`[...document.querySelectorAll('#favs .heart, #favs .fav-use, #favs .apply')].map((e) => { const r = e.getBoundingClientRect(); return Math.min(r.width, r.height); })`);
      check('telefon: srdíčka, Používat a Použít aspoň 44×44 px', targets.length >= 5 && targets.every((x) => x >= 44), JSON.stringify(targets));
      await n.tap(`[data-fav-line="${l2}"] .fav-use`);
      check('telefon: Používat klepnutím změní hlavní', (await n.evaluate(`lyriconDebug.song().r['${l2}'].m`)) === B1 && (await n.isVisible(`${card(K1)} .used`)));
      await n.tap(`${card(K2)} .apply`);
      check('telefon: Použít klepnutím přepne dvojici', (await n.evaluate(`lyriconDebug.song().r['${l2}'].m`)) === B2 && (await n.isVisible(`${card(K2)} .used`)));
      await n.waitForTimeout(450);
      await shot(n, 'm15-oblibene-telefon');
      const used = await n.evaluate(`(() => { const u = document.querySelector('[data-fav-line="${l2}"] .fav-used'); const w = u.querySelector('.word'); return { word: w && getComputedStyle(w).display !== 'none' ? w.textContent : '', dot: getComputedStyle(u.querySelector('.dot')).display, fit: u.scrollWidth <= u.clientWidth }; })()`);
      check('telefon: místo samotné tečky slovo „používám“ (vejde se), tečka skrytá', used.word === 'používám' && used.dot === 'none' && used.fit, JSON.stringify(used));
      // Dlouhý název kombinace na 360 px: Použít se nesmrskne, zalomí se název.
      await n.setViewportSize({ width: 360, height: 800 });
      await n.evaluate(`lyriconDebug.act({ type: 'renameCombo', combo: '${K1}', t: 'Kratší refrén s rozbřeskem a tmou' })`);
      await n.waitForSelector(`${card(K1)} .apply`);
      const apply = await n.evaluate(`(() => { const b = document.querySelector('${card(K1)} .apply'); const nm = document.querySelector('${card(K1)} .fav-combo-name'); const r = b.getBoundingClientRect(); return { w: r.width, full: b.scrollWidth <= b.clientWidth, right: r.right, vw: innerWidth, nameLines: Math.round(nm.getBoundingClientRect().height / parseFloat(getComputedStyle(nm).lineHeight || '20')), noScroll: document.documentElement.scrollWidth <= innerWidth }; })()`);
      check('telefon 360 px, název ~35 znaků: Použít celé (nesmrskne se), název se zalomí, bez vodorovného posuvu',
        apply.full && apply.w >= 70 && apply.right <= apply.vw && apply.noScroll && (await n.textContent(`${card(K1)} .apply`)) === 'Použít', JSON.stringify(apply));
      await n.locator(card(K1)).scrollIntoViewIfNeeded();
      await shot(n, 'm16-oblibene-dlouhy-nazev-360');
      await n.tap('.bottom-bar button[data-view="e"]');
      check('telefon: spodní lišta přepne do Psaní', (await n.isVisible('#editor')) && (await n.inputValue(`[data-line="${l2}"] .text`)) === 'verš B2');
      check('Oblíbené telefon: bez chyb konzole', errN.length === 0, errN.join(' | '));
      await ctxN.close();
    }
    // ---------- 16. Spolupráce (krok 5, UX 8, 8.1, 10): poznámky s iniciálami, Sdílet, soubor, dvě karty, chyby ----------
    {
      const os = require('node:os');
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lyricon-smoke-'));
      const songOf = (pg) => pg.evaluate('lyriconDebug.song()');
      const decodeIn = async (pg, url) => (await pg.evaluate(`LC.codec.decode(${JSON.stringify(url)})`)).song;
      /** Otevře editor poznámky varianty v panelu a napíše text (a podpis). */
      async function variantNote(pg, vid, text, sign) {
        await pg.click(`.variant[data-variant="${vid}"] .note-btn`);
        await pg.waitForSelector(`[data-note-editor="v:${vid}"] .note-area`);
        await pg.click(`[data-note-editor="v:${vid}"] .note-area`);
        await pg.keyboard.press('Control+End');
        await pg.keyboard.type(text);
        if (sign !== undefined) {
          await pg.click(`[data-note-editor="v:${vid}"] .note-sign`);
          await pg.keyboard.press('Control+a');
          await pg.keyboard.type(sign);
        }
      }
      async function shareUrl(pg) {
        await pg.click('#share');
        await pg.waitForSelector('.share-dialog');
        const url = await pg.inputValue('.share-url');
        return url;
      }
      async function closeDialog(pg) {
        await pg.keyboard.press('Escape');
        await waitFor(pg, "!document.querySelector('dialog[open]')", 3000);
      }

      // --- Tomáš: píseň, poznámka s iniciálami, vzkaz k písni ---
      const ctxM = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      const { page: m, errors: errM } = await open(ctxM, fileUrl);
      await m.waitForSelector('.line .text');
      await typeLine(m, 'Na nádraží svítí lampa');
      await m.keyboard.press('Enter');
      await typeLine(m, 'vlak už dávno odjel pryč');
      await m.fill('#title', 'Noční vlak');
      let sm = await songOf(m);
      const [L1, L2] = sm.p[0].r;
      const V2 = sm.r[L2].m;
      await m.click(`[data-line="${L2}"] .text`);
      await m.click(`.variant[data-variant="${V2}"] .note-btn`);
      await m.waitForSelector('.note-editor .note-area');
      check('poznámka: první poznámka ukáže tip k podpisu, pole Podpis je prázdné s „např. TK“',
        (await m.isVisible('.note-tip')) && /Podepiš se iniciálami/.test(await m.textContent('.note-tip')) && (await m.inputValue('.note-sign')) === '' && (await m.getAttribute('.note-sign', 'placeholder')) === 'např. TK' &&
        (await m.getAttribute('.note-sign', 'aria-label')) === 'Tvoje iniciály (poznámky a hlasy)');
      await m.keyboard.type('rytmus sedí,\nrým slabší');
      await m.click('.note-sign');
      await m.keyboard.type('t. k.');
      check('Podpis: „t. k.“ → „TK“ (tečky a mezery se tiše zahodí, velká písmena)', (await m.inputValue('.note-sign')) === 'TK');
      sm = await songOf(m);
      check('poznámka varianty s iniciálami v písni (n, nb)', sm.a[V2].n === 'rytmus sedí,\nrým slabší' && sm.a[V2].nb === 'TK', JSON.stringify(sm.a[V2]));
      await m.click('.note-done');
      check('Hotovo zavře editor, poznámka se štítkem (TK) před textem, čtečka „Poznámka od TK: …“',
        (await m.textContent(`.variant[data-variant="${V2}"] .note .sign-tag`)) === 'TK' &&
        /^Poznámka od TK: rytmus sedí,\nrým slabší/.test(await m.getAttribute(`.variant[data-variant="${V2}"] .note`, 'aria-label')));
      check('💬 na konci řádku s poznámkou (ikona bubliny), popisek řádku „… poznámka“', !!(await m.$(`[data-line="${L2}"] .note-mark svg.ico-note`)) &&
        /poznámka/.test(await m.getAttribute(`[data-line="${L2}"] .text`, 'aria-label')) && (await m.evaluate(`document.querySelector('[data-line="${L1}"] .note-mark').childElementCount`)) === 0);
      const tagStyle = await m.evaluate(`(() => { const t = document.querySelector('.sign-tag'); const c = getComputedStyle(t); return { h: t.getBoundingClientRect().height, fw: c.fontWeight, fs: c.fontSize, color: c.color, border: c.borderTopColor, radius: parseFloat(c.borderTopLeftRadius) }; })()`);
      check('štítek iniciál: 20 px, 12 px tučně, rámeček --border #7d84a1, text --text, kulatý', Math.round(tagStyle.h) === 20 && Number(tagStyle.fw) >= 700 && tagStyle.fs === '12px' && tagStyle.border === 'rgb(125, 132, 161)' && tagStyle.color === 'rgb(20, 27, 61)' && tagStyle.radius >= 8, JSON.stringify(tagStyle));
      // Vzkaz k písni přes Píseň v hlavičce → + Napsat vzkaz k písni, Podpis předvyplněný.
      await m.click('#song-btn');
      await m.click('#panel [data-focus="note-add:s"]');
      await m.waitForSelector('[data-note-editor="s"] .note-area');
      check('vzkaz k písni: Píseň v hlavičce → + Napsat vzkaz k písni otevře editor, Podpis předvyplněný TK, tip už ne',
        (await m.inputValue('[data-note-editor="s"] .note-sign')) === 'TK' && !(await m.isVisible('.note-tip')));
      await m.keyboard.type('Jano, zkus prosím druhý řádek.');
      await m.keyboard.press('Escape');
      sm = await songOf(m);
      check('vzkaz k písni s iniciálami TK, Esc zavře editor a vrátí fokus na vzkaz', sm.n === 'Jano, zkus prosím druhý řádek.' && sm.nb === 'TK' &&
        (await m.evaluate(`document.activeElement.dataset.focus === 'note-show:s'`)));
      const rep16 = await storageReport(m);
      check('podpis je v localStorage jako URL (#podpis=TK), všechny hodnoty jsou URL',
        rep16.some((x) => x.k === 'lyricon:sign') && rep16.every((x) => x.ok) && /#podpis=TK$/.test(await m.evaluate(`localStorage.getItem('lyricon:sign')`)), JSON.stringify(rep16));
      // Kombinace s poznámkou.
      await m.evaluate(`lyriconDebug.act({ type: 'addCombo', lines: ['${L1}', '${L2}'], t: 'Původní dvojice' })`);
      sm = await songOf(m);
      const K = sm.c[0].i;
      await m.evaluate(`lyriconDebug.act({ type: 'setComboHeart', combo: '${K}', h: true })`);
      await m.click(`.combo-open[data-combo="${K}"]`);
      await m.click('.combo-menu');
      await m.click('.menu button:has-text("Poznámka")');
      await m.waitForSelector(`[data-note-editor="c:${K}"] .note-area`);
      await m.keyboard.type('lepší do druhé sloky');
      await m.click('.note-done');
      check('poznámka ke kombinaci z menu ⋯ → Poznámka, se štítkem TK v kartě', (await m.textContent(`.combo-card .note .sign-tag`)) === 'TK' && /lepší do druhé sloky/.test(await m.textContent('.combo-card .note')));
      await m.click('button[data-view="f"]');
      check('Oblíbené: poznámka oblíbené kombinace se štítkem TK', (await m.textContent(`.fav-combo[data-combo="${K}"] .note`)).includes('lepší do druhé sloky') && (await m.textContent(`.fav-combo[data-combo="${K}"] .sign-tag`)) === 'TK');
      const rowMark = await m.evaluate(`(() => { const r = document.querySelector('.fav-combo-rows .row-mark'); return r ? getComputedStyle(r).alignSelf : 'none'; })()`);
      check('drobnost z kroku 4: ○ v kartě kombinace align-self: center', rowMark === 'center', rowMark);
      await m.click('button[data-view="e"]');
      await m.click(`[data-line="${L2}"] .text`);
      await shot(m, 'd22-poznamky-inicialy');
      const oldUrl = await shareUrl(m);
      check('Sdílet: upozornění podle UX (odkaz, QR kód i soubor, i s iniciálami), délka odkazu',
        /Kdo dostane odkaz, QR kód nebo soubor, uvidí celou píseň: i nepoužívané varianty, srdíčka, kombinace, poznámky \(i s iniciálami\) a štítky\. Nic z toho není šifrované\./.test(await m.textContent('.share-warn')) &&
        (await m.textContent('.share-len')).replace(/\u00a0/g, ' ') === `Odkaz má ${String(oldUrl.length).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} znaků.` &&
        !(await m.$('.share-long')) && (await m.isVisible('.share-more .share-file:not(.primary)')) && (await m.isVisible('.share-txt button')));
      await shot(m, 'd23-sdilet');
      // Soubor s celým stavem (tlačítko „Stáhnout soubor“ v řádku Další způsoby sdílení).
      const [dl] = await Promise.all([m.waitForEvent('download'), m.click('.share-file')]);
      const filePath = path.join(tmp, dl.suggestedFilename());
      await dl.saveAs(filePath);
      const fileText = fs.readFileSync(filePath, 'utf8');
      const fileObj = JSON.parse(fileText);
      check('soubor „noční-vlak.lyricon“: čitelný JSON {format, v, song} se stejnou písní i poznámkami',
        dl.suggestedFilename() === 'noční-vlak.lyricon' && fileObj.format === 'lyricon' && fileObj.v === 1 && fileObj.song.id === sm.id && fileObj.song.a[V2].nb === 'TK' && fileText.includes('rytmus sedí'), dl.suggestedFilename());
      await closeDialog(m);
      check('Tomáš: bez chyb konzole', errM.length === 0, errM.join(' | '));

      // --- Spoluautorka v prázdném profilu: alternativa + poznámka s iniciálami, vrátí nový odkaz ---
      const ctxJ = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      const { page: j, errors: errJ } = await open(ctxJ, oldUrl);
      check('prázdný profil: lišta „otevřena z odkazu“ + „Vzkaz k písni od TK: …“ [Zobrazit]',
        /otevřena z odkazu/.test(await j.textContent('#notice')) && (await j.textContent('#notice .song-note .notice-text')) === 'Vzkaz k písni od TK: Jano, zkus prosím druhý řádek.');
      await shot(j, 'd24-vzkaz-z-odkazu');
      await j.click('#notice .song-note button:has-text("Zobrazit")');
      check('[Zobrazit] otevře panel Píseň se vzkazem (TK)', (await j.textContent('#panel [data-focus="note-show:s"] .sign-tag')) === 'TK');
      await j.click(`[data-line="${L1}"] .text`);
      await j.keyboard.press('Control+Enter');
      await j.keyboard.press('Control+a');
      await typeLine(j, 'Na peróně bliká lampa');
      await j.keyboard.press('Escape');
      let sj = await songOf(j);
      const V1b = sj.r[L1].v[1];
      await variantNote(j, V1b, 'tohle zní líp');
      check('spoluautorka: Podpis prázdný (ne Tomášův), tip k podpisu', (await j.inputValue(`[data-note-editor="v:${V1b}"] .note-sign`)) === '' && (await j.isVisible('.note-tip')));
      await j.click(`[data-note-editor="v:${V1b}"] .note-sign`);
      await j.keyboard.type('jn');
      await j.click('.note-done');
      sj = await songOf(j);
      check('spoluautorka: poznámka k nové variantě s iniciálami JN', sj.a[V1b].n === 'tohle zní líp' && sj.a[V1b].nb === 'JN');
      // Úprava cizí poznámky: upozornění, podpis se přepne až změnou textu, Zpět vrátí původní.
      await j.click(`[data-line="${L2}"] .text`);
      await j.click(`.variant[data-variant="${V2}"] .note`);
      await j.waitForSelector(`[data-note-editor="v:${V2}"]`);
      check('cizí poznámka: „Píše TK – tvou úpravou se podepíšeš ty.“, jen kliknutí podpis nemění',
        (await j.textContent(`[data-note-editor="v:${V2}"] .note-warn`)) === 'Píše TK – tvou úpravou se podepíšeš ty.' && (await songOf(j)).a[V2].nb === 'TK');
      // Změna Podpisu (i přes stejné iniciály jako autor poznámky) cizí poznámku nepřepodepíše (UX 8.1).
      await j.fill(`[data-note-editor="v:${V2}"] .note-sign`, 'TK');
      await j.fill(`[data-note-editor="v:${V2}"] .note-sign`, 'JN');
      check('cizí poznámka: změna Podpisu bez změny textu podpis poznámky nemění', (await songOf(j)).a[V2].nb === 'TK', JSON.stringify((await songOf(j)).a[V2]));
      await j.click(`[data-note-editor="v:${V2}"] .note-area`);
      await shot(j, 'd25-cizi-poznamka');
      await j.keyboard.press('Control+End');
      await j.keyboard.type(' – souhlas');
      sj = await songOf(j);
      check('po první změně textu nese poznámka JN, upozornění zmizí', sj.a[V2].nb === 'JN' && sj.a[V2].n.endsWith(' – souhlas') && !(await j.isVisible(`[data-note-editor="v:${V2}"] .note-warn`)));
      await j.keyboard.press('Control+z');
      sj = await songOf(j);
      check('Zpět vrátí text i původní podpis TK', sj.a[V2].n === 'rytmus sedí,\nrým slabší' && sj.a[V2].nb === 'TK', JSON.stringify(sj.a[V2]));
      await j.click(`[data-note-editor="v:${V2}"] .note-area`);
      await j.keyboard.press('Control+End');
      await j.keyboard.type(' Souhlas.');
      await j.keyboard.press('Escape');
      const newUrl = await shareUrl(j);
      await closeDialog(j);
      check('spoluautorka: bez chyb konzole', errJ.length === 0, errJ.join(' | '));
      const sNew = await decodeIn(j, newUrl);
      // Starý a nový odkaz současně v dalších prázdných profilech.
      const ctxO = await browser.newContext();
      const { page: po } = await open(ctxO, oldUrl);
      const ctxN2 = await browser.newContext();
      const { page: pn } = await open(ctxN2, newUrl);
      const so = await songOf(po);
      const sn = await songOf(pn);
      check('starý odkaz dál ukazuje starý stav (1 varianta, poznámka TK)', so.r[L1].v.length === 1 && so.a[V2].nb === 'TK' && so.a[V2].n === 'rytmus sedí,\nrým slabší' && !so.a[V1b]);
      check('nový odkaz ukazuje nový stav (alternativa, poznámky JN)', sn.r[L1].v.length === 2 && sn.a[V1b].nb === 'JN' && sn.a[V2].nb === 'JN' && sn.a[V2].n.endsWith('Souhlas.'));
      check('starý i nový odkaz jsou lc1 (iniciály nemění verzi odkazu)', /#lc1\./.test(oldUrl) && /#lc1\./.test(newUrl));
      await ctxO.close();
      await ctxN2.close();

      // --- Vrácený odkaz ručně v knihovně Tomáše (cizí file:// cesta) → kopie, původní beze změny ---
      const origStored = (await m.evaluate(`LC.codec.decode(localStorage.getItem('lyricon:song:' + '${sm.id}')).then((d) => LC.canon.stringify({ ...d.song, ui: undefined }))`));
      await m.click('.import-song');
      await m.waitForSelector('.import-dialog');
      await shot(m, 'd26-vlozit-odkaz');
      await m.fill('.import-link', 'file:///C:/Users/jana/Hudba/lyricon/index.html#' + newUrl.split('#')[1]);
      await m.click('.import-dialog button:has-text("Otevřít")');
      // Moje píseň s nabídkou sloučení (smoke 27); tady jako dřív Otevřít jako kopii.
      await waitFor(m, `lyriconDebug.merge().pending && lyriconDebug.song().id === '${sm.id}'`);
      await m.click('#notice button:has-text("Otevřít jako kopii")');
      await waitFor(m, `lyriconDebug.song().o === '${sm.id}'`);
      const back = await songOf(m);
      check('Vložit odkaz s cizí file:// cestou: nová kopie s příponou, lišta „Otevřít moji verzi“, původní beze změny',
        back.id !== sm.id && /^Noční vlak \(z odkazu \d+\. \d+\.\)$/.test(back.t) && /nová kopie/.test(await m.textContent('#notice')) &&
        (await m.isVisible('#notice button:has-text("Otevřít moji verzi")')) && (await m.evaluate(`LC.codec.decode(localStorage.getItem('lyricon:song:' + '${sm.id}')).then((d) => LC.canon.stringify({ ...d.song, ui: undefined }))`)) === origStored);
      check('kopie: poznámky spoluautorky se štítkem JN v kartě', await m.evaluate(`(() => { const s = lyriconDebug.song(); return s.a['${V1b}'].nb === 'JN'; })()`));
      await m.click(`[data-line="${L1}"] .text`);
      check('kopie: v panelu řádku štítek JN u nové varianty', (await m.textContent(`.variant[data-variant="${V1b}"] .sign-tag`)) === 'JN');
      await shot(m, 'd27-kopie-z-odkazu-poznamky');
      await m.goBack();
      await waitFor(m, `lyriconDebug.song().id === '${sm.id}'`);
      const backStored = await m.evaluate(`LC.codec.decode(localStorage.getItem('lyricon:song:' + '${sm.id}')).then((d) => LC.canon.stringify({ ...d.song, ui: undefined }))`);
      check('Zpět v prohlížeči po Vložit odkaz vrátí původní píseň', backStored === origStored, backStored === origStored ? '' : backStored.slice(0, 200) + ' ≠ ' + origStored.slice(0, 200));
      // Jen fragment (bez adresy) → stejná píseň, nic nového.
      const nLib = (await m.evaluate('lyriconDebug.library()')).length;
      await m.click('.import-song');
      await m.fill('.import-link', oldUrl.split('#')[1]);
      await m.keyboard.press('Enter');
      await waitFor(m, "!document.querySelector('dialog[open]')");
      check('Vložit jen část za # (stejný stav) otevře uloženou píseň, nic nového nevznikne', (await m.evaluate('lyriconDebug.library()')).length === nLib && (await m.evaluate('lyriconDebug.song().id')) === sm.id);
      // Chyby ve Vložit: poškozený, novější verze, cizí soubor.
      await m.click('.import-song');
      await m.fill('.import-link', oldUrl.slice(0, oldUrl.length - 40));
      await m.click('.import-dialog button:has-text("Otevřít")');
      await m.waitForSelector('.import-error:not(.hidden)');
      check('Vložit zkrácený odkaz: „Odkaz se nepodařilo otevřít. Je asi zkrácený nebo poškozený…“ v dialogu', /^Odkaz se nepodařilo otevřít\. Je asi zkrácený nebo poškozený\. Požádej o nový odkaz nebo o soubor s písní\.$/.test(await m.textContent('.import-error')));
      await m.fill('.import-link', 'https://example.org/#lc2.z.H4sIAAAA');
      await m.click('.import-dialog button:has-text("Otevřít")');
      await waitFor(m, `/novější verze/.test(document.querySelector('.import-error').textContent)`);
      check('Vložit odkaz z novější verze: „Tenhle odkaz je z novější verze Lyricon. Aktualizuj aplikaci…“', (await m.textContent('.import-error')) === 'Tenhle odkaz je z novější verze Lyricon. Aktualizuj aplikaci a zkus to znovu.');
      const junk = path.join(tmp, 'nakup.lyricon');
      fs.writeFileSync(junk, 'mléko, rohlíky');
      await m.setInputFiles('.import-file', junk);
      await waitFor(m, `/soubor s písní Lyricon/.test(document.querySelector('.import-error').textContent)`);
      check('špatný soubor: „Tohle není záloha ani soubor s písní Lyricon. Vyber soubor, který končí na .lyricon-knihovna nebo .lyricon.“ (UX v1.1 7.3)',
        (await m.textContent('.import-error')) === 'Tohle není záloha ani soubor s písní Lyricon. Vyber soubor, který končí na .lyricon-knihovna nebo .lyricon.', await m.textContent('.import-error'));
      await shot(m, 'd28-vlozit-spatny-soubor');
      // Hluboce vnořený JSON (RangeError při zpracování): text pro soubor, ne pro odkaz.
      const deep = path.join(tmp, 'hluboky.lyricon');
      fs.writeFileSync(deep, '{"format":"lyricon","v":1,"song":{"x":' + '['.repeat(200000) + ']'.repeat(200000) + '}}');
      await m.setInputFiles('.import-file', deep);
      await waitFor(m, `/Soubor se nepodařilo otevřít/.test(document.querySelector('.import-error').textContent)`);
      check('hluboce vnořený soubor: „Soubor se nepodařilo otevřít. Je asi poškozený…“ (ne text pro odkaz)',
        (await m.textContent('.import-error')) === 'Soubor se nepodařilo otevřít. Je asi poškozený. Požádej o nový soubor nebo odkaz.', await m.textContent('.import-error'));
      await closeDialog(m);

      // --- Soubor tam a zpět v prázdném profilu (výběr i přetažení) ---
      const ctxF2 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      const { page: fp, errors: errFp } = await open(ctxF2, fileUrl);
      await fp.click('.import-song');
      await fp.setInputFiles('.import-file', filePath);
      await waitFor(fp, `lyriconDebug.song().id === '${sm.id}'`);
      check('soubor .lyricon (výběr): píseň se otevře v prázdném profilu, stejný obsah i poznámky, uloží se jako URL',
        (await content(fp)) === (await m.evaluate('(() => { const s = lyriconDebug.song(); return LC.canon.contentKey(s) + "|" + s.t; })()')) &&
        /otevřena z odkazu/.test(await fp.textContent('#notice')) && (await storageReport(fp)).every((x) => x.ok));
      // Přetažení souboru (jiná verze: z nového odkazu) na stránku → dialog Vložit → kopie.
      const dropText = await j.evaluate('LC.codec.encodeFile(lyriconDebug.song())');
      await fp.evaluate((t) => {
        const dt = new DataTransfer();
        dt.items.add(new File([t], 'od-jany.lyricon', { type: 'application/json' }));
        document.querySelector('#editor').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
      }, dropText);
      await waitFor(fp, `lyriconDebug.merge().pending`);
      check('soubor přetažený na stránku: jiná verze mé písně → nabídka sloučení', /tvoji píseň|tvojí písní|tvoje píseň/i.test(await fp.textContent('#notice')), await fp.textContent('#notice'));
      await fp.click('#notice button:has-text("Otevřít jako kopii")');
      await waitFor(fp, `lyriconDebug.song().o === '${sm.id}'`);
      check('soubor přetažený na stránku: Otevřít jako kopii → kopie z odkazu', /nová kopie/.test(await fp.textContent('#notice')));
      check('soubor: bez chyb konzole', errFp.length === 0, errFp.join(' | '));
      await ctxF2.close();
      await ctxJ.close();

      // --- Dvě karty: CAS ---
      const ctxT = await browser.newContext();
      const { page: t1, errors: errT1 } = await open(ctxT, fileUrl);
      await t1.waitForSelector('.line .text');
      await typeLine(t1, 'společný řádek');
      const tUrl = await flushedUrl(t1);
      const tId = (await songOf(t1)).id;
      const { page: t2, errors: errT2 } = await open(ctxT, tUrl);
      check('dvě karty: druhá karta otevře uloženou píseň (žádná kopie)', (await songOf(t2)).id === tId && !(await songOf(t2)).f);
      await t1.click('.line .text');
      await t1.keyboard.press('End');
      await typeLine(t1, ' z karty 1');
      await flushedUrl(t1);
      await waitFor(t2, `/změnila v jiné kartě/.test(document.querySelector('#notice').textContent)`);
      check('dvě karty: nečinná karta nabídne „Načíst změny“', await t2.isVisible('#notice button:has-text("Načíst změny")'));
      // Karta 2 přesto píše do starší verze → nepřepíše kartu 1, uloží kopii.
      await t2.click('.line .text');
      await t2.keyboard.press('End');
      await typeLine(t2, ' z karty 2');
      await flushedUrl(t2);
      const st2 = await songOf(t2);
      const origT = await decodeIn(t2, await t2.evaluate(`localStorage.getItem('lyricon:song:${tId}')`));
      check('dvě karty: souběžná úprava nepřepíše novější verzi (v úložišti zůstane text z karty 1)', LC_text(origT) === 'společný řádek z karty 1', LC_text(origT));
      check('dvě karty: změny karty 2 jsou kopie (nové id, název „… (souběžná úprava …)“), lišta to ohlásí',
        st2.id !== tId && st2.o === tId && /\(souběžná úprava \d+\. \d+\.\)$/.test(st2.t) && LC_text(st2) === 'společný řádek z karty 2' &&
        /Píseň mezitím změnila jiná karta\. Aby se nic nepřepsalo, změny z této karty jsou uložené jako kopie/.test(await t2.textContent('#notice')) &&
        (await t2.evaluate(`localStorage.getItem('lyricon:song:${st2.id}')`)) !== null, `${st2.id} ${st2.t}`);
      check('dvě karty: kopie má nové UUID', UUID_RE.test(st2.id), st2.id);
      await shot(t2, 'd29-dve-karty-kopie');
      await typeLine(t2, '!');
      await flushedUrl(t2);
      check('dvě karty: další psaní v kartě 2 jde do kopie, původní píseň beze změny',
        LC_text(await decodeIn(t2, await t2.evaluate(`localStorage.getItem('lyricon:song:${tId}')`))) === 'společný řádek z karty 1' &&
        LC_text(await decodeIn(t2, await t2.evaluate(`localStorage.getItem('lyricon:song:${st2.id}')`))) === 'společný řádek z karty 2!');
      await t2.click('#notice button:has-text("Otevřít verzi z jiné karty")');
      await waitFor(t2, `lyriconDebug.song().id === '${tId}'`);
      check('lišta souběhu: „Otevřít verzi z jiné karty“ otevře původní píseň', LC_text(await songOf(t2)) === 'společný řádek z karty 1');
      // Načíst změny: nečinná karta převezme novější verzi, nic nevznikne.
      await t1.click('.line .text');
      await t1.keyboard.press('End');
      await typeLine(t1, '.');
      await flushedUrl(t1);
      await waitFor(t2, `!!document.querySelector('#notice button') && /Načíst změny/.test(document.querySelector('#notice').textContent)`);
      const libBefore = (await t2.evaluate('lyriconDebug.library()')).length;
      await t2.click('#notice button:has-text("Načíst změny")');
      await waitFor(t2, `lyriconDebug.song().a[lyriconDebug.song().r[lyriconDebug.song().p[0].r[0]].m].x === 'společný řádek z karty 1.'`);
      await typeLine(t2, '');
      await t2.click('.line .text');
      await t2.keyboard.press('End');
      await typeLine(t2, '?');
      await flushedUrl(t2);
      check('Načíst změny: karta převezme novější verzi a další úprava ji normálně uloží (žádná kopie)',
        (await songOf(t2)).id === tId && LC_text(await decodeIn(t2, await t2.evaluate(`localStorage.getItem('lyricon:song:${tId}')`))) === 'společný řádek z karty 1.?' &&
        (await t2.evaluate('lyriconDebug.library()')).length === libBefore,
        `${(await songOf(t2)).id}/${tId} ${LC_text(await decodeIn(t2, await t2.evaluate(`localStorage.getItem('lyricon:song:${tId}')`)))} ${(await t2.evaluate('lyriconDebug.library()')).length}/${libBefore} ${await t2.textContent('#notice')}`);
      // Načíst změny s rozepsanou změnou v této kartě: nenačte se, změna se uloží jako kopie s lištou souběhu.
      // Karta 1 nejdřív převezme verzi karty 2 (jinak by sama psala do starší verze).
      await waitFor(t1, `!!document.querySelector('#notice button') && /Načíst změny/.test(document.querySelector('#notice').textContent)`);
      await t1.click('#notice button:has-text("Načíst změny")');
      await waitFor(t1, `lyriconDebug.song().a[lyriconDebug.song().r[lyriconDebug.song().p[0].r[0]].m].x === 'společný řádek z karty 1.?'`);
      await t1.click('.line .text');
      await t1.keyboard.press('End');
      await typeLine(t1, '#');
      await flushedUrl(t1);
      await waitFor(t2, `!!document.querySelector('#notice button') && /Načíst změny/.test(document.querySelector('#notice').textContent)`);
      await t2.evaluate(`(() => {
        lyriconDebug.act({ type: 'setTitle', t: 'rozepsáno v kartě 2' });
        [...document.querySelectorAll('#notice button')].find((b) => b.textContent === 'Načíst změny').click();
      })()`);
      await waitFor(t2, `lyriconDebug.song().id !== '${tId}'`);
      const st3 = await songOf(t2);
      check('Načíst změny s rozepsanou změnou: nic se nepřepíše, změna je kopie a lišta souběhu to ohlásí',
        st3.o === tId && /^rozepsáno v kartě 2 \(souběžná úprava/.test(st3.t) && LC_text(st3) === 'společný řádek z karty 1.?' &&
        LC_text(await decodeIn(t2, await t2.evaluate(`localStorage.getItem('lyricon:song:${tId}')`))) === 'společný řádek z karty 1.?#' &&
        /uložené jako kopie/.test(await t2.textContent('#notice')), `${st3.t} ${LC_text(st3)} ${await t2.textContent('#notice')}`);
      check('dvě karty: bez chyb konzole', errT1.length === 0 && errT2.length === 0, errT1.concat(errT2).join(' | '));
      await ctxT.close();

      // --- Chybové stavy při otevření z adresy: příliš velký, zkrácený; plná kvóta ---
      const ctxE2 = await browser.newContext();
      // Gzip bomba: krátký odkaz, po rozbalení přes 2 MiB.
      const bigJson = JSON.stringify({ id: 'velkapisen', t: 'x'.repeat(10), u: 1, nx: 4, p: [], r: {}, a: {}, pad: 'y'.repeat(2.2 * 1024 * 1024) });
      const bigFrag = 'lc1.z.' + require('node:zlib').gzipSync(Buffer.from(bigJson, 'utf8')).toString('base64url');
      const { page: e1, errors: errE1 } = await open(ctxE2, fileUrl + '#' + bigFrag);
      await e1.waitForSelector('.error-dialog');
      check('příliš velký obsah: dialog „Odkaz je příliš velký na otevření. Požádej o soubor s písní.“, nic se nezapíše',
        /Odkaz je příliš velký na otevření\.\s*Požádej o soubor s písní\./.test(await e1.textContent('.error-dialog')) && (await e1.evaluate('localStorage.length')) === 0, errE1.join(' | '));
      await e1.close();
      const { page: e2 } = await open(ctxE2, oldUrl.slice(0, Math.floor(oldUrl.length * 0.6)));
      await e2.waitForSelector('.error-dialog');
      check('zkrácený odkaz z adresy: dialog „Odkaz se nepodařilo otevřít…“', /Odkaz se nepodařilo otevřít\./.test(await e2.textContent('.error-dialog')) && (await e2.evaluate('localStorage.length')) === 0);
      await shot(e2, 'd30-zkraceny-odkaz');
      await e2.close();
      await ctxE2.close();
      const ctxQ = await browser.newContext();
      await ctxQ.addInitScript(() => {
        const orig = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) {
          if (window.__quota && String(k).startsWith('lyricon:song:')) {
            throw new DOMException('Plné úložiště', 'QuotaExceededError');
          }
          return orig.call(this, k, v);
        };
      });
      const { page: q, errors: errQ } = await open(ctxQ, fileUrl);
      await q.waitForSelector('.line .text');
      await typeLine(q, 'před plným úložištěm');
      await flushedUrl(q);
      await q.evaluate('window.__quota = true');
      await typeLine(q, ' a po něm');
      const qUrl = await flushedUrl(q);
      check('plná kvóta: trvalá červená lišta s texty UX, [Stáhnout soubor s písní] [Uvolnit místo], bez ×',
        (await q.textContent('#notice .notice-text')) === 'Nedaří se ukládat – úložiště prohlížeče je plné. Poslední změny zatím nejsou uložené.' &&
        (await q.getAttribute('#notice', 'class')).includes('error') && (await q.isVisible('#notice button:has-text("Stáhnout soubor s písní")')) &&
        (await q.isVisible('#notice button:has-text("Uvolnit místo")')) && !(await q.$('#notice .close')));
      check('plná kvóta: píseň zůstane v paměti i v adrese', LC_text(await decodeIn(q, qUrl)) === 'před plným úložištěm a po něm');
      await shot(q, 'd31-plna-kvota');
      const [qdl] = await Promise.all([q.waitForEvent('download'), q.click('#notice button:has-text("Stáhnout soubor s písní")')]);
      check('plná kvóta: Stáhnout soubor s písní stáhne .lyricon s posledními změnami', qdl.suggestedFilename().endsWith('.lyricon'));
      await q.click('#notice button:has-text("Uvolnit místo")');
      check('plná kvóta: Uvolnit místo otevře knihovnu', await q.evaluate(`document.body.classList.contains('lib-open')`));
      await q.evaluate('window.__quota = false');
      await q.click('.line .text');
      await q.keyboard.press('End');
      await typeLine(q, '!');
      await flushedUrl(q);
      check('plná kvóta: po uvolnění se zase uloží a lišta zmizí', (await q.isHidden('#notice')) && (await q.textContent('#status')) === 'Uloženo');
      check('kvóta: bez chyb konzole', errQ.length === 0, errQ.join(' | '));
      await ctxQ.close();

      // --- Dlouhý odkaz nad LONG_URL: varování a výrazná nabídka souboru ---
      const ctxL = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      const { page: lp, errors: errL } = await open(ctxL, fileUrl);
      await lp.waitForSelector('.line .text');
      await lp.evaluate(`(() => {
        let x = 7; const rnd = () => (x = (x * 1103515245 + 12345) % 2147483648) / 2147483648;
        const syl = ['ka', 'lo', 'vě', 'ří', 'mu', 'tsch', 'án', 'oř', 'ze', 'bi', 'ný', 'dé', 'pr', 'ců', 'ho', 'št'];
        const word = () => Array.from({ length: 1 + Math.floor(rnd() * 4) }, () => syl[Math.floor(rnd() * syl.length)]).join('');
        const parts = Array.from({ length: 24 }, (_, i) => ({ t: 'Sloka ' + (i + 1), lines: Array.from({ length: 10 }, () => Array.from({ length: 7 }, word).join(' ')) }));
        lyriconDebug.act({ type: 'insertParts', index: 0, parts });
      })()`);
      const longUrl = await shareUrl(lp);
      check('dlouhý odkaz (> 8 000 znaků): „Odkaz je dlouhý, ne všude projde.“ a výrazné Stáhnout soubor',
        longUrl.length > 8000 && /Odkaz je dlouhý, ne všude projde\./.test(await lp.textContent('.share-long')) && (await lp.isVisible('.share-more .share-file.primary')) &&
        (await lp.textContent('.share-more .share-file')) === 'Stáhnout soubor', String(longUrl.length));
      await shot(lp, 'd32-sdilet-dlouhy-odkaz');
      const [ldl] = await Promise.all([lp.waitForEvent('download'), lp.click('.share-more .share-file')]);
      const lPath = path.join(tmp, 'dlouha.lyricon');
      await ldl.saveAs(lPath);
      check('dlouhý odkaz: soubor obsahuje celou píseň', LC_text(JSON.parse(fs.readFileSync(lPath, 'utf8')).song) === LC_text(await songOf(lp)));
      check('dlouhý odkaz: bez chyb konzole', errL.length === 0, errL.join(' | '));
      await ctxL.close();

      // --- Telefon: poznámka ve spodním panelu, Podpis 44 px přes celou šířku, vzkaz, Sdílet ---
      const ctxP = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
      const { page: ph, errors: errP } = await open(ctxP, newUrl);
      await ph.tap('#notice .close');
      await ph.tap(`[data-line="${L2}"] .count`);
      await ph.waitForSelector('body.sheet-open');
      check('telefon: poznámka ve spodním panelu se štítkem JN', (await ph.textContent(`.variant[data-variant="${V2}"] .sign-tag`)) === 'JN');
      await ph.tap(`.variant[data-variant="${V2}"] .note-btn`);
      await ph.waitForSelector(`[data-note-editor="v:${V2}"] .note-sign`);
      const signBox = await ph.evaluate(`(() => { const s = document.querySelector('.note-sign').getBoundingClientRect(); const ed = document.querySelector('.note-editor').getBoundingClientRect(); const b = [...document.querySelectorAll('#panel .note-btn, #panel .note-done')].map((e) => { const r = e.getBoundingClientRect(); return Math.min(r.width, r.height); }); return { h: s.height, wide: s.width > ed.width * 0.6, b, noScroll: document.documentElement.scrollWidth <= innerWidth }; })()`);
      check('telefon: Podpis 44 px a přes šířku panelu, 💬 a Hotovo aspoň 44 px, bez vodorovného posuvu', signBox.h >= 44 && signBox.wide && signBox.b.every((x) => x >= 44) && signBox.noScroll, JSON.stringify(signBox));
      await shot(ph, 'm17-poznamka-telefon');
      await ph.tap('.note-done');
      await ph.tap('#song-btn');
      await ph.waitForSelector('body.sheet-open [data-focus="note-show:s"]');
      check('telefon: Píseň v hlavičce otevře spodní list se vzkazem k písni (TK), tečka u tlačítka',
        !!(await ph.$('#song-btn .sb-dot')) && /má vzkaz/.test((await ph.getAttribute('#song-btn', 'aria-label')) || '') && (await ph.textContent('#panel [data-focus="note-show:s"] .sign-tag')) === 'TK');
      await shot(ph, 'm18-vzkaz-telefon');
      await ph.tap('.sheet-close');
      await ph.tap('#share');
      await ph.waitForSelector('.share-dialog');
      const shareBox = await ph.evaluate(`(() => { const d = document.querySelector('.share-dialog').getBoundingClientRect(); const c = document.querySelector('.share-copy').getBoundingClientRect(); return { fits: d.right <= innerWidth && d.left >= 0, copy: c.height, noScroll: document.documentElement.scrollWidth <= innerWidth }; })()`);
      check('telefon: dialog Sdílet se vejde, Kopírovat odkaz 44 px', shareBox.fits && shareBox.copy >= 44 && shareBox.noScroll, JSON.stringify(shareBox));
      await shot(ph, 'm19-sdilet-telefon');
      check('telefon (spolupráce): bez chyb konzole', errP.length === 0, errP.join(' | '));
      await ctxP.close();
      await ctxM.close();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
    // ---------- 17. Krok 6: ukázka, nápověda zkratek, drobnosti UI, dist/, PWA a offline ----------
    {
      const os = require('node:os');
      const web = require('./webfiles.js');
      const songOf = (pg) => pg.evaluate('lyriconDebug.song()');
      const phone = (w) => ({ viewport: { width: w, height: 740 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

      // --- file://: bez manifestu a service workeru; ukázková píseň z prázdné knihovny ---
      const ctxU = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      const { page: u, errors: errU } = await open(ctxU, fileUrl);
      check('file://: bez manifestu a bez service workeru (aplikace běží stejně)',
        await u.evaluate(`!document.querySelector('link[rel="manifest"]') && !LC.pwa.supported()`));
      check('prázdná knihovna: „Tady budou tvoje písně.“ a Otevřít ukázkovou píseň',
        (await u.isVisible('.lib-empty .demo-song')) && /Tady budou tvoje písně\./.test(await u.textContent('.lib-empty')));
      await u.click('.demo-song');
      await waitFor(u, `document.querySelector('#title').value === ${JSON.stringify(DEMO_TITLE)}`);
      await waitFor(u, `document.querySelectorAll('#library .song').length === 1`);
      const demo = await songOf(u);
      const dLines = M_lines(demo);
      /** @param {any} s @param {number} i */
      const mainX = (s, i) => s.a[s.r[dLines[i]].m].x;
      check('ukázka: 1 část, 8 řádků s variantami, 5 čipů kombinací (použitá mám-vám), vzkaz k písni',
        demo.p.length === 1 && (await u.locator('#editor .line.multi').count()) === 8 && (await u.locator('#editor .chip').count()) === 5 &&
        (await u.locator('#editor .chip.on').count()) === 1 && /mám-vám/.test(await u.textContent('#editor .chip.on')) && !!demo.n, JSON.stringify(demo.p.map((p) => p.t)));
      await u.click('#editor .chip:has-text("final?")');
      const dApplied = await songOf(u);
      check('ukázka: čip final? přepne řádky naráz', mainX(dApplied, 0) === '+Kde domov můj' && mainX(dApplied, 1) === '+Kde domov můj');
      await u.keyboard.press('Control+z');
      // Změna pořadí přes UI (zadání: „…včetně změny pořadí“): nová část nad sloku, kombinace dál ukazují na stejné verše.
      await u.evaluate(`lyriconDebug.act({ type: 'addPart', t: 'Refrén', lines: ['Kde domov můj?'] })`);
      const refrenId = (await songOf(u)).p[1].i;
      await u.click(`[data-part="${refrenId}"] .part-menu`);
      await u.click('.menu [role="menuitem"]:has-text("Posunout nahoru")');
      await u.click('#editor .chip:has-text("final?")');
      const dMoved = await songOf(u);
      check('ukázka: Refrén posunutý nad sloku, final? přepne stejné verše a čipy zůstanou u sloky',
        dMoved.p[0].i === refrenId && mainX(dMoved, 0) === '+Kde domov můj' && mainX(dMoved, 1) === '+Kde domov můj' &&
        (await u.locator(`[data-part="${demo.p[0].i}"] .chip`).count()) === 5, JSON.stringify(dMoved.p.map((p) => p.t)));
      await u.keyboard.press('Control+z');
      await u.keyboard.press('Control+z');
      await u.keyboard.press('Control+z');
      await flushedUrl(u);
      check('ukázka: Zpět vrátí kombinaci i pořadí', LC_text(await songOf(u)) === LC_text(demo));
      const repU = await storageReport(u);
      check('ukázka: uložená do knihovny, v localStorage jen adresy', repU.length >= 2 && repU.every((x) => x.k.startsWith('lyricon:') && x.ok), JSON.stringify(repU));
      await shot(u, 'd33-ukazka');
      await u.click('.brand');
      await u.keyboard.press('?');
      await u.waitForSelector('dialog.help-dialog[open]');
      const helpRows = await u.locator('.help-dialog tbody tr').count();
      const helpText = await u.textContent('.help-dialog');
      check('? mimo text: nápověda klávesových zkratek (UX 12)', helpRows === 19 && /akord u kurzoru/.test(helpText) && /Alt\+Shift\+P/.test(helpText) && /Alt\+Shift\+K/.test(helpText) && /Alt\+N/.test(helpText) && /Alt\+U/.test(helpText) && /Alt\+R/.test(helpText) && /Ctrl\+Shift\+S/.test(helpText) && /Alt\+1 \/ 2 \/ 3/.test(helpText) && /Na Macu ⌘ místo Ctrl/.test(helpText), String(helpRows));
      await shot(u, 'd34-napoveda-zkratek');
      await u.keyboard.press('Escape');
      await waitFor(u, "!document.querySelector('dialog[open]')", 3000);
      await u.click(`[data-line="${dLines[0]}"] .text`);
      await u.keyboard.press('End');
      await u.keyboard.press('?');
      check('? při psaní je obyčejný znak (nápověda se neotevře)',
        !(await u.isVisible('dialog[open]')) && (await u.inputValue(`[data-line="${dLines[0]}"] .text`)).endsWith('?'));
      await u.keyboard.press('Backspace');
      await u.click('#help');
      await u.waitForSelector('dialog.help-dialog[open]');
      check('? v hlavičce otevře nápovědu, fokus v dialogu', await u.evaluate(`!!document.activeElement.closest('dialog.help-dialog')`));
      await u.keyboard.press('Escape');
      await waitFor(u, "!document.querySelector('dialog[open]')", 3000);

      // --- UX drobnosti 2–4: štítek iniciál nahoře, zástupný text Podpisu, cizí poznámka s prázdným Podpisem ---
      const B2 = demo.r[dLines[1]].v[1];
      await u.evaluate(`lyriconDebug.act({ type: 'setVariantNote', variant: '${B2}', n: 'Kruh na skle – možná moc kreslené?\\nRozhodnu se podle refrénu,\\nnebo podle rýmu v druhé sloce.', b: 'TK' })`);
      await u.click(`[data-line="${dLines[1]}"] .text`);
      await u.waitForSelector(`.variant[data-variant="${B2}"] .note .sign-tag`);
      const tagPos = await u.evaluate(`(() => { const n = document.querySelector('.variant[data-variant="${B2}"] .note'); const t = n.querySelector('.sign-tag').getBoundingClientRect(); const x = n.querySelector('.note-text').getBoundingClientRect(); return { dt: Math.round(t.top - x.top), h: Math.round(x.height) }; })()`);
      check('víceřádková poznámka: štítek iniciál u prvního řádku, ne uprostřed', tagPos.h > 40 && tagPos.dt >= -4 && tagPos.dt <= 4, JSON.stringify(tagPos));
      await shot(u, 'd35-stitek-nahore');
      await u.click(`.variant[data-variant="${B2}"] .note`);
      await u.waitForSelector(`[data-note-editor="v:${B2}"]`);
      const warnSel = `[data-note-editor="v:${B2}"] .note-warn`;
      check('cizí poznámka a prázdný Podpis: „Píše TK – po tvé úpravě bude poznámka bez podpisu.“',
        (await u.textContent(warnSel)) === 'Píše TK – po tvé úpravě bude poznámka bez podpisu.', await u.textContent(warnSel));
      const ph1 = await u.evaluate(`(() => { const i = document.querySelector('.note-sign'); const cs = getComputedStyle(i); const c = document.createElement('canvas').getContext('2d'); c.font = '400 ' + cs.fontSize + ' ' + cs.fontFamily; return { text: c.measureText(i.placeholder).width, box: i.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), ph: i.placeholder }; })()`);
      check('Podpis na počítači: zástupný text „např. TK“ se vejde celý', ph1.ph === 'např. TK' && ph1.text <= ph1.box + 0.5, JSON.stringify(ph1));
      await shot(u, 'd36-cizi-poznamka-bez-podpisu');
      await u.fill(`[data-note-editor="v:${B2}"] .note-sign`, 'JN');
      const warnJN = await u.textContent(warnSel);
      await u.fill(`[data-note-editor="v:${B2}"] .note-sign`, '');
      check('s vyplněným Podpisem text beze změny („tvou úpravou se podepíšeš ty“), po smazání zase „bez podpisu“',
        warnJN === 'Píše TK – tvou úpravou se podepíšeš ty.' && (await u.textContent(warnSel)) === 'Píše TK – po tvé úpravě bude poznámka bez podpisu.', warnJN);
      await u.keyboard.press('Escape');
      check('ukázka, nápověda a UX drobnosti: bez chyb konzole', errU.length === 0, errU.join(' | '));

      // Odkaz se vzkazem k písni přes 150 znaků (lišta na telefonu).
      const longNote = 'Ahoj, posílám ukázku. Druhá sloka je zatím jen nápad, refrén bych zkusil zpívat o tón výš a poslední řádek nechat bez rýmu, ať to na konci trochu zadrhne. Dej vědět, co ty na to.';
      await u.evaluate(`lyriconDebug.act({ type: 'setSongNote', n: ${JSON.stringify(longNote)}, b: 'TK' })`);
      const noteUrl = await flushedUrl(u);
      await ctxU.close();

      // --- UX drobnost 1: telefon 360 px, lišta po otevření odkazu s dlouhým vzkazem ---
      const ctxN = await browser.newContext(phone(360));
      const { page: n3, errors: errN } = await open(ctxN, noteUrl);
      await n3.waitForSelector('#notice .notice-sub.song-note');
      const bar = await n3.evaluate(`(() => { const n = document.querySelector('#notice').getBoundingClientRect(); const c = document.querySelector('#notice > .close').getBoundingClientRect(); const t = document.querySelector('#notice .song-note .notice-text'); const cs = getComputedStyle(t); const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.5; return { h: Math.round(n.height), closeTop: Math.round(c.top - n.top), closeRight: Math.round(n.right - c.right), closeSize: Math.round(Math.min(c.width, c.height)), clamped: t.scrollHeight > t.clientHeight + 2, rows: Math.round(t.clientHeight / lh), noteBtn: getComputedStyle(document.querySelector('#song-btn')).display !== 'none' }; })()`);
      check('telefon 360: × lišty vpravo nahoře (44 px), vzkaz na 2 řádky, lišta nezabere půl obrazovky',
        bar.closeTop <= 2 && bar.closeRight <= 2 && bar.closeSize >= 44 && bar.clamped && bar.rows <= 2 && bar.h <= 200, JSON.stringify(bar));
      check('telefon 360: tlačítko Píseň zůstává v hlavičce', bar.noteBtn);
      await shot(n3, 'm20-lista-vzkazu-360');
      await n3.tap('#notice .song-note button:has-text("Zobrazit")');
      await n3.waitForSelector('body.sheet-open [data-focus="note-show:s"]');
      check('telefon 360: [Zobrazit] ukáže celý vzkaz', (await n3.textContent('#panel [data-focus="note-show:s"] .note-text')) === longNote);
      check('telefon 360: bez chyb konzole', errN.length === 0, errN.join(' | '));
      await ctxN.close();

      // --- telefon 320 px, Píseň jen ikonou, vzkaz v knihovně, nápověda zkratek z knihovny ---
      const ctxT = await browser.newContext(phone(320));
      const { page: t3, errors: errT } = await open(ctxT, noteUrl);
      await t3.tap('#notice > .close');
      const head = await t3.evaluate(`({ lbl: getComputedStyle(document.querySelector('#song-btn .lbl')).display, btn: Math.round(document.querySelector('#song-btn').getBoundingClientRect().width), name: document.querySelector('#song-btn').getAttribute('aria-label'), title: Math.round(document.querySelector('#title').getBoundingClientRect().width), noScroll: document.documentElement.scrollWidth <= innerWidth })`);
      check('telefon 320: Píseň jen ikonou (44 px, aria-label „Píseň…“), název písně má víc místa (≥ 100 px)', head.lbl === 'none' && head.btn === 44 && /^Píseň/.test(head.name) && head.title >= 100 && head.noScroll, JSON.stringify(head));
      await shot(t3, 'm21-hlavicka-320');
      await t3.tap('#lib-toggle');
      await t3.waitForSelector('#library .lib-song-note', { state: 'visible' });
      const libBtns = await t3.evaluate(`[...document.querySelectorAll('#library .lib-foot button')].filter((b) => b.offsetParent).map((b) => ({ t: b.textContent, ico: b.querySelector('svg.ico') ? b.querySelector('svg.ico').getAttribute('class') : '', h: Math.round(b.getBoundingClientRect().height) }))`);
      check('telefon 320: v knihovně ☁ Úložiště a záloha, 💬 Vzkaz k písni a Klávesové zkratky s ikonami (44 px)', libBtns.length === 3 && /^Úložiště a záloha/.test(libBtns[0].t) &&
        /ico-cloud\b/.test(libBtns[0].ico) && /ico-note/.test(libBtns[1].ico) && /ico-help/.test(libBtns[2].ico) && libBtns.every((b) => b.h >= 44), JSON.stringify(libBtns));
      await t3.waitForTimeout(400); // vysouvání knihovny
      await shot(t3, 'm22-knihovna-320');
      await t3.tap('#library .lib-song-note');
      await t3.waitForSelector('body.sheet-open [data-focus="note-show:s"]');
      check('telefon 320: 💬 v knihovně otevře vzkaz k písni a zavře knihovnu', !(await t3.evaluate(`document.body.classList.contains('lib-open')`)));
      await t3.tap('.sheet-close');
      await t3.tap('#lib-toggle');
      await t3.tap('#library .lib-help');
      await t3.waitForSelector('dialog.help-dialog[open]');
      const helpBox = await t3.evaluate(`(() => { const d = document.querySelector('dialog.help-dialog').getBoundingClientRect(); return { fits: d.left >= 0 && d.right <= innerWidth, noScroll: document.documentElement.scrollWidth <= innerWidth }; })()`);
      check('telefon 320: nápověda zkratek z knihovny se vejde na šířku', helpBox.fits && helpBox.noScroll, JSON.stringify(helpBox));
      await shot(t3, 'm23-napoveda-320');
      check('telefon 320: bez chyb konzole', errT.length === 0, errT.join(' | '));
      await ctxT.close();

      // --- Telefon: ukázka z prázdné knihovny ---
      const ctxD = await browser.newContext(phone(390));
      const { page: d3, errors: errD } = await open(ctxD, fileUrl);
      await d3.tap('#lib-toggle');
      await d3.tap('#library .demo-song');
      await waitFor(d3, `document.querySelector('#title').value === ${JSON.stringify(DEMO_TITLE)}`);
      check('telefon: ukázka z knihovny, knihovna se zavře', !(await d3.evaluate(`document.body.classList.contains('lib-open')`)) && (await d3.locator('#editor .chip').count()) === 5);
      await shot(d3, 'm24-ukazka-telefon');
      check('telefon (ukázka): bez chyb konzole', errD.length === 0, errD.join(' | '));
      await ctxD.close();

      // --- dist/: vyrobit, otevřít z file://, přes localhost se service workerem a offline ---
      const tmpD = fs.mkdtempSync(path.join(os.tmpdir(), 'lyricon-dist-'));
      try {
        const { dir: distDir, files: distFiles } = require('./dist.js').dist(path.join(tmpD, 'web'));
        check('npm run dist: jen soubory pro web (bez test/, tools/, docs/, package.json…)',
          distFiles.length === web.webFiles().length && !fs.existsSync(path.join(distDir, 'test')) && !fs.existsSync(path.join(distDir, 'tools')) && !fs.existsSync(path.join(distDir, 'package.json')), String(distFiles.length));
        const ctxF = await browser.newContext();
        const { page: f3, errors: errF } = await open(ctxF, pathToFileURL(path.join(distDir, 'index.html')).href);
        await f3.waitForSelector('.line .text');
        await typeLine(f3, 'píseň z dist');
        const fUrl = await flushedUrl(f3);
        check('dist/ z file://: běží bez chyb, stav v adrese', errF.length === 0 && fUrl.startsWith(pathToFileURL(distDir).href) && /#lc1\./.test(fUrl), errF.join(' | '));
        await ctxF.close();

        const srvD = await serve(distDir);
        const base = `http://127.0.0.1:${srvD.address().port}/sub/dir/`;
        const ctxO = await browser.newContext({ viewport: { width: 1280, height: 900 } });
        let srvOpen = true;
        try {
          const { page: o, errors: errO } = await open(ctxO, base);
          await waitFor(o, 'navigator.serviceWorker.controller !== null', 20000);
          const swInfo = await o.evaluate(`(async () => {
            const keys = await caches.keys();
            const urls = keys.length === 1 ? (await (await caches.open(keys[0])).keys()).map((r) => r.url) : [];
            const m = await (await fetch('./manifest.webmanifest')).json();
            return { keys, urls, manifest: !!document.querySelector('link[rel="manifest"]'), name: m.name, scope: (await navigator.serviceWorker.getRegistration()).scope };
          })()`);
          const expected = web.precacheFiles().map((f) => new URL(f, base).href).sort();
          check('localhost: service worker řídí stránku, scope = složka aplikace, manifest načtený',
            swInfo.scope === base && swInfo.manifest && swInfo.name === 'Lyricon', JSON.stringify({ scope: swInfo.scope, name: swInfo.name }));
          check('cache: jediná „lyricon-<verze>“ přesně se soubory aplikace ze sw.js',
            swInfo.keys.length === 1 && swInfo.keys[0] === 'lyricon-' + web.version() && JSON.stringify(swInfo.urls.slice().sort()) === JSON.stringify(expected),
            JSON.stringify(swInfo.keys) + ' ' + swInfo.urls.length + '/' + expected.length);
          const cdp = await ctxO.newCDPSession(o);
          const inst = await cdp.send('Page.getInstallabilityErrors');
          const man = await cdp.send('Page.getAppManifest');
          check('Chromium: manifest bez chyb a aplikace je instalovatelná (Page.getInstallabilityErrors)',
            inst.installabilityErrors.length === 0 && man.errors.length === 0, JSON.stringify([inst.installabilityErrors, man.errors]));
          await cdp.detach();
          await o.waitForSelector('.line .text');
          await typeLine(o, 'Píseň, co umí offline');
          const on1 = await flushedUrl(o);
          // Bez sítě: prohlížeč offline a server zavřený.
          await ctxO.setOffline(true);
          srvD.closeAllConnections();
          await new Promise((r) => srvD.close(r));
          srvOpen = false;
          await o.reload();
          await o.waitForSelector('html[data-ready="1"]', { timeout: 15000 });
          check('offline: reload načte aplikaci z cache se stejnou písní', (await o.inputValue('.line .text')) === 'Píseň, co umí offline' && o.url() === on1);
          await o.click('.line .text');
          await o.keyboard.press('End');
          await typeLine(o, ' – i bez sítě');
          await o.keyboard.press('Control+Enter');
          await o.keyboard.press('Control+A');
          await typeLine(o, 'varianta psaná offline');
          await o.fill('#title', 'Offline');
          const off1 = await flushedUrl(o);
          const offState = await o.evaluate(`(async () => {
            const s = lyriconDebug.song();
            const dec = (await LC.codec.decode(location.href)).song;
            return { stored: localStorage.getItem(LC.store.SONG_PREFIX + s.id) === location.href, text: dec.r[dec.p[0].r[0]].v.map((v) => dec.a[v].x), t: dec.t };
          })()`);
          check('offline: úprava a varianta se uloží do adresy i localStorage',
            off1 !== on1 && offState.stored && offState.t === 'Offline' && offState.text.join('|') === 'Píseň, co umí offline – i bez sítě|varianta psaná offline', JSON.stringify(offState));
          const offShare = await o.evaluate(`(async () => { document.querySelector('#share').click(); for (let i = 0; i < 100 && !document.querySelector('.share-url'); i++) await new Promise((r) => setTimeout(r, 50)); return document.querySelector('.share-url') && document.querySelector('.share-url').value; })()`);
          check('offline: Sdílet dá nový odkaz s poslední změnou', offShare === off1, String(offShare).slice(0, 60));
          await o.keyboard.press('Escape');
          await shot(o, 'd37-offline');
          const o2 = await open(ctxO, base);
          check('offline: nová karta bez odkazu otevře naposledy upravenou píseň', (await o2.page.inputValue('#title')) === 'Offline');
          const urlsAfter = await o.evaluate(`(async () => { const keys = await caches.keys(); let n = 0, data = 0; for (const k of keys) for (const r of await (await caches.open(k)).keys()) { n++; if (/#|lc1/.test(r.url)) data++; } return { keys: keys.length, n, data }; })()`);
          check('offline: do cache se nic nepřidalo (žádná data písní)', urlsAfter.keys === 1 && urlsAfter.n === expected.length && urlsAfter.data === 0, JSON.stringify(urlsAfter));
          check('offline: bez chyb konzole', errO.length === 0 && o2.errors.length === 0, [...errO, ...o2.errors].join(' | '));
        } finally {
          await ctxO.close();
          if (srvOpen) srvD.close();
        }
      } finally {
        fs.rmSync(tmpD, { recursive: true, force: true });
      }
    }
    // ---------- 18. v1.1 krok 1: Úložiště a záloha, záloha knihovny tam a zpět, persist() ----------
    {
      const os = require('node:os');
      const tmpB = fs.mkdtempSync(path.join(os.tmpdir(), 'lyricon-zaloha-'));
      // Celý název (kopie ze zálohy má štítek pod názvem a celý název v popisku).
      const libTitles = (pg) => pg.evaluate(`[...document.querySelectorAll('#library .song-title')].map((e) => e.title || e.textContent).sort()`);
      const libContent = (pg) => pg.evaluate(`(async () => { const out = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (!k.startsWith('lyricon:song:')) continue; const s = (await LC.codec.decode(localStorage.getItem(k))).song; out.push(LC.canon.contentKey(s) + '|' + s.t); } return out.sort(); })()`);
      const noticeText = (pg) => pg.evaluate(`document.querySelector('#notice').classList.contains('hidden') ? '' : document.querySelector('#notice .notice-text').textContent`);
      const today = new Date();
      const dm = `${today.getDate()}. ${today.getMonth() + 1}.`;
      try {
        // --- file://, počítač: řádek v patičce, dialog bez GitHubu, prázdná knihovna ---
        const ctxB = await browser.newContext({ viewport: { width: 1280, height: 900 } });
        const { page: b, errors: errB } = await open(ctxB, fileUrl);
        const foot = await b.evaluate(`(() => { const el = document.querySelector('#library .lib-storage'); return el && { vis: !!el.offsetParent, t: el.textContent, ico: !!el.querySelector('svg.ico-cloud'), h: Math.round(el.getBoundingClientRect().height) }; })()`);
        check('patička knihovny (počítač): ☁ (ikona) Úložiště a záloha + „Písně jsou jen v tomto prohlížeči.“, cíl ≥ 44 px',
          !!foot && foot.vis && foot.ico && foot.t === 'Úložiště a zálohaPísně jsou jen v tomto prohlížeči.' && foot.h >= 44, JSON.stringify(foot));
        check('patička knihovny (počítač): Klávesové zkratky a Vzkaz k písni dál jen na telefonu', await b.evaluate(`!document.querySelector('#library .lib-help').offsetParent && !document.querySelector('#library .lib-song-note').offsetParent`));
        await b.click('.brand');
        await b.keyboard.press('Alt+u');
        await b.waitForSelector('dialog.storage-dialog[open]');
        const dlgB = await b.evaluate(`(() => { const d = document.querySelector('dialog.storage-dialog'); return { h2: d.querySelector('h2').textContent, lead: d.querySelector('.storage-lead').textContent, h3: [...d.querySelectorAll('h3')].filter((x) => x.offsetParent).map((x) => x.textContent), text: d.textContent, focus: document.activeElement.className }; })()`);
        check('Alt+U: dialog Úložiště a záloha – úvodní věta, sekce Google Disk (na file:// jen věta), Uložit do GitHubu a Záloha do souboru, fokus na Připojit GitHub (krok 3)',
          dlgB.h2 === 'Úložiště a záloha' && dlgB.lead === 'Písně jsou zatím jen v tomto prohlížeči.' && dlgB.h3.join('|') === 'Uložit na Google Disk|Uložit do GitHubu|Záloha do souboru' && dlgB.focus === 'primary gh-start', JSON.stringify(dlgB));
        check('dialog na file://: Google Disk jen větou „funguje jen na webu“ bez tlačítka (UX Google Disk kap. 1) a bez konfigurace žádné Přihlásit přes GitHub',
          !/Přihlásit přes (GitHub|Google)/i.test(dlgB.text) && dlgB.text.includes('Přihlášení přes Google funguje jen na webu app.lyricon.cz.'));
        check('file://: řádek Trvalé úložiště prohlížeče se nezobrazuje', !dlgB.h3.includes('Toto zařízení') && !/Trvalé úložiště/.test(dlgB.text));
        await b.click('.backup-download');
        await waitFor(b, `document.querySelector('.backup-msg').textContent !== ''`);
        check('prázdná knihovna: Stáhnout zálohu nic nestáhne a řekne proč', (await b.textContent('.backup-msg')) === 'Knihovna je prázdná – zatím není co zálohovat.');
        await b.keyboard.press('Escape');
        await waitFor(b, "!document.querySelector('dialog[open]')", 3000);

        // --- dvě písně, záloha ---
        await b.click('.line .text');
        await typeLine(b, 'Vlak jede nocí');
        await b.fill('#title', 'Noční vlak');
        await b.evaluate('lyriconDebug.flush()');
        await b.click('.new-song');
        await b.click('.menu [role="menuitem"]:has-text("Prázdná")');
        await b.waitForSelector('.line .text');
        await b.click('.line .text');
        await typeLine(b, 'Sníh padá potichu');
        await b.fill('#title', 'Zimní');
        await waitFor(b, `document.querySelectorAll('#library .song').length === 2`);
        await b.click('#library .lib-storage');
        await b.waitForSelector('dialog.storage-dialog[open]');
        await shot(b, 'z01-dialog-uloziste');
        const [dlB] = await Promise.all([b.waitForEvent('download'), b.click('.backup-download')]);
        const backupPath = path.join(tmpB, dlB.suggestedFilename());
        await dlB.saveAs(backupPath);
        const backupText = fs.readFileSync(backupPath, 'utf8');
        const backupObj = JSON.parse(backupText);
        await waitFor(b, `/stažena/.test(document.querySelector('.backup-msg').textContent)`);
        check('Stáhnout zálohu knihovny: lyricon-zaloha-knihovny-RRRR-MM-DD.lyricon-knihovna',
          /^lyricon-zaloha-knihovny-\d{4}-\d{2}-\d{2}\.lyricon-knihovna$/.test(dlB.suggestedFilename()), dlB.suggestedFilename());
        check('záloha: {format: lyricon-library, v: 1, exported, songs} se 2 písněmi i poslední změnou, bez ui',
          backupObj.format === 'lyricon-library' && backupObj.v === 1 && backupObj.exported > 0 && backupObj.songs.length === 2 &&
          backupObj.songs.some((s) => s.t === 'Zimní') && backupObj.songs.every((s) => !('ui' in s)) && backupText.includes('Sníh padá potichu'), backupText.slice(0, 120));
        check('záloha: hláška „Záloha knihovny stažena (2 písně).“ v dialogu', (await b.textContent('.backup-msg')) === 'Záloha knihovny stažena (2 písně).');
        check('záloha: neobsahuje nic z localStorage mimo písně (jen písně, žádná adresa ani podpis)', !/file:|lyricon:|podpis/.test(backupText));
        await shot(b, 'z02-zaloha-stazena');
        await b.keyboard.press('Escape');
        const contentB = await libContent(b);

        // --- nový profil: obnovit ze zálohy (dialog), stejné písně; podruhé nic nového ---
        const ctxC = await browser.newContext({ viewport: { width: 1280, height: 900 } });
        const { page: c, errors: errC } = await open(ctxC, fileUrl);
        await c.click('#library .lib-storage');
        await c.setInputFiles('.storage-dialog .restore-file', backupPath);
        await c.waitForSelector('dialog.restore-dialog[open]');
        const confirmText = await c.textContent('.restore-dialog .restore-summary');
        check('Obnovit ze zálohy: potvrzení „Záloha z D. M. RRRR obsahuje 2 písně. Přidají se do knihovny, nic se nesmaže.“',
          confirmText === `Záloha z ${dm} ${today.getFullYear()} obsahuje 2 písně. Přidají se do knihovny, nic se nesmaže.`, confirmText);
        await shot(c, 'z03-obnovit-potvrzeni');
        await c.click('.restore-dialog button:has-text("Zrušit")');
        check('Zrušit: nic se nezapíše', (await libContent(c)).length === 0);
        await c.keyboard.press('Alt+u');
        await c.setInputFiles('.storage-dialog .restore-file', backupPath);
        await c.click('.restore-dialog button:has-text("Obnovit")');
        await waitFor(c, `/^Obnoveno/.test(document.querySelector('#notice').textContent)`);
        check('obnovení do prázdného profilu: „Obnoveno: přidány 2 písně.“', (await noticeText(c)) === 'Obnoveno: přidány 2 písně.', await noticeText(c));
        check('obnovení: stejné písně (obsah i názvy) a v knihovně obě', JSON.stringify(await libContent(c)) === JSON.stringify(contentB) && (await libTitles(c)).join('|') === 'Noční vlak|Zimní');
        check('obnovení: v localStorage jen adresy písní', (await storageReport(c)).every((x) => x.ok));
        await shot(c, 'z04-obnoveno');
        await c.keyboard.press('Alt+u');
        await c.setInputFiles('.storage-dialog .restore-file', backupPath);
        await c.click('.restore-dialog button:has-text("Obnovit")');
        await waitFor(c, `/nic nového/.test(document.querySelector('#notice').textContent)`);
        check('stejná záloha podruhé: „Obnoveno: nic nového, 2 už v knihovně byly.“, nic nepřibylo',
          (await noticeText(c)) === 'Obnoveno: nic nového, 2 už v knihovně byly.' && (await libContent(c)).length === 2, await noticeText(c));

        // --- soubor s jednou písní v Obnovit ze zálohy → otevře se jako píseň; cizí soubor → hláška ---
        const onePath = path.join(tmpB, 'jen-soubor.lyricon');
        fs.writeFileSync(onePath, await b.evaluate(`LC.codec.encodeFile({ ...lyriconDebug.song(), id: 'smokesoubor1', t: 'Jen soubor' })`));
        await c.keyboard.press('Alt+u');
        await c.setInputFiles('.storage-dialog .restore-file', onePath);
        await waitFor(c, `document.querySelector('#title').value === 'Jen soubor'`);
        check('soubor s písní v Obnovit ze zálohy: otevře se jako nová píseň s lištou (UX 7.3)',
          (await noticeText(c)) === 'Byl to soubor s jednou písní, otevřela se jako nová píseň.' && (await libContent(c)).length === 3, await noticeText(c));
        const junkPath = path.join(tmpB, 'nakup.lyricon-knihovna');
        fs.writeFileSync(junkPath, '{"polozky":["mléko","rohlíky"]}');
        await c.keyboard.press('Alt+u');
        await c.setInputFiles('.storage-dialog .restore-file', junkPath);
        await c.waitForSelector('.storage-dialog .restore-error:not(.hidden)');
        check('cizí soubor v Obnovit ze zálohy: „Tohle není záloha ani soubor s písní Lyricon. Vyber soubor…“, dialog zůstane',
          (await c.textContent('.restore-error')) === 'Tohle není záloha ani soubor s písní Lyricon. Vyber soubor, který končí na .lyricon-knihovna nebo .lyricon.' &&
          (await c.isVisible('dialog.storage-dialog[open]')), await c.textContent('.restore-error'));
        await shot(c, 'z05-cizi-soubor');
        // Soubor puštěný mimo otevřený dialog: prohlížeč ho nesmí otevřít sám (preventDefault), Vložit se neotevře.
        const dropOutside = await c.evaluate(() => {
          const dt = new DataTransfer();
          dt.items.add(new File(['x'], 'pisen.lyricon'));
          const ev = new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true });
          document.querySelector('#editor').dispatchEvent(ev);
          return { prevented: ev.defaultPrevented, storage: !!document.querySelector('dialog.storage-dialog[open]'), imp: !!document.querySelector('dialog.import-dialog') };
        });
        check('soubor puštěný na stránku při otevřeném dialogu: preventDefault, dialog zůstane, Vložit se neotevře',
          dropOutside.prevented && dropOutside.storage && !dropOutside.imp, JSON.stringify(dropOutside));
        const badBackupPath = path.join(tmpB, 'poskozena.lyricon-knihovna');
        fs.writeFileSync(badBackupPath, '{"format":"lyricon-library","v":1,"songs":"pryč"}');
        await c.setInputFiles('.storage-dialog .restore-file', badBackupPath);
        await waitFor(c, `/poškozená/.test(document.querySelector('.storage-dialog .restore-error').textContent)`);
        check('záloha bez platného seznamu písní: „Záloha je poškozená a nejde obnovit.“',
          (await c.textContent('.restore-error')) === 'Záloha je poškozená a nejde obnovit.', await c.textContent('.restore-error'));
        await c.keyboard.press('Escape');
        check('nový profil: bez chyb konzole', errC.length === 0, errC.join(' | '));
        await ctxC.close();

        // --- souběh: jiná karta uloží píseň se stejným id, zatímco obnovení zapisuje → nepřepíše se ---
        const ctxR = await browser.newContext({ viewport: { width: 1280, height: 900 } });
        const { page: r1, errors: errR1 } = await open(ctxR, fileUrl);
        const { page: r2, errors: errR2 } = await open(ctxR, fileUrl);
        // Zápis obnovení v kartě A čeká (pomalý encode), dokud ho smoke nepustí.
        await r1.evaluate(`(() => {
          const e = LC.codec.encode;
          let go;
          const gate = new Promise((r) => (go = r));
          window.__go = go;
          window.__encodes = 0;
          LC.codec.encode = async (...a) => { window.__encodes++; await gate; return e(...a); };
        })()`);
        await r1.keyboard.press('Alt+u');
        await r1.setInputFiles('.storage-dialog .restore-file', backupPath);
        await r1.click('.restore-dialog button:has-text("Obnovit")');
        await waitFor(r1, 'window.__encodes > 0');
        // Karta B mezitím uloží jinou verzi Zimní se stejným id (jako Vložit soubor + úprava).
        const zimniRaw = backupObj.songs.find((x) => x.t === 'Zimní');
        const urlR2 = await r2.evaluate(async (raw) => {
          const s = LC.validate.validateSong(LC.migrate.migrate(raw, 1)).song;
          const k = Object.keys(s.a)[0];
          s.a[k] = { ...s.a[k], x: 'úprava z karty B' };
          const url = LC.codec.withFragment(location.href, await LC.codec.encode(s));
          localStorage.setItem('lyricon:song:' + s.id, url);
          return url;
        }, zimniRaw);
        await r1.evaluate('window.__go()');
        await waitFor(r1, `/^Obnoveno/.test(document.querySelector('#notice').textContent)`);
        const raceLib = await r1.evaluate(`(async () => { const out = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (!k.startsWith('lyricon:song:')) continue; const s = (await LC.codec.decode(localStorage.getItem(k))).song; out.push({ id: s.id, t: s.t, o: s.o || null }); } return out; })()`);
        check('souběh při obnovení: úprava z jiné karty zůstane, verze ze zálohy jako kopie „Zimní (ze zálohy D. M.)“',
          (await r1.evaluate((id) => localStorage.getItem('lyricon:song:' + id), zimniRaw.id)) === urlR2 &&
          raceLib.length === 3 && raceLib.some((x) => x.o === zimniRaw.id && x.t === `Zimní (ze zálohy ${dm})`), JSON.stringify(raceLib));
        check('souběh při obnovení: „Obnoveno: přidána 1 píseň, 1 se lišila – máš obě verze.“',
          (await noticeText(r1)) === 'Obnoveno: přidána 1 píseň, 1 se lišila – máš obě verze.', await noticeText(r1));
        check('souběh při obnovení: bez chyb konzole', errR1.length + errR2.length === 0, [...errR1, ...errR2].join(' | '));
        await ctxR.close();

        // --- plná knihovna: změněná píseň + záloha přetažená na stránku → potvrzení, kopie, nic nepřepsáno ---
        await b.click('.line .text');
        await b.keyboard.press('End');
        await typeLine(b, ' a ráno taje');
        await b.evaluate('lyriconDebug.flush()');
        const zimniBefore = await content(b);
        const zimniId = await b.evaluate('lyriconDebug.song().id');
        // Poškozená píseň v záloze nezastaví zbytek.
        const brokenObj = JSON.parse(backupText);
        brokenObj.songs.push({ id: 'BAD', t: 7 });
        await b.evaluate((t) => {
          const dt = new DataTransfer();
          dt.items.add(new File([t], 'zaloha.lyricon-knihovna', { type: 'application/json' }));
          document.querySelector('#editor').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
        }, JSON.stringify(brokenObj));
        await b.waitForSelector('dialog.restore-dialog[open]');
        const dropDlg = await b.textContent('dialog.restore-dialog');
        check('záloha přetažená na stránku (Vložit odkaz nebo soubor): místo chyby potvrzení „Tohle je záloha celé knihovny…“ + poškozená píseň',
          /Tohle je záloha celé knihovny, ne soubor s jednou písní\./.test(dropDlg) && /obsahuje 2 písně/.test(dropDlg) && /1 píseň je v záloze poškozená a vynechá se\./.test(dropDlg), dropDlg);
        await shot(b, 'z06-zaloha-pretazena');
        await b.click('.restore-dialog button:has-text("Obnovit")');
        await waitFor(b, `/^Obnoveno/.test(document.querySelector('#notice').textContent)`);
        check('sloučení do plné knihovny: „Obnoveno: 1 už v knihovně byla, 1 se lišila – máš obě verze, 1 byla v záloze poškozená.“',
          (await noticeText(b)) === 'Obnoveno: 1 už v knihovně byla, 1 se lišila – máš obě verze, 1 byla v záloze poškozená.', await noticeText(b));
        const afterMerge = await b.evaluate(`(async () => { const out = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (!k.startsWith('lyricon:song:')) continue; const s = (await LC.codec.decode(localStorage.getItem(k))).song; out.push({ id: s.id, t: s.t, o: s.o, key: LC.canon.contentKey(s) + '|' + s.t }); } return out; })()`);
        const copyZ = afterMerge.find((x) => x.o === zimniId);
        check('sloučení: změněná píseň zůstala beze změny, verze ze zálohy jako kopie „Zimní (ze zálohy D. M.)“',
          afterMerge.length === 3 && afterMerge.find((x) => x.id === zimniId).key === zimniBefore && !!copyZ && copyZ.t === `Zimní (ze zálohy ${dm})` &&
          (await content(b)) === zimniBefore && (await b.inputValue('#title')) === 'Zimní', JSON.stringify(afterMerge.map((x) => x.t)));
        check('sloučení: kopie je v knihovně', (await libTitles(b)).includes(`Zimní (ze zálohy ${dm})`));
        check('sloučení: kopie ze zálohy má nové UUID', !!copyZ && UUID_RE.test(copyZ.id), copyZ && copyZ.id);
        await shot(b, 'z07-slouceno');
        check('file:// záloha: bez chyb konzole', errB.length === 0, errB.join(' | '));
        await ctxB.close();

        // --- persist() přes http (127.0.0.1 = zabezpečený kontext) s podvrženým StorageManager ---
        const persistInit = (answer) => `(() => {
          const st = { on: false, calls: 0 };
          window.__persist = st;
          const sm = navigator.storage;
          Object.defineProperty(sm, 'persisted', { value: async () => st.on, configurable: true });
          Object.defineProperty(sm, 'persist', { value: async () => { st.calls++; if (${answer}) st.on = true; return ${answer}; }, configurable: true });
        })()`;
        const httpUrl = `http://127.0.0.1:${port}/sub/dir/index.html`;
        const ctxD = await browser.newContext({ viewport: { width: 1280, height: 900 } });
        await ctxD.addInitScript(persistInit('false'));
        const { page: d, errors: errD } = await open(ctxD, httpUrl);
        check('persist: při spuštění se o trvalé úložiště nežádá', (await d.evaluate('window.__persist.calls')) === 0);
        await d.keyboard.press('Alt+u');
        await waitFor(d, `/Trvalé/.test(document.querySelector('.storage-dialog .persist-row').textContent)`);
        const devD = await d.evaluate(`({ row: document.querySelector('.persist-row').textContent, hint: document.querySelector('.persist-hint').textContent, vis: !!document.querySelector('.device-section').offsetParent })`);
        check('Toto zařízení (nepovolené): „Trvalé úložiště prohlížeče: nepovolené.“ + šedé vysvětlení bez GitHubu',
          devD.vis && devD.row === 'Trvalé úložiště prohlížeče: nepovolené.' && /^Prohlížeč může písně smazat, když dojde místo\. Připoj GitHub nebo si občas stáhni zálohu knihovny\./.test(devD.hint), JSON.stringify(devD));
        await shot(d, 'z08-toto-zarizeni-nepovolene');
        await d.keyboard.press('Escape');
        await d.click('.line .text');
        await typeLine(d, 'první');
        await waitFor(d, 'window.__persist.calls === 1');
        await typeLine(d, ' a další');
        await d.waitForTimeout(300);
        check('persist: žádost při první úpravě, jen jednou za relaci; s 1 písní žádná lišta',
          (await d.evaluate('window.__persist.calls')) === 1 && (await noticeText(d)) === '');
        for (const t of ['druhá', 'třetí']) {
          await d.click('.new-song');
          await d.click('.menu [role="menuitem"]:has-text("Prázdná")');
          await d.click('.line .text');
          await typeLine(d, t);
        }
        await d.evaluate('lyriconDebug.flush()');
        await waitFor(d, `document.querySelectorAll('#library .song').length === 3`);
        // Nová relace stránky se 3 vlastními písněmi: první úprava → zamítnuto → jednorázová lišta.
        await d.reload();
        await d.waitForSelector('html[data-ready="1"]');
        await d.click('.line .text');
        await typeLine(d, '!');
        await waitFor(d, `document.querySelector('#notice').dataset.kind === 'persist-tip'`);
        check('jednorázová lišta po zamítnutí (3 vlastní písně): text a [Úložiště a záloha]',
          (await noticeText(d)) === 'Prohlížeč může písně při nedostatku místa smazat. Ulož si je do GitHubu nebo do souboru.' && (await d.isVisible('#notice button:has-text("Úložiště a záloha")')), await noticeText(d));
        await shot(d, 'z09-lista-persist');
        await d.click('#notice > .close');
        check('lišta zavřená: pamatuje si to lyricon:persist-tip', (await d.evaluate(`localStorage.getItem('lyricon:persist-tip')`)) === '1');
        await d.reload();
        await d.waitForSelector('html[data-ready="1"]');
        await d.click('.line .text');
        await typeLine(d, '?');
        await waitFor(d, 'window.__persist.calls >= 1');
        await d.waitForTimeout(300);
        check('lišta se po zavření už neukáže', (await d.evaluate(`document.getElementById('notice').dataset.kind`)) !== 'persist-tip', await noticeText(d));
        const callsBefore = await d.evaluate('window.__persist.calls');
        await d.keyboard.press('Alt+u');
        await Promise.all([d.waitForEvent('download'), d.click('.backup-download')]);
        await waitFor(d, `window.__persist.calls === ${callsBefore + 1}`);
        check('stažení zálohy znovu požádá o trvalé úložiště', true);
        check('v localStorage jen adresy písní a lyricon:persist-tip', (await storageReport(d)).every((x) => x.ok || x.k === 'lyricon:persist-tip'));
        check('persist (zamítnuto): bez chyb konzole', errD.length === 0, errD.join(' | '));
        await ctxD.close();

        const ctxE = await browser.newContext({ viewport: { width: 1280, height: 900 } });
        await ctxE.addInitScript(persistInit('true'));
        const { page: e, errors: errE } = await open(ctxE, httpUrl);
        await e.click('.line .text');
        await typeLine(e, 'povoleno');
        await waitFor(e, 'window.__persist.calls === 1');
        await e.keyboard.press('Alt+u');
        await waitFor(e, `/zapnuté/.test(document.querySelector('.persist-row').textContent)`);
        check('Toto zařízení (povoleno): „Trvalé úložiště prohlížeče: ✓ zapnuté“, bez vysvětlení',
          (await e.textContent('.persist-row')) === 'Trvalé úložiště prohlížeče: ✓ zapnuté' && !(await e.isVisible('.persist-hint')));
        await shot(e, 'z10-toto-zarizeni-zapnute');
        await Promise.all([e.waitForEvent('download'), e.click('.backup-download')]);
        await e.waitForTimeout(200);
        check('už povolené: stažení zálohy o nic nežádá', (await e.evaluate('window.__persist.calls')) === 1);
        check('persist (povoleno): bez chyb konzole', errE.length === 0, errE.join(' | '));
        await ctxE.close();

        // --- telefon: ☁ v knihovně za ☰, dialog na celou obrazovku, tlačítka přes šířku ---
        const ctxF = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
        const { page: f, errors: errF } = await open(ctxF, fileUrl);
        await f.tap('#lib-toggle');
        await f.waitForSelector('#library .lib-storage', { state: 'visible' });
        await f.waitForTimeout(400);
        await shot(f, 'z11-telefon-knihovna');
        await f.tap('#library .lib-storage');
        await f.waitForSelector('dialog.storage-dialog[open]');
        const phoneDlg = await f.evaluate(`(() => { const d = document.querySelector('dialog.storage-dialog').getBoundingClientRect(); const bs = [...document.querySelectorAll('.storage-dialog button')].map((b) => b.getBoundingClientRect()); return { w: Math.round(d.width), h: Math.round(d.height), vw: innerWidth, vh: innerHeight, minH: Math.min(...bs.map((r) => Math.round(r.height))), lib: document.body.classList.contains('lib-open') }; })()`);
        check('telefon: dialog Úložiště a záloha na celou obrazovku, tlačítka ≥ 44 px, knihovna se zavře',
          phoneDlg.w === phoneDlg.vw && phoneDlg.h === phoneDlg.vh && phoneDlg.minH >= 44 && !phoneDlg.lib, JSON.stringify(phoneDlg));
        await shot(f, 'z12-telefon-dialog');
        check('telefon: bez chyb konzole', errF.length === 0, errF.join(' | '));
        await ctxF.close();
      } finally {
        fs.rmSync(tmpB, { recursive: true, force: true });
      }
    }
    // ---------- 19. v1.1 krok 3: GitHub vlastním tokenem (falešný GitHub) ----------
    await require('./smoke-github.js')({ browser, port, fileUrl, check, open, shot, waitFor, typeLine });
    // ---------- 20. v1.2 krok 3: připojení AI se skutečným mostem lyricon-mcp, Rýmy ----------
    await require('./smoke-ai.js')({ browser, port, fileUrl, check, open, shot, waitFor, typeLine });
    // ---------- 21. štítky v UI ----------
    await require('./smoke-tags.js')({ browser, port, fileUrl, check, open, shot, waitFor, typeLine });
    // ---------- 22. v1.1 krok 4: automatická synchronizace (falešný GitHub) ----------
    await require('./smoke-sync.js')({ browser, port, fileUrl, check, open, shot, waitFor, typeLine });
    // ---------- 23. v1.1 kroky 5–6: přihlášení přes GitHub App (falešný GitHub + Pages Function) ----------
    await require('./smoke-login.js')({ browser, port, fileUrl, check, open, shot, waitFor, typeLine });
    // ---------- 24. redesign krok 1: kontrast nabídky a fokusu, přetečení na telefonu, ikony, iPad ⋯ ----------
    await require('./smoke-design.js')({ browser, port, fileUrl, check, open, shot, waitFor, typeLine });
    // ---------- 25. redesign krok 3: logo, ikony, manifest, og:image, landing, přepínač „používám“ ----------
    await require('./smoke-brand.js')({ browser, port, fileUrl, check, open, shot, waitFor, typeLine });
    // ---------- 26. ⋯ Možnosti řádku jen ve vybraném řádku ----------
    await require('./smoke-line-more.js')({ browser, port, fileUrl, check, open, shot, waitFor, typeLine });
    // ---------- 27. sloučení vráceného odkazu do mé verze ----------
    await require('./smoke-merge.js')({ browser, port, fileUrl, check, open, shot, waitFor, typeLine });
    // ---------- 28. záloha × GitHub ----------
    await require('./smoke-backup-share.js')({ browser, port, fileUrl, check, open, shot, waitFor, typeLine });
    // ---------- 29. důraz a počet slabik (krok C) ----------
    await require('./smoke-stress.js')({ browser, port, fileUrl, check, open, shot, waitFor, typeLine });
    // ---------- 30. Google Disk ----------
    await require('./smoke-drive.js')({ browser, port, fileUrl, check, open, shot, waitFor, typeLine });
    // ---------- 31. přepnutí kombinace nechá stránku na místě ----------
    await require('./smoke-combo-scroll.js')({ browser, port, fileUrl, check, open, shot, waitFor, typeLine });
    // ---------- 32. hlasování s iniciálami a Rozhodnuto ----------
    await require('./smoke-votes.js')({ browser, port, fileUrl, check, open, shot, waitFor, typeLine });
    // ---------- 33. místo pod písní po zmizení lišty dole ----------
    await require('./smoke-bottom-room.js')({ browser, port, fileUrl, check, open, shot, waitFor, typeLine });
    // ---------- 34. zobrazení akordů ----------
    await require('./smoke-chords.js')({ browser, port, fileUrl, check, open, shot, waitFor, typeLine });
    // ---------- 35. pořadí písní štítku ----------
    await require('./smoke-setlist.js')({ browser, port, fileUrl, check, open, shot, waitFor, typeLine });
    // ---------- 36. zpěvník ----------
    await require('./smoke-songbook.js')({ browser, port, fileUrl, check, open, shot, waitFor, typeLine });
    await require('./smoke-song-panel.js')({ browser, port, fileUrl, check, open, shot, waitFor, typeLine });
    // ---------- 39. polohy akordů ----------
    await require('./smoke-chord-pos.js')({ browser, port, fileUrl, check, open, shot, waitFor, typeLine });
    // ---------- 40. prázdný řádek jde smazat ----------
    await require('./smoke-blank-line.js')({ browser, port, fileUrl, check, open, shot, waitFor, typeLine });
    // ---------- 41. knihovny kapel (dva členové na jednom repu) ----------
    await require('./smoke-band.js')({ browser, port, fileUrl, check, open, shot, waitFor, typeLine });
    // ---------- 42. vzhled: Systém / Světlý / Tmavý ----------
    await require('./smoke-theme.js')({ browser, port, fileUrl, check, open, shot, waitFor, typeLine });
    // ---------- 43. akordy v této písni (pole písně kh) ----------
    await require('./smoke-chords-hidden.js')({ browser, port, fileUrl, check, open, shot, waitFor, typeLine });
    // ---------- 44. rozepsaný text nezmizí (smazání v jiné kartě, plné úložiště) ----------
    await require('./smoke-unsaved.js')({ browser, port, fileUrl, check, open, shot, waitFor, typeLine });
    // ---------- 45. Sdílet nevydá starou verzi písně (tools/smoke-share-fresh.js) ----------
    await require('./smoke-share-fresh.js')({ browser, port, fileUrl, check, open, shot, waitFor, typeLine });
    // ---------- 46. Soubor z lišty plného úložiště (tools/smoke-quota-file.js) ----------
    await require('./smoke-quota-file.js')({ browser, port, fileUrl, check, open, shot, waitFor, typeLine });
    // ---------- 47. Sdílet: QR kód a výraznější soubor (tools/smoke-share-qr.js) ----------
    await require('./smoke-share-qr.js')({ browser, port, fileUrl, check, open, shot, waitFor, typeLine });
    // ---------- 48. Synchronizace a přepnutí písně při plném úložišti (tools/smoke-sync-quota.js) ----------
    await require('./smoke-sync-quota.js')({ browser, port, fileUrl, check, open, shot, waitFor, typeLine });
    } // sections
  } catch (e) {
    await dumpFailure(e);
    failures++;
  } finally {
    server.close();
    await browser.close();
    releaseLock();
  }
  console.log(`\nsmoke: ${passed} ok, ${failures} selhalo`);
  if (failures) process.exitCode = 1;
}

main().catch((e) => {
  console.error(`✖ VÝJIMKA mimo prohlížeč po kontrole ${lastCheck}`);
  console.error(e instanceof Error ? e.stack : e);
  process.exitCode = 1;
});
