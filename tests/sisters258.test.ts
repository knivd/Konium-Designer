/** Boards of CircuitStudio, CircuitMaker and SOLIDWORKS PCB (26.258): formats/altium/sisters. */
import { describe, expect, it } from 'vitest';
import { demoFiles } from '../src/formats/synthetic/demo';
import { measureBoard } from './tools/measure/board';
import { asSister, madeUp, type Sister } from './tools/sisters/samples';
import { asPcbDoc, isSister, madeNote, presentBoards, presentName, sisterOf, storageOf } from '../src/formats/altium/sisters';
import { readPrjPcb, renameDocument, writePrjPcb } from '../src/formats/altium/prjpcb';
import { encodeRegion, readPcbDoc, writePcbDoc } from '../src/formats/altium/pcbdoc';
import { countHeader, joinBinaryRecords } from '../src/formats/altium/framing';
import { cfbFind, cfbPut, cfbStream, readCfb, writeCfb } from '../src/formats/cfb/cfb';
import { IMPORTERS } from '../src/formats/importers';
import { detect, load, save } from '../src/formats/registry';
import { compileProject } from '../src/model/compile';
import { planPcbUpdate, spelledOnBoard } from '../src/model/pcbEco';
import type { PcbDocument } from '../src/model/pcb';
import type { SchDocument } from '../src/model/sch';
import { memoryIo } from '../src/cli/io';
import { boardOfTarget, openTarget } from '../src/cli/host';

const demo = new Map(demoFiles().map((f) => [f.name, f.bytes])), own = demo.get('Demo.PcbDoc')!;
const EXT: [Sister, string, string][] = [['CircuitStudio', '.CSPcbDoc', 'CircuitStudio'], ['CircuitMaker', '.CMPcbDoc', 'CircuitMaker'], ['PCBWorks', '.SWPcbDoc', 'SOLIDWORKS PCB']];
const board = (b: Uint8Array, name = 'Demo.PcbDoc'): PcbDocument => { const d = load(b, name); if (d.kind !== 'PcbDoc') throw new Error(`${name}: ${d.kind}`); return d; };
/** What is on a board, without where in the file it came from. */
const all = (d: PcbDocument) => ({ nets: d.nets.map((n) => n.name), parts: d.components.map((c) => c.designator), prims: d.prims.map(({ src, ...p }) => { void src; return p; }), outline: d.board.outline, rules: d.rules.length, polygons: d.polygons.length });
/** The demo's project as one of those programs has it: its board under that program's extension. */
const project = (program: Sister, ext: string) => {
  const prj = readPrjPcb(demo.get('Demo.PrjPcb')!, 'Demo.PrjPcb');
  renameDocument(prj, prj.documents.find((d) => /Demo\.PcbDoc$/i.test(d))!, `Demo${ext}`);
  return { prj: writePrjPcb(prj), board: asSister(own, program) };
};

describe('boards of the programs made from the same source (26.258)', () => {
  it.each(EXT)('%s: the same board as the one it was made from', (program, ext, said) => {
    const b = asSister(own, program), cfb = readCfb(b);
    expect([sisterOf(cfb.root), isSister(cfb.root), detect(b, `Demo${ext}`)]).toEqual([said, true, 'PcbDoc']);
    const d = board(b, `Demo${ext}`);
    expect(all(d)).toEqual(all(board(own)));
    expect(d.diags.items.filter((m) => m.level !== 'info')).toEqual([]);
    expect(d.diags.items.map((m) => m.message)).toContain(`A ${said} board: read as the desktop software's own, and saved as one from now on`);
    // Saved, it is an ordinary board
    const again = save(d);
    expect(cfbFind(readCfb(again).root, 'Board6')).toBeTruthy();
    expect(all(board(again))).toEqual(all(d));
  });

  it('knows a storage by what is in it, and has every storage of the present format', () => {
    const { root } = readCfb(asSister(own, 'CircuitMaker')), was = readCfb(own).root;
    for (const c of was.children) {
      if (c.kind !== 'storage' || !cfbStream(c, 'Data')?.length) continue;
      expect([c.name, storageOf(root.children.find((x) => x.name === madeUp('CircuitMaker', c.name))!)]).toEqual([c.name, c.name]);
    }
    const now = asPcbDoc(readCfb(asSister(own, 'CircuitMaker')));
    expect(now.unknown).toBe(0);
    for (const s of ['Tracks6', 'Arcs6', 'ShapeBasedComponentBodies6', 'EmbeddedFonts6', 'DifferentialPairs6']) expect(cfbStream(now.cfb.root, `${s}/Header`)?.length, s).toBe(4);
    expect(now.cfb.root.children.some((c) => /^[0-9A-F]{30}$/.test(c.name))).toBe(false);
  });

  it('tells a region from its copy with arcs, with holes and without', () => {
    const sq = (x: number, y: number, r: number) => [{ x: x - r, y: y - r }, { x: x + r, y: y - r }, { x: x + r, y: y + r }, { x: x - r, y: y + r }];
    for (const holes of [[], [sq(0, 0, 10_000)], [sq(-50_000, 0, 10_000), sq(50_000, 0, 5_000)]]) for (const shapeBased of [false, true]) {
      const doc = readCfb(own), rec = encodeRegion({ layer: 1, outline: sq(0, 0, 100_000), holes, shapeBased });
      cfbPut(doc.root, 'X/Header', countHeader(1)); cfbPut(doc.root, 'X/Data', joinBinaryRecords([rec]));
      expect(storageOf(cfbFind(doc.root, 'X')!)).toBe(shapeBased ? 'ShapeBasedRegions6' : 'Regions6');
    }
  });

  it('says what it does not know, and leaves it out', () => {
    const cfb = readCfb(asSister(own, 'CircuitStudio'));
    cfbPut(cfb.root, `${'AB'.repeat(15)}/Header`, countHeader(1)); cfbPut(cfb.root, `${'AB'.repeat(15)}/Data`, new Uint8Array([9, 8, 7, 6, 5, 4, 3]));
    const d = board(writeCfb(cfb), 'Demo.CSPcbDoc');
    expect(d.diags.items.filter((m) => m.level === 'warn').map((m) => m.message)).toEqual(['A part of the file is not known here, and left out']);
    expect(all(d)).toEqual(all(board(own)));
  });

  it('a board of many things keeps each', () => {
    const big = writePcbDoc(measureBoard(3000)), d = board(asSister(big, 'PCBWorks'), 'Big.SWPcbDoc');
    expect(all(d)).toEqual(all(readPcbDoc(big, 'Big.PcbDoc')));
  });
});

describe('opened with its project (26.258)', () => {
  it('as a .PcbDoc beside the file, which is left alone; one that is there already goes before', () => {
    const b = asSister(own, 'CircuitStudio'), files = [{ name: 'A.CSPcbDoc', path: 'x/A.CSPcbDoc', bytes: b, handle: {} }, { name: 'S.SchDoc', path: 'x/S.SchDoc', bytes: demo.get('Demo.SchDoc')! }];
    const r = presentBoards(files);
    expect(r.files.map((f) => [f.name, f.path, !!(f as { handle?: unknown }).handle])).toEqual([['A.PcbDoc', 'x/A.PcbDoc', false], ['S.SchDoc', 'x/S.SchDoc', false]]);
    expect(isSister(readCfb(r.files[0]!.bytes).root)).toBe(false);
    expect(r.made.map(madeNote)).toEqual(['A.CSPcbDoc is a CircuitStudio board: opened as A.PcbDoc, which is what is saved. The file itself stays as it is.']);
    const two = presentBoards([...files, { name: 'A.PcbDoc', path: 'x/A.PcbDoc', bytes: own }]);
    expect(two.files.map((f) => f.path)).toEqual(['x/S.SchDoc', 'x/A.PcbDoc']);
    expect(two.made.map(madeNote)).toEqual(['A.CSPcbDoc: A.PcbDoc is beside it already, and is the one opened']);
    expect([presentName('b.swpcbdoc'), presentName('B.PcbDoc')]).toEqual(['b.PcbDoc', 'B.PcbDoc']);
  });

  it.each(EXT)('%s: the wizard and the command line give one project of the sheets and the board', async (program, ext) => {
    const p = project(program, ext), im = IMPORTERS.find((i) => i.id === 'sisters')!;
    expect([im.takes(`Demo${ext}`, ''), im.takes('Demo.PcbDoc', '')]).toEqual([true, false]);
    const files = [{ path: 'd/Demo.PrjPcb', bytes: p.prj }, { path: `d/Demo${ext}`, bytes: p.board }, ...['Demo.SchDoc', 'Child.SchDoc'].map((n) => ({ path: `d/${n}`, bytes: demo.get(n)! }))];
    expect(im.list(files)).toEqual([{ path: `d/Demo${ext}`, kind: 'PCB' }]);
    const r = await im.run(files);
    expect(r.projects.map((x) => [x.name, x.documents.map((d) => d.name).sort()])).toEqual([['Demo', ['Child.SchDoc', 'Demo.PcbDoc', 'Demo.SchDoc']]]);
    expect(readPrjPcb(r.projects[0]!.prj.bytes, 'Demo.PrjPcb').documents).toContain('Demo.PcbDoc');
    const lone = await im.run([{ path: `Alone${ext}`, bytes: p.board }]);
    expect(lone.projects.map((x) => [x.name, x.documents.map((d) => d.name)])).toEqual([['Alone', ['Alone.PcbDoc']]]);

    const io = memoryIo({ 'w/Demo.PrjPcb': p.prj, [`w/Demo${ext}`]: p.board, 'w/Demo.SchDoc': demo.get('Demo.SchDoc')!, 'w/Child.SchDoc': demo.get('Child.SchDoc')! });
    const t = await openTarget(io, 'w');
    expect(t.project.prj.documents).toContain('Demo.PcbDoc');
    expect(boardOfTarget(t)!.components.map((c) => c.designator)).toEqual(board(own).components.map((c) => c.designator));
    expect(boardOfTarget(await openTarget(io, `w/Demo${ext}`))!.nets).toHaveLength(board(own).nets.length);
  });
});

describe("nets in capitals on the board (26.258): the sheets' own", () => {
  const sheets = ['Demo.SchDoc', 'Child.SchDoc'].map((name) => ({ name, doc: load(demo.get(name)!, name) as SchDocument })), compiled = compileProject(sheets);
  const small = { ...compiled, nets: compiled.nets.map((n) => ({ ...n, name: n.name.toLowerCase() })) };
  it('an update finds nothing to change', () => {
    const d = board(own), nets = (p: typeof compiled) => planPcbUpdate(p, d, () => undefined).filter((i) => /Net/.test(i.group)).map((i) => i.object.toLowerCase());
    expect(small.nets.some((n) => !d.nets.some((x) => x.name === n.name))).toBe(true);
    expect(nets(small)).toEqual(nets(compiled));
    expect(spelledOnBoard(small, d).nets.map((n) => n.name).sort()).toEqual(compiled.nets.map((n) => (d.nets.some((x) => x.name === n.name) ? n.name : n.name.toLowerCase())).sort());
  });
  it('but two nets that differ in their letters alone stay two', () => {
    const d = board(own), name = d.nets[0]!.name, two = { ...small, nets: [{ ...small.nets[0]!, name: name.toLowerCase() }, { ...small.nets[0]!, name: name[0]! + name.slice(1).toLowerCase() }] };
    expect(spelledOnBoard(two, d)).toBe(two);
  });
});
