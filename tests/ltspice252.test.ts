import { describe, expect, it } from 'vitest';
import { importLtspice, listLtspice, takesLtspice } from '../src/formats/ltspice/import';
import { ltText, placed, readAsc, readAsy } from '../src/formats/ltspice/read';
import { GENERAL_SYMBOLS, generalSymbol } from '../src/formats/ltspice/symbols';
import { directivesOf } from '../src/formats/ltspice/directives';
import { IMPORTERS, type ImportResult } from '../src/formats/importers';
import { readSchDoc } from '../src/formats/altium/schdoc';
import { readSchLib } from '../src/formats/altium/schlib';
import { readPrjPcb } from '../src/formats/altium/prjpcb';
import { compileProject, type CompiledProject } from '../src/model/compile';
import { projectNetlist } from '../src/sim/adNetlist';
import { readNetlist } from '../src/sim/netlist';
import { readSimSettings } from '../src/sim/settings';
import { runAll } from '../src/sim/sweep';
import { triangulate } from '../src/core/geom';
import type { Plot } from '../src/sim/engine';
import { bytesOf, chain, logicSheet, makersModel, makersSheet, makersSymbol, poleSheet, poleSymbol, preamp } from './tools/ltspice/samples';

const file = (path: string, text: string, as?: 'utf-8' | 'latin1' | 'utf-16') => ({ path, bytes: bytesOf(text, as) });
const head = (b: Uint8Array) => new TextDecoder().decode(b.subarray(0, 4096));
/** The first project compiled, its netlist and what it gives. */
function run(r: ImportResult, i = 0): { c: CompiledProject; netlist: string; plots: Plot[]; errors: string[]; text: (n: string) => string } {
  const p = r.projects[i]!, sheets = p.documents.filter((d) => /\.schdoc$/i.test(d.name)).map((d) => ({ name: d.name, doc: readSchDoc(d.bytes, d.name) })), files = new Map(p.documents.map((d) => [d.name.toLowerCase(), d.bytes]));
  const text = (n: string) => { const b = files.get(n.toLowerCase()); return b ? new TextDecoder().decode(b) : ''; };
  const c = compileProject(sheets, { scope: sheets.length > 1 ? 2 : 3, allowPortNetNames: true });
  const n = projectNetlist(c, sheets, readSimSettings(readPrjPcb(p.prj.bytes, p.prj.name)), (e, k) => { const t = text(k ? `${e}.${k}` : e); return t ? { text: t, from: e } : null; });
  const read = readNetlist(n.text, { include: (x) => text(x) || null }), done = runAll(read);
  return { c, netlist: n.text, plots: done.plots, errors: [...n.messages.filter((m) => m.level === 'error').map((m) => m.text), ...read.errors.map((e) => e.message), ...done.messages.filter((m) => m.level === 'error').map((m) => m.text)], text };
}
const nets = (c: CompiledProject) => c.nets.filter((n) => n.pins.length > 1).map((n) => `${n.auto ? '' : n.name}:${n.pins.map((p) => `${p.designator}-${p.pin}`).sort().join(' ')}`).sort();
const vec = (p: Plot, name: string) => p.vectors.find((v) => v.name.toLowerCase() === name.toLowerCase())!;
const near = (p: Plot, name: string, x: number) => { const i = p.x!.values.findIndex((v) => v >= x), v = vec(p, name); return p.complex ? Math.hypot(v.re[i]!, v.im![i]!) : v.re[i]!; };

describe('LTspice schematics (26.252)', () => {
  it('files are known by how they begin, whichever way their letters are written', async () => {
    for (const as of ['utf-8', 'latin1', 'utf-16'] as const) {
      const b = bytesOf(preamp(), as);
      expect(takesLtspice('a.asc', head(b))).toBe(true);
      expect(readAsc(ltText(b)).symbols.find((s) => s.attrs.get('instname') === 'C1')!.attrs.get('value')).toBe('1µ');
      expect(IMPORTERS.find((i) => i.takes('a.asc', head(b)))!.id).toBe('ltspice');
    }
    expect([takesLtspice('pole.asy', poleSymbol()), takesLtspice('board.asc', '!PADS-POWERPCB-V9.0-MILS! DESIGN DATABASE ASCII FILE 1.0'), takesLtspice('x.asc', 'VERSION = 4\nSHEET')]).toEqual([true, false, false]);
    expect(listLtspice([file('chain.asc', chain()), file('pole.asc', poleSheet()), file('pole.asy', poleSymbol()), file('preamp.asc', preamp())]).map((x) => `${x.kind} ${x.path}`)).toEqual(['Schematic chain.asc', 'Schematic preamp.asc']);
  });

  it('what a sheet holds: turns, flags and their directions, words and directives', () => {
    const s = readAsc(preamp());
    expect([s.wires.length, s.flags.length, s.symbols.length, s.shapes.length, s.texts.map((t) => [t.directive, t.text.split('\n').length])]).toEqual([10, 10, 11, 2, [[true, 2], [true, 1], [true, 1], [false, 2]]]);
    expect(s.flags.find((f) => f.name === 'OUT')!.io).toBe('Out');
    const at = (o: string) => { const p = placed({ name: '', at: { x: 100, y: 200 }, orient: o, windows: new Map(), attrs: new Map() }, { x: 16, y: 64 }); return [p.x - 100, p.y - 200]; };
    expect(['R0', 'R90', 'R180', 'R270', 'M0', 'M90', 'M180', 'M270'].map(at)).toEqual([[16, 64], [-64, 16], [-16, -64], [64, -16], [-16, 64], [64, 16], [16, -64], [-64, -16]]);
    const y = readAsy(makersSymbol(), 'KTEN');
    expect([y.pins.map((p) => [p.name, p.order, p.just]), y.attrs.get('spicemodel'), y.shapes.length]).toEqual([[['_IN', 1, 'NONE'], ['OUT', 2, 'RIGHT']], 'kten.lib', 3]);
  });

  const onLine = (p: { x: number; y: number }, l: { x: number; y: number }[]) => l.some((b, i) => i > 0 && Math.abs(Math.hypot(p.x - l[i - 1]!.x, p.y - l[i - 1]!.y) + Math.hypot(p.x - b.x, p.y - b.y) - Math.hypot(b.x - l[i - 1]!.x, b.y - l[i - 1]!.y)) < 1e-6);
  it('every general symbol has its pins on its drawing, in the netlist\'s order', () => {
    for (const n of GENERAL_SYMBOLS) {
      const s = generalSymbol(n)!;
      expect(new Set(s.pins.map((p) => p.order)).size, n).toBe(s.pins.length);
      expect(s.pins.every((p) => p.at.x % 16 === 0 && p.at.y % 16 === 0), n).toBe(true);
      if (s.pins.every((p) => p.just === 'NONE')) for (const p of s.pins) expect(s.shapes.some((q) => (q.kind === 'poly' && onLine(p.at, q.pts)) || (q.kind === 'rect' && p.at.x >= q.a.x && p.at.x <= q.b.x && p.at.y >= q.a.y && p.at.y <= q.b.y) || (q.kind === 'circle' && Math.abs(Math.hypot(p.at.x - (q.a.x + q.b.x) / 2, p.at.y - (q.a.y + q.b.y) / 2) - (q.b.x - q.a.x) / 2) < 0.1)), `${n} ${p.name}`).toBe(true);
    }
  });

  it('a schematic is a project that simulates: its nets, its set-up, its model file', async () => {
    const r = await importLtspice([file('Preamp.asc', preamp(), 'latin1')]), p = r.projects[0]!;
    expect(p.documents.map((d) => d.name)).toEqual(['Preamp.SchDoc', 'Preamp.SchLib', 'Preamp directives.ckt']);
    expect(r.messages.map((m) => `${m.level} ${m.message}`)).toEqual(['info From LTspice: 1 sheet, 11 parts, 5 symbols; set up to simulate: operating point, transient, AC sweep']);
    const x = run(r);
    expect(nets(x.c)).toEqual([':C1-1 Q1-2 R1-2 R2-1', ':C1-2 V2-1', ':C2-1 Q1-1 R3-2', ':C3-1 Q1-3 R4-2', 'GND:C3-2 R2-2 R4-1 R5-2 V1-2 V2-2', 'OUT:C2-2 R5-1', 'VCC:R1-1 R3-1 V1-1']);
    expect(x.errors).toEqual([]);
    expect(x.text('Preamp directives.ckt').split('\n').slice(1, 3)).toEqual(['.param RC=4.7k', '.model KQ NPN(BF=200 IS=1e-14)']);
    expect(x.netlist).toMatch(/^V2 \S+ 0 SINE\(0 10m 1k\) AC 1$/m);
    expect(x.netlist).toMatch(/^C3 \S+ 0 100µ Rser=0\.1$/m);
    expect(x.netlist).toMatch(/^\.TRAN 5\.000u 5\.000m 0\.000 5\.000u$/m);
    expect(x.netlist).toMatch(/^\.AC DEC 20 10 1Meg$/m);
    // The base at 9 V × 22k/122k less its current, the collector 4.7 k of the emitter's current under the supply
    const op = x.plots.find((q) => q.analysis === 'op')!, base = vec(op, x.c.nets.find((n) => n.pins.some((q) => q.designator === 'Q1' && q.pin === '2'))!.name).re[0]!;
    expect(base).toBeGreaterThan(1.4); expect(base).toBeLessThan(1.62);
    // The gain at 1 kHz: 4.7 k ∥ 100 k over the transistor's own 26 mV / 0.87 mA and the capacitor's 0.1 Ω and 1.6 Ω of reactance
    const gain = near(x.plots.find((q) => q.analysis === 'ac')!, 'OUT', 1000);
    expect(gain).toBeGreaterThan(130); expect(gain).toBeLessThan(165);
  });

  it('the sheet as drawn: names, values and turned parts where LTspice has them', async () => {
    const d = readSchDoc((await importLtspice([file('Preamp.asc', preamp())])).projects[0]!.documents[0]!.bytes, 'Preamp.SchDoc');
    const comps = d.objects.filter((o) => o.kind === 'component');
    expect(comps.map((c) => c.designator).sort()).toEqual(['C1', 'C2', 'C3', 'DIR1', 'Q1', 'R1', 'R2', 'R3', 'R4', 'R5', 'V1', 'V2']);
    expect(comps.every((c) => c.at.x % 100_000 === 0 && c.at.y % 100_000 === 0)).toBe(true);
    const labels = d.objects.flatMap((o) => (o.kind === 'text' && o.role === 'netlabel' ? [o.text] : [])).sort();
    expect([labels, d.objects.filter((o) => o.kind === 'port').map((o) => o.name), d.objects.filter((o) => o.kind === 'power').length]).toEqual([['VCC', 'VCC', 'VCC'], ['OUT'], 6]);
    const lib = readSchLib((await importLtspice([file('Preamp.asc', preamp())])).projects[0]!.documents[1]!.bytes, 'Preamp.SchLib');
    expect(lib.symbols.map((s) => s.libRef).sort()).toEqual(['SPICE DIRECTIVES', 'cap', 'npn', 'res', 'voltage']);
  });

  it('blocks are sheets of their own: two poles one after the other', async () => {
    const r = await importLtspice([file('chain.asc', chain()), file('pole.asc', poleSheet(), 'utf-16'), file('pole.asy', poleSymbol())]);
    expect(r.projects.map((p) => p.documents.map((d) => d.name))).toEqual([['chain.SchDoc', 'pole.SchDoc', 'chain.SchLib']]);
    const x = run(r), ac = x.plots.find((q) => q.analysis === 'ac')!;
    expect(x.errors).toEqual([]);
    expect(x.c.components.length).toBe(5);
    // Loaded: 1 / ((1 + s)² + s) with s = jωRC; at ωRC = 1 a third
    const f = 1 / (2 * Math.PI * 1e3 * 100e-9), i = ac.x!.values.findIndex((v) => v >= f), s = ac.x!.values[i]! / f, v = vec(ac, 'VO');
    expect(Math.hypot(v.re[i]!, v.im![i]!)).toBeCloseTo(1 / Math.hypot(1 - s * s, 3 * s), 4);
  });

  it('LTspice\'s own logic and amplifier have stand-ins, a maker\'s part its files', async () => {
    const r = await importLtspice([file('logic.asc', logicSheet())]), x = run(r), t = x.plots.find((q) => q.analysis === 'tran')!;
    expect(x.errors).toEqual([]);
    expect(r.messages.filter((m) => m.level === 'warn').map((m) => m.message)).toEqual(['Directives left out: .meas']);
    expect(r.messages.some((m) => /UniversalOpamps2\.sub is not among the files given: a model of Konium Designer's own/.test(m.message))).toBe(true);
    // A is high from 1 to 2 ms, B from 1.5 to 2.5: both for the half between; the latch set by A, cleared by B once A has gone
    expect([0.5, 1.2, 1.7, 2.2, 3].map((ms) => Math.round(near(t, 'Y', ms / 1000)) + 0)).toEqual([0, 0, 5, 0, 0]);
    expect([0.5, 1.7, 3].map((ms) => Math.round(near(t, 'YN', ms / 1000)) + 0)).toEqual([5, 0, 5]);
    expect([0.5, 1.2, 2.2, 3].map((ms) => Math.round(near(t, 'Q', ms / 1000)) + 0)).toEqual([0, 5, 0, 0]);
    expect(near(t, 'F', 0.0013)).toBeCloseTo(near(t, 'Q', 0.0013), 1);
    const m = run(await importLtspice([file('m.asc', makersSheet()), file('KTEN.asy', makersSymbol()), file('kten.lib', makersModel)]));
    expect([m.errors, vec(m.plots.find((q) => q.analysis === 'op')!, 'OUT').re[0]]).toEqual([[], 1]);
    // Without its files: a box, and said
    const bare = await importLtspice([file('m.asc', makersSheet())]);
    expect(bare.messages.find((q) => q.level === 'warn')!.message).toMatch(/^1 symbol not among LTspice's general ones, and without its file \(\.asy\): KTEN/);
    expect(nets(run(bare).c)).toEqual([':U1-1 V1-1', 'GND:R1-2 V1-2', 'OUT:R1-1 U1-2']);
    // The symbols alone: a library
    const lib = await importLtspice([file('KTEN.asy', makersSymbol()), file('pole.asy', poleSymbol())]);
    expect(lib.libraries.map((l) => [l.name, readSchLib(l.bytes, l.name).symbols.map((s) => s.libRef)])).toEqual([['LTspice Symbols.SchLib', ['KTEN', 'pole']]]);
  });

  it('directives: the first of each analysis is set up, the rest is the model file\'s', () => {
    const d = directivesOf('.tran 10m startup\n.tran 1m\n.dc V1 0 5 .1 V2 0 1 .5\n.noise V(out) V1 dec 10 1 100k\n.options reltol=.01 method=gear\n.step dec param C 1n 100n 2\n;.ac dec 1 1 1\n.include x.lib\n.four 1k V(out)', () => false);
    expect([d.settings.tran.stop, d.settings.tran.step, d.settings.options.RAMPTIME, d.settings.dc.source2, d.settings.noise.output, d.settings.noise.source, d.settings.options.RELTOL, d.settings.method]).toEqual(['10m', '10.00u', '20.00u', 'V2', 'out', 'V1', '.01', 'Gear']);
    expect([d.settings.ac.on, [...d.missingFiles], d.notes, d.warnings]).toEqual([false, ['x.lib'], ['1 analysis given more than once (.tran): the first is set up'], ['Directives left out: .four']]);
    expect(d.text(['.model A D'], (t) => t)).toMatch(/\n\.step param C list 1\.000n 3\.162n 10\.00n 31\.62n 100\.0n\n\.model A D\n$/);
  });
});

describe('a filled polygon (26.252)', () => {
  it('one that repeats its first point is filled whole, and one that touches itself', () => {
    const area = (l: { x: number; y: number }[]) => { const t = triangulate(l); let a = 0; for (let i = 0; i < t.length; i += 3) { const [p, q, r] = [l[t[i]!]!, l[t[i + 1]!]!, l[t[i + 2]!]!]; a += Math.abs((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)) / 2; } return a; };
    const at = (...n: number[]) => Array.from({ length: n.length / 2 }, (_, i) => ({ x: n[2 * i]!, y: n[2 * i + 1]! }));
    expect([area(at(0, 0, 10, 10, 20, 0, 10, -10, 0, 0)), area(at(0, 0, 10, 0, 10, 10, 0, 0)), area(at(0, 0, 10, 0, 10, 0, 10, 10, 0, 10)), area(at(0, 0, 10, 0, 10, 10, 5, 5, 0, 10))]).toEqual([200, 50, 100, 75]);
    // Two squares joined at a corner, gone round in one line
    expect(area(at(0, 0, 10, 0, 10, 10, 20, 10, 20, 20, 10, 20, 10, 10, 0, 10))).toBe(200);
  });
});

describe('LTspice\'s words in a netlist (26.252)', () => {
  const go = (t: string) => { const c = readNetlist(`*\n${t}\n.END\n`), r = runAll(c); return { c, plots: r.plots, errors: [...c.errors.map((e) => e.message), ...r.messages.filter((m) => m.level === 'error').map((m) => m.text)] }; };

  it('parameters in any order, functions, resistances of sources and parts', () => {
    const r = go('.param b={2*a} a=3\n.param c={b+1}\n.func half(x) {x/2}\n.func q(x,y) {half(x)*y+c}\nV1 1 0 {q(4,c)} Rser=1k\nR1 1 0 1k\nC1 1 2 1u Rpar=2k\nR2 2 0 1k\n.op');
    expect(r.errors).toEqual([]);
    expect(r.c.params).toEqual({ a: 3, b: 6, c: 7 });
    // 21 V behind 1 k, into 1 k beside 3 k
    expect(vec(r.plots[0]!, '1').re[0]).toBeCloseTo((21 * 750) / 1750, 6);
    expect(vec(r.plots[0]!, '2').re[0]).toBeCloseTo((21 * 750) / 1750 / 3, 6);
  });

  it('ideal diodes and gradual switches', () => {
    // 5 V through 1 k and a diode of 0.6 V and 10 Ω; the same against it, broken down at 3 V; a limit of 1 mA
    const r = go('V1 1 0 5\nR1 1 2 1k\nD1 2 0 DI\nR2 1 3 1k\nD2 0 3 DI\nR3 1 4 1k\nD3 4 0 DL\n.model DI D(Ron=10 Roff=1G Vfwd=0.6 Vrev=3)\n.model DL D(Ron=1 Vfwd=0 Ilimit=1m)\nV2 5 0 2.5\nR4 1 6 1k\nS1 6 0 5 0 SG\n.model SG SW(Ron=1 Roff=1Meg Vt=2.5 Vh=-0.5)\n.op'), v = (n: string) => vec(r.plots[0]!, n).re[0]!;
    expect(r.errors).toEqual([]);
    expect(v('2')).toBeCloseTo(0.6 + (4.4 * 10) / 1010, 5);
    expect(v('3')).toBeCloseTo(3 + (2 * 10) / 1010, 5);
    expect(v('4')).toBeGreaterThan(3.9);
    // Half way its resistance is the two's geometric mean, a thousand ohms
    expect(v('6')).toBeCloseTo(2.5, 4);
  });

  it('a sweep of a parameter reads the netlist again with it set', () => {
    const r = go('.step param R list 1k 3k\nV1 1 0 8\nR1 1 2 {R}\nR2 2 0 1k\n.op'), n = r.plots.flatMap((p) => p.vectors).filter((v) => /^2_/.test(v.name)).map((v) => [...v.re][0]);
    expect(r.errors).toEqual([]);
    expect(n.map((v) => Math.round(v! * 1000) / 1000)).toEqual([4, 2]);
  });

  it('pulses and cycles of a number, loads by power, and its operators', () => {
    const r = go('V1 1 0 PULSE(0 1 0 1n 1n 1m 2m 2)\nR1 1 0 1k\nV2 2 0 SINE(0 1 1k 0 0 0 1)\nR2 2 0 1k\nV3 3 0 10\nB1 3 0 P=5\nB2 4 0 V={(V(3) > 5 & V(1) < 2) | V(2) > 9}\nR4 4 0 1k\nB3 5 0 V=table(V(3), 0, 0, 20, 4)\nR5 5 0 1k\n.tran 10u 6m'), t = r.plots.find((p) => p.analysis === 'tran')!;
    expect(r.errors).toEqual([]);
    expect([0.5, 1.5, 2.5, 3.5, 4.5].map((ms) => Math.round(near(t, '1', ms / 1000)) + 0)).toEqual([1, 0, 1, 0, 0]);
    expect([near(t, '2', 0.00025), near(t, '2', 0.0025)].map((v) => Math.round(v * 100) / 100)).toEqual([1, 0]);
    expect([near(t, 'V3#branch', 0.001), near(t, '4', 0.001), near(t, '5', 0.001)].map((v) => Math.abs(Math.round(v * 1000) / 1000))).toEqual([0.5, 1, 2]);
  });
});
