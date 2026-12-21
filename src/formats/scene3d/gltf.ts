/**
 * glTF 2.0 written from a scene (scene.ts): one binary file (.glb), or a .gltf with its data
 * inside it as a data URI, so either way it is one file to hand on.
 *
 * - The scene's root turns the board from Z up to glTF's Y up and scales millimetres to
 *   metres, the unit glTF is in; under it a node a part, named as the part is (a component by
 *   its designator, with its footprint and side in `extras`).
 * - A part's meshes are the primitives of its mesh, each with a material: metal for the
 *   plating and wires, the rest not; colours as linear factors (glTF's base colour is linear,
 *   the program's colours are as the screen shows them); a face of the board carries its
 *   picture as a PNG, with the alpha cut at a half so holes that are only painted are holes.
 * - Every material is double sided: a model read from a STEP file may wind its triangles
 *   either way.
 * - Normals are brought to unit length and triangles without area dropped, which the
 *   Khronos validator asks for.
 */
import { encodePng } from '../png';
import type { Scene3D, SceneLook, SceneMesh } from './scene';

const FLOAT = 5126, UINT = 5125, USHORT = 5123;
const ARRAY_BUFFER = 34962, ELEMENT_ARRAY_BUFFER = 34963;

const linear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const round6 = (v: number): number => Math.round(v * 1e6) / 1e6;

/** How each kind of surface answers light [est: by eye against the 3D view]. */
const SURFACE: Record<SceneLook, { metallic: number; roughness: number }> = {
  face: { metallic: 0, roughness: 0.55 },
  laminate: { metallic: 0, roughness: 0.8 },
  copper: { metallic: 1, roughness: 0.35 },
  body: { metallic: 0, roughness: 0.6 },
  wire: { metallic: 1, roughness: 0.4 },
};

class Bin {
  private parts: Uint8Array[] = [];
  length = 0;
  /** Bytes added at a multiple of four, as accessors and the GLB's chunks need; where they start. */
  add(b: Uint8Array): number {
    const pad = (4 - (this.length % 4)) % 4;
    if (pad) { this.parts.push(new Uint8Array(pad)); this.length += pad; }
    const at = this.length;
    this.parts.push(b); this.length += b.length;
    return at;
  }
  bytes(): Uint8Array {
    const pad = (4 - (this.length % 4)) % 4, out = new Uint8Array(this.length + pad);
    let at = 0;
    for (const p of this.parts) { out.set(p, at); at += p.length; }
    return out;
  }
}

/** A mesh as glTF wants it: unit normals, no triangle without area, and only the vertices its triangles use. */
function cleaned(m: SceneMesh): { pos: Float32Array; nrm: Float32Array; uv: Float32Array | null; idx: Uint32Array } | null {
  const keep: number[] = [];
  for (let i = 0; i + 2 < m.idx.length; i += 3) {
    const a = m.idx[i]!, b = m.idx[i + 1]!, c = m.idx[i + 2]!;
    if (a === b || b === c || a === c) continue;
    const ax = m.pos[a * 3]!, ay = m.pos[a * 3 + 1]!, az = m.pos[a * 3 + 2]!;
    const ux = m.pos[b * 3]! - ax, uy = m.pos[b * 3 + 1]! - ay, uz = m.pos[b * 3 + 2]! - az;
    const vx = m.pos[c * 3]! - ax, vy = m.pos[c * 3 + 1]! - ay, vz = m.pos[c * 3 + 2]! - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (!(nx * nx + ny * ny + nz * nz > 1e-18)) continue;
    keep.push(a, b, c);
  }
  if (!keep.length) return null;
  const map = new Map<number, number>();
  for (const v of keep) if (!map.has(v)) map.set(v, map.size);
  const n = map.size, pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), uv = m.uv ? new Float32Array(n * 2) : null;
  for (const [from, to] of map) {
    for (let k = 0; k < 3; k++) pos[to * 3 + k] = m.pos[from * 3 + k]!;
    let x = m.nrm[from * 3] ?? 0, y = m.nrm[from * 3 + 1] ?? 0, z = m.nrm[from * 3 + 2] ?? 0;
    const l = Math.hypot(x, y, z);
    if (l > 1e-9 && Number.isFinite(l)) { x /= l; y /= l; z /= l; } else { x = 0; y = 0; z = 1; }
    nrm[to * 3] = x; nrm[to * 3 + 1] = y; nrm[to * 3 + 2] = z;
    if (uv && m.uv) { uv[to * 2] = m.uv[from * 2]!; uv[to * 2 + 1] = m.uv[from * 2 + 1]!; }
  }
  return { pos, nrm, uv, idx: Uint32Array.from(keep, (v) => map.get(v)!) };
}

interface Built { json: Record<string, unknown>; bin: Uint8Array }

async function build(scene: Scene3D, generator: string): Promise<Built> {
  const bin = new Bin();
  const bufferViews: Record<string, unknown>[] = [], accessors: Record<string, unknown>[] = [];
  const materials: Record<string, unknown>[] = [], meshes: Record<string, unknown>[] = [], nodes: Record<string, unknown>[] = [];
  const images: Record<string, unknown>[] = [], textures: Record<string, unknown>[] = [];
  const view = (b: Uint8Array, target?: number): number => {
    const byteOffset = bin.add(b);
    bufferViews.push({ buffer: 0, byteOffset, byteLength: b.length, ...(target ? { target } : {}) });
    return bufferViews.length - 1;
  };
  const bytesOf = (a: Float32Array | Uint32Array | Uint16Array): Uint8Array => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);

  // The faces' pictures
  const textureOf = new Map<'top' | 'bottom', number>();
  for (const side of ['top', 'bottom'] as const) {
    const t = scene.textures[side];
    if (!t) continue;
    images.push({ name: `${scene.name} ${side} face`, mimeType: 'image/png', bufferView: view(await encodePng(t.rgba, t.width, t.height)) });
    textures.push({ source: images.length - 1, sampler: 0 });
    textureOf.set(side, textures.length - 1);
  }

  const materialOf = new Map<string, number>();
  const material = (m: SceneMesh): number => {
    const tex = m.texture !== undefined ? textureOf.get(m.texture) : undefined;
    const key = `${m.look}|${m.colour.map((c) => c.toFixed(4)).join(',')}|${tex ?? ''}`;
    let i = materialOf.get(key);
    if (i === undefined) {
      const s = SURFACE[m.look], a = Math.min(1, Math.max(0, m.colour[3]));
      materials.push({
        name: tex !== undefined ? `${m.texture} face` : `${m.look} ${materials.length + 1}`,
        pbrMetallicRoughness: {
          // (a picture is the colour: the factor it is multiplied by stays white)
          baseColorFactor: tex !== undefined ? [1, 1, 1, 1] : [round6(linear(m.colour[0])), round6(linear(m.colour[1])), round6(linear(m.colour[2])), round6(a)],
          metallicFactor: s.metallic, roughnessFactor: s.roughness,
          ...(tex !== undefined ? { baseColorTexture: { index: tex } } : {}),
        },
        doubleSided: true,
        ...(tex !== undefined ? { alphaMode: 'MASK', alphaCutoff: 0.5 } : a < 1 ? { alphaMode: 'BLEND' } : {}),
      });
      i = materials.length - 1;
      materialOf.set(key, i);
    }
    return i;
  };

  const children: number[] = [];
  for (const part of scene.parts) {
    const primitives: Record<string, unknown>[] = [];
    for (const m of part.meshes) {
      const c = cleaned(m);
      if (!c) continue;
      const count = c.pos.length / 3;
      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < c.pos.length; i++) { const k = i % 3, v = c.pos[i]!; if (v < min[k]!) min[k] = v; if (v > max[k]!) max[k] = v; }
      const attributes: Record<string, number> = {};
      accessors.push({ bufferView: view(bytesOf(c.pos), ARRAY_BUFFER), componentType: FLOAT, count, type: 'VEC3', min, max });
      attributes.POSITION = accessors.length - 1;
      accessors.push({ bufferView: view(bytesOf(c.nrm), ARRAY_BUFFER), componentType: FLOAT, count, type: 'VEC3' });
      attributes.NORMAL = accessors.length - 1;
      const textured = m.texture !== undefined && textureOf.has(m.texture) && c.uv;
      if (textured) {
        accessors.push({ bufferView: view(bytesOf(c.uv!), ARRAY_BUFFER), componentType: FLOAT, count, type: 'VEC2' });
        attributes.TEXCOORD_0 = accessors.length - 1;
      }
      const small = count <= 65535;
      const idx = small ? Uint16Array.from(c.idx) : c.idx;
      accessors.push({ bufferView: view(bytesOf(idx), ELEMENT_ARRAY_BUFFER), componentType: small ? USHORT : UINT, count: idx.length, type: 'SCALAR' });
      primitives.push({ attributes, indices: accessors.length - 1, material: material(textured ? m : { ...m, texture: undefined }), mode: 4 });
    }
    if (!primitives.length) continue;
    meshes.push({ name: part.name, primitives });
    nodes.push({ name: part.name, mesh: meshes.length - 1, ...(part.info ? { extras: part.info } : {}) });
    children.push(nodes.length - 1);
  }
  // The root: Z up to Y up (a quarter turn back about X), millimetres to metres
  nodes.push({ name: scene.name, children, rotation: [-Math.SQRT1_2, 0, 0, Math.SQRT1_2], scale: [0.001, 0.001, 0.001] });
  const out = bin.bytes();
  const json: Record<string, unknown> = {
    asset: { version: '2.0', generator },
    scene: 0,
    scenes: [{ name: scene.name, nodes: [nodes.length - 1] }],
    nodes, meshes, materials, accessors, bufferViews,
    buffers: [{ byteLength: out.length }],
    ...(textures.length ? { textures, images, samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }] } : {}),
  };
  if (!meshes.length) throw new Error('nothing to write');
  return { json, bin: out };
}

/** The scene as one binary glTF file. */
export async function writeGlb(scene: Scene3D, generator = 'Konium Designer'): Promise<Uint8Array> {
  const { json, bin } = await build(scene, generator);
  let text = new TextEncoder().encode(JSON.stringify(json));
  if (text.length % 4) { const padded = new Uint8Array(text.length + 4 - (text.length % 4)).fill(0x20); padded.set(text); text = padded; }
  const out = new Uint8Array(12 + 8 + text.length + 8 + bin.length), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
  dv.setUint32(12, text.length, true); dv.setUint32(16, 0x4e4f534a, true); out.set(text, 20);
  dv.setUint32(20 + text.length, bin.length, true); dv.setUint32(24 + text.length, 0x004e4942, true); out.set(bin, 28 + text.length);
  return out;
}

function base64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

/** The scene as a .gltf: the same in text, its data inside it. */
export async function writeGltf(scene: Scene3D, generator = 'Konium Designer'): Promise<Uint8Array> {
  const { json, bin } = await build(scene, generator);
  (json.buffers as Record<string, unknown>[])[0]!.uri = `data:application/octet-stream;base64,${base64(bin)}`;
  return new TextEncoder().encode(JSON.stringify(json));
}
