import { describe, expect, it } from 'vitest';
import { ipcFootprint, ipcRecords, ipcDefaults } from '../src/model/ipcFootprint';
import { makePart, partChecks } from '../src/model/partPackage';
import { SymbolBuilder } from '../src/formats/synthetic/demoLib';

/** A connector stands on pegs too: their holes have no number, and the check of a part's pins against its pads leaves them out. */
describe('a part with holes for pegs (26.273)', () => {
  const spec = { ...ipcDefaults('CHIP'), pins: 2 }, fp = ipcFootprint(spec);
  const part = (pegs: number) => {
    const pads = [...fp.pads, ...Array.from({ length: pegs }, (_, k) => ({ name: '', x: 0, y: 3 + 2 * k, w: 1, h: 1, shape: 'round' as const, hole: 1, plated: false }))];
    const s = new SymbolBuilder('KN-PEG2', 'Two contacts on two pegs').pin('1', 'A', [0, 0], 2, 20).pin('2', 'B', [0, -10], 2, 20).designator('J?', [0, 10]).comment('KN-PEG2', [0, -20]).footprint(fp.name, '');
    return makePart({ mpn: 'KN-PEG2', maker: 'Konium (test)', device: 'KN-PEG', description: 'Two contacts', packageName: 'two contacts', from: 'datasheet', symbol: { libRef: 'KN-PEG2', description: '', parts: 1, bags: s.bags },
      footprint: { name: fp.name, description: '', height: '40mil', records: ipcRecords({ ...fp, pads }, spec) }, pins: [{ number: '1', name: 'A', type: 'passive' }, { number: '2', name: 'B', type: 'passive' }],
      datasheet: { url: '', title: '', sha256: '', pages: 0, pinPages: [], packagePages: [] }, app: '26.273', by: 'test', at: new Date(0) });
  };
  it('counts the pads that have a number, and asks no pin for the others', () => {
    for (const n of [0, 2]) {
      const p = part(n), text = partChecks(p).map((c) => c.text);
      expect(p.record.package.pins).toBe(2);
      expect(text.some((t) => /no pin/.test(t))).toBe(false);
      expect(text.some((t) => /Every one of its 2 pins has its pad, and every pad its pin/.test(t))).toBe(true);
    }
  });
});
