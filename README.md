# Lyricon

Psaní textů písní s variantami řádků, kombinacemi a sdílením celého stavu přes odkaz.
Statická aplikace bez serveru a bez sestavení: stačí otevřít `index.html`. Přes localhost nebo HTTPS
se dá nainstalovat jako aplikace (PWA) a funguje i offline. Jen volitelné přihlášení přes GitHub nebo Google
potřebuje malou přihlašovací službu (viz [Ukládání do GitHubu](#ukládání-do-githubu) a
[Ukládání na Google Disk](#ukládání-na-google-disk)); písně přes ni nejdou.

Stav: **první verze (kroky 1–6)** – knihovna písní, psaní jako v textovém editoru, varianty řádků
(● používám, ♥ líbí se mi), kombinace, pohled Oblíbené, Čtení a TXT, poznámky s iniciálami, sdílení
odkazem a souborem, rozložení pro telefon, instalace a offline, ukázková píseň, nápověda zkratek.
**v1.1:** záloha celé knihovny do souboru a obnovení se sloučením, trvalé úložiště prohlížeče a ukládání
do vlastního GitHub repa s automatickou synchronizací (`src/sync.js`, `src/ghui.js`): na https://app.lyricon.cz
**Přihlásit přes GitHub** (GitHub App, výběr repa, obnova tokenu, Přihlásit znovu po vypršení, odhlášení),
všude vlastní token pod *Pokročilé*. Druhé úložiště: **Přihlásit přes Google** ukládá písně do složky
Lyricon na Google Disku (`src/gauth.js`, `src/gdrive.js`). Souběžné přídavky ze dvou zařízení se při synchronizaci sloučí.
**Sloučení vráceného odkazu:** když autor otevře odkaz na svou píseň s cizími úpravami, lišta nabídne
**Sloučit do mé verze** nebo Otevřít jako kopii.
**v1.2:** akce knihovny pro AI (`src/actions.js`, nástroje `lyricon_*`), štítky písně (pole `g`) a formát
pro kapelu (hlasy u srdíček, Rozhodnuto, akordy, viz
[docs/url-format.md](docs/url-format.md) kap. 2a).
**Most `lyricon-mcp`** ([mcp/README.md](mcp/README.md)) – MCP server přes stdio pro Claude Code
a Claude Desktop, spojení s otevřenou kartou přes WebSocket jen na 127.0.0.1, párování jednorázovým kódem.
Instalace jedním příkazem: `claude mcp add --scope user lyricon -- npx -y github:samius/lyricon#v0.2.0`. Instalace je připnutá
na vydanou verzi (`#v0.2.0` na konci odkazu); novější verze přijde s novým odkazem. Starší most s novou
aplikací dál funguje, jen `lyricon_status` hlásí, že se verze liší, a AI nevidí nové op; aktualizace =
přidat lyricon do Claude znovu s novým odkazem ([mcp/README.md](mcp/README.md#aktualizace),
[docs/mcp-protocol.md](docs/mcp-protocol.md) kap. 5).
**Připojení AI v aplikaci:** *✦ Připojit AI* v patičce knihovny (jen počítač; Chrome, Edge,
Firefox), kód od AI, ukazatel *✦ AI* v hlavičce, lišta po každé změně od AI s Vrátit, značky ✦ u změněných
řádků, přehled změn, potvrzení smazání v aplikaci, zápis do otevřené písně až v pauze psaní; přejmenování
a smazání v knihovně jdou přes stejné akce. **Hlasy a Rozhodnuto pro AI:** srdíčko od AI (`setHeart`,
`setComboHeart`) je hlas uživatele a nese jeho iniciály z prohlížeče (stejné jako u poznámek). Bez iniciál
u srdíčka, kde už někdo hlasoval jménem, skončí chybou (AI má uživatele požádat, ať si iniciály vyplní).
`setMain` na rozhodnutém řádku skončí chybou. Od mostu 0.2.0 má AI op `setDecided { line, d }` (jen když
o to uživatel požádá): bez potvrzení, ✦ u řádku, Ctrl+Z ji vrátí. **Rýmy:** v panelu Řádek odkaz *Rýmy na „slovo“ ↗* (Alt+R)
otevře rymovac.cz s posledním slovem řádku nebo výběrem.
**Štítky v UI:** řádek štítků nad textem písně v Psaní (*+ Štítek* s našeptávačem), štítky u písní v knihovně
a filtr knihovny podle štítků; změny štítků od AI mají vlastní lišty. **WebMCP:** když prohlížeč nabízí
`navigator.modelContext`, aplikace mu sama zaregistruje tytéž nástroje `lyricon_*` (bez mostu a párování).
**Přízvuky (logika a formát, zatím bez UI):** důrazné slabiky v textu (`src/stress.js`: VERZÁLKY v jádru = důraz,
`+` před písmenem vynutí důraz, `\+` `\*` `\\` doslovně, `*DJ*` skutečné verzálky; přepnutí důrazu na slabice)
a počet slabik (`src/syllables.js`: čeština s výjimkami, angličtina heuristikou, korpus
`test/data/syllables-cs.txt`). Odkaz, soubor, záloha, synchronizace i sloučení nesou režim důrazu, jazyk
a ruční počet slabik (pole `st`, `lg`, `sy`, [docs/url-format.md](docs/url-format.md) kap. 2b); TXT písně
v režimu důrazu je bez značek. V aplikaci se režim zatím zapnout nedá.
Nasazení na web: [DEPLOY.md](DEPLOY.md).

## Spuštění

Aplikace písně neposílá na žádný server: píseň je v adrese za `#` a v úložišti prohlížeče. Výjimky jen na
tvůj pokyn: připojený GitHub nebo Google Disk (písně jdou z prohlížeče přímo na `api.github.com`, resp.
`www.googleapis.com`; při přihlášení jde přes přihlašovací službu na stejné adrese jen kód a tokeny, ne písně), připojená AI (most
lyricon-mcp jen na tomto počítači, `ws://127.0.0.1`; co AI přečte, je součástí tvé konverzace s ní) a odkaz
**Rýmy**, který otevře rymovac.cz v nové kartě s tím jedním slovem.

| Jak | Postup | Instalace a offline |
|---|---|---|
| **ze souboru** | otevři `index.html` dvojklikem nebo přetažením do prohlížeče (`file:///…/lyricon/index.html`) | ne – prohlížeč service worker z `file://` nespustí; aplikace jinak funguje celá |
| **z podadresáře** | celou složku dej kamkoli na web nebo do jiné složky (`https://example.org/neco/lyricon/`); všechny cesty jsou relativní | ano, je-li to HTTPS |
| **přes localhost** | ve složce repa (nebo `dist/`) spusť libovolný statický server, např. `python3 -m http.server 8000`, a otevři `http://localhost:8000/` | ano (localhost prohlížeč bere jako zabezpečený) |
| **web** | https://app.lyricon.cz (vlastní instalace: [DEPLOY.md](DEPLOY.md)) | ano |

Úložiště prohlížeče je pro každý původ zvlášť: písně z `file://`, z `localhost:8000` a z webu jsou
tři různé knihovny. Mezi nimi se píseň přenese odkazem nebo souborem (níže).

**Ukázka:** v prázdné knihovně (a vždy v menu **+ Nová píseň**) je **Ukázková píseň** „Marešův Blues“ –
rozepsaný blues na slova hymny Kde domov můj (text J. K. Tyl, volné dílo) s variantami řádků, akordy
(i na konci řádku), důrazem a počtem slabik, srdíčky s hlasy, pěti kombinacemi, poznámkami spoluautorů
u variant a vzkazem k písni. Každé
otevření založí novou píseň, kterou jde upravit nebo smazat. Nezměněná ukázka se do GitHubu neodesílá.

### Instalace (PWA)

Jen přes HTTPS nebo localhost (ne z `file://`):

- **Chrome / Edge na počítači:** ikona instalace v adresním řádku, nebo menu ⋮ → *Nainstalovat Lyricon*.
- **Android (Chrome):** menu ⋮ → *Přidat na plochu* / *Nainstalovat aplikaci*.
- **iPhone, iPad (Safari):** Sdílet → *Přidat na plochu*.

Nainstalovaná aplikace nemá adresní řádek: odkaz od někoho otevřeš v knihovně přes **Vložit odkaz nebo
soubor**, svůj pošleš tlačítkem **Sdílet**. Spuštění z ikony otevře naposledy upravenou píseň.

### Offline

Po prvním načtení přes HTTPS nebo localhost si service worker (`sw.js`) uloží **jen soubory aplikace**
(seznam v `sw.js`). Další spuštění i obnovení stránky pak funguje bez sítě, včetně úprav, ukládání
a nového odkazu. Data písní v cache nejsou nikdy: jsou v adrese a v `localStorage` (jako adresy).
Nová verze aplikace se stáhne na pozadí při dalším spuštění s připojením a použije se po dalším
obnovení stránky; otevřená píseň se tím neztratí.

### Předávání písně (odkaz a soubor)

1. **Sdílet** (hlavička, Ctrl+Shift+S) počká na poslední změnu a nabídne **Kopírovat odkaz**. Odkaz
   obsahuje celou píseň.
2. Příjemce odkaz otevře:
   - v prohlížeči, když je aplikace na webu (stejná adresa) – stačí kliknout;
   - ve **své instalaci** (jiný počítač, `file://`, nainstalovaná PWA): v knihovně **Vložit odkaz nebo
     soubor** a vložit celý odkaz (i s cizí cestou `file:///C:/…`) nebo jen část za `#`.
3. Příjemce doplní variantu nebo poznámku (s iniciálami v poli **Podpis**) a pošle **nový** odkaz.
   Původní odkaz dál ukazuje původní stav.
4. Když autor otevře vrácený odkaz na svou píseň (stejné ID, nebo kopie s `o` = ID jeho písně), otevře se
   jeho verze beze změny a lišta řekne, co je v odkazu navíc: [Prohlédnout a sloučit] otevře dialog
   **Sloučit do mé verze** (vybereš, co si vezmeš; u sporů je výchozí tvoje znění, po sloučení jde Vrátit),
   [Otevřít jako kopii] uloží odkaz jako kopii „… (z odkazu 26. 12.)“. Bez volby se nic nezapíše; když v odkazu
   nic nového není, lišta jen řekne „Všechno z odkazu už máš…“.

**Soubor `.lyricon`** (v dialogu Sdílet *Stáhnout soubor*, na telefonu *Poslat soubor…*) nese stejný stav jako odkaz. Hodí se
pro dlouhé písně (odkaz nad 8 000 znaků může e-mail nebo chat zkrátit) a otevírá se stejně: Vložit
odkaz nebo soubor (výběr souboru nebo přetažení). TXT je jen výsledný text ke čtení, zpět se nenačte.

### Záloha knihovny a trvalé úložiště

Písně jsou jen v úložišti prohlížeče. **☁ Úložiště a záloha** (patička knihovny, Alt+U) otevře dialog:

- **Stáhnout zálohu knihovny** – jeden soubor se všemi písněmi
  `lyricon-zaloha-knihovny-RRRR-MM-DD.lyricon-knihovna` (čitelný JSON
  `{"format":"lyricon-library","v":1,"exported":…,"songs":[…]}`, jedna píseň na řádek, bez stavu pohledu).
  Nic jiného z prohlížeče v něm není.
- **Obnovit ze zálohy…** (výběr souboru nebo přetažení do dialogu) – po potvrzení se písně **přidají**:
  stejná píseň se přeskočí, nová se přidá, jiná verze písně, kterou už máš, se uloží jako kopie
  „… (ze zálohy 26. 12.)“ (datum zálohy; knihovna ukáže původní název a pod ním štítek „ze zálohy 26. 12.“). Nic se nesmaže ani nepřepíše, poškozená píseň v záloze zbytek
  nezastaví. Stejnou zálohu jde obnovit opakovaně, podruhé nic nepřibude.
- Oba druhy souborů jdou do obou vstupů: záloha vložená přes **Vložit odkaz nebo soubor** (i přetažená
  na stránku) nabídne obnovení, soubor s jednou písní v **Obnovit ze zálohy…** se otevře jako píseň.
  Rozhoduje pole `format` v souboru, ne přípona. Limit souboru zálohy 20 MB.
- **Trvalé úložiště prohlížeče** (`navigator.storage.persist()`): aplikace o něj požádá bez ptaní při
  první úpravě písně v každém spuštění, při stažení zálohy a při připojení GitHubu, jen když ještě není
  povolené (Chromium a Safari rozhodnou samy). Firefox se ptá dialogem, proto v něm jen při stažení zálohy
  a připojení GitHubu, ne uprostřed psaní. Výsledek ukazuje sekce *Toto zařízení*
  v dialogu (na `file://` a v prohlížeči bez API se nezobrazuje). Když prohlížeč žádost zamítne a v knihovně
  jsou aspoň 3 vlastní písně, ukáže se jednou lišta s odkazem na zálohu; po zavření už nikdy
  (`lyricon:persist-tip` v `localStorage`).

### Ukládání do GitHubu

Písně jde ukládat do vlastního GitHub repa a mít je tak na více zařízeních. Server Lyriconu písně
neukládá: prohlížeč volá přímo `api.github.com` (Contents API).

**Přihlásit přes GitHub** (jen na https://app.lyricon.cz, nebo ve vlastní instalaci s přihlášením,
[DEPLOY.md](DEPLOY.md) kap. 6): ☁ Úložiště a záloha → *Přihlásit přes GitHub* → GitHub se zeptá na
souhlas a při první návštěvě na výběr repa (*Only select repositories* → jedno soukromé repo; *Vytvořit repo ↗*
ho předvyplní). Zpátky v aplikaci vybereš repo (když jich Lyricon vidí víc; veřejné nejdřív varuje) a hned
proběhne první synchronizace. Lyricon smí jen *Contents* (čtení a zápis) vybraných rep a povinné *Metadata* jen pro čtení. Přihlášení platí 8 h a samo se
obnovuje (až 6 měsíců bez použití); když GitHub obnovu odmítne (přístup zrušený na GitHubu), aplikace
ukáže „Přihlášení k GitHubu vypršelo.“ a *Přihlásit znovu* naváže na stejné repo. Výměnu kódu za token
dělá malá služba na stejné adrese (`/auth/github/*`, Pages Function); tokeny jsou jen v `localStorage`
`lyricon:gh-auth`. Na `file://` a ve vlastních instalacích bez přihlašovací služby se přihlášení nenabízí – tam funguje vlastní token.

**Vlastní token** (*Pokročilé: vlastní token* → *Připojit tokenem…*, na `file://` rovnou *Připojit GitHub*):

1. Na GitHubu založ **soukromé** repo (třeba `lyricon-texty`) a vytvoř **fine-grained token**
   (Settings → Developer settings → Fine-grained tokens): *Only select repositories* → to jedno repo,
   *Permissions → Contents: Read and write*. Podrobný návod je přímo v aplikaci (odkaz ve formuláři).
2. **☁ Úložiště a záloha → Připojit GitHub**: repo (`vlastník/repo` nebo adresa `https://github.com/…`),
   token, v *Pokročilé* případně větev (prázdná = výchozí), složka (výchozí `lyricon`, prázdná = kořen repa)
   a **Ukládat vedle písně i čitelný TXT** (výchozí vypnuto).
3. **Připojit tokenem** ověří token a repo a hned synchronizuje. U klasického tokenu (`ghp_…`, platí pro
   všechna tvá repa) a u veřejného repa se nejdřív zeptá.
   Token jen pro čtení (*Contents: Read-only*) se při připojení pozná jen tehdy, když ve složce ještě není
   `README.md` (Lyricon ho zkusí založit). Když README už je, připojení projde (GitHub u fine-grained tokenu
   hlásí práva uživatele, ne tokenu, a jiný způsob ověření by musel něco zapsat do repa) a hláška
   „Token nemá právo zapisovat“ přijde až s první synchronizací, která něco odesílá.

V repu: `<složka>/README.md` (co tam je a že soubory needitovat ručně) a `<složka>/songs/<id>.lyricon` –
jeden soubor na píseň, stejný formát jako soubor ze Sdílet. Každé uložení i smazání je commit
„lyricon: <název písně>“ / „lyricon: smazáno – <název>“.

- **Automatická synchronizace**: změny se odešlou 15 s po poslední úpravě (při souvislém psaní nejpozději
  po 3 min) a hned při odchodu z písně nebo ze stránky; novější verze se stáhnou při startu, po návratu
  do karty, po připojení k síti a každé 2 min (neviditelná karta nestahuje). Průchod drží Web Lock
  `lyricon-sync`, takže víc karet nesynchronizuje naráz. Offline se nic nezkouší, změny počkají v zařízení.
- **Ukazatel v hlavičce** (místo místního „Uloženo“): „Uloženo ☁✓“ (vše v GitHubu), „Uloženo ☁“ (v zařízení,
  odeslání čeká), „Ukládám… ☁“ (až po 1 s), „Uloženo v zařízení · offline“, „⚠ GitHub neukládá“. Na telefonu
  jen ikona při offline (☁⨯) a chybě (⚠). Klepnutí otevře ☁ Úložiště a záloha. Výpadek GitHubu (5xx, limit)
  se prvních 10 min ukazuje jako offline, pak jako chyba.
- **Synchronizovat teď** (dialog a patička knihovny) pošle změny a stáhne novější verze hned a vypíše
  výsledek. Offline je tlačítko neaktivní. Při stahování mnoha písní ukazuje průběh „Načítám písně
  z GitHubu… 8 z 40“.
- Automatika je tichá: lištu ukáže jen u kopie ze souběhu (se Zobrazit), smazání na jiném zařízení a nové
  chyby (jednou). Otevřená píseň změněná jinde se přenačte („Píseň byla aktualizována z jiného zařízení.“);
  když v ní právě píšeš, nic se nepřepíše a lišta nabídne Načíst změny. Píseň otevřenou v kartě, kterou jiná
  karta smazala (Odpojit a smazat), další úprava neuloží zpět – otevře se nová prázdná píseň.
- **TXT vedle písně** (Pokročilé): po každém odeslání písně i `<složka>/txt/<id>.txt` s čitelným textem
  (jako tlačítko TXT); smazání písně smaže i TXT. Nezměněný TXT se neposílá. U písní, které se od zapnutí
  nezměnily, TXT vznikne až s další úpravou.
- Píseň změněná na dvou zařízeních zároveň: když obě zařízení jen **přidávala** (nové řádky, znění, části,
  kombinace, srdíčka, štítky, text na konci poznámky), synchronizace změny **sloučí** pod původním ID
  (stejná pravidla jako sloučení vráceného odkazu, `LC.merge`) a ohlásí „N písní se změnilo na dvou zařízeních – změny jsou sloučené.“, u otevřené
  písně lišta „Píseň byla sloučena se změnami z jiného zařízení.“ Jinak (přepsaný text, smazaný nebo
  přesunutý řádek, jiná hlavní volba nebo název, limit) se nic nepřepíše a vznikne kopie
  „… (souběžná úprava D. M.)“; u otevřené písně to oznámí lišta nahoře s Otevřít verzi z jiného zařízení.
- Smazání písně se při synchronizaci smaže i v repu a na dalších zařízeních. Když by se mělo naráz smazat
  víc písní (polovina a víc), aplikace se zeptá.
- Druhé zařízení se stejným repem písně **sloučí** (nic se nesmaže); prázdný prohlížeč po vložení tokenu
  stáhne všechno.
- Chyby (token přestal fungovat, repo nenalezeno, jen pro čtení, limit GitHubu, offline…) se ukážou
  v dialogu i v liště s akcí (Vyměnit token, Upravit připojení). Soubor v repu, který nejde přečíst,
  se přeskočí a vypíše; nic se kvůli němu nesmaže.
- **Odpojit a zapomenout token**: token i nastavení zmizí z prohlížeče, písně v GitHubu zůstanou. Volitelně
  smaže písně i z tohoto zařízení (cizí počítač). Token dál platí, dokud ho nezrušíš na GitHubu.

**Token** je uložený jen v `localStorage` tohoto prohlížeče (`lyricon:gh-auth`). Nikdy není v odkazu,
souboru `.lyricon`, záloze knihovny, v repu, v adrese požadavku ani v hláškách a konzoli (hlídá lint
a smoke 19). Kdo má přístup k profilu prohlížeče, token přečte – nepřipojuj GitHub na cizím počítači.
Z `file://` ho může přečíst i jiný soubor otevřený z disku; bezpečnější je Lyricon na webu.

### Ukládání na Google Disk

Na https://app.lyricon.cz: ☁ Úložiště a záloha → **Přihlásit přes Google** → souhlas na Googlu → písně se
ukládají do složky **Lyricon** na tvém Disku (první zařízení ji založí, další ji najdou a písně stáhnou).
Lyricon má jen oprávnění `drive.file`: vidí jen soubory, které sám vytvořil, ostatní soubory ani účet Google
nevidí. Synchronizace, ukazatel, souběžné úpravy (sloučení nebo kopie) a offline fungují stejně jako
u GitHubu; smazaná píseň jde na Disku do koše. Aktivní je jedno úložiště – přechod GitHub ↔ Disk = odhlásit
se a přihlásit k druhému, písně v zařízení zůstanou a do nového úložiště se nahrají. Tokeny jsou jen
v `localStorage` `lyricon:gd-auth`, výměnu kódu dělá služba `/auth/google/*` (Pages Function, client secret
jen v Cloudflare). Na `file://` se Google nenabízí. Nasazení a ruční kontrola: [DEPLOY.md](DEPLOY.md) kap. 7.

### Soukromí odkazu

- Odkaz **není šifrovaný**. Komprese a Base64URL text jen zkrátí. Kdo má odkaz nebo soubor, uvidí
  celou píseň: i nepoužité varianty, srdíčka, kombinace, poznámky a iniciály. Dialog Sdílet to říká.
- Část za `#` prohlížeč na server neposílá (ani na app.lyricon.cz), ale odkaz uvidí každá služba,
  přes kterou ho pošleš (e-mail, chat), a zůstane v historii prohlížeče.
- Aplikace nemá účty, měřicí kód ani cizí zdroje (CSP `'self'`, pro připojení `https://api.github.com`
  a `ws://127.0.0.1:47815`–`47819` pro most lyricon-mcp); texty odesílá jen do tvého GitHub repa, když ho
  připojíš, a AI, když ji připojíš (co AI přečte, je součástí tvé konverzace s Claude). Přihlašovací služba
  (`/auth/github/*` na stejné adrese) dostane jen kód a tokeny GitHubu, tokeny ani písně neukládá a nic neloguje; se zapnutým
  Rate Limiting bindingem `AUTH_RATE_LIMIT` jen krátkodobě počítá požadavky podle IP adresy a cesty (okno Cloudflare
  Rate Limiting je 10 nebo 60 s).
- **Rýmy** (Alt+R): odkaz otevře `https://rymovac.cz/rymy/<slovo>` v nové kartě (`noopener noreferrer`),
  pošle se jen to jedno slovo a jen po kliknutí. CSP se kvůli tomu nemění (je to obyčejný odkaz).

### Formát odkazu a jeho omezení

`…/index.html#lc1.z.<Base64URL(gzip(JSON))>` – čitelný příznak formátu a verze `lc1`, `z` = gzip,
`j` = nekomprimovaný JSON (prohlížeč bez `CompressionStream`, zápis při zavírání stránky). Podrobně:
[docs/url-format.md](docs/url-format.md).

- Délka roste s obsahem: krátká píseň ~1–2 kB, píseň s desítkami variant a kombinací ~8–30 kB.
  Nad 8 000 znaků Sdílet varuje a nabídne soubor. Prohlížeč z adresního řádku otevře odkaz zhruba do 2 MB.
- Limity při otevření: rozbalený JSON nejvýš 2 MiB, části ≤ 500, řádky ≤ 5 000, varianty ≤ 20 000,
  kombinace ≤ 2 000, verš ≤ 2 000 znaků, poznámka ≤ 10 000. Poškozený, zkrácený nebo příliš velký odkaz
  ukáže chybu a nic nepřepíše; odkaz z novější verze požádá o aktualizaci.
- `localStorage` obsahuje jen adresy (`lyricon:song:<id>` → celý odkaz, `lyricon:last`, `lyricon:sign`)
  a od v1.1 příznak `lyricon:persist-tip` (lišta o trvalém úložišti už byla).
  Když je úložiště plné, píseň zůstane v adrese a aplikace nabídne stažení souboru.
- Žádné slučování: dvě verze písně jsou dvě samostatné kopie.
- Odkaz nese i **štítky** písně a pole pro kapelu (hlasy u srdíček, Rozhodnuto, akordy); starší odkazy bez
  nich se otevřou beze změny, verze zůstává `lc1`.

## Ovládání

| Klávesa | Akce |
|---|---|
| Enter | rozdělí řádek v místě kurzoru (řádek s variantami se nedělí, jen přibude řádek pod) |
| Enter na prázdném řádku | konec části: řádky od něj jdou do nové části „Sloka N“ |
| Backspace na začátku řádku | spojí s předchozím řádkem (jen řádky bez variant a do limitu 2000 znaků); na začátku části spojí části (lišta s Vrátit) |
| ↑ / ↓ | v zalomeném řádku po vizuálních řádcích, z první / poslední přejde na předchozí / další řádek |
| Ctrl+Enter | nová varianta řádku (kopie používaného znění); nezměněná nebo prázdná po Esc / odchodu zmizí |
| Alt+↑ / Alt+↓ | přepne používanou variantu |
| Alt+L | můj hlas (líbí se mi) u používané varianty |
| Shift+Alt+↑ / ↓ | přidá k označení pro kombinaci úsek od řádku, kde se začalo (jiné označené řádky zůstanou) |
| Ctrl+K | uloží kombinaci z označených řádků |
| Ctrl+Z / Ctrl+Shift+Z | zpět / znovu |
| Ctrl+Shift+S | Sdílet |
| Ctrl+\ | knihovna |
| Alt+1 / Alt+2 / Alt+3 | Psaní / Oblíbené / Čtení |
| Alt+U | Úložiště a záloha |
| Alt+K | akord u kurzoru: bublina nad písmenem (v řádku i v kartě varianty) |
| Alt+Shift+K | zobrazí / skryje akordy ve všech písních na tomto zařízení (jen v písni s akordy) |
| Esc | zavře menu, dialog, panel řádku; zruší označení řádků; zavře kartu kombinace, knihovnu |
| ? (mimo psaní textu) | nápověda klávesových zkratek (také `?` v hlavičce, na telefonu v knihovně) |

Na Macu ⌘ místo Ctrl, ⌥ místo Alt. Vložení víceřádkového textu (Ctrl+V) ho rozdělí na části a řádky
(prázdný řádek = nová část, `[Refrén]`, `Refrén:`, `R:`, `2.` = název části); lišta nabídne Vrátit
nebo Vložit jako jeden řádek. Totéž v knihovně přes **+ Nová píseň → Vložit text**.

**Knihovna** (vlevo, na užším okně a telefonu přes ☰) ukazuje písně z tohoto prohlížeče seřazené
podle poslední úpravy; přehled vzniká dekódováním odkazů v localStorage. Menu `⋯`: Přejmenovat,
Duplikovat, Smazat (s Vrátit). Nová píseň se do knihovny zapíše až po prvním napsaném znaku.

**Štítky** (kapela, stav, setlist…) jsou volný text u písně, nejvýš 10 štítků po 30 znacích.
- **+ Štítek** nad první částí v Psaní otevře pole s našeptávačem: bez psaní nabídne nejpoužívanější štítky
  z knihovny, při psaní hledá kdekoli ve štítku bez ohledu na velikost písmen a diakritiku. Enter nebo čárka
  štítek přidá (zvýrazněný návrh, jinak napsaný text), ↑ ↓ vybírá, Tab převezme návrh do pole, Esc pole zavře.
  Napsaný tvar se sjednotí na ten, který už v knihovně je (*hotovo* → *Hotovo*); velikost písmen se
  nerozlišuje, diakritika ano. `×` u čipu štítek odebere (lišta s Vrátit, i Ctrl+Z).
- V **knihovně** jsou štítky šedě za datem. **Filtr podle štítků** (pod tlačítky, jen když nějaká píseň
  štítek má): víc vybraných štítků = písně, které mají všechny; číslo u čipu = kolik písní by zůstalo;
  „3 z 14 písní [Zrušit]“. Otevřená píseň zůstává v seznamu i mimo filtr. Filtr přežije obnovení stránky
  (pamatuje si ho karta v `sessionStorage` `lyricon:tag-filter`).
- Štítky jsou v odkazu, souboru `.lyricon`, na GitHubu a v nástrojích AI; v Čtení, TXT ani Oblíbených nejsou.

**Čtení** ukáže jen výsledný text; **TXT** stáhne `<název-písně>.txt` (název, `[Část]`, verše, UTF-8, `\n`).

Dlouhý řádek se v editoru i v kartě varianty zalamuje, nikdy se neusekne.

**Kombinace** = pojmenovaná skupina řádků, každý s konkrétní variantou (např. dva řádky, které se rýmují
jen v určitém znění). Bez omezení na dvojice, i přes víc částí; různé kombinace smí sdílet řádek
i variantu (oprava textu varianty se projeví ve všech).

- **Označení řádků:** klik do okraje řádku (číslo vlevo) a Shift+klik do okraje dalšího = úsek;
  Ctrl/⌘+klik přidá i nesousední řádek; Shift+Alt+↑/↓ z klávesnice; **Vybrat část** v záhlaví nebo
  v menu části `▾`; na telefonu v panelu řádku **Vybrat více řádků** (zaškrtávátka u řádků).
  Rozpracované označení je v odkazu (přežije reload i poslání odkazu).
- **Uložit kombinaci** (lišta dole nebo Ctrl+K) uloží právě používané varianty označených řádků
  a otevře kartu kombinace s názvem „Kombinace N“ k přejmenování.
- **Karta kombinace** (pravý panel, na telefonu spodní panel): název, ♥ (nezávislé na srdíčkách
  řádků), pro každý řádek výběr varianty, **Použít** / **✓ Použito**, `⋯` → Přejmenovat, Smazat (s Vrátit).
  Klik na „Sloka 1 · ř. 2“ ukáže řádek v textu.
- **Čipy nad částí:** kombinace má čip v části se svým prvním řádkem; stisknutý (zelený) = použitá.
  Klik = Použít (jeden krok Zpět, ostatní řádky a srdíčka se nemění), u použité otevře kartu.
  Najetí myší podbarví řádky kombinace.
- **⛓N** na konci řádku = řádek je v N kombinacích (zelené, když je některá použitá). Panel řádku ukazuje
  „V kombinacích (N)“ a u každé varianty, ve kterých kombinacích je.
- **Smazání** varianty, řádku nebo části, které jsou v kombinacích, se nejdřív zeptá a vypíše dotčené
  kombinace: z kombinace vypadne jen ten řádek, kombinace s jediným zbylým řádkem zanikne. Lišta
  nabídne Vrátit (vrátí vše přesně), funguje i Ctrl+Z.

**Oblíbené** (přepínač pohledů nahoře, na telefonu spodní lišta, Alt+2; pohled je v odkazu) ukazuje celou píseň
v pořadí, jen pro výběr, psát se tu nedá:

- U řádku s aspoň jednou variantou se srdíčkem je **používané znění velkým písmem** (● používám) a pod ním
  **ostatní oblíbené varianty menším písmem** s tlačítkem **Používat** = změna hlavní varianty přímo tady
  (projeví se v editoru i v odkazu). ♥ u varianty jde odebrat (lišta s Vrátit); hlavní se tím nemění.
- Řádky bez srdíček jsou pro souvislost vidět ztlumeně; **Jen řádky s ♥** je schová (pamatuje si to jen
  tahle karta prohlížeče, do odkazu nepatří).
- **Oblíbené kombinace** (♥ kombinace, nezávislé na srdíčkách řádků) jsou vždy celá skupina řádků se zněním
  z kombinace, v místě svého prvního řádku, s **Použít** / **✓ Použito**. Šedé znění v kartě = teď se používá jiné.
- Klik na text řádku přepne do Psaní s kurzorem v tom řádku. Bez srdíček krátká nápověda, co označit.

Kombinace jen z řádků, které mají jediné znění, je vždy „použitá“ a od jiných kombinací stejných řádků se neliší;
karta kombinace i Oblíbené to řeknou krátkou nápovědou.

**Poznámky** (jedna u každého objektu, víceřádkové, ukládají se při psaní; prázdná = smazaná):

- **k variantě** – v kartě varianty tlačítko 💬; poznámka zůstane u svého znění i po přepnutí ●. Řádek, jehož
  některá varianta má poznámku, má na konci 💬.
- **ke kombinaci** – v kartě kombinace `⋯` → Poznámka; je vidět v kartě i v Oblíbených.
- **vzkaz k písni** – **Píseň** v hlavičce → sekce Vzkaz k písni (na telefonu spodní panel; na telefonu užším než 360 px je vzkaz i v knihovně). Vzkaz ukazuje tečka u tlačítka Píseň. Po otevření z odkazu ho ukáže lišta
  „Vzkaz k písni od TK: …“ [Zobrazit].
- **Iniciály:** pod textem poznámky je nepovinné pole **Podpis** (1–3 písmena, velká; mezery, tečky a číslice
  se zahodí). Pamatuje si ho tento prohlížeč a předvyplní ho do dalších poznámek. Poznámka nese iniciály toho,
  kdo ji naposledy změnil (štítek před textem, např. `(TK)`); u cizí poznámky upozornění „Píše TK – tvou úpravou
  se podepíšeš ty.“ (s prázdným Podpisem „… po tvé úpravě bude poznámka bez podpisu.“), podpis se přepne až změnou textu. Zpět vrátí text i původní podpis. U variant řádků se autor
  neukazuje. Čtení a TXT poznámky ani iniciály nevypisují.

**Sdílet** (hlavička, Ctrl+Shift+S) počká na poslední změnu (i při rychlém psaní) a otevře dialog: upozornění,
že držitel odkazu uvidí celou píseň včetně nepoužitých variant a poznámek s iniciálami (odkaz není šifrovaný),
odkaz s délkou a **Kopírovat odkaz** (když schránka nejde, odkaz se označí k ruční kopii). Nad 8 000 znaků
varuje, že e-mail nebo chat může odkaz zkrátit, a výrazně nabídne **soubor s písní**; jinak je soubor menší
odkaz. Na telefonu navíc systémové **Sdílet…**, když ho prohlížeč umí.

**Soubor `.lyricon`** = celý stav písně jako čitelný JSON `{"format":"lyricon","v":1,"song":{…}}` (stejná píseň
jako v odkazu, limit 4 MB). Otevře se v knihovně přes **Vložit odkaz nebo soubor** (výběr souboru nebo
přetažení do dialogu či na stránku). Stejné pole přijme i odkaz: celou adresu (i cizí `file:///C:/…`), nebo jen
část za `#`. Otevření se řídí stejnými pravidly jako odkaz: stejný stav otevře uloženou píseň, jiná verze
mé písně nabídne sloučení do mé verze nebo otevření jako kopie (viz Předávání písně, bod 4); bez volby se
nic nepřepíše.

**Dvě karty se stejnou písní:** karta před zápisem ověří, že píseň v úložišti mezitím nezměnila jiná karta.
Když ano, nepřepíše ji a své změny uloží jako kopii „… (souběžná úprava 26. 12.)“ s lištou [Otevřít verzi
z jiné karty]. Karta, ve které se zrovna nic nepíše, rovnou nabídne [Načíst změny].

**Chyby** (poškozený nebo zkrácený odkaz, odkaz z novější verze, příliš velký obsah, špatný soubor) ukáže dialog
a nic se nezapíše. Plné úložiště prohlížeče = trvalá červená lišta s [Stáhnout soubor s písní] a [Uvolnit
místo]; píseň zůstane v paměti i v adrese a po uvolnění místa se zase uloží.

Na telefonu (< 760 px, i telefon na šířku s výškou do 500 px) jsou možnosti řádku ve spodním panelu (klepnutí na číslo variant nebo `⋯`
na konci řádku), knihovna se vysouvá zleva a pohledy (Psaní / Oblíbené / Čtení) jsou ve spodní liště.

### Akordy

Píseň s akordy ukazuje v Psaní nad písmenem štítek akordu, ve Čtení, Oblíbených, kombinacích a kartě
varianty akord nad textem.

**Píseň** v hlavičce (ikona noty s textem, pod 360 px jen ikona) otevře panel Píseň (na telefonu spodní list)
se vším, co platí pro celou píseň: **Akordy**, **Důraz**, **Slabiky**, **Vzkaz k písni**, přehled a kombinace.
U tlačítka je odznak transpozice / capa a tečka, když píseň má vzkaz. Nápověda k akordům (zdroj `docs/akordy.md`,
`npm run help` → `src/help-chords.js`) je v sekci Akordy pod **? Nápověda**; jednorázový tip k akordům se ukáže
při prvním otevření písně s textem (`lyricon:chord-tip`).

- **Zapsat akord** (sekce Akordy, i v písni bez akordů): na počítači bublina u posledního kurzoru ve vybraném
  řádku (bez kurzoru nad prvním slovem, bez výběru v prvním řádku s textem), na telefonu list Řádek → AKORDY
  s vybranou první slabikou.

- **Místa akordu:** písmeno, mezera mezi slovy (štítek na středu mezery se stopkou), začátek řádku (předehra,
  štítek visí vlevo před textem) a konec řádku (dohra). Víc akordů na jednom místě = **sekvence**, píše se
  s čárkou (`C,G,Am`, čárka v závorce nedělí: `G7(b9,13)`) a ukazuje vedle sebe.
- **Zápis na počítači:** **Alt+K** v řádku (nebo v kartě varianty) otevře bublinu nad písmenem u kurzoru (kurzor
  v mezeře = mezera, na konci = konec řádku). Napiš akord, **Mezera / Tab** uloží a skočí na další slovo (po posledním
  slově ještě na konec řádku), **Shift+Tab** na předchozí (z prvního slova na začátek řádku), **Enter** uloží a zavře,
  **Alt+← / →** posune akord o znak (z prvního písmene na začátek řádku), **Esc** zavře bez uložení rozepsaného.
  Prázdné pole na místě s akordy je smaže. Klik myší na akord otevře celé místo k úpravě. Celé jedno otevření
  bubliny vrátí jedno **Zpět**.
- **Zápis dotykem:** panel Řádek → **AKORDY**: pás slabik používané varianty se segmenty **začátek** a **konec**
  na krajích, ťuknutí vybere slabiku, pod ním pole, **◀ ▶** (posun po místech, i do mezer), **+ Další akord na
  stejné místo** a čipy akordů, které píseň už má (ťuknutí uloží a jde na další slabiku; když pole končí čárkou,
  čip akord připíše na stejné místo).
- Akordy se zapisují vždy do varianty, kterou upravuješ. Uloží se, jak je napíšeš (jen první písmeno a–h se zvětší:
  `am` → `Am`); nerozpoznaný zápis (`N.C.`, `x2`) se uloží beze změny a transpozice ho nemění.
- Během transpozice nebo capa akordy psát nejde – aplikace nabídne **Vrátit tóninu**.

- **Píseň** → sekce **Akordy** (v písni s akordy): **Akordy v této písni** (pole písně `kh`, putuje s ní; schová
  akordy jen v této písni všude včetně zpěvníku, zápis nového akordu je zase zapne) a pod ním, když jsou v písni
  zapnuté, **Zobrazit akordy** (Alt+Shift+K, všechny písně na tomto zařízení),
  **Transpozice** −/+, **Capo**, **Posuvky** (podle tóniny / ♯ / ♭) a **Zápis** (H, B česky / B, B♭ anglicky).
- Transpozice a capo jsou jen zobrazení na tomto zařízení (u každé písně zvlášť, klíče `lyricon:chord-*`).
  Odkaz ani soubor je nenesou. **Přepsat akordy v písni o …** transpozici do písně zapíše (Zpět ji vrátí).
- **Stáhnout TXT** a **Kopírovat text** nabídnou **Text s akordy** (řádek akordů nad řádkem textu, jak je vidíš),
  **Jen text** a v písni s důrazem **Se značkami důrazu**.
- Lomený akord (`D/H`) je jeden štítek, bas se transponuje zvlášť a posuvku píše stejně jako kořen (`D/H` +2 → `E/C#`).
- Čtečka obrazovky: u řádku v Psaní popis „Akordy: G na začátku řádku, a moll nad Když, C, G mezi Praha a spí, …“,
  ve Čtení „akord a moll:“ před slovem; lomený akord „D, bas H“.

<!-- napoveda:duraz -->
### Důraz a slabiky

V písni si můžeš vyznačit **přízvučné slabiky** (kam padá doba) a nechat si **spočítat slabiky** v každém řádku. Zapíná se to zvlášť u každé písně a nastavení putuje s písní (odkaz, soubor, GitHub, Google Disk).

#### Zapnout a vypnout

- **Píseň** v liště → sekce **Důraz** a **Slabiky**: přepínače **Důrazné slabiky v této písni** a **Počet slabik u řádků**.
- Přepínač **Zobrazit důraz** (Píseň → Důraz, **Alt+Shift+P**) jen rychle schová nebo ukáže důraz, když chceš text vidět čistý. Na textu nic nemění.

#### Jak zapsat důraz

Důraz = **velké písmeno samohlásky** ve slabice. U slov jako *vlk* nebo *smrt* platí i velké R a L.

| Napíšeš | Uvidíš |
|---|---|
| jdu do PRAhy | jdu do <ins>pra</ins>hy |
| já tě miLUju | já tě mi<ins>lu</ins>ju |
| sám jak VLK | sám jak <ins>vlk</ins> |
| jdu do Prahy | jdu do Prahy |

Velké **jen první písmeno slova** je obyčejné velké písmeno, ne důraz. Proto *Praha*, *Ano* nebo *Eva* na začátku řádku i jména uprostřed zůstanou bez důrazu.

#### Důraz na začátku slova: plus

Když má důraz padnout na první slabiku takového slova, napiš před ni **+** (bez mezery).

| Napíšeš | Uvidíš |
|---|---|
| +Ano, už jdu | <ins>A</ins>no, už jdu |
| +A já nic | <ins>A</ins> já nic |
| a +Eva šla | a <ins>E</ins>va šla |
| A+no | A<ins>no</ins> |

Plus zůstane obyčejným plusem před číslicí, mezi mezerami a na konci slova: *2+1*, *a + b*, *C+*. Plus před písmenem, které má zůstat plusem, napiš se zpětným lomítkem: **\\+Ano** → +Ano.

#### Skutečné verzálky

Zkratky a slova, která mají zůstat velkými písmeny, dej mezi hvězdičky.

| Napíšeš | Uvidíš |
|---|---|
| \*DJ\* hraje | DJ hraje |
| \*OK\*, beru | OK, beru |

Samotnou hvězdičku napíšeš jako **\\\***.

#### Při psaní

V řádku, který právě píšeš, vidíš text přesně tak, jak je napsaný – i s verzálkami a plusy. Slabika, kterou Lyricon bere jako důraz, je hned **tučně**: +**A**no, **VRÁ**tí se. *Ano* na začátku řádku tučně není. Když tučné chybí tam, kde ho čekáš, napiš před slabiku plus.

#### Bez psaní značek

- **Počítač:** dej kurzor do slova a stiskni **Alt+P** (na Macu ⌥P). Přepne důraz na slabice u kurzoru, s výběrem na všech vybraných slabikách.
- **Telefon:** u řádku ťukni na **⋯** a v části **RYTMUS** ťukej na slabiky.

Lyricon sám zapíše verzálky nebo plus, značky znát nemusíš.

#### Počet slabik

Číslo na konci řádku. Lyricon počítá samohlásky:

| Slovo | Slabiky |
|---|---|
| mou-cha, neu-ron | 2 – *ou, au, eu* jsou jedna slabika |
| vlk, smrt | 1 – *r* a *l* mezi souhláskami tvoří slabiku |
| Vl-ta-va | 3 |
| na-u-ka, ne-u-mím | 3 – po předponě se samohlásky nespojují |

- **≈** = v řádku jsou číslice, počet je jen odhad.
- **Ruční oprava:** ⋯ → RYTMUS → **Upravit počet**. U čísla pak je ✎. Když řádek přepíšeš, vrátí se automatický počet.
- **Angličtina:** Píseň → Slabiky → **Jazyk písně**. Počet je odhad, kde nesedí, oprav ho ručně.

#### Co jde ven

- **Čtení a Oblíbené** ukazují důraz podtržením, bez značek.
- **Stáhnout TXT** a **Kopírovat text** nabídnou **Čistý text** (bez důrazu: Praha, Ano, DJ) nebo **Se značkami důrazu** (přesně jak píšeš, jde vložit zpátky do Lyriconu).
<!-- /napoveda:duraz -->

## Testy

Potřeba Node.js 22. Aplikace nemá žádné závislosti; vývojové jsou `typescript` (jen kontrola JSDoc)
a `playwright-core` (smoke test). Jediná runtime závislost kořene je `ws` pro most `mcp/` (kořenový
`package.json` má `bin` `lyricon-mcp`, aby šlo `npx -y github:samius/lyricon#v0.2.0`; aplikace `ws` nenačítá).
`mcp/` je zároveň samostatný balíček `lyricon-mcp` pro budoucí vydání na npm.

```sh
npm install     # i ws pro most a jeho testy (npm run mcp:install už není potřeba)
npm run lint    # tsc --checkJs nad src/ + kontrola zakázaných API (innerHTML, eval…)
npm test        # unit testy (node:test), bez prohlížeče: model, kodek, validace, úložiště, ukázka,
                # seznam souborů pro web, manifest a ikony, service worker (instalace, aktivace, fetch), dist,
                # akce pro AI, štítky, formát pro kapelu; most lyricon-mcp (mcp/test/: falešný MCP klient
                # + falešná aplikace přes WebSocket, Origin/Host, párování, resume, timeouty, porty)
npm run smoke   # headless Chromium, ~1–1,5 min (na atlasu: nice -n 19 npm run smoke);
                # SMOKE_SHOTS=<složka> uloží screenshoty, při výjimce diagnostika do smoke-out/fail-<čas>/
                # dva smoke na jednom stroji neběží naráz: druhý vypíše „čekám na jiný smoke…“ a počká
npm run e2e     # opravdový Claude Code (claude -p, model claude-haiku-5-5, ~0,01 USD) přes most a aplikaci
                # v headless Chromiu; potřebuje přihlášený `claude`, není součástí npm test
npm run check:app  # jen ručně (síť): existuje GitHub App github.com/apps/<appSlug> z config.js? (DEPLOY.md kap. 6.2)
```

**Jak číst `npm run e2e`:** model (haiku) občas úkol nedotáhne, proto při selhání proběhne jeden opakovaný
pokus v čisté kartě (`E2E_ATTEMPTS=1` ho vypne). Poslední řádek *e2e: vše prošlo* = prošel první pokus;
*e2e: prošlo na 2. pokus* = aplikace i most fungují, model poprvé neuspěl (výpis prvního pokusu je výš);
*e2e: selhalo i na 2. pokus* nebo selhané spárování či chyba stránky (ty se neopakují) = zkoumat.

Smoke potřebuje Chromium pro Playwright (`npx playwright-core install chromium-headless-shell`, pokud ještě není).

### Scénáře ze zadání → kontroly

Čísla jsou sekce v `tools/smoke.js` (komentáře `// ---------- N.`); „unit“ = `test/*.test.js`.

| Scénář (zadání, kap. Předání a ověření) | Automaticky |
|---|---|
| Dvě písně, úpravy, obnovení stránky, v `localStorage` jen adresy | smoke 1 (jen klíče `lyricon:*` s adresami, které se dekódují), 8 (dvě písně, přepnutí, reload), 5 (reload hned po psaní), 17 (ukázka); unit `importer`, `collab` (úložiště nad falešným `localStorage`) |
| Oba příklady kombinací: sdílené A, oprava A v obou, nezávislá srdíčka, přepínání jako celek | smoke 14 (přes UI), 15 (Oblíbené); unit `combos`, `model` |
| … změna pořadí | smoke 14 (vložení řádku před refrén), 15 (totéž v Oblíbených), 17 (Refrén posunutý nad sloku přes menu ▾); unit `model` (`moveLine`, `movePart`) |
| Odkaz v prázdném profilu → alternativa + poznámka → nový odkaz; starý i nový stav současně | smoke 3, 16 (s iniciálami, vrácení přes Vložit odkaz s cizí `file://` cestou → kopie, původní beze změny) |
| Diakritika a typografie | smoke 1 („pryč“), 6–7, 16; unit `codec`, `paste`, `text` |
| Víceřádkový text | smoke 7 (vložení textu, části), 12–13 (zalamování), 16 a 17 (víceřádkové poznámky) |
| Dlouhý obsah | smoke 12 (dlouhé řádky), 16 (odkaz nad 8 000 znaků → soubor); unit `codec`, `validate` |
| Poškozený vstup | smoke 4 (poškozený odkaz, novější verze), 16 (zkrácený, příliš velký, špatný soubor, plná kvóta); unit `validate`, `codec` |
| Rychlá úprava těsně před kopírováním | smoke 9 (schránka i ruční kopie), 8b (napsat a hned Zpět), 8c (pomalé kódování) |
| Načtení z lokálního souboru, spuštění z podadresáře | smoke 1 (`file://`), 2 (`/sub/dir/` přes http), 17 (vyrobený `dist/` z `file://` i přes localhost) |
| Offline: opětovné načtení bez sítě a další úpravy | smoke 17 (service worker, cache = přesně soubory ze `sw.js`, offline + zavřený server, reload, úpravy, varianta, nový odkaz, nová karta, data nikdy v cache); unit `webfiles` |
| Instalace PWA | samotnou instalaci jen ručně (headless Chromium ji neumí); automaticky manifest, ikony, SW a smoke 17: Chromium hlásí aplikaci jako instalovatelnou (`Page.getInstallabilityErrors` bez chyb) |
| Historie prohlížeče se neplní psaním | smoke 1, 16 (50 úprav) |
| Telefon | smoke 11–18 (spodní panely, 44 px, 320/360/390 px) |
| v1.1: záloha knihovny → smazaná data → obnovení, nic nechybí; obnovení do plné knihovny nic nepřepíše | smoke 18 (záloha → nový profil → obnovení, stejný obsah; podruhé nic nového; změněná píseň + záloha → kopie; soubor s písní a cizí soubor v obou vstupech); unit `backup` |
| v1.1: trvalé úložiště | smoke 18 (http s podvrženým `navigator.storage`: nežádá se při spuštění, žádost při první úpravě a stažení zálohy, řádek Toto zařízení, jednorázová lišta, `file://` bez řádku); unit `persist` |
| v1.2 krok 1: akce pro AI (čtení, vytvoření, úpravy s `baseHash`, štítky, smazání s potvrzením), štítky v odkazu / souboru / synchronizaci, formát pro kapelu, duplikát se při synchronizaci neslučuje | unit `actions`, `tags`, `band-format`, `sync` (R1) |
| v1.2 krok 2: most lyricon-mcp – MCP přes stdio, Origin/Host, párování kódem (vypršení, 5 pokusů), resume, jedna karta, zavřená aplikace, timeouty, omezení, porty, konec stdin | unit `mcp/test/bridge.test.js` (most v procesu + falešná aplikace), `mcp/test/mcp.test.js` (skutečný proces `mcp/index.js` se stdio klientem), `test/mcp-package` (aplikace bez závislostí) |
| v1.2 krok 3: připojení AI – patička, dialog (T-AI1–4, návod s Node.js 22), most neběží, chybný kód, připojení, ukazatel, nová píseň, úprava otevřené písně (pauza psaní, ✦, jeden krok Zpět, kurzor), stale, úprava jiné písně (Otevřít, Vrátit přes CAS), píseň v jiné kartě, potvrzení smazání (Nechat, Esc, zrušení klientem, Smazat + Vrátit), obnovení stránky, jednorázový kód, jiná karta (replaced), Odpojit AI, zavřená karta, konec klienta, telefon, `file://`, Safari | smoke 20 (`tools/smoke-ai.js`: skutečný most `mcp/index.js` jako podproces se stdio klientem, stránka z 127.0.0.1; `SMOKE_ONLY=20`); unit `aiconnect` (falešný WebSocket a mosty: víc mostů, výpadek, replaced, zrušení), `actions` (pauza psaní, události, souběh `store.replace`), `mcp/test` (cancel, id objekt, Origin v logu, timeouty); `npm run e2e` (opravdový Claude Code, mimo `npm test`) |
| Rýmy: odkaz v panelu Řádek, výběr slova, Alt+R, prázdný řádek, telefon, výjimka v nápovědě | smoke 20; unit `text` (`rhymeWord`, `rhymeUrl`) |
| Štítky v UI: přidání s našeptávačem (diakritika, sjednocení tvaru, čárka, Tab, Esc, už přidaný, 30 znaků, 10 štítků), odebrání s Vrátit, knihovna, filtr (A zároveň, počty, čip s 0, otevřená píseň mimo filtr, prázdný výsledek, přežije obnovení stránky – `sessionStorage` `lyricon:tag-filter`), Čtení/TXT/Oblíbené bez štítků, Sdílet, smíšené tvary z odkazu, telefon 320 px, lišty od AI | smoke 21 (`tools/smoke-tags.js`, lišty od AI se skutečným mostem; `SMOKE_ONLY=21`); unit `tagui`, `tags` |
| WebMCP (`navigator.modelContext`) | unit `webmcp` (falešný modelContext, oba tvary API); smoke 21 (falešný `navigator.modelContext` v prohlížeči). Skutečný WebMCP ověřený není (headless Chromium ho nemá) |
| v1.1: GitHub vlastním tokenem – připojení, dvě zařízení, souběh, smazání, chyby, odpojení; token nikde mimo `localStorage` | smoke 19 (`tools/smoke-github.js`: falešný GitHub `test/fake-github.js` přes `context.route`, požadavek jinam test zastaví; `SMOKE_ONLY=19` pustí jen tuto sekci); unit `sync`, `gh`, `ghui` |
| v1.1 kroky 5–6: přihlášení přes GitHub App – úvod, zrušení, 0 instalací (sám na instalaci), žádné repo, výběr repa, veřejné repo, první synchronizace, kód ani token v adrese/historii/Referer, chyba služby (telefon), obnova tokenu, vypršení a Přihlásit znovu, odhlášení, `file://` jen vlastní token, Origin | smoke 23 (`tools/smoke-login.js`: vlastní http server s aplikací, falešným `config.js` a skutečnou `server/github-auth.mjs`, falešný GitHub přes `context.route`; `SMOKE_ONLY=23`); unit `auth-functions` (služba: Origin, PKCE, chyby, hlavičky), `auth` (PKCE, state, obnova pod zámkem, vypršení), `login-ui` (fáze toku, Setup URL, přechod z vlastního tokenu) |
| kapela a (2. část): sloučení souběžných úprav v synchronizaci – přídavky na dvou zařízeních (otevřená píseň lišta „sloučena“, neotevřená „1 píseň se změnila na dvou zařízeních – změny jsou sloučené.“ [Zobrazit], při psaní Načíst změny → „sloučena“), v repu jeden soubor, druhé zařízení stáhne stejný obsah, pak žádné zápisy; spor / přepis / smazání = kopie jako dřív | smoke 22 (`tools/smoke-sync.js`); unit `sync` (sloučení, důvody pro kopii, chybějící base, výpadek čtení base i zápisu uprostřed, 409 → nové sloučení / kopie, smazání vs přídavek, dvě zařízení 3 kola, vlastnosti nad dvěma zařízeními `SYNC_MERGE_SEEDS`, výchozí 1–150), `merge` (`grows`, `forSync`), `gh` (base z blobu přes falešný GitHub), `ghui`/`sync-ui` (texty) |
| v1.1 krok 4: automatická synchronizace – odeslání po klidu / max při psaní, stahování při startu a po čase, ukazatel v hlavičce (stavy, telefon, klik), přenačtení otevřené písně, kopie otevřené i jiné písně (lišty, Otevřít verzi, Zobrazit), smazání i z GitHubu, smazání jinde, chyba tokenu jen jednou, offline, průběh 40 písní, TXT v Pokročilých, smazaná píseň v jiné kartě se neuloží zpět, otevřená píseň sloučená / smazaná synchronizací jiné karty (správná příčina v liště), Firefox persist jen z klidných akcí, štítek „ze zálohy“ | smoke 22 (`tools/smoke-sync.js`, zkrácené časy; `SMOKE_ONLY=22`); unit `sync-ui` (falešné hodiny: 15 s / 3 min / 2 min, tiché lišty, 10 min výpadku, Web Lock obsazený, TXT, množná čísla, `store.drop`) |
| kapela akordy C: zápis akordů – Alt+K, bublina (Mezera / Tab / Shift+Tab / Enter / Esc / Alt+←→, klik na akord, klik dovnitř i mimo), jedno otevření = jedno Zpět, srážky a posun akordů s textem v živé vrstvě po psaní, karta varianty, telefon: Přidat akordy, pás slabik, čipy, ◀ ▶, Smazat (CDP dotyk), blokace při transpozici, čtečka (popisky, oznámení, pás s roving tabindex) | smoke 34 (`tools/smoke-chord-input.js`; `SMOKE_ONLY=34`); unit `chordui` (další slovo, slabika, pás slabik, čipy, blokace), `history` (hold) |
| kapela akordy B: zobrazení akordů – sólo píseň bez akordů nic navíc, štítek nad písmenem (zalomený řádek, důraz s fokusem i bez, karta varianty), srážky, popis pro čtečku, transpozice / capo / posuvky / zápis, reload drží nastavení, odkaz ho nenese, TXT s akordy / jen text, Alt+Shift+K, Čtení (prázdný řádek s akordy, „akord a moll:“), Oblíbené, telefon, forced-colors, výkon 360 řádků × 4 akordy | smoke 34 (`tools/smoke-chords.js`; `SMOKE_ONLY=34`); unit `chordui` (nastavení zařízení, štítky, texty pro čtečku, úseky), `merge`/`sync` (fuzz akordů za koncem textu, splitLine/joinLine) |
| Polohy akordů: začátek řádku (Shift+Tab, G,D), mezera mezi slovy, sled C,G,Am, konec řádku, D/H při transpozici, Backspace na mezeře + Ctrl+Z, TXT, klik na akord ve sledu; telefon: segmenty začátek/konec, + Další akord na stejné místo, ◀ do mezery; forced-colors | smoke 39 (`tools/smoke-chord-pos.js`; `SMOKE_ONLY=39`); unit `chords`, `chordui` |
| Prázdný řádek jde smazat: Backspace pod řádkem s variantami, neviditelné znaky, skrytý obsah → „Smazat i tak“ a Vrátit, Smazat řádek v panelu Řádek, jediný řádek, telefon (beforeinput) | smoke 40 (`tools/smoke-blank-line.js`; `SMOKE_ONLY=40`) |
| Knihovny kapel: dva členové na jednom repu, přidání knihovny, sekce a čip, souběžné přídavky, stav po sekcích, Smazat v kapele, jen ke čtení, Odpojit bez zásahu do repa, prázdný výběr, odhlášení | smoke 41 (`tools/smoke-band.js`: falešný GitHub, přihlašovací služba v procesu; `SMOKE_ONLY=41`); unit `libs`, `sync` |
| Vzhled: Systém / Světlý / Tmavý v patičce knihovny, volba proti opačnému systému, obnovení bez probliknutí, návrat na Systém, klávesnice, druhá karta, CSP, telefon 390, 320 px s písmem 200 % | smoke 42 (`tools/smoke-theme.js`; `SMOKE_ONLY=42`) |
| Akordy v této písni: přepínač v panelu Píseň, Psaní / Čtení / Oblíbené / TXT bez akordů, Zpět, obnovení a odkaz, Alt+Shift+K ve schované písni, zápis akordu akordy zapne, zpěvník; 1280 i 390 | smoke 43 (`tools/smoke-chords-hidden.js`; `SMOKE_ONLY=43`) |
| Rozepsaný text nezmizí: jiná karta smaže píseň, do které se právě píše → kopie „(souběžná úprava)“ a Otevřít v liště, pozdě doběhlý zápis smazanou píseň nevrátí, bez rozepsané změny bez kopie; plné úložiště → změna z jiné karty text nepřepíše, po uvolnění místa se uloží | smoke 44 (`tools/smoke-unsaved.js`, plné úložiště přes podvržený `setItem`; `SMOKE_ONLY=44`); unit `collab` (plné úložiště: `idle`, `contentPending`, opakovaný zápis přes `flush`/`flushSync`/`detach`; smazání v jiné kartě: `detach` = kopie, `drop` = nic) |
| Sdílet nevydá starou verzi: karta se starou verzí (nejdřív načte, „Sdílíš aktuální verzi.“), dialog otevřený před změnou v jiné kartě (obnova na místě, „Zkopíruj ho znovu.“, pojistka při klepnutí), dávka úprav v této kartě (jedna zpráva), Načíst změny a pak Sdílet, souběh („Kterou verzi sdílet?“, Esc, aktuální verze / kopie, jen jeden dotaz), plné úložiště (nic nevydá ani nepřepne), druhé zařízení po synchronizaci; v odkazu, souboru ani TXT žádné smazané id ani text | smoke 45 (`tools/smoke-share-fresh.js`, plné úložiště přes podvržený `setItem`, druhé zařízení přes falešný GitHub; `SMOKE_ONLY=45`); unit `collab` (souběh při plném úložišti bez kopie a bez ohlášení, `store.seq`) |
| Soubor z lišty plného úložiště: plné úložiště a změna v jiné kartě v obou pořadích (lišta o plném úložišti se záchranným tlačítkem zůstane, lišta o souběhu až po uložení), soubor vždy se stavem karty a při jiné verzi druhý řádek lišty místo toastu (fokus zůstane na tlačítku), píseň smazaná v jiné kartě (karta se nezavře, po uvolnění místa kopie), Sdílet při visící liště (fokus na Stáhnout soubor s písní), úprava během zápisu při Sdílet (žádná falešná lišta o plném úložišti) | smoke 46 (`tools/smoke-quota-file.js`, plné úložiště přes podvržený `setItem`; `SMOKE_ONLY=46`); unit `collab` (`quotaPending`, smazání při plném úložišti), `text` (`quotaFileNote`) |
| Sdílet: QR kód a soubor – řádek Další způsoby sdílení (Stáhnout soubor / Poslat soubor…, QR kód), QR za rozbalením (kód = odkaz v poli, celé pixely na modul, černá na bílé i v tmavém vzhledu, popis pro čtečku), obnova kódu za otevřeného dialogu a přechod přes hranici verze 32 oběma směry, odkaz nad 8 000 znaků, Poslat soubor… (AbortError, jiná chyba → stažení), pojistka souboru; 1280 i 390 světlý i tmavý | smoke 47 (`tools/smoke-share-qr.js`, systémové Sdílet podvržené; `SMOKE_ONLY=47`); unit `qr` (referenční matice z nezávislých generátorů, struktura, formát, verze, kapacita a hranice) |
| Synchronizace a přepnutí při plném úložišti: synchronizace smaže, uloží jako kopii nebo spojí s původní otevřenou píseň s rozepsaným textem (karta zůstane s textem i s lištou o plném úložišti, soubor se stavem karty a větou o jiném zařízení nebo spojení, po uvolnění místa kopie a lišta, smazaná píseň se nevrátí), přepnutí na jinou píseň, nová píseň, Zpět/Vpřed, ručně změněná adresa a otevření odkazu nebo souboru se při nezapsané změně obsahu odmítnou (fokus na Stáhnout soubor s písní, adresa zůstane u otevřené písně), samotná změna pohledu odchod nebrzdí; smazání otevřené písně synchronizací během čekajícího zápisu nechá kartu na kopii s lištou o smazání | smoke 48 (`tools/smoke-sync-quota.js`, plné úložiště přes podvržený `setItem`, synchronizace přes `lyriconDebug.synced`; `SMOKE_ONLY=48`); lint `store.detach()` jen v `leaveSong` (`tools/lint.js`, test `no-html`); unit `collab` (detach při plném úložišti), `text` (`quotaFileNote` merged), `actions` (lyricon_open_song bez otevření → storage_error) |

**Ručně v prohlížeči** (headless Chromium to neověří): instalace PWA (Chrome, Android, iOS Safari)
a spuštění z ikony bez sítě; Firefox a Safari, hlavně z `file://` (localStorage, CSP, `CompressionStream`);
skutečná schránka a systémové Sdílet na telefonu; vzhled na skutečném telefonu; přenos odkazu mezi dvěma
počítači; skutečné `navigator.storage.persist()` (dialog ve Firefoxu, rozhodnutí Chromia a Safari)
a stažení / výběr zálohy na telefonu; skutečný GitHub (token, prázdné repo, CORS odpovědi 304, token jen pro
čtení u repa s README, automatika na dvou zařízeních) – kontrolní seznam A1–A12 v [DEPLOY.md](DEPLOY.md) kap. 4. Připojení AI na skutečném Claude Desktopu,
v Chromu s dotazem na místní síť, ve Firefoxu a Safari: kontrolní seznam v [mcp/README.md](mcp/README.md). Seznam pro kontrolu po nasazení je v [DEPLOY.md](DEPLOY.md).

## Vývoj

- **Po každé změně souborů aplikace** (`index.html`, `app.css`, `src/`, `icons/`, manifest) spusť
  `npm run sw`: přepíše v `sw.js` seznam souborů a verzi cache (otisk obsahu). Bez toho `npm test` selže
  a `npm run dist` odmítne pokračovat – jinak by nainstalované aplikace dál běžely ze staré cache.
- Nový skript v `src/` patří do `index.html` (pevné pořadí) i do `test/load.js`; test to hlídá.
- **Synchronizace a poskytovatelé** (`src/sync.js`): poskytovatel smí házet jen `SyncError` s kódem
  (`gh-auth`, `gh-forbidden`, `gh-not-found`, `gh-branch`, `gh-readonly`, `gh-empty`, `gh-public`, `gh-rate`,
  `gh-offline`, `gh-server`, `gh-too-many`, `quota`, `conflict`); texty k nim jsou v `src/ghui.js`.
  `list({fresh: true})` musí obejít ETag (úplný výpis). Klíče v `localStorage`: `lyricon:sync` (nastavení
  bez tokenu), `lyricon:gh-auth` (token), `lyricon:sync:<id>`, `lyricon:sync-of`, `lyricon:sync-dirty`,
  `lyricon:sync-broken`.
- **Sloučení souběžné úpravy** (`resolve` v `src/sync.js`, `LC.merge.forSync`): poslední dorovnaná verze
  (base) se čte od poskytovatele podle `r` záznamu (`read(name, rev)`, u GitHubu blob podle sha) a musí mít
  otisk `h`. Slučuje se jen, když místní i vzdálená verze base jen doplnily (`LC.merge.grows`: podle ID
  entit, která v jedné linii písně zůstávají), plán nemá spor ani položku nad limit a výsledek pokrývá obě
  strany (druhé sloučení s kteroukoli stranou nic nepřidá). Základem je verze z repu i s ID, místní nové
  entity se nejdřív přečíslují (obě strany berou nová ID ze stejného čítače). Sloučená verze nahradí místní
  (záznam = verze z repu, takže při výpadku se odešle příště) a hned se odešle. Cokoli jiného = kopie jako
  dřív; smazání proti úpravě se nemění. Výsledek průchodu: `joined` (id sloučených písní).
- **TXT vedle písně**: `.txt` není součástí knihovny ani `list()`. Zapisuje ho `sync.js` (volba `txt`
  v `createSync`, text dává `LC.text.toTxt`) po úspěšném zápisu písně přes volitelné metody poskytovatele
  `writeDerived(path, text, message)` / `removeDerived(path, message)` s cestou relativní ke složce
  poskytovatele, `txt/<id>.txt` (mimo `songs/`, takže výpis písní zůstane jen `.lyricon`). `gh.js` přečte
  aktuální `sha`, stejný obsah (git blob SHA-1) přeskočí, při souběhu (409/422) to zkusí jednou znovu –
  odvozený soubor, poslední vyhrává. Chyba TXT synchronizaci nezastaví. Poskytovatel bez těch metod TXT
  neumí. Nastavení `txt: 0|1` v `lyricon:sync`.
- **Automatika** (`src/ghui.js`): časy `PUSH_IDLE_MS`, `PUSH_MAX_MS`, `PULL_MS`, `TRANSIENT_MS`; časovače
  přes `deps.setTimer` (výchozí `unref`, jinak by Node v testech nedoběhl). Aplikace volá `cloud.edited()`
  po každé změně, `flushPending()` při odchodu z písně / stránky a `pull()` při startu, návratu a online.
  Smoke zkracuje časy přes `lyriconDebug.syncTiming({ idle, max, pull, transient })`.
- **Akce pro AI (v1.2, `src/actions.js`)**: jedna definice nástroje = `name`, `description`, `inputSchema`
  (podmnožina JSON Schema, kterou umí vlastní kontrola `LC.actions.validate`; test hlídá klíčová slova),
  `readOnly` / `destructive` a `run(ctx, input)`. `LC.actions.call(ctx, name, input)` vrací
  `{ ok, data }` nebo `{ ok: false, error: { code, message } }` (kódy `invalid`, `not_found`, `stale`,
  `declined`, `timeout`, `storage_error`, `unsupported`; texty česky pro AI). `ctx` je rozhraní bez DOM
  (`store`, volitelně `editor`, `confirm`, `remove`, `sync`, `open`, `notify`, `status`), testy nad paměťovým
  úložištěm v `test/actions.test.js`. Každé čtení vrací `hash` = `LC.sync.contentHash` (stejný otisk jako
  synchronizace), každý zápis chce `baseHash`; otevřená píseň se mění přes `ctx.editor.apply` (jeden krok
  Zpět „Úprava od AI“), jiná přes `store.replace` (compare-and-swap). Po změně akcí `npm run mcp:tools`
  přegeneruje `mcp/tools.json` (statická kopie pro most; `npm test` hlídá shodu).
- **Připojení AI (v1.2 krok 3)**: spojení s mostem `src/aiconnect.js` (bez DOM, jediné místo s
  `WebSocket` – hlídá lint), UI `src/aiui.js` (dialog, lišty, přehled změn, potvrzení smazání), napojení
  na editor v `src/app.js` (sekce „AI“: `editorFor`, `typingPause`, `applyAi`, `aiNotify`). `store.replace`
  záměrně nemění `known`: když uživatel píseň otevře během zápisu AI, jeho další uložení skončí jako kopie
  „souběžná úprava“ a zápis AI se nepřepíše. Protokol a chování při víc mostech: [docs/mcp-protocol.md](docs/mcp-protocol.md).
- **Štítky (`src/tags.js`)**: všechna pravidla na jednom místě – čištění (mezery, úvodní `#`, čárka),
  30 znaků / 10 na píseň, porovnání bez velikosti písmen (diakritika se rozlišuje), hledání bez diakritiky,
  zobrazovaný tvar v knihovně (nejčastější), filtr A zároveň. Ukládá je op `setTags`.
- **ID písně (pravidlo i pro v1.2 MCP)**: nová píseň = UUID v4 jako 32 hex znaků bez pomlček, vzniká jen
  v `U.randomSongId` / `U.newSongId` (`src/util.js`); stará 10znaková ID platí dál a nepřečíslovávají se;
  ID se nemění při přejmenování ani úpravách; každá kopie má nové ID a v `o` původní. Písně se párují
  **jen přes `id` / `o`, nikdy přes název** (název je nejvýš doplňkový znak shody obsahu) – nástroje MCP
  berou ID písně. Podrobně [docs/url-format.md](docs/url-format.md), kap. 2.
- Logo, ikony, favicon a og:image: hotové exporty v repu (`icons/`, `favicon.ico`, `og-image.png`, obrázky
  v `landing/`). Vyrábí je `npm run icons -- <složka s originály loga>` (`tools/icons.js`, headless Chromium,
  bez další závislosti) a commitnou se. Originály loga v repu nejsou.
- Úvodní stránka (`landing/`, jen HTML a obrázky, bez JavaScriptu): screenshoty aplikace s ukázkovou písní
  v `landing/img/` vyrábí `npm run landing:shots`, kontrolu (4 šířky × světlý/tmavý režim, kontrast AA,
  žádné cizí požadavky, velikost) dělá `npm run landing:check [-- <složka pro screenshoty>]`. Obojí jen
  ručně (headless Chromium), není součástí `npm test`.
- `npm run dist` → `dist/` (jen soubory pro web, viz [DEPLOY.md](DEPLOY.md)); `dist/` do gitu nepatří.
  Výstupní složku dist celou maže, cizí neprázdnou složku (bez značky `.lyricon-dist`) odmítne.

## Struktura

| Soubor | Obsah |
|---|---|
| `index.html`, `app.css` | stránka (CSP v `<meta>`, klasické skripty v pevném pořadí), vzhled |
| `manifest.webmanifest`, `icons/`, `favicon.ico`, `og-image.png` | PWA: název, barvy, ikony (PNG 192/512, maskovatelné 192/512, apple-touch-icon), logo v hlavičce (`icons/brand/`), favicon, náhled pro sdílení |
| `sw.js` | service worker: cache-first statických souborů, verze z obsahu, stará cache se smaže |
| `config.js` | Client ID a slug GitHub App a adresy, kde se nabízí přihlášení (jediné místo; vlastní instalace ho přepíše, DEPLOY.md kap. 6.4) |
| `functions/`, `server/` | přihlašovací služba pro Cloudflare Pages Functions (`/auth/github/*`): `server/github-auth.mjs` = logika (callback, výměna a obnova tokenu), `functions/auth/github/[[path]].js` = vstup Pages |
| `cloudflare/` | `_headers` a `_routes.json` pro Cloudflare Pages (do výstupu je dá `npm run dist:cloudflare`) |
| `src/util.js` | konstanty, limity, chyby |
| `src/tags.js` | štítky písně: pravidla, porovnání, zobrazovaný tvar, filtr |
| `src/tagui.js` | štítky v UI bez DOM: našeptávač, sjednocení tvaru, filtr knihovny s počty, texty lišt od AI |
| `src/model.js` | vytvoření písně, ID, odvozené pohledy (použité kombinace, pořadí řádků kombinace, čip v části, Oblíbené) |
| `src/ops.js` | operace `apply(song, op)` (neměnné), `affectedCombos` |
| `src/history.js` | Zpět/Znovu |
| `src/canon.js` | kanonický JSON |
| `src/codec.js` | odkaz `lc1.z` / `lc1.j`, soubor `.lyricon` |
| `src/validate.js`, `src/migrate.js` | kontrola vstupu, migrace verzí |
| `src/importer.js` | otevření odkazu bez přepsání (nová / stejná / kopie) |
| `src/paste.js` | rozdělení vloženého textu na části a řádky |
| `src/store.js` | localStorage (jen URL), synchronizace s adresou, knihovna (put/remove/restore), souběh karet (CAS), podpis |
| `src/text.js` | skloňování, datum v knihovně, export TXT, jméno souboru, slovo a odkaz pro Rýmy |
| `src/backup.js` | záloha knihovny `.lyricon-knihovna`, rozlišení souborů podle `format`, sloučení bez přepsání |
| `src/persist.js` | `navigator.storage.persist()`: kdy žádat, jednorázová lišta |
| `src/sync.js` | synchronizace knihovny s úložištěm (rozhraní poskytovatele, záznamy `lyricon:sync:<id>`, souběh = kopie, sloučení, poškozené soubory `lyricon:sync-broken`) |
| `src/auth.js` | token GitHubu v `lyricon:gh-auth` (jediné místo, kde se token čte a zapisuje), přihlášení přes GitHub App (PKCE, state, výměna a obnova tokenu přes `/auth/github/*`) |
| `src/gh.js` | poskytovatel GitHub (Contents API, ETag, chyby `gh-*`), účet přihlášení (instalace a repa), nastavení `lyricon:sync` (`fetch` jen tady a v `auth.js`) |
| `src/actions.js` | akce knihovny pro AI (nástroje `lyricon_*`: schéma, kontrola vstupu, `baseHash`, potvrzení smazání) |
| `src/webmcp.js` | WebMCP adaptér: tytéž akce přes `navigator.modelContext`, jen když ho prohlížeč nabízí |
| `src/aiconnect.js` | spojení s mostem lyricon-mcp (porty, hello, párování, resume, volání akcí, zrušení; jediné místo s `WebSocket`) |
| `src/aiui.js` | připojení AI v rozhraní: patička, dialog s kódem a návodem, ukazatel ✦ AI, lišty a přehled změn, potvrzení smazání |
| `src/chordui.js` | akordy v UI bez DOM: nastavení zařízení (zobrazení, transpozice a capo u písně, posuvky, zápis), štítky k zobrazení, texty pro čtečku, úseky „akord nad textem“ |
| `src/ghui.js` | sekce GitHub v dialogu Úložiště a záloha, texty chyb, výsledek synchronizace, patička, automatická synchronizace a stav ukazatele v hlavičce |
| `src/dom.js` | prvky rozhraní: menu, dialog, lišta |
| `src/demo.js` | ukázková píseň (pracovní verze hymny Kde domov můj, volné dílo) |
| `src/app.js` | aplikace: knihovna, editor, panel řádku, kombinace (označení, karta, čipy), Oblíbené, Čtení, poznámky, Sdílet, Vložit odkaz nebo soubor, nápověda zkratek, Úložiště a záloha |
| `src/pwa.js` | manifest a registrace service workeru (jen HTTPS / localhost) |
| `tools/` | `smoke.js` (+ `smoke-github.js`, `smoke-sync.js`, `smoke-login.js`, `smoke-ai.js`, `smoke-tags.js`, `smoke-design.js`, `smoke-brand.js`, `smoke-chords.js` …), `e2e-claude.js` (`npm run e2e`), `lint.js`, `webfiles.js` (soubory pro web, `npm run sw`), `dist.js`, `icons.js`, `mcp-tools.js` (`npm run mcp:tools`), `check-app.js` (`npm run check:app`) |
| `mcp/` | most `lyricon-mcp` (samostatný balíček, závislost `ws`): `index.js` spuštění a volby, `mcp.js` MCP přes stdio bez SDK, `bridge.js` WebSocket na 127.0.0.1, párování, předávání volání; `tools.json` = definice nástrojů generované z `src/actions.js`; návod [mcp/README.md](mcp/README.md) |
| `docs/mcp-protocol.md` | protokol most ↔ aplikace (zprávy, párování, kódy zavření a chyb) |
| `test/` | unit testy; `fake-github.js` = falešný GitHub (unit i smoke), `fake-provider.js` = poskytovatel v paměti |
| `docs/url-format.md` | formát odkazu |

Moduly jsou klasické skripty (ne ES moduly, ty Chrome z `file://` nespustí); v Node je načte `test/load.js`.
