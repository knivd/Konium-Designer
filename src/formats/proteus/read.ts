/**
 * Proteus design files: a schematic (.DSN of ISIS 7, ROOT.DSN in a Proteus 8 project) and Proteus 8's
 * list of the design's parts and sheets (ROOT.CDB). Labcenter publishes no description of them: this
 * was worked out from files Proteus 7 and 8.0 to 8.17 wrote.
 *
 * Little-endian and not compressed; lengths in 10 nm (2,540 are a thou), Y up; angles in tenths of a
 * degree, anticlockwise; names either with their length first or ending in a zero. A schematic is a
 * header, the design's styles, its symbols, its devices (each with the drawing, pins and packaging of
 * a part, as the library had it), its circuits (a circuit is a sheet) and a table of them. In a circuit
 * a wire has no record of its own: it stands behind the first object it is joined to, and every object
 * joined to it gives the place in the file where it stands. The connections are in the file, then, not
 * only in the drawing.
 */

/** Something the file has that is not as expected: said with the place, not as an array's error. */
export class ProteusError extends Error {}

/** Bytes read in order; past the end is said as a damaged file. */
export class Bytes {
  private readonly dv: DataView;
  /** `long`: a name's length is two bytes (Proteus 9). */
  constructor(readonly b: Uint8Array, public p = 0, private readonly text: TextDecoder = new TextDecoder('windows-1252'), readonly long = false) { this.dv = new DataView(b.buffer, b.byteOffset, b.byteLength); }
  private need(n: number): number { const at = this.p; if (n < 0 || at < 0 || at + n > this.b.length) throw new ProteusError(`the file ends early or is damaged (at byte ${at})`); this.p = at + n; return at; }
  u8(): number { return this.dv.getUint8(this.need(1)); }
  u16(): number { return this.dv.getUint16(this.need(2), true); }
  i16(): number { return this.dv.getInt16(this.need(2), true); }
  u32(): number { return this.dv.getUint32(this.need(4), true); }
  i32(): number { return this.dv.getInt32(this.need(4), true); }
  f32(): number { return this.dv.getFloat32(this.need(4), true); }
  raw(n: number): Uint8Array { const at = this.need(n); return this.b.subarray(at, at + n); }
  str(n: number): string { return this.text.decode(this.raw(n)); }
  /** A name with its length before it. */
  name(): string { return this.str(this.long ? this.u16() : this.u8()); }
  /** A name that ends in a zero. */
  zero(end = this.b.length): string {
    const e = this.b.indexOf(0, this.p);
    if (e < 0 || e >= end) throw new ProteusError(`a name with no end (at byte ${this.p})`);
    const s = this.text.decode(this.b.subarray(this.p, e));
    this.p = e + 1;
    return s;
  }
  /** Moves to a place counted from the start. */
  to(at: number): void { if (at < 0 || at > this.b.length) throw new ProteusError(`the file ends early or is damaged (it names a place at byte ${at})`); this.p = at; }
  with(at: number): Bytes { const r = new Bytes(this.b, 0, this.text, this.long); r.to(at); return r; }
  /** The same with names of the other length. */
  asLong(long: boolean): Bytes { const r = new Bytes(this.b, 0, this.text, long); r.to(this.p); return r; }
}

export interface Pt { x: number; y: number }
/** How something is placed: mirrored (1 left to right, 2 top to bottom, 3 both) first, then turned (degrees anticlockwise). */
export interface Turn { turn: number; mirror: number }

/** A line's and a fill's look; `own` has a bit for each setting the design's style of the name does not give. */
export interface PrStyle { line: number; width: number; colour: number; /** 0 solid, 1 none, more: hatched. */ fill: number; ink: number; paper: number; name: string; follows: number }

export type PrItem =
  | { kind: 'line'; a: Pt; b: Pt; style: PrStyle }
  | ({ kind: 'box'; at: Pt; w: number; h: number; style: PrStyle } & Turn)
  | { kind: 'circle'; at: Pt; r: number; style: PrStyle }
  | { kind: 'curve'; pts: Pt[]; style: PrStyle }
  | { kind: 'path'; pts: (Pt & { /** 0 begins a piece, 1 a line to here, 2 one of the three points of a curve. */ how: number })[]; style: PrStyle }
  | ({ kind: 'text'; at: Pt; just: number; height: number; text: string; style: PrStyle } & Turn)
  | ({ kind: 'symbol'; at: Pt; name: string } & Turn);

/** A text as the sheet shows it. */
export interface PrText extends Pt, Turn { text: string; just: number; height: number; colour: number; shown: boolean }

/** A pin's type, in Proteus's order. */
export const PIN_TYPES = ['passive', 'input', 'output', 'io', 'tristate', 'pullup', 'pulldown', 'power'] as const;
export interface PrPin extends Pt, Turn { type: number; drawn: boolean; nameShown: boolean; numberShown: boolean; symbol: string; name: string; number: string }
export interface PrDevice { name: string; items: PrItem[]; pins: PrPin[]; /** The device's properties and its packagings, as text. */ props: string }

export interface PrWire { bus: boolean; labels: PrText[]; pts: Pt[] }
interface Placed extends Pt, Turn { /** The object's place in the file. */ at: number }
export interface PrPart extends Placed { kind: 'part'; id: number; ref: PrText; value: PrText; visible: PrText; props: string; device: string; noSim: boolean; noPcb: boolean; /** Has a circuit inside it. */ module: boolean; /** Each pin's wire (0: none), in the device's order. */ wires: number[] }
export interface PrDot extends Pt { kind: 'dot'; at: number; wires: number[] }
export interface PrNote extends Placed { kind: 'note'; look: PrText; text: string }
export interface PrBlock { kind: 'block'; at: number; a: Pt; b: Pt; id: number; ref: PrText; name: PrText; props: string }
/** What a terminal is: a general one, an input, output, bidirectional, a power one, a bus, a sub-circuit's port. */
export type TerminalKind = 'default' | 'input' | 'output' | 'bidir' | 'power' | 'bus' | 'port';
export interface PrTerminal extends Placed { kind: 'terminal'; symbol: string; type: TerminalKind; label: PrText; wires: number[] }
export interface PrDrawing extends Placed { kind: 'drawing'; item: PrItem }
export interface PrPicture extends Placed { kind: 'picture'; w: number; h: number; dib: Uint8Array }
/** A probe or a generator: it stands on a wire, which it may part in two. */
export interface PrInstrument extends Placed { kind: 'instrument'; symbol: string; generator: boolean; label: PrText; props: string; wires: number[] }
export type PrObject = PrPart | PrDot | PrNote | PrBlock | PrTerminal | PrDrawing | PrPicture | PrInstrument;

export interface PrCircuit { id: number; name: string; w: number; h: number; objects: PrObject[]; wires: Map<number, PrWire>; graphs: number }

export interface PrDesign {
  release: number; version: number; title: string;
  styles: Map<string, PrStyle>;
  symbols: Map<string, PrItem[]>;
  devices: Map<string, PrDevice>;
  /** Packagings kept apart from a device, by the name of the part. */
  packagings: Map<string, string>;
  circuits: PrCircuit[];
  /** Version 7: each part's pins and their numbers as it is packaged. */
  numbers: Map<string, [string, string][]>;
}

const ISIS = 'ISIS SCHEMATIC FILE';
/** A schematic of Proteus's, by how it begins. */
export const isProteusDsn = (head: string): boolean => head.startsWith(ISIS);
const FIRST8 = 800, FIRST9 = 900;
/** The mark before a list of symbols, devices or packages. */
export const isMark = (v: number): boolean => v === 0xfffe || v === 0xfffb;
/** What stands between a symbol's or a device's name and it: when it was made; in Proteus 9 also what it was taken from. */
export function madeOf(r: Bytes): void { r.u32(); if (r.long) { r.u32(); r.name(); r.name(); r.u8(); } }

/** The code page of a design's texts: Proteus 8 names it; else Cyrillic where the file has words in it, or Western. */
export function pageOf(b: Uint8Array, label?: string): TextDecoder {
  if (label) try { return new TextDecoder(label); } catch { /* not one the browser knows */ }
  // Three capital or small letters of the upper half in a row are a word in Cyrillic, and hardly ever in a Western language [est]
  let run = 0, words = 0;
  for (let i = 0; i < b.length; i++) { if (b[i]! >= 0xc0 && b[i]! < 0xff) { if (++run === 4 && b[i - 4] === 4) words++; } else run = 0; }
  return new TextDecoder(words > 2 ? 'windows-1251' : 'windows-1252');
}

export function styleOf(r: Bytes): PrStyle {
  const at = r.p, size = r.u32();
  if (!size) return { line: 0, width: 0, colour: 0, fill: 1, ink: 0, paper: 0, name: '', follows: 0 };
  if (size < 24 || size > 200) throw new ProteusError(`a drawing's style of ${size} bytes (at byte ${at})`);
  const line = r.u8(), width = r.u32(), colour = r.u32(), fill = r.u8(), ink = r.u32(), paper = r.u32();
  r.u8();
  const follows = r.u8();
  const name = r.p < at + size ? r.zero(at + size) : '';
  r.to(at + size);
  return { line, width, colour, fill, ink, paper, name, follows };
}

/** One piece of a drawing, its length (twice) before it. */
export function itemOf(r: Bytes): PrItem | null {
  const at = r.p, size = r.u32();
  r.u32();
  if (size < 10 || size > 0x400000) throw new ProteusError(`a drawing of ${size} bytes (at byte ${at})`);
  const end = at + size;
  if (end > r.b.length) throw new ProteusError(`a drawing past the end of the file (at byte ${at})`);
  const kind = r.u8();
  r.u8();
  const pt = (): Pt => ({ x: r.i32(), y: r.i32() });
  let out: PrItem | null = null;
  const style = styleOf(r);
  switch (kind) {
    case 0: out = { kind: 'line', a: pt(), b: pt(), style }; break;
    case 1: { const p = pt(), turn = r.i16() / 10, mirror = r.u16() & 3; out = { kind: 'box', at: p, turn, mirror, w: r.i32(), h: r.i32(), style }; break; }
    case 2: out = { kind: 'circle', at: pt(), r: Math.abs(r.i32()), style }; break;
    case 3: out = { kind: 'curve', pts: [pt(), pt(), pt(), pt()], style }; break;
    case 4: {
      const p = pt(), turn = r.i16() / 10, mirror = r.u16() & 3, just = r.u16();
      r.u16();
      const height = r.i32();
      r.i32();
      r.raw(36);
      out = { kind: 'text', at: p, turn, mirror, just: just & 15, height, text: r.zero(end), style };
      break;
    }
    case 6: case 8: { r.u16(); const p = pt(), turn = r.i16() / 10, mirror = r.u16() & 3; out = { kind: 'symbol', at: p, turn, mirror, name: r.zero(end) }; break; }
    case 7: {
      const n = r.u32();
      if (n > 100_000) throw new ProteusError(`a drawing of ${n} points (at byte ${at})`);
      r.raw(18);
      const pts = Array.from({ length: n }, pt);
      out = { kind: 'path', pts: pts.map((p) => { const how = r.u8(); r.u8(); return { ...p, how }; }), style };
      break;
    }
    default:
  }
  if (r.p > end) throw new ProteusError(`a drawing longer than it says (at byte ${at})`);
  r.to(end);
  return out;
}

/** A symbol's or device's drawing: its length, how many pieces, the pieces. */
export function symbolOf(r: Bytes): PrItem[] {
  const at = r.p, size = r.u32(), n = r.u32();
  r.u32();
  if (at + size > r.b.length || n > 200_000) throw new ProteusError(`a symbol past the end of the file (at byte ${at})`);
  const out: PrItem[] = [];
  for (let i = 0; i < n; i++) { const it = itemOf(r); if (it) out.push(it); }
  r.to(at + size);
  return out;
}

const limit = (n: number, most: number, what: string, r: Bytes): number => { if (n > most) throw new ProteusError(`${n} ${what} (at byte ${r.p - 4})`); return n; };
export function textOf(r: Bytes): PrText {
  r.u8();
  const text = r.long ? r.str(limit(r.u32(), 4_000_000, 'letters', r)) : r.name(), x = r.i32(), y = r.i32(), turn = r.i16() / 10, mirror = r.u16() & 3, just = r.u16() & 15;
  const at = r.p, size = r.u32();
  if (size < 24 || size > 400) throw new ProteusError(`a text's style of ${size} bytes (at byte ${at})`);
  const height = r.i32();
  r.i32();
  const colour = r.u32(), shown = (r.u8() & 1) !== 0;
  r.to(at + size);
  return { text, x, y, turn, mirror, just, height, colour, shown };
}
/** An object's properties after the text that shows them: left out where that text has them all. */
function restOf(r: Bytes, shown: PrText): string {
  // (Proteus 9: the text that shows them has them all)
  if (r.long) return shown.text;
  const n = r.u32();
  if (n > 4_000_000) throw new ProteusError(`properties of ${n} bytes (at byte ${r.p - 4})`);
  // (the length counts bytes, the text characters: a code page of Proteus's has one byte to a character)
  return n === shown.text.length ? shown.text : r.str(n);
}

const TERMINALS: Record<number, TerminalKind> = { 9: 'default', 10: 'input', 11: 'output', 12: 'bidir', 13: 'power', 14: 'bus', 15: 'port' };

/** The circuit at a place in the file, up to `end` (where the next one, or their table, begins). `late`: a part's number is four bytes (from version 814 on). */
function circuitOf(b: Bytes, at: number, end: number, version: number, late: boolean): Pick<PrCircuit, 'w' | 'h' | 'objects' | 'wires' | 'graphs'> {
  const r = b.with(at);
  if (r.str(17) !== 'ISIS CIRCUIT FILE') throw new ProteusError(`no sheet where the file says one is (at byte ${at})`);
  r.raw(8);
  const w = r.i32(), h = r.i32();
  r.raw(2);
  if (r.str(11) !== 'OBJECT DATA') throw new ProteusError(`a sheet with no objects' heading (at byte ${at})`);
  r.raw(1);
  const objects: PrObject[] = [], wires = new Map<number, PrWire>();
  let graphs = 0;
  /** The wires that stand here, behind the first object that names their place. */
  const own = (list: number[]): void => {
    while (list.includes(r.p) && !wires.has(r.p)) {
      const p = r.p, bus = r.u8() === 1;
      styleOf(r);
      const labels = Array.from({ length: r.u16() }, () => textOf(r)), n = r.u16();
      if (n < 2 || n > 20_000) throw new ProteusError(`a wire of ${n} points (at byte ${p})`);
      wires.set(p, { bus, labels, pts: Array.from({ length: n }, () => ({ x: r.i32(), y: r.i32() })) });
    }
  };
  const turnOf = (): Turn => ({ turn: r.i16() / 10, mirror: r.u16() & 3 });
  const object = (): boolean => {
    const p = r.p, first = r.u8();
    if (first === 0xff) return false;
    const kind = first & 0x7f;
    if (kind === 0 || kind === 8) {
      const ref = textOf(r), value = textOf(r);
      textOf(r);
      const visible = textOf(r), props = restOf(r, visible), n = r.u16();
      if (n > 5000) throw new ProteusError(`a part of ${n} pins (at byte ${p})`);
      const device = r.name(), x = r.i32(), y = r.i32(), t = turnOf();
      const id = late ? r.u32() : r.u16();
      const rest = r.raw(version >= FIRST8 && !late ? 7 : 9), flags = late ? rest[4]! : rest[rest.length - 1]!;
      const list = Array.from({ length: n }, () => r.u32());
      objects.push({ kind: 'part', at: p, id, ref, value, visible, props, device, x, y, ...t, module: (flags & 1) !== 0, noSim: (flags & 8) !== 0, noPcb: (flags & 16) !== 0, wires: list });
      own(list);
    } else if (kind === 1) {
      const x = r.i32(), y = r.i32(), list = [r.u32(), r.u32(), r.u32(), r.u32()];
      objects.push({ kind: 'dot', at: p, x, y, wires: list });
      own(list);
    } else if (kind === 2) {
      const x = r.i32(), y = r.i32(), t = turnOf(), look = textOf(r);
      objects.push({ kind: 'note', at: p, x, y, ...t, look, text: restOf(r, look) });
    } else if (kind === 5) {
      const a = { x: r.i32(), y: r.i32() }, c = { x: r.i32(), y: r.i32() }, id = r.u16(), ref = textOf(r), name = textOf(r), visible = textOf(r);
      objects.push({ kind: 'block', at: p, a, b: c, id, ref, name, props: restOf(r, visible) });
    } else if (kind === 6) {
      // A device's pin laid on the sheet by itself, not yet part of one: its symbol
      const end2 = r.p + r.u32();
      r.raw(4);
      const x = r.i32(), y = r.i32(), t = turnOf(), name = r.zero(end2);
      r.to(end2);
      objects.push({ kind: 'drawing', at: p, x, y, ...t, item: { kind: 'symbol', at: { x: 0, y: 0 }, turn: 0, mirror: 0, name } });
    } else if (kind === 0x10) {
      const x = r.i32(), y = r.i32(), t = turnOf(), symbol = r.name(), type = TERMINALS[r.u16()] ?? 'default';
      if (version >= FIRST8) r.u32();
      const label = textOf(r), list = [r.u32()];
      objects.push({ kind: 'terminal', at: p, x, y, ...t, symbol, type, label, wires: list });
      own(list);
    } else if (kind === 0x20) {
      const x = r.i32(), y = r.i32(), t = turnOf(), item = itemOf(r);
      if (item) objects.push({ kind: 'drawing', at: p, x, y, ...t, item });
    } else if (kind === 0x21) {
      const x = r.i32(), y = r.i32(), t = turnOf(), pw = r.i32(), ph = r.i32(), dib = r.raw(r.u32());
      objects.push({ kind: 'picture', at: p, x, y, ...t, w: pw, h: ph, dib });
    } else if (kind >= 0x30 && kind <= 0x3f) {
      const x = r.i32(), y = r.i32(), t = turnOf();
      r.u16();
      r.name();
      const symbol = r.name(), label = textOf(r), visible = textOf(r), props = restOf(r, visible);
      r.u16();
      const list = [r.u32(), r.u32()], generator = kind >= 0x38;
      if (generator) { r.u8(); const q = r.p, n = r.u32(); r.to(q + n); }
      objects.push({ kind: 'instrument', at: p, x, y, ...t, symbol, generator, label, props, wires: list });
      own(list);
    } else throw new ProteusError(`an object of a kind not known, ${kind} (at byte ${p})`);
    return true;
  };
  /** A graph of the simulator's, with its results in it, tells no length: what follows is the first place from which everything reads to the sheet's end. */
  const graph = (p: number): void => {
    const n = objects.length, had = new Set(wires.keys()), g = graphs;
    for (let q = p + 1; q < end; q++) {
      const k = r.b[q]! & 0x7f;
      if (r.b[q] !== 0xff && !(k <= 2 || k === 5 || k === 6 || k === 8 || k === 0x10 || k === 0x20 || k === 0x21 || (k >= 0x30 && k <= 0x3f) || isGraph(q))) continue;
      try { r.to(q); objectsToEnd(); if (r.p === end) return; } catch (e) { if (!(e instanceof ProteusError)) throw e; }
      objects.length = n; graphs = g;
      for (const x of wires.keys()) if (!had.has(x)) wires.delete(x);
    }
    throw new ProteusError(`a graph whose end was not found (at byte ${p})`);
  };
  /** Its kind, a title that can be read, and settings in braces. */
  const isGraph = (q: number): boolean => {
    if ((r.b[q]! & 0x7f) !== 0x28) return false;
    const n = (r.b[q + 1] ?? 0) + (r.long ? (r.b[q + 2] ?? 0) << 8 : 0), from = q + (r.long ? 3 : 2), t = r.b.subarray(from, from + n);
    return from + n + 5 < end && t.every((c) => c >= 32) && r.b[from + n + 4] === 0x7b;
  };
  const objectsToEnd = (): void => { for (;;) { const p = r.p; if (isGraph(p)) { graphs++; graph(p); return; } if (!object()) return; } };
  objectsToEnd();
  if (r.p !== end) throw new ProteusError(`a sheet that ends at byte ${r.p}, not at ${end}`);
  return { w, h, objects, wires, graphs };
}

/** A device: its length, its drawing, pins and text. A name in brackets is a packaging on its own: its text. */
export function deviceOf(r: Bytes, name: string): PrDevice | string {
  const at = r.p, size = r.u32();
  if (size < 4 || at + size > r.b.length) throw new ProteusError(`the part ${name} past the end of the file (at byte ${at})`);
  if (name.startsWith('[')) { const text = r.str(size - 4); r.to(at + size); return text; }
  const text = r.u32(), nPins = r.u16();
  r.raw(6);
  const items = symbolOf(r), pins: PrPin[] = [];
  for (let i = 0; i < nPins; i++) {
    const type = r.u8(), look = r.u8();
    r.u16();
    const x = r.i32(), y = r.i32(), turn = r.i16() / 10, mirror = r.u16() & 3;
    pins.push({ type, drawn: (look & 2) !== 0, nameShown: (look & 4) !== 0, numberShown: (look & 8) !== 0, x, y, turn, mirror, symbol: r.zero(), name: r.zero(), number: r.zero() });
  }
  // (then the other pictures of a part that moves or lights: its states)
  r.to(at + text);
  const n = r.u32(), props = r.str(Math.min(n, at + size - r.p));
  r.to(at + size);
  return { name, items, pins, props };
}

export function readProteusDsn(bytes: Uint8Array, encoding?: string): PrDesign {
  let b = new Bytes(bytes, 0, pageOf(bytes, encoding));
  if (!isProteusDsn(b.with(0).str(19))) throw new ProteusError('not a Proteus schematic');
  const h = b.with(0xa7), release = h.u16(), version = h.u16(), nine = version >= FIRST9;
  b = b.asLong(nine);
  if (version < 700) throw new ProteusError(`a schematic of Proteus ${(release / 100).toFixed(1)}: open and save it in Proteus 7 or 8 first`);
  const title = b.with(0x15).zero(0x50).trim();
  const r = b.with(0x3dc);
  const styles = new Map<string, PrStyle>();
  for (let n = r.u16(); n > 0; n--) { const name = r.name(); r.u8(); styles.set(name.toUpperCase(), { ...styleOf(r), name }); }
  // (the texts' styles: each text has its own copy)
  for (let n = r.u16(); n > 0; n--) { r.name(); r.u8(); const at = r.p, size = r.u32(); r.to(at + size); }
  if (version < FIRST8) for (let n = r.u32(); n > 0; n--) { r.u32(); r.zero(); r.zero(); }
  if (!isMark(r.u16())) throw new ProteusError('its symbols were not found where they should be');
  const symbols = new Map<string, PrItem[]>(), devices = new Map<string, PrDevice>(), packagings = new Map<string, string>();
  for (let name = r.name(); name; name = r.name()) { madeOf(r); symbols.set(name, symbolOf(r)); }
  if (!isMark(r.u16())) throw new ProteusError('its parts were not found where they should be');
  for (let name = r.name(); name; name = r.name()) {
    madeOf(r);
    const it = deviceOf(r, name);
    if (typeof it === 'string') packagings.set(name.replace(/^\[|\]$/g, '').toUpperCase(), it); else devices.set(name, it);
  }
  /* the circuits, by their table */
  const tableAt = r.u32(), t = b.with(tableAt), listed: { id: number; name: string; at: number }[] = [];
  for (let n = t.u16(); n > 0; n--) { const id = version >= FIRST8 ? t.u32() : listed.length + 1; const name = t.name(); t.u16(); listed.push({ id, name, at: t.u32() }); }
  const ends = [...listed.map((c) => c.at), tableAt].sort((x, y) => x - y);
  const all = (late: boolean): PrCircuit[] => listed.map((c) => ({ id: c.id, name: c.name, ...circuitOf(b, c.at, ends.find((e) => e > c.at) ?? tableAt, version, late) }));
  let circuits: PrCircuit[];
  // (between the versions seen, 805 and 814, it is one or the other)
  try { circuits = all(version >= 814); } catch (e) { if (!(e instanceof ProteusError) || version <= 805 || version >= 814) throw e; circuits = all(true); }
  return { release, version, title, styles, symbols, devices, packagings, circuits, numbers: version < FIRST8 ? numbersOf(t) : new Map() };
}

/** Version 7's list of the parts of each sheet: their pins' names and numbers as packaged. What cannot be read of it is left out (a part's packaging text says the numbers too). */
function numbersOf(t: Bytes): Map<string, [string, string][]> {
  const out = new Map<string, [string, string][]>();
  try {
    for (let sheets = t.u16(); sheets > 0; sheets--) {
      t.name();
      t.raw(7);
      for (let n = t.u16(); n > 0; n--) {
        t.raw(6);
        const ref = t.name();
        if (t.u16()) out.set(ref, Array.from({ length: t.u16() }, (): [string, string] => [t.name(), t.name()]));
        t.raw(t.u32());
      }
    }
  } catch (e) { if (!(e instanceof ProteusError)) throw e; }
  return out;
}

/* ── Proteus 8's list of the design's parts (ROOT.CDB) ── */

export interface CdbModule { id: number; /** The sheet it is placed on. */ sheet: number; name: string; /** The object that is its box (or the part it is inside). */ object: number; root: boolean; /** Inside a part (a simulator's model of it). */ inPart: boolean }
export interface CdbSheet { id: number; circuit: number; module: number; title: string; order: number }
export interface CdbPart { sheet: number; object: number; ref: string; pins: [string, string][] }
export interface ProteusCdb { modules: CdbModule[]; sheets: CdbSheet[]; parts: CdbPart[] }

export function readProteusCdb(bytes: Uint8Array, encoding?: string): ProteusCdb {
  const b = new Bytes(bytes, 0, pageOf(bytes, encoding)), version = b.u32(), r = b.asLong(version > 8);
  const many = (what: string): number => { const n = r.u32(); if (n > 1_000_000) throw new ProteusError(`${n} ${what} in its list of parts`); return n; };
  const modules: CdbModule[] = [], sheets: CdbSheet[] = [], parts: CdbPart[] = [];
  for (let n = many('modules'); n > 0; n--) { const id = r.u32(), sheet = r.u32(), name = r.name(), inPart = r.u8() !== 0, object = r.u32(); modules.push({ id, sheet, name, inPart, object, root: r.u32() !== 0 }); }
  r.u32();
  for (let n = many('sheets'); n > 0; n--) { const id = r.u32(), circuit = r.u32(), module = r.u32(), title = r.name(), order = r.u32(); r.u32(); sheets.push({ id, circuit, module, title, order }); }
  for (let n = many('parts'); n > 0; n--) {
    r.u32();
    const sheet = r.u32();
    if (version > 2) r.u32();
    const object = r.u32(), ref = r.name(), pins = Array.from({ length: many('pins') }, (): [string, string] => [r.name(), r.name()]);
    r.raw(r.u32());
    r.raw(8);
    parts.push({ sheet, object, ref, pins });
  }
  return { modules, sheets, parts };
}
