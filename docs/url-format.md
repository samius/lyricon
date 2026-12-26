# Formát odkazu lyricon (`lc1`)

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
| `lc` | čitelný příznak formátu lyricon |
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
| `r` | mapa řádků | řádek `{m, v}`: `m` = ID hlavní (používané) varianty, `v` = pořadí variant |
| `a` | mapa variant | varianta `{x, h?, n?, nb?}`: `x` text (jeden řádek), `h: 1` = srdíčko, `n` = poznámka, `nb` = iniciály autora poznámky |
| `c` | pole kombinací, volitelné | kombinace `{i, t, h?, n?, nb?, m}`: `m` = mapa řádek → varianta (≥ 2 položky), `n`/`nb` jako u varianty |
| `ui` | volitelné | `w` pohled (`e` psaní – výchozí, `f` oblíbené, `r` čtení), `s` vybraný řádek, `d` označené řádky rozpracované kombinace |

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
  (soubor `<id>.lyricon` v úložišti), budoucí společné repo kapely i nástroje MCP (berou ID písně). Název
  smí být jen doplňkový znak shody obsahu (kap. 5 bod 1), nikdy klíč.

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

## 3. Kontroly při otevření (nedůvěryhodný vstup)

V tomto pořadí; každá selže s kódem chyby, podle kterého aplikace ukáže hlášku:

| # | Kontrola | Kód |
|---|---|---|
| 1 | příznak `lc<N>.<z\|j>.` (jinak „toto není odkaz lyricon“); `N` vyšší než podporovaná | `not-lyricon`, `newer-version` |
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

Příklad takového rozšíření: iniciály autora poznámky `nb` (krok 5, kap. 2). Autor u varianty (`b`) se
podle rozhodnutí zadání nedělá.

## 5. Otevření odkazu v knihovně

1. Stejný obsah (bez `id`, `u`, `nx`, `ui`, `f`, `o`; u kopie bez přípony názvu) už v knihovně je →
   otevře se uložená píseň (UI stav z odkazu).
2. Píseň s tímto `id` v knihovně není → uloží se jako nová se stejným `id` a `f: 1`.
3. Píseň s tímto `id` je a obsah se liší → **vždy nová kopie**: nové `id`, `o` = původní id, `f: 1`,
   název „… (z odkazu 26. 12.)“ (prázdný název → „Bez názvu (z odkazu …)“, dlouhý se zkrátí, aby se
   přípona vešla do 300 znaků). Původní píseň se nemění. Nahrazení je jen výslovná akce.
   Kopie se v bodu 1 porovnává s názvem, jaký by jí dal tento bod, takže stejný odkaz otevřený
   podruhé otevře tutéž kopii i u písně bez názvu nebo s dlouhým názvem.

Výjimka při startu stránky **jen při obnovení stránky nebo Zpět/Vpřed v prohlížeči** (typ navigace
`reload` / `back_forward` podle `performance.getEntriesByType('navigation')`): reload může vzít adresu se starším fragmentem, než jaký karta těsně
před odchodem uložila (adresa pro reload se určí na začátku navigace). Když má fragment stejné `id`
jako píseň, kterou tato karta naposledy uložila (`sessionStorage` `lyricon:tab`), a uložená verze má
`u` stejné nebo novější, otevře se uložená verze – žádná kopie. Běžná navigace (stará záložka nebo
odkaz otevřený ve stejné kartě, vložený do jiné karty) se řídí body 1–3. Totéž platí pro tlačítko Zpět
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
- Dvě kopie písně mohou vytvořit stejná nová ID; v1 nic neslučuje, takže to nevadí.
