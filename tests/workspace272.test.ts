/** 26.272: a board made from another tool's file lies whole in the area a PcbDoc's places go to (0 to 100 inches), its origin with it. */
import { describe, expect, it } from 'vitest';
import { assemblePcbDoc, type BoardParts } from '../src/formats/altium/assemble';
import { newBoardRecord } from '../src/formats/altium/board6';
import { encodeArc, encodeBody, encodeFill, encodePad, encodeRegion, encodeText, encodeTrack, encodeVia, readPcbDoc, writePcbDoc, writeVertices } from '../src/formats/altium/pcbdoc';
import { PropertyBag } from '../src/formats/altium/props';
import { WORKSPACE, shiftInto } from '../src/formats/altium/workspace';
import { camLayerFrom, newCamDocument } from '../src/formats/cam/camDoc';
import { camToPcb } from '../src/formats/cam/camToPcb';
import { convertBoard } from '../src/formats/kicad/board';
import { formatAltiumLength, mil } from '../src/core/units';
import { L, mechLayer } from '../src/model/layers';
import type { Vec2 } from '../src/core/geom';
import type { PcbDocument } from '../src/model/pcb';

/** A small board with one of everything, its lower left corner at `o` (mil), the origin at `origin`. */
function parts(o: Vec2, origin: Vec2): BoardParts {
  const at = (x: number, y: number): Vec2 => ({ x: mil(o.x + x), y: mil(o.y + y) }), square = (x: number, y: number, s: number) => [at(x, y), at(x + s, y), at(x + s, y + s), at(x, y + s)];
  const outline = [{ p: at(0, 0) }, { p: at(1900, 0), arc: { c: at(1900, 100), r: mil(100), sa: 270, ea: 0 } }, { p: at(2000, 100) }, { p: at(2000, 1000) }, { p: at(0, 1000) }];
  const pour = PropertyBag.from({ LAYER: 'TOP', POLYGONTYPE: 'Polygon', NAME: 'Pour', NET: 0 }); writeVertices(pour, square(100, 100, 700).map((p) => ({ p })));
  const c = at(500, 500);
  return {
    board: newBoardRecord({ fileName: 'B.PcbDoc', origin: { x: mil(origin.x), y: mil(origin.y) }, outline, sheet: { x: 0, y: 0, width: mil(Math.max(o.x, 0) + 4000), height: mil(Math.max(o.y, 0) + 3000) } }), nets: ['GND'],
    comps: [PropertyBag.from({ LAYER: 'TOP', X: formatAltiumLength(c.x), Y: formatAltiumLength(c.y), PATTERN: 'R', ROTATION: 0, SOURCEDESIGNATOR: 'R1' })], polygons: [pour],
    pads: [encodePad({ name: '1', layer: L.TOP, at: c, w: mil(50), h: mil(40), shape: 'rect', component: 0, net: 0 } as never)], vias: [encodeVia({ at: at(900, 300), diameter: mil(24), hole: mil(12), net: 0 })],
    tracks: [encodeTrack({ layer: L.TOP, a: c, b: at(900, 300), width: mil(10), net: 0 })], arcs: [encodeArc({ layer: L.TOP_OVERLAY, c: at(1200, 500), r: mil(100), start: 10, end: 200, width: mil(8) })],
    fills: [encodeFill({ layer: L.BOTTOM, a: at(1000, 700), b: at(1200, 800) })], texts: [encodeText({ layer: L.TOP_OVERLAY, at: at(300, 850), height: mil(60), text: 'Ω one' })],
    regions: [encodeRegion({ layer: L.TOP, outline: square(1400, 300, 200), holes: [square(1450, 350, 50)] })], bodies: [encodeBody({ layer: mechLayer(13), outline: square(450, 450, 100), height: mil(40), component: 0 } as never)],
  };
}
/** Every place of a board, from its origin (mil). */
function fromOrigin(d: PcbDocument): string[] {
  const o = d.board.origin, m = (p: Vec2) => `${Math.round((p.x - o.x) / 100) / 100},${Math.round((p.y - o.y) / 100) / 100}`;
  return [...d.board.vertices.flatMap((v) => [m(v.p), ...(v.arc ? [m(v.arc.c)] : [])]), ...d.components.map((c) => m(c.at)), ...d.polygons.flatMap((p) => p.vertices.map((v) => m(v.p))),
    ...d.prims.flatMap((p) => { const q = p as unknown as Record<string, Vec2 | Vec2[] | Vec2[][] | undefined>; return [p.kind, ...[q.at, q.a, q.b, q.c].flatMap((v) => (v ? [m(v as Vec2)] : [])), ...((q.outline as Vec2[] | undefined) ?? []).map(m), ...((q.holes as Vec2[][] | undefined) ?? []).flat().map(m)]; })];
}
const placed = (o: Vec2, origin: Vec2) => { const told: string[] = [], made = assemblePcbDoc({ ...parts(o, origin), tell: (t) => { told.push(t); } }, 'B.PcbDoc'), doc = readPcbDoc(writePcbDoc(made), 'B.PcbDoc'); return { doc, told }; };
const low = (d: PcbDocument): [number, number] => [Math.min(...d.board.vertices.map((v) => v.p.x)) / 10000, Math.min(...d.board.vertices.map((v) => v.p.y)) / 10000];

describe('a board brought into the area a PcbDoc has', () => {
  it('one that lies in it, its origin too, stays exactly where it is', () => {
    const { doc, told } = placed({ x: 3000, y: 2000 }, { x: 3000, y: 2000 });
    expect([low(doc), doc.board.origin, told]).toEqual([[3000, 2000], { x: mil(3000), y: mil(2000) }, []]);
    // (in the very corner of the area too)
    expect(low(placed({ x: 0, y: 0 }, { x: 0, y: 0 }).doc)).toEqual([0, 0]);
  });
  it('left of and below zero: everything moves by the same distance, so its coordinates read the same', () => {
    const was = placed({ x: 3000, y: 2000 }, { x: 2500, y: 1800 }), { doc, told } = placed({ x: -5000, y: -9000 }, { x: -5500, y: -9200 });
    expect([doc.board.origin, low(doc), told]).toEqual([{ x: mil(1000), y: mil(1000) }, [1500, 1200], []]);
    expect(doc.prims).toHaveLength(8);
    expect(fromOrigin(doc)).toEqual(fromOrigin(was.doc));
    expect(doc.prims.find((p) => p.kind === 'text')).toMatchObject({ text: 'Ω one' });
  });
  it('the origin alone off the sheet, as an Allegro drawing\'s often is: board and origin move together', () => {
    const { doc } = placed({ x: 1000, y: 1000 }, { x: -9300, y: -9735 });
    expect([doc.board.origin, low(doc)]).toEqual([{ x: mil(1000), y: mil(1000) }, [11300, 11735]]);
    const b = doc.board.bag!, n = (k: string) => Number.parseFloat(b.get(k) ?? 'NaN');
    // The sheet reaches past the board, and the view the desktop software opens on is the board
    expect([n('SHEETX'), n('SHEETWIDTH') >= 13300, n('VP.LX') / 10000 < 11300, n('VP.HX') / 10000 > 13300]).toEqual([0, true, true, true]);
  });
  it('an origin yards away goes to the board\'s corner, and that is told', () => {
    const { doc, told } = placed({ x: 1000, y: 1000 }, { x: -150000, y: 1000 });
    expect([doc.board.origin, low(doc)]).toEqual([{ x: mil(1000), y: mil(1000) }, [1000, 1000]]);
    expect(told).toEqual([expect.stringContaining('the origin is at the board\'s corner here')]);
  });
  it('a drawing further off than the area is wide is left out and told; the board and its parts stay', () => {
    const p = parts({ x: 1000, y: 1000 }, { x: 1000, y: 1000 }), told: string[] = [];
    p.tracks!.push(encodeTrack({ layer: mechLayer(1), a: { x: mil(-150000), y: 0 }, b: { x: mil(-149000), y: 0 }, width: mil(5) }));
    const doc = assemblePcbDoc({ ...p, tell: (t) => { told.push(t); } }, 'B.PcbDoc');
    expect(told).toContain('Drawings more than 100 inches from the board left out: 1');
    expect([doc.prims.filter((x) => x.kind === 'track').length, doc.prims.filter((x) => x.kind === 'pad').length, doc.components.length]).toEqual([1, 1, 1]);
    const [x, y] = low(doc); expect(x >= 1000 && y >= 1000 && x < 100000 && y < 100000).toBe(true);
  });
  it('the arithmetic: nothing to do, one axis, both, too wide', () => {
    const e = (x0: number, y0: number, x1: number, y1: number) => ({ x0: mil(x0), y0: mil(y0), x1: mil(x1), y1: mil(y1) });
    expect(shiftInto(e(200, 200, 5000, 5000), e(1000, 1000, 3000, 3000), { x: 0, y: 0 })).toBeNull();
    expect(shiftInto(e(-500, 200, 5000, 5000), e(1000, 1000, 3000, 3000), { x: mil(1000), y: mil(1000) })).toMatchObject({ d: { x: mil(1500), y: 0 }, corner: false, beyond: false });
    expect(shiftInto(e(120000, 200, 125000, 5000), e(120000, 1000, 125000, 3000), { x: mil(120000), y: mil(1000) })!.d).toEqual({ x: mil(-119000), y: 0 });
    const wide = shiftInto(e(-150000, 200, 60000, 5000), e(50000, 1000, 60000, 3000), { x: mil(50000), y: mil(1000) })!;
    expect([wide.corner || wide.beyond, wide.d.x + mil(50000) >= 0, wide.d.x + mil(60000) <= WORKSPACE]).toEqual([true, true, true]);
  });
});

describe('importers whose files lie off the page', () => {
  it('a board made from Gerber files below zero, as KiCad plots them', () => {
    const d = newCamDocument('Below.Cam');
    d.layers.push(camLayerFrom('Below.GTL', '%FSLAX46Y46*%%MOMM*%%ADD10C,0.25*%D10*X100000000Y-60000000D02*X120000000Y-60000000D01*X120000000Y-90000000D01*M02*')!);
    const doc = readPcbDoc(camToPcb(d).bytes, 'Below.PcbDoc'), t = doc.prims.filter((p) => p.kind === 'track') as unknown as { a: Vec2; b: Vec2 }[], ys = t.flatMap((p) => [p.a.y, p.b.y]);
    expect(t).toHaveLength(2);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(0);
    expect((Math.max(...ys) - Math.min(...ys)) / 393700.787).toBeCloseTo(30, 3);
    expect(doc.board.origin.y).toBeGreaterThanOrEqual(0);
  });
  const kicad = (x: number, y: number) => `(kicad_pcb (version 20240108) (generator "pcbnew") (general (thickness 1.6)) (paper "A4") (layers (0 "F.Cu" signal) (31 "B.Cu" signal) (44 "Edge.Cuts" user)) (net 0 "") (net 1 "N")
    (gr_rect (start ${x} ${y}) (end ${x + 40} ${y + 30}) (stroke (width 0.1) (type solid)) (fill none) (layer "Edge.Cuts"))
    (segment (start ${x + 5} ${y + 5}) (end ${x + 25} ${y + 5}) (width 0.25) (layer "F.Cu") (net 1)))`;
  it('a KiCad board drawn above and left of its page: brought in, its zero kept for the way back', () => {
    const on = readPcbDoc(convertBoard(kicad(100, 60), { name: 'K.PcbDoc' }).bytes, 'K.PcbDoc'), off = readPcbDoc(convertBoard(kicad(-300, 420), { name: 'K.PcbDoc' }).bytes, 'K.PcbDoc');
    const all = (d: PcbDocument) => [...d.board.vertices.map((v) => v.p), ...d.prims.flatMap((p) => (p.kind === 'track' ? [p.a, p.b] : []))];
    for (const q of all(off)) expect(q.x >= 0 && q.y >= 0 && q.x <= WORKSPACE && q.y <= WORKSPACE).toBe(true);
    const rel = (d: PcbDocument) => all(d).map((q) => [Math.round((q.x - d.board.origin.x) / 100), Math.round((q.y - d.board.origin.y) / 100)]);
    expect(rel(off)).toEqual(rel(on));
    // Where KiCad's zero went is written with it: its (-300, 420) mm is the board's upper left corner
    const [ox, oy] = off.board.bag!.get('KICADORIGIN')!.split(',').map(Number);
    expect(Math.abs(ox! - 300 * 393700.787 - Math.min(...off.board.vertices.map((v) => v.p.x)))).toBeLessThan(3);
    expect(Math.abs(oy! - 420 * 393700.787 - Math.max(...off.board.vertices.map((v) => v.p.y)))).toBeLessThan(3);
  });
});
