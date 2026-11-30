/**
 * R23, the measurements (26.216). The measuring boards are made by rule, the same every time, of
 * the size asked for and clean under the design rule check; a build that is slower than the one
 * before is told from the kept numbers; and the two faults the first numbers showed are held shut:
 * a polygon of many holes is triangulated in pieces, and the design rule check tells the larger of
 * two polygons by all its corners.
 */
import { describe, expect, it } from 'vitest';
import { triangulateWithHoles, type Vec2 } from '../src/core/geom';
import { MANY_HOLES } from '../src/core/tiles';
import { readPcbDoc } from '../src/formats/altium/pcbdoc';
import { demoPcbDoc } from '../src/formats/synthetic/demo';
import { distance, runDrc } from '../src/model/drc';
import { inPour } from '../src/model/pcb';
import { computePour } from '../src/model/pour';
import { measureBoard } from './tools/measure/board';
import { STEPS, comparable, slower, type BuildSpeed, type Step } from './tools/measure/speed';

const area = (o: Vec2[]) => Math.abs(o.reduce((a, p, i) => { const q = o[(i + 1) % o.length]!; return a + p.x * q.y - q.x * p.y; }, 0) / 2);
const triArea = (t: { pts: Vec2[]; idx: number[] }) => { let s = 0; for (let i = 0; i < t.idx.length; i += 3) s += area([t.pts[t.idx[i]!]!, t.pts[t.idx[i + 1]!]!, t.pts[t.idx[i + 2]!]!]); return s; };

describe('the measuring boards (R23)', () => {
  it('a board of about the size asked for, the same every time, with every net joined and no rule broken', () => {
    const a = measureBoard(1000), b = measureBoard(1000);
    expect(a.prims.length).toBeGreaterThan(900);
    expect(a.prims.length).toBeLessThan(1100);
    const shape = (d: typeof a) => JSON.stringify(d.prims.map((p) => [p.kind, 'layer' in p ? p.layer : 0, 'at' in p ? p.at : 'a' in p ? [p.a, p.b] : 'outline' in p ? p.outline.length : 0]));
    expect(shape(a)).toBe(shape(b));
    expect(a.polygons.map((p) => a.nets[p.net]!.name).sort()).toEqual(['GND', 'VCC']);
    const kinds = new Set(a.prims.map((p) => p.kind));
    for (const k of ['pad', 'track', 'via', 'arc', 'text', 'region', 'body']) expect(kinds.has(k as never), k).toBe(true);
    expect(runDrc(a).violations.map((v) => v.message)).toEqual([]);
  });

  it('a larger size is more of the same cells', () => {
    const small = measureBoard(1000), large = measureBoard(3000);
    expect(large.prims.length / small.prims.length).toBeGreaterThan(2.5);
    expect(large.prims.length / small.prims.length).toBeLessThan(3.5);
    expect(large.components.length % 9).toBe(0);
  });
});

describe('a build slower than the one before (R23)', () => {
  const ms = (v: number): Record<Step, number> => Object.fromEntries(STEPS.map(([k]) => [k, v])) as Record<Step, number>;
  const build = (name: string, pace: number, drc: number): BuildSpeed => ({ build: name, date: '2026-11-30', machine: { cpu: 'A processor', cores: 2, node: 'v22', pace },
    boards: [{ size: 10000, objects: 10000, components: 800, nets: 700, bytes: 1, violations: 0, ms: { ...ms(100), drc } }] });
  it('is told by the step and the board, by half as much again and 100 ms at least', () => {
    expect(slower(build('1', 50, 800), build('2', 50, 1300))).toEqual([{ size: 10000, step: 'drc', before: 800, now: 1300 }]);
    expect(slower(build('1', 50, 800), build('2', 50, 1100))).toEqual([]);
    expect(slower(build('1', 50, 100), build('2', 50, 190))).toEqual([]);
  });
  it('a board without numbers on either side is passed over', () => {
    const none = build('2', 50, 9000);
    none.boards[0]!.failed = 'not done in 20 minutes';
    expect(slower(build('1', 50, 800), none)).toEqual([]);
    expect(slower(none, build('3', 50, 800))).toEqual([]);
  });
  it('is not told across machines: another processor, or the same one at another pace', () => {
    const other = build('2', 80, 4000);
    expect(comparable(build('1', 50, 800).machine, other.machine)).toBe(false);
    expect(slower(build('1', 50, 800), other)).toEqual([]);
    expect(comparable(build('1', 50, 800).machine, build('2', 55, 800).machine)).toBe(true);
  });
});

describe('a polygon of many holes (R23, 26.216)', () => {
  // A sheet with a grid of square holes: 30 x 30, each 4 across at a pitch of 10, in units of 1,000 (and off the origin, as a board is)
  const O = 60_000_000, U = 1000;
  const sheet = (n: number) => {
    const w = n * 10 * U;
    const outline: Vec2[] = [{ x: O, y: O }, { x: O + w, y: O }, { x: O + w, y: O + w }, { x: O, y: O + w }];
    const holes: Vec2[][] = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const x = O + (i * 10 + 3) * U, y = O + (j * 10 + 3) * U; holes.push([{ x, y }, { x: x + 4 * U, y }, { x: x + 4 * U, y: y + 4 * U }, { x, y: y + 4 * U }]); }
    return { outline, holes, copper: w * w - n * n * 16 * U * U };
  };
  it('is triangulated in pieces that cover it exactly: the sheet less its holes, no more and no less', () => {
    const s = sheet(30);
    expect(s.holes.length).toBeGreaterThan(MANY_HOLES);
    const t = triangulateWithHoles(s.outline, s.holes);
    expect(t.idx.length % 3).toBe(0);
    expect(Math.max(...t.idx)).toBeLessThan(t.pts.length);
    expect(triArea(t) / s.copper).toBeCloseTo(1, 9);
    // (no triangle lies over a hole: the middle of each is in the copper)
    for (let i = 0; i < t.idx.length; i += 3) {
      const [a, b, c] = [t.pts[t.idx[i]!]!, t.pts[t.idx[i + 1]!]!, t.pts[t.idx[i + 2]!]!];
      const mx = ((a.x + b.x + c.x) / 3 - O) / U, my = ((a.y + b.y + c.y) / 3 - O) / U;
      const inHole = mx % 10 > 3.01 && mx % 10 < 6.99 && my % 10 > 3.01 && my % 10 < 6.99;
      expect(inHole, `${mx}, ${my}`).toBe(false);
    }
  });
  it('takes a time that grows with the polygon, not with its square', () => {
    const time = (n: number) => { const s = sheet(n); const t0 = performance.now(); triangulateWithHoles(s.outline, s.holes); return performance.now() - t0; };
    time(10);
    const small = Math.max(1, time(30)), large = time(90);   // nine times the holes
    expect(large / small).toBeLessThan(40);                    // (ear clipping alone: about eighty times)
  });
  it('a polygon of few holes is triangulated as before, on its own corners', () => {
    const s = sheet(3);
    const t = triangulateWithHoles(s.outline, s.holes);
    expect(t.pts).toHaveLength(4 + 9 * 4);
    expect(triArea(t) / s.copper).toBeCloseTo(1, 9);
  });
});

describe('the design rule check beside a pour of many holes (R23, 26.216)', () => {
  it('measures from the smaller polygon, told by all its corners: a pad against a pour whose outline is four corners', () => {
    // The pour: a square of four corners with 400 holes; the pad: a square in one of the holes, 0.5 from its edge
    const U = 1000, n = 20;
    const pour = { t: 'poly' as const, pts: [{ x: 0, y: 0 }, { x: n * 10 * U, y: 0 }, { x: n * 10 * U, y: n * 10 * U }, { x: 0, y: n * 10 * U }], holes: [] as Vec2[][] };
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const x = (i * 10 + 3) * U, y = (j * 10 + 3) * U; pour.holes.push([{ x, y }, { x: x + 4 * U, y }, { x: x + 4 * U, y: y + 4 * U }, { x, y: y + 4 * U }]); }
    const pad = (cx: number, cy: number, half: number) => ({ t: 'poly' as const, pts: [{ x: cx - half, y: cy - half }, { x: cx + half, y: cy - half }, { x: cx + half, y: cy + half }, { x: cx - half, y: cy + half }], holes: [] as Vec2[][] });
    expect(distance(pad(55 * U, 55 * U, 1.5 * U), pour)).toBeCloseTo(0.5 * U, 6);
    expect(distance(pour, pad(55 * U, 55 * U, 1.5 * U))).toBeCloseTo(0.5 * U, 6);
    expect(distance(pad(55 * U, 55 * U, 2.5 * U), pour)).toBe(0);
    // Every pad of the sheet against the pour: a time that does not grow with the pour for each pad
    const t0 = performance.now();
    let least = Infinity;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) least = Math.min(least, distance(pad((i * 10 + 5) * U, (j * 10 + 5) * U, 1.5 * U), pour));
    expect(least).toBeCloseTo(0.5 * U, 6);
    expect(performance.now() - t0).toBeLessThan(400);
  });
});

describe('a pour wider than the clipping library\'s plain numbers (R23, 26.216)', () => {
  it('is worked out coarser and comes out the same copper: the demo board poured from an outline 8 inches across and from one 24 across', () => {
    const pourOf = (inches: number) => {
      const doc = readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc');
      doc.prims = doc.prims.filter((p) => !inPour(p));
      const poly = doc.polygons[0]!;
      const xs = doc.board.outline.map((p) => p.x), ys = doc.board.outline.map((p) => p.y);
      const cx = Math.round((Math.min(...xs) + Math.max(...xs)) / 2), cy = Math.round((Math.min(...ys) + Math.max(...ys)) / 2), h = inches * 5_000_000;
      // (the pour is the board's whole bottom side either way: an outline past the board is cut to the board's shape)
      const outline = [{ x: cx - h, y: cy - h }, { x: cx + h, y: cy - h }, { x: cx + h, y: cy + h }, { x: cx - h, y: cy + h }];
      return computePour(doc, { ...poly, outline, vertices: outline.map((p) => ({ p })) });
    };
    const copper = (r: ReturnType<typeof computePour>) => r.regions.reduce((s, x) => s + area(x.outline) - x.holes.reduce((a, o) => a + area(o), 0), 0);
    const near = pourOf(8), far = pourOf(24);
    expect(far.regions.length).toBe(near.regions.length);
    expect(far.regions.map((r) => r.holes.length)).toEqual(near.regions.map((r) => r.holes.length));
    expect(copper(far) / copper(near)).toBeCloseTo(1, 5);
    // (coarser by four units, and no further off than that)
    const bound = (r: ReturnType<typeof computePour>) => { const o = r.regions.flatMap((x) => x.outline); return [Math.min(...o.map((p) => p.x)), Math.max(...o.map((p) => p.x)), Math.min(...o.map((p) => p.y)), Math.max(...o.map((p) => p.y))]; };
    bound(far).forEach((v, i) => expect(Math.abs(v - bound(near)[i]!)).toBeLessThanOrEqual(8));
  });
});
