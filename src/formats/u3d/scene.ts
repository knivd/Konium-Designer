/**
 * A board's scene (formats/scene3d) as a U3D scene: a group named after the board, under it a
 * model a part (the board, each component by its designator: the names a PDF reader lists in
 * its model tree), each model one mesh whose faces carry a shading a colour.
 *
 * The board keeps its own axes: millimetres from its origin, Z up, the underside at 0. (Adobe's
 * reader spins a model about the model's z axis, so a board lying in x and y turns like a
 * turntable.)
 *
 * A face of the board carries its picture (copper under the solder mask, the open pads, the
 * silkscreen) where one is given, as a JPEG: the face's shading then names a shader with that
 * picture, and the face's corners have texture coordinates, v turned to run up from the
 * picture's bottom row as U3D has it. Without a picture a face is in the solder mask's colour.
 */
import type { Scene3D, SceneLook } from '../scene3d/scene';
import type { RGB, U3dMaterial, U3dMesh, U3dNode, U3dScene, U3dShader, U3dTexture } from './write';

/** A face's picture: a JPEG file and its size in pixels. */
export interface U3dPicture { width: number; height: number; jpeg: Uint8Array }
export type U3dPictures = { top?: U3dPicture; bottom?: U3dPicture };

/** How bright each kind of surface's highlight is, and how much it mirrors [est: by eye, as the other 3D exports have them]. */
const SURFACE: Record<SceneLook, { specular: number; reflectivity: number }> = {
  face: { specular: 0.25, reflectivity: 0.05 },
  laminate: { specular: 0.05, reflectivity: 0 },
  copper: { specular: 0.8, reflectivity: 0.4 },
  body: { specular: 0.2, reflectivity: 0.02 },
  wire: { specular: 0.7, reflectivity: 0.3 },
};

/** A name no other node has, and none of the characters a model tree chokes on. */
function named(used: Set<string>, name: string): string {
  const base = name.replace(/[\u0000-\u001f"]/g, ' ').trim() || 'Part';
  let out = base;
  for (let n = 2; used.has(out); n++) out = `${base} (${n})`;
  used.add(out);
  return out;
}

export function sceneToU3d(scene: Scene3D, pictures: U3dPictures = {}): U3dScene {
  const used = new Set<string>();
  const root = named(used, scene.name);
  const nodes: U3dNode[] = [{ name: root, parent: '' }];
  const meshes: U3dMesh[] = [], shaders: U3dShader[] = [], materials: U3dMaterial[] = [], textures: U3dTexture[] = [];
  const shaderOf = new Map<string, string>();
  /** The shader that lays a side's picture on its face: the picture in place of a colour, on a white material. */
  const pictured = (side: 'top' | 'bottom'): string => {
    const name = side === 'top' ? 'Top face' : 'Bottom face';
    if (!textures.some((t) => t.name === `${name} picture`)) {
      const p = pictures[side]!, s = SURFACE.face;
      textures.push({ name: `${name} picture`, width: p.width, height: p.height, jpeg: p.jpeg });
      shaders.push({ name, material: name, texture: `${name} picture` });
      materials.push({ name, ambient: [0.35, 0.35, 0.35], diffuse: [1, 1, 1], specular: [s.specular, s.specular, s.specular], emissive: [0, 0, 0], reflectivity: s.reflectivity, opacity: 1 });
    }
    return name;
  };
  const sideOf = (m: Scene3D['parts'][number]['meshes'][number]): 'top' | 'bottom' | undefined => (m.texture && m.uv && m.uv.length / 2 === m.pos.length / 3 && pictures[m.texture] ? m.texture : undefined);
  const shader = (look: SceneLook, c: readonly number[]): string => {
    const key = `${look}|${c.map((v) => v.toFixed(3)).join(',')}`;
    let name = shaderOf.get(key);
    if (!name) {
      name = `Colour ${shaderOf.size + 1}`;
      shaderOf.set(key, name);
      const s = SURFACE[look], d: RGB = [c[0]!, c[1]!, c[2]!];
      shaders.push({ name, material: name });
      materials.push({ name, ambient: [d[0] * 0.35, d[1] * 0.35, d[2] * 0.35], diffuse: d, specular: [s.specular, s.specular, s.specular], emissive: [0, 0, 0], reflectivity: s.reflectivity, opacity: Math.min(1, Math.max(0, c[3] ?? 1)) });
    }
    return name;
  };
  for (const part of scene.parts) {
    const list = part.meshes.filter((m) => m.idx.length >= 3);
    if (!list.length) continue;
    const name = named(used, part.name);
    const mine: string[] = [], textured: boolean[] = [];
    let positions = 0, faces = 0, coordinates = 0;
    for (const m of list) { positions += m.pos.length; faces += m.idx.length; if (sideOf(m)) coordinates += m.uv!.length; }
    const pos = new Float32Array(positions), idx = new Uint32Array(faces), shading = new Uint32Array(faces / 3);
    const texcoords = coordinates ? new Float32Array(coordinates) : undefined, faceTex = coordinates ? new Uint32Array(faces) : undefined;
    let p = 0, f = 0, t = 0;
    for (const m of list) {
      const side = sideOf(m), s = side ? pictured(side) : shader(m.look, m.colour);
      let id = mine.indexOf(s);
      if (id < 0) { id = mine.length; mine.push(s); textured.push(!!side); }
      const base = p / 3, coordinate = t / 2;
      pos.set(m.pos, p); p += m.pos.length;
      // (a scene's v runs down from the picture's top row, as glTF has it: turned here)
      if (side) for (let i = 0; i < m.uv!.length; i += 2) { texcoords![t++] = m.uv![i]!; texcoords![t++] = 1 - m.uv![i + 1]!; }
      for (let i = 0; i < m.idx.length; i += 3) {
        shading[f / 3] = id;
        for (let k = 0; k < 3; k++) { if (side) faceTex![f] = coordinate + m.idx[i + k]!; idx[f++] = base + m.idx[i + k]!; }
      }
    }
    const mesh = `${name} mesh`;
    meshes.push({ name: mesh, positions: pos, faces: idx, shading, shadings: mine.length, ...(texcoords ? { texcoords, faceTex, textured } : {}) });
    nodes.push({ name, parent: root, mesh, shaders: mine });
  }
  return { nodes, meshes, shaders, materials, textures };
}
