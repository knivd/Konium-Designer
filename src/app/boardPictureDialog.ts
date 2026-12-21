/**
 * File › Export › 3D Picture: a picture of the board to show, drawn by the studio renderer
 * (render/gl3d/boardPicture.ts) and set up in the window the enclosure's pictures use: a size,
 * a side, a room and its light, soft shadows. The room and light chosen are kept for the next
 * picture of this session.
 */
import { showDialog } from './dialogs';
import { EnclosurePictureDialog, type PictureSubject } from './dialogs/EnclosurePicture';
import { boardModels } from './dialogs/FabOutputs';
import { notify } from './state';
import { saveFileAs } from '../platform/fs';
import { hexRgb } from '../core/view3d';
import { DEFAULT_SCENE, type Scene } from '../model/enclosure';
import type { PcbEditor } from '../editors/pcb/PcbEditor';
import { boardPicture } from '../render/gl3d/boardPicture';
import type { Lighting } from '../render/gl3d/studio';
import type { PictureOptions } from '../render/gl3d/ModelView';

let scene: Scene = { ...DEFAULT_SCENE };
const lightingOf = (sc: Scene): Lighting => { const [r, g, b] = hexRgb(sc.env); return { env: [r / 255, g / 255, b / 255], azimuth: sc.azimuth, elevation: sc.elevation, key: sc.key, ambient: sc.ambient }; };

export const BOARD_PICTURE: PictureSubject = {
  title: 'Picture of the Board',
  // (Bottom: turned over left to right, as a board is, so its lettering reads)
  views: [['iso', 'Isometric'], ['top', 'Top'], ['under', 'Bottom'], ['front', 'Front'], ['back', 'Back'], ['left', 'Left'], ['right', 'Right']],
  view: 'iso',
  shadow: 'Soft shadows: the parts on the board, the board on the floor',
  note: 'The board as 3D Layout Mode shows it, in the colours of the 3D view configuration, lit as in a studio: the solder mask with its sheen, plating and pins as metal, bodies as plastic. The room and the light are kept for the next picture.',
};

export async function showBoardPicture(ed: PcbEditor): Promise<void> {
  notify('Setting up the picture…');
  let bp: Awaited<ReturnType<typeof boardPicture>>;
  try { bp = await boardPicture(ed.doc, { models: await boardModels(ed), lighting: lightingOf(scene) }); } catch (e) { notify(`Couldn't draw the board: ${(e as Error).message}`, 'error'); return; }
  const stem = ed.doc.name.replace(/\.(pcbdoc|pcblib)$/i, '');
  let open = true;
  const done = () => { if (open) { open = false; bp.dispose(); } };
  showDialog(EnclosurePictureDialog, {
    subject: BOARD_PICTURE,
    picture: (o: PictureOptions) => { if (!open) return Promise.reject(new Error('The picture was closed')); bp.setLighting(lightingOf(scene)); return bp.picture(o); },
    save: async (bytes: Uint8Array) => { await saveFileAs(`${stem}.png`, bytes); notify(`${stem}.png written`); },
    scene, setScene: (s: Scene) => { scene = s; },
    onClosed: done,
  });
}
