/**
 * Pages of SVG written as a PDF: the drawings the program prints (render/svgExport.ts for a
 * schematic or a library, render/pcbPrint.ts for a board's printouts) put on paper as vectors,
 * with their text as text. It reads the SVG those two write and no more of SVG than that: lines,
 * polylines, polygons, circles, rectangles (turned, with rounded corners), paths of lines, curves
 * and arcs, groups with an opacity or the darken blend, pictures given as data, and text with its
 * anchor, baseline, turn, mirror and overlines.
 *
 * Everything is worked out to points on the page here, so the file holds plain coordinates and
 * no transforms but those of text and pictures.
 *
 * Text is set in the faces given: a sans and a serif, each regular and bold, each as the
 * TrueType files of its parts (Latin, Cyrillic, Greek...). A run of text goes into the part
 * that has its characters; italics are slanted from the upright faces; a family that is neither
 * is set in the sans.
 */
import { inflateRawSync } from '../inflate';
import { unescapeXml } from '../xml';
import { num, PdfDoc, type PdfFont, type PdfImage } from './pdfDoc';
import { readTtf } from './ttf';

export interface PdfFonts { sans: Uint8Array[]; sansBold: Uint8Array[]; serif: Uint8Array[]; serifBold: Uint8Array[] }
export interface Box { x: number; y: number; w: number; h: number }
export interface PdfPage {
  name: string;
  svg: string;
  /** The paper, in mm. */
  width: number; height: number;
  /** Where the drawing goes, in mm from the paper's top left: the SVG's view box is fitted into it whole, centred. */
  art: Box;
  /** Nothing is drawn outside this (mm from the top left); the art's own box without it. */
  clip?: Box;
}

const PT = 72 / 25.4;

/* ─── SVG as the program writes it ─── */

interface Node { name: string; attrs: Record<string, string>; kids: (Node | string)[] }

function scan(svg: string): Node {
  const root: Node = { name: '#', attrs: {}, kids: [] };
  const stack = [root];
  const tag = /<(\/)?([A-Za-z][\w:-]*)((?:\s+[\w:-]+\s*=\s*"[^"]*")*)\s*(\/)?>/g;
  let last = 0, m: RegExpExecArray | null;
  while ((m = tag.exec(svg))) {
    const top = stack[stack.length - 1]!;
    if (m.index > last) { const t = svg.slice(last, m.index); if (t.trim()) top.kids.push(unescapeXml(t)); }
    last = tag.lastIndex;
    if (m[1]) { if (stack.length > 1) stack.pop(); continue; }
    const node: Node = { name: m[2]!, attrs: {}, kids: [] };
    const attr = /([\w:-]+)\s*=\s*"([^"]*)"/g;
    let a: RegExpExecArray | null;
    while ((a = attr.exec(m[3] ?? ''))) node.attrs[a[1]!] = a[2]!.includes('&') ? unescapeXml(a[2]!) : a[2]!;
    top.kids.push(node);
    if (!m[4]) stack.push(node);
  }
  return root;
}

type Rgb = [number, number, number];
const NAMED: Record<string, Rgb> = { black: [0, 0, 0], white: [1, 1, 1], red: [1, 0, 0], green: [0, 0.5, 0], blue: [0, 0, 1], grey: [0.5, 0.5, 0.5], gray: [0.5, 0.5, 0.5] };
/** A colour of an attribute: null for none. */
function colour(v: string | undefined, without: Rgb | null): Rgb | null {
  if (v === undefined) return without;
  const s = v.trim().toLowerCase();
  if (s === 'none' || s === 'transparent') return null;
  let m = /^#([0-9a-f]{6})$/.exec(s);
  if (m) { const n = parseInt(m[1]!, 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; }
  m = /^#([0-9a-f]{3})$/.exec(s);
  if (m) { const h = m[1]!; return [parseInt(h[0]! + h[0]!, 16) / 255, parseInt(h[1]! + h[1]!, 16) / 255, parseInt(h[2]! + h[2]!, 16) / 255]; }
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(s);
  if (m) return [Number(m[1]) / 255, Number(m[2]) / 255, Number(m[3]) / 255];
  return NAMED[s] ?? [0, 0, 0];
}
const numbers = (s: string | undefined): number[] => (s ? (s.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number) : []);
const n = (v: string | undefined, d = 0): number => { const x = v === undefined ? NaN : parseFloat(v); return Number.isFinite(x) ? x : d; };

/* ─── Affine maps: [a b c d e f], a point (x, y) to (ax + cy + e, bx + dy + f) ─── */

type Mat = [number, number, number, number, number, number];
const mul = (m: Mat, k: Mat): Mat => [m[0] * k[0] + m[2] * k[1], m[1] * k[0] + m[3] * k[1], m[0] * k[2] + m[2] * k[3], m[1] * k[2] + m[3] * k[3], m[0] * k[4] + m[2] * k[5] + m[4], m[1] * k[4] + m[3] * k[5] + m[5]];
const at = (m: Mat, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const scaleOf = (m: Mat): number => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
/** An element's transform attribute (translate, rotate, scale, matrix), left to right. */
function transformOf(v: string | undefined): Mat | null {
  if (!v) return null;
  let m: Mat = [1, 0, 0, 1, 0, 0];
  const re = /(translate|rotate|scale|matrix)\s*\(([^)]*)\)/g;
  let t: RegExpExecArray | null;
  while ((t = re.exec(v))) {
    const a = numbers(t[2]);
    if (t[1] === 'translate') m = mul(m, [1, 0, 0, 1, a[0] ?? 0, a[1] ?? 0]);
    else if (t[1] === 'scale') m = mul(m, [a[0] ?? 1, 0, 0, a[1] ?? a[0] ?? 1, 0, 0]);
    else if (t[1] === 'matrix' && a.length >= 6) m = mul(m, a.slice(0, 6) as Mat);
    else if (t[1] === 'rotate') {
      const r = ((a[0] ?? 0) * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r), cx = a[1] ?? 0, cy = a[2] ?? 0;
      m = mul(m, mul(mul([1, 0, 0, 1, cx, cy], [c, s, -s, c, 0, 0]), [1, 0, 0, 1, -cx, -cy]));
    }
  }
  return m;
}

/* ─── Outlines in the drawing's own units: move, line, curve, close ─── */

type Seg = ['M', number, number] | ['L', number, number] | ['C', number, number, number, number, number, number] | ['Z'];

const KAPPA = 0.5522847498307936;
function circleSegs(cx: number, cy: number, r: number): Seg[] {
  const k = r * KAPPA;
  return [['M', cx + r, cy], ['C', cx + r, cy + k, cx + k, cy + r, cx, cy + r], ['C', cx - k, cy + r, cx - r, cy + k, cx - r, cy], ['C', cx - r, cy - k, cx - k, cy - r, cx, cy - r], ['C', cx + k, cy - r, cx + r, cy - k, cx + r, cy], ['Z']];
}
function rectSegs(x: number, y: number, w: number, h: number, rx: number): Seg[] {
  const r = Math.max(0, Math.min(rx, w / 2, h / 2));
  if (!r) return [['M', x, y], ['L', x + w, y], ['L', x + w, y + h], ['L', x, y + h], ['Z']];
  const k = r * (1 - KAPPA);
  return [['M', x + r, y], ['L', x + w - r, y], ['C', x + w - k, y, x + w, y + k, x + w, y + r], ['L', x + w, y + h - r], ['C', x + w, y + h - k, x + w - k, y + h, x + w - r, y + h],
    ['L', x + r, y + h], ['C', x + k, y + h, x, y + h - k, x, y + h - r], ['L', x, y + r], ['C', x, y + k, x + k, y, x + r, y], ['Z']];
}
/** An elliptical arc of a path (SVG's end-point form) as curves. */
function arcSegs(x0: number, y0: number, rx: number, ry: number, rot: number, large: boolean, sweep: boolean, x: number, y: number): Seg[] {
  if ((x0 === x && y0 === y) || !rx || !ry) return [['L', x, y]];
  rx = Math.abs(rx); ry = Math.abs(ry);
  const phi = (rot * Math.PI) / 180, cp = Math.cos(phi), sp = Math.sin(phi);
  const dx = (x0 - x) / 2, dy = (y0 - y) / 2;
  const x1 = cp * dx + sp * dy, y1 = -sp * dx + cp * dy;
  const lam = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
  const q = Math.max(0, (rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1) / (rx * rx * y1 * y1 + ry * ry * x1 * x1));
  const co = (large === sweep ? -1 : 1) * Math.sqrt(q);
  const cx1 = (co * rx * y1) / ry, cy1 = (-co * ry * x1) / rx;
  const cx = cp * cx1 - sp * cy1 + (x0 + x) / 2, cy = sp * cx1 + cp * cy1 + (y0 + y) / 2;
  const ang = (ux: number, uy: number) => Math.atan2(uy, ux);
  const a0 = ang((x1 - cx1) / rx, (y1 - cy1) / ry);
  let da = ang((-x1 - cx1) / rx, (-y1 - cy1) / ry) - a0;
  if (sweep && da < 0) da += 2 * Math.PI;
  if (!sweep && da > 0) da -= 2 * Math.PI;
  const parts = Math.max(1, Math.ceil(Math.abs(da) / (Math.PI / 2) - 1e-9)), step = da / parts, t = (4 / 3) * Math.tan(step / 4);
  const out: Seg[] = [];
  const pt = (a: number, ox: number, oy: number): [number, number] => { const px = rx * Math.cos(a) + ox * rx, py = ry * Math.sin(a) + oy * ry; return [cp * px - sp * py + cx, sp * px + cp * py + cy]; };
  for (let i = 0; i < parts; i++) {
    const a = a0 + i * step, b = a + step;
    const c1 = pt(a, -t * Math.sin(a), t * Math.cos(a)), c2 = pt(b, t * Math.sin(b), -t * Math.cos(b)), e = i === parts - 1 ? [x, y] as [number, number] : pt(b, 0, 0);
    out.push(['C', c1[0], c1[1], c2[0], c2[1], e[0], e[1]]);
  }
  return out;
}
/** A path's d: lines, curves and arcs, absolute or relative. */
function pathSegs(d: string): Seg[] {
  const out: Seg[] = [];
  const tok = d.match(/[MmLlHhVvCcQqAaZz]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? [];
  let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0;
  const next = () => Number(tok[i++]);
  while (i < tok.length) {
    if (/[A-Za-z]/.test(tok[i]!)) cmd = tok[i++]!;
    const rel = cmd === cmd.toLowerCase(), bx = rel ? x : 0, by = rel ? y : 0;
    switch (cmd.toUpperCase()) {
      case 'M': x = bx + next(); y = by + next(); sx = x; sy = y; out.push(['M', x, y]); cmd = rel ? 'l' : 'L'; break;
      case 'L': x = bx + next(); y = by + next(); out.push(['L', x, y]); break;
      case 'H': x = bx + next(); out.push(['L', x, y]); break;
      case 'V': y = by + next(); out.push(['L', x, y]); break;
      case 'C': { const a = [next(), next(), next(), next(), next(), next()]; out.push(['C', bx + a[0]!, by + a[1]!, bx + a[2]!, by + a[3]!, bx + a[4]!, by + a[5]!]); x = bx + a[4]!; y = by + a[5]!; break; }
      case 'Q': { const qx = bx + next(), qy = by + next(), ex = bx + next(), ey = by + next(); out.push(['C', x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), ex + (2 / 3) * (qx - ex), ey + (2 / 3) * (qy - ey), ex, ey]); x = ex; y = ey; break; }
      case 'A': { const rx = next(), ry = next(), rot = next(), large = next() !== 0, sweep = next() !== 0, ex = bx + next(), ey = by + next(); out.push(...arcSegs(x, y, rx, ry, rot, large, sweep, ex, ey)); x = ex; y = ey; break; }
      case 'Z': out.push(['Z']); x = sx; y = sy; if (i < tok.length && !/[A-Za-z]/.test(tok[i]!)) i = tok.length; break;
      default: i = tok.length;
    }
  }
  return out;
}

/* ─── Pictures given as data ─── */

function bytesOfBase64(b64: string): Uint8Array {
  const bin = atob(b64.replace(/\s+/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
/** A PNG's pixels, of any depth, not interlaced. Null for any other. */
export function readPng(b: Uint8Array): PdfImage | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length < 33 || v.getUint32(0) !== 0x89504e47) return null;
  let w = 0, h = 0, type = 0, depth = 8, palette: Uint8Array | null = null, trns: Uint8Array | null = null;
  const idat: Uint8Array[] = [];
  for (let o = 8; o + 8 <= b.length;) {
    const len = v.getUint32(o), tag = String.fromCharCode(b[o + 4]!, b[o + 5]!, b[o + 6]!, b[o + 7]!), data = b.subarray(o + 8, o + 8 + len);
    if (tag === 'IHDR') { w = v.getUint32(o + 8); h = v.getUint32(o + 12); type = b[o + 17]!; depth = b[o + 16]!; if (b[o + 20] !== 0) return null; }
    else if (tag === 'PLTE') palette = data;
    else if (tag === 'tRNS') trns = data;
    else if (tag === 'IDAT') idat.push(data);
    else if (tag === 'IEND') break;
    o += 12 + len;
  }
  const ch = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[type];
  if (!ch || !w || !h || !idat.length) return null;
  const z = new Uint8Array(idat.reduce((s, d) => s + d.length, 0));
  let zo = 0;
  for (const d of idat) { z.set(d, zo); zo += d.length; }
  // (what a row holds, and how far back the byte lies that its filter looks at)
  const stride = Math.ceil((w * ch * depth) / 8), back = Math.max(1, (ch * depth) >> 3), raw = inflateRawSync(z.subarray(2), (stride + 1) * h);
  if (raw.length < (stride + 1) * h) return null;
  let px = new Uint8Array(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)]!, src = y * (stride + 1) + 1, dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= back ? px[dst + x - back]! : 0, up = y ? px[dst + x - stride]! : 0, c = x >= back && y ? px[dst + x - stride - back]! : 0;
      let add = 0;
      if (f === 1) add = a; else if (f === 2) add = up; else if (f === 3) add = (a + up) >> 1;
      else if (f === 4) { const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c); add = pa <= pb && pa <= pc ? a : pb <= pc ? up : c; }
      px[dst + x] = (raw[src + x]! + add) & 255;
    }
  }
  if (depth !== 8) {
    // One byte a channel: the upper of two, or the bits spread (a palette's numbers as they are)
    const eight = new Uint8Array(w * ch * h), top = (1 << depth) - 1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w * ch; x++) {
      if (depth === 16) { eight[y * w * ch + x] = px[y * stride + x * 2]!; continue; }
      const bit = x * depth, v1 = (px[y * stride + (bit >> 3)]! >> (8 - depth - (bit & 7))) & top;
      eight[y * w * ch + x] = type === 3 ? v1 : Math.round((v1 * 255) / top);
    }
    px = eight;
  }
  const rgb = new Uint8Array(w * h * 3);
  const hasAlpha = type === 4 || type === 6 || (type === 3 && !!trns);
  const alpha = hasAlpha ? new Uint8Array(w * h) : undefined;
  for (let i = 0; i < w * h; i++) {
    let r: number, g: number, bl: number, a = 255;
    if (type === 2 || type === 6) { r = px[i * ch]!; g = px[i * ch + 1]!; bl = px[i * ch + 2]!; if (type === 6) a = px[i * ch + 3]!; }
    else if (type === 3) { const k = px[i]!; r = palette?.[k * 3] ?? 0; g = palette?.[k * 3 + 1] ?? 0; bl = palette?.[k * 3 + 2] ?? 0; a = trns && k < trns.length ? trns[k]! : 255; }
    else { r = g = bl = px[i * ch]!; if (type === 4) a = px[i * ch + 1]!; }
    rgb[i * 3] = r; rgb[i * 3 + 1] = g; rgb[i * 3 + 2] = bl;
    if (alpha) alpha[i] = a;
  }
  return { width: w, height: h, rgb, alpha };
}
/** A Windows bitmap's pixels: 1, 4 or 8 bits with a palette, 24 or 32, not packed. Null for any other. */
export function readBmp(b: Uint8Array): PdfImage | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length < 54 || b[0] !== 0x42 || b[1] !== 0x4d) return null;
  const start = v.getUint32(10, true), head = v.getUint32(14, true), w = v.getInt32(18, true), high = v.getInt32(22, true), h = Math.abs(high), bits = v.getUint16(28, true), packed = v.getUint32(30, true);
  if (head < 40 || w <= 0 || !h || w * h > 1 << 27 || ![1, 4, 8, 24, 32].includes(bits) || (packed !== 0 && !(packed === 3 && bits === 32))) return null;
  const stride = Math.ceil((w * bits) / 32) * 4, colours = 14 + head;
  if (start + stride * h > b.length) return null;
  const rgb = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    const row = start + (high > 0 ? h - 1 - y : y) * stride;
    for (let x = 0; x < w; x++) {
      const at = bits >= 24 ? row + (x * bits) / 8 : colours + ((b[row + ((x * bits) >> 3)]! >> (8 - bits - ((x * bits) & 7))) & ((1 << bits) - 1)) * 4, o = (y * w + x) * 3;
      rgb[o] = b[at + 2]!; rgb[o + 1] = b[at + 1]!; rgb[o + 2] = b[at]!;
    }
  }
  return { width: w, height: h, rgb };
}
/** Any other picture the browser itself can show (null where there is no browser). */
async function readByBrowser(href: string): Promise<PdfImage | null> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return null;
  try {
    const i = new Image(); i.src = href; await i.decode();
    // (a drawing without a size of its own is drawn 1000 pixels wide)
    const w = i.naturalWidth || 1000, h = i.naturalHeight || 1000, cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const g = cv.getContext('2d')!; g.drawImage(i, 0, 0, w, h);
    const px = g.getImageData(0, 0, w, h).data, rgb = new Uint8Array(w * h * 3), alpha = new Uint8Array(w * h);
    for (let k = 0; k < w * h; k++) { rgb[k * 3] = px[k * 4]!; rgb[k * 3 + 1] = px[k * 4 + 1]!; rgb[k * 3 + 2] = px[k * 4 + 2]!; alpha[k] = px[k * 4 + 3]!; }
    return { width: w, height: h, rgb, alpha };
  } catch { return null; }
}
/** A JPEG file's size and whether it is grey, for putting it into the PDF as it is. */
function readJpeg(b: Uint8Array): PdfImage | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  for (let o = 2; o + 9 < b.length;) {
    if (b[o] !== 0xff) return null;
    const marker = b[o + 1]!, len = (b[o + 2]! << 8) | b[o + 3]!;
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const comps = b[o + 9]!;
      if (comps !== 1 && comps !== 3) return null;
      return { height: (b[o + 5]! << 8) | b[o + 6]!, width: (b[o + 7]! << 8) | b[o + 8]!, jpeg: b, grey: comps === 1 };
    }
    o += 2 + len;
  }
  return null;
}

/* ─── A page's operators ─── */

/** A face: the fonts of its parts, the first that has a character taking it. */
class Face {
  private fonts: PdfFont[] | null = null;
  constructor(private readonly doc: PdfDoc, private readonly name: string, private readonly files: Uint8Array[], private readonly bold: boolean) {}
  private all(): PdfFont[] {
    // (read when text is first set in the face; each part under a name of its own, as a PDF names a part of a font)
    this.fonts ??= this.files.map((f, i) => this.doc.font(`KD${this.name.replace(/[^A-Z]/g, '').padEnd(3, 'X').slice(0, 3)}${String.fromCharCode(65 + i)}+${this.name}`, readTtf(f), this.bold));
    return this.fonts;
  }
  /** The line's height above and below the baseline, in ems. */
  get ascent(): number { const t = this.all()[0]!.ttf; return t.ascent / t.unitsPerEm; }
  get descent(): number { const t = this.all()[0]!.ttf; return t.descent / t.unitsPerEm; }
  /** A text in pieces, each in the font that has its characters (a character none has goes to the first, as a question mark). */
  pieces(text: string): { font: PdfFont; hex: string; width: number }[] {
    const fonts = this.all(), out: { font: PdfFont; text: string }[] = [];
    for (const ch of text) {
      const cp = ch.codePointAt(0)!;
      const font = fonts.find((f) => f.ttf.glyph(cp)) ?? fonts[0]!;
      const last = out[out.length - 1];
      if (last && last.font === font) last.text += ch; else out.push({ font, text: ch });
    }
    return out.map((p) => ({ font: p.font, ...p.font.encode(p.text) }));
  }
}
interface Faces { sans: Face; sansBold: Face; serif: Face; serifBold: Face }

class PageWriter {
  readonly ops: string[] = [];
  /** What the graphics state holds now, operator by operator (one is written only when it changes). */
  private fill = '';
  private stroke = '';
  private width = '';
  private cap = '';
  private join = '';
  private state = '';
  constructor(private readonly doc: PdfDoc, private readonly faces: Faces) {}

  private paint(m: Mat, segs: Seg[], a: Record<string, string>, opacity: number, blend: string, defaults: { fill: Rgb | null; stroke: Rgb | null }): void {
    const fill = colour(a.fill, defaults.fill), stroke = colour(a.stroke, defaults.stroke);
    if ((!fill && !stroke) || !segs.length) return;
    const own = n(a.opacity, 1) * opacity;
    this.alpha(own * n(a['fill-opacity'], 1), own * n(a['stroke-opacity'], 1), blend);
    if (fill) this.set('fill', `${fill.map(num).join(' ')} rg`);
    if (stroke) {
      this.set('stroke', `${stroke.map(num).join(' ')} RG`);
      this.set('width', `${num(n(a['stroke-width'], 1) * scaleOf(m))} w`);
      this.set('cap', `${a['stroke-linecap'] === 'round' ? 1 : a['stroke-linecap'] === 'square' ? 2 : 0} J`);
      this.set('join', `${a['stroke-linejoin'] === 'round' ? 1 : a['stroke-linejoin'] === 'bevel' ? 2 : 0} j`);
    }
    const out: string[] = [];
    for (const s of segs) {
      if (s[0] === 'Z') out.push('h');
      else if (s[0] === 'C') out.push(`${at(m, s[1], s[2]).map(num).join(' ')} ${at(m, s[3], s[4]).map(num).join(' ')} ${at(m, s[5], s[6]).map(num).join(' ')} c`);
      else out.push(`${at(m, s[1], s[2]).map(num).join(' ')} ${s[0] === 'M' ? 'm' : 'l'}`);
    }
    const even = a['fill-rule'] === 'evenodd';
    out.push(fill && stroke ? (even ? 'B*' : 'B') : fill ? (even ? 'f*' : 'f') : 'S');
    this.ops.push(out.join(' '));
  }
  private set(what: 'fill' | 'stroke' | 'width' | 'cap' | 'join', op: string): void {
    if (this[what] === op) return;
    this[what] = op;
    this.ops.push(op);
  }
  private alpha(fill: number, stroke: number, blend: string): void {
    const name = this.doc.alpha(Math.max(0, Math.min(1, fill)), Math.max(0, Math.min(1, stroke)), blend);
    if (name === this.state || (!this.state && fill >= 1 && stroke >= 1 && !blend)) return;
    this.state = name;
    this.ops.push(`/${name} gs`);
  }

  private text(m: Mat, node: Node, opacity: number): void {
    const a = node.attrs, style = a.style ?? '';
    const prop = (k: string) => new RegExp(`(?:^|;)\\s*${k}\\s*:\\s*([^;]+)`).exec(style)?.[1]?.trim() ?? '';
    const size = n(prop('font-size'), 12);
    const fill = colour(a.fill, [0, 0, 0]);
    if (!fill || size <= 0) return;
    const family = prop('font-family').split(',')[0]!.replace(/['"]/g, '').trim();
    const serif = /times|serif|georgia|garamond|cambria|palatino|bookman|century|roman|tinos/i.test(family) && !/sans/i.test(family);
    const bold = /^(bold|[6-9]00)$/.test(prop('font-weight')), italic = /italic|oblique/.test(prop('font-style'));
    const face = serif ? (bold ? this.faces.serifBold : this.faces.serif) : bold ? this.faces.sansBold : this.faces.sans;
    // The runs, in their order: plain, or under an overline
    const runs: { text: string; over: boolean }[] = [];
    for (const k of node.kids) {
      if (typeof k === 'string') runs.push({ text: k, over: false });
      else if (k.name === 'tspan') runs.push({ text: k.kids.filter((x): x is string => typeof x === 'string').join(''), over: /overline/.test(k.attrs['text-decoration'] ?? '') });
    }
    const shown = runs.map((r) => ({ over: r.over, pieces: face.pieces(r.text) }));
    const total = shown.reduce((s, r) => s + r.pieces.reduce((w, p) => w + p.width, 0), 0) * size;
    if (!total) return;
    const anchor = a['text-anchor'];
    let x = n(a.x) - (anchor === 'middle' ? total / 2 : anchor === 'end' ? total : 0);
    // How far under the point the baseline lies (the browser's rule for each baseline)
    const base = a['dominant-baseline'] ?? 'alphabetic';
    const up = face.ascent * size, down = face.descent * size;
    const drop = base === 'central' ? (up + down) / 2 : base === 'hanging' ? up * 0.8 : base === 'text-before-edge' ? up : base === 'text-after-edge' ? down : base === 'middle' ? size * 0.26 : 0;
    const y = n(a.y) + drop;
    const local = mul(m, transformOf(a.transform) ?? [1, 0, 0, 1, 0, 0]);
    this.alpha(n(a.opacity, 1) * opacity, 1, '');
    this.set('fill', `${fill.map(num).join(' ')} rg`);
    for (const r of shown) {
      const from = x;
      for (const p of r.pieces) {
        // Text space: an em square, y up; slanted for an italic
        const tm = mul(local, mul([1, 0, 0, 1, x, y], [size, 0, italic ? size * 0.2126 : 0, -size, 0, 0]));
        this.ops.push(`BT /${p.font.resource} 1 Tf ${tm.map((v) => v.toFixed(5).replace(/\.?0+$/, '') || '0').join(' ')} Tm <${p.hex}> Tj ET`);
        x += p.width * size;
      }
      if (r.over && x > from) {
        const bar = y - up * 0.98, [x0, y0] = at(local, from, bar), [x1, y1] = at(local, x, bar);
        this.set('stroke', `${fill.map(num).join(' ')} RG`);
        this.set('width', `${num(size * 0.06 * scaleOf(local))} w`);
        this.set('cap', '0 J');
        this.ops.push(`${num(x0)} ${num(y0)} m ${num(x1)} ${num(y1)} l S`);
      }
    }
  }

  private async image(m: Mat, node: Node, opacity: number): Promise<void> {
    const a = node.attrs, href = a.href ?? a['xlink:href'] ?? '';
    const data = /^data:image\/(png|jpe?g|bmp|gif|webp|x-icon|svg\+xml);base64,(.*)$/is.exec(href);
    if (!data) return;
    let img: PdfImage | null = null;
    const type = data[1]!.toLowerCase();
    try { const bytes = bytesOfBase64(data[2]!); img = type === 'png' ? readPng(bytes) : type === 'bmp' ? readBmp(bytes) : /jp/.test(type) ? readJpeg(bytes) : null; } catch { img = null; }
    img ??= await readByBrowser(href);
    const w = n(a.width), h = n(a.height), x = n(a.x), y = n(a.y), at = mul(m, transformOf(a.transform) ?? [1, 0, 0, 1, 0, 0]);
    this.alpha(n(a.opacity, 1) * opacity, 1, '');
    if (!img) {
      // (a kind of picture that can't be read here: its frame, crossed)
      const p = (px: number, py: number) => `${num(at[0] * px + at[2] * py + at[4])} ${num(at[1] * px + at[3] * py + at[5])}`;
      this.ops.push(`q 0.5 w 0.5 G ${p(x, y)} m ${p(x + w, y)} l ${p(x + w, y + h)} l ${p(x, y + h)} l h ${p(x, y)} m ${p(x + w, y + h)} l ${p(x + w, y)} m ${p(x, y + h)} l S Q`);
      return;
    }
    const name = await this.doc.image(img);
    // The picture's unit square (its foot at the bottom) onto its box, whose top is at y
    const k = mul(at, [w, 0, 0, -h, x, y + h]);
    this.ops.push(`q ${k.map((v) => v.toFixed(5).replace(/\.?0+$/, '') || '0').join(' ')} cm /${name} Do Q`);
  }

  async draw(node: Node, m: Mat, opacity: number, blend: string): Promise<void> {
    const a = node.attrs;
    const own = a.transform && node.name !== 'text' && node.name !== 'image' ? mul(m, transformOf(a.transform)!) : m;
    switch (node.name) {
      case 'g': case 'svg': {
        const o = opacity * (node.name === 'g' ? n(a.opacity, 1) : 1), b = /mix-blend-mode\s*:\s*darken/.test(a.style ?? '') ? 'Darken' : blend;
        for (const k of node.kids) if (typeof k !== 'string') await this.draw(k, own, o, b);
        break;
      }
      case 'line': this.paint(own, [['M', n(a.x1), n(a.y1)], ['L', n(a.x2), n(a.y2)]], a, opacity, blend, { fill: null, stroke: null }); break;
      case 'polyline': case 'polygon': {
        const p = numbers(a.points), segs: Seg[] = [];
        for (let i = 0; i + 1 < p.length; i += 2) segs.push([i ? 'L' : 'M', p[i]!, p[i + 1]!]);
        if (node.name === 'polygon') segs.push(['Z']);
        this.paint(own, segs, a, opacity, blend, { fill: [0, 0, 0], stroke: null });
        break;
      }
      case 'circle': this.paint(own, circleSegs(n(a.cx), n(a.cy), n(a.r)), a, opacity, blend, { fill: [0, 0, 0], stroke: null }); break;
      case 'rect': this.paint(own, rectSegs(n(a.x), n(a.y), n(a.width), n(a.height), n(a.rx)), a, opacity, blend, { fill: [0, 0, 0], stroke: null }); break;
      case 'path': this.paint(own, pathSegs(a.d ?? ''), a, opacity, blend, { fill: [0, 0, 0], stroke: null }); break;
      case 'text': this.text(m, node, opacity); break;
      case 'image': await this.image(m, node, opacity); break;
      default: break;
    }
  }
}

/** The pages as one PDF file. */
export async function svgPdf(pages: PdfPage[], fonts: PdfFonts, info: { title: string; producer: string; when?: Date }): Promise<Uint8Array> {
  const doc = new PdfDoc();
  const faces: Faces = { sans: new Face(doc, 'Arimo-Regular', fonts.sans, false), sansBold: new Face(doc, 'Arimo-Bold', fonts.sansBold, true), serif: new Face(doc, 'Tinos-Regular', fonts.serif, false), serifBold: new Face(doc, 'Tinos-Bold', fonts.serifBold, true) };
  for (const p of pages) {
    const root = scan(p.svg).kids.find((k): k is Node => typeof k !== 'string' && k.name === 'svg');
    const w = new PageWriter(doc, faces);
    const H = p.height * PT;
    if (root) {
      const vb = numbers(root.attrs.viewBox);
      const [vx, vy, vw, vh] = vb.length === 4 && vb[2]! > 0 && vb[3]! > 0 ? vb as [number, number, number, number] : [0, 0, p.art.w, p.art.h];
      // The view box into the art's box, whole and centred; the page's y runs up
      const s = Math.min(p.art.w / vw, p.art.h / vh);
      const x0 = p.art.x + (p.art.w - vw * s) / 2 - vx * s, y0 = p.art.y + (p.art.h - vh * s) / 2 - vy * s;
      const m: Mat = [s * PT, 0, 0, -s * PT, x0 * PT, H - y0 * PT];
      // (half a millimetre over the box, so that a line drawn along its edge keeps its whole width)
      const c = p.clip ?? p.art, over = 0.5;
      w.ops.push(`q ${num((c.x - over) * PT)} ${num(H - (c.y + c.h + over) * PT)} ${num((c.w + 2 * over) * PT)} ${num((c.h + 2 * over) * PT)} re W n`);
      await w.draw(root, m, 1, '');
      w.ops.push('Q');
    }
    await doc.page(p.width * PT, H, w.ops.join('\n'), p.name);
  }
  return doc.finish({ title: info.title, producer: info.producer, when: info.when ?? new Date() });
}
