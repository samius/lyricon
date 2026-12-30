# Nasazení Lyricon (statický web)

Ostrá verze: **https://app.lyricon.cz** na Cloudflare Pages (kap. 5); `lyricon.cz` je samostatná
úvodní stránka (jiný projekt). Vlastní instalace na statickém nginx: kap. 3. Aplikace nemá server,
databázi ani sestavení: na web se jen zkopírují soubory. HTTPS je nutné pro service worker
(offline) a instalaci PWA; bez něj aplikace funguje, jen ne offline.

## 1. Co patří na web

Přesně tyhle soubory (seznam dává `node tools/webfiles.js`, stejný seznam má `sw.js` v cache – kromě
`og-image.png`, náhledu pro sdílení, který stahují jen crawlery):

- `app.css`
- `config.js`
- `favicon.ico`
- `icons/apple-touch-icon.png`
- `icons/brand/logo-h.webp`
- `icons/icon-192.png`
- `icons/icon-512.png`
- `icons/maskable-192.png`
- `icons/maskable-512.png`
- `index.html`
- `manifest.webmanifest`
- `og-image.png`
- `robots.txt`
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
kontrolu), `landing/` (úvodní stránka lyricon.cz, nasazuje se zvlášť, kap. 5), `README.md`, `DEPLOY.md`, `.git*`, `.lyricon-dist` (značka dist),
`functions/` a `server/` (přihlašovací služba – Pages Functions, kap. 6; nasazují se jako kód, ne jako
soubory webu), `cloudflare/` (šablony `_headers` a `_routes.json`, do výstupu je dá jen `dist:cloudflare`).
Nic z toho aplikace nenačítá.

Ikony, logo a og:image jsou hotové exporty z `tools/icons.js` (`npm run icons -- <složka s originály loga>`).
Originály loga v repu nejsou; skript se pouští jen po změně loga nebo kompozice ikon.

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

Pro vlastní instalaci na vlastní doméně (v příkladu `zpevnik.example.cz`).

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name zpevnik.example.cz;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    listen [::]:443 ssl;
    http2 on;                      # nginx < 1.25.1: "listen 443 ssl http2;"
    server_name zpevnik.example.cz;

    ssl_certificate     /etc/letsencrypt/live/zpevnik.example.cz/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/zpevnik.example.cz/privkey.pem;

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
  `curl -sI https://zpevnik.example.cz/manifest.webmanifest` → `content-type: application/manifest+json`;
  `curl -sI https://zpevnik.example.cz/sw.js` → `text/javascript` nebo `application/javascript`, `cache-control: no-cache`.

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
- celý smoke ze zadání (mapování scénářů v README, kap. Testy);
- přihlášení přes GitHub App (kap. 6): služba `server/github-auth.mjs` v unit testech (Origin, PKCE,
  chyby GitHubu, nic z tajemství v odpovědi) a celý tok ve smoke 23 proti falešnému GitHubu a skutečné
  Function na vlastním http serveru. Skutečný GitHub a `wrangler pages deploy` ověřené nejsou (kap. 6.5).
- nginx 1.28 s konfigurací výše byl na atlasu jednorázově vyzkoušený bez TLS (stejný `server` blok
  na `127.0.0.1`, obsah z `npm run dist`): `nginx -t` v pořádku, `manifest.webmanifest` jako
  `application/manifest+json`, JS a CSS s `charset=utf-8`, `Cache-Control: no-cache` u všeho, gzip,
  404 pro soubory mimo seznam (`package.json`); v headless Chromiu service worker, offline reload a
  `Page.getInstallabilityErrors` bez chyb. Část s TLS (certifikát, HTTP → HTTPS) ověřená není.

**Ručně v prohlížeči** (headless to neumí nebo na atlasu není):

1. https://app.lyricon.cz (nebo vlastní instalace) se načte bez chyb v konzoli; DevTools → Application: Manifest bez chyb,
   Service worker *activated*, Cache Storage jen `lyricon-<verze>`.
2. Instalace: Chrome/Edge na počítači, Android (Chrome), iPhone (Safari → Přidat na plochu); ikona a název
   „Lyricon“, spuštění z ikony bez adresního řádku otevře poslední píseň.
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
11. v1.1 GitHub a automatická synchronizace (kontrolní seznam 10.3, A1–A12; na app.lyricon.cz se skutečným GitHubem,
    vlastním soukromým repem a fine-grained tokenem):
    - **A1** repo a token podle návodu v aplikaci (Only select repositories, Contents: Read and write) –
      návod sedí s tím, co GitHub ukazuje.
    - **A2** Připojit GitHub na webu: písně se odešlou, v repu `lyricon/README.md` a `lyricon/songs/*.lyricon`,
      v hlavičce „Uloženo ☁✓“; úprava → „Uloženo ☁“ → do ~15 s commit „lyricon: <název>“ a zase „Uloženo ☁✓“.
    - **A3** druhé zařízení (telefon / nainstalovaná PWA): po připojení stejného repa všechny písně; úprava na
      jednom se na druhém objeví nejpozději za 2 min nebo hned po návratu do karty, otevřená píseň se
      přenačte s lištou „Píseň byla aktualizována z jiného zařízení.“
    - **A4** souběh: obě zařízení offline, v téže písni přepsat text stejného řádku, obě online → nic se
      neztratí, na jednom vznikne „… (souběžná úprava D. M.)“ s lištou. Když na obou jen přidáš nový řádek,
      píseň se sloučí (oba řádky, žádná kopie, lišta „Píseň byla sloučena…“ / „Sloučeno: 1 píseň.“).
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
npm run dist:cloudflare    # = node tools/dist.js --cloudflare → dist/: soubory z kap. 1 + _headers + _routes.json
npx wrangler@4.177.0 login # jednou (wrangler není v package.json, jen přes npx v pevné verzi jako workflow)
npx wrangler@4.177.0 pages deploy dist --project-name lyricon-app --branch main   # z kořene repa!
```

- `dist:cloudflare` nedává do výstupu značku `.lyricon-dist` (Pages nahrává i tečkové soubory) a přidá
  `_headers` a `_routes.json` z `cloudflare/` (jediný zdroj pravdy, ruční i automatické nasazení berou ten).
  Běžné `npm run dist` (nginx) se nemění.
- **Pouštět z kořene repa:** `wrangler pages deploy` sestaví Pages Functions (přihlášení, kap. 6) ze
  složky `functions/` v aktuální složce, ne z `dist/`. Spuštěný jinde nasadí aplikaci bez `/auth/*`.
  Úvodní stránku workflow proto nasazuje *ze složky* `landing/`, aby k ní Functions nepřibalil.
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

Kontrola po nasazení (kontakt na úvodní stránce a v Zásadách musí zůstat čitelný i bez JavaScriptu; zapnutá
Email Address Obfuscation by mailto nahradila odkazem na `/cdn-cgi/l/email-protection`):
`curl -s https://lyricon.cz/soukromi | grep -c cdn-cgi/l/email-protection` → `0` a
`curl -s https://lyricon.cz/ | grep -c cdn-cgi/l/email-protection` → `0`; stránka přitom musí obsahovat
`href="mailto:` (jinak curl nedostal naši stránku, ale třeba challenge Cloudflare). Totéž kontroluje poslední
krok workflow `deploy`: selže (`::error::`), jen když stránku načte, má v ní kontakt (`href="mailto:` nebo
jeho náhradu) a výskyt `cdn-cgi/l/email-protection` je nenulový. Když se stránka nenačte (třeba 403 od
challenge) nebo v ní kontakt vůbec není, jen vypíše `::warning::` a nasazení neshodí – pak kontakt ověř
ručně příkazy výše.

### 5.3 Zvláštnosti Pages

- Pages přesměruje `/index.html` na `/` (308). Aplikaci to nevadí: odkazy na píseň mají stav za `#`
  (prohlížeč ho přenese) a service worker pro stránku vrací z cache `./`.
- `_headers` platí jen pro statické soubory, ne pro odpovědi Pages Functions (kap. 6).
- Kontrola po nasazení:
  `curl -sI https://app.lyricon.cz/` → `content-security-policy: … frame-ancestors 'none'`, `cache-control: no-cache`;
  `curl -sI https://app.lyricon.cz/manifest.webmanifest` → `content-type: application/manifest+json`;
  `curl -sI https://app.lyricon.cz/sw.js` → `cache-control: no-cache`;
  `curl -sI https://app.lyricon.cz/package.json` → 404. Pak ruční kontrola z kap. 4 na `app.lyricon.cz`.
- Most lyricon-mcp pouští bez voleb `https://app.lyricon.cz`
  (`mcp/bridge.js` `DEFAULT_ORIGINS`); `https://lyricon.cz` (úvodní stránka) ne.

## 6. Přihlášení přes GitHub App (app.lyricon.cz)

Na `https://app.lyricon.cz` se GitHub připojuje tlačítkem **Přihlásit přes GitHub** (GitHub App,
uživatelské tokeny s vypršením). Vlastní token zůstává jako záloha pod *Pokročilé: vlastní token* a je
jediná možnost na `file://` a ve vlastních instalacích bez přihlašovací služby.

### 6.1 Jak to funguje

Výměnu kódu za token obsluhuje **Pages Function na stejném původu** (`/auth/github/*`, soubor
`functions/auth/github/[[path]].js`, logika v `server/github-auth.mjs`). Client secret zná jen ona.
`_routes.json` posílá do Functions jen `/auth/*`, statika jde mimo ně. CSP se nemění (`connect-src 'self'`
pokrývá `/auth/*`, žádný CORS).

1. Aplikace vytvoří `state` a PKCE `code_verifier` (32 náhodných bajtů), uloží je do sessionStorage
   (`lyricon:gh-login`, s adresou otevřené písně) a přejde na
   `github.com/login/oauth/authorize?client_id&redirect_uri=<původ>/auth/github/callback&state&code_challenge&code_challenge_method=S256`.
2. GitHub se vrátí na **callback (GET, Function)**. Ta kód **nemění** (verifier má jen prohlížeč), jen
   odpoví `303` na `<původ>/#gh-code=…&gh-state=…` (zrušení `#gh-error=denied`, jiná chyba
   `#gh-error=failed`). Fragment se neposílá na server ani v `Referer`.
3. Aplikace hned při startu `history.replaceState` vrátí adresu písně (kód zmizí z adresy i historie),
   ověří `state` (přesná shoda, nejvýš 10 min, jen karta, která přihlášení začala) a pošle
   `POST /auth/github/token {client_id, code, code_verifier}`. Function přidá secret a `redirect_uri`
   a zavolá `github.com/login/oauth/access_token`. Token jde jen v těle odpovědi, nikdy v URL.
4. Tokeny jsou jen v localStorage `lyricon:gh-auth` (čte ho jen `src/auth.js`). 5 minut před vypršením
   (a po 401) aplikace token obnoví přes `POST /auth/github/refresh {client_id, refresh_token}` pod zámkem
   `navigator.locks` (refresh token je jednorázový, karty se nesmí předbíhat). Odmítnutá obnova =
   „Přihlášení k GitHubu vypršelo.“ s *Přihlásit znovu* (písně se dál ukládají v zařízení).
5. Bez instalace aplikace jde aplikace jednou sama na `github.com/apps/<slug>/installations/new`; GitHub se
   vrátí přes Setup URL `?gh=installed` a aplikace načte repa (výběr, když jich je víc).

Function kontroluje `Origin` (jen vlastní původ, případně `ALLOWED_ORIGINS`), přijímá jen `POST` JSON do
4 096 bajtů, nic neloguje, žádné cookies; odpovědi mají `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`,
`Referrer-Policy: no-referrer` (`_headers` na Functions neplatí). Volitelně omezí počet požadavků přes
Rate Limiting binding `AUTH_RATE_LIMIT` (bez něj nic neomezuje; nastavení je na Cloudflare, ne v repu).

### 6.2 Registrace GitHub App (hotovo, skutečné hodnoty)

| Pole | Hodnota |
|---|---|
| Název | **Lyricon (lyricon.cz)** (v `config.js` jako `appName`; aplikace ho ukazuje v „jak přístup zrušit“) |
| Slug | **`lyricon-lyricon-cz`** (`github.com/apps/lyricon-lyricon-cz`; mění se při přejmenování App – pak upravit `config.js`) |
| Client ID | **`Iv23lidGZ0biYMlJsvVW`** (veřejné; jediné místo v kódu je `config.js`) |
| Homepage URL | `https://lyricon.cz` |
| Callback URL | **`https://app.lyricon.cz/auth/github/callback`** (jediná, wildcard matching vypnuté) |
| Expire user authorization tokens | ✔ zapnuto |
| Request user authorization (OAuth) during installation | ✘ vypnuto |
| Enable Device Flow | ✘ vypnuto |
| Setup URL | **`https://app.lyricon.cz/?gh=installed`** |
| Redirect on update | ✔ zapnuto |
| Webhook → Active | ✘ vypnuto (žádná URL ani secret) |
| Repository permissions | **Contents: Read and write**, **Metadata: Read-only**; vše ostatní *No access* |
| Organization / Account permissions | vše *No access* |
| Subscribe to events | nic |
| Where can this GitHub App be installed? | **Any account** |

App ID ani private key nepotřebujeme (private key negenerovat).

**Přejmenování GitHub App** (poučení z PR #4): GitHub z nového názvu odvodí i nový slug (malá písmena,
číslice, pomlčky; z „Lyricon (lyricon.cz)“ vznikl `lyricon-lyricon-cz`, starý `lyriconcz` přestal platit)
a starý odkaz `github.com/apps/<starý-slug>/installations/new` vrací 404 – instalace i obnova přístupu
z aplikace se rozbijí. **Client ID** (ani App ID, callback a secret) **se nemění.** Po přejmenování:

1. v `config.js` přepiš `appSlug` (slug je vidět v adrese `github.com/settings/apps/<slug>`) a `appName`
   (přesný název, texty „jak přístup zrušit“); jinde v repu natvrdo nejsou;
2. uprav tabulku výše a ruční kontrolu B7 (`npm test` hlídá, že slug odpovídá názvu a že tabulka i B7
   souhlasí s `config.js` – `test/app-slug.test.js`);
3. `npm run check:app` – zkusí `github.com/apps/<appSlug>` na skutečném GitHubu (200 a název = `appName`),
   jinak skončí chybou „slug GitHub App neexistuje – App byla přejmenována? oprav appSlug v config.js“.
   Potřebuje síť, proto není v `npm test` ani v CI;
4. `npm run sw`, commitni a nasaď. Hned po nasazení na `app.lyricon.cz` vyzkoušej odkaz *Upravit přístup
   na GitHubu* (nesmí vrátit 404).

`npm run check:app` spusť i před každým ručním nasazením a po jakékoli změně App na GitHubu.

### 6.3 Cloudflare: secret a nasazení

- **Client secret** (*Generate a new client secret* v nastavení aplikace) patří **jen** do Pages secret
  projektu `lyricon-app`, prostředí *Production*, nikdy do repa, chatu ani logu:

  ```sh
  npx wrangler@4.177.0 pages secret put GITHUB_CLIENT_SECRET --project-name lyricon-app
  ```

  (nebo Pages → lyricon-app → Settings → Variables and Secrets → *Encrypt*). Bez secretu služba odpovídá
  `500 {"error":"config"}` a aplikace ukáže „Přihlášení přes GitHub teď nefunguje…“ s odkazem na vlastní token.
- **Client ID (povinné):** proměnná `GITHUB_CLIENT_ID` = `Iv23lidGZ0biYMlJsvVW` (stejné jako v `config.js`,
  není tajné, stačí obyčejná proměnná, ne secret). Function pak odmítne požadavek s jiným Client ID (`400 {"error":"config"}`),
  takže secret aplikace nejde použít pro cizí Client ID. Bez ní by služba přijala jakékoli Client ID.
  Nastavení: Pages → lyricon-app → Settings → Variables and Secrets → *Add* → typ *Text*, prostředí
  *Production*, název `GITHUB_CLIENT_ID`. Po změně proměnných nasadit znovu (platí až pro nové nasazení).
- Volitelná proměnná: `ALLOWED_ORIGINS` (další původy oddělené čárkou, jinak jen vlastní).
- **Logy:** pro projekt `lyricon-app` **nezapínat Logpush ani Workers Logs** (ani *Real-time logs* na
  delší dobu). Callback `/auth/github/callback?code=…&state=…` nese v URL jednorázový kód z GitHubu
  a log požadavků by ho uložil. Služba sama nic neloguje (žádné `console.*`).
- Nasazení: jako kap. 5 (workflow po merge do `main`, nebo ručně z kořene repa). Function nemá závislosti,
  wrangler ji sestaví sám.
- Kontrola po nasazení:
  `curl -s -o /dev/null -w '%{http_code}\n' -X POST https://app.lyricon.cz/auth/github/token` → `403` (bez Origin);
  `curl -sI https://app.lyricon.cz/auth/github/nic` → `404` s `cache-control: no-store`;
  `curl -sI 'https://app.lyricon.cz/auth/github/callback?error=access_denied'` → `303`, `location: https://app.lyricon.cz/#gh-error=denied`;
  `curl -sI https://app.lyricon.cz/` → statika bez Functions (hlavičky z `_headers`, kap. 5.3).

### 6.4 Vlastní instalace (self-hosting)

- **Jen vlastní token (nejjednodušší):** v `config.js` nastav `github: null` (nebo nech `origins` bez své
  adresy), `npm run sw`, pak nginx podle kap. 3. Přihlášení se nenabízí, vlastní token funguje.
- **S vlastním přihlášením:** zaregistruj vlastní GitHub App podle tabulky 6.2 s vlastní doménou
  (`https://<tvoje-doména>/auth/github/callback`, Setup URL `https://<tvoje-doména>/?gh=installed`). Do
  `config.js` dej svoje `clientId`, `appSlug` a `origins: ['https://<tvoje-doména>']`, spusť `npm run sw`
  a commitni. Nasaď na Cloudflare Pages podle kap. 5 (z kořene repa, s `functions/`) a nastav vlastní
  secret `GITHUB_CLIENT_SECRET`. Na jiném hostingu stačí obsloužit `/auth/github/*` funkcí
  `handle(request, env)` z `server/github-auth.mjs` (standardní `Request`/`Response`, `fetch`). I tam nastav
  `GITHUB_CLIENT_ID` (kap. 6.3) a nelogovat adresy `/auth/github/callback`.

### 6.5 Ruční kontrola B – skutečný GitHub (po nasazení)

Automatické testy běží proti falešnému GitHubu (`test/auth*.test.js`, `test/login-ui.test.js`, smoke 23).
Proti skutečnému GitHubu na `https://app.lyricon.cz` (Chrome, pak telefon):

- **B1** Prázdný prohlížeč, účet bez instalace: *Přihlásit přes GitHub* → GitHub (autorizace) → aplikace
  sama přejde na instalaci → *Only select repositories* → jedno soukromé repo → zpět v aplikaci „Kam
  ukládat písně?“ nebo rovnou synchronizace → „✓ Přihlášeno jako @…“, v repu `lyricon/README.md` a písně.
- **B2** Adresa po návratu je adresa písně (žádné `code`, `gh-code`), *Zpět* v prohlížeči nevede na
  stránku s kódem; v DevTools → Application → Local Storage je token jen v `lyricon:gh-auth`.
- **B3** Zrušení: *Přihlásit přes GitHub* → na GitHubu *Cancel* → „Přihlášení přes GitHub zrušeno. Nic se
  nezměnilo.“
- **B4** Druhé zařízení (telefon): přihlášení → stejné repo → písně z počítače; úprava se objeví na počítači.
- **B5** Instalace na všechna repa: výběr ukáže varování „lyricon má přístup ke všem tvým repům…“;
  *Upravit přístup na GitHubu* → omezit na jedno → zpět (Redirect on update) → jedno repo.
- **B6** Obnova: v DevTools v `lyricon:gh-auth` přepsat `ae` na čas za 1 minutu → *Synchronizovat teď* →
  projde a `at`/`rt` se změní (v Network jen `POST /auth/github/refresh`, odpověď bez cache).
- **B7** Vypršení: na GitHubu Settings → Applications → *Authorized GitHub Apps* → Lyricon (lyricon.cz) → *Revoke* →
  *Synchronizovat teď* → „Přihlášení k GitHubu vypršelo.“ → *Přihlásit znovu* → „Znovu přihlášeno. Změny
  jsou uložené v GitHubu.“ (bez výběru repa).
- **B8** Odhlášení → „Odhlášeno z GitHubu.“, `lyricon:gh-auth` zmizel, písně zůstaly.
- **B9** Přechod z vlastního tokenu: připojený vlastním tokenem → *Přihlásit přes GitHub* ke stejnému repu
  → „Přihlášeno přes GitHub. Vlastní token je zapomenutý – na GitHubu ho můžeš zrušit.“
- **B10** Bez secretu (jen když se dá vyzkoušet na náhledovém nasazení): „Přihlášení přes GitHub teď
  nefunguje…“, *Pokročilé* otevřené.
- **B11** iPhone: Safari i nainstalovaná PWA (návrat z GitHubu v PWA může skončit v Safari – zapsat, jak se
  chová).

## 7. Google Disk (app.lyricon.cz)

Druhé úložiště vedle GitHubu: **Přihlásit přes Google** uloží písně do složky **Lyricon** na Disku
uživatele. Oprávnění je jen `https://www.googleapis.com/auth/drive.file` – Lyricon vidí jen soubory, které
sám vytvořil (složku Lyricon a písně v ní), účet Google (e-mail, jméno) nezná. Aktivní je vždy jedno
úložiště: GitHub, nebo Google Disk. Na `file://` a ve vlastních instalacích bez OAuth klienta se Google
nenabízí (na `file://` oficiální verze jen věta „Přihlášení přes Google funguje jen na webu app.lyricon.cz.“).

### 7.1 Jak to funguje

- **Přihlášení** (`src/gauth.js`): OAuth 2.0 Authorization Code + PKCE S256, stejný vzor jako GitHub
  (kap. 6.1). Aplikace přejde na `accounts.google.com/o/oauth2/v2/auth` (`scope=drive.file`,
  `access_type=offline`, `prompt=consent`, `state`, `code_challenge`), Google se vrátí na
  **`/auth/google/callback`** (Pages Function `functions/auth/google/[[path]].js`, logika
  `server/google-auth.mjs`), ta kód jen předá `303` na `/#gd-code=…&gd-state=…` a aplikace pošle
  `POST /auth/google/token {client_id, code, code_verifier}`. Function přidá secret a `redirect_uri`
  a zavolá `oauth2.googleapis.com/token`. Obnova: `POST /auth/google/refresh {client_id, refresh_token}`
  5 min před vypršením (access token platí 1 h) a po 401, pod zámkem `lyricon-gauth`. Odpověď služby má
  jen `access_token`, `expires_in`, `refresh_token` a `scope` (jen `drive.file`, nebo `""`, když uživatel
  přístup k souborům na Googlu odškrtl – aplikace pak ukáže „Lyricon nemá přístup k souborům na Disku.“).
  Tokeny jsou jen v localStorage `lyricon:gd-auth` (čte ho jen `src/gauth.js`, hlídá lint); odvolaný
  přístup (`invalid_grant`) = „Přihlášení ke Google Disku vypršelo.“ s *Přihlásit znovu*.
- **Úložiště** (`src/gdrive.js`, rozhraní poskytovatele jako `src/gh.js`): prohlížeč volá přímo
  `https://www.googleapis.com` (jediná nová položka CSP `connect-src`; souhlas na accounts.google.com je
  navigace, výměna kódu jde přes vlastní původ). Složka `Lyricon` v kořeni Disku s
  `appProperties {lyricon: "library"}`, v ní `<id>.lyricon` (stejný formát jako v repu GitHubu). Nové
  zařízení složku najde podle `appProperties` (i přejmenovanou nebo přesunutou; víc složek = nejstarší).
  Smazaná nebo v koši = při synchronizaci nová složka a písně ze zařízení se do ní nahrají (místně se nic
  nemaže). Dvě složky po souběžném prvním připojení dvou zařízení: při startu synchronizace a pak nejvýš
  jednou za hodinu aplikace vypíše složky Lyriconu; píše-li do mladší, přejde na nejstarší a sloučí do ní
  (lišta „Na Google Disku byly dvě složky Lyricon…“). Mladší složka zůstane na Disku beze změny. Smazání písně = soubor do **koše** Disku, nikdy trvale.
- **Podmíněný zápis (CAS) přes Drive API v2.** Drive API v3 podmíněný zápis nemá, proto obsah písní
  a přesun do koše jdou přes **v2 s `If-Match`**: nejdřív `GET /drive/v2/files/<id>?fields=etag,headRevisionId,labels/trashed`
  (verze = `headRevisionId` z posledního výpisu, jinak konflikt), pak `PUT /upload/drive/v2/files/<id>?uploadType=media`
  nebo `PATCH /drive/v2/files/<id>` s `If-Match: <etag z v2>`. Mezitím jiný zápis = `412` = souběh: stejně
  jako u GitHubu se písně sloučí, nebo vznikne kopie „… (souběžná úprava D. M.)“. 412 jen po změně metadat
  (stejná `headRevisionId`) zápis zopakuje bez kopie. Všechno ostatní (výpis, čtení revizí, nové soubory,
  složka) jde přes v3. Etagy v2 a v3 se nemíchají.
  **Co sledovat:** Google může v2 jednou ukončit. Pak v2 vrací 404/410 a zápis skončí chybou „Google Disk
  teď neodpovídá.“ – nic se nepřepíše naslepo (žádný přechod na v3 bez kontroly verze), změny počkají
  v zařízení. Při oznámení o ukončení v2 (Google Workspace Updates, stránka Drive API v2) je potřeba přejít
  na jiný mechanismus CAS. Testy (`test/gdrive.test.js`, smoke 30) to hlídají proti falešnému API
  (`test/fake-google.js`), skutečné chování ověřuje ruční kontrola C (kap. 7.4).

### 7.2 OAuth klient na Google Cloud

| Pole | Hodnota |
|---|---|
| Typ | OAuth client ID → **Web application** |
| Client ID | **`132446915842-6nclae9a6b3tk3qdm2kb23a0ehanaq3n.apps.googleusercontent.com`** (veřejné; jediné místo v kódu je `config.js` → `google.clientId`) |
| Authorized JavaScript origins | `https://app.lyricon.cz` (nepovinné – aplikace Google nevolá z JS kvůli přihlášení) |
| Authorized redirect URIs | **`https://app.lyricon.cz/auth/google/callback`** (jediná) |
| Scope (OAuth consent screen → Data access) | **jen `https://www.googleapis.com/auth/drive.file`** (nesenzitivní; nic dalšího – ani `openid`, `email`, `profile`) |
| API | **Google Drive API** zapnuté v projektu (APIs & Services → Library) |

`origins` v `config.js` (`['https://app.lyricon.cz']`) musí odpovídat redirect URI: aplikace nabízí Google
jen na původu, pro který je callback zaregistrovaný.

### 7.3 Cloudflare: secret a proměnné

- **Client secret** patří **jen** do Pages secret projektu `lyricon-app`, prostředí *Production*, nikdy do
  repa, chatu ani logu:

  ```sh
  npx wrangler@4.177.0 pages secret put GOOGLE_CLIENT_SECRET --project-name lyricon-app
  ```

  Bez něj služba odpovídá `500 {"error":"config"}` a aplikace ukáže „Přihlášení teď nejde dokončit.“
- **`GOOGLE_CLIENT_ID`** (doporučené, obyčejná proměnná typu *Text*) = Client ID z tabulky. Function pak
  odmítne jiné Client ID (`400 {"error":"config"}`). `ALLOWED_ORIGINS` a `AUTH_RATE_LIMIT` platí společně
  s GitHubem (kap. 6.3).
- **Logy:** stejně jako u GitHubu nezapínat Logpush ani Workers Logs – `/auth/google/callback?code=…` nese
  v URL jednorázový kód. Služba sama nic neloguje ani neukládá.
- Kontrola po nasazení:
  `curl -s -o /dev/null -w '%{http_code}\n' -X POST https://app.lyricon.cz/auth/google/token` → `403` (bez Origin);
  `curl -sI 'https://app.lyricon.cz/auth/google/callback?error=access_denied'` → `303`, `location: https://app.lyricon.cz/#gd-error=denied`.
- **Vlastní instalace:** vlastní OAuth klient s redirect URI `https://<tvoje-doména>/auth/google/callback`,
  do `config.js` `google: { clientId, origins: ['https://<tvoje-doména>'] }`, secret `GOOGLE_CLIENT_SECRET`,
  `npm run sw`. Bez klienta nech `google: null` – Google Disk se nenabízí.

### 7.4 Ruční kontrola C – skutečný Google (po nasazení)

Automatické testy běží proti falešnému Google API (`test/gdrive.test.js`, `test/google-auth-functions.test.js`,
smoke 30). Proti skutečnému Googlu na `https://app.lyricon.cz`:

- **C1** Prázdný prohlížeč: *Přihlásit přes Google* → souhlas (jen „soubory, které tato aplikace vytvořila“)
  → zpět „✓ Písně se ukládají do složky Lyricon na tvém Google Disku.“; na drive.google.com složka Lyricon
  s `<id>.lyricon`. Adresa po návratu je adresa písně (žádné `gd-code`), token jen v `lyricon:gd-auth`.
- **C2** Na souhlasu odškrtnout přístup k souborům → „Lyricon nedostal přístup k souborům na Disku. Přihlas se znovu
  a přístup povol.“, nic uloženo.
- **C3** Druhé zařízení (telefon): *Přihlásit přes Google* → „Načteno N písní z Google Disku.“ (stejná složka,
  žádná druhá složka Lyricon).
- **C4 Souběžná úprava (CAS)** – dvě zařízení A a B se stejnou písní, obě synchronizovaná:
  1. Na B zapnout režim letadlo (nebo DevTools → Network → *Offline*), upravit poznámku písně na „z B“.
  2. Na A upravit tutéž poznámku na „z A“ a počkat na „Uloženo ☁✓“ (nebo *Synchronizovat teď*).
  3. B vrátit online → *Synchronizovat teď*.
  Očekávané: B má pod původní písní verzi „z A“ a vedle ní kopii „… (souběžná úprava D. M.)“ s „z B“
  (lišta *Otevřít verzi z jiného zařízení*); na Disku jsou oba soubory. Kdyby obě zařízení jen přidávala
  řádky (žádné přepsání), změny se sloučí bez kopie. V DevTools → Network na B: `GET …/drive/v2/files/<id>`
  a `PUT …/upload/drive/v2/files/<id>` s hlavičkou `If-Match` (u souběhu odpověď `412`, nikdy zápis bez `If-Match`).
- **C4b Google opravdu vynucuje `If-Match` (v2).** C4 to neprověří – souběh tam zachytí už porovnání
  `headRevisionId` před zápisem. Jen na **testovací písni** (ne skutečné): v Network zjistit ID jejího souboru
  (`GET …/drive/v2/files/<id>`) a v konzoli `https://app.lyricon.cz` spustit:

  ```js
  const at = JSON.parse(localStorage['lyricon:gd-auth']).at;
  fetch('https://www.googleapis.com/upload/drive/v2/files/<ID souboru testovací písně>?uploadType=media', {
    method: 'PUT',
    headers: { Authorization: 'Bearer ' + at, 'If-Match': '"neplatny"', 'Content-Type': 'application/json' },
    body: '{}',
  }).then((r) => r.status);
  ```

  Očekávané `412`. `401` = uložený token vypršel: v aplikaci nejdřív *Synchronizovat teď* a zkusit znovu.
  `200` = Google `If-Match` nevynucuje (testovací soubor je přepsaný na `{}`) → zápis na Disk
  nemá ochranu proti souběhu, je potřeba jiný CAS a Google Disk do té doby nepoužívat.
  CORS preflight pro `If-Match` u v2 `PUT` i `PATCH` ověřen curlem 28. 12. 2026: pro origin
  `https://app.lyricon.cz` odpověď `Access-Control-Allow-Headers` obsahuje `authorization`, `if-match`,
  `content-type`.
- **C5 Falešný konflikt:** otevřít soubor písně na drive.google.com (změní se jen metadata), pak upravit
  píseň v aplikaci → uloží se bez kopie.
- **C6 Revize v2 = v3:** po synchronizaci v Network porovnat `headRevisionId` z výpisu v3
  (`GET …/drive/v3/files?q=…`) a z `GET …/drive/v2/files/<id>` – musí být stejné. Další *Synchronizovat teď*
  beze změn nesmí nic zapsat ani stahovat dokola.
- **C7** Smazání písně → toast „… smazána i z Google Disku.“; soubor je v koši Disku.
- **C8** Složku Lyricon na Disku přesunout do koše → *Synchronizovat teď* → lišta „Složka Lyricon na Google
  Disku chybí. Vytvořila se nová…“, písně v zařízení zůstaly.
- **C8b** Dvě složky: na Disku vytvořit druhou složku Lyricon nejde (jen aplikace jí dá `appProperties`),
  ověřuje se testem `test/gdrive.test.js` („Disk, dvě složky…“).
- **C9** Obnova: v `lyricon:gd-auth` přepsat `ae` na čas za 1 minutu → *Synchronizovat teď* → nový `at`,
  `rt` stejný (v Network jen `POST /auth/google/refresh`).
- **C10** Odvolání: myaccount.google.com → *Aplikace a služby třetích stran* → Lyricon → odebrat přístup →
  *Synchronizovat teď* → „Přihlášení ke Google Disku vypršelo.“ → *Přihlásit znovu* → „Znovu přihlášeno.
  Změny jsou uložené na Google Disku.“ (stejná složka).
- **C11** Odhlášení → „Odhlášeno z Google Disku.“, `lyricon:gd-auth` zmizel, písně zůstaly; pak přihlášení
  přes GitHub → písně se nahrají do repa (nic se nesmaže), a zpět.
- **C12** iPhone: Safari i nainstalovaná PWA (návrat z Googlu v PWA – zapsat, jak se chová).
