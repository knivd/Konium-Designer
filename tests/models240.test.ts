import { describe, expect, it } from 'vitest';
import { readPcbDoc } from '../src/formats/altium/pcbdoc';
import { readPcbLib, writePcbLib } from '../src/formats/altium/pcblib';
import { demoPcbDoc } from '../src/formats/synthetic/demo';
import { newPcbDocBytes } from '../src/formats/altium/newBoard';
import { footprintModels, itemChange, type FootprintFinder, type PcbEcoItem } from '../src/model/pcbEco';
import { footprintsFromBoard, openPcbLib, writePcbLibDoc } from '../src/model/pcbLib';
import { listedModels, stepModelId } from '../src/model/modelCarry';
import { embeddedModels, stepBodies } from '../src/render/gl3d/stepBodies';
import { PCB_TAG } from '../src/formats/altium/framing';
import { mm } from '../src/core/units';
import type { CompiledComponent } from '../src/model/compile';
import { modelledLibrary } from './tools/models/library';

/**
 * 26.240 (R26): models the other way round. A library made from a board's parts (Design › Make
 * PCB Library, Make Integrated Library) is written with the STEP models its footprints' bodies
 * name, so a footprint taken off one board stands on another with its body. (In 26.239 a
 * footprint's model came from a library onto a board; the library made from that board was
 * still written without it.)
 */
const part = (designator: string, footprint: string): CompiledComponent => ({ designator, comment: designator, footprint, uniqueId: `U${designator}`, pins: [], parameters: new Map() } as unknown as CompiledComponent);
const add = (designator: string, footprint: string, x: number, y = 10): PcbEcoItem => ({ kind: 'addComponent', group: 'Add Components', action: 'Add', object: designator, comp: part(designator, footprint), at: { x: mm(x), y: mm(y) } });

describe('a library made from a board (26.240)', () => {
  it('has the models its footprints\' bodies name; a footprint from it stands on another board with its body', async () => {
    // A board with two parts of a footprint that has a STEP model (placed from a library, as in 26.239)
    const made = await modelledLibrary();
    const source = readPcbLib(made.bytes, 'Modelled.PcbLib');
    const from: FootprintFinder = (p) => { const f = source.footprints.find((x) => x.name.toLowerCase() === p.toLowerCase()); return f ? { library: source.name, footprint: f } : undefined; };
    const a = readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc');
    itemChange(a, add('C8', 'CHIP-STEP', 9), from).apply();
    itemChange(a, add('C9', 'CHIP-STEP', 17), from).apply();
    expect([...embeddedModels(a.cfb.root).keys()]).toEqual([made.id]);
    // Design › Make PCB Library: one footprint a pattern, each with the models its bodies name (most have none)
    const defs = footprintsFromBoard(a);
    const chip = defs.find((d) => d.name === 'CHIP-STEP')!;
    expect(defs.filter((d) => d.models?.length).map((d) => d.name)).toEqual(['CHIP-STEP']);
    expect(chip.models!.map((m) => [m.id, m.name, m.embedded])).toEqual([[made.id, 'Block.step', true]]);
    expect(chip.records.filter((r) => r.tag === PCB_TAG.MODEL).map(stepModelId)).toEqual([made.id]);
    // Written and read back: the library lists the model once, with its file, and the footprint finds it there
    const bytes = writePcbLib(defs, 'Demo.PcbLib'), lib = readPcbLib(bytes, 'Demo.PcbLib');
    const listed = listedModels(lib.cfb.root, 'Library/');
    expect([...listed.keys()]).toEqual([made.id]);
    expect(Array.from(listed.get(made.id)!.data!)).toEqual(Array.from(embeddedModels(a.cfb.root).get(made.id)!.data));
    const again = lib.footprints.find((f) => f.name === 'CHIP-STEP')!;
    expect(footprintModels(again).map((m) => m.id)).toEqual([made.id]);
    expect(lib.footprints.filter((f) => f.name !== 'CHIP-STEP').every((f) => footprintModels(f).length === 0)).toBe(true);
    // Opened as a document and saved again, the library keeps its model
    const saved = readPcbLib(writePcbLibDoc(openPcbLib(bytes, 'Demo.PcbLib')), 'Demo.PcbLib');
    expect([...listedModels(saved.cfb.root, 'Library/').keys()]).toEqual([made.id]);
    // From that library onto another board: the part's body and its model are there
    const find: FootprintFinder = (p) => { const f = lib.footprints.find((x) => x.name.toLowerCase() === p.toLowerCase()); return f ? { library: lib.name, footprint: f } : undefined; };
    const b = readPcbDoc(newPcbDocBytes('B.PcbDoc'), 'B.PcbDoc');
    itemChange(b, add('C1', 'CHIP-STEP', 5, 5), find).apply();
    expect([...embeddedModels(b.cfb.root).keys()]).toEqual([made.id]);
    const placed = stepBodies(b);
    expect(placed.map((x) => [b.components[x.component]?.designator, x.modelId])).toEqual([['C1', made.id]]);
  });

  it('a board with one such footprint gives it with its model; written without the models\' files a library has none, as before', async () => {
    const made = await modelledLibrary();
    const source = readPcbLib(made.bytes, 'Modelled.PcbLib');
    const from: FootprintFinder = () => ({ library: source.name, footprint: source.footprints[0]! });
    const a = readPcbDoc(newPcbDocBytes('A.PcbDoc'), 'A.PcbDoc');
    itemChange(a, add('C1', 'CHIP-STEP', 5, 5), from).apply();
    const defs = footprintsFromBoard(a);
    expect(defs.map((d) => [d.name, d.models?.map((m) => m.id)])).toEqual([['CHIP-STEP', [made.id]]]);
    // A library without the models' files (a footprint handed over without them) is written as before: no model storage
    const bare = readPcbLib(writePcbLib(defs.map((d) => ({ ...d, models: undefined }))), 'Bare.PcbLib');
    expect(listedModels(bare.cfb.root, 'Library/').size).toBe(0);
    expect(footprintModels(bare.footprints[0]!)).toEqual([]);
  });
});
