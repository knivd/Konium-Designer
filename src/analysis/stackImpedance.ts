/**
 * Impedance from the layer stack, by the field solver: what a track of a width is on each signal
 * layer, what a pair of that width at a gap is, and the width that gives an impedance asked for
 * (a single track's, or a pair's differential one at its gap). The Layer Stack Manager's
 * Impedance Calculation shows these beside its formulas; the Differential Pair Rule Wizard and
 * the Width rule take a width from them.
 *
 * The cross-section of a layer is the stack's own (analysis/delay.ts `layerSetup`): the copper's
 * thickness, the dielectrics to the copper layers either side with their constants, the solder
 * mask on an outer layer. The next copper layer on each side is taken as a plane, whatever it is
 * in the stack: a signal layer beside a signal layer has no plane, and its impedance is then
 * whatever the copper routed there makes of it.
 */
import type { LayerId } from '../model/layers';
import type { StackLayer } from '../model/pcbStack';
import { UNITS_PER_MM } from '../core/units';
import { PS_PER_UNIT, layerSetup } from './delay';
import { solveLine, widthFor, type LineSetup } from './field2d';

const METRE = 1e-3 / UNITS_PER_MM;
/** The solver's grid for these figures (as for delays: half its usual, the answers within a part in a few hundred). */
const DETAIL = 4;

export interface FiguresAsked {
  /** The track's width, board units. */
  width: number;
  /** A pair: the gap between its two tracks, edge to edge. */
  gap?: number;
  /** The impedance to find a single track's width for; a pair's differential impedance to find its width for (at `gap`). */
  ohms?: number;
  ohmsPair?: number;
}

export interface LayerFigures {
  layer: LayerId; name: string; kind: 'microstrip' | 'stripline';
  /** A single track of the width: its impedance (Ω) and its delay (ps a board unit). */
  z0: number; delay: number;
  /** A pair of the width at the gap: its differential impedance (Ω). */
  zdiff?: number;
  /** The width (board units) for the impedance asked: of a single track, and of the pair at the gap. NaN: none between a tenth and ten times the width given. */
  widthFor?: number; widthForPair?: number;
}

/** The stack's signal layers, top to bottom. */
export const signalRows = (rows: StackLayer[]): StackLayer[] => rows.filter((r) => r.kind === 'signal' && r.layer !== null);

/** The width that gives an impedance, in board units (NaN when the solver finds none). */
function findWidth(s: LineSetup, ohms: number): number {
  try { const w = widthFor(s, ohms, DETAIL); return Number.isFinite(w) && w > 0 ? Math.round(w / METRE) : NaN; } catch { return NaN; }
}

/**
 * One layer's figures. A single solution takes about a tenth of a second and a width that is
 * searched for a second or more, so a caller that shows them works layer by layer; layers with
 * the same cross-section (the two outer layers of a symmetric stack) are solved once (`kept`).
 */
export function layerFigures(rows: StackLayer[], row: StackLayer, a: FiguresAsked, kept: Map<string, Omit<LayerFigures, 'layer' | 'name'>> = new Map()): LayerFigures | null {
  const layer = row.layer;
  if (layer === null) return null;
  const single = layerSetup(rows, layer, a.width);
  if (!single) return null;
  const key = JSON.stringify([single, a.gap ?? 0, a.ohms ?? 0, a.ohmsPair ?? 0]);
  let f = kept.get(key);
  if (!f) {
    const one = solveLine(single, DETAIL);
    f = { kind: single.kind === 'stripline' ? 'stripline' : 'microstrip', z0: one.z0, delay: PS_PER_UNIT * Math.sqrt(Math.max(1, one.eff)) };
    const pair = a.gap && a.gap > 0 ? layerSetup(rows, layer, a.width, a.gap) : null;
    if (pair) f.zdiff = solveLine(pair, DETAIL).pair?.differential;
    if (a.ohms && a.ohms > 0) f.widthFor = findWidth(single, a.ohms);
    if (pair && a.ohmsPair && a.ohmsPair > 0) f.widthForPair = findWidth(pair, a.ohmsPair);
    kept.set(key, f);
  }
  return { layer, name: row.name, ...f };
}
