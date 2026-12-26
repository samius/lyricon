// @ts-check
// Konfigurace přihlášení přes GitHub (tech v2.0 kap. 7). JEDINÉ místo, kde jsou Client ID a slug
// GitHub App (veřejné hodnoty, žádné tajemství). Vlastní instalace (self-hosting, DEPLOY.md kap. 6.4):
// přepiš hodnoty tady (pak `npm run sw`), nebo je dej do výstupu `node tools/dist.js --config <soubor.json>`.
//  - clientId, appSlug: z nastavení GitHub App (github.com/settings/apps/<slug>).
//  - origins: adresy, kde přihlášení běží (callback <origin>/auth/github/callback je u GitHub App
//    zaregistrovaný a /auth/* obsluhují Pages Functions). Jinde (file://, lyricon.samius.cz, vývoj)
//    se nabízí jen vlastní token.
//  - github: null = přihlášení přes GitHub vypnuté úplně (jen vlastní token).
// Client secret sem nikdy nepatří: je jen v Pages secret GITHUB_CLIENT_SECRET (functions/).
(function (LC) {
  'use strict';
  const config = {
    github: {
      clientId: 'Iv23lidGZ0biYMlJsvVW',
      appSlug: 'lyriconcz',
      origins: ['https://app.lyricon.cz'],
    },
  };
  LC.config = config;
  if (typeof module === 'object' && module) module.exports = config;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
