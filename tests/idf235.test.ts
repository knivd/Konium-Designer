import { describe, expect, it } from 'vitest';
import { encodeRegion, readPcbDoc } from '../src/formats/altium/pcbdoc';
import { newPcbDocBytes } from '../src/formats/altium/newBoard';
import { demoPcbDoc } from '../src/formats/synthetic/demo';
import { exportIdf, NO_BODY_HEIGHT, type IdfFiles } from '../src/formats/idf/write';
import { addPads, addPrimRecords, addVias, moveComponent } from '../src/model/pcbEdit';
import { setBoardShape } from '../src/model/pcbBoard';
import { convexHull } from '../src/model/bodies';
import { L } from '../src/model/layers';
import type { PcbBody, PcbDocument } from '../src/model/pcb';
import { mil, mm, UNITS_PER_MM } from '../src/core/units';
import { boardThickness } from '../src/render/gl3d/boardModel';
import { OUTPUT_KINDS } from '../src/cli/run';
import { OUTPUT_KINDS as JOB_KINDS } from '../src/formats/altium/outjob';
import { FILE_TYPES } from '../src/app/outjobRun';
import { commands } from '../src/core/commands';
import '../src/app/commands';

/**
 * 26.235 (R26): a board as IDF 3.0, the board file and the library file. What the files hold
 * is read back here by the rule of the specification's section 3.12 (a part's origin moved to
 * its place; on the bottom, flipped around its local Y axis; then turned, positive angles
 * anticlockwise in the part's own axes) and set beside the board. (KiCad's own IDF reader is
 * given the same files when a build is checked: tests/tools/idfKicad.py.)
 */

const demo = (): PcbDocument => readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc');
const WHEN = new Date(Date.UTC(2026, 11, 20, 9, 5, 7));
const fields = (line: string): string[] => [...line.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]!);
function sections(text: string): Map<string, string[][][]> {
  const out = new Map<string, string[][][]>();
  let name = '', rows: string[][] = [];
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (!t) continue;
    if (t.startsWith('.END_')) { out.set(name, [...(out.get(name) ?? []), rows]); name = ''; rows = []; } else if (t.startsWith('.')) { name = fields(t)[0]!; rows = []; } else rows.push(fields(t));
  }
  return out;
}
/** Each part where the files put it: its outline on the board in millimetres, by the placing rule. */
function placed(f: IdfFiles): Map<string, { pts: [number, number][]; side: string; angle: number; pkg: string; height: number }> {
  const board = sections(f.board.text), lib = sections(f.library.text);
  const pk = new Map((lib.get('.ELECTRICAL') ?? []).map((rows) => [`${rows[0]![0]}|${rows[0]![1]}`, { height: +rows[0]![3]!, pts: rows.slice(1).map((r) => [+r[1]!, +r[2]!] as [number, number]) }]));
  const out = new Map<string, { pts: [number, number][]; side: string; angle: number; pkg: string; height: number }>();
  const rows = (board.get('.PLACEMENT') ?? [[]])[0]!;
  for (let i = 0; i + 1 < rows.length; i += 2) {
    const a = rows[i]!, b = rows[i + 1]!, p = pk.get(`${a[0]}|${a[1]}`)!;
    const bottom = b[4] === 'BOTTOM', turn = ((bottom ? -1 : 1) * +b[3]! * Math.PI) / 180;
    out.set(a[2]!, {
      side: b[4]!, angle: +b[3]!, pkg: a[0]!, height: p.height,
      pts: p.pts.map(([x, y]) => { const fx = bottom ? -x : x; return [+b[0]! + fx * Math.cos(turn) - y * Math.sin(turn), +b[1]! + fx * Math.sin(turn) + y * Math.cos(turn)]; }),
    });
  }
  return out;
}
/** The hull of a component's bodies on the board, millimetres from its origin. */
function hullOf(doc: PcbDocument, designator: string): [number, number][] {
  const c = doc.components.find((x) => x.designator === designator)!;
  const pts = doc.prims.filter((p): p is PcbBody => p.kind === 'body' && p.component === c.index).flatMap((b) => b.outline);
  return convexHull(pts).map((p) => [(p.x - doc.board.origin.x) / UNITS_PER_MM, (p.y - doc.board.origin.y) / UNITS_PER_MM]);
}
/** How far the one outline is from the other at most: each corner of either to the nearest edge of the other (mm). */
function apart(a: [number, number][], b: [number, number][]): number {
  const toEdge = (p: [number, number], q: [number, number][]) => Math.min(...q.map((s, i) => {
    const e = q[(i + 1) % q.length]!, dx = e[0] - s[0], dy = e[1] - s[1], l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((p[0] - s[0]) * dx + (p[1] - s[1]) * dy) / l2)) : 0;
    return Math.hypot(p[0] - s[0] - t * dx, p[1] - s[1] - t * dy);
  }));
  const open = (q: [number, number][]) => (q.length > 1 && q[0]![0] === q.at(-1)![0] && q[0]![1] === q.at(-1)![1] ? q.slice(0, -1) : q);
  const A = open(a), B = open(b);
  return Math.max(...A.map((p) => toEdge(p, B)), ...B.map((p) => toEdge(p, A)));
}

describe('the board file (26.235)', () => {
  it('has its header, the outline anticlockwise at the board\'s thickness, the holes and where each part stands', () => {
    const doc = demo(), f = exportIdf(doc, { when: WHEN });
    expect([f.board.name, f.library.name]).toEqual(['Demo.emn', 'Demo.emp']);
    const lines = f.board.text.split('\n');
    expect(lines.slice(0, 4)).toEqual(['.HEADER', 'BOARD_FILE 3.0 "Konium Designer" 2026/12/20.09:05:07 1', 'Demo MM', '.END_HEADER']);
    const s = sections(f.board.text), outline = s.get('.BOARD_OUTLINE')![0]!;
    expect(lines).toContain('.BOARD_OUTLINE ECAD');
    expect(+outline[0]![0]!).toBeCloseTo(boardThickness(doc), 3);
    // The demo board: 40 by 25 mm from its origin, closed on its first point, straight edges
    expect(outline.slice(1).map((r) => r.join(' '))).toEqual(['0 0 0 0', '0 40 0 0', '0 40 25 0', '0 0 25 0', '0 0 0 0']);
    // A row a hole: its diameter, its place, plated or not, whose it is, what it is, ECAD's
    const holes = s.get('.DRILLED_HOLES')![0]!;
    const drilled = doc.prims.filter((p) => (p.kind === 'via' || (p.kind === 'pad' && p.layer === L.MULTI)) && p.hole > 0);
    expect(holes.length).toBe(drilled.length);
    expect(f.holes).toBe(drilled.length);
    for (const h of holes) { expect(h.length).toBe(7); expect(['PTH', 'NPTH']).toContain(h[3]); expect(['PIN', 'VIA', 'MTG']).toContain(h[5]); expect(h[6]).toBe('ECAD'); }
    expect(holes.filter((h) => h[5] === 'VIA').every((h) => h[4] === 'BOARD' && h[3] === 'PTH')).toBe(true);
    expect(holes.filter((h) => h[4] === 'J1').length).toBe(2);
    // Two rows a part
    const rows = s.get('.PLACEMENT')![0]!;
    expect(rows.filter((_, i) => i % 2 === 0).map((r) => r[2])).toEqual(['J1', 'C1', 'U1', 'C2']);
    for (let i = 1; i < rows.length; i += 2) { expect(rows[i]!.length).toBe(6); expect(rows[i]![2]).toBe('0'); expect(rows[i]![4]).toBe('TOP'); expect(rows[i]![5]).toBe('PLACED'); }
    expect([f.parts, f.cutouts, f.notes]).toEqual([4, 0, []]);
    expect(f.board.text.endsWith('.END_PLACEMENT\n')).toBe(true);
    expect(f.board.text).not.toMatch(/NaN|undefined|-0 /);
  });

  it('each part lands where its bodies are, by the placing rule; two parts of one footprint are one outline in the library', () => {
    const doc = demo(), f = exportIdf(doc, { when: WHEN }), at = placed(f);
    // (the files keep four decimals of a millimetre)
    for (const d of ['J1', 'C1', 'U1', 'C2']) expect(apart(at.get(d)!.pts, hullOf(doc, d)), d).toBeLessThan(0.0005);
    expect(at.get('C1')!.pkg).toBe(at.get('C2')!.pkg);
    expect(f.packages).toBe(3);
    // As tall as its tallest body
    const c = doc.components.find((x) => x.designator === 'J1')!;
    const tallest = Math.max(...doc.prims.filter((p): p is PcbBody => p.kind === 'body' && p.component === c.index).map((b) => b.overall)) / UNITS_PER_MM;
    expect(at.get('J1')!.height).toBeCloseTo(tallest, 3);
    // The library: a header, then a section an outline, anticlockwise and closed on its first point
    const lib = f.library.text.split('\n');
    expect(lib.slice(0, 3)).toEqual(['.HEADER', 'LIBRARY_FILE 3.0 "Konium Designer" 2026/12/20.09:05:07 1', '.END_HEADER']);
    for (const rows of sections(f.library.text).get('.ELECTRICAL')!) {
      expect(rows[0]![2]).toBe('MM');
      const pts = rows.slice(1).map((r) => [+r[1]!, +r[2]!]);
      expect(pts[0]).toEqual(pts.at(-1));
      let a = 0;
      for (let i = 0; i + 1 < pts.length; i++) a += pts[i]![0]! * pts[i + 1]![1]! - pts[i + 1]![0]! * pts[i]![1]!;
      expect(a).toBeGreaterThan(0);
      expect(rows.slice(1).every((r) => r[0] === '0' && r[3] === '0')).toBe(true);
    }
  });

  it('a part turned over to the bottom and turned is placed there, its angle about its own flipped axis, and still shares its footprint\'s outline', () => {
    const doc = demo(), c1 = doc.components.find((x) => x.designator === 'C1')!.index;
    moveComponent(doc, c1, { x: mm(2), y: mm(-1) }, 30, { flip: true }).apply();
    const comp = doc.components[c1]!;
    expect(comp.layer).toBe(L.BOTTOM);
    const f = exportIdf(doc, { when: WHEN }), at = placed(f);
    expect(at.get('C1')!.side).toBe('BOTTOM');
    expect(at.get('C1')!.angle).toBeCloseTo((((180 - comp.rotation) % 360) + 360) % 360, 3);
    expect(apart(at.get('C1')!.pts, hullOf(doc, 'C1'))).toBeLessThan(0.0005);
    expect(at.get('C1')!.pkg).toBe(at.get('C2')!.pkg);
    expect(f.packages).toBe(3);
    // …and a part on top turned by an odd angle
    const u1 = doc.components.find((x) => x.designator === 'U1')!.index;
    moveComponent(doc, u1, { x: 0, y: 0 }, 37.5).apply();
    const g = placed(exportIdf(doc, { when: WHEN }));
    expect(g.get('U1')!.side).toBe('TOP');
    expect(apart(g.get('U1')!.pts, hullOf(doc, 'U1'))).toBeLessThan(0.0005);
  });
});

describe('the board\'s shape and holes (26.235)', () => {
  function shaped(): PcbDocument {
    const doc = readPcbDoc(newPcbDocBytes('Shape.PcbDoc'), 'Shape.PcbDoc');
    const o = doc.board.origin, P = (x: number, y: number) => ({ x: o.x + mm(x), y: o.y + mm(y) });
    // Clockwise, with a round corner at the top right (centre 50,30, radius 10: from 60,30 round to 50,40 anticlockwise,
    // walked here the other way) : the file turns it about
    setBoardShape(doc, [
      { p: P(0, 0) }, { p: P(0, 40) },
      { p: P(50, 40), arc: { c: P(50, 30), r: mm(10), sa: 0, ea: 90 } },
      { p: P(60, 30) }, { p: P(60, 0) },
    ]).apply();
    return doc;
  }

  it('the outline keeps its arcs, each with its angle, and runs anticlockwise whichever way the board keeps it', () => {
    const doc = shaped(), f = exportIdf(doc, { when: WHEN });
    const rows = sections(f.board.text).get('.BOARD_OUTLINE')![0]!.slice(1).map((r) => r.slice(1).map(Number));
    expect(rows[0]).toEqual(rows.at(-1)!.slice(0, 2).concat(0));
    // One arc of a quarter turn, anticlockwise, ending at 50,40
    const arcs = rows.filter((r) => r[2] !== 0);
    expect(arcs).toEqual([[50, 40, 90]]);
    expect(rows[rows.findIndex((r) => r[2] === 90) - 1]!.slice(0, 2)).toEqual([60, 30]);
    // Anticlockwise: the area of its corners is positive
    let a = 0;
    for (let i = 0; i + 1 < rows.length; i++) a += rows[i]![0]! * rows[i + 1]![1]! - rows[i + 1]![0]! * rows[i]![1]!;
    expect(a).toBeGreaterThan(0);
    expect(new Set(rows.map((r) => `${r[0]},${r[1]}`))).toEqual(new Set(['0,0', '60,0', '60,30', '50,40', '0,40']));
  });

  it('a cut-out is a loop of its own, clockwise; a slot is a cut-out with half circles at its ends; a round hole a drilled hole', () => {
    const doc = shaped(), o = doc.board.origin, P = (x: number, y: number) => ({ x: o.x + mm(x), y: o.y + mm(y) });
    addPrimRecords(doc, [{ storage: 'Regions6', rec: encodeRegion({ layer: L.MULTI, outline: [P(10, 10), P(20, 10), P(20, 20), P(10, 20)], boardCutout: true }) }]).apply();
    addPads(doc, [
      { name: '1', layer: L.MULTI, at: P(30, 10), w: mm(4), h: mm(2), shape: 'round', hole: mm(1), slot: { length: mm(3), rotation: 0 } },
      { name: '2', layer: L.MULTI, at: P(40, 10), w: mm(3), h: mm(3), shape: 'round', hole: mm(3), plated: false },
    ]).apply();
    addVias(doc, [{ at: P(45, 20), diameter: mm(0.6), hole: mm(0.3), net: -1 } as never]).apply();
    const f = exportIdf(doc, { when: WHEN }), s = sections(f.board.text);
    const rows = s.get('.BOARD_OUTLINE')![0]!.slice(1);
    const loop = (n: string) => rows.filter((r) => r[0] === n).map((r) => r.slice(1).map(Number));
    // The square cut-out, clockwise (its area negative)
    const sq = loop('1');
    expect(sq.length).toBe(5);
    let a = 0;
    for (let i = 0; i + 1 < sq.length; i++) a += sq[i]![0]! * sq[i + 1]![1]! - sq[i + 1]![0]! * sq[i]![1]!;
    expect(a).toBeLessThan(0);
    // The slot: 3 mm long and 1 mm wide about 30,10: two straight sides and two half circles, clockwise
    const slot = loop('2');
    expect(slot.filter((r) => r[2] === -180).length).toBe(2);
    expect(slot.filter((r) => r[2] === 0).length).toBe(3);
    expect(new Set(slot.map((r) => `${r[0]},${r[1]}`))).toEqual(new Set(['29,9.5', '31,9.5', '31,10.5', '29,10.5']));
    expect(f.cutouts).toBe(2);
    // The round holes: the unplated one a mounting hole of the board, the via a via
    const holes = s.get('.DRILLED_HOLES')![0]!.map((r) => r.join(' '));
    expect(holes).toEqual(expect.arrayContaining(['3 40 10 NPTH BOARD MTG ECAD', '0.3 45 20 PTH BOARD VIA ECAD']));
    expect(holes.length).toBe(2);
    expect(exportIdf(doc, { holes: false }).board.text).not.toContain('.DRILLED_HOLES');
  });

  it('in thousandths of an inch every length is in them, and the files say so', () => {
    const doc = demo(), f = exportIdf(doc, { units: 'thou', when: WHEN });
    expect(f.board.text.split('\n')[2]).toBe('Demo THOU');
    const outline = sections(f.board.text).get('.BOARD_OUTLINE')![0]!;
    expect(+outline[0]![0]!).toBeCloseTo(boardThickness(doc) / 0.0254, 1);
    expect(outline[2]!.join(' ')).toBe('0 1574.8 0 0');
    expect(sections(f.library.text).get('.ELECTRICAL')!.every((r) => r[0]![2] === 'THOU')).toBe(true);
    const mmFile = placed(exportIdf(doc, { when: WHEN })), thou = placed(f);
    expect(thou.get('U1')!.height).toBeCloseTo(mmFile.get('U1')!.height / 0.0254, 1);
  });
});

describe('what a part is in the files (26.235)', () => {
  it('a part without a body is the box of its pads, and the export says how many and how tall', () => {
    const doc = demo(), j1 = doc.components.find((x) => x.designator === 'J1')!;
    // Its bodies taken away
    const mine = doc.prims.filter((p): p is PcbBody => p.kind === 'body' && p.component === j1.index);
    const stream = doc.streams.get('ComponentBodies6')!;
    const keep = stream.records.filter((_, i) => !mine.some((b) => b.src.index === i));
    doc.streams.set('ComponentBodies6', { ...stream, records: keep });
    const again = readPcbDocFrom(doc);
    const f = exportIdf(again, { when: WHEN }), at = placed(f);
    expect(f.notes).toEqual([`1 part has no 3D body: it is written as the box of its pads, ${NO_BODY_HEIGHT} mm high where the footprint states no height.`]);
    const pads = again.prims.filter((p) => p.kind === 'pad' && p.component === j1.index);
    const xs = at.get('J1')!.pts.map((p) => p[0]), ys = at.get('J1')!.pts.map((p) => p[1]);
    for (const p of pads) if (p.kind === 'pad') {
      const x = (p.at.x - again.board.origin.x) / UNITS_PER_MM, y = (p.at.y - again.board.origin.y) / UNITS_PER_MM;
      expect(x).toBeGreaterThan(Math.min(...xs)); expect(x).toBeLessThan(Math.max(...xs));
      expect(y).toBeGreaterThan(Math.min(...ys)); expect(y).toBeLessThan(Math.max(...ys));
    }
    expect(at.get('J1')!.height).toBe(NO_BODY_HEIGHT);
  });

  it('names with a space in them are quoted; the selected parts alone are written, their pins\' holes theirs', () => {
    const doc = demo(), u1 = doc.components.find((x) => x.designator === 'U1')!;
    u1.pattern = 'SOT 223';
    const f = exportIdf(doc, { when: WHEN, components: new Set([u1.index]), name: 'My Board' });
    expect(f.board.name).toBe('My Board.emn');
    expect(f.board.text.split('\n')[2]).toBe('"My Board" MM');
    const rows = sections(f.board.text).get('.PLACEMENT')![0]!;
    expect(rows.length).toBe(2);
    expect(rows[0]![0]).toBe('SOT 223');
    expect(f.board.text).toMatch(/^"SOT 223" "LDO 3V3" U1$/m);
    expect(f.library.text).toMatch(/^"SOT 223" "LDO 3V3" MM [\d.]+$/m);
    // J1's pins are holes of the board now, not of a part that is not written
    const holes = sections(f.board.text).get('.DRILLED_HOLES')![0]!;
    expect(holes.some((h) => h[4] === 'J1')).toBe(false);
    expect([f.parts, f.packages]).toEqual([1, 1]);
  });
});

describe('where the export is offered (26.235)', () => {
  it('File › Export has IDF 3D; the Output Job and the command line have it as a kind that writes files', () => {
    expect(commands.get('file.exportIdf')?.label).toBe('IDF 3D');
    expect(JOB_KINDS.find((k) => k.category === 'Export')!.types.map((t) => t[0])).toContain('ExportIDF');
    expect(FILE_TYPES.has('ExportIDF')).toBe(true);
    expect(OUTPUT_KINDS.idf).toEqual({ type: 'ExportIDF', name: 'Export IDF', category: 'Export' });
  });
});

/** The document read again from its streams as they now stand. */
function readPcbDocFrom(doc: PcbDocument): PcbDocument {
  // (the bodies are primitives made from their records: with the records gone, so are they)
  return { ...doc, prims: doc.prims.filter((p) => p.kind !== 'body' || doc.streams.get('ComponentBodies6')!.records.length > p.src.index && doc.components[p.component]?.designator !== 'J1') } as PcbDocument;
}
void mil;
