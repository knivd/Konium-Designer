/**
 * A board as a scene of named parts made of triangles: what File › Export writes as glTF and
 * VRML. It is the board 3D Layout Mode shows, built from the same pieces: the board with its
 * cut-outs and its holes drilled, its two faces carrying their pictures (copper under the solder
 * mask, the open pads, the silkscreen) where the caller has painted them, the plating in the
 * holes, and each component as a part named by its designator, an extruded body as its
 * extrusion and a STEP model as its own triangles in its own colours.
 *
 * Millimetres from the board's origin, Z up, the board's underside at 0: the frame of the STEP
 * export, so a board exported both ways lands in the same place.
 *
 * A board that folds (rigid-flex) is written flat and its holes are not cut into the faces
 * (their pictures show them): said in `notes`.
 */
import type { Vec2 } from '../../core/geom';
import { UNITS_PER_MM } from '../../core/units';
import { L } from '../../model/layers';
import { slotEnds, type PcbDocument } from '../../model/pcb';
import { bodyMesh, buildBoardModel, type Mesh, type RGBA } from '../../render/gl3d/boardModel';
import { bodyTransform, loadModel, placedMeshes, type ModelFiles } from '../../render/gl3d/stepBodies';
import { hexRgb, sideLook, VIEW3D_DEFAULT } from '../../core/view3d';

/** A face's picture: 8-bit red, green, blue and alpha, rows from the top (the board's far edge in Y first). */
export interface SceneTexture { width: number; height: number; rgba: Uint8Array }
/** What a mesh is made of, for the formats that tell metal from plastic. */
export type SceneLook = 'face' | 'laminate' | 'copper' | 'body' | 'wire';
export interface SceneMesh {
  pos: Float32Array; nrm: Float32Array; uv: Float32Array | null; idx: Uint32Array;
  colour: RGBA; look: SceneLook;
  /** A face of the board: the picture it carries, when the scene has one (its colour is then what a reader without pictures shows). */
  texture?: 'top' | 'bottom';
}
export interface ScenePart {
  name: string; kind: 'board' | 'component' | 'body' | 'wires';
  meshes: SceneMesh[];
  /** A component: what it is on the board. */
  info?: { designator: string; footprint: string; comment: string; side: 'top' | 'bottom' };
}
export interface Scene3D {
  name: string;
  /** Millimetres. */
  thickness: number;
  parts: ScenePart[];
  textures: { top?: SceneTexture; bottom?: SceneTexture };
  /** Parts whose 3D model could not be read: their stand-in extrusion is written in its place. */
  leftOut: string[];
  /** What the scene leaves out or simplifies, in whole sentences. */
  notes: string[];
  triangles: number;
}

export interface SceneOptions {
  /** The models of the bodies that show a STEP file (embedded, and linked ones that were found). */
  models?: ModelFiles;
  /** Only these components' bodies (all when absent). */
  components?: Set<number>;
  /** Holes drilled through the board (as by default). */
  holes?: boolean;
  textures?: { top?: SceneTexture; bottom?: SceneTexture };
  /** Colours where the 3D view's are wanted: the laminate at the board's edge, the plating, each face where it has no picture. */
  colours?: { core?: RGBA; copper?: RGBA; top?: RGBA; bottom?: RGBA };
  name?: string;
}

const rgbOf = (hex: string): RGBA => { const [r, g, b] = hexRgb(hex); return [r / 255, g / 255, b / 255, 1]; };
/** The plating takes a little of the hole: the laminate is drilled this much wider than the finished hole, so the two walls do not lie in one another (mm). */
const PLATING = 0.02;

/** The holes through the board as outlines (board units): round ones as the plating's polygons, slots as stadiums. */
export function drillOutlines(doc: PcbDocument): Vec2[][] {
  const out: Vec2[][] = [];
  const grow = PLATING * UNITS_PER_MM;
  for (const p of doc.prims) {
    const hole = p.kind === 'via' ? p.hole : p.kind === 'pad' && p.layer === L.MULTI ? p.hole : 0;
    if (!hole || (p.kind !== 'via' && p.kind !== 'pad')) continue;
    // (the count and the start of the plating's own polygon in the board model, so the two fit)
    const r = hole / 2, seg = r / UNITS_PER_MM > 0.6 ? 20 : 10, rr = r + grow;
    const ends = p.kind === 'pad' ? slotEnds(p) : null;
    if (!ends) { out.push(Array.from({ length: seg }, (_, i) => ({ x: p.at.x + rr * Math.cos((i / seg) * 2 * Math.PI), y: p.at.y + rr * Math.sin((i / seg) * 2 * Math.PI) }))); continue; }
    const [a, b] = ends, dir = Math.atan2(b.y - a.y, b.x - a.x), half = seg / 2;
    const loop: Vec2[] = [];
    for (let i = 0; i <= half; i++) { const t = dir - Math.PI / 2 + (i / half) * Math.PI; loop.push({ x: b.x + rr * Math.cos(t), y: b.y + rr * Math.sin(t) }); }
    for (let i = 0; i <= half; i++) { const t = dir + Math.PI / 2 + (i / half) * Math.PI; loop.push({ x: a.x + rr * Math.cos(t), y: a.y + rr * Math.sin(t) }); }
    out.push(loop);
  }
  return out;
}

const triangles = (m: { idx: Uint32Array }): number => m.idx.length / 3;

/** A name no other part has: the designator, or with a number after it where two parts share one. */
function unique(used: Map<string, number>, name: string): string {
  const n = (used.get(name) ?? 0) + 1;
  used.set(name, n);
  return n === 1 ? name : `${name} (${n})`;
}

export async function boardScene(doc: PcbDocument, o: SceneOptions = {}): Promise<Scene3D> {
  const name = o.name ?? doc.name.replace(/\.(pcbdoc|pcblib)$/i, '');
  const notes: string[] = [], leftOut: string[] = [];
  const holes = o.holes === false ? [] : drillOutlines(doc);
  const model = buildBoardModel(doc, { core: o.colours?.core, copper: o.colours?.copper, routeCuts: holes.length ? holes : undefined });
  if (model.fold) notes.push('The board bends (rigid-flex): it is written flat, and its holes are shown by the pictures of its faces and not cut into them.');
  const origin = doc.board.origin;
  const dx = (model.centre.x - origin.x) / UNITS_PER_MM, dy = (model.centre.y - origin.y) / UNITS_PER_MM;
  /** From the 3D view's frame (millimetres from the board's middle) to the file's (from the board's origin). */
  const moved = (m: Mesh, look: SceneLook, colour: RGBA = m.colour): SceneMesh => {
    const pos = new Float32Array(m.pos.length);
    for (let i = 0; i < pos.length; i += 3) { pos[i] = m.pos[i]! + dx; pos[i + 1] = m.pos[i + 1]! + dy; pos[i + 2] = m.pos[i + 2]!; }
    return { pos, nrm: m.nrm, uv: m.uv, idx: m.idx, colour, look, texture: m.texture === 'top' || m.texture === 'bottom' ? m.texture : undefined };
  };
  const look0 = { top: rgbOf(sideLook(VIEW3D_DEFAULT, 'top').laminate), bottom: rgbOf(sideLook(VIEW3D_DEFAULT, 'bottom').laminate) };
  const parts: ScenePart[] = [];

  // The board: its two faces, its edge and the walls of its holes in the laminate, the plating
  const board: SceneMesh[] = [];
  // (the model's meshes in their order: the top face, the bottom face, the edge, the plating)
  let plain = 0;
  for (const m of model.meshes) {
    const face = m.texture === 'top' || m.texture === 'bottom' ? m.texture : null;
    const which = face ? -1 : plain++;
    if (!m.idx.length || m.texture === 'single') continue;
    // (a face keeps its plain colour beside its picture, for the readers that pass pictures over)
    if (face) board.push(moved(m, 'face', o.colours?.[face] ?? look0[face]));
    else board.push(moved(m, which === 0 ? 'laminate' : 'copper', [m.colour[0], m.colour[1], m.colour[2], 1]));
  }
  if (board.length) parts.push({ name: `${name} PCB`, kind: 'board', meshes: board });

  // The components: each a part, its bodies and models together
  const keep = (c: number) => !o.components || o.components.has(c);
  const used = new Map<string, number>([[`${name} PCB`, 1]]);
  const byComp = new Map<number, SceneMesh[]>();
  const free: SceneMesh[][] = [];
  const reading = new Map<string, ReturnType<typeof loadModel>>();
  for (const b of model.bodies) {
    if (b.component !== 0xffff && !keep(b.component)) continue;
    if (b.component === 0xffff && o.components) continue;
    let meshes: SceneMesh[] | null = null;
    if (b.step) {
      const f = o.models?.get(b.step.modelId);
      if (f) {
        const key = `${b.step.modelId}:${f.checksum}:${f.data.length}`;
        if (!reading.has(key)) reading.set(key, loadModel(key, f.data).catch(() => null));
        const m = await reading.get(key)!;
        if (m && m.meshes.length) meshes = placedMeshes(b.step, m, bodyTransform(b.step, m, model.centre, model.thickness)).map((x) => moved(x, 'body'));
      }
      if (!meshes) leftOut.push(doc.components[b.component]?.designator ?? b.step.name);
    }
    meshes ??= [moved(bodyMesh(b), 'body')];
    if (b.component === 0xffff) free.push(meshes);
    else byComp.set(b.component, [...(byComp.get(b.component) ?? []), ...meshes]);
  }
  const comments = new Map<number, string>();
  for (const p of doc.prims) if (p.kind === 'text' && p.isComment && p.component !== 0xffff && !comments.has(p.component)) comments.set(p.component, p.text);
  for (const [c, meshes] of [...byComp].sort((a, b) => a[0] - b[0])) {
    const comp = doc.components[c];
    const des = comp?.designator || `Component ${c}`;
    parts.push({
      name: unique(used, des), kind: 'component', meshes,
      info: comp ? { designator: comp.designator, footprint: comp.pattern, comment: comments.get(c) ?? comp.bag.get('COMMENT') ?? '', side: comp.layer === L.BOTTOM ? 'bottom' : 'top' } : undefined,
    });
  }
  free.forEach((meshes, i) => parts.push({ name: unique(used, `Body ${i + 1}`), kind: 'body', meshes }));
  const wires = (model.wires ?? []).filter((m) => m.idx.length).map((m) => moved(m, 'wire'));
  if (wires.length && !o.components) parts.push({ name: unique(used, 'Wire links'), kind: 'wires', meshes: wires });

  return {
    name, thickness: model.thickness, parts, textures: { top: o.textures?.top, bottom: o.textures?.bottom }, leftOut: [...new Set(leftOut)], notes,
    triangles: parts.reduce((n, p) => n + p.meshes.reduce((k, m) => k + triangles(m), 0), 0),
  };
}

/** The smallest box about a scene (millimetres). */
export function sceneBounds(s: Scene3D): { min: [number, number, number]; max: [number, number, number] } {
  const min: [number, number, number] = [Infinity, Infinity, Infinity], max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const p of s.parts) for (const m of p.meshes) for (let i = 0; i < m.pos.length; i++) { const k = i % 3 as 0 | 1 | 2, v = m.pos[i]!; if (v < min[k]) min[k] = v; if (v > max[k]) max[k] = v; }
  return { min, max };
}
