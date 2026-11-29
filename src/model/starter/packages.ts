/**
 * The starter library's packages (R22): each standard package a footprint is generated for, with
 * the part's own dimensions and where they were read. The footprints are worked out from these by
 * the IPC-7351B generator (src/model/ipcFootprint.ts). Where a package is one IPC-7351B has no
 * family for, or one whose lands are a matter of heat as much as of solder (a power package's tab),
 * the lands are its maker's own, as its sheet recommends them, and say so.
 *
 * Every dimension is a maker's, from the datasheet named beside it: a chip resistor, a ceramic
 * capacitor and an inductor of one size are not the same part (their heights and their
 * terminations differ), so each kind has its own row, and its own footprint, under the one
 * package name. Millimetres.
 */
import { ipcDefaults, ipcName, type Box, type IpcFamily, type IpcPad, type IpcSpec, type Range } from '../ipcFootprint';
import type { BodyPiece, PieceOptions } from '../packageBody';
import type { Vec2 } from '../../core/geom';

/** What a package is a package of: it chooses the row, the footprint's name and its 3D body. */
export type PackageKind = 'resistor' | 'capacitor' | 'inductor' | 'tantalum' | 'aluminium';

export interface StarterPackage {
  /** The name it is chosen by ("0603", "Case A"). */
  name: string;
  /** The metric code, as the trade writes it ("1608", "3216-18"). */
  metric: string;
  kind: PackageKind;
  /** Body length (along the terminals) and width, the height at its most, and a termination's length. */
  length: Range; width: Range; height: number; term: Range;
  /** A termination's width where it is not the body's (a moulded part's lead). */
  termWidth?: Range;
  /**
   * An aluminium can on its base: the can's diameter, the lands its maker recommends, the reach over both terminals
   * and a terminal's width. (`length` and `width` are then the base's sides.)
   */
  can?: { diameter: number; lands: MakerLands; over: number; lead: number; landsSource: string };
  /** Where the dimensions were read. */
  source: string;
}

const pm = (nominal: number, tolerance: number): Range => ({ min: round(nominal - tolerance), max: round(nominal + tolerance) });
const between = (min: number, max: number): Range => ({ min, max });
const round = (v: number): number => Math.round(v * 1000) / 1000;

const YAGEO_RC = 'Yageo, General purpose chip resistors, RC_L series, V.11, 15 May 2020';
const SAMSUNG_CL = 'Samsung Electro-Mechanics, CL series multilayer ceramic chip capacitors, datasheet';
const KEMET_T491 = 'KEMET, Tantalum surface mount capacitors, T491 industrial grade MnO2, T2005_T491';
const TDK_MLF = 'TDK, MLF series multilayer ferrite inductors for standard circuits, February 2014';
const PANASONIC_S = 'Panasonic, Surface mount aluminium electrolytic capacitors, S series (V type), 01 Sep. 2013';
const PANASONIC_LANDS = 'Panasonic, Aluminium electrolytic capacitors (SMD type), recommended land pattern, sheet of 24 Apr. 2026';

/** Chip resistors: L, W, H and the bottom termination I2, as the datasheet's table gives them. */
const RESISTORS: StarterPackage[] = ([
  ['0201', '0603', pm(0.60, 0.03), pm(0.30, 0.03), pm(0.23, 0.03), pm(0.15, 0.05)],
  ['0402', '1005', pm(1.00, 0.05), pm(0.50, 0.05), pm(0.35, 0.05), pm(0.25, 0.10)],
  ['0603', '1608', pm(1.60, 0.10), pm(0.80, 0.10), pm(0.45, 0.10), pm(0.25, 0.15)],
  ['0805', '2012', pm(2.00, 0.10), pm(1.25, 0.10), pm(0.50, 0.10), pm(0.35, 0.20)],
  ['1206', '3216', pm(3.10, 0.10), pm(1.60, 0.10), pm(0.55, 0.10), pm(0.40, 0.20)],
  ['1210', '3225', pm(3.10, 0.10), pm(2.60, 0.15), pm(0.55, 0.10), pm(0.50, 0.20)],
  ['2010', '5025', pm(5.00, 0.10), pm(2.50, 0.15), pm(0.55, 0.10), pm(0.50, 0.20)],
  ['2512', '6332', pm(6.35, 0.10), pm(3.10, 0.15), pm(0.55, 0.10), pm(0.50, 0.20)],
] as [string, string, Range, Range, Range, Range][]).map(([name, metric, length, width, h, term]) => ({ name, metric, kind: 'resistor', length, width, height: h.max, term, source: YAGEO_RC }));

/** Ceramic chip capacitors: L, W, the thickness at its most, and the termination band BW. */
const CAPACITORS: StarterPackage[] = ([
  ['0201', '0603', pm(0.6, 0.03), pm(0.3, 0.03), 0.33, pm(0.15, 0.05)],
  ['0402', '1005', pm(1.0, 0.05), pm(0.5, 0.05), 0.55, between(0.1, 0.35)],
  ['0603', '1608', pm(1.6, 0.1), pm(0.8, 0.1), 0.9, pm(0.3, 0.2)],
  ['0805', '2012', pm(2.0, 0.1), pm(1.25, 0.1), 1.35, between(0.2, 0.7)],
  ['1206', '3216', pm(3.2, 0.2), pm(1.6, 0.2), 1.8, between(0.2, 0.8)],
  ['1210', '3225', pm(3.2, 0.3), pm(2.5, 0.2), 2.7, pm(0.6, 0.3)],
  ['1812', '4532', pm(4.5, 0.4), pm(3.2, 0.3), 3.5, pm(0.8, 0.3)],
] as [string, string, Range, Range, number, Range][]).map(([name, metric, length, width, height, term]) => ({ name, metric, kind: 'capacitor', length, width, height, term, source: SAMSUNG_CL }));

/**
 * Moulded tantalum capacitors by case: L, W, H at its most, the termination's width F (±0.1) and its length S.
 * (The case of 7343-43 is "E" in the trade and by its EIA number here; its maker's own letter for it is X.)
 */
const TANTALUMS: StarterPackage[] = ([
  ['Case A', '3216-18', pm(3.2, 0.2), pm(1.6, 0.2), 1.8, pm(1.2, 0.1), between(0.5, 1.0)],
  ['Case B', '3528-21', pm(3.5, 0.2), pm(2.8, 0.2), 2.1, pm(2.2, 0.1), between(0.5, 0.9)],
  ['Case C', '6032-28', pm(6.0, 0.3), pm(3.2, 0.3), 2.8, pm(2.2, 0.1), pm(1.3, 0.3)],
  ['Case D', '7343-31', pm(7.3, 0.3), pm(4.3, 0.3), 3.1, pm(2.4, 0.1), pm(1.3, 0.3)],
  ['Case E', '7343-43', pm(7.3, 0.3), pm(4.3, 0.3), 4.3, pm(2.4, 0.1), pm(1.3, 0.3)],
] as [string, string, Range, Range, number, Range, Range][]).map(([name, metric, length, width, height, termWidth, term]) => ({ name, metric, kind: 'tantalum', length, width, height, term, termWidth, source: KEMET_T491 }));

/** Multilayer chip inductors: L, W, the thickness at its most (of the thicker of two where a size has two), a terminal's length. */
const INDUCTORS: StarterPackage[] = ([
  ['0603', '1608', pm(1.60, 0.15), pm(0.80, 0.15), 0.95, pm(0.30, 0.20)],
  ['0805', '2012', pm(2.00, 0.20), pm(1.25, 0.20), 1.45, pm(0.50, 0.30)],
] as [string, string, Range, Range, number, Range][]).map(([name, metric, length, width, height, term]) => ({ name, metric, kind: 'inductor', length, width, height, term, source: TDK_MLF }));

/**
 * Aluminium electrolytic capacitors in a can on a base, by the can's diameter and height: the base's side (±0.2),
 * the height at its most, the reach over the terminals, a terminal's width; and the lands, which are the maker's
 * (the gap between them, a land's length and width). Its maker's own letters for the sizes: B, C, D, D8, E, F, G.
 */
const CANS: StarterPackage[] = ([
  ['Can 4x5.4', 4.0, 4.3, 5.4, 5.5, 0.65, [1.0, 2.5, 1.6]],
  ['Can 5x5.4', 5.0, 5.3, 5.4, 6.5, 0.65, [1.5, 2.8, 1.6]],
  ['Can 6.3x5.4', 6.3, 6.6, 5.4, 7.8, 0.65, [1.8, 3.2, 1.6]],
  ['Can 6.3x7.7', 6.3, 6.6, 8.0, 7.8, 0.65, [1.8, 3.2, 1.6]],
  ['Can 8x6.2', 8.0, 8.3, 6.5, 9.5, 0.65, [2.2, 4.0, 1.6]],
  ['Can 8x10.2', 8.0, 8.3, 10.5, 10.0, 0.90, [3.1, 4.0, 2.0]],
  ['Can 10x10.2', 10.0, 10.3, 10.5, 12.0, 0.90, [4.6, 4.1, 2.0]],
] as [string, number, number, number, number, number, [number, number, number]][]).map(([name, diameter, base, height, over, lead, [gap, length, width]]) => ({
  name, metric: `${Math.round(base * 100)}X${Math.round(height * 100)}`, kind: 'aluminium', length: pm(base, 0.2), width: pm(base, 0.2), height, term: between(0, 0),
  can: { diameter, lands: { gap, length, width }, over, lead, landsSource: PANASONIC_LANDS }, source: PANASONIC_S,
}));

export const STARTER_PACKAGES: StarterPackage[] = [...RESISTORS, ...CAPACITORS, ...INDUCTORS, ...TANTALUMS, ...CANS];

const PREFIX: Record<Exclude<PackageKind, 'aluminium'>, [IpcSpec['family'], string]> = { resistor: ['CHIP', 'RESC'], capacitor: ['CHIP', 'CAPC'], inductor: ['CHIP', 'INDC'], tantalum: ['MOLDED', 'CAPMP'] };

/** The IPC-7351B generator's input for a package: the part's dimensions, at the nominal density. */
export function starterSpec(p: StarterPackage): IpcSpec {
  const [family, prefix] = PREFIX[p.kind === 'aluminium' ? 'capacitor' : p.kind];
  return { ...ipcDefaults(family), prefix, density: 'N', pins: 2, bodyD: p.length, bodyE: p.width, span: p.length, term: p.term, leadW: p.termWidth ?? p.width, height: p.height };
}

/** A chip, tantalum or can package's footprint's name: IPC-7351B's for it; a can's by IPC-7351's way of naming one (its base by its height) without a density's letter, its lands being its maker's. */
export const footprintName = (p: StarterPackage): string => (p.can ? `CAPAE${p.metric}` : ipcName(starterSpec(p)));

/** The packages a kind of part may have, in order of size. */
export const packagesOf = (kind: PackageKind): StarterPackage[] => STARTER_PACKAGES.filter((p) => p.kind === kind);

/* ─── Packages shared by kinds of part ─────────────────────────────────────────────────────────────
 * A SOT-23 is a transistor's, a diode's and a small IC's alike: one package, one footprint. Each is
 * given here by the dimensions of its maker's outline, and its lands are worked out from them.
 */

/** Two lands as their maker recommends them: the gap between, a land's length (along the part) and width. */
export interface MakerLands { gap: number; length: number; width: number }
/** A package given by its maker's own lands: the pads, the body over them, and what its 3D body is drawn by. */
export interface MakerLayout {
  pads: IpcPad[]; body: Box; height: number; excess: number; family?: IpcFamily; pieces?: PieceOptions;
  /** Its 3D body, where it is not one worked out from the pads (none: it has no body, a hole or a mark on the board). */
  body3d?: BodyPiece[];
  /** Its silkscreen, where it is not the body's rectangle (a round part's circle; none: nothing is printed). */
  silk?: [Vec2, Vec2][];
}

export interface SharedPackage {
  /** The name it is chosen by, and others it goes by ("SOT-25": "SOT-23-5", "SC-74A"). */
  name: string; also: string[];
  pins: number;
  /** The generator's input, from the outline's dimensions; or the maker's own lands with the body they are under. */
  spec?: IpcSpec;
  layout?: MakerLayout;
  /** Pad 1 is the cathode (a diode's package), the positive (a capacitor's), or nothing in particular. */
  polarised: boolean;
  source: string;
  /** How its lands were come by, for its description, where that is not "its maker's own". */
  note?: string;
  /** What pad 1 is where the package is polarised and it is not the cathode ("the positive"). */
  first?: string;
}

const DIODES_INC = (file: string, rev: string) => `Diodes Incorporated, package outline dimensions and suggested pad layout, ${file}, Rev. ${rev}`;
const R = between;
/** A package of leads in two rows (the SOT-23 family and its smaller relations): the outline's dimensions by what they measure. */
const sot = (name: string, also: string[], pins: number, pitch: number, d: { length: Range; width: Range; over: Range; foot: Range; lead: Range; height: number }, source: string): SharedPackage =>
  ({ name, also, pins, polarised: false, source, spec: { ...ipcDefaults(pins === 8 ? 'SOP' : 'SOT23'), density: 'N', pins, pitch, bodyD: d.length, bodyE: d.width, span: d.over, term: d.foot, leadW: d.lead, height: d.height } });
/** A diode's package of two gull-wing leads. */
const sod = (name: string, also: string[], d: { length: Range; width: Range; over: Range; foot: Range; lead: Range; height: number }, source: string): SharedPackage =>
  ({ name, also, pins: 2, polarised: true, source, spec: { ...ipcDefaults('SOD'), density: 'N', pins: 2, bodyD: d.width, bodyE: d.length, span: d.over, term: d.foot, leadW: d.lead, height: d.height } });
/** A moulded diode with its leads bent under (DO-214). */
const smx = (name: string, also: string[], d: { length: Range; width: Range; over: Range; foot: Range; lead: Range; height: number }, source: string): SharedPackage =>
  ({ name, also, pins: 2, polarised: true, source, spec: { ...ipcDefaults('MOLDED'), prefix: 'DIOM', density: 'N', pins: 2, bodyD: d.length, bodyE: d.width, span: d.over, term: d.foot, leadW: d.lead, height: d.height } });

/** Two lands either side of the centre, pad 1 to the left. */
export const twoLands = (l: MakerLands): IpcPad[] => { const c = (l.gap + l.length) / 2; return [{ name: '1', x: -c, y: 0, w: l.length, h: l.width, shape: 'rect' }, { name: '2', x: c, y: 0, w: l.length, h: l.width, shape: 'rect' }]; };
/**
 * A power package with a tab (TO-252, TO-263) on the lands its maker recommends: two leads to the left (1 and 3; the
 * middle one is cut off short and is the tab's) and the tab, pad 2, to the right. `leadLand` and `tabLand` are along
 * the part by across it; `overall` is over all the lands; the part lies in the middle of them, its tab `tabOut`
 * beyond its body.
 */
const power = (name: string, also: string[], d: { pitch: number; leadLand: [number, number]; tabLand: [number, number]; overall: number; length: number; width: number; over: number; tabOut: number; tabWidth?: number; foot: Range; lead: Range; height: number }, source: string): SharedPackage => {
  const lx = -d.overall / 2 + d.leadLand[0] / 2, tx = d.overall / 2 - d.tabLand[0] / 2;
  const pads: IpcPad[] = [
    { name: '1', x: lx, y: d.pitch, w: d.leadLand[0], h: d.leadLand[1], shape: 'rect' }, { name: '3', x: lx, y: -d.pitch, w: d.leadLand[0], h: d.leadLand[1], shape: 'rect' },
    { name: '2', x: tx, y: 0, w: d.tabLand[0], h: d.tabLand[1], shape: 'rect' },
  ];
  const right = d.over / 2 - d.tabOut;
  return { name, also, pins: 3, polarised: false, source, layout: { pads, body: { x: round(right - d.length / 2), y: 0, w: d.length, h: d.width }, height: d.height, excess: 0.25, family: 'DPAK', pieces: { term: d.foot, leadW: d.lead, ...(d.tabWidth ? { tabW: d.tabWidth } : {}) } } };
};

const NEXPERIA = (code: string, what: string, date: string) => `Nexperia, package information ${code} (${what}), ${date}`;
/** An IC's package of gull-wing leads in two rows (SOIC at 1.27 mm, the shrink outlines below it). */
const so = (name: string, also: string[], pins: number, pitch: number, d: { length: Range; width: Range; over: Range; foot: Range; lead: Range; height: number }, source: string): SharedPackage =>
  ({ name, also, pins, polarised: false, source, spec: { ...ipcDefaults(pitch >= 1.27 ? 'SOIC' : 'SOP'), density: 'N', pins, pitch, bodyD: d.length, bodyE: d.width, span: d.over, term: d.foot, leadW: d.lead, height: d.height } });
/** A square quad flat package: leads on four sides. (A body or a span its drawing gives as a basic dimension has no tolerance here either.) */
const qfp = (name: string, also: string[], pins: number, pitch: number, d: { body: Range; over: Range; foot: Range; lead: Range; height: number }, source: string): SharedPackage =>
  ({ name, also, pins, polarised: false, source, spec: { ...ipcDefaults('QFP'), density: 'N', pins, pinsSide: pins / 4, pitch, bodyD: d.body, bodyE: d.body, span: d.over, span2: d.over, term: d.foot, leadW: d.lead, height: d.height } });
/** A square quad flat package without leads, on its exposed pad (which is one pad more than its terminals). */
const qfn = (name: string, also: string[], pins: number, pitch: number, d: { body: Range; foot: Range; lead: Range; pad: number; height: number }, source: string): SharedPackage =>
  ({ name, also, pins: pins + 1, polarised: false, source, spec: { ...ipcDefaults('QFN'), density: 'N', pins, pinsSide: pins / 4, pitch, bodyD: d.body, bodyE: d.body, span: d.body, span2: d.body, term: d.foot, leadW: d.lead, tabW: d.pad, tabL: d.pad, height: d.height } });
// The lead dimensions the small-outline families share, each as read from its maker's sheets (MS-012, MS-013, MO-153, MO-150)
const SO_N = { width: R(3.8, 4.0), over: R(5.8, 6.2), foot: R(0.4, 1.27), lead: R(0.31, 0.51), height: 1.75 };
const SO_W = { width: R(7.4, 7.6), over: R(9.97, 10.63), foot: R(0.4, 1.27), lead: R(0.31, 0.51), height: 2.65 };
const TSSOP = { width: R(4.3, 4.5), over: R(6.2, 6.6), foot: R(0.45, 0.75), lead: R(0.19, 0.30), height: 1.2 };
const SSOP = { width: R(5.2, 5.4), over: R(7.6, 7.9), foot: R(0.63, 1.03), lead: R(0.25, 0.38), height: 2.0 };
const MO220 = { foot: R(0.3, 0.5), lead: R(0.18, 0.30), height: 1.0 };

export const SHARED_PACKAGES: SharedPackage[] = [
  // Diodes
  smx('SMA', ['DO-214AC'], { length: R(4.00, 4.60), width: R(2.29, 2.92), over: R(4.80, 5.59), foot: R(0.76, 1.52), lead: R(1.27, 1.63), height: 2.40 }, DIODES_INC('SMA', '2017-03-14')),
  smx('SMB', ['DO-214AA'], { length: R(4.06, 4.57), width: R(3.30, 3.94), over: R(5.00, 5.59), foot: R(0.76, 1.52), lead: R(1.96, 2.21), height: 2.50 }, DIODES_INC('SMB', '2019-08-30')),
  smx('SMC', ['DO-214AB'], { length: R(6.60, 7.11), width: R(5.59, 6.22), over: R(7.75, 8.13), foot: R(0.76, 1.52), lead: R(2.75, 3.18), height: 2.50 }, DIODES_INC('SMC', '2017-03-14')),
  sod('SOD-123', [], { length: R(2.55, 2.85), width: R(1.40, 1.70), over: R(3.55, 3.85), foot: R(0.25, 0.40), lead: R(0.52, 0.62), height: 1.35 }, DIODES_INC('SOD123', '2017-03-16')),
  sod('SOD-323', ['SC-76'], { length: R(1.60, 1.80), width: R(1.20, 1.40), over: R(2.30, 2.70), foot: R(0.20, 0.40), lead: R(0.25, 0.35), height: 1.20 }, DIODES_INC('SOD323', '2017-03-16')),
  sod('SOD-523', ['SC-79'], { length: R(1.15, 1.25), width: R(0.75, 0.85), over: R(1.55, 1.65), foot: R(0.10, 0.30), lead: R(0.26, 0.34), height: 0.65 }, DIODES_INC('SOD523', '2016-04-11')),
  { name: 'SOD-80', also: ['MiniMELF', 'LL-34', 'DO-213AA'], pins: 2, polarised: true, source: DIODES_INC('MiniMELF', '2016-01-26'),
    spec: { ...ipcDefaults('MELF'), prefix: 'DIOMELF', density: 'N', pins: 2, bodyD: R(3.30, 3.70), bodyE: R(1.30, 1.60), span: R(3.30, 3.70), term: R(0.28, 0.50), leadW: R(1.30, 1.60), height: 1.60 } },
  { name: 'SOD-882', also: ['DFN1006-2'], pins: 2, polarised: true, source: DIODES_INC('X1-DFN1006-2', '2021-11-03'),
    layout: { pads: twoLands({ gap: 0.30, length: 0.40, width: 0.70 }), body: { w: 1.075, h: 0.675 }, height: 0.53, excess: 0.15 } },
  // Transistors, diodes and small ICs
  sot('SOT-23', ['SOT-23-3', 'TO-236'], 3, 0.95, { length: R(2.80, 3.00), width: R(1.20, 1.40), over: R(2.30, 2.50), foot: R(0.25, 0.55), lead: R(0.37, 0.51), height: 1.10 }, DIODES_INC('SOT23', '2017-01-30')),
  sot('SOT-25', ['SOT-23-5', 'SC-74A'], 5, 0.95, { length: R(2.90, 3.10), width: R(1.50, 1.70), over: R(2.70, 3.00), foot: R(0.35, 0.55), lead: R(0.35, 0.50), height: 1.40 }, DIODES_INC('SOT25', '2017-04-11')),
  sot('SOT-26', ['SOT-23-6', 'SC-74'], 6, 0.95, { length: R(2.90, 3.10), width: R(1.50, 1.70), over: R(2.70, 3.00), foot: R(0.35, 0.55), lead: R(0.35, 0.50), height: 1.40 }, DIODES_INC('SOT26', '2021-03-02')),
  sot('SOT-28', ['SOT-23-8'], 8, 0.65, { length: R(2.85, 2.95), width: R(1.55, 1.65), over: R(2.65, 2.95), foot: R(0.30, 0.60), lead: R(0.20, 0.40), height: 1.10 }, DIODES_INC('SOT28', '2025-03-31')),
  sot('SC-70', ['SOT-323', 'SC-70-3'], 3, 0.65, { length: R(1.80, 2.20), width: R(1.15, 1.35), over: R(2.00, 2.20), foot: R(0.25, 0.40), lead: R(0.25, 0.40), height: 1.10 }, DIODES_INC('SOT323', '2017-03-20')),
  sot('SC-70-5', ['SOT-353', 'SC-88A'], 5, 0.65, { length: R(1.80, 2.20), width: R(1.15, 1.35), over: R(2.00, 2.20), foot: R(0.25, 0.40), lead: R(0.10, 0.30), height: 1.10 }, DIODES_INC('SOT353', '2018-01-16')),
  sot('SC-70-6', ['SOT-363', 'SC-88'], 6, 0.65, { length: R(1.80, 2.20), width: R(1.15, 1.35), over: R(2.00, 2.20), foot: R(0.25, 0.40), lead: R(0.10, 0.30), height: 1.10 }, DIODES_INC('SOT363', '2018-02-28')),
  sot('SC-75', ['SOT-416'], 3, 0.50, { length: R(1.40, 1.80), width: R(0.70, 0.90), over: R(1.45, 1.75), foot: R(0.15, 0.45), lead: R(0.15, 0.30), height: 0.90 }, 'Nexperia, package information SOT416 (SC-75), 31 January 2025'),
  sot('SOT-523', [], 3, 0.50, { length: R(1.50, 1.70), width: R(0.75, 0.85), over: R(1.45, 1.75), foot: R(0.20, 0.40), lead: R(0.15, 0.30), height: 0.90 }, DIODES_INC('SOT523', '2018-04-09')),
  sot('SOT-563', [], 6, 0.50, { length: R(1.50, 1.70), width: R(1.10, 1.25), over: R(1.55, 1.70), foot: R(0.10, 0.30), lead: R(0.15, 0.30), height: 0.60 }, DIODES_INC('SOT563', '2021-01-06')),
  { name: 'SOT-223', also: ['SC-73', 'TO-261'], pins: 4, polarised: false, source: DIODES_INC('SOT223', '2017-03-06'),
    spec: { ...ipcDefaults('SOT223'), density: 'N', pins: 4, pitch: 2.30, bodyD: R(6.45, 6.55), bodyE: R(3.45, 3.55), span: R(6.90, 7.10), term: R(0.85, 1.05), leadW: R(0.60, 0.80), tabW: 3.00, height: 1.80 } },
  power('DPAK', ['TO-252'], { pitch: 2.286, leadLand: [2.60, 1.06], tabLand: [5.70, 5.632], overall: 10.70, length: 6.10, width: 6.58, over: 9.91, tabOut: 1.08, tabWidth: 5.33, foot: R(1.40, 1.78), lead: R(0.64, 0.88), height: 2.39 }, DIODES_INC('TO252 (DPAK)', '2022-05-10')),
  power('D2PAK', ['TO-263', 'TO-263AB'], { pitch: 2.54, leadLand: [3.50, 1.10], tabLand: [7.01, 10.41], overall: 15.99, length: 9.02, width: 10.16, over: 15.24, tabOut: 1.30, foot: R(1.78, 2.79), lead: R(0.51, 0.99), height: 4.82 }, DIODES_INC('TO263AB (D2PAK)', '2016-11-15')),
  // SOT-89: the lands its maker draws: a lead either side of the middle one, which runs on under the body into the tab's land
  { name: 'SOT-89', also: ['SC-62', 'TO-243'], pins: 3, polarised: false, source: DIODES_INC('SOT89', '2026-01-16'),
    layout: { pads: [
      { name: '1', x: -1.45, y: 1.5, w: 1.63, h: 0.58, shape: 'rect' }, { name: '3', x: -1.45, y: -1.5, w: 1.63, h: 0.58, shape: 'rect' },
      { name: '2', x: -0.75, y: 0, w: 3.03, h: 0.76, shape: 'rect' }, { name: '2', x: 1.515, y: 0, w: 1.5, h: 1.933, shape: 'rect' },
    ], body: { x: 0.25, y: 0, w: 2.5, h: 4.5 }, height: 1.6, excess: 0.25, family: 'DPAK', pieces: { term: R(0.90, 1.20), leadW: R(0.42, 0.54), tabW: 1.73 } } },
  // ICs
  so('SOIC-8', ['SO-8', 'SO8'], 8, 1.27, { length: R(4.8, 5.0), ...SO_N }, NEXPERIA('SOT96-1', 'SO8, MS-012', '15 September 2026')),
  so('SOIC-14', ['SO-14', 'SO14'], 14, 1.27, { length: R(8.55, 8.75), ...SO_N }, NEXPERIA('SOT108-1', 'SO14, MS-012', '7 November 2023')),
  so('SOIC-16', ['SO-16', 'SO16'], 16, 1.27, { length: R(9.8, 10.0), ...SO_N }, NEXPERIA('SOT109-1', 'SO16, MS-012', '7 November 2023')),
  so('SOIC-16W', ['SO-16W'], 16, 1.27, { length: R(10.1, 10.5), ...SO_W }, NEXPERIA('SOT162-1', 'SO16 of 7.5 mm body, MS-013', '30 January 2017')),
  so('SOIC-20W', ['SO-20', 'SO20'], 20, 1.27, { length: R(12.6, 13.0), ...SO_W }, NEXPERIA('SOT163-1', 'SO20, MS-013', '15 November 2024')),
  so('SOIC-24W', ['SO-24', 'SO24'], 24, 1.27, { length: R(15.2, 15.6), ...SO_W }, NEXPERIA('SOT137-1', 'SO24, MS-013', '21 June 2022')),
  so('SOIC-28W', ['SO-28', 'SO28'], 28, 1.27, { length: R(17.7, 18.1), width: R(7.4, 7.6), over: R(10.0, 10.65), foot: R(0.4, 1.27), lead: R(0.33, 0.51), height: 2.65 }, 'Renesas, package outline drawing M28.3 (SOIC, MS-013 AE), Rev. 1, 1/13'),
  so('TSSOP-8', [], 8, 0.65, { length: R(2.9, 3.1), ...TSSOP, over: R(6.3, 6.5), height: 1.1 }, NEXPERIA('SOT530-1', 'TSSOP8 of 4.4 mm body, MO-153', '3 June 2022')),
  so('TSSOP-14', [], 14, 0.65, { length: R(4.9, 5.1), ...TSSOP }, NEXPERIA('SOT402-1', 'TSSOP14, MO-153', '7 November 2023')),
  so('TSSOP-16', [], 16, 0.65, { length: R(4.9, 5.1), ...TSSOP }, NEXPERIA('SOT403-1', 'TSSOP16, MO-153', '8 November 2023')),
  so('TSSOP-20', [], 20, 0.65, { length: R(6.4, 6.6), ...TSSOP }, NEXPERIA('SOT360-1', 'TSSOP20, MO-153', '15 November 2024')),
  so('TSSOP-24', [], 24, 0.65, { length: R(7.7, 7.9), ...TSSOP }, NEXPERIA('SOT355-1', 'TSSOP24, MO-153', '15 November 2024')),
  so('TSSOP-28', [], 28, 0.65, { length: R(9.6, 9.8), ...TSSOP }, 'Renesas, package outline drawing M28.173 (TSSOP, MO-153), Rev. 1, 5/10'),
  so('MSOP-8', [], 8, 0.65, { length: R(2.9, 3.1), width: R(2.9, 3.1), over: R(4.7, 5.1), foot: R(0.4, 0.7), lead: R(0.25, 0.45), height: 1.1 }, NEXPERIA('SOT505-1', 'its TSSOP8 of 3 mm body', '30 January 2017')),
  so('MSOP-10', [], 10, 0.5, { length: R(2.9, 3.1), width: R(2.9, 3.1), over: R(4.8, 5.0), foot: R(0.4, 0.7), lead: R(0.15, 0.30), height: 1.1 }, NEXPERIA('SOT552-1', 'its TSSOP10 of 3 mm body', '19 March 2025')),
  so('SSOP-16', [], 16, 0.65, { length: R(6.0, 6.4), ...SSOP }, NEXPERIA('SOT338-1', 'SSOP16, MO-150', '20 June 2022')),
  so('SSOP-20', [], 20, 0.65, { length: R(7.0, 7.4), ...SSOP }, NEXPERIA('SOT339-1', 'SSOP20, MO-150', '18 October 2018')),
  so('SSOP-24', [], 24, 0.65, { length: R(8.0, 8.4), ...SSOP }, NEXPERIA('SOT340-1', 'SSOP24, MO-150', '12 June 2017')),
  so('SSOP-28', [], 28, 0.65, { length: R(9.9, 10.5), width: R(5.0, 5.6), over: R(7.6, 7.9), foot: R(0.55, 0.95), lead: R(0.22, 0.38), height: 2.0 }, 'Renesas, package outline drawing M28.209 (SSOP, MO-150 AH), Rev. 2, 6/05'),
  qfp('TQFP-32', [], 32, 0.8, { body: R(6.9, 7.1), over: R(8.9, 9.1), foot: R(0.45, 0.75), lead: R(0.30, 0.45), height: 1.2 }, 'Renesas, package outline drawing Q32.7x7 (TQFP, MS-026 ABA), Rev. 0, 10/06'),
  qfp('LQFP-48', [], 48, 0.5, { body: R(7.0, 7.0), over: R(9.0, 9.0), foot: R(0.45, 0.75), lead: R(0.17, 0.27), height: 1.6 }, 'Renesas, package outline drawing Q48.7x7A (LQFP, MS-026 BBC), Rev. 4, 7/11'),
  qfp('LQFP-64', [], 64, 0.5, { body: R(10.0, 10.0), over: R(12.0, 12.0), foot: R(0.45, 0.75), lead: R(0.17, 0.27), height: 1.6 }, 'Renesas, package outline drawing Q64.10x10A (LQFP, MS-026 ACD), Rev. 3, 10/11'),
  qfp('LQFP-100', [], 100, 0.5, { body: R(14.0, 14.0), over: R(16.0, 16.0), foot: R(0.45, 0.75), lead: R(0.17, 0.27), height: 1.6 }, 'Analog Devices, package outline ST-100-1 (LQFP, MS-026 BED)'),
  qfn('QFN-16', ['QFN-16 3x3'], 16, 0.5, { body: R(2.9, 3.1), ...MO220, pad: 1.6 }, 'NXP, package information SOT758-1 (HVQFN16, MO-220), 29 September 2025'),
  qfn('QFN-24', ['QFN-24 4x4'], 24, 0.5, { body: R(3.9, 4.1), ...MO220, pad: 2.6 }, 'NXP, package information SOT616-3 (HVQFN24, MO-220), 4 March 2016'),
  qfn('QFN-32', ['QFN-32 5x5'], 32, 0.5, { body: R(4.9, 5.1), ...MO220, pad: 3.1 }, 'NXP, package information SOT617-1 (HVQFN32, MO-220), 12 July 2021'),
];

/** A shared package by its name, or by one of the names it also goes by. */
export function sharedPackage(name: string): SharedPackage | undefined {
  const k = name.trim().toUpperCase();
  return SHARED_PACKAGES.find((p) => p.name.toUpperCase() === k || p.also.some((a) => a.toUpperCase() === k));
}
