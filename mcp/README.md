# lyricon-mcp

Malý pomocný program, přes který se AI (Claude Code, Claude Desktop nebo jiný klient
[MCP](https://modelcontextprotocol.io)) spojí s **Lyriconem otevřeným v prohlížeči**: může číst písně,
psát nové a upravovat je. Smazání písně vždy potvrzuješ ty v aplikaci.

- Spouští ho AI klient sám (přes stdio), ty ho jen jednou nainstaluješ.
- Spojení vede jen přes **tento počítač** (WebSocket na `127.0.0.1`, porty 47815–47819). lyricon-mcp
  nic neposílá do internetu, nic neukládá na disk a obsah písní nezapisuje ani do logu.
- Připojit se smí jen stránka lyriconu (`https://app.lyricon.cz`, `https://lyricon.samius.cz`,
  `http://localhost:*`, `http://127.0.0.1:*`) a jen po zadání jednorázového kódu, který řekne AI.
- Co AI z písní přečte, je součástí tvé konverzace s Claude a platí pro to stejná pravidla jako pro cokoli
  jiného, co do Claude napíšeš.

AI se připojuje jen na počítači (Windows, Mac, Linux) v Chromu, Edge nebo Firefoxu. Safari zatím ne.

> **Stav (v1.2 krok 3):** lyricon-mcp i připojení v aplikaci (**✦ Připojit AI** v patičce knihovny) jsou
> hotové. Na skutečném Claude Desktopu, Chromu s dotazem na místní síť a Firefoxu zatím neověřeno
> (kontrolní seznam dole).

## Instalace

Potřebuješ **Node.js 22** nebo novější ([nodejs.org](https://nodejs.org)) a kopii repa lyricon. Balíček
na npm zatím není (přijde po zveřejnění repa; pak bude stačit `npx -y lyricon-mcp`).

```sh
git clone <adresa repa lyricon> lyricon
cd lyricon/mcp
npm ci --omit=dev        # nainstaluje jedinou závislost (ws)
pwd                      # cesta pro další krok, např. /home/tomas/lyricon/mcp
```

### Claude Code

```sh
claude mcp add --scope user lyricon -- node /home/tomas/lyricon/mcp/index.js
```

Pak spusť `claude` a napiš *„Připoj se k Lyriconu“*. Volby (níže) patří za cestu k `index.js`.
Odebrání: `claude mcp remove --scope user lyricon`.

### Claude Desktop

1. Nastavení → Developer → **Edit Config**.
2. Do souboru `claude_desktop_config.json` přidej (když v souboru už něco je, přidej jen část `"lyricon"`
   do existujícího `"mcpServers"`):

   ```json
   {
     "mcpServers": {
       "lyricon": {
         "command": "node",
         "args": ["/home/tomas/lyricon/mcp/index.js"]
       }
     }
   }
   ```

   Na Macu Claude Desktop nevidí `PATH` z terminálu: když se lyricon-mcp nespustí, dej do `"command"` plnou
   cestu k `node` (zjistíš ji příkazem `which node`, např. `/opt/homebrew/bin/node`). Na Windows piš cestu
   s dvojitými zpětnými lomítky (`"C:\\Users\\tomas\\lyricon\\mcp\\index.js"`).
3. Claude Desktop úplně ukonči a spusť znovu.
4. Napiš *„Připoj se k Lyriconu“*.

Odebrání: smaž část `"lyricon"` z configu a restartuj Claude Desktop.

### Aktualizace

`git pull` v repu a znovu `npm ci --omit=dev` ve složce `mcp/`, pak restart Claude (nová konverzace
v Claude Code). Když se verze lyricon-mcp a aplikace liší, AI to uvidí v `lyricon_status`.

## Připojení (každá nová konverzace)

1. Napiš AI *„Připoj se k lyriconu“*. Odpoví kódem, např. **Kód pro lyricon: 482 913** (platí 5 minut).
2. V Lyriconu dole v knihovně klikni na **✦ Připojit AI** a kód napiš.
3. Chrome se může (jen poprvé) zeptat na přístup k zařízením v místní síti – povol to, spojení vede jen
   do tohoto počítače.

Připojení platí jen pro jednu kartu a jen po dobu běhu AI klienta: končí tlačítkem **Odpojit AI**,
zavřením karty nebo ukončením Claude (konec konverzace v Claude Code). Obnovení stránky (F5) se připojí
samo znovu. Připojení v jiné kartě tu starou odpojí. Kód platí 5 minut a po 5 chybných pokusech přestane
platit – AI pak dá nový.

## Volby

| Volba | Co dělá |
|---|---|
| `--allow-origin https://moje.domena.cz` | povolí další adresu, na které máš vlastní instalaci Lyriconu (opakovatelné) |
| `--allow-origin null` | povolí Lyricon otevřený ze souboru (`file://…/index.html`); výchozí vypnuto, protože adresu `null` mají i jiné soubory a sandboxované stránky |
| `--port 47816` | jen tento port (výchozí první volný z 47815–47819). Aplikace z app.lyricon.cz zkouší jen 47815–47819, jiný port má smysl jen pro vlastní build |

Příklad pro Claude Code: `claude mcp add --scope user lyricon -- node /cesta/lyricon/mcp/index.js --allow-origin https://moje.domena.cz`.

## Doporučení: rýmy přes rymovac MCP

Vedle Lyriconu se hodí přidat i **rymovac MCP** ([github.com/tomaspavlin/rymovac-mcp](https://github.com/tomaspavlin/rymovac-mcp))
s nástroji `find_rhymes` a `check_rhyme`. AI pak navrhuje varianty řádků, které se opravdu rýmují
(české rýmy z rymovac.cz), místo aby rým hádala:

```sh
claude mcp add --scope user rymovac -- npx -y @rymovac/mcp
```

(Claude Desktop: `"rymovac": { "command": "npx", "args": ["-y", "@rymovac/mcp"] }` do `"mcpServers"`.)
Lyricon s ním nijak nespolupracuje, AI používá oba nástroje vedle sebe.

## Řešení potíží

| Co vidíš | Co dělat |
|---|---|
| AI lyricon nezná (nemá nástroje `lyricon_*`) | zkontroluj `claude mcp list` / config Claude Desktop a cestu k `index.js`; Claude restartuj |
| **lyricon-mcp na tomto počítači neběží** | AI klient je zavřený nebo lyricon-mcp nenainstalovaný; napiš AI „Připoj se k lyriconu“ |
| **Kód nesedí** / **Kód už neplatí** | opiš kód z poslední odpovědi AI; po 5 minutách nebo 5 chybách napiš AI o nový |
| **Prohlížeč Lyriconu nedovolil spojení s tímto počítačem** (Chrome) | ikona vlevo v adresním řádku → Nastavení webu → Místní síť (Local network access) → Povolit; obnov stránku |
| AI hlásí, že porty 47815–47819 jsou obsazené | běží moc AI klientů s lyricon-mcp naráz (každý má svůj); zavři ostatní nebo restartuj Claude |
| Vlastní instalace lyriconu (jiná adresa) | spusť lyricon-mcp s `--allow-origin https://tvoje-adresa` |
| Lyricon otevřený ze souboru | spusť s `--allow-origin null`, nebo otevři Lyricon na webu |
| **lyricon-mcp je zastaralý** | aktualizace (výše) a restart Claude |

lyricon-mcp píše krátké hlášky (port, připojení, odmítnuté spojení – bez obsahu písní) na stderr; Claude Code
je ukáže v `claude --debug`, Claude Desktop v logu MCP serveru.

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

Protokol most ↔ aplikace: [docs/mcp-protocol.md](../docs/mcp-protocol.md). Testy: v kořeni repa
`npm ci && npm run mcp:install && npm test`.

Automaticky ověřeno: `npm test` (most + falešná aplikace, skutečný proces `index.js`), smoke 20
(aplikace v headless Chromiu ↔ skutečný most) a `npm run e2e` (opravdový Claude Code `claude -p` přes most
a aplikaci; stojí ~0,01 USD s Haiku, potřebuje přihlášený `claude`, v `npm test` není).

### Kontrolní seznam pro ruční ověření (na atlasu nejde)

1. **Claude Code + Chrome (lyricon.samius.cz):** instalace podle návodu výše, v `claude` napsat *„Připoj se
   k Lyriconu“*, v Chromu ✦ Připojit AI → kód. Chrome se poprvé zeptá na přístup k místní síti
   (*Local network access*) – během dotazu dialog ukáže *Čekám na povolení v prohlížeči…*; Povolit →
   *✓ Připojeno: Claude Code*. Zkusit i Blokovat → *Prohlížeč Lyriconu nedovolil spojení…*, pak povolit
   v Nastavení webu a obnovit stránku.
2. Požádat AI o novou píseň, úpravu otevřené písně (✦ u řádků, lišta s Vrátit, jeden krok Zpět) a smazání
   (dialog: Nechat / Smazat, 45 s). Během psaní AI se zápis do otevřené písně odloží do pauzy.
3. F5 → připojí se samo bez kódu. Druhá karta s novým kódem → první ukáže *AI se připojila k jiné kartě*.
   Ukončit `claude` → *AI se odpojila*.
4. **Claude Desktop (macOS, Windows):** config podle návodu (na Macu případně plná cesta k `node`),
   restart, stejné kroky 1–3; dialog má ukázat *Připojeno: Claude Desktop*.
5. **Firefox:** stejné kroky 1–3 (Firefox se na místní síť neptá).
6. **Safari:** ✦ Připojit AI ukáže, že Safari zatím nepodporujeme (bez pole kódu).
7. **Edge:** jako Chrome.
8. Po zveřejnění repa: instalace přes `npx -y lyricon-mcp`.
