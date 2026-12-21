/**
 * A footprint library whose footprint carries a STEP model, as libraries made in the desktop
 * software do: the demo's 0805 under the name CHIP-STEP with a 3D body that is a model file
 * embedded in the library (Library/Models). The model is a real STEP solid of this program's own
 * writing: a block of 2 × 1.25 mm, as thick as a new board (a bare board of that shape,
 * exported), centred on the footprint.
 *
 * For the checks that a footprint's model comes onto the board with it (tests/models239.test.ts,
 * the smoke test's 26.239 section).
 */
import { readPcbDoc } from '../../../src/formats/altium/pcbdoc';
import { newPcbDocBytes } from '../../../src/formats/altium/newBoard';
import { readPcbLib, writePcbLib } from '../../../src/formats/altium/pcblib';
import { demoFootprints } from '../../../src/formats/synthetic/demo';
import { setBoardShape } from '../../../src/model/pcbBoard';
import { exportStep } from '../../../src/formats/step/write';
import { parseStep } from '../../../src/formats/step/parse';
import { tessellateStep } from '../../../src/formats/step/tessellate';
import { compressModel, genericBodyRecord, modelEntry, modelFootprint } from '../../../src/model/genericBody';
import { listedModels } from '../../../src/model/modelCarry';
import { defaultBody } from '../../../src/model/bodies';
import { cfbPut, readCfb, writeCfb } from '../../../src/formats/cfb/cfb';
import { mm } from '../../../src/core/units';

/** The block as a STEP file. */
export async function blockStep(): Promise<Uint8Array> {
  const doc = readPcbDoc(newPcbDocBytes('Block.PcbDoc'), 'Block.PcbDoc');
  const o = doc.board.origin, at = (x: number, y: number) => ({ p: { x: o.x + mm(x), y: o.y + mm(y) } });
  setBoardShape(doc, [at(-1, -0.625), at(1, -0.625), at(1, 0.625), at(-1, 0.625)]).apply();
  return new TextEncoder().encode(await exportStep(doc));
}

export async function modelledLibrary(): Promise<{ bytes: Uint8Array; footprint: string; model: string; id: string }> {
  const step = await blockStep(), packed = await compressModel(step);
  const model = { name: 'Block.step', bytes: step, link: false };
  const spec = { ...defaultBody(), type: 'generic' as const, rot: [0, 0, 0] as [number, number, number], standoff: 0, model };
  // The listing, made as Place › 3D Body makes one (in a library of its own, to take it from)
  const scratch = readPcbLib(writePcbLib(demoFootprints()), 'Scratch.PcbLib');
  const entry = modelEntry(scratch.cfb.root, 'Library/', model, spec.rot, 0, packed);
  entry.change!.apply();
  const listed = listedModels(scratch.cfb.root, 'Library/').get(entry.id.toUpperCase())!;
  // The footprint: the demo's 0805 with the model as its body
  const chip = demoFootprints().find((f) => f.name === '0805')!;
  const body = genericBodyRecord(spec, model, { x: 0, y: 0 }, modelFootprint(tessellateStep(parseStep(new TextDecoder().decode(step))), spec.rot), entry.id);
  const cfb = readCfb(writePcbLib([{ ...chip, name: 'CHIP-STEP', description: 'A chip with a STEP model', records: [...chip.records.filter((r) => r.tag !== body.tag), body] }], 'Modelled.PcbLib'));
  const one = new Uint8Array(4); one[0] = 1;
  cfbPut(cfb.root, 'Library/Models/Data', listed.record);
  cfbPut(cfb.root, 'Library/Models/Header', one);
  cfbPut(cfb.root, 'Library/Models/0', listed.data!);
  return { bytes: writeCfb(cfb), footprint: 'CHIP-STEP', model: 'Block.step', id: entry.id.toUpperCase() };
}
