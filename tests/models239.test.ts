import { describe, expect, it } from 'vitest';
import { readPcbDoc, writePcbDoc } from '../src/formats/altium/pcbdoc';
import { readPcbLib, type Footprint, type PcbLibrary } from '../src/formats/altium/pcblib';
import { demoPcbDoc, demoPcbLib } from '../src/formats/synthetic/demo';
import { newPcbDocBytes } from '../src/formats/altium/newBoard';
import { footprintComponent, footprintModels, itemChange, swapFootprint, type FootprintFinder, type PcbEcoItem } from '../src/model/pcbEco';
import { carryModels, goesOnBoard, listedModels, modelsOf, stepModelId } from '../src/model/modelCarry';
import { compressModel, genericBodyRecord, modelEntry } from '../src/model/genericBody';
import { defaultBody } from '../src/model/bodies';
import { addObjects } from '../src/model/pcbEdit';
import { embeddedModels, linkedModels, stepBodies } from '../src/render/gl3d/stepBodies';
import { PCB_TAG } from '../src/formats/altium/framing';
import { cfbFind } from '../src/formats/cfb/cfb';
import { UndoStack } from '../src/core/undo';
import { mm, UNITS_PER_MM } from '../src/core/units';
import type { CompiledComponent } from '../src/model/compile';
import type { PcbDocument } from '../src/model/pcb';
import { modelledLibrary } from './tools/models/library';
import { loadModel } from '../src/render/gl3d/stepBodies';
import { boardScene } from '../src/formats/scene3d';

/**
 * 26.239 (R26): a footprint's STEP model comes onto the board with it. Until now a footprint
 * placed from a library left its STEP bodies behind, because their models (kept in the library's
 * own model storage) were not copied. Held here: the model's listing and file go into the board
 * under the same id, once however often the footprint is placed, and come out again on Undo;
 * the same for a footprint changed, a component placed by hand, and a component pasted into
 * another board; and a linked model's listing likewise.
 */
const STEP = new TextEncoder().encode('ISO-10303-21;\nHEADER;\nENDSEC;\nDATA;\nENDSEC;\nEND-ISO-10303-21;\n');
const OUTLINE = { outline: [{ x: -1, y: -0.6 }, { x: 1, y: -0.6 }, { x: 1, y: 0.6 }, { x: -1, y: 0.6 }], minZ: 0, maxZ: 0.9 };

/** The demo library with a STEP body on its 0805 (and on its LED, the same model; on the SOT-223 a linked one). */
async function library(): Promise<{ lib: PcbLibrary; id: string; linked: string; find: FootprintFinder; packed: Uint8Array }> {
  const lib = readPcbLib(demoPcbLib(), 'Demo.PcbLib');
  const packed = await compressModel(STEP);
  const spec = { ...defaultBody(), type: 'generic' as const, rot: [0, 0, 0] as [number, number, number], standoff: 0, model: { name: 'Chip0805.step', bytes: STEP, link: false } };
  const entry = modelEntry(lib.cfb.root, 'Library/', spec.model, spec.rot, 0, packed);
  entry.change!.apply();
  const link = { name: 'C:\\Models\\Sot223.STEP', bytes: STEP, link: true };
  const other = modelEntry(lib.cfb.root, 'Library/', link, [0, 0, 0], 0);
  other.change!.apply();
  const fp = (name: string): Footprint => lib.footprints.find((f) => f.name === name)!;
  for (const name of ['0805', 'LED0805']) fp(name).records = [...fp(name).records, genericBodyRecord(spec, spec.model, { x: 0, y: 0 }, OUTLINE, entry.id)];
  fp('SOT-223').records = [...fp('SOT-223').records, genericBodyRecord({ ...spec, model: link }, link, { x: 0, y: 0 }, OUTLINE, other.id)];
  const find: FootprintFinder = (p) => { const f = lib.footprints.find((x) => x.name.toLowerCase() === p.toLowerCase()); return f ? { library: lib.name, footprint: f } : undefined; };
  return { lib, id: entry.id.toUpperCase(), linked: other.id.toUpperCase(), find, packed };
}
const part = (designator: string, footprint: string): CompiledComponent => ({ designator, comment: designator, footprint, uniqueId: `U${designator}`, pins: [], parameters: new Map() } as unknown as CompiledComponent);
const add = (designator: string, footprint: string, x: number): PcbEcoItem => ({ kind: 'addComponent', group: 'Add Components', action: 'Add', object: designator, comp: part(designator, footprint), at: { x: mm(x), y: mm(10) } });
const stepBodiesOf = (doc: PcbDocument) => (doc.streams.get('ComponentBodies6')?.records ?? []).filter((r) => typeof stepModelId(r) === 'string');
const files = (doc: PcbDocument, storage = 'Models') => (cfbFind(doc.cfb.root, storage)?.children ?? []).map((c) => c.name).filter((n) => /^\d+$/.test(n));

describe('a library\'s models (26.239)', () => {
  it('a footprint knows its library, and its STEP bodies\' models are read from there', async () => {
    const { lib, id, linked, packed } = await library();
    const chip = lib.footprints.find((f) => f.name === '0805')!, header = lib.footprints.find((f) => f.name === 'HDR1X2')!, reg = lib.footprints.find((f) => f.name === 'SOT-223')!;
    expect(chip.libraryRoot).toBe(lib.cfb.root);
    expect(Object.keys(chip)).not.toContain('libraryRoot');           // (not copied about with the footprint's own fields)
    expect([...listedModels(lib.cfb.root, 'Library/').values()].map((m) => [m.id, m.name, m.embedded, m.data?.length])).toEqual([[id, 'Chip0805.step', true, packed.length], [linked, 'C:\\Models\\Sot223.STEP', false, undefined]]);
    expect(footprintModels(chip).map((m) => m.id)).toEqual([id]);
    expect(footprintModels(reg).map((m) => [m.id, m.embedded])).toEqual([[linked, false]]);
    expect(footprintModels(header)).toEqual([]);
    // What a body's record says of its model
    const body = chip.records.filter((r) => r.tag === PCB_TAG.MODEL);
    expect(body.map(stepModelId)).toContain(id);
    expect(header.records.filter((r) => r.tag === PCB_TAG.MODEL).every((r) => stepModelId(r) === null)).toBe(true);   // (extruded: complete in themselves)
    // A STEP body goes onto a board only with its model
    const step = body.find((r) => stepModelId(r) === id)!;
    expect([goesOnBoard(step, new Set([id])), goesOnBoard(step, new Set()), goesOnBoard(chip.records.find((r) => r.tag === PCB_TAG.PAD)!, new Set())]).toEqual([true, false, true]);
    // A footprint with no library behind it brings none (its STEP bodies stay behind, as before)
    const loose = { ...chip, records: chip.records } as Footprint;
    expect(footprintModels(loose)).toEqual([]);
  });
});

describe('onto the board (26.239)', () => {
  it('Update PCB: a part placed brings its footprint\'s model, once however many parts have it; Undo takes it out again', async () => {
    const { id, find, packed } = await library();
    const doc = readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc');
    const before = stepBodiesOf(doc).length, undo = new UndoStack();
    expect([embeddedModels(doc.cfb.root).size, before]).toEqual([0, 0]);
    undo.transact('ECO', (tx) => { for (const it of [add('C7', '0805', 5), add('C8', '0805', 9), add('D7', 'LED0805', 13)]) tx.add(itemChange(doc, it, find)); });
    // Three bodies naming one model; the model listed and filed once
    const bodies = stepBodiesOf(doc);
    expect(bodies.map(stepModelId)).toEqual([id, id, id]);
    const got = embeddedModels(doc.cfb.root);
    expect([...got.keys()]).toEqual([id]);
    expect([got.get(id)!.name, got.get(id)!.data.length]).toEqual(['Chip0805.step', packed.length]);
    expect(Array.from(got.get(id)!.data)).toEqual(Array.from(packed));
    expect(files(doc)).toEqual(['0']);
    // Each body is its component's, where the component stands, and the 3D view finds its model
    const placed = stepBodies(doc);
    expect(placed.length).toBe(3);
    expect(placed.map((b) => doc.components[b.component]?.designator)).toEqual(['C7', 'C8', 'D7']);
    expect(placed.every((b) => b.modelId === id)).toBe(true);
    // Saved and read back: the model and its bodies are in the file
    const back = readPcbDoc(writePcbDoc(doc), 'Demo.PcbDoc');
    expect([...embeddedModels(back.cfb.root).keys()]).toEqual([id]);
    expect(stepBodies(back).length).toBe(3);
    // Undo: the bodies, the listing and the file are gone; Redo brings them back
    undo.undo();
    expect([stepBodiesOf(doc).length, embeddedModels(doc.cfb.root).size, files(doc)]).toEqual([0, 0, []]);
    undo.redo();
    expect([stepBodiesOf(doc).length, [...embeddedModels(doc.cfb.root).keys()], files(doc)]).toEqual([3, [id], ['0']]);
  });

  it('a linked model\'s listing comes too; a board that lists a model already keeps its own', async () => {
    const { id, linked, find } = await library();
    const doc = readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc');
    const undo = new UndoStack();
    undo.transact('ECO', (tx) => tx.add(itemChange(doc, add('U7', 'SOT-223', 20), find)));
    expect([...linkedModels(doc.cfb.root)]).toEqual([[linked, 'C:\\Models\\Sot223.STEP']]);
    expect([embeddedModels(doc.cfb.root).size, stepBodiesOf(doc).map(stepModelId)]).toEqual([0, [linked]]);
    // The board gets the chip's model; a second change then adds nothing, and undoing the second leaves the first's model
    undo.transact('ECO', (tx) => tx.add(itemChange(doc, add('C7', '0805', 5), find)));
    const listing = cfbFind(doc.cfb.root, 'Models')!.children.find((c) => c.name === 'Data')!;
    undo.transact('ECO', (tx) => tx.add(itemChange(doc, add('C8', '0805', 9), find)));
    expect(cfbFind(doc.cfb.root, 'Models')!.children.find((c) => c.name === 'Data')).toBe(listing);
    undo.undo();
    expect([[...embeddedModels(doc.cfb.root).keys()], stepBodiesOf(doc).length]).toEqual([[id], 2]);
    undo.undo();
    expect([embeddedModels(doc.cfb.root).size, linkedModels(doc.cfb.root).size]).toEqual([0, 1]);
  });

  it('a component given another footprint gets that footprint\'s model', async () => {
    const { id, find } = await library();
    const doc = readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc');
    const c1 = doc.components.findIndex((c) => c.designator === 'C1');
    const change = swapFootprint(doc, c1, find('LED0805')!);
    change.apply();
    expect([doc.components[c1]!.pattern, [...embeddedModels(doc.cfb.root).keys()]]).toEqual(['LED0805', [id]]);
    expect(stepBodies(doc).map((b) => b.component)).toEqual([c1]);
    change.revert();
    expect([doc.components[c1]!.pattern, embeddedModels(doc.cfb.root).size, stepBodiesOf(doc).length]).toEqual(['0805', 0, 0]);
  });

  it('Place › Component and a paste into another board bring the models along', async () => {
    const { id, find } = await library();
    // By hand: the component that follows the cursor has its STEP body and names its model
    const c = footprintComponent(find('0805')!, 'C9', '100n');
    expect(c.models.map((m) => m.id)).toEqual([id]);
    expect(c.records.filter((r) => r.storage === 'ComponentBodies6').map((r) => stepModelId(r.rec))).toContain(id);
    const a = readPcbDoc(newPcbDocBytes('A.PcbDoc'), 'A.PcbDoc'), undo = new UndoStack();
    undo.transact('Place component', (tx) => { tx.add(carryModels(a.cfb.root, c.models)); tx.add(addObjects(a, { records: [], components: [{ bag: c.bag, records: c.records }], polygons: [] })); });
    expect([[...embeddedModels(a.cfb.root).keys()], stepBodies(a).length]).toEqual([[id], 1]);
    // Copied from that board: the clip's bodies name the model, which the board lists
    const copied = (a.streams.get('ComponentBodies6')?.records ?? []).map((rec) => ({ storage: 'ComponentBodies6', rec }));
    const models = modelsOf(copied.map((r) => r.rec), a.cfb.root);
    expect(models.map((m) => [m.id, m.name, m.embedded])).toEqual([[id, 'Chip0805.step', true]]);
    // …and pasted into a board without it
    const b = readPcbDoc(newPcbDocBytes('B.PcbDoc'), 'B.PcbDoc');
    const paste = carryModels(b.cfb.root, models);
    paste.apply();
    expect([...embeddedModels(b.cfb.root).keys()]).toEqual([id]);
    expect(Array.from(embeddedModels(b.cfb.root).get(id)!.data)).toEqual(Array.from(embeddedModels(a.cfb.root).get(id)!.data));
    paste.revert();
    expect([embeddedModels(b.cfb.root).size, files(b)]).toEqual([0, []]);
    // Into the board it came from nothing is added
    const same = cfbFind(a.cfb.root, 'Models')!.children.find((x) => x.name === 'Data');
    carryModels(a.cfb.root, models).apply();
    expect(cfbFind(a.cfb.root, 'Models')!.children.find((x) => x.name === 'Data')).toBe(same);
  });
});

describe('a real model, from a library file to the exports (26.239)', () => {
  it('a library written with a STEP model on its footprint is read with it; the part placed is drawn and exported as its model', async () => {
    const made = await modelledLibrary();
    const lib = readPcbLib(made.bytes, 'Modelled.PcbLib');
    const chip = lib.footprints.find((f) => f.name === 'CHIP-STEP')!;
    expect(footprintModels(chip).map((m) => [m.id, m.name, m.embedded])).toEqual([[made.id, 'Block.step', true]]);
    const find: FootprintFinder = (p) => (p.toLowerCase() === 'chip-step' ? { library: lib.name, footprint: chip } : undefined);
    const doc = readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc');
    itemChange(doc, add('C9', 'CHIP-STEP', 20), find).apply();
    // The model the board now has is the STEP file, readable: a block of 2 × 1.25 mm, as thick as a new board
    const file = embeddedModels(doc.cfb.root).get(made.id)!;
    const model = await loadModel(made.id, file.data);
    expect(model).toBeTruthy();
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const m of model!.meshes) for (let i = 0; i < m.pos.length; i++) { lo[i % 3] = Math.min(lo[i % 3]!, m.pos[i]!); hi[i % 3] = Math.max(hi[i % 3]!, m.pos[i]!); }
    expect(hi.slice(0, 2).map((v, k) => +(v - lo[k]!).toFixed(3))).toEqual([2, 1.25]);
    expect(hi[2]! - lo[2]!).toBeGreaterThan(0.2);
    // In the exports' scene the part is its model's triangles, where it was placed, and nothing is left out
    const scene = await boardScene(doc, { models: embeddedModels(doc.cfb.root) });
    const part = scene.parts.find((p) => p.name === 'C9')!;
    expect(scene.leftOut).toEqual([]);
    expect(part.meshes.some((m) => m.look === 'body' && m.idx.length >= 36)).toBe(true);
    const xs: number[] = [], ys: number[] = [];
    for (const m of part.meshes.filter((x) => x.look === 'body')) for (let i = 0; i < m.pos.length; i += 3) { xs.push(m.pos[i]!); ys.push(m.pos[i + 1]!); }
    const origin = doc.board.origin, c9 = doc.components.at(-1)!;
    expect(+((Math.min(...xs) + Math.max(...xs)) / 2).toFixed(2)).toBeCloseTo((c9.at.x - origin.x) / UNITS_PER_MM, 1);
    expect(+(Math.max(...xs) - Math.min(...xs)).toFixed(2)).toBe(2);
    expect(+(Math.max(...ys) - Math.min(...ys)).toFixed(2)).toBe(1.25);
  });
});

