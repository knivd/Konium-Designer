/**
 * LTspice schematics as SchDocs: a grid step of LTspice's (16 units) is 100 mil here. Its symbols come
 * from their files (.asy) where they were given, else from this program's drawings of LTspice's general
 * ones, else as a box with a pin where each wire ends. Every part has a simulation model whose line in the
 * netlist is the one LTspice writes for it, so the sheet simulates here; the analyses go to the project's
 * simulation set-up, and the other directives (.param, .model, .ic …) to a model file a part of its own brings in.
 */
import { PropertyBag } from '../altium/props';
import { joinSchRecords } from '../altium/framing';
import { writeSchLib } from '../altium/schlib';
import { cfbPut, newEntry, writeCfb } from '../cfb/cfb';
import { storageStream } from '../altium/schdoc';
import { SR } from '../../model/sch';
import { toBgr } from '../../model/common';
import { uniqueId } from '../../model/schEdit';
import { count } from '../../core/words';
import { builtinModel } from '../../sim/library';
import { spiceNode } from '../../sim/adNetlist';
import type { SimSettings } from '../../sim/settings';
import { COL, Fonts, Records, lengthKeys, orientOf, radius, type Props } from '../kicad/schematic';
import { uniqueIdFor } from '../kicad/board';
import { directivesOf } from './directives';
import { placed, turned, type LtInstance, type LtPin, type LtShape, type LtSheet, type LtSymbol, type LtWindow, type Pt } from './read';
import { joinPoints, key, onLine, runs, tidy } from '../schWires';
import { asSubckt, logic } from './models';
import { boxed, generalSymbol, sided } from './symbols';

export interface LtSource {
  /** A schematic by its name without a folder or ending, where it was given. */
  sheet(name: string): LtSheet | undefined;
  /** A symbol by the name a schematic has for it. */
  symbol(name: string): LtSymbol | undefined;
  /** A model's card from LTspice's own lists of parts (standard.bjt and the others), where they were given. */
  model(name: string): string | undefined;
  /** A file a directive names is among those given. */
  has(name: string): boolean;
}
export interface LtResult {
  sheets: { name: string; bytes: Uint8Array }[];
  library: Uint8Array;
  /** The directives that are not an analysis, as a model file. */
  directives: { name: string; text: string } | null;
  settings: SimSettings;
  /** Net Identifier Scope: 2 hierarchical (it has blocks), 3 global. */
  scope: number;
  warnings: string[]; notes: string[];
  /** The nets by their pins (R1-1), as the wires join them, sheet by sheet: to check the sheets by. */
  expected: Map<string, Set<string>[]>;
  stats: { sheets: number; parts: number; symbols: number };
}

const K = 10 / 16;
const up = (s: string) => s.trim().toUpperCase();
const base = (n: string) => n.split('/').pop()!;
/** LTspice's letter sizes, 0 to 7, as its Text window gives them; the usual one is 10 points here. */
const SIZES = [0.625, 1, 1.5, 2, 2.5, 3.5, 5, 7];
const mm = (size: number): number => ((SIZES[size] ?? 1.5) / 1.5) * 1.27;
/** A name with LTspice's bar over it: a stroke before it. */
const barred = (s: string): string => (/^[_/]./.test(s) ? [...s.slice(1)].map((c) => `${c}\\`).join('') : s);

/** How words stand at a point: along (0 begins there, 1 its middle, 2 its end), up (0 its foot, 1, 2 its top), and whether they read upwards. */
function lookOf(just: string, orient = 'R0'): { along: number; above: number; upright: boolean; hidden: boolean } {
  const j = up(just), v = /^V/.test(j), w = v ? j.slice(1) : j;
  const along = w === 'LEFT' ? 0 : w === 'RIGHT' ? 2 : 1, above = w === 'TOP' ? 2 : w === 'BOTTOM' ? 0 : 1;
  // Towards the end of the words and towards their top, on the sheet (Y down)
  const d = turned(orient, v ? { x: 0, y: -1 } : { x: 1, y: 0 }), u = turned(orient, v ? { x: -1, y: 0 } : { x: 0, y: -1 }), upright = d.x === 0;
  // They are read from the left or from the right-hand side whatever the part's turn, where they were
  const same = upright ? d.y < 0 : d.x > 0, top = upright ? u.x < 0 : u.y < 0;
  return { along: same ? along : 2 - along, above: top ? above : 2 - above, upright, hidden: w === 'INVISIBLE' || w === 'NONE' };
}
const textProps = (just: string, orient?: string): Props => { const l = lookOf(just, orient); return { ORIENTATION: l.upright ? 1 : 0, JUSTIFICATION: l.above * 3 + l.along }; };

/** A symbol ready to be placed: its pins as lines of its drawing where they are drawn so, its box behind the rest. */
interface Ready { symbol: LtSymbol; shapes: LtShape[]; pins: (LtPin & { inner: Pt; plain: boolean })[]; body?: LtShape }
const box = (s: LtShape): [Pt, Pt] => (s.kind === 'poly' ? [{ x: Math.min(...s.pts.map((p) => p.x)), y: Math.min(...s.pts.map((p) => p.y)) }, { x: Math.max(...s.pts.map((p) => p.x)), y: Math.max(...s.pts.map((p) => p.y)) }]
  : s.kind === 'text' ? [s.at, s.at] : [{ x: Math.min(s.a.x, s.b.x), y: Math.min(s.a.y, s.b.y) }, { x: Math.max(s.a.x, s.b.x), y: Math.max(s.a.y, s.b.y) }]);

function ready(symbol: LtSymbol): Ready {
  let shapes = [...symbol.shapes];
  const all = shapes.map(box), xs = all.flat().map((p) => p.x), ys = all.flat().map((p) => p.y);
  const mid = xs.length ? { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 } : { x: 0, y: 0 };
  const pins = symbol.pins.map((p) => {
    const lead = shapes.find((s) => {
      const e = s.kind === 'line' ? [s.a, s.b] : s.kind === 'poly' && s.pts.length === 2 ? s.pts : null;
      return e && (e[0]!.x === e[1]!.x) !== (e[0]!.y === e[1]!.y) && e.some((q) => q.x === p.at.x && q.y === p.at.y) && Math.hypot(e[0]!.x - e[1]!.x, e[0]!.y - e[1]!.y) <= 48;
    });
    if (lead) {
      const e = lead.kind === 'line' ? [lead.a, lead.b] : (lead as { pts: Pt[] }).pts;
      shapes = shapes.filter((s) => s !== lead);
      return { ...p, inner: e[0]!.x === p.at.x && e[0]!.y === p.at.y ? e[1]! : e[0]!, plain: true };
    }
    const j = up(p.just).replace(/^V/, ''), dx = p.at.x - mid.x, dy = p.at.y - mid.y;
    const d = j === 'LEFT' ? { x: 1, y: 0 } : j === 'RIGHT' ? { x: -1, y: 0 } : j === 'TOP' ? { x: 0, y: 1 } : j === 'BOTTOM' ? { x: 0, y: -1 } : Math.abs(dx) >= Math.abs(dy) ? { x: dx > 0 ? -1 : 1, y: 0 } : { x: 0, y: dy > 0 ? -1 : 1 };
    return { ...p, inner: { x: p.at.x + d.x / 1000, y: p.at.y + d.y / 1000 }, plain: false };
  });
  const area = (s: LtShape) => { const [a, b] = box(s); return (b.x - a.x) * (b.y - a.y); };
  const body = shapes.filter((s) => s.kind === 'rect').sort((a, b) => area(b) - area(a))[0];
  return { symbol, shapes: body ? [body, ...shapes.filter((s) => s !== body)] : shapes, pins, body };
}

/** What a part is to the simulator: LTspice's order is its name, its nodes, its model, its value, its second value and its further words. */
interface Device { kind: string; sub: string; prefix: string; template: string; model: string; file?: { entity: string; kind: string } }
const KINDS: Record<string, [string, string]> = { R: ['General', 'Resistor'], C: ['General', 'Capacitor'], L: ['General', 'Inductor'], D: ['General', 'Diode'], Q: ['Transistor', 'BJT'], M: ['Transistor', 'MOSFET'], J: ['Transistor', 'JFET'], S: ['Switch', 'Voltage Controlled Switch'], W: ['Switch', 'Current Controlled Switch'] };

export function convertLtspice(root: LtSheet, stem: string, from: LtSource): LtResult {
  const warnings: string[] = [], notes: string[] = [];
  const once = (list: string[], w: string): void => { if (!list.includes(w)) list.push(w); };
  /* ── the sheets: the first, and one for each block's schematic ── */
  const files = new Map<string, { file: string; sheet: LtSheet; inside: boolean }>();
  files.set('', { file: `${stem}.SchDoc`, sheet: root, inside: false });
  const ownAttr = (i: LtInstance, s: LtSymbol | undefined, a: string): string => i.attrs.get(a) ?? s?.attrs.get(a) ?? '';
  /** A symbol with no letter of its own for the netlist stands for the schematic of its name. */
  const blockOf = (i: LtInstance): string | null => { const s = from.symbol(i.name); return s && !ownAttr(i, s, 'prefix') && from.sheet(base(i.name)) ? base(i.name).toLowerCase() : null; };
  for (const list = [root]; list.length;) for (const i of list.pop()!.symbols) {
    const b = blockOf(i);
    if (!b || files.has(b)) continue;
    const sheet = from.sheet(b)!;
    let file = `${base(i.name)}.SchDoc`;
    for (let k = 2; [...files.values()].some((f) => f.file.toLowerCase() === file.toLowerCase()); k++) file = `${base(i.name)} ${k}.SchDoc`;
    files.set(b, { file, sheet, inside: true });
    list.push(sheet);
  }
  const sheets = [...files.values()], scope = sheets.length > 1 ? 2 : 3;

  /* ── the directives, all sheets' together ── */
  const text = sheets.flatMap((s) => s.sheet.texts.filter((t) => t.directive).map((t) => t.text)).join('\n');
  const dir = directivesOf(text, (n) => from.has(n));
  /** Models a part names that no directive has: found in LTspice's lists, among the ones built in here, or its general ones. */
  const wanted = new Map<string, string>(), missing = new Set<string>();
  const GENERAL: Record<string, string> = { D: 'D', NPN: 'NPN', PNP: 'PNP', LPNP: 'LPNP', NMOS: 'NMOS', PMOS: 'PMOS', NJF: 'NJF', PJF: 'PJF', NMF: 'NMF', PMF: 'PMF', SW: 'SW', CSW: 'CSW' };
  const modelFor = (letter: string, name: string): Device['file'] | null => {
    const n = up(name);
    if (!n || dir.models.has(n) || wanted.has(n) || dir.outside) return null;
    const card = from.model(name);
    if (card) { wanted.set(n, card); return null; }
    if (GENERAL[n]) { wanted.set(n, `.model ${name} ${GENERAL[n]}`); return null; }
    const b = 'DQMJ'.includes(letter) ? builtinModel(`${name}.mdl`) : null;
    if (b) return { entity: b.name.replace(/\.mdl$/i, ''), kind: 'MDL' };
    missing.add(name);
    return null;
  };

  /* ── the symbols ── */
  const known = new Map<string, Ready>();
  const readyOf = (name: string): Ready | null => {
    const k = name.toLowerCase(), had = known.get(k);
    if (had) return had;
    const s = from.symbol(name) ?? generalSymbol(name);
    if (!s) return null;
    const r = ready(s);
    known.set(k, r);
    return r;
  };
  const guessed = new Set<string>(), unmodelled = new Set<string>(), logics = new Map<string, string>();
  /** The pins of a symbol whose file is not here, by where wires end near it: an amplifier's, or a box's. */
  const OUTLINES: [string, Pt][][] = [
    [['In+', { x: -32, y: 80 }], ['In-', { x: -32, y: 48 }], ['V+', { x: 0, y: 32 }], ['V-', { x: 0, y: 96 }], ['OUT', { x: 32, y: 64 }]],
    [['In+', { x: -32, y: 16 }], ['In-', { x: -32, y: -16 }], ['V+', { x: 0, y: -32 }], ['V-', { x: 0, y: 32 }], ['OUT', { x: 32, y: 0 }]],
  ];
  const guess = (sheet: LtSheet): Map<LtInstance, Ready> => {
    const out = new Map<LtInstance, Ready>(), unknown = sheet.symbols.filter((i) => !blockOf(i) && !readyOf(i.name));
    if (!unknown.length) return out;
    const taken = new Set(sheet.symbols.flatMap((i) => (readyOf(i.name)?.pins ?? []).map((p) => key(placed(i, p.at)))));
    const ends = new Map<string, { at: Pt; n: number }>();
    const add = (p: Pt) => { const e = ends.get(key(p)); if (e) e.n++; else ends.set(key(p), { at: p, n: 1 }); };
    for (const [a, b] of sheet.wires) { add(a); add(b); }
    const flags = new Set(sheet.flags.map((f) => key(f.at)));
    for (const f of sheet.flags) if (!ends.has(key(f.at))) add(f.at);
    const mid = (p: Pt) => sheet.wires.some(([a, b]) => (p.x !== a.x || p.y !== a.y) && (p.x !== b.x || p.y !== b.y) && onLine(p, a, b));
    const near = new Map<LtInstance, Pt[]>(unknown.map((i) => [i, []]));
    for (const i of unknown) if (/amp|comp|op/i.test(i.name)) {
      const o = OUTLINES.find((l) => [0, 1, 4].every((k) => ends.has(key(placed(i, l[k]![1])))));
      if (o) { near.delete(i); const pins = o.map(([name, at], k): LtPin => ({ name, at, order: k + 1, just: 'NONE', offset: 0 })); pins.forEach((p) => taken.add(key(placed(i, p.at)))); const like = generalSymbol(o === OUTLINES[0] ? 'opamps/opamp2' : 'opamps/universalopamp')!; out.set(i, ready({ ...like, name: i.name, attrs: new Map() })); }
    }
    // Ends that go nowhere, each to the nearest of the symbols left
    for (const e of ends.values()) {
      if (e.n > 1 || taken.has(key(e.at)) || (flags.has(key(e.at)) && e.n === 1 && sheet.wires.some(([a, b]) => key(a) === key(e.at) || key(b) === key(e.at))) || mid(e.at)) continue;
      const d = (i: LtInstance) => Math.hypot(i.at.x - e.at.x, i.at.y - e.at.y), i = [...near.keys()].sort((a, b) => d(a) - d(b))[0];
      if (i && d(i) <= 480) near.get(i)!.push(e.at);
    }
    for (const [i, list] of near) {
      const back = (p: Pt): Pt => { const q = { x: p.x - i.at.x, y: p.y - i.at.y }, o = i.orient; return turned(/^M/.test(o) ? o : { R90: 'R270', R270: 'R90' }[o] ?? o, q); };
      const pins = sided(list.map((p, k) => ({ name: String(k + 1), at: back(p), order: k + 1 })));
      out.set(i, ready({ name: i.name, type: 'BLOCK', pins, shapes: pins.length ? boxed(pins) : [{ kind: 'rect', a: { x: -48, y: -48 }, b: { x: 48, y: 48 }, style: 0, wide: false }], windows: new Map([[0, { at: { x: 0, y: -16 }, just: 'Center', size: 2 }], [3, { at: { x: 0, y: 16 }, just: 'Center', size: 2 }]]), attrs: new Map() }));
    }
    for (const i of unknown) guessed.add(base(i.name));
    return out;
  };

  /** A part's line in the netlist, as a template: its words are its parameters, so that a change to one is simulated. */
  const deviceOf = (i: LtInstance, r: Ready, net: Joined): Device | null => {
    const s = r.symbol, prefix = up(ownAttr(i, s, 'prefix')), letter = prefix[0] ?? '';
    if (!letter) return null;
    const n = Math.max(0, ...s.pins.map((p) => p.order)), nodes = Array.from({ length: letter === 'A' ? 8 : n }, (_, k) => (s.pins.some((p) => p.order === k + 1) ? ` %${k + 1}` : letter === 'A' ? ' 0' : '')).join('');
    const a = (x: string) => ownAttr(i, s, x), value = a('value'), value2 = a('value2'), model = a('spicemodel');
    const rest = `${a('spiceline') ? ' &SPICELINE' : ''}${a('spiceline2') ? ' &SPICELINE2' : ''}`, [kind, sub] = KINDS[letter] ?? ['General', 'Spice Subcircuit'];
    if (letter === 'X') {
      // A file's name as the model brings that file in, and the subcircuit is the value; two values: the second is the netlist's
      const file = /\.(lib|sub|mod|cir|inc|txt|asc)$/i.test(model), name = file ? value2 || value : model || value2.split(/\s/)[0]! || value;
      const words = file || !model ? `${value2 ? ' &VALUE2' : ' @VALUE'}` : `${' @SPICEMODEL'}${value2 ? ' &VALUE2' : ''}`;
      if (file) dir.include(model, name); else if (a('modelfile')) dir.include(a('modelfile'), name);
      return { kind, sub, prefix: 'X', template: `@DESIGNATOR${nodes}${words}${rest}`, model: name };
    }
    if (letter === 'A') {
      // LTspice's own logic: an end joined to nothing, or to the part's common, takes no part
      const at = (n: number) => { const p = s.pins.find((q) => q.order === n); return p ? net.of(placed(i, p.at)) : ''; }, com = net.many(at(8)) ? at(8) : '', live = (n: number) => !!at(n) && net.many(at(n)) && at(n) !== com;
      const used = [1, 2, 3, 4, 5].filter(live), l = logic(model, used, [value, value2, a('spiceline'), a('spiceline2')].join(' '));
      if (!l) { unmodelled.add(model || base(i.name)); return null; }
      let k = [...logics].find(([, t]) => t === l.text)?.[0];
      if (!k) { k = `${l.name}_${logics.size + 1}`; logics.set(k, l.text); dir.add(asSubckt(k, l.text)); }
      return { kind, sub, prefix: 'X', template: `@DESIGNATOR${[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (s.pins.some((p) => p.order === n) && (n === 8 ? com : n > 5 || used.includes(n)) ? ` %${n}` : n === 6 || n === 7 ? ` ${i.attrs.get('instname') ?? 'A'}#${n}` : ' 0')).join('')} ${k}`, model: k };
    }
    if ('DQMJZSW'.includes(letter)) {
      // The model is the first of the value's words; the substrate or the bulk of a part of three pins is its source or ground
      const name = value.split(/\s+/)[0] ?? '', more = letter === 'M' && n === 3 && !dir.vdmos.has(up(name)) && !/vdmos/i.test(from.model(name) ?? builtinModel(`${name}.mdl`)?.text ?? 'vdmos');
      const f = modelFor(letter, name);
      return { kind, sub, prefix: letter, template: `@DESIGNATOR${nodes}${more ? ' %3' : ''} ${f ? '@MODEL' : '@VALUE'}${value2 ? ' &VALUE2' : ''}${rest}`, model: name, ...(f ? { file: f } : {}) };
    }
    return { kind: KINDS[letter] ? kind : letter === 'I' ? 'Current Source' : letter === 'V' ? 'Voltage Source' : kind, sub: KINDS[letter] ? sub : letter === 'I' || letter === 'V' ? 'DC Source' : sub, prefix: letter, template: `@DESIGNATOR${nodes}${model ? ' @SPICEMODEL' : ''} &VALUE${value2 ? ' &VALUE2' : ''}${rest}`, model: letter };
  };

  /* ── what is drawn ── */
  const sketch = (rr: Records, s: LtShape, P: (p: Pt) => Pt, own: Props, fonts: Fonts | null, flipped: boolean, orient: string, fill: boolean, ink: { line: number; text: number }): void => {
    const look: Props = { ...own, LINEWIDTH: 'wide' in s && s.wide ? 2 : 1, COLOR: ink.line, ...('style' in s && s.style ? { LINESTYLE: s.style === 1 ? 1 : s.style === 2 ? 2 : 3 } : {}) };
    if (s.kind === 'line') rr.points({ RECORD: SR.POLYLINE, ...look }, [P(s.a), P(s.b)]);
    else if (s.kind === 'poly') { if (s.fill) rr.points({ RECORD: SR.POLYGON, ...look, AREACOLOR: s.pts.length === 3 && sizeOf(s.pts) < 600 ? ink.line : COL.fill, ISSOLID: true }, s.pts.map(P)); else rr.points({ RECORD: SR.POLYLINE, ...look }, s.pts.map(P)); }
    else if (s.kind === 'rect') { const a = P(s.a), b = P(s.b); rr.add({ RECORD: SR.RECTANGLE, ...look, AREACOLOR: COL.fill, ISSOLID: fill, TRANSPARENT: fill ? undefined : true }, { LOCATION: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) }, CORNER: { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) } }); }
    else if (s.kind === 'text') s.text.split('\n').forEach((l, n) => { if (l.trim()) { const at = P(s.at); rr.add({ RECORD: SR.LABEL, ...own, TEXT: l, FONTID: fonts ? fonts.id(mm(s.size)) : 1, COLOR: ink.text, ...textProps(s.just, orient) }, { LOCATION: { x: at.x, y: at.y - n * 10 } }); } });
    else if (s.kind === 'circle' || s.kind === 'arc') ellipse(rr, s, P, look, flipped, fill);
  };
  const ellipse = (rr: Records, s: Exclude<LtShape, { kind: 'line' | 'poly' | 'text' }>, P: (p: Pt) => Pt, look: Props, flipped: boolean, fill: boolean): void => {
    const a = P(s.a), b = P(s.b), c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, rx = Math.abs(a.x - b.x) / 2, ry = Math.abs(a.y - b.y) / 2;
    if (s.kind !== 'arc') { rr.add({ RECORD: SR.ELLIPSE, ...look, AREACOLOR: COL.fill, ISSOLID: fill, TRANSPARENT: fill ? undefined : true, ...radius('RADIUS', rx), ...radius('SECONDARYRADIUS', ry) }, { LOCATION: c }); return; }
    const f = P(flipped ? s.to : s.from), t = P(flipped ? s.from : s.to), at = (p: Pt) => Math.atan2((p.y - c.y) / (ry || 1), (p.x - c.x) / (rx || 1));
    const from0 = at(f); let sweep = at(t) - from0; while (sweep <= 1e-9) sweep += 2 * Math.PI;
    if (Math.abs(rx - ry) < 0.01) { const deg = (v: number) => Math.round((((v * 180) / Math.PI + 360) % 360) * 1000) / 1000; rr.add({ RECORD: SR.ARC, ...look, ...radius('RADIUS', rx), STARTANGLE: deg(from0), ENDANGLE: deg(from0 + sweep) }, { LOCATION: c }); } else {
      const n = Math.max(4, Math.ceil(sweep / (Math.PI / 12)));
      rr.points({ RECORD: SR.POLYLINE, ...look }, Array.from({ length: n + 1 }, (_, k) => ({ x: c.x + rx * Math.cos(from0 + (sweep * k) / n), y: c.y + ry * Math.sin(from0 + (sweep * k) / n) })));
    }
  };
  const body = { line: COL.body, text: COL.body }, graphic = { line: COL.graphic, text: COL.graphic };
  const drawPins = (rr: Records, r: Ready, P: (p: Pt) => Pt, own: Props): void => {
    for (const p of [...r.pins].sort((a, b) => a.order - b.order)) {
      const hot = P(p.at), inner = P(p.inner), named = !/NONE/i.test(p.just) && !!p.name;
      rr.add({ RECORD: SR.PIN, ...own, ELECTRICAL: 4, PINCONGLOMERATE: orientOf(inner, hot) | (named ? 8 : 0), ...lengthKeys(p.plain ? Math.hypot(hot.x - inner.x, hot.y - inner.y) : 0), NAME: barred(p.name || String(p.order)), DESIGNATOR: String(p.order), COLOR: COL.pin }, { LOCATION: p.plain ? inner : hot });
    }
  };
  /** The simulation model under a part; `at` is where the first record of a sheet's list is counted from. */
  const simulated = (rr: Records, owner: number | undefined, at: number, d: Device, description: string): void => {
    const none = { OWNERPARTID: -1 }, list = rr.add({ RECORD: SR.IMPLEMENTATION_LIST, ...(owner === undefined ? {} : { OWNERINDEX: owner }), ...none });
    const impl = rr.add({ RECORD: SR.IMPLEMENTATION, OWNERINDEX: list - at, ...none, USECOMPONENTLIBRARY: true, DESCRIPTION: description, MODELNAME: d.file?.entity ?? d.model, MODELTYPE: 'SIM', ...(d.file ? { DATAFILECOUNT: 1, MODELDATAFILEENTITY0: d.file.entity, MODELDATAFILEKIND0: d.file.kind } : {}), ISCURRENT: true, UNIQUEID: uniqueId() });
    rr.add({ RECORD: SR.MAP_DEFINER_LIST, OWNERINDEX: impl - at, ...none });
    const params = rr.add({ RECORD: SR.IMPL_PARAMS, OWNERINDEX: impl - at, ...none });
    for (const [NAME, TEXT] of [['Kind', d.kind], ['SubKind', d.sub], ['Spice Prefix', d.prefix], ['Netlist', d.template]] as const) rr.add({ RECORD: SR.PARAMETER, OWNERINDEX: params - at, ...none, NAME, TEXT, ISHIDDEN: true });
  };

  /* every part's line first: which models and files they call for */
  const nodeNames = new Set(sheets.flatMap((s) => s.sheet.flags.map((f) => f.name)));
  const placedParts = new Map(sheets.map(({ sheet }) => {
    const own = guess(sheet), list = sheet.symbols.map((i) => ({ i, block: blockOf(i), r: own.get(i) ?? readyOf(i.name) })), net = joinedOf(sheet, list);
    return [sheet, { net, parts: list.map((p) => ({ ...p, device: p.r && !p.block ? deviceOf(p.i, p.r, net) : null })) }];
  }));
  dir.notes.forEach((n) => once(notes, n));
  dir.warnings.forEach((n) => once(warnings, n));
  const said = dir.text(wanted.values(), rename(nodeNames)), directives = said.trim() ? { name: `${stem} directives.ckt`, text: said } : null;

  /* ── the library: a part for each symbol, as first used ── */
  const lib = new Map<string, { ref: string; r: Ready; device: Device | null }>(), refs = new Set<string>();
  const partFor = (name: string, r: Ready, device: Device | null): string => {
    const k = name.toLowerCase() + (known.has(name.toLowerCase()) ? '' : JSON.stringify(r.symbol.pins.map((p) => p.at)));
    let e = lib.get(k);
    if (!e) {
      let ref = base(name);
      for (let n = 2; refs.has(up(ref)); n++) ref = `${base(name)}_${n}`;
      refs.add(up(ref));
      e = { ref, r, device };
      lib.set(k, e);
    }
    return e.ref;
  };
  const SHOWN: [number, string][] = [[123, 'Value2'], [38, 'SpiceModel'], [39, 'SpiceLine'], [40, 'SpiceLine2']];
  const FIELDS: [string, string][] = [['value', 'Value'], ['value2', 'Value2'], ['spicemodel', 'SpiceModel'], ['spiceline', 'SpiceLine'], ['spiceline2', 'SpiceLine2']];
  const fieldsOf = (attr: (a: string) => string): [string, string][] => FIELDS.filter(([a]) => attr(a)).map(([a, n]) => [n, attr(a)]);

  const expected = new Map<string, Set<string>[]>();
  let nParts = 0, nData = 0;
  const out = sheets.map(({ file, sheet, inside }) => {
    const rr = new Records(), fonts = new Fonts();
    rr.bags.push(PropertyBag.from({ HEADER: 'Protel for Windows - Schematic Capture Binary File Version 5.0', WEIGHT: 0 }), PropertyBag.from({ RECORD: SR.SHEET }));
    const { net, parts } = placedParts.get(sheet)!, { wires, pinsAt } = net;
    /* where everything is: moved so that it is on the sheet, on the grid */
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const see = (p: Pt) => { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); };
    for (const [a, b] of sheet.wires) { see(a); see(b); }
    for (const f of sheet.flags) { see(f.at); if (f.name !== '0') see({ x: f.at.x + f.name.length * 10, y: f.at.y - 16 }); else see({ x: f.at.x, y: f.at.y + 32 }); }
    for (const { i, r } of parts) for (const s of r?.shapes ?? []) for (const p of box(s)) see(placed(i, p));
    for (const s of sheet.shapes) box(s).forEach(see);
    for (const t of sheet.texts) { const l = t.text.split('\n'), w = Math.max(...l.map((x) => x.length)) * 9 * (SIZES[t.size] ?? 1.5) / 1.5, h = l.length * 18, k = lookOf(t.just); if (k.upright) { see({ x: t.at.x, y: t.at.y - w }); see({ x: t.at.x + h, y: t.at.y }); } else { see({ x: t.at.x - (w * k.along) / 2, y: t.at.y - 10 }); see({ x: t.at.x + w - (w * k.along) / 2, y: t.at.y + h }); } }
    if (!Number.isFinite(x0)) { x0 = y0 = 0; x1 = 880; y1 = 680; }
    const need = { x: (x1 - x0) * K + 80, y: (y1 - y0) * K + 80 }, sizes: [number, number, number][] = [[0, 1150, 760], [1, 1550, 1110], [2, 2230, 1570], [3, 3150, 2230], [4, 4460, 3150]], page = sizes.find(([, w, h]) => need.x <= w && need.y <= h);
    const W = page?.[1] ?? Math.ceil(need.x / 10) * 10, H = page?.[2] ?? Math.ceil(need.y / 10) * 10;
    // (a grid step of LTspice's falls on one of ours, also in a drawing that is off LTspice's own grid as a whole)
    const off = (v: number[]): number => { const n = new Map<number, number>(); for (const x of v) { const q = ((x % 16) + 16) % 16; n.set(q, (n.get(q) ?? 0) + 1); } return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0; };
    const rx = off(sheet.wires.flat().map((p) => p.x)) * K, ry = off(sheet.wires.flat().map((p) => p.y)) * K;
    const ox = Math.round(((W - (x1 - x0) * K) / 2 - x0 * K + rx) / 10) * 10 - rx, oy = Math.round(((H - (y1 - y0) * K) / 2 + y1 * K - ry) / 10) * 10 + ry;
    const P = (p: Pt): Pt => ({ x: ox + p.x * K, y: oy - p.y * K });

    expected.set(file, net.nets);

    /* the parts */
    for (const { i, r, block, device } of parts) {
      if (block || !r) continue;
      nParts++;
      const s = r.symbol, given = from.symbol(i.name) !== undefined, attr = (a: string) => ownAttr(i, s, a), ref = partFor(i.name, r, device), des = i.attrs.get('instname') || `${(device?.prefix ?? 'U')[0]}?`;
      const Q = (p: Pt) => P(placed(i, p)), flipped = i.orient.startsWith('M'), q = Math.round(Number(/\d+/.exec(i.orient)?.[0] ?? 0) / 90) & 3, at = P(i.at);
      const ci = rr.add({ RECORD: SR.COMPONENT, OWNERPARTID: -1, LIBREFERENCE: ref, PARTCOUNT: 2, DISPLAYMODECOUNT: 1, CURRENTPARTID: 1, ORIENTATION: flipped ? q : (4 - q) % 4, ISMIRRORED: flipped || undefined, AREACOLOR: COL.fill, COLOR: COL.body, DESIGNITEMID: ref, SOURCELIBRARYNAME: `${stem}.SchLib`, COMPONENTDESCRIPTION: s.attrs.get('description') || undefined, UNIQUEID: uniqueIdFor(`ltspice:${stem}:${file}:${des}:${key(i.at)}`) }, { LOCATION: at });
      const o: Props = { OWNERINDEX: ci - 1, OWNERPARTID: 1 };
      for (const x of r.shapes) sketch(rr, x, Q, o, fonts, flipped, i.orient, x === r.body, body);
      drawPins(rr, r, Q, o);
      const windowOf = (n: number): { w: LtWindow; hidden: boolean } | null => { const mine = i.windows.get(n), its = s.windows.get(n); return mine ? { w: mine, hidden: mine.size === 0 || lookOf(mine.just).hidden } : its ? { w: { ...its, size: its.size || 2 }, hidden: lookOf(its.just).hidden } : null; };
      const field = (rec: number, name: string, value: string, n: number, always: boolean): void => {
        const w = windowOf(n), look = w?.w ?? { at: { x: 0, y: 0 }, just: 'Left', size: 2 };
        rr.add({ RECORD: rec, OWNERINDEX: ci - 1, OWNERPARTID: -1, NAME: name, TEXT: value, FONTID: fonts.id(mm(look.size || 2)), COLOR: COL.text, ...textProps(look.just, i.orient), ...(always && w && !w.hidden && value ? {} : { ISHIDDEN: true }) }, { LOCATION: Q(look.at) });
      };
      field(SR.DESIGNATOR, 'Designator', des, 0, true);
      // (what a part is called is its value, shown where LTspice shows it; a symbol with none shows its name)
      const values = fieldsOf(attr), hasValue = values.some(([n]) => n === 'Value');
      field(SR.PARAMETER, 'Comment', hasValue ? '=Value' : base(i.name), 3, hasValue || !given);
      for (const [n, v] of values) { const shown = SHOWN.find(([, x]) => x === n); field(SR.PARAMETER, n, v, shown?.[0] ?? -1, !!shown); }
      if (device) simulated(rr, ci - 1, 1, device, s.attrs.get('description') ?? '');
    }

    /* the blocks: sheet symbols with an entry for each pin */
    const called = new Set<string>();
    for (const { i, r, block } of parts) {
      if (!block || !r) continue;
      const Q = (p: Pt) => P(placed(i, p)), hot = r.pins.map((p) => ({ p, at: Q(p.at) })), shapes = r.shapes.flatMap((s) => box(s)).map(Q);
      const xs = [...hot.map((h) => h.at.x), ...(hot.length < 2 ? shapes.map((h) => h.x) : [])], ys = [...hot.map((h) => h.at.y), ...shapes.map((h) => h.y)];
      let xa = Math.floor(Math.min(...xs) / 10) * 10, xb = Math.ceil(Math.max(...xs) / 10) * 10, ya = Math.floor(Math.min(...ys) / 10) * 10, yb = Math.ceil(Math.max(...ys) / 10) * 10;
      if (xb - xa < 40) { xa -= 20; xb += 20; }
      if (yb - ya < 20) { ya -= 10; yb += 10; }
      const f = files.get(block)!, si = rr.add({ RECORD: SR.SHEET_SYMBOL, OWNERPARTID: -1, XSIZE: xb - xa, YSIZE: yb - ya, LINEWIDTH: 1, COLOR: COL.sheet, AREACOLOR: COL.sheetFill, ISSOLID: true, UNIQUEID: uniqueIdFor(`ltspice:${stem}:${file}:${i.attrs.get('instname')}`) }, { LOCATION: { x: xa, y: yb } });
      rr.add({ RECORD: SR.SHEET_NAME, OWNERINDEX: si - 1, OWNERPARTID: -1, TEXT: i.attrs.get('instname') || base(i.name), FONTID: 1, COLOR: COL.text }, { LOCATION: { x: xa, y: yb + 2 } });
      rr.add({ RECORD: SR.FILE_NAME, OWNERINDEX: si - 1, OWNERPARTID: -1, TEXT: f.file, FONTID: 1, COLOR: COL.text }, { LOCATION: { x: xa, y: ya - 10 } });
      for (const { p, at } of hot) {
        const far = [at.x - xa, xb - at.x, yb - at.y, at.y - ya], side = far.indexOf(Math.min(...far)), edge = side === 0 ? { x: xa, y: at.y } : side === 1 ? { x: xb, y: at.y } : { x: at.x, y: side === 2 ? yb : ya };
        const along = side < 2 ? yb - at.y : at.x - xa, whole = Math.floor(along / 10), part = Math.round((along / 10 - whole) * 100000), io = f.sheet.flags.find((x) => up(x.name) === up(p.name))?.io;
        rr.add({ RECORD: SR.SHEET_ENTRY, OWNERINDEX: si - 1, OWNERPARTID: -1, NAME: p.name || String(p.order), SIDE: side, DISTANCEFROMTOP: whole, ...(part ? { DISTANCEFROMTOP_FRAC1: part } : {}), IOTYPE: io === 'In' ? 2 : io === 'Out' ? 1 : 3, STYLE: 0, COLOR: COL.sheet, AREACOLOR: COL.portFill, TEXTCOLOR: COL.sheet, TEXTFONTID: 1, UNIQUEID: uniqueId() });
        if (Math.hypot(edge.x - at.x, edge.y - at.y) > 0.5) rr.points({ RECORD: SR.WIRE, OWNERPARTID: -1, LINEWIDTH: 1, COLOR: COL.wire, UNIQUEID: uniqueId() }, [at, edge]);
        // (a net with no name of its own would take the entry's, which is every block's of that schematic)
        const n = net.of(placed(i, p.at));
        if (net.many(n) && !net.named(n) && !called.has(n)) { called.add(n); rr.add({ RECORD: SR.NET_LABEL, OWNERPARTID: -1, TEXT: `${i.attrs.get('instname') || base(i.name)}_${p.name || p.order}`, ORIENTATION: 0, JUSTIFICATION: side === 0 ? 2 : 0, COLOR: COL.wire, FONTID: 1, UNIQUEID: uniqueId() }, { LOCATION: at }); }
      }
    }

    /* wires, buses, their joints and names */
    const buses = new Set<string>();
    for (const [a] of sheet.taps) buses.add(net.of(a));
    for (const l of runs(wires, new Set([...pinsAt.map((p) => key(p.at)), ...sheet.flags.map((f) => key(f.at))]))) {
      const bus = buses.has(net.of(l[0]!));
      rr.points(bus ? { RECORD: SR.BUS, OWNERPARTID: -1, LINEWIDTH: 2, COLOR: COL.bus } : { RECORD: SR.WIRE, OWNERPARTID: -1, LINEWIDTH: 1, COLOR: COL.wire, UNIQUEID: uniqueId() }, l.map(P));
    }
    for (const [a, b] of sheet.taps) rr.add({ RECORD: SR.BUS_ENTRY, OWNERPARTID: -1, LINEWIDTH: 1, COLOR: COL.wire }, { LOCATION: P(a), CORNER: P(b) });
    const met = new Map<string, { at: Pt; n: number }>();
    for (const [a, b] of wires) for (const p of [a, b]) { const e = met.get(key(p)) ?? { at: p, n: 0 }; e.n++; met.set(key(p), e); }
    for (const e of met.values()) if (e.n + 2 * wires.filter(([a, b]) => key(a) !== key(e.at) && key(b) !== key(e.at) && onLine(e.at, a, b)).length > 2) rr.add({ RECORD: SR.JUNCTION, OWNERPARTID: -1, COLOR: COL.wire }, { LOCATION: P(e.at) });
    for (const f of sheet.flags) {
      const at = P(f.at), ground = f.name === '0' || up(f.name) === 'GND', wide = f.name.length * 6 + 14;
      // The way the wire or the part lies from it: the name stands on the other side
      const w = wires.find(([a, b]) => key(a) === key(f.at) || key(b) === key(f.at)), to = w ? (key(w[0]) === key(f.at) ? w[1] : w[0]) : null;
      if (ground) { rr.add({ RECORD: SR.POWER_PORT, OWNERPARTID: -1, STYLE: 5, SHOWNETNAME: false, TEXT: 'GND', ORIENTATION: 3, COLOR: COL.power, FONTID: 1, UNIQUEID: uniqueId() }, { LOCATION: at }); continue; }
      const shown = f.name.replace(/\[(\d+):(\d+)\]/, '[$1..$2]');
      const everywhere = /^\$G_/i.test(f.name), away = to ? orientOf(P(to), at) : pinWay(parts, f.at);
      if (f.io || (inside && isPort(f.name, sheets, from, file))) {
        const o = away;
        rr.add({ RECORD: SR.PORT, OWNERPARTID: -1, NAME: shown, STYLE: o % 2 ? 7 : 3, IOTYPE: f.io === 'In' ? 2 : f.io === 'Out' ? 1 : 3, WIDTH: Math.max(30, Math.ceil(wide / 10) * 10), HEIGHT: 10, ALIGNMENT: 0, COLOR: COL.port, AREACOLOR: COL.portFill, TEXTCOLOR: COL.port, FONTID: 1, UNIQUEID: uniqueId() }, { LOCATION: portAt(at, o, Math.max(30, Math.ceil(wide / 10) * 10)) });
      } else if (everywhere) rr.add({ RECORD: SR.POWER_PORT, OWNERPARTID: -1, STYLE: 2, SHOWNETNAME: true, TEXT: shown, ORIENTATION: away, COLOR: COL.power, FONTID: 1, UNIQUEID: uniqueId() }, { LOCATION: at });
      else rr.add({ RECORD: SR.NET_LABEL, OWNERPARTID: -1, TEXT: shown, ORIENTATION: 0, JUSTIFICATION: [0, 1, 2, 7][away]!, COLOR: COL.wire, FONTID: 1, UNIQUEID: uniqueId() }, { LOCATION: at });
    }

    /* words and drawings */
    for (const s of sheet.shapes) sketch(rr, s, P, { OWNERPARTID: -1 }, fonts, false, 'R0', false, graphic);
    for (const t of sheet.texts) {
      const at = P(t.at), look = lookOf(t.just), step = 10 * (SIZES[t.size] ?? 1.5) / 1.5 * 1.35, lines = t.text.split('\n');
      if (look.hidden) continue;
      // (several lines hang from the first; their middle or foot is not where LTspice counts from)
      lines.forEach((l, n) => { if (l.trim()) rr.add({ RECORD: SR.LABEL, OWNERPARTID: -1, TEXT: l, FONTID: fonts.id(mm(t.size)), COLOR: t.directive ? COL.graphic : toBgr(0x1f5f1f), ...textProps(t.just) }, { LOCATION: look.upright ? { x: at.x + n * step, y: at.y } : { x: at.x, y: at.y - n * step } }); });
    }
    nData += sheet.data.length;
    for (const [w, n] of sheet.unknown) once(warnings, `${count(n, 'record')} of a kind not known left out (${w})`);

    /* the directives' own part, on the first sheet */
    if (directives && sheet === root) {
      const name = directives.name.replace(/\.ckt$/, ''), x = Math.round((ox + x0 * K) / 10) * 10, y = Math.max(20, Math.round((oy - y1 * K) / 10) * 10 - 40);
      const ci = rr.add({ RECORD: SR.COMPONENT, OWNERPARTID: -1, LIBREFERENCE: 'SPICE DIRECTIVES', PARTCOUNT: 2, DISPLAYMODECOUNT: 1, CURRENTPARTID: 1, ORIENTATION: 0, COMPONENTKIND: 5, AREACOLOR: COL.fill, COLOR: COL.body, DESIGNITEMID: 'SPICE DIRECTIVES', SOURCELIBRARYNAME: `${stem}.SchLib`, COMPONENTDESCRIPTION: ABOUT, UNIQUEID: uniqueIdFor(`ltspice:${stem}:directives`) }, { LOCATION: { x, y } });
      directivesPart(rr, { OWNERINDEX: ci - 1, OWNERPARTID: 1 }, { x, y });
      rr.add({ RECORD: SR.DESIGNATOR, OWNERINDEX: ci - 1, OWNERPARTID: -1, NAME: 'Designator', TEXT: 'DIR1', FONTID: 1, COLOR: COL.text, ISHIDDEN: true }, { LOCATION: { x, y: y + 22 } });
      rr.add({ RECORD: SR.PARAMETER, OWNERINDEX: ci - 1, OWNERPARTID: -1, NAME: 'Comment', TEXT: directives.name, FONTID: 1, COLOR: COL.text }, { LOCATION: { x: x + 126, y: y + 5 } });
      simulated(rr, ci - 1, 1, DIRECTIVES(name), '');
    }
    return { file, rr, fonts, W, H, page: page?.[0] };
  });

  /* ── the directives with the models they lack ── */
  if (nData) once(notes, `${count(nData, 'readout')} of LTspice's operating point left out`);
  if (guessed.size) once(warnings, `${count(guessed.size, 'symbol')} not among LTspice's general ones, and without ${guessed.size === 1 ? 'its file' : 'their files'} (.asy): ${few([...guessed])}: drawn as ${guessed.size === 1 ? 'a box' : 'boxes'} with a pin where each wire ends, and with no simulation model. Add the .asy files with the schematic to have them as they are`);
  if (unmodelled.size) once(warnings, `${count(unmodelled.size, 'kind')} of LTspice's special parts with no model here: ${few([...unmodelled])}: drawn, not simulated`);
  for (const n of dir.missingFiles) once(warnings, `${n} is not among the files given: what it holds is not simulated`);
  if (missing.size && !dir.missingFiles.size) once(warnings, `${count(missing.size, 'model')} not in the schematic: ${few([...missing])}. LTspice keeps them in its own lists (standard.bjt, standard.dio, standard.mos, standard.jft): add those files with the schematic, or give the parts a model here`);

  const library = [...lib.values()].map(({ ref, r, device }) => {
    const rr = new Records(), P = (p: Pt): Pt => ({ x: p.x * K, y: -p.y * K }), s = r.symbol;
    rr.add({ RECORD: SR.COMPONENT, LIBREFERENCE: ref, COMPONENTDESCRIPTION: s.attrs.get('description') || undefined, PARTCOUNT: 2, DISPLAYMODECOUNT: 1, OWNERPARTID: -1, CURRENTPARTID: 1, LIBRARYPATH: '*', SOURCELIBRARYNAME: '*', TARGETFILENAME: '*', AREACOLOR: COL.fill, COLOR: COL.body, DESIGNITEMID: ref, UNIQUEID: uniqueId() });
    for (const x of r.shapes) sketch(rr, x, P, { OWNERPARTID: 1 }, null, false, 'R0', x === r.body, body);
    drawPins(rr, r, P, { OWNERPARTID: 1 });
    const field = (rec: number, name: string, value: string, n: number, shown: boolean): void => { const w = s.windows.get(n) ?? { at: { x: 24, y: 0 }, just: 'Left', size: 2 }; rr.add({ RECORD: rec, OWNERPARTID: -1, NAME: name, TEXT: value, FONTID: 1, COLOR: COL.text, ...textProps(w.just), ...(shown ? {} : { ISHIDDEN: true }) }, { LOCATION: P(w.at) }); };
    field(SR.DESIGNATOR, 'Designator', `${(device?.prefix ?? 'U')[0]}?`, 0, true);
    const values = fieldsOf((a) => s.attrs.get(a) ?? '');
    field(SR.PARAMETER, 'Comment', values.some(([n]) => n === 'Value') ? '=Value' : '*', 3, true);
    for (const [n, v] of values) field(SR.PARAMETER, n, v, 3, false);
    if (device) simulated(rr, undefined, 0, device, s.attrs.get('description') ?? '');
    return { libRef: ref, description: s.attrs.get('description') ?? '', parts: 1, bags: rr.bags };
  });
  if (directives) {
    const rr = new Records();
    rr.add({ RECORD: SR.COMPONENT, LIBREFERENCE: 'SPICE DIRECTIVES', COMPONENTDESCRIPTION: ABOUT, PARTCOUNT: 2, DISPLAYMODECOUNT: 1, OWNERPARTID: -1, CURRENTPARTID: 1, COMPONENTKIND: 5, LIBRARYPATH: '*', SOURCELIBRARYNAME: '*', TARGETFILENAME: '*', AREACOLOR: COL.fill, COLOR: COL.body, DESIGNITEMID: 'SPICE DIRECTIVES', UNIQUEID: uniqueId() });
    directivesPart(rr, { OWNERPARTID: 1 }, { x: 0, y: 0 });
    rr.add({ RECORD: SR.DESIGNATOR, OWNERPARTID: -1, NAME: 'Designator', TEXT: 'DIR?', FONTID: 1, COLOR: COL.text }, { LOCATION: { x: 0, y: 22 } });
    rr.add({ RECORD: SR.PARAMETER, OWNERPARTID: -1, NAME: 'Comment', TEXT: '*', FONTID: 1, COLOR: COL.text }, { LOCATION: { x: 126, y: 5 } });
    simulated(rr, undefined, 0, DIRECTIVES(`${stem} directives`), '');
    library.push({ libRef: 'SPICE DIRECTIVES', description: ABOUT, parts: 1, bags: rr.bags });
  }

  return {
    sheets: out.map(({ file, rr, fonts, W, H, page }) => {
      rr.bags[1] = PropertyBag.from({ RECORD: SR.SHEET, ...fonts.keys(), USEMBCS: true, ISBOC: true, SHEETSTYLE: page ?? 0, ...(page === undefined ? { USECUSTOMSHEET: true } : {}), CUSTOMX: W, CUSTOMY: H, CUSTOMXZONES: 4, CUSTOMYZONES: 4, CUSTOMMARGINWIDTH: 20, BORDERON: true, TITLEBLOCKON: false, AREACOLOR: toBgr(0xffffff), SNAPGRIDON: true, SNAPGRIDSIZE: 10, VISIBLEGRIDON: true, VISIBLEGRIDSIZE: 10, HOTSPOTGRIDON: true, HOTSPOTGRIDSIZE: 4, SYSTEMFONT: 1 });
      rr.bags[0]!.setRaw('WEIGHT', String(rr.bags.length - 1));
      const top = newEntry('Root Entry', 'root');
      cfbPut(top, 'FileHeader', joinSchRecords(rr.bags.map((bag) => ({ kind: 0, data: bag.toBytes(), bag }))));
      cfbPut(top, 'Storage', storageStream([]));
      return { name: file, bytes: writeCfb(top) };
    }),
    library: writeSchLib(library), directives, settings: dir.settings, scope, warnings, notes, expected,
    stats: { sheets: out.length, parts: nParts, symbols: library.length },
  };
}

const ABOUT = 'The sheet\'s SPICE directives, kept in a model file';
const DIRECTIVES = (name: string): Device => ({ kind: 'General', sub: 'Spice Subcircuit', prefix: '', template: '* The directives of the sheet: @MODEL', model: name, file: { entity: name, kind: 'CKT' } });
function directivesPart(rr: Records, own: Props, at: Pt): void {
  rr.add({ RECORD: SR.RECTANGLE, ...own, LINEWIDTH: 1, COLOR: COL.body, AREACOLOR: COL.fill, ISSOLID: true }, { LOCATION: at, CORNER: { x: at.x + 120, y: at.y + 20 } });
  rr.add({ RECORD: SR.LABEL, ...own, TEXT: 'SPICE directives', FONTID: 1, COLOR: COL.body, JUSTIFICATION: 4 }, { LOCATION: { x: at.x + 60, y: at.y + 10 } });
}
/** What joins what on a sheet: ends of wires, points on them, pins and names. */
interface Joined { wires: [Pt, Pt][]; pinsAt: { at: Pt; name: string }[]; /** The net a point is on. */ of(p: Pt): string; /** A net with more on it than one pin. */ many(net: string): boolean; /** A net that has a name on the sheet. */ named(net: string): boolean; nets: Set<string>[] }
function joinedOf(sheet: LtSheet, parts: { i: LtInstance; r: Ready | null; block: string | null }[]): Joined {
  const { find, join } = joinPoints();
  const wires = tidy(sheet.wires), pinsAt: { at: Pt; name: string }[] = [], lone = new Map<string, number>();
  for (const [a, b] of wires) join(key(a), key(b));
  const touch = (p: Pt) => { for (const [a, b] of wires) if (onLine(p, a, b)) join(key(p), key(a)); };
  for (const [a, b] of wires) { touch(a); touch(b); }
  for (const { i, r, block } of parts) if (r) for (const p of r.pins) { const at = placed(i, p.at); touch(at); if (!block) pinsAt.push({ at, name: `${i.attrs.get('instname') ?? ''}-${p.order}` }); }
  const named = new Map<string, string>();
  for (const f of sheet.flags) { touch(f.at); const n = up(f.name) === 'GND' ? '0' : up(f.name), had = named.get(n); if (had) join(key(f.at), had); else named.set(n, key(f.at)); }
  const nets = new Map<string, Set<string>>();
  for (const p of pinsAt) { const n = find(key(p.at)); nets.set(n, (nets.get(n) ?? new Set()).add(p.name)); lone.set(n, (lone.get(n) ?? 0) + 1); }
  const flagged = new Set<string>();
  for (const f of sheet.flags) { const n = find(key(f.at)); lone.set(n, (lone.get(n) ?? 0) + 2); flagged.add(n); }
  for (const { i, r, block } of parts) if (r && block) for (const p of r.pins) { const n = find(key(placed(i, p.at))); lone.set(n, (lone.get(n) ?? 0) + 1); }
  return { wires, pinsAt, of: (p) => find(key(p)), named: (n) => flagged.has(n), many: (n) => (lone.get(n) ?? 0) > 1, nets: [...nets.values()].filter((s) => s.size > 1) };
}
/** A polygon's area: an arrow's head or a diode's triangle is filled dark, a body light. */
const sizeOf = (l: Pt[]): number => Math.abs(l.reduce((n, p, i) => { const q = l[(i + 1) % l.length]!; return n + p.x * q.y - q.x * p.y; }, 0)) / 2;
const few = (l: string[]): string => `${l.slice(0, 5).join(', ')}${l.length > 5 ? ' …' : ''}`;
/** Net names in directives as the netlist has them. */
const rename = (names: Set<string>) => (t: string): string => t.replace(/\bV\(([^()]*)\)/gi, (m, list: string) => `${m[0]}(${list.split(',').map((n) => { const w = n.trim(), own = [...names].find((x) => up(x) === up(w)); return own ? spiceNode(own) : w; }).join(',')})`);

/** A port's left or lower end, where one of its ends is to be at a point and it lies that way from it. */
const portAt = (p: Pt, way: number, w: number): Pt => (way === 0 || way === 1 ? p : way === 2 ? { x: p.x - w, y: p.y } : { x: p.x, y: p.y - w });
/** The way out of the part whose pin is at a point. */
function pinWay(parts: { i: LtInstance; r: Ready | null; block: string | null }[], at: Pt): number {
  for (const { i, r, block } of parts) if (r && !block) for (const p of r.pins) if (key(placed(i, p.at)) === key(at)) { const a = placed(i, p.inner), d = { x: at.x - a.x, y: a.y - at.y }; return orientOf({ x: 0, y: 0 }, d); }
  return 0;
}
/** A name in a block's schematic that is one of the pins of a symbol for it. */
function isPort(name: string, sheets: { file: string; sheet: LtSheet }[], from: LtSource, file: string): boolean {
  for (const s of sheets) for (const i of s.sheet.symbols) if (`${base(i.name)}.SchDoc`.toLowerCase() === file.toLowerCase() && from.symbol(i.name)?.pins.some((p) => up(p.name) === up(name))) return true;
  return false;
}
