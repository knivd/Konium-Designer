/** A PDF opened for reading its pages' ink, its bookmarks and what it says made it (pdf.js; see src/ai/datasheet.ts for how it travels). */
import { pdfjs } from '../ai/datasheet';
import { InsideData } from './cmaps';
import type { Vec2 } from '../core/geom';
import { readInk, type Ink } from './ink';
import type { Picture } from './trace';

export interface Bookmark { title: string; level: number }
export interface DrawnPdf {
  pageCount: number; maker: string; bookmarks: Bookmark[];
  ink(page: number): Promise<Ink>;
  /** A page drawn on a canvas, `scale` pixels a point, from the point (x, y) of its left upper corner on (in a browser). */
  draw(page: number, canvas: HTMLCanvasElement, scale: number, x?: number, y?: number): Promise<void>;
  /** A page's size in points, turned the way it is read. */
  size(page: number): Promise<{ width: number; height: number }>;
  /** What the pictures on a page show together, as fine as they are, or null when it has none. */
  picture(page: number): Promise<Picture | null>;
  close(): void;
}

/** A picture as pdf.js hands it over: rows of bits (1 is white), of red, green and blue, or of those with how solid they are. */
interface Raw { width: number; height: number; kind?: number; data?: Uint8Array | Uint8ClampedArray; part?: { x: number; y: number; w: number; h: number } }
/** Limits against a file made to choke the reader. */
const MOST = 60e6;
/** Pictures lying on a page, painted one over the other on white. */
export function painted(width: number, height: number, list: { raw: Raw; at: [Vec2, Vec2, Vec2]; colour: number; mask: boolean }[]): Picture | null {
  const area = (p: [Vec2, Vec2, Vec2]) => Math.abs((p[1].x - p[0].x) * (p[2].y - p[0].y) - (p[1].y - p[0].y) * (p[2].x - p[0].x)), sized = list.map((e) => { const w = e.raw.part?.w ?? e.raw.width, u = Math.hypot(e.at[1].x - e.at[0].x, e.at[1].y - e.at[0].y); return { fine: w / Math.max(1e-6, u), area: area(e.at) }; }).filter((e) => e.area > 0 && Number.isFinite(e.fine)); if (!sized.length) return null;
  // As fine as the pictures that cover most of it are
  sized.sort((a, b) => b.fine - a.fine); const all = sized.reduce((s, e) => s + e.area, 0); let c = 0, k = sized.at(-1)!.fine; for (const e of sized) { c += e.area; if (c > 0.3 * all) { k = e.fine; break; } } k = Math.min(k, Math.sqrt(MOST / 3 / Math.max(1, width * height))); if (k * width < 60 || k * height < 60) return null;
  const W = Math.round(width * k), H = Math.round(height * k), out = new Uint8Array(W * H * 3).fill(255);
  for (const { raw, at, colour, mask } of list) {
    const d = raw.data, { width: w, height: h } = raw; if (!d || !(w > 0) || !(h > 0)) continue; const line = (w + 7) >> 3, kind = mask ? 0 : raw.kind ?? (d.length >= w * h * 4 ? 3 : d.length >= w * h * 3 ? 2 : 1), P = raw.part ?? { x: 0, y: 0, w, h }, [o, x, y] = at.map((v) => ({ x: v.x * k, y: H - v.y * k })) as [Vec2, Vec2, Vec2], a = x.x - o.x, b = y.x - o.x, e = x.y - o.y, f = y.y - o.y, det = a * f - b * e; if (Math.abs(det) < 1e-9 || (kind < 2 ? d.length < line * h : d.length < w * h * (kind === 2 ? 3 : 4))) continue;
    const xs = [o.x, x.x, y.x, x.x + b], ys = [o.y, x.y, y.y, x.y + f], x0 = Math.max(0, Math.floor(Math.min(...xs))), x1 = Math.min(W, Math.ceil(Math.max(...xs))), y0 = Math.max(0, Math.floor(Math.min(...ys))), y1 = Math.min(H, Math.ceil(Math.max(...ys))), ink = [(colour >> 16) & 255, (colour >> 8) & 255, colour & 255];
    // (several of its pixels to one of the page's: their mean)
    const many = Math.max(1, Math.min(4, Math.round(Math.sqrt(P.w * P.h / Math.max(1, Math.abs(det))))));
    for (let py = y0; py < y1; py++) for (let px = x0; px < x1; px++) { let r = 0, g = 0, l = 0, n = 0, solid = 0;
      for (let j = 0; j < many; j++) for (let i = 0; i < many; i++) { const u0 = px + (i + 0.5) / many - o.x, v0 = py + (j + 0.5) / many - o.y, u = (u0 * f - v0 * b) / det, v = 1 - (v0 * a - u0 * e) / det; if (u < 0 || v < 0 || u >= 1 || v >= 1) continue; const sx = Math.min(w - 1, P.x + Math.floor(u * P.w)), sy = Math.min(h - 1, P.y + Math.floor(v * P.h)); n++;
        if (kind === 0) { if (!((d[sy * line + (sx >> 3)]! >> (7 - (sx & 7))) & 1)) { r += ink[0]!; g += ink[1]!; l += ink[2]!; solid++; } } else if (kind === 1) { const c1 = (d[sy * line + (sx >> 3)]! >> (7 - (sx & 7))) & 1 ? 255 : 0; r += c1; g += c1; l += c1; solid++; } else { const q = (sy * w + sx) * (kind === 2 ? 3 : 4), s = kind === 2 ? 1 : d[q + 3]! / 255; r += d[q]! * s; g += d[q + 1]! * s; l += d[q + 2]! * s; solid += s; } }
      if (!n || !solid) continue; const q = (py * W + px) * 3, m = many * many, was = 1 - solid / m; out[q] = Math.min(255, r / m + out[q]! * was); out[q + 1] = Math.min(255, g / m + out[q + 1]! * was); out[q + 2] = Math.min(255, l / m + out[q + 2]! * was); }
  }
  return { width: W, height: H, data: out, step: 3 };
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export async function openDrawnPdf(bytes: Uint8Array, name: string): Promise<DrawnPdf> {
  const m = await pdfjs(); let doc: any, task: any;
  try { task = m.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, verbosity: 0, fontExtraProperties: true, isOffscreenCanvasSupported: false, useWorkerFetch: false, cMapPacked: true, BinaryDataFactory: InsideData }); doc = await task.promise; } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    throw new Error(/password/i.test(msg) ? `${name} is protected by a password` : `${name} isn't a PDF Konium Designer can read (${msg.slice(0, 120)})`);
  }
  let maker = ''; const bookmarks: Bookmark[] = [];
  try { const i = (await doc.getMetadata())?.info; maker = [i?.Creator, i?.Producer].filter((x) => typeof x === 'string' && x).join(' / '); } catch { /* none */ }
  try { const walk = (l: any[], level: number) => { for (const x of l ?? []) { if (bookmarks.length < 200_000) bookmarks.push({ title: String(x.title ?? ''), level }); if (level < 12) walk(x.items, level + 1); } }; walk(await doc.getOutline(), 1); } catch { /* none */ }
  return {
    pageCount: doc.numPages, maker, bookmarks,
    async ink(n) {
      const page = await doc.getPage(n), v = page.getViewport({ scale: 1 }), ol = await page.getOperatorList();
      // (the viewport's transform goes to pixels with y downwards)
      const t = v.transform, start: [number, number, number, number, number, number] = [t[0], -t[1], t[2], -t[3], t[4], v.height - t[5]];
      return readInk(ol.fnArray, ol.argsArray, m.OPS, start, v.width, v.height, (id) => { try { return page.commonObjs.has(id) ? page.commonObjs.get(id) : null; } catch { return null; } });
    },
    async picture(n) {
      const page = await doc.getPage(n), v = page.getViewport({ scale: 1 }), ol = await page.getOperatorList(), t = v.transform, found: { what: unknown; at: [Vec2, Vec2, Vec2]; colour: number; mask: boolean }[] = [];
      readInk(ol.fnArray, ol.argsArray, m.OPS, [t[0], -t[1], t[2], -t[3], t[4], v.height - t[5]], v.width, v.height, () => null, (what, at, colour, mask) => { if (found.length < 20_000) found.push({ what, at, colour, mask }); });
      const get = (id: string): Promise<Raw | null> => new Promise((done) => { const from = id.startsWith('g_') ? page.commonObjs : page.objs; let over = false; const end = (r: Raw | null) => { if (!over) { over = true; done(r); } }; setTimeout(() => end(null), 20_000); try { from.get(id, end); } catch { end(null); } });
      const known = new Map<string, Promise<Raw | null>>(), list: Parameters<typeof painted>[2] = []; for (const f of found) { let raw = f.what as Raw | string | null; const id = typeof raw === 'string' ? raw : typeof raw?.data === 'string' ? String(raw.data) : null; if (id) { let p = known.get(id); if (!p) known.set(id, p = get(id)); const got = await p; raw = got && typeof raw === 'object' && raw ? { ...raw, ...got } : got; } if (raw && typeof raw === 'object') list.push({ raw, at: f.at, colour: f.colour, mask: f.mask }); }
      return painted(v.width, v.height, list);
    },
    async draw(n, canvas, scale, x = 0, y = 0) {
      const page = await doc.getPage(n), ctx = canvas.getContext('2d')!; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, canvas, viewport: page.getViewport({ scale, offsetX: -x * scale, offsetY: -y * scale }) }).promise;
    },
    async size(n) { const v = (await doc.getPage(n)).getViewport({ scale: 1 }); return { width: v.width, height: v.height }; },
    close() { void task.destroy(); },
  };
}
