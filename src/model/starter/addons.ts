/**
 * The first add-ons (R28): scripts and colour themes published in the library by Konium Designer
 * itself, so that it opens with something of use in it. They stand there as anybody's do: given to
 * the public domain, shown whole before they are installed. They are not in the program: this file
 * is what is put in the library's repository with the release (tests/tools/addons/first.ts writes
 * it), and tests/firstAddons.test.ts runs each script on the demo design.
 */
import { ADDON_LICENCE, addonKey, contentText, scriptRunsOn, sha256Hex, themeText, type AddonEntry, type TextKind } from '../addons';
import { STARTER_BY, STARTER_PUBLISHER } from './published';

export interface FirstAddon { kind: TextKind; name: string; summary: string; text: string }

const script = (name: string, summary: string, text: string): FirstAddon => ({ kind: 'script', name, summary, text });
const theme = (name: string, summary: string, layers: Record<number, string>, colours: Record<string, string>): FirstAddon =>
  ({ kind: 'theme', name, summary, text: themeText({ name, layers: Object.fromEntries(Object.entries(layers).map(([k, v]) => [k, v])), colours }) });

export const FIRST_ADDONS: FirstAddon[] = [
  script('Hole sizes in use', 'Every hole on the board by its diameter: how many, in pads or vias, plated or not. Prints a table and saves it as a CSV file.',
    `// Every hole on the board by its diameter: how many, whose, and whether plated.
// To hold against the drill sizes your board house stocks.
const sizes = new Map();
const count = (diameter, what) => {
  const key = diameter.toFixed(3) + '|' + what;
  sizes.set(key, (sizes.get(key) || 0) + 1);
};
for (const v of board.vias) count(v.hole, 'via');
for (const p of board.pads) if (p.hole > 0) count(p.hole, p.plated ? 'pad, plated' : 'pad, not plated');

if (!sizes.size) print('No holes on this board.');
const rows = [...sizes].map(([key, n]) => { const [d, what] = key.split('|'); return [d, what, n]; });
rows.sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1));
for (const [d, what, n] of rows) print(d + ' mm  ' + what + '  ' + n);
if (rows.length) {
  print(new Set(rows.map((r) => r[0])).size + ' different sizes');
  output.csv(board.name + '-holes.csv', [['Hole (mm)', 'In', 'Count'], ...rows]);
}
`),
  script('Tracks thinner than a width', 'Finds the tracks and arcs of the board that are thinner than a width you set, lists them by net and selects them.',
    `// Finds the tracks and arcs thinner than this, lists them by net and selects them.
const least = 0.2;                 // mm; or mil(8)

const thin = [...board.tracks, ...board.arcs].filter((t) => t.net && !t.component && t.width < least - 0.0005);
const nets = new Map();
for (const t of thin) {
  const had = nets.get(t.net) || { pieces: 0, thinnest: Infinity };
  nets.set(t.net, { pieces: had.pieces + 1, thinnest: Math.min(had.thinnest, t.width) });
}
for (const [net, n] of [...nets].sort((a, b) => a[1].thinnest - b[1].thinnest)) {
  print(net + ': ' + n.pieces + (n.pieces === 1 ? ' piece' : ' pieces') + ', the thinnest ' + n.thinnest.toFixed(3) + ' mm');
}
print(thin.length ? thin.length + ' selected' : 'Nothing on a net is thinner than ' + least + ' mm.');
board.select(thin);
`),
  script('Remove vias stacked on each other', 'Where two or more vias of one net stand on the same spot, keeps the largest and removes the others. Vias of different nets are only reported.',
    `// Vias on the same spot: of one net, the largest stays and the others go.
// Vias of different nets on one spot are a short: they are named, and left for you.
const near = 0.01;                 // mm: closer than this is the same spot

const left = [...board.vias].sort((a, b) => b.diameter - a.diameter);
const kept = [];
let removed = 0;
for (const v of left) {
  const under = kept.find((k) => Math.hypot(k.x - v.x, k.y - v.y) < near);
  if (!under) { kept.push(v); continue; }
  if (under.net === v.net) { v.remove(); removed++; continue; }
  print('Different nets on one spot at ' + v.x.toFixed(2) + ', ' + v.y.toFixed(2) + ': ' + (under.net || 'no net') + ' and ' + (v.net || 'no net'));
  kept.push(v);
}
print(removed ? removed + (removed === 1 ? ' via' : ' vias') + ' removed' : 'No vias of one net are stacked.');
`),
  script('Sheet: parts with no footprint', 'Lists the parts of the sheet that have no footprint, by designator, and selects them.',
    `// The sheet's parts that have no footprint yet, listed and selected.
const without = sheet.parts.filter((p) => !p.footprint);
const byName = (a, b) => a.designator.localeCompare(b.designator, 'en', { numeric: true });
for (const p of [...without].sort(byName)) print(p.designator + '  ' + (p.comment || p.libRef));
print(without.length ? without.length + ' of ' + sheet.parts.length + ' selected' : 'Every part has a footprint.');
sheet.select(without);
`),
  script('Sheet: values written one way', 'Writes the values of resistors, capacitors and inductors one way: 4K7 as 4.7k, 0.1uF as 100nF, 10 k as 10k. Prints each change.',
    `// The values of R, C and L parts written one way: 4K7 -> 4.7k, 0.1uF -> 100nF, 10 k -> 10k.
// What it cannot read as a value it leaves as it is. One Undo takes it all back.
const kinds = { R: '', C: 'F', L: 'H' };
const powers = { p: 1e-12, n: 1e-9, u: 1e-6, '\\u00b5': 1e-6, '\\u03bc': 1e-6, m: 1e-3, '': 1, k: 1e3, K: 1e3, M: 1e6, G: 1e9 };
const steps = { R: [['M', 1e6], ['k', 1e3], ['', 1], ['m', 1e-3]], C: [['uF', 1e-6], ['nF', 1e-9], ['pF', 1e-12]], L: [['H', 1], ['mH', 1e-3], ['uH', 1e-6], ['nH', 1e-9]] };

function written(kind, text) {
  let s = text.trim().replace(/\\s+(?=[pnu\\u00b5\\u03bcmkKMGRrFHh\\u03a9\\u2126]|ohm)/, '').replace(/(ohms?|\\u03a9|\\u2126)$/i, '');
  if (kinds[kind]) s = s.replace(new RegExp(kinds[kind] + '$', 'i'), '');
  // 4k7, 4R7, 2u2: the letter stands where the point would
  const inside = /^(\\d+)([pnu\\u00b5\\u03bcmkKMGRr])(\\d+)$/.exec(s), plain = /^(\\d+(?:\\.\\d+)?|\\.\\d+)([pnu\\u00b5\\u03bcmkKMGRr]?)$/.exec(s);
  const m = inside ? [inside[1] + '.' + inside[3], inside[2]] : plain ? [plain[1], plain[2]] : null;
  if (!m) return null;
  const letter = /[Rr]/.test(m[1]) ? '' : m[1];
  if (kind !== 'R' && letter === '') return null;       // a bare 100 on a capacitor could be pF or a code
  const value = Number(m[0]) * powers[letter];
  if (!(value > 0)) return null;
  const [unit, size] = steps[kind].find(([, z]) => value >= z * 0.9999999) || steps[kind][steps[kind].length - 1];
  return Number((value / size).toPrecision(6)) + unit;
}

let changed = 0;
for (const p of sheet.parts) {
  const kind = /^([RCL])\\d/.exec(p.designator);
  if (!kind || !p.comment) continue;
  // (what follows the value, as in "100nF 16V", stays as it is)
  const [, head, tail] = /^(\\S+(?:\\s+[pnu\\u00b5\\u03bcmkKMG]?(?:F|H|ohms?|\\u03a9|\\u2126|[kKMG])(?=\\s|$))?)(.*)$/.exec(p.comment.trim()) || [null, p.comment, ''];
  const now = written(kind[1], head);
  if (!now || now + tail === p.comment) continue;
  print(p.designator + ': ' + p.comment + ' -> ' + now + tail);
  p.setComment(now + tail);
  changed++;
}
print(changed ? changed + ' changed' : 'Nothing to change.');
`),
  theme('Told apart', 'The copper layers in the Okabe and Ito palette, which was chosen to be told apart with the common kinds of colour blindness.',
    { 1: '#d55e00', 32: '#56b4e9', 2: '#009e73', 3: '#cc79a7', 4: '#e69f00', 5: '#0072b2', 39: '#009e73', 40: '#cc79a7', 33: '#f0e442', 34: '#b3a93a', 35: '#a8a8a8', 36: '#7d7d7d', 37: '#7a5f8a', 38: '#5a4a68', 56: '#cc79a7', 57: '#e69f00', 74: '#d9d9d9' },
    { selectionColour: '#ffffff', pcbDrcMarkerColour: '#f0e442', pcbDrcDetailColour: '#f0e442', pcbConnectionColour: '#d9d9d9' }),
  theme('High contrast', 'Bright layers on black, white selection and cursors: for a poor screen, a bright room or a projector.',
    { 1: '#ff4040', 32: '#5a9bff', 2: '#ffc02e', 3: '#35e08a', 4: '#c86bff', 5: '#ff6ec7', 33: '#ffff4d', 34: '#ffb366', 56: '#ff66ff', 57: '#e08cff', 74: '#f0f0f0' },
    { pcbBackground: '#000000', pcbWorkspaceEnd: '#000000', pcbBoardColour: '#000000', pcbBoardLineColour: '#ffffff', pcbGridColour: '#6a6a6a', pcbGridColourLarge: '#9a9a9a', cursorColourPcb: '#ffffff', selectionColour: '#ffffff', pcbConnectionColour: '#ffffff' }),
  theme('Paper', 'The board on a light ground, with pale copper and dark silkscreen: for screenshots in documents and for printing.',
    { 1: '#dd7a6b', 32: '#93b8ea', 2: '#e0b050', 3: '#82c7a0', 4: '#b592d6', 5: '#dd94bb', 33: '#2b2b2b', 34: '#6b6357', 35: '#a9a9a4', 36: '#bdbdb8', 37: '#a98fc0', 38: '#8f97c0', 56: '#c23fae', 57: '#8a4fae', 74: '#8c8c86' },
    { pcbBackground: '#e9e6dc', pcbWorkspaceEnd: '#e9e6dc', pcbBoardColour: '#fbfaf5', pcbBoardLineColour: '#5a5a52', pcbGridColour: '#b9b5a6', pcbGridColourLarge: '#9a9686', cursorColourPcb: '#1e1e1e', selectionColour: '#0a7a5a', pcbHighlightColour: '#1e1e1e', pcbViaColour: '#8c8c86', pcbHoleColour: '#4a4a46', pcbConnectionColour: '#5a5a52', pcbDimLine1: '#5a5a52', pcbDimLine2: '#5a5a52' }),
];

/** An add-on's entry and its file as the library keeps them, published by Konium Designer itself. */
export async function firstEntry(a: FirstAddon, app: string, published: string): Promise<{ entry: AddonEntry; text: string }> {
  const text = contentText(a.kind, a.text, a.name);
  const entry: AddonEntry = {
    kind: a.kind, key: addonKey(a.name), name: a.name, summary: a.summary, by: STARTER_BY, author: STARTER_PUBLISHER, published, revision: 1, licence: ADDON_LICENCE, app,
    size: new TextEncoder().encode(text).byteLength, sha256: await sha256Hex(text), ...(a.kind === 'script' ? { runsOn: scriptRunsOn(text) } : {}),
  };
  return { entry, text };
}
