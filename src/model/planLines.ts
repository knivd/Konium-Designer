/**
 * The widths and gaps a routing plan's impedances come to on the board's own layer stack (26.268):
 * for each class and each pair of the plan that names an impedance, the line that has it on every
 * signal layer (analysis/controlledLines.ts, the field solver). model/planRoute.ts writes them
 * into the plan's rules, layer by layer, and the router keeps to them.
 *
 * The first answer for a cross-section takes about a second, so `workOutLines` finds them with
 * pauses between; after that `planLines` has them at once.
 */
import { breathe } from '../core/breathe';
import { formatAltiumLength } from '../core/units';
import { lineKnown, lineOnLayer, type LineAsk, type LineOnLayer } from '../analysis/controlledLines';
import type { RoutingPlan } from '../ai/jobs';
import { isSignal, layerName, type LayerId } from './layers';
import type { PcbDocument } from './pcb';
import { readStack, type StackLayer } from './pcbStack';
import { toUnits } from './layoutPlan';

const MM = toUnits(1);
/** No wider than this for an impedance [the tool's choice]: a wider track reaches few pads. */
const WIDEST = toUnits(1.5), WIDEST_PAIR = toUnits(1);
/** The gap a pair starts from where the plan gives none: 10 mil, as its rule would have. */
export const PLAIN_GAP = 100_000;

export interface PlanLimits { width: number; min: number; gap: number }
export interface PlanLines { classes: Map<string, LineOnLayer[]>; pairs: Map<string, LineOnLayer[]> }

const lower = (s: string) => s.toLowerCase();
const stackOf = (doc: PcbDocument): StackLayer[] => { try { return doc.board.bag ? readStack(doc.board.bag, doc.board.copperStack) : []; } catch { return []; } };

interface Asked { kind: 'classes' | 'pairs'; name: string; layer: LayerId; ask: LineAsk }
function asked(doc: PcbDocument, plan: RoutingPlan, base: PlanLimits): Asked[] {
  const layers = doc.board.copperStack.filter(isSignal), units = (mm: number) => Math.round(mm * MM), out: Asked[] = [];
  for (const c of plan.classes) if (c.ohms) for (const layer of layers) {
    const width = c.width > 0 ? units(c.width) : base.width;
    out.push({ kind: 'classes', name: c.name, layer, ask: { ohms: c.ohms, width, gap: 0, minWidth: base.min, maxWidth: WIDEST, minGap: 0, maxGap: 0 } });
  }
  for (const p of plan.pairs) if (p.ohms) for (const layer of layers) {
    const cls = plan.classes.find((c) => c.nets.some((n) => lower(n) === lower(p.p))), width = cls?.width ? units(cls.width) : base.width, gap = p.gap > 0 ? units(p.gap) : PLAIN_GAP;
    out.push({ kind: 'pairs', name: p.name, layer, ask: { ohms: p.ohms, width, gap, minWidth: base.min, maxWidth: WIDEST_PAIR, minGap: Math.min(gap, base.gap, base.min), maxGap: Math.max(gap, toUnits(0.5)) } });
  }
  return out;
}

/** The plan's lines, by the class's and the pair's name in lower case (none for one the stack says nothing of). */
export function planLines(doc: PcbDocument, plan: RoutingPlan, base: PlanLimits): PlanLines {
  const out: PlanLines = { classes: new Map(), pairs: new Map() }, list = asked(doc, plan, base);
  if (!list.length) return out;
  const rows = stackOf(doc);
  for (const a of list) {
    const line = lineOnLayer(rows, a.layer, a.ask); if (!line) continue;
    const m = out[a.kind], k = lower(a.name); m.set(k, [...(m.get(k) ?? []), line]);
  }
  return out;
}

/** Whether `planLines` answers at once. */
export function linesReady(doc: PcbDocument, plan: RoutingPlan, base: PlanLimits): boolean {
  const list = asked(doc, plan, base); if (!list.length) return true;
  const rows = stackOf(doc);
  return list.every((a) => lineKnown(rows, a.layer, a.ask));
}

/** Finds the plan's lines with pauses between, so the page stays alive. */
export async function workOutLines(doc: PcbDocument, plan: RoutingPlan, base: PlanLimits, stopped: () => boolean = () => false): Promise<void> {
  const rows = stackOf(doc);
  for (const a of asked(doc, plan, base)) { if (stopped()) return; if (!lineKnown(rows, a.layer, a.ask)) { await breathe(); lineOnLayer(rows, a.layer, a.ask); } }
}

const mm3 = (u: number) => `${Math.round((u / MM) * 1000) / 1000} mm`;
const layerText = (doc: PcbDocument, l: LayerId) => doc.board.layerNames.get(l) ?? layerName(l);
/** Layers with the same line said together: "0.356 mm wide, 0.2 mm apart, on Top Layer and Bottom Layer". Lines that miss the impedance are left to `linesMissed`. */
export function linesText(doc: PcbDocument, lines: LineOnLayer[]): string {
  const by = new Map<string, string[]>();
  for (const l of lines) if (l.met) { const k = `${mm3(l.width)} wide${l.gap ? `, ${mm3(l.gap)} apart` : ''}`; by.set(k, [...(by.get(k) ?? []), layerText(doc, l.layer)]); }
  return [...by].map(([k, ls]) => `${k} on ${list(ls)}`).join('; ');
}
const list = (ls: string[]) => (ls.length < 2 ? ls[0] ?? '' : `${ls.slice(0, -1).join(', ')} and ${ls.at(-1)}`);
/** What the stack cannot give, in words; '' where it gives all. */
export function linesMissed(doc: PcbDocument, ohms: number, lines: LineOnLayer[]): string {
  const by = new Map<string, string[]>();
  for (const l of lines) if (!l.met) { const k = `${l.needs ? `needs a track ${mm3(l.needs)} wide` : 'is out of reach'}|${mm3(l.width)}${l.gap ? ` with a gap of ${mm3(l.gap)}` : ''}, which gives ${Math.round(l.ohms)} Ω`; by.set(k, [...(by.get(k) ?? []), layerText(doc, l.layer)]); }
  return [...by].map(([k, ls]) => { const [needs, stays] = k.split('|'); return `${ohms} Ω ${needs} on ${list(ls)}: it stays ${stays}`; }).join('; ');
}

/** A rule's keys for a layer (TOPLAYER, BOTTOMLAYER, MIDLAYERn). */
export const ruleLayer = (l: LayerId): string => (l === 1 ? 'TOPLAYER' : l === 32 ? 'BOTTOMLAYER' : `MIDLAYER${l - 1}`);
/** A Width rule's own widths for the layers of these lines: preferred the line's, its limits widened to hold it. */
export function widthKeys(lines: LineOnLayer[], min: number, max: number): Record<string, string> {
  const F = formatAltiumLength, out: Record<string, string> = {};
  for (const l of lines) { const n = ruleLayer(l.layer); Object.assign(out, { [`${n}_MINWIDTH`]: F(Math.min(l.width, min)), [`${n}_PREFWIDTH`]: F(l.width), [`${n}_MAXWIDTH`]: F(Math.max(l.width, max)) }); }
  return out;
}

/**
 * What gives the usual impedances on this board's stack, as a line of text for the model that plans
 * the routing; '' where the stack does not say what its layers are.
 */
export async function stackImpedanceText(doc: PcbDocument): Promise<string> {
  const rows = stackOf(doc), layers = doc.board.copperStack.filter(isSignal), by = new Map<string, string[]>();
  const width = toUnits(0.25), gap = toUnits(0.2), lim = { width, minWidth: toUnits(0.09), maxWidth: toUnits(3), minGap: gap, maxGap: gap };
  for (const l of layers) {
    const at: string[] = [];
    for (const [ohms, g] of [[50, 0], [90, gap], [100, gap]] as const) {
      const a: LineAsk = { ...lim, ohms, gap: g }; if (!lineKnown(rows, l, a)) await breathe();
      const f = lineOnLayer(rows, l, a); if (!f) break;
      at.push(`${g ? `a pair of ${ohms} Ω` : `a track of ${ohms} Ω`} ${f.met ? `${mm3(f.width)} wide` : f.needs ? `${mm3(f.needs)} wide` : 'out of reach'}`);
    }
    if (at.length) by.set(at.join(', '), [...(by.get(at.join(', ')) ?? []), layerText(doc, l)]);
  }
  return by.size ? `What gives an impedance on this board's layer stack, by the tool's field solver (pairs with a gap of 0.2 mm): ${[...by].map(([k, ls]) => `on ${list(ls)}, ${k}`).join('; ')}.` : '';
}
