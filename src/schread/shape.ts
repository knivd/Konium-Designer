/** The geometry a page is taken apart with: strokes as items with their straight pieces, boxes, distances, and what lies where. */
import type { Vec2 } from '../core/geom';
import type { Ink, Stroke } from './ink';
import type { Box } from './types';

export interface Item {
  id: number; s: Stroke; segs: [Vec2, Vec2][]; box: Box;
  /** A single straight piece, not closed. */
  line: [Vec2, Vec2] | null;
  dir: 'h' | 'v' | null;
  /** A small filled disc or square: a junction's dot. */
  dot: { c: Vec2; r: number } | null;
  /** Strokes drawn with no text between them share it. */
  run: number;
  style: string;
}

export const boxOf = (pts: readonly Vec2[]): Box => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of pts) { if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y; } return { x0, y0, x1, y1 }; };
export const joinBox = (a: Box, b: Box): Box => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });
export const boxGap = (a: Box, b: Box): number => Math.hypot(Math.max(0, a.x0 - b.x1, b.x0 - a.x1), Math.max(0, a.y0 - b.y1, b.y0 - a.y1));
export const inBox = (p: Vec2, b: Box, m = 0): boolean => p.x >= b.x0 - m && p.x <= b.x1 + m && p.y >= b.y0 - m && p.y <= b.y1 + m;
export const midOf = (b: Box): Vec2 => ({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 });
export const far = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);

/** From a point to a straight piece. */
export function toSeg(p: Vec2, [a, b]: readonly [Vec2, Vec2]): number {
  const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
const side = (a: Vec2, b: Vec2, p: Vec2) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
export function segGap(s: readonly [Vec2, Vec2], t: readonly [Vec2, Vec2]): number {
  if (side(s[0], s[1], t[0]) * side(s[0], s[1], t[1]) < 0 && side(t[0], t[1], s[0]) * side(t[0], t[1], s[1]) < 0) return 0;
  return Math.min(toSeg(s[0], t), toSeg(s[1], t), toSeg(t[0], s), toSeg(t[1], s));
}
/** Nearest distance of two items, not counted out beyond `most` (many-cornered shapes far apart needn't be measured). */
export function itemGap(a: Item, b: Item, most = 8): number {
  const ab = a.box, bb = b.box, apart = boxGap(ab, bb); if (apart > most) return apart;
  let m = Infinity; const big = a.segs.length * b.segs.length > 64;
  for (const s of a.segs) {
    if (big && (Math.min(s[0].x, s[1].x) - most > bb.x1 || Math.max(s[0].x, s[1].x) + most < bb.x0 || Math.min(s[0].y, s[1].y) - most > bb.y1 || Math.max(s[0].y, s[1].y) + most < bb.y0)) continue;
    for (const t of b.segs) { if (big && (Math.min(t[0].x, t[1].x) - most > Math.max(s[0].x, s[1].x) || Math.max(t[0].x, t[1].x) + most < Math.min(s[0].x, s[1].x) || Math.min(t[0].y, t[1].y) - most > Math.max(s[0].y, s[1].y) || Math.max(t[0].y, t[1].y) + most < Math.min(s[0].y, s[1].y))) continue; const d = segGap(s, t); if (d < m) { m = d; if (m <= 0) return m; } }
  }
  return m;
}
/** Whether a point is inside a closed shape. */
export function inside(p: Vec2, it: Item): boolean {
  let c = false; for (const [a, b] of it.segs) if ((a.y > p.y) !== (b.y > p.y) && p.x < a.x + (p.y - a.y) * (b.x - a.x) / (b.y - a.y)) c = !c; return c;
}

/** Straight pieces of a stroke; a curve in eight. */
export function pieces(s: Stroke): [Vec2, Vec2][] {
  const out: [Vec2, Vec2][] = [];
  for (let i = 1; i < s.pts.length; i++) {
    const a = s.pts[i - 1]!, b = s.pts[i]!, c = s.ctrl[i - 1];
    if (!c) { if (a.x !== b.x || a.y !== b.y) out.push([a, b]); continue; }
    let p = a; for (let k = 1; k <= 8; k++) { const u = k / 8, v = 1 - u, q = { x: v * v * v * a.x + 3 * v * v * u * c[0].x + 3 * v * u * u * c[1].x + u * u * u * b.x, y: v * v * v * a.y + 3 * v * v * u * c[0].y + 3 * v * u * u * c[1].y + u * u * u * b.y }; out.push([p, q]); p = q; }
  }
  if (s.closed && s.pts.length > 2) { const a = s.pts.at(-1)!, b = s.pts[0]!; if (far(a, b) > 1e-6) out.push([a, b]); }
  return out;
}

const hex = (n: number | null) => (n === null ? '-' : n.toString(16));

export function itemOf(s: Stroke, id: number, run: number): Item {
  const segs = pieces(s), box = boxOf(segs.flat()), line = !s.closed && segs.length === 1 ? segs[0]! : null;
  const dir = line ? (Math.abs(line[0].y - line[1].y) < 0.12 && Math.abs(line[0].x - line[1].x) > 0.3 ? 'h' : Math.abs(line[0].x - line[1].x) < 0.12 && Math.abs(line[0].y - line[1].y) > 0.3 ? 'v' : null) : null;
  const w = box.x1 - box.x0, h = box.y1 - box.y0, dot = s.closed && s.fill !== null && s.fill !== 0xffffff && w < 9 && h < 9 && w > 0.4 && Math.abs(w - h) < 0.25 * Math.max(w, h) && segs.length >= 8 ? { c: midOf(box), r: (w + h) / 4 } : null;
  return { id, s, segs, box, line, dir, dot, run, style: `${hex(s.stroke)}|${s.stroke === null ? hex(s.fill) : ''}|${(Math.round(s.width * 20) / 20).toFixed(2)}${s.dash ? 'd' : ''}` };
}

/** Things looked up by place. */
export class Places<T> {
  private cells = new Map<number, T[]>();
  constructor(private size = 10) {}
  add(b: Box, v: T): void { for (let x = Math.floor(b.x0 / this.size); x <= Math.floor(b.x1 / this.size); x++) for (let y = Math.floor(b.y0 / this.size); y <= Math.floor(b.y1 / this.size); y++) { const k = (x + 20000) * 100003 + y + 20000, l = this.cells.get(k); if (l) l.push(v); else this.cells.set(k, [v]); } }
  near(b: Box, m = 0): Set<T> { const out = new Set<T>(); for (let x = Math.floor((b.x0 - m) / this.size); x <= Math.floor((b.x1 + m) / this.size); x++) for (let y = Math.floor((b.y0 - m) / this.size); y <= Math.floor((b.y1 + m) / this.size); y++) for (const v of this.cells.get((x + 20000) * 100003 + y + 20000) ?? []) out.add(v); return out; }
  at(p: Vec2, m = 0): Set<T> { return this.near({ x0: p.x, y0: p.y, x1: p.x, y1: p.y }, m); }
}
/** Items by the cells their pieces pass (a long frame isn't everywhere it encloses). */
export function placeItems(items: Item[]): Places<Item> {
  const p = new Places<Item>(10); for (const it of items) for (const [a, b] of it.segs) p.add(boxOf([a, b]), it); return p;
}

export class Sets { private p: number[]; constructor(n: number) { this.p = Array.from({ length: n }, (_, i) => i); } find(i: number): number { while (this.p[i] !== i) { this.p[i] = this.p[this.p[i]!]!; i = this.p[i]!; } return i; } join(a: number, b: number): void { this.p[this.find(a)] = this.find(b); } }

/** The page's strokes and text without what isn't drawing: the page's own ground, white patches under text, letters drawn as lines under searchable text, and anything drawn twice. */
export function cleaned(ink: Ink): Ink {
  const area = ink.width * ink.height, runs = ink.runs.map((r) => ({ ...r })), drop = new Set<Stroke>();
  // Letters as lines right after each hidden text (KiCad)
  const order = ink.strokes; let k = 0;
  const hid = runs.filter((r) => r.hidden).sort((a, b) => a.seq - b.seq);
  for (const r of hid) {
    while (k < order.length && order[k]!.seq < r.seq) k++;
    const c = Math.cos(r.angle * Math.PI / 180), n = Math.sin(r.angle * Math.PI / 180);
    for (let j = k; j < order.length; j++) {
      const s = order[j]!; const all = s.pts.every((p) => { const dx = p.x - r.at.x, dy = p.y - r.at.y, u = dx * c + dy * n, v = -dx * n + dy * c; return u > -0.6 * r.size && u < r.width * 1.7 + 1.2 * r.size && v > -0.7 * r.size && v < 1.7 * r.size; });
      if (!all) break;
      // (a flag of a few straight edges after the letters is no letter)
      const f = s.pts[0]!, l = s.pts.at(-1)!, round = s.closed || far(f, l) < 0.05, corners = s.pts.length - (far(f, l) < 0.05 ? 1 : 0); if (round && corners >= 4 && corners <= 6 && s.pts.every((p, i) => i === 0 || far(p, s.pts[i - 1]!) > 0.3 * r.size || far(p, s.pts[i - 1]!) < 0.02) && !s.ctrl.some(Boolean)) break;
      drop.add(s); k = j + 1;
    }
  }
  let ground: number | undefined; const first = ink.strokes[Math.min(6, ink.strokes.length - 1)]?.seq ?? 0;
  const seen = new Map<string, Stroke>(), strokes: Stroke[] = [], q = (v: number) => Math.round(v * 25);
  for (const s of ink.strokes) {
    if (drop.has(s)) continue;
    const b = boxOf(s.pts), a = (b.x1 - b.x0) * (b.y1 - b.y0);
    if (s.fill !== null && a > 0.6 * area && ground === undefined && s.seq <= first) ground = s.fill;
    if (s.stroke === null && s.fill !== null && (a > 0.8 * area || (s.fill === 0xffffff && (ground === undefined || ground === 0xffffff)) || (s.fill === ground && a > 0.3 * area))) continue;
    if (s.stroke === null && s.fill === null) continue;
    if (b.x1 - b.x0 < 0.02 && b.y1 - b.y0 < 0.02) continue;
    if (s.stroke === 0xffffff && (s.fill === null || s.fill === 0xffffff)) continue;
    const pts = s.pts.map((p) => `${q(p.x)},${q(p.y)}`), fwd = pts.join(' '), key = s.pts.length === 2 && pts[1]! < pts[0]! ? `${pts[1]} ${pts[0]}` : fwd, had = seen.get(key);
    if (had) { if (s.stroke !== null) { had.stroke = s.stroke; had.width = s.width; } if (s.fill !== null) had.fill = s.fill; if (s.closed) had.closed = true; continue; }
    const c = { ...s }; seen.set(key, c); strokes.push(c);
  }
  // Text written twice in one place, words of hidden text apart
  const out: typeof runs = []; const at = new Map<string, number>(), seqs = ink.strokes.map((s) => s.seq).sort((a, b) => a - b);
  const drawnBetween = (a: number, b: number) => { let lo = 0, hi = seqs.length; while (lo < hi) { const m = (lo + hi) >> 1; if (seqs[m]! <= a) lo = m + 1; else hi = m; } return lo < seqs.length && seqs[lo]! < b; };
  for (const r of runs) {
    if (r.color === 0xffffff && !r.hidden) continue;
    const id = `${r.text}|${Math.round(r.at.x * 4)}|${Math.round(r.at.y * 4)}|${Math.round(r.angle)}`; if (at.has(id)) continue; at.set(id, 1);
    const p = out.at(-1);
    if (p && r.hidden && p.hidden && !drawnBetween(p.seq, r.seq) && p.color === r.color && Math.abs(p.size - r.size) < 0.01 * p.size && Math.abs(p.angle - r.angle) < 0.5) {
      const c = Math.cos(p.angle * Math.PI / 180), n = Math.sin(p.angle * Math.PI / 180), dx = r.at.x - p.at.x, dy = r.at.y - p.at.y, along = dx * c + dy * n, off = Math.abs(-dx * n + dy * c);
      if (off < 0.05 * p.size && along > 0 && along - p.width < 1.6 * p.size && along - p.width > -0.3 * p.size) { p.text += ` ${r.text}`; p.width = along + r.width; p.seq = r.seq; continue; }
    }
    out.push(r);
  }
  return { ...ink, strokes, runs: out, ...(ground !== undefined ? { ground } : {}) };
}
