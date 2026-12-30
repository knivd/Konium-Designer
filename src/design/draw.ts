/** Draws circuit blocks on a sheet: the parts placed, the wires laid as the block says, a frame with its title about each. */
import { SCH_UNIT } from '../core/units';
import type { PropertyBag } from '../formats/altium/props';
import { readSchLib } from '../formats/altium/schlib';
import { SchBuilder } from '../formats/synthetic/schBuilder';
import { toBgr } from '../model/common';
import { labelBag, netLabelBag, noErcBag, partRecords, powerBag } from '../model/schPlace';
import { schItemsBounds } from '../model/schClip';
import { setSchCoord, SR } from '../model/sch';
import { packageNamed } from '../model/starter/catalogue';
import { footprintName, STARTER_PACKAGES } from '../model/starter/packages';
import { starterSchLibs } from '../model/starter/library';
import type { SymbolStyle } from '../formats/synthetic/simLib';
import { starterFootprints } from '../model/starter/footprints';
import { SHELF_SCH, padNames } from '../model/partPackage';
import type { FootprintDef } from '../formats/altium/pcblib';
import { BLOCK_LIB, blockFootprints, blockSymbol, ownFootprintOf, ownPartOf } from './parts';
import { buyOf } from './numbers';
import { arranged, type Shape } from './arrange';
import { farads, isSupply, ohms, type BlockPart, type Circuit, type Passive } from './block';

type Sym = { libRef: string; bags: PropertyBag[]; lib: string };
type XY = [number, number];
const drawings = new Map<SymbolStyle, Map<string, Sym>>();
let style: SymbolStyle = 'european';
/** Which way resistors, capacitors and coils are drawn from here on (the starter library's two styles). */
export const drawIn = (s: SymbolStyle): void => { style = s; };
function starter(): Map<string, Sym> {
  let m = drawings.get(style);
  if (!m) drawings.set(style, m = new Map(starterSchLibs(style).flatMap((f) => (readSchLib(f.bytes, f.name).symbols as unknown as Sym[]).map((s): [string, Sym] => [s.libRef, { ...s, lib: f.name }]))));
  return m;
}
function librarySymbol(mpn: string): Sym {
  const s = blockSymbol(mpn), own = s ? undefined : ownPartOf(mpn); if (own) return { ...own.symbol, lib: SHELF_SCH };
  if (!s) throw new Error(`The program does not carry the part ${mpn}`);
  return { ...s, lib: `${BLOCK_LIB}.SchLib` };
}
/** What a part by its value is drawn as: the starter library's symbol, its value, its footprint and what else is to be bought by. */
export function passive(p: Passive): { symbol: string; value: string; footprint: string; more: Record<string, string> } {
  const kind = (k: string, n: string): string => footprintName(STARTER_PACKAGES.find((x) => x.kind === k && x.name === n)!);
  if ('r' in p) return { symbol: 'Resistor', value: ohms(p.r), footprint: kind('resistor', p.pkg ?? '0603'), more: { Tolerance: p.tol ?? '1%' } };
  if ('c' in p) return { symbol: 'Capacitor', value: farads(p.c), footprint: kind('capacitor', p.pkg ?? '0603'), more: { Voltage: `${p.volts} V`, Dielectric: p.diel ?? 'X7R' } };
  if ('led' in p) return { symbol: 'LED', value: p.led, footprint: '', more: {} };
  if ('bead' in p) return { symbol: 'Ferrite Bead', value: `${p.bead}R`, footprint: kind('inductor', p.pkg ?? '0603'), more: {} };
  if (p.can) return { symbol: p.symbol, value: p.value ?? '', footprint: kind('aluminium', p.can), more: { Voltage: `${p.volts} V` } };
  return { symbol: p.symbol, value: p.value ?? '', footprint: p.pkg ? packageNamed(p.pkg)!.name : '', more: {} };
}
/** A part's symbol: the library's by its number, or the starter library's by its name. */
export const symbolOf = (n: string): Sym => starter().get(n) ?? librarySymbol(n);
/** A part bought by its value, in a few words: "10u, 50 V, X5R". */
export const partValue = (p: Passive): string => { const q = passive(p), b = buyOf(p); return [q.value || q.symbol, ...Object.values(q.more)].join(', ') + (b ? ` (${b.mpn})` : ''); };
const rec = (b: PropertyBag) => b.int('RECORD', -1);
const turned = ([x, y]: XY, q: number, over: boolean): XY => { let [a, b] = [over ? -x : x, y]; for (let k = 0; k < (q & 3); k++) [a, b] = [-b, a]; return [a, b]; };
/** The outer ends of a symbol's pins, from its origin. */
export const ends = (s: Sym): Map<string, XY> => new Map(s.bags.filter((b) => rec(b) === SR.PIN).map((b) => {
  const q = b.int('PINCONGLOMERATE', 0) & 3, l = b.int('PINLENGTH', 0), x = b.int('LOCATION.X', 0), y = b.int('LOCATION.Y', 0);
  return [b.get('DESIGNATOR')!, [[x + l, y], [x, y + l], [x - l, y], [x, y - l]][q] as XY];
}));

/**
 * Where a symbol's place in a block is taken from: the top left corner of a chip's box (its reference point is in the box's
 * middle, 26.280, and the pins are counted from the corner), else its reference point.
 */
export const corner = (s: Sym): XY => {
  const r = s.bags.filter((b) => rec(b) === SR.RECTANGLE), xs = r.flatMap((b) => [b.int('LOCATION.X', 0), b.int('CORNER.X', 0)]), ys = r.flatMap((b) => [b.int('LOCATION.Y', 0), b.int('CORNER.Y', 0)]);
  return r.length === 1 && Math.max(...xs) - Math.min(...xs) >= 50 ? [Math.min(...xs), Math.max(...ys)] : [0, 0];
};

/** A part's symbol as arrange.ts asks for it: its pins' ends from its box's corner, the way they look out, and its box. */
function shapeOf(p: BlockPart): Shape {
  const s = typeof p.is === 'string' ? librarySymbol(p.is) : starter().get(passive(p.is).symbol)!, c = typeof p.is === 'string' ? corner(s) : [0, 0] as XY, own = new Map(s.bags.filter((b) => rec(b) === SR.PIN).map((b) => [b.get('DESIGNATOR')!, { way: b.int('PINCONGLOMERATE', 0) & 3, asks: b.int('ELECTRICAL', 0) === 0 }]));
  const r = s.bags.filter((b) => rec(b) === SR.RECTANGLE), xs = r.flatMap((b) => [b.int('LOCATION.X', 0) - c[0], b.int('CORNER.X', 0) - c[0]]), ys = r.flatMap((b) => [b.int('LOCATION.Y', 0) - c[1], b.int('CORNER.Y', 0) - c[1]]), e = [...ends(s)].map(([n, [x, y]]) => [n, { at: [x - c[0], y - c[1]] as XY, ...own.get(n)! }] as const);
  return { pins: new Map(e), box: { x0: Math.min(...xs, ...e.map(([, q]) => q.at[0])), y0: Math.min(...ys, ...e.map(([, q]) => q.at[1])), x1: Math.max(...xs, ...e.map(([, q]) => q.at[0])), y1: Math.max(...ys, ...e.map(([, q]) => q.at[1])) }, body: r.length === 1 ? { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) } : { w: 0, h: 0 } };
}
/** A circuit ready to be drawn: one kept as data is laid out first. */
export const settled = (c: Circuit, net: (n: string) => string = (n) => n): Circuit => arranged(c, shapeOf, net);

export interface Drawn { box: { x0: number; y0: number; x1: number; y1: number }; pins: Map<string, XY> }
export interface DrawOptions { /** The block's names for nets and parts → the design's. */ net?: (n: string) => string; ref?: (r: string) => string }
const wide = (t: string, size = 10): number => t.length * size * 0.56;

/** Draws a circuit with its origin at `o`. Says what cannot be drawn as an Error: a block that is wrong is not drawn quietly. */
export function drawCircuit(b: SchBuilder, c0: Circuit, o: XY, opt: DrawOptions = {}): Drawn {
  const c = settled(c0, opt.net);
  const net = opt.net ?? ((n) => n), ref = opt.ref ?? ((r) => r), pins = new Map<string, XY>(), box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const reach = (x: number, y: number) => { box.x0 = Math.min(box.x0, x); box.x1 = Math.max(box.x1, x); box.y0 = Math.min(box.y0, y); box.y1 = Math.max(box.y1, y); };
  const put = (bag: PropertyBag) => { b.bags.push(bag); b.bags[0]!.setRaw('WEIGHT', String(b.bags.length - 1)); };
  const vec = ([x, y]: XY) => ({ x: (o[0] + x) * SCH_UNIT, y: (o[1] + y) * SCH_UNIT });
  for (const p of c.parts) place(p);
  function place(p: BlockPart): void {
    const buy = typeof p.is === 'string' ? null : buyOf(p.is), by = typeof p.is === 'string' ? null : passive(p.is), s = by ? starter().get(by.symbol) : librarySymbol(p.is as string);
    if (!s) throw new Error(`${p.ref}: no symbol`);
    const [px, py, q = 0, over = false] = p.at, e = ends(s), head = turned(by ? [0, 0] : corner(s), q, over), from = p.pin ? turned(e.get(p.pin)!, q, over) : head, x = px - from[0]!, y = py - from[1]!;
    for (const [n, v] of e) { const t = turned(v, q, over); pins.set(`${p.ref}.${n}`, [x + t[0], y + t[1]]); reach(x + t[0], y + t[1]); }
    const items = partRecords(s, s.lib).map((i) => ({ ...i, bag: i.bag.clone() }));
    if (by) for (const { bag } of items) {
      if (rec(bag) === SR.PARAMETER && bag.get('NAME') === 'Value' && by.value) bag.set('TEXT', by.value);
      if (rec(bag) === SR.PARAMETER && bag.get('NAME') === 'Comment' && by.value && bag.get('TEXT') !== '=Value') bag.set('TEXT', by.value);
      // (its footprint goes with the sheet, in the project's own library: it is looked for by its name in any)
      if (rec(bag) === SR.IMPLEMENTATION) bag.delete('MODELDATAFILE0');
      if (rec(bag) === SR.IMPLEMENTATION && by.footprint) { if (bag.get('MODELNAME') === by.footprint) bag.set('ISCURRENT', 'T'); else bag.delete('ISCURRENT'); }
    }
    if (by?.footprint && !items.some((i) => rec(i.bag) === SR.IMPLEMENTATION && i.bag.get('MODELNAME') === by.footprint)) throw new Error(`${p.ref}: ${by.symbol} has no footprint ${by.footprint}`);
    // (turned over left to right: over top to bottom and half a turn)
    const at = b.placePart(items, [o[0] + x, o[1] + y], { designator: ref(p.ref), quarter: over ? (q + 2) & 3 : q, flip: over }), first = at + 1;
    for (const [NAME, TEXT] of Object.entries({ ...(by?.more ?? {}), ...(buy ? { Manufacturer: buy.maker, 'Manufacturer Part Number': buy.mpn } : {}), Why: `${p.why.text} (${p.why.from})` })) b.add({ RECORD: SR.PARAMETER, OWNERINDEX: at, OWNERPARTID: -1, NAME, TEXT, ISHIDDEN: true, FONTID: 1 }, { LOCATION: { x: o[0] + x, y: o[1] + y } });
    const solid = schItemsBounds(b.bags.slice(first).filter((g) => ![SR.DESIGNATOR, SR.PARAMETER].includes(rec(g) as never) && rec(g) > 0).map((bag) => ({ bag })));
    if (solid) { reach(solid.minX / SCH_UNIT - o[0], solid.minY / SCH_UNIT - o[1]); reach(solid.maxX / SCH_UNIT - o[0], solid.maxY / SCH_UNIT - o[1]); }
    // The designator and the value, upright, beside a part standing up and above one lying down
    const lying = q % 2 === 1, tx = p.text ?? (by || p.at[2] !== undefined ? (lying ? [-18, 8, 4, 8] : [/Capacitor/.test(by?.symbol ?? '') ? 12 : 8, 4, /Capacitor/.test(by?.symbol ?? '') ? 12 : 8, -8]) : null);
    if (tx) for (const bag of b.bags.slice(first)) {
      const d = rec(bag) === SR.DESIGNATOR, v = rec(bag) === SR.PARAMETER && bag.get('NAME') === 'Comment'; if (!d && !v) continue;
      setSchCoord(bag, 'LOCATION.X', (o[0] + x + head[0] + tx[d ? 0 : 2]!) * SCH_UNIT); setSchCoord(bag, 'LOCATION.Y', (o[1] + y + head[1] + tx[d ? 1 : 3]!) * SCH_UNIT); bag.delete('ORIENTATION'); bag.delete('JUSTIFICATION'); bag.delete('ISMIRRORED');
      const t = d ? ref(p.ref) : by?.value || String(p.is); reach(x + head[0] + tx[d ? 0 : 2]! + wide(t), y + head[1] + tx[d ? 1 : 3]!);
    }
  }
  const place2 = (t: string): XY => { const m = /^(-?\d+),(-?\d+)$/.exec(t); if (m) return [Number(m[1]), Number(m[2])]; const p = pins.get(t); if (!p) throw new Error(`No pin ${t}`); return p; };
  for (const w of c.wires) {
    const [head, ...rest] = w.trim().split(/\s+/), pts: XY[] = [place2(head!)];
    for (const t of rest) {
      const [x, y] = pts.at(-1)!, m = /^([LRUDxy])(-?\d+)$/.exec(t), n = Number(m?.[2]);
      const to: XY = !m ? place2(t) : m[1] === 'L' ? [x - n, y] : m[1] === 'R' ? [x + n, y] : m[1] === 'U' ? [x, y + n] : m[1] === 'D' ? [x, y - n] : m[1] === 'x' ? [n, y] : [x, n];
      if (to[0] !== x && to[1] !== y) throw new Error(`"${w}": from ${x},${y} to ${t} (${to.join(',')}) is not straight`);
      if (to[0] !== x || to[1] !== y) pts.push(to);
    }
    if (pts.length < 2) throw new Error(`"${w}" goes nowhere`);
    b.wire(...pts.map(([x, y]): XY => [o[0] + x, o[1] + y])); for (const p of pts) reach(...p);
  }
  for (const [n, t, way] of c.power) {
    const ground = /^(GND|0V)$/.test(n), p = place2(t), bag = powerBag(ground ? 4 : 2, net(n), vec(p)), l = wide(net(n)); if (ground) bag.set('SHOWNETNAME', 'F'); if (way) bag.set('ORIENTATION', way === 'L' ? '2' : '0'); put(bag);
    if (way) { reach(p[0] + (way === 'L' ? -1 : 1) * (ground ? 14 : 14 + l), p[1]); continue; }
    reach(p[0] - (ground ? 8 : l / 2), p[1] + (ground ? -14 : 22)); reach(p[0] + (ground ? 8 : l / 2), p[1]);
  }
  for (const [n, t, way, len] of c.labels) {
    if (isSupply(net(n))) throw new Error(`${net(n)} is a supply: a net label would be another net`);
    const p = place2(t), l = len ?? Math.ceil((wide(net(n)) + 8) / 10) * 10, end: XY = way === 'L' ? [p[0] - l, p[1]] : way === 'R' ? [p[0] + l, p[1]] : p;
    if (way) b.wire([o[0] + p[0], o[1] + p[1]], [o[0] + end[0], o[1] + end[1]]);
    const x = way === 'R' ? Math.max(p[0], Math.round((end[0] - wide(net(n))) / 10) * 10) : end[0]; put(netLabelBag(net(n), vec([x, p[1]]))); reach(...end); reach(x + wide(net(n)), p[1] + 10);
  }
  for (const k of [...Object.keys(c.open), ...Object.keys(c.quiet ?? {})]) put(noErcBag(vec(place2(k))));
  for (const k of Object.keys(c.still ?? {})) put(noErcBag(vec(place2(k)), ['Nets with no driving source']));
  return { box, pins };
}

const GREY = toBgr(0x8a94a3), INK = toBgr(0x1d3557);
/** The fonts a sheet of blocks has: 1 the parts' and the nets', 2 the notes', 3 the titles'. */
export const sheetHead = (w: number, h: number): Record<string, string | number | boolean> => ({ RECORD: SR.SHEET, FONTIDCOUNT: 3, SIZE1: 10, FONTNAME1: 'Arial', SIZE2: 9, FONTNAME2: 'Arial', SIZE3: 13, FONTNAME3: 'Arial', BOLD3: true, USECUSTOMSHEET: true, CUSTOMX: w, CUSTOMY: h, CUSTOMXZONES: 6, CUSTOMYZONES: 4, CUSTOMMARGINWIDTH: 20, BORDERON: false,
  AREACOLOR: toBgr(0xffffff), SNAPGRIDON: true, SNAPGRIDSIZE: 10, VISIBLEGRIDON: true, VISIBLEGRIDSIZE: 10, HOTSPOTGRIDON: true, HOTSPOTGRIDSIZE: 4 });
/** The room a circuit takes with its frame: left and bottom of the frame from the circuit's origin, and its size. */
export function framed(c: Circuit, title: string, opt: DrawOptions = {}): { x: number; y: number; w: number; h: number } {
  const { box } = drawCircuit(new SchBuilder(), c, [0, 0], opt), up = (v: number) => Math.ceil(v / 10) * 10, x = -up(-box.x0) - 20, y = -up(-box.y0) - 10 - 14 * c.notes.length - 10;
  return { x, y, w: up(Math.max(box.x1 - x + 20, wide(title, 13) + 30, ...c.notes.map((n) => wide(n, 9) + 30))), h: up(box.y1) + 40 - y };
}
/** Words on the sheet, in one of its fonts. */
export function say(b: SchBuilder, t: string, x: number, y: number, font: number): void {
  const bag = labelBag(t, { x: x * SCH_UNIT, y: y * SCH_UNIT }); bag.set('FONTID', String(font)); bag.set('COLOR', String(INK)); b.bags.push(bag); b.bags[0]!.setRaw('WEIGHT', String(b.bags.length - 1));
}
/** A block in its frame, the frame's lower left corner at `at`. */
export function drawFramed(b: SchBuilder, c: Circuit, title: string, at: XY, opt: DrawOptions = {}): Drawn {
  const f = framed(c, title, opt), o: XY = [at[0] - f.x, at[1] - f.y];
  b.add({ RECORD: SR.RECTANGLE, OWNERPARTID: -1, LINEWIDTH: 1, COLOR: GREY, AREACOLOR: toBgr(0xffffff), TRANSPARENT: true }, { LOCATION: { x: at[0], y: at[1] }, CORNER: { x: at[0] + f.w, y: at[1] + f.h } });
  say(b, title, at[0] + 10, at[1] + f.h - 22, 3);
  c.notes.forEach((n, k) => say(b, n, at[0] + 10, at[1] + 10 + 14 * (c.notes.length - 1 - k), 2));
  return drawCircuit(b, c, o, opt);
}

let shapes: Map<string, FootprintDef> | null = null;
/** A footprint the sheets name: from the blocks' own library, or the starter library's. */
export function footprintFor(name: string): FootprintDef | undefined {
  shapes ??= new Map([...starterFootprints(), ...(blockFootprints().footprints as FootprintDef[])].map((f) => [f.name, f]));
  return shapes.get(name) ?? ownFootprintOf(name);
}
/** The names of a footprint's pads. */
export const padsFor = (footprint: string): Set<string> | null => { const f = footprintFor(footprint); return f ? new Set(padNames(f.records)) : null; };
