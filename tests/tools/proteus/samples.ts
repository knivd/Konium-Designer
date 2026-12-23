/** Small designs of this project's own, for the reading of Proteus files: a timer on one sheet, an amplifier with sub-circuits on two. */
import { SYMBOLS, type Design, type Device, type Obj, type Shape, type Sheet, type Wire, type XY } from './write';

const props = (prefix: string, desc: string, pkg: string, ...pinouts: string[]) => `{*DEVICE}\n{PREFIX=${prefix}}\n{*INDEX}\n{CAT=Konium}\n{DESC=${desc}}\n{*COMPONENT}\n{PACKAGE=${pkg}}\n\n${pinouts.join('\n')}`;
const pinout = (pkg: string, pins: Record<string, string>, elements = 1, more = '') => `*PINOUT ${pkg}\n{ELEMENTS=${elements}}\n${Object.entries(pins).map(([n, v]) => `{PIN "${n}" = ${v}}\n`).join('')}${more}`;

const two = (name: string, prefix: string, desc: string, draw: Shape[], a = '1', b = '2'): Device => ({
  name, draw, pins: [{ name: a, at: [-100, 0], symbol: '$PINSHORT', look: 2 }, { name: b, at: [100, 0], turn: 180, symbol: '$PINSHORT', look: 2 }],
  props: props(prefix, desc, '0805', pinout('0805', { [a]: '1', [b]: '2' }), pinout('AXIAL', { [a]: '1', [b]: '2' })),
});
export const DEVICES: Device[] = [
  two('KRES', 'R', 'Resistor', [{ box: [[-100, -40], 200, 80], look: { name: 'COMPONENT' } }]),
  two('KCAP', 'C', 'Capacitor', [{ line: [[-20, -80], [-20, 80]] }, { line: [[20, -80], [20, 80]] }, { box: [[20, -80], 160, 80], turn: 90, look: { name: 'COMPONENT', fill: 0xffffff } }]),
  { ...two('KLED', 'D', 'Lamp', [{ circle: [[0, 0], 100], look: { name: 'COMPONENT', fill: 0x202020 } }, { path: [{ at: [-40, 50], how: 0 }, { at: [40, 0], how: 1 }, { at: [-40, -50], how: 1 }, { at: [-40, 50], how: 1 }] }], 'A', 'K'), states: [[{ circle: [[0, 0], 100] }], [{ circle: [[0, 0], 120] }]] },
  {
    name: 'KTIM8', draw: [{ box: [[-400, -400], 800, 800] }, { text: 'KTIM', at: [0, 0], just: 10, look: { name: 'COMPONENT' } }, { symbol: '$MKRORIGIN', at: [0, 0] }],
    pins: [
      { name: 'GND', at: [0, -400], turn: 90, type: 7 }, { name: 'TR', at: [-400, 200], type: 1 }, { name: 'Q', at: [400, 200], turn: 180, type: 2 }, { name: '$RST$', at: [-400, -200], type: 1, symbol: '$PININVERT' },
      { name: 'CV', at: [-400, -100] }, { name: 'TH', at: [-400, 100], type: 1, symbol: '$PINPOSCLK' }, { name: 'DC', at: [400, 0], turn: 180 }, { name: 'VCC', at: [0, 400], turn: 270, type: 7 },
    ],
    props: props('U', 'Timer', 'DIL08', pinout('DIL08', { GND: '1', TR: '2', Q: '3', $RST$: '4', CV: '5', TH: '6', DC: '7', VCC: '8' })),
  },
  {
    // Four gates in a package, the supply pins not drawn; its packaging is kept apart from it, in the older form
    name: 'KNAND', draw: [{ box: [[-200, -150], 400, 300] }, { curve: [[100, 150], [180, 150], [180, -150], [100, -150]] }],
    pins: [{ name: 'A', at: [-200, 100], type: 1 }, { name: 'B', at: [-200, -100], type: 1 }, { name: '$Y$', at: [200, 0], turn: 180, type: 2, symbol: '$PININVERT' }, { name: 'VCC', at: [0, 150], type: 7, look: 12 }, { name: 'GND', at: [0, -150], type: 7, look: 0 }],
    props: '{*DEVICE}\n{PREFIX=U}\n{*INDEX}\n{DESC=Four gates}\n{*COMPONENT}\n{PACKAGE=DIL14}\n',
  },
  {
    // Two amplifiers with their supply pins in common, drawn on both
    name: 'KAMP2', draw: [{ path: [{ at: [-200, 200], how: 0 }, { at: [200, 0], how: 1 }, { at: [-200, -200], how: 1 }, { at: [-200, 200], how: 1 }] }],
    pins: [{ name: 'IN+', at: [-200, 100], type: 1 }, { name: 'IN-', at: [-200, -100], type: 1 }, { name: 'OUT', at: [200, 0], turn: 180, type: 2 }, { name: 'V+', at: [0, 100], turn: 270, type: 7 }, { name: 'V-', at: [0, -100], turn: 90, type: 7 }],
    props: props('U', 'Two amplifiers', 'SO8', pinout('SO8', { 'IN+': '3,5', 'IN-': '2,6', OUT: '1,7', 'V+': '8,8', 'V-': '4,4' }, 2, '{COMMON=V+,V-}\n')),
  },
  {
    // A transistor with its drain on several pads
    name: 'KFET', draw: [{ box: [[-100, -100], 200, 200] }], pins: [{ name: 'G', at: [-100, 0], type: 1 }, { name: 'D', at: [0, 100], turn: 270 }, { name: 'S', at: [0, -100], turn: 90 }],
    props: props('Q', 'Transistor', 'SO8', pinout('SO8', { G: '4', D: '5/6/7/8', S: '1/2/3' })),
  },
];
const PACKAGINGS = { KNAND: '*PINOUT KNAND\nELEMENTS=4\nPINS=14\n\nIP A = 1,4,9,12\nIP B = 2,5,10,13\nOP $Y$ = 3,6,8,11\nPP VCC = 14\nPP GND = 7\n' };

/* ── wires found by where they end ── */

const turned = ([x, y]: XY, turn = 0, mirror = 0): XY => { const u = mirror & 1 ? -x : x, v = mirror & 2 ? -y : y, k = ((turn / 90) % 4 + 4) % 4; return k === 0 ? [u, v] : k === 1 ? [-v, u] : k === 2 ? [-u, -v] : [v, -u]; };
const plus = (a: XY, b: XY): XY => [a[0] + b[0], a[1] + b[1]];
const node = (symbol: string): XY => { for (const s of SYMBOLS[symbol] ?? []) if ('symbol' in s && s.symbol === '$MKRNODE') return s.at; return [0, 0]; };
type Loose = Obj extends infer O ? (O extends { wires: unknown } ? Omit<O, 'wires'> : O extends { wire?: unknown } ? Omit<O, 'wire'> : O) : never;
/** A sheet whose objects are joined to the wires that end where they are. */
export function joined(s: { id: number; name: string; objects: Loose[]; wires: Wire[]; size?: XY }): Sheet {
  const at = (p: XY) => s.wires.flatMap((w, i) => [w.pts[0]!, w.pts[w.pts.length - 1]!].some((q) => q[0] === p[0] && q[1] === p[1]) ? [i] : []);
  const objects = s.objects.map((o): Obj => {
    if ('part' in o) { const dev = DEVICES.find((d) => d.name === o.part)!; return { ...o, wires: dev.pins.map((p) => at(plus(o.at, turned(plus(p.at, turned(node(p.symbol ?? '$PINDEFAULT'), p.turn, p.mirror)), o.turn, o.mirror)))[0] ?? null) } as Obj; }
    if ('dot' in o) return { ...o, wires: at(o.dot) } as Obj;
    if ('terminal' in o) return { ...o, wire: at(plus(o.at, turned(node(o.terminal), o.turn, o.mirror)))[0] } as Obj;
    if ('probe' in o) return { ...o, wires: at(o.at) } as Obj;
    return o as Obj;
  });
  return { ...s, objects };
}

/* ── the timer ── */

/** Two by two: red, green, blue, white; as a bitmap without a file's header. */
export const DIB = [40, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 1, 0, 24, 0, 0, 0, 0, 0, 16, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 0, 0, 255, 255, 255, 0, 0, 0, 0, 255, 0, 255, 0, 0, 0];
const NUMBERS: Record<string, [string, string][]> = {
  U1: [['GND', '1'], ['TR', '2'], ['Q', '3'], ['$RST$', '4'], ['CV', '5'], ['TH', '6'], ['DC', '7'], ['VCC', '8']],
  R1: [['1', '1'], ['2', '2']], R2: [['1', '1'], ['2', '2']], C1: [['1', '1'], ['2', '2']], D1: [['A', '1'], ['K', '2']],
};
export const timer = (graph = true): Design => ({
  title: 'Lamp & timer', author: 'Konium', revision: '3', devices: DEVICES, symbols: { ...SYMBOLS, HEADER: [{ box: [[0, 0], 2000, 400], look: { name: '2D GRAPHIC' } }, { text: '@DTITLE', at: [50, 300], just: 8, look: { name: '2D GRAPHIC' } }, { text: '@PAGENUM', at: [50, 100], just: 8, look: { name: '2D GRAPHIC' } }] }, packagings: PACKAGINGS, numbers: NUMBERS,
  sheets: [joined({
    id: 1, name: 'CCT000',
    wires: [
      { pts: [[0, 800], [0, 700]] }, { pts: [[0, 700], [0, 600]] }, { pts: [[0, 700], [1000, 700], [1000, 600]] },
      { pts: [[1000, 200], [1000, 0], [600, 0]] },
      { pts: [[-600, 200], [-800, 200]] }, { pts: [[-600, 100], [-800, 100], [-800, 200]] }, { pts: [[-800, 200], [-1000, 200], [-1000, -200]], labels: [{ text: 'TRIG', at: [-1000, 100], turn: 90 }, { text: 'CLASS=SLOW', at: [-1000, 0] }] },
      { pts: [[-1000, -600], [-1000, -800]] }, { pts: [[0, -600], [0, -700]] },
      // (over R1's end, which is not on it)
      { pts: [[600, 200], [1400, 200]] },
      { pts: [[-600, -200], [-700, -200], [-700, -100]] },
      { pts: [[-1900, 0], [-1700, 0]] }, { pts: [[-1300, 0], [-1300, -800]] },
      { pts: [[1500, -600], [1600, -600]] }, { pts: [[2000, -600], [2000, -700]] },
      { pts: [[2400, 1100], [2300, 1100], [2300, 1000]] }, { pts: [[2300, 1000], [2300, 900], [2400, 900]], labels: [{ text: 'OUT', at: [2320, 900] }] },
    ],
    objects: [
      { shape: { symbol: 'HEADER', at: [0, 0] }, at: [2900, -3400] },
      { shape: { box: [[0, 0], 1000, 300], look: { name: '2D GRAPHIC', width: 101_600 } }, at: [-4500, 2500] },
      { shape: { path: [{ at: [0, 0], how: 0 }, { at: [0, 200], how: 2 }, { at: [400, 200], how: 2 }, { at: [400, 0], how: 2 }, { at: [0, 0], how: 1 }], look: { name: '2D GRAPHIC', fill: 0x00c0ff } }, at: [-3000, 2500] },
      { pin: '$PININVERT', at: [3500, 2500] },
      { note: 'The lamp lights while\nthe timer runs', at: [-4400, 2300], height: 150 },
      { picture: DIB, at: [-4500, -3000], size: [400, 400] },
      { part: 'KTIM8', ref: 'U1', value: 'KTIM8', at: [0, 0] }, { part: 'KRES', ref: 'R1', value: '10k', at: [1000, 400], turn: 90, props: '{PACKAGE=0805}\nTOL=1%\n' }, { part: 'KCAP', ref: 'C1', value: '100n', at: [-1000, -400], turn: 90, props: '{PACKAGE=0805}\n', flags: 8 },
      { dot: [0, 700] }, { dot: [-800, 200] }, { dot: [2300, 1000] },
      { terminal: '$TERPOWER', at: [0, 900] }, { terminal: '$TERPOWER', at: [-700, 0] }, { terminal: '$TERGROUND', at: [-1000, -900] }, { terminal: '$TERGROUND', at: [0, -800] }, { terminal: '$TERGROUND', at: [-1300, -900] }, { terminal: '$TERGROUND', at: [2000, -800], label: 'GND' },
      { terminal: '$TEROUTPUT', at: [1500, 200], label: 'OUT' }, { terminal: '$TERDEFAULT', at: [1400, -600], turn: 180, label: 'OUT' }, { terminal: '$TERINPUT', at: [-2000, 0], label: 'TRIG' },
      { part: 'KRES', ref: 'R2', value: '1M', at: [-1500, 0], props: '{PACKAGE=0805}\n' }, { part: 'KLED', ref: 'D1', value: 'RED', at: [1800, -600], active: true, props: '{PACKAGE=0805}\n' },
      ...(graph ? [{ graph: 300 } as const] : []),
      { part: 'KNAND', ref: 'U2:B', value: 'KNAND', at: [2800, 1000], props: '{PACKAGE=DIL14}\n' },
      { probe: '$VPROBE', at: [1400, 200], label: 'U1(Q)' },
    ],
  })],
});

/* ── the amplifier: two root sheets, two sub-circuits with a circuit each ── */

const stage = (id: number, name: string): Sheet => joined({
  id, name,
  wires: [
    { pts: [[-400, 100], [-800, 100]] }, { pts: [[400, 0], [500, 0]] }, { pts: [[500, 0], [600, 0]] }, { pts: [[500, 0], [500, -100]] },
    { pts: [[-400, -100], [-600, -100], [-600, -500], [500, -500]], labels: [{ text: 'VREF', at: [-500, -500] }] },
    { pts: [[0, 300], [0, 400]] }, { pts: [[0, -300], [0, -400]] }, { pts: [[1000, 0], [1200, 0], [1200, 100], [1600, 100]] },
    { pts: [[1600, -100], [1500, -100], [1500, -300], [2400, -300], [2400, 0]] }, { pts: [[2400, 0], [2600, 0]] },
    { pts: [[-300, -1000], [-200, -1000]] }, { pts: [[200, -1000], [300, -1000], [300, -900]] },
  ],
  objects: [
    { part: 'KAMP2', ref: name === 'STAGE1' ? 'U3:A' : 'U4:A', value: 'KAMP2', at: [0, 0], props: '{PACKAGE=SO8}\n' }, { part: 'KAMP2', ref: name === 'STAGE1' ? 'U3:B' : 'U4:B', value: 'KAMP2', at: [2000, 0], props: '{PACKAGE=SO8}\n' },
    { terminal: '$TERINPUT', at: [-900, 100], label: 'IN' }, { terminal: '$TERDEFAULT', at: [2700, 0], label: 'OUT' }, { dot: [2400, 0] }, { dot: [500, 0] },
    { terminal: '$TERPOWER', at: [0, 500], label: '+12V' }, { terminal: '$TERPOWER', at: [300, -800], label: '+12V' }, { terminal: '$TERGND OWN', at: [0, -400], label: 'GND' }, { terminal: '$TERDEFAULT', at: [-400, -1000], turn: 180, label: 'VREF' },
    ...([['0', 800, 0, 0], ['1', 500, -300, 90], ['2', 0, -1000, 0]] as const).map(([k, x, y, turn]) => ({ part: 'KRES', ref: `R${name === 'STAGE1' ? 1 : 2}${k}`, value: '4k7', at: [x, y] as XY, turn, props: '{PACKAGE=0805}\n' })),
  ],
});
export const amplifier = (): Design => {
  const s1 = stage(4, 'STAGE1'), s2 = stage(5, 'STAGE2');
  const main = joined({
    id: 1, name: 'CCT000',
    wires: [
      { pts: [[-1600, 0], [-1100, 0]] }, { pts: [[100, 0], [400, 0]] }, { pts: [[1600, 0], [1900, 0]], labels: [{ text: '$DONE$', at: [1700, 0] }] },
      { pts: [[-2200, 500], [-2200, 600]] }, { pts: [[-1800, 500], [-1600, 500]] },
      // a bus and two wires that end on it, each by its name
      { pts: [[-3000, 2000], [-2500, 2000]], bus: true, labels: [{ text: 'D[0..1]', at: [-2900, 2000] }] }, { pts: [[-2500, 2000], [-2000, 2000]], bus: true }, { pts: [[-2500, 2000], [-2500, 1700]], labels: [{ text: 'D0', at: [-2500, 1800] }] }, { pts: [[-2000, 2000], [-2000, 1700]], labels: [{ text: 'D1', at: [-2000, 1800] }] },
    ],
    objects: [
      { block: [[-1000, -400], [0, 400]], id: 21, ref: 'AMP1', name: 'STAGE1' }, { block: [[500, -400], [1500, 400]], id: 22, ref: 'AMP2', name: 'STAGE2' },
      { terminal: '$SCPINPUT', at: [-1000, 0], label: 'IN' }, { terminal: '$SCPOUTPUT', at: [0, 0], mirror: 1, label: 'OUT' }, { terminal: '$SCPINPUT', at: [500, 0], label: 'IN' }, { terminal: '$SCPOUTPUT', at: [1500, 0], mirror: 1, label: 'OUT' },
      { terminal: '$TERINPUT', at: [-1700, 0], label: 'SYNC' }, { part: 'KRES', ref: 'R1', value: '100', at: [-2000, 500], props: '{PACKAGE=0805}\n' }, { terminal: '$TERPOWER', at: [-2200, 700] }, { terminal: '$TERDEFAULT', at: [-1500, 500], label: 'VREF' },
      { part: 'KRES', ref: 'R2', value: '100', at: [-2500, 1500], turn: 90, props: '{PACKAGE=0805}\n' }, { part: 'KRES', ref: 'R3', value: '100', at: [-2000, 1500], turn: 90, props: '{PACKAGE=0805}\n' }, { dot: [-2500, 2000] }, { dot: [-2000, 2000] },
    ],
  });
  const more = joined({
    id: 2, name: 'CCT001',
    wires: [{ pts: [[-200, 0], [-400, 0]] }, { pts: [[0, 300], [0, 500]], labels: [{ text: 'VREF', at: [0, 400] }] }, { pts: [[0, -300], [0, -500]] }],
    objects: [{ part: 'KFET', ref: 'Q1', value: 'KFET', at: [0, 0] }, { terminal: '$TEROUTPUT', at: [-500, 0], mirror: 1, label: 'SYNC' }, { terminal: '$TERGROUND', at: [0, -600] }],
  });
  // (a wire of `more` begins where KFET's gate ends: 300 to the left)
  more.objects = more.objects.map((o) => ('part' in o ? { ...o, wires: [0, 1, 2] } : o));
  return {
    title: 'Amplifier', author: 'Konium', revision: '1', devices: DEVICES, symbols: SYMBOLS, packagings: PACKAGINGS, sheets: [main, more, s1, s2],
    modules: [{ id: 1, sheet: 0, name: 'ROOT', object: 0, root: true }, { id: 2, sheet: 1, name: 'AMP1', object: 21 }, { id: 3, sheet: 1, name: 'AMP2', object: 22 }],
    list: [{ id: 1, circuit: 1, module: 1, title: 'Main', order: 10 }, { id: 2, circuit: 2, module: 1, title: 'Gate', order: 20 }, { id: 3, circuit: 4, module: 2, order: 10 }, { id: 4, circuit: 5, module: 3, order: 10 }],
  };
};
