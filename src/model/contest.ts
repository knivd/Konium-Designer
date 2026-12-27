/**
 * What the routes of one autorouter's run stand on, as a price for going through them: for a run that negotiates (autoroute,
 * `negotiate`) no route of its own is a wall. A connection takes the way that costs least, through others where going round
 * them would cost more, and those are routed again after it. A route that has been ripped up often stands where many want to
 * be: its price goes up each time, so that the others look for another way.
 */
import type { Vec2 } from '../core/geom';
import type { LayerId } from './layers';
import type { VTrack, VVia } from './router';
import type { NetCost } from './returnCost';
import { mil } from '../core/units';

const CELL = mil(4);
export class Contest implements NetCost {
  private readonly nx: number; private readonly ny: number; private readonly held: Float32Array[];
  constructor(private readonly box: { minX: number; minY: number; maxX: number; maxY: number }, private readonly layers: LayerId[]) {
    this.nx = Math.max(1, Math.ceil((box.maxX - box.minX) / CELL)); this.ny = Math.max(1, Math.ceil((box.maxY - box.minY) / CELL)); this.held = layers.map(() => new Float32Array(this.nx * this.ny));
  }
  index(layer: LayerId): number { return this.layers.indexOf(layer); }
  cell(x: number, y: number): number { const i = Math.floor((x - this.box.minX) / CELL), j = Math.floor((y - this.box.minY) / CELL); return i < 0 || j < 0 || i >= this.nx || j >= this.ny ? -1 : j * this.nx + i; }
  /** A route's copper on a layer, `reach` from its middle, at this price. */
  private seg(li: number, a: Vec2, b: Vec2, reach: number, price: number): void {
    const h = this.held[li]!, bx = this.box, i0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - reach - bx.minX) / CELL)), i1 = Math.min(this.nx - 1, Math.floor((Math.max(a.x, b.x) + reach - bx.minX) / CELL)), j0 = Math.max(0, Math.floor((Math.min(a.y, b.y) - reach - bx.minY) / CELL)), j1 = Math.min(this.ny - 1, Math.floor((Math.max(a.y, b.y) + reach - bx.minY) / CELL));
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy, r2 = reach * reach;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = bx.minX + (i + 0.5) * CELL, y = bx.minY + (j + 0.5) * CELL, t = l2 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / l2)) : 0, ex = x - a.x - t * dx, ey = y - a.y - t * dy;
      if (ex * ex + ey * ey <= r2) { const k = j * this.nx + i; if (h[k]! < price) h[k] = price; }
    }
  }
  /** What a route holds against a track of this width at this clearance. */
  lay(tracks: VTrack[], vias: VVia[], width: number, gap: number, price: number): void {
    for (const t of tracks) { const li = this.layers.indexOf(t.layer); if (li >= 0) this.seg(li, t.a, t.b, t.width / 2 + gap + width / 2 + CELL / 2, price); }
    for (const v of vias) for (let li = 0; li < this.layers.length; li++) this.seg(li, v.at, v.at, v.diameter / 2 + gap + width / 2 + CELL / 2, price);
  }
  private at(li: number, c: number): number { return c < 0 ? 0 : this.held[li]?.[c] ?? 0; }
  step(li: number, _from: number, to: number, len: number): number { return len * this.at(li, to); }
  change(): number { return 0; }
  /** A via takes room on every layer: what stands at its middle and at its rim. */
  hole(p: Vec2, via: { diameter: number }): number {
    const r = via.diameter / 2; let sum = 0;
    for (let li = 0; li < this.layers.length; li++) { let most = this.at(li, this.cell(p.x, p.y)); for (let k = 0; k < 8; k++) most = Math.max(most, this.at(li, this.cell(p.x + r * Math.cos(k * Math.PI / 4), p.y + r * Math.sin(k * Math.PI / 4)))); sum += most; }
    return 2 * via.diameter * sum;
  }
  path(layer: LayerId, pts: Vec2[]): number {
    const li = this.index(layer); if (li < 0) return 0; let sum = 0;
    for (let i = 1; i < pts.length; i++) { const a = pts[i - 1]!, b = pts[i]!, l = Math.hypot(b.x - a.x, b.y - a.y), n = Math.max(1, Math.ceil(l / CELL)); for (let k = 0; k < n; k++) { const t = (k + 0.5) / n; sum += (l / n) * this.at(li, this.cell(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)); } }
    return sum;
  }
}
