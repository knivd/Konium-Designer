/**
 * 26.269: a library's footprint goes out with a design whether it was opened here or not. (One read
 * from a file is made into a document the first time it is shown; the EAGLE, DipTrace and EasyEDA Pro
 * files left out those that had not been, and the parts with them had no package.)
 */
import { describe, expect, it } from 'vitest';
import { EXPORTERS } from '../src/formats/exporters';
import { load } from '../src/formats/registry';
import { demoFiles } from '../src/formats/synthetic/demo';
import type { PcbDocument } from '../src/model/pcb';
import type { PcbLibDocument } from '../src/model/pcbLib';
import type { SchDocument } from '../src/model/sch';

const doc = (name: string) => load(demoFiles().find((f) => f.name === name)!.bytes, name);

describe('footprints of the libraries in an export', () => {
  for (const id of ['kicad', 'eagle', 'eagle7', 'diptrace', 'easyedapro']) {
    it(`${id}: LED0805, which only a sheet's part has, is there though the library was not opened`, async () => {
      const lib = doc('Demo.PcbLib') as PcbLibDocument; expect(lib.footprints.every((f) => f.loaded === false)).toBe(true);
      const r = await EXPORTERS.find((e) => e.id === id)!.run({ name: 'Demo', sheets: ['Demo.SchDoc', 'Symbols.SchDoc', 'Child.SchDoc'].map((n) => ({ name: n, doc: doc(n) as SchDocument })), board: doc('Demo.PcbDoc') as PcbDocument, schLibs: [], pcbLibs: [lib], hierarchyMode: 0, variables: [] });
      expect(r.files.length + (r.packs?.length ?? 0)).toBeGreaterThan(0);
      expect(r.messages.filter((m) => /nor in the project's PCB libraries/.test(m.message))).toEqual([]);
    });
  }
});
