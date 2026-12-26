# Nasazení lyricon (statický web)

Cíl první verze: **https://lyricon.samius.cz**, statický nginx z kořene domény. Aplikace nemá server,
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
- `src/app.js`
- `src/canon.js`
- `src/codec.js`
- `src/demo.js`
- `src/dom.js`
- `src/history.js`
- `src/importer.js`
- `src/migrate.js`
- `src/model.js`
- `src/ops.js`
- `src/paste.js`
- `src/pwa.js`
- `src/store.js`
- `src/text.js`
- `src/util.js`
- `src/validate.js`
- `sw.js`

Struktura složek zůstává (`src/`, `icons/`), všechny cesty v aplikaci jsou relativní, takže funguje
z kořene domény i z podadresáře.

**Na web nepatří:** `test/`, `tools/`, `docs/`, `node_modules/`, `smoke-out/`, `dist/` (sama
o sobě), `package.json`, `package-lock.json`, `jsconfig.json`, `src/global.d.ts` (jen typy pro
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
