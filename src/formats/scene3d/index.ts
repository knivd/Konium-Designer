/**
 * A board written as a 3D file of triangles: binary glTF (.glb), glTF as text (.gltf) or
 * VRML 97 (.wrl). One scene (scene.ts) for all of them.
 */
import type { PcbDocument } from '../../model/pcb';
import { boardScene, type Scene3D, type SceneOptions } from './scene';
import { writeGlb, writeGltf } from './gltf';
import { writeVrml, type VrmlUnit } from './vrml';

export type Scene3dFormat = 'glb' | 'gltf' | 'vrml';
export const SCENE3D_EXT: Record<Scene3dFormat, string> = { glb: 'glb', gltf: 'gltf', vrml: 'wrl' };
export interface Scene3dFileOptions extends SceneOptions { /** VRML: the unit its numbers are in. */ unit?: VrmlUnit; /** VRML: the faces' pictures made no larger than this a side. */ maxTexture?: number }

export async function scene3dFile(doc: PcbDocument, format: Scene3dFormat, o: Scene3dFileOptions = {}): Promise<{ name: string; bytes: Uint8Array; scene: Scene3D }> {
  const scene = await boardScene(doc, o);
  const name = `${scene.name}.${SCENE3D_EXT[format]}`;
  if (format === 'vrml') return { name, bytes: writeVrml(scene, { unit: o.unit, maxTexture: o.maxTexture }), scene };
  return { name, bytes: format === 'glb' ? await writeGlb(scene) : await writeGltf(scene), scene };
}

/** What to say of parts whose model could not be read: they are in the file as their plain bodies. */
export function standInWords(left: string[]): string {
  const names = [...new Set(left)];
  if (names.length === 1) return `The 3D model of ${names[0]} could not be read: its plain body is written in its place.`;
  return `The 3D models of ${names.length} parts (${names.slice(0, 8).join(', ')}${names.length > 8 ? ` and ${names.length - 8} more` : ''}) could not be read: their plain bodies are written in their place.`;
}

export { boardScene, sceneBounds, drillOutlines, type Scene3D, type SceneOptions, type SceneTexture, type ScenePart, type SceneMesh } from './scene';
export { writeGlb, writeGltf } from './gltf';
export { writeVrml, type VrmlUnit } from './vrml';
