/** GenCAD and SVG out (26.259): formats/gencad, app/svgFiles; and the example files in demo/ kept as the program writes them. */
import { describe, expect, it } from 'vitest';
import { demoFiles } from '../src/formats/synthetic/demo';
import { importFabmaster } from '../src/formats/fabmaster/import';
import { fab } from './tools/fabmaster/samples';
import { readGencad } from './tools/gencad/read';
import { exportGencad, exportGencadText } from '../src/formats/gencad';
import { EXPORTERS } from '../src/formats/exporters';
import { load } from '../src/formats/registry';
import { encodePad, encodeVia, readPcbDoc, writePcbDoc } from '../src/formats/altium/pcbdoc';
import { newPcbDocBytes } from '../src/formats/altium/newBoard';
import { mil, mm } from '../src/core/units';
import { L } from '../src/model/layers';
import type { PcbDocument } from '../src/model/pcb';
import { svgFile, svgFiles } from '../src/app/svgFiles';
import { OUTPUT_KINDS, cli } from '../src/cli/run';
import { memoryIo } from '../src/cli/io';

const { readdirSync, readFileSync } = (globalThis as unknown as { process: { getBuiltinModule(m: string): unknown } }).process.getBuiltinModule('node:fs') as { readFileSync(p: string): Uint8Array; readdirSync(p: string): string[] };
const demo = load(demoFiles().find((f) => f.name === 'Demo.PcbDoc')!.bytes, 'Demo.PcbDoc') as PcbDocument, IN = 1e7;
const lamp = async (): Promise<PcbDocument> => { const r = await importFabmaster([{ path: 'Lamp.txt', bytes: new TextEncoder().encode(fab()) }]); return readPcbDoc(r.projects[0]!.documents[0]!.bytes, 'Lamp.PcbDoc'); };
/** Every pad of a part is a pin of the file, where it is on the board, on its side and its net. */
function astray(d: PcbDocument): string[] {
  const g = readGencad(exportGencadText(d, 'x').text), O = d.board.origin, out: string[] = [...g.errors], left = [...g.pins];
  for (const p of d.prims) {
    if (p.kind !== 'pad' || p.component === 0xffff) continue;
    const ref = d.components[p.component]!.designator, x = (p.at.x - O.x) / IN, y = (p.at.y - O.y) / IN, side = p.layer === L.MULTI ? 'ALL' : p.layer === L.BOTTOM ? 'BOTTOM' : 'TOP', net = d.nets[p.net]?.name ?? '';
    const k = left.findIndex((q) => q.part === ref && q.pin === p.name && q.side === side && q.net === net && Math.hypot(q.x - x, q.y - y) < 3e-6 && Math.abs((((q.turn - p.rotation) % 180) + 270) % 180 - 90) < 0.01);
    if (k < 0) out.push(`${ref}.${p.name}`); else left.splice(k, 1);
  }
  return [...out, ...left.map((q) => `${q.part}.${q.pin} is no pad`)];
}

describe('GenCAD (26.259)', () => {
  it('has the sections of the format in their order, in inches, and nothing its reader does not know', () => {
    const r = exportGencadText(demo, 'Demo "one"'), g = readGencad(r.text);
    expect(g.errors).toEqual([]);
    expect(g.order).toEqual(['HEADER', 'BOARD', 'PADS', 'PADSTACKS', 'ARTWORKS', 'SHAPES', 'COMPONENTS', 'DEVICES', 'SIGNALS', 'TRACKS', 'LAYERS', 'ROUTES', 'MECH']);
    expect([g.units, r.text.includes('DRAWING "Demo \'one\'"'), r.text.includes('GENCAD 1.4')]).toEqual(['INCH', true, true]);
    // 40 by 25 mm
    expect(g.edge.map((l) => l.slice(1).map(Number))).toEqual([[0, 0, 1.574803, 0], [1.574803, 0, 1.574803, 0.984252], [1.574803, 0.984252, 0, 0.984252], [0, 0.984252, 0, 0]]);
    expect([r.stats.parts, r.stats.nets, r.stats.vias, g.vias.every((v) => v.on === 'ALL')]).toEqual([demo.components.length, demo.nets.length, 3, true]);
    expect(r.warnings).toEqual(['Polygon pours written as their outlines, not the copper they are poured with']);
  });

  it('puts every pin where its pad is: parts on both sides, turned, with pads of their own shape and slots', async () => {
    expect(astray(demo)).toEqual([]);
    const d = await lamp(), r = exportGencadText(d, 'Lamp'), g = readGencad(r.text);
    expect(astray(d)).toEqual([]);
    expect([g.parts.get('U1')!.layer, g.parts.get('R1')!.layer]).toEqual(['BOTTOM', 'TOP']);
    expect(r.text).toMatch(/SHAPE "SO4" MIRRORX FLIP/);
    expect(r.warnings).toContain('Slots written as holes of their width: GenCAD has no slots (2)');
    expect(r.warnings).toContain('Pads of a shape of their own written as the pad inside it');
    // The hole with no copper is a mechanical one; the cutout, the arc of the edge and the arc of a track are there
    expect(g.holes.map((h) => [h.x, h.y, h.d].map((v) => Math.round(v * 25.4 * 100) / 100))).toEqual([[36, 21, 3]]);
    expect([g.cutouts, g.edge.filter((l) => l[0] === 'ARC').length, g.tracks.filter((t) => t.kind === 'ARC').length]).toEqual([1, 1, 1]);
    expect(g.tracks.filter((t) => t.net === 'VCC').map((t) => [t.layer, Math.round(t.width * 25.4 * 100) / 100])).toEqual([['TOP', 0.4], ['TOP', 0.4]]);
    expect(g.planes.map((p) => [p.net, p.layer])).toEqual(expect.arrayContaining([['GND', 'TOP'], ['GND', 'INNER1']]));
    expect([...g.layers]).toEqual([['TOP', 'Top Layer'], ['INNER1', 'GND_IN1'], ['BOTTOM', 'Bottom Layer']]);
  });

  it('arcs run anticlockwise from their first end to their second', async () => {
    const d = await lamp(), a = readGencad(exportGencadText(d, 'x').text).tracks.find((t) => t.kind === 'ARC')!, t = d.prims.find((p) => p.kind === 'arc' && p.layer === L.TOP)!, [x0, y0, x1, y1, cx, cy] = a.v as [number, number, number, number, number, number];
    if (t.kind !== 'arc') throw new Error();
    const turn = ((Math.atan2(y1 - cy, x1 - cx) - Math.atan2(y0 - cy, x0 - cx)) * 180) / Math.PI, sweep = ((turn % 360) + 360) % 360, own = (((t.end - t.start) % 360) + 360) % 360;
    expect(Math.abs(sweep - own)).toBeLessThan(0.1);
  });

  it('vias that do not go through say which layers they join; tented ones have no opening; free pads are test pads', () => {
    const d = readPcbDoc(newPcbDocBytes('x.PcbDoc'), 'x.PcbDoc'), at = (x: number, y: number) => ({ x: d.board.origin.x + mil(x), y: d.board.origin.y + mil(y) });
    d.board.copperStack = [L.TOP, L.MID1, L.MID1 + 1, L.BOTTOM];
    const put = (storage: string, rec: ReturnType<typeof encodeVia>) => { const s = d.streams.get(storage) ?? d.streams.set(storage, { storage, records: [] }).get(storage)!; s.records.push(rec); d.dirty.add(storage); };
    put('Vias6', encodeVia({ at: at(100, 100), diameter: mil(20), hole: mil(10), layerStart: L.TOP, layerEnd: L.MID1 }));
    put('Vias6', encodeVia({ at: at(200, 100), diameter: mil(24), hole: mil(12) }));
    put('Pads6', encodePad({ name: '1', layer: L.TOP, at: at(300, 100), w: mm(1), h: mm(1), shape: 'round' }));
    const e = readPcbDoc(writePcbDoc(d), 'y.PcbDoc');
    e.board.copperStack = [L.TOP, L.MID1, L.MID1 + 1, L.BOTTOM];
    const g = readGencad(exportGencadText(e, 'x').text);
    expect(g.errors).toEqual([]);
    expect(g.vias.map((v) => [v.on, Math.round(v.hole * 1000)])).toEqual([['LAYERSET1', 10], ['ALL', 12]]);
    expect(g.sets.get('LAYERSET1')).toEqual(['TOP', 'INNER1']);
    expect([...g.stacks.get(g.vias[0]!.stack)!.on.keys()]).toEqual(['TOP', 'INNER1', 'SOLDERMASK_TOP']);
    expect(g.testpads.map((t) => [Math.round(t.x * 1000), Math.round(t.y * 1000)])).toEqual([[300, 100]]);
  });

  it('is in the Export Wizard, and says when there is no board', () => {
    expect(EXPORTERS.find((x) => x.id === 'gencad')?.label).toBe('GenCAD (Test and Assembly)');
    const p = { name: 'Demo', sheets: [], schLibs: [], pcbLibs: [], hierarchyMode: 0, variables: [] };
    expect(exportGencad({ ...p, board: demo }).files.map((f) => f.path)).toEqual(['Demo/Demo.cad']);
    expect(exportGencad(p).messages.map((m) => m.message)).toEqual(['Nothing to export: a GenCAD file is a board, and the project has none']);
  });
});

describe('SVG files (26.259)', () => {
  const page = (name: string, svg: string) => ({ name, svg, box: { minX: 0, minY: 0, maxX: mm(100), maxY: mm(50) } });
  const art = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -500 1000 500" width="100%" height="100%" preserveAspectRatio="xMidYMid meet"><g><rect x="0" y="-500" width="1000" height="500" fill="#fffcf8"/><text>A\u0007 &amp; B</text></g></svg>';
  it('are the page at its real size, on white or on nothing, with nothing XML may not hold', () => {
    const t = svgFile(page('S.SchDoc', art));
    expect(t).toMatch(/^<\?xml version="1\.0" encoding="UTF-8"\?>\n<svg [^>]*viewBox="0 -500 1000 500" width="100mm" height="50mm">\n<title>S\.SchDoc<\/title>\n<rect x="0" y="-500" width="1000" height="500" fill="#ffffff"\/>/);
    expect([t.includes('100%'), t.includes('\u0007'), t.includes('A &amp; B'), t.match(/<svg/g)!.length]).toEqual([false, false, true, 1]);
    const bare = svgFile(page('S', art), { paper: false });
    expect([bare.includes('#ffffff'), bare.includes('#fffcf8'), bare.includes('A &amp; B')]).toEqual([false, false, true]);
    expect(() => svgFile(page('S', ''))).toThrow(/nothing drawn/);
  });
  it('are named after the document and the page, each once', () => {
    expect(svgFiles([page('Demo.SchDoc', art), page('Child.SchDoc', art), page('Demo.PcbDoc - Top Layer', art), page('Demo.PcbDoc - Top Layer', art), page('Demo.PcbDoc - (1/2)', art)], 'Demo').map((f) => f.name)).toEqual(['Demo.svg', 'Demo - Child.svg', 'Demo - Top Layer.svg', 'Demo - Top Layer 2.svg', 'Demo - (1_2).svg']);
  });
  it('from the command line: a kind for each print', async () => {
    expect(Object.keys(OUTPUT_KINDS).filter((k) => k.endsWith('-svg'))).toEqual(Object.keys(OUTPUT_KINDS).filter((k) => k.endsWith('-pdf') && k !== 'pdf3d').map((k) => k.replace('-pdf', '-svg')));
    const io = memoryIo(Object.fromEntries(demoFiles().map((f) => [`w/${f.name}`, f.bytes])));
    expect(await cli(['outputs', 'w', 'schematic-svg', 'final-svg', '-o', 'out', '-q'], io)).toBe(0);
    const names = [...io.files.keys()].filter((k) => k.startsWith('out/') && k.endsWith('.svg')).map((k) => k.slice(4));
    expect(names).toEqual(expect.arrayContaining(['Demo.svg', 'Demo - Child.svg', 'Demo - Symbols.svg', 'Demo - Final Artwork Prints - Top Layer.svg']));
    for (const n of names) { const t = new TextDecoder().decode(io.files.get(`out/${n}`)!); expect(t, n).toMatch(/^<\?xml[^>]*>\n<svg /); expect((t.match(/<g[ >]/g) ?? []).length, n).toBe((t.match(/<\/g>/g) ?? []).length); }
  });
});

describe('the example files in demo/ (26.259)', () => {
  it('say what the program says now', () => {
    const texts = (b: Uint8Array) => { const d = load(b, 'x.PcbDoc') as PcbDocument; return d.prims.flatMap((p) => (p.kind === 'text' ? [p.text] : [])); };
    expect(texts(new Uint8Array(readFileSync('demo/Demo.PcbDoc')))).toEqual(texts(demoFiles().find((f) => f.name === 'Demo.PcbDoc')!.bytes));
    expect(readdirSync('demo').filter((n) => n !== 'Sim Demo').sort()).toEqual(demoFiles().map((f) => f.name).sort());
  });
});
