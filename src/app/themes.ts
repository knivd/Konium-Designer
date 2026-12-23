/**
 * Colour themes (R28): the editors' colours as one named thing, kept in this browser, applied in
 * one step, saved as a file and published as an add-on. A theme is every colour that differs from
 * Konium Designer's own: the colour settings by name and the board layers' by number. Applying one
 * puts every colour back to Konium Designer's own first, so nothing of the theme before is left.
 */
import { signal } from '@preact/signals';
import { readLocal, writeLocal } from '../core/storage';
import { DEFAULTS, settings, updateSettings, type Settings } from '../core/settings';
import { cleanTheme, themeText, type ColourTheme } from '../model/addons';

const KEY = 'themes';
const HEX = /^#[0-9a-f]{6}$/i;

/** The settings that are colours: every one whose own value is a colour. */
export const themeKeys = (): string[] => Object.keys(DEFAULTS).filter((k) => { const v = (DEFAULTS as unknown as Record<string, unknown>)[k]; return typeof v === 'string' && HEX.test(v); });

/** The text editor's colours: Preferences uses them, or the interface's own (textColours). */
const isText = (key: string): boolean => /^text[A-Z]/.test(key);

export interface KeptTheme { id: string; theme: ColourTheme }

function load(): KeptTheme[] {
  try {
    const v = JSON.parse(readLocal(KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((t): t is KeptTheme => !!t && typeof t.id === 'string' && !!t.theme).map((t) => ({ id: t.id, theme: cleanTheme(t.theme) })).filter((t) => t.theme.name) : [];
  } catch { return []; }
}

/** The themes kept in this browser (made here, read from files, installed from the library). */
export const keptThemes = signal<KeptTheme[]>(load());
function keep(list: KeptTheme[]): void { keptThemes.value = list; writeLocal(KEY, JSON.stringify(list)); }

/** The colours in use, as a theme: what differs from Konium Designer's own. */
export function coloursInUse(name: string): ColourTheme {
  const colours: Record<string, string> = {};
  const now = settings as unknown as Record<string, unknown>, own = DEFAULTS as unknown as Record<string, unknown>;
  for (const k of themeKeys()) {
    // (the text editor's colours count only while they are in use in place of the interface's own)
    if (isText(k) && settings.textColours !== 'custom') continue;
    const v = now[k]; if (typeof v === 'string' && HEX.test(v) && v.toLowerCase() !== String(own[k]).toLowerCase()) colours[k] = v.toLowerCase();
  }
  return cleanTheme({ name, colours, layers: settings.layerColours });
}

/** The settings a theme comes to: every colour, the theme's where it names one and Konium Designer's own elsewhere. */
export function themePatch(t: ColourTheme): Partial<Settings> {
  const patch: Record<string, unknown> = {};
  const own = DEFAULTS as unknown as Record<string, unknown>;
  for (const k of themeKeys()) patch[k] = t.colours[k] ?? own[k];
  patch.layerColours = { ...t.layers };
  patch.textColours = Object.keys(t.colours).some((k) => isText(k) && k in own) ? 'custom' : 'theme';
  if (t.ui) patch.theme = t.ui;
  return patch as Partial<Settings>;
}
export function applyTheme(t: ColourTheme): void { updateSettings(themePatch(t)); }
/** Konium Designer's own colours again. */
export function ownColours(): void { updateSettings(themePatch({ name: '', colours: {}, layers: {} })); }

const same = (a: Record<string, string>, b: Record<string, string>): boolean => { const ka = Object.keys(a); return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]); };
/** Whether the colours in use are this theme's (colours it names that this program has not are passed over). */
export function themeInUse(t: ColourTheme): boolean {
  const now = coloursInUse(''), keys = new Set(themeKeys());
  const mine = Object.fromEntries(Object.entries(t.colours).filter(([k, v]) => keys.has(k) && v !== String((DEFAULTS as unknown as Record<string, unknown>)[k]).toLowerCase()));
  return same(now.colours, mine) && same(now.layers, t.layers);
}
/** How many colours a theme changes. */
export const themeCount = (t: ColourTheme): number => Object.keys(t.colours).length + Object.keys(t.layers).length;

/** A name not yet taken among the kept themes. */
export function freeThemeName(want: string): string {
  const taken = new Set(keptThemes.value.map((t) => t.theme.name.toLowerCase()));
  if (!taken.has(want.toLowerCase())) return want;
  for (let i = 2; ; i++) { const n = `${want} ${i}`; if (!taken.has(n.toLowerCase())) return n; }
}

/** Keep a theme (in place of the one with that id, when there is one); its id back. */
export function keepTheme(theme: ColourTheme, id?: string): string {
  const list = keptThemes.value.slice();
  const i = id ? list.findIndex((t) => t.id === id) : -1;
  if (i >= 0) { list[i] = { id: list[i]!.id, theme: cleanTheme(theme) }; keep(list); return list[i]!.id; }
  const made = `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  list.unshift({ id: made, theme: cleanTheme(theme) });
  keep(list);
  return made;
}
export function deleteTheme(id: string): void { keep(keptThemes.value.filter((t) => t.id !== id)); }
export function forgetThemesForTest(): void { keptThemes.value = []; }

export const THEME_EXT = '.konium-theme.json';
/** A theme's file: its name and its text. */
export function themeFile(t: ColourTheme): { name: string; text: string } {
  const safe = t.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Theme';
  return { name: `${safe}${THEME_EXT}`, text: themeText(t) };
}

/** The colours a theme shows itself by: a few of its layers', then of its others. */
export function themeSwatches(t: ColourTheme, most = 14): { name: string; colour: string }[] {
  const out: { name: string; colour: string }[] = [];
  for (const [k, c] of Object.entries(t.layers).sort(([a], [b]) => Number(a) - Number(b))) out.push({ name: `Layer ${k}`, colour: c });
  for (const [k, c] of Object.entries(t.colours).sort(([a], [b]) => (a < b ? -1 : 1))) out.push({ name: k, colour: c });
  return out.slice(0, most);
}
