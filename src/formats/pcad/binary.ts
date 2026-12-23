/**
 * P-CAD's binary schematics and boards. Unpacked, a file is a heading and records: a byte for what one is, a
 * u16 for its length, then its values, the low byte first; 255 ends a block, 253 opens a section (its number a
 * u16), 0 closes a list. What each record holds was worked out here from files and their prints.
 */
import { MIL, pageOf, type PcAttr, type PcComp, type PcDesign, type PcInst, type PcPin, type PcShape, type PcSheet, type PcSymbolDef, type PcText, type PcTextStyle, type Pt } from './model';
import { isPacked, unpack } from './explode';

/** Values out of a record. */
export class Rec {
  p = 0;
  private v: DataView;
  constructor(readonly op: number, readonly d: Uint8Array, private readonly td: TextDecoder) { this.v = new DataView(d.buffer, d.byteOffset, d.length); }
  u8(): number { return this.p < this.d.length ? this.d[this.p++]! : 0; }
  u16(): number { if (this.p + 2 > this.d.length) { this.p = this.d.length; return 0; } this.p += 2; return this.v.getUint16(this.p - 2, true); }
  i32(): number { if (this.p + 4 > this.d.length) { this.p = this.d.length; return 0; } this.p += 4; return this.v.getInt32(this.p - 4, true); }
  str(): string { let e = this.p; while (e < this.d.length && this.d[e]) e++; const s = this.td.decode(this.d.subarray(this.p, e)); this.p = Math.min(this.d.length, e + 1); return s; }
  skip(n: number): this { this.p += n; return this; }
  pt(): Pt { return { x: this.i32(), y: this.i32() }; }
}

const HEAD = /P-CAD|ACCEL|TangoPRO/;
export const isPcadBinary = (d: Uint8Array): boolean => isPacked(d);

/** What a file is and its records, a section at a time. */
export function sections(bytes: Uint8Array): { title: string; sections: Map<number, Rec[]> } {
  const blocks = unpack(bytes), out = new Map<number, Rec[]>(), first = blocks[0]!, title = new TextDecoder('windows-1252').decode(first.subarray(0, 200));
  if (!HEAD.test(title)) throw new Error('not a P-CAD design');
  const page = blocks.map(pageOf).find((p) => p === 'windows-1251') ?? 'windows-1252', td = new TextDecoder(page);
  let list: Rec[] = [], open = false;
  blocks.forEach((b, k) => {
    let p = 0;
    // (the first opens with the program's name and version, up to the first section's mark)
    if (!k) { while (p + 5 < b.length && !(b[p] === 0xfd && b[p + 1] === 2 && b[p + 2] === 0 && b[p + 3] === 100 && b[p + 4] === 0)) p++; if (p + 5 >= b.length) throw new Error('its records are not where they are in the versions known'); }
    while (p + 3 <= b.length) {
      const op = b[p]!, n = b[p + 1]! | (b[p + 2]! << 8);
      if (op === 0xff) break;
      if (p + 3 + n > b.length) throw new Error('a record runs past its block');
      const d = b.subarray(p + 3, p + 3 + n);
      if (op === 0xfd) { const s = d[0]! | (d[1]! << 8); list = out.get(s) ?? []; out.set(s, list); open = true; } else if (open) list.push(new Rec(op, d, td));
      p += 3 + n;
    }
  });
  const m = /(?:P-CAD|ACCEL|TangoPRO)[^\x00-\x1f]*/.exec(title);
  return { title: m?.[0].trim() ?? 'P-CAD', sections: out };
}

/** The records of a section, one after another. */
export class Walk {
  i = 0;
  constructor(readonly l: Rec[]) {}
  get op(): number { return this.l[this.i]?.op ?? -1; }
  take(op: number): Rec | undefined { return this.op === op ? this.l[this.i++] : undefined; }
  next(): Rec | undefined { return this.l[this.i++]; }
  done(): boolean { return this.i >= this.l.length; }
}
export const NOWHERE: Pt = { x: 0, y: 0 };
/** What every object ends with: its net, whether it is seen, whether turned over, its sheet or layer; and the box round it. */
export interface Foot { net: number; shown: boolean; flip: boolean; on: number; box?: { x0: number; y0: number; x1: number; y1: number } }
export function foot(w: Walk): Foot {
  const r = w.take(2), out: Foot = { net: 0, shown: true, flip: false, on: 0 };
  if (r) { out.net = r.u16(); r.skip(1); out.shown = r.u8() !== 0; out.flip = r.u8() !== 0; r.p = 12; out.on = r.u16(); }
  const b = w.take(3);
  if (b) { const y1 = b.i32(), y0 = b.i32(), x0 = b.i32(), x1 = b.i32(); out.box = { x0: Math.min(x0, x1), y0: Math.min(y0, y1), x1: Math.max(x0, x1), y1: Math.max(y0, y1) }; }
  return out;
}

/** A line, an area, an arc or a text, and its foot. */
export function shapeOf(r: Rec, w: Walk, text: (r: Rec, w: Walk) => PcText): { shape: PcShape; foot: Foot } | null {
  if (r.op === 0x08) { const width = r.i32(), flags = r.u8(), a = w.take(4)?.pt() ?? NOWHERE, b = w.take(4)?.pt() ?? NOWHERE; return { shape: { kind: 'line', a, b, width, dash: 0 }, foot: foot(w) }; void flags; }
  if (r.op === 0x0b) { const c = w.take(5), n = c ? (c.u16(), c.u16()) : 0, pts: Pt[] = []; for (let i = 0; i < n && w.op === 4; i++) pts.push(w.next()!.pt()); return { shape: { kind: 'poly', pts }, foot: foot(w) }; }
  if (r.op === 0x0a) {
    const width = r.i32(); w.take(5);
    const at = w.take(4)?.pt() ?? NOWHERE, a = w.take(4)?.pt() ?? at, b = w.take(4)?.pt() ?? a, deg = (q: Pt): number => (Math.atan2(q.y - at.y, q.x - at.x) * 180) / Math.PI, start = deg(a), sweep = a.x === b.x && a.y === b.y ? 360 : ((deg(b) - start) % 360 + 360) % 360;
    return { shape: { kind: 'arc', at, r: Math.hypot(a.x - at.x, a.y - at.y), start, sweep, width }, foot: foot(w) };
  }
  if (r.op === 0x0e) { const t = text(r, w), f = w.l[w.i - 2]; return { shape: { kind: 'text', text: t }, foot: { net: 0, shown: t.shown, flip: t.flip, on: f?.op === 2 ? (f.p = 12, f.u16()) : 0 } }; }
  return null;
}

export function textStyles(l: Rec[]): string[] & { by: Map<string, PcTextStyle> } {
  const names = [] as unknown as string[] & { by: Map<string, PcTextStyle> }, w = new Walk(l);
  names.by = new Map();
  while (!w.done()) {
    const head = w.take(0x16);
    if (!head) { w.i++; continue; }
    // (whether True Type is allowed, and whether it is what is shown)
    head.u8();
    const show = head.u8() !== 0, style: PcTextStyle = { height: 100 * MIL, pen: 10 * MIL };
    while (!w.done() && w.op !== 0x16 && w.op !== 0) {
      const r = w.next()!;
      if (r.op === 0x29) { r.skip(4); r.str(); style.height = r.i32(); style.pen = r.i32(); } else if (r.op === 0x59 && show) { r.skip(4); const face = r.str(), height = r.i32(); r.i32(); style.font = { face, height, bold: r.u16() >= 600, italic: false }; } else if (r.op === 0x1d) { const k = r.u16(), n = r.str(); names[k] = n; names.by.set(n, style); }
    }
  }
  return names;
}

/** Text styles that a library's symbol or pattern brings, put with those there are: one of a name that is another's gets its own. */
export function stylesOwn(l: Rec[], into: Map<string, PcTextStyle>): string[] {
  const mine = textStyles(l), names: string[] = [];
  mine.forEach((n, k) => { const st = mine.by.get(n); if (!st) return; let nm = n; for (let i = 2; into.has(nm) && JSON.stringify(into.get(nm)) !== JSON.stringify(st); i++) nm = `${n} ${i}`; into.set(nm, st); names[k] = nm; });
  return names;
}
/** An attribute: its name, and its words as a text. */
export const attrIn = (r: Rec, w: Walk, text: Texts): PcAttr | null => { const name = r.str(), t = w.take(0x0e); return t ? { name, ...text(t, w) } : null; };
export function attrsIn(w: Walk, text: Texts): PcAttr[] { const l: PcAttr[] = []; if (!w.take(0x1f)) return l; while (w.op === 0x0f) { const a = attrIn(w.next()!, w, text); if (a) l.push(a); } w.take(0); return l; }
type Texts = (r: Rec, w: Walk) => PcText;

function pinIn(r: Rec, w: Walk, text: Texts, netOf: (k: number) => string): PcPin {
  const num = r.u16(), length = r.i32(); r.u16();
  const edge = r.u16(), inner = r.u16(); r.u16(); r.u16();
  const turn = r.u16() / 10, showNumber = r.u8() !== 0, showName = r.u8() !== 0, at = w.take(4)?.pt() ?? NOWHERE;
  let number = '', name = '', style = '';
  const des = w.take(0x0e); if (des) { const t = text(des, w); number = t.text; style = t.style; }
  const nm = w.take(0x0e); if (nm) name = text(nm, w).text;
  return { num, at, length, turn, flip: false, edge, clock: inner !== 0, showNumber, showName, number, name, style, net: netOf(foot(w).net) };
}
/** A symbol: its heading, its foot, the text styles it brings (in a library), its pins, its drawing, its attributes. */
export function symbolIn(r: Rec, w: Walk, text: Texts, netOf: (k: number) => string, skip: (what: string) => void, styles?: (l: Rec[]) => void): { name: string; index: number; turn: number; part: number; at: Pt; foot: Foot; own: PcSymbolDef; attrs: PcAttr[] } {
  const name = r.str(), index = r.u16(), turn = r.u16() / 10; r.str(); r.u8();
  const part = Math.max(1, r.i32()), at = w.take(4)?.pt() ?? NOWHERE, f = foot(w), own: PcSymbolDef = { pins: [], shapes: [] }, mine: Rec[] = [];
  while (!w.done() && w.op !== 0) mine.push(w.next()!);
  if (mine.length) styles?.(mine);
  w.take(0);
  while (w.op === 0x2c) own.pins.push(pinIn(w.next()!, w, text, netOf));
  w.take(0);
  while (!w.done() && w.op !== 0 && w.op !== 0x1f && w.op !== 0x1c) { const q = w.next()!, s = shapeOf(q, w, text); if (s) { if (s.foot.shown) own.shapes.push(s.shape); } else { skip(`record ${q.op} in a symbol`); while (!w.done() && w.op !== 3 && w.op !== 0) w.i++; w.take(3); } }
  w.take(0);
  const attrs = attrsIn(w, text);
  w.take(0);
  return { name, index, turn, part, at, foot: f, own, attrs };
}
/** A kind of part, from its heading on: gates, symbols, pins, its pattern and the pin each pad is. `ref`: the name that comes first, a schematic's designator. */
export function kindIn(q: Rec, w3: Walk, name: string, text: Texts, end: number): { comp: PcComp; ref: string; index: number } {
  const comp: PcComp = { name, prefix: '', kind: 'normal', parts: 1, pins: [], symbols: [], pattern: '', pads: [], attrs: [] };
  let ref = '', index = 0, named = false;
  q.skip(3); q.str(); q.skip(2); q.u16();
  comp.prefix = q.str(); q.u8(); const type = q.u8(); q.u8(); q.str(); comp.parts = Math.max(1, q.i32());
  comp.kind = type === 1 ? 'power' : type === 2 ? 'connector' : 'normal';
  while (!w3.done() && w3.op !== end) {
    const r = w3.next()!;
    if (r.op === 0x82) comp.symbols.push({ part: comp.symbols.length + 1, name: r.str() });
    else if (r.op === 0x1d) { const k = r.u16(), n = r.str(); if (!named) { ref = n; index = k; named = true; } else comp.pattern = n; }
    else if (r.op === 0x17) { const des = r.str(), nm = r.str(), part = r.u8(), sym = r.u8(); r.skip(3); comp.pins.push({ des, name: nm, part, sym, type: r.u8() }); }
    else if (r.op === 0x80) comp.pads.push(comp.pins[r.u16()]?.des ?? '');
    else if (r.op === 0x1f) { w3.i--; const l = attrsIn(w3, text); if (!comp.attrs.length) comp.attrs = l; }
  }
  return { comp, ref, index };
}

export function readPcadBinary(bytes: Uint8Array): PcDesign {
  const { title, sections: sec } = sections(bytes), kind = /PCB/i.test(title) ? 'pcb' as const : 'sch' as const, get = (n: number): Rec[] => sec.get(n) ?? [];
  const styles = textStyles(get(200)), out: PcDesign = { kind, program: title, styles: styles.by, comps: new Map(), insts: new Map(), symbols: new Map(), sheets: [], size: { w: 0, h: 0 }, fields: new Map(), nets: [], skipped: new Map() };
  const skip = (what: string): void => { out.skipped.set(what, (out.skipped.get(what) ?? 0) + 1); }, styleOf = (k: number): string => styles[k] ?? styles[0] ?? '';
  const text = (r: Rec, w: Walk): PcText => { const t: PcText = { text: r.str(), turn: r.u16() / 10, just: r.u16(), style: styleOf(r.u16()), flip: false, at: w.take(4)?.pt() ?? NOWHERE, shown: true }, f = foot(w); t.shown = f.shown; t.flip = f.flip; return t; };
  /* ── sheets, and the parts and their kinds ── */
  const sheetAt = new Map<number, PcSheet>(), order = new Map<PcSheet, number>(), place = new Map<number, number>();
  for (const r of get(100)) {
    // (their order: a place and a sheet's number, for each)
    if (r.op === 0x53) while (r.p + 4 <= r.d.length) { const k = r.u16(); place.set(r.u16(), k); }
    if (r.op === 3 && !out.size.w) { const h = r.i32(); r.i32(); r.i32(); out.size = { h, w: r.i32() }; }
    if (r.op === 0x2e) { const id = r.u16(); r.u8(); const s: PcSheet = { name: r.str(), shapes: [], symbols: [], junctions: [], wires: [], ports: [], entries: [] }; sheetAt.set(id, s); if (id) { out.sheets.push(s); order.set(s, place.get(id) ?? 1e6); } }
  }
  out.sheets.sort((a, b) => order.get(a)! - order.get(b)!);
  const refs = new Map<number, PcInst>(), w3 = new Walk(get(300));
  while (!w3.done()) {
    const r = w3.next()!;
    if (r.op !== 0x41) continue;
    const name = r.str(), h = w3.take(0x0c);
    if (!h) continue;
    const { comp, ref, index } = kindIn(h, w3, name, text, 0x41), inst: PcInst = { ref, comp: name, value: comp.attrs.find((a) => /^value$/i.test(a.name))?.text ?? '', pattern: comp.pattern, attrs: comp.attrs };
    if (ref) { refs.set(index, inst); out.insts.set(ref, inst); }
    if (name && !out.comps.has(name)) out.comps.set(name, comp);
  }
  const nets = new Map<number, string>(), pinsOf = new Map<string, string[]>();
  for (const w = new Walk(get(600)); !w.done();) if (w.next()!.op === 0x22) { const n = w.take(0x1d); if (n) { const k = n.u16(), name = n.str(); nets.set(k, name); pinsOf.set(name, []); } }
  const netOf = (k: number): string => (k ? nets.get(k) ?? '' : '');

  /* ── what is on the sheets ── */
  let w = new Walk(get(700));
  const shape = (r: Rec): { shape: PcShape; foot: Foot } | null => shapeOf(r, w, text);
  // The title sheet, which every sheet shows, and the design's particulars
  const everywhere: PcShape[] = [], fields = out.fields;
  for (let on = false; !w.done();) {
    const r = w.next()!;
    if (r.op === 0x78) { const k = r.str().replace(/^.?\x1f/, '').toLowerCase(), v = r.str(); if (k && v) fields.set(k, v); } else if (r.op === 0x7c) on = true; else if (r.op === 0) on = false; else if (on && (r.op === 0x0f || r.op === 0x19)) { const a = attrIn(r, w, text); if (a?.shown && a.text.trim()) everywhere.push({ kind: 'text', text: a }); } else if (on) { const s = shape(r); if (s?.foot.shown) everywhere.push(s.shape); }
  }
  w = new Walk(get(800));
  while (!w.done()) {
    const r = w.next()!;
    if (r.op === 0) continue;
    const put = (f: Foot): PcSheet => sheetAt.get(f.on) ?? out.sheets[0] ?? (() => { const s: PcSheet = { name: 'Sheet1', shapes: [], symbols: [], junctions: [], wires: [], ports: [], entries: [] }; out.sheets.push(s); return s; })();
    if (r.op === 0x2f) { const at = w.take(4)?.pt(); if (at) put(foot(w)).junctions.push(at); continue; }
    if (r.op === 0x42 || r.op === 0x43) {
      const bus = r.op === 0x43, shown = r.u8() !== 0, l = w.take(8), width = l ? l.i32() : 10 * MIL, a = w.take(4)?.pt() ?? NOWHERE, b = w.take(4)?.pt() ?? NOWHERE, name = w.take(0x0e), label = name ? text(name, w) : undefined, f = foot(w), s = put(f);
      s.wires.push({ a, b, bus, net: netOf(f.net), width, ...(shown && label ? { label } : {}) });
      continue;
    }
    if (r.op === 0x4b) { const net = netOf(r.u16()), type = r.u16(), turn = r.u16() / 10, at = w.take(4)?.pt() ?? NOWHERE, f = foot(w); put(f).ports.push({ at, net: net || netOf(f.net), type, turn, flip: f.flip }); continue; }
    // (its point is on the bus: the wire ends 100 thousandths from it, and it slants to the bus 50 along)
    if (r.op === 0x40) { const k = Math.round(r.u16() / 900) % 4, at = w.take(4)?.pt() ?? NOWHERE, by = (x: number, y: number): Pt => ({ x: at.x + [x, -y, -x, y][k]! * MIL, y: at.y + [y, x, -y, -x][k]! * MIL }); put(foot(w)).entries.push({ a: by(0, 100), b: by(-50, 0) }); continue; }
    if (r.op === 0x1c) {
      const q = symbolIn(r, w, text, netOf, skip), inst = refs.get(q.index);
      put(q.foot).symbols.push({ name: q.name, ref: inst?.ref ?? '', part: q.part, at: q.at, turn: q.turn, flip: q.foot.flip, attrs: q.attrs, own: q.own });
      if (inst) for (const p of q.own.pins) if (p.net) pinsOf.get(p.net)?.push(`${inst.ref}-${p.number}`);
      continue;
    }
    const s = shape(r);
    if (s) { if (s.foot.shown) put(s.foot).shapes.push(s.shape); continue; }
    // (an attribute on its own, or a field of the design, by its name; its words after it)
    if (r.op === 0x0f || r.op === 0x19) { const a = attrIn(r, w, text); if (a?.shown && a.text.trim()) { const f = w.l[w.i - 2]; put(f?.op === 2 ? { net: 0, shown: true, flip: false, on: (f.p = 12, f.u16()) } : { net: 0, shown: true, flip: false, on: 0 }).shapes.push({ kind: 'text', text: a }); } continue; }
    if (r.op === 0x3c) { const l = w.i; while (!w.done() && w.op !== 3 && w.i - l < 6) w.i++; w.take(3); continue; }
    skip(`record ${r.op}`);
    while (!w.done() && w.op !== 3 && w.op !== 0) w.i++;
    w.take(3);
  }
  // (what lies on the sheet of no name is on all of them)
  const every = [...everywhere, ...[...sheetAt].filter(([, s]) => !out.sheets.includes(s)).flatMap(([, s]) => s.shapes)];
  for (const s of out.sheets) s.shapes.push(...every);
  out.nets = [...pinsOf].map(([name, pins]) => ({ name, pins }));
  return out;
}
