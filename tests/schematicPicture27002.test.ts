/**
 * 27.002: a schematic that is a picture (a scan, a PDF built from pictures, a .png file), or whose letters are drawn as lines. The pages
 * here are Konium's own: drawn in the test, lettered with the strokes of the board editor's font, and painted.
 */
import { describe, expect, it } from 'vitest';
import { cli } from '../src/cli/run';
import { memoryIo } from '../src/cli/io';
import type { ReadPdf } from '../src/cli/schematic';
import { encodePng } from '../src/formats/png';
import { strokeText } from '../src/formats/gerber/stroke';
import { openSchematic, readSchematic, wayOf, type Opened } from '../src/schread';
import { suppliesIn } from '../src/schread/supplies';
import { openDrawnPdf } from '../src/schread/pdf';
import { makeDesign } from '../src/cli/make';
import { EXAMPLES } from '../src/design/examples';
import { loadBlockParts } from '../src/design/parts';
import { needsOf, offersFor, putFootprints } from '../src/model/findFootprints';
import { makePart } from '../src/model/partPackage';
import { starterFootprints } from '../src/model/starter/footprints';
import { compileProject } from '../src/model/compile';
import { readSchDoc } from '../src/formats/altium/schdoc';
import { openDrawing, PICTURES } from '../src/schread/picture';
import { pixelsOf } from '../src/schread/pixels';
import { netsOf } from '../src/schread/nets';
import { paint } from '../src/schread/raster';
import { readPage } from '../src/schread/read';
import { scanPage } from '../src/schread/scan';
import { level, skewOf, parting, trace, turned, type Picture } from '../src/schread/trace';
import { readings, settle, stripOf } from '../src/schread/letters';
import type { Ink, Stroke } from '../src/schread/ink';
import type { PageRead } from '../src/schread/types';

// Lines and texts in units of 10 mil, y up, on a page of its own size (0.72 points a unit)
const K = 0.72, WIRE = 0x0000a0, SYM = 0xa00000, PIN = 0x000000, TEXT = 0x202020;
type P = [number, number];
class Page {
  strokes: Stroke[] = []; runs: Ink['runs'] = []; seq = 0; width = 620 * K; height = 420 * K;
  line(color: number, pts: P[], o: { closed?: boolean; fill?: number; width?: number } = {}): this { const l = o.closed ? [...pts, pts[0]!] : pts; this.strokes.push({ pts: l.map(([x, y]) => ({ x: x * K, y: y * K })), ctrl: Array(l.length - 1).fill(null), closed: !!o.closed, stroke: color, fill: o.fill ?? null, width: o.width ?? 0.9, dash: false, seq: this.seq++ }); return this; }
  wire(...pts: P[]): this { for (let i = 1; i < pts.length; i++) this.line(WIRE, [pts[i - 1]!, pts[i]!]); return this; }
  text(s: string, x: number, y: number, o: { angle?: number; color?: number } = {}): this { this.runs.push({ text: s, at: { x: x * K, y: y * K }, angle: o.angle ?? 0, size: 9 * K, width: s.length * 6 * K, color: o.color ?? TEXT, font: 'Helvetica', bold: false, italic: false, hidden: false, seq: this.seq++ }); return this; }
  resistor(name: string, value: string, x: number, y: number): this { return this.line(SYM, [[x + 10, y - 4], [x + 30, y - 4], [x + 30, y + 4], [x + 10, y + 4]], { closed: true }).line(PIN, [[x, y], [x + 10, y]]).line(PIN, [[x + 30, y], [x + 40, y]]).text(name, x + 11, y + 17).text(value, x + 11, y + 7); }
  ground(x: number, y: number): this { this.line(SYM, [[x, y], [x, y - 10]]); for (const [h, d] of [[10, 0], [7, 3], [4, 6], [1.4, 9]] as const) this.line(SYM, [[x - h, y - 10 - d], [x + h, y - 10 - d]]); return this; }
  supply(name: string, x: number, y: number): this { return this.line(SYM, [[x, y], [x, y + 10]]).line(SYM, [[x - 6, y + 10], [x + 6, y + 10]]).text(name, x - 8, y + 14, { color: SYM }); }
  dot(x: number, y: number): this { return this.line(WIRE, Array.from({ length: 16 }, (_, i): P => [x + 2.2 * Math.cos(i * Math.PI / 8), y + 2.2 * Math.sin(i * Math.PI / 8)]), { closed: true, fill: WIRE }); }
  get ink(): Ink { return { width: this.width, height: this.height, strokes: this.strokes, runs: this.runs, pictures: 0, images: [] }; }
  /** The same page with its letters drawn as lines. */
  get lettered(): Ink { let seq = 1e5; return { ...this.ink, runs: [], strokes: [...this.strokes, ...this.runs.flatMap((r) => strokeText(r.text, r.at, r.size * 0.72, r.angle).filter((l) => l.length > 1).map((pts): Stroke => ({ pts, ctrl: Array(pts.length - 1).fill(null), closed: false, stroke: r.color, fill: null, width: 0.75, dash: false, seq: seq++ })))] }; }
}
/** Two resistors across a supply, an integrated circuit between them, and the names of two nets. */
function circuit(): Page {
  const p = new Page(); p.supply('3V3', 100, 320).wire([100, 320], [100, 300], [140, 300]).resistor('R1', '4.7k', 140, 300).wire([180, 300], [300, 300]).dot(220, 300).wire([220, 300], [220, 200], [240, 200]).resistor('R2', '100k', 240, 200).wire([280, 200], [300, 200]).ground(300, 200);
  p.line(SYM, [[320, 240], [420, 240], [420, 330], [320, 330]], { closed: true }).text('U1', 322, 335).text('ADC12', 322, 226);
  const pin = (n: string, name: string, x: number, y: number, right: boolean) => { p.line(PIN, right ? [[x, y], [x + 20, y]] : [[x - 20, y], [x, y]]).text(n, right ? x + 9 : x - 14, y + 2, { color: PIN }).text(name, right ? x - 6 * name.length - 6 : x + 5, y - 3, { color: PIN }); };
  pin('1', 'AIN', 320, 300, false); pin('2', 'GND', 320, 260, false); pin('8', 'VCC', 420, 310, true); pin('7', 'SDA', 420, 290, true); pin('6', 'SCL', 420, 270, true);
  p.wire([300, 260], [290, 260], [290, 250]).ground(290, 250).wire([440, 310], [460, 310], [460, 330]).supply('3V3', 460, 330).wire([440, 290], [520, 290]).text('BUS_SDA', 462, 292, { color: SYM }).wire([440, 270], [520, 270]).text('BUS_SCL', 462, 272, { color: SYM });
  p.resistor('R3', '2.2k', 140, 120).resistor('R4', '2.2k', 140, 80).wire([180, 120], [240, 120]).text('BUS_SDA', 184, 122, { color: SYM }).wire([180, 80], [240, 80]).text('BUS_SCL', 184, 82, { color: SYM }).wire([140, 120], [120, 120], [120, 140]).supply('3V3', 120, 140).wire([140, 80], [120, 80], [120, 120]).dot(120, 120);
  return p;
}
/** Which pins hang together, a pin without a number by its part alone. */
const nets = (r: PageRead) => netsOf([r]).map((n) => n.pins.map((q) => (r.parts.find((x) => x.designator === q.part)!.pins.every((x) => x.assumed) ? q.part : `${q.part}.${q.pin}`)).sort().join(' ')).filter((s) => s.includes(' ')).sort();
const words = (r: PageRead) => r.parts.map((x) => `${x.designator} ${x.value}`).sort();
const picture = (ink: Ink, fine = 4): Picture => paint(ink, 8e6, fine);
const grey = (p: Picture): Picture => ({ width: p.width, height: p.height, step: 1, data: Uint8Array.from({ length: p.width * p.height }, (_, i) => Math.round((p.data[i * p.step]! * 30 + p.data[i * p.step + 1]! * 59 + p.data[i * p.step + 2]! * 11) / 100)) });
const read = (p: Picture, points: number) => { const s = scanPage({ picture: p, points }); return { ...s, page: readPage(s.ink, 1) }; };

const page = circuit(), truth = readPage(page.ink, 1);

describe('a schematic that is a picture', () => {
  it('the page itself, read from its lines, is what the others are held against', () => {
    expect(words(truth)).toEqual(['R1 4.7k', 'R2 100k', 'R3 2.2k', 'R4 2.2k', 'U1 ADC12']); expect(nets(truth)).toEqual(['R1 R2 U1.1', 'R1 R3 R4 U1.8', 'R2 U1.2', 'R3 U1.7', 'R4 U1.6']); expect(truth.powers.map((w) => w.name).sort()).toEqual(['3V3', '3V3', '3V3', 'GND', 'GND']);
  });
  it('in colour: the same parts, values, numbers, names and nets, and no service asked', () => {
    const { page: r, guesses } = read(picture(page.lettered), page.width); expect(words(r)).toEqual(words(truth)); expect(nets(r)).toEqual(nets(truth)); expect(r.powers.map((w) => w.name).sort()).toEqual(truth.powers.map((w) => w.name).sort());
    expect(r.parts.find((x) => x.designator === 'U1')!.pins.map((q) => `${q.number} ${q.name}`).sort()).toEqual(['1 AIN', '2 GND', '6 SCL', '7 SDA', '8 VCC']); expect(r.labels.map((l) => l.text.text).sort()).toEqual(['BUS_SCL', 'BUS_SCL', 'BUS_SDA', 'BUS_SDA']); expect(guesses.length).toBe(page.runs.length);
  }, 60000);
  it('in one colour, where wires and pins look alike', () => {
    const plain: Ink = { ...page.lettered, strokes: page.lettered.strokes.map((s) => ({ ...s, stroke: s.stroke === null ? null : 0, fill: s.fill === null ? null : 0 })) }, { page: r } = read(grey(picture(plain)), page.width); expect(words(r)).toEqual(words(truth)); expect(nets(r)).toEqual(nets(truth));
  }, 60000);
  it('a poor scan: shaded paper, turned by a degree, faint', () => {
    const g = grey(picture(page.lettered, 3.4)), t = turned({ width: g.width, height: g.height, data: g.data as Uint8Array }, 1), data = t.data.map((v, i) => { const x = i % t.width, y = (i - x) / t.width; return Math.round(Math.max(0, Math.min(255, (90 + 0.6 * v) * (1 - 0.14 * x / t.width) + 6 * Math.sin(i * 12.9898 + y)))); });
    const s = read({ width: t.width, height: t.height, step: 1, data }, page.width); expect(Math.abs(Math.abs(s.skew) - 1)).toBeLessThan(0.12); expect(words(s.page)).toEqual(words(truth)); expect(nets(s.page)).toEqual(nets(truth));
  }, 60000);
  it('the paper\'s shade is taken off, the turn is found', () => {
    const g = grey(picture(page.lettered, 2)), dim = { width: g.width, height: g.height, data: Uint8Array.from(g.data, (v, i) => Math.round(v * (0.55 + 0.4 * (i % g.width) / g.width))) }, l = level(dim); let worst = 255; for (let x = 4; x < l.width - 4; x += 7) worst = Math.min(worst, l.data[5 * l.width + x]!); expect(worst).toBeGreaterThan(235);
    for (const d of [-1.5, 0, 0.7]) { const t = turned(dim, d), s = skewOf(level(t), parting(level(t))); expect(Math.abs(s + d), String(d)).toBeLessThan(0.15); }
  }, 60000);
});

describe('words read letter by letter', () => {
  const word = (s: string) => { const p = new Page(); p.width = 200; p.height = 60; p.text(s, 30, 30); const t = trace(picture(p.lettered), 200); return t.words.map((w) => readings(stripOf(t, w))); };
  it.each(['R12', '100nF', 'GND', 'STM32F103', 'USB_DP'])('%s', (s) => { const l = word(s); expect(l.length).toBe(1); expect(settle(l)[0]!.text).toBe(s); });
  it('what stands on the page many times decides a poor one of them', () => {
    const sure = (text: string) => [{ text, sure: 0.97 }], l = settle([...Array.from({ length: 6 }, () => sure('BUS_SDA')), [{ text: 'BU5_SDA', sure: 0.5 }, { text: 'BUS_SDA', sure: 0.3 }]]); expect(l.at(-1)!.text).toBe('BUS_SDA');
  });
});

describe('letters drawn as lines', () => {
  it('are read where they stand, and the lines of the drawing stay as they are', () => {
    const many = circuit(); for (let i = 0; i < 12; i++) many.text(`NOTE ${i} LEFT HERE`, 430, 20 + 14 * i); const ink = many.lettered; expect(ink.strokes.length).toBeGreaterThan(400); const s = scanPage({ outlined: ink }), r = readPage(s.ink, 1);
    expect(words(r)).toEqual(words(truth)); expect(nets(r)).toEqual(nets(truth)); const left = new Set(s.ink.strokes); expect(many.strokes.every((x) => left.has(x))).toBe(true); expect(s.ink.strokes.length).toBeLessThan(many.strokes.length + 12);
    const at = many.runs.find((x) => x.text === 'ADC12')!.at, got = s.ink.runs.find((x) => x.text === 'ADC12')!.at; expect(Math.hypot(at.x - got.x, at.y - got.y)).toBeLessThan(2.5);
  }, 60000);
  it('which way a page is read', () => {
    const t: Ink = { width: 100, height: 100, strokes: [], runs: [], pictures: 0, images: [] }, s = Array.from({ length: 900 }, () => page.strokes[0]!), run = page.runs[0]!; expect(wayOf({ ...t, pictures: 0.9 })).toBe('picture'); expect(wayOf({ ...t, strokes: s })).toBe('outlined'); expect(wayOf({ ...t, strokes: s, runs: Array(12).fill(run) })).toBe('lines');
  });
});

/** A PDF of one page that two pictures, one over the other, make up. */
function patched(p: Picture, points: [number, number]): Uint8Array {
  const g = grey(p), half = Math.floor(g.height / 2), part = (from: number, to: number) => (g.data as Uint8Array).slice(from * g.width, to * g.width), [w, h] = points, at = h * (g.height - half) / g.height, out: Uint8Array[] = [], where: number[] = []; let n = 0; const bytes = (t: string) => Uint8Array.from(t, (c) => c.charCodeAt(0)), put = (b: Uint8Array) => { out.push(b); n += b.length; }, obj = (...b: (string | Uint8Array)[]) => { where.push(n); put(bytes(`${where.length} 0 obj\n`)); for (const x of b) put(typeof x === 'string' ? bytes(x) : x); put(bytes('\nendobj\n')); };
  const draw = `q ${w} 0 0 ${h - at} 0 ${at} cm /A Do Q q ${w} 0 0 ${at} 0 0 cm /B Do Q`, image = (d: Uint8Array, rows: number): [string, Uint8Array, string] => [`<< /Type /XObject /Subtype /Image /Width ${g.width} /Height ${rows} /ColorSpace /DeviceGray /BitsPerComponent 8 /Length ${d.length} >>\nstream\n`, d, '\nendstream'];
  put(bytes('%PDF-1.4\n')); obj('<< /Type /Catalog /Pages 2 0 R >>'); obj('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'); obj(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /A 5 0 R /B 6 0 R >> >> /Contents 4 0 R >>`); obj(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`); obj(...image(part(0, half), half)); obj(...image(part(half, g.height), g.height - half));
  const x = n; put(bytes(`xref\n0 7\n0000000000 65535 f \n${where.map((v) => `${String(v).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`)); const all = new Uint8Array(n); let k = 0; for (const b of out) { all.set(b, k); k += b.length; } return all;
}

describe('files with pictures in them', () => {
  const p = picture(page.lettered, 3.4);
  it('a PDF built from pieces: each at its place, as large as it is', async () => {
    const o = await openDrawing(patched(p, [page.width, page.height]), 'Pieces.pdf'), got = (await o.picture(1))!, g = grey(p); expect([got.width, got.height]).toEqual([p.width, p.height]); let off = 0; for (let i = 0; i < g.data.length; i += 11) off = Math.max(off, Math.abs(got.data[i * got.step]! - g.data[i]!)); expect(off).toBeLessThan(3); o.close();
    const s = await openSchematic(patched(p, [page.width, page.height]), 'Pieces.pdf'); expect(s.kinds.map((k) => k.kind)).toEqual(['picture']); const r = await readSchematic(s, [1]); await s.pdf.close(); expect(r.pages.map(words)).toEqual([words(truth)]); expect(r.source).toBe('Pieces.pdf');
  }, 60000);
  it('a page with nothing of a schematic on it makes no blank sheet, and that is said', async () => {
    const white: Picture = { width: 300, height: 200, step: 3, data: new Uint8Array(300 * 200 * 3).fill(255) }, o = await openSchematic(patched(white, [300, 200]), 'Blank.pdf'); await expect(readSchematic(o, [1])).rejects.toThrow(/No part and no wire could be found on this page, so no sheet was made/); await o.pdf.close();
  }, 30000);
  it('a .png file, from the command line: a project with the picture in it', async () => {
    expect(['a.png', 'a.JPG', 'a.jpeg', 'a.webp'].every((n) => PICTURES.test(n))).toBe(true); const rgba = new Uint8Array(p.width * p.height * 4).fill(255); for (let i = 0; i < p.width * p.height; i++) for (let c = 0; c < 3; c++) rgba[i * 4 + c] = p.data[i * 3 + c]!; const png = await encodePng(rgba, p.width, p.height);
    const back = await pixelsOf(png, 'a.png'); expect([back.width, back.height]).toEqual([p.width, p.height]); await expect(pixelsOf(new Uint8Array(40), 'a.bmp')).rejects.toThrow(/PNG or a JPEG/);
    const io = memoryIo({ 'Scan.png': png }); expect(await cli(['schematic', 'Scan.png', '--json', '-q'], io), io.errors.join('\n')).toBe(0); const m = JSON.parse(io.said.join('\n')) as ReadPdf; expect(m.pages.map((x) => [x.is, x.read])).toEqual([['picture', true]]); expect(io.files.get('Scan/Scan.png')).toEqual(png); expect([...io.files.keys()].filter((k) => /\.(PrjPcb|SchDoc|SchLib)$/.test(k)).length).toBe(3);
  }, 60000);
});

describe('what a poor scan leaves of a drawing (27.003)', () => {
  const PALE = 0xb4a8a8, PALE_WIRE = 0xa8a8e0;
  /** The circuit with one more resistor: its wire takes a step too pale to be ink, and a pale dashed frame goes round it (it is not fitted). */
  const poorly = (): Page => { const p = circuit(); p.wire([300, 120], [320, 120]).line(PALE_WIRE, [[320, 120], [320, 127]], { width: 0.7 }).wire([320, 127], [340, 127]).resistor('R6', '10k', 340, 127).wire([380, 127], [420, 127]).ground(420, 127).dot(300, 120).wire([300, 120], [300, 150]).supply('5V', 300, 150); for (const [x0, y0, x1, y1] of [[336, 112, 384, 112], [336, 160, 384, 160], [336, 112, 336, 160], [384, 112, 384, 160]] as const) { const l = Math.hypot(x1 - x0, y1 - y0), u = [(x1 - x0) / l, (y1 - y0) / l] as const; for (let k = 1; k + 7 < l; k += 12) p.line(PALE, [[x0 + k * u[0], y0 + k * u[1]], [x0 + (k + 7) * u[0], y0 + (k + 7) * u[1]]], { width: 0.6 }); } return p; };
  it('a step of a wire that is nearly gone, and the frame round a part that is not fitted', () => {
    const p = poorly(), s = read(picture(p.lettered), p.width), r = s.page; expect(words(r)).toEqual([...words(truth), 'R6 10k'].sort()); const n = nets(r); for (const x of nets(truth).filter((y) => !/R2 U1\.2/.test(y))) expect(n).toContain(x);
    // (R6 hangs between the supply and ground; no dash of its frame is left)
    const w = r.parts.find((x) => x.designator === 'R6')!, net = netsOf([r]).filter((q) => q.pins.some((x) => x.part === 'R6')); expect(w.pins).toHaveLength(2); expect(net.flatMap((q) => [...q.names]).sort()).toEqual(['5V', 'GND']);
    const at = (v: { x: number; y: number }) => v.x / K > 333 && v.x / K < 387 && v.y / K > 109 && v.y / K < 163; expect(s.ink.strokes.filter((q) => q.pts.length === 2 && q.pts.every(at) && Math.hypot(q.pts[0]!.x - q.pts[1]!.x, q.pts[0]!.y - q.pts[1]!.y) < 9 * K && !q.closed && q.fill === null && q.pts.some((v) => Math.abs(v.y / K - 112) < 2 || Math.abs(v.y / K - 160) < 2))).toEqual([]);
  }, 60000);
  it('a dashed wire is a wire', () => {
    const p = circuit(); p.wire([460, 120], [480, 120]); for (let x = 484; x < 520; x += 9) p.line(WIRE, [[x, 120], [x + 5, 120]]); p.wire([524, 120], [540, 120]).resistor('R7', '1k', 420, 120).resistor('R8', '2k', 540, 120);
    const r = read(picture(p.lettered), p.width).page; expect(words(r)).toEqual([...words(truth), 'R7 1k', 'R8 2k'].sort()); expect(nets(r)).toContain('R7 R8');
  }, 60000);
  it('a poor name takes after the others of its kind; a number in it stays its own', () => {
    const one = (text: string, sure: number, ...more: [string, number][]) => [{ text, sure }, ...more.map(([t, s]) => ({ text: t, sure: s }))], said = (l: ReturnType<typeof one>[]) => settle(l).map((x) => x.text), three = [one('PANEL7_A', 0.9), one('PANEL7_B', 0.85), one('PANEL7_C', 0.9)];
    expect(said([...three, one('PANE7_D', 0.34)])[3]).toBe('PANEL7_D'); expect(said([...three, one('PANE17_D', 0.34)])[3]).toBe('PANE17_D'); expect(said([...three, one('PANEL8_D', 0.34)])[3]).toBe('PANEL8_D'); expect(said([...three, one('PANE7_D', 0.95)])[3]).toBe('PANE7_D');
    const same = [one('GND=0V;VCC=3V3', 0.9), one('GND=0V;VCC=3V3', 0.8), one('GND=0V;VCC=3V3', 0.9)]; expect(said([...same, one('GND*DV;VCC\u00b03V3', 0.3)])[3]).toBe('GND=0V;VCC=3V3'); expect(said([...same, one('GND=0V;VCC=5V0', 0.3)])[3]).toBe('GND=0V;VCC=5V0');
  });
});

describe('what is only said in words, and wires that cross (27.003)', () => {
  it('supply pins written beside a part', () => {
    expect(suppliesIn('GND=0V;VCC=3V3')).toEqual([{ number: '', name: 'GND', net: '0V' }, { number: '', name: 'VCC', net: '3V3' }]); expect(suppliesIn('VCC=14, GND=7')).toEqual([{ number: '14', name: 'VCC', net: 'VCC' }, { number: '7', name: 'GND', net: 'GND' }]); expect(suppliesIn('16=VDD; 8=VSS')).toEqual([{ number: '16', name: 'VDD', net: 'VDD' }, { number: '8', name: 'VSS', net: 'VSS' }]);
    for (const t of ['VIN=12V', 'R=10k;C=1u', 'GND', 'Gain = 2', 'VOUT = 0.8 x (1 + R1/R2)', 'GND=0V;GND=AGND']) expect(suppliesIn(t), t).toBeNull();
  });
  it('are hidden pins on the nets they name, and a known part gives them their numbers', async () => {
    const p = circuit(); p.line(SYM, [[480, 110], [520, 110], [520, 150], [480, 150]], { closed: true }).text('U2', 482, 155).text('AXB125', 482, 98).text('GND=GND;VCC=3V3', 470, 84); for (const [n, x, y, r] of [['1', 480, 140, false], ['2', 480, 120, false], ['4', 520, 130, true]] as const) p.line(PIN, r ? [[x, y], [x + 20, y]] : [[x - 20, y], [x, y]]).text(n, r ? x + 9 : x - 14, y + 2, { color: PIN });
    const ink = p.ink, o: Opened = { name: 'A.pdf', pdf: { maker: '', close: async () => undefined } as never, kinds: [{ page: 1, kind: 'schematic', title: '' }], inks: new Map([[1, { ink, marks: null }]]), said: [] } as never, r = await readSchematic(o, [1]), c = compileProject(r.sheets.map((x) => ({ name: x.name, doc: readSchDoc(x.bytes, x.name) })), { scope: 3 });
    const of = (pin: string) => c.nets.find((n) => n.pins.some((q) => q.designator === 'U2' && q.pin === pin)); expect(of('GND')!.pins.map((q) => `${q.designator}.${q.pin}`)).toEqual(expect.arrayContaining(['U1.2', 'U2.GND'])); expect(of('VCC')!.pins.map((q) => `${q.designator}.${q.pin}`)).toEqual(expect.arrayContaining(['U1.8', 'U2.VCC'])); expect(r.doubts.filter((d) => /supply pins/.test(d.what))).toHaveLength(1); expect(r.doubts.some((d) => /in the PDF, not on the sheet|on the sheet, not in the PDF/.test(d.what))).toBe(false);
    // (the part itself, with five pins: VCC is 5 and GND is 3)
    const docs = r.sheets.map((x) => ({ name: x.name, doc: readSchDoc(x.bytes, x.name) })), need = needsOf(docs).find((n) => n.value === 'AXB125')!, sot = starterFootprints().find((f) => f.name === 'SOT-25')!, rec = (name: string, number: string) => ({ name, number, type: 'passive' });
    const part = makePart({ mpn: 'AXB125', maker: 'Made Up', device: 'AXB125', description: '', packageName: 'SOT-25', from: 'drawn', footprint: sot, symbol: { libRef: 'AXB125', bags: [docs[0]!.doc.records[docs[0]!.doc.objects.find((q) => q.kind === 'component')!.index + 1]!.bag!.clone()] }, pins: [rec('OE', '1'), rec('A', '2'), rec('GND', '3'), rec('Y', '4'), rec('VCC', '5')], datasheet: { url: '', title: '', sha256: '', pages: 0, pinPages: [], packagePages: [] }, app: 'test', by: 'hand' });
    const offer = offersFor(need, { footprints: [], symbols: [], parts: [{ part, library: 'Yours' }], chip: '' })[0]!; expect([offer.sound, [...offer.numbers!].sort()]).toEqual([true, [['GND', '3'], ['VCC', '5']]]); putFootprints(docs[0]!.doc, docs[0]!.name, [{ need, offer }], (x) => x.apply());
    const after = compileProject(docs, { scope: 3 }); expect(after.components.find((x) => x.designator === 'U2')!.footprint).toBe('SOT-25'); expect(after.nets.find((n) => n.pins.some((q) => q.designator === 'U2' && q.pin === '5'))!.pins.some((q) => q.designator === 'U1' && q.pin === '8')).toBe(true);
  });
  it('two pieces of a wire that meet on another, with no dot, cross it', () => {
    const wire = (x0: number, y0: number, x1: number, y1: number) => ({ a: { x: x0, y: y0 }, b: { x: x1, y: y1 }, color: 0, width: 1, bus: false }), pin = (part: string, x: number, y: number) => ({ designator: part, unnamed: false, desText: null, value: '', valueText: null, notes: [], shapes: [], texts: [], box: { x0: x, y0: y, x1: x, y1: y }, pins: [{ at: { x, y }, dir: 0, length: 0, number: '1', name: '', numberText: null, nameText: null, showNumber: false, showName: false }] });
    const page0 = { page: 1, wires: [wire(0, 50, 100, 50), wire(50, 100, 50, 50), wire(50, 50, 50, 0)], entries: [], dots: [] as { x: number; y: number }[], parts: [pin('A', 0, 50), pin('B', 100, 50), pin('C', 50, 100), pin('D', 50, 0)], powers: [], ports: [], labels: [], sheets: [] } as never as PageRead, said = (p: PageRead) => netsOf([p]).map((n) => n.pins.map((q) => q.part).join('')).sort();
    expect(said(page0)).toEqual(['AB', 'CD']); expect(said({ ...page0, dots: [{ x: 50, y: 50, r: 2, color: 0 }] })).toEqual(['ABCD']); expect(said({ ...page0, wires: page0.wires.slice(0, 2) })).toEqual(['ABC', 'D']);
  });
});

describe('a whole design as a picture in one colour (27.004)', () => {
  it('pins that run on into their wires, arrows on pins, crosses, signs that touch: its parts, and nearly all its pins where they end', async () => {
    await loadBlockParts(); const e = EXAMPLES.find((x) => x.name === 'Wi-Fi Climate Sensor')!, io = memoryIo(); await makeDesign(io, { name: e.name, uses: e.asks } as never, '/m', { sheetOnly: true }); const files = Object.fromEntries(io.files), out = memoryIo(files); await cli(['outputs', Object.keys(files).find((k) => /\.prjpcb$/i.test(k))!, 'schematic-pdf', '-o', '/out'], out);
    const pdf = await openDrawnPdf([...out.files].find(([k]) => /\.pdf$/i.test(k))![1], 'a.pdf'), ink = await pdf.ink(1); await pdf.close(); const want = readPage(ink, 1); let seq = 1e6;
    const lettered: Ink = { ...ink, runs: [], strokes: [...ink.strokes, ...ink.runs.flatMap((r) => strokeText(r.text, r.at, r.size * 0.62, r.angle).filter((l) => l.length > 1).map((pts): Stroke => ({ pts, ctrl: Array(pts.length - 1).fill(null), closed: false, stroke: 0x202020, fill: null, width: 0.6, dash: false, seq: seq++ })))] };
    const got = read(grey(paint(lettered, 9e6, 4.2)), ink.width).page, on = (r: PageRead, v: { x: number; y: number }) => ({ x: (v.x - r.place.x) / r.place.k, y: (v.y - r.place.y) / r.place.k }), mine = got.parts.flatMap((p) => p.pins.map((q) => on(got, q.at))), all = want.parts.filter((p) => p.pins.length > 2).flatMap((p) => p.pins.map((q) => on(want, q.at)));
    const parts = want.parts.map((p) => p.designator).filter((d) => !got.parts.some((p) => p.designator === d)); expect(parts.length, parts.join()).toBeLessThan(3);
    // (each pin ends where it does in the drawing, or a step of the grid along its wire: nothing in one colour tells where that is)
    const near = all.filter((q) => mine.some((m) => Math.hypot(m.x - q.x, m.y - q.y) < 6.6)).length; expect(all.length).toBeGreaterThan(60); expect(near / all.length).toBeGreaterThan(0.9);
    // (what hangs on the supply hangs on it: a wrong net is worse than a missing pin)
    const net = (r: PageRead, name: string) => new Set(netsOf([r]).filter((n) => n.names.has(name)).flatMap((n) => n.pins.map((q) => q.part))), v = net(got, '3V3'), g = net(want, '3V3'); expect([...v].filter((x) => !g.has(x))).toEqual([]); expect(v.size).toBeGreaterThan(0.7 * g.size);
  }, 90000);
});
