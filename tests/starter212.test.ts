/**
 * R22, the second step (26.212): a footprint model's pin map is honoured on the way to the board, and the
 * transistors, the analogue parts and the gates of the starter library with the packages they come in.
 */
import { describe, expect, it } from 'vitest';
import { SchBuilder } from '../src/formats/synthetic/schBuilder';
import { cfbPut, newEntry, writeCfb } from '../src/formats/cfb/cfb';
import { binToBytes } from '../src/formats/text';
import { readSchDoc } from '../src/formats/altium/schdoc';
import { readSchLib } from '../src/formats/altium/schlib';
import { readPcbDoc } from '../src/formats/altium/pcbdoc';
import { demoPcbDoc } from '../src/formats/synthetic/demo';
import { protelNetlist } from '../src/formats/netlist';
import { SR } from '../src/model/sch';
import { partRecords } from '../src/model/schPlace';
import { compileProject, onPads, padsOf } from '../src/model/compile';
import { planPcbUpdate } from '../src/model/pcbEco';
import { SHARED_PACKAGES, sharedPackage } from '../src/model/starter/packages';
import { ALL_PACKAGES, packageNamed } from '../src/model/starter/catalogue';
import { sharedFootprint, starterFootprints } from '../src/model/starter/footprints';
import { starterSchLibs, STARTER_SCH_LIBS } from '../src/model/starter/library';
import { STARTER_ANALOGUE_LIB, STARTER_LOGIC_LIB, STARTER_TRANSISTORS_LIB, analogueSymbols, logicSymbols, passiveSymbols, transistorSymbols, type StarterSymbol } from '../src/model/starter/symbols';

/** Where a transistor's and a resistor's pins end, from the part's own origin; a stub of wire goes on from each, so each pin is a net of its own. */
const ENDS: Record<string, [number, number][]> = { NPN: [[10, 20], [-20, 0], [10, -20]], Resistor: [[0, 20], [0, -20]] };
/** A sheet with the parts on it, a stub of wire on each pin. `current` makes the footprint model of that description the one in use. */
function sheet(parts: { sym: StarterSymbol; designator: string; current?: string }[]) {
  const b = new SchBuilder();
  b.add({ RECORD: SR.SHEET, FONTIDCOUNT: 1, SIZE1: 10, FONTNAME1: 'Arial', SHEETSTYLE: 0, AREACOLOR: 0xffffff, SNAPGRIDON: true, SNAPGRIDSIZE: 10, VISIBLEGRIDON: true, VISIBLEGRIDSIZE: 10 });
  parts.forEach((p, k) => {
    const items = partRecords({ libRef: p.sym.libRef, bags: p.sym.bags }, 'Konium.SchLib', 1);
    if (p.current) {
      const fps = items.filter((i) => i.bag.get('RECORD') === String(SR.IMPLEMENTATION) && i.bag.get('MODELTYPE') === 'PCBLIB');
      expect(fps.some((i) => i.bag.get('DESCRIPTION') === p.current), `${p.sym.libRef}: ${p.current}`).toBe(true);
      for (const i of fps) { if (i.bag.get('DESCRIPTION') === p.current) i.bag.set('ISCURRENT', 'T'); else i.bag.delete('ISCURRENT'); }
    }
    const at: [number, number] = [200 + 200 * k, 400];
    b.placePart(items, at, { designator: p.designator });
    for (const [x, y] of ENDS[p.sym.libRef]!) b.wire([at[0] + x, at[1] + y], [at[0] + x + 10 * Math.sign(x) * (y === 0 ? 1 : 0), at[1] + y + 10 * Math.sign(y)]);
  });
  const root = newEntry('Root Entry', 'root');
  cfbPut(root, 'FileHeader', b.bytes());
  cfbPut(root, 'Storage', binToBytes('\x15\0\0\0|HEADER=Icon storage\0'));
  return compileProject([{ name: 'One.SchDoc', doc: readSchDoc(writeCfb(root), 'One.SchDoc') }]);
}
const symbol = (list: StarterSymbol[], libRef: string) => list.find((s) => s.libRef === libRef)!;
/** The net a pin (by its name) is in, and the pads the board has for it. */
const pinPads = (c: ReturnType<typeof sheet>, designator: string) => Object.fromEntries(c.nets.flatMap((n) => n.pins.filter((p) => p.designator === designator).map((p) => [p.name, padsOf(p).join('+')])));

describe('a footprint model\'s pin map on the way to the board (26.212)', () => {
  const npn = symbol(transistorSymbols(), 'NPN'), res = symbol(passiveSymbols(), 'Resistor');

  it('a transistor\'s pins go to the pads its package has them on: SOT-23 one way, SOT-223 another, its collector there a lead and the tab', () => {
    const c = sheet([{ sym: npn, designator: 'Q1' }, { sym: npn, designator: 'Q2', current: 'SOT-223 (1 B, 2 C, 3 E, 4 C)' }, { sym: npn, designator: 'Q3', current: 'SOT-89 (1 E, 2 C, 3 B)' }, { sym: res, designator: 'R1' }]);
    expect(c.components.map((x) => [x.designator, x.footprint])).toEqual([['Q1', 'SOT-23'], ['Q2', 'SOT-223'], ['Q3', 'SOT-89'], ['R1', 'RESC1608X55N']]);
    expect(pinPads(c, 'Q1')).toEqual({ B: '1', E: '2', C: '3' });
    expect(pinPads(c, 'Q2')).toEqual({ B: '1', C: '2+4', E: '3' });
    expect(pinPads(c, 'Q3')).toEqual({ E: '1', C: '2', B: '3' });
    // A part whose pins are its pads has no map
    expect(c.components.find((x) => x.designator === 'R1')!.padMap).toBeUndefined();
    expect(pinPads(c, 'R1')).toEqual({ 1: '1', 2: '2' });
    // (the pins keep their own numbers on the schematic's side)
    expect(c.nets.flatMap((n) => n.pins.filter((p) => p.designator === 'Q1').map((p) => `${p.name}=${p.pin}`)).sort()).toEqual(['B=2', 'C=1', 'E=3']);
  });

  it('Update PCB and a board netlist name the pads', () => {
    const c = sheet([{ sym: npn, designator: 'Q2', current: 'SOT-223 (1 B, 2 C, 3 E, 4 C)' }, { sym: res, designator: 'R9' }]);
    const net = (name: string) => c.nets.find((n) => n.pins.some((p) => p.designator === 'Q2' && p.name === name))!.name;
    const plan = planPcbUpdate(c, readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc'), () => undefined);
    const pins = plan.flatMap((it) => (it.kind === 'addPin' && it.designator === 'Q2' ? [`${it.pad} ${it.net}`] : [])).sort();
    expect(pins).toEqual([`1 ${net('B')}`, `2 ${net('C')}`, `3 ${net('E')}`, `4 ${net('C')}`].sort());
    const text = protelNetlist(c);
    expect(text).toContain(`(\r\n${net('C')}\r\nQ2-2\r\nQ2-4\r\n)`);
    expect(text).toContain('Q2-1'); expect(text).toContain('R9-1');
    // The project is its own where no part has a map
    const plain = sheet([{ sym: res, designator: 'R1' }]);
    expect(onPads(plain)).toBe(plain);
  });
});

describe('the starter library\'s transistors, analogue parts and gates (26.212)', () => {
  const footprints = new Map(starterFootprints().map((d) => [d.name, d]));
  const padsOfPackage = (name: string) => new Set(sharedFootprint(packageNamed(name)!).fp.pads.map((p) => p.name));
  const libs = Object.fromEntries(starterSchLibs().map((f) => [f.name, readSchLib(f.bytes, f.name)]));
  const bagsOf = (lib: string, libRef: string) => libs[lib]!.symbols.find((c) => c.libRef === libRef)!.bags;
  const models = (bags: ReturnType<typeof bagsOf>) => bags.map((b, i) => ({ b, i })).filter(({ b }) => b.get('RECORD') === '45' && b.get('MODELTYPE') === 'PCBLIB').map(({ b, i }) => {
    const list = bags.findIndex((q) => q.get('RECORD') === '46' && q.int('OWNERINDEX') === i);
    const map = bags.filter((q) => q.get('RECORD') === '47' && q.int('OWNERINDEX') === list).map((q) => [q.get('DESINTF')!, Array.from({ length: q.int('DESIMPCOUNT', 0) }, (_, k) => q.get(`DESIMP${k}`)!)] as [string, string[]]);
    return { name: b.get('MODELNAME')!, description: b.get('DESCRIPTION')!, current: b.bool('ISCURRENT'), map };
  });

  it('five symbol libraries; every footprint model names a footprint of the footprint library and one of them is in use', () => {
    expect(STARTER_SCH_LIBS.slice(0, 5)).toEqual(['Konium Passives.SchLib', 'Konium Diodes.SchLib', STARTER_TRANSISTORS_LIB, STARTER_ANALOGUE_LIB, STARTER_LOGIC_LIB]);
    expect(libs[STARTER_TRANSISTORS_LIB]!.symbols.map((c) => c.libRef)).toEqual(['NPN', 'PNP', 'Darlington', 'N-MOSFET', 'P-MOSFET', 'N-JFET', 'P-JFET', 'IGBT', 'Phototransistor', 'Optocoupler', 'Thyristor', 'TRIAC']);
    expect(libs[STARTER_ANALOGUE_LIB]!.symbols.map((c) => c.libRef)).toEqual(['Op-Amp', 'Op-Amp Dual', 'Op-Amp Quad', 'Comparator', 'Comparator Dual', 'Voltage Regulator', 'Voltage Regulator Adjustable', 'Voltage Reference', '555 Timer']);
    expect(libs[STARTER_LOGIC_LIB]!.symbols.map((c) => c.libRef)).toEqual(['AND Gate', 'NAND Gate', 'OR Gate', 'NOR Gate', 'XOR Gate', 'Inverter', 'Schmitt Inverter', 'Buffer',
      'Quad AND Gate', 'Quad NAND Gate', 'Quad OR Gate', 'Quad NOR Gate', 'Quad XOR Gate', 'Hex Inverter', 'Hex Schmitt Inverter']);
    for (const [name, lib] of Object.entries(libs)) for (const c of lib.symbols) {
      const ms = models(c.bags), tag = `${name} ${c.libRef}`;
      if (!ms.length) continue;
      expect(ms.filter((m) => m.current), tag).toHaveLength(1);
      const pins = [...new Set(c.bags.filter((b) => b.get('RECORD') === '2').map((b) => b.get('DESIGNATOR')!))];
      for (const m of ms) {
        expect(footprints.has(m.name), `${tag}: ${m.name}`).toBe(true);
        const shared = ALL_PACKAGES.find((p) => p.name === m.name);
        if (!shared) continue;
        const pads = padsOfPackage(m.name);
        // With a map: every pin has its pads, all of them pads of the footprint. Without: every pin's own number is a pad.
        if (m.map.length) { expect(m.map.map(([pin]) => pin).sort(), `${tag}: ${m.description}`).toEqual([...pins].sort()); for (const [, to] of m.map) for (const pad of to) expect(pads.has(pad), `${tag}: ${m.description} pad ${pad}`).toBe(true); }
        else for (const pin of pins) expect(pads.has(pin), `${tag}: ${m.description} has no pad ${pin}`).toBe(true);
      }
    }
  });

  it('a package with its own order says which pin is on each pad, and its map says the same', () => {
    const npn = models(bagsOf(STARTER_TRANSISTORS_LIB, 'NPN'));
    expect(npn.map((m) => m.description)).toEqual(['SOT-23 (1 B, 2 E, 3 C)', 'SC-70 (1 B, 2 E, 3 C)', 'SC-75 (1 B, 2 E, 3 C)', 'SOT-523 (1 B, 2 E, 3 C)', 'SOT-223 (1 B, 2 C, 3 E, 4 C)', 'SOT-89 (1 B, 2 C, 3 E)', 'SOT-89 (1 E, 2 C, 3 B)', 'DPAK (1 B, 2 C, 3 E)', 'D2PAK (1 B, 2 C, 3 E)',
      'TO-92 (1 E, 2 B, 3 C)', 'TO-92 (1 C, 2 B, 3 E)', 'TO-220 (1 B, 2 C, 3 E)', 'TO-247 (1 B, 2 C, 3 E)']);
    // (the pins are the simulator's: 1 collector, 2 base, 3 emitter)
    expect(Object.fromEntries(npn[0]!.map)).toEqual({ 1: ['3'], 2: ['1'], 3: ['2'] });
    expect(Object.fromEntries(npn[4]!.map)).toEqual({ 1: ['2', '4'], 2: ['1'], 3: ['3'] });
    const mos = models(bagsOf(STARTER_TRANSISTORS_LIB, 'N-MOSFET'));
    expect(mos.find((m) => m.name === 'SOIC-8')!.description).toBe('SOIC-8 (1 S, 2 S, 3 S, 4 G, 5 D, 6 D, 7 D, 8 D)');
    expect(Object.fromEntries(mos.find((m) => m.name === 'SOIC-8')!.map)).toEqual({ 1: ['5', '6', '7', '8'], 2: ['4'], 3: ['1', '2', '3'] });
    expect(Object.fromEntries(mos[0]!.map)).toEqual({ 1: ['3'], 2: ['1'], 3: ['2'] });
    // One footprint with two orders is two choices: an amplifier in five pins with its output on pad 1, or on pad 4
    const amp = models(bagsOf(STARTER_ANALOGUE_LIB, 'Op-Amp'));
    expect(amp.filter((m) => m.name === 'SOT-25').map((m) => m.description)).toEqual(['SOT-25 (1 OUT, 2 V-, 3 +, 4 -, 5 V+)', 'SOT-25 (1 +, 2 V-, 3 -, 4 OUT, 5 V+)']);
    // (in eight pins its pins are the pads: no map, and the order said all the same)
    expect(amp[0]).toMatchObject({ name: 'SOIC-8', description: 'SOIC-8 (1 no pin, 2 -, 3 +, 4 V-, 5 no pin, 6 OUT, 7 V+, 8 no pin)', current: true, map: [] });
    const reg = models(bagsOf(STARTER_ANALOGUE_LIB, 'Voltage Regulator'));
    expect(reg.map((m) => m.description)).toEqual(['SOT-223 (1 GND, 2 OUT, 3 IN, 4 OUT)', 'DPAK (1 IN, 2 GND, 3 OUT)', 'D2PAK (1 IN, 2 GND, 3 OUT)', 'SOT-23 (1 GND, 2 OUT, 3 IN)', 'SOT-89 (1 OUT, 2 GND, 3 IN)', 'SOT-89 (1 GND, 2 IN, 3 OUT)', 'TO-220 (1 IN, 2 GND, 3 OUT)', 'TO-92 (1 OUT, 2 GND, 3 IN)']);
    const gate = models(bagsOf(STARTER_LOGIC_LIB, 'NAND Gate'));
    expect(gate[0]!.description).toBe('SOT-25 (1 A, 2 B, 3 GND, 4 OUT, 5 VCC)');
    expect(Object.fromEntries(gate[0]!.map)).toEqual({ 1: ['1'], 2: ['2'], 3: ['4'], VCC: ['5'], GND: ['3'] });
    expect(models(bagsOf(STARTER_LOGIC_LIB, 'Inverter'))[0]!.description).toBe('SOT-25 (1 no pin, 2 IN, 3 GND, 4 OUT, 5 VCC)');
    // A table that names a pin the symbol has not, or the wrong count of pads, does not build
    expect(() => symbol(transistorSymbols(), 'NPN').packagesBy([['SOT-23', ['B', 'E', 'X']]], '')).toThrow(/names a pin X/);
    expect(() => symbol(transistorSymbols(), 'NPN').packagesBy([['SOT-23', ['B', 'E']]], '')).toThrow(/has 3 pads, 2 are named/);
  });

  it('a new transistor comes in the package Preferences name, or in the first its kind has', () => {
    const current = (list: StarterSymbol[], libRef: string) => symbol(list, libRef).bags.find((b) => b.get('RECORD') === '45' && b.get('MODELTYPE') === 'PCBLIB' && b.bool('ISCURRENT'))?.get('DESCRIPTION');
    const d = { resistor: '0603', capacitor: '0603', inductor: '0603', tantalum: 'Case A', diode: 'SOD-123', transistor: 'DPAK' };
    expect(current(transistorSymbols('european', d), 'NPN')).toBe('DPAK (1 B, 2 C, 3 E)');
    expect(current(transistorSymbols('european', d), 'N-JFET')).toBe('SOT-23 (1 D, 2 S, 3 G)');
    expect(current(transistorSymbols(), 'P-MOSFET')).toBe('SOT-23 (1 G, 2 S, 3 D)');
  });

  it('several to a package are parts, numbered as the package has them; the simulation parts keep their models', () => {
    const pinsOf = (bags: ReturnType<typeof bagsOf>) => bags.filter((b) => b.get('RECORD') === '2').map((b) => `${b.get('OWNERPARTID')}:${b.get('DESIGNATOR')}=${b.get('NAME')}`);
    expect(libs[STARTER_ANALOGUE_LIB]!.symbols.find((c) => c.libRef === 'Op-Amp Quad')!.parts).toBe(4);
    expect(pinsOf(bagsOf(STARTER_ANALOGUE_LIB, 'Op-Amp Dual')).sort()).toEqual(['1:1=OUT', '1:2=-', '1:3=+', '1:4=V-', '1:8=V+', '2:5=+', '2:6=-', '2:7=OUT']);
    expect(pinsOf(bagsOf(STARTER_ANALOGUE_LIB, 'Op-Amp Quad')).map((p) => Number(p.split(':')[1]!.split('=')[0])).sort((a, b) => a - b)).toEqual(Array.from({ length: 14 }, (_, k) => k + 1));
    expect(pinsOf(bagsOf(STARTER_ANALOGUE_LIB, 'Comparator')).sort()).toEqual(['1:1=+', '1:2=V-', '1:3=-', '1:4=OUT', '1:5=V+']);
    const nand = bagsOf(STARTER_LOGIC_LIB, 'Quad NAND Gate'), nor = bagsOf(STARTER_LOGIC_LIB, 'Quad NOR Gate'), hex = bagsOf(STARTER_LOGIC_LIB, 'Hex Inverter');
    expect(libs[STARTER_LOGIC_LIB]!.symbols.find((c) => c.libRef === 'Quad NAND Gate')!.parts).toBe(5);
    expect(pinsOf(nand)).toEqual(['1:1=A', '1:2=B', '1:3=OUT', '2:4=A', '2:5=B', '2:6=OUT', '3:9=A', '3:10=B', '3:8=OUT', '4:12=A', '4:13=B', '4:11=OUT', '5:14=VCC', '5:7=GND']);
    expect(pinsOf(nor).slice(0, 3)).toEqual(['1:2=A', '1:3=B', '1:1=OUT']);
    expect(libs[STARTER_LOGIC_LIB]!.symbols.find((c) => c.libRef === 'Hex Inverter')!.parts).toBe(7);
    expect(pinsOf(hex).slice(6, 8)).toEqual(['4:9=IN', '4:8=OUT']);
    // The drawing of each gate is there in each part (a NAND: its outline, its arc and its bubble)
    for (let k = 1; k <= 4; k++) expect(nand.filter((b) => b.get('OWNERPARTID') === String(k) && ['6', '8', '12'].includes(b.get('RECORD')!)).length, `part ${k}`).toBe(3);
    // Those taken from the simulation parts still have their simulation model, and the timer its eight pins
    for (const [lib, ref] of [[STARTER_TRANSISTORS_LIB, 'NPN'], [STARTER_TRANSISTORS_LIB, 'N-MOSFET'], [STARTER_ANALOGUE_LIB, 'Op-Amp'], [STARTER_ANALOGUE_LIB, '555 Timer'], [STARTER_LOGIC_LIB, 'XOR Gate'], ['Konium Diodes.SchLib', 'LED']] as const) {
      expect(bagsOf(lib, ref).some((b) => b.get('RECORD') === '45' && b.get('MODELTYPE') === 'SIM'), ref).toBe(true);
    }
    expect(pinsOf(bagsOf(STARTER_ANALOGUE_LIB, '555 Timer'))).toHaveLength(8);
    expect(analogueSymbols().length + logicSymbols().length).toBe(24);
  });

  it('the ICs\' packages: each with a land for every pin, two rows or four sides, an exposed pad under a QFN', () => {
    const fp = (n: string) => sharedFootprint(sharedPackage(n)!).fp;
    expect(SHARED_PACKAGES.filter((p) => /^(SOIC|TSSOP|MSOP|SSOP|TQFP|LQFP|QFN)/.test(p.name)).map((p) => `${p.name}:${fp(p.name).pads.length}`)).toEqual(['SOIC-8:8', 'SOIC-14:14', 'SOIC-16:16', 'SOIC-16W:16', 'SOIC-20W:20', 'SOIC-24W:24', 'SOIC-28W:28',
      'TSSOP-8:8', 'TSSOP-14:14', 'TSSOP-16:16', 'TSSOP-20:20', 'TSSOP-24:24', 'TSSOP-28:28', 'MSOP-8:8', 'MSOP-10:10', 'SSOP-16:16', 'SSOP-20:20', 'SSOP-24:24', 'SSOP-28:28', 'TQFP-32:32', 'LQFP-48:48', 'LQFP-64:64', 'LQFP-100:100', 'QFN-16:17', 'QFN-24:25', 'QFN-32:33']);
    expect([fp('SOIC-8').name, fp('TSSOP-14').name, fp('LQFP-48').name, fp('QFN-32').name]).toEqual(['SOIC127P600X175-8N', 'SOP65P640X120-14N', 'QFP50P900X900X160-48N', 'QFN50P500X500X100-33N']);
    // SOIC-8: pin 1 top left, pin 8 opposite it, the rows 1.27 mm apart, near what the trade uses (lands about 2 by 0.6 mm, 5 mm between rows' middles)
    const so = fp('SOIC-8').pads;
    expect([so[0]!.x < 0, so[7]!.x > 0, so[0]!.y, so[7]!.y, so[0]!.y - so[1]!.y]).toEqual([true, true, 1.905, 1.905, 1.27]);
    expect(Math.abs(so[7]!.x - so[0]!.x - 4.95)).toBeLessThan(0.15); expect(Math.abs(so[0]!.w - 2)).toBeLessThan(0.2); expect(so[0]!.h).toBeCloseTo(0.6, 2);
    // A QFN's last pad is its exposed pad, under the middle; the wide SOIC is wider than the narrow
    expect(fp('QFN-24').pads.at(-1)).toMatchObject({ x: 0, y: 0, w: 2.6, h: 2.6 });
    expect(fp('SOIC-16W').pads[15]!.x).toBeGreaterThan(fp('SOIC-16').pads[15]!.x + 1.5);
    // SOT-89: the middle lead runs on into the tab's land, both pad 2
    const s89 = fp('SOT-89').pads.filter((p) => p.name === '2');
    expect(s89).toHaveLength(2); expect(s89[0]!.x + s89[0]!.w / 2).toBeCloseTo(s89[1]!.x - s89[1]!.w / 2, 6);
    // Twenty-eight pins: the wide SOIC at 1.27 mm, the TSSOP and the SSOP at 0.65 mm, each fourteen a side
    expect([fp('SOIC-28W').name, fp('TSSOP-28').name, fp('SSOP-28').name]).toEqual(['SOIC127P1033X265-28N', 'SOP65P640X120-28N', 'SOP65P775X200-28N']);
    expect([fp('TSSOP-28').pads[0]!.y, fp('TSSOP-28').pads[13]!.y, fp('SOIC-28W').pads[0]!.y].map((v) => Math.round(v * 1000) / 1000)).toEqual([4.225, -4.225, 8.255]);
    expect(sharedPackage('SO-8')?.name).toBe('SOIC-8'); expect(sharedPackage('SO20')?.name).toBe('SOIC-20W'); expect(sharedPackage('SC-62')?.name).toBe('SOT-89');
  });
});
