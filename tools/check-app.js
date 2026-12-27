// Ruční kontrola GitHub App proti skutečnému GitHubu (DEPLOY.md kap. 6.2): existuje stránka
// github.com/apps/<appSlug> z config.js a jmenuje se App tak, jak říká appName?
//   npm run check:app
// Po přejmenování App se slug změní, starý odkaz …/installations/new vrací 404 a přihlášení přestane
// fungovat – automatické testy (falešný GitHub) to nepoznají. Běží jen ručně (síť), ne v npm test ani v CI.
// Žádný token, jen veřejná stránka App (globální fetch z Node 22).
'use strict';

/**
 * Slug, který GitHub odvodí z názvu App: malá písmena, diakritika pryč, každý úsek jiných znaků než
 * písmen a číslic = jedna pomlčka, bez pomlček na krajích („pre-commit ci“ → „pre-commit-ci“).
 * Ověřeno na skutečných App (příklady v test/app-slug.test.js).
 * @param {string} name
 */
function slugFromName(name) {
  return String(name)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Pravidla slugu GitHub App: malá písmena, číslice, pomlčky (ne na krajích ani dvě za sebou). */
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Veřejná stránka App (z ní aplikace odvozuje i …/installations/new). @param {string} slug */
const appUrl = (slug) => 'https://github.com/apps/' + encodeURIComponent(slug);

/** @param {string} s */
const decodeEntities = (s) =>
  s.replace(/&(amp|lt|gt|quot|#39|#x27);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", '#x27': "'" })[e]);

/**
 * Zkontroluje App podle konfigurace. Nikdy nehází: chyby vrací v `problems`.
 * @param {{ appSlug?: unknown, appName?: unknown }} github hodnoty z config.js (LC.config.github)
 * @param {{ fetch?: typeof fetch }} [deps]
 * @returns {Promise<{ ok: boolean, url: string, problems: string[] }>}
 */
async function checkApp(github, deps = {}) {
  const doFetch = deps.fetch || fetch;
  const slug = String(github.appSlug || '');
  const url = appUrl(slug);
  if (!SLUG_RE.test(slug)) return { ok: false, url, problems: [`appSlug „${slug}“ v config.js není platný slug (malá písmena, číslice, pomlčky)`] };
  let res;
  try {
    // Bez odpovědi do 15 s fetch skončí chybou (TimeoutError) a spadne do „GitHub nejde zavolat“.
    res = await doFetch(url, { redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(15000) });
  } catch (e) {
    return { ok: false, url, problems: [`GitHub nejde zavolat (${e instanceof Error ? e.message : String(e)}) – zkus to znovu, až bude síť`] };
  }
  if (res.status === 404) {
    return { ok: false, url, problems: [`slug GitHub App „${slug}“ neexistuje – App byla přejmenována? oprav appSlug v config.js`] };
  }
  // 429, 5xx, přesměrování…: o slugu to nic neříká.
  if (res.status !== 200) return { ok: false, url, problems: [`GitHub odpověděl HTTP ${res.status}, zkus znovu`] };
  const problems = [];
  const title = ((await res.text()).match(/<title>([^<]*)<\/title>/) || [])[1];
  // Titulek stránky: „GitHub Apps - <název> · GitHub“.
  const shown = title && (decodeEntities(title).match(/^GitHub Apps - (.*) · GitHub$/) || [])[1];
  if (typeof github.appName === 'string' && github.appName.trim() && shown !== undefined && shown !== github.appName.trim()) {
    problems.push(`GitHub ukazuje název App „${shown}“, v config.js je appName „${github.appName.trim()}“ – oprav appName v config.js`);
  }
  return { ok: problems.length === 0, url, problems };
}

if (require.main === module) {
  const config = require('../config.js');
  if (!config.github) {
    console.log('check:app: přihlášení přes GitHub je v config.js vypnuté (github: null), není co kontrolovat');
  } else {
    checkApp(config.github).then((r) => {
      if (r.ok) {
        console.log(`check:app: OK – ${r.url} existuje (${config.github.appName})`);
        return;
      }
      for (const p of r.problems) console.error(`check:app: ${p}`);
      console.error(`check:app: zkontrolováno ${r.url}`);
      process.exitCode = 1;
    });
  }
}

module.exports = { slugFromName, SLUG_RE, appUrl, checkApp };
