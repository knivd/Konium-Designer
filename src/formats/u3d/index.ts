/**
 * A board as a 3D PDF: its scene (formats/scene3d) written as U3D (write.ts, scene.ts) and set
 * on a PDF page as a 3D annotation (formats/pdf/pdf3d.ts), opening on the board seen at an
 * angle from the front left above, with a picture of the same for the readers that play no 3D,
 * and with the board's six sides as further views for the reader's list.
 * The model's two faces carry their pictures where the caller has painted them (a browser does).
 */
import type { PcbDocument } from '../../model/pcb';
import { boardScene, sceneBounds, type Scene3D, type SceneOptions } from '../scene3d/scene';
import { viewOf, writePdf3d, type V3 } from '../pdf/pdf3d';
import type { PdfImage } from '../pdf/pdfDoc';
import { sceneToU3d, type U3dPictures } from './scene';
import { writeU3d } from './write';

/** The direction back from the board to where the first view's camera stands (the board's frame, Z up): from the front left, above. */
export const PDF3D_FROM: V3 = [-0.41, -0.709, 0.574];
/**
 * The views the reader lists, named as the picture of the board names its sides, each with the
 * direction back from the board to its camera. The first is the one the model opens in. Seen
 * from above, +Y is up in the picture; seen from below likewise, so the underside reads as it
 * does in the hand, turned over left to right.
 */
export const PDF3D_VIEWS: { name: string; back: V3 }[] = [
  { name: 'Isometric', back: PDF3D_FROM }, { name: 'Top', back: [0, 0, 1] }, { name: 'Bottom', back: [0, 0, -1] },
  { name: 'Front', back: [0, -1, 0] }, { name: 'Back', back: [0, 1, 0] }, { name: 'Left', back: [-1, 0, 0] }, { name: 'Right', back: [1, 0, 0] },
];
/** The share of width to height of the model's frame on the page (A4 on its side, less the margins). */
export const PDF3D_ASPECT = (841.89 - 56) / (595.28 - 56);

export interface Pdf3dFileOptions extends SceneOptions { /** The picture shown until the model is played. */ poster?: PdfImage; /** The faces' pictures, as JPEGs, for the model. */ pictures?: U3dPictures; when?: Date; background?: V3 }

export async function pdf3dFile(doc: PcbDocument, o: Pdf3dFileOptions = {}): Promise<{ name: string; bytes: Uint8Array; u3d: Uint8Array; scene: Scene3D }> {
  // (the scene's own pictures are pixels for the other formats: the model takes its faces' pictures as JPEGs)
  const scene = await boardScene(doc, { ...o, textures: undefined });
  const u3d = writeU3d(sceneToU3d(scene, o.pictures));
  const b = sceneBounds(scene);
  const views = PDF3D_VIEWS.map((v) => ({ name: v.name, view: viewOf(b.min, b.max, v.back, [0, 0, 1], 30, PDF3D_ASPECT) }));
  const bytes = await writePdf3d({ title: scene.name, u3d, view: views[0]!.view, viewName: views[0]!.name, views: views.slice(1), poster: o.poster, background: o.background, when: o.when });
  return { name: `${scene.name} 3D.pdf`, bytes, u3d, scene };
}

export { writeU3d, type U3dScene, type U3dMesh, type U3dNode, type U3dMaterial, type U3dShader, type U3dTexture } from './write';
export { sceneToU3d, type U3dPicture, type U3dPictures } from './scene';
