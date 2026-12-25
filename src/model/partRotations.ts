/**
 * The turn a placement file gives a part, from the zero its footprint was drawn at to the zero the
 * assembly house counts from.
 *
 * A part's rotation says how far it is turned from its zero, and every library draws a part's zero
 * its own way. Two standards say where pin 1 lies at zero: the upper left (IPC-7351, 2005) or the
 * lower left (IEC 61188-7), turning anticlockwise
 * (eurocircuits.com/technical-guidelines/pcb-assembly-guidelines/defining-pin-1-zero-point-rotation).
 * JLCPCB's zero is the part as it lies in its tape, turning anticlockwise
 * (jlcpcb.com/help/article/pcb-assembly-faqs-part-2, jlcpcb.com/help/article/pick-place-file-for-pcb-assembly);
 * it publishes no table of it, and shows the parts placed before the order is paid. The zero belongs to
 * the part ordered, by its number there, so two parts in one package can differ: what is known by package
 * is known for most, and the preview is the proof. What public lists of corrections, made by people who
 * order there, say alike is given here by where pin 1 is: ICs in two or four rows of gull-wing leads with
 * pin 1 at the lower left; transistor outlines with pins 1 to 3 on the right; polarised capacitors with
 * the plus on the right. (Of SOT-23 with three pins one list says 180 degrees and another a quarter turn;
 * footprints fitted onto two such parts gave 180.) Diodes and LEDs whose pads say which is the cathode
 * have it on the left. For any other, SOT-23 with five and six pins among them, where one part was found
 * one way and the lists say another, nothing is turned, and it is said.
 *
 * Where a footprint's zero is comes from its pads, not from its name: the side pin 1 is on, and
 * which way the numbers run. What is known of a package's kind comes from its pads and its name.
 */
import { L } from './layers';
import type { PcbDocument, PcbPad } from './pcb';

export type ZeroId = 'board' | 'upper' | 'lower' | 'tape';
export interface Zero { id: ZeroId; label: string; note: string }
export const ZEROS: Zero[] = [
  { id: 'board', label: 'As the footprint is drawn', note: 'Each part\'s rotation as it is on the board, from the zero of its own footprint.' },
  { id: 'upper', label: 'Pin 1 upper left (IPC-7351)', note: 'From pin 1 at the upper left, two-pin parts with pin 1 on the left.' },
  { id: 'lower', label: 'Pin 1 lower left (IEC 61188-7)', note: 'From pin 1 at the lower left, two-pin parts with pin 1 on the left.' },
  { id: 'tape', label: 'As in the tape (JLCPCB)', note: 'From how the part lies in its tape, as JLCPCB counts. Turned for the packages whose way in the tape is known here, which most parts in them follow; the others are left as they are and marked. JLCPCB\'s placement preview is the proof.' },
];
/** The zero a house's placement file is made for, unless the board says otherwise. */
export const houseZero = (house: string): ZeroId => (house === 'jlcpcb' ? 'tape' : 'board');

type Quarter = 0 | 90 | 180 | 270;
/** How a footprint's pads lie: two pins; pins on the left and right (or, turned, on two sides); on four sides; anything else. */
export type PadPlan = 'two' | 'rows' | 'quad' | 'other';
export interface FootprintZero {
  plan: PadPlan; pins: number;
  /** How far it is turned from pin 1 at the upper left (two pins: on the left); null where the pads do not say. */
  turn: Quarter | null;
  /** The gap from one pin of a row to the next (board units). */
  pitch: number;
  /** What pin 1 is called on its pad. */
  first?: string;
}
interface Pt { name: string; x: number; y: number; w: number; h: number }

/** A part's pads as its footprint has them: about its place, its turn undone, a part underneath turned back over onto the top. */
export function footprintPads(doc: PcbDocument, index: number, pads?: PcbPad[]): Pt[] {
  const c = doc.components[index]!, r = (-c.rotation * Math.PI) / 180, cos = Math.cos(r), sin = Math.sin(r), flip = c.layer === L.BOTTOM ? -1 : 1;
  return (pads ?? doc.prims.filter((p): p is PcbPad => p.kind === 'pad' && p.component === index)).map((p) => {
    const dx = p.at.x - c.at.x, dy = p.at.y - c.at.y, a = (((p.rotation - c.rotation) % 180) + 180) % 180, side = p.layer === L.BOTTOM && p.top.w === 0 ? p.bot : p.top;
    const across = a > 45 && a < 135;
    return { name: p.name.trim(), x: dx * cos - dy * sin, y: flip * (dx * sin + dy * cos), w: across ? side.h : side.w, h: across ? side.w : side.h };
  });
}

/** Pin 1 of a part whose pins have no numbers: a diode's cathode, a capacitor's plus. */
const FIRST = /^(?:1|A1|K|C|CATHODE|\+|POS)$/i;
const quarter = (n: number): Quarter => ((((Math.round(n / 90) * 90) % 360) + 360) % 360) as Quarter;

/** Where a footprint's zero is, from its pads alone. */
export function footprintZero(all: Pt[]): FootprintZero {
  const named = all.filter((p) => p.name !== '');
  const none = (plan: PadPlan, pins: number): FootprintZero => ({ plan, pins, turn: null, pitch: 0 });
  if (!named.length) return none('other', 0);
  const pins = new Set(named.map((p) => p.name)).size;
  const x0 = Math.min(...named.map((p) => p.x)), x1 = Math.max(...named.map((p) => p.x)), y0 = Math.min(...named.map((p) => p.y)), y1 = Math.max(...named.map((p) => p.y));
  const w = x1 - x0, h = y1 - y0, mid = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, span = Math.max(w, h);
  if (!span) return none('other', pins);
  const first = named.find((p) => p.name === '1') ?? named.find((p) => FIRST.test(p.name));
  if (pins === 2 && named.length === 2) {
    if (!first) return none('two', 2);
    const o = named.find((p) => p !== first)!;
    // (pin 1 on the left is its zero)
    return { plan: 'two', pins, turn: quarter((Math.atan2(first.y - o.y, first.x - o.x) * 180) / Math.PI - 180), pitch: span, first: first.name };
  }
  // A grid of balls: A1's corner
  if (first && /^A1$/i.test(first.name) && named.some((p) => /^B\d+$/i.test(p.name))) {
    const corner = first.x < mid.x ? (first.y > mid.y ? 0 : 90) : first.y < mid.y ? 180 : 270;
    return { plan: 'other', pins, turn: corner, pitch: 0 };
  }
  // (one row, a connector: nothing says which way is its zero)
  if (w <= 0.05 * span || h <= 0.05 * span) return none('other', pins);
  // The pads round the edge: a pad in the middle (to take the heat out) belongs to no side
  const near = 0.12 * span, on = (p: Pt) => ({ L: p.x - x0 < near, R: x1 - p.x < near, B: p.y - y0 < near, T: y1 - p.y < near });
  const rim = named.filter((p) => { const s = on(p); return s.L || s.R || s.B || s.T; }), inner = named.filter((p) => !rim.includes(p));
  if (inner.some((p) => Math.hypot(p.x - mid.x, p.y - mid.y) > 0.3 * span)) return none('other', pins);
  const upright = rim.every((p) => { const s = on(p); return s.L || s.R; }) && w > near, level = rim.every((p) => { const s = on(p); return s.T || s.B; }) && h > near;
  let plan: PadPlan = 'quad', sides: 'upright' | 'level' | 'both' = 'both';
  if (upright && level) {
    // Four corners: the leads point away from their row, or the row is the closer pair
    const long = rim.filter((p) => p.w > p.h * 1.15).length, tall = rim.filter((p) => p.h > p.w * 1.15).length;
    plan = 'rows'; sides = long > tall ? 'upright' : tall > long ? 'level' : h < w ? 'upright' : 'level';
  } else if (upright) { plan = 'rows'; sides = 'upright'; } else if (level) { plan = 'rows'; sides = 'level'; }
  const two = named.find((p) => p.name === '2' && p !== first);
  if (!first || !two || pins < 3) return none(plan, pins);
  const s1 = on(first), s2 = on(two);
  // Pin 1's side, and that pin 2 comes after it going round anticlockwise (it is on the same side, or round the corner)
  const side = sides === 'upright' ? (s1.L ? 'L' : 'R') : sides === 'level' ? (s1.B ? 'B' : 'T') : (['L', 'B', 'R', 'T'] as const).find((q) => s1[q] && s2[q]);
  const pitch = Math.hypot(two.x - first.x, two.y - first.y);
  if (!side) return { ...none(plan, pins), pitch };
  const ahead = side === 'L' ? first.y - two.y : side === 'B' ? two.x - first.x : side === 'R' ? two.y - first.y : first.x - two.x;
  // (one row alone, a connector, says nothing of a zero)
  const rows = new Set(rim.flatMap((p) => (['L', 'B', 'R', 'T'] as const).filter((q) => on(p)[q] && (sides === 'both' || (sides === 'upright' ? 'LR' : 'BT').includes(q))))).size;
  if (rows < 2 || ahead <= 0) return { ...none(plan, pins), pitch };
  return { plan, pins, turn: ({ L: 0, B: 90, R: 180, T: 270 } as const)[side], pitch };
}

/** What a package's way in its tape is known to be here: how far JLCPCB's zero is turned from pin 1 at the upper left (two pins: on the left), and what the package was taken for; null: not known. */
export function tapeZero(z: FootprintZero, name: string, designator: string): { zero: Quarter; as: string } | null {
  const n = name.toUpperCase();
  // (leads under the body come in their tapes one way from one maker and another from the next)
  if (/[QDUWVX]FN|SON|LGA|BGA|MODULE|USB|CONN|HDR|HEADER/.test(n)) return null;
  if (z.plan === 'two') {
    if (/^(R|L|FB|F)\d*$/i.test(designator)) return { zero: 0, as: 'a part with no way round' };
    if (/^C\d*$/i.test(designator)) {
      // (CAPMP and CAPAE: IPC-7351's own names of moulded and can capacitors that have a plus)
      if (/^CP|CAPMP|CAPAE|TANT|ELEC|ELCO|POLAR|EIA[-_]?(?:3216|3528|6032|7343|7360)|3216-1[08]|3528-|6032-|7343-|CASE[-_ ]?[A-E]\b/.test(n)) return { zero: 180, as: 'a polarised capacitor' };
      // (a chip by its size; any other name does not say whether the capacitor has a plus)
      return /CAPC|(?<!\d)(?:01005|0201|0402|0603|0805|1005|1608|2012|3225|4532|5750|1206|1210|1808|1812|1825|2010|2220|2225|2512)(?!\d)/.test(n) ? { zero: 0, as: 'a part with no way round' } : null;
    }
    return /^(?:K|C|CATHODE)$/i.test(z.first ?? '') ? { zero: 0, as: 'a diode, its cathode first' } : null;
  }
  if (z.turn === null) return null;
  if (z.pins > 3 && /(?<!T)SOT-?(?:23|25|26|28)(?!\d)|SOT95P/.test(n)) return null;
  if (/SOT-?(?:23|223|89|143|353|363)(?!\d)|SC-?(?:70|74|88)(?!\d)|SOT230P/.test(n) && !/TSOP/.test(n) || (z.plan === 'rows' && z.pins === 3)) return { zero: 180, as: 'a transistor outline' };
  if (z.plan === 'quad' && z.pins >= 20) return { zero: 90, as: 'an IC, leads on 4 sides' };
  // (two rows: not the small packages at 0.5 mm, of which one list says one thing and one another)
  if (z.plan === 'rows' && z.pins >= 8 && z.pins !== 18 && !(z.pins === 8 && z.pitch < 10_000 * 24)) return { zero: 90, as: 'an IC, leads on 2 sides' };
  return null;
}

/** What a board says of a house's zero: which it is, and the turns given by hand to footprints (by name, in degrees anticlockwise). */
export interface HouseRotations { zero: ZeroId; turns: Record<string, number> }
const KEY = 'KONIUMROTATIONS';
export function boardRotations(doc: PcbDocument, house: string): HouseRotations {
  const none: HouseRotations = { zero: houseZero(house), turns: {} };
  let all: unknown;
  try { all = JSON.parse(doc.board.bag?.get(KEY) ?? 'null'); } catch { return none; }
  const h = all && typeof all === 'object' ? (all as Record<string, unknown>)[house] : null;
  if (!h || typeof h !== 'object') return none;
  const { zero, turns } = h as { zero?: unknown; turns?: unknown };
  const out: HouseRotations = { zero: ZEROS.some((z) => z.id === zero) ? (zero as ZeroId) : none.zero, turns: {} };
  if (turns && typeof turns === 'object') for (const [k, v] of Object.entries(turns)) if (typeof v === 'number' && Number.isFinite(v)) out.turns[k] = ((v % 360) + 360) % 360;
  return out;
}
/** The board's record with a house's rotations in it (what is as it would be anyway left out). */
export function withRotations(doc: PcbDocument, house: string, h: HouseRotations): string | null {
  let all: Record<string, unknown> = {};
  try { const v = JSON.parse(doc.board.bag?.get(KEY) ?? '{}') as unknown; if (v && typeof v === 'object') all = v as Record<string, unknown>; } catch { /* not one of ours: written anew */ }
  const plain = h.zero === houseZero(house) && !Object.keys(h.turns).length;
  if (plain) delete all[house]; else all[house] = { zero: h.zero, turns: h.turns };
  return Object.keys(all).length ? JSON.stringify(all) : null;
}
export const ROTATIONS_KEY = KEY;

export interface FootprintTurn {
  footprint: string; designators: string[];
  /** The turn given to the parts of it (degrees anticlockwise, seen from their own side). */
  turn: number;
  /** Where it comes from: set by hand, worked out, nothing to turn, or not known. */
  from: 'hand' | 'found' | 'none' | 'unknown';
  /** In words: what it was taken for, or why nothing is turned. */
  why: string;
  /** The parts of it whose way is not known. */
  ask: string[];
  pads: Pt[];
}

/** Each footprint of the board with the turn its parts take in a house's placement file. */
export function footprintTurns(doc: PcbDocument, h: HouseRotations, fitted: (designator: string) => boolean = () => true): FootprintTurn[] {
  const pads = new Map<number, PcbPad[]>(), by = new Map<string, number[]>();
  for (const p of doc.prims) if (p.kind === 'pad' && doc.components[p.component]) { const l = pads.get(p.component); if (l) l.push(p); else pads.set(p.component, [p]); }
  doc.components.forEach((c, i) => { if (c.designator && fitted(c.designator) && pads.has(i)) by.set(c.pattern, [...(by.get(c.pattern) ?? []), i]); });
  return [...by].map(([footprint, list]) => {
    const refs = list.map((i) => doc.components[i]!.designator).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    const at = footprintPads(doc, list[0]!, pads.get(list[0]!)), z = footprintZero(at);
    const base = { footprint, designators: refs, pads: at, ask: [] as string[] };
    if (Object.hasOwn(h.turns, footprint)) return { ...base, turn: h.turns[footprint]!, from: 'hand' as const, why: 'Set by hand' };
    if (h.zero === 'board') return { ...base, turn: 0, from: 'none' as const, why: 'As it is on the board' };
    const unknown = (why: string, ask = refs) => ({ ...base, turn: 0, from: 'unknown' as const, why, ask });
    let zero: Quarter, as = '';
    if (h.zero === 'tape') {
      // (by its name a footprint can be a resistor's and a diode's at once: each part of it is asked)
      const each = refs.map((d) => ({ d, t: tapeZero(z, footprint, d) })), lost = each.filter((x) => !x.t).map((x) => x.d), t = each[0]!.t;
      if (lost.length === refs.length) return unknown('Its way in the tape is not known');
      if (lost.length || each.some((x) => x.t!.zero !== t!.zero)) { const l = lost.length ? lost : refs; return unknown(`Not known for ${l.slice(0, 2).join(', ')}${l.length > 2 ? ` and ${l.length - 2} more` : ''}`, l); }
      if (t!.as === 'a part with no way round') return { ...base, turn: 0, from: 'none' as const, why: 'It has no way round' };
      zero = t!.zero; as = `Taken for ${t!.as}`;
    } else {
      if (z.turn === null) return unknown(z.plan === 'two' ? 'Neither pin says it is the first' : 'Its pads do not say where its zero is');
      zero = h.zero === 'lower' && z.plan !== 'two' ? 90 : 0; as = z.plan === 'two' ? 'Two pins' : z.plan === 'quad' ? 'Pins on four sides' : z.plan === 'rows' ? 'Pins on two sides' : 'A grid of balls';
    }
    if (z.turn === null) return unknown(z.plan === 'two' ? 'Neither pin says it is the first' : 'Its pads do not say where its zero is');
    const turn = (z.turn - zero + 360) % 360;
    return { ...base, turn, from: turn ? 'found' as const : 'none' as const, why: `${as}${turn ? '' : ', at that zero already'}` };
  }).sort((a, b) => a.footprint.localeCompare(b.footprint, 'en', { numeric: true }));
}

/**
 * Whether a house takes the rotation of a part underneath as it is seen from below, with the board
 * turned over sideways, rather than from above as the board's own angles are. JLCPCB does: three
 * programs that write its files (kicad-jlcpcb-tools, Fabrication-Toolkit, KiBot) all give it so.
 */
export const fromBelow = (house: string): boolean => house === 'jlcpcb';

/** Each part's rotation for a house's placement file, by its designator's place among the components. */
export function rotationsFor(doc: PcbDocument, turns: FootprintTurn[], house = ''): (index: number) => number {
  const by = new Map(turns.map((t) => [t.footprint, t.turn]));
  return (i) => {
    const c = doc.components[i]!, t = by.get(c.pattern) ?? 0;
    // (seen from the top, as the board's angles are, a part underneath turns the other way; from below, sideways over, the angle is what is left to half a turn)
    const r = c.layer !== L.BOTTOM ? c.rotation + t : fromBelow(house) ? 180 - c.rotation + t : c.rotation - t;
    return +(((r % 360) + 360) % 360).toFixed(2);
  };
}
