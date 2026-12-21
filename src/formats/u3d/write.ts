/**
 * U3D (Universal 3D, ECMA-363): the 3D format a PDF page can hold for its reader to turn. A
 * file of blocks: the header, then what the scene is made of (declarations), then the meshes'
 * data (continuations).
 *
 * What is written, in the reference encoder's order and form:
 * - a node a part: a group node (a name in the reader's model tree) or a model node, which
 *   stands for a mesh under a parent with a transformation, and after it in the same chain a
 *   shading modifier naming the shader of each of the mesh's shadings;
 * - a mesh a model resource: its declaration (counts, its shadings, no normals: the reader
 *   works them out from the faces by the crease angle given) and, last in the file, its base
 *   mesh: the positions as 32-bit floats and the faces as a shading and three position indices
 *   each, compressed by the bit stream's contexts. The whole mesh is its base mesh: there are no
 *   steps of detail to stream in;
 * - a shader a colour, naming its material; a material with its ambient, diffuse, specular
 *   and emissive colours, how much it mirrors and how opaque it is;
 * - a picture a texture resource: its declaration (size, three colours, one JPEG image) and,
 *   before the meshes, the JPEG file as it is. A shader lays a picture on its faces by naming
 *   it; the mesh then has texture coordinates (v up from the picture's bottom row) and each
 *   corner of a face of that shading names one.
 *
 * No lights and no views are written (a PDF's 3D annotation gives the view and the lighting).
 */
import { BitWriter, STATIC_FULL } from './bitstream';

export type RGB = [number, number, number];
export interface U3dMaterial { name: string; ambient: RGB; diffuse: RGB; specular: RGB; emissive: RGB; reflectivity: number; opacity: number }
export interface U3dShader { name: string; material: string; /** The picture laid on its faces, by the texture's name. */ texture?: string }
/** A picture: a JPEG file as it is (three colours, no alpha), and its size in pixels. */
export interface U3dTexture { name: string; width: number; height: number; jpeg: Uint8Array }
/** A mesh: positions (x y z each), faces (three position indices each), a shading for each face (an index into `shadings`). */
export interface U3dMesh {
  name: string; positions: Float32Array; faces: Uint32Array; shading: Uint32Array;
  /** How many shadings the faces use (the ids 0 … n-1). */
  shadings: number;
  /** Texture coordinates (u v each; v runs up from the picture's bottom row). */
  texcoords?: Float32Array;
  /** The texture coordinate of each corner of each face (three a face; not looked at for a face whose shading has no picture). */
  faceTex?: Uint32Array;
  /** Which shadings carry a picture (by shading id). */
  textured?: boolean[];
}
/** A node: under `parent` ('' the world) by a matrix (column by column, the last column the move); with `mesh` a model, and the shader of each of its shadings. */
export interface U3dNode { name: string; parent: string; matrix?: number[]; mesh?: string; shaders?: string[] }
export interface U3dScene { nodes: U3dNode[]; meshes: U3dMesh[]; shaders: U3dShader[]; materials: U3dMaterial[]; textures?: U3dTexture[] }

const BLOCK = {
  header: 0x00443355, priority: 0xffffff15, chain: 0xffffff14, group: 0xffffff21, model: 0xffffff22,
  mesh: 0xffffff31, baseMesh: 0xffffff3b, shading: 0xffffff45, shader: 0xffffff53, material: 0xffffff54,
  texture: 0xffffff55, image: 0xffffff5c,
} as const;
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
/** The adaptive context a face's shading is coded by. */
const CONTEXT_SHADING = 1;

/** A block: its type, the size of its data, no metadata, the data, filled out to four bytes. */
function block(type: number, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + Math.ceil(data.length / 4) * 4), dv = new DataView(out.buffer);
  dv.setUint32(0, type, true); dv.setUint32(4, data.length, true); dv.setUint32(8, 0, true);
  out.set(data, 12);
  return out;
}
const join = (parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};

/** A modifier chain: a name, what it is a chain of (0 a node, 1 a model resource, 2 a texture resource), and its blocks. */
function chain(name: string, kind: 0 | 1 | 2, blocks: Uint8Array[]): Uint8Array {
  const w = new BitWriter();
  w.string(name); w.u32(kind); w.u32(0);
  w.alignTo4();
  w.u32(blocks.length);
  return block(BLOCK.chain, join([w.data(), ...blocks]));
}

function nodeBlock(n: U3dNode): Uint8Array {
  const w = new BitWriter();
  w.string(n.name);
  w.u32(1); w.string(n.parent);
  for (const v of n.matrix ?? IDENTITY) w.f32(v);
  if (n.mesh !== undefined) { w.string(n.mesh); w.u32(1); }     // (visible from the front)
  return block(n.mesh !== undefined ? BLOCK.model : BLOCK.group, w.data());
}
function shadingBlock(n: U3dNode): Uint8Array {
  const w = new BitWriter(), lists = n.shaders ?? [];
  w.string(n.name); w.u32(1);
  w.u32(15);                                                      // (for meshes, lines, points and glyphs alike)
  w.u32(lists.length);
  for (const s of lists) { w.u32(1); w.string(s); }
  return block(BLOCK.shading, w.data());
}

/** The largest distance from the middle of the positions' box to a position (worked in single precision, as the reference encoder works it). */
function reach(p: Float32Array): number {
  if (!p.length) return 0;
  const f = Math.fround;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i++) { const k = i % 3, v = p[i]!; if (v < lo[k]!) lo[k] = v; if (v > hi[k]!) hi[k] = v; }
  const c = [f(f(lo[0]! + hi[0]!) * 0.5), f(f(lo[1]! + hi[1]!) * 0.5), f(f(lo[2]! + hi[2]!) * 0.5)];
  let r2 = 0;
  for (let i = 0; i < p.length; i += 3) {
    const dx = f(p[i]! - c[0]!), dy = f(p[i + 1]! - c[1]!), dz = f(p[i + 2]! - c[2]!);
    r2 = Math.max(r2, f(f(f(dx * dx) + f(dy * dy)) + f(dz * dz)));
  }
  return f(Math.sqrt(r2));
}

/**
 * The shadings a mesh's faces use, in their order: only these are declared (each with the number it
 * had, which is its place in the node's list of shaders), and the faces carry their place among them.
 */
function usedShadings(m: U3dMesh): number[] {
  const seen = new Set<number>();
  for (let f = 0; f < m.faces.length / 3; f++) seen.add(m.shading[f] ?? 0);
  return [...seen].sort((a, b) => a - b);
}

/** How many texture coordinates a mesh has: none unless a shading its faces use carries a picture. */
function coordinates(m: U3dMesh): number {
  return m.texcoords && m.faceTex && usedShadings(m).some((k) => m.textured?.[k]) ? m.texcoords.length / 2 : 0;
}

function meshDeclaration(m: U3dMesh): Uint8Array {
  const w = new BitWriter(), positions = m.positions.length / 3, used = usedShadings(m), tex = coordinates(m);
  w.string(m.name); w.u32(0);
  w.u32(1);                                                       // normals left out
  w.u32(m.faces.length / 3); w.u32(positions); w.u32(0); w.u32(0); w.u32(0); w.u32(tex);
  w.u32(used.length);
  // (a shading: no colours of its own; one layer of two-dimensional coordinates where it carries a picture; the number it had)
  for (const k of used) { w.u32(0); if (tex && m.textured?.[k]) { w.u32(1); w.u32(2); } else w.u32(0); w.u32(k); }
  w.u32(positions); w.u32(positions);                             // all of it in the base mesh
  // Quality and the steps values were rounded to (used for streamed detail, of which there is none): the reference's
  w.u32(1000); w.u32(1000); w.u32(1000);
  // (positions: the step is one over the number of steps to a unit, which is 2^18 over the mesh's reach, each in single precision)
  const r = reach(m.positions);
  w.f32(r > 0 ? Math.fround(1 / Math.fround(262144 / r)) : 1 / 262144); for (let k = 0; k < 4; k++) w.f32(1 / 16384);
  w.f32(0.9); w.f32(0.5); w.f32(0.985);                           // the crease angle and the two that go with it
  w.u32(0);
  return block(BLOCK.mesh, w.data());
}
function baseMesh(m: U3dMesh): Uint8Array {
  const w = new BitWriter(), positions = m.positions.length / 3, faces = m.faces.length / 3, tex = coordinates(m);
  w.string(m.name); w.u32(0);
  w.u32(faces); w.u32(positions); w.u32(0); w.u32(0); w.u32(0); w.u32(tex);
  for (let i = 0; i < m.positions.length; i++) w.f32(m.positions[i]!);
  // (a texture coordinate is four numbers, of which a picture takes two)
  for (let i = 0; i < tex; i++) { w.f32(m.texcoords![i * 2]!); w.f32(m.texcoords![i * 2 + 1]!); w.f32(0); w.f32(0); }
  const context = STATIC_FULL + positions, coordinate = STATIC_FULL + tex;
  const place = new Map(usedShadings(m).map((k, i) => [k, i]));
  for (let f = 0; f < faces; f++) {
    const shading = m.shading[f] ?? 0, pictured = tex > 0 && !!m.textured?.[shading];
    w.compressedU32(CONTEXT_SHADING, place.get(shading)!);
    for (let k = 0; k < 3; k++) {
      w.compressedU32(context, m.faces[f * 3 + k]!);
      if (pictured) w.compressedU32(coordinate, m.faceTex![f * 3 + k]!);
    }
  }
  return block(BLOCK.baseMesh, w.data());
}
function shaderBlock(s: U3dShader): Uint8Array {
  const w = new BitWriter();
  w.string(s.name);
  w.u32(1);                                                       // lit
  w.f32(0); w.u32(0x617);                                         // no alpha test
  w.u32(0x606);                                                   // blended by its alpha
  w.u32(1); w.u32(s.texture ? 1 : 0); w.u32(0);                   // one pass; the first texture layer in use, or none
  w.string(s.material);
  if (s.texture) {
    // The layer, as the reference encoder sets one up: the picture at full strength in place of the
    // material's colour, not moved or turned, repeated both ways
    w.string(s.texture); w.f32(1);
    w.u8(2); w.u8(1); w.f32(0.5);
    w.u8(0);
    for (const v of IDENTITY) w.f32(v);
    for (const v of IDENTITY) w.f32(v);
    w.u8(3);
  }
  return block(BLOCK.shader, w.data());
}
function materialBlock(m: U3dMaterial): Uint8Array {
  const w = new BitWriter();
  w.string(m.name); w.u32(0x3f);
  for (const c of [m.ambient, m.diffuse, m.specular, m.emissive]) for (const v of c) w.f32(v);
  w.f32(m.reflectivity); w.f32(m.opacity);
  return block(BLOCK.material, w.data());
}
/** A picture's declaration: its size, three colours, and one image, a JPEG of so many bytes. */
function textureBlock(t: U3dTexture): Uint8Array {
  const w = new BitWriter();
  w.string(t.name); w.u32(t.height); w.u32(t.width); w.u8(0x0e);
  w.u32(1); w.u8(1); w.u8(0x0e); w.u16(0); w.u32(t.jpeg.length);
  return block(BLOCK.texture, w.data());
}
/** A picture's image: the JPEG file as it is. */
function imageBlock(t: U3dTexture): Uint8Array {
  const w = new BitWriter();
  w.string(t.name); w.u32(0);
  return block(BLOCK.image, join([w.data(), t.jpeg]));
}
const priority = (p: number): Uint8Array => { const w = new BitWriter(); w.u32(p); return block(BLOCK.priority, w.data()); };

export function writeU3d(scene: U3dScene): Uint8Array {
  const textures = scene.textures ?? [];
  const body = [
    priority(0),
    ...scene.nodes.map((n) => chain(n.name, 0, n.mesh !== undefined && n.shaders?.length ? [nodeBlock(n), shadingBlock(n)] : [nodeBlock(n)])),
    ...scene.meshes.map((m) => chain(m.name, 1, [meshDeclaration(m)])),
    ...textures.map((t) => chain(t.name, 2, [textureBlock(t)])),
    ...scene.shaders.map(shaderBlock),
    ...scene.materials.map(materialBlock),
    ...(textures.length ? [priority(1), ...textures.map(imageBlock)] : []),
    priority(256),
    ...scene.meshes.map(baseMesh),
  ];
  const size = 36 + body.reduce((n, b) => n + b.length, 0);
  const head = new Uint8Array(24), dv = new DataView(head.buffer);
  dv.setInt16(0, 0, true); dv.setInt16(2, 0, true);               // version
  dv.setUint32(4, 0, true);                                       // the base profile
  dv.setUint32(8, 36, true);                                      // (the header block's own size: as the reference encoder has it)
  dv.setUint32(12, size, true); dv.setUint32(16, 0, true);        // the file's size, 64 bits
  dv.setUint32(20, 106, true);                                    // UTF-8
  return join([block(BLOCK.header, head), ...body]);
}
