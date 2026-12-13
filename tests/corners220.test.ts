/**
 * 26.220: the rest of Fillet Corners and Chamfer Corners. The board shape's own corners; a corner
 * between a track and an arc, and between two arcs; every corner of an outline or of a selection
 * at once; the right-click entries at a corner; a shortcut for each command.
 */
import { describe, expect, it } from 'vitest';
import { readPcbDoc, writePcbDoc } from '../src/formats/altium/pcbdoc';
import { demoPcbDoc } from '../src/formats/synthetic/demo';
import { PcbEditor } from '../src/editors/pcb/PcbEditor';
import { CornerTool } from '../src/editors/pcb/CornerTool';
import { cutFound, cutSelected, findCorner } from '../src/editors/pcb/cornerOps';
import { addPrimRecords, addTracks, freshRecord } from '../src/model/pcbEdit';
import { encodeArc } from '../src/formats/altium/pcbdoc';
import { allCornerVertices, copperCornerAt, cutCopperCorner, cutSides, type CornerSpec } from '../src/model/corners';
import { updateSettings } from '../src/core/settings';
import { mm } from '../src/core/units';
import { L } from '../src/model/layers';
import { NO_NET, type PcbArc, type PcbTrack, type PolyVertex } from '../src/model/pcb';
import type { ToolPointer } from '../src/core/tools';
import { CONTEXT, MENUBAR } from '../src/app/menus/ad17.gen';
import '../src/app/menus';

const fillet = (radius: number): CornerSpec => ({ style: 'fillet', radius, first: 0, second: 0 });
const chamfer = (first: number, second = first): CornerSpec => ({ style: 'chamfer', radius: 0, first, second });
const V = (x: number, y: number) => ({ x, y });
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

describe('a corner with an arc for a side: the geometry (26.220)', () => {
  const R = 10_000_000, r = 1_000_000, p = V(R, 0), C = V(0, 0);
  /** The arc of a circle about the origin that leaves (R, 0) counter-clockwise, a quarter turn of it. */
  const arc = { c: C, r: R, ccw: true, sweep: 90 };

  it('a fillet between a line that leaves the circle and the arc lies outside the circle and touches both', () => {
    const cut = cutSides(p, { far: V(R + 5_000_000, 0) }, arc, fillet(r));
    expect(cut.ok).toBe(true);
    if (!cut.ok) return;
    const s = Math.sqrt(R * R + 2 * R * r) - R;
    expect(Math.abs(cut.t1.x - (R + s))).toBeLessThan(2);
    expect(cut.t1.y).toBe(0);
    // The centre: a radius above the line, and a radius outside the circle
    expect(Math.abs(cut.arc!.c.y - r)).toBeLessThan(2);
    expect(Math.abs(dist(cut.arc!.c, C) - (R + r))).toBeLessThan(2);
    // It touches the arc where the line of centres crosses it
    expect(Math.abs(dist(cut.t2, C) - R)).toBeLessThan(2);
    expect(Math.abs(dist(cut.t2, cut.arc!.c) - r)).toBeLessThan(2);
    expect(Math.abs(dist(cut.t1, cut.arc!.c) - r)).toBeLessThan(2);
    expect(cut.arc!.r).toBe(r);
  });

  it('a fillet between a line that runs into the circle and the arc lies inside it', () => {
    const cut = cutSides(p, { far: V(R - 5_000_000, 0) }, arc, fillet(r));
    expect(cut.ok).toBe(true);
    if (!cut.ok) return;
    expect(Math.abs(cut.t1.x - Math.sqrt(R * R - 2 * R * r))).toBeLessThan(2);
    expect(Math.abs(dist(cut.arc!.c, C) - (R - r))).toBeLessThan(2);
    expect(Math.abs(dist(cut.t2, C) - R)).toBeLessThan(2);
    // (the sides the other way round give the same cut, its ends exchanged)
    const back = cutSides(p, arc, { far: V(R - 5_000_000, 0) }, fillet(r));
    expect(back.ok && [back.t1, back.t2]).toEqual([cut.t2, cut.t1]);
  });

  it('a chamfer\'s distance along an arc is measured along the arc', () => {
    const cut = cutSides(p, { far: V(R + 5_000_000, 0) }, arc, chamfer(2_000_000, 3_000_000));
    expect(cut.ok).toBe(true);
    if (!cut.ok) return;
    expect(cut.t1).toEqual(V(R + 2_000_000, 0));
    const a = 3_000_000 / R;
    expect(dist(cut.t2, V(R * Math.cos(a), R * Math.sin(a)))).toBeLessThan(2);
    expect(cut.arc).toBeUndefined();
  });

  it('two arcs: the fillet touches both circles', () => {
    // A second circle of the same size about (2R, 0) passes through the same point; its arc leaves it clockwise (upwards)
    const other = { c: V(2 * R, 0), r: R, ccw: false, sweep: 90 };
    // The two leave the point the same way: no corner
    expect(cutSides(p, arc, other, fillet(r))).toEqual({ ok: false, why: 'straight' });
    // A circle about (R, R) of radius R meets the first at (R, 0) at a right angle... its arc leaving along +x
    const side = { c: V(R, R), r: R, ccw: true, sweep: 90 };
    const cut = cutSides(p, arc, side, fillet(r));
    expect(cut.ok).toBe(true);
    if (!cut.ok) return;
    for (const [t, c] of [[cut.t1, C], [cut.t2, side.c]] as const) { expect(Math.abs(dist(t, c) - R)).toBeLessThan(2); expect(Math.abs(dist(t, cut.arc!.c) - r)).toBeLessThan(2); }
  });

  it('a line that leaves along the arc\'s own tangent is no corner, and a radius too large says what fits', () => {
    expect(cutSides(p, { far: V(R, -5_000_000) }, arc, fillet(r))).toEqual({ ok: false, why: 'straight' });
    // A short line: the fillet's tangent point would be past its end
    const short = cutSides(p, { far: V(R + 500_000, 0) }, arc, fillet(r));
    expect(short.ok).toBe(false);
    if (short.ok) return;
    expect(short.why).toBe('short');
    // (the largest radius whose tangent point is still on the 0.5 unit long... on the half-million long line)
    const most = short.most!;
    expect(most).toBeGreaterThan(450_000);
    expect(most).toBeLessThan(560_000);
    expect(cutSides(p, { far: V(R + 500_000, 0) }, arc, fillet(most)).ok).toBe(true);
    // An arc shorter than the chamfer asks
    expect(cutSides(p, { far: V(R + 5_000_000, 0) }, { ...arc, sweep: 5 }, chamfer(1_000_000))).toMatchObject({ ok: false, why: 'short' });
  });
});

describe('every corner of an outline at once (26.220)', () => {
  const square = (side: number): PolyVertex[] => [{ p: V(0, 0) }, { p: V(side, 0) }, { p: V(side, side) }, { p: V(0, side) }];
  it('cuts each plain corner, and leaves and counts the ones with no room', () => {
    const all = allCornerVertices(square(mm(10)), fillet(mm(1)));
    expect([all.cut, all.left, all.vertices.length, all.vertices.filter((v) => v.arc).length]).toEqual([4, 0, 8, 4]);
    // A radius of more than half the side: the first corner takes it, its neighbours have no room
    const tight = allCornerVertices(square(mm(10)), fillet(mm(6)));
    expect(tight.cut).toBeGreaterThan(0);
    expect(tight.cut + tight.left).toBe(4);
    expect(tight.left).toBeGreaterThan(0);
    // Chamfers
    expect(allCornerVertices(square(mm(10)), chamfer(mm(2))).vertices).toHaveLength(8);
    // An outline that is rounded already has no plain corner left
    expect(allCornerVertices(all.vertices, fillet(mm(1)))).toMatchObject({ cut: 0, left: 0 });
  });
});

describe('the rest of the corner tool on a board (26.220)', () => {
  const O = 10_000_000;
  const at = (x: number, y: number, shift = false): ToolPointer => ({ world: V(x, y), raw: V(x, y), button: 0, shift, ctrl: false, alt: false });
  const P = (x: number, y: number) => V(O + mm(x), O + mm(y));
  function setup(style: 'fillet' | 'chamfer' = 'fillet') {
    updateSettings({ pcbCornerStyle: style, pcbCornerRadius: mm(1), pcbCornerFirst: mm(1), pcbCornerSecond: mm(1) });
    const doc = readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc');
    const ed = new PcbEditor(doc);
    ed.scene();
    ed.setTool(new CornerTool(ed));
    return { doc, ed };
  }
  const mech = (ed: PcbEditor) => ed.doc.prims.filter((p): p is PcbTrack | PcbArc => (p.kind === 'track' || p.kind === 'arc') && p.layer === L.MECH1 && p.component === NO_NET && (p.kind === 'arc' ? p.c.x : p.a.x) > O + mm(55));
  /** A line from (60, 60) to (70, 60), and an arc of radius 5 about (70, 65) that starts at its end and turns a quarter up to (75, 65). */
  const lineAndArc = (ed: PcbEditor) => {
    addTracks(ed.doc, [{ layer: L.MECH1, a: P(60, 60), b: P(70, 60), width: mm(0.2) }]).apply();
    addPrimRecords(ed.doc, [{ storage: 'Arcs6', rec: freshRecord(ed.doc, 'Arcs6', (tpl) => encodeArc({ layer: L.MECH1, c: P(70, 65), r: mm(5), start: 270, end: 0, width: mm(0.2) }, tpl)) }]).apply();
    ed.scene();
  };

  it('a line and an arc that end on one point make a corner when they do not run on smoothly', () => {
    const { ed } = setup();
    lineAndArc(ed);
    // Here the line runs into the arc along its tangent: no corner to cut, and the tool says so
    const c = copperCornerAt(ed.doc.prims, P(70, 60), mm(0.2))!;
    expect([c.s1.kind, c.s2.kind].sort()).toEqual(['arc', 'track']);
    expect(cutCopperCorner(c, fillet(mm(1)))).toEqual({ ok: false, why: 'straight' });
    ed.pointerMove(at(P(70, 60).x, P(70, 60).y));
    expect(ed.tool.hint()).toMatch(/no corner here to cut/);
  });

  it('a click rounds the corner between a line and an arc: the line is shortened, the arc turned back, and an arc of the radius joins them', () => {
    const { ed } = setup();
    // The line comes down onto the arc's start from above: a right angle with the arc's way out
    addTracks(ed.doc, [{ layer: L.MECH1, a: P(70, 60), b: P(70, 63), width: mm(0.2) }]).apply();
    addPrimRecords(ed.doc, [{ storage: 'Arcs6', rec: freshRecord(ed.doc, 'Arcs6', (tpl) => encodeArc({ layer: L.MECH1, c: P(70, 65), r: mm(5), start: 270, end: 0, width: mm(0.3) }, tpl)) }]).apply();
    ed.scene();
    const corner = P(70, 60);
    ed.pointerMove(at(corner.x, corner.y));
    expect(ed.tool.hint()).toMatch(/click to round this corner\./);
    ed.pointerDown(at(corner.x, corner.y));
    const now = mech(ed), arcs = now.filter((q): q is PcbArc => q.kind === 'arc'), line = now.find((q): q is PcbTrack => q.kind === 'track')!;
    expect(arcs).toHaveLength(2);
    const big = arcs.find((a) => a.r === mm(5))!, small = arcs.find((a) => a.r === mm(1))!;
    // The fillet lies inside the big circle (the line runs into it), touches the line and the arc, and is as wide as the narrower
    expect(Math.abs(dist(small.c, big.c) - mm(4))).toBeLessThan(3);
    expect(Math.abs(small.c.x - (corner.x + mm(1)))).toBeLessThan(3);
    expect(small.width).toBe(mm(0.2));
    // The line now starts where the fillet touches it, and the big arc where the fillet touches it
    const lineEnd = line.a.y < line.b.y ? line.a : line.b;
    expect(lineEnd.x).toBe(corner.x);
    expect(Math.abs(lineEnd.y - small.c.y)).toBeLessThan(3);
    expect(big.start).toBeGreaterThan(270);
    expect(big.start).toBeLessThan(300);
    expect(big.end % 360).toBe(0);
    const touch = V(big.c.x + big.r * Math.cos((big.start * Math.PI) / 180), big.c.y + big.r * Math.sin((big.start * Math.PI) / 180));
    expect(Math.abs(dist(touch, small.c) - mm(1))).toBeLessThan(5);
    // One undo puts the corner back; the board is a file that reads back the same
    ed.undo.undo();
    expect(mech(ed).filter((q) => q.kind === 'arc')).toHaveLength(1);
    expect((mech(ed).find((q) => q.kind === 'arc') as PcbArc).start).toBe(270);
    ed.undo.redo();
    const again = readPcbDoc(writePcbDoc(ed.doc), 'Demo.PcbDoc');
    expect(again.prims.filter((q) => q.kind === 'arc' && q.layer === L.MECH1 && q.r === mm(1))).toHaveLength(1);
  });

  it('a chamfer between a line and an arc is a track from the one to the other', () => {
    const { ed } = setup('chamfer');
    addTracks(ed.doc, [{ layer: L.MECH1, a: P(70, 60), b: P(70, 63), width: mm(0.2) }]).apply();
    addPrimRecords(ed.doc, [{ storage: 'Arcs6', rec: freshRecord(ed.doc, 'Arcs6', (tpl) => encodeArc({ layer: L.MECH1, c: P(70, 65), r: mm(5), start: 270, end: 0, width: mm(0.2) }, tpl)) }]).apply();
    ed.scene();
    const f = findCorner(ed, P(70, 60), mm(0.2))!;
    expect(cutFound(ed, f, chamfer(mm(1)))).toBe(true);
    const now = mech(ed), tracks = now.filter((q): q is PcbTrack => q.kind === 'track'), arc = now.find((q): q is PcbArc => q.kind === 'arc')!;
    expect(tracks).toHaveLength(2);
    // The arc gives up a millimetre of its length: 1/5 of a radian
    expect(Math.abs(arc.start - (270 + (0.2 * 180) / Math.PI))).toBeLessThan(0.01);
    const piece = tracks.find((t) => t.a.x !== t.b.x)!;
    expect([piece.a, piece.b].some((q) => q.x === P(70, 60).x && q.y === P(70, 61).y)).toBe(true);
  });

  it('the board\'s own shape has corners: one click rounds one, Shift+click every one, and undo takes each step back', () => {
    const { ed } = setup();
    const shape = ed.doc.board.vertices, n = shape.length, corner = shape[0]!.p;
    expect(n).toBeGreaterThanOrEqual(4);
    expect(shape.some((v) => v.arc)).toBe(false);
    const f = findCorner(ed, corner, mm(0.3));
    expect(f && 'board' in f).toBe(true);
    ed.pointerMove(at(corner.x, corner.y));
    expect(ed.tool.hint()).toMatch(/click to round this corner, Shift\+click for every corner of the board's shape/);
    ed.pointerDown(at(corner.x, corner.y));
    expect(ed.doc.board.vertices.filter((v) => v.arc)).toHaveLength(1);
    expect(ed.doc.board.vertices).toHaveLength(n + 1);
    // The outline that is drawn and checked follows
    expect(ed.doc.board.outline.length).toBeGreaterThan(n + 1);
    ed.undo.undo();
    expect(ed.doc.board.vertices).toHaveLength(n);
    // Shift+click: all of them
    ed.pointerMove(at(corner.x, corner.y));
    ed.pointerDown(at(corner.x, corner.y, true));
    expect(ed.doc.board.vertices.filter((v) => v.arc)).toHaveLength(n);
    expect(ed.tool.hint()).toMatch(new RegExp(`${n} corners rounded`));
    // ...kept in the file
    const again = readPcbDoc(writePcbDoc(ed.doc), 'Demo.PcbDoc');
    expect(again.board.vertices.filter((v) => v.arc)).toHaveLength(n);
    ed.undo.undo();
    expect(ed.doc.board.vertices.some((v) => v.arc)).toBe(false);
  });

  it('Shift+click on a polygon\'s corner cuts every corner of that polygon', () => {
    const { ed } = setup('chamfer');
    const poly = ed.doc.polygons[0]!, n = poly.vertices.length, corner = poly.vertices[0]!.p;
    ed.pointerMove(at(corner.x, corner.y));
    ed.pointerDown(at(corner.x, corner.y, true));
    expect(ed.doc.polygons[0]!.vertices).toHaveLength(2 * n);
    expect(ed.tool.hint()).toMatch(new RegExp(`${n} corners cut`));
    ed.undo.undo();
    expect(ed.doc.polygons[0]!.vertices).toHaveLength(n);
  });

  it('the selection\'s corners at once: a selected polygon\'s, and where two selected lines meet (not where one of them is not selected)', () => {
    const { ed } = setup();
    // A run of three lines with two corners, and a fourth line on from its end that is not selected
    addTracks(ed.doc, [
      { layer: L.MECH1, a: P(60, 60), b: P(70, 60), width: mm(0.2) }, { layer: L.MECH1, a: P(70, 60), b: P(70, 70), width: mm(0.2) },
      { layer: L.MECH1, a: P(70, 70), b: P(80, 70), width: mm(0.2) }, { layer: L.MECH1, a: P(80, 70), b: P(80, 80), width: mm(0.2) },
    ]).apply();
    ed.scene();
    const idx = ed.doc.prims.map((q, i) => [q, i] as const).filter(([q]) => q.kind === 'track' && q.layer === L.MECH1 && q.component === NO_NET && q.a.x > O + mm(55)).map(([, i]) => i);
    expect(idx).toHaveLength(4);
    ed.selection = new Set([...idx.slice(0, 3).map((i) => ed.keyOf(i)!), 'poly:0']);
    const n = ed.doc.polygons[0]!.vertices.length;
    const r = cutSelected(ed, fillet(mm(1)));
    expect(r).toEqual({ cut: n + 2, left: 0, objects: 2, locked: 0 });
    expect(mech(ed).filter((q) => q.kind === 'arc')).toHaveLength(2);
    expect(ed.doc.polygons[0]!.vertices.filter((v) => v.arc)).toHaveLength(n);
    // The corner at (80, 70), where the fourth line is not selected, stands
    expect(copperCornerAt(ed.doc.prims, P(80, 70), mm(0.1))).not.toBeNull();
    // One step of undo for all of it
    ed.undo.undo();
    expect(mech(ed).filter((q) => q.kind === 'arc')).toHaveLength(0);
    expect(ed.doc.polygons[0]!.vertices).toHaveLength(n);
    // A radius with no room anywhere cuts nothing and says how many it left
    ed.selection = new Set(idx.slice(0, 3).map((i) => ed.keyOf(i)!));
    expect(cutSelected(ed, fillet(mm(30)))).toEqual({ cut: 0, left: 2, objects: 1, locked: 0 });
    expect(ed.undo.canUndo).toBe(false);
  });

  it('the menus: the two selection commands after the two tools, and the right-click entries first in both of the board\'s right-click menus', () => {
    const edit = (MENUBAR.pcb as unknown as [string, unknown][]).find((m) => m[0] === '&Edit')![1] as unknown as (0 | [string, string])[];
    const k = edit.findIndex((s) => Array.isArray(s) && s[1] === 'edit.filletCorners');
    expect(edit.slice(k, k + 4).map((s) => (s as [string, string])[1])).toEqual(['edit.filletCorners', 'edit.chamferCorners', 'edit.filletSelectedCorners', 'edit.chamferSelectedCorners']);
    for (const key of ['pcb', 'pcb_object']) {
      const items = (CONTEXT[key] as unknown as [string, (0 | [string, string])[]])[1];
      expect(items.slice(0, 3)).toEqual([['Fillet This Corner', 'edit.filletCornerWithContext'], ['Chamfer This Corner', 'edit.chamferCornerWithContext'], 0]);
    }
  });
});
