/**
 * A picture of a board to show: the board as 3D Layout Mode has it, drawn by the studio
 * renderer the enclosure's pictures use (ModelView): lit by a key light with a fill and a rim in
 * a room of a colour, each surface taking the light as what it is made of does (solder mask
 * with a sheen, bare laminate matt, plating and pins as metal, bodies as moulded plastic), the
 * faces carrying their pictures, the parts casting a soft shadow on the board they stand on
 * and the board on the floor under it. At any size, supersampled, as a PNG.
 *
 * The scene is the exports' (formats/scene3d): the board drilled, each component a part.
 */
import type { PcbDocument } from '../../model/pcb';
import { boardScene, sceneBounds, type Scene3D, type SceneMesh } from '../../formats/scene3d/scene';
import { ModelView, type PartMesh, type PictureOptions } from './ModelView';
import { finishMaterial, type Lighting, type Material } from './studio';
import type { ModelFiles } from './stepBodies';
import { exportColours, paintedFaces } from './exportFaces';

/** How each kind of surface takes the light [est: by eye]. */
/** (the solder mask: a sheen, kept low: a broad highlight over a flat face washes the copper and lettering out) */
const MASK: Material = { spec: 0.12, shine: 60, metal: 0, fuzz: 0 };
const LAMINATE: Material = finishMaterial('matte').material;
const METAL: Material = { spec: 0.85, shine: 70, metal: 0.92, fuzz: 0 };
const PLASTIC: Material = { spec: 0.2, shine: 22, metal: 0, fuzz: 0 };

/**
 * Whether a body's colour is a metal's: a pin, a can, a shield. Bodies carry a colour and no
 * material, so the bright greys (tin, steel, aluminium) and the golds and coppers are taken for
 * metal and everything else for plastic.
 */
export function metalColour(c: readonly number[]): boolean {
  const [r, g, b] = c as [number, number, number], hi = Math.max(r, g, b), lo = Math.min(r, g, b), sat = hi > 0 ? (hi - lo) / hi : 0;
  if (hi >= 0.62 && sat <= 0.14) return true;                                  // silver to tin
  return r >= 0.6 && g >= 0.42 && r > g && g > b && sat >= 0.55 && sat <= 0.85;  // gold, brass, copper (a ceramic's tan is paler)
}

/** A scene's mesh as the studio renderer takes it. */
export function pictureMesh(m: SceneMesh, key: string, textured: boolean): PartMesh {
  const material = m.look === 'face' ? MASK : m.look === 'laminate' ? LAMINATE : m.look === 'copper' || m.look === 'wire' ? METAL : metalColour(m.colour) ? METAL : PLASTIC;
  const face = m.look === 'face' ? m.texture : undefined;
  return {
    pos: m.pos, nrm: m.nrm, uv: textured && face ? m.uv : null, idx: m.idx, colour: m.colour, key, material,
    texture: textured && face ? face : undefined,
    // (a face takes the shadow of what stands on its side; the board itself casts none on its own faces)
    receives: face === 'top' ? 'above' : face === 'bottom' ? 'below' : undefined,
    ground: m.look === 'face' || m.look === 'laminate' || m.look === 'copper',
  };
}

export interface BoardPicture {
  scene: Scene3D;
  picture(o: PictureOptions): Promise<Blob>;
  setLighting(l: Lighting): void;
  dispose(): void;
}

/** The board set up for pictures (in a view of its own, off the screen), until disposed. */
export async function boardPicture(doc: PcbDocument, o: { models?: ModelFiles; lighting?: Lighting; maxTexture?: number } = {}): Promise<BoardPicture> {
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-4000px;top:0;width:640px;height:400px;';
  document.body.append(host);
  const view = new ModelView(host, {}, { axes: false, studio: true, lightFollowsEye: true });
  try {
    if (view.failed) throw new Error('A picture of the board needs WebGL 2, which this browser has turned off');
    const textures = paintedFaces(doc, o.maxTexture ?? 4096);
    const scene = await boardScene(doc, { models: o.models, colours: exportColours(), textures });
    const meshes: PartMesh[] = scene.parts.flatMap((p) => p.meshes.map((m) => pictureMesh(m, p.name, !!(m.texture && scene.textures[m.texture]))));
    view.setTextures({ top: scene.textures.top, bottom: scene.textures.bottom });
    view.setMeshes(meshes, sceneBounds(scene));
    if (o.lighting) view.setLighting(o.lighting);
    return {
      scene,
      picture: (p) => view.picture(p),
      setLighting: (l) => view.setLighting(l),
      dispose: () => { view.dispose(); host.remove(); },
    };
  } catch (e) {
    view.dispose(); host.remove();
    throw e;
  }
}

/**
 * The board's picture for a 3D PDF's poster: from the side the model opens on, in the page frame's
 * shape, as plain RGB (rows from the top).
 */
export async function boardPoster(doc: PcbDocument, models: ModelFiles | undefined, aspect = (841.89 - 56) / (595.28 - 56), height = 1080): Promise<{ width: number; height: number; rgb: Uint8Array }> {
  const bp = await boardPicture(doc, { models, maxTexture: 2048 });
  try {
    const width = Math.round(height * aspect);
    const blob = await bp.picture({ width, height, background: 'gradient', shadow: true, view: 'iso' });
    const bitmap = await createImageBitmap(blob);
    const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(width, height) : Object.assign(document.createElement('canvas'), { width, height });
    const ctx = c.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!ctx) throw new Error('no canvas');
    ctx.drawImage(bitmap, 0, 0, width, height);
    const d = ctx.getImageData(0, 0, width, height).data, rgb = new Uint8Array(width * height * 3);
    for (let i = 0, j = 0; i < d.length; i += 4) { rgb[j++] = d[i]!; rgb[j++] = d[i + 1]!; rgb[j++] = d[i + 2]!; }
    return { width, height, rgb };
  } finally { bp.dispose(); }
}
