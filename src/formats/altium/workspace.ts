/**
 * The area a PcbDoc's places lie in: 0 to 100 inches each way from its lower left corner. A board
 * made from another tool's file is brought into it whole. Another tool lets a board stand anywhere
 * (Gerber files from KiCad lie below zero, an Allegro drawing's origin may be yards from its board),
 * and what is written left of or below zero is outside the area the desktop software shows.
 *
 * Everything moves by the same distance, the origin with it, so the coordinates read in the other
 * tool stay what they were. An origin too far away for that is put at the board's corner, and loose
 * drawings further off than the area is wide are left out; both are told.
 */
import { UNITS_PER_MIL, formatAltiumLength, parseLength } from '../../core/units';
import type { Vec2 } from '../../core/geom';
import { PCB_TAG, type PcbRawRecord } from './framing';
import { ARC, FILL, PAD, TEXT, TRACK, VIA, get } from './pcbLayouts';
import { transformRecord } from './pcbTransform';
import { readVertices, writeVertices } from './pcbdoc';
import type { PropertyBag } from './props';

/** 100 inches, in the file's units. */
export const WORKSPACE = 100_000 * UNITS_PER_MIL;
/** How far in from the corner a board that has to move is put (one that lies in the area already stays exactly where it is). */
const INSET = 1000 * UNITS_PER_MIL;

export interface Extent { x0: number; y0: number; x1: number; y1: number }
export const noExtent = (): Extent => ({ x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
export const widen = (e: Extent, p: Vec2, by = 0): void => {
  if (p.x - by < e.x0) e.x0 = p.x - by; if (p.x + by > e.x1) e.x1 = p.x + by; if (p.y - by < e.y0) e.y0 = p.y - by; if (p.y + by > e.y1) e.y1 = p.y + by;
};

export interface Shift { d: Vec2; origin: Vec2; /** The origin was too far off: the board's corner now. */ corner: boolean; /** More lies about than the area holds: what is outside it after the move. */ beyond: boolean }

/** How everything has to move to lie in the area (`all`: everything, `board`: the board's shape), or null when it does already. */
export function shiftInto(all: Extent, board: Extent, origin: Vec2): Shift | null {
  const within = (lo: number, hi: number) => lo >= 0 && hi <= WORKSPACE, inside = (lo: number, hi: number, o: number) => within(lo, hi) && within(o, o), room = WORKSPACE - 2 * INSET;
  if (!Number.isFinite(all.x0) || (inside(all.x0, all.x1, origin.x) && inside(all.y0, all.y1, origin.y))) return null;
  const reach = { x0: Math.min(all.x0, origin.x), y0: Math.min(all.y0, origin.y), x1: Math.max(all.x1, origin.x), y1: Math.max(all.y1, origin.y) };
  const corner = reach.x1 - reach.x0 > room || reach.y1 - reach.y0 > room, e = corner ? all : reach, b = Number.isFinite(board.x0) ? board : all;
  let beyond = false;
  const axis = (lo: number, hi: number, o: number, b0: number, b1: number): number => {
    if (corner ? within(lo, hi) : inside(lo, hi, o)) return 0;
    if (hi - lo <= room) return INSET - lo;
    // More than fits: the board first, and as much of what lies left of or below it as there is room for
    beyond = true;
    return INSET - Math.min(b0, Math.max(lo, b1 - room));
  };
  const d = { x: Math.round(axis(e.x0, e.x1, origin.x, b.x0, b.x1)), y: Math.round(axis(e.y0, e.y1, origin.y, b.y0, b.y1)) };
  return { d, corner, beyond, origin: corner ? { x: Math.round(b.x0 + d.x), y: Math.round(b.y0 + d.y) } : { x: origin.x + d.x, y: origin.y + d.y } };
}

/** The places a primitive's record has, and how far it reaches round them. */
function seeRecord(e: Extent, r: PcbRawRecord): void {
  const s = r.subs[0]!, at = (x: number | undefined, y: number | undefined) => { if (x !== undefined && y !== undefined) widen(e, { x, y }); };
  switch (r.tag) {
    case PCB_TAG.TRACK: at(get(s, TRACK.x1), get(s, TRACK.y1)); at(get(s, TRACK.x2), get(s, TRACK.y2)); break;
    case PCB_TAG.ARC: {
      // Along it (a shallow arc's centre may be far off, where nothing is drawn)
      const x = get(s, ARC.cx) ?? 0, y = get(s, ARC.cy) ?? 0, r0 = get(s, ARC.radius) ?? 0, a = get(s, ARC.start) ?? 0, sweep = (((get(s, ARC.end) ?? 360) - a) % 360 + 360) % 360 || 360;
      for (let i = 0; i <= 8; i++) { const t = ((a + (sweep * i) / 8) * Math.PI) / 180; at(x + r0 * Math.cos(t), y + r0 * Math.sin(t)); }
      break;
    }
    case PCB_TAG.VIA: at(get(s, VIA.x), get(s, VIA.y)); break;
    case PCB_TAG.FILL: at(get(s, FILL.x1), get(s, FILL.y1)); at(get(s, FILL.x2), get(s, FILL.y2)); break;
    case PCB_TAG.TEXT: at(get(s, TEXT.x), get(s, TEXT.y)); break;
    case PCB_TAG.PAD: { const p = r.subs[4]; if (p) at(get(p, PAD.x), get(p, PAD.y)); break; }
    default: transformRecord(r, (p) => { widen(e, p); return p; });
  }
}

export interface Placed { board: PropertyBag; comps: PropertyBag[]; polygons: PropertyBag[]; /** Every list of primitives' records. */ records: PcbRawRecord[][] }

const lengthOf = (b: PropertyBag, k: string): number => parseLength(b.getRaw(k)) ?? 0;
/** A shape's vertices without the closing copy of the first (writeVertices writes it). */
const openVertices = (b: PropertyBag) => { const vs = readVertices(b), a = vs[0], z = vs.at(-1); return vs.length > 2 && a && z && !z.arc && a.p.x === z.p.x && a.p.y === z.p.y ? vs.slice(0, -1) : vs; };
const seeVertices = (e: Extent, b: PropertyBag): void => { for (const v of readVertices(b)) widen(e, v.p); };

/** Everything's extent and the board shape's, as a new document's parts have them. */
export function extentsOf(p: Placed): { all: Extent; board: Extent } {
  const all = noExtent(), board = noExtent();
  seeVertices(board, p.board);
  for (const l of p.records) for (const r of l) seeRecord(all, r);
  for (const c of p.comps) widen(all, { x: lengthOf(c, 'X'), y: lengthOf(c, 'Y') });
  for (const b of p.polygons) seeVertices(all, b);
  if (Number.isFinite(board.x0)) { widen(all, { x: board.x0, y: board.y0 }); widen(all, { x: board.x1, y: board.y1 }); }
  return { all, board };
}

/** The parts of a new document moved into the area, in place (`carry`: what a record has beside its bytes, to the moved one). Returns what is to be told. */
export function bringInto(p: Placed, carry: (from: PcbRawRecord, to: PcbRawRecord) => void): string[] {
  const { all, board } = extentsOf(p), origin = { x: lengthOf(p.board, 'ORIGINX'), y: lengthOf(p.board, 'ORIGINY') }, s = shiftInto(all, board, origin);
  if (!s) return [];
  const { d } = s, told: string[] = [], by = (q: Vec2): Vec2 => ({ x: q.x + d.x, y: q.y + d.y });
  const put = (b: PropertyBag, k: string, v: number) => b.set(k, formatAltiumLength(v));
  const verts = (b: PropertyBag) => { const vs = openVertices(b); if (vs.length) writeVertices(b, vs.map((v) => ({ p: by(v.p), ...(v.arc ? { arc: { ...v.arc, c: by(v.arc.c) } } : {}) }))); };
  put(p.board, 'ORIGINX', s.origin.x); put(p.board, 'ORIGINY', s.origin.y);
  if (s.corner) told.push('The file\'s origin is too far from its board for a 100 inch work area: the origin is at the board\'s corner here');
  if (d.x || d.y) {
    verts(p.board);
    for (const [at, size, by1] of [['SHEETX', 'SHEETWIDTH', d.x], ['SHEETY', 'SHEETHEIGHT', d.y]] as const) {
      const a = lengthOf(p.board, at), end = Math.min(WORKSPACE, a + lengthOf(p.board, size) + by1), start = a ? Math.max(0, a + by1) : 0;
      put(p.board, at, start); put(p.board, size, Math.max(INSET, end - start));
    }
    for (const [k, v] of [['VP.LX', d.x], ['VP.HX', d.x], ['VP.LY', d.y], ['VP.HY', d.y]] as const) if (p.board.has(k)) p.board.set(k, String(Math.round(p.board.float(k) + v)));
    for (const c of p.comps) { put(c, 'X', lengthOf(c, 'X') + d.x); put(c, 'Y', lengthOf(c, 'Y') + d.y); }
    for (const b of p.polygons) verts(b);
    for (const l of p.records) l.forEach((r, i) => { const to = transformRecord(r, by); carry(r, to); l[i] = to; });
  }
  if (s.beyond) {
    // Loose drawings that lie wholly outside go; a part, or a pour's copper, stays with what it belongs to
    let gone = 0, parts = 0;
    const out = (e: Extent) => e.x1 < 0 || e.y1 < 0 || e.x0 > WORKSPACE || e.y0 > WORKSPACE;
    for (const l of p.records) {
      const stay = l.filter((r) => { if (r.tag === PCB_TAG.PAD) return true; const b = r.subs[0]!, owned = (b[7]! & b[8]!) !== 0xff || (b[5]! & b[6]!) !== 0xff; const e = noExtent(); seeRecord(e, r); return owned || !out(e); });
      gone += l.length - stay.length; if (stay.length < l.length) { l.length = 0; for (const r of stay) l.push(r); }
    }
    for (const c of p.comps) { const e = noExtent(); widen(e, { x: lengthOf(c, 'X'), y: lengthOf(c, 'Y') }); if (out(e)) parts++; }
    if (gone) told.push(`Drawings more than 100 inches from the board left out: ${gone}`);
    if (parts) told.push(`Parts that lie outside the 100 inch work area round the board: ${parts}`);
  }
  return told;
}
