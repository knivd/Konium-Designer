/**
 * The track that has an impedance on a layer of the board's own stack (26.268): its width, and for
 * a differential pair its gap too, found by the field solver (stackImpedance.ts reads the layer's
 * cross-section the same way). The Smart Router asks for it for the classes and pairs its plan
 * gives an impedance.
 *
 * A single track: the width that gives the impedance, if it lies between the narrowest the board
 * allows and the widest worth routing. A pair: the width at the gap asked for; where that width is
 * out of those limits the width is held at the limit and the gap is moved instead (closer lowers
 * the impedance, wider apart raises it). Where neither gives it, the line asked for in the first
 * place stands, with the impedance it does have and the width that would be needed.
 */
import type { LayerId } from '../model/layers';
import type { StackLayer } from '../model/pcbStack';
import { layerSetup } from './delay';
import { solveLine } from './field2d';

/** As stackImpedance.ts: half the solver's usual grid, the answers within a part in a few hundred. */
const DETAIL = 4;
/** An impedance this near the one asked for is it. */
const NEAR = 0.02;

export interface LineAsk {
  /** The impedance: a single track's, or a pair's differential one (`gap` > 0). */
  ohms: number;
  /** The line as it is without an impedance to meet, board units; `gap` 0: a single track. */
  width: number; gap: number;
  /** The limits it is looked for in. */
  minWidth: number; maxWidth: number; minGap: number; maxGap: number;
}
export interface LineOnLayer {
  layer: LayerId;
  width: number; gap: number;
  /** The impedance of that line there; `met`: it is the one asked for. */
  ohms: number; met: boolean;
  /** Not met: the width that would give it (at the gap asked for), 0 where none was found. */
  needs: number;
}

const kept = new Map<string, Omit<LineOnLayer, 'layer'>>();

/** Where a rising or falling function of x reaches 0 between lo and hi (they stand on either side of it): a few secant steps held inside the bracket. */
function meet(f: (x: number) => number, lo: number, hi: number, flo: number, fhi: number, close: number): number {
  let x = lo;
  for (let k = 0; k < 24; k++) {
    // (in the logarithm: an impedance runs nearly straight against it)
    const a = Math.log(lo), b = Math.log(hi);
    let t = flo / (flo - fhi);
    if (k % 3 === 2) t = 0.5;
    x = Math.exp(a + (b - a) * Math.min(0.95, Math.max(0.05, t)));
    const y = f(x);
    if (Math.abs(y) < close || hi / lo < 1.002) return x;
    if ((y > 0) === (flo > 0)) { lo = x; flo = y; } else { hi = x; fhi = y; }
  }
  return x;
}

/** The line for an impedance on one signal layer; null where the stack does not say what the layer's cross-section is. */
export function lineOnLayer(rows: StackLayer[], layer: LayerId, a: LineAsk): LineOnLayer | null {
  const probe = layerSetup(rows, layer, a.width, a.gap > 0 ? a.gap : undefined);
  if (!probe || !(a.ohms > 0)) return null;
  const key = JSON.stringify([probe, a]);
  let r = kept.get(key);
  if (!r) { r = find(rows, layer, a); if (kept.size > 400) kept.clear(); kept.set(key, r); }
  return { layer, ...r };
}

/** Whether the answer is there already (it is found at once), or has to be worked out (a second or two). */
export const lineKnown = (rows: StackLayer[], layer: LayerId, a: LineAsk): boolean => {
  const probe = layerSetup(rows, layer, a.width, a.gap > 0 ? a.gap : undefined);
  return !probe || !(a.ohms > 0) || kept.has(JSON.stringify([probe, a]));
};

function find(rows: StackLayer[], layer: LayerId, a: LineAsk): Omit<LineOnLayer, 'layer'> {
  const pair = a.gap > 0, seen = new Map<string, number>();
  const z = (w: number, g: number): number => {
    const k = `${Math.round(w)} ${Math.round(g)}`, had = seen.get(k); if (had !== undefined) return had;
    let v = NaN;
    try { const s = layerSetup(rows, layer, Math.round(w), pair ? Math.round(g) : undefined), q = s && solveLine(s, DETAIL); v = q ? (pair ? q.pair?.differential ?? NaN : q.z0) : NaN; } catch { v = NaN; }
    seen.set(k, v); return v;
  };
  const near = a.ohms * 0.004, ok = (w: number, g: number) => Math.abs(z(w, g) - a.ohms) <= a.ohms * NEAR;
  const lo = Math.min(a.minWidth, a.width), hi = Math.max(a.maxWidth, a.width);
  const done = (w: number, g: number) => ({ width: Math.round(w), gap: Math.round(g), ohms: z(w, g), met: ok(w, g), needs: 0 });
  const own = done(a.width, a.gap);
  if (!Number.isFinite(own.ohms) || own.met) return own;
  // The width at the gap asked for: narrower is higher
  const zlo = z(lo, a.gap) - a.ohms, zhi = z(hi, a.gap) - a.ohms;
  if (!Number.isFinite(zlo) || !Number.isFinite(zhi)) return own;
  if (zlo >= 0 && zhi <= 0) return done(meet((w) => z(w, a.gap) - a.ohms, lo, hi, zlo, zhi, near), a.gap);
  if (pair) {
    // Too high even at the widest: closer together. Too low even at the narrowest: further apart
    const w = zhi > 0 ? hi : lo, g = zhi > 0 ? Math.min(a.minGap, a.gap) : Math.max(a.maxGap, a.gap);
    const at = z(w, g) - a.ohms, from = z(w, a.gap) - a.ohms;
    if (Number.isFinite(at) && (at > 0) !== (from > 0)) return done(w, meet((x) => z(w, x) - a.ohms, Math.min(g, a.gap), Math.max(g, a.gap), g < a.gap ? at : from, g < a.gap ? from : at, near));
  }
  // Out of reach: the width that would do it, for the words that say so
  const far = zhi > 0 ? hi * 8 : lo / 6, zf = z(far, a.gap) - a.ohms;
  const needs = Number.isFinite(zf) && (zf > 0) !== ((zhi > 0 ? zhi : zlo) > 0)
    ? Math.round(zhi > 0 ? meet((w) => z(w, a.gap) - a.ohms, hi, far, zhi, zf, near) : meet((w) => z(w, a.gap) - a.ohms, far, lo, zf, zlo, near)) : 0;
  return { ...own, needs };
}
