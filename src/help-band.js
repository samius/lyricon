// @ts-check
// VYGENEROVÁNO z docs/knihovna-kapely.md (npm run help, tools/build-help.js) – ručně neupravovat.
// Nápověda „Knihovna kapely“ pro panel v aplikaci: bloky { h } nadpis, { p } odstavec, { ul } odrážky,
// { table: { head, rows } }; text = úseky [text, značky], značky b tučně, i kurzíva, u podtržení (důraz).
(function (LC) {
  'use strict';
  /** @type {{ TITLE: string, BLOCKS: any[] }} */
  const api = {
    TITLE: "Knihovna kapely",
    BLOCKS: [
    {"p":[["Knihovna kapely je jedno repo na GitHubu, do kterého píšou všichni členové. Každý se přihlašuje vlastním účtem a má vlastní Lyricon. Vedle ní máš dál Moje písně, které vidíš jen ty.",""]]},
    {"h":"GitHub – vlastník repa"},
    {"ul":[[["Vytvoř soukromé repo, třeba kapela-pisne.",""]],[["Settings → Collaborators → přidej účty členů.",""]],[["Povol pro repo Lyricon: Úložiště a záloha → Přidat knihovnu kapely → Repo kapely v seznamu chybí? → Povolit Lyricon pro repo kapely. Repo v organizaci povoluje její správce.",""]]]},
    {"h":"GitHub – člen kapely"},
    {"ul":[[["Přijmi pozvánku k repu (e-mail od GitHubu nebo github.com).",""]],[["V Lyriconu: Úložiště a záloha → Přidat knihovnu kapely → vyber repo kapely. Lyricon pro repo povoluje jen vlastník, ty při přihlášení jen potvrdíš, že Lyricon smí používat tvůj účet.",""]]]},
    {"h":"Kam se ukládá nová píseň"},
    {"p":[["Do knihovny písně, kterou máš otevřenou. Knihovnu vidíš na čipu nad textem písně. Do konkrétní knihovny přidáš píseň tlačítkem + u jejího názvu.",""]]},
    {"h":"Přesunout a kopírovat"},
    {"p":[["Menu ⋯ u písně → Přesunout do… nebo Kopírovat do…. Když píseň přesuneš nebo smažeš z knihovny kapely, zmizí všem členům kapely. Na GitHubu zůstane v historii repa.",""]]},
    {"h":"Když upravujete totéž najednou"},
    {"p":[["Když jen přidáváte (nové sloky, řádky, znění řádku, poznámky), Lyricon změny sloučí. Když někdo z vás něco přepsal nebo smazal, nic se nepřepíše: vedle písně vznikne kopie „název (souběžná úprava 30. 12.)“ s verzí toho, kdo ukládal později. Projděte je a nepotřebnou smažte.",""]]},
    {"h":"Odpojení"},
    {"p":[["Úložiště a záloha → Odpojit smaže jen kopii v tomto prohlížeči. Ostatním členům nic nezmizí.",""]]},
    ],
  };
  LC.helpBand = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
