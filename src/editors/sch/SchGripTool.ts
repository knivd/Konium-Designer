import type { Tool, ToolPointer } from '../../core/tools';
import type { PropertyBag } from '../../formats/altium/props';
import type { Vec2 } from '../../core/geom';
import { rederive, schCoord } from '../../model/sch';
import { replaceBags } from '../../model/schEdit';
import { moveGrip } from '../../model/schGrips';
import { identity, transformBag } from '../../model/schTransform';
import type { SchEditor } from './SchEditor';

/** Objects whose handles are their vertices. */
const VERTICES = new Set(['wire', 'bus', 'polyline', 'polygon', 'bezier', 'blanket', 'signalharness', 'busentry']);

/** Dragging a handle of the selected object (a vertex, a corner, the middle of a side, a radius); release keeps it, Esc puts it back. */
export class SchGripTool implements Tool {
  readonly id = 'sch-grip';
  private orig: PropertyBag;
  /** A sheet symbol's own texts (its name, its file's): they go with the corner they stand at. */
  private texts: { index: number; orig: PropertyBag }[];

  constructor(private ed: SchEditor, private index: number, private k: number) {
    const doc = ed.doc, o = doc.objects[index];
    this.orig = doc.records[index + 1]!.bag!.clone();
    this.texts = o?.kind === 'sheetsymbol' || o?.kind === 'harness'
      ? doc.objects.filter((t) => t.owner === index && t.kind === 'text').map((t) => ({ index: t.index, orig: doc.records[t.index + 1]!.bag!.clone() })) : [];
    ed.startFocus([index], 'Edit');
  }

  hint(): string { return 'Drag the handle; release to keep, Esc to put it back'; }

  /** Everything as it was. */
  private back(): void {
    const doc = this.ed.doc;
    const r = doc.records[this.index + 1];
    if (r) r.bag = this.orig.clone();
    for (const t of this.texts) { const q = doc.records[t.index + 1]; if (q) q.bag = t.orig.clone(); }
    rederive(doc);
  }

  private last: Vec2 | null = null;
  pointerMove(p: ToolPointer): void { this.last = p.world; this.drag(p.world); }

  private drag(at: Vec2): void {
    const doc = this.ed.doc;
    const o0 = doc.objects[this.index];
    if (!o0) return;
    // Grips are computed from the original shape so the dragged one is always grip k
    this.back();
    const was = doc.objects[this.index]!, bag = moveGrip(this.orig, was, this.k, at);
    doc.records[this.index + 1]!.bag = bag;
    if (this.texts.length && 'at' in was) {
      const dx = schCoord(bag, 'LOCATION.X') - was.at.x, dy = schCoord(bag, 'LOCATION.Y') - was.at.y;
      if (dx || dy) for (const t of this.texts) doc.records[t.index + 1]!.bag = transformBag(t.orig, { ...identity(), d: { x: dx, y: dy } });
    }
    rederive(doc);
    this.ed.invalidate();
  }

  pointerUp(): void {
    const doc = this.ed.doc;
    const all = [{ index: this.index, orig: this.orig }, ...this.texts].map((x) => ({ index: x.index, before: x.orig, after: doc.records[x.index + 1]!.bag!.clone() }));
    const kind = doc.objects[this.index]?.kind;
    this.back();
    const changed = all.filter((x) => x.after.toBytes().join() !== x.before.toBytes().join());
    if (changed.length) this.ed.undo.transact(VERTICES.has(kind ?? '') ? 'Move vertex' : 'Reshape', (tx) => tx.add(replaceBags(doc, changed)));
    this.ed.endFocus();
    this.ed.setTool(null);
  }

  /** Saved mid-drag: the shape as it was, then the drag again; anything else changing the document ends it. */
  private held = -1;
  suspend(): void {
    this.back();
    this.held = this.ed.undo.revision;
  }
  resume(): void {
    const same = this.held === this.ed.undo.revision;
    this.held = -1;
    if (!same) this.abort(); else if (this.last) this.drag(this.last);
  }
  abort(): void { this.ed.endFocus(); this.ed.setTool(null); }

  key(combo: string): boolean { if (combo === 'Escape') { this.cancel(); this.ed.setTool(null); return true; } return false; }
  cancel(): boolean {
    this.back();
    this.ed.endFocus();
    this.ed.invalidate();
    return false;
  }
}
