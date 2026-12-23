/**
 * 26.223, R25: the command-line tool. Its commands run here over files held in memory, on the
 * demo project: what they write and say, and the exit status a build server goes by.
 */
import { describe, expect, it } from 'vitest';
import { cli, HELP, OUTPUT_KINDS, parseArgs } from '../src/cli/run';
import { memoryIo } from '../src/cli/io';
import { openTarget, boardOfTarget } from '../src/cli/host';
import { demoFiles } from '../src/formats/synthetic/demo';
import { readPcbDoc } from '../src/formats/altium/pcbdoc';
import { compileOptions, projectSheets } from '../src/app/project';
import { runDrc } from '../src/model/drc';
import { compileProject } from '../src/model/compile';
import { EXPORTERS } from '../src/formats/exporters';
import pkg from '../package.json';

const demo = (dir = 'work') => memoryIo(Object.fromEntries(demoFiles().map((f) => [`${dir}/${f.name}`, f.bytes])));
const text = (b: Uint8Array | undefined) => new TextDecoder().decode(b);
const under = (io: ReturnType<typeof memoryIo>, dir: string) => [...io.files.keys()].filter((k) => k.startsWith(`${dir}/`)).map((k) => k.slice(dir.length + 1)).sort();

describe('the command line (26.223)', () => {
  it('the words and the options are told apart; an option that is not one, or one without its value, is said', () => {
    const a = parseArgs(['outputs', 'Demo.PrjPcb', 'gerber', '-o', 'out', '--zip', '--variant=Lite', '--bom-format', 'CSV', '-q']);
    expect(a.words).toEqual(['outputs', 'Demo.PrjPcb', 'gerber']);
    expect(a.opts).toMatchObject({ out: 'out', zip: true, variant: 'Lite', bomFormat: 'csv', quiet: true, json: false });
    expect(() => parseArgs(['drc', 'x', '--fast'])).toThrow(/--fast: no such option/);
    expect(() => parseArgs(['outputs', 'x', '-o'])).toThrow(/-o needs a value/);
    expect(() => parseArgs(['outputs', 'x', '--bom-format', 'pdf'])).toThrow(/pdf is not one of xlsx, csv, txt, html/);
  });

  it('help names every command, kind and format; the version is the build\'s; a command that is not one gives status 2', async () => {
    for (const w of ['outputs', 'outjob', 'erc', 'drc', 'convert', 'info', 'licences', ...Object.keys(OUTPUT_KINDS), ...EXPORTERS.map((e) => e.id), 'prjpcb']) expect(HELP, w).toContain(w);
    expect(HELP).not.toMatch(/[–—]/);
    const io = memoryIo();
    expect(await cli(['--help'], io)).toBe(0);
    expect(io.said.join('\n')).toContain('Exit status: 0 done; 1 a check found something');
    expect(await cli(['--version'], io)).toBe(0);
    expect(await cli([], io)).toBe(2);
    expect(await cli(['frobnicate', 'x'], io)).toBe(2);
    expect(io.errors.at(-1)).toMatch(/frobnicate: no such command/);
    expect(await cli(['drc'], io)).toBe(2);
    expect(await cli(['drc', 'nothere.PcbDoc'], io)).toBe(2);
    expect(io.errors.at(-1)).toBe('nothere.PcbDoc: no such file or folder');
    expect(pkg.scripts.build).toContain('vite build --config vite.cli.config.ts');
  });
});

describe('a design as the tool holds it (26.223)', () => {
  it('a project by its file or by its folder, with the files of the folder; a lone document gets a project of its own', async () => {
    const io = demo();
    const byFile = await openTarget(io, 'work/Demo.PrjPcb'), byFolder = await openTarget(io, 'work');
    expect([byFile.from, byFile.dir, byFile.project.name]).toEqual(['project', 'work', 'Demo.PrjPcb']);
    // (the files a project works with, as the program takes them from a folder)
    expect([...byFolder.project.files.keys()].sort()).toEqual(demoFiles().map((f) => f.name.toLowerCase()).filter((n) => !/\.xlsx$/.test(n)).sort());
    expect(byFolder.project.prj.documents.every((d) => byFolder.project.files.has(d.split(/[\\/]/).pop()!.toLowerCase()))).toBe(true);
    expect(boardOfTarget(byFile)?.name).toBe('Demo.PcbDoc');
    const lone = await openTarget(io, 'work/Demo.PcbDoc');
    expect([lone.from, lone.project.prj.documents]).toEqual(['document', ['Demo.PcbDoc']]);
    await expect(openTarget(memoryIo({ 'two/A.PrjPcb': '[Design]\n', 'two/B.PrjPcb': '[Design]\n' }), 'two')).rejects.toThrow(/2 projects in the folder \(A\.PrjPcb, B\.PrjPcb\); name one/);
    await expect(openTarget(memoryIo({ 'none/readme.txt': 'x' }), 'none')).rejects.toThrow(/no project in the folder/);
    await expect(openTarget(memoryIo({ 'x/notes.txt': 'hello' }), 'x/notes.txt')).rejects.toThrow(/not a file Konium Designer reads/);
  });
});

describe('info, erc and drc (26.223)', () => {
  it('info says what the project holds, in words and as JSON', async () => {
    const io = demo();
    expect(await cli(['info', 'work', '--json'], io)).toBe(0);
    const info = JSON.parse(io.said.join('\n'));
    const board = readPcbDoc(demoFiles().find((f) => f.name === 'Demo.PcbDoc')!.bytes, 'Demo.PcbDoc');
    expect(info.project).toBe('Demo.PrjPcb');
    expect(info.documents.every((d: { found: boolean }) => d.found)).toBe(true);
    expect(info.board).toMatchObject({ name: 'Demo.PcbDoc', components: board.components.length, nets: board.nets.length, copper_layers: 2, vias: board.prims.filter((p) => p.kind === 'via').length });
    expect(info.schematic.components).toBeGreaterThan(3);
    const words = demo();
    expect(await cli(['info', 'work/Demo.PrjPcb'], words)).toBe(0);
    expect(words.said.join('\n')).toMatch(/Board: Demo\.PcbDoc, [\d.]+ x [\d.]+ mm, 2 copper layers, \d+ components/);
  });

  it('erc compiles as the program does: the counts are the compile\'s, the status is 1 with an error, and a warning fails it only when asked', async () => {
    const io = demo();
    const code = await cli(['erc', 'work', '--json'], io);
    const r = JSON.parse(io.said.join('\n'));
    const t = await openTarget(io, 'work');
    const ref = compileProject(projectSheets(t.project), compileOptions(t.project));
    expect(projectSheets(t.project).length).toBeGreaterThan(1);
    expect(r.components).toBe(ref.components.length);
    expect(r.nets).toBe(ref.nets.length);
    expect(code).toBe(r.errors ? 1 : 0);
    expect(r.passed).toBe(!r.errors);
    const strict = demo();
    expect(await cli(['erc', 'work', '--warnings-as-errors', '-q'], strict)).toBe(r.errors || r.warnings ? 1 : 0);
    expect(strict.said).toEqual([]);
    // A board alone has nothing to compile
    const lone = demo();
    expect(await cli(['erc', 'work/Demo.PcbDoc'], lone)).toBe(2);
    expect(lone.errors.at(-1)).toMatch(/no schematic to compile/);
  });

  it('drc runs the board\'s rule check: as many violations as the program finds, status 1 when there are any, the report written when asked', async () => {
    const board = readPcbDoc(demoFiles().find((f) => f.name === 'Demo.PcbDoc')!.bytes, 'Demo.PcbDoc');
    const want = runDrc(board).violations.length;
    const io = demo();
    const code = await cli(['drc', 'work', '--json', '--report', 'out/drc.html'], io);
    const r = JSON.parse(io.said.join('\n'));
    expect(r.violations).toBe(want);
    expect(r.list.length).toBe(want);
    expect(code).toBe(want ? 1 : 0);
    expect(text(io.files.get('out/drc.html'))).toContain('Design Rule Verification Report');
    const words = demo();
    expect(await cli(['drc', 'work/Demo.PcbDoc'], words)).toBe(want ? 1 : 0);
    expect(words.said.at(-1)).toMatch(new RegExp(`^Demo\\.PcbDoc: ${want} violations?`));
    expect(words.errors.filter((l) => l.startsWith('Violation: ')).length).toBe(want);
  });
});

describe('outputs and the output job (26.223)', () => {
  it('with no kinds named: Gerber, drill, placement and BOM files and the status report, in the project\'s output folder', async () => {
    const io = demo();
    expect(await cli(['outputs', 'work/Demo.PrjPcb'], io)).toBe(0);
    const files = under(io, 'work/Project Outputs for Demo');
    for (const f of ['Demo.GTL', 'Demo.GBL', 'Demo.GTO', 'Demo.TXT', 'Demo.DRR', 'Pick Place for Demo.csv', 'Demo.xlsx', 'Status Report.Txt']) expect(files, f).toContain(f);
    expect(text(io.files.get('work/Project Outputs for Demo/Demo.GTL'))).toMatch(/^G04 |%FS/m);
    expect(text(io.files.get('work/Project Outputs for Demo/Status Report.Txt'))).toMatch(/Output: Gerber Files/);
    expect(io.said.at(-1)).toBe(`${files.length - 1} files written to work/Project Outputs for Demo`);
  });

  it('every kind writes its files; a folder or one zip as asked; the BOM in the format asked; a kind that is not one gives status 2', async () => {
    const io = demo();
    // (every kind the demo board has something for: it has no internal planes, so no plane prints)
    expect(await cli(['outputs', 'work', ...Object.keys(OUTPUT_KINDS).filter((k) => !k.startsWith('plane-')), '-o', 'out/all', '-q'], io)).toBe(0);
    const files = under(io, 'out/all');
    for (const f of ['Demo.GTL', 'Demo-Copper_Signal_Top.gbr', 'Demo.TXT', 'Pick Place for Demo.csv', 'Demo.xlsx', 'Demo.BOM', 'Demo.NET', 'Demo.xml', 'demo.tgz', 'Demo.step', 'Demo.ipc', 'Design Rule Check - Demo.html', 'Electrical Rules Check - Demo.html']) expect(files, f).toContain(f);
    expect(io.said).toEqual([]);
    const none = demo();
    expect(await cli(['outputs', 'work', 'plane-pdf', '-o', 'out/p'], none)).toBe(1);
    expect(none.errors).toEqual(['Power-Plane Set: no pages to print']);
    const z = demo();
    expect(await cli(['outputs', 'work', 'gerber', 'drill', '--zip', '-o', 'out/fab.zip'], z)).toBe(0);
    const zipped = z.files.get('out/fab.zip')!;
    expect([zipped[0], zipped[1]]).toEqual([0x50, 0x4b]);
    expect(under(z, 'out')).toEqual(['fab.zip']);
    const csv = demo();
    expect(await cli(['outputs', 'work', 'bom', '--bom-format', 'csv', '-o', 'out'], csv)).toBe(0);
    expect(text(csv.files.get('out/Demo.csv')).split('\n')[0]).toMatch(/^Comment,Description,Designator/);
    const bad = demo();
    expect(await cli(['outputs', 'work', 'gerbil'], bad)).toBe(2);
    expect(await cli(['outputs', 'work', 'bom', '--variant', 'Nope'], bad)).toBe(2);
    expect(bad.errors).toEqual([expect.stringMatching(/^gerbil: not a kind of output/), 'Demo.PrjPcb has no variant called Nope']);
    // A board alone has no schematic for a BOM: the other files are written, and the status says one output was not made
    const lone = demo();
    expect(await cli(['outputs', 'work/Demo.PcbDoc', 'gerber', 'bom', '-o', 'out'], lone)).toBe(1);
    expect(under(lone, 'out')).toContain('Demo.GTL');
    expect(lone.errors.join('\n')).toMatch(/Bill of Materials: nothing to compile/);
  });

  it('outjob runs the job\'s containers: the files of Folder Structure, a PDF container as a PDF (tests/pdf224)', async () => {
    const io = demo();
    const code = await cli(['outjob', 'work/Demo.PrjPcb', '-o', 'out/job'], io);
    const files = under(io, 'out/job');
    expect(files).toContain('Status Report.Txt');
    expect(files.some((f) => /\.GTL$/.test(f))).toBe(true);
    expect(code).toBe(0);
    expect(await cli(['outjob', 'work/Demo.PrjPcb', 'Missing.OutJob'], demo())).toBe(2);
    expect(await cli(['outjob', 'work/Demo.PrjPcb', '--container', 'No Such'], demo())).toBe(2);
    expect(await cli(['outjob', 'work/Demo.PcbDoc'], demo())).toBe(2);
  });
});

describe('convert, and another tool\'s files as a design (26.223)', () => {
  it('writes the project in each format the Export Wizard has, and as the project\'s own files', async () => {
    const io = demo();
    for (const e of EXPORTERS) expect(await cli(['convert', 'work', e.id, '-o', `out/${e.id}`, '-q'], io), e.id).toBe(0);
    expect(under(io, 'out/kicad').some((f) => f.endsWith('Demo.kicad_pro'))).toBe(true);
    expect(under(io, 'out/kicad').some((f) => f.endsWith('Demo.kicad_pcb'))).toBe(true);
    expect(under(io, 'out/specctra').some((f) => f.endsWith('.dsn'))).toBe(true);
    expect(await cli(['convert', 'work', 'prjpcb', '-o', 'out/own'], io)).toBe(0);
    expect(under(io, 'out/own')).toEqual(expect.arrayContaining(['Demo.PrjPcb', 'Demo.SchDoc', 'Demo.PcbDoc']));
    expect(await cli(['convert', 'work', 'gerber'], io)).toBe(2);
    expect(await cli(['convert', 'work'], io)).toBe(2);
  });

  it('a KiCad project is imported and then worked on as any design: checked, its fabrication files written, and written back as a project', async () => {
    const io = demo();
    expect(await cli(['convert', 'work', 'kicad', '-o', 'k', '-q'], io)).toBe(0);
    // (the exporter writes into a folder named after the project; the folder over it finds the project there)
    const t = await openTarget(io, 'k');
    expect(t.from).toMatch(/KiCad/);
    expect(boardOfTarget(t)?.components.length).toBe(readPcbDoc(demoFiles().find((f) => f.name === 'Demo.PcbDoc')!.bytes, 'Demo.PcbDoc').components.length);
    const said = io.said.length;
    expect(await cli(['outputs', 'k/Demo/Demo.kicad_pro', 'gerber', 'drill', '-o', 'k/out'], io)).toBe(0);
    expect(io.said[said]).toMatch(/^Demo\.kicad_pro: imported \(KiCad/);
    expect(under(io, 'k/out')).toEqual(expect.arrayContaining(['Demo.GTL', 'Demo.TXT']));
    expect(await cli(['convert', 'k', 'prjpcb', '-o', 'k/own', '-q'], io)).toBe(0);
    expect(under(io, 'k/own').some((f) => /\.PcbDoc$/.test(f))).toBe(true);
    const info = memoryIo(Object.fromEntries(io.files));
    expect(await cli(['info', 'k', '--json'], info)).toBe(0);
    expect(JSON.parse(info.said.join('\n')).board.copper_layers).toBe(2);
  });
});
