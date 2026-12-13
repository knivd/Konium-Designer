/**
 * Reports › Measure Path Between Pads: click a pad, then another; the shortest way along the
 * copper from the first to the second is drawn and its length said (model/netPath). The way
 * stays drawn until the next pad is clicked; repeats until right-click or Esc.
 */
import type { Vec2 } from '../../core/geom';
import type { Tool, ToolOverlay, ToolPointer } from '../../core/tools';
import type { PcbPad } from '../../model/pcb';
import { isPath, padPath, type NetPath, type PathRefusal } from '../../model/netPath';
import { padLabel } from '../../model/xsignals';
import type { PcbEditor } from './PcbEditor';

/** The colour the way is drawn in. */
const WAY = 0xffd54a;

export class PathTool implements Tool {
  readonly id = 'measure-path';
  private first: number | null = null;
  private cur: Vec2 | null = null;
  private shown: NetPath | null = null;
  private said = '';
  /** `title` begins the prompts; `done` is given what was found and returns what to say of it. */
  constructor(private ed: PcbEditor, private title: string, private done: (from: number, to: number, r: NetPath | PathRefusal) => string) {}

  private label(i: number): string { return padLabel(this.ed.doc, this.ed.doc.prims[i] as PcbPad); }
  hint(): string {
    if (this.first !== null) return `${this.title}: from ${this.label(this.first)}; click the second pad`;
    return this.said ? `${this.said}. Click the first pad of another (right-click to finish)` : `${this.title}: click the first pad`;
  }
  /** The pad under the pointer (the topmost, where a track lies over it). */
  private padAt(raw: Vec2): number {
    for (const h of this.ed.hits(raw)) {
      const p = this.ed.primByKey(h.key);
      if (p?.kind === 'pad') return this.ed.doc.prims.indexOf(p);
    }
    return -1;
  }
  pointerMove(p: ToolPointer): void { this.cur = p.raw; if (this.first !== null) this.ed.invalidateOverlay(); }
  pointerDown(p: ToolPointer): void {
    if (p.button !== 0) return;
    const i = this.padAt(p.raw);
    if (i < 0) return;
    if (this.first === null) { this.first = i; this.shown = null; this.said = ''; this.ed.invalidateOverlay(); return; }
    const r = padPath(this.ed.doc, this.first, i);
    this.said = this.done(this.first, i, r);
    this.shown = isPath(r) ? r : null;
    this.first = null;
    this.ed.invalidateOverlay();
  }
  cancel(): boolean {
    if (this.first !== null) { this.first = null; this.ed.invalidateOverlay(); return true; }
    return false;
  }
  abort(): void { this.first = null; this.shown = null; this.said = ''; }
  key(combo: string): boolean { if (combo === 'Escape') { if (!this.cancel()) this.ed.setTool(null); return true; } return false; }
  overlay(): ToolOverlay | null {
    const doc = this.ed.doc;
    if (this.first !== null) {
      const a = (doc.prims[this.first] as PcbPad).at;
      return { circles: [{ c: a, r: 60_000, color: WAY }], ...(this.cur ? { segments: [{ a, b: this.cur, width: 0, color: 0xffffff }] } : {}) };
    }
    if (!this.shown) return null;
    const segments = this.shown.lines.flatMap((l) => l.slice(1).map((b, k) => ({ a: l[k]!, b, width: 0, color: WAY })));
    const ends = [this.shown.prims[0]!, this.shown.prims.at(-1)!].map((i) => ({ c: (doc.prims[i] as PcbPad).at, r: 60_000, color: WAY }));
    return { segments, circles: ends };
  }
}
