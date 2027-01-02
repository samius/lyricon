// Typy jmenného prostoru LC pro kontrolu `tsc --checkJs`. Za běhu nic nedělá.
// Každý modul v src/ je klasický skript, který se přidá do globalThis.LC
// (v prohlížeči přes <script defer>, v Node přes require).

interface LCNamespace {
  config: typeof import('../config.js');
  util: typeof import('./util.js');
  syllables: typeof import('./syllables.js');
  stress: typeof import('./stress.js');
  helpStress: typeof import('./help-stress.js');
  helpChords: typeof import('./help-chords.js');
  helpBand: typeof import('./help-band.js');
  chords: typeof import('./chords.js');
  chordui: typeof import('./chordui.js');
  tags: typeof import('./tags.js');
  qr: typeof import('./qr.js');
  tagui: typeof import('./tagui.js');
  model: typeof import('./model.js');
  canon: typeof import('./canon.js');
  ops: typeof import('./ops.js');
  history: typeof import('./history.js');
  paste: typeof import('./paste.js');
  migrate: typeof import('./migrate.js');
  validate: typeof import('./validate.js');
  codec: typeof import('./codec.js');
  importer: typeof import('./importer.js');
  merge: typeof import('./merge.js');
  store: typeof import('./store.js');
  text: typeof import('./text.js');
  songbook: typeof import('./songbook.js');
  backup: typeof import('./backup.js');
  persist: typeof import('./persist.js');
  dom: typeof import('./dom.js');
  demo: typeof import('./demo.js');
  pwa: typeof import('./pwa.js');
  sync: typeof import('./sync.js');
  auth: typeof import('./auth.js');
  gh: typeof import('./gh.js');
  gauth: typeof import('./gauth.js');
  gdrive: typeof import('./gdrive.js');
  libs: typeof import('./libs.js');
  moveui: typeof import('./moveui.js');
  bands: typeof import('./bands.js');
  actions: typeof import('./actions.js');
  aiconnect: typeof import('./aiconnect.js');
  ghui: typeof import('./ghui.js');
  aiui: typeof import('./aiui.js');
  webmcp: typeof import('./webmcp.js');
  theme: typeof import('./theme.js');
}

declare var LC: LCNamespace;
declare var module: { exports: unknown } | undefined;

/** Píseň (kap. 2.1 technického plánu). Neznámá pole se zachovávají. */
interface Song {
  id: string;
  t: string;
  n?: string;
  nb?: string;
  u: number;
  nx: number;
  f?: number;
  o?: string;
  p: Part[];
  r: Record<string, Line>;
  a: Record<string, Variant>;
  c?: Combo[];
  ui?: UiState;
  /** štítky (docs/url-format.md kap. 2) */
  g?: string[];
  /** jazyk písně pro počet slabik, výchozí cs se nezapisuje (docs/url-format.md kap. 2b) */
  lg?: string;
  /** režim důrazných slabik (kap. 2b) */
  st?: number;
  /** počet slabik u řádků zapnutý (kap. 2b) */
  sy?: number;
  /** akordy v této písni schované (kap. 2c) */
  kh?: number;
  [extra: string]: unknown;
}
interface Part { i: string; t: string; r: string[]; [extra: string]: unknown }
/** Akordy nad textem: [pozice v textu (kódové body), akord] (kap. 2a). */
type Chords = [number, string][];
interface Line { m: string; v: string[]; d?: number; k?: Chords; [extra: string]: unknown }
/** `sy` = ruční počet slabik [n, otisk kostry textu] (kap. 2b). */
interface Variant { x: string; h?: number; n?: string; nb?: string; hb?: string[]; k?: Chords; sy?: [number, string]; [extra: string]: unknown }
interface Combo { i: string; t: string; h?: number; n?: string; nb?: string; m: Record<string, string>; hb?: string[]; [extra: string]: unknown }
interface UiState { w?: 'e' | 'f' | 'r'; s?: string; d?: string[] }
