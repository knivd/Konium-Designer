/**
 * Read pages drawn as documents: a schematic sheet for each page, as large as the page, with everything where the page has it, and a
 * schematic library of the symbols as they are drawn there. What the reader didn't understand stays on the sheet as lines and text.
 *
 * Only the circuit is the page's: its places, shapes, names and numbers. Colours, fonts, line widths and the signs of supplies and
 * ports are Konium's own (SCH_COLOUR), so that a sheet looks like any other, whatever program printed the PDF.
 */
import type { Vec2 } from '../core/geom';
import { cfbPut, newEntry, writeCfb } from '../formats/cfb/cfb';
import { joinSchRecords } from '../formats/altium/framing';
import { storageStream } from '../formats/altium/schdoc';
import { writeSchLib } from '../formats/altium/schlib';
import { PropertyBag } from '../formats/altium/props';
import { arcThrough, lengthKeys, radius, Records, type Props } from '../formats/kicad/schematic';
import { SCH_COLOUR } from '../model/schPlace';
import { SR } from '../model/sch';
import { uniqueId } from '../model/schEdit';
import { boxOf, far, inBox, joinBox, midOf, toSeg } from './shape';
import { PACK } from './read';
import type { Stroke } from './ink';
import type { Box, PageRead, PartRead, PinRead, PortRead, PowerRead, TextRead } from './types';

/** An em in sheet units for each point of a font's size, and how far a font's cell reaches under its line, in ems. */
const EM = 0.9, UNDER = 0.214;
/** The size of everything that isn't a heading or a note, in points. */
const SIZE = 10;

/* ── texts ── */

class Fonts {
  private list = [{ size: SIZE, bold: false }];
  /** A heading's or a note's: as large as it is beside the rest of the page. */
  id(t: TextRead, scale: number): number { const size = Math.max(4, Math.round(t.size / EM * scale)); let i = this.list.findIndex((f) => f.size === size && f.bold === t.bold); if (i < 0) i = this.list.push({ size, bold: t.bold }) - 1; return i + 1; }
  size(id: number): number { return this.list[id - 1]!.size * EM; }
  keys(): Record<string, string | number | boolean> { const o: Record<string, string | number | boolean> = { FONTIDCOUNT: this.list.length }; this.list.forEach((f, i) => { o[`SIZE${i + 1}`] = f.size; o[`FONTNAME${i + 1}`] = 'Times New Roman'; if (f.bold) o[`BOLD${i + 1}`] = true; }); return o; }
}

/**
 * Where a text goes as a record: level or upwards (a text that runs down or upside down reads the other way), on the line it is on.
 * `side`: the end that keeps its place, as the letters are of another width here (0 the beginning, 1 the middle, 2 the end).
 */
function placed(t: TextRead, em: number, side: 0 | 1 | 2 = 0): { at: Vec2; keys: Props } {
  const q = ((Math.round(t.angle / 90) % 4) + 4) % 4, along = q % 2 === 1, mid = 0.35 * t.size, down = 0.35 * em + UNDER * em;
  // Its beginning and end as it reads here, and the middle of its capitals across
  const from = q === 0 ? t.at.x : q === 1 ? t.at.y : q === 2 ? t.at.x - t.width : t.at.y - t.width, across = q === 0 ? t.at.y + mid : q === 1 ? t.at.x - mid : q === 2 ? t.at.y - mid : t.at.x + mid;
  const a = from + side * t.width / 2; return { at: along ? { x: across + down, y: a } : { x: a, y: across - down }, keys: { ...(along ? { ORIENTATION: 1 } : {}), ...(side ? { JUSTIFICATION: side } : {}) } };
}
/** The end of a text beside a body that is nearest to it, or the middle of one that stands over or under it. */
function sideOf(t: TextRead, b: Box): 0 | 1 | 2 {
  const flat = Math.round(t.angle / 90) % 2 === 0, down = (((Math.round(t.angle / 90) % 4) + 4) % 4) > 1, lo = (flat ? t.at.x : t.at.y) - (down ? t.width : 0), hi = lo + t.width, [p, q] = flat ? [b.x0, b.x1] : [b.y0, b.y1]; return hi <= p + 1 ? 2 : lo >= (p + q) / 2 ? 0 : Math.abs((lo + hi) / 2 - (p + q) / 2) < 0.12 * t.width + 0.5 ? 1 : 0;
}

/* ── lines and shapes ── */

/** What a line and a fill are drawn with: Konium's own colours for the place they are in. */
interface Ways { line: number; fill: number; dark: number; bold: boolean }
const SYMBOL_WAYS: Ways = { line: SCH_COLOUR.body, fill: SCH_COLOUR.bodyFill, dark: SCH_COLOUR.body, bold: true }, NOTE_WAYS: Ways = { line: SCH_COLOUR.line, fill: SCH_COLOUR.white, dark: SCH_COLOUR.line, bold: true }, BORDER_WAYS: Ways = { line: SCH_COLOUR.frameText, fill: SCH_COLOUR.white, dark: SCH_COLOUR.frameText, bold: false };
const light = (c: number) => 0.3 * (c >> 16 & 255) + 0.59 * (c >> 8 & 255) + 0.11 * (c & 255) > 140;
type Map2 = (p: Vec2) => Vec2;
const same = (p: Vec2) => p;

/** A stroke as records: a line, a polygon, a circle, arcs, curves. */
function drawStroke(r: Records, s: Stroke, own: Props, ways: Ways, map: Map2 = same, body = false): void {
  const solid = body || s.fill !== null, look = { COLOR: s.fill !== null && !light(s.fill) && s.stroke === null ? ways.dark : ways.line, LINEWIDTH: s.stroke === null ? 0 : ways.bold && s.width > 2.4 ? 2 : 1, ...(s.dash ? { LINESTYLE: 1, LINESTYLEEXT: 1 } : {}) }, fill = solid ? { AREACOLOR: body || light(s.fill!) ? ways.fill : ways.dark, ISSOLID: true } : {};
  const curved = s.ctrl.some(Boolean), pts = s.pts.filter((p, i) => i === 0 || far(p, s.pts[i - 1]!) > 0.02 || !!s.ctrl[i - 1]);
  const bez = (a: Vec2, c: [Vec2, Vec2], b: Vec2, t: number): Vec2 => { const v = 1 - t; return { x: v * v * v * a.x + 3 * v * v * t * c[0].x + 3 * v * t * t * c[1].x + t * t * t * b.x, y: v * v * v * a.y + 3 * v * v * t * c[0].y + 3 * v * t * t * c[1].y + t * t * t * b.y }; };
  if (curved && s.closed && s.ctrl.every((c, i) => c || far(s.pts[i]!, s.pts[i + 1]!) < 0.05)) {
    // A circle or an ellipse
    const b = boxOf(s.pts.flatMap((p, i) => (i && s.ctrl[i - 1] ? [p, bez(s.pts[i - 1]!, s.ctrl[i - 1]!, p, 0.25), bez(s.pts[i - 1]!, s.ctrl[i - 1]!, p, 0.5), bez(s.pts[i - 1]!, s.ctrl[i - 1]!, p, 0.75)] : [p]))), c = midOf(b), rx = (b.x1 - b.x0) / 2, ry = (b.y1 - b.y0) / 2;
    const off = Math.max(...s.pts.slice(1).flatMap((p, i) => (s.ctrl[i] ? [0.2, 0.5, 0.8].map((t) => bez(s.pts[i]!, s.ctrl[i]!, p, t)) : [])).map((p) => Math.abs(Math.hypot((p.x - c.x) / (rx || 1), (p.y - c.y) / (ry || 1)) - 1)));
    if (rx > 0.05 && ry > 0.05 && off < 0.06) { const m = map(c), e = map({ x: c.x + rx, y: c.y }), wide = Math.abs(e.x - m.x) >= Math.abs(e.y - m.y); r.add({ RECORD: SR.ELLIPSE, ...own, ...look, ...fill, ...radius('RADIUS', wide ? rx : ry), ...radius('SECONDARYRADIUS', wide ? ry : rx) }, { LOCATION: m }); return; }
  }
  if (!curved) {
    if (s.closed || solid) {
      const p = pts.length > 2 && far(pts[0]!, pts.at(-1)!) < 0.02 ? pts.slice(0, -1) : pts; if (p.length < 3) { if (p.length === 2) r.points({ RECORD: SR.POLYLINE, ...own, ...look }, p.map(map)); return; }
      const b = boxOf(p); if (p.length === 4 && p.every((q, i) => { const n = p[(i + 1) % 4]!; return Math.abs(q.x - n.x) < 0.05 || Math.abs(q.y - n.y) < 0.05; }) && b.x1 - b.x0 > 0.05 && b.y1 - b.y0 > 0.05) { const a = map({ x: b.x0, y: b.y0 }), c = map({ x: b.x1, y: b.y1 }); r.add({ RECORD: SR.RECTANGLE, ...own, ...look, ...fill }, { LOCATION: { x: Math.min(a.x, c.x), y: Math.min(a.y, c.y) }, CORNER: { x: Math.max(a.x, c.x), y: Math.max(a.y, c.y) } }); return; }
      if (s.fill === null) r.points({ RECORD: SR.POLYLINE, ...own, ...look }, [...p, p[0]!].map(map)); else r.points({ RECORD: SR.POLYGON, ...own, ...look, ...fill }, p.map(map)); return;
    }
    if (pts.length > 1) r.points({ RECORD: SR.POLYLINE, ...own, ...look }, pts.map(map)); return;
  }
  if (s.fill !== null) {
    const p: Vec2[] = [s.pts[0]!]; for (let i = 1; i < s.pts.length; i++) { const c = s.ctrl[i - 1]; if (c) for (let k = 1; k <= 8; k++) p.push(bez(s.pts[i - 1]!, c, s.pts[i]!, k / 8)); else p.push(s.pts[i]!); }
    const q = p.filter((x, i) => i === 0 || far(x, p[i - 1]!) > 0.02); if (q.length > 3 && far(q[0]!, q.at(-1)!) < 0.02) q.pop(); if (q.length > 2) r.points({ RECORD: SR.POLYGON, ...own, ...look, ...fill }, q.map(map)); return;
  }
  // Pieces: straight runs as lines, curves as arcs where they are round, the pieces of one circle as one arc
  let run: Vec2[] = []; const flush = () => { if (run.length > 1) r.points({ RECORD: SR.POLYLINE, ...own, ...look }, run.map(map)); run = []; };
  let arc: { a: Vec2; b: Vec2; mids: Vec2[]; c: Vec2; r: number } | null = null; const end = () => { if (!arc) return; const m = arc.mids[Math.floor(arc.mids.length / 2)]!, g = far(arc.a, arc.b) < 0.05 ? { c: map(arc.c), r: arc.r, start: 0, end: 360 } : arcThrough(map(arc.a), map(m), map(arc.b)); if (g) r.add({ RECORD: SR.ARC, ...own, ...look, ...radius('RADIUS', g.r), STARTANGLE: g.start.toFixed(3), ENDANGLE: g.end.toFixed(3) }, { LOCATION: g.c }); arc = null; };
  for (let i = 1; i < s.pts.length; i++) {
    const a = s.pts[i - 1]!, b = s.pts[i]!, c = s.ctrl[i - 1];
    if (!c) { end(); if (!run.length) run.push(a); if (far(a, b) > 0.02) run.push(b); continue; }
    flush(); const m = [0.25, 0.5, 0.75].map((t) => bez(a, c, b, t)), g = arcThrough(a, m[1]!, b), round = g && g.r < 400 && [m[0]!, m[2]!].every((p) => Math.abs(far(p, g.c) - g.r) < 0.04 * g.r + 0.04);
    if (round && g) { if (arc && far(arc.c, g.c) < 0.1 + 0.03 * g.r && Math.abs(arc.r - g.r) < 0.1 + 0.03 * g.r && far(arc.b, a) < 0.05) { arc.mids.push(a, m[1]!); arc.b = b; } else { end(); arc = { a, b, mids: [m[1]!], c: g.c, r: g.r }; } continue; }
    end(); r.points({ RECORD: SR.BEZIER, ...own, ...look }, [a, c[0], c[1], b].map(map));
  }
  flush(); end();
}

/* ── the symbols: one in the library for all that are drawn alike, whichever way they are turned ── */

/** A quarter-turn with or without a mirror, as the desktop software has it: mirrored left to right first, then turned. */
interface Turn { q: number; mir: boolean }
const TURNS: Turn[] = [0, 1, 2, 3].flatMap((q) => [{ q, mir: false }, { q, mir: true }]);
const turn = (t: Turn, p: Vec2): Vec2 => { let x = t.mir ? -p.x : p.x, y = p.y; for (let i = 0; i < t.q; i++) [x, y] = [-y, x]; return { x: x + 0, y: y + 0 }; };
const back = (t: Turn, p: Vec2): Vec2 => { let { x, y } = p; for (let i = 0; i < t.q; i++) [x, y] = [y, -x]; return { x: (t.mir ? -x : x) + 0, y: y + 0 }; };
/** b after a. */
const then = (a: Turn, b: Turn): Turn => { const p = turn(b, turn(a, { x: 1, y: 0 })), o = turn(b, turn(a, { x: 0, y: 1 })); return TURNS.find((t) => { const u = turn(t, { x: 1, y: 0 }), v = turn(t, { x: 0, y: 1 }); return far(p, u) < 0.1 && far(o, v) < 0.1; })!; };
const undo = (t: Turn): Turn => TURNS.find((o) => { const n = then(t, o); return n.q === 0 && !n.mir; })!;

const pinInner = (p: PinRead): Vec2 => { const d = [[-1, 0], [0, -1], [1, 0], [0, 1]][p.dir]!; return { x: p.at.x + d[0]! * p.length, y: p.at.y + d[1]! * p.length }; };
const round = (v: number, s = 0.25) => Math.round(v / s) * s + 0;

/** What a symbol is by its lines and pins, turned `t`, about `c`. */
function likeness(p: PartRead, c: Vec2, t: Turn): string {
  const M = (q: Vec2) => { const v = turn(t, { x: q.x - c.x, y: q.y - c.y }); return `${round(v.x, 0.5)},${round(v.y, 0.5)}`; };
  const pins = p.pins.map((q) => `${q.number}|${M(q.at)}|${M(pinInner(q))}`).sort();
  const lines = p.shapes.flatMap((s) => { const b = boxOf(s.pts), a = turn(t, { x: b.x0 - c.x, y: b.y0 - c.y }), z = turn(t, { x: b.x1 - c.x, y: b.y1 - c.y }); return [`${round(Math.min(a.x, z.x), 0.5)},${round(Math.min(a.y, z.y), 0.5)},${round(Math.max(a.x, z.x), 0.5)},${round(Math.max(a.y, z.y), 0.5)}|${s.fill === null ? '' : 'f'}${s.pts.length}${s.ctrl.some(Boolean) ? 'c' : ''}`]; }).sort();
  // (a line's slant)
  const slant = p.shapes.filter((s) => s.pts.length === 2 && !s.closed).map((s) => [M(s.pts[0]!), M(s.pts[1]!)].sort().join('/')).sort();
  return `${pins.join(';')}#${lines.join(';')}#${slant.join(';')}`;
}

interface Unit { key: string; part: PartRead; /** Its middle, and the turn from it as drawn to its likeness. */ mid: Vec2; to: Turn; /** From the middle to the reference point, as this one is drawn. */ shift: Vec2 }
interface Symbol { ref: string; prefix: string; units: Map<number, Unit> }
interface Seat { symbol: Symbol; unit: number; units: number; origin: Vec2; turn: Turn; designator: string }

const KINDS: [RegExp, number, string][] = [[/^R$/, 2, 'Resistor'], [/^C$/, 2, 'Capacitor'], [/^L$/, 2, 'Inductor'], [/^(?:FB|FER|BD)$/, 2, 'Ferrite Bead'], [/^(?:F|FU)$/, 2, 'Fuse'], [/^TP$/, 1, 'Test Point'], [/^(?:H|MH|HOLE)$/, 1, 'Mounting Hole'], [/^(?:FID|FD)$/, 0, 'Fiducial'], [/^(?:JP)$/, 2, 'Jumper'], [/^(?:LED|HL)$/, 2, 'LED'], [/^RN$/, 99, ''], [/^RV$/, 3, 'Potentiometer']];
/** A library name from what stands beside a part, or from what kind of part its designator says it is. */
function nameFor(p: PartRead): string {
  const prefix = /^[A-Za-z_]+/.exec(p.designator)?.[0] ?? '', kind = KINDS.find(([re, n]) => re.test(prefix) && p.pins.length <= n)?.[2]; if (kind) return kind;
  const v = p.value.replace(/[^\p{L}\p{N}\s.,_+\-/()#]/gu, ' ').replace(/[\s/]+/g, ' ').trim(); if (v && /\p{L}/u.test(v) && v.length <= 48) return v;
  return prefix === 'D' ? 'Diode' : prefix === 'Q' ? 'Transistor' : prefix === 'Y' || prefix === 'X' ? 'Crystal' : prefix === 'SW' || prefix === 'S' ? 'Switch' : prefix === 'J' || prefix === 'P' || prefix === 'CN' ? 'Connector' : `${prefix || 'Part'} ${p.pins.length}-pin`;
}

/** A frame that a program drew as four lines is a rectangle. */
function framed(shapes: Stroke[]): Stroke[] {
  const l = shapes.filter((s) => s.pts.length === 2 && !s.ctrl[0] && s.stroke !== null && !s.dash).map((s) => ({ s, b: boxOf(s.pts) })), near = (a: number, b: number) => Math.abs(a - b) < 0.3, up = l.filter((x) => near(x.b.x0, x.b.x1) && x.b.y1 - x.b.y0 > 3), flat = l.filter((x) => near(x.b.y0, x.b.y1) && x.b.x1 - x.b.x0 > 3);
  const gone = new Set<Stroke>(), out: Stroke[] = [];
  for (const a of up) for (const b of up) {
    if (b.b.x0 - a.b.x0 < 3 || gone.has(a.s) || gone.has(b.s) || !near(a.b.y0, b.b.y0) || !near(a.b.y1, b.b.y1)) continue; const at = (y: number) => flat.find((h) => !gone.has(h.s) && near(h.b.y0, y) && near(h.b.x0, a.b.x0) && near(h.b.x1, b.b.x0)), lo = at(a.b.y0), hi = at(a.b.y1); if (!lo || !hi) continue;
    for (const x of [a, b, lo, hi]) gone.add(x.s); const { x0, y0, y1 } = a.b, x1 = b.b.x0, p = [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]; out.push({ ...a.s, pts: [...p, p[0]!], ctrl: [null, null, null, null], closed: true });
  }
  return out.length ? [...out, ...shapes.filter((s) => !gone.has(s))] : shapes;
}
/** The outlines that are a symbol's body: its rectangles that lie in no other. */
function bodiesOf(shapes: Stroke[]): Set<Stroke> {
  const l = shapes.filter((s) => { if (s.ctrl.some(Boolean) || (s.fill !== null && !light(s.fill))) return false; const q = far(s.pts[0]!, s.pts.at(-1)!) < 0.1 ? s.pts.slice(0, -1) : s.pts; return (s.closed || q.length < s.pts.length) && q.length === 4 && q.every((a, i) => { const b = q[(i + 1) % 4]!; return Math.abs(a.x - b.x) < 0.1 || Math.abs(a.y - b.y) < 0.1; }); }).map((s) => ({ s, b: boxOf(s.pts) }));
  return new Set(l.filter((x) => !l.some((y) => y !== x && y.b.x0 <= x.b.x0 + 0.1 && y.b.y0 <= x.b.y0 + 0.1 && y.b.x1 >= x.b.x1 - 0.1 && y.b.y1 >= x.b.y1 - 0.1 && (y.b.x1 - y.b.x0) * (y.b.y1 - y.b.y0) > (x.b.x1 - x.b.x0) * (x.b.y1 - x.b.y0) + 1)).map((x) => x.s));
}

/** Which component a designator belongs to, and which of its parts it is: U1A and U1B are two parts of U1. */
export function unitsOf(pages: PageRead[]): Map<PartRead, { whole: string; unit: number }> {
  const out = new Map<PartRead, { whole: string; unit: number }>(), by = new Map<string, { p: PartRead; letter: string }[]>();
  for (const pg of pages) for (const p of pg.parts) { const m = /^(.*\d)[-_.:/]?([A-Z]|\d{1,2})$/.exec(p.designator), sep = /[-_.:/][A-Z\d]{1,2}$/.test(p.designator); if (p.whole && p.whole !== p.designator) { by.set(p.whole, [...(by.get(p.whole) ?? []), { p, letter: p.designator.slice(p.whole.length).replace(/^[-_.:/]/, '') }]); continue; } if (m && (sep || /[A-Z]$/.test(p.designator))) by.set(m[1]!, [...(by.get(m[1]!) ?? []), { p, letter: m[2]! }]); }
  const all = new Set(pages.flatMap((g) => g.parts.map((p) => p.designator)));
  // U1A, and one that is only called U1, with other pins: another part of it
  for (const [whole, l] of by) { const plain = pages.flatMap((g) => g.parts).filter((p) => p.designator === whole); if (plain.length !== 1) continue; const nos = new Set(l.flatMap((x) => x.p.pins.map((q) => q.number))); if (!plain[0]!.pins.length || plain[0]!.pins.some((q) => nos.has(q.number))) continue; let n = 1; while (l.some((x) => (/^\d+$/.test(x.letter) ? +x.letter : x.letter.charCodeAt(0) - 64) === n)) n++; l.push({ p: plain[0]!, letter: /^\d/.test(l[0]!.letter) ? String(n) : String.fromCharCode(64 + n) }); all.delete(whole); }
  for (const [whole, l] of by) { if (!l.some((x) => x.p.whole) && (l.length < 2 || new Set(l.map((x) => x.letter)).size < 2 || all.has(whole))) continue; for (const x of l) { const n = /^\d+$/.test(x.letter) ? +x.letter : x.letter.charCodeAt(0) - 64; if (n >= 1 && n <= 64) out.set(x.p, { whole, unit: n }); } }
  return out;
}

export interface DrawnSheet { name: string; page: number; bytes: Uint8Array }
export interface Drawn { sheets: DrawnSheet[]; library: Uint8Array; symbols: number; parts: number; /** Net Identifier Scope to set: 1 Flat, 2 Hierarchical, 3 Global. */ scope: number }

/** Every page as a sheet, and the library. `names`: the sheets' file names by page. */
export function drawPages(pages: PageRead[], library: string, names: Map<number, string>, scope: number, source = ''): Drawn {
  const units = unitsOf(pages), symbols: Symbol[] = [], seats = new Map<PartRead, Seat>();

  /* ── one symbol for all drawn alike ── */
  const unitOf = (p: PartRead): Unit => {
    const spots = p.pins.length ? p.pins.map((q) => q.at) : [{ x: p.box.x0, y: p.box.y0 }, { x: p.box.x1, y: p.box.y1 }], mid = midOf(boxOf(p.pins.length > 1 ? spots : [{ x: p.box.x0, y: p.box.y0 }, { x: p.box.x1, y: p.box.y1 }]));
    let key = '', to = TURNS[0]!; for (const t of TURNS) { const k = likeness(p, mid, t); if (!key || k < key) { key = k; to = t; } }
    // The reference point: the middle, moved by less than half a step so that the pins lie on the grid from it
    const f = p.pins[0], off = (v: number) => { const m = ((v % 10) + 10) % 10; return m > 5 ? m - 10 : m; }, shift = f ? { x: off(f.at.x - mid.x), y: off(f.at.y - mid.y) } : { x: 0, y: 0 };
    return { key, part: p, mid, to, shift: { x: Math.abs(shift.x) === 5 ? -5 : shift.x, y: Math.abs(shift.y) === 5 ? -5 : shift.y } };
  };
  const wholes = new Map<string, PartRead[]>(); let blank = 0;
  for (const g of pages) for (const p of g.parts) { const w = units.get(p)?.whole ?? (p.designator || `\u0000${blank++}`); wholes.set(w, [...(wholes.get(w) ?? []), p]); }
  for (const [whole, l] of wholes) {
    const mine = l.map((p) => ({ p, unit: units.get(p)?.unit ?? 1, u: unitOf(p) })), named = l.find((p) => p.value) ?? l[0]!, name = nameFor({ ...named, designator: whole.startsWith('\u0000') ? '' : whole, pins: l.length > 1 ? l.flatMap((p) => p.pins) : named.pins });
    const base = name.slice(0, 60), alike = symbols.filter((s) => s.ref === base || s.ref.startsWith(`${base}_`));
    let sym = alike.find((s) => mine.every((m) => { const had = s.units.get(m.unit); return !had ? s.units.size > 1 || mine.length > 1 : had.key === m.u.key; }));
    if (!sym) { let ref = base; for (let k = 2; symbols.some((s) => s.ref.toLowerCase() === ref.toLowerCase()); k++) ref = `${base}_${k}`; sym = { ref, prefix: /^[A-Za-z_]+/.exec(whole)?.[0] ?? 'U', units: new Map() }; symbols.push(sym); }
    for (const m of mine) {
      const lib = sym.units.get(m.unit) ?? (sym.units.set(m.unit, m.u), m.u), t = then(lib.to, undo(m.u.to)), s = turn(t, lib.shift);
      seats.set(m.p, { symbol: sym, unit: m.unit, units: 0, origin: { x: m.u.mid.x + s.x, y: m.u.mid.y + s.y }, turn: t, designator: whole.startsWith('\u0000') ? '' : whole });
    }
  }
  const named = new Set(pages.flatMap((g) => [...g.labels.map((l) => l.text.text), ...g.powers.map((w) => w.name)]));
  const unitCount = (s: Symbol) => Math.max(...s.units.keys()); for (const s of seats.values()) s.units = unitCount(s.symbol);

  /* ── a part's records, in the library or on a sheet ── */
  const drawPart = (r: Records, fonts: Fonts, p: PartRead, own: Props, map: Map2, lib: boolean) => {
    // Its body has the usual colour, and lies under whatever is drawn in it
    const shapes = framed(p.shapes), body = bodiesOf(shapes); for (const s of shapes) if (body.has(s)) drawStroke(r, s, own, SYMBOL_WAYS, map, true);
    for (const s of shapes) if (!body.has(s)) drawStroke(r, s, own, SYMBOL_WAYS, map);
    for (const t of p.texts) label(r, fonts, t, own, map, lib);
    for (const q of p.pins) {
      const inn = pinInner(q); let show = 0;
      for (const [which, t, bit] of [['NAME', q.nameText, 8], ['DESIGNATOR', q.numberText, 16]] as const) {
        if (!t || !(which === 'NAME' ? q.name : q.number)) continue; const flat = q.dir % 2 === 0, tb = boxOf([t.at, { x: t.at.x + (Math.round(t.angle / 90) % 2 === 0 ? t.width : 0), y: t.at.y + (Math.round(t.angle / 90) % 2 === 0 ? 0 : t.width) }]);
        // How far from the pin's inner end it begins: a word that stands elsewhere is a text of the symbol
        const begin = which === 'NAME' ? (q.dir === 0 ? inn.x - tb.x1 : q.dir === 1 ? inn.y - tb.y1 : q.dir === 2 ? tb.x0 - inn.x : tb.y0 - inn.y) : q.dir === 0 ? tb.x0 - inn.x : q.dir === 1 ? tb.y0 - inn.y : q.dir === 2 ? inn.x - tb.x1 : inn.y - tb.y1;
        const across = Math.abs(flat ? t.at.y - inn.y : t.at.x - inn.x), upright = Math.round(t.angle / 90) % 2 === 0;
        if (upright === flat ? begin < (which === 'NAME' ? -2 : -8) || begin > 40 || across > 1.5 * t.size : which === 'NAME' && !p.shapes.some((s) => inBox(t.at, boxOf(s.pts), 1))) { label(r, fonts, t, own, map, lib); continue; }
        show |= bit;
      }
      r.add({ RECORD: SR.PIN, ...own, ELECTRICAL: 4, PINCONGLOMERATE: q.dir | show, ...lengthKeys(q.length), NAME: q.name, DESIGNATOR: q.number, COLOR: 0 }, { LOCATION: map(inn) });
    }
    for (const s of p.supplies ?? []) r.add({ RECORD: SR.PIN, ...own, ELECTRICAL: 7, PINCONGLOMERATE: 1 | 4, PINLENGTH: 0, NAME: s.name, DESIGNATOR: s.number || s.name, COLOR: 0, HIDDENNETNAME: s.net }, { LOCATION: map(p.pins[0] ? pinInner(p.pins[0]) : { x: p.box.x0, y: p.box.y0 }) });
  };
  const label = (r: Records, fonts: Fonts, t: TextRead, own: Props, map: Map2 = same, lib = false) => { const id = lib || t.size < 1.35 * SIZE * EM ? 1 : fonts.id(t, 1), q = placed(t, fonts.size(id), 1); r.add({ RECORD: SR.LABEL, ...own, TEXT: t.text, FONTID: id, COLOR: SCH_COLOUR.text, ...q.keys }, { LOCATION: map(q.at) }); };

  /* ── the library ── */
  const made = symbols.map((s) => {
    const r = new Records(), fonts = new Fonts(), n = unitCount(s);
    r.add({ RECORD: SR.COMPONENT, LIBREFERENCE: s.ref, PARTCOUNT: n + 1, DISPLAYMODECOUNT: 1, OWNERPARTID: -1, CURRENTPARTID: 1, LIBRARYPATH: '*', SOURCELIBRARYNAME: '*', TARGETFILENAME: '*', AREACOLOR: 0xb0ffff, COLOR: 0x80, DESIGNITEMID: s.ref, UNIQUEID: uniqueId() });
    let top = 0, left = 0;
    for (const [k, u] of s.units) { const o = { x: u.mid.x + u.shift.x, y: u.mid.y + u.shift.y }, M: Map2 = (p) => ({ x: Math.round((p.x - o.x) * 1000) / 1000, y: Math.round((p.y - o.y) * 1000) / 1000 }); drawPart(r, fonts, u.part, { OWNERPARTID: k }, M, true); const b = u.part.box; top = Math.max(top, b.y1 - o.y); left = Math.min(left, b.x0 - o.x); }
    r.add({ RECORD: SR.DESIGNATOR, OWNERPARTID: -1, NAME: 'Designator', TEXT: `${s.prefix}?`, FONTID: 1, COLOR: 0x800000 }, { LOCATION: { x: Math.round(left), y: Math.round(top + 2) } });
    r.add({ RECORD: SR.PARAMETER, OWNERPARTID: -1, NAME: 'Comment', TEXT: '*', FONTID: 1, COLOR: 0x800000 }, { LOCATION: { x: Math.round(left), y: Math.round(top + 12) } });
    return { libRef: s.ref, parts: n, bags: r.bags };
  });

  /* ── the sheets ── */
  const sheets = pages.map((g) => {
    const r = new Records(), fonts = new Fonts(); r.bags.push(PropertyBag.from({ HEADER: 'Protel for Windows - Schematic Capture Binary File Version 5.0', WEIGHT: 0 })); const sheetAt = r.bags.length; r.bags.push(PropertyBag.from({ RECORD: SR.SHEET }));
    const top = (props: Props, coords?: Record<string, Vec2>) => r.add({ ...props, OWNERPARTID: -1 }, coords), S = settler(g);
    // What is only drawn, under everything else
    const art = (x: Stroke) => g.border.shapes.has(x) && x.fill !== null && (x.pts.length > 6 || x.ctrl.some(Boolean));
    for (const x of [...g.shapes].sort((a, b) => a.seq - b.seq)) if (!art(x)) drawStroke(r, x, { OWNERPARTID: -1 }, g.border.shapes.has(x) ? BORDER_WAYS : NOTE_WAYS);
    for (const s of g.sheets) {
      const b = s.box, si = top({ RECORD: SR.SHEET_SYMBOL, ...sized('XSIZE', b.x1 - b.x0), ...sized('YSIZE', b.y1 - b.y0), LINEWIDTH: 1, COLOR: SCH_COLOUR.sheetSymbol, AREACOLOR: SCH_COLOUR.sheetSymbolFill, ISSOLID: true, SYMBOLTYPE: 'Normal', UNIQUEID: uniqueId() }, { LOCATION: { x: b.x0, y: b.y1 } }), of = { OWNERINDEX: si - 1, OWNERPARTID: -1 }, child = s.child === undefined ? '' : names.get(s.child) ?? '';
      const word = (record: number, text: string, t: TextRead | null, at: Vec2) => { const q = t ? placed(t, SIZE * EM) : { at, keys: {} }; r.add({ RECORD: record, ...of, TEXT: text, FONTID: 1, COLOR: SCH_COLOUR.sheetText, ...q.keys }, { LOCATION: q.at }); };
      word(SR.SHEET_NAME, s.name || child.replace(/\.[^.]+$/, ''), s.nameText, { x: b.x0, y: b.y1 + 2 }); word(SR.FILE_NAME, child || s.file, s.fileText, { x: b.x0, y: b.y0 - 12 });
      for (const e of s.entries) { const p = S.at(e.at), dist = (e.side < 2 ? b.y1 - p.y : p.x - b.x0) / 10, whole = Math.trunc(dist), part = Math.round((dist - whole) * 1e6); r.add({ RECORD: SR.SHEET_ENTRY, ...of, SIDE: e.side, DISTANCEFROMTOP: whole, ...(part ? { DISTANCEFROMTOP_FRAC1: part } : {}), NAME: e.name, IOTYPE: 0, STYLE: e.side < 2 ? 0 : 4, COLOR: SCH_COLOUR.entry, AREACOLOR: SCH_COLOUR.entryFill, TEXTCOLOR: SCH_COLOUR.entry, TEXTFONTID: 1, TEXTSTYLE: 'Full' }); }
    }
    for (const p of g.parts) {
      const seat = seats.get(p)!, o = seat.origin, ci = top({ RECORD: SR.COMPONENT, LIBREFERENCE: seat.symbol.ref, PARTCOUNT: seat.units + 1, DISPLAYMODECOUNT: 1, CURRENTPARTID: seat.unit, ...(seat.turn.q ? { ORIENTATION: seat.turn.q } : {}), ...(seat.turn.mir ? { ISMIRRORED: true } : {}), AREACOLOR: 0xb0ffff, COLOR: 0x80, DESIGNITEMID: seat.symbol.ref, SOURCELIBRARYNAME: library, UNIQUEID: uniqueId(), ...(p.pins.length > 2 && p.pins.some((q) => q.guessed) ? { KONIUMPINS: 'GUESSED' } : {}), ...(p.pins.length ? {} : { COMPONENTKIND: 0 }) }, { LOCATION: S.at(o) });
      drawPart(r, fonts, { ...p, pins: p.pins.map((q) => S.pin(q)) }, { OWNERINDEX: ci - 1, OWNERPARTID: seat.unit }, same, false);
      const of = { OWNERINDEX: ci - 1, OWNERPARTID: -1 }, body = boxOf([...p.shapes.flatMap((x) => x.pts), ...(p.shapes.length ? [] : [{ x: p.box.x0, y: p.box.y0 }, { x: p.box.x1, y: p.box.y1 }])]);
      const say = (props: Props, t: TextRead | null) => { const q = t ? placed(t, SIZE * EM, sideOf(t, body)) : { at: { x: p.box.x0, y: p.box.y1 + 2 }, keys: {} }; r.add({ ...props, ...of, FONTID: 1, COLOR: SCH_COLOUR.text, ...q.keys, ...(t ? {} : { ISHIDDEN: true }) }, { LOCATION: q.at }); };
      say({ RECORD: SR.DESIGNATOR, NAME: 'Designator', TEXT: seat.designator || `${seat.symbol.prefix}?` }, p.desText); say({ RECORD: SR.PARAMETER, NAME: 'Comment', TEXT: p.value || seat.symbol.ref }, p.valueText);
      p.notes.forEach((t, i) => { const pack = PACK.test(t.text), before = p.notes.slice(0, i).filter((x) => PACK.test(x.text) === pack).length; say({ RECORD: SR.PARAMETER, NAME: `${pack ? 'Package' : 'Note'}${before ? ` ${before + 1}` : ''}`, TEXT: t.text }, t); });
    }
    for (const [pts, w] of S.runs()) r.points({ RECORD: w.bus ? SR.BUS : SR.WIRE, OWNERPARTID: -1, LINEWIDTH: w.bus ? 2 : 1, COLOR: SCH_COLOUR.wire, UNIQUEID: uniqueId() }, pts);
    for (const e of g.entries) r.add({ RECORD: SR.BUS_ENTRY, OWNERPARTID: -1, LINEWIDTH: 1, COLOR: SCH_COLOUR.wire }, { LOCATION: S.at(e.a), CORNER: S.at(e.b) });
    for (const d of g.dots) top({ RECORD: SR.JUNCTION, COLOR: SCH_COLOUR.wire, LOCKED: true }, { LOCATION: S.at(d) });
    for (const c of g.crosses) top({ RECORD: SR.NO_ERC, COLOR: SCH_COLOUR.noErc, ISACTIVE: true, SUPPRESSALL: true, SYMBOL: 'Thin Cross' }, { LOCATION: S.at(c) });
    for (const l of g.labels) { const p = S.at(l.at), up = Math.round(l.text.angle / 90) % 2 !== 0, t = l.text, back = (((Math.round(t.angle / 90) % 4) + 4) % 4) > 1, a = (up ? t.at.y : t.at.x) - (back ? t.width : 0), h = up ? p.y : p.x, just = h > a + 0.6 * t.width ? 2 : 0; top({ RECORD: SR.NET_LABEL, TEXT: t.text, FONTID: 1, COLOR: SCH_COLOUR.netLabel, ...(up ? { ORIENTATION: 1 } : {}), ...(just ? { JUSTIFICATION: just } : {}), UNIQUEID: uniqueId() }, { LOCATION: p }); }
    for (const w of g.powers) sign(top, w, S.at(w.at), false);
    const here = new Set([...g.labels.map((l) => l.text.text), ...pages.flatMap((q) => q.powers.map((w) => w.name))]);
    for (const w of g.ports) {
      const p = S.at(w.at), up = w.dir % 2 === 1; if (w.offpage) sign(top, { ...w, ground: false }, p, true, !up); else port(top, w, p);
      // A net label of the same name on the page (or on any, where names join over all sheets) is the same net: said by a label here too.
      // And rows of marks on upright wires have their names along the wires, as level ones would lie over each other
      if ((w.offpage && up) || (w.name && (here.has(w.name) || (scope === 3 && named.has(w.name))))) top({ RECORD: SR.NET_LABEL, TEXT: w.name, FONTID: 1, COLOR: SCH_COLOUR.netLabel, ...(up ? { ORIENTATION: 1 } : {}), ...(w.dir < 2 ? { JUSTIFICATION: 2 } : {}), UNIQUEID: uniqueId() }, { LOCATION: p });
    }
    for (const t of g.texts) { const id = fonts.id(t, 1), q = placed(t, fonts.size(id)); r.add({ RECORD: SR.LABEL, OWNERPARTID: -1, TEXT: t.text, FONTID: id, COLOR: g.border.texts.has(t) ? SCH_COLOUR.frameText : SCH_COLOUR.text, ...q.keys }, { LOCATION: q.at }); }
    // (the whole page is on it, which the grid moves by less than a step)
    const W = Math.max(100, Math.ceil(g.width + Math.max(0, g.place.x) - 0.01)), H = Math.max(100, Math.ceil(g.height + Math.max(0, g.place.y) - 0.01));
    r.bags[sheetAt] = PropertyBag.from({ RECORD: SR.SHEET, ...fonts.keys(), USEMBCS: true, ISBOC: true, SHEETSTYLE: 0, USECUSTOMSHEET: true, CUSTOMX: W, CUSTOMY: H, CUSTOMXZONES: 4, CUSTOMYZONES: 4, CUSTOMMARGINWIDTH: 20, AREACOLOR: SCH_COLOUR.white, SNAPGRIDON: true, SNAPGRIDSIZE: 5, VISIBLEGRIDON: true, VISIBLEGRIDSIZE: 10, HOTSPOTGRIDON: true, HOTSPOTGRIDSIZE: 4, SYSTEMFONT: 1, DOCUMENTBORDERSTYLE: 0, ...(source ? { KONIUMPDF: `${g.page};${g.place.k.toFixed(6)};${g.place.x.toFixed(4)};${g.place.y.toFixed(4)};${source}` } : {}) });
    r.bags[0]!.setRaw('WEIGHT', String(r.bags.length - 1)); const root = newEntry('Root Entry', 'root');
    cfbPut(root, 'FileHeader', joinSchRecords(r.bags.map((bag) => ({ kind: 0, data: bag.toBytes(), bag })))); cfbPut(root, 'Storage', storageStream([]));
    return { name: names.get(g.page)!, page: g.page, bytes: writeCfb(root) };
  });
  return { sheets, library: writeSchLib(made), symbols: symbols.length, parts: seats.size, scope };
}

const sized = (k: string, v: number): Props => { const w = Math.trunc(v), f = Math.round((v - w) * 100000); return f ? { [k]: w, [`${k}_FRAC`]: f } : { [k]: w }; };

/* ── supplies, off-page marks and ports: which of the desktop software's own signs the drawn one is ── */

const DIRS: Vec2[] = [{ x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }, { x: 0, y: -1 }];
/** Shapes in the frame of something that stands at `at` and points `dir`: along, across. */
function seen(shapes: Stroke[], at: Vec2, dir: number): { pts: Vec2[]; round: boolean }[] {
  const d = DIRS[dir]!, F = (p: Vec2): Vec2 => ({ x: (p.x - at.x) * d.x + (p.y - at.y) * d.y, y: (p.y - at.y) * d.x - (p.x - at.x) * d.y });
  return shapes.map((s) => ({ pts: s.pts.map(F), round: s.closed && s.ctrl.some(Boolean) }));
}
/** 0 circle, 1 arrow, 2 bar, 4 power ground, 5 signal ground, 6 earth. */
export function styleOf(w: PowerRead): number {
  const l = seen(w.shapes, w.at, w.dir); if (l.some((x) => x.round && boxOf(x.pts).x1 - boxOf(x.pts).x0 > 1.6)) return 0;
  const pieces = l.flatMap((x) => x.pts.slice(1).map((p, i) => [x.pts[i]!, p] as const)), across = pieces.filter(([a, b]) => Math.abs(a.x - b.x) < 0.2 && Math.abs(a.y - b.y) > 1), slant = pieces.filter(([a, b]) => Math.abs(a.x - b.x) > 0.5 && Math.abs(a.y - b.y) > 0.5);
  // (a supply by its name, however many lines its sign has)
  const fed = !w.ground && !!w.text && (w.dir === 1 || /^[+-]?(?:\d|P\d+V|V[A-Z+-]|[A-Z]?V(?:CC|DD|IN|OUT|BUS|BAT|REF|SYS))/i.test(w.text.text));
  if (!slant.length) return (across.length >= 3 && !fed) || (w.ground && across.length > 1) ? 4 : 2; if (across.length && slant.length >= 3) return 6; return w.ground ? 5 : 1;
}
type Top = (p: Props, c?: Record<string, Vec2>) => number;
function sign(top: Top, w: PowerRead | (PortRead & { ground: boolean }), at: Vec2, offpage: boolean, named = !!w.text): void {
  top({ RECORD: SR.POWER_PORT, STYLE: offpage ? 0 : styleOf(w), ...(w.dir ? { ORIENTATION: w.dir } : {}), TEXT: w.name, SHOWNETNAME: named, COLOR: SCH_COLOUR.power, FONTID: 1, ...(offpage ? { ISCROSSSHEETCONNECTOR: true } : {}), UNIQUEID: uniqueId() }, { LOCATION: at });
}
function port(top: Top, w: PortRead, at: Vec2): void {
  // (as long as its name needs here; the port's frame runs right or up from its lower end)
  const len = Math.max(Math.round(w.reach), Math.ceil((w.name.length * 0.6 * SIZE * EM + 12) / 10) * 10), up = w.dir % 2 === 1, loc = w.dir === 2 ? { x: at.x - len, y: at.y } : w.dir === 3 ? { x: at.x, y: at.y - len } : at, l = seen(w.shapes, w.at, w.dir), far0 = Math.max(...l.flatMap((x) => x.pts.map((p) => p.x)));
  const pointed = (end: number) => l.some((x) => x.pts.some((p) => Math.abs(p.x - end) < 1 && Math.abs(p.y) < 1)), near = pointed(0), away = pointed(far0), [a, b] = w.dir < 2 ? [near, away] : [away, near], style = (up ? 4 : 0) + (a && b ? 3 : a ? (up ? 2 : 1) : b ? (up ? 1 : 2) : 0);
  top({ RECORD: SR.PORT, NAME: w.name, STYLE: style, IOTYPE: 0, WIDTH: len, HEIGHT: 10, ALIGNMENT: 1, COLOR: SCH_COLOUR.port, AREACOLOR: SCH_COLOUR.portFill, TEXTCOLOR: SCH_COLOUR.port, FONTID: 1, TEXTFONTID: 1, UNIQUEID: uniqueId() }, { LOCATION: loc });
}

/* ── what connects, on one point where it meets ── */

/**
 * A drawing's ends meet within its own drawing accuracy; documents connect only what lies on one point. Every point where something
 * connects goes to the place its first neighbour went to: the grid where it lies on it.
 */
function settler(g: PageRead) {
  const seats = new Map<string, Vec2[]>(), cell = (v: number) => Math.floor(v), grid = (v: number) => { const r = Math.round(v); return Math.abs(v - r) < 0.36 ? r : Math.round(v * 20) / 20; };
  const at = (p: Vec2): Vec2 => { for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) { const h = seats.get(`${cell(p.x) + i},${cell(p.y) + k}`)?.find((q) => far(q, p) < 0.75); if (h) return h; } const q = { x: grid(p.x), y: grid(p.y) }, key = `${cell(q.x)},${cell(q.y)}`; const l = seats.get(key); if (l) l.push(q); else seats.set(key, [q]); return q; };
  // Level and upright wires stay so: their two ends share the coordinate
  const wires = g.wires.map((w) => { const a0 = at(w.a); let b0 = at(w.b); if (Math.abs(w.a.y - w.b.y) < 0.15 && a0.y !== b0.y) b0 = { x: b0.x, y: a0.y }; if (Math.abs(w.a.x - w.b.x) < 0.15 && a0.x !== b0.x) b0 = { x: a0.x, y: b0.y }; return { a: a0, b: b0, w }; }).filter((w) => far(w.a, w.b) > 0.1);
  /** On a wire it lies on, exactly. */
  const onWire = (p: Vec2): Vec2 => { const q = at(p); for (const { a, b } of wires) { if (toSeg(q, [a, b]) > 0.8) continue; if (far(q, a) < 0.8) return a; if (far(q, b) < 0.8) return b; if (a.y === b.y && q.y !== a.y) return { x: q.x, y: a.y }; if (a.x === b.x && q.x !== a.x) return { x: a.x, y: q.y }; } return q; };
  return {
    at: onWire,
    pin(q: PinRead): PinRead { const p = onWire(q.at), inn = pinInner(q), length = q.length ? Math.max(0.1, q.dir % 2 === 0 ? Math.abs(p.x - round(inn.x, 0.05)) : Math.abs(p.y - round(inn.y, 0.05))) : 0; return { ...q, at: p, length: Math.round(length * 1000) / 1000 }; },
    /** Wires end to end in one look as one with corners. */
    runs(): [Vec2[], PageRead['wires'][number]][] {
      const k = (p: Vec2) => `${p.x},${p.y}`, ends = new Map<string, number[]>(); wires.forEach((w, i) => { for (const p of [w.a, w.b]) ends.set(k(p), [...(ends.get(k(p)) ?? []), i]); });
      const stop = new Set<string>([...g.dots, ...g.labels.map((l) => l.at), ...g.powers.map((l) => l.at), ...g.ports.map((l) => l.at), ...g.parts.flatMap((p) => p.pins.map((q) => q.at))].map((p) => k(onWire(p)))), used = new Set<number>(), out: [Vec2[], PageRead['wires'][number]][] = [];
      const next = (i: number, p: Vec2) => { const l = ends.get(k(p))!; if (stop.has(k(p)) || l.length !== 2) return -1; const j = l[0] === i ? l[1]! : l[0]!; const a = wires[i]!.w, b = wires[j]!.w; return used.has(j) || j === i || a.color !== b.color || a.bus !== b.bus || Math.abs(a.width - b.width) > 0.2 ? -1 : j; };
      wires.forEach((w, i) => { if (used.has(i)) return; used.add(i); const pts = [w.a, w.b]; for (const head of [false, true]) { let c = i; for (;;) { const p = head ? pts[0]! : pts.at(-1)!, j = next(c, p); if (j < 0) break; used.add(j); const o = wires[j]!, q = k(o.a) === k(p) ? o.b : o.a; if (head) pts.unshift(q); else pts.push(q); c = j; } }
        // (corners only)
        const l = pts.filter((p, n) => n === 0 || n === pts.length - 1 || Math.abs((p.x - pts[n - 1]!.x) * (pts[n + 1]!.y - p.y) - (p.y - pts[n - 1]!.y) * (pts[n + 1]!.x - p.x)) > 1e-6); out.push([l, w.w]); });
      return out;
    },
  };
}
void inBox; void joinBox; void back; export type { Box };
