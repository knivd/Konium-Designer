import type { Tool, ToolOverlay, ToolPointer } from '../../core/tools';
import { arcPoints, type Vec2 } from '../../core/geom';
import { formatCoord } from '../../core/units';
import { hexToRgb, settings } from '../../core/settings';
import { layerColour } from '../../model/layers';
import type { CornerSpec } from '../../model/corners';
import type { PcbEditor } from './PcbEditor';
import { cornerSpec, cutFound, cutOf, cutOutline, findCorner, lockedCornerAt, type FoundCorner } from './cornerOps';

export { cornerSpec } from './cornerOps';

/**
 * Edit › Fillet Corners, Chamfer Corners (Konium's own): click a corner and it is rounded to the
 * radius, or cut straight across at the two distances. A corner is a vertex of a polygon's
 * outline or of the board's shape between two straight edges, or the point where two tracks,
 * lines or arcs of one layer end. The corner under the pointer is shown as it would be cut before
 * the click; Shift+click cuts every corner of that polygon or of the board's shape; Tab sets the
 * style and the sizes; the tool stays for the next corner until right-click or Esc. A chamfer's
 * first distance goes along the side the pointer is nearer.
 */
export class CornerTool implements Tool {
  readonly id = 'corner';
  readonly cursor = 'crosshair';
  private at: Vec2 | null = null;
  /** What the last Shift+click did, said in the status line until the pointer moves on. */
  private said = '';
  constructor(private ed: PcbEditor) {}

  private spec(): CornerSpec { return cornerSpec(this.ed.units()); }

  /** A corner of tracks under the pointer that is left alone because one of them is locked. */
  private lockedHere(): ReturnType<typeof lockedCornerAt> {
    return this.at ? lockedCornerAt(this.ed, this.at, 10 / (this.ed.viewport?.cam.scale ?? 1)) : null;
  }
  /** The corner under the pointer. */
  private find(): FoundCorner | null {
    return this.at ? findCorner(this.ed, this.at, 10 / (this.ed.viewport?.cam.scale ?? 1)) : null;
  }

  hint(): string {
    const u = this.ed.units(), s = this.spec(), len = (v: number) => formatCoord(v, u);
    const what = s.style === 'fillet' ? `Fillet Corners, radius ${len(s.radius)}` : `Chamfer Corners, ${len(s.first)}${s.second !== s.first ? ` and ${len(s.second)}` : ''}`;
    const rest = 'Tab sets the style and the size, right-click or Esc ends';
    if (this.said) return `${what}: ${this.said}. ${rest}`;
    const f = this.find();
    if (!f && this.lockedHere()) return `${what}: a track of this corner is locked. ${settings.pcbProtectLocked ? 'It is left as it is (Preferences › PCB Editor › Protect Locked Objects)' : 'Click to be asked whether to change it'}. ${rest}`;
    if (!f) return `${what}: click the corner of a polygon or of the board's shape, or the corner where two tracks, lines or arcs meet. ${rest}`;
    const { cut } = cutOf(this.ed, f, s);
    const outline = !('copper' in f);
    if (cut.ok) return `${what}: click to ${s.style === 'fillet' ? 'round' : 'cut'} this corner${outline ? `, Shift+click for every corner of ${'board' in f ? "the board's shape" : 'this polygon'}` : ''}${s.style === 'chamfer' && s.second !== s.first ? ' (the first distance is along the side the pointer is nearer)' : ''}. ${rest}`;
    if (cut.why === 'short') return s.style === 'fillet'
      ? `${what}: this corner's sides are too short for it (the largest radius that fits is ${len(cut.most ?? 0)}). ${rest}`
      : `${what}: this corner's sides are ${len(cut.sides?.[0] ?? 0)} and ${len(cut.sides?.[1] ?? 0)} long, too short for it. ${rest}`;
    if (cut.why === 'arc') return `${what}: a corner of an outline beside an arc is left as it is. ${rest}`;
    return `${what}: no corner here to cut (the two sides run on in one line). ${rest}`;
  }

  pointerMove(p: ToolPointer): void { this.at = p.raw; this.said = ''; }

  pointerDown(p: ToolPointer): void {
    if (p.button !== 0) return;
    this.at = p.raw; this.said = '';
    const f = this.find();
    const ed = this.ed, s = this.spec();
    if (!f) {
      // A corner with a locked track: left alone while locked objects are protected, else asked about
      const l = this.lockedHere();
      if (l && !settings.pcbProtectLocked) ed.confirm(`A track of this corner is locked. ${s.style === 'fillet' ? 'Round' : 'Cut'} the corner anyway?`, () => { if (!cutFound(ed, l, s)) ed.invalidateOverlay(); });
      return;
    }
    if (p.shift && !('copper' in f)) {
      const r = cutOutline(ed, 'board' in f ? { board: true } : { polygon: f.polygon }, s);
      const n = (k: number) => `${k} corner${k === 1 ? '' : 's'}`;
      this.said = r.cut ? `${n(r.cut)} ${s.style === 'fillet' ? 'rounded' : 'cut'}${r.left ? `, ${n(r.left)} left as ${r.left === 1 ? 'it is' : 'they are'} (too short for it)` : ''}` : 'none of its corners has room for it';
      ed.invalidateOverlay();
      return;
    }
    if (!cutFound(ed, f, s)) ed.invalidateOverlay();
  }

  cancel(): boolean { return false; }
  abort(): void { /* (nothing is held between clicks) */ }
  key(combo: string): boolean { if (combo === 'Escape') { this.ed.setTool(null); return true; } return false; }

  overlay(): ToolOverlay | null {
    const f = this.find();
    if (!f) return null;
    const { cut } = cutOf(this.ed, f, this.spec());
    if (!cut.ok) return null;
    const ed = this.ed, sel = hexToRgb(settings.selectionColour);
    const mid: Vec2[] = cut.arc ? (() => {
      let pts = arcPoints(cut.arc.c, cut.arc.r, cut.arc.r, cut.arc.start, cut.arc.end, 24);
      if (Math.hypot(pts[0]!.x - cut.t1.x, pts[0]!.y - cut.t1.y) > Math.hypot(pts[pts.length - 1]!.x - cut.t1.x, pts[pts.length - 1]!.y - cut.t1.y)) pts = pts.reverse();
      return pts;
    })() : [cut.t1, cut.t2];
    // The cut with what is left of each straight side beside it (an arc's side is not drawn again)
    let path = mid, width = 0, color = sel;
    if ('copper' in f) {
      const c = f.copper, of = (s: typeof c.s1) => (s.kind === 'track' ? s.t : s.arc);
      const far = (s: typeof c.s1): Vec2[] => (s.kind === 'track' ? [s.t[s.end === 'a' ? 'b' : 'a']] : []);
      path = [...far(c.s1), ...mid, ...far(c.s2)];
      width = Math.min(of(c.s1).width, of(c.s2).width); color = layerColour(of(c.s1).layer);
    } else {
      const vs = 'board' in f ? ed.doc.board.vertices : ed.doc.polygons[f.polygon]!.vertices, n = vs.length;
      path = [vs[(f.k + n - 1) % n]!.p, ...mid, vs[(f.k + 1) % n]!.p];
    }
    const segments: NonNullable<ToolOverlay['segments']> = [];
    for (let i = 0; i + 1 < path.length; i++) segments.push({ a: path[i]!, b: path[i + 1]!, width, color });
    // (over a track's own colour, the cut drawn once more as a thin line in the selection's)
    if (width) for (let i = 0; i + 1 < mid.length; i++) segments.push({ a: mid[i]!, b: mid[i + 1]!, width: 0, color: sel });
    return { segments };
  }
}
