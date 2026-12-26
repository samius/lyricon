# Nasazení lyricon (statický web)

Testovací verze: **https://lyricon.samius.cz**, statický nginx z kořene domény (kap. 3). Ostrá verze:
**https://app.lyricon.cz** na Cloudflare Pages (kap. 5); `lyricon.cz` je samostatná úvodní stránka
(jiný projekt). Aplikace nemá server,
databázi ani sestavení: na web se jen zkopírují soubory. HTTPS je nutné pro service worker
(offline) a instalaci PWA; bez něj aplikace funguje, jen ne offline.

## 1. Co patří na web

Přesně tyhle soubory (seznam dává `node tools/webfiles.js`, stejný seznam má `sw.js` v cache):

- `app.css`
- `icons/apple-touch-icon.png`
- `icons/icon-192.png`
- `icons/icon-512.png`
- `icons/icon.svg`
- `icons/maskable-512.png`
- `index.html`
- `manifest.webmanifest`
- `src/actions.js`
- `src/aiconnect.js`
- `src/aiui.js`
- `src/app.js`
- `src/auth.js`
- `src/backup.js`
- `src/canon.js`
- `src/codec.js`
- `src/demo.js`
- `src/dom.js`
- `src/gh.js`
- `src/ghui.js`
- `src/history.js`
- `src/importer.js`
- `src/migrate.js`
- `src/model.js`
- `src/ops.js`
- `src/paste.js`
- `src/persist.js`
- `src/pwa.js`
- `src/store.js`
- `src/sync.js`
- `src/tags.js`
- `src/text.js`
- `src/util.js`
- `src/validate.js`
- `sw.js`

Struktura složek zůstává (`src/`, `icons/`), všechny cesty v aplikaci jsou relativní, takže funguje
z kořene domény i z podadresáře.

**Na web nepatří:** `test/`, `tools/`, `docs/`, `node_modules/`, `smoke-out/`, `dist/` (sama
o sobě), `package.json`, `package-lock.json`, `jsconfig.json`, `mcp/` (most lyricon-mcp se instaluje u uživatele,
viz [mcp/README.md](mcp/README.md)), `src/global.d.ts` (jen typy pro
kontrolu), `icons/maskable.svg` (jen zdroj PNG), `README.md`, `DEPLOY.md`, `.git*`, `.lyricon-dist` (značka dist). Nic z toho
aplikace nenačítá.

## 2. Výroba složky pro web

```sh
npm run dist          # = node tools/dist.js → dist/ (bez npm install, jen Node.js 22)
node tools/dist.js /cesta/vystup   # jiná, vlastní výstupní složka (smaže ji a vytvoří znovu)
```

`dist/` obsahuje přesně soubory z kap. 1 a značku `.lyricon-dist` (na web nepatří, viz níže). Příkaz
odmítne pokračovat, když `sw.js` neodpovídá obsahu aplikace (pak `npm run sw` a commit) – nasazená
verze by jinak zůstala uživatelům ve staré cache. `dist/` je v `.gitignore`.

Výstupní složku příkaz **celou smaže** a vytvoří znovu. Proto odmítne kořen disku, repo a složky nad
ním a neprázdnou složku, ve které není značka `.lyricon-dist` ani jen soubory aplikace – v takovém
případě nic nesmaže. Výstup nedávej přímo do složky webu na serveru; vyrob ho lokálně a nahraj.

Nahrání na server, například:

```sh
rsync -av --delete --exclude=.lyricon-dist dist/ uzivatel@server:/var/www/lyricon/
```

`--delete` odstraní v cílové složce soubory, které v nové verzi nejsou. Cílem musí být **výslovně
složka tohoto webu** (`/var/www/lyricon/`, totéž co `root` v nginx níže), nikdy nadřazená složka
(`/var/www/`) – `--delete` by smazal ostatní weby. Lomítko na konci `dist/` znamená „obsah složky“.
Návrat ke starší verzi = nasadit její `dist/` (jiný `sw.js` → prohlížeče si cache vymění samy).

## 3. nginx

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name lyricon.samius.cz;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    listen [::]:443 ssl;
    http2 on;                      # nginx < 1.25.1: "listen 443 ssl http2;"
    server_name lyricon.samius.cz;

    ssl_certificate     /etc/letsencrypt/live/lyricon.samius.cz/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/lyricon.samius.cz/privkey.pem;

    root  /var/www/lyricon;
    index index.html;
    # Texty v JS a CSS jsou česky (UTF-8).
    charset utf-8;
    charset_types text/css application/javascript text/javascript application/manifest+json image/svg+xml;

    # Všechno se revaliduje (ETag, malé soubory): nová verze se projeví hned, sw.js nikdy
    # nezůstane v HTTP cache. Offline zajišťuje service worker, ne HTTP cache.
    add_header Cache-Control "no-cache" always;
    # CSP je v <meta> v index.html; frame-ancestors jde jen hlavičkou.
    add_header Content-Security-Policy "frame-ancestors 'none'" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "no-referrer" always;
    add_header Strict-Transport-Security "max-age=31536000" always;

    location / {
        try_files $uri $uri/ =404;
    }

    # Manifest se správným MIME (mime.types ho často nezná). Prázdné "types" = platí default_type.
    location = /manifest.webmanifest {
        types { }
        default_type application/manifest+json;
    }

    gzip on;
    gzip_types text/css application/javascript text/javascript application/manifest+json image/svg+xml;
}
```

Poznámky:

- Žádné přesměrování „všeho na index.html“ není potřeba: stav písně je za `#`, ten na server nejde.
- `add_header` v `server` platí jen pro `location`, které vlastní `add_header` nemají – proto jsou
  všechny hlavičky v `server` a `location` žádné nepřidávají.
- Aplikace z jiného podadresáře (např. `/lyricon/`) funguje stejně, jen `location = /lyricon/manifest.webmanifest`.
- Kontrola po nasazení:
  `curl -sI https://lyricon.samius.cz/manifest.webmanifest` → `content-type: application/manifest+json`;
  `curl -sI https://lyricon.samius.cz/sw.js` → `text/javascript` nebo `application/javascript`, `cache-control: no-cache`.

## 4. Co je ověřené automaticky a co ručně

**Automaticky** (atlas, Node 22 + headless Chromium, `npm run lint`, `npm test`, `nice -n 19 npm run smoke`):

- seznam souborů pro web = soubory, na které odkazuje `index.html`, manifest a `pwa.js`; `sw.js` má
  aktuální seznam a verzi; manifest (česky, `start_url` a `scope` „./“, ikony a jejich rozměry);
- service worker v testu (instalace uloží jen seznam, aktivace smaže staré cache `lyricon-*`, fetch nic
  nepřidá do cache, stránka s fragmentem = `index.html` z cache);
- `npm run dist` vyrobí přesně seznam; vyrobený `dist/` běží z `file://` (bez SW) i přes
  `http://127.0.0.1/sub/dir/` (podadresář) se service workerem: cache = přesně soubory, **offline**
  (prohlížeč offline a server vypnutý) reload, úpravy, varianta, nový odkaz, nová karta; data písní nikdy v cache;
  Chromium přes CDP hlásí manifest bez chyb a aplikaci jako instalovatelnou (`Page.getInstallabilityErrors`);
- celý smoke ze zadání (mapování scénářů v README, kap. Testy).
- nginx 1.28 s konfigurací výše byl na atlasu jednorázově vyzkoušený bez TLS (stejný `server` blok
  na `127.0.0.1`, obsah z `npm run dist`): `nginx -t` v pořádku, `manifest.webmanifest` jako
  `application/manifest+json`, JS a CSS s `charset=utf-8`, `Cache-Control: no-cache` u všeho, gzip,
  404 pro soubory mimo seznam (`package.json`); v headless Chromiu service worker, offline reload a
  `Page.getInstallabilityErrors` bez chyb. Část s TLS (certifikát, HTTP → HTTPS) ověřená není.

**Ručně v prohlížeči** (headless to neumí nebo na atlasu není):

1. https://lyricon.samius.cz se načte bez chyb v konzoli; DevTools → Application: Manifest bez chyb,
   Service worker *activated*, Cache Storage jen `lyricon-<verze>`.
2. Instalace: Chrome/Edge na počítači, Android (Chrome), iPhone (Safari → Přidat na plochu); ikona a název
   „lyricon“, spuštění z ikony bez adresního řádku otevře poslední píseň.
3. Offline na skutečném zařízení: po prvním načtení režim letadlo → spustit z ikony, upravit píseň,
   Sdílet → Kopírovat odkaz.
4. Firefox a Safari (i z `file://`): psaní, odkaz tam a zpět, soubor `.lyricon`.
5. Skutečná schránka a systémové Sdílet na telefonu.
6. Přenos odkazu mezi dvěma zařízeními (web ↔ `file://` instalace přes Vložit odkaz nebo soubor).
7. Aktualizace: po dalším nasazení (jiný `sw.js`) se nová verze projeví po druhém načtení stránky.
8. v1.1 záloha: ☁ Úložiště a záloha → Stáhnout zálohu knihovny, smazat data webu (DevTools → Application →
   Clear site data), Obnovit ze zálohy → všechny písně zpět. Totéž na telefonu (stažení a výběr souboru).
9. v1.1 trvalé úložiště: v dialogu řádek *Trvalé úložiště prohlížeče* v Chrome, Firefoxu (po první úpravě
   se může zeptat dialogem) a Safari; na `file://` se řádek nezobrazuje.
10. v1.1 GitHub, token jen pro čtení: fine-grained token s *Contents: Read-only* k repu, kde už je
    `lyricon/README.md` → připojení projde (GitHub hlásí práva uživatele, ne tokenu); po úpravě písně
    a Synchronizovat teď musí přijít „Token nemá právo zapisovat.“ s Vyměnit token a nic se neztratí.
    U repa bez README musí hláška přijít už při připojení.
11. v1.1 GitHub a automatická synchronizace (kontrolní seznam 10.3, A1–A12; na https://lyricon.samius.cz
    nebo app.lyricon.cz se skutečným GitHubem, vlastním soukromým repem a fine-grained tokenem):
    - **A1** repo a token podle návodu v aplikaci (Only select repositories, Contents: Read and write) –
      návod sedí s tím, co GitHub ukazuje.
    - **A2** Připojit GitHub na webu: písně se odešlou, v repu `lyricon/README.md` a `lyricon/songs/*.lyricon`,
      v hlavičce „Uloženo ☁✓“; úprava → „Uloženo ☁“ → do ~15 s commit „lyricon: <název>“ a zase „Uloženo ☁✓“.
    - **A3** druhé zařízení (telefon / nainstalovaná PWA): po připojení stejného repa všechny písně; úprava na
      jednom se na druhém objeví nejpozději za 2 min nebo hned po návratu do karty, otevřená píseň se
      přenačte s lištou „Píseň byla aktualizována z jiného zařízení.“
    - **A4** souběh: obě zařízení offline, upravit stejnou píseň, obě online → nic se neztratí, na jednom
      vznikne „… (souběžná úprava D. M.)“ s lištou.
    - **A5** smazání: smazat píseň → „smazána i z GitHubu“, soubor z repa zmizí, na druhém zařízení lišta
      „… byla smazána na jiném zařízení“; v historii repa zůstane.
    - **A6** smazat data webu (Clear site data) → po novém připojení tokenu se všechno stáhne z repa.
    - **A7** token jen pro čtení / zrušený token / token k jinému repu: srozumitelná hláška s Vyměnit token,
      v hlavičce „⚠ GitHub neukládá“, lišta jen jednou, písně zůstanou v zařízení.
    - **A8** veřejné repo: při připojení varování.
    - **A9** Odpojit a zapomenout token (nechat / smazat písně): token pryč z `localStorage`, písně v repu zůstanou.
    - **A10** Firefox a Safari (i z `file://` ve Firefoxu): připojení, automatika, ukazatel; Firefox se na trvalé
      úložiště zeptá dialogem jen při stažení zálohy nebo připojení GitHubu, ne při psaní.
    - **A11** záloha knihovny s připojeným GitHubem: stažení a obnovení, kopie „ze zálohy“ se odešle do repa.
    - **A12** token jen pro čtení u repa, kde už je `lyricon/README.md`: připojení projde, po úpravě
      a Synchronizovat teď „Token nemá právo zapisovat.“; u repa bez README hláška už při připojení (viz bod 10).
    - TXT: v Pokročilých zapnout *Ukládat vedle písně i čitelný TXT* → po další úpravě `lyricon/txt/<id>.txt`.

## 5. Cloudflare Pages (app.lyricon.cz)

Ostrá verze běží na **Cloudflare Pages**, projekt např. `lyricon-app`, vlastní doména `app.lyricon.cz`.
Obsah je stejný jako pro nginx (kap. 1), navíc soubor `_headers` s hlavičkami (Pages nemá konfiguraci
serveru).

**Nasazení = merge do `main`** v repu na GitHubu: workflow `.github/workflows/deploy.yml` pustí
`npm run lint`, `npm test` a kontrolu aktuálnosti `sw.js`, pak `npm run dist:cloudflare` a
`wrangler pages deploy dist` do projektu `lyricon-app` (app.lyricon.cz) a složku `landing/` do projektu
`lyricon-landing` (lyricon.cz). Pull requesty se jen testují, nic se nenasazuje. Secrets v repu:
`CLOUDFLARE_API_TOKEN` (Account → Cloudflare Pages → Edit) a `CLOUDFLARE_ACCOUNT_ID`; job `deploy`
běží v prostředí `production`. Testy mostu (`mcp/test/`) potřebují jeho závislosti, workflow proto
pouští i `npm run mcp:install`.

Ruční nasazení (náhradní cesta, např. když Actions nejdou):

```sh
npm run dist:cloudflare    # = node tools/dist.js --cloudflare → dist/: soubory z kap. 1 + _headers
npx wrangler@4 login       # jednou (wrangler není v package.json, jen přes npx)
npx wrangler@4 pages deploy dist --project-name lyricon-app --branch main
```

- `dist:cloudflare` nedává do výstupu značku `.lyricon-dist` (Pages nahrává i tečkové soubory) a přidá
  `_headers` z `cloudflare/_headers` (jediný zdroj pravdy, ruční i automatické nasazení berou ten).
  Běžné `npm run dist` (nginx) se nemění.
- Vlastní doména: Pages projekt → Custom domains → `app.lyricon.cz` (Cloudflare přidá CNAME do zóny).
- Návrat ke starší verzi: Pages → Deployments → *Rollback*, nebo nasadit její `dist/` znovu.

### 5.1 Hlavičky (`_headers`)

Stejné hodnoty jako nginx v kap. 3; test `test/webfiles.test.js` hlídá shodu s nginx i s CSP v `index.html`.

| Hlavička | Hodnota | Proč |
|---|---|---|
| `Cache-Control` | `no-cache` (vše) | nová verze hned, `sw.js`, `index.html` a manifest nikdy z HTTP cache; offline řeší service worker |
| `Content-Security-Policy` | celá CSP z `<meta>` v `index.html` + `frame-ancestors 'none'` | `frame-ancestors` jde jen hlavičkou; `<meta>` zůstává kvůli `file://` (obě platí naráz, výsledek je průnik) |
| `X-Content-Type-Options` | `nosniff` | |
| `Referrer-Policy` | `no-referrer` | rymovac.cz ani jiné weby nedostanou adresu aplikace |
| `Strict-Transport-Security` | `max-age=31536000` | bez `includeSubDomains` (zóna má i jiné weby) |
| `Content-Type` (jen `/manifest.webmanifest`) | `application/manifest+json` | Pages to obvykle pozná samo, pojistka |

`Permissions-Policy` záměrně ne: nginx ji nemá a aplikace žádné citlivé API nepoužívá; hlavička by navíc
mohla omylem zakázat přístup k místní síti, který potřebuje připojení AI (`ws://127.0.0.1`).

**Po změně CSP v `index.html`** (např. nová adresa v `connect-src`) uprav i `cloudflare/_headers`,
jinak `npm test` selže.

### 5.2 Nastavení zóny lyricon.cz

Vypnout všechno, co do stránek vkládá skripty nebo cookies (CSP by je stejně zablokovala, ale rozbily by
stránku nebo přidaly chyby do konzole): **Web Analytics** (u Pages projektu i v zóně), **Rocket Loader**,
**Email Address Obfuscation**, **Zaraz**, **Bot Fight Mode** / JS challenge. Auto Minify ani Early Hints
nejsou potřeba. SSL/TLS režim *Full (strict)*, *Always Use HTTPS* zapnuto.

### 5.3 Zvláštnosti Pages

- Pages přesměruje `/index.html` na `/` (308). Aplikaci to nevadí: odkazy na píseň mají stav za `#`
  (prohlížeč ho přenese) a service worker pro stránku vrací z cache `./`.
- `_headers` platí jen pro statické soubory, ne pro odpovědi Pages Functions (kap. 6).
- Kontrola po nasazení:
  `curl -sI https://app.lyricon.cz/` → `content-security-policy: … frame-ancestors 'none'`, `cache-control: no-cache`;
  `curl -sI https://app.lyricon.cz/manifest.webmanifest` → `content-type: application/manifest+json`;
  `curl -sI https://app.lyricon.cz/sw.js` → `cache-control: no-cache`;
  `curl -sI https://app.lyricon.cz/package.json` → 404. Pak ruční kontrola z kap. 4 na `app.lyricon.cz`.
- Most lyricon-mcp pouští bez voleb `https://app.lyricon.cz` a `https://lyricon.samius.cz`
  (`mcp/bridge.js` `DEFAULT_ORIGINS`); `https://lyricon.cz` (úvodní stránka) ne.

## 6. Přihlášení přes GitHub App – plán pro kroky 5–7 (rozhodnutí PM, vratné)

Výměnu kódu za token (Worker z plánu v1.1, kap. 2 a 8) obsluhuje **stejný původ jako aplikace**:
`https://app.lyricon.cz/auth/*`, ne `auth.lyricon.cz`.

- **CSP se nemění:** `connect-src 'self' https://api.github.com` (+ `ws://127.0.0.1:47815–47819` pro AI).
  Žádný CORS (stejný původ). Worker přesto kontroluje hlavičku `Origin` = `https://app.lyricon.cz`
  (obrana proti CSRF), na `GET` a jiné metody než `POST` odpovídá 405.
- **Jak:** doporučeno **Pages Functions** ve stejném projektu (`functions/auth/[[path]].js`, nahraje
  je `wrangler pages deploy` ze složky `functions/` v kořeni repa; `_routes.json` s `"include": ["/auth/*"]`,
  aby se statika obsluhovala bez Functions). Tajemství: `npx wrangler@4 pages secret put GITHUB_CLIENT_SECRET
  --project-name lyricon-app`. Varianta: samostatný Worker s *route* `app.lyricon.cz/auth/*` v zóně
  (Custom Domain Workeru na hostname Pages nejde, route ano) – ověřit při kroku 5, že má route přednost
  před Pages.
- Odpovědi `/auth/*` si hlavičky nastavují samy (`_headers` na ně neplatí): `Cache-Control: no-store`,
  `Content-Type: application/json`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`.
  Logy vypnuté (u Workeru `[observability] enabled = false`; u Pages Functions nic neukládat do logu).
  Omezení počtu požadavků podle plánu v1.1 (Rate Limiting binding – ověřit dostupnost v Pages Functions,
  jinak Worker s route).
- **Registrace GitHub App** (plán v1.1 kap. 14 s novými adresami):

  | Pole | Hodnota |
  |---|---|
  | Homepage URL | `https://lyricon.cz` (úvodní stránka) |
  | Callback URL | `https://app.lyricon.cz/` (jediná, wildcard matching vypnuté) |
  | Setup URL | `https://app.lyricon.cz/?gh=installed` |

  Ostatní pole beze změny. Konfigurace pro `dist` (veřejné hodnoty) bude `deploy/app.lyricon.cz.json`
  s adresou výměny tokenu `/auth/` (relativně, stejný původ).
- `redirect_uri` = `location.origin + location.pathname` kořene aplikace = `https://app.lyricon.cz/`.
- Self-hosting: stejně – Functions nebo Worker na vlastní doméně pod `/auth/*`; aplikace na nginx bez
  přihlášení (jen vlastní token) funguje dál beze změny.
