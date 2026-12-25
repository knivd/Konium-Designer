/**
 * Supply pins and the capacitors that stand by them (26.268): which capacitor is each supply pin's,
 * and a board's connections put in that order, so that the supply comes to the capacitor first and
 * goes on from it to the pin. A pulse of current the pin asks for is then met by the capacitor over
 * the short track between the two, and not by the supply's long one. Auto Route and the Smart
 * Router route by it.
 *
 * A supply pin is a pad of an integrated circuit (U… or IC…, four pads or more) on a net that is a
 * supply by its name; its capacitor the nearest two-pad C… between that net and ground, within the
 * distance the EMC check asks for, with its pad on a layer the pin's track can run on.
 */
import type { Vec2 } from '../core/geom';
import { groundName } from '../analysis/rail';
import { supplyName } from '../analysis/emc';
import { mil } from '../core/units';
import { L } from './layers';
import { NO_NET, type PcbDocument, type PcbPad } from './pcb';
import { copperIslands, type Connection } from './drc';

/** A capacitor stands by a pin within this of it, as the EMC check has it. */
export const BY_PIN = mil(200);
/** …and where the supply is a plane or a pour, a pin further from its capacitor than this has a via of its own. */
export const BY_PIN_PLANE = mil(120);

export interface SupplyPin { pin: PcbPad; cap: PcbPad; distance: number }

/** Each supply pin with its capacitor's pad on the pin's net (`within`: how far from it a net's capacitor may stand). */
export function supplyPins(doc: PcbDocument, within: (net: number) => number = () => BY_PIN): SupplyPin[] {
  const parts = new Map<number, PcbPad[]>();
  for (const p of doc.prims) if (p.kind === 'pad' && p.component !== NO_NET) (parts.get(p.component) ?? parts.set(p.component, []).get(p.component)!).push(p);
  const name = (n: number) => doc.nets[n]?.name ?? '', ground = (n: number) => n !== NO_NET && groundName(name(n)), supply = (n: number) => n !== NO_NET && !ground(n) && supplyName(name(n));
  const caps: PcbPad[] = [];
  for (const [c, ps] of parts) if (/^C\d/i.test(doc.components[c]?.designator ?? '') && ps.length === 2) for (const [k, p] of ps.entries()) if (supply(p.net) && ground(ps[1 - k]!.net)) caps.push(p);
  const out: SupplyPin[] = [];
  for (const [c, ps] of parts) {
    if (!/^(U|IC)\d/i.test(doc.components[c]?.designator ?? '') || ps.length < 4) continue;
    for (const pin of ps) {
      if (!supply(pin.net)) continue;
      let best: SupplyPin | null = null;
      for (const cap of caps) {
        if (cap.net !== pin.net || !(cap.layer === pin.layer || cap.layer === L.MULTI || pin.layer === L.MULTI)) continue;
        const distance = Math.hypot(cap.at.x - pin.at.x, cap.at.y - pin.at.y);
        if (distance <= within(pin.net) && (!best || distance < best.distance)) best = { pin, cap, distance };
      }
      if (best) out.push(best);
    }
  }
  return out;
}

const key = (net: number, p: Vec2) => `${net},${Math.round(p.x)},${Math.round(p.y)}`;
export interface SupplyOrder {
  conns: Connection[];
  /** The pins that now hang on their capacitors. */
  pins: SupplyPin[];
  /** The pins a connection of the rest of the net keeps off, so that it does not feed them first (for the autorouter). */
  keepOff: (c: Connection) => PcbPad[];
}

/**
 * These connections with each supply pin that nothing is on yet joined to its capacitor alone, and
 * the rest of its net joined without it. Only nets whose connections are all here are put in this
 * order (some of a net's were picked: they are the designer's); every other connection stays as it is.
 */
export function byCapacitor(doc: PcbDocument, conns: Connection[], all: Connection[], within: (net: number) => number = () => BY_PIN): SupplyOrder {
  const pins = supplyPins(doc, within); if (!pins.length) return { conns, pins: [], keepOff: () => [] };
  const count = (cs: Connection[]) => { const m = new Map<number, number>(); for (const c of cs) m.set(c.net, (m.get(c.net) ?? 0) + 1); return m; };
  const here = count(conns), there = count(all), find = copperIslands(doc);
  const used: SupplyPin[] = [], out: Connection[] = [];
  const pads = new Map<number, { p: PcbPad; island: number }[]>();
  doc.prims.forEach((p, i) => { if (p.kind === 'pad' && here.has(p.net)) (pads.get(p.net) ?? pads.set(p.net, []).get(p.net)!).push({ p, island: find(i) }); });
  for (const net of here.keys()) {
    const mine = pins.filter((x) => x.pin.net === net), list = pads.get(net) ?? [];
    if (!mine.length || here.get(net) !== there.get(net)) { out.push(...conns.filter((c) => c.net === net)); continue; }
    // Pins alone on their island, each with its capacitor elsewhere: they hang on their capacitors, the rest is joined without them
    const alone = (x: SupplyPin) => { const i = list.find((y) => y.p === x.pin)?.island; return i !== undefined && list.filter((y) => y.island === i).every((y) => mine.some((m) => m.pin === y.p)) && list.find((y) => y.p === x.cap)?.island !== i; };
    const hung = mine.filter(alone), leaf = new Set(hung.map((x) => x.pin)), trunk = list.filter((y) => !leaf.has(y.p));
    if (!hung.length || !trunk.length) { out.push(...conns.filter((c) => c.net === net)); continue; }
    const seen = new Set<number>();
    for (const x of hung) { const i = list.find((y) => y.p === x.pin)!.island; if (seen.has(i)) continue; seen.add(i); out.push({ net, a: x.cap.at, b: x.pin.at }); used.push(x); }
    out.push(...tree(net, trunk));
  }
  const hangs = new Set(used.map((x) => key(x.pin.net, x.pin.at))), byNet = new Map<number, PcbPad[]>();
  for (const x of used) byNet.set(x.pin.net, [...(byNet.get(x.pin.net) ?? []), x.pin]);
  return { conns: out, pins: used, keepOff: (c) => (hangs.has(key(c.net, c.b)) ? [] : byNet.get(c.net) ?? []) };
}

/** The shortest tree over pads, an island's pads joined already. */
function tree(net: number, pads: { p: PcbPad; island: number }[]): Connection[] {
  const out: Connection[] = [], inTree = new Uint8Array(pads.length), dist = new Float64Array(pads.length).fill(Infinity), from = new Int32Array(pads.length).fill(-1);
  const add = (island: number) => {
    const fresh = pads.flatMap((q, k) => (!inTree[k] && q.island === island ? [k] : []));
    for (const k of fresh) inTree[k] = 1;
    pads.forEach((q, k) => { if (!inTree[k]) for (const f of fresh) { const d = Math.hypot(q.p.at.x - pads[f]!.p.at.x, q.p.at.y - pads[f]!.p.at.y); if (d < dist[k]!) { dist[k] = d; from[k] = f; } } });
  };
  add(pads[0]!.island);
  for (;;) {
    let best = -1;
    pads.forEach((_, k) => { if (!inTree[k] && (best < 0 || dist[k]! < dist[best]!)) best = k; });
    if (best < 0) return out;
    out.push({ net, a: pads[from[best]!]!.p.at, b: pads[best]!.p.at });
    add(pads[best]!.island);
  }
}
