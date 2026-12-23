/**
 * Boards and footprints of gEDA PCB, and of pcb-rnd in the same format (.pcb, .fp), as its manual describes
 * the format: commands with their values in [ ] or ( ), and what belongs to one in ( ) after it. A length with
 * no unit is in hundredths of a thousandth of an inch in [ ] and in thousandths in ( ). Here: this program's
 * units (10,000 to a thousandth of an inch), Y up, angles anticlockwise from the right.
 */
import type { Pt } from '../schWires';

type Arg = { s: string } | { n: number; unit: string };
interface Node { name: string; fine: boolean; args: Arg[]; kids: Node[] }

const MIL = 10_000, UNIT: Record<string, number> = { km: MIL / 2.54e-8, m: MIL / 2.54e-5, cm: MIL / 2.54e-3, dm: MIL / 2.54e-4, mm: MIL / 0.0254, um: MIL / 25.4, nm: MIL / 25_400, in: MIL * 1000, mil: MIL, dmil: MIL / 10, cmil: MIL / 100 };
const STOP = /[\s()[\]"'#]/;

function parse(text: string): Node[] {
  let i = 0;
  const n = text.length;
  const skip = (): void => { for (;;) { while (i < n && /\s/.test(text[i]!)) i++; if (text[i] !== '#') return; while (i < n && text[i] !== '\n') i++; } };
  const word = (): string => { const a = i; while (i < n && !STOP.test(text[i]!)) i++; return text.slice(a, i); };
  const args = (close: string): Arg[] => {
    const out: Arg[] = [];
    for (;;) {
      skip();
      const c = text[i];
      if (c === undefined) return out;
      if (c === close) { i++; return out; }
      if (c === '"') {
        let s = '';
        for (i++; i < n && text[i] !== '"'; i++) { if (text[i] === '\\' && i + 1 < n) i++; s += text[i]; }
        i++;
        out.push({ s });
      } else if (c === "'") { const e = text[i + 1] === '\\' ? i + 3 : i + 2; out.push({ s: text[e - 1] ?? '' }); i = e + 1; } else {
        const w = word();
        if (!w) { i++; continue; }
        const m = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)([a-z]*)$/i.exec(w);
        out.push(/^0x/i.test(w) ? { n: parseInt(w, 16), unit: '' } : m ? { n: Number(m[1]), unit: m[2]!.toLowerCase() } : { s: w });
      }
    }
  };
  const list = (inner: boolean): Node[] => {
    const out: Node[] = [];
    for (;;) {
      skip();
      const c = text[i];
      if (c === undefined) return out;
      if (c === ')' || c === ']') { i++; if (inner) return out; continue; }
      const name = c === '(' || c === '[' ? '' : word();
      skip();
      const open = text[i];
      if (open !== '(' && open !== '[') { if (!name) i++; continue; }
      i++;
      // `Hole ( [x y] … )`: a list at once, with no values of its own
      if (/^hole$/i.test(name)) { out.push({ name, fine: false, args: [], kids: list(true) }); continue; }
      const node: Node = { name, fine: open === '[', args: args(open === '[' ? ']' : ')'), kids: [] };
      out.push(node);
      if (!name) continue;
      const back = i;
      skip();
      if (text[i] === '(' && /^(symbol|element|layer|netlist|net|polygon)$/i.test(name)) { i++; node.kids = list(true); } else i = back;
    }
  };
  return list(false);
}

export interface GpFlags { has: Set<string>; /** Layer (from 0) → how a pin joins a polygon there: 1 to 5. */ therm: Map<number, number>; shape: number }
export interface GpPin extends Pt { size: number; gap: number; mask: number; hole: number; name: string; number: string; flags: GpFlags }
export interface GpPad { a: Pt; b: Pt; size: number; gap: number; mask: number; name: string; number: string; flags: GpFlags }
export interface GpLine { a: Pt; b: Pt; width: number; gap: number; flags: GpFlags }
/** An arc from its start, anticlockwise when the sweep is positive. */
export interface GpArc { at: Pt; rx: number; ry: number; start: number; sweep: number; width: number; gap: number; flags: GpFlags }
export interface GpText { at: Pt; dir: number; scale: number; text: string; flags: GpFlags }
export interface GpPoly { pts: Pt[]; holes: Pt[][]; flags: GpFlags }
export interface GpVia extends Pt { size: number; gap: number; mask: number; hole: number; name: string; from: number; to: number; flags: GpFlags }
/** A part: its mark on the board; its pins, pads and drawing from the mark, as they lie there (on the lower side too). */
export interface GpElement { flags: GpFlags; desc: string; ref: string; value: string; mark: Pt; text: GpText; pins: GpPin[]; pads: GpPad[]; lines: GpLine[]; arcs: GpArc[]; attrs: Map<string, string> }
export interface GpLayer { n: number; name: string; type: string; lines: GpLine[]; arcs: GpArc[]; polys: GpPoly[]; texts: GpText[] }
export interface GpStyle { name: string; width: number; via: number; drill: number; gap: number }
export interface GpBoard {
  name: string; w: number; h: number; layers: GpLayer[]; /** Layer numbers of each group; the groups of the two sides. */ groups: number[][]; top: number; bottom: number;
  elements: GpElement[]; vias: GpVia[]; nets: { name: string; style: string; pins: string[] }[]; styles: GpStyle[];
  /** Smallest gap, line, silk, drill, ring; 0 where the file has none. */ drc: { gap: number; line: number; silk: number; drill: number; ring: number };
  thermal: number; /** What parts show: 1 the reference, 2 the description, 0 the value. */ shows: 0 | 1 | 2; version: number;
}

const uncommented = (head: string): string => head.replace(/^﻿/, '').replace(/^(?:\s*(?:#[^\n]*)?\r?\n)*\s*/, '');
export const isGedaPcb = (head: string): boolean => /^(?:FileVersion\s*\[|PCB\s*[[(]\s*")/.test(uncommented(head)) || (/^\s*# release: pcb/i.test(head) && !/^\s*Element/m.test(head));
export const isGedaFootprint = (head: string): boolean => /^Element\s*[[(]/.test(uncommented(head));

const str = (a: Arg | undefined): string => (a === undefined ? '' : 's' in a ? a.s : String(a.n)), num = (a: Arg | undefined): number => (a === undefined ? 0 : 's' in a ? Number(a.s) || 0 : a.n);
/** Bits of the flags written as a number, by the object they are on. */
const BITS: Record<'pin' | 'pad' | 'line' | 'poly' | 'element' | 'text', [number, string][]> = {
  pin: [[0x8, 'hole'], [0x80, 'onsolder'], [0x100, 'square'], [0x800, 'octagon']], pad: [[0x8, 'nopaste'], [0x80, 'onsolder'], [0x100, 'square'], [0x4000, 'edge2']],
  line: [[0x20, 'clearline']], poly: [[0x10, 'clearpoly'], [0x20, 'fullpoly']], element: [[0x10, 'hidename'], [0x80, 'onsolder']], text: [[0x20, 'clearline'], [0x80, 'onsolder']],
};
function flagsOf(a: Arg | undefined, kind: keyof typeof BITS): GpFlags {
  const out: GpFlags = { has: new Set(), therm: new Map(), shape: 0 };
  if (a === undefined) return out;
  if (!('s' in a) || /^\d/.test(a.s)) {
    const v = 's' in a ? Number(a.s) || 0 : a.n;
    for (const [bit, name] of BITS[kind]) if (v & bit) out.has.add(name);
    // (a thermal of the oldest files: a bit to a layer above the rest)
    if (kind === 'pin') for (let k = 0; k < 8; k++) if (v & (0x10000 << k)) out.therm.set(k, 1);
    return out;
  }
  for (const m of a.s.matchAll(/([a-z]\w*)(?:\(([^)]*)\))?/gi)) {
    const name = m[1]!.toLowerCase();
    if (name === 'thermal') {
      for (const t of (m[2] ?? '').split(',')) { const q = /^\s*(\d+)(?:-(\d+))?\s*([+SXt]?)/.exec(t); if (q) for (let k = Number(q[1]); k <= Math.min(Number(q[2] ?? q[1]), 255); k++) out.therm.set(k, q[3] ? { '+': 2, S: 3, X: 4, t: 5 }[q[3]]! : 1); }
    } else if (name === 'shape') out.shape = parseInt(m[2] ?? '', 10) || 0; else out.has.add(name);
  }
  return out;
}

export function readGedaPcb(text: string): GpBoard {
  const nodes = parse(text), board: GpBoard = { name: '', w: 0, h: 0, layers: [], groups: [], top: 0, bottom: 1, elements: [], vias: [], nets: [], styles: [], drc: { gap: 0, line: 0, silk: 0, drill: 0, ring: 0 }, thermal: 0.5, shows: 0, version: 0 };
  let groups = '';
  for (const n of nodes) {
    const L = (k: number): number => lengthOf(n, k), last = n.args.length - 1;
    switch (n.name.toLowerCase()) {
      case 'fileversion': board.version = num(n.args[0]); break;
      case 'pcb': board.name = str(n.args[0]); board.w = L(1); board.h = L(2); break;
      case 'thermal': board.thermal = num(n.args[0]) || 0.5; break;
      case 'drc': board.drc = { gap: L(0), line: L(2), silk: L(3), drill: L(4), ring: L(5) }; break;
      case 'flags': { const a = n.args[0]; board.shows = a && 's' in a ? (/nameonpcb/i.test(a.s) ? 1 : /description/i.test(a.s) ? 2 : 0) : num(a) & 0x40 ? 1 : num(a) & 0x20 ? 2 : 0; break; }
      case 'groups': groups = str(n.args[0]); break;
      case 'styles': board.styles = str(n.args[0]).split(':').flatMap((s): GpStyle[] => {
        const w = s.split(',').map((x) => x.trim()), v = w.slice(1).map((x) => { const m = /^([\d.]+)\s*([a-z]*)$/i.exec(x); return m ? Number(m[1]) * (UNIT[m[2]!.toLowerCase()] ?? (n.fine ? MIL / 100 : MIL)) : 0; });
        return w[0] && v[0] ? [{ name: w[0], width: v[0], via: v[1] ?? 0, drill: v[2] ?? 0, gap: v[3] ?? 0 }] : [];
      }); break;
      case 'via': {
        const flags = flagsOf(n.args[last], 'pin'), size = L(2), at = { x: L(0), y: -L(1) }, k = n.args.findIndex((a, i) => i > 2 && 's' in a), v = k < 0 ? last : k;
        // values before the name: 3 to 6, and the two layers of a buried one
        const base = { ...at, size, name: str(n.args[v]), from: 0, to: 0, flags };
        if (v >= 6) board.vias.push({ ...base, gap: L(3), mask: L(4), hole: L(5), ...(v >= 8 ? { from: num(n.args[6]), to: num(n.args[7]) } : {}) });
        else if (v === 5) board.vias.push({ ...base, gap: L(3), mask: size + L(3), hole: L(4) }); else board.vias.push({ ...base, gap: 30 * MIL, mask: size + 6 * MIL, hole: v === 4 ? L(3) : size / 2 });
        break;
      }
      case 'element': board.elements.push(elementOf(n)); break;
      case 'layer': board.layers.push(layerOf(n)); break;
      case 'netlist': for (const k of n.kids) if (/^net$/i.test(k.name)) board.nets.push({ name: str(k.args[0]), style: str(k.args[1]).replace(/^\(unknown\)$/, ''), pins: k.kids.filter((c) => /^connect$/i.test(c.name)).map((c) => str(c.args[0])) }); break;
    }
  }
  if (!board.layers.length && !board.elements.length && !board.vias.length) throw new Error('no board in it');
  sides(board, groups);
  return board;
}
const lengthOf = (n: Node, k: number): number => { const a = n.args[k]; return a === undefined || 's' in a ? 0 : a.n * (a.unit ? UNIT[a.unit] ?? MIL : n.fine ? MIL / 100 : MIL); };

/** The groups that are one sheet of copper, and which are the board's two sides. */
function sides(b: GpBoard, groups: string): void {
  const n = b.layers.length;
  let top = -1, bottom = -1;
  b.groups = groups.split(':').map((g, i) => g.split(',').flatMap((w) => { const v = w.trim(); if (/^[ct]$/i.test(v)) { top = i; return []; } if (/^[sb]$/i.test(v)) { bottom = i; return []; } const k = parseInt(v, 10); return k > 0 ? [k] : []; })).filter((g, i) => g.length || i === top || i === bottom);
  // A layer in no group is one of its own
  for (const l of b.layers) if (!b.groups.some((g) => g.includes(l.n))) b.groups.push([l.n]);
  // What kind each is: as the file says, else by its name; the last two are the silks, the lower side's first
  b.layers.forEach((l, i) => { if (!l.type) l.type = i >= n - 2 && n > 2 && /silk/i.test(l.name) ? 'silk' : /^(outline|contour)/i.test(l.name) ? 'outline' : /^route$/i.test(l.name) ? 'outline' : /silk/i.test(l.name) ? 'silk' : /^(fab|assy|notes?|keep-?out|mask|paste)\b/i.test(l.name) ? /^[a-z]+/i.exec(l.name)![0].toLowerCase().replace('note', 'notes').replace('notess', 'notes') : 'copper'; });
  const silk = b.layers.filter((l) => l.type === 'silk'), of = (l?: GpLayer): number => (l ? b.groups.findIndex((g) => g.includes(l.n)) : -1);
  b.top = top >= 0 ? top : of(silk.at(-1)); b.bottom = bottom >= 0 ? bottom : of(silk.at(-2));
  if (b.top < 0) b.top = 0;
  if (b.bottom < 0 || b.bottom === b.top) b.bottom = b.groups.findIndex((_, i) => i !== b.top);
}

function layerOf(n: Node): GpLayer {
  const out: GpLayer = { n: num(n.args[0]), name: str(n.args[1]), type: str(n.args[2]).toLowerCase(), lines: [], arcs: [], polys: [], texts: [] };
  for (const k of n.kids) {
    const L = (i: number): number => lengthOf(k, i), last = k.args.length - 1, P = (i: number): Pt => ({ x: L(i), y: -L(i + 1) });
    switch (k.name.toLowerCase()) {
      case 'line': out.lines.push({ a: P(0), b: P(2), width: L(4), gap: last >= 6 ? L(5) : 30 * MIL, flags: flagsOf(k.args[last], 'line') }); break;
      case 'arc': { const o = last >= 8 ? 1 : 0; out.arcs.push({ at: P(0), rx: L(2), ry: L(3), width: L(4), gap: o ? L(5) : 30 * MIL, start: num(k.args[5 + o]) + 180, sweep: num(k.args[6 + o]), flags: flagsOf(k.args[last], 'line') }); break; }
      case 'rectangle': { const a = P(0), w = L(2), h = L(3); out.polys.push({ pts: [a, { x: a.x + w, y: a.y }, { x: a.x + w, y: a.y - h }, { x: a.x, y: a.y - h }], holes: [], flags: flagsOf(k.args[last], 'poly') }); break; }
      case 'text': { const s = k.args.findIndex((a, i) => i > 1 && 's' in a); if (s > 0) out.texts.push({ at: P(0), dir: num(k.args[2]) & 3, scale: s > 3 ? num(k.args[3]) : 100, text: str(k.args[s]), flags: flagsOf(k.args[s + 1], 'text') }); break; }
      case 'polygon': { const ring = (l: Node[]): Pt[] => l.filter((q) => !q.name).map((q) => ({ x: lengthOf(q, 0), y: -lengthOf(q, 1) })); out.polys.push({ pts: ring(k.kids), holes: k.kids.filter((q) => /^hole$/i.test(q.name)).map((q) => ring(q.kids)).filter((r) => r.length > 2), flags: flagsOf(k.args[0], 'poly') }); break; }
    }
  }
  return out;
}

function elementOf(n: Node): GpElement {
  const a = n.args, L = (i: number): number => lengthOf(n, i);
  // [flags] description, name [, value] [, the mark], the text's place, direction, size and flags: 11 values since 2004, 9, 8 and 7 before
  const flagged = a.length >= 8, s = flagged ? 1 : 0, valued = a.length >= 9, k = s + (valued ? 3 : 2), marked = a.length >= 11;
  const text = { dir: num(a[k + (marked ? 4 : 2)]) & 3, scale: num(a[k + (marked ? 5 : 3)]) || 100, flags: flagsOf(a[k + (marked ? 6 : 4)], 'text') };
  const old = n.kids.find((q) => /^mark$/i.test(q.name)), firstPin = n.kids.find((q) => /^(pin|pad)$/i.test(q.name)), from = old ?? firstPin;
  const mark: Pt = marked ? { x: L(k), y: -L(k + 1) } : from ? { x: lengthOf(from, 0), y: -lengthOf(from, 1) } : { x: L(k), y: -L(k + 1) }, off = marked ? { x: 0, y: 0 } : mark;
  const out: GpElement = { flags: flagsOf(flagged ? a[0] : undefined, 'element'), desc: str(a[s]), ref: str(a[s + 1]), value: valued ? str(a[s + 2]) : '', mark, attrs: new Map(), pins: [], pads: [], lines: [], arcs: [],
    text: { ...text, at: marked ? { x: L(k + 2), y: -L(k + 3) } : { x: L(k) - mark.x, y: -L(k + 1) - mark.y }, text: '' } };
  for (const q of n.kids) {
    const M = (i: number): number => lengthOf(q, i), z = q.args.length - 1, P = (i: number): Pt => ({ x: M(i) - off.x, y: -M(i + 1) - off.y }), w = q.args.findIndex((v) => 's' in v), two = w >= 0 && w + 2 <= z && 's' in (q.args[w + 1] ?? { n: 0 }), name = str(q.args[w]), number = two ? str(q.args[w + 1]) : '';
    switch (q.name.toLowerCase()) {
      case 'pin': {
        const size = M(2), flags = flagsOf(q.args[z], 'pin');
        // (the oldest: a number that is the place in the list, or none at all)
        const own = number || (two ? '' : String(out.pins.length + 1));
        out.pins.push(w >= 6 ? { ...P(0), size, gap: M(3), mask: M(4), hole: M(5), name, number: own, flags } : { ...P(0), size, gap: 30 * MIL, mask: size + 6 * MIL, hole: w === 4 ? M(3) : size / 2, name, number: own, flags });
        break;
      }
      case 'pad': { const size = M(4), own = number || (two ? '' : String(out.pads.length + 1)), b = { a: P(0), b: P(2), size, name, number: own, flags: flagsOf(q.args[z], 'pad') }; out.pads.push(w >= 7 ? { ...b, gap: M(5), mask: M(6) } : { ...b, gap: 30 * MIL, mask: size + 6 * MIL }); break; }
      case 'elementline': out.lines.push({ a: P(0), b: P(2), width: M(4), gap: 0, flags: flagsOf(undefined, 'line') }); break;
      case 'elementarc': out.arcs.push({ at: P(0), rx: M(2), ry: M(3), start: num(q.args[4]) + 180, sweep: num(q.args[5]), width: M(6), gap: 0, flags: flagsOf(undefined, 'line') }); break;
      case 'attribute': out.attrs.set(str(q.args[0]), str(q.args[1])); break;
    }
  }
  return out;
}
/** A footprint file: its one part. */
export function readGedaFootprint(text: string): GpElement {
  const n = parse(text).find((x) => /^element$/i.test(x.name));
  if (!n) throw new Error('no footprint in it');
  return elementOf(n);
}
