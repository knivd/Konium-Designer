import type { Tool, ToolOverlay, ToolPointer } from '../../core/tools';
import type { Vec2 } from '../../core/geom';
import { addObjects, repourMany } from '../../model/pcbEdit';
import { carryModels } from '../../model/modelCarry';
import { landedClip } from '../../model/pcbClip';
import { decodePrim, layerFromName, parseWideStrings, readVertices } from '../../formats/altium/pcbdoc';
import { cfbStream } from '../../formats/cfb/cfb';
import { placement, type PointMap } from '../../formats/altium/pcbTransform';
import type { PcbPrim } from '../../model/pcb';
import { L, layerColour } from '../../model/layers';
import { settings } from '../../core/settings';
import type { PcbClip } from '../clipboard';
import { previewPrim } from './PcbMoveTool';
import type { PcbEditor } from './PcbEditor';

/**
 * Edit › Paste (Ctrl+V) and Rubber Stamp (Ctrl+R) on a board: the copied objects follow the
 * cursor by the copy's reference point; click places them (one undo step, pours repoured);
 * Space / Shift+Space turn by the rotation step; right-click or Esc ends. Nets are matched by
 * name; components come without their link to the schematic (as a fresh part).
 */
/** Placing new objects with the paste machinery (Place › Component): the next one after each click. */
export interface PcbPlaceOpts { id: string; what: string; next?: () => PcbClip }

export class PcbPasteTool implements Tool {
  readonly id: string;
  private pos: Vec2;
  private rot = 0;
  private preview: PcbPrim[] = [];

  constructor(private ed: PcbEditor, private clip: PcbClip, private stamp = false, private opts?: PcbPlaceOpts) {
    this.id = opts?.id ?? 'pcb-paste';
    this.pos = ed.cursor;
    this.setClip(clip);
  }

  private setClip(clip: PcbClip): void {
    this.clip = clip;
    const wide = this.ed.doc.cfb ? parseWideStrings(cfbStream(this.ed.doc.cfb.root, 'WideStrings6/Data')) : new Map<number, string>();
    const all = [...clip.records, ...clip.components.flatMap((c) => c.records)];
    this.preview = all.map((r, i) => decodePrim(r.storage, r.rec, i, wide)).filter((p): p is PcbPrim => !!p);
  }

  private count(): number { return this.clip.records.length + this.clip.components.length + this.clip.polygons.length; }
  hint(): string {
    if (this.opts) return `Place ${this.opts.what}: click to place, Space / Shift+Space rotate, right-click ends`;
    return `Paste ${this.count()} object${this.count() === 1 ? '' : 's'}: click to place${this.stamp ? ' (again and again)' : ''}, Space / Shift+Space rotate, right-click ends`;
  }

  private map(): PointMap {
    const at = this.ed.snap({ x: this.pos.x, y: this.pos.y });
    return placement(this.clip.ref, this.rot, { x: at.x - this.clip.ref.x, y: at.y - this.clip.ref.y });
  }

  pointerMove(p: ToolPointer): void { this.pos = p.raw; }
  pointerDown(p: ToolPointer): void {
    if (p.button !== 0) return;
    this.pos = p.raw;
    this.place();
    if (this.opts?.next) this.setClip(this.opts.next());
    if (!this.stamp) this.ed.setTool(null);
  }
  key(combo: string): boolean {
    const step = settings.pcbRotationStep || 90;
    if (combo === 'Space') { this.rot = (this.rot + step) % 360; return true; }
    if (combo === 'Shift+Space') { this.rot = (this.rot + 360 - step) % 360; return true; }
    return false;
  }

  private place(): void {
    const ed = this.ed, doc = ed.doc;
    const add = landedClip(doc, this.clip, this.map(), this.rot);
    const firstPoly = doc.polygons.length;
    ed.undo.transact(this.opts ? `Place ${this.opts.what}` : `Paste ${this.count()} object${this.count() === 1 ? '' : 's'}`, (tx) => {
      if (this.clip.models?.length) tx.add(carryModels(doc.cfb.root, this.clip.models));
      tx.add(addObjects(doc, add));
      if (add.polygons.length) tx.add(repourMany(doc, add.polygons.map((_, i) => firstPoly + i)));
    });
  }

  overlay(): ToolOverlay | null {
    const map = this.map();
    const segments: NonNullable<ToolOverlay['segments']> = [];
    const circles: NonNullable<ToolOverlay['circles']> = [];
    for (const p of this.preview) if (!(p.kind === 'text' && p.hidden)) previewPrim(p, map, this.rot, segments, circles);
    for (const b of this.clip.polygons) {
      const o = readVertices(b).map((v) => map(v.p));
      const layer = layerFromName(b.get('LAYER') ?? 'TOP') ?? L.TOP;
      for (let k = 0; k < o.length; k++) segments.push({ a: o[k]!, b: o[(k + 1) % o.length]!, width: 0, color: layerColour(layer) });
    }
    return { segments, circles };
  }
}
