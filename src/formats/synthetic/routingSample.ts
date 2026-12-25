/**
 * A board to try the Smart Router on (Tools › Smart Router, 26.193): the Layout Planner's example
 * board (a small USB sensor node of 50 × 30 mm on two layers: Konium's own, drawn in
 * layoutSample.ts) with its parts placed and nothing routed. The parts are put where they stand by
 * the planner's own placer, from a plan written here as a model writes one.
 */
import { LAYOUT } from '../../ai/jobs';
import { readPcbDoc, writePcbDoc } from '../altium/pcbdoc';
import { planOnBoard } from '../../model/layoutPlan';
import { placeByPlan } from '../../model/planPlace';
import { moveComponentsEach, replaceRecords } from '../../model/pcbEdit';
import type { PcbDocument, PcbText } from '../../model/pcb';
import { layoutSampleBytes } from './layoutSample';
import type { BBox, Vec2 } from '../../core/geom';
import { mm } from '../../core/units';
import { rectPoly } from '../../model/drc';
import { L } from '../../model/layerNames';
import type { PcbPad, PcbTrack } from '../../model/pcb';
import { textInk } from '../../model/textShapes';
import { encodeText } from '../altium/pcbdoc';

const bboxOf = (pts: Vec2[]): BBox => ({ minX: Math.min(...pts.map((p) => p.x)), minY: Math.min(...pts.map((p) => p.y)), maxX: Math.max(...pts.map((p) => p.x)), maxY: Math.max(...pts.map((p) => p.y)) });
const primBox = (p: PcbPad | PcbTrack): BBox => bboxOf(p.kind === 'pad' ? rectPoly(p.at, p.top.w, p.top.h, p.rotation) : [p.a, p.b]);

export const ROUTING_SAMPLE = { name: 'Routing Example.PcbDoc' };

/** The example board's layout, as a plan: the supply at the left, the microcontroller in the middle, the sensor top right, the debug header at the bottom. */
export const LAYOUT_SAMPLE_PLAN = {
  summary: 'A small USB sensor node: power comes in at the left, the microcontroller sits in the middle, the sensor away from the regulator, the headers at the edges.',
  groups: [
    { name: 'USB input and regulator', why: 'The cable\'s power comes in here and is regulated before it goes on.', parts: ['J1', 'U1', 'C1', 'C2'], main: 'J1', x: 0.12, y: 0.5, side: 'top' },
    { name: 'Microcontroller', why: 'The microcontroller with its decoupling, crystal and reset.', parts: ['U2', 'C3', 'C4', 'C5', 'C6', 'Y1', 'C7', 'C8', 'R1'], main: 'U2', x: 0.5, y: 0.5, side: 'top' },
    { name: 'Sensor', why: 'The sensor with its pull-ups, away from the regulator\'s heat.', parts: ['U3', 'C9', 'R2', 'R3'], main: 'U3', x: 0.78, y: 0.82, side: 'top' },
    { name: 'Debug and indicator', why: 'The debug header and the LED, where they can be reached.', parts: ['J3', 'D1', 'R4'], main: 'J3', x: 0.62, y: 0.1, side: 'top' },
    { name: 'UART header', why: 'Fixed at the right edge.', parts: ['J2'], main: 'J2', x: 0.94, y: 0.5, side: 'top' },
  ],
  edges: [{ part: 'J1', edge: 'left', along: 0.5, why: 'The USB cable plugs in from the left.' }, { part: 'J3', edge: 'bottom', along: 0.6, why: 'The debug probe plugs in from below.' }],
  near: [
    { part: 'C1', to: 'U1-3', mm: 3 }, { part: 'C2', to: 'U1-2', mm: 3 }, { part: 'C3', to: 'U2-1', mm: 2 }, { part: 'C4', to: 'U2-17', mm: 2 }, { part: 'C5', to: 'U2-32', mm: 2 },
    { part: 'C6', to: 'U2-5', mm: 2 }, { part: 'Y1', to: 'U2-2', mm: 5 }, { part: 'C7', to: 'Y1', mm: 3 }, { part: 'C8', to: 'Y1', mm: 3 }, { part: 'R1', to: 'U2-4', mm: 5 },
    { part: 'C9', to: 'U3-1', mm: 2 }, { part: 'R4', to: 'D1', mm: 4 },
  ],
  apart: [{ a: 'U1', b: 'U3', mm: 15 }],
  clear: [{ part: 'J1', mm: 1 }],
  notes: [],
};

/** The example board with its parts placed by that plan. */
export async function routingSampleDoc(): Promise<PcbDocument> {
  const doc = readPcbDoc(layoutSampleBytes(), ROUTING_SAMPLE.name);
  const plan = LAYOUT.check(LAYOUT_SAMPLE_PLAN, { board: '', brief: '', parts: doc.components.map((c) => c.designator), previous: '', result: '', remarks: '' });
  const on = planOnBoard(doc, plan, 'unlocked');
  if (on) {
    const r = await placeByPlan(doc, plan, on, 'unlocked');
    if (r.moves.length) moveComponentsEach(doc, r.moves).apply();
  }
  setDesignators(doc);
  return doc;
}

/** Each part's designator set upright beside it, where it stands clear of the pads, the lines and the designators already set. */
function setDesignators(doc: PcbDocument): void {
  type Box = { x0: number; y0: number; x1: number; y1: number };
  const gap = mm(0.18), taken: Box[] = [], edge = bboxOf(doc.board.vertices.map((v) => v.p)), texts = doc.prims.filter((p): p is PcbText => p.kind === 'text' && p.isDesignator);
  const put = (b: BBox, by = 0) => taken.push({ x0: b.minX - by, y0: b.minY - by, x1: b.maxX + by, y1: b.maxY + by });
  for (const p of doc.prims) {
    if (p.kind === 'pad') put(primBox(p), mm(0.05));
    else if (p.kind === 'track' && p.layer === L.TOP_OVERLAY) put({ minX: Math.min(p.a.x, p.b.x), minY: Math.min(p.a.y, p.b.y), maxX: Math.max(p.a.x, p.b.x), maxY: Math.max(p.a.y, p.b.y) }, p.width / 2);
  }
  const free = (b: BBox) => b.minX > edge.minX + mm(0.3) && b.maxX < edge.maxX - mm(0.3) && b.minY > edge.minY + mm(0.3) && b.maxY < edge.maxY - mm(0.3)
    && !taken.some((t) => b.minX - gap < t.x1 && b.maxX + gap > t.x0 && b.minY - gap < t.y1 && b.maxY + gap > t.y0);
  const edits: Parameters<typeof replaceRecords>[1] = [];
  // The big parts last: theirs have room
  const own = (t: PcbText) => bboxOf(doc.prims.filter((p): p is PcbPad | PcbTrack => (p.kind === 'pad' || p.kind === 'track') && p.component === t.component).flatMap((p) => { const b = primBox(p); return [{ x: b.minX, y: b.minY }, { x: b.maxX, y: b.maxY }]; }));
  const list = texts.map((t) => ({ t, b: own(t) })).sort((p, q) => (p.b.maxX - p.b.minX) * (p.b.maxY - p.b.minY) - (q.b.maxX - q.b.minX) * (q.b.maxY - q.b.minY));
  for (const { t, b } of list) {
    const height = mm(0.7), rec = (at: Vec2) => encodeText({ layer: t.layer, at, height, text: t.text, rotation: 0, component: t.component, isDesignator: true });
    const ink = textInk({ ...t, at: { x: 0, y: 0 }, height, rotation: 0 }, doc); if (!ink) continue;
    const o = bboxOf(ink.box), w = o.maxX - o.minX, h = o.maxY - o.minY, cx = (b.minX + b.maxX - w) / 2, cy = (b.minY + b.maxY - h) / 2;
    let found: Vec2 | null = null;
    for (let d = mm(0.2); !found && d < mm(4); d += mm(0.1)) {
      for (const [x, y] of [[cx, b.maxY + d], [cx, b.minY - d - h], [b.maxX + d, cy], [b.minX - d - w, cy], [b.minX, b.maxY + d], [b.maxX - w, b.maxY + d], [b.minX, b.minY - d - h], [b.maxX - w, b.minY - d - h], [b.maxX + d, b.maxY - h], [b.maxX + d, b.minY], [b.minX - d - w, b.maxY - h], [b.minX - d - w, b.minY]] as const) {
        if (free({ minX: x, minY: y, maxX: x + w, maxY: y + h })) { found = { x: Math.round(x), y: Math.round(y) }; break; }
      }
    }
    if (!found) continue;
    put({ minX: found.x, minY: found.y, maxX: found.x + w, maxY: found.y + h });
    edits.push({ storage: t.src.storage, index: t.src.index, after: rec({ x: found.x - o.minX, y: found.y - o.minY }) });
  }
  replaceRecords(doc, edits).apply();
}

export const routingSampleBytes = async (): Promise<Uint8Array> => writePcbDoc(await routingSampleDoc());
