/**
 * A board for a design made of circuit blocks, from its parts to a finished layout, with no plan asked of anybody: the blocks
 * know how they are laid out (layout.ts), the design knows its supplies' amperes. The outline is as large as the parts and the
 * connectors along its edges need; the placer (planPlace.ts) and the router (planRoute.ts) carry the plan out, and the design
 * rule check says what came of it. A board that did not come out whole is made again a little larger.
 */
import type { LayoutPlan, PlanEdge, PlanGroup, PlanNear, RouteClass, RoutingPlan, BoardEdge } from '../ai/jobs';
import { distToSegment, type Vec2 } from '../core/geom';
import { NO_NET, type PcbDocument } from '../model/pcb';
import { L } from '../model/layers';
import { breathe } from '../core/breathe';
import { UndoStack } from '../core/undo';
import { mil } from '../core/units';
import { encodeFill, encodeRegion, readPcbDoc, type TrackFields } from '../formats/altium/pcbdoc';
import { newPcbDocBytes } from '../formats/altium/newBoard';
import { newRule, ruleKind, rulePriority, type PcbRule } from '../formats/altium/rules';
import type { CompiledProject } from '../model/compile';
import { FLAG, VIA, get, put } from '../formats/altium/pcbLayouts';
import { addPads, repourMany, setComponentProps, addPrimRecords, addTracks, addVias, moveComponentsEach, removePrims, replaceRecords, replaceRules, type ViaFields } from '../model/pcbEdit';
import { setBoardShape } from '../model/pcbBoard';
import { presetStack, readStack, setStack, type StackLayer } from '../model/pcbStack';
import { itemChange, planPcbUpdate, type FootprintFinder } from '../model/pcbEco';
import type { RouteJob } from '../model/autoroute';
import { placeByPlan } from '../model/planPlace';
import { addLabels, tidyDesignators } from '../model/silkPlace';
import { planOnBoard } from '../model/layoutPlan';
import { routeByPlan, type Commit, type RouteRun } from '../model/planRoute';
import { connections, runDrc, type DrcViolation } from '../model/drc';
import { partFacts, toUnits, type PartFacts } from '../model/layoutPlan';
import { layoutOf, type BlockLayout, type Side } from './layout';
import type { Composed, Placed } from './compose';

export interface Hole { at: Vec2; drill: number; clear: number }
export interface Mark { part: string; pin: string; text: string }
export interface BoardPlan { w: number; h: number; layout: LayoutPlan; /** What is written beside contacts and parts. */ marks: Mark[]; routing: RoutingPlan; holes: Hole[]; /** The antenna's module, and how far beside it nothing stands (mm). */ antenna: string | null }

interface G { p: Placed; l: BlockLayout; name: string; refs: string[]; ref: (own: string) => string; main: string; at?: { x: number; y: number } }
const EDGE: Record<Side, BoardEdge> = { in: 'left', out: 'right', io: 'bottom', sky: 'top' };
/** The inner layers of a board of four, as they are named. */
const INNER = ['Ground', 'Supply'] as const;
/** Copper of 35 µm on an outer layer, 10 degrees warmer (IPC-2221): mm for so many amperes. */
export const widthFor = (a: number): number => ((a / (0.048 * 10 ** 0.44)) ** (1 / 0.725)) / 1.378 * 0.0254;

const groupsOf = (c: Composed, there: Set<string>): G[] => c.placed.flatMap((p, k) => {
  // (a part that somebody took off the sheet meanwhile is not on the board either)
  const map = new Map(p.parts.filter((q) => there.has(q.ref)).map((q) => [q.own, q.ref])), l = p.block.layout?.(p.values, new Set(map.keys())) ?? layoutOf(p.block.id, p.values, new Set(map.keys())), ref = (own: string) => map.get(own) ?? '';
  const refs = [...map.values()]; return refs.length ? [{ p, l, name: `${k + 1} ${p.title}`, refs, ref, main: ref(l.main) || refs[0]! }] : [];
});

/** The nets on the board by the design's pins: "U1-3" → its net's index. */
function pinNets(doc: PcbDocument): Map<string, number> {
  const m = new Map<string, number>();
  for (const q of doc.prims) if (q.kind === 'pad' && q.component !== NO_NET && q.net !== NO_NET) m.set(`${doc.components[q.component]!.designator}-${q.name}`, q.net);
  return m;
}

export function planBoard(c: Composed, doc: PcbDocument, o: { grow?: number; size?: [number, number] | null; holes?: boolean; layers?: 2 | 4 } = {}): BoardPlan {
  const facts = new Map(partFacts(doc).map((f) => [f.designator, f])), gs = groupsOf(c, new Set(facts.keys())), mm = (u: number) => u / toUnits(1), size = (r: string): PartFacts => facts.get(r)!, grow = o.grow ?? 1;
  const corner = o.holes === false ? 2 : 8;
  // What stands at which edge, and how much of it it takes
  const along = (r: string, side: Side): number => { const f = size(r); return side === 'sky' ? Math.min(mm(f.w), mm(f.h)) + 12 : Math.max(mm(f.w), mm(f.h)) + 1; };
  const area = [...facts.values()].reduce((a, f) => a + (mm(f.w) + 0.5) * (mm(f.h) + 0.5), 0);
  const order: Side[] = ['sky', 'in', 'out', 'io'];
  let w = 0, h = 0; const placed = new Map<BoardEdge, { g: G; parts: string[]; len: number }[]>();
  for (let k = 1; ; k += 0.04) {
    const a = area * 2.4 * grow * grow * k * k; [w, h] = o.size ?? [Math.ceil(Math.sqrt(a * 1.35)), Math.ceil(Math.sqrt(a / 1.35))];
    placed.clear(); const room: Record<BoardEdge, number> = { left: h - 2 * corner, right: h - 2 * corner, top: w - 2 * corner, bottom: w - 2 * corner };
    let ok = true;
    for (const side of order) for (const g of gs) {
      if (g.l.edges?.side !== side) continue;
      const parts = g.l.edges.parts.map(g.ref).filter(Boolean), len = parts.reduce((s, r) => s + along(r, side), 0);
      const wish: BoardEdge[] = side === 'sky' ? ['top'] : side === 'in' ? ['left', 'bottom'] : side === 'out' ? ['right', 'bottom', 'left', 'top'] : ['bottom', 'right', 'top', 'left'];
      const e = wish.find((x) => room[x] >= len) ?? (o.size ? EDGE[side] : undefined);
      if (!e) { ok = false; continue; }
      room[e] -= len; placed.set(e, [...(placed.get(e) ?? []), { g, parts, len }]);
    }
    if (ok || o.size || k > 6) break;
  }
  // Along each edge, spread evenly, with room inside for what is written beside the contacts
  const nets = pinNets(doc), marks = marksOf(gs, doc, nets), room = (r: string, e: BoardEdge): number => {
    const mine = marks.filter((m) => m.part === r), l = mine.filter((m) => m.pin).map((m) => m.text.length), title = mine.find((m) => !m.pin)?.text.length ?? 0; if (!l.length) return 0;
    // Beside the contacts, or along a header's row; over a pair of terminals, with the block's name above
    return e === 'left' || e === 'right' ? Math.max(0.8 * Math.max(...l), title) + 0.6 : l.length > 2 ? 0.8 * Math.max(...l) + 0.6 : 1.6 + (title ? 1.8 : 0);
  };
  const edges: PlanEdge[] = [];
  for (const [e, list] of placed) {
    const full = e === 'left' || e === 'right' ? h : w, used = list.reduce((s, x) => s + x.len, 0), gap = Math.max(0, full - 2 * corner - used) / (list.length + 1);
    let at = corner + gap; const down = e === 'left' || e === 'right';
    for (const x of list) {
      const from = at;
      for (const r of x.parts) { const len = along(r, x.g.l.edges!.side), t = (at + len / 2) / full; edges.push({ part: r, edge: e, along: down ? 1 - t : t, why: 'What is joined to it comes from this side', ...(x.g.l.edges!.side === 'sky' ? { padsIn: true } : /^U|usb/.test(x.g.p.block.id) ? {} : { inset: 0.5 }), ...(/^J/.test(r) ? { row: true } : {}), ...(room(r, e) ? { room: room(r, e) } : {}) }); at += len; }
      const m = (from + x.len / 2) / full; if (!x.g.l.edges!.loose) x.g.at = e === 'left' ? { x: 0, y: 1 - m } : e === 'right' ? { x: 1, y: 1 - m } : e === 'top' ? { x: m, y: 1 } : { x: m, y: 0 };
      at += gap;
    }
  }
  // The other groups: each drawn to what it is joined to, by nets of few groups
  const netsOf = gs.map((g) => new Set(g.p.parts.flatMap((q) => [...nets].filter(([k]) => k.startsWith(`${q.ref}-`)).map(([, n]) => n)))), many = new Map<number, number>();
  for (const s of netsOf) for (const n of s) many.set(n, (many.get(n) ?? 0) + 1);
  const pos = gs.map((g) => g.at ?? { x: 0.5, y: 0.5 }), hot = gs.map((g, i) => (g.l.hot ? i : -1)).filter((i) => i >= 0);
  for (let round = 0; round < 60; round++) gs.forEach((g, i) => {
    if (g.at) return;
    if (g.l.feels) { // As far from what is hot as the board allows
      const spots = [{ x: 0.9, y: 0.12 }, { x: 0.9, y: 0.88 }, { x: 0.1, y: 0.12 }, { x: 0.1, y: 0.88 }]; pos[i] = spots.map((s) => ({ s, d: Math.min(...hot.map((k) => Math.hypot((pos[k]!.x - s.x) * w, (pos[k]!.y - s.y) * h)), 1e9) })).sort((a, b) => b.d - a.d)[0]!.s; return;
    }
    let sx = 0, sy = 0, sw = 0; gs.forEach((_, k) => { if (k === i) return; let t = 0; for (const n of netsOf[i]!) if (netsOf[k]!.has(n) && many.get(n)! <= 4) t += 1 / (many.get(n)! - 1); if (t) { sx += pos[k]!.x * t; sy += pos[k]!.y * t; sw += t; } });
    if (sw) pos[i] = { x: 0.8 * (sx / sw) + 0.2 * 0.5, y: 0.8 * (sy / sw) + 0.2 * 0.5 };
  });
  const groups: PlanGroup[] = gs.flatMap((g, i) => {
    const out = new Set(g.l.edges?.loose ? g.l.edges.parts.map(g.ref) : []), one = (name: string, parts: string[], main: string): PlanGroup => ({ name, why: g.p.block.title, parts, main, x: pos[i]!.x, y: pos[i]!.y, side: 'top' });
    return [one(g.name, g.refs.filter((r) => !out.has(r)), g.main), ...[...out].filter(Boolean).map((r) => one(`${g.name}, ${r}`, [r], r))];
  });
  const near: PlanNear[] = gs.flatMap((g) => g.l.near.map(([own, to, d]) => { const [r, pin] = to.split('.'); return { part: g.ref(own), to: pin ? `${g.ref(r!)}-${pin}` : g.ref(r!), mm: d, why: 'As its maker lays it out' }; })).filter((n) => n.part && n.to && !n.to.startsWith('-'));
  const apart = gs.flatMap((f) => (f.l.feels ? gs.filter((x) => x.l.hot).map((x) => ({ a: f.ref(f.l.feels!), b: x.ref(x.l.hot!), mm: 8, why: 'It would measure the other\'s heat' })).filter((x) => x.a && x.b) : []));
  for (const g of gs) if (g.l.off) for (const j of g.l.edges?.parts ?? []) if (g.ref(j)) apart.push({ a: g.main, b: g.ref(j), mm: g.l.off, why: 'Its capacitors stand between the two' });
  const layout: LayoutPlan = { summary: '', groups, edges, near, apart, clear: gs.flatMap((g) => (g.l.room ? [{ part: g.main, mm: g.l.room, why: 'Room for the ways out between its pins and what stands round it' }] : [])), notes: [], unknown: [], ungrouped: [...facts.keys()].filter((d) => !gs.some((g) => g.refs.includes(d))) };
  const antenna = gs.find((g) => g.l.edges?.side === 'sky');
  const holes: Hole[] = o.holes === false ? [] : [[4, 4], [w - 4, 4], [w - 4, h - 4], [4, h - 4]].map(([x, y]) => ({ at: { x: x!, y: y! }, drill: 3.2, clear: 6.4 }));
  return { w, h, layout, marks, routing: routingOf(c, gs, doc, nets, o.layers ?? 2), holes, antenna: antenna ? antenna.main : null };
}

/** At most 24 characters: what stands before a comma or a bracket, and whole words of it. */
const brief = (s: string): string => { if (s.length <= 24) return s; const a = s.split(/[,;:(]/)[0]!.trim(); return a.length <= 24 ? a : a.includes(' ') ? a.slice(0, 25).replace(/\s+\S*$/, '') : a.slice(0, 24); };
/** What stands beside the contacts: words for a person with a screwdriver. A net with no name of the design's own gets none. */
function marksOf(gs: G[], doc: PcbDocument, nets: Map<string, number>): Mark[] {
  return gs.flatMap((g) => Object.entries(g.l.marks ?? {}).flatMap(([at, how]) => {
    const [own, pin = ''] = at.split('.'), part = g.ref(own!), n = nets.get(`${part}-${pin}`), net = n === undefined ? '' : doc.nets[n]!.name; if (!part) return [];
    const text = how === '@net' ? net : how === '@title' ? g.p.title : how === '@supply' ? `${g.p.values.v} V IN` : how;
    return text && !/^Net[A-Z]+\d*_/.test(text) ? [{ part, pin, text: brief(text.replace(/[^\x20-\x7e]/g, (x) => ({ µ: 'u', Ω: 'Ohm', '°': 'deg' }[x] ?? x))) }] : [];
  }));
}

/** The routing: supplies as wide as their amperes ask, what must be short first, the rest thin; ground poured on both sides. */
function routingOf(c: Composed, gs: G[], doc: PcbDocument, nets: Map<string, number>, layers: 2 | 4): RoutingPlan {
  const name = (n: number) => doc.nets[n]!.name, carry = new Map<string, number>(), short = new Set<string>(), rail = new Map(c.rails.map((r) => [r.net, r.takes.mean]));
  for (const r of c.rails) if (r.net !== 'GND') carry.set(r.net, Math.max(r.takes.mean, 0.1));
  for (const g of gs) {
    const made = g.p.block.make(g.p.values), of = (own: string): string | undefined => { const pin = made.nets[own]?.[0]; if (!pin) return undefined; const [r, p] = pin.split('.'), n = nets.get(`${g.ref(r!)}-${p}`); return n === undefined ? undefined : name(n); };
    const out = made.ports.find((q) => q.kind === 'supply out'), give = out ? rail.get(of(out.net) ?? '') ?? 0 : 0;
    for (const [own, from] of Object.entries(g.l.carries ?? {})) { const n = of(own); if (n) carry.set(n, from === '@out' ? give : from === '@amps' ? Number(g.p.values.amps) : Number(made.ports.find((q) => q.net === from)?.amps?.mean ?? 0)); }
    for (const own of g.l.short ?? []) { const n = of(own); if (n) short.add(n); }
  }
  const classes: RouteClass[] = [], cls = (nm: string, list: string[], width: number, order: number, vias: RouteClass['vias'] = 'free', layers: string[] = outer) => { if (list.length) classes.push({ name: nm, why: '', nets: list, width, clearance: 0, layers, vias, order, style: '' }); }, outer = layers === 4 ? ['Top Layer', 'Bottom Layer'] : [];
  const wide = [0.3, 0.5, 0.8, 1.2, 1.8], by = new Map<number, string[]>();
  for (const [n, a] of carry) { const need = widthFor(1.5 * a), k = wide.find((x) => x >= need) ?? 2.5; by.set(k, [...(by.get(k) ?? []), n]); }
  const taken = new Set([...carry.keys(), 'GND']);
  cls('Short', [...short].filter((n) => !taken.has(n)), 0.2, 1, 'few');
  const has = (n: string) => doc.nets.some((x) => x.name === n), pair = has('USB_DP') && has('USB_DN');
  if (pair) cls('USB', ['USB_DP', 'USB_DN'], 0.2, 2, 'few');
  for (const [k, list] of [...by].sort((a, b) => b[0] - a[0])) cls(`Supply ${String(k).replace('.', '_')} mm`, list, k, 3);
  cls('Ground', ['GND'], 0.4, 4);
  const done = new Set(classes.flatMap((x) => x.nets));
  cls('Signals', doc.nets.map((n) => n.name).filter((n) => !done.has(n)), 0.16, 5);
  // On four layers the supply with the most pins has a layer of its own, as the ground has
  const pins = new Map<string, number>(); for (const n of nets.values()) pins.set(name(n), (pins.get(name(n)) ?? 0) + 1); const main = c.rails.map((r) => r.net).filter((n) => n !== 'GND' && pins.has(n)).sort((a, b) => pins.get(b)! - pins.get(a)!)[0];
  return { summary: '', classes, via: { diameter: 0.6, hole: 0.3, why: '' }, pours: [...(layers === 4 ? [{ net: 'GND', layer: INNER[0], why: '' }, ...(main ? [{ net: main, layer: INNER[1], why: '' }] : [])] : []), { net: 'GND', layer: 'Bottom Layer', why: '' }], pairs: pair ? [{ name: 'USB', p: 'USB_DP', n: 'USB_DN', gap: 0.2, why: '' }] : [], notes: [], unknown: [], unclassed: [] };
}

/* ─── From the plan to the board ─────────────────────────────────────────────────────── */

const len = (mm: number): string => `${Number((mm / 0.0254).toFixed(3))}mil`;
/** The rules of a board made here: inside what every house of the list makes without a surcharge, and what 0.5 mm pitch asks. */
const RULES: Record<string, Record<string, string>> = {
  Clearance: { GAP: len(0.16), GENERICCLEARANCE: len(0.16) }, Width: { MINLIMIT: len(0.1525), PREFEREDWIDTH: len(0.2), MAXLIMIT: len(5) },
  RoutingVias: { HOLEWIDTH: len(0.3), MINHOLEWIDTH: len(0.3), MAXHOLEWIDTH: len(0.3), WIDTH: len(0.6), MINWIDTH: len(0.6), MAXWIDTH: len(0.6) },
  HoleSize: { MINLIMIT: len(0.3), MAXLIMIT: len(6) }, HoleToHoleClearance: { GAP: len(0.3) }, SolderMaskExpansion: { EXPANSION: len(0.038) }, MinimumSolderMaskSliver: { MINSOLDERMASKWIDTH: len(0.102) },
  SilkToSolderMaskClearance: { MINSILKSCREENTOMASKGAP: len(0.113) }, SilkToSilkClearance: { SILKTOSILKCLEARANCE: len(0.1) }, ComponentClearance: { GAP: len(0.1), VERTICALGAP: len(0.1) },
  PolygonConnect: { RELIEFCONDUCTORWIDTH: len(0.3), AIRGAPWIDTH: len(0.2) }, DiffPairsRouting: { MINLIMIT: len(0.1525), MAXLIMIT: len(1), MOSTFREQGAP: len(0.2), MAXUNCOUPLEDLENGTH: len(25) },
};
export function boardRules(doc: PcbDocument): PcbRule[] {
  const rules = doc.rules.map((r) => ({ ...r, bag: r.bag.clone() }));
  for (const [kind, kv] of Object.entries(RULES)) for (const r of rules.filter((x) => ruleKind(x) === kind)) {
    for (const [k, v] of Object.entries(kv)) r.bag.set(k, v);
    if (kind === 'DiffPairsRouting' || kind === 'Width') for (const k of r.bag.keys()) { if (/_MINWIDTH$/i.test(k)) r.bag.set(k, len(0.1525)); if (/_MAXWIDTH$/i.test(k)) r.bag.set(k, len(5)); if (/_PREFWIDTH$/i.test(k)) r.bag.set(k, len(0.2)); }
  }
  // Tracks, vias and pours keep further from a hole without copper in it (a connector's pegs, screws) than from other copper: a drill wanders. A part's own pads are where its maker has them
  const general = rules.filter((r) => ruleKind(r) === 'Clearance'); for (const r of general) r.bag.set('PRIORITY', String(rulePriority(r) + 1));
  const bare = newRule('Clearance', 'Clearance_BareHoles', 1); for (const [k, v] of Object.entries({ GAP: len(PEG), GENERICCLEARANCE: len(PEG), SCOPE1EXPRESSION: "IsThruPin And (PadIsPlated = 'False')", SCOPE2EXPRESSION: 'Not IsPad' })) bare.bag.set(k, v); rules.push(bare);
  if (!rules.some((r) => ruleKind(r) === 'BoardOutlineClearance')) { const r = newRule('BoardOutlineClearance', 'BoardOutlineClearance', 1); r.bag.set('GAP', len(0.4)); rules.push(r); }
  return rules;
}

export interface BoardMade { doc: PcbDocument; plan: BoardPlan; layers: 2 | 4; /** Parts that found no room. */ left: string[]; /** Parts whose names found none on the silkscreen, and are not on it. */ unnamed: string[]; run: RouteRun | null; open: number; faults: DrcViolation[]; tries: number; ms: number }
export interface BoardOptions { size?: [number, number]; holes?: boolean; /** 0: two, and four where two are not enough. */ layers?: 0 | 2 | 4; say?: (what: string) => void; job?: RouteJob; tries?: number }
/** What copper keeps from a hole without copper in it, mm. */
const PEG = 0.25;
const ORIGIN: Vec2 = { x: mil(1000), y: mil(1000) };

/** The parts of the compiled design on a board of their own, placed and routed. */
export async function makeBoard(c: Composed, project: CompiledProject, find: FootprintFinder, name: string, o: BoardOptions = {}): Promise<BoardMade> {
  const t0 = Date.now(), say = o.say ?? (() => undefined); let best: BoardMade | null = null;
  // One that does not come out whole is made anew: larger, and on four layers when it is free to
  const plans: [2 | 4, number][] = (o.layers === 2 ? [[2, 1], [2, 1.12], [2, 1.24], [2, 1.36]] : o.layers === 4 ? [[4, 1], [4, 1.12], [4, 1.24]] : [[2, 1], [2, 1.1], [2, 1.2], [4, 1], [4, 1.15]]) as [2 | 4, number][];
  const bad = (m: BoardMade): number => m.left.length * 1000 + m.open * 100 + m.faults.length;
  for (const [k, [layers, grow]] of plans.slice(0, o.tries ?? plans.length).entries()) {
    if (o.size && grow > 1) continue;
    const made = await once(c, project, find, name, grow, layers, o, k ? (t) => say(`${t} (${layers === 4 ? 'four layers' : 'a larger board'})`) : say);
    if (!best || bad(made) < bad(best)) best = made;
    best.tries = k + 1; best.ms = Date.now() - t0;
    if (!bad(made) || o.job?.cancelled) break;
  }
  return best!;
}

/** Four copper layers, 1.6 mm: ground under the parts, then the supply, as the usual service of a board house is built (0.2 mm, 1.1 mm, 0.2 mm between them). */
function fourLayers(rows: StackLayer[]): StackLayer[] {
  const out = presetStack(rows, 'SS'); if (typeof out === 'string') throw new Error(out);
  const inner = out.filter((r) => r.kind === 'signal' && r.layer !== L.TOP && r.layer !== L.BOTTOM); inner.forEach((r, k) => { r.name = INNER[k]!; });
  out.filter((r) => r.kind === 'dielectric').forEach((r, k) => { r.height = toUnits([0.2, 1.1, 0.2][k] ?? 0.2); r.dielType = k === 1 ? 1 : 2; }); return out;
}

/** The plan with some nets before all others. */
const firstOf = (p: RoutingPlan, hard: Set<string>): RoutingPlan => {
  if (!hard.size) return p;
  const out: RouteClass[] = []; for (const c of p.classes) { const mine = c.nets.filter((n) => hard.has(n)), rest = c.nets.filter((n) => !hard.has(n)); if (mine.length) out.push({ ...c, name: `${c.name} first`, nets: mine, order: 1 }); if (rest.length) out.push({ ...c, nets: rest, order: c.order + 1 }); }
  return { ...p, classes: out };
};
const REPAIRS = 6;
/**
 * The board routed by the plan. What found no way is helped to one: the nets that stand about its ends are taken up, it goes
 * first and they after it; that is kept when less is open then, else tried with more taken up. Every ground pad gets its way to
 * the copper on the other side before any track; the top's own ground is poured when the tracks are in and joined to it (poured
 * before them it would look as if it joined pads that the tracks then cut off).
 */
async function routeAll(doc: PcbDocument, plan: RoutingPlan, u: UndoStack, commit: Commit, job: RouteJob, say: (what: string) => void): Promise<RouteRun | null> {
  const names = (list: { net: number }[]) => new Set(list.map((q) => doc.nets[q.net]!.name));
  /** One run, ended when it takes so long that it no longer gets anywhere. */
  const go = async (p: RoutingPlan, most: number, returns: boolean, how = ''): Promise<RouteRun | null> => {
    const limit: RouteJob = { cancelled: job.cancelled, paused: false }, since = Date.now(), clock = setInterval(() => { if (job.cancelled || Date.now() - since > most) limit.cancelled = true; }, 200);
    try { return await routeByPlan(doc, p, { commit, job: limit, supplies: !how, returns, negotiate: true, progress: (t) => say(how || t) }); } finally { clearInterval(clock); }
  };
  // What was laid before the router came stays, as long as it is in nobody's way
  const key = (q: { a: Vec2; b: Vec2 }): string => [q.a.x, q.a.y, q.b.x, q.b.y].join(), laid = new Set(doc.prims.flatMap((q) => (q.kind === 'track' && q.net !== NO_NET ? [key(q)] : [])));
  const n0 = connections(doc).length, run = await go(plan, 45_000 + 400 * n0, false); if (!run) return null;
  let reach = 2.5, hold = true;
  for (let k = 0; k < REPAIRS && !job.cancelled; k++) {
    const open = connections(doc); if (!open.length) break;
    const at0 = u.checkpoint(), mine = new Set(open.map((c) => c.net)), r = toUnits(reach), ends = open.slice(0, 6).flatMap((c) => [c.a, c.b]);
    const near = (p: Vec2, q: Vec2) => ends.some((e) => { const dx = q.x - p.x, dy = q.y - p.y, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((e.x - p.x) * dx + (e.y - p.y) * dy) / l)) : 0; return Math.hypot(e.x - p.x - t * dx, e.y - p.y - t * dy) < r; });
    const free = (q: (typeof doc.prims)[number]): boolean => !(hold && q.kind === 'track' && laid.has(key(q))) && (q.kind === 'track' || q.kind === 'via') && q.net !== NO_NET && doc.nets[q.net]?.name !== 'GND' && !('polygon' in q && q.polygon !== NO_NET) && !('component' in q && q.component !== NO_NET);
    const away = new Set(doc.prims.flatMap((q) => (free(q) && (q.kind === 'track' ? near(q.a, q.b) : q.kind === 'via' && near(q.at, q.at)) && 'net' in q && !mine.has(q.net) ? [q.net] : [])));
    say(`Making way for ${open.length === 1 ? 'the last connection' : `the last ${open.length}`}`);
    u.transact('make way', (t) => t.add(removePrims(doc, doc.prims.filter((q) => free(q) && 'net' in q && away.has(q.net)))));
    await go(firstOf(plan, names(open)), 8_000 + 250 * connections(doc).length, false, `Making way for ${open.length === 1 ? 'the last connection' : `the last ${open.length}`}`);
    if (connections(doc).length < open.length) { reach = 2.5; hold = true; continue; }
    while (u.checkpoint() !== at0 && u.canUndo) u.undo();
    // Next with those taken up too, then with more round about
    if (hold && laid.size) hold = false; else { hold = true; reach += 1.5; }
  }
  const top = job.cancelled ? null : await go({ ...plan, pours: [...plan.pours, { net: 'GND', layer: 'Top Layer', why: '' }] }, 60_000, true);
  const vias = doc.prims.filter((q) => q.kind === 'via').length, tracks = doc.prims.filter((q) => q.kind === 'track' && q.net !== NO_NET && q.polygon === NO_NET).length;
  return { ...run, before: n0, vias, tracks, stitched: top?.stitched ?? 0, left: connections(doc).length, stopped: job.cancelled };
}

/** Tracks and vias that lead nowhere any more, left where a route was made anew: taken off as long as nothing comes apart by it. */
function trimEnds(doc: PcbDocument, u: UndoStack): void {
  let off = false;
  for (let round = 0; round < 8; round++) {
    const ends = [...new Set(runDrc(doc, new Set(['NetAntennae'])).violations.flatMap((v) => v.prims))].flatMap((i) => { const p = doc.prims[i]; return p && (p.kind === 'track' || p.kind === 'via') ? [p] : []; }); if (!ends.length) break;
    const n = connections(doc).length, take = (l: PcbDocument['prims']): boolean => { const at = u.checkpoint(); u.transact('ends', (t) => t.add(removePrims(doc, l))); if (connections(doc).length <= n) return true; while (u.checkpoint() !== at && u.canUndo) u.undo(); return false; };
    const same = (a: (typeof ends)[number]) => doc.prims.find((p) => p.kind === a.kind && (p.kind === 'via' && a.kind === 'via' ? p.at.x === a.at.x && p.at.y === a.at.y : p.kind === 'track' && a.kind === 'track' && p.layer === a.layer && p.a.x === a.a.x && p.a.y === a.a.y && p.b.x === a.b.x && p.b.y === a.b.y));
    if (take(ends) || ends.map((e) => { const p = same(e); return !!p && take([p]); }).some(Boolean)) { off = true; continue; }
    break;
  }
  if (off) u.transact('pours', (t) => t.add(repourMany(doc, doc.polygons.map((g) => g.index))));
}

const ring = (c: Vec2, r: number): Vec2[] => Array.from({ length: 32 }, (_, k) => ({ x: Math.round(c.x + r * Math.cos(k * Math.PI / 16)), y: Math.round(c.y + r * Math.sin(k * Math.PI / 16)) }));

async function once(c: Composed, project: CompiledProject, find: FootprintFinder, name: string, grow: number, layers: 2 | 4, o: BoardOptions, say: (what: string) => void): Promise<BoardMade> {
  const job = o.job ?? { cancelled: false, paused: false }, doc = readPcbDoc(newPcbDocBytes(name), name), u = new UndoStack(), at = (x: number, y: number): Vec2 => ({ x: ORIGIN.x + toUnits(x), y: ORIGIN.y + toUnits(y) });
  u.transact('parts', (t) => { for (const i of planPcbUpdate(project, doc, find)) t.add(itemChange(doc, i, find)); });
  const plan = planBoard(c, doc, { grow, size: o.size ?? null, holes: o.holes, layers }), { w, h } = plan;
  u.transact('board', (t) => {
    if (layers === 4) t.add(setStack(doc, fourLayers(readStack(doc.board.bag!, doc.board.copperStack))));
    t.add(replaceRules(doc, boardRules(doc))); t.add(setBoardShape(doc, [at(0, 0), at(w, 0), at(w, h), at(0, h)].map((p) => ({ p }))));
    if (plan.holes.length) t.add(addPads(doc, plan.holes.map((q, k) => ({ name: String(k + 1), layer: L.MULTI, at: at(q.at.x, q.at.y), w: toUnits(q.drill), h: toUnits(q.drill), shape: 'round' as const, hole: toUnits(q.drill), plated: false }))));
    // Under a screw's head neither copper nor parts: a ring that stays clear of the hole itself, as the desktop software holds a keep-out against every pad, one with no net or of its own part too
    if (plan.holes.length) t.add(addPrimRecords(doc, plan.holes.map((q) => ({ storage: 'Regions6', rec: encodeRegion({ layer: L.KEEPOUT, outline: ring(at(q.at.x, q.at.y), toUnits(q.clear / 2)), holes: [ring(at(q.at.x, q.at.y), toUnits(q.drill / 2 + PEG + 0.03)).reverse()] }) }))));
  });
  say('Placing the parts'); await breathe();
  const fences = plan.antenna ? besideAntenna(doc, plan, at) : [];
  const keep = (list: [Vec2, Vec2][]) => addPrimRecords(doc, list.map(([a, b]) => ({ storage: 'Fills6', rec: encodeFill({ layer: L.KEEPOUT, a, b }) })));
  let taken = false; if (fences.length) { u.transact('fence', (t) => t.add(keep(fences))); taken = true; }
  const on = planOnBoard(doc, plan.layout, 'unlocked')!;
  const placed = await placeByPlan(doc, plan.layout, on, 'unlocked', { job, edgeGap: toUnits(0.45), untangle: true });
  if (taken) u.undo();
  u.transact('place', (t) => { t.add(moveComponentsEach(doc, placed.moves)); });
  if (plan.antenna) { const f = underAntenna(doc, plan.antenna, at(w, h)); if (f) u.transact('antenna', (t) => t.add(keep([f]))); }
  const cool = coolingVias(doc); if (cool.length) u.transact('cooling', (t) => t.add(addVias(doc, cool)));
  const spokes = [...groundSpokes(doc), ...toCapacitors(doc, plan)]; if (spokes.length) u.transact('spokes', (t) => t.add(addTracks(doc, spokes)));
  u.transact('labels', (t) => t.add(addLabels(doc, [...plan.marks].sort((a, b) => (a.pin ? 0 : 1) - (b.pin ? 0 : 1)).flatMap((m) => {
    const f = partFacts(doc).find((x) => x.designator === m.part), b = f?.box; if (!b) return [];
    const pad = m.pin ? doc.prims.find((q) => q.kind === 'pad' && q.component === f!.index && q.name === m.pin) : undefined, by = pad && pad.kind === 'pad' ? pad.at : { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
    const e = plan.layout.edges.find((x) => x.part === m.part)?.edge, way = e === 'left' ? 'right' as const : e === 'right' ? 'left' as const : e === 'bottom' ? 'up' as const : e === 'top' ? 'down' as const : undefined;
    // From the contact to where the part ends on the side the text is read from
    const off = way === 'right' ? b.maxX - by.x : way === 'left' ? by.x - b.minX : way === 'up' ? b.maxY - by.y : way === 'down' ? by.y - b.minY : Math.min(b.maxX - b.minX, b.maxY - b.minY) / 2;
    // Contacts close to one another are written along their row's way out
    const row = m.pin ? doc.prims.filter((q) => q.kind === 'pad' && q.component === f!.index && q !== pad && Math.hypot(q.at.x - by.x, q.at.y - by.y) < toUnits(4)).length > 0 : false;
    return [{ text: m.text, by, off, way, height: m.pin ? toUnits(0.9) : toUnits(1.2), ...(row ? { rot: way === 'up' || way === 'down' ? 90 as const : 0 as const } : {}) }];
  }).concat([{ text: name.replace(/\.pcbdoc$/i, '').replace(/[^\x20-\x7e]/g, '').slice(0, 40), by: at(o.holes === false ? 2 : 8, h - 3), off: 0, way: 'right' as const, height: toUnits(1.5) }]))));
  // A name that finds no room of its own is not printed over something else
  const names = tidyDesignators(doc, { leave: true }), unnamed = [...new Set(names.over)]; u.transact('names', (t) => { t.add(names.change); for (const n of unnamed) { const k = doc.components.findIndex((x) => x.designator === n); if (k >= 0) t.add(setComponentProps(doc, k, { NAMEON: 'FALSE' })); } });
  say('Routing'); await breathe();
  const commit: Commit = (fn) => { u.transact('route', (t) => fn((x) => t.add(x))); return true; };
  // Every ground pad gets its way to the copper on the other side first; the top's own ground is poured when the tracks are in,
  // and joined to it (poured before them it would look as if it joined pads that the tracks then cut off)
  const run = placed.left.length ? null : await routeAll(doc, plan.routing, u, commit, job, say);
  if (run) trimEnds(doc, u);
  // The mask closes over the vias: nothing bridges to them beside a pad
  u.transact('tent', (t) => t.add(replaceRecords(doc, doc.prims.flatMap((q) => { if (q.kind !== 'via') return []; const rec = doc.streams.get(q.src.storage)!.records[q.src.index]!, subs = rec.subs.map((x) => x.slice()); put(subs[0]!, VIA.flags1, (get(subs[0]!, VIA.flags1) ?? 0) | FLAG.tentTop | FLAG.tentBottom); return [{ storage: q.src.storage, index: q.src.index, after: { tag: rec.tag, subs } }]; }))));
  const report = runDrc(doc);
  return { doc, plan, layers, left: placed.left, unnamed, run, open: connections(doc).length, faults: report.violations.filter((v) => v.kind !== 'UnRoutedNet'), tries: 1, ms: 0 };
}

const lies = (p: { rotation: number; top: { w: number; h: number } }) => (Math.abs((((p.rotation % 180) + 180) % 180) - 90) < 1 ? { w: p.top.h, h: p.top.w } : p.top);
/** A chip's ground pins straight in to its ground pad, where nothing stands between: they need no via of their own then. */
function groundSpokes(doc: PcbDocument): TrackFields[] {
  const out: TrackFields[] = [], gnd = doc.nets.findIndex((n) => n.name === 'GND'), width = toUnits(0.2), gap = toUnits(0.17); if (gnd < 0) return out;
  doc.components.forEach((c, i) => {
    if (!/^U\d/.test(c.designator)) return;
    const pads = doc.prims.flatMap((p) => (p.kind === 'pad' && p.component === i && !p.hole ? [{ net: p.net, at: p.at, ...lies(p) }] : [])), big = pads.filter((p) => p.net === gnd && Math.min(p.w, p.h) >= toUnits(0.7) && p.w * p.h > 3 * pads.reduce((a, q) => a + q.w * q.h, 0) / pads.length); if (big.length !== 1) return;
    const e = big[0]!;
    for (const p of pads) {
      if (p === e || p.net !== gnd || Math.min(p.w, p.h) < width - 1) continue;
      const dx = e.at.x - p.at.x, dy = e.at.y - p.at.y, b: Vec2 | null = Math.abs(dy) < e.h / 2 - width ? { x: e.at.x - Math.sign(dx) * (e.w / 2 - width), y: p.at.y } : Math.abs(dx) < e.w / 2 - width ? { x: p.at.x, y: e.at.y - Math.sign(dy) * (e.h / 2 - width) } : null; if (!b) continue;
      const box = { x0: Math.min(b.x, p.at.x) - width / 2 - gap, x1: Math.max(b.x, p.at.x) + width / 2 + gap, y0: Math.min(b.y, p.at.y) - width / 2 - gap, y1: Math.max(b.y, p.at.y) + width / 2 + gap };
      if (pads.some((q) => q !== p && q !== e && q.net !== gnd && q.at.x + q.w / 2 > box.x0 && q.at.x - q.w / 2 < box.x1 && q.at.y + q.h / 2 > box.y0 && q.at.y - q.h / 2 < box.y1)) continue;
      out.push({ layer: L.TOP, a: p.at, b: { x: Math.round(b.x), y: Math.round(b.y) }, width, net: gnd });
    }
  });
  return out;
}

/** How far two tracks' middles are from one another. */
const segmentGap = (a: Vec2, b: Vec2, c: Vec2, d: Vec2): number => {
  const side = (p: Vec2, q: Vec2, r: Vec2) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0 ? 0 : Math.min(distToSegment(a, c, d), distToSegment(b, c, d), distToSegment(c, a, b), distToSegment(d, a, b));
};
/** On a chip of less than 0.45 mm pitch, where every way out is taken, and on a small one of narrow pins: a supply pin straight to the capacitor that stands by it, before any other track. (On others the router brings the supply to the capacitor first by itself, supplyPins.ts.) */
function toCapacitors(doc: PcbDocument, plan: BoardPlan): TrackFields[] {
  const out: TrackFields[] = [], gap = toUnits(0.17), of = new Map(doc.components.map((c, i) => [c.designator, i])), gnd = doc.nets.findIndex((n) => n.name === 'GND');
  const pads = doc.prims.flatMap((p) => (p.kind === 'pad' ? [{ net: p.net, at: p.at, comp: p.component, name: p.name, ...lies(p) }] : []));
  const near = (a: Vec2, b: Vec2, w: number, net: number): boolean => pads.some((q) => q.net !== net && [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1].some((t) => { const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t; return Math.hypot(Math.max(0, Math.abs(x - q.at.x) - q.w / 2), Math.max(0, Math.abs(y - q.at.y) - q.h / 2)) < w / 2 + gap; }))
    || out.some((s) => s.net !== net && segmentGap(a, b, s.a, s.b) < (w + s.width) / 2 + gap);
  const fine = new Set(doc.components.flatMap((_, i) => { const own = pads.filter((p) => p.comp === i); return (own.length > 16 ? own.some((p, k) => own.some((q, l) => l > k && Math.hypot(p.at.x - q.at.x, p.at.y - q.at.y) < toUnits(0.45))) : own.length > 5 && own.some((p) => Math.min(p.w, p.h) < toUnits(0.35))) ? [i] : []; }));
  for (const n of [...plan.layout.near].sort((a, b) => a.mm - b.mm)) {
    const dash = n.to.lastIndexOf('-'), chip = of.get(n.to.slice(0, dash)), cap = of.get(n.part); if (n.mm > 2.5 || dash < 0 || !/^C\d/.test(n.part) || chip === undefined || cap === undefined || !fine.has(chip)) continue;
    const pin = pads.find((q) => q.comp === chip && q.name === n.to.slice(dash + 1)), end = pin && pads.find((q) => q.comp === cap && q.net === pin.net); if (!pin || !end || pin.net === NO_NET || pin.net === gnd) continue;
    const a = pin.at, b = end.at, dx = b.x - a.x, dy = b.y - a.y, w = Math.min(toUnits(0.3), pin.w, pin.h), m = Math.min(Math.abs(dx), Math.abs(dy)), s = { x: Math.sign(dx) * m, y: Math.sign(dy) * m }; if (Math.hypot(dx, dy) > toUnits(5)) continue;
    const way = [{ x: b.x - s.x, y: b.y - s.y }, { x: a.x + s.x, y: a.y + s.y }].map((c) => [a, c, b]).find((c) => !near(c[0]!, c[1]!, w, pin.net) && !near(c[1]!, c[2]!, w, pin.net)); if (!way) continue;
    for (const [p, q] of [[way[0]!, way[1]!], [way[1]!, way[2]!]] as const) if (Math.hypot(q.x - p.x, q.y - p.y) > 100) out.push({ layer: L.TOP, a: p, b: { x: Math.round(q.x), y: Math.round(q.y) }, width: w, net: pin.net });
  }
  return out;
}

/** Vias in the pads that carry a chip's heat away to the ground on the other side: in a grid over a large pad, or between small ones of one field. */
function coolingVias(doc: PcbDocument): ViaFields[] {
  const out: ViaFields[] = [], gnd = doc.nets.findIndex((n) => n.name === 'GND'), D = toUnits(0.6), H = toUnits(0.3), pitch = toUnits(1.1); if (gnd < 0) return out;
  doc.components.forEach((c, i) => {
    if (!/^U\d/.test(c.designator)) return;
    const pads = doc.prims.flatMap((p) => (p.kind === 'pad' && p.component === i && !p.hole ? [p] : [])), mid = { x: pads.reduce((a, p) => a + p.at.x, 0) / pads.length, y: pads.reduce((a, p) => a + p.at.y, 0) / pads.length };
    const size = lies, add = (x: number, y: number) => out.push({ at: { x: Math.round(x), y: Math.round(y) }, diameter: D, hole: H, net: gnd });
    // One large pad: as many as stand in it
    for (const p of pads) { const s = size(p); if (p.net !== gnd || Math.min(s.w, s.h) < toUnits(0.85) || s.w * s.h < toUnits(1.3) * toUnits(1)) continue; if (Math.hypot(p.at.x - mid.x, p.at.y - mid.y) > toUnits(3)) continue;
      const nx = Math.max(1, Math.floor((s.w - D) / pitch) + 1), ny = Math.max(1, Math.floor((s.h - D) / pitch) + 1); for (let a = 0; a < nx; a++) for (let b = 0; b < ny; b++) add(p.at.x + (a - (nx - 1) / 2) * pitch, p.at.y + (b - (ny - 1) / 2) * pitch); }
    // A field of small ones of one name: where four of them meet
    const same = new Map<string, typeof pads>(); for (const p of pads) if (p.net === gnd) same.set(p.name, [...(same.get(p.name) ?? []), p]);
    for (const f of same.values()) if (f.length >= 9) { const xs = [...new Set(f.map((p) => Math.round(p.at.x / 1000)))].sort((a, b) => a - b), ys = [...new Set(f.map((p) => Math.round(p.at.y / 1000)))].sort((a, b) => a - b); for (let a = 1; a < xs.length; a++) for (let b = 1; b < ys.length; b++) add((xs[a - 1]! + xs[a]!) * 500, (ys[b - 1]! + ys[b]!) * 500); }
  });
  return out;
}

/** The end of a module that has no pads: how deep it is, and how wide the module (mm). */
function antennaOf(doc: PcbDocument, part: string): { deep: number; wide: number } | null {
  const f = partFacts(doc).find((x) => x.designator === part), b = f?.box; if (!b) return null;
  const pads = doc.prims.flatMap((q) => (q.kind === 'pad' && q.component === f!.index ? [q] : [])), half = (k: 'x' | 'y') => pads.map((q) => ({ lo: q.at[k] - Math.min(q.top.w, q.top.h) / 2, hi: q.at[k] + Math.min(q.top.w, q.top.h) / 2 }));
  const x = half('x'), y = half('y'), mm = toUnits(1), sides = [
    { deep: Math.min(...x.map((q) => q.lo)) - b.minX, wide: b.maxY - b.minY }, { deep: b.maxX - Math.max(...x.map((q) => q.hi)), wide: b.maxY - b.minY },
    { deep: Math.min(...y.map((q) => q.lo)) - b.minY, wide: b.maxX - b.minX }, { deep: b.maxY - Math.max(...y.map((q) => q.hi)), wide: b.maxX - b.minX }].sort((p, q) => q.deep - p.deep)[0]!;
  return { deep: sides.deep / mm, wide: sides.wide / mm };
}
/** Beside the antenna nothing stands: a strip on each side of the module, as deep as its antenna. */
const BESIDE = 4;
function besideAntenna(doc: PcbDocument, plan: BoardPlan, at: (x: number, y: number) => Vec2): [Vec2, Vec2][] {
  const e = plan.layout.edges.find((x) => x.part === plan.antenna)!, cx = e.along * plan.w, a = antennaOf(doc, plan.antenna!); if (!a) return [];
  const in0 = a.wide / 2 + 0.6, y0 = plan.h - a.deep - 0.6; return [[at(cx - in0 - BESIDE, y0), at(cx - in0, plan.h)], [at(cx + in0, y0), at(cx + in0 + BESIDE, plan.h)]];
}
/** No copper under the antenna, nor beside it. */
function underAntenna(doc: PcbDocument, part: string, corner: Vec2): [Vec2, Vec2] | null {
  const f = partFacts(doc).find((x) => x.designator === part), a = antennaOf(doc, part); if (!f?.box || !a) return null;
  return [{ x: f.box.minX - toUnits(BESIDE), y: f.box.maxY - toUnits(a.deep - 0.4) }, { x: f.box.maxX + toUnits(BESIDE), y: corner.y }];
}
