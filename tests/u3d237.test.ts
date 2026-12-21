import { describe, expect, it } from 'vitest';
import { readPcbDoc } from '../src/formats/altium/pcbdoc';
import { demoPcbDoc } from '../src/formats/synthetic/demo';
import { boardScene, sceneBounds } from '../src/formats/scene3d';
import { BitWriter, STATIC_FULL } from '../src/formats/u3d/bitstream';
import { writeU3d, type U3dMesh, type U3dScene } from '../src/formats/u3d/write';
import { sceneToU3d } from '../src/formats/u3d/scene';
import { PDF3D_ASPECT, PDF3D_FROM, PDF3D_VIEWS, pdf3dFile } from '../src/formats/u3d';
import { cameraToWorld, viewOf, writePdf3d } from '../src/formats/pdf/pdf3d';
import { OUTPUT_KINDS } from '../src/cli/run';
import { OUTPUT_KINDS as JOB_KINDS } from '../src/formats/altium/outjob';
import { FILE_TYPES } from '../src/app/outjobRun';
import { commands } from '../src/core/commands';
import '../src/app/commands';
import oneJson from './fixtures/u3d/one.json';
import partsJson from './fixtures/u3d/parts.json';
import facesJson from './fixtures/u3d/faces.json';

/**
 * 26.237 (R26): the board as a 3D PDF. The 3D data in such a PDF is a U3D file (ECMA-363),
 * which this program writes itself. What it writes is held here to the reference encoder of the
 * U3D sample software, byte for byte: two small scenes whose reference files are kept beside
 * this test (tests/fixtures/u3d, made by tests/tools/u3d/cases.py), and two large ones drawn
 * from a fixed sequence of numbers, of which the reference files' sizes and SHA-256 are kept.
 * (Nothing here can open the PDF in a reader that plays 3D: that is looked at by hand.)
 */

type Json = { nodes: U3dScene['nodes']; meshes: { name: string; positions: number[]; faces: number[]; shading: number[]; shadings: number; texcoords?: number[]; faceTex?: number[]; textured?: boolean[] }[];
  shaders: U3dScene['shaders']; materials: U3dScene['materials']; textures?: { name: string; width: number; height: number; jpeg: string }[] };
const scene = (j: Json): U3dScene => ({ ...j,
  meshes: j.meshes.map((m) => ({ ...m, positions: Float32Array.from(m.positions), faces: Uint32Array.from(m.faces), shading: Uint32Array.from(m.shading),
    texcoords: m.texcoords && Float32Array.from(m.texcoords), faceTex: m.faceTex && Uint32Array.from(m.faceTex) })),
  textures: j.textures?.map((t) => ({ ...t, jpeg: Uint8Array.from(atob(t.jpeg), (c) => c.charCodeAt(0)) })) });
/** A reference file kept beside this test. */
async function reference(name: string): Promise<Uint8Array> {
  const nodeMod = (n: string) => import(/* @vite-ignore */ n) as Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const { readFileSync } = await nodeMod('node:fs');
  return new Uint8Array(readFileSync(new URL(`./fixtures/u3d/${name}`, import.meta.url)));
}
async function inflate(z: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate'), w = ds.writable.getWriter();
  void w.write(z as Uint8Array<ArrayBuffer>); void w.close();
  return new Uint8Array(await new Response(ds.readable).arrayBuffer());
}
const sha256 = async (b: Uint8Array): Promise<string> => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b as Uint8Array<ArrayBuffer>)), (x) => x.toString(16).padStart(2, '0')).join('');
/** The numbers tests/tools/u3d/cases.py draws: x = (x × 1103515245 + 12345) mod 2^31, its low eight bits passed over. */
function drawn(name: string, seed: number, nv: number, nf: number, shadings: number): U3dMesh {
  let x = seed;
  const next = () => { x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff; return x >> 8; };
  const positions = new Float32Array(nv * 3), faces = new Uint32Array(nf * 3), shading = new Uint32Array(nf);
  for (let i = 0; i < nv * 3; i++) positions[i] = (next() % 100001 - 50000) / 1000;
  for (let f = 0; f < nf; f++) {
    const got: number[] = [];
    while (got.length < 3) { const i = next() % nv; if (!got.includes(i)) got.push(i); }
    faces.set(got, f * 3); shading[f] = next() % shadings;
  }
  return { name, positions, faces, shading, shadings };
}
const grey = { name: 'Grey', ambient: [0.2, 0.2, 0.2] as [number, number, number], diffuse: [0.5, 0.5, 0.5] as [number, number, number], specular: [0.1, 0.1, 0.1] as [number, number, number], emissive: [0, 0, 0] as [number, number, number], reflectivity: 0.1, opacity: 1 };
/** A file's blocks: their types and the sizes of their data. */
function blocks(b: Uint8Array): { type: number; size: number; at: number }[] {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), out: { type: number; size: number; at: number }[] = [];
  for (let at = 0; at < b.length;) { const size = dv.getUint32(at + 4, true); out.push({ type: dv.getUint32(at, true), size, at }); at += 12 + Math.ceil(size / 4) * 4 + Math.ceil(dv.getUint32(at + 8, true) / 4) * 4; }
  return out;
}

describe('U3D\'s bit stream (26.237)', () => {
  it('plain values are their bytes, the lowest first, until something compressed is written', () => {
    const w = new BitWriter();
    w.u8(0xa5); w.u16(0x1234); w.u32(0xdeadbeef); w.f32(1.5); w.string('Ab');
    expect(Array.from(w.data())).toEqual([0xa5, 0x34, 0x12, 0xef, 0xbe, 0xad, 0xde, 0x00, 0x00, 0xc0, 0x3f, 0x02, 0x00, 0x41, 0x62]);
    const a = new BitWriter();
    a.u8(1); a.alignTo4(); a.u32(7);
    expect(Array.from(a.data())).toEqual([1, 0, 0, 0, 7, 0, 0, 0]);
  });

  it('a value of a static range takes the bits its range needs; a block with compressed values ends with eight bytes of nothing', () => {
    // Four values of a range of 4: two bits each, the first bit written lowest: 3, 0, 2, 1 → 11 00 10 01
    const w = new BitWriter();
    for (const v of [3, 0, 2, 1]) w.compressedU32(STATIC_FULL + 4, v);
    const d = w.data();
    expect(d.length).toBe(9);
    expect(d[0]).toBe(0b10010011);
    expect(Array.from(d.subarray(1))).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    // A range too wide to be coded is the value in full
    const wide = new BitWriter();
    wide.compressedU32(STATIC_FULL + 0x3fff, 0x01020304);
    expect(Array.from(wide.data().subarray(0, 4))).toEqual([4, 3, 2, 1]);
  });
});

describe('the writer against the reference encoder (26.237)', () => {
  it('a box as one model: the same file, byte for byte', async () => {
    const mine = writeU3d(scene(oneJson as Json));
    expect(mine.length).toBe(528);
    expect(Array.from(mine)).toEqual(Array.from(await reference('one.u3d')));
  });

  it('a group with two models, shadings, shaders and materials: the same file, byte for byte', async () => {
    const mine = writeU3d(scene(partsJson as Json));
    expect(mine.length).toBe(1716);
    expect(Array.from(mine)).toEqual(Array.from(await reference('parts.u3d')));
    // Its blocks, in the order the reference has them
    expect(blocks(mine).map((b) => b.type.toString(16))).toEqual(['443355', 'ffffff15', 'ffffff14', 'ffffff14', 'ffffff14', 'ffffff14', 'ffffff14', 'ffffff53', 'ffffff53', 'ffffff53', 'ffffff54', 'ffffff54', 'ffffff54', 'ffffff15', 'ffffff3b', 'ffffff3b']);
  });

  it('a board in small, its top and bottom each with a picture and its sides plain, and a part: the same file, byte for byte', async () => {
    // (the pictures are the JPEGs the reference encoder made, taken out of its file: a picture is carried as it is)
    const s = scene(facesJson as Json), mine = writeU3d(s), ref = await reference('faces.u3d');
    expect(s.textures!.map((t) => [t.name, t.width, t.height, t.jpeg[0], t.jpeg[1]])).toEqual([['Top face', 8, 4, 0xff, 0xd8], ['Bottom face', 4, 4, 0xff, 0xd8]]);
    expect(mine.length).toBe(4172);
    expect(Array.from(mine)).toEqual(Array.from(ref));
    // The pictures' resources come after the meshes', their images before the meshes' data
    expect(blocks(mine).map((b) => b.type.toString(16)).join(' ')).toBe('443355 ffffff15 ffffff14 ffffff14 ffffff14 ffffff14 ffffff14 ffffff14 ffffff14 ffffff53 ffffff53 ffffff53 ffffff53 ffffff54 ffffff54 ffffff54 ffffff15 ffffff5c ffffff5c ffffff15 ffffff3b ffffff3b');
    // Without its pictures the same scene has no texture coordinates either
    const plain = writeU3d({ ...s, textures: [], shaders: s.shaders.map((x) => ({ name: x.name, material: x.material })), meshes: s.meshes.map((m) => ({ ...m, textured: undefined })) });
    expect(blocks(plain).some((b) => b.type === 0xffffff55 || b.type === 0xffffff5c)).toBe(false);
    expect(plain.length).toBeLessThan(mine.length - 1700);
  });

  it('12,000 faces of 40 shadings over 5,000 positions (an adaptive context that grows and is halved): the reference\'s size and SHA-256', async () => {
    const mine = writeU3d({ nodes: [{ name: 'M', parent: '', mesh: 'MRes', shaders: Array.from({ length: 40 }, (_, k) => `S${k}`) }], meshes: [drawn('MRes', 11, 5000, 12000, 40)],
      shaders: Array.from({ length: 40 }, (_, k) => ({ name: `S${k}`, material: 'Grey' })), materials: [grey] });
    expect(mine.length).toBe(126896);
    expect(await sha256(mine)).toBe('8230605917f0a3c20e29b2814e7eec89b22c6ef85ccd64a917c3c8ed7e947a3e');
  });

  it('30,000 faces over 20,000 positions (indices too many to be coded, written in full): the reference\'s size and SHA-256', async () => {
    const mine = writeU3d({ nodes: [{ name: 'L', parent: '', mesh: 'LRes', shaders: ['A', 'B', 'C'] }], meshes: [drawn('LRes', 13, 20000, 30000, 3)],
      shaders: ['A', 'B', 'C'].map((name) => ({ name, material: 'Grey' })), materials: [grey] });
    expect(mine.length).toBe(606684);
    expect(await sha256(mine)).toBe('0ae31a853a2e739b9631a54ab349934ae740693794527abfd6a41f1db316485b');
  });

  it('declares only the shadings its faces use, each with its place in the node\'s list of shaders', () => {
    const m: U3dMesh = { name: 'R', positions: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]), faces: Uint32Array.from([0, 1, 2, 1, 3, 2]), shading: Uint32Array.from([4, 1]), shadings: 6 };
    const file = writeU3d({ nodes: [{ name: 'N', parent: '', mesh: 'R', shaders: ['a', 'b', 'c', 'd', 'e', 'f'] }], meshes: [m], shaders: [], materials: [] });
    const chain = blocks(file).filter((b) => b.type === 0xffffff14)[1]!;
    const dv = new DataView(file.buffer, file.byteOffset + chain.at + 12, chain.size);
    // (the chain's name 'R', its kind, no attributes, filled to four bytes, one modifier; then the declaration block: 'R', the chain's place, its attributes, six counts)
    const decl = 3 + 4 + 4 + 1 + 4 + 12, counts = decl + 3 + 4 + 4;
    expect([dv.getUint32(counts, true), dv.getUint32(counts + 4, true)]).toEqual([2, 4]);
    const shadings = counts + 24;
    expect(dv.getUint32(shadings, true)).toBe(2);
    expect([dv.getUint32(shadings + 12, true), dv.getUint32(shadings + 24, true)]).toEqual([1, 4]);
  });
});

describe('a board as U3D (26.237)', () => {
  it('is a group named after the board with a model a part, in the board\'s own axes, each mesh\'s shadings its colours', async () => {
    const doc = readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc');
    const s = await boardScene(doc), u = sceneToU3d(s);
    expect(u.nodes.map((n) => [n.name, n.parent, n.mesh])).toEqual([['Demo', '', undefined], ['Demo PCB', 'Demo', 'Demo PCB mesh'], ['J1', 'Demo', 'J1 mesh'], ['C1', 'Demo', 'C1 mesh'], ['U1', 'Demo', 'U1 mesh'], ['C2', 'Demo', 'C2 mesh']]);
    expect(u.meshes.map((m) => m.name)).toEqual(['Demo PCB mesh', 'J1 mesh', 'C1 mesh', 'U1 mesh', 'C2 mesh']);
    expect(u.meshes.reduce((n, m) => n + m.faces.length / 3, 0)).toBe(s.triangles);
    for (const [i, m] of u.meshes.entries()) {
      const node = u.nodes[i + 1]!;
      expect(node.shaders!.length).toBe(m.shadings);
      expect(Math.max(...m.shading)).toBeLessThan(m.shadings);
      expect(Math.max(...m.faces)).toBeLessThan(m.positions.length / 3);
      for (const name of node.shaders!) expect(u.shaders.some((x) => x.name === name)).toBe(true);
    }
    // A shader a colour, shared by the parts that have it (the two capacitors are alike)
    expect(u.shaders.length).toBe(u.materials.length);
    expect(new Set(u.shaders.map((x) => x.name)).size).toBe(u.shaders.length);
    expect(u.nodes[3]!.shaders).toEqual(u.nodes[5]!.shaders);
    // The board's own axes: millimetres from its origin, Z up (the reader spins a model about its z axis)
    const b = sceneBounds(s);
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const m of u.meshes) for (let i = 0; i < m.positions.length; i++) { lo[i % 3] = Math.min(lo[i % 3]!, m.positions[i]!); hi[i % 3] = Math.max(hi[i % 3]!, m.positions[i]!); }
    expect(lo.map((v) => +v.toFixed(3) + 0)).toEqual([0, 0, 0]);
    expect([hi[0], hi[1]].map((v) => +v!.toFixed(3))).toEqual([40, 25]);
    expect(hi[2]).toBeCloseTo(b.max[2], 4);
    expect(b.max[2]).toBeGreaterThan(5);                           // the header's pins stand above the board
    expect(Array.from(u.meshes[0]!.positions.subarray(0, 6))).toEqual(Array.from(s.parts[0]!.meshes[0]!.pos.subarray(0, 6)));
    // …and the file is made of the blocks of its parts
    const file = writeU3d(u), types = blocks(file).map((x) => x.type);
    expect(types.filter((t) => t === 0xffffff14).length).toBe(6 + 5);
    expect(types.filter((t) => t === 0xffffff3b).length).toBe(5);
    expect(new DataView(file.buffer, file.byteOffset).getUint32(24, true)).toBe(file.length);
  });
});

describe('the faces\' pictures in the model (26.238)', () => {
  it('a face given a picture names a shader with it, and its corners have texture coordinates with v turned to run up', async () => {
    const doc = readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc');
    const s = await boardScene(doc);
    const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]);
    const u = sceneToU3d(s, { top: { width: 64, height: 32, jpeg }, bottom: { width: 32, height: 32, jpeg } });
    expect(u.textures!.map((t) => [t.name, t.width, t.height, t.jpeg.length])).toEqual([['Top face picture', 64, 32, 4], ['Bottom face picture', 32, 32, 4]]);
    expect(u.shaders.filter((x) => x.texture).map((x) => [x.name, x.material, x.texture])).toEqual([['Top face', 'Top face', 'Top face picture'], ['Bottom face', 'Bottom face', 'Bottom face picture']]);
    // (white under the picture: the picture is the colour)
    expect(u.materials.filter((m) => / face$/.test(m.name)).map((m) => m.diffuse)).toEqual([[1, 1, 1], [1, 1, 1]]);
    const board = u.meshes[0]!, top = s.parts[0]!.meshes[0]!, bottom = s.parts[0]!.meshes[1]!;
    expect(u.nodes[1]!.shaders!.slice(0, 2)).toEqual(['Top face', 'Bottom face']);
    expect(board.textured).toEqual([true, true, false, false]);
    // A coordinate a position of the two faces, in their order; v turned (a scene's runs down from the picture's top row)
    expect(board.texcoords!.length / 2).toBe(top.pos.length / 3 + bottom.pos.length / 3);
    expect(board.texcoords![0]).toBeCloseTo(top.uv![0]!, 6);
    expect(board.texcoords![1]).toBeCloseTo(1 - top.uv![1]!, 6);
    // Seen from above, the board's lower left corner is the picture's lower left and its upper right the picture's upper right
    const at = (x: number, y: number): number[] => { for (let i = 0; i < top.pos.length / 3; i++) if (Math.abs(top.pos[i * 3]! - x) < 1e-6 && Math.abs(top.pos[i * 3 + 1]! - y) < 1e-6) return [+board.texcoords![i * 2]!.toFixed(4), +board.texcoords![i * 2 + 1]!.toFixed(4)]; return []; };
    expect([at(0, 0), at(40, 25), at(40, 0)]).toEqual([[0, 0], [1, 1], [1, 0]]);
    // …and the underside's picture is painted as seen through the board from above, so it lies the same way
    // (and reads right from below)
    const under = (x: number, y: number): number[] => { const o = top.pos.length / 3; for (let i = 0; i < bottom.pos.length / 3; i++) if (Math.abs(bottom.pos[i * 3]! - x) < 1e-6 && Math.abs(bottom.pos[i * 3 + 1]! - y) < 1e-6) return [+board.texcoords![(o + i) * 2]!.toFixed(4), +board.texcoords![(o + i) * 2 + 1]!.toFixed(4)]; return []; };
    expect([under(0, 0), under(40, 25)]).toEqual([[0, 0], [1, 1]]);
    // A corner's coordinate is its position's own; the edge and the plating have none
    const f0 = top.idx.length;
    expect(Array.from(board.faceTex!.subarray(0, 3))).toEqual(Array.from(board.faces.subarray(0, 3)));
    expect(Array.from(board.faceTex!.subarray(f0, f0 + 3))).toEqual(Array.from(board.faces.subarray(f0, f0 + 3)));
    expect(Math.max(...board.faceTex!)).toBeLessThan(board.texcoords!.length / 2);
    expect(Array.from(board.faceTex!.subarray(f0 + bottom.idx.length)).every((v) => v === 0)).toBe(true);
    expect(u.meshes.slice(1).every((m) => m.texcoords === undefined && m.textured === undefined)).toBe(true);
    // The file has the two pictures' resources and images
    const types = blocks(writeU3d(u)).map((b) => b.type);
    expect([types.filter((t) => t === 0xffffff5c).length, types.filter((t) => t === 0xffffff14).length]).toEqual([2, 6 + 5 + 2]);
    // With one picture the other face stays in its colour; with none nothing is different from before
    const one = sceneToU3d(s, { top: { width: 64, height: 32, jpeg } });
    expect([one.meshes[0]!.textured, one.textures!.length, /^Colour /.test(one.nodes[1]!.shaders![1]!)]).toEqual([[true, false, false, false], 1, true]);
    expect(Array.from(writeU3d(sceneToU3d(s, {})))).toEqual(Array.from(writeU3d(sceneToU3d(s))));
  });

  it('the PDF carries them inside the model', async () => {
    const doc = readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc');
    const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);
    const plain = await pdf3dFile(doc, { when: new Date(0) }), r = await pdf3dFile(doc, { when: new Date(0), pictures: { top: { width: 8, height: 8, jpeg }, bottom: { width: 8, height: 8, jpeg } } });
    const b = blocks(r.u3d), images = b.filter((x) => x.type === 0xffffff5c);
    expect(images.length).toBe(2);
    expect(Array.from(r.u3d.subarray(images[0]!.at + 12 + images[0]!.size - 9, images[0]!.at + 12 + images[0]!.size))).toEqual(Array.from(jpeg));
    expect(blocks(plain.u3d).some((x) => x.type === 0xffffff5c)).toBe(false);
    expect(r.u3d.length).toBeGreaterThan(plain.u3d.length);
  });
});

describe('the PDF (26.237)', () => {
  it('a view\'s camera, as a PDF has it: its left, its up and the way it looks (its own +z), from where it stands', () => {
    // From the −Y side looking along +Y with Z up: the camera's left is −X, and it stands 10 back
    const m = cameraToWorld({ target: [0, 0, 0], back: [0, -1, 0], up: [0, 0, 1], distance: 10, fov: 30 });
    expect(m.map((v) => +v.toFixed(6) + 0)).toEqual([-1, 0, 0, 0, 0, 1, 0, 1, 0, 0, -10, 0]);
    // Straight down on a board: +Y is up in the picture and +X to the right (the camera's left is −X)
    const top = cameraToWorld({ target: [20, 12, 0], back: [0, 0, 1], up: [0, 0, 1], distance: 50, fov: 30 });
    expect(top.map((v) => +v.toFixed(6) + 0)).toEqual([-1, 0, 0, 0, 1, 0, 0, 0, -1, 20, 12, 50]);
    // From an angle: three unit vectors at right angles, left × up = the way it looks (no mirror)
    const v = viewOf([0, 0, 0], [40, 25, 10], PDF3D_FROM, [0, 0, 1]);
    const c = cameraToWorld(v), L = c.slice(0, 3), U = c.slice(3, 6), D = c.slice(6, 9), P = c.slice(9, 12);
    const dot = (a: number[], b: number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
    for (const a of [L, U, D]) expect(dot(a, a)).toBeCloseTo(1, 6);
    expect([dot(L, U), dot(L, D), dot(U, D)].map((x) => +x.toFixed(6) + 0)).toEqual([0, 0, 0]);
    expect([L[1]! * U[2]! - L[2]! * U[1]!, L[2]! * U[0]! - L[0]! * U[2]!, L[0]! * U[1]! - L[1]! * U[0]!].map((x, i) => +(x - D[i]!).toFixed(6) + 0)).toEqual([0, 0, 0]);
    expect(U[2]).toBeGreaterThan(0);                              // the world's up is up in the view
    expect(L[2]).toBeCloseTo(0, 6);                               // …and the horizon is level
    // It looks at the middle of the box from `distance` away: going the way it looks comes to the target
    expect(v.target).toEqual([20, 12.5, 5]);
    expect([0, 1, 2].map((k) => +(P[k]! + D[k]! * v.distance - v.target[k]!).toFixed(5) + 0)).toEqual([0, 0, 0]);
    // It stands at the front left, above (where the poster is taken from)
    expect(P[0]).toBeLessThan(0); expect(P[1]).toBeLessThan(0); expect(P[2]).toBeGreaterThan(10);
    // The whole box is in a field of view of 30 degrees
    expect(v.distance).toBeGreaterThan(Math.hypot(40, 25, 10) / 2 / Math.sin(Math.PI / 12));
    expect(PDF3D_ASPECT).toBeCloseTo(785.89 / 539.28, 5);
  });

  it('is a page with a 3D annotation: the U3D stream, the view it opens in, and the poster for readers without 3D', async () => {
    const doc = readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc');
    const poster = { width: 4, height: 2, rgb: new Uint8Array(24).fill(200) };
    const r = await pdf3dFile(doc, { poster, when: new Date(Date.UTC(2026, 11, 20)) });
    expect(r.name).toBe('Demo 3D.pdf');
    const text = new TextDecoder('latin1').decode(r.bytes);
    expect(text.startsWith('%PDF-1.7\n')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    const annot = /<< \/Type \/Annot \/Subtype \/3D \/Rect \[28 28 813\.89 567\.28\] \/F 4 \/Contents \(3D model of Demo: click to turn it\) \/3DD (\d+) 0 R \/3DV (\d+) 0 R \/3DA << \/A \/PO \/D \/XD \/AIS \/L \/DIS \/U \/TB true \/NP false >> \/3DI true \/AP << \/N (\d+) 0 R >> >>/.exec(text)!;
    expect(annot).toBeTruthy();
    expect(text).toMatch(new RegExp(`/Type /Page [^>]*/Annots \\[\\d+ 0 R\\]`));
    // The view: a perspective camera with its matrix and its distance, a background and a lighting scheme
    const view = new RegExp(`\\n${annot[2]} 0 obj\\n<< /Type /3DView /XN \\(Isometric\\) /IN \\(Isometric\\) /MS /M /C2W \\[([-\\d. ]+)\\] /CO ([\\d.]+) /P << /Subtype /P /FOV 30 /PS /Min >> /BG << /Type /3DBG /Subtype /SC /CS /DeviceRGB /C \\[0\\.91 0\\.92 0\\.935\\] >> /LS << /Type /3DLightingScheme /Subtype /CAD >> /RM << /Type /3DRenderMode /Subtype /Solid >> >>`).exec(text)!;
    expect(view).toBeTruthy();
    const c2w = view[1]!.trim().split(' ').map(Number), far = +view[2]!;
    expect(c2w.length).toBe(12);
    // Going the way the camera looks by its distance comes to the middle of the board and its parts
    const box = sceneBounds(r.scene);
    for (const k of [0, 1, 2]) expect(c2w[9 + k]! + c2w[6 + k]! * far).toBeCloseTo((box.min[k]! + box.max[k]!) / 2, 3);
    expect(c2w[8]).toBeLessThan(0);                                // it looks down on the board
    // The 3D stream is the U3D file, deflated, naming its view
    const stream = new RegExp(`\\n${annot[1]} 0 obj\\n<< /Type /3D /Subtype /U3D /VA \\[${annot[2]} 0 R((?: \\d+ 0 R)*)\\] /DV 0 /Length (\\d+) /Filter /FlateDecode >>\\nstream\\n`).exec(text)!;
    expect(stream).toBeTruthy();
    const at = stream.index + stream[0].length, data = await inflate(r.bytes.subarray(at, at + +stream[2]!));
    // 26.240: six more views for the reader's list, the board's sides, after the one it opens in
    const refs = [...stream[1]!.matchAll(/(\d+) 0 R/g)].map((m) => +m[1]!);
    const listed = [+annot[2]!, ...refs].map((n) => {
      const m = new RegExp(`\\n${n} 0 obj\\n<< /Type /3DView /XN \\((\\w+)\\) /IN \\((\\w+)\\) /MS /M /C2W \\[([-\\d. ]+)\\] /CO ([\\d.]+) /P << /Subtype /P /FOV 30 /PS /Min >>`).exec(text)!;
      return { name: m[1]!, inner: m[2]!, c: m[3]!.trim().split(' ').map(Number), far: +m[4]! };
    });
    expect(listed.map((v) => v.name)).toEqual(['Isometric', 'Top', 'Bottom', 'Front', 'Back', 'Left', 'Right']);
    expect(listed.every((v) => v.inner === v.name)).toBe(true);
    expect(PDF3D_VIEWS.map((v) => v.name)).toEqual(listed.map((v) => v.name));
    const mid = sceneBounds(r.scene), centre = [0, 1, 2].map((k) => (mid.min[k]! + mid.max[k]!) / 2);
    for (const v of listed) {
      // Each looks at the middle of the board from the same distance, a turn and no mirror (left × up = the way it looks)
      for (const k of [0, 1, 2]) expect(v.c[9 + k]! + v.c[6 + k]! * v.far).toBeCloseTo(centre[k]!, 3);
      // …from as near as keeps the whole of it in the frame: every corner of its box inside, one of them near an edge
      const t = Math.tan(Math.PI / 12), reach: number[] = [];
      for (let k = 0; k < 8; k++) {
        const p = [k & 1 ? mid.max[0] : mid.min[0], k & 2 ? mid.max[1] : mid.min[1], k & 4 ? mid.max[2] : mid.min[2]].map((x, i) => x - v.c[9 + i]!);
        const depth = p[0]! * v.c[6]! + p[1]! * v.c[7]! + p[2]! * v.c[8]!;
        reach.push(Math.abs(p[0]! * v.c[0]! + p[1]! * v.c[1]! + p[2]! * v.c[2]!) / (depth * t * PDF3D_ASPECT), Math.abs(p[0]! * v.c[3]! + p[1]! * v.c[4]! + p[2]! * v.c[5]!) / (depth * t));
        expect(depth).toBeGreaterThan(0);
      }
      // (the room is a share of the distance, so a corner nearer than the middle ends a little farther from the edge)
      expect(Math.max(...reach)).toBeLessThan(0.94);
      expect(Math.max(...reach)).toBeGreaterThan(0.85);
      const [L, U, D] = [v.c.slice(0, 3), v.c.slice(3, 6), v.c.slice(6, 9)];
      expect([L[1]! * U[2]! - L[2]! * U[1]!, L[2]! * U[0]! - L[0]! * U[2]!, L[0]! * U[1]! - L[1]! * U[0]!].map((x, i) => +(x - D[i]!).toFixed(5) + 0)).toEqual([0, 0, 0]);
    }
    const of = (name: string) => listed.find((v) => v.name === name)!.c.slice(0, 9).map((x) => +x.toFixed(6) + 0);
    // From above: looking down, +Y up in the picture, +X to the right (the camera's left is −X)
    expect(of('Top')).toEqual([-1, 0, 0, 0, 1, 0, 0, 0, -1]);
    // From below: looking up, +Y up, +X to the left: the underside as it is in the hand
    expect(of('Bottom')).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    // From the front: looking along +Y with Z up; from the right: looking along −X, +Y to the right
    expect(of('Front')).toEqual([-1, 0, 0, 0, 0, 1, 0, 1, 0]);
    expect(of('Right')).toEqual([0, -1, 0, 0, 0, 1, -1, 0, 0]);
    expect(of('Left')).toEqual([0, 1, 0, 0, 0, 1, 1, 0, 0]);
    expect(of('Back')).toEqual([1, 0, 0, 0, 0, 1, 0, -1, 0]);
    expect(Array.from(data.subarray(0, 4))).toEqual([0x55, 0x33, 0x44, 0x00]);
    expect(data.length).toBe(r.u3d.length);
    expect(Array.from(data)).toEqual(Array.from(r.u3d));
    // The poster: the picture given, in a form of the frame's size
    expect(text).toMatch(/\/Type \/XObject \/Subtype \/Image \/Width 4 \/Height 2 \/BitsPerComponent 8 \/ColorSpace \/DeviceRGB/);
    expect(text).toMatch(new RegExp(`\\n${annot[3]} 0 obj\\n<< /Type /XObject /Subtype /Form /BBox \\[0 0 785\\.89 539\\.28\\] /Resources << /XObject << /Im \\d+ 0 R >> >>`));
    // Without a picture the poster is the background's colour
    const plain = new TextDecoder('latin1').decode(await writePdf3d({ title: 'T (x)', u3d: r.u3d, view: viewOf([0, 0, 0], [1, 1, 1], [0, 0, 1], [0, 1, 0]), when: new Date(0) }));
    expect(plain).not.toContain('/Subtype /Image');
    expect(plain).toContain('/Contents (3D model of T \\(x\\): click to turn it)');
  });
});

describe('where it is offered (26.237)', () => {
  it('File › Export has PDF3D; the Output Job has it among the Documentation Outputs, as the desktop software has, and the command line as a kind', () => {
    expect(commands.get('file.exportPdf3d')?.label).toBe('PDF3D');
    expect(JOB_KINDS.find((k) => k.category === 'Documentation')!.types.map((t) => t[0])).toContain('PDF3D');
    expect(JOB_KINDS.find((k) => k.category === 'Export')!.types.map((t) => t[0])).not.toContain('PDF3D');
    expect(FILE_TYPES.has('PDF3D')).toBe(true);
    expect(OUTPUT_KINDS.pdf3d).toEqual({ type: 'PDF3D', name: 'PDF3D', category: 'Documentation' });
  });
});
