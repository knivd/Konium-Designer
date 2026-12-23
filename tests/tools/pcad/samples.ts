/**
 * A schematic of this project's own, as P-CAD's two kinds of file have it: `asText` writes the text, `asBinary`
 * the packed one (tests/tools/pcad/binary.ts). A filter with a flag: two sheets, a double amplifier with
 * its supply pins in no symbol, parts turned and turned over, supplies, ports, a bus, a wire over a foreign pin.
 */
export type XY = [number, number];
export interface SPin { num: number; at: XY; length: number; turn: number; dot?: boolean; clock?: boolean; show?: boolean }
export interface SText { at: XY; words: string; turn?: number; just?: number; style?: string; flip?: boolean }
export interface SSymbol { pins: SPin[]; lines: [XY, XY][]; arcs?: [XY, XY, XY][]; polys?: XY[][]; attrs: ({ name: string; shown: boolean } & Omit<SText, 'words'>)[]; texts?: SText[] }
export interface SComp { name: string; prefix: string; power?: boolean; parts: number; symbols: string[]; pattern: string; /** number, name, gate, pin in the symbol, type */ pins: [string, string, number, number, number][]; about?: string }
export interface SPart { ref: string; comp: string; part: number; at: XY; turn?: number; flip?: boolean }
export interface SSheet {
  name: string; parts: SPart[]; wires: { net: string; pts: XY[]; name?: SText }[]; buses: { net: string; pts: [XY, XY] }[]; joints: XY[];
  ports: { at: XY; net: string; type: number; turn?: number }[]; /** The point on the bus, and which way its wire is: 0 up, 90 left, 180 down, 270 right. */ entries: { at: XY; bus: string; turn: number; net: string }[];
  lines: [XY, XY][]; texts: SText[]; arcs: [XY, XY, XY][]; polys: XY[][];
}
export interface SDesign { name: string; size: XY; styles: { name: string; height: number; font?: string }[]; symbols: Record<string, SSymbol>; comps: SComp[]; values: Record<string, string>; sheets: SSheet[]; nets: Record<string, string[]>; fields: Record<string, string> }

const box = (x0: number, y0: number, x1: number, y1: number): [XY, XY][] => [[[x0, y0], [x1, y0]], [[x1, y0], [x1, y1]], [[x1, y1], [x0, y1]], [[x0, y1], [x0, y0]]];
const words = (x: number, top: number, foot: number): SSymbol['attrs'] => [{ name: 'RefDes', shown: true, at: [x, top], just: 1 }, { name: 'Type', shown: true, at: [x, foot], just: 9 }, { name: 'Value', shown: true, at: [x, foot - 120], just: 9 }];

export const filter: SDesign = {
  name: 'Filter', size: [17_000, 11_000],
  styles: [{ name: '(Default)', height: 100 }, { name: '(WireStyle)', height: 60 }, { name: '(PortStyle)', height: 80 }, { name: 'Title', height: 200, font: 'Tahoma' }],
  symbols: {
    RES: { pins: [{ num: 1, at: [100, 0], length: 100, turn: 180 }, { num: 2, at: [300, 0], length: 100, turn: 0 }], lines: box(100, -40, 300, 40), attrs: words(200, 60, -60) },
    CAP: { pins: [{ num: 1, at: [0, 40], length: 160, turn: 90 }, { num: 2, at: [0, -40], length: 160, turn: 270 }], lines: [[[-80, 40], [80, 40]], [[-80, -40], [80, -40]]], attrs: words(200, 60, -60) },
    AMP: { pins: [{ num: 1, at: [0, 100], length: 200, turn: 180, dot: true, show: true }, { num: 2, at: [0, -100], length: 200, turn: 180, show: true }, { num: 3, at: [400, 0], length: 200, turn: 0, show: true }], lines: [[[0, -200], [0, 200]], [[0, 200], [400, 0]], [[400, 0], [0, -200]]], attrs: words(200, 220, -220) },
    CNT: { pins: [{ num: 1, at: [0, 300], length: 200, turn: 180, clock: true, show: true }, { num: 2, at: [0, 100], length: 200, turn: 180, dot: true, show: true }, { num: 3, at: [400, 300], length: 200, turn: 0, show: true }, { num: 4, at: [400, 100], length: 200, turn: 0, show: true }], lines: box(0, 0, 400, 400), arcs: [[[200, 200], [260, 200], [200, 260]]], texts: [{ at: [200, 350], words: 'T', just: 5 }], attrs: words(200, 420, -20) },
    HDR: { pins: [400, 300, 200, 100].map((y, i) => ({ num: i + 1, at: [200, y] as XY, length: 200, turn: 0 })), lines: box(0, 0, 200, 500), polys: [[[60, 460], [140, 460], [100, 490]]], attrs: words(100, 520, -20) },
    BAR: { pins: [{ num: 1, at: [0, -100], length: 100, turn: 90 }], lines: [[[-60, -100], [60, -100]]], attrs: [{ name: 'RefDes', shown: false, at: [0, 0] }, { name: 'Type', shown: false, at: [0, -200] }] },
    ARROW: { pins: [{ num: 1, at: [0, 100], length: 100, turn: 270 }], lines: [[[-40, 100], [0, 180]], [[0, 180], [40, 100]]], attrs: [{ name: 'RefDes', shown: false, at: [0, 0] }, { name: 'Type', shown: true, at: [0, 200], just: 1 }] },
  },
  comps: [
    { name: 'RES', prefix: 'R', parts: 1, symbols: ['RES'], pattern: 'R0603', pins: [['1', '1', 1, 1, 1], ['2', '2', 1, 2, 1]] },
    { name: 'CAP', prefix: 'C', parts: 1, symbols: ['CAP'], pattern: 'C0603', pins: [['1', '1', 1, 1, 1], ['2', '2', 1, 2, 1]] },
    { name: 'AMP2', prefix: 'U', parts: 2, symbols: ['AMP', 'AMP'], pattern: 'SO8', about: 'Two amplifiers', pins: [['1', 'OUT', 1, 3, 3], ['2', 'IN-', 1, 1, 2], ['3', 'IN+', 1, 2, 2], ['5', 'IN+', 2, 2, 2], ['6', 'IN-', 2, 1, 2], ['7', 'OUT', 2, 3, 3], ['8', '+5V', 0, 0, 10], ['4', 'GND', 0, 0, 10]] },
    { name: 'CNT1', prefix: 'U', parts: 1, symbols: ['CNT'], pattern: 'SOT23-6', pins: [['1', 'CLK', 1, 1, 2], ['2', '~OE', 1, 2, 2], ['3', 'Q', 1, 3, 9], ['4', '~Q', 1, 4, 3], ['5', '+5V', 0, 0, 10]] },
    { name: 'HDR4', prefix: 'J', parts: 1, symbols: ['HDR'], pattern: 'HDR1X4', pins: ['1', '2', '3', '4'].map((n, i) => [n, n, 1, i + 1, 1]) },
    { name: 'GND', prefix: 'PWR', power: true, parts: 1, symbols: ['BAR'], pattern: '', pins: [['GND', 'GND', 1, 1, 10]] },
    { name: '+5V', prefix: 'PWR', power: true, parts: 1, symbols: ['ARROW'], pattern: '', pins: [['+5V', '+5V', 1, 1, 10]] },
  ],
  values: { R1: '10k', R2: '4k7', R3: '1k', R4: '1k', C1: '100n' },
  sheets: [{
    name: 'Input',
    parts: [{ ref: 'J1', comp: 'HDR4', part: 1, at: [1000, 5000] }, { ref: 'R1', comp: 'RES', part: 1, at: [2000, 5400] }, { ref: 'C1', comp: 'CAP', part: 1, at: [2700, 5200] }, { ref: 'U1', comp: 'AMP2', part: 1, at: [3200, 5500] },
      { ref: 'PWR1', comp: 'GND', part: 1, at: [2700, 5000] }, { ref: 'PWR2', comp: '+5V', part: 1, at: [1700, 5600] }, { ref: 'PWR3', comp: 'GND', part: 1, at: [1400, 4900] }],
    wires: [{ net: 'IN', pts: [[1400, 5400], [2000, 5400]], name: { at: [1500, 5400], words: 'IN', style: '(WireStyle)' } }, { net: 'NET00001', pts: [[2400, 5400], [2700, 5400], [3000, 5400]] },
      { net: 'BUF', pts: [[3000, 5600], [3000, 5900], [4000, 5900], [4000, 5500], [3800, 5500]] }, { net: 'BUF', pts: [[4000, 5500], [4400, 5500]] },
      { net: '+5V', pts: [[1400, 5300], [1700, 5300], [1700, 5600]] }, { net: 'CLK', pts: [[1400, 5200], [1800, 5200]] }, { net: 'GND', pts: [[1400, 5100], [1400, 4900]] }],
    buses: [], joints: [[2700, 5400], [4000, 5500]], entries: [], ports: [{ at: [4400, 5500], net: 'BUF', type: 2 }, { at: [1800, 5200], net: 'CLK', type: 19 }],
    lines: box(200, 200, 11_000, 8000), arcs: [[[9000, 7000], [9200, 7000], [9000, 7200]]], polys: [[[9600, 7000], [9800, 7000], [9700, 7200]]],
    texts: [{ at: [9000, 700], words: 'ФИЛЬТР НИЖНИХ ЧАСТОТ', just: 5, style: 'Title' }, { at: [9000, 400], words: 'Drawn for the tests', style: '(Default)' }, { at: [500, 7000], words: 'upwards', turn: 90 }],
  }, {
    name: 'Output',
    parts: [{ ref: 'R2', comp: 'RES', part: 1, at: [2400, 6000] }, { ref: 'U1', comp: 'AMP2', part: 2, at: [4000, 6100], flip: true }, { ref: 'U2', comp: 'CNT1', part: 1, at: [6500, 5800], turn: 90 }, { ref: 'J2', comp: 'HDR4', part: 1, at: [8000, 7200], turn: 180 },
      { ref: 'R3', comp: 'RES', part: 1, at: [2800, 4500] }, { ref: 'R4', comp: 'RES', part: 1, at: [3200, 4500] },
      { ref: 'PWR4', comp: 'GND', part: 1, at: [6400, 5300] }, { ref: 'PWR5', comp: 'GND', part: 1, at: [7600, 7100], turn: 180 }, { ref: 'PWR6', comp: 'GND', part: 1, at: [3600, 4500], turn: 90, flip: true }],
    wires: [{ net: 'BUF', pts: [[2000, 6000], [2400, 6000]] }, { net: 'NET00002', pts: [[2800, 6000], [2800, 5700], [4400, 5700], [4400, 6000], [4200, 6000]] },
      { net: 'OUT', pts: [[3400, 6100], [3200, 6100], [3200, 6500], [4400, 6500], [4400, 6200], [4200, 6200]], name: { at: [3500, 6500], words: 'OUT', style: '(WireStyle)' } },
      { net: 'CLK', pts: [[6200, 5600], [6200, 5200]] }, { net: 'GND', pts: [[6400, 5600], [6400, 5300]] }, { net: 'Q0', pts: [[6200, 6400], [6200, 6800]] }, { net: '~Q0', pts: [[6400, 6400], [6400, 6800]] },
      { net: 'Q0', pts: [[7600, 6800], [7300, 6800]], name: { at: [7300, 6800], words: 'Q0', style: '(WireStyle)' } }, { net: '~Q0', pts: [[7600, 6900], [7300, 6900]] }, { net: 'OUT', pts: [[7600, 7000], [7300, 7000]] },
      // (over the place where R3 and R4 meet, which it does not join)
      { net: 'CLK', pts: [[3200, 4200], [3200, 4800]] }, { net: 'BUF', pts: [[2800, 4500], [2500, 4500]] }],
    buses: [{ net: 'QBUS', pts: [[6000, 6900], [7000, 6900]] }], joints: [], entries: [{ at: [6200, 6900], bus: 'QBUS', turn: 180, net: 'Q0' }, { at: [6400, 6900], bus: 'QBUS', turn: 180, net: '~Q0' }],
    ports: [{ at: [2000, 6000], net: 'BUF', type: 2, turn: 180 }, { at: [6200, 5200], net: 'CLK', type: 7, turn: 180 }, { at: [3200, 4800], net: 'CLK', type: 19 }, { at: [2500, 4500], net: 'BUF', type: 8, turn: 180 }],
    lines: box(200, 200, 11_000, 8000), arcs: [], polys: [], texts: [],
  }],
  nets: {
    IN: ['J1-1', 'R1-1'], NET00001: ['R1-2', 'C1-1', 'U1-3'], BUF: ['U1-1', 'U1-2', 'R2-1', 'R3-1'], NET00002: ['R2-2', 'U1-5'], OUT: ['U1-6', 'U1-7', 'J2-3'], NET00003: ['R3-2', 'R4-1'],
    CLK: ['J1-3', 'U2-1'], Q0: ['U2-3', 'J2-1'], '~Q0': ['U2-4', 'J2-2'], '+5V': ['J1-2', 'PWR2-+5V', 'U1-8', 'U2-5'],
    GND: ['C1-2', 'PWR1-GND', 'J1-4', 'PWR3-GND', 'U2-2', 'PWR4-GND', 'J2-4', 'PWR5-GND', 'R4-2', 'PWR6-GND', 'U1-4'],
  },
  fields: { Title: 'Low-pass filter', Author: 'Tests', Revision: 'B', 'Drawing Number': 'KD-7' },
};

const JUST = ['LowerLeft', 'LowerCenter', 'LowerRight', '', 'Left', 'Center', 'Right', '', 'UpperLeft', 'UpperCenter', 'UpperRight'], TYPE = ['Unknown', 'Passive', 'Input', 'Output', 'Bidirectional', 'OpenH', 'OpenL', 'PassiveH', 'PassiveL', '3-State', 'Power'];
const PORT = (t: number): string => { const k = t - 1, flat = k % 2 ? 'Horz' : 'Vert'; return k < 16 ? `${['NoAngle', 'LeftAngle', 'RightAngle', 'BothAngle'][(k >> 1) % 4]}_${k < 8 ? 'Sgl' : 'Dbl'}_${flat}` : `${k % 4 < 2 ? 'VertLine' : 'NoOutline'}_${k < 20 ? 'Sgl' : 'Dbl'}_${flat}`; };

/** The text P-CAD saves as ASCII. `unit`: the file's own; a style's sizes always say theirs. */
export function asText(d: SDesign, unit: 'mil' | 'mm' = 'mil', program = 'P-CAD 2006 Schematic'): string {
  const n = (v: number): string => (unit === 'mm' ? (v * 0.0254).toFixed(4) : v.toFixed(1)), p = (q: XY): string => `(pt ${n(q[0])} ${n(q[1])})`, s = (w: string): string => `"${w.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`;
  const look = (t: { turn?: number; flip?: boolean; just?: number; style?: string }): string => `${t.turn ? ` (rotation ${t.turn.toFixed(1)})` : ''}${t.flip ? ' (isFlipped True)' : ''}${t.just ? ` (justify ${JUST[t.just]})` : ''} (textStyleRef ${s(t.style ?? '(Default)')})`;
  const text = (t: SText): string => `(text ${p(t.at)} ${s(t.words)}${look(t)})`, line = (l: [XY, XY]): string => `(line ${p(l[0])} ${p(l[1])} (width ${n(10)}))`, arc = (a: [XY, XY, XY]): string => `(triplePointArc ${a.map(p).join(' ')} (width ${n(10)}))`;
  const o: string[] = [`ACCEL_ASCII "C:\\\\Work\\\\${d.name}.sch"`, `(asciiHeader (asciiVersion 3 0) (program "${program}" "V19.02.958") (fileUnits ${unit}) )`, '; what the parts are', '(library "Library_1"'];
  for (const t of d.styles) o.push(`  (textStyleDef ${s(t.name)} (font (fontType Stroke) (fontFace "QUALITY") (fontHeight ${t.height}.0 mil) (strokeWidth 10.0mil))${t.font ? ` (font (fontType TrueType) (fontFace ${s(t.font)}) (fontHeight ${t.height}.0 mil) (fontWeight 700))` : ''} (textStyleAllowTType ${t.font ? 'True' : 'False'}) (textStyleDisplayTType ${t.font ? 'True' : 'False'}))`);
  for (const [name, y] of Object.entries(d.symbols)) {
    o.push(`  (symbolDef ${s(name)} (originalName ${s(name)})`);
    for (const q of y.pins) o.push(`    (pin (pinNum ${q.num}) ${p(q.at)}${q.turn ? ` (rotation ${q.turn}.0)` : ''} (pinLength ${n(q.length)})${q.dot ? ' (outsideEdgeStyle Dot)' : ''}${q.clock ? ' (insideEdgeStyle Clock)' : ''} (pinDisplay${q.show ? ' (dispPinName True)' : ''} (dispPinDes True)) (pinDes ${text({ at: q.at, words: String(q.num) })}) (defaultPinDes "${q.num}"))`);
    for (const l of y.lines) o.push(`    ${line(l)}`);
    for (const a of y.arcs ?? []) o.push(`    ${arc(a)}`);
    for (const a of y.polys ?? []) o.push(`    (poly ${a.map(p).join(' ')})`);
    for (const t of y.texts ?? []) o.push(`    ${text(t)}`);
    for (const a of y.attrs) o.push(`    (attr ${s(a.name)} "" ${p(a.at)}${a.shown ? ' (isVisible True)' : ''}${look(a)})`);
    o.push('  )');
  }
  for (const c of d.comps) {
    o.push(`  (compDef ${s(c.name)} (originalName ${s(c.name)}) (compHeader (sourceLibrary "OWN.LIB") (numPins ${c.pins.length}) (numParts ${c.parts})${c.power ? ' (compType Power)' : ''} (refDesPrefix ${s(c.prefix)}))`);
    for (const [des, name, part, sym, type] of c.pins) o.push(`    (compPin ${s(des)} (pinName ${s(name)}) (partNum ${part}) (symPinNum ${sym}) (gateEq 1) (pinEq 0) (pinType ${TYPE[type]}))`);
    c.symbols.forEach((y, i) => o.push(`    (attachedSymbol (partNum ${i + 1}) (altType Normal) (symbolName ${s(y)}))`));
    if (c.pattern) o.push(`    (attachedPattern (patternNum 1) (patternName ${s(c.pattern)}) (numPads ${c.pins.length}) (padPinMap ${c.pins.map(([des], i) => `(padNum ${i + 1}) (compPinRef ${s(des)})`).join(' ')}))`);
    if (c.about) o.push(`    (attr "Description" ${s(c.about)})`);
    o.push('  )');
  }
  o.push(')', '(netlist "Netlist_1"');
  for (const [ref, comp] of new Map(d.sheets.flatMap((h) => h.parts).map((x) => [x.ref, x.comp]))) o.push(`  (compInst ${s(ref)} (compRef ${s(comp)}) (originalName ${s(comp)})${d.values[ref] ? ` (compValue ${s(d.values[ref]!)})` : ''})`);
  for (const [net, pins] of Object.entries(d.nets)) o.push(`  (net ${s(net)} ${pins.map((x) => { const i = x.indexOf('-'); return `(node ${s(x.slice(0, i))} ${s(x.slice(i + 1))})`; }).join(' ')})`);
  o.push(')', `(schematicDesign "Design_1"`, `  (schDesignHeader (workspaceSize ${n(d.size[0])} ${n(d.size[1])}) (gridDfns (grid "100.0")) (designInfo (fieldSet "(Default)" ${Object.entries(d.fields).map(([k, v]) => `(fieldDef ${s(k)} ${s(v)})`).join(' ')})))`);
  d.sheets.forEach((h, i) => {
    o.push(`  (sheet ${s(h.name)} (sheetNum ${i + 1}) (fieldSetRef "(Default)")`);
    for (const j of h.joints) o.push(`    (junction ${p(j)})`);
    for (const w of h.wires) w.pts.slice(1).forEach((b, k) => o.push(`    (wire (line ${p(w.pts[k]!)} ${p(b)} (width ${n(10)}) (netNameRef ${s(w.net)}))${w.name && k === 0 ? ` (dispName True) ${text(w.name)}` : ''})`));
    for (const b of h.buses) o.push(`    (bus ${s(b.net)} ${p(b.pts[0])} ${p(b.pts[1])})`);
    for (const e of h.entries) o.push(`    (busEntry (busNameRef ${s(e.bus)}) ${p(e.at)} (orient ${['Up', 'Left', 'Down', 'Right'][e.turn / 90]}))`);
    for (const q of h.ports) o.push(`    (port ${p(q.at)} (portType ${PORT(q.type)}) (portPinLength PortPinLong) (netNameRef ${s(q.net)})${q.turn ? ` (rotation ${q.turn}.0)` : ''})`);
    for (const x of h.parts) o.push(`    (symbol (symbolRef ${s(d.comps.find((c) => c.name === x.comp)!.symbols[x.part - 1]!)}) (refDesRef ${s(x.ref)}) (partNum ${x.part}) ${p(x.at)}${x.turn ? ` (rotation ${x.turn}.0)` : ''}${x.flip ? ' (isFlipped True)' : ''})`);
    for (const l of h.lines) o.push(`    ${line(l)}`);
    for (const a of h.arcs) o.push(`    ${arc(a)}`);
    for (const a of h.polys) o.push(`    (poly ${a.map(p).join(' ')})`);
    for (const t of h.texts) o.push(`    ${text(t)}`);
    o.push('  )');
  });
  o.push(')', '');
  return o.join('\r\n');
}
/** Words in the Windows page for Cyrillic. */
export function bytes1251(t: string): Uint8Array { return Uint8Array.from([...t].map((c) => { const k = c.charCodeAt(0); return k >= 0x410 && k <= 0x44f ? k - 0x350 : k < 128 ? k : 63; })); }
