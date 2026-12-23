/**
 * A writer of Proteus boards for the tests of reading them (src/formats/proteus/lyt.ts says what the
 * file is made of), and a board of this project's own for the lamp's timer (samples.ts). Each version
 * of the file has its own form: 200, 205, 214, 217, 221, 226, 230 and 247 are Proteus 8.0, 8.02, 8.06,
 * 8.07, 8.09, 8.1, 8.13 and 8.16; 107 is 9.0. It makes what the reader has to meet, not files for Proteus to open.
 */
import { drawing, shape, style, T, textOf, W, xy, type Look, type Shape, type Text, type XY } from './write';

/** A copper layer's number, 29 for a hole alone, 'all', or the layers a blind via joins. */
export type On = number | 'all' | number[];
export interface BPad { at: XY; style: string; on?: On; turn?: number; net?: string }
export interface Package { name: string; lists: Record<number, Shape[]>; pads: (Omit<BPad, 'net'> & { name: string })[]; props?: string; version?: number }
export interface BPart { pkg: string; ref: string; value: string; at: XY; turn?: number; mirror?: number; nets: string[]; refAt?: XY; valueShown?: boolean }
export interface Zone { on: number; pts: { at: XY; how: number }[]; net: string; clearance: number; fill?: number; boundary: string; relief: string; regions?: XY[][][] }
export interface Board {
  release: number; thickness: number; origin?: XY; inner?: number;
  padStyles: string[]; traceStyles: string[];
  classes: [string, string, string][]; rules: { name: string; on?: number; cls?: string; gaps: [number, number, number, number, number] }[];
  packages: Package[]; symbols: Record<string, Shape[]>;
  parts: BPart[]; pads: (BPad & { pin?: string })[]; drawings: { on: number; at?: XY; turn?: number; mirror?: number; shape: Shape }[];
  dimensions?: { on: number; a: XY; b: XY; label: Text }[]; zones: Zone[]; marks?: number;
  vias: BPad[]; tracks: { on: number; style: string; pts: XY[]; net: string }[];
}

const NEW: Record<number, number> = { 16: 36, 17: 37, 18: 38, 19: 39, 20: 40, 21: 41, 22: 24, 23: 25, 24: 26, 25: 27, 26: 56, 27: 57, 28: 59, 29: 61, 30: 62 };
/** A layer as each version has it: 4 bytes, or 8 with other numbers after the copper. */
function layer(w: W, on: On = 0, wide = false): W {
  const all = on === 'all' ? 0xffff : Array.isArray(on) ? on.reduce((n, l) => n | (1 << l), 0) : -1;
  if (!wide) return w.u32(all >= 0 ? (0x80000000 | all) >>> 0 : (on as number));
  return all >= 0 ? w.u32(all).u32(0x80000000) : w.u32(NEW[on as number] ?? (on as number)).u32(0);
}
const th = (v: number): number => Math.round(v * T);
const f32 = (v: number): number[] => [...new Uint8Array(new Float32Array([v]).buffer)];
const NAMES = ['Top Copper', ...Array.from({ length: 14 }, (_, i) => `Inner ${i + 1}`), 'Bottom Copper', 'Top Silk', 'Bottom Silk', 'Top Resist', 'Bottom Resist', 'Top Mask', 'Bottom Mask', 'Mech 1', 'Mech 2', 'Mech 3', 'Mech 4', 'ECO Rip', 'Keepout', 'Board Edge', 'Drill', 'Occupancy'];
const nameOf = (line: string): string => line.split(',')[0]!;

/** A package from its length on, as boards and libraries have it: a library's with its pads' own styles. */
export function packageRecord(p: Package, wide = false, styles: string[] = []): W {
  const own = wide ? 847 : p.version ?? 813, body = new W().u32(0).u16(1).u16(own).u16(p.pads.length).pad(24);
  // (two more lists before the third from version 847 on)
  for (let i = 0; i < (wide ? 18 : own < 805 ? 8 : 12); i++) { const l = p.lists[wide ? [0, 1, -1, -1, 2, 3][i] ?? i : i]; if (l) body.add(drawing(l)); else body.u32(4); }
  for (const q of p.pads) { layer(body, q.on, wide); xy(body, q.at).u16((q.turn ?? 0) * 10); body.pad(body.p + 14); const at = body.p; body.text(q.name).pad(at + 8).zero(q.style); }
  const text = `;PS\n${styles.map((l) => `${l}\n`).join('')}*\n`;
  body.u32(text.length).text(text);
  // (the places in it are counted from its length, four bytes before)
  const at = body.p + 4, props = p.props ?? `{*PACKAGE}\nNAME=${p.name}\n`;
  body.u32(props.length).text(props);
  const size = new W().u32(body.p + 4).u32(at);
  return size.add(body.b.slice(4));
}

export function writeLyt(b: Board, version = 230): Uint8Array {
  const styles = b.padStyles.filter((l) => !l.startsWith('+')).map(nameOf), traces = b.traceStyles.map(nameOf);
  const placeOf = (list: string[], name: string): number => { const i = list.indexOf(name); if (i < 0) throw new Error(`no style ${name}`); return i; };
  const nine = version === 107, wide = nine || version >= 247, mark = nine ? 0xfffb : 0xfffe, made = () => { w.u32(0x5b000000); if (nine) w.u32(0).name('').name('').u8(0); };
  const w = new W(nine).text('PCB LAYOUT FILE').u8(0x1a, 0).u16(nine ? 900 : b.release).u8(1, version, 2, 0, 0, 0);
  xy(w, [-2000, -2000]); xy(w, [4000, 3000]); xy(w, b.origin ?? [0, 0]);
  w.pad(0x84).text('LAYOUT TECHNOLOGY DATA').u8(0x1a, 0).pad(0xa0).u32(b.thickness).pad(wide ? 0x390 : 0x210).u32(th(8)).pad(wide ? 0x480 : 0x2ac);
  if (!nine && version < 221) for (const n of NAMES) { const at = w.p; w.text(n).pad(at + 25); } else {
    // The stack-up: the layers' kind, material, thickness, number, name, permittivity
    const cu = [0, ...Array.from({ length: b.inner ?? 0 }, (_, i) => i + 1), 15], rest = Math.round((b.thickness - cu.length * 3500) / (cu.length - 1));
    w.pad(wide ? 0x4c0 : 0x300).u8(3).name('FR4').u32(1016).u32(3500).u32(160_000).u32(30_000).u8(...f32(3.5), ...f32(4.8)).u32(2 * cu.length + 1);
    const one = (kind: number, material: string, t: number, l: number, name: string, er: number) => w.u8(kind).name(material).u32(t).u8(wide ? NEW[l] ?? l : l).name(name).u8(...f32(er), ...f32(0));
    one(0, 'Resist', 1000, 18, 'Top Resist', 3.5);
    cu.forEach((l, i) => { one(1, 'Copper', 3500, l, l === 1 ? 'Supply' : NAMES[l]!, 0); if (i < cu.length - 1) one(i % 2 ? 2 : 3, 'FR4', rest, 0xff, '', 4.8); });
    one(0, 'Resist', 1000, 19, 'Bottom Resist', 3.5);
    w.u32(1).name('THRU').u8(0, 15, 22, 0, 0, 0);
  }
  const looks: [string, number][] = [['DEFAULT', th(8)], ['SOLID', th(8)], ['MARKER', 1]];
  w.u16(looks.length);
  for (const [n, width] of looks) w.name(n).u8(1).add(style({ name: '', width }));
  w.u16(0);
  w.text(`;PS\n${b.padStyles.join('\n')}\n*\n;TS\n${b.traceStyles.join('\n')}\n*\n`);
  w.u32(b.classes.length);
  for (const c of b.classes) { for (const n of c) w.name(n); if (wide) { w.pad(w.p + (nine ? 106 : 101)); w.name('DEFAULT').pad(w.p + 6); } else w.pad(w.p + (version < 226 ? 68 : 71)); }
  w.u32(b.rules.length);
  for (const r of b.rules) { layer(w.name(r.name), r.on ?? 'all', wide).name(r.cls ?? ''); w.pad(w.p + (nine ? 5 : version < 221 ? 1 : 2)); for (const g of r.gaps) w.u32(th(g)); if (nine || version >= 226) w.u32(0); }
  w.u16(mark);
  for (const p of b.packages) {
    w.name(p.name); made(); w.add(packageRecord(p, wide));
  }
  w.name('').u16(mark);
  for (const [n, l] of Object.entries(b.symbols)) { w.name(n); made(); w.add(drawing(l)); }
  w.name('').pad(w.p + 8);

  /* what is placed */
  let serial = 0, part = 0;
  const pad = (q: BPad, flags = 1): void => {
    layer(w, q.on, wide).u16(placeOf(styles, q.style)).u8(flags); xy(w, q.at).u16((q.turn ?? 0) * 10); w.pad(w.p + (wide ? 9 : version < 205 ? 2 : 7)); if (wide || version >= 205) w.u32(++serial);
    w.u32(q.net ? 1 : 0); if (q.net) w.name(q.net);
  };
  const spin = ([x, y]: XY, deg: number): XY => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [x * c - y * s, x * s + y * c]; };
  for (const p of b.parts) {
    const k = b.packages.find((x) => x.name === p.pkg)!, turn = p.turn ?? 0, m = p.mirror ?? 0;
    w.u8(0); xy(w, p.at).u16(turn * 10).u16(m).u32(++part).name(p.pkg);
    w.add(textOf({ text: p.ref, at: p.refAt ?? [p.at[0], p.at[1] + 150], just: 10, height: 60, style: 'PART REFERENCE', mirror: m }, nine)).add(textOf({ text: p.value, at: p.at, just: 10, height: 60, shown: !!p.valueShown, style: 'PART VALUE', mirror: m }, nine));
    w.u32(k.pads.length);
    k.pads.forEach((q, i) => {
      const [x, y] = spin([m & 1 ? -q.at[0] : q.at[0], m & 2 ? -q.at[1] : q.at[1]], turn), on = q.on ?? 0;
      pad({ at: [p.at[0] + x, p.at[1] + y], style: q.style, on: m & 1 && on === 0 ? 15 : on, turn: (q.turn ?? 0) + turn, net: p.nets[i] });
    });
    w.u8(0x66); if (wide || version >= 217) w.u8(0);
  }
  for (const q of b.pads) { w.u8(2); pad(q); w.u8(0).name(q.pin ?? '').pad(w.p + (nine ? 2 : 1)); }
  for (const d of b.drawings) { layer(w.u8(3), d.on, wide); xy(w, d.at ?? [0, 0]).u16((d.turn ?? 0) * 10).u16(d.mirror ?? 0).add(shape(d.shape)).u8(0); }
  for (let i = 0; i < (b.marks ?? 0); i++) {
    layer(w.u8(4), 'all', wide).name('DEFAULT').name('EDGE-PAD').u32(th(15)).u32(0);
    if (wide || version >= 221) { w.u8(1).u32(3); for (const q of [[0, 0], [10, 0], [0, 10]] as XY[]) xy(w, q); } else { xy(w, [0, 0]); xy(w, [10, 0]); }
    w.u16(0);
  }
  for (const d of b.dimensions ?? []) { layer(w.u8(6), d.on, wide); xy(w, d.a); xy(w, d.b).u8(1, 1).u32(th(50)).u32(th(50)).add(style({ name: 'DEFAULT' } as Look)).name('%Mmm').add(textOf(d.label, nine)).u8(0); }
  for (const z of b.zones) {
    const n = z.pts.length, xs = z.pts.map((p) => p.at[0]), ys = z.pts.map((p) => p.at[1]), regions = z.regions ?? [];
    w.u8(1, z.on).u32(26 + 10 * n).u32(n); xy(w, [Math.min(...xs), Math.min(...ys)]); xy(w, [Math.max(...xs), Math.max(...ys)]).u16(0);
    for (const p of z.pts) xy(w, p.at);
    for (const p of z.pts) w.u8(p.how, 1);
    w.name(z.net).name(z.boundary).name(z.relief).u32(th(z.clearance)).u32(th(25)).u8(z.fill ?? 1, 0, 0, 1); w.pad(w.p + (nine ? 14 : version <= 205 ? 10 : version === 214 ? 12 : 13));
    w.u32(regions.length);
    for (const [outline, ...holes] of regions) { if (nine) w.u32(0).u8(1); w.u32(outline!.length); for (const p of outline!) xy(w, p); w.u32(holes.length); for (const h of holes) { w.u32(h.length); for (const p of h) xy(w, p); } }
    if (!nine) regions.forEach((_, i) => w.u32(i + 1));
    // One relief of four spokes, and two joints
    w.u32(1); xy(w, [0, 0]).u32(4).pad(w.p + 64 + 8).u32(2).pad(w.p + 32).u8(0);
  }
  w.u8(0xff);
  for (const v of b.vias) { w.u32(60); pad({ on: 'all', ...v }, 0); }
  w.u32(0);
  for (let l = 0; l < 16; l++) {
    for (const t of b.tracks.filter((x) => x.on === l)) {
      w.u32(t.pts.length - 1).u8(l, placeOf(traces, t.style)); if (wide || version >= 221) w.u8(0);
      w.u32(0).u32(0).u8(0, 0, 0, 0, 0, t.net ? 1 : 0, 0, 0, 0, 0, 0); if (nine || version > 205) w.u8(6);
      for (const p of t.pts) xy(w, p);
      w.u32(0xffffffff); if (version === 214) w.u32(0xffffffff); else if (nine || version > 205) w.u8(0);
      if (t.net) w.name(t.net);
    }
    w.u32(0);
  }
  return Uint8Array.from(w.pad(w.p + 120).b);
}

/* ── the lamp's board ── */

const GND = 'GND=POWER', VCC = 'VCC/VDD=POWER', SILK: Look = { name: 'DEFAULT' }, FINE: Look = { name: 'DEFAULT', width: th(5) };
const round = (r: number): Shape[] => { const k = r * 0.5523; return ([[1, 1], [-1, 1], [-1, -1], [1, -1]] as XY[]).map(([i, j]): Shape => ({ curve: [[i * r, 0], [i * r, j * k], [i * k, j * r], [0, j * r]], look: SILK })); };
export const PAD_STYLES = [
  'DEFAULT,CVIA,40th,40th,20th,5th,20th,0,0,0', 'V50C,CVIA,50th,50th,25th,5th,25th,1,0,0', 'C-60-30,CPAD,60th,60th,30th,5th,25th,0,0,0', 'S-60-30,SPAD,60th,60th,30th,5th,25th,0,0,0',
  'STDDIL,DPAD,60th,0.1in,30th,5th,15th,2,12th,0', 'M3,CPAD,0.25in,0.25in,3.2mm,10th,30th,0,0,0', '50X60,RSMPAD,50th,60th,0,5th,0,0,0,0', 'SPOT,CSMPAD,1mm,1mm,0,0.5mm,0,4,0,0',
  'WEDGE,PSMPAD,4,0,0,5th,0,0,0', '+ -40th,-50th', '+ 40th,-50th', '+ 40th,20th', '+ -40th,50th',
  'SLOTTED,STACK,SLOT,1mm,2mm,0.5mm', ...Array.from({ length: 20 }, (_, i) => `+ ${i < 18 ? (i % 15 ? 'C-60-30' : 'LONG') : '<NONE>'}`), 'LONG,DPAD,80th,0.12in,30th,5th,15th,2,40th,0',
];
export const TRACE_STYLES = ['DEFAULT,10th', 'T20,20th', 'T30,0.03in', 'RELIEF,15th'];
const box3d = (sx: number, sy: number, top: number) => `{*VIEW3D}\nTYPE=CUBOID\nCOLOUR=(40,50,60)\nCENTRE=PINS\nSX=${sx}th\nSY=${sy}th\nMAXHEIGHT=${top}th\nMINHEIGHT=5th\n`;
const DIL = Array.from({ length: 8 }, (_, i): Package['pads'][number] => ({ name: String(i + 1), at: i < 4 ? [100 * i, 0] : [100 * (7 - i), 300], style: i ? 'STDDIL' : 'S-60-30', on: 'all' }));
export const PACKAGES: Package[] = [
  { name: 'DIL08', pads: DIL, lists: { 0: [{ box: [[-50, 60], 400, 180], look: SILK }, { symbol: 'ORIGIN', at: [0, 0] }, { symbol: 'TICK', at: [-20, 90] }], 3: [{ box: [[-60, -60], 420, 420], look: FINE }] }, props: `{*PACKAGE}\nNAME=DIL08\n{*INDEX}\n{DESC=Eight pins in two lines}\n${box3d(400, 240, 140)}{*MCAD}\n` },
  { name: '0805', pads: [{ name: '1', at: [-40, 0], style: '50X60' }, { name: '2', at: [40, 0], style: '50X60' }], lists: { 0: [{ line: [[-80, 45], [80, 45]], look: SILK }, { line: [[-80, -45], [80, -45]], look: SILK }] }, props: `{*PACKAGE}\nNAME=0805\n${box3d(80, 50, 24)}` },
  { name: 'CAP10', pads: [{ name: '1', at: [0, 0], style: 'C-60-30', on: 'all' }, { name: '2', at: [100, 0], style: 'SLOTTED', on: 'all' }], lists: { 0: round(80) }, version: 800 },
  {
    // A lamp: two wedges, a hole to place it by with a ring kept free of copper, a spot on the other side
    name: 'LAMP', pads: [{ name: '1', at: [-60, 0], style: 'WEDGE' }, { name: '2', at: [60, 0], style: 'WEDGE', turn: 180 }, { name: '3', at: [0, 100], style: 'C-60-30', on: 29 }, { name: '4', at: [0, -100], style: 'SPOT', on: 15 }],
    lists: { 0: [{ path: [{ at: [-120, -80], how: 0 }, { at: [120, -80], how: 1 }, { at: [120, 80], how: 1 }, { at: [-120, -80], how: 1 }], look: SILK }], 2: [{ circle: [[0, 100], 30], look: FINE }], 5: [{ line: [[0, 0], [50, 0]], look: FINE }] },
  },
];
/** Two layers, or four with a plane of tracks and a blind via between them. */
export const lampBoard = (inner = 0): Board => ({
  release: 813, thickness: 160_000, origin: [100, 200], inner, padStyles: PAD_STYLES, traceStyles: TRACE_STYLES,
  classes: [['POWER', 'T30', 'V50C'], ['SIGNAL', 'DEFAULT', 'DEFAULT']],
  rules: [{ name: 'DEFAULT', gaps: [10, 8, 7, 15, 12] }, { name: 'POWER-TOP', on: 0, cls: 'POWER', gaps: [16, 16, 16, 15, 15] }],
  packages: PACKAGES, symbols: { ORIGIN: [{ line: [[-20, 0], [20, 0]] }], TICK: [{ line: [[0, 0], [10, 20]], look: SILK }] },
  parts: [
    { pkg: 'DIL08', ref: 'U1', value: 'KTIM8', at: [1000, 1000], nets: [GND, 'TRIG', 'OUT', VCC, '', 'TRIG', '#00004', VCC], refAt: [1150, 1150] },
    { pkg: '0805', ref: 'R1', value: '10k', at: [1600, 1250], turn: 90, nets: ['#00004', VCC], valueShown: true },
    { pkg: '0805', ref: 'R2', value: '1M', at: [700, 1300], mirror: 1, turn: 90, nets: ['TRIG', GND] },
    { pkg: 'CAP10', ref: 'C1', value: '100n', at: [600, 900], nets: [GND, 'TRIG'] },
    { pkg: 'LAMP', ref: 'D1', value: 'RED', at: [1900, 900], turn: 30, nets: ['OUT', GND, '', ''] },
    { pkg: '0805', ref: 'X9', value: '', at: [400, 500], turn: 270, nets: ['', '{NC}'] },
  ],
  pads: [{ at: [300, 300], style: 'M3', on: 'all', net: GND, pin: '1' }, { at: [2200, 1700], style: 'SPOT', on: 0 }],
  drawings: [
    { on: 28, shape: { path: [{ at: [100, 200], how: 0 }, { at: [2300, 200], how: 1 }, { at: [2300, 1700], how: 1 }, { at: [2300, 1755.23], how: 2 }, { at: [2255.23, 1800], how: 2 }, { at: [2200, 1800], how: 2 }, { at: [100, 1800], how: 1 }, { at: [100, 200], how: 1 }], look: SILK } },
    { on: 28, at: [2000, 1500], shape: { circle: [[0, 0], 60], look: SILK } },
    { on: 16, at: [1200, 1600], shape: { text: 'LAMP 1', at: [0, 0], just: 10, height: 100, look: SILK } },
    { on: 17, at: [1200, 400], mirror: 1, shape: { text: 'BELOW', at: [0, 0], just: 0, height: 80, look: SILK } },
    { on: 18, at: [1500, 500], turn: 45, shape: { box: [[-50, -20], 100, 40], look: { name: 'SOLID', fill: 0xc0c0c0 } } },
    { on: 27, shape: { line: [[2000, 300], [2200, 300]], look: SILK } }, { on: 22, shape: { line: [[100, 150], [2300, 150]], look: FINE } },
  ],
  dimensions: [{ on: 22, a: [100, 100], b: [2300, 100], label: { text: '2200th', at: [1200, 60], just: 10, height: 60, style: 'DIMENSION' } }],
  zones: [
    { on: 15, net: GND, clearance: 12, boundary: 'T20', relief: 'RELIEF', pts: [[200, 300], [2200, 300], [2200, 1700], [200, 1700], [200, 300]].map((at, i) => ({ at: at as XY, how: i ? 1 : 0 })), regions: [[[[210, 310], [2190, 310], [2190, 1690], [210, 1690]], [[900, 900], [900, 1400], [1400, 1400], [1400, 900]]]] },
    { on: 0, net: '', clearance: 10, fill: 0, boundary: 'T20', relief: 'T20', pts: [[1900, 1300], [2100, 1300], [2100, 1400], [1900, 1400], [1900, 1300]].map((at, i) => ({ at: at as XY, how: i ? 1 : 0 })) },
  ],
  marks: 1,
  vias: [{ at: [1800, 1250], style: 'V50C', net: VCC }, ...(inner ? [{ at: [500, 1500] as XY, style: 'DEFAULT', net: 'TRIG', on: [0, 1] }] : [])],
  tracks: [
    { on: 0, style: 'T20', net: '#00004', pts: [[1100, 1300], [1100, 1400], [1600, 1400], [1600, 1210]] }, { on: 0, style: 'T30', net: VCC, pts: [[1600, 1290], [1800, 1290], [1800, 1250]] },
    { on: 15, style: 'T30', net: VCC, pts: [[1800, 1250], [1000, 1250], [1000, 1300]] }, { on: 0, style: 'DEFAULT', net: '', pts: [[300, 600], [350, 600]] },
    ...(inner ? [{ on: 1, style: 'DEFAULT', net: 'TRIG', pts: [[500, 1500], [700, 900]] as XY[] }] : []),
  ],
});
