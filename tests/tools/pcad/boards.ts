/**
 * The board of samples.ts's filter, this project's own, as P-CAD's two kinds of file have it: `boardText` and
 * `boardBinary`. Two layers of copper, a part on the lower side, a pour, vias, a hole for a screw, a round corner.
 */
import { filter, bytes1251, type SText, type XY } from './samples';
import { Bytes, packRecords } from './binary';

export interface BStyle { hole: number; shapes: [layer: number, kind: string, w: number, h: number][] }
export interface BPattern { pads: [num: string, style: string, at: XY, turn?: number][]; lines: [number, XY, XY][]; arcs?: [number, XY, XY, XY][]; polys?: [number, XY[]][]; words: { name: string; layer: number; shown: boolean; at: XY; just: number }[] }
export interface BPart { ref: string; pattern: string; at: XY; turn?: number; flip?: boolean }
export interface BBoard {
  size: XY; padStyles: Record<string, BStyle>; viaStyles: Record<string, BStyle>; patterns: Record<string, BPattern>; parts: BPart[];
  tracks: { net: string; layer: number; width: number; pts: XY[] }[]; vias: { net: string; at: XY; style: string }[]; holes: { at: XY; style: string }[];
  pours: { net: string; layer: number; pts: XY[]; width: number; backoff: number }[]; edge: { lines: [XY, XY][]; arcs: [XY, XY, XY][] }; texts: (SText & { layer: number })[];
}
const both = (kind: string, w: number, h = w): BStyle['shapes'] => [[1, kind, w, h], [2, kind, w, h]], words = (y: number): BPattern['words'] => [{ name: 'RefDes', layer: 6, shown: true, at: [0, y], just: 5 }, { name: 'Value', layer: 10, shown: true, at: [0, 0], just: 5 }, { name: 'Type', layer: 10, shown: false, at: [0, -y], just: 5 }];
const two = (): BPattern => ({ pads: [['1', 'S36', [-30, 0]], ['2', 'S36', [30, 0]]], lines: [[6, [-60, 30], [60, 30]], [6, [-60, -30], [60, -30]]], words: words(60) });

export const filterBoard: BBoard = {
  size: [2400, 1600],
  padStyles: { '(Default)': { hole: 38, shapes: both('Ellipse', 60) }, S36: { hole: 0, shapes: [[1, 'Rect', 36, 40], [2, 'Ellipse', 0, 0]] }, SO: { hole: 0, shapes: [[1, 'Rect', 24, 80], [2, 'Ellipse', 0, 0]] }, OV: { hole: 0, shapes: [[1, 'Oval', 24, 44], [2, 'Ellipse', 0, 0]] }, SQ: { hole: 38, shapes: both('Rect', 60) }, SCREW: { hole: 125, shapes: both('MtHole', 125) } },
  viaStyles: { '(Default)': { hole: 18, shapes: both('Ellipse', 40) } },
  patterns: {
    R0603: two(), C0603: two(),
    SO8: { pads: ['1', '2', '3', '4', '5', '6', '7', '8'].map((n, i) => [n, 'SO', i < 4 ? [-75 + 50 * i, -106] : [75 - 50 * (i - 4), 106]]), lines: [[6, [-100, -50], [100, -50]], [6, [100, -50], [100, 50]], [6, [100, 50], [-100, 50]], [6, [-100, 50], [-100, -50]]], arcs: [[6, [-80, -30], [-70, -30], [-80, -20]]], polys: [[10, [[-90, -40], [-70, -40], [-90, -20]]]], words: words(180) },
    'SOT23-6': { pads: [['1', 'OV', [-37, -50]], ['2', 'OV', [0, -50]], ['3', 'OV', [37, -50]], ['4', 'OV', [37, 50]], ['5', 'OV', [-37, 50]]], lines: [[6, [-60, -20], [60, -20]], [6, [-60, 20], [60, 20]]], words: words(110) },
    HDR1X4: { pads: ['1', '2', '3', '4'].map((n, i) => [n, i ? '(Default)' : 'SQ', [0, -100 * i]]), lines: [[6, [-50, 50], [50, 50]], [6, [50, 50], [50, -350]], [6, [50, -350], [-50, -350]], [6, [-50, -350], [-50, 50]]], words: words(80) },
  },
  parts: [{ ref: 'J1', pattern: 'HDR1X4', at: [200, 1000] }, { ref: 'R1', pattern: 'R0603', at: [500, 1000] }, { ref: 'C1', pattern: 'C0603', at: [700, 940], turn: 270 }, { ref: 'U1', pattern: 'SO8', at: [1100, 800], turn: 90 }, { ref: 'R2', pattern: 'R0603', at: [1100, 1200] },
    { ref: 'U2', pattern: 'SOT23-6', at: [1700, 700], turn: 90, flip: true }, { ref: 'R3', pattern: 'R0603', at: [600, 400] }, { ref: 'R4', pattern: 'R0603', at: [900, 400], turn: 180 }, { ref: 'J2', pattern: 'HDR1X4', at: [2200, 1000], turn: 180 }],
  tracks: [{ net: 'IN', layer: 1, width: 12, pts: [[200, 1000], [470, 1000]] }, { net: 'NET00001', layer: 1, width: 12, pts: [[530, 1000], [670, 1000], [700, 970]] }, { net: 'CLK', layer: 1, width: 8, pts: [[200, 800], [400, 600]] }, { net: 'CLK', layer: 2, width: 8, pts: [[400, 600], [1500, 600]] }],
  vias: [{ net: 'CLK', at: [400, 600], style: '(Default)' }], holes: [{ at: [150, 150], style: 'SCREW' }, { at: [2250, 150], style: 'SCREW' }],
  pours: [{ net: 'GND', layer: 2, pts: [[300, 60], [2100, 60], [2100, 1540], [300, 1540]], width: 10, backoff: 15 }],
  edge: { lines: [[[0, 0], [2400, 0]], [[2400, 0], [2400, 1400]], [[2200, 1600], [0, 1600]], [[0, 1600], [0, 0]]], arcs: [[[2200, 1400], [2400, 1400], [2200, 1600]]] },
  texts: [{ layer: 6, at: [1200, 1500], words: 'FILTER', just: 5, style: '(Default)' }, { layer: 2, at: [1200, 200], words: 'BOTTOM', just: 5, style: '(Default)', flip: true }],
};
/** The nets with no supply symbols: those are of the sheets only. */
export const boardNets = Object.fromEntries(Object.entries(filter.nets).map(([n, l]) => [n, l.filter((p) => !p.startsWith('PWR'))]));
const compOf = new Map(filter.sheets.flatMap((s) => s.parts).map((p) => [p.ref, p.comp]));
const LAYERS: [number, string, string][] = [[10, 'Top Assy', 'NonSignal'], [6, 'Top Silk', 'NonSignal'], [8, 'Top Paste', 'NonSignal'], [4, 'Top Mask', 'NonSignal'], [1, 'Top', 'Signal'], [2, 'Bottom', 'Signal'], [5, 'Bot Mask', 'NonSignal'], [9, 'Bot Paste', 'NonSignal'], [7, 'Bot Silk', 'NonSignal'], [11, 'Bot Assy', 'NonSignal'], [3, 'Board', 'NonSignal']];
const JUST = ['LowerLeft', 'LowerCenter', 'LowerRight', '', 'Left', 'Center', 'Right', '', 'UpperLeft', 'UpperCenter', 'UpperRight'];

/** `plane`: an inner plane of the net GND, and one cut into two pieces. */
export function boardText(b: BBoard = filterBoard, o: { unit?: 'mil' | 'mm'; plane?: boolean } = {}): string {
  const unit = o.unit ?? 'mil', n = (v: number): string => (unit === 'mm' ? (v * 0.0254).toFixed(4) : v.toFixed(1)), p = (q: XY): string => `(pt ${n(q[0])} ${n(q[1])})`, s = (w: string): string => `"${w}"`, net = (w: string): string => (w ? ` (netNameRef ${s(w)})` : '');
  const line = (a: XY, c: XY, w: number, k = ''): string => `(line ${p(a)} ${p(c)} (width ${n(w)})${net(k)})`, arc = (a: XY, f: XY, t: XY, w: number): string => `(triplePointArc ${p(a)} ${p(f)} ${p(t)} (width ${n(w)}))`, text = (t: SText): string => `(text ${p(t.at)} ${s(t.words)} (textStyleRef ${s(t.style ?? '(Default)')})${t.turn ? ` (rotation ${t.turn}.0)` : ''}${t.flip ? ' (isFlipped True)' : ''}${t.just ? ` (justify ${JUST[t.just]})` : ''})`;
  const out: string[] = ['ACCEL_ASCII "C:\\\\Work\\\\Filter.pcb"', `(asciiHeader (asciiVersion 3 0) (program "P-CAD 2006 PCB" "19.02.958") (fileUnits ${unit}) )`, '(library "Library_1"'];
  for (const [kind, shape, list] of [['pad', 'padShape', b.padStyles], ['via', 'viaShape', b.viaStyles]] as const) for (const [name, y] of Object.entries(list)) {
    out.push(`  (${kind}StyleDef ${s(name)} (holeDiam ${n(y.hole)}) (StartRange 1) (EndRange 2)`, ...y.shapes.map(([l, k, w, h]) => `    (${shape} (layerNumRef ${l}) (${kind}ShapeType ${k}) (shapeWidth ${n(w)}) (shapeHeight ${n(h)}))`), `    (${shape} (layerType Plane) (${kind}ShapeType Thrm4_45) (outsideDiam ${n(84)}) (insideDiam ${n(60)}) (spokeWidth ${n(15)}))`, '  )');
  }
  out.push('  (textStyleDef "(Default)" (font (fontType Stroke) (fontFace "QUALITY") (fontHeight 60.0 mil) (strokeWidth 8.0 mil)))');
  for (const [name, y] of Object.entries(b.patterns)) {
    out.push(`  (patternDefExtended ${s(`${name}_1`)} (originalName ${s(name)}) (patternGraphicsNameRef "Primary") (patternGraphicsDef (patternGraphicsNameDef "Primary")`, `    (multiLayer ${y.pads.map(([num, style, at, turn], i) => `(pad (padNum ${i + 1}) (padStyleRef ${s(style)}) ${p(at)}${turn ? ` (rotation ${turn}.0)` : ''} (defaultPinDes ${s(num)}))`).join(' ')})`);
    for (const l of [6, 10]) out.push(`    (layerContents (layerNumRef ${l})`, ...y.lines.filter((q) => q[0] === l).map((q) => `      ${line(q[1], q[2], 8)}`), ...(y.arcs ?? []).filter((q) => q[0] === l).map((q) => `      ${arc(q[1], q[2], q[3], 8)}`), ...(y.polys ?? []).filter((q) => q[0] === l).map((q) => `      (pcbPoly ${q[1].map(p).join(' ')})`), ...y.words.filter((q) => q.layer === l).map((q) => `      (attr ${s(q.name)} "" ${p(q.at)}${q.shown ? ' (isVisible True)' : ''} (justify ${JUST[q.just]}) (textStyleRef "(Default)"))`), '    )');
    out.push('  ))');
  }
  for (const c of filter.comps) if (c.pattern) out.push(`  (compDef ${s(c.name)} (originalName ${s(c.name)}) (compHeader (sourceLibrary "OWN.LIB") (numPins ${c.pins.length}) (numParts ${c.parts}) (refDesPrefix ${s(c.prefix)}))`, ...c.pins.map(([des, nm, part, sym]) => `    (compPin ${s(des)} (pinName ${s(nm)}) (partNum ${part}) (symPinNum ${sym}) (pinType Passive))`), `    (attachedPattern (patternNum 1) (patternName ${s(c.pattern)}) (numPads ${c.pins.length}) (padPinMap ${b.patterns[c.pattern]!.pads.map(([num], i) => `(padNum ${i + 1}) (compPinRef ${s(num)})`).join(' ')}))`, '  )');
  out.push(')', '(netlist "Netlist_1"', '  (globalAttrs (attr "HoleToHoleClearance" "13.0mil" (textStyleRef "(Default)")))');
  for (const q of b.parts) out.push(`  (compInst ${s(q.ref)} (compRef ${s(compOf.get(q.ref)!)}) (originalName ${s(compOf.get(q.ref)!)})${filter.values[q.ref] ? ` (compValue ${s(filter.values[q.ref]!)})` : ''} (patternName ${s(q.pattern)}))`);
  for (const [k, pins] of Object.entries(boardNets)) out.push(`  (net ${s(k)} ${pins.map((x) => { const i = x.indexOf('-'); return `(node ${s(x.slice(0, i))} ${s(x.slice(i + 1))})`; }).join(' ')})`);
  out.push('  (netClass "Supply" (netNameRef "GND") (netNameRef "+5V") (attr "Width" "20.0mil") (attr "Clearance" "10.0mil"))', ')', '(pcbDesign "Design_1"', `  (pcbDesignHeader (workspaceSize ${n(10_000)} ${n(8000)}) (designInfo (fieldSet "(Default)" (fieldDef "Title" "Low-pass filter"))) (solderSwell ${n(5)}) (pasteSwell 0.0) (planeSwell ${n(12)}))`);
  const layers: [number, string, string, string?][] = o.plane ? LAYERS.flatMap((l): [number, string, string, string?][] => (l[0] === 1 ? [l, [12, 'Ground', 'Plane', 'GND'], [13, 'Split', 'Plane', 'GND']] : [l])) : LAYERS;
  for (const [k, name, type, own] of layers) out.push(`  (layerDef ${s(name)} (layerNum ${k}) (layerType ${type})${net(own ?? '')}${type === 'Signal' ? ' (attr "PadToPadClearance" "8.0mil") (attr "PadToLineClearance" "7.0mil") (attr "LineToLineClearance" "6.0mil")' : ''})`);
  out.push('  (multiLayer', ...b.parts.map((q) => `    (pattern (patternRef ${s(`${q.pattern}_1`)}) (refDesRef ${s(q.ref)}) ${p(q.at)}${q.turn ? ` (rotation ${q.turn}.0)` : ''}${q.flip ? ' (isFlipped True)' : ''} (patternGraphicsNameRef "Primary") (patternGraphicsRef (patternGraphicsNameRef "Primary")))`),
    ...b.vias.map((v) => `    (via (viaStyleRef ${s(v.style)}) ${p(v.at)}${net(v.net)})`), ...b.holes.map((h) => `    (pad (padNum 0) (padStyleRef ${s(h.style)}) ${p(h.at)})`), '  )');
  for (const l of [1, 2, 3, 6]) {
    out.push(`  (layerContents (layerNumRef ${l})`);
    for (const t of b.tracks) if (t.layer === l) t.pts.slice(1).forEach((q, i) => out.push(`    ${line(t.pts[i]!, q, t.width, t.net)}`));
    if (l === 3) out.push(...b.edge.lines.map((q) => `    ${line(q[0], q[1], 10)}`), ...b.edge.arcs.map((q) => `    ${arc(q[0], q[1], q[2], 10)}`));
    for (const q of b.pours) if (q.layer === l) out.push(`    (copperPour95 (pourType SolidPour)${net(q.net)} (width ${n(q.width)}) (pourSpacing ${n(20)}) (pourBackoff ${n(q.backoff)}) (useDesignRules False) (pourSmoothness 1) (thermalType Therm90) (thermalWidth ${n(12)}) (thermalSpokes 4) (pourOutline ${q.pts.map(p).join(' ')}))`);
    out.push(...b.texts.filter((t) => t.layer === l).map((t) => `    ${text(t)}`), '  )');
  }
  if (o.plane) out.push('  (layerContents (layerNumRef 13)', `    (planeObj (width ${n(10)}) (planeOutline ${([[1200, 100], [2300, 100], [2300, 1300], [1200, 1300]] as XY[]).map(p).join(' ')}) (netNameRef "+5V"))`, '  )');
  out.push(')', '');
  return out.join('\r\n');
}

export const KINDS = ['Ellipse', 'Oval', 'Rect', 'RndRect', 'Thrm2', 'Thrm2_90', 'Thrm4', 'Thrm4_45', 'Direct', 'NoConnect', 'Polygon', 'Target', 'MtHole'], MIL = 2540;
const other = (l: number): number => (l === 1 ? 2 : l === 2 ? 1 : l >= 4 && l <= 11 ? (l % 2 ? l - 1 : l + 1) : l);
export function boardBinary(b: BBoard = filterBoard, title = 'P-CAD 2004 PCB V18.04.6156', block = 32_767): Uint8Array {
  const recs: number[][] = [], rec = (op: number, f?: (q: Bytes) => void): void => { const q = new Bytes(); f?.(q); recs.push([op, q.l.length & 255, q.l.length >> 8, ...q.l]); };
  const m = (v: number): number => Math.round(v * MIL), pt = (q: XY): void => rec(4, (k) => k.i32(m(q[0]), m(q[1]))), section = (k: number): void => rec(0xfd, (q) => q.u16(k)), end = (): void => rec(0);
  let id = 1;
  const foot = (layer: number, o: { net?: number; hidden?: boolean; flip?: boolean } = {}): void => { rec(2, (q) => q.u16(o.net ?? 0).u8(0, o.hidden ? 0 : 1, o.flip ? 1 : 0).i32(id++).u8(0, 0, 0).u16(layer)); rec(3, (q) => q.i32(0, 0, 0, 0)); };
  const netAt = new Map(Object.keys(boardNets).map((k, i) => [k, i + 1])), net = (k: string): number => netAt.get(k) ?? 0;
  const words = (t: SText, layer: number, hidden = false): void => { rec(0x0e, (q) => q.str(t.words).u16((t.turn ?? 0) * 10, t.just ?? 0, 0).u8(1, 0)); pt(t.at); foot(layer, { hidden, flip: t.flip }); };
  const line = (a: XY, c: XY, w: number, layer: number, k = ''): void => { rec(8, (q) => q.i32(m(w)).u8(0, 0)); pt(a); pt(c); foot(layer, { net: net(k) }); };
  const arc = (a: XY[], w: number, layer: number): void => { rec(0x0a, (q) => q.i32(m(w))); rec(5, (q) => q.u16(0, 3)); a.forEach(pt); foot(layer); };
  const ring = (a: XY[]): void => { rec(5, (q) => q.u16(a.length + 5, a.length)); a.forEach(pt); };

  section(100);
  rec(0x53, (q) => LAYERS.forEach(([k], i) => q.u16(k, i + 1)));
  rec(0x1b, (q) => q.u16(0, 2, 0).u8(...Array<number>(18).fill(0)).str('Multi')); end(); rec(0x1f); end();
  for (const [k, name, type] of [...LAYERS].sort((x, y) => x[0] - y[0])) {
    rec(0x1b, (q) => q.u16(k, type === 'Signal' ? 0 : 2, 0).u8(...Array<number>(18).fill(0)).str(name)); end(); rec(0x1f);
    if (type === 'Signal') for (const [a, v] of [['PadToPadClearance', '8.0mil'], ['PadToLineClearance', '7.0mil'], ['LineToLineClearance', '6.0mil']]) { rec(0x0f, (q) => q.str(a!).u16(0, 0)); words({ at: [0, 0], words: v! }, 0, true); }
    end();
  }
  const styles = (k: number, head: number, list: Record<string, BStyle>): Map<string, number> => {
    const at = new Map<string, number>();
    section(k);
    for (const [name, y] of Object.entries(list)) {
      at.set(name, at.size);
      rec(head, (q) => q.i32(m(y.hole), 0, 0).u8(1).i32(0).u16(1, 2).u8(1)); rec(0x1e, (q) => q.str('')); rec(0x1d, (q) => q.u16(at.get(name)!).str(name));
      for (const [l, kind, w, h] of y.shapes) rec(1, (q) => q.u16(KINDS.indexOf(kind)).i32(m(w), m(h)).u16(0, l).i32(0).u8(0));
      rec(1, (q) => q.u16(7).i32(m(84), m(60)).u16(1, 0).i32(m(15)).u8(0)); end();
    }
    return at;
  };
  const padAt = styles(200, 0x14, b.padStyles), viaAt = styles(300, 0x15, b.viaStyles);
  section(400); rec(0x16, (q) => q.u8(0, 0)); rec(0x29, (q) => q.u16(3, 3).str('QUALITY').i32(m(60), m(8))); rec(0x1d, (q) => q.u16(0).str('(Default)')); end();
  section(500);
  const kinds = [...new Set(b.parts.map((q) => compOf.get(q.ref)!))];
  kinds.forEach((k, i) => { const c = filter.comps.find((x) => x.name === k)!; rec(0x0c, (q) => q.u8(1, 0x41, 1).str('own').u8(0, 0).u16(c.pins.length).str(c.prefix).u8(0, 0, 0).str('OWN.LIB').i32(c.parts)); for (const y of c.symbols) { rec(0x81, (q) => q.u16(1)); rec(0x82, (q) => q.str(y)); } rec(0x1d, (q) => q.u16(i + 1).str(k)); for (const [des, nm, part, sym] of c.pins) rec(0x17, (q) => q.str(des).str(nm).u8(part, sym, 0, 0, 1, 1)); end(); rec(0x1d, (q) => q.u16(40 + i).str(c.pattern)); end(); });
  section(600); rec(0x36, (q) => q.i32(m(5), 0, m(12)).u8(0, 0, 0, 0)); end();
  section(1100); for (const [k, i] of netAt) { rec(0x23, (q) => q.u8(1, 0)); rec(0x22); rec(0x1d, (q) => q.u16(i).str(k)); rec(0x1f); end(); end(); }
  section(1200); rec(0x71); end(); end(); rec(0x78, (q) => q.u8(72, 0x1f).str('Title').str('Low-pass filter'));

  section(1300);
  const pad = (num: string, i: number, style: string, turn: number, at: XY, o: { net?: number; flip?: boolean }): void => { rec(6, (q) => q.u16(i, padAt.get(style)!, 1, turn * 10).str(num)); pt(at); foot(0, o); };
  for (const h of b.holes) pad('', 0, h.style, 0, h.at, {});
  for (const x of b.parts) {
    const y = b.patterns[x.pattern]!, T = x.turn ?? 0, k = T / 90, cos = [1, 0, -1, 0][k]!, sin = [0, 1, 0, -1][k]!, l = (n: number): number => (x.flip ? other(n) : n);
    // Turned, then turned over from left to right
    const P = ([px, py]: XY): XY => { const qx = px * cos - py * sin, qy = px * sin + py * cos; return [x.at[0] + (x.flip ? -qx : qx), x.at[1] + qy]; };
    rec(0x97, (q) => q.str(x.pattern).u16(kinds.indexOf(compOf.get(x.ref)!) + 1, T * 10).str('Primary').u8(0).str('Primary').u8(0)); pt(x.at); foot(0, { flip: x.flip }); end(); end(); end();
    rec(0x95, (q) => q.str('Primary')); pt(x.at);
    y.pads.forEach(([num, style, at, turn], i) => pad(num, i + 1, style, ((turn ?? 0) + T) % 360, P(at), { flip: x.flip, net: net(Object.entries(boardNets).find(([, q]) => q.includes(`${x.ref}-${num}`))?.[0] ?? '') }));
    end(); rec(0x10); pt(x.at); foot(0, { hidden: true });
    for (const q of y.lines) line(P(q[1]), P(q[2]), 8, l(q[0]));
    for (const q of y.arcs ?? []) arc(x.flip ? [P(q[1]), P(q[3]), P(q[2])] : [P(q[1]), P(q[2]), P(q[3])], 8, l(q[0]));
    for (const q of y.polys ?? []) { rec(0x0b); ring(q[1].map(P)); foot(l(q[0])); }
    end(); rec(0x1f);
    for (const q of y.words) { rec(0x0f, (z) => z.str(q.name).u16(0, 0)); words({ at: P(q.at), words: q.name === 'RefDes' ? x.ref : q.name === 'Type' ? compOf.get(x.ref)! : filter.values[x.ref] ?? '', turn: T, just: q.just, flip: x.flip }, l(q.layer), !q.shown); }
    end(); end();
  }
  for (const v of b.vias) { rec(7, (q) => q.u16(0, viaAt.get(v.style)!, 0, 0).u8(0)); pt(v.at); foot(0, { net: net(v.net) }); }
  for (const t of b.tracks) t.pts.slice(1).forEach((q, i) => line(t.pts[i]!, q, t.width, t.layer, t.net));
  // (a line not routed yet, which is nothing here)
  rec(9); rec(8, (q) => q.i32(m(8)).u8(0, 0)); pt([200, 700]); pt([700, 910]); foot(0, { net: net('GND') });
  for (const q of b.pours) {
    rec(0x0d, (z) => z.u16(0).i32(m(q.width), m(20), m(q.backoff)).u16(0).i32(m(12), 0, 3).u16(4, 1).i32(0, 0, 0, 0)); rec(0x88, (z) => z.u16(0)); rec(0x86, (z) => z.i32(0, m(5), q.pts.length)); ring(q.pts);
    for (const c of q.pts) { rec(0x87, (z) => z.i32(0, m(5)).u8(0)); pt(c); pt(c); pt(c); rec(5, (z) => z.u16(0x7fff, 0, 0x7fff, 0x7fff)); pt([0, 0]); pt([0, 0]); pt([0, 0]); }
    rec(0x0b); ring(q.pts); foot(q.layer, { net: net(q.net) });
    // The copper as it was poured last: one piece, which is poured anew here
    rec(0x0d, (z) => z.i32(3).u16(4, 1).i32(0, 0)); rec(0x4e); rec(0x4f); rec(0x0b); ring(q.pts); foot(q.layer, { net: net(q.net) }); end(); end(); end();
  }
  for (const q of b.edge.lines) line(q[0], q[1], 10, 3);
  for (const q of b.edge.arcs) arc(q, 10, 3);
  for (const t of b.texts) words(t, t.layer);
  end(); section(1050); rec(0x3d, (q) => q.u8(0));
  return packRecords(title, 'Binary (Rev 6)', recs, block);
}
export const boardBytes = (o?: Parameters<typeof boardText>[1]): Uint8Array => bytes1251(boardText(filterBoard, o));
