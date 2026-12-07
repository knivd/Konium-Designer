/**
 * 26.225, R25: the interactive BOM page, and a board house's files in one go.
 */
import { describe, expect, it } from 'vitest';
import { ibomData, interactiveBom } from '../src/formats/ibom';
import { FAB_HOUSES, fabSet } from '../src/model/fabSets';
import { demoFiles, demoPcbDoc } from '../src/formats/synthetic/demo';
import { readPcbDoc } from '../src/formats/altium/pcbdoc';
import { unzipSync } from '../src/formats/inflate';
import { defaultPnpSetup, pnpFile } from '../src/formats/gerber/pnp';
import { bomItems } from '../src/model/bom';
import { compileProject } from '../src/model/compile';
import { compileOptions, projectSheets } from '../src/app/project';
import { boardHouseFiles, interactiveBomFile } from '../src/app/outjobRun';
import { cli, OUTPUT_KINDS } from '../src/cli/run';
import { memoryIo } from '../src/cli/io';
import { openTarget } from '../src/cli/host';
import { L } from '../src/model/layers';

const board = () => readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc');
const demo = (dir = 'work') => memoryIo(Object.fromEntries(demoFiles().map((f) => [`${dir}/${f.name}`, f.bytes])));
const text = (b: Uint8Array | undefined) => new TextDecoder().decode(b);
/** The demo project's BOM items, as the program compiles them. */
async function items() {
  const t = await openTarget(demo(), 'work');
  return bomItems(compileProject(projectSheets(t.project), compileOptions(t.project)).components);
}

describe('the interactive BOM (26.225)', () => {
  it('what the page shows of a board: every part with its side, box and pads, the lines of the bill by value and footprint, the drawing of each side', async () => {
    const doc = board(), d = ibomData(doc, { title: 'Demo', items: await items(), version: '26.225', when: new Date(Date.UTC(2026, 11, 8)) });
    expect(d.parts.map((p) => p.ref)).toEqual(doc.components.map((c) => c.designator).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })));
    expect(d.parts.every((p) => p.box[2] > p.box[0] && p.box[3] > p.box[1] && (p.pads.fill.length > 0 || p.pads.strokes.length > 0))).toBe(true);
    expect(new Set(d.parts.map((p) => p.side))).toEqual(new Set(doc.components.map((c) => (c.layer === L.BOTTOM ? 'B' : 'F'))));
    // Every part in one line, and one line for each value and footprint
    expect(d.lines.flatMap((l) => l.parts).sort((a, b) => a - b)).toEqual(d.parts.map((_, i) => i));
    expect(new Set(d.lines.map((l) => `${l.value}|${l.footprint}`)).size).toBe(d.lines.length);
    const c1 = d.lines.find((l) => l.parts.some((i) => d.parts[i]!.ref === 'C1'))!;
    expect(c1.value).toBe('10µF');
    expect(d.size).toEqual([40, 25]);
    expect(d.outline.startsWith('M')).toBe(true);
    expect(d.sides.F.pads.fill.length + d.sides.F.pads.strokes.length).toBeGreaterThan(0);
    expect(d.sides.F.silk.strokes.length).toBeGreaterThan(0);
    expect(d.made).toBe('Konium Designer 26.225, 2026-12-08');
    // The drawing's box holds the board, y down, in mils
    expect(d.box[2] - d.box[0]).toBeGreaterThan(40 / 0.0254);
    expect(d.box[3] - d.box[1]).toBeGreaterThan(25 / 0.0254);
  });

  it('a board alone gives its parts\' comments for values; a variant\'s unfitted parts are left out', () => {
    const doc = board();
    const alone = ibomData(doc, { title: 'Demo', version: 'x' });
    expect(alone.lines.every((l) => l.parts.length > 0)).toBe(true);
    expect(alone.lines.some((l) => l.value !== '')).toBe(true);
    const less = ibomData(doc, { title: 'Demo', version: 'x', notFitted: new Set(['C1', 'C2']), variant: 'Lite' });
    expect(less.parts.map((p) => p.ref)).not.toContain('C1');
    expect(less.parts.length).toBe(alone.parts.length - 2);
    expect(less.variant).toBe('Lite');
  });

  it('the page is one file: its data and script inside it, nothing fetched, and a name that could end a script element does not', async () => {
    const doc = board();
    const html = interactiveBom(doc, { title: 'Demo </script><b>x', items: await items(), version: '26.225' });
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).not.toMatch(/(src|href)\s*=\s*["']?(https?:)?\/\//i);
    expect(html).not.toMatch(/\bfetch\(|XMLHttpRequest|import\(/);
    expect((html.match(/<\/script>/g) ?? []).length).toBe(2);
    expect(html).toContain('<title>Demo &lt;/script&gt;&lt;b&gt;x: interactive BOM</title>');
    const data = JSON.parse(/<script type="application\/json" id="data">(.*)<\/script>/.exec(html)![1]!);
    expect(data.title).toBe('Demo </script><b>x');
    expect(data.parts.length).toBe(doc.components.length);
    for (const h of ['Sourced', 'Placed', 'Designators', 'Value', 'Footprint', 'Quantity', 'Front', 'Both', 'Back', 'Tracks']) expect(html, h).toContain(h);
    // The script is a program that parses
    const script = /<script>(\n\(function \(\) \{[\s\S]*?)<\/script>/.exec(html)![1]!;
    expect(() => new Function('document', 'localStorage', 'matchMedia', script)).not.toThrow();
    // The page's policy: nothing fetched, and the one script that may run is this one, by its SHA-256 (worked out here
    // by the platform's own digest); the data is a block the browser does not run
    const policy = /<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(html)![1]!;
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(script)));
    expect(policy).toBe(`default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-${btoa(String.fromCharCode(...digest))}'`);
    expect((html.match(/<script\b[^>]*>/g) ?? [])).toEqual(['<script type="application/json" id="data">', '<script>']);
    expect(html).not.toMatch(/\son[a-z]+\s*=|javascript:|\beval\(|new Function/);
    expect(html).not.toMatch(/[–—]/);
  });

  it('from the project: named after it, with the values the schematic gives', async () => {
    const t = await openTarget(demo(), 'work');
    const f = interactiveBomFile(t.project, board());
    expect(f.name).toBe('Demo - Interactive BOM.html');
    expect(f.text).toContain('<h1>Demo</h1>');
    expect(f.text).toMatch(/Demo\.PcbDoc: 40 x 25 mm, \d+ parts \(\d+ on the front, \d+ on the back\) in \d+ lines\./);
  });
});

describe('a board house\'s files in one go (26.225)', () => {
  const names = (b: Uint8Array) => unzipSync(b).map((e) => e.name);

  it('the houses, each with what its set holds and where its rules are', () => {
    expect(FAB_HOUSES.map((h) => h.id)).toEqual(['jlcpcb', 'pcbway', 'generic']);
    expect(FAB_HOUSES.filter((h) => h.id !== 'generic').every((h) => /^https:\/\/(jlcpcb\.com|www\.pcbway\.com)\//.test(h.source))).toBe(true);
    expect(() => fabSet('acme', board(), [], { name: 'Demo' })).toThrow(/acme: not a board house \(jlcpcb, pcbway, generic\)/);
  });

  it('JLCPCB: the Gerber and drill files as one zip without the reports, the BOM and the placement list in its columns, the three agreeing', async () => {
    const doc = board(), r = fabSet('jlcpcb', doc, await items(), { name: 'Demo' });
    expect(r.files.map((f) => f.name)).toEqual(['Demo-Gerber.zip', 'Demo-BOM-JLCPCB.csv', 'Demo-CPL-JLCPCB.csv']);
    const zipped = names(r.files[0]!.bytes!);
    for (const n of ['Demo.GTL', 'Demo.GBL', 'Demo.GTO', 'Demo.GTS', 'Demo.GBS', 'Demo.TXT']) expect(zipped, n).toContain(n);
    expect(zipped.some((n) => /\.(REP|RUL|EXTREP|DRR)$/i.test(n))).toBe(false);
    const bom = r.files[1]!.text.trim().split('\r\n'), cpl = r.files[2]!.text.trim().split('\r\n');
    expect(bom[0]).toBe('Comment,Designator,Footprint,LCSC Part #');
    expect(cpl[0]).toBe('Designator,Mid X,Mid Y,Layer,Rotation');
    expect(cpl.slice(1).every((l) => /^[A-Z]+\d+,-?\d+\.\d{4}mm,-?\d+\.\d{4}mm,(Top|Bottom),-?\d+(\.\d+)?$/.test(l))).toBe(true);
    // Every part of the bill is placed, under the same designator
    const placed = new Set(cpl.slice(1).map((l) => l.split(',')[0]));
    const billed = bom.slice(1).flatMap((l) => (/^(?:"[^"]*"|[^,]*),("[^"]*"|[^,]*)/.exec(l)![1]!).replace(/"/g, '').split(','));
    expect(billed.length).toBeGreaterThan(2);
    expect(billed.every((d) => placed.has(d))).toBe(true);
    // (the demo's schematic has parts its board has not placed: they are left out of the bill, and it is said)
    expect(r.notes.join('\n')).toMatch(/JLCPCB: \d+ parts? of the schematic (is|are) not on the board and left out of the bill \(/);
    // The places are the pick and place file's own (millimetres from the board's origin)
    const pnp = pnpFile(doc, defaultPnpSetup()).text.split('\n').find((l) => l.startsWith('"C1"') || l.startsWith('C1,'))!.replace(/"/g, '').split(',');
    const c1 = cpl.find((l) => l.startsWith('C1,'))!.split(',');
    expect([c1[1], c1[2]]).toEqual([`${pnp[4]}mm`, `${pnp[5]}mm`]);
  });

  it('PCBWay: the BOM as a workbook, the centroid file with surface-mount parts only and a note of the rest; another house: the plain files', async () => {
    const doc = board(), its = await items();
    const p = fabSet('pcbway', doc, its, { name: 'Demo' });
    expect(p.files.map((f) => f.name)).toEqual(['Demo-Gerber.zip', 'Demo-BOM-PCBWay.xlsx', 'Demo-Centroid-PCBWay.csv']);
    expect([p.files[1]!.bytes![0], p.files[1]!.bytes![1]]).toEqual([0x50, 0x4b]);
    const sheet = text(unzipSync(p.files[1]!.bytes!).find((e) => /sheet1\.xml$/.test(e.name))!.bytes);
    for (const h of ['Line#', 'Quantity', 'Reference Designator', 'Part Number', 'Part Description', 'Package', 'Type', 'Manufacturers Name', 'Manufacturers Part Number', 'Distributors Part Number']) expect(sheet, h).toContain(h);
    const cen = p.files[2]!.text.trim().split('\r\n');
    expect(cen[0]).toBe('Designator,Footprint,X (mm),Y (mm),Rotation,Side');
    const through = doc.components.filter((c) => doc.prims.some((x) => x.kind === 'pad' && x.component === c.index && x.layer === L.MULTI)).map((c) => c.designator);
    expect(through.length).toBeGreaterThan(0);
    expect(cen.slice(1).map((l) => l.split(',')[0]).some((d) => through.includes(d!))).toBe(false);
    expect(cen.length - 1).toBe(doc.components.length - through.length);
    expect(p.notes.join('\n')).toMatch(new RegExp(`PCBWay: ${through.length} through-hole parts? (is|are) left out of the centroid file`));
    const g = fabSet('generic', doc, its, { name: 'Demo' });
    expect(g.files.map((f) => f.name)).toEqual(['Demo-Gerber.zip', 'Demo-BOM.csv', 'Pick Place for Demo.csv']);
    expect(g.files[1]!.text.split('\r\n')[0]).toBe('Comment,Description,Designator,Footprint,Quantity');
    // A board alone: no bill, and it is said
    const alone = fabSet('jlcpcb', doc, [], { name: 'Demo' });
    expect(alone.files.map((f) => f.name)).toEqual(['Demo-Gerber.zip', 'Demo-CPL-JLCPCB.csv']);
    expect(alone.notes.join('\n')).toContain('no schematic to take the bill of materials from');
  });

  it('from the project and from the command line: the page and each house\'s set written beside the other outputs', async () => {
    const t = await openTarget(demo(), 'work');
    const notes: string[] = [];
    expect(boardHouseFiles(t.project, board(), 'jlcpcb', notes).map((f) => f.name)).toEqual(['Demo-Gerber.zip', 'Demo-BOM-JLCPCB.csv', 'Demo-CPL-JLCPCB.csv']);
    expect(Object.keys(OUTPUT_KINDS).filter((k) => OUTPUT_KINDS[k]!.own)).toEqual(['ibom', 'jlcpcb', 'pcbway', 'board-house']);
    const io = demo();
    expect(await cli(['outputs', 'work', 'ibom', 'jlcpcb', 'pcbway', 'board-house', '-o', 'out'], io)).toBe(0);
    const out = [...io.files.keys()].filter((k) => k.startsWith('out/')).map((k) => k.slice(4)).sort();
    for (const f of ['Demo - Interactive BOM.html', 'Demo-Gerber.zip', 'Demo-BOM-JLCPCB.csv', 'Demo-CPL-JLCPCB.csv', 'Demo-BOM-PCBWay.xlsx', 'Demo-Centroid-PCBWay.csv', 'Demo-BOM.csv', 'Pick Place for Demo.csv', 'Status Report.Txt']) expect(out, f).toContain(f);
    expect(text(io.files.get('out/Demo - Interactive BOM.html'))).toContain('<script type="application/json" id="data">{');
    expect(io.said.some((l) => l.startsWith('Files For JLCPCB: Demo-Gerber.zip, Demo-BOM-JLCPCB.csv, Demo-CPL-JLCPCB.csv'))).toBe(true);
    // A board alone: the page and the zip still come, the missing bill is said
    const lone = demo();
    expect(await cli(['outputs', 'work/Demo.PcbDoc', 'ibom', 'jlcpcb', '-o', 'out'], lone)).toBe(0);
    expect(lone.errors.join('\n')).toContain('no schematic to take the bill of materials from');
  });
});
