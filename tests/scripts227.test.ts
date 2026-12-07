/**
 * 26.227, R25: scripts on schematic sheets, and scripts run from the command line.
 */
import { describe, expect, it } from 'vitest';
import { sheetRuntime, type SheetMain, type SheetSnapshot } from '../src/scripting/sheetRuntime';
import { applySheetScript, sheetSnapshot } from '../src/scripting/sheet';
import type { ScriptMessage, ScriptOp } from '../src/scripting/runtime';
import { checkedMessage } from '../src/scripting/outcome';
import { SCRIPT_PARAMS, scriptSpeaksOf, workerSource } from '../src/scripting/sandbox';
import { REFERENCE, documentedNames, type ApiOf } from '../src/scripting/reference';
import { EXAMPLES, NEW_SHEET_SCRIPT } from '../src/scripting/examples';
import { SCRIPT, SHEET_SCRIPT_API } from '../src/ai/jobs';
import { demoFiles } from '../src/formats/synthetic/demo';
import { load, save } from '../src/formats/registry';
import { compileProject } from '../src/model/compile';
import { compileOptions, projectSheets } from '../src/app/project';
import type { SchDocument } from '../src/model/sch';
import { UndoStack } from '../src/core/undo';
import { runScriptCode } from '../src/cli/script';
import { cli } from '../src/cli/run';
import { memoryIo } from '../src/cli/io';
import { openTarget } from '../src/cli/host';

const PARAMS = SCRIPT_PARAMS(true);
function run(snap: SheetSnapshot, body: string): Promise<ScriptMessage> {
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const main = new Function(...PARAMS, `const console = { log: print, info: print, warn: print, error: print, debug: print };\nreturn (async () => {\n${body}\n})();`) as SheetMain;
  return new Promise((res) => sheetRuntime(snap, main, res));
}
const demo = (dir = 'work') => memoryIo(Object.fromEntries(demoFiles().map((f) => [`${dir}/${f.name}`, f.bytes])));
const sheetDoc = (): SchDocument => { const f = demoFiles().find((x) => x.name === 'Demo.SchDoc')!; return load(f.bytes, f.name) as SchDocument; };
/** The demo sheet as a script sees it, with the project compiled for its pins' nets. */
async function snap(doc = sheetDoc(), selection = new Set<string>()): Promise<SheetSnapshot> {
  const t = await openTarget(demo(), 'work');
  return sheetSnapshot(doc, selection, compileProject(projectSheets(t.project), compileOptions(t.project)));
}
const documented = (of: ApiOf): Set<string> => new Set(REFERENCE.flatMap((s) => s.blocks).flatMap((b) => ('api' in b && b.api === of ? documentedNames(b.rows) : [])));
const ops = (m: ScriptMessage): ScriptOp[] => (m.type === 'done' ? m.ops : []);

describe('a schematic sheet for a script (26.227)', () => {
  it('what a script sees: the parts with their parameters and pins on their nets, the wires, labels, ports and texts, in millimetres', async () => {
    const doc = sheetDoc(), s = await snap(doc);
    expect(s.kind).toBe('sheet');
    expect(s.name).toBe('Demo.SchDoc');
    expect(s.width).toBeGreaterThan(200);
    expect(s.height).toBeGreaterThan(100);
    expect(s.parts.length).toBeGreaterThan(3);
    expect(s.parts.every((p) => /^c\d+$/.test(p.id) && p.designator && p.unit >= 1 && p.units >= p.unit && p.x > 0 && p.x < s.width && p.y > 0 && p.y < s.height)).toBe(true);
    expect(s.parts.some((p) => p.comment && p.footprint)).toBe(true);
    const pins = s.parts.flatMap((p) => p.pins);
    expect(pins.length).toBeGreaterThan(6);
    // Pins on wires have the project's nets; the sheet's nets are those
    expect(pins.filter((p) => p.net).length).toBeGreaterThan(4);
    expect(new Set(pins.map((p) => p.net).filter(Boolean))).toEqual(new Set(s.nets));
    expect(s.wires.length).toBeGreaterThan(2);
    expect(s.wires.every((w) => w.points.length >= 2 && /^s:\d+$/.test(w.id))).toBe(true);
    // A selection comes through by the editor's keys
    const first = Number(s.parts[0]!.id.slice(1));
    expect((await snap(doc, new Set([`o${first}`]))).selection).toEqual([s.parts[0]!.id]);
    // Without a compile the pins have no nets
    expect(sheetSnapshot(doc, new Set()).nets).toEqual([]);
  });

  it('the Scripting Reference and what the AI is told match the runtime, member for member', async () => {
    const m = await run(await snap(), `
      const t = sheet.addText({ x: 10, y: 10, text: 'x' });
      print(JSON.stringify({ sheet: Object.keys(sheet), part: Object.keys(sheet.parts[0]), pin: Object.keys(sheet.parts.find((p) => p.pins.length).pins[0]), wire: Object.keys(sheet.wires[0]),
        words: Object.keys(t), sheetnet: Object.keys(sheet.net(sheet.nets[0])) }));`);
    expect(m.type === 'error' ? m.message : 'done').toBe('done');
    const keys = JSON.parse(m.log[0]!) as Record<string, string[]>;
    for (const of of ['sheet', 'part', 'pin', 'wire', 'words', 'sheetnet'] as const) expect([...documented(of)].sort(), of).toEqual([...keys[of]!].sort());
    const all = new Set((['sheet', 'part', 'pin', 'wire', 'words', 'sheetnet'] as ApiOf[]).flatMap((of) => [...documented(of)]));
    expect([...all].filter((n) => !new RegExp(`\\b${n}\\b`).test(SHEET_SCRIPT_API))).toEqual([]);
    // The job that writes a script is given the sheet's own API for a sheet, and the board's for a board
    const forSheet = SCRIPT.messages({ request: 'list the parts', kind: 'sheet' }), forBoard = SCRIPT.messages({ request: 'list the parts', kind: 'board' });
    expect(String(forSheet[0]!.content)).toContain('sheet.parts');
    expect(String(forSheet[0]!.content)).not.toContain('board.components');
    expect(String(forSheet[1]!.content)).toContain('schematic sheet');
    expect(String(forBoard[0]!.content)).toContain('board.components');
    expect(String(forBoard[0]!.content)).not.toContain('sheet.parts');
  });

  it('every sheet example runs on the demo sheet, and its changes are made', async () => {
    const codes = [...REFERENCE.flatMap((s) => s.blocks).flatMap((b) => ('code' in b && b.run === 'sheet' ? [b.code] : [])), ...EXAMPLES.filter((e) => e.on === 'sheet').map((e) => e.code), NEW_SHEET_SCRIPT];
    expect(codes.length).toBeGreaterThanOrEqual(5);
    for (const code of codes) {
      const doc = sheetDoc(), m = await run(await snap(doc), code);
      expect(m.type === 'error' ? m.message : 'done', code).toBe('done');
      new UndoStack().transact('Run script', (tx) => applySheetScript(doc, ops(m), tx));
    }
    // The examples of a sheet are told from a board's by what they speak of
    for (const e of EXAMPLES) expect(scriptSpeaksOf(e.code), e.name).toEqual({ board: e.on !== 'sheet', sheet: e.on === 'sheet' });
    expect(scriptSpeaksOf('// uses board.x\nprint(1)')).toEqual({ board: false, sheet: false });
  });

  it('a script\'s changes are made on the sheet in one step: parameters set, added and taken away, comment, designator, footprint, words, a text placed and one removed', async () => {
    const doc = sheetDoc(), before = await snap(doc);
    const target = before.parts.find((p) => Object.keys(p.parameters).length > 0 && p.footprint) ?? before.parts[0]!;
    const had = Object.keys(target.parameters)[0];
    const m = await run(before, `
      const p = sheet.parts.find((x) => x.id === ${JSON.stringify(target.id)});
      p.setParameter('Tolerance', '1%').setParameter('tolerance', '5%');
      ${had ? `p.removeParameter(${JSON.stringify(had)});` : ''}
      p.setComment('4k7').setDesignator('R99').setDescription('Changed by a script').setFootprint('TESTFP');
      print(p.parameter('TOLERANCE'), p.comment, p.designator, p.footprint, Object.keys(p.parameters).length);
      const t = sheet.addText({ x: mil(300), y: mil(300), text: 'made' });
      const gone = sheet.addText({ x: 1, y: 1, text: 'never' }); gone.remove();
      t.setText('made by a script');
      const l = sheet.addNetLabel({ x: mil(500), y: mil(500), text: 'NEWNET' });
      if (sheet.labels.length > 1) sheet.labels[0].setText('RENAMED');
      sheet.select([p, t, l]);
      print(sheet.selected.length, sheet.texts.some((x) => x.text === 'never'));`);
    expect(m.type === 'error' ? m.message : 'done').toBe('done');
    expect(m.log[0]).toBe(`5% 4k7 R99 TESTFP ${Object.keys(target.parameters).length + 1 - (had ? 1 : 0)}`);
    expect(m.log[1]).toBe('3 false');
    const checked = checkedMessage(JSON.parse(JSON.stringify(m)));
    expect(checked && checked.type === 'done' ? checked.ops : null).toEqual(ops(m));
    const undo = new UndoStack();
    let res: ReturnType<typeof applySheetScript> | null = null;
    const bytesBefore = save(doc);
    undo.transact('Run script', (tx) => { res = applySheetScript(doc, ops(m), tx); });
    const done = res as ReturnType<typeof applySheetScript> | null;
    expect(done!.summary).toMatch(/^1 part changed(, 1 text changed)?, 2 placed$/);
    const after = await snap(doc);
    const now = after.parts.find((p) => p.designator === 'R99')!;
    expect([now.comment, now.description, now.footprint]).toEqual(['4k7', 'Changed by a script', 'TESTFP']);
    expect(Object.entries(now.parameters).find(([k]) => k.toLowerCase() === 'tolerance')).toEqual(['Tolerance', '5%']);
    if (had) expect(had in now.parameters).toBe(false);
    expect(Object.keys(now.parameters).length).toBe(Object.keys(target.parameters).length + 1 - (had ? 1 : 0));
    expect(after.texts.map((t) => t.text)).toContain('made by a script');
    expect(after.texts.map((t) => t.text)).not.toContain('never');
    expect(after.labels.map((l) => l.text)).toContain('NEWNET');
    // The selection: the part and the two placed, by the editor's keys, as the sheet now stands
    expect(done!.select!.length).toBe(3);
    const names = done!.select!.map((k) => doc.objects[Number(k.slice(1))]!).map((o) => (o.kind === 'component' ? o.designator : o.kind === 'text' ? o.text : ''));
    expect(names.sort()).toEqual(['NEWNET', 'R99', 'made by a script']);
    // The other parts are as they were
    for (const p of before.parts) if (p.id !== target.id) expect(after.parts.find((q) => q.designator === p.designator)?.parameters, p.designator).toEqual(p.parameters);
    // Saved and read back; and one Undo takes it all back
    const again = load(save(doc), 'Demo.SchDoc') as SchDocument;
    expect((await snap(again)).parts.find((p) => p.designator === 'R99')?.comment).toBe('4k7');
    undo.undo();
    expect(save(doc)).toEqual(bytesBefore);
  });

  it('what comes back from a script is checked: a sheet\'s changes as they are, anything else refused; a board takes none of a sheet\'s', async () => {
    const ok = checkedMessage({ type: 'done', log: [], files: [], ops: [
      { op: 'comment', id: 'c3', value: '10k' }, { op: 'param', id: 'c3', name: ' MPN ', value: null }, { op: 'words', id: 's:12', value: 'a\nb' },
      { op: 'place', id: 'new1', kind: 'netlabel', x: 1, y: 2, text: 'VCC' }, { op: 'footprint', id: 'c3', value: ' 0603 ' }, { op: 'description', id: 'c3', value: '' },
    ] });
    expect(ok && ok.type === 'done' ? ok.ops : null).toEqual([
      { op: 'comment', id: 'c3', value: '10k' }, { op: 'param', id: 'c3', name: 'MPN', value: null }, { op: 'words', id: 's:12', value: 'a\nb' },
      { op: 'place', id: 'new1', kind: 'netlabel', x: 1, y: 2, text: 'VCC' }, { op: 'footprint', id: 'c3', value: '0603' }, { op: 'description', id: 'c3', value: '' },
    ]);
    for (const bad of [{ op: 'param', id: 'c3', name: '', value: 'x' }, { op: 'param', id: 'c3', name: 'a', value: { toString: 1 } }, { op: 'place', id: 'new1', kind: 'wire', x: 1, y: 2, text: 'x' },
      { op: 'comment', id: '../x', value: 'y' }, { op: 'words', id: 's:1', value: 5 }, { op: 'footprint', id: 'c1', value: '   ' }, { op: 'place', id: 'new1', kind: 'text', x: 'NaN', y: 2, text: 'x' }]) {
      expect(checkedMessage({ type: 'done', log: [], files: [], ops: [bad] })?.type, JSON.stringify(bad)).toBe('error');
    }
    // A change for an object that is not there fails the whole run before anything is made
    const doc = sheetDoc(), bytes = save(doc);
    expect(() => new UndoStack().transact('Run script', (tx) => applySheetScript(doc, [{ op: 'comment', id: 'c99999', value: 'x' }], tx))).toThrow(/No part c99999/);
    expect(() => new UndoStack().transact('Run script', (tx) => applySheetScript(doc, [{ op: 'compMove', id: 'c1', x: 1, y: 1 }], tx))).toThrow(/A sheet takes no change of the kind "compMove"/);
    expect(save(doc)).toEqual(bytes);
    // The worker's source gives a sheet's script `sheet`, a board's `board`
    expect(workerSource('print(1)', true).src).toContain('async function (sheet, output, print, mm, mil, inch, toMil, toInch)');
    expect(workerSource('print(1)').src).toContain('async function (board, output, print, mm, mil, inch, toMil, toInch)');
  });
});

describe('scripts from the command line (26.227)', () => {
  it('the runtime in a context of its own: what a script prints, changes and writes comes back; an error has its line; a loop is stopped; Node is not there', async () => {
    const s = await snap();
    const r = await runScriptCode('print(sheet.parts.length);\nsheet.parts[0].setComment("x");\noutput.text("a.txt", "hello");', s);
    expect(r.type).toBe('done');
    if (r.type !== 'done') return;
    expect([r.log, r.ops.length, r.files]).toEqual([[String(s.parts.length)], 1, [{ name: 'a.txt', text: 'hello' }]]);
    const e = await runScriptCode('print(1);\nprint(2);\nsheet.nothing.there;', s);
    expect(e).toMatchObject({ type: 'error', line: 3, log: ['1', '2'] });
    expect(e.type === 'error' && e.message).toMatch(/Cannot read properties of undefined/);
    const syntax = await runScriptCode('print(1);\nlet = ;', s);
    expect(syntax).toMatchObject({ type: 'error', line: 2 });
    const loop = await runScriptCode('for (;;) {}', s, 300);
    expect(loop.type === 'error' && loop.message).toMatch(/^Stopped after/);
    const node = await runScriptCode('print(typeof process, typeof require, typeof fetch, typeof globalThis.setTimeout);', s);
    expect(node.type === 'done' && node.log).toEqual(['undefined undefined undefined undefined']);
  }, 20000);

  it('run: a board\'s script on the board, a sheet\'s on each sheet; its lines said, its files written, its changes saved only with --save', async () => {
    const io = demo();
    io.files.set('work/report.js', new TextEncoder().encode('print(board.name, board.components.length);\noutput.csv("parts.csv", board.components.map((c) => [c.designator, c.footprint]));\n'));
    io.files.set('work/value.js', new TextEncoder().encode('// Marks every part of the sheet\nfor (const p of sheet.parts) p.setParameter("Checked", "yes");\nprint(sheet.name, sheet.parts.length);\n'));
    io.files.set('work/broken.js', new TextEncoder().encode('print("a");\nthrow new Error("No such thing");\n'));
    const sheetBytes = io.files.get('work/Demo.SchDoc')!;
    expect(await cli(['run', 'work', 'work/report.js', '-o', 'out'], io)).toBe(0);
    expect(io.said.join('\n')).toMatch(/^Demo 4\nDemo\.PcbDoc: nothing changed\n1 file written to out$/);
    expect(new TextDecoder().decode(io.files.get('out/parts.csv'))).toBe('J1,HDR1X2\r\nC1,0805\r\nU1,SOT-223\r\nC2,0805\r\n');
    // A sheet's script goes over the project's sheets; without --save the files are as they were
    io.said.length = 0;
    expect(await cli(['run', 'work', 'work/value.js'], io)).toBe(0);
    const told = io.said.join('\n');
    expect(told).toMatch(/Demo\.SchDoc \d+\nDemo\.SchDoc: \d+ parts? changed; not saved/);
    expect(told).toMatch(/documents? changed and not saved: --save writes (it|them)$/);
    expect(io.files.get('work/Demo.SchDoc')).toBe(sheetBytes);
    // With --save the document is written, and holds the change
    io.said.length = 0;
    expect(await cli(['run', 'work', 'work/value.js', '--on', 'demo.schdoc', '--save'], io)).toBe(0);
    expect(io.said.join('\n')).toMatch(/Demo\.SchDoc: \d+ parts? changed; saved$/);
    const saved = load(io.files.get('work/Demo.SchDoc')!, 'Demo.SchDoc') as SchDocument;
    expect(sheetSnapshot(saved, new Set()).parts.every((p) => p.parameters.Checked === 'yes')).toBe(true);
    // A script that fails: its lines so far, the error with its line, status 1, nothing changed
    io.said.length = 0; io.errors.length = 0;
    expect(await cli(['run', 'work', 'work/broken.js'], io)).toBe(1);
    expect(io.said).toEqual(['a']);
    expect(io.errors.join('\n')).toMatch(/^Demo\.PcbDoc: line 2: No such thing\. Nothing was changed\.$/);
    // What is not understood
    expect(await cli(['run', 'work'], demo())).toBe(2);
    expect(await cli(['run', 'work', 'work/nothere.js'], demo())).toBe(2);
    expect(await cli(['run', 'work', 'work/report.js', '--on', 'Other.PcbDoc'], io)).toBe(2);
  }, 30000);
});
