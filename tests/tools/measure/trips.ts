/**
 * Round trips, scored object by object. A design is taken through a file format and back, and
 * what comes back is set beside what went in: every object of the board and of the sheets, by its
 * kind, as the same, changed, lost or added.
 *
 * Here is the comparing of one of the program's own documents with another: the trip through the
 * program's own files is scored with it, and so is the finding tool that takes a design through
 * KiCad's files and back (tripRun.ts). The trip of KiCad's files is scored KiCad file against
 * KiCad file by tests/tools/kicadRoundTrip.ts, in rows of the same shape.
 *
 * What is compared, of a board: components (footprint, place, angle, side), pads (place, size,
 * shape, hole, net), tracks, arcs and vias (geometry, layer, net), fills, texts (string, place,
 * height, angle, layer), free regions and 3D bodies (layer, corners, extent), pours (layer, net,
 * outline, fill), nets (name), rules (kind and name) and the board's shape. Poured copper is not
 * compared: it is poured again from its pour. Of a sheet: every record by its kind, with its
 * place, its geometry, its text and its electrical settings (colours and fonts are left out).
 * Lengths are compared to a micrometre.
 */
import { layerToName } from '../../../src/formats/altium/pcbdoc';
import { SR, SR_NAME, type SchDocument } from '../../../src/model/sch';
import { inPour, type PcbDocument } from '../../../src/model/pcb';
import { ruleKind, ruleName } from '../../../src/formats/altium/rules';

export interface TripRow { kind: string; before: number; after: number; same: number; changed: number; lost: number; added: number; /** A few of what differs, for looking into. */ examples: string[] }
export interface Trip { design: string; trip: string; rows: TripRow[]; notes: string[] }
export interface Bag { kind: string; key: string; detail: string }

const MM = 393700.79;
const mm = (v: number) => (Math.round((v / MM) * 1000) / 1000 + 0).toString();
const pt = (p: { x: number; y: number }, dx = 0, dy = 0) => `${mm(p.x - dx)},${mm(p.y - dy)}`;
const ang = (a: number) => (Math.round((((a % 360) + 360) % 360) * 100) / 100 % 360).toString();

/** A board's objects, each with what tells it apart (key) and what it is like (detail); places less the shift (dx, dy). */
export function boardBags(doc: PcbDocument, dx = 0, dy = 0): Bag[] {
  const out: Bag[] = [];
  const net = (n: number) => doc.nets[n]?.name ?? '';
  const ref = (c: number) => doc.components[c]?.designator ?? '';
  const box = (o: { x: number; y: number }[]) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const p of o) { a = Math.min(a, p.x); b = Math.min(b, p.y); c = Math.max(c, p.x); d = Math.max(d, p.y); } return `${mm(a - dx)},${mm(b - dy)} ${mm(c - dx)},${mm(d - dy)}`; };
  for (const c of doc.components) out.push({ kind: 'Components', key: c.designator, detail: `${c.pattern} ${pt(c.at, dx, dy)} ${ang(c.rotation)} ${layerToName(c.layer)}` });
  for (const n of doc.nets) out.push({ kind: 'Nets', key: n.name, detail: '' });
  for (const p of doc.prims) {
    if (inPour(p)) continue;
    if (p.kind === 'track') { const e = [pt(p.a, dx, dy), pt(p.b, dx, dy)].sort(); out.push({ kind: 'Tracks', key: `${layerToName(p.layer)} ${net(p.net)}`, detail: `${e[0]} ${e[1]} w${mm(p.width)}` }); }
    else if (p.kind === 'arc') out.push({ kind: 'Arcs', key: `${layerToName(p.layer)} ${net(p.net)}`, detail: `${pt(p.c, dx, dy)} r${mm(p.r)} ${ang(p.start)}-${ang(p.end)} w${mm(p.width)}` });
    else if (p.kind === 'via') out.push({ kind: 'Vias', key: net(p.net), detail: `${pt(p.at, dx, dy)} d${mm(p.diameter)} h${mm(p.hole)} ${layerToName(p.layerStart)}-${layerToName(p.layerEnd)}` });
    else if (p.kind === 'pad') out.push({ kind: 'Pads', key: `${ref(p.component)}.${p.name}`, detail: `${pt(p.at, dx, dy)} ${mm(p.top.w)}x${mm(p.top.h)} ${p.top.shape} h${mm(p.hole)}${p.hole && !p.plated ? ' unplated' : ''} ${ang(p.rotation)} ${layerToName(p.layer)} ${net(p.net)}` });
    else if (p.kind === 'fill') { const e = [pt(p.a, dx, dy), pt(p.b, dx, dy)].sort(); out.push({ kind: 'Fills', key: `${layerToName(p.layer)} ${net(p.net)}`, detail: `${e[0]} ${e[1]} ${ang(p.rotation)}` }); }
    else if (p.kind === 'text') out.push({ kind: 'Texts', key: `${layerToName(p.layer)} ${ref(p.component)}`, detail: `"${p.text}" ${pt(p.at, dx, dy)} h${mm(p.height)} ${ang(p.rotation)}${p.mirrored ? ' mirrored' : ''}${p.hidden ? ' hidden' : ''}` });
    else if (p.kind === 'region') out.push({ kind: 'Regions', key: `${layerToName(p.layer)} ${net(p.net)} ${ref(p.component)}`, detail: `${p.outline.length} corners ${box(p.outline)} ${p.holes.length} holes${p.keepout ? ' keepout' : ''}${p.regionKind ? ` kind ${p.regionKind}` : ''}` });
    else if (p.kind === 'body') out.push({ kind: '3D bodies', key: ref(p.component), detail: `${box(p.outline)} ${mm(p.standoff)}-${mm(p.overall)}${p.modelType ? ` model ${p.modelType}` : ''}` });
  }
  for (const g of doc.polygons) out.push({ kind: 'Pours', key: `${layerToName(g.layer)} ${net(g.net)}`, detail: `${g.outline.length} corners ${box(g.outline)} ${g.hatch}` });
  for (const r of doc.rules) out.push({ kind: 'Rules', key: `${ruleKind(r)} ${ruleName(r)}`, detail: '' });
  out.push({ kind: 'Board shape', key: '', detail: `${doc.board.vertices.length} corners ${box(doc.board.outline)}` });
  return out;
}

/** What of a schematic record is compared: its place, its geometry, its text, its electrical settings. */
const SCH_KEYS = /^(LOCATION\.[XY]|CORNER\.[XY]|[XY]\d+|LOCATIONCOUNT|RADIUS|SECONDARYRADIUS|STARTANGLE|ENDANGLE|XSIZE|YSIZE|ORIENTATION|ISMIRRORED|STYLE|PINLENGTH|TEXT|NAME|DESIGNATOR|LIBREFERENCE|ELECTRICAL|IOTYPE|SIDE|DISTANCEFROMTOP|PARTCOUNT|CURRENTPARTID|DISPLAYMODE|ISHIDDEN|SHOWNETNAME|HARNESSTYPE|PINCONGLOMERATE)$/;
/** Records that are a document's own furniture, or kept apart: not objects of the drawing. */
const SCH_SKIP = new Set<number>([SR.HEADER, SR.SHEET, SR.TEMPLATE, SR.IMPLEMENTATION_LIST, SR.IMPLEMENTATION, SR.MAP_DEFINER_LIST, SR.MAP_DEFINER, SR.IMPL_PARAMS]);

/** A sheet's objects: each record by its kind, a component's own under its designator. */
export function sheetBags(doc: SchDocument, sheet = doc.name): Bag[] {
  const bagOf = (i: number) => doc.records[i + 1]?.bag;
  // A component's designator, for what it owns
  const named = new Map<number, string>();
  for (const o of doc.objects) if (o.record === SR.DESIGNATOR && o.owner >= 0) named.set(o.owner, bagOf(o.index)?.get('TEXT') ?? '');
  const out: Bag[] = [];
  for (const o of doc.objects) {
    if (SCH_SKIP.has(o.record)) continue;
    const bag = bagOf(o.index);
    if (!bag) continue;
    const owner = o.record === SR.COMPONENT ? named.get(o.index) ?? '' : o.owner >= 0 ? named.get(o.owner) ?? (doc.objects[o.owner]?.record === SR.SHEET_SYMBOL ? 'sheet symbol' : '') : '';
    // (a parameter is told by its name; a component's hidden ones the importer adds for its own keeping are not the drawing's)
    const detail = bag.keys().filter((k) => SCH_KEYS.test(k)).map((k) => `${k}=${bag.get(k)}`).sort().join(' ');
    out.push({ kind: SR_NAME[o.record] ?? `Record ${o.record}`, key: `${sheet} ${owner}${o.record === SR.PARAMETER ? ` ${bag.get('NAME') ?? ''}` : ''}`, detail });
  }
  return out;
}

/** Two lists of objects set side by side, kind by kind: the same first, then the near (every number within 2 µm), then the changed (the same key), the lost and the added. */
export function compare(a: Bag[], b: Bag[]): TripRow[] {
  const kinds = [...new Set([...a, ...b].map((x) => x.kind))];
  const toks = (t: string) => t.split(/(-?\d+(?:\.\d+)?)/);
  const near = (x: string, y: string) => { const p = toks(x), q = toks(y); return p.length === q.length && p.every((t, i) => (i % 2 ? Math.abs(Number(t) - Number(q[i])) <= 0.002 : t === q[i])); };
  return kinds.map((kind) => {
    const A = a.filter((x) => x.kind === kind), B = b.filter((x) => x.kind === kind);
    const pool = new Map<string, Bag[]>();
    for (const x of B) { const l = pool.get(x.key); if (l) l.push(x); else pool.set(x.key, [x]); }
    // (exact matches by a count of each detail under a key: a board has thousands of tracks under one)
    const exact = new Map<string, Map<string, number>>();
    for (const [k, l] of pool) { const m = new Map<string, number>(); for (const x of l) m.set(x.detail, (m.get(x.detail) ?? 0) + 1); exact.set(k, m); }
    let same = 0, changed = 0, lost = 0;
    const open: Bag[] = [], examples: string[] = [];
    for (const x of A) {
      const m = exact.get(x.key), n = m?.get(x.detail) ?? 0;
      if (n > 0) { same++; m!.set(x.detail, n - 1); } else open.push(x);
    }
    // What is left of B under each key
    const left = new Map<string, string[]>();
    for (const [k, m] of exact) { const l: string[] = []; for (const [d, n] of m) for (let i = 0; i < n; i++) l.push(d); if (l.length) left.set(k, l); }
    for (const x of open) {
      const l = left.get(x.key);
      if (!l?.length) { lost++; if (examples.length < 4) examples.push(`lost: ${x.key} ${x.detail}`.slice(0, 200)); continue; }
      let i = l.findIndex((d) => near(x.detail, d));
      if (i >= 0) { same++; l.splice(i, 1); continue; }
      // (the one most alike: the most words in common)
      const w = new Set(x.detail.split(/\s+/));
      let best = 0, score = -1;
      l.forEach((d, k) => { const n = d.split(/\s+/).filter((t) => w.has(t)).length; if (n > score) { score = n; best = k; } });
      i = best;
      changed++;
      if (examples.length < 4) examples.push(`changed: ${x.key}: ${x.detail} -> ${l[i]}`.slice(0, 260));
      l.splice(i, 1);
    }
    let added = 0;
    for (const [k, l] of left) { added += l.length; for (const d of l) if (examples.length < 4) examples.push(`added: ${k} ${d}`.slice(0, 200)); }
    return { kind, before: A.length, after: B.length, same, changed, lost, added, examples };
  }).filter((r) => r.before || r.after);
}

/** The shift two copies of a board share, by their components' places (a format's origin and Konium's can differ). */
export function boardShift(a: PcbDocument, b: PcbDocument): [number, number] {
  const at = new Map(b.components.map((c) => [c.designator, c.at]));
  const dx: number[] = [], dy: number[] = [];
  for (const c of a.components) { const q = at.get(c.designator); if (q) { dx.push(q.x - c.at.x); dy.push(q.y - c.at.y); } }
  if (!dx.length) {
    const lo = (d: PcbDocument) => [Math.min(...d.board.outline.map((p) => p.x)), Math.min(...d.board.outline.map((p) => p.y))];
    const [ax, ay] = lo(a), [bx, by] = lo(b);
    return [bx! - ax!, by! - ay!];
  }
  const mid = (v: number[]) => [...v].sort((x, y) => x - y)[v.length >> 1]!;
  return [mid(dx), mid(dy)];
}

/** A trip's rows as one line: of the objects that went in, how many came back the same. */
export function score(rows: TripRow[]): { before: number; same: number; changed: number; lost: number; added: number } {
  const t = { before: 0, same: 0, changed: 0, lost: 0, added: 0 };
  for (const r of rows) { t.before += r.before; t.same += r.same; t.changed += r.changed; t.lost += r.lost; t.added += r.added; }
  return t;
}
