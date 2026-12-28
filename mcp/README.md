# lyricon-mcp

Malý pomocný program, přes který se AI (Claude Code, Claude Desktop nebo jiný klient
[MCP](https://modelcontextprotocol.io)) spojí s **Lyriconem otevřeným v prohlížeči**: může číst písně,
psát nové a upravovat je. Smazání písně vždy potvrzuješ ty v aplikaci.

- Spouští ho Claude sám, ty ho jen jednou přidáš do Claude jedním příkazem (níže). Nic se neinstaluje
  ručně: `npx` si lyricon-mcp stáhne z GitHubu při prvním spuštění.
- Instalace je připnutá na vydanou verzi (`#v0.2.0` na konci odkazu); novější verze přijde s novým odkazem.
- Spojení vede jen přes **tento počítač** (WebSocket na `127.0.0.1`, porty 47815–47819). lyricon-mcp
  nic neposílá do internetu, nic neukládá na disk a obsah písní nezapisuje ani do logu. Připojit se smí
  jen stránka Lyriconu (`https://app.lyricon.cz`, `http://localhost:*`,
  `http://127.0.0.1:*`) a jen po zadání jednorázového kódu, který řekne AI.
- Co AI z písní přečte, je součástí tvé konverzace s Claude a platí pro to stejná pravidla jako pro cokoli
  jiného, co do Claude napíšeš.

AI se připojuje jen na počítači (Windows, Mac, Linux) v Chromu, Edge nebo Firefoxu. Safari zatím ne.

Který Claude máš? Píšeš Claudovi v terminálu → [Claude Code](#claude-code). Máš aplikaci Claude
s oknem → Claude Desktop ([Mac](#claude-desktop-na-macu) / [Windows](#claude-desktop-ve-windows)).
Jiná aplikace s MCP → [Jiné MCP klienty](#jiné-mcp-klienty).

## Než začneš

1. V terminálu (ve Windows v PowerShellu: Start → napiš *PowerShell*) spusť:

   ```sh
   node --version
   ```

   Musí vypsat `v22` nebo vyšší. Jinak nainstaluj Node.js (verzi LTS) z [nodejs.org](https://nodejs.org)
   a terminál zavři a otevři znovu.
2. Stažení z GitHubu potřebuje i **git**. Spusť:

   ```sh
   git --version
   ```

   Musí vypsat verzi (`git version 2.…`). Mac: když se zeptá na instalaci nástrojů pro vývojáře, potvrď
   ji a počkej na dokončení (nebo předem spusť `xcode-select --install`). Windows: když hlásí, že git
   nezná, nainstaluj ho z [git-scm.com](https://git-scm.com/download/win) a PowerShell otevři znovu.
   Linux: jinak nainstaluj balíček `git`.
3. Volitelně: zkontroluj, že se lyricon-mcp stáhne (bez Claude):

   ```sh
   npx -y github:samius/lyricon#v0.2.0 --version
   ```

   Vypíše `lyricon-mcp 0.2.0`. Poprvé to trvá několik sekund.

## Claude Code

1. V terminálu spusť:

   ```sh
   claude mcp add --scope user lyricon -- npx -y github:samius/lyricon#v0.2.0
   ```

   Pak spusť `claude` znovu – konverzace, která už běží, Lyricon neuvidí.

2. Ověř, že ho Claude vidí:

   ```sh
   claude mcp list
   ```

   U lyricon má být `✓ Connected` (řádek `lyricon: npx -y github:samius/lyricon#v0.2.0 - ✓ Connected`). Poprvé
   to může trvat déle, než se lyricon-mcp stáhne. Uvnitř `claude` totéž ukáže `/mcp`.
3. Spusť `claude` a zeptej se *„Jaký je stav Lyriconu?“*. Claude zavolá `lyricon_status` a odpoví zhruba
   *Lyricon teď není připojený* (často rovnou s kódem pro připojení). Když odpoví, že žádný Lyricon nezná,
   krok 1 neprošel (viz [Řešení potíží](#řešení-potíží)).
4. [Připoj](#připojení-každá-nová-konverzace) ho ke kartě Lyriconu.

Odebrání: `claude mcp remove --scope user lyricon`.

## Claude Desktop na Macu

Claude Desktop na Macu nevidí složky z `PATH` terminálu, proto potřebuje plnou cestu k `npx`. Nepiš ji
ručně – vypíše ji tento příkaz.

1. Otevři Terminál (⌘ + mezerník, napiš *Terminál*) a spusť (jeden řádek):

   ```sh
   N=$(command -v npx) && printf '{\n  "mcpServers": {\n    "lyricon": {\n      "command": "%s",\n      "args": ["-y", "github:samius/lyricon#v0.2.0"],\n      "env": { "PATH": "%s:/usr/bin:/bin" }\n    }\n  }\n}\n' "$N" "${N%/npx}" || echo 'npx nenalezeno: nainstaluj Node.js z nodejs.org'
   ```

   Vypíše nastavení s cestami tohoto Macu, např. (cesty se liší podle počítače):

   ```json
   {
     "mcpServers": {
       "lyricon": {
         "command": "/opt/homebrew/bin/npx",
         "args": ["-y", "github:samius/lyricon#v0.2.0"],
         "env": { "PATH": "/opt/homebrew/bin:/usr/bin:/bin" }
       }
     }
   }
   ```

   Označ celý výpis od `{` do `}` a zkopíruj ho (⌘C). `env.PATH` je tam proto, že `npx` si sám hledá
   `node` (leží ve stejné složce) a `git` (`/usr/bin`).
2. V Claude: menu **Claude → Settings… (Nastavení) → Developer → Edit Config**. Otevře se složka se souborem
   `claude_desktop_config.json` (je v `~/Library/Application Support/Claude/`); otevři ho v TextEditu.
3. Je soubor prázdný nebo v něm je jen `{}`? Nahraď celý obsah výpisem. Je v něm už `"mcpServers"`?
   Viz [Už mám jiné nástroje](#už-mám-jiné-nástroje).
4. Ulož (⌘S), Claude úplně ukonči (⌘Q – zavřít okno nestačí) a spusť znovu.
5. Ověř: v nové konverzaci v nabídce nástrojů (ikona pod polem zprávy) je **lyricon** zapnutý a v něm
   nástroje `lyricon_…`. Zeptej se *„Jaký je stav Lyriconu?“* a pak se
   [připoj](#připojení-každá-nová-konverzace).

## Claude Desktop ve Windows

1. V Claude: **☰ → File (Soubor) → Settings… (Nastavení) → Developer → Edit Config**. Otevře se složka se souborem
   `claude_desktop_config.json` (je v `%APPDATA%\Claude\`); otevři ho v Poznámkovém bloku.
2. Je soubor prázdný nebo v něm je jen `{}`? Nahraď celý obsah:

   ```json
   {
     "mcpServers": {
       "lyricon": {
         "command": "cmd",
         "args": ["/c", "npx", "-y", "github:samius/lyricon#v0.2.0"]
       }
     }
   }
   ```

   Je v něm už `"mcpServers"`? Viz [Už mám jiné nástroje](#už-mám-jiné-nástroje). (`npx` je ve Windows
   `npx.cmd` a Claude Desktop ho napřímo nespustí, proto přes `cmd /c`.)
3. Ulož (Ctrl+S). Claude úplně ukonči: pravým na ikonu Claude vpravo dole u hodin → **Quit** (zavřít okno
   nestačí). Spusť znovu.
4. Ověř stejně jako na Macu (krok 5).

### Už mám jiné nástroje

Když v `claude_desktop_config.json` už nějaký nástroj je, nepřepisuj soubor – přidej jen blok
`"lyricon"` do existujícího `"mcpServers"`. Například soubor s jedním nástrojem:

```json
{
  "mcpServers": {
    "jiny-nastroj": {
      "command": "npx",
      "args": ["-y", "jiny-nastroj"]
    }
  }
}
```

po přidání lyriconu (Windows; na Macu vlož blok `"lyricon"` z výpisu příkazu v kroku 1):

```json
{
  "mcpServers": {
    "jiny-nastroj": {
      "command": "npx",
      "args": ["-y", "jiny-nastroj"]
    },
    "lyricon": {
      "command": "cmd",
      "args": ["/c", "npx", "-y", "github:samius/lyricon#v0.2.0"]
    }
  }
}
```

Pozor na **čárku** za `}` předchozího nástroje (řádek před `"lyricon"`) – bez ní soubor není platný
a Claude ho nenačte. Ostatní části souboru (např. `"preferences"`) nech, jak jsou.

## Jiné MCP klienty

lyricon-mcp funguje s každou aplikací, která umí MCP server spouštěný přes **stdio** (třeba Codex,
Gemini CLI, Cursor nebo VS Code). Potřebuješ Node.js 22+ a git jako v kroku [Než začneš](#než-začneš).

V nastavení MCP serverů své aplikace přidej server **lyricon** s příkazem:

```
npx -y github:samius/lyricon#v0.2.0
```

- Transport: `stdio` (žádná adresa ani port se nevyplňuje, spojení s prohlížečem si lyricon-mcp otevře sám).
- Když aplikace chce příkaz a argumenty zvlášť: příkaz `npx`, argumenty `-y` a
  `github:samius/lyricon#v0.2.0`. Volby (např. `--allow-origin`) patří za ně, viz [Volby](#volby).
- Mnoho aplikací bere nastavení ve tvaru JSON:

  ```json
  { "mcpServers": { "lyricon": { "command": "npx", "args": ["-y", "github:samius/lyricon#v0.2.0"] } } }
  ```

Pak aplikaci spusť znovu a připoj se kódem jako níže. Dialog v Lyriconu ukáže jméno, kterým se
aplikace hlásí.

## Připojení (každá nová konverzace)

1. Napiš AI *„Připoj se k Lyriconu“*. Odpoví kódem, např. **Kód pro Lyricon: 482 913** (platí 5 minut).
2. V Lyriconu dole v knihovně klikni na **✦ Připojit AI** a kód napiš (poprvé je pole kódu v kroku 3
   návodu).
3. Chrome se může (jen poprvé) zeptat na přístup k zařízením v místní síti – povol to, spojení vede jen
   do tohoto počítače.
4. Dialog ukáže *✓ Připojeno: Claude Code* (nebo Claude Desktop).

Připojení platí jen pro jednu kartu a jen po dobu běhu AI klienta: končí tlačítkem **Odpojit AI**,
zavřením karty nebo ukončením Claude (konec konverzace v Claude Code). Obnovení stránky (F5) se připojí
samo znovu. Připojení v jiné kartě tu starou odpojí. Kód platí 5 minut a po 5 chybných pokusech přestane
platit – AI pak dá nový.

## Řešení potíží

| Co vidíš | Co dělat |
|---|---|
| `node: command not found`, nebo `node --version` vypíše v20 a nižší | nainstaluj Node.js LTS z [nodejs.org](https://nodejs.org), otevři nový terminál; na Macu pak znovu spusť příkaz z kroku 1 pro Claude Desktop (cesta se mohla změnit) |
| `An unknown git error occurred`, `spawn git ENOENT` | chybí git: Mac `xcode-select --install`, Windows [git-scm.com](https://git-scm.com/download/win), Linux balíček `git`; pak Claude spusť znovu |
| `Unsupported engine` nebo syntaktická chyba při startu lyricon-mcp | starý Node: nainstaluj Node.js 22+, na Macu znovu příkaz z kroku 1 pro Claude Desktop |
| Mac: příkaz vypíše *npx nenalezeno* | nainstaluj Node.js z [nodejs.org](https://nodejs.org), otevři nový Terminál a příkaz spusť znovu |
| Mac: Claude Desktop hlásí `spawn … ENOENT` | Node se přestěhoval (např. po upgradu přes nvm nebo Homebrew): znovu příkaz z kroku 1 a nahraď blok `"lyricon"` |
| Windows: `spawn npx ENOENT` nebo `spawn cmd ENOENT` | záložní nastavení s plnou cestou k Node.js – viz [níže](#windows-záložní-nastavení-s-plnou-cestou) |
| Poprvé to trvá dlouho, Claude hlásí chybu nebo timeout lyricon | první spuštění stahuje z GitHubu (do minuty); spusť Claude znovu, nebo předem `npx -y github:samius/lyricon#v0.2.0 --version` |
| Claude lyricon nezná (nemá nástroje `lyricon_*`) | Claude Code: `claude mcp list`, u lyricon má být `✓ Connected`. Claude Desktop: zkontroluj `claude_desktop_config.json` (platný JSON, čárky) a Claude úplně ukonči a spusť znovu |
| **lyricon-mcp na tomto počítači neběží** | Claude je zavřený, nebo lyricon nemá přidaný; napiš Claudovi „Připoj se k Lyriconu“ – spustí lyricon-mcp a dá nový kód |
| **Kód nesedí** / **Kód už neplatí** | opiš kód z poslední odpovědi AI; po 5 minutách nebo 5 chybách napiš AI o nový |
| **Prohlížeč Lyriconu nedovolil spojení s tímto počítačem** (Chrome) | ikona vlevo v adresním řádku → Nastavení webu → Místní síť (Local network access) → Povolit; obnov stránku |
| AI hlásí, že porty 47815–47819 jsou obsazené | běží moc AI klientů s lyricon-mcp naráz (každý má svůj); zavři ostatní nebo restartuj Claude |
| Vlastní instalace Lyriconu (jiná adresa) | dialog ✦ Připojit AI na té adrese ukáže příkazy už s `--allow-origin` (viz [Volby](#volby)) |
| Lyricon otevřený ze souboru | spusť s `--allow-origin null`, nebo otevři Lyricon na webu |
| **lyricon-mcp je zastaralý** | viz [Aktualizace](#aktualizace) |

lyricon-mcp píše krátké hlášky (port, připojení, odmítnuté spojení – bez obsahu písní) na stderr; Claude Code
je ukáže v `claude --debug`, Claude Desktop v logu MCP serveru.

### Windows: záložní nastavení s plnou cestou

Když `cmd /c npx` nefunguje, spusť v PowerShellu (jeden řádek); vypíše hotové nastavení s cestou
k Node.js tohoto počítače:

```powershell
$n=(Get-Command node.exe).Source; @{mcpServers=@{lyricon=@{command=$n; args=@((Join-Path (Split-Path $n) 'node_modules\npm\bin\npx-cli.js'), '-y', 'github:samius/lyricon#v0.2.0')}}} | ConvertTo-Json -Depth 5
```

Výpis vlož do `claude_desktop_config.json` místo bloku z kroku 2 (lomítka v cestách už jsou zdvojená).

## Aktualizace

Instalace je připnutá na verzi, restart Claude novější lyricon-mcp nestáhne.

1. Claude Code: spusť `claude mcp remove --scope user lyricon`. Claude Desktop: tento krok vynech.
2. Přidej lyricon znovu podle dialogu ✦ Připojit AI (nový odkaz s novou verzí): v Claude Code
   příkaz z kroku Přidej lyricon do Claude, v Claude Desktop nahraď blok `lyricon` v
   `claude_desktop_config.json` tím z nového návodu.
3. Claude úplně ukonči a spusť znovu (v Claude Code nová konverzace).

Když `lyricon_status` nebo aplikace pořád hlásí zastaralou verzi, smaž mezipaměť `npx` a Claude spusť znovu:

- Mac a Linux: `rm -rf ~/.npm/_npx`
- Windows (cmd): `rmdir /s /q "%LocalAppData%\npm-cache\_npx"`

## Volby

Volby patří na konec příkazu (za `github:samius/lyricon#v0.2.0`), v Claude Desktop na konec `"args"`.

| Volba | Co dělá |
|---|---|
| `--allow-origin https://moje.domena.cz` | povolí další adresu, na které máš vlastní instalaci Lyriconu (opakovatelné) |
| `--allow-origin null` | povolí Lyricon otevřený ze souboru (`file://…/index.html`); výchozí vypnuto, protože adresu `null` mají i jiné soubory a sandboxované stránky |
| `--port 47816` | jen tento port (výchozí první volný z 47815–47819). Aplikace z app.lyricon.cz zkouší jen 47815–47819, jiný port má smysl jen pro vlastní build |
| `--version` | vypíše verzi a skončí (kontrola stažení) |

Příklad pro Claude Code (vymyšlená doména):
`claude mcp add --scope user lyricon -- npx -y github:samius/lyricon#v0.2.0 --allow-origin https://moje.domena.cz`.
Dialog ✦ Připojit AI na vlastní adrese ukazuje příkazy už s jejím `--allow-origin`.

## Doporučení: rýmy přes rymovac MCP

Vedle Lyriconu se hodí přidat i **rymovac MCP** ([github.com/tomaspavlin/rymovac-mcp](https://github.com/tomaspavlin/rymovac-mcp))
s nástroji `find_rhymes` a `check_rhyme`. AI pak navrhuje varianty řádků, které se opravdu rýmují
(české rýmy z rymovac.cz), místo aby rým hádala:

```sh
claude mcp add --scope user rymovac -- npx -y @rymovac/mcp
```

(Claude Desktop: `"rymovac": { "command": "npx", "args": ["-y", "@rymovac/mcp"] }` do `"mcpServers"`.)
Lyricon s ním nijak nespolupracuje, AI používá oba nástroje vedle sebe.

## Jak to funguje (pro vývoj)

```
Claude ──stdio (MCP, JSON-RPC)──▶ lyricon-mcp ──ws://127.0.0.1:47815──▶ karta lyriconu (akce src/actions.js)
```

| Soubor | Obsah |
|---|---|
| `index.js` | spuštění, volby, stdio |
| `mcp.js` | MCP bez SDK: `initialize`, `ping`, `tools/list`, `tools/call`, `notifications/cancelled` (JSON-RPC 2.0 po řádcích) |
| `bridge.js` | WebSocket server, kontrola Host (`127.0.0.1:<port>`) a Origin, párování kódem, klíč relace, jedna karta, předávání volání, timeouty (15 s, smazání 55 s; aplikace se ptá 45 s), zrušení volání klientem, omezení (20 zápisů / 10 s) |
| `tools.json` | definice nástrojů, generované z `src/actions.js` (`npm run mcp:tools` v kořeni repa; test hlídá shodu) |
| `test/` | testy mostu (falešný MCP klient + falešná aplikace přes WebSocket), běží v `npm test` kořene repa |

Protokol most ↔ aplikace: [docs/mcp-protocol.md](../docs/mcp-protocol.md).

**Balíček.** `npx -y github:samius/lyricon#v0.2.0` stáhne repo jako balíček `lyricon` z kořenového `package.json`:
`bin` `lyricon-mcp` → `mcp/index.js`, jediná závislost `ws` (stejná verze jako v `mcp/package.json`)
a `files` jen se soubory mostu (aplikace se nestahuje; obsah ověří `npm pack --dry-run` v kořeni). Žádné
instalační skripty (`postinstall`, `prepare` …) – test `test/mcp-package.test.js` to hlídá. `npx` s `github:`
potřebuje `git` (zjištění aktuálního commitu), samotné soubory stahuje jako archiv z GitHubu.

**Vydání na npm (zatím ne).** Samostatný balíček `lyricon-mcp` je `mcp/` (vlastní `package.json`
s `bin`, `files` a `ws`). Pro vydání: v `mcp/package.json` smazat `"private": true` a v `mcp/` spustit
`npm publish`. Pak stačí `npx -y lyricon-mcp` (bez gitu); v dialogu (`src/aiui.js`, `PKG`) a v tomto
README se jen vymění `github:samius/lyricon#v0.2.0` za `lyricon-mcp`. Obsah balíčku: `npm pack --dry-run` v `mcp/`.

**Lokální vývoj (z klonu).**

```sh
git clone https://github.com/samius/lyricon.git
cd lyricon
npm ci
npm test
claude mcp add --scope user lyricon-dev -- node "$PWD/mcp/index.js"
```

(`"$PWD/…"` doplní shell, cestu nepíšeš.) Testy: `npm test` (most + falešná aplikace, skutečný proces
`index.js`), smoke 20 (`SMOKE_ONLY=20 npm run smoke`: aplikace v headless Chromiu ↔ skutečný most)
a `npm run e2e` (opravdový Claude Code `claude -p` přes most a aplikaci; stojí ~0,01 USD s Haiku, potřebuje
přihlášený `claude`, v `npm test` není).

### Kontrolní seznam pro ruční ověření (na atlasu nejde)

1. **Claude Code + Chrome (app.lyricon.cz), čistý počítač / nový uživatel:** `node --version`, příkaz
   z [Claude Code](#claude-code), `claude mcp list` → `✓ Connected`, *„Jaký je stav Lyriconu?“*,
   *„Připoj se k Lyriconu“*, v Chromu ✦ Připojit AI (rozložení s kroky 1–3) → kód. Chrome se poprvé
   zeptá na přístup k místní síti (*Local network access*) – během dotazu dialog ukáže *Čekám na povolení
   v prohlížeči…*; Povolit → *✓ Připojeno: Claude Code*. Zkusit i Blokovat → *Prohlížeč Lyriconu
   nedovolil spojení…*, pak povolit v Nastavení webu a obnovit stránku. Příště dialog ukáže jen pole kódu.
2. Požádat AI o novou píseň, úpravu otevřené písně (✦ u řádků, lišta s Vrátit, jeden krok Zpět) a smazání
   (dialog: Nechat / Smazat, 45 s). Během psaní AI se zápis do otevřené písně odloží do pauzy.
3. F5 → připojí se samo bez kódu. Druhá karta s novým kódem → první ukáže *AI se připojila k jiné kartě*.
   Ukončit `claude` → *AI se odpojila*.
4. **Claude Desktop na Macu s Homebrew i s nvm:** příkaz z [kroku 1](#claude-desktop-na-macu) vypíše
   JSON s cestou, config, ⌘Q, stejné kroky 1–3; dialog má ukázat *Připojeno: Claude Desktop*. Ověřit
   názvy menu (Settings… → Developer → Edit Config) a nabídky nástrojů. Mac bez nástrojů pro vývojáře
   (git): co se stane při prvním spuštění.
5. **Claude Desktop ve Windows:** `cmd /c npx` (krok 2) a záložní nastavení z PowerShellu; Git for Windows
   nainstalovaný i ne.
6. **Firefox:** stejné kroky 1–3 (Firefox se na místní síť neptá).
7. **Safari:** ✦ Připojit AI ukáže, že Safari zatím nepodporujeme (bez pole kódu).
8. **Edge:** jako Chrome.
9. Aktualizace: po novém commitu v `main` restart Claude → `lyricon_status` hlásí novou verzi.
