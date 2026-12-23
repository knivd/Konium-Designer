/**
 * 26.224, R25: PDFs written by the program itself. The file's structure, the drawing put on
 * paper in points, text as text that reads back, the faces and their parts, pictures; then the
 * demo project's prints as PDFs from the output job's functions and from the command line.
 */
import { describe, expect, it } from 'vitest';
import { deflate, num, PdfDoc } from '../src/formats/pdf/pdfDoc';
import { readTtf } from '../src/formats/pdf/ttf';
import { readPng, svgPdf, type PdfPage } from '../src/formats/pdf/svgPdf';
import { pdfFonts } from '../src/formats/pdf/fonts';
import { inflateRawSync } from '../src/formats/inflate';
import { pagesOnPaper, pagesPdf } from '../src/app/pdfExport';
import { containerPdfName, outputPages } from '../src/app/outjobRun';
import { newOutput, outJobMedia, readOutJob } from '../src/formats/altium/outjob';
import { demoFiles } from '../src/formats/synthetic/demo';
import { cli, OUTPUT_KINDS } from '../src/cli/run';
import { memoryIo } from '../src/cli/io';
import { openTarget } from '../src/cli/host';

const latin1 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]!); return s; };
const bytesOf = (s: string) => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; };

/** A PDF taken apart: its objects by number, each with its dictionary text and, for a stream, its unpacked bytes as text. */
function readPdf(pdf: Uint8Array) {
  const text = latin1(pdf);
  const objects = new Map<number, { dict: string; stream: string }>();
  const re = /(\d+) 0 obj\n([\s\S]*?)\nendobj\n/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const body = m[2]!, at = body.indexOf('stream\n');
    if (at < 0) { objects.set(Number(m[1]), { dict: body, stream: '' }); continue; }
    const dict = body.slice(0, at), raw = bytesOf(body.slice(at + 7, body.lastIndexOf('\nendstream')));
    objects.set(Number(m[1]), { dict, stream: /FlateDecode/.test(dict) ? latin1(inflateRawSync(raw.subarray(2))) : latin1(raw) });
  }
  const pages = [...objects.values()].filter((o) => /\/Type \/Page\b/.test(o.dict));
  const contents = pages.map((p) => objects.get(Number(/\/Contents (\d+) 0 R/.exec(p.dict)![1]))!.stream);
  // The fonts by their resource names, each with its way back from glyphs to characters
  const resources = [...objects.values()].find((o) => /^<< \/Font <</.test(o.dict))!;
  const fonts = new Map<string, { name: string; back: Map<string, string> }>();
  for (const f of resources.dict.matchAll(/\/(F\d+) (\d+) 0 R/g)) {
    const font = objects.get(Number(f[2]))!;
    const back = new Map<string, string>();
    for (const c of objects.get(Number(/\/ToUnicode (\d+) 0 R/.exec(font.dict)![1]))!.stream.matchAll(/<([0-9a-f]{4})> <([0-9a-f]+)>/g)) {
      back.set(c[1]!, String.fromCharCode(...(c[2]!.match(/.{4}/g) ?? []).map((h) => parseInt(h, 16))));
    }
    fonts.set(f[1]!, { name: /\/BaseFont \/(\S+)/.exec(font.dict)![1]!, back });
  }
  /** The text a page shows, piece by piece, with the font each piece is in. */
  const textOf = (content: string) => [...content.matchAll(/BT \/(F\d+) 1 Tf ([^<]*) Tm <([0-9a-f]*)> Tj ET/g)].map((t) => ({
    font: fonts.get(t[1]!)!.name, tm: t[2]!.trim().split(' ').map(Number), text: (t[3]!.match(/.{4}/g) ?? []).map((g) => fonts.get(t[1]!)!.back.get(g) ?? '?').join(''),
  }));
  return { text, objects, pages, contents, fonts, textOf };
}

const A4: Pick<PdfPage, 'width' | 'height' | 'art'> = { width: 297, height: 210, art: { x: 10, y: 10, w: 277, h: 190 } };
const PT = 72 / 25.4;

describe('the PDF file (26.224)', () => {
  it('numbers have no exponent and three decimals at most; deflate gives a zlib stream that unpacks to what went in', async () => {
    expect([num(0), num(-0), num(1), num(1.5), num(0.12345), num(-2.0004), num(1e-9), num(123456789.126), num(NaN)]).toEqual(['0', '0', '1', '1.5', '0.123', '-2', '0', '123456789.126', '0']);
    const data = bytesOf('Konium '.repeat(400));
    const z = await deflate(data);
    expect(z.length).toBeLessThan(data.length / 10);
    expect(latin1(inflateRawSync(z.subarray(2)))).toBe(latin1(data));
  });

  it('a file of pages: header and end, every object where the cross-reference table says, the pages in order with their size, a bookmark each', async () => {
    const doc = new PdfDoc();
    await doc.page(595.276, 841.89, '0 0 m 100 100 l S', 'First');
    await doc.page(841.89, 595.276, '0 0 m 50 50 l S', 'Вторая');
    const pdf = await doc.finish({ title: 'Two pages', producer: 'Konium Designer test', when: new Date(Date.UTC(2026, 11, 7, 10, 30, 0)) });
    const text = latin1(pdf);
    expect(text.startsWith('%PDF-1.7\n')).toBe(true);
    expect(text.endsWith('%%EOF\n')).toBe(true);
    const xrefAt = Number(/startxref\n(\d+)\n%%EOF/.exec(text)![1]);
    expect(text.slice(xrefAt, xrefAt + 5)).toBe('xref\n');
    const entries = [...text.slice(xrefAt).matchAll(/(\d{10}) 00000 n /g)].map((e) => Number(e[1]));
    expect(entries.length).toBe(Number(/\/Size (\d+)/.exec(text)![1]) - 1);
    entries.forEach((o, i) => expect(text.slice(o, o + `${i + 1} 0 obj`.length), `object ${i + 1}`).toBe(`${i + 1} 0 obj`));
    const r = readPdf(pdf);
    expect(r.pages.map((p) => /\/MediaBox \[([^\]]+)\]/.exec(p.dict)![1])).toEqual(['0 0 595.276 841.89', '0 0 841.89 595.276']);
    expect(r.contents).toEqual(['0 0 m 100 100 l S', '0 0 m 50 50 l S']);
    expect(text).toContain('/CreationDate (D:20261207103000Z)');
    // Bookmarks: the pages' names, as Unicode
    const titles = [...text.matchAll(/\/Title <FEFF([0-9A-F]+)> \/Parent/g)].map((t) => String.fromCharCode(...t[1]!.match(/.{4}/g)!.map((h) => parseInt(h, 16))));
    expect(titles).toEqual(['First', 'Вторая']);
    expect(text).toContain('/PageMode /UseOutlines');
  });
});

describe('the faces (26.224)', () => {
  it('a sans and a serif, regular and bold, each in four parts; a character is found in the part that has it', async () => {
    const f = await pdfFonts();
    expect([f.sans.length, f.sansBold.length, f.serif.length, f.serifBold.length]).toEqual([4, 4, 4, 4]);
    const [latin, , cyrillic, greek] = f.sans.map(readTtf);
    expect(latin!.unitsPerEm).toBeGreaterThan(999);
    expect(latin!.glyph(0x41)).toBeGreaterThan(0);
    expect(latin!.advance(latin!.glyph(0x41)) / latin!.unitsPerEm).toBeCloseTo(0.667, 2);   // (an A as wide as Arial's)
    expect(latin!.ascent).toBeGreaterThan(0);
    expect(latin!.descent).toBeLessThan(0);
    expect([latin!.glyph(0x416), cyrillic!.glyph(0x416) > 0, greek!.glyph(0x3a9) > 0, latin!.glyph(0xb5) > 0]).toEqual([0, true, true, true]);
    // The serif runs narrower, as Times does beside Arial
    const serif = readTtf(f.serif[0]!);
    const width = (t: ReturnType<typeof readTtf>, s: string) => [...s].reduce((w, c) => w + t.advance(t.glyph(c.codePointAt(0)!)), 0) / t.unitsPerEm;
    expect(width(serif, 'Schematic capture')).toBeLessThan(width(latin!, 'Schematic capture') * 0.95);
  });
});

describe('a drawing on paper (26.224)', () => {
  const svg = (body: string, box = '0 0 277 190') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" width="100%" height="100%" preserveAspectRatio="xMidYMid meet">${body}</svg>`;
  const one = async (body: string, box?: string, page: Partial<PdfPage> = {}) => readPdf(await svgPdf([{ name: 'p', svg: svg(body, box), ...A4, ...page }], await pdfFonts(), { title: 't', producer: 'p' }));

  it('a view box of the art\'s own size lands in millimetres: lines, a polygon, a circle and a rectangle at their points, the page clipped to the art', async () => {
    const r = await one('<line x1="0" y1="0" x2="277" y2="190" stroke="#ff0000" stroke-width="2" stroke-linecap="round"/><polygon points="10,10 20,10 20,20" fill="#0000ff"/><rect x="100" y="50" width="10" height="20" fill="rgb(0,128,0)"/><circle cx="50" cy="50" r="5" fill="none" stroke="#000000" stroke-width="1"/>');
    const c = r.contents[0]!;
    const pt = (x: number, y: number) => `${num((10 + x) * PT)} ${num(595.2756 - (10 + y) * PT)}`;
    // (clipped to the art, half a millimetre over, so a line along its edge keeps its width)
    expect(c.split('\n')[0]).toBe(`q ${num(9.5 * PT)} ${num(595.2756 - 200.5 * PT)} ${num(278 * PT)} ${num(191 * PT)} re W n`);
    expect(c).toContain(`1 0 0 RG\n${num(2 * PT)} w\n1 J\n0 j\n${pt(0, 0)} m ${pt(277, 190)} l S`);
    expect(c).toContain(`0 0 1 rg\n${pt(10, 10)} m ${pt(20, 10)} l ${pt(20, 20)} l h f`);
    expect(c).toContain(`${pt(100, 50)} m ${pt(110, 50)} l ${pt(110, 70)} l ${pt(100, 70)} l h f`);
    expect(c).toContain(`${pt(55, 50)} m`);
    expect((c.match(/ c\b/g) ?? []).length).toBe(4);
    expect(c.trim().endsWith('Q')).toBe(true);
  });

  it('a drawing of another shape is fitted whole and centred; turned rectangles, arcs of a path, even-odd fills and see-through groups are kept', async () => {
    // A square view box in a wide art box: scaled by the height, centred across
    const r = await one('<line x1="0" y1="0" x2="100" y2="100" stroke="#000000" stroke-width="1"/>', '0 0 100 100');
    const s = 190 / 100, left = 10 + (277 - 190) / 2;
    expect(r.contents[0]).toContain(`${num(left * PT)} ${num(595.2756 - 10 * PT)} m ${num((left + 100 * s) * PT)} ${num(595.2756 - 200 * PT)} l S`);
    expect(r.contents[0]).toContain(`${num(s * PT)} w`);
    const t = await one('<rect x="-5" y="-5" width="10" height="10" fill="#000000" transform="rotate(45 0 0)"/>', '-10 -10 20 20');
    // (a square turned by 45°: its corners on the axes, 5·√2 from the centre)
    const k = 190 / 20, cx = 10 + 277 / 2, cy = 10 + 95, d = 5 * Math.SQRT2 * k;
    expect(t.contents[0]).toContain(`${num(cx * PT)} ${num(595.2756 - (cy - d) * PT)} m ${num((cx + d) * PT)} ${num(595.2756 - cy * PT)} l`);
    const a = await one('<path d="M10,0 A10,10 0 0,1 0,10" fill="none" stroke="#000000" stroke-width="1"/><path d="M0,0L50,0L50,50L0,50ZM10,10L40,10L40,40L10,40Z" fill="#808080" fill-rule="evenodd"/><g opacity="0.5"><circle cx="5" cy="5" r="2" fill="#000000" fill-opacity="0.5"/></g><g style="mix-blend-mode:darken"><circle cx="9" cy="9" r="2" fill="#000000"/></g><circle cx="1" cy="1" r="1" fill="#000000"/>');
    const c = a.contents[0]!;
    // A quarter arc is one curve, from its start to its end
    expect(c).toMatch(new RegExp(`${num(20 * PT).replace('.', '\\.')} ${num(595.2756 - 10 * PT).replace('.', '\\.')} m [\\d. ]+ ${num(10 * PT).replace('.', '\\.')} ${num(595.2756 - 20 * PT).replace('.', '\\.')} c S`));
    expect(c).toContain('h f*');
    const states = [...c.matchAll(/\/(G\d+) gs/g)].map((g) => /<<[^>]*>>/.exec(a.objects.get(Number(new RegExp(`/${g[1]} (\\d+) 0 R`).exec(a.text)![1]))!.dict)![0]);
    expect(states).toEqual(['<< /Type /ExtGState /ca 0.25 /CA 0.5 /BM /Normal >>', '<< /Type /ExtGState /ca 1 /CA 1 /BM /Darken >>', '<< /Type /ExtGState /ca 1 /CA 1 /BM /Normal >>']);
  });

  it('text is text: found again through the fonts, anchored, turned and mirrored, bold and serif in their faces, an overline as a bar over its run', async () => {
    const style = (extra = '') => `font-family:'Arial', Arial, sans-serif;font-size:10px;${extra}`;
    const r = await one(
      `<text transform="translate(100,50)" text-anchor="start" dominant-baseline="alphabetic" style="${style()}" fill="#000000">R1 10k</text>`
      + `<text transform="translate(100,60)" text-anchor="middle" dominant-baseline="alphabetic" style="${style('font-weight:700;')}" fill="#000000">Bold</text>`
      + `<text transform="translate(100,70) rotate(-90)" text-anchor="end" dominant-baseline="central" style="font-family:'Times New Roman', Arial, sans-serif;font-size:10px;font-style:italic;" fill="#000080">Serif</text>`
      + `<text transform="translate(100,80) scale(-1,1)" text-anchor="start" dominant-baseline="alphabetic" style="${style()}" fill="#000000">Mirror</text>`
      + `<text transform="translate(100,90)" text-anchor="start" dominant-baseline="alphabetic" style="${style()}" fill="#000000">W<tspan text-decoration="overline">R</tspan>ITE &amp; 2 Ω Ж</text>`);
    const c = r.contents[0]!, shown = r.textOf(c);
    expect(shown.map((t) => t.text)).toEqual(['R1 10k', 'Bold', 'Serif', 'Mirror', 'W', 'R', 'ITE & 2 ', 'Ω', ' ', 'Ж']);
    expect(shown.map((t) => t.font.replace(/^KD[A-Z]{4}\+/, ''))).toEqual(['Arimo-Regular', 'Arimo-Bold', 'Tinos-Regular', 'Arimo-Regular', 'Arimo-Regular', 'Arimo-Regular', 'Arimo-Regular', 'Arimo-Regular', 'Arimo-Regular', 'Arimo-Regular']);
    // (Greek and Cyrillic come from parts of their own: other font files of the same face)
    expect(new Set([shown[6]!.font, shown[7]!.font, shown[9]!.font]).size).toBe(3);
    const at = (x: number, y: number) => [(10 + x) * PT, 595.2756 - (10 + y) * PT];
    // Upright at its point: 10 units an em, y up
    expect(shown[0]!.tm.map((v) => +v.toFixed(2))).toEqual([10 * PT, 0, 0, 10 * PT, ...at(100, 50)].map((v) => +v.toFixed(2)));
    // Centred on its point: starts half its width to the left
    const bold = readTtf((await pdfFonts()).sansBold[0]!);
    const w = [...'Bold'].reduce((s, ch) => s + bold.advance(bold.glyph(ch.codePointAt(0)!)), 0) / bold.unitsPerEm * 10;
    expect(shown[1]!.tm[4]).toBeCloseTo((10 + 100 - w / 2) * PT, 1);
    // Turned a quarter turn anticlockwise (reads upwards), slanted for the italic
    expect(shown[2]!.tm.slice(0, 2).map((v) => +v.toFixed(2))).toEqual([0, +(10 * PT).toFixed(2)]);
    expect(Math.abs(shown[2]!.tm[2]!)).toBeGreaterThan(10 * PT * 0.9);
    expect(c).toContain('0 0 0.502 rg');
    // Mirrored: its x axis runs to the left
    expect(shown[3]!.tm[0]).toBeCloseTo(-10 * PT, 2);
    // The overline: one bar, over the R alone, above the letters
    const bars = [...c.matchAll(/([\d.]+) ([\d.]+) m ([\d.]+) ([\d.]+) l S/g)].map((b) => b.slice(1).map(Number));
    expect(bars.length).toBe(1);
    expect(bars[0]![0]).toBeCloseTo(shown[5]!.tm[4]!, 1);
    expect(bars[0]![2]).toBeCloseTo(shown[6]!.tm[4]!, 1);
    expect(bars[0]![1]).toBeGreaterThan(shown[5]!.tm[5]! + 0.7 * 10 * PT);
    // Only the fonts used go into the file, each whole, with its widths
    expect([...r.fonts.values()].map((f) => f.name.replace(/^KD[A-Z]{4}\+/, '')).sort()).toEqual(['Arimo-Bold', 'Arimo-Regular', 'Arimo-Regular', 'Arimo-Regular', 'Tinos-Regular']);
    expect((r.text.match(/\/FontFile2 \d+ 0 R/g) ?? []).length).toBe(5);
    expect(r.text).toMatch(/\/W \[\d+ \[[\d.]+\]/);
  });

  it('a picture given as data is put in with its see-through part; one that cannot be read is left out', async () => {
    // A 2 x 2 picture: red, green, blue, and a clear pixel
    const rows = new Uint8Array([0, 255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 0, 255, 255, 0, 0, 0, 0]);
    const crc = (b: Uint8Array) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
    const chunk = (tag: string, data: Uint8Array) => { const body = new Uint8Array([...bytesOf(tag), ...data]); const out = new Uint8Array(12 + data.length); const v = new DataView(out.buffer); v.setUint32(0, data.length); out.set(body, 4); v.setUint32(8 + data.length, crc(body)); return out; };
    const ihdr = new Uint8Array(13); new DataView(ihdr.buffer).setUint32(0, 2); new DataView(ihdr.buffer).setUint32(4, 2); ihdr[8] = 8; ihdr[9] = 6;
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', ihdr), ...chunk('IDAT', await deflate(rows)), ...chunk('IEND', new Uint8Array(0))]);
    const img = readPng(png)!;
    expect([img.width, img.height, [...img.rgb!], [...img.alpha!]]).toEqual([2, 2, [255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0], [255, 255, 255, 0]]);
    const b64 = btoa(latin1(png));
    const r = await one(`<image href="data:image/png;base64,${b64}" x="20" y="30" width="40" height="10" preserveAspectRatio="none"/><image href="data:image/png;base64,AAAA" x="0" y="0" width="5" height="5"/>`);
    // Its unit square onto its box: 40 by 10 mm, its foot 50 mm down the art
    const cm = /q ([\d. -]+) cm \/I1 Do Q/.exec(r.contents[0]!)![1]!.split(' ').map(Number);
    [40 * PT, 0, 0, 10 * PT, 30 * PT, 595.2756 - 50 * PT].forEach((v, k) => expect(cm[k]).toBeCloseTo(v, 2));
    expect((r.text.match(/\/Subtype \/Image/g) ?? []).length).toBe(2);
    expect(r.text).toMatch(/\/ColorSpace \/DeviceRGB \/SMask \d+ 0 R/);
  });
});

describe('the program\'s prints as PDFs (26.224)', () => {
  const demo = (dir = 'work') => memoryIo(Object.fromEntries(demoFiles().map((f) => [`${dir}/${f.name}`, f.bytes])));

  it('pages go on the paper Page Setup names: fitted into its margins, or at a scale, centred and clipped to them', () => {
    const page = { name: 'p', svg: '<svg/>', box: { minX: 0, minY: 0, maxX: 10_000_000, maxY: 5_000_000 } };   // 1000 x 500 mil: 25.4 x 12.7 mm
    const fit = pagesOnPaper([page], { paper: 'A3', orientation: 'portrait', fit: true, scale: 1, colours: 'colour', margin: 15 })[0]!;
    expect([fit.width, fit.height, fit.art, fit.clip]).toEqual([297, 420, { x: 15, y: 15, w: 267, h: 390 }, undefined]);
    const real = pagesOnPaper([page], { paper: 'A4', orientation: 'landscape', fit: false, scale: 2, colours: 'colour', margin: 10 })[0]!;
    expect(real.art.w).toBeCloseTo(50.8, 6);
    expect(real.art.h).toBeCloseTo(25.4, 6);
    expect([real.art.x, real.art.y].map((v) => +v.toFixed(3))).toEqual([123.1, 92.3]);
    expect(real.clip).toEqual({ x: 10, y: 10, w: 277, h: 190 });
  });

  it('the demo project\'s schematic and board prints: a page each as the print has them, the sheet\'s text in the file, bookmarks by the pages\' names', async () => {
    const t = await openTarget(demo(), 'work');
    const notes: string[] = [];
    const sch = await outputPages(t.project, newOutput('Schematic Print', 'Schematic Prints', 'Documentation', '', true), notes);
    const pcb = await outputPages(t.project, newOutput('PCB Print', 'PCB Prints', 'Documentation', '', true), notes);
    expect(sch.length).toBeGreaterThan(1);
    expect(pcb.length).toBeGreaterThan(0);
    const r = readPdf(await pagesPdf([...sch, ...pcb], 'Demo'));
    expect(r.pages.length).toBe(sch.length + pcb.length);
    expect(r.pages.every((p) => /\/MediaBox \[0 0 841\.89 595\.276\]/.test(p.dict))).toBe(true);
    const words = r.contents.slice(0, sch.length).flatMap((c) => r.textOf(c).map((x) => x.text)).join(' | ');
    for (const w of ['R1', 'C1', 'U1', 'VCC', 'GND']) expect(words, w).toContain(w);
    // The board's pages are drawing: copper, pads and its strings as strokes
    expect(r.contents[sch.length]!.length).toBeGreaterThan(2000);
    expect(r.text).toContain('/Title <FEFF');
    expect(r.text).toContain('/Producer <FEFF004B006F006E00690075006D002000440065007300690067006E00650072');
  });

  it('from the command line: print kinds as PDFs on the paper asked for, and an Output Job\'s PDF container', async () => {
    const io = demo();
    expect(Object.keys(OUTPUT_KINDS).filter((k) => OUTPUT_KINDS[k]!.print && k.endsWith('-pdf'))).toEqual(['schematic-pdf', 'pcb-pdf', 'assembly-pdf', 'drill-pdf', 'final-pdf', 'mask-pdf', 'plane-pdf']);
    expect(await cli(['outputs', 'work', 'schematic-pdf', 'pcb-pdf', 'assembly-pdf', '-o', 'out', '--paper', 'a3', '--portrait', '--colours', 'mono'], io)).toBe(0);
    for (const f of ['Demo - Schematic Prints.pdf', 'Demo - PCB Prints.pdf', 'Demo - Assembly Drawings.pdf']) {
      const pdf = io.files.get(`out/${f}`)!;
      expect(latin1(pdf.subarray(0, 8)), f).toBe('%PDF-1.7');
      expect(latin1(pdf)).toContain('/MediaBox [0 0 841.89 1190.551]');
    }
    // (black and white: no colour but black and white is set)
    const mono = readPdf(io.files.get('out/Demo - Schematic Prints.pdf')!);
    expect([...new Set(mono.contents.join('\n').match(/[\d.]+ [\d.]+ [\d.]+ (rg|RG)/g))].every((c) => /^(0 0 0|1 1 1) /.test(c))).toBe(true);
    expect(await cli(['outputs', 'work', 'pcb-pdf', '--paper', 'B5'], io)).toBe(2);
    expect(io.errors.at(-1)).toMatch(/--paper: B5 is not one of A4, A3, A2, Letter, Legal, Tabloid/);
    expect(await cli(['outputs', 'work', 'pcb-pdf', '--colours', 'sepia'], io)).toBe(2);

    // The demo's Output Job: its PDF container's outputs as one file named after the project
    const job = readOutJob(demoFiles().find((f) => f.name === 'Demo.OutJob')!.bytes, 'Demo.OutJob');
    const pdfs = outJobMedia(job).filter((m) => m.type === 'Publish');
    expect(pdfs.length).toBe(1);
    const t = await openTarget(io, 'work');
    expect(containerPdfName(t.project, 'Demo.OutJob', job, pdfs[0]!)).toBe('Demo.pdf');
    const run = demo();
    expect(await cli(['outjob', 'work', '-o', 'job'], run)).toBe(0);
    expect(latin1(run.files.get('job/Demo.pdf')!.subarray(0, 8))).toBe('%PDF-1.7');
    expect(run.said.some((l) => l === `${pdfs[0]!.name}: Demo.pdf`)).toBe(true);
    const report = new TextDecoder().decode(run.files.get('job/Status Report.Txt'));
    expect(report).toContain('Demo.pdf');
    const only = demo();
    expect(await cli(['outjob', 'work', '--container', pdfs[0]!.name, '-o', 'one', '-q'], only)).toBe(0);
    expect([...only.files.keys()].filter((k) => k.startsWith('one/')).sort()).toEqual(['one/Demo.pdf', 'one/Status Report.Txt']);
  });
});
