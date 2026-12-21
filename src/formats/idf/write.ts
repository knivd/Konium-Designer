/**
 * IDF 3.0 (Intermediate Data Format): a board for a mechanical CAD program as two text files,
 * the board file (.emn: the outline with its cut-outs, the thickness, the drilled holes, where
 * each part is placed) and the library file (.emp: each part's outline and height). The oldest
 * and plainest exchange between electrical and mechanical tools, read by all of them.
 *
 * What IDF holds and what goes into it:
 * - The board outline keeps its arcs: a point's fourth number is the angle of the arc that
 *   ends on it (0 a straight line, positive anticlockwise). The outline runs anticlockwise and
 *   cut-outs clockwise, as the format asks. A slot is a cut-out; a round hole a drilled hole.
 * - A part is ONE outline at ONE height: the hull of its 3D bodies, as tall as the tallest. A
 *   part without a body is the box of its pads at the height its footprint states, or at
 *   NO_BODY_HEIGHT where it states none (said in `notes`).
 * - A part is placed as the specification's section 3.12 has it: its origin moved to its place;
 *   on the bottom, "flipped around its local Y axis"; then turned about its origin, positive
 *   angles anticlockwise "relative to the component's" own axes, which for a flipped part is
 *   clockwise seen from the top. The outlines here are worked back from the board through that
 *   same rule, so the part lands where its bodies are, and a bottom part's angle is written
 *   as 180 less the board's, so that a footprint used on both sides is one outline in the library.
 * - Millimetres from the board's origin, or thousandths of an inch.
 */
import type { Vec2 } from '../../core/geom';
import { UNITS_PER_MM, parseLength } from '../../core/units';
import { L } from '../../model/layers';
import { slotEnds, type PcbBody, type PcbDocument, type PcbPad, type PolyVertex } from '../../model/pcb';
import { convexHull } from '../../model/bodies';
import { boardThickness } from '../../render/gl3d/boardModel';

export interface IdfOptions {
  units?: 'mm' | 'thou'; when?: Date; name?: string;
  /** Only these components (all when absent). */
  components?: Set<number>;
  /** The drilled holes written (as by default). */
  holes?: boolean;
}
export interface IdfFiles {
  board: { name: string; text: string }; library: { name: string; text: string };
  /** What was simplified or guessed, in whole sentences. */
  notes: string[];
  parts: number; packages: number; holes: number; cutouts: number;
}

/** The height a part without a 3D body or a stated height is given (mm). */
export const NO_BODY_HEIGHT = 1;

const area = (p: Vec2[]): number => { let a = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += p[j]!.x * p[i]!.y - p[i]!.x * p[j]!.y; return a / 2; };
/** A field: quoted where it has a space in it or is empty (a quote inside becomes an apostrophe). */
const field = (s: string): string => { const t = s.replace(/"/g, "'").replace(/[\r\n]+/g, ' ').trim(); return !t || /\s/.test(t) ? `"${t}"` : t; };

/** An outline without the points that add nothing: one that repeats its neighbour, or lies on the line between its two (a hull of turned bodies keeps such points by a rounding's breadth). */
function tidy(pts: Vec2[]): Vec2[] {
  let out = pts.slice();
  for (let changed = true; changed && out.length > 3;) {
    changed = false;
    for (let i = 0; i < out.length && out.length > 3; i++) {
      const a = out[(i + out.length - 1) % out.length]!, b = out[i]!, c = out[(i + 1) % out.length]!;
      const ux = b.x - a.x, uy = b.y - a.y, vx = c.x - b.x, vy = c.y - b.y;
      const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
      // (a unit is a ten-thousandth of a mil: a point within one of the line is on it)
      if (lu < 1 || lv < 1 || Math.abs(ux * vy - uy * vx) <= Math.max(lu, lv)) { out.splice(i, 1); changed = true; i--; }
    }
  }
  return out;
}

interface Edge { from: Vec2; to: Vec2; /** The arc's angle in degrees, anticlockwise positive; 0 a straight line. */ angle: number }

/** The board shape as edges with their arcs (board units), in the order the file keeps them. */
function shapeEdges(vertices: PolyVertex[]): Edge[] {
  const out: Edge[] = [];
  for (let i = 0; i < vertices.length; i++) {
    const v = vertices[i]!, next = vertices[(i + 1) % vertices.length]!;
    let angle = 0;
    if (v.arc && v.arc.r > 0) {
      const sweep = ((((v.arc.ea - v.arc.sa) % 360) + 360) % 360) || 360;
      // The arc is kept anticlockwise from its start angle to its end angle; the edge walks it that way when it leaves from the start
      const s = { x: v.arc.c.x + v.arc.r * Math.cos((v.arc.sa * Math.PI) / 180), y: v.arc.c.y + v.arc.r * Math.sin((v.arc.sa * Math.PI) / 180) };
      const e = { x: v.arc.c.x + v.arc.r * Math.cos((v.arc.ea * Math.PI) / 180), y: v.arc.c.y + v.arc.r * Math.sin((v.arc.ea * Math.PI) / 180) };
      const fromStart = Math.hypot(v.p.x - s.x, v.p.y - s.y) <= Math.hypot(v.p.x - e.x, v.p.y - e.y);
      angle = fromStart ? sweep : -sweep;
    }
    if (v.p.x === next.p.x && v.p.y === next.p.y && !angle) continue;
    out.push({ from: v.p, to: next.p, angle });
  }
  return out;
}
const polyEdges = (pts: Vec2[]): Edge[] => pts.map((p, i) => ({ from: p, to: pts[(i + 1) % pts.length]!, angle: 0 })).filter((e) => e.from.x !== e.to.x || e.from.y !== e.to.y);
const reversed = (edges: Edge[]): Edge[] => edges.slice().reverse().map((e) => ({ from: e.to, to: e.from, angle: -e.angle }));

export function exportIdf(doc: PcbDocument, o: IdfOptions = {}): IdfFiles {
  const units = o.units ?? 'mm';
  const per = units === 'mm' ? UNITS_PER_MM : 10000;            // board units to a millimetre, or to a thou
  const digits = units === 'mm' ? 4 : 2;
  const origin = doc.board.origin;
  const num = (v: number): string => { const s = v.toFixed(digits).replace(/\.?0+$/, ''); return s === '-0' || s === '' ? '0' : s; };
  const X = (v: number) => num((v - origin.x) / per), Y = (v: number) => num((v - origin.y) / per);
  const len = (mm: number) => num(units === 'mm' ? mm : mm / 0.0254);
  const ang = (a: number) => { const s = a.toFixed(3).replace(/\.?0+$/, ''); return s === '-0' || s === '' ? '0' : s; };
  const name = o.name ?? doc.name.replace(/\.(pcbdoc|pcblib)$/i, '');
  const when = o.when ?? new Date();
  const two = (n: number) => String(n).padStart(2, '0');
  const stamp = `${when.getUTCFullYear()}/${two(when.getUTCMonth() + 1)}/${two(when.getUTCDate())}.${two(when.getUTCHours())}:${two(when.getUTCMinutes())}:${two(when.getUTCSeconds())}`;
  const notes: string[] = [];
  const loop = (label: number, edges: Edge[], lines: string[]) => {
    if (!edges.length) return;
    lines.push(`${label} ${X(edges[0]!.from.x)} ${Y(edges[0]!.from.y)} 0`);
    for (const e of edges) lines.push(`${label} ${X(e.to.x)} ${Y(e.to.y)} ${ang(e.angle)}`);
  };

  /* ── the board file ── */
  const emn: string[] = ['.HEADER', `BOARD_FILE 3.0 "Konium Designer" ${stamp} 1`, `${field(name)} ${units === 'mm' ? 'MM' : 'THOU'}`, '.END_HEADER'];
  const flat = doc.board.outline;
  let outline: Edge[] = doc.board.vertices.length >= 2 ? shapeEdges(doc.board.vertices) : polyEdges(flat);
  if (outline.length < 2 && flat.length >= 3) outline = polyEdges(flat);
  if (flat.length >= 3 && area(flat) < 0) outline = reversed(outline);
  if (!outline.length) notes.push('The board has no shape: the board file has no outline.');
  emn.push('.BOARD_OUTLINE ECAD', len(boardThickness(doc)));
  loop(0, outline, emn);
  // Cut-outs, and slots as cut-outs with their round ends as arcs; each clockwise
  let cut = 0;
  for (const p of doc.prims) {
    if (p.kind !== 'region' || !p.boardCutout || p.outline.length < 3) continue;
    const e = polyEdges(p.outline);
    loop(++cut, area(p.outline) > 0 ? reversed(e) : e, emn);
  }
  const keep = (c: number) => !o.components || o.components.has(c);
  const slots: PcbPad[] = [];
  for (const p of doc.prims) if (p.kind === 'pad' && p.layer === L.MULTI && p.hole > 0 && slotEnds(p)) slots.push(p);
  for (const p of slots) {
    const [a, b] = slotEnds(p)!, r = p.hole / 2, d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const n = { x: (-(b.y - a.y) / d) * r, y: ((b.x - a.x) / d) * r };            // to the left of a→b
    // Clockwise about the slot: along its right side from a to b, round b, back along its left, round a
    const a1 = { x: a.x - n.x, y: a.y - n.y }, b1 = { x: b.x - n.x, y: b.y - n.y }, b2 = { x: b.x + n.x, y: b.y + n.y }, a2 = { x: a.x + n.x, y: a.y + n.y };
    const ccw: Edge[] = [{ from: a1, to: b1, angle: 0 }, { from: b1, to: b2, angle: 180 }, { from: b2, to: a2, angle: 0 }, { from: a2, to: a1, angle: 180 }];
    loop(++cut, reversed(ccw), emn);
  }
  emn.push('.END_BOARD_OUTLINE');

  // Drilled holes: round ones (a slot is a cut-out above)
  let holes = 0;
  if (o.holes !== false) {
    const rows: string[] = [];
    for (const p of doc.prims) {
      if (p.kind === 'via' && p.hole > 0) { rows.push(`${num(p.hole / per)} ${X(p.at.x)} ${Y(p.at.y)} PTH BOARD VIA ECAD`); continue; }
      if (p.kind !== 'pad' || p.layer !== L.MULTI || !(p.hole > 0) || slotEnds(p)) continue;
      const comp = doc.components[p.component];
      const owner = comp && keep(comp.index) && comp.designator ? field(comp.designator) : 'BOARD';
      rows.push(`${num(p.hole / per)} ${X(p.at.x)} ${Y(p.at.y)} ${p.plated ? 'PTH' : 'NPTH'} ${owner} ${comp ? 'PIN' : 'MTG'} ECAD`);
    }
    holes = rows.length;
    if (rows.length) emn.push('.DRILLED_HOLES', ...rows, '.END_DRILLED_HOLES');
  }

  /* ── the parts: each one's outline in its own frame, shared where two are alike ── */
  const bodies = new Map<number, PcbBody[]>();
  for (const p of doc.prims) if (p.kind === 'body' && p.component !== 0xffff && p.outline.length >= 3) bodies.set(p.component, [...(bodies.get(p.component) ?? []), p]);
  const comments = new Map<number, string>();
  for (const p of doc.prims) if (p.kind === 'text' && p.isComment && p.component !== 0xffff && !comments.has(p.component)) comments.set(p.component, p.text);
  const packages = new Map<string, { name: string; part: string; height: number; pts: Vec2[] }>();
  const taken = new Map<string, number>();
  const placement: string[] = [];
  let parts = 0, boxed = 0, guessed = 0;
  for (const c of doc.components) {
    if (!keep(c.index) || !c.designator) continue;
    const bottom = c.layer === L.BOTTOM;
    let world: Vec2[] = [], height = 0;
    const own = bodies.get(c.index) ?? [];
    if (own.length) {
      world = convexHull(own.flatMap((b) => b.outline));
      height = Math.max(...own.map((b) => b.overall)) / UNITS_PER_MM;
    } else {
      // No body: the box of its pads
      const pads = doc.prims.filter((p): p is PcbPad => p.kind === 'pad' && p.component === c.index);
      const pts = pads.flatMap((p) => {
        const hw = p.top.w / 2, hh = p.top.h / 2, a = (p.rotation * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
        return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => ({ x: p.at.x + x! * ca - y! * sa, y: p.at.y + x! * sa + y! * ca }));
      });
      if (pts.length < 3) continue;
      world = convexHull(pts);
      height = (parseLength(c.bag.getRaw('HEIGHT') ?? '') ?? 0) / UNITS_PER_MM;
      boxed++;
      if (!(height > 0)) { height = NO_BODY_HEIGHT; guessed++; }
    }
    if (world.length < 3 || !(height > 0)) continue;
    // The angle the file states. On the bottom it is about the flipped part's own axis, and the board keeps a
    // bottom part as its footprint turned over top to bottom and then turned by its rotation, which is the
    // footprint flipped about Y and turned by half a turn more: so 180 less the board's angle there.
    const turn = ((((bottom ? 180 - c.rotation : c.rotation) % 360) + 360) % 360);
    // Back from the board to the part's own frame, by the placing rule undone: on top turned back by the angle;
    // on the bottom turned on by it (its own anticlockwise is clockwise from above) and flipped about Y
    const t = ((bottom ? turn : -turn) * Math.PI) / 180, cos = Math.cos(t), sin = Math.sin(t);
    let local = world.map((p) => { const dx = p.x - c.at.x, dy = p.y - c.at.y, x = dx * cos - dy * sin, y = dx * sin + dy * cos; return { x: bottom ? -x : x, y }; });
    if (area(local) < 0) local = local.reverse();
    local = tidy(local);
    if (local.length < 3) continue;
    const part = (comments.get(c.index) ?? c.bag.get('COMMENT') ?? '').trim() || 'NOPN';
    const shape = local.map((p) => `${num(p.x / per)},${num(p.y / per)}`);
    // (the same outline may begin at another corner in another part: taken from its least point)
    const first = shape.reduce((best, s, i) => (s < shape[best]! ? i : best), 0);
    const key = `${c.pattern}|${part}|${len(height)}|${[...shape.slice(first), ...shape.slice(0, first)].join(' ')}`;
    let pkg = packages.get(key);
    if (!pkg) {
      const base = c.pattern.trim() || 'PART', n = (taken.get(`${base}|${part}`) ?? 0) + 1;
      taken.set(`${base}|${part}`, n);
      pkg = { name: n === 1 ? base : `${base}_${n}`, part, height, pts: [...local.slice(first), ...local.slice(0, first)] };
      packages.set(key, pkg);
    }
    placement.push(`${field(pkg.name)} ${field(pkg.part)} ${field(c.designator)}`, `${X(c.at.x)} ${Y(c.at.y)} 0 ${ang(turn)} ${bottom ? 'BOTTOM' : 'TOP'} PLACED`);
    parts++;
  }
  if (placement.length) emn.push('.PLACEMENT', ...placement, '.END_PLACEMENT');
  if (boxed) notes.push(`${boxed} ${boxed === 1 ? 'part has' : 'parts have'} no 3D body: ${boxed === 1 ? 'it is' : 'they are'} written as the box of ${boxed === 1 ? 'its' : 'their'} pads${guessed ? `, ${guessed === boxed ? '' : `${guessed} of them `}${NO_BODY_HEIGHT} mm high where the footprint states no height` : ''}.`);

  /* ── the library file ── */
  const emp: string[] = ['.HEADER', `LIBRARY_FILE 3.0 "Konium Designer" ${stamp} 1`, '.END_HEADER'];
  for (const p of packages.values()) {
    emp.push('.ELECTRICAL', `${field(p.name)} ${field(p.part)} ${units === 'mm' ? 'MM' : 'THOU'} ${len(p.height)}`);
    const xy = (v: Vec2) => `${num(v.x / per)} ${num(v.y / per)}`;
    for (const v of p.pts) emp.push(`0 ${xy(v)} 0`);
    emp.push(`0 ${xy(p.pts[0]!)} 0`, '.END_ELECTRICAL');
  }
  return {
    board: { name: `${name}.emn`, text: `${emn.join('\n')}\n` }, library: { name: `${name}.emp`, text: `${emp.join('\n')}\n` },
    notes, parts, packages: packages.size, holes, cutouts: cut,
  };
}
