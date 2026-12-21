/**
 * The board's two faces painted as 3D Layout Mode shows them (boardTexture.ts, in the 3D view
 * configuration's colours), as pixels for a file that is exported, with the colours the rest
 * of the board has there. A browser's canvas does the painting, so this is not for the command
 * line, where a board goes out in plain colours.
 */
import { rgbToHex, settings } from '../../core/settings';
import { hexRgb, sideLook } from '../../core/view3d';
import { L, layerColour } from '../../model/layers';
import type { PcbDocument } from '../../model/pcb';
import type { RGBA } from './boardModel';
import { paintSide } from './boardTexture';
import type { SceneOptions, SceneTexture } from '../../formats/scene3d/scene';

const rgba = (hex: string): RGBA => { const [r, g, b] = hexRgb(hex); return [r / 255, g / 255, b / 255, 1]; };
/** The power of two at or above a size, up to a limit: the sizes every reader of textures takes. */
export const powerOfTwo = (n: number, max: number): number => { let p = 1; while (p < n && p < max) p *= 2; return Math.min(p, max); };

/** The colours an exported board has where no picture says: its edge, its plating, each face. */
export function exportColours(): NonNullable<SceneOptions['colours']> {
  const v = settings.pcb3d;
  const lh = (l: number) => rgbToHex(layerColour(l));
  const hex = (side: 'top' | 'bottom') => (side === 'top'
    ? { copper: lh(L.TOP), mask: lh(L.TOP_SOLDER), silk: lh(L.TOP_OVERLAY), board: settings.pcbBoardColour }
    : { copper: lh(L.BOTTOM), mask: lh(L.BOTTOM_SOLDER), silk: lh(L.BOTTOM_OVERLAY), board: settings.pcbBoardColour });
  return {
    core: rgba(v.colouring === 'layers' ? settings.pcbBoardColour : v.core),
    copper: rgba(v.colouring === 'layers' ? lh(L.MULTI) : v.copper),
    top: rgba(sideLook(v, 'top', hex('top')).laminate), bottom: rgba(sideLook(v, 'bottom', hex('bottom')).laminate),
  };
}

/**
 * Both faces' pictures, the longer side `maxPx` pixels at most; none for a board without a shape.
 * Stretched to sides that are powers of two unless told not to (glTF's readers want them; in a
 * VRML file, where a picture is text, the fewer pixels the better).
 */
export function paintedFaces(doc: PcbDocument, maxPx = 2048, powersOfTwo = true): { top?: SceneTexture; bottom?: SceneTexture } {
  const outline = doc.board.outline;
  // (no canvas to paint on from the command line: the board goes out in its plain colours)
  if (outline.length < 3 || (typeof OffscreenCanvas === 'undefined' && typeof document === 'undefined')) return {};
  const rect = { minX: Math.min(...outline.map((p) => p.x)), minY: Math.min(...outline.map((p) => p.y)), maxX: Math.max(...outline.map((p) => p.x)), maxY: Math.max(...outline.map((p) => p.y)) };
  const v = settings.pcb3d;
  const lh = (l: number) => rgbToHex(layerColour(l));
  const out: { top?: SceneTexture; bottom?: SceneTexture } = {};
  for (const side of ['top', 'bottom'] as const) {
    const hex = side === 'top'
      ? { copper: lh(L.TOP), mask: lh(L.TOP_SOLDER), silk: lh(L.TOP_OVERLAY), board: settings.pcbBoardColour }
      : { copper: lh(L.BOTTOM), mask: lh(L.BOTTOM_SOLDER), silk: lh(L.BOTTOM_OVERLAY), board: settings.pcbBoardColour };
    const painted = paintSide(doc, side, outline, rect, maxPx, sideLook(v, side, hex), 1);
    // Stretched to powers of two (the texture coordinates are shares of the picture, so nothing moves)
    const w = powersOfTwo ? powerOfTwo(painted.width, maxPx) : painted.width, h = powersOfTwo ? powerOfTwo(painted.height, maxPx) : painted.height;
    const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
    const ctx = c.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!ctx) continue;
    ctx.drawImage(painted as CanvasImageSource, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    out[side] = { width: w, height: h, rgba: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) };
  }
  return out;
}

/**
 * Both faces' pictures as JPEG files, for a model that carries its pictures so (U3D in a 3D
 * PDF). A JPEG has no see-through pixels, so each picture is laid on its face's plain colour.
 * The browser encodes them; none where there is no canvas.
 */
export async function jpegFaces(doc: PcbDocument, maxPx = 2048, quality = 0.92): Promise<{ top?: { width: number; height: number; jpeg: Uint8Array }; bottom?: { width: number; height: number; jpeg: Uint8Array } }> {
  const faces = paintedFaces(doc, maxPx, true), colours = exportColours();
  const out: { top?: { width: number; height: number; jpeg: Uint8Array }; bottom?: { width: number; height: number; jpeg: Uint8Array } } = {};
  for (const side of ['top', 'bottom'] as const) {
    const face = faces[side];
    if (!face) continue;
    const make = (): OffscreenCanvas | HTMLCanvasElement => (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(face.width, face.height) : Object.assign(document.createElement('canvas'), { width: face.width, height: face.height }));
    const picture = make(), under = make();
    const pc = picture.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null, uc = under.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!pc || !uc) continue;
    pc.putImageData(new ImageData(new Uint8ClampedArray(face.rgba), face.width, face.height), 0, 0);
    const c = colours[side] ?? [0, 0.3, 0.1, 1];
    uc.fillStyle = `rgb(${Math.round(c[0] * 255)}, ${Math.round(c[1] * 255)}, ${Math.round(c[2] * 255)})`;
    uc.fillRect(0, 0, face.width, face.height);
    uc.drawImage(picture as CanvasImageSource, 0, 0);
    const blob = 'convertToBlob' in under
      ? await under.convertToBlob({ type: 'image/jpeg', quality })
      : await new Promise<Blob | null>((done) => (under as HTMLCanvasElement).toBlob(done, 'image/jpeg', quality));
    if (!blob) continue;
    out[side] = { width: face.width, height: face.height, jpeg: new Uint8Array(await blob.arrayBuffer()) };
  }
  return out;
}
