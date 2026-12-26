import { describe, expect, it } from 'vitest';
import { readPcbDoc } from '../src/formats/altium/pcbdoc';
import { demoPcbDoc } from '../src/formats/synthetic/demo';
import { boardScene, drillOutlines, scene3dFile, sceneBounds, standInWords, writeGlb, writeGltf, writeVrml, type Scene3D, type SceneTexture } from '../src/formats/scene3d';
import { shrunk } from '../src/formats/scene3d/vrml';
import { encodePng } from '../src/formats/png';
import { crc32 } from '../src/formats/zip';
import { inflateRawSync } from '../src/formats/inflate';
import { primitiveStep } from '../src/formats/step/write';
import { editBodyRecord } from '../src/model/body3d';
import type { PcbBody, PcbDocument } from '../src/model/pcb';
import { boardThickness } from '../src/render/gl3d/boardModel';
import { UNITS_PER_MM } from '../src/core/units';
import { OUTPUT_KINDS } from '../src/cli/run';
import { OUTPUT_KINDS as JOB_KINDS } from '../src/formats/altium/outjob';
import { FILE_TYPES } from '../src/app/outjobRun';
import { commands } from '../src/core/commands';
import '../src/app/commands';

/**
 * 26.234 (R26): a board written as glTF and as VRML. One scene for both: the board drilled,
 * its faces with their pictures where there are any, each component a named part, in
 * millimetres from the board's origin with Z up, as the STEP export has them.
 * (The files are also given to the Khronos validator and to KiCad's VRML reader when a build
 * is checked: private/tools; these tests hold the structure.)
 */

const demo = (): PcbDocument => readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc');
/** A picture of squares, w by h. */
const squares = (w: number, h: number, c: [number, number, number]): SceneTexture => {
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) { const on = ((i % w) >> 2) % 2 === (Math.floor(i / w) >> 2) % 2; rgba.set(on ? [...c, 255] : [255, 255, 255, 255], i * 4); }
  return { width: w, height: h, rgba };
};
const tris = (s: Scene3D, name?: string) => s.parts.filter((p) => !name || p.name === name).reduce((n, p) => n + p.meshes.reduce((k, m) => k + m.idx.length / 3, 0), 0);
/** A .glb taken apart: its JSON and its binary chunk. */
function glb(b: Uint8Array): { json: any; bin: Uint8Array } {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  expect([dv.getUint32(0, true), dv.getUint32(4, true), dv.getUint32(8, true)]).toEqual([0x46546c67, 2, b.length]);
  const n = dv.getUint32(12, true);
  expect(dv.getUint32(16, true)).toBe(0x4e4f534a);
  expect(n % 4).toBe(0);
  const json = JSON.parse(new TextDecoder().decode(b.subarray(20, 20 + n)));
  const m = dv.getUint32(20 + n, true);
  expect(dv.getUint32(24 + n, true)).toBe(0x004e4942);
  expect(28 + n + m).toBe(b.length);
  return { json, bin: b.subarray(28 + n, 28 + n + m) };
}

describe('a board as a scene (26.234)', () => {
  it('has the board and a part a component by its designator, in millimetres from the origin with the underside at 0', async () => {
    const doc = demo(), s = await boardScene(doc);
    expect(s.name).toBe('Demo');
    expect(s.parts.map((p) => `${p.kind} ${p.name}`)).toEqual(['board Demo PCB', 'component J1', 'component C1', 'component U1', 'component C2']);
    expect(s.parts[1]!.info).toMatchObject({ designator: 'J1', side: 'top' });
    expect(s.parts[0]!.meshes.map((m) => m.look)).toEqual(['face', 'face', 'laminate', 'copper']);
    expect(s.parts[0]!.meshes.map((m) => m.texture)).toEqual(['top', 'bottom', undefined, undefined]);
    const b = sceneBounds(s), t = boardThickness(doc);
    expect(s.thickness).toBeCloseTo(t, 6);
    // The demo board is 40 by 25 mm from its origin
    expect(b.min.map((v) => Math.abs(+v.toFixed(3)))).toEqual([0, 0, 0]);
    expect([b.max[0], b.max[1]].map((v) => +v.toFixed(3))).toEqual([40, 25]);
    expect(b.max[2]).toBeGreaterThan(t + 1);
    // Each face lies at its height, and every body stands on the top face or above
    const [top, bottom] = s.parts[0]!.meshes;
    expect(new Set(Array.from(top!.pos).filter((_, i) => i % 3 === 2).map((v) => +v.toFixed(4)))).toEqual(new Set([+t.toFixed(4)]));
    expect(new Set(Array.from(bottom!.pos).filter((_, i) => i % 3 === 2))).toEqual(new Set([0]));
    for (const p of s.parts.slice(1)) for (const m of p.meshes) for (let i = 2; i < m.pos.length; i += 3) expect(m.pos[i]!).toBeGreaterThanOrEqual(t - 1e-4);
    expect(s.triangles).toBe(tris(s));
    expect(s.notes).toEqual([]);
    expect(s.leftOut).toEqual([]);
  });

  it('drills the holes through the faces, a little wider than the plating that stands in them', async () => {
    const doc = demo();
    const holes = doc.prims.filter((p) => (p.kind === 'via' || (p.kind === 'pad' && p.layer === 74)) && p.hole > 0);
    const loops = drillOutlines(doc);
    expect(loops.length).toBe(holes.length);
    expect(loops.length).toBeGreaterThan(2);
    const h = holes[0]!;
    if (h.kind !== 'via' && h.kind !== 'pad') throw new Error('not a hole');
    const r = Math.hypot(loops[0]![0]!.x - h.at.x, loops[0]![0]!.y - h.at.y);
    expect(r / UNITS_PER_MM).toBeCloseTo(h.hole / 2 / UNITS_PER_MM + 0.02, 6);
    const drilled = await boardScene(doc), solid = await boardScene(doc, { holes: false });
    // More triangles in the faces and walls in the laminate with the holes cut; the plating is the same
    expect(drilled.parts[0]!.meshes[0]!.idx.length).toBeGreaterThan(solid.parts[0]!.meshes[0]!.idx.length);
    expect(drilled.parts[0]!.meshes[2]!.idx.length).toBeGreaterThan(solid.parts[0]!.meshes[2]!.idx.length);
    expect(drilled.parts[0]!.meshes[3]!.idx.length).toBe(solid.parts[0]!.meshes[3]!.idx.length);
    // No vertex of a drilled face lies inside a hole
    const top = drilled.parts[0]!.meshes[0]!, o = doc.board.origin;
    for (let i = 0; i < top.pos.length; i += 3) {
      const d = Math.hypot(top.pos[i]! - (h.at.x - o.x) / UNITS_PER_MM, top.pos[i + 1]! - (h.at.y - o.y) / UNITS_PER_MM);
      expect(d).toBeGreaterThan(h.hole / 2 / UNITS_PER_MM - 1e-3);
    }
  });

  it('takes the selected components alone, and the colours it is given', async () => {
    const doc = demo(), u1 = doc.components.find((c) => c.designator === 'U1')!.index;
    const s = await boardScene(doc, { components: new Set([u1]), colours: { top: [0.1, 0.2, 0.3, 1], copper: [0.9, 0.8, 0.1, 1] } });
    expect(s.parts.map((p) => p.name)).toEqual(['Demo PCB', 'U1']);
    expect(s.parts[0]!.meshes[0]!.colour).toEqual([0.1, 0.2, 0.3, 1]);
    expect(s.parts[0]!.meshes[3]!.colour.slice(0, 3)).toEqual([0.9, 0.8, 0.1]);
  });

  it('a body that shows a STEP model is written as the model\'s triangles; one whose model cannot be read as its plain body, and named', async () => {
    const doc = demo();
    const body = doc.prims.find((p): p is PcbBody => p.kind === 'body' && doc.components[p.component]?.designator === 'U1')!;
    const at = doc.components.find((c) => c.designator === 'U1')!.at;
    editBodyRecord(doc, body, (bag) => {
      bag.set('MODEL.MODELTYPE', '1'); bag.set('MODELID', '{0A0A0A0A-0000-4000-8000-000000000001}'); bag.set('MODEL.NAME', 'cyl.step');
      bag.set('MODEL.2D.X', `${at.x / 10000}mil`); bag.set('MODEL.2D.Y', `${at.y / 10000}mil`);
      bag.set('MODEL.3D.ROTX', '0'); bag.set('MODEL.3D.ROTY', '0'); bag.set('MODEL.3D.ROTZ', '0'); bag.set('MODEL.3D.DZ', '0mil');
    })!.apply();
    const plain = await boardScene(doc);
    expect(plain.leftOut).toEqual(['U1']);
    expect(standInWords(plain.leftOut)).toBe('The 3D model of U1 could not be read: its plain body is written in its place.');
    expect(standInWords(['U1', 'J2', 'U1'])).toBe('The 3D models of 2 parts (U1, J2) could not be read: their plain bodies are written in their place.');
    const text = primitiveStep({ kind: 'cylinder', r: 2, h: 3, edge: 0 }, 'Can', [0.7, 0.1, 0.1, 1], new Date(0));
    const data = new TextEncoder().encode(text);
    const s = await boardScene(doc, { models: new Map([['{0A0A0A0A-0000-4000-8000-000000000001}', { name: 'cyl.step', data, checksum: 'x' }]]) });
    expect(s.leftOut).toEqual([]);
    const u1 = s.parts.find((p) => p.name === 'U1')!, was = plain.parts.find((p) => p.name === 'U1')!;
    expect(tris(s, 'U1')).toBeGreaterThan(tris(plain, 'U1'));
    expect(u1.meshes.some((m) => Math.abs(m.colour[0] - 0.7) < 0.01 && Math.abs(m.colour[1] - 0.1) < 0.01)).toBe(true);
    // The cylinder stands on the board about the part's place: 4 mm across, 3 mm high
    const t = s.thickness, o = doc.board.origin, cx = (at.x - o.x) / UNITS_PER_MM, cy = (at.y - o.y) / UNITS_PER_MM;
    const can = u1.meshes.filter((m) => Math.abs(m.colour[0] - 0.7) < 0.01);
    let zMax = -Infinity, rMax = 0;
    for (const m of can) for (let i = 0; i < m.pos.length; i += 3) { zMax = Math.max(zMax, m.pos[i + 2]!); rMax = Math.max(rMax, Math.hypot(m.pos[i]! - cx, m.pos[i + 1]! - cy)); }
    expect(zMax).toBeCloseTo(t + 3, 3);
    expect(rMax).toBeCloseTo(2, 2);
    expect(was.meshes.length).toBeGreaterThan(0);
  });
});

describe('glTF (26.234)', () => {
  it('a .glb is the header, the JSON and the binary chunk, each at a multiple of four bytes', async () => {
    const s = await boardScene(demo());
    const { json, bin } = glb(await writeGlb(s));
    expect(json.asset).toEqual({ version: '2.0', generator: 'Konium Designer' });
    expect(json.buffers).toEqual([{ byteLength: bin.length }]);
    expect(bin.length % 4).toBe(0);
    for (const v of json.bufferViews) { expect(v.byteOffset % 4).toBe(0); expect(v.byteOffset + v.byteLength).toBeLessThanOrEqual(bin.length); }
    // The root turns Z up to Y up and scales millimetres to metres; a node a part
    const root = json.nodes[json.scenes[0].nodes[0]];
    expect(root).toMatchObject({ name: 'Demo', scale: [0.001, 0.001, 0.001] });
    expect(root.rotation.map((v: number) => +v.toFixed(6))).toEqual([-0.707107, 0, 0, 0.707107]);
    expect(root.children.map((i: number) => json.nodes[i].name)).toEqual(['Demo PCB', 'J1', 'C1', 'U1', 'C2']);
    expect(json.nodes[root.children[1]].extras).toMatchObject({ designator: 'J1', side: 'top' });
    expect(json.textures).toBeUndefined();
  });

  it('every primitive has its positions with their bounds, unit normals, and indices that stay inside', async () => {
    const s = await boardScene(demo());
    const { json, bin } = glb(await writeGlb(s));
    let triangles = 0;
    for (const mesh of json.meshes) for (const p of mesh.primitives) {
      const pos = json.accessors[p.attributes.POSITION], nrm = json.accessors[p.attributes.NORMAL], idx = json.accessors[p.indices];
      expect([pos.type, pos.componentType, nrm.type, nrm.count]).toEqual(['VEC3', 5126, 'VEC3', pos.count]);
      expect(json.bufferViews[pos.bufferView].target).toBe(34962);
      expect(json.bufferViews[idx.bufferView].target).toBe(34963);
      const view = (a: any) => json.bufferViews[a.bufferView];
      const f = new Float32Array(bin.buffer.slice(bin.byteOffset + view(pos).byteOffset, bin.byteOffset + view(pos).byteOffset + view(pos).byteLength));
      const n = new Float32Array(bin.buffer.slice(bin.byteOffset + view(nrm).byteOffset, bin.byteOffset + view(nrm).byteOffset + view(nrm).byteLength));
      for (let k = 0; k < 3; k++) {
        let lo = Infinity, hi = -Infinity;
        for (let i = k; i < f.length; i += 3) { lo = Math.min(lo, f[i]!); hi = Math.max(hi, f[i]!); }
        expect([pos.min[k], pos.max[k]]).toEqual([lo, hi]);
      }
      for (let i = 0; i < n.length; i += 3) expect(Math.hypot(n[i]!, n[i + 1]!, n[i + 2]!)).toBeCloseTo(1, 4);
      expect(idx.componentType).toBe(pos.count <= 65535 ? 5123 : 5125);
      const raw = bin.buffer.slice(bin.byteOffset + view(idx).byteOffset, bin.byteOffset + view(idx).byteOffset + view(idx).byteLength);
      const ix = idx.componentType === 5123 ? new Uint16Array(raw) : new Uint32Array(raw);
      expect(ix.length).toBe(idx.count);
      expect(idx.count % 3).toBe(0);
      expect(Math.max(...ix)).toBeLessThan(pos.count);
      triangles += idx.count / 3;
      expect(json.materials[p.material].doubleSided).toBe(true);
    }
    // (triangles without area are left out: none here)
    expect(triangles).toBe(s.triangles);
    // The plating is metal, the rest is not; colours are linear factors
    const metal = json.materials.filter((m: any) => m.pbrMetallicRoughness.metallicFactor === 1);
    expect(metal.length).toBe(1);
    const face = json.materials[json.meshes[0].primitives[0].material].pbrMetallicRoughness.baseColorFactor;
    const srgb = s.parts[0]!.meshes[0]!.colour;
    expect(face[1]).toBeCloseTo(((srgb[1] + 0.055) / 1.055) ** 2.4, 5);
  });

  it('with pictures: each face has its texture coordinates and its picture as a PNG in the file, cut at half alpha', async () => {
    const top = squares(64, 32, [20, 120, 40]), bottom = squares(32, 32, [20, 40, 120]);
    const s = await boardScene(demo(), { textures: { top, bottom } });
    const { json, bin } = glb(await writeGlb(s));
    expect(json.images.map((i: any) => [i.name, i.mimeType])).toEqual([['Demo top face', 'image/png'], ['Demo bottom face', 'image/png']]);
    expect(json.samplers).toEqual([{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }]);
    const prims = json.meshes[0].primitives;
    expect(prims.map((p: any) => 'TEXCOORD_0' in p.attributes)).toEqual([true, true, false, false]);
    const m0 = json.materials[prims[0].material];
    expect(m0).toMatchObject({ name: 'top face', alphaMode: 'MASK', alphaCutoff: 0.5, pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], baseColorTexture: { index: 0 } } });
    expect(json.materials[prims[1].material].pbrMetallicRoughness.baseColorTexture).toEqual({ index: 1 });
    // The picture's bytes are a PNG of its size
    const v = json.bufferViews[json.images[0].bufferView], png = bin.subarray(v.byteOffset, v.byteOffset + v.byteLength);
    expect(Array.from(png.subarray(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect([new DataView(png.buffer, png.byteOffset).getUint32(16), new DataView(png.buffer, png.byteOffset).getUint32(20)]).toEqual([64, 32]);
    // Texture coordinates are shares of the picture: 0 at the board's far edge in Y (the picture's first row)
    const uv = json.accessors[prims[0].attributes.TEXCOORD_0], pos = json.accessors[prims[0].attributes.POSITION];
    const at = (a: any) => new Float32Array(bin.buffer.slice(bin.byteOffset + json.bufferViews[a.bufferView].byteOffset, bin.byteOffset + json.bufferViews[a.bufferView].byteOffset + json.bufferViews[a.bufferView].byteLength));
    const U = at(uv), P = at(pos);
    for (let i = 0; i < pos.count; i++) { expect(U[i * 2]!).toBeCloseTo(P[i * 3]! / 40, 4); expect(U[i * 2 + 1]!).toBeCloseTo(1 - P[i * 3 + 1]! / 25, 4); }
  });

  it('a .gltf is the same in text, its data inside it', async () => {
    const s = await boardScene(demo(), { textures: { top: squares(16, 16, [1, 2, 3]) } });
    const text = new TextDecoder().decode(await writeGltf(s)), json = JSON.parse(text);
    const uri: string = json.buffers[0].uri;
    expect(uri.startsWith('data:application/octet-stream;base64,')).toBe(true);
    expect(atob(uri.slice(uri.indexOf(',') + 1)).length).toBe(json.buffers[0].byteLength);
    expect(json.meshes.length).toBe(glb(await writeGlb(s)).json.meshes.length);
    expect((await scene3dFile(demo(), 'gltf')).name).toBe('Demo.gltf');
    expect((await scene3dFile(demo(), 'glb')).name).toBe('Demo.glb');
  });
});

describe('a PNG from pixels (26.234)', () => {
  it('has its signature, its header and its rows, each chunk with its check', async () => {
    const t = squares(10, 6, [200, 100, 50]);
    const png = await encodePng(t.rgba, t.width, t.height), dv = new DataView(png.buffer, png.byteOffset, png.byteLength);
    expect(Array.from(png.subarray(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const chunks: { type: string; data: Uint8Array }[] = [];
    for (let at = 8; at < png.length;) {
      const n = dv.getUint32(at), type = String.fromCharCode(...png.subarray(at + 4, at + 8));
      expect(dv.getUint32(at + 8 + n)).toBe(crc32(png.subarray(at + 4, at + 8 + n)));
      chunks.push({ type, data: png.subarray(at + 8, at + 8 + n) });
      at += 12 + n;
    }
    expect(chunks.map((c) => c.type)).toEqual(['IHDR', 'IDAT', 'IEND']);
    expect(Array.from(chunks[0]!.data)).toEqual([0, 0, 0, 10, 0, 0, 0, 6, 8, 6, 0, 0, 0]);
    const raw = inflateRawSync(chunks[1]!.data.subarray(2));
    expect(raw.length).toBe((10 * 4 + 1) * 6);
    for (let y = 0; y < 6; y++) { expect(raw[y * 41]).toBe(0); expect(Array.from(raw.subarray(y * 41 + 1, y * 41 + 41))).toEqual(Array.from(t.rgba.subarray(y * 40, y * 40 + 40))); }
    await expect(encodePng(new Uint8Array(8), 4, 4)).rejects.toThrow();
  });
});

describe('VRML (26.234)', () => {
  it('is a VRML 97 file with a named Transform a part and a face set a mesh, in the unit asked', async () => {
    const s = await boardScene(demo());
    const text = new TextDecoder().decode(writeVrml(s));
    expect(text.startsWith('#VRML V2.0 utf8\n# Konium Designer: Demo\n# Units: millimetres, from the board\'s origin; Z up, the board\'s underside at 0\n')).toBe(true);
    expect([...text.matchAll(/^DEF (\S+) Transform \{/gm)].map((m) => m[1])).toEqual(['Demo_PCB', 'J1', 'C1', 'U1', 'C2']);
    expect((text.match(/geometry IndexedFaceSet/g) ?? []).length).toBe(s.parts.reduce((n, p) => n + p.meshes.length, 0));
    const faces = [...text.matchAll(/coordIndex \[\n([^\]]*)\]/g)].reduce((n, m) => n + m[1]!.split(',').filter((x) => x.trim()).length, 0);
    expect(faces).toBe(s.triangles);
    expect(text).not.toContain('PixelTexture');
    expect(text).not.toContain('NaN');
    // The brackets and braces close
    for (const [a, b] of [['{', '}'], ['[', ']']]) expect(text.split(a!).length).toBe(text.split(b!).length);
    // In tenths of an inch every length is 2.54 times smaller: the board is 15.748 by 9.8425
    const tenths = new TextDecoder().decode(writeVrml(s, { unit: 'tenths' }));
    expect(tenths).toContain('# Units: tenths of an inch');
    const first = (t: string) => { const nums = [...t.slice(t.indexOf('coord Coordinate')).matchAll(/-?\d+(?:\.\d+)?/g)].slice(0, 300).map((m) => +m[0]); return Math.max(...nums.filter((_, i) => i % 3 === 0)); };
    expect(first(tenths)).toBeCloseTo(first(text) / 2.54, 3);
    expect(new TextDecoder().decode(writeVrml(s, { unit: 'm' }))).toContain('0.04 0.025');
  });

  it('a face with a picture has it inside the file, smaller, from its bottom row up, and its colour for readers without pictures', async () => {
    const top = squares(64, 32, [20, 120, 40]);
    top.rgba.set([255, 0, 0, 255], 0);                           // the first pixel of the top row, red
    top.rgba.set([0, 0, 255, 255], (31 * 64) * 4);               // the first pixel of the bottom row, blue
    const s = await boardScene(demo(), { textures: { top }, colours: { top: [0.2, 0.4, 0.6, 1] } });
    const text = new TextDecoder().decode(writeVrml(s, { maxTexture: 64 }));
    expect((text.match(/texture PixelTexture/g) ?? []).length).toBe(1);
    const m = /image 64 32 3\n((?:\s+0x[0-9A-F ]+x?[0-9A-Fx ]*\n)+)/.exec(text)!;
    const px = m[1]!.trim().split(/\s+/);
    expect(px.length).toBe(64 * 32);
    expect([px[0], px[31 * 64]]).toEqual(['0x0000FF', '0xFF0000']);
    expect(text).toContain('diffuseColor 0.2 0.4 0.6');
    expect(text).toContain('texCoord TextureCoordinate');
    // Made smaller by whole steps: 64 by 32 at 16 a side at most is 16 by 8
    const small = shrunk(top, 16);
    expect([small.width, small.height, small.rgb.length]).toEqual([16, 8, 16 * 8 * 3]);
    // …and a pixel that is see-through (a hole) counts for nothing in the mean
    const holed = squares(4, 4, [10, 20, 30]);
    holed.rgba.fill(0, 0, 4);
    for (let i = 1; i < 16; i++) holed.rgba.set([90, 90, 90, 255], i * 4);
    expect(Array.from(shrunk(holed, 1).rgb)).toEqual([90, 90, 90]);
  });
});

describe('where the two exports are offered (26.234)', () => {
  it('File › Export has glTF 3D and VRML 3D; the Output Job and the command line have them as kinds that write files', () => {
    expect(commands.get('file.exportGltf')?.label).toBe('glTF 3D');
    expect(commands.get('file.exportVrml')?.label).toBe('VRML 3D');
    const types = JOB_KINDS.find((k) => k.category === 'Export')!.types.map((t) => t[0]);
    expect(types).toEqual(expect.arrayContaining(['ExportSTEP', 'ExportVRML', 'ExportGLTF']));
    expect(FILE_TYPES.has('ExportVRML') && FILE_TYPES.has('ExportGLTF')).toBe(true);
    expect(OUTPUT_KINDS.gltf).toEqual({ type: 'ExportGLTF', name: 'Export glTF', category: 'Export' });
    expect(OUTPUT_KINDS.vrml).toEqual({ type: 'ExportVRML', name: 'Export VRML', category: 'Export' });
  });
});
