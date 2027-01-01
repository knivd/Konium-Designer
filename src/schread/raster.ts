/** Ink painted as a picture, for a page whose letters are drawn as lines or outlines: no text says what they are, so they are looked at (scan.ts). */
import type { Vec2 } from '../core/geom';
import type { Ink, Stroke } from './ink';
import type { Picture } from './trace';

/** A stroke's corners, its curves in short pieces. */
function flat(s: Stroke, k: number): Vec2[] {
  const out: Vec2[] = [s.pts[0]!]; for (let i = 1; i < s.pts.length; i++) { const c = s.ctrl[i - 1], a = s.pts[i - 1]!, b = s.pts[i]!; if (!c) { out.push(b); continue; } const n = Math.max(2, Math.min(24, Math.ceil(Math.sqrt((Math.hypot(c[0].x - a.x, c[0].y - a.y) + Math.hypot(c[1].x - c[0].x, c[1].y - c[0].y) + Math.hypot(b.x - c[1].x, b.y - c[1].y)) * k)))); for (let j = 1; j <= n; j++) { const t = j / n, u = 1 - t; out.push({ x: u * u * u * a.x + 3 * u * u * t * c[0].x + 3 * u * t * t * c[1].x + t * t * t * b.x, y: u * u * u * a.y + 3 * u * u * t * c[0].y + 3 * u * t * t * c[1].y + t * t * t * b.y }); } } return out;
}

/** The page at `most` pixels or fewer, at six to the point (or `fine`) where that fits. */
export function paint(ink: Ink, most = 24e6, fine = 6): Picture {
  const k = Math.min(fine, Math.sqrt(most / (ink.width * ink.height))), W = Math.max(1, Math.round(ink.width * k)), H = Math.max(1, Math.round(ink.height * k)), data = new Uint8Array(W * H * 3).fill(255), P = (v: Vec2): Vec2 => ({ x: v.x * k, y: H - v.y * k });
  const put = (x: number, y: number, c: number) => { if (x < 0 || y < 0 || x >= W || y >= H) return; const i = (y * W + x) * 3; data[i] = c >> 16; data[i + 1] = (c >> 8) & 255; data[i + 2] = c & 255; };
  const filled = (rings: Vec2[][], c: number) => { let y0 = Infinity, y1 = -Infinity; for (const r of rings) for (const p of r) { y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); } for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(H - 1, Math.ceil(y1)); y++) { const at: number[] = [], m = y + 0.5; for (const r of rings) for (let i = 0; i < r.length; i++) { const a = r[i]!, b = r[(i + 1) % r.length]!; if ((a.y > m) !== (b.y > m)) at.push(a.x + (m - a.y) / (b.y - a.y) * (b.x - a.x)); } at.sort((a, b) => a - b); for (let i = 0; i + 1 < at.length; i += 2) for (let x = Math.max(0, Math.round(at[i]!)); x < Math.min(W, Math.max(Math.round(at[i + 1]!), Math.round(at[i]!) + 1)); x++) put(x, y, c); } };
  const drawn = (l: Vec2[], width: number, c: number) => { const r = Math.max(0.9, width * k / 2); for (let i = 1; i < l.length; i++) { const a = l[i - 1]!, b = l[i]!, dx = b.x - a.x, dy = b.y - a.y, q = dx * dx + dy * dy; for (let y = Math.max(0, Math.floor(Math.min(a.y, b.y) - r)); y <= Math.min(H - 1, Math.ceil(Math.max(a.y, b.y) + r)); y++) { 
    // (of a long slanting line only what lies near it on this row)
    let x0 = Math.min(a.x, b.x) - r, x1 = Math.max(a.x, b.x) + r; if (Math.abs(dy) > 1e-6) { const s = Math.hypot(1, dx / dy) * r + 1, m = a.x + (y + 0.5 - a.y) / dy * dx; x0 = Math.max(x0, m - s - Math.abs(dx / dy)); x1 = Math.min(x1, m + s + Math.abs(dx / dy)); }
    for (let x = Math.max(0, Math.floor(x0)); x <= Math.min(W - 1, Math.ceil(x1)); x++) { const t = q ? Math.max(0, Math.min(1, ((x + 0.5 - a.x) * dx + (y + 0.5 - a.y) * dy) / q)) : 0; if (Math.hypot(x + 0.5 - a.x - t * dx, y + 0.5 - a.y - t * dy) <= r) put(x, y, c); } } } };
  // (the rings of one path are one shape: a letter and the hole in it)
  for (let i = 0; i < ink.strokes.length;) { const s = ink.strokes[i]!; let j = i + 1; if (s.fill !== null) while (j < ink.strokes.length && ink.strokes[j]!.seq === s.seq && ink.strokes[j]!.fill === s.fill) j++; const group = ink.strokes.slice(i, j); i = j; if (s.fill !== null) filled(group.map((g) => flat(g, k).map(P)), s.fill); for (const g of group) if (g.stroke !== null) drawn(flat(g, k).map(P), g.width, g.stroke); }
  return { width: W, height: H, data, step: 3 };
}
