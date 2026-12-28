// @ts-check
// Konfigurace přihlášení přes GitHub (tech v2.0 kap. 7) a Google. JEDINÉ místo, kde jsou Client ID a slug
// GitHub App a její název, a Client ID OAuth klienta Google (veřejné hodnoty, žádné tajemství). Vlastní instalace (self-hosting, DEPLOY.md kap. 6.4):
// přepiš hodnoty tady a spusť `npm run sw` (verze cache v sw.js se změní s obsahem).
//  - clientId, appSlug: z nastavení GitHub App (github.com/settings/apps/<slug>).
//  - appName: název GitHub App, jak ho GitHub ukazuje v Settings → Applications (texty „jak přístup
//    zrušit“). Přejmenování App mění slug i název – uprav obě hodnoty (DEPLOY.md kap. 6.2).
//  - origins: adresy, kde přihlášení běží (callback <origin>/auth/github/callback je u GitHub App
//    zaregistrovaný a /auth/* obsluhují Pages Functions). Jinde (file://, vlastní instalace, vývoj)
//    se nabízí jen vlastní token.
//  - github: null = přihlášení přes GitHub vypnuté úplně (jen vlastní token).
//  - google: Google Disk jako úložiště (DEPLOY.md kap. 7). clientId = Client ID OAuth klienta
//    (typ Web application) v Google Cloud, origins = adresy s redirect URI <origin>/auth/google/callback
//    zaregistrovanou u klienta. Oprávnění je vždy jen drive.file (soubory, které Lyricon sám vytvoří).
//    null = Google Disk se nenabízí.
// Client secret sem nikdy nepatří: je jen v Pages secret GITHUB_CLIENT_SECRET / GOOGLE_CLIENT_SECRET (functions/).
(function (LC) {
  'use strict';
  const config = {
    github: {
      clientId: 'Iv23lidGZ0biYMlJsvVW',
      appSlug: 'lyricon-lyricon-cz',
      appName: 'Lyricon (lyricon.cz)',
      origins: ['https://app.lyricon.cz'],
    },
    google: {
      clientId: '132446915842-6nclae9a6b3tk3qdm2kb23a0ehanaq3n.apps.googleusercontent.com',
      origins: ['https://app.lyricon.cz'],
    },
  };
  LC.config = config;
  if (typeof module === 'object' && module) module.exports = config;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
