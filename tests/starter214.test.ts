/**
 * R22 (26.214): makers' connectors; finding a part by its name, its value and its package; the starter
 * footprints as parts of the parts library, published by Konium Designer and unverified until checked.
 */
import { describe, expect, it } from 'vitest';
import { readSchLib } from '../src/formats/altium/schlib';
import { readPcbLib } from '../src/formats/altium/pcblib';
import { SR } from '../src/model/sch';
import { partRecords } from '../src/model/schPlace';
import { applyChoice, findPart, looksLikeValue, wordsFind } from '../src/model/partSearch';
import { packageNamed } from '../src/model/starter/catalogue';
import { CONNECTOR_PACKAGES } from '../src/model/starter/throughHole';
import { packageFootprint, sharedFootprint, starterFootprints } from '../src/model/starter/footprints';
import { starterSchLibs } from '../src/model/starter/library';
import { STARTER_BY, STARTER_PUBLISHER, sourceLink, starterKey, starterNumber, starterParts } from '../src/model/starter/published';
import { CONTRIBUTOR, KEY_FORMAT, LIBRARY_LICENCE, readEntry, recordProblems, standing } from '../src/model/worldLibrary';
import { partChecks, partFootprint, partSymbol } from '../src/model/partPackage';

const libs = Object.fromEntries(starterSchLibs().map((f) => [f.name, readSchLib(f.bytes, f.name)]));
const symbol = (lib: string, libRef: string) => libs[lib]!.symbols.find((s) => s.libRef === libRef)!;
const fp = (n: string) => sharedFootprint(packageNamed(n)!).fp;

describe('makers\' connectors (26.214)', () => {
  it('JST XH and PH headers of 2 to 16 circuits and a screw terminal, each on its maker\'s hole', () => {
    expect(CONNECTOR_PACKAGES).toHaveLength(31);
    expect([CONNECTOR_PACKAGES[0]!.name, CONNECTOR_PACKAGES[14]!.name, CONNECTOR_PACKAGES[15]!.name, CONNECTOR_PACKAGES[29]!.name, CONNECTOR_PACKAGES[30]!.name]).toEqual(['JST XH 2', 'JST XH 16', 'JST PH 2', 'JST PH 16', 'Screw Terminal 5.08 mm 2']);
    const xh = fp('JST XH 4'), ph = fp('JST PH 3');
    // XH: 2.5 mm apart, the housing 2.45 mm beyond the end posts (A + 4.9) and 5.75 mm deep, the posts 2.35 mm from its back
    expect(xh.pads.map((q) => [q.name, q.x, q.y, q.hole])).toEqual([['1', 0, 3.75, 0.95], ['2', 0, 1.25, 0.95], ['3', 0, -1.25, 0.95], ['4', 0, -3.75, 0.95]]);
    expect([xh.body.w, xh.body.h, xh.body.x, xh.height]).toEqual([5.75, 12.4, 0.52, 7]);
    // PH: 2.0 mm apart, A + 3.9 long, 4.5 mm deep
    expect(ph.pads.map((q) => [q.y, q.hole, q.w])).toEqual([[2, 0.75, 1.45], [0, 0.75, 1.45], [-2, 0.75, 1.45]]);
    expect([ph.body.w, ph.body.h, ph.height]).toEqual([4.5, 7.9, 6]);
    expect(fp('Screw Terminal 5.08 mm 2').pads.map((q) => [q.y, q.hole, q.w])).toEqual([[2.54, 1.3, 2], [-2.54, 1.3, 2]]);
    expect([packageNamed('B4B-XH-A')?.name, packageNamed('B2B-PH-K-S')?.name, packageNamed('MKDS 1,5/2-5,08')?.name]).toEqual(['JST XH 4', 'JST PH 2', 'Screw Terminal 5.08 mm 2']);
    expect(packageFootprint(packageNamed('JST XH 4')!).description).toMatch(/its maker's hole \(0\.9 to 1\.0 mm\).*JST, XH connector/);
  });

  it('a header symbol of 2 to 16 pins also comes as a JST header; the sockets come by their contacts\' names, without a footprint', () => {
    const models = (libRef: string) => symbol('Konium Connectors.SchLib', libRef).bags.filter((b) => b.get('RECORD') === '45' && b.get('MODELTYPE') === 'PCBLIB').map((b) => b.get('MODELNAME'));
    expect([models('Header 1x4'), models('Header 1x1'), models('Header 1x17'), models('Header 2x4'), models('Screw Terminal 2')]).toEqual([['HDR1X4', 'JST XH 4', 'JST PH 4'], ['HDR1X1'], ['HDR1X17'], ['HDR2X4'], ['Screw Terminal 5.08 mm 2']]);
    expect(libs['Konium Connectors.SchLib']!.symbols.map((s) => s.libRef).slice(85)).toEqual(['Screw Terminal 2', 'USB-C Receptacle', 'USB-A Receptacle', 'USB-B Receptacle', 'USB Micro-B Receptacle', 'microSD Socket', 'SD Socket', 'RJ45 Jack']);
    const pins = (libRef: string) => symbol('Konium Connectors.SchLib', libRef).bags.filter((b) => b.get('RECORD') === '2').map((b) => `${b.get('DESIGNATOR')}=${b.get('NAME')}`);
    expect(pins('USB-A Receptacle')).toEqual(['1=VBUS', '2=D-', '3=D+', '4=GND', 'S=SHIELD']);
    expect(pins('USB-C Receptacle')).toHaveLength(17); expect(pins('USB-C Receptacle').filter((p) => p.endsWith('=VBUS'))).toEqual(['A4=VBUS', 'A9=VBUS', 'B4=VBUS', 'B9=VBUS']);
    expect(pins('microSD Socket').slice(0, 8)).toEqual(['1=DAT2', '2=CD/DAT3', '3=CMD', '4=VDD', '5=CLK', '6=VSS', '7=DAT0', '8=DAT1']);
    for (const n of ['USB-C Receptacle', 'SD Socket', 'RJ45 Jack']) expect(models(n), n).toEqual([]);
  });
});

describe('finding a part by its name, its value and its package (26.214)', () => {
  const res = symbol('Konium Passives.SchLib', 'Resistor'), npn = symbol('Konium Transistors.SchLib', 'NPN'), led = symbol('Konium Diodes.SchLib', 'LED'), amp = symbol('Konium Analogue.SchLib', 'Op-Amp Dual');

  it('a word that reads as a value is one; a size or a part number is not', () => {
    expect(['10k', '4k7', '100n', '4.7u', '1M', '0R', '2.2', '22p'].map(looksLikeValue)).toEqual(Array(8).fill(true));
    expect(['0603', '555', 'sot-23', 'npn', '10', 'k'].map(looksLikeValue)).toEqual(Array(6).fill(false));
  });

  it('"10k 0603" is the resistor with that value in that package; a package it does not come in finds nothing', () => {
    expect(findPart('10k 0603', res)).toEqual({ model: 2, footprint: 'RESC1608X55N', value: '10k' });
    expect(findPart('resistor 4k7 0805', res)).toEqual({ model: 3, footprint: 'RESC2013X60N', value: '4k7' });
    expect(findPart('res axial 6.3 mm 1M', res)).toEqual({ model: 9, footprint: 'Axial 6.3 mm', value: '1M' });
    expect(findPart('', res)).toEqual({}); expect(findPart('resistor', res)).toEqual({});
    expect(findPart('10k sot-23', res)).toBeNull(); expect(findPart('capacitor', res)).toBeNull();
    // A part without a Value takes no value: the word must be of its name
    expect(findPart('npn 10k', npn)).toBeNull();
    expect(findPart('npn sot-223', npn)).toMatchObject({ model: 4, footprint: 'SOT-223' });
    // Another name a package goes by finds it; of two orders of one package the first; a package of several words is found whole
    expect(findPart('dual so-8', amp)).toMatchObject({ footprint: 'SOIC-8' }); expect(findPart('npn sot-89', npn)).toMatchObject({ model: 5 });
    expect(findPart('led 5 mm', led)).toMatchObject({ footprint: 'LED 5 mm' }); expect(findPart('to-92', npn)).toMatchObject({ footprint: 'TO-92' });
    // The library's name is among what the words are held against
    expect(findPart('passives resistor', res, 'Konium Passives.SchLib')).toEqual({});
    expect(wordsFind('sot 23', 'SOT-23 (TO-236), 3 pins')).toBe(true); expect(wordsFind('qfn 48', 'QFN-32')).toBe(false);
  });

  it('what is found is what is placed: that footprint model the one in use, that value its Value', () => {
    const items = partRecords({ libRef: res.libRef, bags: res.bags }, 'Konium Passives.SchLib', 1);
    applyChoice(items, findPart('4k7 1206', res)!);
    const fps = items.filter((i) => i.bag.int('RECORD') === SR.IMPLEMENTATION && i.bag.get('MODELTYPE') === 'PCBLIB');
    expect(fps.filter((i) => i.bag.bool('ISCURRENT')).map((i) => i.bag.get('DESCRIPTION'))).toEqual(['1206']);
    expect(items.find((i) => i.bag.int('RECORD') === SR.PARAMETER && i.bag.get('NAME') === 'Value')!.bag.get('TEXT')).toBe('4k7');
    // (the library's own symbol is as it was)
    expect(res.bags.find((b) => b.get('RECORD') === '41' && b.get('NAME') === 'Value')!.get('TEXT')).toBe('10k');
  });
});

describe('the starter footprints in the parts library (26.214)', () => {
  const at = new Date('2026-11-29T12:00:00Z'), parts = starterParts('26.214', at);

  it('every footprint is a part there: a number and a key of its own, a record the library takes, published by Konium Designer, unverified', () => {
    expect(parts).toHaveLength(starterFootprints().length);
    expect(parts).toHaveLength(224);
    expect(new Set(parts.map((p) => p.key)).size).toBe(parts.length);
    for (const p of parts) {
      expect(p.number).toBe(`KONIUM-${p.footprint}`);
      expect(KEY_FORMAT.test(p.key), p.number).toBe(true);
      expect(recordProblems(p.part.record), p.number).toEqual([]);
      expect(p.part.record).toMatchObject({ mpn: p.number, maker: STARTER_PUBLISHER, made: { by: STARTER_PUBLISHER, app: '26.214' } });
      // The note beside it is one the library reads back as it is: unverified, nobody having spoken
      expect(readEntry(JSON.parse(JSON.stringify(p.entry))), p.number).toEqual(p.entry);
      expect([p.entry.status, standing(p.entry), p.entry.by, p.entry.name, p.entry.licence, p.entry.revision]).toEqual(['unverified', 'unverified', STARTER_BY, STARTER_PUBLISHER, LIBRARY_LICENCE, 1]);
    }
    expect(CONTRIBUTOR.test(STARTER_BY)).toBe(true);
    expect([starterNumber('SOT-23'), starterKey('SOT-23'), starterKey('RESC1608X55N'), starterKey('Axial 6.3 mm'), starterKey('Hole M2.5')]).toEqual(['KONIUM-SOT-23', 'KONIUMSOT23', 'KONIUMRESC1608X55N', 'KONIUMAXIAL63MM', 'KONIUMHOLEM25']);
  });

  it('a part\'s files are the footprint itself and a box with a pin for each pad; its datasheet is the sheet the footprint was made from', () => {
    const sot = parts.find((p) => p.footprint === 'SOT-223')!, hdr = parts.find((p) => p.footprint === 'HDR2X5')!, r = parts.find((p) => p.footprint === 'RESC1608X55N')!;
    expect(partFootprint(sot.part)!.name).toBe('SOT-223');
    expect(readPcbLib(sot.part.pcblib, 'x.PcbLib').footprints[0]!.prims.filter((q) => q.kind === 'pad')).toHaveLength(4);
    expect(partSymbol(sot.part)!.bags.filter((b) => b.int('RECORD') === SR.PIN).map((b) => b.get('DESIGNATOR'))).toEqual(['1', '2', '3', '4']);
    expect(sot.part.record).toMatchObject({ device: 'SOT-223', package: { name: 'SOT-223', pins: 4, footprint: 'SOT-223', from: 'ipc' }, datasheet: { url: 'https://www.diodes.com/assets/Package-Files/SOT223.pdf' } });
    expect(hdr.part.record.pins).toHaveLength(10); expect(hdr.part.record.package.from).toBe('datasheet');
    expect(r.part.record).toMatchObject({ device: '0603 chip resistor', package: { from: 'ipc', pins: 2 } });
    expect(partChecks(sot.part).filter((c) => c.level === 'error')).toEqual([]);
    // Every source that is a maker's sheet has the link it was read at; a standard and the program's own have none
    const unlinked = [...new Set(parts.filter((p) => !p.part.record.datasheet.url).map((p) => p.part.record.datasheet.title))];
    expect(unlinked.sort()).toEqual(['ISO 273 (clearance holes, medium series) and ISO 7089 (plain washers)', 'Konium Designer', 'SMEMA fiducial mark design guidelines']);
    expect([sourceLink('Nexperia, package information SOT96-1 (SO8, MS-012), 15 September 2026'), sourceLink('Diodes Incorporated, package outline dimensions and suggested pad layout, TO252 (DPAK), Rev. 2022-05-10')])
      .toEqual(['https://assets.nexperia.com/documents/package-information/SOT96-1.pdf', 'https://www.diodes.com/assets/Package-Files/TO252-DPAK.pdf']);
  });
});
