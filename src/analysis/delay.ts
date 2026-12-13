/**
 * How long a signal takes on the board: along a track, by the layer it runs on and its width,
 * and through a via. Length and Matched Lengths rules in delay units are checked with these,
 * and length tuning tunes to them (model/lengthTune.ts, model/tuneEdit.ts).
 *
 * Along a track: the layer's cross-section is read from the layer stack (an outer layer is a
 * track over its dielectric with the solder mask the stack has; an inner one a track between
 * the copper layers either side, each side with its own dielectric) and solved by the field
 * solver (analysis/field2d.ts) for the track's own width and copper thickness. The delay of a
 * unit of length is that of light, slowed by the root of the effective dielectric constant the
 * solver finds. A track between two dielectrics of one constant needs no solving: its wave runs
 * wholly in that dielectric. Each layer and width is solved once and kept.
 *
 * Through a via: the via is taken as a conductor through the dielectrics it passes, from the
 * layer where the net's copper comes to it to the layer where it leaves, at the speed of light
 * in each dielectric on the way. Its pads, and the part of the barrel beyond those two layers
 * (the stub), add nothing [est: a via's own capacitance and its stub slow a fast edge a little
 * more than this]. A through-hole pad that the net's tracks leave on two layers counts the same.
 *
 * The two tracks of a differential pair are timed as single tracks. Where they run coupled the
 * pair's own wave is a few percent quicker than a single track's; both nets of the pair see the
 * same, so a match within the pair is not affected.
 */
import type { Vec2 } from '../core/geom';
import { UNITS_PER_MM } from '../core/units';
import { L, isSignal, type LayerId } from '../model/layers';
import { NO_NET, type PcbDocument } from '../model/pcb';
import { readStack, type StackLayer } from '../model/pcbStack';
import { solveLine, type LineSetup } from './field2d';

/** A board unit (a ten-thousandth of a mil) in metres. */
const METRE = 1e-3 / UNITS_PER_MM;
/** Light in vacuum: picoseconds a board unit. */
export const PS_PER_UNIT = (METRE / 299_792_458) * 1e12;

/** A signal layer's surroundings in the stack, in metres: the dielectric down to the next copper and up to the next copper, the solder mask on an outer layer. */
export interface Section {
  kind: 'microstrip' | 'stripline';
  thickness: number;
  below: { h: number; er: number } | null;
  over: { h: number; er: number } | null;
  mask: { t: number; er: number } | null;
}

/** What the stack says round a copper layer. Null: the layer is not in the stack, or has no dielectric beside it. */
export function layerSection(rows: StackLayer[], layer: LayerId): Section | null {
  const at = rows.findIndex((r) => (r.kind === 'signal' || r.kind === 'plane') && r.layer === layer);
  if (at < 0) return null;
  /** The dielectric from the layer to the next copper: its height, and the constant that gives the same capacitance. */
  const between = (dir: 1 | -1) => {
    let h = 0, hOverE = 0, copper = false;
    for (let k = at + dir; k >= 0 && k < rows.length; k += dir) {
      const r = rows[k]!;
      if (r.kind === 'signal' || r.kind === 'plane') { copper = true; break; }
      if (r.kind === 'dielectric' && r.height > 0) { h += r.height; hOverE += r.height / Math.max(r.dielConst, 1); }
    }
    return copper && h > 0 ? { h: h * METRE, er: h / hOverE } : null;
  };
  const mask = (dir: 1 | -1) => { const r = rows[at + dir]; return r?.kind === 'solder' && r.height > 0 ? { t: r.height * METRE, er: Math.max(r.dielConst, 1) } : null; };
  const below = between(1), over = between(-1), t = rows[at]!.copper * METRE;
  if (!below && !over) return null;
  return { kind: below && over ? 'stripline' : 'microstrip', thickness: t > 0 ? t : 35e-6, below, over, mask: below && over ? null : below ? mask(-1) : mask(1) };
}

/** The cross-section the field solver takes, for a track of a width (board units) on a layer; with `gap`, for a pair that far apart edge to edge. */
export function layerSetup(rows: StackLayer[], layer: LayerId, width: number, gap?: number): LineSetup | null {
  const s = layerSection(rows, layer);
  if (!s || !(width > 0)) return null;
  const pair = gap !== undefined && gap > 0 ? { pair: gap * METRE } : {};
  if (s.kind === 'stripline') return { kind: 'stripline', width: width * METRE, thickness: s.thickness, h1: s.below!.h, er1: s.below!.er, h2: s.over!.h + s.thickness, er2: s.over!.er, ...pair };
  const d = (s.below ?? s.over)!;
  return { kind: 'microstrip', width: width * METRE, thickness: s.thickness, h1: d.h, er1: d.er, ...(s.mask ? { mask: { thickness: s.mask.t, er: s.mask.er } } : {}), ...pair };
}

/** Effective dielectric constants already solved, by cross-section. */
const solved = new Map<string, number>();
/** How finely the solver's grid is laid for a delay (half its usual: the effective constant moves by less than a part in a thousand). */
const DETAIL = 4;

/** The effective dielectric constant a single track sees in a cross-section. */
export function effectiveEr(s: LineSetup): number {
  // Between two dielectrics of one constant the wave runs wholly in it
  if (s.kind === 'stripline' && s.er2 !== undefined && Math.abs(s.er1 - s.er2) < 1e-6) return s.er1;
  const key = [s.kind, s.width, s.thickness, s.h1, s.er1, s.h2 ?? 0, s.er2 ?? 0, s.mask?.thickness ?? 0, s.mask?.er ?? 0].map((v) => (typeof v === 'number' ? Number(v.toPrecision(5)) : v)).join('|');
  let eff = solved.get(key);
  if (eff === undefined) {
    if (solved.size > 4000) solved.clear();
    const { pair: _pair, coplanar: _side, ...single } = s;
    eff = solveLine(single, DETAIL).eff;
    solved.set(key, eff);
  }
  return eff;
}

/** The stack as text: boards with the same stack share what has been solved for it. */
const rowsOf = (doc: PcbDocument): StackLayer[] => (doc.board.bag ? readStack(doc.board.bag, doc.board.copperStack) : []);

/**
 * A track's delay per board unit of its length, in picoseconds, by its layer and width. A layer
 * the stack does not describe is taken as an outer layer of ordinary board material (an
 * effective constant of 3).
 */
export function delayPerUnit(doc: PcbDocument): (layer: LayerId, width: number) => number {
  const rows = rowsOf(doc), mine = new Map<string, number>();
  return (layer, width) => {
    // (to a tenth of a mil: widths nearer than that are one width to the solver)
    const w = Math.max(1000, Math.round(width / 1000) * 1000), k = `${layer}:${w}`;
    let v = mine.get(k);
    if (v === undefined) {
      const s = layerSetup(rows, layer, w);
      v = PS_PER_UNIT * Math.sqrt(Math.max(1, s ? effectiveEr(s) : 3));
      mine.set(k, v);
    }
    return v;
  };
}

/** A via's delay between two copper layers, in picoseconds: through each dielectric (and each copper layer) between them at the speed of light there. */
export function viaDelay(doc: PcbDocument): (a: LayerId, b: LayerId) => number {
  const rows = rowsOf(doc);
  return (a, b) => {
    const ia = rows.findIndex((r) => r.layer === a && (r.kind === 'signal' || r.kind === 'plane')), ib = rows.findIndex((r) => r.layer === b && (r.kind === 'signal' || r.kind === 'plane'));
    if (ia < 0 || ib < 0 || ia === ib) return 0;
    let ps = 0, er = 4.2;
    for (let k = Math.min(ia, ib) + 1; k < Math.max(ia, ib); k++) {
      const r = rows[k]!;
      if (r.kind === 'dielectric' && r.height > 0) { er = Math.max(r.dielConst, 1); ps += r.height * Math.sqrt(er); }
      // (a copper layer passed on the way: its thickness, in the dielectric it lies in)
      else if ((r.kind === 'signal' || r.kind === 'plane') && r.copper > 0) ps += r.copper * Math.sqrt(er);
    }
    return ps * PS_PER_UNIT;
  };
}

/** A via's height between two copper layers, in board units: the dielectrics and the copper layers between them (0 when the stack does not say). */
export function viaHeight(doc: PcbDocument): (a: LayerId, b: LayerId) => number {
  const rows = rowsOf(doc);
  const row = (l: LayerId) => rows.findIndex((r) => r.layer === l && (r.kind === 'signal' || r.kind === 'plane'));
  return (a, b) => {
    const ia = row(a), ib = row(b);
    if (ia < 0 || ib < 0 || ia === ib) return 0;
    let h = 0;
    for (let k = Math.min(ia, ib) + 1; k < Math.max(ia, ib); k++) {
      const r = rows[k]!;
      if (r.kind === 'dielectric') h += Math.max(0, r.height);
      else if (r.kind === 'signal' || r.kind === 'plane') h += Math.max(0, r.copper);
    }
    return h;
  };
}

/** A net's routed length (board units) and its delay (ps): along its tracks and arcs, and through the vias it changes layer by. */
export interface NetTiming { length: number; delay: number; vias: number; viaDelay: number }

const DEG = Math.PI / 180;

/** Every net's length and delay (`only`: of these nets alone). */
export function netTimings(doc: PcbDocument, only?: Set<number>): Map<number, NetTiming> {
  const per = delayPerUnit(doc), through = viaDelay(doc), out = new Map<number, NetTiming>();
  const of = (net: number) => { let t = out.get(net); if (!t) { t = { length: 0, delay: 0, vias: 0, viaDelay: 0 }; out.set(net, t); } return t; };
  // Where each net's tracks and arcs end, by layer, in squares of 50 mil: a via looks up what comes to it
  const CELL = 500_000, ends = new Map<string, { p: Vec2; layer: LayerId }[]>();
  const key = (net: number, x: number, y: number) => `${net}:${Math.floor(x / CELL)}:${Math.floor(y / CELL)}`;
  const end = (net: number, p: Vec2, layer: LayerId) => { const k = key(net, p.x, p.y), l = ends.get(k); if (l) l.push({ p, layer }); else ends.set(k, [{ p, layer }]); };
  for (const p of doc.prims) {
    if ((p.kind !== 'track' && p.kind !== 'arc') || p.net === NO_NET || p.polygon !== NO_NET || p.keepout || !isSignal(p.layer) || (only && !only.has(p.net))) continue;
    const t = of(p.net);
    if (p.kind === 'track') {
      const len = Math.hypot(p.b.x - p.a.x, p.b.y - p.a.y);
      t.length += len; t.delay += len * per(p.layer, p.width);
      end(p.net, p.a, p.layer); end(p.net, p.b, p.layer);
    } else {
      const len = ((((p.end - p.start) % 360) + 360) % 360 || 360) * DEG * p.r;
      t.length += len; t.delay += len * per(p.layer, p.width);
      for (const a of [p.start, p.end]) end(p.net, { x: p.c.x + p.r * Math.cos(a * DEG), y: p.c.y + p.r * Math.sin(a * DEG) }, p.layer);
    }
  }
  const stack = doc.board.copperStack;
  for (const v of doc.prims) {
    const through_ = v.kind === 'via' || (v.kind === 'pad' && v.layer === L.MULTI && v.hole > 0);
    if (!through_ || v.net === NO_NET || (only && !only.has(v.net))) continue;
    const reach = (v.kind === 'via' ? v.diameter : Math.max(v.top.w, v.top.h)) / 2;
    const layers = new Set<number>();
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const e of ends.get(key(v.net, v.at.x + dx * CELL, v.at.y + dy * CELL)) ?? []) if (Math.hypot(e.p.x - v.at.x, e.p.y - v.at.y) <= reach) layers.add(stack.indexOf(e.layer));
    }
    layers.delete(-1);
    if (layers.size < 2) continue;
    const d = through(stack[Math.min(...layers)]!, stack[Math.max(...layers)]!);
    const t = of(v.net);
    t.vias++; t.viaDelay += d; t.delay += d;
  }
  return out;
}

/** One net's length and delay. */
export function netTiming(doc: PcbDocument, net: number): NetTiming {
  return netTimings(doc, new Set([net])).get(net) ?? { length: 0, delay: 0, vias: 0, viaDelay: 0 };
}

/** Every net's delay, in picoseconds. */
export function netDelays(doc: PcbDocument): Map<number, number> {
  const m = new Map<number, number>();
  for (const [net, t] of netTimings(doc)) m.set(net, t.delay);
  return m;
}

/** A delay as it is shown: picoseconds to a tenth, nanoseconds from a thousand. */
export function delayText(ps: number): string {
  if (!Number.isFinite(ps)) return '';
  return Math.abs(ps) >= 1000 ? `${Number((ps / 1000).toFixed(3))} ns` : `${Number(ps.toFixed(1))} ps`;
}
