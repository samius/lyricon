// @ts-check
// QR kód pro dialog Sdílet (UX sdílení QR kap. 4): vlastní malý generátor bez závislostí.
// Jen to, co sdílení potřebuje: bajtový režim (UTF-8), úroveň opravy L, verze 1–40 podle délky,
// maska podle skóre (ISO/IEC 18004, kap. 7.8.3). Vzniká jen v prohlížeči, nic se neposílá.
// Výsledek je matice modulů; vykreslení (SVG) dělá app.js přes `path`.
(function (LC) {
  'use strict';

  /**
   * Nejvyšší verze, kterou dialog ukáže = největší, kterou norma QR zná. Vlastní nižší hranici aplikace
   * nemá. Verze 40 (177 + 8 = 185 modulů s okrajem) unese 2 953 bajtů, víc jeden QR kód nepojme.
   */
  const MAX_VERSION = 40;
  /** Od této verze je kód hustý: dialog se na počítači rozšíří a popisek poradí, co když nejde načíst. */
  const DENSE_VERSION = 33;
  /** Tichá zóna (okraj) v modulech, součást vykresleného kódu. */
  const QUIET = 4;

  // Úroveň L: počet opravných bajtů na blok a počet bloků podle verze (index = verze).
  const ECC_PER_BLOCK = [0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28,
    28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30];
  const BLOCKS = [0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8,
    8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25];
  /** Bity formátu úrovně L (L = 01). */
  const LEVEL_L = 1;

  /** Počet modulů na straně (bez okraje). @param {number} ver */
  function sizeOf(ver) {
    return ver * 4 + 17;
  }

  /** Moduly pro data a opravu (bez funkčních vzorů a formátu/verze). @param {number} ver */
  function rawModules(ver) {
    let n = (16 * ver + 128) * ver + 64;
    if (ver >= 2) {
      const align = Math.floor(ver / 7) + 2;
      n -= (25 * align - 10) * align - 55;
      if (ver >= 7) n -= 36;
    }
    return n;
  }

  /** Datových bajtů (bez opravných) pro úroveň L. @param {number} ver */
  function dataCodewords(ver) {
    return Math.floor(rawModules(ver) / 8) - ECC_PER_BLOCK[ver] * BLOCKS[ver];
  }

  /** Bitů na počet znaků v bajtovém režimu. @param {number} ver */
  function countBits(ver) {
    return ver <= 9 ? 8 : 16;
  }

  /** Nejvíc bajtů, které se vejdou do verze (bajtový režim, úroveň L). @param {number} ver */
  function capacity(ver) {
    return Math.floor((dataCodewords(ver) * 8 - 4 - countBits(ver)) / 8);
  }

  /** Nejmenší verze, do které se vejde `bytes` bajtů, nebo 0. @param {number} bytes */
  function versionFor(bytes) {
    for (let v = 1; v <= 40; v++) if (capacity(v) >= bytes) return v;
    return 0;
  }

  /** Středy zarovnávacích vzorů. @param {number} ver */
  function alignPositions(ver) {
    if (ver === 1) return [];
    const n = Math.floor(ver / 7) + 2;
    const step = Math.floor((ver * 8 + n * 3 + 5) / (n * 4 - 4)) * 2;
    const out = [6];
    for (let pos = sizeOf(ver) - 7; out.length < n; pos -= step) out.splice(1, 0, pos);
    return out;
  }

  // ---------- Reed-Solomon nad GF(256), polynom 0x11D ----------

  /** @param {number} x @param {number} y */
  function gfMul(x, y) {
    let z = 0;
    for (let i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11d);
      z ^= ((y >>> i) & 1) * x;
    }
    return z;
  }

  /** Dělitel (generátorový polynom bez vedoucího koeficientu). @param {number} degree */
  function rsDivisor(degree) {
    const out = new Array(degree).fill(0);
    out[degree - 1] = 1;
    let root = 1;
    for (let i = 0; i < degree; i++) {
      for (let j = 0; j < out.length; j++) {
        out[j] = gfMul(out[j], root);
        if (j + 1 < out.length) out[j] ^= out[j + 1];
      }
      root = gfMul(root, 0x02);
    }
    return out;
  }

  /** Opravné bajty bloku. @param {number[]} data @param {number[]} divisor */
  function rsRemainder(data, divisor) {
    const out = new Array(divisor.length).fill(0);
    for (const b of data) {
      const factor = b ^ /** @type {number} */ (out.shift());
      out.push(0);
      for (let i = 0; i < out.length; i++) out[i] ^= gfMul(divisor[i], factor);
    }
    return out;
  }

  // ---------- data ----------

  /** Datové bajty včetně režimu, délky, ukončení a výplně. @param {Uint8Array} bytes @param {number} ver */
  function dataBytes(bytes, ver) {
    /** @type {number[]} */
    const bits = [];
    const put = (/** @type {number} */ val, /** @type {number} */ len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    };
    put(0b0100, 4);
    put(bytes.length, countBits(ver));
    for (const b of bytes) put(b, 8);
    const cap = dataCodewords(ver) * 8;
    put(0, Math.min(4, cap - bits.length));
    put(0, (8 - (bits.length % 8)) % 8);
    /** @type {number[]} */
    const out = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      out.push(b);
    }
    for (let pad = 0xec; out.length < cap / 8; pad ^= 0xec ^ 0x11) out.push(pad);
    return out;
  }

  /** Data rozdělená do bloků, s opravnými bajty, prokládaná. @param {number[]} data @param {number} ver */
  function withEcc(data, ver) {
    const nBlocks = BLOCKS[ver];
    const eccLen = ECC_PER_BLOCK[ver];
    const raw = Math.floor(rawModules(ver) / 8);
    const nShort = nBlocks - (raw % nBlocks);
    const shortLen = Math.floor(raw / nBlocks);
    const divisor = rsDivisor(eccLen);
    /** @type {number[][]} */
    const blocks = [];
    for (let i = 0, k = 0; i < nBlocks; i++) {
      const dat = data.slice(k, k + shortLen - eccLen + (i < nShort ? 0 : 1));
      k += dat.length;
      const ecc = rsRemainder(dat, divisor);
      if (i < nShort) dat.push(0);
      blocks.push(dat.concat(ecc));
    }
    /** @type {number[]} */
    const out = [];
    for (let i = 0; i < blocks[0].length; i++) {
      for (let j = 0; j < blocks.length; j++) {
        // Krátké bloky mají na místě posledního datového bajtu jen zástupce.
        if (i !== shortLen - eccLen || j >= nShort) out.push(blocks[j][i]);
      }
    }
    return out;
  }

  // ---------- matice ----------

  /**
   * @typedef {{ size: number, dark: Uint8Array, fixed: Uint8Array }} Grid
   * dark/fixed po řádcích (index = y * size + x); fixed = funkční vzor, formát nebo verze.
   */

  /** @param {Grid} g @param {number} x @param {number} y @param {boolean} dark */
  function setFixed(g, x, y, dark) {
    g.dark[y * g.size + x] = dark ? 1 : 0;
    g.fixed[y * g.size + x] = 1;
  }

  /** Vyhledávací a zarovnávací vzory, časování, tmavý modul, místo pro formát a verzi. @param {number} ver */
  function functionGrid(ver) {
    const size = sizeOf(ver);
    /** @type {Grid} */
    const g = { size, dark: new Uint8Array(size * size), fixed: new Uint8Array(size * size) };
    for (let i = 0; i < size; i++) {
      setFixed(g, 6, i, i % 2 === 0);
      setFixed(g, i, 6, i % 2 === 0);
    }
    for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
      for (let dy = -4; dy <= 4; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const x = cx + dx;
          const y = cy + dy;
          if (x < 0 || y < 0 || x >= size || y >= size) continue;
          const d = Math.max(Math.abs(dx), Math.abs(dy));
          setFixed(g, x, y, d !== 2 && d !== 4);
        }
      }
    }
    const pos = alignPositions(ver);
    const last = pos.length - 1;
    for (let i = 0; i <= last; i++) {
      for (let j = 0; j <= last; j++) {
        // Rohy s vyhledávacími vzory se vynechají.
        if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) continue;
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) setFixed(g, pos[i] + dx, pos[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }
      }
    }
    drawFormat(g, 0);
    if (ver >= 7) {
      let rem = ver;
      for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
      const bits = (ver << 12) | rem;
      for (let i = 0; i < 18; i++) {
        const bit = ((bits >>> i) & 1) === 1;
        const a = size - 11 + (i % 3);
        const b = Math.floor(i / 3);
        setFixed(g, a, b, bit);
        setFixed(g, b, a, bit);
      }
    }
    return g;
  }

  /** 15 bitů formátu (úroveň L + maska, BCH, XOR 0x5412). @param {number} mask */
  function formatBits(mask) {
    const data = (LEVEL_L << 3) | mask;
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    return ((data << 10) | rem) ^ 0x5412;
  }

  /** Obě kopie formátu a tmavý modul. @param {Grid} g @param {number} mask */
  function drawFormat(g, mask) {
    const bits = formatBits(mask);
    const bit = (/** @type {number} */ i) => ((bits >>> i) & 1) === 1;
    const size = g.size;
    for (let i = 0; i <= 5; i++) setFixed(g, 8, i, bit(i));
    setFixed(g, 8, 7, bit(6));
    setFixed(g, 8, 8, bit(7));
    setFixed(g, 7, 8, bit(8));
    for (let i = 9; i < 15; i++) setFixed(g, 14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) setFixed(g, size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) setFixed(g, 8, size - 15 + i, bit(i));
    setFixed(g, 8, size - 8, true);
  }

  /** Rozmístí bajty klikatě po dvojicích sloupců zprava. @param {Grid} g @param {number[]} words */
  function drawData(g, words) {
    const size = g.size;
    let i = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      const up = ((right + 1) & 2) === 0;
      for (let v = 0; v < size; v++) {
        const y = up ? size - 1 - v : v;
        for (let j = 0; j < 2; j++) {
          const x = right - j;
          if (g.fixed[y * size + x]) continue;
          if (i < words.length * 8) g.dark[y * size + x] = (words[i >>> 3] >>> (7 - (i & 7))) & 1;
          i++;
        }
      }
    }
  }

  /** Podmínka masky (x = sloupec, y = řádek). @param {number} mask @param {number} x @param {number} y */
  function maskHit(mask, x, y) {
    switch (mask) {
      case 0: return (x + y) % 2 === 0;
      case 1: return y % 2 === 0;
      case 2: return x % 3 === 0;
      case 3: return (x + y) % 3 === 0;
      case 4: return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
      case 5: return ((x * y) % 2) + ((x * y) % 3) === 0;
      case 6: return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
      default: return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
    }
  }

  /** Použije masku na datové moduly (XOR, takže podruhé ji vrátí). @param {Grid} g @param {number} mask */
  function applyMask(g, mask) {
    const size = g.size;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (!g.fixed[y * size + x] && maskHit(mask, x, y)) g.dark[y * size + x] ^= 1;
      }
    }
  }

  const FINDER = [1, 0, 1, 1, 1, 0, 1];

  /**
   * Skóre masky (ISO/IEC 18004 kap. 7.8.3, N1–N4): řady, bloky 2×2, vzory 1:1:3:1:1 se 4 světlými
   * moduly před nebo za sebou (okolí za okrajem = světlé, každý výskyt jednou) a podíl tmavých
   * modulů po celých 5 %. Menší je lepší.
   * @param {Grid} g
   */
  function penalty(g) {
    const size = g.size;
    const at = (/** @type {number} */ x, /** @type {number} */ y) => (x < 0 || y < 0 || x >= size || y >= size ? 0 : g.dark[y * size + x]);
    let score = 0;
    for (let horiz = 0; horiz < 2; horiz++) {
      for (let a = 0; a < size; a++) {
        const get = (/** @type {number} */ b) => (horiz ? at(b, a) : at(a, b));
        let run = 1;
        for (let b = 1; b <= size; b++) {
          if (b < size && get(b) === get(b - 1)) run++;
          else {
            if (run >= 5) score += 3 + run - 5;
            run = 1;
          }
        }
        const light = (/** @type {number} */ from) => [0, 1, 2, 3].every((k) => !get(from + k));
        for (let b = 0; b + 6 < size; b++) {
          if (FINDER.every((v, k) => get(b + k) === v) && (light(b - 4) || light(b + 7))) score += 40;
        }
      }
    }
    let dark = 0;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const c = at(x, y);
        dark += c;
        if (x + 1 < size && y + 1 < size && c === at(x + 1, y) && c === at(x, y + 1) && c === at(x + 1, y + 1)) score += 3;
      }
    }
    const total = size * size;
    score += Math.floor((Math.abs(dark * 2 - total) * 10) / total) * 10;
    return score;
  }

  /**
   * @typedef {{ version: number, size: number, mask: number, dark: Uint8Array }} Code
   * dark po řádcích (index = y * size + x), 1 = tmavý modul; bez tiché zóny.
   */

  /**
   * Zakóduje text (UTF-8, bajtový režim, úroveň L) do nejmenší verze. `null`, když se nevejde do
   * `maxVersion` (výchozí 40).
   * @param {string} text @param {{ maxVersion?: number, mask?: number }} [opts] mask = vynutit masku 0–7 (testy)
   * @returns {Code | null}
   */
  function encode(text, opts = {}) {
    const bytes = new TextEncoder().encode(text);
    const ver = versionFor(bytes.length);
    if (!ver || ver > (opts.maxVersion || 40)) return null;
    const g = functionGrid(ver);
    drawData(g, withEcc(dataBytes(bytes, ver), ver));
    let mask = opts.mask === undefined ? -1 : opts.mask;
    if (mask < 0) {
      let best = Infinity;
      for (let m = 0; m < 8; m++) {
        applyMask(g, m);
        drawFormat(g, m);
        const p = penalty(g);
        if (p < best) {
          best = p;
          mask = m;
        }
        applyMask(g, m);
      }
    }
    applyMask(g, mask);
    drawFormat(g, mask);
    return { version: ver, size: g.size, mask, dark: g.dark };
  }

  /** Řádky modulů jako řetězce „0“/„1“ (testy). @param {Code} code */
  function rows(code) {
    /** @type {string[]} */
    const out = [];
    for (let y = 0; y < code.size; y++) out.push(Array.from(code.dark.subarray(y * code.size, (y + 1) * code.size)).join(''));
    return out;
  }

  /**
   * Cesta SVG s tmavými moduly, posunutá o tichou zónu (viewBox 0 0 size+8 size+8). Souvislé
   * úseky v řádku jsou jeden obdélník.
   * @param {Code} code
   */
  function path(code) {
    const n = code.size;
    let d = '';
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (!code.dark[y * n + x]) continue;
        let len = 1;
        while (x + len < n && code.dark[y * n + x + len]) len++;
        d += 'M' + (x + QUIET) + ' ' + (y + QUIET) + 'h' + len + 'v1h-' + len + 'z';
        x += len - 1;
      }
    }
    return d;
  }

  /**
   * Velikost modulu v zařízeních pixelech (UX kap. 4.2): největší celý počet, při kterém se kód
   * i s okrajem vejde do `maxCss`, nejmíň 1 (kód se ukáže vždy).
   * @param {number} modules strana s okrajem @param {number} maxCss @param {number} dpr
   */
  function modulePixels(modules, maxCss, dpr) {
    return Math.max(1, Math.floor((maxCss * dpr) / modules));
  }

  const api = { MAX_VERSION, DENSE_VERSION, QUIET, sizeOf, capacity, versionFor, alignPositions, formatBits, encode, rows, path, penalty, modulePixels };
  LC.qr = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
