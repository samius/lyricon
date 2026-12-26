// Pomocné funkce testů: píseň z příkladu ze zadání a krátké volání operací.
'use strict';
const LC = require('./load.js');

const NOW = 1766750000000;

/** Nové ID písně: UUID v4 jako 32 hex znaků bez pomlček (13. znak = verze 4, 17. = varianta 10xx). */
const UUID_RE = /^[0-9a-f]{12}4[0-9a-f]{3}[89ab][0-9a-f]{15}$/;

/** Provede operaci s pevným časem. */
function run(song, op) {
  return LC.ops.apply(song, op, { now: NOW });
}

/** Řetěz operací; vrací poslední píseň a všechna vytvořená ID. */
function chain(song, ops) {
  const created = [];
  for (const op of ops) {
    const res = run(song, op);
    song = res.song;
    created.push(res.created);
  }
  return { song, created };
}

/** Prázdná píseň s pevným id a časem. */
function empty(t = 'Zkouška') {
  return LC.model.createSong({ id: 'testsong01', t, now: NOW });
}

/**
 * Píseň z textu (části oddělené prázdným řádkem), každý řádek jedna varianta.
 * Vrací píseň a pole ID řádků v pořadí.
 */
function fromText(text, t = 'Zkouška') {
  const base = empty(t);
  const parts = LC.paste.parseText(text);
  let song = run(base, { type: 'insertParts', index: 0, parts }).song;
  song = run(song, { type: 'deletePart', part: base.p[0].i }).song;
  return { song, lines: LC.model.lineOrder(song) };
}

module.exports = { LC, NOW, UUID_RE, run, chain, empty, fromText };
