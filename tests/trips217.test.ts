/**
 * 26.217, R23: round trips scored (tests/tools/measure/trips.ts, by npm run measure), and the page
 * the measurements are read from (tests/tools/measure/page.ts). The scoring is tried on lists made
 * by hand and on the demo project; the page on numbers made by hand; and what is kept in
 * docs/measurements is held to be what the command wrote: whole trips, a simulator within its
 * limits, and a page that is the kept numbers and nothing else.
 */
import { describe, expect, it } from 'vitest';
import { load, save } from '../src/formats/registry';
import { demoFiles } from '../src/formats/synthetic/demo';
import type { PcbDocument } from '../src/model/pcb';
import type { SchDocument } from '../src/model/sch';
import { boardBags, compare, score, sheetBags, type Bag } from './tools/measure/trips';
import { page, simRuns, simWorst, small, time, type SimKept, type TripsKept } from './tools/measure/page';
import { LIMITS } from './tools/measure/simCompare';
import type { BuildSpeed } from './tools/measure/speed';
import speedKept from '../docs/measurements/speed.json';
import tripsKept from '../docs/measurements/trips.json';
import simKept from '../docs/measurements/sim.json';
import readme from '../docs/measurements/README.md?raw';

const b = (kind: string, key: string, detail: string): Bag => ({ kind, key, detail });

describe('two lists of objects set side by side (R23)', () => {
  it('counts the same, the changed, the lost and the added, kind by kind', () => {
    const before = [b('Tracks', 'GND', 'TOP 1,1 2,1 w0.2'), b('Tracks', 'GND', 'TOP 2,1 3,1 w0.2'), b('Vias', 'GND', '2,1 d0.6'), b('Texts', 'R1', 'R1 5,5')];
    const after = [b('Tracks', 'GND', 'TOP 2,1 3,1 w0.2'), b('Tracks', 'GND', 'TOP 1,1 2,1 w0.25'), b('Texts', 'R1', 'R1 5,5'), b('Texts', 'R2', 'R2 9,9')];
    const rows = compare(before, after);
    expect(rows.map((r) => [r.kind, r.before, r.after, r.same, r.changed, r.lost, r.added])).toEqual([['Tracks', 2, 2, 1, 1, 0, 0], ['Vias', 1, 0, 0, 0, 1, 0], ['Texts', 1, 2, 1, 0, 0, 1]]);
    expect(score(rows)).toEqual({ before: 4, same: 2, changed: 1, lost: 1, added: 1 });
    expect(rows[0]!.examples[0]).toMatch(/^changed: GND: TOP 1,1 2,1 w0\.2 -> TOP 1,1 2,1 w0\.25$/);
  });

  it('a length a micrometre off is the same, three are not; two alike are each counted once', () => {
    expect(score(compare([b('Pads', 'U1-1', '10.000,5.000')], [b('Pads', 'U1-1', '10.001,5.000')])).same).toBe(1);
    expect(score(compare([b('Pads', 'U1-1', '10.000,5.000')], [b('Pads', 'U1-1', '10.003,5.000')])).changed).toBe(1);
    const twin = [b('Tracks', 'A', 'x'), b('Tracks', 'A', 'x')];
    expect(score(compare(twin, [twin[0]!]))).toEqual({ before: 2, same: 1, changed: 0, lost: 1, added: 0 });
  });
});

describe('the demo project through its own files (R23)', () => {
  const files = demoFiles().filter((f) => /\.(SchDoc|PcbDoc)$/i.test(f.name));
  const anew = (bytes: Uint8Array, name: string) => {
    const doc = load(bytes, name) as SchDocument | PcbDocument;
    if (doc.kind === 'PcbDoc') for (const k of doc.streams.keys()) doc.dirty.add(k);
    return { doc, bytes: save(doc) };
  };
  const bags = (d: SchDocument | PcbDocument) => (d.kind === 'PcbDoc' ? boardBags(d) : sheetBags(d as SchDocument));

  it('every object comes back the same, and a file written twice is the same file', () => {
    expect(files.map((f) => f.name).sort()).toEqual(['Child.SchDoc', 'Demo.PcbDoc', 'Demo.SchDoc', 'Symbols.SchDoc']);
    let objects = 0;
    for (const f of files) {
      const first = anew(f.bytes, f.name), second = anew(first.bytes, f.name);
      const s = score(compare(bags(first.doc), bags(second.doc)));
      expect([f.name, s.changed, s.lost, s.added]).toEqual([f.name, 0, 0, 0]);
      expect(s.same).toBe(s.before);
      expect(Array.from(second.bytes)).toEqual(Array.from(first.bytes));
      objects += s.before;
    }
    expect(objects).toBeGreaterThan(150);
  });

  it('what is taken away or moved is told as lost or changed', () => {
    const f = files.find((x) => x.name === 'Demo.PcbDoc')!;
    const a = load(f.bytes, f.name) as PcbDocument, c = load(f.bytes, f.name) as PcbDocument;
    const track = c.prims.findIndex((p) => p.kind === 'track');
    c.prims.splice(track, 1);
    c.components[0]!.at = { x: c.components[0]!.at.x + 393_701, y: c.components[0]!.at.y };
    const rows = compare(boardBags(a), boardBags(c));
    expect(rows.find((r) => r.kind === 'Tracks')).toMatchObject({ lost: 1, changed: 0, added: 0 });
    expect(rows.find((r) => r.kind === 'Components')).toMatchObject({ changed: 1, lost: 0 });
  });
});

describe('the measurements\' page (R23)', () => {
  const speed: BuildSpeed[] = [{ build: '26.300', date: '2026-12-01', machine: { cpu: 'Test CPU', cores: 2, node: 'v22', pace: 50 }, boards: [{ size: 1000, objects: 946, components: 72, nets: 66, bytes: 100_000, violations: 0, heap: 12, ms: { save: 5, open: 50, redraw: 2.5, drc: 120, pours: 30, model3d: 9, gerber: 12_345 } }] }];
  const trips: TripsKept = { build: '26.300', date: '2026-12-01', designs: [{ name: 'Demo', what: 'the demo project' }], trips: [
    { design: 'Demo', trip: 'Its own files, read and written anew', rows: [{ kind: 'Tracks', before: 17, after: 17, same: 17, changed: 0, lost: 0, added: 0, examples: [] }], notes: ['3 of 3 files the same'] },
    { design: 'Demo', trip: 'KiCad\'s files, read and written back', rows: [{ kind: 'Board: via', before: 3, after: 2, same: 2, changed: 0, lost: 1, added: 0, examples: ['lost via 1,2'] }], notes: [] }] };
  const sim = (worst: number): SimKept => ({ build: '26.300', date: '2026-12-01', reference: 'ngspice-45.2', referenceOptions: '.options reltol=1e-6', limits: LIMITS, circuits: [{ name: 'RC', what: 'One resistor and one capacitor', parts: 'R C V' }], failed: [],
    scores: [{ circuit: 'RC', card: '.ac dec 20 10 1meg', signal: 'v(out)', kind: 'ac', points: 101, measures: [{ what: 'gain', worst, unit: 'dB', limit: LIMITS.acDb }, { what: 'phase', worst: 0.00002, unit: '°', limit: LIMITS.acDeg }], ok: worst <= LIMITS.acDb },
      { circuit: 'RC', card: '.ac dec 20 10 1meg', signal: 'v(in)', kind: 'ac', points: 101, measures: [{ what: 'gain', worst: 0, unit: 'dB', limit: LIMITS.acDb }, { what: 'phase', worst: 0, unit: '°', limit: LIMITS.acDeg }], ok: true }] });

  it('prints a time and a difference as they are read', () => {
    expect([time(2.5), time(120), time(12_345)]).toEqual(['2.5 ms', '120 ms', '12.3 s']);
    expect([small(0), small(3.2e-7), small(0.0000523), small(0.00236), small(0.127), small(Infinity)]).toEqual(['under 0.000001', 'under 0.000001', '0.0000523', '0.0024', '0.13', 'no answer']);
  });

  it('is the three measurements, each with how it is made, what is not measured, and its numbers', () => {
    const text = page({ speed, trips, sim: sim(0.00001), memoryGb: 4, limitMinutes: 20 });
    expect(text.match(/^## .*/gm)).toEqual(['## Speed', '## Round trips', '## The simulator, against ngspice']);
    expect(text.match(/^### What is not measured$/gm)).toHaveLength(3);
    expect(text).toContain('| 26.300 | 946 | 12 MB | 5.0 ms | 50.0 ms | 2.5 ms | 120 ms | 30.0 ms | 9.0 ms | 12.3 s |');
    expect(text).toContain('| Demo | 17 | 17 | 0 | 0 | 0 | 3 of 3 files the same |');
    // What a trip loses is said under its table
    expect(text).toContain('- Demo, Board: via: 0 changed, 1 lost, 0 added (lost via 1,2)');
    expect(text).toContain('1 analyses of 1 circuits, 2 signals, 202 points compared: every one within its limit.');
    expect(text).toContain('| RC | `.ac dec 20 10 1meg` | 2 | 202 | gain 0.00001 dB, phase 0.00002 degrees | within |');
    expect(text).toContain(`| AC, gain | 0.00001 dB | RC | ${LIMITS.acDb} dB |`);
    expect(text).not.toMatch(/[–—]/);
  });

  it('says so when the simulator is outside a limit', () => {
    const s = sim(0.5);
    expect(simRuns(s)[0]).toMatchObject({ ok: false, signals: 2 });
    expect(simWorst(s)[0]).toMatchObject({ what: 'AC, gain', worst: 0.5 });
    const text = page({ speed, sim: s, memoryGb: 4, limitMinutes: 20 });
    expect(text).toContain('0 within their limits, 1 outside');
    expect(text).toContain('| **outside** |');
    expect(text).not.toContain('## Round trips');
  });
});

describe('what is kept in docs/measurements (R23)', () => {
  const trips = tripsKept as unknown as TripsKept, sim = simKept as unknown as SimKept, speed = (speedKept as unknown as { builds: BuildSpeed[] }).builds;

  it('every round trip is whole: nothing changed, lost or added', () => {
    expect(trips.designs.map((d) => d.name)).toEqual(['Demo', 'Showcase', 'Measuring board']);
    expect(trips.trips).toHaveLength(6);
    for (const t of trips.trips) {
      const s = score(t.rows);
      expect([t.design, t.trip, s.changed, s.lost, s.added]).toEqual([t.design, t.trip, 0, 0, 0]);
      expect(s.before).toBeGreaterThan(100);
    }
  });

  it('the simulator is within every limit, on every circuit, with the reference run tighter than it comes', () => {
    expect(sim.reference).toMatch(/^ngspice-\d+/);
    expect(sim.referenceOptions).toContain('reltol=1e-6');
    expect(sim.limits).toEqual(LIMITS);
    expect(sim.failed).toEqual([]);
    expect(sim.circuits.length).toBeGreaterThanOrEqual(20);
    expect(sim.scores.length).toBeGreaterThanOrEqual(90);
    for (const s of sim.scores) expect([s.circuit, s.card, s.signal, s.ok]).toEqual([s.circuit, s.card, s.signal, true]);
    // (every circuit has an answer in every analysis it is run in)
    expect(new Set(sim.scores.map((s) => s.circuit)).size).toBe(sim.circuits.length);
  });

  it('the page is the kept numbers, as the command writes it', () => {
    expect(readme).toBe(page({ speed, trips, sim, memoryGb: 4, limitMinutes: 20 }));
  });
});
