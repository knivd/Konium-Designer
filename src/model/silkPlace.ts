/**
 * The designators of a board where they can be read: each beside its part, clear of pads, holes, the parts' own outlines and
 * each other, and inside the board's edge; one with no such place smaller, and at worst where it covers the least. Pure: the
 * board's records are changed by the Change that comes back.
 */
import type { BBox, Vec2 } from '../core/geom';
import type { Change } from '../core/undo';
import { TEXT, put } from '../formats/altium/pcbLayouts';
import { strokeBox, strokeStyle } from '../formats/gerber/stroke';
import { mm } from '../core/units';
import { L, type LayerId } from './layers';
import { NO_NET, type PcbDocument, type PcbText } from './pcb';
import { partFacts } from './layoutPlan';
import { addPrimRecords, replaceRecords } from './pcbEdit';
import { encodeText } from '../formats/altium/pcbdoc';

export interface Tidied { change: Change; /** Designators that are closer to something than is good wherever they go; of those, the ones that would be printed over it. */ crowded: string[]; over: string[] }
const hit = (a: BBox, b: BBox, gap = 0): number => { const x = Math.min(a.maxX, b.maxX + gap) - Math.max(a.minX, b.minX - gap), y = Math.min(a.maxY, b.maxY + gap) - Math.max(a.minY, b.minY - gap); return x > 0 && y > 0 ? x * y : 0; };
const around = (pts: Vec2[], r = 0): BBox => ({ minX: Math.min(...pts.map((p) => p.x)) - r, minY: Math.min(...pts.map((p) => p.y)) - r, maxX: Math.max(...pts.map((p) => p.x)) + r, maxY: Math.max(...pts.map((p) => p.y)) + r });
const GAP = mm(0.2);

/** What a text on one side of the board must keep off: pads and holes, what is drawn there already, vias where it can be. */
class Field {
  readonly pads: BBox[] = []; readonly lines: BBox[] = []; readonly texts: BBox[] = []; readonly vias: BBox[] = [];
  constructor(doc: PcbDocument, readonly layer: LayerId, readonly frame: BBox, readonly parts: Map<number, BBox>) {
    const top = layer === L.TOP_OVERLAY;
    for (const p of doc.prims) {
      if (p.kind === 'pad') {
        if (p.layer === (top ? L.BOTTOM : L.TOP)) continue;
        const quarter = Math.abs((((p.rotation % 180) + 180) % 180) - 90) < 1, w0 = Math.max(p.top.w, p.hole), h0 = Math.max(p.top.h, p.hole), m = Math.max(w0, h0), w = p.rotation % 90 !== 0 ? m : quarter ? h0 : w0, h = p.rotation % 90 !== 0 ? m : quarter ? w0 : h0;
        if (p.component === NO_NET && p.hole >= Math.max(p.top.w, p.top.h)) { this.pads.push(around([p.at], p.hole)); continue; } // (a screw's hole: its head hides what is beside it)
        this.pads.push({ minX: p.at.x - w / 2, minY: p.at.y - h / 2, maxX: p.at.x + w / 2, maxY: p.at.y + h / 2 });
      } else if (p.kind === 'via') this.vias.push(around([p.at], p.diameter / 2));
      else if (!('layer' in p) || p.layer !== layer) continue;
      else if (p.kind === 'arc') this.lines.push(around([p.c], p.r + p.width / 2));
      else if (p.kind === 'track') { // (a slanting line as the squares along it, so that a box's inside stays free)
        const n = p.a.x === p.b.x || p.a.y === p.b.y ? 1 : Math.max(1, Math.ceil(Math.hypot(p.b.x - p.a.x, p.b.y - p.a.y) / mm(0.5))), at = (k: number): Vec2 => ({ x: p.a.x + (p.b.x - p.a.x) * k / n, y: p.a.y + (p.b.y - p.a.y) * k / n });
        for (let k = 0; k < n; k++) this.lines.push(around([at(k), at(k + 1)], p.width / 2));
      } else if (p.kind === 'fill') this.lines.push(around([p.a, p.b])); else if (p.kind === 'region') this.lines.push(around(p.outline));
    }
  }
  inside(b: BBox): boolean { const f = this.frame, e = mm(0.4); return b.minX >= f.minX + e && b.maxX <= f.maxX - e && b.minY >= f.minY + e && b.maxY <= f.maxY - e; }
  /** What covering costs there (0: nothing is covered), beyond the parts' own areas. */
  cost(b: BBox, own = -1): number {
    let c = 0; for (const p of this.pads) c += hit(b, p, mm(0.16)); for (const l of this.lines) c += hit(b, l, mm(0.12)); for (const x of this.texts) c += hit(b, x, mm(0.15)); c *= 1e-3;
    for (const x of this.texts) c += hit(b, x, mm(0.7)) * 5e-5; for (const v of this.vias) c += hit(b, v) * 1e-5; for (const [k, x] of this.parts) if (k !== own) c += hit(b, x) * 1e-4; return c;
  }
  /** Nearer to a pad than a board house lets ink be, or on what is drawn there. */
  over(b: BBox): boolean { return this.pads.some((p) => hit(b, p, mm(0.151)) > 0) || this.lines.some((l) => hit(b, l, mm(0.101)) > 0) || this.texts.some((x) => hit(b, x, mm(0.101)) > 0); }
  covers(b: BBox): boolean { return this.pads.some((p) => hit(b, p, mm(0.16)) > 0) || this.lines.some((l) => hit(b, l, mm(0.12)) > 0) || this.texts.some((x) => hit(b, x, mm(0.15)) > 0); }
}
const fieldsOf = (doc: PcbDocument): Map<LayerId, Field> => { const facts = partFacts(doc), frame = around(doc.board.outline), side = (bottom: boolean) => new Map(facts.flatMap((f) => (f.box && f.bottom === bottom ? [[f.index, f.box] as [number, BBox]] : []))); return new Map([[L.TOP_OVERLAY, new Field(doc, L.TOP_OVERLAY, frame, side(false))], [L.BOTTOM_OVERLAY, new Field(doc, L.BOTTOM_OVERLAY, frame, side(true))]]); };

/** The texts that belong to no part: what is written beside them keeps off. */
function written(doc: PcbDocument, fields: Map<LayerId, Field>): void { for (const p of doc.prims) if (p.kind === 'text' && !p.hidden && p.text && !p.isDesignator && !p.isComment) fields.get(p.layer)?.texts.push(around(strokeBox(p.text, p.at, p.height, p.rotation, p.mirrored, strokeStyle(p)))); }

export function tidyDesignators(doc: PcbDocument, o: { height?: number; line?: number; least?: number; /** Those that would be printed over something stay where they are (the caller hides them) and take no room. */ leave?: boolean } = {}): Tidied {
  const sizes = [...new Set([o.height ?? mm(1), o.least ?? mm(0.8)])], line = o.line ?? mm(0.15), fields = fieldsOf(doc), crowded: string[] = [], over: string[] = [];
  const texts = doc.prims.filter((p): p is PcbText => p.kind === 'text' && p.component !== NO_NET && p.isDesignator && !p.hidden && fields.has(p.layer));
  const edited = (t: PcbText, at: Vec2, height: number, rotation: number) => { const rec = doc.streams.get(t.src.storage)!.records[t.src.index]!, subs = rec.subs.map((x) => x.slice()); put(subs[0]!, TEXT.x, Math.round(at.x)); put(subs[0]!, TEXT.y, Math.round(at.y)); put(subs[0]!, TEXT.height, height); put(subs[0]!, TEXT.strokeWidth, line); put(subs[0]!, TEXT.rotation, rotation); return { tag: rec.tag, subs }; };
  const edits: { storage: string; index: number; after: ReturnType<typeof edited> }[] = [], area = (t: PcbText) => { const b = fields.get(t.layer)!.parts.get(t.component); return b ? (b.maxX - b.minX) * (b.maxY - b.minY) : 0; };
  written(doc, fields);
  // The small parts first: they have the fewest places
  for (const t of [...texts].sort((a, b) => area(a) - area(b))) {
    const field = fields.get(t.layer)!, part = field.parts.get(t.component); if (!part) continue;
    const cx = (part.minX + part.maxX) / 2, cy = (part.minY + part.maxY) / 2; let best: { cost: number; at: Vec2; box: BBox; h: number; rot: number } | null = null;
    for (const h of sizes) for (const rot of t.mirrored ? [0, 270] : [0, 90]) {
      const s = around(strokeBox(t.text, { x: 0, y: 0 }, h, rot, t.mirrored, { ...strokeStyle(t), strokeWidth: line })), w = s.maxX - s.minX, k = s.maxY - s.minY, spots: Vec2[] = [];
      for (let out = 0; out < 9; out++) {
        const g = GAP + out * mm(0.4), xs = [cx - w / 2, part.minX, part.maxX - w, part.minX - w / 2, part.maxX - w / 2], ys = [cy - k / 2, part.minY, part.maxY - k, part.minY - k / 2, part.maxY - k / 2];
        for (const x of xs) spots.push({ x, y: part.maxY + g }, { x, y: part.minY - g - k }); for (const y of ys) spots.push({ x: part.maxX + g, y }, { x: part.minX - g - w, y });
      }
      // On the part itself, where it is large and has room between its pads
      for (const fx of [0.5, 0.35, 0.65]) for (const fy of [0.5, 0.35, 0.65, 0.2, 0.8]) spots.push({ x: part.minX + (part.maxX - part.minX) * fx - w / 2, y: part.minY + (part.maxY - part.minY) * fy - k / 2 });
      for (const q of spots) {
        const b = { minX: q.x, minY: q.y, maxX: q.x + w, maxY: q.y + k }; if (!field.inside(b)) continue;
        const mx = (b.minX + b.maxX) / 2, my = (b.minY + b.maxY) / 2, off = Math.hypot(mx - Math.max(part.minX, Math.min(part.maxX, mx)), my - Math.max(part.minY, Math.min(part.maxY, my)));
        const cost = off + (hit(b, part) > 0 ? mm(1.5) : 0) + (rot ? mm(0.3) : 0) + (h === sizes[0] ? 0 : mm(2)) + field.cost(b, t.component);
        if (!best || cost < best.cost) best = { cost, at: { x: q.x - s.minX, y: q.y - s.minY }, box: b, h, rot };
      }
    }
    const name = doc.components[t.component]!.designator; if (!best) { crowded.push(name); over.push(name); continue; }
    if (field.covers(best.box)) crowded.push(name);
    if (field.over(best.box)) { over.push(name); if (o.leave) continue; }
    field.texts.push(best.box); edits.push({ storage: t.src.storage, index: t.src.index, after: edited(t, best.at, best.h, best.rot) });
  }
  return { change: replaceRecords(doc, edits), crowded, over };
}

/** A text for the top of a board, and where it wants to stand: beside a point, on the side of it that has room. */
export interface Label { text: string; by: Vec2; /** How far off the text may begin (the pad's own reach). */ off: number; height?: number; /** Which way it is best read from there. */ way?: 'left' | 'right' | 'up' | 'down'; /** Its turn, where it can't be chosen. */ rot?: 0 | 90 }
/** Labels where there is room for them, in the board's silkscreen; one with no room near is left out. */
export function addLabels(doc: PcbDocument, labels: Label[], line = mm(0.15)): Change {
  const fields = fieldsOf(doc), field = fields.get(L.TOP_OVERLAY)!, records: { storage: string; rec: ReturnType<typeof encodeText> }[] = [];
  // (the designators are not looked at: they go where there is room afterwards, tidyDesignators)
  written(doc, fields);
  for (const l of labels) {
    let best: { cost: number; at: Vec2; box: BBox; h: number; rot: number } | null = null; const h0 = l.height ?? mm(1);
    for (const h of [h0, mm(0.8)]) for (const rot of l.rot === undefined ? [0, 90] : [l.rot]) {
      const s = around(strokeBox(l.text, { x: 0, y: 0 }, h, rot, false, { strokeWidth: line })), w = s.maxX - s.minX, k = s.maxY - s.minY;
      for (let out = 0; out < 16; out++) {
        const g = l.off + GAP + out * mm(0.5), spots: [Vec2, Label['way']][] = [[{ x: l.by.x + g, y: l.by.y - k / 2 }, 'right'], [{ x: l.by.x - g - w, y: l.by.y - k / 2 }, 'left'], [{ x: l.by.x - w / 2, y: l.by.y + g }, 'up'], [{ x: l.by.x - w / 2, y: l.by.y - g - k }, 'down']];
        for (const [q, way] of spots) {
          const b = { minX: q.x, minY: q.y, maxX: q.x + w, maxY: q.y + k }; if (!field.inside(b) || field.covers(b)) continue;
          const cost = out * mm(0.5) + (l.way && way !== l.way ? mm(4) : 0) + (rot && l.rot === undefined ? mm(1) : 0) + (h === h0 ? 0 : mm(0.5)) + field.cost(b) * 0.05; if (!best || cost < best.cost) best = { cost, at: { x: q.x - s.minX, y: q.y - s.minY }, box: b, h, rot };
        }
      }
    }
    if (!best) continue;
    field.texts.push(best.box); records.push({ storage: 'Texts6', rec: encodeText({ layer: L.TOP_OVERLAY, at: { x: Math.round(best.at.x), y: Math.round(best.at.y) }, height: best.h, text: l.text, rotation: best.rot, strokeWidth: line }) });
  }
  return addPrimRecords(doc, records);
}
