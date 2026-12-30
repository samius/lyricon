// @ts-check
// VYGENEROVÁNO z docs/akordy.md (npm run help, tools/build-help.js) – ručně neupravovat.
// Nápověda „Akordy“ pro panel v aplikaci: bloky { h } nadpis, { p } odstavec, { ul } odrážky,
// { table: { head, rows } }; text = úseky [text, značky], značky b tučně, i kurzíva, u podtržení (důraz).
(function (LC) {
  'use strict';
  /** @type {{ TITLE: string, BLOCKS: any[] }} */
  const api = {
    TITLE: "Akordy",
    BLOCKS: [
    {"p":[["Akordy se píšou nad slova textu. Ukládají se do písně a putují s ní (odkaz, soubor, GitHub, Google Disk).",""]]},
    {"h":"Zapsat akord"},
    {"ul":[[["Počítač:","b"],[" klikni do řádku před slovo a stiskni ",""],["Alt+K","b"],[" (na Macu ⌥K), nebo klikni na ",""],["Píseň","b"],[" v liště nahoře a pak na ",""],["Zapsat akord","b"],[". Nad slovem se otevře okénko: napiš akord, třeba ",""],["Am","i"],[".",""]],[["Mezera","b"],[" nebo ",""],["Tab","b"],[" uloží a skočí na další slovo (Mezera v prázdném okénku slovo přeskočí), ",""],["Shift+Tab","b"],[" zpět. ",""],["Enter","b"],[" uloží a zavře, ",""],["Esc","b"],[" zavře bez uložení rozepsaného.",""]],[["Celý řádek bez myši: ",""],["Alt+K","b"],[" Am ␣ G ␣ ␣ C ⏎.",""]],[["Telefon:","b"],[" ťukni na ",""],["Píseň","b"],[" a pak na ",""],["Zapsat akord","b"],[", nebo vyber řádek a dole v panelu Řádek použij sekci ",""],["Akordy","b"],[". Ťukni na slabiku, napiš akord (nebo ťukni na akord, který už v písni je), Enter skočí na další slabiku.",""]]]},
    {"h":"Kam akord patří"},
    {"ul":[[["Nad slabiku:","b"],[" kurzor před písmeno a ",""],["Alt+K","b"],[".",""]],[["Mezi slova:","b"],[" kurzor hned za slovo (do mezery) a ",""],["Alt+K","b"],[". Akord má pod sebou krátkou čárku do mezery. Na telefonu posuň akord šipkami ◀ ▶, jdou i do mezer.",""]],[["Před řádek","b"],[" (předehra): v okénku na prvním slově ",""],["Shift+Tab","b"],[". Na telefonu segment ",""],["začátek","b"],[" na kraji pásu.",""]],[["Za řádek","b"],[" (dohra): kurzor na konec řádku a ",""],["Alt+K","b"],[", nebo v okénku Mezera za posledním slovem. Na telefonu segment ",""],["konec","b"],[".",""]],[["Víc akordů na jedno místo:","b"],[" odděl je čárkou, třeba ",""],["C,G,Am","i"],[". Uvidíš je vedle sebe. Na telefonu taky tlačítko ",""],["+ Další akord na stejné místo","b"],[".",""]]]},
    {"h":"Co jde zapsat"},
    {"table":{"head":["Napíšeš","Uvidíš","Po transpozici +2"],"rows":[[[["am",""]],[["Am",""]],[["Hm",""]]],[[["Fis · F# · F♯",""]],[["Fis · F# · F♯",""]],[["Gis · G# · G♯",""]]],[[["Es · Eb · E♭",""]],[["Es · Eb · E♭",""]],[["F · F · F",""]]],[[["Ami · Amin · A-",""]],[["Ami · Amin · A-",""]],[["Hmi · Hmin · H-",""]]],[[["G7 · Cmaj7 · Dm7",""]],[["G7 · Cmaj7 · Dm7",""]],[["A7 · Dmaj7 · Em7",""]]],[[["Dsus2 · Dsus4 · Hdim · Caug",""]],[["Dsus2 · Dsus4 · Hdim · Caug",""]],[["Esus2 · Esus4 · C#dim · Daug",""]]],[[["Cadd9 · C6 · C6/9 · D9 · A11 · G13",""]],[["Cadd9 · C6 · C6/9 · D9 · A11 · G13",""]],[["Dadd9 · D6 · D6/9 · E9 · H11 · A13",""]]],[[["D/H · Bb/D",""]],[["D/H · Bb/D",""]],[["E/C# · C/E",""]]],[[["C,G,Am",""]],[["C G Am",""]],[["D A Hm",""]]],[[["N.C. · x2",""]],[["N.C. · x2",""]],[["N.C. · x2",""]]]]}},
    {"ul":[[["Kořeny","b"],[" A až H. ",""],["Posuvky","b"],[" # ♯ b ♭ nebo česky -is -es (Fis, Cis, Es, As, Des).",""]],[["Moll:","b"],[" m, mi, min nebo -. Za kořenem může být cokoli dalšího (7, maj7, sus4, add9…), transpozice to nechá, jak je.",""]],[["Lomený akord","b"],[" X/Y: za lomítkem je bas, transponuje se zvlášť. ",""],["6/9","i"],[" není bas.",""]],[["H a B:","b"],[" česky je ",""],["H","i"],[" tón h a ",""],["B","i"],[" tón b (B♭). Anglicky je ",""],["B","i"],[" tón h a ",""],["Bb","i"],[" tón b. Volíš v sekci Akordy (Píseň), řádek ",""],["Zápis","b"],[". Píseň, ve které je akord ",""],["H","i"],[", se vždy čte česky.",""]],[["Co Lyricon nezná","b"],[" (",""],["N.C.","i"],[", ",""],["x2","i"],[", ",""],["%","i"],["), uloží beze změny a transpozice to nezmění.",""]],[["Malé první písmeno se zvětší (",""],["am","i"],[" → ",""],["Am","i"],["). Jinak se akord ukáže přesně tak, jak ho napíšeš. Křížky nebo béčka se mění jen při transpozici, podle tóniny písně.",""]]]},
    {"h":"Upravit a smazat"},
    {"p":[["Klikni na akord (na telefonu ťukni na slabiku s akordem). Prázdné pole a Enter akord smaže, u více akordů na jednom místě všechny.",""]]},
    {"h":"Transpozice a capo"},
    {"p":[["Píseň","b"],[" → sekce ",""],["Akordy","b"],[". Mění jen zobrazení na tomto zařízení. Trvale změnit tóninu pro všechny jde přes ",""],["Přepsat akordy v písni","b"],[". Při transpozici se nové akordy nepíšou – nejdřív ",""],["Vrátit tóninu","b"],[". V písni se schovanými akordy se transpozice neukazuje, zůstane uložená.",""]]},
    {"h":"Skrýt akordy"},
    {"ul":[[["Jen v jedné písni:","b"],[" Píseň → sekce Akordy → přepínač ",""],["Akordy v této písni","b"],[". Platí všude, kde se píseň ukazuje (Psaní, Čtení, Oblíbené, zpěvník), a putuje s písní ke každému, s kým ji sdílíš. Akordy se nesmažou, po zapnutí jsou zpět. Když do takové písně zapíšeš nový akord, akordy se v ní zase zapnou.",""]],[["Ve všech písních na tomto zařízení:","b"],[" přepínač ",""],["Zobrazit akordy","b"],[" (",""],["Alt+Shift+K","b"],["), třeba když zrovna jen zpíváš. Ostatním se nic nezmění.",""]],[["Akordy uvidíš, jen když jsou zapnuté oba.",""]]]},
    ],
  };
  LC.helpChords = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
