/**
 * 26.217, R23: the SPICE simulator measured against ngspice (tests/tools/measure/simRun.ts, by
 * npm run measure). Here: the arithmetic of the comparison, the measuring circuits as netlists the
 * simulator takes whole, and the faults the measuring found, each pinned to the value ngspice 45.2
 * gives for it (run at RELTOL 1e-6):
 *
 *  - an operating point's devices were as the iteration before the last left them, so a transistor
 *    amplifier's gain in an AC analysis could be 3 per cent off;
 *  - a transistor's forward charge was not followed along its base-collector voltage in AC;
 *  - a transistor's substrate at ground, the usual place for it, was taken as no substrate;
 *  - away from the model's temperature only the saturation currents and the thermal voltage moved:
 *    a MOSFET's transconductance and threshold, a transistor's gains and leakage currents, and
 *    every junction's potential and capacitance stayed where they were at 27 degrees;
 *  - a MOSFET model of another level than 1 was computed as level 1 with nothing said.
 */
import { describe, expect, it } from 'vitest';
import { readNetlist } from '../src/sim/netlist';
import { Simulator, type Plot } from '../src/sim/engine';
import { SIM_CIRCUITS, netlistOf } from './tools/measure/simCircuits';
import { LIMITS, band, compareAc, compareDc, compareOp, compareOsc, compareTran, interp, oscillation, signalNodes, type Wave } from './tools/measure/simCompare';

const run = (name: string, card: string): { plot: Plot; sim: Simulator } => {
  const c = SIM_CIRCUITS.find((x) => x.name.startsWith(name))!;
  const ckt = readNetlist(netlistOf(c, { card, signals: [] }), { title: true });
  expect(ckt.errors).toEqual([]);
  const sim = new Simulator(ckt);
  return { plot: sim.run()[0]!, sim };
};
const at = (p: Plot, node: string) => p.vectors.find((v) => v.name === node)!.re[0] as number;
const gain = (p: Plot, node: string, f: number): [number, number] => {
  const i = p.x!.values.findIndex((v) => v >= f * 0.999), v = p.vectors.find((x) => x.name === node)!;
  return [Math.hypot(v.re[i]!, v.im![i]!), (Math.atan2(v.im![i]!, v.re[i]!) * 180) / Math.PI];
};
/** Within a part in a hundred thousand. */
const near = (got: number, ref: number) => expect(Math.abs(got - ref) / Math.abs(ref), `${got} against ${ref}`).toBeLessThan(1e-5);

describe('two simulators\' answers set side by side (R23)', () => {
  const sine = (n: number, f: number, amp = 1, t1 = 1): Wave => { const x = Array.from({ length: n }, (_, i) => (i * t1) / (n - 1)); return { x, re: x.map((t) => amp * Math.sin(2 * Math.PI * f * t)) }; };

  it('reads a wave between its points, and what it does over a stretch of time', () => {
    expect(interp([0, 1, 2], [0, 10, 0], 0.5)).toBe(5);
    expect([interp([0, 1], [3, 4], -1), interp([0, 1], [3, 4], 9)]).toEqual([3, 4]);
    expect(band([0, 1, 2, 3], [0, 10, 0, 4], 0.5, 2.5)).toEqual([0, 10]);
    const [lo, hi] = band([0, 1, 2, 3], [0, 10, 0, 4], 1.2, 1.4);
    expect([lo, hi].map((v) => Math.round(v * 1e9) / 1e9)).toEqual([6, 8]);
  });

  it('an operating point is held to a part of its value, and a value near nothing to a part of a millivolt or a microampere', () => {
    expect(compareOp('c', '.op', 'v(a)', 5.0004, 5).ok).toBe(true);
    expect(compareOp('c', '.op', 'v(a)', 5.001, 5).ok).toBe(false);
    expect(compareOp('c', '.op', 'v(a)', 5.001, 5).measures[0]).toMatchObject({ worst: 0.02, unit: '%', limit: LIMITS.op });
    expect(compareOp('c', '.op', 'v(a)', 1e-8, 0).ok).toBe(true);
    expect(compareOp('c', '.op', 'i(v1)', 2e-9, 1e-9).ok).toBe(false);
  });

  it('a sweep is taken point by point, and says where it is furthest out', () => {
    const ref: Wave = { x: [0, 1, 2, 3], re: [0, 1, 4, 9] }, got: Wave = { x: [0, 1, 2, 3], re: [0, 1, 4.09, 9] };
    const s = compareDc('c', '.dc', 'v(a)', got, ref);
    expect([s.ok, s.points, s.measures[0]!.worst, s.measures[0]!.at]).toEqual([false, 4, 1, 2]);
    expect(compareDc('c', '.dc', 'v(a)', ref, ref).ok).toBe(true);
  });

  it('an AC answer is held in decibels and degrees, a phase a whole turn away being the same phase', () => {
    const ref: Wave = { x: [10, 100, 1000], re: [1, 0, -1], im: [0, -1, 0] };
    const s = compareAc('c', '.ac', 'v(a)', { x: ref.x, re: [1.01, 0, -1], im: [0, -1, 0] }, ref);
    expect(s.measures.map((m) => [m.what, m.unit])).toEqual([['gain', 'dB'], ['phase', '°']]);
    expect(s.measures[0]!.worst).toBeCloseTo(0.0864, 3);
    expect(s.ok).toBe(false);
    // 179.99 degrees against -179.99: 0.02 degrees apart
    const r = (d: number) => [Math.cos((d * Math.PI) / 180), Math.sin((d * Math.PI) / 180)] as const;
    const t = compareAc('c', '.ac', 'v(a)', { x: [10], re: [r(179.99)[0]], im: [r(179.99)[1]] }, { x: [10], re: [r(-179.99)[0]], im: [r(-179.99)[1]] });
    expect(t.measures[1]!.worst).toBeCloseTo(0.02, 5);
    expect(t.ok).toBe(true);
  });

  it('a transient is read at the reference\'s time points; an edge a moment early is no difference, a level that is off is one', () => {
    const edge = (t0: number): Wave => ({ x: [0, t0, t0 + 1e-9, 1e-3], re: [0, 0, 5, 5] });
    expect(compareTran('c', '.tran', 'v(a)', edge(100e-6 + 2e-9), edge(100e-6), 1e-6).ok).toBe(true);
    expect(compareTran('c', '.tran', 'v(a)', edge(150e-6), edge(100e-6), 1e-6).ok).toBe(false);
    const off: Wave = { x: [0, 1e-3], re: [0.2, 5.2] }, flat: Wave = { x: [0, 1e-3], re: [0, 5] };
    expect(compareTran('c', '.tran', 'v(a)', off, flat, 1e-6).measures[0]!.worst).toBeCloseTo(4, 1);
  });

  it('an oscillator is held by its frequency and its swing, whatever its phase', () => {
    const o = oscillation(sine(4001, 50, 2), 0.2);
    expect(o.freq).toBeCloseTo(50, 3);
    expect(o.swing).toBeCloseTo(4, 2);
    const late: Wave = { x: sine(4001, 50).x, re: sine(4001, 50).x.map((t) => Math.sin(2 * Math.PI * 50 * t + 1)) };
    expect(compareOsc('c', '.tran', 'v(a)', late, sine(4001, 50), 0.2).ok).toBe(true);
    expect(compareOsc('c', '.tran', 'v(a)', sine(4001, 51), sine(4001, 50), 0.2).ok).toBe(false);
    // (a reference that does not oscillate is nothing to compare with)
    expect(compareOsc('c', '.tran', 'v(a)', sine(4001, 50), { x: [0, 1], re: [1, 1] }, 0.2).ok).toBe(false);
  });

  it('knows a signal\'s two ends', () => {
    expect([signalNodes('v(out)'), signalNodes('V(p,n)'), signalNodes('i(V1)')]).toEqual([{ plus: 'out', minus: undefined }, { plus: 'p', minus: 'n' }, { current: 'v1' }]);
  });
});

describe('the measuring circuits (R23)', () => {
  it('are netlists the simulator takes whole, every one, with every signal asked for among its answers', () => {
    expect(new Set(SIM_CIRCUITS.map((c) => c.name)).size).toBe(SIM_CIRCUITS.length);
    for (const c of SIM_CIRCUITS) for (const r of c.runs) {
      const ckt = readNetlist(netlistOf(c, r), { title: true });
      expect(ckt.errors, `${c.name} ${r.card}`).toEqual([]);
      expect(ckt.analyses, `${c.name} ${r.card}`).toHaveLength(1);
      const nodes = new Set(ckt.elements.flatMap((e) => e.nodes.map((n) => n.toLowerCase()))), names = new Set(ckt.elements.map((e) => e.name.toLowerCase()));
      for (const s of r.signals) { const n = signalNodes(s); for (const x of [n.plus, n.minus]) if (x) expect(nodes.has(x), `${c.name}: ${s}`).toBe(true); if (n.current) expect(names.has(n.current), `${c.name}: ${s}`).toBe(true); }
    }
  });
  it('between them hold every kind of part the simulator takes', () => {
    const kinds = new Set(SIM_CIRCUITS.flatMap((c) => readNetlist(netlistOf(c, c.runs[0]!), { title: true }).elements.map((e) => e.kind)));
    // (W, the current-controlled switch, is the one kind not among them: it is S with another control)
    expect([...kinds].sort().join('')).toBe('BCDEFGHIJKLMQRSV');
  });
});

describe('the simulator\'s faults the measuring found, each against ngspice\'s value (26.217)', () => {
  it('an operating point\'s devices are read at the solution: a transistor\'s current, and an amplifier\'s gain in AC', () => {
    const op = run('Common-emitter', '.op').plot;
    near(at(op, 'c'), 5.510760208358846);
    near(at(op, 'VCC#branch'), -0.0015923765867508271);
    // The collector current the transistor itself reports is the one through its collector resistor (it was 3 per cent more)
    near(at(op, 'Q1[ic]'), (12 - at(op, 'c')) / 4700);
    const ac = run('Common-emitter', '.ac dec 20 10 10meg').plot;
    near(gain(ac, 'out', 25118)[0], 156.06429442253446);
  });

  it('a transistor\'s forward charge follows its base-collector voltage: the gain at 10 MHz', () => {
    const [mag, deg] = gain(run('Common-emitter', '.ac dec 20 10 10meg').plot, 'out', 1e7);
    near(mag, 81.82082380619416);
    near(deg, 119.89328005798055);
  });

  it('a transistor\'s substrate at ground is a substrate: its capacitance loads the collector', () => {
    const ac = run('Transistor, the fuller', '.ac dec 20 100 1g').plot;
    near(gain(ac, 'c2', 1e5)[0], 137.02603192993894);
    near(gain(ac, 'c2', 1e9)[0], 0.23958266923516428);
    // ...and where no fourth node is given, the substrate is ground as well
    const three = (n: string, cjs = '5p') => new Simulator(readNetlist(`* t\nV1 in 0 DC 0 AC 1\nVCC vcc 0 DC 5\nR1 vcc c 1k\nI1 0 b DC 20u\nRB b 0 1meg\nC1 in b 1u\nQ1 c b 0 ${n} QS\n.model QS NPN (BF=100 CJS=${cjs})\n.ac dec 5 1meg 1g\n.end\n`, { title: true })).run()[0]!;
    expect(gain(three(''), 'c', 1e9)[0]).toBeCloseTo(gain(three('0'), 'c', 1e9)[0], 9);
    // (5 pF against 1 kilohm is a corner at 32 MHz: at 1 GHz the gain is a thirtieth of what it is without)
    expect(gain(three(''), 'c', 1e9)[0]).toBeLessThan(gain(three('', '0'), 'c', 1e9)[0] / 20);
  });

  it('at 85 degrees every device follows SPICE\'s temperature laws: currents, and the junctions\' capacitances', () => {
    const op = run('At 85', '.op').plot;
    const ref: Record<string, number> = { d: 0.45209048256576173, c: 0.840720401116955, m: 0.4946272279932034, n: 2.1480632644311357, js: 1.7053063296438637, c2: 0.24544101352298528, b2: 0.5891569462373323 };
    for (const [node, v] of Object.entries(ref)) near(at(op, node), v);
    const ac = run('At 85', '.ac dec 10 1k 1g').plot;
    const refAc: Record<string, [number, number]> = { d: [0.0028595169375140897, -75.9041460106762], c: [0.07188364048391066, -19.287755846983806], m: [0.16570771696350856, -2.6062025266045854], n: [5.657664272309939, -5.824879075880475], js: [0.002600311969132555, -32.98854074382029], c2: [0.05452897969361706, -22.862898004915614] };
    for (const [node, [mag, deg]] of Object.entries(refAc)) { const g = gain(ac, node, 1e8); near(g[0], mag); near(g[1], deg); }
  });

  it('at the model\'s own temperature nothing is moved', () => {
    // The same circuit at 27 degrees, with and without TEMP said: to the last digit
    const c = SIM_CIRCUITS.find((x) => x.name.startsWith('At 85'))!;
    const of = (netlist: string) => new Simulator(readNetlist(`* t\n${netlist}\n.op\n.end\n`, { title: true })).run()[0]!;
    const a = of(c.netlist.replace('.options temp=85', '.options temp=27')), b = of(c.netlist.replace('.options temp=85\n', ''));
    for (const n of ['d', 'c', 'm', 'n', 'js', 'c2']) expect(at(a, n)).toBe(at(b, n));
    // ...and a hotter MOSFET carries less current, not more
    expect(at(run('At 85', '.op').plot, 'm')).toBeGreaterThan(at(a, 'm'));
  });

  it('a MOSFET model of another level is said to be taken as level 1', () => {
    const sim = (level: string) => { const s = new Simulator(readNetlist(`* t\nVDD d 0 DC 3\nVG g 0 DC 2\nM1 d g 0 0 MX W=10u L=1u\n.model MX NMOS (${level} VTO=0.7 KP=100u)\n.op\n.end\n`, { title: true })); s.run(); return s.messages.filter((m) => m.level === 'warn').map((m) => m.text); };
    expect(sim('LEVEL=1')).toEqual([]);
    expect(sim('')).toEqual([]);
    expect(sim('LEVEL=3')).toHaveLength(1);
    expect(sim('LEVEL=3')[0]).toMatch(/model MX is a MOSFET model of level 3: this simulator has level 1/);
    expect(sim('LEVEL=54')[0]).toMatch(/level 54/);
  });
});
