/**
 * A route made by hand, without a hand: the route tool is given the cursor's moves and clicks
 * as a person would make them, along a way of turning points, and what it did on the way is
 * written down (where it stopped and why, how long a move took). The routing situations kept as
 * tests (situations.ts) are driven by this.
 */
import type { Vec2 } from '../../../src/core/geom';
import type { ToolPointer } from '../../../src/core/tools';
import { settings, updateSettings } from '../../../src/core/settings';
import type { LayerId } from '../../../src/model/layers';
import type { PcbEditor } from '../../../src/editors/pcb/PcbEditor';
import { RouteTool } from '../../../src/editors/pcb/RouteTool';
import { BusRouteTool } from '../../../src/editors/pcb/BusRouteTool';
import { primKey } from '../../../src/editors/pcb/PcbEditor';

export const pointer = (at: Vec2, more: Partial<ToolPointer> = {}): ToolPointer => ({ world: at, raw: at, button: 0, shift: false, ctrl: false, alt: false, ...more });

export interface Stop { at: Vec2; why: string }
export interface Driven {
  /** Where the route was stopped short of the cursor, with the reason the tool gave. */
  stops: Stop[];
  moves: number;
  /** The longest a single move of the cursor took, and all of them together (ms). */
  worstMs: number; totalMs: number;
  /** Every board object the route moved while it was being made (by its index), for the picture. */
  touched: Set<number>;
}

export type Mode = typeof settings.pcbRoutingMode;
export interface DriveOptions {
  mode?: Mode; layer?: LayerId;
  /** How far the cursor goes between two looks (5 mil when left out). */
  step?: number;
  /** A key pressed on arriving at a turning point, before the click there (by the point's index): '*' places a via and changes layer. */
  keys?: Record<number, string>;
  /** Turning points the cursor only passes through, with no click (by index). */
  pass?: Set<number>;
  /** Look-ahead left on: a click then keeps the last stretch of what is shown loose (off when left out: a click places all that is shown). */
  lookAhead?: boolean;
  /** How the route ends: finished (Escape, the default), or abandoned by stepping back to nothing. */
  end?: 'finish' | 'abandon';
  /** The tool that routes: one track (when left out), a differential pair, or several tracks at once (the pads at `select` picked first). */
  tool?: 'route' | 'pair' | 'multi';
  select?: Vec2[];
  /** Called after every move, with the tool. */
  each?: (tool: RouteTool | BusRouteTool, at: Vec2) => void;
}

type Moved = { line: { items: { prim: number }[] } }[];
type Vias = { prim: number; dragged: { prim: number }[] }[];
/** What the two tools hold inside, as far as a drive reads it. */
type Inside = {
  look: { blocked: boolean; shoved: Moved; pushedVias?: Vias } | Vec2[]; blocked?: boolean; pushed?: { shoved: Moved; vias: Vias };
  note: string; pending: { removed: Set<number>; vias: Map<number, Vec2>; ends: Map<number, unknown> }; head: Vec2 | null | (() => Vec2); active?: boolean;
};

/** The settings a drive is made under, put back after it. */
export function withRouting<T>(mode: Mode, fn: () => T): T {
  const was = { pcbRoutingMode: settings.pcbRoutingMode, pcbAllowViaPushing: settings.pcbAllowViaPushing, pcbFollowMouseTrail: settings.pcbFollowMouseTrail, pcbAutoTerminate: settings.pcbAutoTerminate };
  updateSettings({ pcbRoutingMode: mode, pcbAllowViaPushing: true, pcbFollowMouseTrail: false, pcbAutoTerminate: true });
  try { return fn(); } finally { updateSettings(was); }
}

export function handRoute(ed: PcbEditor, way: Vec2[], o: DriveOptions = {}): Driven {
  return withRouting(o.mode ?? 'push', () => {
    if (o.layer !== undefined) ed.setCurrentLayer(o.layer);
    const tool = o.tool && o.tool !== 'route' ? new BusRouteTool(ed, o.tool) : new RouteTool(ed);
    if (o.select) ed.selection = new Set(ed.doc.prims.filter((p) => (p.kind === 'pad' || p.kind === 'via') && o.select!.some((q) => Math.abs(q.x - p.at.x) < 2 && Math.abs(q.y - p.at.y) < 2)).map(primKey));
    ed.setTool(tool);
    const inside = tool as unknown as Inside;
    const bus = tool instanceof BusRouteTool;
    const going = () => (bus ? !!inside.active : !!inside.head);
    const out: Driven = { stops: [], moves: 0, worstMs: 0, totalMs: 0, touched: new Set() };
    const step = o.step ?? 50_000;
    let held = false;
    const move = (at: Vec2) => {
      const t0 = performance.now();
      tool.pointerMove(pointer(at));
      const ms = performance.now() - t0;
      out.moves++; out.totalMs += ms; out.worstMs = Math.max(out.worstMs, ms);
      const blocked = Array.isArray(inside.look) ? !!inside.blocked : inside.look.blocked;
      const shoved = Array.isArray(inside.look) ? inside.pushed?.shoved ?? [] : inside.look.shoved;
      const vias = Array.isArray(inside.look) ? inside.pushed?.vias ?? [] : inside.look.pushedVias ?? [];
      // (a stop is where the route is first held; it goes on being held until the cursor leaves that place)
      if (blocked && !held) out.stops.push({ at, why: inside.note || 'stopped' });
      held = blocked;
      for (const s of shoved) for (const it of s.line.items) if (it.prim >= 0) out.touched.add(it.prim);
      for (const v of vias) { out.touched.add(v.prim); for (const d of v.dragged) out.touched.add(d.prim); }
      o.each?.(tool, at);
    };
    move(way[0]!);
    tool.pointerDown(pointer(way[0]!));
    if (!o.lookAhead && !bus) tool.key('1');
    for (let i = 1; i < way.length; i++) {
      const a = way[i - 1]!, b = way[i]!, n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
      for (let k = 1; k <= n; k++) move({ x: Math.round(a.x + ((b.x - a.x) * k) / n), y: Math.round(a.y + ((b.y - a.y) * k) / n) });
      if (o.pass?.has(i)) continue;
      const key = o.keys?.[i];
      tool.pointerDown(pointer(b));
      if (key) tool.key(key);
      for (const p of inside.pending.removed) out.touched.add(p);
      for (const p of inside.pending.vias.keys()) out.touched.add(p);
      for (const p of inside.pending.ends.keys()) out.touched.add(p);
    }
    if (o.end === 'abandon') { for (let k = 0; k < 4 * way.length + 8 && going(); k++) tool.key('Backspace'); }
    else if (going()) tool.cancel();
    ed.setTool(null);
    return out;
  });
}
