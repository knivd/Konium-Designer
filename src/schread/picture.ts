/** A published drawing to read: a PDF, or a picture of one page (a scan, a photograph, a screenshot), both through the same door. */
import { openDrawnPdf, type DrawnPdf } from './pdf';
import type { Picture } from './trace';

export const PICTURES = /\.(png|jpe?g|webp|bmp|gif)$/i;
/** Turns a picture file's bytes into its pixels: the window does it for every kind that a browser knows, the command-line tool for PNG. */
export type Decoder = (bytes: Uint8Array, name: string) => Promise<Picture>;

/** What a browser can show, decoded by it. */
async function byWindow(bytes: Uint8Array, name: string): Promise<Picture> {
  if (typeof createImageBitmap !== 'function') throw new Error(`${name}: pictures of this kind can't be read here`);
  const b = await createImageBitmap(new Blob([bytes as BlobPart])).catch(() => { throw new Error(`${name} isn't a picture that can be read`); }), k = Math.min(1, Math.sqrt(40e6 / (b.width * b.height))), width = Math.round(b.width * k), height = Math.round(b.height * k);
  const c = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(width, height) : Object.assign(document.createElement('canvas'), { width, height }), g = c.getContext('2d') as CanvasRenderingContext2D; g.fillStyle = '#fff'; g.fillRect(0, 0, width, height); g.drawImage(b, 0, 0, width, height); b.close(); return { width, height, data: g.getImageData(0, 0, width, height).data, step: 4 };
}

/** Points to a pixel of a picture, which says nothing about its size: as a screen shows it. */
const POINT = 0.75;

export async function openDrawing(bytes: Uint8Array, name: string, decode: Decoder = byWindow): Promise<DrawnPdf> {
  // (a PDF may have some bytes before it begins)
  const pdf = new TextDecoder('latin1').decode(bytes.subarray(0, 1024)).includes('%PDF-'); if (pdf || !PICTURES.test(name)) return openDrawnPdf(bytes, name);
  const p = await decode(bytes, name), width = p.width * POINT, height = p.height * POINT; let shown: ImageBitmap | null = null;
  return {
    pageCount: 1, maker: '', bookmarks: [],
    async ink() { return { width, height, strokes: [], runs: [], pictures: 1, images: [] }; },
    async picture() { return p; },
    async draw(_, canvas, scale, x = 0, y = 0) { shown ??= await createImageBitmap(new Blob([bytes as BlobPart])); const g = canvas.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height); g.imageSmoothingQuality = 'high'; g.drawImage(shown, -x * scale, -y * scale, width * scale, height * scale); },
    async size() { return { width, height }; },
    close() { shown?.close(); shown = null; },
  };
}
