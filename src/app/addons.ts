/**
 * Add-ons in the program (R28): the library's list as last read, what of it is installed in this
 * browser, and the steps between the two. A script installed becomes one of your scripts (Tools ›
 * Scripts) and runs where every script runs: in the sandbox, on a copy of the document in front.
 * A colour theme installed is kept with your themes and applied. A component library installed is
 * among the installed libraries (Libraries... › Installed), under the names its files had.
 */
import { signal } from '@preact/signals';
import { readLocal, writeLocal } from '../core/storage';
import { ADDON_KEY, ADDON_KINDS, readTheme, type AddonEntry, type AddonKind, type LibraryPart } from '../model/addons';
import { addonFiles, addonList, addonText, withdrawAddon, type LibraryFile } from '../platform/addonService';
import { LibraryError } from '../platform/libraryService';
import { OFFLINE_NOTE, mayConnect } from '../platform/network';
import { freeName, saveScript, userScripts } from '../scripting/store';
import { applyTheme, freeThemeName, keepTheme, keptThemes } from './themes';
import { installedLibs, installedPcbLibs } from './dialogs/PlacePart';

const KEY = 'addons';

/**
 * An add-on installed here: which revision, whose, and which script or theme of yours it became (a
 * library's: the names of its files among the installed libraries, one to a line). Whose it is
 * matters: a name taken out of the library may come to somebody else, whose add-on is another one.
 */
export interface Installed { kind: AddonKind; key: string; by: string; revision: number; published: string; id: string }

function load(): Installed[] {
  try {
    const v = JSON.parse(readLocal(KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((i): i is Installed => !!i && ADDON_KINDS.includes(i.kind) && [i.key, i.by, i.published, i.id].every((v) => typeof v === 'string') && Number.isInteger(i.revision))
      .map((i) => ({ kind: i.kind, key: i.key, by: i.by, revision: i.revision, published: i.published, id: i.id })) : [];
  } catch { return []; }
}
export const installedAddons = signal<Installed[]>(load());
function keep(list: Installed[]): void { installedAddons.value = list; writeLocal(KEY, JSON.stringify(list)); }

const libsOf = (part: 'sch' | 'pcb') => (part === 'sch' ? installedLibs : installedPcbLibs);
const partOf = (name: string): 'sch' | 'pcb' => (/\.pcblib$/i.test(name) ? 'pcb' : 'sch');
const hasLib = (name: string): boolean => libsOf(partOf(name)).value.some((f) => f.name.toLowerCase() === name.toLowerCase());
const stillHere = (i: Installed): boolean => (i.kind === 'script' ? userScripts.value.some((s) => s.id === i.id) : i.kind === 'theme' ? keptThemes.value.some((t) => t.id === i.id) : i.id.split('\n').some(hasLib));

/** The installed copy of an add-on, while the script, theme or library it became is still here. */
export function installedOf(e: Pick<AddonEntry, 'kind' | 'key' | 'by'>): Installed | undefined {
  const i = installedAddons.value.find((x) => x.kind === e.kind && x.key === e.key && x.by === e.by);
  return i && stillHere(i) ? i : undefined;
}
/** The library has a later one than the copy here, by the same author. */
export function newerThanHere(e: AddonEntry): boolean {
  const i = installedOf(e);
  return !!i && Date.parse(e.published) > Date.parse(i.published);
}
function noteInstalled(e: AddonEntry, id: string): void {
  keep([...installedAddons.value.filter((x) => !(x.kind === e.kind && x.key === e.key)), { kind: e.kind, key: e.key, by: e.by, revision: e.revision, published: e.published, id }]);
}
/** One's own script or theme published: this copy is that revision. */
export const notePublished = noteInstalled;
export function forgetInstalled(e: Pick<AddonEntry, 'kind' | 'key'>): void { keep(installedAddons.value.filter((x) => !(x.kind === e.kind && x.key === e.key))); }
export function forgetAddonsForTest(): void { installedAddons.value = []; catalogue.value = { state: 'idle', commit: '', list: [], error: '' }; texts.clear(); libraries.clear(); }

/**
 * The add-on the app was opened with (konium.app/app/?addon=<kind>/<key>, where an add-on's public
 * page leads): Tools › Add-ons opens with its card shown. Nothing is installed by that.
 */
export const addonAsked = signal('');
/** What an address's query asks for: "<kind>/<key>", '' for the panel alone, null when it asks for no add-on. */
export function askedAddon(search: string): string | null {
  let v: string | null = null;
  try { v = new URLSearchParams(search).get('addon'); } catch { /* none */ }
  if (v === null) return null;
  const [kind, key, more] = v.split('/');
  return more === undefined && ADDON_KINDS.some((k) => k === kind) && ADDON_KEY.test(key ?? '') ? v : '';
}

/** The library's list as last read. */
export interface Catalogue { state: 'idle' | 'asking' | 'ready' | 'off' | 'error'; commit: string; list: AddonEntry[]; error: string }
export const catalogue = signal<Catalogue>({ state: 'idle', commit: '', list: [], error: '' });

const say = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Read the list (again). What was listed stays shown while it is asked for, and when it can't be had. */
export async function readCatalogue(f: typeof fetch = fetch): Promise<void> {
  const had = catalogue.value;
  if (!mayConnect('library')) { catalogue.value = { ...had, state: 'off', error: OFFLINE_NOTE }; return; }
  catalogue.value = { ...had, state: 'asking', error: '' };
  try {
    const l = await addonList(f);
    catalogue.value = { state: 'ready', commit: l.commit, list: l.addons, error: '' };
  } catch (e) { catalogue.value = { ...had, state: 'error', error: say(e) }; }
}

/** An add-on's file, fetched once for each revision of it. */
const texts = new Map<string, string>();
export async function fetchAddon(e: AddonEntry, f: typeof fetch = fetch): Promise<string> {
  const k = `${e.kind}/${e.key}@${e.sha256}`;
  const had = texts.get(k);
  if (had !== undefined) return had;
  const text = await addonText(e, catalogue.value.commit, f);
  texts.set(k, text);
  return text;
}

/** A component library's files, fetched once for each revision of it (the last few looked into are kept). */
const libraries = new Map<string, LibraryFile[]>();
export async function fetchLibrary(e: AddonEntry, f: typeof fetch = fetch): Promise<LibraryFile[]> {
  const k = `${e.key}@${(e.files ?? []).map((x) => x.git).join('+')}`;
  const had = libraries.get(k);
  if (had) return had;
  const files = await addonFiles(e, catalogue.value.commit, f);
  libraries.set(k, files);
  if (libraries.size > 4) libraries.delete(libraries.keys().next().value!);
  return files;
}

/** A name not taken among the installed libraries of its kind. */
function freeLibName(part: LibraryPart, want: string): string {
  if (!hasLib(want)) return want;
  const m = /^(.*?)(\.[A-Za-z]+)$/.exec(want)!;
  for (let i = 2; ; i++) { const n = `${m[1]} ${i}${m[2]}`; if (!libsOf(part).value.some((f) => f.name.toLowerCase() === n.toLowerCase())) return n; }
}

/** A component library from the library goes among the installed ones (an earlier revision's files give way to it); its files' names back. */
export function installLibrary(e: AddonEntry, files: LibraryFile[]): string[] {
  const had = installedOf(e);
  if (had) dropLibrary(had);
  const names: string[] = [];
  for (const f of files) {
    const name = freeLibName(f.part, f.called), l = libsOf(f.part);
    l.value = [...l.value, { name, bytes: f.bytes }];
    names.push(name);
  }
  noteInstalled(e, names.join('\n'));
  return names;
}
/** Take an installed component library's files out of the installed ones. */
export function dropLibrary(i: Installed): void {
  const names = new Set(i.id.split('\n').map((n) => n.toLowerCase()));
  for (const l of [installedLibs, installedPcbLibs]) if (l.value.some((f) => names.has(f.name.toLowerCase()))) l.value = l.value.filter((f) => !names.has(f.name.toLowerCase()));
}

/** Take one of one's own out of the library: it leaves the list here at once. The copy in this browser stays. */
export async function takeOut(e: AddonEntry, f: typeof fetch = fetch, now = Date.now()): Promise<void> {
  await withdrawAddon(e, f, now);
  const c = catalogue.value;
  catalogue.value = { ...c, list: c.list.filter((x) => !(x.kind === e.kind && x.key === e.key)) };
}

/** A script from the library becomes one of yours (its installed copy takes the new text when there is one); its id back. */
export function installScript(e: AddonEntry, text: string): string {
  const had = installedOf(e);
  const id = had ? saveScript({ id: had.id, name: userScripts.value.find((s) => s.id === had.id)?.name ?? e.name, code: text }) : saveScript({ name: freeName(e.name), code: text });
  noteInstalled(e, id);
  return id;
}

/** A colour theme from the library is kept with yours and applied; its id back. */
export function installTheme(e: AddonEntry, text: string): string {
  const r = readTheme(text);
  if (!r.theme) throw new LibraryError(`${e.name} can't be used as it is`, 0, r.problems);
  const had = installedOf(e);
  const name = had ? keptThemes.value.find((t) => t.id === had.id)?.theme.name ?? e.name : freeThemeName(e.name);
  const theme = { ...r.theme, name };
  const id = keepTheme(theme, had?.id);
  applyTheme(theme);
  noteInstalled(e, id);
  return id;
}
