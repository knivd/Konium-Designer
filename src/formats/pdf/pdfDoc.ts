/**
 * A PDF file written from nothing: pages of drawing operators, TrueType fonts carried whole with
 * their text findable and copyable (Unicode through a ToUnicode map), pictures, transparency, and
 * a bookmark for each page. No library: the file's objects are put together here, compressed by
 * the platform's own deflate (CompressionStream, which browsers and Node both have).
 *
 * What a page shows comes as a string of operators (svgPdf.ts writes them from a page's SVG).
 */
import type { TtfFont } from './ttf';

const ascii = (s: string): Uint8Array => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xff; return b; };

/** A number as a PDF file has it: no exponent, three decimals at most. */
export function num(n: number): string {
  if (!Number.isFinite(n)) return '0';
  const s = n.toFixed(3).replace(/\.?0+$/, '');
  return s === '-0' || s === '' ? '0' : s;
}

/** zlib-compressed bytes (what a PDF calls FlateDecode). */
export async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream('deflate');
  const w = cs.writable.getWriter();
  void w.write(data as Uint8Array<ArrayBuffer>);
  void w.close();
  return new Uint8Array(await new Response(cs.readable).arrayBuffer());
}

/** A text string of the file (a title, a bookmark): Unicode, as UTF-16 in hex. */
function textString(s: string): string {
  let hex = 'FEFF';
  for (let i = 0; i < s.length; i++) hex += s.charCodeAt(i).toString(16).padStart(4, '0').toUpperCase();
  return `<${hex}>`;
}

/** A font of the document and the glyphs shown in it so far. */
export class PdfFont {
  /** Glyph → the character it stood for (for the widths and the map back to Unicode). */
  readonly used = new Map<number, number>();
  constructor(readonly resource: string, readonly name: string, readonly ttf: TtfFont, readonly bold: boolean) {}
  private glyphOf(ch: string): number {
    const cp = ch.codePointAt(0)!;
    const g = this.ttf.glyph(cp) || this.ttf.glyph(0x3f);
    if (!this.used.has(g)) this.used.set(g, this.ttf.glyph(cp) ? cp : 0x3f);
    return g;
  }
  /** A text as the glyph numbers a show-text operator takes (hex), and its width in ems. */
  encode(text: string): { hex: string; width: number } {
    let hex = '', w = 0;
    for (const ch of text) { const g = this.glyphOf(ch); hex += g.toString(16).padStart(4, '0'); w += this.ttf.advance(g); }
    return { hex, width: w / this.ttf.unitsPerEm };
  }
  /** A text's width in ems. */
  width(text: string): number {
    let w = 0;
    for (const ch of text) { const cp = ch.codePointAt(0)!; w += this.ttf.advance(this.ttf.glyph(cp) || this.ttf.glyph(0x3f)); }
    return w / this.ttf.unitsPerEm;
  }
}

/** A picture for a page: rows of 8-bit RGB (with an alpha plane if it has one), or a JPEG file as it is. */
export interface PdfImage { width: number; height: number; rgb?: Uint8Array; alpha?: Uint8Array; jpeg?: Uint8Array; grey?: boolean }

export class PdfDoc {
  /** The objects' bodies by number (0 is not an object). */
  private bodies: (Uint8Array[] | null)[] = [null];
  private pages: { ref: number; name: string }[] = [];
  private fonts: { font: PdfFont; ref: number }[] = [];
  private states = new Map<string, { name: string; ref: number }>();
  private images: { name: string; ref: number }[] = [];
  private readonly pagesRef = this.reserve();
  private readonly resourcesRef = this.reserve();

  reserve(): number { this.bodies.push(null); return this.bodies.length - 1; }
  put(ref: number, ...parts: (string | Uint8Array)[]): void { this.bodies[ref] = parts.map((p) => (typeof p === 'string' ? ascii(p) : p)); }
  add(...parts: (string | Uint8Array)[]): number { const r = this.reserve(); this.put(r, ...parts); return r; }
  /** A stream object, compressed. `dict` is what its dictionary holds beside the length and the filter. */
  async stream(dict: string, data: Uint8Array, ref = this.reserve()): Promise<number> {
    const z = await deflate(data);
    this.put(ref, `<< ${dict} /Length ${z.length} /Filter /FlateDecode >>\nstream\n`, z, '\nendstream');
    return ref;
  }

  /** A font the pages can show text in. */
  font(name: string, ttf: TtfFont, bold = false): PdfFont {
    const font = new PdfFont(`F${this.fonts.length + 1}`, name, ttf, bold);
    this.fonts.push({ font, ref: this.reserve() });
    return font;
  }

  /** A graphics state for see-through painting (and a blend mode): its name among the page's resources. */
  alpha(fill: number, stroke = fill, blend = ''): string {
    const key = `${num(fill)} ${num(stroke)} ${blend}`;
    let s = this.states.get(key);
    if (!s) {
      s = { name: `G${this.states.size + 1}`, ref: this.add(`<< /Type /ExtGState /ca ${num(fill)} /CA ${num(stroke)} /BM /${blend || 'Normal'} >>`) };
      this.states.set(key, s);
    }
    return s.name;
  }

  /** A picture: its name among the page's resources (drawn into the unit square by /name Do). */
  async image(img: PdfImage): Promise<string> {
    const name = `I${this.images.length + 1}`, size = `/Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /BitsPerComponent 8`;
    let ref: number;
    if (img.jpeg) {
      ref = this.add(`<< ${size} /ColorSpace /${img.grey ? 'DeviceGray' : 'DeviceRGB'} /Length ${img.jpeg.length} /Filter /DCTDecode >>\nstream\n`, img.jpeg, '\nendstream');
    } else {
      const mask = img.alpha ? await this.stream(`${size} /ColorSpace /DeviceGray`, img.alpha) : 0;
      ref = await this.stream(`${size} /ColorSpace /DeviceRGB${mask ? ` /SMask ${mask} 0 R` : ''}`, img.rgb ?? new Uint8Array(img.width * img.height * 3));
    }
    this.images.push({ name, ref });
    return name;
  }

  /** A page of the given size in points, showing `content` (drawing operators), bookmarked by `name`; `extra`: more entries of its dictionary (its annotations). */
  async page(width: number, height: number, content: string, name: string, extra = ''): Promise<void> {
    const body = await this.stream('', ascii(content));
    const ref = this.add(`<< /Type /Page /Parent ${this.pagesRef} 0 R /MediaBox [0 0 ${num(width)} ${num(height)}] /Resources ${this.resourcesRef} 0 R /Contents ${body} 0 R${extra ? ` ${extra}` : ''} >>`);
    this.pages.push({ ref, name });
  }

  private async writeFont(font: PdfFont, ref: number): Promise<void> {
    const t = font.ttf, k = 1000 / t.unitsPerEm, s = (n: number) => num(n * k);
    const glyphs = [...font.used.keys()].sort((a, b) => a - b);
    const file = await this.stream(`/Length1 ${t.bytes.length}`, t.bytes);
    const descriptor = this.add(`<< /Type /FontDescriptor /FontName /${font.name} /Flags ${t.italicAngle ? 96 : 32} /FontBBox [${t.bbox.map(s).join(' ')}] /ItalicAngle ${num(t.italicAngle)} /Ascent ${s(t.ascent)} /Descent ${s(t.descent)} /CapHeight ${s(t.capHeight)} /StemV ${font.bold ? 140 : 80} /FontFile2 ${file} 0 R >>`);
    const widths = glyphs.map((g) => `${g} [${s(t.advance(g))}]`).join(' ');
    const descendant = this.add(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${font.name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descriptor} 0 R /DW 1000 /W [${widths}] /CIDToGIDMap /Identity >>`);
    // The way back from a glyph to its character, so that the text can be searched and copied
    const utf16 = (cp: number) => { const str = String.fromCodePoint(cp); let h = ''; for (let i = 0; i < str.length; i++) h += str.charCodeAt(i).toString(16).padStart(4, '0'); return h; };
    const lines: string[] = [];
    for (let i = 0; i < glyphs.length; i += 100) {
      const part = glyphs.slice(i, i + 100);
      lines.push(`${part.length} beginbfchar`, ...part.map((g) => `<${g.toString(16).padStart(4, '0')}> <${utf16(font.used.get(g)!)}>`), 'endbfchar');
    }
    const cmap = ['/CIDInit /ProcSet findresource begin', '12 dict begin', 'begincmap', '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def', '/CMapName /Adobe-Identity-UCS def', '/CMapType 2 def',
      '1 begincodespacerange', '<0000> <FFFF>', 'endcodespacerange', ...lines, 'endcmap', 'CMapName currentdict /CMap defineresource pop', 'end', 'end'].join('\n');
    const toUnicode = await this.stream('', ascii(cmap));
    this.put(ref, `<< /Type /Font /Subtype /Type0 /BaseFont /${font.name} /Encoding /Identity-H /DescendantFonts [${descendant} 0 R] /ToUnicode ${toUnicode} 0 R >>`);
  }

  /** The file. */
  async finish(info: { title: string; producer: string; when: Date }): Promise<Uint8Array> {
    const shown = this.fonts.filter((f) => f.font.used.size);
    for (const f of shown) await this.writeFont(f.font, f.ref);
    const dict = (items: { name: string; ref: number }[]) => items.map((x) => `/${x.name} ${x.ref} 0 R`).join(' ');
    this.put(this.resourcesRef, `<< /Font << ${dict(shown.map((f) => ({ name: f.font.resource, ref: f.ref })))} >> /ExtGState << ${dict([...this.states.values()])} >> /XObject << ${dict(this.images)} >> >>`);
    this.put(this.pagesRef, `<< /Type /Pages /Kids [${this.pages.map((p) => `${p.ref} 0 R`).join(' ')}] /Count ${this.pages.length} >>`);
    // A bookmark for each page
    let outlines = 0;
    if (this.pages.length > 1) {
      outlines = this.reserve();
      const items = this.pages.map(() => this.reserve());
      this.pages.forEach((p, i) => this.put(items[i]!, `<< /Title ${textString(p.name)} /Parent ${outlines} 0 R${i ? ` /Prev ${items[i - 1]} 0 R` : ''}${i + 1 < items.length ? ` /Next ${items[i + 1]} 0 R` : ''} /Dest [${p.ref} 0 R /Fit] >>`));
      this.put(outlines, `<< /Type /Outlines /First ${items[0]} 0 R /Last ${items[items.length - 1]} 0 R /Count ${items.length} >>`);
    }
    const catalog = this.add(`<< /Type /Catalog /Pages ${this.pagesRef} 0 R${outlines ? ` /Outlines ${outlines} 0 R /PageMode /UseOutlines` : ''} >>`);
    const d = info.when, two = (n: number) => String(n).padStart(2, '0');
    const date = `D:${d.getUTCFullYear()}${two(d.getUTCMonth() + 1)}${two(d.getUTCDate())}${two(d.getUTCHours())}${two(d.getUTCMinutes())}${two(d.getUTCSeconds())}Z`;
    const infoRef = this.add(`<< /Title ${textString(info.title)} /Producer ${textString(info.producer)} /Creator ${textString(info.producer)} /CreationDate (${date}) >>`);

    const parts: Uint8Array[] = [ascii('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n')];
    let at = parts[0]!.length;
    const offsets: number[] = [0];
    for (let i = 1; i < this.bodies.length; i++) {
      const body = this.bodies[i] ?? [ascii('null')];
      offsets[i] = at;
      for (const p of [ascii(`${i} 0 obj\n`), ...body, ascii('\nendobj\n')]) { parts.push(p); at += p.length; }
    }
    const xref = [`xref\n0 ${this.bodies.length}\n0000000000 65535 f \n`, ...offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`),
      `trailer\n<< /Size ${this.bodies.length} /Root ${catalog} 0 R /Info ${infoRef} 0 R >>\nstartxref\n${at}\n%%EOF\n`].join('');
    parts.push(ascii(xref));
    const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }
}
