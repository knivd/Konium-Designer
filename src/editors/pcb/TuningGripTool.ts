import type { Tool, ToolOverlay, ToolPointer } from '../../core/tools';
import type { Vec2 } from '../../core/geom';
import { formatCoord } from '../../core/units';
import { layerColour } from '../../model/layers';
import { piecesPoints, type AccordionResult } from '../../model/lengthTune';
import { rebuildTuning, ruleLengthTarget, shapeOf, tuningOutcome, type Tuning, type TuningShape } from '../../model/tuning';
import type { PcbEditor } from './PcbEditor';

const mil = (n: number) => Math.round(n * 10_000);
const DRC_GREEN = 0x00ff00;

/** Which of a selected tuning's handles: the end its bumps start at, the end they stop at, their height. */
export const TUNING_GRIP = { start: 0, end: 1, height: 2 } as const;

/** Where a tuning's three handles stand: its two ends at half its height, and the middle of its top. */
export function tuningGrips(t: Tuning): Vec2[] {
  const len = t.straight, d = { x: (t.b.x - t.a.x) / len, y: (t.b.y - t.a.y) / len }, n = { x: -d.y * t.side, y: d.x * t.side };
  const at = (u: number, v: number): Vec2 => ({ x: Math.round(t.a.x + d.x * u + n.x * v), y: Math.round(t.a.y + d.y * u + n.y * v) });
  return [at(t.u0, t.pattern.amplitude / 2), at(t.u1, t.pattern.amplitude / 2), at((t.u0 + t.u1) / 2, t.pattern.amplitude)];
}

/**
 * A selected length tuning's handle dragged: an end along the track, to make the stretch its bumps
 * take longer or shorter, or the top across it, to make them higher or lower (past the track: on its
 * other side). The tuning is made again as the cursor moves, in its own style and gap, with as many
 * bumps as the stretch holds; where the rules give the net a length, it stops there, the last bump
 * lowered to land on it. Release keeps it (one undo step), Esc puts it back.
 */
export class TuningGripTool implements Tool {
  readonly id = 'pcb-tuning-grip';
  private shape: TuningShape;
  private out: ReturnType<typeof tuningOutcome> | null = null;
  private readonly cap: { target: number; why: string } | null;
  /** Whether the pointer has left the place the handle was taken at (a click on a handle changes nothing). */
  private moved = false;

  constructor(private ed: PcbEditor, private t: Tuning, private k: number, private from: Vec2) {
    this.cap = ruleLengthTarget(ed.doc, t.net);
    this.shape = { ...shapeOf(t), target: this.cap?.target ?? null };
    this.out = tuningOutcome(ed.doc, t, this.shape);
  }

  /** A place along the track (u) and across it, to the left of a→b (v). */
  private uv(p: Vec2): { u: number; v: number } {
    const t = this.t, len = t.straight, d = { x: (t.b.x - t.a.x) / len, y: (t.b.y - t.a.y) / len };
    return { u: (p.x - t.a.x) * d.x + (p.y - t.a.y) * d.y, v: -(p.x - t.a.x) * d.y + (p.y - t.a.y) * d.x };
  }

  /** The handle follows the pointer by as much as the pointer has moved since it took it. */
  private move(p: Vec2): void {
    const t = this.t, len = t.straight, at = this.uv(p), from = this.uv(this.from);
    const px = Math.hypot(p.x - this.from.x, p.y - this.from.y) * (this.ed.viewport?.cam.scale ?? 1);
    if (!this.moved && px < 3) return;
    this.moved = true;
    const du = at.u - from.u, dv = at.v - from.v;
    const pitch = t.pattern.space + t.width, least = 2 * pitch;
    const s = this.shape;
    if (this.k === TUNING_GRIP.start) s.u0 = Math.round(Math.max(0, Math.min(t.u0 + du, s.u1 - least)));
    else if (this.k === TUNING_GRIP.end) s.u1 = Math.round(Math.min(len, Math.max(t.u1 + du, s.u0 + least)));
    else {
      const low = Math.max(t.width, mil(2));
      // The top's height across the track, signed by the side it started on: past the track on the other side it turns over
      const h = t.pattern.amplitude + dv * t.side;
      s.side = h < -low ? (t.side === 1 ? -1 : 1) : t.side;
      s.pattern = { ...s.pattern, amplitude: Math.round(Math.max(low, Math.abs(h) < low ? low : Math.abs(h))) };
      if (h >= -low && h < low) s.side = t.side;
    }
    this.out = tuningOutcome(this.ed.doc, t, s);
  }

  private get result(): AccordionResult | null { return this.out?.result ?? null; }

  hint(): string {
    const u = this.ed.units(), o = this.out;
    const what = this.k === TUNING_GRIP.height ? `Height ${formatCoord(this.shape.pattern.amplitude, u)}` : `Stretch ${formatCoord(this.shape.u1 - this.shape.u0, u)}`;
    const net = o ? `: ${o.result.bumps} bump${o.result.bumps === 1 ? '' : 's'}, the net ${formatCoord(o.after, u)}${this.cap ? ` of ${formatCoord(this.cap.target, u)} (${this.cap.why})` : ''}` : '';
    return `${what}${net}. Release to keep, Esc to put it back`;
  }

  pointerMove(p: ToolPointer): void { this.move(p.world); }

  pointerUp(p: ToolPointer): void {
    this.move(p.world);
    const ed = this.ed, t = this.t, r = this.result;
    const same = !this.moved || (this.shape.u0 === t.u0 && this.shape.u1 === t.u1 && this.shape.side === t.side && this.shape.pattern.amplitude === t.pattern.amplitude);
    if (r && r.bumps && !same) {
      ed.undo.transact('Resize length tuning', (tx) => rebuildTuning(ed.doc, t, r.pieces, (c) => tx.add(c)));
      ed.select(ed.unionKeys(t.union));
    }
    ed.setTool(null);
  }

  key(combo: string): boolean { if (combo === 'Escape') { this.ed.setTool(null); return true; } return false; }
  cancel(): boolean { return false; }
  abort(): void { this.ed.setTool(null); }

  overlay(): ToolOverlay | null {
    const t = this.t, r = this.result;
    const segments: NonNullable<ToolOverlay['segments']> = [];
    const labels: NonNullable<ToolOverlay['labels']> = [];
    const pts = r ? piecesPoints(r.pieces) : [t.a, t.b];
    for (let i = 1; i < pts.length; i++) segments.push({ a: pts[i - 1]!, b: pts[i]!, width: t.width, color: layerColour(t.layer) });
    segments.push({ a: t.a, b: t.b, width: t.width, color: 0x808080, hollow: true });
    const o = this.out;
    if (o) {
      const u = this.ed.units(), done = this.cap ? o.after >= this.cap.target - 1 : false;
      // (beside the top of the bumps, on the side away from the track)
      const top = tuningGrips({ ...t, ...this.shape, pattern: this.shape.pattern })[2]!;
      const len = t.straight, away = { x: (-(t.b.y - t.a.y) / len) * this.shape.side, y: ((t.b.x - t.a.x) / len) * this.shape.side };
      const off = t.width + 16 / (this.ed.viewport?.cam.scale ?? 1e-4);
      const at = { x: top.x + away.x * off, y: top.y + away.y * off };
      labels.push({ at, text: this.cap ? `${formatCoord(o.after, u)} / ${formatCoord(this.cap.target, u)} ${Math.round((o.after / this.cap.target) * 100)}%` : formatCoord(o.after, u), color: done ? DRC_GREEN : 0xffff00, px: 13 });
    }
    return { segments, labels };
  }
}
