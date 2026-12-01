/**
 * 26.217: Edit › Fillet Corners and Chamfer Corners. A corner is rounded to a radius or cut straight
 * across where two straight sides meet: a vertex of a polygon's outline, or the point where two
 * tracks or lines of one layer end. The geometry (src/model/corners.ts) is tried by itself, and the
 * tool (src/editors/pcb/CornerTool.ts) on the demo board: a click on a corner, one step to undo.
 */
import { describe, expect, it } from 'vitest';
import { readPcbDoc, writePcbDoc, flattenVertices, polygonFromBag } from '../src/formats/altium/pcbdoc';
import { demoPcbDoc } from '../src/formats/synthetic/demo';
import { PcbEditor } from '../src/editors/pcb/PcbEditor';
import { CornerTool, cornerSpec } from '../src/editors/pcb/CornerTool';
import { addTracks } from '../src/model/pcbEdit';
import { cornerVertices, cutCorner, cutTrackCorner, polygonCornerAt, trackCornerAt, type CornerSpec } from '../src/model/corners';
import { settings, updateSettings } from '../src/core/settings';
import { formatCoord, mm } from '../src/core/units';
import { L } from '../src/model/layers';
import { NO_NET, type PcbArc, type PcbPrim, type PcbTrack, type PolyVertex } from '../src/model/pcb';
import type { ToolPointer } from '../src/core/tools';
import { MENUBAR } from '../src/app/menus/ad17.gen';
import '../src/app/menus';

const fillet = (radius: number): CornerSpec => ({ style: 'fillet', radius, first: 0, second: 0 });
const chamfer = (first: number, second = first): CornerSpec => ({ style: 'chamfer', radius: 0, first, second });
const V = (x: number, y: number) => ({ x, y });
const area = (o: { x: number; y: number }[]) => Math.abs(o.reduce((s, p, i) => { const q = o[(i + 1) % o.length]!; return s + p.x * q.y - q.x * p.y; }, 0) / 2);
const square = (side: number): PolyVertex[] => [{ p: V(0, 0) }, { p: V(side, 0) }, { p: V(side, side) }, { p: V(0, side) }];

describe('a corner cut: the geometry (26.217)', () => {
  it('a fillet touches both sides at the same distance from the corner, its centre on the bisector', () => {
    const c = cutCorner(V(0, 1000), V(0, 0), V(1000, 0), fillet(200));
    expect(c).toEqual({ ok: true, t1: V(0, 200), t2: V(200, 0), arc: { c: V(200, 200), r: 200, start: 180, end: 270 } });
    // The same corner taken the other way round is the same arc, counter-clockwise from its start to its end
    expect(cutCorner(V(1000, 0), V(0, 0), V(0, 1000), fillet(200))).toEqual({ ok: true, t1: V(200, 0), t2: V(0, 200), arc: { c: V(200, 200), r: 200, start: 180, end: 270 } });
    // At 45 degrees between the sides the arc starts further out: radius / tan(22.5 degrees)
    const sharp = cutCorner(V(10_000, 0), V(0, 0), V(10_000, 10_000), fillet(1000));
    expect(sharp.ok && [sharp.t1.x, sharp.t1.y]).toEqual([2414, 0]);
    expect(sharp.ok && Math.round(Math.hypot(sharp.t2.x, sharp.t2.y))).toBe(2414);
    expect(sharp.ok && sharp.arc && Math.round(Math.hypot(sharp.t1.x - sharp.arc.c.x, sharp.t1.y - sharp.arc.c.y))).toBe(1000);
  });

  it('a chamfer leaves each side at a distance of its own', () => {
    expect(cutCorner(V(0, 1000), V(0, 0), V(1000, 0), chamfer(100, 300))).toEqual({ ok: true, t1: V(0, 100), t2: V(300, 0) });
    expect(cutCorner(V(0, 1000), V(0, 0), V(1000, 0), chamfer(250))).toEqual({ ok: true, t1: V(0, 250), t2: V(250, 0) });
  });

  it('a cut that asks for more of a side than there is is not made, and says what would fit', () => {
    expect(cutCorner(V(0, 1000), V(0, 0), V(3000, 0), fillet(2000))).toEqual({ ok: false, why: 'short', most: 1000 });
    expect(cutCorner(V(0, 1000), V(0, 0), V(3000, 0), fillet(1000)).ok).toBe(true);
    expect(cutCorner(V(0, 1000), V(0, 0), V(3000, 0), chamfer(500, 4000))).toEqual({ ok: false, why: 'short', sides: [1000, 3000] });
    expect(cutCorner(V(-1000, 0), V(0, 0), V(1000, 0), fillet(100))).toEqual({ ok: false, why: 'straight' });
    expect(cutCorner(V(1000, 0), V(0, 0), V(2000, 0), fillet(100))).toEqual({ ok: false, why: 'straight' });
    expect(cutCorner(V(0, 1000), V(0, 0), V(1000, 0), fillet(0))).toEqual({ ok: false, why: 'size' });
    expect(cutCorner(V(0, 1000), V(0, 0), V(1000, 0), chamfer(100, 0))).toEqual({ ok: false, why: 'size' });
  });
});

describe('a polygon\'s corner cut (26.217)', () => {
  const S = 1_000_000, R = 200_000;

  it('a fillet puts an arc where the vertex was: the outline loses the corner\'s tip and nothing else', () => {
    const { vertices, cut } = cornerVertices(square(S), 0, fillet(R));
    expect(cut.ok).toBe(true);
    expect(vertices.map((v) => [v.p.x, v.p.y, !!v.arc])).toEqual([[0, R, true], [R, 0, false], [S, 0, false], [S, S, false], [0, S, false]]);
    // (a square less the corner outside a quarter circle: R² (1 − π/4))
    expect(area(flattenVertices(vertices)) / (S * S - R * R * (1 - Math.PI / 4))).toBeCloseTo(1, 3);
    for (const p of flattenVertices(vertices)) expect(p.x >= 0 && p.y >= 0 && p.x <= S && p.y <= S).toBe(true);
  });

  it('a chamfer puts a straight edge there, the first distance along the side that runs up to the corner unless swapped', () => {
    const cut = (swap: boolean) => cornerVertices(square(S), 1, chamfer(100_000, 300_000), swap).vertices.slice(1, 3).map((v) => [v.p.x, v.p.y]);
    expect(cut(false)).toEqual([[S - 100_000, 0], [S, 300_000]]);
    expect(cut(true)).toEqual([[S - 300_000, 0], [S, 100_000]]);
    expect(area(flattenVertices(cornerVertices(square(S), 1, chamfer(100_000, 300_000)).vertices))).toBe(S * S - (100_000 * 300_000) / 2);
  });

  it('every corner rounded to half the side makes a circle of four arcs, the spare vertices gone', () => {
    let vs = square(S);
    for (let k = 0; k < 4; k++) { const i = vs.findIndex((v, j) => !v.arc && !vs[(j + vs.length - 1) % vs.length]!.arc); vs = cornerVertices(vs, i, fillet(S / 2)).vertices; }
    expect(vs).toHaveLength(4);
    expect(vs.every((v) => v.arc?.r === S / 2 && v.arc.c.x === S / 2 && v.arc.c.y === S / 2)).toBe(true);
    expect(area(flattenVertices(vs)) / (Math.PI * (S / 2) ** 2)).toBeCloseTo(1, 2);
  });

  it('a corner beside an arc, and a corner too short, are left as they are', () => {
    const rounded = cornerVertices(square(S), 0, fillet(R)).vertices;
    // (vertex 0 now starts the arc, and vertex 1 ends it: neither is a corner of two straight sides)
    expect(cornerVertices(rounded, 0, fillet(R)).cut).toEqual({ ok: false, why: 'arc' });
    expect(cornerVertices(rounded, 1, fillet(R)).cut).toEqual({ ok: false, why: 'arc' });
    expect(cornerVertices(rounded, 2, fillet(R)).cut.ok).toBe(true);
    const short = cornerVertices(square(S), 0, fillet(2 * S));
    expect([short.cut, short.vertices]).toEqual([{ ok: false, why: 'short', most: S }, square(S)]);
  });

  it('the corner under the pointer is the nearest vertex within reach, and knows which side the pointer is nearer', () => {
    expect(polygonCornerAt(square(S), V(S - 30_000, 10_000), 50_000)).toMatchObject({ k: 1, swap: false });
    expect(polygonCornerAt(square(S), V(S - 5000, 40_000), 50_000)).toMatchObject({ k: 1, swap: true });
    expect(polygonCornerAt(square(S), V(S / 2, 10_000), 50_000)).toBeNull();
  });
});

describe('the corner of two tracks (26.217)', () => {
  const track = (ax: number, ay: number, bx: number, by: number, o: Partial<PcbTrack> = {}): PcbTrack =>
    ({ kind: 'track', src: { storage: 'Tracks6', index: 0 }, layer: L.TOP, a: V(ax, ay), b: V(bx, by), width: 100, net: 3, component: NO_NET, polygon: NO_NET, locked: false, keepout: false, ...o } as PcbTrack);
  const one = track(0, 0, 10_000, 0), two = track(10_000, 0, 10_000, 8000);

  it('is where exactly two free tracks of one layer end on one point; the first is the one the pointer is nearer', () => {
    const c = trackCornerAt([one, two], V(9900, 20), 500)!;
    expect([c.p, c.t1 === one, c.end1, c.t2 === two, c.end2]).toEqual([V(10_000, 0), true, 'b', true, 'a']);
    expect(trackCornerAt([one, two], V(10_010, 300), 500)!.t1).toBe(two);
    expect(trackCornerAt([one, two], V(5000, 0), 500)).toBeNull();
    expect(cutTrackCorner(c, fillet(1000))).toEqual({ ok: true, t1: V(9000, 0), t2: V(10_000, 1000), arc: { c: V(9000, 1000), r: 1000, start: 270, end: 0 } });
    expect(cutTrackCorner(c, chamfer(1000, 2000))).toEqual({ ok: true, t1: V(9000, 0), t2: V(10_000, 2000) });
  });

  it('is not where a third track, a via or a pad is, nor across layers, nor on a locked track or a part\'s own', () => {
    const at = V(10_000, 0);
    const none = (prims: PcbPrim[]) => expect(trackCornerAt(prims, at, 500)).toBeNull();
    none([one, two, track(10_000, 0, 15_000, -3000)]);
    none([one, two, { kind: 'via', at: V(10_000, 0), net: 3 } as unknown as PcbPrim]);
    none([one, two, { kind: 'pad', at: V(10_000, 0), net: 3 } as unknown as PcbPrim]);
    none([one, track(10_000, 0, 10_000, 8000, { layer: L.BOTTOM })]);
    none([one, track(10_000, 0, 10_000, 8000, { locked: true })]);
    none([track(0, 0, 10_000, 0, { component: 4 }), two]);
    none([one, track(10_000, 0, 10_000, 8000, { keepout: true })]);
    // (a layer that is not shown is not taken)
    expect(trackCornerAt([one, two], at, 500, () => false)).toBeNull();
    expect(trackCornerAt([track(0, 0, 10_000, 0, { keepout: true }), track(10_000, 0, 10_000, 8000, { keepout: true })], at, 500)).not.toBeNull();
  });
});

describe('Edit › Fillet Corners, Chamfer Corners on a board (26.217)', () => {
  const O = 10_000_000;
  const at = (x: number, y: number): ToolPointer => ({ world: V(x, y), raw: V(x, y), button: 0, shift: false, ctrl: false, alt: false });
  function setup(style: 'fillet' | 'chamfer') {
    updateSettings({ pcbCornerStyle: style, pcbCornerRadius: mm(1), pcbCornerFirst: mm(0.5), pcbCornerSecond: mm(1.5) });
    const doc = readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc');
    // Two lines of an outline on a mechanical layer, meeting at a right angle well clear of the board
    addTracks(doc, [{ layer: L.MECH1, a: V(O + mm(60), O + mm(60)), b: V(O + mm(70), O + mm(60)), width: mm(0.2) }, { layer: L.MECH1, a: V(O + mm(70), O + mm(60)), b: V(O + mm(70), O + mm(66)), width: mm(0.2) }]).apply();
    const ed = new PcbEditor(doc);
    ed.scene();
    ed.setTool(new CornerTool(ed));
    return { doc, ed };
  }
  const mech = (ed: PcbEditor) => ed.doc.prims.filter((p): p is PcbTrack | PcbArc => (p.kind === 'track' || p.kind === 'arc') && p.layer === L.MECH1 && p.component === NO_NET && (p.kind === 'arc' ? p.c.x : p.a.x) > O + mm(55));

  it('the sizes never set are 1 mm, or 50 mil on a board in mils; what is set is kept', () => {
    updateSettings({ pcbCornerRadius: 0, pcbCornerFirst: 0, pcbCornerSecond: 0, pcbCornerStyle: 'fillet' });
    expect(cornerSpec('mm')).toEqual({ style: 'fillet', radius: 393_701, first: 393_701, second: 393_701 });
    expect(cornerSpec('mil')).toEqual({ style: 'fillet', radius: 500_000, first: 500_000, second: 500_000 });
    updateSettings({ pcbCornerFirst: 200_000 });
    expect(cornerSpec('mm')).toMatchObject({ first: 200_000, second: 200_000 });
    expect(settings.pcbCornerStyle).toBe('fillet');
  });

  it('a click on the corner of two lines rounds it: the lines stop where the arc starts, the arc is theirs in layer and width, and one undo puts all back', () => {
    const { ed } = setup('fillet');
    const before = mech(ed).length, corner = V(O + mm(70), O + mm(60));
    ed.pointerMove(at(corner.x, corner.y));
    expect(ed.tool.hint().startsWith(`Fillet Corners, radius ${formatCoord(mm(1), ed.units())}: click to round this corner.`)).toBe(true);
    expect(ed.tool.overlay?.()?.segments?.length).toBeGreaterThan(10);
    ed.pointerDown(at(corner.x, corner.y));
    const now = mech(ed), arc = now.find((p): p is PcbArc => p.kind === 'arc')!, lines = now.filter((p): p is PcbTrack => p.kind === 'track');
    expect([now.length, lines.length]).toEqual([before + 1, 2]);
    expect([arc.r, arc.width, arc.layer, arc.c.x - O, arc.c.y - O]).toEqual([mm(1), mm(0.2), L.MECH1, mm(69), mm(61)]);
    expect([arc.start, arc.end]).toEqual([270, 0]);
    expect(lines.map((t) => [t.a.x - O, t.a.y - O, t.b.x - O, t.b.y - O])).toEqual([[mm(60), mm(60), mm(69), mm(60)], [mm(70), mm(61), mm(70), mm(66)]]);
    // The tool stays for the next corner, and there is none here now
    expect(ed.tool.id).toBe('corner');
    ed.pointerDown(at(corner.x, corner.y));
    expect(mech(ed)).toHaveLength(before + 1);
    ed.undo.undo();
    expect(mech(ed).map((p) => p.kind)).toEqual(['track', 'track']);
    expect((mech(ed)[0] as PcbTrack).b).toEqual(corner);
    ed.undo.redo();
    expect(mech(ed).some((p) => p.kind === 'arc')).toBe(true);
    // ...and the board is a file that reads back the same
    const again = readPcbDoc(writePcbDoc(ed.doc), 'Demo.PcbDoc');
    expect(again.prims.filter((p) => p.kind === 'arc' && p.layer === L.MECH1 && p.r === mm(1))).toHaveLength(1);
  });

  it('a chamfer joins the two lines by a third of their own kind', () => {
    const { ed } = setup('chamfer');
    const corner = V(O + mm(70), O + mm(60));
    ed.pointerMove(at(corner.x, corner.y));
    expect(ed.tool.hint().startsWith(`Chamfer Corners, ${formatCoord(mm(0.5), ed.units())} and ${formatCoord(mm(1.5), ed.units())}: click to cut this corner (the first distance is along the side the pointer is nearer).`)).toBe(true);
    ed.pointerDown(at(corner.x, corner.y));
    const lines = mech(ed) as PcbTrack[];
    expect(lines.map((t) => t.kind)).toEqual(['track', 'track', 'track']);
    const ends = lines.map((t) => [t.a.x - O, t.a.y - O, t.b.x - O, t.b.y - O]);
    expect(ends).toContainEqual([mm(60), mm(60), mm(69.5), mm(60)]);
    expect(ends).toContainEqual([mm(70), mm(61.5), mm(70), mm(66)]);
    expect(ends).toContainEqual([mm(69.5), mm(60), mm(70), mm(61.5)]);
    expect(lines.every((t) => t.width === mm(0.2) && t.layer === L.MECH1)).toBe(true);
  });

  it('a click on a polygon\'s corner rounds the pour\'s outline and pours it again; a radius that does not fit says so and changes nothing', () => {
    const { ed, doc } = setup('fillet');
    const poly = doc.polygons[0]!, n = poly.vertices.length, corner = poly.vertices[0]!.p;
    const copper = () => ed.doc.prims.filter((p) => 'polygon' in p && p.polygon === 0).length;
    expect(copper()).toBeGreaterThan(0);
    ed.pointerMove(at(corner.x, corner.y));
    ed.pointerDown(at(corner.x, corner.y));
    const vs = ed.doc.polygons[0]!.vertices;
    expect(vs).toHaveLength(n + 1);
    expect(vs.filter((v) => v.arc).map((v) => v.arc!.r)).toEqual([mm(1)]);
    expect(copper()).toBeGreaterThan(0);
    expect(area(ed.doc.polygons[0]!.outline)).toBeLessThan(area(flattenVertices(poly.vertices)));
    ed.undo.undo();
    expect(ed.doc.polygons[0]!.vertices).toHaveLength(n);
    // A radius larger than the pour itself
    updateSettings({ pcbCornerRadius: mm(500) });
    ed.pointerMove(at(corner.x, corner.y));
    expect(ed.tool.hint()).toMatch(/this corner's sides are too short for it \(the largest radius that fits is [\d.]+(mm|mil)\)/);
    expect(ed.tool.overlay?.()).toBeNull();
    ed.pointerDown(at(corner.x, corner.y));
    expect(ed.doc.polygons[0]!.vertices).toHaveLength(n);
    updateSettings({ pcbCornerRadius: 0, pcbCornerFirst: 0, pcbCornerSecond: 0, pcbCornerStyle: 'fillet' });
  });

  it('a shape whose first vertex starts an arc is written with its closing vertex plain, and reads back vertex for vertex', () => {
    const { ed } = setup('fillet');
    const corner = ed.doc.polygons[0]!.vertices[0]!.p;
    ed.pointerMove(at(corner.x, corner.y));
    ed.pointerDown(at(corner.x, corner.y));
    const vs = ed.doc.polygons[0]!.vertices;
    expect(!!vs[0]!.arc).toBe(true);
    const again = readPcbDoc(writePcbDoc(ed.doc), 'Demo.PcbDoc').polygons[0]!;
    expect(again.vertices).toEqual(vs);
    const bag = again.bag, n = vs.length;
    expect([bag.get(`KIND0`), bag.get(`KIND${n}`), bag.get(`VX${n}`) === bag.get('VX0'), bag.has(`VX${n + 1}`)]).toEqual(['1', '0', true, false]);
    // (a file that has the first vertex's arc on the closing one again, as builds before this one wrote it, reads the same)
    const old = bag.clone();
    for (const k of ['KIND', 'CX', 'CY', 'SA', 'EA', 'R']) old.set(`${k}${n}`, bag.getRaw(`${k}0`)!);
    expect(polygonFromBag(old, 0).vertices).toEqual(vs);
  });

  it('is in the board editor\'s Edit menu, after Slice Tracks', () => {
    const edit = (MENUBAR.pcb as unknown as [string, unknown][]).find((m) => m[0] === '&Edit')![1] as unknown as (0 | [string, string])[];
    const at = edit.findIndex((s) => Array.isArray(s) && s[1] === 'ad:PCB:SliceTracks');
    expect(edit.slice(at + 1, at + 3)).toEqual([['&Fillet Corners', 'edit.filletCorners'], ['Chamfer Corners', 'edit.chamferCorners']]);
  });
});
