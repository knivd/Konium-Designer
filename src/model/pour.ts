/**
 * Polygon pour engine (Tools › Polygon Pours › Repour): the copper of a polygon is its outline,
 * clipped to the board shape, minus every object of another net grown by the Clearance rule,
 * with same-net pads and vias connected by the Polygon Connect Style rule (relief spokes across
 * an air gap, direct, or no connect), islands that reach nothing of the net removed (Remove Dead
 * Copper), necks narrower than a width (Remove Necks) and, optionally, islands below an area. Solid pours become regions with holes; hatched
 * ones tracks on the grid plus an outline, as Altium builds them.
 */
import { barcodeShape } from './barcode';
import { islandAreaOf, pourOverOf } from '../formats/altium/polygonProps';
import * as ClipperNS from 'clipper-lib';
import type { Vec2 } from '../core/geom';
import { L, type LayerId } from './layers';
import { NO_NET, inPour, type PcbDocument, type PcbPolygon, type PcbPrim } from './pcb';
import { boardIndex, clearanceGap, clearanceTable, ruleBetween, ruleFor, type Shape } from './drc';
import { parseLength } from '../core/units';
import { connectLength, connectValue, ruleLength } from '../formats/altium/rules';
import { textInk } from './textShapes';

type CL = typeof ClipperNS;
const C: CL = (ClipperNS as unknown as { default?: CL }).default ?? ClipperNS;
type Path = ClipperNS.IntPoint[];
type Paths = Path[];

const ARC_TOL = 2_500; // 0.25 mil
const bboxOf = (o: Vec2[]) => { let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity; for (const p of o) { if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x; if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y; } return { minX, minY, maxX, maxY }; };
const overlaps = (a: ReturnType<typeof bboxOf>, b: ReturnType<typeof bboxOf>) => a.minX <= b.maxX && b.minX <= a.maxX && a.minY <= b.maxY && b.minY <= a.maxY;
/**
 * Clipper's JavaScript port works in plain doubles only while coordinates stay within ±47,453,132
 * units (4.7 inches) of the origin, and in BigInteger maths past it — many times slower. Boards sit
 * far from AD's origin, so each pour is worked out about its own centre (OX, OY), moved back after.
 */
let OX = 0, OY = 0;
/**
 * A pour wider than that range is worked out coarser by a power of two (S units to one of Clipper's:
 * 2 for a board up to 17 inches across, 4 up to 34), so that its far corners stay in plain doubles
 * too. A pour that fits is worked out as it always was, unit for unit.
 */
let S = 1;
const RANGE = 47_453_132;
const toPath = (pts: Vec2[]): Path => pts.map((p) => ({ X: Math.round((p.x - OX) / S), Y: Math.round((p.y - OY) / S) }));
const fromPath = (p: Path): Vec2[] => p.map((q) => ({ x: q.X * S + OX, y: q.Y * S + OY }));

/**
 * Clipper keeps the local minima of what it is given in one list, which it walks for each one added.
 * A pour over a large board gives it tens of thousands of paths, and the walks were most of the
 * pour's time. Given lowest first, each goes straight to the list's head. Few paths are left in
 * their order (the answer's pieces come out in the same order as before).
 */
const MANY_PATHS = 256;
const topOf = (p: Path): number => { let y = -Infinity; for (const q of p) if (q.Y > y) y = q.Y; return y; };
function lowestFirst(paths: Paths): Paths {
  if (paths.length < MANY_PATHS) return paths;
  const keyed = paths.map((p) => ({ p, y: topOf(p) }));
  keyed.sort((a, b) => a.y - b.y);
  return keyed.map((k) => k.p);
}

function grow(paths: Paths, delta: number, closed: boolean, tol = ARC_TOL): Paths {
  const co = new C.ClipperOffset(2, tol / S);
  co.AddPaths(lowestFirst(paths), C.JoinType.jtRound, closed ? C.EndType.etClosedPolygon : C.EndType.etOpenRound);
  const out: Paths = [];
  co.Execute(out, delta / S);
  return out;
}

/** Grown (or shrunk) with corners kept sharp, as an opening wants. */
function sharpGrow(paths: Paths, delta: number): Paths {
  const co = new C.ClipperOffset(2, ARC_TOL / S);
  co.AddPaths(lowestFirst(paths), C.JoinType.jtMiter, C.EndType.etClosedPolygon);
  const out: Paths = [];
  co.Execute(out, delta / S);
  return out;
}

function clip(subject: Paths, clipPaths: Paths, type: ClipperNS.ClipType): Paths {
  const c = new C.Clipper();
  if (subject.length + clipPaths.length < MANY_PATHS) {
    c.AddPaths(subject, C.PolyType.ptSubject, true);
    c.AddPaths(clipPaths, C.PolyType.ptClip, true);
  } else {
    // (both kinds in one order, lowest first)
    const all = [...subject.map((p) => ({ p, y: topOf(p), t: C.PolyType.ptSubject })), ...clipPaths.map((p) => ({ p, y: topOf(p), t: C.PolyType.ptClip }))];
    all.sort((a, b) => a.y - b.y);
    for (const a of all) c.AddPath(a.p, a.t, true);
  }
  const out: Paths = [];
  c.Execute(type, out, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero);
  return out;
}
const union = (a: Paths, b: Paths = []) => clip(a, b, C.ClipType.ctUnion);

/**
 * A closed outline moved in by so much, its corners kept sharp: the largest piece when that
 * parts it, the outline as it was when nothing is left (a pour drawn inside a board's edge).
 */
export function insetOutline(outline: Vec2[], by: number): Vec2[] {
  if (outline.length < 3 || !(by > 0)) return outline;
  const was = [OX, OY, S];
  const xs = outline.map((p) => p.x), ys = outline.map((p) => p.y);
  OX = Math.round((Math.min(...xs) + Math.max(...xs)) / 2); OY = Math.round((Math.min(...ys) + Math.max(...ys)) / 2);
  S = scaleFor([outline]);
  try {
    const path = toPath(outline);
    const out = sharpGrow([C.Clipper.Orientation(path) ? path : path.slice().reverse()], -by);
    let best: Path | null = null, area = 0;
    for (const q of out) { const a = Math.abs(C.Clipper.Area(q)); if (a > area) { best = q; area = a; } }
    return best && best.length >= 3 ? fromPath(best) : outline;
  } finally { [OX, OY, S] = was as [number, number, number]; }
}

/** The scale at which these outlines, about (OX, OY), stay within Clipper's plain numbers (with room for what is grown round them). */
function scaleFor(outlines: Vec2[][]): number {
  let far = 0;
  for (const o of outlines) for (const p of o) far = Math.max(far, Math.abs(p.x - OX), Math.abs(p.y - OY));
  let s = 1;
  while ((far + 4_000_000) / s > RANGE) s *= 2;
  return s;
}

/** A regular polygon whose edges lie outside the circle by at most the arc tolerance. */
function circleAround(c: Vec2, r: number): Path {
  if (r <= 0) return [];
  const n = Math.max(8, Math.ceil(Math.PI / Math.acos(Math.max(-1, 1 - ARC_TOL / r))));
  const R = (r + S) / Math.cos(Math.PI / n); // + S: the vertices are rounded to whole units of Clipper's
  return Array.from({ length: n }, (_, k) => ({ X: Math.round((c.x - OX + R * Math.cos((2 * Math.PI * k) / n)) / S), Y: Math.round((c.y - OY + R * Math.sin((2 * Math.PI * k) / n)) / S) }));
}

/** The same round a line from a to b: its two ends as halves of such a polygon, its sides at r. */
function lineAround(a: Vec2, b: Vec2, r: number): Path {
  if (r <= 0 || (a.x === b.x && a.y === b.y)) return circleAround(a, r);
  const n = Math.max(4, Math.ceil(Math.PI / 2 / Math.acos(r / (r + ARC_TOL)))), step = Math.PI / n, R = (r + S) / Math.cos(step / 2), along = Math.atan2(b.y - a.y, b.x - a.x), out: Path = [];
  for (const [c, from] of [[b, along - Math.PI / 2], [a, along + Math.PI / 2]] as const) for (let k = 0; k < n; k++) { const t = from + (k + 0.5) * step; out.push({ X: Math.round((c.x - OX + R * Math.cos(t)) / S), Y: Math.round((c.y - OY + R * Math.sin(t)) / S) }); }
  return out;
}

/**
 * Clipper ends each arc of an offset with the chord that is left over, up to half as long again as
 * the others, which so lies more than twice as deep in the arc: corners are grown finer for it.
 */
const CORNER_TOL = ARC_TOL * 0.53;

/** A shape (from the DRC model) grown by `d`, as Clipper paths. Arcs are approximated by chords
 *  whose ends lie on the arc, so the growth adds the arc tolerance to keep the full clearance. */
function shapePaths(s: Shape, d0: number): Paths {
  const g = s.g;
  const d = d0 > 0 ? d0 + ARC_TOL * 1.2 : d0;
  // A circle as a polygon round it (Clipper's offset of a single point closes with one longer chord)
  if (g.t === 'circle') return [circleAround(g.c, g.r + d0)];
  if (g.t === 'seg') return [lineAround(g.a, g.b, g.r + d0)];
  const outer = d > 0 ? grow([toPath(g.pts)], d, true, CORNER_TOL) : [toPath(g.pts)];
  if (!g.holes.length) return outer;
  // A region's holes are open: what the pour fills inside one keeps the clearance from its edge
  const ccw = (p: Path) => (C.Clipper.Orientation(p) ? p : p.slice().reverse());
  const holes = g.holes.flatMap((h) => (d > 0 ? grow([ccw(toPath(h))], -d, true, CORNER_TOL) : [toPath(h)]));
  return clip(outer, holes, C.ClipType.ctDifference);
}

export interface PourResult {
  regions: { outline: Vec2[]; holes: Vec2[][] }[];
  tracks: { a: Vec2; b: Vec2; width: number }[];
  /** Islands left out as dead copper or below the area threshold. */
  removed: number;
}

const len = (v: string | undefined, def: string) => parseLength(v) ?? parseLength(def)!;

/** A stand-in primitive for the pour itself, for rule scopes (InPolygon, InNet, OnLayer …). */
/**
 * A pour's place in the pour order: the lower its POURINDEX the earlier it is poured, and of two
 * with the same the one that comes first in the file. Where two pours of different nets overlap,
 * the earlier takes the copper and the later is poured around it.
 */
export const pourRank = (doc: PcbDocument, i: number): number => doc.polygons[i]?.bag.int('POURINDEX', i) ?? i;
/** Whether pour `a` is poured before pour `b`. */
export const pouredBefore = (doc: PcbDocument, a: number, b: number): boolean => { const ra = pourRank(doc, a), rb = pourRank(doc, b); return ra < rb || (ra === rb && a < b); };

/**
 * The pours to pour again when these are: these, and every pour later in the order on the same
 * layer whose outline's box meets one of them (or one taken for that reason), since it is poured
 * around them. A pour's box is its outline's and that of the copper it has now. Shelved pours
 * are passed over. In pour order.
 */
export function pourList(doc: PcbDocument, which: Iterable<number>): number[] {
  const box = (i: number) => doc.polygons[i]!.outline.reduce((a, v) => [Math.min(a[0]!, v.x), Math.min(a[1]!, v.y), Math.max(a[2]!, v.x), Math.max(a[3]!, v.y)], [Infinity, Infinity, -Infinity, -Infinity]);
  const meets = (a: number[], b: number[]) => a[0]! <= b[2]! && b[0]! <= a[2]! && a[1]! <= b[3]! && b[1]! <= a[3]!;
  const taken = new Map<number, number[]>();
  for (const i of which) if (doc.polygons[i]) taken.set(i, box(i));
  // (a pour that was made smaller or moved gives up what its copper still covers: that counts as its box too)
  for (const p of doc.prims) {
    if (!('polygon' in p) || !inPour(p)) continue;
    const b = taken.get(p.polygon);
    if (!b) continue;
    const pts = p.kind === 'region' ? p.outline : p.kind === 'track' ? [p.a, p.b] : p.kind === 'arc' ? [{ x: p.c.x - p.r, y: p.c.y - p.r }, { x: p.c.x + p.r, y: p.c.y + p.r }] : [];
    for (const v of pts) { b[0] = Math.min(b[0]!, v.x); b[1] = Math.min(b[1]!, v.y); b[2] = Math.max(b[2]!, v.x); b[3] = Math.max(b[3]!, v.y); }
  }
  const others = doc.polygons.filter((q) => !taken.has(q.index) && !q.bag.bool('SHELVED') && q.outline.length >= 3).map((q) => ({ i: q.index, layer: q.layer, box: box(q.index) }));
  for (let grew = true; grew;) {
    grew = false;
    for (const o of others) {
      if (taken.has(o.i)) continue;
      for (const [i, b] of taken) if (doc.polygons[i]!.layer === o.layer && pouredBefore(doc, i, o.i) && meets(b, o.box)) { taken.set(o.i, o.box); grew = true; break; }
    }
  }
  return [...taken.keys()].sort((a, b) => (pouredBefore(doc, a, b) ? -1 : 1));
}

export function pourPrim(poly: PcbPolygon): PcbPrim {
  return { kind: 'region', src: { storage: 'Regions6', index: -1 }, layer: poly.layer, net: poly.net, polygon: poly.index, component: NO_NET,
    outline: poly.outline, holes: [], regionKind: 0, boardCutout: false, keepout: false, locked: false } as unknown as PcbPrim;
}

/**
 * A pour's copper. `aroundAll`: around the copper of every other pour that is there, whatever the
 * pour order (for a pour made among pours that are not to be poured again, as when a file is read).
 */
export function computePour(doc: PcbDocument, poly: PcbPolygon, aroundAll = false): PourResult {
  if (poly.outline.length < 3) return pourAbout(doc, poly, aroundAll);
  const was = [OX, OY, S];
  const xs = poly.outline.map((p) => p.x), ys = poly.outline.map((p) => p.y);
  OX = Math.round((Math.min(...xs) + Math.max(...xs)) / 2); OY = Math.round((Math.min(...ys) + Math.max(...ys)) / 2);
  S = scaleFor([poly.outline, doc.board.outline]);
  try { return pourAbout(doc, poly, aroundAll); } finally { [OX, OY, S] = was as [number, number, number]; }
}

/** The widest clearance any rule asks for, those of parts and polygons among them. */
const widestGap = (doc: PcbDocument): number => Math.max(0, ...doc.rules.flatMap((r) => { const k = r.bag.get('RULEKIND'); return k === 'Clearance' ? [clearanceTable(r).max] : k === 'PolygonConnect' ? [ruleLength(r, 'AIRGAPWIDTH', '10mil')] : []; }));
/** Whether a box comes within a distance of a ring or lies in it. */
function reaches(ring: Vec2[], by: number): (b: { minX: number; minY: number; maxX: number; maxY: number }) => boolean {
  const within = (x: number, y: number): boolean => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i]!, d = ring[j]!; if ((a.y > y) !== (d.y > y) && x < ((d.x - a.x) * (y - a.y)) / (d.y - a.y) + a.x) c = !c; } return c; };
  return (b) => {
    const x0 = b.minX - by, y0 = b.minY - by, x1 = b.maxX + by, y1 = b.maxY + by;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const p = ring[j]!, q = ring[i]!, dx = q.x - p.x, dy = q.y - p.y;
      // The part of the edge in the box's columns, then in its rows
      let t0 = 0, t1 = 1;
      for (const [d, lo, hi] of [[dx, x0 - p.x, x1 - p.x], [dy, y0 - p.y, y1 - p.y]] as const) { if (!d) { if (lo > 0 || hi < 0) t1 = -1; continue; } const a = Math.min(lo / d, hi / d), z = Math.max(lo / d, hi / d); t0 = Math.max(t0, a); t1 = Math.min(t1, z); }
      if (t0 <= t1) return true;
    }
    return within((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2);
  };
}

function pourAbout(doc: PcbDocument, poly: PcbPolygon, aroundAll: boolean): PourResult {
  const b = poly.bag;
  // A shelved pour keeps its outline and nothing else (Tools › Polygon Pours › Shelve)
  if (b.bool('SHELVED')) return { regions: [], tracks: [], removed: 0 };
  const layer: LayerId = poly.layer;
  const net = poly.net;
  const self = pourPrim(poly);
  // Region: the outline, inside the board shape
  let region: Paths = [toPath(poly.outline)];
  const bo = ruleFor(doc, 'BoardOutlineClearance', self), inset = bo ? ruleLength(bo, 'GAP', '0mil') : 0;
  if (doc.board.outline.length >= 3) {
    const board = inset > 0 ? grow([toPath(doc.board.outline)], -inset, true) : [toPath(doc.board.outline)];
    region = clip(region, board, C.ClipType.ctIntersection);
  }
  // (board cutouts away from the pour left out: they'd change nothing)
  const pb0 = bboxOf(poly.outline), pb = { minX: pb0.minX - inset, minY: pb0.minY - inset, maxX: pb0.maxX + inset, maxY: pb0.maxY + inset };
  for (const p of doc.prims) if (p.kind === 'region' && p.boardCutout && overlaps(bboxOf(p.outline), pb)) region = clip(region, inset > 0 ? grow([toPath(p.outline)], inset, true) : [toPath(p.outline)], C.ClipType.ctDifference);

  const tree = boardIndex(doc);
  const box = poly.outline.reduce((a, p) => ({ minX: Math.min(a.minX, p.x), minY: Math.min(a.minY, p.y), maxX: Math.max(a.maxX, p.x), maxY: Math.max(a.maxY, p.y) }),
    { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });
  const margin = 2_000_000; // 200 mil: beyond any sensible clearance
  const found = tree.search({ minX: box.minX - margin, minY: box.minY - margin, maxX: box.maxX + margin, maxY: box.maxY + margin }).filter((s) => s.layer === layer);
  // (a long pour that winds through a full board: of all in its box, what is far from the pour itself is left out)
  const near = found.length > 2000 ? found.filter(reaches(poly.outline, Math.min(margin, widestGap(doc) + 200_000))) : found;
  // POUROVER: SameNet = over all same-net objects (default); SameNetPolygon = only over same-net
  // pours, so same-net tracks keep clearance; None = over nothing
  const pourOverSameNet = pourOverOf(b) === 'SameNet';

  const obstacles: Paths = [];
  const obstacle = (sh: Shape, d0: number) => { obstacles.push(...shapePaths(sh, d0)); };
  const gaps: Paths = [];
  const spokes: Paths = [];
  const anchors: Vec2[] = [];
  const doneRelief = new Set<number>();
  for (const s of near) {
    const p = doc.prims[s.prim]!;
    if ('polygon' in p && p.polygon === poly.index) continue;
    // The copper of a pour that is poured after this one is not in its way: that pour is poured around this one
    if (!aroundAll && 'polygon' in p && inPour(p) && doc.polygons[p.polygon] && pouredBefore(doc, poly.index, p.polygon)) continue;
    const same = net !== NO_NET && s.net === net;
    if (!same) {
      obstacle(s, clearanceGap(doc, self, p) || len('10mil', '10mil'));
      continue;
    }
    // Same net: pads and vias connect by the Polygon Connect Style; other copper is poured over
    if (p.kind === 'pad' || p.kind === 'via') {
      // (a rule of two scopes: the pad or via under one, this pour under the other, as InPolygonClass('…') or InNamedPolygon('…') ask)
      const r = ruleBetween(doc, 'PolygonConnect', p, self);
      const style = ((r && connectValue(r, 'CONNECTSTYLE', p)) ?? 'Relief').toLowerCase();
      anchors.push(p.at);
      // (its middle may be cut out by a track of the net that is not poured over: the copper then holds on to its edge)
      if (style === 'direct') { const g = s.g; if (g.t === 'circle') for (let k = 0; k < 8; k++) anchors.push({ x: g.c.x + g.r * Math.cos((k * Math.PI) / 4), y: g.c.y + g.r * Math.sin((k * Math.PI) / 4) }); else if (g.t === 'poly') anchors.push(...g.pts); }
      if (style === 'direct' || doneRelief.has(s.prim)) continue;
      doneRelief.add(s.prim);
      if (style === 'noconnect') { obstacle(s, clearanceGap(doc, self, p) || len('10mil', '10mil')); continue; }
      const gap = r ? connectLength(r, 'AIRGAPWIDTH', '10mil', p) : len('10mil', '10mil');
      const cw = r ? connectLength(r, 'RELIEFCONDUCTORWIDTH', '10mil', p) : len('10mil', '10mil');
      const n = Number.parseInt((r && connectValue(r, 'RELIEFENTRIES', p)) ?? '4', 10) || 4;
      // AD's key is POLYGONRELIEFANGLE ("45 Angle")
      const angle = ((r && (connectValue(r, 'POLYGONRELIEFANGLE', p) ?? connectValue(r, 'RELIEFANGLE', p))) ?? '90').includes('45') ? 45 : 0;
      gaps.push(...shapePaths(s, gap));
      const ext = (s.g.t === 'circle' ? s.g.r : Math.max(s.maxX - s.minX, s.maxY - s.minY) / 2) + gap + cw;
      const rot = (p.kind === 'pad' ? p.rotation : 0) + angle;
      for (let k = 0; k < 4; k++) {
        if (n === 2 && k % 2) continue;
        const a = ((rot + k * 90) * Math.PI) / 180;
        const end = { x: p.at.x + Math.cos(a) * ext, y: p.at.y + Math.sin(a) * ext };
        spokes.push(...grow([toPath([p.at, end])], cw / 2, false).map((q) => q));
        // Where the conductor bridges the gap, just outside the pad that way: a long pad's side is much nearer than its end, and copper further off may be another piece
        const face = p.kind === 'pad' ? (layer === L.BOTTOM ? p.bot : p.top) : { w: 0, h: 0 }, t = p.kind === 'pad' ? a - (p.rotation * Math.PI) / 180 : 0, half = s.g.t === 'circle' || p.kind !== 'pad' ? ext - cw - gap : Math.min(face.w / 2 / Math.max(1e-9, Math.abs(Math.cos(t))), face.h / 2 / Math.max(1e-9, Math.abs(Math.sin(t))));
        anchors.push({ x: p.at.x + Math.cos(a) * (half + gap / 2), y: p.at.y + Math.sin(a) * (half + gap / 2) });
      }
    } else {
      if (!pourOverSameNet) obstacle(s, clearanceGap(doc, self, p) || len('10mil', '10mil'));
      if (p.kind === 'track') anchors.push(p.a, p.b);
      else if (p.kind === 'arc') anchors.push(p.c);
    }
  }
  // Polygon Pour Cutouts (regions of kind 1) on this layer: no copper inside, no clearance added
  for (const p of doc.prims) if (p.kind === 'region' && p.regionKind === 1 && p.layer === layer && p.outline.length >= 3) obstacles.push(...grow([toPath(p.outline)], 0, true));
  // Keep-outs on this layer or the Keep-Out layer
  for (const p of doc.prims) {
    const kl = 'layer' in p ? p.layer : 0;
    if (!(('keepout' in p && p.keepout && kl === layer) || kl === L.KEEPOUT)) continue;
    if (p.kind === 'track') obstacles.push(lineAround(p.a, p.b, p.width / 2 + clearanceGap(doc, self, p)));
    else if (p.kind === 'arc') {
      // A keep-out arc: its centre line in short steps, grown by half its width and the clearance
      let sweep = (((p.end - p.start) % 360) + 360) % 360;
      if (sweep === 0) sweep = 360;
      const n = Math.max(8, Math.ceil(sweep / 5));
      const pts = Array.from({ length: n + 1 }, (_, k) => { const a = ((p.start + (sweep * k) / n) * Math.PI) / 180; return { x: p.c.x + p.r * Math.cos(a), y: p.c.y + p.r * Math.sin(a) }; });
      obstacles.push(...grow([toPath(pts)], p.width / 2 + clearanceGap(doc, self, p) + ARC_TOL * 1.2, false, CORNER_TOL));
    } else if (p.kind === 'region' || p.kind === 'fill') {
      const pts = p.kind === 'region' ? p.outline : [p.a, { x: p.b.x, y: p.a.y }, p.b, { x: p.a.x, y: p.b.y }];
      obstacles.push(...grow([toPath(pts)], clearanceGap(doc, self, p) + ARC_TOL * 1.2, true, CORNER_TOL));
    }
  }
  // Text on this layer of another net (or no net) is an obstacle too
  for (const p of doc.prims) {
    if (p.kind !== 'text' || p.layer !== layer || p.hidden) continue;
    // A barcode keeps the pour off its whole box
    if (p.barcode) { obstacles.push(...grow([toPath(barcodeShape(p.text, p.at, p.rotation, p.mirrored, p.height, p.barcode).box)], clearanceGap(doc, self, p) + ARC_TOL * 1.2, true, CORNER_TOL)); continue; }
    const ink = textInk(p, doc);
    if (ink?.lines?.length) obstacles.push(...grow(ink.lines.map(toPath), ink.width / 2 + clearanceGap(doc, self, p) + ARC_TOL * 1.2, false, CORNER_TOL));
    // (a filled letter's inside is left bare: the pour doesn't go into an O)
    if (ink?.pieces?.length) obstacles.push(...grow(ink.pieces.map((q) => toPath(q.outline)), clearanceGap(doc, self, p) + ARC_TOL * 1.2, true, CORNER_TOL));
  }

  const blocked = union(obstacles);
  const open = clip(region, blocked, C.ClipType.ctDifference);
  let copper = clip(open, union(gaps), C.ClipType.ctDifference);
  // Remove Necks When Copper Width Less Than: copper narrower than the threshold goes (shrunk by half of it, grown back,
  // and nothing beyond what there was: where a neck was cut, the corner grown back would stand out into the clearance)
  let neck = 0;
  if (b.bool('REMOVENECKS')) {
    const wr = b.bool('NECKWIDTHFROMRULE') ? ruleFor(doc, 'Width', self) : undefined;
    neck = wr ? ruleLength(wr, 'MINLIMIT', '5mil') : len(b.get('NECKWIDTHTHRESHOLD'), '5mil');
    if (neck > 0) copper = clip(sharpGrow(sharpGrow(copper, -neck / 2), neck / 2), copper, C.ClipType.ctIntersection);
  }
  if (spokes.length) copper = union(copper, clip(union(spokes), open, C.ClipType.ctIntersection));

  // Islands: keep those that touch the net (Remove Dead Copper) and are big enough
  const t = new C.Clipper();
  t.AddPaths(lowestFirst(copper), C.PolyType.ptSubject, true);
  const poly2 = new C.PolyTree();
  t.Execute(C.ClipType.ctUnion, poly2, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero);
  const removeDead = b.has('REMOVEDEAD') ? b.bool('REMOVEDEAD') : true;
  const byArea = b.bool('REMOVEISLANDSBYAREA');
  const minArea = byArea ? islandAreaOf(b) * 1e8 /* mil² → units² */ : 0;
  const out: PourResult = { regions: [], tracks: [], removed: 0 };
  const islands: { outer: Path; holes: Paths }[] = [];
  const walk = (node: ClipperNS.PolyNode) => {
    for (const ch of node.Childs()) {
      if (!ch.IsHole()) { islands.push({ outer: ch.Contour(), holes: ch.Childs().map((h) => h.Contour()) }); for (const h of ch.Childs()) walk(h); }
    }
  };
  walk(poly2);
  for (const isl of islands) {
    const inside = (v: Vec2) => { const q = { X: Math.round((v.x - OX) / S), Y: Math.round((v.y - OY) / S) }; return C.Clipper.PointInPolygon(q, isl.outer) !== 0 && !isl.holes.some((h) => C.Clipper.PointInPolygon(q, h) === 1); };
    const area = (Math.abs(C.Clipper.Area(isl.outer)) - isl.holes.reduce((a, h) => a + Math.abs(C.Clipper.Area(h)), 0)) * S * S;
    if ((removeDead && net !== NO_NET && !anchors.some(inside)) || (minArea && area < minArea)) { out.removed++; continue; }
    // (what is left of a relief's conductor where something crosses it: thinner than a neck all over, and joined to nothing)
    if (neck > 0 && area < 25 * neck * neck && !sharpGrow([isl.outer], -neck / 2).length) { out.removed++; continue; }
    out.regions.push({ outline: fromPath(isl.outer), holes: isl.holes.map(fromPath) });
  }

  const hatch = (poly.hatch || 'Solid').toLowerCase();
  if (hatch !== 'solid') {
    const w = len(b.get('TRACKWIDTH'), '8mil'), grid = Math.max(len(b.get('GRIDSIZE'), '20mil'), w);
    const area: Paths = out.regions.flatMap((r) => [toPath(r.outline), ...r.holes.map(toPath)]);
    const inset = grow(area, -w / 2, true);
    // Outline tracks round every contour
    for (const c of inset) { const pts = fromPath(c); for (let i = 0; i < pts.length; i++) out.tracks.push({ a: pts[i]!, b: pts[(i + 1) % pts.length]!, width: w }); }
    if (hatch !== 'none') {
      const bb = box;
      const lines: Paths = [];
      const dirs = hatch.startsWith('45') ? [45, 135] : hatch.startsWith('90') ? [0, 90] : hatch.startsWith('hor') ? [0] : [90];
      const cx = (bb.minX + bb.maxX) / 2, cy = (bb.minY + bb.maxY) / 2, R = Math.hypot(bb.maxX - bb.minX, bb.maxY - bb.minY) / 2 + grid;
      for (const d of dirs) {
        const a = (d * Math.PI) / 180, ux = Math.cos(a), uy = Math.sin(a), nx = -uy, ny = ux;
        for (let k = -Math.ceil(R / grid); k <= Math.ceil(R / grid); k++) {
          const o = k * grid;
          lines.push(toPath([{ x: cx + nx * o - ux * R, y: cy + ny * o - uy * R }, { x: cx + nx * o + ux * R, y: cy + ny * o + uy * R }]));
        }
      }
      const c = new C.Clipper();
      c.AddPaths(lines, C.PolyType.ptSubject, false);
      c.AddPaths(inset, C.PolyType.ptClip, true);
      const tr = new C.PolyTree();
      c.Execute(C.ClipType.ctIntersection, tr, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero);
      for (const pth of C.Clipper.OpenPathsFromPolyTree(tr)) { const pts = fromPath(pth); for (let i = 1; i < pts.length; i++) out.tracks.push({ a: pts[i - 1]!, b: pts[i]!, width: w }); }
    }
    out.regions = [];
  }
  return out;
}
