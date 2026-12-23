/**
 * The general symbols of gEDA's own library, for schematics that come without their symbol files: where their
 * pins are and how they are numbered (facts of the format: a schematic's nets end there), with drawings of this
 * program's own. Any other symbol is in a file (.sym), which the user adds; without it, it is a box with its
 * pins where nets end.
 */
import type { Pt } from '../schWires';
import type { GDrawing, GLook, GObject, GPin, GText } from './read';

const PLAIN: GLook = { width: 0, dash: 0, fill: 0 };
const attr = (text: string, at: Pt = { x: 0, y: 0 }, visible = false): GText => ({ kind: 'text', at, size: 10, visible, show: 1, angle: 0, align: 0, text });
export const attribute = attr;

/**
 * A drawing in words, thousandths of an inch, Y up: M x,y L x,y … a run of lines, Z closing it into a filled
 * shape; O x,y,r a circle; B x,y,w,h a box; A x,y,r,start,sweep an arc; T x,y,text.
 */
export function draw(d: string): (GDrawing | GText)[] {
  const out: (GDrawing | GText)[] = [];
  for (const m of d.matchAll(/(T)(\S+)|([MOBA])([^MOBATZ]*)(Z?)/g)) {
    if (m[1]) { const [x, y, ...t] = m[2]!.split(','); out.push({ ...attr(t.join(','), { x: Number(x), y: Number(y) }, true), align: 4 }); continue; }
    const n = [...m[4]!.matchAll(/-?\d+(?:\.\d+)?/g)].map((v) => Number(v[0])), at = { x: n[0]!, y: n[1]! };
    if (m[3] === 'O') out.push({ kind: 'circle', at, r: n[2]!, ...PLAIN });
    else if (m[3] === 'B') out.push({ kind: 'box', at, w: n[2]!, h: n[3]!, ...PLAIN });
    else if (m[3] === 'A') out.push({ kind: 'arc', at, r: n[2]!, start: n[3]!, sweep: n[4]!, ...PLAIN });
    else out.push({ kind: 'path', path: Array.from({ length: n.length / 2 }, (_, i) => `${i ? 'L' : 'M'} ${n[2 * i]},${n[2 * i + 1]}`).join(' ') + (m[5] ? ' z' : ''), ...PLAIN, fill: m[5] ? 1 : 0 });
  }
  return out;
}

interface Def { /** number[/label]:x,y<x,y, the joining end first. */ pins: string; d: string; /** The reference's letter and place. */ ref?: [string, number, number]; attrs?: string[] }
const TWO = (y: number, a = 200, b = 700, end = 900) => `1:0,${y}<${a},${y} 2:${end},${y}<${b},${y}`;
const ZIG = 'M150,100 L200,180 L290,20 L380,180 L470,20 L560,180 L650,20 L700,100 L750,100', PLATES = 'M200,200 L420,200 M480,200 L700,200 M420,360 L420,40';
const DI = 'M200,200 L350,200 M550,200 L700,200 M350,320 L350,80 L550,200 Z', DLOW = 'M200,100 L300,100 M500,100 L700,100 M300,220 L300,-20 L500,100 Z', LIGHT = (x: number, y: number) => ` M${x},${y} L${x + 70},${y + 100} M${x + 90},${y + 130} L${x + 35},${y + 95} L${x + 90},${y + 65} Z M${x + 110},${y - 20} L${x + 180},${y + 80} M${x + 200},${y + 110} L${x + 145},${y + 75} L${x + 200},${y + 45} Z`;
const BJT = 'M200,500 L340,500 M340,680 L340,320 M340,560 L500,720 L500,800 M340,440 L500,280 L500,200', BE = ' M490,290 L440,300 L480,340 Z', BC = ' M360,420 L370,370 L410,410 Z', shift = (d: string, dx: number) => d.replace(/([ML]?)(-?\d+),/g, (_, c: string, x: string) => `${c}${Number(x) + dx},`);
const MOS = 'M200,400 L250,400 M250,560 L250,240 M300,580 L300,480 M300,450 L300,350 M300,320 L300,220 M300,530 L500,530 L500,600 M300,270 L500,270 L500,200 M300,400 L500,400', MOS3 = 'M200,200 L250,200 M250,560 L250,200 M300,580 L300,480 M300,450 L300,350 M300,320 L300,220 M300,530 L500,530 L500,600 M300,270 L500,270 L500,200 M300,400 L500,400 L500,270', IN = ' M310,400 L370,430 L370,370 Z', OUT = ' M490,400 L430,430 L430,370 Z';
const SUP = (net: string, d = 'M50,200 L350,200'): Def => ({ pins: '1:200,0<200,200', d, attrs: [`net=${net}:1`] }), GND = (net: string): Def => ({ pins: '1:100,300<100,100', d: 'M0,100 L200,100 M40,55 L160,55 M80,10 L120,10', attrs: [`net=${net}:1`] });
const SRC = 'O300,600,300 M260,750 L340,750 M300,710 L300,790 M260,450 L340,450', RAILS = 'M200,800 L200,0 L800,400 Z M230,600 L290,600 M260,570 L260,630 M230,200 L290,200';
const SLOTS4 = ['numslots=4', 'slotdef=1:1,2,3', 'slotdef=2:4,5,6', 'slotdef=3:9,10,8', 'slotdef=4:12,13,11', 'slot=1', 'net=Vcc:14', 'net=GND:7'], SLOTS6 = ['numslots=6', 'slotdef=1:1,2', 'slotdef=2:3,4', 'slotdef=3:5,6', 'slotdef=4:9,8', 'slotdef=5:11,10', 'slotdef=6:13,12', 'slot=1', 'net=Vcc:14', 'net=GND:7'];
const GATE = 'M300,800 L300,200 L700,200 M300,800 L700,800 A700,500,300,270,180', OR = 'M260,800 L650,800 L800,740 L900,650 L988,500 L900,350 L800,260 L650,200 L260,200 L330,350 L350,500 L330,650 L260,800';
const gate = (d: string, y: number): Def => ({ pins: `1/A:0,700<300,700 2/B:0,300<300,300 3/Y:1300,500<${y},500`, d, ref: ['U', 300, 900], attrs: SLOTS4 });
const inverter = (more = '', end = 1100): Def => ({ pins: `1/A:0,500<300,500 2/Y:${end},500<900,500`, d: `M300,800 L300,200 L800,500 L300,800 O850,500,50${more}`, ref: ['U', 300, 900], attrs: SLOTS6 });

const DEFS: Record<string, Def> = {
  'resistor-1': { pins: TWO(100, 150, 750), d: ZIG, ref: ['R', 200, 300] },
  'resistor-2': { pins: TWO(100, 150, 750), d: 'B150,0,600,200', ref: ['R', 200, 300] },
  'resistor-variable-1': { pins: `${TWO(100, 150, 750)} 3:500,600<500,450`, d: `${ZIG} M500,450 L500,220 M500,190 L470,260 L530,260 Z`, ref: ['R', 600, 400] },
  'capacitor-1': { pins: TWO(200), d: `${PLATES} M480,360 L480,40`, ref: ['C', 200, 500] },
  'capacitor-2': { pins: '1/+:0,200<200,200 2/-:900,200<700,200', d: `${PLATES} M510,360 L485,280 L480,200 L485,120 L510,40 M270,320 L350,320 M310,280 L310,360`, ref: ['C', 200, 500] },
  'inductor-1': { pins: TWO(100, 150, 750), d: 'A225,100,75,0,180 A375,100,75,0,180 A525,100,75,0,180 A675,100,75,0,180', ref: ['L', 200, 300] },
  'diode-1': { pins: TWO(200), d: `${DI} M550,320 L550,80`, ref: ['D', 300, 500] },
  'zener-1': { pins: TWO(200), d: `${DI} M600,350 L550,320 L550,80 L500,50`, ref: ['Z', 300, 500] },
  'zener-2': { pins: TWO(100, 200, 600, 800), d: 'M200,100 L300,100 M500,100 L600,100 M300,220 L300,-20 L500,100 Z M550,250 L500,220 L500,-20 L450,-50', ref: ['Z', 300, 300] },
  'schottky-1': { pins: '2/anode:0,200<200,200 1/cathode:900,200<700,200', d: `${DI} M600,280 L600,320 L550,320 L550,80 L500,80 L500,120`, ref: ['D', 300, 500] },
  'led-1': { pins: '1/A:0,200<200,200 2/K:900,200<700,200', d: `${DI} M550,320 L550,80${LIGHT(420, 380)}`, ref: ['LED', 800, 400] },
  'led-2': { pins: TWO(100), d: `${DLOW} M500,220 L500,-20${LIGHT(380, 280)}`, ref: ['D', 800, 300] },
  'led-3': { pins: '1/CATHODE:0,200<200,200 2/ANODE:900,200<700,200', d: `M200,200 L350,200 M550,200 L700,200 M550,320 L550,80 L350,200 Z M350,320 L350,80${LIGHT(420, 380)}`, ref: ['D', 450, 650] },
  'npn-1': { pins: 'B:0,500<200,500 C:500,1000<500,800 E:500,0<500,200', d: BJT + BE, ref: ['Q', 600, 500] },
  'pnp-1': { pins: 'B:0,500<200,500 C:500,1000<500,800 E:500,0<500,200', d: BJT + BC, ref: ['Q', 600, 500] },
  'npn-3': { pins: 'B:0,500<184,500 C:600,1000<600,800 E:600,0<600,200', d: `M184,500 L300,500 ${shift(BJT + BE, 100)} O440,500,330`, ref: ['Q', 900, 500] },
  'pnp-3': { pins: 'B:0,500<184,500 C:600,1000<600,800 E:600,0<600,200', d: `M184,500 L300,500 ${shift(BJT + BC, 100)} O440,500,330`, ref: ['Q', 900, 500] },
  'nmos-1': { pins: 'G:0,400<200,400 D:500,800<500,600 B:700,400<500,400 S:500,0<500,200', d: MOS + IN, ref: ['Q', 700, 600] },
  'pmos-1': { pins: 'G:0,400<200,400 D:500,800<500,600 B:700,400<500,400 S:500,0<500,200', d: MOS + OUT, ref: ['Q', 700, 600] },
  'nmos-3': { pins: 'G:0,200<200,200 D:500,800<500,600 S:500,0<500,200', d: MOS3 + IN, ref: ['Q', 700, 600] },
  'pmos-3': { pins: 'G:0,200<200,200 D:500,800<500,600 S:500,0<500,200', d: MOS3 + OUT, ref: ['Q', 700, 600] },
  'gnd-1': GND('GND'), 'gnd-2': GND('PGND'),
  'vcc-1': SUP('Vcc'), 'vcc-2': { pins: '1:200,0<200,300', d: 'M50,300 L350,300', attrs: ['net=Vcc:1'] }, 'vdd-1': SUP('Vdd'), 'vee-1': SUP('Vee'), 'vss-1': SUP('Vss'), 'generic-power': SUP('Vcc'),
  ...Object.fromEntries([['3.3V-plus', '+3.3V'], ['5V-plus', '+5V'], ['5V-minus', '-5V'], ['9V-plus', '+9V'], ['9V-minus', '-9V'], ['12V-plus', '+12V'], ['12V-minus', '-12V'], ['15V-plus', '+15V'], ['15V-minus', '-15V'], ['24V-plus', '+24V'], ['1.8V-plus', '+1.8V'], ['2.5V-plus', '+2.5V']].map(([n, v]) => [`${n}-1`, SUP(v!)])),
  'input-1': { pins: '1:800,100<600,100', d: 'M0,0 L500,0 L600,100 L500,200 L0,200 L0,0', attrs: ['device=INPUT'] },
  'input-2': { pins: '1:1400,100<1200,100', d: 'M600,0 L1100,0 L1200,100 L1100,200 L600,200 L600,0', attrs: ['device=none', 'net=INPUT:1'] },
  'output-1': { pins: '1:0,100<200,100', d: 'M200,0 L700,0 L800,100 L700,200 L200,200 L200,0', attrs: ['device=OUTPUT'] },
  'output-2': { pins: '1:0,100<200,100', d: 'M200,0 L700,0 L800,100 L700,200 L200,200 L200,0', attrs: ['device=none', 'net=OUTPUT:1'] },
  'io-1': { pins: '1:0,100<200,100', d: 'M300,0 L700,0 L800,100 L700,200 L300,200 L200,100 L300,0', attrs: ['device=none', 'net=IO:1'] },
  'in-1': { pins: '1:600,100<400,100', d: 'M0,0 L300,0 L400,100 L300,200 L0,200 L0,0', attrs: ['device=INPUT'] },
  'out-1': { pins: '1:0,100<200,100', d: 'M200,0 L500,0 L600,100 L500,200 L200,200 L200,0', attrs: ['device=OUTPUT'] },
  'busripper-1': { pins: '', d: 'M0,0 L200,200', attrs: ['graphical=1'] }, 'busripper-2': { pins: '', d: 'M0,0 L0,100 L100,200', attrs: ['graphical=1'] },
  ...Object.fromEntries([['nc-top-1', 200, 0, 'M150,150 L250,250 M150,250 L250,150 M200,0 L200,200'], ['nc-left-1', 400, 100, 'M400,100 L200,100 M150,50 L250,150 M150,150 L250,50'], ['nc-right-1', 0, 100, 'M0,100 L200,100 M150,50 L250,150 M150,150 L250,50'], ['nc-bottom-1', 200, 400, 'M200,400 L200,200 M150,150 L250,250 M150,250 L250,150']].map(([n, , , d]) => [n as string, { pins: '', d: d as string, attrs: ['graphical=1'] }])),
  '7400-1': gate(`${GATE} O1050,500,50`, 1100), '7408-1': gate(GATE, 1000), '7432-1': gate(OR, 988), '7486-1': gate(`${OR} M180,800 L250,650 L270,500 L250,350 L180,200`, 988),
  '7402-1': { ...gate(`${OR} O1038,500,50`, 1088), pins: '3/B:0,700<300,700 2/A:0,300<300,300 1/Y:1300,500<1088,500', attrs: ['numslots=4', 'slotdef=1:1,2,3', 'slotdef=2:4,5,6', 'slotdef=3:10,8,9', 'slotdef=4:13,11,12', 'slot=1', 'net=Vcc:14', 'net=GND:7'] },
  '7404-1': inverter(), '7414-1': inverter(' M370,430 L460,430 L460,560 L540,560 M460,560 L500,560 L500,430 L460,430', 1200),
  'vsin-1': { pins: '1/+:300,1200<300,900 2/-:300,0<300,300', d: 'O300,600,300 M150,600 L180,680 L225,710 L270,680 L300,600 L330,520 L375,490 L420,520 L450,600', ref: ['V', 700, 650] },
  'vdc-1': { pins: '1/+:300,1200<300,900 2/-:300,0<300,300', d: SRC, ref: ['V', 700, 650] }, 'vac-1': { pins: '1/+:300,1200<300,900 2/-:300,0<300,300', d: `${SRC} M200,600 L250,650 L300,600 L350,550 L400,600`, ref: ['V', 700, 650] },
  'vpulse-1': { pins: '1/+:300,1200<300,900 2/-:300,0<300,300', d: 'O300,600,300 M130,530 L220,530 L220,680 L370,680 L370,530 L470,530', ref: ['V', 700, 650] },
  'current-1': { pins: TWO(200), d: 'O450,200,250 M280,200 L560,200 M620,200 L540,240 L540,160 Z', ref: ['I', 300, 500] },
  'battery-1': { pins: '1/+:0,200<200,200 2/-:700,200<500,200', d: 'M200,350 L200,50 M300,270 L300,130 M400,350 L400,50 M500,270 L500,130 M60,320 L140,320 M100,280 L100,360', ref: ['B', 100, 500] },
  'fuse-1': { pins: TWO(0), d: 'B200,-80,500,160 M200,0 L700,0', ref: ['F', 200, 200] },
  'crystal-1': { pins: TWO(100, 200, 500, 700), d: 'M200,100 L270,100 M430,100 L500,100 M270,220 L270,-20 M430,220 L430,-20 B310,-20,80,240', ref: ['U', 0, 300] },
  'switch-spst-1': { pins: TWO(0, 300, 500, 800), d: 'O300,0,20 O500,0,20 M315,15 L500,150', ref: ['S', 300, 300] },
  'testpt-1': { pins: '1:100,0<100,200', d: 'O100,250,50', ref: ['TP', 100, 400] },
  'opamp-1': { pins: '1/in+:0,600<200,600 2/in-:0,200<200,200 5/out:1000,400<800,400 3/V+:500,800<500,600 4/V-:500,0<500,200', d: RAILS, ref: ['U', 700, 600] },
  'aop-std-1': { pins: '3/IN+:0,600<200,600 2/IN-:0,200<200,200 6/OUT:1000,400<800,400 7/V+:500,800<500,600 4/V-:500,0<500,200', d: RAILS, ref: ['U', 700, 100] },
  'lm324-1': { pins: '3:0,600<200,600 2:0,200<200,200 1:1000,400<800,400 11:500,0<500,200 4:500,800<500,600', d: RAILS, ref: ['U', 200, 900], attrs: ['numslots=4', 'slotdef=1:1,2,3', 'slotdef=2:7,6,5', 'slotdef=3:8,9,10', 'slotdef=4:14,13,12', 'slot=1'] },
  'connector2-1': { pins: '2:1700,200<1400,200 1:1700,500<1400,500', d: 'B0,0,1400,700 M1250,200 L1400,200 M1250,500 L1400,500 O1225,200,25 O1225,500,25', ref: ['CONN', 0, 800] },
  'connector2-2': { pins: '1:0,800<200,800 2:0,400<200,400', d: 'B200,200,300,800 O260,800,25 O260,400,25', ref: ['CONN', 200, 1100] },
};
Object.assign(DEFS, { 'capacitor-4': DEFS['capacitor-2'], 'diode-3': DEFS['diode-1'], 'npn-2': DEFS['npn-1'], 'pnp-2': DEFS['pnp-1'], 'nmos-2': DEFS['nmos-1'], 'pmos-2': DEFS['pmos-1'] });

/** The sheet's sizes that a title frame's name has, and the place of its title block: at the foot, on the right. */
const FRAMES: Record<string, [number, number]> = { A: [11_000, 8500], B: [17_000, 11_000], C: [22_000, 17_000], D: [34_000, 22_000], E: [44_000, 34_000], A4: [11_600, 8200], A3: [16_500, 11_600], A2: [23_300, 16_500], A1: [33_100, 23_300], A0: [46_800, 33_100] };
function titleFrame(k: string): GObject[] {
  const m = /^title-(bordered-)?([A-E]|A[0-4])$/i.exec(k), size = m && FRAMES[m[2]!.toUpperCase()];
  if (!size) return [attr('graphical=1')];
  const [w, h] = size, e = m[1] ? 200 : 0, x = w - e - 7600, box = (x: number, y: number, w: number, h: number): string => `M${x},${y} L${x + w},${y} L${x + w},${y + h} L${x},${y + h} L${x},${y}`;
  const word = (dx: number, dy: number, text: string): GText => ({ kind: 'text', at: { x: x + dx, y: e + dy }, size: 8, visible: true, show: 1, angle: 0, align: 0, text });
  return [...draw(`${box(0, 0, w, h)}${e ? ` ${box(e, e, w - 2 * e, h - 2 * e)}` : ''} M${x},${e} L${x},${e + 1400} L${w - e},${e + 1400} M${x},${e + 600} L${w - e},${e + 600} M${x + 3500},${e} L${x + 3500},${e + 600}`),
    word(100, 700, 'Title'), word(100, 400, 'File'), word(100, 100, 'Page'), word(1800, 100, 'of'), word(3600, 400, 'Revision'), word(3600, 100, 'Drawn by'), attr('graphical=1')];
}

/** A header of two columns, its numbers down the left side and up the right (its first pin at the top). */
const made = new Map<string, GObject[] | null>();
export function generalSymbol(file: string): GObject[] | null {
  const k = file.replace(/\.sym$/i, ''), had = made.get(k);
  if (had !== undefined) return had;
  const d = DEFS[k];
  // Title blocks and the like are drawings alone
  if (!d) { const alone = /^(title|cvstitle)/i.test(k) ? titleFrame(k) : null; made.set(k, alone); return alone; }
  const pins = d.pins.split(' ').filter(Boolean).map((t, i): GPin => {
    const [, number, label, x, y, ix, iy] = /^([^:/]+)(?:\/([^:]+))?:(-?\d+),(-?\d+)<(-?\d+),(-?\d+)$/.exec(t)!;
    return { kind: 'pin', at: { x: Number(x), y: Number(y) }, inner: { x: Number(ix), y: Number(iy) }, bus: false, old: false, attrs: [attr(`pinnumber=${number}`, undefined, /^\d+$/.test(number!) && !!d.attrs?.some((a) => a.startsWith('slotdef'))), attr(`pinlabel=${label ?? number}`), attr(`pinseq=${i + 1}`)] };
  });
  // (a 7402's pins are in the order of its slots' lists: output, then inputs)
  if (k === '7402-1') pins.forEach((p, i) => { p.attrs[2] = attr(`pinseq=${[3, 2, 1][i]}`); });
  const out: GObject[] = [...draw(d.d), ...pins, ...(d.attrs ?? []).map((a) => attr(a)), ...(d.ref ? [attr(`refdes=${d.ref[0]}?`, { x: d.ref[1], y: d.ref[2] }, true)] : [])];
  made.set(k, out);
  return out;
}
export const GENERAL_SYMBOLS = Object.keys(DEFS);
