import { afterEach, describe, expect, it } from 'vitest';
import { readPcbDoc } from '../src/formats/altium/pcbdoc';
import { demoPcbDoc } from '../src/formats/synthetic/demo';
import { paintSide } from '../src/render/gl3d/boardTexture';
import { L } from '../src/model/layers';
import type { PcbText } from '../src/model/pcb';
import { textShape } from '../src/model/textShapes';

/** A canvas that records the shapes filled on it: the points of each path. */
function recorder() {
  const fills: { x: number; y: number }[][] = []; let path: { x: number; y: number }[] = [];
  const ctx: Record<string, unknown> = { font: '10px sans-serif', fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, globalAlpha: 1, globalCompositeOperation: 'source-over', lineCap: 'butt', lineJoin: 'miter',
    beginPath: () => { path = []; }, moveTo: (x: number, y: number) => path.push({ x, y }), lineTo: (x: number, y: number) => path.push({ x, y }), fill: () => fills.push(path) };
  for (const k of ['setTransform', 'save', 'restore', 'translate', 'rotate', 'scale', 'arc', 'rect', 'roundRect', 'closePath', 'stroke', 'fillRect', 'clip']) ctx[k] = () => {};
  return { ctx, fills };
}

const g = globalThis as { OffscreenCanvas?: unknown };
const had = g.OffscreenCanvas;
afterEach(() => { g.OffscreenCanvas = had; });

describe('3D Layout Mode: silkscreen text', () => {
  it('TrueType overlay text is drawn by the outlines it is plotted with (26.262), not in the browser\'s font', () => {
    const doc = readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc');
    const base = doc.prims.find((p): p is PcbText => p.kind === 'text')!;
    const t: PcbText = { ...base, layer: L.TOP_OVERLAY, text: 'Rev B overlay', fontType: 1, fontName: 'Arial', height: 600000, hidden: false, barcode: undefined };
    doc.prims.push(t);
    const rec = recorder();
    g.OffscreenCanvas = class { width: number; height: number; constructor(w: number, h: number) { this.width = w; this.height = h; } getContext() { return rec.ctx; } };
    const outline = doc.board.outline;
    const xs = outline.map((v) => v.x), ys = outline.map((v) => v.y);
    paintSide(doc, 'top', outline, { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) });
    const letters = textShape(t, doc)!.pieces; expect(letters.length).toBe(11);
    for (const q of letters) expect(rec.fills.some((f) => f.length === q.outline.length + q.holes.reduce((n, h) => n + h.length, 0) && f[0]!.x === q.outline[0]!.x && f[0]!.y === q.outline[0]!.y)).toBe(true);
  });
});
