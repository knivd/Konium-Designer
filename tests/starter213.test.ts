/**
 * R22, the third step (26.213): the through-hole packages, the pin headers and the board parts of the starter
 * library, and the symbols that come with them.
 */
import { describe, expect, it } from 'vitest';
import { readPcbLib, writePcbLib } from '../src/formats/altium/pcblib';
import { readSchLib } from '../src/formats/altium/schlib';
import { ALL_PACKAGES, packageNamed } from '../src/model/starter/catalogue';
import { BOARD_PACKAGES, HEADER_PACKAGES, LEADED_PACKAGES, axialSpan, holeFor, landFor } from '../src/model/starter/throughHole';
import { packageFootprint, sharedFootprint, starterFootprints } from '../src/model/starter/footprints';
import { starterSchLibs, STARTER_SCH_LIBS } from '../src/model/starter/library';
import { STARTER_CONNECTORS_LIB, STARTER_SWITCHES_LIB, connectorSymbols, switchSymbols } from '../src/model/starter/symbols';

const fp = (n: string) => sharedFootprint(packageNamed(n)!).fp;
const mm = (v: number) => Math.round(v / 393.70079) / 1000;

describe('holes and lands by one rule (26.213)', () => {
  it('a hole is 0.2 mm over the lead, to the next 0.05; a land 0.7 mm over the hole, less where the next is near', () => {
    expect([holeFor(0.6), holeFor(0.55), holeFor(0.86), holeFor(0.43), holeFor(Math.hypot(0.508, 0.356))]).toEqual([0.8, 0.75, 1.1, 0.65, 0.85]);
    expect([landFor(0.8), landFor(1.02, 2.54), landFor(1.35, 2.54), landFor(0.75, 2.0)]).toEqual([1.5, 1.7, 2, 1.45]);
    // An axial part's holes: its body at its longest and a bend each side, on a tenth of an inch
    expect([axialSpan(6.8, 0.6), axialSpan(3.7, 0.5), axialSpan(4.0, 0.6), axialSpan(5.2, 0.86), axialSpan(16.5, 0.85)].map((v) => Math.round(v * 100) / 100)).toEqual([10.16, 7.62, 7.62, 10.16, 20.32]);
  });

  it('every through-hole part has a hole in each pad, pad 1 square, no two lands nearer than half a millimetre, and says how its holes were come by', () => {
    for (const p of [...LEADED_PACKAGES, ...HEADER_PACKAGES]) {
      const f = fp(p.name);
      expect(f.pads.every((q) => (q.hole ?? 0) > 0 && q.w - q.hole! >= 0.6), p.name).toBe(true);
      if (p.name !== 'HC-49US') expect(f.pads.find((q) => q.name === '1')!.shape, p.name).toBe('rect');
      for (const a of f.pads) for (const b of f.pads) if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y) - (a.w + b.w) / 2, `${p.name}: ${a.name} and ${b.name}`).toBeGreaterThanOrEqual(0.45);
      expect(p.source.length, p.name).toBeGreaterThan(10);
      expect(packageFootprint(p).description, p.name).toMatch(/hole|lands/);
      expect(f.pieces!.length, `${p.name}: its body`).toBeGreaterThan(f.pads.length);
    }
  });
});

describe('the through-hole packages (26.213)', () => {
  it('are these, found by their other names too', () => {
    expect(LEADED_PACKAGES.map((p) => p.name)).toEqual(['Axial 3.4 mm', 'Axial 6.3 mm', 'Axial 9 mm', 'Axial 11.5 mm', 'Axial 15.5 mm', 'DO-35', 'DO-41', 'Radial 5 mm', 'Radial 6.3 mm', 'Radial 8 mm', 'Radial 10 mm', 'Radial 12.5 mm', 'Radial 16 mm',
      'DIP-8', 'DIP-14', 'DIP-16', 'DIP-18', 'DIP-20', 'DIP-28 narrow', 'DIP-28 wide', 'DIP-40', 'TO-92', 'TO-220', 'TO-247', 'HC-49US', 'LED 3 mm', 'LED 5 mm']);
    expect([packageNamed('MFR-25')?.name, packageNamed('DO-204AL')?.name, packageNamed('PDIP-8')?.name, packageNamed('TO-220AB')?.name, packageNamed('HC-49/US')?.name, packageNamed('Header 2x5')?.name, packageNamed('TP 1.5')?.name])
      .toEqual(['Axial 6.3 mm', 'DO-41', 'DIP-8', 'TO-220', 'HC-49US', 'HDR2X5', 'Test Point 1.5 mm']);
    const names = ALL_PACKAGES.map((p) => p.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.every((n) => n.length <= 31)).toBe(true);
  });

  it('a quarter-watt resistor lies on 10.16 mm; a DIP-8 is four a side 7.62 mm apart, counted down one side and up the other; the wide ones are 15.24 mm apart', () => {
    const r = fp('Axial 6.3 mm').pads;
    expect(r.map((q) => [q.name, q.x, q.hole, q.w])).toEqual([['1', -5.08, 0.8, 1.5], ['2', 5.08, 0.8, 1.5]]);
    const d = fp('DIP-8').pads;
    expect(d.map((q) => [q.name, q.x, q.y])).toEqual([['1', -3.81, 3.81], ['2', -3.81, 1.27], ['3', -3.81, -1.27], ['4', -3.81, -3.81], ['5', 3.81, -3.81], ['6', 3.81, -1.27], ['7', 3.81, 1.27], ['8', 3.81, 3.81]]);
    expect([d[0]!.hole, d[0]!.w]).toEqual([0.85, 1.55]);
    expect([fp('DIP-28 wide').pads.length, fp('DIP-28 wide').pads[27]!.x, fp('DIP-40').pads[39]!.x, fp('DIP-40').pads[0]!.y]).toEqual([28, 7.62, 7.62, 24.13]);
    // Twenty-eight pins also come narrow, 7.62 mm between the rows: each of the two says which it is
    expect([fp('DIP-28 narrow').pads.length, fp('DIP-28 narrow').pads[27]!.x, fp('DIP-28 narrow').pads[0]!.y, packageNamed('SPDIP-28')?.name, packageNamed('DIP-28-600')?.name, packageNamed('DIP-28')]).toEqual([28, 3.81, 16.51, 'DIP-28 narrow', 'DIP-28 wide', undefined]);
    // A diode's pad 1 is its cathode; an electrolytic's its positive: each says so
    expect(packageFootprint(packageNamed('DO-41')!).description).toMatch(/pad 1 the cathode/);
    expect(packageFootprint(packageNamed('Radial 8 mm')!).description).toMatch(/pad 1 the positive/);
    expect(fp('Radial 8 mm').pads.map((q) => q.x)).toEqual([-1.75, 1.75]);
    expect([fp('TO-220').pads.map((q) => q.x), fp('TO-247').pads.map((q) => q.x), fp('HC-49US').pads.map((q) => q.x), fp('LED 5 mm').pads.map((q) => q.x)]).toEqual([[-2.54, 0, 2.54], [-5.44, 0, 5.44], [-2.44, 2.44], [-1.27, 1.27]]);
  });
});

describe('pin headers and board parts (26.213)', () => {
  it('headers: one row of 1 to 40 and two rows of 2 to 40, on their maker\'s 1.02 mm hole, two rows counted across', () => {
    expect(HEADER_PACKAGES).toHaveLength(79);
    expect([HEADER_PACKAGES[0]!.name, HEADER_PACKAGES[39]!.name, HEADER_PACKAGES[40]!.name, HEADER_PACKAGES[78]!.name]).toEqual(['HDR1X1', 'HDR1X40', 'HDR2X2', 'HDR2X40']);
    const one = fp('HDR1X4').pads, two = fp('HDR2X3').pads;
    expect(one.map((q) => [q.name, q.x, q.y, q.hole, q.w])).toEqual([['1', 0, 3.81, 1.02, 1.7], ['2', 0, 1.27, 1.02, 1.7], ['3', 0, -1.27, 1.02, 1.7], ['4', 0, -3.81, 1.02, 1.7]]);
    expect(two.map((q) => [q.name, q.x, q.y])).toEqual([['1', -1.27, 2.54], ['2', 1.27, 2.54], ['3', -1.27, 0], ['4', 1.27, 0], ['5', -1.27, -2.54], ['6', 1.27, -2.54]]);
    expect(fp('HDR2X40').pads).toHaveLength(80);
    expect(packageFootprint(packageNamed('HDR1X4')!).description).toMatch(/its maker's hole \(1\.02 mm\).*Samtec, TSW/);
  });

  it('a hole for a screw, a fiducial mark and a test point are of the board: no body, nothing printed; the mark is bare round it and takes no paste', () => {
    expect(BOARD_PACKAGES.map((p) => p.name)).toEqual(['Hole M2', 'Hole M2.5', 'Hole M3', 'Hole M4', 'Fiducial 1 mm', 'Test Point 1.0 mm', 'Test Point 1.5 mm', 'Test Point 2.0 mm', 'Test Point Hole 1 mm', 'LED 0603']);
    expect(fp('Hole M3').pads).toEqual([{ name: '1', x: 0, y: 0, w: 7, h: 7, shape: 'round', hole: 3.4 }]);
    const lib = readPcbLib(writePcbLib(BOARD_PACKAGES.map(packageFootprint), 'x.PcbLib'), 'x.PcbLib');
    const of = (n: string) => lib.footprints.find((f) => f.name === n)!;
    for (const n of ['Hole M3', 'Fiducial 1 mm', 'Test Point 1.5 mm']) {
      expect(of(n).prims.filter((q) => q.kind === 'body'), n).toHaveLength(0);
      expect(of(n).prims.filter((q) => (q.kind === 'track' || q.kind === 'arc') && q.layer === 33 /* Top Overlay */), n).toHaveLength(0);
    }
    const mark = of('Fiducial 1 mm').prims.find((q) => q.kind === 'pad')!;
    expect(mark.kind === 'pad' && [mm(mark.top.w), mm(mark.hole)]).toEqual([1, 0]);
    // The chip LED keeps its body and its mark: it is a part
    expect(of('LED 0603').prims.filter((q) => q.kind === 'body').length).toBeGreaterThanOrEqual(3);
    expect(fp('LED 0603').pads.map((q) => [q.x, q.w, q.h])).toEqual([[-0.75, 0.8, 0.8], [0.75, 0.8, 0.8]]);
  });

  it('the whole footprint library is 224 footprints (with the makers\' connectors of 26.214) and reads back', () => {
    const defs = starterFootprints();
    expect(defs).toHaveLength(224);
    const lib = readPcbLib(writePcbLib(defs, 'Konium Footprints.PcbLib'), 'Konium Footprints.PcbLib');
    expect(lib.footprints).toHaveLength(224);
  });
});

describe('the symbols that come with them (26.213)', () => {
  const libs = Object.fromEntries(starterSchLibs().map((f) => [f.name, readSchLib(f.bytes, f.name)]));
  const footprints = (lib: string, libRef: string) => libs[lib]!.symbols.find((c) => c.libRef === libRef)!.bags.filter((b) => b.get('RECORD') === '45' && b.get('MODELTYPE') === 'PCBLIB').map((b) => b.get('DESCRIPTION')!);

  it('seven symbol libraries; a header of each size with its footprint, and the board parts with theirs', () => {
    expect(STARTER_SCH_LIBS).toEqual(['Konium Passives.SchLib', 'Konium Diodes.SchLib', 'Konium Transistors.SchLib', 'Konium Analogue.SchLib', 'Konium Logic.SchLib', STARTER_SWITCHES_LIB, STARTER_CONNECTORS_LIB]);
    const c = libs[STARTER_CONNECTORS_LIB]!.symbols.map((s) => s.libRef);
    expect(c).toHaveLength(93);
    expect([c[0], c[39], c[40], c[78], ...c.slice(79, 85)]).toEqual(['Header 1x1', 'Header 1x40', 'Header 2x2', 'Header 2x40', 'Jumper', 'Solder Bridge', 'Test Point', 'Mounting Hole', 'Fiducial', 'Antenna']);
    expect([footprints(STARTER_CONNECTORS_LIB, 'Header 1x6'), footprints(STARTER_CONNECTORS_LIB, 'Header 2x20'), footprints(STARTER_CONNECTORS_LIB, 'Jumper'), footprints(STARTER_CONNECTORS_LIB, 'Fiducial')]).toEqual([['HDR1X6', 'JST XH 6', 'JST PH 6'], ['HDR2X20'], ['HDR1X2'], ['Fiducial 1 mm']]);
    expect(footprints(STARTER_CONNECTORS_LIB, 'Mounting Hole')).toEqual(['Hole M2', 'Hole M2.5', 'Hole M3', 'Hole M4']);
    // A header of two rows: odd numbers down the left, even down the right, as its footprint counts across
    const h = connectorSymbols().find((s) => s.libRef === 'Header 2x3')!.bags.filter((b) => b.get('RECORD') === '2').map((b) => b.get('DESIGNATOR'));
    expect(h).toEqual(['1', '2', '3', '4', '5', '6']);
    // What is of the board is not a line of the bill of materials
    for (const n of ['Test Point', 'Mounting Hole', 'Fiducial']) expect(connectorSymbols().find((s) => s.libRef === n)!.bags[0]!.get('COMPONENTKIND'), n).toBe('5');
  });

  it('switches and what a circuit drives; the passives, the diodes, the transistors and the ICs gain their through-hole packages', () => {
    expect(libs[STARTER_SWITCHES_LIB]!.symbols.map((s) => s.libRef)).toEqual(['Switch', 'Switch SPDT', 'Switch DPDT', 'Push Button', 'Relay', 'Relay SPDT', 'Buzzer', 'Speaker', 'Microphone', 'Motor', 'Battery', 'Lamp']);
    expect(switchSymbols().find((s) => s.libRef === 'Switch DPDT')!.bags.filter((b) => b.get('RECORD') === '2')).toHaveLength(6);
    expect(libs['Konium Passives.SchLib']!.symbols.map((s) => s.libRef)).toEqual(['Resistor', 'Capacitor', 'Polarised Capacitor', 'Inductor', 'Potentiometer', 'Trimmer', 'Thermistor NTC', 'Thermistor PTC', 'Varistor', 'Variable Capacitor',
      'Resistor Array 4', 'Ferrite Bead', 'Transformer', 'Common-Mode Choke', 'Crystal', 'Fuse', 'Resettable Fuse']);
    expect(footprints('Konium Passives.SchLib', 'Crystal')).toEqual(['HC-49US']);
    expect(footprints('Konium Diodes.SchLib', 'LED')).toEqual(['LED 0603 (1 K, 2 A)', 'LED 3 mm (1 K, 2 A)', 'LED 5 mm (1 K, 2 A)']);
    expect(footprints('Konium Transistors.SchLib', 'N-MOSFET').slice(-4)).toEqual(['TO-92 (1 S, 2 G, 3 D)', 'TO-92 (1 D, 2 G, 3 S)', 'TO-220 (1 G, 2 D, 3 S)', 'TO-247 (1 G, 2 D, 3 S)']);
    expect(footprints('Konium Analogue.SchLib', 'Op-Amp Dual')).toEqual(['SOIC-8', 'MSOP-8', 'TSSOP-8', 'DIP-8']);
    expect(footprints('Konium Analogue.SchLib', '555 Timer')).toEqual(['SOIC-8', 'DIP-8']);
    expect(footprints('Konium Logic.SchLib', 'Quad NAND Gate')).toEqual(['SOIC-14', 'TSSOP-14', 'DIP-14']);
    expect(footprints('Konium Analogue.SchLib', 'Voltage Reference')).toEqual(['SOT-23 (1 K, 2 REF, 3 A)', 'SOT-23 (1 REF, 2 K, 3 A)', 'TO-92 (1 REF, 2 A, 3 K)']);
  });
});
