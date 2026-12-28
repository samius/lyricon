# Protokol lyricon-mcp ↔ aplikace (verze 1)

Most `mcp/bridge.js` (v1.2 krok 2) a aplikace (`src/aiconnect.js`, krok 3) si posílají JSON zprávy
přes WebSocket. Každá zpráva je objekt s polem `type`, jedna zpráva = jeden textový rámec.
Kdo napíše druhou stranu, drží se tohoto dokumentu; testy mostu jsou v `mcp/test/bridge.test.js`.

## 1. Spojení

- Most poslouchá jen na `127.0.0.1`, první volný port z **47815–47819** (nebo jen `--port N`).
  Aplikace po kliknutí na *Připojit AI* zkusí `ws://127.0.0.1:<port>/` pro všechny porty
  (víc AI klientů = víc mostů).
- Před upgradem most kontroluje (jinak **HTTP 403** a žádná zpráva; prohlížeč to hlásí jen jako
  chybu spojení, důvod nepozná):
  - `Host` = přesně `127.0.0.1:<port>` (proti DNS rebindingu; `localhost` neprojde),
  - cesta `/`,
  - `Origin` = `https://app.lyricon.cz`, `http://localhost[:port]`,
    `http://127.0.0.1[:port]`, nebo adresa z `--allow-origin`; `null` (`file://`) jen s `--allow-origin null`.
- Jiný HTTP požadavek na port → 404 bez těla.
- Nejvýš 8 nespárovaných spojení naráz (další se zavře kódem 1013); nespárované spojení se zavře po
  2 minutách (4003). Most posílá WebSocket ping každých 20 s (prohlížeč odpovídá sám), spojení bez
  odpovědi zavře. Aplikace smí kdykoli poslat `{type:'ping'}` → `{type:'pong'}` (kontrola, že most žije).
- Největší zpráva 8 MiB.

## 2. Zprávy

### Úvod (povinně první zpráva aplikace)

```
app → {type:'hello', app:'lyricon', version:'<verze aplikace>', protocol:1, toolsHash:'<hex>'}
most → {type:'hello', bridge:'lyricon-mcp', version:'0.2.0', protocol:1, client:'Claude Desktop',
        pairing:true|false, toolsMatch:true|false}
```

- `protocol` jiný než mostu → `{type:'error', code:'protocol', protocol:<verze mostu>}` a zavření 4002
  (aplikace ukáže *lyricon-mcp je zastaralý*).
- Jiná zpráva před `hello` nebo neplatný JSON → zavření 1008.
- `pairing` = most má platný kód (AI ho právě řekla uživateli). Aplikace posílá kód jen mostům
  s `pairing:true`; chybný kód se mostu počítá jako pokus.
- `client` = jméno AI klienta z MCP `clientInfo` (`claude-code` → *Claude Code*, `claude-ai` →
  *Claude Desktop*, jinak jeho `title`/`name`, neznámé → *AI*).
- **`toolsHash`** = SHA-256 (hex, malá písmena) přesného obsahu `mcp/tools.json`, tj. UTF-8 řetězce
  `JSON.stringify({ tools: LC.actions.toolList() }, null, 2) + '\n'`. Jiný = most pokračuje, ale
  `lyricon_status` vrátí AI varování a `toolsMatch:false`.

### Párování a obnovení

```
app → {type:'pair', code:'482913'}          (mezery a pomlčky se ignorují)
most → {type:'paired', key:'<43 znaků base64url>', client:'Claude Code', toolsMatch:true}
     | {type:'pair_failed', reason:'wrong', attemptsLeft:3}
     | {type:'pair_failed', reason:'expired', attemptsLeft:0}     (vypršel, došly pokusy, nebo žádný kód)

app → {type:'resume', key:'<klíč>'}
most → {type:'paired', …}  |  {type:'resume_failed'}               (3× resume_failed = zavření 1008)
```

- Kód: 6 číslic (`crypto.randomInt`), platí 5 minut, 5 chybných pokusů a neplatí, jednorázový,
  porovnání v konstantním čase. Vzniká jen na straně mostu (`lyricon_pair` nebo nástroj bez spojení).
- Klíč relace (32 B náhodně) žije jen v paměti mostu a v `sessionStorage` karty: obnovení stránky =
  `resume` bez kódu; nový běh AI klienta = nový kód (rozhodnutí PM: spárování jen po dobu běhu klienta).
- **Jedna karta na most:** nové spárování (kódem nebo `resume` z jiného spojení) pošle staré kartě
  `{type:'replaced'}` a zavře ji kódem **4001** (*AI se připojila k jiné kartě Lyriconu.*); čekající
  volání staré karty skončí chybou.

### Volání nástrojů (jen spárovaná karta)

```
most → {type:'call', id:7, name:'lyricon_edit_song', input:{…}}
app  → {type:'result', id:7, ok:true, data:{…}}
     | {type:'result', id:7, ok:false, error:{code:'stale', message:'…'}}
most → {type:'cancel', id:7}      (timeout mostu nebo AI klient volání zrušil; pozdní result se zahodí)
```

- `data` musí být objekt; `error.code` a `error.message` řetězce (zpráva česky pro AI, zkrátí se na
  2 000 znaků). Cokoli jiného = AI dostane `app_error`.
- Most vstupy jen předává, kontrolu dělá `LC.actions.call` v aplikaci (výsledek `call` jde rovnou do `result`).
- Timeout mostu: 15 s, nástroje s `destructiveHint` (smazání čeká na potvrzení) 55 s. Aplikace má
  vlastní limit potvrzení 45 s (`LC.aiconnect.CONFIRM_MS`, vrací `declined`/`timeout` sama), aby
  odpověděla dřív než most a celé volání skončilo pod 60 s (výchozí timeout nástroje u řady MCP klientů).
  Test `mcp/test/bridge.test.js` hlídá, že limit mostu je aspoň o 5 s delší.
- Zrušení klientem: MCP `notifications/cancelled` s `requestId` → most pošle aplikaci `cancel` a na
  `tools/call` už neodpoví (MCP to tak chce). Aplikace přeruší akci (`AbortSignal`): otevřený dialog
  potvrzení smazání se zavře jako *Nechat*.
- Aplikace (`src/aiconnect.js`) po `cancel` výsledek neposílá; zápis, který už proběhl, zůstane.
- Omezení na straně mostu: nejvýš 20 zápisů (nástroje bez `readOnlyHint`) a 100 volání za 10 s,
  nejvýš 8 souběžných volání → `rate_limited`, do aplikace nic nejde.
- `lyricon_pair` aplikace nikdy nedostane (řeší most). `lyricon_status` most doplní o
  `{paired, connected, bridge:{version, client}, warning?}`.

### Odpojení

```
app → {type:'unpair'}             (tlačítko Odpojit AI: most zapomene klíč, zavře 1000)
```

- Zavření karty / výpadek spojení: klíč platí dál (pro obnovení stránky), nástroje vrací `app_closed`.
- Konec AI klienta (EOF na stdin) → most zavře spojení kódem 1001 a skončí; port je volný.

### Chování aplikace (`src/aiconnect.js`)

- Spojuje se jen po kliknutí v dialogu *✦ Připojit AI* (kód), nikdy při startu. Po obnovení stránky
  pošle `resume` s klíčem ze `sessionStorage` karty (`lyricon:ai`) bez dotazu.
- **Víc mostů čeká na kód naráz** (dva AI klienti, oba právě řekli kód): aplikace posílá kód mostům
  s `pairing:true` popořadě podle portu a skončí u prvního, kterému sedí. Mostům před ním se kód počítá
  jako chybný pokus (z 5). Je to vzácné a stačí, aby AI dala nový kód; jiný mechanismus (např. otisk kódu
  v `hello`) by prozradil kód každé stránce, která se k mostu připojí.
- Po `replaced` / zavření 4001 karta klíč zahodí a znovu se nepřipojuje – platí i pro duplikovanou
  kartu, která si zkopírovala `sessionStorage` (jinak by se obě karty donekonečna přebíraly).
- Zavření 1000 (`unpair`) = klíč pryč. Jiný výpadek = 3 tiché pokusy o `resume` během ~10 s, pak
  *AI se odpojila*.

## 3. Kódy zavření

| Kód | Kdy |
|---|---|
| 1000 | `unpair` |
| 1001 | most končí |
| 1008 | porušení protokolu (zpráva před hello, neplatný JSON, binární rámec, 3× špatný klíč) |
| 1013 | příliš mnoho nespárovaných spojení |
| 4001 | `replaced` – spárovala se jiná karta |
| 4002 | jiná verze protokolu |
| 4003 | nespárované spojení bez činnosti 2 min |

## 4. Chyby, které vidí AI (výsledek `tools/call` s `isError: true`)

Text = česká věta pro AI + řádek `(kód chyby: <kód>)`. Kódy z aplikace (`invalid`, `not_found`, `stale`,
`declined`, `timeout`, `storage_error`, `unsupported`) projdou beze změny. Most přidává:

| Kód | Kdy |
|---|---|
| `not_paired` | žádná spárovaná karta; text obsahuje kód pro uživatele |
| `app_closed` | karta byla spárovaná, ale spojení není (zavřená, obnovuje se), nebo spadlo během volání; text s kódem |
| `timeout` | aplikace neodpověděla (15 s / 55 s); u zápisu „nevím, jestli se změna provedla, načti znovu“ |
| `rate_limited` | omezení výše |
| `no_port` | most nemohl otevřít žádný port |
| `app_error` | neplatná odpověď aplikace |
| `too_big` | výsledek nad 4 MiB znaků |

## 5. Verze mostu a kompatibilita

Protokol zůstává `protocol: 1`; nové nástroje nebo op mění jen `mcp/tools.json`, a tím `toolsHash`.
Most se instaluje připnutý na vydanou verzi (instalační odkaz končí `#v<verze>`, verze = `package.json`).

| Most | Aplikace | Co se stane |
|---|---|---|
| 0.1.0 | nová (s `setDecided`) | spojení funguje, `toolsMatch:false` a `lyricon_status` vrátí varování `toolsMismatch`; AI zná jen starý popis nástrojů, takže `setDecided` nepoužije. Všechny op mostu 0.1.0 aplikace bere se stejným schématem. |
| 0.2.0 | stará (bez `setDecided`) | `toolsMatch:false` a varování; `setDecided` aplikace odmítne jako neznámou op (`invalid`, nic se nezmění). |

Aktualizace mostu: přidat lyricon do Claude znovu s novým odkazem ([mcp/README.md](../mcp/README.md#aktualizace)).
Obě kombinace hlídá `test/actions.test.js` (tag `v0.1.0`, v mělkém klonu se testy s tagem přeskočí).
