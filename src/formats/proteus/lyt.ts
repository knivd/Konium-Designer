/**
 * Proteus boards: ROOT.LYT in a Proteus 8 project, .LYT alone. Labcenter publishes no description of
 * them: this was worked out from boards Proteus 8.0 to 9.0 wrote, and checked against the nets and
 * places the files themselves keep twice, and against prints Proteus made.
 *
 * As in a schematic: little-endian, not compressed, 10 nm, Y up, angles in tenths of a degree
 * anticlockwise. A board is a header with the layers, the design's drawing styles, its pad and trace
 * styles (as text), its net classes and clearances, its packages (each with its drawing, pads and pad
 * styles), its symbols, then what is placed: parts, pads, drawings, dimensions and zones, then the vias,
 * then each copper layer's tracks. Every pad, via, zone and track says its net.
 */
import { Bytes, ProteusError, isMark, itemOf, madeOf, pageOf, styleOf, symbolOf, textOf, type PrItem, type PrStyle, type PrText, type Pt, type Turn } from './read';

export type PadKind = 'round' | 'square' | 'dil' | 'edge' | 'smdRound' | 'smd' | 'poly' | 'via' | 'viaSquare';
export interface PrPadStyle {
  name: string; kind: PadKind; w: number; h: number; hole: number;
  /** How far the solder mask's opening stands out from the copper. */ guard: number;
  /** Bit 0: covered by the mask; bit 2: no paste. */ flags: number;
  /** The corners' radius. */ radius: number;
  pts?: Pt[];
  /** A pad stack: a style's name for each of 20 layers (copper 0 to 15, top and bottom mask, top and bottom paste), empty for none. */
  layers?: string[];
  slot?: { w: number; h: number };
}
export interface PrTraceStyle { name: string; width: number }
export interface PrNetClass { name: string; trace: string; via: string }
/** A design rule: for a layer (less than zero: all), for a net class ('' for all). */
export interface PrClearances { name: string; layer: number; cls: string; pad: number; padTrace: number; trace: number; graphics: number; edge: number }
/** A pad's layer: a copper layer's number, DRILL (a hole alone), or less than zero for all of those its lower 16 bits say. */
export const DRILL = 29;
export interface PrPackagePad extends Pt { layer: number; turn: number; name: string; style: string }
/** A package's drawing is in lists, a list to a layer. */
export interface PrPackage { name: string; lists: PrItem[][]; pads: PrPackagePad[]; styles: PrPadStyle[]; props: string }

export interface PrPad extends Pt { layer: number; /** Its style's place in the design's list. */ style: number; turn: number; net: string }
export interface PrLonePad extends PrPad { pin: string }
export interface PrBoardPart extends Pt, Turn { id: number; pkg: string; ref: PrText; value: PrText; pads: PrPad[] }
export interface PrBoardDrawing extends Pt, Turn { layer: number; item: PrItem }
export interface PrDimension { layer: number; a: Pt; b: Pt; arrows: [boolean, boolean]; size: number; style: PrStyle; label: PrText }
export interface PrZone {
  layer: number; pts: (Pt & { how: number })[]; net: string;
  /** The trace styles of its boundary and of its thermal reliefs. */ boundary: string; relief: string;
  clearance: number; /** Its first setting: 1 in solid ones, and 0 too in Proteus 9; 0, no net and no copper in one that is empty. */ fill: number; relieved: boolean;
  /** The copper as Proteus poured it: each piece and its holes. */ regions: { outline: Pt[]; holes: Pt[][] }[];
}
export interface PrTrack { layer: number; style: number; pts: Pt[]; net: string }
export interface PrStackLayer { kind: number; material: string; thickness: number; layer: number; name: string; er: number }

export interface PrBoard {
  release: number; version: number; thickness: number; origin: Pt;
  /** The width texts are drawn with. */ pen: number;
  /** Names of the layers 0 to 30. */ names: string[];
  /** The stack-up, top first (Proteus 8.9 and later). */ stack: PrStackLayer[];
  styles: Map<string, PrStyle>;
  padStyles: PrPadStyle[]; traceStyles: PrTraceStyle[];
  classes: PrNetClass[]; clearances: PrClearances[];
  packages: Map<string, PrPackage>; symbols: Map<string, PrItem[]>;
  parts: PrBoardPart[]; pads: PrLonePad[]; drawings: PrBoardDrawing[]; dimensions: PrDimension[]; zones: PrZone[];
  vias: PrPad[]; tracks: PrTrack[];
  /** Marks of the design rule check, left out. */ marks: number;
}

const HEAD = 'PCB LAYOUT FILE';
export const isProteusLyt = (head: string): boolean => head.startsWith(HEAD);

const LAYERS = ['Top Copper', ...Array.from({ length: 14 }, (_, i) => `Inner ${i + 1}`), 'Bottom Copper', 'Top Silk', 'Bottom Silk', 'Top Resist', 'Bottom Resist', 'Top Mask', 'Bottom Mask',
  'Mech 1', 'Mech 2', 'Mech 3', 'Mech 4', 'ECO Rip', 'Keepout', 'Board Edge', 'Drill', 'Occupancy'];
export const BOTTOM = 15, EDGE = 28;
/** From version 247 on the layers after the copper have other numbers (and a layer takes 8 bytes): 24 to 35 mechanical, 36 to 41 silk, mask and paste, 56 rip-up, 57 keep-out, 59 the edge, 61 drill, 62 occupancy. */
const NEW_LAYERS = 247;
/** A mechanical layer after the fourth, and any not known, is numbered from here. */
export const MORE = 100;
const oldLayer = (l: number): number => (l <= BOTTOM ? l : l >= 24 && l < 28 ? l - 2 : l >= 28 && l < 36 ? MORE + l - 23 : l >= 36 && l < 42 ? l - 20 : l === 56 || l === 57 ? l - 30 : l === 59 ? EDGE : l === 61 ? DRILL : l === 62 ? 30 : MORE + l);

const KINDS: Record<string, PadKind> = { CPAD: 'round', SPAD: 'square', DPAD: 'dil', ECPAD: 'edge', CSMPAD: 'smdRound', RSMPAD: 'smd', PSMPAD: 'poly', CVIA: 'via', SVIA: 'viaSquare' };
const UNIT: Record<string, number> = { th: 2540, in: 2_540_000, mm: 100_000, um: 100, nm: 0.1 };
/** "40th", "0.1in", "0.75mm" (a bare number: 10 nm). */
export const lengthOf = (s: string | undefined): number => { const m = /^\s*(-?[\d.]+)\s*(th|in|mm|um|nm)?\s*$/.exec(s ?? ''); return m && Number.isFinite(Number(m[1])) ? Math.round(Number(m[1]) * (m[2] ? UNIT[m[2]]! : 1)) : 0; };

/** Pad and trace styles as the file's text has them. */
export function stylesOf(text: string): { pads: PrPadStyle[]; traces: PrTraceStyle[] } {
  const pads: PrPadStyle[] = [], traces: PrTraceStyle[] = [];
  let mode = '';
  for (const line of text.split(/\r?\n/)) {
    if (!line || line === '*') continue;
    if (line.startsWith(';')) { mode = line; continue; }
    if (line.startsWith('+')) {
      const s = pads.at(-1), t = line.slice(1).trim();
      if (s?.layers) s.layers.push(t === '<NONE>' ? '' : t);
      else if (s?.pts) { const [x, y] = t.split(','); s.pts.push({ x: lengthOf(x), y: lengthOf(y) }); }
      continue;
    }
    // (a name may have a comma in it, a kind has not)
    const f = line.split(','), k = f.findIndex((x, i) => i > 0 && (x in KINDS || x === 'STACK'));
    if (mode.startsWith(';TS')) { if (f.length > 1) traces.push({ name: f.slice(0, -1).join(','), width: lengthOf(f.at(-1)) }); continue; }
    if (k < 0) continue;
    const name = f.slice(0, k).join(','), v = f.slice(k + 1);
    if (f[k] === 'STACK') {
      const s: PrPadStyle = { name, kind: 'round', w: 0, h: 0, hole: 0, guard: 0, flags: 0, radius: 0, layers: [] };
      if (v[0] === 'HOLE') s.hole = lengthOf(v[1]);
      if (v[0] === 'SLOT') s.slot = { w: lengthOf(v[1]), h: lengthOf(v[2]) };
      pads.push(s);
    } else if (f[k] === 'PSMPAD') pads.push({ name, kind: 'poly', w: 0, h: 0, hole: 0, guard: lengthOf(v[3]), flags: Number(v[1]) || 0, radius: 0, pts: [] });
    else pads.push({ name, kind: KINDS[f[k]!]!, w: lengthOf(v[0]), h: lengthOf(v[1]), hole: lengthOf(v[2]), guard: lengthOf(v[3]), flags: Number(v[5]) || 0, radius: lengthOf(v[6]) });
  }
  return { pads, traces };
}

/** Where a run of bytes stands from a place on, or -1. */
function find(b: Uint8Array, what: string, from = 0, to = b.length): number {
  const w = Array.from(what, (c) => c.charCodeAt(0));
  outer: for (let i = Math.max(0, from); i + w.length <= to; i++) { for (let j = 0; j < w.length; j++) if (b[i + j] !== w[j]) continue outer; return i; }
  return -1;
}

/** The layers' stack-up (Proteus 8.9 on): how many, then each one's kind (0 mask, 1 copper, more: insulation), material, thickness, layer, name and permittivity. It has no fixed place. */
function stackOf(b: Bytes, end: number, wide: boolean): PrStackLayer[] {
  for (let p = 0x120; p < end - 40; p++) {
    const n = b.b[p]!;
    if (n < 3 || n > 80 || b.b[p + 1] || b.b[p + 2] || b.b[p + 3] || b.b[p + 4]! > 8) continue;
    const r = b.with(p + 4), out: PrStackLayer[] = [];
    try {
      for (let i = 0; i < n; i++) {
        const kind = r.u8(), material = r.name(), thickness = r.u32(), layer = r.u8(), name = r.name(), er = r.f32();
        r.f32();
        if (kind > 8 || !material || /[^ -~]/.test(material + name) || thickness > 10_000_000 || (layer > 63 && layer !== 0xff)) break;
        out.push({ kind, material, thickness, layer: wide && layer !== 0xff ? oldLayer(layer) : layer, name, er });
      }
    } catch (e) { if (!(e instanceof ProteusError)) throw e; }
    if (out.length === n && out.filter((l) => l.kind === 1 && l.layer <= BOTTOM).length >= 2) return out;
  }
  return [];
}

const many = (n: number, most: number, what: string, r: Bytes): number => { if (n > most) throw new ProteusError(`${what}: ${n} of them (at byte ${r.p})`); return n; };
const turnOf = (r: Bytes): Turn => ({ turn: r.i16() / 10, mirror: r.u16() & 3 });
const ptOf = (r: Bytes): Pt => ({ x: r.i32(), y: r.i32() });
/** A layer, in the older numbers: less than zero for all those its lower 16 bits say. */
function layerOf(r: Bytes, wide: boolean): number {
  const low = r.i32();
  if (!wide) return low;
  const high = r.i32();
  return high < 0 ? (low & 0xffff) | -0x80000000 : oldLayer(low);
}

/** A package from its length on. */
export function packageOf(r: Bytes, name: string): PrPackage {
  const at = r.p, size = r.u32(), text = r.u32();
  if (size < 32 || at + size > r.b.length || text > size) throw new ProteusError(`the package ${name} past the end of the file (at byte ${at})`);
  r.u16();
  const version = r.u16(), n = r.u16();
  r.raw(14);
  // (a list for each layer a package draws on)
  const wide = version >= 600 + NEW_LAYERS, read = Array.from({ length: version < 805 ? 8 : wide ? 18 : 12 }, () => { const p = r.p; if (r.u32() === 4) return []; r.to(p); return symbolOf(r); });
  const lists = wide ? [read[0]!, read[1]!, read[4]!, read[5]!, read[2]!, read[3]!, ...read.slice(6)] : read;
  const pads = Array.from({ length: n }, (): PrPackagePad => {
    const layer = layerOf(r, wide), q = ptOf(r), turn = r.i16() / 10;
    r.raw(14);
    const nm = r.str(8).replace(/[\0-\x1f].*$/s, '');
    return { ...q, layer, turn, name: nm, style: r.zero(at + size) };
  });
  const len = r.u32(), styles = stylesOf(r.str(Math.max(0, Math.min(len, at + text - r.p)))).pads;
  r.to(at + text);
  const props = r.str(Math.min(r.u32(), at + size - r.p));
  r.to(at + size);
  return { name, lists, pads, styles, props };
}

/** What differs between the versions of the file. */
interface Form { /** A layer is 8 bytes. */ wide: boolean; /** A pad's bytes before its nets, and whether a number stands with them. */ pad: number; partEnd: number; /** After a lone pad's name; 1 unless said. */ lastPad?: number; markPoints: boolean; /** The bytes of a zone's settings, and those before each piece of its copper: as seen first, else as in the others. */ zone: [number, number][]; trackStyle: 1 | 2; trackFlags: number; trackEnd: number }
const FORMS: { from: number; form: Form }[] = [
  { from: 200, form: { wide: false, pad: 2, partEnd: 1, markPoints: false, zone: [[14, 0], [16, 0], [17, 0]], trackStyle: 1, trackFlags: 11, trackEnd: 0 } },
  { from: 205, form: { wide: false, pad: 7, partEnd: 1, markPoints: false, zone: [[14, 0], [16, 0], [17, 0]], trackStyle: 1, trackFlags: 11, trackEnd: 0 } },
  { from: 214, form: { wide: false, pad: 7, partEnd: 1, markPoints: false, zone: [[16, 0], [17, 0], [14, 0]], trackStyle: 1, trackFlags: 12, trackEnd: 4 } },
  { from: 217, form: { wide: false, pad: 7, partEnd: 2, markPoints: false, zone: [[17, 0], [16, 0], [14, 0]], trackStyle: 1, trackFlags: 12, trackEnd: 1 } },
  { from: 221, form: { wide: false, pad: 7, partEnd: 2, markPoints: true, zone: [[17, 0], [16, 0], [14, 0]], trackStyle: 2, trackFlags: 12, trackEnd: 1 } },
  { from: NEW_LAYERS, form: { wide: true, pad: 9, partEnd: 2, markPoints: true, zone: [[17, 0], [18, 0], [18, 5], [17, 5]], trackStyle: 2, trackFlags: 12, trackEnd: 1 } },
  { from: 1000, form: { wide: true, pad: 9, partEnd: 2, lastPad: 2, markPoints: true, zone: [[18, 5], [18, 0], [17, 0], [17, 5]], trackStyle: 2, trackFlags: 12, trackEnd: 1 } },
];
/** The versions seen: any other is tried as each of the forms, the nearest below it first. */
const SEEN = new Set([200, 205, 214, 217, 221, 226, 230, 247, 1107]);

type Placed = Pick<PrBoard, 'parts' | 'pads' | 'drawings' | 'dimensions' | 'zones' | 'vias' | 'tracks' | 'marks'>;

/** ({NC} and {VOID} are Proteus's names for no net.) */
const joined = (net = ''): string => (/^\{(NC|VOID)\}/.test(net) ? '' : net);

/** Everything placed, from the first object to the last track. */
function placedOf(r: Bytes, f: Form): Placed {
  const out: Placed = { parts: [], pads: [], drawings: [], dimensions: [], zones: [], vias: [], tracks: [], marks: 0 };
  const pad = (): PrPad => {
    const layer = layerOf(r, f.wide), style = r.u16();
    r.u8();
    const q = ptOf(r), turn = r.i16() / 10;
    r.raw(f.pad);
    if (f.pad > 2) r.u32();
    const nets = Array.from({ length: many(r.u32(), 8, 'nets of a pad', r) }, () => r.name());
    return { ...q, layer, style, turn, net: joined(nets[0]) };
  };
  const rings = (what: string): Pt[] => Array.from({ length: many(r.u32(), 1_000_000, what, r) }, () => ptOf(r));
  const zone = ([flags, before]: [number, number]): PrZone => {
    const layer = r.u8(), at = r.p, size = r.u32(), n = many(r.u32(), 100_000, 'points of a zone', r);
    if (layer > 31) throw new ProteusError(`a zone on layer ${layer} (at byte ${at})`);
    r.raw(18);
    const pts = Array.from({ length: n }, () => ptOf(r)).map((p) => { const how = r.u8(); r.u8(); return { ...p, how }; });
    r.to(at + size);
    const net = joined(r.name()), boundary = r.name(), relief = r.name(), clearance = r.i32();
    r.i32();
    const set = r.raw(flags);
    const regions = Array.from({ length: many(r.u32(), 100_000, 'pieces of a zone', r) }, () => { r.raw(before); return { outline: rings('points of a zone\'s copper'), holes: Array.from({ length: many(r.u32(), 100_000, 'holes of a zone', r) }, () => rings('points of a zone\'s hole')) }; });
    // (a number for each piece, here or before it)
    if (!before) r.raw(4 * regions.length);
    // Its thermal reliefs, then the places it joins
    for (let k = many(r.u32(), 100_000, 'reliefs of a zone', r); k > 0; k--) { r.raw(8); r.raw(16 * many(r.u32(), 64, 'spokes', r) + 8); }
    r.raw(16 * many(r.u32(), 1_000_000, 'joints of a zone', r));
    r.raw(1);
    if (!(r.b[r.p]! <= 6 || r.b[r.p] === 0xff)) throw new ProteusError(`a zone whose end was not found (at byte ${at})`);
    return { layer, pts, net, boundary, relief, clearance, fill: set[0]!, relieved: set[3] !== 0, regions };
  };
  for (let first = true; ; first = false) {
    const at = r.p, kind = r.u8();
    if (kind === 0xff) break;
    if (kind === 0) {
      const q = ptOf(r), t = turnOf(r), id = r.u32(), pkg = r.name(), ref = textOf(r), value = textOf(r);
      const pads = Array.from({ length: many(r.u32(), 100_000, 'pads of a part', r) }, pad);
      r.raw(f.partEnd);
      out.parts.push({ ...q, ...t, id, pkg, ref, value, pads });
    } else if (kind === 1) {
      const p = r.p;
      let done: PrZone | null = null, why: unknown;
      for (const n of f.zone) { r.to(p); try { done = zone(n); break; } catch (e) { if (!(e instanceof ProteusError)) throw e; why ??= e; } }
      if (!done) throw why;
      out.zones.push(done);
    } else if (kind === 2) {
      const q = pad();
      r.u8();
      out.pads.push({ ...q, pin: r.name() });
      r.raw(f.lastPad ?? 1);
    } else if (kind === 3) {
      const layer = layerOf(r, f.wide), q = ptOf(r), t = turnOf(r), item = itemOf(r);
      r.u8();
      if (item) out.drawings.push({ ...q, ...t, layer, item });
    } else if (kind === 4) {
      r.raw(f.wide ? 8 : 4); r.name(); r.name(); r.raw(8);
      if (f.markPoints) { r.u8(); r.raw(8 * many(r.u32(), 100_000, 'points of a mark', r)); } else r.raw(16);
      r.raw(2);
      out.marks++;
    } else if (kind === 6) {
      const layer = layerOf(r, f.wide), a = ptOf(r), b = ptOf(r), arrows: [boolean, boolean] = [r.u8() !== 0, r.u8() !== 0], size = r.i32();
      r.i32();
      const style = styleOf(r);
      r.name();
      const label = textOf(r);
      r.u8();
      out.dimensions.push({ layer, a, b, arrows, size, style, label });
    } else throw new ProteusError(`an object of a kind not known, ${kind} (at byte ${at})${first ? ', the first' : ''}`);
  }
  while (r.u32()) out.vias.push(pad());
  for (let layer = 0; layer <= BOTTOM; layer++) for (let n = r.u32(); n; n = r.u32()) {
    many(n, 100_000, 'segments of a track', r);
    const on = r.u8(), style = f.trackStyle === 1 ? r.u8() : r.u16();
    r.raw(8);
    const flags = r.raw(f.trackFlags), pts = Array.from({ length: n + 1 }, () => ptOf(r));
    if (r.i32() !== -1 || on !== layer) throw new ProteusError(`a track that does not end where it should (at byte ${r.p})`);
    r.raw(f.trackEnd);
    out.tracks.push({ layer: on, style, pts, net: flags[5] ? joined(r.name()) : '' });
  }
  return out;
}

export function readProteusLyt(bytes: Uint8Array, encoding?: string): PrBoard {
  let b = new Bytes(bytes, 0, pageOf(bytes, encoding));
  if (!isProteusLyt(b.with(0).str(Math.min(19, bytes.length)))) throw new ProteusError('not a Proteus board');
  // (a byte from 200 on for Proteus 8; Proteus 9 begins again)
  const release = b.with(0x11).u16(), nine = release >= 900, version = b.with(0x14).u8() + (nine ? 1000 : 0);
  b = b.asLong(nine);
  if (release < 800 || version < 200) throw new ProteusError(`a board of Proteus ${(release / 100).toFixed(1)}: open and save it in Proteus 8 first`);
  const wide = version >= NEW_LAYERS, origin = ptOf(b.with(0x29)), thickness = b.with(0xa0).u32(), pen = b.with(wide ? 0x390 : 0x210).u32();
  /* the styles: drawing styles, then pad and trace styles as text */
  const text = find(bytes, ';PS\n', 0x2a0);
  if (text < 0) throw new ProteusError('its pad styles were not found');
  const traces = find(bytes, ';TS\n', text), end = traces < 0 ? -1 : find(bytes, '\n*\n', traces);
  if (end < 0) throw new ProteusError('its trace styles were not found');
  const { pads: padStyles, traces: traceStyles } = stylesOf(b.with(text).str(end + 3 - text));
  const styles = new Map<string, PrStyle>(), looks = find(bytes, nine ? '\x07\0DEFAULT\x01' : '\x07DEFAULT\x01', 0x120, text);
  if (looks > 2) {
    const r = b.with(looks - 2);
    try { for (let n = Math.min(r.u16(), 1000); n > 0; n--) { const name = r.name(); r.u8(); styles.set(name.toUpperCase(), { ...styleOf(r), name }); } } catch (e) { if (!(e instanceof ProteusError)) throw e; }
  }
  const stack = stackOf(b, text, wide), names = LAYERS.slice(), table = find(bytes, 'Top Copper\0', 0x120, text);
  if (stack.length) for (const l of stack) { if (l.layer < names.length && l.name) names[l.layer] = l.name; }
  // (before: names of 24 characters at most, each in a field of 25)
  else if (table > 0) for (let i = 0; i < names.length && table + 25 * (i + 1) <= text; i++) { const s = b.with(table + 25 * i).str(25).replace(/\0.*$/s, ''); if (s && !/[\x00-\x1f]/.test(s)) names[i] = s; }
  /* net classes and clearances */
  const r = b.with(end + 3), classes: PrNetClass[] = [], clearances: PrClearances[] = [];
  const parts = find(bytes, nine ? '\xfb\xff' : '\xfe\xff', r.p);
  if (parts < 0) throw new ProteusError('its packages were not found');
  try {
    for (let n = many(r.u32(), 1000, 'net classes', r); n > 0; n--) { const c = { name: r.name(), trace: r.name(), via: r.name() }; if (wide) { r.raw(nine ? 106 : 101); r.name(); r.raw(6); } else r.raw(version < 226 ? 68 : 71); classes.push(c); }
    for (let n = many(r.u32(), 1000, 'design rules', r); n > 0; n--) {
      const name = r.name(), layer = layerOf(r, wide), cls = r.name();
      r.raw(version < 221 ? 1 : nine ? 5 : 2);
      clearances.push({ name, layer, cls, pad: r.i32(), padTrace: r.i32(), trace: r.i32(), graphics: r.i32(), edge: r.i32() });
      if (version >= 226) r.i32();
    }
  } catch (e) { if (!(e instanceof ProteusError)) throw e; }
  if (classes.some((c) => /[\x00-\x1f]/.test(c.name + c.trace + c.via)) || clearances.some((c) => [c.pad, c.padTrace, c.trace, c.graphics, c.edge].some((v) => v < 0 || v > 10_000_000))) { classes.length = 0; clearances.length = 0; }
  /* packages and symbols */
  r.to(parts + 2);
  const packages = new Map<string, PrPackage>(), symbols = new Map<string, PrItem[]>();
  for (let name = r.name(); name; name = r.name()) { madeOf(r); packages.set(name, packageOf(r, name)); }
  if (!isMark(r.u16())) throw new ProteusError('its symbols were not found where they should be');
  for (let name = r.name(); name; name = r.name()) { madeOf(r); symbols.set(name, symbolOf(r)); }
  r.raw(8);
  /* what is placed */
  const at = r.p, near = FORMS.filter((f) => f.from <= version).at(-1)!.form;
  const forms = SEEN.has(version) ? [near] : [near, ...FORMS.map((f) => f.form).filter((f) => f !== near).reverse()];
  let placed: Placed | null = null, why: unknown;
  for (const f of forms) { r.to(at); try { placed = placedOf(r, f); break; } catch (e) { if (!(e instanceof ProteusError)) throw e; why ??= e; } }
  if (!placed) throw why;
  return { release, version, thickness, origin, pen, names, stack, styles, padStyles, traceStyles, classes, clearances, packages, symbols, ...placed };
}

/** A net's name without its class ("GND=POWER"), and the class. */
export const netOfName = (s: string): { name: string; cls: string } => { const k = s.lastIndexOf('='); return k > 0 ? { name: s.slice(0, k), cls: s.slice(k + 1) } : { name: s, cls: '' }; };
