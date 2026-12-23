/**
 * A writer of Proteus schematics and projects, for the tests of reading them: small designs of this
 * project's own (samples.ts), laid down in the files' own structure (src/formats/proteus/read.ts
 * says what that is). It makes what the reader has to meet, not files for Proteus to open.
 */
import { zip } from '../../../src/formats/zip';

export type XY = [number, number];
/** Thousandths of an inch → 10 nm. */
export const T = 2540;

export class W {
  b: number[] = [];
  /** `long`: Proteus 9, which gives a name's length two bytes. */
  constructor(public long = false) {}
  u8(...v: number[]) { for (const x of v) this.b.push(x & 255); return this; }
  u16(v: number) { return this.u8(v, v >> 8); }
  u32(v: number) { return this.u8(v, v >> 8, v >> 16, v >> 24); }
  text(s: string) { for (const c of s) { const n = c.charCodeAt(0); this.u8(n > 255 ? 63 : n); } return this; }
  name(s: string) { return (this.long ? this.u16(s.length) : this.u8(s.length)).text(s); }
  zero(s: string) { return this.text(s).u8(0); }
  add(w: W | number[]) { for (const x of Array.isArray(w) ? w : w.b) this.b.push(x); return this; }
  pad(to: number) { while (this.b.length < to) this.b.push(0); return this; }
  get p() { return this.b.length; }
}

/* ── drawings ── */

/** A look: the design's style of the name (all of it followed), or one's own colour and fill. */
export interface Look { name: string; colour?: number; fill?: number; width?: number }
export const style = (l: Look): W => {
  const s = new W(), follows = 0x7f & ~(l.colour !== undefined ? 4 : 0) & ~(l.fill !== undefined ? 0x18 : 0) & ~(l.width !== undefined ? 2 : 0);
  s.u32(24 + (l.name ? l.name.length + 1 : 1)).u8(0).u32(l.width ?? 40_640).u32(l.colour ?? 0x80).u8(l.fill === undefined ? 1 : 0).u32(l.fill ?? 0xffffff).u32(0xffffff).u8(2, follows).zero(l.name);
  return s;
};
export type Shape =
  | { line: [XY, XY]; look?: Look }
  | { box: [XY, number, number]; turn?: number; mirror?: number; look?: Look }
  | { circle: [XY, number]; look?: Look }
  | { curve: [XY, XY, XY, XY]; look?: Look }
  | { path: { at: XY; how: number }[]; look?: Look }
  | { text: string; at: XY; just?: number; turn?: number; look?: Look; height?: number }
  | { symbol: string; at: XY; turn?: number; mirror?: number };
export const xy = (w: W, [x, y]: XY) => w.u32(Math.round(x * T)).u32(Math.round(y * T));
export function shape(s: Shape): W {
  const kind = 'line' in s ? 0 : 'box' in s ? 1 : 'circle' in s ? 2 : 'curve' in s ? 3 : 'text' in s ? 4 : 'symbol' in s ? 6 : 7, w = new W();
  w.u8(kind, 2);
  if ('symbol' in s) { w.u32(0).u16(0); xy(w, s.at).u16((s.turn ?? 0) * 10).u16(s.mirror ?? 0).zero(s.symbol); while (w.p < 40) w.u8(0); } else {
    w.add(style(s.look ?? { name: 'COMPONENT' }));
    if ('line' in s) { xy(w, s.line[0]); xy(w, s.line[1]); }
    else if ('box' in s) xy(w, s.box[0]).u16((s.turn ?? 0) * 10).u16(s.mirror ?? 0).u32(s.box[1] * T).u32(s.box[2] * T);
    else if ('circle' in s) xy(w, s.circle[0]).u32(s.circle[1] * T);
    else if ('curve' in s) s.curve.forEach((p) => xy(w, p));
    else if ('text' in s) xy(w, s.at).u16((s.turn ?? 0) * 10).u16(0).u16(s.just ?? 0).u16(0xffff).u32((s.height ?? 100) * T).u32(80 * T).text('Default Font').pad(w.p + 24).zero(s.text);
    else {
      const xs = s.path.map((p) => p.at[0]), ys = s.path.map((p) => p.at[1]);
      w.u32(s.path.length); xy(w, [Math.min(...xs), Math.min(...ys)]); xy(w, [Math.max(...xs), Math.max(...ys)]).u16(s.path.some((p) => p.how === 2) ? 1 : 0);
      s.path.forEach((p) => xy(w, p.at));
      s.path.forEach((p) => w.u8(p.how, 1));
    }
  }
  const n = w.p + 8;
  return new W().u32(n).u32(n - 1).add(w);
}
export function drawing(list: Shape[]): W {
  const body = new W();
  list.forEach((s) => body.add(shape(s)));
  return new W().u32(body.p + 12).u32(list.length).u32(1).add(body);
}

/* ── what a design is made of ── */

export interface Pin { name: string; at: XY; turn?: number; mirror?: number; type?: number; /** 2 drawn, 4 its name, 8 its number. */ look?: number; symbol?: string; number?: string }
export interface Device { name: string; draw: Shape[]; pins: Pin[]; props: string; states?: Shape[][] }
export interface Text { text: string; at: XY; just?: number; turn?: number; mirror?: number; height?: number; colour?: number; shown?: boolean; style?: string }
export const textOf = (t: Text, long = false): W => {
  const st = new W().u32((t.height ?? 100) * T).u32(80 * T).u32(t.colour ?? 0).u8(t.shown === false ? 0 : 1, 0x20, 0xff, t.shown === false ? 0 : 1).zero('Default Font').zero(t.style ?? 'PROPERTIES').u8(0, 0, 0);
  const w = new W().u8(0xff);
  if (long) w.u32(t.text.length).text(t.text); else w.name(t.text.slice(0, 255));
  return xy(w, t.at).u16((t.turn ?? 0) * 10).u16(t.mirror ?? 0).u16(t.just ?? 0).u32(st.p + 4).add(st);
};

/** A wire: its points, whether a bus, the names on it. Objects give wires by their number in the sheet's list. */
export interface Wire { pts: XY[]; bus?: boolean; labels?: Text[] }
export type Obj =
  | { part: string; ref?: string; value?: string; at: XY; turn?: number; mirror?: number; props?: string; flags?: number; wires: (number | null)[]; active?: boolean }
  | { dot: XY; wires: number[] }
  | { terminal: string; type?: number; at: XY; turn?: number; mirror?: number; label?: string; wire?: number }
  | { block: [XY, XY]; id: number; ref: string; name: string }
  | { note: string; at: XY; height?: number }
  | { shape: Shape; at: XY; turn?: number; mirror?: number }
  | { picture: number[]; at: XY; size: XY }
  | { probe: string; at: XY; generator?: boolean; label: string; props?: string; wires: number[] }
  /** A device's pin laid on the sheet by itself. */
  | { pin: string; at: XY; turn?: number }
  | { graph: number };
export interface Sheet { id: number; name: string; objects: Obj[]; wires: Wire[]; size?: XY }

export interface Module { id: number; sheet: number; name: string; object: number; root?: boolean; inPart?: boolean }
export interface CdbSheet { id: number; circuit: number; module: number; title?: string; order: number }
export interface Design {
  title?: string; author?: string; revision?: string;
  devices: Device[]; symbols: Record<string, Shape[]>; packagings?: Record<string, string>;
  sheets: Sheet[];
  modules?: Module[]; list?: CdbSheet[];
  /** Pin numbers as packaged, by the designator of the unit. */
  numbers?: Record<string, [string, string][]>;
}

/** The markers and terminals every design has. */
const NODE = (x: number, y = 0): Shape => ({ symbol: '$MKRNODE', at: [x, y] });
const TERM: Look = { name: 'TERMINAL' };
export const SYMBOLS: Record<string, Shape[]> = {
  $MKRNODE: [{ line: [[-20, -20], [20, 20]], look: { name: 'MARKER' } }],
  $PINDEFAULT: [{ line: [[-200, 0], [0, 0]], look: { name: 'PIN' } }, NODE(-200)],
  $PINSHORT: [{ line: [[-100, 0], [0, 0]], look: { name: 'PIN' } }, NODE(-100)],
  $PININVERT: [{ circle: [[-25, 0], 25], look: { name: 'PIN' } }, { line: [[-200, 0], [-50, 0]], look: { name: 'PIN' } }, NODE(-200)],
  $PINPOSCLK: [{ line: [[0, 40], [40, 0]], look: { name: 'PIN' } }, { line: [[-200, 0], [0, 0]], look: { name: 'PIN' } }, NODE(-200)],
  $TERGROUND: [{ line: [[0, 100], [0, 0]], look: TERM }, { line: [[-60, 0], [60, 0]], look: TERM }, NODE(0, 100)],
  $TERPOWER: [{ line: [[0, -100], [0, 0]], look: TERM }, { line: [[-40, 0], [0, 60]], look: TERM }, NODE(0, -100)],
  $TERINPUT: [{ box: [[-100, -30], 100, 60], look: TERM }, { line: [[0, 0], [100, 0]], look: TERM }, NODE(100)],
  $TEROUTPUT: [{ box: [[0, -30], 100, 60], look: TERM }, { line: [[-100, 0], [0, 0]], look: TERM }, NODE(-100)],
  $TERDEFAULT: [{ circle: [[30, 0], 30], look: TERM }, { line: [[-100, 0], [0, 0]], look: TERM }, NODE(-100)],
  '$TERGND OWN': [{ line: [[-60, 0], [60, 0]], look: TERM }, { line: [[-20, -40], [20, -40]], look: TERM }, NODE(0)],
  $SCPINPUT: [{ box: [[0, -30], 60, 60], look: TERM }, NODE(-100)],
  $SCPOUTPUT: [{ box: [[0, -30], 60, 60], look: TERM }, NODE(-100)],
  $VPROBE: [{ line: [[0, 0], [60, 60]], look: { name: 'MARKER' } }],
  $DCGEN: [{ circle: [[0, 60], 40], look: { name: 'MARKER' } }],
};
const STYLES: [string, number, number, number | null][] = [['COMPONENT', 40_640, 0x000080, 0xaac8c8], ['PIN', 40_640, 0x000080, null], ['TERMINAL', 40_640, 0x004000, null], ['MARKER', 20_320, 0x400000, null], ['WIRE', 40_640, 0x004000, null], ['BUS WIRE', 152_400, 0xc00000, null], ['2D GRAPHIC', 40_640, 0x800000, null]];

const V8 = 800, V9 = 900;
/** A sheet's bytes from `start` in the file: written twice, the second time with the wires' places known. */
function circuit(s: Sheet, version: number, start: number): W {
  let places: number[] = s.wires.map(() => 0);
  const long = version >= 814, nine = version >= V9;
  const write = (): W => {
    const w = new W(nine), done = new Set<number>(), found = places.slice();
    w.text('ISIS CIRCUIT FILE').u8(0x1a, 0).pad(w.p + 6).u32((s.size?.[0] ?? 10_000) * T).u32((s.size?.[1] ?? 7000) * T).u8(0, 0).text('OBJECT DATA').u8(0);
    const pointer = (i: number | null | undefined) => w.u32(i === null || i === undefined ? 0 : places[i]!);
    const own = (list: (number | null | undefined)[]) => { for (const i of list) if (i !== null && i !== undefined && !done.has(i)) {
      done.add(i); found[i] = start + w.p;
      const x = s.wires[i]!;
      w.u8(x.bus ? 1 : 0).add(style({ name: x.bus ? 'BUS WIRE' : 'WIRE' })).u16(x.labels?.length ?? 0);
      x.labels?.forEach((l) => w.add(textOf({ style: 'WIRE LABEL', ...l }, nine)));
      w.u16(x.pts.length); x.pts.forEach((p) => xy(w, p));
    } };
    let serial = 1;
    for (const o of s.objects) {
      const at = (p: XY, turn = 0, mirror = 0) => xy(w, p).u16(turn * 10).u16(mirror);
      const props = (t: string, p: XY) => { w.add(textOf({ text: t, at: p, just: 4 }, nine)); if (!nine) { w.u32(t.length); if (t.length > 255) w.text(t); } };
      if ('part' in o) {
        const [x, y] = o.at;
        w.u8(o.active ? 8 : 0).add(textOf({ text: o.ref ?? '', at: [x, y + 150], height: 150, style: 'COMPONENT ID' }, nine)).add(textOf({ text: o.value ?? '', at: [x, y - 100], just: 4, style: 'COMPONENT VALUE' }, nine)).add(textOf({ text: o.value ?? '', at: o.at, shown: false }, nine));
        props(o.props ?? '', [x, y - 200]);
        w.u16(o.wires.length).name(o.part); at(o.at, o.turn, o.mirror);
        const f = o.flags ?? 0, id = serial;
        if (long) w.u32(id).u32(0).u32(f).u8(0); else if (version >= V8) w.u16(id).pad(w.p + 6).u8(f); else w.u16(id).pad(w.p + 8).u8(f);
        o.wires.forEach(pointer); own(o.wires);
      } else if ('dot' in o) { w.u8(1); xy(w, o.dot); for (let i = 0; i < 4; i++) pointer(o.wires[i]); own(o.wires); }
      else if ('terminal' in o) {
        const type = o.type ?? (/GROUND|POWER/.test(o.terminal) ? 13 : /^\$SCP/.test(o.terminal) ? 15 : /INPUT/.test(o.terminal) ? 10 : /OUTPUT/.test(o.terminal) ? 11 : 9);
        w.u8(0x10); at(o.at, o.turn, o.mirror); w.name(o.terminal).u16(type); if (version >= V8) w.u32(0);
        w.add(textOf({ text: o.label ?? '', at: [o.at[0], o.at[1] + 40], just: 8, style: 'TERMINAL LABEL' }, nine)); pointer(o.wire); own([o.wire]);
      } else if ('block' in o) { w.u8(5); xy(w, o.block[0]); xy(w, o.block[1]).u16(o.id).add(textOf({ text: o.ref, at: [o.block[0][0], o.block[1][1] + 50], height: 150 }, nine)).add(textOf({ text: o.name, at: [o.block[0][0], o.block[0][1] - 100] }, nine)); props('', o.block[0]); }
      else if ('note' in o) { w.u8(2); at(o.at); w.add(textOf({ text: nine ? o.note : o.note.slice(0, 200), at: o.at, height: o.height, just: 4, style: 'SCRIPT' }, nine)); if (!nine) { w.u32(o.note.length); if (o.note.length > 200) w.text(o.note); } }
      else if ('pin' in o) { const p = xy(new W().u32(0x0e00), o.at).u16((o.turn ?? 0) * 10).u16(0).zero(o.pin).zero('').zero(''); w.u8(6).u32(p.p + 4).add(p); }
      else if ('shape' in o) { w.u8(0x20); at(o.at, o.turn, o.mirror); w.add(shape(o.shape)); }
      else if ('picture' in o) { w.u8(0x21); at(o.at); w.u32(o.size[0] * T).u32(o.size[1] * T).u32(o.picture.length).add(o.picture); }
      else if ('probe' in o) {
        w.u8(o.generator ? 0x38 : 0x30); at(o.at); w.u16(serial).name(`P${serial}`).name(o.probe).add(textOf({ text: o.label, at: [o.at[0] + 80, o.at[1] + 80] }, nine)); props(o.props ?? '', o.at); w.u16(0); pointer(o.wires[0]); pointer(o.wires[1]);
        if (o.generator) w.u8(0).u32(12).u32(0).u32(0);
        own(o.wires);
      } else { w.u8(0x28).name('ANALOGUE').u32(12).text('{*OPTIONS}\n').u8(0); for (let i = 0; i < o.graph; i++) w.u8((i * 73 + 11) % 251); }
      serial++;
    }
    w.u8(0xff);
    places = found;
    return w;
  };
  write();
  return write();
}

/** A device from its length on, as designs and libraries have it. */
export function deviceRecord(dev: Device): W {
  const body = new W().u16(dev.pins.length).u16(dev.states?.length ?? 0).u16(1).u16(1).add(drawing(dev.draw));
  for (const p of dev.pins) { body.u8(p.type ?? 0, p.look ?? 14).u16(0); xy(body, p.at).u16((p.turn ?? 0) * 10).u16(p.mirror ?? 0).zero(p.symbol ?? '$PINDEFAULT').zero(p.name).zero(p.number ?? ''); }
  dev.states?.forEach((s, i) => body.zero(`${dev.name}_${i}`).add(drawing(s)));
  const text = body.p + 8;
  return new W().u32(text + 4 + dev.props.length + 1).u32(text).add(body).u32(dev.props.length).text(dev.props).u8(0);
}

export function writeDsn(d: Design, version = 847): Uint8Array {
  const nine = version >= V9, w = new W(nine), v8 = version >= V8, mark = nine ? 0xfffb : 0xfffe, made = () => { w.u32(0); if (nine) w.u32(0).name('').name('{0000}').u8(0); return w; };
  w.text('ISIS SCHEMATIC FILE').u8(0x1a, 0).zero(d.title ?? '').pad(0xa7).u16(nine ? 900 : version >= 847 ? 817 : version >= 830 ? 813 : version >= 821 ? 809 : v8 ? 802 : 707).u16(version).pad(0x3dc);
  w.u16(STYLES.length);
  for (const [n, width, colour, fill] of STYLES) w.name(n).u8(1).u32(25).u8(0).u32(width).u32(colour).u8(fill === null ? 1 : 0).u32(fill ?? 0xffffff).u32(0xffffff).u8(2, 0x7f, 0);
  w.u16(1).name('COMPONENT ID').u8(1).u32(38).pad(w.p + 34);
  if (!v8) w.u32(1).u32(20).zero('PWRRAILS').zero('*RAILS\n');
  w.u16(mark);
  for (const [n, s] of Object.entries(d.symbols)) { w.name(n); made().add(drawing(s)); }
  w.name('').u16(mark);
  for (const dev of d.devices) {
    w.name(dev.name);
    made().add(deviceRecord(dev));
  }
  for (const [n, t] of Object.entries(d.packagings ?? {})) { w.name(`[${n}]`); made().u32(t.length + 5).text(t).u8(0); }
  w.name('');
  // the sheets and Proteus's own empty one, then the table of them
  const all: Sheet[] = [...d.sheets, { id: 2000, name: '__DEFAULT__', objects: [], wires: [] }], tableAt = w.p, at: number[] = [];
  w.u32(0);
  for (const s of all) { at.push(w.p); w.add(circuit(s, version, w.p)); }
  const table = w.p;
  w.b.splice(tableAt, 4, table & 255, table >> 8 & 255, table >> 16 & 255, table >>> 24);
  w.u16(all.length);
  all.forEach((s, i) => { if (v8) w.u32(s.id); w.name(s.name).u16(0).u32(at[i]!); });
  if (!v8) {
    const parts = d.sheets.flatMap((s) => s.objects.filter((o) => 'part' in o && !!o.ref) as { ref: string }[]);
    w.u16(1).name('ROOT10').pad(w.p + 7).u16(parts.length);
    parts.forEach((p, i) => { const n = d.numbers?.[p.ref]; w.u16(i + 1).u16(i + 1).u16(0).name(p.ref).u16(n ? 1 : 0); if (n) { w.u16(n.length); n.forEach(([a, b]) => w.name(a).name(b)); } w.u32(i === 0 ? 16 : 0); if (i === 0) w.pad(w.p + 16); });
  }
  return new Uint8Array(w.b);
}

/** Proteus 8's list of parts and sheets. */
export function writeCdb(d: Design, version = 7): Uint8Array {
  const w = new W(version > 8).u32(version), modules = d.modules ?? [{ id: 1, sheet: 0, name: 'ROOT', object: 0, root: true }];
  const list: CdbSheet[] = d.list ?? [...d.sheets.map((s, i) => ({ id: i + 1, circuit: s.id, module: 1, order: 10 * (i + 1) }))];
  w.u32(modules.length);
  for (const m of modules) w.u32(m.id).u32(m.sheet).name(m.name).u8(m.inPart ? 1 : 0).u32(m.object).u32(m.root ? 1 : 0);
  w.u32(1).u32(list.length + 1);
  for (const s of list) w.u32(s.id).u32(s.circuit).u32(s.module).name(s.title ?? '').u32(s.order).u32(0);
  w.u32(99).u32(2000).u32(0).name('Master Sheet').u32(10).u32(0);
  const parts: { sheet: number; object: number; ref: string }[] = [];
  for (const l of list) { let serial = 1; for (const o of d.sheets.find((s) => s.id === l.circuit)!.objects) { if ('part' in o) parts.push({ sheet: l.id, object: serial, ref: o.ref ?? '' }); serial++; } }
  w.u32(parts.length);
  parts.forEach((p, i) => {
    w.u32(i + 1).u32(p.sheet); if (version > 2) w.u32(0); w.u32(p.object).name(p.ref);
    const n = d.numbers?.[p.ref] ?? [];
    w.u32(n.length); n.forEach(([a, b]) => w.name(a).name(b));
    w.u32(i === 0 ? 32 : 0); if (i === 0) w.pad(w.p + 32);
    w.u32(i + 1).u32(0xffffffff);
  });
  return new Uint8Array(w.b);
}

/** A Proteus 8 project. */
export function writeProject(d: Design, version = 847, extra: { name: string; bytes: Uint8Array }[] = []): Uint8Array {
  const esc = (s = '') => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  const xml = `<?xml version='1.0' encoding='UTF-8' standalone='yes'?>\n<PROJECT ENCODING="Windows-1252" TITLE="${esc(d.title)}" AUTHOR="${esc(d.author)}" REV="${esc(d.revision)}">\n <TIMESTAMP RELEASE="817" FILEVER="${version}"/>\n</PROJECT>\n`;
  return zip([{ name: 'PROJECT.XML', bytes: new TextEncoder().encode(xml) }, { name: 'ROOT.CDB', bytes: writeCdb(d, version >= V9 ? 9 : version >= 830 ? 7 : version >= 817 ? 5 : version > 800 ? 3 : 2) }, { name: 'ROOT.DSN', bytes: writeDsn(d, version) }, ...extra]);
}
