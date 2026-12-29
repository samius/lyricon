// @ts-check
// VYGENEROVÁNO z docs/duraz-a-slabiky.md (npm run help, tools/build-help.js) – ručně neupravovat.
// Nápověda „Důraz a slabiky“ pro panel v aplikaci: bloky { h } nadpis, { p } odstavec, { ul } odrážky,
// { table: { head, rows } }; text = úseky [text, značky], značky b tučně, i kurzíva, u podtržení (důraz).
(function (LC) {
  'use strict';
  /** @type {{ TITLE: string, BLOCKS: any[] }} */
  const api = {
    TITLE: "Důraz a slabiky",
    BLOCKS: [
    {"p":[["V písni si můžeš vyznačit ",""],["přízvučné slabiky","b"],[" (kam padá doba) a nechat si ",""],["spočítat slabiky","b"],[" v každém řádku. Zapíná se to zvlášť u každé písně a nastavení putuje s písní (odkaz, soubor, GitHub, Google Disk).",""]]},
    {"h":"Zapnout a vypnout"},
    {"ul":[[["Píseň","b"],[" v liště → sekce ",""],["Důraz","b"],[" a ",""],["Slabiky","b"],[": přepínače ",""],["Důrazné slabiky v této písni","b"],[" a ",""],["Počet slabik u řádků","b"],[".",""]],[["Přepínač ",""],["Zobrazit důraz","b"],[" (Píseň → Důraz, ",""],["Alt+Shift+P","b"],[") jen rychle schová nebo ukáže důraz, když chceš text vidět čistý. Na textu nic nemění.",""]]]},
    {"h":"Jak zapsat důraz"},
    {"p":[["Důraz = ",""],["velké písmeno samohlásky","b"],[" ve slabice. U slov jako ",""],["vlk","i"],[" nebo ",""],["smrt","i"],[" platí i velké R a L.",""]]},
    {"table":{"head":["Napíšeš","Uvidíš"],"rows":[[[["jdu do PRAhy",""]],[["jdu do ",""],["pra","u"],["hy",""]]],[[["já tě miLUju",""]],[["já tě mi",""],["lu","u"],["ju",""]]],[[["sám jak VLK",""]],[["sám jak ",""],["vlk","u"]]],[[["jdu do Prahy",""]],[["jdu do Prahy",""]]]]}},
    {"p":[["Velké ",""],["jen první písmeno slova","b"],[" je obyčejné velké písmeno, ne důraz. Proto ",""],["Praha","i"],[", ",""],["Ano","i"],[" nebo ",""],["Eva","i"],[" na začátku řádku i jména uprostřed zůstanou bez důrazu.",""]]},
    {"h":"Důraz na začátku slova: plus"},
    {"p":[["Když má důraz padnout na první slabiku takového slova, napiš před ni ",""],["+","b"],[" (bez mezery).",""]]},
    {"table":{"head":["Napíšeš","Uvidíš"],"rows":[[[["+Ano, už jdu",""]],[["A","u"],["no, už jdu",""]]],[[["+A já nic",""]],[["A","u"],[" já nic",""]]],[[["a +Eva šla",""]],[["a ",""],["E","u"],["va šla",""]]],[[["A+no",""]],[["A",""],["no","u"]]]]}},
    {"p":[["Plus zůstane obyčejným plusem před číslicí, mezi mezerami a na konci slova: ",""],["2+1","i"],[", ",""],["a + b","i"],[", ",""],["C+","i"],[". Plus před písmenem, které má zůstat plusem, napiš se zpětným lomítkem: ",""],["\\+Ano","b"],[" → +Ano.",""]]},
    {"h":"Skutečné verzálky"},
    {"p":[["Zkratky a slova, která mají zůstat velkými písmeny, dej mezi hvězdičky.",""]]},
    {"table":{"head":["Napíšeš","Uvidíš"],"rows":[[[["*DJ* hraje",""]],[["DJ hraje",""]]],[[["*OK*, beru",""]],[["OK, beru",""]]]]}},
    {"p":[["Samotnou hvězdičku napíšeš jako ",""],["\\*","b"],[".",""]]},
    {"h":"Při psaní"},
    {"p":[["V řádku, který právě píšeš, vidíš text přesně tak, jak je napsaný – i s verzálkami a plusy. Slabika, kterou Lyricon bere jako důraz, je hned ",""],["tučně","b"],[": +",""],["A","b"],["no, ",""],["VRÁ","b"],["tí se. ",""],["Ano","i"],[" na začátku řádku tučně není. Když tučné chybí tam, kde ho čekáš, napiš před slabiku plus.",""]]},
    {"h":"Bez psaní značek"},
    {"ul":[[["Počítač:","b"],[" dej kurzor do slova a stiskni ",""],["Alt+P","b"],[" (na Macu ⌥P). Přepne důraz na slabice u kurzoru, s výběrem na všech vybraných slabikách.",""]],[["Telefon:","b"],[" u řádku ťukni na ",""],["⋯","b"],[" a v části ",""],["RYTMUS","b"],[" ťukej na slabiky.",""]]]},
    {"p":[["Lyricon sám zapíše verzálky nebo plus, značky znát nemusíš.",""]]},
    {"h":"Počet slabik"},
    {"p":[["Číslo na konci řádku. Lyricon počítá samohlásky:",""]]},
    {"table":{"head":["Slovo","Slabiky"],"rows":[[[["mou-cha, neu-ron",""]],[["2 – ",""],["ou, au, eu","i"],[" jsou jedna slabika",""]]],[[["vlk, smrt",""]],[["1 – ",""],["r","i"],[" a ",""],["l","i"],[" mezi souhláskami tvoří slabiku",""]]],[[["Vl-ta-va",""]],[["3",""]]],[[["na-u-ka, ne-u-mím",""]],[["3 – po předponě se samohlásky nespojují",""]]]]}},
    {"ul":[[["≈","b"],[" = v řádku jsou číslice, počet je jen odhad.",""]],[["Ruční oprava:","b"],[" ⋯ → RYTMUS → ",""],["Upravit počet","b"],[". U čísla pak je ✎. Když řádek přepíšeš, vrátí se automatický počet.",""]],[["Angličtina:","b"],[" Píseň → Slabiky → ",""],["Jazyk písně","b"],[". Počet je odhad, kde nesedí, oprav ho ručně.",""]]]},
    {"h":"Co jde ven"},
    {"ul":[[["Čtení a Oblíbené","b"],[" ukazují důraz podtržením, bez značek.",""]],[["Stáhnout TXT","b"],[" a ",""],["Kopírovat text","b"],[" nabídnou ",""],["Čistý text","b"],[" (bez důrazu: Praha, Ano, DJ) nebo ",""],["Se značkami důrazu","b"],[" (přesně jak píšeš, jde vložit zpátky do Lyriconu).",""]]]},
    ],
  };
  LC.helpStress = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
