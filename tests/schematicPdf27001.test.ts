/**
 * 27.001: a published schematic (a PDF that draws it with lines) redrawn as a project. The published schematics here are Konium's own:
 * the demo project and designs made from blocks, printed and read back. What comes back has to be the same circuit.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { cli } from '../src/cli/run';
import { memoryIo } from '../src/cli/io';
import { makeDesign } from '../src/cli/make';
import { schematics } from './tools/showcase/sch';
import { project } from './tools/showcase/project';
import { pagesOf, type ReadPdf } from '../src/cli/schematic';
import { EXAMPLES } from '../src/design/examples';
import { loadBlockParts } from '../src/design/parts';
import { SR } from '../src/model/sch';
import { readSchDoc } from '../src/formats/altium/schdoc';
import { demoFiles } from '../src/formats/synthetic/demo';
import { compileProject } from '../src/model/compile';
import { SCH_COLOUR } from '../src/model/schPlace';
import { DEFAULTS, updateSettings } from '../src/core/settings';
import { ADVICE, remindToCheck } from '../src/app/dialogs/CheckResult';
import { closeDialog, dialogStack } from '../src/app/dialogs';
import { openSchematic, readSchematic, type SchematicResult } from '../src/schread';
import { markIndex } from '../src/schread/marks';
import { membersOf, netsOf } from '../src/schread/nets';
import { readPage } from '../src/schread/read';
import { readInk, type Ink } from '../src/schread/ink';
import type { PageRead } from '../src/schread/types';

type Files = Record<string, Uint8Array>;
/** The project's schematic print. */
async function printed(files: Files, prj: string): Promise<Uint8Array> {
  const io = memoryIo(files); expect(await cli(['outputs', prj, 'schematic-pdf', '-o', '/out'], io), io.errors.join('\n')).toBe(0); return [...io.files].find(([k]) => /\.pdf$/i.test(k))![1];
}
const sheetsOf = (files: Files) => Object.entries(files).filter(([k]) => /\.schdoc$/i.test(k)).map(([k, b]) => ({ name: k.split('/').pop()!, doc: readSchDoc(b, k) }));
/** Every net as the pins on it. A pin that has no number on paper goes by its part alone: a resistor may come back the other way round. */
function circuit(nets: { pins: { designator: string; pin: string }[] }[], sure?: Set<string>): string[] {
  return nets.map((n) => [...new Set(n.pins.map((p) => (!sure || sure.has(`${p.designator}.${p.pin}`) ? `${p.designator}.${p.pin}` : p.designator)))].sort().join(' ')).filter((s) => s.includes(' ')).sort();
}
const onPaper = (r: SchematicResult) => new Set(r.pages.flatMap((p) => p.parts.flatMap((q) => q.pins.filter((x) => !x.assumed).map((x) => `${q.designator}.${x.number}`))));
const compiled = (r: SchematicResult) => compileProject(r.sheets.map((s) => ({ name: s.name, doc: readSchDoc(s.bytes, s.name) })), { scope: 3 });
async function made(name: string): Promise<{ files: Files; prj: string }> {
  const e = EXAMPLES.find((x) => x.name === name)!, io = memoryIo(); await makeDesign(io, { name: e.name, uses: e.asks } as never, '/m', { sheetOnly: true }); const files = Object.fromEntries(io.files); return { files, prj: Object.keys(files).find((k) => /\.prjpcb$/i.test(k))! };
}

let demo: Files, demoPdf: Uint8Array;
beforeAll(async () => { await loadBlockParts(); demo = Object.fromEntries(demoFiles().map((f) => [f.name, f.bytes])); demoPdf = await printed(demo, 'Demo.PrjPcb'); });

describe('the same circuit comes back', () => {
  const back = async (files: Files, prj: string, pdf?: Uint8Array, pages?: number[]) => {
    const o = await openSchematic(pdf ?? await printed(files, prj), 'Back.pdf'), r = await readSchematic(o, pages ?? o.kinds.map((k) => k.page)), was = compileProject(sheetsOf(files), {}), now = compiled(r), sure = onPaper(r); await o.pdf.close();
    expect(now.components.map((c) => c.designator).sort()).toEqual(was.components.map((c) => c.designator).sort()); expect(sure.size).toBeGreaterThan(6); expect(circuit(now.nets, sure)).toEqual(circuit(was.nets, sure)); return r;
  };
  it('the demo project: its sheet, its parts, its library and the PDF, in a project', async () => {
    const r = await back({ 'Demo.SchDoc': demo['Demo.SchDoc']! }, 'Demo.PrjPcb', demoPdf, [1]);
    expect(r.project.name).toBe('Back.PrjPcb'); expect(r.library.name).toBe('Back.SchLib'); expect(r.source).toBe('Back.pdf'); const prj = new TextDecoder('latin1').decode(r.project.bytes); for (const n of [...r.sheets.map((s) => s.name), 'Back.SchLib', 'Back.pdf']) expect(prj).toContain(n);
  });
  it.each(EXAMPLES.slice(0, 5).map((e) => e.name))('%s, made from blocks', async (name) => { const d = await made(name); await back(d.files, d.prj); }, 60000);
  it('four sheets with 130 parts, the signs of supplies and grounds in the wires\' own colour and so close that they touch (27.004)', async () => {
    const files: Files = Object.fromEntries(schematics().map((f) => [f.name, f.bytes])); files['Showcase.PrjPcb'] = project(Object.keys(files)); const r = await back(files, 'Showcase.PrjPcb'); expect(r.pages).toHaveLength(4); expect(r.parts).toBe(130);
    expect(r.pages.flatMap((p) => p.powers).filter((w) => w.name === '+3V3').length).toBeGreaterThan(50); expect(r.doubts.some((d) => /not on the sheet|not in the PDF/.test(d.what))).toBe(false);
  }, 60000);
  it('an area painted in triangles with its sides drawn after it is one shape: ports, sheet symbols, notes (27.004)', async () => {
    const o = await openSchematic(demoPdf, 'Demo.pdf'), ink = o.inks.get(2)!.ink; await o.pdf.close(); const whole = ink.strokes.filter((q) => q.closed && q.fill !== null && q.stroke !== null && q.pts.length > 4 && q.pts.length < 9);
    // (11 ports, the eight entries of the sheet symbol, the symbol itself, the note, the bodies of two parts)
    expect(whole.length).toBeGreaterThan(20); expect(ink.strokes.filter((q) => q.closed && q.fill !== null && q.stroke === null && q.pts.length === 4 && Math.max(...q.pts.map((v) => v.x)) - Math.min(...q.pts.map((v) => v.x)) > 20)).toEqual([]);
  }, 60000);
  it('values, names of pins and places are those of the print', async () => {
    const d = await made(EXAMPLES[0]!.name), o = await openSchematic(await printed(d.files, d.prj), 'A.pdf'), r = await readSchematic(o, [1]), was = sheetsOf(d.files)[0]!.doc, now = readSchDoc(r.sheets[0]!.bytes, 'x'), a = compileProject([{ name: 'a', doc: was }], {}), b = compileProject([{ name: 'a', doc: now }], {});
    const say = (c: typeof a) => c.components.map((x) => `${x.designator} ${x.comment}`).sort(); expect(say(b)).toEqual(say(a));
    // (pins with their names, by the parts of the page)
    expect(r.pages[0]!.parts.filter((p) => p.pins.length > 4).every((p) => p.pins.filter((q) => q.name).length > p.pins.length / 2)).toBe(true); expect(r.pages[0]!.grid).toBe(true);
  }, 60000);
});

describe('drawn as every sheet of Konium is', () => {
  it('its colours are the standard ones and its font is one', async () => {
    const o = await openSchematic(demoPdf, 'Demo.pdf'), r = await readSchematic(o, [1]), doc = readSchDoc(r.sheets[0]!.bytes, 'x'), of = (n: number) => doc.records.filter((x) => x.bag?.int('RECORD') === n).map((x) => x.bag!);
    expect(new Set(of(SR.WIRE).map((x) => x.int('COLOR')))).toEqual(new Set([SCH_COLOUR.wire])); for (const l of of(SR.NET_LABEL)) expect([l.int('COLOR'), l.int('FONTID')]).toEqual([SCH_COLOUR.netLabel, 1]);
    for (const p of of(SR.POWER_PORT)) expect(p.int('COLOR')).toBe(SCH_COLOUR.power); expect(of(31)[0]!.get('FONTNAME1')).toBe('Times New Roman');
    // The page it came from is said on the sheet itself, for the Original panel
    expect(of(31)[0]!.get('KONIUMPDF')).toMatch(/^1;[\d.]+;-?[\d.]+;-?[\d.]+;Demo\.pdf$/);
  });
});

describe('the list of nets that a PDF may carry', () => {
  const mark = (level: number, title: string) => ({ level, title });
  it('is read from its bookmarks, in the languages it is printed in', () => {
    const m = markIndex([mark(0, 'Components'), mark(1, 'U1'), mark(0, 'Nets'), mark(1, 'VIN'), mark(2, 'Pins'), mark(3, 'C1-1'), mark(3, 'U1-3'), mark(1, 'GND'), mark(2, 'Pins'), mark(3, 'C1-2'), mark(0, 'Ports'), mark(1, 'X')]);
    expect(m.nets).toEqual([{ name: 'VIN', pins: [{ des: 'C1', pin: '1' }, { des: 'U1', pin: '3' }] }, { name: 'GND', pins: [{ des: 'C1', pin: '2' }] }]);
  });
  it('gives pins their numbers where the drawing shows none, and says what was read otherwise', async () => {
    const was = compileProject([{ name: 'Demo.SchDoc', doc: readSchDoc(demo['Demo.SchDoc']!, 'x') }], {}), said = was.nets.map((n) => ({ name: n.name, pins: n.pins.map((p) => ({ des: p.designator, pin: p.pin })) })), o = await openSchematic(demoPdf, 'Demo.pdf');
    const own = await readSchematic(o, [1]), r = await readSchematic({ ...o, said }, [1]); expect(own.doubts.some((d) => /by the PDF's own list/.test(d.what))).toBe(false);
    // Every pin has the number it has in the design, those of resistors and capacitors too
    expect(circuit(compiled(r).nets)).toEqual(circuit(was.nets)); expect(r.doubts.filter((d) => /own list/.test(d.what))).toEqual([]);
    // Two names on what is one net here
    const n = said.findIndex((x) => x.pins.length > 3), cut = said.map((x, i) => (i === n ? { ...x, pins: x.pins.slice(0, 2) } : x)); cut.push({ name: 'OTHER', pins: said[n]!.pins.slice(2) }); const w = await readSchematic({ ...o, said: cut }, [1]); expect(w.doubts.some((d) => /two nets by the PDF's own list, and were read as one$/.test(d.what))).toBe(true);
  });
  it('a bus\'s name stands for its members', () => { expect(membersOf('D[0..3]')).toEqual(['D0', 'D1', 'D2', 'D3']); expect(membersOf('SDA')).toBeNull(); });
});

describe('from the command line', () => {
  const run = async (io: ReturnType<typeof memoryIo>, ...args: string[]) => { const n = io.said.length, e = io.errors.length, status = await cli(args, io); return { status, out: [...io.said.slice(n), ...io.errors.slice(e)].join('\n') }; };
  it('writes the project into a folder of the PDF\'s name; the other commands take it from there', async () => {
    const io = memoryIo({ 'in/Board.pdf': demoPdf }), r = await run(io, 'schematic', 'in/Board.pdf', '--json', '-q'), m = JSON.parse(r.out) as ReadPdf; expect(r.status).toBe(0);
    expect(m).toMatchObject({ pdf: 'Board.pdf', library: 'Board.SchLib', folder: 'in/Board' }); expect(m.pages.map((p) => [p.title, p.is, p.read])).toEqual([['Demo.SchDoc', 'schematic', true], ['Symbols.SchDoc', 'schematic', true], ['Child.SchDoc', 'drawing', false]]); expect(m.files).toHaveLength(5); for (const f of m.files) expect(io.files.has(`in/Board/${f}`), f).toBe(true);
    expect((await run(io, 'trace', 'in/Board', 'VIN')).out).toContain('J1.1'); expect(io.files.get('in/Board/Board.pdf')).toEqual(demoPdf);
    // Not over what is there
    expect(await run(io, 'schematic', 'in/Board.pdf')).toMatchObject({ status: 2, out: expect.stringMatching(/has a project in it already: --replace/) }); expect((await run(io, 'schematic', 'in/Board.pdf', '--replace')).status).toBe(0);
  });
  it('--list only says what the pages are; --pages takes some of them', async () => {
    const io = memoryIo({ 'Board.pdf': demoPdf }), l = await run(io, 'schematic', 'Board.pdf', '--list'); expect(l).toMatchObject({ status: 0, out: expect.stringMatching(/3 pages, made by Konium Designer.*\n {2}1 {2}a schematic \(Demo\.SchDoc\)\n {2}2 {2}a schematic.*\n {2}3 {2}a drawing, not a schematic/) }); expect([...io.files.keys()]).toEqual(['Board.pdf']);
    expect(pagesOf('1,3-5', 6)).toEqual([1, 3, 4, 5]); for (const t of ['0', '7', '3-1', 'x', '1-', '-2']) expect(() => pagesOf(t, 6), t).toThrow(/pages 1 to 6/); expect((await run(io, 'schematic', 'Board.pdf', '--pages', '4')).status).toBe(2);
  });
  it('what is no such PDF is refused in a sentence', async () => {
    const io = memoryIo({ 'a.pdf': new TextEncoder().encode('hello'), 'cut.pdf': demoPdf.slice(0, 900), 'demo/x': new Uint8Array() });
    expect(await run(io, 'schematic', 'a.pdf')).toMatchObject({ status: 2, out: expect.stringMatching(/a\.pdf: neither a PDF nor a picture/) }); expect(await run(io, 'schematic', 'none.pdf')).toMatchObject({ status: 2, out: expect.stringMatching(/no such file/) }); expect((await run(io, 'schematic', 'cut.pdf')).status).not.toBe(0); expect((await run(io, 'schematic')).status).toBe(2);
  });
});

describe('signs and symbols as other programs draw them', () => {
  // Lines and texts in units of 10 mil, y up, on a page of its own size (0.72 points a unit)
  const K = 0.72, WIRE = 0x008000, SYM = 0x800000, TEXT = 0x404040;
  type P = [number, number];
  class Page {
    strokes: Ink['strokes'] = []; runs: Ink['runs'] = []; seq = 0;
    line(color: number, pts: P[], closed = false, width = 0.6): this { this.strokes.push({ pts: [...pts, ...(closed ? [pts[0]!] : [])].map(([x, y]) => ({ x: x * K, y: y * K })), ctrl: Array(pts.length - (closed ? 0 : 1)).fill(null), closed, stroke: color, fill: null, width: width * K, dash: false, seq: this.seq++ }); return this; }
    wire(...pts: P[]): this { for (let i = 1; i < pts.length; i++) this.line(WIRE, [pts[i - 1]!, pts[i]!]); return this; }
    text(s: string, x: number, y: number, o: { angle?: number; color?: number } = {}): this { this.runs.push({ text: s, at: { x: x * K, y: y * K }, angle: o.angle ?? 0, size: 9 * K, width: s.length * 5 * K, color: o.color ?? TEXT, font: 'Helvetica', bold: false, italic: false, seq: this.seq++, hidden: false }); return this; }
    /** A resistor lying on its two leads, from x to x + 40. */
    resistor(name: string, x: number, y: number): this { this.line(SYM, [[x + 10, y], [x + 12, y + 3], [x + 16, y - 3], [x + 20, y + 3], [x + 24, y - 3], [x + 28, y + 3], [x + 30, y]]).line(SYM, [[x, y], [x + 10, y]]).line(SYM, [[x + 30, y], [x + 40, y]]); return this.text(name, x + 10, y + 6).text('10k', x + 10, y - 12); }
    read() { const ink: Ink = { width: 1100 * K, height: 800 * K, strokes: this.strokes, runs: this.runs, pictures: 0, images: [] }; return readPage(ink, 1); }
  }
  /** Eight resistors with a net's name on the left of each, their right ends given to the case. */
  const base = (): Page => { const p = new Page(); for (let i = 0; i < 8; i++) p.resistor(`R${i + 1}`, 200, 100 + 60 * i).wire([150, 100 + 60 * i], [200, 100 + 60 * i]).text(`SIG_${'ABCDEFGH'[i]}`, 152, 102 + 60 * i, { color: 0x000080 }); return p; };
  const powers = (r: PageRead) => r.powers.map((w) => `${w.name} ${Math.round(w.at.x - r.origin.x) % 1 === 0 ? w.dir : '?'}`).sort();
  const near = (r: PageRead, name: string) => r.powers.filter((w) => w.name === name).length;

  it('arrows, rings, bars and triangles with their names, one by one and in rows that touch', () => {
    const p = base();
    // An arrow, its name upright beside it
    p.wire([240, 100], [300, 100]).line(SYM, [[300, 100], [300, 110]]).line(SYM, [[300, 110], [295, 103]], false, 1).line(SYM, [[300, 110], [305, 103]], false, 1).text('+5V', 293, 96, { angle: 90 });
    // Two rings on lines of their own, one over the other
    const circle = (x: number, y: number) => { const c = Array.from({ length: 16 }, (_, i): P => [x + 3.4 * Math.cos(i * Math.PI / 8), y + 3.4 * Math.sin(i * Math.PI / 8)]); p.line(SYM, c, true); const s = p.strokes.at(-1)!; s.ctrl = s.ctrl.map((_, i) => [s.pts[i]!, s.pts[i + 1]!]); };
    p.wire([240, 160], [300, 160]).line(SYM, [[300, 160], [304, 160]]); circle(307.4, 160); p.text('+3V3', 313, 156); p.wire([240, 220], [270, 220], [270, 170], [300, 170]).line(SYM, [[300, 170], [304, 170]]); circle(307.4, 170); p.text('+1V8', 313, 167);
    // Bars and a ground between them, on one line: their bars overlap
    for (const [y, half] of [[280, 5], [270, 10], [260, 5]] as const) p.line(SYM, [[300, y], [310, y]]).line(SYM, [[310, y - half], [310, y + half]]); p.line(SYM, [[313, 263], [313, 277]]).line(SYM, [[316, 266], [316, 274]]).line(SYM, [[319, 269], [319, 271]]);
    p.wire([240, 280], [300, 280]).wire([240, 340], [250, 340], [250, 260], [300, 260]).wire([240, 400], [260, 400], [260, 270], [300, 270]).text('VBUS', 313, 281).text('GND', 323, 267).text('VBAT', 313, 252);
    const r = p.read(); expect(powers(r).map((x) => x.split(' ')[0])).toEqual(['+1V8', '+3V3', '+5V', 'GND', 'VBAT', 'VBUS']); expect(r.parts.map((x) => x.designator).sort()).toEqual(['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8']);
    const nets = netsOf([r]), on = (n: string) => nets.find((x) => x.names.has(n))!.pins.map((q) => q.part); expect([on('+5V'), on('+3V3'), on('+1V8'), on('VBUS'), on('VBAT'), on('GND')]).toEqual([['R1'], ['R2'], ['R3'], ['R4'], ['R5'], ['R6']]);
  });
  it('a ground straight on a capacitor\'s plate lead, and one on a triangle whose corner touches its neighbour', () => {
    const p = base(); p.wire([240, 100], [320, 100]).line(SYM, [[320, 100], [320, 90]]).line(SYM, [[312, 90], [328, 90]]).line(SYM, [[312, 84], [328, 84]]).line(SYM, [[320, 84], [320, 74]]).text('C1', 332, 92).text('100n', 332, 80);
    for (const [y, h] of [[74, 10], [71, 7], [68, 4], [65, 1]] as const) p.line(SYM, [[320 - h, y], [320 + h, y]]); p.text('GND', 312, 53);
    // A triangle of three lines, and a bar whose line begins at its corner
    p.wire([240, 160], [300, 160]).line(SYM, [[300, 150], [300, 170]]).line(SYM, [[300, 170], [310, 160]]).line(SYM, [[310, 160], [300, 150]]).text('AGND', 314, 157).wire([240, 220], [280, 220], [280, 150], [300, 150]).line(SYM, [[300, 150], [310, 150]]).line(SYM, [[310, 145], [310, 155]]).text('VDD', 314, 146);
    const r = p.read(); expect([near(r, 'GND'), near(r, 'AGND'), near(r, 'VDD')]).toEqual([1, 1, 1]); const nets = netsOf([r]), on = (n: string) => nets.find((x) => x.names.has(n))!.pins.map((q) => q.part); expect([on('GND'), on('AGND'), on('VDD')]).toEqual([['C1'], ['R2'], ['R3']]); expect(r.parts.find((x) => x.designator === 'C1')!.pins).toHaveLength(2);
  });
  it('a diode is no ground: its bar stands at the point of the triangle', () => {
    const p = base(); p.wire([240, 100], [300, 100]).line(SYM, [[300, 100], [310, 100]]).line(SYM, [[310, 94], [310, 106]]).line(SYM, [[310, 106], [320, 100]]).line(SYM, [[320, 100], [310, 94]]).line(SYM, [[320, 94], [320, 106]]).line(SYM, [[320, 100], [330, 100]]).wire([330, 100], [380, 100]).text('D1', 312, 110).text('1N4148', 306, 82);
    const r = p.read(); expect(r.powers).toEqual([]); const d = r.parts.find((x) => x.designator === 'D1')!; expect([d.pins.length, d.value]).toEqual([2, '1N4148']);
  });
  it('arrays of resistors, one on the other, whose lines reach over the edge between them', () => {
    const p = base(); for (let i = 0; i < 3; i++) { const y0 = 300 + 40 * i; p.line(SYM, [[500, y0], [540, y0], [540, y0 + 50], [500, y0 + 50]], true); for (let k = 0; k < 4; k++) { const y = y0 + 10 + 10 * k; let at: P = [502, y]; p.line(SYM, [[500, y], [502, y]]); for (const q of [[505, y - 3], [511, y + 3], [517, y - 3], [523, y + 3], [529, y - 3], [535, y + 3], [538, y]] as P[]) { p.line(SYM, [at, q]); at = q; } p.line(SYM, [[538, y], [540, y]]).line(SYM, [[470, y], [500, y]]).line(SYM, [[540, y], [570, y]]).wire([440, y], [470, y]).wire([570, y], [600, y]).text(String(k + 1), 488, y + 2, { color: 0 }).text(String(8 - k), 548, y + 2, { color: 0 }); } p.text(`RN${i + 1}`, 580, y0 + 32).text('4x100R', 580, y0 + 22); }
    const r = p.read(), rn = r.parts.filter((x) => /^RN/.test(x.designator)); expect(rn.map((x) => x.designator).sort()).toEqual(['RN1', 'RN2', 'RN3']); for (const x of rn) { expect(x.pins.map((q) => q.number).sort()).toEqual(['1', '2', '3', '4', '5', '6', '7', '8']); const y = 300 + 40 * (Number(x.designator[2]) - 1); expect(Math.round(x.pins.find((q) => q.number === '1')!.at.y - r.parts.find((q) => q.designator === 'R1')!.pins[0]!.at.y)).toBe(y + 10 - 100); }
  });
  it('text in a font that does not say which letters it draws is left out, and that is said', () => {
    const OPS = { beginText: 1, setFont: 2, setTextMatrix: 3, showText: 4 }, glyphs = (t: string) => [...t].map((unicode) => ({ unicode, width: 500 })), fonts: Record<string, { name: string }> = { a: { name: 'Helvetica' }, b: { name: 'QWERTY+Song' } }, fn: number[] = [], args: unknown[] = [];
    const say = (font: string, t: string, x: number, y: number) => { fn.push(1, 2, 3, 4); args.push(null, [font, 9], [[1, 0, 0, 1, x, y]], [glyphs(t)]); }; say('a', 'VCC', 100, 300); say('b', '\u0001A\u0002', 100, 200); say('b', 'BC', 100, 150);
    const ink = readInk(fn, args, OPS, [1, 0, 0, 1, 0, 0], 800, 600, (id) => fonts[id]); expect(ink.runs.map((r) => r.text)).toEqual(['VCC']); expect(ink.blind).toEqual([{ font: 'Song', at: { x: 100, y: 200 }, n: 2 }]);
    const p = base(), read = p.read(); expect(read.doubts).toEqual([]); const blind = readPage({ width: 800, height: 600, strokes: p.strokes, runs: p.runs, pictures: 0, images: [], blind: ink.blind }, 1); expect(blind.doubts.map((d) => d.what)).toEqual(["Text in the font Song left out: the PDF doesn't say which letters it draws (2 pieces of it)"]);
  });
});

describe('the message to check what was made', () => {
  it('comes once for each result while it is on, and says what to look at in plain words', () => {
    expect(DEFAULTS.checkReminder).toBe(true); const kinds = Object.keys(ADVICE) as (keyof typeof ADVICE)[]; for (const k of kinds) { expect(ADVICE[k].look.length, k).toBe(3); for (const t of [ADVICE[k].lead, ...ADVICE[k].look]) expect(t, k).toMatch(/^[A-Z][^–—]*\.$/); }
    // Reading a PDF asks no model, and the message says so; every other result is an AI model's
    for (const k of kinds) expect(/\bAI model\b/.test(ADVICE[k].lead) && !/No AI model/.test(ADVICE[k].lead), k).toBe(k !== 'schematic');
    const n = dialogStack.value.length; remindToCheck('component'); remindToCheck('design'); expect(dialogStack.value.length).toBe(n + 1); closeDialog(); updateSettings({ checkReminder: false }); remindToCheck('component'); expect(dialogStack.value.length).toBe(n); updateSettings({ checkReminder: true });
  });
});
