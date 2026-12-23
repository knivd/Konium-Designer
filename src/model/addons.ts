/**
 * Add-ons (R28): scripts, component libraries and colour themes published by their authors
 * to the library's public repository, listed from inside the program and installed in the
 * browser. They are kept
 * as the parts are: a folder each in the repository, written by the library's service alone, and
 * given to the public domain. This file is the form they take, shared by the program and the
 * service (cloudflare/library), so that both check one thing.
 *
 * In the repository:
 *   addons/index.json                 every add-on's entry, in one list (what the program shows)
 *   addons/<kind>/<key>/addon.json    one add-on's entry
 *   addons/script/<key>/script.js     a script's text
 *   addons/theme/<key>/theme.json     a colour theme
 *   addons/library/<key>/library.SchLib, library.PcbLib   a component library: symbols, footprints or both
 *
 * What comes from outside is hostile: an entry is rebuilt field by field, each on one line and
 * within its length; a script is text and nothing else (it runs only in the sandbox scripts run
 * in, and is shown to whoever installs it first); a theme is colours by name, each `#rrggbb`; a
 * library is read by the program's own readers, as any file opened is, before it is installed.
 */
import { CONTRIBUTOR, LIBRARY_LICENCE, MAX_NOTE, MIN_NOTE, oneLine, shownName } from './worldLibrary';

export type AddonKind = 'script' | 'library' | 'theme';
export const ADDON_KINDS: readonly AddonKind[] = ['script', 'library', 'theme'];
/** The kinds whose own file is one text. */
export type TextKind = Exclude<AddonKind, 'library'>;
/** Each kind's name in a sentence's place, of several, and in a window's title. */
export const KIND_NAMES: Record<AddonKind, { one: string; many: string; title: string }> = {
  script: { one: 'Script', many: 'Scripts', title: 'Script' },
  library: { one: 'Component library', many: 'Component libraries', title: 'Component Library' },
  theme: { one: 'Colour theme', many: 'Colour themes', title: 'Colour Theme' },
};
/** An add-on's own file, beside its entry. */
export const ADDON_FILE: Record<TextKind, string> = { script: 'script.js', theme: 'theme.json' };
/** A component library's files in the repository: symbols, footprints. */
export const LIBRARY_PARTS = { sch: 'library.SchLib', pcb: 'library.PcbLib' } as const;
export type LibraryPart = keyof typeof LIBRARY_PARTS;
export const LIBRARY_ORDER: readonly LibraryPart[] = ['sch', 'pcb'];
export const ADDON_ENTRY = 'addon.json', ADDON_INDEX = 'addons/index.json';
export const addonFolder = (kind: AddonKind, key: string): string => `addons/${kind}/${key}`;
export const ADDON_LICENCE = LIBRARY_LICENCE;

/** An add-on's key: what its name comes to in lower-case Latin letters and digits, its words joined by hyphens (3 to 48 characters). */
export const ADDON_KEY = /^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$/;
export function addonKey(name: string): string {
  return name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48).replace(/-+$/, '');
}

export const MIN_ADDON_NAME = 3, MAX_ADDON_NAME = 60;
/** A script's text and a theme's file at most, in bytes; the whole list's; how many add-ons one list holds. */
export const MAX_SCRIPT = 100 * 1024, MAX_THEME = 24 * 1024, MAX_LIBRARY = 4 * 1024 * 1024, MAX_INDEX = 2 * 1024 * 1024, ADDONS_MOST = 4000;

/** What a script works on, by the names it speaks of. */
export type RunsOn = 'board' | 'sheet' | 'both' | '';
export function scriptRunsOn(code: string): RunsOn {
  const bare = code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const board = /\bboard\s*\./.test(bare), sheet = /\bsheet\s*\./.test(bare);
  return board && sheet ? 'both' : sheet ? 'sheet' : board ? 'board' : '';
}

/** One of a component library's files: which it is, what its library is called, its length, and git's own name for its content (SHA-1), which what is fetched is held to. */
export interface AddonFile { part: LibraryPart; called: string; size: number; git: string; holds: number }

/** An add-on as the library lists it. */
export interface AddonEntry {
  kind: AddonKind; key: string; name: string;
  /** What it does, in a line. */
  summary: string;
  /** Who published it: the contributor's number, and the name they chose to show ('' for none). */
  by: string; author: string;
  /** When this revision was published (ISO), and which it is (1 for the first). */
  published: string; revision: number;
  licence: string;
  /** The program's version it was published from ('' when not said). */
  app: string;
  /** Its file's length in bytes, and its SHA-256 (hex): what is fetched is held to them. A library's: its files' lengths together, and '' (each file has its own below). */
  size: number; sha256: string;
  /** A script's: the kind of document it works on. */
  runsOn?: RunsOn;
  /** A component library's: its files. */
  files?: AddonFile[];
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** A name as the library takes it: one line, without the marks a repository's site reads as its own. */
export const addonName = (s: unknown): string => oneLine(str(s)).replace(/[<>@#`]/g, '').slice(0, MAX_ADDON_NAME).trim();
export const addonSummary = (s: unknown): string => oneLine(str(s)).replace(/[<>`]/g, '').slice(0, MAX_NOTE).trim();

/** What stands in the way of a name and a summary, in words for whoever typed them. */
export function describedProblems(name: unknown, summary: unknown): string[] {
  const out: string[] = [];
  const n = addonName(name), s = addonSummary(summary);
  if (n.length < MIN_ADDON_NAME) out.push(`Its name needs ${MIN_ADDON_NAME} characters at least`);
  else if (!ADDON_KEY.test(addonKey(n))) out.push('Its name needs three Latin letters or digits at least: its address in the library is made from them');
  if (s.length < MIN_NOTE) out.push(`Say in a line what it does (${MIN_NOTE} characters at least)`);
  return out;
}

/** A library's own name as a file: one line, no path, its extension its kind's. */
export function libraryCalled(part: LibraryPart, v: unknown): string {
  const base = oneLine(str(v)).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\.(schlib|pcblib|lib)$/i, '').replace(/^[\s.]+|[\s.]+$/g, '').slice(0, 80).trim();
  return base ? `${base}${part === 'sch' ? '.SchLib' : '.PcbLib'}` : '';
}
/** What a published library says of its files, checked: symbols first, each once; null when it says nothing sound. */
export function readAddonFiles(v: unknown): AddonFile[] | null {
  if (!Array.isArray(v) || !v.length || v.length > LIBRARY_ORDER.length) return null;
  const out: AddonFile[] = [];
  for (const raw of v) {
    const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const part = LIBRARY_ORDER.find((p) => p === o.part), size = Number(o.size), holds = Number(o.holds), git = str(o.git);
    const called = part ? libraryCalled(part, o.called) : '';
    if (!part || !called || out.some((f) => f.part === part) || !Number.isInteger(size) || size < 512 || size > MAX_LIBRARY || !/^[0-9a-f]{40}$/.test(git) || !Number.isInteger(holds) || holds < 0 || holds > 100_000) return null;
    out.push({ part, called, size, git, holds });
  }
  return out.sort((a, b) => LIBRARY_ORDER.indexOf(a.part) - LIBRARY_ORDER.indexOf(b.part));
}

/** An entry read from outside: rebuilt from checked values, or null when it is no entry. */
export function readAddon(v: unknown): AddonEntry | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const kind = ADDON_KINDS.find((k) => k === o.kind);
  const key = str(o.key), name = addonName(o.name), by = str(o.by), published = str(o.published), sha256 = str(o.sha256);
  const revision = Number(o.revision), size = Number(o.size);
  if (!kind || !ADDON_KEY.test(key) || name.length < MIN_ADDON_NAME || !CONTRIBUTOR.test(by)) return null;
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(published) || !Number.isInteger(revision) || revision < 1 || revision > 100_000) return null;
  const files = kind === 'library' ? readAddonFiles(o.files) : null;
  if (kind === 'library' ? !files : !Number.isInteger(size) || size < 1 || size > Math.max(MAX_SCRIPT, MAX_THEME) || !/^[0-9a-f]{64}$/.test(sha256)) return null;
  const runsOn = (['board', 'sheet', 'both', ''] as RunsOn[]).find((r) => r === o.runsOn);
  return {
    kind, key, name, summary: addonSummary(o.summary), by, author: shownName(o.author), published, revision,
    licence: /^[\w.-]{1,20}$/.test(str(o.licence)) ? str(o.licence) : '', app: /^[\w.]{1,20}$/.test(str(o.app)) ? str(o.app) : '',
    size: files ? files.reduce((n, f) => n + f.size, 0) : size, sha256: files ? '' : sha256,
    ...(kind === 'script' ? { runsOn: runsOn ?? '' } : {}), ...(files ? { files } : {}),
  };
}

/** The list read from outside: the entries that are entries, each kind and key once. */
export function readAddonIndex(v: unknown): AddonEntry[] {
  const list = v && typeof v === 'object' && Array.isArray((v as { addons?: unknown }).addons) ? (v as { addons: unknown[] }).addons : [];
  const out: AddonEntry[] = [], seen = new Set<string>();
  for (const raw of list.slice(0, ADDONS_MOST * 2)) {
    const e = readAddon(raw);
    if (!e || seen.has(`${e.kind}/${e.key}`)) continue;
    seen.add(`${e.kind}/${e.key}`);
    out.push(e);
    if (out.length >= ADDONS_MOST) break;
  }
  return out;
}

/** The list as the repository keeps it: by kind, then by key, one entry to a few lines. */
export function addonIndexText(list: AddonEntry[]): string {
  const sorted = list.slice().sort((a, b) => (a.kind === b.kind ? (a.key < b.key ? -1 : a.key > b.key ? 1 : 0) : ADDON_KINDS.indexOf(a.kind) - ADDON_KINDS.indexOf(b.kind)));
  return `${JSON.stringify({ addons: sorted }, null, 1)}\n`;
}

const bytesOf = (s: string): number => new TextEncoder().encode(s).byteLength;

/* ─── A script ────────────────────────────────────────────────────────────────────────── */

/** Characters that hide or reorder what is read: a script with them is not what it looks like. */
const HIDDEN = /[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff\ufff9-\ufffb]/;
/** Control characters other than a tab and the ends of lines. */
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/;

/** A script's text as the library keeps it: its line ends one kind, its own name line taken off (the entry has the name). */
export function scriptText(code: unknown): string {
  return str(code).replace(/\r\n?/g, '\n').replace(/^\/\/ @name .*\n/, '').replace(/\s+$/, '') + '\n';
}

export function scriptProblems(code: unknown): string[] {
  if (typeof code !== 'string') return ['Not a script'];
  const text = scriptText(code);
  const out: string[] = [];
  if (text.trim().length < 10) out.push('The script is empty');
  if (bytesOf(text) > MAX_SCRIPT) out.push(`The script is too long for the library (${Math.round(MAX_SCRIPT / 1024)} KB at most)`);
  if (CONTROL.test(text)) out.push('The script has control characters in it: a script is plain text');
  if (HIDDEN.test(text)) out.push('The script has characters that hide or reorder text: take them out, so that what is read is what runs');
  return out;
}

/* ─── A colour theme ──────────────────────────────────────────────────────────────────── */

/** A colour theme: the editors' colours by their settings' names, the board layers' by their numbers, and the interface it goes with. */
export interface ColourTheme {
  name: string;
  /** The interface it was made in, when it matters to it. */
  ui?: 'classic' | 'dark';
  colours: Record<string, string>;
  layers: Record<string, string>;
}
export const THEME_MARK = 'colour-theme';
export const THEME_MOST = 300;
const HEX = /^#[0-9a-f]{6}$/i, COLOUR_KEY = /^[A-Za-z][A-Za-z0-9]{1,47}$/, LAYER_KEY = /^\d{1,5}$/;

function colourMap(v: unknown, key: RegExp): { map: Record<string, string>; bad: number } {
  const map: Record<string, string> = {};
  let bad = 0;
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    for (const [k, c] of Object.entries(v as Record<string, unknown>)) {
      if (key.test(k) && typeof c === 'string' && HEX.test(c) && Object.keys(map).length < THEME_MOST) map[k] = c.toLowerCase(); else bad++;
    }
  } else if (v !== undefined) bad++;
  return { map, bad };
}

/** A theme read from outside (a file, the library): rebuilt from checked values. */
export function cleanTheme(v: unknown): ColourTheme {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const ui = o.ui === 'classic' || o.ui === 'dark' ? o.ui : undefined;
  return { name: addonName(o.name), ...(ui ? { ui } : {}), colours: colourMap(o.colours, COLOUR_KEY).map, layers: colourMap(o.layers, LAYER_KEY).map };
}

export function themeProblems(v: unknown): string[] {
  if (!v || typeof v !== 'object' || (v as { konium?: unknown }).konium !== THEME_MARK) return ['Not a Konium Designer colour theme'];
  const o = v as Record<string, unknown>;
  const c = colourMap(o.colours, COLOUR_KEY), l = colourMap(o.layers, LAYER_KEY);
  const out: string[] = [];
  if (c.bad || l.bad) out.push('The theme holds something other than colours by name (each colour is written #rrggbb)');
  if (!Object.keys(c.map).length && !Object.keys(l.map).length) out.push('The theme changes no colour');
  if (o.ui !== undefined && o.ui !== 'classic' && o.ui !== 'dark') out.push('The theme names an interface this program has not');
  return out;
}

/** A theme's file: its colours in the order of their names, so that the same theme is the same text. */
export function themeText(t: ColourTheme): string {
  const sorted = (m: Record<string, string>, num = false) => Object.fromEntries(Object.entries(m).sort(([a], [b]) => (num ? Number(a) - Number(b) : a < b ? -1 : a > b ? 1 : 0)));
  return `${JSON.stringify({ konium: THEME_MARK, name: addonName(t.name), ...(t.ui ? { ui: t.ui } : {}), colours: sorted(t.colours), layers: sorted(t.layers, true) }, null, 1)}\n`;
}

/** A theme's text parsed: the theme, or what is wrong with it. */
export function readTheme(text: string): { theme: ColourTheme | null; problems: string[] } {
  if (bytesOf(text) > MAX_THEME) return { theme: null, problems: [`The theme is too long (${Math.round(MAX_THEME / 1024)} KB at most)`] };
  let v: unknown;
  try { v = JSON.parse(text); } catch { return { theme: null, problems: ['Not a Konium Designer colour theme'] }; }
  const problems = themeProblems(v);
  return { theme: problems.length ? null : cleanTheme(v), problems };
}

/** What is wrong with an add-on's own file, as text, by its kind; and the text as the library keeps it. */
export function contentProblems(kind: TextKind, text: unknown): string[] {
  if (typeof text !== 'string') return ['Nothing to publish'];
  return kind === 'script' ? scriptProblems(text) : readTheme(text).problems;
}
export function contentText(kind: TextKind, text: string, name: string): string {
  if (kind === 'script') return scriptText(text);
  const t = readTheme(text).theme;
  return t ? themeText({ ...t, name }) : '';
}

/** SHA-256 of a text's bytes, in hex. */
export async function sha256Hex(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/* ─── A component library ─────────────────────────────────────────────────────────────── */

/** A compound file's first eight bytes, as .SchLib and .PcbLib files start. */
const COMPOUND = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
export const isCompound = (b: Uint8Array): boolean => COMPOUND.every((v, i) => b[i] === v);

/** What stands in the way of a library file, before anything of it is read. */
export function libraryFileProblems(part: LibraryPart, bytes: Uint8Array): string[] {
  const what = part === 'sch' ? 'symbol library' : 'footprint library';
  if (!isCompound(bytes)) return [`The ${what} is not a .${part === 'sch' ? 'SchLib' : 'PcbLib'} file`];
  return bytes.byteLength > MAX_LIBRARY ? [`The ${what} is too large for the library (${MAX_LIBRARY / 1024 / 1024} MB at most)${part === 'pcb' ? ': lighter 3D bodies, or fewer, would do' : ''}`] : [];
}

/** Git's name for a file's content: the SHA-1 of "blob <length>", a zero byte and the content, in hex. */
export async function gitBlobHex(bytes: Uint8Array): Promise<string> {
  const head = new TextEncoder().encode(`blob ${bytes.byteLength}\0`), all = new Uint8Array(head.length + bytes.byteLength);
  all.set(head); all.set(bytes, head.length);
  const d = await crypto.subtle.digest('SHA-1', all);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
