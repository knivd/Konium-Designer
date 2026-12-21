/**
 * A PDF with a 3D model on its page (a 3D annotation holding a U3D stream, PDF 1.6 and later):
 * opened in a reader that plays 3D (Adobe Acrobat Reader does, once 3D content is allowed), the
 * model is turned, zoomed and taken apart by its parts in the page; any other reader shows the
 * annotation's picture, the poster.
 *
 * - The model can have more views than the one it opens in: the reader lists them by name
 *   (the Views list of its 3D toolbar) and moves the camera to the one picked.
 * - The view the model opens in is a camera in the model's world: where it stands, how it is
 *   turned (the camera-to-world matrix) and how far it is from the middle it orbits. A PDF's
 *   camera looks along its own +z with +y up (ISO 32000-1, 13.6.5), and the model's world is
 *   right-handed, so the camera's x is to its left: the matrix is the camera's left, its up, the
 *   way it looks, and where it stands, as the TeX back-ends that place 3D in PDFs write it.
 *   (Read the other way round, with the third axis back towards the camera, the model opens
 *   behind the camera and the frame is empty.)
 * - The poster is what the page shows until the model is played, and all that a reader without
 *   3D shows: a picture of the same board from the same side.
 */
import { PdfDoc, num, type PdfImage } from './pdfDoc';

export type V3 = [number, number, number];
export interface Pdf3dView {
  /** What the camera looks at and orbits, in the model's world. */
  target: V3;
  /** The direction from the target back to the camera. */
  back: V3;
  /** The world's up. */
  up: V3;
  distance: number;
  /** The camera's field of view, degrees. */
  fov: number;
}
export interface Pdf3dOptions {
  title: string;
  u3d: Uint8Array;
  /** The view the model opens in, and its name in the reader's list of views. */
  view: Pdf3dView;
  viewName?: string;
  /** More views for the reader's list, after the first. */
  views?: { name: string; view: Pdf3dView }[];
  /** The page, in points (1/72 inch), and the margin round the model's frame. */
  page?: { width: number; height: number; margin: number };
  /** The picture shown until the model is played (RGB, rows from the top). */
  poster?: PdfImage;
  /** The colour behind the model (0 … 1 each). */
  background?: V3;
  producer?: string;
  when?: Date;
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/**
 * The camera-to-world matrix of a view: the camera's left, its up (the world's up, less what of
 * it lies along the line of sight) and the way it looks, then where it stands.
 */
export function cameraToWorld(v: Pdf3dView): number[] {
  const back = unit(v.back), looks: V3 = [-back[0], -back[1], -back[2]];
  let left = cross(v.up, looks);
  // (looking straight along the world's up: +y is up in the picture, or +x where y is the line of sight)
  if (Math.hypot(...left) < 1e-6) left = cross(Math.abs(looks[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], looks);
  left = unit(left);
  const up = cross(looks, left);
  const at: V3 = [v.target[0] + back[0] * v.distance, v.target[1] + back[1] * v.distance, v.target[2] + back[2] * v.distance];
  return [...left, ...up, ...looks, ...at];
}
/**
 * A view from a direction that has the whole of a box in it: the box's middle and how far the
 * camera stands. Without `aspect` the camera stands back far enough for the ball round the box,
 * whichever way it is turned. With the frame's width over its height it stands as near as keeps
 * the box's eight corners inside the frame from this direction, with a little room round them
 * (the field of view is across the frame's smaller side).
 */
export function viewOf(min: V3, max: V3, back: V3, up: V3, fov = 30, aspect = 0): Pdf3dView {
  const target: V3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const radius = Math.hypot(...sub(max, min)) / 2 || 1;
  const view: Pdf3dView = { target, back: unit(back), up, distance: (radius / Math.sin((fov * Math.PI) / 360)) * 1.05, fov };
  if (!(aspect > 0)) return view;
  const m = cameraToWorld(view), left: V3 = [m[0]!, m[1]!, m[2]!], top: V3 = [m[3]!, m[4]!, m[5]!], looks: V3 = [m[6]!, m[7]!, m[8]!];
  const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  // (half the frame's height and width at a distance of one, the field of view across the smaller of them)
  const t = Math.tan((fov * Math.PI) / 360), high = aspect >= 1 ? t : t / aspect, wide = high * aspect;
  let far = 0;
  for (let k = 0; k < 8; k++) {
    const c = sub([k & 1 ? max[0] : min[0], k & 2 ? max[1] : min[1], k & 4 ? max[2] : min[2]], target);
    // A corner so far to the side, so far up, and so much nearer or farther than the middle
    far = Math.max(far, Math.abs(dot(c, left)) / wide - dot(c, looks), Math.abs(dot(c, top)) / high - dot(c, looks));
  }
  return { ...view, distance: Math.max(far * 1.08, radius * 0.05) };
}
const n6 = (v: number): string => { const s = v.toFixed(6).replace(/\.?0+$/, ''); return s === '-0' || s === '' ? '0' : s; };
const pdfString = (s: string): string => `(${s.replace(/[\\()]/g, (c) => `\\${c}`).replace(/[^\x20-\x7e]/g, '?')})`;

export async function writePdf3d(o: Pdf3dOptions): Promise<Uint8Array> {
  const page = o.page ?? { width: 841.89, height: 595.28, margin: 28 };
  const bg = o.background ?? [0.91, 0.92, 0.935];
  const doc = new PdfDoc();
  const rect = [page.margin, page.margin, page.width - page.margin, page.height - page.margin];
  const w = rect[2]! - rect[0]!, h = rect[3]! - rect[1]!;

  // A view: its name (as the reader lists it), the camera, the background, the lighting, solid rendering
  const viewObject = (name: string, v: Pdf3dView): number => doc.add(`<< /Type /3DView /XN ${pdfString(name)} /IN ${pdfString(name)} /MS /M /C2W [${cameraToWorld(v).map(n6).join(' ')}] /CO ${n6(v.distance)}`
    + ` /P << /Subtype /P /FOV ${n6(v.fov)} /PS /Min >>`
    + ` /BG << /Type /3DBG /Subtype /SC /CS /DeviceRGB /C [${bg.map(n6).join(' ')}] >>`
    + ' /LS << /Type /3DLightingScheme /Subtype /CAD >> /RM << /Type /3DRenderMode /Subtype /Solid >> >>');
  const view = viewObject(o.viewName ?? 'Default', o.view);
  const others = (o.views ?? []).map((x) => viewObject(x.name, x.view));
  // The model, with its views in the order the reader lists them; it opens in the first
  const model = await doc.stream(`/Type /3D /Subtype /U3D /VA [${[view, ...others].map((n) => `${n} 0 R`).join(' ')}] /DV 0`, o.u3d);

  // The poster: the picture, or the background's colour, in a form the annotation shows
  let poster: number;
  if (o.poster?.rgb) {
    const image = await doc.stream(`/Type /XObject /Subtype /Image /Width ${o.poster.width} /Height ${o.poster.height} /BitsPerComponent 8 /ColorSpace /DeviceRGB`, o.poster.rgb);
    poster = await doc.stream(`/Type /XObject /Subtype /Form /BBox [0 0 ${num(w)} ${num(h)}] /Resources << /XObject << /Im ${image} 0 R >> >>`, new TextEncoder().encode(`q ${num(w)} 0 0 ${num(h)} 0 0 cm /Im Do Q`));
  } else {
    poster = await doc.stream(`/Type /XObject /Subtype /Form /BBox [0 0 ${num(w)} ${num(h)}]`, new TextEncoder().encode(`${bg.map(n6).join(' ')} rg 0 0 ${num(w)} ${num(h)} re f`));
  }
  const annot = doc.add(`<< /Type /Annot /Subtype /3D /Rect [${rect.map(num).join(' ')}] /F 4 /Contents ${pdfString(`3D model of ${o.title}: click to turn it`)}`
    + ` /3DD ${model} 0 R /3DV ${view} 0 R /3DA << /A /PO /D /XD /AIS /L /DIS /U /TB true /NP false >> /3DI true /AP << /N ${poster} 0 R >> >>`);
  // The page: the frame's edge drawn under the annotation
  await doc.page(page.width, page.height, `0.6 0.62 0.66 RG 0.5 w ${rect[0]! - 0.5} ${rect[1]! - 0.5} ${num(w + 1)} ${num(h + 1)} re S`, o.title, `/Annots [${annot} 0 R]`);
  return doc.finish({ title: o.title, producer: o.producer ?? 'Konium Designer', when: o.when ?? new Date() });
}
