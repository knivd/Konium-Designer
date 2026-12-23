/**
 * A P-CAD design as its files have it, in the binary form or in ASCII. Lengths are in hundredths of a
 * micrometre (2540 to a thousandth of an inch), Y up, angles in degrees anticlockwise.
 */
export interface Pt { x: number; y: number }
export const MIL = 2540;

/** Where a text's point is on it: 0 left, 1 centre, 2 right; and 0 at its foot, 4 in its middle, 8 at its top. */
export const JUSTIFY: Record<string, number> = { lowerleft: 0, lowercenter: 1, lowerright: 2, left: 4, center: 5, right: 6, upperleft: 8, uppercenter: 9, upperright: 10 };
export interface PcText { at: Pt; text: string; turn: number; flip: boolean; just: number; style: string; shown: boolean }
export interface PcAttr extends PcText { name: string }
export interface PcTextStyle { height: number; pen: number; /** A letter's, where it has one of its own. */ width?: number; /** The True Type font it is shown in, where it is. */ font?: { face: string; height: number; bold: boolean; italic: boolean } }
export type PcShape =
  | { kind: 'line'; a: Pt; b: Pt; width: number; dash: number }
  | { kind: 'poly'; pts: Pt[]; holes?: Pt[][]; /** The pen its edge is drawn with, half of it outside. */ pen?: number }
  | { kind: 'arc'; at: Pt; r: number; start: number; sweep: number; width: number }
  | { kind: 'text'; text: PcText }
  | { kind: 'field'; text: PcText }
  | { kind: 'ieee'; what: string; at: Pt; size: number; turn: number };
/** A symbol's pin: `at` is where it leaves the body; it joins a wire `length` further along its turn. */
export interface PcPin { num: number; at: Pt; length: number; turn: number; flip: boolean; /** none, Dot, PolarityIn, PolarityOut */ edge: number; /** none, Clock */ clock: boolean; showNumber: boolean; showName: boolean; number: string; name: string; /** Its number's lettering. */ style: string; net: string; /** What the symbol calls it, for a part whose kind does not say. */ own?: string; ownName?: string }
export interface PcSymbolDef { pins: PcPin[]; shapes: PcShape[] }
/** A part's symbol on a sheet: turned, then turned over from left to right where it is. */
export interface PcSymbol { name: string; ref: string; part: number; at: Pt; turn: number; flip: boolean; attrs: PcAttr[]; /** Its own pins and drawing, where the file has them for each symbol: on the sheet, as they lie. */ own?: PcSymbolDef; /** Each pin's net, by the pin's number in the symbol. */ nets?: Map<number, string>; /** Pins that are numbered or named otherwise on this one than its kind of part has them. */ over?: Map<number, { number?: string; name?: string }> }
export interface PcSheet {
  name: string; shapes: PcShape[]; symbols: PcSymbol[]; junctions: Pt[];
  wires: { a: Pt; b: Pt; bus: boolean; net: string; width: number; label?: PcText }[];
  /** `type`: 1 to 24, the odd ones with their pin upright: a rectangle, pointed left, right, both ways, the same four of two pins; between two lines, no outline; the same two of two pins. */
  ports: { at: Pt; net: string; type: number; turn: number; flip: boolean }[];
  /** From a wire's end to its bus. */ entries: { a: Pt; b: Pt }[];
  /** Other sheets as boxes on this one, with the places their nets come in. */ blocks?: { a: Pt; b: Pt; sheet: string; name: string; /** Where its name stands, where it is not over it. */ label?: PcText; pins: { at: Pt; net: string }[] }[];
}
export interface PcCompPin { des: string; name: string; part: number; sym: number; type: number }
/** A kind of part. */
export interface PcComp { name: string; prefix: string; kind: 'normal' | 'power' | 'connector'; parts: number; pins: PcCompPin[]; symbols: { part: number; name: string }[]; pattern: string; /** Its pattern's pads, in order: the pin each is. */ pads: string[]; attrs: PcAttr[] }
export interface PcInst { ref: string; comp: string; value: string; pattern: string; attrs: PcAttr[] }
/** The program a design is from, where it is not P-CAD: its name, and what its own names for nets look like. */
export interface PcTool { name: string; key: string; auto: RegExp; /** The points of a font here (capitals of 5 mil each) for its own letters, of a height and a width in mils. */ points: (h: number, w: number) => number; /** Whether ~ draws a bar in any text, not in names alone. */ bars?: boolean; /** The name of a pad with none (0). */ unnamed?: string; /** On a board: a capital's height and its foot above the style's lower edge, as parts of the style's height. */ caps: number; foot: number }
export const PCAD: PcTool = { name: 'P-CAD', key: 'pcad', auto: /^NET\d{3,}$/i, points: (h) => (h / 5) * 0.76, caps: 0.66, foot: 0.19 };
export interface PcDesign {
  tool?: PcTool;
  kind: 'sch' | 'pcb' | 'lib'; program: string; styles: Map<string, PcTextStyle>; comps: Map<string, PcComp>; insts: Map<string, PcInst>;
  symbols: Map<string, PcSymbolDef>; sheets: PcSheet[]; size: { w: number; h: number }; /** The design's particulars (title, author and so on), by their names in small letters. */ fields: Map<string, string>; nets: { name: string; pins: string[] }[]; /** What was not understood, by what it is. */ skipped: Map<string, number>;
}
/** Pin types by number: unknown, passive, input, output, both ways, open high, open low, passive high, passive low, three state, power → this program's. */
export const PIN_TYPES = [4, 4, 0, 2, 1, 6, 3, 4, 4, 5, 7];

/** The Windows page a file's words are in: Cyrillic where runs of three such letters stand in it, else Western. */
export function pageOf(d: Uint8Array): string {
  let run = 0, many = 0;
  for (let i = 0; i < d.length && many < 3; i++) if (d[i]! >= 0xc0) { if (++run === 3) many++; } else run = 0;
  return many ? 'windows-1251' : 'windows-1252';
}
/** A shape with holes as one ring: each hole joined to it by a cut of no width. */
export function withHoles(outer: Pt[], holes: Pt[][]): Pt[] {
  let ring = outer;
  for (const h of [...holes].sort((p, q) => Math.max(...q.map((v) => v.x)) - Math.max(...p.map((v) => v.x)))) {
    // From the hole's rightmost corner to the right, to the nearest edge met there
    let k = 0;
    h.forEach((p, i) => { if (p.x > h[k]!.x) k = i; });
    const m = h[k]!;
    let best = Infinity, at = -1;
    ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length]!; if (p.y > m.y === q.y > m.y) return; const x = p.x + ((q.x - p.x) * (m.y - p.y)) / (q.y - p.y); if (x >= m.x && x < best) { best = x; at = i; } });
    if (at < 0) continue;
    const j = { x: Math.round(best), y: m.y };
    ring = [...ring.slice(0, at + 1), j, ...h.slice(k), ...h.slice(0, k + 1), j, ...ring.slice(at + 1)];
  }
  return ring;
}
/** A bar over what stands between two ~, or after one up to the end. */
export function barred(s: string): string {
  if (!s.includes('~')) return s;
  let on = false, out = '';
  for (const c of s) { if (c === '~') on = !on; else out += on ? `${c}\\` : c; }
  return out;
}
