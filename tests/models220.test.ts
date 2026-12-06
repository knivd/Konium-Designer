/**
 * 26.220: makers' models taken as they come.
 *
 *  - A VDMOS model (the power MOSFET model LTspice and ngspice share) is computed as one: until
 *    now it was taken as a level 1 MOSFET with nothing said, its capacitances and body diode not
 *    computed, and a P-channel one (the bare word pchan) taken as N-channel. The numbers here are
 *    the model's own equations by hand; the same model is set beside ngspice by npm run measure
 *    (tests/tools/measure/simCircuits.ts, "Power MOSFET (VDMOS)").
 *  - POLY sources (E, G, F, H with POLY(n)) were refused; they are worked as a polynomial.
 *  - A part can name a model inside a library file of many (a maker's .lib): that model alone is
 *    taken out of the file, with what it calls.
 */
import { describe, expect, it } from 'vitest';
import { readNetlist } from '../src/sim/netlist';
import { Simulator, type Plot } from '../src/sim/engine';
import { definedIn, extractModel, isLibraryFile } from '../src/sim/modelFile';
import { engineering } from '../src/sim/num';
import { SchBuilder } from '../src/formats/synthetic/schBuilder';
import { SIM_PARTS_LIB, simPartSymbols } from '../src/formats/synthetic/simLib';
import { partRecords } from '../src/model/schPlace';
import { SR } from '../src/model/sch';
import { cfbPut, newEntry, writeCfb } from '../src/formats/cfb/cfb';
import { binToBytes } from '../src/formats/text';
import { readSchDoc } from '../src/formats/altium/schdoc';
import { compileProject } from '../src/model/compile';
import { projectNetlist } from '../src/sim/adNetlist';
import { defaultSettings } from '../src/sim/settings';
import { SIM_CIRCUITS } from './tools/measure/simCircuits';

const run = (text: string): { plot: Plot; sim: Simulator } => {
  const ckt = readNetlist(`* test\n${text}\n.end\n`, { title: true });
  expect(ckt.errors).toEqual([]);
  const sim = new Simulator(ckt);
  return { plot: sim.run()[0]!, sim };
};
const vec = (p: Plot, name: string) => { const v = p.vectors.find((x) => x.name.toLowerCase() === name); expect(v, `${name} among ${p.vectors.map((x) => x.name).join(' ')}`).toBeTruthy(); return v!; };
const at = (p: Plot, name: string, i = 0) => vec(p, name).re[i] as number;
/** The current out of a source's positive terminal (SPICE gives the current into it). */
const drawn = (p: Plot, source: string, i = 0) => -at(p, `${source}#branch`, i);
const near = (got: number, want: number, part = 1e-6) => expect(Math.abs(got - want), `${got} against ${want}`).toBeLessThan(part * Math.max(Math.abs(want), 1e-12));

describe('a VDMOS model is computed as one (26.220)', () => {
  const N = (extra = '') => `.model PW VDMOS (VTO=2.8 KP=18 ${extra})`;
  const knee = (vgst: number, slope = 0.1) => slope * Math.log1p(Math.exp(vgst / slope));

  it('has three nodes, no width or length, and a soft knee at its threshold', () => {
    const { plot } = run(`VG g 0 DC 6\nVDS d 0 DC 10\nM1 d g 0 PW\n${N()}\n.dc VG 2 6 0.4`);
    // Saturation: KP/2 times the gate drive squared, the drive softened by Ksubthres (0.1 V unless given)
    const drive = (vg: number) => 9 * knee(vg - 2.8) ** 2;
    near(drawn(plot, 'vds', 10), drive(6), 1e-5);
    // At the threshold itself the current is not nought, and below it it dies away
    near(drawn(plot, 'vds', 2), drive(2.8), 1e-5);
    expect(drawn(plot, 'vds', 2)).toBeGreaterThan(0.04);
    // (to a part in a hundred: the simulator's own leakage conductance is of that size beside so small a current)
    near(drawn(plot, 'vds', 0), drive(2), 1e-2);
    expect(drawn(plot, 'vds', 0)).toBeLessThan(1e-4);
  });

  it('takes the instance written with four nodes too, and a multiplier', () => {
    const three = run(`VG g 0 DC 5\nVDS d 0 DC 10\nM1 d g 0 PW\n${N()}\n.op`).plot;
    const four = run(`VG g 0 DC 5\nVDS d 0 DC 10\nM1 d g 0 0 PW\n${N()}\n.op`).plot;
    const twice = run(`VG g 0 DC 5\nVDS d 0 DC 10\nM1 d g 0 PW m=2\n${N()}\n.op`).plot;
    near(drawn(four, 'vds'), drawn(three, 'vds'));
    near(drawn(twice, 'vds'), 2 * drawn(three, 'vds'), 1e-5);
  });

  it('follows Lambda, Theta and Mtriode as the reference does', () => {
    // Saturation at a gate drive of 3.2 V and 10 V on the drain: KP/2·vgst²·(1 + λ·vds)/(1 + θ·vgst)
    const sat = run(`VG g 0 DC 6\nVDS d 0 DC 10\nM1 d g 0 PW\n${N('LAMBDA=0.02 THETA=0.08')}\n.op`).plot;
    near(drawn(sat, 'vds'), (9 * 3.2 ** 2 * 1.2) / (1 + 0.08 * 3.2), 1e-5);
    // Triode at 0.5 V on the drain: the drain voltage scaled by Mtriode
    const tri = run(`VG g 0 DC 6\nVDS d 0 DC 0.5\nM1 d g 0 PW\n${N('MTRIODE=1.6')}\n.op`).plot;
    near(drawn(tri, 'vds'), 18 * 0.8 * (3.2 - 0.4), 1e-5);
    // Conducting backwards, Lambda works on the drain voltage with its sign: the current is lowered, not raised
    const back = run(`VG g 0 DC 6\nVDS d 0 DC -0.5\nM1 d g 0 PW\n${N('LAMBDA=0.05 IS=1e-30')}\n.op`).plot;
    near(-drawn(back, 'vds'), 18 * 0.5 * (3.2 + 0.5 - 0.25) * (1 - 0.05 * 0.5), 1e-4);
  });

  it('is P-channel by the bare word pchan', () => {
    const { plot } = run('VG g 0 DC -6\nVDS d 0 DC -10\nM1 d g 0 PP\n.model PP VDMOS (pchan VTO=-2.8 KP=9)\n.op');
    near(-drawn(plot, 'vds'), 4.5 * 3.2 ** 2, 1e-5);
    // (the gate at nought: off)
    const off = run('VG g 0 DC 0\nVDS d 0 DC -10\nM1 d g 0 PP\n.model PP VDMOS (pchan VTO=-2.8 KP=9)\n.op').plot;
    expect(Math.abs(drawn(off, 'vds'))).toBeLessThan(1e-6);
  });

  it('carries its body diode between its own source and drain, with Rb, and a shunt resistance', () => {
    // The gate off and the drain 0.7 V below the source: the diode alone, IS·(exp(v/(N·vt)) − 1)
    const { plot, sim } = run(`VG g 0 DC 0\nVDS d 0 DC -0.7\nM1 d g 0 PW\n${N('IS=40p N=1.1 RD=5 RS=5')}\n.op`);
    const vt = 8.617333262e-5 * 300.15;
    near(-drawn(plot, 'vds'), 40e-12 * (Math.exp(0.7 / (1.1 * vt)) - 1), 2e-3);
    // (Rd and Rs are in the channel's way, not the diode's: with 5 Ω in each the diode's current is the same)
    expect(sim.messages.filter((m) => m.level === 'error')).toEqual([]);
    // Rb is in series with the diode: 1 A through 0.5 Ω costs half a volt more
    const rb = run(`VG g 0 DC 0\nI1 0 d DC -1\nM1 d g 0 PW\n${N('IS=40p N=1.1 RB=0.5')}\n.op`).plot, no = run(`VG g 0 DC 0\nI1 0 d DC -1\nM1 d g 0 PW\n${N('IS=40p N=1.1')}\n.op`).plot;
    near(at(no, 'd') - at(rb, 'd'), 0.5, 1e-3);
    // Rds from the drain to the source, the part off
    const shunt = run(`VG g 0 DC 0\nVDS d 0 DC 10\nM1 d g 0 PW\n${N('RDS=1meg')}\n.op`).plot;
    near(drawn(shunt, 'vds'), 1e-5, 1e-2);
  });

  it('has a gate-source capacitance, and a gate-drain capacitance that falls as the drain rises above the gate', () => {
    // The gate driven through 1 kΩ at a frequency well under its corner: the current into it is ω·C·v
    const cap = (vds: number) => {
      const { plot } = run(`VG in 0 DC 0 AC 1\nRG in g 1\nVDS d 0 DC ${vds}\nM1 d g 0 PW\n${N('CGS=900p CGDMAX=600p CGDMIN=40p A=0.6')}\n.ac lin 1 1k 1k`);
      const i = vec(plot, 'vg#branch');
      return Math.hypot(i.re[0] as number, i.im![0] as number) / (2 * Math.PI * 1e3);
    };
    const cgd = (vgd: number) => { const s = (600e-12 - 40e-12) / (1 + Math.PI / 2), y = 600e-12 - s; return (vgd > 0 ? s * Math.tanh(0.6 * vgd) : s * Math.atan(0.6 * vgd)) + y; };
    near(cap(0), 900e-12 + cgd(0), 1e-4);
    near(cap(20), 900e-12 + cgd(-20), 1e-4);
    expect(cap(20)).toBeLessThan(cap(0) - 250e-12);
    // Far above the gate the gate-drain capacitance nears Cgdmin
    expect(cgd(-200)).toBeLessThan(48e-12);
  });

  it('charges its gate through Rg: a plateau while the drain falls', () => {
    const edge = (caps: string) => {
      const { plot } = run(`VDD vdd 0 DC 24\nVP drv 0 DC 0 PULSE(0 10 0.2u 20n 20n 2u 5u)\nRG drv g 47\nM1 d g 0 PW\nRL vdd d 12\n${N(`RG=4 CGS=900p ${caps}`)}\n.tran 2n 1.5u`);
      const t = Array.from(plot.x!.values), g = Array.from(vec(plot, 'g').re as ArrayLike<number>), d = Array.from(vec(plot, 'd').re as ArrayLike<number>);
      const when = (y: number[], level: number, falling: boolean) => t[y.findIndex((v) => (falling ? v < level : v > level))]!;
      return { t, g, d, t0: when(d, 22, true), t1: when(d, 2, true), up: when(g, 5, false) - when(g, 3, false) };
    };
    const w = edge('CGDMAX=600p CGDMIN=40p A=0.6'), bare = edge('');
    // While the drain falls from 22 V to 2 V the gate stands near the voltage that carries the load (2 A: about 3.3 V)
    const during = w.g.filter((_, i) => w.t[i]! > w.t0 && w.t[i]! < w.t1);
    expect(during.length).toBeGreaterThan(3);
    expect(Math.max(...during) - Math.min(...during)).toBeLessThan(1.2);
    expect(Math.min(...during)).toBeGreaterThan(2.8);
    // so the gate takes longer from 3 V to 5 V than it would with no gate-drain capacitance, and the drain longer to fall
    expect(w.up).toBeGreaterThan(1.5 * bare.up);
    expect(w.t1 - w.t0).toBeGreaterThan(2 * (bare.t1 - bare.t0));
    // and the gate ends at the drive
    expect(w.g.at(-1)!).toBeGreaterThan(9.5);
  });

  it('says what it leaves out, and no longer calls the model a level 1 MOSFET', () => {
    const { sim } = run(`VG g 0 DC 5\nVDS d 0 DC 10\nM1 d g 0 PW\n${N('RQ=0.1 VQ=20')}\n.op`);
    expect(sim.messages.map((m) => m.text).join('\n')).toMatch(/PW is a VDMOS model with quasi-saturation \(Rq, Vq\): that part of it is not computed/);
    expect(run(`VG g 0 DC 5\nVDS d 0 DC 10\nM1 d g 0 PW\n${N()}\n.op`).sim.messages).toEqual([]);
  });

  it('a current too small to matter is shown as nought (the gate resistor\'s, the off transistor\'s)', () => {
    expect([engineering(1.44e-22), engineering(-5.3e-20), engineering(0)]).toEqual(['0.000', '0.000', '0.000']);
    expect([engineering(1.44e-17), engineering(6e-12)]).toEqual(['0.01440f', '6.000p']);
  });

  it('is among the circuits measured against the reference', () => {
    const c = SIM_CIRCUITS.find((x) => x.name.startsWith('Power MOSFET (VDMOS)'))!;
    expect(c.netlist).toMatch(/\.model PWN VDMOS/);
    expect(c.netlist).toMatch(/\.model PWP VDMOS \(pchan/);
    expect(c.runs.map((r) => r.card.split(' ')[0])).toEqual(['.dc', '.dc', '.dc', '.tran']);
  });
});

describe('POLY sources (26.220)', () => {
  it('a voltage source that is a polynomial of two voltages, its terms in SPICE\'s order', () => {
    const { plot } = run('V1 a 0 DC 1.5\nV2 b 0 DC -0.5\nE1 o 0 POLY(2) (a,0) (b,0) 0.5 1 2 0.3 0.4 0.5 0.1\nR1 o 0 1k\n.op');
    const a = 1.5, b = -0.5;
    // p0 + p1·a + p2·b + p3·a² + p4·a·b + p5·b² + p6·a³
    near(at(plot, 'o'), 0.5 + a + 2 * b + 0.3 * a * a + 0.4 * a * b + 0.5 * b * b + 0.1 * a ** 3);
  });

  it('a current source of one voltage, the brackets left out, and of a difference of two nodes', () => {
    const { plot } = run('V1 a 0 DC 2\nV2 b 0 DC 0.5\nG1 0 o POLY(1) a b 0 1m 0.5m\nR1 o 0 1k\n.op');
    near(at(plot, 'o'), 1e3 * (1e-3 * 1.5 + 0.5e-3 * 1.5 * 1.5));
  });

  it('sources that follow the current through a voltage source', () => {
    const { plot } = run('V1 a 0 DC 2\nR0 a s 1k\nVS s 0 DC 0\nF1 0 o POLY(1) VS 0 2 500\nR1 o 0 1k\nH1 h 0 POLY(1) VS 0.1 1k 2e5\nR2 h 0 1k\n.op');
    const i = 2e-3;
    near(at(plot, 'o'), 1e3 * (2 * i + 500 * i * i));
    near(at(plot, 'h'), 0.1 + 1e3 * i + 2e5 * i * i);
  });

  it('one coefficient for one quantity is a linear source', () => {
    const { plot } = run('V1 a 0 DC 0.7\nE1 o 0 POLY(1) (a,0) 3\nR1 o 0 1k\n.op');
    near(at(plot, 'o'), 2.1);
  });

  it('works inside a subcircuit, on the subcircuit\'s own nodes, and in a sweep', () => {
    const { plot } = run('V1 in 0 DC 1\nX1 in out SQ\nR1 out 0 1k\n.subckt SQ a y\nR9 a m 1k\nR8 m 0 1k\nE1 y 0 POLY(2) (a,0) (m,0) 0 0 0 0 4\n.ends\n.dc V1 -2 2 1');
    // 4·a·m with m = a/2: twice the square of the input
    Array.from(plot.x!.values).forEach((v, k) => near(at(plot, 'out', k) + 1, 2 * v * v + 1));
  });

  it('says what is wrong with one it cannot read', () => {
    const bad = (line: string) => readNetlist(`* t\nV1 a 0 DC 1\n${line}\nR1 o 0 1k\n.op\n.end\n`, { title: true }).errors.map((e) => e.message).join(' ');
    expect(bad('E1 o 0 POLY (a,0) 1 2')).toMatch(/POLY: the number of controlling quantities is expected in brackets/);
    expect(bad('E1 o 0 POLY(2) (a,0) 1')).toMatch(/POLY\(2\): 4 controlling nodes and at least one coefficient are expected/);
    expect(bad('E1 o 0 POLY(1) (a,0) 1 x 2')).toMatch(/the coefficient x is not a number/);
  });
});

describe('a model out of a library file of many (26.220)', () => {
  const LIB = `* A maker's library, as they come: many models, some built on others
.param RSCALE=1
.model DX D (IS=2n N=1.8 RS=0.5
+ CJO=3p)
.model DUNUSED D (IS=1n)
.SUBCKT CORE in out
R1 in out {RSCALE*1k}
D1 out 0 DX
.ENDS CORE
.subckt AMP inp inn out PARAMS: GAIN=10
* built on CORE
X1 inp mid CORE
E1 out 0 mid inn {GAIN}
.ends
.subckt OTHER a b
R1 a b 1
.ends
.model PWR VDMOS (VTO=3 KP=10)
`;

  it('lists what a file defines: models with their types, subcircuits with their pins', () => {
    expect(definedIn(LIB)).toEqual([
      { card: 'model', name: 'DX', type: 'D', pins: [] }, { card: 'model', name: 'DUNUSED', type: 'D', pins: [] },
      { card: 'subckt', name: 'CORE', type: '', pins: ['in', 'out'] }, { card: 'subckt', name: 'AMP', type: '', pins: ['inp', 'inn', 'out'] },
      { card: 'subckt', name: 'OTHER', type: '', pins: ['a', 'b'] }, { card: 'model', name: 'PWR', type: 'VDMOS', pins: [] },
    ]);
  });

  it('takes one model out with what it calls, and nothing else', () => {
    const amp = extractModel(LIB, 'amp')!;
    expect(amp).toMatch(/^\.param RSCALE=1/);
    for (const want of ['.subckt AMP inp inn out', '.SUBCKT CORE in out', '.model DX D (IS=2n N=1.8 RS=0.5', '+ CJO=3p)']) expect(amp).toContain(want);
    for (const not of ['DUNUSED', 'OTHER', 'PWR']) expect(amp).not.toContain(not);
    // (in the file's order: what is called comes first, as in the file)
    expect(amp.indexOf('.model DX')).toBeLessThan(amp.indexOf('.SUBCKT CORE'));
    expect(amp.indexOf('.SUBCKT CORE')).toBeLessThan(amp.indexOf('.subckt AMP'));
    expect(extractModel(LIB, 'DX')).toBe('.param RSCALE=1\n.model DX D (IS=2n N=1.8 RS=0.5\n+ CJO=3p)\n');
    expect(extractModel(LIB, 'NOSUCH')).toBeNull();
    // What is taken out runs
    const { plot } = run(`V1 a 0 DC 1\nX1 a 0 o AMP PARAMS: GAIN=5\nR1 o 0 1k\n${amp}\n.op`);
    expect(at(plot, 'o')).toBeGreaterThan(2);
  });

  it('knows a library file from a file called after its model', () => {
    expect(['maker.lib', 'parts.inc', 'x.sub', 'models.cir', 'a.b.mod'].map(isLibraryFile)).toEqual([true, true, true, true, true]);
    expect(['1N4148', '1N4148.mdl', 'OPAMP.ckt', 'OPAMP.CKT', ''].map(isLibraryFile)).toEqual([false, false, false, false, false]);
  });

  /** A sheet with one diode whose SIM model names a model and the file it is in. */
  const sheetWith = (model: string, file: string) => {
    const b = new SchBuilder();
    b.add({ RECORD: SR.SHEET, FONTIDCOUNT: 1, SIZE1: 10, FONTNAME1: 'Arial', SHEETSTYLE: 0, AREACOLOR: 0xffffff, SNAPGRIDON: true, SNAPGRIDSIZE: 10, VISIBLEGRIDON: true, VISIBLEGRIDSIZE: 10 });
    const sym = simPartSymbols().find((s) => s.libRef === 'DIODE')!;
    const items = partRecords({ libRef: sym.libRef, bags: sym.bags }, SIM_PARTS_LIB, 1);
    const impl = items.find((x) => (x.bag.get('MODELTYPE') ?? '').toUpperCase() === 'SIM')!;
    impl.bag.set('MODELNAME', model); impl.bag.set('MODELDATAFILEENTITY0', file);
    b.placePart(items, [300, 400], { designator: 'D1' });
    const root = newEntry('Root Entry', 'root');
    cfbPut(root, 'FileHeader', b.bytes());
    cfbPut(root, 'Storage', binToBytes('\x15\0\0\0|HEADER=Icon storage\0'));
    return [{ name: 'One.SchDoc', doc: readSchDoc(writeCfb(root), 'One.SchDoc') }];
  };
  const finder = (entity: string, kind: string) => (kind === '' && entity.toLowerCase() === 'maker.lib' ? { text: LIB, from: 'maker.lib' } : null);

  it('a part names the model and the library: the netlist carries that model alone', () => {
    const sheets = sheetWith('DX', 'maker.lib');
    const net = projectNetlist(compileProject(sheets), sheets, defaultSettings(), finder);
    expect(net.messages.filter((m) => m.level === 'error')).toEqual([]);
    expect(net.text).toMatch(/^D1 \S+ \S+ DX\s*$/m);
    expect(net.text).toContain('.model DX D (IS=2n N=1.8 RS=0.5\n+ CJO=3p)');
    expect(net.text).not.toContain('DUNUSED');
    expect(net.text).not.toContain('.subckt');
    expect(net.models).toEqual([{ name: 'maker.lib#dx', from: 'maker.lib' }]);
    expect(readNetlist(net.text).errors).toEqual([]);
  });

  it('and says so when the library is missing, or has no such model', () => {
    const said = (model: string, file: string, level: 'error' | 'warn' = 'error') => { const sheets = sheetWith(model, file); return projectNetlist(compileProject(sheets), sheets, defaultSettings(), finder).messages.filter((m) => m.level === level).map((m) => m.text); };
    const errors = (model: string, file: string) => said(model, file);
    expect(errors('DX', 'other.lib')).toEqual(['D1: model file other.lib not found in the project']);
    expect(errors('DY', 'maker.lib')).toEqual(['D1: maker.lib has no model or subcircuit called DY']);
    // (a file called after the model is looked for as before)
    expect(said('DX', 'DX', 'warn')[0]).toMatch(/model file DX\.mdl not found/);
  });
});
