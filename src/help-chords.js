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
    {"h":"Upravit a smazat"},
    {"p":[["Klikni na akord (na telefonu ťukni na slabiku s akordem). Prázdné pole a Enter akord smaže.",""]]},
    {"h":"Transpozice a capo"},
    {"p":[["Píseň","b"],[" → sekce ",""],["Akordy","b"],[". Mění jen zobrazení na tomto zařízení. Trvale změnit tóninu pro všechny jde přes ",""],["Přepsat akordy v písni","b"],[". Při transpozici se nové akordy nepíšou – nejdřív ",""],["Vrátit tóninu","b"],[".",""]]},
    {"h":"Skrýt akordy"},
    {"p":[["V sekci Akordy (Píseň) přepínač ",""],["Zobrazit akordy","b"],[" (",""],["Alt+Shift+K","b"],["). Platí pro všechny písně na tomto zařízení.",""]]},
    {"h":"Zápis"},
    {"p":[["C D E F G A H","i"],[", moll ",""],["m","i"],[" (",""],["Am","i"],["), cokoli za tím (",""],["G7","i"],[", ",""],["Dsus4","i"],[", ",""],["C/G","i"],["). Česky H a B, anglicky B a B♭ – volí se v sekci Akordy (Píseň), řádek ",""],["Zápis","b"],[".",""]]},
    ],
  };
  LC.helpChords = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
