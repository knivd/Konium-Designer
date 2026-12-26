/**
 * 26.272: a sheet's pictures (a title block's logo) in what is printed. Their files go into the
 * SVG and the PDF as they are, from a sheet that was never open on screen as well, and from the
 * command line; Windows bitmaps and PNGs of every depth are read here.
 */
import { describe, expect, it } from 'vitest';
import { readBmp, readPng } from '../src/formats/pdf/svgPdf';
import { deflate } from '../src/formats/pdf/pdfDoc';
import { encodePng } from '../src/formats/png';
import { inflateRawSync } from '../src/formats/inflate';
import { newSchDoc, readSchDoc, writeSchDoc } from '../src/formats/altium/schdoc';
import { applyTemplateChanges } from '../src/model/schTemplate';
import { TB_LAYOUTS, blockTemplate } from '../src/model/titleBlock';
import { SchEditor } from '../src/editors/sch/SchEditor';
import { documentSvg } from '../src/app/print';
import { cli } from '../src/cli/run';
import { memoryIo } from '../src/cli/io';

/** A bitmap of its own making: 3 wide, 2 high, its colours given by number in the palette below. */
const PALETTE = [[0, 0, 0], [255, 0, 0], [0, 128, 0], [10, 20, 30]], PIX = [[0, 1, 2], [3, 2, 1]];
function bmp(bits: number, topDown = false): Uint8Array {
  const pal = bits <= 8 ? 1 << bits : 0, stride = Math.ceil((3 * bits) / 32) * 4, start = 54 + pal * 4, b = new Uint8Array(start + stride * 2), v = new DataView(b.buffer);
  b[0] = 0x42; b[1] = 0x4d; v.setUint32(2, b.length, true); v.setUint32(10, start, true); v.setUint32(14, 40, true); v.setInt32(18, 3, true); v.setInt32(22, topDown ? -2 : 2, true); v.setUint16(26, 1, true); v.setUint16(28, bits, true);
  for (let i = 0; i < Math.min(pal, 4); i++) { const [r, g, l] = PALETTE[i]!; b.set([l!, g!, r!, 0], 54 + i * 4); }
  PIX.forEach((row, y) => row.forEach((k0, x) => {
    const k = bits === 1 ? k0 & 1 : k0, at = start + (topDown ? y : 1 - y) * stride;
    if (bits >= 24) { const [r, g, l] = PALETTE[k]!; b.set([l!, g!, r!], at + (x * bits) / 8); } else b[at + ((x * bits) >> 3)]! |= k << (8 - bits - ((x * bits) & 7));
  }));
  return b;
}
const colours = (bits: number) => PIX.flat().flatMap((k) => PALETTE[bits === 1 ? k & 1 : k]!);

/** A PNG whose rows are given as they are stored, unfiltered or by the row's own filter. */
async function png(w: number, h: number, depth: number, type: number, rows: number[][], extra: [string, number[]][] = []): Promise<Uint8Array> {
  const out = [0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10], four = (n: number) => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255];
  const chunk = (tag: string, d: number[] | Uint8Array) => { out.push(...four(d.length), ...[...tag].map((c) => c.charCodeAt(0)), ...d, 0, 0, 0, 0); };
  chunk('IHDR', [...four(w), ...four(h), depth, type, 0, 0, 0]); for (const [t, d] of extra) chunk(t, d);
  chunk('IDAT', await deflate(new Uint8Array(rows.flat()))); chunk('IEND', []);
  return new Uint8Array(out);
}

describe('pictures in prints (26.272)', () => {
  it('reads Windows bitmaps of 1, 4, 8, 24 and 32 bits, either way up; a packed or cut one is refused', () => {
    for (const bits of [1, 4, 8, 24, 32]) for (const down of [false, true]) {
      const i = readBmp(bmp(bits, down))!;
      expect([bits, down, i.width, i.height, ...i.rgb!]).toEqual([bits, down, 3, 2, ...colours(bits)]);
    }
    const packed = bmp(8); packed[30] = 1;
    expect(readBmp(packed)).toBeNull(); expect(readBmp(bmp(24).subarray(0, 60))).toBeNull(); expect(readBmp(new Uint8Array(80))).toBeNull();
  });
  it('reads PNGs of other depths than eight', async () => {
    // 1 bit grey, 5 wide: 1 0 1 1 0; 2 bits: 0 1 2 3; 4 bits by a palette; 16 bits RGB, its second row by the filter that adds the row above
    expect([...readPng(await png(5, 1, 1, 0, [[0, 0b10110000]]))!.rgb!].filter((_, i) => i % 3 === 0)).toEqual([255, 0, 255, 255, 0]);
    expect([...readPng(await png(4, 1, 2, 0, [[0, 0b00011011]]))!.rgb!].filter((_, i) => i % 3 === 0)).toEqual([0, 85, 170, 255]);
    expect([...readPng(await png(2, 1, 4, 3, [[0, 0x21]], [['PLTE', PALETTE.flat()]]))!.rgb!]).toEqual([0, 128, 0, 255, 0, 0]);
    expect([...readPng(await png(1, 2, 16, 2, [[0, 10, 1, 20, 2, 30, 3], [2, 1, 0, 1, 0, 1, 0]]))!.rgb!]).toEqual([10, 20, 30, 11, 21, 31]);
    // The byte a filter looks back at lies a whole pixel off: 16 bits grey, two pixels, the second as the first and 5 more
    expect([...readPng(await png(2, 1, 16, 0, [[1, 40, 7, 5, 0]]))!.rgb!]).toEqual([40, 40, 40, 45, 45, 45]);
  });
  const sheet = async (bytes: Uint8Array, name: string) => {
    const d = newSchDoc('Logo.SchDoc');
    for (const c of applyTemplateChanges(d, blockTemplate(d, { ...TB_LAYOUTS[0]!.make(), logo: { w: 60, name, aspect: 1.5, bytes } }, 'T.SchDot'), 'T.SchDot')) c?.apply();
    return writeSchDoc(d);
  };
  it("a sheet's logo is in its print at once, as the file it is", async () => {
    const logo = await encodePng(new Uint8Array(3 * 2 * 4).fill(200), 3, 2), svg = documentSvg(new SchEditor(readSchDoc(await sheet(logo, 'Logo.png'), 'Logo.SchDoc')));
    const m = /<image href="data:image\/png;base64,([^"]+)"/.exec(svg)!;
    expect(Uint8Array.from(atob(m[1]!), (c) => c.charCodeAt(0))).toEqual(logo);
    expect(documentSvg(new SchEditor(readSchDoc(await sheet(bmp(24), 'Logo.bmp'), 'Logo.SchDoc')))).toContain('<image href="data:image/bmp;base64,');
  });
  it('…and in the PDF from the command line; a kind only a browser reads is a crossed frame', async () => {
    const pdf = async (bytes: Uint8Array, name: string) => {
      const io = memoryIo({ 'Logo.SchDoc': await sheet(bytes, name) });
      expect(await cli(['outputs', 'Logo.SchDoc', 'schematic-pdf', '-o', 'out'], io)).toBe(0);
      const [at] = [...io.files.keys()].filter((n) => /\.pdf$/i.test(n)); let t = ''; for (const b of io.files.get(at!)!) t += String.fromCharCode(b);
      return { t, images: (t.match(/\/Subtype \/Image /g) ?? []).length };
    };
    const a = await pdf(bmp(24), 'Logo.bmp'), at = a.t.indexOf('/Subtype /Image /Width 3 /Height 2'), from = a.t.indexOf('stream\n', at) + 7;
    expect([a.images, at > 0]).toEqual([1, true]);
    expect([...inflateRawSync(Uint8Array.from(a.t.slice(from + 2, a.t.indexOf('\nendstream', from)), (c) => c.charCodeAt(0)))]).toEqual(colours(24));
    expect((await pdf(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="3" height="2"/>'), 'Logo.svg')).images).toBe(0);
  });
});
