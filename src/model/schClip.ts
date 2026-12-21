/**
 * A copy of schematic objects apart from any editor: the records with their ownership as
 * positions within the copy, the fonts of the sheet they came from, and where they lie. Copy,
 * Paste and the snippets build on it.
 *
 * Fonts: a record names its font by its number in its own sheet's list. A copy takes that list
 * along, and where it lands each number is turned into the same font's number there (the font
 * added to the sheet's list when it lacks it), so text keeps its look between sheets.
 */
import { emptyBox, type BBox, type Vec2 } from '../core/geom';
import type { PropertyBag } from '../formats/altium/props';
import type { SchClip } from '../editors/clipboard';
import { DIR_VECTORS, deriveObject, SR, type SchDocument } from './sch';
import { sameFont, sheetFonts, type FontSpec } from './schProps';
import { withChildren } from './schTransform';

/** These objects with everything they own, referenced to `ref`. Null when there is nothing. */
export function schClipOf(doc: SchDocument, indices: number[], ref: Vec2): SchClip | null {
  if (!indices.length) return null;
  const all = withChildren(doc, indices);
  const pos = new Map(all.map((i, k) => [i, k]));
  return { kind: 'sch', ref, fonts: sheetFonts(doc), items: all.map((i) => {
    const o = doc.objects[i]!;
    const bag = doc.records[i + 1]!.bag!.clone();
    // A template's graphics copied with the sheet's objects stand on their own
    if (o.owner >= 0 && doc.objects[o.owner]?.record === SR.TEMPLATE) { bag.delete('OWNERINDEX'); bag.set('OWNERPARTID', '-1'); }
    return { bag, owner: o.owner >= 0 && pos.has(o.owner) ? pos.get(o.owner)! : -1 };
  }) };
}

/** The keys by which a record names a font of its sheet. */
const FONT_KEYS = ['FONTID', 'TEXTFONTID'];

export interface FontPlan {
  /** A font number in the copy to its number on the sheet it lands on. */
  map: Map<number, number>;
  /** The fonts the sheet lacks, by their number in the copy: added to the sheet when the copy is placed. */
  missing: Map<number, FontSpec>;
}

/**
 * Where each font a copy uses is on the sheet it lands on. A font the sheet lacks gets the number
 * it will have once added (the next after the sheet's last, in the order of `missing`): the
 * paste tool shows the copy in it before the sheet's list is touched.
 */
export function clipFontPlan(doc: SchDocument, clip: SchClip): FontPlan {
  const map = new Map<number, number>(), missing = new Map<number, FontSpec>();
  if (!clip.fonts?.length) return { map, missing };
  const here = sheetFonts(doc);
  for (const it of clip.items) for (const k of FONT_KEYS) {
    const id = it.bag.int(k, 0);
    if (id <= 0 || map.has(id)) continue;
    const f = clip.fonts[id - 1];
    if (!f) continue;
    const at = here.findIndex((g) => sameFont(g, f));
    if (at >= 0) { map.set(id, at + 1); continue; }
    // The same font under two numbers in the copy is added once
    const twin = [...missing].find(([, g]) => sameFont(g, f));
    if (twin) { map.set(id, map.get(twin[0])!); continue; }
    missing.set(id, f);
    map.set(id, here.length + missing.size);
  }
  return { map, missing };
}

/** A record's font numbers turned by the plan (in place). */
export function applyFontPlan(bag: PropertyBag, map: Map<number, number>): void {
  if (!map.size) return;
  for (const k of FONT_KEYS) {
    if (!bag.has(k)) continue;
    const id = bag.int(k, 0), to = map.get(id);
    if (to !== undefined && to !== id) bag.setRaw(k, String(to));
  }
}

/** The box around a copy's records (their points; text is taken at its anchor). Null when nothing has a place. */
export function schItemsBounds(items: { bag: PropertyBag }[]): BBox | null {
  const b = emptyBox();
  const grow = (p: Vec2 | undefined, r = 0) => {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
    b.minX = Math.min(b.minX, p.x - r); b.minY = Math.min(b.minY, p.y - r); b.maxX = Math.max(b.maxX, p.x + r); b.maxY = Math.max(b.maxY, p.y + r);
  };
  items.forEach((it, i) => {
    const o = deriveObject(it.bag, i);
    if (o.kind === 'meta' || o.kind === 'sheetentry' || o.kind === 'harnessentry') return;
    // A component's hidden text (a parameter not shown) sits wherever it was left: its graphics and pins say where the part is
    if (o.kind === 'text' && o.hidden) return;
    if ('pts' in o) for (const p of o.pts) grow(p);
    if ('a' in o && 'b' in o) { grow(o.a); grow(o.b); }
    if ('c' in o) grow(o.c, 'rx' in o ? Math.max(o.rx, o.ry) : o.r);
    if ('at' in o) {
      grow(o.at);
      if (o.kind === 'pin') { const d = DIR_VECTORS[o.orient & 3]!; grow({ x: o.at.x + d.x * o.length, y: o.at.y + d.y * o.length }); }
      else if (o.kind === 'sheetsymbol' || o.kind === 'harness') grow({ x: o.at.x + o.w, y: o.at.y - o.h });
      else if (o.kind === 'port') { grow({ x: o.at.x + o.width, y: o.at.y }); grow({ x: o.at.x, y: o.at.y + o.width }); }
    }
  });
  return b.minX <= b.maxX ? b : null;
}
