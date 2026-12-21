import { describe, expect, it } from 'vitest';
import { demoPcbDoc, demoPcbLib, demoSchDoc } from '../src/formats/synthetic/demo';
import { newSchDoc, readSchDoc, writeSchDoc } from '../src/formats/altium/schdoc';
import { readPcbDoc, writePcbDoc } from '../src/formats/altium/pcbdoc';
import { readPcbLib } from '../src/formats/altium/pcblib';
import { newPcbDocBytes } from '../src/formats/altium/newBoard';
import { UndoStack } from '../src/core/undo';
import { compileProject } from '../src/model/compile';
import { NO_NET, type PcbDocument } from '../src/model/pcb';
import { SR, type SchDocument } from '../src/model/sch';
import { addRecords } from '../src/model/schEdit';
import { schClipOf } from '../src/model/schClip';
import { pcbClipOf } from '../src/model/pcbClip';
import { itemChange, planPcbUpdate, validateItem, type FootprintFinder } from '../src/model/pcbEco';
import { pcbSnippetDoc, readSchSnippet, schSnippetBytes } from '../src/model/snippets';
import { BLOCK_PARAMS, blockBoardHalf, blockInstances, itemDesignators, markedItems, unmarkedItems } from '../src/model/reuseBlock';
import type { SchClip } from '../src/editors/clipboard';
import { CONTEXT, MENUBAR, type MenuSpec } from '../src/app/menus/ad17.gen';
import '../src/app/menus';
import { commands } from '../src/core/commands';
import '../src/app/commands';
import { GUIDE_CHAPTERS } from '../src/help/guide';

const lib = readPcbLib(demoPcbLib(), 'Demo.PcbLib');
const find: FootprintFinder = (p) => { const f = lib.footprints.find((x) => x.name.toLowerCase() === p.toLowerCase()); return f ? { library: lib.name, footprint: f } : undefined; };
const none: FootprintFinder = () => undefined;

/* The block: the demo's regulator with its two capacitors (U1, C1, C2), the sheet's wiring with them, and their layout. */
const PARTS = ['U1', 'C1', 'C2'];
const demoSheet = readSchDoc(demoSchDoc(), 'Demo.SchDoc');
const demoBoard = readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc');
const designatorOn = (doc: SchDocument, i: number) => { const o = doc.objects[i]!; return o.kind === 'component' ? o.designator : ''; };
// (everything on the sheet but the other parts: the wires, power ports and labels stay, so the nets keep their names)
const pieceIdx = demoSheet.objects.filter((o) => o.owner < 0 && o.kind !== 'meta' && o.record !== SR.SHEET && o.record !== SR.TEMPLATE && o.record !== SR.PARAMETER
  && !(o.kind === 'component' && !PARTS.includes(designatorOn(demoSheet, o.index)))).map((o) => o.index);
const piece = schClipOf(demoSheet, pieceIdx, { x: 0, y: 0 })!;
const half = blockBoardHalf(demoBoard, PARTS);
const blockBoard = (): PcbDocument => readPcbDoc(writePcbDoc(pcbSnippetDoc(pcbClipOf(demoBoard, half.set, { x: 0, y: 0 }), 'Regulator', demoBoard)), 'Regulator.PcbDoc');
const blockSheet = (): SchClip => readSchSnippet(schSnippetBytes({ ...piece, items: unmarkedItems(piece.items) }, 'Regulator'), 'Regulator').clip!;

/** A second design: a new sheet with the block's schematic half placed on it once (or more), its parts renamed as asked. */
function secondDesign(rename: Record<string, string> = {}, times = 1): SchDocument {
  const doc = newSchDoc('Second.SchDoc');
  for (let t = 0; t < times; t++) {
    const items = markedItems(blockSheet().items, 'Regulator', `INST${t}`);
    const base = doc.records.length - 1;
    const bags = items.map((it) => {
      const b = it.bag.clone();
      if (it.owner >= 0) b.setRaw('OWNERINDEX', String(base + it.owner));
      // (each placement its own designators and its own place on the sheet, as annotating would leave them)
      if (b.int('RECORD', -1) === SR.DESIGNATOR) { const was = b.get('TEXT') ?? ''; b.set('TEXT', (t ? `${was}${t}` : rename[was]) ?? was); }
      return b;
    });
    addRecords(doc, bags).apply();
  }
  return readSchDoc(writeSchDoc(doc), 'Second.SchDoc');
}
const compiled = (doc: SchDocument) => compileProject([{ name: 'Second.SchDoc', doc }]);
const emptyBoard = () => readPcbDoc(newPcbDocBytes('Second.PcbDoc'), 'Second.PcbDoc');
const netName = (d: PcbDocument, n: number) => (n === NO_NET ? '' : d.nets[n]?.name ?? '');
const vec = (d: PcbDocument, a: string, b: string) => { const p = d.components.find((c) => c.designator === a)!, q = d.components.find((c) => c.designator === b)!; return [q.at.x - p.at.x, q.at.y - p.at.y]; };

describe('reuse blocks (26.243): the schematic half', () => {
  it('a placed copy has each part marked with its block, its name in the block and the placement; the marks come off again', () => {
    const items = blockSheet().items;
    const marked = markedItems(items, 'Regulator', 'ABCDEFGH');
    const parts = items.filter((it) => it.owner < 0 && it.bag.int('RECORD', -1) === SR.COMPONENT).length;
    expect(parts).toBe(3);
    expect(marked.length).toBe(items.length + 3 * parts);
    const marks = marked.slice(items.length);
    expect(marks.every((m) => m.bag.int('RECORD', -1) === SR.PARAMETER && m.bag.bool('ISHIDDEN') && m.owner >= 0)).toBe(true);
    const names = itemDesignators(marked);
    for (const m of marks.filter((x) => x.bag.get('NAME') === BLOCK_PARAMS.ref)) expect(m.bag.get('TEXT')).toBe(names.get(m.owner));
    expect(new Set(marks.filter((x) => x.bag.get('NAME') === BLOCK_PARAMS.ref).map((x) => x.bag.get('TEXT')))).toEqual(new Set(PARTS));
    expect(marks.filter((x) => x.bag.get('NAME') === BLOCK_PARAMS.instance).every((x) => x.bag.get('TEXT') === 'ABCDEFGH')).toBe(true);
    // Marked again: the old marks go, the new ones stand once
    const again = markedItems(marked, 'Other', 'ZZZZZZZZ');
    expect(again.length).toBe(marked.length);
    expect(again.filter((x) => x.bag.get('NAME') === BLOCK_PARAMS.block).map((x) => x.bag.get('TEXT'))).toEqual(['Other', 'Other', 'Other']);
    expect(unmarkedItems(again).length).toBe(items.length);
    // Owners still point at their owners
    const un = unmarkedItems(again);
    un.forEach((it, k) => { expect(it.owner).toBe(items[k]!.owner); });
  });

  it('a compiled design says which parts are placements of which block', () => {
    const inst = blockInstances(compiled(secondDesign()));
    expect(inst.length).toBe(1);
    expect(inst[0]!.block).toBe('Regulator');
    expect(inst[0]!.parts.map((p) => `${p.ref}=${p.comp.designator}`).sort()).toEqual(['C1=C1', 'C2=C2', 'U1=U1']);
    // Renamed in the design: still the block's parts
    const renamed = blockInstances(compiled(secondDesign({ U1: 'U7', C1: 'C11', C2: 'C12' })));
    expect(renamed[0]!.parts.map((p) => `${p.ref}=${p.comp.designator}`).sort()).toEqual(['C1=C11', 'C2=C12', 'U1=U7']);
    // Placed twice: two placements
    const twice = blockInstances(compiled(secondDesign({}, 2)));
    expect(twice.length).toBe(2);
    expect(twice.map((i) => i.parts.length)).toEqual([3, 3]);
  });
});

describe('reuse blocks (26.243): which of a board goes with a piece of its schematic', () => {
  it('the components, the copper of the nets only they are on, and of shared nets what lies among them', () => {
    expect(half.missing).toEqual([]);
    expect(half.how).toBe('nets');
    expect(half.set.components.map((i) => demoBoard.components[i]!.designator).sort()).toEqual(['C1', 'C2', 'U1']);
    expect(half.set.prims.length).toBeGreaterThan(3);
    expect(half.set.prims.every((p) => 'net' in p && p.net !== NO_NET)).toBe(true);
    // Nothing that belongs to a component or is a pour's copper
    expect(half.set.prims.every((p) => !('component' in p && p.component !== NO_NET && demoBoard.components[p.component]))).toBe(true);
    // Of the input, which the connector outside the block is on too: the copper from the capacitor to the regulator, not the copper to the connector
    const vin = demoBoard.nets.find((n) => n.name === 'VIN')!.index;
    const allVin = demoBoard.prims.filter((p) => p.kind === 'track' && p.component === NO_NET && p.net === vin && p.polygon === NO_NET);
    const taken = half.set.prims.filter((p) => 'net' in p && p.net === vin);
    expect(taken.length).toBeGreaterThan(0);
    expect(taken.length).toBeLessThan(allVin.length);
    // A part the board has not is said
    expect(blockBoardHalf(demoBoard, ['U1', 'R1']).missing).toEqual(['R1']);
  });
  it('what is selected on the board is the copper when anything is', () => {
    const one = half.set.prims.slice(0, 2);
    const picked = blockBoardHalf(demoBoard, PARTS, { components: [], polygons: [], prims: one });
    expect(picked.how).toBe('selection');
    expect(picked.set.prims).toEqual(one);
    expect(picked.set.components.length).toBe(3);
  });
});

describe('reuse blocks (26.243): Update PCB Document brings a placement onto the board as the block lays it out', () => {
  const block = blockBoard();
  const blocks = (name: string) => (name === 'Regulator' ? block : undefined);

  it('the block\'s board half holds its three components and their copper', () => {
    expect(block.components.map((c) => c.designator).sort()).toEqual(['C1', 'C2', 'U1']);
    expect(block.prims.filter((p) => p.kind === 'track' && p.component === NO_NET).length).toBeGreaterThan(3);
  });

  it('one item for the placement, no Add Components and no Add Pins for its parts; the libraries are not asked', () => {
    const project = compiled(secondDesign());
    const doc = emptyBoard();
    const plan = planPcbUpdate(project, doc, none, blocks);
    const groups = plan.map((p) => `${p.group}: ${p.object}`);
    expect(groups.filter((g) => g.startsWith('Add Reuse Blocks'))).toEqual(['Add Reuse Blocks: Regulator: C1, C2, U1']);
    expect(groups.some((g) => g.startsWith('Add Components'))).toBe(false);
    expect(groups.some((g) => g.startsWith('Add Pins To Nets'))).toBe(false);
    expect(groups.filter((g) => g.startsWith('Add Nets')).length).toBeGreaterThan(1);
    // After the nets it needs, before anything else
    expect(plan.findIndex((p) => p.kind === 'addBlock')).toBeGreaterThan(plan.findIndex((p) => p.kind === 'addNet'));
    expect(plan.every((p) => validateItem(doc, p, plan, none) === null)).toBe(true);
    // Without the block to hand they are ordinary components again
    const plain = planPcbUpdate(project, doc, find);
    expect(plain.filter((p) => p.kind === 'addComponent').map((p) => p.object).sort()).toEqual(['C1', 'C2', 'U1']);
    expect(plain.some((p) => p.kind === 'addBlock')).toBe(false);
  });

  it('executed: the components lie as in the block, linked to their parts, every pad and track on the net it has in this design; one undo step; then nothing more to do', () => {
    const project = compiled(secondDesign({ U1: 'U7', C1: 'C11', C2: 'C12' }));
    const doc = emptyBoard();
    const plan = planPcbUpdate(project, doc, none, blocks);
    expect(plan.filter((p) => p.kind === 'addBlock').map((p) => p.object)).toEqual(['Regulator: C11, C12, U7']);
    const undo = new UndoStack();
    undo.transact('Engineering Change Order', (tx) => { for (const it of plan) tx.add(itemChange(doc, it, none)); });
    expect(doc.components.map((c) => c.designator).sort()).toEqual(['C11', 'C12', 'U7']);
    // As laid out: the same vectors between the components as on the board the block came from
    expect(vec(doc, 'C11', 'U7')).toEqual(vec(demoBoard, 'C1', 'U1'));
    expect(vec(doc, 'U7', 'C12')).toEqual(vec(demoBoard, 'U1', 'C2'));
    // Beside the board, at the height of its top
    const right = Math.max(...doc.board.outline.map((v) => v.x));
    expect(Math.min(...doc.components.map((c) => c.at.x))).toBeGreaterThan(right);
    // Linked to the schematic's parts
    for (const c of project.components) {
      const pc = doc.components.find((x) => x.designator === c.designator)!;
      expect(pc.bag.get('SOURCEUNIQUEID')).toBe(`\\${c.uniqueId}`);
    }
    // Their designators are written on the board
    expect(doc.prims.filter((p) => p.kind === 'text' && p.isDesignator).map((p) => (p as { text: string }).text).sort()).toEqual(['C11', 'C12', 'U7']);
    // Every pad on the net its pin has in this design
    for (const n of project.nets) for (const pin of n.pins) {
      const pc = doc.components.find((x) => x.designator === pin.designator)!;
      const pads = doc.prims.filter((p) => p.kind === 'pad' && p.component === pc.index && p.name === pin.pin);
      expect(pads.length).toBeGreaterThan(0);
      for (const p of pads) expect(netName(doc, (p as { net: number }).net)).toBe(n.name);
    }
    // The copper came too, each track on a net of this design, and the same nets as where it came from (the names are the sheet's)
    const tracks = doc.prims.filter((p) => p.kind === 'track' && p.component === NO_NET && !(p.polygon !== NO_NET));
    const were = block.prims.filter((p) => p.kind === 'track' && p.component === NO_NET && !(p.polygon !== NO_NET));
    expect(tracks.length).toBe(were.length);
    expect(tracks.map((t) => netName(doc, (t as { net: number }).net)).sort()).toEqual(were.map((t) => netName(block, (t as { net: number }).net)).sort());
    expect(tracks.every((t) => (t as { net: number }).net !== NO_NET)).toBe(true);
    // Written and read again, it is the same board
    const again = readPcbDoc(writePcbDoc(doc), 'Second.PcbDoc');
    expect(again.components.map((c) => c.designator).sort()).toEqual(['C11', 'C12', 'U7']);
    expect(again.prims.filter((p) => p.kind === 'track' && p.component === NO_NET).length).toBe(doc.prims.filter((p) => p.kind === 'track' && p.component === NO_NET).length);
    // A second Update PCB Document has nothing to add
    const next = planPcbUpdate(project, doc, none, blocks);
    expect(next.filter((p) => p.kind === 'addBlock' || p.kind === 'addComponent' || p.kind === 'addPin' || p.kind === 'removeComponent')).toEqual([]);
    // One undo step takes all of it back
    undo.undo();
    expect(doc.components.length).toBe(0);
    expect(doc.prims.length).toBe(0);
    undo.redo();
    expect(doc.components.map((c) => c.designator).sort()).toEqual(['C11', 'C12', 'U7']);
  });

  it('placed twice: two items, set down side by side, their nets apart', () => {
    const project = compiled(secondDesign({}, 2));
    const doc = emptyBoard();
    const plan = planPcbUpdate(project, doc, none, blocks);
    const items = plan.filter((p) => p.kind === 'addBlock');
    expect(items.map((p) => p.object)).toEqual(['Regulator: C1, C2, U1', 'Regulator: C11, C21, U11']);
    const undo = new UndoStack();
    undo.transact('Engineering Change Order', (tx) => { for (const it of plan) tx.add(itemChange(doc, it, none)); });
    expect(doc.components.length).toBe(6);
    expect(vec(doc, 'C1', 'U1')).toEqual(vec(doc, 'C11', 'U11'));
    // Not on top of each other
    const xs = (names: string[]) => names.map((n) => doc.components.find((c) => c.designator === n)!.at.x);
    expect(Math.min(...xs(['C11', 'C21', 'U11']))).toBeGreaterThan(Math.max(...xs(['C1', 'C2', 'U1'])));
  });

  it('a placement with a part already on the board is left to the ordinary items', () => {
    const project = compiled(secondDesign());
    const doc = emptyBoard();
    const plan0 = planPcbUpdate(project, doc, find);   // without the block: ordinary components
    const undo = new UndoStack();
    undo.transact('ECO', (tx) => { for (const it of plan0.filter((p) => p.kind === 'addNet' || (p.kind === 'addComponent' && p.object === 'U1'))) tx.add(itemChange(doc, it, find)); });
    expect(doc.components.map((c) => c.designator)).toEqual(['U1']);
    const plan = planPcbUpdate(project, doc, find, blocks);
    expect(plan.some((p) => p.kind === 'addBlock')).toBe(false);
    expect(plan.filter((p) => p.kind === 'addComponent').map((p) => p.object).sort()).toEqual(['C1', 'C2']);
  });
});

describe('reuse blocks (26.243): where the command is, and the guide', () => {
  it('Tools › Convert and the right-click menu of the schematic have Create Reuse Block; the board has not', () => {
    const convert = (key: string) => {
      const tools = MENUBAR[key]!.find((s): s is [string, MenuSpec[]] => Array.isArray(s) && s[0] === '&Tools')!;
      return tools[1].find((s): s is [string, MenuSpec[]] => Array.isArray(s) && s[0] === 'Con&vert')![1];
    };
    const has = (list: MenuSpec[]) => list.some((s) => Array.isArray(s) && s[0] === 'Create Reuse Block from selected objects' && s[1] === 'tools.createReuseBlock');
    expect(has(convert('sch'))).toBe(true);
    expect(has(convert('pcb'))).toBe(false);
    const sub = ((CONTEXT.sch as [string, MenuSpec[]])[1].find((s): s is [string, MenuSpec[]] => Array.isArray(s) && s[0] === 'Snippets')!)[1];
    expect(has(sub)).toBe(true);
    expect(commands.get('tools.createReuseBlock')?.scopes).toEqual(['sch']);
  });
  it('the guide tells the two steps, the three parameters and what happens when the block is not to hand', () => {
    const s = GUIDE_CHAPTERS.flatMap((c) => c.sections).find((x) => x.id === 'sch-reuse-blocks')!;
    const text = JSON.stringify(s.blocks);
    for (const t of ['Create Reuse Block from selected objects', 'New Reuse Block', 'Add Reuse Blocks', 'Update PCB Document', ...Object.values(BLOCK_PARAMS), 'ordinary components', 'Name.SchDoc and Name.PcbDoc']) expect(text).toContain(t);
    expect(s.blocks.some((b) => 'steps' in b && b.steps.length === 2)).toBe(true);
  });
});
