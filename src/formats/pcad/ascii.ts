/**
 * P-CAD's text files (ACCEL_ASCII, PCAD_ASCII, TangoPRO_ASCII): lists in brackets, each opening with its name,
 * in capitals or not; lengths in the file's unit unless they say another; a semicolon opens a remark. What a
 * schematic's text says, as the binary reader gives it.
 */
import { JUSTIFY, MIL, type PcAttr, type PcComp, type PcDesign, type PcPin, type PcShape, type PcSheet, type PcSymbol, type PcSymbolDef, type PcText, type Pt } from './model';

/** A word in quotes, told from a bare one. */
export class Quoted { constructor(readonly s: string) {} }
export type PItem = string | Quoted | PNode;
export interface PNode { k: string; items: PItem[] }
const HEAD = /^\uFEFF?\s*(?:;[^\n]*\n\s*)*(ACCEL|PCAD|P-CAD|TangoPRO)_ASCII\b/i;
export const isPcadAscii = (head: string): boolean => HEAD.test(head);

export function parsePcad(text: string): PNode {
  const m = HEAD.exec(text);
  if (!m) throw new Error('not a P-CAD text file');
  const top: PNode = { k: '', items: [] }, stack = [top], n = text.length;
  let i = m[0].length;
  while (i < n) {
    const c = text.charCodeAt(i);
    if (c <= 32) { i++; continue; }
    if (c === 59) { while (i < n && text.charCodeAt(i) !== 10) i++; continue; }
    if (c === 41) { if (stack.length > 1) stack.pop(); i++; continue; }
    if (c === 34) {
      let out = '', from = ++i;
      for (; i < n; i++) {
        const q = text.charCodeAt(i);
        if (q === 34) break;
        if (q !== 92) continue;
        const e = text[i + 1], w = e === 'n' ? '\n' : e === 't' ? '\t' : e === '"' || e === '\\' ? e : undefined;
        if (w !== undefined) { out += text.slice(from, i) + w; from = ++i + 1; }
      }
      stack.at(-1)!.items.push(new Quoted(out + text.slice(from, i)));
      i++; continue;
    }
    const open = c === 40;
    if (open) { i++; while (i < n && text.charCodeAt(i) <= 32) i++; }
    const from = i;
    while (i < n) { const q = text.charCodeAt(i); if (q <= 32 || q === 40 || q === 41 || q === 34 || q === 59) break; i++; }
    const word = text.slice(from, i);
    if (open) {
      if (stack.length > 200) throw new Error('its brackets go too deep');
      const node: PNode = { k: word.toLowerCase(), items: [] };
      stack.at(-1)!.items.push(node); stack.push(node);
    } else if (word) stack.at(-1)!.items.push(word); else i++;
  }
  return top;
}

export const isNode = (x: PItem | undefined): x is PNode => typeof x === 'object' && !(x instanceof Quoted);
export const all = (n: PNode | undefined, ...k: string[]): PNode[] => (n ? n.items.filter((x): x is PNode => isNode(x) && k.includes(x.k)) : []);
export const one = (n: PNode | undefined, k: string): PNode | undefined => n?.items.find((x): x is PNode => isNode(x) && x.k === k);
const flat = (n: PNode | undefined): (string | Quoted)[] => (n ? n.items.filter((x): x is string | Quoted => !isNode(x)) : []);
/** A list's words, those in quotes and the bare ones alike. */
export const word = (n: PNode | undefined, i = 0): string => { const w = flat(n)[i]; return w === undefined ? '' : typeof w === 'string' ? w : w.s; };
export const says = (n: PNode | undefined, k: string): string => word(one(n, k));
export const yes = (n: PNode | undefined, k: string, or = false): boolean => { const c = one(n, k); return c ? /^t/i.test(word(c) || 'true') : or; };
export const figure = (n: PNode | undefined, i = 0, or = 0): number => { const v = parseFloat(word(n, i)); return Number.isFinite(v) ? v : or; };
const UNITS: Record<string, number> = { mil: MIL, mm: 100_000, in: 1000 * MIL };

/** Lengths and what is made of them, in the unit the file's heading names. */
export class PcadText {
  readonly unit: number;
  constructor(readonly root: PNode) { this.unit = UNITS[says(one(root, 'asciiheader'), 'fileunits').toLowerCase()] ?? MIL; }
  /** The lengths in a list, in order: a unit may stand on the number or after it. */
  lengths(n: PNode | undefined): number[] {
    const out: number[] = [];
    for (const w of flat(n)) {
      const s = typeof w === 'string' ? w : w.s, m = /^([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)\s*(mil|mm|in)?/i.exec(s);
      if (m) out.push(Math.round(parseFloat(m[1]!) * (m[2] ? UNITS[m[2].toLowerCase()]! : this.unit)));
      else { const u = UNITS[s.toLowerCase()]; if (u && out.length) out[out.length - 1] = Math.round((out.at(-1)! / this.unit) * u); }
    }
    return out;
  }
  len(n: PNode | undefined, k: string, or = 0): number { const c = one(n, k); return c ? this.lengths(c)[0] ?? or : or; }
  pt(n: PNode | undefined): Pt { const [x = 0, y = 0] = this.lengths(n); return { x, y }; }
  at(n: PNode | undefined): Pt { return this.pt(one(n, 'pt')); }
  pts(n: PNode | undefined): Pt[] { return all(n, 'pt').map((p) => this.pt(p)); }
  /** A text's look; its words are the list's own quoted word, or another. */
  text(n: PNode, words?: string): PcText {
    return { at: this.at(n), text: words ?? n.items.find((x): x is Quoted => x instanceof Quoted)?.s ?? word(n), turn: figure(one(n, 'rotation')), flip: yes(n, 'isflipped'), just: JUSTIFY[says(n, 'justify').toLowerCase()] ?? 0, style: says(n, 'textstyleref'), shown: yes(n, 'isvisible', n.k !== 'attr') };
  }
  attr(n: PNode): PcAttr { const m = flat(n).length < 2 ? /^(RefDes|Type|Value|Description|Comment)\s+(.*)$/is.exec(word(n)) : null; return { name: (m?.[1] ?? word(n)).trim(), ...this.text(n, m?.[2] ?? word(n, 1)) }; }
  /** What is drawn: lines (each corner of one a line's end), arcs, areas and texts. */
  shapes(n: PNode): PcShape[] {
    if (n.k === 'line') { const l = this.pts(n), s = this.shape(n); return s?.kind === 'line' ? l.slice(1).map((b, i) => ({ ...s, a: l[i]!, b })) : []; }
    const s = this.shape(n);
    return s ? [s] : [];
  }
  shape(n: PNode): PcShape | null {
    const width = this.len(n, 'width', 10 * MIL);
    switch (n.k) {
      case 'line': { const [a, b] = this.pts(n); return a && b ? { kind: 'line', a, b, width, dash: { dashedline: 1, dottedline: 2 }[says(n, 'style').toLowerCase()] ?? 0 } : null; }
      case 'arc': { const sweep = figure(one(n, 'sweepangle')), start = figure(one(n, 'startangle')); return { kind: 'arc', at: this.at(n), r: this.len(n, 'radius'), start: sweep < 0 ? start + sweep : start, sweep: Math.abs(sweep), width }; }
      case 'triplepointarc': {
        const [at, a, b] = this.pts(n);
        if (!at || !a || !b) return null;
        const deg = (q: Pt): number => (Math.atan2(q.y - at.y, q.x - at.x) * 180) / Math.PI, start = deg(a);
        return { kind: 'arc', at, r: Math.hypot(a.x - at.x, a.y - at.y), start, sweep: a.x === b.x && a.y === b.y ? 360 : ((deg(b) - start) % 360 + 360) % 360, width };
      }
      case 'poly': return { kind: 'poly', pts: this.pts(n) };
      case 'text': return { kind: 'text', text: this.text(n) };
      case 'field': return { kind: 'field', text: this.text(n) };
      case 'attr': return yes(n, 'isvisible') ? { kind: 'text', text: this.attr(n) } : null;
      case 'ieeesymbol': return { kind: 'ieee', what: word(n), at: this.at(n), size: this.len(n, 'height'), turn: figure(one(n, 'rotation')) };
      default: return null;
    }
  }
  styles(n: PNode | undefined, into: PcDesign['styles']): void {
    for (const s of all(n, 'textstyledef')) {
      const fonts = all(s, 'font'), of = (t: RegExp) => fonts.find((f) => t.test(says(f, 'fonttype'))), stroke = of(/^stroke/i) ?? fonts[0], tt = of(/^true/i);
      into.set(word(s), { height: this.len(stroke, 'fontheight', 100 * MIL), pen: this.len(stroke, 'strokewidth', 10 * MIL),
        ...(tt && (yes(s, 'textstyledisplayttype') || stroke === tt) ? { font: { face: says(tt, 'fontface') || 'Arial', height: this.len(tt, 'fontheight', 100 * MIL), bold: figure(one(tt, 'fontweight')) >= 600, italic: yes(tt, 'fontitalic') } } : {}) });
    }
  }
  /** Kinds of part. */
  comps(n: PNode | undefined, into: PcDesign['comps']): void {
    for (const c of all(n, 'compdef')) {
      const h = one(c, 'compheader'), type = says(h, 'comptype').toLowerCase(), name = word(c), fits = one(c, 'attachedpattern'), part = (p: PNode): number => { const v = figure(one(p, 'partnum'), 0, 1); return v < 0 ? 255 : v; };
      const comp: PcComp = { name, prefix: says(h, 'refdesprefix'), kind: type === 'power' ? 'power' : type === 'sheetconnector' ? 'connector' : 'normal', parts: Math.max(1, figure(one(h, 'numparts'), 0, 1)),
        pins: all(c, 'comppin').map((p) => ({ des: word(p), name: says(p, 'pinname'), part: part(p), sym: figure(one(p, 'sympinnum')), type: Math.max(0, TYPES.indexOf(says(p, 'pintype').toLowerCase().replace('threestate', '3-state').replace('pasive', 'passive'))) })),
        symbols: all(c, 'attachedsymbol').filter((s) => /^(normal)?$/i.test(says(s, 'alttype'))).map((s) => ({ part: figure(one(s, 'partnum'), 0, 1), name: says(s, 'symbolname') })),
        pattern: says(fits, 'patternname'), pads: [], attrs: all(c, 'attr').map((a) => this.attr(a)) };
      // (each pad's number and pin stand one after the other)
      const map = one(fits, 'padpinmap');
      if (map) { let k = 0; for (const x of map.items) if (isNode(x)) { if (x.k === 'padnum') k = figure(x); else if (x.k === 'comppinref' && k > 0) comp.pads[k - 1] = word(x); } }
      into.set(name, comp);
    }
    for (const a of all(n, 'compalias')) { const [as = '', of = ''] = word(a, 1) ? [word(a), word(a, 1)] : word(a).split(' '), c = into.get(of); if (c && !into.has(as)) into.set(as, { ...c, name: as }); }
  }
}
/** Pin types in the order the binary files number them. */
const TYPES = ['unknown', 'passive', 'input', 'output', 'bidirectional', 'openh', 'openl', 'passiveh', 'passivel', '3-state', 'power'];
const SHAPES = ['noangle', 'leftangle', 'rightangle', 'bothangle'];
/** A port's shape by the number it has in the binary files. */
export function portNumber(name: string): number {
  const m = /^(\w+?)_(Sgl|Dbl)_(Horz|Vert)$/i.exec(name);
  if (!m) return 20;
  const s = m[1]!.toLowerCase(), two = /dbl/i.test(m[2]!), k = SHAPES.indexOf(s), flat = /horz/i.test(m[3]!) ? 1 : 0;
  return k >= 0 ? 1 + 2 * k + (two ? 8 : 0) + flat : (s === 'vertline' ? 17 : 19) + (two ? 4 : 0) + flat;
}
const EDGES = ['none', 'dot', 'polarityin', 'polarityout'], ASIDE: Record<string, Pt> = { up: { x: 0, y: 1 }, left: { x: -1, y: 0 }, down: { x: 0, y: -1 }, right: { x: 1, y: 0 } };
/** How far a point is from a line, and the place on it that is nearest. */
function away(p: Pt, a: Pt, b: Pt): { d: number; at: Pt } {
  const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy, k = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0, at = { x: Math.round(a.x + k * dx), y: Math.round(a.y + k * dy) };
  return { d: Math.hypot(p.x - at.x, p.y - at.y), at };
}
/** A bus entry: from the wire's end, at its point or 100 thousandths to a side of it, slanting to the bus. */
function entryOf(e: { at: Pt; bus: string; to: string }, wires: PcSheet['wires']): { a: Pt; b: Pt } {
  const step = 100 * MIL, ends = new Set(wires.filter((w) => !w.bus).flatMap((w) => [`${w.a.x},${w.a.y}`, `${w.b.x},${w.b.y}`])), side = ASIDE[e.to] ?? ASIDE.right!;
  const a = [{ x: 0, y: 0 }, side, ...Object.values(ASIDE)].map((s) => ({ x: e.at.x + s.x * step, y: e.at.y + s.y * step })).find((p) => ends.has(`${p.x},${p.y}`)) ?? e.at;
  const near = wires.filter((w) => w.bus && w.net === e.bus).map((w) => ({ w, ...away(a, w.a, w.b) })).sort((p, q) => p.d - q.d)[0];
  if (!near || near.d > 3 * step) return { a, b: a === e.at || (a.x === e.at.x && a.y === e.at.y) ? { x: a.x + side.x * step, y: a.y + side.y * step } : e.at };
  // (along the bus half as far as it is from it, to where there is bus)
  const { w, at } = near, l = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1, by = Math.min(near.d, step) / 2 / l, along = [1, -1].map((s) => ({ x: Math.round(at.x + s * by * (w.b.x - w.a.x)), y: Math.round(at.y + s * by * (w.b.y - w.a.y)) }));
  return { a, b: along.find((p) => away(p, w.a, w.b).d < 2) ?? at };
}
/** On a sheet's list, but nothing drawn there. */
const QUIET = new Set(['refpoint', 'infopoint', 'drawborder', 'entiredesign', 'isrotated', 'pagesize', 'scalefactor', 'offset', 'printregion', 'sheetordernum', 'fieldsetref', 'sheetnum', 'titlesheet', 'isvisible', 'border', 'zones', 'attr']);

export function symbolOf(t: PcadText, n: PNode): PcSymbolDef & { attrs: PcAttr[] } {
  const pins: PcPin[] = all(n, 'pin').map((p) => {
    const des = one(one(p, 'pindes'), 'text'), nm = one(one(p, 'pinname'), 'text'), show = one(p, 'pindisplay');
    return { num: figure(one(p, 'pinnum')), at: t.at(p), length: t.len(p, 'pinlength', 300 * MIL), turn: figure(one(p, 'rotation')), flip: false, edge: Math.max(0, EDGES.indexOf(says(p, 'outsideedgestyle').toLowerCase())), clock: [says(p, 'insideedgestyle'), says(p, 'outsideedgestyle')].some((e) => /^clock$/i.test(e)),
      showNumber: yes(show, 'disppindes', !show), showName: yes(show, 'disppinname'), number: '', name: '', style: says(des ?? nm, 'textstyleref'), net: '', own: says(p, 'defaultpindes') || (des ? t.text(des).text : ''), ownName: nm ? t.text(nm).text : '' };
  });
  return { pins, shapes: n.items.flatMap((x) => (isNode(x) && x.k !== 'attr' ? t.shapes(x) : [])), attrs: all(n, 'attr').map((a) => t.attr(a)) };
}

/** A schematic's text. */
export function readPcadAscii(text: string): PcDesign {
  const root = parsePcad(text), t = new PcadText(root), head = one(root, 'asciiheader'), lib = one(root, 'library'), net = one(root, 'netlist'), design = one(root, 'schematicdesign'), program = one(head, 'program');
  if (!design) throw new Error(one(root, 'pcbdesign') ? 'a board, not a schematic' : 'no schematic in it');
  const [w = 0, h = 0] = t.lengths(one(one(design, 'schdesignheader'), 'workspacesize'));
  const out: PcDesign = { kind: 'sch', program: `${word(program)} ${word(program, 1)}`.trim() || 'P-CAD', styles: new Map(), comps: new Map(), insts: new Map(), symbols: new Map(), sheets: [], size: { w, h }, nets: [], fields: new Map(), skipped: new Map() };
  const skip = (what: string): void => { out.skipped.set(what, (out.skipped.get(what) ?? 0) + 1); };
  t.styles(lib, out.styles); t.comps(lib, out.comps);
  const words = new Map<string, PcAttr[]>();
  for (const s of all(lib, 'symboldef')) { const d = symbolOf(t, s); out.symbols.set(word(s), d); words.set(word(s), d.attrs); }
  for (const c of all(net, 'compinst')) { const attrs = all(c, 'attr').map((a) => t.attr(a)); out.insts.set(word(c), { ref: word(c), comp: says(c, 'compref'), value: says(c, 'compvalue') || attrs.find((a) => /^value$/i.test(a.name))?.text || '', pattern: says(c, 'patternname'), attrs }); }
  const netOf = new Map<string, string>();
  for (const n of all(net, 'net')) { const name = word(n), pins = all(n, 'node').map((q) => `${word(q)}-${word(q, 1)}`); out.nets.push({ name, pins }); for (const p of pins) netOf.set(p, name); }
  const sets = new Map(all(one(one(design, 'schdesignheader'), 'designinfo'), 'fieldset').map((s) => [word(s), new Map(all(s, 'fielddef').map((f) => [word(f).toLowerCase(), word(f, 1)]))]));

  const sheets = all(design, 'sheet').map((s, i) => ({ s, order: figure(one(s, 'sheetordernum'), 0, i + 1), i })).sort((a, b) => a.order - b.order || a.i - b.i);
  for (const { s, i } of sheets) {
    const fields = sets.get(says(s, 'fieldsetref')) ?? [...sets.values()][0] ?? new Map<string, string>();
    if (!out.fields.size) for (const [k, v] of fields) if (v) out.fields.set(k, v);
    const entries: { at: Pt; bus: string; to: string }[] = [], sheet: PcSheet = { name: word(s) || `Sheet${i + 1}`, shapes: [], symbols: [], junctions: [], wires: [], ports: [], entries: [] };
    /** The design's own particulars, and those of the sheet that nobody types. */
    const field = (n: PNode): string => { const k = word(n).toLowerCase(); return fields.get(k) || (k === 'sheet number' ? String(out.sheets.length + 1) : k === 'number of sheets' ? String(sheets.length) : ''); };
    const draw = (n: PNode): void => { const l = t.shapes(n); if (!l.length) skip(n.k); for (const q of l) if (q.kind !== 'field') sheet.shapes.push(q); else { const v = field(n); if (v) sheet.shapes.push({ kind: 'text', text: { ...q.text, text: v } }); } };
    const title = one(s, 'titlesheet') ?? one(design, 'titlesheet') ?? one(one(design, 'schdesignheader'), 'titlesheet');
    if (title && yes(title, 'isvisible')) {
      for (const x of title.items) if (isNode(x) && !QUIET.has(x.k)) draw(x);
      const b = one(title, 'border'), o = t.pt(one(b, 'offset')), bw = t.len(b, 'width'), bh = t.len(b, 'height'), c: Pt[] = [o, { x: o.x + bw, y: o.y }, { x: o.x + bw, y: o.y + bh }, { x: o.x, y: o.y + bh }];
      if (b && yes(b, 'isvisible', true) && bw && bh) c.forEach((p, k) => { sheet.shapes.push({ kind: 'line', a: p, b: c[(k + 1) % 4]!, width: 10 * MIL, dash: 0 }); });
    }
    for (const n of s.items) {
      if (!isNode(n)) continue;
      switch (n.k) {
        case 'symbol': {
          const ref = says(n, 'refdesref'), name = says(n, 'symbolref'), inst = out.insts.get(ref), comp = out.comps.get(inst?.comp ?? ''), part = Math.max(1, figure(one(n, 'partnum'), 0, 1)), at = t.at(n), turn = figure(one(n, 'rotation')), flip = yes(n, 'isflipped');
          if (/^(demorgan|ieee)$/i.test(says(n, 'alttype'))) skip('altType');
          const said = (a: PcAttr): string => (/^refdes$/i.test(a.name) ? ref : /^type$/i.test(a.name) ? inst?.comp || a.text : /^value$/i.test(a.name) ? inst?.value || a.text : a.text || [...(inst?.attrs ?? []), ...(comp?.attrs ?? [])].find((q) => q.name.toLowerCase() === a.name.toLowerCase())?.text || '');
          // Where the symbol has its words, turned and then turned over with it
          const rad = (turn * Math.PI) / 180, cos = Math.cos(rad), sin = Math.sin(rad), put = (a: PcAttr): PcAttr => { const x = Math.round(a.at.x * cos - a.at.y * sin), y = Math.round(a.at.x * sin + a.at.y * cos); return { ...a, at: { x: at.x + (flip ? -x : x), y: at.y + y }, turn: a.turn + turn, flip: a.flip !== flip, text: said(a) }; };
          const own = all(n, 'attr').map((a) => t.attr(a)), has = new Set(own.map((a) => a.name.toLowerCase())), nets = new Map<number, string>();
          // (one with a place of its own has it from the symbol's point, along the sheet's axes, or on the sheet)
          const placed = own.map((a) => ({ ...a, text: said(a), ...(Math.hypot(a.at.x - at.x, a.at.y - at.y) < Math.hypot(a.at.x, a.at.y) ? {} : { at: { x: at.x + a.at.x, y: at.y + a.at.y } }) }));
          for (const p of comp?.pins ?? []) if (p.part === part || p.part > 250) { const q = netOf.get(`${ref}-${p.des}`); if (q) nets.set(p.sym, q); }
          sheet.symbols.push({ name, ref, part, at, turn, flip, nets, attrs: [...(words.get(name) ?? []).filter((a) => !has.has(a.name.toLowerCase())).map(put), ...placed] } satisfies PcSymbol);
          break;
        }
        case 'wire': case 'bus': {
          // (its name beside the piece of it nearest to that)
          const bus = n.k === 'bus', l = bus ? n : one(n, 'line'), p = t.pts(l), net = bus ? word(n) : says(l, 'netnameref'), nm = one(n, 'text');
          const label: PcText | undefined = !yes(n, 'dispname') || !p[0] ? undefined : nm ? { ...t.text(nm), text: net, shown: true } : { at: p[0], text: net, turn: 0, flip: false, just: 0, style: '(WireStyle)', shown: true };
          const far = p.slice(1).map((b, k) => (label ? away(label.at, p[k]!, b).d : 0)), by = far.indexOf(Math.min(...far));
          p.slice(1).forEach((b, k) => { sheet.wires.push({ a: p[k]!, b, bus, net, width: t.len(l, 'width', 10 * MIL), ...(label && k === by ? { label } : {}) }); });
          break;
        }
        case 'busentry': entries.push({ at: t.at(n), bus: says(n, 'busnameref'), to: says(n, 'orient').toLowerCase() }); break;
        case 'junction': sheet.junctions.push(t.at(n)); break;
        case 'port': sheet.ports.push({ at: t.at(n), net: says(n, 'netnameref'), type: portNumber(says(n, 'porttype')), turn: figure(one(n, 'rotation')), flip: yes(n, 'isflipped') }); break;
        case 'attr': { const q = t.shape(n); if (q && q.kind === 'text' && q.text.text.trim()) sheet.shapes.push(q); break; }
        default: if (!QUIET.has(n.k)) draw(n);
      }
    }
    for (const e of entries) sheet.entries.push(entryOf(e, sheet.wires));
    out.sheets.push(sheet);
  }
  return out;
}
