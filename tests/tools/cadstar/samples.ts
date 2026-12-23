/**
 * The filter of tests/tools/pcad (this project's own) as CADSTAR's files have it: `csa` its schematic, with a
 * sheet above its two that has them as blocks; `cpa` its board, its ground poured round what is not on it; and
 * its parts as libraries, `symbols` (.csa), `footprints` (.cpa) and `parts` (.lib).
 */
import { filterBoard } from '../pcad/boards';
import { filter, type SPin, type SSymbol, type XY } from '../pcad/samples';

/** A thousandth of an inch in hundredths of a micrometre. */
const M = 2540, n = (v: number): number => Math.round(v * M), pt = (p: XY): string => `(PT ${n(p[0])} ${n(p[1])})`, q = (s: string): string => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`, turned = (d: number, flip = false): string => { const a = (((flip ? -d : d) % 360) + 360) % 360; return a ? ` (ORIENT ${a * 1000})` : ''; };
const rot = (p: XY, d: number): XY => { const c = [1, 0, -1, 0][((d / 90) % 4 + 4) % 4]!, s = [0, 1, 0, -1][((d / 90) % 4 + 4) % 4]!; return [p[0] * c - p[1] * s, p[0] * s + p[1] * c]; };
/** A place in a symbol that is turned, then turned over. */
const at = (o: { at: XY; turn?: number; flip?: boolean }, p: XY): XY => { const r = rot(p, o.turn ?? 0); return [o.at[0] + (o.flip ? -r[0] : r[0]), o.at[1] + r[1]]; };
const end = (p: SPin): XY => { const e = rot([p.length, 0], p.turn); return [p.at[0] + e[0], p.at[1] + e[1]]; }, key = (p: XY): string => p.join(',');
/** Bars over letters: between two ' there. */
const bar = (s: string): string => (s.startsWith('~') ? `'${s.slice(1)}'` : s);
const head = (root: string, format: string, more: string): string[] => [`(${root}`, ` (HEADER (FORMAT ${format} 2 ${format === 'DESIGN' || format === 'SYMBOL' ? 19 : 21}) (JOBFILE "C:\\\\Work\\\\Filter") (JOBTITLE "Low-pass filter") (GENERATOR "${root.endsWith('PCB') ? 'PCB to CPA' : 'SCM to CSA'}, Version 18.0.1.2") (RESOLUTION (METRIC HUNDREDTH MICRON)) (TIMESTAMP 2026 12 23 10 0 0))`, ` (ASSIGNMENTS (CODEDEFS ${more}`];
const CODES = '(LINECODE LC0 "Wires" 12700 (STYLE SOLID)) (LINECODE LC1 "Body" 25400 (STYLE SOLID)) (LINECODE LC2 "Dashes" 12700 (STYLE DASH)) (HATCHCODE HC0 "Cross" (HATCH 50800 12700 (ORIENT 45000)) (HATCH 50800 12700 (ORIENT 135000))) (TEXTCODE TC0 "Small" 12700 177800 127000) (TEXTCODE TC1 "Usual" 20320 254000 254000) (TEXTCODE TC2 "Title" 0 508000 0 (FONT "Tahoma" 700 0 (ITALIC)))';
const NAMES = '(ATTRNAME AT0 "(PartDefinitionNameStem)") (ATTRNAME AT1 "(PartDefinitionReferenceName)") (ATTRNAME AT2 "(PartDescription)") (ATTRNAME AT3 "Value") (ATTRNAME AT4 "Maker")';

/* ── the schematic ── */
/** A symbol's drawing: its pins are lines to its terminals; names beside them, where its part has them. */
const symdef = (id: string, name: string, alt: string, y: SSymbol, names: string[]): string => {
  const o: XY = [1000, 1000], P = (p: XY): string => pt([p[0] + o[0], p[1] + o[1]]), out = [`(SYMDEF ${id} ${q(name)} ${q(alt)} ${pt(o)}`];
  let k = 0;
  const fig = (body: string, lc = 'LC1'): void => { out.push(`(FIGURE FIG${k++} ${lc} NO_SHEET ${body})`); };
  // (a round corner as an arc through its middle: here a quarter, about the first of its three points)
  for (const l of y.lines) fig(`(OPENSHAPE ${P(l[0])} ${P(l[1])})`);
  for (const a of y.arcs ?? []) fig(`(OPENSHAPE ${P(a[1])} (ACWARC ${P(a[0])} ${P(a[2])}))`);
  for (const a of y.polys ?? []) fig(`(SOLID ${[...a, a[0]!].map(P).join(' ')})`);
  for (const p of y.pins) { fig(`(OPENSHAPE ${P(p.at)} ${P(end(p))})`); if (p.dot) { const c = rot([20, 0], p.turn), a: XY = [p.at[0], p.at[1]], b: XY = [p.at[0] + 2 * c[0], p.at[1] + 2 * c[1]]; fig(`(OUTLINE ${P(a)} (CWSEMI ${P(b)}) (CWSEMI ${P(a)}))`); } }
  for (const p of y.pins) out.push(`(TERMINAL ${p.num} TC0 ${P(end(p))})`);
  y.pins.forEach((p, i) => { const s = names[i]; if (s) out.push(`(TEXT TX${i} ${q(bar(s))} TC1 NO_SHEET ${P([p.at[0] + (p.turn === 180 ? 30 : -30), p.at[1] - 40])}${p.turn === 180 ? '' : ' (ALIGN BOTTOMRIGHT)'})`); });
  return `${out.join(' ')} (TEXTLOC SYMBOL_NAME TC1 ${P([0, 0])}) (TEXTLOC PART_NAME TC1 ${P([0, -100])}))`;
};
const kinds = filter.comps.flatMap((c) => c.symbols.slice(0, 1).map((s) => ({ c, s }))), symbolId = new Map(kinds.map(({ c }, i) => [c.name, `L${i}`]));
const besides = (c: (typeof filter.comps)[number]): string[] => (c.name === 'CNT1' ? filter.symbols[c.symbols[0]!]!.pins.map((p) => c.pins.find((x) => x[3] === p.num)?.[1] ?? '') : []);
const DEFS = kinds.map(({ c, s }) => symdef(symbolId.get(c.name)!, c.power ? 'GLOBALSIGNAL' : c.name, c.power ? c.name : '', filter.symbols[s]!, besides(c)));
/** A flag for a net that goes to another sheet: a square with a cross, about its terminal. */
const FLAG = `(SYMDEF LF "SIGNALREF" "in" ${pt([100, 100])} (FIGURE FIG0 LC1 NO_SHEET (OUTLINE ${([[50, 50], [150, 50], [150, 150], [50, 150], [50, 50]] as XY[]).map(pt).join(' ')})) (FIGURE FIG1 LC1 NO_SHEET (OPENSHAPE ${pt([50, 50])} ${pt([150, 150])})) (TERMINAL 1 TC0 ${pt([100, 100])}))`;
const PARTS = filter.comps.filter((c) => !c.power).map((c, i) => `(PART PAR${i} ${q(c.name)} (PARTDEFINITION ${q(c.name)} ${c.symbols.map((_, g) => `(GATEDEFINITION "${'AB'[g]}" ${q(c.name)} "" ${filter.symbols[c.symbols[g]!]!.pins.length})`).join(' ')} ${c.pins.map(([des, nm, part, sym, type], k) => `(PARTDEFINITIONPIN ${k + 1} (PINIDENTIFIER ${q(des)}) ${part ? `(PINTERM "${'AB'[part - 1]}" ${sym})` : `(PINSIGNAL ${q(nm)})`} (PINTYPE ${['UNCOMMITTED', 'UNCOMMITTED', 'INPUT', 'OUTPUT_NOT_OR', 'TRISTATE_BIDIR', '', '', '', '', 'TRISTATE_DRIVER', 'POWER'][type]}))`).join(' ')} (ATTR AT0 ${q(c.prefix)}) (ATTR AT1 ${q(c.pattern)})) ${c.about ? `(ATTR AT2 ${q(c.about)}) ` : ''}(ATTR AT4 "Nobody"))`);

/** `version`: of the archive; before 9 its angles are tenths of a degree. */
export function csa(o: { version?: number } = {}): string {
  const comps = new Map(filter.comps.map((c) => [c.name, c])), partIds = filter.comps.filter((c) => !c.power).map((c) => c.name), out = [...head('CADSTARSCM', 'DESIGN', `${CODES} (TERMINALCODE TC0 "Joint" (ROUND 63500) (FILLED)) ${NAMES})`), ' (SETTINGS (UNITS THOU) (INTERLINEGAP 50) (ALLOWBARTEXT))', ')', ` (LIBRARY ${DEFS.join('\n  ')}\n  ${FLAG})`, ` (PARTS ${PARTS.join('\n  ')})`, ` (SHEETS (SHEET SH9 "Main") ${filter.sheets.map((s, i) => `(SHEET SH${i} ${q(s.name)})`).join(' ')})`, ' (SCHEMATIC'];
  const nets = new Map<string, string[]>(), add = (net: string, s: string): void => { nets.set(net, [...(nets.get(net) ?? []), s]); }, count = { term: 0, joint: 0, end: 0, bus: 0, block: 0, sym: 0 };
  /** Nets that go from sheet to sheet through the blocks: their places on them. */ const through = ['BUF', 'CLK'], doors: Map<string, XY>[] = [new Map(), new Map()];
  filter.sheets.forEach((s, si) => {
    const sheet = `SH${si}`, pins = new Map<string, { net: string; id: string }[]>(), hold = (net: string, p: XY, id: string): void => { pins.set(key(p), [...(pins.get(key(p)) ?? []), { net, id }]); }, netOf = new Map(Object.entries(filter.nets).flatMap(([k, l]) => l.map((x) => [x, k] as const)));
    for (const p of s.parts) {
      const c = comps.get(p.comp)!, y = filter.symbols[c.symbols[p.part - 1]!]!, id = `SYM${count.sym++}`, place = `${pt(p.at)}${turned(p.turn ?? 0, p.flip)}${p.flip ? ' (MIRROR)' : ''}`, value = filter.values[p.ref];
      const ys = y.lines.flat().map((l) => at({ ...p, at: [0, 0] }, l)[1]), top = Math.max(...ys), foot = Math.min(...ys), loc = (x: XY, more = ''): string => `(ATTRLOC TC1 ${pt([p.at[0] + x[0], p.at[1] + x[1]])}${more})`;
      out.push(c.power ? `  (SYMBOL ${id} ${symbolId.get(c.name)} ${sheet} ${place} (SYMBOLVARIANT (GLOBALSIGNAL ${q(c.name)})))` : `  (SYMBOL ${id} ${symbolId.get(c.name)} ${sheet} ${place} (COMP ${q(p.ref)} ${loc([0, top + (value ? 130 : 30)])}) (PARTREF PAR${partIds.indexOf(c.name)} ${loc([0, foot - 30], ' (ALIGN TOPLEFT)')})${c.parts > 1 ? ` (GATE "${'AB'[p.part - 1]}")` : ''} ${y.pins.map((x) => { const d = c.pins.find((k) => k[2] === p.part && k[3] === x.num)!; return `(SYMPINNAME ${x.num} ${q(d[0])} (ATTRLOC TC0 ${pt(at(p, x.at))}))`; }).join(' ')}${value ? ` (ATTR AT3 ${q(value)} ${loc([0, top + 30])})` : ''})`);
      for (const x of y.pins) { const d = c.pins.find((k) => k[2] === p.part && k[3] === x.num)!, net = netOf.get(`${p.ref}-${d[0]}`); if (!net) continue; const t = `P${count.term++}`; add(net, `(TERM ${t} ${id} ${x.num}${c.power && c.name !== 'GND' ? ` (SIGLOC TC1 ${pt(at(p, [0, 150]))})` : ''})`); hold(net, at(p, end(x)), t); }
    }
    // Where a net leaves the sheet: at its block, or at a flag
    for (const p of s.ports) {
      if (p.type === 19) continue;
      if (through.includes(p.net) && !doors[si]!.has(p.net)) { const t = `BLKT${count.block++}`; add(p.net, `(BLOCKTERM ${t} BI${si} ${through.indexOf(p.net) + 1} (SIGLOC TC1 ${pt(p.at)}))`); doors[si]!.set(p.net, p.at); hold(p.net, p.at, t); continue; }
      const id = `SYM${count.sym++}`, t = `P${count.term++}`;
      out.push(`  (SYMBOL ${id} LF ${sheet} ${pt(p.at)} (SYMBOLVARIANT (SIGNALREF)))`); add(p.net, `(TERM ${t} ${id} 1 (SIGLOC TC1 ${pt(p.at)}))`); hold(p.net, p.at, t);
    }
    s.buses.forEach((b, i) => out.push(`  (BUS B${si}${i} LC1 ${sheet} (OPENSHAPE ${b.pts.map(pt).join(' ')}) (BUSNAME ${q(b.net)}) (SIGLOC TC1 ${pt([b.pts[0][0], b.pts[0][1] + 30])}))`));
    for (const e of s.entries) { const w = rot([0, 100], e.turn), to: XY = [e.at[0] + w[0], e.at[1] + w[1]], t = `BT${count.bus++}`; add(e.net, `(BUSTERM ${t} B${si}${s.buses.findIndex((b) => b.net === e.bus)} ${pt(e.at)} ${pt(to)})`); hold(e.net, to, t); }
    // Wires from one place to the next: their ends, and the pins and joints on their way
    const ends = new Map<string, number>();
    for (const w of s.wires) { for (const p of [w.pts[0]!, w.pts.at(-1)!]) ends.set(`${w.net} ${key(p)}`, (ends.get(`${w.net} ${key(p)}`) ?? 0) + 1); }
    for (const w of s.wires) {
      const node = (p: XY): string => {
        const had = pins.get(key(p))?.find((x) => x.net === w.net)?.id;
        if (had) return had;
        const joint = s.joints.some((j) => key(j) === key(p)) || (ends.get(`${w.net} ${key(p)}`) ?? 0) > 1, id = joint ? `JP${count.joint++}` : `D${count.end++}`, t = w.name && key(w.name.at) === key(p) || !joint ? ` (SIGLOC TC0 ${pt([p[0], p[1] + 20])})` : '';
        add(w.net, `(${joint ? 'JPT' : 'DANGLER'} ${id} TC0 ${sheet} ${pt(p)}${t})`); hold(w.net, p, id);
        return id;
      };
      let from = node(w.pts[0]!), way: XY[] = [w.pts[0]!];
      for (const p of w.pts.slice(1)) { way.push(p); if (p !== w.pts.at(-1) && !pins.get(key(p))?.some((x) => x.net === w.net) && !s.joints.some((j) => key(j) === key(p))) continue; const to = node(p); add(w.net, `(CONN ${from} ${to} W0 ${sheet}${way.length > 2 || (way.length === 2 && si) ? ` (PATH ${way.map(pt).join(' ')})` : ''} (CONLINECODE LC0))`); from = to; way = [p]; }
    }
    let k = 0;
    for (const l of s.lines) out.push(`  (FIGURE FG${si}${k++} LC2 ${si ? sheet : 'ALL_SHEETS'} (OPENSHAPE ${pt(l[0])} ${pt(l[1])}))`);
    for (const a of s.arcs) out.push(`  (FIGURE FG${si}${k++} LC1 ${sheet} (OPENSHAPE ${pt(a[1])} (ACWARC ${pt(a[0])} ${pt(a[2])})))`);
    for (const a of s.polys) out.push(`  (FIGURE FG${si}${k++} LC1 ${sheet} (HATCHED HC0 ${[...a, a[0]!].map(pt).join(' ')}))`);
    if (!si) out.push(`  (TEXT TT0 "Low-pass filter" TC2 ${sheet} ${pt([9000, 700])} (ALIGN CENTERCENTER))`, `  (TEXT TT1 "Drawn for\\nthe tests" TC1 ${sheet} ${pt([9000, 400])})`, `  (TEXT TT2 "Sheet <@SHEET_NUMBER1@> of <@NUM_OF_SHEETS3@>, not 'READY'" TC1 ${sheet} ${pt([500, 7000])} (ORIENT 90000))`);
  });
  // The sheet above: a box for each, joined by the nets that go through
  filter.sheets.forEach((s, si) => {
    const x = si ? 4000 : 1000, side = si ? 4000 : 2500, outer = `BO${si}`;
    out.push(`  (BLOCK ${outer} SH9 (CHILD SH${si}) (BLOCKNAME ${q(`${s.name} stage`)}) ${through.map((_, i) => `(TERMINAL ${i + 1} TC0 ${pt([side + (si ? 5 : -5), 3000 - 300 * i])})`).join(' ')} (FIGURE FIG0 LC1 SH9 (OUTLINE ${([[x, 2000], [x + 1500, 2000], [x + 1500, 3500], [x, 3500], [x, 2000]] as XY[]).map(pt).join(' ')})))`);
    out.push(`  (BLOCK BI${si} SH${si} (PARENT SH9) ${[...doors[si]!].map(([net, p]) => `(TERMINAL ${through.indexOf(net) + 1} TC0 ${pt(p)})`).join(' ')})`);
    through.forEach((net, i) => { if (doors[si]!.has(net)) add(net, `(BLOCKTERM BLKT9${si}${i} ${outer} ${i + 1} (SIGLOC TC1 ${pt([side, 3020 - 300 * i])}))`); });
  });
  through.forEach((net, i) => { if (doors.every((d) => d.has(net))) add(net, `(CONN BLKT90${i} BLKT91${i} W0 SH9)`); });
  let k = 0;
  for (const [net, l] of nets) out.push(`  (NET N${k} (NETCODE W0) ${/^NET\d/.test(net) ? `(SIGNUM ${100 + k})` : `(SIGNAME ${q(bar(net))})`}\n    ${[...l.filter((x) => !x.startsWith('(CONN')), ...l.filter((x) => x.startsWith('(CONN'))].join('\n    ')})`), k++;
  out.push(' )', ')');
  const text = out.join('\r\n');
  return o.version ? text.replace('DESIGN 2 19', `DESIGN 2 ${o.version}`).replace(o.version < 9 ? /\(ORIENT (\d+)00\)/g : /$^/, '(ORIENT $1)') : text;
}

/* ── the board ── */
/** P-CAD's layers of the filter's board as this program has them: copper 6 and 7, the rest by what they are. */
const LAYER: Record<number, string> = { 1: 'LAY6', 2: 'LAY7', 6: 'LAY8', 7: 'LAY9', 10: 'LAY14', 11: 'LAY15' };
const LAYERDEFS = `(LAYERDEFS (LAYERSTACK LAY8 LAY10 LAY12 LAY6 LAY20 LAY7 LAY13 LAY11 LAY9) (LAYER LAY0 "(All Layers)" (ALLLAYER)) (LAYER LAY1 "(All Electrical Layers)" (ALLELEC)) (LAYER LAY2 "(All Documentation Layers)" (ALLDOC)) (LAYER LAY3 "(Undefined)" (NOLAYER)) (LAYER LAY6 "Component side" (ELEC 1 (BIAS UNBIASED))) (LAYER LAY20 "GND" (POWER 2)) (LAYER LAY7 "Solder side" (ELEC 3 (BIAS UNBIASED))) ${([['8', 'Top silk', 1, 'SILKSCREEN'], ['9', 'Bottom silk', 3, ''], ['10', 'Top solder resist', 1, 'SOLDERRESIST'], ['11', 'Bottom solder resist', 3, 'SOLDERRESIST'], ['12', 'Top paste', 1, 'PASTE'], ['13', 'Bottom paste', 3, ''], ['14', 'Top assembly', 1, 'ASSEMBLY'], ['15', 'Bottom assembly', 3, 'ASSEMBLY']] as const).map(([i, nm, p, s]) => `(LAYER LAY${i} "${nm}" (NONELEC ${p})${s ? ` (LASUBTYP LAYERSUBTYPE_${s})` : ''})`).join(' ')} (LAYER LAY16 "Drawing" (DOC)) ${[[6, 7], [8, 9], [10, 11], [12, 13], [14, 15]].flatMap(([a, b]) => [[a, b], [b, a]]).map(([a, b]) => `(SWAPPAIR LAY${a} LAY${b})`).join(' ')})`;
/** Pads' shapes: what is drawn round them of rectangles and fingers is said to the left and the right. */
const PADS: Record<string, string> = {
  '(Default)': `(ROUND ${n(60)}) (DRILL ${n(38)})`, SQ: `(SQUARE ${n(60)}) (DRILL ${n(38)})`, S36: `(ROUNDED ${n(40)} ${n(-2)} ${n(-2)} ${n(5)}) (PADREASSIGN LAY10 (RECTANGLE ${n(48)} ${n(-2)} ${n(-2)}))`, SO: `(RECTANGLE ${n(24)} ${n(28)} ${n(28)} (ORIENT 90000)) (PADREASSIGN LAY12 (RECTANGLE ${n(20)} ${n(25)} ${n(25)} (ORIENT 90000)))`,
  OV: `(FINGER ${n(24)} ${n(10)} ${n(10)} (ORIENT 90000))`, SCREW: `(ROUND ${n(20)}) (DRILL ${n(125)} (NONPLATED)) (PADREASSIGN LAY10 (ROUND ${n(140)})) (PADREASSIGN LAY11 (ROUND ${n(140)}))`, TAB: `(BULLET ${n(60)} 0 ${n(40)}) (DRILL ${n(30)}) (DRILLLENGTH ${n(20)})`, TEST: `(OCTAGON ${n(50)}) (PADREASSIGN LAY10 (OCTAGON 0))`,
};
const padIds = Object.keys(PADS), CODES_PCB = `${CODES} ${NAMES} (COPPERCODE CC0 "Pour" ${n(10)}) (COPPERCODE CC1 "Relief" ${n(15)}) (ROUTECODE W0 "Signal" ${n(8)} (MINWIDTH ${n(6)})) (ROUTECODE W1 "Wide" ${n(12)}) ${[['T_T', 8], ['T_P', 8], ['T_V', 8], ['T_C', 10], ['T_B', 20], ['P_P', 8], ['P_V', 8], ['P_C', 12], ['V_V', 8], ['V_C', 10], ['C_B', 20], ['H_H', 10]].map(([k, v]) => `(SPACINGCODE ${k} ${n(Number(v))})`).join(' ')} ${padIds.map((k, i) => `(PADCODE PC${i} ${q(k)} ${PADS[k]})`).join(' ')} (VIACODE VC0 "Via" (ROUND ${n(40)}) (DRILL ${n(18)})) (LAYERPAIR LP0 "(Through Hole)" 1 3 (VIACODEREF VC0))`;
const boardHead = (format: string): string[] => [...head('CADSTARPCB', format, CODES_PCB + ')').map((l) => l.replace('(ASSIGNMENTS (CODEDEFS', `(ASSIGNMENTS ${LAYERDEFS} (CODEDEFS`)), ' (TECHNOLOGY (UNITS THOU) (INTERLINEGAP 50) (ALLOWBARTEXT) (MAXPHYSLAYER 3))', ')'];
const footprint = (id: string, name: string): string => {
  const y = filterBoard.patterns[name]!, o: XY = [500, 500], P = (p: XY): string => pt([p[0] + o[0], p[1] + o[1]]), out = [`(SYMDEF ${id} ${q(name)} "" ${pt(o)}`];
  let k = 0;
  for (const [l, a, b] of y.lines) out.push(`(FIGURE FIG${k++} LC1 ${LAYER[l]} (OPENSHAPE ${P(a)} ${P(b)}))`);
  for (const [l, c, a, b] of y.arcs ?? []) out.push(`(FIGURE FIG${k++} LC1 ${LAYER[l]} (OPENSHAPE ${P(a)} (ACWARC ${P(c)} ${P(b)})))`);
  for (const [l, a] of y.polys ?? []) out.push(`(FIGURE FIG${k++} LC0 ${LAYER[l]} (SOLID ${[...a, a[0]!].map(P).join(' ')}))`);
  // (a word for the side that is up)
  out.push(`(TEXT TX0 "up" TC0 LAY14 ${P([0, 0])} (SWAPRULE NO_SWAP))`, `(TEXT TX1 "down" TC0 LAY14 ${P([0, 0])} (SWAPRULE USE_SWAP_LAYER))`);
  y.pads.forEach(([num, style, p, turn], i) => out.push(`(PAD ${i + 1} ${P(p)} PC${padIds.indexOf(style)} ${style === '(Default)' || style === 'SQ' ? 'THRU' : 'TOP'}${turned(turn ?? 0)} (EXITS FREE) (PADIDENTIFIER ${q(num)}))`));
  if (name === 'SO8') out.push(`(COMPCOPPER CC0 LAY6 (SOLID ${([[-40, -30], [40, -30], [40, 30], [-40, 30], [-40, -30]] as XY[]).map(P).join(' ')}) (ASSOCPIN 4))`, `(COMPAREA A0 LC0 LAY6 (OUTLINE ${([[-50, -40], [50, -40], [50, 40], [-50, 40], [-50, -40]] as XY[]).map(P).join(' ')}) (USAGE NO_VIAS))`);
  return `${out.join(' ')})`;
};
const patterns = Object.keys(filterBoard.patterns), HOLE = `(SYMDEF LH "HOLE" "3 mm" ${pt([0, 0])} (PAD 1 ${pt([0, 0])} PC${padIds.indexOf('SCREW')} THRU (PCBONLYPAD)))`, LOGO = `(SYMDEF LL "LOGO" "" ${pt([0, 0])} (FIGURE FIG0 LC1 LAY3 (SOLID ${([[0, 0], [400, 0], [400, 400], [0, 400], [0, 0]] as XY[]).map(pt).join(' ')} (CUTOUT ${([[100, 100], [300, 100], [300, 300], [100, 300], [100, 100]] as XY[]).map(pt).join(' ')}))))`;

/** `poured`: its ground poured in the file as in CADSTAR; else not poured there. */
export function cpa(o: { poured?: boolean } = {}): string {
  const b = filterBoard, partOf = new Map(filter.sheets.flatMap((s) => s.parts).map((p) => [p.ref, p.comp])), partIds = filter.comps.filter((c) => !c.power).map((c) => c.name), netNames = Object.keys(filter.nets), netId = (k: string): string => `N${netNames.indexOf(k)}`;
  const out = [...boardHead('LAYOUT'), ` (LIBRARY ${patterns.map((k, i) => footprint(`L${i}`, k)).join('\n  ')}\n  ${HOLE}\n  ${LOGO})`, ` (PARTS ${PARTS.join('\n  ')})`, ' (LAYOUT (NETSYNCH FULL)'];
  const [e1, e2, e3, e4] = b.edge.lines, a = b.edge.arcs[0]!;
  out.push(`  (BOARD BD0 LC1 (OUTLINE ${pt(e1![0])} ${pt(e2![0])} ${pt(e2![1])} (ACWARC ${pt(a[0])} ${pt(e3![0])}) ${pt(e4![0])} ${pt(e1![0])} (CUTOUT ${([[1900, 300], [2000, 300], [2000, 400], [1900, 400], [1900, 300]] as XY[]).map(pt).join(' ')})))`);
  b.parts.forEach((p, i) => { const f = p.flip ? ' (MIRROR)' : '', side = p.flip ? 1 : 0, y = b.patterns[p.pattern]!.words[0]!.at[1], v = filter.values[p.ref]; out.push(`  (COMP CMP${i} ${q(p.ref)} PAR${partIds.indexOf(partOf.get(p.ref)!)} L${patterns.indexOf(p.pattern)} ${pt(p.at)}${turned(p.turn ?? 0, p.flip)}${f} (TEXTLOC COMP_NAME TC1 LAY${8 + side} ${pt([p.at[0], p.at[1] + y])}${f} (ALIGN CENTERCENTER))${v ? ` (ATTR AT3 ${q(v)} (ATTRLOC TC0 LAY${14 + side} ${pt(p.at)}${f} (ALIGN CENTERCENTER)))` : ''}${p.ref === 'R4' ? ` (PADEXCEPTION 1 (PADCODEREF PC${padIds.indexOf('TEST')}))` : ''})`); });
  b.holes.forEach((h, i) => out.push(`  (COMP CMP${100 + i} "H${i + 1}" NO_PART LH ${pt(h.at)})`));
  const pinOf = (x: string): string | undefined => { const [ref, des] = [x.slice(0, x.indexOf('-')), x.slice(x.indexOf('-') + 1)], i = b.parts.findIndex((p) => p.ref === ref); return i < 0 ? undefined : `CMP${i} ${b.patterns[b.parts[i]!.pattern]!.pads.findIndex((p) => p[0] === des) + 1}`; };
  for (const net of netNames) {
    const l: string[] = [], conn: string[] = [];
    filter.nets[net]!.forEach((x, i) => { const p = pinOf(x); if (p) l.push(`(PIN P${i} ${p})`); });
    b.vias.filter((v) => v.net === net).forEach((v, i) => l.push(`(VIA V${i} VC0 LP0 ${pt(v.at)})`));
    b.tracks.filter((t) => t.net === net).forEach((t, i) => { l.push(`(JPT JP${2 * i} ${LAYER[t.layer]} ${pt(t.pts[0]!)})`, `(JPT JP${2 * i + 1} ${LAYER[t.layer]} ${pt(t.pts.at(-1)!)})`); conn.push(`(CONN JP${2 * i} JP${2 * i + 1} W${t.width === 12 ? 1 : 0} (ROUTE ${LAYER[t.layer]} ${pt(t.pts[0]!)} ${t.pts.slice(1).map((p) => `${t.width === 12 ? `(ROUTEWIDTH ${n(12)}) ` : ''}${pt(p)}`).join(' ')}))`); });
    out.push(`  (NET ${netId(net)} (NETCODE W${net === 'IN' ? 1 : 0}) ${/^NET\d/.test(net) ? `(SIGNUM ${100 + netNames.indexOf(net)})` : `(SIGNAME ${q(bar(net))})`} ${[...l, ...conn].join(' ')})`);
  }
  const ring = (l: XY[]): string => [...l, l[0]!].map(pt).join(' '), g = b.pours[0]!, inset = (l: XY[], d: number): XY[] => l.map(([x, y]) => [x + (x < 1200 ? d : -d), y + (y < 800 ? d : -d)]);
  const template = (id: string, layer: string, pts: XY[], more: string): string => `  (TEMPLATE ${id} LC0 "Ground ${id}" ${netId('GND')} ${layer} (POURING CC0 CC1 ${n(10)} ${n(10)} ${n(5)} 0 0 NONE NONE (NOVIARELIEF)) (OUTLINE ${ring(pts)}${more}))`;
  out.push(template('TPL0', 'LAY7', g.pts, ` (CUTOUT ${ring([[1000, 100], [1400, 100], [1400, 300], [1000, 300]])})`), template('TPL1', 'LAY6', [[1800, 1300], [2100, 1300], [2100, 1500], [1800, 1500]], ''));
  // (its pen is 10 wide: the shape is 5 in from the copper's edge)
  if (o.poured !== false) out.push(`  (COPPER COP0 CC0 LAY7 (SOLID ${ring(inset(g.pts, 5))} (CUTOUT ${pt([400, 640])} (ACWSEMI ${pt([400, 560])}) ${pt([1500, 560])} (ACWSEMI ${pt([1500, 640])}) ${pt([400, 640])}) (CUTOUT ${ring([[1595, 615], [1805, 615], [1805, 785], [1595, 785]])}) (CUTOUT ${ring([[995, 95], [1405, 95], [1405, 305], [995, 305]])})) (NETREF ${netId('GND')}) (POURED TPL0))`, `  (COPPER COP1 CC1 LAY7 (OPENSHAPE ${pt([340, 600])} ${pt([357, 600])}) (NETREF ${netId('GND')}) (POURED TPL0))`);
  out.push(`  (COPPER COP2 CC0 LAY6 (SOLID ${ring([[1500, 200], [1700, 200], [1700, 300], [1500, 300]])}) (NETREF ${netId('+5V')}))`, `  (AREA A0 LC0 "Aerial" LAY6 (OUTLINE ${ring([[1500, 1300], [1700, 1300], [1700, 1500], [1500, 1500]])}) (USAGE KEEPOUT NO_TRACKS))`);
  for (const t of b.texts) out.push(`  (TEXT TX${t.layer} ${q(t.words)} TC1 ${LAYER[t.layer]} ${pt(t.at)}${t.flip ? ' (MIRROR)' : ''} (ALIGN CENTERCENTER))`);
  out.push(`  (DOCSYMBOL DS0 LL LAY8 ${pt([1300, 1300])} (SCALE 1 4) (ORIENT 90000))`, `  (DIMENSIONS (LINEARDIM LAY16 DIMENSION_ORTHOGONAL 1 (DIMREF DIM1) (UNITS THOU) (DIMARROW ${n(30)} (ARROWSTYLE DIMENSION_ARROWOPEN) (ARROWANGLEA 20000) (ARROWANGLEB 20000)) (DIMTEXT 0 0 (TXTSTYLE DIMENSION_INTERNAL)) (EXTLINE LC0 0 0 ${pt([0, 0])} ${pt([2400, 0])}) (LINEARLINE LC0 (DIMLINETYPE DIMENSION_INTERNAL) ${pt([0, -200])} ${pt([2400, -200])}) (TEXT TX0 "<@DISTANCE2400@><@UNITS SHORTthou@>" TC0 LAY16 ${pt([1200, -190])})))`, ' )', ')');
  return out.join('\r\n');
}

/* ── the libraries ── */
export const symbols = (): string => [...head('CADSTARSCM', 'SYMBOL', `${CODES})`), ' (SETTINGS (UNITS THOU) (ALLOWBARTEXT))', ')', ` (LIBRARY ${DEFS.filter((d) => !d.includes('GLOBALSIGNAL')).join('\n  ')})`, ')'].join('\r\n');
export const footprints = (): string => [...boardHead('LIBRARY'), ` (LIBRARY ${patterns.map((k, i) => footprint(`L${i}`, k)).join('\n  ')})`, ')'].join('\r\n');
/** Pins of the amplifier's second half in another order than the pads: what a parts library is for. */
export const parts = (): string => ['# FORMAT 32', "+N0 'root'", "+N1 N0 'RES' 'CAP'&", "'AMP2' 'CNT1' 'HDR4'", '', ...filter.comps.filter((c) => !c.power).flatMap((c) => {
  const TYPE = ['U', 'U', 'I', 'N', 'T', 'Y', 'U', 'U', 'U', 'TD', 'P'], of = (g: number): string => c.pins.filter((p) => p[2] === g).sort((a, b) => a[3] - b[3]).map((p) => `${p[0]}.0!${TYPE[p[4]]}`).join(' ');
  return [`.${c.name} (${c.pins.length}00) :2${c.about ? ` ;${c.about}` : ''}`, c.pattern, `*STM ${c.prefix}`, `*DFN ${c.name}`, `*MXP ${c.pins.length}`, ...(c.name === 'CNT1' ? [`*PLB ${c.pins.slice(0, 4).map((p) => `${p[0]}="${bar(p[1])}"`).join(' &\r\n')}`, '*PNM 1=A1 2=A2'] : []), '~"Maker" (Nobody)', '$!Checked (yes)', ...c.symbols.flatMap((_, g) => [c.name, of(g + 1)]), ...c.pins.filter((p) => !p[2]).map((p) => `/${p[1]} ${p[0]}.0!P`), ''];
}), '.END', ''].join('\r\n');
/** An archive's letters are those of Windows' Western page. */
export const bytes = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0));
