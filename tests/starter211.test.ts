/**
 * R22, in work: the starter library's packages. Each is a maker's part by its own dimensions, and
 * its footprint is what the IPC-7351B generator makes of them.
 */
import { describe, expect, it } from 'vitest';
import { SHARED_PACKAGES, STARTER_PACKAGES, footprintName, packagesOf, sharedPackage, starterSpec } from '../src/model/starter/packages';
import { kindFootprint, sharedFootprint, starterFootprints } from '../src/model/starter/footprints';
import { ALL_PACKAGES } from '../src/model/starter/catalogue';
import { ROW_GAP, ipcFootprint, ipcName } from '../src/model/ipcFootprint';
import { readPcbLib, writePcbLib } from '../src/formats/altium/pcblib';
import { readSchLib } from '../src/formats/altium/schlib';
import { STARTER_DEFAULTS, STARTER_DIODES_LIB, STARTER_PASSIVES_LIB, STARTER_PCB_LIB, diodeSymbols, kindChoices, passiveSymbols, polarisedChoices } from '../src/model/starter/symbols';
import { isStarterLibrary, starterPcbLib, starterSchLibs } from '../src/model/starter/library';
import { FEATURES, STAGE } from '../src/core/release';
import { PAGES } from '../src/app/settingsSchema';
import { DEFAULTS } from '../src/core/settings';

describe('the starter library\'s packages (R22)', () => {
  it('each names where its dimensions were read, and has dimensions that are a part\'s', () => {
    for (const p of STARTER_PACKAGES) {
      expect(p.source.length, p.name).toBeGreaterThan(20);
      if (p.can) continue;
      for (const r of [p.length, p.width, p.term]) { expect(r.min, p.name).toBeGreaterThan(0); expect(r.max, p.name).toBeGreaterThanOrEqual(r.min); }
      expect(p.length.min, p.name).toBeGreaterThan(p.width.max * 0.9);
      // (two terminations and something between them)
      expect(p.term.max * 2, `${p.kind} ${p.name}`).toBeLessThan(p.length.min);
      expect(p.height, p.name).toBeGreaterThan(0.2);
    }
    expect(packagesOf('resistor').map((p) => p.name)).toEqual(['0201', '0402', '0603', '0805', '1206', '1210', '2010', '2512']);
    expect(packagesOf('capacitor').map((p) => p.name)).toEqual(['0201', '0402', '0603', '0805', '1206', '1210', '1812']);
    expect(packagesOf('tantalum').map((p) => p.metric)).toEqual(['3216-18', '3528-21', '6032-28', '7343-31', '7343-43']);
    expect(packagesOf('inductor').map((p) => p.name)).toEqual(['0603', '0805']);
    expect(packagesOf('aluminium').map((p) => p.name)).toEqual(['Can 4x5.4', 'Can 5x5.4', 'Can 6.3x5.4', 'Can 6.3x7.7', 'Can 8x6.2', 'Can 8x10.2', 'Can 10x10.2']);
  });

  it('an aluminium can stands on the lands its maker recommends, pad 1 its positive, and is drawn as a can on its base', () => {
    for (const p of packagesOf('aluminium')) {
      const c = p.can!, base = (p.length.min + p.length.max) / 2;
      expect(c.diameter, p.name).toBeLessThan(base); expect(c.over, p.name).toBeGreaterThan(base);
      // (the lands reach past the terminals' ends, and are wider than a terminal)
      expect(c.lands.gap + 2 * c.lands.length, p.name).toBeGreaterThanOrEqual(c.over); expect(c.lands.width, p.name).toBeGreaterThan(c.lead);
      expect(`${p.source} ${c.landsSource}`, p.name).toMatch(/Panasonic.*S series.*Panasonic.*land pattern/);
    }
    const lib = readPcbLib(writePcbLib([kindFootprint(packagesOf('aluminium')[0]!)], 'x.PcbLib'), 'x.PcbLib'), f = lib.footprints[0]!;
    expect(f.name).toBe('CAPAE430X540');
    const pads = f.prims.flatMap((q) => (q.kind === 'pad' ? [q] : []));
    expect(pads.map((q) => [q.name, Math.round(q.at.x / 393.70079) / 1000, Math.round(q.top.w / 393.70079) / 1000, Math.round(q.top.h / 393.70079) / 1000])).toEqual([['1', -1.75, 2.5, 1.6], ['2', 1.75, 2.5, 1.6]]);
    // A base, the can in three parts with its groove, its top, the mark over the negative terminal, and two terminals
    expect(f.prims.filter((q) => q.kind === 'body')).toHaveLength(8);
    expect(kindFootprint(packagesOf('aluminium')[6]!).description).toMatch(/a 10 mm can on a 10\.3 mm base, 10\.5 mm high; pad 1 the positive; the lands its maker recommends/);
  });

  it('a resistor and a capacitor of one size are two footprints, each named as IPC-7351B names it', () => {
    const name = (kind: 'resistor' | 'capacitor' | 'tantalum' | 'inductor', n: string) => ipcName(starterSpec(packagesOf(kind).find((p) => p.name === n)!));
    expect(name('resistor', '0603')).toBe('RESC1608X55N');
    expect(name('capacitor', '0603')).toBe('CAPC1608X90N');
    expect(name('resistor', '0402')).toBe('RESC1005X40N');
    expect(name('capacitor', '0805')).toBe('CAPC2013X135N');
    expect(name('tantalum', 'Case A')).toBe('CAPMP3216X180N');
    expect(name('inductor', '0603')).toBe('INDC1608X95N');
    expect(new Set(STARTER_PACKAGES.map(footprintName)).size).toBe(STARTER_PACKAGES.length);
  });

  it('every footprint is two lands that hold the part: the terminations on them, a gap between, a courtyard round', () => {
    for (const p of STARTER_PACKAGES.filter((q) => !q.can)) {
      const fp = ipcFootprint(starterSpec(p)), [a, b] = fp.pads, tag = `${p.kind} ${p.name}`;
      expect(fp.pads, tag).toHaveLength(2);
      expect(a!.y, tag).toBeCloseTo(b!.y, 6);
      expect(a!.x, tag).toBeCloseTo(-b!.x, 6);
      const outer = Math.abs(a!.x) + a!.w / 2, inner = Math.abs(a!.x) - a!.w / 2;
      // The lands reach past the part's ends at its longest, and in under its terminations at their shortest
      expect(outer * 2, tag).toBeGreaterThanOrEqual(p.length.max);
      expect(inner * 2, tag).toBeLessThanOrEqual(p.length.min - 2 * p.term.min + 1e-6);
      // …and leave a gap (no land under the middle of the part); as wide as the termination or nearly
      expect(inner * 2, tag).toBeGreaterThan(0.15);
      expect(a!.h, tag).toBeGreaterThan((p.termWidth ?? p.width).min * 0.8);
      expect(fp.courtyard.w, tag).toBeGreaterThan(outer * 2);
      expect(fp.courtyard.h, tag).toBeGreaterThanOrEqual(Math.max(a!.h, p.width.max));
    }
  });

  it('the 0603 resistor\'s lands are near what the trade uses for it', () => {
    const fp = ipcFootprint(starterSpec(packagesOf('resistor').find((p) => p.name === '0603')!));
    const [a] = fp.pads, overall = (Math.abs(a!.x) + a!.w / 2) * 2, gap = (Math.abs(a!.x) - a!.w / 2) * 2;
    // (IPC-7351B, nominal: about 0.95 by 0.95 lands, 2.6 overall, a gap of about 0.7)
    expect(overall).toBeGreaterThan(2.2); expect(overall).toBeLessThan(3.0);
    expect(gap).toBeGreaterThan(0.5); expect(gap).toBeLessThan(1.0);
    expect(a!.h).toBeGreaterThan(0.8); expect(a!.h).toBeLessThan(1.1);
  });
});

/** What each package's maker suggests for its lands (mm): a lead's land along the lead and across it, and the pattern's length over the leads' rows. For comparison only. */
const MAKERS: Record<string, [number, number, number]> = {
  SMA: [2.50, 1.70, 6.50], SMB: [2.50, 2.30, 6.80], SMC: [2.50, 3.30, 9.40], 'SOD-123': [0.90, 0.95, 4.05], 'SOD-323': [0.59, 0.45, 2.70], 'SOD-523': [0.60, 0.70, 2.00],
  'SOD-80': [1.30, 1.70, 4.70], 'SOD-882': [0.40, 0.70, 1.10], 'SOT-23': [0.90, 0.80, 2.90], 'SOT-25': [0.80, 0.55, 3.20], 'SOT-26': [0.80, 0.55, 3.20], 'SOT-28': [0.90, 0.45, 3.10],
  'SC-70': [0.60, 0.47, 2.50], 'SC-70-5': [0.60, 0.42, 2.50], 'SC-70-6': [0.60, 0.42, 2.50], 'SOT-523': [0.51, 0.40, 1.80], 'SOT-563': [0.67, 0.30, 1.94], 'SOT-223': [1.60, 1.20, 8.00], DPAK: [2.60, 1.06, 10.70], D2PAK: [3.50, 1.10, 15.99],
  // (SC-75's own maker's lands were not read: it is held against SOT-523's, an outline of the same size)
  'SC-75': [0.51, 0.40, 1.80],
};

describe('the packages that kinds of part share (R22)', () => {
  it('each is one package under one name, found by the other names it goes by, with where its dimensions were read', () => {
    expect(SHARED_PACKAGES.map((p) => p.name)).toEqual(['SMA', 'SMB', 'SMC', 'SOD-123', 'SOD-323', 'SOD-523', 'SOD-80', 'SOD-882', 'SOT-23', 'SOT-25', 'SOT-26', 'SOT-28', 'SC-70', 'SC-70-5', 'SC-70-6', 'SC-75', 'SOT-523', 'SOT-563', 'SOT-223', 'DPAK', 'D2PAK',
      'SOT-89', 'SOIC-8', 'SOIC-14', 'SOIC-16', 'SOIC-16W', 'SOIC-20W', 'SOIC-24W', 'SOIC-28W', 'TSSOP-8', 'TSSOP-14', 'TSSOP-16', 'TSSOP-20', 'TSSOP-24', 'TSSOP-28', 'MSOP-8', 'MSOP-10', 'SSOP-16', 'SSOP-20', 'SSOP-24', 'SSOP-28', 'TQFP-32', 'LQFP-48', 'LQFP-64', 'LQFP-100', 'QFN-16', 'QFN-24', 'QFN-32']);
    const names = SHARED_PACKAGES.flatMap((p) => [p.name, ...p.also]).map((n) => n.toUpperCase());
    expect(new Set(names).size).toBe(names.length);
    for (const p of SHARED_PACKAGES) { expect(p.source, p.name).toMatch(/^(Diodes Incorporated, .*Rev\. \d{4}-\d\d-\d\d|(Nexperia|NXP), package information .* \d{4}|Renesas, package outline drawing .*Rev\. \d, \d+\/\d\d|Analog Devices, package outline .*)$/); expect(!!p.spec !== !!p.layout, p.name).toBe(true); }
    expect(sharedPackage('SOT-416')?.name).toBe('SC-75');
    expect(sharedPackage('TO-263')?.name).toBe('D2PAK');
    expect(sharedPackage('sot-23-5')?.name).toBe('SOT-25');
    expect(sharedPackage('DO-214AA')?.name).toBe('SMB');
    expect(sharedPackage('MiniMELF')?.name).toBe('SOD-80');
    expect(sharedPackage('SOT-323')?.name).toBe('SC-70');
    expect(sharedPackage('TO-252')?.name).toBe('DPAK');
    expect(sharedPackage('0603')).toBeUndefined();
  });

  it('every one has a land for each pin, near what its maker suggests, with room between neighbouring lands', () => {
    // (the discrete packages are held against their makers' suggestions; the ICs' lands are checked by their own test)
    expect(Object.keys(MAKERS).every((n) => SHARED_PACKAGES.some((p) => p.name === n))).toBe(true);
    for (const p of SHARED_PACKAGES) {
      const { fp } = sharedFootprint(p), lead = fp.pads[0]!, maker = MAKERS[p.name];
      // (a pad may be in two pieces under one name: SOT-89's middle lead and its tab)
      expect(fp.pads.length, p.name).toBeGreaterThanOrEqual(p.pins);
      expect(new Set(fp.pads.map((q) => q.name)).size, p.name).toBe(p.pins);
      if (maker) {
        const [along, across, over] = maker;
        const overall = Math.max(...fp.pads.map((q) => q.x + q.w / 2)) - Math.min(...fp.pads.map((q) => q.x - q.w / 2));
        // (IPC-7351B's nominal lands are longer at the toe and the heel than a maker's least; a moulded diode's reach further under it and less beyond)
        expect(Math.abs(overall - over), `${p.name}: ${overall.toFixed(2)} over the rows against ${over}`).toBeLessThan(1.0);
        expect(Math.abs(lead.h - across), `${p.name}: a land ${lead.h} wide against ${across}`).toBeLessThan(0.35);
        expect(lead.w, p.name).toBeGreaterThan(along * 0.75);
      }
      // No two lands of a row nearer than the least gap, none nearer than 0.15 mm any way (a quad package's corner), and none on another
      for (const a of fp.pads) for (const b of fp.pads) {
        if (a === b || a.name === b.name) continue;
        const dx = Math.abs(a.x - b.x) - (a.w + b.w) / 2, dy = Math.abs(a.y - b.y) - (a.h + b.h) / 2;
        if (dx > 0 && dy > 0) expect(Math.hypot(dx, dy), `${p.name}: lands ${a.name} and ${b.name}, corner to corner`).toBeGreaterThanOrEqual(0.15);
        else expect(Math.max(dx, dy), `${p.name}: lands ${a.name} and ${b.name}`).toBeGreaterThanOrEqual(ROW_GAP - 1e-6);
      }
      expect(fp.height, p.name).toBeGreaterThan(0.4);
    }
  });

  it('the pads stand where the package has its leads', () => {
    const pad = (name: string, n: string) => sharedFootprint(sharedPackage(name)!).fp.pads.find((q) => q.name === n)!;
    // SOT-23: 1 and 2 on one side, 3 alone on the other, opposite the middle
    expect([pad('SOT-23', '1').x < 0, pad('SOT-23', '2').x < 0, pad('SOT-23', '3').x > 0]).toEqual([true, true, true]);
    expect(pad('SOT-23', '1').y).toBeCloseTo(0.95, 6); expect(pad('SOT-23', '2').y).toBeCloseTo(-0.95, 6); expect(pad('SOT-23', '3').y).toBeCloseTo(0, 6);
    // SOT-25: 1, 2, 3 on one side; 4 and 5 at the ends of the other
    expect(['1', '2', '3'].every((n) => pad('SOT-25', n).x < 0) && ['4', '5'].every((n) => pad('SOT-25', n).x > 0)).toBe(true);
    expect(pad('SOT-25', '4').y).toBeCloseTo(-0.95, 6); expect(pad('SOT-25', '5').y).toBeCloseTo(0.95, 6);
    // SOT-28: four a side at 0.65 mm, counted round
    expect(pad('SOT-28', '1').y - pad('SOT-28', '2').y).toBeCloseTo(0.65, 6);
    expect(pad('SOT-28', '8').y).toBeCloseTo(pad('SOT-28', '1').y, 6);
    expect(pad('SOT-28', '1').h).toBeCloseTo(0.45, 6);
    // SOT-223 and DPAK: the tab is the wide land opposite the leads
    expect(pad('SOT-223', '4').h).toBeGreaterThan(3 * pad('SOT-223', '1').h); expect(pad('SOT-223', '4').x).toBeGreaterThan(0);
    // (the power packages are on their maker's lands: the tab's land as its sheet draws it, the part in the middle of them)
    expect([pad('DPAK', '2').w, pad('DPAK', '2').h, pad('DPAK', '1').w, pad('DPAK', '1').h]).toEqual([5.7, 5.632, 2.6, 1.06]);
    expect([pad('D2PAK', '2').w, pad('D2PAK', '2').h, pad('D2PAK', '1').w, pad('D2PAK', '1').h, pad('D2PAK', '1').y]).toEqual([7.01, 10.41, 3.5, 1.1, 2.54]);
    for (const n of ['DPAK', 'D2PAK']) { const b = sharedFootprint(sharedPackage(n)!).fp.body; expect(b.x! > 0 && b.x! + b.w / 2 < pad(n, '2').x + pad(n, '2').w / 2, n).toBe(true); }
    expect(pad('DPAK', '2').h).toBeGreaterThan(5); expect(pad('DPAK', '2').x).toBeGreaterThan(0); expect(pad('DPAK', '1').y).toBeCloseTo(2.286, 6); expect(pad('DPAK', '3').y).toBeCloseTo(-2.286, 6);
    // A diode's package: pad 1, the cathode, on the left; SOD-882's two lands are its maker's own
    for (const p of SHARED_PACKAGES.filter((q) => q.polarised)) expect(pad(p.name, '1').x, p.name).toBeLessThan(0);
    const dfn = sharedFootprint(sharedPackage('SOD-882')!).fp.pads;
    expect(dfn.map((q) => [q.x, q.w, q.h])).toEqual([[-0.35, 0.4, 0.7], [0.35, 0.4, 0.7]]);
  });

  it('the footprints make a library that reads back, each with its 3D body', () => {
    const defs = starterFootprints();
    expect(defs).toHaveLength(STARTER_PACKAGES.length + ALL_PACKAGES.length);
    expect(new Set(defs.map((d) => d.name)).size).toBe(defs.length);
    for (const d of defs) { expect(d.records.length, d.name).toBeGreaterThan(8); expect(d.description, d.name).toMatch(/Dimensions: /); }
    const lib = readPcbLib(writePcbLib(defs, 'Konium Footprints.PcbLib'), 'Konium Footprints.PcbLib');
    expect(lib.footprints.map((f) => f.name).sort()).toEqual(defs.map((d) => d.name).sort());
    for (const f of lib.footprints) {
      expect(f.prims.filter((q) => q.kind === 'pad').length, f.name).toBeGreaterThanOrEqual(/^(HDR1X1|Hole|Fiducial|Test Point)/.test(f.name) ? 1 : 2);
      // (a hole, a fiducial mark and a test point are of the board itself: no body)
      if (!/^(Hole|Fiducial|Test Point)/.test(f.name)) expect(f.prims.filter((q) => q.kind === 'body').length, `${f.name}: 3D bodies`).toBeGreaterThanOrEqual(2);
    }
  });
});

describe('the starter library\'s symbols (R22)', () => {
  const footprints = new Set(starterFootprints().map((d) => d.name));
  const models = (lib: ReturnType<typeof readSchLib>, libRef: string) => lib.symbols.find((c) => c.libRef === libRef)!.bags.filter((b) => b.get('RECORD') === '45' && b.get('MODELTYPE') === 'PCBLIB')
    .map((b) => ({ name: b.get('MODELNAME') ?? '', description: b.get('DESCRIPTION') ?? '', current: b.bool('ISCURRENT') }));

  it('one symbol for each kind of part, with a footprint model for every package it may have, each found in the footprint library', () => {
    const [passives, diodes] = starterSchLibs().map((f) => readSchLib(f.bytes, f.name));
    expect(passives!.symbols.map((c) => c.libRef).slice(0, 4)).toEqual(['Resistor', 'Capacitor', 'Polarised Capacitor', 'Inductor']);
    expect(diodes!.symbols.map((c) => c.libRef)).toEqual(['Diode', 'Schottky Diode', 'Zener Diode', 'TVS Diode', 'TVS Diode Bidirectional', 'LED', 'Photodiode', 'RGB LED', 'Dual Diode Series', 'Dual Diode Common Cathode', 'Dual Diode Common Anode', 'Bridge Rectifier']);
    // The package's name is the model's description; its footprint's name the model's
    expect(models(passives!, 'Resistor').slice(0, 8).map((m) => [m.description, m.name])).toEqual(kindChoices('resistor').map((c) => [c.package, c.footprint]));
    expect(models(passives!, 'Resistor').map((m) => m.description)).toEqual(['0201', '0402', '0603', '0805', '1206', '1210', '2010', '2512', 'Axial 3.4 mm', 'Axial 6.3 mm', 'Axial 9 mm', 'Axial 11.5 mm', 'Axial 15.5 mm']);
    expect(models(passives!, 'Capacitor').find((m) => m.current)?.name).toBe('CAPC1608X90N');
    expect(models(passives!, 'Polarised Capacitor').map((m) => m.description)).toEqual(['Case A', 'Case B', 'Case C', 'Case D', 'Case E', 'Can 4x5.4', 'Can 5x5.4', 'Can 6.3x5.4', 'Can 6.3x7.7', 'Can 8x6.2', 'Can 8x10.2', 'Can 10x10.2',
      'Radial 5 mm', 'Radial 6.3 mm', 'Radial 8 mm', 'Radial 10 mm', 'Radial 12.5 mm', 'Radial 16 mm']);
    expect(models(passives!, 'Polarised Capacitor').slice(0, 12).map((m) => m.name)).toEqual(polarisedChoices().map((c) => c.footprint));
    expect(models(passives!, 'Inductor').map((m) => [m.description, m.name, m.current])).toEqual([['0603', 'INDC1608X95N', true], ['0805', 'INDC2013X145N', false]]);
    expect(models(diodes!, 'Diode').map((m) => m.name)).toEqual(['SOD-123', 'SOD-323', 'SOD-523', 'SOD-882', 'SOD-80', 'SMA', 'SMB', 'SMC', 'SOT-23', 'SC-70', 'DO-35', 'DO-41']);
    expect(models(diodes!, 'TVS Diode').map((m) => m.name)).toEqual(['SOD-123', 'SOD-323', 'SOD-523', 'SOD-882', 'SOD-80', 'SMA', 'SMB', 'SMC', 'DO-35', 'DO-41']);
    for (const lib of [passives!, diodes!]) for (const c of lib.symbols) {
      const ms = models(lib, c.libRef);
      // (a kind with no usual package yet has no footprint model: its footprint is the user's to add)
      if (!ms.length) { expect(['Photodiode', 'RGB LED', 'Bridge Rectifier', 'Potentiometer', 'Trimmer', 'Thermistor NTC', 'Thermistor PTC', 'Varistor', 'Variable Capacitor', 'Resistor Array 4', 'Ferrite Bead', 'Transformer', 'Common-Mode Choke', 'Fuse', 'Resettable Fuse'], c.libRef).toContain(c.libRef); continue; }
      expect(ms.filter((m) => m.current), c.libRef).toHaveLength(1);
      for (const m of ms) expect(footprints.has(m.name), `${c.libRef}: ${m.name}`).toBe(true);
    }
  });

  it('a new part comes with the package Preferences name, and is drawn the way they say', () => {
    const made = (d: Partial<typeof STARTER_DEFAULTS>) => readSchLib(starterSchLibs('european', { ...STARTER_DEFAULTS, ...d })[0]!.bytes, STARTER_PASSIVES_LIB);
    expect(models(made({ resistor: '0805' }), 'Resistor').find((m) => m.current)?.description).toBe('0805');
    expect(models(made({ capacitor: '1206' }), 'Capacitor').find((m) => m.current)?.description).toBe('1206');
    expect(models(made({ tantalum: 'Can 6.3x7.7' }), 'Polarised Capacitor').find((m) => m.current)?.name).toBe('CAPAE660X800');
    // (a package the kind does not have: the first it has)
    expect(models(made({ resistor: 'SOT-23' }), 'Resistor').find((m) => m.current)?.description).toBe('0201');
    const kinds = (style: 'european' | 'american') => passiveSymbols(style)[0]!.bags.map((b) => b.get('RECORD'));
    // The resistor: a rectangle one way, a zigzag (a polyline) the other
    expect(kinds('european').filter((r) => r === '14')).toHaveLength(1);
    expect(kinds('american').filter((r) => r === '14')).toHaveLength(0);
    expect(kinds('american').filter((r) => r === '6')).toHaveLength(1);
    expect(passiveSymbols('american').map((s) => s.libRef)[2]).toMatch(/^Polari.ed Capacitor$/);
  });

  it('a part\'s value is its Value, shown as its comment; a diode\'s cathode is pin 1, as pad 1 of its packages is', () => {
    for (const s of passiveSymbols().slice(0, 4)) {
      const p = s.bags.filter((b) => b.get('RECORD') === '41');
      expect(p.find((b) => b.get('NAME') === 'Comment')?.get('TEXT'), s.libRef).toBe('=Value');
      expect(p.find((b) => b.get('NAME') === 'Value')?.get('TEXT'), s.libRef).toMatch(/^\d+[kKnuµ]$/);
      expect(s.bags.filter((b) => b.get('RECORD') === '2').map((b) => b.get('DESIGNATOR')).sort(), s.libRef).toEqual(['1', '2']);
    }
    for (const s of diodeSymbols().slice(0, 5)) {
      const pins = s.bags.filter((b) => b.get('RECORD') === '2').map((b) => [b.get('DESIGNATOR'), b.get('NAME')]);
      expect(pins.sort(), s.libRef).toEqual([['1', 'K'], ['2', 'A']]);
    }
  });

  it('is three libraries the program makes, known as its own, planned until its release, with a page in Preferences', () => {
    expect(starterSchLibs().map((f) => f.name).slice(0, 2)).toEqual([STARTER_PASSIVES_LIB, STARTER_DIODES_LIB]);
    expect(starterPcbLib().name).toBe(STARTER_PCB_LIB);
    expect([STARTER_PASSIVES_LIB, STARTER_DIODES_LIB, STARTER_PCB_LIB, 'My Parts.SchLib', 'Demo.SchLib'].map(isStarterLibrary)).toEqual([true, true, true, false, false]);
    expect(FEATURES.starterLibrary).toEqual({ stage: 22, name: 'Starter library' });
    expect(FEATURES.starterLibrary.stage > STAGE || STAGE >= 22).toBe(true);
    const page = PAGES.find((p) => p.id === 'dm-starter')!;
    expect(page.feature).toBe('starterLibrary');
    expect(page.sections.flatMap((s) => s.fields.map((f) => f.key))).toEqual(['starterSymbols', 'starterResistor', 'starterCapacitor', 'starterInductor', 'starterTantalum', 'starterDiode', 'starterTransistor']);
    expect([DEFAULTS.starterSymbols, DEFAULTS.starterResistor, DEFAULTS.starterCapacitor, DEFAULTS.starterInductor, DEFAULTS.starterTantalum, DEFAULTS.starterDiode]).toEqual(['european', '0603', '0603', '0603', 'Case A', 'SOD-123']);
  });
});

