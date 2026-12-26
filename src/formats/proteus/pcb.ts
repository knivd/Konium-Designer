/**
 * Proteus boards as the desktop software's: the copper layers in use and the stack-up, the board's edge as
 * the board shape (its pieces joined, the closed ones inside it cut-outs), the parts with their
 * packages' drawings and the pads the board itself keeps for them, pad styles of every kind (round,
 * square, DIL, edge, polygon, stacks; slots; mask gap and paste), lone pads, vias, tracks, zones as
 * polygon pours, drawings, texts and dimensions on the layers they are on, net classes and
 * clearances as rules, and the boxes Proteus draws its parts with in 3D as extruded bodies.
 */
import type { Vec2 } from '../../core/geom';
import { formatAltiumLength, mil, UNITS_PER_MM } from '../../core/units';
import { L, mechLayer, type LayerId } from '../../model/layers';
import type { PolyVertex } from '../../model/pcb';
import { footprintsFromBoard } from '../../model/pcbLib';
import { repourMany } from '../../model/pcbEdit';
import { PAD_SHAPE_KEY } from '../../model/padShapes';
import { newBoardRecord } from '../altium/board6';
import { applyStackLayers, assemblePcbDoc, type StackCopper, type StackDielectric } from '../altium/assemble';
import { encodeArc, encodeBody, encodePad, encodeRegion, encodeText, encodeTrack, encodeVia, layerToName, writePcbDoc, writeVertices, type PadFields } from '../altium/pcbdoc';
import { put as poke, VIA } from '../altium/pcbLayouts';
import type { FootprintDef } from '../altium/pcblib';
import type { PcbRawRecord } from '../altium/framing';
import { PropertyBag } from '../altium/props';
import { altiumFloat } from '../altium/pcbTransform';
import { newPolygonProps } from '../altium/polygonProps';
import { newRule } from '../altium/rules';
import { boardRules, chainLoops, uniqueIdFor } from '../kicad/board';
import { arcThrough } from '../kicad/schematic';
import { strokeTextWidth } from '../gerber/stroke';
import { count } from '../../core/words';
import { BOTTOM, DRILL, EDGE, lengthOf, netOfName, type PrBoard, type PrBoardPart, type PrPackage, type PrPad, type PrPadStyle } from './lyt';
import type { PrItem, PrStyle, PrText, Pt, Turn } from './read';

export interface ProteusPcb {
  bytes: Uint8Array; footprints: FootprintDef[]; warnings: string[]; notes: string[];
  /** Each part's pads ("R1.2") and the net the board has them on, as the board has it named. */ pins: Map<string, string>;
  stats: { layers: number; parts: number; pads: number; vias: number; tracks: number; zones: number; nets: number };
}

/** A placement: turned over (left to right) first, then turned, then moved. */
interface Pose extends Pt { angle: number; flip: boolean }
const poseOf = (t: Pt & Turn): Pose => ({ x: t.x, y: t.y, angle: t.turn + (t.mirror & 2 ? 180 : 0), flip: (t.mirror & 1) !== (t.mirror >> 1 & 1) });
const norm = (a: number): number => ((a % 360) + 360) % 360;
function rot(q: Pt, deg: number): Pt {
  const k = norm(deg) / 90;
  if (Number.isInteger(k)) return k === 0 ? { ...q } : k === 1 ? { x: -q.y, y: q.x } : k === 2 ? { x: -q.x, y: -q.y } : { x: q.y, y: -q.x };
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return { x: q.x * c - q.y * s, y: q.x * s + q.y * c };
}
const put = (p: Pose, q: Pt): Pt => { const r = rot({ x: p.flip ? -q.x : q.x, y: q.y }, p.angle); return { x: p.x + r.x, y: p.y + r.y }; };
const onto = (p: Pose, q: Pose): Pose => ({ ...put(p, q), angle: p.angle + (p.flip ? -q.angle : q.angle), flip: p.flip !== q.flip });

/** A piece of a line, straight or round (anticlockwise from sa to ea about c), in the file's units. */
interface Edge { a: Pt; b: Pt; arc?: { c: Pt; r: number; sa: number; ea: number } }
const bez = (p: Pt[], t: number): Pt => { const u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t; return { x: a * p[0]!.x + b * p[1]!.x + c * p[2]!.x + d * p[3]!.x, y: a * p[0]!.y + b * p[1]!.y + c * p[2]!.y + d * p[3]!.y }; };
/** A Bézier curve as arcs where it is round (Proteus draws its arcs as quarters of one), as short lines where not. */
function bezEdges(p: Pt[], depth = 0): Edge[] {
  const a = p[0]!, b = p[3]!, arc = arcThrough(a, bez(p, 0.5), b), size = Math.hypot(b.x - a.x, b.y - a.y);
  if (arc && arc.r < 100 * size && [0.15, 0.3, 0.7, 0.85].every((t) => { const q = bez(p, t); return Math.abs(Math.hypot(q.x - arc.c.x, q.y - arc.c.y) - arc.r) < Math.max(200, arc.r * 0.004); })) return [{ a, b, arc: { c: arc.c, r: arc.r, sa: arc.start, ea: arc.end } }];
  if (depth >= 3 || size < 1000) return [{ a, b }];
  const m = (q: Pt, r: Pt): Pt => ({ x: (q.x + r.x) / 2, y: (q.y + r.y) / 2 }), p01 = m(p[0]!, p[1]!), p12 = m(p[1]!, p[2]!), p23 = m(p[2]!, p[3]!), l = m(p01, p12), r = m(p12, p23), c = m(l, r);
  return [...bezEdges([a, p01, l, c], depth + 1), ...bezEdges([c, r, p23, b], depth + 1)];
}
/** A drawing's lines, a list to a piece. A whole circle is two halves. */
function edgesOf(it: PrItem): Edge[][] {
  switch (it.kind) {
    case 'line': return [[{ a: it.a, b: it.b }]];
    case 'box': { const c = [{ x: 0, y: 0 }, { x: it.w, y: 0 }, { x: it.w, y: it.h }, { x: 0, y: it.h }].map((q) => put(poseOf({ ...it.at, turn: it.turn, mirror: it.mirror }), q)); return [c.map((a, i) => ({ a, b: c[(i + 1) % 4]! }))]; }
    case 'circle': { const e = { x: it.at.x + it.r, y: it.at.y }, w = { x: it.at.x - it.r, y: it.at.y }; return [[{ a: e, b: w, arc: { c: it.at, r: it.r, sa: 0, ea: 180 } }, { a: w, b: e, arc: { c: it.at, r: it.r, sa: 180, ea: 0 } }]]; }
    case 'curve': return [bezEdges(it.pts)];
    case 'path': return pathEdges(it.pts);
    default: return [];
  }
}
function pathEdges(pts: (Pt & { how: number })[]): Edge[][] {
  const out: Edge[][] = [];
  for (let i = 0; i < pts.length; i++) {
    const q = pts[i]!;
    if (q.how === 0 || !i) { out.push([]); continue; }
    const from = pts[i - 1]!;
    if (q.how === 2 && i + 2 < pts.length) { out.at(-1)!.push(...bezEdges([from, q, pts[i + 1]!, pts[i + 2]!])); i += 2; } else if (from.x !== q.x || from.y !== q.y) out.at(-1)!.push({ a: from, b: q });
  }
  return out.filter((l) => l.length);
}
const placeEdge = (p: Pose, e: Edge): Edge => {
  const a = put(p, e.a), b = put(p, e.b);
  if (!e.arc) return { a, b };
  // (turned over, an arc runs the other way: its ends change places)
  const { c, r, sa, ea } = e.arc, at = (d: number): number => norm(p.flip ? 180 - d + p.angle : d + p.angle);
  return { a, b, arc: { c: put(p, c), r, sa: p.flip ? at(ea) : at(sa), ea: p.flip ? at(sa) : at(ea) } };
};
/** Lines in a row as points round them (arcs in steps of 6° or less). */
function ringOf(edges: Edge[]): Pt[] {
  const out: Pt[] = [];
  for (const e of edges) {
    out.push(e.a);
    if (!e.arc) continue;
    const { c, r, sa, ea } = e.arc, on = (d: number): Pt => ({ x: c.x + r * Math.cos((d * Math.PI) / 180), y: c.y + r * Math.sin((d * Math.PI) / 180) });
    const span = norm(ea - sa) || 360, k = Math.max(2, Math.ceil(span / 6)), s = on(sa), fwd = Math.hypot(s.x - e.a.x, s.y - e.a.y) <= Math.hypot(s.x - e.b.x, s.y - e.b.y);
    for (let j = 1; j < k; j++) out.push(on(fwd ? sa + (span * j) / k : ea - (span * j) / k));
  }
  return out;
}
const areaOf = (r: Pt[]): number => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j]!.x * r[i]!.y - r[i]!.x * r[j]!.y; return Math.abs(a / 2); };

/** What a pad style is on one layer. */
interface Look { shape: PadFields['shape']; w: number; h: number; cornerPct?: number; ring?: Pt[]; guard: number; flags: number }
/** Proteus's capitals are 0.604 of a text's height, and its letters 5/6 of it apart [measured on its own prints]. */
const CAPS = 0.604;

export function convertProteusPcb(b: PrBoard, stem: string, opts: { /** The sheets' name for a net, by its pins ("R1.2") and as the board has it. */ netName?: (pins: string[], own: string) => string | undefined; /** A pad's name as the sheets write the pin's number. */ padName?: (ref: string, name: string) => string; fileName?: string } = {}): ProteusPcb {
  const warnings: string[] = [], notes: string[] = [], tally = new Map<string, number>();
  const warnOnce = (w: string): void => { if (!warnings.includes(w)) warnings.push(w); };
  const skip = (what: string): void => { tally.set(what, (tally.get(what) ?? 0) + 1); };

  /* ── layers ── */
  const used = new Set<number>();
  for (const t of [...b.tracks, ...b.zones, ...b.drawings, ...b.dimensions]) if (t.layer > 0 && t.layer < BOTTOM) used.add(t.layer);
  for (const p of [...b.pads, ...b.parts.flatMap((c) => c.pads)]) if (p.layer > 0 && p.layer < BOTTOM) used.add(p.layer);
  const listed = b.stack.filter((l) => l.kind === 1 && l.layer <= BOTTOM).map((l) => l.layer);
  const inner = listed.length >= 2 ? listed.filter((l) => l > 0 && l < BOTTOM) : [...used].sort((x, y) => x - y);
  for (const l of used) if (!inner.includes(l)) inner.push(l);
  const copper = new Map<number, LayerId>([[0, L.TOP], [BOTTOM, L.BOTTOM], ...inner.map((l, i): [number, LayerId] => [l, (L.MID1 + i) as LayerId])]);
  const order = [0, ...inner, BOTTOM];
  const mechNames = new Map<number, string>();
  const mech = (n: number, name: string): LayerId => { if (!mechNames.has(n)) mechNames.set(n, name); return mechLayer(n) as LayerId; };
  interface On { layer: LayerId; keepout?: boolean; copper?: boolean }
  /** A layer of the board's as one here. */
  const layerOf = (l: number): On => {
    const c = copper.get(l);
    if (c !== undefined) return { layer: c, copper: true };
    switch (l) {
      case 16: return { layer: L.TOP_OVERLAY };
      case 17: return { layer: L.BOTTOM_OVERLAY };
      case 18: return { layer: L.TOP_SOLDER };
      case 19: return { layer: L.BOTTOM_SOLDER };
      case 20: return { layer: L.TOP_PASTE };
      case 21: return { layer: L.BOTTOM_PASTE };
      case 27: return { layer: L.KEEPOUT, keepout: true };
      default: return { layer: mech(l >= 22 && l <= 26 ? l - 21 : l === EDGE ? 6 : l === DRILL ? 7 : l === 30 ? 8 : 9, b.names[l] ?? `Layer ${l}`) };
    }
  };

  /* ── places: Proteus's origin is the origin here, 1000 mil in from the sheet's corner past what lies left of or below it ── */
  const own = (s: PrStyle): PrStyle => {
    const g = s.name ? b.styles.get(s.name.trim().toUpperCase()) : undefined, f = s.follows;
    return g ? { ...s, line: f & 1 ? g.line : s.line, width: f & 2 ? g.width : s.width, fill: f & 8 ? g.fill : s.fill } : s;
  };
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const see = (q: Pt): void => { box.x0 = Math.min(box.x0, q.x); box.y0 = Math.min(box.y0, q.y); box.x1 = Math.max(box.x1, q.x); box.y1 = Math.max(box.y1, q.y); };
  for (const p of b.parts) { see(p); p.pads.forEach(see); }
  for (const p of b.pads) see(p);
  for (const t of b.tracks) t.pts.forEach(see);
  for (const z of b.zones) z.pts.forEach(see);
  for (const d of b.drawings) for (const l of edgesOf(d.item)) for (const e of l) see(put(poseOf(d), e.a));
  if (!Number.isFinite(box.x0)) Object.assign(box, { x0: 0, y0: 0, x1: 0, y1: 0 });
  const K = UNITS_PER_MM / 100_000, x0 = Math.min(box.x0, b.origin.x), y0 = Math.min(box.y0, b.origin.y);
  const len = (v: number): number => Math.max(0, Math.round(v * K));
  const P = (q: Pt): Vec2 => ({ x: Math.round(mil(1000) + (q.x - x0) * K), y: Math.round(mil(1000) + (q.y - y0) * K) });
  const PE = (e: Edge): { a: Vec2; b: Vec2; arc?: { c: Vec2; r: number; sa: number; ea: number } } => ({ a: P(e.a), b: P(e.b), ...(e.arc ? { arc: { c: P(e.arc.c), r: Math.round(e.arc.r * K), sa: e.arc.sa, ea: e.arc.ea } } : {}) });

  /* ── nets, named as the sheets name them ── */
  const pkgOf = (c: PrBoardPart): PrPackage | undefined => b.packages.get(c.pkg);
  const padName = (c: PrBoardPart, i: number): string => { const k = pkgOf(c), n = k && k.pads.length === c.pads.length ? k.pads[i]!.name : String(i + 1); return opts.padName?.(c.ref.text, n) ?? n; };
  const pins = new Map<string, string>(), pinsOf = new Map<string, string[]>();
  for (const c of b.parts) c.pads.forEach((p, i) => {
    if (!c.ref.text) return;
    const pin = `${c.ref.text}.${padName(c, i)}`;
    pins.set(pin, p.net);
    if (p.net) pinsOf.set(p.net, [...(pinsOf.get(p.net) ?? []), pin]);
  });
  const nets: string[] = [], index = new Map<string, number>(), taken = new Set<string>(), classOf = new Map<string, string[]>();
  const netOf = (raw: string): number | undefined => {
    if (!raw) return undefined;
    const had = index.get(raw);
    if (had !== undefined) return had;
    const { name, cls } = netOfName(raw), plain = opts.netName?.(pinsOf.get(raw) ?? [], raw) || name.replace(/^#/, 'N');
    let nm = plain;
    for (let k = 2; taken.has(nm.toUpperCase()); k++) nm = `${plain}_${k}`;
    taken.add(nm.toUpperCase());
    index.set(raw, nets.length);
    if (cls) classOf.set(cls, [...(classOf.get(cls) ?? []), nm]);
    return nets.push(nm) - 1;
  };
  for (const c of b.parts) for (const p of c.pads) netOf(p.net);
  for (const t of [...b.pads, ...b.zones, ...b.vias, ...b.tracks]) netOf(t.net);

  const comps: PropertyBag[] = [], polygons: PropertyBag[] = [];
  const pads: PcbRawRecord[] = [], tracks: PcbRawRecord[] = [], arcs: PcbRawRecord[] = [], vias: PcbRawRecord[] = [], regions: PcbRawRecord[] = [], texts: PcbRawRecord[] = [], bodies: PcbRawRecord[] = [];
  const keep = (rec: PcbRawRecord, on: On): PcbRawRecord => { if (on.keepout) rec.subs[0]![2] = 2; return rec; };

  /* ── drawing ── */
  const lineOf = (e: Edge, on: On, width: number, owner?: number, net?: number): void => {
    const q = PE(e), w = Math.max(1, width);
    if (q.arc && q.arc.r > 0) arcs.push(keep(encodeArc({ layer: on.layer, c: q.arc.c, r: q.arc.r, start: q.arc.sa, end: q.arc.ea, width: w, net, component: owner }), on));
    else if (q.a.x !== q.b.x || q.a.y !== q.b.y) tracks.push(keep(encodeTrack({ layer: on.layer, a: q.a, b: q.b, width: w, net, component: owner }), on));
  };
  const fill = (ring: Pt[], on: On, owner?: number, net?: number): void => { if (ring.length >= 3) regions.push(keep(encodeRegion({ layer: on.layer, outline: ring.map(P), net, component: owner }), on)); };
  /** A text at its point: its lines, how it reads there. */
  const textAt = (text: string, on: On, at: Pose, just: number, height: number, owner?: number, role?: 'designator' | 'comment'): void => {
    const h = Math.max(mil(4), len(Math.abs(height) * CAPS)), pitch = len(Math.abs(height)), pen = Math.min(Math.max(mil(1), len(b.pen || 20_320)), Math.round(h * 0.3)), lines = text.split(/\r?\n/);
    const a = (at.angle * Math.PI) / 180, u = { x: Math.cos(a), y: Math.sin(a) }, dir = at.flip ? -1 : 1, p = P(at), block = h + (lines.length - 1) * pitch;
    const layer = on.layer;
    lines.forEach((line, i) => {
      if (!line.trim() && !(role && i === 0)) return;
      const w = strokeTextWidth(line, h), along = (just & 2 ? w / 2 : just & 1 ? w : 0) * dir, up = (lines.length - 1 - i) * pitch - (just & 8 ? block / 2 : just & 4 ? block : 0);
      texts.push(encodeText({ layer, at: { x: Math.round(p.x - along * u.x - up * u.y), y: Math.round(p.y - along * u.y + up * u.x) }, height: h, text: line, rotation: norm(at.angle), strokeWidth: pen, mirrored: at.flip, component: owner, isDesignator: role === 'designator' && i === 0, isComment: role === 'comment' && i === 0 }));
    });
  };
  const drawItem = (it: PrItem, at: Pose, on: On, owner?: number, depth = 0): void => {
    if (it.kind === 'symbol') {
      // (the marks an origin, a pin or a text is placed by are not drawn)
      if (/^(\$MKR|ORIGIN$|REFERENCE$|VALUE$|PIN(NAME|NUM)?$)/i.test(it.name)) return;
      const s = b.symbols.get(it.name);
      if (!s || depth > 5) { skip('symbols whose drawing is not in the file'); return; }
      for (const x of s) drawItem(x, onto(at, poseOf({ ...it.at, turn: it.turn, mirror: it.mirror })), on, owner, depth + 1);
      return;
    }
    if (it.kind === 'text') {
      if (it.text.trim()) textAt(it.text, on, onto(at, poseOf({ ...it.at, turn: it.turn, mirror: it.mirror })), it.just, it.height, owner);
      return;
    }
    const st = own(it.style), all = edgesOf(it).map((l) => l.map((e) => placeEdge(at, e)));
    if (st.fill !== 1 && it.kind !== 'line') for (const l of all) fill(ringOf(l), on, owner);
    if (st.line !== 5) {
      if (it.kind === 'circle') lineOf({ a: all[0]![0]!.a, b: all[0]![0]!.a, arc: { ...all[0]![0]!.arc!, sa: 0, ea: 360 } }, on, len(st.width), owner);
      else for (const l of all) for (const e of l) lineOf(e, on, len(st.width), owner);
    }
  };

  /* ── pads ── */
  const styleNamed = new Map(b.padStyles.map((s) => [s.name, s]));
  const lookOf = (s: PrPadStyle): Look | null => {
    const g = { guard: s.guard, flags: s.flags };
    if (s.kind === 'poly') {
      const xs = (s.pts ?? []).map((q) => q.x), ys = (s.pts ?? []).map((q) => q.y);
      return xs.length < 3 ? null : { shape: 'rect', w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), ring: s.pts!, ...g };
    }
    if (s.w <= 0 || s.h <= 0) return null;
    if (s.kind === 'round' || s.kind === 'smdRound' || s.kind === 'via') return { shape: 'round', w: s.w, h: s.h, ...g };
    const pct = Math.min(100, Math.round((200 * s.radius) / Math.min(s.w, s.h)));
    return pct > 0 ? { shape: 'roundrect', cornerPct: pct, w: s.w, h: s.h, ...g } : { shape: 'rect', w: s.w, h: s.h, ...g };
  };
  interface Stack { top: Look | null; mid: Look | null; bot: Look | null; hole: number; slot?: { w: number; h: number } }
  const stacks = new Map<PrPadStyle, Stack>();
  const stackOf = (s: PrPadStyle): Stack => {
    const had = stacks.get(s);
    if (had) return had;
    let out: Stack;
    if (!s.layers) { const k = lookOf(s); out = { top: k, mid: k, bot: k, hole: s.hole }; } else {
      const on = (i: number): Look | null => { const n = s.layers![i], q = n ? styleNamed.get(n) : undefined; return q ? lookOf(q) : null; };
      out = { top: on(0), mid: order.slice(1, -1).map(on).find((x) => x) ?? (inner.length ? null : on(0)), bot: on(BOTTOM), hole: s.slot ? Math.min(s.slot.w, s.slot.h) : s.hole, slot: s.slot };
    }
    stacks.set(s, out);
    return out;
  };
  // The mask's gap: the commonest is the rule's, any other a pad's own
  const gaps = new Map<number, number>();
  for (const p of [...b.pads, ...b.parts.flatMap((c) => c.pads), ...b.vias]) { const s = b.padStyles[p.style], k = s && (stackOf(s).top ?? stackOf(s).bot); if (k && !(k.flags & 1) && !k.ring) gaps.set(k.guard, (gaps.get(k.guard) ?? 0) + 1); }
  const maskGap = [...gaps].sort((p, q) => q[1] - p[1] || p[0] - q[0])[0]?.[0] ?? 12_700;
  let nPads = 0;
  /** A pad: `turn` is its copper's turn, `flip` whether that is seen from below. */
  const padInto = (p: PrPad, name: string, turn: number, flip: boolean, owner?: number, jumper?: number): void => {
    const style = b.padStyles[p.style];
    if (!style) { skip('pads whose style is not in the file'); return; }
    const st = stackOf(style), net = netOf(p.net), at = P(p), rotation = norm(turn);
    nPads++;
    if (p.layer === DRILL) { const d = len(st.hole || style.w); pads.push(encodePad({ name, layer: L.MULTI, at, w: d, h: d, shape: 'round', hole: d, plated: false, component: owner })); return; }
    const all = p.layer < 0, look = (all ? st.top ?? st.bot : p.layer === BOTTOM ? st.bot ?? st.top : p.layer === 0 ? st.top ?? st.bot : st.mid ?? st.top);
    if (!look) { skip('pads of no size'); return; }
    const mask = (k: Look): number | undefined => (k.flags & 1 ? -len(Math.max(k.w, k.h)) : k.guard === maskGap ? undefined : len(k.guard)), paste = (k: Look): number | undefined => (k.flags & 4 ? -len(Math.max(k.w, k.h)) : undefined);
    const ringAt = (k: Look, grow = 0): Vec2[] => grown(k.ring!, grow).map((q) => { const r = rot({ x: flip ? -q.x : q.x, y: q.y }, turn); return P({ x: p.x + r.x, y: p.y + r.y }); });
    /** A pad of a shape of its own: a small round one to hold it, and its copper and openings as regions that belong to it. */
    const shaped = (k: Look, layers: LayerId[], hole: number): void => {
      const d = Math.max(mil(2), Math.round(len(Math.min(k.w, k.h)) / 3), hole + 1);
      pads.push(encodePad({ name, layer: layers.length > 1 ? L.MULTI : layers[0]!, at, w: d, h: d, shape: 'round', rotation, hole: hole || undefined, net, component: owner, jumper }));
      for (const l of layers) {
        regions.push(encodeRegion({ layer: l, outline: ringAt(k), net, component: owner, extra: { [PAD_SHAPE_KEY]: name } }));
        const top = l === L.TOP;
        if (!top && l !== L.BOTTOM) continue;
        if (!(k.flags & 1)) regions.push(encodeRegion({ layer: top ? L.TOP_SOLDER : L.BOTTOM_SOLDER, outline: ringAt(k, k.guard), component: owner, extra: { [PAD_SHAPE_KEY]: name } }));
        if (!hole && !(k.flags & 4)) regions.push(encodeRegion({ layer: top ? L.TOP_PASTE : L.BOTTOM_PASTE, outline: ringAt(k), component: owner, extra: { [PAD_SHAPE_KEY]: name } }));
      }
    };
    const plain = (k: Look): { w: number; h: number; shape: PadFields['shape'] } => ({ w: len(k.w), h: len(k.h), shape: k.shape });
    const hole = len(st.hole), outer = p.layer === 0 || p.layer === BOTTOM;
    // A pad with a hole whose copper is on one side only is a through pad with none on the others
    const side: Stack = all || !outer ? st : { ...st, top: p.layer === 0 ? look : null, mid: null, bot: p.layer === BOTTOM ? look : null };
    if (!all && (!hole || !outer || look.ring)) {
      const layer = copper.get(p.layer) ?? L.TOP;
      if (hole) warnOnce(look.ring ? 'Polygon pads with a hole that are on one copper layer only are there without the hole' : 'Pads with a hole that are on an inner copper layer only are there without the hole');
      if (look.ring) shaped(look, [layer], 0); else pads.push(encodePad({ name, layer, at, ...plain(look), cornerPct: look.cornerPct, rotation, net, component: owner, jumper, solderExpansion: mask(look), pasteExpansion: paste(look) }));
      return;
    }
    if (!hole) {
      // No hole and on both sides (an edge connector's finger): a pad to a side
      for (const [k, layer] of [[st.top, L.TOP], [st.bot, L.BOTTOM]] as const) if (k) { if (k.ring) shaped(k, [layer], 0); else pads.push(encodePad({ name, layer, at, ...plain(k), cornerPct: k.cornerPct, rotation, net, component: owner, jumper, solderExpansion: mask(k), pasteExpansion: paste(k) })); }
      return;
    }
    if (look.ring) { shaped(look, [L.TOP, ...inner.map((l) => copper.get(l)!), L.BOTTOM], hole); return; }
    const slot = st.slot && Math.abs(st.slot.w - st.slot.h) > 100 ? { length: len(Math.max(st.slot.w, st.slot.h)), rotation: st.slot.h > st.slot.w ? 90 : 0 } : undefined;
    const least = (k: Look | null): { w: number; h: number; shape: PadFields['shape'] } => (k ? { ...plain(k), w: Math.max(len(k.w), hole), h: Math.max(len(k.h), hole) } : { w: hole, h: hole, shape: 'round' as const });
    const [top, mid, bot] = [least(side.top), inner.length ? least(side.mid) : least(side.top), least(side.bot)], same = (x: typeof top, y: typeof top): boolean => x.w === y.w && x.h === y.h && x.shape === y.shape;
    // (a pad no wider than its hole has no copper: a hole that is not plated)
    const plated = Math.max(look.w, look.h) > st.hole || !!slot;
    pads.push(encodePad({ name, layer: L.MULTI, at, ...top, ...(same(top, mid) && same(top, bot) ? {} : { mid, bot }), cornerPct: look.cornerPct, rotation, hole, slot, plated, net: plated ? net : undefined, component: owner, jumper, solderExpansion: mask(look) }));
  };

  /* ── the parts ── */
  const several: string[] = [];
  const silk = (flip: boolean): On => ({ layer: flip ? L.BOTTOM_OVERLAY : L.TOP_OVERLAY });
  for (const c of b.parts) {
    const k = pkgOf(c), at = poseOf(c), ci = comps.length, pos = P(c), ref = c.ref.text || `NoRef${ci + 1}`, value = c.value.text;
    const body = k ? bodyOf(k) : null;
    comps.push(PropertyBag.from({
      LAYER: at.flip ? 'BOTTOM' : 'TOP', PATTERN: c.pkg, SOURCEDESIGNATOR: ref, SOURCEFOOTPRINTLIBRARY: `${stem}.PcbLib`, X: formatAltiumLength(pos.x), Y: formatAltiumLength(pos.y), ROTATION: altiumFloat(norm(at.flip ? at.angle + 180 : at.angle)),
      NAMEON: c.ref.shown && c.ref.text ? 'TRUE' : 'FALSE', COMMENTON: c.value.shown && value ? 'TRUE' : 'FALSE', LOCKED: 'FALSE', COMPONENTKIND: 0, SOURCELIBREFERENCE: '', SOURCEUNIQUEID: c.ref.text ? `\\${uniqueIdFor(`proteus:${stem}:${c.ref.text}`)}` : '',
      FOOTPRINTDESCRIPTION: /\{DESC=([^}]*)\}/.exec(k?.props ?? '')?.[1]?.trim() ?? '', ...(body ? { HEIGHT: formatAltiumLength(len(body.top)) } : {}),
    }));
    if (k && k.pads.length !== c.pads.length) warnOnce('Parts whose package has another number of pads than the part placed: their pads are numbered in order');
    // Proteus takes pads of one number for joined inside the part. Here they have one Jumper ID, which joins them in a part of type Jumper
    const names = c.pads.map((_, i) => padName(c, i)), twice = [...new Set(names.filter((n, i) => n && names.indexOf(n) !== i))];
    if (names.some((n, i) => twice.includes(n) && c.pads[i]!.layer < 0 && c.pads[i]!.net)) several.push(ref);
    c.pads.forEach((p, i) => { const own1 = p.turn - c.turn, j = twice.indexOf(names[i]!); padInto(p, names[i]!, at.flip ? at.angle - own1 : at.angle + own1, at.flip, ci, j >= 0 ? j + 1 : undefined); });
    if (!k) { warnOnce('Parts whose package is not in the file have their pads and no drawing'); }
    k?.lists.forEach((list, i) => {
      if (!list.length) return;
      // The lists seen in use: 0 the silk, 2 what keeps copper out, 3 the room the part takes; 1 is taken for the silk of the other side
      const on: On = i < 2 ? silk(at.flip !== (i === 1)) : i === 2 ? { layer: L.KEEPOUT, keepout: true } : i === 3 ? { layer: at.flip ? mech(16, 'Bottom Courtyard') : mech(15, 'Top Courtyard') } : { layer: mech(10, 'Package Drawings') };
      if (i > 3) warnOnce('Drawings of packages on other layers than silk, keepout and occupancy are on the mechanical layer Package Drawings');
      for (const it of list) drawItem(it, at, on, ci);
    });
    if (body) bodies.push(encodeBody({ component: ci, outline: body.ring.map((q) => P(put(at, q))), standoff: len(body.bottom), overall: len(body.top), colour: body.colour, bottom: at.flip, layer: at.flip ? mech(14, 'Bottom 3D Body') : mech(13, 'Top 3D Body') }));
    const label = (t: PrText, role: 'designator' | 'comment'): void => textAt(t.text || ' ', silk(poseOf(t).flip || at.flip), poseOf(t), t.just, t.height, ci, role);
    label({ ...c.ref, text: ref }, 'designator');
    label(c.value, 'comment');
  }
  if (several.length) notes.push(`${count(several.length, 'part')} with several pads of one number (${several.slice(0, 4).join(', ')}${several.length > 4 ? ' …' : ''}): Proteus takes them for joined inside the part; here a track joins them, or the part's Type set to Jumper`);
  for (const p of b.pads) padInto(p, p.pin || '0', p.turn, false);

  /* ── vias and tracks ── */
  for (const v of b.vias) {
    const s = b.padStyles[v.style], w = s?.w ?? 0;
    if (!s || w <= 0) { skip('vias whose style is not in the file'); continue; }
    if (s.kind === 'viaSquare' || s.kind === 'square') warnOnce('Square vias made round');
    // The copper layers it joins, a bit to a layer
    const span = v.layer < 0 && (v.layer & 0xffff) !== 0xffff && v.layer & 0xffff ? order.filter((l) => v.layer & (1 << l)) : [], ends = span.length > 1 ? { layerStart: copper.get(span[0]!)!, layerEnd: copper.get(span.at(-1)!)! } : {};
    const rec = encodeVia({ at: P(v), diameter: Math.max(len(w), len(s.hole) + 1), hole: len(s.hole), net: netOf(v.net), ...ends });
    const gap = s.flags & 1 ? -len(w) : s.guard === maskGap ? null : len(s.guard), sub = rec.subs[0]!;
    if (gap !== null && sub.length > VIA.maskMode.off) { poke(sub, VIA.maskTop, gap); poke(sub, VIA.maskMode, 2); }
    vias.push(rec);
  }
  let nTracks = 0;
  for (const t of b.tracks) {
    const layer = copper.get(t.layer)!, width = Math.max(1, len(b.traceStyles[t.style]?.width ?? 0)), net = netOf(t.net);
    if (!b.traceStyles[t.style]) skip('widths of tracks whose style is not in the file');
    for (let i = 1; i < t.pts.length; i++) { const p = P(t.pts[i - 1]!), q = P(t.pts[i]!); if (p.x !== q.x || p.y !== q.y) { tracks.push(encodeTrack({ layer, a: p, b: q, width, net })); nTracks++; } }
  }

  /* ── drawings, and the board's edge ── */
  const edges: Edge[] = [];
  for (const d of b.drawings) {
    const at = poseOf(d);
    if (d.layer === EDGE && d.item.kind !== 'text' && d.item.kind !== 'symbol') { for (const l of edgesOf(d.item)) edges.push(...l.map((e) => placeEdge(at, e))); continue; }
    drawItem(d.item, at, layerOf(d.layer));
  }
  for (const d of b.dimensions) {
    const on = layerOf(d.layer), w = len(own(d.style).width), dx = d.b.x - d.a.x, dy = d.b.y - d.a.y, n = Math.hypot(dx, dy);
    lineOf({ a: d.a, b: d.b }, on, w);
    if (n) d.arrows.forEach((yes, i) => { if (yes) for (const s of [25, -25]) { const e = i ? d.b : d.a, v = rot({ x: ((i ? -dx : dx) / n) * d.size, y: ((i ? -dy : dy) / n) * d.size }, s); lineOf({ a: e, b: { x: e.x + v.x, y: e.y + v.y } }, on, w); } });
    if (d.label.text.trim()) textAt(d.label.text, on, poseOf(d.label), d.label.just, d.label.height);
  }
  const loops = chainLoops(edges.map(PE), mil(0.5)).filter((l) => l.length >= 3 || l.some((v) => v.arc));
  const flat = (l: PolyVertex[]): Vec2[] => ringOf(l.map((v, i) => ({ a: v.p, b: l[(i + 1) % l.length]!.p, arc: v.arc }))).map((q) => ({ x: Math.round(q.x), y: Math.round(q.y) }));
  const rings = loops.map((l) => ({ l, ring: flat(l) })).map((x) => ({ ...x, area: areaOf(x.ring) })).sort((p, q) => q.area - p.area);
  let outline: PolyVertex[];
  if (rings.length) {
    outline = rings[0]!.l;
    let out = 0;
    for (const r of rings.slice(1)) { if (inside(r.ring[0]!, rings[0]!.ring)) regions.push(encodeRegion({ layer: L.MULTI, outline: r.ring, boardCutout: true })); else { out++; for (const v of r.l.map((q, i) => ({ a: q.p, b: r.l[(i + 1) % r.l.length]!.p, arc: q.arc }))) { const layer = mech(6, b.names[EDGE] ?? 'Board Edge'); if (v.arc) arcs.push(encodeArc({ layer, c: v.arc.c, r: v.arc.r, start: v.arc.sa, end: v.arc.ea, width: mil(8) })); else tracks.push(encodeTrack({ layer, a: v.a, b: v.b, width: mil(8) })); } } }
    if (out) warnings.push(`${count(out, 'closed outline')} outside the largest on the board's edge ${out === 1 ? 'is' : 'are'} on a mechanical layer: the board shape is the largest`);
  } else {
    warnings.push(edges.length ? 'The board\'s edge is not closed: the board shape is drawn round the contents' : 'The board has no edge drawn: the board shape is drawn round the contents');
    for (const e of edges) lineOf(e, layerOf(EDGE), mil(8));
    const lo = P({ x: box.x0, y: box.y0 }), hi = P({ x: box.x1, y: box.y1 }), m = mil(100);
    outline = [{ p: { x: lo.x - m, y: lo.y - m } }, { p: { x: hi.x + m, y: lo.y - m } }, { p: { x: hi.x + m, y: hi.y + m } }, { p: { x: lo.x - m, y: hi.y + m } }];
  }

  /* ── zones: the inner ones are poured first, so that the ones round them keep off ── */
  const width = (name: string, d: number): number => { const t = b.traceStyles.find((x) => x.name === name); return t && t.width > 0 ? t.width : d; };
  const pours: { index: number; name: string; clearance: number; relief: number; relieved: boolean; area: number }[] = [];
  for (const z of b.zones) {
    const ring = pathEdges(z.pts).map(ringOf).sort((p, q) => areaOf(q) - areaOf(p))[0]?.map(P), layer = copper.get(z.layer);
    if (!ring || ring.length < 3 || layer === undefined) { skip('zones of no outline'); continue; }
    if (z.fill === 0 && !z.net && !z.regions.length) { regions.push(encodeRegion({ layer, outline: ring, kind: 1 })); warnOnce('Empty zones are polygon cutouts'); continue; }
    if (z.fill > 1) warnOnce('Zones that are not solid are poured solid');
    const i = polygons.length, net = netOf(z.net), name = `${net !== undefined ? nets[net] : 'No Net'}_${i + 1}`, bag = newPolygonProps(layerToName(layer), net ?? 0xffff, name, i), pen = width(z.boundary, 25_400);
    writeVertices(bag, ring.map((p): PolyVertex => ({ p })));
    // (its copper is drawn with the boundary's pen: none of it is narrower)
    for (const [k2, v] of Object.entries({ TRACKWIDTH: formatAltiumLength(len(pen)), HATCHSTYLE: 'Solid', REMOVENECKS: 'TRUE', NECKWIDTHTHRESHOLD: formatAltiumLength(len(pen)) })) bag.set(k2, v);
    polygons.push(bag);
    pours.push({ index: i, name, clearance: z.clearance, relief: width(z.relief, 25_400), relieved: z.relieved, area: areaOf(ring) });
  }
  pours.slice().sort((p, q) => p.area - q.area || p.index - q.index).forEach((p, i) => polygons[p.index]!.set('POURINDEX', String(i)));

  /* ── classes and rules ── */
  const mm = (v: number): number => Math.round(v / 10) / 10_000, mmS = (v: number): string => `${mm(v)}mm`;
  const cl = b.clearances.find((c) => !c.cls) ?? b.clearances[0], gap = cl ? Math.min(cl.pad, cl.padTrace, cl.trace) : 25_400;
  const viaOf = (name: string): PrPadStyle | undefined => b.padStyles.find((s) => s.name === name && s.w > 0 && (s.kind === 'via' || s.kind === 'viaSquare'));
  const main = b.classes.find((c) => /^signal$/i.test(c.name)) ?? b.classes[0], sizes = (c: { trace: string; via: string } | undefined): { trackWidth?: number; viaDiameter?: number; viaDrill?: number } => { const w = c ? b.traceStyles.find((t) => t.name === c.trace)?.width : 0, v = c && viaOf(c.via); return { ...(w ? { trackWidth: mm(w) } : {}), ...(v ? { viaDiameter: mm(v.w), viaDrill: mm(v.hole) } : {}) }; };
  const widths = b.tracks.map((t) => b.traceStyles[t.style]?.width ?? 0).filter((w) => w > 0), holes = b.vias.map((v) => b.padStyles[v.style]).filter((s): s is PrPadStyle => !!s && s.w > 0);
  const base = sizes(main);
  const { rules, classes } = boardRules({
    clearance: mm(gap), ...base, minTrack: Math.min(mm(widths.reduce((p, q) => Math.min(p, q), Infinity)) || 0.127, base.trackWidth ?? 0.254, 0.254),
    minVia: Math.min(...holes.map((s) => mm(s.w)), base.viaDiameter ?? 1), minDrill: Math.min(...holes.map((s) => mm(s.hole)), base.viaDrill ?? 0.5),
    classes: [...classOf].map(([name, list]) => ({ name, nets: list, ...sizes(b.classes.find((c) => c.name === name)) })),
  }, nets, nets);
  const rule = (kind: string) => rules.find((r) => r.bag.get('RULEKIND') === kind && !/_/.test(r.bag.get('NAME') ?? ''));
  rule('SolderMaskExpansion')?.bag.set('EXPANSION', mmS(maskGap));
  rule('PasteMaskExpansion')?.bag.set('EXPANSION', '0mm');
  if (widths.length) rule('Width')?.bag.set('MAXLIMIT', mmS(Math.max(...widths, 100_000)));
  if (holes.length) rule('RoutingVias')?.bag.set('MAXWIDTH', mmS(Math.max(...holes.map((s) => s.w), 100_000)));
  if (cl && cl.edge > 0) { const r = newRule('BoardOutlineClearance', 'BoardOutlineClearance', 1); r.bag.set('GAP', mmS(cl.edge)); r.bag.set('GENERICCLEARANCE', mmS(cl.edge)); rules.push(r); }
  // (before the rest: a rule for two kinds of object, and those of the zones)
  const first = [] as typeof rules;
  const clear = (name: string, one: string, two: string, v: number): void => { const r = newRule('Clearance', name, first.length + 1); r.bag.set('SCOPE1EXPRESSION', one); r.bag.set('SCOPE2EXPRESSION', two); r.bag.set('GAP', mmS(v)); first.push(r); };
  const of = (list: string[]): string => list.map((n) => `InNamedPolygon('${n}')`).join(' or ');
  const by = <T>(key: (p: (typeof pours)[number]) => T): [T, string[]][] => { const m = new Map<T, string[]>(); for (const p of pours) m.set(key(p), [...(m.get(key(p)) ?? []), p.name]); return [...m]; };
  for (const [v, list] of by((p) => p.clearance)) if (v > 0 && v !== gap) clear(`Clearance_Zones_${String(mm(v)).replace('.', '_')}mm`, of(list), 'All', v);
  if (cl) { if (cl.pad !== gap) clear('Clearance_Pads', 'IsPad', 'IsPad', cl.pad); if (cl.padTrace !== gap) clear('Clearance_PadsTracks', 'IsPad', 'IsTrack', cl.padTrace); if (cl.trace !== gap) clear('Clearance_Tracks', 'IsTrack', 'IsTrack', cl.trace); }
  // A net class's own clearances: those for one layer before those for all
  for (const c of b.clearances.filter((x) => x.cls && classOf.has(x.cls)).sort((p, q) => Number(p.layer < 0) - Number(q.layer < 0))) {
    const layer = c.layer < 0 ? undefined : copper.get(c.layer);
    if (c.layer >= 0 && layer === undefined) continue;
    clear(`Clearance_${c.name}`, `InNetClass('${c.cls}')${layer !== undefined ? ` and ${layer === L.TOP ? 'OnTopLayer' : layer === L.BOTTOM ? 'OnBottomLayer' : `OnLayer('${b.names[c.layer]}')`}` : ''}`, 'All', Math.min(c.pad, c.padTrace, c.trace));
  }
  const joins = by((p) => (p.relieved ? `${p.relief}|${p.clearance}` : 'direct'));
  joins.forEach(([key, list], i) => {
    const [w, g] = key.split('|').map(Number), last = joins.length === 1, r = last ? rule('PolygonConnect') : newRule('PolygonConnect', `PolygonConnect_Zones_${i + 1}`, i + 1);
    if (!r) return;
    if (!last) r.bag.set('SCOPE1EXPRESSION', of(list));
    if (key === 'direct') r.bag.set('CONNECTSTYLE', 'Direct');
    else for (const [k2, v] of Object.entries({ CONNECTSTYLE: 'Relief', RELIEFCONDUCTORWIDTH: mmS(w!), AIRGAPWIDTH: mmS(g || 25_400), RELIEFENTRIES: '4' })) r.bag.set(k2, v);
    if (!last) first.push(r);
  });
  for (const kind of ['Clearance', 'PolygonConnect']) { const n = first.filter((r) => r.bag.get('RULEKIND') === kind); n.forEach((r, i) => r.bag.set('PRIORITY', String(i + 1))); if (n.length) for (const r of rules) if (r.bag.get('RULEKIND') === kind) r.bag.set('PRIORITY', String(Number(r.bag.get('PRIORITY') ?? '1') + n.length)); }

  /* ── the document ── */
  const xs = outline.map((v) => v.p.x), ys = outline.map((v) => v.p.y), file = opts.fileName ?? `${stem}.PcbDoc`;
  const board = newBoardRecord({ fileName: file, origin: P(b.origin), outline, sheet: { x: 0, y: 0, width: Math.max(...xs) + mil(2000), height: Math.max(...ys) + mil(2000) }, mechanical: [...mechNames.keys()] });
  for (const [m, nm] of mechNames) board.set(`LAYER${mechLayer(m)}NAME`, nm);
  const doc = assemblePcbDoc({ board, nets, comps, polygons, pads, tracks, vias, arcs, texts, regions, bodies, rules: [...first, ...rules], classes, tell: (t) => { warnings.push(t); } }, file);
  const at = new Map(b.stack.map((l, i) => [l.layer, i]));
  const coppers: StackCopper[] = order.map((l) => { const s = b.stack.find((x) => x.kind === 1 && x.layer === l); return { name: b.names[l], thickness: s && s.thickness > 0 ? len(s.thickness) : undefined }; });
  const rest = Math.max(0, b.thickness - 3500 * order.length) / (order.length - 1);
  const diels: StackDielectric[] = order.slice(1).map((l, i) => {
    const from = at.get(order[i]!), to = at.get(l), between = b.stack.length && from !== undefined && to !== undefined ? b.stack.slice(from + 1, to).filter((x) => x.kind > 1) : [];
    return between.length ? { thickness: len(between.reduce((n, x) => n + x.thickness, 0)), er: between[0]!.er > 1 ? Math.round(between[0]!.er * 1000) / 1000 : undefined, material: between[0]!.material } : { thickness: rest > 0 ? len(rest) : undefined };
  });
  applyStackLayers(doc, coppers, diels);
  for (const [m, nm] of mechNames) doc.board.layerNames.set(mechLayer(m), nm);
  repourMany(doc, polygons.map((_, i) => i), true).apply();
  for (const [what, n] of tally) warnings.push(`Left out: ${what} (${n})`);
  return { bytes: writePcbDoc(doc), footprints: footprintsFromBoard(doc), warnings, notes, pins, stats: { layers: order.length, parts: comps.length, pads: nPads, vias: vias.length, tracks: nTracks, zones: polygons.length, nets: nets.length } };
}

const inside = (p: Vec2, r: Vec2[]): boolean => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i]!, d = r[j]!; if ((a.y > p.y) !== (d.y > p.y) && p.x < ((d.x - a.x) * (p.y - a.y)) / (d.y - a.y) + a.x) c = !c; } return c; };
/** A ring grown by a distance: each corner moved out along the two edges that meet there. */
function grown(r: Pt[], by: number): Pt[] {
  if (!by || r.length < 3) return r;
  const pts = r.filter((q, i) => { const p = r[(i + r.length - 1) % r.length]!; return Math.hypot(q.x - p.x, q.y - p.y) > 1; }), n = pts.length;
  if (n < 3) return r;
  let a = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) a += pts[j]!.x * pts[i]!.y - pts[i]!.x * pts[j]!.y;
  const s = a > 0 ? 1 : -1;
  return pts.map((q, i) => {
    const p = pts[(i + n - 1) % n]!, t = pts[(i + 1) % n]!, l1 = Math.hypot(q.x - p.x, q.y - p.y), l2 = Math.hypot(t.x - q.x, t.y - q.y);
    const n1 = { x: (s * (q.y - p.y)) / l1, y: (-s * (q.x - p.x)) / l1 }, n2 = { x: (s * (t.y - q.y)) / l2, y: (-s * (t.x - q.x)) / l2 }, k = 1 + n1.x * n2.x + n1.y * n2.y;
    const m = Math.min(by / Math.max(k, 0.3), 3 * by);
    return { x: q.x + (n1.x + n2.x) * m, y: q.y + (n1.y + n2.y) * m };
  });
}

/** The box Proteus draws a package as in 3D (its CUBOID; a lying cylinder as the box round it), about its pins' middle or its origin. */
function bodyOf(k: PrPackage): { ring: Pt[]; bottom: number; top: number; colour: number } | null {
  const text = /\{\*VIEW3D\}\r?\n([\s\S]*?)(?=\n\{\*|$)/.exec(k.props)?.[1];
  if (!text) return null;
  const v = new Map(text.split(/\r?\n/).map((l): [string, string] => { const i = l.indexOf('='); return [l.slice(0, i).trim().toUpperCase(), l.slice(i + 1).trim()]; }));
  const n = (key: string): number => lengthOf(v.get(key)), type = v.get('TYPE'), lying = type === 'AXIALCYLINDER';
  if (type !== 'CUBOID' && !lying) return null;
  const w = lying ? n('LENGTH') : n('SX'), h = lying ? 2 * n('RADIUS') : n('SY'), top = n('MAXHEIGHT');
  if (w <= 0 || h <= 0 || top <= 0 || Number(v.get('ANGLE') ?? 0) % 180) return null;
  const pinned = (v.get('CENTRE') ?? v.get('CENTER')) === 'PINS' && k.pads.length > 0, xs = k.pads.map((p) => p.x), ys = k.pads.map((p) => p.y);
  const x = (pinned ? (Math.min(...xs) + Math.max(...xs)) / 2 : 0) + n('X'), y = (pinned ? (Math.min(...ys) + Math.max(...ys)) / 2 : 0) + n('Y');
  const [r, g, bl] = (/\((\d+)\s*,\s*(\d+)\s*,\s*(\d+)\)/.exec(v.get('COLOUR') ?? '')?.slice(1) ?? ['60', '60', '60']).map((c) => Math.min(255, Number(c)));
  return { ring: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => ({ x: x + (i! * w) / 2, y: y + (j! * h) / 2 })), bottom: Math.max(0, Math.min(n('MINHEIGHT'), top - 1)), top, colour: r! + 256 * g! + 65536 * bl! };
}
