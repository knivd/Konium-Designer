/**
 * LTspice's general symbols, for schematics that come without their symbol files: where their pins are
 * and in which order the netlist has them (facts of the format: a schematic's wires end there), with
 * drawings of this program's own. A maker's part is in a file of its own (.asy), which the user adds;
 * without it, it is a box with its pins where wires end.
 */
import type { LtPin, LtShape, LtSymbol, LtWindow, Pt } from './read';

/**
 * A drawing in words, LTspice's units, Y down: M x,y L x,y … a run of lines, Z closing it into a filled shape;
 * O x,y,r a circle; B x,y,x,y a box; A x,y,x,y,fx,fy,tx,ty an arc in a box, anticlockwise; T x,y,text.
 */
function draw(d: string): LtShape[] {
  const out: LtShape[] = [];
  for (const m of d.matchAll(/(T)(\S+)|([MOBA])([^MOBATZ]*)(Z?)/g)) {
    if (m[1]) { const [x, y, ...t] = m[2]!.split(','); out.push({ kind: 'text', at: { x: Number(x), y: Number(y) }, just: 'Center', size: 1, text: t.join(',') }); continue; }
    const n = [...m[4]!.matchAll(/-?\d+(?:\.\d+)?/g)].map((v) => Number(v[0])), p = (i: number): Pt => ({ x: n[2 * i]!, y: n[2 * i + 1]! });
    if (m[3] === 'M') out.push({ kind: 'poly', pts: Array.from({ length: n.length / 2 }, (_, i) => p(i)), fill: m[5] === 'Z' });
    else if (m[3] === 'O') out.push({ kind: 'circle', a: { x: n[0]! - n[2]!, y: n[1]! - n[2]! }, b: { x: n[0]! + n[2]!, y: n[1]! + n[2]! }, style: 0, wide: false });
    else if (m[3] === 'B') out.push({ kind: 'rect', a: p(0), b: p(1), style: 0, wide: false });
    else out.push({ kind: 'arc', a: p(0), b: p(1), from: p(2), to: p(3), style: 0, wide: false });
  }
  return out;
}

const win = (x: number, y: number, just = 'Left'): LtWindow => ({ at: { x, y }, just, size: 2 });
interface Def { prefix: string; value?: string; /** name x,y in the netlist's order; `-` where that place has no pin. */ pins: string; d?: string; /** Where the designator and the value stand. */ at?: [number, number, number, number]; attrs?: Record<string, string> }

/** A box round pins that have no drawing of their own, their names inside. */
export function boxed(pins: LtPin[], label = ''): LtShape[] {
  const xs = pins.map((p) => p.at.x), ys = pins.map((p) => p.at.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const side = pins.some((p) => /^(LEFT|RIGHT)$/i.test(p.just)), above = pins.some((p) => /^(TOP|BOTTOM)$/i.test(p.just));
  const a = { x: x1 - x0 < 32 ? x0 - 32 : x0, y: side && !above ? y0 - 24 : y0 }, b = { x: x1 - x0 < 32 ? x1 + 32 : x1, y: side && !above ? y1 + 24 : y1 };
  if (b.y - a.y < 32) { a.y -= 16; b.y += 16; }
  return [{ kind: 'rect', a, b, style: 0, wide: false }, ...(label ? [{ kind: 'text', at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, just: 'Center', size: 1, text: label } as LtShape] : [])];
}
/** Pins on a box: each one's name reads in from its side. */
export function sided(pins: Omit<LtPin, 'just' | 'offset'>[]): LtPin[] {
  const xs = pins.map((p) => p.at.x), ys = pins.map((p) => p.at.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  return pins.map((p) => ({ ...p, offset: 8, just: p.at.x === x0 && x1 > x0 ? 'LEFT' : p.at.x === x1 && x1 > x0 ? 'RIGHT' : p.at.y === y0 ? 'TOP' : p.at.y === y1 ? 'BOTTOM' : 'LEFT' }));
}

const ZIG = 'M16,16 L16,28 M16,84 L16,96', PAIR = 'M16,0 L16,28 M16,36 L16,64', DIODE = 'M16,0 L16,22 M4,22 L28,22 L16,42 Z M16,42 L16,64';
const COIL = 'M16,16 L16,24 M16,88 L16,96' + [24, 40, 56, 72].map((y) => ` A8,${y},24,${y + 16},16,${y + 16},16,${y}`).join('');
const ROUND = 'M0,16 L0,30 M0,82 L0,96 O0,56,26', CUR = 'M0,0 L0,14 M0,66 L0,80 O0,40,26 M0,24 L0,46 M-6,44 L6,44 L0,56 Z', PM = ' M-6,42 L6,42 M0,36 L0,48 M-6,70 L6,70';
const DIA = 'M0,16 L0,30 M0,82 L0,96 M0,30 L26,56 L0,82 L-26,56 Z', DIAC = 'M0,0 L0,14 M0,66 L0,80 M0,14 L26,40 L0,66 L-26,40 Z M0,24 L0,46 M-6,44 L6,44 L0,56 Z';
const CTRL = (plus: number) => ` M-48,32 L-34,32 M-48,80 L-34,80 M-30,${plus} L-20,${plus} M-25,${plus - 5} L-25,${plus + 5} M-30,${112 - plus} L-20,${112 - plus}`;
const BJT = 'M0,48 L36,48 M36,22 L36,74 M36,38 L64,20 M64,0 L64,20 M36,58 L64,76 M64,76 L64,96', EN = ' M62,75 L51,73 L56,66 Z', EP = ' M39,60 L50,62 L45,69 Z';
const MOS = 'M0,80 L16,80 L16,22 M24,16 L24,34 M24,40 L24,56 M24,62 L24,82 M24,26 L48,26 M48,0 L48,26 M24,74 L48,74 M48,74 L48,96', MN = ' M26,48 L36,43 L36,53 Z', MP = ' M46,48 L36,43 L36,53 Z';
const JFET = 'M0,64 L28,64 M28,20 L28,78 M28,28 L48,28 M48,0 L48,28 M28,72 L48,72 M48,72 L48,96';
const AMP = (y: number) => `M-32,${y - 32} L-32,${y + 32} L32,${y} Z M-28,${y - 16} L-20,${y - 16} M-28,${y + 16} L-20,${y + 16} M-24,${y + 12} L-24,${y + 20}`, RAILS = (y: number) => ` M0,${y - 32} L0,${y - 16} M0,${y + 32} L0,${y + 16}`;
const D2 = '+ 16,0 - 16,64', DAT: Def['at'] = [24, 0, 24, 64], VAT: Def['at'] = [24, 16, 24, 96], IAT: Def['at'] = [24, 0, 24, 80], RAT: Def['at'] = [36, 40, 36, 76], CAT: Def['at'] = [24, 8, 24, 56], QAT: Def['at'] = [72, 32, 72, 68], MAT: Def['at'] = [56, 32, 56, 72];
const LEVEL = { spicemodel: 'level.2', value2: 'Avol=1Meg GBW=10Meg Slew=10Meg', spiceline: 'ilimit=25m rail=0 Vos=0 phimargin=45', spiceline2: 'en=0 enk=0 in=0 ink=0 Rin=500Meg', modelfile: 'UniversalOpamps2.sub' };
const A = (model: string, pins: string, d: string, at: Def['at']): Def => ({ prefix: 'A', pins, d, at, attrs: { spicemodel: model } });
const UNI: Def = { prefix: 'X', pins: 'In+ -32,16 In- -32,-16 V+ 0,-32 V- 0,32 OUT 32,0', d: AMP(0) + RAILS(0), at: [16, -32, 16, 32], attrs: LEVEL };

const DEFS: Record<string, Def> = {
  res: { prefix: 'R', value: 'R', pins: 'A 16,16 B 16,96', d: `${ZIG} M16,28 L27,33 L5,42 L27,51 L5,60 L27,69 L5,78 L16,84`, at: RAT },
  'misc/europeanresistor': { prefix: 'R', value: 'R', pins: 'A 16,16 B 16,96', d: `${ZIG} B6,28,26,84`, at: [31, 40, 31, 76] },
  res2: { prefix: 'R', value: 'R', pins: 'A 16,0 B 16,64', d: 'M16,0 L16,8 M16,56 L16,64 M16,8 L27,12 L5,20 L27,28 L5,36 L27,44 L5,52 L16,56', at: [36, 16, 36, 56] },
  cap: { prefix: 'C', value: 'C', pins: 'A 16,0 B 16,64', d: `${PAIR} M2,28 L30,28 M2,36 L30,36`, at: CAT },
  'misc/europeancap': { prefix: 'C', value: 'C', pins: 'A 16,0 B 16,64', d: `${PAIR} M2,28 L30,28 M2,36 L30,36`, at: CAT },
  polcap: { prefix: 'C', value: 'C', pins: 'A 16,0 B 16,64', d: `${PAIR} M2,28 L30,28 M2,40 L8,37 L16,36 L24,37 L30,40 M22,16 L30,16 M26,12 L26,20`, at: CAT },
  'misc/europeanpolcap': { prefix: 'C', value: 'C', pins: 'A 16,0 B 16,64', d: `${PAIR} M2,24 L30,24 L30,28 L2,28 Z M2,36 L30,36 L30,40 L2,40 Z M22,14 L30,14 M26,10 L26,18`, at: CAT },
  ind: { prefix: 'L', value: 'L', pins: 'A 16,16 B 16,96', d: COIL, at: [36, 40, 36, 80] },
  ind2: { prefix: 'L', value: 'L', pins: 'A 16,16 B 16,96', d: `${COIL} O4,28,3`, at: [36, 40, 36, 80] },
  'misc/fixedind': { prefix: 'L', value: 'L', pins: 'A 16,16 B 16,96', d: COIL, at: [36, 40, 36, 80] },
  ferritebead: { prefix: 'L', value: 'L', pins: 'A 0,-32 B 0,32', d: 'M0,-32 L0,-20 M0,32 L0,20 B-8,-20,8,20', at: [24, -8, 24, 16] },
  ferritebead2: { prefix: 'L', value: 'L', pins: 'A 0,-32 B 0,32', d: 'M0,-32 L0,-20 M0,32 L0,20 B-8,-20,8,20', at: [24, -8, 24, 16] },
  diode: { prefix: 'D', value: 'D', pins: D2, d: `${DIODE} M4,42 L28,42`, at: DAT },
  zener: { prefix: 'D', value: 'D', pins: D2, d: `${DIODE} M0,48 L4,42 L28,42 L32,36`, at: DAT },
  schottky: { prefix: 'D', value: 'D', pins: D2, d: `${DIODE} M9,48 L4,48 L4,42 L28,42 L28,36 L23,36`, at: DAT },
  tvsdiode: { prefix: 'D', value: 'D', pins: D2, d: `${DIODE} M0,48 L4,42 L28,42 L32,36`, at: DAT },
  varactor: { prefix: 'D', value: 'D', pins: D2, d: `${DIODE} M4,42 L28,42 M4,48 L28,48`, at: DAT },
  led: { prefix: 'D', value: 'D', pins: D2, d: `${DIODE} M4,42 L28,42 M32,24 L42,14 M32,36 L42,26 M44,12 L36,15 L41,20 Z M44,24 L36,27 L41,32 Z`, at: [48, 8, 48, 56] },
  voltage: { prefix: 'V', value: 'V', pins: '+ 0,16 - 0,96', d: ROUND + PM, at: VAT },
  'misc/signal': { prefix: 'V', value: 'SINE(0 1 1K)', pins: '+ 0,16 - 0,96', d: `${ROUND} M-16,56 L-12,48 L-8,45 L-4,48 L0,56 L4,64 L8,67 L12,64 L16,56`, at: [24, 16, 24, 104] },
  'misc/battery': { prefix: 'V', value: 'V', pins: '+ 0,16 - 0,96', d: 'M0,16 L0,42 M0,70 L0,96 M-20,42 L20,42 M-10,50 L10,50 M-20,62 L20,62 M-10,70 L10,70 M12,30 L20,30 M16,26 L16,34', at: [24, 16, 24, 104] },
  'misc/cell': { prefix: 'V', value: 'V', pins: '+ 0,0 - 0,64', d: 'M0,0 L0,28 M0,36 L0,64 M-20,28 L20,28 M-10,36 L10,36 M12,16 L20,16 M16,12 L16,20', at: [24, 8, 24, 56] },
  current: { prefix: 'I', value: 'I', pins: '+ 0,0 - 0,80', d: CUR, at: IAT },
  load2: { prefix: 'I', value: 'I', pins: '+ 0,0 - 0,80', d: CUR, at: IAT },
  load: { prefix: 'I', value: 'I', pins: 'A 16,0 B 16,64', d: 'M16,0 L16,8 M16,56 L16,64 M16,8 L27,12 L5,20 L27,28 L5,36 L27,44 L5,52 L16,56 M34,16 L34,38 M30,36 L38,36 L34,46 Z', at: [48, 8, 48, 56] },
  bv: { prefix: 'B', value: 'V=F(...)', pins: '+ 0,16 - 0,96', d: DIA + PM, at: VAT },
  bi: { prefix: 'B', value: 'I=F(...)', pins: '+ 0,0 - 0,80', d: DIAC, at: IAT },
  bi2: { prefix: 'B', value: 'I=F(...)', pins: '+ 0,80 - 0,0', d: 'M0,0 L0,14 M0,66 L0,80 M0,14 L26,40 L0,66 L-26,40 Z M0,56 L0,34 M-6,36 L6,36 L0,24 Z', at: IAT },
  e: { prefix: 'E', value: 'E', pins: '+ 0,16 - 0,96 P -48,32 N -48,80', d: DIA + PM + CTRL(32), at: VAT },
  e2: { prefix: 'E', value: 'E', pins: '+ 0,16 - 0,96 P -48,80 N -48,32', d: DIA + PM + CTRL(80), at: VAT },
  'misc/epoly': { prefix: 'E', value: 'POLY()', pins: '+ 0,16 - 0,96', d: DIA + PM, at: [24, 16, 24, 104] },
  g: { prefix: 'G', value: 'G', pins: '+ 0,96 - 0,16 NC+ -48,32 NC- -48,80', d: `${DIA} M0,72 L0,50 M-6,52 L6,52 L0,40 Z${CTRL(32)}`, at: VAT },
  g2: { prefix: 'G', value: 'G', pins: '+ 0,96 - 0,16 NC+ -48,80 NC- -48,32', d: `${DIA} M0,72 L0,50 M-6,52 L6,52 L0,40 Z${CTRL(80)}`, at: VAT },
  'misc/gpoly': { prefix: 'G', value: 'POLY()', pins: '+ 0,96 - 0,16', d: `${DIA} M0,72 L0,50 M-6,52 L6,52 L0,40 Z`, at: [24, 16, 24, 104] },
  f: { prefix: 'F', value: 'F', pins: '+ 0,0 - 0,80', d: DIAC, at: IAT },
  h: { prefix: 'H', value: 'H', pins: '+ 0,16 - 0,96', d: DIA + PM, at: VAT },
  sw: { prefix: 'S', value: 'SW', pins: 'A 0,16 B 0,96 NC+ -48,80 NC- -48,32', d: `M0,16 L0,34 M0,78 L0,96 O0,37,3 O0,75,3 M1,72 L16,40${CTRL(80)}`, at: VAT },
  csw: { prefix: 'W', value: 'CSW', pins: '+ 0,0 - 0,80', d: 'M0,0 L0,18 M0,62 L0,80 O0,21,3 O0,59,3 M1,56 L16,24', at: [24, 0, 24, 88] },
  npn: { prefix: 'QN', value: 'NPN', pins: 'C 64,0 B 0,48 E 64,96', d: BJT + EN, at: QAT },
  pnp: { prefix: 'QP', value: 'PNP', pins: 'C 64,0 B 0,48 E 64,96', d: BJT + EP, at: QAT },
  npn4: { prefix: 'QN', value: 'NPN', pins: 'C 64,0 B 0,48 E 64,96 S 64,48', d: `${BJT + EN} M64,48 L42,48`, at: QAT },
  pnp4: { prefix: 'QP', value: 'PNP', pins: 'C 64,0 B 0,48 E 64,96 S 64,48', d: `${BJT + EP} M64,48 L42,48`, at: QAT },
  nmos: { prefix: 'MN', value: 'NMOS', pins: 'D 48,0 G 0,80 S 48,96', d: `${MOS + MN} M24,48 L48,48 L48,74`, at: MAT },
  pmos: { prefix: 'MP', value: 'PMOS', pins: 'D 48,0 G 0,80 S 48,96', d: `${MOS + MP} M24,48 L48,48 L48,74`, at: MAT },
  nmos4: { prefix: 'MN', value: 'NMOS', pins: 'D 48,0 G 0,80 S 48,96 B 48,48', d: `${MOS + MN} M24,48 L48,48`, at: MAT },
  pmos4: { prefix: 'MP', value: 'PMOS', pins: 'D 48,0 G 0,80 S 48,96 B 48,48', d: `${MOS + MP} M24,48 L48,48`, at: MAT },
  njf: { prefix: 'JN', value: 'NJF', pins: 'D 48,0 G 0,64 S 48,96', d: `${JFET} M27,64 L17,59 L17,69 Z`, at: MAT },
  pjf: { prefix: 'JP', value: 'PJF', pins: 'D 48,0 G 0,64 S 48,96', d: `${JFET} M10,64 L20,59 L20,69 Z`, at: MAT },
  mesfet: { prefix: 'Z', value: 'NMF', pins: 'D 48,0 G 0,80 S 48,96', d: 'M0,80 L16,80 L16,22 M24,16 L24,82 M24,26 L48,26 M48,0 L48,26 M24,74 L48,74 M48,74 L48,96', at: MAT },
  'misc/nigbt': { prefix: 'X', value: 'NIGBT', pins: 'C 48,0 G 0,80 E 48,96', d: 'M0,80 L16,80 L16,22 M24,16 L24,82 M24,36 L48,20 M48,0 L48,20 M24,60 L48,76 M48,76 L48,96 M46,75 L35,73 L40,65 Z', at: MAT },
  'misc/pigbt': { prefix: 'X', value: 'PIGBT', pins: 'C 48,0 G 0,80 E 48,96', d: 'M0,80 L16,80 L16,22 M24,16 L24,82 M24,36 L48,20 M48,0 L48,20 M24,60 L48,76 M48,76 L48,96 M27,62 L38,64 L33,72 Z', at: MAT },
  'misc/scr': { prefix: 'X', value: 'SCR', pins: 'A 16,0 G -32,64 K 16,64', d: `${DIODE} M4,42 L28,42 M8,42 L-8,64 M-32,64 L-8,64`, at: [32, 0, 32, 72] },
  'misc/triac': { prefix: 'X', value: 'TRIAC', pins: 'MT2 32,0 G -16,64 MT1 32,64', d: 'M32,0 L32,20 M32,44 L32,64 M4,20 L60,20 M4,44 L60,44 M8,20 L32,20 L20,44 Z M44,20 L32,44 L56,44 Z M16,44 L4,64 M-16,64 L4,64', at: [64, 0, 64, 72] },
  'misc/diac': { prefix: 'X', value: 'DIAC', pins: '+ 32,0 - 32,64', d: 'M32,0 L32,20 M32,44 L32,64 M4,20 L60,20 M4,44 L60,44 M8,20 L32,20 L20,44 Z M44,20 L32,44 L56,44 Z', at: [64, 0, 64, 72] },
  'misc/xtal': { prefix: 'C', value: 'C', pins: 'A 16,0 B 16,64', d: 'M16,0 L16,20 M16,44 L16,64 M2,20 L30,20 M2,44 L30,44 B4,25,28,39', at: [36, 8, 36, 56] },
  'misc/jumper': { prefix: 'J', pins: '+ -32,64 - 32,64', d: 'M-32,64 L-19,64 M19,64 L32,64 O-16,64,3 O16,64,3 A-16,48,16,72,14,60,-14,60', at: [0, 40, 0, 84] },
  'misc/neonbulb': { prefix: 'X', pins: 'V+ 0,-48 V- 0,48', d: 'M0,-48 L0,-10 M0,48 L0,10 O0,0,26 M-12,-10 L12,-10 M-12,10 L12,10', at: [32, -24, 32, 24], attrs: { spicemodel: 'neonbulb', value2: 'Vstrike=100 Vhold=50', spiceline: 'Zon=2K Ihold=200u', spiceline2: 'Tau=100u', modelfile: 'neonbulb.sub' } },
  'misc/xvaristor': { prefix: 'X', value: 'varistor', pins: 'A 16,16 B 16,96', d: `${ZIG} B6,28,26,84 M-4,76 L4,76 L28,36`, at: RAT },
  'misc/urc': { prefix: 'U', value: 'URC', pins: 'A 16,16 B 16,80 C -16,48', d: 'M16,16 L16,24 M16,72 L16,80 B6,24,26,72 M-16,48 L-2,48 M-2,24 L-2,72', at: [36, 32, 36, 72] },
  'misc/urc2': { prefix: 'U', value: 'URC', pins: 'A 16,0 B 16,64 C -16,32', d: 'M16,0 L16,8 M16,56 L16,64 B6,8,26,56 M-16,32 L-2,32 M-2,8 L-2,56', at: [36, 16, 36, 56] },
  tline: { prefix: 'T', value: 'Td=50n Z0=50', pins: 'I1 -48,-16 R1 -48,16 I2 48,-16 R2 48,16', d: 'M-48,-16 L-32,-16 M-48,16 L-32,16 M32,-16 L48,-16 M32,16 L48,16 B-32,-24,32,24 M-20,-16 L20,-16 M-20,16 L20,16', at: [0, -40, 0, 40] },
  ltline: { prefix: 'O', value: 'LTRA', pins: 'I1 -48,-16 R1 -48,16 I2 48,-16 R2 48,16', d: 'M-48,-16 L-32,-16 M-48,16 L-32,16 M32,-16 L48,-16 M32,16 L48,16 B-32,-24,32,24 M-20,-16 L-12,-20 L-4,-12 L4,-20 L12,-12 L20,-16 M-20,16 L20,16', at: [0, -40, 0, 40] },
  'opamps/opamp': { prefix: 'X', value: 'opamp', pins: 'invin -32,48 noninvin -32,80 out 32,64', d: AMP(64), at: [8, 32, 8, 100], attrs: { spiceline: 'Aol=100K', spiceline2: 'GBW=10Meg' } },
  'opamps/opamp2': { prefix: 'X', value: 'opamp2', pins: 'In+ -32,80 In- -32,48 V+ 0,32 V- 0,96 OUT 32,64', d: AMP(64) + RAILS(64), at: [16, 32, 16, 96] },
  'opamps/universalopamp': UNI, 'opamps/universalopamp1': UNI, 'opamps/universalopamp2': UNI, 'opamps/universalopamp3': UNI, 'opamps/universalopamp4': UNI,
  'digital/and': A('AND', 'a -32,32 b -32,48 c -32,64 d -32,80 e -32,96 /Q 32,80 Q 32,48 com -16,96', 'B-32,24,24,96 T-4,60,& M24,48 L32,48 O28,80,4', [16, 16, 16, 112]),
  'digital/or': A('OR', 'a -32,32 b -32,48 c -32,64 d -32,80 e -32,96 /Q 32,80 Q 32,48 com -16,96', 'B-32,24,24,96 T-4,60,>1 M24,48 L32,48 O28,80,4', [16, 16, 16, 112]),
  'digital/xor': A('XOR', 'a -48,32 b -48,48 c -48,64 d -48,80 e -48,96 /Q 32,80 Q 16,48 com -16,96', 'B-48,24,16,96 T-16,60,=1 M24,80 L32,80 O20,80,4', [16, 16, 16, 112]),
  'digital/buf': A('BUF', 'in 0,64 - - - - /Q 64,80 Q 64,48 com 0,96', 'B0,32,56,96 T28,64,1 M56,48 L64,48 O60,80,4', [8, 16, 8, 120]),
  'digital/buf1': A('BUF', 'in 0,64 - - - - - Q 64,64 com 0,80', 'B0,40,64,88 T32,64,1', [8, 24, 8, 104]),
  'digital/inv': A('BUF', 'in 0,64 - - - - /Q 64,64 - com 0,80', 'B0,40,56,88 T28,64,1 O60,64,4', [8, 24, 8, 104]),
  'digital/schmitt': A('SCHMITT', 'in 0,64 - - - - /Q 64,80 Q 64,48 com 0,96', 'B0,32,56,96 M16,70 L28,70 L28,56 L42,56 M28,56 L34,56 L34,70 L28,70 M56,48 L64,48 O60,80,4', [8, 16, 8, 120]),
  'digital/schmtbuf': A('SCHMITT', 'in 0,64 - - - - - Q 64,64 com 0,80', 'B0,40,64,88 M18,70 L30,70 L30,56 L44,56 M30,56 L36,56 L36,70 L30,70', [8, 24, 8, 104]),
  'digital/schmtinv': A('SCHMITT', 'in 0,64 - - - - /Q 64,64 - com 0,80', 'B0,40,56,88 M14,70 L26,70 L26,56 L40,56 M26,56 L32,56 L32,70 L26,70 O60,64,4', [8, 24, 8, 104]),
  'digital/diffschmitt': A('SCHMITT', 'in+ 0,48 in- 0,80 - - - /Q 64,80 Q 64,48 com 0,96', 'B0,32,56,96 M16,70 L28,70 L28,56 L42,56 M28,56 L34,56 L34,70 L28,70 M56,48 L64,48 O60,80,4', [8, 16, 8, 120]),
  'digital/diffschmtbuf': A('SCHMITT', 'in+ 0,48 in- 0,80 - - - - Q 64,64 com 0,96', 'B0,32,64,96 M18,70 L30,70 L30,56 L44,56 M30,56 L36,56 L36,70 L30,70', [8, 16, 8, 120]),
  'digital/diffschmtinv': A('SCHMITT', 'in+ 0,48 in- 0,80 - - - /Q 64,64 - com 0,96', 'B0,32,56,96 M14,70 L26,70 L26,56 L40,56 M26,56 L32,56 L32,70 L26,70 O60,64,4', [8, 16, 8, 120]),
  'digital/dflop': A('DFLOP', 'D -80,48 - CLK -80,96 PRE 0,0 CLR 0,144 /Q 96,96 Q 80,48 com -80,144', 'B-64,16,64,128 M-80,48 L-64,48 M-80,96 L-64,96 M-64,88 L-52,96 L-64,104 M0,0 L0,16 M0,144 L0,128 M64,48 L80,48 M72,96 L96,96 O68,96,4 M-80,144 L-48,144 L-48,128 T-44,48,D T46,48,Q T46,96,/Q T0,30,PRE T0,114,CLR', [8, -16, 8, 168]),
  'digital/srflop': A('SRFLOP', 'S -48,48 R -48,96 - - - /Q 64,96 Q 48,48 com -48,128', 'B-32,24,32,144 M-48,48 L-32,48 M-48,96 L-32,96 M-48,128 L-32,128 M32,48 L48,48 M40,96 L64,96 O36,96,4 T-20,48,S T-20,96,R T18,48,Q T16,96,/Q', [-40, 0, -40, 168]),
  'digital/phidet': A('PHASEDET', 'a -32,-16 b -32,16 - - - - Q 96,0 com -32,48', 'B-32,-48,80,64 M80,0 L96,0 T32,0,PD', [8, -64, 8, 80]),
  'specialfunctions/modulate': A('MODULATOR', 'FM 0,0 AM 0,64 - - - - Q 144,32 com 0,96', 'B0,-32,128,112 M128,32 L144,32 T20,0,FM T20,64,AM T72,32,~', [16, -48, 16, 128]),
  'specialfunctions/modulate2': A('MODULATOR', 'FM 0,0 AM 0,64 - - - COS 144,64 SIN 144,0 com 0,96', 'B0,-32,128,112 M128,0 L144,0 M128,64 L144,64 T20,0,FM T20,64,AM T104,0,SIN T104,64,COS', [16, -48, 16, 128]),
  'specialfunctions/sample': A('SAMPLEHOLD', 'in+ -80,-32 in- -80,0 CLK -80,32 S/H -80,64 - - out 96,16 com -80,96', 'B-80,-56,80,112 M80,16 L96,16 T-56,-32,+ T-56,0,- T-48,32,CLK T-48,64,S/H', [-64, -72, -64, 128]),
  'specialfunctions/varistor': A('VARISTOR', 'invin -32,48 noninvin -32,80 - - - - out -16,32 com -16,96', 'M-16,32 L-16,40 M-16,88 L-16,96 B-24,40,-8,88 M-32,48 L-24,48 M-32,80 L-24,80 M-34,92 L-26,92 L-2,36', [4, 32, 4, 104]),
  'misc/ne555': { prefix: 'X', value: 'NE555', pins: 'GND -112,-96 TRIG -112,-32 OUT -112,32 RST -112,96 CV 112,96 THRS 112,32 DIS 112,-32 Vcc 112,-96', at: [0, -64, 0, 0], attrs: { spicemodel: 'NE555.sub', value2: 'NE555' } },
  'misc/triode': { prefix: 'X', value: 'Triode', pins: 'Plate 0,-48 Grid -48,0 Cathode -32,48', d: 'O0,0,36 M0,-48 L0,-16 M-14,-16 L14,-16 M-48,0 L-20,0 M-16,0 L-8,0 M-4,0 L4,0 M8,0 L16,0 M-32,48 L-14,30 L-14,16 L14,16', at: [44, -32, 44, 40] },
};
DEFS['npn2'] = DEFS['npn3'] = DEFS['npn']!; DEFS['pnp2'] = DEFS['pnp']!; DEFS['lpnp'] = { ...DEFS['pnp4']!, value: 'LPNP' };

/** A dual-in-line part of `n` pins: the numbers down the left side and up the right. */
function dip(n: number): Def {
  const x = n === 8 ? 112 : 144, half = n / 2;
  return { prefix: 'X', at: [0, -144, 0, 64 * half - 104], pins: Array.from({ length: n }, (_, i) => `${i + 1} ${i < half ? -x : x},${-96 + 64 * (i < half ? i : n - 1 - i)}`).join(' ') };
}

const made = new Map<string, LtSymbol | null>();
/** One of LTspice's general symbols by the name a schematic has (its folder, a stroke, its name; the case is not kept). */
export function generalSymbol(name: string): LtSymbol | null {
  const key = name.toLowerCase(), had = made.get(key);
  if (had !== undefined) return had;
  const d = DEFS[key] ?? (/^misc\/dip(8|10|14|16|20)$/.test(key) ? dip(Number(key.slice(8))) : undefined);
  if (!d) { made.set(key, null); return null; }
  const words = d.pins.split(' '), pins: Omit<LtPin, 'just' | 'offset'>[] = [];
  for (let i = 0, order = 1; i < words.length; order++) {
    if (words[i] === '-' && !/^-?\d+,-?\d+$/.test(words[i + 1] ?? '')) { i++; continue; }
    const [x, y] = words[i + 1]!.split(',').map(Number);
    pins.push({ name: words[i]!, at: { x: x!, y: y! }, order });
    i += 2;
  }
  const placed = d.d ? pins.map((p): LtPin => ({ ...p, just: 'NONE', offset: 0 })) : sided(pins), [ax, ay, bx, by] = d.at ?? [24, 0, 24, 64];
  const mid = /^(tline|ltline|misc\/(jumper|ne555|dip\d+))$/.test(key) ? 'Center' : 'Left';
  const s: LtSymbol = { name, type: 'CELL', shapes: d.d ? draw(d.d) : boxed(placed), pins: placed, windows: new Map([[0, win(ax, ay, mid)], [3, win(bx, by, mid)]]), attrs: new Map(Object.entries({ prefix: d.prefix, ...(d.value ? { value: d.value } : {}), ...d.attrs })) };
  made.set(key, s);
  return s;
}
export const GENERAL_SYMBOLS = Object.keys(DEFS);
