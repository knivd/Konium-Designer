/**
 * The starter library's through-hole packages, pin headers and board parts (R22, the third step).
 * Each part is by its maker's dimensions, the sheet named; its holes and lands are worked out
 * from its leads by one rule, said in its description: a hole 0.2 mm over the lead at its
 * thickest (the middle producibility level of IPC-2222), to the next 0.05 mm, and a land 0.7 mm
 * over the hole, less where the next land is nearer than half a millimetre. Where a maker gives
 * the hole (a pin header's), it is the maker's. Pad 1 is square. Millimetres.
 */
import type { Vec2 } from '../../core/geom';
import type { IpcPad, Range } from '../ipcFootprint';
import { PIECE_COLOURS, type BodyPiece } from '../packageBody';
import type { SharedPackage } from './packages';

const r2 = (v: number): number => Math.round(v * 100) / 100;
/** The hole for a lead (its diameter, or its diagonal where it is flat). */
export const holeFor = (lead: number): number => Math.ceil((lead + 0.2) * 20 - 1e-6) / 20;
/** The land round a hole; `pitch`: how far the next land's middle is. */
export const landFor = (hole: number, pitch = Infinity): number => Math.floor(Math.min(hole + 0.7, pitch - 0.5) * 20 + 1e-6) / 20;
const HOLES = 'holes 0.2 mm over the lead (IPC-2222, level B), lands 0.7 mm over the hole';
const diagonal = (a: number, b: number): number => Math.hypot(a, b);
const R = (min: number, max: number): Range => ({ min, max });
const rgb = (r: number, g: number, b: number): number => (b << 16) | (g << 8) | r;
const C = { ...PIECE_COLOURS, resistor: rgb(196, 170, 128), glass: rgb(190, 90, 50), band: rgb(20, 20, 20), sleeve: rgb(28, 36, 84), stripe: rgb(190, 190, 196), led: rgb(206, 44, 40), plastic: rgb(30, 30, 32), gold: rgb(204, 170, 70), can: rgb(196, 198, 202), ivory: rgb(232, 226, 208), block: rgb(46, 140, 78) };
const box = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [{ x: Math.min(x0, x1), y: Math.min(y0, y1) }, { x: Math.max(x0, x1), y: Math.min(y0, y1) }, { x: Math.max(x0, x1), y: Math.max(y0, y1) }, { x: Math.min(x0, x1), y: Math.max(y0, y1) }];
const disc = (cx: number, cy: number, r: number, n = 32): Vec2[] => Array.from({ length: n }, (_, k) => ({ x: r2(cx + r * Math.cos((2 * Math.PI * k) / n)), y: r2(cy + r * Math.sin((2 * Math.PI * k) / n)) }));
/** A disc with a flat cut at x = `at` (what is beyond it is gone): a flange with its flat, a TO-92's face. */
const flatted = (cx: number, cy: number, r: number, at: number, n = 40): Vec2[] => disc(cx, cy, r, n).map((p) => ({ x: Math.min(p.x, at), y: p.y }));
const piece = (what: BodyPiece['what'], outline: Vec2[], from: number, to: number, colour: number): BodyPiece => ({ what, outline, from: r2(from), to: r2(to), colour });
/** A pin through its hole at each pad, from under the board up to `to`. */
const pins = (pads: IpcPad[], size: number, to: number | ((p: IpcPad) => number), colour = C.metal): BodyPiece[] =>
  pads.map((p) => piece('pin', box(p.x - size / 2, p.y - size / 2, p.x + size / 2, p.y + size / 2), -3.1, typeof to === 'number' ? to : to(p), colour));
/** A circle on the silkscreen in straight pieces, those over a land left out. */
function ring(r: number, pads: IpcPad[], n = 36): [Vec2, Vec2][] {
  const pts = disc(0, 0, r, n), out: [Vec2, Vec2][] = [];
  for (let k = 0; k < n; k++) {
    const a = pts[k]!, b = pts[(k + 1) % n]!, m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (!pads.some((p) => Math.abs(m.x - p.x) < p.w / 2 + 0.25 && Math.abs(m.y - p.y) < p.h / 2 + 0.25)) out.push([a, b]);
  }
  return out;
}
const pad = (name: string, x: number, y: number, land: number, hole: number): IpcPad => ({ name, x: r2(x), y: r2(y), w: land, h: land, shape: name === '1' ? 'rect' : 'round', hole });
const leaded = (name: string, also: string[], polarised: boolean, source: string, layout: NonNullable<SharedPackage['layout']>, note = HOLES): SharedPackage =>
  ({ name, also, pins: new Set(layout.pads.map((p) => p.name)).size, polarised, source, layout, note });

/* ── Axial parts: lying between their two holes ── */

/** The lead span of an axial part: its body at its longest and a bend each side (a millimetre, or two lead diameters), on the next tenth of an inch. */
export const axialSpan = (length: number, lead: number): number => Math.ceil((length + 2 * Math.max(1, 2 * lead)) / 2.54 - 1e-6) * 2.54;
function axial(name: string, also: string[], d: { length: number; diameter: number; lead: number }, kind: 'resistor' | 'glass' | 'moulded', source: string): SharedPackage {
  const span = axialSpan(d.length, d.lead), hole = holeFor(d.lead), land = landFor(hole, span);
  const pads = [pad('1', -span / 2, 0, land, hole), pad('2', span / 2, 0, land, hole)];
  const half = d.length / 2, rad = d.diameter / 2, lift = 0.3, n = 10, body3d: BodyPiece[] = [];
  const colour = kind === 'resistor' ? C.resistor : kind === 'glass' ? C.glass : C.mould;
  for (let k = 0; k < n; k++) {
    const z0 = lift + (2 * rad * k) / n, z1 = lift + (2 * rad * (k + 1)) / n, zm = (z0 + z1) / 2 - lift - rad, w = Math.sqrt(Math.max(0, rad * rad - zm * zm));
    if (kind === 'resistor') {
      // (a resistor's body with four bands round it)
      body3d.push(piece('body', box(-half, -w, half, w), z0, z1, colour));
      [-0.62, -0.34, -0.06, 0.5].forEach((f, i) => body3d.push(piece('mark', box(f * half, -w * 1.02, f * half + 0.12 * half, w * 1.02), z0, z1, [rgb(120, 70, 30), C.band, rgb(190, 40, 40), C.gold][i]!)));
    } else {
      // (a diode: its band at pad 1, the cathode)
      const b0 = -half + 0.12 * d.length, b1 = -half + 0.26 * d.length;
      body3d.push(piece('body', box(-half, -w, b0, w), z0, z1, colour), piece('mark', box(b0, -w * 1.02, b1, w * 1.02), z0, z1, kind === 'glass' ? C.band : C.stripe), piece('body', box(b1, -w, half, w), z0, z1, colour));
    }
  }
  const zl = lift + rad;
  for (const s of [-1, 1]) body3d.push(piece('lead', box(s * half, -d.lead / 2, s * span / 2, d.lead / 2), zl - d.lead / 2, zl + d.lead / 2, C.metal));
  body3d.push(...pins(pads, d.lead, zl + d.lead / 2));
  return leaded(name, also, kind !== 'resistor', source, { pads, body: { w: d.length, h: d.diameter }, height: r2(lift + d.diameter), excess: 0.25, body3d });
}

/* ── Radial parts: standing on their two holes ── */

function radial(name: string, d: { diameter: number; height: number; pitch: number; lead: number }, source: string): SharedPackage {
  const hole = holeFor(d.lead), land = landFor(hole, d.pitch), r = d.diameter / 2;
  const pads = [pad('1', -d.pitch / 2, 0, land, hole), pad('2', d.pitch / 2, 0, land, hole)];
  // A sleeved can, its stripe down the side of the negative lead, its top bare
  const arc = (rad: number, from: number, to: number): Vec2[] => Array.from({ length: 9 }, (_, k) => { const a = ((from + ((to - from) * k) / 8) * Math.PI) / 180; return { x: r2(rad * Math.cos(a)), y: r2(rad * Math.sin(a)) }; });
  const stripe = [...arc(r * 1.01, -28, 28), ...arc(r * 0.9, 28, -28)];
  const body3d = [piece('body', disc(0, 0, r, 48), 0.3, d.height - 0.3, C.sleeve), piece('mark', stripe, 0.6, d.height - 0.6, C.stripe), piece('body', disc(0, 0, r * 0.96, 48), d.height - 0.3, d.height, C.can), ...pins(pads, d.lead, 0.3)];
  return { ...leaded(name, [], true, source, { pads, body: { w: d.diameter, h: d.diameter }, height: d.height, excess: 0.25, body3d, silk: ring(r + 0.1, pads) }), first: 'the positive' };
}

/* ── Dual in-line ── */

function dip(pinCount: number, rows: number, d: { length: number; width: number; height: number; lead: [number, number] }, source: string, body: '' | 'narrow' | 'wide' = ''): SharedPackage {
  const hole = holeFor(diagonal(...d.lead)), land = landFor(hole, 2.54), n = pinCount / 2, top = ((n - 1) * 2.54) / 2;
  const pads: IpcPad[] = [];
  for (let k = 0; k < n; k++) pads.push(pad(String(k + 1), -rows / 2, top - k * 2.54, land, hole));
  for (let k = 0; k < n; k++) pads.push(pad(String(n + k + 1), rows / 2, -top + k * 2.54, land, hole));
  // The body between the rows, a notch's mark at pin 1's end; each lead a shoulder out from the body and a pin down
  const hw = d.width / 2, hl = d.length / 2, z0 = 0.5, body3d: BodyPiece[] = [piece('body', box(-hw, -hl, hw, hl), z0, d.height - 0.01, C.mould), piece('mark', disc(0, hl - 1.1, 0.7, 20), d.height - 0.01, d.height, C.mark)];
  for (const p of pads) body3d.push(piece('lead', box(Math.sign(p.x) * hw, p.y - 0.6, p.x + Math.sign(p.x) * 0.15, p.y + 0.6), 1.6, 1.9, C.metal));
  body3d.push(...pins(pads, 0.5, 1.9));
  // (twenty-eight pins come 0.3 inch between the rows and 0.6: each says which)
  const name = `DIP-${pinCount}${body ? ` ${body}` : ''}`, also = body === 'narrow' ? [`SPDIP-${pinCount}`, `DIP-${pinCount}-300`] : body === 'wide' ? [`DIP-${pinCount}-600`] : [`PDIP-${pinCount}`, `DIL-${pinCount}`];
  return leaded(name, also, false, source, { pads, body: { w: d.width, h: d.length }, height: d.height, excess: 0.25, body3d });
}

/* ── Transistor outlines standing up ── */

function inline(name: string, also: string[], pitch: number, lead: number, body: { w: number; h: number; x?: number; y?: number }, height: number, body3d: (pads: IpcPad[]) => BodyPiece[], source: string, note?: string): SharedPackage {
  const hole = holeFor(lead), land = landFor(hole, pitch);
  const pads = [pad('1', -pitch, 0, land, hole), pad('2', 0, 0, land, hole), pad('3', pitch, 0, land, hole)];
  return leaded(name, also, false, source, { pads, body, height, excess: 0.25, body3d: body3d(pads) }, note);
}

/* ── Pin headers ── */

const SAMTEC_TSW = 'Samtec, TSW series, specification F-219 (Rev 12NOV20)';
function header(rows: 1 | 2, n: number): SharedPackage {
  const hole = 1.02, land = landFor(hole, 2.54), top = ((n - 1) * 2.54) / 2, pads: IpcPad[] = [];
  for (let k = 0; k < n; k++) {
    if (rows === 1) pads.push(pad(String(k + 1), 0, top - k * 2.54, land, hole));
    else pads.push(pad(String(2 * k + 1), -1.27, top - k * 2.54, land, hole), pad(String(2 * k + 2), 1.27, top - k * 2.54, land, hole));
  }
  const w = rows * 2.54, l = n * 2.54;
  const body3d = [piece('body', box(-w / 2, -l / 2, w / 2, l / 2), 0, 2.54, C.plastic), ...pins(pads, 0.64, 8.38, C.gold)];
  return { name: `HDR${rows}X${n}`, also: [`Header ${rows}x${n}`, `${rows}x${String(n).padStart(2, '0')}`], pins: rows * n, polarised: false, source: SAMTEC_TSW,
    note: 'its maker\'s hole (1.02 mm), lands 0.7 mm over it; pin 1 square, a row of two counted across',
    layout: { pads, body: { w, h: l }, height: 8.38, excess: 0.5, body3d } };
}

const YAGEO_MFR = 'Yageo, Metal film resistors, MFR series';
const PANASONIC_FR = 'Panasonic, Aluminium electrolytic capacitors, FR-A series (radial lead type), 28 Feb. 2020';
const RENESAS_PDIP = 'Renesas, Plastic dual-in-line packages, MDP0031, Rev. C, 2/07';
const DIODES = (file: string, rev: string) => `Diodes Incorporated, package outline dimensions, ${file}, Rev. ${rev}`;
const IN = 25.4;

export const LEADED_PACKAGES: SharedPackage[] = [
  // Resistors lying down, by the length of the body
  axial('Axial 3.4 mm', ['MFR-12'], { length: 3.7, diameter: 2.1, lead: 0.5 }, 'resistor', YAGEO_MFR),
  axial('Axial 6.3 mm', ['MFR-25'], { length: 6.8, diameter: 2.6, lead: 0.6 }, 'resistor', YAGEO_MFR),
  axial('Axial 9 mm', ['MFR-50'], { length: 9.5, diameter: 3.6, lead: 0.6 }, 'resistor', YAGEO_MFR),
  axial('Axial 11.5 mm', ['MFR100'], { length: 12.5, diameter: 5.0, lead: 0.85 }, 'resistor', YAGEO_MFR),
  axial('Axial 15.5 mm', ['MFR200'], { length: 16.5, diameter: 5.5, lead: 0.85 }, 'resistor', YAGEO_MFR),
  // Diodes lying down: pad 1 the cathode
  axial('DO-35', ['DO-204AH'], { length: 4.0, diameter: 2.0, lead: 0.6 }, 'glass', DIODES('DO-35', '2017-05-15')),
  axial('DO-41', ['DO-204AL'], { length: 5.2, diameter: 2.7, lead: 0.86 }, 'moulded', 'onsemi, CASE 59-10 (DO-41), Issue U, 15 Feb. 2005'),
  // Aluminium electrolytics standing: pad 1 the positive, the shortest can of each diameter
  radial('Radial 5 mm', { diameter: 5.5, height: 12.5, pitch: 2.0, lead: 0.55 }, PANASONIC_FR),
  radial('Radial 6.3 mm', { diameter: 6.8, height: 12.7, pitch: 2.5, lead: 0.55 }, PANASONIC_FR),
  radial('Radial 8 mm', { diameter: 8.5, height: 13.0, pitch: 3.5, lead: 0.65 }, PANASONIC_FR),
  radial('Radial 10 mm', { diameter: 10.5, height: 14.0, pitch: 5.0, lead: 0.65 }, PANASONIC_FR),
  radial('Radial 12.5 mm', { diameter: 13.0, height: 22.0, pitch: 5.0, lead: 0.65 }, PANASONIC_FR),
  radial('Radial 16 mm', { diameter: 16.5, height: 22.0, pitch: 7.5, lead: 0.85 }, PANASONIC_FR),
  // Dual in-line: 0.3 inch between the rows, and the wide ones at 0.6
  ...([[8, 0.375], [14, 0.75], [16, 0.75], [18, 0.89], [20, 1.02]] as [number, number][]).map(([n, length]) => dip(n, 7.62, { length: r2((length + 0.01) * IN), width: r2(0.255 * IN), height: r2(0.21 * IN), lead: [r2(0.02 * IN), r2(0.014 * IN)] }, RENESAS_PDIP)),
  dip(28, 7.62, { length: 35.18, width: 7.49, height: 4.57, lead: [0.56, 0.36] }, 'Analog Devices, package outline N-28-1 (PDIP, narrow body, MO-095), drawing 071106-A', 'narrow'),
  dip(28, 15.24, { length: 39.7, width: 14.73, height: 6.35, lead: [0.558, 0.381] }, 'Renesas, Dual-in-line plastic package E28.6 (MS-011 AB), Rev. 1, 12/00', 'wide'),
  dip(40, 15.24, { length: 53.21, width: 14.73, height: 6.35, lead: [0.558, 0.381] }, 'Renesas, Dual-in-line plastic package E40.6 (MS-011 AC), Issue B'),
  // TO-92 with its leads spread to a tenth of an inch; TO-220 and TO-247 standing, their tabs behind
  inline('TO-92', ['TO-226'], 2.54, diagonal(0.38, 0.38), { w: 4.78, h: 3.66 }, 7.33, (p) => [piece('body', flatted(0, 0, 2.39, 1.27).map((v) => ({ x: v.y, y: -v.x })), 2.5, 7.33, C.mould), ...pins(p, 0.4, 2.5)], DIODES('TO92', '2015-06-25'),
    `its leads spread to 2.54 mm; ${HOLES}`),
  inline('TO-220', ['TO-220AB', 'TO-220-3'], 2.54, 1.14, { w: 10.7, h: 4.85, y: 1.2 }, 20.5, (p) => [piece('body', box(-5.35, -1.2, 5.35, 2.3), 4.0, 13.2, C.mould), piece('lead', box(-5.35, 2.3, 5.35, 3.65), 4.0, 20.5, C.metal), ...pins(p, 0.8, 4.0)], DIODES('TO220-3', '2015-06-05'),
    `standing; ${HOLES} (the lead by its width)`),
  inline('TO-247', ['TO-247AD', 'TO-247-3'], 5.44, diagonal(1.33, 0.76), { w: 16.25, h: 5.21, y: 1.3 }, 25.75, (p) => [piece('body', box(-8.1, -1.3, 8.1, 1.8), 4.0, 25.75, C.mould), piece('lead', box(-8.1, 1.8, 8.1, 3.9), 4.0, 25.75, C.metal), ...pins(p, 1.2, 4.0)], DIODES('TO247 Standard', '2024-02-26'),
    `standing; ${HOLES}`),
  // A crystal in its low holder
  (() => {
    const hole = holeFor(0.43), land = landFor(hole, 4.88), pads = [pad('1', -2.44, 0, land, hole), pad('2', 2.44, 0, land, hole)];
    // (a holder's outline: two half circles and the straight sides between them, in order round it)
    const oval = (l: number, w: number): Vec2[] => Array.from({ length: 26 }, (_, k): Vec2 => { const right = k < 13, a = (Math.PI * (right ? k : k - 13)) / 12 + (right ? -Math.PI / 2 : Math.PI / 2); return { x: r2((right ? 1 : -1) * (l / 2 - w / 2) + (w / 2) * Math.cos(a)), y: r2((w / 2) * Math.sin(a)) }; });
    return leaded('HC-49US', ['HC-49/US', 'HC-49S'], false, 'ECS, HC-49US crystal', { pads: pads.map((p) => ({ ...p, shape: 'round' as const })), body: { w: 11.35, h: 4.65 }, height: 3.5, excess: 0.25,
      body3d: [piece('body', oval(11.35, 4.65), 0, 0.5, C.can), piece('body', oval(10.5, 3.8), 0.5, 3.5, C.can), ...pins(pads, 0.43, 0.2)] });
  })(),
  // Round LEDs: pad 1 the cathode, at the flange's flat
  ...([['LED 3 mm', 3.05, 3.35, 6.1, diagonal(0.55, 0.7), 'Vishay, TLUR440, document 83054, Rev. 2.5, 23 Apr. 2024'], ['LED 5 mm', 5.15, 5.95, 9.0, diagonal(0.65, 0.65), 'Vishay, TLUR540, document 83055, Rev. 2.3, 06 Sep. 2022']] as [string, number, number, number, number, string][]).map(([name, lens, flange, height, lead, source]) => {
    const hole = holeFor(lead), land = landFor(hole, 2.54), pads = [pad('1', -1.27, 0, land, hole), pad('2', 1.27, 0, land, hole)], r = lens / 2, f = flange / 2;
    const flat = flatted(0, 0, f, f * 0.86).map((v) => ({ x: -v.x, y: v.y }));
    const dome = [0.96, 0.84, 0.62].map((k, i) => piece('body', disc(0, 0, r * k, 32), height - r + (r * i) / 3, height - r + (r * (i + 1)) / 3, C.led));
    return leaded(name, [], true, source, { pads, body: { w: flange, h: flange }, height, excess: 0.25, silk: ring(f + 0.1, pads),
      body3d: [piece('body', flat, 0.2, 1.2, C.led), piece('body', disc(0, 0, r, 32), 1.2, height - r, C.led), ...dome, ...pins(pads, 0.5, 0.2)] });
  }),
];

/** Pin headers of 2.54 mm: one row of 1 to 40, two rows of 2 to 40 a row. */
export const HEADER_PACKAGES: SharedPackage[] = [...Array.from({ length: 40 }, (_, k) => header(1, k + 1)), ...Array.from({ length: 39 }, (_, k) => header(2, k + 2))];

/* ── Makers' connectors: each from its maker's sheet, on its maker's holes ── */

/**
 * A JST shrouded header, top entry: a column of posts, circuit 1 at the top, in a housing `ends` longer than the posts
 * at each end and `depth` deep, the posts `back` from its back wall. Holes are the middle of the maker's range.
 */
function jst(series: 'XH' | 'PH', n: number): SharedPackage {
  const d = series === 'XH' ? { pitch: 2.5, hole: 0.95, range: '0.9 to 1.0', post: 0.64, ends: 2.45, depth: 5.75, back: 2.35, height: 7.0, part: `B${n}B-XH-A`, source: 'JST, XH connector (2.5 mm pitch), catalogue sheet eXH' }
    : { pitch: 2.0, hole: 0.75, range: '0.7 to 0.8', post: 0.5, ends: 1.95, depth: 4.5, back: 1.7, height: 6.0, part: `B${n}B-PH-K-S`, source: 'JST, PH connector (2.0 mm pitch), catalogue sheet ePH' };
  const land = landFor(d.hole, d.pitch), top = ((n - 1) * d.pitch) / 2, l = (n - 1) * d.pitch + 2 * d.ends, x0 = -d.back, x1 = d.depth - d.back, wall = 0.6;
  const pads = Array.from({ length: n }, (_, k) => pad(String(k + 1), 0, top - k * d.pitch, land, d.hole));
  // The housing: its floor, its back and end walls whole, its front wall low (where the plug's latch goes)
  const body3d = [piece('body', box(x0, -l / 2, x1, l / 2), 0, 1.2, C.ivory), piece('body', box(x0, -l / 2, x0 + wall, l / 2), 1.2, d.height, C.ivory),
    piece('body', box(x0, -l / 2, x1, -l / 2 + wall), 1.2, d.height, C.ivory), piece('body', box(x0, l / 2 - wall, x1, l / 2), 1.2, d.height, C.ivory),
    piece('body', box(x1 - wall, -l / 2, x1, l / 2), 1.2, d.height * 0.55, C.ivory), ...pins(pads, d.post, d.height - 1.2)];
  return { name: `JST ${series} ${n}`, also: [d.part, `${series}-${n}`], pins: n, polarised: false, source: d.source, note: `its maker's hole (${d.range} mm), lands 0.7 mm over it or as the pitch allows; circuit 1 square`,
    layout: { pads, body: { x: r2((x0 + x1) / 2), y: 0, w: d.depth, h: r2(l) }, height: d.height, excess: 0.5, body3d } };
}
export const JST_PINS = [2, 16] as const;
/** A screw terminal block of 5.08 mm, two positions: its maker's hole and pin; the block drawn about its pins' middle (its sheet does not say where they stand under it). */
const screwTerminal = (): SharedPackage => {
  const hole = 1.3, land = landFor(hole, 5.08), pads = [pad('1', 0, 2.54, land, hole), pad('2', 0, -2.54, land, hole)];
  const body3d = [piece('body', box(-4.9, -5.08, 4.9, 5.08), 0, 10.2, C.block), piece('body', box(-4.9, -5.08, 1.5, 5.08), 10.2, 13.8, C.block),
    ...pads.map((p) => piece('mark', disc(-1.7, p.y, 1.6, 20), 13.8, 13.81, C.metal)), ...pins(pads, 0.9, 0.2)];
  return { name: 'Screw Terminal 5.08 mm 2', also: ['MKDS 1,5/2-5,08', 'Phoenix 1715721'], pins: 2, polarised: false, source: 'Phoenix Contact, MKDS 1,5/ 2-5,08, item 1715721, data sheet of 29 Nov. 2026',
    note: 'its maker\'s hole (1.3 mm) for its 0.9 mm square pin, lands 0.7 mm over it',
    layout: { pads, body: { w: 9.8, h: 10.16 }, height: 13.8, excess: 0.5, body3d } };
};
export const CONNECTOR_PACKAGES: SharedPackage[] = [
  ...Array.from({ length: JST_PINS[1] - JST_PINS[0] + 1 }, (_, k) => jst('XH', k + JST_PINS[0])), ...Array.from({ length: JST_PINS[1] - JST_PINS[0] + 1 }, (_, k) => jst('PH', k + JST_PINS[0])), screwTerminal(),
];

/* ── Board parts: holes for screws, fiducial marks, test points ── */

const round = (name: string, d: number, o: Partial<IpcPad> = {}): IpcPad => ({ name, x: 0, y: 0, w: d, h: d, shape: 'round', ...o });
const bare = (name: string, also: string[], source: string, note: string, p: IpcPad, body: number): SharedPackage =>
  ({ name, also, pins: 1, polarised: false, source, note, layout: { pads: [p], body: { w: body, h: body }, height: 0, excess: 0.25, body3d: [], silk: [] } });
export const BOARD_PACKAGES: SharedPackage[] = [
  ...([['M2', 2.4, 5], ['M2.5', 2.9, 6], ['M3', 3.4, 7], ['M4', 4.5, 9]] as [string, number, number][]).map(([m, hole, washer]) =>
    bare(`Hole ${m}`, [`Mounting Hole ${m}`], 'ISO 273 (clearance holes, medium series) and ISO 7089 (plain washers)', `a plated ${hole} mm hole for an ${m} screw in a land of its washer's ${washer} mm`, round('1', washer, { hole }), washer)),
  bare('Fiducial 1 mm', ['Fiducial'], 'SMEMA fiducial mark design guidelines', 'a 1 mm copper mark, bare for 2 mm round it, no paste', round('1', 1, { mask: 0.5, paste: -0.5 }), 2),
  ...([1.0, 1.5, 2.0] as number[]).map((d) => bare(`Test Point ${d.toFixed(1)} mm`, [`TP ${d.toFixed(1)}`], 'Konium Designer', `a round land of ${d} mm for a probe, no paste`, round('1', d, { paste: -d / 2 }), d)),
  bare('Test Point Hole 1 mm', ['TP Hole'], 'Konium Designer', 'a plated 1 mm hole in a 1.8 mm land, for a loop or a pin', round('1', 1.8, { hole: 1.0 }), 1.8),
  // A chip LED of 0603 on its maker's lands: pad 1 the cathode
  { name: 'LED 0603', also: ['LED 1608'], pins: 2, polarised: true, source: 'Vishay, VLMS1300 and its family (0603 ChipLED), document 82437, Rev. 1.4, 13 Mar. 2018', note: 'pad 1 the cathode; the lands its maker recommends',
    layout: { pads: [{ name: '1', x: -0.75, y: 0, w: 0.8, h: 0.8, shape: 'rect' }, { name: '2', x: 0.75, y: 0, w: 0.8, h: 0.8, shape: 'rect' }], body: { w: 1.6, h: 0.8 }, height: 0.8, excess: 0.15, family: 'CHIP', pieces: { prefix: 'LED', term: R(0.3, 0.5) } } },
];
