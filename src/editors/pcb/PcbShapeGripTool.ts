import type { Tool, ToolOverlay, ToolPointer } from '../../core/tools';
import type { Vec2 } from '../../core/geom';
import { arcPoints } from '../../core/geom';
import { formatCoord } from '../../core/units';
import { replaceRecords } from '../../model/pcbEdit';
import { decodePrim } from '../../formats/altium/pcbdoc';
import { layerColour } from '../../model/layers';
import { placement } from '../../formats/altium/pcbTransform';
import { EDGE, moveShapeGrip, shapeGrips, type Shaped } from '../../model/pcbGrips';
import { primKey, type PcbEditor } from './PcbEditor';

/** Dragging a handle of a selected fill, arc, region or extruded 3D body: the new outline is drawn as it goes; release keeps it, Esc puts it back. */
export class PcbShapeGripTool implements Tool {
  readonly id = 'pcb-shape-grip';
  private pos: Vec2;
  constructor(private ed: PcbEditor, private p: Shaped, private k: number, at: Vec2) { this.pos = at; }

  private record() { return this.ed.doc.streams.get(this.p.src.storage)?.records[this.p.src.index]; }
  private moved() { const rec = this.record(); return rec ? moveShapeGrip(this.p, rec, this.k, this.ed.snap(this.pos)) : null; }

  hint(): string {
    const o = this.ed.origin(), u = this.ed.units(), at = this.ed.snap(this.pos);
    const what = this.p.kind === 'fill' ? (this.k < 4 ? 'Moving a corner' : 'Moving a side') : this.p.kind === 'arc' ? (this.k === 2 ? 'Setting the radius' : 'Moving an end') : this.k >= EDGE ? 'Adding a vertex' : 'Moving a vertex';
    return `${what} to ${formatCoord(at.x - o.x, u)}, ${formatCoord(at.y - o.y, u)}. Release to keep, Esc to put it back`;
  }
  pointerMove(p: ToolPointer): void { this.pos = p.raw; }
  pointerUp(p: ToolPointer): void {
    this.pos = p.raw;
    const rec = this.record(), after = this.moved(), { storage, index } = this.p.src;
    if (rec && after && after.subs[0]!.join() !== rec.subs[0]!.join()) {
      this.ed.undo.transact('Reshape', (tx) => tx.add(replaceRecords(this.ed.doc, [{ storage, index, after }])));
      this.ed.select([primKey(this.p)]);
    }
    this.ed.setTool(null);
  }
  key(combo: string): boolean { if (combo === 'Escape') { this.ed.setTool(null); return true; } return false; }
  cancel(): boolean { return false; }
  abort(): void { this.ed.setTool(null); }

  overlay(): ToolOverlay | null {
    const rec = this.moved(), q = rec && decodePrim(this.p.src.storage, rec, this.p.src.index, new Map());
    if (!rec || !q) return null;
    const color = layerColour(this.p.layer), seg = (pts: Vec2[], closed: boolean, width = 0) => pts.slice(0, closed ? undefined : -1).map((a, i) => ({ a, b: pts[(i + 1) % pts.length]!, width, color }));
    if (q.kind === 'arc') return { segments: seg(arcPoints(q.c, q.r, q.r, q.start, q.end), false, q.width) };
    if (q.kind === 'fill') {
      const turn = placement({ x: (q.a.x + q.b.x) / 2, y: (q.a.y + q.b.y) / 2 }, q.rotation, { x: 0, y: 0 });
      const outline = [q.a, { x: q.b.x, y: q.a.y }, q.b, { x: q.a.x, y: q.b.y }].map(turn);
      return { polys: [{ outline, holes: [], color, alpha: 0.35 }], segments: seg(outline, true) };
    }
    if (q.kind !== 'region' && q.kind !== 'body') return null;
    return { polys: [{ outline: q.outline, holes: q.kind === 'region' ? q.holes : [], color, alpha: 0.35 }], segments: seg(q.outline, true) };
  }
}

/** The handles of a shape on the board shown. */
export const gripsOfShape = (ed: PcbEditor, p: Shaped) => {
  const rec = ed.doc.streams.get(p.src.storage)?.records[p.src.index];
  return rec ? shapeGrips(p, rec) : [];
};
