# Formát odkazu Lyricon (`lc1`)

Odkaz nese **celý stav jedné písně**: název, části a řádky, všechna znění, hlavní volby, srdíčka,
kombinace, poznámky a rozpracovaný stav (pohled, vybraný řádek, označené řádky). Píseň jde obnovit
z odkazu v čistém prohlížeči, bez serveru a bez localStorage.

## 1. Tvar

```
<adresa aplikace>#lc1.z.<Base64URL( gzip( UTF-8( JSON ) ) )>
<adresa aplikace>#lc1.j.<Base64URL( UTF-8( JSON ) )>
```

| Část | Význam |
|---|---|
| `lc` | čitelný příznak formátu Lyricon |
| `1` | verze schématu (celé číslo). Starší verze se migrují, novější aplikace odmítne s hláškou |
| `z` / `j` | `z` = gzip (s CRC32, odhalí poškozený nebo zkrácený odkaz), `j` = bez komprese (když prohlížeč nemá `CompressionStream`) |
| tělo | Base64URL (`A–Z a–z 0–9 - _`), **bez** `=` |

- Fragment za `#` se nikdy neposílá na server. Adresa před `#` se při čtení ignoruje: odkaz z cizího
  počítače (`file:///C:/…/index.html#lc1…`) jde vložit do jakékoli instalace.
- JSON je **kanonický**: pevné pořadí klíčů, prázdné a výchozí hodnoty se vynechávají, mapy jsou
  v pořadí písně. Stejný stav = stejný odkaz.
- Base64URL ani gzip **nejsou šifrování**. Kdo má odkaz, vidí vše včetně nepoužitých variant a poznámek.

## 2. JSON (verze 1)

```json
{ "id":"k3j9x2qa7m", "t":"Název", "n":"vzkaz k písni", "u":1766700000000, "nx":9,
  "p":[{"i":"1","t":"Refrén","r":["2","3"]}],
  "r":{"2":{"m":"4","v":["4"]}, "3":{"m":"5","v":["5","6"]}},
  "a":{"4":{"x":"verš A","h":1}, "5":{"x":"verš B1","n":"rytmus?"}, "6":{"x":"verš B2"}},
  "c":[{"i":"7","t":"A+B1","h":1,"m":{"2":"4","3":"5"}}, {"i":"8","t":"A+B2","m":{"2":"4","3":"6"}}],
  "ui":{"w":"f","s":"3","d":["2","3"]} }
```

| Klíč | Typ | Význam |
|---|---|---|
| `id` | `[0-9a-z]{6,32}` | identita písně (nová píseň: UUID v4 jako 32 hex znaků, viz níže; starší písně 10 znaků base36) |
| `t` | text ≤ 300 | název písně |
| `n` | text ≤ 10 000, volitelné | vzkaz k písni (víceřádkový) |
| `nb` | iniciály, volitelné | kdo vzkaz naposledy změnil (viz níže) |
| `u` | číslo (ms) | čas poslední změny |
| `nx` | celé číslo 1 … 36^8 | čítač ID; nové ID = `nx` v base36, čítač jen roste, ID se nikdy znovu nepoužije; `nx` > 36^8 je neplatné (ID by měla víc než 8 znaků), při `nx` = 36^8 nové ID nevznikne (limit) |
| `f` | `1`, volitelné | píseň otevřená z odkazu (štítek *z odkazu*) |
| `o` | id, volitelné | id písně, ze které vznikla kopie (*Otevřít moji verzi*; každá kopie, viz níže) |
| `p` | pole částí | **pořadí částí**; část `{i, t, r}`: `r` = pořadí ID řádků |
| `r` | mapa řádků | řádek `{m, v, d?, k?}`: `m` = ID hlavní (používané) varianty, `v` = pořadí variant, `d`/`k` viz kap. 2a |
| `a` | mapa variant | varianta `{x, h?, n?, nb?, hb?, k?}`: `x` text (jeden řádek), `h: 1` = srdíčko, `n` = poznámka, `nb` = iniciály autora poznámky, `hb`/`k` viz kap. 2a |
| `c` | pole kombinací, volitelné | kombinace `{i, t, h?, n?, nb?, m, hb?}`: `m` = mapa řádek → varianta (≥ 2 položky), `n`/`nb`/`hb` jako u varianty |
| `ui` | volitelné | `w` pohled (`e` psaní – výchozí, `f` oblíbené, `r` čtení), `s` vybraný řádek, `d` označené řádky rozpracované kombinace |
| `g` | pole textů, volitelné | **štítky** písně v pořadí přidání (od v1.2, viz níže) |

**ID písně a párování** (od v1.1, bez změny verze – nové ID se vejde do `[0-9a-z]{6,32}`):

- Nová píseň dostane **UUID verze 4** (`crypto.randomUUID`, záloha `crypto.getRandomValues` s nastavenými
  bity verze a varianty) zapsané jako **32 malých hex znaků bez pomlček**, např.
  `3f2b8c1e9a4d4e7fb0c5d6a7e8f90123` (13. znak `4` = verze, 17. znak `8`–`b` = varianta). Vzniká jen
  v `LC.util.randomSongId` / `newSongId`.
- Stará 10znaková ID dál platí a **nepřečíslovávají se**; píseň se otevře i uloží beze změny ID.
- ID se **nemění** při přejmenování ani úpravách.
- **Každá kopie** (souběh karet, souběžná úprava při synchronizaci, kopie z odkazu nebo souboru – ta, kterou
  pak otevře *Otevřít moji verzi*, kopie ze zálohy, Duplikovat) dostane **nové ID** a v `o` ID písně, ze
  které vznikla.
- **Párování písní jen přes `id` / `o`, nikdy přes název**: odkaz a soubor (kap. 5), záloha, synchronizace
  (soubor `<id>.lyricon` v úložišti), budoucí společné repo kapely i nástroje MCP (`src/actions.js`, berou
  ID písně, název nikdy). Název smí být jen doplňkový znak shody obsahu (kap. 5 bod 1), nikdy klíč.
- Synchronizace slučuje s originálem (místo odeslání duplikátu) **jen kopie s příznakem `f`** – vzniklé
  z odkazu nebo souboru. Duplikát (*Duplikovat*) ani kopie ze souběhu `f` nemají, takže nesplynou nikdy,
  ani když mají stejný název i obsah jako originál (oprava R1 ve v1.2).
- Souběžná úprava téže písně (stejné `id`) se při synchronizaci **sloučí**, když obě strany oproti poslední
  dorovnané verzi jen přidávaly; jinak vznikne kopie (nové ID, `o`). Formát souboru ani odkazu se tím
  nemění.

**Štítky `g`** (od v1.2, bez změny verze – volitelné pole, starší odkazy ho nemají a otevřou se beze změny;
starší aplikace ho podle kap. 4 přenese): pole 1–10 textů. Pravidla (`src/tags.js`, UX štítků kap. 1):
mezery na krajích pryč, víc mezer uvnitř = jedna, úvodní `#` pryč, čárka, konce řádků a řídicí znaky se
nevloží, NFC, nejvýš 30 znaků (kódových bodů, emoji = 1). Velikost písmen se nerozlišuje (`Hotovo` =
`hotovo`, ve štítcích jedné písně jen jednou), diakritika ano. Při otevření projdou štítky stejnými pravidly:
delší se zkrátí, prázdné a duplicitní vypadnou, 11. a další se vynechají, ne-pole se vynechá – bez varování.
Štítky jsou obsah písně: počítají se do otisku synchronizace i do `hash` nástrojů MCP. V kanonickém JSON je
`g` poslední klíč písně (za `ui`).

**Iniciály `nb`** (od kroku 5, bez změny verze – volitelné pole, starší odkazy ho nemají a otevřou se beze
změny): 1–3 písmena jakékoli abecedy včetně kombinujících diakritických znamének, velkými
(`^(\p{L}\p{M}*){1,3}$` a rovné svému velkému tvaru), jen u objektu s poznámkou `n`. Patří tomu, kdo poznámku
naposledy změnil. Neplatné iniciály se při otevření zahodí s varováním `sign-dropped` (poznámka zůstane, jen
bez podpisu); `nb` bez `n` se vynechá. V kanonickém JSON je `nb` hned za `n`. Aplikace z kroku 4 a starší
pole `nb` nezná, ale podle kap. 4 ho přenese beze změny.

Významy:

- Entity se odkazují **ID, ne pozicí**. Vložení nebo přesun řádku kombinace neposune.
- Hlavní varianta (`m`) a srdíčko (`h`) jsou nezávislé. Poznámka visí na variantě.
- Kombinace je **použitá**, když všechny její řádky mají jako hlavní její varianty. Neukládá se.
- Smazání varianty, řádku nebo části: z kombinací vypadne jen ten řádek; kombinace, které zbude
  méně než 2 řádky, zanikne. V aplikaci je to jeden krok Zpět.
- Varianty jsou v jedné mapě `a`, aby kombinace odkazovaly jedním ID a oprava textu byla na jednom místě.

Do odkazu nepatří: historie Zpět, scroll, otevřené panely, kurzor, dialogy, jiné písně knihovny.

## 2a. Formát pro kapelu (od v1.2)

Volitelná pole pro hlasování kapely a akordy, navržená tak, aby se kvůli nim **neměnila verze `lc1`**
(kap. 4 bod 6): starší aplikace je přenese jako neznámá pole, nic v nich neodkazuje na entity, které by
starší verze mohla smazat bez úklidu (všechna visí na své variantě / řádku / kombinaci a zmizí s ní).

| Pole | Kde | Tvar | Význam |
|---|---|---|---|
| `hb` | varianta, kombinace | pole 1–20 různých iniciál (pravidla jako `nb`) | **hlasy u srdíčka**: kdo dal srdíčko. Platí jen spolu s `h: 1`. Prosté `h: 1` bez `hb` = srdíčko bez jmen (staré odkazy, jeden anonymní hlas). Počet hlasů pro řazení Oblíbených = `hb.length`, nebo 1 u prostého srdíčka |
| `d` | řádek | `1` | **Rozhodnuto**: znění řádku je vybrané (používaná varianta `m`) |
| `k` | varianta, řádek | pole 1–200 dvojic `[pozice, akord]` | **akordy nad textem**. `pozice` = celé číslo −1–2000, **místo** akordu v textu varianty: index znaku (kódového bodu), nad kterým akord začíná (písmeno, nebo mezera mezi slovy), `−1` = začátek řádku (před prvním slovem), délka textu = konec řádku (za posledním slovem). Pozice jsou **neklesající**: stejná pozice víckrát = **sekvence** akordů na jednom místě, pořadí v poli = pořadí hraní. `akord` = 1–16 znaků bez mezer a řídicích znaků (`Am`, `G/H`, `F#m7`, `N.C.`), čárka se neukládá (sekvence = víc dvojic). `k` u varianty patří k jejímu textu; `k` u řádku platí pro varianty řádku bez vlastního `k`. Pozice za koncem textu se při zobrazení přichytí na konec |

- Transpozice a capo jsou jen zobrazení na zařízení (akordy se při nich nepřepisují, do písně ani do `ui` se
  nic neukládá). Zápis H/B (česky `H` = h, `B` = b; anglicky `B` = h, `Bb` = b) je nastavení zařízení, do písně
  se nepíše; píseň s akordem `H` se čte česky vždy.
- **Akordy (logika `src/chords.js`):** ukládá se, co autor napsal (NFC, bez bílých znaků, ≤ 16 znaků). Rozpoznaný
  zápis = kořen `A`–`H` s posuvkou (`#` `♯` `b` `♭`, česky `is` / `es` / `s`: `Fis`, `Es`, `As`), libovolná kvalita
  z běžných částí (`m`, `mi`, `maj7`, `sus4`, `dim`, `add9`, `6/9`, `7b9`…) a bas za `/` (`G/H`, `D/F#`); `Esus4` je
  E + sus4, ne Es. Nerozpoznaný zápis (`N.C.`, `%`, `x2`, `(Am)`) zůstává doslova a transpozice ho nemění.
  Transpozice přepočítá kořen i bas, kvalita zůstane, posuvky ve stylu autora; křížky / béčka podle tóniny
  (první rozpoznaný akord písně po transpozici: dur F, B, Es, As, Des a moll d, g, c, f, b béčky).
- **Úpravy akordů (op):** `setChord {variant, at, chords}` (nebo `{…, chord}` s jedním akordem) nahradí
  všechny akordy místa `at` sekvencí `chords` (prázdná = smaže místo; `at` −1 = začátek řádku, pozice za koncem
  textu se přichytí na konec řádku, nad 200 akordů `limit`); `moveChord {variant, from, to}` přesune celou
  sekvenci místa (obsazené místo = `taken`, `to` −1 = začátek); `setChords {variant, k}` nastaví
  všechny naráz (`[]` = bez akordů); `transposeChords {n, variant?, names?, acc?}` trvale přepíše akordy celé
  písně (varianty i řádky) nebo jedné varianty o `n` půltónů (sdílená změna tóniny; akord delší než 16 znaků =
  `limit`). Akordy se zapisují vždy do varianty: první úprava v řádku s `k` řádku ho předá variantám bez
  vlastního `k` a z řádku ho odebere (co se zobrazí, se nemění). Nová aplikace `k` řádku sama nevytváří.
- **Akordy jedou s textem:** sekvence na jednom místě se chová jako jeden akord. `setText` posune akordy podle
  změny textu (psaní před akordem ho posune, akord na mezeře jede s mezerou, akord na smazaném textu jde na
  začátek smazaného úseku, při srážce na nejbližší volné místo; začátek řádku −1 se nikdy neposune, konec řádku
  jede s koncem textu a co by skončilo za koncem, patří ke konci; akordy se nemažou), `splitLine` pošle akordy
  od místa rozdělení na nový řádek (začátek zůstane nahoře, Enter na konci textu nechá nahoře i konec),
  `joinLine` je připojí nad svůj text (konec prvního a začátek připojeného řádku se sejdou na mezeře mezi
  texty, bez mezery na konci prvního textu), `addVariant` bez `x` (kopie hlavního znění) zkopíruje i akordy, s vlastním `x` je nová
  varianta bez akordů. `toggleStress` posouvá vlastní akordy varianty o značky důrazu. Totéž platí pro úpravy
  od AI (MCP); nástroje MCP akordy nevypisují ani nemění.
- **Od verze s místy akordů** (sekvence, začátek řádku) aplikace přijímá neklesající pozice a −1; starší
  aplikace takové `k` při otevření zahodí s varováním `band-dropped` (zpětná kompatibilita se v této fázi
  neřeší).
- **Starší aplikace:** srdíčko odebrané starší verzí nechá `hb` jako neznámé pole; nová aplikace `hb` bez
  `h` při otevření tiše vynechá (jako `nb` bez `n`) a do kanonického JSON ho nezapíše. Text změněný starší
  verzí nechá pozice akordů beze změny (akordy se mohou posunout vůči slovům, nic se neztratí).
- **Validace při otevření:** neplatné `hb`, `d` nebo `k` (typ, prázdné pole, duplicitní nebo malé iniciály,
  pozice mimo rozsah / klesající, akord s mezerou nebo delší než 16) se zahodí s varováním `band-dropped`,
  píseň se otevře; srdíčko `h` zůstane.
- **Kanonický JSON:** nová pole jsou na konci objektu v abecedním pořadí (řádek `m, v, d, k`; varianta
  `x, h, n, nb, hb, k`; kombinace `i, t, h, n, nb, m, hb`), takže starší aplikace, která je řadí jako neznámá
  pole (kap. 4 bod 3), zapíše stejný JSON a stejná píseň má na obou verzích stejný otisk.
- Úpravy (op): `setVote {variant | combo, by, on}` přidá / odebere jeden hlas s iniciálami `by` (hlas bez
  jména – prosté `h` – první podepsaný hlas převezme, poslední odebraný hlas vypne i `h`, nad 20 hlasů chyba
  `limit`); `setDecided {line, d}` zapne / vypne Rozhodnuto. `setMain` na rozhodnutém řádku vrátí chybu
  `decided`; smazání používané varianty rozhodnutého řádku a *Použít kombinaci*, která mu mění znění,
  rozhodnutí zruší. Ostatní op pole zachovávají (duplikát části je zkopíruje, smazání řádku/varianty/
  kombinace je smaže, `setHeart` / `setComboHeart` s `h: false` smaže i `hb`).
- **Kdo rozhodl, se neukládá** (`d` je jen 1); iniciály rozhodnutí by šly přidat kompatibilně novým polem.
- **Sloučení odkazu a synchronizace:** hlasy se jen sčítají (moje jména první, nová za nimi; prosté `h` u mě
  + jména u nich → jména), odebraný hlas se odkazem nepřenese. Rozhodnuto ze spoluautorovy verze je položka
  k přijetí, jen když je hlavní volba stejná; ve sporu hlavní volby ho převezme volba *Z odkazu*. Synchronizace
  sloučí přidané hlasy i nové Rozhodnuto; odebraný hlas nebo zrušené Rozhodnuto souběžně se změnou na druhém
  zařízení = kopie.
- **Sloučení akordů:** porovnávají se akordy platné pro variantu (vlastní `k`, jinak `k` řádku) spárovaných
  znění se stejným textem. U mě žádné → položka *Akordy u „…“* (převezme se jako `k` varianty), oba jiné → spor
  (výchozí Moje). Synchronizace dorovná `k` variant i řádků třícestně proti poslední společné verzi: změna jen
  na jedné straně se přijme (i smazání), dvě různé změny téže varianty = kopie. Změna textu zůstává přepisem.

Příklad: `"a":{"4":{"x":"verš A","h":1,"hb":["TK","JN"],"k":[[-1,"G"],[0,"Am"],[4,"C"],[4,"G"],[6,"E7"]]}}`
(G před řádkem, Am nad „v“, sekvence C G nad mezerou, E7 za koncem),
`"r":{"3":{"m":"5","v":["5","6"],"d":1}}`.

## 2b. Důrazné slabiky a počet slabik

Čtyři volitelná pole, opět **bez změny verze `lc1`** (kap. 4 bod 6): nic v nich neodkazuje na jiné entity,
`sy` u varianty visí na své variantě a zmizí s ní.

| Pole | Kde | Tvar | Význam | Výchozí (nezapisuje se) |
|---|---|---|---|---|
| `st` | píseň | `1` | **režim důrazných slabik**: jen s ním se text variant čte jako značení (níže) | vypnuto |
| `lg` | píseň | `^[a-z]{2,3}$` (kód ISO 639: `cs`, `sk`, `en`…) | jazyk písně pro počítání slabik | `cs` |
| `sy` | píseň | `1` | **počet slabik u řádků** zapnutý (nastavení písně, putuje s ní v odkazu, souboru i synchronizaci) | vypnuto |
| `sy` | varianta | `[n, otisk]`: `n` celé 0–200, `otisk` 1–12 znaků `[0-9a-z]` | **ruční počet slabik** varianty; platí, jen když `otisk` sedí s aktuálním textem | počet se spočítá |

- **Značení je v textu varianty `x`**, ne v nových polích, takže ho starší aplikace i most MCP přenesou
  jako obyčejný text. V písni se `st`: velké **jádro** slabiky (samohláska, dvojhláska, slabikotvorné r/l)
  = důraz (`PRAha`, `NA`); první písmeno slova velké a zbytek slova malými (nebo jednopísmenné slovo) je
  obyčejné velké písmeno (`Ano`, `Eva`, `A já`); `+` těsně před písmenem důraz vynutí (`+Ano`) a
  nevykreslí se, jinde je doslovné (`2+1`, `a + b`); `*DJ*` = doslovné verzálky bez hvězdiček;
  `\+`, `\*`, `\\` = doslovný znak. Bez `st` je text vždy doslovný. Podrobně `src/stress.js`.
- **Otisk** = FNV-1a 32 bit přes UTF-16 jednotky **kostry** textu v base36. Kostra = text bez značek,
  malými písmeny, NFC, jen písmena a číslice oddělené jednou mezerou (`LC.stress.skeleton`). Změna velikosti
  písmen, interpunkce nebo přepnutí důrazu opravu nezruší, jiné slovo ano. Nová aplikace při změně textu
  s jinou kostrou `sy` zahodí. **Starší aplikace** ho při úpravě textu nechá; otisk pak nesedí a nová
  aplikace opravu ignoruje (ukáže spočítaný počet), dokud variantu někdo neupraví.
- **Starší aplikace s písní v režimu důrazu** ukáže surový text (`PRAha`, `+Eva`, `*DJ*`); nic se neztratí
  a nová aplikace značení zase přečte.
- **Validace při otevření:** `st` a `sy` písně jiné než `0`/`1`, `lg` mimo vzor a `sy` varianty mimo tvar se
  zahodí s varováním `stress-dropped`, píseň se otevře. `lg: "cs"`, `st: 0` a `sy: 0` se tiše vynechají. Jazyk se nekontroluje proti
  seznamu.
- **Kanonický JSON:** píseň `…, ui, g, lg, st, sy`, varianta `x, h, n, nb, hb, k, sy` – abecedně za
  dřívějšími poli (`sy` písně přibylo po `st`, proto stojí za ním; stejné jméno jako u varianty, jiná
  entita), takže starší aplikace (kap. 4 bod 3) zapíše stejný JSON a píseň bez nových polí má
  stejný otisk jako dřív.
- **Op:** `setStressMode {on}`, `setSyllableMode {on}` (počet slabik u řádků), `setLanguage {lg}` (`cs` pole odebere), `setSyllables {variant, n | null}`
  (uloží `[n, otisk]`), `toggleStress {variant, at, end?}` (přepne důraz v textu, viz `src/stress.js`; po
  posunu akordů za limit délky řádku vrátí chybu `limit`). Všechny jdou vrátit krokem Zpět. Text řádků
  se při vstupu (`setText`, vložení, nová varianta) ukládá v NFC.
- **Sloučení vráceného odkazu:** jiný režim důrazu, počet slabik u řádků nebo jazyk = spor (výchozí Moje). Ruční počet u varianty,
  kde žádný (platný) nemám, = položka k přidání; dva různé platné počty = spor. Přepnutý důraz je změna
  textu (nové znění).
- **Sloučení při synchronizaci:** změna `st`, `sy` písně nebo `lg` jen na jedné straně se přijme; dvě různé změny
  `lg` = kopie. Nový `sy` je přídavek; změněný nebo odebraný `sy`, nebo dva různé nové = kopie.
- **TXT:** výchozí bez značek (důrazné verzálky malými kromě prvního písmena řádku, `+` pryč, `*X*` → `X`,
  escape → znak), na požádání se značkami (`LC.text.toTxt(song, { marks: true })`).

Příklad: `{…,"g":["folk"],"lg":"sk","st":1,"sy":1}`, `"a":{"4":{"x":"PRAha je +Eva","sy":[6,"1djd720"]}}`.

## 2c. Akordy v této písni

Volitelné pole písně, **bez změny verze `lc1`**:

| Pole | Kde | Tvar | Význam | Výchozí (nezapisuje se) |
|---|---|---|---|---|
| `kh` | píseň | `1` | **akordy v této písni schované** (nastavení písně, putuje s ní v odkazu, souboru, synchronizaci a zálohách) | zobrazené |

- Akordy (`k`) zůstávají v písni beze změny; `kh` jen říká, že se nemají ukazovat. Platí v Psaní, Čtení,
  Oblíbených, kombinacích, v TXT (bez volby s akordy) a ve zpěvníku (volba S akordy = podle písní).
- Akordy jsou vidět, jen když jsou zapnuté v písni (`kh` chybí) **a** na zařízení (Zobrazit akordy,
  `lyricon:chord-view`, mimo formát).
- **Validace při otevření:** `kh: 0` se tiše vynechá, jiná hodnota než `0`/`1` se zahodí s varováním
  `chords-hidden-dropped`, píseň se otevře.
- **Kanonický JSON:** píseň `…, ui, g, lg, st, sy, kh`.
- **Op:** `setChordsHidden {on}` (jde vrátit krokem Zpět). `setChord` s novým nebo změněným akordem `kh`
  ve stejném kroku odebere (zápis akordu akordy v písni zase zapne); smazání akordu, `setChords`,
  `moveChord` a `transposeChords` `kh` nemění.
- **Sloučení vráceného odkazu:** jiná hodnota = spor (výchozí Moje). **Synchronizace:** změna jen na jedné
  straně se přijme (jako `st`, `sy`).

Příklad: `{…,"st":1,"sy":1,"kh":1}`.

## 3. Kontroly při otevření (nedůvěryhodný vstup)

V tomto pořadí; každá selže s kódem chyby, podle kterého aplikace ukáže hlášku:

| # | Kontrola | Kód |
|---|---|---|
| 1 | příznak `lc<N>.<z\|j>.` (jinak „toto není odkaz Lyricon“); `N` vyšší než podporovaná | `not-lyricon`, `newer-version` |
| 2 | délka fragmentu ≤ 4 Mi znaků | `too-large` |
| 3 | Base64URL jen povolené znaky, platná délka | `corrupt` |
| 4 | rozbalení proudově s počítadlem, **max 2 MiB JSON** (ochrana proti gzip bombě); chyba CRC/konce | `too-large`, `corrupt` |
| 5 | UTF-8 (`fatal`), `JSON.parse` | `corrupt` |
| 6 | migrace na aktuální verzi | `invalid` (chybí krok) |
| 7 | struktura, typy a limity (níže) | `invalid` |
| 8 | vazby: ID unikátní napříč entitami; řádek právě v jedné části; varianta právě v jednom řádku; `m` ∈ `v`; žádný řádek ani varianta mimo strom | `invalid` |
| 9 | kombinace: řádky existují, varianta patří tomu řádku, ≥ 2 položky, unikátní ID | neplatná kombinace se **vynechá** s varováním `combo-dropped`, píseň se otevře |
| 10 | `nx` > všech ID | dopočítá se, varování `nx-fixed` |
| 11 | píseň bez částí (`p` prázdné) | doplní se prázdná „Sloka 1“ s jedním prázdným řádkem (nová ID z `nx`), varování `empty-filled` |
| 12 | `ui` | neplatná část se zahodí, varování `ui-dropped` |
| 13 | iniciály `nb` | neplatné se zahodí, varování `sign-dropped` |
| 14 | štítky `g` | vyčistí se a zkrátí podle pravidel (kap. 2), bez varování |
| 15 | pole pro kapelu `hb`, `d`, `k` (kap. 2a) | neplatné se zahodí, varování `band-dropped` |
| 16 | důrazné slabiky a počet slabik `st`, `lg`, `sy` (kap. 2b) | neplatné se zahodí, varování `stress-dropped` |
| 17 | akordy v této písni `kh` (kap. 2c) | neplatné se zahodí, varování `chords-hidden-dropped` |

Limity: části ≤ 500, řádky ≤ 5 000, varianty ≤ 20 000, kombinace ≤ 2 000, řádků v kombinaci ≤ 500,
verš ≤ 2 000 znaků, poznámka ≤ 10 000, název ≤ 300, ID `^[0-9a-z]{1,8}$`. Texty bez řídicích znaků
kromě tabulátoru (v poznámkách i `\n`). Text z odkazu se vždy zobrazuje jako text, nikdy jako HTML.

## 4. Neznámá pole a rozšiřování formátu

Formát jde rozšířit **o volitelná pole bez změny verze** (např. iniciály autora varianty nebo poznámky).
Pravidla:

1. **Čtení:** neznámé pole u písně, části, řádku, varianty a kombinace odkaz **nezamítne**. Pole se
   zachová a při dalším uložení se zapíše zpět beze změny (starší aplikace tak nesmaže, co přidala novější).
2. **Podmínky pro zachování:** jméno `^[A-Za-z_][A-Za-z0-9_]{0,31}$` kromě `__proto__`, `constructor`
   a `prototype` (v JS by změnila prototyp objektu), hodnota libovolný JSON
   s vnořením nejvýš 8 úrovní a délkou serializace ≤ 10 000 znaků. Pole, které podmínky nesplní, se
   vynechá (varování `extra-dropped`), píseň se přesto otevře. Celkový limit 2 MiB platí i pro ně.
3. **Kanonizace:** neznámá pole jdou za známé klíče, abecedně; vnořené objekty mají klíče seřazené.
4. **Smazání entity smaže i její neznámá pole.** Duplikát části je kopíruje. Aplikace jim jinak
   nerozumí, takže je nemění.
5. `ui` neznámá pole nezachovává (není obsah písně). Poznámka (`n`) je text; strukturovaná poznámka
   by byla nové pole vedle ní.
6. **Kdy zvednout verzi:** nové pole smí být takové, že ho starší verze může ignorovat a přenést.
   Cokoli, co mění význam existujících polí, odkazuje na entity, které starší verze může smazat bez
   úklidu (např. nové vazby na varianty), nebo je povinné, vyžaduje novou verzi `lcN+1` s migrací
   v `src/migrate.js` a testem se starým odkazem.
7. **Jméno nového pole volit abecedně za všemi dosavadními klíči** téže entity (známými i dříve
   přidanými volitelnými). Starší aplikace nové pole nezná, takže ho podle bodu 3 řadí za své známé klíče;
   kanonický tvar (a s ním otisk obsahu pro synchronizaci a sloučení) pak vyjde ve starší i novější
   aplikaci stejně jen tehdy, když nové pole i v novější aplikaci stojí za všemi ostatními. Proto jsou
   `st` a `lg` u písně až za `g`, `sy` u písně až za `st` a `sy` u varianty za `k` (kap. 2b), `kh` u písně
   až za `sy` (kap. 2c).

Příklady takového rozšíření: iniciály autora poznámky `nb` (krok 5, kap. 2), štítky `g` (v1.2, kap. 2)
a pole pro kapelu `hb`, `d`, `k` (v1.2, kap. 2a). Autor u varianty (`b`) se podle rozhodnutí zadání nedělá.

## 5. Otevření odkazu v knihovně

1. Stejný obsah (bez `id`, `u`, `nx`, `ui`, `f`, `o`; u kopie bez přípony názvu) už v knihovně je →
   otevře se uložená píseň (UI stav z odkazu).
2. Píseň s tímto `id` v knihovně není → uloží se jako nová se stejným `id` a `f: 1`.
3. Píseň s tímto `id` je a obsah se liší → otevře se **moje píseň beze změny** a lišta nabídne
   *Prohlédnout a sloučit* (dialog *Sloučit do mé verze*) nebo *Otevřít jako kopii*. Totéž, když píseň
   s tímto `id` není, ale v knihovně je píseň, jejíž `id` je `o` odkazu (vrácená kopie). Párování jen
   přes `id`/`o`, nikdy přes název; odkaz bez `id` shody i bez `o` shody je cizí píseň (bod 2).
   Sloučení (`src/merge.js`) jen přidává: nové varianty, řádky, části, kombinace, ♥, hlasy (`hb`), Rozhodnuto (`d`),
   poznámky (připojí se „iniciály: text“), štítky, vzkaz k písni. Hlavní volba řádku a název jsou spor
   s volbou, výchozí je moje verze. Nové prvky dostanou nová ID z mého `nx` (ID obou verzí se po
   rozdělení překrývají), proto se řádky a varianty párují podle textu, ne jen podle ID. Sloučení je
   jeden krok Zpět; nic se nezapíše, dokud ho uživatel nepotvrdí. Formát `lc1` se tím nemění.
4. *Otevřít jako kopii* → dřívější chování: píseň s tímto `id` je → nová kopie: nové `id`, `o` = původní
   id, `f: 1`, název „… (z odkazu 26. 12.)“ (prázdný název → „Bez názvu (z odkazu …)“, dlouhý se zkrátí,
   aby se přípona vešla do 300 znaků); není → uloží se se svým `id` a `f: 1`. Původní píseň se nemění.
   Kopie se v bodu 1 porovnává s názvem, jaký by jí dal tento bod, takže stejný odkaz otevřený
   podruhé jako kopie otevře tutéž kopii i u písně bez názvu nebo s dlouhým názvem.

Výjimka při startu stránky **jen při obnovení stránky nebo Zpět/Vpřed v prohlížeči** (typ navigace
`reload` / `back_forward` podle `performance.getEntriesByType('navigation')`): reload může vzít adresu se starším fragmentem, než jaký karta těsně
před odchodem uložila (adresa pro reload se určí na začátku navigace). Když má fragment stejné `id`
jako píseň, kterou tato karta naposledy uložila (`sessionStorage` `lyricon:tab`), a uložená verze má
`u` stejné nebo novější, otevře se uložená verze – žádná kopie. Běžná navigace (stará záložka nebo
odkaz otevřený ve stejné kartě, vložený do jiné karty) se řídí body 1–4. Totéž platí pro tlačítko Zpět
mezi písněmi uvnitř aplikace (`popstate`): adresa předchozí písně otevře její uloženou verzi.

**Souběh dvou karet (compare-and-swap):** karta si u každé písně pamatuje URL, kterou naposledy přečetla
z úložiště nebo do něj zapsala. Když je před zápisem v `lyricon:song:<id>` jiná hodnota (zapsala ji jiná
karta, nebo píseň jiná karta smazala), nepřepíše ji: svůj stav uloží jako kopii (nové `id`, `o` = původní id,
bez `f`, název „… (souběžná úprava 26. 12.)“) a ohlásí to lištou. Další úpravy v kartě jdou do kopie.
Výslovné otevření původní písně (knihovna, lišta, Načíst změny) ji zase převezme. Událost `storage` obnoví
přehled knihovny; když se změnila právě otevřená píseň a karta nemá nic neuloženého, nabídne Načíst změny.

localStorage obsahuje jen URL: `lyricon:song:<id>` → celá URL, `lyricon:last` → URL poslední písně,
`lyricon:sign` → adresa aplikace s fragmentem `#podpis=<iniciály>` (Podpis u poznámek, nastavení prohlížeče,
ne data písně; `#podpis=` prázdný = tip k podpisu se už neukazuje). Knihovna čte jen klíče `lyricon:song:`.
`sessionStorage` (jen pro kartu) drží `lyricon:tab` → id písně naposledy uložené touto kartou.

## 5a. Soubor `.lyricon`

Stejná píseň jako v odkazu, jen čitelně: UTF-8 JSON
`{"format":"lyricon","v":1,"song":{…kanonický JSON písně…}}` (odsazený, s `\n` na konci). Při otevření:
velikost souboru ≤ 4 MiB (`too-large`), JSON a `format: "lyricon"` s celým `v` ≥ 1 (jinak `bad-file`),
`v` vyšší než podporovaná (`newer-version`), píseň ≤ 2 MiB, pak stejná migrace a validace jako u odkazu
(kap. 3) a stejná pravidla otevření (kap. 5). Volitelný BOM na začátku se ignoruje. TXT export je jen pro
čtení a zpět se neotvírá.

## 6. Délka a omezení

Odhad z technického plánu (pestrý český text; opakující se slova se zkomprimují lépe):

| Píseň | URL `z` (přibližně) |
|---|---|
| 4 části × 4 řádky, 1–3 varianty, 3 kombinace | ~1,3 kB |
| 10 × 8, 2–4 varianty, 20 kombinací | ~8 kB |
| 20 × 10, 5 variant, 100 kombinací | ~31 kB |

- Nad **8 000 znaků** (`LONG_URL`) dialog Sdílet upozorní, že e-mail nebo chat může odkaz zkrátit,
  a výrazně nabídne soubor s celým stavem (kap. 5a). Chrome otevře z adresního řádku odkaz zhruba do 2 MB;
  větší píseň jde přenést jen souborem.
- Prohlížeč bez `DecompressionStream` odkaz `z` neotevře (hláška); bez `CompressionStream` píše `j`.
- Při odchodu ze stránky (`pagehide`, skrytí karty) aplikace zapíše čekající stav synchronně jako `j`
  (async gzip by nedoběhl); další úprava zapíše zase `z`. Oba tvary jsou rovnocenné.
- Dvě kopie písně mohou vytvořit stejná nová ID; sloučení (kap. 5 bod 3) proto páruje podle textu
  a nové prvky přečísluje.
