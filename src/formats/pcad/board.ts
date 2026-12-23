/** A P-CAD board, as both of its readers give it. Lengths are in hundredths of a micrometre, Y up. */
import type { PcAttr, PcShape, PcTextStyle, PcTool, Pt } from './model';

/** The copper of a pad or via in a layer: its kind by P-CAD's name in small letters. */
export interface PbShape { kind: string; w: number; h: number; pts?: Pt[]; /** A rounded rectangle's corners, in hundredths of half its shorter side (50 unless said). */ corner?: number }
export interface PbStyle {
  hole: number; plated: boolean; off: Pt; /** A slot's whole length, and its turn from the pad's. */ slot?: { length: number; turn: number }; /** Its own swell, where it does not take the board's. */ swell?: number; start: number; end: number;
  /** By a layer's number; for the other layers by what they are. */ at: Map<number, PbShape>; by: { signal?: PbShape; plane?: PbShape; nonsignal?: PbShape };
}
export interface PbLayer { n: number; name: string; type: 'signal' | 'plane' | 'nonsignal'; net?: string }
export interface PbItem { layer: number; net: string; what: PcShape }
export interface PbPad { /** Its place among its pattern's pads, from 1. */ num?: number; des: string; style: string; at: Pt; turn: number; flip: boolean; net: string }
export interface PbVia { style: string; at: Pt; net: string }
/** A part, all of it as it lies on the board; `turn` before it was turned over. */
export interface PbPart { ref: string; type: string; value: string; pattern: string; at: Pt; turn: number; flip: boolean; pads: PbPad[]; vias: PbVia[]; items: PbItem[]; keepouts: PbKeepout[]; attrs: (PcAttr & { layer: number })[] }
/** A copper pour, or a piece of a plane. */
export interface PbPour { layer: number; net: string; pts: Pt[]; plane: boolean; /** The pen it is drawn with, and how far it keeps from what is not on its net (none: the rules'). */ width: number; backoff?: number; /** How it joins pads: a spoke's width, or solid. */ spoke?: number; hatch?: boolean; name?: string; /** Other distances from pads, vias and the board's edge. */ backoffs?: { pad?: number; via?: number; edge?: number }; /** Vias are joined solidly whatever pads are. */ viaSolid?: boolean; /** The copper it is poured with in the file, where that is taken as it is; none: not poured there. */ copper?: PcShape[] }
/** `bars`: what may not be in it, where not everything: 1 vias, 2 tracks, 4 copper, 8 and 16 pads. */
export interface PbKeepout { layer: number; pts: Pt[]; bars?: number }
export interface PbBoard {
  tool?: PcTool;
  program: string; styles: Map<string, PcTextStyle>; layers: PbLayer[]; padStyles: Map<string, PbStyle>; viaStyles: Map<string, PbStyle>;
  parts: PbPart[]; pads: PbPad[]; vias: PbVia[]; items: PbItem[]; pours: PbPour[]; cutouts: { layer: number; pts: Pt[] }[]; keepouts: PbKeepout[];
  /** The board's edge, where the file has it as one shape. */ edge: PcShape[];
  nets: { name: string; pins: string[] }[]; classes: { name: string; nets: string[]; attrs: Map<string, number> }[]; /** Distances between the nets of two classes. */ between?: { one: string; two: string; gap: number }[];
  swell: { mask: number; paste: number; plane: number }; /** Clearances by their names in small letters. */ gaps: Map<string, number>;
  fields: Map<string, string>; skipped: Map<string, number>;
}
export const newBoard = (program: string): PbBoard => ({ program, styles: new Map(), layers: [], padStyles: new Map(), viaStyles: new Map(), parts: [], pads: [], vias: [], items: [], pours: [], cutouts: [], keepouts: [], edge: [], nets: [], classes: [], swell: { mask: 19_050, paste: 0, plane: 25_400 }, gaps: new Map(), fields: new Map(), skipped: new Map() });

/** The layers every board has, by their numbers. */
export const PB = { TOP: 1, BOTTOM: 2, BOARD: 3, TOP_MASK: 4, BOT_MASK: 5, TOP_SILK: 6, BOT_SILK: 7, TOP_PASTE: 8, BOT_PASTE: 9, TOP_ASSY: 10, BOT_ASSY: 11 } as const;
/** A side's layer when a part is turned over. */
export const other = (n: number): number => (n === 1 ? 2 : n === 2 ? 1 : n >= 4 && n <= 11 ? (n % 2 ? n - 1 : n + 1) : n);
/** The shapes of pads by their numbers in the binary files. */
export const PAD_KINDS = ['ellipse', 'oval', 'rect', 'rndrect', 'thrm2', 'thrm2_90', 'thrm4', 'thrm4_45', 'direct', 'noconnect', 'polygon', 'target', 'mthole'];
/** A length as an attribute says it: "0.300mm", "12.0mil". */
export function lengthOf(s: string, unit: number): number | undefined {
  const m = /^\s*([\d.]+)\s*(mil|mm|in)?/i.exec(s);
  return m ? Math.round(parseFloat(m[1]!) * ({ mil: 2540, mm: 100_000, in: 2_540_000 }[(m[2] ?? '').toLowerCase()] ?? unit)) : undefined;
}
