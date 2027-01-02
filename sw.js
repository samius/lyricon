// Service worker lyricon (plán kap. 5): cache-first pro statické soubory aplikace.
// Registruje ho src/pwa.js jen na HTTPS / localhost. Cache obsahuje jen soubory ze seznamu FILES
// (uloží se při instalaci); nic dalšího se do ní nikdy nezapisuje, takže data písní (adresa
// za # se na server ani sem neposílá, localStorage) v cache nejsou. Nová verze = nová cache,
// stará se při aktivaci smaže.
'use strict';
// --- generováno: npm run sw (tools/webfiles.js), ručně neupravovat ---
const VERSION = 'bd8852562a13';
const FILES = [
  './',
  'app.css',
  'config.js',
  'favicon.ico',
  'icons/apple-touch-icon.png',
  'icons/brand/google-drive.png',
  'icons/brand/google-g.png',
  'icons/brand/logo-h.webp',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/maskable-192.png',
  'icons/maskable-512.png',
  'index.html',
  'manifest.webmanifest',
  'src/actions.js',
  'src/aiconnect.js',
  'src/aiui.js',
  'src/app.js',
  'src/auth.js',
  'src/backup.js',
  'src/bands.js',
  'src/canon.js',
  'src/chords.js',
  'src/chordui.js',
  'src/codec.js',
  'src/demo.js',
  'src/dom.js',
  'src/gauth.js',
  'src/gdrive.js',
  'src/gh.js',
  'src/ghui.js',
  'src/help-band.js',
  'src/help-chords.js',
  'src/help-stress.js',
  'src/history.js',
  'src/importer.js',
  'src/libs.js',
  'src/merge.js',
  'src/migrate.js',
  'src/model.js',
  'src/moveui.js',
  'src/ops.js',
  'src/paste.js',
  'src/persist.js',
  'src/pwa.js',
  'src/qr.js',
  'src/songbook.js',
  'src/store.js',
  'src/stress.js',
  'src/syllables.js',
  'src/sync.js',
  'src/tags.js',
  'src/tagui.js',
  'src/text.js',
  'src/theme.js',
  'src/util.js',
  'src/validate.js',
  'src/webmcp.js',
];
// --- konec generované části ---
const CACHE = 'lyricon-' + VERSION;
const PREFIX = 'lyricon-';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      // cache: 'reload' – obejít HTTP cache prohlížeče, ať se do nové verze nedostane starý soubor.
      .then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const scope = new URL(self.registration.scope);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  const rel = url.pathname.slice(scope.pathname.length);
  // Přihlašovací služba (/auth/*, Pages Functions) jde vždy na server, nikdy do cache.
  if (url.pathname.startsWith('/auth/')) return;
  // Stránka aplikace (s jakýmkoli fragmentem – ten se sem neposílá) = index.html z cache.
  const isIndex = req.mode === 'navigate' && (rel === '' || rel === 'index.html');
  event.respondWith(
    caches.open(CACHE)
      .then((cache) => cache.match(isIndex ? './' : req, { ignoreSearch: isIndex }))
      .then((hit) => hit || fetch(req)),
  );
});
